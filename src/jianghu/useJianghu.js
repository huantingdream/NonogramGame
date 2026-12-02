import { useCallback, useEffect, useRef, useState } from 'react';
import { act as advance, upgradeSave, validSave } from '../../shared/jianghu/index.js';
import { describeJourney } from '../../shared/jianghu/lobby-preview.js';
import { initApi } from '../core/api.js';
import { announceSave, cloudRecord, guestRecord, importGuestSave, watchSave } from './storage.js';
import { useJianghuAccount } from './useJianghuAccount.js';

function verify(save) {
  if (save && !validSave(save)) throw new Error('江湖存档格式不完整，请先保留本机数据并重新加载。');
  return save ? upgradeSave(save) : null;
}

function conflict() {
  return Object.assign(new Error('另一处已更新了这份江湖存档，已重新读取。'), { code: 'jianghu/conflict' });
}

export function useJianghu() {
  const session = useJianghuAccount();
  const scope = session.ready ? session.user?.uid || 'guest' : null;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const latest = useRef(null);
  const running = useRef(null);
  const [view, setView] = useState(null);
  const [pending, setPending] = useState(null);
  const [fault, setFault] = useState(null);

  const accept = useCallback((source, data) => {
    if (activeScope.current !== source) return;
    if (latest.current?.scope === source && data.revision < latest.current.revision) return;
    const record = { ...data, save: verify(data.save), scope: source };
    latest.current = record;
    setView(record);
  }, []);

  const refresh = useCallback(async () => {
    if (!scope) {
      try { await initApi({ signal: AbortSignal.timeout(5000) }); } catch {}
      return;
    }
    try {
      let data;
      if (scope === 'guest') data = await guestRecord();
      else {
        data = await cloudRecord(scope);
        if (!data.save && activeScope.current === scope) {
          data = await importGuestSave(scope) || data;
        }
      }
      accept(scope, data);
      if (activeScope.current === scope) setFault(previous => previous?.source === 'load' ? null : previous);
      return data;
    } catch (error) {
      if (activeScope.current !== scope) return;
      setFault({ scope, source: 'load', message: error.message || '江湖存档未能读取，请稍后重试。' });
      if (error.code === 'jianghu/account-changed') await initApi().catch(() => {});
    }
  }, [accept, scope]);

  useEffect(() => {
    if (!scope) return;
    void refresh();
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const unwatch = watchSave(scope, refresh);
    const poll = scope !== 'guest' ? window.setInterval(visible, 60000) : null;
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    window.addEventListener('online', refresh);
    return () => {
      unwatch();
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', refresh);
    };
  }, [scope, refresh]);

  const act = useCallback(async action => {
    const previous = latest.current;
    if (!scope || previous?.scope !== scope || running.current?.scope === scope) return false;
    const job = { scope };
    running.current = job;
    setPending(job);
    setFault(null);
    try {
      let data;
      if (scope === 'guest') {
        data = await guestRecord(current => {
          if (current.revision !== previous.revision) throw conflict();
          const context = { now: Date.now(), tripId: crypto.randomUUID(), seed: crypto.getRandomValues(new Uint32Array(1))[0] };
          return advance(verify(current.save), action, context);
        }, describeJourney);
      } else {
        const payload = { action, revision: previous.revision, actionId: crypto.randomUUID() };
        try { data = await cloudRecord(scope, payload); }
        catch (error) {
          if (error.code !== 'auth/network-request-failed' || activeScope.current !== scope) throw error;
          data = await cloudRecord(scope, payload);
        }
      }
      accept(scope, data);
      const changed = data.revision !== previous.revision;
      if (changed) announceSave(scope, false);
      return activeScope.current === scope && { before: previous.save, revision: data.revision, changed };
    } catch (error) {
      if (activeScope.current === scope) {
        await refresh();
        if (activeScope.current === scope) {
          setFault({ scope, source: 'action', message: error.message || '存档未能更新，请稍后重试。' });
        }
      }
      return false;
    } finally {
      if (running.current === job) { running.current = null; setPending(null); }
    }
  }, [accept, refresh, scope]);

  const current = scope && view?.scope === scope ? view : null;
  const save = current?.save || null;
  return {
    save, act, refresh, revision: current?.revision, user: session.user, ready: Boolean(current),
    busy: Boolean(scope && pending?.scope === scope),
    error: session.error || (fault?.scope === scope ? fault?.message : '') || ''
  };
}
