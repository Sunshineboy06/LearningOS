# Ice 响应速率与 token 消耗优化（2026-12-25）

## 背景

用户反馈 Ice 响应偏慢、回复耗时/token 消耗大，要求先优化 Ice 速度，记忆（提取→归并→画像）方案暂缓。

沿用 2026-12-24 的改动（默认工具 128 → 40、写入参数压缩、耗时口径），本轮继续针对剩余热点，用 Dev 真实模型（`/__dev/deepseek/v1`，`deepseek-flash`）在隔离测试数据库（fake-indexeddb，不接触用户数据）里测得基线：

| 场景 | 耗时 | 模型请求数 | 工具调用 | input tokens | output tokens |
|---|---|---|---|---|---|
| 「你好」 | 13.1 s | 2 | 1（`ice.current_context`） | 9,977 | 251 |
| 「帮我建一张闪卡，正面极限定义，反面 ε-δ 语言」 | 4.5 s | 5 | 5（`ice.current_context`、`ice.search_capabilities`、`ice.list_capabilities`、`ice.search_capabilities`、`review.create_flashcard`） | 34,631 | 753 |

根因：
1. 默认下发 40 个工具 schema（约 3,520 tokens/轮）；系统提示把这些能力全部写为“在工具清单里”，模型在问候/概念解释时也会思考是否先调 `ice.current_context` 等工具（实测一次“你好”因此多出约 12 秒思考与 1 轮请求）。
2. `review`（闪卡）、`dictionary`（查词）、`wrongs`（错题）、`plan`（任务）、`exam`（除 save_outline 外）等常用能力不在默认工具集中，模型必须先走一轮 `ice.search_capabilities`（实测建闪卡出现 3 次能力发现类调用）。
3. 系统提示中的「已加载能力」列出全部默认能力名（40 个），与实际可用工具偏长。

## 本次改动

涉及文件：`src/lib/ice/manifest.ts`、`src/lib/ice/runtime.ts`、`src/lib/ice/turn.ts`、`src/lib/ice/tool-budget.test.ts`。

### 1. 默认工具收紧（40 → 15）

`DEFAULT_ICE_CAPABILITY_NAMES` 改为常驻核心 15 个：`ice.*` 6 个（含 `ice.search_capabilities` 兜底）、`library.list_articles / open_article / read_article / search_articles`、`notes.search / get`、`files.list / read / search`。

- 工具 schema 由约 3,520 tokens/轮 降到约 1,085 tokens/轮（实测 `perToolTokens: 1085`）；
- 系统提示改由 `runtime.enabledCapabilityNames()` 输出“已加载能力”，只列本轮真正可用的工具；
- 开场系统提示同步改为“已加载的直接调用，未加载的先 ice.search_capabilities 查找”。

### 2. 按用户输入本地预加载能力组

`manifest.ts` 新增 `autoEnableCapabilityNames(text, mode)`（仅 `ice` 模式生效）：用本地关键词规则匹配用户本轮输入，直接预加载对应能力组，不调模型、不额外花 token。覆盖：

- `review`（闪卡/卡片/制卡/复习/到期）、`wrongs`（错题/做错）、`exam`（考试/考点/模拟/真题/期末/试卷等）、`plan`（任务/计划/待办/日程）、`courses`（课程/学期/建课）、`lessons`（课堂/板书）、`dictionary`（单词/查词/词典/释义）、`english`（英语/口语/听力/写作/批改/发音等）、`memory`（记忆/记住/偏好）、`footprints`（足迹/提问记录/之前问）、`knowledge`（知识点）、`bookshelf`（推送/外刊/书架）、`settings`（设置/配置/服务商/升级）、`nav`（打开/进入/跳到/页面等）、`ui`、`deps`（安装/依赖）；
- `library`（资料/文章/文献/阅读/导入/教材/找书/zlib 等）、浏览器类工具（浏览器/网页/网址/链接/网站/视频）；
- 保存类：`study.save`、`study.undo`、`notes.create/append/update`、`library.save_markdown`、`files.write`（匹配 保存/存到/记下来/归档等）；
- 文档类：`files.write/patch/move/delete/export_pdf/stat/read_many`、`library.save_markdown`、`notes.create/append`（匹配 文件/PDF/导出/讲义/文档/报告/排版/乱码等）。

`runtime.ts` 新增 `enableForText(text)` 与 `enabledCapabilityNames()`；`turn.ts` 在屏蔽选区重复检索工具之后，用**本轮输入 + 最近 4 条用户消息**（bound 会话取 `bound.messages` 中的历史用户消息，非 bound 取 `input.history`）触发预加载，因此追问（如“再建一张”）也能继承上一轮的工具组。选区直接回答仍固定预加载保存/笔记工具（保证 `notes.create` 可用，不破坏既有选区直答用例）。上限沿用 `MAX_ENABLED_CAPABILITIES = 64`；未命中的能力仍可通过 `ice.search_capabilities` 查找并在同一回合启用。

### 3. 明确“什么时候不用工具”

系统提示新增工具使用原则：

> 工具使用：只有需要读取或写入应用数据、检索资料或操作界面时才调用工具；问候、闲聊、概念解释、通用知识问答直接回答，不要调用工具，也不要在纯问答时读取当前页面或搜索能力。

并在原有提示中保留“互不依赖的只读查询/读取并行发起；写入和界面操作按顺序”。

### 4. 回归用例

