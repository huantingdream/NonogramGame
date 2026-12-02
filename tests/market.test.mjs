import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MARKET_ROUND_MS, MARKET_ROUNDS, addMarketMember, advanceMarket, createMarket,
  projectMarket, startMarket, submitMarketBid
} from '../shared/market.js';

const players = [{ id: 'one', name: '甲' }, { id: 'two', name: '乙' }, { id: 'three', name: '丙' }];
const room = { code: '23456789AB', capacity: 3, hostId: 'one' };
const now = 100_000;

function started(count = players.length) {
  const [host, ...guests] = players.slice(0, count);
  return startMarket(guests.reduce(addMarketMember, createMarket(host, 0)), now);
}

function bid(playerId, stallId, amount, round = 1) {
  return { playerId, stallId, amount, round, actionId: `${playerId}-${round}` };
}

test('unrevealed bids expose only submission status and the viewer’s own choice', () => {
  const state = submitMarketBid(started(), bid('one', 'pastry', 3), now + 1);
  const forOpponent = projectMarket(state, room, 'two', now + 2);
  assert.deepEqual(forOpponent.members.map(({ chips, submitted }) => [chips, submitted]), [[10, true], [10, false], [10, false]]);
  assert.equal(forOpponent.myBid, null);
  assert.deepEqual(forOpponent.history, []);
  assert.deepEqual(projectMarket(state, room, 'one', now + 2).myBid, { stallId: 'pastry', amount: 3 });
});

test('all bids settle on the last submission, the highest tie flows no points, and retry does not pay twice', () => {
  const first = bid('one', 'pastry', 2);
  const second = bid('two', 'pastry', 2);
  const last = bid('three', 'tea', 0);
  let state = submitMarketBid(started(), first, now + 1);
  state = submitMarketBid(state, second, now + 2);
  assert.throws(() => submitMarketBid(state, { ...second, actionId: 'new' }, now + 2), { code: 'market/already-submitted' });
  state = submitMarketBid(state, last, now + 3);
  assert.equal(state.round, 2);
  assert.equal(state.deadline, now + 3 + MARKET_ROUND_MS);
  assert.deepEqual(state.members.map(({ chips, score }) => [chips, score]), [[8, 0], [8, 0], [10, 2]]);
  assert.deepEqual(state.history[0].stalls.find(stall => stall.id === 'pastry'), {
    id: 'pastry', points: 5, winnerId: null, bids: [{ playerId: 'one', amount: 2 }, { playerId: 'two', amount: 2 }]
  });
  assert.equal(submitMarketBid(state, last, now + 4), state);
  assert.throws(() => submitMarketBid(state, { ...last, amount: 1 }, now + 4), { code: 'market/action-conflict' });
  assert.throws(() => submitMarketBid(state, { ...last, actionId: 'new' }, now + 4), { code: 'market/round-changed' });
});

test('deadline settlement skips missing players, pays losers and advances from the scheduled deadline', () => {
  let state = submitMarketBid(started(), bid('one', 'pastry', 3), now + 1);
  state = submitMarketBid(state, bid('two', 'pastry', 2), now + 2);
  state = advanceMarket(state, now + 2 * MARKET_ROUND_MS + 5);
  assert.equal(state.round, 3);
  assert.equal(state.deadline, now + 3 * MARKET_ROUND_MS);
  assert.deepEqual(state.history.map(round => round.skipped), [['three'], ['one', 'two', 'three']]);
  assert.deepEqual(state.members.map(({ chips, score }) => [chips, score]), [[7, 5], [8, 0], [10, 0]]);
  state = advanceMarket(state, now + MARKET_ROUNDS * MARKET_ROUND_MS);
  const finished = projectMarket(state, room, 'one', now + MARKET_ROUNDS * MARKET_ROUND_MS);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.round, MARKET_ROUNDS);
  assert.equal(finished.deadline, null);
  assert.equal(finished.history.length, MARKET_ROUNDS);
  assert.deepEqual(finished.stalls, []);
  assert.equal(submitMarketBid(state, bid('one', 'pastry', 3), now + MARKET_ROUNDS * MARKET_ROUND_MS), state);
});

test('budget survives across rounds, and zero chips can still be bid on an open stall', () => {
  let state = started(2);
  for (let round = 1; round <= 3; round++) {
    const [first, last] = projectMarket(state, room, 'one', now).stalls;
    state = submitMarketBid(state, bid('one', first.id, 3, round), now + round);
    state = submitMarketBid(state, bid('two', last.id, 0, round), now + round);
  }
  const [open] = projectMarket(state, room, 'one', now).stalls;
  assert.equal(state.members[0].chips, 1);
  assert.throws(() => submitMarketBid(state, bid('one', open.id, 2, 4), now + 4), { code: 'market/insufficient-chips' });
  assert.throws(() => submitMarketBid(state, bid('one', 'lantern', 0, 4), now + 4), { code: 'market/stall-unavailable' });
  state = submitMarketBid(state, bid('one', open.id, 1, 4), now + 4);
  state = submitMarketBid(state, bid('two', open.id, 0, 4), now + 4);
  assert.equal(state.members[0].chips, 0);
  const [next] = projectMarket(state, room, 'one', now).stalls;
  state = submitMarketBid(state, bid('one', next.id, 0, 5), now + 5);
  assert.deepEqual(projectMarket(state, room, 'one', now).myBid, { stallId: next.id, amount: 0 });
});
