import { useRef } from 'react';
import { attackRule, paceRule, stanceRule, weaponRule } from './rules.js';
import CommandIcon from './CommandIcon.jsx';

const specialNames = { jump: '跳跃', vault: '翻越', slide: '滑铲' };

export function actionLabel(action) {
  switch (action.type) {
    case 'move': return paceRule(action.pace)?.name ?? '移动';
    case 'pace': return paceRule(action.pace)?.name ?? '移动方式';
    case 'stance': return stanceRule(action.stance)?.name ?? '姿态';
    case 'cover': return action.enabled === false ? '离开掩体' : '进入掩体';
    case 'switch': return weaponRule(action.weapon)?.name ?? '切换装备';
    case 'reload': return '装填';
    case 'attack': return action.weapon === 'throwable' ? '投掷' : attackRule(action.style)?.name ?? '快速攻击';
    case 'special': return specialNames[action.special] ?? '特殊移动';
    default: return '待命';
  }
}

function actionIcon(action) {
  switch (action.type) {
    case 'move': case 'pace': return 'walk';
    case 'stance': return action.stance;
    case 'switch': return action.weapon;
    case 'special': return action.special;
    case 'attack': return action.style === 'aimed' ? 'aim' : action.style === 'quick' ? 'quick' : 'attack';
    default: return action.type;
  }
}

const seconds = (value = 0) => Number(value).toFixed(1);
const clamp = (value, max) => Math.min(max, Math.max(0, value));
const percent = (value, limit) => `${clamp(value / limit, 1) * 100}%`;

export default function Timeline({
  plan, edits, total, cursor, selectedId, onSelect, onContext, onTimeEdit, onSubmit,
  canSubmit, replay, playing, time, onSeek, onTogglePlay, onFinish
}) {
  const track = useRef(null);
  const drag = useRef(null);
  const motions = plan.segments.flatMap(segment => (segment.attacks ?? []).map(attack => ({ ...attack, motion: true })));
  const lists = [plan.segments, motions];
  const authored = new Map(edits.map(edit => [edit.id, edit]));
  const shownDuration = replay ? time : Math.max(plan.duration, ...plan.segments.filter(segment => segment.invalid).map(segment => segment.end));
  const contextPoint = (x, y, at, id, routeId) => onContext({ x, y, at, selectedId: id, routeId });

  function context(event) {
    event.preventDefault();
    if (replay || !track.current) return;
    const rect = track.current.getBoundingClientRect();
    const at = clamp((event.clientX - rect.left) / rect.width * total, total);
    const clip = event.target.closest('[data-edit-id], [data-route-id]');
    contextPoint(event.clientX, event.clientY, at, clip?.dataset.editId, clip?.dataset.routeId);
  }

  function segmentKey(event, entry) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      contextPoint(rect.x + rect.width / 2, rect.y, entry.start, authored.has(entry.id) ? entry.id : undefined, entry.routeId);
      return;
    }
    if (authored.has(entry.id) && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      onTimeEdit(entry.id, clamp(entry.start + (event.key === 'ArrowLeft' ? -0.1 : 0.1), total));
    }
  }

  return <section className="cqb-command-line" aria-label="行动时间线">
    {!replay && <button className="cqb-hud-button cqb-line-add" type="button" aria-label="添加行动" title="添加行动"
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        contextPoint(rect.x + rect.width, rect.y, cursor ?? plan.duration, selectedId);
      }}><CommandIcon name="plus"/></button>}
    <div className="cqb-command-scale" ref={track} onContextMenu={context}
      onPointerMove={event => {
        const active = drag.current;
        if (!active || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        if (Math.abs(event.clientX - active.x) < 3) return;
        onTimeEdit(active.id, clamp(active.start + (event.clientX - active.x) / active.width * total, total));
      }}
      onLostPointerCapture={() => { drag.current = null; }}>
      <div className="cqb-command-ticks" aria-hidden="true">
        {Array.from({ length: total + 1 }, (_, tick) => <i key={tick} style={{ left: percent(tick, total) }} />)}
        <span className={plan.valid ? '' : 'cqb-time-over'} data-testid="cqb-duration">{seconds(shownDuration)} / {total} 秒</span>
      </div>
      <div className="cqb-command-tracks">
        {lists.map((segments, index) => (index === 0 || segments.length > 0) && <div key={index} className={`cqb-command-track ${index ? 'is-motion' : ''}`}>
          {segments.map(segment => {
            const operation = authored.get(segment.id);
            const entry = { ...operation, ...segment, type: operation?.type ?? segment.type ?? 'attack' };
            const label = actionLabel(entry);
            const title = `${label} ${seconds(entry.start)} 到 ${seconds(entry.end)} 秒${entry.issue ? '，' + entry.issue : ''}`;
            const start = Math.min(entry.start, total - 0.06);
            return <button type="button" key={entry.id} title={title} aria-label={title}
              data-edit-id={operation ? entry.id : undefined}
              data-route-id={entry.routeId}
              data-testid={entry.motion ? 'cqb-move-attack' : 'cqb-timeline-segment'}
              data-segment-type={entry.type} data-invalid={entry.invalid ? 'true' : undefined}
              aria-pressed={selectedId === entry.id} disabled={replay}
              className={`cqb-command-clip clip-${entry.type}${operation ? ' can-drag' : ''}`}
              style={{ left: percent(start, total), width: percent(Math.min(total - start, Math.max(0.05, entry.end - entry.start)), total) }}
              onClick={() => onSelect(entry.start, operation ? entry.id : undefined)}
              onKeyDown={event => segmentKey(event, entry)}
              onPointerDown={event => {
                if (event.button !== 0 || !operation) return;
                drag.current = { id: entry.id, start: entry.start, x: event.clientX, width: track.current.getBoundingClientRect().width };
                track.current.setPointerCapture(event.pointerId);
                onSelect(entry.start, entry.id);
              }}>
              <CommandIcon name={actionIcon(entry)}/>
            </button>;
          })}
        </div>)}
        {replay
          ? <input className="cqb-command-scrub" type="range" aria-label="回放进度" min="0" max={total} step="0.05"
            value={time} onChange={event => onSeek(Number(event.target.value))}/>
          : <button className="cqb-track-target" type="button" aria-label="在时间线上添加行动"
            onClick={event => {
              const rect = track.current.getBoundingClientRect();
              const pointer = event.detail > 0;
              const at = pointer ? clamp((event.clientX - rect.left) / rect.width * total, total) : cursor ?? plan.duration;
              onSelect(at);
              contextPoint(pointer ? event.clientX : rect.x + rect.width * at / total, rect.y, at);
            }}/>}
        {(replay || cursor != null) && <i className="cqb-command-needle" style={{ left: percent(replay ? time : cursor, total) }}/>}
      </div>
    </div>
    {replay ? <div className="cqb-line-replay">
      <button className="cqb-hud-button" type="button" aria-label={playing ? '暂停回放' : '播放回放'} onClick={onTogglePlay}>
        <CommandIcon name={playing ? 'pause' : 'play'}/></button>
      <button className="cqb-hud-button" type="button" aria-label="结束回放" data-testid="cqb-skip-replay" onClick={onFinish}>
        <CommandIcon name="skip"/></button>
    </div> : <button className="cqb-primary cqb-line-submit" type="button" data-testid="cqb-plan-submit"
      disabled={!canSubmit} onClick={onSubmit}><CommandIcon name="play"/>行动</button>}
  </section>;
}
