import assert from 'node:assert/strict';
import test from 'node:test';
import { audibleSound, compilePlan, createMatch, resolveRound, specialTargets } from '../src/cqb/engine.js';

function trainingMap(obstacles = []) {
  const width = 16;
  const height = 5;
  const blocked = new Map(obstacles.map(tile => [tile.x + ',' + tile.y, tile.type]));
  const tiles = Array.from({ length: width * height }, (_, index) => {
    const x = index % width;
    const y = Math.floor(index / width);
    return { x, y, type: blocked.get(x + ',' + y) ?? 'floor', zone: 'outdoor' };
  });
  return {
    id: 'practice-circuit', name: '练习路线', width, height, tiles,
    deployment: { team: [[0, 0, 2, 4], [13, 0, 15, 4]] },
  };
}

function fixture(obstacles) {
  const map = trainingMap(obstacles);
  const match = createMatch({ map, seed: 'timeline-edit', humanCount: 2, loadoutId: 'swift' });
  match.units = match.units.slice(0, 2);
  Object.assign(match.units[0], { x: 1, y: 2 });
  Object.assign(match.units[1], { x: 12, y: 2 });
  return match;
}

const planFor = (match, actions, edits = []) => compilePlan(match, 'unit-1', { actions, edits });
const replayFor = (match, actions, edits = []) => resolveRound(match, { 'unit-1': { actions, edits } });
const anchor = (stepIndex, actionId = 'route') => ({ actionId, stepIndex });

test('custom map is used and shift waypoints preserve the complete requested route', () => {
  const match = fixture();
  assert.equal(match.map.id, 'practice-circuit');
  const order = { id: 'route', type: 'move', x: 7, y: 2, pace: 'sprint', waypoints: [{ x: 1, y: 4 }, { x: 5, y: 4 }] };
  const plan = planFor(match, [order]);
  assert.ok(plan.valid);
  assert.deepEqual(plan.path.filter(({ x, y }) => (x === 1 || x === 5) && y === 4).map(({ stepIndex }) => stepIndex), [1, 5]);
  assert.deepEqual([plan.end.x, plan.end.y], [7, 2]);
  assert.ok(plan.path.every(step => step.actionId === order.id && Number.isInteger(step.stepIndex)));
  assert.ok(plan.path.every(step => step.start < step.end));
});

test('path edits take effect at their arrival node and allow multiple operations there', () => {
  const match = fixture();
  const order = { id: 'route', type: 'move', x: 7, y: 2, pace: 'sprint' };
  const arrival = planFor(match, [order]).path[1].end;
  const edits = [
    { id: 'crouch', type: 'stance', stance: 'crouch', anchor: anchor(1), at: arrival },
    { id: 'slow', type: 'pace', pace: 'quiet', anchor: anchor(1), at: arrival },
    { id: 'swap', type: 'switch', weapon: 'sidearm', anchor: anchor(1), at: arrival },
  ];
  const plan = planFor(match, [order], edits);
  assert.ok(plan.valid);
  const [initial, crouch, pace, swap, continued] = plan.segments;
  assert.equal(initial.end, arrival);
  assert.equal(crouch.start, arrival);
  assert.equal(pace.start, crouch.end);
  assert.equal(swap.start, pace.end);
  assert.equal(continued.start, swap.end);
  assert.equal(continued.routeId, order.id);
  assert.equal(continued.stance, 'crouch');
  assert.equal(continued.weapon, 'sidearm');
  assert.equal(continued.pace, 'quiet');
  assert.ok(plan.path.some(step => !step.reachable));
  const replay = replayFor(match, [order], edits);
  const last = replay.frames.at(-1).units[0];
  assert.deepEqual([last.x, last.y, last.stance, last.weapon], [plan.end.x, plan.end.y, 'crouch', 'sidearm']);
  assert.equal(planFor(match, [order], [edits[0]]).segments.at(-1).pace, 'run');
});

