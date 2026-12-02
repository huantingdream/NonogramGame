import assert from 'node:assert/strict';
import test from 'node:test';
import { act, availableLeads, battleResultAfterChoice, canSwitchCase, getCase, journeyHistory, journeyView, nextClue, skillBudget, validSave } from '../../shared/jianghu/index.js';
import { PROOFS, EPILOGUES } from '../../shared/jianghu/case-content.js';
import { TALENTS } from '../../shared/jianghu/talents.js';
import { chooseAutoMove } from '../../shared/jianghu/auto-combat.js';

const context = { now: 100, seed: 103 };
const create = sectId => act(null, { type: 'create', sectId });
function depart(save, routeId, leadId, seed = context.seed) {
  return act(save, { type: 'dispatch', routeId, ...(leadId && { leadId }) },
    { ...context, seed, tripId: 'test-' + save.xp + '-' + (leadId || routeId) });
}
function move(save, choiceId) {
  return act(save, { type: 'choose', tripId: save.trip.id, step: save.trip.actions.length, choiceId }, context);
}
function finish(save, onPhase = () => null) {
  for (let i = 0; i < 22 && save.trip; i++) {
    assert.ok(validSave(save), 'valid persisted ' + journeyView(save).phase);
    const view = journeyView(save);
    const id = onPhase(view) || chooseAutoMove(view) || view.choices.find(c => !c.disabled).id;
    save = move(save, id);
  }
  assert.ok(!save.trip, 'must return to the inn');
  assert.ok(validSave(save));
  return save;
}
function travelCase(save, select) {
  for (const clue of getCase(save).clues.slice(save.clues.length)) {
    save = finish(depart(save, clue.routeId), select);
    assert.equal(save.lastReport.clueId, clue.id);
    if (save.lastReport.itemId) save = act(save, { type: 'equip', itemId: save.lastReport.itemId });
  }
  return save;
}

for (const school of ['sword', 'blade', 'fist']) {
  test(school + '可在首趟后转戏案、六趟独立结案、重选尾声、再接着查旧案', () => {
    let save = create(school);
    assert.equal(skillBudget(save), 0);
    assert.equal(canSwitchCase(save), false);
    assert.throws(() => act(save, { type: 'switchCase', caseId: 'theatre' }));
    save = finish(depart(save, 'first-crossing'));
    const oldClues = save.clues;
    assert.equal(skillBudget(save), 1);
    const node = TALENTS.find(t => t.sectId === school && t.rank === 1);
    save = act(save, { type: 'train', talents: [node.id] });
    save = act(save, { type: 'switchCase', caseId: 'theatre' });
    assert.deepEqual(save.clues, []);
    save = travelCase(save);
    assert.equal(save.clues.length, 6);
    assert.equal(save.proofs.filter(id => PROOFS.find(p => p.id === id).caseId === 'theatre').length, 3);
    const finale = getCase(save).clues.at(-1);
    for (const choice of finale.choices.filter(c => c.endingId)) {
      save = finish(depart(save, finale.routeId), view => view.phase === 'clue' ? choice.id : null);
      assert.equal(save.endingId, choice.endingId);
    }
    assert.equal(save.endings.length, 2);
    save = act(save, { type: 'switchCase', caseId: 'escort' });
    assert.deepEqual(save.clues, oldClues);
    assert.deepEqual(save.talents, [node.id]);
    assert.equal(nextClue(save).id, 'weight-slip');
    save = travelCase(save);
    for (const choice of getCase(save).clues.at(-1).choices) {
      save = finish(depart(save, 'snow-court'), view => view.phase === 'clue' ? choice.id : null);
      const lead = availableLeads(save).find(l => EPILOGUES.some(e => e.id === l.id && e.endingId === choice.endingId));
      const trip = depart(save, lead.routeId, lead.id);
      const stage2 = move(trip, journeyView(trip).choices[0].id);
      assert.equal(journeyView(stage2).phase, 'event');
      assert.notEqual(journeyView(trip).title, journeyView(stage2).title);
      save = finish(stage2);
      assert.ok(save.epilogues.includes(lead.id));
      assert.throws(() => depart(save, lead.routeId, lead.id));
    }
    assert.equal(save.endings.length, 3);
    assert.ok(validSave(save));
    assert.ok(Buffer.byteLength(JSON.stringify({ accountId:'a'.repeat(128),revision:999,actionId:'x'.repeat(36),action:{type:'import',save} })) < 32768);
  });
}

