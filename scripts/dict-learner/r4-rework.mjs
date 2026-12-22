// R4 rework (2026-12-22): fixes confirmed by the R4 acceptance report (F5)
// and targeted review of pending/retained high-frequency and wordbook words.
// Every word in r4ReviewedWords was re-read against its Chinese/English senses,
// collocations and example sentences; source definitions/enSenses are changed
// only where the review found an actual defect or a useful clarification.

// --- Chinese learner senses ---------------------------------------------------------
export const r4Definitions = {
  // R4 blind-sample named defects
  collaboration: [['n.', '合作，协作；勾结，通敌']],
  vegetarian: [['n.', '素食者'], ['adj.', '素食的']],
  race: [
    ['n.', '种族，人种；赛跑，比赛；急流；人类，族类'],
    ['vi.', '赛跑，竞赛，疾走'],
    ['vt.', '与……赛跑；使疾走，使猛转'],
    '[计] 竞争；追赶；欧洲高级通信研究开发计划'
  ],
  devise: [['vt.', '设计，发明，想出；图谋；遗赠给'], ['n.', '遗赠']],
  grant: [['vt.', '授予，给予；准许，准予；承认（某事属实）'], ['n.', '拨款，补助金，助学金']],
  crawl: [
    ['n.', '爬行，缓慢移动；爬泳，自由泳；养鱼池'],
    ['v.', '爬行，匍匐行进；缓慢行进']
  ],
  lobby: [
    ['n.', '大厅，门厅，休息室；游说团体，游说议员者'],
    ['v.', '游说议员，游说']
  ],
  sour: [
    ['adj.', '酸的，酸味的；酸臭的，变酸的；愠怒的，不高兴的'],
    ['vi.', '变酸，发酵；变坏，恶化'],
    ['vt.', '使变酸；使失望，使恶化'],
    ['n.', '酸味；酸饮料，酸酒']
  ],
  plus: [
    ['prep.', '加上，加，外加'],
    ['adj.', '正的，附加的；有利的，积极的'],
    ['n.', '正号，加号；附加额，正数，增益；优点，有利条件'],
    '[计] 正差'
  ],
  evolve: [['vi.', '演变，逐渐发展；进化'], ['vt.', '使发展，使进化']],
  sensible: [['adj.', '明智的，合情理的；有感觉的，可感觉的；敏感的']],
  trash: [['n.', '垃圾，废物；劣质品，无用之物'], ['vt.', '丢弃，废弃；捣毁，破坏']],
  critical: [['adj.', '至关重要的，关键的；批评的，挑剔的；危急的，临界的；危象的']],

  // Same-class typo fixes: 欧州 -> 欧洲
  earn: [['vt.', '赚得，挣得；获得，博得'], '[计] 欧洲学术研究网'],
  CERN: [
    ['n.', '欧洲核子研究组织（European Organization for Nuclear Research）'],
    '[计] 欧洲粒子物理实验室'
  ],

  // Pending high-frequency 889 words with missing / obscure main English senses
  halt: [
    ['n.', '停止，立定；暂停，休息'],
    ['v.', '（使）停止，中止；踌躇，犹豫']
  ],
  consent: [['n.', '同意，许可'], ['vi.', '同意，赞同（consent to）']],
  esteem: [['n.', '尊敬，尊重，敬重'], ['vt.', '尊敬，尊重；认为，视为']],
  ornament: [['n.', '装饰品，点缀品；装饰，修饰'], ['vt.', '装饰，修饰']],
  counsel: [['n.', '忠告，建议；法律顾问，律师'], ['v.', '劝告，建议；商议']],
  curse: [['n.', '咒骂，诅咒；祸根，祸因'], ['v.', '诅咒，咒骂']],
  discipline: [
    ['n.', '纪律，风纪；训练，修养；学科，科目'],
    ['vt.', '训练，管教；惩罚，处分']
  ],
  embrace: [['n.', '拥抱，怀抱'], ['v.', '拥抱；包括，包含；欣然接受，采纳']],
  exile: [['n.', '流放，放逐；被放逐者，流亡者'], ['vt.', '流放，放逐；使背井离乡']],
  fatigue: [
    ['n.', '疲劳，疲乏；（金属材料的）疲劳'],
    ['vt.', '使疲劳，使心智衰弱'],
    ['vi.', '疲劳']
  ],
  gamble: [['n.', '赌博；冒险，风险较大的行动'], ['v.', '赌博；冒风险，孤注一掷']],
  hint: [['n.', '暗示，提示；少许，迹象'], ['v.', '暗示，示意']],
  levy: [
    ['n.', '税款，征收额；征收，征税'],
    ['vt.', '征收（税款等）；强求，召集'],
    ['vi.', '征税']
  ],
  manufacture: [
    ['v.', '制造，生产；编造，虚构'],
    ['n.', '制造，生产；产品，制成品']
  ],
  perspective: [
    ['n.', '视角，观点；远景，透视感；透视法'],
    ['adj.', '透视的，透视法的']
  ],
  strain: [
    ['n.', '压力，紧张；拉伤，扭伤；（动植物的）品种，品系'],
    ['v.', '拉紧，绷紧；竭力使用；扭伤；过滤']
  ],
  audio: [['adj.', '音频的，声音的'], ['n.', '音频，声音信号；音响设备']],
  encounter: [
    ['n.', '相遇，邂逅；遭遇，冲突'],
    ['vt.', '遇见，邂逅；遭遇，经历；与……交战'],
    ['vi.', '偶然相遇']
  ],

  // Pending wordbook words with missing / obscure main English senses
  deadlock: [['n.', '僵局，停顿'], ['v.', '（使）停顿，（使）相持不下'], '[计] 死锁'],
  lurk: [['vi.', '潜伏，埋伏；潜藏，隐现']],
  reply: [['n.', '答复，回答；答辩'], ['v.', '回答，答复；回击，回应']],
  access: [
    ['n.', '通路，入口；接近，进入；使用权，接触机会；发作'],
    ['vt.', '访问，存取；接近，使用']
  ],
  extract: [
    ['vt.', '（费力地）取出，拔出；采掘，榨取；摘录，提取'],
    ['n.', '摘录，选段；提取物，精汁']
  ],
  revise: [
    ['vt.', '修订，校正；修改，修正'],
    ['vi.', '修订；复习（英式）'],
    ['n.', '校订，修正，改样']
  ],
  scare: [['n.', '惊吓，恐慌'], ['vt.', '惊吓，使恐慌'], ['vi.', '受惊']],
  aim: [
    ['n.', '目标，目的；瞄准'],
    ['vi.', '对准目标；致力于，打算（aim at）'],
    ['vt.', '瞄准，对准']
  ],

  // Additional pending/retained words found in the R4 same-seed-risk scan
  hacker: [['n.', '黑客，计算机入侵者；计算机技术高手']],
  joint: [
    ['n.', '连接处，接合，关节'],
    ['adj.', '共同的，联合的，连接的，合办的'],
    ['v.', '连接，接合，使有接头']
  ],
  peter: [['vi.', '逐渐消失，逐渐减少；耗尽（常与 out 连用）'], ['n.', '彼得（男子名）']],
  fil: [['n.', '费尔（伊拉克辅币，1/1000 第纳尔）']],
  heal: [['vt.', '治愈，使复原；使和解，调停'], ['vi.', '痊愈，愈合']],
  contaminate: [['vt.', '弄污，弄脏；污染，毒害；使受放射性污染']],
  provided: [['conj.', '倘若，以……为条件；只要']],
  apt: [['adj.', '有……倾向的，易于……的；恰当的，合适的；聪明的，机灵的']],
  awesome: [['adj.', '引起敬畏的，令人惊叹的；极好的，了不起的（口语）']],
  adjacent: [['adj.', '毗连的，邻近的，连接的']],
  flirt: [
    ['v.', '调情，打情骂俏；轻率对待，玩弄；摆动'],
    ['n.', '卖弄风骚的人；调情者']
  ],
  pity: [['n.', '遗憾，同情，怜悯，憾事，可惜'], ['vt.', '同情，怜悯'], ['vi.', '觉得可怜，有同情心']],
  frustrate: [['vt.', '挫败，阻止，使受挫；使沮丧，使灰心']],
  heritage: [['n.', '遗产，祖先遗留物，继承物；传统']]
};

