import { useEffect, useRef, useState } from 'react';
import { MARKET_MAX_BID, MARKET_ROUND_MS, MARKET_ROUNDS, MARKET_STARTING_CHIPS } from '../../shared/market.js';
import { Account, AccountButton, useUser } from '../components/Account.jsx';
import { ArcadeIcon } from '../components/ArcadeIcon.jsx';
import { openAuthModal } from '../core/account.js';
import { initApi } from '../core/api.js';
import { clearPendingBid, readPendingBid, roomCode, roomUrl, savePendingBid, uncertainRequest, useMarketData } from './room-api.js';
import './market.css';

const STALLS = { tea: '茶铺', pastry: '点心铺', lantern: '灯笼铺', pottery: '陶器铺' };
const ROUND_HOURS = MARKET_ROUND_MS / (60 * 60 * 1000);
const BID_AMOUNTS = Array.from({ length: MARKET_MAX_BID + 1 }, (_, amount) => amount);
const STATUS = { waiting: '等人入座', playing: '对局进行中', finished: '已结算' };
const DEADLINE_FORMAT = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function readRoute() {
  const path = location.pathname;
  if (/^\/market\/?$/.test(path)) return { code: null, invalid: false };
  const code = roomCode(path.match(/^\/market\/([^/]+)\/?$/)?.[1] ?? '');
  return { code, invalid: !code };
}

function Coin() {
  return <span className="market-coin" aria-hidden="true"/>;
}

function Header({ back }) {
  return <header className="market-topbar">
    <div className="market-wrap market-topbar-inner">
      <a className="market-brand" href="/" aria-label="回格间游戏大厅">
        <img src="/assets/icons/logo.svg" width="34" height="34" alt=""/><span>格间</span>
      </a>
      <span className="market-topbar-divider" aria-hidden="true"/>
      {back ? <a className="market-topbar-link" href="/market/" onClick={back}>夜市大厅</a> : <span className="market-topbar-link" aria-current="page">石桥夜市</span>}
      <div className="market-account"><AccountButton/></div>
    </div>
  </header>;
}

function Hero({ code, invalid }) {
  return <section className={`market-hero${code || invalid ? ' market-hero--room' : ''}`} aria-labelledby="market-title">
    <div className="market-hero-text">
      <p className="market-eyebrow"><span aria-hidden="true"/> {code ? <>房间 <span className="market-code">{code}</span></> : '好友回合对战'}</p>
      <h1 id="market-title">石桥夜市</h1>
      {!code && !invalid && <><p>和群友逛夜市，各选一处摊位，暗中出价争积分。</p><ul className="market-hero-stats" aria-label="对局规格"><li>2–4 人</li><li>{MARKET_ROUNDS} 轮</li><li>每轮 {ROUND_HOURS} 小时</li></ul></>}
    </div>
  </section>;
}

function Rules() {
  return <details className="market-rules">
    <summary><ArcadeIcon name="book"/> 怎么玩</summary>
    <ol>
      <li>每人带 {MARKET_STARTING_CHIPS} 枚筹码入场，一共玩 {MARKET_ROUNDS} 轮。</li>
      <li>每轮只选一个摊位，暗出 0 至 {MARKET_MAX_BID} 枚筹码。交齐或到 {ROUND_HOURS} 小时就翻牌，没出价的玩家跳过这一轮。</li>
      <li>每个摊位由唯一出价最高的人拿分，最高价打平就流拍。出过的筹码都会扣除。</li>
      <li>全部轮次结束后总分最高的人获胜，同分并列。</li>
    </ol>
  </details>;
}

function Alert({ message }) {
  return message ? <p className="market-alert" role="alert">{message}</p> : null;
}

function RefreshButton({ refreshing, onClick }) {
  return <button className="market-button market-button--quiet" type="button" disabled={refreshing} onClick={onClick}>{refreshing ? '读取中…' : '刷新'}</button>;
}

