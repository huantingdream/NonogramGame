import { useSyncExternalStore } from 'react';

const prefix = 'gejian:jianghu:first-guide:';
const changed = 'jianghu-first-guide-change';
const sessionOnly = new Map();

function subscribe(update) {
  const onStorage = event => {
    if (event.key === null || event.key.startsWith(prefix)) update();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(changed, update);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changed, update);
  };
}

export function useFirstGuide(scope) {
  const key = prefix + scope;
  const skipped = useSyncExternalStore(subscribe, () => {
    if (sessionOnly.has(key)) return sessionOnly.get(key);
    try { return localStorage.getItem(key) === 'skip'; } catch { return false; }
  });
  function setSkipped(value) {
    try {
      if (value) localStorage.setItem(key, 'skip');
      else localStorage.removeItem(key);
      sessionOnly.delete(key);
    } catch {
      sessionOnly.set(key, value);
    }
    window.dispatchEvent(new Event(changed));
  }
  return [skipped, setSkipped];
}