// --- English senses ------------------------------------------------------------------
export const r4EnSenses = {
  collaboration: [
    ['n.', 'the act of working together with others on an activity or project'],
    ['n.', 'traitorous cooperation with an enemy occupying one\'s country']
  ],
  vegetarian: [
    ['n.', 'a person who eats no meat or fish, and often no animal products'],
    ['adj.', 'containing no meat or fish; consisting of plant-based foods']
  ],
  race: [
    ['n.', 'a contest of speed; any competition between rivals'],
    ['v.', 'compete in a race; move or rush quickly']
  ],
  devise: [
    ['v.', 'plan, invent, or work out (a method, system, or idea) by careful thought'],
    ['n.', '(law) a gift of real property by will']
  ],
  grant: [
    ['v.', 'agree to give or allow (something requested) to someone; bestow or confer'],
    ['n.', 'a sum of money given by a government or organization for a particular purpose, such as research']
  ],
  crawl: [
    ['v.', 'move forward on hands and knees or with the body close to the ground; move very slowly'],
    ['n.', 'a swimming stroke performed with the face down and arms moving alternately; a very slow pace']
  ],
  lobby: [
    ['n.', 'a room or entrance hall in a building, used as a waiting area; a group of people who try to influence legislation'],
    ['v.', 'to try to influence legislators or officials to support a cause or policy']
  ],
  sour: [
    ['adj.', 'having a sharp, acidic taste like lemon or vinegar; having turned acid or spoiled'],
    ['n.', 'a sour cocktail made with liquor, lemon or lime juice, and sugar; the taste experience of vinegar or lemon']
  ],
  plus: [
    ['prep.', 'with the addition of; together with'],
    ['n.', 'a positive quantity or sign (+); an advantage or additional benefit']
  ],
  evolve: [
    ['v.', 'develop gradually over time, especially into a more complex or advanced form; undergo evolution'],
    ['v.', 'cause to develop or change gradually']
  ],
  sensible: [
    ['adj.', 'having or showing good sense; practical, reasonable, or wise'],
    ['adj.', 'able to feel or perceive; readily perceived by the senses']
  ],
  trash: [
    ['n.', 'worthless or discarded material; refuse, garbage'],
    ['v.', 'to dispose of (something useless or old); discard or wreck']
  ],
  critical: [
    ['adj.', 'marked by a tendency to find and call attention to errors and flaws'],
    ['adj.', 'at or of a point at which a property or phenomenon suffers an abrupt change especially having enough mass to sustain a chain reaction']
  ],
  earn: [
    ['v.', 'acquire or deserve by one\'s efforts or actions'],
    ['v.', 'receive money in return for work or services']
  ],
  CERN: [
    ['n.', 'European Organization for Nuclear Research, a particle physics laboratory near Geneva']
  ],
  halt: [
    ['v.', 'bring or come to a stop; stop moving or proceeding'],
    ['n.', 'a stop or pause in movement or activity']
  ],
  consent: [
    ['n.', 'permission for something to happen or be done'],
    ['v.', 'agree to something or give permission (consent to)']
  ],
  esteem: [
    ['n.', 'respect and admiration for someone or something'],
    ['v.', 'respect and admire; consider or regard in a specified way']
  ],
  ornament: [
    ['n.', 'a thing used to add beauty or decoration'],
    ['v.', 'to decorate or add beauty to something']
  ],
  counsel: [
    ['n.', 'advice or guidance, especially given formally; a lawyer who represents a client in court'],
    ['v.', 'give advice or guidance to someone']
  ],
  curse: [
    ['n.', 'a swear word or offensive expression; a cause of great trouble or harm'],
    ['v.', 'use offensive words against someone or something; wish evil upon']
  ],
  discipline: [
    ['n.', 'training or control that produces orderly behavior and self-control; a branch of knowledge'],
    ['v.', 'train or control someone to obey rules; punish for disobedience']
  ],
  embrace: [
    ['v.', 'hold someone closely in the arms; accept or include something eagerly'],
    ['n.', 'the act of holding someone closely in the arms']
  ],
  exile: [
    ['n.', 'the state of being forced to live away from one\'s own country; a person living in exile'],
    ['v.', 'force someone to leave their own country or home, usually for political reasons']
  ],
  fatigue: [
    ['n.', 'extreme tiredness resulting from hard work or stress; weakness in materials caused by repeated stress'],
    ['v.', 'make tired or exhausted; weaken']
  ],
  gamble: [
    ['v.', 'play games for money; take a risk in the hope of a favorable result'],
    ['n.', 'a risky act or undertaking; a bet or wager']
  ],
  hint: [
    ['n.', 'a slight or indirect suggestion; a small amount or trace'],
    ['v.', 'suggest or indicate something indirectly']
  ],
  levy: [
    ['v.', 'impose and collect a tax, fee, or fine'],
    ['n.', 'a tax or fee imposed by an authority']
  ],
  manufacture: [
    ['v.', 'make goods by processing raw materials, especially in large quantities; invent or fabricate'],
    ['n.', 'the production of goods from raw materials; manufactured products']
  ],
  perspective: [
    ['n.', 'a particular attitude toward or way of regarding something; the art of showing depth and distance on a flat surface'],
    ['adj.', 'of or relating to pictorial perspective']
  ],
  strain: [
    ['v.', 'stretch or pull tightly; injure a muscle by overuse; make a great effort; filter'],
    ['n.', 'pressure or tension; an injury to a muscle; a distinct variety or breed']
  ],
  audio: [
    ['adj.', 'of or relating to sound or its recording and reproduction'],
    ['n.', 'recorded sound or its signal; sound-reproduction equipment']
  ],
  encounter: [
    ['v.', 'meet unexpectedly or by chance; experience or face (difficulties)'],
    ['n.', 'an unexpected or casual meeting; a confrontation']
  ],
  deadlock: [
    ['n.', 'a situation in which no progress can be made; a complete standstill'],
    ['v.', 'bring or come to a complete standstill']
  ],
  lurk: [['v.', 'remain hidden while waiting to attack or do something; exist unseen or unnoticed']],
  reply: [
    ['v.', 'say or write something in response to a question or statement'],
    ['n.', 'a spoken or written answer or response']
  ],
  access: [
    ['n.', 'the right or opportunity to use or obtain something; a way of entering or reaching a place'],
    ['v.', 'reach, enter, or use something; obtain or retrieve data from a computer system']
  ],
  extract: [
    ['v.', 'remove or take something out, especially with effort; obtain (a substance) by pressing or chemical process'],
    ['n.', 'a short passage taken from a book or speech; a concentrated substance obtained by extraction']
  ],
  revise: [
    ['v.', 'examine and improve or correct something, such as a text or plan; study again for an exam'],
    ['n.', 'a revision or correction']
  ],
  scare: [
    ['v.', 'make someone afraid; frighten'],
    ['n.', 'a sudden feeling of fear or panic']
  ],
  aim: [
    ['n.', 'a purpose or goal that someone wishes to achieve; the act of pointing something at a target'],
    ['v.', 'point or direct (a weapon or object) at a target; intend or try to achieve something']
  ],

  // Retained high-frequency words whose upstream enSenses missed the main sense or POS
  chase: [
    ['v.', 'run after in order to catch; pursue or seek persistently'],
    ['n.', 'the act of pursuing or running after someone or something']
  ],
  chip: [
    ['n.', 'a small thin piece broken off a hard material; a tiny electronic circuit on a silicon wafer; (usually chips) French fries'],
    ['v.', 'cut or break off small pieces from something']
  ],
  keen: [
    ['adj.', 'eager or enthusiastic; sharp or quick to notice'],
    ['adj.', 'having a fine cutting edge; intense or strong']
  ],
  loan: [
    ['n.', 'an amount of money lent, usually with interest; the act of lending something'],
    ['v.', 'lend (money or an object) temporarily']
  ],
  flourish: [
    ['v.', 'grow or develop successfully and strongly; wave or brandish something'],
    ['n.', 'a bold or showy gesture; an ornamental phrase or decoration']
  ],
  boost: [
    ['v.', 'increase, improve, or strengthen something; encourage or promote'],
    ['n.', 'an increase, improvement, or source of encouragement']
  ],
  blend: [
    ['v.', 'mix or combine two or more things so that they become one'],
    ['n.', 'a mixture of different things; a combination']
  ],
  display: [
    ['v.', 'show or present something so that it can be seen; exhibit'],
    ['n.', 'an arrangement or exhibition intended to be seen; an electronic screen']
  ],
  dictate: [
    ['v.', 'say aloud for someone else to write down; order, determine, or control'],
    ['n.', 'an order or rule that must be obeyed']
  ],
  lower: [
    ['adj.', 'comparative of low; less high in position, rank, or amount'],
    ['v.', 'move down; reduce in amount, degree, or value']
  ],
  lag: [
    ['v.', 'fall behind or move more slowly than others'],
    ['n.', 'a delay or period of falling behind; a time interval between events']
  ],
  claim: [
    ['v.', 'state or assert that something is true; demand as a right; take (a life)'],
    ['n.', 'an assertion that something is true; a demand or right to something']
  ],
  contact: [
    ['n.', 'communication or interaction with someone; the state of touching'],
    ['v.', 'communicate with someone; touch or come into physical contact with']
  ],
  contrast: [
    ['n.', 'a difference or opposition between two things; the effect of comparing differences'],
    ['v.', 'compare two things to show their differences; form a striking difference']
  ],
  exhaust: [
    ['v.', 'use up all of something; make extremely tired'],
    ['n.', 'waste gases from an engine; the pipe or system that carries them away']
  ],

  hacker: [
    ['n.', 'a person who uses computers to gain unauthorized access to data; an expert computer programmer']
  ],
  joint: [
    ['n.', 'a point where two parts are joined, especially a place where bones meet; a place of low-cost food and entertainment'],
    ['adj.', 'shared, held, or done by two or more people or things together']
  ],
  invalid: [
    ['adj.', 'not valid or legally acceptable; not able to be used or accepted'],
    ['n.', 'a person made weak or disabled by illness or injury']
  ],
  peter: [
    ['v.', 'diminish or fade gradually until it stops (often peter out)'],
    ['n.', 'a male given name; a leading disciple of Jesus in the New Testament']
  ],
  fil: [['n.', 'a monetary unit of Iraq, equal to one thousandth of a dinar']],
  heal: [
    ['v.', 'become healthy or whole again; cure or restore to health'],
    ['v.', 'settle or repair a dispute or relationship']
  ],
  contaminate: [
    ['v.', 'make impure or harmful by adding a polluting or poisonous substance'],
    ['v.', 'make radioactive by adding radioactive material']
  ],
  provided: [['conj.', 'on the condition or understanding that; if; as long as']],
  apt: [
    ['adj.', 'naturally disposed or likely to do something (apt to); suitable or appropriate'],
    ['adj.', 'quick to learn or understand; clever']
  ],
  awesome: [['adj.', 'inspiring awe or admiration; excellent or very impressive']],
  adjacent: [
    ['adj.', 'next to or adjoining something else; having a common boundary'],
    ['adj.', 'neighboring in space or position; close or nearby']
  ],
  flirt: [
    ['v.', 'behave in a playful or romantic way with someone; consider or treat something casually (flirt with)'],
    ['n.', 'a person who flirts; an act of flirting']
  ],
  pity: [
    ['n.', 'sympathy and sorrow for someone else\'s suffering; an unfortunate event or situation'],
    ['v.', 'feel sorrow or sympathy for']
  ],
  frustrate: [
    ['v.', 'hinder or prevent (the efforts, plans, or desires) of'],
    ['v.', 'cause someone to feel disappointed or discouraged']
  ],
  heritage: [['n.', 'property, traditions, or culture handed down from previous generations']]
};

