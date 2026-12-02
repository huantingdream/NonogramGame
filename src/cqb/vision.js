import { cellKey, tileAt } from './maps.js';
import { EPSILON, distance, loadoutRule, stanceRule } from './rules.js';

export function clearLine(map, from, to, startHeight, endHeight) {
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

  const blocked = (cx, cy, time) => {
    if (cx === targetX && cy === targetY) return false;
    const tile = tileAt(map, cx, cy);
    if (!tile || tile.type === 'wall' || tile.type === 'full') return true;
    const height = startHeight + (endHeight - startHeight) * time;
    return tile.type === 'half' && height < 1.05;
  };

  while (x !== targetX || y !== targetY) {
    if (Math.abs(timeX - timeY) < EPSILON) {
      if (blocked(x + stepX, y, timeX) && blocked(x, y + stepY, timeY)) return false;
      x += stepX;
      y += stepY;
      if (blocked(x, y, timeX)) return false;
      timeX += stepTimeX;
      timeY += stepTimeY;
    } else if (timeX < timeY) {
      x += stepX;
      if (blocked(x, y, timeX)) return false;
      timeX += stepTimeX;
    } else {
      y += stepY;
      if (blocked(x, y, timeY)) return false;
      timeY += stepTimeY;
    }
  }
  return true;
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
