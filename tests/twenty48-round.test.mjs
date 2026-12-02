import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, createRound, restoreRound } from '../src/games/twenty48-round.js';

test('2048 keeps the original seeded tiles and advances the generator only on a valid slide', () => {
  const round = createRound(123);
  assert.deepEqual(round.board, [2,0,0,0, 2,0,0,0, 0,0,0,0, 0,0,0,0]);
  assert.equal(applyMove(round, 'left'), null);
  assert.equal(applyMove(round, 'diagonal'), null);
  assert.equal(round.moves, '');
  const move = applyMove(round, 'up');
  assert.deepEqual(move.merges, [0]);
  assert.deepEqual(move.movements, [{ from: 0, to: 0, value: 2 }, { from: 4, to: 0, value: 2 }]);
  assert.equal(move.spawned, 6);
  assert.equal(round.score, 4);
  assert.equal(round.moves, 'u');
  assert.deepEqual(round.board, [4,0,0,0, 0,0,2,0, 0,0,0,0, 0,0,0,0]);
});

test('2048 replay rebuilds score and tiles from successful moves and resumes the same random sequence', () => {
  const moves = ['up', 'left', 'right', 'down'];
  for (const seed of [0, 123, 0xffffffff]) {
    const round = createRound(seed);
    for (const direction of moves) applyMove(round, direction);
    const saved = { seed, moves: round.moves, elapsedSeconds: 0 };
    const resumed = restoreRound(JSON.parse(JSON.stringify(saved)));
    assert.ok(resumed);
    assert.deepEqual(resumed.board, round.board);
    assert.equal(resumed.score, round.score);
    assert.equal(resumed.moves, round.moves);
    for (const direction of [...moves, ...moves]) {
      assert.deepEqual(applyMove(resumed, direction), applyMove(round, direction));
      assert.deepEqual(resumed.board, round.board);
      assert.equal(resumed.score, round.score);
    }
    if (seed === 123) {
      const checkpoint = restoreRound(saved);
      assert.equal(checkpoint.score, 16);
      assert.deepEqual(checkpoint.board, [0,0,0,0, 0,0,0,0, 4,0,0,0, 0,2,0,8]);
    }
  }
});

test('2048 rejects incomplete, malformed and impossible checkpoints', () => {
  const valid = { seed: 123, moves: 'u', elapsedSeconds: 17 };
  assert.equal(restoreRound(null), null);
  for (const seed of [-1, 0x100000000, 1.5, '123']) assert.equal(restoreRound({ ...valid, seed }), null);
  for (const elapsedSeconds of [-1, .5, 2 ** 53, '0', undefined]) {
    assert.equal(restoreRound({ ...valid, elapsedSeconds }), null);
  }
  // Seed 123 starts with both tiles on the left edge: a left move could never have been recorded.
  for (const moves of ['', 'l', 'uz', 'U', ['u'], 'u'.repeat(8193)]) {
    assert.equal(restoreRound({ ...valid, moves }), null);
  }
});

test('2048 ends at 2048 or a blocked board and never reopens a finished run', () => {
  const win = createRound(0);
  win.board = [1024,1024,0,0, ...Array(12).fill(0)];
  assert.equal(applyMove(win, 'left').won, true);
  assert.equal(applyMove(win, 'right'), null);

  const round = createRound(9);
  let last;
  for (let i = 0; !round.over && i < 200; i++) {
    for (const direction of ['down', 'left', 'up', 'right']) {
      last = applyMove(round, direction);
      if (last) break;
    }
  }
  assert.equal(last?.lost, true);
  assert.equal(last.won, false);
  const record = { seed: round.seed, moves: round.moves, elapsedSeconds: 49 };
  assert.ok(restoreRound({ ...record, moves: record.moves.slice(0, -1) }));
  assert.equal(restoreRound(record), null);
  assert.equal(restoreRound({ ...record, moves: record.moves + 'r' }), null);
});
