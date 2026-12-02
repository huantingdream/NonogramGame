import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { registerJianghu } from '../server/jianghu.js';
import { act, upgradeSave } from '../shared/jianghu/index.js';
import { roadView } from '../shared/jianghu/road.js';

function memoryPool() {
  const accounts = new Map();
  return { async execute(sql, params) {
    if (sql.startsWith('SELECT')) return [[accounts.get(params[0])].filter(Boolean)];
    if (sql.startsWith('INSERT')) {
      const [account, actionId, json] = params;
      if (accounts.has(account)) throw Object.assign(new Error('duplicate'), {code:'ER_DUP_ENTRY'});
      accounts.set(account, {actionId, revision:1, save:JSON.parse(json)});
      return [{affectedRows:1}];
    }
    const [json,actionId,account,revision] = params;
    if (accounts.get(account)?.revision !== revision) return [{affectedRows:0}];
    accounts.set(account,{revision:revision+1,actionId,save:JSON.parse(json)});
    return [{affectedRows:1}];
  }};
}

test('cloud actions import a road guest, serialize decisions between devices, and return exactly one settlement', async t => {
  const app = Fastify();
  t.after(() => app.close());
  registerJianghu(app,{pool:memoryPool(),requireUser:async req => ({id:req.headers['x-test-account']}),
    fail:(statusCode,code,message) => Object.assign(new Error(message), {code,statusCode})});
  const request = (accountId, revision, action, actionId = randomUUID()) => app.inject({
    method:'POST', url:'/api/me/jianghu/actions', headers:{'x-test-account':accountId}, payload:{accountId,revision,action,actionId},
  });
  const read = accountId => app.inject({url:'/api/me/jianghu',headers:{'x-test-account':accountId}});
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/jianghu-v1.json',import.meta.url)));
  const archived = upgradeSave(fixture.returned);
  archived.lastReport.lines = Array.from({length:44}, () => '码头'.repeat(150));
  delete archived.lastReport.captions;
  delete archived.lastReport.opening;
  const guest = act(archived,{type:'drawFate'},{seed:123});
  assert.ok(Buffer.byteLength(JSON.stringify(guest)) > 32 * 1024);
  const bad = await request('new',0,{type:'import',save:{...guest,legacy:guest}});
  assert.equal(bad.statusCode,400,bad.body);
  const imported = await request('new',0,{type:'import',save:guest});
  assert.equal(imported.statusCode,200,imported.body);
  assert.deepEqual(imported.json().save,guest);
  const rollId = randomUUID();
  const rolled = await Promise.all([request('other',0,{type:'drawFate',step:0},rollId),request('other',0,{type:'drawFate',step:0},rollId)]);
  assert.equal(rolled[0].statusCode,200,rolled[0].body);
  assert.equal(rolled[1].statusCode,200,rolled[1].body);
  assert.deepEqual(rolled[0].json().save,rolled[1].json().save);
  assert.deepEqual((await request('other',0,{type:'import',save:guest})).json().save,rolled[0].json().save);
  let current = imported.json();
  const accept = {type:'acceptFate', step:guest.road.step};
  const contenders = await Promise.all([request('new',1,accept), request('new',1,accept)]);
  assert.deepEqual(contenders.map(x => x.statusCode).sort(),[200,409]);
  current = contenders.find(x => x.statusCode === 200).json();
  const choice = {type:'roadChoice',step:current.save.road.step,choiceId:roadView(current.save).choices[0].id};
  const actionId = randomUUID();
  const advanced = await request('new',current.revision,choice,actionId);
  assert.equal(advanced.statusCode,200,advanced.body);
  const repeated = await request('new',current.revision,choice,actionId);
  assert.deepEqual(repeated.json().save,advanced.json().save);
  assert.equal((await request('new',advanced.json().revision,choice)).statusCode,409);
  let result = advanced.json();
  let view = roadView(result.save);
  while (view.combat) {
    const move = await request('new',result.revision,{type:'roadChoice',step:view.step,choiceId:view.combat.autoMove});
    assert.equal(move.statusCode,200,move.body);
    result = move.json();
    view = roadView(result.save);
  }
  assert.equal(view.phase,'result');
  assert.equal(view.log.length,1);
  const item = view.result.reward;
  const equipped = await request('new',result.revision,{type:'roadEquip',step:view.step,itemId:item.id});
  assert.equal(equipped.statusCode,200,equipped.body);
  const onward = await request('new',equipped.json().revision,{type:'roadContinue',step:equipped.json().save.road.step});
  assert.equal(onward.statusCode,200,onward.body);
  const returned = (await read('new')).json();
  assert.deepEqual(returned.save,onward.json().save);
  assert.equal(roadView(returned.save).index,1);
  assert.equal(roadView(returned.save).log.length,1);
  assert.deepEqual(returned.save.legacy,archived);
});
