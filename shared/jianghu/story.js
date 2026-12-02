export const TECHNIQUES = [
  { id: 'willow', name: '拂柳穿帘', description: '剑从袖下递出，取对手横刀未稳的一瞬。青萍弟子讲究用身法抢先。' },
  { id: 'swallow', name: '燕子回身', description: '蓄足劲后贴着对方刀背转身，回手再补一剑。' },
  { id: 'split', name: '分水刀', description: '刀背贴住对手的兵刃向外一拨，刀锋就有了落处。' },
  { id: 'thunder', name: '滚雷破架', description: '将先前留在后脚的劲送进双臂，一刀劈开架势。' },
  { id: 'bridge', name: '铁桥拦江', description: '前臂搭住对方手肘，沉肩卸劲，守稳了才好还招。' },
  { id: 'tiger', name: '伏虎回山', description: '迎住来势，蓄劲从肋下递出一拳，借对方的力还给他。' },
];

export const SECTS = [
  { id: 'sword', name: '青萍剑馆', identity: '剑馆弟子', description: '跟师父替渡口人家看了三年船。你记得哪一道剑痕，是在摇晃的甲板上留下的。', techniqueIds: ['willow', 'swallow'], starter: 'reed-sword', stats: { hp: 42, attack: 9, guard: 4, speed: 12 } },
  { id: 'blade', name: '长风镖局', identity: '随镖趟子手', description: '你的第一趟独镖，就是把这封迟了三日的平安信交给总镖头。封皮上的暗记却写反了。', techniqueIds: ['split', 'thunder'], starter: 'escort-blade', stats: { hp: 48, attack: 13, guard: 5, speed: 6 } },
  { id: 'fist', name: '伏虎拳社', identity: '搭手拳师', description: '拳社的徒弟在码头扛货。有个一向守时的脚夫没来练功，只托人捎来一只湿透的草鞋。', techniqueIds: ['bridge', 'tiger'], starter: 'hemp-wrap', stats: { hp: 54, attack: 8, guard: 9, speed: 7 } },
];

export const CHAPTERS = [
  { id: 'ferry', name: '芦渡失镖', place: '芦渡镇', description: '镇上的米店已把最后一斗陈米倒进粥锅。昨晚该到的一船赈冬银，有人亲眼见它靠岸，渡簿上却连个船号都找不到。' },
  { id: 'bamboo', name: '竹岭追踪', place: '青竹岭', description: '山下人人说镖师卷银跑了。竹岭茶棚里，那人的茶还没凉，碗沿上落着一点来不及擦净的血。' },
  { id: 'snow', name: '雪庄对证', place: '照雪山庄', description: '银车进了照雪山庄，庄主却亲自派人到渡口买粮。要问他为何一面截银、一面救急，得先翻出三年前那本冬账。' },
];

const route = (id, chapterId, name, risk, description, enemy) => ({
  id, chapterId, name, risk, riskLabel: ['平稳', '小心', '险路'][risk], description, enemy,
});
export const ROUTES = [
  route('first-crossing', 'ferry', '初访芦渡', 0, '沿石阶走到最后一只乌篷船，找守夜的老船夫。', '码头拦客'),
  route('ferry-market', 'ferry', '渡口茶市', 0, '走访茶棚与过秤房，翻找昨夜留下的买卖凭证。', '看秤的伙计'),
  route('reed-channel', 'ferry', '芦花水汊', 1, '沿支流查看搁浅的平底船，追查货箱上岸的去向。', '押船打手'),
  route('bamboo-teahouse', 'bamboo', '竹岭茶棚', 0, '听往来脚夫说话，查问半途失散的镖师。', '蒙面望风客'),
  route('ridge-track', 'bamboo', '背风镖道', 1, '绕上山梁查看刀痕和车辙，循旧标记寻找失踪者。', '守隘刀客'),
  route('snow-arcade', 'snow', '庄前灯廊', 1, '跟随送炭人进侧门，找出照雪山庄往年的赈银旧账。', '巡庄护院'),
  route('snow-court', 'snow', '听雪中庭', 2, '带齐证物穿过风雪，去庄主面前请他把旧案说清楚。', '庄主沈照庭'),
];

