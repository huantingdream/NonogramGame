import { MAPS, tileAt } from './maps.js';

const STORAGE_KEY = 'gejian-cqb-maps';
const BLUEPRINT = MAPS[0];
const TERRAIN_DETAIL = { wall: 'concrete', full: 'rack', half: 'barrier' };
const TERRAIN_TYPES = ['floor', ...Object.keys(TERRAIN_DETAIL)];
const ZONES = ['outdoor', 'indoor'];
const DEPLOYMENT_COUNTS = { team: 2, ffa: 6 };
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const MAX_MAP_NAME = 28;

const hasCustomId = id => typeof id === 'string' && /^custom-[a-z0-9-]+$/i.test(id);
const newMapId = () => 'custom-' + Array.from(globalThis.crypto.getRandomValues(new Uint32Array(3)), number => number.toString(36)).join('-');

export function createCustomMap(template) {
  const source = template ?? BLUEPRINT;
  const editing = template && hasCustomId(template.id);
  return {
    id: editing ? template.id : newMapId(),
    name: editing ? template.name : template ? `${template.name}副本` : '新训练场',
    description: '自制训练场',
    width: source.width,
    height: source.height,
    tiles: source.tiles.map(({ x, y, type, zone, detail }) => template
      ? { x, y, type, zone, ...(detail && { detail }) } : { x, y, type: 'floor', zone: 'outdoor' }),
    deployment: {
      team: source.deployment.team.map(zone => [...zone]),
      ffa: source.deployment.ffa.map(zone => [...zone]),
    },
  };
}

export function paintCustomTile(map, point, field, choice) {
  const existing = tileAt(map, point.x, point.y);
  if (!existing || existing[field] === choice) return map;
  let tile;
  if (field === 'type' && TERRAIN_TYPES.includes(choice)) {
    const detail = TERRAIN_DETAIL[choice];
    tile = { x: existing.x, y: existing.y, zone: existing.zone, type: choice, ...(detail && { detail }) };
  } else if (field === 'zone' && ZONES.includes(choice)) {
    tile = { ...existing, zone: choice };
  } else {
    return map;
  }
  const tiles = [...map.tiles];
  tiles[point.y * map.width + point.x] = tile;
  return { ...map, tiles };
}

export function rectBetween(a, b) {
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

function validBounds(map, rect) {
  return Array.isArray(rect) && rect.length === 4 && rect.every(Number.isInteger)
    && rect[0] <= rect[2] && rect[1] <= rect[3] && tileAt(map, rect[0], rect[1]) && tileAt(map, rect[2], rect[3]);
}

export function setDeploymentZone(map, mode, index, rect) {
  if (!Object.hasOwn(DEPLOYMENT_COUNTS, mode) || !Number.isInteger(index) || index < 0
    || index >= DEPLOYMENT_COUNTS[mode] || !validBounds(map, rect)) return map;
  const zones = [...map.deployment[mode]];
  zones[index] = rect;
  return { ...map, deployment: { ...map.deployment, [mode]: zones } };
}

export function tilesInZone(map, rect) {
  if (!validBounds(map, rect)) return [];
  const [minX, minY, maxX, maxY] = rect;
  return map.tiles.filter(({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

function reachableFloorCount(map, start) {
  if (!start) return 0;
  const cells = new Set([start.y * map.width + start.x]);
  const queue = [start];
  for (let index = 0; index < queue.length; index++) {
    const { x, y } = queue[index];
    for (const [dx, dy] of NEIGHBORS) {
      const adjacent = tileAt(map, x + dx, y + dy);
      if (adjacent?.type !== 'floor') continue;
      const key = adjacent.y * map.width + adjacent.x;
      if (cells.has(key)) continue;
      cells.add(key);
      queue.push(adjacent);
    }
  }
  return cells.size;
}

function validTiles(map) {
  return Array.isArray(map.tiles) && map.tiles.length === map.width * map.height
    && Array.from(map.tiles).every((tile, index) => tile?.x === index % map.width && tile.y === Math.floor(index / map.width)
      && TERRAIN_TYPES.includes(tile.type) && ZONES.includes(tile.zone)
      && (tile.detail === undefined || ['concrete', 'rack', 'vehicle', 'barrier', 'crate'].includes(tile.detail)));
}

export function validateCustomMap(map) {
  if (!map || !hasCustomId(map.id) || map.width !== BLUEPRINT.width || map.height !== BLUEPRINT.height || !validTiles(map)) {
    return ['地图数据损坏。'];
  }
  const issues = [];
  const name = typeof map.name === 'string' ? map.name.trim() : '';
  if (!name || name.length > MAX_MAP_NAME) issues.push(`请输入 1–${MAX_MAP_NAME} 个字符的地图名称。`);
  const floors = map.tiles.filter(tile => tile.type === 'floor');
  if (reachableFloorCount(map, floors[0]) !== floors.length) issues.push('所有通行地板需要相连。');
  for (const [mode, count] of Object.entries(DEPLOYMENT_COUNTS)) {
    const zones = map.deployment?.[mode];
    const label = mode === 'team' ? '分组' : '乱斗';
    if (!Array.isArray(zones) || zones.length !== count) {
      issues.push(`${label}需要标记 ${count} 个部署区。`);
      continue;
    }
    const seen = new Set();
    let intersects = false;
    for (const [index, zone] of zones.entries()) {
      const floor = tilesInZone(map, zone).filter(tile => tile.type === 'floor');
      const minimum = mode === 'team' ? 3 : 2;
      if (floor.length < minimum) issues.push(`${label}部署区 ${index + 1} 至少需要 ${minimum} 块通行地板。`);
      for (const tile of floor) {
        if (seen.has(tile)) intersects = true;
        seen.add(tile);
      }
    }
    if (intersects) issues.push(`${label}部署区的通行地板不能重叠。`);
  }
  return issues;
}

export function readCustomMaps(storage) {
  try {
    const data = JSON.parse((storage ?? globalThis.localStorage).getItem(STORAGE_KEY));
    if (data?.version !== 1 || !Array.isArray(data.maps)) return [];
    const unique = new Map();
    for (const map of data.maps) {
      if (!validateCustomMap(map).length) unique.set(map.id, createCustomMap(map));
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

export function writeCustomMaps(maps, storage) {
  if (!Array.isArray(maps) || maps.some(map => validateCustomMap(map).length)) return false;
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify({ version: 1, maps }));
    return true;
  } catch {
    return false;
  }
}
