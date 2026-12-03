import * as THREE from 'three';
import { cellKey } from '../maps.js';
import { tileColor } from './palette.js';
import { box, flat, groundDisc, lightDisc, mesh, sphere, standard, thinRing } from './primitives.js';
import { placeArtModel } from './scene-assets.js';

export function makeFloor(scene, map, textures) {
  const byTexture = new Map();
  for (const tile of map.tiles) {
    const texture = tile.zone === 'indoor' ? textures?.indoorFloor : textures?.outdoorFloor;
    if (!byTexture.has(texture)) byTexture.set(texture, []);
    byTexture.get(texture).push(tile);
  }

  const transform = new THREE.Object3D();
  const batches = [];
  for (const [texture, tiles] of byTexture) {
    const material = texture ? standard(0xffffff, { map: texture }) : standard(0xffffff);
    const floor = new THREE.InstancedMesh(box, material, tiles.length);
    const colors = tiles.map(tile => new THREE.Color(texture ? 0xffffff : tileColor(tile)));
    tiles.forEach((tile, index) => {
      transform.position.set(tile.x, -.041, tile.y);
      transform.scale.set(.982, .074, .982);
      transform.updateMatrix();
      floor.setMatrixAt(index, transform.matrix);
      floor.setColorAt(index, colors[index]);
    });
    scene.add(floor);
    batches.push({ floor, tiles, colors });
  }
  let currentVisibility;
  const color = new THREE.Color();
  const update = visible => {
    if (currentVisibility === visible) return;
    currentVisibility = visible;
    for (const { floor, tiles, colors } of batches) {
      for (let i = 0; i < tiles.length; i++) {
        const inSight = !visible || visible.has(cellKey(tiles[i].x, tiles[i].y));
        color.copy(colors[i]).multiplyScalar(inSight ? 1.22 : .47);
        floor.setColorAt(i, color);
      }
      floor.instanceColor.needsUpdate = true;
    }
  };
  return { update };
}

