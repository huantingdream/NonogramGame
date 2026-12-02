import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  DUEL_CLASS_IDS, DUEL_MAX_ENERGY, DUEL_MAX_HP, DUEL_ROUND_MS, addDuelMember,
  advanceDuel, createDuel, duelClass, isDuelAttack, projectDuel, resolveDuelRound, selectDuelClass, startDuel, submitDuelMove
} from '../shared/duel.js';

const north = { id: 'north', name: '北桥' };
const south = { id: 'south', name: '南岸' };
const room = { code: 'ABCDEFGHJK', hostId: north.id };
const lobby = () => addDuelMember(createDuel(north), south);
function begin() {
  const legacy = lobby();
  delete legacy.classSelection;
  delete legacy.specialsEnabled;
  return startDuel(legacy, 1000);
}
function beginWith(leftClass, rightClass) {
  const withLeft = selectDuelClass(lobby(), north.id, leftClass);
  return startDuel(selectDuelClass(withLeft, south.id, rightClass), 1000);
}
const choose = (state, playerId, move) => ({ playerId, move, round: state.round, actionId: randomUUID() });
const fighters = (northEnergy = 0, southEnergy = 0, hp = DUEL_MAX_HP) => [
  { id: north.id, hp, energy: northEnergy }, { id: south.id, hp, energy: southEnergy }
];
const armedFighters = (northClass, southClass) => [
  { id: north.id, classId: northClass, hp: duelClass(northClass).hp, energy: 3 },
  { id: south.id, classId: southClass, hp: duelClass(southClass).hp, energy: 3 }
];

test('a strike interrupts charging as one paired exchange without granting energy', () => {
  const members = fighters(0, 1);
  const turn = resolveDuelRound(1, members, { north: 'strike', south: 'charge' });
  assert.deepEqual(turn.exchanges, [
    { type: 'interrupt', actorId: north.id, targetId: south.id, move: 'strike', damage: 3 }
  ]);
  assert.equal(turn.after[1].hp, DUEL_MAX_HP - 3);
  assert.equal(turn.after[1].energy, 1);
  assert.equal(members[1].hp, DUEL_MAX_HP);
  assert.deepEqual(turn.before, members);
});

test('guard blocks quick attacks and cushions heavy ones while a successful dodge evades heavy', () => {
  const block = resolveDuelRound(1, fighters(0, 2), { north: 'guard', south: 'strike' });
  assert.deepEqual(block.exchanges, [
    { type: 'guard', actorId: north.id, targetId: south.id, move: 'strike', damage: 0, energy: 1 }
  ]);
  assert.equal(block.after[0].hp, DUEL_MAX_HP);
  assert.equal(block.after[0].energy, 1);
  const chip = resolveDuelRound(1, fighters(0, 2), { north: 'guard', south: 'heavy' });
  assert.equal(chip.exchanges[0].damage, 2);
  assert.deepEqual(chip.after.map(({ hp, energy }) => [hp, energy]), [[DUEL_MAX_HP - 2, 1], [DUEL_MAX_HP, 0]]);
  const evaded = resolveDuelRound(1, fighters(1, 2), { north: 'dodge', south: 'heavy' });
  assert.deepEqual(evaded.exchanges, [
    { type: 'dodge', actorId: north.id, targetId: south.id, move: 'heavy', energy: 1 }
  ]);
  assert.deepEqual(evaded.after.map(({ hp, energy }) => [hp, energy]), [[DUEL_MAX_HP, 2], [DUEL_MAX_HP, 0]]);
  const caught = resolveDuelRound(1, fighters(), { north: 'dodge', south: 'strike' });
  assert.equal(caught.exchanges[0].type, 'hit');
  assert.equal(caught.after[0].hp, DUEL_MAX_HP - 3);
});

