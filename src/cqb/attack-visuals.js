import { attackSpread, isFirearm, throwLanding, traceGun, THROW_RADIUS } from './attack-geometry.js';
import { clamp, direction, EPSILON, point, weaponRule } from './rules.js';

const SHOT_PREVIEW_RAYS = 17;
const THROW_PREVIEW_POINTS = 19;
const EFFECT_DURATION = { attack: .38, burst: .78, hit: .42, down: .42 };
const MUZZLE_HEIGHT = { stand: .72, crouch: .48, prone: .25 };

function between(from, to, fraction) {
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

function throwPoint(from, to, fraction) {
  return { ...between(from, to, fraction), height: .45 - fraction * .35 + Math.sin(Math.PI * fraction) * 1.45 };
}

export function makeAttackPreview(map, from, attack) {
  if (!from || !attack) return null;
  const gear = weaponRule(attack.weapon);
  if (isFirearm(attack.weapon)) {
    const angle = attack.direction ?? (attack.target && direction(from, attack.target));
    if (!Number.isFinite(angle)) return null;
    const spread = attackSpread(attack.style, from.stance, attack.movingAtImpact ?? attack.moving);
    const halfAngle = Math.asin(clamp(spread / gear.range, 0, 1));
    const rays = Array.from({ length: SHOT_PREVIEW_RAYS }, (_, index) => {
      const offset = halfAngle * (2 * index / (SHOT_PREVIEW_RAYS - 1) - 1);
      return traceGun(map, from, angle + offset, gear.range).to;
    });
    return { type: 'firearm', from: point(from), to: rays[(rays.length - 1) / 2], rays, direction: angle };
  }
  if (attack.weapon !== 'throwable' || !attack.target) return null;
  const to = throwLanding(map, from, attack.target, gear.range);
  const arc = Array.from({ length: THROW_PREVIEW_POINTS }, (_, index) => throwPoint(from, to, index / (THROW_PREVIEW_POINTS - 1)));
  return { type: 'throw', from: point(from), to, radius: THROW_RADIUS, arc };
}

const tileAtPosition = position => `${Math.round(position.x)},${Math.round(position.y)}`;

// Split the segment at tile boundaries. Each returned interval lies entirely in visible cells.
function visibleIntervals(from, to, tiles) {
  const boundaries = [0, 1];
  for (const axis of ['x', 'y']) {
    const start = from[axis];
    const end = to[axis];
    const delta = end - start;
    if (Math.abs(delta) <= EPSILON) continue;
    for (let boundary = Math.floor(Math.min(start, end) + .5) + .5; boundary < Math.max(start, end); boundary += 1) {
      boundaries.push((boundary - start) / delta);
    }
  }
  boundaries.sort((a, b) => a - b);
  const result = [];
  for (let index = 1; index < boundaries.length; index++) {
    const start = boundaries[index - 1];
    const end = boundaries[index];
    if (end - start <= EPSILON || !tiles.has(tileAtPosition(between(from, to, (start + end) / 2)))) continue;
    const previous = result.at(-1);
    if (previous && start <= previous.end + EPSILON) previous.end = end;
    else result.push({ start, end });
  }
  return result;
}

function gunEffects(event, age, unitSeen, tiles) {
  if (!unitSeen(event.sourceId)) return [];
  const targetSeen = unitSeen(event.targetId);
  const hiddenHit = event.targetId && !targetSeen;
  const endpoint = hiddenHit ? event.terrainTo : event.to;
  if (!endpoint) return [];
  const blocked = hiddenHit ? event.terrainBlocked : event.blocked;
  const impact = (targetSeen || blocked) && tiles.has(tileAtPosition(endpoint));
  const muzzleHeight = (MUZZLE_HEIGHT[event.stance] ?? .59) + (event.elevation ?? 0);
  const endHeight = hiddenHit ? muzzleHeight : event.toHeight ?? muzzleHeight;
  return visibleIntervals(event.from, endpoint, tiles).map(({ start, end }) => ({
    type: 'attack', weapon: event.weapon, age,
    from: between(event.from, endpoint, start), to: between(event.from, endpoint, end),
    fromHeight: muzzleHeight + start * (endHeight - muzzleHeight), toHeight: muzzleHeight + end * (endHeight - muzzleHeight),
    muzzle: start === 0 && tiles.has(tileAtPosition(event.from)), impact: end === 1 && Boolean(impact),
    blocked: end === 1 && Boolean(impact && blocked),
  }));
}

export function visibleProjectiles(projectiles, view, time) {
  if (!view || !projectiles?.length) return [];
  const tiles = new Set(view.tiles);
  return projectiles.flatMap(projectile => {
    const age = time - projectile.time;
    if (!projectile.from || !projectile.to || !(projectile.flight > 0) || !(age >= 0 && age + EPSILON < projectile.fuse)) return [];
    const landed = age >= projectile.flight;
    const { height, ...position } = throwPoint(projectile.from, projectile.to, Math.min(1, age / projectile.flight));
    const cell = tileAtPosition(position);
    if (!tiles.has(cell)) return [];
    if (!landed && projectile.sourceId && !view.visibleIds.includes(projectile.sourceId)
      && cell === tileAtPosition(projectile.from)) return [];
    return [{ type: 'projectile', to: position, height, age, landed }];
  });
}

function visibilityAtEvent(frames, viewerId, time) {
  const before = frames.findLast(frame => frame.time <= time + EPSILON)?.views?.[viewerId];
  if (!before) return null;
  const after = frames.find(frame => frame.time >= time - EPSILON)?.views?.[viewerId] ?? before;
  // An event between samples must not reveal something that either sample placed in fog.
  const afterTiles = new Set(after.tiles);
  return {
    tiles: new Set(before.tiles.filter(tile => afterTiles.has(tile))),
    unitSeen: id => id === viewerId || (before.visibleIds.includes(id) && after.visibleIds.includes(id)),
  };
}

export function replayEffects(replay, viewerId, frame, time) {
  const currentView = frame?.views?.[viewerId];
  if (!currentView) return [];
  const seenAt = new Map();
  const projectiles = [...(replay.projectiles ?? [])];
  const effects = [];
  for (const event of replay.events) {
    const age = time - event.time;
    if (age < 0) continue;
    if (event.type === 'throw') {
      projectiles.push(event);
      continue;
    }
    if (!event.to || !(age <= EFFECT_DURATION[event.type])) continue;
    if (!seenAt.has(event.time)) seenAt.set(event.time, visibilityAtEvent(replay.frames, viewerId, event.time));
    const visibility = seenAt.get(event.time);
    if (!visibility) continue;
    const { tiles, unitSeen } = visibility;
    if (event.type === 'attack' && isFirearm(event.weapon) && event.from) {
      effects.push(...gunEffects(event, age, unitSeen, tiles));
    } else if (event.type === 'burst' && tiles.has(tileAtPosition(event.to))) {
      effects.push({ type: 'burst', to: event.to, age, radius: event.radius ?? THROW_RADIUS });
    } else if ((event.type === 'hit' || event.type === 'down') && unitSeen(event.targetId)) {
      effects.push({ type: event.type, to: event.to, age });
    }
  }
  return [...effects, ...visibleProjectiles(projectiles, currentView, time)];
}
