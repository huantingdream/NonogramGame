export const DUEL_MAX_HP = 18;
export const DUEL_MAX_ENERGY = 4;
export const DUEL_ROUND_MS = 12 * 60 * 60 * 1000;
export const DUEL_HEAVY_COST = 2;
export const DUEL_STRIKE_DAMAGE = 3;
export const DUEL_HEAVY_DAMAGE = 5;
export const DUEL_HEAVY_GUARD_DAMAGE = 2;
export const DUEL_CHARGE_GAIN = 2;
export const DUEL_BASIC_MOVE_IDS = ['strike', 'guard', 'charge', 'heavy', 'dodge'];
export const DUEL_MOVE_IDS = [...DUEL_BASIC_MOVE_IDS, 'special'];
export const DUEL_CLASSES = {
  swordsman: {
    id: 'swordsman', name: '剑客', hp: 16, strikeDamage: 4, heavyDamage: 5, heavyCost: 2, guardedDamage: 2,
    special: { name: '回风刺', cost: 1, damage: 3, counterMoves: ['strike'] }
  },
  staff: {
    id: 'staff', name: '棍师', hp: 20, strikeDamage: 2, heavyDamage: 5, heavyCost: 2, guardedDamage: 2, guardTaken: 1,
    special: { name: '回龙棍', cost: 1, damage: 3, counterMoves: ['heavy', 'special'] }
  },
  blade: {
    id: 'blade', name: '刀客', hp: 18, strikeDamage: 3, heavyDamage: 7, heavyCost: 3, guardedDamage: 3,
    special: { name: '破阵斩', cost: 3, damage: 6, guardedDamage: 4, staffGuardedDamage: 3 }
  }
};
export const DUEL_CLASS_IDS = Object.keys(DUEL_CLASSES);
const legacyClass = {
  id: null, name: '', hp: DUEL_MAX_HP, strikeDamage: DUEL_STRIKE_DAMAGE,
  heavyDamage: DUEL_HEAVY_DAMAGE, heavyCost: DUEL_HEAVY_COST, guardedDamage: DUEL_HEAVY_GUARD_DAMAGE
};
const legacyStaff = { ...DUEL_CLASSES.staff, hp: 22 };

const moveError = (code, message) => Object.assign(new Error(message), { statusCode: 409, code: `duel/${code}` });

export function duelClass(classId, specialsEnabled = true) {
  if (classId === 'staff' && !specialsEnabled) return legacyStaff;
  return Object.hasOwn(DUEL_CLASSES, classId) ? DUEL_CLASSES[classId] : legacyClass;
}

export function isDuelAttack(move, classId) {
  return move === 'strike' || move === 'heavy' || (move === 'special' && classId === 'blade');
}

export function createDuel(host) {
  const state = {
    status: 'waiting', round: 0, deadline: null, winnerId: null, endReason: null, classSelection: true, specialsEnabled: true,
    members: [], submissions: [], history: []
  };
  return addDuelMember(state, host);
}

export function addDuelMember(state, { id, name }) {
  return { ...state, members: [...state.members, { id, name, hp: DUEL_MAX_HP, energy: 0 }] };
}

export function selectDuelClass(state, playerId, classId) {
  if (!state.classSelection || state.status !== 'waiting') {
    throw moveError('class-selection-closed', '本场切磋已无法更换角色。');
  }
  if (state.members.find(member => member.id === playerId)?.classId === classId) return state;
  const members = state.members.map(member => member.id === playerId ? { ...member, classId } : member);
  return { ...state, members };
}

export function startDuel(state, now) {
  if (state.members.length < 2) throw moveError('not-ready', '两位侠客到齐才能切磋。');
  if (state.classSelection && state.members.some(member => !member.classId)) {
    throw moveError('classes-not-ready', '双方选好角色后才能开场。');
  }
  const members = state.classSelection
    ? state.members.map(member => ({ ...member, hp: duelClass(member.classId, state.specialsEnabled === true).hp }))
    : state.members;
  return { ...state, status: 'playing', round: 1, deadline: now + DUEL_ROUND_MS, members };
}

