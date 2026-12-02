import { useCallback, useEffect, useRef, useState } from 'react';
import { initApi, request } from './api.js';

const REQUEST_TIMEOUT = 15_000;

export function uncertainRequest(error) {
  return !error.status || error.status >= 500 || error.status === 429;
}

function clockOffset(data) {
  return data.room ? data.room.serverNow - Date.now() : 0;
}

export function useRoomSession(game, accountId, code, initialRoom) {
  const [data, setData] = useState(() => initialRoom ? { room: initialRoom } : null);
  const [offset, setOffset] = useState(() => initialRoom ? clockOffset({ room: initialRoom }) : 0);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [operation, setOperation] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const reading = useRef(null);
  const writing = useRef(null);
  const path = code ? `/${game}/rooms/${code}` : `/${game}/rooms`;
  const clearActionError = useCallback(() => setActionError(''), []);

  const applyData = useCallback(result => {
    const viewerId = (result.room ?? result.rooms?.[0])?.viewerId;
    if (viewerId && viewerId !== accountId) {
      void initApi().catch(() => setLoadError('登录账号已切换，请刷新后重试。'));
      return;
    }
    setOffset(clockOffset(result));
    setData(result);
    setLoadError('');
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (!accountId || reading.current || writing.current) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    reading.current = controller;
    setRefreshing(true);
    try {
      const result = await request(path, { signal: controller.signal });
      if (reading.current === controller) applyData(result);
    } catch (error) {
      if (reading.current === controller) {
        if (error.status === 404) setData(null);
        setLoadError(controller.signal.aborted ? '读取超时，请刷新重试。' : error.message);
      }
    } finally {
      clearTimeout(timeout);
      if (reading.current === controller) {
        reading.current = null;
        setRefreshing(false);
      }
    }
  }, [accountId, applyData, path]);

  useEffect(() => {
    void refresh();
    return () => {
      reading.current?.abort();
      writing.current?.abort();
      reading.current = null;
      writing.current = null;
    };
  }, [refresh]);

  const status = data?.room?.status;
  const deadline = data?.room?.deadline;
  useEffect(() => {
    if (!accountId || status === 'finished') return;
    const refreshVisible = () => {
      if (!document.hidden) void refresh();
    };
    const interval = setInterval(refreshVisible, code ? 8_000 : 20_000);
    const nextRound = deadline ? setTimeout(refreshVisible, Math.max(0, deadline - offset - Date.now()) + 500) : null;
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('online', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    return () => {
      clearInterval(interval);
      clearTimeout(nextRound);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('online', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [accountId, code, deadline, offset, refresh, status]);

  async function mutate(action, body) {
    if (!accountId || writing.current) return null;
    reading.current?.abort();
    reading.current = null;
    setRefreshing(false);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    writing.current = controller;
    setActionError('');
    setOperation(action);
    let shouldRefresh = false;
    try {
      const result = await request(action === 'create' ? path : `${path}/${action}`, {
        method: 'POST', body: JSON.stringify({ ...body, accountId }), signal: controller.signal
      });
      if (writing.current !== controller) return null;
      if (action !== 'create') applyData(result);
      return result;
    } catch (error) {
      if (writing.current !== controller) return null;
      shouldRefresh = error.status === 409 || uncertainRequest(error);
      setActionError(controller.signal.aborted ? '没有收到服务器确认，请稍后重试。' : error.message);
      if (error.code === `${game}/account-changed`) {
        shouldRefresh = false;
        void initApi().catch(() => {});
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      if (writing.current === controller) {
        writing.current = null;
        setOperation('');
        if (shouldRefresh) void refresh();
      }
    }
  }

  return { data, offset, loadError, actionError, refreshing, operation, refresh, mutate, clearActionError };
}
