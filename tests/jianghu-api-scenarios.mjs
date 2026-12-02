import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { availableLeads, journeyView, nextClue } from '../shared/jianghu/index.js';
import { TALENTS } from '../shared/jianghu/talents.js';
import { roadView } from '../shared/jianghu/road.js';

export async function checkJianghuApi({ app, pool, origin, owner, device, other }) {
  const read = cookie => app.inject({ url: '/api/me/jianghu', headers: { cookie } });
  const command = (revision, action) => ({ accountId: owner.uid, revision, action, actionId: randomUUID() });
  const send = (cookie, payload) => app.inject({
    method: 'POST', url: '/api/me/jianghu/actions', headers: { cookie, origin, 'x-gejian-request': '1' }, payload
  });
  assert.equal((await read('')).statusCode, 401);
  assert.equal((await read(owner.cookie)).json().revision, 0);
  assert.equal((await send(owner.cookie, command(0, { type: 'import', save: { version: 1 } }))).statusCode, 400);

  const legacy = JSON.parse(await readFile(new URL('./fixtures/jianghu-v1.json', import.meta.url)));
  const importing = command(0, { type: 'import', save: legacy.active });
  const imported = await Promise.all([send(owner.cookie, importing), send(device, importing)]);
  for (const response of imported) {
    assert.equal(response.statusCode, 200, response.body);
    const { save, revision } = response.json();
    assert.equal(save.version, 3);
    assert.equal(save.activeCase, 'escort');
    assert.equal(revision, 1);
    for (const key of ['xp','coins','inventory','clues','encounters','equipment']) assert.deepEqual(save[key], legacy.returned[key]);
    assert.equal(save.trip, null);
    assert.equal(save.lastReport.tripId, legacy.active.trip.id);
  }

  // A cloud row written by the previous release must be playable through normal reads.
  await pool.execute('UPDATE jianghu_saves SET save_data=? WHERE user_id=?', [JSON.stringify(legacy.active),owner.uid]);
  const initial = (await read(device)).json();
  assert.deepEqual(initial.save, imported[0].json().save);
  const oldTab = await send(device, command(initial.revision, { type: 'settle', tripId: legacy.active.trip.id }));
  assert.equal(oldTab.statusCode, 200, oldTab.body);
  assert.equal(oldTab.json().revision, initial.revision);

  const dispatch = command(initial.revision, { type: 'dispatch', routeId: 'bamboo-teahouse' });
  const launches = await Promise.all([send(owner.cookie, dispatch), send(device, dispatch)]);
  for (const launch of launches) assert.equal(launch.statusCode, 200, launch.body);
  let current = launches[0].json();
  assert.deepEqual(current.save.trip, launches[1].json().save.trip);
  assert.equal((await send(other.cookie, dispatch)).statusCode, 409);
  assert.equal((await read(other.cookie)).json().save, null);
  const tripId = current.save.trip.id;

  function nextAction(record) {
    const view = journeyView(record.save);
    const choice = view.choices.find(x => !x.disabled && x.id !== 'retreat');
    assert.ok(choice);
    return { type: 'choose', tripId, step: view.step, choiceId: choice.id };
  }

  // Two devices answer the same question. Exactly one answer can commit this step.
  const first = nextAction(current);
  const [left, right] = await Promise.all([send(owner.cookie, command(current.revision, first)), send(device, command(current.revision, first))]);
  assert.deepEqual([left.statusCode,right.statusCode].sort(), [200,409], left.body + right.body);
  const advanced = (await read(device)).json();
  assert.equal(advanced.revision, current.revision + 1);
  assert.equal((await send(device, command(advanced.revision, first))).statusCode, 409);
  assert.equal((await send(device, command(advanced.revision, { ...nextAction(advanced), choiceId: 'unknown-choice' }))).statusCode, 400);

  current = advanced;
  for (let step = 0; current.save.trip && step < 24; step++) {
    const decision = command(current.revision, nextAction(current));
    const accepted = await send(owner.cookie, decision);
    assert.equal(accepted.statusCode, 200, accepted.body);
    current = accepted.json();
    const retry = await send(device, decision);
    assert.deepEqual(retry.json().save, current.save);
    assert.equal(retry.json().revision, current.revision);
  }
  assert.equal(current.save.trip, null);
  assert.equal(current.save.lastReport.tripId, tripId);
  assert.equal(current.save.unread, true);
  assert.deepEqual((await send(owner.cookie, importing)).json().save, current.save);
  assert.equal((await read(other.cookie)).json().save, null);

  const school = current.save.sectId;
  const node = TALENTS.find(row => row.sectId === school && row.rank === 1);
  const practice = command(current.revision, { type:'train', talents:[node.id] });
  const practiced = await send(owner.cookie, practice);
  assert.equal(practiced.statusCode, 200, practiced.body);
  current = practiced.json();
  assert.deepEqual((await send(device, practice)).json().save.talents, [node.id]);
  const switched = await send(device, command(current.revision, { type:'switchCase', caseId:'theatre' }));
  assert.equal(switched.statusCode, 200, switched.body);
  current = switched.json();
  assert.equal(current.preview.caseName, '戏楼双影');
  const routeId = nextClue(current.save).routeId;
  const theatre = await send(owner.cookie, command(current.revision,{ type:'dispatch', routeId }));
  assert.equal(theatre.statusCode, 200, theatre.body);
  assert.deepEqual((await read(device)).json().save, theatre.json().save);
  assert.equal(theatre.json().preview.title, journeyView(theatre.json().save).title);

  const older = JSON.parse(await readFile(new URL('./fixtures/jianghu-v2-active.json', import.meta.url)));
  const oldGuest = { accountId:other.uid, revision:0, actionId:randomUUID(), action:{type:'import',save:older.active} };
  let upgraded = await send(other.cookie, oldGuest);
  assert.equal(upgraded.statusCode, 200, upgraded.body);
  let importedTrip = upgraded.json();
  assert.equal(journeyView(importedTrip.save).combat.hp, older.combat.hp);
  for (const id of older.moves) {
    const v = journeyView(importedTrip.save);
    const action = {type:'choose',tripId:importedTrip.save.trip.id,step:v.step,choiceId:id};
    upgraded = await send(other.cookie,{accountId:other.uid,revision:importedTrip.revision,actionId:randomUUID(),action});
    assert.equal(upgraded.statusCode,200,upgraded.body);
    importedTrip = upgraded.json();
  }
  assert.deepEqual(importedTrip.save.lastReport.lines,older.report.lines);
  assert.equal(importedTrip.save.lastReport.itemId,older.report.itemId);

  // A returned v2 investigator now has a missed witness. A second device can open
  // the same trip and retry its settlement without earning a second reward.
  const witness = availableLeads(importedTrip.save).find(l => l.kind === 'witness');
  assert.equal(witness.routeId, 'reed-channel');
  const secondSession = await app.inject({ method:'POST', url:'/api/auth/login',
    headers:{ origin, 'x-gejian-request':'1' }, payload:{ email:other.email, password:other.password } });
  assert.equal(secondSession.statusCode, 200, secondSession.body);
  const witnessDevice = secondSession.headers['set-cookie'].split(';')[0];
  const otherCommand = (record, action) => ({ accountId:other.uid, revision:record.revision, action, actionId:randomUUID() });
  function sameProgress(a, b) {
    assert.equal(a.revision, b.revision);
    assert.deepEqual(a.save, b.save);
  }
  const visit = { type:'dispatch', routeId:witness.routeId, leadId:witness.id };
  const start = await send(other.cookie, otherCommand(importedTrip, visit));
  assert.equal(start.statusCode, 200, start.body);
  let visitRecord = start.json();
  const beforeClues = visitRecord.save.clues, visitId = visitRecord.save.trip.id;
  let contested = false;
  for (let step = 0; visitRecord.save.trip && step < 15; step++) {
    const remote = (await read(witnessDevice)).json();
    sameProgress(remote, visitRecord);
    const view = journeyView(remote.save);
    const usable = view.choices.filter(c => !c.disabled && c.id !== 'retreat');
    const choice = usable.find(c => c.forecast?.objective === 'saved') ||
      (view.combat && usable.sort((a, b) => b.forecast.harm - a.forecast.harm)[0]) || usable[0];
    const action = { type:'choose', tripId:visitId, step:view.step, choiceId:choice.id };
    const request = otherCommand(remote, action);
    let accepted;
    if (view.combat && !contested) {
      contested = true;
      const competing = otherCommand(remote, action);
      const replies = await Promise.all([send(other.cookie, request), send(witnessDevice, competing)]);
      assert.deepEqual(replies.map(r => r.statusCode).sort(), [200,409]);
      accepted = replies.find(r => r.statusCode === 200);
    } else {
      accepted = await send(other.cookie, request);
      assert.equal(accepted.statusCode, 200, accepted.body);
      const replayed = await send(witnessDevice, request);
      assert.equal(replayed.statusCode, 200, replayed.body);
      sameProgress(replayed.json(), accepted.json());
    }
    const next = accepted.json();
    assert.equal(next.revision, remote.revision + 1);
    if (choice.forecast) {
      assert.equal(journeyView(next.save).heroVitals.hp, view.combat.hp - choice.forecast.taken);
    }
    visitRecord = next;
  }
  assert.ok(contested);
  assert.equal(visitRecord.save.trip, null);
  assert.equal(visitRecord.save.lastReport.tripId, visitId);
  assert.equal(visitRecord.save.lastReport.objective.status, 'saved');
  assert.deepEqual(visitRecord.save.testimonies, [witness.routeId]);
  assert.deepEqual(visitRecord.save.clues, beforeClues);
  sameProgress((await read(witnessDevice)).json(), visitRecord);
  assert.equal((await send(witnessDevice, otherCommand(visitRecord, visit))).statusCode, 400);

  // An old client may still be looking at the theatre trip when the owner opens
  // the new road. The old trip remains intact and cannot overwrite either device.
  const beforeRoad = theatre.json();
  const spin = command(beforeRoad.revision, {type:'drawFate', step:0});
  const draws = await Promise.all([send(owner.cookie, spin), send(device, spin)]);
  for (const response of draws) assert.equal(response.statusCode, 200, response.body);
  let road = draws[0].json();
  sameProgress(road, draws[1].json());
  assert.deepEqual(road.save.legacy, beforeRoad.save);
  assert.equal(roadView(road.save).phase, 'draft');
  const stale = await send(device, command(beforeRoad.revision, {type:'choose', tripId:beforeRoad.save.trip.id, step:0, choiceId:'old'}));
  assert.equal(stale.statusCode, 409);

  const action = command(road.revision, {type:'acceptFate', step:road.save.road.step});
  const accepted = await send(device, action);
  assert.equal(accepted.statusCode,200,accepted.body);
  road = accepted.json();
  sameProgress(road, (await send(owner.cookie, action)).json());
  const v = roadView(road.save);
  const choose = {type:'roadChoice', choiceId:v.choices[0].id, step:v.step};
  const decisions = await Promise.all([send(owner.cookie, command(road.revision, choose)), send(device, command(road.revision, choose))]);
  assert.deepEqual(decisions.map(r => r.statusCode).sort(), [200,409]);
  road = decisions.find(r => r.statusCode === 200).json();
  assert.equal(roadView(road.save).log.length, 1);
  const reward = roadView(road.save).result.reward;
  if (reward) {
    const wear = await send(device, command(road.revision, {type:'roadEquip', step:road.save.road.step, itemId:reward.id}));
    assert.equal(wear.statusCode, 200, wear.body);
    road = wear.json();
  }
  const turn = command(road.revision, {type:'roadContinue', step:road.save.road.step});
  const next = await send(device, turn);
  assert.equal(next.statusCode,200,next.body);
  sameProgress(next.json(), (await send(owner.cookie, turn)).json());
  sameProgress(next.json(), (await read(device)).json());
  assert.equal(roadView(next.json().save).index, 1);
  assert.deepEqual(next.json().save.legacy, beforeRoad.save);
}
