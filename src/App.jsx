import { useState } from 'react';
import { useGameRuntime } from './hooks/useGameRuntime.js';
import { GameBoard } from './components/GameBoard.jsx';
import { GameDialogs } from './components/GameDialogs.jsx';
import { GamePicker } from './components/GamePicker.jsx';
import { Account, AccountButton } from './components/Account.jsx';
import { Stats } from './components/Stats.jsx';
import { Leaderboard } from './components/Leaderboard.jsx';
import { ArcadeIcon } from './components/ArcadeIcon.jsx';
import { GAMES } from './games/registry.js';
import { catalog } from './games/catalog.js';

import './styles/games.css';
import './styles/play-surfaces.css';
import './styles/sokoban.css';
import './styles/forest-classics.css';
import './styles/forest-logic.css';
import './styles/forest-arcade.css';

const quickGames = ['sokoban', 'sudoku', '2048', 'nonogram'];

export default function App() {
  const { game, selectGame, getActiveGame } = useGameRuntime();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const current = catalog[game.id];
  const suggestions = quickGames.filter(id => id !== game.id).slice(0, 3);

  function switchFromShortcut(id) {
    const stage = document.querySelector('.board-stage');
    const bounds = stage.getBoundingClientRect();
    const visibleHeight = Math.min(bounds.bottom, innerHeight) - Math.max(0, bounds.top);
    if (matchMedia('(max-width: 780px)').matches && bounds.top < 0 &&
        visibleHeight < Math.min(bounds.height, innerHeight) / 2) {
      const board = stage.closest('.board-card');
      board.focus({ preventScroll: true });
      board.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    selectGame(id);
  }

  return <>
    <header className="site-bar">
      <div className="topbar">
        <a className="brand" href="/" aria-label="返回格间游戏大厅">
          <img src="/assets/icons/logo.svg" alt="" width="44" height="44"/>
          <span><strong>格间</strong><small>游戏大厅</small></span>
        </a>
        <nav className="game-nav" aria-label="游戏导航">
          <button id="gamePickerButton" className="topbar-button library-button" aria-haspopup="dialog"
            aria-expanded={libraryOpen} aria-controls="gamePickerModal" onClick={() => setLibraryOpen(true)}>
            <ArcadeIcon name="library"/> 游戏库
          </button>
          <button className="topbar-button" id="dailyButton"><span className="icon icon-daily" aria-hidden="true"/> 每日挑战</button>
          <Leaderboard getActiveGame={getActiveGame}/>
          <Stats/>
        </nav>
        <div className="topbar-actions">
          <button className="topbar-button icon-only" id="backgroundMotionButton" aria-label="关闭背景动效" aria-pressed="true"><span className="motion-toggle-icon" aria-hidden="true"/></button>
          <button className="topbar-button icon-only" id="soundButton" aria-label="关闭音效" aria-pressed="true"><span className="icon icon-sound" aria-hidden="true"/></button>
          <button className="topbar-button icon-only" id="themeButton" aria-label="切换到深色模式" aria-pressed="false"><span className="icon icon-moon" aria-hidden="true"/></button>
          <AccountButton/>
        </div>
      </div>
    </header>
    <main className="app-shell">
      <section className="game-banner" aria-labelledby="game-name">
        <img className="valley-scenery" src="/assets/arcade-valley.webp" alt="" fetchPriority="high" width="1792" height="598"/>
        <div className="valley-sparks" aria-hidden="true"><i/><i/><i/></div>
        <div className="banner-copy">
          <div className="game-category"><span className="category-blocks" aria-hidden="true"/>{current.category}</div>
          <h1 id="game-name">{game.name}{game.name !== game.subtitle && <small>{game.subtitle}</small>}</h1>
          <p>{current.description}</p>
          <div className="banner-actions"><button className="how-to-button" id="howToButton" aria-haspopup="dialog" aria-controls="howToModal">
            <ArcadeIcon name="book"/> 怎么玩 <ArcadeIcon name="chevron"/>
          </button>
            <button className="how-to-button jump-settings" onClick={() => document.getElementById('settingsCard').focus()}>
              <ArcadeIcon name="settings"/> 游戏设置
            </button>
          </div>
        </div>
      </section>
      <div className="game-layout">
        <GameBoard/>
        <aside className="game-sidebar" aria-label="游戏设置和切换">
          <section className="settings-card" tabIndex="-1" id="settingsCard" aria-labelledby="settingsTitle">
            <h2 className="side-title" id="settingsTitle"><ArcadeIcon name="settings"/>游戏设置</h2>
            <div className="control-panel" id="controlPanel"/>
          </section>
          <section className="quick-games" aria-labelledby="quickTitle">
            <div className="quick-heading">
              <h2 className="side-title" id="quickTitle"><ArcadeIcon name="library"/>换个游戏</h2>
              <button className="all-games" onClick={() => setLibraryOpen(true)} aria-haspopup="dialog">全部 <ArcadeIcon name="chevron"/></button>
            </div>
            <ul>{suggestions.map(id => {
              const item = GAMES.find(g => g.id === id);
              return <li key={id}><button className="quick-game" onClick={() => switchFromShortcut(id)}>
                <img src={`/assets/icons/game-${id}.svg`} alt="" width="39" height="39"/>
                <span><strong>{item.name}</strong><small>{catalog[id].category}</small></span>
                <ArcadeIcon name="chevron"/>
              </button></li>;
            })}</ul>
          </section>
        </aside>
      </div>
    </main>
    <GamePicker game={game} selectGame={selectGame} open={libraryOpen} onClose={() => setLibraryOpen(false)}/>
    <GameDialogs/><Account/>
  </>;
}
