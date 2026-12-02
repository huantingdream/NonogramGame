import { useState } from 'react';
import { useScreen } from '../useScreen.js';
import { ALL_CLUES, ALL_ENCOUNTERS, ALL_ROUTES, ITEMS, availableLeads, getCase, SECT_STORIES, TECHNIQUES, nextClue, statsFor } from '../../../shared/jianghu/index.js';
import { PROOFS, OBJECTIVE_CONTENT } from '../../../shared/jianghu/case-content.js';
import { regionIcon } from './CaseScenes.jsx';
import { Icon, Portrait, attributes, lookup, slots } from '../Art.jsx';
import './collection-layout.css';

export function Attributes({ stats, comparison = null }) {
  return <dl className="jh-stats">{Object.entries(attributes).map(([id, name]) => {
    const delta = comparison ? comparison[id] - stats[id] : 0;
    return <div key={id}><dt><Icon name={id} size={18}/>{name}</dt>
      <dd>{comparison?.[id] ?? stats[id]} {delta !== 0 && <small className={delta > 0 ? 'jh-gain' : 'jh-cost'}>{delta > 0 ? '+' : ''}{delta}</small>}</dd></div>;
  })}</dl>;
}

export function TechniqueList({ sect }) {
  return <ul className="jh-techniques">{sect.techniqueIds.map(id => {
    const move = lookup(TECHNIQUES, id);
    return <li key={id}><Icon name={sect.id} size={23}/><div><strong>{move.name}</strong><p>{move.description}</p></div></li>;
  })}</ul>;
}

const defaultIcons = { weapon: 'sword', armor: 'coat', charm: 'jade' };
const roomyScreen = '(min-width: 1000px) and (max-width: 1151px) and (min-height: 700px), (min-width: 1560px) and (min-height: 700px)';

function PageButtons({ page, pages, onChange }) {
  if (pages < 2) return null;
  return <div className="jh-page-buttons" role="group" aria-label="翻页">
    <button type="button" aria-label="上一页" disabled={page === 0} onClick={() => onChange(page - 1)}>‹</button>
    <span aria-live="polite">{page + 1} / {pages}</span>
    <button type="button" aria-label="下一页" disabled={page + 1 === pages} onClick={() => onChange(page + 1)}>›</button>
  </div>;
}

