import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { act, getCase, journeyView, nextClue, upgradeSave, validSave } from '../shared/jianghu/index.js';
import { describeJourney } from '../shared/jianghu/lobby-preview.js';

test('a trip begun before the dual-case release finishes with its original choices, HP, loot and report', async () => {
  const old = JSON.parse(await readFile(new URL('./fixtures/jianghu-v2-active.json', import.meta.url)));
  let save = upgradeSave(old.active);
  assert.ok(validSave(old.active) && validSave(save));
  const view = journeyView(save);
  for (const [key, value] of Object.entries(old.combat)) assert.deepEqual(view.combat[key], value, key);
  assert.equal(describeJourney(save).title, view.title);
  assert.ok(describeJourney(save).detail.includes('第 ' + old.combat.round + ' 回合'));
  for (const id of old.moves) {
    const { id: tripId, startedAt } = save.trip;
    const scene = journeyView(save);
    assert.ok(scene.choices.some(c => c.id === id && !c.disabled));
    save = act(save, { type: 'choose', tripId, step: scene.step, choiceId: id }, { now: startedAt });
    assert.ok(validSave(save));
  }
  assert.equal(save.trip, null);
  for (const [key, value] of Object.entries(old.report)) assert.deepEqual(save.lastReport[key], value, key);
  assert.equal(describeJourney(save).title, old.report.headline);
});

test('lobby can resume a specific case, scene or unread report using just its saved preview', () => {
  assert.equal(describeJourney(null), null);
  const hero = act(null, { type: 'create', sectId: 'blade' });
  let save = act(hero, { type:'dispatch', routeId:'first-crossing' }, { now:0, tripId:'lobby-ferry', seed:0 });
  while (save.trip) {
    const v = journeyView(save);
    const choice = v.choices.find(c => !c.disabled && (c.id === 'skill' || c.id === 'rescue-boy')) ?? v.choices.find(c => !c.disabled);
    save = act(save, { type:'choose', tripId:save.trip.id, step:v.step, choiceId:choice.id }, { now:1 });
  }
  assert.equal(describeJourney(save).status, 'report');
  save = act(save, {type:'readReport', tripId:save.lastReport.tripId});
  save = act(save, {type:'switchCase', caseId:'theatre'});
  const clue = nextClue(save);
  assert.deepEqual(describeJourney(save), { status:'inn', caseName:'戏楼双影', title:getCase(save).routes.find(r => r.id === clue.routeId).name, detail:clue.hint });
  save = act(save, {type:'dispatch',routeId:clue.routeId}, {now:2, tripId:'lobby-theatre',seed:0});
  assert.equal(describeJourney(save).caseName, '戏楼双影');
  assert.equal(describeJourney(save).title, journeyView(save).title);
});
