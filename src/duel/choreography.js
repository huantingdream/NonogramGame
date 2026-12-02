import { duelClass, isDuelAttack } from '../../shared/duel.js';

const receivingHits = new Set(['hit', 'interrupt']);
const defensiveEvents = new Set(['guard', 'dodge']);
const effectOrder = ['counter', 'clash', 'interrupt', 'guard', 'dodge', 'hit', 'special-miss', 'charge', 'miss', 'idle'];

const keyBeat = (phase, at, motion = 0) => ({ phase, at, motion });
const inBetween = (phase, at, motion, from, to, fraction) => ({ phase, at, motion, from, to, fraction });

export const fightBeats = [
  keyBeat('windup', 0),
  inBetween('prepare', 125, 115, 'windup', 'approach', .2),
  inBetween('lift', 250, 120, 'windup', 'approach', .5),
  keyBeat('approach', 385, 145),
  inBetween('commit', 530, 100, 'approach', 'impact', .7),
  keyBeat('impact', 660, 36),
  inBetween('follow', 835, 115, 'impact', 'recoil', .4),
  keyBeat('recoil', 970, 140),
  inBetween('settle', 1125, 150, 'recoil', 'recover', .45),
  keyBeat('recover', 1300, 160),
  inBetween('release', 1480, 180, 'recover', 'done', .55),
  keyBeat('done', 1840)
];

const counterBeats = {
  swordsman: [
    keyBeat('windup', 0),
    inBetween('prepare', 125, 120, 'windup', 'approach', .25),
    keyBeat('approach', 260, 125),
    inBetween('commit', 400, 115, 'approach', 'parry', .65),
    keyBeat('parry', 540, 40),
    inBetween('releaseStrike', 720, 105, 'parry', 'impact', .45),
    keyBeat('impact', 840, 40),
    inBetween('follow', 1015, 130, 'impact', 'recoil', .4),
    keyBeat('recoil', 1160, 145),
    inBetween('settle', 1320, 145, 'recoil', 'recover', .5),
    keyBeat('recover', 1480, 150),
    inBetween('release', 1645, 160, 'recover', 'done', .55),
    keyBeat('done', 1940)
  ],
  staff: [
    keyBeat('windup', 0),
    inBetween('prepare', 145, 130, 'windup', 'approach', .25),
    keyBeat('approach', 290, 140),
    inBetween('commit', 450, 145, 'approach', 'parry', .6),
    keyBeat('parry', 620, 45),
    inBetween('releaseStrike', 830, 120, 'parry', 'impact', .45),
    keyBeat('impact', 970, 50),
    inBetween('follow', 1150, 135, 'impact', 'recoil', .4),
    keyBeat('recoil', 1300, 145),
    inBetween('settle', 1460, 140, 'recoil', 'recover', .5),
    keyBeat('recover', 1620, 150),
    inBetween('release', 1780, 180, 'recover', 'done', .55),
    keyBeat('done', 2120)
  ]
};

const bladeBeats = [
  keyBeat('windup', 0),
  inBetween('prepare', 135, 130, 'windup', 'approach', .26),
  keyBeat('approach', 280, 150),
  inBetween('commit', 450, 115, 'approach', 'contact', .64),
  keyBeat('contact', 580, 115),
  inBetween('releaseStrike', 705, 110, 'contact', 'impact', .58),
  keyBeat('impact', 835, 55),
  inBetween('follow', 1015, 140, 'impact', 'recoil', .42),
  keyBeat('recoil', 1170, 155),
  inBetween('settle', 1340, 150, 'recoil', 'recover', .5),
  keyBeat('recover', 1510, 155),
  inBetween('release', 1680, 190, 'recover', 'done', .55),
  keyBeat('done', 2050)
];

