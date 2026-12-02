export const FIRST_LESSONS = [
  { id: 'enroll', icon: 'seal', title: '先选你的师门',
    body: '点门牌看招式，挑好再拜师。拜师后身份固定，三派都能查完整桩案子。',
    detail: '剑馆抢先手，镖局擅长破防，拳社讲究格挡反击。第一趟都从芦渡客栈出发。' },
  { id: 'dispatch', icon: 'map', title: '去渡口找船夫',
    body: '「初访芦渡」已经选好。点「出发」，去问问昨夜守船的人。',
    detail: '往后选带「主线」字样的路线就能继续查案。途中离开网页，回来可以从上一步接着玩。' },
  { id: 'event', icon: 'encounter', title: '路上的事，你来做主',
    body: '你在去渡口的路上遇到了这桩事。看看各选项的代价和收获，挑一个办法继续。',
    detail: '帮人可能结下人情，盘问可能引来交手。初访也可以和平抵达渡口，有些办法需要花铜钱。' },
  { id: 'combat', icon: 'guard', title: '遇敌时，先看对手',
    body: '点「拆招」比较本回合的伤敌和受伤，再选一招。也可点「自动战斗」。',
    detail: '普攻和架招都能攒劲，攒到两格就能使绝招。自动战斗只负责这场交手，之后的剧情仍由你决定。' },
  { id: 'clue', icon: 'clue', title: '船夫就在眼前',
    body: '可以听船夫说，也可以沿缆绳查水痕。任选一种取证，线索会记入「江湖志」。',
    detail: '选项下会写出两种做法各自的收获。章末遇到举证时，可以翻看证物、听证人说话，再作推断。' },
  { id: 'return', icon: 'inn', title: '带着见闻回客栈',
    body: '看到「回客栈结算」时点一下，就能查看这趟的经过和所得。',
    detail: '有时取证后会直接翻开战报。交手失利或主动撤回时，随身装备仍在，下次可以再来。' },
  { id: 'report', icon: 'bag', title: '整好行装再上路',
    body: '先看线索，有合用的装备就点「现在穿上」。点「收好战报」，准备下一趟。',
    detail: '行囊里可以比较新旧装备的属性。想回顾案情就翻江湖志，想看一路做过哪些选择就打开游历记录。' },
];

const lessons = Object.fromEntries(FIRST_LESSONS.map(lesson => [lesson.id, lesson]));
const firstRoute = 'first-crossing';
const firstClue = 'charred-seal';

function combatLesson(view) {
  if (view.combat.objective?.status === 'pending') {
    return { ...lessons.combat, body: '这场还要' + view.combat.objective.label + '。点「拆招」看哪招能护住，也可点「自动战斗」。' };
  }
  const skill = view.choices.find(choice => choice.id === 'skill' && !choice.disabled);
  if (view.combat.round > 1 && skill) {
    return { ...lessons.combat, body: '劲力够了，可以使「' + skill.label + '」。点「拆招」看它这一回合能打掉多少气血。' };
  }
  return lessons.combat;
}

function firstFightAfterCrossing(save) {
  const totalClues = save.clues.length + (save.otherCase?.clues.length || 0);
  if (totalClues > 2 || save.trip?.rules !== 3) return false;
  const reports = [save.lastReport, ...(save.priorReports || [])].filter(Boolean);
  // Seeing the first visit in the retained history lets us distinguish a peaceful
  // opening from an older character whose early fights have already fallen out.
  return reports.some(row => row.routeId === firstRoute && row.clueId === firstClue) &&
    reports.every(row => row.captions && !row.captions.some(([kind]) => kind === 'combat'));
}

function reportLesson(save) {
  const last = save.lastReport;
  if (!save.unread || save.trip || last?.routeId !== firstRoute) return null;
  if (!save.clues.length && !last.won) {
    return { ...lessons.report, title: '歇过脚，再访芦渡', body: '装备还在。点「收好战报」回客栈，再出发就能继续找船夫。' };
  }
  if (save.clues.length !== 1 || last.clueId !== firstClue) return null;
  const title = '首趟办成了';
  if (last.itemId !== 'boat-vest' || last.duplicate) return { ...lessons.report, title };
  const body = save.equipment.armor === 'boat-vest'
    ? '短褂已经穿好。收好战报去渡口茶市，也可点顶部案名换办戏楼新案。'
    : '点「现在穿上」换好船家短褂，再点「收好战报」，去渡口茶市追查。';
  return { ...lessons.report, title, body };
}

export function firstLesson({ save, view, report = save?.unread, tab = 'inn' }) {
  if (tab !== 'inn') return null;
  if (!save) return lessons.enroll;
  const firstCase = save.activeCase === 'escort';
  if (report) return firstCase ? reportLesson(save) : null;
  if (!save.trip) return firstCase && !save.clues.length ? lessons.dispatch : null;
  if (!view) return null;
  if (view.phase === 'combat' || (view.phase === 'return' && view.afterCombat)) {
    if (firstFightAfterCrossing(save)) return view.combat ? combatLesson(view) : lessons.return;
  }
  if (!firstCase || save.clues.length || view.routeId !== firstRoute) return null;
  if (view.phase === 'combat') return combatLesson(view);
  if (view.phase === 'clue' && view.afterCombat) return { ...lessons.clue, title: '拦客退开，可以查案了' };
  return lessons[view.phase] || null;
}
