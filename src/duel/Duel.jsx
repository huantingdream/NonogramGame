import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DUEL_BASIC_MOVE_IDS, DUEL_CHARGE_GAIN, DUEL_CLASS_IDS, DUEL_MAX_ENERGY, DUEL_MAX_HP,
  DUEL_ROUND_MS, duelClass, resolveDuelRound
} from '../../shared/duel.js';
import { Account, AccountButton, useUser } from '../components/Account.jsx';
import { ArcadeIcon } from '../components/ArcadeIcon.jsx';
import { openAuthModal } from '../core/account.js';
import { initApi } from '../core/api.js';
import { uncertainRequest, useRoomSession } from '../core/room-session.js';
import { useScreen } from '../jianghu/useScreen.js';
import DuelStage, { supportsDuelCinematic } from './DuelStage.jsx';
import { clearPendingMove, duelPath, parseDuelCode, readPendingMove, rememberMove } from './room-api.js';
import './duel.css';

const ROUND_HOURS = DUEL_ROUND_MS / 3_600_000;
const DEADLINE = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const MOVES = {
  strike: { name: '快击', mark: '快' },
  guard: { name: '招架', mark: '架' },
  charge: { name: '蓄力', mark: '蓄' },
  heavy: { name: '重击', mark: '重' },
  dodge: { name: '闪身', mark: '闪' },
  idle: { name: '未出招' }
};
const CLASS_NOTES = {
  swordsman: '快击伤害最高',
  staff: '招架重击只受 1 点',
  blade: '重击打穿普通招架 3 点'
};
const SPECIAL_MARKS = { swordsman: '返', staff: '卸', blade: '破' };
const DEMO_NAMES = { swordsman: '赤衣', staff: '青衣', blade: '金刀' };
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const DEMOS = [
  { id: 'swordsman-special', skill: 'swordsman', left: 'special', right: 'strike' },
  { id: 'staff-special', skill: 'staff', left: 'special', right: 'special', leftClass: 'staff', rightClass: 'blade' },
  { id: 'blade-special', skill: 'blade', left: 'special', right: 'guard', leftClass: 'blade', rightClass: 'swordsman' },
  { id: 'interrupt', label: '打断蓄力', left: 'strike', right: 'charge' },
  { id: 'guard', label: '架开快击', left: 'strike', right: 'guard' },
  { id: 'dodge', label: '闪过重击', left: 'heavy', right: 'dodge', leftClass: 'blade' }
];

function moveName(move, classId) {
  return move === 'special' ? duelClass(classId).special?.name ?? '专属招式' : MOVES[move]?.name ?? '未出招';
}

function describeSpecial(role, opponent) {
  const skill = role.special;
  if (role.id === 'swordsman') return `只反制快击，成功后反刺 ${skill.damage}。遇重击会受伤。`;
  if (role.id === 'staff') return `卸开重击或${duelClass('blade').special.name}并反扫 ${skill.damage}。遇快击会受伤。`;
  const chip = opponent
    ? (opponent.id === 'staff' ? skill.staffGuardedDamage : skill.guardedDamage)
    : `${skill.guardedDamage}（棍师 ${skill.staffGuardedDamage}）`;
  const counter = opponent?.id === 'staff' ? '，回龙棍可化解' : '';
  return `命中 ${skill.damage}，打招架 ${chip}。闪身可躲${counter}。`;
}

function demonstrationFighters(leftClass = 'swordsman', rightClass = 'staff') {
  return [leftClass, rightClass].map((classId, index) => {
    const role = duelClass(classId);
    return { id: `practice-${index}`, name: DEMO_NAMES[classId], classId, hp: role.hp,
      energy: Math.max(role.heavyCost, role.special?.cost ?? 0) };
  });
}

function readRoute() {
  const path = location.pathname;
  if (/^\/duel\/?$/.test(path)) return { code: null, invalid: false };
  const code = parseDuelCode(path.match(/^\/duel\/([^/]+)\/?$/)?.[1] ?? '');
  return { code, invalid: !code };
}

function nativeLink(event) {
  return event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
}

function Alert({ message }) {
  return message ? <p className="duel-alert" role="alert">{message}</p> : null;
}

