import { MAPS, cellKey, tileAt } from './maps.js';
import { attackSpread, isFirearm, offsetPoint, rangedPoint, throwPlacement, traceGun, THROW_RADIUS, THROW_TIMER } from './attack-geometry.js';
import { compilePlan, coverOptions, findPath, positionOnMove } from './plan.js';
import {
  EPSILON, LOADOUTS, TURN_SECONDS, attackRule, clamp, direction, distance, freshAmmo, loadoutRule,
  paceRule, point, specialRule, stanceRule, weaponRule,
} from './rules.js';
import { canSee, clearLine, createObservations, observeUnits, visibleTiles, visibilityFor } from './vision.js';

export { MAPS, cellKey, tileAt } from './maps.js';
export { compilePlan, coverOptions, findPath, specialTargets } from './plan.js';
export { ATTACKS, LOADOUTS, MAX_FUSE, PACES, SPECIAL_MOVES, STANCES, TURN_SECONDS, WEAPONS } from './rules.js';
export { visibilityFor } from './vision.js';

const UNIT_COUNT = 6;
const FRAME_STEP = 0.1;
const BOT_NAMES = ['澄空', '蓝隼', '鹤羽', '白桦', '橘波', '夜航'];

function randomGenerator(seed) {
  let value = 2166136261;
  for (const symbol of String(seed)) {
    value ^= symbol.codePointAt(0);
    value = Math.imul(value, 16777619);
  }
  return () => {
    value = Math.imul(1664525, value) + 1013904223 | 0;
    return (value >>> 0) / 4294967296;
  };
}

function deploymentTiles(map, mode, team) {
  const [left, top, right, bottom] = map.deployment[mode][team];
  return map.tiles.filter(({ x, y, type }) => type === 'floor' && x >= left && x <= right && y >= top && y <= bottom);
}

function deploy(map, mode, team, occupied, random) {
  const open = ({ x, y }) => !occupied.has(cellKey(x, y));
  const area = deploymentTiles(map, mode, team).filter(open);
  const choices = area.length ? area : map.tiles.filter((tile) => tile.type === 'floor' && open(tile));
  const chosen = choices[Math.floor(random() * choices.length)];
  occupied.add(cellKey(chosen.x, chosen.y));
  return point(chosen);
}

export function createMatch({ mode = 'team', roundLimit = 10, map: customMap, mapId, loadoutId, loadoutIds, seed = Date.now(), humanCount = 1 } = {}) {
  const map = customMap ?? MAPS.find(({ id }) => id === mapId) ?? MAPS[0];
  const matchMode = mode === 'ffa' ? 'ffa' : 'team';
  const matchLimit = Number(roundLimit) === 30 ? 30 : 10;
  const playerCount = clamp(Math.trunc(Number(humanCount)) || 1, 1, 4);
  const random = randomGenerator(`${seed}:${map.id}:${matchMode}`);
  const occupied = new Set();
  const units = Array.from({ length: UNIT_COUNT }, (_, index) => {
    const team = matchMode === 'team' ? index % 2 : index;
    const human = index < playerCount;
    const selectedLoadout = LOADOUTS.find(({ id }) => id === loadoutIds?.[index]);
    const loadout = human ? selectedLoadout ?? loadoutRule(loadoutId) : LOADOUTS[Math.floor(random() * LOADOUTS.length)];
    const start = deploy(map, matchMode, team, occupied, random);
    return {
      id: `unit-${index + 1}`, name: human ? `玩家 ${index + 1}` : BOT_NAMES[index], human, team, ...start,
      hp: loadout.maxHp, maxHp: loadout.maxHp, armor: loadout.maxArmor, maxArmor: loadout.maxArmor,
      loadoutId: loadout.id, stance: 'stand',
      weapon: 'primary', ammo: freshAmmo(), cover: null, downs: 0, deaths: 0, throwCooldown: 0,
      facing: direction(start, { x: (map.width - 1) / 2, y: (map.height - 1) / 2 }),
    };
  });
  return {
    seed, map, mode: matchMode, round: 1, roundLimit: matchLimit, units, outcome: null,
    scores: Object.fromEntries(units.map(({ team }) => [team, 0])), observations: createObservations(units), projectiles: [],
  };
}

