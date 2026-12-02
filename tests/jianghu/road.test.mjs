import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { act, upgradeSave, validSave } from '../../shared/jianghu/index.js';
import { FATE_POOLS, roadView } from '../../shared/jianghu/road.js';
import { CHAPTERS, ROAD_ENDINGS } from '../../shared/jianghu/road-story.js';

const oldJourney = JSON.parse(readFileSync(new URL('../fixtures/jianghu-v2-active.json', import.meta.url))).active;
const draw = (seed, save = null) => act(save, {type:'drawFate', step:save?.road?.step || 0}, {seed});
const advance = (save, type, fields = {}) => act(save, {type, step:save.road.step, ...fields});
const start = seed => advance(draw(seed), 'acceptFate');
const clone = state => JSON.parse(JSON.stringify(state));

test('an atomic draw produces all three faces and two extra attribute points, including all opening combinations', () => {
  const combinations = new Set();
  const variations = new Map();
  for (let seed = 0; seed < 800; seed++) {
    const save = draw(seed);
    assert.deepEqual(save, draw(seed));
    const view = roadView(save);
    assert.equal(view.phase, 'draft');
    assert.equal(view.prologue.length > 12, true);
    const faces = Object.values(view.fate);
    const combination = faces.map(row => row.id).join('/');
    combinations.add(combination);
    const bonus = Object.keys(view.stats).map(stat => {
      const fixed = faces.reduce((sum, face) => sum + (face.stats[stat] || 0), 3);
      assert.equal(view.stats[stat], view.innateStats[stat] + view.gearStats[stat]);
      return view.innateStats[stat] - fixed;
    });
    assert.ok(bonus.every(value => value >= 0));
    assert.equal(bonus.reduce((x,y) => x+y,0), 2);
    variations.set(combination, (variations.get(combination) || new Set()).add(bonus.join(',')));
  }
  assert.equal(combinations.size, Object.values(FATE_POOLS).reduce((n, rows) => n * rows.length, 1));
  assert.ok([...variations.values()].every(rolls => rolls.size > 1));
});

test('old heroes are preserved once, including an active journey, and draft rerolls cannot nest archives', () => {
  const old = upgradeSave(clone(oldJourney));
  const original = clone(old);
  const first = draw(72, old);
  assert.deepEqual(first.legacy, original);
  assert.deepEqual(old, original);
  assert.equal(validSave(first), true);
  assert.deepEqual(upgradeSave(first), first);
  const reroll = draw(71, first);
  assert.equal(reroll.legacy, first.legacy);
  assert.equal(validSave({...first, legacy:first}), false);
  assert.equal(validSave({...first, road:{...first.road, other:true}}), false);
  const started = advance(reroll,'acceptFate');
  assert.throws(() => draw(7, started));
  assert.throws(() => act(started,{type:'roadChoice',step:1,choiceId:'fake'}), {code:'STALE_STEP'});
  assert.throws(() => advance(started,'roadContinue'));
  assert.equal(validSave({...started, road:{...started.road, path:['onward']}}), false);
  const legacyGear = act(null, {type:'create',sectId:'sword'});
  legacyGear.inventory.push('boat-vest','river-knot','rain-sword');
  legacyGear.equipment = {weapon:'rain-sword',armor:'boat-vest',charm:'river-knot'};
  const heir = roadView(draw(42, legacyGear));
  assert.deepEqual([heir.equipment.armor.id, heir.equipment.charm.id], ['boat-vest','river-knot']);
  assert.ok(!heir.inventory.some(item => item.id === 'rain-sword'));
  assert.equal(heir.gearStats.heart,1);
});

