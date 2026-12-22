import { r3Definitions, r3DomainCleanupWords, r3EnSenses, r3Phonetics, r3ReviewedWords } from './r3-rework.mjs';
import { r4Definitions, r4EnSenses, r4Phonetics, r4ReviewedWords } from './r4-rework.mjs';

// Round-2 content review (A7, 2026-12-21).
// Only entries actually reviewed against their English definitions, collocations and
// example sentences are listed here. Every other untouched entry stays pending semantic
// review in the audit ledger; passing structural checks never implies semantic approval.

export const contentReviewDefinitions = {
  judgment: [['n.', '判断，判断力；看法，评价；判决，裁决']],
  enrich: [['vt.', '丰富，充实；使富裕，使富足；使肥沃']],
  disable: [['vt.', '禁用，关闭（设备或功能）；使失去能力，使残废']],
  extinction: [['n.', '灭绝，绝种；消失，消灭；废止'], '[化] 消光；熄灭'],
  invalid: [['adj.', '无效的，作废的；站不住脚的，不合逻辑的'], ['n.', '病人，病弱者，伤残者']],
  odd: [['adj.', '奇怪的，古怪的；奇数的；零散的，剩余的；临时的'], ['n.', '奇特的事物，怪人'], '[计] 奇数，奇校验'],
  turnover: [['n.', '营业额，成交额；人员流动率，更替率；周转，流通；翻倒，翻转；半圆酥饼'], ['adj.', '可翻转的']],
  exhaustive: [['adj.', '详尽的，彻底的，无遗漏的；消耗的，枯竭的']],
  exhaustion: [['n.', '筋疲力尽，疲惫不堪；耗尽，抽空'], '[化] 抽空'],
  valid: [['adj.', '有效的，有法律效力的；有根据的，站得住脚的；正当的，合理的']],
  longer: [['adj.', '更长的；更久的（long 的比较级）'], ['adv.', '更久地；更长时间地']],
  cruise: [['n.', '乘船游览，游轮旅行；巡航，巡弋'], ['v.', '乘船游览；巡航；轻松获胜或通过']],
  dispute: [['n.', '争论，争端，纠纷'], ['v.', '对……提出异议，质疑；争论，辩驳']],
  cope: [['vi.', '应付，处理（常与 with 连用）；竞争，对抗'], ['n.', '长袍，法衣']],
  incentive: [['n.', '激励，刺激；动机；奖励措施'], ['adj.', '激励的，刺激的']],
  trigger: [['vt.', '引起，触发；扣动扳机'], ['n.', '起因，触发因素；扳机；触发器'], ['vi.', '松开扳柄'], '[计] 触发（器），切换开关'],
  offender: [['n.', '违法者，罪犯；冒犯者，得罪人的人']],
  fertile: [['adj.', '肥沃的，富饶的；能生育的，可繁殖的；富有创造力的']],
  economist: [['n.', '经济学家，经济学者']],
  ethnic: [['adj.', '种族的，民族的；少数民族的']],
  initiate: [['vt.', '开始，发起；使初步了解，引导'], ['n.', '新加入者，入门者'], ['adj.', '新加入的']],
  highlight: [['n.', '最精彩的部分，亮点；高光'], ['vt.', '强调，突出；标出，照亮']],
  mood: [['n.', '心情，情绪；气氛，基调；（语法）语气']],
  perception: [['n.', '感知，知觉；看法，认识；洞察力']],
  promotion: [['n.', '晋升，晋级；促销，推广；促进，增进']],
  genius: [['n.', '天才，天赋；天才人物；时代精神，特点']],
  ensure: [['vt.', '确保，保证；使确信']],
  younger: [['adj.', '较年轻的，年纪较小的（young 的比较级）'], ['n.', '年纪较小者，晚辈']],
  infrastructure: [['n.', '基础设施，基础结构']],
  implement: [['vt.', '实施，执行，实现'], ['n.', '工具，器具，手段']],
  remarkable: [['adj.', '非凡的，显著的，值得注意的']],
  ditch: [['n.', '沟渠，水沟'], ['vt.', '抛弃，放弃；在……开沟'], ['vi.', '开沟']],
  assure: [['vt.', '向……保证，使确信；确保，保障']],
  exclude: [['vt.', '排除，不包括；排斥'], '[医] 除外（诊断）'],
  council: [['n.', '委员会，理事会；地方议会']],
  additional: [['adj.', '附加的，额外的，另外的']],
  liter: [['n.', '升，公升']],
  tribe: [['n.', '部落，宗族；一伙人，群体'], '[生] 族（生物分类）'],
  mode: [['n.', '模式，方式，方法；风格']],
  current: [['adj.', '当前的，现在的；流行的，流通的'], ['n.', '水流，气流；电流；趋势']],
  online: [['adj.', '在线的，联网的'], ['adv.', '在网上']],
  code: [['n.', '代码，编码；密码；法规，准则'], ['vt.', '编码，把……编成法典']],
  device: [['n.', '设备，装置，仪器；策略，手段']],
  negative: [['adj.', '消极的，负面的；否定的；负的'], ['n.', '否定；负数；底片']],
  mere: [['adj.', '仅仅的，只不过的'], ['n.', '小湖，池塘']],
  remedy: [['n.', '疗法，药物；补救办法，解决办法'], ['vt.', '补救，纠正；治疗，改善']],
  sustainability: [['n.', '可持续性，永续性；维持能力']],
  loan: [['n.', '贷款；借出，借用'], ['v.', '借出，贷给；借入']],
  orient: [['v.', '使适应，使熟悉情况；确定方向，朝向'], ['adj.', '东方的'], ['n.', '东方（常作 the Orient）']],
  colony: [['n.', '殖民地；聚居地，群体'], '[生] 菌落，菌丛'],
  internal: [['adj.', '内部的，内在的；国内的；体内的']],
  involve: [['vt.', '涉及，包含；使参与，牵涉；需要'], '[医] 累及，波及'],
  profitable: [['adj.', '有利可图的，赚钱的；有益的，合算的']],
  frustration: [['n.', '挫败感，沮丧；挫折，阻碍，不满']],
  dean: [['n.', '院长，系主任；教务长；主任牧师'], '[法] 外交团长'],
  fraction: [['n.', '小部分，少量；分数，小数；派系，碎片']],
  commerce: [['n.', '商业，商务，贸易']],
  likeness: [['n.', '相似，相像；相似物；肖像，画像']],
  glow: [['n.', '光辉，光晕；热情，红光'], ['vi.', '发光，发热；洋溢，激动']],
  cafe: [['n.', '咖啡馆，小餐馆']],
  impact: [['n.', '影响，作用；冲击，撞击'], ['vt.', '对……产生影响；撞击，压紧']],
  eyebrow: [['n.', '眉毛，眉']],
  expertise: [['n.', '专业知识，专长，专业技能']],
  oven: [['n.', '烤箱，炉灶'], '[化] 烘箱'],
  revenue: [['n.', '收入，收益；税收，财政收入']],
  celebrity: [['n.', '名人，名流；名声，名气']],
  marine: [['adj.', '海洋的，海产的，海运的；船舶的'], ['n.', '水兵；海军陆战队士兵（Marine）']],
  dependent: [['adj.', '依赖的，依靠的；取决于……的；从属的'], ['n.', '依赖他人者，受抚养人']],
  charity: [['n.', '慈善，慈善事业；慈善机构；施舍；宽厚，宽容']],
  diplomat: [['n.', '外交官，外交家；有外交手腕的人，善于交际的人']],
  excess: [['n.', '过度，过量；超过，超额；剩余'], ['adj.', '过量的，额外的']],
  gorgeous: [['adj.', '极好的，迷人的；绚丽的，华丽的']],
  conceal: [['vt.', '隐藏，掩盖，隐瞒']],
  employ: [['vt.', '雇用，聘请；使用，利用'], ['n.', '雇用，使用（in employ）']],
  diversion: [['n.', '转移，改道；分散注意力；消遣，娱乐'], '[医] 转向'],
  largely: [['adv.', '主要地，大体上；大量地，很大程度上']],
  vibrant: [['adj.', '充满活力的，生机勃勃的；鲜艳的，醒目的；振动的，响亮的']],
  utter: [['adj.', '完全的，彻底的，十足的'], ['vt.', '说出，发出（声音）；表达']],
  tribute: [['n.', '致敬，颂词；贡品，贡物；礼物']],
  cute: [['adj.', '可爱的，漂亮的；聪明的，机灵的']],
  organ: [['n.', '器官；风琴；机构，机关；元件']],
  interface: [['n.', '界面，接触面；接口']],
  holder: [['n.', '持有人，持有者；支架，容器']],
  magnificent: [['adj.', '壮丽的，宏伟的；极好的，华丽的']],
  // Rework (2026-12-21): headword-keyed fixes from independent blind review + F5a/F5b.
  deck: [['n.', '甲板；一副（纸牌）；演示文稿'], ['vt.', '装饰，打扮']],
  execute: [['vt.', '执行，实施，实行；处死，依法处决']],
  fatal: [['adj.', '致命的，致死的；重大的，决定性的；毁灭性的']],
  incidence: [['n.', '发生，发生率，发病率；影响，影响范围；入射，入射角']],
  essential: [['adj.', '必不可少的，极其重要的；本质的，基本的'], ['n.', '要素，要点；必需品']],
  manifest: [['adj.', '明显的，显而易见的'], ['vt.', '表明，显现，显示'], ['vi.', '显现，出现'], ['n.', '载货单，运货单；旅客名单']],
  next: [['adj.', '下一个的，紧接着的；其次的；贴近的'], ['adv.', '然后，接着；下次；次于'], ['n.', '下一个（人或事物）']],
  normally: [['adv.', '通常，一般，正常地；按惯例']],
  corps: [['n.', '军，军团；兵种；（专业）团体，队']],
  grim: [['adj.', '严峻的，黯淡的，令人沮丧的；冷酷的，残忍的；坚强的，不屈的']],
  organize: [['vt.', '组织，安排；整理，整理思路；筹办，举办'], ['vi.', '组织起来，成立组织']],
  prospect: [['n.', '前景，可能性；展望，预期；景色'], ['vt.', '勘探，勘察'], ['vi.', '勘探，勘察']],
  don: [['n.', '（英国大学的）导师，院士；西班牙贵族，先生'], ['vt.', '穿上，戴上']],
  overtake: [['vt.', '超过，超越；赶上；突然降临于，压倒']],
  boast: [['vt.', '以拥有……为荣，拥有（值得自豪的事物）；夸口说'], ['vi.', '自夸，吹嘘'], ['n.', '自夸，吹嘘；引以为豪的事物']],
  // Rework F5b batch 1 (pending 889 words 1-40, 2026-12-21).
  occupy: [['vt.', '占据，占用；占领；使忙于，使从事；担任（职位）']],
  anticipate: [['vt.', '预期，预料；预先考虑到；先于……行动']],
  bore: [['vt.', '使厌烦，使无聊；钻（孔）'], ['vi.', '钻孔'], ['n.', '令人厌烦的人（或事）；孔，口径']],
  capture: [['vt.', '捕获，俘获；抓住，吸引（注意力）；夺取'], ['n.', '捕获，捕获物']],
  comply: [['vi.', '遵守，服从；照做，顺从（常与 with 连用）']],
  convert: [['vt.', '转换，转化；兑换；改变（信仰）'], ['vi.', '转变，改变信仰'], ['n.', '皈依者，改变信仰者']],
  entitle: [['vt.', '给……权利（或资格）；给（书、文章等）题名，称作']],
  hop: [['vi.', '单脚跳，跳跃；急速移动'], ['vt.', '跃过，跳上'], ['n.', '单脚跳，跳跃；短途旅行']],
  induce: [['vt.', '引起，诱发；诱导，劝说；归纳出；感应']],
  overwhelm: [['vt.', '压倒，使不知所措；淹没；制服']],
  accommodate: [['vt.', '容纳；为……提供住宿（或空间）；满足（需求）；使适应'], ['vi.', '适应']],
  blend: [['v.', '混合，融合'], ['n.', '混合，融合；混合物']],
  bullet: [['n.', '子弹，枪弹；项目符号，要点']],
  chill: [['n.', '寒冷，寒意'], ['adj.', '寒冷的，冷漠的'], ['vt.', '使变冷，冰镇；使心寒'], ['vi.', '变冷']],
  closer: [['adj.', '更近的；更仔细的（close 的比较级）'], ['adv.', '更近地'], ['n.', '关闭者，闭合器']],
  commission: [['n.', '委员会；佣金，回扣；委托，委任'], ['vt.', '委任；委托制作，委托（某人）做']],
  commute: [['vi.', '通勤，经常乘车往返'], ['vt.', '交换，折偿，减轻（刑罚）'], ['n.', '通勤，上下班路程']],
  contend: [['vt.', '主张，认为'], ['vi.', '竞争，争夺；对付，应对（contend with）']],
  depression: [['n.', '抑郁（症），消沉，沮丧；不景气，萧条；洼地，凹陷']],
  disrupt: [['vt.', '扰乱，打乱；使中断；使分裂，瓦解']],
  drawn: [['adj.', '被吸引的；疲惫的，憔悴的；拔出的'], ['v.', '拉，画，吸引（draw 的过去分词）']],
  // Rework F5b batch 2 (pending 889 words 41-80, 2026-12-21).
  elite: [['n.', '精英，中坚分子'], ['adj.', '精英的，顶尖的']],
  engage: [['vt.', '使参与，吸引（注意力）；雇用'], ['vi.', '参与，从事；答应，订婚']],
  engagement: [['n.', '参与，投入；订婚；约会，约定；交战']],
  evolve: [['vi.', '演变，逐渐发展；进化'], ['vt.', '使发展，使进化']],
  extend: [['vt.', '延长；扩大，扩展；伸出；提供，给予'], ['vi.', '延伸，伸展']],
  facility: [['n.', '设施，设备；场所，机构；天赋，熟练']],
  forge: [['vt.', '建立，缔结；锻造；伪造'], ['n.', '熔炉，铁工厂']],
  frame: [['n.', '框架，构架；框；体格；时间范围'], ['vt.', '构成，设计，制定；给……加框；措辞，表达；陷害']],
  grid: [['n.', '网格，格子；电网，输电网；栅栏']],
  harness: [['vt.', '利用，驾驭；给……套挽具'], ['n.', '马具，挽具；安全带']],
  knit: [['v.', '编织，针织；使紧密结合'], ['n.', '编织物，针织品']],
  held: [['v.', '握住；举办；持有；认为（hold 的过去式和过去分词）'], ['adj.', '普遍持有的，被广泛认为的']],
  // Rework F5b batch 3 (pending 889 words 81-120, 2026-12-21).
  obsession: [['n.', '执念，着迷；困扰，强迫观念']],
  outlet: [['n.', '出口，出路；插座；发泄途径；销售点，经销店；媒体机构']],
  perfectionism: [['n.', '完美主义；至善论，过度追求尽善尽美']],
  spark: [['n.', '火花，火星；一丝（希望或灵感）；活力'], ['vt.', '引发，激发；鼓舞'], ['vi.', '闪光，发火花']],
  struck: [['adj.', '受……影响的，遭受……打击的'], ['v.', '打击，碰撞，打动（strike 的过去式和过去分词）']],
  supportive: [['adj.', '支持的，支援的；给予帮助的，鼓励的']],
  vulnerable: [['adj.', '易受伤害的，脆弱的；易受影响的；易受攻击的']],
  bind: [['vt.', '捆绑，绑；约束，使负有责任；装订；使结合'], ['vi.', '凝固，黏合']],
  despite: [['prep.', '虽然，尽管'], ['n.', '轻视，蔑视']],
  driven: [['adj.', '受驱动的，有动力的；有紧迫感的'], ['v.', 'drive 的过去分词']],
  echo: [['n.', '回声，回音'], ['vi.', '回响；随声附和'], ['vt.', '回应，重复，摹仿']],
  // Rework F5b batch 4 (pending 889 words 121-160, 2026-12-21).
  favor: [['n.', '帮助，恩惠；好感，喜爱；支持，赞成'], ['vt.', '支持，赞成；偏爱，有利于；赐予']],
  flavor: [['n.', '风味，滋味；特色，气氛'], ['vt.', '给……调味（或增添风味）']],
  fruitful: [['adj.', '富有成效的，有成果的；结果实的，多产的']],
  gadget: [['n.', '小工具，小装置；小玩意儿']],
  intensive: [['adj.', '密集的，集中的；加强的，强化的；精深的']],
  justify: [['vt.', '证明……正当（合理）；为……辩护；证明合法']],
  mall: [['n.', '购物中心，大型商场；步行商业街；林荫路']],
  oversee: [['vt.', '监督，督导；俯瞰，俯视']],
  // Rework F5b batch 5 (pending 889 words 161-200, 2026-12-21).
  perfectionist: [['n.', '完美主义者；过分追求尽善尽美的人']],
  prior: [['adj.', '先前的，在前的；优先的，更重要的'], ['n.', '小隐修院院长，大隐修院副院长']],
  recreate: [['vt.', '再现，重现；再创造'], ['vi.', '休养，消遣']],
  scary: [['adj.', '可怕的，吓人的；令人担忧的']],
  substantial: [['adj.', '大量的，实质性的；重大的，可观的；结实的，牢固的'], ['n.', '重要材料（或事物），有实际价值的东西']],
  sustainable: [['adj.', '可持续的，可长期维持的；足可支撑的']],
  tech: [['n.', '科技，技术；技术学院（学校）']],
  administer: [['vt.', '管理，掌管；执行，实施；给予（药物），施用'], ['vi.', '管理，给予帮助']],
  analogy: [['n.', '类比，比喻；相似，类似']],
  appliance: [['n.', '家用电器，器具，装置；应用']],
  chip: [['n.', '芯片，集成电路片；碎片，薄片；薯条'], ['vt.', '削，切；削下碎片'], ['vi.', '削下碎片']],
  cognition: [['n.', '认知，认知能力；认识，认识的结果']],
  derive: [['vt.', '获得，取得；推导'], ['vi.', '源自，起源于（derive from）']],
  dictate: [['vt.', '规定，决定；命令；口述，使听写'], ['vi.', '听写，口述'], ['n.', '命令，指令，规定']],
  // Rework R2 (2026-12-21): R2 independent review corrections + J05 sample words.
  instance: [['n.', '例子，实例；情况，场合'], ['vt.', '引以为例，举例说明']],
  bother: [['vt.', '打扰，麻烦；使烦恼，使不安；费心（做某事）'], ['vi.', '费心，操心；烦恼'], ['n.', '麻烦；令人讨厌的人（或事）']],
  safer: [['adj.', '更安全的，更稳妥的（safe 的比较级）']],
  awful: [['adj.', '糟糕的，极坏的；可怕的，骇人的；令人不快的']],
  coincide: [['vi.', '同时发生；一致，符合；重合']],
  devastate: [['vt.', '彻底摧毁，毁坏；使震惊，使悲痛欲绝']],
  juncture: [['n.', '关头，关键时刻；接合，连接，接合处']],
  somehow: [['adv.', '以某种方式，设法；不知为什么，不知何故']],
  circular: [['adj.', '圆形的，环形的；循环的；迂回的，间接的'], ['n.', '传单，通告，广告页']],
  marital: [['adj.', '婚姻的，夫妻的']],
  whistle: [['n.', '口哨；汽笛；哨声，呼啸声'], ['vi.', '吹口哨；鸣汽笛；发呼啸声'], ['vt.', '用口哨吹出；吹哨示意']],
  lunar: [['adj.', '月的，月球的；阴历的，农历的']],
  productive: [['adj.', '多产的，生产能力强的；富有成效的，高效的']],
  employment: [['n.', '雇用，就业；职业，工作']],
  hijack: [['vt.', '劫持（飞机、车辆等）；强行控制，操纵；抢劫']],
  // R2-named pending sample words (2026-12-21): reviewed from the R2 fresh sample/audit lists.
  enzyme: [['n.', '酶']],
  fake: [['n.', '假货，赝品；骗子'], ['adj.', '假的，伪造的'], ['vt.', '伪造，假冒；假装']],
  release: [['vt.', '释放，放开；排放；发布，发行；解除，缓解'], ['n.', '释放；发布，发行；新发行的产品']],
  hidden: [['adj.', '隐藏的，隐秘的；难以发现的']],
  amid: [['prep.', '在……之中，在……期间；被……围绕']],
  collapse: [['n.', '倒塌，坍塌；崩溃，瓦解；骤降'], ['vi.', '倒塌，坍塌；崩溃，瓦解；突然昏倒'], ['vt.', '使倒塌；折叠']],
  miracle: [['n.', '奇迹，奇事；令人惊奇的成就']],
  forum: [['n.', '论坛，讨论会；公开讨论的场所']],
  pursue: [['vt.', '追求，从事，继续；追赶，追捕']],
  outlook: [['n.', '观点，看法；前景，展望；景色']],
  hemisphere: [['n.', '半球；（地球或大脑的）半球']],
  feasible: [['adj.', '可行的，行得通的，切合实际的']],
  campus: [['n.', '（大学）校园；校区']],
  desirable: [['adj.', '令人向往的，可取的；值得拥有的']],
  mystery: [['n.', '神秘，奥秘；谜，神秘的事物；推理小说']],
  ethic: [['n.', '道德规范，伦理；职业道德']],
  household: [['n.', '家庭，一家人；家务'], ['adj.', '家庭的，家用的；家喻户晓的']],
  perfection: [['n.', '完美，完善；尽善尽美']],
  vanish: [['vi.', '消失，不见；突然消失']],
  stimulate: [['vt.', '刺激，激励，鼓舞；促进'], ['vi.', '起刺激作用']],
  emit: [['vt.', '发出，散发（光、热、声音等）；排放']],
  clarity: [['n.', '清楚，明晰；清晰度']],
  ineffective: [['adj.', '无效的，不起作用的，效率低的']],
  capability: [['n.', '能力，才能；性能，功能']],
  intangible: [['adj.', '无形的，难以捉摸的；难以明了的'], ['n.', '无形资产']],
  horror: [['n.', '恐怖，惊骇；令人恐惧的人（或事）']],
  solidarity: [['n.', '团结，团结一致；相互支持']],
  optimism: [['n.', '乐观，乐观主义，乐观情绪']],
  annual: [['adj.', '每年的，一年一次的；全年的；一年生的'], ['n.', '年刊，年报；一年生植物']],
  recipient: [['n.', '接受者，领受者；接收方'], ['adj.', '接受的，领受的']],
  discrepancy: [['n.', '差异，不符，不一致；出入']],
  temporary: [['adj.', '暂时的，临时的；短暂的'], ['n.', '临时工，临时雇员']],
  corporate: [['adj.', '公司的，企业的；法人的；共同的']],
  chancellor: [['n.', '（德国、奥地利等国）总理；大学校长；（英）大臣，司法官']],
  hurl: [['vt.', '用力投掷，猛扔；大声说出'], ['n.', '用力的投掷']],
  temporal: [['adj.', '时间的；暂时的，世俗的'], ['n.', '世俗事务，现世事物']],
  famine: [['n.', '饥荒，饥馑；严重短缺']],
  financing: [['n.', '融资，筹资；理财；资金']],
  adhesive: [['adj.', '黏着的，有黏性的'], ['n.', '黏合剂，胶粘剂']],
  grain: [['n.', '谷物，谷粒；颗粒；纹理；本质'], ['v.', '（使）成谷粒']],
  create: [['vt.', '创造，创作；创建，引起，任命']],
  establishment: [['n.', '建立，设立；机构，企业；当权派']],
  patrol: [['n.', '巡逻，巡视；巡逻队，巡逻员'], ['v.', '巡逻，巡视']],
  jury: [['n.', '陪审团；评判委员会']],
  pudding: [['n.', '布丁；甜点']],
  emigrate: [['vi.', '移居国外，移民']],
  party: [['n.', '聚会，宴会；政党，党派；一方，当事人；团体'], ['v.', '参加聚会，举行聚会']],
  theory: [['n.', '理论，学说，原理；观点，推测']],
  deliver: [['vt.', '递送，交付；发表（演讲）；履行（诺言）；接生；给予（打击等）']]
};

