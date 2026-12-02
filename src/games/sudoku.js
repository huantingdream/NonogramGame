import { pop, enterBoard } from '../core/motion.js';
// 数独：9 × 9，每行、每列、每个 3 × 3 宫填入 1–9 且不重复。
// 题目由种子确定性生成：先填出完整解，再在保证唯一解的前提下对称挖空。

import { makeSeededRandom, randomSeed, waitForNextFrame, selectOption, showToast, shuffle } from "../core/utils.js";

const difficultyConfig = {
  easy: { label: "简单", givens: 40, description: "给出 40 个数字，轻松上手" },
  normal: { label: "普通", givens: 32, description: "给出 32 个数字，需要推理" },
  hard: { label: "困难", givens: 26, description: "只给 26 个数字，烧脑挑战" }
};

const GRID_SIZE = 9;
const digits = "123456789";

const state = {
  difficulty: "easy",
  solution: null,   // 完整答案 9x9
  givens: null,     // boolean 9x9，是否为题目给出
  player: null,     // 0 表示空格
  notes: null,      // 每格以升序字符串记录手写候选，如 "258"。
  mode: "fill",
  selected: null,   // [row, col]
  history: [],
  completed: false,
  generating: false,
  generationRequestId: 0,
  puzzleId: 0,
  puzzleSeed: 0,
  active: false
};

let ctx = null;
let els = {};
const cleanups = [];

// ---------------------------------------------------------------------------
// 题目生成
// ---------------------------------------------------------------------------

function emptyGrid() {
  return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
}

function isValidPlacement(grid, row, col, value) {
  for (let index = 0; index < GRID_SIZE; index += 1) {
    if (grid[row][index] === value || grid[index][col] === value) return false;
  }
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let r = boxRow; r < boxRow + 3; r += 1) {
    for (let c = boxCol; c < boxCol + 3; c += 1) {
      if (grid[r][c] === value) return false;
    }
  }
  return true;
}

function findEmptyCell(grid) {
  for (let row = 0; row < GRID_SIZE; row += 1) {
    for (let col = 0; col < GRID_SIZE; col += 1) {
      if (grid[row][col] === 0) return [row, col];
    }
  }
  return null;
}

function fillGrid(grid, random) {
  const empty = findEmptyCell(grid);
  if (!empty) return true;
  const [row, col] = empty;
  const numbers = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], random);
  for (const value of numbers) {
    if (!isValidPlacement(grid, row, col, value)) continue;
    grid[row][col] = value;
    if (fillGrid(grid, random)) return true;
    grid[row][col] = 0;
  }
  return false;
}

function countSolutions(grid, limit = 2) {
  let count = 0;

  function search() {
    if (count >= limit) return;
    const empty = findEmptyCell(grid);
    if (!empty) {
      count += 1;
      return;
    }
    const [row, col] = empty;
    for (let value = 1; value <= 9; value += 1) {
      if (!isValidPlacement(grid, row, col, value)) continue;
      grid[row][col] = value;
      search();
      grid[row][col] = 0;
      if (count >= limit) return;
    }
  }

  search();
  return count;
}

// 在保证唯一解的前提下，中心对称地挖空到目标提示数。
async function digHoles(solution, givensTarget, random, isCurrent) {
  const puzzle = solution.map((row) => [...row]);
  let remaining = GRID_SIZE * GRID_SIZE;

  // 中心对称的格子对，随机顺序处理。
  const pairs = [];
  const seen = new Set();
  for (let row = 0; row < GRID_SIZE; row += 1) {
    for (let col = 0; col < GRID_SIZE; col += 1) {
      const key = row * GRID_SIZE + col;
      const mirrorKey = (GRID_SIZE - 1 - row) * GRID_SIZE + (GRID_SIZE - 1 - col);
      if (seen.has(key) || seen.has(mirrorKey)) continue;
      seen.add(key);
      seen.add(mirrorKey);
      pairs.push(key === mirrorKey ? [[row, col]] : [[row, col], [GRID_SIZE - 1 - row, GRID_SIZE - 1 - col]]);
    }
  }
  shuffle(pairs, random);

  let processed = 0;
  for (const pair of pairs) {
    if (remaining - pair.length < givensTarget) continue;
    if (!isCurrent()) return null;

    const backup = pair.map(([row, col]) => puzzle[row][col]);
    pair.forEach(([row, col]) => { puzzle[row][col] = 0; });

    if (countSolutions(puzzle.map((row) => [...row])) === 1) {
      remaining -= pair.length;
    } else {
      pair.forEach(([row, col], index) => { puzzle[row][col] = backup[index]; });
    }

    processed += 1;
    if (processed % 6 === 0) await waitForNextFrame();
  }

  return puzzle;
}

