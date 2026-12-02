// IDs are persisted with each trip. Keep the observations independent of the verdict.
const theatreChapter = (id, name, place, description) => ({ id, name, place, description, scene: id });
export const THEATRE_CHAPTERS = [
  theatreChapter('theatre-stage', '一人两处', '春声戏楼', '第三声鼓响，临台的茶博士看见秋棠向台下行礼。后巷守门人却说，正是那一声鼓，他替秋棠推开了门。'),
  theatreChapter('theatre-backstage', '错了一拍', '后台鼓房', '春声班把换场写在鼓谱上。一处新添的歇拍只有半指宽；替角阿翎听见你问起它，先看了一眼门口。'),
  theatreChapter('theatre-alley', '散场之前', '桐油后巷', '昨夜后巷的灯亮过末锣，秋棠就在那儿失了踪。今晚衣车提早出城，同一扇小门下又透出了灯光。'),
];
const route = (id, chapterId, name, risk, description, enemy) => ({
  id, chapterId, name, risk, riskLabel: ['平稳', '小心', '险路'][risk], description, enemy, scene: chapterId,
});
export const THEATRE_ROUTES = [
  route('theatre-front-seat', 'theatre-stage', '头排茶座', 0, '坐回茶博士当时的位置，看清台口那一躬。', '拦台的护院'),
  route('theatre-side-door', 'theatre-stage', '夹道侧门', 0, '走一遍台口到后巷的窄道，找看门人对时。', '催场的管事'),
  route('theatre-prompt-desk', 'theatre-backstage', '提词小案', 0, '翻出排戏时留下的老鼓谱，看哪一笔墨迹最新。', '扣谱的领班'),
  route('theatre-drum-loft', 'theatre-backstage', '鼓架夹层', 1, '让鼓师敲回昨夜那一段，请当时上台的人听。', '看守鼓房的打手'),
  route('theatre-wardrobe-cart', 'theatre-alley', '后巷衣车', 0, '车夫换了一根过短的绑绳，去看看哪只衣箱没绑紧。', '截衣车的伙计'),
  route('theatre-guild-door', 'theatre-alley', '行会夜门', 1, '携衣车里的纸包去夜门，问清秋棠昨夜在等什么。', '拦门的账头'),
];
const choice = (id, label, hint, outcome, effect = {}) => ({ id, label, hint, outcome, ...effect });
const clue = (id, chapterId, routeId, name, hint, description, scene, choices) =>
  ({ id, chapterId, routeId, name, hint, description, scene, choices });
