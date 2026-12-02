import { randomSeed } from '../core/utils.js';
import { applyMove, createRound, restoreRound } from './twenty48-round.js';
import { animate, pop, enterBoard, cancelMotion, motionEnabled } from '../core/motion.js';

const saveKey = 'gejian:2048:round:v1';
let ctx, controller, round, pointer, dailySeed, lastSaved;
let generation = 0, sliding = false, queuedDirection = null;

function prepare(_isCurrent, dailyOptions) {
  let raw = null;
  if (!dailyOptions) {
    try {
      raw = localStorage.getItem(saveKey);
      if (raw && raw.length < 10000) {
        const data = JSON.parse(raw);
        const restored = restoreRound(data);
        if (restored) return { round: restored, elapsed: data.elapsedSeconds, raw };
      }
    } catch { /* Storage may be unavailable or contain an older record. */ }
  }
  return { round: createRound(dailyOptions?.seed ?? randomSeed()), elapsed: 0, raw };
}

function saveRound(moved = false) {
  if (dailySeed !== null || round.over || !round.moves) return;
  try {
    // A background tab may update its clock, but only a new move can replace another tab's progress.
    if (!moved && localStorage.getItem(saveKey) !== lastSaved) return;
    const raw = JSON.stringify({ seed: round.seed, moves: round.moves, elapsedSeconds: ctx.timer.elapsed() });
    localStorage.setItem(saveKey, raw);
    lastSaved = raw;
  } catch {
    ctx.els.controlPanel.querySelector('#tileSaveInfo').textContent = '此浏览器暂时无法保存进度。';
  }
}

function clearSave() {
  if (dailySeed !== null) return;
  try {
    if (localStorage.getItem(saveKey) === lastSaved) localStorage.removeItem(saveKey);
  } catch { /* The game still works without storage. */ }
  lastSaved = null;
}

function render() {
  ctx.els.gameRoot.querySelector('.tiles-grid').innerHTML = round.board.map(v => `<div class="tile tile-${v}" role="gridcell" aria-label="${v || '空格'}">${v || ''}</div>`).join('');
  ctx.els.controlPanel.querySelector('#tileScore').textContent = round.score;
}
function move(direction) {
  if (round.over || document.hidden || document.querySelector('dialog[open]')) return;
  // Keep the latest intent during a slide, without building a long input backlog.
  if (sliding) { queuedDirection = direction; return; }
  const result = applyMove(round, direction);
  if (!result) return;
  ctx.timer.start(); ctx.setStatus('active');
  const grid = ctx.els.gameRoot.querySelector('.tiles-grid');
  cancelMotion(grid);
  const cells = [...grid.children];
  const rects = cells.map(cell => ({ x: cell.offsetLeft, y: cell.offsetTop, width: cell.offsetWidth, height: cell.offsetHeight }));
  const { score, seed } = round;
  const { spawned } = result;
  const version = generation;
  if (round.over) {
    ctx.timer.stop();
    clearSave();
  } else {
    saveRound(true);
  }
  const finish = () => {
    if (!ctx || generation !== version) return;
    grid.querySelectorAll('.tile-flight').forEach(tile => tile.remove());
    render();
    result.merges.forEach(i => pop(grid.children[i]));
    pop(grid.children[spawned]);
    if (result.merges.length) pop(ctx.els.controlPanel.querySelector('#tileScore'));
    sliding = false;
    if (result.won) {
      queuedDirection = null;
      ctx.reportWin({ summary: `你用 ${ctx.timerText()} 合成了 2048，获得 ${score} 分！`, score: { size: 16, difficulty: 'normal', elapsedSeconds: Math.max(1, ctx.timer.elapsed()), puzzleId: seed % 10000, puzzleSeed: seed, points: score } });
    } else if (result.lost) {
      queuedDirection = null;
      ctx.reportWin({ gameOver: true, summary: `棋盘已满，无路可走。本局得分 ${score} 分，用时 ${ctx.timerText()}。`, score: { size: 16, difficulty: 'normal', elapsedSeconds: Math.max(1, ctx.timer.elapsed()), puzzleId: seed % 10000, puzzleSeed: seed, points: score } });
    } else if (queuedDirection) {
      const next = queuedDirection; queuedDirection = null; move(next);
    }
  };
  if (round.over || !motionEnabled()) { finish(); return; }
  sliding = true;
  cells.forEach(cell => { cell.className = 'tile tile-0'; cell.textContent = ''; });
  const flights = result.movements.map(({ from, to, value }) => {
    const tile = document.createElement('div'), start = rects[from], end = rects[to];
    tile.className = `tile tile-flight tile-${value}`;
    tile.textContent = value; tile.setAttribute('aria-hidden', 'true');
    Object.assign(tile.style, { left: `${start.x}px`, top: `${start.y}px`, width: `${start.width}px`, height: `${start.height}px` });
    grid.appendChild(tile);
    return animate(tile, [
      { transform: 'translate(0, 0)' },
      { transform: `translate(${end.x - start.x}px, ${end.y - start.y}px)` }
    ], { duration: 145, fill: 'forwards' });
  });
  Promise.all(flights.map(animation => animation?.finished.catch(() => {}))).then(finish);
}
function openRound(prepared) {
  generation++;
  sliding = false;
  queuedDirection = null;
  pointer = null;
  cancelMotion(ctx.els.gameRoot);
  ctx.closeVictory();
  round = prepared.round;
  lastSaved = prepared.raw;
  ctx.timer.reset(prepared.elapsed);
  ctx.setStatus('idle', round.moves ? '已续上局' : '等待移动');
  ctx.setTitle(dailySeed === null ? '4 × 4 · 合成 2048' : '4 × 4 · 每日 2048');
  ctx.setPuzzleNumber(round.seed % 10000);
  ctx.els.controlPanel.querySelector('#tileNew').textContent = dailySeed === null ? '↻ 开始新一局' : '↻ 重玩今日挑战';
  ctx.els.controlPanel.querySelector('#tileReturn').hidden = dailySeed === null;
  ctx.els.controlPanel.querySelector('#tileSaveInfo').textContent = dailySeed === null
    ? '普通局在本机自动保存，下次回来可以接着玩。'
    : '今日挑战单独开局，普通局进度会保留。';
  render();
  enterBoard(ctx.els.gameRoot);
}

