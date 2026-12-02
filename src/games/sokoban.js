import { cancelMotion, enterBoard } from '../core/motion.js';
import { playSound } from '../core/sound.js';
import { formatElapsed, randomSeed } from '../core/utils.js';
import { LEVELS, createBoard, isSolved, movePlayer } from './sokoban-logic.js';

const directions = [
  ['up', '↑', '向上移动'], ['left', '←', '向左移动'],
  ['down', '↓', '向下移动'], ['right', '→', '向右移动']
];
const keyDirections = new Map([
  ['arrowup', 'up'], ['w', 'up'], ['arrowleft', 'left'], ['a', 'left'],
  ['arrowdown', 'down'], ['s', 'down'], ['arrowright', 'right'], ['d', 'right']
]);

let level = 1;
let ctx, controller, view, board, seed, won;
const history = [];
const getScoreFilter = () => ({ size: 900 + level, difficulty: 'normal' });
const progressKey = 'gejian:sokoban:completed:';
const completed = new Set();

function refreshProgress() {
  // Independent keys let two tabs finish different levels without overwriting each other.
  try {
    LEVELS.forEach((_, index) => {
      if (localStorage.getItem(progressKey + (index + 1)) === '1') completed.add(index + 1);
    });
  } catch { /* The in-memory record still works when storage is unavailable. */ }
  view.levels.forEach(button => {
    const number = Number(button.dataset.level);
    const done = completed.has(number);
    button.dataset.completed = String(done);
    button.setAttribute('aria-label', `第 ${number} 关 · ${LEVELS[number - 1].name}${done ? '，已通关' : ''}`);
  });
  view.progress.value = `本机已通关 ${completed.size} / ${LEVELS.length}`;
}

function render() {
  Array.from(view.grid.children).forEach((cell, index) => {
    const box = board.boxes.has(index);
    const player = board.player === index;
    cell.classList.toggle('box', box);
    cell.classList.toggle('player', player);
    const terrain = board.walls.has(index) ? '墙' : board.goals.has(index) ? '目标格' : '空地';
    const occupant = player ? '，小狐狸' : box ? '，木箱' : '';
    cell.setAttribute('aria-label', `第 ${Math.floor(index / board.width) + 1} 行第 ${index % board.width + 1} 列，${terrain}${occupant}`);
  });
  view.steps.textContent = board.steps;
  view.pushes.textContent = board.pushes;
  view.undo.disabled = !history.length || won;
  view.arrows.forEach(button => { button.disabled = won; });
}

function startLevel(number) {
  level = number;
  const definition = LEVELS[number - 1];
  board = createBoard(definition);
  history.length = 0;
  seed = randomSeed();
  won = false;
  ctx.closeVictory();
  ctx.timer.reset();
  ctx.setStatus('idle', '准备出发');
  ctx.setTitle(`第 ${number} 关 · ${definition.name}`);
  ctx.setPuzzleNumber(seed % 10000);

  view.levels.forEach(button => {
    button.setAttribute('aria-checked', String(Number(button.dataset.level) === number));
  });
  view.grid.setAttribute('aria-label', `${definition.name}，${board.height} 行 ${board.width} 列推箱棋盘`);
  view.grid.style.setProperty('--sokoban-cols', board.width);
  view.grid.dataset.facing = 'right';
  const cells = document.createDocumentFragment();
  for (let i = 0; i < board.width * board.height; i++) {
    const cell = document.createElement('span');
    cell.className = 'sokoban-cell';
    cell.classList.toggle('wall', board.walls.has(i));
    cell.classList.toggle('goal', board.goals.has(i));
    cell.dataset.cell = i;
    cell.setAttribute('role', 'img');
    cells.append(cell);
  }
  view.grid.replaceChildren(cells);
  render();
  enterBoard(view.grid);
}

function inputBlocked() {
  return document.hidden || !!document.querySelector('dialog[open]');
}

function move(direction) {
  if (won || inputBlocked()) return;
  const next = movePlayer(board, direction);
  if (next === board) return;
  history.push({ board, facing: view.grid.dataset.facing });
  const pushed = next.pushes > board.pushes;
  board = next;
  view.grid.dataset.facing = direction;
  won = isSolved(board);
  ctx.timer.start();
  ctx.setStatus('active');
  render();
  playSound(pushed ? 'fill' : 'click');
  if (won) {
    ctx.timer.stop();
    completed.add(level);
    try { localStorage.setItem(progressKey + level, '1'); } catch { /* Keep this session's progress. */ }
    refreshProgress();
    const elapsedSeconds = Math.max(1, ctx.timer.elapsed());
    ctx.reportWin({
      summary: `第 ${level} 关「${LEVELS[level - 1].name}」的木箱全部归位，用时 ${formatElapsed(elapsedSeconds)}，共走 ${board.steps} 步，推箱 ${board.pushes} 次。`,
      nextLabel: level === LEVELS.length ? '回到第一关' : '进入下一关',
      score: { ...getScoreFilter(), elapsedSeconds, puzzleId: seed % 10000, puzzleSeed: seed }
    });
  }
}

