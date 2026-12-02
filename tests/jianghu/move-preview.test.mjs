import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { act, battleResultAfterChoice, getCase, journeyHistory, journeyView } from '../../shared/jianghu/index.js';

const context = { now: 100, seed: 0, tripId: 'forecast-trip' };
const hero = sectId => act(null, { type: 'create', sectId });
const command = (save, choiceId) => ({ type: 'choose', tripId: save.trip.id, step: save.trip.actions.length, choiceId });
const move = (save, choiceId) => act(save, command(save, choiceId), context);

function battle(save, routeId, eventChoice, seed = 0) {
  const trip = act(save, { type: 'dispatch', routeId }, { ...context, seed });
  const event = journeyView(trip);
  assert.ok(event.choices.every(c => !c.forecast));
  return move(trip, eventChoice || event.choices.find(c => !c.disabled).id);
}

function verifyChoices(save) {
  const persisted = JSON.stringify(save);
  const history = journeyHistory(save);
  const view = journeyView(save), before = view.combat;
  for (const choice of view.choices) {
    if (choice.disabled || choice.id === 'retreat') {
      assert.equal(choice.forecast, undefined);
      continue;
    }
    const next = journeyView(move(save, choice.id));
    const result = battleResultAfterChoice(save, command(save, choice.id));
    const after = next.combat || result;
    const forecast = choice.forecast;
    assert.deepEqual([forecast.harm, forecast.taken, forecast.focus],
      [before.enemyHp - after.enemyHp, before.hp - after.hp, after.focus]);
    assert.equal(forecast.finish, result?.outcome);
    const status = after.objective?.status;
    assert.equal(forecast.objective, before.objective?.status === 'pending' && status !== 'pending' ? status : undefined);
    if (next.combat) assert.deepEqual(forecast.talents, next.combat.lastExchange.talents || []);
    if (result?.outcome === 'victory') assert.equal(forecast.taken, 0);
  }
  assert.equal(JSON.stringify(save), persisted);
  assert.deepEqual(journeyHistory(save), history);
  assert.deepEqual(journeyView(JSON.parse(persisted)), view);
  return view;
}

for (const sect of ['sword', 'blade', 'fist']) {
  test(sect + ' · 每一步的全部可用招式都与实际扣血、劲力和胜负相符', () => {
    let save = battle(hero(sect), 'first-crossing', 'hold-plank');
    for (const id of ['guard', 'skill', 'strike', 'strike', 'strike', 'strike']) {
      const view = verifyChoices(save);
      const choice = view.choices.find(c => c.id === id);
      save = move(save, id);
      if (choice.forecast.finish === 'victory') {
        assert.equal(journeyView(save).phase, 'clue');
        return;
      }
    }
    assert.fail('首场交手应已结束');
  });
}

test('落败时按实际损失计算，包括十回合仍有气血的折返', () => {
  for (const [xp, id] of [[0, 'strike'], [168, 'guard']]) {
    const save = { ...hero('sword'), clues: getCase('escort').clues.slice(0, 8).map(c => c.id), xp };
    let fight = battle(save, 'snow-court', 'count-drips');
    for (;;) {
      const view = verifyChoices(fight);
      const forecast = view.choices.find(c => c.id === id).forecast;
      if (forecast.finish) {
        assert.equal(forecast.finish, 'defeat');
        if (id === 'strike') assert.equal(forecast.taken, view.combat.hp);
        else assert.equal(view.combat.round, 10);
        break;
      }
      fight = move(fight, id);
    }
  }
});

test('行会原联随回合、装备与连招改变结果，已判定的目标不重复预报', () => {
  const base = act({ ...hero('fist'), clues: ['charred-seal'], xp: 240 }, { type: 'switchCase', caseId: 'theatre' });
  const ready = { ...base, clues: getCase(base).clues.slice(0, 5).map(c => c.id) };
  const trained = act(ready, { type: 'train', talents: ['fist-probe', 'fist-gap', 'fist-close'] });
  const geared = act({ ...ready, inventory: [...ready.inventory, 'oil-cape'] }, { type: 'equip', itemId: 'oil-cape' });
  for (const [hero, status] of [[ready, 'lost'], [trained, 'saved'], [geared, 'saved']]) {
    const first = battle(hero, 'theatre-guild-door', null, 103);
    const strike = verifyChoices(first).choices.find(c => c.id === 'strike').forecast;
    assert.equal(strike.objective, undefined);
    const second = move(first, 'strike');
    const skill = verifyChoices(second).choices.find(c => c.id === 'skill').forecast;
    assert.equal(skill.objective, status);
    if (hero === trained) assert.deepEqual(skill.talents, ['贴掌破门', '穿户伏虎']);
    const third = move(second, 'skill');
    if (journeyView(third).combat) assert.ok(verifyChoices(third).choices.every(c => !c.forecast?.objective));
  }
});

test('旧在途可查看预报，拒绝过期一步或不可用招式后仍可重试', () => {
  const legacy = JSON.parse(readFileSync(new URL('../fixtures/jianghu-v2-active.json', import.meta.url))).active;
  const view = verifyChoices(legacy);
  assert.ok(view.choices.every(c => !c.forecast?.objective && !c.forecast?.talents.length));
  const spent = move(legacy, 'skill');
  const before = verifyChoices(spent);
  assert.ok(before.choices.find(c => c.id === 'skill').disabled);
  assert.throws(() => move(spent, 'skill'), { code: 'BAD_CHOICE' });
  assert.throws(() => act(spent, command(legacy, 'strike'), context), { code: 'STALE_STEP' });
  assert.deepEqual(verifyChoices(spent), before);
  const retried = move(spent, 'strike');
  assert.equal(retried.trip.actions.length, spent.trip.actions.length + 1);
  assert.equal(journeyView(retried).phase, 'clue');
});
