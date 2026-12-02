import { CHAPTERS, CLUES, ENCOUNTERS, ENDINGS, ROUTES, SECTS, SECT_STORIES, TECHNIQUES } from './story.js';
import { ITEMS } from './items.js';
import { levelFor, randomSource, statsFor } from './rules.js';
import { legacyDuration, settleLegacy } from './legacy.js';
import { actRoad, canReplayRoad } from './road.js';
import { historyGroup, recordLine, rememberReports, validCaptions, validPriorReports } from './history.js';

import { CASES, ALL_ROUTES, ALL_CLUES, ALL_ENCOUNTERS, ALL_ENDINGS, getCase, availableLeads,
  canSwitchCase, emptyCaseProgress, caseProgress, sideEvents, objectiveView, proofView } from './casebook.js';
import { PROOFS, EPILOGUES, OBJECTIVE_CONTENT } from './case-content.js';
import { talentPoints, validTalentAllocation, talentEffects, readIntentCorrectly } from './talents.js';

export { CASES, ALL_ROUTES, ALL_CLUES, ALL_ENCOUNTERS, ALL_ENDINGS, getCase, availableLeads, canSwitchCase, talentPoints as skillBudget };
export { CHAPTERS, CLUES, ENCOUNTERS, ENDINGS, ITEMS, ROUTES, SECTS, SECT_STORIES, TECHNIQUES, levelFor, statsFor };
export { FATE_POOLS, STAT_NAMES, roadItemStats, roadView } from './road.js';

const byId = rows => new Map(rows.map(row => [row.id, row]));
const sects = byId(SECTS), routes = byId(ALL_ROUTES), items = byId(ITEMS), skills = byId(TECHNIQUES);
const sources = byId([...ALL_ENCOUNTERS, ...ALL_CLUES]);
const slots = ['weapon', 'armor', 'charm'];
const events = byId([...ALL_ENCOUNTERS, ...sideEvents]);
const MAX_XP = 9999999, MAX_COINS = 99999999, MAX_ROUNDS = 10;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const inRange = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const isTime = n => inRange(n, 0, Number.MAX_SAFE_INTEGER - 86400000);
const isTripId = id => typeof id === 'string' && id.length > 0 && id.length <= 100;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (obj, keys) => isRecord(obj) && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const unique = list => [...new Set(list)];
const uniqueIds = (ids, rows) => Array.isArray(ids) && ids.length <= rows.length && unique(ids).length === ids.length && ids.every(id => rows.some(row => row.id === id));
const nullableId = (id, rows) => id === null || rows.some(row => row.id === id);
const prose = value => typeof value === 'string' && value.length > 0 && value.length < 600;

function fail(code, message) {
  const status = ['NO_HERO', 'ALREADY_CREATED', 'BUSY', 'STALE_STEP'].includes(code) ? 409 : 400;
  throw Object.assign(new Error(message), { code, status });
}

export function nextClue(state) { return state ? getCase(state).clues[state.clues.length] || null : null; }

export function availableRoutes(state) {
  if (!state) return [];
  const book = getCase(state);
  const next = nextClue(state);
  if (book.id === 'theatre') {
    // The six investigations are distinct destinations. Revisit any completed scene.
    return book.routes.slice(0, Math.min(book.routes.length, state.clues.length + 1));
  }
  if (!state.clues.length) return [book.routes[0]];
  const open = next?.chapterId ?? book.chapters.at(-1).id;
  const last = book.chapters.findIndex(chapter => chapter.id === open);
  return book.routes.slice(1).filter(route => book.chapters.findIndex(chapter => chapter.id === route.chapterId) <= last);
}

function upgradeV2(state) {
  return { ...state, version: 3, activeCase: 'escort', otherCase: emptyCaseProgress(), talents: [], testimonies: [], epilogues: [],
    proofs: PROOFS.filter(p => p.caseId === 'escort' && state.clues.includes(p.clueId)).map(p => p.id) };
}

export function upgradeSave(state) {
  if (!state || state.version === 3 || state.version === 4) return state;
  if (state.version === 2) return upgradeV2(state);
  if (state.version !== 1) return state;
  const settled = settleLegacy(state);
  const priorReports = state.trip ? rememberReports(state, state.trip.id) : [];
  return upgradeV2({ ...settled, decisions: [], flags: [], endingId: null, endings: [], priorReports });
}

function createHero(sectId) {
  const sect = sects.get(sectId);
  if (!sect) fail('UNKNOWN_SECT', '请选择一个门派。');
  return {
    version: 3, activeCase: 'escort', otherCase: emptyCaseProgress(), talents: [], proofs: [], testimonies: [], epilogues: [], sectId, xp: 0, coins: 0, equipment: { weapon: sect.starter, armor: null, charm: null },
    inventory: [sect.starter], clues: [], encounters: [], sectStories: [], decisions: [], flags: [], endingId: null, endings: [],
    trip: null, lastReport: null, unread: false,
  };
}

// Scouting, loot and opponent intentions have independent deterministic streams.
// Only the seed and player's inputs need to cross the network or survive a reload.
function draw(rows, random) { return rows[random(rows.length)]; }

