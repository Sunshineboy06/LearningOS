# 第二轮交叉验收 · Codex（功能验收通过）

## 最终结论

|项目|验收结论|
|---|---|
|B5、B6、C1、C2、C3|通过|
|D1、D2、F1、F2、F3、F4、L1、L2、L4 界面|通过，退回问题均已重验关闭|
|D1、D2、F3 底层|[DeepSeek 独立验收通过](round2-acceptance-DeepSeek.md)|

交付证据有缺口。[界面执行报告](round2-DeepSeek.md)说明 D1、D2、F2、F3、L2 未留改前截图，L4 未留改前的数值表。现有改后截图、实测数据和断言支持功能结论，无法追补原现场，不以重建旧界面替代。L2 两方均在真实窗口实测，9333 未监听，采用原生驱动。参见[专注](round2-DeepSeek/l2-desktop-focus.png)、[顶边浮出](round2-DeepSeek/l2-desktop-reveal.png)、[退出](round2-DeepSeek/l2-desktop-exit-focus.png)。以下按验收先后保留记录，早期退回以复验结论为准。

## 上一轮协调者交付

2026-12-18 使用隔离 Vite，LO_GATEWAY_PORT 和 LO_DATA_PORT 均为 9，Chromium 独立上下文，宽度 1440、375，高度 900。每次使用新子域名，拦截网关、数据代理与外部请求，仅放行本地测试源和回环假 AI。网关实收 0 次。每例清除该源所有站点存储并关闭上下文，服务已关闭。以下用断言和实测数据留证。未修改界面。

- B5 通过。验收协调者收尾版本。首次桌面冷启动超时，增加等待后在 settings1440x1797531224924-test.localhost:5174 和 settings375x1797531261611-test.localhost:5174 复测。四组为 AI、阅读与语音、数据、外观。账号默认收起，点「选择账号」展开至第 4 项 CodeArts，下有自己填 API Key。点高级后顺序为模型分工、多服务商优先级、AI Token 预算与费用估算、统计范围、AI 用量与性能统计。逐一打开 ?focus=ai/reading/appearance 和 account/bookmarklet/local/backup/trash，前三项选中相应主组，后五项对应区块顶部坐标桌面为 8、539、235、102、685，手机为 29、437、24、0、566。未登录。
- B6 通过。stats1440x1797531139611-test.localhost:5174、stats375x1797531152407-test.localhost:5174。旧 analytics 可见趋势、各课程掌握度、周报和生成按钮。时间线点学习数据、Ctrl+K 输入学习数据回车，落到 #/footprints?tab=stats。AI 用量在设置高级。初测直接输入旧地址时地址栏未改写，属 F1，留给执行方。
- C1 通过。全新源依次跑三条路，示例进入 /read/<id>，建课进入 /spaces/<id>?tab=materials，设置考试日期 2027-01-09 后进入 /exam/<id>。每条路径结束对话框数量 0。另从非首页分别创建课程、导入正文、配置假 AI 后回首页重载，两个宽度共六例均无引导，lo.onboarding.done 为 true。
- C2 通过。点击以后再说、考试路径按 Esc 均保留所选落点。进入选课后连按 Esc 依次回到选择、跳到 AI、退出回首页，无额外课程。选择前配置假 AI，点读英文直接进入阅读器。
- C3 通过。lo.onboarding 实测 done=true，path 分别为 read、course、exam，跳过时无 path。读英文后配置本地假 AI 并重载首页，两个宽度均在 /v1/chat/completions 最后一条消息中捕获 "direction":"读英文材料"。首轮同源测试未捕获，改用 127.0.0.1:5174/v1 假服务复测取证。

## 第二轮

按工作区逐项实测，后续复测结论覆盖同项的早期记录。D2 桌面排版和界面测试已修正并复验通过，已核对 DeepSeek 最终交付。

### F1、F4 功能复验

- F1 通过（当前工作区）。legacy1440x1797531542733 与 legacy375x1797531560515 两新源。直开旧 analytics 得到 #/footprints?tab=stats 和周报，书架进入旧链接后 history.length 只增加 1，后退一次即回书架。此前的地址问题已消失。
- F4 通过（当前工作区）。shelf1440x1797531554307 与 shelf375x1797531562623 两新源。在示例文章写入 0、0.4、1 三种进度并重载，底部唯一按钮依次为开始阅读、继续阅读、再读一遍。三种状态均有一张词条卡，resume-card 均为 0，手机内容宽度 360，页面连续无额外空卡。点继续阅读后两端地址均带 ?page=3，与测试写入值一致。无 AI 和网关请求。
- 待 DeepSeek 正式交付时再查改前改后截图及有无后续变动。

### L1、L4 工作区实测

