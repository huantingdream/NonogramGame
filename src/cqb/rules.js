export const TURN_SECONDS = 5;

export const STANCES = [
  { id: 'stand', name: '站立', speed: 1, eye: 1.55, time: 0.22 },
  { id: 'crouch', name: '蹲姿', speed: 0.74, eye: 0.95, time: 0.30 },
  { id: 'prone', name: '趴伏', speed: 0.48, eye: 0.43, time: 0.46 },
];

export const PACES = [
  { id: 'quiet', name: '静步', speed: 0.94, noise: 1.5 },
  { id: 'alert', name: '警戒', speed: 1.35, noise: 2.8 },
  { id: 'run', name: '全速', speed: 1.80, noise: 4.2 },
  { id: 'sprint', name: '战术冲刺', speed: 2.30, noise: 5.4, standOnly: true },
];

export const SPECIAL_MOVES = [
  { id: 'jump', name: '跳跃', duration: 0.54, noise: 3.8 },
  { id: 'vault', name: '翻越', duration: 0.68, noise: 4.5 },
  { id: 'slide', name: '滑铲', duration: 0.48, noise: 4.9 },
];

export const WEAPONS = [
  { id: 'primary', name: '主武器', range: 8.2, damage: 46, magazine: 5, reload: 0.85 },
  { id: 'sidearm', name: '副武器', range: 5.1, damage: 33, magazine: 4, reload: 0.65 },
  { id: 'throwable', name: '投掷物', range: 6.0, damage: 64, magazine: 1 },
  { id: 'melee', name: '近战武器', range: 1.42, damage: 43 },
];

export const ATTACKS = [
  { id: 'quick', name: '快速攻击', duration: 0.62, spread: 0.70, power: 1 },
  { id: 'aimed', name: '瞄准攻击', duration: 1.38, spread: 0.10, power: 1.14 },
  { id: 'standard', name: '标准攻击', duration: 0.92, spread: 0.33, power: 1.06 },
  { id: 'light', name: '轻击', duration: 0.46, spread: 0, power: 1 },
  { id: 'heavy', name: '重击', duration: 0.95, spread: 0, power: 1.55 },
];

export const LOADOUTS = [
  { id: 'swift', name: '迅行组', description: '行进更快，可在一段路线插入三次快速攻击。', range: 7.5, speed: 1.16, moveAttacks: 3, maxHp: 88, maxArmor: 12 },
  { id: 'balanced', name: '协同组', description: '视距和机动性均衡，可在一段路线插入两次快速攻击。', range: 8.5, speed: 1, moveAttacks: 2, maxHp: 100, maxArmor: 24 },
  { id: 'sentinel', name: '远望组', description: '视野最远，耐久较高，可在一段路线插入一次快速攻击。', range: 10, speed: 0.83, moveAttacks: 1, maxHp: 120, maxArmor: 36 },
];

export const stanceRule = (id) => STANCES.find((item) => item.id === id);
export const paceRule = (id) => PACES.find((item) => item.id === id);
export const specialRule = (id) => SPECIAL_MOVES.find((item) => item.id === id);
export const weaponRule = (id) => WEAPONS.find((item) => item.id === id);
export const attackRule = (id) => ATTACKS.find((item) => item.id === id);
export const loadoutRule = (id) => LOADOUTS.find((item) => item.id === id) ?? LOADOUTS[1];

export const WEAPON_SWITCH_TIME = 0.86;
export const QUICK_SIDEARM_TIME = WEAPON_SWITCH_TIME / 2;
export const MAX_FUSE = 2;
export const MOVING_ATTACK_SPEED = 0.54;
export const EPSILON = 1e-6;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const distance = (from, to) => Math.hypot(from.x - to.x, from.y - to.y);
export const direction = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);
export const point = ({ x, y }) => ({ x, y });

export function freshAmmo() {
  return Object.fromEntries(WEAPONS.filter(({ magazine }) => magazine).map(({ id, magazine }) => [id, magazine]));
}