function Header({ inside, onBack }) {
  return <header className="duel-topbar">
    <div className="duel-wrap duel-topbar-inner">
      <a className="duel-brand" href="/" aria-label="回格间游戏大厅">
        <img src="/assets/icons/logo.svg" width="36" height="36" alt=""/><strong>格间</strong>
      </a>
      <span className="duel-topbar-line" aria-hidden="true"/>
      {inside ? <a className="duel-topbar-link" href={duelPath()} onClick={onBack}>切磋大厅</a>
        : <span className="duel-topbar-link" aria-current="page">好友对战</span>}
      <div className="duel-topbar-account"><AccountButton/></div>
    </div>
  </header>;
}

function Rules({ classSelection = true, specialsEnabled = true }) {
  return <details className="duel-rules">
    <summary><ArcadeIcon name="book"/> 切磋规则</summary>
    <ol>
      <li>两人暗选招式，收齐后同时揭招。每回合有 {ROUND_HOURS} 小时封招。一方到时未出招则空过，双方都未出招时延长此回合。</li>
      <li>{classSelection ? '开场前各自选角色，战斗开始后公开。气血、快击和重击数值随角色变化。' : `起手各有 ${DUEL_MAX_HP} 气血。`} 劲力从 0 开始，最多存 {DUEL_MAX_ENERGY} 点。</li>
      {specialsEnabled && <li>每位角色有一招专属招式。出手就消耗对应劲力，反击落空也照常消耗。</li>}
      <li>切磋没有回合上限。气血先归零的一方落败，双方同时力竭则平局。对手连续出招时，空过三回合会判负。</li>
    </ol>
  </details>;
}

function Masthead({ code, invalid, refreshing, onRefresh }) {
  const lobby = !code && !invalid;
  return <div className={lobby ? 'duel-masthead duel-masthead--lobby' : 'duel-masthead'}>
    <div>
      <h1>江湖切磋</h1>
      {lobby && <p>和好友各自暗选一招，等两边出手后一起揭招。</p>}
      {code && <p className="duel-room-code">房间 <span>{code}</span></p>}
    </div>
    {code && onRefresh && <button className="duel-button duel-button--quiet" type="button" onClick={onRefresh} disabled={refreshing}>{refreshing ? '刷新中…' : '刷新战况'}</button>}
  </div>;
}

function usePlayback() {
  const next = useRef(0);
  const [playback, setPlayback] = useState(null);
  const play = useCallback((turn, source = 'manual', presentation) => {
    next.current += 1;
    setPlayback({ sequence: next.current, turn, source, presentation, running: true });
  }, []);
  const finish = useCallback(sequence => {
    setPlayback(current => current?.sequence === sequence && current.running ? { ...current, running: false } : current);
  }, []);
  const stop = useCallback(() => setPlayback(null), []);
  return { playback, play, finish, stop };
}

function DemoStage() {
  const { playback, play, finish } = usePlayback();
  const [fighters, setFighters] = useState(demonstrationFighters);
  const reduced = useScreen(REDUCED_MOTION);
  const fullscreen = !reduced && supportsDuelCinematic();
  return <section className="duel-demo" aria-labelledby="duel-demo-title">
    <DuelStage fighters={fighters} replay={playback} onComplete={finish} onSkip={finish}/>
    <div className="duel-demo-controls">
      <div className="duel-demo-heading">
        <h2 id="duel-demo-title">招式演示</h2>
        {fullscreen && <span className="duel-demo-mode">全屏播放</span>}
      </div>
      <div className="duel-demo-buttons">{DEMOS.map(({ id, label, skill, left, right, leftClass, rightClass }) =>
        <button className="duel-button duel-button--quiet" data-demo={id} data-skill={skill} aria-pressed={playback?.source === id}
          aria-haspopup={fullscreen ? 'dialog' : undefined} key={id} type="button" onClick={() => {
          const members = demonstrationFighters(leftClass, rightClass);
          const [first, second] = members;
          setFighters(members);
          play(resolveDuelRound(1, members, { [first.id]: left, [second.id]: right }), id, fullscreen ? 'fullscreen' : 'embedded');
        }}>{skill ? moveName('special', skill) : label}</button>
      )}</div>
    </div>
  </section>;
}

