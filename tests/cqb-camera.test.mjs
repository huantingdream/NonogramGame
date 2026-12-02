import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTacticalCamera } from '../src/cqb/tactical-world.js';

const map = {
  width: 12,
  height: 8,
  tiles: Array.from({ length: 96 }, (_, index) => {
    const x = index % 12;
    const y = Math.floor(index / 12);
    return { x, y, type: x === 5 && y === 4 ? 'wall' : 'floor' };
  }),
};
const bounds = { width: 1000, height: 650, left: 20, top: 40 };

function onScreen(rig, cell, elevation) {
  const view = rig.project(cell.x, cell.y, elevation, bounds.width, bounds.height);
  return { x: view.x + bounds.left, y: view.y + bounds.top };
}

test('the orthographic camera orbits an arbitrary player or panned focus', () => {
  const rig = makeTacticalCamera(map);
  for (const angle of [0, .84, 2.4]) {
    for (const center of [{ x: 1, y: 2 }, { x: 7.3, y: 4.7 }]) {
      rig.frame(bounds.width, bounds.height, angle, 1.56, center, 1.12);
      const projected = onScreen(rig, center, .16);
      assert.ok(Math.abs(projected.x - 520) < .00001);
      assert.ok(Math.abs(projected.y - 365) < .00001);
    }
  }
});

test('terrain picking identifies an elevated wall before the tile behind it', () => {
  const rig = makeTacticalCamera(map);
  const wall = { x: 5, y: 4 };
  rig.frame(bounds.width, bounds.height, .75, 1.65, wall, .62);
  const top = onScreen(rig, wall, 1.51);
  const floor = onScreen(rig, { x: 7, y: 6 }, 0);
  assert.deepEqual(rig.tileAt(top.x, top.y, bounds), wall);
  assert.deepEqual(rig.tileAt(floor.x, floor.y, bounds), { x: 7, y: 6 });
});

test('route picking interpolates action time even on a route section still over budget', () => {
  const rig = makeTacticalCamera(map);
  rig.frame(bounds.width, bounds.height, 1.05, 1.56, { x: 3, y: 2 });
  const step = { x: 4, y: 2, from: { x: 3, y: 2 }, actionId: 'walk', stepIndex: 2, start: 1, end: 1.8 };
  const pointer = onScreen(rig, { x: 3.25, y: 2 }, .047);
  const picked = rig.routeAt(pointer.x, pointer.y, bounds, [step]);
  assert.equal(picked.actionId, 'walk');
  assert.equal(picked.stepIndex, 2);
  assert.ok(Math.abs(picked.fraction - .25) < .00001);
  assert.ok(Math.abs(picked.time - 1.2) < .00001);
  assert.equal(rig.routeAt(pointer.x, pointer.y, bounds, [{ ...step, reachable: false }]).reachable, false);
});
