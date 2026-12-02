import { ALL_CLUES, ALL_ENDINGS, ALL_ROUTES, ITEMS, SECTS, STAT_NAMES, TECHNIQUES, getCase } from '../../shared/jianghu/index.js';
import { Modal } from '../components/Modal.jsx';
import { Icon, Portrait, slots } from './Art.jsx';

export const statIcons = { force: 'attack', agility: 'speed', sense: 'jade', heart: 'talisman' };

export function RoadDialog({ title, close, children, className = '', ...props }) {
  return <Modal open onClose={close} className={'road-dialog ' + className} aria-label={title} {...props}>
    <header><h2>{title}</h2><button className="road-close" aria-label="关闭" onClick={close}>×</button></header>
    <div className="road-dialog-body">{children}</div>
  </Modal>;
}

function Bonuses({ item }) {
  const bonuses = Object.entries(item?.roadStats || {}).filter(([, value]) => value);
  return <small>{bonuses.map(([stat, value]) => STAT_NAMES[stat] + ' +' + value).join(' · ') || '无属性加成'}</small>;
}

export function Character({ view, openBag }) {
  const { origin, identity, gift } = view.fate;
  const school = SECTS.find(row => row.id === identity.sectId);
  return <div className="road-character" data-road-character>
    <h2><Icon name="jade"/>人物</h2>
    <div className="road-person"><div className="road-portrait"><Portrait school={school.id}/></div><div><small>{origin.name}</small><h3>{identity.name}</h3><span>{gift.name}</span></div></div>
    <dl className="road-stats">{Object.entries(STAT_NAMES).map(([key, label]) => <div key={key}><dt><Icon name={statIcons[key]} size={17}/>{label}</dt><dd>{view.stats[key]}</dd></div>)}</dl>
    <div className="road-panel-heading"><h3>随身装备</h3><button className="road-link" onClick={openBag}>打开行囊</button></div>
    <ul className="road-gear">{Object.entries(slots).map(([slot, name]) => {
      const item = view.equipment[slot];
      return <li key={slot}><Icon name={item?.icon || { weapon:'sword', armor:'vest', charm:'ring' }[slot]} size={21}/><span><small>{name}</small>{item?.name || '空位'}</span></li>;
    })}</ul>
    <div className="road-panel-heading"><h3>门派武学</h3><small>{school.name}</small></div><ul className="road-skills">{school.techniqueIds.map(id => {
      const skill = TECHNIQUES.find(row => row.id === id);
      return <li key={id}><Icon name={school.id} size={18}/>{skill.name}</li>;
    })}</ul>
  </div>;
}

export function Bag({ view, busy, act }) {
  return <><p className="road-muted">身上有 {view.coins} 文钱。{view.phase === 'combat' ? '正在交手，收招后可换装。' : '穿戴后的属性会用于接下来的判定。'}</p>
    <div className="road-items">{view.inventory.map(item => {
      const worn = view.equipment[item.slot]?.id === item.id;
      const current = view.equipment[item.slot];
      return <article key={item.id}><Icon name={item.icon} size={30}/><div><h3>{item.name} <small>{slots[item.slot]}</small></h3><Bonuses item={item}/>
        {!worn && current && <p>身上 · {current.name} <Bonuses item={current}/></p>}</div>
        <button data-road-equip={item.id} disabled={busy || worn || !view.canEquip} onClick={() => act({ type:'roadEquip', itemId:item.id, step:view.step })}>{worn ? '已穿戴' : '换上'}</button></article>;
    })}</div></>;
}

export function History({ view, legacy, openArchive }) {
  return <div data-road-history className="road-history"><h2><Icon name="book"/>行路记</h2>
    <ol>{[...view.log].reverse().map((row, i) => <li key={view.log.length-i}><small>第 {view.log.length-i} 幕 · {row.chapterName}</small><h3>{row.title}</h3>
      <p><b>{row.choiceLabel}</b> · {row.text}</p>
      <details><summary>查看判定与收获</summary><p>{STAT_NAMES[row.stat]} · 把握 {row.chance}% · 掷得 {row.roll}。{row.battle && (row.battle === 'win' ? '交手取胜。' : '交手落败。')}{row.reward?.name} {row.coins > 0 && ('铜钱 +' + row.coins)}</p></details></li>)}
      <li className="road-start"><small>启程 · 芦渡</small><h3>与阿禾同行</h3><p>{view.prologue}</p></li></ol>
    {view.pastEndings.length > 0 && <details><summary>往次结局 · {view.pastEndings.length}</summary>{view.pastEndings.map(entry => <p key={entry.title}><b>{entry.title}</b> · {entry.text}</p>)}</details>}
    {legacy && <button className="road-link" onClick={openArchive}>翻看旧江湖档案</button>}
  </div>;
}

export function Archive({ save }) {
  const book = getCase(save);
  const names = (ids, rows) => ids.map(id => rows.find(row => row.id === id)?.name).filter(Boolean).join('、');
  const route = ALL_ROUTES.find(row => row.id === save.trip?.routeId);
  return <div className="road-archive"><h3>{book.name} · {SECTS.find(row => row.id === save.sectId)?.name}</h3>
    <p>{route ? '离开时所在路线 · ' + route.name : '离开时正在客栈'}。阅历 {save.xp}，铜钱 {save.coins}。</p>
    <h3>旧行囊</h3><p>{names(save.inventory, ITEMS)}</p>
    {save.clues.length > 0 && <><h3>已收线索</h3><p>{names(save.clues, ALL_CLUES)}</p></>}
    {save.endings.length > 0 && <><h3>达成结局</h3><p>{names(save.endings, ALL_ENDINGS)}</p></>}
    {save.lastReport && <><h3>最后一趟</h3><p>{save.lastReport.headline}</p></>}
    <p className="road-muted">这份旧档随新行记保留。原先穿戴的衣甲和信物会带入新旅程。</p>
  </div>;
}

export function Manual({ skipped, toggle, close }) {
  return <div className="road-manual"><ol>{[
    ['jade','先转命盘','转一次，同时揭开出身、身份与天赋。看看四项属性，再决定用这一身本事出发，或重新转盘。'],
    ['road','看清眼前这一幕','跟阿禾把稻种送到石桥镇。每幕的地点和眼前目标写在风景下。展开「相遇缘由」，能看到为什么这次遇见这些人。'],
    ['encounter','选你想做的事','每个办法都写着用哪项属性、办成的机会。掷出 1 到 100，点数小于或等于机会就办成。失手也会接着讲下去。'],
    ['sword','交手与收尾','遇到冲突可逐招应对，也可开启自动战斗。收下这一幕的结果、换上装备，再翻到下一幕；随时能在行路记回看。']
  ].map(([icon, title, body]) => <li key={title}><Icon name={icon}/><div><h3>{title}</h3><p>{body}</p></div></li>)}</ol>
    <footer><button onClick={() => toggle(!skipped)}>{skipped ? '恢复随行指引' : '关闭随行指引'}</button><button className="road-primary" onClick={close}>回到江湖</button></footer></div>;
}
