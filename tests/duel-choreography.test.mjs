import assert from 'node:assert/strict';
import test from 'node:test';
import { DUEL_MAX_HP, duelClass, resolveDuelRound } from '../shared/duel.js';
import { beatsForTurn, stageCamera, stagePresentation, stageScene } from '../src/duel/choreography.js';

const fighters = (hp = DUEL_MAX_HP) => [
  { id: 'left', name: '左客', hp, energy: 2 },
  { id: 'right', name: '右客', hp, energy: 2 }
];

test('one impact ends the charge pose, moves both actors together, and applies damage', () => {
  const actors = fighters();
  const record = resolveDuelRound(1, actors, { left: 'strike', right: 'charge' });
  const approach = stageScene(actors, record, 'approach');
  const [moving, charging] = approach.fighters;
  assert.equal(moving.pose, 'attack');
  assert.equal(charging.pose, 'charge');
  assert.equal(charging.aura, true);
  assert.equal(charging.resources.hp, DUEL_MAX_HP);

  const impact = stageScene(actors, record, 'impact');
  const [attacker, hurt] = impact.fighters;
  assert.equal(impact.effect.type, 'interrupt');
  assert.ok(impact.impactX > attacker.x && impact.impactX < hurt.x);
  assert.ok(hurt.x - attacker.x < 13);
  assert.equal(attacker.pose, 'attack');
  assert.equal(impact.impactX, hurt.x - 2);
  assert.equal(hurt.pose, 'hurt');
  assert.equal(hurt.aura, false);
  assert.equal(hurt.resources.hp, DUEL_MAX_HP - 3);
  assert.equal(hurt.resources.energy, charging.resources.energy);
  const recoil = stageScene(actors, record, 'recoil').fighters[1];
  assert.ok(recoil.x > hurt.x);
});

test('guard braces at contact while dodge opens space and a heavy strike misses', () => {
  const actors = fighters();
  const guard = stageScene(actors, resolveDuelRound(1, actors, { left: 'heavy', right: 'guard' }), 'impact');
  const dodge = stageScene(actors, resolveDuelRound(1, actors, { left: 'heavy', right: 'dodge' }), 'impact');
  assert.equal(guard.effect.type, 'guard');
  assert.equal(guard.fighters[1].pose, 'guard');
  assert.equal(guard.fighters[1].damage, 2);
  assert.equal(dodge.effect.type, 'dodge');
  assert.equal(dodge.fighters[1].pose, 'dodge');
  assert.equal(dodge.fighters[1].damage, 0);
  assert.ok(dodge.fighters[1].x - dodge.fighters[0].x > guard.fighters[1].x - guard.fighters[0].x);
});

test('both fighters strike and take their damage on the same beat, then remain down on a double knockout', () => {
  const actors = fighters(3);
  const record = resolveDuelRound(6, actors, { left: 'strike', right: 'strike' });
  const scene = stageScene(actors, record, 'impact');
  assert.equal(scene.effect.type, 'clash');
  assert.equal(scene.impactX, 50);
  assert.deepEqual(scene.fighters.map(({ pose, resources }) => [pose, resources.hp]), [['attack', 0], ['attack', 0]]);
  assert.deepEqual(stageScene(actors, record, 'recoil').fighters.map(({ pose }) => pose), ['down', 'down']);
  assert.deepEqual(stageScene(actors, record, 'done').fighters.map(({ pose }) => pose), ['down', 'down']);
});

function classFighters(left, right) {
  return [left, right].map((classId, index) => ({
    id: index ? 'right' : 'left', name: duelClass(classId).name, classId, hp: duelClass(classId).hp, energy: 4
  }));
}

test('sword sweeps aside a quick attack before thrusting, with damage only at the counter', () => {
  const actors = classFighters('swordsman', 'staff');
  const record = resolveDuelRound(1, actors, { left: 'special', right: 'strike' });
  const parry = stageScene(actors, record, 'parry');
  assert.deepEqual(parry.fighters.map(({ pose, resources, damage }) => [pose, resources.hp, damage]), [
    ['specialContact', actors[0].hp, 0], ['attack', actors[1].hp, 0]
  ]);
  const impact = stageScene(actors, record, 'impact');
  assert.equal(impact.effect.type, 'counter');
  assert.equal(impact.effect.technique, 'swordsman');
  const counterDamage = duelClass('swordsman').special.damage;
  assert.deepEqual(impact.fighters.map(({ pose, resources, damage }) => [pose, resources.hp, damage]), [
    ['specialStrike', actors[0].hp, 0], ['hurt', actors[1].hp - counterDamage, counterDamage]
  ]);
  assert.ok(impact.fighters[1].x > parry.fighters[1].x);
  assert.ok(impact.fighters[0].x < impact.impactX && impact.impactX < impact.fighters[1].x);
});