export function makeStructure(world, map, { models, heights, wallFootprint }) {
  const scene = new THREE.Group();
  const material = {
    base: standard(0x19232a),
    edging: standard(0x354851, { metalness: .35 }),
    shadow: flat(0x080d11, { transparent: true, opacity: .55, depthWrite: false }),
    wall: standard(0x53636b),
    wallCap: standard(0x7c8b8d, { metalness: .17 }),
    wallBase: standard(0x25343b),
    seams: standard(0x314049),
    panel: standard(0x3c4e56),
    panelFace: standard(0x5b7077, { metalness: .2 }),
    crate: standard(0x4d626b, { metalness: .22 }),
    crateCap: standard(0x75888b),
    shelf: standard(0x788782, { metalness: .18 }),
    parcel: standard(0x566765),
    transport: standard(0x708078, { metalness: .23 }),
    glass: standard(0x294654, { metalness: .62, roughness: .34 }),
    half: standard(0x8c7458),
    halfCap: standard(0xa58d70),
    hazard: flat(0xbc8b50),
    plate: flat(0x536363),
    lit: flat(0xa1a964),
  };
  const midX = (map.width - 1) / 2;
  const midY = (map.height - 1) / 2;
  mesh(scene, box, material.base, midX, -.26, midY, map.width + .42, .42, map.height + .42);
  mesh(scene, box, material.edging, midX, -.095, midY, map.width + .22, .10, map.height + .22);
  for (const x of [-.57, map.width - .43]) {
    for (const y of [-.57, map.height - .43]) {
      mesh(scene, box, material.hazard, x, -.023, y, .082, .024, .082);
    }
  }

  const tiles = new Map(map.tiles.map(tile => [cellKey(tile.x, tile.y), tile]));
  for (const tile of map.tiles) {
    const { x, y, type, detail, zone } = tile;
    if (type === 'floor') {
      if (zone === 'outdoor' && (x * 13 + y * 7) % 17 === 0) {
        for (let index = -1; index <= 1; index++) {
          mesh(scene, box, material.plate, x + index * .18, .004, y, .10, .006, .43);
        }
      }
      if (tiles.get(`${x - 1},${y}`)?.zone === 'outdoor' && zone === 'indoor') {
        mesh(scene, box, material.hazard, x - .47, .004, y, .025, .006, .84);
      }
      if (tiles.get(`${x},${y - 1}`)?.zone === 'outdoor' && zone === 'indoor') {
        mesh(scene, box, material.hazard, x, .004, y - .47, .84, .006, .025);
      }
      continue;
    }
    const height = heights[type] || 0;
    if (!height) continue;
    mesh(scene, groundDisc, material.shadow, x + .14, .006, y + .13, .63, 1, .58);
    const front = detail === 'vehicle' && tiles.get(`${x},${y - 1}`)?.detail !== 'vehicle';
    const role = detail === 'vehicle' ? (front ? 'vehicleFront' : 'vehicleRear') : detail;
    const configured = models?.[role] ?? models?.[type];
    if (configured) {
      const { width, depth } = type === 'wall'
        ? wallFootprint(tile, tiles) : { width: .88, depth: detail === 'vehicle' ? 1 : .88 };
      const custom = placeArtModel(configured, width, height, depth);
      custom.position.set(x, 0, y);
      world.add(custom);
      continue;
    }
    if (type === 'wall') {
      const { width, depth } = wallFootprint(tile, tiles);
      mesh(scene, box, material.wallBase, x, .11, y, width + .022, .22, depth + .022);
      mesh(scene, box, material.wall, x, height / 2, y, width, height - .10, depth);
      mesh(scene, box, material.wallCap, x, height - .042, y, width + .013, .084, depth + .013);
      mesh(scene, box, material.seams, x, height - .14, y, width + .018, .034, depth + .018);
      if (depth < 1) {
        mesh(scene, box, material.panel, x, .68, y + depth / 2, .66, .77, .028);
        mesh(scene, box, material.panelFace, x, .70, y + depth / 2 + .015, .53, .61, .025);
      }
      if (width < 1) {
        mesh(scene, box, material.panel, x + width / 2, .68, y, .028, .77, .66);
        mesh(scene, box, material.panelFace, x + width / 2 + .015, .70, y, .025, .61, .53);
      }
    } else if (detail === 'rack') {
      for (const level of [.10, .49, .94]) {
        mesh(scene, box, material.shelf, x, level, y, .87, .074, .83);
      }
      for (const dx of [-.4, .4]) {
        for (const dy of [-.38, .38]) {
          mesh(scene, box, material.seams, x + dx, .53, y + dy, .070, 1.06, .068);
        }
      }
      mesh(scene, box, material.parcel, x - .07, .26, y, .56, .27, .64);
      mesh(scene, box, material.crateCap, x + .07, .66, y - .06, .55, .25, .56);
      mesh(scene, box, material.lit, x - .28, .96, y + .36, .13, .025, .043);
    } else if (detail === 'vehicle') {
      mesh(scene, box, material.wallBase, x, .24, y, .8, .18, 1);
      mesh(scene, box, material.transport, x, .54, y, .82, .48, .988);
      for (const dx of [-.4, .4]) {
        mesh(scene, sphere, material.wallBase, x + dx, .21, y + (front ? -.17 : .17), .16, .40, .4);
      }
      if (front) {
        mesh(scene, box, material.glass, x, .89, y + .10, .73, .35, .65);
        mesh(scene, box, material.transport, x, 1.095, y + .09, .79, .075, .70);
        for (const dx of [-.26, .26]) mesh(scene, box, material.lit, x + dx, .43, y - .5, .12, .08, .022);
      } else {
        mesh(scene, box, material.seams, x, .805, y + .02, .66, .08, .87);
        for (const dx of [-.33, .33]) mesh(scene, box, material.transport, x + dx, .90, y, .08, .26, .97);
        mesh(scene, box, material.transport, x, .91, y + .45, .64, .24, .11);
      }
    } else if (type === 'full') {
      const variant = (x * 3 + y) % 2;
      const width = variant ? .86 : .75;
      const depth = variant ? .75 : .86;
      mesh(scene, box, material.crate, x, height / 2, y, width, height, depth);
      for (const level of [.08, .43, height - .08]) {
        mesh(scene, box, material.seams, x, level, y, width + .055, .07, depth + .055);
      }
      mesh(scene, box, material.crateCap, x, height + .013, y, width + .025, .026, depth + .025);
      for (const edge of [-.24, .24]) {
        mesh(scene, box, material.plate, x + edge, height + .033, y, .065, .017, depth - .035);
        mesh(scene, box, material.panelFace, x + edge, .64, y + depth / 2, .06, .87, .025);
      }
      mesh(scene, box, material.lit, x + .26, .82, y + depth / 2 + .017, .08, .026, .015);
    } else if (detail === 'crate') {
      mesh(scene, box, material.half, x, .29, y, .72, .56, .71);
      for (const level of [.05, .51]) mesh(scene, box, material.halfCap, x, level, y, .77, .082, .76);
      for (const dx of [-.23, .23]) mesh(scene, box, material.seams, x + dx, .29, y, .056, .59, .743);
      mesh(scene, box, material.lit, x + .09, .32, y + .37, .11, .058, .017);
    } else {
      mesh(scene, box, material.wallBase, x, .06, y, .9, .12, .76);
      mesh(scene, box, material.half, x, height / 2, y, .85, height, .69);
      mesh(scene, box, material.halfCap, x, height - .04, y, .87, .08, .72);
      mesh(scene, box, material.panel, x, .25, y + .345, .69, .26, .015);
      for (const mark of [-.24, 0, .24]) {
        mesh(scene, box, material.hazard, x + mark, .29, y + .358, .09, .06, .014);
      }
    }
  }
  batchStructure(world, scene);
}

