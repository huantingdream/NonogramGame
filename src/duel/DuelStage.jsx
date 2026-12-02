import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DUEL_MAX_ENERGY, duelClass } from '../../shared/duel.js';
import { useScreen } from '../jianghu/useScreen.js';
import { beatsForTurn, beatsWithHitStop, exchangeCaption, stageCamera, stagePresentation, stageScene } from './choreography.js';
import DuelCinematic from './DuelCinematic.jsx';
import './duel-stage.css';

const atlasLayouts = [
  { atlas: 'base', columns: 4, rows: 3, poses: [
    'idleA', 'idleB', 'windup', 'attack', 'follow', 'guard', 'charge', 'hurt', 'recover', 'down', 'dodge', 'heavy'
  ] },
  { atlas: 'motion', columns: 4, rows: 4, poses: [
    'step', 'strikeStart', 'strikeFollow', 'strikeExit', 'heavyCoil', 'heavyLift', 'heavyDrive', 'heavyFinish',
    'guardRaise', 'guardBrace', 'guardRelease', 'dodgeSlip', 'chargeGather', 'chargePeak', 'hurtBuckle', 'hurtRecover'
  ] },
  { atlas: 'special', columns: 3, rows: 2, poses: [
    'specialReady', 'specialApproach', 'specialContact', 'specialStrike', 'specialFollow', 'specialRecover'
  ] },
  { atlas: 'special-motion', columns: 3, rows: 2, poses: [
    'specialPrep', 'specialSet', 'specialRelease', 'specialConnect', 'specialDrag', 'specialExit'
  ] }
];
const spriteFrames = Object.fromEntries(atlasLayouts.flatMap(({ atlas, columns, rows, poses }) => poses.map((pose, index) => [pose, {
  atlas, column: index % columns, row: Math.floor(index / columns), columns, rows
}])));
const fallbackPoses = {
  specialReady: 'windup', specialApproach: 'attack', specialContact: 'guard',
  specialStrike: 'heavy', specialFollow: 'follow', specialRecover: 'recover',
  specialPrep: 'specialReady', specialSet: 'specialApproach', specialRelease: 'specialContact',
  specialConnect: 'specialStrike', specialDrag: 'specialFollow', specialExit: 'specialRecover',
  step: 'windup', strikeStart: 'attack', strikeFollow: 'follow', strikeExit: 'recover',
  heavyCoil: 'windup', heavyLift: 'windup', heavyDrive: 'heavy', heavyFinish: 'follow',
  guardRaise: 'guard', guardBrace: 'guard', guardRelease: 'recover', dodgeSlip: 'dodge',
  chargeGather: 'charge', chargePeak: 'charge', hurtBuckle: 'hurt', hurtRecover: 'recover'
};
const eventLabels = {
  interrupt: '打断', clash: '交锋', hit: '命中', guard: '招架', dodge: '闪避',
  charge: '蓄力', miss: '错身', idle: '空过', counter: '反击', 'special-miss': '落空'
};
const sparks = [[-41,-21],[-22,-59],[12,-47],[52,-24],[34,5],[18,41],[-32,39],[-47,12]];
const contactEffects = new Set(['hit','interrupt','guard','dodge','clash','counter']);

function visibleRole(member, index) {
  if (member.hiddenClass) return null;
  return member.classId ?? (index === 0 ? 'swordsman' : 'staff');
}

function frameFor(pose, role, readyAtlases) {
  for (let next = pose; next; next = fallbackPoses[next]) {
    const frame = spriteFrames[next];
    if (frame && (frame.atlas === 'base' || readyAtlases.has(`${frame.atlas}-${role}`))) return frame;
  }
  return spriteFrames.idleA;
}