test('dragging an aimed action moves the stop point and preserves invalid overrun edits', () => {
  const match = fixture();
  const movement = { id: 'route', type: 'move', x: 12, y: 2, pace: 'run' };
  const target = { x: 12, y: 2 };
  const aim = { id: 'aim', type: 'attack', style: 'aimed', target, at: 1.6 };
  const later = planFor(match, [movement], [aim]);
  assert.ok(later.valid);
  assert.equal(later.segments.at(-1).start, 1.6);
  assert.equal(later.segments.at(-1).style, 'aimed');
  assert.ok(later.path.some(step => !step.reachable));
  const dragged = planFor(match, [movement], [{ ...aim, at: 1.1 }]);
  assert.ok(dragged.valid);
  assert.ok(dragged.end.x < later.end.x);
  assert.equal(replayFor(match, [movement], [aim]).frames.at(-1).units[0].x, later.end.x);
  const overrun = planFor(match, [movement], [{ ...aim, at: 4.7 }]);
  const invalid = overrun.segments.find(({ id }) => id === aim.id);
  assert.ok(!overrun.valid && invalid.invalid);
  assert.equal(invalid.start, 4.7);
  assert.ok(invalid.end > 5);
  assert.ok(overrun.path.some(step => !step.reachable));
  assert.ok(planFor(match, [movement]).valid);
});

test('moving quick attacks overlap route movement and standard attacks occupy their own time', () => {
  const match = fixture();
  const movement = { id: 'route', type: 'move', x: 6, y: 2, pace: 'run' };
  const target = { x: 12, y: 2 };
  const attack = { id: 'shot', type: 'attack', at: 1.1, target };
  const quick = planFor(match, [movement], [{ ...attack, style: 'quick' }]);
  assert.ok(quick.valid);
  assert.equal(quick.segments.length, 1);
  assert.equal(quick.segments[0].attacks[0].id, attack.id);
  const standard = planFor(match, [movement], [{ ...attack, style: 'standard' }]);
  assert.ok(standard.valid);
  const [first, shot, next] = standard.segments;
  assert.ok(first.end <= shot.start);
  assert.equal(shot.start, attack.at);
  assert.equal(shot.end, next.start);
});

test('jump, vault and slide have legal landing rules and distinct replay motion', () => {
  const match = fixture([{ x: 2, y: 2, type: 'half' }]);
  const vault = { id: 'vault', type: 'special', special: 'vault', at: 0, target: { x: 3, y: 2 } };
  assert.deepEqual(specialTargets(match.map, match.units[0], 'vault'), [vault.target]);
  const plan = planFor(match, [], [vault]);
  assert.ok(plan.valid);
  assert.equal(plan.segments[0].special, 'vault');
  assert.equal(plan.path.length, 1);
  assert.equal(plan.path[0].x, 3);
  const playback = replayFor(match, [], [vault]);
  assert.ok(playback.frames.some(frame => frame.units[0].specialMove === 'vault' && frame.units[0].elevation > 0.5));
  assert.equal(playback.frames.at(-1).units[0].x, 3);
  assert.ok(playback.events.some(event => event.type === 'sound' && event.sound === 'vault'));
  assert.ok(!planFor(match, [], [{ ...vault, special: 'jump' }]).valid);

  const jump = { ...vault, special: 'jump', target: { x: 1, y: 4 } };
  assert.ok(replayFor(match, [], [jump]).frames.some(frame => frame.units[0].specialMove === 'jump' && frame.units[0].elevation > 0.5));
  const slide = { ...jump, special: 'slide' };
  const sliding = replayFor(match, [], [slide]);
  assert.ok(sliding.frames.some(frame => frame.units[0].specialMove === 'slide'));
  assert.equal(sliding.next.units[0].stance, 'crouch');
});

test('armor absorbs damage and sound cues expose a coarse area within hearing range', () => {
  const match = fixture();
  const [shooter, victim] = match.units;
  victim.x = 6;
  const attack = { type: 'attack', style: 'aimed', target: { x: victim.x, y: victim.y } };
  const playback = replayFor(match, [attack]);
  const hit = playback.events.find(event => event.type === 'hit');
  assert.ok(hit.absorbed > 0);
  assert.equal(playback.next.units[1].armor, victim.armor - hit.absorbed);
  assert.equal(playback.next.units[1].hp, victim.hp - hit.damage + hit.absorbed);

  const sound = playback.events.find(event => event.type === 'sound' && event.sound === 'attack');
  const cue = audibleSound(match.map, victim, sound);
  assert.ok(cue && cue.type === 'soundCue' && cue.radius > 0);
  assert.notDeepEqual(cue.to, sound.to);
  assert.ok(!('sourceId' in cue));
  assert.equal(audibleSound(match.map, shooter, sound), null);
  const blocked = trainingMap([{ x: 3, y: 2, type: 'wall' }]);
  assert.equal(audibleSound(blocked, victim, sound), null);
});