function pickEncounter(state, route, seed, allowFavors = true) {
  const eligible = getCase(state).encounters.filter(e => e.chapterId === route.chapterId && (!e.requiresFlag || (allowFavors && state.flags.includes(e.requiresFlag))));
  const fresh = eligible.filter(e => !state.encounters.includes(e.id));
  const followups = fresh.filter(e => e.requiresFlag);
  const repeat = eligible.filter(e => e.id !== state.lastReport?.encounterId);
  return draw([followups, fresh, repeat, eligible].find(pool => pool.length), randomSource(seed));
}

function startingScene(state, trip) {
  const route = routes.get(trip.routeId);
  const event = events.get(trip.encounterId);
  const modern = trip.rules === 3;
  const book = getCase(state);
  const clues = modern ? book.clues : CLUES;
  const openClue = clues[state.clues.length];
  const epilogue = modern && EPILOGUES.find(e => e.id === trip.leadId);
  const review = modern && PROOFS.find(p => p.id === trip.leadId);
  const witness = modern && trip.leadId && availableLeads(state).find(lead => lead.kind === 'witness' && lead.id === trip.leadId);
  const clue = trip.leadId ? null : openClue?.routeId === route.id ? openClue :
    !openClue && route.id === book.routes.at(-1).id ? clues.at(-1) : null;
  const proof = modern && (review || PROOFS.find(p => p.clueId === clue?.id && !state.proofs.includes(p.id)));
  return {
    route, event, clue, epilogue, review, witness, modern, proof, asked: [], feedback: '', proved: false,
    phase: review ? 'proof' : 'event', step: 0, lines: [], captions: [], combat: null, won: true,
    eventChoice: null, clueChoice: null, objective: null,
  };
}

const intentMoves = [
  { id: 'quick', name: '试探快招', hint: '可抢先出手，也可架招反击。' },
  { id: 'brace', name: '架势紧守', hint: '普通出招伤害较低，可蓄劲或用绝招破防。' },
  { id: 'heavy', name: '蓄力重击', hint: '架招可卸力，同时积攒劲力。' },
];

function stance(battle) {
  return intentMoves[(battle.opening + battle.round - 1) % intentMoves.length];
}

function beginCombat(state, scene, trip) {
  const hero = statsFor(state, trip.equipment);
  const chapter = getCase(state).chapters.findIndex(row => row.id === scene.route.chapterId);
  const tutorial = scene.route.id === 'first-crossing';
  const edge = scene.eventChoice.edge || 0;
  const enemyMaxHp = (tutorial ? 24 : 34 + 10 * chapter + 7 * scene.route.risk) - Math.min(5, edge);
  scene.combat = {
    hero, hp: hero.hp, maxHp: hero.hp, enemyHp: enemyMaxHp, enemyMaxHp,
    enemyAttack: tutorial ? 5 : 9 + chapter * 3 + scene.route.risk * 2,
    enemyGuard: tutorial ? 2 : 3 + chapter * 2 + scene.route.risk,
    opening: randomSource(trip.seed ^ 0x74dd1075)(intentMoves.length),
    focus: clamp(1 + edge, 0, 3), round: 1,
  };
  if (scene.modern && OBJECTIVE_CONTENT[scene.route.id]) {
    scene.objective = { status: 'pending' };
  }
  scene.phase = 'combat';
}

const costOf = option => option.cost || 0;
function storyOptions(state, row, budget) {
  return row.choices.filter(c => (!c.requiresSect || c.requiresSect === state.sectId) && (!c.requiresFlag || state.flags.includes(c.requiresFlag))).map(c => ({
    id: c.id, label: c.label, hint: c.hint || c.description || '',
    disabled: costOf(c) > budget,
  }));
}

export function basicMoveNames(sectId) {
  const opening = skills.get(sects.get(sectId).techniqueIds[0]).name;
  return sectId === 'fist' ? { strike: '短拳探路', guard: opening } : { strike: opening, guard: '架招听劲' };
}

function combatOptions(state, scene) {
  const { strike, guard } = basicMoveNames(state.sectId);
  const finisher = skills.get(sects.get(state.sectId).techniqueIds[1]).name;
  return [
    { id: 'strike', label: strike, hint: '进攻，劲力 +1' },
    { id: 'guard', label: guard, hint: (state.sectId === 'fist' ? '卸力反击' : '减伤') + '，劲力 +2' },
    { id: 'skill', label: finisher, hint: scene.combat.focus < 2 ? '还差 ' + (2 - scene.combat.focus) + ' 格劲力' : '破防，劲力 −2', disabled: scene.combat.focus < 2 },
    { id: 'retreat', label: '脱身撤回', hint: '保住装备与见闻' },
  ];
}

function options(state, scene) {
  switch (scene.phase) {
    case 'event': return storyOptions(state, scene.epilogue ? scene.epilogue.scenes[scene.step] : scene.event, state.coins);
    case 'proof': {
      const answers = scene.proof.answers;
      const offset = state.trip.seed % answers.length;
      const options = [...answers.slice(offset), ...answers.slice(0, offset)].map(a => ({
        id: a.id, label: a.label, hint: scene.asked.includes('proof-help') && a.correct ? scene.proof.hint : '',
        disabled: scene.asked.includes(a.id),
      }));
      options.push({ id: 'proof-help', label: '请同伴带我推一遍', hint: '一起对照证物，再做判断。', disabled: scene.asked.includes('proof-help') });
      return options;
    }
    case 'combat': return combatOptions(state, scene);
    case 'clue': return storyOptions(state, scene.clue, state.coins - costOf(scene.eventChoice));
    case 'return': return [{ id: 'return', label: '回客栈结算', hint: '收好见闻与沿途所得。' }];
    default: return [];
  }
}

