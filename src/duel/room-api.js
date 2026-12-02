import { DUEL_MOVE_IDS } from '../../shared/duel.js';

const ROOM_CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/;

export function parseDuelCode(value) {
  const input = value.trim();
  const invite = input.match(/\/duel\/([^/?#]+)\/?(?:[?#].*)?$/i);
  const code = (invite ? invite[1] : input).toUpperCase();
  return ROOM_CODE.test(code) ? code : null;
}

export function duelPath(code) {
  return code ? `/duel/${code}` : '/duel/';
}

function moveStorageKey(accountId, code) {
  return `gejian:duel-move:${accountId}:${code}`;
}

export function readPendingMove(accountId, code) {
  try {
    const pending = JSON.parse(localStorage.getItem(moveStorageKey(accountId, code)));
    if (Number.isSafeInteger(pending?.round) && pending.round >= 1 &&
        DUEL_MOVE_IDS.includes(pending.move) && typeof pending.actionId === 'string') return pending;
  } catch { /* Submission still works without local storage. */ }
  return null;
}

export function rememberMove(accountId, code, pending) {
  if ((readPendingMove(accountId, code)?.round ?? 0) > pending.round) return;
  try {
    localStorage.setItem(moveStorageKey(accountId, code), JSON.stringify(pending));
  } catch { /* Keep the pending move in the open room. */ }
}

export function clearPendingMove(accountId, code, actionId) {
  if (readPendingMove(accountId, code)?.actionId !== actionId) return;
  try { localStorage.removeItem(moveStorageKey(accountId, code)); } catch { /* Ignore storage restrictions. */ }
}
