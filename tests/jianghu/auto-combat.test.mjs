import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseAutoMove } from '../../shared/jianghu/auto-combat.js';
import { act, CLUES, journeyView, SECTS } from '../../shared/jianghu/index.js';

test('自动交手只选可用招式，识别对手架势，保留剧情和撤退给玩家', () => {
  const openings = [{ id: 'strike' }, { id: 'guard' }, { id: 'retreat' }];
  const view = (intentId, canUseSkill) => ({
    phase: 'combat', combat: { intentId }, choices: [...openings, { id: 'skill', disabled: !canUseSkill }],
  });
  assert.equal(chooseAutoMove(view('heavy', true)), 'guard');
  assert.equal(chooseAutoMove(view('brace', true)), 'skill');
  assert.equal(chooseAutoMove(view('brace', false)), 'guard');
  assert.equal(chooseAutoMove(view('quick', false)), 'strike');
  assert.equal(chooseAutoMove({ ...view('heavy', false), choices: [{ id: 'retreat' }] }), null);
  for (const phase of ['event', 'clue', 'return']) {
    assert.equal(chooseAutoMove({ ...view('quick', true), phase }), null);
  }
  assert.equal(chooseAutoMove(null), null);
});

test('重击前可收势就直接得胜，读到护证机会优先保住目标', () => {
  const view = {
    phase: 'combat', combat: { intentId: 'heavy' }, choices: [
      { id: 'strike', forecast: { finish: 'victory', objective: 'lost' } },
      { id: 'guard', forecast: { objective: 'saved' } },
      { id: 'skill', forecast: { finish: 'victory', objective: 'saved' }, disabled: true },
      { id: 'retreat' },
    ],
  };
  assert.equal(chooseAutoMove(view), 'strike');
  view.combat.objective = { status: 'pending', move: 'guard' };
  assert.equal(chooseAutoMove(view), 'guard');
  view.choices[2].disabled = false;
  assert.equal(chooseAutoMove(view), 'skill');
});

test('原本想架招却会落败时改用能撑过去的一招，必败时照常出招', () => {
  const view = {
    phase: 'combat', combat: { intentId: 'heavy' }, choices: [
      { id: 'strike', forecast: {} }, { id: 'guard', forecast: { finish: 'defeat' } }, { id: 'retreat' },
    ],
  };
  assert.equal(chooseAutoMove(view), 'strike');
  view.choices[0].forecast.finish = 'defeat';
  assert.equal(chooseAutoMove(view), 'guard');
});

for (const school of SECTS) {
  test(school.name + '在三章交锋中按实际可用招式打完，每场都停在下一个选择', () => {
    for (const seed of [0, 47, 128]) {
      let save = act(null, { type: 'create', sectId: school.id });
      for (const [index, clue] of CLUES.entries()) {
        const tripId = 'battle-' + index;
        save = act(save, { type: 'dispatch', routeId: clue.routeId }, { now: 0, seed: seed + index, tripId });
        let rounds = 0;
        while (save.trip) {
          const scene = journeyView(save);
          let choiceId = chooseAutoMove(scene);
          if (scene.phase === 'combat') {
            assert.ok(scene.combat.intentId);
            assert.ok(scene.choices.some(c => c.id === choiceId && !c.disabled));
            rounds++;
          } else {
            assert.equal(choiceId, null);
            choiceId = scene.choices.find(c => !c.disabled).id;
          }
          save = act(save, { type: 'choose', tripId, step: scene.step, choiceId }, { now: 0 });
        }
        if ((index + 1) % 3 === 0) assert.ok(rounds > 0);
        assert.equal(save.lastReport.clueId, clue.id);
        if (save.lastReport.itemId) save = act(save, { type: 'equip', itemId: save.lastReport.itemId });
      }
      assert.ok(save.endingId);
    }
  });
}