test('章末错证可补问、刷新再答，旧案复盘不重复发奖', () => {
  let save = create('blade');
  for (const id of ['first-crossing', 'ferry-market']) save = finish(depart(save, id));
  save = depart(save, 'reed-channel');
  while (journeyView(save).phase !== 'proof') {
    const v = journeyView(save);
    save = move(save, chooseAutoMove(v) || v.choices.find(c => !c.disabled).id);
  }
  const proof = PROOFS.find(p => p.id === journeyView(save).proof.id);
  const wrong = proof.answers.find(a => !a.correct);
  save = move(save, wrong.id);
  assert.ok(journeyView(save).proof.feedback);
  assert.throws(() => move(save, wrong.id));
  const snapshot = JSON.parse(JSON.stringify(move(save, 'proof-help')));
  assert.equal(journeyView(snapshot).proof.feedback, proof.hint);
  assert.ok(validSave(snapshot));
  save = finish(move(snapshot, proof.answers.find(a => a.correct).id));
  assert.ok(save.proofs.includes(proof.id));
  const review = availableLeads(save).find(l => l.kind === 'review' && l.id === proof.id);
  const before = [save.xp, save.coins, save.inventory.length];
  save = finish(depart(save, review.routeId, review.id));
  assert.deepEqual([save.xp, save.coins, save.inventory.length], before);
  assert.ok(journeyHistory(save)[0].entries.some(e => e.text === proof.conclusion));
});

test('护船可用招式、装备与自动战斗，结果写入回合与存档', () => {
  const boatman = { ...create('sword'), xp: 120, clues: getCase('escort').clues.slice(0, 2).map(c => c.id) };
  const fight = hero => {
    const trip = depart(hero, 'reed-channel', null, 0);
    return move(trip, journeyView(trip).choices.find(c => !c.disabled).id);
  };
  const before = fight(boatman), v = journeyView(before);
  const goal = v.combat.objective;
  assert.equal(goal.status, 'pending');
  assert.equal(chooseAutoMove(v), goal.move);
  const won = finish(move(before, goal.move));
  assert.ok(won.testimonies.includes('reed-channel'));
  assert.equal(won.lastReport.objective.status, 'saved');
  const miss = v.choices.find(c => !c.disabled && c.id !== 'retreat' && journeyView(move(before, c.id))?.combat?.objective?.status === 'lost');
  assert.ok(miss);
  const lost = finish(move(before, miss.id));
  assert.equal(lost.lastReport.objective.status, 'lost');
  assert.equal(lost.testimonies.length, 0);
  assert.deepEqual(lost.clues, won.clues);
  const knot = 'river-knot';
  const owner = act({ ...boatman, inventory: [...boatman.inventory, knot] }, { type: 'equip', itemId:knot });
  assert.equal(finish(move(fight(owner), miss.id)).lastReport.objective.status, 'saved');
  assert.equal(battleResultAfterChoice(won, {type:'choose',tripId:before.trip.id,step:1,choiceId:goal.move}),null);
  assert.throws(() => act(before, {type:'train',talents:[]}), /回客栈/);
  assert.throws(() => act(before, {type:'switchCase',caseId:'theatre'}), /客栈/);
});

test('赴约按前情定向触发，错案、虚构技能与伪造行程均拒绝', () => {
  const hero = create('fist'), chain = getCase(hero).encounters.find(e => !e.requiresFlag && e.choices.some(c =>
    c.flag && getCase(hero).encounters.some(f => f.requiresFlag === c.flag)));
  let first;
  for (let seed=0; seed<1000; seed++) {
    const trip=depart(hero, 'first-crossing', null, seed);
    if(trip.trip.encounterId === chain.id){first=trip;break;}
  }
  const eligible = journeyView(first).choices;
  const choice = chain.choices.find(c => eligible.some(e=>e.id===c.id && !e.disabled) && c.flag && getCase(hero).encounters.some(f=>f.requiresFlag===c.flag));
  const done=finish(move(first,choice.id)), lead=availableLeads(done).find(l=>l.kind==='favor');
  const next=depart(done,lead.routeId,lead.id);
  assert.equal(journeyView(next).encounterId,lead.id);
  const returned=finish(next);
  assert.ok(!availableLeads(returned).some(l=>l.id===lead.id));
  assert.throws(()=>depart(done,lead.routeId, 'unknown'));
  assert.throws(()=>act(done,{type:'train',talents:['fake']}));
  assert.equal(validSave({...next,trip:{...next.trip,caseId:'theatre'}}),false);
  assert.equal(validSave({...next,talents:['fake']}),false);
  assert.equal(validSave({...returned,otherCase:{...returned.otherCase,clues:['bogus']}}),false);
});

