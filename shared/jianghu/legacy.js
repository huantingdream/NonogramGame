// Frozen v1 reward calculation. A saved trip already owns its dispatch seed;
// resolving it on first read preserves the original encounter, loot and score.
import { CHAPTERS, SECTS, TECHNIQUES } from './story.js';
import { ITEMS } from './items.js';
import { randomSource, statsFor } from './rules.js';
const byId = rows => new Map(rows.map(row => [row.id, row]));
const sects = byId(SECTS), items = byId(ITEMS), skills = byId(TECHNIQUES);
const route = (id, chapterId, name, minutes, risk, enemy) => ({ id, chapterId, name, durationMs: minutes * 60000, risk, enemy });
const routes = byId([
  route('first-crossing', 'ferry', '初访芦渡', 1, 0, '码头拦客'),
  route('ferry-market', 'ferry', '渡口茶市', 5, 0, '看秤的伙计'),
  route('reed-channel', 'ferry', '芦花水汊', 20, 1, '押船打手'),
  route('bamboo-teahouse', 'bamboo', '竹岭茶棚', 7, 0, '蒙面望风客'),
  route('ridge-track', 'bamboo', '背风镖道', 26, 1, '守隘刀客'),
  route('snow-arcade', 'snow', '庄前灯廊', 9, 1, '巡庄护院'),
  route('snow-court', 'snow', '听雪中庭', 35, 2, '庄主沈照庭'),
]);
const MAX_XP = 9999999, MAX_COINS = 99999999;
const clue = (id, chapterId, routeId, name, hint, description) => ({ id, chapterId, routeId, name, hint, description });
const CLUES = [
  clue('charred-seal', 'ferry', 'first-crossing', '半枚焦镖印', '去渡口等收夜篙的船夫。', '老船夫把半枚焦黑的铜印放进你手里。昨夜那条船回过渡，船上只剩空箱，船头却还压得很低。'),
  clue('weight-slip', 'ferry', 'ferry-market', '两张秤单', '去过秤房查昨日的秤单。', '同一车银箱过了两次秤。出库时重，临岸时轻；替下来的货早在船开之前就转上了陆路。'),
  clue('axle-mark', 'ferry', 'reed-channel', '芦泥里的车辙', '沿芦花水汊追查接货的车。', '半截破辐条嵌在芦泥里。车轮缺了一齿，一深一浅的印子越过河滩，直奔青竹岭。'),
  clue('tea-token', 'bamboo', 'bamboo-teahouse', '六只茶碗', '找茶棚掌柜打听镖队的座次。', '掌柜收起六只茶碗，却只记得五个人离开。其中一只碗底压着押镖人求援的三道划痕。'),
  clue('false-raid', 'bamboo', 'ridge-track', '逆向的刀痕', '到背风镖道核对所谓的劫镖现场。', '竹节上的刀口全向内收，地上也没有拖拽银箱的痕迹。有人先摆好了劫案，再让官差上山看。'),
  clue('escort-word', 'bamboo', 'bamboo-teahouse', '押镖人的证词', '循茶碗上的暗记回茶棚接人。', '受伤的镖师躲在灶墙后。他认出庄主沈照庭的私车，但叮嘱你先查三年前的赈灾旧簿，再去问罪。'),
  clue('relief-book', 'snow', 'snow-arcade', '旧年赈冬簿', '从庄前灯廊找账房的副本。', '旧簿上，早已迁村的人户仍年年领银。经办人一直拿新银填旧账，这次连芦渡的冬粮也填了进去。'),
  clue('broken-tally', 'snow', 'snow-arcade', '合拢的镖印', '回灯廊请老账房核印。', '账房取出另半枚铜印，两道断口严密合拢。押运签字盖在断印之后，庄主的私押也压在接缝上。'),
  clue('last-testimony', 'snow', 'snow-court', '雪落案结', '带旧簿与合印赴中庭对证。', '沈照庭终于放下兵刃。他原想挪银补上师父留下的旧亏，又不肯舍下山庄，才布了假劫案。三方当面点还银两，船夫把第一车冬粮送进芦渡。'),
];