function patrolTarget(match, unit) {
  const { map } = match;
  const lanes = map.id === 'depot'
    ? [{ x: 4, y: 5 }, { x: 8, y: 8 }, { x: 13, y: 5 }, { x: 13, y: 8 }, { x: 2, y: 8 }, { x: 15, y: 5 }]
    : map.id === 'courtyard'
      ? [{ x: 5, y: 5 }, { x: 8, y: 6 }, { x: 13, y: 5 }, { x: 14, y: 8 }, { x: 8, y: 9 }, { x: 3, y: 8 }]
      : map.tiles.filter((tile) => tile.type === 'floor' && tile.x >= map.width / 4 && tile.x <= map.width * 3 / 4);
  const seat = Number(unit.id.split('-').at(-1));
  return lanes[(seat * 3 + match.round - 1) % lanes.length] ?? unit;
}

function canAttack(map, source, target, weaponId) {
  const weapon = weaponRule(weaponId);
  return distance(source, target) <= weapon.range && clearLine(
    map, source, target, stanceRule(source.stance).eye, stanceRule(target.stance).eye,
  );
}

export function botPlan(match, unitId, random = randomGenerator(`${match.seed}:${match.round}:${unitId}`)) {
  const unit = match.units.find(({ id }) => id === unitId);
  if (!unit || unit.hp <= 0) return { actions: [] };
  const candidates = match.units.filter((target) => target.hp > 0 && target.team !== unit.team && canSee(match.map, unit, target));
  candidates.sort((a, b) => distance(unit, a) - distance(unit, b));
  const target = candidates[0];
  const actions = [];
  const equipped = weaponRule(unit.weapon);
  if (equipped.reload && unit.ammo[unit.weapon] === 0) actions.push({ type: 'reload' });

  if (target && equipped.reload && canAttack(match.map, unit, target, unit.weapon)) {
    const available = unit.ammo[unit.weapon] || equipped.magazine;
    const attacks = Math.min(available, actions.length ? 2 : 3);
    for (let index = 0; index < attacks; index += 1) {
      actions.push({ type: 'attack', style: 'aimed', target: { x: target.x, y: target.y } });
    }
    return { actions };
  }

  const memory = Object.values(match.observations[unit.id] ?? {})
    .filter(({ expiresRound }) => expiresRound >= match.round)
    .sort((a, b) => b.round - a.round || distance(unit, a) - distance(unit, b))[0];
  const destination = target ?? memory ?? patrolTarget(match, unit);
  const route = findPath(match.map, unit, { x: Math.round(destination.x), y: Math.round(destination.y) });
  if (!route.length) {
    const fallback = match.map.tiles.filter((tile) => tile.type === 'floor' && distance(unit, tile) >= 3 && distance(unit, tile) <= 5);
    const chosen = fallback[Math.floor(random() * fallback.length)];
    if (chosen) route.push(...findPath(match.map, unit, chosen));
  }
  if (!route.length) return { actions };
  const stepCount = Math.min(route.length, target ? 5 : 8) - 1;
  const endpoint = route[target && stepCount === route.length - 1 ? Math.max(0, stepCount - 1) : stepCount];
  actions.push({ type: 'move', x: endpoint.x, y: endpoint.y, pace: unit.stance === 'stand' ? 'sprint' : 'run' });
  if (target) {
    const preview = compilePlan(match, unit.id, { actions });
    if (preview.end.moved && preview.duration <= TURN_SECONDS - 0.92 && canAttack(match.map, preview.end, target, unit.weapon)) {
      actions.push({ type: 'attack', style: 'standard', target: point(target) });
    }
  }
  return { actions };
}

