import assert from 'node:assert/strict';
import test from 'node:test';
import legacySamples from '../fixtures/jianghu-v1.json' with { type: 'json' };
import { CHAPTERS, CLUES, ENCOUNTERS, ENDINGS, ITEMS, ROUTES, SECTS, SECT_STORIES, TECHNIQUES, act, availableRoutes, journeyView, nextClue, statsFor, upgradeSave, validSave } from '../../shared/jianghu/index.js';

const create = (sectId = 'sword') => act(null, { type: 'create', sectId });
const start = (s, routeId = 'first-crossing', seed = 42, id = 'same-trip') =>
  act(s, { type: 'dispatch', routeId }, { now: 100, seed, tripId: id });
const choose = (s, id) => act(s, { type: 'choose', choiceId: id, step: s.trip.actions.length, tripId: s.trip.id }, { now: 100 });

function bestChoice(view) {
  const free = view.choices.filter(c => !c.disabled);
  if (view.phase === 'combat') return free.find(c => c.id === 'skill') || free.find(c => c.id === 'strike');
  return free[0];
}

function finish(state, verdict) {
  while (state.trip) {
    assert.ok(validSave(state));
    const view = journeyView(state);
    let option = bestChoice(view);
    if (verdict && view.clueId === 'last-testimony' && view.phase === 'clue') option = view.choices.find(c => c.id === verdict);
    state = choose(state, option.id);
  }
  assert.ok(validSave(state));
  return state;
}

function findEvent(hero, predicate, routeId = 'first-crossing') {
  for (let seed = 0; seed < 1000; seed++) {
    const state = start(hero, routeId, seed);
    const view = journeyView(state), event = ENCOUNTERS.find(row => row.id === view.encounterId);
    if (predicate(event, view)) return { state, event, view };
  }
  throw new Error('missing encounter in the eligible pool');
}

test('all original regions, equipment and IDs remain reachable and stories have authored actionable consequences', () => {
  for (const [rows, length] of [[CHAPTERS, 3], [ROUTES, 7], [SECTS, 3], [CLUES, 9], [ITEMS, 24], [TECHNIQUES, 6], [ENDINGS, 3]]) assert.equal(rows.length, length);
  assert.ok(ENCOUNTERS.length >= 30);
  for (const chapter of CHAPTERS) assert.ok(ENCOUNTERS.filter(e => e.chapterId === chapter.id).length >= 9);
  for (const event of ENCOUNTERS.filter(e => e.chapterId === 'ferry' && !e.requiresFlag)) {
    for (const sect of SECTS) {
      const free = event.choices.filter(c => !c.cost && (!c.requiresSect || c.requiresSect === sect.id));
      assert.ok(free.length >= 2, sect.name + '在' + event.name + '开局时至少有两个免费行动');
    }
  }
  const episodes = [...CLUES, ...ENCOUNTERS];
  assert.equal(new Set(episodes.map(e => e.id)).size, episodes.length);
  for (const ep of episodes) {
    assert.ok(ep.choices.length >= 2 && ep.choices.some(c => !c.cost));
    assert.equal(new Set(ep.choices.map(c => c.id)).size, ep.choices.length);
    assert.ok(ep.choices.every(c => c.label && c.hint && c.outcome));
    assert.equal(new Set(ep.choices.map(c => c.outcome)).size, ep.choices.length);
    if (ep.requiresFlag) assert.ok(episodes.some(row => row.choices.some(c => c.flag === ep.requiresFlag)));
  }
});

