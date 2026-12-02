export { THEATRE_CHAPTERS, THEATRE_ROUTES, THEATRE_CLUES, THEATRE_ENDINGS, THEATRE_ENCOUNTERS } from './theatre-story.js';

const observation = (name, text) => ({ name, text });
const answer = (id, label, feedback, correct = false) => ({ id, label, feedback, correct });
const proof = (id, caseId, chapterId, clueId, routeId, name, illustration, question, observations, testimony, hint, conclusion, answers) =>
  ({ id, caseId, chapterId, clueId, routeId, name, image: '/assets/jianghu/evidence-' + illustration + '.webp',
    question, observations, testimony, hint, conclusion, answers });

export const PROOFS = [
  proof('silver-on-land', 'escort', 'ferry', 'axle-mark', 'reed-channel', '银箱从哪里走？', 'ferry',
    '船吃水深了，秤单上的银箱却轻了。昨夜离开水汊的是什么？',
    [observation('两张秤单', '同号同日，过午的车重比清早少。午后的单角夹着几粒混有螺壳的河砂。'),
     observation('缺辐车印', '一道车印每转一圈便向右沉一寸，从栈桥向竹岭延伸，远离水面。')],
    '船工说：“早水到午水，我一直系着同一个缆桩。吃水线是低了一掌，可我一篙也没撑过。”',
    '先看船缆，没换桩说明船没走。再看秤单里的河砂和朝山里去的重车印：留在船上的是砂，银该在陆路上。', '船留在桩边，用河砂压出载银的吃水。银箱换上了缺辐的车，走的是竹岭陆路。',
    [answer('silver-cart','银走陆路，河砂压船','秤单说明换了货，向山里去的车痕交代了银箱的去向。',true),
     answer('silver-vessel','银箱随沉重的船出河','船工守着同一个桩，缆下也没有拖动的勒痕。船变重不等于开过船。'),
     answer('silver-bottom','银箱沉在栈桥正下方','螺壳河砂能解释吃水，这个说法却解释不了缺辐重车为何正从栈桥往山里走。')]),
  proof('staged-raid','escort','bamboo','escort-word','bamboo-teahouse','刀痕是何时留下的？','bamboo',
    '山道上有血色、有刀印。什么经过能同时解释绳面和押镖人的记忆？',
    [observation('逆向的刀痕','刀痕从圈内划向圈外；被划开的旧绳纤维是白的，绳面才染着红色。'),
     observation('伤者的手记','陆槐记得先被扶上车，后听见背风处干净、隔得很开的六声敲击。')],
    '陆槐说：“要真在抢银，怎么有人一声一声数给我听？数到六，他们才叫我别回头。”',
    '绳面红、切口白，说明先染后砍；陆槐上车后才听到六响。合在一起，刀痕应是银车离开后补上的。', '银车先撤走，留下的人向外补砍绳圈，在原处造出被围劫的模样。',
    [answer('raid-after','银车离开后补做了劫案现场','绳子先着色后挨刀，陆槐在车上听到的六响也在转运之后。',true),
     answer('raiders-outside','山匪由外往内一拥而上','刀锋起处在绳圈以内，刀口方向和外人冲进来的说法相反。'),
     answer('escort-fled','陆槐独自劫车逃走','陆槐离开后还有人留在绳圈里补砍。一个人无法在两处同时留下这两组痕迹。')]),
  proof('who-signed','escort','snow','last-testimony','snow-court','谁有权调动这批银？','snow',
    '三年前的缺口与新镖的交割单上，哪一道笔迹把两笔银连在一起？',
    [observation('旧年赈冬簿','北坡已封村，簿上却连续三冬有人替它领银。灶房的米数与领银人数也对不上。'),
     observation('横跨断口的私押','两半镖印的断口吻合；交割单补盖的印横跨接缝，旁边压着沈照庭的私押。')],
    '老账房说：“栈户能盖到货章。要拿庄里的银去补旧账，最后这一押，连我也不能替他写。”',
    '旧簿里有空领的银子，再看新镖补印旁的私押。账房说只有沈照庭能写这一押，两笔银就在他手里碰了头。','沈照庭在新镖上亲自补押，挪银填三年前的亏空，再叫人布下劫案。',
    [answer('lord-signed','庄主私押，把新银挪去填旧账','两本账的缺口与合印上的私押都落在沈照庭名下。',true),
     answer('boatman-signed','船工私留一部分新镖','船工摸得到缆桩，碰不到山庄私押，也改不了三年前的赈冬簿。'),
     answer('escort-alone','押镖人独自改了旧簿','镖局可以记交货，却不能替庄主在私押上补盖完整镖印。')]),
  proof('two-bows','theatre','theatre-stage','gate-token','theatre-side-door','台前后巷，两处何以同真？','stage',
    '鼓声传到夹道只是一瞬，走完却要四十步。哪句话能让两名证人的叙述同时成立？',
    [observation('青线水袖','台口那件袖口缝着三针青线，是备衣。谢幕者用团扇遮到了鼻尖。'),
     observation('缺角夜牌','侧灯正照见交牌人的右腕，有一道月牙烫痕。秋棠去年打翻戏炉，留下的正是这道疤。')],
    '老敖说：“门灯照不透扇子；可她伸手交牌时，我看见疤中间那颗白点。”',
    '台上扇子遮脸，三针青线只能认出备衣。后巷人看清了秋棠的腕疤。把秋棠放在巷口，台上就该是替她行礼的人。','后巷交牌的是秋棠。台上有人穿备衣代她行礼，两个证人都看见了实事。',
    [answer('double-costume','台上有人代礼，秋棠亲自出了侧门','青线属于备衣，烫痕跟着本人。两处并不需要同一个人。',true),
     answer('double-run','秋棠听鼓后跑完夹道再登台','第三鼓时台前仍在谢幕，四十步不能挤在同一声鼓里。'),
     answer('double-token','守门人只认牌，误认拿牌人','老敖说清了右腕月牙疤里的白点，门牌不是他唯一认人的东西。')]),
  proof('silent-beat','theatre','theatre-backstage','felted-stick','theatre-drum-loft','换角发生在哪一拍？','backstage',
    '要让台下听见三声，让两个人从幕帘两侧各走一步，该把交扇放在哪里？',
    [observation('新旧鼓谱','第二记实鼓后加了一段歇拍，第三记沿用原谱的谢幕记号。'),
     observation('鼓框擦痕','绒槌触框只有贴近幕后的演员能听见，前排茶桌收不到这声轻点。')],
    '鼓师阿陶说：“叫她接扇的那一下，楼上没一个茶客回头。等他们回头，扇早换了手。”',
    '先敲第二声，看谱上的空拍；这时绒槌点框，幕里才听得见，正好用来交扇换位。台下听到的第三声已经是谢幕。','第二声后秋棠交扇离场，绒槌轻点让阿翎上台，第三声才给台下的观众。',
    [answer('beat-change','二鼓交扇，轻点接位，三鼓谢幕','旧谱只记得观众听见的部分，新歇拍正好容下后台的换位。',true),
     answer('beat-last','第三声后交扇，回头再谢幕','此时门房已经从秋棠手里接了牌。等到第三声才交扇就来不及。'),
     answer('beat-early','开戏前就一直由阿翎代演','开戏旧谱没有歇拍；两份谱的差异正在第二、第三声之间。')]),
  proof('deeds-before-curtain','theatre','theatre-alley','guild-receipt','theatre-guild-door','秋棠为什么赶去后巷？','alley',
    '七张底联都有押花，却没填领款人；存根上也没有押货价。秋棠这趟究竟想做什么？',
    [observation('七张欠薪底联','数目各不相同，分别写着艺工、月份与欠薪。七张的纸角仍是一整条骑缝。'),
     observation('夜门存根','右上角的号码与底联连在一起，纸边残印刚好接圆。“收件”小格里有墨点，“领讫”格里看不到签字。')],
    '守门师傅说：“末锣一响就封柜。接了纸，我在小格点一点；支了钱，得让拿走钱的人亲自画押。”',
    '对合骑缝，确认号码属于七名欠薪人。再看收件格有点、领讫格无押：秋棠要留下追薪的证据，并没来领钱。','秋棠借换场赶到夜门，是要替七人把欠薪底契存案。头一晚只抢得七个号码，今夜终于能赶在衣车出城前把原联补齐。',
    [answer('deeds-deposit','赶在封柜前给欠薪底契留案','收契存根留住追讨工钱的凭证。七名伙计一个都还没领讫。',true),
     answer('deeds-take','冒用七个人的名字独自领走工钱','领讫格空着，七张底联上也没有代领签押。拿到存根不能支钱。'),
     answer('deeds-sell','把戏衣抵卖给行会换路费','票据上没有衣箱件数和押价，逐行写的是七人的工号与月份。')]),
];

