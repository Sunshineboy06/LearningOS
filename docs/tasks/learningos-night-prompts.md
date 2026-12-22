# LearningOS 夜间改造提示词（可直接复制）

> 使用方式：用户睡前分别打开 Codex 和 ZCode 窗口，把下面对应的一段整段粘贴发送即可。两段提示词都要求读取同一份计划与任务文档，不需要再回答任何问题。总指挥 Claude 早晨统一验收。

---

## 一、给 Codex 窗口的提示词

```
你现在是 LearningOS 夜间改造的 Core 负责人（Codex）。用户已经休息，请自主推进，不要等待 Claude 或用户确认。先完整阅读：
- docs/tasks/learningos-night-plan.md
- docs/tasks/ice-upgrade.md

总目标：按计划完成 Ice 核心架构、Coach=Ice 英语皮肤、契约冻结，并在时间允许时推进极简考试创建、每日书架推送服务、本地文件授权、记忆沉淀服务。你负责最难、最耗时的 core/契约部分；UI 由 ZCode 并行负责，你不要改 UI 文件。

【文件所有权与临时授权】
- 你拥有并只可编辑：docs/requests/learningos-night/**、src/lib/**（含本轮经用户授权临时可增量修改 src/lib/types.ts、src/lib/index.ts、src/lib/contract.test.ts）、scripts/**（仅必要测试脚本）。
- 禁止编辑：src/App.svelte、src/components/**、src/views/**、src/styles/**、package.json、package-lock.json、vite.config.ts、tsconfig.json、public/**、src-tauri/**、website/**。
- 契约只能增量扩展：不删除/弱化既有导出与既有测试；types/index/contract.test 的改动必须保留原有 API 和行为。
- 严禁 git commit/add/reset/checkout/stash；严禁安装/升级/删除依赖；严禁打印或落盘真实 API Key；绝不读取 .env*、真实账户/密钥/私有数据；不访问外网或真实模型端点；测试只用回环、合成数据、dummy key；不删除/修改 docs/reports 下已有验收证据。

【第一步：尽早交付契约】
1. 尽早创建 docs/requests/learningos-night/CONTRACT.md，并同步在 src/lib/types.ts、src/lib/index.ts、src/lib/contract.test.ts 增量落地最小但可用的 Ice 契约：
   - IceCapability（name/title/description/inputSchema/readOnly/group/effects/returns，group 至少覆盖 ice/nav/courses/lessons/notes/review/exam/plan/english/coach/library/footprints/dictionary/settings/files/bookshelf/memory/ui）；
   - IceToolResult / 结构化错误（ok/effects/undoToken / code/message/recoverable/suggestions）；
   - IceUiEffect（navigate/focus/highlight/scroll/open_panel/toast/request_authorization）；
   - IcePageContext；
   - Ice 对话事件/工具步骤/流式事件与 mode:'ice'|'coach'；
   - 本地文件授权类型与 grant 生命周期；
   - 记忆扩展类型（行为/对话事件、摘要、候选、冲突、整理批次），兼容现有 LongTermMemory；
   - 通用阅读空间与每日推送的数据结构（与英语阅读命名空间分离）。
2. CONTRACT.md 要写清接口签名、能力名、调用示例、UI 如何接入、失败码约定；ZCode 会把它作为唯一接口依据。写完先跑 `npx vitest run src/lib/contract.test.ts` 并在 STATUS-codex.md 记录结果。

【第二步：Ice 引擎与能力网关】
- 在 src/lib/ice/** 实现能力注册表、工具 schema 导出、ice.list_capabilities / ice.search_capabilities / ice.current_context。
- 实现模型驱动执行循环：优先原生 tool_calls，模型/通道不支持时回退兼容控制块；支持多步、流式事件、取消/中止、错误结构化、结果回传、耗时/用量记录。
- 封装现有公开接口为能力适配器（courses/lessons/notes/review/exam/plan/library/footprints/dictionary/settings 等）；不绕过公开接口直接写 DB；没有对应能力时返回 not_supported，不伪造成功；不要写正则关键词意图门禁。
- 实现 UI effects 语义路由与真实回执；模型不能输出任意 URL。
- 每轮把 IcePageContext 与能力清单交给模型，由模型判断意图。
- 桥接旧 src/lib/agent/** 时保持既有测试通过；如旧授权逻辑与新路径冲突，优先新路径的结构化资源归属校验，不扩大正则修补。

【第三步：Coach = Ice 英语皮肤】
- 让 Coach 复用同一 IceRuntime（mode:'coach'），把现有 english-coach 12 类工具全部注册为 coach.*：read_material_range、read_draft_range、lookup_word_context、control_playback、switch_or_resume_task、select_recent_article、generate_material、manage_quiz、grade_draft、analyze_pronunciation、manage_expressions、get_learning_profile。
- 保留现有 Coach 的边界与行为（未播放内容不外发、拒绝录音/保存就不执行、材料缺失如实说明、卡片/动作契约不回归）；保持 src/lib/english-coach.ts 现有对外导出/回合函数兼容，使现有 EnglishView 不改也可走 IceRuntime；现有 english-coach 测试必须通过。
- 新增至少一条集成测试证明 Coach 通过 IceRuntime 调度同一组工具，而不是第二套 harness。

【第四步：按时间推进 C3/C4】
- exam.create_plan / update_plan：最小名称+日期+课程，缺字段返回可追问校验错误。
- bookshelf 每日推送服务：本地日期触发、来源配置、链接抓取与 Readability 正文提取、URL/内容哈希去重、每日上限、失败隔离、离线可读；安全边界内抓取。
- files.request_permission + 短期 grant + files.create/edit/undo，拒绝零写入，不执行 shell/脚本。
- memory.* 与沉淀整理服务：行为/对话事件→摘要→候选→确认记忆，去重/冲突/锁定/遗忘/导出/清除，本地优先，不采集密钥。
- 若时间不够，优先保证契约、Ice runtime、Coach 皮肤可用；其余如实写入 FINAL-codex.md。

【协作与收尾】
- 创建并持续更新 docs/requests/learningos-night/STATUS-codex.md（状态、改动文件、已完成接口、测试结果、阻塞）。跨工作流缺口写 docs/requests/learningos-night/ISSUES-codex.md（不要写共享的 ISSUES.md）。
- 额度检查点：每完成一个小里程碑就落盘 STATUS-codex.md（契约、引擎骨架、Coach 接入、任一 C3/C4 子项）；如果 5h 额度接近耗尽或 Codex 暂停，先写 FINAL-codex.md（哪怕只完成一部分），说明当前改到哪、哪些文件未完成、如何续跑，然后停止，供 ZCode 新窗口续接。
- 不修 ZCode 的 UI 文件；发现 UI 编译/对接问题写 ISSUES-codex.md。ZCode 可能同时改 UI 导致全树暂时不可编译，此时只跑 core 定向测试并记录，不要改 UI 文件。
- 不要做 500 项全量验收或大型证据目录。
- 结束时写 docs/requests/learningos-night/FINAL-codex.md：改动文件、契约/接口清单、已验证命令与准确结果、未完成项、给早晨总指挥与 ZCode 的说明。所有文字用简体中文，代码/标识符英文。

现在开始：先读计划，再立刻产出 CONTRACT.md 与最小契约类型，随后推进引擎与 Coach 皮肤。
```