function Gauge({ member, resources, side }) {
  const { hp: classHp, name: roleName } = duelClass(member.classId);
  const maxHp = member.maxHp ?? classHp;
  const { hp: currentHp = maxHp, energy = 0 } = resources;
  const hp = Math.min(currentHp, maxHp);
  return <div className="duel-stage__gauge" data-side={side}>
    <div className="duel-stage__gauge-title">
      <div className="duel-stage__gauge-name">
        <strong title={member.name}>{member.name}</strong>
        {member.classId && !member.hiddenClass && <small>{roleName}</small>}
      </div>
      {member.hiddenClass ? <span className="duel-stage__hidden-label">待亮相</span>
        : <span><b data-current-hp={hp}>{hp}</b><small> / {maxHp}</small></span>}
    </div>
    {member.hiddenClass ? <div className="duel-stage__life duel-stage__life--veiled" aria-hidden="true"/> : <>
      <div className="duel-stage__life" role="meter" aria-label={`${member.name} 气血`} aria-valuenow={hp} aria-valuemin={0} aria-valuemax={maxHp}>
        <span style={{ width: `${hp / maxHp * 100}%` }}/>
      </div>
      <div className="duel-stage__energy" role="meter" aria-label={`${member.name} 劲力`} aria-valuenow={energy} aria-valuemin={0} aria-valuemax={DUEL_MAX_ENERGY}>
        <span>劲力</span>{Array.from({ length: DUEL_MAX_ENERGY }, (_, index) => <i key={index} data-filled={index < energy}/>)}
      </div>
    </>}
  </div>;
}

function Fighter({ actor, side, mirrorMatch }) {
  const { frame, mirrored, role } = actor;
  return <div className="duel-stage__stance" data-fighter={side} data-class={role ?? undefined} data-mirrored={mirrored || undefined}
    data-frame-atlas={frame.atlas} data-technique-frame={frame.atlas.startsWith('special') || undefined}
    data-mirror-match={mirrorMatch || undefined} data-pose={actor.pose} data-aura={actor.aura} data-dash={actor.dash}
    style={{ '--fighter-x': `${actor.x}%`, '--fighter-y': `${actor.y}px`, '--fighter-tilt': `${actor.tilt}deg`,
      '--frame-x': `${frame.column * 100 / (frame.columns - 1)}%`, '--frame-y': `${frame.row * 100 / (frame.rows - 1)}%`,
      '--atlas-width': `${frame.columns * 100}%`, '--atlas-height': `${frame.rows * 100}%` }}>
    {role ? <>
      <div className="duel-stage__shadow"/>
      <div className="duel-stage__trail"/>
      <div className="duel-stage__aura"/>
      <div className="duel-stage__sprite"/>
    </> : <div className="duel-stage__silhouette"><span>待</span></div>}
  </div>;
}

function Impact({ scene, members, parry }) {
  const { effect } = scene;
  const clashingBlade = effect?.type === 'clash' && scene.bladeSpecial
    ? scene.fighters.find(fighter => fighter.pose === 'specialStrike')?.id : null;
  const origin = clashingBlade ?? (effect && (effect.type === 'guard' || effect.type === 'dodge' ? effect.targetId : effect.actorId));
  const direction = origin === members[1]?.id ? 'right' : 'left';
  const weapon = members.find(member => member.id === origin)?.classId;
  const showFlash = contactEffects.has(effect?.type) && (effect.type !== 'guard' || Boolean(effect.targetId));
  const technique = effect?.type === 'counter' ? effect.technique
    : clashingBlade || effect?.technique === 'blade' ? 'blade' : null;
  return <>
    {showFlash && <div className="duel-stage__effect" data-effect={parry ? 'parry' : effect.type} data-direction={direction} data-weapon={weapon}
      data-technique={technique ?? undefined} data-heavy={effect.move === 'heavy'} style={{ '--impact-x': `${scene.impactX}%` }}>
      <i className="duel-stage__flash"/><i className="duel-stage__slash"/><i className="duel-stage__slash duel-stage__slash--second"/>
      {(effect.type === 'interrupt' || (technique === 'blade' && effect.type === 'guard')) && <i className="duel-stage__rupture"/>}
      {sparks.map(([x, y], index) => <i className="duel-stage__spark" key={index} style={{ '--spark-x': `${x}px`, '--spark-y': `${y}px`, '--spark-angle': `${Math.atan2(y, x)}rad` }}/>) }
    </div>}
    {scene.fighters.filter(actor => actor.damage > 0).map(actor => <div className="duel-stage__damage" key={actor.id} style={{ '--damage-x': `${actor.x}%` }}>−{actor.damage}</div>)}
  </>;
}