export const THEATRE_CLUES = [
  clue('patched-sleeve', 'theatre-stage', 'theatre-front-seat', '水袖上的三针', '找头排茶博士看戏单。',
    '谢幕的人左袖有三针青线，脸始终藏在扇后。戏衣账上记着同款水袖两套。',
    '茶博士把一碗冷茶挪到你的座位：“昨晚这儿没有人站着挡我。我认得那一躬。”舞台边挂着昨日的水袖。',
    [choice('view-from-stall', '从原座比一遍视线', '核对他真正看清的细节。', '你把扇举到昨夜的高度。茶博士迟疑片刻，收回了“看清整张脸”那一句，只肯画左袖的三针。', { xp: 3 }),
     choice('ask-needlewoman', '请针线娘认补针', '留下缝衣人的口述。', '针线娘用指腹摸过打结处。秋棠的衣服惯用白线，备衣先前划过一道口，她那天手边恰好只有青线。', { coins: 3 })]),
  clue('gate-token', 'theatre-stage', 'theatre-side-door', '夜门的半圆牌', '请守门人把门牌放回原处。',
    '铜牌缺了一小角。门房记着，交牌的人右腕有一道月牙形烫痕，左袖素白。',
    '老敖听见“认错人”三个字，拿钥匙的手抖起来。他把钥匙递给你，自己站回值夜的位置：“照那天的样子走一遍。”',
    [choice('hold-doorlamp', '重摆门灯照交牌的手', '细查腕上烫痕。', '门灯照到手腕，照不到拿扇的脸。老敖在纸上描出一道月牙，连烫疤中央的白点都记得。', { xp: 4 }),
     choice('compare-gate-time', '请台前后巷对敲第三鼓', '核准两地听见的时刻。', '你还在台口弯腰，守门人已经提起小灯。巷口听得见台上每一声鼓，夹道的脚程却足有四十步。', { coins: 3 })]),
  clue('altered-score', 'theatre-backstage', 'theatre-prompt-desk', '留白的鼓谱', '到提词案找一份没改过的谱。',
    '旧谱的三记鼓紧紧相连。演出用的谱，在第二、第三记间多了一个歇拍，旁边画着半开的月门。',
    '替角阿翎只把鼓谱翻开一道缝。门口有人催她去领罚，她用手背遮住谱边一个很小的“翎”字。',
    [choice('keep-standin-name', '收起谱边，替她隐去名字', '阿翎记得你的承诺，稍后肯当面开口。', '你用一张干净灯纸盖住署名。阿翎终于松手，说等大家走了，她愿意在鼓房等你。', { flag: 'standin-trust', xp: 3 }),
     choice('copy-cue', '只拓鼓点，请谱房看管原件', '留下可请行家复奏的公证谱。', '你让管谱的老秦在拓纸骑缝上按印。阿翎仍没报名字，老秦却把那条改动的横线拓得很清楚。', { flag: 'score-certified', coins: 3 })]),
  clue('felted-stick', 'theatre-backstage', 'theatre-drum-loft', '裹绒的鼓槌', '到鼓架旁听一遍三声鼓。',
    '一支鼓槌裹绒，一支裸木。两声实鼓后，绒槌轻点边框，随后才有第三声谢幕鼓。',
    '阿陶脱下鼓槌上的绒套，鼓框正好露出一小圈擦痕。“戏有戏的规矩。你要听，我就把那晚多出来的一下也敲给你。”',
    [choice('tap-old-score', '对着旧谱拍出三声', '让鼓师复现夹在其间的轻响。', '你连拍三下。阿陶摇头，把你的第三下推迟了一口气；在空出来的地方，绒槌只碰鼓框。台下的人压根听不见。', { xp: 3 }),
     choice('listen-with-standin', '请阿翎循声走一次换场', '你替她藏过名字，她愿意亲自指认。', '阿翎从帘里踏出半步。第二声她去接扇，绒槌响时她已站在台沿，第三声才弯腰。“姐姐那时能走到巷灯下。”', { requiresFlag: 'standin-trust', flag: 'standin-witness', xp: 5 }),
     choice('ask-scorekeeper', '请老秦照着公证谱复奏', '他能为这一拍留下署名证词。', '老秦照着自己按过印的拓本敲鼓，门房从帘后举灯，三次都在那一下轻点时举起。他把两人的名字都记上。', { requiresFlag: 'score-certified', flag: 'score-witness', xp: 5 })]),
  clue('wage-counterfoil', 'theatre-alley', 'theatre-wardrobe-cart', '带骑缝的工钱底联', '查衣箱下层的油纸包。',
    '七张底联各写着一项行当和几个月份，月数有长有短。边角都少了一小块，残着半轮圆印。',
    '衣车夹板下，青布包着七张底联。车夫说秋棠昨夜摸到封条就往后巷跑；她回来时仍拎着团扇，扇柄上却多缠了一张小纸票。',
    [choice('rub-wage-seals', '拓下七枚旧押', '分辨各人的押花和纸边的残印。', '掌灯、跑龙套、梳头，各自的押花一排拓出来。年纪最小的孩子还不会签字，蘸着印泥画了半颗枣。', { xp: 4 }),
     choice('wrap-wage-deeds', '用衣车的油布护住原联', '请车夫指认他熟悉的押花。', '车夫拆下自己的斗笠盖住布包，说那半颗枣是他孙女画的。第一次领工钱时，她还以为能拿糖。', { coins: 4 })]),
  clue('guild-receipt', 'theatre-alley', 'theatre-guild-door', '夜门灯下的存根', '到小门核对秋棠手里的纸票。',
    '昨夜留的七个工号就在存根上。秋棠带来的回执与衣车原联骑缝吻合，“领讫”的格子空着。',
    '行会亮起收契灯。秋棠把门让开，七个没领到工钱的人就在后院，有人想立刻喊众人来看，也有人握住了孩子的手。',
    [choice('read-in-foyer', '在戏楼前堂公开对账', '让七名工友当面对数，留下公开案卷。', '你把欠账逐笔念完，茶博士从头排走来，把桌凳搬成一排，请七个人依次坐下签领。', { endingId: 'open-payroll' }),
     choice('escort-to-guild', '护送工友去行会追薪', '先护好证人，由行会逐户追讨。', '你提灯送他们从后巷走。来领孩子的人没有报姓名，秋棠摸到那半颗枣，自己把门闩落好。', { endingId: 'quiet-witness' })]),
];
export const THEATRE_ENDINGS = [
  { id: 'open-payroll', name: '台前七把椅', description: '新戏开场，一排旧椅留给七个领薪人。秋棠把尾场的第三声鼓交给阿翎自己听，谢幕时不必再拿扇遮脸。' },
  { id: 'quiet-witness', name: '后巷长明灯', description: '七张领讫单陆续回到行会，第三张画了半颗枣。后巷小灯从此亮到最晚一个伙计收工，守门人再也不催人走快些。' },
];
const event = (id, chapterId, name, description, choices, requiresFlag) => ({
  id, chapterId, name, description, coins: 3, choices, ...(requiresFlag && {requiresFlag}),
});
const response = (approach, id, label, hint, outcome, effects) => ({ approach, ...choice(id, label, hint, outcome, effects) });
export const THEATRE_ENCOUNTERS = [
  event('dropped-stub', 'theatre-stage', '半张雨票', '雨把跑堂丫头芹妹手里的戏票冲成两半。她蹲在茶桌底下捡，一半是座号，一半上画着一把扫帚。', [
    response('aid', 'dry-ticket', '替她把票夹进干戏单', '留下认领的凭据。', '芹妹将座号的一半塞给你。她说，若有人拿着扫帚那半来寻，就让他认字。', {flag:'dry-ticket-stub',xp:3}),
    response('guile', 'trace-ink', '先认清浸开的票印', '记住旧售票处的图样。', '桃红印泥里藏着去年旧戏楼的一笔斜勾。卖票人认出旧章，把芹妹送回屋檐底下。', {xp:3}),
  ]),
  event('broom-seat', 'theatre-stage', '扫帚坐头排', '一个拄扫帚的老人举着缺角戏票。芹妹要给他找张正经凳子，他却指着你衣袋里那半张座号笑起来。', [
    response('aid','join-ticket','合票，请老人挑座','兑现芹妹托付的半张票。','两半合成一把小扫帚。老人坐了自己扫过二十年的头排，第一回有空把整折戏看完。',{xp:5}),
    response('guile','keep-seat','把头排座号拓给芹妹','替祖孙留下纪念。','芹妹按着座号描了一遍，又加了一只他漏画的簸箕。老人在廊下看戏，手里始终没再摸那柄扫帚。',{coins:4}),
  ], 'dry-ticket-stub'),
  event('cracked-cup', 'theatre-stage', '杯底一声响', '热茶一注，头排那只空杯就沿旧裂纹唱了一声。卖茶人以为柜下的猫在叫，给猫添了三回饭。', [
    response('guile','listen-to-cup','把两只杯子换位再听','查清声音的来处。','把杯子放到木托上，猫低头吃得安稳，那一声仍跟着裂杯走。茶博士给你留了个听鼓最清楚的座。',{edge:1,xp:2}),
    response('aid','patch-cup','用锡箍替他紧一紧杯','茶摊付你修杯钱。','一只小锡箍卡住裂口，他把新杯送给头排客，旧杯从此专给猫盛水。',{coins:4}),
  ]),
  event('rattle-box','theatre-backstage','铃箱漏了一声','小鼓徒用一串铜铃练歇拍，数到第五个总少一响。他慌着去赶场，把铃箱也倒扣在了地上。',[
    response('aid','fix-bell','替他找失声的铃舌','鼓徒会记得这一份耐心。','你从箱缝摸出一粒铜豆。鼓徒用红线系回铃舌，约你下回听他独自试拍。',{flag:'bell-pupil',xp:3}),
    response('duel','hold-prop-room','护住道具，让他先登台','要顶住催场人的推挤。','你把歪倒的鼓架扶正。鼓徒来得及打出开场的三拍，掌事人的衣袖却已卷到肘上。',{edge:2}),
  ]),
  event('five-bells','theatre-backstage','第五只铜铃','五只铃排在门槛上。鼓徒给每只系了不同的结：“你站远点。上次欠你的最后一声，这回准能听见。”',[
    response('guile','hear-five','闭眼分别认五声','试试幕布后也能听出哪只铃。','你听出最末一声往后偏半拍。他脸红着承认，那只铃其实系在腰带上；他想让你也听见他谢幕。',{xp:5}),
    response('aid','lend-bells','陪他合一次开场','把独自练过的拍子用在台上。','你替他接住前四声，最后一声由他自己扬起。灶房里择菜的人也跟着拍响了案板。',{coins:4}),
  ],'bell-pupil'),
  event('wandering-mask','theatre-backstage','一张走错棚的脸','武丑的黑脸谱挂在花旦衣架上，两个衣箱吵着要扣对方的钱。窗下有一串沾墨的猫脚印。',[
    response('guile','trace-mask','顺爪印找到晾衣绳','把走错棚的来龙去脉讲清。','野猫踩松绳结，衣架掉头，脸谱从来没出过这间屋。两个柜头各赔一碟小鱼。',{xp:4}),
    response('aid','sort-cases','替两箱清点服饰','用脚力换一份酬谢。','你把黑脸谱送到武丑跟前。他举到脸上一试，顺手抹去猫留给包公的三根胡须。',{coins:3}),
  ]),
  event('night-oil','theatre-alley','少了一寸的灯芯','卖灯油的青嫂将灯挂得比旁人低。她想让散戏的梳头娘走稳些，可今夜灯芯只剩一寸。',[
    response('aid','lend-wick','分她半截备用灯芯','留下后巷的一盏灯。','她把新灯芯挑亮，约你改日看巷口亮到第几扇窗。',{flag:'late-lamp',xp:3}),
    response('guile','set-reflector','用旧铜盘把灯光引远','观察小巷拐弯处的脚步。','一道光绕过衣车落上墙根，湿砖上的草鞋印露了出来。',{xp:3,edge:1}),
  ]),
  event('seven-lamps','theatre-alley','巷里第七盏灯','青嫂举起油壶，墙后依次亮起六盏小灯。她把第七盏递给你：“那一寸灯芯，够点到回家的门。”',[
    response('aid','light-last','送灯到最后一户','陪梳头娘走完夜路。','最末一扇窗里，梳头娘举起正在学步的女儿，让她的小手点了点窗纸上的灯影。',{xp:5}),
    response('guile','copy-lamp-map','把亮灯人家记进行路图','让后来者能找到借灯的门。','七个墨点连成一条弯弯的线。青嫂把行路图挂在后门，小工回家已用不着结伴等人。',{coins:4}),
  ],'late-lamp'),
  event('squeaky-wheel','theatre-alley','车轮报更','衣车一转，木轴便吱呀一声。更夫听烦了，追着车夫要他的梆子钱。',[
    response('aid','oil-wheel','替衣车润轴','挣一份推车工钱。','你往轴眼点了三滴桐油。车安静下来，更夫才听到自己那面破锣也在漏音。',{coins:4}),
    response('duel','defend-cart','替车夫拦下讨钱人','护车交手，先看清对手。','有人趁争吵想拖走衣箱。你按住木轮，让更夫照清来人的脸。',{edge:2}),
  ]),
];
