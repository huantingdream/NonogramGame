import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkDuelApi({ app, pool, origin, owner, other }) {
  const endpoint = '/api/duel/rooms';
  const send = (path, session, payload) => app.inject({ method: 'POST', url: path, payload,
    headers: { cookie: session.cookie, origin, 'x-gejian-request': '1' } });
  const get = (path, session) => app.inject({ url: path, headers: { cookie: session?.cookie ?? '' } });
  function readRoom(response, status = 200) {
    assert.equal(response.statusCode, status, response.body);
    return response.json().room;
  }
  const member = (room, session) => room.members.find(({ id }) => id === session.uid);
  const action = (round, move) => ({ round, move, actionId: randomUUID() });

  assert.equal((await get(endpoint)).statusCode, 401);
  const created = readRoom(await send(endpoint, owner, { accountId: owner.uid }), 201);
  const path = `${endpoint}/${created.code}`;
  const move = (session, input) => send(`${path}/move`, session, { accountId: session.uid, ...input });
  const choose = (session, classId) => send(`${path}/class`, session, { accountId: session.uid, classId });
  try {
    assert.equal(created.status, 'waiting');
    assert.equal(created.classSelection, true);
    assert.equal(created.specialsEnabled, true);
    assert.equal(member(created, owner).classSelected, false);
    const preview = readRoom(await get(path, other));
    assert.equal(preview.viewerId, other.uid);
    assert.equal(preview.members.length, 1);
    assert.equal((await send(`${path}/start`, owner, {})).statusCode, 409);
    const joins = await Promise.all([send(`${path}/join`, other, {}), send(`${path}/join`, other, {})]);
    for (const join of joins) assert.equal(readRoom(join).members.length, 2);
    assert.equal((await send(`${path}/start`, other, {})).statusCode, 403);
    assert.equal((await send(`${path}/start`, owner, {})).statusCode, 409, 'each player chooses a class');
    assert.equal((await choose(owner, 'unknown')).statusCode, 400);
    assert.equal(member(readRoom(await choose(owner, 'staff')), owner).classId, 'staff');
    assert.equal(member(readRoom(await choose(owner, 'swordsman')), owner).classId, 'swordsman');
    const hidden = readRoom(await get(path, other));
    assert.equal(member(hidden, owner).classSelected, true);
    assert.equal(member(hidden, owner).classId, null);
    assert.equal(member(hidden, owner).hp, member(preview, owner).hp, 'waiting HP cannot reveal the hidden class');
    const pickedOther = readRoom(await choose(other, 'blade'));
    assert.equal(member(pickedOther, other).classId, 'blade');
    assert.equal(member(readRoom(await get(path, owner)), other).classId, null);
    const start = readRoom(await send(`${path}/start`, owner, {}));
    assert.equal(start.round, 1);
    assert.deepEqual(start.members.map(({ classId, hp }) => [classId, hp]), [['swordsman', 16], ['blade', 18]]);
    assert.equal((await choose(owner, 'staff')).statusCode, 409, 'roles are locked after the match starts');
    assert.equal((await move(owner, action(1, 'heavy'))).statusCode, 409, 'heavy needs two energy');

    const charging = action(1, 'charge');
    const ownerState = readRoom(await move(owner, charging));
    assert.equal(ownerState.myMove, 'charge');
    assert.equal((await move(other, { ...action(1, 'strike'), accountId: owner.uid })).statusCode, 409);
    const opponentState = readRoom(await get(path, other));
    assert.equal(opponentState.myMove, null);
    assert.deepEqual(opponentState.history, []);
    assert.deepEqual(member(opponentState, owner), { ...member(start, owner), submitted: true });
    const opponentList = (await get(endpoint, other)).json().rooms.find(room => room.code === created.code);
    assert.equal(opponentList.myMove, null);
    assert.deepEqual(opponentList.history, []);

    const striking = action(1, 'strike');
    const reactions = await Promise.all([move(other, striking), move(other, striking)]);
    for (const reaction of reactions) {
      const state = readRoom(reaction);
      assert.equal(state.round, 2);
      assert.equal(state.history.length, 1);
      const [record] = state.history;
      assert.deepEqual(record.moves, { [owner.uid]: 'charge', [other.uid]: 'strike' });
      assert.ok(record.exchanges.some(event => event.type === 'interrupt' && event.actorId === other.uid &&
        event.targetId === owner.uid && event.damage === 3));
      assert.equal(member(state, owner).hp, 13);
      assert.equal(member(state, owner).energy, 0);
    }
    assert.equal(readRoom(await move(owner, charging)).round, 2, 'completed commands are safe to replay');
    assert.equal((await move(owner, { ...charging, move: 'guard' })).statusCode, 409);

    async function playRound(round, first, second) {
      readRoom(await move(owner, action(round, first)));
      const state = readRoom(await move(other, action(round, second)));
      return { state, record: state.history.at(-1) };
    }
    const guard = await playRound(2, 'guard', 'strike');
    assert.ok(guard.record.exchanges.some(event => event.type === 'guard' && event.actorId === owner.uid));
    assert.equal(member(guard.state, owner).hp, 13);
    assert.equal(member(guard.state, owner).energy, 1);

    const charge = await playRound(3, 'charge', 'charge');
    assert.equal(member(charge.state, owner).energy, 3);
    assert.equal(member(charge.state, other).energy, 2);
    assert.equal((await move(other, action(4, 'heavy'))).statusCode, 409, 'blade heavy requires three energy');
    const dodge = await playRound(4, 'heavy', 'dodge');
    assert.ok(dodge.record.exchanges.some(event => event.type === 'dodge' && event.actorId === other.uid));
    assert.equal(member(dodge.state, owner).energy, 1);
    assert.equal(member(dodge.state, other).hp, 18);
    const blade = await playRound(5, 'guard', 'heavy');
    assert.equal(member(blade.state, owner).hp, 10);
    assert.equal(member(blade.state, other).energy, 0);
    assert.ok(blade.record.exchanges.some(event => event.type === 'guard' && event.damage === 3));

    let finished = blade.state;
    for (let round = 6; round <= 9; round++) finished = (await playRound(round, 'strike', 'strike')).state;
    assert.equal(finished.status, 'finished');
    assert.equal(finished.endReason, 'knockout');
    assert.equal(finished.winnerId, other.uid);
    assert.equal(member(finished, owner).hp, 0);
    assert.equal(member(finished, other).hp, 2);
    assert.ok(finished.history.at(-1).exchanges.some(event => event.type === 'clash'));
    assert.deepEqual(readRoom(await move(owner, charging)).history, finished.history);
  } finally {
    await pool.execute('DELETE FROM duel_rooms WHERE code=?', [created.code]);
  }

  const special = readRoom(await send(endpoint, owner, {}), 201);
  const specialPath = `${endpoint}/${special.code}`;
  const specialMove = (session, input) => send(`${specialPath}/move`, session, input);
  try {
    readRoom(await send(`${specialPath}/join`, other, {}));
    readRoom(await send(`${specialPath}/class`, owner, { classId: 'staff' }));
    readRoom(await send(`${specialPath}/class`, other, { classId: 'blade' }));
    const started = readRoom(await send(`${specialPath}/start`, owner, {}));
    assert.equal(member(started, owner).hp, 20);
    assert.equal(member(started, owner).maxHp, 20);
    assert.equal((await specialMove(owner, action(1, 'special'))).statusCode, 409);
    async function play(round, first, second) {
      readRoom(await specialMove(owner, action(round, first)));
      return readRoom(await specialMove(other, action(round, second)));
    }
    await play(1, 'charge', 'charge');
    assert.equal((await specialMove(other, action(2, 'special'))).statusCode, 409, 'Blade needs three energy');
    await play(2, 'guard', 'charge');

    const counter = action(3, 'special');
    assert.equal(readRoom(await specialMove(owner, counter)).myMove, 'special');
    const hidden = readRoom(await get(specialPath, other));
    assert.equal(hidden.myMove, null);
    assert.equal(member(hidden, owner).energy, 2, 'a reserved counter does not leak its cost');
    const cleave = action(3, 'special');
    const retries = await Promise.all([specialMove(other, cleave), specialMove(other, cleave)]);
    for (const retry of retries) {
      const revealed = readRoom(retry);
      assert.equal(revealed.round, 4);
      assert.deepEqual(revealed.history.at(-1).exchanges, [
        { type: 'counter', actorId: owner.uid, targetId: other.uid, technique: 'staff', move: 'special', damage: 3 }
      ]);
      assert.equal(member(revealed, owner).hp, 20);
      assert.equal(member(revealed, owner).energy, 1);
      assert.equal(member(revealed, other).hp, 15);
      assert.equal(member(revealed, other).energy, 1);
    }

    await play(4, 'charge', 'charge');
    const chipped = await play(5, 'guard', 'special');
    assert.equal(member(chipped, owner).hp, 17);
    assert.ok(chipped.history.at(-1).exchanges.some(event => event.type === 'guard' && event.move === 'special' && event.damage === 3));
  } finally {
    await pool.execute('DELETE FROM duel_rooms WHERE code=?', [special.code]);
  }

  const extended = readRoom(await send(endpoint, owner, {}), 201);
  const extendedPath = `${endpoint}/${extended.code}`;
  try {
    readRoom(await send(`${extendedPath}/join`, other, {}));
    readRoom(await send(`${extendedPath}/class`, owner, { classId: 'swordsman' }));
    readRoom(await send(`${extendedPath}/class`, other, { classId: 'swordsman' }));
    readRoom(await send(`${extendedPath}/start`, owner, {}));
    const expired = Date.now() - 40 * 12 * 3600 * 1000;
    await pool.execute("UPDATE duel_rooms SET state=JSON_SET(state,'$.deadline',?) WHERE code=?", [expired, extended.code]);
    const resumed = readRoom(await get(extendedPath, owner));
    assert.equal(resumed.round, 1);
    assert.deepEqual(resumed.history, []);
    assert.ok(resumed.deadline > resumed.serverNow, 'two inactive players receive a new window without an empty fight');

    const longMove = (session, round, selected) => send(`${extendedPath}/move`, session, action(round, selected));
    let state;
    for (let round = 1; round <= 10; round++) {
      readRoom(await longMove(owner, round, 'guard'));
      state = readRoom(await longMove(other, round, 'guard'));
    }
    assert.equal(state.status, 'playing');
    assert.equal(state.round, 11);
    assert.equal(state.history.length, 10);
    const attackAfterTen = action(11, 'strike');
    const request = () => send(`${extendedPath}/move`, owner, attackAfterTen);
    assert.equal(readRoom(await request()).myMove, 'strike');
    assert.equal(readRoom(await longMove(other, 11, 'charge')).round, 12);
    const retry = readRoom(await request());
    assert.equal(retry.round, 12);
    assert.equal(retry.myMove, null);
    assert.equal(retry.history.at(-1).round, 11);
    assert.equal(member(retry, other).hp, 12);
    for (let round = 12; round <= 14; round++) {
      readRoom(await longMove(owner, round, 'strike'));
      state = readRoom(await longMove(other, round, 'charge'));
    }
    assert.equal(state.status, 'finished');
    assert.equal(state.round, 14);
    assert.equal(state.endReason, 'knockout');
    assert.equal(state.winnerId, owner.uid);
  } finally {
    await pool.execute('DELETE FROM duel_rooms WHERE code=?', [extended.code]);
  }

  const legacy = readRoom(await send(endpoint, owner, {}), 201);
  const legacyPath = `${endpoint}/${legacy.code}`;
  try {
    await pool.execute("UPDATE duel_rooms SET state=JSON_REMOVE(state, '$.classSelection', '$.specialsEnabled') WHERE code=?", [legacy.code]);
    readRoom(await send(`${legacyPath}/join`, other, {}));
    const started = readRoom(await send(`${legacyPath}/start`, owner, {}));
    assert.equal(started.classSelection, false);
    assert.equal(started.specialsEnabled, false);
    assert.deepEqual(started.members.map(({ classId, hp }) => [classId, hp]), [[null, 18], [null, 18]]);
    readRoom(await send(`${legacyPath}/move`, owner, action(1, 'strike')));
    const revealed = readRoom(await send(`${legacyPath}/move`, other, action(1, 'charge')));
    assert.equal(member(revealed, other).hp, 15, 'legacy matches keep existing move values');
  } finally {
    await pool.execute('DELETE FROM duel_rooms WHERE code=?', [legacy.code]);
  }
}
