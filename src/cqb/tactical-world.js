import * as THREE from 'three';

const COLORS = {
  interior: [0x384752, 0x3b4c57, 0x34444f],
  exterior: [0x454d48, 0x434d47, 0x414944],
  path: 0x69dbed,
  quick: 0xffbe71,
  blocked: 0xe48379,
  selected: 0x8bf1e5,
};
const TEAM_COLORS = [0x67e2db, 0xf38c7e, 0xe3c382, 0xb3a3f5, 0x93d6a0, 0x91baf7];
const TILE_HEIGHT = { floor: 0, wall: 1.51, full: 1.16, half: .58 };
const ORBIT_RADIUS = 34;
const SOUND_COLORS = { step: 0x8ce5f1, attack: 0xffb96c, throw: 0xffcc90, burst: 0xf3a4d9 };
const DEFAULT_EDITOR_COLOR = 0x77e3e5;

export const DEFAULT_TILT = .79;

const box = new THREE.BoxGeometry();
const sphere = new THREE.IcosahedronGeometry(.5, 1);
const groundDisc = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
const thinRing = new THREE.RingGeometry(.84, 1, 32).rotateX(-Math.PI / 2);
const lightDisc = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
const diamond = new THREE.OctahedronGeometry(1, 0);

function standard(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: .84, ...options });
}

function flat(color, options = {}) {
  return new THREE.MeshBasicMaterial({ color, ...options });
}

function mesh(parent, geometry, material, x, height, y, sx, sy, sz) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, height, y);
  object.scale.set(sx, sy, sz);
  parent.add(object);
  return object;
}

export function cellKey(cell) {
  return `${cell.x},${cell.y}`;
}

function sameCell(a, b) {
  return a && b && a.x === b.x && a.y === b.y;
}

function tileColor(tile) {
  const shades = tile.zone === 'indoor' ? COLORS.interior : COLORS.exterior;
  return shades[(tile.x * 19 + tile.y * 31) % shades.length];
}

function wallFootprint({ x, y }, tiles) {
  const joinedX = tiles.get(`${x - 1},${y}`)?.type === 'wall' || tiles.get(`${x + 1},${y}`)?.type === 'wall';
  const joinedY = tiles.get(`${x},${y - 1}`)?.type === 'wall' || tiles.get(`${x},${y + 1}`)?.type === 'wall';
  return { width: joinedX ? 1 : .78, depth: joinedY ? 1 : .78 };
}

function sideColor(unit, ownTeam) {
  if (unit.team === ownTeam) return TEAM_COLORS[0];
  if (typeof unit.team === 'number' && unit.team >= 0) return TEAM_COLORS[(unit.team % (TEAM_COLORS.length - 1)) + 1];
  return TEAM_COLORS[1];
}

function makeFloor(scene, map) {
  const floor = new THREE.InstancedMesh(box, standard(0xffffff), map.tiles.length);
  const transform = new THREE.Object3D();
  const colors = map.tiles.map(tile => new THREE.Color(tileColor(tile)));
  map.tiles.forEach((tile, index) => {
    transform.position.set(tile.x, -.041, tile.y);
    transform.scale.set(.982, .074, .982);
    transform.updateMatrix();
    floor.setMatrixAt(index, transform.matrix);
    floor.setColorAt(index, colors[index]);
  });
  scene.add(floor);

  let currentVisibility;
  const color = new THREE.Color();
  const update = visible => {
    if (currentVisibility === visible) return;
    currentVisibility = visible;
    for (let i = 0; i < map.tiles.length; i++) {
      const inSight = !visible || visible.has(cellKey(map.tiles[i]));
      color.copy(colors[i]).multiplyScalar(inSight ? 1.22 : .47);
      floor.setColorAt(i, color);
    }
    floor.instanceColor.needsUpdate = true;
  };
  return { update };
}

