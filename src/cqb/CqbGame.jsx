import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TacticalMap from './TacticalMap.jsx';
import Timeline from './Timeline.jsx';
import CommandHud from './CommandHud.jsx';
import CommandIcon from './CommandIcon.jsx';
import RadialMenu from './RadialMenu.jsx';
import MapEditor from './MapEditor.jsx';
import { readCustomMaps, writeCustomMaps } from './map-editor.js';
import { commandOptions } from './command-options.js';
import { isFirearm } from './attack-geometry.js';
import { makeAttackPreview, replayEffects, visibleProjectiles } from './attack-visuals.js';
import {
  MAPS, LOADOUTS, TURN_SECONDS, MAX_FUSE,
  audibleSound, createMatch, compilePlan, coverOptions, specialTargets, visibilityFor, resolveRound
} from './engine.js';
import { durationOf } from './plan.js';
import { direction as angleTo, EPSILON, point } from './rules.js';
import { nearestRouteAttackStop, replaceWaitGap } from './timeline-edit.js';
import './cqb.css';

const EMPTY_DRAFT = { actions: [], edits: [] };
const TEAM_NAMES = ['青队', '橙队', '紫队', '金队', '蓝队', '红队'];
const PHASE_LABELS = { planning: '规划', replay: '回放', handoff: '交接' };
const slotValue = round => String(round).padStart(2, '0');
const unitName = (unit, mode) => mode === 'team' ? (TEAM_NAMES[unit.team] ?? unit.name) : unit.name;
const sameTile = (point, cell) => point?.x === cell.x && point?.y === cell.y;
const targetInstructions = {
  direction: '选取射击方向', landing: '选取投掷落点', attack: '选取攻击目标',
  special: '选取特殊移动的落点', cover: '选取相邻掩体',
};

const attackTargetMode = weapon => isFirearm(weapon) ? 'direction' : weapon === 'throwable' ? 'landing' : 'tile';

function attackChoice(order, mode) {
  if (mode === 'direction') return Number.isFinite(order?.direction) ? { direction: order.direction } : null;
  return order?.target ? { target: order.target } : null;
}

function withAttackChoice(order, mode, choice) {
  const { direction, target, targetMode, ...rest } = order;
  return { ...rest, ...choice, ...(mode === 'landing' ? { targetMode: mode } : {}) };
}

function replayUnits(frame, upcoming, time) {
  if (!upcoming || !frame) return frame?.units;
  const blend = Math.max(0, Math.min(1, (time - frame.time) / (upcoming.time - frame.time)));
  return frame.units.map(unit => {
    const next = upcoming.units.find(item => item.id === unit.id);
    if (!next || !unit.hp || !next.hp || (!unit.moving && !next.moving)) return unit;
    return {
      ...unit, x: unit.x + (next.x - unit.x) * blend, y: unit.y + (next.y - unit.y) * blend,
      elevation: (unit.elevation ?? 0) + ((next.elevation ?? 0) - (unit.elevation ?? 0)) * blend,
    };
  });
}

function Choice({ active, children, ...props }) {
  return <button type="button" className="cqb-choice" aria-pressed={active} {...props}>{children}</button>;
}

function TeamScore({ match, viewer }) {
  const opponents = match.units.filter(unit => unit.team !== viewer.team);
  const competition = match.mode === 'team' ? opponents[0] : [...opponents].sort((a, b) => (match.scores[b.team] ?? 0) - (match.scores[a.team] ?? 0))[0];
  const friendly = match.scores[viewer.team] ?? 0;
  const enemy = match.scores[competition?.team] ?? 0;
  const share = friendly + enemy ? friendly / (friendly + enemy) : 0.5;
  const label = `比分，${unitName(viewer, match.mode)} ${friendly} 分，${competition ? unitName(competition, match.mode) : '对手'} ${enemy} 分`;
  return <div className="cqb-score" role="img" title={label} aria-label={label}>
    <i/><span style={{ '--friendly-share': `${share * 100}%` }}/><i/>
  </div>;
}