test('unopposed charging is capped and quiet defense cannot farm energy', () => {
  const turn = resolveDuelRound(4, fighters(DUEL_MAX_ENERGY - 1, 0), { north: 'charge', south: 'guard' });
  assert.deepEqual(turn.exchanges, [
    { type: 'charge', actorId: north.id, energy: 1 }, { type: 'guard', actorId: south.id }
  ]);
  assert.deepEqual(turn.after.map(({ energy }) => energy), [DUEL_MAX_ENERGY, 0]);
  const missed = resolveDuelRound(4, fighters(), { north: 'dodge', south: 'guard' });
  assert.deepEqual(missed.exchanges, [
    { type: 'miss', actorId: north.id, targetId: south.id }, { type: 'guard', actorId: south.id }
  ]);
});

test('identical simultaneous strikes trade damage and can cause a double knockout', () => {
  let state = begin();
  for (let turn = 1; turn <= DUEL_MAX_HP / 3; turn++) {
    state = submitDuelMove(state, choose(state, north.id, 'strike'), 1000 + turn);
    state = submitDuelMove(state, choose(state, south.id, 'strike'), 1000 + turn);
  }
  assert.equal(state.status, 'finished');
  assert.equal(state.endReason, 'knockout');
  assert.equal(state.winnerId, null);
  assert.equal(state.deadline, null);
  const final = state.history.at(-1);
  assert.deepEqual(final.exchanges.map(({ type, actorId, targetId }) => [type, actorId, targetId]),
    [['clash', north.id, south.id], ['hit', north.id, south.id], ['hit', south.id, north.id]]);
  assert.deepEqual(final.after.map(({ hp }) => hp), [0, 0]);
});

test('actions stay private, reveals are deterministic and ambiguous retries are idempotent', () => {
  let state = begin();
  const charged = choose(state, north.id, 'charge');
  const returned = choose(state, south.id, 'strike');
  assert.throws(() => submitDuelMove(state, choose(state, north.id, 'heavy'), 1100),
    { code: 'duel/insufficient-energy' });
  state = submitDuelMove(state, charged, 1100);
  assert.strictEqual(submitDuelMove(state, charged, 1101), state);
  assert.throws(() => submitDuelMove(state, choose(state, north.id, 'strike'), 1101),
    { code: 'duel/already-submitted' });
  const privateRoom = projectDuel(state, room, north.id, 1101);
  const publicRoom = projectDuel(state, room, south.id, 1101);
  assert.equal(privateRoom.myMove, 'charge');
  assert.equal(publicRoom.myMove, null);
  assert.equal(publicRoom.members[0].submitted, true);
  assert.equal(publicRoom.members[0].energy, 0);
  assert.equal(publicRoom.history.length, 0);
  assert.equal('submissions' in publicRoom, false);
  state = submitDuelMove(state, returned, 1102);
  assert.equal(state.round, 2);
  assert.equal(state.deadline, 1102 + DUEL_ROUND_MS);
  assert.deepEqual(state.history[0].moves, { north: 'charge', south: 'strike' });
  assert.strictEqual(submitDuelMove(state, charged, 1103), state);
  assert.throws(() => submitDuelMove(state, { ...charged, move: 'guard' }, 1103),
    { code: 'duel/action-conflict' });
});

test('elapsed rounds advance from scheduled deadlines and an active opponent can win by forfeit', () => {
  let state = begin();
  const firstDeadline = state.deadline;
  for (let turn = 1; turn <= 3; turn++) {
    const deadline = state.deadline;
    state = submitDuelMove(state, choose(state, north.id, 'guard'), deadline - 1);
    state = advanceDuel(state, deadline + 100);
    const result = state.history.at(-1);
    assert.equal(result.moves.south, 'idle');
    assert.ok(result.exchanges.some(exchange => exchange.type === 'idle' && exchange.actorId === south.id));
  }
  assert.equal(state.status, 'finished');
  assert.equal(state.round, 3);
  assert.equal(state.winnerId, north.id);
  assert.equal(state.endReason, 'forfeit');
  assert.throws(() => submitDuelMove(state, { playerId: south.id, round: 1, move: 'strike', actionId: randomUUID() }, firstDeadline),
    { code: 'duel/round-changed' });
});