function undo() {
  if (won || !history.length || inputBlocked()) return;
  const previous = history.pop();
  board = previous.board;
  view.grid.dataset.facing = previous.facing;
  render();
  playSound('mark');
}

export default {
  id: 'sokoban', name: '林间推箱', icon: '▣', subtitle: 'SOKOBAN',
  howToTitle: '帮小狐狸把木箱推到菱形标记上',
  howTo: '<p>用<strong>方向键或 W A S D</strong>移动小狐狸，也可以点击棋盘下方的四向按钮。木箱前面有空位时，小狐狸可以把它往前推一格。</p><p>每次只能推一个木箱。木箱只能推，不能拉。把所有木箱推到<strong>菱形目标格</strong>即可过关。</p><p>走错时点「撤销一步」，也可以重玩本关。六个关卡可自由选择，同一关按通关用时排行。</p>',
  sizes: LEVELS.map((entry, index) => ({ value: 901 + index, label: `第 ${index + 1} 关 · ${entry.name}` })),
  difficulties: [{ value: 'normal', label: '标准' }],
  getScoreFilter,
  newGame() { startLevel(won ? level % LEVELS.length + 1 : level); },
  mount(context) {
    ctx = context;
    controller = new AbortController();
    const options = { signal: controller.signal };
    const { controlPanel, boardToolbar, gameRoot, desktopTip } = ctx.els;
    controlPanel.innerHTML = `<div class="field-group">
      <div class="field-label"><span>选择关卡</span><output id="sokobanProgress"></output></div>
      <div class="segmented sokoban-levels" role="radiogroup" aria-label="选择关卡">
        ${LEVELS.map((entry, index) => `<button type="button" role="radio" data-level="${index + 1}"><span>${String(index + 1).padStart(2, '0')}</span><small>${entry.name}</small></button>`).join('')}
      </div>
    </div>
    <div class="tile-score"><span>移动步数</span><strong id="sokobanSteps">0</strong></div>
    <div class="tile-score"><span>推箱次数</span><strong id="sokobanPushes">0</strong></div>
    <button type="button" class="primary-button" data-action="restart">↻ 重玩本关</button>
    <div class="mini-guide"><span class="guide-icon" aria-hidden="true">✦</span><p><strong>把木箱推到菱形标记上。</strong><br>留出绕行空间，避免推入墙角。</p></div>`;
    gameRoot.innerHTML = '<div class="sokoban-board" role="group" tabindex="0"></div>';
    boardToolbar.innerHTML = `<div class="sokoban-controls">
      <div class="sokoban-pad" role="group" aria-label="移动小狐狸">
        ${directions.map(([direction, arrow, label]) => `<button type="button" class="secondary-button" data-direction="${direction}" aria-label="${label}">${arrow}</button>`).join('')}
      </div>
      <button type="button" class="secondary-button" data-action="undo">↶ 撤销一步</button>
    </div>`;
    desktopTip.textContent = '方向键 / WASD 移动 · 木箱只能向前推一格';
    view = {
      grid: gameRoot.querySelector('.sokoban-board'),
      levels: controlPanel.querySelectorAll('[data-level]'),
      progress: controlPanel.querySelector('#sokobanProgress'),
      steps: controlPanel.querySelector('#sokobanSteps'),
      pushes: controlPanel.querySelector('#sokobanPushes'),
      arrows: boardToolbar.querySelectorAll('[data-direction]'),
      undo: boardToolbar.querySelector('[data-action="undo"]')
    };
    controlPanel.addEventListener('click', event => {
      if (inputBlocked()) return;
      const choice = event.target.closest('[data-level]');
      if (choice && Number(choice.dataset.level) !== level) startLevel(Number(choice.dataset.level));
      if (event.target.closest('[data-action="restart"]')) startLevel(level);
    }, options);
    boardToolbar.addEventListener('click', event => {
      const arrow = event.target.closest('[data-direction]');
      if (arrow) move(arrow.dataset.direction);
      if (event.target.closest('[data-action="undo"]')) undo();
    }, options);
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
          event.target.closest?.('input, select, textarea, [contenteditable]') || inputBlocked()) return;
      const direction = keyDirections.get(event.key.toLowerCase());
      if (direction && !won) {
        event.preventDefault();
        move(direction);
      }
    }, options);
    window.addEventListener('storage', event => {
      if (event.key === null || event.key.startsWith(progressKey)) refreshProgress();
    }, options);
    refreshProgress();
    const nextLevel = LEVELS.findIndex((_, index) => !completed.has(index + 1));
    startLevel(nextLevel < 0 ? 1 : nextLevel + 1);
  },
  unmount() {
    controller.abort();
    cancelMotion(view.grid);
    ctx.timer.stop();
    history.length = 0;
    ctx = view = board = null;
  }
};
