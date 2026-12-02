import assert from 'node:assert/strict';
import test from 'node:test';
import legacy from '../fixtures/jianghu-v1.json' with { type: 'json' };
import { act, CLUES, journeyHistory, journeyView, upgradeSave, validSave } from '../../shared/jianghu/index.js';

const create = () => act(null, { type: 'create', sectId: 'sword' });
const dispatch = (save, id, routeId = 'first-crossing', seed = 0) =>
  act(save, { type: 'dispatch', routeId }, { now: 0, tripId: id, seed });
const choose = (save, choiceId) => act(save, { type: 'choose', tripId: save.trip.id, step: save.trip.actions.length, choiceId }, { now: 1000 });

function finish(save) {
  while (save.trip) {
    const view = journeyView(save);
    const option = view.phase === 'combat' ? 'strike' : view.choices.find(c => !c.disabled).id;
    save = choose(save, option);
  }
  return save;
}

test('current history follows acknowledged actions and retains the same entries after settlement and reload', () => {
  assert.deepEqual(journeyHistory(null), []);
  const hero = create();
  assert.deepEqual(journeyHistory(hero), []);
  let save = dispatch(hero, 'river-1');
  const view = journeyView(save);
  let [live] = journeyHistory(save);
  assert.equal(live.active, true);
  assert.equal(live.time, 0);
  assert.deepEqual(live.entries.map(e => e.kind), ['encounter', 'depart']);
  assert.equal(live.entries[0].title, view.title);
  assert.equal(live.entries[0].text, view.text);
  save = choose(save, 'hold-plank');
  const combat = choose(save, 'guard');
  const [before] = journeyHistory(combat);
  const round = journeyView(combat).combat.lastExchange;
  assert.equal(before.entries[0].kind, 'combat');
  assert.ok(before.entries[0].title.includes(round.moveName));
  assert.ok(before.entries[0].text.includes('削去 ' + round.harm + ' 气血'));
  assert.equal(before.entries[1].id, 'duel');
  assert.equal(before.entries[2].kind, 'choice');
  const settled = finish(combat);
  const groups = journeyHistory(settled);
  assert.equal(groups.length, 1);
  const [after] = groups;
  assert.equal(after.active, false);
  assert.equal(after.time, 1000);
  assert.equal(after.entries[0].kind, 'return');
  assert.ok(after.entries[0].text.includes(settled.lastReport.coins + ' 文'));
  assert.ok(after.entries.some(e => e.kind === 'reward' && e.title === '船家短褂'));
  assert.ok(after.entries.some(e => e.kind === 'clue' && e.title.includes('半枚焦镖印')));
  assert.deepEqual(after.entries.slice(-before.entries.length), before.entries);
  assert.deepEqual(journeyHistory(JSON.parse(JSON.stringify(settled))), groups);
  assert.deepEqual(journeyHistory(act(settled, { type: 'readReport', tripId: 'river-1' })), groups);
  assert.strictEqual(act(settled, { type: 'choose', tripId: 'river-1', step: 0, choiceId: 'strike' }), settled);
  assert.ok(validSave(settled));
});

test('archive preserves separate trips including retreats and is bounded for guest import', () => {
  let save = finish(dispatch(create(), 'first'));
  const ids = ['first'];
  for (let i = 1; i <= 12; i++) {
    const tripId = 't-' + i;
    save = dispatch(save, tripId, 'reed-channel', i);
    assert.equal(journeyHistory(save)[0].tripId, tripId);
    assert.equal(journeyHistory(save)[1].tripId, ids.at(-1));
    save = finish(save);
    ids.push(tripId);
    assert.ok(validSave(save));
    assert.deepEqual(journeyHistory(save).map(g => g.tripId), ids.slice(-5).reverse());
    const payload = { accountId: 'a'.repeat(128), actionId: 'a'.repeat(36), revision: 0, action: { type: 'import', save } };
    assert.ok(Buffer.byteLength(JSON.stringify(payload)) < 32 * 1024);
  }
  let duel = dispatch(create(), 'retreat');
  duel = choose(duel, 'hold-plank');
  const result = choose(duel, 'retreat');
  const entries = journeyHistory(result)[0].entries;
  assert.ok(entries.some(e => e.kind === 'combat' && e.title === '脱身撤回'));
  assert.equal(entries[0].title, '提前折返');
  assert.ok(!entries.some(e => ['clue', 'reward'].includes(e.kind)));
  assert.ok(!entries.some(e => e.text.includes(CLUES[0].name)));
});

test('older V1/V2 reports expose their retained text without constructing missing past expeditions', () => {
  const converted = upgradeSave(legacy.active);
  assert.ok(validSave(converted));
  const oldGroup = journeyHistory(converted)[0];
  assert.deepEqual(oldGroup.entries.filter(e => e.id.startsWith('line-')).map(e => e.text).reverse(), legacy.returned.lastReport.lines);
  assert.equal(oldGroup.time, legacy.active.trip.endsAt);
  const hero = finish(dispatch(create(), 'old'));
  delete hero.priorReports;
  delete hero.lastReport.captions;
  delete hero.lastReport.opening;
  assert.ok(validSave(hero));
  assert.equal(journeyHistory(hero).length, 1);
  const history = journeyHistory(hero)[0].entries;
  assert.ok(history.some(e => e.kind === 'clue'));
  assert.deepEqual(history.filter(e => e.id.startsWith('line-')).map(e => e.text).reverse(), hero.lastReport.lines);
  const updated = finish(dispatch(hero, 'new', 'ferry-market'));
  assert.deepEqual(journeyHistory(updated)[1].entries, history);
  assert.ok(validSave(updated));
  assert.equal(validSave({ ...updated, priorReports: [updated.lastReport] }), false);
  assert.equal(validSave({ ...updated, priorReports: Array(5).fill(hero.lastReport) }), false);
  assert.equal(validSave({ ...updated, lastReport: { ...updated.lastReport, captions: [] } }), false);
});