test('expired windows with neither move keep the same round open without empty replays', () => {
  const started = begin();
  const delayed = choose(started, north.id, 'guard');
  const now = started.deadline + 200 * DUEL_ROUND_MS + 15;
  const resumed = advanceDuel(started, now);
  assert.deepEqual(resumed, { ...started, deadline: started.deadline + 201 * DUEL_ROUND_MS });
  assert.strictEqual(advanceDuel(resumed, now), resumed);
  const sealed = submitDuelMove(resumed, delayed, now);
  assert.equal(projectDuel(sealed, room, north.id, now).myMove, 'guard');
  assert.equal(projectDuel(sealed, room, south.id, now).myMove, null);

  const later = sealed.deadline + 300 * DUEL_ROUND_MS;
  const settled = advanceDuel(sealed, later);
  assert.equal(settled.deadline, later + DUEL_ROUND_MS);
  assert.equal(settled.status, 'playing');
  assert.equal(settled.round, 2);
  assert.equal(settled.history.length, 1);
  assert.deepEqual(settled.history[0].moves, { north: 'guard', south: 'idle' });
  assert.strictEqual(submitDuelMove(settled, delayed, later), settled);
});

test('new duels let players independently revise secret roles until both lock in by starting', () => {
  assert.deepEqual(DUEL_CLASS_IDS, ['swordsman', 'staff', 'blade']);
  assert.throws(() => startDuel(lobby(), 1000), { code: 'duel/classes-not-ready' });
  const selection = selectDuelClass(lobby(), north.id, 'staff');
  assert.strictEqual(selectDuelClass(selection, north.id, 'staff'), selection);
  assert.throws(() => startDuel(selection, 1000), { code: 'duel/classes-not-ready' });

  const northView = projectDuel(selection, room, north.id, 1000);
  const southView = projectDuel(selection, room, south.id, 1000);
  assert.equal(northView.classSelection, true);
  assert.deepEqual(northView.members.map(({ classId, classSelected }) => [classId, classSelected]),
    [['staff', true], [null, false]]);
  assert.equal(northView.members[0].maxHp, 20);
  assert.deepEqual(southView.members.map(({ hp, maxHp, classId, classSelected }) => [hp, maxHp, classId, classSelected]),
    [[DUEL_MAX_HP, null, null, true], [DUEL_MAX_HP, null, null, false]]);

  const revised = selectDuelClass(selection, north.id, 'swordsman');
  const bothReady = selectDuelClass(revised, south.id, 'blade');
  const inviteView = projectDuel(bothReady, room, 'guest', 1000);
  assert.deepEqual(inviteView.members.map(({ classId, classSelected }) => [classId, classSelected]), [[null, true], [null, true]]);
  const started = startDuel(bothReady, 1000);
  const publicView = projectDuel(started, room, south.id, 1000);
  assert.deepEqual(publicView.members.map(({ hp, energy, classId }) => [hp, energy, classId]),
    [[16, 0, 'swordsman'], [18, 0, 'blade']]);
  assert.throws(() => selectDuelClass(started, south.id, 'staff'), { code: 'duel/class-selection-closed' });
});

test('class attacks preserve counter relationships while varying fast strikes and guarded heavy damage', () => {
  const sword = { ...north, classId: 'swordsman', hp: 16, energy: 2 };
  const staff = { ...north, classId: 'staff', hp: 22, energy: 2 };
  const blade = { ...south, classId: 'blade', hp: 18, energy: 3 };
  assert.equal(resolveDuelRound(1, [sword, blade], { north: 'strike', south: 'charge' }).exchanges[0].damage, 4);
  assert.equal(resolveDuelRound(1, [staff, blade], { north: 'strike', south: 'dodge' }).exchanges[0].damage, 2);

  const staffBlock = resolveDuelRound(1, [staff, blade], { north: 'guard', south: 'heavy' });
  assert.deepEqual(staffBlock.after.map(({ hp, energy }) => [hp, energy]), [[21, 3], [18, 0]]);
  assert.equal(staffBlock.exchanges[0].damage, 1);
  const swordBlock = resolveDuelRound(1, [sword, blade], { north: 'guard', south: 'heavy' });
  assert.equal(swordBlock.exchanges[0].damage, 3);
  const evaded = resolveDuelRound(1, [sword, blade], { north: 'dodge', south: 'heavy' });
  assert.deepEqual(evaded.after.map(({ hp, energy }) => [hp, energy]), [[16, 3], [18, 0]]);
  const clash = resolveDuelRound(1, [sword, blade], { north: 'strike', south: 'heavy' });
  assert.deepEqual(clash.exchanges.map(({ type, damage }) => [type, damage]), [['clash', undefined], ['hit', 4], ['hit', 7]]);
  assert.deepEqual(clash.after.map(({ hp, energy }) => [hp, energy]), [[9, 2], [14, 0]]);
});