function batchStructure(scene, structure) {
  const batches = new Map();
  for (const object of structure.children) {
    const key = `${object.geometry.id}:${object.material.id}`;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(object);
  }
  for (const objects of batches.values()) {
    if (objects.length === 1) {
      scene.add(objects[0]);
      continue;
    }
    const { geometry, material } = objects[0];
    const batch = new THREE.InstancedMesh(geometry, material, objects.length);
    objects.forEach((object, index) => {
      object.updateMatrix();
      batch.setMatrixAt(index, object.matrix);
    });
    scene.add(batch);
  }
}

const POSE_HEIGHTS = { stand: .86, crouch: .68, prone: .36 };

export function makeActor(parent, color, models) {
  const root = new THREE.Group();
  const figure = new THREE.Group();
  const armor = standard(color, { metalness: .21 });
  const suit = standard(0x24383f);
  const helmet = standard(0x394b50, { metalness: .38 });
  const visor = flat(color);
  const shadowMaterial = flat(0x080d10, { transparent: true, opacity: .55, depthWrite: false });
  const shadow = mesh(root, groundDisc, shadowMaterial, 0, .027, 0, .31, 1, .25);
  const selection = mesh(root, thinRing, visor, 0, .043, 0, .41, 1, .41);
  mesh(root, lightDisc, visor, .28, .046, .2, .045, 1, .045);
  root.add(figure);
  parent.add(root);
  const replacements = {};
  for (const [stance, model] of Object.entries(models ?? {})) {
    const replacement = placeArtModel(model, .79, POSE_HEIGHTS[stance], .61);
    replacement.visible = false;
    root.add(replacement);
    replacements[stance] = replacement;
  }
  const teamMark = Object.keys(replacements).length
    ? mesh(root, thinRing, visor, 0, .041, 0, .28, 1, .28) : null;

  const legs = [-.105, .105].map(z => {
    const leg = new THREE.Group();
    leg.position.set(-.03, .35, z);
    mesh(leg, box, suit, 0, -.127, 0, .118, .26, .116);
    mesh(leg, box, armor, .041, -.13, 0, .061, .126, .101);
    mesh(leg, box, helmet, .031, -.265, 0, .171, .071, .116);
    figure.add(leg);
    return leg;
  });
  const upper = new THREE.Group();
  upper.position.y = .34;
  figure.add(upper);
  mesh(upper, box, suit, 0, .14, 0, .24, .27, .33);
  mesh(upper, box, armor, .062, .175, 0, .17, .235, .34);
  mesh(upper, box, helmet, -.162, .13, 0, .115, .215, .235);
  mesh(upper, sphere, helmet, .018, .391, 0, .229, .242, .227);
  mesh(upper, box, visor, .115, .398, 0, .042, .064, .165);
  for (const z of [-.2, .2]) {
    mesh(upper, box, suit, .041, .093, z, .108, .182, .106).rotation.z = .35;
    mesh(upper, sphere, armor, .02, .202, z, .139, .124, .126);
  }
  const gear = mesh(upper, box, helmet, .239, .15, .086, .24, .062, .087);
  mesh(upper, box, visor, .279, .161, .086, .087, .025, .092);
  const bar = new THREE.Group();
  mesh(bar, box, flat(0x0a1117), 0, 0, 0, .47, .07, .02);
  const health = mesh(bar, box, visor, 0, 0, .014, .42, .034, .012);
  root.add(bar);
  return { root, figure, upper, gear, legs, shadow, selection, bar, health, armor, visor, color, replacements, teamMark, lastPosition: null };
}

