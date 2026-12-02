import { cellKey, tileAt } from './maps.js';
import {
  EPSILON, MAX_FUSE, MOVING_ATTACK_SPEED, QUICK_SIDEARM_TIME, TURN_SECONDS, WEAPON_SWITCH_TIME,
  attackRule, clamp, direction, loadoutRule, paceRule, point, stanceRule, weaponRule,
} from './rules.js';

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

function prepareAttack(map, unit, action, moving) {
  const style = moving ? 'quick' : (action.style ?? 'quick');
  const rule = attackRule(style);
  const weapon = action.weapon ?? (action.quickSidearm ? 'sidearm' : unit.weapon);
  const gear = weaponRule(weapon);
  const target = action.target;
  if (!rule || !gear) return { error: '请选择有效的攻击方式和装备。' };
  if (!target || !tileAt(map, target.x, target.y)) return { error: '请选择地图中的攻击目标格。' };

  const melee = style === 'light' || style === 'heavy';
  if (melee !== (weapon === 'melee')) return { error: '近战武器使用轻击或重击。' };
  if (style === 'aimed' && unit.moved) return { error: '瞄准攻击必须安排在移动前。' };
  if (style === 'standard' && !unit.moved) return { error: '标准攻击必须安排在移动后。' };

  const quickSidearm = style === 'quick' && weapon === 'sidearm' && unit.weapon === 'primary' && Boolean(action.quickSidearm);
  const quickThrow = style === 'quick' && weapon === 'throwable';
  if (weapon !== unit.weapon && !quickSidearm && !quickThrow) return { error: '请先在时间线上切换到该装备。' };
  if (gear.magazine && !unit.ammo[weapon]) return { error: `${gear.name}余量不足。` };

  const fuse = weapon === 'throwable' ? clamp(Number(action.fuse) || 0, 0, MAX_FUSE) : 0;
  const duration = rule.duration + fuse + (quickSidearm ? QUICK_SIDEARM_TIME : 0);
  return {
    type: 'attack', style, weapon, target: point(target), fuse, quickSidearm, quickThrow, duration,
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

function scheduleMove(map, unit, action, start, addIssue) {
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
  const route = findPath(map, from, destination);
  if (!route.length) {
    addIssue('请选择可以到达且与当前位置不同的地面格。');
    return null;
  }

  const speed = stanceRule(unit.stance).speed * pace.speed * loadoutRule(unit.loadoutId).speed;
  const window = Math.max(0, TURN_SECONDS - start);
  const attacks = [];
  const budget = loadoutRule(unit.loadoutId).moveAttacks;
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
    if (latest + EPSILON < earliest) {
      addIssue('这次快速攻击放不进本段路线的剩余时间。', planned.id);
      continue;
    }
    const offset = clamp(Number(planned.offset) || 0, earliest, latest);
    attacks.push({
      ...attack, id: planned.id, offset, start: start + offset, end: start + offset + attack.duration,
      impact: start + offset + attack.windup, moving: true, actionId: action.id,
    });
    spendAmmo(unit, attack);
  }

  let previousEnd = start;
  const path = route.map((tile, index) => {
    const arrival = timeForDistance(index + 1, speed, attacks);
    const end = start + arrival;
    const step = { ...tile, start: previousEnd, end, reachable: arrival <= window + EPSILON, actionId: action.id };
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
  }

  if (!reached.length) {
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
    id: action.id, type: 'move', start, end, arrival: final.end,
    pace: pace.id, speed, stance: unit.stance, weapon: unit.weapon, from, to: point(final),
    requested: destination, truncated: reached.length !== path.length, attacks, path,
  };
}

export function compilePlan(match, unitId, draft = {}) {
  const unit = match.units.find((candidate) => candidate.id === unitId);
  if (!unit) return { valid: false, errors: ['未找到规划单位。'], issues: [], segments: [], path: [], duration: 0, end: null };
  const projected = { ...unit, ammo: { ...unit.ammo }, moved: false, aimed: false };
  const segments = [];
  const issues = [];
  let time = 0;
  const actions = Array.isArray(draft?.actions) ? draft.actions : [];

  for (const [index, order] of actions.entries()) {
    const action = { ...order, id: order?.id ?? `action-${index}` };
    const addIssue = (message, actionId = action.id) => issues.push({ actionId, message });
    const append = (details, duration) => {
      if (time + duration > TURN_SECONDS + EPSILON) {
        addIssue('这项操作超出 5 秒回合预算。');
        return false;
      }
      const end = Math.min(TURN_SECONDS, time + duration);
      segments.push({ id: action.id, type: action.type, start: time, end, ...details });
      time = end;
      return true;
    };

    switch (action.type) {
      case 'move': {
        const movement = scheduleMove(match.map, projected, action, time, addIssue);
        if (movement) {
          segments.push(movement);
          time = movement.end;
        }
        break;
      }
      case 'stance': {
        const stance = stanceRule(action.stance);
        if (!stance) addIssue('请选择有效的姿态。');
        else if (stance.id !== projected.stance && append({ stance: stance.id }, stance.time)) {
          projected.stance = stance.id;
          if (stance.id === 'prone' || (projected.cover?.type === 'half' && stance.id !== 'crouch')) projected.cover = null;
        }
        break;
      }
      case 'cover': {
        const enabled = action.enabled !== false;
        if (!enabled && projected.cover && append({ cover: null, enabled }, 0.20)) projected.cover = null;
        if (!enabled) break;
        const choices = coverOptions(match.map, projected, projected.stance);
        const cover = action.target
          ? choices.find(({ x, y }) => x === action.target.x && y === action.target.y)
          : choices.find(({ type }) => type === 'full') ?? choices[0];
        if (!cover) addIssue('全掩体可站立或蹲姿使用，半掩体需在相邻格保持蹲姿。');
        else if (append({ cover, enabled }, 0.24)) projected.cover = cover;
        break;
      }
      case 'switch': {
        if (!weaponRule(action.weapon)) addIssue('请选择有效的装备。');
        else if (action.weapon !== projected.weapon && append({ weapon: action.weapon }, WEAPON_SWITCH_TIME)) projected.weapon = action.weapon;
        break;
      }
      case 'reload': {
        const weapon = weaponRule(projected.weapon);
        if (!weapon.reload) addIssue('当前装备无法补充弹量。');
        else if (append({ weapon: weapon.id }, weapon.reload)) projected.ammo[weapon.id] = weapon.magazine;
        break;
      }
      case 'attack': {
        const attack = prepareAttack(match.map, projected, action, false);
        if (attack.error) addIssue(attack.error);
        else if (append({ ...attack, impact: time + attack.windup }, attack.duration)) {
          spendAmmo(projected, attack);
          projected.facing = direction(projected, attack.target);
          if (attack.style === 'aimed') projected.aimed = true;
        }
        break;
      }
      case 'wait':
        append({}, clamp(Number(action.duration) || 0.5, 0.1, TURN_SECONDS));
        break;
      default:
        addIssue('此操作类型不可用。');
    }
  }
  return {
    valid: issues.length === 0, errors: issues.map(({ message }) => message), issues, segments,
    path: segments.flatMap((segment) => segment.path ?? []), duration: time, end: projected,
  };
}