function schedule(match, drafts, random) {
  const moves = new Map();
  const orders = [];
  const arrivals = [];
  for (const unit of match.units) {
    const draft = drafts[unit.id] ?? (unit.human ? { actions: [] } : botPlan(match, unit.id, random));
    const plan = compilePlan(match, unit.id, draft);
    const segments = plan.valid ? plan.segments : [];
    moves.set(unit.id, segments.filter(({ type }) => type === 'move'));
    for (const segment of segments) {
      if (segment.type === 'move') {
        arrivals.push(...segment.path.filter(({ reachable }) => reachable).map(({ end }) => end));
        for (const attack of segment.attacks) orders.push({ time: attack.impact, unitId: unit.id, action: attack });
      } else if (segment.type !== 'wait') {
        orders.push({ time: segment.impact ?? segment.end, unitId: unit.id, action: segment });
      }
    }
  }
  orders.sort((a, b) => a.time - b.time);
  arrivals.sort((a, b) => a - b);
  return { moves, orders, arrivals };
}

function runtimeUnit(unit) {
  return { ...unit, ammo: { ...unit.ammo }, moving: false, pace: null, specialMove: null, elevation: 0 };
}

function movementState(moves, units) {
  return new Map(units.map((unit) => [unit.id, { cell: point(unit), index: 0, step: 0, blocked: false, moves: moves.get(unit.id) }]));
}

function recordSound(events, unit, sound, radius, time, position = unit) {
  const location = point(position);
  events.push({ type: 'sound', sound, radius, time, sourceId: unit.id ?? unit.sourceId, team: unit.team, from: location, to: location });
}

export function audibleSound(map, viewer, event) {
  if (!viewer || viewer.hp <= 0 || event.type !== 'sound' || event.sourceId === viewer.id || event.team === viewer.team) return null;
  const source = event.to;
  const direct = clearLine(map, viewer, source, stanceRule(viewer.stance).eye, 0.8);
  const radius = event.radius * (direct ? 1 : 0.55);
  const separation = distance(viewer, source);
  if (separation > radius) return null;
  const precision = direct && separation < 2 ? 2 : 3;
  const approximate = (value, size) => clamp(Math.floor(value / precision) * precision + (precision - 1) / 2, 0, size - 1);
  const location = { x: approximate(source.x, map.width), y: approximate(source.y, map.height) };
  return {
    id: `${event.time}:${event.sound}:${location.x},${location.y}`,
    type: 'soundCue', time: event.time, sound: event.sound, ...location, to: location, radius: precision / 2,
  };
}

function moveUnits(units, motion, time, events) {
  const occupied = new Map(units.filter(({ hp }) => hp > 0).map((unit) => {
    const { x, y } = motion.get(unit.id).cell;
    return [cellKey(x, y), unit.id];
  }));
  for (const unit of units) {
    unit.moving = false;
    unit.pace = null;
    unit.specialMove = null;
    unit.elevation = 0;
    if (unit.hp <= 0) continue;
    const state = motion.get(unit.id);
    for (; state.index < state.moves.length; state.index += 1) {
      const movement = state.moves[state.index];
      if (time + EPSILON < movement.start) break;
      if (state.step === 0 && distance(state.cell, movement.from) > EPSILON) state.blocked = true;
      if (!state.blocked) {
        const path = movement.path;
        for (; state.step < path.length; state.step += 1) {
          const step = path[state.step];
          if (!step.reachable || time + EPSILON < step.end) break;
          if (occupied.has(cellKey(step.x, step.y))) {
            state.blocked = true;
            Object.assign(unit, state.cell);
            break;
          }
          occupied.delete(cellKey(state.cell.x, state.cell.y));
          occupied.set(cellKey(step.x, step.y), unit.id);
          unit.facing = direction(state.cell, step);
          state.cell = point(step);
          const special = specialRule(movement.special);
          if (special) unit.stance = movement.endStance;
          const noise = special?.noise ?? paceRule(movement.pace).noise * (unit.stance === 'stand' ? 1 : 0.72);
          recordSound(events, unit, movement.special ?? 'step', noise, step.end, step);
        }
        if (!state.blocked) {
          const step = path[state.step];
          if (step?.reachable && !occupied.has(cellKey(step.x, step.y))) {
            Object.assign(unit, positionOnMove(movement, time));
            unit.facing = direction(state.cell, step);
            unit.moving = time > movement.start;
            unit.pace = movement.pace;
            if (unit.moving && movement.special) {
              unit.specialMove = movement.special;
              if (movement.special !== 'slide') {
                const progress = (time - movement.start) / (movement.end - movement.start);
                unit.elevation = Math.sin(progress * Math.PI) * (movement.special === 'vault' ? 1.16 : 0.75);
              }
            }
          } else {
            Object.assign(unit, state.cell);
          }
          if (unit.moving || state.step > 0) unit.cover = null;
        }
      }
      if (time + EPSILON < movement.end) break;
      state.step = 0;
      state.blocked = false;
    }
  }
}