function ClassCards({ selected, disabled, onSelect, specialsEnabled = true }) {
  const Card = onSelect ? 'button' : 'article';
  return <div className="duel-class-cards">{DUEL_CLASS_IDS.map(classId => {
    const role = duelClass(classId, specialsEnabled);
    const press = onSelect ? {
      type: 'button', disabled, 'aria-pressed': selected === classId, onClick: () => {
        if (classId !== selected) onSelect(classId);
      }
    } : {};
    return <Card className="duel-class-card" data-class-id={classId} key={classId} {...press}>
      <span className="duel-class-art" aria-hidden="true"><span className="duel-class-sprite"/></span>
      <span className="duel-class-copy">
        <strong>{role.name}</strong>
        <span className="duel-class-stats">
          <span><b>{role.hp}</b> 气血</span><span>快击 <b>{role.strikeDamage}</b></span>
          <span>重击 <b>{role.heavyDamage}</b></span><span>耗<b>{role.heavyCost}</b>劲力</span>
        </span>
        <small>{CLASS_NOTES[classId]}</small>
        {specialsEnabled && role.special && <span className="duel-class-special">
          <b>{role.special.name}</b><span>耗 {role.special.cost} 劲力</span>
          <small>{describeSpecial(role)}</small>
        </span>}
      </span>
    </Card>;
  })}</div>;
}

function ClassChoice({ me, rival, operation, onSelect, specialsEnabled }) {
  const myStatus = me.classSelected ? `已选${duelClass(me.classId).name}` : '请选择一位角色';
  const rivalStatus = rival ? (rival.classSelected ? '好友已选' : '好友正在选角') : '好友尚未入场';
  return <section className="duel-class-choice" aria-labelledby="duel-class-title">
    <div className="duel-class-heading">
      <h3 id="duel-class-title">选择角色</h3>
      <span className="duel-class-rival" data-ready={rival?.classSelected ?? false}>{rivalStatus}</span>
    </div>
    <ClassCards selected={me.classId} disabled={Boolean(operation)} onSelect={onSelect} specialsEnabled={specialsEnabled}/>
    <p className="duel-class-status" role="status">{operation === 'class' ? '正在确认选择…' : `${myStatus}。开场前可更换，开场后双方角色一起公开。`}</p>
  </section>;
}

function JoinForm({ onOpen }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  return <form className="duel-join-form" onSubmit={event => {
    event.preventDefault();
    const code = parseDuelCode(input);
    if (code) onOpen(code);
    else setError('请输入 10 位房间码，或粘贴完整邀请链接。');
  }}>
    <label htmlFor="duel-join-code">房间码或邀请链接</label>
    <div className="duel-input-row">
      <input id="duel-join-code" value={input} onChange={event => { setInput(event.target.value); setError(''); }}
        placeholder="粘贴好友的邀请链接" autoCapitalize="characters" autoComplete="off" spellCheck={false} required/>
      <button className="duel-button duel-button--quiet" type="submit">前往</button>
    </div>
    <Alert message={error}/>
  </form>;
}

function listStatus(room) {
  if (room.status === 'finished') return '已结束 · 可回放';
  if (room.status === 'waiting') return '等待开场';
  return room.myMove ? `第 ${room.round} 回合 · 等待对手` : `第 ${room.round} 回合 · 可以出招`;
}

function DuelLobby({ user, authReady, onOpen }) {
  const { data, operation, actionError, loadError, refreshing, refresh, mutate } = useRoomSession('duel', user?.uid);
  async function create() {
    try {
      const response = await mutate('create', {});
      if (response) onOpen(response.room.code, response.room);
    } catch { /* The request error is shown inline. */ }
  }

  return <div className="duel-grid duel-lobby-grid">
    <div className="duel-main-column">
      <DemoStage/>
      <section className="duel-panel duel-class-roster" aria-labelledby="duel-roster-title">
        <h2 id="duel-roster-title">切磋角色</h2>
        <ClassCards/>
      </section>
    </div>
    <aside className="duel-side">
      <section className="duel-panel" aria-labelledby="duel-invite-title">
        <h2 id="duel-invite-title">约好友切磋</h2>
        <p>开一间双人房，将邀请链接发给好友。</p>
        {user ? <button className="duel-button duel-button--primary duel-full" type="button" onClick={create} disabled={Boolean(operation)}>
          {operation === 'create' ? '正在开房…' : '开房约战'}
        </button> : <button className="duel-button duel-button--primary duel-full" type="button" disabled={!authReady} onClick={() => openAuthModal()}>
          {authReady ? '登录后开房' : '正在确认登录…'}
        </button>}
        <Alert message={actionError}/>
        <JoinForm onOpen={onOpen}/>
      </section>
      <section className="duel-panel" aria-labelledby="duel-matches-title">
        <div className="duel-panel-heading">
          <h2 id="duel-matches-title">我的对局</h2>
          {user && <button className="duel-text-button" type="button" onClick={refresh} disabled={refreshing}>{refreshing ? '读取中…' : '刷新'}</button>}
        </div>
        <Alert message={loadError}/>
        {data?.rooms?.length ? <ul className="duel-room-list">{data.rooms.map(room => {
          const opponent = room.members.find(member => member.id !== room.viewerId);
          return <li key={room.code}><a href={duelPath(room.code)} onClick={event => {
            if (nativeLink(event)) return;
            event.preventDefault();
            onOpen(room.code);
          }}>
            <span><strong>{opponent ? `对阵 ${opponent.name}` : room.code}</strong><small>{listStatus(room)}</small></span>
            <ArcadeIcon name="chevron"/>
          </a></li>;
        })}</ul> : <p>{user ? '开房或接受邀请后，对局会显示在这里。' : '登录后可继续之前的对局。'}</p>}
      </section>
    </aside>
  </div>;
}