test('only the blade class needs three energy to submit a heavy move', () => {
  let state = beginWith('blade', 'staff');
  state = submitDuelMove(state, choose(state, north.id, 'charge'), 1001);
  state = submitDuelMove(state, choose(state, south.id, 'charge'), 1001);
  assert.deepEqual(state.members.map(({ energy }) => energy), [2, 2]);
  assert.equal(duelClass(state.members[0].classId).heavyCost, 3);
  assert.throws(() => submitDuelMove(state, choose(state, north.id, 'heavy'), 1002),
    { code: 'duel/insufficient-energy' });
  state = submitDuelMove(state, choose(state, north.id, 'guard'), 1002);
  state = submitDuelMove(state, choose(state, south.id, 'heavy'), 1002);
  assert.deepEqual(state.members.map(({ energy }) => energy), [3, 0]);
  state = submitDuelMove(state, choose(state, north.id, 'heavy'), 1003);
  state = submitDuelMove(state, choose(state, south.id, 'guard'), 1003);
  assert.deepEqual(state.members.map(({ hp, energy }) => [hp, energy]), [[16, 0], [19, 1]]);
});

test('both existing and new rooms continue after ten rounds and can finish by knockout', () => {
  for (const started of [begin(), beginWith('swordsman', 'staff')]) {
    let state = started;
    let roundEleven;
    for (let round = 1; round <= 16; round++) {
      const left = choose(state, north.id, round === 1 ? 'strike' : 'guard');
      const right = choose(state, south.id, round === 1 ? 'charge' : 'guard');
      if (round === 11) roundEleven = left;
      state = submitDuelMove(state, left, 1100);
      state = submitDuelMove(state, right, 1100);
      assert.equal(state.status, 'playing');
      assert.equal(state.round, round + 1);
    }
    assert.equal(state.history.length, 16);
    assert.equal(state.history[10].round, 11);
    assert.strictEqual(submitDuelMove(state, roundEleven, 1101), state);
    assert.equal(state.winnerId, null);
    const damage = duelClass(state.members[0].classId).strikeDamage;
    assert.deepEqual(state.members.map(member => member.hp), [started.members[0].hp, started.members[1].hp - damage]);
    const hits = Math.ceil(state.members[1].hp / damage);
    for (let attack = 0; attack < hits; attack++) {
      state = submitDuelMove(state, choose(state, north.id, 'strike'), 1102);
      state = submitDuelMove(state, choose(state, south.id, 'charge'), 1102);
    }
    assert.equal(state.status, 'finished');
    assert.equal(state.endReason, 'knockout');
    assert.equal(state.winnerId, north.id);
    assert.equal(state.round, 16 + hits);
    assert.equal(state.history.at(-1).after[1].hp, 0);
  }
});

test('pre-special class rooms retain the Staff’s original health cap and completed results', () => {
  const waiting = lobby();
  delete waiting.specialsEnabled;
  const chosen = selectDuelClass(selectDuelClass(waiting, north.id, 'swordsman'), south.id, 'staff');
  const oldStarted = startDuel(chosen, 1000);
  assert.deepEqual(projectDuel(oldStarted, room, north.id, 1000).members.map(({ hp, maxHp }) => [hp, maxHp]), [[16, 16], [22, 22]]);
  const finished = {
    ...oldStarted, status: 'finished', round: 10, deadline: null, endReason: 'round-limit', winnerId: south.id,
    members: oldStarted.members.map((member, index) => ({ ...member, hp: index === 0 ? 8 : 13 }))
  };
  assert.strictEqual(advanceDuel(finished, oldStarted.deadline), finished);
  const saved = projectDuel(finished, room, north.id, oldStarted.deadline);
  assert.equal(saved.round, 10);
  assert.equal(saved.endReason, 'round-limit');
  assert.equal(saved.winnerId, south.id);
});