const hitPhases = new Set(['impact', 'recoil', 'recover', 'done']);
const movementPoses = {
  strike: { prepare: 'step', lift: 'step', commit: 'strikeStart', follow: 'strikeFollow', settle: 'strikeExit' },
  heavy: { prepare: 'heavyCoil', lift: 'heavyLift', commit: 'heavyDrive', follow: 'heavyFinish' },
  guard: { prepare: 'guardRaise', lift: 'guardBrace', commit: 'guardBrace', follow: 'guardBrace', settle: 'guardRelease' },
  dodge: { prepare: 'dodgeSlip', lift: 'dodgeSlip', commit: 'dodgeSlip', settle: 'dodgeSlip' },
  charge: { prepare: 'chargeGather', lift: 'chargePeak', commit: 'chargePeak' },
  special: {
    prepare: 'specialPrep', commit: 'specialSet', releaseStrike: 'specialRelease',
    follow: 'specialConnect', settle: 'specialDrag', release: 'specialExit'
  }
};

export function beatsForTurn(members, turn) {
  const counter = turn?.exchanges.find(event => event.type === 'counter');
  if (counter && counterBeats[counter.technique]) return counterBeats[counter.technique];
  const bladeSpecial = members.some(member => member.classId === 'blade' && turn?.moves[member.id] === 'special');
  return bladeSpecial ? bladeBeats : fightBeats;
}

function stageEffect(exchanges) {
  return effectOrder.map(type => exchanges.find(event => event.type === type && (type !== 'guard' || event.targetId)))
    .find(Boolean) ?? exchanges.find(event => event.type === 'guard');
}

function impactPause(effect, turn) {
  if (!effect?.targetId || !['counter', 'clash', 'interrupt', 'guard', 'hit'].includes(effect.type)) return 0;
  if (effect.type === 'counter') return effect.technique === 'staff' ? 92 : 82;
  const bladeCut = effect.move === 'special' || (effect.type === 'clash' && turn.exchanges.some(event => event.move === 'special'));
  if (bladeCut) return 132;
  if (effect.type === 'clash' || isKnockout(turn)) return 110;
  if (effect.move === 'heavy') return 94;
  if (effect.type === 'interrupt') return 76;
  return effect.type === 'guard' ? 52 : 64;
}

export function beatsWithHitStop(beats, turn) {
  if (!turn) return beats;
  const effect = stageEffect(turn.exchanges);
  const impact = impactPause(effect, turn);
  if (!impact) return beats;
  const parry = effect.type === 'counter' ? (effect.technique === 'staff' ? 58 : 48) : 0;
  let elapsed = 0;
  return beats.map(beat => {
    const hitStop = beat.phase === 'impact' ? impact : beat.phase === 'parry' ? parry : 0;
    const adjusted = { ...beat, at: beat.at + elapsed, hitStop };
    elapsed += hitStop;
    return adjusted;
  });
}

function counterPose(persona, { direction, phase, braced, staff, usesBlade, knockdown }) {
  if (knockdown && (phase === 'recoil' || phase === 'recover')) {
    persona.pose = 'down';
    persona.x -= direction * (phase === 'recoil' ? 2 : 3);
    return persona;
  }
  if (braced) {
    const frames = {
      windup: ['specialReady', staff ? 3 : 1],
      approach: ['specialApproach', staff ? 5 : 6],
      parry: ['specialContact', staff ? 6 : 10],
      impact: ['specialStrike', staff ? 12 : 18],
      recoil: ['specialFollow', staff ? 9 : 14],
      recover: ['specialRecover', 3]
    };
    const [pose, advance] = frames[phase];
    persona.pose = pose;
    persona.x += direction * advance;
    persona.dash = !staff && phase === 'impact';
    return persona;
  }
  const incoming = {
    windup: [usesBlade ? 'specialReady' : 'windup', -2],
    approach: [usesBlade ? 'specialApproach' : staff ? 'heavy' : 'attack', staff ? 28 : 26],
    parry: [usesBlade ? 'specialContact' : staff ? 'heavy' : 'attack', staff ? 31 : 28],
    impact: ['hurt', staff ? 25 : 21],
    recoil: ['hurt', staff ? 17 : 14],
    recover: ['recover', 2]
  };
  const [pose, advance] = incoming[phase];
  persona.pose = pose;
  persona.x += direction * advance;
  persona.tilt = direction * (phase === 'impact' ? -5 : phase === 'recoil' ? -11 : 0);
  persona.y = phase === 'recoil' ? staff ? -7 : -3 : 0;
  persona.dash = phase === 'approach';
  return persona;
}

