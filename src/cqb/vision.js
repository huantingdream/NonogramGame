import { cellKey, tileAt } from './maps.js';
import { EPSILON, distance, loadoutRule, stanceRule } from './rules.js';

export function firstObstruction(map, from, to, startHeight, endHeight, ignoreDestination = false) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  let x = Math.round(from.x);
  let y = Math.round(from.y);
  const targetX = Math.round(to.x);
  const targetY = Math.round(to.y);
  const stepTimeX = dx ? Math.abs(1 / dx) : Infinity;
  const stepTimeY = dy ? Math.abs(1 / dy) : Infinity;
  let timeX = dx ? Math.abs((x + stepX * 0.5 - from.x) / dx) : Infinity;
  let timeY = dy ? Math.abs((y + stepY * 0.5 - from.y) / dy) : Infinity;

  function obstruction(cx, cy, time) {
    if (ignoreDestination && cx === targetX && cy === targetY) return null;
    const tile = tileAt(map, cx, cy);
    const height = startHeight + (endHeight - startHeight) * time;
    return !tile || tile.type === 'wall' || tile.type === 'full' || (tile.type === 'half' && height < 1.05)
      ? { time, tile }
      : null;
  }

  while (x !== targetX || y !== targetY) {
    const nextX = x === targetX ? Infinity : timeX;
    const nextY = y === targetY ? Infinity : timeY;
    let hit;
    if (Math.abs(nextX - nextY) < EPSILON) {
      const sideX = obstruction(x + stepX, y, timeX);
      if (sideX && obstruction(x, y + stepY, timeY)) return sideX;
      x += stepX;
      y += stepY;
      hit = obstruction(x, y, timeX);
      timeX += stepTimeX;
      timeY += stepTimeY;
    } else if (nextX < nextY) {
      x += stepX;
      hit = obstruction(x, y, timeX);
      timeX += stepTimeX;
    } else {
      y += stepY;
      hit = obstruction(x, y, timeY);
      timeY += stepTimeY;
    }
    if (hit) return hit;
  }
  return null;
}

export function clearLine(map, from, to, startHeight, endHeight) {
  return !firstObstruction(map, from, to, startHeight, endHeight, true);
}

export function canSee(map, viewer, target) {
  const range = loadoutRule(viewer.loadoutId).range;
  return distance(viewer, target) <= range && clearLine(
    map, viewer, target, stanceRule(viewer.stance).eye, target.stance ? stanceRule(target.stance).eye : 0.76,
  );
}

export function createObservations(units, previous = {}) {
  return Object.fromEntries(units.map(({ id }) => [id, { ...previous[id] }]));
}

export function observeUnits(match, units, observations) {
  return Object.fromEntries(units.map((viewer) => {
    const records = observations[viewer.id];
    const visibleIds = [];
    if (viewer.hp > 0) visibleIds.push(viewer.id);
    for (const target of units) {
      if (target.id === viewer.id) continue;
      if (target.team === viewer.team) {
        visibleIds.push(target.id);
      } else if (viewer.hp > 0 && canSee(match.map, viewer, target)) {
        visibleIds.push(target.id);
        if (target.hp > 0) {
          records[target.id] = {
            id: target.id, name: target.name, team: target.team, x: target.x, y: target.y,
            round: match.round, expiresRound: match.round + 2,
          };
        } else {
          delete records[target.id];
        }
      }
    }
    for (const [id, record] of Object.entries(records)) {
      if (record.expiresRound < match.round) delete records[id];
    }
    return [viewer.id, { visibleIds, memory: Object.values(records).filter(({ id }) => !visibleIds.includes(id)) }];
  }));
}

export function visibleTiles(map, viewer) {
  return viewer.hp > 0 ? map.tiles.filter((tile) => canSee(map, viewer, tile)).map(({ x, y }) => cellKey(x, y)) : [];
}

export function visibilityFor(match, viewerId) {
  const viewer = match.units.find(({ id }) => id === viewerId);
  if (!viewer) return { visibleIds: [], tiles: [], memory: [] };
  const observations = createObservations(match.units, match.observations);
  return { ...observeUnits(match, match.units, observations)[viewerId], tiles: visibleTiles(match.map, viewer) };
}
