import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAttackPreview, replayEffects, visibleProjectiles } from '../src/cqb/attack-visuals.js';

const width = 10;
const height = 4;
const map = { width, height, tiles: Array.from({ length: width * height }, (_, index) => {
  const x = index % width;
  return { x, y: Math.floor(index / width), type: x === 5 ? 'wall' : 'floor' };
}) };
const origin = { x: 1, y: 2, stance: 'stand' };

function frame(time, tiles, visibleIds = ['viewer']) {
  return { time, views: { viewer: { tiles, visibleIds } } };
}

test('gun previews show a free angle and clip the full spread at intervening terrain', () => {
  const preview = makeAttackPreview(map, origin, { weapon: 'primary', style: 'quick', direction: -.12 });
  assert.equal(preview.type, 'firearm');
  assert.equal(preview.direction, -.12);
  assert.ok(preview.to.y < origin.y);
  assert.ok(preview.rays.length > 2);
  assert.ok(preview.rays.every(ray => ray.x <= 4.5 + 1e-6));
  assert.notEqual(preview.rays[0].y, preview.rays.at(-1).y);
});

test('the throw arc previews the landing spot and replay holds the prop there until the burst', () => {
  const preview = makeAttackPreview(map, origin, { weapon: 'throwable', style: 'quick', target: { x: 4, y: 2 } });
  assert.equal(preview.type, 'throw');
  assert.deepEqual(preview.to, { x: 4, y: 2 });
  assert.ok(preview.radius > 1);
  assert.ok(preview.arc[Math.floor(preview.arc.length / 2)].height > preview.arc[0].height);

  const thrown = { type: 'throw', from: preview.from, to: preview.to, time: -.2, flight: .8, fuse: 1.2 };
  const landingSeen = frame(.8, ['4,2']);
  const hidden = frame(.5, ['2,2']);
  const flyingSeen = frame(.2, ['3,2']);
  const blastSeen = frame(1, ['4,2']);
  const burst = { type: 'burst', to: preview.to, time: 1, radius: preview.radius };
  const replay = { projectiles: [thrown], frames: [flyingSeen, hidden, landingSeen, blastSeen], events: [burst] };
  const [inAir] = replayEffects(replay, 'viewer', flyingSeen, .2);
  assert.equal(inAir.landed, false);
  assert.deepEqual(inAir.to, { x: 2.5, y: 2 });
  assert.deepEqual(replayEffects(replay, 'viewer', hidden, .5), []);
  const [landed] = replayEffects(replay, 'viewer', landingSeen, .8);
  assert.equal(landed.landed, true);
  assert.deepEqual(landed.to, preview.to);
  assert.deepEqual(replayEffects(replay, 'viewer', blastSeen, 1), [
    { type: 'burst', to: preview.to, age: 0, radius: preview.radius },
  ]);
  assert.deepEqual(replayEffects(replay, 'viewer', flyingSeen, .2), [inAir]);
});

test('a new throw produces a visible projectile as soon as its own event time is reached', () => {
  const thrown = { type: 'throw', from: { x: 1, y: 2 }, to: { x: 4, y: 2 }, time: .17, flight: .6, fuse: 1.1 };
  const seen = frame(.1, ['1,2', '2,2', '3,2', '4,2']);
  const replay = { frames: [seen], events: [thrown] };
  assert.deepEqual(replayEffects(replay, 'viewer', seen, .16), []);
  assert.equal(replayEffects(replay, 'viewer', seen, .18)[0].type, 'projectile');
  assert.equal(visibleProjectiles([thrown], seen.views.viewer, 1)[0].landed, true);
});

test('tracers respect fog and a hit on an unseen unit never reveals its endpoint', () => {
  const seen = frame(0, ['1,2', '2,2', '3,2', '5,2']);
  const shot = { type: 'attack', weapon: 'primary', sourceId: 'viewer', time: 0,
    from: { x: 1, y: 2 }, to: { x: 2.624, y: 2 }, terrainTo: { x: 6, y: 2 }, targetId: 'hidden' };
  const hiddenHit = { type: 'hit', time: 0, targetId: 'hidden', to: { x: 3, y: 2 } };
  const replay = { frames: [seen], events: [shot, hiddenHit] };
  const segments = replayEffects(replay, 'viewer', seen, .05);
  assert.deepEqual(segments.map(({ from, to, muzzle, impact }) => ({ from, to, muzzle, impact })), [
    { from: { x: 1, y: 2 }, to: { x: 3.5, y: 2 }, muzzle: true, impact: false },
    { from: { x: 4.5, y: 2 }, to: { x: 5.5, y: 2 }, muzzle: false, impact: false },
  ]);
  const terrainShot = { ...shot, to: shot.terrainTo, targetId: undefined };
  assert.deepEqual(replayEffects({ ...replay, events: [terrainShot] }, 'viewer', seen, .05), segments);

  const wall = { terrainTo: { x: 5, y: 2 }, terrainBlocked: true };
  const masked = replayEffects({ ...replay, events: [{ ...shot, ...wall }] }, 'viewer', seen, .05);
  const unobscured = replayEffects({ ...replay, events: [{ ...terrainShot, ...wall, to: wall.terrainTo, blocked: true }] }, 'viewer', seen, .05);
  assert.deepEqual(masked, unobscured);
  assert.equal(masked.at(-1).impact, true);

  const enemySeen = frame(0, seen.views.viewer.tiles, ['viewer', 'hidden']);
  const [tracer, hit] = replayEffects({ ...replay, frames: [enemySeen] }, 'viewer', enemySeen, .05);
  assert.deepEqual(tracer.to, shot.to);
  assert.equal(tracer.impact, true);
  assert.equal(hit.type, 'hit');
});

test('a visible tile does not expose a hidden shooter through its tracer or a projectile leaving it', () => {
  const from = { x: 4, y: 2 };
  const to = { x: 7, y: 2 };
  const tiles = ['4,2', '5,2', '6,2', '7,2'];
  const before = frame(0, tiles, ['viewer', 'shooter']);
  const covered = frame(.1, tiles);
  const shot = { type: 'attack', weapon: 'primary', sourceId: 'shooter', targetId: 'viewer', time: .05, from, to };
  const hit = { type: 'hit', targetId: 'viewer', time: .05, to };
  const replay = { frames: [before, covered], events: [shot, hit] };
  assert.deepEqual(replayEffects(replay, 'viewer', covered, .1), [{ type: 'hit', age: .05, to }]);

  const outgoing = { ...shot, sourceId: 'viewer', targetId: 'shooter', terrainTo: { x: 8, y: 2 } };
  const behindFog = frame(.1, ['4,2', '5,2']);
  const [visiblePart] = replayEffects({ frames: [before, behindFog], events: [outgoing] }, 'viewer', behindFog, .1);
  assert.deepEqual(visiblePart.to, { x: 5.5, y: 2 });
  assert.equal(visiblePart.impact, false);

  const thrown = { from, to, sourceId: 'shooter', time: 0, flight: .6, fuse: 1 };
  assert.deepEqual(visibleProjectiles([thrown], covered.views.viewer, .05), []);
  assert.equal(visibleProjectiles([thrown], covered.views.viewer, .25)[0].type, 'projectile');
});