// These lines are only used on new trips. Historical reports keep their wording.
export const CLUE_OBSERVATIONS = {
  'charred-seal': { description: '断开的镖印一角烧黑了。守夜的船缆没换桩，船舷上却留着两道不一样高的水线。',
    outcomes: {'cover-name':'船夫把半印递给你，将女儿那一行折到供纸背面。供上只留下缆绳和两道水线。','check-mooring':'你在桩上用炭条标出两道水痕。绳结的贝壳从头到尾朝着同一个方向。'} },
  'weight-slip': { description:'两张同号秤单写在同一天，午后那张轻了几百斤。秤砣凹槽里塞着碎螺壳。',
    outcomes:{'read-rubbing':'灰粉填进刮去的两道墨笔，一横一撇看起来像个“砂”字。你把拓纸夹进两张秤单之间。','weigh-witness':'两组砝码挂上老秤都一丝不差。伙计按了手印，把午后那一联交给你。'} },
  'axle-mark': { description:'泥里有一道一深一浅的车印，右边每转一圈多出一道短线。坡下搁着断辐，车印朝山里去。',
    outcomes:{'make-cast':'你在潮水吞没车印前拓下完整一圈，用箭头记清轮印向竹岭的走向。','mend-wheel':'两截断辐的缺口严丝合缝。修车匠拿铅锤量了量，靠窗一边的轮缘果然重了半斤。'} },
  'tea-token': { description:'六只茶碗中，一只空碗始终朝上。碗底三道指甲痕，摸过去还带着毛边。',
    outcomes:{'wash-bowl':'碗洗净了，那三道痕仍在。桂娘没有收走这只碗，灶上还给它的主人留了一盏姜汤。','check-seats':'第六个座位恰好背对窗。你坐下伸手弯三次指节，指尖都能落在被碗沿遮住的地方。'} },
  'false-raid': { description:'一段红绳截面发白，几道刀痕由绳圈内向圈外斜出。旁边灌木的细梢完整。',
    outcomes:{'test-cut':'你沿刀槽比过一次，挥刀的人必须站在绳圈里面，刀锋才能沿旧痕穿出去。','follow-dye':'溪上染缸的茜草汁，干后的颜色与草绳相同；新劈开的绳芯和白麻一样干净。'} },
  'escort-word': { description:'陆槐在车板上听到六声敲击，每声之间都容得下一口气。他请你将先后顺序记得准些。',
    outcomes:{'carry-oath':'陆槐自己口述先上车、再闻敲击的经过，写完第六声，他签上手押。','seal-deposition':'你请桂娘和车夫在供纸两边各按一印，封好的纸上记着那六声干响的次序。'} },
  'relief-book': { description:'账上有个三年前便已封住的村子，连续三年有人替全村按印。灶房的生火簿里没有它的名字。',
    outcomes:{'kitchen-book':'灶房簿记六十人份米，当日县簿列了四百人。你把两页平码，标好相同的日期。','trace-address':'你将北坡的冰凌图铺到领银簿边，那村早已封路。三年的手印都带着同一道疤。'} },
  'broken-tally': { description:'新镖的补印横跨两半旧镖印的接缝，旁边紧压着沈家的私押。断口上积着不同深浅的朱砂。',
    outcomes:{'press-rubbing':'你留下完整印纹，骑缝位置清清楚楚，老人的香囊照旧回到颈间。','seal-evidence':'两半残印在众人面前穿上线。老账房封口后，把新簿上那道私押也圈了出来。'} },
  'last-testimony': { description:'院中铺着县簿、残印与交割单。沈照庭把钥匙放在石案上，等你指出该由谁应这一笔。',
    outcomes:{'present-ledger':'你请差役把案桌搬到庭外，将领银簿翻到北坡那一页，请渡户逐家报名字。','turn-key':'你把钥匙交给桂娘。第一车粮过门，沈照庭套好辕绳，走在车头。','witness-deed':'你请三方画押，把茶田界绳一道道量清。老船夫在佃户的名字后才肯按手印。'} },
};

