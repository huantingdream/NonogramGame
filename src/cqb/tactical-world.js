import * as THREE from 'three';
import { interpolatePoint, makeEffects, makeSoundCues, soundRing } from './art/effects.js';
import { COLORS, DEFAULT_EDITOR_COLOR, FALLBACK_COLORS, SCENE_LIGHTS, sideColor, tileColor } from './art/palette.js';
import { box, diamond, flat, lightDisc, mesh, primitiveGeometries, thinRing } from './art/primitives.js';
import { makeActor, makeFloor, makeStructure, updateActor } from './art/procedural-models.js';

const TILE_HEIGHT = { floor: 0, wall: 1.51, full: 1.16, half: .58 };
const ORBIT_RADIUS = 34;

export const DEFAULT_TILT = .79;

export function cellKey(cell) {
  return `${cell.x},${cell.y}`;
}

function wallFootprint({ x, y }, tiles) {
  const joinedX = tiles.get(`${x - 1},${y}`)?.type === 'wall' || tiles.get(`${x + 1},${y}`)?.type === 'wall';
  const joinedY = tiles.get(`${x},${y - 1}`)?.type === 'wall' || tiles.get(`${x},${y + 1}`)?.type === 'wall';
  return { width: joinedX ? 1 : .78, depth: joinedY ? 1 : .78 };
}

function makeOverlay(scene, map) {
  const group = new THREE.Group();
  const tileIndex = new Map(map.tiles.map(tile => [cellKey(tile), tile]));
  const routeColor = flat(COLORS.path);
  const blockedColor = flat(COLORS.blocked, { transparent: true, opacity: .63, depthWrite: false });
  const attackColor = flat(COLORS.quick);
  const waypointColor = flat(COLORS.selected);
  const targetColor = flat(COLORS.quick, { transparent: true, opacity: .89, depthWrite: false });
  const memoryColor = flat(COLORS.memory, { transparent: true, opacity: .72, depthWrite: false });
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

function attackPoints(attack) {
  if (!attack) return [];
  if (attack.points?.length) return attack.points;
  return [
    attack.from || { x: attack.startX ?? attack.x, y: attack.startY ?? attack.y },
    attack.to || { x: attack.endX ?? attack.x, y: attack.endY ?? attack.y },
  ];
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

export function makeTacticalScene(map, art) {
  const scene = new THREE.Scene();
  const floor = makeFloor(scene, map, art?.textures);
  makeStructure(scene, map, { models: art?.models.structures, heights: TILE_HEIGHT, wallFootprint });
  const actors = new Map();
  const group = new THREE.Group();
  scene.add(group);
  const overlay = makeOverlay(scene, map);
  const effects = makeEffects(scene);
  const sounds = makeSoundCues(scene);
  scene.add(new THREE.HemisphereLight(...SCENE_LIGHTS.ambient));
  for (const { color, intensity, position } of SCENE_LIGHTS.directional) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(...position);
    scene.add(light);
  }

  function update(snapshot, camera) {
    const { units = [], selectedUnitId, visibleCells, time = 0 } = snapshot;
    const selected = units.find(unit => unit.id === selectedUnitId);
    const present = new Set(units.map(unit => unit.id));
    for (const [id, actor] of actors) actor.root.visible = present.has(id);
    for (const unit of units) {
      const color = sideColor(unit, selected?.team);
      let actor = actors.get(unit.id);
      if (!actor) {
        actor = makeActor(group, color, art?.models.operator);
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
    scene.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
      if (object.skeleton) resources.add(object.skeleton);
      if (object.geometry && !primitiveGeometries.has(object.geometry) && !art?.shared.has(object.geometry)) {
        resources.add(object.geometry);
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material && !art?.shared.has(material)) resources.add(material);
      }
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
    polygon(vertices(tile.x, tile.y, .49), visible ? cssColor(tileColor(tile)) : FALLBACK_COLORS.fog, FALLBACK_COLORS.tileLine);
  }
  if (cursorCell && !terrainHeight(cursorCell)) polygon(vertices(cursorCell.x, cursorCell.y, .44, .012), FALLBACK_COLORS.cursor, FALLBACK_COLORS.cursorLine);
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
      const colors = type === 'half' ? FALLBACK_COLORS.halfFaces : FALLBACK_COLORS.fullFaces;
      for (const face of faces) polygon(face.points, colors[face.i], FALLBACK_COLORS.faceLine);
      polygon(roof, type === 'half' ? FALLBACK_COLORS.halfRoof : FALLBACK_COLORS.fullRoof, FALLBACK_COLORS.roofLine);
      continue;
    }
    const prone = object.stance === 'prone' || object.specialMove === 'slide';
    const position = project(x, y, (object.elevation ?? 0) + (prone ? .27 : object.stance === 'crouch' ? .48 : .68));
    const base = project(x, y, .04);
    const scale = Math.abs(project(x + .65, y, .04).x - base.x) + Math.abs(project(x, y + .45, .04).x - base.x);
    const marker = object.ghost ? FALLBACK_COLORS.ghost : cssColor(sideColor(object, selected?.team));
    if (object.id === selectedUnitId || object.ghost) polygon(vertices(x, y, .29, .03), FALLBACK_COLORS.groundMark, marker);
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
    polygon(vertices(cursorCell.x, cursorCell.y, .44, terrainHeight(cursorCell) + .024), FALLBACK_COLORS.cursor, FALLBACK_COLORS.cursorLine);
  }
  if (target) {
    polygon(vertices(target.x, target.y, .26, terrainHeight(target) + .045), FALLBACK_COLORS.target, cssColor(COLORS.quick));
  }
  for (const effect of effects) {
    if (!effect.to) continue;
    const age = Math.max(0, effect.age ?? 0);
    if (effect.from && effect.type === 'attack' && age < .38) segment(project(effect.from.x, effect.from.y, .58), project(effect.to.x, effect.to.y, .42), FALLBACK_COLORS.projectile, 2);
    if (effect.type === 'burst' && age < .78) polygon(vertices(effect.to.x, effect.to.y, .28 + age, .051), FALLBACK_COLORS.burst, cssColor(COLORS.quick));
    if (effect.type === 'throw' && effect.from && age <= (effect.fuse ?? .7)) {
      const fraction = Math.min(1, age / (effect.flight ?? .65));
      const position = interpolatePoint(effect.from, effect.to, fraction);
      polygon(vertices(position.x, position.y, .10, .45 - fraction * .35 + Math.sin(Math.PI * fraction) * 1.45), FALLBACK_COLORS.throwable);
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
