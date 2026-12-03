import assert from 'node:assert/strict';
import test from 'node:test';
import { audibleSound, compilePlan, createMatch, resolveRound, specialTargets } from '../src/cqb/engine.js';
import { beginTimelineEdit, previewTimelineEdit, replaceWaitGap, routeAttackStops, waitGaps } from '../src/cqb/timeline-edit.js';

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

test('route quick attacks remain in their lane and can start at every cell front or the final arrival', () => {
  const match = fixture();
  const actions = [{ id: 'route', type: 'move', x: 6, y: 2, pace: 'run' }];
  const draft = { actions, edits: [{ id: 'quick', type: 'attack', style: 'quick', target: { x: 12, y: 2 },
    at: 0, anchor: { actionId: 'route', stepIndex: 0, front: true }, routeAttack: true }] };
  const original = planFor(match, actions, draft.edits);
  const move = original.entries.find(entry => entry.id === 'route');
  const stops = routeAttackStops(move);
  assert.equal(stops.length, 6);
  for (const [index, stop] of stops.entries()) {
    const gesture = beginTimelineEdit(draft, original.entries, 'quick');
    const cursor = index === 0 ? -1 : index === stops.length - 1 ? 10 : stop.at;
    const result = previewTimelineEdit(gesture, cursor);
    assert.equal(result.draft.actions, actions);
    const plan = compilePlan(match, 'unit-1', result.draft);
    const attack = plan.entries.find(entry => entry.id === 'quick');
    const route = plan.entries.find(entry => entry.id === 'route');
    assert.ok(plan.valid, plan.errors.join(','));
    assert.ok(attack.moving);
    assert.equal(attack.start, index === stops.length - 1 ? route.end : route.path[index].start);
    assert.equal(route.to.x, 6);
    if (index === stops.length - 1) {
      const shot = replayFor(match, result.draft.actions, result.draft.edits).events.find(event => event.type === 'attack');
      assert.equal(shot.moving, false);
      assert.deepEqual(shot.from, route.to);
    }
  }
});

test('drag trims exactly two cells, snaps, and persists the shortened route after separation', () => {
  const match = fixture();
  const actions = [{ id: 'route', type: 'move', x: 6, y: 2, pace: 'run' }];
  const move = planFor(match, actions).entries[0];
  const draft = { actions, edits: [{ id: 'shot', type: 'attack', style: 'quick',
    at: move.end, target: { x: 12, y: 2 }, independent: true }] };
  const original = compilePlan(match, 'unit-1', draft);
  const gesture = beginTimelineEdit(draft, original.entries, 'shot');
  const resistance = previewTimelineEdit(gesture, move.end - .04);
  assert.equal(resistance.at, move.end);
  assert.equal(resistance.draft.actions[0].stepLimit, undefined);
  const trimmed = previewTimelineEdit(gesture, move.path.at(-2).end - .14);
  const plan = compilePlan(match, 'unit-1', trimmed.draft);
  const [short, shot] = plan.entries;
  assert.ok(plan.valid, plan.errors.join(','));
  assert.equal(short.path.length, 3);
  assert.equal(short.end, shot.start);
  assert.equal(shot.start, trimmed.at);
  assert.deepEqual(shot.target, draft.edits[0].target);
  assert.deepEqual(short.to, { x: 4, y: 2 });
  assert.equal(waitGaps(plan.entries)[0].start, shot.end);
  const replay = resolveRound(match, { 'unit-1': trimmed.draft });
  assert.equal(replay.events.find(event => event.type === 'attack').from.x, 4);
  assert.equal(replay.frames.at(-1).units[0].x, 4);
  const reverse = previewTimelineEdit(gesture, move.end + .25);
  const separated = compilePlan(match, 'unit-1', reverse.draft);
  assert.deepEqual(separated.path.map(step => step.x), [2, 3, 4]);
  assert.deepEqual(waitGaps(separated.entries)[0], { start: short.end, end: reverse.at });
  assert.equal(draft.actions[0].stepLimit, undefined);
});

