import { cellKey, tileAt } from './maps.js';
import { isFirearm } from './attack-geometry.js';
import {
  EPSILON, MAX_FUSE, MOVING_ATTACK_SPEED, QUICK_SIDEARM_TIME, TURN_SECONDS, WEAPON_SWITCH_TIME,
  attackRule, clamp, direction, loadoutRule, paceRule, point, specialRule, stanceRule, weaponRule,
} from './rules.js';
import { actionEntries } from './timeline-edit.js';

const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function findPath(map, from, to) {
  if (tileAt(map, to.x, to.y)?.type !== 'floor') return [];
  const origin = cellKey(from.x, from.y);
  const destination = cellKey(to.x, to.y);
  if (origin === destination) return [];
  const queue = [point(from)];
  const previous = new Map([[origin, null]]);
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    for (const [dx, dy] of NEIGHBORS) {
      const x = current.x + dx;
      const y = current.y + dy;
      const key = cellKey(x, y);
      if (previous.has(key) || tileAt(map, x, y)?.type !== 'floor') continue;
      previous.set(key, current);
      if (key === destination) {
        const path = [{ x, y }];
        let last = current;
        while (cellKey(last.x, last.y) !== origin) {
          path.push(last);
          last = previous.get(cellKey(last.x, last.y));
        }
        return path.reverse();
      }
      queue.push({ x, y });
    }
  }
  return [];
}

export function coverOptions(map, position, stance) {
  if (stance === 'prone') return [];
  return NEIGHBORS.flatMap(([dx, dy]) => {
    const tile = tileAt(map, position.x + dx, position.y + dy);
    if (!tile || tile.type === 'floor' || (tile.type === 'half' && stance !== 'crouch')) return [];
    return [{ x: tile.x, y: tile.y, type: tile.type === 'half' ? 'half' : 'full' }];
  });
}

function prepareAttack(map, unit, action, moving, edited = false) {
  const style = moving ? 'quick' : (action.style ?? 'quick');
  const rule = attackRule(style);
  const weapon = action.weapon ?? (action.quickSidearm ? 'sidearm' : unit.weapon);
  const gear = weaponRule(weapon);
  const target = action.target;
  if (!rule || !gear) return { error: '请选择有效的攻击方式和装备。' };
  const firearm = isFirearm(weapon);
  const hasDirection = firearm && Number.isFinite(action.direction);
  if (!hasDirection && (!target || !tileAt(map, target.x, target.y) || (firearm && action.targetMode === 'landing'))) {
    return { error: firearm ? '请选择射击方向。' : '请选择地图中的攻击目标格。' };
  }

  const melee = style === 'light' || style === 'heavy';
  if (melee !== (weapon === 'melee')) return { error: '近战武器使用轻击或重击。' };
  if (style === 'aimed' && unit.moved && !edited) return { error: '瞄准攻击必须安排在移动前。' };
  if (style === 'standard' && !unit.moved) return { error: '标准攻击必须安排在移动后。' };

  const quickSidearm = style === 'quick' && weapon === 'sidearm' && unit.weapon === 'primary' && Boolean(action.quickSidearm);
  const quickThrow = style === 'quick' && weapon === 'throwable';
  if (weapon !== unit.weapon && !quickSidearm && !quickThrow) return { error: '请先在时间线上切换到该装备。' };
  if (gear.magazine && !unit.ammo[weapon]) return { error: `${gear.name}余量不足。` };

  const fuse = weapon === 'throwable' ? clamp(Number(action.fuse) || 0, 0, MAX_FUSE) : 0;
  const duration = rule.duration + fuse + (quickSidearm ? QUICK_SIDEARM_TIME : 0);
  return {
    type: 'attack', style, weapon, stance: unit.stance,
    ...(hasDirection ? { direction: action.direction } : { target: point(target) }),
    fuse, quickSidearm, quickThrow, duration,
    windup: fuse + rule.duration * 0.65 + (quickSidearm ? QUICK_SIDEARM_TIME / 2 : 0),
  };
}