test('Sword counters only a quick strike and pays for a missed read', () => {
  const members = armedFighters('swordsman', 'staff');
  assert.equal(isDuelAttack('special', 'swordsman'), false);
  const quick = resolveDuelRound(1, members, { north: 'special', south: 'strike' });
  assert.deepEqual(quick.exchanges, [
    { type: 'counter', technique: 'swordsman', actorId: north.id, targetId: south.id, move: 'strike', damage: 3 }
  ]);
  assert.deepEqual(quick.after.map(({ hp, energy }) => [hp, energy]), [[16, 2], [17, 3]]);

  const heavy = resolveDuelRound(1, members, { north: 'special', south: 'heavy' });
  assert.deepEqual(heavy.exchanges, [
    { type: 'hit', actorId: south.id, targetId: north.id, move: 'heavy', damage: 5 },
    { type: 'special-miss', technique: 'swordsman', actorId: north.id, targetId: south.id, move: 'special' }
  ]);
  assert.deepEqual(heavy.after.map(({ hp, energy }) => [hp, energy]), [[11, 2], [20, 1]]);

  const charged = resolveDuelRound(1, members, { north: 'special', south: 'charge' });
  assert.deepEqual(charged.exchanges.map(({ type }) => type), ['special-miss', 'charge']);
  assert.deepEqual(charged.after.map(({ hp, energy }) => [hp, energy]), [[16, 2], [20, 4]]);
});

test('Staff counters heavy attacks including Blade’s special, but takes quick strike damage normally', () => {
  const members = armedFighters('staff', 'blade');
  assert.equal(isDuelAttack('special', 'staff'), false);
  for (const attack of ['heavy', 'special']) {
    const turn = resolveDuelRound(2, members, { north: 'special', south: attack });
    assert.deepEqual(turn.exchanges, [
      { type: 'counter', technique: 'staff', actorId: north.id, targetId: south.id, move: attack, damage: 3 }
    ]);
    assert.deepEqual(turn.after.map(({ hp, energy }) => [hp, energy]), [[20, 2], [15, 0]]);
  }
  const quick = resolveDuelRound(2, members, { north: 'special', south: 'strike' });
  assert.deepEqual(quick.exchanges.map(({ type }) => type), ['hit', 'special-miss']);
  assert.deepEqual(quick.after.map(({ hp, energy }) => [hp, energy]), [[17, 2], [18, 3]]);
  const bothCounter = resolveDuelRound(2, armedFighters('staff', 'swordsman'), { north: 'special', south: 'special' });
  assert.deepEqual(bothCounter.exchanges.map(({ type }) => type), ['special-miss', 'special-miss']);
  assert.deepEqual(bothCounter.after.map(({ hp, energy }) => [hp, energy]), [[20, 2], [16, 2]]);
});