const SECT_STORIES = [
  { id: 'sword-teacher', sectId: 'sword', name: '师姐的一剑', description: '茶棚里那道不起眼的竹痕，正是师姐教你的收剑式。她当夜护过镖师，因手伤没能追车，如今终于等到同门。' },
  { id: 'blade-code', sectId: 'blade', name: '反写的平安信', description: '镖师隔墙念了一遍趟子。你接上最后半句，他才推开暗门：信皮暗记是他故意倒写，镖局的同门果然看得懂。' },
  { id: 'fist-apprentice', sectId: 'fist', name: '迟到的脚夫', description: '拳社那位迟到的脚夫正守着灶门。他用你教的搭手法将伤者背过竹岭，那只草鞋是留给师父的路标。' },
];

const nextClue = state => CLUES[state.clues.length] || null;
const encounter = (id, chapterId, name, description, coins) => ({ id, chapterId, name, description, coins });
const ENCOUNTERS = [
  encounter('paper-lantern', 'ferry', '借灯抄名', '一名塾师向你借火。他正抄下挨饿的人家，纸灯里还藏着孩子画的鱼。', 3),
  encounter('wet-stall', 'ferry', '骤雨收摊', '你帮卖饼婆婆扯紧油布。她给你塞了两张热饼，说昨夜车响的时候，狗只叫了一声。', 2),
  encounter('loose-rope', 'ferry', '脱缆的小船', '木船挣开草绳。你踩着跳板赶上去，用双套结把它重新系回桩头。', 4),
  encounter('empty-basket', 'ferry', '空篓不空', '鱼贩称了一篓清水，原来要把受伤的小塘鳖送回河心。你替他撑了半程船。', 2),
  encounter('wine-jar', 'ferry', '沉坛的桂酒', '摆渡人捞出一坛存了十年的桂酒，分你一盏。坛底的黄纸还写着他女儿的乳名。', 3),
  encounter('reed-flute', 'ferry', '芦叶学哨', '守船孩子教你吹芦叶。第二声刚响，三只认错主人的水鸭便从篷下游了出来。', 2),
  encounter('pine-doctor', 'bamboo', '伤信换药', '信使蹲在泉边护着信袋。你替他拣来止血草，他把省下的脚钱系在你行囊上。', 6),
  encounter('scale-vendor', 'bamboo', '山货两平', '行脚商的秤砣滚下石坎。寻回来时，他连称三遍山核桃，执意多搭了一把。', 4),
  encounter('wind-chime', 'bamboo', '竹铃有声', '风穿过断桥，竹铃却逆风作响。一只岩羊的后蹄缠在绳上，解开后它半晌才肯走。', 3),
  encounter('coal-burner', 'bamboo', '白字炭灰', '烧炭人在山石上用灰画出一条避雨近道。夜里赶路的人，会认得那道发白的弯月。', 5),
  encounter('tea-game', 'bamboo', '半盘石子', '茶摊老人让你看一局残局。下到最后，他把做棋子的炒豆往嘴里一送，笑着认输。', 3),
  encounter('reed-letter', 'bamboo', '一封家书', '你替不识字的樵夫读信。读到女儿说山外桃花开了，他背起柴，一路哼起了调。', 4),
  encounter('red-coal', 'snow', '廊下赠炭', '偏房的炭炉将熄。你帮厨娘从后院拾回一筐松枝，廊下很快有了饭香。', 5),
  encounter('ink-deer', 'snow', '踏雪梅花', '新雪里印着一串小梅花。跟到暖阁窗下，原来是只偷了腊肉的黄狗。', 4),
  encounter('blind-tuner', 'snow', '雪后调弦', '一位盲琴师凭屋檐滴水调弦。你等到最后一个音落下，把琴囊送到了隔壁院门。', 6),
  encounter('small-brazier', 'snow', '围炉补衣', '守夜婆婆借你一盏灯补袖口。临走时你替她往墙缝塞了棉絮，挡住了半夜的风。', 4),
  encounter('shell-lamp', 'snow', '灯穗归主', '你从雪里捡起一条旧红灯穗。失主是门房的小孙女，她用攒了一冬的栗子答谢。', 3),
  encounter('cold-bridge', 'snow', '扫桥留径', '两名庄丁在扫桥上的积雪。你接过粗帚，一起留出恰好能让送药人过桥的窄路。', 5),
];
function fight(state, route, trip, random, mainClue) {
  const chapter = CHAPTERS.findIndex(place => place.id === route.chapterId);
  const hero = statsFor(state, trip.equipment);
  const sect = sects.get(state.sectId);
  const [opening, followup] = sect.techniqueIds.map(id => skills.get(id).name);
  const tutorial = route.id === 'first-crossing';
  const ambush = !mainClue && route.risk > 0 && random(4) === 0;
  const enemy = {
    hp: tutorial ? 17 : 26 + chapter * 13 + route.risk * 6 + (ambush ? 16 : 0),
    attack: tutorial ? 5 : 8 + chapter * 4 + route.risk * 2 + (ambush ? 10 : 0),
    guard: 3 + chapter * 2 + route.risk,
    speed: 6 + chapter * 2 + random(4),
  };
  let hp = hero.hp;
  let enemyHp = enemy.hp;
  let rounds = 0;
  const lines = [];
  const first = hero.speed >= enemy.speed;
  const enemyStrike = () => {
    const extraGuard = sect.id === 'fist' ? 2 + Math.floor(hero.guard / 4) : 0;
    const damage = Math.max(1, enemy.attack + random(4) - Math.floor(hero.guard / 2) - extraGuard);
    hp -= damage;
    if (rounds <= 2) lines.push(sect.id === 'fist' ? `「${opening}」接下对方来势，损失 ${damage} 气血。` : `${route.enemy}还招，你损失 ${damage} 气血。`);
    if (sect.id === 'fist' && hp > 0) {
      const counter = Math.max(2, Math.floor(hero.guard * 0.72));
      enemyHp -= counter;
      if (rounds <= 2) lines.push(`你借「${followup}」反击，回敬 ${counter} 点伤害。`);
    }
  };
  const heroStrike = () => {
    const guard = sect.id === 'blade' ? Math.floor(enemy.guard / 2) : enemy.guard;
    let damage = Math.max(2, hero.attack + random(4) - guard);
    let move = '平招探势';
    if (sect.id === 'sword' && (first || rounds % 3 === 0)) {
      move = rounds % 3 === 0 ? followup : opening;
      damage += Math.max(2, Math.floor(hero.speed / (rounds % 3 === 0 ? 2 : 3)));
    } else if (sect.id === 'blade') {
      move = rounds % 3 === 0 ? followup : opening;
      if (rounds % 3 === 0) damage += Math.ceil(hero.attack / 2);
    }
    enemyHp -= damage;
    if (rounds <= 3) lines.push(`你以「${move}」击中${route.enemy}，造成 ${damage} 点伤害。`);
  };
  while (hp > 0 && enemyHp > 0 && rounds < 40) {
    rounds++;
    if (first) heroStrike(); else enemyStrike();
    if (hp > 0 && enemyHp > 0) {
      if (first) enemyStrike(); else heroStrike();
    }
  }
  const won = hp > 0 && enemyHp <= 0;
  // Witnesses accompany a story investigation. Even an outmatched investigator gets
  // the testimony; a solitary optional expedition has to turn back after defeat.
  if (won) lines.push(`第 ${rounds} 回合，${route.enemy}收势让道。你稳住气息继续前行。`);
  else if (mainClue) lines.push('交手稍落下风，同行证人亮出物证，对方收手让路。你趁机记下证词。');
  else lines.push(ambush ? '对方另有帮手，两面夹击耗尽气血。换上护体或气血更高的衣甲，再来探路。' : '你气血不支，从岔路提前折返。可先走短线增长阅历，或在行囊换一件护身衣甲。');
  return { passed: won || Boolean(mainClue), lines };
}

