import { makeSeededRandom } from '../core/utils.js';
import { canMove2048, trace2048 } from './puzzle-logic.js';

const directions = { l: 'left', r: 'right', u: 'up', d: 'down' };
const validDirections = Object.values(directions);
// Each valid move adds at least 2 to the sum. Before a win all 16 tiles are at most 1024.
const maxMoves = 8192;

function spawn(round) {
  const empty = [];
  round.board.forEach((value, index) => { if (value === 0) empty.push(index); });
  const index = empty[Math.floor(round.random() * empty.length)];
  round.board[index] = round.random() < .9 ? 2 : 4;
  return index;
}

export function createRound(seed) {
  const round = { seed, board: Array(16).fill(0), score: 0, moves: '', over: false, random: makeSeededRandom(seed) };
  spawn(round);
  spawn(round);
  return round;
}

export function applyMove(round, direction) {
  if (round.over || !validDirections.includes(direction)) return null;
  const { board, score, changed, merges, movements } = trace2048(round.board, direction);
  if (!changed) return null;
  round.board = board;
  round.score += score;
  round.moves += direction[0];
  const spawned = spawn(round);
  const won = board.includes(2048);
  const lost = !won && !board.includes(0) && !canMove2048(board);
  round.over = won || lost;
  return { spawned, merges, movements, won, lost };
}

export function restoreRound(data) {
  if (!data || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff ||
      typeof data.moves !== 'string' || !data.moves.length || data.moves.length > maxMoves ||
      !Number.isSafeInteger(data.elapsedSeconds) || data.elapsedSeconds < 0) return null;

  const round = createRound(data.seed);
  for (const code of data.moves) {
    const move = applyMove(round, directions[code]);
    if (!move || round.over) return null;
  }
  return round;
}