export function Inventory({ save, sect, act, busy, initialItem, inspect }) {
  const [itemId, setItemId] = useState(initialItem || save.equipment.weapon);
  const [filter, setFilter] = useState('all');
  const [showSchool, setShowSchool] = useState(false);
  const roomy = useScreen(roomyScreen);
  const shortPhone = useScreen('(max-width: 680px) and (max-height: 780px)');
  const itemsPerPage = roomy ? ITEMS.length : shortPhone ? 4 : 6;
  const owned = save.inventory.map(id => lookup(ITEMS, id)).filter(Boolean);
  const visible = owned.filter(item => filter === 'all' || item.slot === filter);
  const selected = visible.find(it => it.id === itemId) || visible[0];
  const page = Math.max(0, Math.floor(visible.indexOf(selected) / itemsPerPage));
  const stats = statsFor(save);
  const equippedItem = selected && lookup(ITEMS, save.equipment[selected.slot]);
  const routeUse = Object.entries(OBJECTIVE_CONTENT).find(([, goal]) => goal.gearId === selected?.id);
  const wearing = selected && equippedItem?.id === selected.id;
  const compatible = selected && (!selected.sectId || selected.sectId === sect.id);
  const projected = selected && compatible && !wearing ? statsFor(save, { ...save.equipment, [selected.slot]: selected.id }) : null;
  function filterSlot(id) {
    setFilter(id);
    if (id !== 'all' && selected?.slot !== id) setItemId(save.equipment[id] || owned.find(item => item.slot === id)?.id);
  }
  return <div className="jh-layout jh-bag-view">
    <section className="jh-panel jh-pack">
      <header className="jh-section-title"><Icon name="bag" size={26}/><h2>随身行囊</h2><small>{owned.length} 件</small></header>
      <div className="jh-slots">{Object.entries(slots).map(([slot, label]) => {
        const current = lookup(ITEMS, save.equipment[slot]);
        return <div key={slot}><Icon name={current?.icon || defaultIcons[slot]} size={29}/>
          <small>{label}</small><strong>{current?.name || '尚未装备'}</strong></div>;
      })}</div>
      <div className="jh-pack-tools"><div className="jh-filters" role="group" aria-label="按装备部位筛选">
        {Object.entries({ all: '全部', ...slots }).map(([id, label]) =>
          <button key={id} aria-pressed={filter === id} onClick={() => filterSlot(id)}>{label}</button>)}
      </div>
      <PageButtons page={page} pages={Math.ceil(visible.length / itemsPerPage)}
        onChange={p => setItemId(visible[p * itemsPerPage].id)}/></div>
      <div className="jh-inventory">{visible.slice(page * itemsPerPage, (page + 1) * itemsPerPage).map(item =>
        <button className="jh-item" key={item.id} aria-pressed={selected?.id === item.id}
          onClick={() => { setItemId(item.id); setShowSchool(false); inspect(); }}>
          <Icon name={item.icon} size={28}/><span><strong>{item.name}</strong><small>{item.id === save.equipment[item.slot] ? '已装备' : slots[item.slot]}</small></span>
        </button>)}</div>
      {!visible.length && <p className="jh-muted">行囊里还没有{slots[filter]}，下趟出门时可以留意沿途的收获。</p>}
    </section>
    <aside className="jh-panel jh-loadout">
      <div className="jh-filters jh-loadout-tabs" role="group" aria-label="查看人物或装备">
        <button aria-pressed={!showSchool} onClick={() => setShowSchool(false)}>装备比较</button>
        <button aria-pressed={showSchool} onClick={() => setShowSchool(true)}>本门武学</button>
      </div>
      {showSchool ? <section className="jh-school-sheet" aria-label="人物与武学">
        <div className="jh-record-title"><span className="jh-portrait"><Portrait school={sect.id}/></span>
          <div><small className="jh-kicker">{sect.name}</small><h2>{sect.identity}</h2></div></div>
        <Attributes stats={stats}/><TechniqueList sect={sect}/>
      </section> : selected ? <section className="jh-detail" aria-label="装备比较" tabIndex={-1}>
        <div className="jh-record-title"><span className="jh-detail-icon"><Icon name={selected.icon} size={40}/></span>
          <div><small className="jh-kicker">{slots[selected.slot]}</small><h2>{selected.name}</h2></div></div>
        <p>{selected.description}{routeUse && <span className="jh-gear-purpose" data-gear-purpose>在{lookup(ALL_ROUTES, routeUse[0]).name}交手时可{routeUse[1].name}。</span>}</p>
        <div className="jh-stat-caption"><strong>{projected ? '换装后属性' : '当前属性'}</strong>
          {projected && <span>{equippedItem ? '替换' + equippedItem.name : '当前部位空置'}</span>}</div>
        <Attributes stats={stats} comparison={projected}/>
        <button className="jh-primary" disabled={busy || wearing || Boolean(save.trip) || !compatible}
          onClick={() => act({ type: 'equip', itemId: selected.id })}>
          {wearing ? '已装备' : save.trip ? '归来后可换装' : !compatible ? '其他门派专用' : '装备' + selected.name}</button>
      </section> : <section aria-label="当前属性"><h3>当前属性</h3><Attributes stats={stats}/></section>}
    </aside>
  </div>;
}

const stories = new Map([...ALL_CLUES, ...ALL_ENCOUNTERS].map(source => [source.id, source]));

function DecisionEntry({ entry }) {
  const source = stories.get(entry.sourceId);
  const choice = source?.choices?.find(option => option.id === entry.choiceId);
  if (!choice) return null;
  return <details name="jh-decisions" className="jh-log-entry jh-decision-entry"><summary>{source.name}<span>{choice.label}</span></summary>
    <p>{choice.outcome}</p></details>;
}

