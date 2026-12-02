import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {} }) };
const { __testing: { uncover } } = await import('../src/games/minesweeper.js');

function boardAt(row, col) {
  const grid = value => Array.from({ length: 4 }, () => Array(4).fill(value));
  const mineField = grid(false), adjacent = grid(0), revealed = grid(false);
  mineField[0][1] = true;
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) adjacent[r][c] = 1;
  revealed[row][col] = true;
  return { mineField, adjacent, revealed, flags: grid(false), questions: grid(false), revealedCount: 1, over: false };
}

test('a clue opens neighbors only with an exact flag count, and empty cells do nothing', () => {
  const board = boardAt(0, 0);
  assert.equal(uncover(board, 0, 0), 'unchanged');
  board.flags[0][1] = board.flags[1][1] = true;
  assert.equal(uncover(board, 0, 0), 'unchanged');
  assert.equal(board.revealedCount, 1);
  const empty = boardAt(3, 3);
  assert.equal(uncover(empty, 3, 3), 'unchanged');
  assert.equal(empty.revealedCount, 1);
});

test('a corner chord preserves its flag and clears a question on a safe neighbor', () => {
  const board = boardAt(0, 0);
  board.flags[0][1] = true;
  board.questions[1][0] = true;
  assert.equal(uncover(board, 0, 0), 'opened');
  assert.equal(board.revealedCount, 3);
  assert.deepEqual(board.revealed[1], [true, true, false, false]);
  assert.equal(board.questions[1][0], false);
  assert.equal(board.flags[0][1], true);
  assert.equal(board.revealed[0][1], false);
  assert.equal(uncover(board, 0, 0), 'unchanged');
});

test('a chord expands connected blanks and counts the last safe cells once', () => {
  const board = boardAt(1, 1);
  board.flags[0][1] = true;
  assert.equal(uncover(board, 1, 1), 'opened');
  assert.equal(board.revealedCount, 15);
  assert.equal(board.revealed.flat().filter(Boolean).length, 15);
  assert.equal(uncover(board, 1, 1), 'unchanged');
  assert.equal(board.revealedCount, 15);
});

test('matching the clue with a misplaced flag uncovers the mine', () => {
  const board = boardAt(0, 0);
  board.flags[1][0] = true;
  board.questions[0][1] = true;
  assert.equal(uncover(board, 0, 0), 'mine');
  assert.equal(board.revealed[0][1], true);
  assert.equal(board.questions[0][1], false);
  assert.equal(board.revealed[1][0], false);
  board.over = true;
  assert.equal(uncover(board, 0, 0), 'unchanged');
});
