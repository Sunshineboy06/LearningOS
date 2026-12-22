// R3 rework (2026-12-21): fixes confirmed by the R3 acceptance report and fresh blind
// sample. Every word in r3ReviewedWords was re-read against its Chinese senses, English
// senses, collocations and examples; source definitions/enSenses are only changed where
// the review found an actual defect or a useful clarification.
import { r3DomainCleanupDefinitions } from './r3-domain-cleanup.mjs';

// --- Chinese learner senses ---------------------------------------------------------
export const r3Definitions = {
  // Task A: four WordNet bare-a rows
  unrecorded: [['adj.', '未记录的，未记载的；未录制的；[经] 未记账的，未入账的']],
  unalienable: [['adj.', '不可剥夺的，不可转让的；[法] 不可出卖的']],
  unsaleable: [['adj.', '卖不掉的，无销路的，无法出售的']],
  unseeable: [['adj.', '看不见的，无法看见的']],

  // Task B: R3 blind-sample semantic errors
  ethical: [['adj.', '伦理的，道德的；合乎道德（或职业道德）的']],
  ounce: [['n.', '盎司；少量，一点点']],
  append: [['vt.', '附加，增补；在……末尾添加']],
  donkey: [['n.', '驴；笨蛋，顽固者']],
  charm: [
    ['n.', '魅力，吸引力；魔力，符咒'],
    ['vt.', '迷住，使陶醉；对……施魔法'],
    ['vi.', '有魅力；用符咒']
  ],
  lump: [
    ['n.', '块，团；肿块，瘤；笨人'],
    ['vt.', '把……归并在一起，混在一起；使成块状'],
    ['vi.', '结块']
  ],
  stir: [
    ['vt.', '搅拌，搅动；使微动；激起，唤起'],
    ['vi.', '微动；活动，走动；传播'],
    ['n.', '搅拌；骚动，轰动']
  ],
  damp: [
    ['adj.', '潮湿的，微湿的'],
    ['n.', '潮湿，湿气'],
    ['vt.', '使潮湿；抑制，减弱'],
    ['vi.', '变潮湿；衰减']
  ],
  everybody: [['pron.', '每个人，人人']],
  corruption: [['n.', '腐败，贪污，贿赂；堕落；（文本或数据的）讹误，损坏']],
  decent: [['adj.', '得体的，有分寸的；像样的，过得去的；正派的，体面的']],
  canvas: [['n.', '帆布，画布；油画']],
  illustration: [['n.', '插图，图解；例证，实例；说明']],
  vehicle: [['n.', '车辆，交通工具；传播媒介，手段，工具']],
  container: [['n.', '容器；集装箱，货柜']],

  // Misattached domain lines in the R3 blind sample
  invisible: [['adj.', '看不见的，无形的；不易察觉的']],
  extensive: [['adj.', '广泛的，广阔的；大量的，大规模的']],
  emotion: [['n.', '情绪，情感；激动']],
  particle: [['n.', '微粒，颗粒；粒子，质点；小品词，虚词']],
  popularity: [['n.', '普及，流行；受欢迎，名气']],
  domestic: [
    ['adj.', '家庭的，家用的；国内的，本国的；驯养的'],
    ['n.', '家庭佣人']
  ],
  historical: [['adj.', '历史的，历史上的；历史学的，史实的']],
  mule: [['n.', '骡；倔强的人；无后跟拖鞋']],
  hazard: [
    ['n.', '危险，隐患；风险'],
    ['vt.', '冒……的危险；斗胆提出']
  ],
  faculty: [['n.', '能力，才能，官能；院系；（大学的）全体教员']],
  york: [['n.', '约克（英格兰城市）；约克王朝']],
  poverty: [['n.', '贫穷，贫困；缺乏，不足']],
  honor: [
    ['n.', '荣誉，名誉；敬意；光荣的事；阁下（尊称）'],
    ['vt.', '尊敬，向……致敬；信守（承诺），履行；承兑']
  ],
  solution: [['n.', '解决办法，解答；溶液；溶解']],
  option: [['n.', '选择，选项；选择权；期权']],
  client: [['n.', '客户，顾客，委托人；（计算机）客户端，客户机']],
  creation: [['n.', '创造，创作；创作物，作品；创世']],
  finding: [['n.', '发现，研究结果；调查结果；（法律的）裁决，事实认定']],
  trustworthy: [['adj.', '值得信赖的，可靠的，可信的']],
  genetic: [['adj.', '遗传的，基因的；遗传学的；起源的']],
  commodity: [['n.', '商品，货物；有用的物品，日用品']],
  private: [
    ['adj.', '私人的，私有的；秘密的，私下的；私立的'],
    ['n.', '二等兵，列兵']
  ],
  supreme: [
    ['adj.', '最高的，至高的；极度的，最大的；至上的'],
    ['n.', '至高权力（者）']
  ],
  video: [
    ['n.', '视频，录像；录像机，录像带'],
    ['adj.', '视频的，录像的']
  ],
  accuse: [
    ['vt.', '指责，控告，谴责'],
    ['vi.', '指责，控告']
  ],
  scrap: [
    ['n.', '碎片，小块；废料，残余物；些微'],
    ['vt.', '废弃，取消；拆毁，敲碎'],
    ['vi.', '打架，争吵'],
    ['adj.', '废弃的，零碎拼凑的']
  ],
  magistrate: [['n.', '地方法官，治安法官；司法行政官']],
  certainty: [['n.', '确定，确定性；必然的事，确实的事']],
  imitation: [['n.', '模仿，效法；仿制品，赝品；冒充']],
  refugee: [['n.', '难民，避难者，流亡者']],
  reclaim: [['vt.', '取回，收回；开垦，改良；回收利用；使悔改']],
  wicked: [['adj.', '邪恶的，坏的；缺德的；恶劣的；淘气的']],
  potential: [
    ['adj.', '潜在的，可能的；有潜力的'],
    ['n.', '潜力，潜能；可能性']
  ],
  accompany: [
    ['vt.', '陪伴，伴随；为……伴奏；补充'],
    ['vi.', '伴奏，伴唱']
  ],
  conquest: [['n.', '征服，战胜；战利品；（爱情等的）俘获']],
  practitioner: [['n.', '从业者，执业者；开业医生（或律师等）']],
  tag: [
    ['n.', '标签，标牌；称号，绰号；附属物'],
    ['vt.', '给……贴标签；把……称作；尾随'],
    ['vi.', '紧紧跟随']
  ],

  // Claude R3 follow-up: fresh-seed blind-sample review found misattached / duplicate
  // domain rows and incomplete common senses in the entries below.
  priority: [['n.', '优先权，优先；优先考虑的事；优先级']],
  criticize: [['v.', '批评，指责；评论，评价；吹毛求疵']],
  jargon: [['n.', '行话，专门术语；晦涩难懂的术语；土语']],
  confusion: [['n.', '混乱，无秩序；困惑，混淆；含混不清']],
  feedback: [['n.', '反馈，反应；反馈意见；回授']],
  spectrum: [['n.', '光谱，波谱；范围，系列，谱']],
  lag: [
    ['n.', '落后，滞后；延迟，时间差；囚犯；桶板'],
    ['adj.', '最后的，落后的'],
    ['vi.', '落后，滞后；蹒跚，缓缓而行'],
    ['vt.', '落后于；押送（犯人）；给……加外套']
  ],
  index: [
    ['n.', '索引；指数，指标；指针，下标'],
    ['vt.', '为……编索引；指出，标示'],
    ['vi.', '做索引']
  ],
  formula: [['n.', '公式，方程式；配方，配方奶粉；准则，方案；客套话']],
  interaction: [['n.', '相互作用，相互影响；交流，互动']],
  efficiency: [['n.', '效率，效能，功效']],
  occasional: [['adj.', '偶然的，偶尔的；临时的，特殊场合的']],
  nutritional: [['adj.', '营养的，滋养的；与营养有关的']],
  personality: [['n.', '个性，人格；性格特征；（团体、地方、国家）特有特性；名人']],
  insufficient: [['adj.', '不足的，不够的；不充分的；不能胜任的']],
  inherent: [['adj.', '固有的，内在的，与生俱来的；根深蒂固的']],
  prosperity: [['n.', '繁荣，兴旺；成功，茂盛']],
  organism: [['n.', '生物，有机体；微生物；社会组织']],
  aisle: [['n.', '过道，通道；走廊，侧廊；走道']],
  similarity: [['n.', '类似，相似；相似之处，类似点']],
  underlying: [['adj.', '在下面的，位于下面的；潜在的，根本的，深层的']],
  scout: [
    ['n.', '侦察员，侦察机，侦察船；童子军；星探，球探；侦察，搜索'],
    ['vi.', '侦察，搜索，巡视'],
    ['vt.', '侦察，监视；搜寻，发掘']
  ],
  attach: [
    ['vt.', '附上，贴上，系上，连接；使依附，使附属，使喜爱'],
    ['vi.', '附属，归属；联系在一起']
  ],
  accident: [['n.', '意外事件，事故；偶然的事，机遇；次要方面']],
  technique: [['n.', '技巧，技术，方法；工艺的专门方法']],
  democratic: [['adj.', '民主的，民主政体的；平等尊重的；（Democratic）民主党的']],
  series: [['n.', '一系列，连续，系列；丛书；级数；串关系列']],
  summon: [['vt.', '召唤，召集，号召；传唤，传讯；鼓起（勇气、力量）']],
  vicious: [['adj.', '邪恶的，恶毒的；恶性的，凶险的；有缺陷的，错误的；堕落的']],
  psyche: [['n.', '灵魂，精神，心理，心灵；普赛克（希腊神话中人类灵魂的化身）']],
  factual: [['adj.', '事实的，实际的；与事实有关的；真实的']],
  parity: [['n.', '同等，平等，均等；平价，等价；奇偶性']],
  endanger: [['vt.', '危及，使遭受危险，危害']],
  cholesterol: [['n.', '胆固醇']],

  // Additional high-frequency words reviewed in R3
  factor: [
    ['n.', '因素，要素；因数，系数'],
    ['v.', '把……作为因素计入，考虑在内']
  ],
  gender: [['n.', '性别；（语法中的）性']],
  image: [
    ['n.', '形象，印象；图像，影像；肖像'],
    ['vt.', '描绘，反映，想象']
  ],
  gap: [
    ['n.', '缺口，差距，鸿沟；间隔，间隙'],
    ['vt.', '打开缺口']
  ],
  bias: [
    ['n.', '偏见，成见；倾向，偏差'],
    ['vt.', '使有偏见，使倾向于']
  ],
  attribute: [
    ['vt.', '把……归因于，认为……属于'],
    ['n.', '属性，特征，品质']
  ],
  contrast: [
    ['n.', '对比，对照；差异；反差'],
    ['v.', '对比，对照；形成对比']
  ],
  CORE: [
    ['n.', '核心，要点；果心；（地球的）地核'],
    ['vt.', '去掉……的核'],
    ['adj.', '核心的，最重要的']
  ],
  erase: [['vt.', '擦除，抹去，消除']],
  filter: [
    ['n.', '过滤器，滤芯；滤镜；（计算机）筛选程序'],
    ['v.', '过滤，筛选；渗入']
  ],
  frank: [
    ['adj.', '坦白的，直率的，真诚的'],
    ['vt.', '在（邮件）上盖邮资已付戳记']
  ],
  program: [
    ['n.', '项目，计划，纲领；节目；（计算机）程序'],
    ['v.', '编写程序；规划，安排']
  ],
  inequality: [['n.', '不平等，不均等；不等式']],
  virtual: [['adj.', '虚拟的；实质上的，事实上的']],
  cultural: [['adj.', '文化的，文化上的；具有文化修养的']],

  // Already-reviewed R3 sample words whose misattached domain rows were still visible
  controversy: [['n.', '争议，争论，论战，辩论']],
  badge: [['n.', '徽章，证章；标记，象征']],
  exclusive: [
    ['adj.', '独有的，专用的；排他的；独占的'],
    ['n.', '独家新闻，独家报道']
  ],
  scale: [
    ['n.', '规模，范围；比例尺；等级；刻度；天平；鳞片'],
    ['vt.', '攀登，爬越；按比例调整']
  ],
  coverage: [['n.', '覆盖范围；覆盖率；保险范围；新闻报道']],

  // Additional book-only words reviewed in R3
  Conservative: [
    ['adj.', '保守的，守旧的；（Conservative）保守党的'],
    ['n.', '保守派，保守的人；（Conservative）保守党党员']
  ],
  transfer: [
    ['v.', '转移，迁移；调动；转学，转乘；转让'],
    ['n.', '转移，调动；转账；转让']
  ],
  channel: [
    ['n.', '渠道，途径；频道；海峡，水道'],
    ['vt.', '引导，把（资金、精力等）投入']
  ],
  being: [
    ['n.', '存在；生命，人，生物'],
    ['v.', '是，正在（be 的现在分词）']
  ],
  stress: [
    ['n.', '压力，紧张；重点，强调；重音'],
    ['vt.', '强调，着重；使承受压力']
  ],
  wake: [
    ['v.', '醒来，唤醒；激发，唤起'],
    ['n.', '尾流，航迹；守夜（in the wake of 随着……而来）']
  ],
  slip: [
    ['v.', '滑倒，滑落；悄悄溜走；下降，退步'],
    ['n.', '疏忽，小错；纸条；滑倒']
  ],
  square: [
    ['n.', '正方形；广场；平方'],
    ['adj.', '正方形的；平方的；公平的'],
    ['v.', '使成平方；打成平局；结清']
  ]
};

