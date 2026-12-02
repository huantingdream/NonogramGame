import { memo } from 'react';
import { ArcadeIcon } from './ArcadeIcon.jsx';

// The games own the contents of the stable board and toolbar nodes.
export const GameBoard = memo(function GameBoard() {
  return <section className="board-card" tabIndex="-1" aria-labelledby="boardTitle">
    <div className="board-header">
      <div className="board-heading">
        <span className="puzzle-number" id="puzzleNumber">PUZZLE #0000</span>
        <h2 id="boardTitle">准备中…</h2>
      </div>
      <div className="status-cluster" aria-label="游戏状态">
        <span className="timer-chip" aria-label="用时"><ArcadeIcon name="time"/><strong id="timer">00:00</strong></span>
        <strong className="game-status" id="gameStatus" data-tone="idle">未提交</strong>
      </div>
    </div>
    <div className="board-stage"><div className="board-scroll"><div id="gameRoot"/></div></div>
    <div className="board-toolbar" id="boardToolbar"/>
    <p className="desktop-tip" id="desktopTip"/>
    <button type="button" className="secondary-button result-button" id="reviewScoreButton" hidden>查看 / 上传本局成绩</button>
  </section>;
});
