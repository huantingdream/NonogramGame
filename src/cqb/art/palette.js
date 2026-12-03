export const COLORS = {
  interior: [0x384752, 0x3b4c57, 0x34444f],
  exterior: [0x454d48, 0x434d47, 0x414944],
  path: 0x69dbed,
  quick: 0xffbe71,
  blocked: 0xe48379,
  selected: 0x8bf1e5,
  memory: 0xef9a83,
  impact: 0xb6f7ed,
  unknownSound: 0xb5afea,
};
const TEAM_COLORS = [0x67e2db, 0xf38c7e, 0xe3c382, 0xb3a3f5, 0x93d6a0, 0x91baf7];
export const SOUND_COLORS = { step: 0x8ce5f1, attack: 0xffb96c, throw: 0xffcc90, burst: 0xf3a4d9 };
export const ATTACK_COLORS = {
  aim: 0xf9cf83,
  throwPreview: 0xc6a8ff,
  tracer: 0xc5fbf2,
  flash: 0xffedbf,
  strike: 0xffb575,
  projectile: 0xffc878,
  blast: 0xff8652,
};
export const DEFAULT_EDITOR_COLOR = 0x77e3e5;

export const SCENE_LIGHTS = {
  ambient: [0xd4e9f0, 0x46535a, 2.1],
  directional: [
    { color: 0xe6f1e9, intensity: 2.3, position: [-5, 12, 7] },
    { color: 0x88c8e1, intensity: 1.1, position: [7, 3, -9] },
  ],
};
export const VIEWPORT_CLEAR = 0x10191e;
export const FALLBACK_COLORS = {
  fog: '#233039',
  tileLine: '#111a20',
  cursor: '#45777a',
  cursorLine: '#8be0d6',
  halfFaces: ['#6b5745', '#9d8163', '#78664f', '#554b3a'],
  fullFaces: ['#394750', '#536571', '#3d4c55', '#34424a'],
  halfRoof: '#b2936e',
  fullRoof: '#7d9198',
  faceLine: '#19252c',
  roofLine: '#253a43',
  ghost: '#ce9687',
  groundMark: '#274449',
  target: '#9e6c3d',
};

export function tileColor(tile) {
  const shades = tile.zone === 'indoor' ? COLORS.interior : COLORS.exterior;
  return shades[(tile.x * 19 + tile.y * 31) % shades.length];
}

export function sideColor(unit, ownTeam) {
  if (unit.team === ownTeam) return TEAM_COLORS[0];
  if (typeof unit.team === 'number' && unit.team >= 0) return TEAM_COLORS[(unit.team % (TEAM_COLORS.length - 1)) + 1];
  return TEAM_COLORS[1];
}
