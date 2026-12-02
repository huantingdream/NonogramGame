import { useEffect, useRef } from 'react';
import CommandIcon from './CommandIcon.jsx';

const point = (angle, radius) => [50 + Math.cos(angle) * radius, 50 + Math.sin(angle) * radius];
const asPercent = value => `${value}%`;
const vector = values => values.map(asPercent).join(' ');

function wedge(index, count) {
  const span = 2 * Math.PI / count;
  const angle = -Math.PI / 2 + index * span;
  const edge = span / 2 - 0.028;
  const arc = Array.from({ length: 10 }, (_, part) => point(angle - edge + 2 * edge * part / 9, 52));
  const [left, top] = point(angle, count === 2 ? 30 : 33);
  return { clipPath: `polygon(50% 50%, ${arc.map(vector).join(', ')})`, '--label-x': asPercent(left), '--label-y': asPercent(top) };
}

export default function RadialMenu({ menu, entries, onSelect, onBack, onClose }) {
  const panel = useRef(null);

  useEffect(() => {
    const element = panel.current;
    element.querySelector('[data-command]:not(:disabled)')?.focus({ preventScroll: true });
    function closeFromOutside(event) {
      if (!element.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('pointerdown', closeFromOutside, true);
    return () => window.removeEventListener('pointerdown', closeFromOutside, true);
  }, [menu.level, onClose]);

  function handleKeys(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onBack ? onBack() : onClose();
    }
    const change = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!change) return;
    const options = [...panel.current.querySelectorAll('[data-command]:not(:disabled)')];
    if (!options.length) return;
    event.preventDefault();
    const current = options.indexOf(document.activeElement);
    options[(current + change + options.length) % options.length]?.focus();
  }

  return <div className="cqb-radial" role="menu" ref={panel} aria-label={menu.title ?? '行动菜单'}
    style={{ '--menu-x': `${menu.x}px`, '--menu-y': `${menu.y}px` }}
    onKeyDown={handleKeys} onContextMenu={event => event.preventDefault()}>
    {entries.length === 1
      ? <button type="button" role="menuitem" data-command className="cqb-pie-single" disabled={entries[0].disabled}
        onClick={() => onSelect(entries[0])}><CommandIcon name={entries[0].icon}/>{entries[0].label}</button>
      : entries.map((entry, index) => <button type="button" role="menuitem" data-command key={entry.id}
        style={wedge(index, entries.length)} disabled={entry.disabled} className="cqb-pie-wedge"
        onClick={() => onSelect(entry)}><span><CommandIcon name={entry.icon}/>{entry.label}</span></button>)}
    <button type="button" className="cqb-pie-center" aria-label={onBack ? '返回上一级' : '取消'}
      title={onBack ? '返回上一级' : '取消'} onClick={onBack ?? onClose}><CommandIcon name={onBack ? 'back' : 'close'}/></button>
  </div>;
}