const sceneChoice = (id, label, hint, outcome, effects = {}) => ({ id, label, hint, outcome, ...effects });
const epilogue = (id, endingId, routeId, name, description, scenes) => ({ id, caseId:'escort', endingId, routeId, name, description, scenes });
export const EPILOGUES = [
  epilogue('rollcall-after-rain','public-ledger','ferry-market','名册多出的一家','公堂前多了一家领银人，卖饼婆婆却将属于自己的那一份推了回去。',[
    {name:'一门两姓',text:'谢家母子报在两户名下，里正拿起朱笔，要把小的那个名字划掉。孩子攥着一把断柄油纸伞，把“冬”字也挤在了姓氏旁。',choices:[
      sceneChoice('check-pot-marks','翻当日的粥棚领碗记','用生活痕迹核对人名。','两只碗的缺口画在同一页。两姓原是一家收养的遗孤，没有人领过两份米。'),
      sceneChoice('ask-at-door','去两处门牌逐家询问','给署名人一次亲自作证的机会。','两扇不同姓氏的门牌背靠同一口灶。孩子去年过继给姨母，名册却迟了一年。'),
      sceneChoice('ask-fish-child','请鱼灯边的孩子认乳名','当初替周槐留下的名单还在。','孩子拿半条纸鱼盖住两个姓，露出的乳名都是“冬冬”。周槐愿意在公簿旁签字。',{requiresFlag:'fish-tail'}),
    ]},
    {name:'朱笔落在哪一栏',text:'账头终于翻出底册。冒领的是当年经手报账的人，签押和他自己的领钱簿一模一样。小冬等你把笔落下。',choices:[
      sceneChoice('rollcall-public','公示两道相同签押','按押追讨冒领的银子。','里正将签押贴在茶市门口。小冬拿到补发的米，先抓了一把撒给伞下的鸡。'),
      sceneChoice('rollcall-correct','请两家长辈一同更册','另附追银条，给孩子留一个完整名字。','册上两行并作一行，追回的银子仍照旧另记。小冬把刚学会写的“冬”字补正，没再添第二个姓。'),
    ]},
  ]),
  epilogue('first-winter-cart','open-granary','reed-channel','送第一车冬粮','第一车冬粮到了水汊，路却被连夜的涨水分成两股。桂娘要你选个办法过河。',[
    {name:'水没过了车轴',text:'北岸的老人已架好炊锅，粮袋的最下一层正被河水洇湿。桥面仅剩两条勉强并排的木板。',choices:[
      sceneChoice('grain-ferry','先用小船渡人，再渡米','保住过河的人手。','你把两岸孩子先送去高处，船工空出两条浅船，每船只装六袋米。'),
      sceneChoice('grain-planks','拆车辕，加固两条桥板','让粮车分袋过桥。','你从车上拆下轭木横在桥脚，桂娘数着步子领人，一次过一袋。'),
      sceneChoice('grain-guide','请小满领你走回水湾','你曾从湿篷布里救出他。','小满先用短篙探过河心，手一扬便让粮船转进回水。船头的米袋上连水星都没溅。',{requiresFlag:'water-guide'}),
    ]},
    {name:'开哪一口锅',text:'米袋上岸，河边先后摆起两口锅。一边排着庄里的人，另一边是没在冬簿上留下姓名的流民。桂娘把第一只木勺交给你。',choices:[
      sceneChoice('serve-by-bowl','拣小碗，先让孩子和老人吃热的','优先开小锅。','桂娘临时拆下门板添柴。第一锅稀粥盛到最后，又有人搬来半袋自家的豆子。'),
      sceneChoice('serve-by-family','两队交错，逐户轮一勺','让等候的人一起报数。','两条队排成了一条弯弯的线。数到末尾，最先领到的那家已经折回来洗起空碗。'),
    ]},
  ]),
  epilogue('tea-field-boundaries','winter-pact','bamboo-teahouse','茶田里量一根绳','三方都签了契，茶农却在清晨送来一丈短绳。头一垄茶，到底算庄里的还是佃户的？',[
    {name:'界石少了半尺',text:'契上写到老松为界，山风刮倒了松树。争执的人各拉着量绳的一头，茶花在鞋尖下一朵朵掉。',choices:[
      sceneChoice('find-old-root','沿土坡找老根的原坑','由地形复原界线。','盘根撑裂的旧石还在。你从旧坑引线，界绳穿过第一垄茶正中。'),
      sceneChoice('hear-pickers','请两坡采茶人各走一遍','用摘春茶的老路作旁证。','两边人背着空篓走到同一道坎，青苔薄得能见石纹。几十年的脚步认的是这条界。'),
      sceneChoice('field-red-string','请认红绳的旧识作见证','卖饼婆婆替两坡送过春茶饭。','婆婆解下红绳系在她歇担的旧石上。十几个采茶人都认得这根绳和那块吃饭石。',{requiresFlag:'red-thread'}),
    ]},
    {name:'给采茶的人留一行',text:'庄里同意按旧界重画。佃户指着短绳说，地势折角荒着也是荒着，能否留一小垄，给每年头回来帮工的人？',choices:[
      sceneChoice('field-common','把折角记作新工共采','三方各留一份拓契。','春头最嫩的芽装进三只小篓。新来的人不必借银买工具，便能采满自己第一捧茶。'),
      sceneChoice('field-rent','照旧界收成，减头三天佃租','让帮工按工签领当天茶钱。','算珠在田埂上拨过三遍。领茶钱的人折下第一枝老叶，夹在契内认好往后的日子。'),
    ]},
  ]),
];