async function prepare(isCurrent, options) {
  const seed = options?.seed ?? randomSeed();
  const difficulty = options?.difficulty ?? state.difficulty;
  await waitForNextFrame();
  if (!isCurrent()) return null;
  const random = makeSeededRandom(seed);
  const solution = emptyGrid();
  fillGrid(solution, random);
  const puzzle = await digHoles(solution, difficultyConfig[difficulty].givens, random, isCurrent);
  return puzzle && isCurrent() ? { solution, puzzle, seed, difficulty } : null;
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

function renderGrid() {
  if (!state.active || !state.player) return;
  const grid = els.grid;
  grid.innerHTML = "";

  for (let row = 0; row < GRID_SIZE; row += 1) {
    for (let col = 0; col < GRID_SIZE; col += 1) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "sudoku-cell";
      if ((col + 1) % 3 === 0 && col !== GRID_SIZE - 1) cell.classList.add("box-right");
      if ((row + 1) % 3 === 0 && row !== GRID_SIZE - 1) cell.classList.add("box-bottom");
      cell.dataset.row = row;
      cell.dataset.col = col;
      grid.appendChild(cell);
    }
  }

  renderPlayerState();
  enterBoard(grid);
}

function sharesUnit(r, c, row, col) {
  return r === row || c === col ||
    (Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(col / 3));
}

function renderCellContent(cell, value, notes, given) {
  if (notes) {
    if (cell.firstElementChild?.dataset.notes === notes) return;
    const slots = Array.from(digits, digit =>
      `<span class="sudoku-note" data-digit="${digit}">${notes.includes(digit) ? digit : ""}</span>`
    ).join("");
    cell.innerHTML = `<span class="sudoku-notes" data-notes="${notes}" aria-hidden="true">${slots}</span>`;
    return;
  }
  const text = value ? String(value) : "";
  if (!cell.firstElementChild && cell.textContent === text) return;
  cell.textContent = text;
  if (!given && value) pop(cell);
}

function updateInputControls() {
  const inNotes = state.mode === "notes";
  const selectedNotes = state.selected ? state.notes[state.selected[0]][state.selected[1]] : "";
  for (const button of els.modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.sudokuMode === state.mode));
  }
  els.numberPad.setAttribute("aria-label", inNotes ? "候选笔记" : "数字输入");
  for (const key of els.digitKeys) {
    if (inNotes) key.setAttribute("aria-pressed", String(selectedNotes.includes(key.dataset.number)));
    else key.removeAttribute("aria-pressed");
  }
  els.eraseButton.setAttribute("aria-label", inNotes ? "清除本格笔记" : "擦除");
}

function renderPlayerState() {
  const selectedValue = state.selected ? state.player[state.selected[0]][state.selected[1]] : 0;

  // 实时查重：同行 / 同列 / 同宫里相同的数字立即标红，不用等提交才发现
  const dup = new Set();
  const groups = new Map();
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      const value = state.player[r][c];
      if (!value) continue;
      [`r${r}v${value}`, `c${c}v${value}`, `b${Math.floor(r / 3)}${Math.floor(c / 3)}v${value}`].forEach((key) => {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r * GRID_SIZE + c);
      });
    }
  }
  groups.forEach((cells) => { if (cells.length > 1) cells.forEach((i) => dup.add(i)); });

  els.grid.querySelectorAll(".sudoku-cell").forEach((cell) => {
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    const value = state.player[row][col];
    const given = state.givens[row][col];
    const isSelected = state.selected && state.selected[0] === row && state.selected[1] === col;
    const sameValue = value !== 0 && selectedValue !== 0 && value === selectedValue;
    const related = state.selected && sharesUnit(row, col, state.selected[0], state.selected[1]);
    const isDup = dup.has(row * GRID_SIZE + col);

    cell.classList.toggle("given", given);
    cell.classList.toggle("selected", Boolean(isSelected));
    cell.classList.toggle("related", Boolean(related) && !isSelected);
    cell.classList.toggle("same-value", Boolean(sameValue) && !isSelected);
    cell.classList.toggle("dup", isDup);
    const notes = state.notes[row][col];
    renderCellContent(cell, value, notes, given);
    const label = value ? `数字 ${value}${given ? "，题目给出" : ""}${isDup ? "，与同行/列/宫重复" : ""}`
      : notes ? `候选数字 ${Array.from(notes).join("、")}` : "空白";
    cell.setAttribute("aria-label", `第 ${row + 1} 行，第 ${col + 1} 列，${label}`);
  });

  els.undoButton.disabled = state.history.length === 0;
  updateInputControls();
}