function RoomInvite({ code }) {
  const input = useRef(null);
  const [notice, setNotice] = useState('');
  const url = new URL(duelPath(code), location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('邀请链接已复制。');
    } catch {
      if (!input.current) return;
      input.current.focus();
      input.current.select();
      try {
        if (document.execCommand('copy')) { setNotice('邀请链接已复制。'); return; }
      } catch { /* Native copy is available on the selected field. */ }
      setNotice('链接已选中，可以手动复制。');
    }
  }

  return <div className="duel-invite">
    <label htmlFor="duel-invite-link">邀请链接</label>
    <div className="duel-input-row">
      <input ref={input} id="duel-invite-link" value={url} readOnly onFocus={event => event.target.select()}/>
      <button className="duel-button duel-button--quiet" type="button" onClick={copy}>复制邀请</button>
    </div>
    {notice && <p role="status">{notice}</p>}
  </div>;
}

function Waiting({ room, me, rival, operation, onJoin, onSelect, onStart }) {
  const full = room.members.length === 2;
  const host = room.hostId === room.viewerId;
  const ready = full && (!room.classSelection || (me?.classSelected && rival?.classSelected));
  return <section className="duel-panel duel-waiting" aria-labelledby="duel-waiting-title">
    <h2 id="duel-waiting-title">{me ? (rival ? '好友已到场' : '等待好友赴约') : '接受切磋邀请'}</h2>
    {!me && <>
      <p>{full ? '这间房已有两位玩家。' : `房主 ${room.members[0]?.name ?? '好友'} 正在等你赴约。`}</p>
      <button className="duel-button duel-button--primary" type="button" disabled={full || Boolean(operation)} onClick={onJoin}>
        {operation === 'join' ? '正在加入…' : full ? '房间已满' : '加入切磋'}
      </button>
    </>}
    {me && host && <>
      {(!rival || !room.classSelection) && <p>{rival ? '两人就位，可以开场。' : '复制邀请链接，发给想切磋的好友。'}</p>}
      <RoomInvite code={room.code}/>
    </>}
    {me && room.classSelection && <ClassChoice me={me} rival={rival} operation={operation}
      onSelect={onSelect} specialsEnabled={room.specialsEnabled === true}/>}
    {me && host && <>
      <button className="duel-button duel-button--primary" type="button" disabled={!ready || Boolean(operation)} onClick={onStart}>
        {operation === 'start' ? '正在开场…' : '开始切磋'}
      </button>
    </>}
    {me && !host && <p role="status">{room.classSelection && !me.classSelected ? '选好角色后，等待房主开场。' : '你已加入，等待房主开场。可以稍后回来继续。'}</p>}
  </section>;
}

function useRemaining(deadline, offset) {
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, deadline - offset - now);
  useEffect(() => {
    if (!remaining) return;
    const delay = Math.max(0, Math.min(deadline - offset - Date.now(), 15_000));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [deadline, offset, remaining]);
  return remaining;
}

function DueTime({ deadline, remaining }) {
  const minutes = Math.ceil(remaining / 60_000);
  const hours = Math.floor(minutes / 60);
  const label = hours ? `${hours} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}` : minutes ? `${minutes} 分钟` : '';
  return <time className="duel-deadline" dateTime={new Date(deadline).toISOString()} title={`${DEADLINE.format(deadline)} 截止`}>
    <ArcadeIcon name="time"/> {label ? `剩余 ${label}` : '等待结算'}
  </time>;
}