function Setup({ settings, setSettings, maps, onStart, onEditor }) {
  const { mode, roundLimit, mapId, loadoutId, loadoutIds, humanCount } = settings;
  const [seat, setSeat] = useState(0);
  const activeSeat = Math.min(seat, humanCount - 1);
  const activeLoadout = loadoutIds[activeSeat] ?? loadoutId;
  const map = maps.find(item => item.id === mapId) ?? maps[0];
  const change = (field, value) => setSettings(current => ({ ...current, [field]: value }));
  const chooseLoadout = value => setSettings(current => {
    const nextLoadouts = [...current.loadoutIds];
    nextLoadouts[activeSeat] = value;
    return { ...current, loadoutIds: nextLoadouts };
  });
  return <main className="cqb-setup cqb-wrap">
    <div className="cqb-setup-hero">
      <TacticalMap key={map.id} map={map} disabled/>
      <div className="cqb-hero-copy">
        <p className="cqb-kicker">3D 回合战术</p>
        <h1>交界行动</h1>
        <p>部署小队，编排五秒行动，在室内外相连的场地同步交手。</p>
      </div>
      <div className="cqb-hero-location"><span>{map.name}</span><small>{map.width} × {map.height} 格</small><p>{map.description}</p></div>
    </div>
    <section className="cqb-config" aria-labelledby="cqb-config-title">
      <div className="cqb-panel-heading">
        <div><h2 id="cqb-config-title">设置对局</h2><p>电脑接管其余位置，同屏玩家轮流秘密规划。</p></div>
      </div>
      <div className="cqb-config-options">
        <fieldset><legend>交战模式</legend>
          <div className="cqb-choice-row">
            <Choice active={mode === 'team'} onClick={() => change('mode', 'team')}>分组对抗</Choice>
            <Choice active={mode === 'ffa'} onClick={() => change('mode', 'ffa')}>个人乱斗</Choice>
          </div>
        </fieldset>
        <fieldset><legend>回合上限</legend>
          <div className="cqb-choice-row">
            <Choice active={roundLimit === 10} onClick={() => change('roundLimit', 10)}>快局 · 10 回合</Choice>
            <Choice active={roundLimit === 30} onClick={() => change('roundLimit', 30)}>标准 · 30 回合</Choice>
          </div>
        </fieldset>
        <fieldset><legend>本地玩家</legend>
          <div className="cqb-choice-row">
            {[1, 2, 3, 4].map(count => <Choice key={count} active={humanCount === count} onClick={() => change('humanCount', count)}>{count} 人</Choice>)}
          </div>
        </fieldset>
        <fieldset><legend>地图</legend>
          <div className="cqb-choice-row">
            {maps.map(item => <Choice key={item.id} active={map.id === item.id} onClick={() => change('mapId', item.id)}>{item.name}</Choice>)}
          </div>
          <div className="cqb-setup-map-tools">
            <button type="button" className="cqb-text-button" onClick={() => onEditor()}>新建地图</button>
            <button type="button" className="cqb-text-button" onClick={() => onEditor(map)}>在编辑器打开</button>
          </div>
        </fieldset>
        <fieldset className="cqb-loadout-field"><legend>起始配装</legend>
          {humanCount > 1 && <div className="cqb-choice-row cqb-loadout-seats" role="group" aria-label="选择要配装的玩家">
            {Array.from({ length: humanCount }, (_, index) => <Choice key={index} active={activeSeat === index}
              onClick={() => setSeat(index)}>玩家 {index + 1}</Choice>)}
          </div>}
          <div className="cqb-loadouts">
            {LOADOUTS.map(item => <Choice key={item.id} active={activeLoadout === item.id} onClick={() => chooseLoadout(item.id)}>
              <b>{item.name}</b><small>{item.description}</small>
            </Choice>)}
          </div>
        </fieldset>
      </div>
      <button type="button" className="cqb-primary" data-testid="cqb-start" onClick={onStart}>部署 <span aria-hidden="true">↗</span></button>
    </section>
  </main>;
}

function PlayGuide() {
  return <details className="cqb-field-guide">
    <summary aria-label="操作说明" title="操作说明"><CommandIcon name="help"/></summary>
    <ul>
      <li>点击地面定终点，按住 Shift 点击可接着加途经点。</li>
      <li>右键路径或时间条打开行动菜单。点击待命区可插入行动，拖动可调整时机。</li>
      <li>枪械可用左右方向键调整瞄准，按住 Shift 微调。投掷物点选落点。</li>
      <li>按住鼠标中键旋转，WASD 在角色附近移动视角。用地图按钮回到角色。</li>
      <li>回放里的声波表示附近可听见的动静。最后看到的敌人位置保留两回合。</li>
    </ul>
  </details>;
}

function Result({ match, viewer, onRestart }) {
  const { outcome } = match;
  const teams = new Map(match.units.map(unit => [unit.team, unitName(unit, match.mode)]));
  const standings = [...teams].map(([team, name]) => ({ team, name, score: match.scores[team] ?? 0 }))
    .sort((a, b) => b.score - a.score);
  const title = outcome.tie ? '平局' : `${teams.get(outcome.winnerTeam) ?? viewer.name}获胜`;
  return <main className="cqb-wrap cqb-result">
    <p className="cqb-kicker">完成 {match.roundLimit} 回合</p>
    <h1>{title}</h1>
    <p>{match.map.name} · {match.mode === 'team' ? '分组对抗' : '个人乱斗'}</p>
    <ol>{standings.map(item => <li key={item.team}><span>{item.name}</span><strong>{item.score} 分</strong></li>)}</ol>
    <button type="button" className="cqb-primary" onClick={onRestart}>再开一局 <span aria-hidden="true">↗</span></button>
  </main>;
}

