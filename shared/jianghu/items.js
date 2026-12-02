const item = (id, name, description, slot, icon, tier, stats, sectId = null) => (
  { id, name, description, slot, icon, tier, stats, sectId }
);

export const ITEMS = [
  item('reed-sword', '青萍短剑', '剑穗旧了些，出鞘仍很轻快。', 'weapon', 'sword', 0, { attack: 2, speed: 1 }, 'sword'),
  item('escort-blade', '长风腰刀', '刀背有镖局一代代人磨出的浅凹。', 'weapon', 'blade', 0, { attack: 3 }, 'blade'),
  item('hemp-wrap', '练家拳缠', '师兄反复浆洗过的布，绕上拳峰恰好三匝。', 'weapon', 'wrap', 0, { guard: 2, attack: 1 }, 'fist'),
  item('rain-sword', '听雨长剑', '剑尖细如雨线，最合竹岭追风的步子。', 'weapon', 'sword', 2, { attack: 6, speed: 4 }, 'sword'),
  item('wave-blade', '断浪镖刀', '刀腹稍宽，一劈能压住对手的兵刃。', 'weapon', 'blade', 2, { attack: 9, guard: 1 }, 'blade'),
  item('iron-fist', '乌铁拳套', '手背嵌着旧护心片，挡得住刀镡。', 'weapon', 'wrap', 2, { attack: 4, guard: 6 }, 'fist'),
  item('copper-grip', '铜扣护腕', '扣在执兵的腕上，也可直接当作拳护。', 'weapon', 'wrap', 1, { attack: 4, hp: 3 }),
  item('snow-bracer', '照雪银腕', '山庄武库留存的银丝护腕，快慢招式均能借力。', 'weapon', 'wrap', 3, { attack: 8, guard: 3, speed: 2 }),
  item('boat-vest', '船家短褂', '船夫递来的干衣，袖口用细芦绳收紧。', 'armor', 'vest', 1, { hp: 6, guard: 1 }),
  item('oil-cape', '油布雨披', '渡工的防雨油披，垫厚的肩头颇耐磨。', 'armor', 'coat', 1, { hp: 4, guard: 3 }),
  item('swallow-coat', '燕尾行衣', '收窄衣摆，迈起步来利落得多。', 'armor', 'coat', 1, { hp: 3, speed: 3 }),
  item('bamboo-jacket', '青篾夹衣', '细篾缝在棉层里，卸劲而不碍转身。', 'armor', 'vest', 2, { hp: 8, guard: 4 }),
  item('guard-coat', '镖师护袍', '旧袍的胸襟多补了一层晒软的牛皮。', 'armor', 'coat', 2, { hp: 14, guard: 2 }),
  item('scout-cloak', '听风斗篷', '背风岭上斥候的斗篷，内里只有薄绒。', 'armor', 'coat', 2, { hp: 6, speed: 5 }),
  item('snow-mail', '嵌玉软甲', '玉片藏在厚绒下，撞击只剩一声闷响。', 'armor', 'vest', 3, { hp: 16, guard: 5 }),
  item('crane-robe', '鹤影披风', '照雪山庄的旧礼袍，抬臂时如鹤展翼。', 'armor', 'coat', 3, { hp: 12, speed: 6 }),
  item('river-knot', '平安水结', '渡口孩子用七股芦草编成的结。', 'charm', 'talisman', 1, { hp: 5, speed: 1 }),
  item('bronze-ring', '压舱铜环', '船头绳索上的铜环，拿在手里沉甸甸。', 'charm', 'ring', 1, { attack: 2, guard: 1 }),
  item('tea-tag', '竹片茶签', '闻起来总有一丝炒茶香，叫人心定。', 'charm', 'talisman', 1, { guard: 2, hp: 3 }),
  item('bronze-bell', '山铃坠', '一枚走山人的小铃，响过每处急弯。', 'charm', 'ring', 2, { attack: 3, speed: 3 }),
  item('wooden-seal', '镖队木押', '刻着长风旧号的木章，持在怀中更有底气。', 'charm', 'seal', 2, { hp: 10, attack: 2 }),
  item('cloud-jade', '云纹佩', '雾气淡时，青玉中会露出一小片竹影。', 'charm', 'jade', 2, { guard: 4, speed: 1 }),
  item('master-seal', '照雪客印', '持此印再访山庄，庄门为故人而开。', 'charm', 'seal', 3, { hp: 8, attack: 4, guard: 2 }),
  item('plum-jade', '寒梅双鱼玉', '梅梢上的双鱼首尾相接，象征银归原主。', 'charm', 'jade', 3, { attack: 3, speed: 5, hp: 4 }),
];