function makeStructure(scene, map) {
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

  const tiles = new Map(map.tiles.map(tile => [cellKey(tile), tile]));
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
    const height = TILE_HEIGHT[type] || 0;
    if (!height) continue;
    mesh(scene, groundDisc, material.shadow, x + .14, .006, y + .13, .63, 1, .58);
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
      const front = tiles.get(`${x},${y - 1}`)?.detail !== 'vehicle';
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

function makeActor(parent, unit, color) {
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
  return { root, figure, upper, gear, legs, shadow, selection, bar, health, armor, visor, color, lastPosition: null };
}

function updateActor(actor, unit, selected, time, camera) {
  actor.root.visible = unit.hp === undefined || unit.hp > 0;
  actor.root.position.set(unit.x, 0, unit.y);
  const facing = Number.isFinite(unit.facing) ? unit.facing : 0;
  const prone = unit.stance === 'prone' || unit.specialMove === 'slide';
  const crouch = unit.stance === 'crouch';
  const elevation = unit.elevation ?? 0;
  actor.figure.rotation.set(0, -facing, 0);
  actor.figure.position.y = elevation + (prone ? .01 : 0);
  actor.upper.position.set(prone ? -.09 : 0, prone ? .15 : crouch ? .225 : .34, 0);
  actor.upper.rotation.z = prone ? -Math.PI / 2.45 : crouch ? -.22 : 0;
  actor.gear.scale.x = unit.weapon === 'sidearm' ? .143 : unit.weapon === 'throwable' || unit.weapon === 'melee' ? .101 : .24;
  actor.shadow.scale.set(prone ? .43 : .31, 1, .25);
  const moving = unit.moving ?? (actor.lastPosition && !sameCell(actor.lastPosition, unit));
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

function makeOverlay(scene, map) {
  const group = new THREE.Group();
  const tileIndex = new Map(map.tiles.map(tile => [cellKey(tile), tile]));
  const routeColor = flat(COLORS.path);
  const blockedColor = flat(COLORS.blocked, { transparent: true, opacity: .63, depthWrite: false });
  const attackColor = flat(COLORS.quick);
  const waypointColor = flat(COLORS.selected);
  const targetColor = flat(COLORS.quick, { transparent: true, opacity: .89, depthWrite: false });
  const memoryColor = flat(0xef9a83, { transparent: true, opacity: .72, depthWrite: false });
  const selectColor = flat(COLORS.selected, { transparent: true, opacity: .71, depthWrite: false });
  const zoneColor = flat(COLORS.selected, { transparent: true, opacity: .08, depthWrite: false });
  const cursor = mesh(group, box, zoneColor, 0, .023, 0, .9, .012, .9);
  const cursorRing = mesh(group, thinRing, selectColor, 0, .03, 0, .44, 1, .44);
  const targetRing = mesh(group, thinRing, targetColor, 0, .043, 0, .42, 1, .42);
  const targetDot = mesh(group, diamond, attackColor, 0, .14, 0, .06, .06, .06);
  const routes = [];
  const attacks = [];
  const memories = [];
  const editorMarks = [];
  scene.add(group);

  function line(parent, material, width) {
    const object = mesh(parent, box, material, 0, .047, 0, 1, .018, width);
    const place = (from, to) => {
      object.visible = Boolean(from && to);
      if (!object.visible) return;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      object.position.x = (from.x + to.x) / 2;
      object.position.z = (from.y + to.y) / 2;
      object.scale.x = Math.max(.022, Math.hypot(dx, dy));
      object.rotation.y = -Math.atan2(dy, dx);
    };
    return { object, place };
  }

  function routeNode() {
    return {
      segment: line(group, routeColor, .075),
      dashes: Array.from({ length: 3 }, () => line(group, blockedColor, .062)),
      dot: mesh(group, lightDisc, routeColor, 0, .063, 0, .092, 1, .092),
    };
  }

  function attackNode() {
    return { edges: [], dot: mesh(group, diamond, attackColor, 0, .20, 0, .10, .12, .10) };
  }

  function memoryNode() {
    const node = new THREE.Group();
    mesh(node, thinRing, memoryColor, 0, .036, 0, .37, 1, .37);
    mesh(node, thinRing, memoryColor, 0, .038, 0, .24, 1, .24);
    mesh(node, diamond, memoryColor, 0, .24, 0, .095, .15, .095);
    group.add(node);
    return node;
  }

  function terrainHeight(cell) {
    return TILE_HEIGHT[tileIndex.get(cellKey(cell))?.type] || 0;
  }

  return function update({ path = [], pathAttacks = [], memories: sightings = [], editorTiles = [], cursorCell, target, selectedCell }) {
    for (let i = 0; i < Math.max(path.length, routes.length); i++) {
      const node = routes[i] ?? (routes[i] = routeNode());
      const cell = path[i];
      const previous = cell?.from || path[i - 1] || selectedCell;
      const unreachable = cell?.reachable === false;
      node.dot.visible = Boolean(cell);
      node.segment.place(unreachable ? null : cell, previous);
      node.dashes.forEach((dash, index) => {
        if (unreachable && previous) {
          const fraction = (index + .16) / node.dashes.length;
          const from = interpolatePoint(previous, cell, fraction);
          const to = interpolatePoint(previous, cell, fraction + .57 / node.dashes.length);
          dash.place(from, to);
        } else dash.place(null, null);
      });
      if (!cell) continue;
      const material = unreachable ? blockedColor : routeColor;
      node.dot.position.set(cell.x, .063, cell.y);
      node.dot.scale.setScalar(cell.waypoint ? .19 : i === path.length - 1 ? .133 : .083);
      node.dot.material = cell.waypoint && !unreachable ? waypointColor : material;
      node.segment.object.material = material;
    }
    for (let i = 0; i < Math.max(pathAttacks.length, attacks.length); i++) {
      const node = attacks[i] ?? (attacks[i] = attackNode());
      const attack = pathAttacks[i];
      node.dot.visible = Boolean(attack);
      const points = attackPoints(attack);
      for (let j = 0; j < Math.max(node.edges.length, points.length - 1); j++) {
        let edge = node.edges[j];
        if (!edge) {
          node.edges[j] = edge = line(group, attackColor, .154);
          edge.object.position.y = .063;
        }
        edge.place(points[j], points[j + 1]);
      }
      if (attack) node.dot.position.set(points[0].x, .20, points[0].y);
    }
    for (let i = 0; i < Math.max(sightings.length, memories.length); i++) {
      const node = memories[i] ?? (memories[i] = memoryNode());
      const seen = sightings[i];
      node.visible = Boolean(seen);
      if (seen) node.position.set(seen.x, 0, seen.y);
    }
    for (let i = 0; i < Math.max(editorTiles.length, editorMarks.length); i++) {
      const mark = editorMarks[i] ?? (editorMarks[i] = mesh(group, box,
        flat(DEFAULT_EDITOR_COLOR, { transparent: true, opacity: .28, depthWrite: false }), 0, .029, 0, .86, .012, .86));
      const cell = editorTiles[i];
      mark.visible = Boolean(cell);
      if (cell) {
        mark.material.color.set(cell.color ?? DEFAULT_EDITOR_COLOR);
        mark.position.set(cell.x, terrainHeight(cell) + .024, cell.y);
      }
    }
    cursor.visible = cursorRing.visible = Boolean(cursorCell);
    if (cursorCell) {
      const height = terrainHeight(cursorCell);
      cursor.position.set(cursorCell.x, height + .023, cursorCell.y);
      cursorRing.position.set(cursorCell.x, height + .03, cursorCell.y);
    }
    targetRing.visible = targetDot.visible = Boolean(target);
    if (target) {
      const height = terrainHeight(target);
      targetRing.position.set(target.x, height + .043, target.y);
      targetDot.position.set(target.x, height + .14, target.y);
    }
  };
}

function interpolatePoint(from, to, fraction) {
  return { x: THREE.MathUtils.lerp(from.x, to.x, fraction), y: THREE.MathUtils.lerp(from.y, to.y, fraction) };
}

function attackPoints(attack) {
  if (!attack) return [];
  if (attack.points?.length) return attack.points;
  return [
    attack.from || { x: attack.startX ?? attack.x, y: attack.startY ?? attack.y },
    attack.to || { x: attack.endX ?? attack.x, y: attack.endY ?? attack.y },
  ];
}

function makeEffects(scene) {
  const effects = [];
  const color = new THREE.Color();
  const direction = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  return function update(events = []) {
    const relevant = events.filter(event => event.to && ['attack', 'hit', 'throw', 'burst', 'down'].includes(event.type));
    for (let i = 0; i < Math.max(relevant.length, effects.length); i++) {
      const event = relevant[i];
      let object = effects[i];
      if (!object) {
        const material = flat(COLORS.quick, { depthWrite: false, transparent: true });
        const group = new THREE.Group();
        object = { group, material,
          beam: mesh(group, box, material, 0, 0, 0, 1, .027, .035),
          ring: mesh(group, thinRing, material, 0, 0, 0, 1, 1, 1),
          flash: mesh(group, diamond, material, 0, 0, 0, .15, .23, .15) };
        effects.push(object);
        scene.add(group);
      }
      object.group.visible = Boolean(event);
      if (!event) continue;
      const age = Math.max(0, event.age ?? 0);
      const burst = event.type === 'burst';
      const arc = event.type === 'throw';
      const shot = event.type === 'attack' && event.from && event.weapon !== 'melee';
      const flash = event.type === 'hit' || event.type === 'down' || shot;
      object.beam.visible = Boolean(shot);
      object.ring.visible = burst || event.type === 'down';
      object.flash.visible = flash || arc;
      const flight = Math.max(.1, event.flight ?? .65);
      const fuse = event.fuse ?? flight;
      object.material.opacity = Math.max(0, 1 - age / (burst ? .78 : .38));
      if (arc) object.material.opacity = age <= flight ? 1 : .58 + Math.sin(age * 10) * .20;
      if (arc && age > fuse) object.group.visible = false;
      object.material.color.copy(color.setHex(burst || arc ? COLORS.quick : event.type === 'down' ? COLORS.blocked : 0xb6f7ed));
      if (shot) {
        const fromHeight = event.fromHeight ?? .59;
        const toHeight = event.toHeight ?? .42;
        direction.set(event.to.x - event.from.x, toHeight - fromHeight, event.to.y - event.from.y);
        object.beam.position.set((event.from.x + event.to.x) / 2, (fromHeight + toHeight) / 2, (event.from.y + event.to.y) / 2);
        object.beam.quaternion.setFromUnitVectors(xAxis, direction.clone().normalize());
        object.beam.scale.x = direction.length();
      }
      object.ring.position.set(event.to.x, .065, event.to.y);
      object.ring.scale.setScalar((burst ? .22 + age * 2.3 : .19 + age) || .2);
      if (arc && event.from) {
        const fraction = Math.min(1, age / flight);
        const x = THREE.MathUtils.lerp(event.from.x, event.to.x, fraction);
        const y = THREE.MathUtils.lerp(event.from.y, event.to.y, fraction);
        object.flash.position.set(x, .45 - fraction * .35 + Math.sin(Math.PI * fraction) * 1.45, y);
        object.flash.scale.set(.093, .093, .093);
      } else {
        object.flash.position.set(event.to.x, .42, event.to.y);
        object.flash.scale.set(.12 + age * .19, .20, .12 + age * .19);
      }
    }
  };
}

function soundRing(cue) {
  const age = Math.max(0, cue.age ?? 0);
  const strength = THREE.MathUtils.clamp(cue.strength ?? 1, .5, 5);
  const uncertainty = THREE.MathUtils.clamp(cue.radius ?? .5, .5, 3);
  return {
    radius: uncertainty * .55 + age * (1 + .32 * strength),
    alpha: .82 * Math.max(0, 1 - age / 1.2),
    color: SOUND_COLORS[cue.kind] ?? 0xb5afea,
  };
}

function makeSoundCues(scene) {
  const rings = [];
  return function update(cues = []) {
    for (let i = 0; i < Math.max(cues.length, rings.length); i++) {
      const ring = rings[i] ?? (rings[i] = mesh(scene, thinRing,
        flat(SOUND_COLORS.step, { transparent: true, depthWrite: false, depthTest: false }), 0, .09, 0, 1, 1, 1));
      const cue = cues[i];
      ring.visible = Boolean(cue);
      if (!cue) continue;
      const { radius, alpha, color } = soundRing(cue);
      ring.visible = alpha > 0;
      ring.renderOrder = 10;
      ring.position.set(cue.x, .09, cue.y);
      ring.scale.set(radius, 1, radius);
      ring.material.color.setHex(color);
      ring.material.opacity = alpha;
    }
  };
}

export function makeTacticalCamera(map) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 100);
  const focus = new THREE.Vector3((map.width - 1) / 2, .16, (map.height - 1) / 2);
  const mapCenter = { x: focus.x, y: focus.z };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const intersection = new THREE.Vector3();
  const hit = new THREE.Vector3();
  const hitBox = new THREE.Box3();
  const tiles = new Map(map.tiles.map(tile => [cellKey(tile), tile]));
  const obstacles = map.tiles.filter(tile => TILE_HEIGHT[tile.type]).map(tile => {
    const { width, depth } = tile.type === 'wall' ? wallFootprint(tile, tiles)
      : tile.detail === 'vehicle' ? { width: .91, depth: 1 }
      : tile.detail === 'rack' ? { width: .87, depth: .84 } : { width: .90, depth: .90 };
    const margin = tile.type === 'wall' ? .03 : 0;
    return {
      tile,
      bounds: new THREE.Box3(
        new THREE.Vector3(tile.x - width / 2 - margin, 0, tile.y - depth / 2 - margin),
        new THREE.Vector3(tile.x + width / 2 + margin, TILE_HEIGHT[tile.type] + .04, tile.y + depth / 2 + margin)),
    };
  });
  const view = new THREE.Vector3();
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();

  function frame(width, height, angle, zoom, center = mapCenter, tilt = DEFAULT_TILT) {
    const aspect = width / height;
    const horizontal = Math.cos(tilt) * ORBIT_RADIUS;
    focus.set(center.x, .16, center.y);
    camera.position.set(focus.x + Math.cos(angle) * horizontal, focus.y + Math.sin(tilt) * ORBIT_RADIUS, focus.z + Math.sin(angle) * horizontal);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    axisX.setFromMatrixColumn(camera.matrixWorld, 0);
    axisY.setFromMatrixColumn(camera.matrixWorld, 1);
    const boardWidth = map.width + 1.4;
    const boardHeight = map.height + 1.3;
    const spanX = Math.abs(axisX.x) * boardWidth + Math.abs(axisX.z) * boardHeight;
    const spanY = Math.abs(axisY.x) * boardWidth + Math.abs(axisY.z) * boardHeight + 1.4;
    const extent = Math.max(spanY / 2, spanX / 2 / aspect) / zoom;
    camera.left = -extent * aspect;
    camera.right = extent * aspect;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
  }

  function tileAt(clientX, clientY, bounds, units = []) {
    if (!bounds.width || !bounds.height) return null;
    raycaster.setFromCamera(pointer.set(
      2 * (clientX - bounds.left) / bounds.width - 1,
      1 - 2 * (clientY - bounds.top) / bounds.height,
    ), camera);
    if (!raycaster.ray.intersectPlane(plane, intersection)) return null;
    let x = Math.round(intersection.x);
    let y = Math.round(intersection.z);
    let closest = raycaster.ray.origin.distanceToSquared(intersection);
    function check(point, box) {
      if (!raycaster.ray.intersectBox(box, hit)) return;
      const distance = raycaster.ray.origin.distanceToSquared(hit);
      if (distance >= closest) return;
      closest = distance;
      x = Math.round(point.x);
      y = Math.round(point.y);
    }
    for (const obstacle of obstacles) check(obstacle.tile, obstacle.bounds);
    for (const unit of units) {
      if (unit.hp !== undefined && unit.hp <= 0) continue;
      const height = unit.stance === 'prone' ? .36 : unit.stance === 'crouch' ? .66 : .85;
      const elevation = unit.elevation ?? 0;
      hitBox.min.set(unit.x - .26, elevation, unit.y - .26);
      hitBox.max.set(unit.x + .26, elevation + height, unit.y + .26);
      check(unit, hitBox);
    }
    return x >= 0 && x < map.width && y >= 0 && y < map.height ? { x, y } : null;
  }

  function project(x, y, height, width, canvasHeight) {
    view.set(x, height, y).project(camera);
    return { x: (view.x + 1) * width / 2, y: (1 - view.y) * canvasHeight / 2, depth: view.z };
  }

  function routeAt(clientX, clientY, bounds, path, origin, tolerance = 12) {
    const pointerX = clientX - bounds.left;
    const pointerY = clientY - bounds.top;
    let bestDistance = tolerance ** 2;
    let best;
    for (const [index, step] of path.entries()) {
      const from = step.from ?? path[index - 1] ?? origin;
      if (!from) continue;
      const a = project(from.x, from.y, .047, bounds.width, bounds.height);
      const b = project(step.x, step.y, .047, bounds.width, bounds.height);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = dx * dx + dy * dy;
      const fraction = distance ? THREE.MathUtils.clamp(((pointerX - a.x) * dx + (pointerY - a.y) * dy) / distance, 0, 1) : 1;
      const error = (pointerX - a.x - dx * fraction) ** 2 + (pointerY - a.y - dy * fraction) ** 2;
      if (error > bestDistance) continue;
      bestDistance = error;
      best = { ...step, fraction, time: step.start + (step.end - step.start) * fraction };
    }
    return best;
  }
  return { camera, frame, tileAt, project, routeAt };
}