function ExitDialog({ onStay, onExit }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog className="cqb-modal" ref={dialog} aria-labelledby="cqb-exit-title"
    onCancel={event => { event.preventDefault(); onStay(); }}>
    <h2 id="cqb-exit-title">退出当前对局？</h2>
    <p>当前对局的回合进度将丢失。</p>
    <div className="cqb-choice-row"><button type="button" className="cqb-choice" autoFocus onClick={onStay}>继续对局</button><button type="button" className="cqb-primary" onClick={onExit}>退出对局</button></div>
  </dialog>;
}

function gearAt(viewer, plan, time) {
  const reached = plan.segments.filter(segment => !segment.invalid && segment.end <= time + 0.0001);
  const posture = reached.findLast(segment => segment.endStance || segment.type === 'stance');
  return {
    weapon: reached.findLast(segment => segment.type === 'switch')?.weapon ?? viewer.weapon,
    stance: posture?.endStance ?? posture?.stance ?? viewer.stance,
  };
}

function draftWithPendingAttack(draft, targeting, viewer) {
  if (targeting?.mode !== 'direction' && targeting?.mode !== 'landing') return draft;
  const { id, mode } = targeting;
  const fallback = mode === 'direction' ? { direction: viewer.facing } : { target: point(viewer) };
  return { ...draft, edits: draft.edits.map(order => order.id === id
    ? withAttackChoice(order, mode, attackChoice(order, mode) ?? fallback) : order) };
}

function soundCuesAt(replay, frame, viewerId, map, time) {
  if (!frame) return [];
  const cues = new Map();
  for (const event of replay.events) {
    const age = time - event.time;
    if (event.type !== 'sound' || age < 0 || age > 0.8) continue;
    const listener = replay.frames.findLast(item => item.time <= event.time + 0.001)?.units.find(unit => unit.id === viewerId);
    const cue = audibleSound(map, listener, event);
    if (!cue) continue;
    cues.set(cue.id, { ...cue, age, kind: event.sound, strength: event.sound === 'step' ? 0.6 : 1 });
  }
  return [...cues.values()];
}

