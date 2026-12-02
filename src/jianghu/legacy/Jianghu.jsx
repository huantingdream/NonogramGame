import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ALL_CLUES, ALL_ENDINGS, ALL_ROUTES, CASES, ITEMS, SECTS, TECHNIQUES, availableLeads, canSwitchCase, getCase, battleResultAfterChoice, journeyView, levelFor, nextClue, statsFor } from '../../../shared/jianghu/index.js';
import { chooseAutoMove } from '../../../shared/jianghu/auto-combat.js';
import { Header, useBell } from '../AdventureHeader.jsx';
import { Account } from '../../components/Account.jsx';
import { Modal } from '../../components/Modal.jsx';
import { initTheme } from '../../core/theme.js';
import { Actor, Icon, Portrait, attributes, lookup } from '../Art.jsx';
import { ProofScene, Training, regionIcon } from './CaseScenes.jsx';
import { RouteChoices } from './Dispatch.jsx';
import { BattleResult } from './BattleResult.jsx';
import { MoveGuide, harmSummary, moveKeys, useMoveKeys } from '../MoveGuide.jsx';
import { HeroPanel } from './HeroPanel.jsx';
import { FirstJourneyHint, FirstJourneyManual } from './FirstJourneyHelp.jsx';
import { firstLesson } from './first-journey.js';
import { useFirstGuide } from '../useFirstGuide.js';
import { useScreen } from '../useScreen.js';
import { Chronicle } from './Chronicle.jsx';
import { Attributes, Inventory, Journal, TechniqueList } from './InventoryJournal.jsx';
import { useJianghu } from '../useJianghu.js';
import '../jianghu.css';
import './journey-layout.css';
import './journey-reading.css';
import './workspace-layout.css';
import './case-desk.css';

const sceneFiles = { inn: 'inn', ferry: 'ferry', bamboo: 'bamboo', snow: 'manor' };
const styleNames = { sword: '先手追击', blade: '重刀破防', fist: '格挡反击' };
const combatIcons = { guard: 'guard', skill: 'jade', retreat: 'road' };
const phaseNames = { event: '路上奇遇', combat: '交手', clue: '查案', return: '收束' };
const tabs = [['inn', '客栈', 'inn'], ['bag', '行囊', 'bag'], ['journal', '江湖志', 'book']];