export const ENDINGS = [
  { id: 'public-ledger', name: '灯下公簿', description: '你把原簿摊在公堂门外，请每户当面核名。沈照庭交出私印受审，县仓次日按新册放粮。春耕时，你看见渡口墙上还钉着那本副册，被油手翻得黑亮。' },
  { id: 'open-granary', name: '先开仓门', description: '你请庄主先交库钥，镖师带人摸黑运粮。雪又落了一夜，灶里的粥没有断过。三日后开审，船夫带着盖满领粮指印的麻袋布，把沈照庭送上了堂。' },
  { id: 'winter-pact', name: '一纸冬契', description: '你让镖局、渡户和山庄各执一份偿银契，以山庄茶田作抵。第一季春茶过秤时，老船夫的女儿已能自己念出每一户的份额。沈照庭坐在秤边，逐笔销账。' },
];

const decision = (id, label, hint, outcome, effects = {}) => ({ id, label, hint, outcome, ...effects });
const clue = (id, chapterId, routeId, name, hint, description, scene, choices) =>
  ({ id, chapterId, routeId, name, hint, description, scene, choices });

export const CLUES = [
  clue('charred-seal', 'ferry', 'first-crossing', '半枚焦镖印', '去渡口等收夜篙的船夫。',
    '昨夜镖船确实靠过岸。箱盖都开着，船头却压得很低。老船夫交给你半枚烫黑的镖印，另一半还在人手里。',
    '船夫刚捞起一只焦木箱。见你来，他把一枚铜印攥进袖口。“说了实话，我女儿还怎么在这码头讨生活？”绳上的湿泥正往水里掉。',
    [decision('cover-name', '答应隐去女儿的名字', '先听目击者说话，增长阅历。', '你把笔搁下。船夫这才说女儿替镖船牵过缆，船身比平日吃水深一尺。那枚烫黑的残印被他包进一块干布，递到了你手里。', { xp: 3 }),
     decision('check-mooring', '沿缆绳核对水痕', '留下一份能复核的物证，获得查案赏钱。', '你用船篙量出两道水线，还从绳结里解出一小片铅皮。船夫认出镖局的封记，将同一花纹的半枚铜印给你作比。', { coins: 3 })]),
  clue('weight-slip', 'ferry', 'ferry-market', '两张秤单', '去过秤房查昨日的秤单。',
    '同一车银箱留下两张分量不同的秤单。车轻了，船却沉了。有人在船底压了河砂，银箱半路就换上了陆车。',
    '秤房伙计把两张同号秤单夹进火钳，手抖了一下。“我爹挂在梁上的秤，从不短斤两。”门外正有人催他封炉。',
    [decision('read-rubbing', '取炉灰拓下两联', '弄懂被刮过的数字，增长阅历。', '你把灰拍进划痕，两个被刮掉的“砂”字浮出来。伙计终于承认，第二回上秤的本就是一车河砂。', { xp: 4 }),
     decision('weigh-witness', '请伙计当众复秤', '让摊主留下签押，领秤房的谢钱。', '码头摊主轮番把各家的砝码拿来，秤杆一丝不差。伙计在两张秤单上按了手印，请你把锅从他爹身上摘下。', { coins: 4 })]),
  clue('axle-mark', 'ferry', 'reed-channel', '芦泥里的车辙', '沿芦花水汊追查接货的车。',
    '水汊的泥路上一深一浅，有一只车轮少了根辐条。车辙越过芦滩，一直向青竹岭去。',
    '夜潮已经漫过第一道车印。泥里卡着半截断辐，坡上的老修车匠却一见你就想关窗。',
    [decision('make-cast', '趁潮水未到拓下轮印', '自行辨别车迹，增长阅历。', '你按着轮印走出九步，第十步总比前一脚深。一支缺掉辐条的轮子，把整辆车卖给了泥路。', { xp: 3 }),
     decision('mend-wheel', '拿断辐去问修车匠', '替他修好门栓，收下工钱和证词。', '老人隔着门把另一截断辐递出来。接缝严丝合扣。他说车主怕人认出车号，修好后连夜赶上了青竹岭。', { coins: 3 })]),
  clue('tea-token', 'bamboo', 'bamboo-teahouse', '六只茶碗', '找茶棚掌柜打听镖队的座次。',
    '六个客人只走了五个。第六只碗底留着求援的暗记，押镖人很可能还活着。',
    '掌柜桂娘每天收摊都把碗倒扣，唯独灶旁那只口朝上。“一个喝茶的人还没结账。”碗底有三道指甲新划的痕。',
    [decision('wash-bowl', '坐下替桂娘洗碗', '替掌柜挡开盯梢人，听她把话说完。', '你洗完一摞茶碗，门外的草鞋终于走远。桂娘把第六只碗推来，里头三道痕跟镖局的求援记号一模一样。', { xp: 4 }),
     decision('check-seats', '按镖队座次摆回六碗', '现场复原离席的顺序，清点遗物领赏。', '你把六只碗摆回旧水圈，只有角落那只留下一个干净的指印。有人流着血喝完了茶，又被桂娘从后门扶走。', { coins: 4 })]),
  clue('false-raid', 'bamboo', 'ridge-track', '逆向的刀痕', '到背风镖道核对所谓的劫镖现场。',
    '刀痕全向内收，土里也没有银箱落地的砸印。所谓山匪劫镖，是事后布给人看的。',
    '岭口三根毛竹被砍断，匪旗挑得很高。一名看山人执意要你摸摸地上的血：“是热的，我昨夜摸过。”',
    [decision('test-cut', '站进包围圈试演一遍', '从刀路找破绽，增长阅历。', '你用干枝比了三次才发现，顺着那些刀口根本站不到路边。砍竹的人当时站在车里，专把断面露给过客。', { xp: 4 }),
     decision('follow-dye', '追查染红草绳的来处', '循脚印找到遗落的赃款。', '血点底下的泥是干的，浸红草绳用的是屠户的猪血。岭后浅坑埋着空皮囊和几枚没分完的脚钱。', { coins: 5 })]),
  clue('escort-word', 'bamboo', 'bamboo-teahouse', '押镖人的证词', '循茶碗上的暗记回茶棚接人。',
    '押镖人陆槐认出取走银箱的是庄主的私车。他提到三年前的赈灾旧簿，请你读过再去问罪。',
    '桂娘移开灶砖，里面的人已经能扶墙站起。陆槐在砖上写了个“沈”字，又拿袖子擦掉。“我弟弟也吃过沈家的赈粮。”',
    [decision('carry-oath', '让陆槐照自己的话作证', '让证人亲笔留名，增长阅历。', '你把纸移到他没受伤的左手旁。他歪歪扭扭写下车帘的颜色、车主的私押，末了另添一句：“旧年欠了多少，我愿当面问。”', { xp: 5 }),
     decision('seal-deposition', '用镖局封套护送证词', '保住原件并结清护送酬金。', '你请桂娘和脚夫各压一道指纹，封套随后缝进外衣夹层。陆槐从枕下摸出半吊镖银，算作这封信的脚钱。', { coins: 5 })]),
  clue('relief-book', 'snow', 'snow-arcade', '旧年赈冬簿', '从庄前灯廊找账房的副本。',
    '旧簿上，早已迁走的人家仍年年领银。原来山庄一直挪新银填旧账，这一回连芦渡的冬粮也填了进去。',
    '老账房将两箱簿册放在灯下：“一箱是县里查过的，一箱是灶房买米的。你从哪一页读起？”他身后挂着三年前的冰凌图。',
    [decision('kitchen-book', '对照灶房每日用米', '从一碗粥追出亏空，增长阅历。', '县簿上那天有四百人领银，灶房却只煮了六十人的米。你翻到月底，每日的差数都进了同一个从未开灶的村。', { xp: 5 }),
     decision('trace-address', '按住址核对领银手印', '查回错发的赈粮，领账房酬金。', '你拿起冰凌图，图上的北坡三年前就已封村。此后年年替北坡按手印的人，连拇指上那道旧疤也不曾换过。', { coins: 5 })]),
  clue('broken-tally', 'snow', 'snow-arcade', '合拢的镖印', '回灯廊请老账房核印。',
    '账房取出的半印与你的镖印正好吻合。押运签字补盖在断口之后，庄主私押越过两侧接缝。',
    '老账房从案脚取出一个香囊。里头的铜印缺了半边。“它本该跟我儿子的牌位放在一处。要作证，你得告诉我怎么用。”',
    [decision('press-rubbing', '当面合印，只取拓本', '留住老人的念想，也留住证词。', '你将两半残印合在灯纸上，接缝恰好穿过沈家的私押。老人把印放回香囊，咬破手指在拓本上署了名。', { xp: 5 }),
     decision('seal-evidence', '请账房亲自封存原印', '收齐证物，领查案赏钱。', '老账房沿断口缠了三圈细线，自己提灯跟你走进中庭。他说，这回要让儿子的名字也进那本总账。', { coins: 5 })]),
  clue('last-testimony', 'snow', 'snow-court', '雪落案结', '带旧簿与合印赴中庭对证。',
    '沈照庭承认用赈银填补旧亏，再让人布下假劫案。镖印、秤单与押镖人的口供在中庭一一吻合。',
    '沈照庭把私印放在雪地里。外院传来空锅相碰的声音，县里的差役也已经到了。案卷、库钥和山庄地契，三样东西摊在你面前。',
    [decision('present-ledger', '把原簿交给公堂', '公开全案，逐户核名。', '你先请差役把堂案抬到院外，让等粮的人也能看见。陆槐扶着伤臂，第一个报出自己的名字。', { endingId: 'public-ledger' }),
     decision('turn-key', '先开仓，把粮送下山', '把粮送进灶里，再带人过堂。', '你把钥匙交给桂娘。第一车米出门时，沈照庭正往轭木上套绳。他坚持自己把车拉到河边。', { endingId: 'open-granary' }),
     decision('witness-deed', '立联保契，以茶田偿银', '请三方见证，用来年春茶补清旧款。', '你请镖局、渡户和庄主分坐三桌。等三个朱印落齐，老船夫才肯放下量地的麻绳。', { endingId: 'winter-pact' })]),
];

export const SECT_STORIES = [
  { id: 'sword-teacher', sectId: 'sword', name: '师姐的一剑', description: '茶棚后门那道竹痕，是师姐许翘教你的收剑式。她用左手给你倒茶，右腕还缠着布。那晚她一剑挑开车帘，看见里面叠着山庄冬衣。她把当时勾下的那颗盘扣放到你手边。' },
  { id: 'blade-code', sectId: 'blade', name: '反写的平安信', description: '灶墙后有人念长风趟子，你接上收尾那声“回”。陆槐这才承认，封皮的暗记是他故意反写的。真镖若能平安回堂，这个字该顺着写。你初次出师那封信，原来是一封求救信。' },
  { id: 'fist-apprentice', sectId: 'fist', name: '迟到的脚夫', description: '守后门的是拳社的阿石。他把草鞋脱下来跟你带的那只拼成一双。那晚他拿你教的搭手法背伤者过岭，每滑一步都要对自己说一遍“站稳”。你让他演一遍，这次他站住了。' },
];

export { ENCOUNTERS } from './encounters.js';