function afterEncounter(scene) { scene.phase = scene.won && scene.proof ? 'proof' : scene.won && scene.clue ? 'clue' : 'return'; }

function resolveObjective(trip, scene, move, protect = false) {
  if (scene.objective?.status !== 'pending') return;
  const goal = OBJECTIVE_CONTENT[scene.route.id];
  const gear = goal.gearId && Object.values(trip.equipment).includes(goal.gearId);
  const saved = gear || protect || goal.successfulMoves.includes(move);
  scene.objective.status = saved ? 'saved' : 'lost';
  recordLine(scene, 'story', goal.name, gear && goal.gearText ? goal.gearText : objectiveView(scene).hint);
}

function playRound(state, scene, move) {
  const b = scene.combat, enemy = scene.route.enemy, sect = sects.get(state.sectId);
  if (move === 'retreat') {
    resolveObjective(state.trip, scene, move);
    scene.won = false;
    recordLine(scene, 'combat', '脱身撤回', '你收住兵器退回岔路，记清了对方守势，随身装备完好。');
    scene.phase = 'done';
    return;
  }
  const intent = stance(b).id, guarding = move === 'guard', skill = move === 'skill';
  const moveName = combatOptions(state, scene).find(option => option.id === move).label;
  const incoming = Math.max(1, b.enemyAttack + (intent === 'heavy' ? 6 : intent === 'brace' ? -4 : 0) - Math.floor(b.hero.guard / 2));
  let harm, received;
  if (guarding) {
    harm = Math.max(2, Math.floor(b.hero.guard * (sect.id === 'fist' ? 1.15 : .45)) + (intent === 'heavy' ? 4 : 0));
    received = Math.max(0, Math.floor(incoming / (sect.id === 'fist' ? 5 : 3)));
  } else {
    const defense = b.enemyGuard + (intent === 'brace' ? 5 : 0);
    const armor = sect.id === 'blade' || skill ? Math.floor(defense / 2) : defense;
    const bonus = sect.id === 'sword' ? Math.floor(b.hero.speed / (skill ? 2 : 4)) : sect.id === 'fist' && skill ? Math.ceil(b.hero.guard / 2) : 0;
    harm = Math.max(3, b.hero.attack + bonus + (skill ? 6 + Math.floor(b.hero.attack / 2) : 0) - armor);
    received = incoming;
  }
  const objectiveDue = scene.objective?.status === 'pending' && b.round >= (OBJECTIVE_CONTENT[scene.route.id].turn || 1);
  const effects = scene.modern ? talentEffects({ ids: state.trip.talents, move, intent, previousMove: b.previousMove, previousIntent: b.previousIntent,
    previousCorrect: b.previousCorrect || false, hero: b.hero, threat: objectiveDue }) : null;
  if (effects) {
    harm += effects.harm;
    received = Math.max(0, received - effects.reduce);
  }
  // Ending the fight before a telegraphed threat also protects the objective.
  if (objectiveDue || harm >= b.enemyHp) resolveObjective(state.trip, scene, move, effects?.protect || !objectiveDue);
  b.focus = clamp(b.focus + (guarding ? 2 : skill ? -2 : 1) + (effects?.focus || 0), 0, 3);
  b.previousMove = move;
  b.previousIntent = intent;
  b.previousCorrect = readIntentCorrectly(move, intent);
  b.enemyHp = Math.max(0, b.enemyHp - harm);
  const taken = b.enemyHp > 0 ? received : 0;
  b.hp = Math.max(0, b.hp - taken);
  b.lastExchange = { moveName, harm, taken };
  if (effects?.names.length) b.lastExchange.talents = effects.names;
  recordLine(scene, 'combat', '第 ' + b.round + ' 回合 · ' + moveName, `第 ${b.round} 回合，你使「${moveName}」，削去 ${harm} 气血。${taken ? enemy + '回敬一招，你损失 ' + taken + ' 气血。' : '你稳住脚步，未伤气血。'}`);
  if (effects?.names.length) recordLine(scene, 'combat', '武学 · ' + effects.names.join('、'), '这一招使出了' + effects.names.join('、') + '。');
  if (!b.enemyHp) {
    recordLine(scene, 'combat', '交手得胜', `${enemy}收势，让出了去路。`);
    afterEncounter(scene);
  } else if (!b.hp || b.round >= MAX_ROUNDS) {
    scene.won = false;
    recordLine(scene, 'combat', '交手失利', scene.modern ? battleDiagnosis(scene) : '你招架渐沉，带着沿途见闻折返。下次可看准重击架招，再趁对方收手时使绝招。');
    afterEncounter(scene);
  } else b.round++;
}

