import assert from 'node:assert/strict';
import test from 'node:test';
import { act, battleResultAfterChoice, CLUES, journeyView, validSave } from '../../shared/jianghu/index.js';

const context = { now: 100, seed: 0, tripId: 'river-duel' };
const choose = (save, choiceId) => ({ type: 'choose', tripId: save.trip.id, step: save.trip.actions.length, choiceId });

function depart(routeId, clueCount = 0, xp = 0) {
  const initial = act(null, { type: 'create', sectId: 'sword' });
  const hero = { ...initial, clues: CLUES.slice(0, clueCount).map(c => c.id), xp };
  return act(hero, { type: 'dispatch', routeId }, context);
}

function enterFight(routeId, clueCount, xp) {
  const trip = depart(routeId, clueCount, xp);
  const action = choose(trip, routeId === 'snow-court' ? 'count-drips' : 'hold-plank');
  assert.equal(battleResultAfterChoice(trip, action), null);
  return act(trip, action, context);
}

for (const [route, clues, xp, move, outcome, phase] of [
  ['first-crossing', 0, 0, 'strike', 'victory', 'clue'],
  ['reed-channel', 1, 24, 'strike', 'victory', 'return'],
  ['snow-court', 8, 0, 'strike', 'defeat', 'return'],
  ['snow-court', 8, 168, 'guard', 'defeat', 'return'],
]) {
  test(route + ' · ' + move + ' shows the final exchange once before ' + phase, () => {
    let save = enterFight(route, clues, xp);
    for (let round = 1; ; round++) {
      const action = choose(save, move), before = journeyView(save).combat;
      const persisted = JSON.stringify(save);
      const next = act(save, action, context);
      const receipt = battleResultAfterChoice(save, action);
      assert.equal(journeyView(save).afterCombat, false);
      assert.equal(JSON.stringify(save), persisted);
      assert.ok(validSave(next));
      if (journeyView(next).phase === 'combat') {
        assert.equal(receipt, null);
        save = next;
        continue;
      }
      assert.deepEqual(receipt, battleResultAfterChoice(JSON.parse(persisted), action));
      assert.equal(receipt.tripId, save.trip.id);
      assert.equal(receipt.enemyName, before.enemyName);
      assert.equal(receipt.moveLabel, journeyView(save).choices.find(option => option.id === move).label);
      assert.equal(receipt.outcome, outcome);
      assert.equal(receipt.rounds, round);
      assert.equal(receipt.maxHp, before.maxHp);
      assert.equal(receipt.enemyMaxHp, before.enemyMaxHp);
      assert.equal(receipt.focus, Math.min(before.maxFocus, before.focus + (move === 'guard' ? 2 : 1)));
      assert.equal(journeyView(next).phase, phase);
      assert.equal(journeyView(next).afterCombat, true);
      assert.deepEqual(journeyView(next).heroVitals, { hp: receipt.hp, maxHp: receipt.maxHp });
      if (outcome === 'victory') {
        assert.equal(receipt.hp, before.hp);
        assert.equal(receipt.enemyHp, 0);
      } else {
        assert.ok(receipt.enemyHp > 0 && receipt.enemyHp < before.enemyHp);
        if (move === 'guard') {
          assert.equal(round, 10);
          assert.ok(receipt.hp > 0, 'time limit counts as a defeat with remaining health');
        } else assert.equal(receipt.hp, 0);
      }
      assert.equal(battleResultAfterChoice(next, action), null);
      const finish = choose(next, journeyView(next).choices[0].id);
      assert.equal(battleResultAfterChoice(next, finish), null);
      const settled = act(next, finish, context);
      assert.ok(validSave(settled));
      assert.equal(battleResultAfterChoice(settled, finish), null);
      break;
    }
  });
}

test('withdrawing preserves both health bars and only counts completed rounds', () => {
  let save = enterFight('first-crossing', 0, 0);
  for (const rounds of [0, 1]) {
    const action = choose(save, 'retreat'), before = journeyView(save).combat;
    assert.deepEqual(battleResultAfterChoice(save, action), {
      tripId: save.trip.id, enemyName: before.enemyName, moveLabel: '脱身撤回', outcome: 'retreat', rounds,
      hp: before.hp, maxHp: before.maxHp, enemyHp: before.enemyHp, enemyMaxHp: before.enemyMaxHp, focus: before.focus,
    });
    const settled = act(save, action, context);
    assert.equal(settled.trip, null);
    assert.equal(settled.lastReport.won, false);
    assert.ok(validSave(settled));
    if (!rounds) save = act(save, choose(save, 'guard'), context);
  }
});

test('peaceful, disabled, unrelated and outdated choices never produce a result', () => {
  const trip = depart('first-crossing'), peaceful = choose(trip, 'rescue-boy');
  assert.equal(battleResultAfterChoice(trip, peaceful), null);
  const clue = act(trip, peaceful, context);
  assert.equal(journeyView(clue).afterCombat, false);
  assert.equal(battleResultAfterChoice(clue, choose(clue, journeyView(clue).choices[0].id)), null);
  const fight = enterFight('reed-channel', 1, 24);
  const action = choose(fight, 'skill');
  const spent = act(fight, action, context);
  assert.ok(journeyView(spent).choices.find(c => c.id === 'skill').disabled);
  assert.equal(battleResultAfterChoice(spent, choose(spent, 'skill')), null);
  for (const invalid of [null, { ...action, tripId:'another' }, { ...action, step:80 }, { ...action, type:'readReport' }, { ...action, choiceId:'unknown' }]) {
    assert.equal(battleResultAfterChoice(fight, invalid), null);
  }
  assert.equal(battleResultAfterChoice(null, action), null);
});