function planTrip(state, trip) {
  const route = routes.get(trip.routeId);
  const chapterIndex = CHAPTERS.findIndex(chapter => chapter.id === route.chapterId);
  const target = nextClue(state);
  const clue = target?.routeId === route.id ? target : null;
  const random = randomSource(trip.seed);
  const result = fight(state, route, trip, random, clue);
  const localEvents = ENCOUNTERS.filter(event => event.chapterId === route.chapterId);
  const undiscovered = localEvents.filter(event => !state.encounters.includes(event.id));
  const eventPool = undiscovered.length && random(5) !== 0 ? undiscovered : localEvents;
  const event = eventPool[random(eventPool.length)];
  const story = clue?.id === 'tea-token' ? SECT_STORIES.find(part => part.sectId === state.sectId) : null;
  const tier = chapterIndex + 1;
  const loot = ITEMS.filter(item => item.tier === tier && (!item.sectId || item.sectId === state.sectId));
  const newLoot = loot.filter(item => !state.inventory.includes(item.id));
  const pool = newLoot.length && random(4) !== 0 ? newLoot : loot;
  let item = result.passed ? pool[random(pool.length)] : null;
  if (route.id === 'first-crossing') item = items.get('boat-vest');
  if (clue?.id === 'last-testimony') item = items.get('master-seal');
  const duplicate = Boolean(item && state.inventory.includes(item.id));
  const coins = event.coins + (result.passed ? 2 + route.risk * 3 : 0) + (duplicate ? 5 * item.tier : 0);
  const xp = result.passed ? 10 + tier * 3 + route.risk * 5 : 7;
  return { route, clue, event, story, result, item, duplicate, coins, xp };
}

