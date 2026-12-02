import { useEffect, useMemo, useRef, useState } from 'react';
import TacticalMap from './TacticalMap.jsx';
import Timeline, { actionLabel } from './Timeline.jsx';
import {
  MAPS, LOADOUTS, TURN_SECONDS, MAX_FUSE, PACES, STANCES, WEAPONS,
  createMatch, compilePlan, coverOptions, tileAt, visibilityFor, resolveRound
} from './engine.js';
import './cqb.css';

const EMPTY_ACTIONS = [];
const TEAM_NAMES = ['青队', '橙队', '紫队', '金队', '蓝队', '红队'];
const PHASE_LABELS = { planning: '规划', replay: '回放', handoff: '交接' };
const slotValue = round => String(round).padStart(2, '0');
const coordinate = (x, y) => `${String.fromCharCode(65 + x)}${String(y + 1).padStart(2, '0')}`;
const timeLabel = seconds => seconds.toFixed(1);
const unitName = (unit, mode) => mode === 'team' ? (TEAM_NAMES[unit.team] ?? unit.name) : unit.name;
const isObstacle = cell => ['wall', 'full', 'half'].includes(cell.type);
const getStanceName = stance => STANCES.find(item => item.id === stance)?.name ?? '站立';
const targetInstruction = context => context === 'next-move' ? '选择下一段移动的终点'
  : context === 'cover' ? '选择相邻的掩体'
  : context === 'path' ? '选择一格移动路径' : '在地图上选择攻击目标';

function replayUnits(frame, upcoming, time) {
  if (!upcoming || !frame) return frame?.units;
  const blend = Math.max(0, Math.min(1, (time - frame.time) / (upcoming.time - frame.time)));
  return frame.units.map(unit => {
    const next = upcoming.units.find(item => item.id === unit.id);
    if (!next || !unit.hp || !next.hp || (!unit.moving && !next.moving)) return unit;
    return { ...unit, x: unit.x + (next.x - unit.x) * blend, y: unit.y + (next.y - unit.y) * blend };
  });
}

function replayEffects(replay, viewerId, frame, time) {
  if (!frame) return [];
  return replay.events.flatMap(event => {
    const age = time - event.time;
    if (event.time > frame.time || age > (event.type === 'throw' ? event.flight + 0.20 : 0.42)) return [];
    const observed = replay.frames.findLast(item => item.time <= event.time + 0.001)?.views?.[viewerId];
    const sees = point => point && observed?.tiles.includes(`${Math.round(point.x)},${Math.round(point.y)}`);
    const sourceSeen = event.sourceId === viewerId || sees(event.from) || observed?.visibleIds.includes(event.sourceId);
    const targetSeen = event.targetId === viewerId || sees(event.to) || observed?.visibleIds.includes(event.targetId);
    if (sourceSeen && targetSeen) return [{ ...event, age }];
    if (event.sourceId === viewerId && ['attack', 'throw'].includes(event.type)) return [{ ...event, age }];
    if (targetSeen && ['hit', 'down', 'burst'].includes(event.type)) return [{ ...event, from: event.to, age }];
    return [];
  });
}

function Choice({ active, children, ...props }) {
  return <button type="button" className="cqb-choice" aria-pressed={active} {...props}>{children}</button>;
}

function TeamScore({ match, viewer }) {
  const opponents = match.units.filter(unit => unit.team !== viewer.team);
  const competition = match.mode === 'team' ? opponents[0] : [...opponents].sort((a, b) => (match.scores[b.team] ?? 0) - (match.scores[a.team] ?? 0))[0];
  return <div className="cqb-score" aria-label="比分">
    <span><i/>{unitName(viewer, match.mode)} <b>{match.scores[viewer.team] ?? 0}</b></span>
    <span aria-hidden="true" className="cqb-score-divider">/</span>
    <span>{competition ? <><b>{match.scores[competition.team] ?? 0}</b> {unitName(competition, match.mode)}<i/></> : '—'}</span>
  </div>;
}