function spendAmmo(unit, attack) {
  if (attack.weapon in unit.ammo) unit.ammo[attack.weapon] -= 1;
}

function pointAlong(route, from, progress) {
  const index = Math.floor(progress);
  if (index >= route.length) return point(route.at(-1));
  const previous = index === 0 ? from : route[index - 1];
  const next = route[index];
  const fraction = progress - index;
  return {
    x: previous.x + (next.x - previous.x) * fraction,
    y: previous.y + (next.y - previous.y) * fraction,
  };
}

function progressAt(time, speed, attacks) {
  let lost = 0;
  for (const attack of attacks) {
    lost += clamp(time - attack.offset, 0, attack.duration) * (1 - MOVING_ATTACK_SPEED);
  }
  return Math.max(0, time - lost) * speed;
}

function timeForDistance(distance, speed, attacks) {
  let time = distance / speed;
  for (const attack of attacks) {
    if (time <= attack.offset) break;
    const slowed = Math.min((time - attack.offset) / MOVING_ATTACK_SPEED, attack.duration);
    time += slowed * (1 - MOVING_ATTACK_SPEED);
  }
  return time;
}

export function positionOnMove(movement, time) {
  if (time >= movement.arrival) return movement.to;
  const traveled = progressAt(Math.max(0, time - movement.start), movement.speed, movement.attacks);
  return pointAlong(movement.path, movement.from, traveled);
}

function routeThrough(map, from, action) {
  const destinations = action.routePrefix ?? [...(action.waypoints ?? []), { x: action.x, y: action.y }];
  const route = [];
  for (const destination of destinations) {
    if (!destination || tileAt(map, destination.x, destination.y)?.type !== 'floor') return [];
    if (destination.x === from.x && destination.y === from.y) continue;
    const leg = findPath(map, from, destination);
    if (!leg.length) return [];
    route.push(...leg);
    from = destination;
  }
  return action.stepLimit == null ? route : route.slice(0, action.stepLimit);
}