test('Blade’s special improves guard damage while dealing less direct damage than its ordinary heavy', () => {
  assert.equal(isDuelAttack('special', 'blade'), true);
  for (const [opponent, blockedDamage] of [['swordsman', 4], ['staff', 3]]) {
    const guarded = resolveDuelRound(1, armedFighters('blade', opponent), { north: 'special', south: 'guard' });
    assert.deepEqual(guarded.exchanges, [
      { type: 'guard', actorId: south.id, targetId: north.id, move: 'special', technique: 'blade', damage: blockedDamage, energy: 1 }
    ]);
    assert.deepEqual(guarded.after.map(({ energy }) => energy), [0, 4]);
  }
  const members = armedFighters('blade', 'swordsman');
  const evaded = resolveDuelRound(1, members, { north: 'special', south: 'dodge' });
  assert.deepEqual(evaded.exchanges.map(({ type, technique }) => [type, technique]), [['dodge', 'blade']]);
  assert.deepEqual(evaded.after.map(({ hp, energy }) => [hp, energy]), [[18, 0], [16, 4]]);
  const interrupted = resolveDuelRound(1, members, { north: 'special', south: 'charge' });
  assert.deepEqual(interrupted.exchanges, [
    { type: 'interrupt', actorId: north.id, targetId: south.id, move: 'special', technique: 'blade', damage: 6 }
  ]);
  assert.deepEqual(interrupted.after.map(({ hp, energy }) => [hp, energy]), [[18, 0], [10, 3]]);
  const traded = resolveDuelRound(1, members, { north: 'special', south: 'strike' });
  assert.deepEqual(traded.exchanges.map(({ type, damage }) => [type, damage]), [['clash', undefined], ['hit', 6], ['hit', 4]]);
  assert.deepEqual(traded.after.map(({ hp, energy }) => [hp, energy]), [[14, 0], [10, 3]]);
  const wrongCounter = resolveDuelRound(1, members, { north: 'special', south: 'special' });
  assert.deepEqual(wrongCounter.exchanges.map(({ type }) => type), ['hit', 'special-miss']);
  assert.deepEqual(wrongCounter.after.map(({ hp, energy }) => [hp, energy]), [[18, 0], [10, 2]]);
});

test('special submissions require the new room rules, are private in flight and charge once on retries', () => {
  let state = beginWith('swordsman', 'blade');
  assert.equal(projectDuel(state, room, south.id, 1000).specialsEnabled, true);
  assert.throws(() => submitDuelMove(state, choose(state, north.id, 'special'), 1000), { code: 'duel/insufficient-energy' });
  state = submitDuelMove(state, choose(state, north.id, 'charge'), 1001);
  state = submitDuelMove(state, choose(state, south.id, 'charge'), 1001);
  assert.throws(() => submitDuelMove(state, choose(state, south.id, 'special'), 1002), { code: 'duel/insufficient-energy' });

  const existing = { ...state };
  delete existing.specialsEnabled;
  assert.equal(projectDuel(existing, room, north.id, 1002).specialsEnabled, false);
  assert.throws(() => submitDuelMove(existing, choose(existing, north.id, 'special'), 1002), { code: 'duel/special-unavailable' });
  const waiting = lobby();
  delete waiting.specialsEnabled;
  const oldStarted = startDuel(selectDuelClass(selectDuelClass(waiting, north.id, 'swordsman'), south.id, 'blade'), 1002);
  assert.equal(projectDuel(oldStarted, room, south.id, 1002).specialsEnabled, false);

  const special = choose(state, north.id, 'special');
  state = submitDuelMove(state, special, 1002);
  assert.strictEqual(submitDuelMove(state, special, 1003), state);
  assert.equal(projectDuel(state, room, north.id, 1003).myMove, 'special');
  const publicRoom = projectDuel(state, room, south.id, 1003);
  assert.equal(publicRoom.myMove, null);
  assert.equal(publicRoom.members[0].energy, 2);
  assert.equal(publicRoom.members[0].submitted, true);
  assert.equal(publicRoom.history.length, 1);
  state = submitDuelMove(state, choose(state, south.id, 'strike'), 1004);
  assert.equal(state.history[1].exchanges[0].type, 'counter');
  assert.deepEqual(state.members.map(({ hp, energy }) => [hp, energy]), [[16, 1], [15, 2]]);
  assert.strictEqual(submitDuelMove(state, special, 1005), state);
});

test('both counters are available immediately after earning one energy from a successful guard', () => {
  for (const role of ['swordsman', 'staff']) {
    let state = beginWith(role, 'swordsman');
    state = submitDuelMove(state, choose(state, north.id, 'guard'), 1001);
    state = submitDuelMove(state, choose(state, south.id, 'strike'), 1001);
    assert.equal(state.members[0].energy, 1);
    state = submitDuelMove(state, choose(state, north.id, 'special'), 1002);
    state = submitDuelMove(state, choose(state, south.id, 'charge'), 1002);
    assert.equal(state.members[0].energy, 0);
    assert.equal(state.history.at(-1).exchanges[0].type, 'special-miss');
  }
});