function MoveDeck({ room, me, rival, offset, pending, operation, playing, onMove, onRetry }) {
  const [choice, setChoice] = useState(null);
  const remaining = useRemaining(room.deadline, offset);
  const locked = room.myMove || pending?.move;
  const activeChoice = locked || choice;
  const disabled = Boolean(locked || operation || !remaining || playing);
  const specialsEnabled = room.specialsEnabled === true;
  const role = duelClass(me.classId, specialsEnabled);
  const opponent = duelClass(rival?.classId, specialsEnabled);
  const special = specialsEnabled ? role.special : null;
  const bladeSpecial = specialsEnabled && opponent.id === 'blade' ? opponent.special : null;
  const moveIds = special ? [...DUEL_BASIC_MOVE_IDS, 'special'] : DUEL_BASIC_MOVE_IDS;
  const costs = { heavy: role.heavyCost, special: special?.cost ?? 0 };
  const needsEnergy = me.energy < (costs[choice] ?? 0);
  const heavyChip = role.guardTaken ?? opponent.guardedDamage;
  const bladeChip = role.id === 'staff' ? bladeSpecial?.staffGuardedDamage : bladeSpecial?.guardedDamage;
  const moveInfo = {
    strike: `${role.strikeDamage} 伤害，打断蓄力，追上闪身。`,
    guard: bladeSpecial ? `架住快击，挡重击受 ${heavyChip}，挡${bladeSpecial.name}受 ${bladeChip}。架住回 1 劲力。`
      : `架开快击，遇重击只受 ${heavyChip} 伤害。架住回 1 劲力。`,
    charge: `回复 ${DUEL_CHARGE_GAIN} 劲力，挨打会被打断。`,
    heavy: `${role.heavyDamage} 伤害，耗 ${role.heavyCost} 劲力，对招架造成 ${opponent.guardTaken ?? role.guardedDamage} 伤害。`,
    dodge: `躲开重击${bladeSpecial ? `或${bladeSpecial.name}` : ''}并回 1 劲力。遇快击受 ${opponent.strikeDamage} 伤害。`,
    special: special && describeSpecial(role, opponent)
  };
  return <section className="duel-panel duel-deck" aria-labelledby="duel-turn-title">
    <div className="duel-panel-heading">
      <h2 id="duel-turn-title">第 {room.round} 回合</h2>
      <DueTime deadline={room.deadline} remaining={remaining}/>
    </div>
    <p className="duel-deck-note" role="status">
      {room.myMove ? `已封招 · ${rival?.name ?? '对手'}出手后会自动揭招。`
        : pending ? '尚未收到确认，可以重试本次提交。'
        : playing ? '回放结束或返回当前战况后，可以继续出招。'
        : remaining ? (rival?.submitted ? '对手已封招。选好这一回合的动作。' : '选一招封存，对手只能看到你已出招。')
        : '回合已截止，等待结算。'}
    </p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!disabled && choice && !needsEnergy) onMove(choice);
    }}>
      <fieldset className="duel-fieldset" disabled={disabled}>
        <legend className="duel-sr-only">选择本回合招式</legend>
        <div className="duel-moves" data-has-special={Boolean(special)}>{moveIds.map(move => {
          const signature = move === 'special';
          const name = moveName(move, role.id);
          const mark = signature ? SPECIAL_MARKS[role.id] : MOVES[move].mark;
          const missing = (costs[move] ?? 0) - me.energy;
          return <button className="duel-move" data-move={move} data-skill={signature ? role.id : undefined} key={move} type="button"
            aria-pressed={activeChoice === move} disabled={missing > 0} onClick={() => setChoice(move)}>
            <span className="duel-move-mark" aria-hidden="true">{mark}</span>
            <span className="duel-move-copy"><span className="duel-move-title"><strong>{name}</strong>
              {signature && <span className="duel-special-cost">{special.cost} 劲力</span>}
            </span><small>{moveInfo[move]}</small>
              {missing > 0 && <small className="duel-move-need">还差 {missing} 劲力</small>}
            </span>
          </button>;
        })}</div>
      </fieldset>
      <div className="duel-deck-actions">
        {locked ? <span>本回合 <strong>{moveName(locked, role.id)}</strong></span>
          : <span>可用劲力 <strong>{me.energy} / {DUEL_MAX_ENERGY}</strong></span>}
        {pending && !room.myMove ? <button className="duel-button duel-button--primary" type="button" disabled={Boolean(operation)} onClick={onRetry}>
          {operation === 'move' ? '正在确认…' : '重试封招'}
        </button> : <button className="duel-button duel-button--primary" type="submit" disabled={disabled || !choice || needsEnergy}>
          {room.myMove ? '已封招' : operation === 'move' ? '正在封招…' : '确认封招'}
        </button>}
      </div>
    </form>
  </section>;
}

