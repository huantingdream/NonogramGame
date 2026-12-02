import test from 'node:test';
import assert from 'node:assert/strict';
import { act, journeyView, upgradeSave } from '../shared/jianghu/index.js';
import { chooseAutoMove } from '../shared/jianghu/auto-combat.js';
import { FIRST_LESSONS, firstLesson } from '../src/jianghu/legacy/first-journey.js';
import oldTrip from './fixtures/jianghu-v2-active.json' with { type: 'json' };

const create = (sectId = 'sword') => act(null, {type: 'create', sectId});
const depart = (save, routeId, seed) => act(save, {type: 'dispatch', routeId},
  {now: 100, seed, tripId: routeId + '-' + seed});
const choose = (save, choiceId) => act(save, {type: 'choose', choiceId, tripId: save.trip.id, step: save.trip.actions.length}, {now: 100});
const read = save => act(save, {type: 'readReport', tripId: save.lastReport.tripId});
const lesson = (save, tab = 'inn') => firstLesson({save, view: journeyView(save), tab});

function finish(save) {
  while (save.trip) {
    const view = journeyView(save);
    save = choose(save, chooseAutoMove(view) || view.choices.find(choice => !choice.disabled).id);
  }
  return save;
}

test('初访从选门派引到真实遭遇，和平取证直接看战报，穿好短褂后更新下一步', () => {
  assert.deepEqual(FIRST_LESSONS.map(step => step.id), ['enroll','dispatch','event','combat','clue','return','report']);
  assert.equal(lesson(null).id, 'enroll');
  let save = create();
  assert.equal(lesson(save).id, 'dispatch');
  assert.equal(lesson(save, 'bag'), null);
  save = depart(save, 'first-crossing', 1);
  assert.equal(lesson(save).id, 'event');
  save = choose(save, 'learn-signal');
  assert.equal(lesson(save).id, 'clue');
  save = choose(save, 'cover-name');
  assert.equal(lesson(save).id, 'report');
  assert.equal(lesson(save).title, '首趟办成了');
  assert.match(lesson(save).body, /现在穿上/);
  assert.equal(lesson(save, 'journal'), null);
  save = act(save, {type: 'equip', itemId: 'boat-vest'});
  assert.match(lesson(save).body, /已经穿好/);
  assert.match(lesson(save).body, /顶部案名.*戏楼/);
  save = read(save);
  assert.equal(lesson(save), null);
  assert.equal(firstLesson({save, report:save.lastReport}), null, '回看旧战报不重播首趟提示');
});

test('和平首访后首次交手才教拆招，回合内按各派真实可用的绝招提示', () => {
  for (const sectId of ['sword','blade','fist']) {
    let save = finish(depart(create(sectId), 'first-crossing', 1));
    save = finish(depart(save, 'ferry-market', 6));
    assert.ok(![save.lastReport, ...save.priorReports].some(report => report.captions.some(([kind]) => kind === 'combat')));
    save = depart(save, 'reed-channel', 4);
    assert.equal(lesson(save), null);
    save = choose(save, journeyView(save).choices.find(choice => !choice.disabled).id);
    assert.match(lesson(save).body, /拆招.*自动战斗/);
    save = choose(save, 'strike');
    const skill = journeyView(save).choices.find(choice => choice.id === 'skill');
    assert.ok(!skill.disabled && lesson(save).body.includes(skill.label));
    const loaded = JSON.parse(JSON.stringify(save));
    assert.deepEqual(lesson(loaded), lesson(save));
    save = choose(save, 'retreat');
    assert.equal(lesson(save), null);
    save = depart(save, 'reed-channel', 5);
    save = choose(save, journeyView(save).choices.find(choice => !choice.disabled).id);
    assert.equal(lesson(save), null, '以后交手不再重教');
  }
});

test('首趟撤回仍然可以学完取证，已经结案或缺少先前交手记录的旧档不从头教', () => {
  let save = depart(create(), 'first-crossing', 2);
  save = choose(save, 'name-price');
  assert.match(lesson(save).body, /自动战斗/);
  save = choose(save, 'retreat');
  assert.equal(lesson(save).id, 'report');
  assert.match(lesson(save).body, /再出发/);
  assert.doesNotMatch(lesson(save).body, /短褂|穿上/);
  save = read(save);
  assert.equal(lesson(save).id, 'dispatch');
  save = finish(depart(save, 'first-crossing', 1));
  assert.match(lesson(save).body, /短褂/);
  const other = act(read(save), {type: 'switchCase', caseId: 'theatre'});
  assert.equal(lesson(other), null);
  assert.equal(lesson(upgradeSave(oldTrip.active)), null);
  assert.equal(lesson({...create(), clues:['charred-seal','weight-slip','axle-mark']}), null);
});

test('首次交手折返时，提示实际出现的结算按钮', () => {
  let save = finish(depart(create(), 'first-crossing', 1));
  save = finish(depart(save, 'ferry-market', 6));
  save = depart(save, 'reed-channel', 4);
  save = choose(save, journeyView(save).choices.find(choice => !choice.disabled).id);
  while (journeyView(save).phase === 'combat') save = choose(save, 'guard');
  const view = journeyView(save);
  assert.equal(view.phase, 'return');
  assert.ok(lesson(save).body.includes(view.choices[0].label));
  save = choose(save, 'return');
  assert.equal(lesson(save), null);
});

test('和平首趟后改查戏楼，夹道第一次交手也教拆招，已交手和旧档均不重复', () => {
  function sideDoorAfter(escort) {
    const other = act(escort, {type:'switchCase', caseId:'theatre'});
    assert.equal(lesson(other), null);
    let save = finish(depart(other, 'theatre-front-seat', 1));
    save = depart(save, 'theatre-side-door', 2);
    assert.equal(lesson(save), null);
    return choose(save, journeyView(save).choices[0].id);
  }
  const peaceful = finish(depart(create(), 'first-crossing', 1));
  const novice = sideDoorAfter(peaceful);
  assert.equal(lesson(novice).id, 'combat');
  assert.equal(lesson({...novice, priorReports:[]}), null, '需要近期历史确认首趟');
  assert.equal(lesson({...novice, otherCase:{...novice.otherCase, clues:['charred-seal','weight-slip']}}), null);
  const fought = finish(choose(depart(create(), 'first-crossing', 2), 'name-price'));
  assert.equal(lesson(sideDoorAfter(fought)), null);
  const left = choose(novice, 'retreat');
  const again = depart(left, 'theatre-side-door', 3);
  assert.equal(lesson(choose(again, journeyView(again).choices[0].id)), null);
});
