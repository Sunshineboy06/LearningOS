export type TourPlacement = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface TourStep {
  title: string;
  body: string;
  selector?: string;
  selectors?: string[];
  placement?: TourPlacement;
  tip?: string;
}

export interface TourDef {
  label: string;
  kicker?: string;
  steps: TourStep[];
}

export const TOURS = {
  home: {
    label: '主页特色与全局功能',
    kicker: '更新后的第一站',
    steps: [
      {
        title: '欢迎回来，先看这一版怎么用',
        body: 'Learning OS 把「读、学、练、复、问」收在同一处。接下来会依次点亮首页特色入口和全局工具，卡片会自动翻页；你随时可以暂停、回看或跳过。',
        placement: 'center',
        tip: '箭头键切换步骤，Esc 退出导览。'
      },
      {
        title: '今天：带天空氛围的首页',
        body: '顶部会根据时间给出问候，背景是可切换的时辰天空；右下角还能切换清晨、白天、黄昏、夜晚，或重播开场动画。首页只放今天最该做的事，不堆功能。',
        selector: '[data-tour="today-hero"]',
        selectors: ['.today-head'],
        placement: 'bottom'
      },
      {
        title: '接着来：下一步已经替你排好',
        body: '这里汇总未完成的阅读、到期的复习和最近的考试安排。不知道先做什么时，直接点主按钮继续；没有任务时会引导你添加第一份资料。',
        selector: '[data-tour="today-next"]',
        selectors: ['.today-page .next'],
        placement: 'top'
      },
      {
        title: '今日推送与添加资料',
        body: '今日推送会提前保存到本机，断网也能读；可以用学习浏览器打开，也可以直接精读。下方「添加资料 / 导入」支持粘贴正文、上传文件和导入网页。',
        selector: '[data-tour="today-reading"]',
        placement: 'top'
      },
      {
        title: '六个空间：一条完整学习路径',
        body: '课程放课堂、资料与学习规划；阅读是独立的书架与学习浏览器；英语是 Coach 与词本；备考把范围串成冲刺路线；足迹回看问题、知识库和成长；今天始终是入口。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav'],
        placement: 'right'
      },
      {
        title: '快速跳转：Ctrl + K 到任何地方',
        body: '桌面端可随时按 Ctrl + K 呼出命令面板，搜索文章、课程、工具或直接执行操作；不用记住菜单位置。',
        selector: '[data-tour="global-jump"]',
        selectors: ['.jump', 'button[aria-label="快速跳转与命令"]'],
        placement: 'bottom'
      },
      {
        title: 'Ice：住在桌面上的个人学习管家',
        body: '主页的 Ice 悬浮球可以呼出伴学；桌面桌宠会记住待办、在合适的时候提醒你，也支持语音输入（Ctrl + Alt + M）。课堂、阅读和备考里按 Ctrl + J 也能叫出伴学。',
        selector: '[data-tour="global-ice"]',
        selectors: ['.utilities'],
        placement: 'bottom'
      },
      {
        title: '检索：跨资料、错题和问答一起找',
        body: '全局检索支持关键词、语义和混合模式，还能按课程与数据类型过滤。它检索的是本机里的资料、摘录、知识卡点、错题、生词和伴学记录。',
        selector: '[data-tour="global-search"]',
        selectors: ['.side-nav a[href="#/search"]', '[data-tour="bottom-more"]'],
        placement: 'right'
      },
      {
        title: '消息与设置：提醒、主题、AI、备份都在这里',
        body: '消息提醒会汇总复习到期、任务截止、考试倒计时和预算预警；设置里可以切换主题、调整缩放、配置 AI 服务商与预算、安装本地功能包、备份和恢复数据。',
        selector: '[data-tour="global-utilities"]',
        selectors: ['.utilities', '.tool-pill'],
        placement: 'bottom'
      },
      {
        title: '阅读工作台：文章、浏览器、问答同屏',
        body: '打开任意文章后，工具栏可切换单栏 / 双栏 / 三栏，自由拖拽调宽、左右交换；学习浏览器支持地址栏与常用站点，并能把 B 站或 YouTube 的视频字幕提取成文字、让 AI 总结后保存到阅读空间。各页面首次打开时还会有专属导览。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav a[href="#/reading"]'],
        placement: 'right',
        tip: '下一步：随便打开一篇文章，页内会演示完整工作台。'
      }
    ]
  },

  reading: {
    label: '阅读空间',
    kicker: '今天 / 阅读',
    steps: [
      {
        title: '独立阅读空间',
        body: '这里集中管理书籍、PDF、文章、课程资料和 Ice 生成的资料。英语资料单独归档，其余按最近打开排序，不会和课程资料混在一起。',
        selector: '[data-tour="reading-head"]',
        selectors: ['.rh-head'],
        placement: 'bottom'
      },
      {
        title: '学习浏览器与添加资料',
        body: '点「学习浏览器」可输入网址或从 B 站、MOOC、找书快捷进入；「添加资料」可粘贴正文、上传文件或导入网页。入口都在右上角，随手可用。',
        selector: '[data-tour="reading-browser"]',
        selectors: ['.rh-browser-btn'],
        placement: 'bottom'
      },
      {
        title: '四个分区：书架、今日推送、发现、导入',
        body: '书架管理你已有的内容；今日推送保存每天推荐的独立阅读；发现按主题找英文材料；导入支持网页、文件和粘贴。导入入口会直接切到导入面板。',
        selector: '[data-tour="reading-tabs"]',
        selectors: ['.rh-tabs'],
        placement: 'bottom'
      },
      {
        title: '书架：文件夹与打开进度',
        body: '书架支持按文件夹或课程筛选，也会记住每篇文章的阅读位置。点封面或标题即可进入阅读器，阅读器会恢复上次的页码与段落。',
        selector: '[data-tour="reading-shelf"]',
        selectors: ['.rh-panel[data-panel="shelf"]'],
        placement: 'top'
      },
      {
        title: '今日推送：离线也能读',
        body: '开启后，每日文章会提前存在本机。可以直接精读，也可以交给学习浏览器看原网页；读过的过期推送会提示确认清理，最多保留 7 天。',
        selector: '[data-tour="reading-tabs"]',
        selectors: ['.rh-tab[data-tab="daily"]'],
        placement: 'bottom'
      },
      {
        title: '发现与导入：让材料自然进来',
        body: '发现页只放适合精读的英文来源；导入面板支持粘贴、PDF / 文档转换与网页小书签。所有内容先进入本机，之后可随时在阅读器里做译文、双语和问答。',
        selector: '[data-tour="reading-import"]',
        selectors: ['.rh-import-btn', '.rh-tab[data-tab="import"]'],
        placement: 'bottom'
      }
    ]
  },

  browser: {
    label: '学习浏览器',
    kicker: '阅读工作台',
    steps: [
      {
        title: '从书架或阅读器进入',
        body: '在阅读空间右上角点「学习浏览器」，或在阅读器顶栏点「浏览器」。两者共用同一套浏览器内核和登录数据，所以你在里面登录过的 B 站、MOOC 会一直保留。',
        selector: '[data-tour="reading-browser"]',
        selectors: ['.rh-browser-btn', '[data-tour="reader-browser"]'],
        placement: 'bottom'
      },
      {
        title: '地址栏：前进、后退、刷新、换网址',
        body: '独立窗口已改成应用内壳页面，顶部始终有地址栏；支持自动补全 https://、错误提示，以及用系统浏览器打开当前页。快捷站点可以一键进入 B 站、中国大学 MOOC 和找书窗口。',
        selector: '[data-tour="reader-browser"]',
        selectors: ['.rh-browser-btn'],
        placement: 'bottom'
      },
      {
        title: '三栏联动：浏览器 + 阅读 + 问答',
        body: '在阅读器里打开浏览器后，可与正文、边读边问组成三栏。顶栏「单栏 / 双栏 / 三栏」快速切换；拖动侧栏边缘调整宽度，点 ⇄ 左右交换；每栏宽度会记住。',
        selector: '[data-tour="reader-layout"]',
        selectors: ['[data-tour="reader-browser"]'],
        placement: 'bottom'
      },
      {
        title: '视频页：提取字幕并总结成资料',
        body: '打开 B 站或 YouTube 视频页时，浏览器工具栏会出现「总结视频」。它会在页面内读取字幕，交给你的 AI 生成要点、术语和时间线，确认后直接保存到阅读空间，可继续精读。只在点击时运行，不会后台上传视频。',
        selector: '[data-tour="reader-browser"]',
        placement: 'bottom'
      },
      {
        title: '独立窗口与登录保留',
        body: '点「独立窗口」会在新的壳窗口打开同一页面，带着地址栏和前进/后退；再次打开会复用同一窗口。关闭工具、弹层或切到设置时，原生网页会自动隐藏，不遮挡应用界面。',
        selector: '[data-tour="reader-browser"]',
        placement: 'bottom'
      }
    ]
  },

  reader: {
    label: '阅读器工作台',
    kicker: '阅读器',
    steps: [
      {
        title: '阅读顶栏：所有阅读工具在这里',
        body: '顶栏左侧是返回与文章标题，右侧是学习工具。图标按钮可切换目录、译文、问答、浏览器和单/双/三栏；移动鼠标停靠或点击右下角小圆球可展开收起。',
        selector: '[data-tour="reader-toolbar"]',
        selectors: ['.reader-topbar', '.reader-dock'],
        placement: 'bottom'
      },
      {
        title: '目录与页码导航',
        body: '「目录」打开文章大纲和页码 / 段落跳转，支持拖动调宽。阅读进度会自动保存，下次回到这篇文章能接着读。',
        selector: '[data-tour="reader-toc"]',
        selectors: ['.reader-topbar .topbar-btn[aria-label="目录与页码导航"]'],
        placement: 'bottom'
      },
      {
        title: '单栏 / 双栏 / 三栏切换',
        body: '「单栏」只保留正文；「双栏」把阅读和「学习浏览器」或「边读边问」并排；「三栏」让浏览器、正文、问答同屏。切换后仍可自由拖动分隔线调宽，阅读区至少保留 320px。',
        selector: '[data-tour="reader-layout"]',
        selectors: ['.layout-switch'],
        placement: 'bottom'
      },
      {
        title: '学习浏览器侧栏',
        body: '点「浏览器」打开侧栏，可输入网址或点常用站点。侧栏顶部的 ⇄ 可以把浏览器换到左侧或右侧；拖拽边缘调整宽度，拖到过宽会自动折回。',
        selector: '[data-tour="reader-browser"]',
        selectors: ['[data-tour="reader-browser-pane"]'],
        placement: 'bottom'
      },
      {
        title: '边读边问',
        body: '点「问答」或按 Ctrl + J 打开伴学栏。它会记住当前文章与段落上下文，适合问概念、要例子或让 Ice 帮你梳理；回答会进入足迹，之后还能回看。',
        selector: '[data-tour="reader-chat"]',
        selectors: ['.reader-topbar .topbar-btn[aria-label="边读边问 AI"]'],
        placement: 'bottom'
      },
      {
        title: '译文与实时双语栏',
        body: '「译文」按 B 一键生成并显示对齐翻译，保留原排版；学习工具里还能打开实时双语栏，随滚动对照当前段落或页面，并拖动分隔线调整双语栏宽度。',
        selector: '[data-tour="reader-translation"]',
        selectors: ['.reader-topbar .topbar-btn[aria-label*="译文"]'],
        placement: 'bottom'
      },
      {
        title: '学习工具：视图、字号、双语、学习状态',
        body: '「学习工具」集中切换对齐视图 / PDF / 文本 / 原排版，调整字号、行距与字体，打开实时双语栏和对齐译文，还能标记「已学习」、重新学习或导出译文文件。',
        selector: '[data-tour="reader-tools"]',
        selectors: ['.floating-tools-trigger'],
        placement: 'bottom'
      },
      {
        title: '专注阅读：只留正文和当前段落',
        body: '点右下角「专注」进入沉浸模式，其他段落会调淡，当前段落保持清晰；可切换调淡强度，按 J / K 换段，按 Esc 或移动鼠标到左上角退出。',
        selector: '[data-tour="reader-focus"]',
        selectors: ['.reader-dock .dock-btn[aria-label^="专注模式"]'],
        placement: 'top'
      },
      {
        title: '点词查词与划句翻译',
        body: '点击英文单词会弹出词卡，显示音标、释义和示例，可一键收入词本；划选一句或一段会出现工具条，可翻译、摘录或复制。键盘也可用方向键逐词、Enter 查词。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center', '.reader-topbar'],
        placement: 'center'
      },
      {
        title: '多标签、返回与保存',
        body: '同时打开多篇文章时，顶部会出现阅读标签，可随时切换或关闭；左上角返回来源书架或课程。文章的原位阅读进度、笔记和摘录都会自动保存到本机。',
        selector: '[data-tour="reader-tabs"]',
        selectors: ['[data-tour="reader-back"]', '.reader-topbar'],
        placement: 'bottom'
      }
    ]
  },

  focus: {
    label: '专注阅读',
    steps: [
      {
        title: '进入专注',
        body: '点阅读工具里的「专注」，或按 Esc 退出。专注会暂时收起目录、双语栏和工具，只留正文和问答。',
        selector: '[data-tour="reader-focus"]',
        selectors: ['.reader-dock .dock-btn[aria-label^="专注模式"]'],
        placement: 'top'
      },
      {
        title: '当前段落与调淡',
        body: '当前阅读段落保持清晰，其余段落会调淡；可在专注栏切换调淡强度。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center'],
        placement: 'center'
      },
      {
        title: '找回问答与退出',
        body: '专注时问答栏会收进右侧半圆，靠近右边缘可展开；按 Esc 或移动鼠标到左上角退出。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center'],
        placement: 'center'
      }
    ]
  },

  translation: {
    label: '译文',
    steps: [
      {
        title: '一键开启译文',
        body: '从顶栏点「译文」，或按 B。保留原文排版，把译文对齐显示在对应段落或页面下方。',
        selector: '[data-tour="reader-translation"]',
        selectors: ['.reader-topbar .topbar-btn[aria-label*="译文"]'],
        placement: 'bottom'
      },
      {
        title: '逐段对照与分页对齐',
        body: '普通文章可逐段对照原译文，分页材料按页显示对齐结果；生成并使用已配置的翻译服务，结果会缓存，下次打开更快。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center'],
        placement: 'center'
      },
      {
        title: '返回原文或导出',
        body: '再点「译文」或按 B 回到原文。在「学习工具」里还可以复制生成独立译本副本，或导出双语 / 纯译文 Markdown。',
        selector: '[data-tour="reader-tools"]',
        selectors: ['.floating-tools-trigger'],
        placement: 'bottom'
      }
    ]
  },

  bilingual: {
    label: '双语栏',
    steps: [
      {
        title: '打开实时双语栏',
        body: '在阅读器「学习工具」里打开实时双语栏，译文会作为独立侧栏显示。',
        selector: '[data-tour="reader-tools"]',
        selectors: ['.floating-tools-trigger'],
        placement: 'bottom'
      },
      {
        title: '随正文滚动对照',
        body: '滚动正文时，双语栏会跟随当前段落或页面更新，方便逐句核对。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center'],
        placement: 'center'
      },
      {
        title: '拖动分隔线调宽',
        body: '拖动正文与双语栏之间的分隔线可以调整宽度；拖得过宽会自动收起，再次打开即可恢复。',
        selector: '[data-tour="reader-content"]',
        selectors: ['.pane-center'],
        placement: 'center'
      }
    ]
  },

  chat: {
    label: '边读边问',
    steps: [
      {
        title: '打开问答',
        body: '点顶栏「问答」，或按 Ctrl + J。窄屏时从抽屉打开，宽屏时成为右侧边栏。',
        selector: '[data-tour="reader-chat"]',
        selectors: ['.reader-topbar .topbar-btn[aria-label="边读边问 AI"]'],
        placement: 'bottom'
      },
      {
        title: '带着上下文发送',
        body: '在输入框里问读到这里的疑问，Ice 会使用当前文章、段落和你的学习记录来回答；配置 AI 后点击发送。',
        selector: '[data-tour="reader-chat"]',
        selectors: ['.reader-chat-panel', '.chat-panel', '[data-tour="reader-chat"]'],
        placement: 'left'
      },
      {
        title: '在足迹里回看',
        body: '问答会保存在足迹「我的问题」中，可继续标记仍未解决的知识卡点。',
        selector: '[data-tour="reader-chat"]',
        selectors: ['.reader-topbar'],
        placement: 'bottom'
      }
    ]
  },

  writing: {
    label: '写作批改',
    steps: [
      {
        title: '在英语 Coach 开始',
        body: '进入「英语」，选「写作」工具，或直接对 Coach 说想练哪类写作。选四六级难度可用内置题，也可以贴入自己的题目。',
        selectors: ['.mode-grid', '.coach-home', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '写作文并保存草稿',
        body: '在工作区按题目要求写英文作文，留意建议词数；草稿自动保存，可以稍后回来继续。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '提交批改与表达库',
        body: '配置 AI 后提交，查看逐句修改建议；把好表达一键收进表达库，之后在口语和写作里反复使用。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      }
    ]
  },

  translate: {
    label: '汉译英',
    steps: [
      {
        title: '选难度或换题',
        body: '在英语 Coach 选「翻译」，可选四级 / 六级难度；换题时会自动带入中文原文。',
        selectors: ['.mode-grid', '.coach-home', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '先独立翻译',
        body: '在工作区写下自己的译文，留意时态、搭配和句间衔接。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '对照反馈并收藏表达',
        body: '提交后对照反馈找出遗漏与不自然的表达；高频搭配可直接收藏进表达库。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      }
    ]
  },

  listening: {
    label: '精听',
    steps: [
      {
        title: '选择听力素材',
        body: '在英语 Coach 选「精听」，可以从英语读文章里选素材，或把一段原创短文交给 Coach 生成。',
        selectors: ['.mode-grid', '.material-bar', '.coach-home'],
        placement: 'bottom'
      },
      {
        title: '先听大意再逐句',
        body: '在工作区播放录音，先听整体意思，再逐句回放；不急着看原文。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '核对原文与复听',
        body: '对照原文标出没听清的句子，回到工作区再听一次，并让 Coach 把薄弱句加入下一轮练习。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      }
    ]
  },

  speaking: {
    label: '口语跟读',
    steps: [
      {
        title: '选择素材与话题',
        body: '在英语 Coach 选「口语」，使用读过的文章、内置短文或自定义话题，设置难度与时长。',
        selectors: ['.mode-grid', '.coach-home', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '跟读并录音回放',
        body: '进入工作区点击「开始录音」跟读，再回放自己的声音；安装「发音评分」本地功能包后可离线评分。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '保存复盘',
        body: '把练习记入成长记录，回看反复卡住的词和句，再让 Coach 针对弱点安排下一次跟读。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      }
    ]
  },

  expressions: {
    label: '表达库',
    steps: [
      {
        title: '收集表达',
        body: '在英语 Coach 的「表达」模式里添加词组、释义和例句，也可以从写作或翻译批改里一键收藏。',
        selectors: ['.mode-grid', '.coach-home', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '回看例句与语境',
        body: '工作区会展示来源和例句，回忆它在上下文里表达的意思，而不是只背中文。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '在练习里用出来',
        body: '在下一次写作、翻译或口语里主动使用收藏的表达，Coach 会把使用情况记入你的练习记录。',
        selectors: ['.work-panel', '.coach-home'],
        placement: 'left'
      }
    ]
  },

  english: {
    label: '英语 Coach',
    kicker: '英语空间',
    steps: [
      {
        title: '英语练 · Coach 首页',
        body: '英语空间把四六级和长期听说读写放在一起。你可以直接对 Coach 说想练什么，或从下面选一种工具；Coach 会结合真实练习记录推荐下一步。',
        selectors: ['.coach-home', '.home-head', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '一句话开始，或粘贴素材',
        body: '输入框支持直接描述目标，输入 @ 可选一篇英语读文章；下方还能粘贴文本、上传图片识字或从英语读选文。',
        selectors: ['.home-composer', '.coach-composer-wrap'],
        placement: 'bottom'
      },
      {
        title: '示例起手式',
        body: '不知道怎么说时点一个示例，例如「把这篇文章最后两段做成听力」「批改我的作文」；Coach 会自动切换到对应模式。',
        selectors: ['.home-examples', '.coach-home'],
        placement: 'bottom'
      },
      {
        title: '工具模式与真实记录推荐',
        body: '写作、翻译、精听、精读、口语跟读、表达库和背单词都在一个工作区里；有练习记录后，首页会基于真实作答给出建议，也可展开「查看依据」。',
        selectors: ['.mode-grid', '.profile-card', '.coach-home'],
        placement: 'top'
      },
      {
        title: '工作区：材质、模式与练习',
        body: '进入练习后，左侧是 Coach 对话与当前素材，右侧是练习工作区；顶部模式胶囊随时切换，也可以直接说「换听力」或「回到刚才的翻译」。',
        selectors: ['.work-panel', '.coach-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '换素材、待确认与偏好',
        body: '「换素材」切换文章或粘贴文本；涉及保存表达、替换草稿等操作会先请你确认；「偏好」控制是否参考历史、是否写入成长记录和口语引导。',
        selectors: ['.material-bar', '.coach-nav-buttons', '.home-composer'],
        placement: 'bottom'
      },
      {
        title: '历史、词本与听读工具',
        body: '顶部的「历史」保留每次练习；进入词本和背单词可以在英语空间的二级入口切换。练习工作区里的跟读录音、草稿、精听和表达库都会自动保存。',
        selectors: ['.coach-nav-buttons', '.home-top-actions', '.reading-tabs'],
        placement: 'bottom'
      }
    ]
  },

  spaces: {
    label: '课程空间',
    kicker: '课程',
    steps: [
      {
        title: '课程总览',
        body: '这里管理每门课的资料、课堂、学习规划、考试与掌握度。右上角「新建课程」填写课程名、门类、学期、考试日期和目标分。',
        selector: '[data-tour="spaces-create"]',
        selectors: ['[data-tour="spaces-head"]', '.page-head'],
        placement: 'bottom'
      },
      {
        title: '筛选与搜索',
        body: '按进行中、已星标、已归档切换，再按课程门类筛选或搜索课程名。课程卡片可以切换星标、归档与编辑。',
        selector: '[data-tour="spaces-controls"]',
        selectors: ['.controls-bar'],
        placement: 'bottom'
      },
      {
        title: '课程卡片',
        body: '每张卡片显示课堂、资料、任务与到期复习数量；点进课程按「课堂 / 资料 / 知识与练习」推进，卡片上也能直接进入对应课程。',
        selector: '[data-tour="spaces-grid"]',
        selectors: ['.spaces-grid', '.empty-state'],
        placement: 'top'
      },
      {
        title: '闪卡复习入口',
        body: '课程里的知识卡点会生成闪卡进入复习队列；总览页可快速进入全量复习，到期数量会显示在导航角标上。',
        selector: '[data-tour="spaces-grid"]',
        selectors: ['.page-head'],
        placement: 'top'
      }
    ]
  },

  spaceDetail: {
    label: '课程详情',
    kicker: '课程 / 单门课',
    steps: [
      {
        title: '课程头部与数据',
        body: '这里显示课程门类、目标分和描述；展开「课程数据与工具」能看到资料、薄弱点、待办、闪卡和错题统计，也可校准掌握度。',
        selector: '[data-tour="space-detail-head"]',
        selectors: ['.space-header'],
        placement: 'bottom'
      },
      {
        title: '学习规划',
        body: '课程的时间线、目标与本周任务在这里安排；首页「接着来」会同步显示本周任务。',
        selector: '[data-tour="space-detail-stats"]',
        selectors: ['.space-header .summary'],
        placement: 'bottom'
      },
      {
        title: '三个模块',
        body: '「课堂」管理每一讲与课后整理；「资料」存放课件、PDF 和阅读材料；「知识与练习」集中知识点、错题和闪卡。',
        selector: '[data-tour="space-detail-tabs"]',
        selectors: ['.tab-nav'],
        placement: 'bottom'
      },
      {
        title: '课程内容区',
        body: '当前模块的内容在这里展开；课堂可以打开课件与伴学，资料可以打开学习浏览器，知识与练习可以创建错题整理与闪卡。',
        selector: '[data-tour="space-detail-body"]',
        selectors: ['.tab-body'],
        placement: 'top'
      }
    ]
  },

  lesson: {
    label: '课堂',
    kicker: '课程 / 课堂',
    steps: [
      {
        title: '课堂抬头与状态',
        body: '这里显示课程名、课堂标题、日期和状态（上课中 / 待整理 / 已整理）；点标题可改名，右侧可切换资料栏和 AI 伴学。',
        selector: '[data-tour="lesson-head"]',
        selectors: ['.ws-head'],
        placement: 'bottom'
      },
      {
        title: '课件与同门课堂',
        body: '左侧资料栏可以关联本讲课件、打开网页资料，也能跳到这门课的其他课堂。把 PDF / PPT 拖进「课后素材」也可以直接关联。',
        selector: '[data-tour="lesson-rail"]',
        selectors: ['.rail'],
        placement: 'right'
      },
      {
        title: '四个内容分区',
        body: '「课中」记录课上的追问与标记；「课后素材」收集板书照片、录音、转写文本和课件；「板书对照」校对公式；「课堂笔记」汇总本讲内容。',
        selector: '[data-tour="lesson-tabs"]',
        selectors: ['.tabbar .v-tabs'],
        placement: 'bottom'
      },
      {
        title: '并排对照',
        body: '点「并排」可以把课件和板书、课件和笔记或两份课件左右对照；两栏可互换位置，方便一边看原图一边记。',
        selector: '[data-tour="lesson-split"]',
        selectors: ['.split-btn'],
        placement: 'bottom'
      },
      {
        title: '课中标记与追问',
        body: '跟不上时直接打一句或贴一张板书追问，也可以标「回头再看」「没听懂」「老师强调」；标记会保留在课中列表，后续可回头处理。',
        selector: '[data-tour="lesson-tabs"]',
        selectors: ['.tabbar'],
        placement: 'bottom'
      },
      {
        title: '课后素材与板书对照',
        body: '「课后素材」支持拖入照片、录音和转写文本；「板书对照」识别公式后可对着原图校对，黄色标出没看清的地方，也可以手动录入。',
        selector: '[data-tour="lesson-tabs"]',
        selectors: ['.tabbar'],
        placement: 'bottom'
      },
      {
        title: '合流整理成笔记',
        body: '在「课堂笔记」点「合流整理成笔记」，会把板书识别、转写、课件、课上提问和标记合成草稿；核对修改后再确认保存为课堂笔记。',
        selector: '[data-tour="lesson-tabs"]',
        selectors: ['.tabbar'],
        placement: 'bottom'
      }
    ]
  },

  vocab: {
    label: '背单词',
    kicker: '英语 / 背单词',
    steps: [
      {
        title: '今日复习、学新词、我的词书',
        body: '三个分页分别处理到期复习、每天的新词计划和词书管理。顶部标题旁的「怎么用」可以随时重看这份导览。',
        selector: '[data-tour="vocab-tabs"]',
        selectors: ['.v-tabs'],
        placement: 'bottom'
      },
      {
        title: '选用途，自动配词书',
        body: '第一次学新词时，先选「你主要用英语做什么」，系统会按用途添加对应词书；每本词书可以单独背诵，进度在所有词书间同步。',
        selector: '[data-tour="vocab-goal"]',
        selectors: ['.goal-onboarding', '.book-bar', '[data-tour="vocab-tabs"]'],
        placement: 'bottom'
      },
      {
        title: '新词卡片与听发音',
        body: '学习卡片显示单词、音标、释义和例句；点喇叭听发音，先回忆再看释义，专业释义和例句帮助你放到语境里理解。',
        selector: '[data-tour="vocab-card"]',
        selectors: ['.study-card', '.book-bar', '[data-tour="vocab-tabs"]'],
        placement: 'top'
      },
      {
        title: '按记忆难度评分',
        body: '看到释义后按实际回忆程度评分（忘记 / 模糊 / 记得 / 熟悉），系统会把单词安排到之后的复习队列里。',
        selector: '[data-tour="vocab-ratings"]',
        selectors: ['.ratings', '.study-card', '[data-tour="vocab-tabs"]'],
        placement: 'top'
      },
      {
        title: '我的词书与进度',
        body: '「我的词书」显示每本的已背进度，可切换当前词书或添加新词书；「今日复习」集中处理到期单词，保持节奏。',
        selector: '[data-tour="vocab-books"]',
        selectors: ['.my-books', '[data-tour="vocab-tabs"]', '.v-tabs'],
        placement: 'top'
      }
    ]
  },

  flashcards: {
    label: '闪卡复习',
    kicker: '课程 / 知识闪卡',
    steps: [
      {
        title: '知识闪卡队列',
        body: '课程里的知识卡点会排进闪卡复习；左上角可返回上一页，队列按到期时间与掌握度安排。',
        selector: '[data-tour="flashcards-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '先回忆再翻面',
        body: '卡片正面是问题或概念，先在脑中回忆，再点显示答案或按空格翻面，核对要点与解释。',
        selector: '[data-tour="flashcards-card"]',
        selectors: ['.review-card.is-flashcard'],
        placement: 'top'
      },
      {
        title: '评分进入下一轮',
        body: '按回忆程度评分后，卡片会按间隔重新安排；完成的卡片会统计到今日数据并同步更新课程掌握度。',
        selector: '[data-tour="flashcards-ratings"]',
        selectors: ['.rating-grid', '.review-card.is-flashcard'],
        placement: 'top'
      }
    ]
  },

  words: {
    label: '词本',
    kicker: '英语 / 词本',
    steps: [
      {
        title: '我标记的生词',
        body: '阅读时点词卡上的「收入词本」（或按 S），单词会带着出处原句排在这里；最近标记的排在前面。',
        selector: '[data-tour="words-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '搜索与筛选',
        body: '按词头、中文释义或原句搜索，再按背诵状态和考试标签筛选；已背诵的词会同步到所有词书。',
        selector: '[data-tour="words-filters"]',
        selectors: ['.toolbar'],
        placement: 'bottom'
      },
      {
        title: '自动标出与复习联动',
        body: '收藏的词会在之后的文章里自动标出点缀色下划线；标记「已背诵」后会进入词书同步，也会出现在背单词的复习队列中。',
        selector: '[data-tour="words-list"]',
        selectors: ['.words-card-list', '.empty-state'],
        placement: 'top'
      },
      {
        title: '离线词典',
        body: '下方词库可浏览内置词典并按考试标签收藏；查词和发音使用本地词库，断网也能用。',
        selector: '[data-tour="words-dict"]',
        selectors: ['.page'],
        placement: 'top'
      }
    ]
  },

  exam: {
    label: '备考',
    kicker: '备考空间',
    steps: [
      {
        title: '备考首页',
        body: '小测、期中、期末和四六级都放在这里。填好名称、日期与课程，把范围里的课堂、提问和错题串成一条备考路线。',
        selector: '[data-tour="exam-head"]',
        selectors: ['.v-head'],
        placement: 'bottom'
      },
      {
        title: '添加考试与范围',
        body: '点「添加考试」，最少填名称、日期和课程即可创建；再补考试类型、目标分和要考的课堂范围。',
        selector: '[data-tour="exam-add"]',
        selectors: ['.exam-add-btn', '.exam-empty-card', '.exam-form-panel'],
        placement: 'bottom'
      },
      {
        title: '待准备的考试卡片',
        body: '卡片显示倒计时、关联课程、阶段和进度；可以编辑、删除，或直接进入某一阶段的快捷入口。',
        selector: '[data-tour="exam-plans"]',
        selectors: ['.plan-list', '.exam-empty-card'],
        placement: 'top'
      },
      {
        title: '五个备考阶段',
        body: '考点梳理、诊断测试、专项训练、限时模考、考前冲刺依次推进；点阶段可以直接切换，页面会给出当前阶段的重点任务。',
        selector: '[data-tour="exam-stages"]',
        selectors: ['.stages', '.exam-home-section'],
        placement: 'top'
      },
      {
        title: '考点梳理与本次题组',
        body: '考点梳理会汇总课堂、提问、错题和笔记；诊断和专项阶段会生成「本次题组」，做完后自动记录错题与薄弱点。',
        selector: '[data-tour="exam-practice"]',
        selectors: ['.practice-set', '.v-section', '[data-tour="exam-plans"]', '.exam-home-section'],
        placement: 'bottom'
      },
      {
        title: '考前资料与打印',
        body: '考前冲刺阶段可生成考前一晚清单、当天早晨速记和完整复习讲义，既可以打印，也可以保存为笔记回看。',
        selector: '[data-tour="exam-precap"]',
        selectors: ['.v-section', '.stages', '[data-tour="exam-plans"]', '.exam-home-section'],
        placement: 'bottom'
      }
    ]
  },

  footprints: {
    label: '足迹',
    kicker: '足迹空间',
    steps: [
      {
        title: '问题、知识库与成长',
        body: '足迹保存你问过的每一个问题、沉淀下来的知识库，以及根据真实记录生成的成长洞察。',
        selector: '[data-tour="footprints-head"]',
        selectors: ['.v-head', '.reading-tabs'],
        placement: 'bottom'
      },
      {
        title: '我的问题',
        body: '这里按课程或一般提问列出历史问题；展开可回看回答，也可以手动调整问题分类、标记知识卡点。',
        selector: '[data-tour="inquiry-filters"]',
        selectors: ['.filters', '.v-page', '.reading-tabs'],
        placement: 'bottom'
      },
      {
        title: '知识库',
        body: '知识库保存你确认过的笔记、摘录和长期记忆；可搜索、按课程过滤，并回到原文或来源继续学习。',
        selector: '.reading-tabs',
        selectors: ['[data-tour="footprints-page"]', '.v-page'],
        placement: 'bottom'
      },
      {
        title: '成长：盲区、记忆与时间线',
        body: '成长页用真实记录展示盲区洞察、学习记忆、时间线和学习数据；数据不足时会保持安静，不凭空下结论。',
        selector: '[data-tour="footprints-growth"]',
        selectors: ['.growth', '.reading-tabs', '.v-page'],
        placement: 'bottom'
      }
    ]
  },

  inquiry: {
    label: '我的问题',
    steps: [
      {
        title: '筛选问题',
        body: '按课程或一般提问筛选，快速找到以前的问题；之后随时可以展开问题、回看回答，确认当时是怎么理解的。分类不合适时，可手动更改问题类型。',
        selector: '[data-tour="inquiry-filters"]',
        selectors: ['.filters', '[data-tour="footprints-page"]', '.v-page'],
        placement: 'bottom'
      },
      {
        title: '回看回答与分类',
        body: '展开问题就能回看回答和引用的资料；可以把问题归到对应课程，或标记为一般提问。',
        selector: '[data-tour="inquiry-filters"]',
        selectors: ['.filters', '[data-tour="footprints-page"]', '.v-page'],
        placement: 'bottom'
      },
      {
        title: '验证知识卡点',
        body: '只有知识卡点需要标记理解情况；能独立做对、讲清楚后再确认已理解，模糊的问题可以保留在待复习里。',
        selector: '[data-tour="inquiry-filters"]',
        selectors: ['.filters', '[data-tour="footprints-page"]', '.v-page'],
        placement: 'bottom'
      }
    ]
  },

  search: {
    label: '全局检索',
    kicker: '全局检索',
    steps: [
      {
        title: '输入关键词或描述',
        body: '输入关键词，或用一句话描述想找的知识点、错题或资料；全局检索覆盖本机资料、摘录、知识点、闪卡、生词、错题和长期记忆。',
        selector: '[data-tour="search-panel"]',
        selectors: ['.search-panel'],
        placement: 'bottom'
      },
      {
        title: '选择检索模式',
        body: '混合检索最常用；只想找原词时用关键词模式，按意思找相关内容时用语义检索。语义检索依赖本地功能包，安装后会在空闲时建立索引。',
        selector: '[data-tour="search-modes"]',
        selectors: ['.mode-group'],
        placement: 'bottom'
      },
      {
        title: '按课程与数据类型过滤',
        body: '选择课程和数据类型多选过滤，结果会显示各类型命中的数量；点结果可以直接回到文章、课程或原问题。',
        selector: '[data-tour="search-types"]',
        selectors: ['.type-chips', '.type-filter-bar'],
        placement: 'bottom'
      },
      {
        title: '最近搜索与历史',
        body: '最近搜索保留常用查询，可一键重搜或删除单条记录；搜索历史和结果都在本机，不会上传。',
        selector: '[data-tour="search-results"]',
        selectors: ['.results-section', '.search-panel'],
        placement: 'top'
      }
    ]
  },

  settings: {
    label: '设置',
    kicker: '设置',
    steps: [
      {
        title: '设置分区与称呼',
        body: '顶部可设置称呼，决定首页问候是否带名字，并可选择是否让 AI 生成每日问候；下方标签快速跳到 AI、阅读与语音、数据、回收站、外观和关于。',
        selector: '[data-tour="settings-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '外观配色与界面缩放',
        body: '外观可选择跟随系统、明亮或深色主题；桌面端还能调整界面缩放，适配 Windows 125% / 150% 等显示比例。',
        selector: '[data-tour="settings-appearance"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'bottom'
      },
      {
        title: '阅读与语音',
        body: '阅读与语音里控制伴学默认开关、桌面 Ice 桌宠大小，以及语音朗读与语音输入相关设置。',
        selector: '[data-tour="settings-reading"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'bottom'
      },
      {
        title: 'AI 服务商与预算',
        body: '这里配置自己的 AI 服务商、多服务商优先级和模型偏好，并设置 Token / 费用预算与预警阈值；不配置也能使用本地朗读、查词和离线词典。',
        selector: '[data-tour="settings-ai"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'bottom'
      },
      {
        title: '本地功能包',
        body: '语义检索、语音转写和发音评分等小模型只在你点「安装」时按需下载，可以随时取消；装好后断网可用，笔记和录音不会上传。',
        selector: '[data-tour="settings-local"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'bottom'
      },
      {
        title: '备份、更新与回收站',
        body: '数据分区支持本地备份与恢复、导入恢复模式和 30 天回收站；应用更新也在这一区。回收站里的资料、课程、闪卡、任务和错题可以还原或彻底清理。',
        selector: '[data-tour="settings-backup"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'bottom'
      },
      {
        title: '关于与重播导览',
        body: '「关于」里可以查看版本与更新日志，重新体验新人引导，也可以重播整套功能动画导览；所有数据仍保留在本机。',
        selector: '[data-tour="settings-replay"]',
        selectors: ['.quick-anchors', '.page-head'],
        placement: 'top'
      }
    ]
  },

  notifications: {
    label: '消息提醒',
    kicker: '消息提醒',
    steps: [
      {
        title: '自动提醒中心',
        body: '消息提醒汇总复习到期、计划任务截止、考试倒计时、AI 预算阈值和模型连续异常；可以点「重新检测」立即扫描最新状态。',
        selector: '[data-tour="notif-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '状态与类型筛选',
        body: '按全部 / 未读切换，再按提醒类型过滤；未读数量会同步显示在导航铃铛上。',
        selector: '[data-tour="notif-filters"]',
        selectors: ['.toolbar'],
        placement: 'bottom'
      },
      {
        title: '提醒卡片与操作',
        body: '点提醒会直接跳到对应资料、课程或设置；也可以把单条标为已读、忽略提醒，或一键「全部标为已读」。',
        selector: '[data-tour="notif-list"]',
        selectors: ['.notif-list', '.empty-card'],
        placement: 'top'
      }
    ]
  },

  convert: {
    label: '文档转换',
    kicker: '工具 / 文档转换',
    steps: [
      {
        title: '本地转换',
        body: '文档转换在本机把 PDF、Word、Markdown 等文件转成可读的文本或排版格式，不上传云端。',
        selector: '[data-tour="convert-drop"]',
        selectors: ['.page-head', '.drop-section'],
        placement: 'bottom'
      },
      {
        title: '选择目标格式并拖入',
        body: '先选目标格式，再点击或把文档拖到区域里开始转换；结果会生成可预览的文件卡片。',
        selector: '[data-tour="convert-drop"]',
        selectors: ['.drop-section'],
        placement: 'top'
      },
      {
        title: '预览与加入阅读',
        body: '转换完成后可以切换预览模式、查看排版效果，并把结果作为资料继续阅读或导入学习空间。',
        selector: '[data-tour="convert-jobs"]',
        selectors: ['.jobs-list', '.empty-guide'],
        placement: 'top'
      }
    ]
  },

  import: {
    label: '网页导入',
    kicker: '阅读 / 导入',
    steps: [
      {
        title: '小书签导入',
        body: '这个页面用来接收浏览器书签栏「导入 Learning OS」小书签发来的网页正文；保持原网页标签页打开，几秒内会自动提取并进入阅读。',
        selector: '[data-tour="import-box"]',
        selectors: ['.import-box'],
        placement: 'bottom'
      },
      {
        title: '安装小书签或改用粘贴',
        body: '如果是直接打开此页，点「去安装小书签」到设置里拖到书签栏；部分网站限制脚本跨窗口发送，也可以直接复制正文到书架粘贴导入。',
        selector: '[data-tour="import-box"]',
        selectors: ['.import-box'],
        placement: 'bottom'
      }
    ]
  },

  localModels: {
    label: '本地功能包',
    steps: [
      {
        title: '按需安装，不上传',
        body: '本地功能包是装在本机的小模型。只有你点「安装」时才会下载模型文件，可以随时取消；装好后断网也能用，笔记和录音不会发给任何服务器。',
        selector: '[data-tour="settings-local"]',
        selectors: ['#local-models-heading', '#local-section'],
        placement: 'bottom'
      },
      {
        title: '语义检索',
        body: '装好后会在空闲时建立本地索引，搜索和边读边问会按意思找相关内容，而不是只匹配原词。',
        selector: '[data-tour="settings-local"]',
        selectors: ['#local-section', '.packs'],
        placement: 'bottom'
      },
      {
        title: '语音转写',
        body: '装好后，在课堂「课后素材」里的录音旁点「本地转写」，在本机把录音转成文字；配了 AI 的话，转写稿旁点「AI 校对」能改掉大部分同音错字。',
        selector: '[data-tour="settings-local"]',
        selectors: ['#local-section', '.packs'],
        placement: 'bottom'
      },
      {
        title: '发音评分',
        body: '安装发音评分包后，英语口语跟读的录音会在本机完成回放与评分，不需要连接外部服务。',
        selector: '[data-tour="settings-local"]',
        selectors: ['#local-section', '.packs'],
        placement: 'bottom'
      }
    ]
  }
} as const satisfies Record<string, TourDef>;

export type Feature = keyof typeof TOURS;

export function getTour(id: Feature): TourDef {
  return TOURS[id] as TourDef;
}