function gainEnergy(member, amount) {
  const gain = Math.min(amount, DUEL_MAX_ENERGY - member.energy);
  member.energy += gain;
  return gain;
}

function hurt(member, amount) {
  const damage = Math.min(amount, member.hp);
  member.hp -= damage;
  return damage;
}

function resolveAttack(actor, target, move, defense) {
  const stats = duelClass(actor.classId);
  const defender = duelClass(target.classId);
  const special = move === 'special' ? stats.special : null;
  const heavy = move !== 'strike';
  const attack = special ? { move, technique: actor.classId } : { move };
  if (move === 'heavy') actor.energy -= stats.heavyCost;
  if (defense === 'special' && defender.special?.counterMoves?.includes(move)) {
    return {
      type: 'counter', actorId: target.id, targetId: actor.id, technique: target.classId, move,
      damage: hurt(actor, defender.special.damage)
    };
  }
  if (defense === 'guard') {
    const guardedDamage = special
      ? (target.classId === 'staff' ? special.staffGuardedDamage : special.guardedDamage)
      : (defender.guardTaken ?? stats.guardedDamage);
    const chip = heavy ? guardedDamage : 0;
    const damage = hurt(target, chip);
    return { type: 'guard', actorId: target.id, targetId: actor.id, ...attack, damage, energy: gainEnergy(target, 1) };
  }
  if (defense === 'dodge' && heavy) {
    return { type: 'dodge', actorId: target.id, targetId: actor.id, ...attack, energy: gainEnergy(target, 1) };
  }
  const damage = hurt(target, special?.damage ?? (heavy ? stats.heavyDamage : stats.strikeDamage));
  const type = defense === 'charge' ? 'interrupt' : 'hit';
  return { type, actorId: actor.id, targetId: target.id, ...attack, damage };
}

function resolveQuietMove(actor, target, move) {
  if (move === 'charge') return { type: 'charge', actorId: actor.id, energy: gainEnergy(actor, DUEL_CHARGE_GAIN) };
  if (move === 'dodge') return { type: 'miss', actorId: actor.id, targetId: target.id };
  return { type: move, actorId: actor.id };
}

const resources = ({ id, hp, energy }) => ({ id, hp, energy });

export function resolveDuelRound(round, members, moves) {
  const before = members.map(resources);
  const fighters = members.map(member => {
    const cost = moves[member.id] === 'special' ? duelClass(member.classId).special.cost : 0;
    return { ...resources(member), classId: member.classId, energy: member.energy - cost };
  });
  const [left, right] = fighters;
  const pairs = [[left, right], [right, left]];
  const exchanges = [];
  const attacks = fighter => isDuelAttack(moves[fighter.id], fighter.classId);
  if (attacks(left) && attacks(right)) {
    exchanges.push({ type: 'clash', actorId: left.id, targetId: right.id });
  }
  for (const [actor, target] of pairs) {
    if (attacks(actor)) exchanges.push(resolveAttack(actor, target, moves[actor.id], moves[target.id]));
  }
  for (const [actor, target] of pairs) {
    const move = moves[actor.id];
    if (move === 'special' && !attacks(actor)) {
      const countered = exchanges.some(exchange => exchange.type === 'counter' && exchange.actorId === actor.id);
      if (!countered) exchanges.push({ type: 'special-miss', actorId: actor.id, targetId: target.id, technique: actor.classId, move });
    } else if (move === 'idle' || (!attacks(actor) && !attacks(target))) {
      exchanges.push(resolveQuietMove(actor, target, move));
    }
  }
  return { round, moves, before, after: fighters.map(resources), exchanges };
}

function duelResult(members, history) {
  const [left, right] = members;
  if (left.hp === 0 || right.hp === 0) {
    const survivor = members.find(member => member.hp > 0);
    return { winnerId: survivor?.id ?? null, endReason: 'knockout' };
  }
  const recent = history.slice(-3);
  if (recent.length === 3) {
    for (const [actor, target] of [[left, right], [right, left]]) {
      if (recent.every(turn => turn.moves[actor.id] !== 'idle' && turn.moves[target.id] === 'idle')) {
        return { winnerId: actor.id, endReason: 'forfeit' };
      }
    }
  }
  return null;
}