function applyChoice(state, scene, trip, id) {
  const option = options(state, scene).find(row => row.id === id);
  if (!option || option.disabled) fail('BAD_CHOICE', '当前情境不能做这个选择。');
  scene.step++;
  if (scene.phase === 'proof') {
    const proof = scene.proof;
    if (id === 'proof-help') {
      scene.asked.push(id);
      scene.feedback = proof.hint;
      recordLine(scene, 'clue', '同伴提示', proof.hint);
      return;
    }
    const answer = proof.answers.find(a => a.id === id);
    scene.asked.push(id);
    scene.feedback = answer.feedback;
    recordLine(scene, 'clue', answer.correct ? proof.name : '核对证词', answer.correct ? proof.conclusion : answer.feedback);
    if (answer.correct) { scene.proved = true; scene.phase = scene.review ? 'return' : 'clue'; }
  } else if (scene.phase === 'event' && scene.epilogue) {
    const row = scene.epilogue.scenes[scene.step - 1];
    const answer = row.choices.find(c => c.id === id);
    recordLine(scene, 'story', row.name + ' · ' + answer.label, answer.outcome);
    scene.eventChoice = answer;
    if (scene.step === scene.epilogue.scenes.length) scene.phase = 'done';
  } else if (scene.phase === 'event') {
    const answer = scene.event.choices.find(row => row.id === id);
    scene.eventChoice = answer;
    recordLine(scene, 'choice', answer.label, answer.outcome);
    const caseClues = getCase(state).clues;
    const climax = scene.clue && (caseClues.findIndex(c => c.id === scene.clue.id) + 1) % (state.activeCase === 'theatre' ? 2 : 3) === 0;
    if (scene.witness) recordLine(scene, 'story', scene.witness.name, `你依约赶到，${scene.route.enemy}已挡在证人身前。护住目标，再与证人细谈。`);
    if (answer.approach === 'duel' || climax || scene.witness) beginCombat(state, scene, trip);
    else afterEncounter(scene);
  } else if (scene.phase === 'combat') playRound(state, scene, id);
  else if (scene.phase === 'clue') {
    scene.clueChoice = scene.clue.choices.find(row => row.id === id);
    recordLine(scene, 'clue', scene.clue.name + ' · ' + scene.clueChoice.label, scene.clueChoice.outcome);
    scene.phase = 'done';
  } else scene.phase = 'done';
}

function replay(state, trip) {
  const scene = startingScene(state, trip);
  for (const id of trip.actions) applyChoice(state, scene, trip, id);
  return scene;
}

export function journeyHistory(input) {
  const state = upgradeSave(input);
  if (!state) return [];
  const groups = [];
  if (state.trip) {
    const scene = replay(state, state.trip);
    groups.push(historyGroup({ tripId: state.trip.id, route: scene.route, encounter: scene.event,
      time: state.trip.startedAt, lines: scene.lines, captions: scene.captions, fought: Boolean(scene.combat) }));
  }
  for (const report of [state.lastReport, ...(state.priorReports || [])]) {
    if (!report || report.tripId === state.trip?.id) continue;
    groups.push(historyGroup({ tripId: report.tripId, route: routes.get(report.routeId), encounter: events.get(report.encounterId),
      clue: ALL_CLUES.find(c => c.id === report.clueId), gear: items.get(report.itemId),
      time: report.endedAt, lines: report.lines, captions: report.captions,
      fought: report.captions?.some(([kind]) => kind === 'combat'), report }));
  }
  return groups;
}

// Recreate the last exchange for display. The caller retains the pre-action save
// until the move commits. Reloading or reading a report never triggers settlement.
export function battleResultAfterChoice(state, action) {
  const trip = state?.trip;
  if (![2, 3].includes(state?.version) || !trip || action?.type !== 'choose' || action.tripId !== trip.id ||
      action.step !== trip.actions.length) return null;
  const scene = replay(state, trip);
  if (scene.phase !== 'combat') return null;
  const move = combatOptions(state, scene).find(c => c.id === action.choiceId && !c.disabled);
  if (!move) return null;
  playRound(state, scene, action.choiceId);
  if (scene.phase === 'combat') return null;
  const { round, hp, maxHp, enemyHp, enemyMaxHp, focus } = scene.combat;
  const withdrew = action.choiceId === 'retreat';
  return {
    tripId: trip.id, enemyName: scene.route.enemy, moveLabel: move.label, outcome: withdrew ? 'retreat' : scene.won ? 'victory' : 'defeat',
    ...(scene.objective ? { objective: objectiveView(scene) } : {}),
    ...(scene.modern && !withdrew && !scene.won ? { diagnosis: battleDiagnosis(scene) } : {}),
    rounds: withdrew ? round - 1 : round, hp, maxHp, enemyHp, enemyMaxHp, focus,
  };
}

function battleDiagnosis(scene) {
  const b = scene.combat;
  const last = b.lastExchange;
  const intent = intentMoves.find(i => i.id === b.previousIntent);
  return '末回合对手使出「' + intent.name + '」，你的「' + last.moveName + '」削去 ' + last.harm + ' 气血，自身失去 ' + last.taken + ' 气血。' +
    (b.hp ? '十回合已满，下一趟可在对手紧守时用绝招破架。' : intent.hint);
}