function CreateRoom({ user, authReady, operation, onCreate }) {
  const [capacity, setCapacity] = useState(4);
  return <section className="market-panel market-create" aria-labelledby="market-create-title">
    <h2 id="market-create-title">开一桌</h2>
    <p className="market-muted">开房后把邀请链接发到群里，至少两人就能开局。</p>
    {user ? <form onSubmit={event => { event.preventDefault(); onCreate(capacity); }}>
      <fieldset className="market-fieldset">
        <legend>房间人数上限</legend>
        <div className="market-choice-row">{[2, 3, 4].map(size =>
          <button className="market-choice" key={size} type="button" aria-pressed={capacity === size} onClick={() => setCapacity(size)}>{size} 人</button>
        )}</div>
      </fieldset>
      <button className="market-button market-button--primary" type="submit" disabled={Boolean(operation)}>{operation === 'create' ? '正在开房…' : '创建房间'}</button>
    </form> : <button className="market-button market-button--primary" type="button" disabled={!authReady} onClick={() => openAuthModal()}>{authReady ? '登录后开房' : '正在确认登录…'}</button>}
  </section>;
}

function JoinByCode({ onOpen }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  return <section className="market-panel market-join" aria-labelledby="market-join-title">
    <h2 id="market-join-title">加入好友房</h2>
    <form onSubmit={event => {
      event.preventDefault();
      const code = roomCode(input);
      if (code) onOpen(code);
      else setError('请输入 10 位房间码，或粘贴完整邀请链接。');
    }}>
      <label htmlFor="market-room-code">房间码或邀请链接</label>
      <div className="market-input-row">
        <input id="market-room-code" value={input} onChange={event => { setInput(event.target.value); setError(''); }} type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="粘贴群友的邀请" required/>
        <button className="market-button market-button--quiet" type="submit">前往</button>
      </div>
      <Alert message={error}/>
    </form>
  </section>;
}

function roomListLabel(room) {
  if (room.status === 'waiting') return `${room.members.length} / ${room.capacity} 人已入座`;
  if (room.status === 'finished') return '查看积分与翻牌记录';
  if (room.myBid) return `第 ${room.round} 轮 · 等待翻牌`;
  return `第 ${room.round} 轮 · 轮到你出价`;
}

function Matches({ user, rooms, loadError, refreshing, onRefresh, onOpen }) {
  return <section className="market-panel market-matches" aria-labelledby="market-matches-title">
    <div className="market-panel-heading"><h2 id="market-matches-title">我的对局</h2>{user && <RefreshButton refreshing={refreshing} onClick={onRefresh}/>}</div>
    <Alert message={loadError}/>
    {rooms?.length ? <ul className="market-matches-list">{rooms.map(room =>
      <li key={room.code}><a href={roomUrl(room.code)} onClick={event => onOpen(event, room.code)}>
        <span><strong className="market-code">{room.code}</strong><small>{roomListLabel(room)}</small></span>
        <span className="market-tag" data-status={room.status}>{STATUS[room.status]}</span><ArcadeIcon name="chevron"/>
      </a></li>
    )}</ul> : <p className="market-empty">{!user ? '登录后可继续正在进行的对局。' : rooms ? '开房或加入好友的房间，就会在这里看到对局。' : loadError ? '暂时无法读取对局。' : '正在读取对局…'}</p>}
  </section>;
}

function MarketLobby({ user, authReady, onOpen }) {
  const { data, operation, actionError, loadError, refreshing, refresh, mutate } = useMarketData(user?.uid);
  async function create(capacity) {
    try {
      const result = await mutate('create', { capacity });
      if (result) onOpen(result.room.code, result.room);
    } catch { /* The request message remains visible next to the form. */ }
  }
  function matchLink(event, code) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    onOpen(code);
  }
  return <div className="market-lobby-grid">
    <div className="market-stack"><CreateRoom user={user} authReady={authReady} operation={operation} onCreate={create}/><Alert message={actionError}/><JoinByCode onOpen={onOpen}/></div>
    <Matches user={user} rooms={data?.rooms} loadError={loadError} refreshing={refreshing} onRefresh={refresh} onOpen={matchLink}/>
  </div>;
}