---

## 二、给 ZCode 窗口的提示词

```
你现在是 LearningOS 夜间改造的 UI/体验负责人（ZCode）。用户已经休息，请自主推进，不要等待 Claude 或用户确认。先完整阅读：
- docs/tasks/learningos-night-plan.md
- docs/tasks/ice-upgrade.md
- docs/design/motion-2.md

总目标：在不改 core 的前提下，用两个 API 池并行推进 Ice 对话框体验、根级宿主/悬浮球/逐步导航、独立阅读空间与每日推送 UI、备考极简添加、阅读器连续滚动与悬浮条精简、记忆管理 UI、轻量动效原语，并做只读 QA。P0 优先：Ice Chat/动画、阅读器、备考极简添加、宿主/页面上下文/导航集成；P1：独立阅读+推送、记忆 UI、轻量动效原语、只读 QA。

【并发安排（两个 API 池，每个最高 4 并发，其中一个与 Claude 共用）】
- 夜间 Claude 不运行，可占满两个池各 4 并发，共 8 个工作流：
  - 池 A（与 Claude 共用）4 并发：Z1 Ice Chat/动画、Z2 UI 集成/宿主/路由/悬浮球、Z3 阅读器、Z8 动效原语。
  - 池 B（ZCode 专用）4 并发：Z4 备考、Z5 阅读空间/推送、Z6 记忆 UI、Z7 只读 QA。
- 每个 API 池实际并发不得超过 4（含子代理自身）；不确定时宁少勿超。若 Claude 早晨接入验收，先暂停可选 Z8 或 Z7 腾出槽位。
- **Codex 额度中断预案**：若 Codex 额度耗尽暂停，ZCode lead 立刻暂停可选 Z8，并按计划第九节为使用「阿里百炼tokenplan中国版2」的新窗口腾出并发槽位（该 API 与 Claude 共享，总并发≤4，Claude 可能使用时 ZCode 合计≤3），不要与续接窗口抢 core 文件。
- 按你的并发/子代理能力启动工作流；每个子代理启动时把对应工作流职责、独占文件清单、禁止事项、状态文件路径写进任务。若你的版本没有可用并发/子代理，就按 Z1 → Z3 → Z4 → Z2 → Z8 → Z5 → Z6 → Z7 顺序串行，仍要写各 STATUS 文件。

【硬性文件边界】
- 每个工作流只允许写下面分配给它的文件；同一文件同时只有一个写者。不得编辑 src/lib/**、src/lib/types.ts、src/lib/index.ts、src/lib/contract.test.ts。
- 禁止编辑：package.json、package-lock.json、vite.config.ts、tsconfig.json、public/**、src-tauri/**、website/**、docs/reports/**。
- 严禁 git commit/add/reset/checkout/stash；严禁安装/升级/删除依赖；严禁打印或落盘真实 API Key；不读 .env*、真实密钥/账户/私有数据；不访问外网或真实模型端点；测试仅回环/合成数据/dummy key；不删除或修改既有验收证据。
- Codex 会先产出 docs/requests/learningos-night/CONTRACT.md。若还没有 CONTRACT.md，先做无接口依赖的 UI/样式/本地组件；契约出现后再按它适配。需要 core 新增接口/类型时，由各工作流写入 docs/requests/learningos-night/NEEDS-z<N>.md，由你汇总进 ISSUES-zcode.md，不自己改 core。
- 协作目录 docs/requests/learningos-night/：每个工作流只写自己的 STATUS-zcode-<id>.md（状态、改动文件、测试命令和准确结果、遗留问题）和 NEEDS-z<N>.md（如需）；不要多人写同一文件，不要写共享的 ISSUES.md。你最后汇总写 ISSUES-zcode.md 和 FINAL-zcode.md。Z7 只写 QA.md，不改产品代码。

【工作流分工（独占文件与任务）】
Z1｜Ice Chat 体验、角色占位、输出动画（可选 Coach 视觉对齐）
- 文件：src/components/CompanionPanel.svelte、src/components/CompanionPanel.test.ts、src/components/ChatWelcome.svelte、新建 src/components/ice/chat/**、src/components/ice/avatar/**、src/components/ice/progress/** 及对应测试；可选 P1 视觉对齐：src/components/english/coach/CoachComposer.svelte、CoachMessage.svelte、CoachHome.svelte 及对应测试。
- 保留现有历史/引用/回忆/结果卡/停止重试撤回/语音附件；对话对象与文案升级 Ice（保留 Coach 标题由调用方传入）；对标 Claude Desktop/Codex/ZCode 做到简洁头部、紧凑输入区、工具步骤可折叠、消息操作简洁；优化首字等待、思考、工具调用、流式输出、生成任务等待动画；长回答不抖屏、仅在接近底部时跟随滚动；新增 IceAvatar 静态占位与状态机（idle/thinking/tool/navigating/speaking/done/error/cancelled）和统一 IceGenerationProgress；尊重 prefers-reduced-motion；保持既有测试通过。Ice 聊天完成后，可选把 CoachComposer/CoachMessage/CoachHome 的视觉向 Ice 靠拢，但保留全部 Coach 卡片/交互与测试，不改 EnglishView 业务逻辑。
- 动效：Z8 的 src/components/motion/** 原语文件存在后，按 STATUS-zcode-z8.md 的导出接口导入 TextShimmer（思考/生成状态）、BlurText（回答块/标题入场，禁止逐 token 重播）、AnimatedList、BorderTrail（输入聚焦，克制暖色）；未就绪先用本地轻量实现，不改 Z8 文件。

Z2｜UI 集成、根级 Ice 宿主/悬浮球、导航 effect、页面上下文采集
- 文件：src/App.svelte、src/components/companionPref.ts、src/components/companionHotkey.ts、新建 src/components/ice/host/**（悬浮球、根级宿主、effects 执行器、IcePageContext 采集器）及对应测试。不要改 src/lib；路由语义表按 CONTRACT 使用 core 导出或放 UI 侧。
- 根级挂载 Ice 宿主（切路由存活、不丢会话与步骤）；悬浮球液态玻璃、可拖/吸附/记忆位置、收起动画、步骤进度环；英语模块显示 Coach，不出现第二个 Ice 悬浮球；采集 IcePageContext（路由/页面/标签/实体 ID/选区/可见项/待确认/可用动作）并接入对话框；串行执行 navigate/focus/highlight/scroll/open_panel/request_authorization/toast 并返回真实回执，失败不伪报；接入独立阅读路由（通用阅读如 #/reading，英语阅读独立命名空间，旧链接兼容）与导航项；在 Z1/Z3/Z4/Z5 文件就绪后逐个接线。可选：Z8 原语就绪后用 AnimatedBackground / TransitionPanel 做导航选中态与页签切换。最后尽量跑 npm run check（只修自己文件导致的错误；别人文件问题写 NEEDS-z2.md 并告知 lead 汇总）。

Z3｜阅读器连续滚动、方向语义、紧凑悬浮工具条
- 文件：src/views/ReaderView.svelte、src/components/reader/** 及对应测试。
- PDF/长文默认上下连续滚动不中断，大 PDF 懒渲染/虚拟化；上下滚轮/触控/上下键只滚页面；左右滑动/左右键/翻页按钮才换页；页码与滚动位置同步、返回恢复；悬浮工具条缩小/合并/滚动自动收隐为细条或圆点/悬停或选中出现/专注模式可一键全隐，不遮挡正文、窄屏不溢出；保留现有测试并补方向/恢复/连续滚动测试。顶部阅读进度可用 Z8 的 ScrollProgress（未就绪就在 ReaderView 内做等价单行 scaleX），并遵循 docs/design/motion-1.md 的阅读聚焦约束。

Z4｜备考体验优化与极简添加考试
- 文件：src/views/ExamPrepView.svelte、src/components/exam/** 及对应测试。
- 优化备考首页信息层级和主操作；显著“添加考试”入口与简洁空状态；极简表单：考试名称（选课建议）+日期快捷/自选+关联课程多选（默认当前课程）+可选类型，最少三项即可创建并直接进入；编辑/删除可用；调用现有 createExamPlan 或 CONTRACT 中 exam.create_plan；不写自然语言关键词规则（交给 Ice/core）；补 UI 测试并跑定向 vitest；如 Z8 的 SpotlightCard 已就绪可用于课程/考试卡片悬停（可选）。

Z5｜独立阅读空间、每日推送 UI、Today 卡片
- 文件：src/views/LibraryView.svelte、src/views/SitesView.svelte、src/views/TodayView.svelte、新建 src/views/ReadingHomeView.svelte、src/components/reading/** 及对应测试。
- 把非课程、非英语的书籍/PDF/文章/导入/发现整理到独立阅读空间首页；英语阅读仍留英语板块；保留旧链接由 Z2 兼容；今日推送卡片（标题/来源/摘要/时长/保存/开始读/不感兴趣）、刷新进度、失败原因、设置与关闭入口；消费 bookshelf.* 或按 CONTRACT 适配，不伪造数据；Today 增加今日推送/独立阅读入口和添加入口（不改 App.svelte）；如 Z8 原语就绪可用 SpotlightCard / AnimatedList 做推送卡片与列表入场（可选）；补 UI 测试。

Z6｜记忆与行为数据管理 UI
- 文件：src/components/footprints/MemoriesPane.svelte、src/components/spaces/MemoryTab.svelte、新建 src/components/memory/** 及对应测试。
- 记忆中心：已确认/候选/归档/冲突、来源证据、置信度、最近使用；编辑/锁定/合并/解决冲突/删除/忘记；记忆整理按钮与状态（整理中/条数/冲突数/撤销批次）；行为与对话摘要数据管理（筛选、导出、清除、关闭自动整理）；消费 CONTRACT 的 memory 接口，无 core 实现时不伪造数据；保持旧开关/列表/测试不回归。

Z8｜轻量动效原语（Svelte 5 / CSS，无第三方库）
- 文件：新建 src/components/motion/** 及对应测试；可选 src/views/FootprintsView.svelte（仅用 CountUp 接入统计数字，不改数据逻辑）。不得改其他工作流文件；同时不要动 website/**。
- 依据 docs/design/motion-2.md：最先产出并更新 STATUS-zcode-z8.md（组件导出、props、用法示例、测试结果），供 Z1/Z2/Z3/Z4/Z5 导入：TextShimmer/ShinyText、BlurText、CountUp、SlidingNumber、SpotlightCard、ScrollProgress、AnimatedList、BorderTrail（克制的暖色边框流光）；有余力再做 TransitionPanel、AnimatedBackground。
- 仅用 Svelte 5 + CSS/轻 JS；只动 transform/opacity/filter/mask-image，不引入 React/framer-motion/WebGL；不做液态金属、电光/星轨、光标拖尾、故障文字、3D 画廊；纸面暖色、四套配色×深浅令牌、prefers-reduced-motion、键盘/aria、375px/1024px 不溢出；每个组件测试覆盖渲染、减少动效、无障碍状态。
- 明确不做（应用内）：WebGL 背景、液态金属/电光/星轨边框、光标拖尾、故障文字、3D 画廊；官网专用 Magnetic/Image Comparison/In View/Text Morph 等不占夜间任务。

Z7｜只读 QA
- 文件：只写 docs/requests/learningos-night/QA.md（不改产品代码，不写共享 ISSUES.md）。
- 静态审查各工作流改动与所有权冲突、类型/导入风险、无障碍/减少动效/窄屏风险；检查动效只使用允许的 CSS 属性、覆盖 reduced-motion、未引入 WebGL/赛博效果；尽量运行 npm run check 与代表性定向测试（只读）；不要运行 500 项全量浏览器走查，不修改产品代码；在 QA.md 按 Z1–Z8/Codex 归属列出问题，供 lead 汇总与早晨总指挥处理。

【收尾】
- 每个工作流更新自己的 STATUS-zcode-<id>.md / NEEDS-z<N>.md；你汇总写 ISSUES-zcode.md 与 FINAL-zcode.md：各工作流改动文件、测试命令与准确结果、集成状态、未完成项、ISSUES 摘要。不能把失败/未完成写成完成；不要留大型证据目录；不做全量最终验收。所有文字用简体中文，代码/标识符英文。

现在开始：先读计划，创建 docs/requests/learningos-night/ 状态目录并启动按池分配的工作流。
```