// ---------------------------------------------------------------------------
// 交互
// ---------------------------------------------------------------------------

function pushHistory() {
  state.history.push({
    player: state.player.map(row => [...row]),
    notes: state.notes.map(row => [...row])
  });
  if (state.history.length > 100) state.history.shift();
}

function undo() {
  if (state.generating) return;
  const previous = state.history.pop();
  if (!previous) return;
  state.player = previous.player;
  state.notes = previous.notes;
  state.completed = false;
  ctx.closeVictory();
  ctx.setStatus("active");
  renderPlayerState();
  showToast("已撤回上一步");
}

function enterValue(value) {
  if (state.completed || state.generating || !state.selected) return;
  const [row, col] = state.selected;
  if (state.givens[row][col]) {
    showToast("题目给出的数字不能修改");
    return;
  }
  const notes = state.notes[row][col];
  const digit = String(value);
  if (state.mode === "notes") {
    if (state.player[row][col]) {
      showToast("请在空格里记候选数字");
      return;
    }
    if (!value && !notes) return;
    pushHistory();
    if (!value) state.notes[row][col] = "";
    else if (notes.includes(digit)) state.notes[row][col] = notes.replace(digit, "");
    else state.notes[row][col] = Array.from(notes + digit).sort().join("");
  } else {
    if (state.player[row][col] === value && !notes) return;
    pushHistory();
    state.player[row][col] = value;
    state.notes[row][col] = "";
    if (value) {
      state.notes.forEach((line, r) => line.forEach((marks, c) => {
        if (marks && sharesUnit(r, c, row, col)) line[c] = marks.replace(digit, "");
      }));
    }
  }
  ctx.timer.start();
  ctx.setStatus("active");
  renderPlayerState();
}

function setMode(mode) {
  if (state.completed || state.generating) return;
  state.mode = mode;
  updateInputControls();
}

function selectCell(row, col) {
  state.selected = [row, col];
  renderPlayerState();
}

function moveSelection(deltaRow, deltaCol) {
  if (!state.selected) {
    selectCell(0, 0);
    return;
  }
  const row = (state.selected[0] + deltaRow + GRID_SIZE) % GRID_SIZE;
  const col = (state.selected[1] + deltaCol + GRID_SIZE) % GRID_SIZE;
  selectCell(row, col);
}

function submitPuzzle() {
  if (state.generating) {
    showToast("题目正在生成，请稍等一下");
    return false;
  }
  const complete = state.player.every((row) => row.every((value) => value !== 0));
  if (!complete) {
    ctx.setStatus("incorrect");
    showToast("还有空格没填，继续加油");
    return false;
  }
  const correct = state.player.every((row, rowIndex) => row.every((value, colIndex) => value === state.solution[rowIndex][colIndex]));
  if (!correct) {
    ctx.setStatus("incorrect");
    showToast("答案还不正确，检查一下重复的数字");
    return false;
  }
  state.completed = true;
  ctx.timer.stop();
  ctx.setStatus("correct");
  const config = difficultyConfig[state.difficulty];
  ctx.reportWin({
    summary: `你用 ${ctx.timerText()} 完成了这道 ${config.label} 难度数独。`,
    score: {
      size: GRID_SIZE,
      difficulty: state.difficulty,
      elapsedSeconds: Math.max(1, ctx.timer.elapsed()),
      puzzleId: state.puzzleId,
      puzzleSeed: state.puzzleSeed
    }
  });
  return true;
}

