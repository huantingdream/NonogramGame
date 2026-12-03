import { EPSILON, TURN_SECONDS, clamp } from './rules.js';

const SNAP = .12;

export function actionEntries(actions, edits, segments, issues) {
  const nestedAttacks = segments.flatMap(part => part.attacks ?? []);
  return [...actions, ...edits].map(order => {
    const parts = segments.filter(part => part.id === order.id || part.routeId === order.id);
    const nested = nestedAttacks.find(part => part.id === order.id);
    const first = parts[0] ?? nested;
    const issue = issues.find(item => item.actionId === order.id);
    const path = parts.flatMap(part => part.path ?? []).filter(step => step.reachable);
    const last = parts.at(-1) ?? nested;
    return { ...order, ...first, id: order.id, type: order.type, path,
      start: first?.start ?? issue?.start ?? order.at ?? 0,
      end: (order.type === 'move' ? last?.arrival : undefined) ?? last?.end ?? issue?.end ?? order.at ?? 0,
      to: last?.to, moving: order.routeAttack || first?.moving,
      invalid: Boolean(issue || first?.invalid), issue: issue?.message ?? first?.issue };
  }).sort((a, b) => a.start - b.start || Number(b.type === 'move') - Number(a.type === 'move'));
}

export function waitGaps(entries) {
  const gaps = [];
  let end = 0;
  for (const entry of entries) {
    if (entry.invalid) continue;
    if (entry.start > end + EPSILON) gaps.push({ start: end, end: entry.start });
    end = Math.max(end, entry.end);
  }
  if (end < TURN_SECONDS - EPSILON) gaps.push({ start: end, end: TURN_SECONDS });
  return gaps;
}

export function replaceWaitGap(draft, entries, gap, order, duration) {
  const shift = Math.max(0, duration - (gap.end - gap.start));
  const starts = new Map(entries.map(item => [item.id, item.start]));
  const shiftLater = item => {
    const start = starts.get(item.id) ?? item.at;
    return shift > EPSILON && !item.anchor && start >= gap.end - EPSILON
      ? { ...item, at: start + shift, independent: true } : item;
  };
  return { ...draft, actions: draft.actions.map(shiftLater), edits: [...draft.edits.map(shiftLater), order] };
}

export function beginTimelineEdit(draft, entries, id) {
  return { draft, entries, entry: entries.find(item => item.id === id), trims: new Map() };
}

export function routeAttackStops(move) {
  if (!move?.path?.length) return [];
  const stops = move.path.map(step => ({
    at: step.start, anchor: { actionId: move.id, stepIndex: step.stepIndex, front: true },
  }));
  const last = move.path.at(-1);
  return [...stops, { at: last.end, anchor: { actionId: move.id, routeEnd: true } }];
}

export function nearestRouteAttackStop(move, seconds) {
  return routeAttackStops(move).reduce((nearest, stop) =>
    !nearest || Math.abs(stop.at - seconds) < Math.abs(nearest.at - seconds) ? stop : nearest, null);
}

export function previewTimelineEdit(gesture, seconds) {
  const { entry, entries, trims, draft } = gesture;
  if (entry.moving) {
    const move = entries.find(item => item.id === (entry.anchor?.actionId ?? entry.actionId));
    const stop = nearestRouteAttackStop(move, seconds);
    if (!stop) return { at: entry.start, draft };
    return { at: stop.at, draft: { ...draft, edits: draft.edits.map(order =>
      order.id === entry.id ? { ...order, ...stop, routeAttack: true, independent: false } : order) } };
  }
  const duration = Math.max(0, entry.end - entry.start);
  const requested = clamp(seconds, 0, TURN_SECONDS);
  let at = requested;
  let snapped = false;
  if (entry.type !== 'move') {
    const candidates = requested < entry.start ? [...entries].reverse() : entries;
    for (const move of candidates) {
      if (move.type !== 'move' || move.invalid || !move.path.length) continue;
      const fromRight = entry.start >= move.end - EPSILON;
      const fromLeft = entry.end <= move.start + EPSILON;
      if (!fromRight && !fromLeft) continue;
      const path = move.path;
      let count = trims.get(move.id)?.count ?? path.length;
      const edge = () => fromRight
        ? (path[count - 1]?.end ?? move.start)
        : (path[path.length - count - 1]?.end ?? move.start);
      const trigger = fromRight ? requested : requested + duration;
      const intrusion = () => fromRight ? edge() - trigger : trigger - edge();
      const damping = () => {
        const step = fromRight ? path[count - 1] : path[path.length - count];
        return step ? Math.min(SNAP, (step.end - step.start) / 2) : SNAP;
      };
      if (intrusion() < -damping()) continue;
      while (count > 0 && intrusion() > damping() + EPSILON) count -= 1;
      if (count < path.length) trims.set(move.id, { path: path.slice(0, count), count, fromRight, edge: edge() });
      if (count === 0 && intrusion() > SNAP + EPSILON) continue;
      at = edge() - (fromLeft ? duration : 0);
      snapped = true;
    }
  }
  if (!snapped) {
    const boundaries = entries.filter(item => item.id !== entry.id && !item.invalid && !trims.has(item.id))
      .flatMap(item => [item.end, item.start - duration]);
    const nearest = boundaries.reduce((best, time) =>
      Math.abs(time - requested) < Math.abs(best - requested) ? time : best, Infinity);
    if (Math.abs(nearest - requested) <= SNAP) at = nearest;
  }
  at = clamp(at, 0, TURN_SECONDS);
  const starts = new Map(entries.map(item => [item.id, item.start]));
  const retime = order => {
    if (order.id === entry.id) return { ...order, at, anchor: undefined, independent: true };
    const trim = trims.get(order.anchor?.actionId);
    if (!trim) return order;
    const removed = !trim.count || (!order.anchor.routeEnd && order.anchor.stepIndex > trim.path.at(-1).stepIndex);
    if (!removed) return order;
    // Keep commands attached to cut cells at their previous time as standalone actions.
    return { ...order, at: starts.get(order.id) ?? order.at, anchor: undefined, routeAttack: false, independent: true };
  };
  const actions = draft.actions.flatMap(order => {
    const trim = trims.get(order.id);
    if (!trim) {
      if (entry.type === 'move' && order.id !== entry.id) return [{ ...order, at: starts.get(order.id) ?? order.at, independent: true }];
      return [retime(order)];
    }
    if (!trim.count) return [];
    const { x, y } = trim.path.at(-1);
    const routePrefix = trim.path.map(step => ({ x: step.x, y: step.y }));
    const waypoints = routePrefix.filter(step =>
      order.waypoints?.some(waypoint => waypoint.x === step.x && waypoint.y === step.y));
    return [{ ...order, x, y, waypoints, routePrefix, stepLimit: trim.count,
      ...(trim.fromRight ? {} : { at: trim.edge }) }];
  });
  if (entry.type === 'move') actions.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return { at, draft: { ...draft, actions, edits: draft.edits.map(retime) } };
}