function eventText(event, members) {
  const acting = members.get(event.actorId);
  const defending = members.get(event.targetId);
  const actor = acting?.name;
  const target = defending?.name;
  const moveOwner = ['guard', 'dodge', 'counter'].includes(event.type) ? defending : acting;
  const move = event.move ? moveName(event.move, moveOwner?.classId) : null;
  const attack = event.move === 'special' ? `以${move}` : '';
  switch (event.type) {
    case 'hit': return `${actor}${attack}命中${target}，造成 ${event.damage} 伤害`;
    case 'guard': return target ? `${actor}${attack ? '招架' : '架开'}${target}的${move ?? '进攻'}${event.damage ? `，仍受 ${event.damage} 伤害` : ''}` : `${actor}摆出架势`;
    case 'interrupt': return `${actor}${attack}打断了${target}的蓄力，造成 ${event.damage} 伤害`;
    case 'dodge': return `${actor}闪过${target}的${move ?? '重击'}`;
    case 'counter': return `${actor}以${moveName('special', event.technique)}化解${target}的${move}，反击造成 ${event.damage} 伤害`;
    case 'special-miss': return `${actor}使出${moveName('special', event.technique)}，反击落空`;
    case 'clash': return '两边同时出手，招式相撞';
    case 'charge': return `${actor}聚气 ${event.energy ? `+${event.energy}` : '（已满）'}`;
    case 'miss': return `${actor}闪身探步`;
    case 'idle': return `${actor}未出招`;
    default: return '';
  }
}

function TurnHistory({ room, onPlay }) {
  const reduced = useScreen(REDUCED_MOTION);
  const fullscreen = !reduced && supportsDuelCinematic();
  const replayText = fullscreen ? '全屏回放' : '回放';
  const members = new Map(room.members.map(member => [member.id, member]));
  return <section className="duel-panel duel-history" aria-labelledby="duel-history-title">
    <h2 id="duel-history-title">交手记录</h2>
    {!room.history.length && <p>第一回合揭招后，可以在这里回看。</p>}
    {room.history.length > 0 && <ol className="duel-turns">{[...room.history].reverse().map(turn =>
      <li key={turn.round}>
        <div className="duel-panel-heading">
          <h3>第 {turn.round} 回合</h3>
          <button className="duel-text-button duel-replay-action" type="button" data-replay-turn={turn.round}
            aria-label={`${replayText}第 ${turn.round} 回合`} aria-haspopup={fullscreen ? 'dialog' : undefined}
            onClick={() => onPlay(turn, fullscreen)}>{replayText}</button>
        </div>
        <p>{room.members.map(member => `${member.name} · ${moveName(turn.moves[member.id], member.classId)}`).join('　对　')}</p>
        <ul>{[...new Set(turn.exchanges.map(event => eventText(event, members)).filter(Boolean))].map(text => <li key={text}>{text}</li>)}</ul>
      </li>
    )}</ol>}
  </section>;
}

function Result({ room, onBack }) {
  const winner = room.members.find(member => member.id === room.winnerId);
  const title = winner ? (room.viewerId === winner.id ? '切磋获胜' : `${winner.name}获胜`) : '平局';
  const text = { knockout: '气血见底，切磋结束。', 'round-limit': '达到当时的回合上限，按剩余气血比例结算。', forfeit: '一方连续三回合未应招，切磋结束。' };
  return <section className="duel-panel duel-result" aria-labelledby="duel-result-title">
    <div>
      <h2 id="duel-result-title">{title}</h2>
      <p>{!winner && room.endReason === 'knockout' ? '双方同时力竭。' : text[room.endReason]}</p>
    </div>
    <a className="duel-button duel-button--primary" href={duelPath()} onClick={onBack}>回大厅再战</a>
  </section>;
}

