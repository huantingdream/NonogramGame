import assert from 'node:assert/strict';
import test from 'node:test';
import legacy from '../fixtures/jianghu-v2-active.json' with { type: 'json' };
import { act, availableLeads, battleResultAfterChoice, getCase, journeyView, validSave } from '../../shared/jianghu/index.js';
import { chooseAutoMove } from '../../shared/jianghu/auto-combat.js';

const now = 1700000000000;
const witnesses = save => availableLeads(save).filter(lead => lead.kind === 'witness');
const command = (save, choiceId) => ({ type: 'choose', tripId: save.trip.id, step: save.trip.actions.length, choiceId });
const move = (save, choiceId) => act(save, command(save, choiceId), { now });
const depart = (save, lead, tripId, seed = 0) => act(save, { type: 'dispatch', routeId: lead.routeId, leadId: lead.id }, { now, tripId, seed });

function winFight(save) {
  while (journeyView(save).phase === 'combat') {
    const loaded = JSON.parse(JSON.stringify(save));
    assert.ok(validSave(loaded));
    save = move(loaded, chooseAutoMove(journeyView(loaded)));
  }
  assert.equal(journeyView(save).phase, 'return');
  return save;
}

test('旧版在途照旧结算，补访只派发普通遭遇、绝不提前推进案情', () => {
  assert.equal(witnesses(legacy.active).length, 0);
  const save = legacy.moves.reduce(move, legacy.active);
  assert.deepEqual(save.lastReport, legacy.report);
  const [lead] = witnesses(save);
  assert.equal(lead.id, 'witness-reed-channel');
  assert.deepEqual(Object.keys(lead).sort(), ['description', 'id', 'kind', 'name', 'routeId']);
  assert.ok(availableLeads(save).some(l => l.kind === 'favor'));
  const trip = depart(save, lead, 'boat-visit');
  const event = getCase(save).encounters.find(e => e.id === trip.trip.encounterId);
  assert.ok(event && !event.requiresFlag);
  assert.ok(validSave(trip));
  assert.ok(!validSave({ ...trip, trip: { ...trip.trip, encounterId: availableLeads(save).find(l => l.kind === 'review').id } }));
  assert.ok(!validSave({ ...trip, trip: { ...trip.trip, encounterId: availableLeads(save).find(l => l.kind === 'favor').id } }));
  assert.ok(!validSave({ ...trip, testimonies: [lead.routeId] }));
  assert.throws(() => depart(save, { ...lead, routeId: 'ferry-market' }, 'wrong-route'), { code: 'LOCKED_LEAD' });
  const choices = journeyView(trip).choices.filter(c => !c.disabled);
  assert.ok(choices.some(c => event.choices.find(a => a.id === c.id).approach !== 'duel'));
  for (const choice of choices) {
    const fight = journeyView(move(trip, choice.id));
    assert.equal(fight.phase, 'combat');
    assert.equal(fight.clueId, null);
    assert.equal(fight.combat.objective.label, '保住渡船');
  }
  const fight = move(trip, choices[0].id);
  const missed = move(winFight(move(fight, 'guard')), 'return');
  assert.ok(missed.lastReport.won);
  assert.equal(missed.lastReport.objective.status, 'lost');
  assert.deepEqual(witnesses(missed), [lead]);
  assert.deepEqual(missed.clues, save.clues);
  assert.equal(missed.lastReport.clueId, null);

  const switched = act(save, { type: 'switchCase', caseId: 'theatre' });
  assert.equal(witnesses(switched).length, 0);
  assert.throws(() => depart(switched, lead, 'wrong-case'), { code: 'LOCKED_LEAD' });
});

