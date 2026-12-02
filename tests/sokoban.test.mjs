import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, createBoard, movePlayer, isSolved } from '../src/games/sokoban-logic.js';

test('a walk and two pushes finish the opening level without changing earlier boards', () => {
  const start = createBoard(LEVELS[0]);
  const walked = movePlayer(start, 'right');
  const pushed = movePlayer(walked, 'right');
  const finished = movePlayer(pushed, 'right');
  assert.deepEqual([walked.steps, walked.pushes], [1, 0]);
  assert.deepEqual([pushed.steps, pushed.pushes], [2, 1]);
  assert.deepEqual([finished.steps, finished.pushes], [3, 2]);
  assert.equal(walked.player, start.player + 1);
  const [startBox] = start.boxes;
  assert.deepEqual([...walked.boxes], [startBox]);
  assert.deepEqual([...pushed.boxes], [startBox + 1]);
  assert.deepEqual([...finished.boxes], [startBox + 2]);
  assert.equal(isSolved(finished), true);
  for (const earlier of [start, walked, pushed]) assert.equal(isSolved(earlier), false);
  assert.deepEqual(start, createBoard(LEVELS[0]));
});

test('a wall, a second box, or a wall behind a box blocks the entire move', () => {
  const board = createBoard({ rows: ['######', '#$@$$#', '######'] });
  for (const direction of ['up', 'down', 'left', 'right']) {
    assert.strictEqual(movePlayer(board, direction), board);
  }
  assert.deepEqual([board.steps, board.pushes], [0, 0]);
  assert.deepEqual([...board.boxes], [7, 9, 10]);
});

test('outer edges stop both walking and pushing without wrapping between rows', () => {
  for (const [rows, direction] of [
    [['@ ', '  '], 'up'], [['  ', ' @'], 'down'],
    [['  ', '@ '], 'left'], [[' @', '  '], 'right'],
    [[' $', ' @'], 'up'], [[' @', ' $'], 'down'],
    [['  ', '$@'], 'left'], [['@$', '  '], 'right'],
  ]) {
    const board = createBoard({ rows });
    assert.strictEqual(movePlayer(board, direction), board);
  }
});

test('targets under the player and boxes stay in place as their occupants move', () => {
  const board = createBoard({ rows: ['#######', '#+$ * #', '#######'] });
  assert.deepEqual([...board.goals], [8, 11]);
  assert.deepEqual([...board.boxes], [9, 11]);
  assert.equal(board.player, 8);
  const next = movePlayer(board, 'right');
  assert.deepEqual([...next.goals], [8, 11]);
  assert.equal(isSolved(next), false);
  const solved = createBoard({ rows: ['#######', '#@**  #', '#######'] });
  assert.equal(isSolved(solved), true);
});

// Only the player cell and box positions affect the possible future moves.
function stateKey(board) {
  return board.player + ':' + [...board.boxes].sort((a, b) => a - b).join(',');
}

function shortestSolution(start) {
  const queue = [start];
  const visited = new Set([stateKey(start)]);
  for (const board of queue) {
    if (isSolved(board)) return board.steps;
    for (const direction of ['up', 'right', 'down', 'left']) {
      const next = movePlayer(board, direction);
      if (next === board) continue;
      const key = stateKey(next);
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push(next);
    }
  }
  return Infinity;
}

test('all six authored levels are valid and solvable with progressively longer shortest paths', () => {
  assert.equal(LEVELS.length, 6);
  let previousSteps = 0;
  for (const level of LEVELS) {
    const board = createBoard(level);
    for (const row of level.rows) {
      assert.equal(row.length, board.width, level.name);
      assert.match(row, /^[# .@$*+]+$/);
    }
    assert.equal(level.rows.join('').match(/[@+]/g)?.length, 1, level.name);
    assert.equal(board.goals.size, board.boxes.size, level.name);
    assert.ok(board.boxes.size > 0 && !isSolved(board), level.name);
    const steps = shortestSolution(board);
    assert.ok(Number.isFinite(steps) && steps > previousSteps, level.name);
    previousSteps = steps;
  }
  assert.ok(createBoard(LEVELS.at(-1)).boxes.size >= 3);
});