function choicesForView(state, scene) {
  const choices = options(state, scene);
  if (scene.phase !== 'combat') return choices;
  return choices.map(choice => {
    if (choice.disabled || choice.id === 'retreat') return choice;
    // Each candidate plays one real round against the same starting position.
    const trial = { ...scene, combat: { ...scene.combat }, objective: scene.objective && { ...scene.objective }, lines: [], captions: [] };
    playRound(state, trial, choice.id);
    const forecast = {
      harm: scene.combat.enemyHp - trial.combat.enemyHp, taken: scene.combat.hp - trial.combat.hp,
      focus: trial.combat.focus, talents: trial.combat.lastExchange.talents || [],
    };
    if (scene.objective) {
      const result = objectiveView(trial).status;
      if (result !== scene.objective.status) forecast.objective = result;
    }
    if (trial.phase !== 'combat') forecast.finish = trial.won ? 'victory' : 'defeat';
    return { ...choice, forecast };
  });
}

export function journeyView(input) {
  const state = upgradeSave(input);
  if (!state?.trip) return null;
  const scene = replay(state, state.trip), b = scene.combat;
  let title, text;
  if (scene.phase === 'event') {
    const row = scene.epilogue ? scene.epilogue.scenes[scene.step] : scene.event;
    title = row.name; text = row.text || row.description;
  }
  else if (scene.phase === 'proof') { title = scene.proof.name; text = scene.proof.question; }
  else if (scene.phase === 'clue') { title = scene.clue.name; text = scene.clue.scene || scene.clue.hint; }
  else if (scene.phase === 'combat') { title = `交手 · ${scene.route.enemy}`; text = stance(b).hint; }
  else { title = scene.won ? '一趟见闻，收入行囊' : '收势折返'; text = scene.lines.at(-1); }
  return {
    phase: scene.phase, step: scene.step, title, text, routeId: scene.route.id, encounterId: scene.event.id,
    afterCombat: Boolean(b && scene.phase !== 'combat'),
    proof: scene.phase === 'proof' ? proofView(scene) : null,
    inference: scene.proved ? scene.proof.conclusion : null,
    heroVitals: b ? { hp: b.hp, maxHp: b.maxHp } : null,
    clueId: scene.clue?.id || null, choices: choicesForView(state, scene), recent: scene.lines.slice(-3),
    combat: scene.phase === 'combat' ? {
      ...(scene.objective ? { objective: objectiveView(scene) } : {}), enemyName: scene.route.enemy, intent: stance(b).name, intentId: stance(b).id, round: b.round, hp: b.hp, maxHp: b.maxHp,
      enemyHp: b.enemyHp, enemyMaxHp: b.enemyMaxHp, focus: b.focus, maxFocus: 3, lastExchange: b.lastExchange || null,
    } : null,
  };
}

function settleSideStory(state, scene, context) {
  const trip = state.trip, ending = scene.epilogue;
  const subject = ending || scene.proof;
  const xp = ending ? 10 : 0, coins = ending ? 6 : 0;
  const report = {
    tripId: trip.id, routeId: trip.routeId, endedAt: isTime(context.now) ? context.now : trip.startedAt, won: true,
    headline: subject.name, summary: scene.lines.at(-1), lines: scene.lines, captions: scene.captions,
    opening: [scene.event.name, scene.event.description], clueId: null, encounterId: scene.event.id, sectStoryId: null,
    itemId: null, duplicate: false, coins, xp, spent: 0,
    next: nextClue(state)?.hint || '回客栈看看还有哪些约定，或选另一本案卷。',
  };
  return { ...state, trip: null, unread: true, lastReport: report, priorReports: rememberReports(state, trip.id),
    xp: clamp(state.xp + xp, 0, MAX_XP), coins: clamp(state.coins + coins, 0, MAX_COINS),
    epilogues: ending ? unique([...state.epilogues, ending.id]) : state.epilogues,
    proofs: scene.proved ? unique([...state.proofs, scene.proof.id]) : state.proofs };
}

