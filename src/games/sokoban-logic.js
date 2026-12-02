// Each tile is stored at y * width + x. Walls and targets stay fixed between moves.
export const LEVELS = [
  { name: '林间小径', rows: [
    '#######',
    '##   ##',
    '#@ $ .#',
    '##   ##',
    '#######',
  ] },
  { name: '树下转弯', rows: [
    '#######',
    '#  .  #',
    '#   $ #',
    '# @   #',
    '###   #',
    '#######',
  ] },
  { name: '绕过树桩', rows: [
    '########',
    '#     .#',
    '#  #   #',
    '#  $ # #',
    '#@     #',
    '########',
  ] },
  { name: '双木入仓', rows: [
    '########',
    '#.    .#',
    '#  #   #',
    '#  $ $ #',
    '#@     #',
    '########',
  ] },
  { name: '溪边窄道', rows: [
    '########',
    '#.. ####',
    '#    ###',
    '## $  @#',
    '#   $  #',
    '#   #  #',
    '########',
  ] },
  { name: '密林木场', rows: [
    '########',
    '#  ...##',
    '#  #   #',
    '# $  $ #',
    '#  $ # #',
    '## @   #',
    '########',
  ] },
];

export function createBoard({ rows }) {
  const width = rows[0].length;
  const walls = new Set();
  const goals = new Set();
  const boxes = new Set();
  let player = -1;
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const tile = row[x];
      const index = y * width + x;
      if (tile === '#') walls.add(index);
      if (tile === '.' || tile === '*' || tile === '+') goals.add(index);
      if (tile === '$' || tile === '*') boxes.add(index);
      if (tile === '@' || tile === '+') player = index;
    }
  });
  return { width, height: rows.length, walls, goals, boxes, player, steps: 0, pushes: 0 };
}

function adjacent(board, position, direction) {
  const { width, height } = board;
  switch (direction) {
    case 'left': return position % width > 0 ? position - 1 : -1;
    case 'right': return position % width < width - 1 ? position + 1 : -1;
    case 'up': return position >= width ? position - width : -1;
    case 'down': return position < width * (height - 1) ? position + width : -1;
    default: return -1;
  }
}

export function movePlayer(board, direction) {
  const player = adjacent(board, board.player, direction);
  if (player < 0 || board.walls.has(player)) return board;
  const steps = board.steps + 1;
  if (!board.boxes.has(player)) return { ...board, player, steps };

  const destination = adjacent(board, player, direction);
  if (destination < 0 || board.walls.has(destination) || board.boxes.has(destination)) return board;
  const boxes = new Set(board.boxes);
  boxes.delete(player);
  boxes.add(destination);
  return { ...board, boxes, player, steps, pushes: board.pushes + 1 };
}

export function isSolved(board) {
  if (!board.goals.size || board.goals.size !== board.boxes.size) return false;
  for (const goal of board.goals) if (!board.boxes.has(goal)) return false;
  return true;
}
