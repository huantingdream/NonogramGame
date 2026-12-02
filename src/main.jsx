import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { catalog } from './games/catalog.js';
import './styles/arcade.css';
import './styles/base.css';

const Arcade = lazy(() => import('./App.jsx'));
const Lobby = lazy(() => import('./Lobby.jsx'));
const Jianghu = lazy(() => import('./jianghu/RoadGame.jsx'));
const Market = lazy(() => import('./market/Market.jsx'));
const Duel = lazy(() => import('./duel/Duel.jsx'));
const isMiniGame = () => Object.hasOwn(catalog, location.hash.slice(1));
const isPage = path => location.pathname === path || location.pathname.startsWith(path + '/');

function Site() {
  const [arcade, setArcade] = useState(isMiniGame);
  const jianghu = isPage('/jianghu');
  const market = isPage('/market');
  const duel = isPage('/duel');
  useEffect(() => {
    if (jianghu || market || duel) return;
    function onHashChange() {
      // A few legacy game engines bind document-level input. Leave them with their document.
      if (arcade && !isMiniGame()) location.reload();
      else if (!arcade && isMiniGame()) {
        window.scrollTo(0, 0);
        setArcade(true);
      }
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [arcade, jianghu, market, duel]);
  return <Suspense fallback={<main className="app-shell" role="status">正在打开格间…</main>}>
    {duel ? <Duel/> : market ? <Market/> : jianghu ? <Jianghu/> : arcade ? <Arcade/> : <Lobby/>}
  </Suspense>;
}
class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() { return this.state.error ? <main className="app-shell"><h1>页面暂时无法加载</h1><p>请刷新页面重试。</p><button onClick={() => location.reload()}>重新加载</button></main> : this.props.children; }
}
createRoot(document.getElementById('root')).render(<ErrorBoundary><Site/></ErrorBoundary>);
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