export default function CqbGame() {
  const [settings, setSettings] = useState({ mode: 'team', roundLimit: 10, humanCount: 1, mapId: MAPS[0].id, loadoutId: LOADOUTS[0].id, loadoutIds: [] });
  const [customMaps, setCustomMaps] = useState(() => readCustomMaps());
  const [editor, setEditor] = useState(null);
  const [match, setMatch] = useState(null);
  const [phase, setPhase] = useState('planning');
  const [activeId, setActiveId] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [timelinePreview, setTimelinePreview] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [menu, setMenu] = useState(null);
  const [targeting, setTargeting] = useState(null);
  const [aimInput, setAimInput] = useState(null);
  const [fuse, setFuse] = useState(0);
  const [replay, setReplay] = useState(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [handoff, setHandoff] = useState(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const serial = useRef(0);
  const timer = useRef(0);
  const menuTrigger = useRef(null);

  const maps = useMemo(() => [...MAPS, ...customMaps], [customMaps]);
  const draft = timelinePreview?.draft ?? drafts[activeId] ?? EMPTY_DRAFT;
  const viewer = match?.units.find(unit => unit.id === activeId) ?? match?.units[0];
  const plan = useMemo(() => match && viewer
    ? compilePlan(match, viewer.id, draftWithPendingAttack(draft, targeting, viewer)) : null, [match, viewer, draft, targeting]);
  const baseView = useMemo(() => match && viewer ? visibilityFor(match, viewer.id) : null, [match, viewer]);
  const isReplay = phase === 'replay';
  const planning = Boolean(match && !match.outcome && phase === 'planning');
  const playingField = Boolean(match && !match.outcome && phase !== 'handoff');
  const frameIndex = isReplay && replay ? replay.frames.findLastIndex(item => item.time <= time + 0.001) : -1;
  const frame = replay?.frames[frameIndex];
  const view = frame?.views?.[viewer?.id] ?? baseView;
  const visibleUnits = (replayUnits(frame, replay?.frames[frameIndex + 1], time) ?? match?.units ?? [])
    .filter(unit => unit.id === viewer?.id || (view?.visibleIds ?? []).includes(unit.id));
  const visibleCells = useMemo(() => view?.tiles ? new Set(view.tiles) : undefined, [view]);
  const effects = isReplay && viewer && replay ? replayEffects(replay, viewer.id, frame, time)
    : visibleProjectiles(match?.projectiles, baseView, 0);
  const soundCues = viewer && replay ? soundCuesAt(replay, frame, viewer.id, match.map, time) : [];
  const path = useMemo(() => {
    if (!plan || !planning) return [];
    const marked = new Set(draft.actions.flatMap(action => [action, ...(action.waypoints ?? [])])
      .filter(tile => Number.isInteger(tile.x)).map(tile => `${tile.x},${tile.y}`));
    return plan.path.filter(tile => tile.reachable).map(tile => ({ ...tile, waypoint: marked.has(`${tile.x},${tile.y}`) }));
  }, [draft, plan, planning]);
  const pathAttacks = useMemo(() => planning ? plan.segments.flatMap(segment => (segment.attacks ?? []).map(attack => ({
    ...attack,
    points: [attack.from, ...segment.path.filter(tile => tile.reachable && tile.end > attack.start && tile.end < attack.end), attack.to]
  }))) : [], [plan, planning]);
  const selected = draft.edits.find(edit => edit.id === menu?.selectedId);
  const menuGear = menu && plan ? gearAt(viewer, plan, menu.at) : null;
  const menuEntries = menu ? commandOptions(menu.level, {
    ...menuGear, equipment: menu.equipment, selected, selectedRoute: menu.anchor?.actionId ?? menu.routeId,
    routeContext: menu.routeContext,
  }) : [];
  const activeAttack = planning
    ? plan.entries.find(entry => entry.id === (targeting?.id ?? selectedId) && entry.type === 'attack') : null;
  const targetMode = targeting ? targeting.mode ?? 'tile' : undefined;
  const aimMode = targetMode === 'direction' || targetMode === 'landing';
  const attackWeapon = activeAttack?.weapon ?? targeting?.weapon;
  const previewChoice = targeting ? aimInput : activeAttack && attackChoice(activeAttack, attackTargetMode(attackWeapon));
  const attackOrigin = activeAttack && (activeAttack.origin
    ?? plan.path.findLast(step => step.reachable && step.end <= activeAttack.start + EPSILON) ?? viewer);
  const attackPreview = previewChoice && attackOrigin && (!activeAttack.invalid || aimMode)
    ? makeAttackPreview(match.map, { ...viewer, ...point(attackOrigin), stance: activeAttack.stance ?? gearAt(viewer, plan, activeAttack.start).stance },
      { ...activeAttack, ...previewChoice, weapon: attackWeapon }) : null;
  const nextId = () => String(++serial.current);

  useEffect(() => {
    if (!playing || !isReplay) return;
    let request;
    let previous = performance.now();
    function tick(now) {
      timer.current = Math.min(TURN_SECONDS, timer.current + Math.min(0.08, (now - previous) / 1000));
      previous = now;
      setTime(timer.current);
      if (timer.current < TURN_SECONDS) request = requestAnimationFrame(tick);
      else setPlaying(false);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, isReplay]);

  const closeMenu = useCallback(() => {
    setMenu(null);
    menuTrigger.current?.focus({ preventScroll: true });
    menuTrigger.current = null;
  }, []);

  function updateDraft(update) {
    setDrafts(current => ({ ...current, [viewer.id]: update(current[viewer.id] ?? EMPTY_DRAFT) }));
  }

  function patchEdit(id, update) {
    updateDraft(current => ({
      ...current,
      edits: current.edits.map(edit => edit.id === id ? update(edit) : edit)
    }));
  }

  function removeEdit(id) {
    updateDraft(current => ({ ...current, edits: current.edits.filter(edit => edit.id !== id) }));
    if (selectedId === id) setSelectedId(null);
  }

  const cancelTarget = useCallback(() => {
    if (!targeting || !viewer) return;
    const { id, previous, inserting } = targeting;
    if (inserting) {
      setDrafts(current => {
        const active = current[viewer.id] ?? EMPTY_DRAFT;
        return {
          ...current,
          [viewer.id]: targeting.rollback ?? {
            ...active, edits: previous
              ? active.edits.map(edit => edit.id === id ? previous : edit)
              : active.edits.filter(edit => edit.id !== id),
          }
        };
      });
      setSelectedId(previous?.id ?? null);
    }
    setTargeting(null);
    setAimInput(null);
  }, [targeting, viewer]);

  useEffect(() => {
    if (!targeting) return;
    const handleEscape = event => { if (event.key === 'Escape' && !event.defaultPrevented) cancelTarget(); };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [targeting, cancelTarget]);

  function selectTime(at, editId) {
    setCursor(at);
    setSelectedId(editId ?? null);
  }

  function clearSelection() {
    selectTime(null);
    setTimelinePreview(null);
    setTargeting(null);
    setAimInput(null);
    closeMenu();
  }

  function openPlanner(unitId, shield) {
    clearSelection();
    setFuse(0);
    if (shield) {
      setHandoff({ id: unitId, phase: 'planning' });
      setPhase('handoff');
    } else {
      setActiveId(unitId);
      setPhase('planning');
    }
  }

  function start() {
    const map = maps.find(item => item.id === settings.mapId) ?? maps[0];
    const next = createMatch({ ...settings, map, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
    setMatch(next);
    setDrafts({});
    openPlanner(next.units.find(unit => unit.human)?.id ?? next.units[0].id, false);
  }

  function saveMap(map) {
    const next = [...customMaps.filter(item => item.id !== map.id), map];
    if (!writeCustomMaps(next)) return false;
    setCustomMaps(next);
    setSettings(current => ({ ...current, mapId: map.id }));
    setEditor(null);
    return true;
  }

  function deleteMap(id) {
    const next = customMaps.filter(item => item.id !== id);
    if (!writeCustomMaps(next)) return false;
    setCustomMaps(next);
    if (settings.mapId === id) setSettings(current => ({ ...current, mapId: MAPS[0].id }));
    setEditor(null);
    return true;
  }

  function selectTile(cell, gesture = {}) {
    if (!planning || timelinePreview) return;
    if (targeting) {
      if (targeting.cells && !targeting.cells.some(candidate => sameTile(candidate, cell))) return;
      confirmTarget({ target: point(cell) });
      return;
    }
    if (cell.type && cell.type !== 'floor') return;
    const lastMove = draft.actions.findLast(item => item.type === 'move');
    if ((!lastMove && sameTile(viewer, cell)) || sameTile(lastMove, cell)) return;
    const destination = { x: cell.x, y: cell.y };
    const routeId = lastMove?.id ?? nextId();
    updateDraft(current => {
      if (!lastMove) return { ...current, actions: [...current.actions, { id: routeId, type: 'move', ...destination, pace: 'alert' }] };
      const waypoints = lastMove.waypoints ?? [];
      return {
        ...current,
        actions: current.actions.map(action => action.id === routeId
          ? { ...action, ...destination, routePrefix: undefined, stepLimit: undefined,
            waypoints: gesture.shiftKey ? [...waypoints, { x: action.x, y: action.y }] : waypoints }
          : action)
      };
    });
    selectTime(null);
  }

  function beginTargeting(state, initialChoice) {
    setAimInput(initialChoice ?? (state.mode === 'direction' ? { direction: viewer.facing } : null));
    setTargeting(state);
  }

  function confirmTarget(choice = aimInput) {
    if (!targeting || !choice) return;
    patchEdit(targeting.id, edit => targeting.type === 'attack'
      ? { ...withAttackChoice(edit, targeting.mode, choice), ...(targeting.mode === 'landing' ? { fuse } : {}) }
      : { ...edit, ...choice });
    setTargeting(null);
    setAimInput(null);
  }

  function aimAt(position, confirm) {
    if (!aimMode || !attackOrigin) return;
    if (targetMode === 'direction' && Math.hypot(position.x - attackOrigin.x, position.y - attackOrigin.y) <= EPSILON) return;
    const choice = targetMode === 'direction' ? { direction: angleTo(attackOrigin, position) } : { target: point(position) };
    if (confirm) confirmTarget(choice);
    else setAimInput(current => current && (choice.target ? sameTile(current.target, choice.target) : current.direction === choice.direction)
      ? current : choice);
  }

  function rotateAim(delta) {
    setAimInput(current => {
      const angle = (current?.direction ?? viewer.facing) + delta;
      return { direction: Math.atan2(Math.sin(angle), Math.cos(angle)) };
    });
  }

  function openMenu(point, level = 'main', extra = {}) {
    if (!planning || targeting || timelinePreview) return;
    const at = Math.min(TURN_SECONDS, Math.max(0, point.at ?? plan.duration));
    menuTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectTime(at, point.selectedId);
    setMenu({
      x: point.x ?? window.innerWidth / 2,
      y: point.y ?? window.innerHeight / 2,
      level, at, anchor: point.anchor, routeId: point.routeId, selectedId: point.selectedId,
      waitWindow: point.waitWindow, routeContext: point.routeContext, ...extra,
    });
  }

  function pathContext(cell, gesture = {}) {
    if (!planning || targeting) return;
    const step = gesture.routeStep ?? path.findLast(tile => sameTile(tile, cell));
    const start = sameTile(viewer, cell) && plan.segments.find(segment => segment.routeId && segment.from);
    if (!step && !start) return;
    const routeId = step?.actionId ?? start?.routeId;
    const at = step ? step.time ?? step.end : start.start;
    const discrete = !step || step.fraction == null || step.fraction >= 0.96;
    const anchor = discrete ? { actionId: routeId, stepIndex: step?.stepIndex ?? -1 } : undefined;
    openMenu({
      x: gesture.clientX, y: gesture.clientY, at, anchor, routeId, routeContext: true,
    });
  }

  function hudMenu(event, level, extra) {
    const rect = event.currentTarget.getBoundingClientRect();
    const at = cursor ?? 0;
    const active = gearAt(viewer, plan, at);
    const currentEdit = draft.edits.find(edit => edit.id === selectedId);
    const matching = currentEdit?.type === (level === 'stance' ? 'stance' : 'switch');
    const section = level === 'equipment' && extra.equipment === active.weapon && !['primary', 'sidearm'].includes(active.weapon)
      ? 'attack' : level;
    openMenu({ x: rect.right, y: rect.top + rect.height / 2, at, selectedId: matching ? currentEdit.id : undefined },
      section, { ...extra, direct: true });
  }

  function targetOptions(entry) {
    const from = plan.segments.find(segment => segment.id === entry.id && segment.special)?.from
      ?? plan.path.findLast(tile => tile.reachable && tile.end <= menu.at + 0.0001) ?? viewer;
    if (entry.type === 'special') return specialTargets(match.map, from, entry.special);
    if (entry.type === 'cover' && entry.enabled) return coverOptions(match.map, from, menuGear.stance);
    return undefined;
  }

  function appendOrder(order, previous) {
    const id = previous?.id ?? nextId();
    const waitWindow = previous ? undefined : menu.waitWindow;
    const position = previous
      ? { at: previous.at, anchor: previous.anchor }
      : { at: waitWindow?.start ?? menu.at, anchor: menu.anchor };
    const entry = { id, ...position, ...order, independent: previous?.independent ?? Boolean(waitWindow) };
    if (entry.type === 'attack' && entry.style === 'quick') {
      if (previous?.routeAttack) entry.routeAttack = true;
      else if (menu.routeContext) {
        const move = plan.entries.find(item => item.id === menu.routeId && item.type === 'move');
        const stop = nearestRouteAttackStop(move, menu.at);
        if (stop) Object.assign(entry, stop, { routeAttack: true, independent: false });
      }
    } else if (previous?.routeAttack) {
      entry.anchor = undefined;
      entry.at = plan.entries.find(item => item.id === id)?.start ?? entry.at;
    }
    const weapon = entry.weapon ?? menuGear.weapon;
    const mode = entry.type === 'attack' ? attackTargetMode(weapon) : 'tile';
    const previousWeapon = previous && (plan.entries.find(item => item.id === previous.id)?.weapon ?? previous.weapon ?? menuGear.weapon);
    if (previous && (entry.type !== 'attack' || attackTargetMode(previousWeapon) === mode)) {
      Object.assign(entry, attackChoice(previous, mode));
    }
    const cells = targetOptions(entry);
    if (entry.target && cells && !cells.some(cell => sameTile(cell, entry.target))) delete entry.target;
    const needsTarget = (entry.type === 'attack' || (entry.type === 'special' && cells?.length > 0) || cells?.length > 1)
      && !attackChoice(entry, mode);
    if (mode === 'landing') {
      entry.targetMode = mode;
      entry.fuse = previous?.fuse ?? 0;
    }
    updateDraft(current => {
      if (waitWindow) return replaceWaitGap(current, plan.entries, waitWindow, entry, durationOf({ ...entry, weapon }));
      return { ...current, edits: previous
        ? current.edits.map(edit => edit.id === id ? entry : edit)
        : [...current.edits, entry] };
    });
    selectTime(entry.at, id);
    if (needsTarget) {
      setFuse(entry.fuse ?? 0);
      const waitEdit = waitWindow ? { gap: waitWindow, entries: plan.entries, order: entry, weapon } : null;
      beginTargeting({ id, type: entry.type, mode, weapon, inserting: true, previous, cells,
        waitEdit, rollback: waitEdit ? draft : undefined });
    }
    closeMenu();
  }

  function retargetAttack(id) {
    if (!planning || targeting || timelinePreview) return;
    const previous = draft.edits.find(item => item.id === id && item.type === 'attack');
    const entry = plan.entries.find(item => item.id === id);
    if (!previous || !entry) return;
    const weapon = entry.weapon ?? gearAt(viewer, plan, entry.start).weapon;
    const mode = attackTargetMode(weapon);
    selectTime(entry.start, id);
    setFuse(previous.fuse ?? 0);
    beginTargeting({ id, type: 'attack', mode, weapon, inserting: true, previous }, attackChoice(previous, mode));
    if (menu) closeMenu();
  }

  function chooseCommand(choice) {
    if (menu.level === 'main') {
      setMenu(current => ({ ...current, level: choice.id, title: choice.label }));
      return;
    }
    if (choice.id === 'clear') {
      updateDraft(() => EMPTY_DRAFT);
      clearSelection();
      return;
    }
    if (choice.id === 'remove') {
      if (selected) removeEdit(selected.id);
      else {
        const routeId = menu.anchor?.actionId ?? menu.routeId;
        updateDraft(current => ({
          actions: current.actions.filter(action => action.id !== routeId),
          edits: current.edits.filter(edit => edit.anchor?.actionId !== routeId),
        }));
      }
      closeMenu();
      return;
    }
    if (choice.id === 'retarget' && selected) {
      if (selected.type === 'attack') {
        retargetAttack(selected.id);
        return;
      }
      const cells = targetOptions(selected);
      if (cells?.length === 0) { closeMenu(); return; }
      beginTargeting({
        id: selected.id, type: selected.type, inserting: true, previous: selected,
        cells,
      });
      setFuse(selected.fuse ?? 0);
      closeMenu();
      return;
    }
    const operation = choice.order;
    appendOrder(operation, operation.type === selected?.type ? selected : null);
  }

  function commitTimelineEdit(result, id) {
    setTimelinePreview(null);
    updateDraft(() => result.draft);
    const updated = compilePlan(match, viewer.id, result.draft).entries.find(entry => entry.id === id);
    selectTime(updated?.start ?? result.at, id);
  }

  function submit() {
    if (!plan.valid || targeting || timelinePreview) return;
    const ready = { ...drafts, [viewer.id]: draft };
    const humans = match.units.filter(unit => unit.human && unit.hp > 0);
    const waiting = humans.find(unit => !ready[unit.id]);
    setDrafts(ready);
    if (waiting) {
      openPlanner(waiting.id, true);
      return;
    }
    const resolved = resolveRound(match, ready);
    setReplay(resolved);
    clearSelection();
    const first = humans[0];
    seek(0);
    if (first && first.id !== viewer.id) {
      setHandoff({ id: first.id, phase: 'replay' });
      setPhase('handoff');
    } else {
      setPhase('replay');
      setPlaying(true);
    }
  }

  function seek(value) {
    timer.current = value;
    setTime(value);
  }

  function finishReplay() {
    setPlaying(false);
    const humans = match.units.filter(unit => unit.human && unit.hp > 0);
    const nextViewer = humans[humans.findIndex(unit => unit.id === activeId) + 1];
    if (nextViewer) {
      setHandoff({ id: nextViewer.id, phase: 'replay' });
      setPhase('handoff');
      return;
    }
    const next = replay.next;
    setReplay(null);
    setDrafts({});
    setMatch(next);
    setPhase('planning');
    if (!next.outcome) {
      const nextId = next.units.find(unit => unit.human && unit.hp > 0)?.id ?? next.units[0].id;
      openPlanner(nextId, humans.length > 1 && nextId !== activeId);
    }
  }

  function acceptHandoff() {
    setActiveId(handoff.id);
    setPhase(handoff.phase);
    if (handoff.phase === 'replay') {
      seek(0);
      setPlaying(true);
    }
    setHandoff(null);
  }

  function reset() {
    setPlaying(false);
    setMatch(null);
    setReplay(null);
    setHandoff(null);
    setConfirmExit(false);
    clearSelection();
  }

  const selectedTarget = draft.edits.find(edit => edit.id === selectedId)?.target;
  const selectedEnd = plan?.entries.find(entry => entry.id === selectedId && !entry.invalid)?.end;
  const displayUnit = isReplay ? frame?.units.find(unit => unit.id === viewer.id) ?? viewer
    : plan && viewer ? { ...plan.end, ...gearAt(viewer, plan, selectedEnd ?? cursor ?? 0) } : viewer;

  return <div className={`cqb-app${playingField ? ' cqb-in-match' : ''}`}>
    <header className="cqb-site-header">
      <div className="cqb-wrap">
        <a href="/" className="cqb-home"><CommandIcon name="back"/>返回大厅</a>
        {playingField && <>
          <div className="cqb-field-round" title={`${PHASE_LABELS[phase]} · 第 ${match.round} 回合`}>
            <h1>{match.map.name}</h1>
            <strong className="cqb-sr" data-testid="cqb-round">{slotValue(match.round)} / {slotValue(match.roundLimit)}</strong>
            <i className="cqb-round-ring" aria-hidden="true" style={{ '--round-fill': `${match.round / match.roundLimit * 100}%` }}/>
          </div>
          <TeamScore match={match} viewer={viewer}/>
          <PlayGuide/>
        </>}
        {match && !match.outcome && <button type="button" className="cqb-icon-exit cqb-text-button" aria-label="退出对局" title="退出对局"
          onClick={() => setConfirmExit(true)}><CommandIcon name="close"/></button>}
      </div>
    </header>
    {!match && !editor && <Setup settings={settings} setSettings={setSettings} maps={maps} onStart={start} onEditor={map => setEditor({ map })}/>}
    {!match && editor && <MapEditor initialMap={editor.map} onSave={saveMap} onCancel={() => setEditor(null)}
      onDelete={customMaps.some(map => map.id === editor.map?.id) ? () => deleteMap(editor.map.id) : undefined}/>}
    {match?.outcome && <Result match={match} viewer={viewer} onRestart={reset}/>}
    {match && !match.outcome && phase === 'handoff' && <main className="cqb-wrap cqb-handoff">
      <div>
        <p className="cqb-kicker">回合 {slotValue(match.round)} · {PHASE_LABELS[handoff.phase]}</p>
        <h1>请交给{match.units.find(unit => unit.id === handoff.id)?.name}</h1>
        <button type="button" className="cqb-primary" onClick={acceptHandoff}>{handoff.phase === 'planning' ? '开始规划' : '查看回放'} <span aria-hidden="true">↗</span></button>
      </div>
    </main>}
    {playingField && <main className="cqb-command-field">
      <section className="cqb-field-map" aria-label="战术场地">
        <TacticalMap map={match.map} units={visibleUnits} selectedUnitId={viewer.id}
          visibleCells={visibleCells} memories={view?.memory} path={path} pathOrigin={viewer}
          pathAttacks={pathAttacks} target={attackPreview ? undefined : selectedTarget} effects={effects} soundCues={soundCues} time={time}
          targetTiles={targeting?.cells} targetMode={targetMode} attackPreview={attackPreview}
          attackLanding={attackPreview?.type === 'throw' ? previewChoice.target : undefined}
          onAttackAim={aimAt} onAimRotate={rotateAim} onAttackConfirm={() => confirmTarget()}
          onTileSelect={selectTile} onTileContext={pathContext} disabled={isReplay}
          freeCamera allowObstacles={targeting?.type === 'cover' || (targeting?.type === 'attack' && targetMode !== 'landing')}/>
      </section>
      <CommandHud unit={displayUnit} loadout={LOADOUTS.find(item => item.id === viewer.loadoutId)}
        planning={planning} onStance={event => hudMenu(event, 'stance', { title: '切换姿态' })}
        onEquipment={(event, equipment) => hudMenu(event, 'equipment', { equipment, title: '装备' })}/>
      {planning && targeting && <div className="cqb-target-toast" role="status">
        <span>{targetInstructions[targetMode] ?? targetInstructions[targeting.type]}</span>
        {targetMode === 'landing' && <label>预启动
          <input type="range" min="0" max={MAX_FUSE} step="0.1" value={fuse} aria-label="投掷物预启动时间"
            onChange={event => {
              const value = Number(event.target.value);
              setFuse(value);
              if (targeting.waitEdit) {
                const { gap, entries, order, weapon } = targeting.waitEdit;
                const entry = { ...order, fuse: value };
                updateDraft(() => replaceWaitGap(targeting.rollback, entries, gap, entry, durationOf({ ...entry, weapon })));
              } else if (targeting.inserting) patchEdit(targeting.id, edit => ({ ...edit, fuse: value }));
            }}/>
          <strong>{fuse.toFixed(1)} 秒</strong>
        </label>}
        {aimMode && <button type="button" className="cqb-hud-button cqb-target-confirm" disabled={!aimInput}
          onClick={() => confirmTarget()}>确认攻击</button>}
        <button type="button" className="cqb-hud-button" onClick={cancelTarget} aria-label="取消选取"><CommandIcon name="close"/></button>
      </div>}
      {planning && !targeting && plan.errors.length > 0 && <div className="cqb-plan-warning" role="status">{plan.errors[0]}</div>}
      <Timeline plan={plan} draft={draft} cursor={timelinePreview ? plan.entries.find(entry => entry.id === selectedId)?.start ?? timelinePreview.at : cursor}
        selectedId={selectedId} editingLocked={Boolean(targeting)}
        onSelect={selectTime} onContext={openMenu} onRetargetAttack={retargetAttack}
        onPreview={setTimelinePreview} onCommit={commitTimelineEdit} onSubmit={submit} canSubmit={plan.valid && !targeting && !timelinePreview}
        replay={isReplay} playing={playing} time={time} onSeek={seek} onFinish={finishReplay} onTogglePlay={() => setPlaying(value => !value)}/>
    </main>}
    {menu && menuEntries.length > 0 && <RadialMenu menu={menu} entries={menuEntries} onSelect={chooseCommand} onClose={closeMenu}
      onBack={menu.level !== 'main' && !menu.direct ? () => setMenu(current => ({ ...current, level: 'main', title: undefined })) : undefined}/>}
    {confirmExit && <ExitDialog onStay={() => setConfirmExit(false)} onExit={reset}/>}
  </div>;
}
