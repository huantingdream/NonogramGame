import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createGameRuntime } from '../runtime.js';
import { GAMES } from '../games/registry.js';
export function useGameRuntime() {
  const runtime = useRef(null);
  const [game, setGame] = useState(() => GAMES.find(item => item.id === location.hash.slice(1)) || GAMES[0]);
  useEffect(() => {
    runtime.current = createGameRuntime((nextGame, switching) => {
      if (switching) flushSync(() => setGame(nextGame));
      else setGame(nextGame);
    });
    const onHash = () => {
      const id = location.hash.slice(1);
      if (GAMES.some(item => item.id === id)) runtime.current.selectGame(id);
    };
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener('hashchange', onHash); runtime.current.dispose(); };
  }, []);
  return { game, selectGame: id => runtime.current?.selectGame(id), getActiveGame: () => runtime.current?.getActiveGame() };
}
