// High-frequency confusable word groups for Chinese university learners (bidirectional mapping).
// Every pair/group produces helpful contrast entries on each member word.

const CONFUSABLE_GROUPS = [
  [
    ['affect', '通常作动词“影响，打动”（affect the outcome）'],
    ['effect', '多作名词“效果，影响”（have an effect on），作动词意为“实现，促成”']
  ],
  [
    ['adapt', '“适应（adapt to）；改编（adapt from）”，注意字母 a'],
    ['adopt', '“采用，采纳（制度/方法）；收养（孩子）”，注意字母 o'],
    ['adept', '形容词“熟练的，擅长的（adept at）”，注意字母 e']
  ],
  [
    ['accept', '“接受，认可”（主观愿意接受）'],
    ['except', '介词/连词“除……之外（不包括在内）”']
  ],
  [
    ['access', '“进入；使用权，获取途径（gain access to）”'],
    ['assess', '“评估，评价，估算（assess the risk）”'],
    ['excess', '“过量，过度；超过（in excess of）”']
  ],
  [
    ['advice', '不可数名词“建议，忠告”（a piece of advice）'],
    ['advise', '动词“建议，劝告”（advise sb. to do）']
  ],
  [
    ['alone', '形容词/副词“独自一人的，单独地”，客观陈述状态，不带感情色彩'],
    ['lonely', '形容词“孤独的，寂寞的；偏僻的”，强调主观情感上的孤单']
  ],
  [
    ['already', '副词“已经”（多用于肯定句）'],
    ['all ready', '词组“全部准备好了”']
  ],
  [
    ['altogether', '副词“总共；完全地，总而言之”'],
    ['all together', '词组“全部一起，共同”']
  ],
  [
    ['angel', '名词“天使”'],
    ['angle', '名词“角度，视角；角”']
  ],
  [
    ['arise', '不及物动词“出现，产生（arise from 由……引起）”'],
    ['arouse', '及物动词“唤起，激起（arouse interest/curiosity）”'],
    ['rise', '不及物动词“上升，上涨，起床（prices rise）”'],
    ['raise', '及物动词“举起，提高，提出，抚养，筹集（raise funds）”']
  ],
  [
    ['aboard', '介词/副词“在（船、飞机、车）上，登机/上船”'],
    ['abroad', '副词“在国外，到国外”'],
    ['board', '名词“木板；董事会；膳食”；动词“登上（交通工具）”'],
    ['broad', '形容词“宽阔的，广泛的”']
  ],
  [
    ['assure', '“向（某人）保证，使确信”（assure sb. of / that）'],
    ['ensure', '“确保，保证（某事发生）”（ensure safety / ensure that）'],
    ['insure', '“给……上保险”']
  ],
  [
    ['attribute', '“把（结果）归因于……（attribute A to B，A 是果，B 是因）”'],
    ['contribute', '“有助于，贡献；投稿（contribute to，前因后果）”'],
    ['distribute', '“分发，分配，分布”']
  ],
  [
    ['award', '侧重官方或比赛授予的“奖品，奖金，裁决”'],
    ['reward', '侧重对努力、工作或善行的“报酬，回报，奖赏”']
  ],
  [
    ['bare', '“裸露的，光秃的；勉强的（bare minimum）”'],
    ['bear', '“熊；忍受，承担”']
  ],
  [
    ['breath', '名词“呼吸，气息”（take a deep breath）'],
    ['breathe', '动词“呼吸”（breathe fresh air）']
  ],
  [
    ['capital', '“首都；资本；大写字母”（结尾 -al）'],
    ['capitol', '“（美国）国会大厦，州议会大厦”（结尾 -ol）']
  ],
  [
    ['cite', '“引用，引证（文献、例子）”'],
    ['site', '“地点，场所，网站”'],
    ['sight', '“视力；视野；景象”']
  ],
  [
    ['classic', '“经典的，一流的，有代表性的”'],
    ['classical', '“古典的（音乐、文学、建筑等传统流派）”']
  ],
  [
    ['climate', '指某地区长期的“气候；（社会、舆论）风气，氛围”'],
    ['weather', '指短期、具体的“天气，气象”']
  ],
  [
    ['coarse', '形容词“粗糙的；粗俗的”'],
    ['course', '名词“课程；过程；航线；一道菜”']
  ],
  [
    ['collision', '“碰撞，冲突”'],
    ['collusion', '“勾结，串通”']
  ],
  [
    ['complement', '“补充，补足，使完美（complement each other）”'],
    ['compliment', '“赞美，恭维，致意（pay a compliment）”']
  ],
  [
    ['compose', '“组成，构成（整体）；创作（音乐、诗歌）”，常见 be composed of'],
    ['comprise', '“包含，由……组成”（主动用整体作主语：comprise 10 chapters）'],
    ['consist', '必须与 of 连用（consist of），且不能用于被动语态']
  ],
  [
    ['comprehensive', '“全面的，综合的，详尽的（comprehensive analysis）”'],
    ['comprehensible', '“可理解的，容易懂的”']
  ],
  [
    ['confident', '形容词“自信的，有把握的”'],
    ['confidential', '形容词“机密的，保密的”']
  ],
  [
    ['conform', '“遵守，符合，顺从（conform to rules）”'],
    ['confirm', '“确认，证实，批准”']
  ],
  [
    ['conscience', '名词“良心，道德心”'],
    ['conscious', '形容词“有意识的，意识到的，清醒的”']
  ],
  [
    ['conservation', '“（自然资源、能源、生态的）保护，节约”'],
    ['conversation', '“谈话，交谈”']
  ],
  [
    ['considerable', '“相当大的，相当多的，值得注意的”'],
    ['considerate', '“体贴的，考虑周到的”']
  ],
  [
    ['continual', '“频繁反复的，时断时续但屡次发生的（常带不满色彩）”'],
    ['continuous', '“连续不断的，无间断的”']
  ],
  [
    ['costume', '“（特定场合或戏剧的）服装，戏服”'],
    ['custom', '“习俗，风俗；海关（Customs）”']
  ],
  [
    ['council', '“委员会，理事会，议会（city council）”'],
    ['counsel', '“忠告，建议；法律顾问，律师”']
  ],
  [
    ['credible', '“可信的，可靠的（credible source）”'],
    ['creditable', '“值得称赞的，体面的”'],
    ['credulous', '“轻信的，易受骗的”']
  ],
  [
    ['dairy', '“乳制品的；奶牛场，乳品店”'],
    ['diary', '“日记，日记簿”']
  ],
  [
    ['decent', '“体面的，得体的，不错的”'],
    ['descent', '“下降；血统，世系；斜坡”'],
    ['dissent', '“不同意，异议”']
  ],
  [
    ['desert', '名词“沙漠”；动词“抛弃，遗弃”'],
    ['dessert', '名词“（餐后）甜点，甜食”（两个 s）']
  ],
  [
    ['device', '名词“装置，设备，策略”（结尾 -ce）'],
    ['devise', '动词“设计，发明，想出（办法）”（结尾 -se）']
  ],
  [
    ['discreet', '“言行谨慎的，审慎的”'],
    ['discrete', '“离散的，各自独立的，不连续的”']
  ],
  [
    ['economic', '“经济（学）的，有关经济的（economic growth）”'],
    ['economical', '“节约的，省钱的，经济实惠的”']
  ],
  [
    ['eligible', '“有资格的，符合条件的（eligible for）”'],
    ['illegible', '“字迹模糊难辨的”']
  ],
  [
    ['emigrate', '“移居国外，迁出（emigrate from ...）”'],
    ['immigrate', '“移居入境，迁入（immigrate to ...）”'],
    ['migrate', '“迁移，迁徙（人口、候鸟或数据迁移）”']
  ],
  [
    ['eminent', '“杰出的，著名的，显赫的”'],
    ['imminent', '“即将来临的，迫在眉睫的”']
  ],
  [
    ['envelop', '动词“包住，笼罩”（无结尾 e）'],
    ['envelope', '名词“信封，封套”（有结尾 e）']
  ],
  [
    ['especially', '“尤其，特别地”，强调在同类中最突出'],
    ['specially', '“专门地，特地”，强调为特定目的而做']
  ],
  [
    ['everyday', '合成形容词“日常的，普通的”，只作定语（everyday life）'],
    ['every day', '时间副词短语“每天”，作状语（I read every day）']
  ],
  [
    ['expand', '“扩大，膨胀，扩展”'],
    ['expend', '“花费，消耗（时间、精力、资金）”'],
    ['extend', '“延伸，延长（时间或空间）；提供”']
  ],
  [
    ['explicit', '“明确的，直截了当的，详尽无遗的”'],
    ['implicit', '“含蓄的，暗示的，隐含的”']
  ],
  [
    ['farther', '多指空间距离上的“更远”'],
    ['further', '既可指距离，也常指抽象程度上的“进一步，更多的；促进”']
  ],
  [
    ['formal', '“正式的，正规的，形式上的”'],
    ['former', '“以前的，前者的（the former ... the latter）”']
  ],
  [
    ['historic', '“具有重大历史意义的，值得载入史册的（a historic moment）”'],
    ['historical', '“历史上的，与历史研究有关的（historical records）”']
  ],
  [
    ['human', '“人类的；人性的；人”'],
    ['humane', '“人道的，仁慈的，富有同情心的”']
  ],
  [
    ['imply', '主语“暗示，意味着”（说话人含蓄表达）'],
    ['infer', '主语“推断，推论”（听者/读者根据证据推理）']
  ],
  [
    ['incredible', '“难以置信的，极好的”'],
    ['incredulous', '“怀疑的，不轻信的”']
  ],
  [
    ['industrial', '“工业的，产业的（industrial revolution）”'],
    ['industrious', '“勤奋的，勤劳的，孜孜不倦的”']
  ],
  [
    ['ingenious', '“（设计、想法）巧妙的，独具匠心的”'],
    ['ingenuous', '“天真的，坦率的，不谙世事的”']
  ],
  [
    ['intense', '“强烈的，剧烈的，紧张的（intense pressure）”'],
    ['intensive', '“集中的，密集的，精深的（intensive listening/care）”']
  ],
  [
    ['judicial', '“司法的，法庭的，审判的”'],
    ['judicious', '“明智的，有判断力的，审慎的”']
  ],
  [
    ['later', '“后来，稍后，更晚的”'],
    ['latter', '“后者的；后半部分的”']
  ],
  [
    ['lay', '及物动词“放置，铺设；产卵”（过去式 laid，过去分词 laid）'],
    ['lie', '不及物动词“躺，位于”（过去式 lay，过去分词 lain）；或“说谎”（lied, lied）']
  ],
  [
    ['lightning', '名词“闪电”（无 e）'],
    ['lightening', '动词 lighten 的现在分词“减轻；变亮”']
  ],
  [
    ['loose', '形容词“松的，宽松的”；动词“松开”'],
    ['lose', '动词“丢失，失去，输掉”']
  ],
  [
    ['moral', '名词/形容词“道德（的），品行（的）；寓意”'],
    ['morale', '名词“士气，斗志，精神面貌”（结尾有 e）']
  ],
  [
    ['negligent', '“疏忽大意的，玩忽职守的”'],
    ['negligible', '“微不足道的，可忽略不计的”']
  ],
  [
    ['official', '“官方的，正式的；官员”'],
    ['officious', '“爱管闲事的，好发号施令的”']
  ],
  [
    ['passed', '动词 pass 的过去式/过去分词“经过，通过”'],
    ['past', '名词/形容词/介词“过去的，往昔；经过，超过”']
  ],
  [
    ['personal', '“个人的，私人的，亲自的”'],
    ['personnel', '集合名词“全体人员，职员；人事部门”']
  ],
  [
    ['perspective', '名词“视角，观点；透视法”'],
    ['prospective', '形容词“预期的，未来的，潜在的”']
  ],
  [
    ['practical', '“实际的，实用的，切实可行的”'],
    ['practicable', '“可行的，行得通的（多修饰计划、方案）”']
  ],
  [
    ['precede', '“在……之前发生，先于”'],
    ['proceed', '“继续进行，前进；开始”']
  ],
  [
    ['prescribe', '“开处方；规定，指示”'],
    ['proscribe', '“明令禁止，取缔”']
  ],
  [
    ['principal', '形容词“主要的，首要的”；名词“校长；本金”'],
    ['principle', '名词“原则，原理，准则”']
  ],
  [
    ['quiet', '形容词“安静的，平静的”'],
    ['quite', '副词“相当，颇；完全”']
  ],
  [
    ['respectable', '“值得尊敬的，体面的，相当好的”'],
    ['respectful', '“恭敬的，表示尊重的（主动对他人有礼貌）”'],
    ['respective', '“各自的，分别的（go to their respective seats）”']
  ],
  [
    ['stationary', '形容词“静止不动的，固定的”'],
    ['stationery', '名词“文具，信纸”']
  ],
  [
    ['sensible', '“明智的，合情理的，实用的”'],
    ['sensitive', '“敏感的，体贴的，易受影响的”']
  ],
  [
    ['simulate', '“模拟，模仿，假装”'],
    ['stimulate', '“刺激，激发，促进”']
  ],
  [
    ['social', '“社会的，社交的”'],
    ['sociable', '“好交际的，合群的，友善的”']
  ],
  [
    ['statue', '“雕像，塑像”'],
    ['status', '“地位，身份；状况，状态”'],
    ['statute', '“法令，法规，成文法”']
  ],
  [
    ['subjective', '“主观的，个人看法的”'],
    ['objective', '“客观的；目标，目的”']
  ],
  [
    ['successive', '“连续的，接连的，相继的”'],
    ['successful', '“成功的，有成就的”']
  ],
  [
    ['tackle', '“处理，应对（难题）；抢断，拦截”'],
    ['tickle', '“使发痒；逗乐”']
  ],
  [
    ['wander', '“漫步，徘徊，走神”'],
    ['wonder', '“想知道，好奇；惊奇，奇迹”']
  ],
  [
    ['reservoir', '“水库，蓄水池；储备”（标准拼写）'],
    ['reservior', '常见拼写错误，正确拼写为 reservoir']
  ],
  [
    ['Pole', '大写多指“波兰人”；小写 pole 指“极点，磁极，电极，杆”'],
    ['Polish', '大写指“波兰的，波兰语”（ˈpəʊlɪʃ）；小写 polish 指“擦亮，润色”（ˈpɒlɪʃ）']
  ],
  [
    ['worth', '介词性质形容词“值得……的（worth doing / worth 10 dollars）”'],
    ['worthy', '形容词“值得……的，相称的（worthy of + n. / worthy to be done）”']
  ],
  [
    ['aloud', '副词“出声地，大声地（read aloud）”，常指让人听见'],
    ['loud', '形容词/副词“响亮的，大声地（speak loud）”'],
    ['loudly', '副词“高声地，喧闹地”，有时带有吵闹含义']
  ],
  [
    ['alter', '动词“改变，修改，更改”'],
    ['altar', '名词“祭坛，圣坛”']
  ],
  [
    ['barely', '副词“仅仅，勉强，几乎不”'],
    ['rarely', '副词“很少，罕见地”']
  ],
  [
    ['cease', '动词“停止，终止，结束（多用于正式或持续状态）”'],
    ['seize', '动词“抓住，夺取，把握（seize the opportunity）”']
  ],
  [
    ['deduce', '“演绎，推断（根据已知事实推理）”'],
    ['induce', '“诱导，引起，促使”'],
    ['reduce', '“减少，降低，简化”']
  ],
  [
    ['definite', '“明确的，肯定的，确切的”'],
    ['infinite', '“无限的，无穷的”']
  ],
  [
    ['draft', '“草稿，草案；起草；汇票；穿堂风”'],
    ['drift', '“漂流，移动；大意，趋势”']
  ],
  [
    ['eager', '“热切的，渴望的（eager to do）”'],
    ['anxious', '“焦虑的，担忧的；也指急切盼望”']
  ],
  [
    ['eliminate', '“消除，排除，淘汰”'],
    ['illuminate', '“照亮，照明；阐明，解释”']
  ],
  [
    ['emerge', '“出现，浮现，显现（emerge from）”'],
    ['merge', '“合并，融合，并入”']
  ],
  [
    ['evaluate', '“评估，评价（evaluate performance）”'],
    ['elevate', '“提升，抬高，提拔”']
  ],
  [
    ['exhausted', '“精疲力竭的，耗尽的”'],
    ['exhaustive', '“详尽彻底的，无遗漏的（exhaustive research）”']
  ],
  [
    ['extinct', '“灭绝的，绝种的；熄灭的”'],
    ['distinct', '“明显的，截然不同的，清晰的”'],
    ['instinct', '“本能，直觉”']
  ],
  [
    ['facility', '“设施，设备；便利条件；天赋”'],
    ['faculty', '“（高校）全体教员；院系；能力，官能”']
  ],
  [
    ['flash', '“闪光，闪烁；突然闪现”'],
    ['flesh', '“肉，肉体，果肉”'],
    ['flush', '“脸红；冲洗，冲刷；齐平的”']
  ],
  [
    ['flourish', '“繁荣，兴旺，茁壮成长”'],
    ['nourish', '“滋养，养育，怀有（希望）”']
  ],
  [
    ['formula', '“公式，方程式；配方，方案”'],
    ['format', '“格式，版式，安排方式”']
  ],
  [
    ['general', '“一般的，普遍的，总体的；将军”'],
    ['generous', '“慷慨的，大方的；大量的”']
  ],
  [
    ['glance', '“一瞥，扫视（at a glance）”'],
    ['glare', '“怒目而视；强光刺眼”'],
    ['glimpse', '“短暂地瞥见（catch a glimpse of）”']
  ],
  [
    ['hard', '形容词/副词“困难的；坚硬的；努力地（work hard）”'],
    ['hardly', '否定副词“几乎不，简直不（hardly ever）”']
  ],
  [
    ['ideal', '“理想的，完美的；理想”'],
    ['idle', '“空闲的，懒散的，停转的”']
  ],
  [
    ['imaginary', '“虚构的，想象出来的，假想的”'],
    ['imaginative', '“富有想象力的，创新的”'],
    ['imaginable', '“可想象得到的，一切可能的”']
  ],
  [
    ['incident', '“事件，事变（常指插曲、突发小事件）”'],
    ['accident', '“意外事故，车祸，偶然事件”']
  ],
  [
    ['initial', '“最初的，开始的；姓名首字母”'],
    ['initiate', '“发起，开始，创始；传授”']
  ],
  [
    ['integrate', '“使整合，融入，合并”'],
    ['integrity', '“正直，诚实；完整性（academic integrity）”']
  ],
  [
    ['involve', '“包含，涉及，使参与（be involved in）”'],
    ['evolve', '“演变，进化，逐步发展”'],
    ['revolve', '“旋转，围绕……转（revolve around）”']
  ],
  [
    ['literally', '“照字面地；确实地，简直”'],
    ['literary', '“文学的，文艺的”'],
    ['literate', '“有读写能力的，有文化的”']
  ],
  [
    ['loyal', '“忠诚的，忠实的”'],
    ['royal', '“皇室的，王室的”']
  ],
  [
    ['manner', '“方式，方法；态度（复数 manners 指礼貌）”'],
    ['matter', '“事情，问题；物质；要紧（动词）”']
  ],
  [
    ['medal', '“奖牌，勋章”'],
    ['metal', '“金属”'],
    ['mental', '“心理的，精神的，智力的”']
  ],
  [
    ['medium', '“媒介，介质；中等的”'],
    ['median', '“中位数的；中间值，隔离带”']
  ],
  [
    ['momentary', '“瞬间的，片刻的”'],
    ['momentous', '“极其重大的，关键的（a momentous decision）”']
  ],
  [
    ['notify', '“正式通知，通报”'],
    ['certify', '“证明，证实，发给证书”'],
    ['verify', '“核实，查证，验证”']
  ],
  [
    ['observe', '“观察；遵守；庆祝”'],
    ['preserve', '“保护，保存，维护”'],
    ['reserve', '“预订；保留，储备”'],
    ['conserve', '“节约，保护（资源、能源）”']
  ],
  [
    ['occasion', '“场合，时机；特殊事件”'],
    ['opportunity', '“机会，良机”']
  ],
  [
    ['opponent', '“对手，反对者”'],
    ['component', '“组成部分，零件，成分”']
  ],
  [
    ['optimistic', '“乐观的，抱有希望的”'],
    ['pessimistic', '“悲观的，消极的”']
  ],
  [
    ['patent', '“专利，专利权；明显的”'],
    ['patient', '“有耐心的；病人，患者”']
  ],
  [
    ['phase', '“阶段，时期，方面”'],
    ['phrase', '“短语，词组；措辞”']
  ],
  [
    ['popular', '“受欢迎的，流行的，大众的”'],
    ['populous', '“人口稠密的，人烟众多的”']
  ],
  [
    ['pray', '“祈祷，祈求”'],
    ['prey', '“猎物，受害者；捕食（prey on）”']
  ],
  [
    ['predict', '“预测，预言，预报”'],
    ['prevail', '“盛行，占优势，获胜”'],
    ['prevent', '“阻止，预防，妨碍”']
  ],
  [
    ['price', '“价格，代价”'],
    ['prize', '“奖品，奖金；珍视”']
  ],
  [
    ['priority', '“优先事项，优先权”'],
    ['prior', '“先前的，优先的（prior to 在……之前）”']
  ],
  [
    ['produce', '“生产，制造；产生”'],
    ['product', '“产品，制品；乘积”'],
    ['production', '“生产，产量；作品”']
  ],
  [
    ['profession', '“（需专门教育的）职业，行业”'],
    ['professor', '“教授”']
  ],
  [
    ['profit', '“利润，收益；获益”'],
    ['prophet', '“先知，预言家”']
  ],
  [
    ['prospect', '“前景，展望；可能性”'],
    ['aspect', '“方面，层面；外观”'],
    ['inspect', '“检查，视察，检验”']
  ],
  [
    ['prove', '“证明，证实（prove to be）”'],
    ['improve', '“改善，提高，改进”']
  ],
  [
    ['publish', '“出版，发表，公布”'],
    ['punish', '“惩罚，处罚”']
  ],
  [
    ['purchase', '“购买，采购”'],
    ['pursue', '“追求，追逐，从事，继续探讨”']
  ],
  [
    ['quantity', '“数量，分量”'],
    ['quality', '“质量，品质，素质”']
  ],
  [
    ['quite', '“相当，很，完全”'],
    ['quit', '“停止，辞职，退出”']
  ],
  [
    ['recent', '“最近的，近来的”'],
    ['resent', '“怨恨，对……感到愤慨”']
  ],
  [
    ['recognize', '“认出，识别；承认，认可”'],
    ['realize', '“意识到，明白；实现（目标）”']
  ],
  [
    ['refer', '“提及，参考，查阅（refer to）”'],
    ['prefer', '“更喜欢，宁愿（prefer A to B）”'],
    ['confer', '“商讨，协商；授予（学位、称号）”']
  ],
  [
    ['regard', '“把……视为；尊重”'],
    ['reward', '“回报，奖励，报酬”']
  ],
  [
    ['relieve', '“缓解，减轻（痛苦、压力）；解除职务”'],
    ['retrieve', '“取回，找回，检索”']
  ],
  [
    ['require', '“需要，要求，规定”'],
    ['acquire', '“获得，学到，习得，收购”'],
    ['inquire', '“询问，打听，调查”']
  ],
  [
    ['resident', '“居民，住户；常驻的”'],
    ['president', '“总统，主席，大学校长”']
  ],
  [
    ['respond', '“回答，回应，作出反应（respond to）”'],
    ['correspond', '“相一致，符合；通信（correspond to/with）”']
  ],
  [
    ['retain', '“保持，保留，留住”'],
    ['attain', '“达到，获得，实现（目标、水平）”'],
    ['contain', '“包含，容纳；控制，抑制”'],
    ['maintain', '“维持，保养；坚持认为”']
  ],
  [
    ['revise', '“修订，修改；复习（英式）”'],
    ['review', '“复习，回顾；审查，评论”']
  ],
  [
    ['scare', '“惊吓，使害怕”'],
    ['scarce', '“稀缺的，不足的，罕见的”']
  ],
  [
    ['scene', '“场景，现场，景色，一幕”'],
    ['scenery', '“（总称）自然风景，景色（不可数）”']
  ],
  [
    ['sense', '“感觉，意识；意义，道理”'],
    ['tense', '“紧张的；时态”']
  ],
  [
    ['shade', '“树荫，阴凉处（无明显边界的阴凉）”'],
    ['shadow', '“（物体投下的）清晰影子，阴影”']
  ],
  [
    ['similar', '“相似的，类似的”'],
    ['familiar', '“熟悉的，熟知的”']
  ],
  [
    ['sole', '“唯一的，独有的；鞋底”'],
    ['soul', '“灵魂，心灵，精神”']
  ],
  [
    ['special', '“特别的，特殊的，专门的”'],
    ['specific', '“具体的，明确的，特定的”']
  ],
  [
    ['staff', '集合名词“全体职员，员工”'],
    ['stuff', '不可数名词“东西，材料，素材”']
  ],
  [
    ['static', '“静止的，静态的，不变的”'],
    ['statistic', '“统计数据（常用复数 statistics）”']
  ],
  [
    ['strict', '“严格的，严厉的，精确的”'],
    ['restrict', '“限制，限定，约束”']
  ],
  [
    ['subscribe', '“订阅，关注；同意（subscribe to）”'],
    ['describe', '“描述，描写，形容”'],
    ['inscribe', '“铭刻，题写”']
  ],
  [
    ['substance', '“物质；实质，主旨”'],
    ['substantial', '“大量的，可观的；实质性的”']
  ],
  [
    ['substitute', '“替代品；代替（substitute A for B）”'],
    ['constitute', '“构成，组成；设立，任命”']
  ],
  [
    ['suite', '“套房；一套（家具/软件）”'],
    ['suit', '“西装；诉讼；适合”']
  ],
  [
    ['superficial', '“表面的，肤浅的，浅薄的”'],
    ['artificial', '“人造的，人工的，虚伪的”']
  ],
  [
    ['survive', '“幸存，挺过，比……活得长”'],
    ['revive', '“复兴，复苏，使恢复生机”']
  ],
  [
    ['technique', '“技术，技巧，技能（具体操作方法）”'],
    ['technology', '“（总称）科技，工艺，工程技术”']
  ],
  [
    ['though', '连词“虽然，尽管”；副词“不过，然而”'],
    ['through', '介词/副词“穿过，通过，自始至终”'],
    ['thorough', '形容词“彻底的，详尽的，细致的”'],
    ['thought', '名词“想法，思考”；动词 think 的过去式']
  ],
  [
    ['transfer', '“转移，调动，转学，转账”'],
    ['transform', '“彻底改变，使改观，使变形”'],
    ['transmit', '“传输，传播，发射（信号/疾病）”']
  ],
  [
    ['urban', '“城市的，都市的”'],
    ['rural', '“农村的，乡村的”']
  ],
  [
    ['vacation', '“假期，休假”'],
    ['vocation', '“职业，使命感，天职”']
  ],
  [
    ['valid', '“有效的，有根据的，站得住脚的”'],
    ['vivid', '“生动的，鲜明的，逼真的”']
  ],
  [
    ['vary', '“变化，改变，各不相同”'],
    ['very', '“很，非常；正是（the very first）”']
  ],
  [
    ['wander_dup', undefined],
    ['wonder_dup', undefined]
  ],
  [
    ['waste', '“浪费；废物”'],
    ['waist', '“腰，腰部”']
  ],
  [
    ['whether', '连词“是否，无论”'],
    ['weather', '名词“天气”；动词“经受住”']
  ]
];

export const CONFUSABLES_MAP = (() => {
  const map = new Map();
  for (const group of CONFUSABLE_GROUPS) {
    const valid = group.filter(([w, d]) => w && d && !w.endsWith('_dup'));
    if (valid.length < 2) continue;
    for (const [word] of valid) {
      const others = valid
        .filter(([other]) => other.toLowerCase() !== word.toLowerCase())
        .map(([other, diff]) => ({ word: other, diff }));
      if (!others.length) continue;
      const existing = map.get(word) ?? [];
      const merged = [...existing];
      for (const item of others) {
        if (!merged.some((x) => x.word.toLowerCase() === item.word.toLowerCase())) {
          merged.push(item);
        }
      }
      map.set(word, merged);
    }
  }
  return Object.fromEntries(map);
})();