function settle(state, scene, context) {
  if (scene.epilogue || scene.review) return settleSideStory(state, scene, context);
  const book = getCase(state);
  const { event, eventChoice, clueChoice, route, won } = scene;
  const clue = clueChoice ? scene.clue : null;
  const trip = state.trip, tier = book.chapters.findIndex(ch => ch.id === route.chapterId) + 1;
  const random = randomSource(trip.seed ^ 0x531aca95);
  const loot = ITEMS.filter(item => item.tier === tier && (!item.sectId || item.sectId === state.sectId));
  const fresh = loot.filter(item => !state.inventory.includes(item.id));
  let item = won ? draw(fresh.length && random(4) !== 0 ? fresh : loot, random) : null;
  if (clue?.id === 'charred-seal') item = items.get('boat-vest');
  if (clue?.id === 'last-testimony' && !state.clues.includes(clue.id)) item = items.get('master-seal');
  const duplicate = Boolean(item && state.inventory.includes(item.id));
  const coins = event.coins + (eventChoice.coins || 0) + (clueChoice?.coins || 0) + (won ? 2 + route.risk * 3 : 0) + (duplicate ? 5 * item.tier : 0);
  const scoutingXp = scene.combat ? 0 : 2 * (eventChoice.edge || 0);
  const xp = (won ? 10 + tier * 3 + route.risk * 5 : 5) + (eventChoice.xp || 0) + (clueChoice?.xp || 0) + scoutingXp;
  const spent = costOf(eventChoice) + (clueChoice ? costOf(clueChoice) : 0);
  const clues = clue ? unique([...state.clues, clue.id]) : state.clues;
  const following = book.clues[clues.length];
  const story = clue?.id === 'tea-token' ? SECT_STORIES.find(part => part.sectId === state.sectId) : null;
  const endingId = clueChoice?.endingId || state.endingId;
  const earnedEnding = book.endings.find(row => row.id === clueChoice?.endingId);
  const testimony = scene.objective?.status === 'saved' && (!scene.witness || won);
  const objective = objectiveView(scene);
  const witnessHeadline = scene.witness && (testimony ? '补得旁证' : '补访未果') + ' · ' + scene.witness.name;
  if (scene.witness && (testimony || !won)) recordLine(scene, 'story', witnessHeadline, objective.hint);
  if (scoutingXp) recordLine(scene, 'reward', '沿途见识', `你凭先机避开了一场交锋，多记下 ${scoutingXp} 点阅历。`);
  if (story) recordLine(scene, 'story', story.name, story.description);
  if (earnedEnding) recordLine(scene, 'story', earnedEnding.name, earnedEnding.description);
  if (item) recordLine(scene, 'reward', item.name, duplicate ? `已有「${item.name}」，折作 ${item.tier * 5} 铜钱。` : `「${item.name}」已放进行囊。`);
  const moves = [{ sourceId: event.id, choiceId: eventChoice.id }];
  if (clue) moves.push({ sourceId: clue.id, choiceId: clueChoice.id });
  const lastReport = {
    tripId: trip.id, routeId: route.id, endedAt: isTime(context.now) ? context.now : trip.startedAt, won,
    headline: witnessHeadline || earnedEnding?.name || clue?.name || (won ? event.name : '收势折返'),
    summary: scene.witness ? objective.hint : earnedEnding?.description || clueChoice?.outcome || (won ? eventChoice.outcome : scene.lines.at(-1)),
    lines: scene.lines, captions: scene.captions, opening: [event.name, event.description],
    clueId: clue?.id || null, encounterId: event.id, sectStoryId: story?.id || null,
    itemId: item?.id || null, duplicate, coins, spent, xp,
    ...(objective ? { objective } : {}),
    next: scene.witness && !testimony ? `客栈仍留着「${scene.witness.name}」的来信，可再赴约。` : following ? `去${routes.get(following.routeId).name}，${following.hint}` :
      book.id === 'escort' ? '失镖案已结。重访各地能续办旧事，也可回中庭重新议定结案。' : '戏楼散场，回客栈赴约，或回行会重议处置。',
  };
  return {
    ...state, clues, trip: null, lastReport,
    proofs: clue && (scene.proved || !scene.modern) ? unique([...state.proofs, ...PROOFS.filter(p => p.clueId === clue.id).map(p => p.id)]) : state.proofs,
    testimonies: testimony ? unique([...state.testimonies, route.id]) : state.testimonies, priorReports: rememberReports(state, trip.id), unread: true,
    xp: clamp(state.xp + xp, 0, MAX_XP), coins: clamp(state.coins + coins - spent, 0, MAX_COINS),
    inventory: item && !duplicate ? [...state.inventory, item.id] : state.inventory, encounters: unique([...state.encounters, event.id]),
    sectStories: story ? unique([...state.sectStories, story.id]) : state.sectStories,
    decisions: [...state.decisions.filter(d => !moves.some(move => move.sourceId === d.sourceId)), ...moves],
    flags: unique([...state.flags, eventChoice.flag, clueChoice?.flag].filter(Boolean)),
    endingId, endings: earnedEnding ? unique([...state.endings, endingId]) : state.endings,
  };
}

export function act(input, action, context = {}) {
  const state = upgradeSave(input);
  if (action?.type === 'drawFate' || state?.version === 4) return actRoad(state, action, context);
  if (action?.type === 'create') {
    if (state) fail('ALREADY_CREATED', '这个存档已有侠客。');
    return createHero(action.sectId);
  }
  if (!state) fail('NO_HERO', '请先选择门派。');
  switch (action?.type) {
    case 'switchCase': {
      if (state.trip) fail('BUSY', '先结束当前行程，回客栈再换案。');
      if (!CASES.some(c => c.id === action.caseId)) fail('BAD_CASE', '没有这本案卷。');
      if (state.activeCase === action.caseId) return state;
      if (!canSwitchCase(state)) fail('LOCKED_CASE', '初访芦渡归来后，客栈才有戏楼的来信。');
      return { ...state, ...state.otherCase, otherCase: caseProgress(state), activeCase: action.caseId, unread: false };
    }
    case 'train': {
      if (state.trip) fail('BUSY', '先结束这场冒险，回客栈再练功。');
      if (!validTalentAllocation(state, action.talents)) fail('BAD_TALENTS', '可用点数不足，或尚未练成前一层。');
      if (action.talents.length === state.talents.length && action.talents.every(id => state.talents.includes(id))) return state;
      return { ...state, talents: [...action.talents] };
    }
    case 'dispatch': {
      if (state.trip) fail('BUSY', '先处理眼前的遭遇，再选择新路线。');
      const { now, tripId: id, seed } = context;
      if (!isTripId(id) || !inRange(seed, 0, 0xffffffff) || !isTime(now)) fail('BAD_TRIP', '行程凭据无效。');
      // Pin the selected episode so expanding the random pool won't change an ongoing scene.
      const lead = action.leadId && availableLeads(state).find(l => l.id === action.leadId && l.routeId === action.routeId);
      if (action.leadId && !lead) fail('LOCKED_LEAD', '眼下没有这件约定。');
      if (!lead && !availableRoutes(state).some(row => row.id === action.routeId)) fail('LOCKED_ROUTE', '这条路尚未开放。');
      const witness = lead?.kind === 'witness';
      const encounterId = lead && !witness ? lead.id : pickEncounter(state, routes.get(action.routeId), seed, !witness).id;
      return { ...state, unread: false, trip: { id, routeId: action.routeId, encounterId, startedAt: now, seed, equipment: { ...state.equipment },
        rules: 3, caseId: state.activeCase, talents: [...state.talents], leadId: lead?.id || null, actions: [] } };
    }
    case 'choose': {
      const trip = state.trip;
      if (!trip && state.lastReport?.tripId === action.tripId) return state;
      if (!trip || trip.id !== action.tripId || trip.actions.length !== action.step) fail('STALE_STEP', '这一步已变动，请查看当前情境。');
      const scene = replay(state, trip);
      applyChoice(state, scene, trip, action.choiceId);
      if (scene.phase === 'done') return settle(state, scene, context);
      return { ...state, trip: { ...trip, actions: [...trip.actions, action.choiceId] } };
    }
    case 'equip': {
      if (state.trip) fail('BUSY', '先结束这场冒险，回客栈再换装备。');
      const item = items.get(action.itemId);
      if (!item || !state.inventory.includes(item.id) || (item.sectId && state.sectId !== item.sectId)) fail('BAD_ITEM', '行囊中没有可佩戴的这件装备。');
      if (state.equipment[item.slot] === item.id) return state;
      return { ...state, equipment: { ...state.equipment, [item.slot]: item.id } };
    }
    case 'readReport':
      if (!state.unread || action.tripId !== state.lastReport?.tripId) return state;
      return { ...state, unread: false };
    default: fail('UNKNOWN_ACTION', '请刷新页面，以当前江湖玩法继续。');
  }
}