function focusPhonePanel(selector) {
  if (!window.matchMedia('(max-width: 680px)').matches) return;
  requestAnimationFrame(() => {
    const panel = document.querySelector(selector);
    panel?.focus({ preventScroll: true });
    const bounds = panel?.getBoundingClientRect();
    if (bounds && (bounds.top < 0 || bounds.top > innerHeight * .65)) {
      panel.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  });
}

function focusNextStep(automatic = false) {
  requestAnimationFrame(() => {
    if (document.hidden || document.querySelector('dialog[open]') || (automatic && document.querySelector('[data-journey-phase="combat"]'))) return;
    const next = document.querySelector('.jh-story-heading') || document.querySelector('.jh-report');
    if (!next) return;
    next.focus({ preventScroll: true });
    const bounds = next.getBoundingClientRect();
    const choice = document.querySelector('.jh-choices button:enabled')?.getBoundingClientRect();
    if (window.matchMedia('(max-width: 680px)').matches &&
        (bounds.top < 0 || bounds.top >= innerHeight * .65 || choice?.bottom > innerHeight)) {
      next.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  });
}

function Stage({ sect, route, chapter, phase, turn }) {
  const scene = route?.scene || chapter?.scene || sceneFiles[chapter?.id || 'inn'];
  const fighting = phase === 'combat';
  const visitor = route?.id === 'snow-court' ? 'lord' : chapter?.id === 'ferry' ? 'boatman' : 'traveler';
  return <div className="jh-stage" data-phase={phase}>
    <img src={'/assets/jianghu/' + scene + '.webp'} alt={(chapter?.place || '芦渡客栈') + '的像素风景'} fetchPriority="high" width="1440" height="480"/>
    <div className="jh-location"><Icon name={chapter ? regionIcon(chapter.id) : 'inn'} size={23}/>{chapter?.place || '芦渡客栈'}</div>
    <div key={turn} className="jh-cast" aria-hidden="true"><span className="jh-cast-hero"><Actor school={sect.id} stance={fighting ? 'fight' : 'rest'}/></span>
      {fighting ? <span className="jh-cast-foe"><Actor school={route.id === 'snow-court' ? 'lord' : 'foe'} stance="fight"/></span> :
        route && <span className="jh-cast-guest"><Actor school={visitor}/></span>}
    </div>
  </div>;
}

function InnScene({ save, sect, introduce = false }) {
  const dossier = getCase(save);
  const ending = lookup(dossier.endings, save?.endingId);
  const clue = nextClue(save);
  const chapter = lookup(dossier.chapters, clue?.chapterId);
  const phone = useScreen('(max-width: 680px)');
  const intro = !save ? '掌柜递来一封湿透的信：“昨夜一船赈冬银没了。老船夫还守着渡口，劳你走一趟，听他亲口说。”' :
        ending ? (dossier.id === 'theatre' ? '末场锣声已歇。再访戏楼，听听留在后台的人如何说起这一晚。' : '你的断案已记入江湖志。看看谁送来了新的口信，也可重返听雪中庭，再议镖银的去向。') :
        chapter?.description || '镖银已经送抵芦渡。重返听雪中庭，与庄主商定这桩案子的收尾。';
  return <section className="jh-scene-card" aria-label="客栈">
    <Stage sect={sect} phase="rest" chapter={dossier.id === 'theatre' ? (chapter || dossier.chapters.at(-1)) : null} route={dossier.id === 'theatre' ? lookup(dossier.routes, clue?.routeId) || dossier.routes.at(-1) : null}/>
    <div className="jh-caption">
      {!save && <div className="jh-caption-meta"><span><i/>序章</span></div>}
      <h2>{!save ? '一封迟到的镖信' : ending ? ending.name : chapter?.name || dossier.name}</h2>
      {phone && save && canSwitchCase(save) ? <details className="jh-inn-recap"><summary>章节前情</summary><p>{intro}</p></details> : <p>{intro}</p>}
      {introduce && <ol className="jh-first-path" aria-label="一趟江湖怎么玩">
        <li><Icon name="map" size={18}/>选路出发</li><li><Icon name="clue" size={18}/>沿途查案</li><li><Icon name="bag" size={18}/>归来换装</li>
      </ol>}
    </div>
  </section>;
}

function Vitals({ label, value, max, side }) {
  return <div className={'jh-vital jh-' + side}><div><strong>{label}</strong><span><b>{value}</b> / {max}</span></div>
    <progress max={max} value={value} aria-label={label}/></div>;
}

function Duel({ combat, hint }) {
  return <section className="jh-duel" aria-label="交手局势">
    <div className="jh-fighters">
      <Vitals label="你的气血" value={combat.hp} max={combat.maxHp} side="hero"/>
      <Vitals label="对手气血" value={combat.enemyHp} max={combat.enemyMaxHp} side="enemy"/>
    </div>
    <div className="jh-duel-read"><div className="jh-enemy-intent">
      <strong>对手 · {combat.intent}</strong><span>{hint}</span>
    </div></div>
    {combat.objective && <div className="jh-combat-goal" data-objective={combat.objective.status}>
      <Icon name={combat.objective.status === 'saved' ? 'seal' : 'clue'} size={18}/>
      <div><strong>{combat.objective.label}</strong>　{combat.objective.status === 'pending' ? combat.objective.hint :
        combat.objective.status === 'saved' ? '已保全' : '未能保全'}</div></div>}
  </section>;
}

function LastExchange({ exchange }) {
  return <div className="jh-round-note" aria-live="polite" aria-atomic="true">
    <div>上一招<strong>{exchange.moveName}</strong></div>
    {exchange.talents?.length > 0 && <small className="jh-proc">使出{exchange.talents.join('、')}</small>}
    <div><span>伤敌 <b>{exchange.harm}</b></span><span>{exchange.taken ? <>自身受伤 <b>{exchange.taken}</b></> : '自身无伤'}</span></div>
  </div>;
}

function Journey({ view, save, sect, busy, readingPanel, choose, showBag, showJournal, guidance }) {
  const [auto, setAuto] = useState(false);
  const [guideStep, setGuideStep] = useState(null);
  const sceneRef = useRef(null);
  const compact = useScreen('(max-width: 680px) and (max-height: 780px)');
  const { step } = view, tripId = save.trip.id;
  const guideOpen = guideStep === step && !busy && !readingPanel;
  const manualKeys = Boolean(view.combat) && !busy && !readingPanel && !auto;
  useMoveKeys(sceneRef, manualKeys);
  const move = auto ? chooseAutoMove(view) : null;
  useEffect(() => {
    if (!auto) return;
    const stop = () => setAuto(false);
    if (readingPanel) { stop(); return; }
    const onVisibility = () => { if (document.hidden) stop(); };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stop);
    // Schedule one turn only. The next turn uses the acknowledged save and new intent.
    const timer = !busy && move ? window.setTimeout(async () => {
      if (document.hidden || !await choose(tripId, step, move, true)) stop();
    }, 700) : null;
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stop);
    };
  }, [auto, busy, choose, move, readingPanel, step, tripId]);
  const dossier = getCase(save);
  const route = lookup(ALL_ROUTES, view.routeId);
  const lastAction = !view.afterCombat && view.recent.findLast(line => line !== view.text);
  const heading = {
    event: '你怎么做', combat: auto ? '自动出招中' : '选择招式', return: '下一步',
    clue: view.clueId === dossier.clues.at(-1).id ? '如何结案' : '如何取证',
  }[view.phase];
  const weapon = lookup(ITEMS, save.equipment.weapon);
  const stats = statsFor(save);
  const hp = (view.combat ?? view.heroVitals)?.hp ?? stats.hp;
  return <><article ref={sceneRef} className="jh-scene-card jh-journey" aria-label="当前冒险" data-journey-phase={view.phase} data-step={view.step} tabIndex={-1}>
    <div className="jh-scene-column">
    <Stage sect={sect} route={route} chapter={lookup(dossier.chapters, route.chapterId)} phase={view.phase} turn={view.step}/>
    <div className="jh-caption jh-story-copy">
      <div className="jh-caption-meta"><span><i/>{phaseNames[view.phase]}{view.combat ? ' · 第 ' + view.combat.round + ' 回合' : ''}</span>
        <small>{route.name}{guidance && view.phase === 'event' && ' · 盘缠 ' + save.coins + ' 文'}</small></div>
      <h2 className="jh-story-heading" tabIndex={-1}>{view.combat ? view.combat.enemyName : view.title}</h2>
      {!view.combat && (view.inference ? <><p><strong className="jh-last-action-label">查明</strong>{view.inference}</p>
        {view.phase === 'clue' && <details className="jh-inn-recap"><summary>现场原话</summary><p>{view.text}</p></details>}</> : <p>{view.text}</p>)}
      {view.combat && guidance}
      {view.combat?.lastExchange ? <LastExchange exchange={view.combat.lastExchange}/> : lastAction && !view.inference &&
        (compact && guidance && view.combat ? <details className="jh-inn-recap"><summary>刚才的经过</summary><p>{lastAction}</p></details> :
          <div className="jh-turn-result" aria-live="polite"><p><strong className="jh-last-action-label">上一步</strong>{lastAction}</p></div>)}
    </div></div>
    <div className="jh-action-column">
      {view.combat && <Duel combat={view.combat} hint={view.text}/>}
      {guidance && !view.combat ? guidance : <div className="jh-choice-heading"><h3>{view.combat ? <button type="button" className="jh-guide-trigger" data-show-moves
        aria-label="查看本回合拆招" aria-haspopup="dialog" disabled={busy}
        onClick={() => { setAuto(false); setGuideStep(step); }}>拆招<span className="jh-guide-mark" aria-hidden="true">?</span></button> : heading}</h3>
        {view.combat && <span className="jh-focus-value"><Icon name="jade" size={17}/>劲力 {view.combat.focus}/{view.combat.maxFocus}</span>}
        {view.combat && <button type="button" className="jh-auto-combat" data-auto-combat aria-pressed={auto}
          title={auto ? '从下一招开始手动操作' : '让侠客为本场交手选招'} onClick={() => setAuto(on => !on)}>
          <span aria-hidden="true"/>{auto ? '切回手动' : '自动战斗'}
        </button>}
        {view.phase === 'event' && <small><Icon name="coin" size={16}/>盘缠 {save.coins} 文</small>}
      </div>}
      <div className="jh-choices" role="group" aria-label={heading} aria-describedby={guidance ? 'jh-first-advice' : undefined}>{view.choices.map(choice =>
        <button key={view.step + '-' + choice.id} type="button" data-choice={choice.id} data-unavailable={choice.disabled || undefined}
          aria-label={choice.label} aria-describedby={choice.hint ? 'jh-hint-' + choice.id : undefined}
          aria-keyshortcuts={manualKeys && !choice.disabled ? moveKeys[choice.id] : undefined}
          disabled={busy || choice.disabled} onClick={() => { setAuto(false); void choose(tripId, step, choice.id); }}>
          {view.combat && <Icon name={combatIcons[choice.id] || sect.id} size={24}/>}
          <span className="jh-choice-copy"><strong>{choice.label}</strong>{choice.hint && <small id={'jh-hint-' + choice.id}>{!view.combat && choice.disabled && <b>盘缠不足 · </b>}{choice.forecast ? harmSummary(choice.forecast) : choice.hint}</small>}</span>
          <span className="jh-choice-arrow" aria-hidden="true">{view.combat && moveKeys[choice.id] ?
            (manualKeys && !choice.disabled && <kbd>{moveKeys[choice.id]}</kbd>) : '→'}</span>
        </button>)}</div>
    </div>
    <div className="jh-travel-summary">
      <Attributes stats={{ ...stats, hp }}/>
      <div className="jh-travel-links"><button className="jh-plain" onClick={showBag}><Icon name={weapon.icon} size={20}/>{weapon.name} →</button>
        <button className="jh-plain" onClick={showJournal}><Icon name="clue" size={20}/>案卷 {save.clues.length}/{dossier.clues.length} →</button></div>
    </div>
  </article>{view.combat && <MoveGuide open={guideOpen} close={() => setGuideStep(null)} combat={view.combat} choices={view.choices}/>}</>;
}