for (const school of SECTS) {
  test(school.name + '同一时刻可以完成九次取证、战斗与结案，重访能更改结局', () => {
    let state = create(school.id);
    const verdicts = CLUES.at(-1).choices;
    for (const [index, clue] of CLUES.entries()) {
      assert.equal(nextClue(state).id, clue.id);
      state = finish(start(state, clue.routeId, index, 'route-' + index), verdicts[0].id);
      assert.equal(state.lastReport.clueId, clue.id);
      assert.ok(state.decisions.some(d => d.sourceId === clue.id));
      if (state.lastReport.itemId) state = act(state, { type: 'equip', itemId: state.lastReport.itemId });
    }
    assert.equal(state.endingId, verdicts[0].endingId);
    assert.deepEqual(state.sectStories, [SECT_STORIES.find(story => story.sectId === school.id).id]);
    assert.equal(availableRoutes(state).length, 6);
    for (const verdict of verdicts.slice(1)) state = finish(start(state, 'snow-court', 35), verdict.id);
    assert.equal(state.endings.length, 3);
    assert.equal(state.endingId, verdicts.at(-1).endingId);
    assert.equal(state.clues.length, 9);
    assert.equal(state.decisions.filter(d => d.sourceId === 'last-testimony').length, 1);
    assert.ok(Buffer.byteLength(JSON.stringify(state)) < 32000);
  });
}

test('encounter approaches, available copper and follow-up flags change what can actually happen', () => {
  const poor = create();
  const paid = findEvent(poor, event => event.choices.some(c => c.cost > 0));
  const expense = paid.event.choices.find(c => c.cost);
  assert.equal(paid.view.choices.find(c => c.id === expense.id).disabled, true);
  assert.throws(() => choose(paid.state, expense.id), /不能做这个选择/);
  const rich = { ...paid.state, coins: 20 };
  const ended = finish(choose(rich, expense.id));
  assert.equal(ended.lastReport.spent, expense.cost);
  assert.equal(ended.coins, 20 - expense.cost + ended.lastReport.coins);

  const linked = findEvent(poor, e => e.choices.some(c => !c.cost && c.flag && ENCOUNTERS.some(f => f.chapterId === e.chapterId && f.requiresFlag === c.flag)));
  const choice = linked.event.choices.find(c => !c.cost && c.flag && ENCOUNTERS.some(f => f.chapterId === linked.event.chapterId && f.requiresFlag === c.flag));
  const after = finish(choose(linked.state, choice.id));
  assert.ok(after.flags.includes(choice.flag));
  const second = start(after, 'ferry-market');
  const sequel = ENCOUNTERS.find(row => row.id === journeyView(second).encounterId);
  assert.equal(sequel.requiresFlag, choice.flag);
  assert.ok(ended.lastReport.lines.includes(expense.outcome));
});

test('exclusive responses are available only to their actual school, including guest transcript imports', () => {
  const exclusive = ENCOUNTERS.flatMap(event => event.choices.filter(choice => choice.requiresSect).map(choice => ({ event, choice })));
  assert.equal(new Set(exclusive.map(({ choice }) => choice.requiresSect)).size, 3);
  for (const { event, choice } of exclusive) {
    const route = ROUTES.find(r => r.chapterId === event.chapterId && r.id !== 'first-crossing');
    const school = choice.requiresSect;
    const hero = { ...create(school), xp: 160, coins: 20, clues: CLUES.map(clue => clue.id) };
    const { state } = findEvent(hero, e => e.id === event.id, route.id);
    assert.ok(journeyView(state).choices.some(c => c.id === choice.id && !c.disabled));
    const alternate = create(school === 'sword' ? 'blade' : 'sword');
    const other = { ...state, sectId: alternate.sectId, equipment: alternate.equipment, inventory: alternate.inventory,
      trip: { ...state.trip, equipment: alternate.equipment } };
    assert.ok(!journeyView(other).choices.some(c => c.id === choice.id));
    assert.throws(() => choose(other, choice.id), /不能做这个选择/);
    assert.equal(validSave({ ...other, trip: { ...other.trip, actions: [choice.id] } }), false);
  }
});

