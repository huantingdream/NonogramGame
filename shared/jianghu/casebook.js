import { CHAPTERS, CLUES, ENCOUNTERS, ENDINGS, ROUTES } from './story.js';
import { THEATRE_CHAPTERS, THEATRE_ROUTES, THEATRE_CLUES, THEATRE_ENDINGS, THEATRE_ENCOUNTERS,
  CLUE_OBSERVATIONS, PROOFS, EPILOGUES, OBJECTIVE_CONTENT } from './case-content.js';

const observedClues = CLUES.map(clue => {
  const entry = CLUE_OBSERVATIONS[clue.id];
  if (!entry) return clue;
  return { ...clue, description: entry.description, scene: entry.scene || clue.scene,
    choices: clue.choices.map(choice => ({ ...choice, outcome: entry.outcomes?.[choice.id] || choice.outcome })) };
});

export const CASES = [
  { id: 'escort', name: '失镖疑云', chapters: CHAPTERS, routes: ROUTES, clues: observedClues, endings: ENDINGS, encounters: ENCOUNTERS },
  { id: 'theatre', name: '戏楼双影', chapters: THEATRE_CHAPTERS, routes: THEATRE_ROUTES, clues: THEATRE_CLUES, endings: THEATRE_ENDINGS, encounters: THEATRE_ENCOUNTERS },
];
export const ALL_ROUTES = CASES.flatMap(c => c.routes);
export const ALL_CLUES = CASES.flatMap(c => c.clues);
export const ALL_ENCOUNTERS = CASES.flatMap(c => c.encounters);
export const ALL_ENDINGS = CASES.flatMap(c => c.endings);

export function getCase(input) {
  const id = typeof input === 'string' ? input : input?.activeCase;
  return CASES.find(c => c.id === id) || CASES[0];
}

export function emptyCaseProgress() { return { clues: [], endings: [], endingId: null }; }
export function caseProgress(save) { return { clues: save.clues, endingId: save.endingId, endings: save.endings }; }
export function canSwitchCase(save) {
  return Boolean(save && (save.activeCase === 'theatre' || save.clues.includes('charred-seal')));
}

const witnessLetters = {
  'reed-channel': {
    name: '再访水汊船工',
    description: '船工托人捎话：“上回那辆车，我还记得少了哪一根辐。你来替我看住渡船，我就按个手印。”',
    missed: '船工沿岸追船去了。你捡起他留下的印泥盒，盒盖还没来得及揭开。',
  },
  'theatre-drum-loft': {
    name: '再听阿陶一槌',
    description: '阿陶把一页空鼓谱夹在门缝里：“多出来的那声，算我的。我肯署名，你得先替我看住鼓架。”',
    missed: '鼓架撞在地板上，阿陶被领班匆匆叫去救场。桌上留着那页鼓谱，署名处还是空的。',
  },
  'theatre-guild-door': {
    name: '再会行会小工',
    description: '七张欠薪原联裹在一块旧布里。递信的小工指着末张纸角：“护住这张，我就告诉你是谁画的。”',
    missed: '纸角被扯了下来。小工蹲在门边一片片找，半晌抬头：“等我拼好，你再来认一遍吧。”',
  },
};

export function availableLeads(save) {
  if (!save) return [];
  const book = getCase(save);
  const favors = book.encounters.filter(e => e.requiresFlag && save.flags?.includes(e.requiresFlag) && !save.encounters.includes(e.id)).map(event => {
    const route = book.routes.find(r => r.chapterId === event.chapterId && r.id !== 'first-crossing');
    return { id: event.id, name: event.name, description: event.description, routeId: route.id, kind: 'favor' };
  });
  const epilogues = EPILOGUES.filter(e => e.caseId === book.id && save.endings?.includes(e.endingId) && !save.epilogues?.includes(e.id))
    .map(e => ({ id: e.id, name: e.name, description: e.description, routeId: e.routeId, kind: 'epilogue' }));
  const reviews = PROOFS.filter(p => p.caseId === book.id && save.clues.includes(p.clueId))
    .map(p => ({ id: p.id, name: p.name, description: p.question, routeId: p.routeId, kind: 'review' }));
  const witnesses = reviews.filter(({ routeId }) => witnessLetters[routeId] && !save.testimonies?.includes(routeId))
    .map(({ routeId }) => {
      const { name, description } = witnessLetters[routeId];
      return { id: 'witness-' + routeId, kind: 'witness', routeId, name, description };
    });
  return [...epilogues, ...favors, ...witnesses, ...reviews];
}

function epilogueEvent(epilogue) {
  const scene = epilogue.scenes[0];
  const route = ALL_ROUTES.find(r => r.id === epilogue.routeId);
  return { id: epilogue.id, chapterId: route.chapterId, name: scene.name, description: scene.text, choices: scene.choices, coins: 0 };
}

function proofEvent(proof) {
  return { id: proof.id, chapterId: proof.chapterId, name: proof.name, description: proof.question, choices: [], coins: 0 };
}

export const sideEvents = [...EPILOGUES.map(epilogueEvent), ...PROOFS.map(proofEvent)];

export function proofView(scene) {
  const proof = scene.proof;
  if (!proof) return null;
  return { id: proof.id, name: proof.name, image: proof.image, evidence: proof.observations, witness: proof.testimony, feedback: scene.feedback };
}

export function objectiveView(scene) {
  const objective = scene.objective;
  if (!objective) return null;
  const data = OBJECTIVE_CONTENT[scene.route.id];
  if (scene.witness && !scene.won) {
    return { label: data.name, status: 'lost', move: data.successfulMoves[0], hint: '你先行折返，证人还没交出口供。回客栈后可按原约再访。' };
  }
  const preparing = objective.status === 'pending' && scene.combat.round < (data.turn || 1);
  const protectedText = scene.witness && scene.phase === 'combat' ? '目标已经护住。赢下这场交手，证人就会交出口供。' : data.protectedText;
  const lostText = scene.witness ? witnessLetters[scene.route.id].missed : data.lostText;
  const hint = objective.status === 'saved' ? protectedText : objective.status === 'lost' ? lostText :
    preparing ? data.preparation : data.telegraph;
  return { label: data.name, hint, status: objective.status, move: preparing ? null : data.successfulMoves[0] };
}