function scheduleMove(map, unit, action, start, addIssue, options = {}) {
  const pace = paceRule(action.pace ?? 'alert');
  if (!pace || (pace.standOnly && unit.stance !== 'stand')) {
    addIssue('当前姿态无法使用该移动方式。');
    return null;
  }
  if (unit.aimed) {
    addIssue('本回合安排瞄准攻击后无法移动。');
    return null;
  }
  const from = point(unit);
  const destination = { x: action.x, y: action.y };
  const route = options.route ?? routeThrough(map, from, action);
  if (!route.length) {
    addIssue('请选择可以到达且与当前位置不同的地面格。');
    return null;
  }

  const speed = stanceRule(unit.stance).speed * pace.speed * loadoutRule(unit.loadoutId).speed;
  const window = Math.max(0, TURN_SECONDS - start);
  const attacks = [];
  const budget = options.attackBudget ?? loadoutRule(unit.loadoutId).moveAttacks;
  const plannedAttacks = Array.isArray(action.attacks) ? [...action.attacks] : [];
  plannedAttacks.sort((a, b) => (Number(a.offset) || 0) - (Number(b.offset) || 0));
  for (const planned of plannedAttacks) {
    if (attacks.length >= budget) {
      addIssue(`此配装每段路线最多插入 ${budget} 次快速攻击。`, planned.id);
      continue;
    }
    const attack = prepareAttack(map, unit, planned, true);
    if (attack.error) {
      addIssue(attack.error, planned.id);
      continue;
    }
    const distanceAtTurnEnd = progressAt(window, speed, attacks) - speed * attack.duration * (1 - MOVING_ATTACK_SPEED);
    const cellsAvailable = Math.min(route.length, Math.floor(distanceAtTurnEnd + EPSILON));
    const latest = Math.min(
      window - attack.duration,
      timeForDistance(cellsAvailable, speed, attacks) - attack.duration * MOVING_ATTACK_SPEED,
    );
    const earliest = attacks.length ? attacks.at(-1).offset + attacks.at(-1).duration : 0;
    const requested = Number(planned.offset) || 0;
    const routeEnd = timeForDistance(route.length, speed, attacks);
    const fits = planned.routeAttack
      ? requested >= earliest - EPSILON && requested <= routeEnd + EPSILON && requested + attack.duration <= window + EPSILON
      : latest + EPSILON >= earliest;
    if (!fits) {
      addIssue('这次快速攻击放不进本段路线的剩余时间。', planned.id);
      continue;
    }
    const offset = planned.routeAttack ? requested : clamp(requested, earliest, latest);
    attacks.push({
      ...attack, id: planned.id, offset, start: start + offset, end: start + offset + attack.duration,
      impact: start + offset + attack.windup, moving: true, actionId: options.routeId ?? action.id,
      edited: Boolean(planned.edited), routeAttack: Boolean(planned.routeAttack),
    });
    spendAmmo(unit, attack);
  }

  let previousEnd = start;
  const path = route.map((tile, index) => {
    const arrival = timeForDistance(index + 1, speed, attacks);
    const end = start + arrival;
    const step = {
      ...tile, from: index ? route[index - 1] : from, start: previousEnd, end,
      reachable: arrival <= window + EPSILON, actionId: options.routeId ?? action.id,
      stepIndex: (options.stepBase ?? 0) + index,
    };
    previousEnd = end;
    return step;
  });
  const reached = path.filter((step) => step.reachable);
  const final = reached.at(-1) ?? { ...from, end: start };
  const finalMoveOffset = final.end - start;
  const end = Math.max(final.end, attacks.at(-1)?.end ?? start);
  for (const [index, attack] of attacks.entries()) {
    const later = attacks[index + 1];
    const otherAttacks = attacks.filter((other) => other.id !== attack.id);
    attack.minOffset = index > 0 ? attacks[index - 1].offset + attacks[index - 1].duration : 0;
    attack.maxOffset = Math.max(attack.minOffset, Math.min(
      window - attack.duration,
      timeForDistance(reached.length, speed, otherAttacks) - attack.duration * MOVING_ATTACK_SPEED,
      later ? later.offset - attack.duration : Infinity,
    ));
    attack.from = pointAlong(route, from, progressAt(Math.min(finalMoveOffset, attack.offset), speed, attacks));
    attack.to = pointAlong(route, from, progressAt(Math.min(finalMoveOffset, attack.offset + attack.duration), speed, attacks));
    attack.origin = pointAlong(route, from, progressAt(Math.min(finalMoveOffset, attack.impact - start), speed, attacks));
    attack.movingAtImpact = attack.impact < final.end - EPSILON;
    if (attack.routeAttack) attack.moving = attack.movingAtImpact;
  }

  if (!reached.length && !options.preview) {
    addIssue('剩余时间不足以走到下一个格子。');
    return null;
  }
  if (reached.length) {
    const beforeFinal = reached.at(-2) ?? from;
    unit.facing = direction(beforeFinal, final);
    unit.x = final.x;
    unit.y = final.y;
    unit.moved = true;
    unit.cover = null;
  }
  return {
    id: action.id, routeId: options.routeId ?? action.id, type: 'move', start, end, arrival: final.end,
    pace: pace.id, speed, stance: unit.stance, weapon: unit.weapon, from, to: point(final),
    requested: destination, truncated: reached.length !== path.length, attacks, path,
  };
}

export function durationOf(order) {
  switch (order.type) {
    case 'attack': return (attackRule(order.style ?? 'quick')?.duration ?? 0.62)
      + (order.quickSidearm ? QUICK_SIDEARM_TIME : 0) + (order.weapon === 'throwable' ? clamp(Number(order.fuse) || 0, 0, MAX_FUSE) : 0);
    case 'stance': return stanceRule(order.stance)?.time ?? 0.25;
    case 'switch': return WEAPON_SWITCH_TIME;
    case 'reload': return weaponRule(order.weapon)?.reload ?? 0.85;
    case 'cover': return order.enabled === false ? 0.20 : 0.24;
    case 'pace': return 0;
    case 'wait': return clamp(Number(order.duration) || 0.5, 0.1, TURN_SECONDS);
    case 'special': return specialRule(order.special ?? order.move)?.duration ?? 0.55;
    default: return 0.07;
  }
}