function combatant(member, index, turn, phase, bothAttack, counter) {
  const id = member.id;
  const direction = index === 0 ? 1 : -1;
  const home = index === 0 ? 25 : 75;
  const move = turn?.moves?.[id];
  const events = turn?.exchanges ?? [];
  const attack = isDuelAttack(move, member.classId);
  const usesSpecial = move === 'special';
  const usesBlade = usesSpecial && member.classId === 'blade';
  const received = events.find(event => receivingHits.has(event.type) && event.targetId === id);
  const defended = events.find(event => defensiveEvents.has(event.type) && event.actorId === id && event.targetId);
  const denied = events.find(event => defensiveEvents.has(event.type) && event.targetId === id);
  const hadImpact = hitPhases.has(phase);
  const resources = (hadImpact ? turn?.after : turn?.before)?.find(player => player.id === id) ?? member;
  const knockdown = resources.hp === 0;
  const counterDamage = counter?.targetId === id ? counter.damage : 0;
  const persona = {
    id, x: home, y: 0, tilt: 0, pose: 'idleA', aura: false, dash: false,
    damage: hadImpact ? (received?.damage ?? defended?.damage ?? counterDamage) : 0, resources
  };
  const travel = bothAttack ? 17 : denied?.type === 'dodge' ? 33 : usesBlade ? 35 : 39;
  if (phase === 'idle' || phase === 'done') {
    if (knockdown) {
      persona.pose = 'down';
      persona.x -= direction * 3;
    }
    return persona;
  }

  if (counter) return counterPose(persona, {
    direction, phase, braced: counter.actorId === id, staff: counter.technique === 'staff', usesBlade, knockdown
  });

  const ready = phase === 'windup' || phase === 'approach' || phase === 'contact';
  if (ready) {
    if (attack) {
      persona.pose = usesBlade ? {
        windup: 'specialReady', approach: 'specialApproach', contact: 'specialContact'
      }[phase] : phase === 'windup' ? 'windup' : move === 'heavy' ? 'heavy' : 'attack';
      persona.x += direction * (phase === 'windup' ? -2 : travel - (usesBlade && phase === 'approach' ? 8 : 2));
      persona.y = phase === 'approach' ? -2 : 0;
      persona.dash = phase === 'approach';
    } else if (usesSpecial) {
      persona.pose = phase === 'windup' ? 'specialReady' : 'specialApproach';
      persona.x += direction * 2;
    } else if (move === 'charge') {
      persona.pose = 'charge';
      persona.aura = true;
    } else if (move === 'guard') {
      persona.pose = 'guard';
      persona.x += direction * (defended ? 2 : 0);
    } else if (move === 'dodge') {
      persona.pose = 'dodge';
      persona.x -= direction * (phase === 'approach' && defended ? 6 : 2);
      persona.y = phase === 'approach' && defended ? -7 : 0;
    }
    return persona;
  }

  if (phase === 'recover') {
    persona.pose = knockdown ? 'down' : usesSpecial && !received ? 'specialRecover'
      : received || (move && move !== 'idle') ? 'recover' : 'idleA';
    persona.x -= direction * (knockdown ? 3 : 0);
    return persona;
  }

  const recoil = phase === 'recoil';
  if (attack) {
    persona.x += direction * (travel - (recoil ? received ? 12 : denied?.type === 'guard' ? 7 : 4 : 0));
    persona.pose = usesBlade ? recoil ? 'specialFollow' : 'specialStrike'
      : recoil ? 'follow' : move === 'heavy' ? 'heavy' : 'attack';
    persona.y = recoil ? 0 : -1;
  }
  if (received) {
    if (!attack || recoil) persona.pose = knockdown && recoil ? 'down' : 'hurt';
    if (!attack) persona.x -= direction * (recoil ? 9 : 0.75);
    persona.tilt = direction * (recoil ? -7 : -3);
    persona.y = recoil ? -3 : -1;
  } else if (move === 'guard') {
    persona.pose = 'guard';
    const cracked = defended?.move === 'special' && defended.damage > 0;
    persona.x += direction * (defended ? recoil ? cracked ? -8 : -2 : 2 : 0);
    persona.tilt = defended ? direction * (recoil ? cracked ? -7 : 0 : -3) : 0;
  } else if (move === 'dodge') {
    persona.pose = 'dodge';
    persona.x -= direction * (defended ? 12 : recoil ? 4 : 6);
    persona.y = defended && !recoil ? -9 : 0;
  } else if (move === 'charge') {
    persona.pose = 'charge';
    persona.aura = true;
  } else if (usesSpecial && !usesBlade) {
    persona.pose = 'specialRecover';
    persona.x += direction * 2;
  }
  return persona;
}