function ChooseSect({ id, select, create, busy, guidance }) {
  const choice = lookup(SECTS, id);
  return <section className="jh-panel jh-enroll"><header className="jh-section-title"><Icon name="seal" size={30}/><h2>择一门入江湖</h2></header>
    {guidance || <p className="jh-muted">门派决定你的身份、本门武学和一段旧事，拜师后固定。</p>}
    <div className="jh-sects" role="group" aria-label="选择门派" aria-describedby={guidance ? 'jh-first-advice' : undefined}>{SECTS.map(sect =>
      <button key={sect.id} className="jh-sect" aria-pressed={sect.id === id} onClick={() => select(sect.id)}>
        <Icon name={sect.id} size={34}/><strong>{sect.name}</strong><small>{styleNames[sect.id]}</small></button>)}</div>
    <div className="jh-sect-preview">
      <div className="jh-sect-heading"><span className="jh-portrait"><Portrait school={id}/></span><div><small>{choice.name}</small><h3>{choice.identity}</h3></div></div>
      <p>{choice.description}</p><details className="jh-school-moves"><summary>本门武学 · {choice.techniqueIds.map(move => lookup(TECHNIQUES, move).name).join('、')}</summary><TechniqueList sect={choice}/></details>
    </div>
    <button className="jh-primary" disabled={busy} onClick={() => create(id)}>拜入{choice.name}<span aria-hidden="true">→</span></button>
  </section>;
}

