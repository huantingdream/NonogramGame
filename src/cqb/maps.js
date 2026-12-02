const terrain = {
  '#': { type: 'wall', detail: 'concrete' },
  R: { type: 'full', detail: 'rack' },
  V: { type: 'full', detail: 'vehicle' },
  S: { type: 'half', detail: 'barrier' },
  C: { type: 'half', detail: 'crate' },
};

function makeMap(id, name, description, rows, indoor, deployment) {
  const width = rows[0].length;
  const height = rows.length;
  const tiles = rows.flatMap((row, y) => Array.from(row, (symbol, x) => ({
    x,
    y,
    zone: indoor(x, y) ? 'indoor' : 'outdoor',
    ...(terrain[symbol] ?? { type: 'floor' }),
  })));
  return { id, name, description, width, height, tiles, deployment };
}

export const MAPS = [
  makeMap('depot', '青岬转运站', '仓库隔间连接两侧装卸场，穿过中央通道可以快速转场。', [
    '..................',
    '...####.######....',
    '...#...R.....#....',
    '...#...R.S...#..V.',
    '...#.........#..V.',
    '..........C.......',
    '.S.#..##..##.#.S..',
    '...#..##..##.#....',
    '.........C........',
    '.V.#...R.....#....',
    '.V.#...R..S..#....',
    '...#.........#....',
    '...####.######....',
    '..................',
  ], (x, y) => x >= 3 && x <= 13 && y >= 1 && y <= 12, {
    team: [[0, 1, 2, 5], [15, 8, 17, 12]],
    ffa: [[0, 0, 2, 2], [7, 0, 10, 2], [15, 1, 17, 4], [15, 10, 17, 13], [7, 11, 10, 13], [0, 9, 2, 12]],
  }),
  makeMap('courtyard', '回声中庭', '两侧走廊围合露天中庭，中央的矮障碍形成连续遮挡。', [
    '..................',
    '.###.######.####..',
    '.#...#.....#...#..',
    '.#...#..S..#...#..',
    '.#..R........R.#..',
    '......S..C........',
    '.#...R......R..#..',
    '.#...R..C...R..#..',
    '...........S......',
    '.#..R........R.#..',
    '.#...#..S..#...#..',
    '.#...#.....#...#..',
    '.###.######.####..',
    '..................',
  ], (x, y) => y >= 1 && y <= 12 && ((x >= 1 && x <= 5) || (x >= 11 && x <= 15)), {
    team: [[0, 2, 4, 4], [12, 9, 17, 12]],
    ffa: [[0, 0, 4, 3], [7, 0, 10, 3], [14, 1, 17, 4], [14, 10, 17, 13], [7, 10, 10, 13], [0, 9, 4, 12]],
  }),
];

export const cellKey = (x, y) => `${x},${y}`;

export function tileAt(map, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return undefined;
  return map.tiles[y * map.width + x];
}
