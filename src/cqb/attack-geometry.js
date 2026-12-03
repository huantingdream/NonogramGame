import { tileAt } from './maps.js';
import { attackRule, clamp, direction, distance, EPSILON, point, stanceRule } from './rules.js';
import { clearLine, firstObstruction } from './vision.js';

export const THROW_TIMER = 2.8;
export const THROW_RADIUS = 1.68;

const GUN_TARGET_RADIUS = .70;

export const isFirearm = weapon => weapon === 'primary' || weapon === 'sidearm';

export function attackSpread(style, stance, moving) {
  const posture = stance === 'stand' ? 1 : stance === 'crouch' ? .84 : .66;
  return attackRule(style).spread * posture * (moving ? 1.18 : 1);
}

export function offsetPoint(map, aimed, offset) {
  return {
    x: clamp(aimed.x + offset.x, 0, map.width - 1),
    y: clamp(aimed.y + offset.y, 0, map.height - 1),
  };
}

export function rangedPoint(from, target, range) {
  const angle = direction(from, target);
  const length = Math.min(range, distance(from, target));
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

export function traceGun(map, from, angle, range, units = []) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const at = length => ({ x: from.x + dx * length, y: from.y + dy * length });
  const eye = stanceRule(from.stance)?.eye ?? stanceRule('stand').eye;
  const obstruction = firstObstruction(map, from, at(range), eye, eye);
  const terrainRange = obstruction ? range * clamp(obstruction.time, 0, 1) : range;
  const terrainTo = at(terrainRange);
  const terrainBlocked = Boolean(obstruction?.tile);
  let nearest = terrainRange;
  let targetId;

  for (const candidate of units) {
    if (candidate.id === from.id || candidate.team === from.team || candidate.hp <= 0) continue;
    const x = candidate.x - from.x;
    const y = candidate.y - from.y;
    const along = x * dx + y * dy;
    const across = x * dy - y * dx;
    if (along <= 0 || Math.abs(across) > GUN_TARGET_RADIUS || Math.hypot(x, y) > range) continue;
    const hit = Math.max(0, along - Math.sqrt(GUN_TARGET_RADIUS ** 2 - across ** 2));
    if (hit >= nearest - EPSILON) continue;
    // A unit's footprint can overlap a neighboring barrier, but the barrier still protects the unit.
    if (!clearLine(map, from, candidate, eye, stanceRule(candidate.stance)?.eye ?? eye)) continue;
    nearest = hit;
    targetId = candidate.id;
  }

  return {
    to: targetId ? at(nearest) : terrainTo,
    blocked: !targetId && terrainBlocked,
    targetId,
    terrainTo,
    terrainBlocked,
  };
}

export function throwPlacement(map, from, target, range, offset = { x: 0, y: 0 }) {
  const aimed = offsetPoint(map, rangedPoint(from, target, range), offset);
  const flight = .32 + distance(from, aimed) * .05;
  if (tileAt(map, Math.round(aimed.x), Math.round(aimed.y))?.type === 'floor') {
    return { to: aimed, flight };
  }

  let landing;
  let nearest = Infinity;
  for (const tile of map.tiles) {
    if (tile.type !== 'floor') continue;
    const separation = distance(tile, aimed);
    if (separation <= 1.6 && separation < nearest) {
      nearest = separation;
      landing = tile;
    }
  }
  return { to: landing ? point(landing) : aimed, flight };
}

export function throwLanding(map, from, target, range, offset) {
  return throwPlacement(map, from, target, range, offset).to;
}