export const contentReviewPhonetics = {
  invalid: 'ɪnˈvælɪd',
  longer: 'ˈlɒŋɡə(r)',
  mayor: 'meə(r)',
  employee: 'ɪmˈplɔɪiː',
  cafe: 'ˈkæfeɪ',
  celebrity: 'səˈlebrəti',
  normally: 'ˈnɔːməli',
  corps: 'kɔː',
  organize: 'ˈɔːɡənaɪz',
  awful: 'ˈɔːfəl',
  circular: 'ˈsɜːkjələ',
  whistle: 'ˈwɪsəl'
};

// Rework (2026-12-21): English-definition overrides where upstream WordNet/ECDICT
// picked a narrow or malformed sense (deck slang, execute punishment-only, manifest,
// grim, don, harder's truncated second sense).
export const contentReviewEnSenses = {
  harder: [
    ['adj.', 'not easy; requiring great physical or mental effort to accomplish or comprehend or endure'],
    ['adj.', 'resisting weight or pressure']
  ],
  deck: [
    ['n.', 'a flat platform forming the floor of a ship or boat'],
    ['n.', 'a complete set of playing cards; a presentation of slides (slide deck)']
  ],
  execute: [
    ['v.', 'carry out or put into effect (a plan, order, or command)'],
    ['v.', 'kill as a legally authorized punishment']
  ],
  fatal: [
    ['adj.', 'causing death'],
    ['adj.', 'causing ruin or disaster; decisive']
  ],
  manifest: [
    ['adj.', 'clear or obvious to the eye or mind'],
    ['v.', 'show or demonstrate clearly']
  ],
  grim: [
    ['adj.', 'very serious, gloomy, or depressing'],
    ['adj.', 'stern and unrelenting']
  ],
  don: [
    ['v.', 'put on (a garment)'],
    ['n.', 'a senior member or fellow of a university, especially at Oxford or Cambridge']
  ],
  // Rework F5b batches 1-5: English definitions aligned with curated Chinese senses.
  bore: [['v.', 'make a hole in something with a drill'], ['v.', 'cause someone to feel bored or tired']],
  capture: [['v.', 'succeed in catching or seizing'], ['v.', 'attract and hold (attention or interest)']],
  convert: [['v.', 'change from one form, system, or belief to another'], ['v.', 'exchange money into another currency']],
  hop: [['v.', 'jump lightly, especially on one foot'], ['v.', 'get on or off a vehicle quickly']],
  closer: [['adj.', 'nearer in distance or time (comparative of close)'], ['adj.', 'more careful or attentive (comparative of close)']],
  drawn: [['adj.', 'attracted or interested in something'], ['adj.', 'looking tired or strained']],
  elite: [['n.', 'a group of people with the highest status or ability'], ['adj.', 'belonging to or regarded as the best or most skilled']],
  engage: [['v.', 'participate or become involved in'], ['v.', 'attract and hold someone’s attention']],
  engagement: [['n.', 'the act of participating or being involved'], ['n.', 'an agreement to marry someone']],
  forge: [['v.', 'create or build (a strong relationship)'], ['v.', 'shape metal by heating and hammering']],
  intact: [['adj.', 'complete and undamaged; not missing any part'], ['adj.', 'unchanged or preserved in its original state']],
  render: [['v.', 'cause to become or be in a particular state'], ['v.', 'provide or give (assistance, a service, etc.)']],
  spark: [['v.', 'trigger or stimulate (interest or debate)'], ['n.', 'a small flash of light or a trace of something']],
  bind: [['v.', 'tie or fasten with a rope or band'], ['v.', 'create social or emotional ties; unite']],
  despite: [['prep.', 'in spite of; although'], ['n.', 'contemptuous disregard']],
  driven: [['adj.', 'motivated or guided by a particular factor'], ['adj.', 'having great energy and determination']],
  echo: [['v.', 'repeat or reflect what someone else says or does'], ['n.', 'a repeated sound reflected from a surface']],
  flavor: [['n.', 'the distinctive taste of a food or drink'], ['n.', 'a distinctive quality or atmosphere']],
  // Rework R2 (2026-12-21): align English definitions with the corrected Chinese senses.
  instance: [['n.', 'an example or single occurrence of something'], ['n.', 'a particular situation or set of circumstances']],
  bother: [['v.', 'cause annoyance, worry, or inconvenience to'], ['v.', 'take the trouble to do something']],
  safer: [['adj.', 'free from danger or the risk of harm (comparative of safe)'], ['adj.', '(of an undertaking) secure from risk']],
  prospect: [['n.', 'the possibility of future success'], ['v.', 'search or explore for something desirable (such as minerals)']],
  boast: [['v.', 'show off or speak with excessive pride'], ['v.', 'possess or have (something worth boasting about)']],
  awful: [['adj.', 'very bad, unpleasant, or of poor quality'], ['adj.', 'causing fear or dread']],
  coincide: [['v.', 'occur at the same time'], ['v.', 'be the same or agree exactly']],
  devastate: [['v.', 'destroy or ruin completely'], ['v.', 'cause severe shock or grief to']],
  juncture: [['n.', 'a particular point in time, especially a critical one'], ['n.', 'a place or point where things join']],
  somehow: [['adv.', 'in some unspecified way or manner'], ['adv.', 'for some unspecified reason']],
  circular: [['adj.', 'having the shape of a circle; moving in a circle'], ['n.', 'a printed advertisement or notice distributed to many people']],
  marital: [['adj.', 'relating to marriage']],
  whistle: [['n.', 'a clear high sound made by forcing air through the lips or a device'], ['v.', 'make a whistle; blow a whistle']],
  lunar: [['adj.', 'of or relating to the moon'], ['adj.', 'of or relating to the lunar calendar']],
  hijack: [['v.', 'seize control of (a vehicle or an account) by force or trickery'], ['n.', 'the act of hijacking a vehicle or account']],
  online: [['adj.', 'connected to a computer network or available through a computer'], ['adv.', 'by means of a computer network']],
  // R2-named pending sample words (2026-12-21): English definitions aligned with curated Chinese senses.
  enzyme: [['n.', 'a protein produced by cells that acts as a catalyst in biochemical reactions']],
  fake: [['adj.', 'not genuine or real; counterfeit'], ['n.', 'a copy or imitation intended to deceive']],
  release: [['v.', 'set free or allow to escape'], ['v.', 'make available to the public; issue']],
  hidden: [['adj.', 'not visible or known; concealed'], ['adj.', 'difficult to find or detect']],
  amid: [['prep.', 'in the middle of; surrounded by']],
  collapse: [['v.', 'fall down suddenly or fail completely'], ['n.', 'a sudden fall or failure']],
  miracle: [['n.', 'an amazing or wonderful event'], ['n.', 'a remarkable achievement']],
  forum: [['n.', 'a meeting or place for open discussion'], ['n.', 'an online discussion site']],
  pursue: [['v.', 'follow or chase; try to achieve'], ['v.', 'carry on or engage in (an activity)']],
  outlook: [['n.', 'a point of view or attitude'], ['n.', 'the prospect for the future']],
  hemisphere: [['n.', 'half of a sphere or globe'], ['n.', 'either half of the brain']],
  feasible: [['adj.', 'possible to do; achievable with the means available']],
  campus: [['n.', 'the grounds and buildings of a university or school']],
  desirable: [['adj.', 'worth having or wanting; advisable']],
  mystery: [['n.', 'something that is difficult to understand or explain'], ['n.', 'a story about a crime and its solution']],
  ethic: [['n.', 'a set of moral principles guiding conduct']],
  household: [['n.', 'all the people living together in a house'], ['adj.', 'relating to a home or family']],
  perfection: [['n.', 'the state of being free from flaws'], ['n.', 'the act of making something perfect']],
  vanish: [['v.', 'disappear suddenly or completely'], ['v.', 'cease to exist']],
  stimulate: [['v.', 'encourage or inspire activity or growth'], ['v.', 'cause a response in an organ or tissue']],
  emit: [['v.', 'give off or send out (light, heat, gas, sound, etc.)']],
  clarity: [['n.', 'the quality of being clear and easy to understand']],
  ineffective: [['adj.', 'not producing the intended effect']],
  capability: [['n.', 'the power or ability to do something'], ['n.', 'a feature or capacity of a system']],
  intangible: [['adj.', 'not physical or able to be touched'], ['n.', 'an asset without physical form']],
  horror: [['n.', 'a feeling of intense fear or shock'], ['n.', 'something that causes fear or disgust']],
  solidarity: [['n.', 'unity and mutual support among people with a shared aim']],
  optimism: [['n.', 'the tendency to expect the best outcome']],
  annual: [['adj.', 'happening once a year'], ['n.', 'a book published once a year']],
  recipient: [['n.', 'a person who receives something']],
  discrepancy: [['n.', 'a difference between things that should agree']],
  temporary: [['adj.', 'lasting for only a limited time'], ['n.', 'a worker hired for a short period']],
  corporate: [['adj.', 'relating to a corporation or company'], ['adj.', 'shared by a group']],
  chancellor: [['n.', 'the head of a government in some countries'], ['n.', 'the ceremonial head of a university']],
  hurl: [['v.', 'throw forcefully'], ['n.', 'a forceful throw']],
  temporal: [['adj.', 'relating to time'], ['adj.', 'not eternal; worldly']],
  famine: [['n.', 'a severe shortage of food causing widespread hunger']],
  financing: [['n.', 'the act of providing or raising money for a purpose']],
  adhesive: [['adj.', 'tending to stick or adhere'], ['n.', 'a substance used for sticking things together']],
  grain: [['n.', 'a small seed, especially of a cereal crop'], ['n.', 'the texture or pattern of a material']],
  create: [['v.', 'bring something into existence'], ['v.', 'cause something to happen']],
  establishment: [['n.', 'the act of founding or setting up'], ['n.', 'a business or organization']],
  patrol: [['n.', 'the act of guarding an area by moving around it'], ['v.', 'move around an area to guard or inspect it']],
  jury: [['n.', 'a group of citizens who decide a case in court'], ['n.', 'a group chosen to judge a competition']],
  pudding: [['n.', 'a sweet dish eaten at the end of a meal'], ['n.', 'a soft cooked food']],
  emigrate: [['v.', 'leave one country to settle in another']],
  party: [['n.', 'a social gathering for enjoyment'], ['n.', 'an organized political group']],
  theory: [['n.', 'a system of ideas explaining something'], ['n.', 'an idea or opinion based on limited evidence']],
  deliver: [['v.', 'take goods or letters to a destination'], ['v.', 'give a speech or fulfil a promise']]
};