- L1 动效及交互通过。motion1440x1797531627686、motion375x1797531652656。发现页减少动效下 10 个静态词，animationName=none。恢复后动画名含 floating-word-rise。模拟 document.hidden 和 visibilitychange，playState=paused。两端浅色光圈 RGB 分量约 0.93/0.95/0.98，透明度 0.70，深色主题约 0.94/0.96/0.98，透明度 0.08。背景 pointer-events=none，水平筛选和分类按钮均可点。词本、复习、练页面各 0 个背景，书架 1 个。待最终入口包对比。
- L4 测量通过。titles1440x1797531642765、titles375x1797531658866。下表单位 px，依次为 h1 顶部 / 字号 / 行高。课程详情使用新建的测量课。

|页面|1440|375|
|---|---|---|
|课程、课程详情、词本、练、备考、足迹问题、知识库、成长、检索、设置|80 / 40 / 46|117 / 28 / 32.2|
|书架|80 / 40 / 46|119.90625 / 28 / 32.2|
|今天天空卡（排除）|100.58 / 42 / 54.6|117 / 30 / 39|

同层级极差为 0 与 2.91，手机各页文档宽度 360。待查执行方交付截图。

### F2 不通过，退回 DeepSeek

- f21440x1797531731133 与 f2375x1797531744825 两测试源。未配 AI，书架打开示例后 Ctrl+J，阅读器提示已包含用账号登录和自己填 API Key，点去设置落 #/settings?tab=ai。成长的学习数据中点 AI 深度总结，再点去设置，也到同一地址。0 网关请求。
- 仍需修正 WordCard.svelte 语境释义区域。未配置 AI，阅读器点词，检查 .ai-setup-link。当前文案「还没配好 AI · 去设置后可以看这个词在句中的意思」，没有账号登录与自填 API Key 两种方案，按钮也不是统一的「去设置」。请保留功能说明，使用第 3 节统一提示和按钮。ExerciseCard.svelte 提交错误对 no-key 仍透传 err.message，请一并检查无配置路径。修后在本报告重验。

### D1 界面功能通过

六个全新测试源 exercise0、exercise1、exercise2 × 1440/375。无阅读历史时切换写作、汉译英、精听，文章来源卡数量 0。用公开接口导入 Campus Life、记录阅读进度 55%、收藏 curiosity 和 variation。无 AI、无缓存时写作与翻译均有原因和题库内容。按 R9 的 pairs 写入指定原句缓存后，未配置 AI 也显示「段落译文缓存 · 不调 AI」，文本框正好是缓存测试译文。配置本地假 AI 后作文题列出上述两个词，汉译英显示「好奇心促使学生探究变化。」。填写答案实际点批改，参考区与请求均为 Curiosity encourages students to study variation.。精听选择框值等于文章 ID，显示上次第 2 段和从读到的位置开始。总计六次假服务请求，均来自配置了 AI 的两个源，未访问网关。

### D2 界面功能通过

reader1440x1797531906439、exam1440x1797531924817、reader375x1797531933044、exam375x1797531941576。全新示例阅读与新建课程甲的期末考试，Ctrl+J 输入「如何理解独立性？」。本机 SSE 故意延迟 1.3 秒，首段出现时 answer-actions 数为 0。结束后点存进知识库、标记为没懂，额外 AI 调用数 0。重载重开面板，已存入与撤销状态都在。点已存入 · 查看，定位到带 note 参数的正确笔记，查询 raw 数量为 1。阅读器有 chat、article 两项来源，考试只有 chat 且关联课程甲。首页摘要和足迹问题的知识卡点均包含原问题。回面板撤销后首页候选 0。

手机阅读器和伴学按钮区分别宽 312、294，scrollWidth 等于 clientWidth，初始、已存及重载后三个按钮的顶部坐标分别相等。桌面窄侧面板同时已存和已标后第三个按钮换到下一行，未溢出，记录供界面方优化。

### F2 复验通过、F3 通过、L2 浏览器通过

- F2 修后 word1440x1797531962353、word375x1797531980766 打开书架示例，按第一段首个英文词范围定位并点击，词卡显示「还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后可以看这个词在句中的意思。」另有去设置按钮，点击到 #/settings?tab=ai。复核 ExerciseCard 的 no-key 分支已统一，其他列明文件按文案和跳转静态核查。此前不通过项关闭。
- F3 在 filter1440x1797531975846、filter375x1797531983691 中建甲乙两门课，各一条洞察和已验证问题。实际选择按课程筛选，甲仅显示洞察甲和成长甲，乙同理，全部课程恢复两条洞察与两条故事。没有调用 AI。
- L2 浏览器回归。两宽度进入阅读器点击专注按钮，确认 immersive 状态，移至顶部 y=3，标题栏节点为 0，Esc 后 immersive 节点数 0。桌面另测。

### D2 排版退回 DeepSeek，L1 入口通过

D2 功能和手机均通过，但第 2 节另明确要求三个按钮在一行。桌面端 1440 默认宽度，阅读器保存后标记没懂，三个按钮的 y 为 429/429/460，考试为 388/388/420，重载依旧。请对桌面窄面板也收紧间距，修后重验。

L1 构建核对。floating-word 实现只出现在 FloatingWordsBackdrop-uKamDJCU.js，引用位于 LibraryView、SitesView，未打入入口。全项目入口 121.90 kB，含其他变动，比策划书基线多 0.89 kB。

