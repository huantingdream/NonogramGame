import { useEffect, useState } from 'react';
import { getCurrentUser, initApi, onAuthChange } from '../core/api.js';

// Remember only which lane to open when offline. Never substitute guest data for a cloud write.
const laneKey = 'gejian:jianghu:last-lane';

export function useJianghuAccount() {
  const [session, setSession] = useState({ ready: false, user: null, error: '' });
  useEffect(() => {
    let alive = true, inFlight = false;
    const accept = user => {
      if (!alive) return;
      try { localStorage.setItem(laneKey, user ? 'cloud' : 'guest'); } catch {}
      setSession(previous => previous.ready && previous.user?.uid === user?.uid && !previous.error
        ? previous : { ready: true, user, error: '' });
    };
    const check = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await initApi({ signal: AbortSignal.timeout(5000) }); }
      catch {
        if (!alive) return;
        let cloud = Boolean(getCurrentUser());
        try { cloud ||= localStorage.getItem(laneKey) === 'cloud'; } catch {}
        if (cloud) setSession({ ready: false, user: getCurrentUser(), error: '暂时无法连接云存档，联网后会自动重试。' });
        else accept(null);
      } finally { inFlight = false; }
    };
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    const unsubscribe = onAuthChange(accept);
    void check();
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', visible);
    return () => {
      alive = false;
      unsubscribe();
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return session;
}
