import { useEffect, useState } from 'react';
import { Account, AccountButton } from './components/Account.jsx';
import { ArcadeIcon } from './components/ArcadeIcon.jsx';
import { readRecentGames } from './core/recent-games.js';
import { initTheme } from './core/theme.js';
import { CQB_ART, cqbArtUrl } from './cqb/art/catalog.js';
import { catalog } from './games/catalog.js';
import { useJianghuPreview } from './jianghu/useJianghuPreview.js';
import './styles/lobby.css';

const games = ['sokoban', 'sudoku', 'minesweeper', '2048', 'nonogram', 'tetris', 'watermelon', 'hashi', 'slitherlink', 'netwalk', 'akari', 'kenken', 'nurikabe', 'reaction', 'aim'];
const categories = ['全部', ...new Set(games.map(id => catalog[id].category))];
const tripLabels = {new: '初入江湖', inn: '继续冒险', travel: '接着赶路', report: '查看经过', draft: '查看命盘', ending: '回顾结局'};
function GameTile({id}) {
  const game = catalog[id];
  return <a className="lobby-tile" href={'/#' + id}>
    <img src={'/assets/icons/game-' + id + '.svg'} width="49" height="49" alt="" loading="lazy"/>
    <span><strong>{game.name}</strong><small>{game.description}</small></span><ArcadeIcon name="chevron"/>
  </a>;
}
export default function Lobby() {
  const { status, ready, preview } = useJianghuPreview();
  const currentStatus = ready && tripLabels[status] ? status : 'new';
  const [category, setCategory] = useState('全部');
  const [recent, setRecent] = useState(readRecentGames);
  useEffect(initTheme, []);
  useEffect(() => {
    const update = () => setRecent(readRecentGames());
    window.addEventListener('pageshow', update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener('pageshow', update); window.removeEventListener('storage', update); };
  }, []);
  useEffect(() => {
    if (location.hash === '#library') document.getElementById('library')?.scrollIntoView();
  }, []);
  return <>
    <header className="site-bar lobby-bar"><div className="topbar">
      <a className="brand" href="/" aria-label="格间游戏大厅"><img src="/assets/icons/logo.svg" width="40" height="40" alt=""/><span><strong>格间</strong><small>游戏大厅</small></span></a>
      <nav aria-label="大厅导航" className="lobby-nav"><a href="/jianghu/">江湖冒险</a><a href="/duel/">好友对战</a><a href="/cqb/">3D 战术</a><a href="#library">小游戏库</a></nav>
      <div className="topbar-actions"><button className="topbar-button icon-only" id="themeButton" aria-label="切换主题"><span className="icon icon-moon" aria-hidden="true"/></button><AccountButton/></div>
    </div></header>
    <main className="lobby-main">
      <div className="lobby-features">
        <article className="lobby-story" aria-labelledby="story-title">
          <img className="lobby-story-art" src="/assets/jianghu/inn.webp" fetchPriority="high" width="1440" height="480" alt="夜色中的江南客栈，灯火倒映在河面上"/>
          <div className="lobby-story-copy">
            <div className="lobby-overline"><span aria-hidden="true"/> 江湖历险 · 即时回合</div>
            <h1 id="story-title">江湖行记</h1><p className="lobby-subtitle" data-journey-preview>{preview ? [preview.caseName, preview.title].filter(Boolean).join(' · ') : '春渡送粮'}</p>
            <p className="lobby-plot">{preview?.detail || '春水将涨，石桥镇还等着这季的稻种。转出你的身世，和船娘阿禾送粮过岭。'}</p>
            <a className="lobby-primary" href="/jianghu/">{ready ? tripLabels[currentStatus] : '进入江湖'} <ArcadeIcon name="chevron"/></a>
          </div>
        </article>
        <section className="lobby-arcade" aria-labelledby="quick-title">
          <img src="/assets/arcade-valley.webp" alt="" width="1792" height="598"/>
          <div className="lobby-arcade-copy">
            <h2 id="quick-title">休闲小游戏</h2>
            <p>{recent.length ? '最近玩过' : '快速开局'}</p>
            <div className="lobby-shortcuts">{(recent.length ? recent : ['minesweeper','sudoku','sokoban']).map(id => <a href={'/#' + id} key={id}>
              <img src={'/assets/icons/game-' + id + '.svg'} width="25" height="25" alt=""/>{catalog[id].name}
            </a>)}</div>
            <a href="#library" className="lobby-browse">浏览全部 {games.length} 款 <ArcadeIcon name="chevron"/></a>
          </div>
        </section>
      </div>
      <div className="lobby-matchups">
        <a className="lobby-duel" href="/duel/">
          <img src="/assets/duel/cover.webp" width="1740" height="580" alt="" loading="lazy"/>
          <div className="lobby-duel-copy">
            <h2>江湖切磋</h2>
            <p>好友一对一 · 暗选招式，同场交手</p>
          </div>
          <span className="lobby-duel-action">去切磋 <ArcadeIcon name="chevron"/></span>
        </a>
        <a className="lobby-duel lobby-cqb" href="/cqb/">
          <img src={cqbArtUrl(CQB_ART.cover.file)} width={CQB_ART.cover.width} height={CQB_ART.cover.height} alt="" loading="lazy"/>
          <div className="lobby-duel-copy">
            <h2>交界行动</h2>
            <p>3D 回合战术 · 编排 5 秒行动，同步回放</p>
          </div>
          <span className="lobby-duel-action">去试玩 <ArcadeIcon name="chevron"/></span>
        </a>
      </div>
      <section className="lobby-library" id="library" aria-labelledby="library-title">
        <div className="lobby-library-heading"><h2 id="library-title"><ArcadeIcon name="library"/>小游戏库</h2>
          <div className="lobby-categories" role="group" aria-label="按类型筛选">{categories.map(label =>
            <button type="button" key={label} aria-pressed={category === label} onClick={() => setCategory(label)}>{label}</button>)}</div>
        </div>
        <div className="lobby-grid">{games.filter(id => category === '全部' || catalog[id].category === category).map(id => <GameTile key={id} id={id}/>)}</div>
      </section>
      <footer className="lobby-footer"><a href="/guide/"><ArcadeIcon name="book"/>小游戏玩法指南</a><a href="#root">回到顶部 ↑</a></footer>
    </main>
    <Account/><div id="toast" className="toast" role="status" aria-live="polite"/>
  </>;
}