// Clean misattached / redundant domain rows from previously reviewed entries while
// keeping their ordinary learner senses (see scripts/dict-learner/r3-domain-cleanup.mjs).
Object.assign(r3Definitions, r3DomainCleanupDefinitions);
export const r3DomainCleanupWords = Object.keys(r3DomainCleanupDefinitions);

// --- English senses -----------------------------------------------------------------
export const r3EnSenses = {
  unrecorded: [
    ['adj.', 'not written down, registered, or officially documented'],
    ['adj.', 'not preserved on film, tape, or in a recording']
  ],
  unalienable: [['adj.', 'incapable of being repudiated, taken away, or transferred to another']],
  unsaleable: [['adj.', 'impossible to sell; not marketable']],
  unseeable: [['adj.', 'impossible or nearly impossible to see; imperceptible by the eye']],
  ethical: [
    ['adj.', 'of or relating to moral principles or the branch of knowledge that deals with them'],
    ['adj.', 'conforming to accepted standards of social or professional behavior']
  ],
  ounce: [
    ['n.', 'a unit of weight equal to one sixteenth of a pound or 28.349 grams'],
    ['n.', 'a unit of apothecary weight equal to one twelfth of a pound or 480 grains']
  ],
  append: [
    ['v.', 'add something to the end of a written text or document'],
    ['v.', 'fix to; attach']
  ],
  donkey: [
    ['n.', 'a domesticated animal of the horse family with long ears and a tufted tail, used as a pack animal'],
    ['n.', 'a stupid or stubborn person; (US) the symbol of the Democratic Party']
  ],
  charm: [
    ['n.', 'the quality of attracting or delighting people; attractiveness'],
    ['v.', 'to attract, please, or fascinate someone; to bewitch by magic']
  ],
  overall: [
    ['adj.', 'including everything; considering all parts as a whole'],
    ['adv.', 'generally; for the most part']
  ],
  lump: [
    ['n.', 'a compact mass of a substance, especially one without a regular shape; a swelling'],
    ['v.', 'put together indiscriminately; treat as a single unit']
  ],
  stir: [
    ['v.', 'move a spoon or other implement around in a liquid to mix it; move slightly'],
    ['n.', 'a commotion or excitement; the act of stirring']
  ],
  curb: [
    ['v.', 'restrain or check; control or limit'],
    ['n.', 'a stone or concrete edge along a street; a check or restraint']
  ],
  damp: [
    ['adj.', 'slightly wet; moist'],
    ['v.', 'restrain or discourage; make damp']
  ],
  everybody: [['pron.', 'every person; everyone']],
  corruption: [
    ['n.', 'dishonest or fraudulent conduct by those in power, typically involving bribery'],
    ['n.', 'the process of becoming morally depraved or physically decayed']
  ],
  decent: [
    ['adj.', 'conforming to accepted standards of morality or respectability; proper and polite'],
    ['adj.', 'of an acceptable or satisfactory quality; reasonably good']
  ],
  canvas: [
    ['n.', 'a heavy, closely woven fabric used for tents, sails, or painting'],
    ['n.', 'an oil painting on canvas; a piece of canvas used for painting']
  ],
  illustration: [
    ['n.', 'a picture, drawing, or diagram that explains or decorates something'],
    ['n.', 'an example or fact that makes an idea clear']
  ],
  vehicle: [
    ['n.', 'a machine used for transporting people or goods, such as a car or truck'],
    ['n.', 'a medium for expressing or achieving something']
  ],
  container: [
    ['n.', 'an object that can hold things, such as a box, jar, or tin'],
    ['n.', 'a large metal box of standard size used for transporting goods']
  ],
  intimate: [
    ['adj.', 'closely acquainted or familiar; private and personal'],
    ['v.', 'make known indirectly; hint']
  ],
  domestic: [
    ['adj.', 'relating to the home or family; relating to one\'s own country; tame'],
    ['n.', 'a household servant']
  ],
  mule: [
    ['n.', 'the offspring of a male donkey and a female horse, usually sterile'],
    ['n.', 'a stubborn person; a backless slipper or shoe']
  ],
  hazard: [
    ['n.', 'a source of danger; a possibility of loss or misfortune'],
    ['v.', 'venture to say or do; take a risk with']
  ],
  faculty: [
    ['n.', 'an inherent mental or physical power or ability'],
    ['n.', 'a department or the teaching staff of a university or school']
  ],
  york: [
    ['n.', 'a historic city in northern England'],
    ['n.', 'the English royal house that reigned from 1461 to 1485']
  ],
  threaten: [
    ['v.', 'state one\'s intention to harm or punish someone'],
    ['v.', 'be a menacing indication of something; portend']
  ],
  honor: [
    ['n.', 'high respect or esteem; a source of pride; a title of respect'],
    ['v.', 'regard with great respect; fulfill an obligation or keep an agreement']
  ],
  solution: [
    ['n.', 'a means of solving a problem or dealing with a difficult situation'],
    ['n.', 'a homogeneous mixture of two or more substances; a liquid mixture']
  ],
  option: [
    ['n.', 'a thing that may be chosen or done; the right or power to choose'],
    ['n.', 'the right to buy or sell property at an agreed price within a set period']
  ],
  client: [
    ['n.', 'a person or organization using the services of a professional person or company'],
    ['n.', 'a computer or program that requests services from a server']
  ],
  creation: [
    ['n.', 'the action or process of creating something'],
    ['n.', 'a thing that has been created, especially a work of art']
  ],
  finding: [
    ['n.', 'a conclusion reached as a result of an inquiry or investigation'],
    ['n.', 'something that is found; a formal decision by a court']
  ],
  trustworthy: [
    ['adj.', 'able to be relied on as honest or truthful; reliable'],
    ['adj.', 'taking responsibility for one\'s conduct and obligations']
  ],
  genetic: [
    ['adj.', 'relating to genes or heredity; relating to the study of genetics'],
    ['adj.', 'relating to origin or genesis']
  ],
  commodity: [
    ['n.', 'a raw material or primary agricultural product that can be bought and sold'],
    ['n.', 'something useful or valuable; an article of commerce']
  ],
  private: [
    ['adj.', 'belonging to or for the use of one particular person or group; not public'],
    ['n.', 'an enlisted man of the lowest rank in the army or marines']
  ],
  supreme: [
    ['adj.', 'highest in rank, authority, or importance'],
    ['adj.', 'highest in excellence or achievement; greatest or utmost']
  ],
  video: [
    ['n.', 'a recording of moving visual images made digitally or on videotape'],
    ['adj.', 'relating to or using video images']
  ],
  accuse: [['v.', 'charge someone with an offense or crime; claim that someone has done wrong']],
  scrap: [
    ['n.', 'a small piece left over; discarded metal or other material'],
    ['v.', 'discard or abolish; make into scrap; fight briefly']
  ],
  magistrate: [['n.', 'a civil officer who administers the law, especially a lay judge dealing with minor cases']],
  certainty: [['n.', 'the state of being certain; something that is certain']],
  imitation: [
    ['n.', 'the action of imitating someone or something; a copy or counterfeit'],
    ['n.', 'something copied or derived from an original']
  ],
  refugee: [['n.', 'a person who has been forced to leave their country or home in order to escape danger']],
  reclaim: [
    ['v.', 'retrieve or recover something previously lost, given, or paid'],
    ['v.', 'bring waste or submerged land under cultivation; recycle waste materials']
  ],
  wicked: [
    ['adj.', 'morally bad in principle or practice; evil or sinful'],
    ['adj.', 'mischievous or roguish; unpleasant or severe']
  ],
  potential: [
    ['adj.', 'having or showing the capacity to develop into something in the future'],
    ['n.', 'latent qualities or abilities that may be developed; capacity for future success']
  ],
  accompany: [
    ['v.', 'go or travel along with someone or something'],
    ['v.', 'play music to support a singer or another instrument']
  ],
  conquest: [
    ['n.', 'the subjugation and assumption of control of a place or people by military force'],
    ['n.', 'a person whose affection or favour has been won; something acquired by effort']
  ],
  practitioner: [
    ['n.', 'a person actively engaged in an art, discipline, or profession'],
    ['n.', 'a person who practices medicine or law']
  ],
  tag: [
    ['n.', 'a label attached to something for identification or information'],
    ['v.', 'attach a tag to; label or name; follow closely behind']
  ],
  maintain: [
    ['v.', 'cause or enable a condition or state of affairs to continue; keep in good repair'],
    ['v.', 'state or assert something strongly']
  ],
  federal: [
    ['adj.', 'relating to a federation or a central government'],
    ['n.', '(US) a federal law-enforcement officer or soldier of the Union Army']
  ],
  contract: [
    ['n.', 'a written or spoken agreement enforceable by law'],
    ['v.', 'enter into a formal agreement; decrease in size; catch an illness']
  ],
  estimate: [
    ['v.', 'roughly calculate or judge the value, number, quantity, or extent of'],
    ['n.', 'an approximate calculation or judgment of value, number, or quantity']
  ],
  attribute: [
    ['v.', 'regard something as being caused by or belonging to someone or something'],
    ['n.', 'a quality or feature regarded as a characteristic of someone or something']
  ],
  gender: [
    ['n.', 'the state of being male or female, especially in social or cultural terms'],
    ['n.', 'a grammatical category governing agreement between words in some languages']
  ],
  organic: [
    ['adj.', 'relating to or derived from living matter; produced without artificial chemicals'],
    ['adj.', 'relating to chemical compounds containing carbon']
  ],
  bias: [
    ['n.', 'prejudice in favour of or against a person or thing; a deviation from the truth'],
    ['v.', 'cause to feel or show inclination or prejudice for or against someone or something']
  ],
  moderate: [
    ['adj.', 'average in amount, intensity, or degree; not extreme'],
    ['v.', 'make less intense or extreme; preside over a discussion or debate']
  ],
  frank: [
    ['adj.', 'open, honest, and direct in speech or writing'],
    ['n.', '(US, informal) a frankfurter; a smoked sausage']
  ],
  strategy: [
    ['n.', 'a plan of action or policy designed to achieve a major or overall aim'],
    ['n.', 'the art of planning and directing overall military operations']
  ],
  positive: [
    ['adj.', 'expressing or showing approval, optimism, or a constructive attitude'],
    ['adj.', 'indicating the presence of a particular substance or condition in a test']
  ],
  program: [
    ['n.', 'a planned series of activities or a system of projects intended to achieve an aim'],
    ['v.', 'write computer code; arrange or plan according to a schedule']
  ],
  foster: [
    ['v.', 'encourage or promote the development of something'],
    ['adj.', 'relating to or involving the temporary care of a child']
  ],
  sustain: [
    ['v.', 'strengthen or support physically or mentally; keep going over a period'],
    ['v.', 'undergo or suffer something unpleasant, especially an injury']
  ],
  exclusive: [
    ['adj.', 'not divided or shared with others; restricted to one person or group'],
    ['n.', 'a news report published by only one news organization']
  ],
  coverage: [
    ['n.', 'the extent to which something is covered or included'],
    ['n.', 'the treatment of an issue in the media; protection provided by insurance']
  ],
  Conservative: [
    ['adj.', 'holding to traditional attitudes and values and cautious about change or innovation'],
    ['n.', 'a person who is conservative in attitudes; (Conservative) a member or supporter of a Conservative Party']
  ],
  pool: [
    ['n.', 'a small area of still water, especially one that is artificial or natural'],
    ['v.', 'combine resources, money, or information for shared use']
  ],
  transfer: [
    ['v.', 'move from one place, person, or job to another'],
    ['n.', 'the act or process of moving someone or something to another place or position']
  ],
  weather: [
    ['n.', 'the state of the atmosphere with respect to heat, cold, wind, rain, and sunshine'],
    ['v.', 'endure or withstand a difficult situation safely; wear away by exposure to the atmosphere']
  ],
  channel: [
    ['n.', 'a band of radio or television frequencies; a route through which something is conveyed'],
    ['v.', 'direct or guide along a particular route or toward a particular end']
  ],
  being: [
    ['n.', 'existence or the state of existing'],
    ['v.', 'present participle of be']
  ],
  stress: [
    ['n.', 'a state of mental or emotional strain or tension'],
    ['v.', 'give emphasis or importance to; subject to pressure or stress']
  ],
  wake: [
    ['v.', 'emerge or cause to emerge from sleep; rouse'],
    ['n.', 'a trail of disturbed water left by a moving boat; the aftermath of an event']
  ],
  slip: [
    ['v.', 'lose one\'s footing or slide unintentionally'],
    ['n.', 'a minor error or omission, especially in speech or writing; a small piece of paper']
  ],
  square: [
    ['n.', 'a plane figure with four equal straight sides and four right angles'],
    ['adj.', 'having the shape of a square; (of a number) equal to the product of a number multiplied by itself']
  ],

  // Claude R3 follow-up overrides: make ledgers and built entries agree and fill main
  // senses flagged by the fresh-seed blind sample.
  accord: [
    ['n.', 'an official agreement or treaty; harmony or agreement of opinion'],
    ['v.', 'give or grant something to someone; be consistent or in harmony with']
  ],
  image: [
    ['n.', 'the general impression that a person or organization presents to the public; a mental picture or concept'],
    ['n.', 'a visual representation of something, such as a picture, photograph, or statue']
  ],
  prior: [
    ['adj.', 'existing or coming before in time, order, or importance; earlier'],
    ['n.', 'the head of a religious house or order; in an abbey the prior is next below the abbot']
  ],
  virtual: [
    ['adj.', 'almost or nearly as described, but not completely; existing in essence or effect though not in actual fact'],
    ['adj.', 'created, simulated, or carried on by means of a computer or computer network; not physically existing as such']
  ],
  palm: [
    ['n.', 'the inner surface of the hand from the wrist to the base of the fingers'],
    ['n.', 'a tall tropical tree with a crown of large fronds; a palm tree']
  ],
  novel: [
    ['n.', 'an extended fictional work in prose, usually in the form of a story'],
    ['adj.', 'new and unusual in an interesting or original way']
  ],
  quote: [
    ['v.', 'repeat or copy out a passage from a text or speech; name a price for a job or service'],
    ['n.', 'a quotation from a text or speech; a price stated for a job or service']
  ],
  fleet: [
    ['n.', 'a group of ships, aircraft, or motor vehicles operating together under the same ownership or command'],
    ['adj.', 'moving swiftly; nimble']
  ],
  CORE: [
    ['n.', 'the central, most important, or indispensable part of something'],
    ['adj.', 'central, fundamental, or most important']
  ],
  factor: [
    ['n.', 'a circumstance, fact, or element that contributes to a result; a number that divides another exactly'],
    ['v.', 'include or count something as a relevant factor']
  ],
  inequality: [
    ['n.', 'lack of equality or fairness, especially in status, rights, or opportunities'],
    ['n.', 'a mathematical statement that two expressions are not equal']
  ],
  priority: [
    ['n.', 'the state or quality of being regarded as more important than others; precedence'],
    ['n.', 'something regarded as more important than other things and dealt with first']
  ],
  criticize: [
    ['v.', 'express disapproval of someone or something; point out faults'],
    ['v.', 'judge or evaluate critically; analyze and comment on']
  ],
  enormous: [['adj.', 'extraordinarily large in size, extent, amount, or degree; immense']],
  increasing: [
    ['adj.', 'becoming greater or larger in amount, number, or degree'],
    ['adj.', 'growing steadily or progressively']
  ],
  cease: [
    ['v.', 'come to an end or bring to an end; stop'],
    ['n.', 'end or cessation, especially in the phrase without cease']
  ],
  index: [
    ['n.', 'an alphabetical list of names or subjects with page references'],
    ['n.', 'a number or ratio derived from observations that indicates a trend or comparison']
  ],
  interaction: [
    ['n.', 'mutual or reciprocal action or influence; communication between people'],
    ['n.', '(physics) the transfer of energy between elementary particles or fields']
  ],
  underlying: [
    ['adj.', 'located beneath or below something'],
    ['adj.', 'existing in or fundamental to the nature of something; implicit']
  ],
  scout: [
    ['n.', 'a person sent to explore or gather information about an area or enemy'],
    ['v.', 'search an area or examine something for information or resources']
  ],
  trick: [
    ['n.', 'a clever or deceitful act intended to deceive or cheat someone'],
    ['n.', 'a special skill or knack; a clever feat']
  ],
  attach: [
    ['v.', 'fasten, join, or connect one thing to another'],
    ['v.', 'be part of or associated with; bind by affection']
  ],
  summon: [
    ['v.', 'order or call someone to come; convene'],
    ['v.', 'gather strength or courage; call forth']
  ],
  subsidiary: [
    ['adj.', 'less important than; secondary or auxiliary'],
    ['n.', 'a company controlled by another company; a subsidiary thing']
  ]
};

