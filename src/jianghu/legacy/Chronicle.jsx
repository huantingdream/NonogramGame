import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { journeyHistory, SECTS } from '../../../shared/jianghu/index.js';
import { Modal } from '../../components/Modal.jsx';
import { Icon } from '../Art.jsx';
import './chronicle.css';

const marks = {
  depart: 'road', encounter: 'encounter', choice: 'book', combat: 'attack',
  clue: 'clue', story: 'seal', reward: 'bag', return: 'inn',
};
const stamp = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

function optionText(group, index, hasActive) {
  if (group.active) return '本趟 · ' + group.routeName;
  const distance = hasActive ? index : index + 1;
  return (distance === 1 ? '上一趟' : distance + ' 趟前') + ' · ' + group.routeName;
}

function ChronicleContent({ save, onDismiss }) {
  const groups = useMemo(() => journeyHistory(save), [save]);
  const [selection, setSelection] = useState(null);
  const [awayFromTop, setAwayFromTop] = useState(false);
  const scroller = useRef(null);
  const anchor = useRef(null);
  const selected = groups.find(group => group.tripId === selection) || groups[0];
  const tripId = selected?.tripId;
  const newest = selected?.entries[0]?.id;
  const date = selected && new Date(selected.time);

  // Keep the first visible line in place when a new combat round is inserted above it.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const kept = anchor.current;
    const row = kept && kept.tripId === tripId && Array.from(box.querySelectorAll('[data-entry-id]'))
      .find(item => item.dataset.entryId === kept.id);
    if (row) {
      box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - kept.offset;
    } else {
      box.scrollTop = 0;
      anchor.current = null;
      setAwayFromTop(false);
    }
  }, [tripId, newest, selected?.entries.length]);

  function rememberLine() {
    const box = scroller.current;
    if (box.scrollTop < 2) {
      anchor.current = null;
      setAwayFromTop(false);
      if (selected === groups[0]) setSelection(null);
      return;
    }
    const edge = box.getBoundingClientRect().top;
    const row = Array.from(box.querySelectorAll('[data-entry-id]')).find(item => item.getBoundingClientRect().bottom > edge);
    if (row) {
      anchor.current = { tripId, id: row.dataset.entryId, offset: row.getBoundingClientRect().top - edge };
      setSelection(tripId);
      setAwayFromTop(true);
    }
  }

  function selectTrip(id) {
    anchor.current = null;
    if (scroller.current) scroller.current.scrollTop = 0;
    setAwayFromTop(false);
    setSelection(id === groups[0]?.tripId ? null : id);
  }

  const sect = SECTS.find(sect => sect.id === save.sectId);
  const entries = selected?.entries || [{
    id: 'enroll', kind: 'sect', title: '拜入' + sect.name, text: sect.identity,
  }];
  return <>
    <header className="jh-chronicle-head">
      <Icon name="book" size={26}/><h2>游历记录</h2>
      {(awayFromTop || selected !== groups[0]) && <button type="button" className="jh-chronicle-jump"
        onClick={() => selectTrip(null)}>回到最新 ↑</button>}
      {onDismiss && <button type="button" className="jh-chronicle-close" aria-label="关闭游历记录" onClick={onDismiss}>×</button>}
    </header>
    {selected && <div className="jh-chronicle-trip">
      {groups.length > 1 ? <select aria-label="查看行程" value={tripId} onChange={e => selectTrip(e.target.value)}>
        {groups.map((group, index) => <option key={group.tripId} value={group.tripId}>{optionText(group, index, groups[0].active)}</option>)}
      </select> : <strong>{selected.routeName}</strong>}
      <div className="jh-chronicle-dateline"><span data-active={selected.active}>{selected.active ? '游历中' : '已归程'}</span>
        {Number.isFinite(date.getTime()) && <time dateTime={date.toISOString()}>
          {date.getFullYear() !== new Date().getFullYear() && date.getFullYear() + '年'}{stamp.format(date)} {selected.active ? '出发' : '归来'}
        </time>}</div>
    </div>}
    <div ref={scroller} className="jh-chronicle-scroll" role="region" aria-label="按发生顺序从新到旧的记录"
      tabIndex={selected ? 0 : undefined} onScroll={rememberLine}>
      <ol className="jh-chronicle-entries">
        {entries.map(entry => <li key={entry.id} data-entry-kind={entry.kind} data-entry-id={entry.id}>
          <span className="jh-chronicle-mark"><Icon name={marks[entry.kind] || sect.id} size={19}/></span>
          <div><strong>{entry.title}</strong>{entry.text && entry.text !== entry.title && <p>{entry.text}</p>}</div>
        </li>)}
      </ol>
    </div>
  </>;
}

export function Chronicle({ save, wide, open, onClose }) {
  if (wide) return <aside className="jh-chronicle" aria-label="游历记录"><ChronicleContent save={save}/></aside>;
  return <Modal open={open} onClose={onClose} className="jh-chronicle-dialog" aria-label="游历记录">
    {open && <ChronicleContent save={save} onDismiss={onClose}/>}
  </Modal>;
}
