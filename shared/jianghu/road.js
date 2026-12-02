import { ITEMS } from './items.js';
import { randomSource } from './rules.js';
import { SECTS, TECHNIQUES } from './story.js';
import { CHAPTERS, ROAD_ENDINGS, roadEnding, roadPrologue } from './road-story.js';

export const STAT_NAMES = { force: '膂力', agility: '身法', sense: '眼力', heart: '人情' };
const statIds = Object.keys(STAT_NAMES);
const slots = ['weapon', 'armor', 'charm'];
const sects = new Map(SECTS.map(sect => [sect.id, sect]));
const techniques = new Map(TECHNIQUES.map(move => [move.id, move.name]));
const MAX_ROUNDS = 8;

function face(id, name, icon, description, stats, sectId) {
  return {id, name, icon, description, stats, ...(sectId && {sectId})};
}

export const FATE_POOLS = {
  origin: [
    face('ferry', '渡户子弟', 'ferry', '在船上长大，认水色也识风向。渡口常有人喊得出你的小名。', {agility: 1, sense: 2}),
    face('ridge', '山村猎户', 'bamboo', '从小循兽迹走山，熟悉背风坡的每条小道。', {force: 2, sense: 1}),
    face('market', '市井人家', 'inn', '在集市帮家里照应摊子，知道开口该先找谁。', {heart: 2, agility: 1}),
  ],
  identity: [
    face('escort', '镖行趟手', 'blade', '曾跟镖队走南闯北，看得出一车货该怎么过险道。', {force: 2, heart: 1}, 'blade'),
    face('healer', '游方郎中', 'jade', '背着药囊走村串户，遇上伤病，总有人先来找你。', {sense: 2, heart: 1}, 'fist'),
    face('runner', '驿道脚夫', 'road', '递过快信，也替人背过重物，沿路的脚店认得你的步子。', {agility: 2, force: 1}, 'sword'),
  ],
  gift: [
    face('strong', '臂力过人', 'attack', '抬货撑索是你的长处，正面过招也更有力。', {force: 3}),
    face('light', '脚程轻快', 'speed', '窄路上一步抢先，落脚总比旁人稳当。', {agility: 3}),
    face('keen', '耳目灵敏', 'clue', '隔着雨声也能听出异响，更易注意路上的变化。', {sense: 3}),
    face('kind', '善解人意', 'talisman', '看得出旁人的难处，更容易说动陌生人帮忙。', {heart: 3}),
  ],
};

const items = new Map(ITEMS.map(item => [item.id, item]));
const endingById = new Map(ROAD_ENDINGS.map(ending => [ending.id, ending]));
const isNumber = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const onlyKeys = (x, keys) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const emptyStats = () => ({force:0, agility:0, sense:0, heart:0});
function fail(message, code = 'BAD_ROAD') {
  throw Object.assign(new Error(message), { code, status:code === 'STALE_STEP' ? 409 : 400 });
}
function addStats(target, deltas) {
  for (const key of statIds) target[key] += deltas[key] || 0;
  return target;
}

export function roadItemStats(item) {
  const stats = emptyStats();
  if (!item) return stats;
  const old = item.stats;
  stats.force = Math.ceil((old.attack || 0) / 4);
  stats.agility = Math.ceil((old.speed || 0) / 3);
  stats.sense = Math.ceil((old.guard || 0) / 3);
  stats.heart = item.slot === 'charm' ? 1 : 0;
  if (item.slot === 'armor' && old.hp >= 6) stats.force += 1;
  return stats;
}

const roadItems = new Map(ITEMS.map(item => [item.id, {...item, roadStats:roadItemStats(item)}]));
function gearStats(state) {
  const stats = emptyStats();
  for (const id of Object.values(state.gear)) if (id) addStats(stats, roadItems.get(id).roadStats);
  return stats;
}
const equippedStats = state => addStats({...state.innateStats}, gearStats(state));

