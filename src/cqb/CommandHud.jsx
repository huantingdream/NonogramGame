import { STANCES, WEAPONS } from './rules.js';
import CommandIcon from './CommandIcon.jsx';

function Level({ icon, name, value, max }) {
  return <div className="cqb-level" title={name} role="meter" aria-label={name}
    aria-valuemin={0} aria-valuemax={max || 1} aria-valuenow={value}>
    <CommandIcon name={icon}/>
    <strong>{Math.ceil(value)}</strong>
    <i style={{ '--level': `${max > 0 ? value / max * 100 : 0}%` }}/>
  </div>;
}

export default function CommandHud({ unit, loadout, planning, onStance, onEquipment }) {
  const stance = STANCES.find(item => item.id === unit.stance) ?? STANCES[0];
  return <aside className="cqb-command-hud" aria-label="主控角色">
    <span className="cqb-sr">{unit.name} · {loadout?.name} · 视距 {loadout?.range} 格</span>
    <div className="cqb-levels">
      <Level icon="health" name="血量" value={unit.hp} max={unit.maxHp}/>
      <Level icon="armor" name="甲量" value={unit.armor ?? 0} max={unit.maxArmor ?? 0}/>
    </div>
    <button type="button" className="cqb-hud-button cqb-hud-stance" title={`${stance.name} · 切换姿态`}
      aria-label={`切换姿态，当前${stance.name}`} disabled={!planning} onClick={onStance}>
      <CommandIcon name={stance.id}/>
    </button>
    <div className="cqb-hud-equipment" role="group" aria-label="装备">
      {WEAPONS.map(weapon => {
        const active = unit.weapon === weapon.id;
        const ammo = unit.ammo[weapon.id];
        const label = ammo == null ? weapon.name : `${weapon.name}，余量 ${ammo}`;
        return <button type="button" className="cqb-hud-button" key={weapon.id} disabled={!planning}
          aria-pressed={active} aria-label={label} title={label} onClick={event => onEquipment(event, weapon.id)}>
          <CommandIcon name={weapon.id}/>
          {ammo != null && <strong>{ammo}</strong>}
        </button>;
      })}
    </div>
  </aside>;
}
