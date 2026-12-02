export const MARKET_ROUNDS = 6;
export const MARKET_STARTING_CHIPS = 10;
export const MARKET_MAX_BID = 3;
export const MARKET_ROUND_MS = 12 * 60 * 60 * 1000;
export const MARKET_STALL_IDS = ['tea', 'lantern', 'pastry', 'pottery'];

const pointsByCount = { 2: [2, 5], 3: [2, 3, 5], 4: [2, 3, 4, 5] };
const bidError = (code, message) => Object.assign(new Error(message), { statusCode: 409, code: `market/${code}` });

export function createMarket(host, stallOffset) {
  const state = { status: 'waiting', round: 0, deadline: null, stallOffset, members: [], bids: [], history: [] };
  return addMarketMember(state, host);
}

export function addMarketMember(state, { id, name }) {
  const member = { id, name, chips: MARKET_STARTING_CHIPS, score: 0 };
  return { ...state, members: [...state.members, member] };
}

export function startMarket(state, now) {
  return { ...state, status: 'playing', round: 1, deadline: now + MARKET_ROUND_MS };
}

function currentStalls(state) {
  return pointsByCount[state.members.length].map((points, index) => ({
    id: MARKET_STALL_IDS[(state.stallOffset + state.round - 1 + index) % MARKET_STALL_IDS.length], points
  }));
}

function settleRound(state, now) {
  const bids = state.bids.filter(bid => bid.round === state.round);
  const stalls = currentStalls(state).map(stall => {
    const highestFirst = bids.filter(bid => bid.stallId === stall.id).sort((a, b) => b.amount - a.amount);
    const [top, second] = highestFirst;
    return { ...stall, winnerId: top && top.amount !== second?.amount ? top.playerId : null,
      bids: highestFirst.map(({ playerId, amount }) => ({ playerId, amount })) };
  });
  const members = state.members.map(member => {
    const bid = bids.find(entry => entry.playerId === member.id);
    const won = stalls.find(stall => stall.winnerId === member.id);
    return { ...member, chips: member.chips - (bid?.amount ?? 0), score: member.score + (won?.points ?? 0) };
  });
  const skipped = state.members.filter(member => !bids.some(bid => bid.playerId === member.id)).map(member => member.id);
  const history = [...state.history, { round: state.round, stalls, skipped }];
  if (state.round === MARKET_ROUNDS) return { ...state, status: 'finished', deadline: null, members, history };
  return { ...state, round: state.round + 1, deadline: now + MARKET_ROUND_MS, members, history };
}

export function advanceMarket(state, now) {
  while (state.status === 'playing' && now >= state.deadline) state = settleRound(state, state.deadline);
  return state;
}

export function submitMarketBid(state, bid, now) {
  const previous = state.bids.find(entry => entry.playerId === bid.playerId && entry.actionId === bid.actionId);
  if (previous) {
    if (previous.round !== bid.round || previous.stallId !== bid.stallId || previous.amount !== bid.amount) {
      throw bidError('action-conflict', '这次提交已经登记，请刷新房间查看。');
    }
    return state;
  }
  if (state.status !== 'playing' || bid.round !== state.round) {
    throw bidError('round-changed', '这轮已经结束，请查看最新一轮。');
  }
  const currentBids = state.bids.filter(entry => entry.round === state.round);
  if (currentBids.some(entry => entry.playerId === bid.playerId)) {
    throw bidError('already-submitted', '你已经交过本轮出价。');
  }
  const member = state.members.find(entry => entry.id === bid.playerId);
  if (bid.amount > member.chips) throw bidError('insufficient-chips', '剩下的筹码不够这次出价。');
  if (!currentStalls(state).some(stall => stall.id === bid.stallId)) {
    throw bidError('stall-unavailable', '这个摊位本轮没有开张。');
  }
  const next = { ...state, bids: [...state.bids, bid] };
  return currentBids.length + 1 === state.members.length ? settleRound(next, now) : next;
}

export function projectMarket(state, { code, capacity, hostId }, viewerId, serverNow) {
  const currentBids = state.status === 'playing' ? state.bids.filter(bid => bid.round === state.round) : [];
  const own = currentBids.find(bid => bid.playerId === viewerId);
  return { code, capacity, status: state.status, hostId, viewerId, round: state.round, deadline: state.deadline,
    serverNow, members: state.members.map(member => ({ ...member, submitted: currentBids.some(bid => bid.playerId === member.id) })),
    stalls: state.status === 'playing' ? currentStalls(state) : [],
    myBid: own ? { stallId: own.stallId, amount: own.amount } : null, history: state.history };
}