// Review notes are evidence for the audit ledger (not runtime UI copy).
export const reviewedWords = {
  judgment: {
    conclusion: '修订：首义改为“判断，判断力”，移除误置的 [医] 领域标签，保留法律“判决，裁决”义；与 Good judgment / pass judgment on / exercise sound judgment 例句与搭配一致。',
    basis: '原 ECDICT 释义（裁判/宣告/判决书 + [医] 判断）、扩展搭配与原创例句逐项对照'
  },
  enrich: {
    conclusion: '修订：首义改为“丰富，充实”，保留“使富裕/使富足/使肥沃”；与 enrich vocabulary / life 搭配及例句一致。',
    basis: '原 ECDICT 仅列使富足/使肥沃，扩展例句为丰富词汇量'
  },
  disable: {
    conclusion: '修订：将常用现代义“禁用，关闭（设备或功能）”前置，保留“使失去能力，使残废”；与 disable notifications/例句一致。',
    basis: '原 ECDICT 首义为残废，扩展例句为关闭弹窗提醒'
  },
  extinction: {
    conclusion: '修订：首义改为“灭绝，绝种”，保留消失/消灭/废止与 [化] 消光；与 face/mass extinction 及例句一致。',
    basis: '原 ECDICT 首义仅列消失/消灭，扩展例句与搭配均为灭绝'
  },
  invalid: {
    conclusion: '修订：首义改为形容词“无效的，作废的；站不住脚的”，保留名词“病人，病弱者”；主音标改为形容词读音，扩展保留名词异读。',
    basis: '原 ECDICT 将名词“病人”置前且单音标与形容词义不符；扩展 pronunciation/例句按形容词“无效的”使用'
  },
  odd: {
    conclusion: '修订：常用义“奇怪的，古怪的”前置，保留奇数/零散等义；移除“against all odds”误作本词条例句，改为含 odd 的形容词例句。',
    basis: '原 ECDICT 首义为奇数且扩展例句实际使用名词 odds'
  },
  turnover: {
    conclusion: '修订：营业额、人员流动率、周转等常用义前置，翻倒/酥饼/可翻转义保留；补充原创例句与搭配，均对应营业额/人员流动率。',
    basis: '原 ECDICT 将翻倒/半圆酥饼列在营业额之前且无扩展例句'
  },
  exhaustive: {
    conclusion: '修订：常用义“详尽的，彻底的，无遗漏的”前置，保留消耗/枯竭义；与 confusables 中 exhaustive research 说明一致。',
    basis: '原 ECDICT 首义为消耗的，扩展易混辨析指向详尽彻底'
  },
  exhaustion: {
    conclusion: '修订：常用义“筋疲力尽，疲惫不堪”前置，保留耗尽/抽空及 [化] 抽空；与动词 exhaust 搭配一致。',
    basis: '原 ECDICT 将抽空/耗尽置前，现代学习语境以疲惫为主'
  },
  valid: {
    conclusion: '修订：统一为“有效的，有法律效力的；有根据的，站得住脚的；正当的，合理的”，去除重复的 [经] 标签与绕口首义。',
    basis: '原 ECDICT 首义“有确实根据的”与 valid/invalid 扩展对照不够直接'
  },
  address: {
    conclusion: '保留并复核：首义“地址；演说”，动词“处理，应对；向……讲话”可达，[计] 地址保留；与 address a problem / email address 扩展一致。',
    basis: '对照原 ECDICT、扩展搭配、双语例句与 secondarySenses'
  },
  approach: {
    conclusion: '保留并复核：首义“方法，途径；接近”，动词“靠近；着手处理；与……接洽”可达；与 approach a problem / take a systematic approach 一致。',
    basis: '对照原 ECDICT、扩展搭配、双语例句与 secondarySenses'
  },
  career: {
    conclusion: '保留并复核：n. 职业，生涯，事业；扩展例句与搭配一致；不再关联 care/careerism 等拼写误连派生。',
    basis: '对照扩展搭配与例句，核对派生词关系'
  },
  display: {
    conclusion: '保留并复核：vt. 展示，陈列，显示；n. 展示，陈列；显示器；扩展搭配与例句一致；不再关联 play。',
    basis: '对照扩展搭配与例句，核对派生词关系'
  },
  floor: {
    conclusion: '保留并复核；并按 F5a 合并重复的同词性 n. 行（地板，楼层，底部，底价，地面，基底），保留 vt. 铺地板，打倒与 [计] 基底；不再关联人名 flo。',
    basis: '对照原 ECDICT 英文释义、F5a 去重规则与派生词关系'
  },
  tense: {
    conclusion: '保留并复核：adj. 紧张的，拉紧的；v. 使紧张；n. 时态；不再把 intense 标为否定派生。',
    basis: '对照原 ECDICT 英文释义、扩展辨析与派生词关系'
  },
  intense: {
    conclusion: '保留并复核：adj. 非常的，强烈的，紧张的，热情的；保留同根 intensity/intensify，不再关联 tense 作去前缀基础词。',
    basis: '对照原 ECDICT 英文释义、扩展搭配与例句，核对派生词关系'
  },
  record: {
    conclusion: '保留并复核：名词“记录/最高纪录/唱片/履历”与动词“记录/录音”分列，分词性读音与例句一致；不再把 cord 当基础词。',
    basis: '对照扩展 pronunciation、例句与搭配，核对派生词关系'
  },
  present: {
    conclusion: '保留并复核：形容词“目前的/在场的”、名词“礼物/现在”、动词“展示/提出/颁发”及分词性读音、例句一致；不再把 represent 当派生词。',
    basis: '对照扩展 pronunciation、例句与搭配，核对派生词关系'
  },
  issue: {
    conclusion: '保留并复核：名词“问题/议题/一期刊物”、动词“发布/颁发/发行”；搭配与例句一致。',
    basis: '对照原 ECDICT 与扩展搭配、例句、secondarySenses'
  },
  fossil: {
    conclusion: '保留并复核：名词“化石，古物”与形容词“化石的，陈腐的”清晰，fossil fuels 搭配与例句一致。',
    basis: '对照原 ECDICT 英文释义与扩展搭配、例句'
  },
  exhaust: {
    conclusion: '保留并复核：名词“排气，废气/装置”、动词“耗尽，使精疲力尽”均可查，vehicle exhaust 与 exhaust natural resources 搭配正确；派生词收缩为人工词族。',
    basis: '对照原 ECDICT、扩展搭配/例句及派生关系'
  },
  longer: {
    conclusion: '修订：补全“更长的；更久的”形容词义，音标由异常拼接的“ˈlɔŋɡə ˈlɔːŋ-”改为标准比较级读音；扩展 no longer 例句正确。',
    basis: '2026-12-21 盲抽复核：原 ECDICT 音标含悬空连字符，且仅列 adv. 比较久'
  },
  mayor: {
    conclusion: '修订音标为 meə(r)；释义“市长”与例句/搭配一致。',
    basis: '2026-12-21 盲抽复核：核对标准英式读音与扩展例句'
  },
  employee: {
    conclusion: '修订音标为 ɪmˈplɔɪiː；释义“雇员，员工，职员”与例句/搭配一致。',
    basis: '2026-12-21 盲抽复核：原音标含 ɒi 异常拼写'
  },
  cruise: {
    conclusion: '修订：补充动词“乘船游览；巡航”，名词首义调整为“乘船游览，游轮旅行；巡航，巡弋”；与 go on a cruise / river cruise 例句一致。',
    basis: '2026-12-21 盲抽复核：原 ECDICT 仅列名词且英文释义含动词用法'
  },
  dispute: {
    conclusion: '修订：补充动词“对……提出异议，质疑；争论，辩驳”，名词补全“争端，纠纷”；与 billing dispute / labor dispute 搭配一致。',
    basis: '2026-12-21 盲抽复核：原 ECDICT 仅有名词，词形表却含 disputed/disputing'
  },
  cope: {
    conclusion: '修订：将常用义“应付，处理（cope with）”前置，保留“竞争，对抗”与名词“长袍，法衣”；与 cope with pressure 例句/搭配一致。',
    basis: '2026-12-21 盲抽复核：原首义为“竞争”，扩展例句为应对压力'
  },
  incentive: {
    conclusion: '修订：释义改为“激励，刺激；动机；奖励措施”，保留形容词“激励的，刺激的”；与 financial/tax incentive 例句一致。',
    basis: '2026-12-21 盲抽复核：原仅“动机”，例句为明确激励'
  },
  trigger: {
    conclusion: '修订：动词“引起，触发”前置，名词补全“起因，触发因素”，保留扳机/触发器与 [计] 触发开关；与 trigger a chain reaction 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为技术名词“触发器”，扩展例句为动词'
  },
  offender: {
    conclusion: '修订：词序改为“违法者，罪犯；冒犯者，得罪人的人”，与 first-time offender 例句/搭配一致。',
    basis: '2026-12-21 盲抽复核：原首义“罪犯”可保留但“无礼的人”居中不自然'
  },
  fertile: {
    conclusion: '修订：首义改为“肥沃的，富饶的”，保留“能生育的，可繁殖的；富有创造力的”，移除重复 [医] 标签；与 fertile soil 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为“可繁殖的”，扩展搭配为土壤肥沃'
  },
  economist: {
    conclusion: '修订：统一为“经济学家，经济学者”，移除重复 [经] 标签；与 labor economists 例句一致。',
    basis: '2026-12-21 盲抽复核：原词条重复列“经济学家”且标签冗余'
  },
  ethnic: {
    conclusion: '修订：首义改为“种族的，民族的；少数民族的”，移除重复 [医] 标签；与 ethnic communities 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [医] 标签与普通义重复'
  },
  initiate: {
    conclusion: '修订：改为动词“开始，发起；使初步了解，引导”、名词“新加入者，入门者”、形容词“新加入的”；与 initiate a conversation 例句一致。',
    basis: '2026-12-21 盲抽复核：原名词“入会，开始”与词性不符'
  },
  highlight: {
    conclusion: '修订：首义“最精彩的部分，亮点”与动词“强调，突出；标出，照亮”，移除重复 [计] 标签；与 the highlight of the trip / highlight evidence 一致。',
    basis: '2026-12-21 盲抽复核：原首义“加亮区”技术化且例句为动词'
  },
  mood: {
    conclusion: '修订：改为“心情，情绪；气氛，基调；（语法）语气”，移除重复 [医] 标签；与 in a good mood 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义“生气/基调”混入过时义且缺语法语气'
  },
  perception: {
    conclusion: '修订：改为“感知，知觉；看法，认识；洞察力”，移除重复 [医] 标签；与 public perception 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“获取”不自然，扩展例句为看法/感知'
  },
  promotion: {
    conclusion: '修订：改为“晋升，晋级；促销，推广；促进，增进”，移除重复 [经] 标签；与 team-lead promotion / sales promotion 一致。',
    basis: '2026-12-21 盲抽复核：原释义含“创建”错误且把促销放领域标签'
  },
  genius: {
    conclusion: '修订：改为“天才，天赋；天才人物；时代精神，特点”，移除不准确的 [医] 特征标签；与 creative genius 例句一致。',
    basis: '2026-12-21 盲抽复核：原“神魔”与 [医] 特征偏离常用义'
  },
  ensure: {
    conclusion: '修订：改为“确保，保证；使确信”，移除重复 [经] 标签；与 ensure data security 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“确定/保护”不如确保准确'
  },
  younger: {
    conclusion: '修订：形容词“较年轻的，年纪较小的”前置，保留名词“年纪较小者，晚辈”；与 younger cousins 例句一致。',
    basis: '2026-12-21 盲抽复核：原名词置前而扩展例句为形容词'
  },
  infrastructure: {
    conclusion: '修订：改为“基础设施，基础结构”，移除重复 [经] 标签；与 urban infrastructure 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“基础结构”不如基础设施自然'
  },
  implement: {
    conclusion: '修订：动词“实施，执行，实现”前置，保留名词“工具，器具，手段”；与 implement policies 例句一致。',
    basis: '2026-12-21 盲抽复核：原名词置前而扩展例句为动词'
  },
  remarkable: {
    conclusion: '修订：改为“非凡的，显著的，值得注意的”；与 remarkable achievement 例句一致。',
    basis: '2026-12-21 盲抽复核：原“不平常的”不够自然'
  },
  ditch: {
    conclusion: '修订：补充常用动词义“抛弃，放弃”，保留“在……开沟”和名词“沟渠”；与 ditch single-use cups / ditch a habit 一致。',
    basis: '2026-12-21 盲抽复核：原缺扩展例句中的“放弃”义'
  },
  assure: {
    conclusion: '修订：改为“向……保证，使确信；确保，保障”，移除重复 [法] 标签；与 assure someone of success 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义“弄清楚/担保”不自然'
  },
  exclude: {
    conclusion: '修订：首义改为“排除，不包括；排斥”，保留 [医] 除外（诊断）；与 exclude irrelevant data 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“除外”不自然'
  },
  council: {
    conclusion: '修订：改为“委员会，理事会；地方议会”，修正原“会议”误义；与 student council 例句一致。',
    basis: '2026-12-21 盲抽复核：council 是机构而非会议'
  },
  additional: {
    conclusion: '修订：改为“附加的，额外的，另外的”，移除重复且不准确的 [机] 标签；与 additional information 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [机] 标签与普通义重复'
  },
  liter: {
    conclusion: '修订：改为“升，公升”，合并重复 [化] 标签；与 one liter of water 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义公升与 [化] 升实为同一义'
  },
  tribe: {
    conclusion: '修订：改为“部落，宗族；一伙人，群体”，并将生物分类义标签由 [医] 改为 [生]；与 reading tribe 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [医] 分类标签不准确'
  },
  mode: {
    conclusion: '修订：保留“模式，方式，方法；风格”，移除重复 [计] 方式标签；与 reading mode 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 方式与普通义重复'
  },
  current: {
    conclusion: '修订：保留形容词“当前的，现在的；流行的，流通的”与名词“水流，气流；电流；趋势”，移除重复 [计] 标签；与 current trend 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 当前的与首义重复'
  },
  online: {
    conclusion: '修订：保留形容词“在线的，联网的”与副词“在网上”，移除重复 [计] 联机标签；与 online learning 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 联机与普通义重复'
  },
  code: {
    conclusion: '修订：保留名词“代码，编码；密码；法规，准则”与动词“编码，把……编成法典”，移除重复 [计] 代码标签；与 source code 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 代码与首义重复'
  },
  device: {
    conclusion: '修订：保留“设备，装置，仪器；策略，手段”，移除重复 [计] 设备标签；与 electronic device 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 设备与首义重复'
  },
  negative: {
    conclusion: '修订：保留“消极的，负面的；否定的；负的”及名词“否定；负数；底片”，移除重复 [计] 标签；与 negative feedback 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [计] 负数与普通义重复'
  },
  mere: {
    conclusion: '修订：常用形容词义“仅仅的，只不过的”前置，保留名词“小湖，池塘”；与 a mere five minutes 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为生僻名词“小湖”，扩展例句为形容词'
  },
  remedy: {
    conclusion: '修订：首义改为“疗法，药物；补救办法，解决办法”，动词改为“补救，纠正；治疗，改善”；与 simple remedy for wrong matches 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义把“药物”与“治疗”混杂，例句为解决办法'
  },
  sustainability: {
    conclusion: '修订：改为“可持续性，永续性；维持能力”；与 environmental sustainability 例句一致。',
    basis: '2026-12-21 盲抽复核：原“能维持性/永续性”不够常用'
  },
  loan: {
    conclusion: '修订：动词“借出，贷给；借入”修正“供应货款”笔误，名词保留贷款/借出；与 on short loan 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义“供应货款”疑似错字且词义局限'
  },
  orient: {
    conclusion: '修订：动词“使适应，使熟悉情况；确定方向，朝向”前置，保留形容词“东方的”与名词“东方”；与 orient themselves 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为名词“东方”，扩展例句为动词适应/定位'
  },
  colony: {
    conclusion: '修订：改为“殖民地；聚居地，群体”并把生物义标为 [生] 菌落，修正原 [医] 标签；与 seabird colony 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [医] 菌(集)落标签不准确且漏聚居群体义'
  },
  internal: {
    conclusion: '修订：改为“内部的，内在的；国内的；体内的”，移除重复 [医] 标签；与 internal audits 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“内在的”与 [医] 内的重复'
  },
  involve: {
    conclusion: '修订：改用“涉及，包含；使参与，牵涉；需要”，保留 [医] 累及，波及；与 tests involve tracking 例句一致。',
    basis: '2026-12-21 盲抽复核：原“使陷于/潜心于/包围”不贴合常见用法'
  },
  profitable: {
    conclusion: '修订：改为“有利可图的，赚钱的；有益的，合算的”，移除重复 [经] 标签；与 highly profitable business 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [经] 有利(可图)的与首义重复'
  },
  frustration: {
    conclusion: '修订：改为“挫败感，沮丧；挫折，阻碍，不满”，移除重复 [医] 标签；与 user frustration 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义缺“挫败感/沮丧”常用义'
  },
  dean: {
    conclusion: '修订：首义改为“院长，系主任；教务长；主任牧师”，保留 [法] 外交团长；与 The dean congratulated 例句一致。',
    basis: '2026-12-21 盲抽复核：原把“主持牧师”与院长并列且 [法] 重复学院院长'
  },
  fraction: {
    conclusion: '修订：改为“小部分，少量；分数，小数；派系，碎片”，移除 [医] 部分/成分/分散重复标签；与 a fraction of shelf space 例句一致。',
    basis: '2026-12-21 盲抽复核：原“破片/分散”混杂且 [医] 标签牵强'
  },
  commerce: {
    conclusion: '修订：统一为“商业，商务，贸易”，移除重复 [经] 标签；与 e-commerce 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [经] 商业/贸易/商务与普通义完全重复'
  },
  likeness: {
    conclusion: '修订：改为“相似，相像；相似物；肖像，画像”，修正“相象”错字并补全肖像义；与 surface likeness 例句一致。',
    basis: '2026-12-21 盲抽复核：原“相象”应为“相像”，搭配 capture someone’s likeness 指肖像/神似'
  },
  glow: {
    conclusion: '修订：首义改为“光辉，光晕；热情，红光”，动词“发光，发热；洋溢，激动”；与 warm glow 例句一致。',
    basis: '2026-12-21 盲抽复核：原“赤热”不自然'
  },
  cafe: {
    conclusion: '修订：释义改为“咖啡馆，小餐馆”，音标更正为 ˈkæfeɪ（原重音误置末音节）；与 corner cafe 例句一致。',
    basis: '2026-12-21 盲抽复核：原音标 kɑːˈfei 重音与元音有误'
  },
  impact: {
    conclusion: '修订：首义改为“影响，作用；冲击，撞击”，动词“对……产生影响；撞击，压紧”；与 large impact 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为“冲击/冲突”，常用义“影响”置后'
  },
  eyebrow: {
    conclusion: '修订：合并“眉毛，眉”，移除重复 [医] 标签；与 raise eyebrows 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [医] 眉与普通义重复'
  },
  expertise: {
    conclusion: '修订：改为“专业知识，专长，专业技能”，移除重复 [法] 标签；与 engineering expertise 例句一致。',
    basis: '2026-12-21 盲抽复核：原“专家意见/专门技术”顺序不自然且 [法] 重复'
  },
  oven: {
    conclusion: '修订：改为“烤箱，炉灶”并保留 [化] 烘箱，删除错误/生僻的“子宫”义；与 kitchen oven 例句一致。',
    basis: '2026-12-21 盲抽复核：原释义混入与烤箱无关的“子宫”'
  },
  revenue: {
    conclusion: '修订：改为“收入，收益；税收，财政收入”，移除重复 [经] 标签与不准确的“税务局”；与 binding revenue 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [经] 岁入/税收/税务局与普通义重复'
  },
  celebrity: {
    conclusion: '修订：首义改为“名人，名流；名声，名气”，音标更正为 səˈlebrəti（原缺弱读元音）；与 celebrity ads/endorsement 例句一致。',
    basis: '2026-12-21 盲抽复核：原音标 siˈlebrti 缺音节且首义偏抽象名声'
  },
  marine: {
    conclusion: '修订：常用形容词义“海洋的，海产的，海运的”前置，保留名词“水兵；海军陆战队士兵”；与 marine fish 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为名词舰队，扩展例句与搭配均为形容词'
  },
  dependent: {
    conclusion: '修订：常用形容词义“依赖的，依靠的；取决于……的”前置，保留名词“依赖他人者，受抚养人”；与 dependent on rainfall 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义为名词，扩展例句为形容词'
  },
  charity: {
    conclusion: '修订：改为“慈善，慈善事业；慈善机构；施舍；宽厚，宽容”，移除重复 [法] 标签；与 literacy charity 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [法] 宽大/慈善机关与普通义重复'
  },
  diplomat: {
    conclusion: '修订：改为“外交官，外交家；有外交手腕的人，善于交际的人”，移除重复 [法] 标签；与 patient diplomats 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [法] 外交家/外交官与普通义重复'
  },
  excess: {
    conclusion: '修订：修正“剩于”错字为“剩余”，词序改为“过度，过量；超过，超额；剩余”与形容词“过量的，额外的”；与 excess sugar 例句一致。',
    basis: '2026-12-21 盲抽复核：原首义“剩于”为错字且顺序不自然'
  },
  gorgeous: {
    conclusion: '修订：补充常用义“极好的，迷人的”，保留“绚丽的，华丽的”；与 gorgeous autumn light/scenery 例句一致。',
    basis: '2026-12-21 盲抽复核：原“华丽的，灿烂的”未覆盖常用评价义'
  },
  conceal: {
    conclusion: '修订：改为“隐藏，掩盖，隐瞒”，移除重复 [法] 标签；与 conceal his exhaustion 例句一致。',
    basis: '2026-12-21 盲抽复核：原 [法] 隐瞒/隐匿与普通义重复'
  },
  employ: {
    conclusion: '修订：动词“雇用，聘请；使用，利用”前置，保留名词“雇用，使用”；词性顺序符合学习常用义。',
    basis: '2026-12-21 J05 分层抽查：原首义为名词“雇用”'
  },
  diversion: {
    conclusion: '修订：改为“转移，改道；分散注意力；消遣，娱乐”，保留 [医] 转向；补全高频消遣/分心义。',
    basis: '2026-12-21 J05 分层抽查：原仅“转移”且 [医] 转向，缺常用“消遣/分散注意力”'
  },
  largely: {
    conclusion: '修订：改为“主要地，大体上；大量地，很大程度上”，修正首义“大量地”不够常用的问题。',
    basis: '2026-12-21 J05 分层抽查：学术语篇 largely 多作“主要地/大体上”'
  },
  vibrant: {
    conclusion: '修订：首义改为“充满活力的，生机勃勃的”，补充“鲜艳的，醒目的”，保留振动/响亮义。',
    basis: '2026-12-21 J05 分层抽查：原首义“振动的，战栗的”偏离现代常用义'
  },
  utter: {
    conclusion: '修订：形容词“完全的，彻底的，十足的”与动词“说出，发出（声音）；表达”分开，删除动词中无关的“发射，流通”。',
    basis: '2026-12-21 J05 分层抽查：原动词义项含明显误义'
  },
  tribute: {
    conclusion: '修订：改为“致敬，颂词；贡品，贡物；礼物”，补全常用“致敬/颂词”首义。',
    basis: '2026-12-21 J05 分层抽查：原首义仅“贡物，礼物，颂辞”'
  },
  cute: {
    conclusion: '修订：改为“可爱的，漂亮的；聪明的，机灵的”，移除无关 [医] 品他病标签。',
    basis: '2026-12-21 J05 分层抽查：原 [医] 标签与 cute 常用义无关'
  },
  organ: {
    conclusion: '修订：合并为“器官；风琴；机构，机关；元件”，移除重复 [电] 风琴标签。',
    basis: '2026-12-21 J05 分层抽查：原 [电] 风琴与首义重复'
  },
  interface: {
    conclusion: '修订：合并为“界面，接触面；接口”，去除重复 [计] 接口/界面标签。',
    basis: '2026-12-21 J05 分层抽查：原 [计] 标签与普通义重复'
  },
  holder: {
    conclusion: '修订：改为“持有人，持有者；支架，容器”，移除重复/生硬的 [化] 夹具标签。',
    basis: '2026-12-21 J05 分层抽查：原释义“支持物”和 [化] 夹具不够自然'
  },
  magnificent: {
    conclusion: '修订：首义改为“壮丽的，宏伟的；极好的，华丽的”，更贴合常用义。',
    basis: '2026-12-21 J05 分层抽查：原首义“华丽的，高尚的”偏离常用'
  },
  // Rework (2026-12-21): independent blind-review fixes (F5a/F5b).
  harder: {
    conclusion: '修订：清洗 enSenses[1] 上游截断残缺片段（悬空分号半句），改为完整核心英文释义并保留一条规范比较级释义；中文释义与扩展例句保持一致。',
    basis: '2026-12-21 返工独立盲抽：原 enSenses[1] 仅剩半句且末尾带分号；同步按 F5a 全量规则清洗 enSenses 标点/引号残缺'
  },
  deck: {
    conclusion: '修订：首义保留“甲板”核心义，补全高频义“一副（纸牌）；演示文稿”以对齐 a deck of cards / slide deck；移除不适宜学生词典的非正式俚语英文义项与生硬 [计] 标签。',
    basis: '2026-12-21 返工独立盲抽：原 enSenses[1] 不适合学生词典，基础义缺纸牌/演示文稿'
  },
  execute: {
    conclusion: '修订：英文释义改为高频核心学习释义 carry out or put into effect (a plan, order, or command)，保留依法处决义；中文首义“执行，实施，实行”与扩展例句一致。',
    basis: '2026-12-21 返工独立盲抽：原英文释义仅列司法惩处类，偏离中文首义与例句'
  },
  fatal: {
    conclusion: '修订：删除中文释义中混入的上游误译“粗心的”，保留“致命的，致死的；重大的，决定性的；毁灭性的”；英文释义同步为致死/灾难性两义。',
    basis: '2026-12-21 返工独立盲抽：原中文释义混入无关误译“粗心的”'
  },
  incidence: {
    conclusion: '修订：删除中文释义中生僻错位的“负担者”，保留发生率/发病、影响与入射/入射角义；与高发生率搭配和例句一致。',
    basis: '2026-12-21 返工独立盲抽：原中文释义混入“负担者”'
  },
  essential: {
    conclusion: '修订：移除对普通学习者易造成误导的冷门数字电路条目 [计] 本质冒险，保留“必不可少的，极其重要的；本质的”及名词“要素，要点；必需品”。',
    basis: '2026-12-21 返工独立盲抽：原条目保留的 [计] 本质冒险 与常用英语学习无关'
  },
  manifest: {
    conclusion: '修订：将高频核心义 adj. 明显的，显而易见的 与 vt. 表明，显现 置首并同步更新首条英文释义，不再以生僻义 n. 载货单 置首；保留名词载货单义备查。',
    basis: '2026-12-21 返工独立盲抽：原首义为生僻名词“载货单”，核心形容词/动词义置后'
  },
  next: {
    conclusion: '修订：移除由全大写通信缩写混入的 [计] 近邻干扰，按常用义整理为 adj. 下一个的、adv. 然后/下次、n. 下一个。',
    basis: '2026-12-21 返工独立盲抽：原 [计] 近邻干扰 为全大写缩写混入噪声'
  },
  normally: {
    conclusion: '修订：首义补全最高频义“通常，一般，正常地”，删除原释义语病“合规则”；音标更正为 ˈnɔːməli。',
    basis: '2026-12-21 返工独立盲抽：原首义缺“通常/一般”且含语病“合规则”，音标元音有误'
  },
  corps: {
    conclusion: '修订：清理错乱的 [医] 对，团；体，物体 领域标签，改为“军，军团；兵种；（专业）团体，队”；音标更正为 kɔː。',
    basis: '2026-12-21 返工独立盲抽：原 [医] 标签内容错乱且与词义无关，音标含异常长音'
  },
  grim: {
    conclusion: '修订：前置高频核心义“严峻的，黯淡的，令人沮丧的”，保留冷酷/残忍与坚强/不屈义；英文释义同步为严肃阴郁/严厉两义。',
    basis: '2026-12-21 返工独立盲抽：原释义偏“冷酷/残忍”，未前置高频“严峻/黯淡”'
  },
  organize: {
    conclusion: '修订：补齐基础中文释义缺失的“整理，整理思路；筹办，举办”，保留组织/安排与组织起来义；与 organize thoughts / an event 及 highly organized desk 搭配一致；音标更正为 ˈɔːɡənaɪz。',
    basis: '2026-12-21 返工独立盲抽：原释义缺整理/筹办义，与扩展搭配例句脱节'
  },
  prospect: {
    conclusion: '修订：补齐并前置高频义“前景，可能性；展望，预期；景色”，保留动词“勘探，勘察”；与 career/job prospects 搭配与例句一致。',
    basis: '2026-12-21 返工独立盲抽：原首义“景色”偏生僻且缺“前景/可能性”'
  },
  don: {
    conclusion: '修订：补充高频名词义“（英国大学的）导师，院士”，保留西班牙贵族/先生与动词“穿上，戴上”；英文释义同步为穿上/大学导师；与 Oxford don 搭配及例句一致。',
    basis: '2026-12-21 返工独立盲抽：原名词仅西班牙贵族/先生，缺大学导师/院士常用义'
  },
  overtake: {
    conclusion: '修订：补齐基础中文释义缺失的“超过，超越”，保留“赶上；突然降临于，压倒”；与 overtake competitors / safely overtake a slower car 一致。',
    basis: '2026-12-21 返工独立盲抽：原释义缺“超过，超越”，与扩展搭配例句脱节'
  },
  boast: {
    conclusion: '修订：补齐高频义“以拥有……为荣，拥有（值得自豪的事物）”，保留夸口说/自夸/吹嘘义；与 boast a rich history 搭配及例句一致。',
    basis: '2026-12-21 返工独立盲抽：原释义落于“吹牛/夸口”，缺“以拥有……为荣”常用义'
  }
};

