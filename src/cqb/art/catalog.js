export const CQB_ART_DIRECTORY = 'assets/cqb';

// Paths are relative to public/assets/cqb. A null slot uses the built-in art.
export const CQB_ART = {
  cover: { file: 'cover.webp', width: 920, height: 340 },
  icons: {},
  models: {
    operator: { stand: null, crouch: null, prone: null },
    structures: {
      wall: null,
      full: null,
      half: null,
      rack: null,
      vehicleFront: null,
      vehicleRear: null,
      crate: null,
      barrier: null,
    },
  },
  textures: { indoorFloor: null, outdoorFloor: null },
};

export function cqbArtUrl(file, base = import.meta.env?.BASE_URL ?? '/') {
  if (typeof file !== 'string' || !file.trim() || /[\\?#]/.test(file)) return null;
  const parts = file.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes(':'))) return null;
  return `${base}${CQB_ART_DIRECTORY}/${parts.map(encodeURIComponent).join('/')}`;
}