function Invite({ code }) {
  const [notice, setNotice] = useState('');
  const input = useRef(null);
  const url = new URL(roomUrl(code), location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('邀请链接已复制，可以发到群里。');
    } catch {
      if (!input.current) return;
      input.current.focus();
      input.current.select();
      try {
        if (document.execCommand('copy')) {
          setNotice('邀请链接已复制，可以发到群里。');
          return;
        }
      } catch { /* The selected field also supports native copy. */ }
      setNotice('链接已选中，可以手动复制。');
    }
  }
  return <div className="market-invite">
    <label htmlFor="market-invite-link">邀请链接</label>
    <div className="market-input-row">
      <input id="market-invite-link" ref={input} type="text" value={url} readOnly onFocus={event => event.target.select()}/>
      <button className="market-button market-button--quiet" type="button" onClick={copy}>复制邀请链接</button>
    </div>
    {notice && <p className="market-note" role="status">{notice}</p>}
  </div>;
}

function WaitingRoom({ room, isMember, operation, onJoin, onStart }) {
  const canJoin = room.members.length < room.capacity;
  const canStart = room.members.length >= 2;
  return <section className="market-panel market-waiting" aria-labelledby="market-waiting-title">
    <span className="market-tag" data-status="waiting">{STATUS.waiting}</span>
    <h2 id="market-waiting-title">{isMember ? '等群友来赴约' : '群友给你留了一个座位'}</h2>
    {isMember ? <>
      <p className="market-muted">把链接发给要一起玩的群友。开局后本桌就停止加人。</p>
      <Invite code={room.code}/>
      {room.hostId === room.viewerId ? <>
        <button className="market-button market-button--primary" type="button" disabled={!canStart || Boolean(operation)} onClick={onStart}>{operation === 'start' ? '正在开局…' : '开始对局'}</button>
        <p className="market-note">{canStart ? '已经可以开局，也可以再等等其他群友。' : '至少两位玩家入座后，房主可以开局。'}</p>
      </> : <p className="market-note" role="status">你已入座，等待房主开局。</p>}
    </> : <>
      <p className="market-muted">{canJoin ? '入座后等房主开局，你可以关掉网页，稍后回来出价。' : '这桌已满，可以回夜市大厅开新房。'}</p>
      <button className="market-button market-button--primary" type="button" disabled={!canJoin || Boolean(operation)} onClick={onJoin}>{operation === 'join' ? '正在入座…' : canJoin ? '加入房间' : '房间已满'}</button>
    </>}
  </section>;
}

function Players({ room }) {
  const waiting = room.status === 'waiting';
  const playing = room.status === 'playing';
  const players = waiting ? room.members : [...room.members].sort((a, b) => b.score - a.score);
  const emptySeats = waiting ? room.capacity - room.members.length : 0;
  return <aside className="market-panel market-players" aria-labelledby="market-players-title">
    <div className="market-panel-heading"><h2 id="market-players-title">{waiting ? '入座玩家' : '同桌积分'}</h2><span className="market-muted">{players.length}{waiting ? ` / ${room.capacity} 人` : ' 人'}</span></div>
    <ul>{players.map(player => <li key={player.id}>
      <span className="market-avatar" aria-hidden="true">{Array.from(player.name)[0]}</span>
      <span className="market-player-info"><strong>{player.name}{player.id === room.viewerId && <small>你</small>}</strong>
        {waiting ? player.id === room.hostId && <span>房主</span> : <span><Coin/> {player.chips} 筹码{playing && <> · <span data-submitted={player.submitted}>{player.submitted ? '已交' : '未交'}</span></>}</span>}
      </span>
      {!waiting && <span className="market-player-score"><strong>{player.score}</strong> 分</span>}
    </li>)}{Array.from({ length: emptySeats }, (_, index) => <li className="market-seat-empty" key={`seat-${index}`}><span className="market-avatar" aria-hidden="true">+</span><span>空位</span></li>)}</ul>
  </aside>;
}

