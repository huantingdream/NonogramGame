import { MARKET_MAX_BID, MARKET_ROUNDS, MARKET_STALL_IDS } from '../../shared/market.js';
import { useRoomSession } from '../core/room-session.js';
export { uncertainRequest } from '../core/room-session.js';
const ROOM_CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/;

export function roomCode(value) {
  const input = value.trim();
  const invite = input.match(/\/market\/([^/?#]+)\/?(?:[?#].*)?$/i);
  const code = (invite ? invite[1] : input).toUpperCase();
  return ROOM_CODE.test(code) ? code : null;
}

export function roomUrl(code) {
  return `/market/${code}`;
}

function bidStorageKey(accountId, code) {
  return `gejian:market-bid:${accountId}:${code}`;
}

export function readPendingBid(accountId, code) {
  try {
    const bid = JSON.parse(localStorage.getItem(bidStorageKey(accountId, code)));
    if (Number.isInteger(bid?.round) && bid.round >= 1 && bid.round <= MARKET_ROUNDS &&
        Number.isInteger(bid.amount) && bid.amount >= 0 && bid.amount <= MARKET_MAX_BID &&
        MARKET_STALL_IDS.includes(bid.stallId) && typeof bid.actionId === 'string') return bid;
  } catch { /* Keep the playable flow available when storage is blocked. */ }
  return null;
}

export function savePendingBid(accountId, code, bid) {
  const previous = readPendingBid(accountId, code);
  if (previous && previous.round > bid.round) return;
  try {
    localStorage.setItem(bidStorageKey(accountId, code), JSON.stringify(bid));
  } catch { /* The current tab can still retry from its state. */ }
}

export function clearPendingBid(accountId, code, actionId) {
  if (readPendingBid(accountId, code)?.actionId !== actionId) return;
  try { localStorage.removeItem(bidStorageKey(accountId, code)); } catch { /* Storage may be blocked. */ }
}

export function useMarketData(accountId, code, initialRoom) {
  return useRoomSession('market', accountId, code, initialRoom);
}