function RoomBody({ room, user, offset, operation, pending, onJoin, onSelect, onStart, onMove, onRetry, onBack }) {
  const { playback, play, finish, stop } = usePlayback();
  const arena = useRef(null);
  const seenTurn = useRef(0);
  const latest = room.history.at(-1);
  const me = room.members.find(member => member.id === user.uid);
  const rival = room.members.find(member => member.id !== user.uid);
  const choosingClasses = room.status === 'waiting' && room.classSelection;
  const fighters = [
    room.members[0],
    room.members[1] ?? { id: 'open-seat', name: '候场', hp: DUEL_MAX_HP, energy: 0 }
  ].map(member => {
    if (!choosingClasses) return member;
    if (member.classId) return { ...member, hp: member.maxHp ?? duelClass(member.classId, room.specialsEnabled === true).hp };
    return { ...member, hiddenClass: true };
  });
  const waiting = room.status === 'waiting' ? <Waiting room={room} me={me} rival={rival}
    operation={operation} onJoin={onJoin} onSelect={onSelect} onStart={onStart}/> : null;

  useEffect(() => {
    if (!latest || latest.round <= seenTurn.current) return;
    seenTurn.current = latest.round;
    play(latest, 'live');
  }, [latest, play]);

  useEffect(() => {
    if (!playback || playback.running || playback.source !== 'live') return;
    const timer = setTimeout(stop, 1800);
    return () => clearTimeout(timer);
  }, [playback, stop]);

  const watchingHistory = playback && playback.turn.round !== latest?.round;

  function playFromHistory(turn, fullscreen) {
    play(turn, 'manual', fullscreen ? 'fullscreen' : 'embedded');
    if (!fullscreen) arena.current?.scrollIntoView({ block: 'nearest' });
  }

  function finishReplay(sequence, skipped = false) {
    if (playback?.sequence !== sequence) return;
    if (playback.source === 'manual' && (skipped || playback.presentation === 'fullscreen')) stop();
    else finish(sequence);
  }

  return <div className="duel-grid">
    <div className="duel-main-column">
      {choosingClasses && waiting}
      <div className="duel-arena" ref={arena}>
        <DuelStage fighters={fighters} replay={playback} onComplete={finishReplay} onSkip={sequence => finishReplay(sequence, true)}
          round={room.status === 'playing' ? room.round : 0} specialsEnabled={room.specialsEnabled === true}/>
        {playback && <div className="duel-replay-bar">
          <span>第 {playback.turn.round} 回合{playback.running ? ' · 交手中' : ' · 回放结束'}</span>
          <button className="duel-text-button" type="button" onClick={() => playback.running ? finishReplay(playback.sequence, true) : stop()}>
            {playback.running ? '跳过动画' : '返回当前战况'}</button>
        </div>}
      </div>
      {!choosingClasses && waiting}
      {room.status === 'playing' && me && <MoveDeck key={room.round} room={room} me={me} rival={rival} offset={offset} pending={pending}
        operation={operation} playing={playback?.running || watchingHistory} onMove={onMove} onRetry={onRetry}/>}
      {room.status === 'finished' && !playback?.running && <Result room={room} onBack={onBack}/>}
    </div>
    <aside className="duel-side">
      <TurnHistory room={room} onPlay={playFromHistory}/>
      <Rules classSelection={room.classSelection} specialsEnabled={room.specialsEnabled === true}/>
    </aside>
  </div>;
}