async function newGame(options) {
  ctx.closeVictory();
  const requestId = ++state.generationRequestId;
  state.generating = true;
  ctx.timer.reset();
  ctx.setTitle("9 × 9 · 正在生成…");
  ctx.setStatus("generating");
  els.newGameButton.setAttribute("aria-busy", "true");
  const isCurrent = () => requestId === state.generationRequestId && state.active;
  const generated = await prepare(isCurrent, options);
  if (!generated || !isCurrent()) return false;
  applyPuzzle(generated);
  return true;
}

function applyPuzzle(generated) {
  state.solution = generated.solution;
  state.givens = generated.puzzle.map((row) => row.map((value) => value !== 0));
  state.player = generated.puzzle.map((row) => [...row]);
  state.notes = generated.puzzle.map(row => row.map(() => ""));
  state.mode = "fill";
  state.selected = null;
  state.history = [];
  state.completed = false;
  state.generating = false;
  state.puzzleSeed = generated.seed >>> 0;
  state.puzzleId = Math.abs(generated.seed % 10000);
  ctx.setTitle(`9 × 9 · ${difficultyConfig[state.difficulty].label}`);
  ctx.setPuzzleNumber(state.puzzleId);
  renderGrid();
  ctx.setStatus("idle");
  els.newGameButton.removeAttribute("aria-busy");
}

// ---------------------------------------------------------------------------
// 挂载 / 卸载
// ---------------------------------------------------------------------------

function mountControlPanel() {
  ctx.els.controlPanel.innerHTML = `
    <div class="field-group">
      <div class="field-label"><span>难度</span><output id="sudokuDifficultyDescription">${difficultyConfig[state.difficulty].description}</output></div>
      <div class="segmented" id="sudokuDifficultyPicker" role="radiogroup" aria-label="选择难度">
        ${Object.entries(difficultyConfig).map(([value, config]) =>
          `<button type="button" role="radio" aria-checked="${value === state.difficulty}" data-difficulty="${value}">${config.label}</button>`
        ).join("")}
      </div>
    </div>

    <button class="primary-button" id="sudokuNewGameButton" type="button">
      <span class="button-icon" aria-hidden="true">↻</span>
      生成新题目
    </button>

    <div class="mini-guide">
      <span class="guide-icon" aria-hidden="true">✦</span>
      <p><strong>每行、每列、每个粗线宫都要凑齐 1–9。</strong><br />还拿不准的数字可以记在「笔记」里，再点一次就能取消。</p>
    </div>
  `;

  ctx.els.controlPanel.querySelector("#sudokuDifficultyPicker").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-difficulty]");
    if (!button) return;
    state.difficulty = button.dataset.difficulty;
    selectOption(event.currentTarget, button);
    ctx.els.controlPanel.querySelector("#sudokuDifficultyDescription").textContent = difficultyConfig[state.difficulty].description;
    newGame();
  });

  els.newGameButton = ctx.els.controlPanel.querySelector("#sudokuNewGameButton");
  els.newGameButton.addEventListener("click", () => { newGame(); });
}

function mountToolbar() {
  ctx.els.boardToolbar.innerHTML = `
    <div class="tool-switch sudoku-entry-modes" role="group" aria-label="数独输入模式">
      <button type="button" data-sudoku-mode="fill" aria-pressed="true">填数</button>
      <button type="button" data-sudoku-mode="notes" aria-pressed="false" aria-keyshortcuts="N">笔记</button>
    </div>
    <div class="number-pad" role="group" aria-label="数字输入">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((value) =>
        `<button type="button" data-number="${value}">${value}</button>`
      ).join("")}
      <button type="button" class="erase-key" data-number="0" aria-label="擦除">⌫</button>
    </div>
    <div class="board-actions">
      <button class="undo-button" id="sudokuUndoButton" type="button" disabled aria-label="撤回上一步">
        <span aria-hidden="true">↶</span> 撤回
      </button>
      <button class="submit-button" id="sudokuSubmitButton" type="button">提交答案</button>
    </div>
  `;
  ctx.els.desktopTip.textContent = "方向键选格 · N 切换填数和笔记 · Delete 擦除 · ⌘/Ctrl + Z 撤回";

  const modes = ctx.els.boardToolbar.querySelector(".sudoku-entry-modes");
  els.modeButtons = modes.querySelectorAll("button");
  modes.addEventListener("click", event => {
    const button = event.target.closest("[data-sudoku-mode]");
    if (button) setMode(button.dataset.sudokuMode);
  });
  els.numberPad = ctx.els.boardToolbar.querySelector(".number-pad");
  els.digitKeys = els.numberPad.querySelectorAll("[data-number]:not([data-number='0'])");
  els.eraseButton = els.numberPad.querySelector(".erase-key");
  els.numberPad.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-number]");
    if (!button) return;
    enterValue(Number(button.dataset.number));
  });

  els.undoButton = ctx.els.boardToolbar.querySelector("#sudokuUndoButton");
  els.undoButton.addEventListener("click", undo);
  ctx.els.boardToolbar.querySelector("#sudokuSubmitButton").addEventListener("click", submitPuzzle);
}

