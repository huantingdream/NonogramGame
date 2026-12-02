import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { roadView, STAT_NAMES } from '../../shared/jianghu/road.js';
import { CHAPTERS } from '../../shared/jianghu/road-story.js';
import { Account } from '../components/Account.jsx';
import { initTheme } from '../core/theme.js';
import { Header, useBell } from './AdventureHeader.jsx';
import { Actor, Icon } from './Art.jsx';
import { FateWheel } from './FateWheel.jsx';
import { Archive, Bag, Character, History, Manual, RoadDialog, statIcons } from './RoadPanels.jsx';
import { useFirstGuide } from './useFirstGuide.js';
import { useJianghu } from './useJianghu.js';
import { useMoveKeys, harmSummary } from './MoveGuide.jsx';
import './jianghu.css';
import './first-journey.css';
import './road.css';

function Stage({ view }) {
  const battle = view.phase === 'combat';
  const { scene, place } = view.chapter;
  return <div className="jh-stage road-stage" data-phase={battle ? 'combat' : 'journey'}>
    <img src={'/assets/jianghu/' + scene + '.webp'} width="1440" height="480" alt={place + '风景'} fetchPriority="high"/>
    <div className="jh-location"><Icon name="map" size={18}/>{place}</div>
    <div className="jh-cast" aria-hidden="true"><span className="jh-cast-hero"><Actor school={view.fate.identity.sectId} stance={battle ? 'fight' : 'rest'}/></span>
      <span className={battle ? 'jh-cast-foe' : 'jh-cast-guest'}><Actor school={battle ? 'foe' : 'traveler'} stance={battle ? 'fight' : 'rest'}/></span></div>
  </div>;
}

function Hint({ children, skip }) {
  return <aside className="road-hint"><Icon name="book" size={17}/><span>{children}</span><button className="road-link" onClick={() => skip(true)}>收起指引</button></aside>;
}

function Encounter({ view, choose, busy }) {
  return <><div className="road-event-title"><small>{view.chapter.name} · 眼前的事</small><h2 tabIndex="-1" data-road-heading>{view.event.title}</h2></div>
    <p className="road-narrative">{view.event.text}</p>
    {(view.event.after || view.event.origin || view.event.identity) &&
      <p className="road-connection"><Icon name="road" size={17}/><span>{view.event.after ? '上回留下的缘分' : view.event.identity ? view.fate.identity.name : view.fate.origin.name} · {view.trigger.detail}。</span></p>}
    <details className="road-reason"><summary>相遇缘由 <span>出现率 {view.trigger.chance}%</span></summary>
      <p>{view.trigger.reason}。在这里符合条件的际遇里，这一件占 {view.trigger.weight}/{view.trigger.totalWeight}。</p></details>
    <div className="road-choice-heading"><h3>你怎么做？</h3><small>办成机会</small></div>
    <div className="road-options">{view.choices.map(row =>
      <button key={row.id} disabled={busy} data-road-choice={row.id} data-combat={row.combat ? 'true' : undefined} title={row.reason} onClick={() => choose(row.id)}>
        <Icon name={statIcons[row.stat]} size={22}/><strong>{row.label}</strong><span>{row.combat && '交手 · '}{STAT_NAMES[row.stat]} {view.stats[row.stat]}</span><b>{row.chance}%</b>
      </button>)}</div></>;
}

function Battle({ view, choose, auto, setAuto, busy }) {
  const b = view.combat;
  return <div className="road-battle"><small>交手 · 第 {b.round} 回合</small><h2 tabIndex="-1" data-road-heading>对阵{b.enemyName}</h2>
    <p>{view.result.text}</p>
    <div className="road-vitals">{[['你',b.hp,b.maxHp],[b.enemyName,b.enemyHp,b.enemyMaxHp]].map(([name,value,max]) =>
      <label key={name}>{name}<b>{value} / {max}</b><progress value={value} max={max}/></label>)}</div>
    <div className="road-panel-heading"><span>对手使出<b>{b.intent}</b> · 劲力 {b.focus}/3</span><button data-road-auto aria-pressed={auto} onClick={() => setAuto(!auto)}>{auto ? '停下接手' : '自动战斗'}</button></div>
    {b.lastMove && <p className="road-last-move">上一手 · {b.lastMove.label}，{harmSummary(b.lastMove)}</p>}
    <div className="road-moves">{b.moves.map((move, i) => <button key={move.id} data-choice={move.id} data-road-choice={move.id} disabled={busy || auto || move.disabled} onClick={() => choose(move.id)}>
      <strong>{move.label}<kbd>{i+1}</kbd></strong><small>{move.disabled ? '需要 2 点劲力' : harmSummary(move)}</small></button>)}</div>
  </div>;
}