test('combat matches intent, guarding builds focus, moves and paid rewards cannot be replayed', () => {
  const hero = create('fist');
  const first = findEvent(hero, event => event.choices.some(c => !c.cost && c.approach === 'duel' && !c.edge));
  const move = first.event.choices.find(c => !c.cost && c.approach === 'duel' && !c.edge);
  const combat = choose(first.state, move.id);
  const v = journeyView(combat);
  assert.equal(v.phase, 'combat');
  assert.ok(v.combat.intent);
  assert.equal(v.choices.find(c => c.id === 'skill').disabled, true);
  assert.throws(() => choose(combat, 'skill'), /不能做这个选择/);
  const guarded = choose(combat, 'guard'), struck = choose(combat, 'strike');
  const guard = journeyView(guarded).combat, strike = journeyView(struck).combat;
  assert.equal(guard.focus, 3); assert.equal(strike.focus, 2); assert.ok(guard.hp >= strike.hp);
  assert.deepEqual(choose(JSON.parse(JSON.stringify(guarded)), 'skill'), choose(guarded, 'skill'));
  assert.throws(() => act(guarded, { type: 'choose', tripId: guarded.trip.id, step: 1, choiceId: 'guard' }), e => e.status === 409);
  assert.throws(() => act(guarded, { type: 'settle', tripId: guarded.trip.id }), /刷新/);
  assert.throws(() => act(guarded, { type: 'equip', itemId: hero.equipment.weapon }), /结束这场冒险/);
  const retreat = choose(guarded, 'retreat');
  assert.ok(!retreat.trip && !retreat.lastReport.won); assert.deepEqual(retreat.clues, []);
  assert.deepEqual(retreat.equipment, hero.equipment);
  assert.strictEqual(act(retreat, { type: 'choose', tripId: retreat.lastReport.tripId, step: 2, choiceId: 'retreat' }), retreat);
  assert.ok(validSave(retreat));
});

test('v1 pending dispatch settles original awarded loot immediately, idempotently, even before its old timer', () => {
  const old = legacySamples.active;
  assert.equal(validSave(old), true);
  const converted = upgradeSave(old);
  assert.equal(converted.trip, null); assert.equal(converted.unread, true);
  assert.equal(converted.coins, 18); assert.equal(converted.xp, 44);
  assert.equal(converted.inventory.at(-1), 'tea-tag'); assert.equal(converted.encounters.at(-1), 'loose-rope');
  assert.deepEqual(converted.lastReport, legacySamples.returned.lastReport);
  assert.equal(converted.clues.at(-1), 'axle-mark'); assert.equal(converted.lastReport.tripId, old.trip.id);
  assert.equal(validSave(converted), true);
  assert.strictEqual(upgradeSave(converted), converted);
  assert.equal(validSave({ ...old, trip: { ...old.trip, endsAt: 1 } }), false);
  const retired = { ...old, xp: 180, trip: null, clues: CLUES.map(c => c.id) };
  const reopened = finish(start(upgradeSave(retired), 'snow-court', 18), CLUES.at(-1).choices[1].id);
  assert.equal(reopened.endingId, CLUES.at(-1).choices[1].endingId);
});

test('guest import validates transcript, gear, IDs, flags and canonical story order', () => {
  const hero = create(), trip = start(hero);
  assert.ok(validSave(hero) && validSave(trip)); assert.ok(statsFor(hero).hp > 0);
  for (const invalid of [
    { ...hero, coins: -1 }, { ...hero, flags: ['forged-favor'] }, { ...hero, clues: [CLUES[2].id] },
    { ...hero, endings: [ENDINGS[0].id] }, { ...hero, decisions: [{ sourceId: CLUES[0].id, choiceId: 'invented' }] },
    { ...trip, trip: { ...trip.trip, actions: ['retreat'] } }, { ...trip, trip: { ...trip.trip, actions: Array(20).fill('guard') } },
    { ...trip, trip: { ...trip.trip, equipment: { ...trip.equipment, charm: 'reed-sword' } } },
  ]) assert.equal(validSave(invalid), false);
  assert.throws(() => start(hero, 'snow-court'), /尚未开放/);
  assert.throws(() => start(hero, 'first-crossing', -1), /凭据/);
});
