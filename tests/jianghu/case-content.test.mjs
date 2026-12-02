import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLUES, ENCOUNTERS, ENDINGS, ROUTES, SECTS } from '../../shared/jianghu/story.js';
import { ITEMS } from '../../shared/jianghu/items.js';
import {
  CLUE_OBSERVATIONS, EPILOGUES, OBJECTIVE_CONTENT, PROOFS, THEATRE_CHAPTERS,
  THEATRE_CLUES, THEATRE_ENCOUNTERS, THEATRE_ENDINGS, THEATRE_ROUTES,
} from '../../shared/jianghu/case-content.js';
import { TALENTS, readIntentCorrectly, talentEffects, talentPoints, validTalentAllocation } from '../../shared/jianghu/talents.js';

test('six proofs refer to playable scenes and put facts, witness and inference in different fields', () => {
  assert.equal(PROOFS.length, 6);
  assert.equal(new Set(PROOFS.map(row => row.image)).size, 6);
  for (const p of PROOFS) {
    const clues = p.caseId === 'theatre' ? THEATRE_CLUES : CLUES;
    assert.ok(clues.some(c => c.id === p.clueId && c.routeId === p.routeId && c.chapterId === p.chapterId));
    assert.equal(p.observations.length, 2);
    assert.ok(p.observations.every(o => o.name && o.text));
    assert.ok(p.testimony && p.hint && p.conclusion);
    assert.equal(p.answers.filter(a => a.correct).length, 1);
    assert.equal(new Set(p.answers.map(a => a.feedback)).size, p.answers.length);
    assert.ok(p.answers.every(a => a.feedback && a.label));
  }
  for (const clue of CLUES) {
    assert.ok(CLUE_OBSERVATIONS[clue.id].description);
    assert.deepEqual(Object.keys(CLUE_OBSERVATIONS[clue.id].outcomes), clue.choices.map(c => c.id));
  }
});

test('theatre routes, follow-ups, witness options and endings are reachable', () => {
  assert.equal(THEATRE_CHAPTERS.length, 3);
  assert.equal(THEATRE_ROUTES.length, 6);
  for (const ch of THEATRE_CHAPTERS) {
    const routes = THEATRE_ROUTES.filter(r => r.chapterId === ch.id);
    assert.equal(routes.length, 2);
    assert.equal(THEATRE_CLUES.filter(c => routes.some(r => c.routeId === r.id)).length, 2);
    const encounters = THEATRE_ENCOUNTERS.filter(e => e.chapterId === ch.id);
    assert.ok(encounters.filter(e => !e.requiresFlag).length >= 2);
    const episodes = encounters.filter(e => e.requiresFlag);
    assert.equal(episodes.length, 1);
    assert.ok(encounters.some(e => !e.requiresFlag && e.choices.some(c => c.flag === episodes[0].requiresFlag)));
  }
  const known = new Set();
  for (const clue of THEATRE_CLUES) {
    assert.ok(clue.choices.some(c => !c.requiresFlag));
    for (const c of clue.choices.filter(c => c.requiresFlag)) assert.ok(known.has(c.requiresFlag));
    for (const c of clue.choices) if (c.flag) known.add(c.flag);
  }
  assert.deepEqual(THEATRE_CLUES.at(-1).choices.map(c => c.endingId), THEATRE_ENDINGS.map(e => e.id));
});

test('each escort ending unlocks two scenes with free decisions and an actual old favour', () => {
  const flags = ENCOUNTERS.flatMap(e => e.choices.map(c => c.flag)).filter(Boolean);
  assert.deepEqual(EPILOGUES.map(e => e.endingId), ENDINGS.map(e => e.id));
  for (const epilogue of EPILOGUES) {
    assert.ok(ROUTES.some(r => r.id === epilogue.routeId));
    assert.equal(epilogue.scenes.length, 2);
    assert.ok(epilogue.scenes.some(s => s.choices.some(c => flags.includes(c.requiresFlag))));
    for (const s of epilogue.scenes) {
      assert.ok(s.choices.filter(c => !c.requiresFlag).length >= 2);
      assert.equal(new Set(s.choices.map(c => c.outcome)).size, s.choices.length);
    }
  }
  for (const [routeId, objective] of Object.entries(OBJECTIVE_CONTENT)) {
    assert.ok([...ROUTES, ...THEATRE_ROUTES].some(r => r.id === routeId));
    assert.ok(objective.successfulMoves.some(id => ['strike','guard'].includes(id)));
    assert.ok(ITEMS.some(i => i.id === objective.gearId));
    assert.ok(objective.protectedText !== objective.lostText);
  }
});

const triggers = {
  'sword-tip': {move:'strike', intent:'quick'}, 'sword-thread': {move:'strike', intent:'quick'},
  'sword-intercept': {move:'strike',threat:true}, 'sword-return': {previousMove:'guard',move:'strike'},
  'sword-slip': {move:'guard',intent:'heavy'}, 'sword-riposte': {previousMove:'guard',move:'skill',hero:{speed:24}},
  'blade-split': {move:'strike',intent:'brace'}, 'blade-crack': {previousMove:'strike',previousIntent:'brace',move:'strike'},
  'blade-crash': {move:'skill',intent:'brace'}, 'blade-wall': {move:'guard'}, 'blade-escort': {move:'guard',threat:true},
  'blade-wheel': {previousMove:'guard',move:'skill'}, 'fist-root': {move:'guard',intent:'heavy'},
  'fist-echo': {previousCorrect:true,move:'guard'}, 'fist-bell': {previousCorrect:true,move:'skill',intent:'brace'},
  'fist-probe': {move:'strike'}, 'fist-gap': {previousMove:'strike',move:'skill'},
  'fist-close': {previousMove:'strike',move:'skill',threat:true},
};

test('all eighteen talents have situational effects; points stay with the character across cases', () => {
  const oldHero = {sectId:'sword', clues:['charred-seal'],xp:216};
  assert.equal(talentPoints(oldHero), 4);
  assert.equal(talentPoints({...oldHero, activeCase:'theatre', clues:[], otherCase:{clues:oldHero.clues}}), 4);
  assert.equal(talentPoints({...oldHero, xp:0, clues:[]}), 0);
  for (const sect of SECTS) {
    const save = {...oldHero,sectId:sect.id};
    const nodes = TALENTS.filter(t => t.sectId === sect.id);
    assert.equal(nodes.length,6);
    assert.equal(new Set(nodes.map(n=>n.branch)).size,2);
    assert.ok(validTalentAllocation(save,nodes.slice(0,4).map(n=>n.id)));
    assert.equal(validTalentAllocation(save,[nodes[2].id]),false);
    assert.equal(validTalentAllocation(save,nodes.slice(0,5).map(n=>n.id)),false);
    for (const node of nodes) {
      const turn = triggers[node.id];
      const bonus = talentEffects({ids:[node.id], ...turn});
      assert.deepEqual(bonus.names, [node.name]);
      assert.ok(bonus.reduce || bonus.harm || bonus.focus || bonus.protect);
      assert.deepEqual(talentEffects({ids:[node.id],move:'retreat'}).names,[]);
    }
  }
  assert.ok(readIntentCorrectly('strike','quick') && readIntentCorrectly('guard','heavy') && readIntentCorrectly('skill','brace'));
  assert.equal(readIntentCorrectly('strike','brace'),false);
});