export function updateActor(actor, unit, selected, time, camera) {
  actor.root.visible = unit.hp === undefined || unit.hp > 0;
  actor.root.position.set(unit.x, 0, unit.y);
  const facing = Number.isFinite(unit.facing) ? unit.facing : 0;
  const prone = unit.stance === 'prone' || unit.specialMove === 'slide';
  const crouch = unit.stance === 'crouch';
  const elevation = unit.elevation ?? 0;
  const pose = prone ? 'prone' : crouch ? 'crouch' : 'stand';
  const currentModel = actor.replacements[pose];
  for (const model of Object.values(actor.replacements)) model.visible = model === currentModel;
  if (currentModel) {
    currentModel.position.y = elevation;
    currentModel.rotation.y = -facing;
  }
  actor.figure.visible = !currentModel;
  if (actor.teamMark) actor.teamMark.visible = Boolean(currentModel) && !selected;
  actor.figure.rotation.set(0, -facing, 0);
  actor.figure.position.y = elevation + (prone ? .01 : 0);
  actor.upper.position.set(prone ? -.09 : 0, prone ? .15 : crouch ? .225 : .34, 0);
  actor.upper.rotation.z = prone ? -Math.PI / 2.45 : crouch ? -.22 : 0;
  actor.gear.scale.x = unit.weapon === 'sidearm' ? .143 : unit.weapon === 'throwable' || unit.weapon === 'melee' ? .101 : .24;
  actor.shadow.scale.set(prone ? .43 : .31, 1, .25);
  const moving = unit.moving ?? (actor.lastPosition && (unit.x !== actor.lastPosition.x || unit.y !== actor.lastPosition.y));
  const stride = moving ? Math.sin(time * 22) * (crouch ? .27 : .59) : 0;
  actor.legs.forEach((leg, index) => {
    leg.position.set(prone ? -.18 : crouch ? -.06 : -.03, prone ? .13 : crouch ? .213 : .35, index ? .105 : -.105);
    leg.rotation.z = prone ? -Math.PI / 2 + (index ? .12 : -.12) * stride : (crouch ? -.37 : 0) + (index ? stride : -stride);
  });
  actor.selection.visible = selected;
  actor.bar.visible = selected || unit.hp < unit.maxHp;
  const fraction = Math.max(.001, Math.min(1, (unit.hp ?? 1) / (unit.maxHp || 1)));
  actor.health.scale.x = .42 * fraction;
  actor.health.position.x = -.21 * (1 - fraction);
  actor.bar.position.y = elevation + (prone ? .43 : crouch ? .78 : .94);
  actor.bar.quaternion.copy(camera.quaternion);
  actor.lastPosition = { x: unit.x, y: unit.y };
}