function Receipt({ view, next, equip, busy }) {
  const r = view.result;
  const worn = r.reward && view.equipment[r.reward.slot]?.id === r.reward.id;
  return <div className="road-receipt"><small>第 {view.index+1} 幕经过 · {view.event.title}</small>
    <h2 data-road-heading tabIndex="-1">{r.battle ? r.battle === 'win' ? '交手取胜' : '交手失利' : r.success ? '事情办成了' : '事情起了变化'}</h2>
    <p><strong>你选择了「{r.choiceLabel}」。</strong>{r.text}</p>{r.battleText && <p>{r.battleText}</p>}
    <div className="road-check" data-road-roll><Icon name={statIcons[r.stat]} size={20}/>{STAT_NAMES[r.stat]}判定 · 把握 {r.chance}% · 掷得 {r.roll} <b>{r.success ? '办成' : '失手'}</b></div>
    <div className="road-rewards"><span><Icon name="coin" size={19}/>+{r.coins} 文</span>{r.reward && <span><Icon name={r.reward.icon} size={19}/>{r.reward.name}
      <button className="road-link" disabled={worn || busy} data-road-equip={r.reward.id} onClick={() => equip(r.reward.id)}>{worn ? '已穿戴' : '穿上'}</button></span>}</div>
    <button className="road-primary road-next" data-road-next disabled={busy} onClick={next}>{view.index + 1 < view.total ? '下一幕 · ' + CHAPTERS[view.index+1].name : '抵达石桥 · 看结局'} <span aria-hidden="true">→</span></button>
  </div>;
}

function Ending({ view, restart, busy, journal }) {
  return <div className="road-ending" data-road-ending><small>春渡送粮 · 全篇终</small><h2 tabIndex="-1" data-road-heading>{view.ending.title}</h2><p>{view.ending.text}</p>
    <p className="road-muted">同行九幕，有 {view.log.filter(row => row.success).length} 次办成了你想做的事。</p>
    <div className="road-end-actions"><button onClick={journal}>翻阅这趟行记</button><button className="road-primary" disabled={busy} onClick={restart}>再转一世</button></div></div>;
}

function RoadPlay({ view, legacy, act, busy, panel, setPanel, skipped, skip, bell }) {
  const [auto, setAuto] = useState(false);
  const [closed, setClosed] = useState(null);
  const article = useRef(null);
  const previousPhase = useRef(view.phase);
  const combat = view.phase === 'combat';
  const battleReport = view.phase === 'result' && Boolean(view.result.battle) && closed !== view.index;
  const showBattle = battleReport && !panel;
  const choose = id => act({ type:'roadChoice', step:view.step, choiceId:id });
  const next = () => act({ type:'roadContinue', step:view.step });
  const equip = itemId => act({ type:'roadEquip', step:view.step, itemId });
  const closePanel = () => setPanel(null);
  useMoveKeys(article, combat && !auto && !panel && !busy);
  useEffect(() => {
    if (previousPhase.current !== view.phase) {
      if ((view.phase === 'result' || view.phase === 'ending') && bell.on) bell.ring();
      if (!battleReport && !panel) article.current?.querySelector('[data-road-heading]')?.focus({preventScroll:true});
      previousPhase.current = view.phase;
    }
  }, [view.phase, battleReport, panel, bell]);
  useEffect(() => {
    if (!auto) return;
    if (!combat || panel || document.hidden || document.querySelector('dialog[open]')) { setAuto(false); return; }
    const stop = () => setAuto(false);
    const modal = new MutationObserver(() => { if (document.querySelector('dialog[open]')) stop(); });
    modal.observe(document.body, {subtree:true, attributes:true, attributeFilter:['open']});
    document.addEventListener('visibilitychange', stop);
    window.addEventListener('pagehide', stop);
    const timer = busy ? null : window.setTimeout(async () => {
      if (document.hidden || document.querySelector('dialog[open]')) { stop(); return; }
      if (!await act({type:'roadChoice', step:view.step, choiceId:view.combat.autoMove})) stop();
    }, 630);
    return () => { clearTimeout(timer); modal.disconnect(); document.removeEventListener('visibilitychange', stop); window.removeEventListener('pagehide', stop); };
  }, [auto, combat, panel, view.step, view.combat?.autoMove, busy, act]);
  const history = <History view={view} legacy={legacy} openArchive={() => setPanel('archive')}/>;
  const character = <Character view={view} openBag={() => setPanel('bag')}/>;
  const last = view.log.at(-1);
  const ending = view.phase === 'ending';
  const hint = view.phase === 'event' && view.index === 0 ? '选一个你想做的办法。旁边的百分数是办成的机会；失手也能继续。' :
    combat && !view.log.some(row => row.battle) ? '先看敌方来招，再手动出招。想让侠客自己打，点「自动战斗」。' :
    view.phase === 'result' && view.index === 0 ? '第一幕已经记入行路记。可以先穿上收获的装备，再进下一幕。' : null;
  return <><header className="road-mast"><div className="road-title"><span className="jh-seal" aria-hidden="true">江<br/>湖</span><div><small>江湖行记</small><h1>春渡送粮</h1></div></div>
    <nav className="road-route" aria-label="行程进展">{['芦渡装船','竹岭接力','石桥开仓'].map((label,i) => <span key={label} data-current={Math.floor(view.index/3)===i} data-done={Math.floor(view.index/3)>i}>{label}</span>)}</nav>
    <div className="road-tools"><button data-road-open="character" onClick={() => setPanel('character')}><Icon name="jade" size={18}/>人物</button>
      <button data-road-open="bag" onClick={() => setPanel('bag')}><Icon name="bag" size={18}/>行囊</button><button data-road-open="history" onClick={() => setPanel('history')}><Icon name="book" size={18}/>行记</button></div></header>
    <div className="road-layout"><aside className="road-side road-left">{character}</aside>
      <article className="road-page" ref={article} data-road-phase={view.phase} data-road-step={view.step}>
        <Stage view={view}/>
        <div className="road-goal"><span>{view.chapter.chapter} <i>·</i> 第 {view.index+1}/{view.total} 幕</span><strong>{view.chapter.goal}</strong></div>
        <div className="road-leaf" key={view.index}>
          {view.phase === 'event' && <><p className="road-bridge">{view.chapter.opening}</p>
            {last && <details className="road-previous"><summary>上一幕 · {last.choiceLabel}</summary><p>{last.text} {last.battleText}</p></details>}
            <Encounter view={view} choose={choose} busy={busy}/></>}
          {combat && <Battle view={view} choose={choose} busy={busy} auto={auto} setAuto={setAuto}/>}
          {view.phase === 'result' && <Receipt view={view} next={next} equip={equip} busy={busy}/>}
          {ending && <Ending view={view} busy={busy} journal={() => setPanel('history')} restart={() => act({type:'drawFate',step:view.step})}/>}
          {hint && !skipped && <Hint skip={skip}>{hint}</Hint>}
        </div>
      </article><aside className="road-side road-right">{history}</aside></div>
    {panel === 'character' && <RoadDialog title="人物栏" close={closePanel}>{character}</RoadDialog>}
    {panel === 'bag' && <RoadDialog title="行囊" close={closePanel}><Bag view={view} busy={busy} act={act}/></RoadDialog>}
    {panel === 'history' && <RoadDialog title="这趟行记" close={closePanel}>{history}</RoadDialog>}
    {showBattle && <RoadDialog title="交手结算" data-road-battle-result close={() => setClosed(view.index)}>
      <Receipt view={view} next={next} equip={equip} busy={busy}/></RoadDialog>}</>;
}

