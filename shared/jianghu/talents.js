import { levelFor } from './rules.js';

const branch = (sectId, name, nodes) => nodes.map(([id, title, description], i) => ({
  id, sectId, branch: name, rank: i + 1, name: title, description,
}));

export const TALENTS = [
  ...branch('sword', '抢先', [
    ['sword-tip', '听风探柳', '普攻迎试探快招，额外伤敌 3。'],
    ['sword-thread', '穿帘取隙', '普攻迎试探快招，再多攒 1 劲力。'],
    ['sword-intercept', '截流一剑', '场上有人危及证物或同伴时，普攻或绝招都能打断，并额外伤敌 4。'],
  ]),
  ...branch('sword', '回身', [
    ['sword-return', '回燕挑灯', '架招之后再普攻，额外伤敌 4。'],
    ['sword-slip', '移步藏锋', '架住蓄力重击，少受 3 点伤害并多攒 1 劲力。'],
    ['sword-riposte', '燕掠回廊', '架招之后使绝招，以身法再增伤，至少 4 点。'],
  ]),
  ...branch('blade', '破架', [
    ['blade-split', '拨刀问路', '普通出刀迎紧守架势，额外伤敌 4。'],
    ['blade-crack', '断竹留隙', '普攻拆过紧守，下一记普攻或绝招额外伤敌 5。'],
    ['blade-crash', '滚雷三叠', '绝招击中紧守架势时额外伤敌 6，收回 1 劲力。'],
  ]),
  ...branch('blade', '护镖', [
    ['blade-wall', '横刀护辕', '架招时再少受 2 点伤害。'],
    ['blade-escort', '截镖回马', '架招也能挡下危及证物或同伴的动作，成功时额外伤敌 3。'],
    ['blade-wheel', '回马拖刀', '架招后用普攻或绝招，额外伤敌 5。'],
  ]),
  ...branch('fist', '听劲', [
    ['fist-root', '沉肩听劲', '架住蓄力重击，额外反震 3 点。'],
    ['fist-echo', '回桥借势', '上回合看准了敌势，这次架招额外反震 4 点。'],
    ['fist-bell', '双环震钟', '上回合看准敌势，本回合再架住重击或使绝招拆紧守，额外反震 6 点。'],
  ]),
  ...branch('fist', '短打', [
    ['fist-probe', '寸拳试路', '普攻额外伤敌 2。'],
    ['fist-gap', '贴掌破门', '普攻探过路，下一招用绝招额外伤敌 5。'],
    ['fist-close', '穿户伏虎', '普攻后接绝招，收回 1 劲力，并能截住危及证物或同伴的动作。'],
  ]),
];

export function talentPoints(save) {
  if (!save) return 0;
  const level = levelFor(save.xp);
  const escortClues = save.activeCase === 'theatre' ? save.otherCase?.clues : save.clues;
  return Number(Boolean(escortClues?.includes('charred-seal'))) + [4, 7, 10].filter(mark => level >= mark).length;
}

export function validTalentAllocation(save, ids) {
  if (!save || !Array.isArray(ids) || ids.length > talentPoints(save) || new Set(ids).size !== ids.length) return false;
  const school = TALENTS.filter(node => node.sectId === save.sectId);
  return ids.every(id => {
    const node = school.find(row => row.id === id);
    return node && school.filter(row => row.branch === node.branch && row.rank < node.rank).every(row => ids.includes(row.id));
  });
}

export function readIntentCorrectly(move, intent) {
  return intent === 'quick' ? move === 'strike' : intent === 'brace' ? move === 'skill' : intent === 'heavy' && move === 'guard';
}

// Deltas apply after the ordinary move calculation and before the usual caps.
// A protected scene objective is additional to the hero's own damage/guard.
const effects = {
  'sword-tip': t => t.strike && t.quick && { harm: 3 },
  'sword-thread': t => t.strike && t.quick && { focus: 1 },
  'sword-intercept': t => t.threat && (t.strike || t.skill) && { protect: true, harm: 4 },
  'sword-return': t => t.afterGuard && t.strike && { harm: 4 },
  'sword-slip': t => t.guard && t.heavy && { reduce: 3, focus: 1 },
  'sword-riposte': t => t.afterGuard && t.skill && { harm: Math.max(4, Math.floor(t.speed / 3)) },
  'blade-split': t => t.strike && t.brace && { harm: 4 },
  'blade-crack': t => t.afterStrike && t.previousIntent === 'brace' && (t.strike || t.skill) && { harm: 5 },
  'blade-crash': t => t.skill && t.brace && { harm: 6, focus: 1 },
  'blade-wall': t => t.guard && { reduce: 2 },
  'blade-escort': t => t.threat && t.guard && { protect: true, harm: 3 },
  'blade-wheel': t => t.afterGuard && (t.strike || t.skill) && { harm: 5 },
  'fist-root': t => t.guard && t.heavy && { harm: 3 },
  'fist-echo': t => t.previousCorrect && t.guard && { harm: 4 },
  'fist-bell': t => t.previousCorrect && ((t.guard && t.heavy) || (t.skill && t.brace)) && { harm: 6 },
  'fist-probe': t => t.strike && { harm: 2 },
  'fist-gap': t => t.afterStrike && t.skill && { harm: 5 },
  'fist-close': t => t.afterStrike && t.skill && { focus: 1, protect: Boolean(t.threat) },
};

export function talentEffects({ ids = [], move, intent, previousMove, previousIntent, previousCorrect, hero, threat }) {
  const turn = {
    strike: move === 'strike', guard: move === 'guard', skill: move === 'skill',
    quick: intent === 'quick', brace: intent === 'brace', heavy: intent === 'heavy',
    afterGuard: previousMove === 'guard', afterStrike: previousMove === 'strike',
    previousIntent, previousCorrect, speed: hero?.speed ?? 0, threat,
  };
  const result = { harm: 0, reduce: 0, focus: 0, protect: false, names: [] };
  for (const node of TALENTS) {
    if (!ids.includes(node.id)) continue;
    const effect = effects[node.id](turn);
    if (!effect) continue;
    result.harm += effect.harm ?? 0;
    result.reduce += effect.reduce ?? 0;
    result.focus += effect.focus ?? 0;
    result.protect ||= Boolean(effect.protect);
    result.names.push(node.name);
  }
  return result;
}