function useDeadline(deadline, offset) {
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, deadline - offset - now);
  useEffect(() => {
    const delay = Math.max(0, Math.min(deadline - offset - Date.now(), 15_000));
    if (!remaining) return;
    const tick = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(tick);
  }, [deadline, offset, remaining]);
  return remaining;
}

function Deadline({ deadline, remaining }) {
  const minutes = Math.ceil(remaining / 60_000);
  const hours = Math.floor(minutes / 60);
  const label = [hours && `${hours} 小时`, minutes % 60 && `${minutes % 60} 分钟`].filter(Boolean).join(' ');
  return <time className="market-deadline" dateTime={new Date(deadline).toISOString()}>
    <ArcadeIcon name="time"/> <span>{label ? `剩余 ${label}` : '回合截止，等待结算'}<small>{DEADLINE_FORMAT.format(deadline)} 截止</small></span>
  </time>;
}

function RoundProgress({ round }) {
  return <ol className="market-progress" aria-label="对局进度">{Array.from({ length: MARKET_ROUNDS }, (_, index) => {
    const number = index + 1;
    return <li key={number} aria-current={number === round ? 'step' : undefined} data-complete={number < round} aria-label={`第 ${number} 轮${number < round ? '已完成' : ''}`}>{number}</li>;
  })}</ol>;
}

function ActiveRound({ room, offset, pending, operation, onBid, onRetry }) {
  const [stallId, setStallId] = useState(null);
  const [amount, setAmount] = useState(0);
  const remaining = useDeadline(room.deadline, offset);
  const joined = room.members.find(player => player.id === room.viewerId);
  const maxAmount = Math.min(MARKET_MAX_BID, joined?.chips ?? 0);
  const savedBid = room.myBid ?? pending;
  const selectedStall = savedBid?.stallId ?? stallId;
  const disabled = Boolean(savedBid || operation || !remaining);
  const submittedCount = room.members.filter(player => player.submitted).length;
  return <section className="market-panel market-round" aria-labelledby="market-round-title">
    <div className="market-panel-heading market-round-heading">
      <h2 id="market-round-title">第 {room.round} 轮 <span>/ {MARKET_ROUNDS}</span></h2>
      <Deadline deadline={room.deadline} remaining={remaining}/>
    </div>
    <RoundProgress round={room.round}/>
    <div className="market-round-status" role="status">
      {room.myBid ? <>出价已封存。已收齐 {submittedCount} / {room.members.length} 份出价。</> : pending ? '上次的出价尚未确认。重试会沿用同一次提交。' : remaining ? '选一处摊位，再决定花多少筹码。交齐或到时就翻牌。' : '正在等服务端结算。也可以点上方的刷新。'}
    </div>
    <form onSubmit={event => { event.preventDefault(); if (!disabled && stallId) onBid({ round: room.round, stallId, amount }); }}>
      <fieldset className="market-fieldset" disabled={disabled}>
        <legend className="market-sr-only">选择摊位</legend>
        <div className="market-stalls" data-count={room.stalls.length}>{room.stalls.map(stall =>
          <button type="button" className="market-stall" key={stall.id} data-stall={stall.id} aria-pressed={selectedStall === stall.id} onClick={() => setStallId(stall.id)}>
            <span className="market-stall-art" aria-hidden="true"/><span className="market-stall-content"><strong>{STALLS[stall.id] ?? stall.id}</strong><span><b>{stall.points}</b> 分</span></span>
          </button>
        )}</div>
      </fieldset>
      {savedBid ? <div className="market-bid-result"><span><strong>{STALLS[savedBid.stallId]}</strong> <Coin/> {savedBid.amount} 枚</span>
        {room.myBid ? <span className="market-tag" data-status="playing">等待翻牌</span> : <button className="market-button market-button--primary" type="button" disabled={Boolean(operation)} onClick={onRetry}>{operation === 'bid' ? '提交中…' : '重试提交'}</button>}
      </div> : <div className="market-bid-entry">
        <fieldset className="market-fieldset" disabled={disabled}><legend>投入筹码</legend>
          <div className="market-choice-row">{BID_AMOUNTS.map(value => <button className="market-choice" type="button" key={value} aria-pressed={value === amount} disabled={value > maxAmount} onClick={() => setAmount(value)}>{value}</button>)}</div>
        </fieldset>
        <button className="market-button market-button--primary" type="submit" disabled={disabled || !stallId}>提交出价</button>
      </div>}
    </form>
  </section>;
}

