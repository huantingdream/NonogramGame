// 外壳主控：游戏切换、计时与状态显示、共享弹窗接线。

import { createTimer } from "./core/timer.js";
import { formatElapsed, setNextSeed, showToast } from "./core/utils.js";
import { initApi } from "./core/api.js";

import { initVictory, showVictory, closeVictory } from "./core/victory.js";

import { animate, enterBoard, cancelMotion, withoutMotion } from "./core/motion.js";

import { createGameTransition } from "./core/game-transition.js";
import { initTheme } from "./core/theme.js";
import { initBackgroundMotion, setBackgroundMotionContext } from "./core/background-motion.js";
import { initSound, playSound } from "./core/sound.js";
import { recordPlay } from "./core/stats.js";
import { initDaily, recordIfDaily } from "./core/daily.js";

import { recordRecentGame } from './core/recent-games.js';
import { GAMES } from './games/registry.js';

export function createGameRuntime(onGameChange) {
const STORAGE_KEY = "gejian:lastGame";

const statusLabels = {
  idle: "未提交",
  generating: "生成中",
  active: "进行中",
  incorrect: "再检查",
  correct: "正确"
};

let currentGame = null;
const transition = createGameTransition();

let mountSeq = 0;

// ---------------------------------------------------------------------------
// 计时与状态
// ---------------------------------------------------------------------------

const timerOutput = document.querySelector("#timer");
const timer = createTimer((seconds) => {
  const text = formatElapsed(seconds);
  if (timerOutput.textContent === text) return;
  timerOutput.textContent = text;
  // 数字变化时轻轻上浮浮现，跳秒不那么生硬
  animate(timerOutput, [{ translate: '0 3px', opacity: .3 }, { translate: '0 0', opacity: 1 }], { duration: 200 });
});

const gameStatus = document.querySelector("#gameStatus");
function setStatus(tone, customLabel = null) {
  const label = customLabel || statusLabels[tone] || tone;
  if (gameStatus.textContent !== label) {
    gameStatus.textContent = label;
    animate(gameStatus, [{ translate: '0 7px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 220 });
  }
  gameStatus.dataset.tone = tone;
  if (tone === 'incorrect') { animate(document.querySelector('#gameRoot'), [
    { translate: '0 0' }, { translate: '-4px 0' }, { translate: '4px 0' }, { translate: '0 0' }
  ], { duration: 240 }); playSound('error'); }
}

// ---------------------------------------------------------------------------
// 游戏切换
// ---------------------------------------------------------------------------

function buildGameContext(game) {
  return {
    els: {
      controlPanel: document.querySelector("#controlPanel"),
      gameRoot: document.querySelector("#gameRoot"),
      boardToolbar: document.querySelector("#boardToolbar"),
      desktopTip: document.querySelector("#desktopTip")
    },
    timer,
    timerText: () => formatElapsed(timer.elapsed()),
    setStatus,
    setTitle(text) {
      document.querySelector("#boardTitle").textContent = text;
    },
    setPuzzleNumber(id) {
      document.querySelector("#puzzleNumber").textContent = `PUZZLE #${String(id).padStart(4, "0")}`;
    },
    toast: showToast,
    closeVictory,
    recordResult(score, gameOver) { recordPlay({...score, game: game.id}, gameOver); },
    reportWin({ summary, score, gameOver = false, nextLabel }) {
      setStatus(gameOver ? "incorrect" : "correct", gameOver ? "本局结束" : null);
      if (!gameOver) animate(document.querySelector('.board-card'), [
        { boxShadow: '0 0 0 0 rgba(23,70,209,0)' },
        { boxShadow: '0 0 0 5px rgba(23,70,209,.2)', offset: .4 },
        { boxShadow: '0 0 0 0 rgba(23,70,209,0)' }
      ], { duration: 500 });
      const finalScore = { ...score, game: game.id };
      recordPlay(finalScore, gameOver);
      recordIfDaily(finalScore, gameOver);
      showVictory({ summary, score: finalScore, gameOver, nextLabel });
    }
  };
}

async function mountGame(gameId, dailyOptions) {
  const game = GAMES.find(item => item.id === gameId) || GAMES[0];
  const seq = ++mountSeq;
  const isCurrent = () => seq === mountSeq;
  transition.cancel();
  if (currentGame === game && !dailyOptions) return true;

  const switching = currentGame !== null;
  const prepared = switching && game.prepare ? await game.prepare(isCurrent, dailyOptions) : null;
  if (!isCurrent()) return false;

  function mount() {
    if (!isCurrent()) return;
    closeVictory();
    const layout = document.querySelector(".game-layout");
    cancelMotion(layout);
    currentGame?.unmount();
    timer.reset();
    setStatus("idle");
    currentGame = game;
    setBackgroundMotionContext(game.id);
    onGameChange(game, switching);
    document.title = `格间 · ${game.name}`;
    document.querySelector("#howToTitle").textContent = game.howToTitle;
    document.querySelector("#howToContent").innerHTML = game.howTo;
    document.querySelector("#guideLink").href = `./guide/${game.id}.html`;
    recordRecentGame(game.id);
    try {
      history.replaceState(null, "", `#${game.id}`);
    } catch (_) {}

    game.mount(buildGameContext(game), prepared, dailyOptions);
    if (dailyOptions && !game.prepare) {
      game.configure?.(dailyOptions);
      setNextSeed(dailyOptions.seed);
      game.newGame();
    }
    if (!switching) {
      enterBoard(document.querySelector("#controlPanel"));
      enterBoard(document.querySelector("#boardToolbar"));
    }
  }

  // The card transition already animates the new cells and toolbar together.
  if (switching) await transition.run(() => withoutMotion(mount));
  else mount();
  return isCurrent();
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

function initHowToModal() {
  const modal = document.querySelector("#howToModal");
  document.querySelector("#howToButton").addEventListener("click", () => modal.showModal());
  document.querySelectorAll("[data-close-modal]").forEach((button) => {
    button.addEventListener("click", () => modal.close());
  });
  modal.addEventListener("click", (event) => {
    if (event.target === modal) modal.close();
  });
}


initHowToModal();
initTheme();
initBackgroundMotion();
initSound();

initVictory({
  onNext: () => currentGame?.newGame(),
  games: GAMES
});

initDaily({ games: GAMES, onSelect: mountGame });


const fromHash = window.location.hash.slice(1);
let initialGame = GAMES.find(game => game.id === fromHash)?.id;
if (!initialGame) {
  try { initialGame = localStorage.getItem(STORAGE_KEY); } catch {}
}
mountGame(initialGame);

// 首屏：顶栏与棋盘卡片依次浮入，第一印象更精致（用 scale 而非位移，避免瞬时撑出页面滚动条）
animate(document.querySelector(".topbar"), [
  { opacity: 0, scale: .985 },
  { opacity: 1, scale: 1 }
], { duration: 380, fill: 'backwards' });
animate(document.querySelector(".board-card"), [
  { opacity: 0, scale: .985 },
  { opacity: 1, scale: 1 }
], { duration: 420, delay: 110, fill: 'backwards' });

initApi().catch(() => showToast("账号服务暂时无法连接，可稍后重试，游戏可正常进行"));
return {
  selectGame: mountGame,
  getActiveGame: () => currentGame,
  dispose() { ++mountSeq; transition.cancel(); currentGame?.unmount(); timer.reset(); if (document.querySelector("#victoryModal")) closeVictory(); }
};
}