export const r4Phonetics = {};

// --- Semantic review ledger ----------------------------------------------------------
const BASIS_NAMED = '2026-12-22 R4 复验盲抽点名（fresh-sample-review-r4）逐词核对中英义项、词性、领域行与搭配例句';
const BASIS_SCAN = '2026-12-22 R4 同类扩展扫描：高频 889/九书待核或已审词逐词核对中英义项、词性、搭配与例句';
const rev = (conclusion, basis) => ({ conclusion, basis });

export const r4ReviewedWords = {
  // Named R4 fixes
  collaboration: rev('修订：删除把“通敌行为”误译为人物（通敌卖国者，奸细）的 [法] 领域行，改为 n. 合作，协作；勾结，通敌；英文释义按“合作／通敌”两义保留。', BASIS_NAMED),
  vegetarian: rev('修订：删除中文名词义中不属于素食者的“食草动物”，保留 n. 素食者、adj. 素食的；英文释义补齐名词与形容词两义。', BASIS_NAMED),
  race: rev('修订：[计] 领域行“欧州高级通信研究开发计划”更正为“欧洲高级通信研究开发计划”；整理普通义项，英文释义补齐名词“比赛/竞争”与动词“赛跑/疾走”两义。', BASIS_NAMED),
  devise: rev('R4 修订：保留中文 vt. 设计，发明，想出；图谋；遗赠给与 n. 遗赠；英文释义补齐主要动词“设计/发明/想出”义，并保留法律名词“遗赠”义（原仅列法律名词义）。', BASIS_NAMED),
  grant: rev('R4 修订：中文补充“准许，准予；承认（某事属实）”；英文释义补齐主要动词“授予/准予”义，并保留名词“拨款/补助金”义（原仅列名词义）。', BASIS_NAMED),
  crawl: rev('R4 修订：中英文补齐主要动词“爬行/缓慢行进”义，名词保留“缓慢移动、爬泳（自由泳）、养鱼池”，英文保留泳姿与缓慢移动两义。', BASIS_NAMED),
  lobby: rev('R4 修订：中文保留 n. 大厅，门厅，休息室；游说团体与 v. 游说；英文释义补齐“大厅/门厅”名词主义并保留游说团体与动词游说义（原仅列游说团体名词义）。', BASIS_NAMED),
  sour: rev('R4 修订：英文释义补齐主要形容词“酸的/变酸的”义，并保留名词“酸味/酸饮料（酸酒）”义；中文整理为 adj./vi./vt./n. 四行。', BASIS_NAMED),
  plus: rev('R4 修订：英文释义补齐介词“加上/外加”与名词“正号/附加额/优点”主要义（原仅列两条形容词义）；中文与 [计] 正差保留。', BASIS_NAMED),
  evolve: rev('R4 修订：英文释义以常用动词“逐渐演变/发展；进化”替换弱义 work out，并保留使发展/使进化义；中文首义“演变，逐渐发展；进化”与例句一致。', BASIS_NAMED),
  sensible: rev('R4 修订：删除 [医] 领域行，中文首义改为常用“明智的，合情理的”并保留“可感觉的/敏感的”；英文释义补齐“明智/合情理”常用义，保留可感觉义。', BASIS_NAMED),
  trash: rev('R4 修订：英文释义先给名词“垃圾/废物”主英义（替换原首义 worthless people 并调整排序），保留动词“丢弃”义；中文补充劣质品/捣毁义。', BASIS_NAMED),
  critical: rev('R4 修订：中文形容词行去除重复的“危急的”，保留“至关重要的，关键的；批评的，挑剔的；危急的，临界的；危象的”专业义；英文释义保持两义。', BASIS_NAMED),
  earn: rev('修订：更正 [计] 领域行错字“欧州”→“欧洲”（欧洲学术研究网）；英文释义补充“靠工作赚得”义。', BASIS_NAMED),

  // Pending high-frequency 889 cleanup
  halt: rev('修订：清理 [计] 停止 领域行，整理为 n. 停止/暂停与 v.（使）停止/踌躇；英文释义补齐名词义。', BASIS_SCAN),
  consent: rev('修订：英文释义补齐动词“同意/许可”义并保留名词义；中文补充 consent to 用法。', BASIS_SCAN),
  esteem: rev('修订：英文释义补齐主要动词“尊敬/认为”义并保留名词“尊敬/敬重”义。', BASIS_SCAN),
  ornament: rev('修订：英文释义补齐主要名词“装饰品/点缀品”义并保留动词“装饰”义（原仅列 v. be an ornament to）。', BASIS_SCAN),
  counsel: rev('修订：英文释义补齐动词“劝告/建议”义并调整名词为“忠告/法律顾问”主义（原仅列律师与建议两条名词义）。', BASIS_SCAN),
  curse: rev('修订：英文释义补齐动词“诅咒/咒骂”义，保留名词“咒骂/祸因”两义。', BASIS_SCAN),
  discipline: rev('修订：中文补全“纪律/学科/惩罚”义；英文释义补齐动词“训练/惩罚”义并保留名词“学科/纪律”义。', BASIS_SCAN),
  embrace: rev('修订：中文合并 vi./vt. 为 v. 并补“欣然接受”义；英文释义补齐动词“拥抱/接受/包含”义并保留名词义。', BASIS_SCAN),
  exile: rev('修订：英文释义补齐动词“流放/放逐”义并保留名词“流放/流亡者”义。', BASIS_SCAN),
  fatigue: rev('修订：删除生硬 adj. 行，保留 n./vt./vi.；英文释义补齐动词“使疲劳”义并保留名词“疲劳/材料疲劳”义。', BASIS_SCAN),
  gamble: rev('修订：英文释义补齐动词“赌博/冒险”义并保留名词义；中文补充风险行动义。', BASIS_SCAN),
  hint: rev('修订：英文释义补齐动词“暗示/示意”义，名词补充“少许/迹象”义。', BASIS_SCAN),
  levy: rev('修订：英文释义补齐动词“征收/征税”义并保留名词“税款”义；中文整理为 n./vt./vi.。', BASIS_SCAN),
  manufacture: rev('修订：中英文调整为动词优先（制造/编造）并保留名词“制造/产品”义；删除英文例句残留。', BASIS_SCAN),
  perspective: rev('修订：清理 [计] 透视 领域行；英文释义补齐视角/观点与透视法主义并补形容词义；中文保持 n./adj.。', BASIS_SCAN),
  strain: rev('修订：英文释义补齐动词“拉紧/扭伤/过滤”义并保留名词“压力/拉伤/品种”义。', BASIS_SCAN),
  audio: rev('修订：清理 [电] 声频 领域行；中文补 n. 音频/音响设备，英文释义改为 adj./n. 两义。', BASIS_SCAN),
  encounter: rev('修订：英文释义补齐主要动词“遇见/遭遇”义并保留名词“相遇/遭遇”义。', BASIS_SCAN),

  // Pending wordbook cleanup
  deadlock: rev('修订：英文释义补齐动词“（使）停顿/相持不下”义并保留名词“僵局”；[计] 死锁 专业义保留。', BASIS_SCAN),
  lurk: rev('修订：清理 [计] 隐匿阅读 生僻领域行，保留 vi. 潜伏/埋伏/潜藏；英文释义覆盖埋伏与潜藏两义。', BASIS_SCAN),
  reply: rev('修订：清理重复 [计] 答复 领域行；英文释义补齐动词“回答/答复”义并保留名词义。', BASIS_SCAN),
  access: rev('修订：清理重复 [计] 访问/存取 领域行（并入 vt.）；英文释义补齐动词“访问/使用/存取”义并保留名词“通路/使用权”义。', BASIS_SCAN),
  extract: rev('修订：清理重复 [计] 提取 领域行；中文整理为 vt./n.，英文释义覆盖“取出/提取”与名词“摘录/提取物”义。', BASIS_SCAN),
  revise: rev('修订：中文补充 vi. 复习（英式）义并整理 n./vt./vi.；英文释义补齐“修订/复习”两义与名词义。', BASIS_SCAN),
  scare: rev('修订：英文释义补齐动词“惊吓/使恐慌”义并保留名词“惊吓/恐慌”义。', BASIS_SCAN),
  aim: rev('修订：删除 [计] 领域行中误挂的多条计算机缩略语噪声，整理为 n. 目标/瞄准与 v. 瞄准/致力；英文释义补齐动词“瞄准/打算”义。', BASIS_SCAN),

  // Retained high-frequency words with missing / obscure main English senses
  chase: rev('R4 修订：英文释义原首义为美国政治家人名与印刷金属框，改为常用动词“追赶/追求”与名词“追逐”义；中文保持追捕/追逐/追求。', BASIS_SCAN),
  chip: rev('R4 修订：英文释义原为原木浮标与牛粪干等生僻义，改为名词“碎片/芯片/薯条”与动词“削下碎片”主义。', BASIS_SCAN),
  keen: rev('R4 修订：英文释义将原首义“挽歌”调整为常用形容词“热切/敏锐”与“锋利/强烈”两义；中文保留 adj./n./v.。', BASIS_SCAN),
  loan: rev('R4 修订：英文释义补齐主要动词“借出/贷给”义并保留名词“贷款”义。', BASIS_SCAN),
  flourish: rev('R4 修订：英文释义补齐主要动词“繁荣/茂盛/挥舞”义并保留名词“炫耀/修饰”义（原仅列两条名词义）。', BASIS_SCAN),
  boost: rev('R4 修订：英文释义补齐主要动词“提高/促进/增强”义并保留名词“推动/鼓舞”义。', BASIS_SCAN),
  blend: rev('R4 修订：英文释义补齐主要动词“混合/融合”义并保留名词“混合物”义。', BASIS_SCAN),
  display: rev('R4 修订：英文释义补齐主要动词“展示/陈列/显示”义并保留名词“展示/显示器”义。', BASIS_SCAN),
  dictate: rev('R4 修订：英文释义补齐主要动词“口述/规定/命令”义并保留名词“命令/规定”义。', BASIS_SCAN),
  lower: rev('R4 修订：英文释义补齐形容词“较低的/下级的”义并保留动词“降低”义。', BASIS_SCAN),
  lag: rev('R4 修订：英文释义补齐名词“延迟/落后”与动词“落后/滞后”主义，替换生僻的抛掷义。', BASIS_SCAN),
  claim: rev('R4 修订：英文释义补齐主要动词“声称/主张/索赔”义并保留名词“声明/要求权”义。', BASIS_SCAN),
  contact: rev('R4 修订：英文释义补齐主要动词“联系/接触”义并保留名词“联系/接触”义。', BASIS_SCAN),
  contrast: rev('R4 修订：英文释义补齐主要动词“对比/形成对比”义并保留名词“对比/差异”义。', BASIS_SCAN),
  exhaust: rev('R4 修订：英文释义补齐主要动词“耗尽/使精疲力尽”义并保留名词“尾气/排气装置”义。', BASIS_SCAN),

  // Additional pending/retained words from the R4 risk scan
  hacker: rev('修订：英文释义原首义为“打高尔夫很差的人”，改为计算机入侵者/技术高手主义，与中文“黑客；计算机技术高手”一致。', BASIS_SCAN),
  joint: rev('修订：中文合并 vt./vi. 为 v.；英文释义将原生僻义“不体面娱乐场所”调整，补主要名词“关节/接合处”与形容词“共同的/联合的”义。', BASIS_SCAN),
  invalid: rev('R4 修订：英文释义原首条为名词“病人”并附退休动词，改为形容词“无效的/作废的”首义并保留名词“病人/病弱者”义，与中文首义一致。', BASIS_SCAN),
  peter: rev('修订：中文补充“peter out”耗尽义与名词“彼得（男子名）”；英文释义原仅人名，改为动词“逐渐消失/耗尽”首义并保留男子名/门徒义。', BASIS_SCAN),
  fil: rev('修订：英文释义原为错误词源“imp. of Fall”，改为伊拉克辅币费尔（1/1000 第纳尔）定义，与中文一致。', BASIS_SCAN),
  heal: rev('R4 修订：英文释义补齐及物动词“治愈/使和解”义并保留不及物“痊愈”义；中文整理为 vt./vi. 两行。', BASIS_SCAN),
  contaminate: rev('修订：清理 [化] 污染 重复领域行；英文释义原仅“放射性污染”，补齐主要义“污染/弄脏/毒害”并保留放射性义。', BASIS_SCAN),
  provided: rev('修订：英文释义原误列 give 的过去分词两义，改为连词“倘若/只要/以……为条件”定义，与中文一致。', BASIS_SCAN),
  apt: rev('修订：删除 [计] 领域行中误挂的多条自动控制缩略语噪声；中文补全“有……倾向/恰当/聪明”义，英文释义补“恰当/聪明”义。', BASIS_SCAN),
  awesome: rev('修订：中文补充现代常用义“极好的，了不起的（口语）”并保留“引起敬畏的”；英文释义合并敬畏与极好两义。', BASIS_SCAN),
  adjacent: rev('修订：删除重复 [机] 领域行；英文第二条去除拼写错误示例（Conncecticut），改为通用的相邻/共边定义。', BASIS_SCAN),
  flirt: rev('修订：中文合并为 v./n. 两行并补“调情/轻率对待”义；英文释义补齐动词“调情/轻率对待（flirt with）”义与名词义。', BASIS_SCAN),
  pity: rev('R4 修订：英文释义补全“同情/怜悯”与“憾事”两义及动词义，不再仅列“unfortunate development”一条名词义。', BASIS_SCAN),
  frustrate: rev('修订：删除生硬 adj. 行，中文改为 vt. 挫败/阻止/使沮丧；英文释义由“treat cruelly”改为“使沮丧/灰心”义。', BASIS_SCAN),
  heritage: rev('修订：删除误挂 [医] 遗传性 领域行，中文保留遗产/继承物并补“传统”，英文释义改为“世代相传的财产、传统或文化”。', BASIS_SCAN)
};