function newGame() {
  clearSave();
  openRound({ round: createRound(dailySeed ?? randomSeed()), elapsed: 0, raw: null });
}

function pauseRound() {
  queuedDirection = null;
  pointer = null;
  if (!ctx.timer.running) return;
  ctx.timer.stop();
  saveRound();
}

export default {
  id: '2048', name: '2048', icon: '▣', subtitle: '2048', howToTitle: '滑动数字，合成 2048',
  howTo: '<p>使用方向键、WASD、屏幕方向按钮，或在棋盘上滑动。所有方块会向同一个方向移动。</p><p>相邻的相同数字合并并累加分数，每个方块一回合只合并一次。有效移动后会出现一个 2 或 4。</p><p>合成 <strong>2048</strong> 即通关。棋盘填满且无法合并时本局结束，无论胜负都可以把本局得分上传排行榜。</p><p>普通局会自动保存在当前浏览器。刷新或换游戏后可接着玩，下次有效移动时继续计时。每日挑战可随时重玩或返回普通局。</p>',
  sizes: [{ value: 16, label: '4 × 4' }],
  difficulties: [{ value: 'normal', label: '经典' }],
  getScoreFilter: () => ({ size: 16, difficulty: 'normal' }),
  prepare,
  newGame,
  mount(context, prepared, dailyOptions) {
    dailySeed = dailyOptions?.seed ?? null;
    ctx = context; controller = new AbortController(); const options = { signal: controller.signal };
    ctx.els.controlPanel.innerHTML = `
      <div class="tile-score"><span>本局得分</span><strong id="tileScore" aria-live="polite">0</strong></div>
      <div class="tile-session-actions">
        <button type="button" class="primary-button" id="tileNew">↻ 开始新一局</button>
        <button type="button" class="secondary-button" id="tileReturn" hidden>返回普通局</button>
      </div>
      <div class="mini-guide"><span class="guide-icon">✦</span><p><strong>试着把大数字留在角落。</strong><br><span id="tileSaveInfo"></span></p></div>`;
    ctx.els.gameRoot.innerHTML = '<div class="tiles-grid" role="grid" aria-label="2048 棋盘" tabindex="0"></div>';
    ctx.els.boardToolbar.innerHTML = '<div class="direction-pad" aria-label="移动方向">' + [['left','←'],['up','↑'],['down','↓'],['right','→']].map(([d, icon]) => `<button type="button" class="secondary-button" data-direction="${d}" aria-label="向${{left:'左',up:'上',down:'下',right:'右'}[d]}移动">${icon}</button>`).join('') + '</div>';
    ctx.els.desktopTip.textContent = '方向键 / WASD · 手机在棋盘上滑动 · 合成 2048 即通关';
    ctx.els.controlPanel.querySelector('#tileNew').addEventListener('click', newGame, options);
    ctx.els.controlPanel.querySelector('#tileReturn').addEventListener('click', () => {
      dailySeed = null;
      openRound(prepare());
    }, options);
    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRound(); }, options);
    window.addEventListener('pagehide', pauseRound, options);
    ctx.els.boardToolbar.addEventListener('click', e => { const b = e.target.closest('[data-direction]'); if (b) move(b.dataset.direction); }, options);
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea') || document.querySelector('dialog[open]')) return;
      const d = { ArrowLeft:'left', ArrowRight:'right', ArrowUp:'up', ArrowDown:'down', a:'left', d:'right', w:'up', s:'down' }[e.key];
      if (d) { e.preventDefault(); move(d); }
    }, options);
    const grid = ctx.els.gameRoot.querySelector('.tiles-grid');
    grid.addEventListener('pointerdown', e => { pointer = { x:e.clientX, y:e.clientY, id:e.pointerId }; grid.setPointerCapture(e.pointerId); }, options);
    grid.addEventListener('pointerup', e => { if (!pointer || pointer.id !== e.pointerId) return; const dx = e.clientX-pointer.x, dy = e.clientY-pointer.y; pointer = null; if (Math.max(Math.abs(dx),Math.abs(dy)) >= 25) move(Math.abs(dx)>Math.abs(dy) ? dx>0?'right':'left' : dy>0?'down':'up'); }, options);
    grid.addEventListener('pointercancel', () => { pointer = null; }, options);
    openRound(prepared ?? prepare(null, dailyOptions));
  },
  unmount() { pauseRound(); generation++; sliding = false; queuedDirection = null; cancelMotion(ctx.els.gameRoot); controller.abort(); ctx = null; }
};
