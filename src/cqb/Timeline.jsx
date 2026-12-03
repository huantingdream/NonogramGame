import { useCallback, useEffect, useRef } from 'react';
import { attackRule, EPSILON, paceRule, stanceRule, TURN_SECONDS, weaponRule } from './rules.js';
import { beginTimelineEdit, previewTimelineEdit, routeAttackStops, waitGaps } from './timeline-edit.js';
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
  plan, draft, cursor, selectedId, editingLocked, onSelect, onContext, onRetargetAttack, onPreview, onCommit, onSubmit,
  canSubmit, replay, playing, time, onSeek, onTogglePlay, onFinish
}) {
  const total = TURN_SECONDS;
  const track = useRef(null);
  const drag = useRef(null);
  const lists = [plan.entries.filter(entry => !entry.moving), plan.entries.filter(entry => entry.moving)];
  const gaps = replay ? [] : waitGaps(plan.entries);
  const shownDuration = replay ? time : Math.max(plan.duration, ...plan.entries.filter(entry => entry.invalid).map(entry => entry.end));
  const contextPoint = (x, y, at, id, routeId, waitWindow) =>
    onContext({ x, y, at, selectedId: id, routeId, waitWindow });
  const editDisabled = replay || editingLocked;

  const finish = useCallback((commit, pointerId) => {
    const active = drag.current;
    if (!active || (pointerId != null && pointerId !== active.pointerId)) return;
    drag.current = null;
    if (commit && active.result) onCommit(active.result, active.gesture.entry.id);
    else if (active.result) onPreview(null);
    if (track.current?.hasPointerCapture(active.pointerId)) track.current.releasePointerCapture(active.pointerId);
  }, [onCommit, onPreview]);

  useEffect(() => {
    function cancelDrag(event) {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      finish(false);
    }
    window.addEventListener('keydown', cancelDrag, true);
    return () => window.removeEventListener('keydown', cancelDrag, true);
  }, [finish]);

  function context(event) {
    event.preventDefault();
    if (editDisabled || drag.current) return;
    const rect = track.current.getBoundingClientRect();
    const at = clamp((event.clientX - rect.left) / rect.width * total, total);
    const clip = event.target.closest('[data-edit-id], [data-route-id]');
    contextPoint(event.clientX, event.clientY, at, clip?.dataset.editId, clip?.dataset.routeId);
  }

  function segmentKey(event, entry) {
    if (editDisabled || drag.current) return;
    if (event.key === 'Enter' && entry.type === 'attack') {
      event.preventDefault();
      onRetargetAttack(entry.id);
      return;
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      contextPoint(rect.x + rect.width / 2, rect.y, entry.start, entry.id, entry.type === 'move' ? entry.id : entry.routeId);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const gesture = beginTimelineEdit(draft, plan.entries, entry.id);
    const left = event.key === 'ArrowLeft';
    if (entry.moving) {
      const move = plan.entries.find(item => item.id === (entry.anchor?.actionId ?? entry.actionId));
      const stops = routeAttackStops(move);
      const stop = left ? stops.findLast(item => item.at < entry.start - EPSILON)
        : stops.find(item => item.at > entry.start + EPSILON);
      if (stop) onCommit(previewTimelineEdit(gesture, stop.at), entry.id);
    } else {
      onCommit(previewTimelineEdit(gesture, entry.start + (left ? -.2 : .2)), entry.id);
    }
  }

  return <section className="cqb-command-line" aria-label="行动时间线">
    {!replay && <button className="cqb-hud-button cqb-line-add" type="button" aria-label="添加行动" title="添加行动" disabled={editDisabled}
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        contextPoint(rect.x + rect.width, rect.y, cursor ?? plan.duration, selectedId);
      }}><CommandIcon name="plus"/></button>}
    <div className="cqb-command-scale" ref={track} onContextMenu={context}
      onPointerMove={event => {
        const active = drag.current;
        if (!active || active.pointerId !== event.pointerId) return;
        const delta = event.clientX - active.x;
        if (!active.result && Math.abs(delta) < 3) return;
        if (!active.result) event.currentTarget.setPointerCapture(event.pointerId);
        active.result = previewTimelineEdit(active.gesture, active.gesture.entry.start + delta / active.width * total);
        onPreview(active.result);
      }}
      onPointerLeave={event => { if (!drag.current?.result) finish(false, event.pointerId); }}
      onPointerUp={event => finish(true, event.pointerId)}
      onPointerCancel={event => finish(false, event.pointerId)}
      onLostPointerCapture={event => {
        if (event.target === event.currentTarget) finish(false, event.pointerId);
      }}>
      <div className="cqb-command-ticks" aria-hidden="true">
        {Array.from({ length: total + 1 }, (_, tick) => <i key={tick} style={{ left: percent(tick, total) }} />)}
        <span className={plan.valid ? '' : 'cqb-time-over'} data-testid="cqb-duration">{seconds(shownDuration)} / {total} 秒</span>
      </div>
      <div className="cqb-command-tracks">
        {lists.map((entries, index) => (index === 0 || entries.length > 0) && <div key={index} className={`cqb-command-track ${index ? 'is-motion' : ''}`}>
          {index === 0 && gaps.map(gap => <button key={gap.start} type="button" className="cqb-command-clip cqb-command-idle"
            data-wait-gap="" data-wait-start={gap.start} data-wait-end={gap.end} disabled={editDisabled}
            aria-label={`待命 ${seconds(gap.start)} 到 ${seconds(gap.end)} 秒，添加行动`}
            style={{ left: percent(gap.start, total), width: percent(gap.end - gap.start, total) }}
            onClick={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              contextPoint(rect.x + rect.width / 2, rect.y, gap.start, undefined, undefined, gap);
            }}><CommandIcon name="wait"/></button>)}
          {entries.map(entry => {
            const label = actionLabel(entry);
            const title = `${label} ${seconds(entry.start)} 到 ${seconds(entry.end)} 秒${entry.issue ? '，' + entry.issue : ''}`;
            const start = Math.min(entry.start, total - 0.06);
            const width = Math.min(total - start, Math.max(0.05, entry.end - entry.start));
            const path = entry.type === 'move' ? entry.path : [];
            return <button type="button" key={entry.id}
              title={entry.type === 'attack' && !replay ? `${title}，双击重选目标` : title} aria-label={title}
              data-edit-id={entry.id}
              data-route-id={entry.type === 'move' ? entry.id : entry.routeId}
              data-testid={entry.moving ? 'cqb-move-attack' : 'cqb-timeline-segment'}
              data-segment-type={entry.type} data-grid-count={Math.max(1, path.length)}
              data-invalid={entry.invalid ? 'true' : undefined} data-start={entry.start} data-end={entry.end}
              aria-pressed={selectedId === entry.id} disabled={editDisabled}
              className={`cqb-command-clip clip-${entry.type}${editDisabled ? '' : ' can-drag'}`}
              style={{ left: percent(start, total), width: percent(width, total) }}
              onClick={() => onSelect(entry.start, entry.id)}
              onDoubleClick={entry.type === 'attack' && !editDisabled ? () => onRetargetAttack(entry.id) : undefined}
              onKeyDown={event => segmentKey(event, entry)}
              onPointerDown={event => {
                if (editDisabled || event.button !== 0 || drag.current) return;
                drag.current = {
                  gesture: beginTimelineEdit(draft, plan.entries, entry.id),
                  x: event.clientX, width: track.current.getBoundingClientRect().width, pointerId: event.pointerId,
                };
                onSelect(entry.start, entry.id);
              }}>
              {path.slice(0, -1).map(step => <i key={step.stepIndex} className="cqb-command-divider" aria-hidden="true"
                style={{ left: percent(step.end - start, width) }}/>)}
              <CommandIcon name={actionIcon(entry)}/>
            </button>;
          })}
        </div>)}
        {replay
          ? <input className="cqb-command-scrub" type="range" aria-label="回放进度" min="0" max={total} step="0.05"
            value={time} onChange={event => onSeek(Number(event.target.value))}/>
          : <button className="cqb-track-target" type="button" aria-label="在时间线上添加行动" disabled={editDisabled}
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