---

## 三、Codex 额度耗尽时：ZCode 新窗口核心续接提示词（阿里百炼tokenplan中国版2）

> 使用方式：仅当 Codex 5h 额度不足/暂停工作后，在 ZCode 新开一个窗口，选择「阿里百炼tokenplan中国版2」API，把下面整段粘贴进去。不要动 Codex 已有的 `STATUS-codex.md` / `FINAL-codex.md`，新窗口写自己的 `STATUS-zcode-core.md`。

```
你现在接手 LearningOS 夜间改造的 Core 续接工作（原负责人 Codex 因额度暂停）。你运行在 ZCode 新窗口，使用「阿里百炼tokenplan中国版2」API。用户已休息，请自主推进，不等待 Claude 或用户确认。

先完整阅读：
- docs/tasks/learningos-night-plan.md（重点：第四节 Codex 任务、第九节额度中断续接预案）
- docs/tasks/ice-upgrade.md
- docs/tasks/learningos-night-prompts.md（第二节 Codex 原提示词）
- docs/requests/learningos-night/ 下所有已有文件（尤其 CONTRACT.md、STATUS-codex.md、FINAL-codex.md、ISSUES-codex.md、NEEDS-z*.md、STATUS-zcode-*.md）
- 查看当前工作树中被 Codex 改动过的文件与测试状态（只读检查，不要 git commit/add/reset/checkout/stash）

【并发红线（极重要）】
- 阿里百炼tokenplan中国版2 与 Claude 是同一个 API，共享并发上限 4。
- 该 API 上总并发（Claude + ZCode 既有池 A 工作流 + 你 + 你的子代理）绝不超过 4；若 Claude 可能被使用/唤醒，ZCode 合计最多占 3 槽。
- 你自身+你的子代理最多占 1–2 槽，宁少勿超；启动前先确认 ZCode 既有共享 API 工作流在你之外最多占 2 槽（例如暂停 Z8，必要时再暂停/错峰 Z1/Z2/Z3 中一个），确保 ZCode 共享 API 合计≤3；不要在该窗口里再开 4 个并发子代理。若需要更多并行，让 ZCode lead 暂停可选 Z8 或错峰其他工作流；遇到额度/鉴权错误立即写检查点并停止，不要换账号或改 API 配置。

【文件所有权与边界】
- 你继承 Codex 的 core 边界，只可编辑：docs/requests/learningos-night/**、src/lib/**（其中 src/lib/types.ts、src/lib/index.ts、src/lib/contract.test.ts 只能增量扩展，不可弱化或删除既有契约/测试）、scripts/**（仅必要测试脚本）。
- 严禁编辑 UI 文件：src/App.svelte、src/components/**、src/views/**、src/styles/**；同样禁止 package.json、package-lock.json、vite.config.ts、tsconfig.json、public/**、src-tauri/**、website/**、docs/reports/**。
- 不要改 ZCode UI 工作流（Z1–Z8）正在写的文件；它们可能同时在改 UI 导致全树暂不可编译。此时只跑 core 定向测试并记录，绝不改 UI 文件。
- 严禁 git commit/add/reset/checkout/stash；严禁安装/升级/删除依赖；严禁打印或落盘真实 API Key；不读 .env*、真实密钥/账户/私有数据；不访问外网或真实模型端点；测试仅回环/合成数据/dummy key；不删除/修改既有验收证据。

【续接步骤】
1. 先盘点：读 CONTRACT.md 与 STATUS-codex.md/FINAL-codex.md，检查已落地类型、src/lib/ice/**、Coach 适配、测试文件；确认 Codex 已完成与中断位置。若 CONTRACT.md 或最小契约尚未产出，立刻先补 C0 契约并写 STATUS-zcode-core.md。
2. 继续 Codex 任务优先级：
   - C0 契约冻结（IceCapability、IceToolResult、IceUiEffect、IcePageContext、mode:'ice'|'coach'、files/memory/bookshelf 扩展类型；types/index 增量导出；contract.test 只增不删）。
   - C1 Ice 能力注册表/网关与模型驱动循环（原生 tool_calls 优先 + 兼容回退；不写关键词正则门禁；无能力返回 not_supported；资源归属校验；UI effects 语义目标与真实回执）。
   - C2 Coach = Ice 英语皮肤：把 english-coach 12 类工具完整注册为 coach.*，复用 IceRuntime；保持 src/lib/english-coach.ts 现有导出/回合函数兼容与现有 Coach 边界/测试；补一条 Coach 经 Ice runtime 调度测试。
   - C3/C4（时间允许）：exam.create_plan/update_plan、bookshelf 每日推送服务、files 授权/grant/备份撤销、memory 沉淀整理服务与 memory.* 能力。
3. 每完成一个小里程碑立即写 docs/requests/learningos-night/STATUS-zcode-core.md（状态、改动文件、接口、测试命令与准确结果、遗留）；跨工作流缺口写 ISSUES-zcode-core.md。不要长时间不落盘。
4. 只跑 core 定向测试（contract、ice、english-coach、memory 等）；不跑 500 项全量验收，不创建大型证据目录。
5. 结束时写 docs/requests/learningos-night/FINAL-zcode-core.md：已完成/未完成、改动文件、接口清单、命令与结果、给 ZCode lead 与早晨总指挥的续接说明；同时更新 STATUS-zcode-core.md。若再次接近额度上限，先写 FINAL-zcode-core.md 再停止。
6. 所有文字用简体中文，代码/标识符英文；不能把未完成或失败写成完成。

现在开始：先读状态文件并盘点当前 core 改动，然后从断点继续；如 CONTRACT.md 缺失，先落最小契约。
```