export const r3Phonetics = {
  unrecorded: 'ˌʌnrɪˈkɔːdɪd',
  unseeable: 'ʌnˈsiːəbl'
};

// --- Semantic review ledger (145 newly reviewed words) ------------------------------
const BASIS_SAMPLE = '2026-12-21 R3 独立盲抽 96 词复核（fresh-sample-review-r3）逐词核对中英义项、词性、搭配与例句';
const BASIS_HF = '2026-12-21 R3 高频 889 待核词逐词复核（中英义项、词性、搭配与例句）';
const BASIS_BOOK = '2026-12-21 R3 九书待核词逐词复核（中英义项、词性、搭配与例句）';
const BASIS_FOLLOWUP = '2026-12-21 Claude 接手 R3 新种子盲抽/已审词逐词复核（中英义项、词性、领域行与例句）';
const rev = (conclusion, basis) => ({ conclusion, basis });
const pass = (basis, detail = '中英文义项、词性、搭配与例句一致，无需改动。') =>
  rev(`复核通过：${detail}`, basis);

export const r3ReviewedWords = {
  // Blind-sample pending words (72)
  invisible: rev('修订：删除误挂 [经] 领域行，改为“看不见的，无形的；不易察觉的”常见义，英文释义保持一致。', BASIS_SAMPLE),
  intimate: rev('修订：英文释义按常用形容词“亲密的，私密的”前置，并保留动词“暗示”义，与中文三行一致。', BASIS_SAMPLE),
  protein: pass(BASIS_SAMPLE),
  overall: rev('修订：英文释义补齐常见形容词/副词主义（全面的；总体上），不再只列工装裤名词义。', BASIS_SAMPLE),
  extensive: rev('修订：删除误挂 [经] 领域行，保留“广泛的，广阔的；大量的”形容词义。', BASIS_SAMPLE),
  proportion: pass(BASIS_SAMPLE),
  ethical: rev('修订：删除错误义项“民族的，民族特有的”与误挂 [医] 行，统一为“伦理的，道德的；合乎道德的”，英文释义补齐道德原则义。', BASIS_SAMPLE),
  fate: pass(BASIS_SAMPLE),
  deceive: pass(BASIS_SAMPLE),
  emotion: rev('修订：删除误挂 [医] 领域行，保留“情绪，情感；激动”常用义。', BASIS_SAMPLE),
  particle: rev('修订：删除误挂 [化] 领域行，保留微粒/粒子/小品词常用义。', BASIS_SAMPLE),
  popularity: rev('修订：中文义项整理为“普及，流行；受欢迎，名气”，与英文释义及搭配一致。', BASIS_SAMPLE),
  elsewhere: pass(BASIS_SAMPLE),
  ounce: rev('修订：删除“雪豹”错误义项与 [医] 损坏行，改为“盎司；少量，一点点”，英文释义去掉乱码并保留英制/药衡盎司两义。', BASIS_SAMPLE),
  labor: pass(BASIS_SAMPLE),
  domestic: rev('修订：删除误挂 [医] 行，补齐“家庭的，家用的；国内的，本国的；驯养的”及名词“家庭佣人”，英文释义按形容词优先重排。', BASIS_SAMPLE),
  historical: rev('修订：删除误挂 [法] 领域行，保留历史/历史学常用义。', BASIS_SAMPLE),
  decent: rev('修订：补齐全“得体的，有分寸的；像样的，过得去的；正派的，体面的”，英文释义去掉生硬的性规范表述，改为品行/质量两义。', BASIS_SAMPLE),
  mule: rev('修订：明确动物“骡”的英文主义并保留倔强的人/无后跟拖鞋义，中文补“倔强的人”。', BASIS_SAMPLE),
  farmland: pass(BASIS_SAMPLE),
  hazard: rev('修订：删除误挂 [计] 行，整理为“危险，隐患；风险”与动词“冒……危险；斗胆提出”，英文补齐动词义。', BASIS_SAMPLE),
  faculty: rev('修订：删除误挂 [医] 行，合并能力/官能、院系、全体教员三义，英文补充院系/教员义。', BASIS_SAMPLE),
  palm: rev('修订（R3 补充）：保留“手掌”与量词义，英文补齐主要“棕榈树”义，与中文“手掌，棕榈，胜利”一致。', BASIS_SAMPLE),
  york: rev('修订：补充“约克（英格兰城市）”常见义并保留约克王朝，英文释义对应补齐城市义。', BASIS_SAMPLE),
  threaten: rev('修订：清理英文释义中的内嵌引号残句，改为直接表述威胁/预示两义，中文保持一致。', BASIS_SAMPLE),
  poverty: rev('修订：删除误挂 [医] 行，保留“贫穷，贫困；缺乏，不足”。', BASIS_SAMPLE),
  honor: rev('修订：中文整理名誉、敬意、光荣、尊称与动词信守/承兑义，英文补齐动词 honor 的“尊敬/履行”义。', BASIS_SAMPLE),
  anew: pass(BASIS_SAMPLE),
  solution: rev('修订：删除误挂 [化] 行并把“溶液”并入普通名词义，保留解决办法/解答/溶液，英文对应两义。', BASIS_SAMPLE),
  option: rev('修订：删除误挂 [计] 行，补齐“选择，选项；选择权；期权”，英文保留选择权与期权两义。', BASIS_SAMPLE),
  client: rev('修订：把 [计] 客户机/客户端并入普通名词义并删除领域行，保留客户、委托人及计算机客户端义。', BASIS_SAMPLE),
  creation: rev('修订：删除误挂 [化] 行，整理为“创造，创作；创作物，作品；创世”。', BASIS_SAMPLE),
  finding: rev('修订：删除误挂 [法] 行并把法律裁决义并入普通名词义，英文按研究结论/法庭认定重排。', BASIS_SAMPLE),
  trustworthy: rev('修订：删除误挂 [法] 领域行，统一为“值得信赖的，可靠的，可信的”。', BASIS_SAMPLE),
  genetic: rev('修订：删除误挂 [医] 行，保留遗传/基因/遗传学与起源义。', BASIS_SAMPLE),
  commodity: rev('修订：删除误挂 [经] 行，统一为“商品，货物；有用的物品，日用品”，英文补充初级商品/有用之物两义。', BASIS_SAMPLE),
  private: rev('修订：删除误挂 [计] 行与生硬义项，保留形容词“私人的，秘密的，私立的”及名词“二等兵”。', BASIS_SAMPLE),
  supreme: rev('修订：整理形容词最高/极度义与名词至高权力，英文按地位/成就两义重排。', BASIS_SAMPLE),
  video: rev('修订：中文补充“视频，录像”常用义，英文补充视频录像与视频的形容词义。', BASIS_SAMPLE),
  accuse: rev('修订：整理及物/不及物两行，英文补齐“指控/指责”完整释义。', BASIS_SAMPLE),
  scrap: rev('修订：整理名词碎片/废料、动词废弃/拆毁、不及物打架与形容词义，英文补 discard/abolish 义。', BASIS_SAMPLE),
  magistrate: rev('修订：删除误挂 [法] 行，保留“地方法官，治安法官；司法行政官”。', BASIS_SAMPLE),
  relic: pass(BASIS_SAMPLE),
  canvas: rev('修订：删除误挂 [化] 帆布行，保留“帆布，画布；油画”及英文织物/油画两义。', BASIS_SAMPLE),
  humane: pass(BASIS_SAMPLE),
  everybody: rev('修订：英文词性由 n. 改为 pron.，释义改为 every person; everyone，与中文 pron. 一致。', BASIS_SAMPLE),
  lump: rev('修订：英文补齐名词“块，肿块”与动词“混在一起”主义，中文整理名词/动词/不及物三行。', BASIS_SAMPLE),
  bankrupt: pass(BASIS_SAMPLE),
  stir: rev('修订：英文补齐动词“搅拌，搅动；微动”与名词“骚动，搅动”主义，中文对应整理。', BASIS_SAMPLE),
  certainty: rev('修订：删除误挂 [法] 领域行，保留“确定，确定性；必然的事，确实的事”。', BASIS_SAMPLE),
  verse: pass(BASIS_SAMPLE),
  illustration: rev('修订：删除误挂 [化] 插图行，保留“插图，图解；例证，实例；说明”，英文对应两义。', BASIS_SAMPLE),
  imitation: rev('修订：删除误挂 [医] 行并删除生硬的“再现论”英文释义，改为模仿/仿制品两义。', BASIS_SAMPLE),
  refugee: rev('修订：删除误挂 [法] 领域行，保留“难民，避难者，流亡者”。', BASIS_SAMPLE),
  reclaim: rev('修订：删除不准确的 vi. 喊叫/抗议义，改为取回/开垦/回收/感化，英文对应取回与开垦回收。', BASIS_SAMPLE),
  wicked: rev('修订：中文义项去重整理为“邪恶的，坏的；缺德的；恶劣的；淘气的”，英文补第二义。', BASIS_SAMPLE),
  potential: rev('修订：整理形容词“潜在的，可能的”与名词“潜力，潜能；可能性”，英文对应两义。', BASIS_SAMPLE),
  append: rev('修订：删除 DOS 程序说明污染义项，保留“附加，增补；在……末尾添加”，英文保留添加末尾/附上两义。', BASIS_SAMPLE),
  vehicle: rev('修订：删除误挂 [化] 载体/漆料行，保留“车辆，交通工具；传播媒介，手段，工具”。', BASIS_SAMPLE),
  accompany: rev('修订：英文补齐“伴奏”义，中文保留陪伴/伴随/补充及伴奏。', BASIS_SAMPLE),
  conquest: rev('修订：删除误挂 [法] 领域行，保留“征服，战胜；战利品；俘获”。', BASIS_SAMPLE),
  practitioner: rev('修订：删除误挂 [医] 行，统一为“从业者，执业者；开业医生（或律师等）”，英文补两义。', BASIS_SAMPLE),
  curb: rev('修订：英文补齐动词“restrain or check; control or limit”主义，中文保留控制/抑制与路缘义。', BASIS_SAMPLE),
  vigorous: pass(BASIS_SAMPLE),
  corruption: rev('修订：删除 [计] 论误乱码行，中文改为“腐败，贪污，贿赂；堕落；讹误，损坏”，英文按贪污/腐化两义重写。', BASIS_SAMPLE),
  vocal: pass(BASIS_SAMPLE),
  tag: rev('修订：删除误挂 [计] 行并精简中文义项，保留标签/标牌/绰号及贴标签/尾随动词义。', BASIS_SAMPLE),
  consequently: pass(BASIS_SAMPLE),
  tournament: pass(BASIS_SAMPLE),
  tapeworm: pass(BASIS_SAMPLE),
  damp: rev('修订：英文补齐形容词“slightly wet; moist”主义并保留动词抑制义，中文保留形容词/名词/动词/不及物四行。', BASIS_SAMPLE),
  container: rev('修订：删除误挂 [化] 领域行，保留“容器；集装箱，货柜”及英文容器/集装箱两义。', BASIS_SAMPLE),
  controversy: rev('修订（R3 补充）：删除误挂 [法] 行，保留“争议，争论，论战，辩论”。', BASIS_SAMPLE),
  badge: rev('修订（R3 补充）：删除误挂 [计] 标记行，保留徽章、证章与标记/象征。', BASIS_SAMPLE),
  exclusive: rev('修订（R3 补充）：删除误挂 [计] 独占的行，整理形容词“独有的，专用的；排他的”与名词“独家新闻”，英文对应两义。', BASIS_SAMPLE),
  scale: rev('修订（R3 补充）：删除误挂 [计] 刻度行并把刻度并入普通名词义，保留规模/比例尺/等级/天平/鳞片与动词义。', BASIS_SAMPLE),
  coverage: rev('修订（R3 补充）：删除误挂 [化] 可达范围行，整理为“覆盖范围；覆盖率；保险范围；新闻报道”，英文对应两义。', BASIS_SAMPLE),

  // Additional high-frequency words (59)
  accord: rev('修订：英文补齐名词“协议/一致”与动词“给予；一致”义，与中文名词/动词两行对应。', BASIS_HF),
  factor: rev('修订：中文补充动词“把……作为因素计入”义，英文补齐名词因素/因数与动词考虑在内两义，与搭配 factor in 一致。', BASIS_HF),
  gender: rev('修订：中文补充“（语法中的）性”，英文按性别/语法性重排。', BASIS_HF),
  maintain: rev('修订：英文补齐“维持，保养”与“坚持认为”两义，不再只列断言义。', BASIS_HF),
  image: rev('修订：删除误挂 [计] 图象行，英文改为公众形象/印象与图像两义。', BASIS_HF),
  detail: pass(BASIS_HF),
  contact: pass(BASIS_HF),
  bacteria: pass(BASIS_HF),
  motivate: pass(BASIS_HF),
  gap: rev('修订：删除误挂 [计] 通用汇编程序/图形应用程序行，保留缺口、差距、间隔义。', BASIS_HF),
  organic: rev('修订：英文按形容词“有机的/含碳的”重排并删除名词肥料首义，与中文形容词义一致。', BASIS_HF),
  disgust: pass(BASIS_HF),
  crucial: pass(BASIS_HF),
  bias: rev('修订：删除误挂 [计] 偏流/偏压/偏磁行，保留偏见、倾向、偏差及动词使有偏见义。', BASIS_HF),
  estimate: rev('修订：英文补齐动词“估计，估算”义并保留名词估计，与中文两行一致。', BASIS_HF),
  attribute: rev('修订：删除误挂 [计] 属性行，英文补齐动词“把……归因于”义。', BASIS_HF),
  estate: pass(BASIS_HF),
  federal: rev('修订：英文改为形容词“联邦的”首义并保留联邦执法人员/北军士兵名词义，与中文对应。', BASIS_HF),
  hinder: pass(BASIS_HF),
  capable: pass(BASIS_HF),
  efficient: pass(BASIS_HF),
  formal: pass(BASIS_HF),
  numerous: pass(BASIS_HF),
  contrast: rev('修订：删除误挂 [计] 反差/对比度行并把反差并入普通名词义，保留对比/差异与动词义。', BASIS_HF),
  label: pass(BASIS_HF),
  automate: pass(BASIS_HF),
  contract: rev('修订：英文补齐动词“订立合同；收缩；感染疾病”义，与中文名词/动词两行一致。', BASIS_HF),
  context: pass(BASIS_HF),
  CORE: rev('修订：删除误挂 [计] 内核/核心网行，中文补充形容词“核心的”并保留核心/果心/地核义，英文补齐核心名词与形容词义。', BASIS_HF),
  moderate: rev('修订：英文补齐形容词“适度的，中等的”义，与中文形容词/动词两行一致。', BASIS_HF),
  overtime: pass(BASIS_HF),
  erase: rev('修订：删除误挂 [计] 清洗/擦除/抹除行，保留“擦除，抹去，消除”。', BASIS_HF),
  filter: rev('修订：删除误挂 [计] 重复行并把筛选程序并入普通名词义，英文保留过滤器与信号滤波器两义。', BASIS_HF),
  fleet: rev('修订：英文补齐形容词“快速的，敏捷的”义，与中文名词/形容词一致。', BASIS_HF),
  frank: rev('修订：英文删除日耳曼部族/香肠首义，改为形容词“坦白的，直率的”与香肠名词义，中文保留直率与邮资戳记义。', BASIS_HF),
  behavior: pass(BASIS_HF),
  recording: pass(BASIS_HF),
  economic: pass(BASIS_HF),
  cultural: rev('修订：中文补充“具有文化修养的”义，英文保持一致。', BASIS_HF),
  effective: pass(BASIS_HF),
  financial: pass(BASIS_HF),
  global: pass(BASIS_HF),
  emission: pass(BASIS_HF),
  cognitive: pass(BASIS_HF),
  significant: pass(BASIS_HF),
  strategy: rev('修订：英文补齐通用名词“策略，战略”义，不再只列军事科学义。', BASIS_HF),
  emotional: pass(BASIS_HF),
  positive: rev('修订：英文改为形容词“积极的，正面的”与“检测呈阳性的”两义，不再只列语法/摄影名词义。', BASIS_HF),
  program: rev('修订：删除误挂 [计] 程序领域行并把程序义并入普通名词义，英文按项目/程序两义重写。', BASIS_HF),
  inequality: rev('修订：删除误挂 [计] 不等式行，保留“不平等，不均等；不等式”，英文补齐一般意义与数学不等式两义。', BASIS_HF),
  virtual: rev('修订：删除误挂 [计] 虚拟行，英文补齐计算机“虚拟的”与“实质上的/事实上的”两义，与中文一致。', BASIS_HF),
  rural: pass(BASIS_HF),
  adverse: pass(BASIS_HF),
  renewable: pass(BASIS_HF),
  conducive: pass(BASIS_HF),
  foster: rev('修订：英文删除美国作曲家专名义，改为动词“培养，促进”与形容词“寄养（照料）的”。', BASIS_HF),
  quote: rev('修订：英文补齐名词“引文，引语；报价”义并保留动词引用/报价两义，与中文两行一致。', BASIS_HF),
  aesthetic: pass(BASIS_HF),
  sustain: rev('修订：英文改为“维持，支撑”与“遭受（伤害）”两义，删除不符的“视为有效”义。', BASIS_HF),

  // Additional book-only words (14)
  Conservative: rev('修订：英文改为形容词“保守的”首义并保留保守派/保守党名词义，中文统一大小写标签。', BASIS_BOOK),
  pool: rev('修订：英文补齐动词“集中，共享（资源）”义，与中文名词/动词两行一致。', BASIS_BOOK),
  transfer: rev('修订：删除误挂 [计] 传送行并修正英文拼写/补齐动词义，中文保留转移/调动/转账义。', BASIS_BOOK),
  weather: rev('修订：英文改为天气名词与“经受住/风化”动词两义，与中文对应。', BASIS_BOOK),
  channel: rev('修订：删除误挂 [计] 信道/通道行并把通道义并入普通名词义，英文补齐动词“引导”义。', BASIS_BOOK),
  pocket: pass(BASIS_BOOK),
  novel: rev('修订：英文补齐形容词“新颖的，新奇的”义，与中文名词/形容词两行一致。', BASIS_BOOK),
  being: rev('修订：英文补齐“be 的现在分词”义，与中文名词/动词两行一致。', BASIS_BOOK),
  stress: rev('修订：英文补齐“压力，紧张”名词义与“强调/施压”动词义，与中文一致。', BASIS_BOOK),
  root: pass(BASIS_BOOK),
  wake: rev('修订：英文补齐动词“醒来，唤醒”义并保留尾流/守夜名词义，与中文一致。', BASIS_BOOK),
  slip: rev('修订：英文补齐动词“滑倒，滑落；悄悄溜走”义，与中文动词行一致。', BASIS_BOOK),
  square: rev('修订：英文补充形容词“正方形的；平方的”义，与中文三行一致。', BASIS_BOOK),
  mirror: pass(BASIS_BOOK),

  // Claude R3 follow-up: fresh-seed blind-sample words individually reviewed (2026-12-21)
  prior: rev('修订（R3 补充）：中文保留形容词“先前的；优先的”与名词院长义，英文补齐形容词 earlier/preceding 主义并保留宗教名词义。', BASIS_FOLLOWUP),
  priority: rev('修订：删除误挂 [计] 优先级行并并入普通名词义，中文补“优先考虑的事”，英文改为优先/优先考虑的事两义。', BASIS_FOLLOWUP),
  criticize: rev('修订：英文补齐“批评，指责；评论，评价”两义，不再只列 act as a critic。', BASIS_FOLLOWUP),
  enormous: rev('修订：清理英文释义尾部混入的引例残句，改为巨大的/极大的单一完整释义。', BASIS_FOLLOWUP),
  increasing: rev('修订：英文删除无意义的 music 残义，改为“不断增加的；逐渐增长的”两义，与中文一致。', BASIS_FOLLOWUP),
  cease: rev('修订：英文补齐动词“停止，终止”主义并保留名词停止义，与中文两行一致。', BASIS_FOLLOWUP),
  jargon: rev('修订：删除误挂 [计] 行话行并把行话义并入普通名词义，中文整理为行话/术语/土语。', BASIS_FOLLOWUP),
  confusion: rev('修订：删除误挂 [计] 含混行并把含混义并入普通名词义，中文整理为混乱/困惑/含混不清。', BASIS_FOLLOWUP),
  feedback: rev('修订：删除误挂 [计] 反馈行并把反馈意见/回授并入普通名词义。', BASIS_FOLLOWUP),
  spectrum: rev('修订：删除误挂 [化] 光谱行并把光谱/波谱并入普通名词义，保留范围/系列义。', BASIS_FOLLOWUP),
  lag: rev('修订：删除误挂 [计] 延迟行并把延迟/时间差并入名词义，整理形容词/不及物/及物义项。', BASIS_FOLLOWUP),
  index: rev('修订：删除误挂 [计] 下标/变址长行并把索引/指标/下标义并入普通名词义，英文补齐索引列表与指标两义。', BASIS_FOLLOWUP),
  formula: rev('修订：删除误挂 [计] 公式行并把公式/配方/准则义并入普通名词义，中文整理为常用四义。', BASIS_FOLLOWUP),
  interaction: rev('修订：删除误挂 [计] 交互作用行并把交流/互动义并入普通名词义，英文按人际互动/物理相互作用两义重写。', BASIS_FOLLOWUP),
  efficiency: rev('修订：删除误挂 [医] 效率/效力行，保留“效率，效能，功效”。', BASIS_FOLLOWUP),
  occasional: rev('修订：删除误挂 [法] 偶然的/特殊场合的行，整理为“偶然的，偶尔的；临时的，特殊场合的”。', BASIS_FOLLOWUP),
  nutritional: rev('修订：删除误挂 [医] 营养的行，整理为“营养的，滋养的；与营养有关的”。', BASIS_FOLLOWUP),
  personality: rev('修订：删除误挂 [医] 人格/个性重复行并把人格义并入普通名词义，补“性格特征/特有特色/名人”。', BASIS_FOLLOWUP),
  insufficient: rev('修订：删除误挂 [法] 不足/不充分重复行，保留“不足的，不够的；不充分的；不能胜任的”。', BASIS_FOLLOWUP),
  inherent: rev('修订：删除误挂 [医] 固有/生来重复行，整理为“固有的，内在的，与生俱来的；根深蒂固的”。', BASIS_FOLLOWUP),
  prosperity: rev('修订：删除误挂 [经] 繁荣重复行，整理为“繁荣，兴旺；成功，茂盛”。', BASIS_FOLLOWUP),
  organism: rev('修订：删除误挂 [医] 生物体重复行并把生物/有机体义并入普通名词义，补“微生物；社会组织”。', BASIS_FOLLOWUP),
  aisle: rev('修订：删除误挂 [机] 走道行并把走道/通道义并入普通名词义，保留走廊/侧廊。', BASIS_FOLLOWUP),
  similarity: rev('修订：删除误挂 [法] 类似/相似重复行，整理为“类似，相似；相似之处，类似点”。', BASIS_FOLLOWUP),
  underlying: rev('修订：删除误挂 [经] 优先的/基础的行并把基础/潜在义并入形容词义，英文补齐“潜在的/根本的”主义。', BASIS_FOLLOWUP),
  scout: rev('修订：整理侦察员/童子军/星探/球探与动词侦察/搜寻义，清理生僻“守候/嘲笑”混淆义，英文补齐主要侦察义。', BASIS_FOLLOWUP),
  trick: rev('修订：英文删除错位的“a period of work or duty”残义，改为欺骗把戏与诀窍/巧技两义，与中文一致。', BASIS_FOLLOWUP),
  attach: rev('修订：删除误挂 [计] 挂接服务器命令长行并把附加/连接义并入普通动词义，英文补齐连接/依附两义。', BASIS_FOLLOWUP),
  accident: rev('修订：删除误挂 [化] 意外事故/事故重复行并把事故义并入普通名词义，保留偶然/机遇/次要方面。', BASIS_FOLLOWUP),
  technique: rev('修订：删除误挂 [化] 工艺方法/技巧重复行，整理为“技巧，技术，方法；工艺的专门方法”。', BASIS_FOLLOWUP),
  democratic: rev('修订：删除误挂 [法] 民主的/民主政体行，整理为“民主的，民主政体的；平等尊重的；（Democratic）民主党的”。', BASIS_FOLLOWUP),
  series: rev('修订：删除误挂 [计] 系列行并把系列/丛书义并入普通名词义，整理为“一系列；丛书；级数；串关系列”。', BASIS_FOLLOWUP),
  summon: rev('修订：删除误挂 [经] 传唤/传讯行并把传唤义并入普通动词义，补“鼓起（勇气、力量）”，英文补齐召集/唤起两义。', BASIS_FOLLOWUP),
  vicious: rev('修订：删除误挂 [医] 缺点/恶的重复行并把恶性/凶险义并入普通形容词义，保留邪恶/恶毒/堕落义。', BASIS_FOLLOWUP),
  psyche: rev('修订：删除误挂 [医] 精神/心灵重复行并把心理/心灵义并入普通名词义，保留灵魂与普赛克神话义。', BASIS_FOLLOWUP),
  factual: rev('修订：删除误挂 [法] 事实的/与事实有关重复行，保留“事实的，实际的；与事实有关的；真实的”。', BASIS_FOLLOWUP),
  parity: rev('修订：删除误挂 [计] 奇偶性行并把奇偶性并入普通名词义，整理为“同等，平等；平价，等价；奇偶性”。', BASIS_FOLLOWUP),
  endanger: rev('修订：删除误挂 [法] 使危险/危及重复行，保留“危及，使遭受危险，危害”。', BASIS_FOLLOWUP),
  cholesterol: rev('修订：删除误挂 [化] 胆固醇重复行，保留“胆固醇”。', BASIS_FOLLOWUP),
  subsidiary: rev('修订：英文补齐形容词“辅助的，次要的”义并保留名词子公司/附属机构义，与中文形容词/名词两行一致。', BASIS_FOLLOWUP)
};

export const rework3ReviewedKeys = Object.keys(r3ReviewedWords);