export function specialTargets(map, from, special) {
  if (!specialRule(special)) return [];
  return NEIGHBORS.flatMap(([dx, dy]) => {
    const step = tileAt(map, from.x + dx, from.y + dy);
    const landing = tileAt(map, from.x + dx * 2, from.y + dy * 2);
    if (special === 'vault') return step?.type === 'half' && landing?.type === 'floor' ? [point(landing)] : [];
    if (step?.type !== 'floor') return [];
    if (landing?.type === 'floor') return special === 'slide' ? [point(landing), point(step)] : [point(landing)];
    return special === 'slide' ? [point(step)] : [];
  });
}

function plannedMovement(map, projected, order, start, options) {
  return scheduleMove(map, { ...projected, ammo: { ...projected.ammo } }, order, start, () => {}, { ...options, preview: true });
}

export function compilePlan(match, unitId, draft = {}) {
  const unit = match.units.find((candidate) => candidate.id === unitId);
  if (!unit) return { valid: false, errors: ['未找到规划单位。'], issues: [], segments: [], entries: [], path: [], duration: 0, end: null };
  const { map } = match;
  const projected = { ...unit, ammo: { ...unit.ammo }, moved: false, aimed: false };
  const segments = [];
  const skippedPath = [];
  const issues = [];
  const pending = (Array.isArray(draft?.edits) ? draft.edits : []).map((item, index) => ({
    ...item, id: item?.id ?? `edit-${index}`, at: Math.max(0, Number(item?.at) || 0),
  }));
  const actions = (Array.isArray(draft?.actions) ? draft.actions : []).map((order, index) => ({
    ...order, id: order?.id ?? `action-${index}`,
  }));
  const authoredEdits = [...pending];
  let time = 0;

  function reject(order, message, edited, at = time, duration = durationOf(order), actionId = order.id) {
    issues.push({ actionId, message, start: at, end: at + duration });
    if (edited) segments.push({
      ...order, id: actionId, start: at, end: at + duration, invalid: true, issue: message, edited: true,
    });
  }

  function apply(action, edited = false, preferred) {
    const addIssue = (message, duration) => reject(action, message, edited, time, duration);
    const append = (details, duration) => {
      if (time + duration > TURN_SECONDS + EPSILON) {
        addIssue('这项操作超出 5 秒回合预算。', duration);
        return false;
      }
      const end = Math.min(TURN_SECONDS, time + duration);
      segments.push({ id: action.id, type: action.type, start: time, end, edited, ...details });
      time = end;
      return true;
    };

    switch (action.type) {
      case 'pace': {
        const pace = paceRule(action.pace);
        if (!pace || (pace.standOnly && projected.stance !== 'stand')) addIssue('当前姿态无法使用该移动方式。');
        else if (append({ pace: pace.id }, 0)) projected.pace = pace.id;
        break;
      }
      case 'stance': {
        const stance = stanceRule(action.stance);
        if (!stance) addIssue('请选择有效的姿态。');
        else if ((stance.id !== projected.stance || edited) && append({ stance: stance.id }, stance.time)) {
          projected.stance = stance.id;
          if (projected.pace === 'sprint' && stance.id !== 'stand') projected.pace = 'run';
          if (stance.id === 'prone' || (projected.cover?.type === 'half' && stance.id !== 'crouch')) projected.cover = null;
        }
        break;
      }
      case 'cover': {
        const enabled = action.enabled !== false;
        if (!enabled) {
          if ((projected.cover || edited) && append({ cover: null, enabled }, 0.20)) projected.cover = null;
          break;
        }
        const choices = coverOptions(map, projected, projected.stance);
        const cover = action.target
          ? choices.find(({ x, y }) => x === action.target.x && y === action.target.y)
          : choices.find(({ type }) => type === 'full') ?? choices[0];
        if (!cover) addIssue('全掩体可站立或蹲姿使用，半掩体需在相邻格保持蹲姿。');
        else if (append({ cover, enabled }, 0.24)) projected.cover = cover;
        break;
      }
      case 'switch': {
        if (!weaponRule(action.weapon)) addIssue('请选择有效的装备。');
        else if ((action.weapon !== projected.weapon || edited) && append({ weapon: action.weapon }, WEAPON_SWITCH_TIME)) projected.weapon = action.weapon;
        break;
      }
      case 'reload': {
        const weapon = weaponRule(projected.weapon);
        if (!weapon.reload) addIssue('当前装备无法补充弹量。');
        else if (append({ weapon: weapon.id }, weapon.reload)) projected.ammo[weapon.id] = weapon.magazine;
        break;
      }
      case 'attack': {
        const attack = prepareAttack(map, projected, action, false, edited);
        if (attack.error) addIssue(attack.error);
        else if (append({ ...attack, origin: point(projected), movingAtImpact: false, impact: time + attack.windup }, attack.duration)) {
          spendAmmo(projected, attack);
          projected.facing = attack.direction ?? direction(projected, attack.target);
          if (attack.style === 'aimed') projected.aimed = true;
        }
        break;
      }
      case 'wait':
        append({}, durationOf(action));
        break;
      case 'special': {
        const special = specialRule(action.special ?? action.move);
        if (projected.aimed || !special || projected.stance === 'prone') {
          addIssue('当前姿态或瞄准状态无法使用这个动作。');
          break;
        }
        const from = point(projected);
        const choices = specialTargets(map, from, special.id);
        const toward = preferred ?? { x: from.x + Math.cos(projected.facing), y: from.y + Math.sin(projected.facing) };
        const distance = (cell) => Math.hypot(cell.x - toward.x, cell.y - toward.y);
        const to = action.target
          ? choices.find(({ x, y }) => x === action.target.x && y === action.target.y)
          : choices.sort((a, b) => distance(a) - distance(b))[0];
        if (!to) {
          addIssue(special.id === 'vault' ? '翻越需要相邻矮掩体和掩体后的空地。' : '此处缺少有效的落脚格。');
          break;
        }
        const end = time + special.duration;
        const path = [{ ...to, from, start: time, end, reachable: true, actionId: action.id, stepIndex: 0 }];
        const stance = special.id === 'slide' ? 'crouch' : projected.stance;
        if (append({
          type: 'move', special: special.id, routeId: action.id, stance: projected.stance,
          endStance: stance, weapon: projected.weapon, speed: 1 / special.duration, from, to, requested: to,
          pace: projected.pace ?? 'run', arrival: Math.min(TURN_SECONDS, end), path, attacks: [],
        }, special.duration)) {
          projected.facing = direction(from, to);
          projected.x = to.x;
          projected.y = to.y;
          projected.stance = stance;
          if (stance !== 'stand' && projected.pace === 'sprint') projected.pace = 'run';
          projected.moved = true;
          projected.cover = null;
        }
        break;
      }
      default:
        addIssue('此操作类型不可用。');
    }
  }

  function remove(edit) {
    pending.splice(pending.indexOf(edit), 1);
  }

  function place(edit, at, preferred) {
    remove(edit);
    if (at < time - EPSILON) {
      reject(edit, '这个时间点已被前一项行动占用。', true, at);
      return;
    }
    if (at > TURN_SECONDS + EPSILON) {
      reject(edit, '到达所选节点时已超过 5 秒回合预算。', true, at);
      return;
    }
    time = Math.max(time, at);
    apply(edit, true, preferred);
  }

  function flushAbsolute(limit) {
    const due = pending.filter((edit) => !edit.anchor && edit.at <= limit + EPSILON).sort((a, b) => a.at - b.at);
    for (const edit of due) place(edit, edit.at);
  }

  function flushRoute(routeId) {
    for (const edit of pending.filter((item) => item.anchor?.actionId === routeId)) {
      remove(edit);
      reject(edit, '对应的路径节点无法到达。', true, edit.at);
    }
  }

  function addMove(order) {
    const routeId = order.id;
    const planned = routeThrough(map, projected, order);
    const issue = (message, actionId) => reject(order, message, false, time, 0, actionId);
    if (!planned.length || projected.aimed) {
      if (projected.aimed) {
        skippedPath.push(...planned.map((tile, i) => ({
          ...tile, from: i ? planned[i - 1] : point(projected), start: time, end: time,
          reachable: false, stepIndex: i, actionId: routeId,
        })));
      } else issue('请选择可以到达且与当前位置不同的地面格。');
      flushRoute(routeId);
      return;
    }

    const routeStart = time;
    let remaining = planned;
    let stepBase = 0;
    let part = 0;
    let attacksRemaining = loadoutRule(unit.loadoutId).moveAttacks;
    const legacy = (order.attacks ?? []).map((attack) => ({
      edit: attack, at: routeStart + (Number(attack.offset) || 0), legacy: true,
    }));

    while (remaining.length && !projected.aimed) {
      let pace = projected.pace ?? order.pace ?? 'alert';
      if (pace === 'sprint' && projected.stance !== 'stand' && (part || projected.pace)) pace = 'run';
      const move = { ...order, id: part ? `${routeId}:${part}` : routeId, pace };
      const options = { route: remaining, routeId, stepBase, attackBudget: attacksRemaining };
      const rough = plannedMovement(map, projected, { ...move, attacks: [] }, time, options);
      if (!rough) {
        issue('当前姿态无法使用该移动方式。');
        break;
      }

      function inRoute(edit, path) {
        if (!edit.anchor) return edit.at;
        if (edit.anchor.actionId !== routeId) return Infinity;
        if (edit.anchor.routeEnd) return path.findLast(step => step.reachable)?.end ?? Infinity;
        const index = edit.anchor.stepIndex - stepBase;
        if (edit.anchor.front) return path[index]?.start ?? Infinity;
        return index === -1 ? time : (path[index]?.end ?? Infinity);
      }
      const endOf = (preview) => preview.path.at(-1).end;
      const inline = (item) => item.type === 'attack' && !item.independent && (item.style ?? 'quick') === 'quick';
      const onRoute = (at, preview) => at >= time - EPSILON && at <= endOf(preview) + EPSILON;
      const quicks = [...legacy];
      const offsetAt = (entry) => ({ ...entry.edit, edited: !entry.legacy, offset: Math.max(0, entry.at - time) });
      const previewWithAttacks = () => plannedMovement(map, projected, { ...move, attacks: quicks.map(offsetAt) }, time, options) ?? rough;
      let shaping = legacy.length ? previewWithAttacks() : rough;
      const quickEdits = pending.filter(inline).sort((a, b) => inRoute(a, rough.path) - inRoute(b, rough.path));
      for (const edit of quickEdits) {
        const at = inRoute(edit, shaping.path);
        if (!onRoute(at, shaping)) continue;
        quicks.push({ edit, at });
        shaping = previewWithAttacks();
      }

      const boundary = pending.filter((item) => !inline(item))
        .map((item) => ({ edit: item, at: inRoute(item, shaping.path) }))
        .filter(({ edit, at }) => onRoute(at, shaping)
          && !(edit.independent && at >= endOf(shaping) - EPSILON))
        .sort((a, b) => a.at - b.at)[0];
      const routeCount = boundary
        ? shaping.path.filter((tile) => tile.end <= boundary.at + EPSILON).length
        : remaining.length;
      const nearby = quicks.filter(({ at }) => !boundary || at < boundary.at - EPSILON);
      const pendingQuick = new Map(nearby.filter((entry) => !entry.legacy).map((entry) => [entry.edit.id, entry]));
      const activeRoute = remaining.slice(0, routeCount);
      if (activeRoute.length) {
        const movement = scheduleMove(map, projected, { ...move, attacks: nearby.map(offsetAt) }, time, (message, id) => {
          const failed = pendingQuick.get(id);
          if (failed) reject(failed.edit, message, true, failed.at);
          else issue(message, id);
        }, { ...options, route: activeRoute, preview: part > 0 });
        if (movement?.path.some((step) => step.reachable)) {
          segments.push(movement);
          time = movement.end;
          attacksRemaining -= movement.attacks.length;
        } else if (movement) {
          skippedPath.push(...movement.path);
        }
      }
      for (const entry of nearby) {
        if (entry.legacy) legacy.splice(legacy.indexOf(entry), 1);
        else {
          remove(entry.edit);
          if (!activeRoute.length) reject(entry.edit, '这个时间点没有可用的移动路段。', true, entry.at);
        }
      }
      if (!boundary) break;

      if (boundary.at > TURN_SECONDS) {
        skippedPath.push(...shaping.path.slice(routeCount).map((tile) => ({ ...tile, reachable: false })));
        place(boundary.edit, boundary.at);
        break;
      }
      remaining = remaining.slice(routeCount);
      stepBase += routeCount;
      part += 1;
      const next = remaining[0];
      const former = point(projected);
      place(boundary.edit, boundary.at, next);
      if (projected.aimed || time >= TURN_SECONDS - EPSILON) {
        skippedPath.push(...shaping.path.slice(routeCount).map((tile) => ({ ...tile, reachable: false })));
        break;
      }
      if (former.x !== projected.x || former.y !== projected.y) {
        const landing = remaining.findIndex((tile) => tile.x === projected.x && tile.y === projected.y);
        if (landing !== -1) {
          remaining = remaining.slice(landing + 1);
          stepBase += landing + 1;
        } else if (next) {
          const reconnect = findPath(map, projected, next);
          remaining = reconnect.length ? [...reconnect, ...remaining.slice(1)] : [];
        }
      }
      // An absolute edit that fell within the duration of the prior action is invalid.
      flushAbsolute(time);
    }
    flushRoute(routeId);
  }

  for (const action of actions) {
    if (Number.isFinite(action.at)) {
      const requestedStart = Math.max(0, action.at);
      if (requestedStart > TURN_SECONDS + EPSILON) {
        reject(action, '这项操作超出 5 秒回合预算。', true, requestedStart);
        flushRoute(action.id);
        continue;
      }
      flushAbsolute(requestedStart);
      if (action.independent && requestedStart < time - EPSILON) {
        reject(action, '这个时间点已被前一项行动占用。', true, requestedStart);
        flushRoute(action.id);
        continue;
      }
      time = Math.max(time, requestedStart);
    }
    if (action.type === 'move') {
      if (pending.length) addMove(action);
      else if (projected.aimed && segments.some((segment) => segment.type === 'attack' && segment.style === 'aimed' && segment.edited)) addMove(action);
      else {
        const pace = projected.pace ?? action.pace;
        const movement = scheduleMove(map, projected, { ...action, pace }, time, (message, id) => reject(action, message, false, time, 0, id));
        if (movement) {
          segments.push(movement);
          time = movement.end;
        }
      }
    } else {
      flushAbsolute(time);
      apply(action);
    }
  }
  flushAbsolute(Infinity);
  for (const edit of pending) reject(edit, '对应的路径节点无法到达。', true, edit.at);
  for (const action of actions.filter(order => order.type === 'move' && order.independent)) {
    const overflow = segments.flatMap(segment => segment.path ?? [])
      .findLast(step => step.actionId === action.id && !step.reachable && step.end > TURN_SECONDS + EPSILON);
    if (overflow) {
      reject(action, '这项移动超出 5 秒回合预算。', false, action.at, overflow.end - action.at);
    }
  }

  return {
    valid: issues.length === 0, errors: issues.map(({ message }) => message), issues, segments,
    entries: actionEntries(actions, authoredEdits, segments, issues),
    path: [...segments.flatMap((segment) => segment.path ?? []), ...skippedPath],
    duration: time, end: projected,
  };
}
