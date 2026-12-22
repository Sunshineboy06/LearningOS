# LearningOS 夜间改造计划（Codex + ZCode 并行版）

- 日期：2026-12-22
- 总指挥：Claude（本窗口，负责契约方向、终审与最终验收；夜间不依赖 Claude 继续授权）
- 夜间执行：**Codex**（核心难点与耗时项）+ **ZCode**（UI/体验并行工作流）
- 依据文档：[ice-upgrade.md](ice-upgrade.md)、[motion-2.md](../design/motion-2.md)、[motion-1.md](../design/motion-1.md)
- 目标：在用户休息期间把 P0 体验和 Ice 主架构尽可能推进到可集成状态；**不追求夜间完成全量最终验收**，早晨由总指挥统一复核与验收。

## 执行原则（针对今天的教训）

- **契约先冻结**：Codex 第一件事产出最小可用契约与 `CONTRACT.md`；ZCode 不干等，先做无接口依赖的 UI 切片，契约出来后再接线。
- **真并行、文件独占**：ZCode 按两个 API 池拉起工作流，每个工作流只写自己的文件；同一文件永远只有一个写者；阻塞写各自 `NEEDS-<id>.md`，不抢改。
- **只做定向验证**：每个工作流只跑自己的定向测试；夜间不做 500 项全量走查，早晨由总指挥统一做最终全量验收，避免重复烧时间。
- **接口而非正则**：能力由结构化注册表暴露，模型自行理解自然语言并调用；宿主只校验参数、资源归属与授权，不用关键词门禁猜意图。
- **清晰收口**：每个工作流用状态文件记录真实结果；做不完就如实写未完成，不把半成品说成完成。

## 一、夜间总目标与优先级

### P0（必须优先，先于一切长尾）

1. **Ice 核心架构起步**：能力注册表/能力网关、模型驱动执行循环（原生 tool_calls 优先 + 兼容回退）、页面上下文、UI effects；不再用正则判断用户授权。
2. **Coach = Ice 英语皮肤**：`mode:'coach'` 复用 Ice 引擎，完整保留 Coach 12 类能力（材料/草稿读取、查词、朗读、任务切换、阅读文章、材料生成、出题/判题、草稿批改、发音分析、表达库、学习画像），不回归现有 45 项行为。
3. **Ice 对话框体验与角色占位**：保留现有对话框，对象升级 Ice；新增静态 IceAvatar 状态系统、等待/思考/工具步骤/流式输出/生成任务进度/失败重试动画。
4. **课程 / 备考 / 英语体验**：
   - 备考极简添加考试（名称 + 日期 + 课程即可创建并进入）；
   - 备考页面信息层级和操作路径优化；
   - 英语 Coach 入口/品牌保持 Coach，Ice 负责转交；非英语全部 Ice；
   - 课程/备考/阅读/英语等页面接入 `IcePageContext` 结构化上下文，由模型判断页面意图。

### P1（并行推进，但不阻塞 P0）

5. **阅读空间独立**：非课程、非英语的书籍/PDF/文章独立成主入口“阅读/书房”；不再挂在英语板块下；英语阅读走英语命名空间。
6. **阅读器体验**：PDF/长文默认上下连续滚动不中断；**上下滚动=滚页面，左右滑动/方向键/按钮=换页**；悬浮工具条缩小/自动收隐/专注模式。
7. **每日书架推送**：打开按本地日期后台更新“今日推送”，从发现/配置源抓取链接、提取正文保存、去重、离线可读；可手动刷新/关闭。
8. **记忆沉淀/压缩与行为、对话数据管理**：本地优先记录行为与对话摘要，周期性/手动整理成带证据的长期记忆，支持确认/合并/冲突/锁定/删除/撤回/导出；`memory.*` 能力接口；结构先落契约，UI 与自动化整理逐步补齐。
9. **本地文件授权**：`files.request_permission` 授权卡片 + 短期 grant + `files.create/edit/undo`；用户拒绝零写入。
10. **轻量动效原语**：按 `motion-2.md` 用纯 Svelte 5/CSS 重写 `TextShimmer`、`BlurText`、`CountUp`、`SpotlightCard`、`ScrollProgress` 等（纸面克制风，禁用 WebGL/赛博流光），供 Ice/阅读/统计复用。