// Fixed, visible goals are independent of combat victory and ordinary rewards.
export const OBJECTIVE_CONTENT = {
  'reed-channel': {
    name:'保住渡船', telegraph:'押船打手正举刀割缆。此刻出招可截住刀；架招可护住身边的证人。',
    successfulMoves:['strike'], protectedText:'船工稳住渡船，递来一份签了手印的口供：“那车缺一根右辐。它上岸时，我帮人收过跳板。”',
    lostText:'缆绳落水，船工追船而去。证人已经踏上栈桥，泥里的轮印仍能查。',
    gearId:'river-knot', gearText:'你出发时佩的平安水结扣住备用短缆，船工得以稳住渡船。',
  },
  'theatre-drum-loft': {
    name:'护住鼓师', telegraph:'打手伸手扯鼓架，阿陶还在架子底下。趁这一下架招，可以挡住倾倒的鼓。',
    successfulMoves:['guard'], protectedText:'阿陶扶稳鼓架，愿意署名：“多出来的那一下是我敲的。要问就来找我，别难为替角。”',
    lostText:'鼓落在地板上。阿陶平安躲开，却被领班催走，你仍能根据鼓谱找出那一拍。',
    gearId:'bronze-bell', gearText:'身上的山铃坠碰响鼓架，阿陶听见提醒，及时扶住了鼓。',
  },
  'theatre-guild-door': {
    name:'护下七人原联', turn:2, preparation:'账头盯紧秋棠的原联，第二回合会伸手抢纸。现在可以普攻蓄劲。',
    telegraph:'账头冲过灯下，伸手抢秋棠的原联。此刻架招可在他身前截住原纸。',
    successfulMoves:['guard'], protectedText:'你托住纸包，七个纸角一张没少。小工指着末张道：“这半颗枣是我画的，昨夜姐姐来过，也问我认不认得。”',
    lostText:'湿纸被扯去一角。你拾起残片压到灯下，两端还能接成一轮圆印，字迹依然辨得出。',
    gearId:'oil-cape', gearText:'油布雨披把纸包裹得牢实，账头只抓住一手雨水。',
  },
};