export function settleLegacy(state) {
  const trip = state.trip;
  if (!trip) return state;
  const { route, clue, event, story, result, item, duplicate, coins, xp } = planTrip(state, trip);
  const clues = clue ? [...state.clues, clue.id] : state.clues;
  const following = CLUES[clues.length];
  const next = following ? `去${routes.get(following.routeId).name}：${following.hint}` : '案卷已结。重访三地，还可以寻到没见过的故人和装备。';
  const lines = [`在${route.name}途中，${event.description}`, ...result.lines];
  if (clue) lines.push(clue.description);
  if (story) lines.push(story.description);
  if (item) lines.push(duplicate ? `已有「${item.name}」，折作 ${item.tier * 5} 铜钱。` : `「${item.name}」已放进行囊。`);
  const lastReport = {
    tripId: trip.id, routeId: route.id, endedAt: trip.endsAt, won: result.passed,
    headline: clue?.name || (result.passed ? event.name : '提前折返'),
    summary: clue?.description || (result.passed ? event.description : result.lines.at(-1)),
    lines, clueId: clue?.id || null, encounterId: event.id, sectStoryId: story?.id || null,
    itemId: item?.id || null, duplicate, coins, xp, next,
  };
  return {
    ...state, clues, trip: null, lastReport, unread: true,
    xp: Math.min(MAX_XP, state.xp + xp), coins: Math.min(MAX_COINS, state.coins + coins),
    inventory: item && !duplicate ? [...state.inventory, item.id] : state.inventory,
    encounters: state.encounters.includes(event.id) ? state.encounters : [...state.encounters, event.id],
    sectStories: story && !state.sectStories.includes(story.id) ? [...state.sectStories, story.id] : state.sectStories,
  };
}


export function legacyDuration(state) {
  const route = routes.get(state.trip.routeId);
  return Math.round(route.durationMs * (planTrip(state, state.trip).result.passed ? 1 : .75));
}