### 不做（夜间)

- 不重写/删除现有对话框与历史数据；不替换英语 Coach 沉浸式工作台视觉。
- 不修改 `package.json`/lock、不安装/升级依赖、不改构建配置、不改词典构建/内容管线。
- 不执行 `git commit/add/reset/checkout/stash`；不删除或改写 R2–R5 验收证据目录。
- 不访问真实外部网络/真实模型端点；不读取 `.env`、`sk-` 真实密钥、账户文件；不打印密钥。测试仅回环/合成数据/dummy key。
- 不改安装器、更新器、网站。

## 二、总指挥约束与临时权限

- 夜间只有 Codex 与 ZCode 可写代码，Claude 不参与等待式审批。用户启动本夜间计划即表示接受以下临时分工；与 `AGENTS.md` 默认所有权冲突处，以本计划为准。
- **夜间临时文件边界**：
  - Codex 可在本任务中增量修改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`（仅新增 Ice/Coach/记忆/阅读/文件相关契约，不得弱化或删除既有测试）；其余 core 文件按既有 Codex 所有权。
  - ZCode 只修改其工作流明确列出的 UI 文件；不得改 `src/lib/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`/lock、`vite.config.ts`。
  - ZCode 若需要 core 新增接口/类型，由该工作流写入 `docs/requests/learningos-night/NEEDS-z<N>.md`，由 ZCode 汇总进 `ISSUES-zcode.md`，并向 Codex 预留的 `src/lib/ice` 公开接口适配；**不得直接编辑 core 文件**。
  - Codex 只改 core/契约，不改 UI 文件（`src/App.svelte`、`src/components/**`、`src/views/**`、`src/styles/**`）。
- 文件写入者唯一：同一文件同一时间只允许一个工作流编辑。冲突/越界需求写入自己的 issue/needs 文件，不要抢改。`ISSUES.md` 不共享写入：Codex 用 `ISSUES-codex.md`，ZCode 由 lead 汇总写 `ISSUES-zcode.md`，QA 只写 `QA.md`。
- 所有新增状态/报告统一写入 `docs/requests/learningos-night/`，不新建大型证据目录，不复制 500 个文件；最后每个工作流只写一份简短状态/最终报告。

## 三、协作目录与状态协议

创建目录 `docs/requests/learningos-night/`，至少包含：

- `CONTRACT.md`：Codex 在**第一波最先**产出，写明 Ice 类型、能力名、页面上下文、UI effects、Coach skin、memory、bookshelf、files 的最小接口与使用示例；ZCode UI 以它为唯一接口依据。
- `STATUS-codex.md`：Codex 进度、当前改动文件、已完成接口、阻塞项；每完成一个里程碑追加一段。
- `STATUS-zcode-<id>.md`：每个 ZCode 工作流（Z1–Z8）各自状态，格式：状态（进行中/完成/阻塞）、改动文件、测试命令与结果、遗留问题。
- `FINAL-codex.md`、`FINAL-zcode.md`：夜间结束时各自总结改动文件、已验证命令、未完成/风险项。
- `QA.md`：Z7 只读质量审查/风险清单（不修改产品文件）。
- `NEEDS-z<N>.md`：各 ZCode 工作流自己写（仅本人写），记录需要 core/其他工作流配合的缺口。
- `ISSUES-codex.md`：Codex 记录跨工作流缺口、契约冲突、需要早晨总指挥处理的问题。
- `ISSUES-zcode.md`：ZCode lead 汇总各 `NEEDS-z<N>.md` 与集成冲突（仅 lead 写）。
- 同一文件不要多人并发写；每个人只写自己名下的文件。

规则：
1. 先看 `CONTRACT.md`，没有契约时只做与自己工作流独立、无接口依赖的部分。
2. 不使用 git 命令变更状态；不要删除他人文件。
3. 每完成一个有意义的子项就追加状态文件，避免夜间结束才发现断链。
4. 任何改动都必须保证相关测试可通过；如果共享工作树被其他工作流暂时改到编译不过，**不要修别人的文件**，记录到自己的 `NEEDS-z<N>.md` / `ISSUES-codex.md` 并继续自己文件内工作。
5. 夜间结束时不能留下“自己明知失败的测试却宣称完成”；未完成就写未完成。

## 四、Codex 任务（Core，最难/耗时）

Codex 按顺序做，优先保证 C0/C1/C2，有时间再推进 C3–C5。**额度检查点**：每完成一个小里程碑（契约、引擎骨架、Coach 接入、任一 C3/C4 子项）立即写 `STATUS-codex.md` 落盘；若接近额度上限或额度耗尽，先停止并写 `FINAL-codex.md`（哪怕部分完成），确保 ZCode 新窗口可无缝续接；不要长时间只改文件不写状态。

### C0 — 契约冻结（第一优先，尽早交付 CONTRACT.md）
- 在 `src/lib/types.ts` / `src/lib/index.ts` 增量加入：
  - `IceCapability`、工具结果/错误、UI effects（含 `request_authorization`）、`IcePageContext`、`IceToolCall`/事件、`mode: 'ice' | 'coach'`；
  - 能力名清单（见 `ice-upgrade.md` 第八章 + memory/files/bookshelf/exam.create_plan）；
  - 本地文件授权类型（`IceFilePermissionRequest/Result`、grant 生命周期）；
  - 记忆扩展类型（摘要/行为事件/记忆候选/冲突/整理批次，与现有 `LongTermMemory` 兼容）；
  - 阅读/每日推送数据结构（通用阅读与英语阅读来源分离、去重字段、推送状态）；
  - `src/lib/index.ts` 对应导出；更新 `contract.test.ts` 守护清单（只增不删）。
- 写 `CONTRACT.md`（类型、接口签名、调用示例、UI 组件如何接入、失败码约定）。
- 先跑 `npx vitest run src/lib/contract.test.ts` 并记录结果。

### C1 — Ice 引擎与能力网关（`src/lib/ice/**`）
- 能力注册表：从 manifest 生成工具描述/JSON schema；`ice.list_capabilities` / `ice.search_capabilities` / `ice.current_context`。
- 工具执行循环：优先原生 `tool_calls`（模型服务支持时），不支持时回退到兼容控制块；支持多步调用、流式事件、取消/中止、重试、错误结构化、工具结果回传、用量/耗时指标（沿用现有 metrics 语义）。
- 能力适配器：封装现有 `src/lib` 公开接口（course/notes/review/exam/plan/search/footprints/dictionary/navigation/library/bookshelf/settings），**不绕过公开接口直接写 DB**；查不到能力返回 `not_supported`，不伪造成功。
- UI effects：返回 `{type:'navigate'|'focus'|'highlight'|'scroll'|'open_panel'|'toast'|'request_authorization', target, params, stepLabel, waitFor}`；导航目标用语义路由表（禁止模型直接输出任意 URL）；每一步需有真实回执。
- 页面上下文注入：每轮把 `IcePageContext` 与能力清单交给模型；所有页面由模型自行判断意图，不做页面关键词限制。
- 旧 `src/lib/agent/**` 仅在需要接入新引擎时最小桥接；不要删除既有测试与安全资源归属；新路径不要用 regex 猜用户授权。

### C2 — Coach = Ice 英语皮肤
- 将 `src/lib/english-coach/harness.ts` 的工具执行/回合循环迁移或适配到 Ice 引擎的 `mode:'coach'`；
- 将 12 类 Coach 工具完整注册为 `coach.*`：
  `read_material_range`、`read_draft_range`、`lookup_word_context`、`control_playback`、`switch_or_resume_task`、`select_recent_article`、`generate_material`、`manage_quiz`、`grade_draft`、`analyze_pronunciation`、`manage_expressions`、`get_learning_profile`；
- 保留现有 Coach 模式、边界（如未播放内容不外发、拒绝录音不强迫、拒绝保存不保存、材料缺失如实说等）、UI 效果/卡片契约；保持 `src/lib/english-coach.ts` 现有对外导出/回合函数兼容，使 `EnglishView` 不改也能走 Ice runtime；
- 现有 `english-coach` 相关测试必须保持通过；新增至少一条“Coach 通过 Ice runtime 调度同一组工具”的集成测试。

### C3 — 极简考试创建与每日书架推送服务
- 检查现有 `createExamPlan` 等接口，若已有则包装 `exam.create_plan`（最小名称/日期/课程/可选 kind）、`exam.update_plan`；缺字段返回明确可追问的校验错误。
- 书架每日推送服务：本地日期触发、来源配置（发现源/用户配置链接）、链接抓取、Readability 正文提取（复用/扩展现有 `importFromUrl` 逻辑）、标题/作者/来源/发布时间、URL + 内容哈希去重、每日上限、失败隔离、离线已存推送可读；返回状态供 UI 展示。遵循受控内容抓取边界（不访问无关域、不注入脚本）。
- 受控本地文件服务：`files.request_permission` 发放短期 grant（once/session，绑定操作+路径），`files.create/edit` 校验 grant，编辑前备份/undo；拒绝零写入；不执行命令/脚本。
- 提供测试（本地/合成/回环）。

### C4 — 记忆沉淀/压缩与行为、对话数据管理服务
- 扩展现有 `memory.ts`/`memory-store.ts`：行为事件与对话摘要存储（本地优先，事件→摘要→记忆候选→确认记忆）、周期性/手动整理、相似去重、冲突、锁定、置信度/使用时间、归档/遗忘/导出/清除；保留现有 `LongTermMemory` 与 `isMemoryEnabled` 主开关兼容。
- Ice 能力：`memory.list/search/create/update/forget/consolidate/resolve_conflict`；按相关性 + token 预算构建上下文；不采集密钥/密码/无关隐私；记忆有 source/evidence 并可追溯。
- 测试覆盖整理、冲突、删除、开关关闭、隐私过滤。

### C5 — 收尾与报告
- 运行定向单测（Ice/Coach/memory/contract）、`npm run check`（若全工作树被 UI 暂时破坏，记录并只验证 core 相关测试，**不要改 UI 文件**）。
- 写 `FINAL-codex.md`：改动文件、导出/接口、已验证命令与结果、已知问题、给 ZCode/早晨总指挥的对接说明。

## 五、ZCode 任务（UI/体验，两个 API 池并发）

### 并发与 API 池使用

ZCode 配置了两个 API，每个最高 4 并发；其中一个与 Claude 共用。**夜间 Claude 不运行，可占满两个池各 4 并发，共 8 个工作流**；若 Claude 早晨接入验收，先暂停可选的 Z8 动效或 Z7 QA，给 Claude 腾出共享池槽位：

| API 池 | 并发上限 | 分配工作流 |
|---|---:|---|
| 池 A（与 Claude 共用） | **4** | Z1 Ice Chat/动画、Z2 UI 集成/路由/悬浮宿主、Z3 阅读器、Z8 动效原语 |
| 池 B（ZCode 专用） | **4** | Z4 备考极简创建、Z5 阅读空间/推送、Z6 记忆 UI、Z7 只读 QA |

- 如果某个 ZCode 版本的子代理可写文件：每个子代理只允许写自己工作流列出的文件；**同一文件只允许一个写者**。
- 每个 API 池实际并发不得超过 4（含子代理自身）；不确定时宁少勿超。
- 如果并发/子代理不可用：按 P0 顺序串行：Z1 → Z3 → Z4 → Z2 集成 → Z8 动效 → Z5 → Z6 → Z7。
- 每个子代理启动时先读 `ice-upgrade.md`、`motion-2.md`、本计划、`CONTRACT.md`（存在时）；没有契约时先做纯 UI/样式/本地组件，不等待。

### Z1 — Ice Chat 体验、角色占位与输出动画
- 文件（独占）：`src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`、`src/components/ChatWelcome.svelte`、新建 `src/components/ice/chat/**`、`src/components/ice/avatar/**`、`src/components/ice/progress/**`、以及 Ice 聊天完成后可选的 Coach 视觉对齐 `src/components/english/coach/CoachComposer.svelte`、`CoachMessage.svelte`、`CoachHome.svelte` 及对应测试。
- 内容：
  - 对话对象/标题/欢迎/输入提示改为 Ice（保留原有历史、引用、回忆、结果卡、停止/重试/撤回、语音/附件）。
  - 对标 Claude Desktop/Codex/ZCode：简洁头部、会话操作、紧凑输入区、工具步骤折叠、消息操作简洁；优化发送/等待首字/思考/工具/流式输出/生成任务等待动画与过渡；长回答不抖屏、只有接近底部才跟随滚动。
  - 新建可替换 `IceAvatar` 静态占位 + 状态机（idle/thinking/tool/navigating/speaking/done/error/cancelled）；`IceGenerationProgress` 统一生成进度组件；尊重 `prefers-reduced-motion`。
  - 保持现有测试通过并新增动画/状态测试；如果 `CompanionPanel` 的发送逻辑需要 core 新接口，仅按 `CONTRACT.md` 做适配，不改 core。
  - 可选 P1：Ice 聊天完成后，将 `CoachComposer/CoachMessage/CoachHome` 的视觉风格向 Ice 靠拢（保留全部 Coach 卡片/交互与测试，不改 `EnglishView.svelte` 业务逻辑）。
  - 动效使用：Z8 的 `src/components/motion/**` 原语文件存在后，按 `STATUS-zcode-z8.md` 的导出接口导入 `TextShimmer`、`BlurText`、`AnimatedList`、`BorderTrail`；未就绪时先用本地轻量实现，不阻塞、不改 Z8 文件。

### Z2 — UI 集成、根级 Ice 宿主/悬浮球、导航与页面上下文采集
- 文件（独占）：`src/App.svelte`、`src/components/companionPref.ts`、`src/components/companionHotkey.ts`、新建 `src/components/ice/host/**`（悬浮球、根级 Ice 宿主、导航 effect 执行器、页面上下文采集器）。**不要改 src/lib**；路由语义表放 UI 侧，或按 CONTRACT 使用 core 导出。
- 内容：
  - 根级挂载 Ice 宿主（切路由存活、不丢会话与步骤）；悬浮球液态玻璃风格、可拖/吸附/记忆、收起展开动画、步骤进度环；英语模块显示 Coach 不显示第二 Ice 球。
  - `IcePageContext` 采集器：路由/页面/标签/实体 ID/选区/可见条目/待确认/可用页面动作，随状态更新；对接 Z1 的对话框和 core 的 `ice.current_input`。
  - 执行 UI effects 队列：`navigate/focus/highlight/scroll/open_panel/request_authorization/toast`，逐步串行、等待页面就绪、返回真实回执；失败不伪报。
  - 集成 Z5 的独立阅读路由（`#/reading` 通用阅读；英语阅读独立命名空间；旧链接兼容）与导航项；按 `CONTRACT.md` 接入 Z1/Z5 组件。
  - 可选：Z8 原语就绪后，用 `AnimatedBackground` / `TransitionPanel` 做侧边导航选中态与页签切换（不阻塞主功能）。
  - 最后集成检查：至少跑 `npm run check`（可修自己文件导致的类型/导入错误；不能改别人文件；发现别人文件问题写 `NEEDS-z2.md` 并告知 lead 汇总），写 `FINAL-zcode.md`。
- 集成顺序：先完成宿主/路由骨架，等 Z1/Z3/Z4/Z5 的文件就绪后逐个接入；读 `STATUS-zcode-*.md` 判断完成状态。

### Z3 — 阅读器连续滚动、方向语义与紧凑悬浮工具条
- 文件（独占）：`src/views/ReaderView.svelte`、`src/components/reader/**`。不要自己改 `src/lib`；需要 core 改动写 `NEEDS-z3.md`。
- 内容：
  - PDF/长文默认上下连续阅读不中断；大 PDF 懒渲染/虚拟化；上下滚轮/触控/上下键只滚页面；左右滑动、左右方向键、翻页按钮才换页；页码/进度与滚动位置同步；返回恢复位置。
  - 悬浮工具条缩小、合并、滚动后自动收隐为细条/圆点、悬停/选中/聚焦出现、一键专注隐藏；不遮挡正文；窄屏不溢出。
  - 顶部阅读进度条可用 Z8 的 `ScrollProgress`（未就绪就在 ReaderView 内做等价的单行 `scaleX`），并遵循 `motion-1.md` 的阅读聚焦约束。
  - 现有 Reader 测试保通过并补连续阅读/方向/恢复位置测试。

### Z4 — 备考体验优化与极简添加考试
- 文件（独占）：`src/views/ExamPrepView.svelte`、`src/components/exam/**`、新增 `src/components/exam/**` 相关测试、`ExamPrepView*.test.ts`。
- 内容：
  - 备考首页信息层级与主操作优化；显著「添加考试」入口；空状态只保留简洁添加卡片。
  - 极简表单：考试名称（选课后自动建议）+ 日期快捷项/自选 + 关联课程多选（当前课程默认选中）+ 可选类型；最少三项即可创建并直接进入考试计划；编辑/删除可用。
  - 补 UI 测试并跑定向 vitest；如 Z8 的 `SpotlightCard` 已就绪，可用于课程/考试卡片悬停（可选）。
  - 使用现有 `createExamPlan`（若 core 提供 `exam.create_plan` 按 `CONTRACT.md` 适配）；不硬编码自然语言规则（自然语言创建由 Ice/core 负责）。

### Z5 — 独立阅读空间、每日推送 UI 与 Today 卡片
- 文件（独占）：`src/views/LibraryView.svelte`、`src/views/SitesView.svelte`、`src/views/TodayView.svelte`、新建 `src/views/ReadingHomeView.svelte`、`src/components/reading/**`、对应 UI 测试。
- 内容：
  - 把非课程、非英语的书籍/PDF/文章/导入/发现整理到独立阅读空间首页；英语阅读仍留英语板块；书架/推送/发现列表分开；保留旧链接由 Z2 兼容。
  - 今日推送卡片（标题/来源/摘要/阅读时间/保存/开始读/不感兴趣）、刷新进度、失败原因、关闭/设置入口；调用 core `bookshelf.*`（不存在时按 `CONTRACT.md` stub 适配，不伪造数据）。
  - Today 增加今日推送/独立阅读入口卡片与添加入口；避免修改 App.svelte（交给 Z2）。
  - 如 Z8 的 `SpotlightCard` / `AnimatedList` 已就绪，用于推送卡片与列表入场（可选）。
  - 补 UI 测试。

### Z6 — 记忆与行为数据管理 UI
- 文件（独占）：`src/components/footprints/MemoriesPane.svelte`、`src/components/spaces/MemoryTab.svelte`、新建 `src/components/memory/**`、对应测试。
- 内容：
  - 记忆中心：已确认/候选/已归档/冲突、来源证据、置信度、最近使用；编辑/锁定/合并/解决冲突/删除或忘记；
  - 「记忆整理」按钮与状态（整理中/生成条数/冲突数/撤销批次）；行为与对话摘要数据管理（筛选、导出、清除范围、关闭自动记忆与整理）；
  - 消费 `CONTRACT.md` 中 memory 接口；无 core 实现时不伪造数据，先用本地 props/空状态与测试。
  - 保持原有记忆开关、基础列表与测试不回归。

### Z8 — 轻量动效原语（Svelte 5 / CSS，无第三方库）
- 文件（独占）：新建 `src/components/motion/**` 及对应测试；可选统计页 `src/views/FootprintsView.svelte` 的 CountUp 接入。不得改其他工作流文件。
- 依据：[motion-2.md](../design/motion-2.md)。
- 内容：
  - 优先产出并尽早写 `STATUS-zcode-z8.md`（列出组件导出、props、用法、测试结果），供 Z1/Z2/Z3/Z4/Z5 导入：
    `TextShimmer` / `ShinyText`、`BlurText`、`CountUp`、`SlidingNumber`、`SpotlightCard`、`ScrollProgress`、`AnimatedList`、`BorderTrail`（克制的暖色边框流光）；有余力再做 `TransitionPanel`、`AnimatedBackground`。
  - 仅用 Svelte 5 + CSS/轻 JS；只动 `transform/opacity/filter/mask-image`，不引入 React/framer-motion/WebGL，不做液态金属、光标拖尾、故障文字、3D 画廊。
  - 全部遵循四套配色 × 深浅令牌、`prefers-reduced-motion`、键盘/aria、375px/1024px 视口；每个组件测试至少覆盖渲染、减少动效、无障碍状态。
  - 可选：用 `CountUp` 优化 `FootprintsView.svelte` 的学习时长、单词量、连续打卡统计数字（不改数据逻辑）；不做官网改造。
  - 不要把动效原语放进首屏关键大包；体积小、可按需导入。

### Z7 — 只读 QA 与回归清单
- 文件（独占）：`docs/requests/learningos-night/QA.md`（只写报告，不改产品代码）。
- 内容：静态审查各工作流改动、检查文件所有权冲突、风险点、类型风险、无障碍/减少动效/移动端风险；检查动效是否只使用允许属性、是否覆盖 `prefers-reduced-motion`、是否误引入 WebGL/赛博效果；尽量运行 `npm run check` 与代表性定向测试（只读运行）；把不能修的问题写进 `QA.md`（含按 Z1–Z8/Codex 归属分类），供早晨总指挥处理。不要运行全量 530 浏览器走查占用夜间时间。

## 六、建议执行波次

- **第 0 波（开始）**：Codex 立即产出 `CONTRACT.md` + 类型/导出/契约测试；ZCode 启动 Z1/Z3/Z4/Z5/Z6/Z8 的独立部分（Z8 最快产出动效原语），Z2 构建宿主/路由骨架，Z7 建立 QA 清单。
- **第 1 波**：Codex 做 C1 Ice runtime + C2 Coach 皮肤；ZCode 继续 UI 组件、把 `CompanionPanel`/`IceHost`/独立阅读/备考/记忆 UI 接入契约，并在原语就绪后接入 TextShimmer/BlurText/ScrollProgress 等；每完成一项更新 `STATUS-*.md`。
- **第 2 波**：Codex 做 C3/C4/C5；Z2 做最终 UI 接线；Z7 跑只读检查；各工作流写 `FINAL-*.md`。
- **夜间结束**：不做全量 530 项验收；保证各自文件可解释、测试结果有记录；留下 `FINAL-codex.md`、`FINAL-zcode.md`、`QA.md`、`ISSUES-codex.md`、`ISSUES-zcode.md`。

## 七、早晨总指挥验收顺序

1. 读 `CONTRACT.md` + `FINAL-*.md` + `QA.md` + `ISSUES-*.md`，检查是否有越界/冲突/半成品。
2. 审阅 diff（不改 Git 状态）：确认 Ice runtime/Coach 皮肤/记忆/文件授权/书架推送/考试与 UI 集成，以及动效原语符合纸面克制/减少动效约束。
3. 先跑定向：`npx vitest run` 相关新测试 + `src/lib/contract.test.ts` + `npm run check`。
4. 再跑一次全量 `npm test`、`npm run build`、Ice/Coach/阅读/备考浏览器专项；检查 TextShimmer/BlurText/ScrollProgress/CountUp 的显示与减少动效；有问题只派给对应文件所有者返工，不再让所有窗口重复全量。
5. 更新验收报告，决定是否提交发布。

## 八、完成定义（夜间）

- 每个工作流：改动仅限自己文件；状态文件写明改动、测试命令、结果、未完成项；不破坏既有已通过测试；不触碰禁止文件/网络/密钥/Git。
- 整体：P0 里至少完成 **契约冻结 + Ice runtime/Coach 皮肤骨架 + Ice 对话框体验 + 备考极简添加 + 阅读器连续滚动**；P1 尽可能推进（独立阅读/推送/记忆/文件授权），未完成不阻塞早晨验收。

## 九、Codex 额度中断与 ZCode 新窗口核心续接预案

- **触发**：Codex 5h 额度不足/暂停工作（用户告知当前 Codex 5h 额度约 78%，仍需按检查点写盘）。
- **原则**：Codex 停止后不停工；在 ZCode 新开一个窗口继续 **Core** 工作，而不是让 UI 工作流抢改 core。
- **模型/API**：该 ZCode 新窗口使用「阿里百炼tokenplan中国版2」；它与 Claude 是同一 API，**共享并发上限 4**。
- **并发红线**：
  - 共享 API（Claude + 原池 A + 续接窗口 + 续接窗口子代理）总并发 **绝不超过 4**。
  - 给 Claude 预留 1 个槽位：当 Claude 可能被使用/唤醒时，ZCode 在共享 API 上合计最多占 3 槽（含续接窗口自身及其子代理）。
  - 续接窗口启动后，ZCode lead 先暂停可选 **Z8**；若 Claude 正在使用或需要留余量，再暂停/错峰 Z1/Z2/Z3 中一个（或迁到另一 API 池，若配置允许），确保共享 API 上 ZCode 总并发 ≤3，另一 API 池仍 ≤4。
  - 续接窗口自己不要再按 4 并发开满；它自身+子代理最多占 1–2 槽，宁少勿超。额度/鉴权错误时不要换账号或改配置，写检查点后停止。
- **续接窗口权限与边界**：继承 Codex 的 core 边界（`src/lib/**`、临时可增量改 `src/lib/types.ts`/`src/lib/index.ts`/`src/lib/contract.test.ts`、必要的 `scripts/**`、`docs/requests/learningos-night/**`）；不改 UI 文件；不改 `package.json`/lock；不 git 操作；不读 `.env`/密钥/真实账户；不访问外网测试。
- **续接资料**：新窗口先读 `CONTRACT.md`、`STATUS-codex.md`、`FINAL-codex.md`（若有）、`ISSUES-codex.md`、最近改动文件与测试；若 `CONTRACT.md` 未产出，立即先补最小契约。
- **续接状态文件**：新窗口写自己的 `STATUS-zcode-core.md` 与 `ISSUES-zcode-core.md`（不要和 `STATUS-codex.md` 混写），由 ZCode lead 汇总进 `FINAL-zcode.md`；ZCode 提示词见 [learningos-night-prompts.md](learningos-night-prompts.md) 第三节。