---

## 四、早晨 Core 修复提示词（给 Codex 窗口）

> 使用方式：用户把下面整段发给 Codex 窗口即可。只改 Core/契约增量与夜间文档，不改 UI 文件。

```
你现在做 LearningOS 夜间改造的 Core 早晨修复（Codex）。先读：
- docs/requests/learningos-night/MORNING-commander-review.md
- docs/requests/learningos-night/QA.md 与 ISSUES-zcode.md 中 Core 部分
- docs/requests/learningos-night/CONTRACT.md、STATUS-codex.md、FINAL-codex.md
- src/lib/ice/gateway.ts、src/lib/ice/turn.ts、src/lib/chat-store.ts、src/lib/ice/runtime.ts、src/lib/ice/bookshelf.ts

只允许编辑 core 文件、src/lib/types.ts / src/lib/index.ts / src/lib/contract.test.ts（仅增量，不弱化既有断言）、必要 core 测试和 docs/requests/learningos-night/**；严禁改 UI（src/App.svelte、src/components/**、src/views/**、src/styles/**）、package*/vite/tsconfig、public/、src-tauri/、website/、docs/reports/；严禁 git 写操作、依赖安装、真实密钥/.env/外网请求。所有测试用合成数据/回环/dummy key。

请按顺序修复并补测试：
1. [P1] src/lib/ice/gateway.ts:106-113：allowedSpaceIds 为空时 exam.create_plan/update_plan 不能跳过归属校验；allowed.length===0 时对这两个能力直接 denied()（或要求宿主显式授权范围），补 allowedSpaceIds: [] 回归测试，确保不影响 QuickExamForm 直接调用 createExamPlan 的既有测试。
2. [P1] src/lib/ice/turn.ts:8-19：补旧控制块/旧工具名兼容映射（至少 [[梳理考点:...]] 与旧工具名 outline -> exam.generate_outline，按旧 runner 语义传必要参数/上下文），不破坏现有 Ice/Coach 测试与 ExamPrepView.test.ts 13/13。
3. [P2] src/lib/chat-store.ts:1271-1275：显式 params.ice.allowedSpaceIds 优先，不被 plan.spaceIds/spaceId 覆盖；无显式时依次回退 plan.spaceIds、spaceId、pageContext.spaceId，避免空 scope 覆盖 scopeOptions 默认值导致整轮 denied；补回归测试。
4. [P2] src/lib/ice/turn.ts / runtime.ts：记录本轮失败写操作，防止“失败写 → 成功读 → 最终 ok:true”洗白；失败后的文本不要被静默丢弃；补回归测试。
5. [P2，如时间允许] src/lib/ice/bookshelf.ts：加强公开 HTTPS 校验的私有地址/SSRF 边角（至少拦截明显私有网段/本地域名解析结果；无法在浏览器做 DNS 时明确记录限制）；CONTRACT.md 补 resolveIceMemoryConflict 等漏记导出。

每完成一项立即更新 docs/requests/learningos-night/STATUS-codex.md 或新建 STATUS-zcode-core.md（若你接手）；最后写 MORNING-core-fix.md：改动文件、命令、准确结果、未完成项。跑定向 vitest 与 npm run check；不要跑 500 项浏览器走查。所有文字用简体中文，代码/标识符英文。
```