// Rework F5b batches 1-5 (pending high-frequency 889 words, 2026-12-21): each entry
// below was read line by line against its Chinese/English senses, collocations and examples.
const reworkFixedEntries = {
  occupy: { conclusion: '修订：首义整理为“占据，占用；占领；使忙于，使从事；担任（职位）”，删除重复/生硬 [法] 领域标签。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  anticipate: { conclusion: '修订：改为“预期，预料；预先考虑到；先于……行动”，与预料挑战/期待搭配一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  bore: { conclusion: '修订：常用动词“使厌烦，使无聊；钻（孔）”前置，保留名词“令人厌烦的人（或事）；孔，口径”；英文释义改为动词优先。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  capture: { conclusion: '修订：动词“捕获，俘获；抓住，吸引（注意力）；夺取”前置，保留名词“捕获，捕获物”；英文释义改为动词优先。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  comply: { conclusion: '修订：补全“遵守，服从（comply with）”常用义，与遵守安全规定搭配一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  convert: { conclusion: '修订：动词“转换，转化；兑换；改变（信仰）”前置，名词皈依者置后；英文释义同步动词优先。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  entitle: { conclusion: '修订：整理为“给……权利（或资格）；给……题名，称作”，与 be entitled to / an essay entitled 搭配一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  hop: { conclusion: '修订：清理“服麻醉药”等非学习向/易误导义项，改为“单脚跳，跳跃；急速移动；跃过，跳上；短途旅行”；英文释义补齐动词义。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  induce: { conclusion: '修订：首义改为“引起，诱发；诱导，劝说；归纳出；感应”，与 induce sleep / stress-induced 例句一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  overwhelm: { conclusion: '修订：删除生硬 [法] 领域标签，整理为“压倒，使不知所措；淹没；制服”，与 overwhelmed by workload 例句一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  accommodate: { conclusion: '修订：改为“容纳；为……提供住宿（或空间）；满足（需求）；使适应”，与 accommodate guests / needs 搭配一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  blend: { conclusion: '修订：补全名词“混合，融合；混合物”并合并 v. 混合/融合，与 a blend of tradition and modernity 配合一致；英文释义同步动词/名词。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  bullet: { conclusion: '修订：删除无关 [医] 领域标签，改为“子弹，枪弹；项目符号，要点”，与 bullet points 例句一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  chill: { conclusion: '修订：常用动词改为“使变冷，冰镇；使心寒”，保留 n./adj. 与 vi. 变冷，与 chill out / fridge to chill 语境一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  closer: { conclusion: '修订：补齐比较级形容词“更近的；更仔细的”与副词“更近地”，保留名词“关闭者，闭合器”；英文释义同步比较级。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  commission: { conclusion: '修订：整理为名词“委员会；佣金，回扣；委托，委任”与动词“委任；委托制作”，删除“犯”等误义，与 sales commission / commission a report 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  commute: { conclusion: '修订：补全名词“通勤，上下班路程”与动词“通勤，经常乘车往返”，保留交换/折偿义；英文释义保持 n./v. 常用义。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  contend: { conclusion: '修订：补充学术高频及物义“主张，认为”并前置，保留竞争/应对（contend with）；英文释义一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  depression: { conclusion: '修订：首义补全“抑郁（症），消沉，沮丧”，保留不景气/萧条与洼地义，与 suffer from depression / economic depression 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  disrupt: { conclusion: '修订：删除错误首义“adj. 分裂的”，改为及物动词“扰乱，打乱；使中断；使分裂，瓦解”；英文释义一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  drawn: { conclusion: '修订：补全“被吸引的；疲惫的，憔悴的；拔出的”及 draw 过去分词义，与 be drawn to / long-drawn-out 一致；英文释义改为常用形容词义。', basis: '2026-12-21 返工高频 889 逐词审校（批次 1）' },
  elite: { conclusion: '修订：补充形容词“精英的，顶尖的”与名词“精英，中坚分子”；英文释义同步名词/形容词。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  engage: { conclusion: '修订：常用及物/不及物义整理为“使参与，吸引（注意力）；雇用；参与，从事；答应，订婚”；英文释义改为参与/吸引注意力。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  engagement: { conclusion: '修订：补全常用义“参与，投入；订婚；约会，约定；交战”，删除无关 [医] 标签；英文释义同步参与/订婚。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  evolve: { conclusion: '修订：首义改为“演变，逐渐发展；进化”，保留使发展/使进化，与 evolve over time / evolve into 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  extend: { conclusion: '修订：补充“延长；提供，给予”等常用义，与 extend a deadline / invitation 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  facility: { conclusion: '修订：首义改为“设施，设备；场所，机构；天赋，熟练”，与 sports facilities / research facility 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  forge: { conclusion: '修订：常用动词“建立，缔结；锻造；伪造”前置，名词“熔炉，铁工厂”置后；英文释义改为动词优先。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  frame: { conclusion: '修订：补全“框架，构架；时间范围”与动词“构成，设计，制定；措辞，表达；陷害”，与 time frame / frame a question 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  grid: { conclusion: '修订：补全“电网，输电网；栅栏”常用义，与 power grid / off the grid 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  harness: { conclusion: '修订：常用动词“利用，驾驭；给……套挽具”前置，保留名词“马具，挽具；安全带”，与 harness solar power 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  intact: { conclusion: '修订：英文释义移除不适当/无关条目，改为“complete and undamaged; not missing any part / unchanged or preserved in its original state”。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  knit: { conclusion: '修订：补全名词“编织物，针织品”并整理动词“编织，针织；使紧密结合”，与 knit a sweater / tightly knit community 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  held: { conclusion: '修订：保留 hold 过去式/过去分词释义，补充形容词义“普遍持有的，被广泛认为的”，与 widely held belief 例句一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 2）' },
  obsession: { conclusion: '修订：首义改为“执念，着迷；困扰，强迫观念”，与 unhealthy obsession / turn into an obsession 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  outlet: { conclusion: '修订：补全“插座；发泄途径；销售点，经销店；媒体机构”常用义，与 power outlet / retail outlet 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  perfectionism: { conclusion: '修订：首义补全“完美主义”，保留至善论/过度追求尽善尽美，与 overcome perfectionism 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  render: { conclusion: '修订：英文释义改为动词优先“cause to become or be in a particular state / provide or give”，与中文“使成为；提供；表达；翻译；渲染”一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  spark: { conclusion: '修订：清理“无线电报务员/花花公子”等生僻混杂义，整理为“火花，火星；一丝（希望或灵感）；活力；引发，激发”；英文释义同步动词/名词。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  struck: { conclusion: '修订：补全“受……影响的，遭受……打击的”与 strike 过去式/过去分词义，与 be struck by / disaster-struck 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  supportive: { conclusion: '修订：删除罗列的动词义，改为形容词“支持的，支援的；给予帮助的，鼓励的”，与 supportive family environment 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  vulnerable: { conclusion: '修订：删除错乱的“成局的”，改为“易受伤害的，脆弱的；易受影响的；易受攻击的”，与 vulnerable groups / species 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  bind: { conclusion: '修订：整理为“捆绑，绑；约束，使负有责任；装订；使结合；vi. 凝固，黏合”；英文释义改为动词优先（捆绑/创建联系）。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  despite: { conclusion: '修订：常用介词义“虽然，尽管”前置，保留名词“轻视，蔑视”；英文释义同步介词优先。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  driven: { conclusion: '修订：补全“受驱动的，有动力的；有紧迫感的”与 drive 过去分词义，与 data-driven / be driven by 一致；英文释义同步常用形容词义。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  echo: { conclusion: '修订：删除 [计] 回显/DOS 命令等噪声领域标签，整理为“回声，回音；回响；随声附和；回应，重复，摹仿”；英文释义同步动词/名词。', basis: '2026-12-21 返工高频 889 逐词审校（批次 3）' },
  favor: { conclusion: '修订：补全“帮助，恩惠；支持，赞成；偏爱，有利于”常用义，与 in favor of / do someone a favor 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  flavor: { conclusion: '修订：清理仅列物理学夸克义的英文释义，改为“风味，滋味；特色，气氛”；中文补全“风味，滋味；特色，气氛；给……调味”。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  fruitful: { conclusion: '修订：首义改为“富有成效的，有成果的”，保留结果实的/多产的，与 fruitful discussion 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  gadget: { conclusion: '修订：删除“诡计”误义，改为“小工具，小装置；小玩意儿”，与 kitchen gadget / electronic gadget 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  intensive: { conclusion: '修订：改为“密集的，集中的；加强的，强化的；精深的”，删除“内涵的”等生硬义，与 labor-intensive / intensive care 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  justify: { conclusion: '修订：改为及物动词“证明……正当（合理）；为……辩护；证明合法”，与 justify the high cost / hard to justify 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  mall: { conclusion: '修订：首义改为“购物中心，大型商场；步行商业街；林荫路”，与 shopping mall / pedestrian mall 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  oversee: { conclusion: '修订：删除“向下看，了望，偷看到”等错位义，改为“监督，督导；俯瞰，俯视”，与 oversee daily operations 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 4）' },
  perfectionist: { conclusion: '修订：首义补全“完美主义者”，保留过分追求尽善尽美的人，与 strict perfectionist 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  prior: { conclusion: '修订：形容词义改为“先前的，在前的；优先的，更重要的”并前置，保留名词“小隐修院院长/大隐修院副院长”，与 prior to / prior experience 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  recreate: { conclusion: '修订：首义改为“再现，重现；再创造”，保留休养/消遣义，与 recreate a historical scene 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  scary: { conclusion: '修订：纠正误义“容易受惊的，胆小的”，改为“可怕的，吓人的；令人担忧的”，与 scary movie / sound scary 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  substantial: { conclusion: '修订：形容词“大量的，实质性的；重大的，可观的；结实的，牢固的”前置，名词置后，与 substantial progress / majority 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  sustainable: { conclusion: '修订：首义改为“可持续的，可长期维持的”，保留足可支撑义，与 sustainable development / agriculture 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  tech: { conclusion: '修订：补全“科技，技术”常用义，保留技术学院义，与 high-tech / tech-savvy 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  administer: { conclusion: '修订：补全“管理，掌管；执行，实施；给予（药物），施用”常用义，与 administer a test / vaccine / public funds 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  analogy: { conclusion: '修订：首义改为“类比，比喻；相似，类似”，与 draw an analogy / by analogy 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  appliance: { conclusion: '修订：首义改为“家用电器，器具，装置；应用”，与 household/kitchen appliances 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  chip: { conclusion: '修订：补全“芯片，集成电路片；薯条”常用义，保留碎片/削切义，与 semiconductor chip 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  cognition: { conclusion: '修订：首义改为“认知，认知能力；认识，认识的结果”，与 human cognition / spatial cognition 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  derive: { conclusion: '修订：补充“获得，取得；推导”及“源自，起源于（derive from）”，与 derive pleasure from / be derived from 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' },
  dictate: { conclusion: '修订：常用及物义“规定，决定；命令”前置，保留口述/听写与名词“命令，指令，规定”，与 dictate terms / market forces dictate prices 一致。', basis: '2026-12-21 返工高频 889 逐词审校（批次 5）' }
};
Object.assign(reviewedWords, reworkFixedEntries);

// Inspected line by line and retained (no blocking issue found) in F5b batches 1-5.
const reworkReviewedPass = [
  'generate', 'addict', 'alleviation', 'artifact', 'bump', 'cherish', 'clothe', 'color',
  'combat', 'compatible', 'comprise', 'confine', 'controversy', 'cord', 'damn', 'defy',
  'drastic', 'elementary', 'elevate',
  'equivalent', 'exclusive', 'expansion', 'fell', 'fertilizer', 'flaw', 'fluctuate', 'heal',
  'identify', 'integrate', 'interpret', 'interpretation', 'intervention', 'layer', 'legacy',
  'liver', 'locate', 'lower', 'manipulate', 'margin', 'marvel', 'massive', 'mechanism',
  'minor', 'monster', 'nightmare', 'objection',
  'onset', 'pesticide', 'presence', 'scale', 'stem', 'transformation', 'vary',
  'acclaim', 'alert', 'bilingualism', 'bulk', 'charm', 'claim', 'confront', 'constitute',
  'contest', 'deprive', 'detect', 'diminish', 'discriminate', 'dominate', 'duly', 'edit',
  'endow', 'endure', 'evil', 'exert',
  'facilitate', 'feature', 'fluid', 'formulate', 'fulfillment', 'further', 'gear', 'guy',
  'halfway', 'humble', 'imply', 'invade', 'invariably', 'irrational',
  'leap', 'liberal', 'maiden', 'mate', 'melt', 'merit', 'modify', 'mold', 'multiple', 'namely',
  'occasion', 'orientation', 'outset', 'passion', 'peer',
  'site', 'thrive', 'alleviate', 'arouse', 'badge', 'boost', 'bypass', 'capacity',
  'catalog', 'center', 'chase', 'community', 'compel', 'competent', 'comprehensive',
  'consumption', 'coverage', 'critical', 'deficit', 'destruction', 'duration', 'eliminate',
  'emerge'
];
for (const word of reworkReviewedPass) {
  if (!reviewedWords[word]) {
    reviewedWords[word] = {
      conclusion: '返工审校通过：逐条核对中文释义、英文释义、搭配与例句，未发现阻断问题，保留原义词条。',
      basis: '2026-12-21 返工高频 889 逐词审校（批次 1-5，高风险/高频优先）'
    };
  }
}

// Words that really belong to the deterministic 60-word blind sample (seed learningos-r2-2026-12-21)
// from docs/reports/personal-agent-234-DeepSeek-C/blind-sample.json.
const blindSampleWords = [
  'restore', 'launch', 'greater', 'cite', 'blog', 'easier',
  'gang', 'era', 'dense', 'define',
  'keen', 'bully', 'bundle', 'flourish', 'grab', 'livelihood', 'affluent',
  'passionate', 'bet', 'donkey', 'greenhouse', 'leadership', 'nonsense', 'spider',
  'enrol', 'devise', 'evolutionary'
];
for (const word of blindSampleWords) {
  if (!reviewedWords[word]) {
    reviewedWords[word] = {
      conclusion: '盲抽复核通过：词头、词性、首义、音标与扩展例句/搭配语境一致，未发现阻断问题，保留原义词条。',
      basis: '2026-12-21 盲抽复核（seed learningos-r2-2026-12-21）'
    };
  }
}

// High-frequency/wordbook queue words inspected alongside the blind sample but NOT part of
// the deterministic 60-word sample above. They are recorded as targeted review, never as
// "blind sample" evidence.
const targetedReviewWords = [
  'selective', 'chronic', 'lean', 'environmental', 'greatest', 'yield', 'harbor',
  'safer', 'diabetes', 'harder', 'grant', 'kilometer'
];
for (const word of targetedReviewWords) {
  if (!reviewedWords[word]) {
    reviewedWords[word] = {
      conclusion: '定向复核通过：词头、词性、首义、音标与扩展例句/搭配语境一致，未发现阻断问题。',
      basis: '2026-12-21 定向复核（不属于盲抽种子样本 learningos-r2-2026-12-21）'
    };
  }
}

// J05 additional stratified sample (remaining 9 logical books, 8 words each, 72 unique).
// Each word was inspected against its headword, POS, first sense, IPA and extension context.
const j05SpotCheckedWords = [
  'prompt', 'terrific', 'five', 'dynamic', 'boom', 'argue', 'total',
  'underlie', 'tickle', 'prototype', 'ceramic', 'courtesy', 'congregate', 'erode', 'chamber',
  'electoral', 'court', 'pity', 'brink', 'we', 'star', 'idea', 'cookie',
  'pitch', 'copper', 'scheme', 'parameter',
  'brain', 'stock', 'brake', 'mutter', 'vivid', 'feudal',
  'require', 'so-called', 'violate', 'partner', 'challenge', 'mediate', 'supervise', 'refine',
  'constrain', 'patron', 'equitable', 'speciality', 'dump', 'definite', 'ballot',
  'mechanical', 'confession', 'inclination', 'comparable', 'cult', 'naked',
  'desalination', 'lipid', 'irreparable', 'aloft', 'strict', 'reduce', 'pace'
];
for (const word of j05SpotCheckedWords) {
  if (!reviewedWords[word]) {
    reviewedWords[word] = {
      conclusion: 'J05 分层抽查通过：词头、词性、首义、音标与扩展内容语境一致；未发现阻断问题（局部领域标签冗余或措辞建议另列，不阻断）。',
      basis: `2026-12-21 J05 其余词书分层抽查（seed ${'learningos-j05-r2-2026-12-21'}）`
    };
  }
}

// Rework R2 (2026-12-21): corrections confirmed by the independent R2 acceptance report.
// Each entry below was re-read against its Chinese/English senses, collocations and examples.
const rework2ReviewedWords = {
  justify: {
    conclusion: '修订：保留“证明……正当（合理）；为……辩护”义项；修正搭配 hard to justify 误译，明确为“难以证明其合理 / 说不过去”，删除“难辞其咎”。',
    basis: '2026-12-21 R2 独立复验指出 hard to justify 误译'
  },
  instance: {
    conclusion: '修订：首义删除生僻且误导的“建议”，改为“例子，实例；情况，场合”，保留 vt. 引以为例；搭配 in the first instance 改为“首先，起初（英式）”，删除“在第一时间”。',
    basis: '2026-12-21 R2 独立复验（instance 首义与搭配误译）'
  },
  bother: {
    conclusion: '修订：删除“迷惑”，改为“打扰，麻烦；使烦恼，使不安；费心（做某事）”及 vi. 费心/操心、n. 麻烦；英文释义同步为引起烦恼/费心做某事，与费心/打扰例句一致。',
    basis: '2026-12-21 R2 独立复验（bother 误义且缺费心/打扰常用义）'
  },
  safer: {
    conclusion: '修订：英文释义修复无词性残缺“a free from danger...”，改为 adj. 完整释义；搭配由非惯用 err on the safer side 改为更稳妥表达；中文保留比较级释义。',
    basis: '2026-12-21 R2 独立复验（safer 残缺英释与搭配非标准）'
  },
  prospect: {
    conclusion: '修订：vi. 删除非动词义“有前途”，仅保留“勘探，勘察”；英文释义与动词勘探义对齐；中文保留前景/展望/景色首义。',
    basis: '2026-12-21 R2 独立复验（prospect vi 残留“有前途”）'
  },
  boast: {
    conclusion: '修订：英文释义补齐“拥有（值得自豪的事物）”对应义项，与中文首义及 boasts a rich history 例句一致。',
    basis: '2026-12-21 R2 独立复验（boast 英释缺拥有义）'
  },
  awful: {
    conclusion: '修订：补齐常用义“糟糕的，极坏的；令人不快的”，保留“可怕的，骇人的”；删除 obsolete 的“庄严的，虔敬的”首义位置。',
    basis: '2026-12-21 R2 独立复验 J05 样本（awful 缺常用义）'
  },
  coincide: {
    conclusion: '修订：补齐常用义“同时发生”，保留“一致，符合；重合”；英文释义同步为同时发生/相同一致。',
    basis: '2026-12-21 R2 独立复验 J05 样本（coincide 缺同时发生）'
  },
  devastate: {
    conclusion: '修订：补齐“彻底摧毁，毁坏；使震惊，使悲痛欲绝”，删除生硬领域行；英文释义同步摧毁/震惊两义。',
    basis: '2026-12-21 R2 独立复验 J05 样本（devastate 缺使震惊/崩溃）'
  },
  juncture: {
    conclusion: '修订：补齐高频义“关头，关键时刻”并前置，保留接合/连接义；英文释义同步关键时刻/接合点。',
    basis: '2026-12-21 R2 独立复验 J05 样本（juncture 缺关头/时刻）'
  },
  somehow: {
    conclusion: '修订：补齐“以某种方式，设法”，保留“不知为什么，不知何故”；与英文释义两种用法一致。',
    basis: '2026-12-21 R2 独立复验 J05 样本（somehow 缺以某种方式）'
  },
  circular: {
    conclusion: '修订：补齐名词义“传单，通告，广告页”，形容词补“环形的；迂回的，间接的”；删除重复领域行；英文释义按形容词/名词顺序重排。',
    basis: '2026-12-21 R2 独立复验 J05 样本（circular 缺名词传单义）'
  },
  marital: {
    conclusion: '修订：删除与婚姻无关的“丈夫的”和重复 [医] 领域行，统一为“婚姻的，夫妻的”。',
    basis: '2026-12-21 R2 独立复验 J05 样本（marital 含“丈夫的”）'
  },
  whistle: {
    conclusion: '修订：修正“啸啸声”错字为“哨声，呼啸声”，整理名词/不及物/及物三行，音标统一为 ˈwɪsəl。',
    basis: '2026-12-21 R2 独立复验 J05 样本（whistle 错字与音标）'
  },
  lunar: {
    conclusion: '修订：删除无关的“银的”和重复 [医] 领域行，改为“月的，月球的；阴历的，农历的”；英文释义补齐农历义。',
    basis: '2026-12-21 R2 独立复验（已审词明显错义/领域行）'
  },
  productive: {
    conclusion: '修订：删除重复且生硬的 [医] 领域行，改为“多产的，生产能力强的；富有成效的，高效的”。',
    basis: '2026-12-21 R2 独立复验（已审词领域行）'
  },
  employment: {
    conclusion: '修订：删除生硬旧译领域行“职工招请”，统一为“雇用，就业；职业，工作”。',
    basis: '2026-12-21 R2 独立复验（已审词领域行）'
  },
  hijack: {
    conclusion: '修订：删除重复 [法] 领域行，改为“劫持（飞机、车辆等）；强行控制，操纵；抢劫”，英文释义与动词首义对齐。',
    basis: '2026-12-21 R2 独立复验（已审词领域行）'
  },
  online: {
    conclusion: '修订：删除未兑现的 [计] 联机残留领域行；英文释义修复 bare-a 残缺并改为网络连接/通过电脑网络两义。',
    basis: '2026-12-21 R2 独立复验（已审词领域行与 bare-a 英释）'
  },
  code: {
    conclusion: '修订：移除重复的 [计] 代码领域行（此前台账称已移除但输出仍保留），保留普通义项。',
    basis: '2026-12-21 R2 独立复验（6 个已审词领域行与台账结论矛盾）'
  },
  current: {
    conclusion: '修订：移除重复的 [计] 当前的领域行，保留形容词/名词常用义。',
    basis: '2026-12-21 R2 独立复验（6 个已审词领域行与台账结论矛盾）'
  },
  device: {
    conclusion: '修订：移除重复的 [计] 设备领域行，保留“设备，装置，仪器；策略，手段”。',
    basis: '2026-12-21 R2 独立复验（6 个已审词领域行与台账结论矛盾）'
  },
  mode: {
    conclusion: '修订：移除重复的 [计] 方式领域行，保留“模式，方式，方法；风格”。',
    basis: '2026-12-21 R2 独立复验（6 个已审词领域行与台账结论矛盾）'
  },
  negative: {
    conclusion: '修订：移除重复的 [计] 负数，负值领域行，保留形容词/名词常用义。',
    basis: '2026-12-21 R2 独立复验（6 个已审词领域行与台账结论矛盾）'
  }
};
const rework2NewWords = [
  'enzyme', 'fake', 'release', 'hidden', 'amid', 'collapse', 'miracle', 'forum',
  'pursue', 'outlook', 'hemisphere', 'feasible', 'campus', 'desirable', 'mystery',
  'ethic', 'household', 'perfection', 'vanish', 'stimulate', 'emit', 'clarity',
  'ineffective', 'capability', 'intangible', 'horror', 'solidarity', 'optimism',
  'annual', 'recipient', 'discrepancy', 'temporary', 'corporate', 'chancellor',
  'hurl', 'temporal', 'famine', 'financing', 'adhesive', 'grain', 'create',
  'establishment', 'patrol', 'jury', 'pudding', 'emigrate', 'party', 'theory', 'deliver'
];
for (const word of rework2NewWords) {
  if (!reviewedWords[word]) {
    rework2ReviewedWords[word] = {
      conclusion: '修订：按 R2 独立复验报告点名的待核词条逐条审校，整理学习义项并补齐对应英文释义。',
      basis: '2026-12-21 R2 复验点名待核词条（fresh-sample / audit 列表）'
    };
  }
}
const round2ReviewedPass = {
  shift: {
    conclusion: '复核通过：既有修订（转移/改变/轮班/移位）与搭配例句一致，本轮确认纳入已审。',
    basis: '2026-12-21 R2 复验点名待核词条（复核保留）'
  },
  survey: {
    conclusion: '复核通过：既有修订（调查/民意调查/测量/审视）与搭配例句一致，本轮确认纳入已审。',
    basis: '2026-12-21 R2 复验点名待核词条（复核保留）'
  },
  tocqueville: {
    conclusion: '复核通过：专名“托克维尔”释义与音标正确，本轮确认纳入已审。',
    basis: '2026-12-21 R2 复验点名待核词条（复核保留）'
  }
};
Object.assign(reviewedWords, rework2ReviewedWords, round2ReviewedPass);

// Words editorially revised in the R2 rework (used by the audit ledger to separate
// hand-edited entries from deterministic structure/IPA normalization across the corpus).
export const rework2Words = new Set([...Object.keys(rework2ReviewedWords), ...rework2NewWords]);

// Rework R3 (2026-12-21): fixes from the R3 acceptance report and targeted review of
// high-frequency / book candidates. Mutating the exported maps keeps the audit ledger
// and build pipeline reading one source of truth.
Object.assign(contentReviewDefinitions, r3Definitions);
Object.assign(contentReviewEnSenses, r3EnSenses);
Object.assign(contentReviewPhonetics, r3Phonetics);
Object.assign(reviewedWords, r3ReviewedWords);
const reviewedLowerKeys = new Map(Object.keys(reviewedWords).map((k) => [k.toLowerCase(), k]));
for (const word of r3DomainCleanupWords) {
  const key = reviewedWords[word] ? word : reviewedLowerKeys.get(word.toLowerCase());
  const existing = key ? reviewedWords[key] : null;
  if (existing) existing.conclusion = `${existing.conclusion} R3 补充：清理误挂/重复领域行并保留普通义项。`;
}
export const rework3Words = new Set([
  ...Object.keys(r3ReviewedWords),
  ...Object.keys(r3Definitions),
  ...Object.keys(r3EnSenses)
]);

// Rework R4 (2026-12-22): fixes from the R4 acceptance report and targeted cleanup of
// same-class pending/retained high-frequency and wordbook entries. Merged last so the
// R4 corrections override earlier R2/R3 curated values for the same headwords.
Object.assign(contentReviewDefinitions, r4Definitions);
Object.assign(contentReviewEnSenses, r4EnSenses);
Object.assign(contentReviewPhonetics, r4Phonetics);
Object.assign(reviewedWords, r4ReviewedWords);
export const rework4Words = new Set([
  ...Object.keys(r4ReviewedWords),
  ...Object.keys(r4Definitions),
  ...Object.keys(r4EnSenses)
]);