export function makeTacticalScene(map) {
  const scene = new THREE.Scene();
  const floor = makeFloor(scene, map);
  const structure = new THREE.Group();
  makeStructure(structure, map);
  batchStructure(scene, structure);
  const actors = new Map();
  const group = new THREE.Group();
  scene.add(group);
  const overlay = makeOverlay(scene, map);
  const effects = makeEffects(scene);
  const sounds = makeSoundCues(scene);
  scene.add(new THREE.HemisphereLight(0xd4e9f0, 0x46535a, 2.1));
  const key = new THREE.DirectionalLight(0xe6f1e9, 2.3);
  key.position.set(-5, 12, 7);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x88c8e1, 1.1);
  fill.position.set(7, 3, -9);
  scene.add(fill);

  function update(snapshot, camera) {
    const { units = [], selectedUnitId, visibleCells, time = 0 } = snapshot;
    const selected = units.find(unit => unit.id === selectedUnitId);
    const present = new Set(units.map(unit => unit.id));
    for (const [id, actor] of actors) actor.root.visible = present.has(id);
    for (const unit of units) {
      const color = sideColor(unit, selected?.team);
      let actor = actors.get(unit.id);
      if (!actor) {
        actor = makeActor(group, unit, color);
        actors.set(unit.id, actor);
      } else if (actor.color !== color) {
        actor.color = color;
        actor.armor.color.setHex(color);
        actor.visor.color.setHex(color);
      }
      updateActor(actor, unit, selectedUnitId === unit.id, time, camera);
    }
    floor.update(visibleCells);
    overlay({ ...snapshot, selectedCell: snapshot.pathOrigin || selected });
    effects(snapshot.effects);
    sounds(snapshot.soundCues);
  }

  function dispose() {
    const resources = new Set();
    const shared = new Set([box, sphere, groundDisc, thinRing, lightDisc, diamond]);
    scene.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
      if (object.geometry && !shared.has(object.geometry)) resources.add(object.geometry);
      if (object.material) resources.add(object.material);
    });
    resources.forEach(resource => resource.dispose());
  }
  return { scene, update, dispose };
}

