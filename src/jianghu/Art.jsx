const icons = 'sword blade staff wrap coat vest talisman ring seal jade inn bag book road clue encounter coin hp attack guard speed clock map snow ferry bamboo fist'.split(' ');
const schools = ['sword', 'blade', 'fist'];
const rows = [...schools, 'lord', 'boatman', 'traveler', 'foe'];

export function Icon({ name, size = 24 }) {
  const index = icons.indexOf(name);
  return <span aria-hidden="true" className="jh-icon" style={{
    width: size, height: size, backgroundPositionX: (100 * Math.max(0, index) / (icons.length - 1)) + '%'
  }}/>;
}

export function Actor({ school, stance = 'rest' }) {
  return <span aria-hidden="true" className="jh-actor" data-school={school} data-stance={stance}
    style={{ backgroundPositionY: (100 * Math.max(0, rows.indexOf(school)) / (rows.length - 1)) + '%' }}/>;
}

export function Portrait({ school }) {
  const index = Math.max(0, schools.indexOf(school));
  return <span aria-hidden="true" className="jh-actor-portrait"
    style={{ backgroundPositionX: (100 * index / (schools.length - 1)) + '%' }}/>;
}

export const lookup = (list, id) => list.find(entry => entry.id === id);
export const slots = { weapon: '兵器', armor: '衣甲', charm: '信物' };
export const attributes = { hp: '气血', attack: '外功', guard: '护体', speed: '身法' };