test('nine ordered scenes replay to the same results after refresh; both failed and successful choices unlock the next act', () => {
  const seenIdentities = new Set(), seenOrigins = new Set(), seenEvents = new Set(), seenEndings = new Set();
  const checks = new Set(), postures = new Set(), probabilities = new Map();
  let fights = 0, ties = 0, specialOrigin = 0, specialIdentity = 0, flagCalls = 0, wornItems = 0;
  for (let seed = 0; seed < 160; seed++) {
    let save = start(seed);
    let previousCoins = 0;
    for (let i = 0; i < 9; i++) {
      const v = roadView(save);
      assert.equal(v.phase,'event');
      assert.equal(v.index,i);
      assert.equal(v.chapter.id,CHAPTERS[i].id);
      assert.ok(CHAPTERS[i].events.some(event => event.id === v.event.id));
      const {origin,identity} = v.fate;
      seenIdentities.add(identity.id);
      seenOrigins.add(origin.id);
      seenEvents.add(v.event.id);
      if (v.event.origin) { assert.equal(v.event.origin, origin.id); specialOrigin++; }
      if (v.event.identity) { assert.equal(v.event.identity, identity.id); specialIdentity++; }
      if (v.event.after) { assert.ok(v.log.some(result => result.flag === v.event.after)); flagCalls++; }
      assert.equal(v.trigger.chance, Math.round(100 * v.trigger.weight / v.trigger.totalWeight));
      assert.ok(v.trigger.weight > 0 && v.trigger.chance > 0 && v.trigger.chance <= 100);
      if (v.event.weightStat) {
        const data = probabilities.get(v.event.id) || [];
        data.push([v.stats[v.event.weightStat], v.trigger.weight]);
        probabilities.set(v.event.id, data);
      }
      const choice = v.choices[(seed + i) % v.choices.length];
      assert.ok(choice.chance >= 15 && choice.chance <= 95);
      save = advance(save, 'roadChoice', {choiceId:choice.id});
      let after = roadView(save);
      assert.equal(after.result.chance, choice.chance);
      assert.equal(after.result.choiceLabel, choice.label);
      assert.equal(after.result.success, after.result.roll <= choice.chance);
      assert.ok(after.result.text && after.result.reason);
      checks.add(after.result.success);
      if (choice.combat) {
        fights++;
        assert.equal(after.phase,'combat');
        const resumed = roadView(clone(save));
        assert.deepEqual(resumed.combat, after.combat);
        assert.equal(resumed.result.choiceLabel, choice.label);
        const prior = save;
        for (let round = 0; after.phase === 'combat'; round++) {
          assert.ok(round < 8);
          const b = after.combat;
          postures.add(b.intent);
          const move = b.moves.find(row => row.id === (seed % 5 === 0 ? 'guard' : b.autoMove));
          assert.ok(move && !move.disabled);
          save = advance(save,'roadChoice',{choiceId:move.id});
          after = roadView(save);
          if (after.combat) {
            assert.equal(after.combat.hp, b.hp - move.taken);
            assert.equal(after.combat.enemyHp, b.enemyHp - move.harm);
          }
        }
        assert.ok(after.result.battleText);
        assert.throws(() => act(save,{type:'roadChoice',step:prior.road.step,choiceId:'guard'}), {code:'STALE_STEP'});
        if (after.result.battle === 'loss') ties++;
      }
      assert.equal(after.phase,'result');
      assert.equal(after.log.length, i + 1);
      assert.equal(after.coins,previousCoins + after.result.coins);
      previousCoins = after.coins;
      if (after.result.reward) {
        save = advance(save,'roadEquip',{itemId:after.result.reward.id});
        assert.equal(roadView(save).equipment[after.result.reward.slot].id, after.result.reward.id);
        assert.equal(advance(save,'roadEquip',{itemId:after.result.reward.id}), save);
        wornItems++;
      }
      if (seed < 3) assert.deepEqual(roadView(clone(save)),roadView(save));
      save = advance(save,'roadContinue');
    }
    assert.equal(validSave(clone(save)),true);
    const end = roadView(save);
    assert.equal(end.phase,'ending');
    assert.equal(end.log.length,9);
    assert.ok(ROAD_ENDINGS.some(row => row.id === end.ending.id));
    seenEndings.add(end.ending.id);
    assert.deepEqual(roadView(draw(seed + 1, save)).pastEndings.map(row => row.id), [end.ending.id]);
  }
  assert.equal(seenIdentities.size,3);
  assert.equal(seenOrigins.size,3);
  assert.equal(checks.size,2);
  assert.ok(fights && ties && wornItems && specialOrigin && specialIdentity && flagCalls);
  assert.equal(postures.size,3);
  assert.ok(seenEvents.size > 15);
  assert.ok(seenEndings.size >= 2);
  assert.ok([...probabilities.values()].some(entries => {
    const low = entries.reduce((a,b) => a[0] <= b[0] ? a : b);
    const high = entries.reduce((a,b) => a[0] >= b[0] ? a : b);
    return high[0] > low[0] && high[1] > low[1];
  }));
});