`src/lib/ice/tool-budget.test.ts`：
- 默认工具集断言改为 ≤ 20 个，校验核心检索工具存在、`review.create_flashcard` / `library.search_books` / `deps.install` 不在默认集；系统提示含「工具使用」「不要调用工具」；
- 新增“按输入预加载能力组、首轮即可直接调用闪卡工具（总请求数 2）”用例；
- 新增多意图预加载用例：打开今天复习 → `nav.*` + `review.*`；查单词 → `dictionary.lookup`；保存错题 → `study.save` + `wrongs.add`；Markdown 讲义 → `files.write/export_pdf` + `library.save_markdown`；带历史追问“再建一张”继承闪卡工具；纯概念问答不预加载写入/词典/闪卡工具。

## 验证结果

**真实模型对照（Dev，`deepseek-flash`，隔离测试库，同一请求文案）**

| 场景 | 改前 | 改后 |
|---|---|---|
| 「你好」 | 13.1 s；2 次请求；1 次工具；input 9,977 / output 251 | **0.96 s；1 次请求；0 次工具；input 2,282 / output 164** |
| 「帮我建一张闪卡，正面极限定义，反面 ε-δ 语言」 | 4.5 s；5 次请求；5 次工具；input 34,631 / output 753 | **2.64 s；2 次请求；1 次工具（`review.create_flashcard`）；input 6,119 / output 588** |

**自动化检查**
- `node scripts/dev.mjs test`（`src/lib/ice/*.test.ts` + `src/lib/chat*.test.ts` + `src/lib/contract.test.ts` + `src/lib/memory-control.test.ts`）：**21 个文件、648 项全部通过**。
- `npm run check`：**1747 files, 0 errors, 0 warnings**。
- 未运行 `npm test`（全量）与 `npm run build`：日常流程不打包；本轮改动集中在 `src/lib/ice`。

## 未做 / 风险 / 待确认

- 真实模型对照是通过 vitest 直接调 `runIceTurn`（未带伴读/快捷窗的 bound 系统提示）并走 Dev 代理，没有在 Dev 桌面窗口的完整 Ice 面板上手工复测；完整 UI 体验请用户在 Dev 里再试。
- 预加载是关键词启发式：未命中时模型仍可走 `ice.search_capabilities`（多一轮），或若模型不遵从未命中能力可能只做文字回答；规则表集中在 `manifest.ts` 的 `AUTO_ENABLE_RULES`，便于按真实使用补充。
- 未处理推理模型的思考开关/强度（不同服务商参数不统一，未安全映射）；本轮降低的是轮次、工具 schema 与提示词固定开销。
- 改动未提交，等待用户确认体验后统一处理。

## 追加修复（2026-12-25 凌晨）

### 1. 快捷对话“思考中”闪烁 / 画面抖动

录屏分析（`屏幕录制 2026-12-25 013614.mp4`）显示：顶部 `.thinking-line` 直接显示 `turn.statusText`，而桥接层把整段能力描述（如 `局部修改工作区文本文件（可用 oldText/newText…）`）写进 `statusText`，导致换行撑高、下方内容整体位移；`IceStepTrail` 摘要又在“正在思考…”与“正在调用能力 …”间来回跳，并对亚秒级步骤闪现问题图标/进度文字。

- `IcePanelWindow.svelte`：等待行固定为短标签（`正在思考…` / `正在生成…` / `正在停止…`），不再回显长步骤名；历史/新对话等单行省略。
- `IceDeskBridge.svelte`：`statusText` 不再写入长步骤标题。
- `IceStepTrail.svelte` + `iceSteps.ts`：新增 `iceStepActivity` 去掉重复进度标签；运行中只对持续 ≥200ms 的步骤显示活动文字；运行中始终显示旋转图标而不是问题图标。
- 回归：`iceChat.test.ts`、`IcePanelWindow.test.ts` 新增对应断言全部通过；在 Dev 实测长任务时顶部保持单行、步数摘要单行不重复。

### 2. 选区直接回答被 60 步检索拖住 + 忙碌时无法新开/切换对话

现象：在 Dev 快捷面板发问后出现 `60 步未完成`，期间“开始新对话/历史切换”点不动。根因：主窗口阅读页残留的文本选区被快捷窗继承 → `selectionDirect` 为 true，检索工具全部被关闭，模型仍反复调用 `library.search_articles`（不同 query 绕过相同参数去重），直到 `ICE_MAX_ROUNDS=120` 的 60 步显示上限；期间 `busy=true`，按钮被禁用。所有调用均被拒绝，未修改任何数据。

- `IceDeskBridge.svelte`：快捷窗构造上下文时剥离 `selection`（选区只属于阅读页自身的选区提问流程）。
- `src/lib/ice/turn.ts`：选区直答模式下，若模型连续两轮只调用被关闭的检索工具，则不再继续循环，改为无工具请求一次并返回直答（首轮后也会追加“不要再调用工具”的中文提示）。同时精简了直答请求的消息，剔除 `tool` 角色消息以避免兼容问题。
- `IceDeskBridge.svelte` + `IcePanelWindow.svelte`：运行中点击“开始新对话”或历史对话会中止当前回合并在 `finally` 中切换会话；按钮仅在有待确认授权时禁用。
- 回归：`chat-v1.test.ts` 新增“选区直答中模型持续调用已关闭工具时 3 次请求内直接回答且末次请求不带 tools”；`IcePanelWindow.test.ts` 新增运行中可新开/切换会话用例。

验证：`chat-v1.test.ts` 8 项、`IcePanelWindow.test.ts` 7 项、`runtime.test.ts` 46 项、`tool-budget.test.ts` 8 项、`iceChat.test.ts` 10 项全部通过；`npm run check` 1748 files，0 errors / 0 warnings。未重新在 Dev 桌面窗口发真实提问复测（避免再次打断用户正在使用的快捷窗），待用户日常使用确认。