function CaseFile({ save, dossier, prepare }) {
  const { routes, chapters, clues } = dossier;
  const next = nextClue(save);
  const nextRoute = next && lookup(routes, next.routeId);
  const endings = dossier.endings.filter(row => save.endings?.includes(row.id));
  const [leaf, setLeaf] = useState(save.endingId ? 'endings' : next?.chapterId || chapters.at(-1).id);
  const [endingId, setEndingId] = useState(save.endingId);
  const chapter = lookup(chapters, leaf);
  const found = clues.filter(clue => clue.chapterId === leaf && save.clues.includes(clue.id));
  const deduction = PROOFS.find(proof => proof.chapterId === leaf && save.proofs?.includes(proof.id));
  const witnesses = (save.testimonies || []).filter(id => lookup(routes, id)?.chapterId === leaf && OBJECTIVE_CONTENT[id]);
  const ending = lookup(endings, endingId) || lookup(endings, save.endingId);
  return <section className="jh-panel jh-case-file">
    <header className="jh-section-title"><Icon name="clue" size={27}/><h2>{dossier.id === 'escort' ? '失镖案卷' : '戏楼案卷'}</h2>
      <small>{save.clues.length} / {clues.length} 条线索</small></header>
    <div className="jh-filters jh-chapter-picker" role="group" aria-label="选择章节">{chapters.map(ch =>
      <button aria-pressed={leaf === ch.id} key={ch.id} onClick={() => setLeaf(ch.id)}>
        <Icon name={regionIcon(ch.id)} size={22}/>{ch.place}</button>)}
      {ending && <button aria-pressed={leaf === 'endings'} onClick={() => setLeaf('endings')}><Icon name="seal" size={22}/>结案</button>}
    </div>
    {leaf === 'endings' && ending ? <>
      <div className="jh-ending"><Icon name="seal" size={28}/><div>
        <small>{ending.id === save.endingId ? '你的结局' : '旧案结局'} · 已见 {endings.length} / {dossier.endings.length}</small>
        <h3>{ending.name}</h3><p>{ending.description}</p></div></div>
      {endings.length > 1 && <label className="jh-region">查看结局
        <select value={ending.id} onChange={event => setEndingId(event.target.value)}>
          {endings.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
    </> : chapter && <>
      <h3>{chapter.name}</h3>
      {next?.chapterId === leaf && <aside className="jh-next"><Icon name="clue" size={21}/><div>
        <strong>待查 · {nextRoute.name}</strong><p>{next.hint}</p>
        {!save.trip && <button type="button" className="jh-plain" onClick={() => prepare(nextRoute.id)}>准备追查 →</button>}</div></aside>}
      {found.map(clue => <details name="jh-case-notes" className="jh-log-entry" key={clue.id}><summary>{clue.name}</summary><p>{clue.description}</p></details>)}
      {deduction && <details name="jh-case-notes" className="jh-log-entry"><summary>章末推断 · {deduction.name}</summary><p>{deduction.conclusion}</p></details>}
      {witnesses.map(id => <details name="jh-case-notes" className="jh-log-entry" key={id}><summary>额外口供 · {lookup(routes,id).name}</summary><p>{OBJECTIVE_CONTENT[id].protectedText}</p></details>)}
      {!found.length && next?.chapterId !== leaf && <p className="jh-muted">前章结案后开启</p>}
    </>}
  </section>;
}

function RecordPages({ rows, children }) {
  const [chosenPage, setPage] = useState(0);
  const perPage = useScreen(roomyScreen) ? 8 : 4;
  const pages = Math.ceil(rows.length / perPage);
  const page = Math.min(chosenPage, Math.max(0, pages - 1));
  return <><div>{rows.slice(page * perPage, (page + 1) * perPage).map(children)}</div>
    <PageButtons page={page} pages={pages} onChange={setPage}/></>;
}

function Encounters({ save, dossier, leads, prepare }) {
  const chapters = dossier.chapters;
  const events = ALL_ENCOUNTERS.filter(event => chapters.some(ch => ch.id === event.chapterId));
  const visited = events.filter(event => save.encounters.includes(event.id));
  const [region, setRegion] = useState(leads.length ? 'leads' : visited.at(-1)?.chapterId || chapters[0].id);
  const available = region === 'leads' && leads.length > 0;
  const chapterId = region === 'leads' ? chapters[0].id : region;
  const found = visited.filter(event => event.chapterId === chapterId);
  return <section className="jh-panel">
    <header className="jh-section-title"><Icon name="encounter" size={27}/><h2>沿途奇遇</h2><small>{visited.length} / {events.length}</small></header>
    <label className="jh-region">查看
      <select value={available ? 'leads' : chapterId} onChange={event => setRegion(event.target.value)}>
        {leads.length > 0 && <option value="leads">待续的旧事 · {leads.length} 件</option>}
        {chapters.map(ch => <option key={ch.id} value={ch.id}>{ch.place}</option>)}
      </select></label>
    {available ? <RecordPages key="leads" rows={leads}>{lead =>
      <details name="jh-encounter-notes" className="jh-log-entry" key={lead.id}><summary>{lead.name}</summary>
        <p>{lead.description}</p>{!save.trip && <button className="jh-plain" onClick={() => prepare(lead.routeId, lead.id)}>准备赴约 →</button>}</details>}</RecordPages> :
      found.length ? <RecordPages key={chapterId} rows={found}>{event =>
        <details name="jh-encounter-notes" className="jh-log-entry" key={event.id}><summary>{event.name}</summary><p>{event.description}</p></details>}</RecordPages> :
        <p className="jh-muted">这里还没有你的见闻。</p>}
  </section>;
}

export function Journal({ save, sect, showReport, prepare }) {
  const dossier = getCase(save);
  const [section, setSection] = useState('case');
  const personal = SECT_STORIES.find(story => story.sectId === sect.id);
  const known = save.sectStories.includes(personal.id);
  const inCase = row => dossier.chapters.some(chapter => chapter.id === row?.chapterId);
  const decisions = (save.decisions || []).filter(entry => inCase(stories.get(entry.sourceId))).reverse();
  const leads = availableLeads(save).filter(lead => lead.kind !== 'review');
  const seenCount = ALL_ENCOUNTERS.filter(event => inCase(event) && save.encounters.includes(event.id)).length;
  const entries = [
    ['case', 'book', dossier.id === 'escort' ? '失镖案卷' : '戏楼案卷', save.clues.length + ' 条线索'],
    ['encounters', 'encounter', '沿途奇遇', leads.length ? leads.length + ' 件待续' : seenCount + ' 件见闻'],
    ['choices', 'jade', '我的抉择', decisions.length + ' 则'],
    ['school', sect.id, '同门旧事', known ? '已记入' : '待寻访']
  ];
  return <div className="jh-layout jh-journal-view">
    <aside className="jh-panel jh-archive-index">
      <nav className="jh-index-links" aria-label="案卷目录">{entries.map(([id, icon, label, count]) =>
        <button key={id} aria-label={label} aria-pressed={section === id} onClick={() => setSection(id)}>
          <Icon name={icon} size={25}/><span><strong>{label}</strong><small>{count}</small></span></button>)}</nav>
      {save.lastReport && <div className="jh-last-record"><small>最近一趟</small><strong>{save.lastReport.headline}</strong>
        <button onClick={showReport} className="jh-plain">回看完整战报 →</button></div>}
    </aside>
    {section === 'case' ? <CaseFile save={save} dossier={dossier} prepare={prepare}/> : section === 'encounters' ? <Encounters save={save} dossier={dossier} leads={leads} prepare={prepare}/> :
      section === 'choices' ? <section className="jh-panel jh-decisions" aria-label="我的抉择">
        <header className="jh-section-title"><Icon name="jade" size={27}/><h2>我的抉择</h2><small>{decisions.length} 则</small></header>
        {decisions.length ? <RecordPages rows={decisions}>{entry => <DecisionEntry key={entry.sourceId} entry={entry}/>}</RecordPages> :
          <p className="jh-muted">亲历奇遇、询问证人后，你做过的选择会记在这里。</p>}
      </section> : <section className="jh-panel"><header className="jh-section-title"><Icon name={sect.id} size={27}/><h2>同门旧事</h2></header>
        {known ? <><h3>{personal.name}</h3><p>{personal.description}</p></> : <p className="jh-muted">循着主线走入青竹岭，会有{sect.name}的旧识等你。</p>}
      </section>}
  </div>;
}
