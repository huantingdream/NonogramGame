import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAPS, TURN_SECONDS, compilePlan, createMatch, resolveRound, tileAt, visibilityFor,
} from '../src/cqb/engine.js';

const round = (match, first = [], second = []) => resolveRound(match, {
  'unit-1': { actions: first }, 'unit-2': { actions: second },
});

function fixture(first = { x: 1, y: 2 }, second = { x: 3, y: 2 }, obstacles = []) {
  const match = createMatch({ seed: 'engine-test', humanCount: 2, loadoutId: 'swift' });
  const width = 16;
  const height = 5;
  const tiles = Array.from({ length: width * height }, (_, index) => {
    const x = index % width;
    const y = Math.floor(index / width);
    return { x, y, type: obstacles.find((tile) => tile.x === x && tile.y === y)?.type ?? 'floor', zone: 'outdoor' };
  });
  return {
    ...match,
    map: { ...match.map, width, height, tiles, deployment: { team: [[0, 0, 2, 4], [13, 0, 15, 4]] } },
    units: [{ ...match.units[0], ...first }, { ...match.units[1], ...second }],
  };
}

test('seeded team and free-for-all deployments assign distinct cells and support up to four local players', () => {
  for (const map of MAPS) {
    for (const mode of ['team', 'ffa']) {
      const options = { seed: 'deployment', mode, mapId: map.id, roundLimit: 30, humanCount: 4 };
      const match = createMatch(options);
      assert.deepEqual(match, createMatch(options));
      assert.equal(match.units.filter(({ human }) => human).length, 4);
      assert.equal(new Set(match.units.map(({ x, y }) => `${x},${y}`)).size, 6);
      assert.equal(new Set(match.units.map(({ team }) => team)).size, mode === 'team' ? 2 : 6);
      for (const { x, y, team } of match.units) {
        const [x1, y1, x2, y2] = map.deployment[mode][team];
        assert.ok(x1 <= x && x <= x2 && y1 <= y && y <= y2);
        assert.equal(tileAt(map, x, y).type, 'floor');
      }
    }
  }
  const loadouts = createMatch({ humanCount: 4, loadoutId: 'balanced', loadoutIds: ['swift', 'sentinel', 'bad-id'] });
  assert.deepEqual(loadouts.units.slice(0, 4).map(({ loadoutId }) => loadoutId), ['swift', 'sentinel', 'balanced', 'balanced']);
});

test('route attacks take time, move along the path, shorten reachable range and can slide', () => {
  const match = fixture();
  const move = { id: 'route', type: 'move', x: 14, y: 2, pace: 'alert' };
  const target = { x: 6, y: 3 };
  const fast = compilePlan(match, 'unit-1', { actions: [move] });
  const attacks = [0.15, 0.9, 1.7].map((offset, id) => ({ id, offset, target }));
  const slower = compilePlan(match, 'unit-1', { actions: [{ ...move, attacks }] });
  assert.ok(slower.valid);
  assert.ok(slower.end.x < fast.end.x);
  assert.ok(slower.path.some(({ reachable }) => !reachable));
  assert.ok(slower.duration <= TURN_SECONDS);
  assert.equal(slower.segments[0].attacks.length, 3);
  for (const attack of slower.segments[0].attacks) {
    assert.ok(attack.to.x > attack.from.x);
    assert.ok(attack.end <= slower.segments[0].arrival + 1e-6);
    assert.ok(attack.maxOffset >= attack.offset - 1e-6);
  }
  const late = compilePlan(match, 'unit-1', { actions: [{ ...move, x: 3, attacks: [{ id: 'tail', offset: 10, target }] }] });
  const tail = late.segments[0].attacks[0];
  assert.ok(late.valid);
  assert.ok(tail.from.x < tail.to.x);
  assert.ok(Math.abs(tail.end - late.segments[0].arrival) < 1e-6);
  const shifted = compilePlan(match, 'unit-1', { actions: [{ ...move, attacks: [{ id: 1, offset: 1.25, target }] }] });
  assert.ok(shifted.segments[0].attacks[0].from.x > slower.segments[0].attacks[0].from.x);
  const sentinel = fixture({ x: 1, y: 2, loadoutId: 'sentinel' });
  assert.equal(compilePlan(sentinel, 'unit-1', { actions: [{ ...move, attacks }] }).errors.length, 2);
});

test('stance, cover, move pace and stationary attack orders follow the planning rules', () => {
  const match = fixture({ x: 1, y: 2 }, { x: 3, y: 2 }, [{ x: 1, y: 1, type: 'half' }]);
  const plan = (...actions) => compilePlan(match, 'unit-1', { actions });
  const attack = (style) => ({ type: 'attack', style, target: { x: 3, y: 2 } });
  const move = { type: 'move', x: 2, y: 2, pace: 'sprint' };
  const crouch = { type: 'stance', stance: 'crouch' };
  assert.equal(plan({ type: 'cover' }).valid, false);
  assert.equal(plan(crouch, { type: 'cover' }).end.cover.type, 'half');
  assert.equal(plan(crouch, move).valid, false);
  assert.equal(plan(attack('standard')).valid, false);
  assert.equal(plan(move, attack('standard')).valid, true);
  assert.equal(plan(move, attack('aimed')).valid, false);
  assert.equal(plan(attack('aimed'), move).valid, false);
  assert.equal(plan({ type: 'switch', weapon: 'melee' }, attack('light')).valid, true);
  assert.equal(plan({ type: 'switch', weapon: 'melee' }, attack('quick')).valid, false);
});