### L2 真实桌面功能通过，驱动方式有差异

- 使用 npx.cmd --no-install tauri build --no-bundle 的 release 程序。每次独立临时目录，APPDATA、LOCALAPPDATA、USERPROFILE、HOME、WEBVIEW2_USER_DATA_FOLDER 和 dataDir 均隔离，端口 5191、5190。WebView2 参数含 --remote-debugging-port=9333，实际只监听数据和网关端口，CDP 无法连接。Windows 原生 UI Automation 及 Win32 仅操作本次启动的窗口，未连接已安装的进程。WebView2 日志显示启动探测由 CSP 在发送前拒绝，另设回环拒绝代理。未修改安全策略。测试程序退出，临时目录删除，三端口均无监听。
- PID 57012，窗口内示例文章。正常标题栏 y=321，点击专注后最小化按钮 y=281、IsOffscreen=True，移至顶边约 5 物理像素后 y=321、False。离开 610 ms 可见、再等 670 ms 收起。将键盘焦点放到最小化后浮出，Tab 到最大化，Esc 恢复普通标题栏和阅读工具。专注时再浮出并拖动，原生窗口左上从 (320,320) 到 (356,344)。依次操作最大化、向下还原，IsZoomed=True/False。最小化后 IsIconic=True，恢复、顶边唤出后点关闭，WaitForExit=True。玻璃效果与顶部空间另查样式和状态绑定。

### D1、F1、F4、L4 后续复测通过

- picker1440x1797532543932 与 picker375x1797532555112。顺序读六篇，精听换文菜单只列 Foxtrot、Echo、Delta、Gamma、Beta，选择第 3 项后标题为 Delta，卡片 clientWidth=scrollWidth，分别为 774 和 322。
- F1、F4 在书架更新后两宽度复测，后退、三态和第 3 页落点结论不变。L4 重新测量（titles1440x1797532578084、titles375x1797532597026），书架手机顶部已变为 117，各页同层标题极差均为 0。对每个标题文字区域用 elementFromPoint 采样，没有被其他元素遮挡。两次复测均无 AI 或网关请求。
- L2 样式补查。App 的 has-titlebar.focus-titlebar-hidden 将 padding-top 设为 0；DesktopTitlebar 在专注浮出时使用半透明背景、14px 模糊和饱和度调整。

### 联调检查待修

02:37 新增 src/components/footprints/InsightsPane.test.ts 后 npm run check 报两处 never[]，第 48、51 行向 mockResolvedValue 传入了对象。请 DeepSeek 补充 mock 返回类型，修后再做三项检查。

D1 在 WritingPane 更新后按原方案重跑 6 个新源，通过。F3 在 filter1440x1797532703021、filter375x1797532714489 重验，筛选甲、乙、全部后分别对应 2、2、4 个结果，网关和 AI 请求均为 0。

### D2 桌面与手机排版复验通过

02:44 改用容器宽度后在 reader1440x1797533052830、exam1440x1797533069351、reader375x1797533077499、exam375x1797533085678 四个新源重跑上述全流程。按钮区宽度仍分别为 331、330、312、294，均无横向溢出。保存并标记后，三个按钮的 y 各组分别全为 429、388、556、612。刷新后分别全为 275、257、402、481。流式期间操作数 0，新增笔记均只一条，来源、课程、撤销状态正确，额外 AI 调用 0。退回项关闭。

### F3 测试类型复验通过

02:44 修正 mock 后 npm run check 为 0 errors and 0 warnings，npm test 93 个文件 814 项全部通过，npm run build 入口 121.89 kB gzip。此前两处类型错误已关闭。

### 对 DeepSeek 02:47 阶段报告的反馈

F2、D2、InsightsPane.test.ts 的修复均已复验通过。当前截图目录已有 F1、F4、L1、L4 前后示例。抽看 l4-after-375-space-detail.png、f4-after-375-top.png、d2-after-375-reader-saved-marked.png，显示和测量一致。请在最终报告补齐 D1 缺 AI、切换下拉、退回题库和 D2 修后截图，注明 L2 桌面隔离与证据；其余项改前截图如确无留存请说明，不能用真实用户数据或模拟旧版本代替。阶段报告中 D3 疑为 F3 笔误。等待底层独立验收。

### 03:03 截图补查

[文章下拉](round2-DeepSeek/d1-after-1440-article-menu.png)、[回题库](round2-DeepSeek/d1-after-1440-bank.png)、[未配 AI 写作](round2-DeepSeek/d1-after-1440-writing-noai.png)、[未配 AI 汉译英](round2-DeepSeek/d1-after-1440-translate-noai.png) 均已交付。下拉图中固定假 AI 使用与本地收藏不同的示例词，详见底层执行报告。核对新[桌面问答图](round2-DeepSeek/d2-after-1440-reader-saved-marked.png)中默认、已存入及已标记按钮均同排，和独立复测一致。
