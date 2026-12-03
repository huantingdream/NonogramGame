import { ATTACKS, PACES, STANCES, WEAPONS } from './rules.js';

const menuItem = (id, label, icon) => ({ id, label, icon });
const command = (id, label, icon, order) => ({ ...menuItem(id, label, icon), order });

export function commandOptions(level, { weapon, stance, equipment, selected, selectedRoute, routeContext }) {
  switch (level) {
    case 'movement':
      return PACES.map(({ id, name }) => command(id, name, id === 'sprint' ? 'quick' : 'walk', { type: 'pace', pace: id }));
    case 'stance':
      return STANCES.filter(item => item.id !== stance)
        .map(({ id, name }) => command(id, name, id, { type: 'stance', stance: id }));
    case 'equipment': {
      const slots = equipment
        ? WEAPONS.filter(slot => slot.id === equipment)
        : WEAPONS;
      return [
        ...slots.filter(slot => slot.id !== weapon).map(({ id, name }) => command(id, name, id, { type: 'switch', weapon: id })),
        ...(['primary', 'sidearm'].includes(weapon) ? [command('reload', '装填', 'reload', { type: 'reload' })] : []),
      ];
    }
    case 'attack': {
      const styles = weapon === 'melee' ? ['light', 'heavy'] : ['quick', 'standard', 'aimed'];
      const choices = styles.filter(id => !routeContext || id === 'quick')
        .map(id => command(id, ATTACKS.find(attack => attack.id === id).name,
          id === 'aimed' ? 'aim' : id === 'quick' ? 'quick' : 'attack', { type: 'attack', style: id }));
      if (weapon === 'primary') choices.push(command('quick-sidearm', '快拔副武器', 'sidearm',
        { type: 'attack', style: 'quick', weapon: 'sidearm', quickSidearm: true }));
      if (weapon !== 'throwable') choices.push(command('quick-throw', '快抛', 'throwable',
        { type: 'attack', style: 'quick', weapon: 'throwable' }));
      return choices;
    }
    case 'special':
      return [
        command('jump', '跳跃', 'jump', { type: 'special', special: 'jump' }),
        command('vault', '翻越', 'vault', { type: 'special', special: 'vault' }),
        command('slide', '滑铲', 'slide', { type: 'special', special: 'slide' }),
      ];
    case 'edit': {
      const choices = [
        command('cover', '进入掩体', 'cover', { type: 'cover', enabled: true }),
        command('uncover', '离开掩体', 'cover', { type: 'cover', enabled: false }),
        command('wait', '待命半秒', 'wait', { type: 'wait', duration: 0.5 }),
        menuItem('clear', '清空', 'trash'),
      ];
      if (selected || selectedRoute) choices.unshift(menuItem('remove', '移除此动作', 'trash'));
      if (selected && ['attack', 'special'].includes(selected.type)) choices.unshift(menuItem('retarget', '重选目标', 'edit'));
      return choices;
    }
    default:
      if (routeContext) return [
        menuItem('attack', '快速攻击', 'quick'),
        menuItem('movement', '更改移动方式', 'walk'),
        menuItem('edit', '其他', 'edit'),
      ];
      return [
        menuItem('movement', '移动方式', 'walk'),
        menuItem('stance', '姿态', 'stand'),
        menuItem('equipment', '装备', 'equipment'),
        menuItem('attack', '攻击', 'attack'),
        menuItem('special', '特殊移动', 'special'),
        menuItem('edit', '其他', 'edit'),
      ];
  }
}