function mountBoard() {
  ctx.els.gameRoot.innerHTML = `<div class="sudoku-grid" aria-label="数独棋盘"></div>`;
  els.grid = ctx.els.gameRoot.querySelector(".sudoku-grid");

  els.grid.addEventListener("click", (event) => {
    const cell = event.target.closest(".sudoku-cell");
    if (!cell || state.completed || state.generating) return;
    selectCell(Number(cell.dataset.row), Number(cell.dataset.col));
  });

  const onKeydown = (event) => {
    if (document.querySelector("dialog[open]") || event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!state.active || state.completed || state.generating) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
      event.preventDefault();
      undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
    if (event.key.toLowerCase() === "n") {
      event.preventDefault();
      if (!event.repeat) setMode(state.mode === "fill" ? "notes" : "fill");
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      enterValue(Number(event.key));
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete" || event.key === "0") {
      event.preventDefault();
      enterValue(0);
      return;
    }
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[event.key]) {
      event.preventDefault();
      moveSelection(...moves[event.key]);
    }
  };
  window.addEventListener("keydown", onKeydown);
  cleanups.push(() => window.removeEventListener("keydown", onKeydown));
}

// ---------------------------------------------------------------------------
// 游戏定义
// ---------------------------------------------------------------------------

export default {
  id: "sudoku",
  name: "数独",
  subtitle: "SUDOKU",
  howToTitle: "每行每列，不重复",
  howTo: `
    <p>把 1–9 填进所有空格，让<strong>每一行、每一列、每个 3 × 3 粗线宫</strong>里的数字都不重复。</p>
    <p>选中空格后，用棋盘下方或电脑键盘上的数字键填数。点「笔记」或按 N，可以在同一格记下多个候选数字。再点一次同一数字即可取消，⌫ 可清除本格笔记。</p>
    <p>切回「填数」并填入数字后，本格笔记会清空，同行、同列、同宫的相同候选也会划掉。「撤回」可以一起恢复这些笔记。</p>
    <p>重复的正式数字会标红。填满棋盘后，点「提交答案」检查整局。</p>
  `,
  sizes: [{ value: 9, label: "9 × 9" }],
  difficulties: [
    { value: "easy", label: "简单" },
    { value: "normal", label: "普通" },
    { value: "hard", label: "困难" }
  ],

  getScoreFilter() {
    return { size: GRID_SIZE, difficulty: state.difficulty };
  },

  // 每日挑战：套用固定难度并同步面板选中态（由调用方随后开新局）
  configure({ difficulty } = {}) {
    if (!ctx || !difficulty || state.difficulty === difficulty) return;
    state.difficulty = difficulty;
    const picker = ctx.els.controlPanel.querySelector("#sudokuDifficultyPicker");
    const button = picker?.querySelector(`[data-difficulty="${state.difficulty}"]`);
    if (picker && button) selectOption(picker, button);
    const description = ctx.els.controlPanel.querySelector("#sudokuDifficultyDescription");
    if (description) description.textContent = difficultyConfig[state.difficulty].description;
  },

  prepare,
  newGame,

  mount(context, prepared, options) {
    ctx = context;
    state.active = true;
    state.difficulty = prepared?.difficulty ?? options?.difficulty ?? state.difficulty;
    mountControlPanel();
    mountToolbar();
    mountBoard();
    if (prepared) applyPuzzle(prepared);
    else return newGame(options);
  },

  unmount() {
    state.active = false;
    state.generationRequestId += 1;
    state.generating = false;
    state.selected = null;
    cleanups.splice(0).forEach((cleanup) => cleanup());
    els = {};
    ctx = null;
  }
};