test('先救下船、再撤退仍可赴约，赢后只结算一次', () => {
  const save = legacy.moves.reduce(move, legacy.active);
  const [lead] = witnesses(save);
  const trip = depart(save, lead, 'turn-back');
  const fight = move(trip, journeyView(trip).choices[0].id);
  const protectedBoat = move(fight, 'strike');
  assert.equal(journeyView(protectedBoat).combat.objective.status, 'saved');
  const receipt = battleResultAfterChoice(protectedBoat, command(protectedBoat, 'retreat'));
  const escaped = move(protectedBoat, 'retreat');
  assert.ok(!escaped.lastReport.won);
  assert.deepEqual(receipt.objective, escaped.lastReport.objective);
  assert.equal(receipt.objective.status, 'lost');
  assert.deepEqual(witnesses(escaped), [lead]);
  assert.ok(validSave(escaped));

  const retry = depart(escaped, lead, 'boat-again', 1);
  const retryFight = move(retry, journeyView(retry).choices.find(c => !c.disabled).id);
  const ready = winFight(retryFight);
  const action = command(ready, 'return');
  const done = act(ready, action, { now });
  assert.ok(validSave(done));
  assert.deepEqual(done.testimonies, [lead.routeId]);
  assert.match(done.lastReport.summary, /缺一根右辐/);
  assert.deepEqual(done.clues, save.clues);
  assert.deepEqual(done.proofs, save.proofs);
  assert.deepEqual(witnesses(done), []);
  assert.equal(act(done, action, { now }), done);
  assert.throws(() => depart(done, lead, 'already-heard'), { code: 'LOCKED_LEAD' });
  assert.throws(() => act(retryFight, command(retry, journeyView(retry).choices[0].id), { now }), { code: 'STALE_STEP' });
});

test('戏案按已得线索逐封来信，补访末章不会重选结局', () => {
  const escort = { ...act(null, { type: 'create', sectId: 'fist' }), xp: 220, clues: ['charred-seal'] };
  const theatre = act(escort, { type: 'switchCase', caseId: 'theatre' });
  const book = getCase(theatre);
  let save = { ...theatre, clues: book.clues.slice(0, 3).map(c => c.id) };
  assert.deepEqual(witnesses(save), []);
  save = { ...save, clues: book.clues.slice(0, 4).map(c => c.id) };
  assert.deepEqual(witnesses(save).map(l => l.routeId), ['theatre-drum-loft']);
  save = { ...save, clues: book.clues.map(c => c.id), endingId: 'open-payroll', endings: ['open-payroll'] };
  assert.ok(validSave(save));
  const leads = witnesses(save);
  assert.deepEqual(leads.map(l => l.routeId), ['theatre-drum-loft', 'theatre-guild-door']);
  for (const lead of leads) {
    const visit = depart(save, lead, lead.id);
    const fight = move(visit, journeyView(visit).choices.find(c => !c.disabled).id);
    const goal = journeyView(fight).combat.objective;
    assert.equal(goal.move, lead.routeId === 'theatre-drum-loft' ? 'guard' : null);
    save = move(winFight(fight), 'return');
    assert.ok(validSave(save));
    assert.ok(save.testimonies.includes(lead.routeId));
    assert.ok(!witnesses(save).some(l => l.id === lead.id));
    assert.equal(save.lastReport.clueId, null);
    assert.equal(save.endingId, 'open-payroll');
    assert.deepEqual(save.endings, ['open-payroll']);
  }
});

test('护住鼓师后战败，战斗弹窗和归程都记录口供未得', () => {
  const escort = { ...act(null, { type: 'create', sectId: 'sword' }), clues: ['charred-seal'] };
  const theatre = act(escort, { type: 'switchCase', caseId: 'theatre' });
  const save = { ...theatre, clues: getCase(theatre).clues.slice(0, 4).map(c => c.id) };
  const [lead] = witnesses(save);
  const trip = depart(save, lead, 'missed-drummer');
  let fight = move(trip, journeyView(trip).choices.find(c => !c.disabled).id);
  fight = move(fight, 'guard');
  assert.equal(journeyView(fight).combat.objective.status, 'saved');
  let receipt, forecast;
  for (let view = journeyView(fight); view.phase === 'combat'; view = journeyView(fight)) {
    forecast = view.choices.find(choice => choice.id === 'guard').forecast;
    receipt = battleResultAfterChoice(fight, command(fight, 'guard'));
    fight = move(fight, 'guard');
  }
  const done = move(fight, 'return');
  assert.equal(receipt.outcome, 'defeat');
  assert.equal(receipt.objective.status, 'lost');
  assert.equal(forecast.finish, receipt.outcome);
  assert.equal(forecast.objective, receipt.objective.status);
  assert.deepEqual(receipt.objective, done.lastReport.objective);
  assert.ok(done.lastReport.lines.includes(receipt.diagnosis));
  assert.deepEqual(witnesses(done), [lead]);
  assert.ok(validSave(done));
});