// Each domain has its own stream. Swapping equipment can change an action's odds,
// but simply opening the current scene, or coming back later, cannot reroll it.
function die(seed, domain, index, max) {
  return randomSource((seed ^ domain ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0)(max);
}

function freshState(record, legacy) {
  const random = randomSource(record.seed);
  const fate = {};
  const innateStats = {force:3, agility:3, sense:3, heart:3};
  for (const [key, pool] of Object.entries(FATE_POOLS)) {
    fate[key] = pool[random(pool.length)];
    addStats(innateStats, fate[key].stats);
  }
  for (let i = 0; i < 2; i++) innateStats[statIds[random(statIds.length)]]++;
  const gear = {weapon:sects.get(fate.identity.sectId).starter, armor:legacy?.equipment.armor || null, charm:legacy?.equipment.charm || null};
  return {
    phase:'draft', index:0, seed:record.seed, fate, innateStats, gear,
    owned:Object.values(gear).filter(Boolean), coins:0, flags:[], log:[], result:null, combat:null,
    event:null, trigger:null, ending:null,
    prologue:roadPrologue({origin:fate.origin.id, identity:fate.identity.id, gift:fate.gift.id}),
  };
}

function enterScene(state) {
  const chapter = CHAPTERS[state.index];
  const stats = equippedStats(state);
  const options = chapter.events.filter(event => (!event.origin || event.origin === state.fate.origin.id) &&
    (!event.identity || event.identity === state.fate.identity.id) && (!event.after || state.flags.includes(event.after)));
  const choices = options.map(event => {
    const value = event.weightStat ? stats[event.weightStat] : 0;
    const weight = 10 + 3 * value + (event.origin ? 12 : 0) + (event.identity ? 12 : 0) + (event.after ? 16 : 0);
    return {event, value, weight};
  });
  const total = choices.reduce((sum, option) => sum + option.weight, 0);
  let draw = die(state.seed, 0x86a35ca1, state.index, total);
  const selected = choices.find(row => (draw -= row.weight) < 0);
  const {event, value, weight} = selected;
  const reasons = [];
  if (event.origin) reasons.push(state.fate.origin.name + '的出身');
  if (event.identity) reasons.push(state.fate.identity.name + '的身份');
  if (event.after) reasons.push('此前' + (state.log.find(entry => entry.flag === event.after)?.choiceLabel || '结下的缘分'));
  if (event.weightStat) reasons.push(STAT_NAMES[event.weightStat] + ' ' + value);
  state.event = event;
  state.trigger = {
    chance: Math.round(100 * weight / total),
    reason: reasons.length ? reasons.join('、') + '影响了这次际遇' : '这段路上的寻常际遇',
    detail:event.reason || '', weight, totalWeight:total,
  };
  state.phase = 'event';
  state.result = null;
  state.combat = null;
}

function actionView(choice, stats) {
  const value = stats[choice.stat];
  const chance = clamp(50 + 6 * value - 5 * choice.difficulty, 15, 95);
  return {id:choice.id, label:choice.label, stat:choice.stat, chance,
    reason:STAT_NAMES[choice.stat] + ' ' + value + ' · 难度 ' + choice.difficulty, combat:choice.combat || null};
}

const postures = [
  {name:'试探快招', hurt:0, defend:0}, {name:'蓄势重击', hurt:5, defend:-1}, {name:'收架紧守', hurt:-3, defend:4},
];

function combatView(state) {
  const b = state.combat;
  const stats = equippedStats(state);
  const sect = sects.get(state.fate.identity.sectId);
  const [opening, finisher] = sect.techniqueIds.map(id => techniques.get(id));
  const intent = postures[(b.opening + b.round - 1) % postures.length];
  const incoming = Math.max(1, 6 + state.index + intent.hurt - Math.floor(stats.agility / 3));
  const power = Math.max(3, 2 * stats.force + Math.floor(stats.agility / 2) - intent.defend);
  const moves = [
    {id:'strike', label:sect.id === 'fist' ? '短拳探路' : opening,
      harm:power + (sect.id === 'sword' ? Math.floor(stats.agility / 2) : 0), taken:incoming, focus:1},
    {id:'guard', label:sect.id === 'fist' ? opening : '卸力架招',
      harm:3 + Math.floor(stats.heart / 2) + (sect.id === 'fist' ? Math.floor(incoming / 2) : 0), taken:Math.floor(incoming / 3), focus:2},
    {id:'skill', label:finisher, harm:power + 7 + stats.sense + (sect.id === 'blade' ? Math.max(2, intent.defend) : 0),
      taken:Math.max(0, incoming - 2), focus:-2, disabled:b.focus < 2},
  ].map(move => ({...move, harm:Math.min(b.enemyHp, move.harm), taken:move.harm >= b.enemyHp ? 0 : Math.min(b.hp, move.taken)}));
  const available = moves.filter(move => !move.disabled);
  const safe = available.filter(move => move.taken < b.hp);
  const candidates = safe.length ? safe : available;
  const best = candidates.find(move => move.harm >= b.enemyHp) || candidates.find(move => move.id === 'skill') ||
    (intent.hurt > 0 && b.round < MAX_ROUNDS && candidates.find(move => move.id === 'guard')) || candidates[0];
  return {...b, intent:intent.name, moves, autoMove:best.id};
}

function startFight(state, enemyName) {
  const stats = equippedStats(state);
  const maxHp = 20 + 3 * stats.force + 2 * stats.heart;
  const enemyMaxHp = 29 + 4 * state.index;
  state.combat = {enemyName, hp:maxHp, maxHp, enemyHp:enemyMaxHp, enemyMaxHp, focus:state.result.success ? 2 : 0,
    round:1, opening:die(state.seed, 0x5add62f7, state.index, postures.length)};
  state.phase = 'combat';
}

function settle(state) {
  const result = state.result;
  const choice = state.event.choices.find(choice => choice.id === result.choiceId);
  if (result.success && choice.flag && !state.flags.includes(choice.flag)) {
    state.flags.push(choice.flag);
    result.flag = choice.flag;
  }
  result.coins = (result.success ? 4 : 2) + (result.battle === 'win' ? 3 : 0);
  let itemId = result.success && choice.reward;
  if (!itemId && state.index === 0) itemId = 'boat-vest';
  if (!itemId && state.index === 3) itemId = 'tea-tag';
  if (!itemId && state.index === 6) itemId = 'bamboo-jacket';
  if (itemId && !state.owned.includes(itemId)) {
    state.owned.push(itemId);
    result.reward = roadItems.get(itemId);
  } else if (itemId) result.coins += 3;
  state.coins += result.coins;
  state.log.push(result);
  state.phase = 'result';
  state.combat = null;
}

function resolveChoice(state, choiceId) {
  const choice = state.event.choices.find(option => option.id === choiceId);
  if (!choice) fail('眼前没有这个办法。');
  const check = actionView(choice, equippedStats(state));
  const roll = 1 + die(state.seed, 0xf3db261d, state.index, 100);
  const success = roll <= check.chance;
  state.result = {
    title:state.event.title, chapterName:CHAPTERS[state.index].name,
    choiceId, choiceLabel:choice.label, stat:choice.stat, chance:check.chance, reason:check.reason, roll, success,
    text:success ? choice.success : choice.failure, coins:0, reward:null, battle:null, battleText:null, flag:null,
  };
  if (choice.combat) startFight(state, choice.combat);
  else settle(state);
}

function fight(state, moveId) {
  const move = combatView(state).moves.find(option => option.id === moveId && !option.disabled);
  if (!move) fail('本回合还不能用这招。');
  const b = state.combat;
  b.hp -= move.taken;
  b.enemyHp -= move.harm;
  b.focus = clamp(b.focus + move.focus, 0, 3);
  b.lastMove = {label:move.label, harm:move.harm, taken:move.taken};
  if (b.hp && b.enemyHp && b.round < MAX_ROUNDS) { b.round++; return; }
  state.result.battle = b.enemyHp ? 'loss' : 'win';
  const choice = state.event.choices.find(row => row.id === state.result.choiceId);
  const outcome = !b.enemyHp ? '你击退了' + b.enemyName : !b.hp ? '你力气用尽，只得收招退开' : '一时分不出胜负，你先抽身护队';
  const aftermath = choice.combatAfter?.[state.result.battle] || '你和阿禾护着种粮继续赶路。';
  state.result.battleText = '交手' + b.round + '回合，' + outcome + '。' + aftermath;
  settle(state);
}

function continueJourney(state) {
  if (state.phase !== 'result') fail('先处理眼前的事。');
  if (state.index + 1 < CHAPTERS.length) {
    state.index++;
    enterScene(state);
  } else {
    state.ending = roadEnding({flags:state.flags, successes:state.log.filter(row => row.success).length,
      total:CHAPTERS.length, origin:state.fate.origin.id, identity:state.fate.identity.id});
    state.phase = 'ending';
  }
}

function wear(state, itemId) {
  const item = items.get(itemId);
  if (!['event','result'].includes(state.phase) || !item || !state.owned.includes(itemId)) fail('当前不能换上这件装备。');
  state.gear[item.slot] = itemId;
}

function replayEntry(state, command) {
  if (typeof command === 'string') {
    if (command === 'onward') return continueJourney(state);
    if (state.phase === 'combat') return fight(state, command);
    if (state.phase === 'event') return resolveChoice(state, command);
  } else if (onlyKeys(command, ['wear']) && Array.isArray(command.wear) && command.wear.length >= 1 && command.wear.length <= slots.length) {
    const seen = new Set();
    for (const id of command.wear) {
      wear(state,id);
      const slot = items.get(id).slot;
      if (seen.has(slot)) fail('行囊记录不完整。');
      seen.add(slot);
    }
    return;
  }
  fail('这一步行程无法接续。');
}

function replay(save) {
  const road = save.road;
  const state = freshState(road, save.legacy);
  if (road.accepted) enterScene(state);
  for (const command of road.path) replayEntry(state, command);
  return state;
}

export function validRoad(record) {
  if (!onlyKeys(record, ['seed','step','accepted','path','endings']) || !isNumber(record.seed,0,0xffffffff) ||
    !isNumber(record.step,0,Number.MAX_SAFE_INTEGER - 1000) || typeof record.accepted !== 'boolean' || !Array.isArray(record.path) ||
    record.path.length > CHAPTERS.length * (MAX_ROUNDS + 2) * 2 || (!record.accepted && record.path.length) ||
    record.step < record.path.length + Number(record.accepted) || !Array.isArray(record.endings) || record.endings.length > ROAD_ENDINGS.length ||
    new Set(record.endings).size !== record.endings.length || !record.endings.every(id => endingById.has(id))) return false;
  return true;
}

export function canReplayRoad(save) {
  if (!validRoad(save.road)) return false;
  try { replay(save); return true; } catch { return false; }
}

export function roadView(save) {
  if (save?.version !== 4) return null;
  const state = replay(save);
  const stats = equippedStats(state);
  return {phase:state.phase, step:save.road.step, seed:state.seed, fate:state.fate, innateStats:state.innateStats,
    gearStats:gearStats(state), stats, prologue:state.prologue, index:state.index, total:CHAPTERS.length, chapter:CHAPTERS[state.index],
    event:state.event, trigger:state.trigger, result:state.result, log:state.log,
    choices:state.phase === 'event' ? state.event.choices.map(choice => actionView(choice,stats)) : [],
    combat:state.combat && combatView(state), coins:state.coins, inventory:state.owned.map(id => roadItems.get(id)),
    equipment:Object.fromEntries(slots.map(slot => [slot, roadItems.get(state.gear[slot]) || null])),
    canEquip:state.phase === 'event' || state.phase === 'result',
    ending:state.ending, pastEndings:save.road.endings.map(id => endingById.get(id))};
}

export function actRoad(save, action, context) {
  const existing = save?.version === 4;
  const road = existing ? save.road : null;
  if (action.step !== undefined && action.step !== (road?.step ?? 0)) fail('行程已更新，请查看当前一幕。','STALE_STEP');
  if (action.type === 'drawFate') {
    const state = existing ? replay(save) : null;
    if (state && !['draft','ending'].includes(state.phase)) fail('此程走完后才能另起一程。');
    if (!isNumber(context.seed,0,0xffffffff)) fail('命盘还没有转动。');
    const endings = [...(road?.endings || [])];
    if (state?.ending && !endings.includes(state.ending.id)) endings.push(state.ending.id);
    return {version:4, legacy:existing ? save.legacy : (save || null),
      road:{seed:context.seed, step:(road?.step ?? 0) + 1, accepted:false, path:[], endings}};
  }
  if (!existing) fail('请先转动开局命盘。');
  if (action.type === 'acceptFate') {
    if (road.accepted) fail('这位侠客已经出发。');
    return {...save, road:{...road, accepted:true, step:road.step + 1}};
  }
  const state = replay(save);
  const path = [...road.path];
  if (action.type === 'roadEquip') {
    const item = items.get(action.itemId);
    const previous = item && state.gear[item.slot];
    wear(state,action.itemId);
    if (previous === item.id) return save;
    const last = path.at(-1);
    // Repeatedly trying on equipment between decisions takes at most one record.
    const wearIds = last?.wear ? last.wear.filter(id => items.get(id).slot !== item.slot) : [];
    if (last?.wear) path.pop();
    path.push({wear:[...wearIds, item.id]});
  } else {
    if (action.step === undefined) fail('行程步数缺失。','STALE_STEP');
    let command;
    if (action.type === 'roadChoice' && ['event','combat'].includes(state.phase)) command = action.choiceId;
    else if (action.type === 'roadContinue' && state.phase === 'result') command = 'onward';
    else fail('请按当前行程选择下一步。');
    if (typeof command !== 'string' || (action.type === 'roadChoice' && command === 'onward')) fail('当前行动无效。');
    replayEntry(state,command);
    path.push(command);
  }
  return {...save, road:{...road, path, step:road.step + 1}};
}