export default function RoadGame() {
  const {save, user, ready, busy, act, error, refresh} = useJianghu();
  const scope = user?.uid || 'guest';
  const [active, setActive] = useState(null);
  const panel = active?.scope === scope ? active.name : null;
  const setPanel = name => setActive(name ? {scope, name} : null);
  const [skipped, skip] = useFirstGuide(scope + ':spring-road');
  const [largeType, setLargeType] = useState(() => {
    try { return localStorage.getItem('gejian:jianghu:large-type') === 'on'; } catch { return false; }
  });
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-large-type', largeType);
    return () => document.documentElement.removeAttribute('data-large-type');
  }, [largeType]);
  const toggleType = () => {
    try { localStorage.setItem('gejian:jianghu:large-type', largeType ? 'off' : 'on'); } catch {}
    setLargeType(!largeType);
  };
  useEffect(initTheme, []);
  const bell = useBell();
  const view = useMemo(() => roadView(save), [save]);
  const opening = !view || view.phase === 'draft';
  const legacy = save?.version === 4 ? save.legacy : save;
  return <div className="jh-app road-app"><Header bell={bell} saveLabel={ready && (user ? ['账号','云存档'] : ['本机','游客存档'])} largeType={largeType}
    onToggleType={toggleType} canRead={ready} openManual={() => setPanel('manual')}/>
    <main className="road-shell" data-road-shell>
      {error && <div role="alert" className="jh-error">{error} <button onClick={refresh}>重新读取</button></div>}
      {!ready ? !error && <p role="status">正在打开江湖行记…</p> : opening ?
        <><FateWheel key={scope} save={save} act={act} busy={busy}/>{legacy && <button className="road-link road-archive-link" onClick={() => setPanel('archive')}>翻看旧江湖档案</button>}</> :
        <RoadPlay key={scope + ':' + view.seed} view={view} act={act} busy={busy} legacy={legacy} bell={bell} panel={panel} setPanel={setPanel} skipped={skipped} skip={skip}/>}
    </main>{panel === 'manual' && <RoadDialog title="随行手册" close={() => setPanel(null)}><Manual skipped={skipped} toggle={skip} close={() => setPanel(null)}/></RoadDialog>}
    {panel === 'archive' && legacy && <RoadDialog title="旧江湖档案" close={() => setPanel(null)}><Archive save={legacy}/></RoadDialog>}
    <Account/><div className="toast" id="toast" role="status" aria-live="polite"/></div>;
}