function ArenaViewport({ arena, frame, damage, onReady }) {
  const viewport = useRef(null);
  useLayoutEffect(() => arena?.attach(viewport.current, onReady), [arena, onReady]);
  useLayoutEffect(() => { arena?.update(frame); }, [arena, frame]);

  return <div ref={viewport} className="duel-stage__three" aria-hidden="true">
    {damage?.fighters.map((actor, index) => actor.damage > 0 &&
      <div className="duel-stage__damage" data-arena-damage={index} key={actor.id}>−{actor.damage}</div>)}
  </div>;
}

function FightView({ members, round, turn, sequence, running, presentation, onComplete, onSkip, readyAtlases, reduced, arena }) {
  const [beat, setBeat] = useState(presentation ? -1 : 0);
  const [threeReady, setThreeReady] = useState(false);
  const complete = useRef(false);
  const callbacks = useRef({ onComplete, onSkip });
  callbacks.current = { onComplete, onSkip };
  const poses = beatsForTurn(members, turn);
  const beats = useMemo(() => beatsWithHitStop(poses, turn), [poses, turn]);
  const settled = turn && (!running || reduced);
  const selected = settled ? beats.at(-1) : beats[Math.max(beat, 0)];
  const phase = turn ? selected.phase : 'idle';
  const displayRound = turn?.round ?? round;
  const intro = presentation ? 340 : 0;
  const hold = presentation ? (presentation.knockout ? 450 : 180) : 0;
  const finish = useCallback(skipped => {
    if (complete.current) return;
    complete.current = true;
    const callback = skipped ? callbacks.current.onSkip ?? callbacks.current.onComplete : callbacks.current.onComplete;
    callback?.(sequence);
  }, [sequence]);

  useEffect(() => {
    if (!turn || !running || complete.current) return;
    if (reduced) {
      const timer = setTimeout(() => finish(false), 0);
      return () => clearTimeout(timer);
    }
    const timers = beats.map(({ at }, index) => setTimeout(() => setBeat(index), intro + at));
    timers.push(setTimeout(() => finish(false), intro + beats.at(-1).at + hold));
    return () => timers.forEach(clearTimeout);
  }, [beats, finish, hold, intro, reduced, running, turn]);

  const scene = stageScene(members, turn, turn ? selected : 'idle');
  const parry = phase === 'parry';
  const impactScene = turn && (phase === 'impact' ? scene : stageScene(members, turn, 'impact'));
  const impact = !reduced && (parry || (scene.hadImpact && phase !== 'done')) ? (parry ? scene : impactScene) : null;
  const camera = stageCamera(turn, phase, impactScene?.impactX, reduced);
  const caption = scene.hadImpact ? exchangeCaption(scene.effect, members, turn.exchanges) : '';
  const mirrorMatch = Boolean(members[0]?.classId && members[0].classId === members[1]?.classId && !members.some(member => member.hiddenClass));
  const actors = scene.fighters.map((actor, index) => {
    const role = visibleRole(members[index], index);
    const side = index === 0 ? 'left' : 'right';
    const frame = frameFor(actor.pose, role, readyAtlases);
    const originalFacing = role === 'staff' && frame.atlas === 'base' ? 'left' : 'right';
    return { ...actor, role, frame, mirrored: Boolean(role && originalFacing === side) };
  });
  const hitStop = reduced ? 0 : selected.hitStop ?? 0;
  const arenaFrame = { actors, turn, phase: presentation && beat === -1 ? 'intro' : phase, sequence, duration: selected.motion, hitStop,
    effect: scene.effect, impactX: impactScene?.impactX ?? 50, parryX: parry ? scene.impactX : null, closeup: camera?.closeup,
    reduced, mirrorMatch, cinematic: Boolean(presentation) };
  const stage = <section className="duel-stage" aria-label="切磋演武场" data-renderer={threeReady ? 'three' : 'fallback'}
    data-phase={phase} data-hit-stop={hitStop || undefined} data-duel-event={scene.hadImpact ? scene.effect?.type : undefined}
    data-duel-contact={parry ? 'parry' : undefined} data-closeup={camera?.closeup || undefined} data-cinematic={Boolean(presentation) || undefined}
    style={{ '--beat-duration': `${selected.motion}ms`, '--camera-focus-x': `${camera?.focusX ?? 50}%`,
      '--camera-focus-offset': ((camera?.focusX ?? 50) - 50) / 100,
      '--round-width': `${1 + String(displayRound).length * .66}em` }}>
    <ArenaViewport arena={arena} frame={arenaFrame} damage={impact} onReady={setThreeReady}/>
    <div className="duel-stage__camera" aria-hidden="true">
      <div className="duel-stage__background"/>
      <div className="duel-stage__world">
        {actors.map((actor, index) => <Fighter key={actor.id} actor={actor}
          side={index === 0 ? 'left' : 'right'} mirrorMatch={mirrorMatch}/>)}
        {impact && <Impact key={parry ? 'parry' : 'hit'} scene={impact} members={members} parry={parry}/>}
      </div>
    </div>
    <div className="duel-stage__hud">
      {members[0] && <Gauge member={members[0]} resources={scene.fighters[0].resources} side="left"/>}
      {displayRound > 0 && <div className="duel-stage__round" aria-label={`第 ${displayRound} 回合`} title={`第 ${displayRound} 回合`}>
        <span>回合</span><b>{displayRound}</b></div>}
      {members[1] && <Gauge member={members[1]} resources={scene.fighters[1].resources} side="right"/>}
    </div>
    <div className="duel-stage__report" role="status">
      {caption ? <><b>{eventLabels[scene.effect.type]}</b><span>{caption}</span></> : parry && <b>卸招</b>}
    </div>
  </section>;
  return presentation ? <>
    <div className="duel-stage-placeholder" aria-hidden="true"/>
    <DuelCinematic presentation={presentation} phase={beat === -1 ? 'intro' : phase} onSkip={() => finish(true)}>
      {stage}
    </DuelCinematic>
  </> : stage;
}

