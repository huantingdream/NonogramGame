import { request } from '../core/api.js';

const emptyRecord = () => ({ revision: 0, save: null });
const pulseKey = 'gejian:jianghu:change';
let database;

function openGuestDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const open = indexedDB.open('gejian-jianghu', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('records');
      open.onsuccess = () => {
        const db = open.result;
        db.onversionchange = () => { db.close(); database = null; };
        resolve(db);
      };
      open.onerror = () => reject(open.error);
    }).catch(error => { database = null; throw error; });
  }
  return database;
}

// IndexedDB serializes read/write transactions across tabs, including Safari.
export async function guestRecord(update, describe) {
  const db = await openGuestDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', update ? 'readwrite' : 'readonly');
    const records = tx.objectStore('records');
    const read = records.get('guest');
    let result, failure;
    read.onsuccess = () => {
      const current = read.result || emptyRecord();
      result = current;
      if (!update) return;
      try {
        const next = update(current);
        if (next !== current.save) {
          result = { revision: current.revision + 1, save: next, preview: describe?.(next) ?? null };
          records.put(result, 'guest');
        }
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error('本机存档未能写入，请检查浏览器存储空间。'));
  });
}

export function announceSave(scope, notifyCurrentPage = true) {
  try { localStorage.setItem(pulseKey, JSON.stringify({ scope, id: crypto.randomUUID() })); } catch {}
  if (notifyCurrentPage) window.dispatchEvent(new CustomEvent('gejian-jianghu-change', { detail: scope }));
}

export function watchSave(scope, callback) {
  const onLocal = event => { if (event.detail === scope) callback(); };
  const onStorage = event => {
    if (event.key !== pulseKey || !event.newValue) return;
    try { if (JSON.parse(event.newValue).scope === scope) callback(); } catch {}
  };
  window.addEventListener('gejian-jianghu-change', onLocal);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('gejian-jianghu-change', onLocal);
    window.removeEventListener('storage', onStorage);
  };
}

export async function cloudRecord(accountId, payload) {
  const data = payload
    ? await request('/me/jianghu/actions', { method: 'POST', body: JSON.stringify({ ...payload, accountId }), signal: AbortSignal.timeout(12000) })
    : await request('/me/jianghu', { signal: AbortSignal.timeout(12000) });
  if (data.accountId !== accountId) {
    throw Object.assign(new Error('登录账号已切换，正在读取新的江湖存档。'), { code: 'jianghu/account-changed' });
  }
  return data;
}

const imports = new Map();

// The server adopts a guest only when the account has no character. Parallel
// login and adventure-page initialization can safely share the same import.
export function importGuestSave(accountId) {
  if (imports.has(accountId)) return imports.get(accountId);
  const pending = (async () => {
    const guest = await guestRecord();
    if (!guest.save) return null;
    const data = await cloudRecord(accountId, {
      revision: 0, actionId: crypto.randomUUID(), action: { type: 'import', save: guest.save }
    });
    announceSave(accountId);
    return data;
  })().finally(() => imports.delete(accountId));
  imports.set(accountId, pending);
  return pending;
}