test('full obstacles block sightings and lost contacts last two further rounds', () => {
  const blocked = fixture({ x: 1, y: 2 }, { x: 4, y: 2 }, [{ x: 3, y: 2, type: 'wall' }]);
  assert.ok(!visibilityFor(blocked, 'unit-1').visibleIds.includes('unit-2'));
  const half = fixture({ x: 1, y: 2, stance: 'crouch' }, { x: 5, y: 2, stance: 'crouch' }, [{ x: 3, y: 2, type: 'half' }]);
  assert.ok(!visibilityFor(half, 'unit-1').visibleIds.includes('unit-2'));
  half.units[0].stance = 'stand';
  half.units[1].stance = 'stand';
  assert.ok(visibilityFor(half, 'unit-1').visibleIds.includes('unit-2'));

  let match = round(fixture()).next;
  match.units[1].x = 14;
  const contact = visibilityFor(match, 'unit-1').memory[0];
  assert.deepEqual([contact.x, contact.y, contact.round, contact.expiresRound], [3, 2, 1, 3]);
  match = round(match).next;
  assert.equal(visibilityFor(match, 'unit-1').memory.length, 1);
  match = round(match).next;
  assert.equal(visibilityFor(match, 'unit-1').memory.length, 0);
  match.units[1].x = 4;
  assert.ok(visibilityFor(match, 'unit-1').visibleIds.includes('unit-2'));
  assert.equal(visibilityFor(match, 'unit-1').memory.length, 0);
});

test('fast sidearm preserves the primary and a delayed throw persists into the next round', () => {
  const match = fixture({ x: 1, y: 2, ammo: { primary: 0, sidearm: 4, throwable: 1 } });
  const target = { x: 3, y: 2 };
  const rapid = { type: 'attack', style: 'quick', weapon: 'sidearm', quickSidearm: true, target };
  const quick = compilePlan(match, 'unit-1', { actions: [rapid] });
  const normal = compilePlan(match, 'unit-1', { actions: [{ type: 'switch', weapon: 'sidearm' }, { ...rapid, quickSidearm: false }] });
  assert.ok(quick.valid);
  assert.equal(quick.end.weapon, 'primary');
  assert.equal(quick.end.ammo.sidearm, 3);
  assert.ok(Math.abs(quick.duration - normal.segments[1].duration - normal.segments[0].end / 2) < 1e-6);

  const nextThrow = { type: 'attack', style: 'quick', weapon: 'throwable', target };
  const playback = round(match, [{ type: 'wait', duration: 3.1 }, nextThrow]);
  assert.equal(playback.events.filter(({ type }) => type === 'throw').length, 1);
  assert.equal(playback.events.filter(({ type }) => type === 'burst').length, 0);
  assert.equal(playback.next.projectiles.length, 1);
  const nextPlayback = round(playback.next);
  assert.equal(nextPlayback.events.filter(({ type }) => type === 'burst').length, 1);
  assert.equal(nextPlayback.next.projectiles.length, 0);
});

test('simultaneous attacks resolve together and defeated players return at the next deployment', () => {
  const match = fixture({ x: 1, y: 2, hp: 30 }, { x: 3, y: 2, hp: 30 });
  const one = [{ type: 'attack', style: 'aimed', target: { x: 3, y: 2 } }];
  const two = [{ type: 'attack', style: 'aimed', target: { x: 1, y: 2 } }];
  const playback = round(match, one, two);
  assert.deepEqual(playback, round(match, one, two));
  assert.deepEqual(playback.next.scores, { 0: 1, 1: 1 });
  assert.equal(playback.events.filter(({ type }) => type === 'down').length, 2);
  assert.equal(playback.frames.length, 51);
  assert.equal(playback.frames.at(-1).time, TURN_SECONDS);
  assert.ok(playback.frames.at(-1).units.every(({ hp }) => hp === 0));
  assert.ok(playback.next.units.every(({ hp, maxHp }) => hp === maxHp));
  assert.ok(match.units.every(({ hp }) => hp === 30));
});

test('contested tiles favor the first arrival and rotate priority for equal arrival times', () => {
  const match = fixture();
  const toward = [{ type: 'move', x: 2, y: 2, pace: 'alert' }];
  const firstRound = round(match, toward, toward).next;
  assert.deepEqual(firstRound.units.map(({ x }) => x), [2, 3]);
  const secondRound = round({ ...match, round: 2 }, toward, toward).next;
  assert.deepEqual(secondRound.units.map(({ x }) => x), [1, 2]);
  const earlier = [{ ...toward[0], pace: 'run' }];
  const faster = round(match, toward, earlier).next;
  assert.deepEqual(faster.units.map(({ x }) => x), [1, 2]);
});

test('simultaneous attackers share a single defeat and ties rotate its credit', () => {
  const base = fixture({ x: 1, y: 2 }, { x: 3, y: 2, hp: 45 });
  const ally = { ...base.units[0], id: 'unit-3', x: 5 };
  const match = { ...base, units: [...base.units, ally] };
  const shot = { actions: [{ type: 'attack', style: 'aimed', target: { x: 3, y: 2 } }] };
  const first = resolveRound(match, { 'unit-1': shot, 'unit-3': shot });
  const second = resolveRound({ ...match, round: 2 }, { 'unit-1': shot, 'unit-3': shot });
  assert.equal(first.events.filter(({ type }) => type === 'hit').length, 2);
  assert.deepEqual(first.next.scores, { 0: 1, 1: 0 });
  assert.equal(first.events.find(({ type }) => type === 'down').sourceId, 'unit-1');
  assert.equal(second.events.find(({ type }) => type === 'down').sourceId, 'unit-3');
});