function History({ history, members }) {
  const names = new Map(members.map(member => [member.id, member.name]));
  if (!history.length) return null;
  return <section className="market-panel market-history" aria-labelledby="market-history-title">
    <h2 id="market-history-title">翻牌记录</h2>
    {[...history].reverse().map(({ round, stalls, skipped }) => <details key={round} open={round === history.at(-1).round}>
      <summary>第 {round} 轮翻牌</summary>
      <ul className="market-history-stalls">{stalls.map(stall => <li className="market-history-stall" key={stall.id}>
        <div><strong>{STALLS[stall.id] ?? stall.id}</strong><span>{stall.winnerId ? `${names.get(stall.winnerId)} +${stall.points} 分` : stall.bids.length ? '最高价打平 · 流拍' : '无人出价'}</span></div>
        {stall.bids.length > 0 && <ul className="market-history-bids">{stall.bids.map(({ playerId, amount }) => <li key={playerId}>{names.get(playerId)} <Coin/> {amount}</li>)}</ul>}
      </li>)}</ul>
      {skipped.length > 0 && <p className="market-note">跳过当轮：{skipped.map(id => names.get(id)).join('、')}</p>}
    </details>)}
  </section>;
}

function Finished({ room, onBack }) {
  const highest = Math.max(...room.members.map(player => player.score));
  const leaders = room.members.filter(player => player.score === highest);
  return <section className="market-panel market-finished" aria-labelledby="market-result-title">
    <span className="market-tag" data-status="finished">对局结束</span>
    <h2 id="market-result-title">{leaders.map(player => player.name).join('、')}{leaders.length > 1 ? '并列第一' : '夺得头名'}</h2>
    <p className="market-muted">最终得分 <strong>{highest}</strong> 分</p>
    <a className="market-button market-button--quiet" href="/market/" onClick={onBack}>回夜市大厅</a>
  </section>;
}

function confirmedBid(room, bid) {
  if (room.round === bid.round && room.myBid?.stallId === bid.stallId && room.myBid.amount === bid.amount) return true;
  const settlement = room.history.find(result => result.round === bid.round);
  const stall = settlement?.stalls.find(result => result.id === bid.stallId);
  return stall?.bids.some(result => result.playerId === room.viewerId && result.amount === bid.amount) ?? false;
}