function Setup({ settings, setSettings, onStart }) {
  const { mode, roundLimit, mapId, loadoutId, loadoutIds, humanCount } = settings;
  const [seat, setSeat] = useState(0);
  const activeSeat = Math.min(seat, humanCount - 1);
  const activeLoadout = loadoutIds[activeSeat] ?? loadoutId;
  const map = MAPS.find(item => item.id === mapId) ?? MAPS[0];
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
            {MAPS.map(item => <Choice key={item.id} active={map.id === item.id} onClick={() => change('mapId', item.id)}>{item.name}</Choice>)}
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
  return <details className="cqb-guide">
    <summary>操作与计分</summary>
    <ul>
      <li>点击空地规划移动。右键点路径，或先点「沿途快攻」，可添加移动中的快速攻击。</li>
      <li>拖动时间线上的快攻片段，或用方向键微调起始时间。行动耗时过长时，地图会保留未走完的路线。</li>
      <li>瞄准攻击需要保持原地，标准攻击需要先移动。切姿、切换装备和装填都会占用五秒时间线。</li>
      <li>掩体边可进入掩体，半掩只接受蹲姿。失去视野的对手以最后位置保留两个回合。</li>
      <li>每次击倒计一分，被击倒者下回合重新部署。到达回合上限后，得分最高者获胜。</li>
    </ul>
  </details>;
}

