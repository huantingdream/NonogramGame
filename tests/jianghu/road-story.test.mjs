import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { ITEMS } from '../../shared/jianghu/items.js';
import { CHAPTERS, ROAD_ENDINGS, roadEnding, roadPrologue } from '../../shared/jianghu/road-story.js';
import { FATE_POOLS } from '../../shared/jianghu/road.js';

test('every stop offers real choices and references available art and equipment', () => {
  const ids = new Set();
  const stats = new Set(['force', 'agility', 'sense', 'heart']);
  const items = new Set(ITEMS.map(item => item.id));
  function unique(id) {
    assert.ok(!ids.has(id), 'duplicate adventure id ' + id);
    ids.add(id);
  }
  for (const stop of CHAPTERS) {
    unique(stop.id);
    assert.ok(existsSync(new URL('../../public/assets/jianghu/' + stop.scene + '.webp', import.meta.url)), stop.scene);
    const openEvents = stop.events.filter(event => !event.origin && !event.identity && !event.after);
    assert.ok(openEvents.length >= 2, 'every fate needs alternative events at ' + stop.id);
    for (const event of stop.events) {
      unique(event.id);
      assert.ok(stats.has(event.weightStat), event.id);
      assert.ok(new Set(event.choices.map(choice => choice.stat)).size >= 2, event.id);
      for (const choice of event.choices) {
        unique(choice.id);
        assert.ok(stats.has(choice.stat), choice.id);
        assert.notEqual(choice.success, choice.failure);
        if (choice.reward) assert.ok(items.has(choice.reward), choice.reward);
        if (choice.combat) {
          assert.ok(event.choices.some(other => !other.combat), event.id);
          assert.ok(choice.combatAfter.win && choice.combatAfter.loss, choice.id);
        }
      }
    }
  }
});

test('every origin and identity can progress, and a player can actually earn each prerequisite before its event', () => {
  const reachableEvents = new Set();
  const openings = new Set();
  for (const origin of FATE_POOLS.origin) {
    for (const identity of FATE_POOLS.identity) {
      const prologue = roadPrologue({ origin: origin.id, identity: identity.id });
      assert.match(prologue, /石桥/);
      assert.doesNotMatch(prologue, /undefined/);
      openings.add(prologue);
      const earned = new Set();
      for (const stop of CHAPTERS) {
        const available = stop.events.filter(event =>
          (!event.origin || event.origin === origin.id) &&
          (!event.identity || event.identity === identity.id) &&
          (!event.after || earned.has(event.after)));
        assert.ok(available.some(event => !event.after), stop.id);
        // Eligibility is assessed before learning about flags earned at this stop.
        for (const event of available) {
          reachableEvents.add(event.id);
          for (const choice of event.choices) if (choice.flag) earned.add(choice.flag);
        }
      }
    }
  }
  assert.equal(openings.size, FATE_POOLS.origin.length * FATE_POOLS.identity.length);
  assert.deepEqual(reachableEvents, new Set(CHAPTERS.flatMap(stop => stop.events.map(event => event.id))));
});

test('returning to the same ending preserves its journal entry and recalls earlier choices', () => {
  for (const [finalFlag, earlierFlag, expected] of [
    ['ending-store', 'reserve-stock', 'public-store'],
    ['ending-neighbors', 'village-trust', 'neighbors'],
    ['ending-fields', 'early-launch', 'east-field'],
  ]) {
    const ordinary = roadEnding({ flags: [finalFlag], successes: 1, total: 9 });
    const remembered = roadEnding({ flags: [earlierFlag, finalFlag], successes: 2, total: 9 });
    assert.deepEqual(ordinary, ROAD_ENDINGS.find(entry => entry.id === expected));
    assert.equal(ordinary.id, remembered.id);
    assert.notEqual(ordinary.text, remembered.text);
  }
  assert.equal(roadEnding({ flags: [], successes: 0, total: 9 }).id, 'common-nursery');
  assert.equal(roadEnding({ flags: [], successes: 5, total: 9 }).id, 'in-season');
});
