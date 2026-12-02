import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MARKET_ROUNDS, MARKET_ROUND_MS } from '../shared/market.js';

export async function checkMarketApi({ app, pool, origin, owner, other }) {
  const endpoint = '/api/market/rooms';
  const post = (path, session, payload = {}) => app.inject({ method: 'POST', url: path, payload,
    headers: { cookie: session.cookie, origin, 'x-gejian-request': '1' } });
  const get = (path, session = {}) => app.inject({ url: path, headers: { cookie: session.cookie ?? '' } });
  function roomFrom(response, status = 200) {
    assert.equal(response.statusCode, status, response.body);
    return response.json().room;
  }
  async function expectError(response, status, code) {
    assert.equal(response.statusCode, status, response.body);
    assert.equal(response.json().code, `market/${code}`);
  }

  assert.equal((await get(endpoint)).statusCode, 401);
  await expectError(await post(endpoint, owner, { capacity: 5 }), 400, 'invalid-request');
  const created = roomFrom(await post(endpoint, owner, { capacity: 2, accountId: owner.uid }), 201);
  const path = `${endpoint}/${created.code}`;
  const bid = (session, action) => post(`${path}/bid`, session, action);
  const member = (room, session) => room.members.find(({ id }) => id === session.uid);
  const setDeadline = deadline => pool.execute(
    "UPDATE market_rooms SET state=JSON_SET(state,'$.deadline',?) WHERE code=?", [deadline, created.code]);
  try {
    assert.equal(created.status, 'waiting');
    await expectError(await post(`${path}/start`, owner), 409, 'not-ready');
    const preview = roomFrom(await get(path.toLowerCase(), other));
    assert.equal(preview.viewerId, other.uid);
    assert.deepEqual(preview.members.map(({ id }) => id), [owner.uid]);
    await expectError(await post(`${path}/join`, other, { accountId: owner.uid }), 409, 'account-changed');
    const joined = await Promise.all([post(`${path}/join`, other), post(`${path}/join`, other)]);
    for (const response of joined) assert.equal(roomFrom(response).members.length, 2);
    await expectError(await post(`${path}/start`, other), 403, 'host-only');

    const opened = roomFrom(await post(`${path}/start`, owner));
    assert.equal(opened.round, 1);
    assert.equal(opened.deadline - opened.serverNow, MARKET_ROUND_MS);
    const stall = opened.stalls.at(-1);
    const action = { round: 1, stallId: stall.id, amount: 2, actionId: randomUUID() };
    const submitted = roomFrom(await bid(owner, action));
    assert.deepEqual(submitted.myBid, { stallId: stall.id, amount: 2 });
    const opponent = roomFrom(await get(path, other));
    assert.equal(opponent.myBid, null);
    assert.deepEqual(opponent.history, []);
    assert.deepEqual(member(opponent, owner), { ...member(opened, owner), submitted: true });
    const listed = (await get(endpoint, other)).json().rooms.find(room => room.code === created.code);
    assert.equal(listed.myBid, null);
    assert.equal(member(listed, owner).chips, 10);
    await expectError(await bid(owner, { ...action, actionId: randomUUID() }), 409, 'already-submitted');

    const rivalBid = { ...action, actionId: randomUUID() };
    const responses = await Promise.all([bid(other, rivalBid), bid(other, rivalBid)]);
    for (const response of responses) {
      const revealed = roomFrom(response);
      assert.equal(revealed.round, 2);
      assert.equal(revealed.history.length, 1);
      assert.equal(revealed.history[0].stalls.find(({ id }) => id === stall.id).winnerId, null);
      assert.deepEqual(revealed.members.map(({ score, chips }) => [score, chips]), [[0, 8], [0, 8]]);
    }
    await expectError(await bid(owner, { ...action, amount: 1 }), 409, 'action-conflict');

    const second = roomFrom(await bid(owner, action));
    assert.equal(second.round, 2, 'a retry after the next round does not create a second bid');
    assert.equal(second.myBid, null);
    const secondStall = second.stalls.at(-1);
    const secondAction = { round: 2, stallId: secondStall.id, amount: 0, actionId: randomUUID() };
    roomFrom(await bid(owner, secondAction));
    const expired = Date.now() - 1000;
    await setDeadline(expired);
    await expectError(await bid(other, { ...secondAction, actionId: randomUUID() }), 409, 'round-changed');
    const third = roomFrom(await get(path, other));
    assert.equal(third.round, 3);
    assert.equal(third.deadline, expired + MARKET_ROUND_MS);
    assert.deepEqual(third.history[1].skipped, [other.uid]);
    assert.equal(member(third, owner).score, secondStall.points);
    assert.equal(member(third, owner).chips, 8);

    await setDeadline(Date.now() - MARKET_ROUND_MS * MARKET_ROUNDS);
    const finished = (await get(endpoint, owner)).json().rooms.find(room => room.code === created.code);
    assert.equal(finished.status, 'finished');
    assert.equal(finished.history.length, MARKET_ROUNDS);
    assert.equal(finished.deadline, null);
    const retry = roomFrom(await bid(owner, action));
    assert.deepEqual(retry.history, finished.history);
  } finally {
    await pool.execute('DELETE FROM market_rooms WHERE code=?', [created.code]);
  }
}