function coveredFrom(unit, source) {
  if (!unit.cover) return 1;
  const coverX = unit.cover.x - unit.x;
  const coverY = unit.cover.y - unit.y;
  const sourceX = source.x - unit.x;
  const sourceY = source.y - unit.y;
  const alignment = coverX * sourceX + coverY * sourceY;
  if (alignment <= distance(unit, source) * 0.25) return 1;
  return unit.cover.type === 'full' ? 0.44 : 0.64;
}

function scatterOffset(spread, random) {
  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(random()) * spread;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function executeAttack(match, units, unit, attack, time, events, damage, projectiles, random) {
  const gear = weaponRule(attack.weapon);
  if (gear.magazine && !unit.ammo[attack.weapon]) return;
  if (attack.weapon !== unit.weapon && !attack.quickSidearm && !attack.quickThrow) return;
  if (gear.magazine) unit.ammo[attack.weapon] -= 1;
  const from = point(unit);
  const angle = attack.direction ?? direction(from, attack.target);
  if (!unit.moving) unit.facing = angle;
  const style = attackRule(attack.style);
  const offset = scatterOffset(attackSpread(attack.style, unit.stance, attack.moving), random);
  const event = {
    time, sourceId: unit.id, team: unit.team, from, weapon: attack.weapon, style: attack.style,
    quickSidearm: attack.quickSidearm, moving: attack.moving === true,
  };

  if (attack.weapon === 'throwable') {
    unit.throwCooldown = 3;
    const { to, flight } = throwPlacement(match.map, from, attack.target, gear.range, offset);
    const jitter = attack.quickThrow ? random() : 0;
    const fuse = Math.max(flight, THROW_TIMER - attack.fuse - jitter);
    const projectileId = `${match.round}:${unit.id}:${time}`;
    const thrown = { ...event, to, type: 'throw', projectileId, fuse, flight, cook: attack.fuse, jitter };
    projectiles.push({ ...thrown, damage: gear.damage * style.power, burstAt: time + fuse });
    events.push(thrown);
    recordSound(events, unit, 'throw', 3.2, time, from);
    return;
  }

  let target;
  if (isFirearm(attack.weapon)) {
    const scattered = Math.atan2(Math.sin(angle) * gear.range + offset.y, Math.cos(angle) * gear.range + offset.x);
    const trace = traceGun(match.map, unit, scattered, gear.range, units);
    target = units.find(candidate => candidate.id === trace.targetId);
    events.push({ ...event, ...trace, type: 'attack', stance: unit.stance, elevation: unit.elevation });
  } else {
    const to = offsetPoint(match.map, rangedPoint(from, attack.target, gear.range), offset);
    const candidates = units.filter(candidate => candidate.team !== unit.team && candidate.hp > 0
      && canAttack(match.map, unit, candidate, attack.weapon));
    candidates.sort((a, b) => distance(a, to) - distance(b, to));
    target = candidates.find(candidate => distance(candidate, to) <= .85);
    events.push({ ...event, to, type: 'attack', targetId: target?.id });
  }
  recordSound(events, unit, 'attack', attack.weapon === 'melee' ? 2 : 7.2, time, from);
  if (target) {
    damage.push({ ...event, targetId: target.id, to: point(target), damage: gear.damage * style.power * coveredFrom(target, from) });
  }
}

function burstProjectile(match, units, projectile, time, events, damage) {
  const { to, sourceId, team, weapon, style, projectileId } = projectile;
  const event = { time, sourceId, team, weapon, style, from: to, to, projectileId, radius: THROW_RADIUS };
  events.push({ ...event, type: 'burst' });
  recordSound(events, projectile, 'burst', 9.0, time, to);
  for (const target of units) {
    const range = distance(target, to);
    if (target.hp <= 0 || target.team === team || range > THROW_RADIUS) continue;
    if (!clearLine(match.map, to, target, 0.67, stanceRule(target.stance).eye)) continue;
    damage.push({ ...event, targetId: target.id, to: point(target), damage: projectile.damage * (1 - range / THROW_RADIUS * 0.62) });
  }
}

function applyDamage(units, initiative, scores, damage, events) {
  const targets = new Map();
  for (const effect of damage) {
    const hits = targets.get(effect.targetId) ?? [];
    hits.push({ ...effect, damage: Math.max(1, Math.round(effect.damage)) });
    targets.set(effect.targetId, hits);
  }
  for (const [targetId, hits] of targets) {
    const target = units.find(({ id }) => id === targetId);
    if (target.hp <= 0) continue;
    let armor = target.armor ?? 0;
    let hpLoss = 0;
    for (const hit of hits) {
      hit.absorbed = Math.min(armor, Math.floor(hit.damage * 0.52));
      armor -= hit.absorbed;
      hpLoss += hit.damage - hit.absorbed;
    }
    const hp = Math.max(0, target.hp - hpLoss);
    target.armor = armor;
    target.hp = hp;
    for (const hit of hits) events.push({ ...hit, type: 'hit', hp, armor });
    if (hp > 0) continue;

    const priority = (id) => initiative.findIndex((unit) => unit.id === id);
    const credit = hits.reduce((best, hit) => (
      hit.damage > best.damage || (hit.damage === best.damage && priority(hit.sourceId) < priority(best.sourceId)) ? hit : best
    ));
    const source = units.find(({ id }) => id === credit.sourceId);
    source.downs += 1;
    target.deaths += 1;
    target.moving = false;
    target.pace = null;
    scores[credit.team] += 1;
    events.push({ ...credit, type: 'down', hp, armor });
  }
}

function applyOrder(match, units, order, events, damage, projectiles, random) {
  const unit = units.find(({ id }) => id === order.unitId);
  if (unit.hp <= 0) return;
  const { action, time } = order;
  if (action.type === 'attack') {
    executeAttack(match, units, unit, action, time, events, damage, projectiles, random);
  } else if (action.type === 'stance') {
    unit.stance = action.stance;
    if (unit.stance === 'prone' || (unit.cover?.type === 'half' && unit.stance !== 'crouch')) unit.cover = null;
  } else if (action.type === 'cover') {
    unit.cover = action.enabled
      ? coverOptions(match.map, unit, unit.stance).find(({ x, y }) => x === action.cover.x && y === action.cover.y) ?? null
      : null;
  } else if (action.type === 'switch') {
    unit.weapon = action.weapon;
  } else if (action.type === 'reload') {
    unit.ammo[action.weapon] = weaponRule(action.weapon).magazine;
  }
}

function snapshot(units, time, match, observations, events) {
  const views = observeUnits(match, units, observations);
  for (const unit of units) {
    if (unit.human) views[unit.id].tiles = visibleTiles(match.map, unit);
  }
  return { time, units: units.map(runtimeUnitSnapshot), views, events };
}

function runtimeUnitSnapshot(unit) {
  return { ...unit, ammo: { ...unit.ammo } };
}

function currentOutcome(match, scores) {
  if (match.round < match.roundLimit) return null;
  const standings = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const tie = standings[0][1] === standings[1][1];
  const winnerTeam = tie ? null : Number(standings[0][0]);
  const winnerId = match.mode === 'ffa' && !tie ? match.units.find(({ team }) => team === winnerTeam).id : null;
  return { winnerTeam, winnerId, tie, reason: 'round-limit', scores };
}

function startNextRound(match, units, random) {
  const occupied = new Set(units.filter(({ hp }) => hp > 0).map(({ x, y }) => cellKey(x, y)));
  return units.map(({ moving, pace, specialMove, elevation, ...unit }) => {
    if (unit.hp > 0) {
      const throwCooldown = Math.max(0, unit.throwCooldown - 1);
      return { ...unit, throwCooldown, ammo: { ...unit.ammo, throwable: throwCooldown ? unit.ammo.throwable : 1 } };
    }
    const start = deploy(match.map, match.mode, unit.team, occupied, random);
    return {
      ...unit, ...start, hp: unit.maxHp, armor: unit.maxArmor ?? 0, stance: 'stand', cover: null,
      weapon: 'primary', ammo: freshAmmo(), throwCooldown: 0,
      facing: direction(start, { x: (match.map.width - 1) / 2, y: (match.map.height - 1) / 2 }),
    };
  });
}

export function resolveRound(match, drafts = {}) {
  if (match.outcome) return { next: match, frames: [], events: [], projectiles: [] };
  const random = randomGenerator(`${match.seed}:${match.map.id}:${match.round}`);
  const { moves, orders, arrivals } = schedule(match, drafts, random);
  const units = match.units.map(runtimeUnit);
  const first = (match.round - 1) % units.length;
  const initiative = [...units.slice(first), ...units.slice(0, first)];
  const motion = movementState(moves, units);
  const observations = createObservations(units, match.observations);
  const scores = { ...match.scores };
  const carriedProjectiles = match.projectiles.map((projectile) => ({ ...projectile }));
  const projectiles = [...carriedProjectiles];
  const frames = [];
  const events = [];
  let orderIndex = 0;
  let arrivalIndex = 0;

  for (let frameIndex = 0; frameIndex <= TURN_SECONDS / FRAME_STEP; frameIndex += 1) {
    const time = Number((frameIndex * FRAME_STEP).toFixed(2));
    const beforeFrame = events.length;
    for (;;) {
      const nextBurst = Math.min(...projectiles.map(({ burstAt }) => burstAt));
      const nextOrder = orders[orderIndex]?.time ?? Infinity;
      const nextArrival = arrivals[arrivalIndex] ?? Infinity;
      const at = Math.min(nextOrder, nextBurst, nextArrival);
      if (at > time + EPSILON) break;
      moveUnits(initiative, motion, at, events);
      while (arrivals[arrivalIndex] <= at + EPSILON) arrivalIndex += 1;
      const damage = [];
      while (orders[orderIndex]?.time <= at + EPSILON) {
        applyOrder(match, units, orders[orderIndex], events, damage, projectiles, random);
        orderIndex += 1;
      }
      for (let index = projectiles.length - 1; index >= 0; index -= 1) {
        if (projectiles[index].burstAt <= at + EPSILON) {
          burstProjectile(match, units, projectiles[index], at, events, damage);
          projectiles.splice(index, 1);
        }
      }
      applyDamage(units, initiative, scores, damage, events);
    }
    moveUnits(initiative, motion, time, events);
    frames.push(snapshot(units, time, match, observations, events.slice(beforeFrame)));
  }

  const outcome = currentOutcome(match, scores);
  const next = {
    ...match, round: outcome ? match.round : match.round + 1, scores, observations, outcome,
    units: outcome ? units : startNextRound(match, units, random),
    projectiles: outcome ? [] : projectiles.map(projectile => ({
      ...projectile, time: projectile.time - TURN_SECONDS, burstAt: projectile.burstAt - TURN_SECONDS,
    })),
  };
  return { next, frames, events, projectiles: carriedProjectiles };
}