function cssColor(color) {
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function drawFallback(context, camera, map, snapshot, width, height) {
  const {
    units = [], selectedUnitId, visibleCells, cursorCell, target, path = [], pathAttacks = [], memories = [],
    effects = [], editorTiles = [], soundCues = [],
  } = snapshot;
  const selected = units.find(unit => unit.id === selectedUnitId);
  const terrainHeight = ({ x, y }) => TILE_HEIGHT[map.tiles[y * map.width + x]?.type] ?? 0;
  const project = (x, y, z = 0) => camera.project(x, y, z, width, height);
  const vertices = (x, y, radius, z = 0) => [project(x - radius, y - radius, z), project(x + radius, y - radius, z), project(x + radius, y + radius, z), project(x - radius, y + radius, z)];
  function polygon(points, fill, stroke) {
    context.beginPath();
    points.forEach((point, i) => i ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    if (stroke) {
      context.strokeStyle = stroke;
      context.stroke();
    }
  }
  function segment(from, to, color, lineWidth) {
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.stroke();
    context.lineWidth = 1;
  }
  context.clearRect(0, 0, width, height);
  for (const tile of map.tiles) {
    const visible = !visibleCells || visibleCells.has(cellKey(tile));
    polygon(vertices(tile.x, tile.y, .49), visible ? cssColor(tileColor(tile)) : '#233039', '#111a20');
  }
  if (cursorCell && !terrainHeight(cursorCell)) polygon(vertices(cursorCell.x, cursorCell.y, .44, .012), '#45777a', '#8be0d6');
  path.forEach((cell, index) => {
    const previous = cell.from || path[index - 1] || snapshot.pathOrigin || selected;
    const unreachable = cell.reachable === false;
    const color = cssColor(unreachable ? COLORS.blocked : COLORS.path);
    const point = project(cell.x, cell.y, .03);
    if (unreachable) context.setLineDash([4, 3]);
    if (previous) segment(project(previous.x, previous.y, .03), point, color, 3);
    context.setLineDash([]);
    polygon(vertices(cell.x, cell.y, cell.waypoint ? .17 : .115, .03), cell.waypoint && !unreachable ? cssColor(COLORS.selected) : color);
  });
  for (const attack of pathAttacks) {
    const points = attackPoints(attack);
    const color = cssColor(COLORS.quick);
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      segment(project(from.x, from.y, .036), project(to.x, to.y, .036), color, 5);
    }
    polygon(vertices(points[0].x, points[0].y, .14, .05), color);
  }
  const objects = [...map.tiles.filter(tile => TILE_HEIGHT[tile.type]), ...memories.map(unit => ({ ...unit, ghost: true })), ...units.filter(unit => unit.hp === undefined || unit.hp > 0)];
  objects.sort((a, b) => project(b.x, b.y).depth - project(a.x, a.y).depth);
  for (const object of objects) {
    const { x, y, type } = object;
    const h = TILE_HEIGHT[type];
    if (h) {
      const radius = type === 'wall' ? .495 : .39;
      const floor = vertices(x, y, radius);
      const roof = vertices(x, y, radius, h);
      const faces = floor.map((point, i) => {
        const next = (i + 1) % 4;
        return { points: [point, floor[next], roof[next], roof[i]], depth: (point.depth + floor[next].depth) / 2, i };
      });
      faces.sort((a, b) => b.depth - a.depth);
      const colors = type === 'half' ? ['#6b5745', '#9d8163', '#78664f', '#554b3a'] : ['#394750', '#536571', '#3d4c55', '#34424a'];
      for (const face of faces) polygon(face.points, colors[face.i], '#19252c');
      polygon(roof, type === 'half' ? '#b2936e' : '#7d9198', '#253a43');
      continue;
    }
    const prone = object.stance === 'prone' || object.specialMove === 'slide';
    const position = project(x, y, (object.elevation ?? 0) + (prone ? .27 : object.stance === 'crouch' ? .48 : .68));
    const base = project(x, y, .04);
    const scale = Math.abs(project(x + .65, y, .04).x - base.x) + Math.abs(project(x, y + .45, .04).x - base.x);
    const marker = object.ghost ? '#ce9687' : cssColor(sideColor(object, selected?.team));
    if (object.id === selectedUnitId || object.ghost) polygon(vertices(x, y, .29, .03), '#274449', marker);
    segment(base, position, marker, Math.max(2, scale * .27));
    context.beginPath();
    context.arc(position.x, position.y, Math.max(2, scale * .20), 0, Math.PI * 2);
    context.fillStyle = marker;
    context.fill();
  }
  for (const cell of editorTiles) {
    const color = typeof cell.color === 'number' ? cssColor(cell.color) : cell.color || cssColor(DEFAULT_EDITOR_COLOR);
    context.globalAlpha = .28;
    polygon(vertices(cell.x, cell.y, .405, terrainHeight(cell) + .026), color);
    context.globalAlpha = 1;
  }
  if (cursorCell && terrainHeight(cursorCell)) {
    polygon(vertices(cursorCell.x, cursorCell.y, .44, terrainHeight(cursorCell) + .024), '#45777a', '#8be0d6');
  }
  if (target) {
    polygon(vertices(target.x, target.y, .26, terrainHeight(target) + .045), '#9e6c3d', '#ffbe71');
  }
  for (const effect of effects) {
    if (!effect.to) continue;
    const age = Math.max(0, effect.age ?? 0);
    if (effect.from && effect.type === 'attack' && age < .38) segment(project(effect.from.x, effect.from.y, .58), project(effect.to.x, effect.to.y, .42), '#dafbf2', 2);
    if (effect.type === 'burst' && age < .78) polygon(vertices(effect.to.x, effect.to.y, .28 + age, .051), '#a06436', '#ffbe71');
    if (effect.type === 'throw' && effect.from && age <= (effect.fuse ?? .7)) {
      const fraction = Math.min(1, age / (effect.flight ?? .65));
      const position = interpolatePoint(effect.from, effect.to, fraction);
      polygon(vertices(position.x, position.y, .10, .45 - fraction * .35 + Math.sin(Math.PI * fraction) * 1.45), '#ffd19a');
    }
  }
  for (const cue of soundCues) {
    const { radius, alpha, color } = soundRing(cue);
    if (!alpha) continue;
    context.beginPath();
    for (let i = 0; i < 33; i++) {
      const angle = i * Math.PI / 16;
      const point = project(cue.x + Math.cos(angle) * radius, cue.y + Math.sin(angle) * radius, .09);
      if (i) context.lineTo(point.x, point.y);
      else context.moveTo(point.x, point.y);
    }
    context.globalAlpha = alpha;
    context.strokeStyle = cssColor(color);
    context.lineWidth = 2;
    context.stroke();
    context.lineWidth = 1;
    context.globalAlpha = 1;
  }
}
