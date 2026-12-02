import { ITEMS, TECHNIQUES, levelFor, skillBudget, statsFor } from '../../../shared/jianghu/index.js';
import { TALENTS } from '../../../shared/jianghu/talents.js';
import { Modal } from '../../components/Modal.jsx';
import { Icon, Portrait, attributes, lookup, slots } from '../Art.jsx';
import './hero-panel.css';

const slotIcons = { weapon: 'sword', armor: 'coat', charm: 'jade' };
const techniqueHints = {
  willow: '身法增伤 · 劲力 +1',
  swallow: '身法增伤 · 耗 2 格劲力',
  split: '破防出刀 · 劲力 +1',
  thunder: '重击破防 · 耗 2 格劲力',
  bridge: '卸力反击 · 劲力 +2',
  tiger: '护体增伤 · 耗 2 格劲力',
};

function HeroSheet({ save, sect, combat, onDismiss, onTrain }) {
  const equipment = save.trip?.equipment ?? save.equipment;
  const stats = statsFor(save, equipment);
  const learned = TALENTS.filter(node => (save.talents || []).includes(node.id));
  const spare = skillBudget(save) - learned.length;
  const maxHp = combat?.maxHp ?? stats.hp;
  const hp = combat?.hp ?? maxHp;
  return <>
    <header className="jh-hero-identity">
      <span className="jh-portrait"><Portrait school={sect.id}/></span>
      <div><span>{sect.name} · {levelFor(save.xp)} 级</span><h2>{sect.identity}</h2></div>
      {onDismiss && <button type="button" className="jh-hero-close" aria-label="关闭人物栏" onClick={onDismiss}>×</button>}
    </header>
    <dl className="jh-hero-stats" aria-label="当前属性">
      <div className="jh-hero-health" data-hero-stat="hp">
        <dt><Icon name="hp" size={19}/>{attributes.hp}</dt>
        <dd><span><strong>{hp}</strong> / {maxHp}</span>
          <meter aria-label="气血" value={hp} min={0} max={maxHp} aria-valuetext={`${hp} / ${maxHp}`}/></dd>
      </div>
      {['attack', 'guard', 'speed'].map(id => <div key={id} data-hero-stat={id}>
        <dt><Icon name={id} size={17}/>{attributes[id]}</dt><dd>{stats[id]}</dd>
      </div>)}
    </dl>
    <section className="jh-hero-section">
      <h3>身上装备</h3>
      <dl className="jh-hero-gear">{Object.entries(slots).map(([slot, label]) => {
        const item = lookup(ITEMS, equipment[slot]);
        return <div key={slot} data-hero-slot={slot}>
          <dt><Icon name={item?.icon ?? slotIcons[slot]} size={21}/>{label}</dt>
          <dd data-empty={!item}>{item?.name ?? '尚未装备'}</dd>
        </div>;
      })}</dl>
    </section>
    <section className="jh-hero-section">
      <div className="jh-hero-practice"><h3>门派武学</h3>
        {onTrain && <button type="button" data-training-open onClick={onTrain} disabled={Boolean(save.trip)}
          title={save.trip ? '回客栈后可练功' : '分配门派修习点'}>练功{spare > 0 && !save.trip ? ' · ' + spare : ''}</button>}</div>
      <ul className="jh-hero-moves">{sect.techniqueIds.map(id => {
        const move = lookup(TECHNIQUES, id);
        return <li key={id} data-hero-technique={id}><strong>{move.name}</strong>
          <span>{techniqueHints[id] ?? move.description}</span></li>;
      })}</ul>
      {learned.length > 0 && <details className="jh-hero-learned"><summary>所练心法 · {learned.length} 式</summary>
        <ul>{learned.map(node => <li key={node.id}><b>{node.name}</b>　{node.description}</li>)}</ul></details>}
    </section>
  </>;
}

export function HeroPanel({ save, sect, combat, wide, open, onClose, onTrain }) {
  if (wide) return <aside className="jh-hero-panel" aria-label="人物栏" tabIndex={0}>
    <HeroSheet save={save} sect={sect} combat={combat} onTrain={onTrain}/>
  </aside>;
  return <Modal open={open} onClose={onClose} className="jh-hero-dialog" aria-label="人物栏">
    {open && <HeroSheet save={save} sect={sect} combat={combat} onDismiss={onClose} onTrain={onTrain}/>}
  </Modal>;
}
