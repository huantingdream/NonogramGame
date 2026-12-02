import { ITEMS, availableLeads, availableRoutes, basicMoveNames, getCase, nextClue } from '../../../shared/jianghu/index.js';
import { OBJECTIVE_CONTENT } from '../../../shared/jianghu/case-content.js';
import { Icon, lookup } from '../Art.jsx';
import { regionIcon } from './CaseScenes.jsx';
import './route-preparation.css';

const leadKinds = { favor: '故人来信', epilogue: '结案后事', witness: '补取口供', review: '旧案复盘' };

function RouteEquipment({ objective, save, act, busy }) {
  const item = lookup(ITEMS, objective.gearId);
  const current = lookup(ITEMS, save.equipment[item.slot]);
  const worn = current?.id === item.id;
  const owned = save.inventory.includes(item.id);
  const move = basicMoveNames(save.sectId)[objective.successfulMoves[0]];
  return <div className="jh-route-equipment" data-route-gear={item.id}>
    <div><Icon name={item.icon} size={21}/><strong>{objective.name}</strong></div>
    <p data-route-move>{objective.turn ? '第 ' + objective.turn + ' 回合' : '首回合'}用「{move}」</p>
    <p>{item.name}可代为照应 · {worn ? '已穿戴' : owned ? '在行囊' : '未持有'}</p>
    {owned && !worn && <button type="button" data-route-equip disabled={busy}
      onClick={() => act({ type: 'equip', itemId: item.id })}>穿上{item.name}{current && <small>换下{current.name}</small>}</button>}
  </div>;
}

export function RouteChoices({ save, act, busy, onLeave, plan, onPlan, guidance }) {
  const dossier = getCase(save);
  const routes = availableRoutes(save), leads = availableLeads(save), clue = nextClue(save);
  const invitations = leads.filter(row => row.kind !== 'review');
  const reviews = leads.filter(row => row.kind === 'review');
  const lead = lookup(leads, plan?.leadId);
  const readingLeads = Boolean(lead && plan.mode !== 'main');
  const chapterIds = [...new Set(routes.map(route => route.chapterId))];
  const objective = clue?.routeId || (!save.endingId ? dossier.routes.at(-1).id : null);
  const route = lookup(routes, plan?.routeId) || lookup(routes, objective) || routes.find(row => row.chapterId === chapterIds.at(-1));
  const chapterId = route?.chapterId;
  const visible = routes.filter(row => row.chapterId === chapterId);
  const chosen = readingLeads ? lookup(dossier.routes, lead.routeId) : route;
  if (!chosen) return null;
  const preparation = (!readingLeads || ['witness', 'favor'].includes(lead.kind)) && OBJECTIVE_CONTENT[chosen.id];
  function selectRoute(routeId) { onPlan({ ...plan, mode: 'main', routeId }); }
  function selectLead(leadId) { onPlan({ ...plan, mode: 'leads', leadId }); }
  function selectRegion(id) {
    const choices = routes.filter(row => row.chapterId === id);
    selectRoute((lookup(choices, objective) || choices[0]).id);
  }
  async function depart() {
    const action = { type: 'dispatch', routeId: chosen.id };
    if (readingLeads) action.leadId = lead.id;
    if (await act(action)) onLeave();
  }
  return <section className="jh-panel jh-dispatch" aria-label="选择去处" tabIndex={-1}>
    <header className="jh-section-title"><Icon name="map" size={27}/><h2>选个去处</h2>
      {!readingLeads && chapterIds.length > 1 && <label className="jh-region">前往
        <select value={chapterId} onChange={e => selectRegion(e.target.value)}>
          {chapterIds.map(id => <option value={id} key={id}>{lookup(dossier.chapters, id).place}</option>)}</select></label>}
    </header>
    {leads.length > 0 && <div className="jh-desk-modes jh-filters" role="group" aria-label="选择办案方向">
      <button type="button" aria-pressed={!readingLeads} onClick={() => selectRoute(route.id)}>追主案</button>
      <button type="button" data-lead-mode aria-pressed={readingLeads} onClick={() => selectLead((lead || invitations[0] || reviews[0]).id)}>
        {invitations.length ? '赴旧约 · ' + invitations.length : '旧案复盘'}</button>
    </div>}
    {readingLeads ? <>
      <label className="jh-invitation-label"><Icon name="book" size={20}/>{invitations.length ? '来信与旧事' : '已破的推断'}
        <select data-lead-select value={lead.id} onChange={e => selectLead(e.target.value)}>
          {invitations.length > 0 && <optgroup label="待赴旧约">{invitations.map(row =>
            <option key={row.id} value={row.id}>{leadKinds[row.kind]} · {row.name}</option>)}</optgroup>}
          {reviews.length > 0 && <optgroup label="可重复复盘">{reviews.map(row =>
            <option key={row.id} value={row.id}>{row.name}</option>)}</optgroup>}</select>
      </label>
      <div className="jh-lead-letter"><small>{leadKinds[lead.kind]}　·　{chosen.name}</small><h3>{lead.name}</h3><p>{lead.description}</p></div>
    </> : <>
      {guidance || (clue && <div className="jh-hint"><Icon name="clue" size={24}/><div><small>待查去处 · {lookup(dossier.routes, clue.routeId).name}</small><p>{clue.hint}</p></div></div>)}
      <div className="jh-routes" role="group" aria-label="可选路线">{visible.map(route =>
        <button className="jh-route" data-route={route.id} key={route.id} aria-pressed={chosen.id === route.id} onClick={() => selectRoute(route.id)}>
          <span className="jh-route-heading"><Icon name={regionIcon(route.chapterId)} size={25}/><strong>{route.name}</strong>
            {objective === route.id && <em>{clue ? '主线' : '断案'}</em>}</span>
          <span className="jh-route-meta">{['低风险', '中风险', '高风险'][route.risk]}</span>
        </button>)}</div>
      <div className="jh-route-reading"><p>{chosen.description}<span className="jh-route-meta"><Icon name="attack" size={18}/>可能交手 · {chosen.enemy}</span></p></div>
    </>}
    {preparation && <RouteEquipment objective={preparation} save={save} act={act} busy={busy}/>}
    <button type="button" className="jh-primary" data-dispatch disabled={busy} onClick={depart} aria-describedby={guidance ? 'jh-first-advice' : undefined}>
      {readingLeads ? (lead.kind === 'review' ? '复盘' : lead.kind === 'witness' ? '补访' : '赴约') + ' · ' + lead.name :
        '出发 · ' + chosen.name}<span aria-hidden="true">→</span></button>
  </section>;
}