function reportBook(report) { return CASES.find(book => book.routes.some(route => route.id === report.routeId)); }

function Report({ save, reviewGear, prepare, close, act, busy, guidance }) {
  const report = save.lastReport;
  const [logPage, setLogPage] = useState(null);
  const pageSize = 3, totalPages = Math.ceil(report.lines.length / pageSize);
  const start = (logPage ?? 0) * pageSize;
  const dossier = reportBook(report);
  const sameCase = dossier.id === getCase(save).id;
  const witness = sameCase && !save.trip && availableLeads(save).find(lead => lead.kind === 'witness' && lead.routeId === report.routeId);
  const progress = sameCase ? save : save.otherCase;
  const ending = report.clueId === dossier.clues.at(-1).id && lookup(ALL_ENDINGS, progress?.endingId);
  const item = lookup(ITEMS, report.itemId);
  const clue = lookup(ALL_CLUES, report.clueId);
  const wearable = item && !report.duplicate && !save.trip && (!item.sectId || item.sectId === save.sectId);
  const worn = item && save.equipment[item.slot] === item.id;
  const current = statsFor(save);
  const projected = wearable && !worn ? statsFor(save, { ...save.equipment, [item.slot]: item.id }) : null;
  const changes = projected && Object.keys(attributes).filter(stat => projected[stat] !== current[stat]);
  return <><article className="jh-panel jh-report" aria-label="归程战报" tabIndex={-1}>
    <header className="jh-section-title"><Icon name="book" size={31}/><h2>归程战报</h2><small>{lookup(ALL_ROUTES, report.routeId)?.name}</small></header>
    {ending ? <div className="jh-ending"><Icon name="seal" size={30}/><div><small>{clue.name} · 你的结局</small><h3>{ending.name}</h3><p>{ending.description}</p></div></div>
      : clue ? <div className="jh-evidence"><Icon name="clue" size={32}/><div><small>新线索</small><h3>{clue.name}</h3><p>{report.summary}</p></div></div>
      : <><h3>{report.headline}</h3><p>{report.summary}</p></>}
    <div className="jh-rewards"><span><Icon name="coin" size={21}/>+{report.coins} 铜钱</span>{report.spent > 0 && <span className="jh-cost">−{report.spent} 盘缠</span>}<span>+{report.xp} 阅历</span>
      {item && <button onClick={() => reviewGear(item.id)}><Icon name={item.icon} size={22}/>{item.name}{report.duplicate ? ' · 已折钱' : ' →'}</button>}</div>
    {wearable && <div className="jh-report-equip">
      <span>{worn ? '已穿在身上' : changes.length ? changes.map(id => attributes[id] + ' ' + (projected[id] > current[id] ? '+' : '−') + Math.abs(projected[id] - current[id])).join('　') : '穿戴后属性相同'}</span>
      <button type="button" data-report-equip disabled={busy || worn} onClick={() => act({ type: 'equip', itemId: item.id })}>{worn ? '已穿戴' : '现在穿上'}</button>
    </div>}
    {report.objective?.status === 'saved' && <details className="jh-report-testimony">
      <summary>额外口供 · {report.objective.label}</summary><p>{report.objective.hint}</p></details>}
    {guidance || <div className="jh-report-next"><div className="jh-report-directions"><strong>下一趟</strong>
      {witness && <button type="button" className="jh-plain" data-witness-prepare disabled={busy}
        onClick={() => prepare(witness.routeId, witness.id)}>补访 · {witness.name} →</button>}</div>
      <p>{report.next}{report.clueId === 'charred-seal' && '　戏楼新案已开，点案名可切换。'}</p></div>}
    <button className="jh-plain jh-log-open" aria-haspopup="dialog" onClick={() => setLogPage(0)}>沿途经过与交手详情 <span aria-hidden="true">→</span></button>
    <button className="jh-primary" data-prepare disabled={busy} onClick={close} aria-describedby={guidance ? 'jh-first-advice' : undefined}>收好战报 · {save.trip ? '回到当前冒险' : sameCase ? '准备追查' : '回到' + getCase(save).name} <span aria-hidden="true">→</span></button>
  </article><Modal open={logPage !== null} className="jh-report-log" aria-labelledby="jh-log-title" onClose={() => setLogPage(null)}>
    <header><h2 id="jh-log-title">沿途经过与交手详情</h2><button type="button" onClick={() => setLogPage(null)}>关闭</button></header>
    <ol start={start + 1} aria-live="polite">{report.lines.slice(start, start + pageSize).map((line, i) => <li key={start + i}>{line}</li>)}</ol>
    {totalPages > 1 && <nav aria-label="战报翻页"><button type="button" disabled={!logPage} onClick={() => setLogPage(logPage - 1)}>上一页</button>
      <span aria-live="polite">{(logPage ?? 0) + 1} / {totalPages}</span><button type="button" disabled={logPage + 1 >= totalPages} onClick={() => setLogPage(logPage + 1)}>下一页</button></nav>}
  </Modal></>;
}