function interpolateFighter(from, to, move, beat, countered, braced) {
  const { phase, fraction } = beat;
  const { resources, damage } = from;
  const mix = (start, end) => start + (end - start) * fraction;
  const withdrawing = phase === 'releaseStrike' && countered;
  const hit = from.pose === 'hurt' || from.pose === 'down';
  let pose = movementPoses[move]?.[phase] ?? from.pose;

  if (withdrawing) pose = from.pose;
  if (hit) {
    if (phase === 'follow') pose = 'hurtBuckle';
    else if (from.pose === 'down') pose = 'down';
    else pose = 'hurtRecover';
  } else if (move === 'special' && !braced && from.pose === 'specialRecover') {
    pose = phase === 'release' ? 'specialExit' : 'specialRecover';
  } else if (phase === 'release' && to.pose === 'down') pose = 'down';

  return { ...from, x: mix(from.x, to.x), y: mix(from.y, to.y), tilt: mix(from.tilt, to.tilt),
    dash: from.dash || (to.dash && phase === 'commit'), pose, resources, damage };
}

export function stageScene(members, turn, beat) {
  const phase = typeof beat === 'string' ? beat : beat.phase;
  const exchanges = turn?.exchanges ?? [];
  const bothAttack = members.length === 2 && members.every(member => isDuelAttack(turn?.moves?.[member.id], member.classId));
  const counter = exchanges.find(event => event.type === 'counter');
  const fighters = members.map((member, index) => {
    const at = anchor => combatant(member, index, turn, anchor, bothAttack, counter);
    if (!beat.from) return at(phase);
    return interpolateFighter(at(beat.from), at(beat.to), turn?.moves?.[member.id], beat,
      counter?.targetId === member.id, counter?.actorId === member.id);
  });
  const effect = stageEffect(exchanges);
  const bladeSpecial = members.some(member => member.classId === 'blade' && turn?.moves[member.id] === 'special');
  const actor = fighters.find(fighter => fighter.id === effect?.actorId);
  const target = fighters.find(fighter => fighter.id === effect?.targetId);
  let impactX = actor?.x ?? 50;
  if (actor && target) {
    const towardTarget = Math.sign(target.x - actor.x);
    if (receivingHits.has(effect.type) || (effect.type === 'counter' && phase !== 'parry')) impactX = target.x - towardTarget * 2;
    else if (effect.type === 'guard') impactX = actor.x + towardTarget * 3;
    else if (effect.type === 'dodge') impactX = target.x - towardTarget * 10;
    else impactX = (actor.x + target.x) / 2;
  }
  return { fighters, effect, impactX, bladeSpecial, hadImpact: hitPhases.has(beat.from ?? phase) };
}

const contactCloseupPhases = new Set(['impact', 'follow', 'recoil']);

function isKnockout(turn) {
  return turn.after.some(({ id, hp }) => hp === 0 && turn.before.some(player => player.id === id && player.hp > 0));
}