function Planner({
  map, plan, viewer, pace, setPace, selected, targeting, shortcut, setShortcut, fuse, setFuse,
  onAdd, onAttack, onPathAttack, onCover, onCancel, onAdjustAttack, onDeleteAttack, onSubmit, hint, memory, visibleEnemies
}) {
  const projected = plan.end ?? viewer;
  const movement = plan.segments.find(segment => segment.id === selected?.action?.id && segment.type === 'move');
  const canSprint = (movement?.stance ?? projected.stance) === 'stand';
  const stance = projected.stance;
  const held = projected.weapon ?? viewer.weapon;
  const melee = held === 'melee' && shortcut === 'held';
  const isThrow = held === 'throwable' || shortcut === 'throwable';
  const attackChoices = melee ? ['light', 'heavy'] : shortcut === 'held' ? ['quick', 'aimed', 'standard'] : ['quick'];
  const gearDisabled = shortcut === 'sidearm' && held !== 'primary';
  const reloadGear = WEAPONS.find(item => item.id === held);
  const loadout = LOADOUTS.find(item => item.id === viewer.loadoutId);
  const covers = coverOptions(map, projected, stance);
  return <aside className="cqb-intel" aria-label="行动规划">
    <div className="cqb-unit">
      <span className="cqb-unit-icon" aria-hidden="true">◇</span>
      <div><strong>{viewer.name}</strong><small>{loadout?.name} · {getStanceName(stance)} · 视距 {loadout?.range} 格</small></div>
      <div className="cqb-unit-health"><strong>{Math.ceil(viewer.hp)} <small>/ {viewer.maxHp}</small></strong><meter value={viewer.hp} max={viewer.maxHp}/></div>
    </div>
    <div className="cqb-intel-contact">
      <span>可见对手 <b>{visibleEnemies}</b></span>
      <span>最后接触 <b>{memory.length}</b></span>
    </div>
    <div className="cqb-controls">
      <fieldset>
        <legend>移动方式</legend>
        <div className="cqb-choice-row cqb-choice-row-four">
          {PACES.map(option => <Choice key={option.id} active={pace === option.id} disabled={option.id === 'sprint' && !canSprint} onClick={() => setPace(option.id)}>{option.name}</Choice>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>姿态与掩体</legend>
        <div className="cqb-choice-row cqb-choice-row-four">
          {STANCES.map(option => <Choice key={option.id} active={stance === option.id} onClick={() => onAdd({ type: 'stance', stance: option.id })}>{option.name}</Choice>)}
          <Choice active={Boolean(projected.cover)} disabled={!projected.cover && !covers.length}
            onClick={() => onCover(projected.cover, covers)}>{projected.cover ? '离开掩体' : '进入掩体'}</Choice>
        </div>
      </fieldset>
      <fieldset>
        <legend>切换装备</legend>
        <div className="cqb-choice-row cqb-choice-row-four">
          {WEAPONS.map(option => <Choice key={option.id} active={held === option.id} disabled={held === option.id} onClick={() => onAdd({ type: 'switch', weapon: option.id })}>
            {option.name}
            {option.id !== 'melee' && <small>{projected.ammo?.[option.id] ?? 0}</small>}
          </Choice>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>攻击</legend>
        <div className="cqb-choice-row cqb-shortcuts">
          <Choice active={shortcut === 'held'} onClick={() => setShortcut('held')}>当前装备</Choice>
          <Choice active={shortcut === 'sidearm'} disabled={held !== 'primary'} onClick={() => setShortcut('sidearm')}>快拔副武器</Choice>
          <Choice active={shortcut === 'throwable'} onClick={() => setShortcut('throwable')}>快抛</Choice>
        </div>
        {isThrow && <label className="cqb-fuse">
          <span>预启动 <b>{timeLabel(fuse)} 秒</b></span>
          <input type="range" min="0" max={MAX_FUSE} step="0.1" value={fuse} aria-label="投掷物预启动时间" onChange={event => setFuse(Number(event.target.value))}/>
        </label>}
        <div className="cqb-choice-row">
          {attackChoices.map(style => <Choice key={style} active={targeting?.style === style && !targeting?.moveId} disabled={gearDisabled || (style === 'standard' && !projected.moved) || (style === 'aimed' && projected.moved)} onClick={() => onAttack(style)}>{actionLabel({ type: 'attack', style })}</Choice>)}
          {!melee && <Choice active={targeting?.context === 'path'} disabled={!plan.path.length || gearDisabled} onClick={onPathAttack}>沿途快攻</Choice>}
          <Choice active={false} disabled={!reloadGear?.reload || projected.ammo[held] === reloadGear.magazine} onClick={() => onAdd({ type: 'reload' })}>装填</Choice>
        </div>
      </fieldset>
      {selected?.attack && !targeting && <div className="cqb-attack-detail">
        <div><strong>{selected.attack.weapon === 'throwable' ? '快抛' : '移动快攻'}</strong><small>目标 {coordinate(selected.attack.target.x, selected.attack.target.y)}</small></div>
        <button type="button" className="cqb-text-button" onClick={onAdjustAttack}>改目标</button>
        <button type="button" className="cqb-text-button" onClick={onDeleteAttack}>移除</button>
      </div>}
      {selected?.attack?.weapon === 'throwable' && !targeting && <label className="cqb-fuse">
        <span>片段预启动 <b>{timeLabel(selected.attack.fuse ?? 0)} 秒</b></span>
        <input type="range" min="0" max={MAX_FUSE} step="0.1" value={selected.attack.fuse ?? 0}
          aria-label="移动快抛片段预启动时间" onChange={event => onAdjustAttack(Number(event.target.value))}/>
      </label>}
      {targeting && <div className="cqb-target-prompt"><span>{targetInstruction(targeting.context)}</span><button type="button" className="cqb-text-button" onClick={onCancel}>取消</button></div>}
      {plan.segments.some(segment => segment.truncated) && <p className="cqb-hint">虚线路段超出回合时间，本回合只能走到实线终点。</p>}
      {hint && <p className="cqb-hint" role="status">{hint}</p>}
      {!!plan.errors?.length && <ul className="cqb-errors" aria-label="行动校验">{[...new Set(plan.errors)].map(message => <li key={message}>{message}</li>)}</ul>}
    </div>
    <div className="cqb-plan-commit">
      <button type="button" className="cqb-primary" data-testid="cqb-plan-submit" disabled={!plan.valid || Boolean(targeting)} onClick={onSubmit}>
        {plan.segments?.length ? '提交行动' : '本回合待命'} <span aria-hidden="true">↗</span>
      </button>
    </div>
  </aside>;
}

function ReplayPanel({ time, playing, setPlaying, seek, onFinish, viewer, frame }) {
  const current = frame?.units.find(unit => unit.id === viewer.id) ?? viewer;
  return <aside className="cqb-intel cqb-replay" aria-label="回放控制">
    <div className="cqb-unit">
      <span className="cqb-unit-icon" aria-hidden="true">▷</span>
      <div><strong>同步回放</strong><small>{viewer.name}的视角</small></div>
      <div className="cqb-unit-health"><strong>{Math.ceil(current.hp)} <small>/ {current.maxHp}</small></strong><meter value={current.hp} max={current.maxHp}/></div>
    </div>
    <div className="cqb-replay-controls">
      <label><span>播放进度 <b>{timeLabel(time)} 秒</b></span><input type="range" min="0" max={TURN_SECONDS} step="0.05" value={time} aria-label="回放进度"
        onChange={event => seek(Number(event.target.value))}/></label>
      <div className="cqb-choice-row">
        <button type="button" className="cqb-choice" onClick={() => setPlaying(value => !value)}>{playing ? '暂停' : '播放'}</button>
        <button type="button" className="cqb-choice" onClick={() => seek(0)}>重看</button>
      </div>
    </div>
    <div className="cqb-plan-commit"><button type="button" className="cqb-primary" data-testid="cqb-skip-replay" onClick={onFinish}>结束回放 <span aria-hidden="true">↗</span></button></div>
  </aside>;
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

export default function CqbGame() {
  const [settings, setSettings] = useState({ mode: 'team', roundLimit: 10, humanCount: 1, mapId: MAPS[0].id, loadoutId: LOADOUTS[0].id, loadoutIds: [] });
  const [match, setMatch] = useState(null);
  const [phase, setPhase] = useState('planning');
  const [activeId, setActiveId] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [pace, setPace] = useState('alert');
  const [shortcut, setShortcut] = useState('held');
  const [fuse, setFuse] = useState(0);
  const [select, setSelect] = useState(null);
  const [targeting, setTargeting] = useState(null);
  const [hint, setHint] = useState('');
  const [replay, setReplay] = useState(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [handoff, setHandoff] = useState(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const serial = useRef(0);
  const timer = useRef(0);
  const boardRef = useRef(null);
  const actions = drafts[activeId]?.actions ?? EMPTY_ACTIONS;
  const viewer = match?.units.find(unit => unit.id === activeId) ?? match?.units[0];
  const plan = useMemo(() => match && viewer ? compilePlan(match, viewer.id, { actions }) : null, [match, viewer, actions]);
  const baseView = useMemo(() => match && viewer ? visibilityFor(match, viewer.id) : null, [match, viewer]);
  const selectedAction = actions.find(action => action.id === select?.actionId);
  const selectedAttack = selectedAction?.attacks?.find(attack => attack.id === select.attackId);
  const isReplay = phase === 'replay';
  const frameIndex = isReplay && replay ? replay.frames.findLastIndex(item => item.time <= time + 0.001) : -1;
  const frame = replay?.frames[frameIndex];
  const view = frame?.views?.[viewer?.id] ?? baseView;
  const visibleUnits = (replayUnits(frame, replay?.frames[frameIndex + 1], time) ?? match?.units ?? [])
    .filter(unit => unit.id === viewer?.id || (view?.visibleIds ?? []).includes(unit.id));
  const visibleEnemies = visibleUnits.filter(unit => unit.hp > 0 && unit.team !== viewer?.team).length;
  const memory = view?.memory ?? [];
  const visibleCells = useMemo(() => view?.tiles ? new Set(view.tiles.map(tile => typeof tile === 'string' ? tile : `${tile.x},${tile.y}`)) : undefined, [view]);
  const effects = viewer && replay ? replayEffects(replay, viewer.id, frame, time) : [];
  const movements = phase === 'planning' ? (plan?.segments ?? []).filter(segment => segment.type === 'move') : [];
  const path = movements.flatMap(segment => segment.path.map((tile, index) => ({
    ...tile, from: segment.path[index - 1] ?? segment.from
  })));
  const pathAttacks = movements.flatMap(segment => segment.attacks.map(attack => ({
    ...attack,
    points: [attack.from, ...segment.path.filter(tile => tile.reachable && tile.end > attack.start && tile.end < attack.end), attack.to]
  })));
  const id = () => String(++serial.current);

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

  useEffect(() => {
    if (targeting && window.matchMedia('(max-width: 670px)').matches) {
      boardRef.current?.scrollIntoView({ block: 'nearest' });
    }
    if (!targeting) return;
    function cancelTargeting(event) {
      if (event.key === 'Escape') setTargeting(null);
    }
    window.addEventListener('keydown', cancelTargeting);
    return () => window.removeEventListener('keydown', cancelTargeting);
  }, [targeting]);

  function clearSelection() {
    setSelect(null);
    setTargeting(null);
    setHint('');
  }

  function openPlanner(unitId, shield) {
    clearSelection();
    setPace('alert');
    setShortcut('held');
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
    const next = createMatch({ ...settings, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
    setMatch(next);
    setDrafts({});
    openPlanner(next.units.find(unit => unit.human)?.id ?? next.units[0].id, false);
  }

  function setActions(update) {
    setDrafts(current => ({ ...current, [viewer.id]: { actions: update(current[viewer.id]?.actions ?? []) } }));
  }

  function addAction(source) {
    if (source.type === 'stance' && source.stance === plan.end.stance) return;
    const action = { ...source, id: id() };
    setActions(items => [...items, action]);
    setSelect({ actionId: action.id });
    setHint('');
    setTargeting(null);
    if (source.type === 'switch') setShortcut('held');
    if (source.type === 'stance' && source.stance !== 'stand' && pace === 'sprint') setPace('run');
  }

  function attackOptions() {
    if (shortcut === 'sidearm') return { weapon: 'sidearm', quickSidearm: true };
    if (shortcut === 'throwable') return { weapon: 'throwable', fuse };
    return { weapon: plan.end.weapon, fuse };
  }

  function updateAttack(moveId, attackId, changes) {
    setActions(items => items.map(action => action.id === moveId ? {
      ...action, attacks: action.attacks.map(attack => attack.id === attackId ? { ...attack, ...changes } : attack)
    } : action));
  }

  function pathContext(cell) {
    if (phase !== 'planning') return;
    const step = path.find(tile => tile.x === cell.x && tile.y === cell.y && tile.actionId === selectedAction?.id)
      ?? path.find(tile => tile.x === cell.x && tile.y === cell.y);
    if (!step || step.reachable === false) {
      setHint('先选择时间线内可到达的移动格。');
      return;
    }
    const move = actions.find(action => action.id === step.actionId);
    const segment = plan.segments.find(item => item.id === step.actionId);
    if (!move || !segment) return;
    const loadout = LOADOUTS.find(item => item.id === viewer.loadoutId);
    if ((move.attacks?.length ?? 0) >= (loadout?.moveAttacks ?? 1)) {
      setHint('该移动段的快速攻击槽已用完。');
      return;
    }
    const options = attackOptions();
    if (shortcut === 'held') options.weapon = segment.weapon ?? plan.end.weapon;
    if (options.weapon === 'melee') {
      setHint('近战武器使用轻击或重击。');
      return;
    }
    setTargeting({ ...options, style: 'quick', moveId: move.id, offset: Math.max(0, step.start - segment.start) });
    setHint('');
  }

  function selectTile(cell) {
    if (phase !== 'planning') return;
    if (targeting?.context === 'path') {
      pathContext(cell);
      return;
    }
    if (targeting?.context === 'cover') {
      const cover = coverOptions(match.map, plan.end, plan.end.stance).find(tile => tile.x === cell.x && tile.y === cell.y);
      if (cover) addAction({ type: 'cover', enabled: true, target: cover });
      else setHint('请选择终点相邻的可用掩体。');
      return;
    }
    if (targeting && targeting.context !== 'next-move') {
      const { moveId, attackId, offset, ...options } = targeting;
      const target = { x: cell.x, y: cell.y };
      if (moveId) {
        const attack = { ...options, id: attackId ?? id(), offset, target };
        if (attackId) updateAttack(moveId, attackId, { target });
        else setActions(items => items.map(action => action.id === moveId ? { ...action, attacks: [...(action.attacks ?? []), attack] } : action));
        setSelect({ actionId: moveId, attackId: attack.id });
      } else {
        addAction({ ...options, type: 'attack', target });
      }
      setTargeting(null);
      setHint('');
      return;
    }
    if (isObstacle(tileAt(match.map, cell.x, cell.y) ?? cell)) {
      setHint('此格被障碍占据。可移到相邻空格再进入掩体。');
      return;
    }
    const last = actions.at(-1);
    const move = targeting?.context === 'next-move' ? null
      : selectedAction?.type === 'move' ? selectedAction : last?.type === 'move' ? last : null;
    if (move) {
      setActions(items => items.map(action => action.id === move.id ? { ...action, x: cell.x, y: cell.y } : action));
      setSelect({ actionId: move.id });
      setHint('');
    } else {
      if (plan.end.x === cell.x && plan.end.y === cell.y) return;
      addAction({ type: 'move', x: cell.x, y: cell.y, pace, attacks: [] });
    }
  }

  function choosePace(value) {
    setPace(value);
    setHint('');
    if (selectedAction?.type === 'move') {
      setActions(items => items.map(action => action.id === selectedAction.id ? { ...action, pace: value } : action));
    }
  }

  function chooseAction(actionId, attackId) {
    setSelect({ actionId, attackId });
    setHint('');
    const move = actions.find(action => action.id === actionId && action.type === 'move');
    if (move) setPace(move.pace);
  }

  function moveAction(actionId, by) {
    setActions(items => {
      const index = items.findIndex(action => action.id === actionId);
      const target = index + by;
      if (index < 0 || target < 0 || target >= items.length) return items;
      const reordered = [...items];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
    setHint('');
  }

  function adjustAttack(value) {
    if (typeof value === 'number') {
      updateAttack(selectedAction.id, selectedAttack.id, { fuse: value });
      return;
    }
    setTargeting({ ...selectedAttack, moveId: selectedAction.id, attackId: selectedAttack.id });
  }

  function submit() {
    if (!plan.valid || targeting) return;
    const ready = { ...drafts, [viewer.id]: { actions } };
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
  }

  return <div className="cqb-app">
    <header className="cqb-site-header">
      <div className="cqb-wrap">
        <a href="/" className="cqb-home"><span aria-hidden="true">‹</span>返回大厅</a>
        {match && <span className="cqb-site-name"><i/>交界行动</span>}
        {match && !match.outcome && <button type="button" className="cqb-text-button" onClick={() => setConfirmExit(true)}>退出对局</button>}
      </div>
    </header>
    {!match && <Setup settings={settings} setSettings={setSettings} onStart={start}/>}
    {match?.outcome && <Result match={match} viewer={viewer} onRestart={reset}/>}
    {match && !match.outcome && phase === 'handoff' && <main className="cqb-wrap cqb-handoff">
      <div>
        <p className="cqb-kicker">回合 {slotValue(match.round)} · {PHASE_LABELS[handoff.phase]}</p>
        <h1>请交给{match.units.find(unit => unit.id === handoff.id)?.name}</h1>
        <button type="button" className="cqb-primary" onClick={acceptHandoff}>{handoff.phase === 'planning' ? '开始规划' : '查看回放'} <span aria-hidden="true">↗</span></button>
      </div>
    </main>}
    {match && !match.outcome && phase !== 'handoff' && <main className="cqb-wrap cqb-workspace">
      <header className="cqb-match-header">
        <div className="cqb-match-title"><p>{match.mode === 'ffa' ? '个人乱斗' : '分组对抗'}</p><h1>{match.map.name}</h1></div>
        <TeamScore match={match} viewer={viewer}/>
        <div className="cqb-match-round">
          <p>{PHASE_LABELS[phase]} · 回合</p>
          <strong data-testid="cqb-round">{slotValue(match.round)} <small>/ {slotValue(match.roundLimit)}</small></strong>
        </div>
      </header>
      <div className="cqb-board-layout">
        <section className="cqb-board" ref={boardRef} aria-label="战术场地">
          <TacticalMap map={match.map} units={visibleUnits} selectedUnitId={viewer.id} visibleCells={visibleCells} memories={memory}
            path={path} pathOrigin={viewer} pathAttacks={pathAttacks} target={selectedAttack?.target ?? selectedAction?.target} effects={effects} time={time}
            onTileSelect={selectTile} onTileContext={pathContext} disabled={isReplay}/>
          <div className="cqb-map-caption">
            <span><i/>己方</span><span><i/>可见对手</span><span><i/>最后位置</span>
            <small>{isReplay ? '当前玩家视角' : targeting ? targetInstruction(targeting.context) : '点击空格规划移动'}</small>
          </div>
        </section>
        {isReplay ? <ReplayPanel time={time} playing={playing} setPlaying={setPlaying} seek={seek} onFinish={finishReplay} viewer={viewer} frame={frame}/>
          : <Planner map={match.map} plan={plan} viewer={viewer} pace={pace} setPace={choosePace} selected={{ action: selectedAction, attack: selectedAttack }}
            targeting={targeting} shortcut={shortcut} setShortcut={setShortcut} fuse={fuse} setFuse={setFuse}
            onAdd={addAction} onAttack={style => { setTargeting({ ...attackOptions(), style }); setHint(''); }}
            onPathAttack={() => { setTargeting({ context: 'path' }); setHint(''); }}
            onCover={(cover, options) => {
              if (cover || options.length === 1) addAction({ type: 'cover', enabled: !cover, target: options[0] });
              else setTargeting({ context: 'cover' });
            }}
            onCancel={() => setTargeting(null)} onAdjustAttack={adjustAttack}
            onDeleteAttack={() => {
              setActions(items => items.map(action => action.id === selectedAction.id ? { ...action, attacks: action.attacks.filter(attack => attack.id !== selectedAttack.id) } : action));
              setSelect({ actionId: selectedAction.id });
            }}
            onSubmit={submit} hint={hint} memory={memory} visibleEnemies={visibleEnemies}/>}
      </div>
      <Timeline actions={actions} segments={plan?.segments ?? []} duration={plan?.duration ?? 0} total={TURN_SECONDS}
        playhead={isReplay ? time : undefined} selectedId={select?.attackId ?? select?.actionId} onSelect={chooseAction}
        onOffset={(actionId, attackId, offset) => updateAttack(actionId, attackId, { offset })}
        onReorder={moveAction}
        onRemove={actionId => { setActions(items => items.filter(action => action.id !== actionId)); clearSelection(); }}
        onClear={() => { setActions(() => []); clearSelection(); }} busy={isReplay}/>
      {phase === 'planning' && !targeting && <div className="cqb-timeline-tools">
        <button type="button" className="cqb-choice" disabled={plan.duration > TURN_SECONDS - 0.5}
          onClick={() => addAction({ type: 'wait', duration: 0.5 })}>待命 0.5 秒</button>
        {actions.at(-1)?.type === 'move' && <button type="button" className="cqb-choice" onClick={() => {
          setSelect(null);
          setTargeting({ context: 'next-move' });
        }}>追加移动段</button>}
      </div>}
      <PlayGuide/>
    </main>}
    {confirmExit && <ExitDialog onStay={() => setConfirmExit(false)} onExit={reset}/>}
  </div>;
}
