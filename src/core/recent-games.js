import { catalog } from '../games/catalog.js';

const KEY = 'gejian:recentGames';
export function readRecentGames() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '[]');
    const previous = localStorage.getItem('gejian:lastGame');
    const ids = Array.isArray(stored) ? stored : [];
    return [...new Set([...ids, previous])].filter(id => Object.hasOwn(catalog, id)).slice(0, 3);
  } catch { return []; }
}
export function recordRecentGame(id) {
  const recent = [id, ...readRecentGames().filter(old => old !== id)].slice(0, 3);
  try {
    localStorage.setItem(KEY, JSON.stringify(recent));
    localStorage.setItem('gejian:lastGame', id);
  } catch {}
  return recent;
}