test('staff braces against an incoming blade skill, then sweeps the attacker away on its own timing', () => {
  const actors = classFighters('blade', 'staff');
  const record = resolveDuelRound(1, actors, { left: 'special', right: 'special' });
  const parry = stageScene(actors, record, 'parry');
  const impact = stageScene(actors, record, 'impact');
  assert.equal(impact.effect.technique, 'staff');
  assert.equal(parry.fighters[0].pose, 'specialContact');
  assert.equal(parry.fighters[1].pose, 'specialContact');
  assert.deepEqual(parry.fighters.map(({ damage }) => damage), [0, 0]);
  assert.equal(impact.fighters[0].pose, 'hurt');
  assert.equal(impact.fighters[0].resources.hp, actors[0].hp - 3);
  assert.equal(impact.fighters[1].pose, 'specialStrike');
  assert.equal(impact.fighters[1].resources.hp, actors[1].hp);
  assert.ok(impact.fighters[0].x < parry.fighters[0].x);

  const sword = classFighters('swordsman', 'staff');
  const swordRecord = resolveDuelRound(1, sword, { left: 'special', right: 'strike' });
  assert.ok(beatsForTurn(actors, record).find(beat => beat.phase === 'parry').at
    > beatsForTurn(sword, swordRecord).find(beat => beat.phase === 'parry').at);
});

test('blade uses a separate approach pose, chips guard on impact, and shows no damage when evaded', () => {
  const actors = classFighters('blade', 'swordsman');
  const guarded = resolveDuelRound(1, actors, { left: 'special', right: 'guard' });
  const contact = stageScene(actors, guarded, 'contact');
  assert.equal(contact.fighters[0].pose, 'specialContact');
  assert.equal(contact.fighters[1].resources.hp, actors[1].hp);
  const impact = stageScene(actors, guarded, 'impact');
  assert.equal(impact.effect.type, 'guard');
  assert.equal(impact.effect.move, 'special');
  assert.equal(impact.fighters[0].pose, 'specialStrike');
  assert.equal(impact.fighters[1].damage, 4);
  const normalGuard = resolveDuelRound(1, actors, { left: 'heavy', right: 'guard' });
  assert.ok(stageScene(actors, guarded, 'recoil').fighters[1].x > stageScene(actors, normalGuard, 'recoil').fighters[1].x);

  const dodged = stageScene(actors, resolveDuelRound(1, actors, { left: 'special', right: 'dodge' }), 'impact');
  assert.equal(dodged.effect.type, 'dodge');
  assert.equal(dodged.fighters[1].pose, 'dodge');
  assert.equal(dodged.fighters[1].damage, 0);
  assert.ok(dodged.fighters[1].x > impact.fighters[1].x);
});

test('unsuccessful counter never gets a false contact or damage animation', () => {
  const actors = classFighters('swordsman', 'blade');
  const missed = resolveDuelRound(1, actors, { left: 'special', right: 'charge' });
  const impact = stageScene(actors, missed, 'impact');
  assert.equal(impact.effect.type, 'special-miss');
  assert.deepEqual(impact.fighters.map(({ damage }) => damage), [0, 0]);
  assert.equal(impact.fighters[0].pose, 'specialRecover');
  assert.equal(beatsForTurn(actors, missed).some(beat => beat.phase === 'parry'), false);

  const wrongRead = stageScene(actors, resolveDuelRound(1, actors, { left: 'special', right: 'heavy' }), 'impact');
  assert.equal(wrongRead.effect.type, 'hit');
  assert.deepEqual(wrongRead.fighters.map(({ pose }) => pose), ['hurt', 'heavy']);
});