const currentSubmissions = state => state.submissions.slice(-state.members.length).filter(entry => entry.round === state.round);

function settleDuelRound(state, now) {
  const submissions = currentSubmissions(state);
  const moves = Object.fromEntries(state.members.map(({ id }) => [
    id, submissions.find(entry => entry.playerId === id)?.move ?? 'idle'
  ]));
  const result = resolveDuelRound(state.round, state.members, moves);
  const members = state.members.map((member, index) => ({ ...member, ...result.after[index] }));
  const history = [...state.history, result];
  const next = { ...state, members, history };
  const outcome = duelResult(members, history);
  if (outcome) return { ...next, ...outcome, status: 'finished', deadline: null };
  return { ...next, round: state.round + 1, deadline: now + DUEL_ROUND_MS };
}

export function advanceDuel(state, now) {
  if (state.status !== 'playing' || now < state.deadline) return state;
  const next = currentSubmissions(state).length ? settleDuelRound(state, state.deadline) : state;
  if (next.status !== 'playing' || now < next.deadline) return next;
  // Unplayed windows keep the current combat round open and create no empty replays.
  const elapsedWindows = Math.floor((now - next.deadline) / DUEL_ROUND_MS) + 1;
  return { ...next, deadline: next.deadline + elapsedWindows * DUEL_ROUND_MS };
}

export function submitDuelMove(state, submission, now) {
  const { actionId, playerId, move, round } = submission;
  const previous = state.submissions.findLast(entry => entry.playerId === playerId && entry.actionId === actionId);
  if (previous) {
    if (previous.move !== move || previous.round !== round) {
      throw moveError('action-conflict', '这次提交已登记为另一招，请刷新房间查看。');
    }
    return state;
  }
  if (state.status !== 'playing' || round !== state.round) {
    throw moveError('round-changed', '这回合已经结束，请查看最新一回合。');
  }
  const current = currentSubmissions(state);
  if (current.some(entry => entry.playerId === playerId)) {
    throw moveError('already-submitted', '你已锁定本回合的招式。');
  }
  const member = state.members.find(entry => entry.id === playerId);
  const role = duelClass(member.classId);
  if (move === 'heavy' && member.energy < role.heavyCost) {
    throw moveError('insufficient-energy', '气力不足，无法施展重击。');
  }
  if (move === 'special') {
    if (state.specialsEnabled !== true || !role.special) {
      throw moveError('special-unavailable', '本场切磋沿用原规则，无法施展专属招式。');
    }
    if (member.energy < role.special.cost) {
      throw moveError('insufficient-energy', `劲力不足，无法施展${role.special.name}。`);
    }
  }
  const next = { ...state, submissions: [...state.submissions, submission] };
  return current.length + 1 === state.members.length ? settleDuelRound(next, now) : next;
}

export function projectDuel(state, { code, hostId }, viewerId, serverNow) {
  const current = state.status === 'playing' ? currentSubmissions(state) : [];
  const specialsEnabled = state.specialsEnabled === true;
  return {
    code, hostId, viewerId, serverNow, status: state.status, round: state.round, deadline: state.deadline,
    history: state.history, winnerId: state.winnerId, endReason: state.endReason, classSelection: Boolean(state.classSelection),
    specialsEnabled,
    members: state.members.map(({ id, name, hp, energy, classId = null }) => {
      const visibleClass = state.status !== 'waiting' || id === viewerId ? classId : null;
      const hidden = state.status === 'waiting' && state.classSelection && !visibleClass;
      return {
        id, name, hp, energy, classSelected: classId !== null, classId: visibleClass,
        maxHp: hidden ? null : duelClass(classId, specialsEnabled).hp,
        submitted: current.some(entry => entry.playerId === id)
      };
    }),
    myMove: current.find(entry => entry.playerId === viewerId)?.move ?? null
  };
}
