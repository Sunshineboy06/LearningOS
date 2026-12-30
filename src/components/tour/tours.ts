import type { UiSkinId } from '../skin';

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
    label: '主页与六大空间导览',
    kicker: '数字书房的第一站',
    steps: [
      {
        title: '欢迎来到你的私人数字书房',
        body: 'Learning OS 把「读、学、练、复、问」收在同一处。接下来会依次点亮今天首页、六大空间与全局工具；你可以手动翻页，或点「自动演示」自动播放，随时可暂停或跳过。',
        placement: 'center',
        tip: '← → 键切换步骤，Esc 随时退出导览。'
      },
      {
        title: '今天：樱花穹顶与当下这一步',
        body: '顶部按当前时段给出问候，铺展玻璃穹顶与自然天光；右上角可随时重看功能导览。下面只留今天最值得继续的学习入口，保持安静不打扰。',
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
        body: '今日推送会提前保存到本机，断网也能读；可以用学习浏览器打开，也可以直接精读。导入资料支持粘贴正文、上传文件和导入网页。',
        selector: '[data-tour="today-reading"]',
        placement: 'top'
      },
      {
        title: '六个空间：各安其位的学习路径',
        body: '课程承载课堂、资料、知识与练习；阅读有书架、今日推送、发现与学习浏览器；英语整合 Coach 陪练、听说读写与词汇词书；备考串联范围、考点梳理与冲刺阶段；足迹沉淀提问、知识库、盲区成长与学习记忆。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav'],
        placement: 'right'
      },
      {
        title: '快速跳转：Ctrl + K 到任何地方',
        body: '桌面端可随时按 Ctrl + K 呼出命令面板，搜索文章、课程、工具或直接执行操作；不用记住菜单位置。',
        selector: '[data-tour="global-jump"]',
        selectors: ['.jump', 'button[aria-label="快速跳转与命令"]'],
        placement: 'right'
      },
      {
        title: 'Ice：住在桌面上的个人学习管家',
        body: '点击左下角「Ice 形象」可随时手动开关桌面陪伴形象、调整大小与切换皮肤；隐藏桌宠后可从导航栏呼出 Ice，课堂、阅读和备考里可按 Ctrl + J 打开伴学。',
        selector: '[data-tour="global-ice"]',
        selectors: ['.utilities'],
        placement: 'right'
      },
      {
        title: '检索：跨资料、错题和问答一起找',
        body: '全局检索支持关键词、语义和混合模式，还能按课程与数据类型过滤。它检索的是本机里的资料、摘录、知识卡点、错题、生词和伴学记录。',
        selector: '.side-nav a[href="#/search"]',
        selectors: ['[data-tour="bottom-more"]'],
        placement: 'right'
      },
      {
        title: '消息与设置：提醒、任务、主题、AI、备份都在这里',
        body: '消息提醒会汇总复习到期、任务截止、考试倒计时和预算预警，并可在「任务」分区查看 Ice 后台计划与可续做任务；设置里可以配置 AI 服务商与本地功能包、切换明暗主题与称呼、管理数据备份、局域网伴侣和回收站。',
        selector: '[data-tour="global-utilities"]',
        selectors: ['.utilities', '.tool-pill'],
        placement: 'right'
      },
      {
        title: '阅读工作台：文章、浏览器、问答同屏',
        body: '打开任意文章后，工具栏可切换单栏 / 双栏 / 三栏，自由拖拽调宽、左右交换；学习浏览器支持地址栏与常用站点，并能提取视频字幕或导入网页；右下角「用这篇练」可把文章送进英语翻译、精听、跟读或写作。想重看某页导览时，点页头的「怎么用」即可。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav a[href="#/reading"]'],
        placement: 'right',
        tip: '下一步：随便打开一门课或一篇文章，即可进入专注学习。'
      }
    ]
  },

  reading: {
    label: '阅读',
    kicker: '今天 / 阅读',
    steps: [
      {
        title: '阅读：你的书架与学习浏览器',
        body: '这里集中管理书籍、PDF、文章、课程资料和 Ice 生成的资料。英语阅读材料归入「英语资料」文件夹，其余按最近打开排序，不会和课程资料混在一起。',
        selector: '[data-tour="reading-head"]',
        selectors: ['.rh-head'],
        placement: 'bottom'
      },
      {
        title: '学习浏览器与添加资料',
        body: '点「学习浏览器」可输入网址或从 B 站、MOOC、找书快捷进入；「添加资料」可粘贴正文、上传文件或导入网页；「英语资料」则一键进入英语资料文件夹。入口都在右上角，随手可用。',
        selector: '[data-tour="reading-browser"]',
        selectors: ['.rh-browser-btn'],
        placement: 'bottom'
      },
      {
        title: '三个分区：书架、今日推送、发现',
        body: '书架管理你已有的内容；今日推送保存每天推荐的阅读；发现按主题找英文材料。导入入口在右上角「添加资料」，会直接切到导入面板。',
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
        body: '发现页收录适合精读的英文与学术来源，每个源站可一键「加入今日推送」或「内置浏览」；右上角「添加资料」打开导入页，可粘贴正文、链接或点「导入文件」。所有内容先进入本机，之后可随时在阅读器里做译文、双语和问答。',
        selector: '[data-tour="reading-import"]',
        selectors: ['.rh-import-btn'],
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
        body: '「学习工具」集中切换对齐视图 / PDF / 文本 / 原排版，调整字号、行距与字体（纸张底色在设置 › 阅读与语音 › 阅读偏好里设置），打开实时双语栏和对齐译文，还能标记「已学习」、重新学习或导出译文文件。',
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
        title: '用这篇练：把文章变成练习素材',
        body: '阅读器右下角「用这篇练」可把当前英文文章送进英语 Coach，按翻译、精听、跟读或写作练习；课程模式下不显示这个入口。',
        selector: '[data-tour="reader-practice"]',
        selectors: ['.reader-dock .dock-btn[aria-label="用这篇练"]', '[data-tour="reader-focus"]'],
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
        selector: '[data-tour="reader-aligned-view"]',
        selectors: ['.inline-translation', '.aligned-view-shell', '[data-tour="reader-content"]'],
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
        body: '在阅读器「学习工具」里打开实时双语栏，译文会作为独立侧栏显示，和正文并排对照。',
        selector: '[data-tour="reader-bilingual-pane"]',
        selectors: ['.pane-bilingual', '.reader-column.is-split', '[data-tour="reader-tools"]'],
        placement: 'left'
      },
      {
        title: '随正文滚动对照',
        body: '滚动正文时，双语栏会跟随当前段落或页面更新，方便逐句核对。',
        selector: '[data-tour="reader-bilingual-pane"]',
        selectors: ['.pane-bilingual', '.reader-column.is-split'],
        placement: 'left'
      },
      {
        title: '拖动分隔线调宽',
        body: '拖动正文与双语栏之间的分隔线可以调整宽度；拖得过宽会自动收起，再次打开即可恢复。',
        selector: '[data-tour="reader-bilingual-pane"]',
        selectors: ['.pane-bilingual', '.reader-column.is-split'],
        placement: 'left'
      }
    ]
  },

  chat: {
    label: '边读边问',
    steps: [
      {
        title: '打开问答',
        body: '点顶栏「问答」，或按 Ctrl + J。窄屏时从抽屉打开，宽屏时成为右侧边栏。',
        selector: '[data-tour="reader-chat-panel"]',
        selectors: ['.pane-right', '.pane-drawer.is-chat', '[data-tour="reader-chat"]'],
        placement: 'left'
      },
      {
        title: '带着上下文发送',
        body: '在输入框里问读到这里的疑问，Ice 会使用当前文章、段落和你的学习记录来回答；配置 AI 后点击发送。',
        selector: '[data-tour="reader-chat-panel"]',
        selectors: ['.pane-right', '.pane-drawer.is-chat'],
        placement: 'left'
      },
      {
        title: '在足迹里回看',
        body: '问答会保存在足迹「我的问题」中，可继续标记仍未解决的知识卡点。',
        selector: '[data-tour="reader-chat-panel"]',
        selectors: ['.pane-right', '[data-tour="reader-chat"]'],
        placement: 'left'
      }
    ]
  },

  writing: {
    label: '写作批改',
    steps: [
      {
        title: '写作工作区',
        body: '进入写作模式后，右侧就是写作草稿工作区。可以设定目标水平，点「读一下这段」听素材，或切到跟读；也可以在 Coach 里换题或让 AI 出题。',
        selector: '[data-tour="english-writing"]',
        selectors: ['.draft-workbench', '.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '当前题目与错因画像',
        body: '工作区顶部是这次要写的题目，可「换一题」、按读过的文章出题，配了 AI 还能让 AI 出题；每次批改后，常见错误会汇总成错因画像，下一次出题会参考这些薄弱点。',
        selector: '[data-tour="english-draft-prompt"]',
        selectors: ['[data-tour="english-draft-profile"]', '.draft-workbench'],
        placement: 'left'
      },
      {
        title: '写作文并保存草稿',
        body: '在草稿框里按题目要求写英文作文，留意词数；草稿自动保存，可以切到翻译或精听后回来继续。',
        selector: '[data-tour="english-draft-textarea"]',
        selectors: ['.draft-textarea', '.work-panel'],
        placement: 'left'
      },
      {
        title: '提交批改与表达库',
        body: '配置 AI 后可「只给提示」或「提交批改」，也能上传手写作文照片识别后批改；好表达可以一键收进表达库，之后在口语和写作里反复使用。',
        selector: '[data-tour="english-draft-grade-actions"]',
        selectors: ['.grade-actions', '.draft-workbench', '.work-panel'],
        placement: 'top'
      }
    ]
  },

  translate: {
    label: '汉译英',
    steps: [
      {
        title: '翻译工作区与难度',
        body: '进入翻译模式后，右侧显示翻译草稿工作区；可以在顶部切换目标水平，或让 Coach 换一段中文题目。',
        selector: '[data-tour="english-translate"]',
        selectors: ['.draft-workbench', '.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '当前翻译题与错因画像',
        body: '工作区顶部是这次要翻译的中文题目，可「换一题」、按读过的文章出题或让 AI 出题；批改后的常见错误会汇总成错因画像，之后出题会参考这些错因。',
        selector: '[data-tour="english-draft-prompt"]',
        selectors: ['[data-tour="english-draft-profile"]', '.draft-workbench'],
        placement: 'left'
      },
      {
        title: '先独立翻译',
        body: '在草稿框里写下自己的译文，留意时态、搭配和句间衔接；草稿会自动保存。',
        selector: '[data-tour="english-draft-textarea"]',
        selectors: ['.draft-textarea', '.work-panel'],
        placement: 'left'
      },
      {
        title: '对照反馈并收藏表达',
        body: '提交后查看逐句反馈，找出遗漏与不自然的表达；高频搭配可直接收藏进表达库，之后在练习里复用。',
        selector: '[data-tour="english-draft-grade-actions"]',
        selectors: ['.grade-actions', '.draft-workbench', '.work-panel'],
        placement: 'top'
      }
    ]
  },

  listening: {
    label: '精听',
    steps: [
      {
        title: '听力工作区与播放控制',
        body: '进入精听模式后，右侧显示当前听力材料；顶部可以播放整段、暂停、停止或重听当前句，材料来自英语阅读文章或 Coach 生成的文本。',
        selector: '[data-tour="english-listening"]',
        selectors: ['.listen-workbench', '.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '按阶梯精听与对照',
        body: '下方阶梯从盲听、看英文字幕到双语对照、逐句精听逐步推进；标出没听清的句子，再回听对应段落。',
        selector: '[data-tour="english-listen-ladder"]',
        selectors: ['.listen-ladder', '.listen-list', '.work-panel'],
        placement: 'left'
      },
      {
        title: '理解题与复盘',
        body: '听完可以让 Coach 出理解题，在工作区作答并查看提示与解析；错得多的句子会回到下一轮练习。',
        selector: '[data-tour="english-listen-quiz"]',
        selectors: ['.listen-quiz', '.listen-list', '.listen-workbench'],
        placement: 'left'
      }
    ]
  },

  speaking: {
    label: '口语跟读',
    steps: [
      {
        title: '跟读工作区',
        body: '进入口语模式后，右侧显示当前素材和逐段示范；先听示范，再切换目标水平和播放方式。',
        selector: '[data-tour="english-speaking"]',
        selectors: ['.shadow-workbench', '.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '录音、回放与本地评分',
        body: '在录音区点「开始录音」跟读，再回放自己的声音；安装发音评分本地功能包后可离线评分，录音只在本页回放，不上传也不保存原始录音。',
        selector: '[data-tour="english-record"]',
        selectors: ['.record-box', '.work-panel'],
        placement: 'left'
      },
      {
        title: '保存复盘与继续练',
        body: '把练习记入成长记录，回看反复卡住的词和句，再让 Coach 针对弱点安排下一次跟读；也可以直接切到精听或写作继续。',
        selector: '[data-tour="english-speaking"]',
        selectors: ['.shadow-workbench', '.work-panel'],
        placement: 'left'
      }
    ]
  },

  expressions: {
    label: '表达库',
    steps: [
      {
        title: '收集表达',
        body: '在表达库工作区添加词组、释义和例句，也可以从写作或翻译批改里一键收藏；每条表达会记录来源。',
        selector: '[data-tour="english-expressions"]',
        selectors: ['.v-surface.add', '.work-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '回看例句与掌握维度',
        body: '表达列表展示含义、例句、来源和四维掌握情况；点「造句」可以马上让 Coach 陪你用这个表达输出练习。',
        selector: '[data-tour="english-expressions-list"]',
        selectors: ['.v-list', '.work-panel'],
        placement: 'left'
      },
      {
        title: '在练习里用出来',
        body: '在下一次写作、翻译或口语里主动使用收藏的表达，Coach 会把使用情况记入掌握证据，帮助你把表达真正用熟。',
        selector: '[data-tour="english-expressions"]',
        selectors: ['.work-panel', '.coach-panel'],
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
        body: '英语空间把四六级和长期听说读写放在一起。你可以直接对 Coach 说想练什么，或从专项练习里选一种工具；Coach 会结合真实练习记录推荐下一步。',
        selector: '[data-tour="english-home"]',
        selectors: ['.coach-home', '.home-head', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '一句话开始，或粘贴素材',
        body: '输入框支持直接描述目标，输入 @ 可选一篇英语阅读文章；下方快捷按钮可粘贴文本、上传图片识字或从英语阅读文章选文，也可以直接说一个主题让 Coach 生成材料。',
        selector: '[data-tour="english-home-composer"]',
        selectors: ['.home-composer', '.coach-composer-wrap'],
        placement: 'bottom'
      },
      {
        title: '示例起手式',
        body: '不知道怎么说时点一个示例，例如「把这篇文章最后两段做成听力」「批改我的作文」；Coach 会自动切换到对应模式。',
        selector: '[data-tour="english-home-examples"]',
        selectors: ['.home-examples', '.coach-home'],
        placement: 'bottom'
      },
      {
        title: '专项练习与真实记录推荐',
        body: '写作、翻译、精听、口语跟读和表达库都收在专项练习入口里；有练习记录后，首页会基于真实作答给出建议并支持继续上次练习，也可展开「查看依据」。',
        selector: '[data-tour="english-home-modes"]',
        selectors: ['.mode-grid', '.profile-card', '.coach-home'],
        placement: 'top'
      },
      {
        title: '工作区：素材、模式与练习',
        body: '进入练习后，左侧是 Coach 对话与当前素材，右侧是练习工作区；顶部模式胶囊随时切换，也可以直接说「换听力」或「回到刚才的翻译」。',
        selector: '[data-tour="english-work"]',
        selectors: ['.work-panel', '.coach-panel', '.coach-home'],
        placement: 'left'
      },
      {
        title: '换素材、待确认与偏好',
        body: '「换素材」切换文章或粘贴文本；涉及保存表达、替换草稿等操作会先请你确认；「更多 › 偏好」控制是否参考历史、是否写入成长记录和口语引导。',
        selector: '[data-tour="english-material"]',
        selectors: ['[data-tour="english-nav"]', '[data-tour="english-composer"]'],
        placement: 'bottom'
      },
      {
        title: '历史、词本与听读工具',
        body: '顶部的「历史」保留每次练习（在「更多」菜单或首页右上角）；点顶部「词」可切换今日背词、生词本和我的词书。练习工作区里的跟读录音、草稿、精听和表达库都会自动保存。',
        selector: '[data-tour="english-nav"]',
        selectors: ['.coach-nav-buttons', '.home-top-actions', '.page-band'],
        placement: 'bottom'
      }
    ]
  },

  spaces: {
    label: '课程空间',
    kicker: '课程',
    steps: [
      {
        title: '我的课程',
        body: '这里管理每门课的资料、课堂、学习规划、考试与掌握度。点「新建课程」填写课程名和门类，建好后进入课程页添加考试。',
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
        body: '每张卡片显示课堂、资料、任务与到期复习数量；点进课程按「课堂 / 资料 / 知识 / 练习」推进，卡片上也能直接进入对应课程。',
        selector: '[data-tour="spaces-grid"]',
        selectors: ['.spaces-grid', '.empty-state'],
        placement: 'top'
      },
      {
        title: '闪卡复习入口',
        body: '课程里的知识卡点会生成闪卡进入复习队列；总览页可快速进入全量复习，到期数量会显示在导航角标上。',
        selector: '.due-link',
        selectors: ['.due-link', '[data-tour="spaces-grid"]', '.page-head'],
        placement: 'bottom'
      }
    ]
  },

  spaceDetail: {
    label: '课程详情',
    kicker: '课程 / 单门课',
    steps: [
      {
        title: '课程头部与数据',
        body: '这里显示课程门类、目标分和描述；展开「课程数据与工具」能看到资料、薄弱点、待办、到期闪卡和未掌握错题统计，也可校准掌握度。',
        selector: '[data-tour="space-detail-head"]',
        selectors: ['.space-header'],
        placement: 'bottom'
      },
      {
        title: '课程概览与学习规划',
        body: '「课程概览」汇总掌握度、目标考试与本周任务，点「本周任务」进入学习规划；规划好的本周任务也会同步到首页「接着来」。',
        selector: '[data-tour="space-detail-stats"]',
        selectors: ['.space-header .summary', '.course-overview > summary'],
        placement: 'bottom'
      },
      {
        title: '四个模块',
        body: '「课堂」管理每一讲与课后整理；「资料」存放课件、PDF 和阅读材料；「知识」汇总知识点图谱与掌握度；「练习」集中题库与错题本。',
        selector: '[data-tour="space-detail-tabs"]',
        selectors: ['.tab-nav'],
        placement: 'bottom'
      },
      {
        title: '课程内容区',
        body: '当前模块的内容在这里展开；课堂可以打开课件与伴学，资料可以打开学习浏览器，知识可管理图谱与闪卡，练习可出题与整理错题。',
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
        title: '五个内容分区',
        body: '「课中」记录课上的追问与标记；「课后素材」收集板书照片、录音、转写文本和课件；「板书对照」校对公式；「课堂笔记」汇总本讲内容；「网页资料」内置学习浏览器方便边听课边查资料。',
        selector: '[data-tour="lesson-tabs"]',
        selectors: ['.tabbar .v-tabs'],
        placement: 'bottom'
      },
      {
        title: '课后整理进度与下一步',
        body: '打开课中、课后素材、板书对照或课堂笔记时，顶部会出现整理进度条，标出每一步是否完成；点「下一步」可直接跳到下一环节。',
        selector: '[data-tour="lesson-flow"]',
        selectors: ['.flow-strip', '[data-tour="lesson-tabs"]'],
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
        title: '今日背词、生词本、我的词书',
        body: '顶部可在今日背词、生词本和我的词书之间切换；今日背词里还能在「学新词」与「今日复习」之间快速切换，生词本保留原句，我的词书管理学习计划。标题旁的「怎么用」可以随时重看这份导览。',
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
        title: '随机与选词：按自己的节奏背',
        body: '词书下方可以设置每日新词数量；「随机」会打乱剩余单词顺序，「选词」打开当前词书的检索面板，挑一组新词或复习词单独背，适合考前或针对薄弱主题集中过词。',
        selector: '.study-tools',
        selectors: ['.study-tools', '[data-tour="vocab-daily"]', '.study-toolbar'],
        placement: 'bottom'
      },
      {
        title: '本轮难词与回背',
        body: '评分「忘记 / 模糊」的词会进入「本轮难词」，可以点开看释义，结束后一键「回背」这些词，不用整本重来。',
        selector: '[data-recall-list="true"]',
        selectors: ['[data-tour="vocab-learn"]', '[data-tour="vocab-card"]'],
        placement: 'top'
      },
      {
        title: '我的词书与进度',
        body: '「我的词书」显示每本的已加入背诵进度，可切换当前词书或添加新词书；「今日复习」集中处理到期单词，保持节奏。',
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
        body: '按词头、中文释义或原句搜索，再按背诵状态和考试标签筛选；已加入背诵的词会同步到所有词书。',
        selector: '[data-tour="words-filters"]',
        selectors: ['.toolbar'],
        placement: 'bottom'
      },
      {
        title: '自动标出与复习联动',
        body: '收藏的词会在之后的网页与部分 HTML 文章中自动标出点缀色下划线（PDF 暂不支持）；标记「已加入背诵」后会进入词书同步，也会出现在背单词的复习队列中。',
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
        selector: '[data-tour="exam-plan-stages"]',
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
        body: '足迹保存你问过的每一个问题、沉淀下来的知识库，以及根据真实记录生成的盲区与成长、学习记忆、时间线和学习数据。',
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
        title: '成长：盲区、记忆、时间线与学习数据',
        body: '成长页用真实记录展示盲区洞察与学习记忆，并在「时间线 / 学习数据」里回看每一次阅读、复习、测验与投入；数据不足时会保持安静，不凭空下结论。',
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
        title: '设置分区一览',
        body: '顶部标签可快速切换 AI 与模型、阅读与语音、数据、回收站、外观和关于六个分区；个人称呼、AI 每日问候与明暗主题统一收在「外观」分区中。',
        selector: '[data-tour="settings-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '外观、空间风格与界面缩放',
        body: '外观里可切换「画境书房」与「晴空极简」空间风格（同步切换启动动画与功能导览），也可选择跟随系统、明亮或深色主题；桌面端还能调整界面缩放。',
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
        body: '消息提醒按紧急、注意、提示、完成分级，并按学习任务、考试与课程、AI 与预算、后台任务、系统与数据分类；可以点「重新检测」立即扫描最新状态。',
        selector: '[data-tour="notif-head"]',
        selectors: ['.page-head'],
        placement: 'bottom'
      },
      {
        title: '提醒与任务两个分区',
        body: '在顶部切换「提醒」与「任务」：「提醒」汇总本地自动监测的到期与预警；「任务」集中查看 Ice 后台单次 / 周期计划，以及可继续的课程、备考、英语练习与中断任务。',
        selector: '[data-tour="notif-sections"]',
        selectors: ['.section-switch', '[data-tour="notif-filters"]'],
        placement: 'bottom'
      },
      {
        title: '按级别与分类筛选',
        body: '先按全部 / 未读切换，再点级别胶囊或分类标签过滤；提醒会按紧急程度分组排列，未读数量同步显示在导航铃铛上。',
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
  },

  readingShelf: {
    label: '阅读 · 书架',
    kicker: '阅读 / 书架',
    steps: [
      {
        title: '书架工具栏：搜索、文件夹与整理',
        body: '新建文件夹时选择「课程学习资料（同步建课）」「英语学习资料」或「自由阅读 / 个人专题」：课程文件夹与课程一一对应，空课程也会显示在书架；个人专题可转为课程，遇到同名课程会先确认并入，删除文件夹时资料回到未分类或英语资料。',
        selector: '[data-tour="reading-shelf-toolbar"]',
        selectors: ['.shelf-toolbar', '[data-tour="reading-shelf"]'],
        placement: 'bottom'
      },
      {
        title: '继续阅读卡',
        body: '最近读过的文章会出现在「继续阅读」，显示上次进度和下次进入的页码；点主按钮一条路径回到上次停下的地方。',
        selector: '[data-tour="reading-shelf-continue"]',
        selectors: ['.continue-card', '[data-tour="reading-shelf"]'],
        placement: 'bottom'
      },
      {
        title: '文件夹与资料列表',
        body: '根目录先显示文件夹，点进去查看资料；每张封面卡可继续阅读、移动文件夹或删除。读完的文章会记住阅读位置、笔记和摘录。',
        selector: '[data-tour="reading-shelf-list"]',
        selectors: ['.shelf-root', '.shelf', '[data-tour="reading-shelf"]'],
        placement: 'top'
      }
    ]
  },

  readingDaily: {
    label: '阅读 · 今日推送',
    kicker: '阅读 / 今日推送',
    steps: [
      {
        title: '每日文章提前存到本机',
        body: '开启推送后，系统会按本地日期检查并保存当天的推荐阅读；断网也能打开。这里同时显示来源数量、刷新状态和上次更新时间。',
        selector: '[data-tour="reading-daily-head"]',
        selectors: ['.daily-head', '[data-tour="reading-daily"]'],
        placement: 'bottom'
      },
      {
        title: '刷新与推送设置',
        body: '「立即刷新」会按当前来源重新抓取；「推送设置」里开关每日推送、设置每天篇数和信息来源，修改后下次检查生效。',
        selector: '[data-tour="reading-daily-actions"]',
        selectors: ['.daily-actions', '.daily-settings', '[data-tour="reading-daily"]'],
        placement: 'bottom'
      },
      {
        title: '今日文章与过期清理',
        body: '推送列表里的文章可以直接精读或交给学习浏览器打开原网页；已读且过期的推送会单独列出，可选择永久保留、暂缓或确认清理。',
        selector: '[data-tour="reading-daily-list"]',
        selectors: ['.push-list', '.push-empty', '.cleanup-card', '[data-tour="reading-daily"]'],
        placement: 'top'
      }
    ]
  },

  readingDiscover: {
    label: '阅读 · 发现',
    kicker: '阅读 / 发现',
    steps: [
      {
        title: '发现好文章',
        body: '发现页收录今日推送各备考方向的源站与精选外刊，显示站点访问条件、难度和是否支持每日推送，避免点开才发现读不了。',
        selector: '[data-tour="discover-head"]',
        selectors: ['.discover-head', '[data-tour="reading-discover"]'],
        placement: 'bottom'
      },
      {
        title: '按水平筛选',
        body: '先按四级、六级或更高难度筛选，站点列表会只保留匹配当前水平的来源。',
        selector: '[data-tour="discover-levels"]',
        selectors: ['.level-bar', '[data-tour="reading-discover"]'],
        placement: 'bottom'
      },
      {
        title: '分类导航与站点卡片',
        body: '左侧分类切换不同主题；右侧站点卡片可一键「加入今日推送」或「内置浏览」，网站名单与今日推送源站保持同步。想保存单篇文章到书架，可在阅读空间「添加资料」里粘贴正文或导入网页。',
        selector: '[data-tour="discover-cats"]',
        selectors: ['.cat-nav', '.site-list', '[data-tour="reading-discover"]'],
        placement: 'right'
      }
    ]
  },

  readingImport: {
    label: '阅读 · 导入',
    kicker: '阅读 / 导入',
    steps: [
      {
        title: '粘贴正文或直接导入文件',
        body: '最快的导入方式是粘贴正文后回车；也可以点「导入文件」选择 PDF、Word、PPT、Excel、CSV、TXT、MD 或 HTML，文件会保存在本机。',
        selector: '[data-tour="reading-import-paste"]',
        selectors: ['.import-wrap', '[data-tour="reading-import-panel"]'],
        placement: 'bottom'
      },
      {
        title: '多段文本、转换与复习入口',
        body: '长文章点「多段文本」可填写标题并保留段落；「转换格式」进入文档转换；需要复习时可直接去背单词或闪卡。',
        selector: '[data-tour="reading-import-links"]',
        selectors: ['.import-sub', '.import-wrap'],
        placement: 'bottom'
      },
      {
        title: '网页链接与书签导入',
        body: '展开「网页导入」可粘贴网页或文件链接，由本机读取后放进书架（支持网页正文、PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown）。旧版浏览器版仍可用小书签；遇到需要登录或付费的网页，复制正文粘贴即可。',
        selector: '[data-tour="reading-import-web"]',
        selectors: ['.web-import', '.import-sub', '.import-wrap'],
        placement: 'top'
      }
    ]
  },

  readingBrowserDialog: {
    label: '阅读 · 学习浏览器入口',
    kicker: '阅读 / 学习浏览器',
    steps: [
      {
        title: '输入任意公开网址',
        body: '在阅读空间点「学习浏览器」打开这个入口。它会启动应用内学习浏览器窗口，登录状态会保留在本机；只允许打开公开网页和视频地址。',
        selector: '[data-tour="reading-browser-dialog"]',
        selectors: ['.rh-browser-dialog', '[data-tour="reading-browser"]'],
        placement: 'center'
      },
      {
        title: '网址输入与错误提示',
        body: '粘贴完整链接，省略 https:// 也能打开；格式不对或不是公开地址时会直接在下方提示，不会发出请求。',
        selector: '[data-tour="reading-browser-url"]',
        selectors: ['.rh-browser-field', '.rh-browser-dialog'],
        placement: 'bottom'
      },
      {
        title: '常用站点与找书',
        body: '不想手动输入时，可一键进入 B 站、中国大学 MOOC 或 Z-Library 找书；进入后顶部地址栏仍可自由前进、后退和换网址。',
        selector: '[data-tour="reading-browser-quick"]',
        selectors: ['.rh-browser-quick', '.rh-browser-dialog'],
        placement: 'top'
      }
    ]
  },

  readerToc: {
    label: '阅读器 · 目录导航',
    kicker: '阅读器 / 目录',
    steps: [
      {
        title: '文章大纲与页码目录',
        body: '目录侧栏会按标题列出全文结构；PDF 或对齐译本按页显示摘要和翻译状态，当前页会高亮。点条目直接跳到对应段落或页面。',
        selector: '[data-tour="reader-nav-panel"]',
        selectors: ['.pane-left', '.nav-list', '[data-tour="reader-toc"]'],
        placement: 'right'
      },
      {
        title: '跳页与当前进度',
        body: '多页材料顶部可直接输入页码跳转；关闭再打开文章时，阅读器会恢复上次的位置和页码。',
        selector: '[data-tour="reader-nav-list"]',
        selectors: ['.pane-left .nav-list', '.nav-jump', '.pane-left'],
        placement: 'right'
      },
      {
        title: '拖宽或收起目录',
        body: '拖动目录与正文之间的分隔线可调整宽度；窄屏时目录会改成抽屉，点空白处或关闭按钮收起。',
        selector: '[data-tour="reader-nav-panel"]',
        selectors: ['.pane-left', '.pane-drawer'],
        placement: 'right'
      }
    ]
  },

  readerBrowserPane: {
    label: '阅读器 · 学习浏览器栏',
    kicker: '阅读器 / 学习浏览器',
    steps: [
      {
        title: '浏览器与阅读同屏',
        body: '阅读器里的学习浏览器是独立侧栏，可以和正文、边读边问组成双栏或三栏。顶部 ⇄ 可把浏览器换到左侧或右侧，拖动边缘调宽。',
        selector: '[data-tour="reader-browser-pane"]',
        selectors: ['.pane-browser', '[data-tour="reader-browser"]'],
        placement: 'left'
      },
      {
        title: '地址栏与前进后退',
        body: '浏览器工具栏支持后退、前进、刷新/停止和输入网址；右侧可用独立窗口打开，或用系统浏览器打开当前页。',
        selector: '[data-tour="browser-toolbar"]',
        selectors: ['.sb-toolbar', '.pane-browser'],
        placement: 'bottom'
      },
      {
        title: '常用站点与视频总结',
        body: '首次打开会显示 B 站、MOOC、Z-Library 与 YouTube 快捷入口；识别到视频页时会出现「总结视频」，按需提取字幕并由 AI 整理成可保存到阅读空间的笔记。',
        selector: '[data-tour="browser-actions"]',
        selectors: ['.sb-toolbar', '.sb-quick', '.pane-browser'],
        placement: 'bottom'
      }
    ]
  },

  readerToolsPanel: {
    label: '阅读器 · 学习工具面板',
    kicker: '阅读器 / 学习工具',
    steps: [
      {
        title: '切换阅读视图',
        body: '「学习工具」可随时在对齐译文、PDF、文本、原排版和网页视图之间切换；当前视图会高亮，切换后仍保留阅读位置。',
        selector: '[data-tour="reader-tools-panel"]',
        selectors: ['.floating-tools-panel', '[data-tour="reader-tools"]'],
        placement: 'left'
      },
      {
        title: '字号、行距与双语栏',
        body: '面板里还能调整字号、行距和字体，打开实时双语栏或对齐译文；双语栏宽度可拖动，过宽会自动收起。',
        selector: '[data-tour="reader-tools-panel"]',
        selectors: ['.floating-tools-panel', '[data-tour="reader-tools"]'],
        placement: 'left'
      },
      {
        title: '学习状态与所属课程',
        body: '读完可标记「已学习」或重新学习；属于课程的资料还能直接打开所属课程，继续看课件和课堂笔记。',
        selector: '[data-tour="reader-tools-panel"]',
        selectors: ['.floating-tools-panel', '[data-tour="reader-tools"]'],
        placement: 'left'
      }
    ]
  },

  readerSelection: {
    label: '阅读器 · 划选工具',
    kicker: '阅读器 / 划选',
    steps: [
      {
        title: '划选句子或段落',
        body: '在正文里选中一句话，会弹出划选工具条；可翻译、朗读、做练习、回忆、摘录到笔记或复制。工具条只针对当前选中的内容。',
        selector: '[data-tour="reader-selection-toolbar"]',
        selectors: ['.selection-toolbar', '[data-tour="reader-content"]'],
        placement: 'bottom'
      },
      {
        title: '划句翻译卡',
        body: '点「翻译」会把结果放进浮层卡片，可继续追问或重新翻译；按 Esc 或关闭按钮返回正文，不会改动原文。',
        selector: '[data-tour="reader-translation-card"]',
        selectors: ['.translation-card', '.selection-toolbar', '[data-tour="reader-content"]'],
        placement: 'bottom'
      }
    ]
  },

  readerWordCard: {
    label: '阅读器 · 点词查词',
    kicker: '阅读器 / 查词',
    steps: [
      {
        title: '点词看音标、释义和例句',
        body: '单击正文里的英文单词会弹出词卡，显示音标、释义和例句；也可以先用键盘方向键选词，再按 Enter 查词。',
        selector: '[data-tour="reader-word-card"]',
        selectors: ['.word-card', '[data-tour="reader-content"]'],
        placement: 'bottom'
      },
      {
        title: '收入词本或加入复习',
        body: '词卡上可一键收入生词本，原句会一起保存；标记后单词会进入之后的词本、背单词和文章自动标注。',
        selector: '[data-tour="reader-word-card"]',
        selectors: ['.word-card', '[data-tour="reader-content"]'],
        placement: 'bottom'
      }
    ]
  },

  readerSentenceCard: {
    label: '阅读器 · 划句翻译卡',
    kicker: '阅读器 / 划句翻译',
    steps: [
      {
        title: '划句翻译结果卡',
        body: '选中句子后点「翻译」，结果会显示在这张浮层卡片里；可继续追问、重试或返回工具条，不会改动原文。',
        selector: '[data-tour="reader-translation-card"]',
        selectors: ['.translation-card', '[data-tour="reader-content"]'],
        placement: 'bottom'
      },
      {
        title: '关闭或调整服务商',
        body: '按 Esc 或点关闭返回正文；如果翻译失败，可直接去 AI 设置检查服务商，再回来重试。',
        selector: '[data-tour="reader-translation-card"]',
        selectors: ['.translation-card', '[data-tour="reader-content"]'],
        placement: 'bottom'
      }
    ]
  },

  commandPalette: {
    label: '快速跳转与命令',
    kicker: '全局 / 命令面板',
    steps: [
      {
        title: '搜索页面、课程、文章或操作',
        body: '按 Ctrl + K 打开命令面板，输入关键词即可跨页面、课程、文章和快捷操作搜索；↑ ↓ 选择，Enter 执行，Esc 关闭。',
        selector: '[data-tour="command-palette"]',
        selectors: ['.cmd-dialog', '[data-tour="command-palette-input"]'],
        placement: 'bottom'
      },
      {
        title: '分组结果与快捷标签',
        body: '结果按页面入口、课程、阅读材料和快捷操作分组，右侧显示目标路径或状态标签；继续输入会实时缩小范围。',
        selector: '[data-tour="command-palette-list"]',
        selectors: ['.cmd-list', '.cmd-dialog'],
        placement: 'top'
      },
      {
        title: '快捷操作与底部提示',
        body: '快捷操作可以直接切换主题、打开设置或跳转常用工具；底部提示当前键盘操作，输入后可用 Esc 或右上角关闭。',
        selector: '[data-tour="command-palette-footer"]',
        selectors: ['.cmd-footer', '.cmd-dialog'],
        placement: 'top'
      }
    ]
  },

  lessonLive: {
    label: '课堂 · 课中',
    kicker: '课堂 / 课中',
    steps: [
      {
        title: '随手记一笔：回头再看、没听懂、老师强调',
        body: '上课时不用打断思路，选一个标记类型，写一句提示就能记下；留空也可以快速标记，所有内容都归到这一讲。',
        selector: '[data-tour="lesson-mark-form"]',
        selectors: ['.mark-form', '[data-tour="lesson-live"]'],
        placement: 'bottom'
      },
      {
        title: '标记与这一讲问过的问题',
        body: '标记列表可以勾选「弄懂了」或重新打开；在右侧 AI 伴学里问过的问题也会汇总到这里，之后还能跳到足迹回看。',
        selector: '[data-tour="lesson-live-list"]',
        selectors: ['[data-tour="lesson-live"] .v-list', '[data-tour="lesson-live"]'],
        placement: 'top'
      }
    ]
  },

  lessonAssets: {
    label: '课堂 · 课后素材',
    kicker: '课堂 / 课后素材',
    steps: [
      {
        title: '把板书照片、录音、转写和课件拖进来',
        body: '点击或拖拽文件到上传区，原图原样保存在本机，重复文件只存一份；支持图片、音频、txt/srt/vtt 转写文本和 PDF/PPT/Word 课件。',
        selector: '[data-tour="lesson-assets-drop"]',
        selectors: ['.drop', '[data-tour="lesson-assets"]'],
        placement: 'bottom'
      },
      {
        title: '识别、转写与校对',
        body: '板书和照片可以「识别公式」；录音可安装本地语音转写功能包后离线转写；转写稿能整理分段并用 AI 校对同音错字。',
        selector: '[data-tour="lesson-assets-list"]',
        selectors: ['[data-tour="lesson-assets"] .v-list', '[data-tour="lesson-assets"]'],
        placement: 'top'
      },
      {
        title: '合流整理成课堂笔记',
        body: '素材准备好后，点「合流整理成笔记」会进入课堂笔记并生成草稿，确认后才会保存为正式笔记。',
        selector: '[data-tour="lesson-assets-notes"]',
        selectors: ['[data-tour="lesson-assets"] .v-actions', '[data-tour="lesson-assets"]'],
        placement: 'top'
      }
    ]
  },

  lessonBoard: {
    label: '课堂 · 板书对照',
    kicker: '课堂 / 板书对照',
    steps: [
      {
        title: '原图与识别文字左右对照',
        body: '左边保留原始板书照片，右边显示识别或手动录入的文字；黄色标记是识别没看清的地方，需要你对照原图确认，AI 不会替你补写推导。',
        selector: '[data-tour="lesson-board-compare"]',
        selectors: ['.board-compare', '[data-tour="lesson-board"]'],
        placement: 'bottom'
      },
      {
        title: '编辑与预览公式',
        body: '在「编辑 / 预览公式」之间切换，支持 Markdown 和 $LaTeX$ 公式；多张板书的照片可以在上方标签里切换。',
        selector: '[data-tour="lesson-board-editor"]',
        selectors: ['.board-text', '.board-input', '[data-tour="lesson-board"]'],
        placement: 'left'
      },
      {
        title: '核对无误后锁定结果',
        body: '点「核对无误」会保存并标记已核对；已核对的板书不会再被重新识别覆盖，之后仍可撤销核对或重新识别。',
        selector: '[data-tour="lesson-board-actions"]',
        selectors: ['.board-text .v-actions', '[data-tour="lesson-board"]'],
        placement: 'top'
      }
    ]
  },

  lessonNotes: {
    label: '课堂 · 课堂笔记',
    kicker: '课堂 / 课堂笔记',
    steps: [
      {
        title: '合流整理成一份草稿',
        body: '把这一讲的板书识别、录音转写、课件、课上提问和标记合流成草稿；配了 AI 会调用强推理模型整理，没配 AI 时按原样拼接。',
        selector: '[data-tour="lesson-notes-actions"]',
        selectors: ['[data-tour="lesson-notes"] .v-actions', '[data-tour="lesson-notes"]'],
        placement: 'top'
      },
      {
        title: '先预览再确认保存',
        body: '草稿会先放在预览区，你可以修改、再次合流或点「确认为课堂笔记」；正式保存后才会出现在知识库与备考资料里。',
        selector: '[data-tour="lesson-notes-body"]',
        selectors: ['[data-tour="lesson-notes"] .notes', '[data-tour="lesson-notes"] .draft-split', '[data-tour="lesson-notes"]'],
        placement: 'top'
      }
    ]
  },

  lessonWeb: {
    label: '课堂 · 网页资料',
    kicker: '课堂 / 网页资料',
    steps: [
      {
        title: '课堂里直接打开网页资料',
        body: '「网页资料」复用学习浏览器：可以输入网址或打开常用站点，登录状态会保留在本机，方便边听课边查资料。',
        selector: '[data-tour="lesson-web"]',
        selectors: ['.web-pane', '.pane .sb-surface', '[data-tour="lesson-web"]'],
        placement: 'bottom'
      },
      {
        title: '选中网页文字送回伴学',
        body: '在网页里选中文字后可以送回 AI 伴学继续追问；视频页还能提取字幕并总结成学习笔记。',
        selector: '[data-tour="lesson-web"]',
        selectors: ['.web-pane', '[data-tour="lesson-web"]'],
        placement: 'bottom'
      }
    ]
  },

  lessonSplit: {
    label: '课堂 · 并排对照',
    kicker: '课堂 / 并排对照',
    steps: [
      {
        title: '左右两栏并排对照',
        body: '课件和板书、课件和笔记或两份课件都可以并排显示；左侧是当前内容，右侧可以选择对照栏，点「互换」交换位置。',
        selector: '[data-tour="lesson-duo"]',
        selectors: ['.duo', '[data-tour="lesson-split"]'],
        placement: 'bottom'
      },
      {
        title: '随时取消并排',
        body: '再点顶部的「取消并排」返回单栏；每栏内容仍保留原来的标签和状态，不会丢数据。',
        selector: '[data-tour="lesson-duo"]',
        selectors: ['.duo', '[data-tour="lesson-split"]'],
        placement: 'top'
      }
    ]
  },

  lessonCompanion: {
    label: '课堂 · AI 伴学面板',
    kicker: '课堂 / AI 伴学',
    steps: [
      {
        title: '带着课堂上下文追问',
        body: '右侧 AI 伴学会读取当前课堂、课件和板书内容；老师跳步时可以直接打一句或贴一张板书照片，把断层当场补上。',
        selector: '[data-tour="lesson-companion"]',
        selectors: ['.side', '.companion-panel', '[data-tour="lesson-head"]'],
        placement: 'left'
      },
      {
        title: '问题自动归到这一讲',
        body: '在伴学里问的问题会进入这一讲的「课中」列表，也会进入足迹「我的问题」；配好后可回看、标记是否弄懂。',
        selector: '[data-tour="lesson-companion"]',
        selectors: ['.side', '[data-tour="lesson-head"]'],
        placement: 'left'
      }
    ]
  },

  spaceLessons: {
    label: '课程 · 课堂列表',
    kicker: '课程 / 课堂',
    steps: [
      {
        title: '开始今天这一讲或补录',
        body: '「开始今天这一讲」会创建并打开今天的新课堂；已经上过的课可用「补录一节课」把板书、录音和课件拖进来，再整理成笔记。',
        selector: '[data-tour="space-lessons-lead"]',
        selectors: ['.lessons .lead', '[data-tour="space-lessons"]'],
        placement: 'bottom'
      },
      {
        title: '课堂列表与状态',
        body: '每节课是一个单元，显示日期、课件数量、待回看标记和整理状态；点进去进入课堂工作区，继续课中标记、素材和笔记。',
        selector: '[data-tour="space-lessons-list"]',
        selectors: ['.lessons .v-list', '[data-tour="space-lessons"]'],
        placement: 'top'
      }
    ]
  },

  spaceMaterials: {
    label: '课程 · 资料',
    kicker: '课程 / 资料',
    steps: [
      {
        title: '资料学习进度与筛选',
        body: '资料页先统计这一门课的学习进度，再按类型、阅读状态或搜索筛选；可以把已有书架资料关联到课程，或直接导入新课件。',
        selector: '[data-tour="space-materials-stats"]',
        selectors: ['.materials-tab .stats-banner', '[data-tour="space-materials"]'],
        placement: 'bottom'
      },
      {
        title: '课程网页资料与浏览器',
        body: '「课程网页资料」可以在课程内直接用学习浏览器查资料，并把网页保存或关联到这门课。',
        selector: '[data-tour="space-materials-browser"]',
        selectors: ['.materials-browser', '[data-tour="space-materials"]'],
        placement: 'bottom'
      },
      {
        title: '资料列表',
        body: '资料列表显示文件类型、页数、课程归属和阅读进度；点标题进入阅读器，也能在这里调整资料归属或移除关联。',
        selector: '[data-tour="space-materials-list"]',
        selectors: ['.materials-tab .material-list', '.materials-tab .empty-box', '[data-tour="space-materials"]'],
        placement: 'top'
      }
    ]
  },

  spaceKnowledge: {
    label: '课程 · 知识',
    kicker: '课程 / 知识',
    steps: [
      {
        title: '知识掌握度概览',
        body: '知识页汇总这门课的知识点掌握度、薄弱点与练习量，新增的课堂笔记、错题和闪卡会逐步沉淀到这里。',
        selector: '[data-tour="space-knowledge-mastery"]',
        selectors: ['.knowledge-tab .mastery-banner', '[data-tour="space-knowledge"]'],
        placement: 'bottom'
      },
      {
        title: '知识图谱可视化',
        body: '知识图谱按章节或主题显示父子层级和掌握度；可以新建、编辑知识点，也能把后续练习和错题自动挂到对应知识点上。',
        selector: '[data-tour="space-knowledge-graph"]',
        selectors: ['.knowledge-tab .graph-card', '[data-tour="space-knowledge"]'],
        placement: 'bottom'
      },
      {
        title: '知识点列表与筛选',
        body: '下方列表支持搜索、筛选和展开详情；展开后能看到关联错题、闪卡与掌握度，方便回到具体内容补弱。',
        selector: '[data-tour="space-knowledge-list"]',
        selectors: ['.knowledge-tab .kp-tree', '.knowledge-tab .list-toolbar', '[data-tour="space-knowledge"]'],
        placement: 'top'
      }
    ]
  },

  spaceExams: {
    label: '课程 · 题库与错题',
    kicker: '课程 / 题库与错题',
    steps: [
      {
        title: '题库与错题本切换',
        body: '「题库」存放这门课手动录入或一键生成的题目；「错题本」自动收集练习、模考和诊断中答错的题，两边可以随时切换。',
        selector: '[data-tour="space-exams-panes"]',
        selectors: ['.exams-tab .pane-switch', '[data-tour="space-exams"]'],
        placement: 'bottom'
      },
      {
        title: '一键出题或手动录题',
        body: '可以基于课程材料让 AI 出题，也可手动录入题干、选项和解析；题目会带上知识点与难度，用于后续闪卡和诊断。',
        selector: '[data-tour="space-exams-gen"]',
        selectors: ['.exams-tab .ai-gen-card', '[data-tour="space-exams"]'],
        placement: 'bottom'
      },
      {
        title: '题目与错题列表',
        body: '下方按筛选展示题目或错题，展开可看解析、来源和掌握状态；错题可在之后练习或生成闪卡复习。',
        selector: '[data-tour="space-exams-list"]',
        selectors: ['.exams-tab .q-list', '.exams-tab .empty-box', '.exams-tab .history-section', '[data-tour="space-exams"]'],
        placement: 'top'
      }
    ]
  },

  spacePlanner: {
    label: '课程 · 学习规划',
    kicker: '课程 / 学习规划',
    steps: [
      {
        title: '生成或手动制定计划',
        body: '学习规划会根据这门课的考试日期、课堂和资料给出周计划，也可以手动新建任务或调整优先级。',
        selector: '[data-tour="space-planner-hero"]',
        selectors: ['.planner-tab .planner-hero', '[data-tour="space-detail-planner"]'],
        placement: 'bottom'
      },
      {
        title: '7 天周历排期',
        body: '周历按天展示已排任务，支持拖拽换日期；顶部可以切换本周和查看周目标、学习量。',
        selector: '[data-tour="space-planner-week"]',
        selectors: ['.planner-tab .calendar-grid', '.planner-tab .week-nav', '[data-tour="space-detail-planner"]'],
        placement: 'bottom'
      },
      {
        title: '未排期任务池',
        body: '还没安排时间的任务放在下方任务池，可以拖到周历，也可以在这里完成、延期或删除；本周任务会同步到首页「接着来」。',
        selector: '[data-tour="space-planner-pool"]',
        selectors: ['.planner-tab .pool-grid', '.planner-tab .pool-empty', '[data-tour="space-detail-planner"]'],
        placement: 'top'
      }
    ]
  },

  vocabReview: {
    label: '背单词 · 今日复习',
    kicker: '背单词 / 今日复习',
    steps: [
      {
        title: '到期生词按间隔重复',
        body: '这里集中处理今天到期的英语生词；先选卡片或列表进入专注复习，先回忆再看释义，按实际难度评分，系统会把下一次复习安排到合适的时间。',
        selector: '[data-tour="vocab-review-card"]',
        selectors: ['[data-tour="vocab-launcher"]', '[data-tour="vocab-review-card"]', '.review-card', '[data-tour="vocab-review"]'],
        placement: 'top'
      },
      {
        title: '翻面、评分与完成',
        body: '显示释义后按「重来 / 困难 / 良好 / 简单」评分；本轮完成后显示复习数量，并同步更新词本和背单词进度。',
        selector: '[data-tour="vocab-review-ratings"]',
        selectors: ['.rating-grid', '[data-tour="vocab-launcher"]', '.review-card', '[data-tour="vocab-review"]'],
        placement: 'top'
      }
    ]
  },

  vocabLearn: {
    label: '背单词 · 学新词',
    kicker: '背单词 / 学新词',
    steps: [
      {
        title: '当前词书与切换',
        body: '顶部显示当前词书、用途、难度和已加入背诵进度；可以切换到其他在学词书，或去「我的词书」添加新书。',
        selector: '[data-tour="vocab-bookbar"]',
        selectors: ['.book-bar', '[data-tour="vocab-learn"]'],
        placement: 'bottom'
      },
      {
        title: '每日新词、随机与选词',
        body: '「每日新词」控制每天安排的新词数量（1–200），保存后会重新计算今天剩余的新词和待复习量；旁边「随机」打乱剩余单词顺序，「选词」可从当前词书里挑一组词单独背。',
        selector: '.study-tools',
        selectors: ['.study-tools', '.study-toolbar', '[data-tour="vocab-daily"]'],
        placement: 'bottom'
      },
      {
        title: '选择专注背词方式',
        body: '准备好后选「卡片」或「列表」进入沉浸背词：卡片一次只显示一个词，列表适合快速浏览；进入后侧栏和说明都会收起。',
        selector: '[data-tour="vocab-launcher"]',
        selectors: ['.study-launcher', '.study-card', '.goal-onboarding', '[data-tour="vocab-learn"]'],
        placement: 'top'
      }
    ]
  },

  vocabImmersive: {
    label: '背单词 · 专注背词',
    kicker: '背单词 / 专注模式',
    steps: [
      {
        title: '沉浸式背词工作区',
        body: '进入专注模式后只保留这一轮单词和进度；顶部可以在卡片 / 列表之间切换，也可随时退出回到词书和每日设置。',
        selector: '[data-tour="vocab-immersive"]',
        selectors: ['.vocab-immersive', '.study-card', '[data-tour="vocab-learn"]'],
        placement: 'bottom'
      },
      {
        title: '卡片与列表两种方式',
        body: '卡片模式先看单词再查看释义和评分；列表模式一次展示多个新词，逐个标记是否认识，更适合快速过词。',
        selector: '[data-tour="vocab-immersive-modes"]',
        selectors: ['.vocab-immersive .mode-switch', '.vocab-immersive', '.study-card'],
        placement: 'bottom'
      },
      {
        title: '评分进入复习队列',
        body: '看到释义后按回忆程度评分；新词会同步到所有词书和总词库，之后按 FSRS 间隔出现在「今日复习」。评分「忘记 / 模糊」的词会进入「本轮难词」，结束后可一键回背。',
        selector: '[data-tour="vocab-ratings"]',
        selectors: ['.ratings', '.vocab-immersive', '[data-tour="vocab-learn"]'],
        placement: 'top'
      }
    ]
  },

  vocabBooks: {
    label: '背单词 · 我的词书',
    kicker: '背单词 / 我的词书',
    steps: [
      {
        title: '我的词书与当前背诵',
        body: '这里列出已添加的词书、用途和完成进度；点「设为当前」切换背诵目标，同一单词的状态会在所有词书间同步。',
        selector: '[data-tour="vocab-books"]',
        selectors: ['.my-books', '[data-tour="vocab-books-page"]'],
        placement: 'bottom'
      },
      {
        title: '词书目录与添加',
        body: '下方目录可以按用途筛选并添加新词书；已学过的单词会自动继承背诵状态，不需要从头再背。',
        selector: '[data-tour="vocab-catalog"]',
        selectors: ['#vocab-book-catalog', '[data-tour="vocab-books-page"]'],
        placement: 'top'
      }
    ]
  },

  englishWorkspace: {
    label: '英语 · 练习工作区',
    kicker: '英语 / 工作区',
    steps: [
      {
        title: '左侧 Coach 对话与素材',
        body: '进入练习后，左侧保留 Coach 对话和当前素材；可以直接说「换听力」「回到刚才的翻译」，涉及保存表达或替换草稿时会先请你确认。',
        selector: '[data-tour="english-coach"]',
        selectors: ['.coach-panel', '[data-tour="english-work"]'],
        placement: 'right'
      },
      {
        title: '当前素材与切换',
        body: '素材栏显示正在练习的文章或文本及版本；点「换素材」可从英语阅读文章里选、粘贴文本、上传图片识字或让 Coach 生成。',
        selector: '[data-tour="english-material"]',
        selectors: ['.material-bar', '.coach-panel'],
        placement: 'bottom'
      },
      {
        title: '模式胶囊与输入框',
        body: '模式胶囊随时切换写作、翻译、精听、口语和表达库；下方输入框可继续对 Coach 说话或直接发送要求。',
        selector: '[data-tour="english-modes"]',
        selectors: ['.mode-pills', '[data-tour="english-composer"]'],
        placement: 'top'
      },
      {
        title: '右侧练习工作区',
        body: '右侧是当前模式的练习区：草稿会自动保存，听力可生成题目，口语会保存录音与评分结果，表达库可收集好用的表达。',
        selector: '[data-tour="english-work"]',
        selectors: ['.work-panel', '[data-tour="english-coach"]'],
        placement: 'left'
      }
    ]
  },

  englishHistory: {
    label: '英语 · 练习历史',
    kicker: '英语 / 练习历史',
    steps: [
      {
        title: '按类型筛选历史练习',
        body: '历史里保留每次翻译、写作、精听、口语和表达练习；可以按模式筛选，继续上次的练习或删除不需要的记录。',
        selector: '[data-tour="english-history-filters"]',
        selectors: ['.history-filters', '.coach-modal-card'],
        placement: 'bottom'
      },
      {
        title: '打开历史会话',
        body: '点「打开」会恢复那次练习的素材、对话和草稿；当前会话会高亮标出，也可以用「删除」移除单条记录。',
        selector: '[data-tour="english-history-list"]',
        selectors: ['.history-list', '.history-filters', '.coach-modal-card'],
        placement: 'top'
      }
    ]
  },

  englishMaterial: {
    label: '英语 · 选择或生成素材',
    kicker: '英语 / 素材',
    steps: [
      {
        title: '三种素材来源',
        body: '可以从英语阅读文章里选文章、粘贴文本或上传图片识字，也可以让 Coach 按主题生成素材；顶部标签随时切换来源。',
        selector: '[data-tour="english-material-tabs"]',
        selectors: ['.material-tabs', '.coach-modal-card'],
        placement: 'bottom'
      },
      {
        title: '选择已有文章或粘贴文本',
        body: '选文章会显示词数与来源，点一下即可用作素材；粘贴文本可填写标题，支持上传图片识别成可编辑文字。',
        selector: '[data-tour="english-material-body"]',
        selectors: ['.picker-list', '.paste-form', '.coach-modal-card'],
        placement: 'top'
      },
      {
        title: '让 Coach 按需生成',
        body: '生成素材时可指定体裁、语言、难度、篇幅和用途；生成后可以继续让 Coach 调整，前一版会保留在本次会话的素材版本里。',
        selector: '[data-tour="english-material-body"]',
        selectors: ['.generate-form', '.coach-modal-card'],
        placement: 'top'
      }
    ]
  },

  englishPreferences: {
    label: '英语 · Coach 偏好',
    kicker: '英语 / 偏好',
    steps: [
      {
        title: '默认目标水平',
        body: '设置 Coach 默认使用的目标水平；开始练习时仍可临时调整，不影响已有历史记录。',
        selector: '[data-tour="english-prefs-form"]',
        selectors: ['.prefs-form', '.coach-modal-card'],
        placement: 'center'
      },
      {
        title: '个性化与学习证据',
        body: '可以关闭「参考学习记录给建议」，或关闭「保存学习证据」；关闭后 Coach 不再据此推荐，也不写入成长记录。',
        selector: '[data-tour="english-prefs-form"]',
        selectors: ['.prefs-form', '.coach-modal-card'],
        placement: 'center'
      },
      {
        title: '口语录音引导',
        body: '不想被提示录音时可开启「不主动引导录音」；你仍可主动切换到口语并点击开始录音。修改后点保存生效。',
        selector: '[data-tour="english-prefs-form"]',
        selectors: ['.prefs-form', '.coach-modal-card'],
        placement: 'center'
      }
    ]
  },

  examPlan: {
    label: '备考 · 考试计划',
    kicker: '备考 / 考试计划',
    steps: [
      {
        title: '考试抬头与倒计时',
        body: '这里汇总考试类型、日期、关联课程、范围和目标分；左侧倒计时会提醒离考试还有多久，临近时高亮。',
        selector: '[data-tour="exam-plan-hero"]',
        selectors: ['.exam-hero', '[data-tour="exam-plan"]'],
        placement: 'bottom'
      },
      {
        title: '五个备考阶段',
        body: '考点梳理、诊断测试、专项训练、限时模考、考前冲刺依次推进；点某个阶段可直接切换，页面会显示对应的下一步任务。',
        selector: '[data-tour="exam-plan-stages"]',
        selectors: ['.stages', '[data-tour="exam-plan"]'],
        placement: 'bottom'
      },
      {
        title: '范围资料与下一步',
        body: '考试范围内关联的课程资料会集中列在这里；点「改范围」调整课程与课堂，点「问 Ice」把 Ice 叫到备考页。',
        selector: '[data-tour="exam-plan-materials"]',
        selectors: ['.exam-materials', '.exam-hero', '[data-tour="exam-plan"]'],
        placement: 'bottom'
      },
      {
        title: '阶段操作与当前题组',
        body: '当前阶段的题组、考点或考前资料会在下方展开；切到练习阶段时，可以开始诊断、专项或模考，完成的作答会记入错题和掌握度。',
        selector: '[data-tour="exam-plan-body"]',
        selectors: ['.exam-hero', '[data-tour="exam-plan"]'],
        placement: 'top'
      }
    ]
  },

  examOutlineStage: {
    label: '备考 · 考点梳理',
    kicker: '备考 / 考点梳理',
    steps: [
      {
        title: '从已有积累里梳理范围',
        body: '这里汇总范围内节次、未解决的课中标记、没验证的问题、错题、薄弱知识点、笔记和资料，作为考点梳理的依据。',
        selector: '[data-tour="exam-outline-scope"]',
        selectors: ['[data-tour="exam-plan-body"] .v-list', '[data-tour="exam-plan"]'],
        placement: 'top'
      },
      {
        title: '生成、刷新或查看考点梳理',
        body: '点「梳理考点」会按当前资料自由排版生成；已有结果后可「查看考点梳理」或「刷新一版」，还能直接打开课程资料对照。',
        selector: '[data-tour="exam-outline-actions"]',
        selectors: ['.outline-actions', '[data-tour="exam-plan"]'],
        placement: 'top'
      }
    ]
  },

  examPracticeStage: {
    label: '备考 · 诊断与练习',
    kicker: '备考 / 诊断与训练',
    steps: [
      {
        title: '当前阶段题组',
        body: '诊断、专项和限时模考会围绕范围内的题目组织题组；开始前会显示题目数量，做完后可以查看批改、解析和错题。',
        selector: '[data-tour="exam-stage-practice"]',
        selectors: ['.practice-set', '[data-tour="exam-plan-body"]', '[data-tour="exam-plan"]'],
        placement: 'top'
      },
      {
        title: '继续未完成的练习',
        body: '如果有上次未完成的诊断或没交卷的模考，顶部会提示继续；每次作答都会自动保存，刷新或离开后仍能接着做。',
        selector: '[data-tour="exam-next"]',
        selectors: ['.exam-next', '[data-tour="exam-plan-stages"]'],
        placement: 'bottom'
      }
    ]
  },

  examFinalStage: {
    label: '备考 · 考前冲刺',
    kicker: '备考 / 考前冲刺',
    steps: [
      {
        title: '考前资料：清单、速记与讲义',
        body: '进入考前冲刺后可以生成考前一晚清单、当天早晨速记和完整复习讲义；有 AI 时由强推理模型撰写，没有时按已有积累本地整理。',
        selector: '[data-tour="exam-precap"]',
        selectors: ['[data-tour="exam-plan-body"]', '[data-tour="exam-plan"]'],
        placement: 'top'
      },
      {
        title: '查看、重新生成或保存',
        body: '已生成的资料点「查看」打开详情，可打印或保存；对内容有异议时点「重新生成」，新版本会保留在历史版本里。',
        selector: '[data-tour="exam-precap"]',
        selectors: ['.sheet-row', '[data-tour="exam-plan-body"]', '[data-tour="exam-plan"]'],
        placement: 'top'
      }
    ]
  },

  examSheet: {
    label: '备考 · 资料详情',
    kicker: '备考 / 资料详情',
    steps: [
      {
        title: '查看生成的考点或冲刺资料',
        body: '这里显示生成的考点梳理、考前清单或速记正文；顶部可以收起、切换历史版本或删除这份资料。',
        selector: '[data-tour="exam-sheet"]',
        selectors: ['.sheet', '[data-tour="exam-plan"]'],
        placement: 'bottom'
      },
      {
        title: '版本与关联资料',
        body: '如果重新生成过，可以在版本下拉里切回旧版；整理出的内容还可以打开对应的课程资料继续精读。',
        selector: '[data-tour="exam-sheet"]',
        selectors: ['.sheet', '[data-tour="exam-plan"]'],
        placement: 'bottom'
      }
    ]
  },

  examForm: {
    label: '备考 · 新建或编辑考试',
    kicker: '备考 / 考试表单',
    steps: [
      {
        title: '填写考试基本信息',
        body: '最少填名称、日期和关联课程即可创建；还可以补充考试类型、时间、目标分和考试范围说明，方便后续安排计划。',
        selector: '[data-tour="exam-form"]',
        selectors: ['.exam-form-panel', '.exam-card.is-form', '[data-tour="exam-add"]'],
        placement: 'bottom'
      },
      {
        title: '选择要考的课程与课堂',
        body: '选上课程后可以进一步勾选具体课堂；不选课堂时默认覆盖整门课，范围里的资料、错题和提问会被带入考点梳理。',
        selector: '[data-tour="exam-form-scope"]',
        selectors: ['.exam-form-panel .scope', '.exam-form-panel', '.exam-card.is-form'],
        placement: 'top'
      }
    ]
  },

  footprintsNotes: {
    label: '足迹 · 知识库',
    kicker: '足迹 / 知识库',
    steps: [
      {
        title: '筛选和搜索笔记',
        body: '知识库保存确认过的笔记、摘录与长期记忆；可以按层级（小结 / 知识）、课程或关键词筛选，也可以新建知识点。',
        selector: '[data-tour="notes-toolbar"]',
        selectors: ['.notes-list .toolbar', '.notes-pane .toolbar', '[data-tour="footprints-page"]'],
        placement: 'bottom'
      },
      {
        title: '待确认的补充与导出',
        body: '从每日小结里提出的补充会先放在待确认区，你确认后才写入知识库；还支持把全部笔记导出为 Markdown 文件夹，方便用 Obsidian 打开。',
        selector: '[data-tour="notes-proposals"]',
        selectors: ['.proposals', '.notes-list .v-section', '[data-tour="footprints-page"]'],
        placement: 'top'
      }
    ]
  },

  noteEditor: {
    label: '知识库 · 笔记详情',
    kicker: '知识库 / 笔记详情',
    steps: [
      {
        title: '阅读或编辑笔记',
        body: '笔记详情显示标题和正文，支持 Markdown 与 LaTeX；点「编辑」可修改标题和正文，右侧实时预览排版。',
        selector: '[data-tour="note-editor-head"]',
        selectors: ['.note-view .note-head', '.note-view'],
        placement: 'bottom'
      },
      {
        title: '关联与返回',
        body: '笔记可以关联相关知识点，也会显示来源和返回入口；从备考梳理打开时会回到原来的考点页。',
        selector: '[data-tour="note-editor-body"]',
        selectors: ['.note-view .note-body', '.note-view'],
        placement: 'top'
      }
    ]
  },

  footprintsInsights: {
    label: '足迹 · 盲区洞察',
    kicker: '足迹 / 成长',
    steps: [
      {
        title: '盲区与学习过程洞察',
        body: '洞察只根据真实问答、练习和复习记录生成，显示反复卡住的知识点、容易混淆的地方和近期学习变化；数据不足时不会凭空下结论。',
        selector: '[data-tour="insights-list"]',
        selectors: ['.insights-list .v-section', '.insights-list', '[data-tour="footprints-page"]'],
        placement: 'top'
      },
      {
        title: '把建议变成下一步',
        body: '每条洞察都可以回到对应课程、问题或设置；如果希望 AI 更了解你的学习过程，可以在设置里调整相关开关。',
        selector: '[data-tour="insights-list"]',
        selectors: ['.insight', '.insights-list', '[data-tour="footprints-growth"]'],
        placement: 'top'
      }
    ]
  },

  footprintsMemory: {
    label: '足迹 · 学习记忆',
    kicker: '足迹 / 学习记忆',
    steps: [
      {
        title: '记忆中心',
        body: '这里管理 AI 长期使用的学习记忆：知道你的目标、习惯、薄弱点和偏好；可以开启或关闭，也能新增、编辑、锁定、删除或确认候选记忆。',
        selector: '[data-tour="footprints-memory"]',
        selectors: ['.memory-center', '[data-tour="footprints-page"]'],
        placement: 'bottom'
      },
      {
        title: '筛选、冲突与归档',
        body: '可按课程或关键词查找记忆，处理 AI 提出的候选与冲突；被替换或过期的记忆会归档，不会直接消失。',
        selector: '[data-tour="footprints-memory"]',
        selectors: ['.memory-center', '[data-tour="footprints-growth"]'],
        placement: 'top'
      }
    ]
  },

  footprintsTimeline: {
    label: '足迹 · 时间线',
    kicker: '足迹 / 时间线',
    steps: [
      {
        title: '按时间回看学习足迹',
        body: '时间线把阅读、摘录、复习、测验、课堂和计划动态按日期串起来；可以筛选事件类型和课程，找到某一天具体做了什么。',
        selector: '[data-tour="timeline-filter"]',
        selectors: ['.timeline-page .filter-bar', '.page .filter-bar'],
        placement: 'bottom'
      },
      {
        title: '事件分组与跳转',
        body: '事件按天分组，每条会显示类型、标题和关联信息；点击可以回到对应文章、课堂、闪卡或课程。',
        selector: '[data-tour="timeline-groups"]',
        selectors: ['.timeline-groups', '.day-group', '.empty-state'],
        placement: 'top'
      }
    ]
  },

  footprintsStats: {
    label: '足迹 · 学习数据',
    kicker: '足迹 / 学习数据',
    steps: [
      {
        title: '核心学情指标',
        body: '学习数据汇总活跃课程、平均掌握度、练习正确率、错题分布与连续学习等核心指标；可在近 7 / 30 / 90 天之间切换。',
        selector: '[data-tour="stats-kpi"]',
        selectors: ['.analytics-page .kpi-grid', '.kpi-grid'],
        placement: 'bottom'
      },
      {
        title: '课程掌握度与「更多数据」',
        body: '上方按课程列出掌握度和薄弱点；每日学习趋势与学习周报安静收在「更多数据」折叠区里，点开即可查看。',
        selector: '[data-tour="stats-more"]',
        selectors: ['.analytics-page .section-card', '.section-card'],
        placement: 'top'
      },
      {
        title: '一键生成学习周报',
        body: '展开「更多数据」后，周报会总结这段时间的投入、产出和下一步建议，可选择本地规则或 AI 深度总结并指定课程；生成后可以复制或保存。',
        selector: '.analytics-page .report-card',
        selectors: ['[data-tour="stats-more"]', '.analytics-page'],
        placement: 'top'
      }
    ]
  },

  settingsAppearance: {
    label: '设置 · 外观',
    kicker: '设置 / 外观',
    steps: [
      {
        title: '学习空间风格：画境书房与晴空极简',
        body: '在「学习空间风格」里可以在「画境书房」与「晴空极简」之间随时切换，界面、启动动画与功能导览会一并生效；切换只影响外观，不影响任何学习数据。',
        selector: '[data-tour="settings-skin"]',
        selectors: ['.skin-setting-grid', '[data-tour="settings-appearance"]'],
        placement: 'bottom'
      },
      {
        title: '外观配色、称呼与问候',
        body: '为外观配色选择跟随系统、明亮或深色主题；上方还能设置怎么称呼你，以及是否用 AI 生成首页问候。',
        selector: '[data-tour="settings-theme"]',
        selectors: ['.settings-card .theme-grid', '[data-tour="settings-appearance"]'],
        placement: 'bottom'
      },
      {
        title: '窗口与界面缩放',
        body: '桌面端可拖动滑块或按 Ctrl + 滚轮无级缩放界面，适配 Windows 125% / 150% 等显示比例；还能一键恢复 100% 或重新适配当前屏幕。',
        selector: '[data-tour="settings-zoom"]',
        selectors: ['.zoom-row', '[data-tour="settings-appearance"]'],
        placement: 'bottom'
      }
    ]
  },

  settingsReading: {
    label: '设置 · 阅读与语音',
    kicker: '设置 / 阅读与语音',
    steps: [
      {
        title: '阅读偏好：字号与纸张底色',
        body: '在「阅读偏好」里从五档字号中选择正文大小，并切换晴空、羊皮纸或墨黑三种纸张底色；修改后下次进入阅读器生效，正文与课件都会沿用。',
        selector: '[data-tour="settings-reading-prefs"]',
        selectors: ['[data-tour="settings-reading"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '语音朗读与语音输入',
        body: '这里选择朗读音色、语速和语音输入相关选项；音色和模型安装后可在本机离线使用，也可以试听后再决定。',
        selector: '[data-tour="settings-voice"]',
        selectors: ['[data-tour="settings-reading"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '伴学与回忆',
        body: '控制阅读、课堂和备考的伴学栏与适时提示是否默认开启；关闭后仍可随时手动展开伴学或发起「试着回忆 / 考考我」，你收起过的侧栏会继续保持收起。',
        selector: '[data-tour="settings-companion"]',
        selectors: ['[data-tour="settings-reading"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '网页导入与说明',
        body: '桌面安装版在这里提供「去书架网页导入」入口：到书架粘贴网页或文件链接即可由本机读取；旧版浏览器版仍可用下面的小书签。',
        selector: '[data-tour="settings-bookmarklet"]',
        selectors: ['#bookmarklet-section', '[data-tour="settings-reading"]'],
        placement: 'bottom'
      }
    ]
  },

  settingsBookmarklet: {
    label: '设置 · 网页导入说明',
    kicker: '设置 / 网页导入',
    steps: [
      {
        title: '桌面端网页导入入口',
        body: '桌面安装版点「去书架网页导入」，在书架粘贴网页或文件链接即可由本机读取后放进书架（支持网页正文、PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown）。遇到需要登录或付费的网页，复制正文粘贴到书架的文本导入框即可。',
        selector: '[data-tour="settings-bookmarklet"]',
        selectors: ['#bookmarklet-section', '[data-tour="settings-reading"]'],
        placement: 'bottom'
      },
      {
        title: '旧版小书签与书签没有反应时',
        body: '旧版浏览器版仍可把「导入 Learning OS」拖到书签栏或复制脚本；部分网站会阻止脚本跨窗口发送，这时回到桌面版直接用网页链接导入，或复制正文到书架粘贴即可。',
        selector: '[data-tour="settings-bookmarklet"]',
        selectors: ['#bookmarklet-section', '[data-tour="settings-reading"]'],
        placement: 'top'
      }
    ]
  },

  settingsAi: {
    label: '设置 · AI 服务',
    kicker: '设置 / AI',
    steps: [
      {
        title: '用账号登录或自己填 API Key',
        body: '可以直接「用账号登录」已支持的账号服务，登录后就能用，不用自己找密钥；也可以展开「自己填 API Key」配置服务商、接口地址、密钥和默认模型。不配置也能使用本地查词、朗读和离线功能。',
        selector: '[data-tour="settings-ai-setup"]',
        selectors: ['[data-tour="settings-ai"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '本地功能包',
        body: '语义检索、语音转写和发音评分等小模型只在你点「安装」时按需下载；装好后断网可用，数据不会上传。',
        selector: '[data-tour="settings-local-models"]',
        selectors: ['[data-tour="settings-local"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '高级设置：模型档位与应用',
        body: '展开下方「高级」后，模型档位决定对话、翻译、出题等任务分别使用哪个模型；也可以单独调整每个 AI 功能的首选服务商。',
        selector: '[data-tour="settings-model-tiers"]',
        selectors: ['[data-tour="settings-ai"] details.advanced > summary', '[data-tour="settings-local"]'],
        placement: 'bottom'
      },
      {
        title: '多服务商优先级与用量',
        body: '在「高级」里添加多个服务商后可以设置调用优先级和回退策略，查看各模型的 Token / 费用统计；连不上时会按你的顺序尝试下一个。',
        selector: '[data-tour="settings-providers"]',
        selectors: ['[data-tour="settings-ai"] details.advanced > summary', '[data-tour="settings-local"]'],
        placement: 'bottom'
      },
      {
        title: '预算与预警',
        body: '在「高级」里可以设置每月 Token 或费用预算以及预警阈值，达到阈值时在消息提醒里提示，避免无意中超支。',
        selector: '[data-tour="settings-budget"]',
        selectors: ['[data-tour="settings-ai"] details.advanced > summary', '[data-tour="settings-local"]'],
        placement: 'bottom'
      }
    ]
  },

  settingsBackup: {
    label: '设置 · 数据与更新',
    kicker: '设置 / 数据',
    steps: [
      {
        title: '应用更新与离线词典',
        body: '桌面端可以设置启动时自动检查更新、查看当前版本并手动「检查更新」；离线词典与首屏资源已内置，不需要另外下载。',
        selector: '[data-tour="settings-update"]',
        selectors: ['[data-tour="settings-backup"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '局域网伴侣与账户同步',
        body: '数据分区顶部是「局域网伴侣（Android 平板 / 手机同步）」：开启后可与手机、平板通过 Wi-Fi、USB 或内置 P2P 同步轻量学习数据，大文件按需手动勾选；下方显示当前账户与同步状态。不登录也能完整使用本地功能，数据默认保存在这台电脑。',
        selector: '[data-tour="settings-account"]',
        selectors: ['[data-tour="settings-backup"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '本地备份、恢复与保留策略',
        body: '可导出一份包含主要数据的本地备份，也能从备份文件恢复；还可以设置保留策略并查看本地快照，恢复前会提示影响范围。',
        selector: '[data-tour="settings-backup"]',
        selectors: ['#backup-section', '.settings-card'],
        placement: 'top'
      }
    ]
  },

  settingsTrash: {
    label: '设置 · 回收站',
    kicker: '设置 / 回收站',
    steps: [
      {
        title: '30 天误删保护',
        body: '删除的资料、课程、闪卡、任务、错题和笔记会先进入回收站；统计栏显示总数和即将到期的项目。',
        selector: '[data-tour="settings-trash"]',
        selectors: ['#trash-section', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '按类型筛选、还原或彻底删除',
        body: '可以按数据类型筛选，单条还原或彻底删除；清空当前分类或整个回收站前会再次确认，彻底删除后不可恢复。',
        selector: '[data-tour="settings-trash-list"]',
        selectors: ['.trash-list', '.trash-stats-bar', '[data-tour="settings-trash"]'],
        placement: 'top'
      }
    ]
  },

  iceAppearance: {
    label: 'Ice 形象',
    kicker: '个人学习管家 / 装扮',
    steps: [
      {
        title: 'Ice 的桌宠开关与形象管理',
        body: '桌面端可随时手动开启或隐藏桌面陪伴形象；隐藏桌宠后，导航栏会出现「呼出 Ice」按钮，对话与工具能力照常可用。',
        selector: '[data-tour="ice-visibility"]',
        selectors: ['[data-ice-visibility-toggle]', '[data-tour="ice-head"]'],
        placement: 'bottom'
      },
      {
        title: '实时换装预览舞台',
        body: '点击衣橱里的装扮后，小冰会在舞台上立刻换装并演绎一小段专属出场动作，方便直观预览整体效果。',
        selector: '[data-tour="ice-stage"]',
        selectors: ['.preview-stage'],
        placement: 'right'
      },
      {
        title: '五套本机装扮随心切换',
        body: '云朵奶娃、小熊冰、企鹅冰、樱花冰与太空冰都保存在本机，随时点击即刻生效，重启后自动记住你的选择。',
        selector: '[data-tour="ice-wardrobe"]',
        selectors: ['.skins-grid', '.wardrobe-section'],
        placement: 'left'
      },
      {
        title: '阅读与英语场景自动换装',
        body: '进入课程、阅读或精读空间时，Ice 会临时换上阅读装；进入英语空间时换上英语伴练装并做专属动作。离开后自动恢复你自选的装扮，不会覆盖个人偏好。',
        selector: '[data-tour="ice-stage"]',
        selectors: ['[data-tour="ice-wardrobe"]', '.wardrobe-section'],
        placement: 'right'
      },
      {
        title: '无级调节桌面显示大小',
        body: '桌面端可拖动滑块或按住 Ctrl + 滚轮线性缩放桌宠大小，随时点「重置」回到 100% 默认比例。',
        selector: '[data-tour="ice-scale"]',
        selectors: ['.scale-row', '.wardrobe-section'],
        placement: 'top'
      }
    ]
  },

  settingsAbout: {
    label: '设置 · 关于',
    kicker: '设置 / 关于',
    steps: [
      {
        title: '版本、许可与项目说明',
        body: '「关于」显示当前版本、更新日志、开源许可与官网 / 备案信息，也可以查看隐私原则；所有学习数据默认留在本机。',
        selector: '[data-tour="settings-about-card"]',
        selectors: ['[data-tour="settings-about"]', '.settings-card'],
        placement: 'bottom'
      },
      {
        title: '重播新人引导与功能动画',
        body: '需要重新体验时，可以重播新人引导，或重置并重播整套功能动画导览；重置只清理导览进度，不会删除学习数据。',
        selector: '[data-tour="settings-replay"]',
        selectors: ['.replay-guide-card', '[data-tour="settings-about"]'],
        placement: 'top'
      }
    ]
  }
} as const satisfies Record<string, TourDef>;

export type Feature = keyof typeof TOURS;

/**
 * Classic ("晴空极简") tour copy overrides — strictly bound to the classic skin so users
 * who pick classic see the sky-stage home description and classic tour tone.
 */
export const CLASSIC_TOURS: Partial<Record<Feature, TourDef>> = {
  home: {
    label: '主页特色与全局功能',
    kicker: '更新后的第一站',
    steps: [
      {
        title: '欢迎回来，先看这一版怎么用',
        body: 'Learning OS 把「读、学、练、复、问」收在同一处。接下来会依次点亮首页特色入口和全局工具，卡片可手动切换，点「自动演示」才会自动翻页；你随时可以暂停、回看或跳过。',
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
      ...TOURS.home.steps.slice(2, 4),
      {
        title: '六个空间：一条完整学习路径',
        body: '课程放课堂、资料与学习规划；阅读是独立的书架与学习浏览器；英语是 Coach 与词本；备考把范围串成冲刺路线；足迹回看问题、知识库和成长；今天始终是入口。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav'],
        placement: 'right'
      },
      ...TOURS.home.steps.slice(5, 8),
      {
        title: '消息与设置：提醒、任务、主题、AI、备份都在这里',
        body: '消息提醒会汇总复习到期、任务截止、考试倒计时和预算预警，并可在「任务」分区查看 Ice 后台计划与可续做任务；设置里可以切换主题与空间风格、调整缩放、配置 AI 服务商与预算、安装本地功能包、管理局域网伴侣、备份和恢复数据。',
        selector: '[data-tour="global-utilities"]',
        selectors: ['.utilities', '.tool-pill'],
        placement: 'bottom'
      },
      {
        title: '阅读工作台：文章、浏览器、问答同屏',
        body: '打开任意文章后，工具栏可切换单栏 / 双栏 / 三栏，自由拖拽调宽、左右交换；学习浏览器支持地址栏与常用站点，并能把 B 站或 YouTube 的视频字幕提取成文字、让 AI 总结后保存到阅读空间；右下角「用这篇练」还能把文章送进英语翻译、精听、跟读或写作。想重看某页导览时，点页面上的「怎么用」即可。',
        selector: '[data-tour="global-nav"]',
        selectors: ['.side-nav a[href="#/reading"]'],
        placement: 'right',
        tip: '下一步：随便打开一篇文章，页内会演示完整工作台。'
      }
    ]
  }
};

export function getTour(id: Feature, skin: UiSkinId = 'atlas'): TourDef {
  if (skin === 'classic' && CLASSIC_TOURS[id]) {
    return CLASSIC_TOURS[id] as TourDef;
  }
  return TOURS[id] as TourDef;
}