function DuelRoom({ user, code, initialRoom, onBack }) {
  const { data, offset, operation, actionError, loadError, refreshing, refresh, mutate, clearActionError } =
    useRoomSession('duel', user.uid, code, initialRoom);
  const [pending, setPending] = useState(() => readPendingMove(user.uid, code));
  const room = data?.room;
  const activePending = room?.status === 'playing' && pending?.round === room.round && !room.myMove ? pending : null;

  useEffect(() => {
    if (!room || !pending || activePending) return;
    if ((room.round === pending.round && room.myMove === pending.move) ||
        room.history.find(turn => turn.round === pending.round)?.moves[user.uid] === pending.move) clearActionError();
    clearPendingMove(user.uid, code, pending.actionId);
    setPending(null);
  }, [activePending, clearActionError, code, pending, room, user.uid]);

  async function roomAction(action, body = {}) {
    try { await mutate(action, body); } catch { /* The request error is shown inline. */ }
  }

  async function sendMove(next) {
    rememberMove(user.uid, code, next);
    setPending(next);
    try {
      const response = await mutate('move', next);
      if (!response) return;
    } catch (error) {
      if (uncertainRequest(error) || error.status === 401 || error.code === 'duel/account-changed') return;
    }
    clearPendingMove(user.uid, code, next.actionId);
    setPending(current => current?.actionId === next.actionId ? null : current);
  }

  return <>
    <Masthead code={code} refreshing={refreshing} onRefresh={refresh}/>
    <Alert message={actionError || loadError}/>
    {room ? <RoomBody room={room} user={user} offset={offset} operation={operation} onBack={onBack} pending={activePending}
      onJoin={() => roomAction('join')} onSelect={classId => roomAction('class', { classId })} onStart={() => roomAction('start')}
      onMove={move => sendMove({ round: room.round, move, actionId: crypto.randomUUID() })}
      onRetry={() => activePending && sendMove(activePending)}/>
      : !loadError && <p className="duel-load-state" role="status">正在读取房间…</p>}
  </>;
}

function GuestInvite({ code, authReady }) {
  return <>
    <Masthead code={code}/>
    <div className="duel-grid duel-lobby-grid">
      <DemoStage/>
      <section className="duel-panel" aria-labelledby="duel-guest-invite">
        <h2 id="duel-guest-invite">好友邀你切磋</h2>
        <p>登录或创建格间账号，再加入房间。</p>
        <button className="duel-button duel-button--primary duel-full" type="button" disabled={!authReady} onClick={() => openAuthModal()}>
          {authReady ? '登录后入场' : '正在确认登录…'}
        </button>
      </section>
    </div>
  </>;
}

export default function Duel() {
  const user = useUser();
  const [route, setRoute] = useState(readRoute);
  const [created, setCreated] = useState(null);
  const [authReady, setAuthReady] = useState(Boolean(user));
  const [authError, setAuthError] = useState('');
  const [authAttempt, setAuthAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let active = true;
    initApi({ signal: controller.signal }).catch(error => {
      if (active) setAuthError(error.message);
    }).finally(() => {
      clearTimeout(timeout);
      if (active) setAuthReady(true);
    });
    return () => { active = false; controller.abort(); clearTimeout(timeout); };
  }, [authAttempt]);

  useEffect(() => {
    const change = () => { setCreated(null); setRoute(readRoute()); };
    window.addEventListener('popstate', change);
    return () => window.removeEventListener('popstate', change);
  }, []);
  useEffect(() => { document.title = `${route.code ? `房间 ${route.code} · ` : ''}江湖切磋 · 格间`; }, [route.code]);

  function openRoom(code, initialRoom) {
    setCreated(initialRoom ? { ownerId: user?.uid, room: initialRoom } : null);
    history.pushState(null, '', duelPath(code));
    setRoute(readRoute());
    window.scrollTo(0, 0);
  }

  function back(event) {
    if (nativeLink(event)) return;
    event.preventDefault();
    openRoom(null);
  }

  const initialRoom = created?.room.code === route.code && created.ownerId === user?.uid ? created.room : null;
  return <div className="duel-page">
    <Header inside={route.code || route.invalid} onBack={back}/>
    <main className="duel-wrap duel-main">
      {authError && !user && <div className="duel-auth-error">
        <Alert message="暂时无法确认登录状态。"/>
        <button className="duel-button duel-button--quiet" type="button" disabled={!authReady} onClick={() => {
          setAuthError(''); setAuthReady(false); setAuthAttempt(attempt => attempt + 1);
        }}>重试登录状态</button>
      </div>}
      {route.invalid ? <>
        <Masthead invalid/>
        <section className="duel-panel"><h2>邀请链接无效</h2><a className="duel-button duel-button--quiet" href={duelPath()} onClick={back}>回切磋大厅</a></section>
      </> : route.code ? (user
        ? <DuelRoom key={`${user.uid}:${route.code}`} user={user} code={route.code} initialRoom={initialRoom} onBack={back}/>
        : <GuestInvite code={route.code} authReady={authReady}/>)
        : <>
          <Masthead/>
          <DuelLobby key={user?.uid ?? 'guest'} user={user} authReady={authReady} onOpen={openRoom}/>
          <Rules/>
        </>}
    </main>
    <Account/><div id="toast" className="toast" role="status" aria-live="polite"/>
  </div>;
}