function CaseProgress({ save, showJournal }) {
  const current = nextClue(save);
  const dossier = getCase(save);
  return <section className="jh-panel jh-case"><header className="jh-section-title"><Icon name="clue" size={28}/><h2>案情进展</h2><small className="jh-case-mobile-count">{save.clues.length} / {dossier.clues.length}</small>
    <button className="jh-plain" onClick={showJournal}>翻案卷 →</button></header>
    <ol className="jh-milestones">{dossier.chapters.map(chapter => {
      const total = dossier.clues.filter(c => c.chapterId === chapter.id);
      const count = total.filter(c => save.clues.includes(c.id)).length;
      const state = chapter.id === current?.chapterId ? 'active' : count === total.length ? 'done' : 'locked';
      return <li key={chapter.id} data-state={state}>
        <Icon name={regionIcon(chapter.id)} size={25}/><span>{chapter.name}</span><small>{state === 'done' ? '线索已齐' : state === 'locked' ? '待开启' : '已查 ' + count + '/' + total.length}</small></li>;
    })}</ol>
  </section>;
}

export default function Jianghu() {
  const { save, revision, ready, busy, error, user, act, refresh } = useJianghu();
  const [largeType, setLargeType] = useState(() => {
    try { return localStorage.getItem('gejian:jianghu:large-type') === 'on'; } catch { return false; }
  });
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-large-type', largeType);
    return () => root.removeAttribute('data-large-type');
  }, [largeType]);
  function toggleType() {
    setLargeType(!largeType);
    try { localStorage.setItem('gejian:jianghu:large-type', largeType ? 'off' : 'on'); } catch {}
  }
  const [tab, setTab] = useState('inn'), [candidate, setCandidate] = useState('sword');
  const [gearId, setGearId] = useState(null), [openReport, setOpenReport] = useState(null);
  const [battle, setBattle] = useState(null);
  const [pendingDuel, setPendingDuel] = useState(null);
  const [destinations, setDestinations] = useState({});
  const scope = user?.uid || 'guest';
  const [skippedGuide, setSkippedGuide] = useFirstGuide(scope);
  const [manualScope, setManualScope] = useState(null);
  const manualOpen = ready && manualScope === scope;
  useEffect(() => { setManualScope(null); }, [scope]);
  const wide = useScreen('(min-width: 1152px)');
  const [openPanel, setOpenPanel] = useState(null);
  const panel = !wide && openPanel?.scope === scope ? openPanel.kind : null;
  const closePanel = useCallback(() => setOpenPanel(null), []);
  useEffect(closePanel, [scope, wide, closePanel]);
  const bell = useBell();
  const sect = lookup(SECTS, save?.sectId || candidate);
  const dossier = getCase(save);
  const planKey = JSON.stringify([scope, dossier.id]);
  const destination = destinations[planKey];
  function setDestination(plan) {
    setDestinations(current => ({ ...current, [planKey]: plan }));
  }
  useEffect(initTheme, []);
  useEffect(() => { document.title = '江湖行记 · ' + dossier.name + ' | 格间'; }, [dossier.name]);
  const view = save?.trip ? journeyView(save) : null;
  const showingBattle = tab === 'inn' && ready && battle?.scope === scope && battle.revision === revision;
  const holdingTurn = tab === 'inn' && ready && pendingDuel?.scope === scope;
  const stageSave = showingBattle ? battle.before : holdingTurn ? pendingDuel.before : save;
  let stageView = holdingTurn ? journeyView(stageSave) : view;
  if (showingBattle) {
    const lastTurn = journeyView(stageSave);
    const { hp, enemyHp, focus } = battle.result;
    stageView = { ...lastTurn, combat: { ...lastTurn.combat, hp, enemyHp, focus, objective: battle.result.objective } };
  }
  const returnReport = save?.lastReport && (save.unread || openReport === save.lastReport.tripId);
  const lesson = ready && !showingBattle && !holdingTurn ? firstLesson({ save, view, report: returnReport, tab: save ? tab : 'inn' }) : null;
  function skipGuidance(event) {
    setSkippedGuide(true);
    if (event.detail !== 0) return;
    const nextControl = {
      enroll: '.jh-sect[aria-pressed="true"]', dispatch: '[data-dispatch]', report: '[data-report-equip]:enabled, [data-prepare]',
    }[lesson.id] || '.jh-choices button:enabled';
    requestAnimationFrame(() => document.querySelector(nextControl)?.focus({ preventScroll: true }));
  }
  const guidance = lesson && !skippedGuide ? <FirstJourneyHint lesson={lesson} onSkip={skipGuidance}/> : null;
  function reviewGear(id) { setGearId(id); setTab('bag'); focusPhonePanel('.jh-detail'); }
  async function enroll(id) {
    if (await act({ type: 'create', sectId: id })) {
      setTab('inn');
      focusPhonePanel('.jh-dispatch');
    }
  }
  async function switchCase(caseId) {
    if (caseId === dossier.id || save.trip || busy) return;
    if (await act({ type: 'switchCase', caseId })) {
      setOpenReport(null); setTab('inn'); closePanel(); focusPhonePanel('.jh-dispatch');
    }
  }
  async function prepare(routeId, leadId) {
    if (save.trip) return;
    if (save.unread && !await act({ type: 'readReport', tripId: save.lastReport.tripId })) return;
    setDestination({ routeId, leadId });
    setOpenReport(null); setTab('inn'); focusPhonePanel('.jh-dispatch');
  }
  function train() { closePanel(); setTab('training'); }
  async function closeReport() {
    const id = save.lastReport.tripId;
    if (save.unread && !await act({ type: 'readReport', tripId: id })) return;
    const next = nextClue(save);
    const after = !next && availableLeads(save).find(lead => lead.kind === 'epilogue');
    if (save.unread || !destination) setDestination({ routeId: next?.routeId || after?.routeId, leadId: after?.id });
    setOpenReport(null);
    focusPhonePanel(save.trip ? '.jh-journey' : '.jh-dispatch');
  }
  const choose = useCallback(async (tripId, step, choiceId, automatic = false) => {
    const action = { type: 'choose', tripId, step, choiceId };
    const predicted = battleResultAfterChoice(save, action);
    if (predicted) setPendingDuel({ scope, before: save });
    const committed = await act(action);
    if (predicted) setPendingDuel(null);
    if (!committed) return false;
    setOpenReport(null);
    const result = committed.changed && (committed.before === save ? predicted : battleResultAfterChoice(committed.before, action));
    if (result) setBattle({ scope, revision: committed.revision, before: committed.before, result });
    else focusNextStep(automatic);
    return true;
  }, [act, save, scope]);
  function dismissBattle() {
    setBattle(null);
    focusNextStep();
  }
  async function continueBattle() {
    if (view?.phase === 'return') {
      await act({ type: 'choose', tripId: save.trip.id, step: view.step, choiceId: 'return' });
    }
    dismissBattle();
  }
  function showReport() { setOpenReport(save.lastReport.tripId); setTab('inn'); focusPhonePanel('.jh-report'); }
  return <div className={'jh-app' + (ready && save ? ' jh-has-character' : '')}><Header bell={bell} largeType={largeType} onToggleType={toggleType}
    canRead={ready && !busy && !showingBattle && !holdingTurn} openManual={() => setManualScope(scope)}
    saveLabel={ready ? (user ? ['账号', '云存档'] : ['本机', '游客存档']) : null}/><main className="jh-shell">
    <div className="jh-titlebar"><div className="jh-title"><span className="jh-seal" aria-hidden="true">江湖<br/>行記</span>
      <div><small>江湖行记</small><div className="jh-case-title"><h1>{dossier.name}</h1>
        {ready && save && !save.trip && canSwitchCase(save) && <label className="jh-case-switch">
          <span aria-hidden="true"><b className="jh-switch-word">换案</b>⌄</span><select aria-label="切换案件" data-case-select disabled={busy}
            value={dossier.id} onChange={e => switchCase(e.target.value)}>
            {CASES.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}</select></label>}
        </div></div></div>
      {ready && save && <>
        {!wide && <button type="button" className="jh-hero-trigger" aria-label="人物栏" aria-haspopup="dialog"
          aria-expanded={panel === 'hero'} onClick={() => setOpenPanel({ scope, kind: 'hero' })}>
          <span className="jh-hero-thumb"><Portrait school={sect.id}/></span>人物</button>}
        <div className="jh-wallet" aria-label="角色状态">{!wide && <span>{sect.name} · {levelFor(save.xp)} 级</span>}
          <span><Icon name="coin" size={20}/>{save.coins} 铜钱</span></div></>}
    </div>
    {error && <div className="jh-error" role="alert">{error} <button onClick={() => refresh()}>重新读取</button></div>}
    {!ready ? <section className="jh-panel" role="status">正在翻开江湖存档…</section> : !save ?
      <div className="jh-layout jh-opening"><InnScene save={null} sect={sect} introduce={Boolean(guidance)}/><ChooseSect id={candidate} select={setCandidate}
        create={enroll} busy={busy} guidance={guidance}/></div> : <>
      <nav className="jh-tabs" aria-label="冒险页签">{tabs.map(([id, label, icon]) =>
        <button key={id} onClick={() => { setTab(id); if (id === 'bag') setGearId(null); }} aria-current={tab === id ? 'page' : undefined}>
          <Icon name={icon} size="var(--jh-tab-icon, 24px)"/>{label}</button>)}
        <button type="button" className="jh-history-trigger" aria-label="游历记录" aria-haspopup="dialog"
          aria-expanded={panel === 'history'} onClick={() => setOpenPanel({ scope, kind: 'history' })}><Icon name="clock" size={20}/>记录</button></nav>
      <div className="jh-adventure-workspace">
      <HeroPanel save={stageSave} sect={sect} combat={stageView?.combat ?? stageView?.heroVitals} wide={wide}
        open={panel === 'hero'} onClose={closePanel} onTrain={train}/>
      <div className="jh-adventure-play">
      {tab === 'training' ? <Training key={[scope, sect.id, (save.talents || []).join('-')].join('/')} save={save} sect={sect} act={act} busy={busy}
        close={() => { setTab('inn'); focusPhonePanel('.jh-dispatch'); }}/> :
       tab === 'bag' ? <Inventory key={save.sectId} save={save} sect={sect} act={act} busy={busy} initialItem={gearId} inspect={() => focusPhonePanel('.jh-detail')}/> :
       tab === 'journal' ? <Journal key={dossier.id} save={save} sect={sect} showReport={showReport} prepare={prepare}/> :
       stageView?.phase === 'proof' && !returnReport ? <ProofScene key={stageSave.trip.id} view={stageView} busy={busy}
         choose={id => choose(stageSave.trip.id, stageView.step, id)}/> :
       stageView && (showingBattle || holdingTurn || !returnReport) ? <Journey key={[scope, stageSave.trip.id, stageView.phase].join('/')} view={stageView} save={stageSave} sect={sect} choose={choose} busy={busy || showingBattle || holdingTurn} readingPanel={Boolean(panel) || manualOpen} guidance={guidance}
         showBag={() => setTab('bag')} showJournal={() => setTab('journal')}/> :
       <div className={'jh-layout jh-inn' + (returnReport ? ' jh-returned' : '')}>
         <div className="jh-stack jh-at-inn">
           {returnReport ? <Report key={save.lastReport.tripId} save={save} reviewGear={reviewGear} prepare={prepare} close={closeReport} act={act} busy={busy} guidance={guidance}/> : <InnScene save={save} sect={sect}/>}
           {!returnReport && <CaseProgress save={save} showJournal={() => setTab('journal')}/>}
         </div>
         {!returnReport && !view && <RouteChoices save={save} act={act} busy={busy} plan={destination} onPlan={setDestination} guidance={guidance}
           onLeave={() => { setOpenReport(null); setDestination(null); focusPhonePanel('.jh-journey'); if (bell.on) bell.ring(); }}/>}
       </div>}
      </div><Chronicle key={scope} save={save} wide={wide} open={panel === 'history'} onClose={closePanel}/></div>
    </>}
  </main>{showingBattle && !panel && <BattleResult result={battle.result} busy={busy} onDismiss={dismissBattle} onContinue={continueBattle}
    continueLabel={view?.phase === 'return' ? '回客栈结算' : view?.phase === 'proof' ? '当场举证' : view?.phase === 'clue' ? (view.clueId === dossier.clues.at(-1).id ? '前往对质' : '继续取证') : '查看归程战报'}/>}
    <FirstJourneyManual key={scope} open={manualOpen} lesson={lesson} onClose={() => setManualScope(null)}
      onResume={skippedGuide ? () => setSkippedGuide(false) : undefined}/>
    <Account/><div className="toast" id="toast" role="status" aria-live="polite"/></div>;
}