function validEquipment(gear, state) {
  return exactKeys(gear, slots) && slots.every(slot => {
    const id = gear[slot];
    if (id === null) return slot !== 'weapon';
    const item = items.get(id);
    return item?.slot === slot && state.inventory.includes(id) && (!item.sectId || item.sectId === state.sectId);
  });
}

function validReport(report) {
  const keys = ['tripId', 'routeId', 'endedAt', 'won', 'headline', 'summary', 'lines', 'clueId', 'encounterId', 'sectStoryId', 'itemId', 'duplicate', 'coins', 'xp', 'next'];
  if (isRecord(report) && Object.hasOwn(report, 'objective')) {
    keys.push('objective');
    const obj = report.objective;
    const data = OBJECTIVE_CONTENT[report.routeId];
    if (!data || !exactKeys(obj, ['label', 'hint', 'status', 'move']) || obj.label !== data.name ||
        !['pending','saved','lost'].includes(obj.status) || !prose(obj.hint) || !data.successfulMoves.includes(obj.move)) return false;
  }
  if (isRecord(report) && Object.hasOwn(report, 'spent')) keys.push('spent');
  if (isRecord(report) && Object.hasOwn(report, 'captions')) keys.push('captions', 'opening');
  return exactKeys(report, keys) && isTripId(report.tripId) && routes.has(report.routeId) && isTime(report.endedAt)
    && typeof report.won === 'boolean' && typeof report.duplicate === 'boolean'
    && [report.headline, report.summary, report.next].every(prose)
    && Array.isArray(report.lines) && report.lines.length > 0 && report.lines.length <= 48 && report.lines.every(prose)
    && validCaptions(report)
    && (!report.captions || (Array.isArray(report.opening) && report.opening.length === 2 && report.opening.every(prose)))
    && nullableId(report.clueId, ALL_CLUES) && nullableId(report.itemId, ITEMS) && nullableId(report.sectStoryId, SECT_STORIES)
    && events.has(report.encounterId)
    && inRange(report.coins, 0, 100) && inRange(report.xp, 0, 100) && inRange(report.spent ?? 0, 0, 100);
}

function validRecords(state, caseClues) {
  if (!Array.isArray(state.decisions) || state.decisions.length > sources.size) return false;
  const known = new Set([...caseClues, ...state.encounters]);
  for (const d of state.decisions) {
    if (!exactKeys(d, ['sourceId', 'choiceId']) || !known.has(d.sourceId)) return false;
    const choice = sources.get(d.sourceId)?.choices.find(c => c.id === d.choiceId);
    if (!choice || (choice.requiresSect && choice.requiresSect !== state.sectId) ||
        (choice.requiresFlag && (!Array.isArray(state.flags) || !state.flags.includes(choice.requiresFlag)))) return false;
  }
  if (unique(state.decisions.map(d => d.sourceId)).length !== state.decisions.length) return false;
  const possibleFlags = new Set([...known].flatMap(id => sources.get(id).choices.filter(c => !c.requiresSect || c.requiresSect === state.sectId).map(c => c.flag)).filter(Boolean));
  return Array.isArray(state.flags) && state.flags.length <= possibleFlags.size && unique(state.flags).length === state.flags.length && state.flags.every(f => possibleFlags.has(f));
}