test('ordinary exchanges use distinct anticipation, weapon travel, recoil and recovery frames', () => {
  const actors = classFighters('swordsman', 'blade');
  const record = resolveDuelRound(22, actors, { left: 'strike', right: 'charge' });
  const beats = beatsForTurn(actors, record);
  const at = phase => stageScene(actors, record, beats.find(beat => beat.phase === phase));
  assert.deepEqual(['windup', 'prepare', 'commit', 'impact', 'follow', 'settle'].map(phase => at(phase).fighters[0].pose),
    ['windup', 'step', 'strikeStart', 'attack', 'strikeFollow', 'strikeExit']);
  assert.deepEqual(['prepare', 'commit', 'impact', 'follow', 'settle'].map(phase => at(phase).fighters[1].pose),
    ['chargeGather', 'chargePeak', 'hurt', 'hurtBuckle', 'hurtRecover']);
  assert.equal(at('commit').hadImpact, false);
  assert.equal(at('commit').fighters[1].resources.hp, actors[1].hp);
  assert.equal(at('follow').hadImpact, true);
  assert.equal(at('follow').fighters[1].resources.hp, actors[1].hp - 4);

  const blocked = resolveDuelRound(22, actors, { left: 'heavy', right: 'guard' });
  assert.deepEqual(beatsForTurn(actors, blocked).slice(1, 5).map(beat => stageScene(actors, blocked, beat).fighters[0].pose),
    ['heavyCoil', 'heavyLift', 'heavy', 'heavyDrive']);
  const evasive = resolveDuelRound(22, actors, { left: 'heavy', right: 'dodge' });
  assert.equal(stageScene(actors, evasive, beats[1]).fighters[1].pose, 'dodgeSlip');
});

test('special release before a counter impact preserves both resource bars and holds the contact', () => {
  const actors = classFighters('swordsman', 'staff');
  const record = resolveDuelRound(12, actors, { left: 'special', right: 'strike' });
  const beats = beatsForTurn(actors, record);
  const beatOf = phase => beats.find(beat => beat.phase === phase);
  const at = phase => stageScene(actors, record, beatOf(phase));
  assert.deepEqual(['prepare', 'commit', 'releaseStrike', 'follow', 'settle', 'release'].map(phase => at(phase).fighters[0].pose),
    ['specialPrep', 'specialSet', 'specialRelease', 'specialConnect', 'specialDrag', 'specialExit']);
  assert.deepEqual(at('releaseStrike').fighters.map(({ resources }) => resources), record.before);
  assert.deepEqual(at('impact').fighters.map(({ resources }) => resources), record.after);
  assert.ok(beatOf('releaseStrike').at - beatOf('parry').at >= 170);
  assert.ok(beatOf('follow').at - beatOf('impact').at >= 170);
});

test('camera emphasizes both counter contacts and returns wide without changing reduced-motion playback', () => {
  const actors = classFighters('staff', 'blade');
  const counter = resolveDuelRound(104, actors, { left: 'special', right: 'special' });
  const contactX = stageScene(actors, counter, 'impact').impactX;
  assert.equal(stageCamera(counter, 'windup', contactX).closeup, false);
  assert.equal(stageCamera(counter, 'parry', contactX).closeup, true);
  assert.equal(stageCamera(counter, 'impact', contactX).closeup, true);
  assert.equal(stageCamera(counter, 'settle', contactX).closeup, false);
  assert.equal(stageCamera(counter, 'parry', contactX, true), null);

  const quiet = resolveDuelRound(104, actors, { left: 'special', right: 'guard' });
  assert.equal(stageCamera(quiet, 'impact', 50), null);
  const guardBreak = resolveDuelRound(104, actors, { left: 'guard', right: 'special' });
  assert.equal(stageCamera(guardBreak, 'contact', 20).closeup, false);
  assert.deepEqual(stageCamera(guardBreak, 'impact', 20), { closeup: true, focusX: 26 });
});

test('cinematic presentation favors the resolved counter and still supports a manual full-screen replay', () => {
  const actors = classFighters('blade', 'staff');
  const counter = resolveDuelRound(104, actors, { left: 'special', right: 'special' });
  assert.deepEqual(stagePresentation(actors, counter), {
    title: '回龙棍', label: '棍师', subtitle: '棍师', role: 'staff', type: 'counter', knockout: false, round: 104, side: 'right'
  });
  const quiet = resolveDuelRound(104, actors, { left: 'guard', right: 'charge' });
  assert.equal(stagePresentation(actors, quiet), null);
  assert.equal(stagePresentation(actors, counter, 'embedded'), null);
  assert.equal(stagePresentation(actors, quiet, 'fullscreen').title, '交手回放');
});

test('cinematic title tracks the final blow and does not credit a missed technique for the knockout', () => {
  const actors = classFighters('swordsman', 'blade');
  actors[0].hp = 2;
  const finalTurn = resolveDuelRound(19, actors, { left: 'special', right: 'heavy' });
  const cue = stagePresentation(actors, finalTurn);
  assert.equal(cue.title, '决胜一击');
  assert.equal(cue.role, 'blade');
  assert.equal(cue.side, 'right');
  assert.equal(cue.knockout, true);
  const mutual = resolveDuelRound(19, fighters(2), { left: 'strike', right: 'strike' });
  assert.equal(stagePresentation(fighters(2), mutual).title, '最后交锋');
});
