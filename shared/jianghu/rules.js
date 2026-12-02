import { SECTS } from './story.js';
import { ITEMS } from './items.js';

const sects = new Map(SECTS.map(row => [row.id, row]));
const items = new Map(ITEMS.map(row => [row.id, row]));
const attributes = ['hp', 'attack', 'guard', 'speed'];
export function levelFor(xp) {
  return Math.min(12, 1 + Math.floor(xp / 24));
}

export function statsFor(state, equipment = state.equipment) {
  const levelBonus = levelFor(state.xp) - 1;
  const base = sects.get(state.sectId).stats;
  const result = {
    hp: base.hp + levelBonus * 4,
    attack: base.attack + levelBonus,
    guard: base.guard + Math.floor(levelBonus / 2),
    speed: base.speed + Math.floor(levelBonus / 2),
  };
  for (const id of Object.values(equipment)) {
    const gear = items.get(id);
    if (!gear) continue;
    for (const stat of attributes) result[stat] += gear.stats[stat] || 0;
  }
  return result;
}

export function randomSource(seed) {
  let value = seed >>> 0;
  return max => {
    value = (value + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(value ^ (value >>> 15), value | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return Math.floor((((bits ^ (bits >>> 14)) >>> 0) / 4294967296) * max);
  };
}