test('leading-edge compression delays the start, keeps the first cells, and can remove the full move', () => {
  const match = fixture();
  const draft = {
    actions: [{ id: 'route', type: 'move', x: 5, y: 2, pace: 'run', at: .75 }],
    edits: [{ id: 'hold', type: 'wait', at: .25, duration: .5 }],
  };
  const plan = compilePlan(match, 'unit-1', draft);
  const [hold, move] = plan.entries;
  const gesture = beginTimelineEdit(draft, plan.entries, hold.id);
  const result = previewTimelineEdit(gesture, hold.start + .16);
  const shortened = compilePlan(match, 'unit-1', result.draft);
  assert.ok(shortened.valid);
  const [shiftedHold, shiftedMove] = shortened.entries;
  assert.equal(shiftedHold.end, shiftedMove.start);
  assert.equal(shiftedMove.start, move.path[0].end);
  assert.deepEqual(shiftedMove.path.map(step => step.x), [2, 3, 4]);
  const removed = previewTimelineEdit(gesture, 4);
  assert.equal(removed.draft.actions.length, 0);
  const cleared = compilePlan(match, 'unit-1', removed.draft);
  assert.equal(cleared.end.x, 1);
  assert.equal(cleared.entries[0].start, 4);
});

test('cutting a route keeps its displaced quick attack at its previous time', () => {
  const match = fixture();
  const actions = [{ id: 'route', type: 'move', x: 6, y: 2, pace: 'run', at: .5 }];
  const quick = { id: 'quick', type: 'attack', style: 'quick', target: { x: 12, y: 2 }, at: 0,
    anchor: { actionId: 'route', stepIndex: 3, front: true }, routeAttack: true };
  const moving = planFor(match, actions, [quick]);
  const hold = { id: 'hold', type: 'wait', at: moving.duration, duration: .25, independent: true };
  const draft = { actions, edits: [quick, hold] };
  const before = compilePlan(match, 'unit-1', draft);
  const gesture = beginTimelineEdit(draft, before.entries, hold.id);
  const removed = previewTimelineEdit(gesture, 0);
  assert.equal(removed.draft.actions.length, 0);
  const plan = compilePlan(match, 'unit-1', removed.draft);
  assert.ok(plan.valid, plan.errors.join(','));
  assert.equal(plan.entries.find(entry => entry.id === hold.id).start, 0);
  const shot = plan.entries.find(entry => entry.id === quick.id);
  assert.equal(shot.start, before.entries.find(entry => entry.id === quick.id).start);
  assert.ok(!shot.anchor && !shot.moving);
  assert.deepEqual(shot.target, quick.target);
});

test('inserting into a wait gap shifts subsequent actions and reports a budget overrun', () => {
  const match = fixture();
  const late = { id: 'late', type: 'wait', at: 4.5, duration: .5 };
  const draft = { actions: [], edits: [late] };
  const plan = compilePlan(match, 'unit-1', draft);
  const [gap] = waitGaps(plan.entries);
  const hold = { id: 'hold', type: 'wait', at: gap.start, duration: 4.7, independent: true };
  const edited = replaceWaitGap(draft, plan.entries, gap, hold, hold.duration);
  const result = compilePlan(match, 'unit-1', edited);
  const [inserted, shifted] = result.entries;
  assert.equal(inserted.start, 0);
  assert.equal(inserted.end, hold.duration);
  assert.equal(shifted.start, hold.duration);
  assert.equal(shifted.invalid, true);
  assert.ok(shifted.end > 5);
  assert.equal(draft.edits[0].at, 4.5);
});

test('instant controls divide wait gaps so an inserted action can shift them', () => {
  const match = fixture();
  const pace = { id: 'pace', type: 'pace', pace: 'quiet', at: .25 };
  const draft = { actions: [], edits: [pace] };
  const plan = compilePlan(match, 'unit-1', draft);
  const [gap] = waitGaps(plan.entries);
  assert.deepEqual(gap, { start: 0, end: .25 });
  const hold = { id: 'hold', type: 'wait', at: 0, duration: .5 };
  const edited = replaceWaitGap(draft, plan.entries, gap, hold, hold.duration);
  const result = compilePlan(match, 'unit-1', edited);
  assert.ok(result.valid);
  assert.equal(result.entries.find(entry => entry.id === pace.id).start, .5);
});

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