function validCaseProgress(progress, book, legacy) {
  if (!uniqueIds(progress.clues, book.clues) || !progress.clues.every((id,i) => book.clues[i].id === id)) return false;
  if (legacy) return true;
  if (!uniqueIds(progress.endings, book.endings)) return false;
  return progress.endingId === null ? !progress.endings.length : progress.clues.length === book.clues.length && progress.endings.includes(progress.endingId);
}

export function validSave(state) {
  if (state?.version === 4) {
    return exactKeys(state, ['version', 'legacy', 'road']) &&
      (state.legacy === null || (state.legacy?.version === 3 && validSave(state.legacy))) && canReplayRoad(state);
  }
  const legacy = state?.version === 1, modern = state?.version === 3;
  const keys = ['version', 'sectId', 'xp', 'coins', 'equipment', 'inventory', 'clues', 'encounters', 'sectStories', 'trip', 'lastReport', 'unread'];
  if (!legacy) keys.push('decisions', 'flags', 'endingId', 'endings');
  if (!legacy && Object.hasOwn(state || {}, 'priorReports')) keys.push('priorReports');
  if (modern) keys.push('activeCase', 'otherCase', 'talents', 'proofs', 'testimonies', 'epilogues');
  if (!exactKeys(state, keys) || (!legacy && !modern && state.version !== 2) || !sects.has(state.sectId) || typeof state.unread !== 'boolean') return false;
  if (!inRange(state.xp, 0, MAX_XP) || !inRange(state.coins, 0, MAX_COINS) || !uniqueIds(state.inventory, ITEMS) || !state.inventory.includes(sects.get(state.sectId).starter)) return false;
  const book = getCase(state);
  if (!validEquipment(state.equipment, state) || !validCaseProgress(state, book, legacy)) return false;
  if (!uniqueIds(state.encounters, modern ? ALL_ENCOUNTERS : ENCOUNTERS) || !uniqueIds(state.sectStories, SECT_STORIES) ||
      !state.sectStories.every(id => SECT_STORIES.find(s => s.id === id).sectId === state.sectId)) return false;
  const allClues = [...state.clues];
  if (modern) {
    const otherBook = CASES.find(c => c.id !== book.id);
    if (book.id !== state.activeCase || !exactKeys(state.otherCase, ['clues', 'endings', 'endingId']) || !validCaseProgress(state.otherCase, otherBook, false)) return false;
    const escort = book.id === 'escort' ? state : state.otherCase;
    if (!escort.clues.length && (book.id === 'theatre' || state.otherCase.clues.length)) return false;
    allClues.push(...state.otherCase.clues);
    const endings = [...state.endings, ...state.otherCase.endings];
    if (!uniqueIds(state.proofs, PROOFS.filter(p => allClues.includes(p.clueId))) ||
        !uniqueIds(state.epilogues, EPILOGUES.filter(e => endings.includes(e.endingId))) ||
        !uniqueIds(state.testimonies, ALL_ROUTES.filter(r => OBJECTIVE_CONTENT[r.id])) ||
        !validTalentAllocation(state, state.talents)) return false;
  }
  if (state.lastReport !== null && !validReport(state.lastReport)) return false;
  if (!legacy && !validPriorReports(state, validReport)) return false;
  if (state.unread && !state.lastReport) return false;
  if (!legacy && !validRecords(state, allClues)) return false;
  const trip = state.trip;
  if (trip === null) return true;
  const newTrip = modern && trip?.rules === 3;
  if (!exactKeys(trip, ['id', 'routeId', 'startedAt', 'seed', 'equipment', ...(legacy ? ['endsAt'] : ['encounterId', 'actions']), ...(newTrip ? ['rules','caseId','talents','leadId'] : [])])
      || !isTripId(trip.id) || !inRange(trip.seed, 0, 0xffffffff) || !isTime(trip.startedAt)) return false;
  if ((!newTrip || !trip.leadId) && !availableRoutes(state).some(r => r.id === trip.routeId)) return false;
  if (!validEquipment(trip.equipment, state) || !slots.every(slot => trip.equipment[slot] === state.equipment[slot])) return false;
  if (legacy) return isTime(trip.endsAt) && trip.endsAt - trip.startedAt === legacyDuration(state);
  let tripLead;
  if (newTrip) {
    if (trip.caseId !== state.activeCase || !validTalentAllocation(state, trip.talents) ||
        trip.talents.length !== state.talents.length || !trip.talents.every(id => state.talents.includes(id))) return false;
    if (trip.leadId !== null) {
      tripLead = availableLeads(state).find(l => l.id === trip.leadId && l.routeId === trip.routeId);
      if (!tripLead || (tripLead.kind !== 'witness' && trip.encounterId !== tripLead.id)) return false;
    }
  } else if (getCase(state).id !== 'escort') return false;
  const event = events.get(trip.encounterId);
  if (!event || event.chapterId !== routes.get(trip.routeId).chapterId || (event.requiresFlag && !state.flags.includes(event.requiresFlag)) ||
      (tripLead?.kind === 'witness' && event.requiresFlag) ||
      ((!tripLead || tripLead.kind === 'witness') && !book.encounters.includes(event))) return false;
  if (!Array.isArray(trip.actions) || trip.actions.length > MAX_ROUNDS + (newTrip ? 8 : 2) || !trip.actions.every(isTripId) || state.unread) return false;
  // Replay proves each paid action and subsequent choice was available at the acknowledged step.
  try { return replay(state, trip).phase !== 'done'; } catch { return false; }
}