export function stagePresentation(members, turn, preference) {
  if (!turn || members.length !== 2 || preference === 'embedded') return null;
  const counter = turn.exchanges.find(({ type }) => type === 'counter');
  const special = members.find(member => turn.moves[member.id] === 'special' && duelClass(member.classId).special);
  const clash = turn.exchanges.some(({ type }) => type === 'clash');
  const interrupt = turn.exchanges.some(({ type }) => type === 'interrupt');
  const knockout = isKnockout(turn);
  if (!counter && !special && !clash && !interrupt && !knockout && preference !== 'fullscreen') return null;

  const survivor = knockout ? turn.after.find(({ hp }) => hp > 0) : null;
  const actor = members.find(({ id }) => id === survivor?.id) ?? members.find(({ id }) => id === counter?.actorId) ?? special;
  const role = actor?.classId ?? null;
  const skill = actor && turn.moves[actor.id] === 'special' ? duelClass(role).special?.name : null;
  const type = knockout ? 'knockout' : counter ? 'counter' : special ? 'special' : clash ? 'clash' : interrupt ? 'interrupt' : 'replay';
  const titles = { knockout: survivor ? '决胜一击' : '最后交锋', clash: '双招交锋', interrupt: '打断蓄力', replay: '交手回放' };
  const label = [actor?.name, knockout ? skill : null].filter(Boolean).join(' · ');
  return { title: titles[type] ?? skill ?? '反击', label, subtitle: label, role, type, knockout, round: turn.round,
    side: actor ? (actor.id === members[0].id ? 'left' : 'right') : null };
}

export function stageCamera(turn, phase, contactX, reduced = false) {
  if (!turn || reduced) return null;
  const counter = turn.exchanges.some(({ type }) => type === 'counter');
  const dramaticHit = turn.exchanges.some(({ type, move }) => type === 'clash' || type === 'interrupt' ||
    (type === 'guard' && move === 'special'));
  const knockout = isKnockout(turn);
  if (!counter && !dramaticHit && !knockout) return null;
  const closeup = contactCloseupPhases.has(phase) || (counter && (phase === 'parry' || phase === 'releaseStrike'));
  return { closeup, focusX: Math.max(26, Math.min(74, contactX)) };
}

export function exchangeCaption(event, members, events) {
  if (!event) return '';
  if (events.every(({ type }) => type === 'charge') && events.length === 2) return '两人各自聚起劲力';
  if (events.every(({ type }) => type === 'idle') && events.length === 2) return '两人本轮均未应招';
  const nameOf = id => members.find(member => member.id === id)?.name ?? '对手';
  const actor = nameOf(event.actorId);
  const target = nameOf(event.targetId);
  const technique = duelClass(event.technique).special?.name;
  if (event.type === 'hit') {
    const missed = events.find(item => item.type === 'special-miss' && item.actorId === event.targetId);
    if (missed) return `${target}的${duelClass(missed.technique).special?.name ?? '反击'}落空，${actor}命中`;
    return event.move === 'special' ? `${actor}以破阵斩命中${target}` : `${actor}命中${target}`;
  }
  switch (event.type) {
    case 'counter': return `${actor}以${technique ?? '反击'}卸开来招，反击${target}`;
    case 'special-miss': return events.filter(item => item.type === 'special-miss').length === 2
      ? '两人的反击都落空了' : `${actor}的${technique ?? '反击'}落空`;
    case 'interrupt': return event.move === 'special' ? `${actor}以破阵斩打断了${target}的蓄力` : `${actor}打断了${target}的蓄力`;
    case 'clash': return '两人同刻出招，互相命中';
    case 'guard': return event.move === 'special' ? `${target}以破阵斩压过${actor}的招架`
      : event.targetId ? `${actor}架住了${target}的一击` : `${actor}摆出守势`;
    case 'dodge': return `${actor}闪过了${target}的${event.move === 'special' ? '破阵斩' : '重击'}`;
    case 'charge': return `${actor}聚起劲力`;
    case 'miss': return `${actor}侧身闪避`;
    default: return '本轮有人未出招';
  }
}