export function supportsDuelCinematic() {
  return typeof globalThis.HTMLDialogElement?.prototype?.showModal === 'function';
}

export default function DuelStage({ fighters = [], replay = null, onComplete, onSkip, round = 0, specialsEnabled = true }) {
  const reduced = useScreen('(prefers-reduced-motion: reduce)');
  const [readyAtlases, setReadyAtlases] = useState(() => new Set());
  const [arena, setArena] = useState(null);
  useEffect(() => {
    let active = true;
    let renderer;
    import('./arena-renderer.js').then(({ createDuelArena }) => {
      if (!active) return;
      renderer = createDuelArena();
      if (renderer) setArena(renderer);
    }).catch(() => { /* The stage already renders its illustrated fallback. */ });
    return () => {
      active = false;
      renderer?.dispose();
    };
  }, []);
  const key = replay ? `replay-${replay.sequence}-${replay.turn.round}` : 'live';
  const running = Boolean(replay && replay.running !== false);
  const nativeModal = supportsDuelCinematic();
  const presentation = running && !reduced && nativeModal ? stagePresentation(fighters, replay.turn, replay.presentation) : null;
  const assetIds = new Set();
  if (!reduced) fighters.forEach((member, index) => {
    const role = visibleRole(member, index);
    if (!role) return;
    assetIds.add(`motion-${role}`);
    if (nativeModal && member.classId) assetIds.add(`cinematic-${role}`);
    if (specialsEnabled && duelClass(member.classId).special) {
      assetIds.add(`special-${role}`);
      assetIds.add(`special-motion-${role}`);
    }
  });
  return <>
    {[...assetIds].map(id => <img key={id} hidden aria-hidden="true" alt="" width="1" height="1" decoding="async" fetchPriority="low"
      src={`/assets/duel/${id}.webp`} onLoad={() => setReadyAtlases(current => current.has(id) ? current : new Set([...current, id]))}/>)}
    <FightView key={key} members={fighters} round={round} turn={replay?.turn} sequence={replay?.sequence}
      running={running} presentation={presentation} onComplete={onComplete} onSkip={onSkip}
      readyAtlases={readyAtlases} reduced={reduced} arena={arena}/>
  </>;
}
