import { useRef } from 'react';
import { attackRule, paceRule, stanceRule, weaponRule } from './rules.js';

export function actionLabel(action) {
  switch (action.type) {
    case 'move': return paceRule(action.pace)?.name ?? '移动';
    case 'stance': return stanceRule(action.stance)?.name ?? '切换姿态';
    case 'cover': return action.enabled === false ? '离开掩体' : '进入掩体';
    case 'switch': return `切换${weaponRule(action.weapon)?.name ?? ''}`;
    case 'reload': return '装填';
    case 'attack': return attackRule(action.style)?.name ?? '快速攻击';
    default: return '待命';
  }
}

const seconds = value => (Number.isFinite(value) ? value : 0).toFixed(1);
const percent = (value, limit) => `${Math.min(100, Math.max(0, (value / limit) * 100))}%`;

export default function Timeline({
  actions, segments, total, duration, playhead, selectedId, onSelect, onOffset,
  onReorder, onRemove, onClear, busy
}) {
  const trackRef = useRef(null);
  const drag = useRef(null);

  function beginDrag(event, actionId, attackId, offset, minOffset, maxOffset) {
    if (event.button !== 0 || !trackRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { actionId, attackId, offset, minOffset, maxOffset, x: event.clientX, width: trackRef.current.getBoundingClientRect().width };
    onSelect(actionId, attackId);
  }

  function changeOffset(actionId, attackId, offset, minOffset, maxOffset) {
    const clamped = Math.min(maxOffset, Math.max(minOffset, Math.round(offset * 20) / 20));
    onOffset(actionId, attackId, clamped);
  }

  return <section className="cqb-timeline" aria-labelledby="timeline-title">
    <div className="cqb-panel-heading">
      <div>
        <h2 id="timeline-title">行动时间线</h2>
        <p>{busy ? '各玩家的行动同步执行' : '拖动快速攻击片段可调整插入时机'}</p>
      </div>
      <div className="cqb-timeline-meta">
        <strong className={duration > total + 0.001 ? 'cqb-text-alert' : ''}>{seconds(typeof playhead === 'number' ? playhead : duration)} <small>/ {seconds(total)} 秒</small></strong>
        {!busy && <button type="button" className="cqb-text-button" disabled={!actions.length} onClick={onClear}>清空</button>}
      </div>
    </div>
    <div className="cqb-time-grid">
      <div className="cqb-time-axis" ref={trackRef}>
        {Array.from({ length: total + 1 }, (_, i) => <span key={i} style={{ left: percent(i, total) }}>{i} s</span>)}
      </div>
      <div className="cqb-time-track">
        {!segments.length && <span className="cqb-time-empty">在地图上选一格，或从右侧添加动作</span>}
        {segments.map(segment => {
          const action = actions.find(item => item.id === segment.id) ?? segment;
          return <button type="button" key={segment.id} disabled={busy}
            aria-pressed={selectedId === segment.id}
            className={`cqb-time-block cqb-time-${segment.type}`}
            style={{ left: percent(segment.start, total), width: percent(segment.end - segment.start, total) }}
            title={`${actionLabel(action)} · ${seconds(segment.start)}–${seconds(segment.end)} 秒`}
            onClick={() => onSelect(action.id)}>{actionLabel(action)}</button>;
        })}
        {typeof playhead === 'number' && <span className="cqb-time-needle" style={{ left: percent(playhead, total) }}/>}
      </div>
      {segments.flatMap(segment => (segment.attacks ?? []).map(attack => {
        const action = actions.find(item => item.id === segment.id);
        const authored = action?.attacks?.find(item => item.id === attack.id) ?? attack;
        const offset = attack.offset ?? authored.offset ?? 0;
        const start = attack.start ?? segment.start + offset;
        const end = attack.end ?? start;
        const minOffset = attack.minOffset ?? 0;
        const maxOffset = Math.max(minOffset, attack.maxOffset ?? (segment.end - segment.start - (end - start)));
        const label = attack.weapon === 'throwable' || authored.weapon === 'throwable' ? '快抛' : '快攻';
        return <div className="cqb-time-track cqb-time-track-quick" key={attack.id}>
          <button type="button" disabled={busy} className="cqb-time-block cqb-time-quick"
            aria-label={`${label} ${seconds(start)} 到 ${seconds(end)} 秒，方向键微调`}
            aria-pressed={selectedId === attack.id}
            data-testid="cqb-move-attack"
            style={{ left: percent(start, total), width: percent(end - start, total) }}
            onClick={() => onSelect(segment.id, attack.id)}
            onPointerDown={event => beginDrag(event, segment.id, attack.id, offset, minOffset, maxOffset)}
            onPointerMove={event => {
              if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const active = drag.current;
              changeOffset(active.actionId, active.attackId, active.offset + total * (event.clientX - active.x) / active.width, active.minOffset, active.maxOffset);
            }}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              changeOffset(segment.id, attack.id, offset + (event.key === 'ArrowLeft' ? -0.1 : 0.1), minOffset, maxOffset);
            }}>{label} {seconds(start)} s</button>
        </div>;
      }))}
    </div>
    {!busy && !!actions.length && <ol className="cqb-action-list" aria-label="已排入时间线的动作">
      {actions.map((action, index) => <li key={action.id} className={selectedId === action.id ? 'is-selected' : undefined}>
        <button type="button" className="cqb-action-summary" onClick={() => onSelect(action.id)}>
          {actionLabel(action)}
          {action.type === 'move' && <small>{String.fromCharCode(65 + action.x)}{String(action.y + 1).padStart(2, '0')}</small>}
          {!!action.attacks?.length && <small>＋快攻 × {action.attacks.length}</small>}
        </button>
        {selectedId === action.id && actions.length > 1 && <>
          <button type="button" disabled={index === 0} onClick={() => onReorder(action.id, -1)} aria-label="提前此动作">←</button>
          <button type="button" disabled={index === actions.length - 1} onClick={() => onReorder(action.id, 1)} aria-label="推迟此动作">→</button>
        </>}
        <button type="button" onClick={() => onRemove(action.id)} aria-label={`移除${actionLabel(action)}`}>×</button>
      </li>)}
    </ol>}
  </section>;
}