test('戏楼原联在第二回合遇险，拳师可以先普攻再凭「穿户伏虎」用绝招保全', () => {
  const master = act({ ...create('fist'), clues:['charred-seal'], xp:240 }, {type:'switchCase',caseId:'theatre'});
  const base = { ...master, clues:getCase(master).clues.slice(0,5).map(c=>c.id) };
  const enter = talentIds => {
    const trained = act(base,{type:'train',talents:talentIds});
    const trip = depart(trained,'theatre-guild-door');
    return move(trip,journeyView(trip).choices[0].id);
  };
  const trained = enter(['fist-probe','fist-gap','fist-close']);
  assert.equal(journeyView(trained).combat.objective.move,null);
  assert.match(journeyView(trained).combat.objective.hint,/第二回合/);
  const prepared = move(trained,'strike');
  const v = journeyView(prepared);
  assert.equal(v.combat.round,2);
  assert.equal(v.combat.objective.status,'pending');
  assert.equal(chooseAutoMove(v),'guard');
  assert.ok(finish(move(prepared,'skill')).testimonies.includes('theatre-guild-door'));
  const regular = move(enter([]),'strike');
  assert.equal(finish(move(regular,'skill')).lastReport.objective.status,'lost');
  const escaped = move(enter([]),'retreat');
  assert.ok(!escaped.testimonies.includes('theatre-guild-door'));
  assert.equal(escaped.lastReport.objective.status,'lost');
});

test('失利诊断在结算和跨设备回看的归程战报中引用同一个真实回合', () => {
  const hero = {...create('sword'), clues:getCase('escort').clues.slice(0,8).map(c=>c.id)};
  const trip = depart(hero,'snow-court',null,0);
  let s = move(trip,'count-drips');
  let receipt;
  while (journeyView(s).phase === 'combat') {
    const action = {type:'choose',choiceId:'strike',tripId:s.trip.id,step:s.trip.actions.length};
    receipt = battleResultAfterChoice(s,action);
    s = act(s,action,context);
  }
  assert.equal(receipt.outcome,'defeat');
  const report = JSON.parse(JSON.stringify(finish(s))).lastReport;
  assert.equal(report.summary,receipt.diagnosis);
  assert.ok(report.lines.includes(receipt.diagnosis));
});

test('次回合的抢契敌人首回合被击倒，一份原联连同战报和案卷都保留下来', () => {
  const gear = { weapon:'rain-sword', armor:'swallow-coat', charm:'master-seal' };
  let hero = act({ ...create('sword'), xp:500, clues:['charred-seal'] }, {type:'switchCase',caseId:'theatre'});
  hero = {...hero, equipment:gear, inventory:[...hero.inventory, ...Object.values(gear)], clues:getCase(hero).clues.slice(0,5).map(c=>c.id)};
  const fight = move(depart(hero,'theatre-guild-door',null,1),'defend-cart');
  const action = {type:'choose',tripId:fight.trip.id,step:fight.trip.actions.length,choiceId:'skill'};
  assert.equal(journeyView(fight).combat.objective.move,null);
  const receipt = battleResultAfterChoice(fight,action);
  assert.equal(receipt.rounds,1);
  assert.equal(receipt.outcome,'victory');
  assert.equal(receipt.objective.status,'saved');
  const completed = finish(act(fight,action,context));
  assert.equal(completed.lastReport.objective.status,'saved');
  assert.ok(completed.testimonies.includes('theatre-guild-door'));
});

test('三派不练级即可用手动招式完成戏案，另一份存档可选自动策略', () => {
  for (const sectId of ['sword', 'blade', 'fist']) {
    const ready = act(finish(depart(create(sectId),'first-crossing')), {type:'switchCase',caseId:'theatre'});
    const manual = travelCase(ready, v => {
      if (!v.combat) return null;
      if (v.combat.intentId === 'heavy') return 'guard';
      return v.choices.find(c => c.id === 'skill' && !c.disabled)?.id || 'strike';
    });
    const automatic = travelCase(JSON.parse(JSON.stringify(ready)));
    assert.equal(manual.clues.length,6);
    assert.equal(automatic.clues.length,6);
    assert.ok(manual.endingId && automatic.endingId);
  }
});