function MarketRoom({ user, code, initialRoom, onBack }) {
  const { data, offset, loadError, actionError, refreshing, operation, refresh, mutate, clearActionError } = useMarketData(user.uid, code, initialRoom);
  const [pending, setPending] = useState(() => readPendingBid(user.uid, code));
  const room = data?.room;
  const pendingIsCurrent = room?.status === 'playing' && pending?.round === room.round && !room.myBid;

  useEffect(() => {
    if (pending && room && !pendingIsCurrent) {
      if (confirmedBid(room, pending)) clearActionError();
      clearPendingBid(user.uid, code, pending.actionId);
      setPending(null);
    }
  }, [clearActionError, code, pending, pendingIsCurrent, room, user.uid]);

  async function run(action) {
    try { await mutate(action, {}); } catch { /* Keep the request message visible. */ }
  }

  async function sendBid(bid) {
    savePendingBid(user.uid, code, bid);
    setPending(bid);
    try {
      const result = await mutate('bid', bid);
      if (!result) return;
    } catch (error) {
      if (uncertainRequest(error) || error.status === 401 || error.code === 'market/account-changed') return;
    }
    clearPendingBid(user.uid, code, bid.actionId);
    setPending(saved => saved?.actionId === bid.actionId ? null : saved);
  }

  return <div className="market-room">
    <div className="market-room-tools"><a className="market-back" href="/market/" onClick={onBack}>← 夜市大厅</a><RefreshButton refreshing={refreshing} onClick={refresh}/></div>
    <Alert message={actionError || loadError}/>
    {room ? <div className="market-room-grid">
      <div className="market-stack">
        {room.status === 'waiting' && <WaitingRoom room={room} isMember={room.members.some(player => player.id === room.viewerId)} operation={operation} onJoin={() => run('join')} onStart={() => run('start')}/>}
        {room.status === 'playing' && <ActiveRound key={room.round} room={room} offset={offset} pending={pendingIsCurrent ? pending : null} operation={operation}
          onBid={bid => sendBid({ ...bid, actionId: crypto.randomUUID() })} onRetry={() => sendBid(pending)}/>}
        {room.status === 'finished' && <Finished room={room} onBack={onBack}/>}
        <History history={room.history} members={room.members}/>
      </div>
      <Players room={room}/>
    </div> : !loadError && <p className="market-empty" role="status">正在读取房间…</p>}
  </div>;
}

function RoomLogin({ authReady }) {
  return <section className="market-panel market-login" aria-labelledby="market-login-title">
    <h2 id="market-login-title">登录后入座</h2>
    <p className="market-muted">用格间账号加入好友的房间，换设备也能继续出价。</p>
    <button className="market-button market-button--primary" type="button" disabled={!authReady} onClick={() => openAuthModal()}>{authReady ? '登录或注册' : '正在确认登录…'}</button>
  </section>;
}

export default function Market() {
  const user = useUser();
  const [route, setRoute] = useState(readRoute);
  const [createdRoom, setCreatedRoom] = useState(null);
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
    const updateRoute = () => setRoute(readRoute());
    window.addEventListener('popstate', updateRoute);
    return () => window.removeEventListener('popstate', updateRoute);
  }, []);

  useEffect(() => { document.title = `${route.code ? `房间 ${route.code} · ` : ''}石桥夜市 · 格间`; }, [route.code]);

  function openRoom(code, room) {
    setCreatedRoom(room ? { accountId: user?.uid, room } : null);
    history.pushState(null, '', roomUrl(code));
    setRoute(readRoute());
    window.scrollTo(0, 0);
  }

  function back(event) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    setCreatedRoom(null);
    history.pushState(null, '', '/market/');
    setRoute(readRoute());
    window.scrollTo(0, 0);
  }

  const initialRoom = createdRoom?.room.code === route.code && createdRoom.accountId === user?.uid ? createdRoom.room : null;
  return <div className="market-page">
    <Header back={route.code || route.invalid ? back : null}/>
    <main className="market-wrap market-main">
      <Hero code={route.code} invalid={route.invalid}/>
      {authError && !user && <div className="market-auth-error"><Alert message="暂时无法确认登录状态。"/><RefreshButton refreshing={!authReady} onClick={() => { setAuthReady(false); setAuthError(''); setAuthAttempt(value => value + 1); }}/></div>}
      {route.invalid ? <section className="market-panel market-login"><h2>邀请链接无效</h2><a className="market-button market-button--quiet" href="/market/" onClick={back}>回夜市大厅</a></section>
        : route.code ? (user ? <MarketRoom key={`${user.uid}:${route.code}`} user={user} code={route.code} initialRoom={initialRoom} onBack={back}/> : <RoomLogin authReady={authReady}/>)
        : <MarketLobby key={user?.uid ?? 'guest'} user={user} authReady={authReady} onOpen={openRoom}/>}
      <Rules/>
    </main>
    <Account/><div id="toast" className="toast" role="status" aria-live="polite"/>
  </div>;
}
