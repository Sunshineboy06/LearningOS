# Z1 状态（Ice Chat 体验、角色占位与输出动画）

- 状态：完成（P0 全部完成；可选 P1 Coach 视觉对齐完成）
- 最后更新：2026-12-22

## 改动文件

- `src/components/CompanionPanel.svelte`
- `src/components/CompanionPanel.test.ts`
- `src/components/ChatWelcome.svelte`
- `src/components/ChatWelcome.test.ts`
- 新增 `src/components/ice/avatar/iceAvatarMachine.ts`
- 新增 `src/components/ice/avatar/IceAvatar.svelte`
- 新增 `src/components/ice/avatar/IceAvatar.test.ts`
- 新增 `src/components/ice/avatar/index.ts`
- 新增 `src/components/ice/progress/iceProgress.ts`
- 新增 `src/components/ice/progress/IceGenerationProgress.svelte`
- 新增 `src/components/ice/progress/IceGenerationProgress.test.ts`
- 新增 `src/components/ice/progress/index.ts`
- 新增 `src/components/ice/chat/iceSteps.ts`
- 新增 `src/components/ice/chat/IceStepTrail.svelte`
- 新增 `src/components/ice/chat/IceToolSteps.svelte`
- 新增 `src/components/ice/chat/IceCopyButton.svelte`
- 新增 `src/components/ice/chat/iceChat.test.ts`
- 新增 `src/components/ice/chat/index.ts`
- P1 可选：`src/components/english/coach/CoachComposer.svelte`、`CoachMessage.svelte`、`CoachHome.svelte`、新增 `CoachVisual.test.ts`
- 未修改 `src/lib/**`、`package.json`/lock、`EnglishView.svelte`、Z8 `src/components/motion/**`，未做任何 git 操作。

## 已完成内容

### Ice 对话体验（CompanionPanel）
- 标题/欢迎/输入提示统一为 Ice：调用方传入旧标题 `AI 伴学` / `备考问答` 时显示 `Ice`（副标「个人管家」）；调用方传入的 `英语 Coach` 等自定义标题原样保留。
- 简洁头部：IceAvatar + 标题/会话名 + 紧凑操作区（回忆选中、三分钟回忆、新对话、思考方式、收起）；「新对话」保留输入框草稿与附件，清空当前会话并回到欢迎态。
- 紧凑输入区：底部 composer 卡片 + `BorderTrail` 聚焦/生成中提示；Enter 发送/Shift+Enter 换行、语音、附图、停止/发送均保留；`aria-label`/placeholder 提示询问 Ice/调用方标题。
- 工具步骤折叠：旧学习工具事件用 `IceToolSteps` 包成 `<details>` 紧凑行（运行中/失败展开，完成默认收起）；Ice runtime `step` 事件用 `IceStepTrail`（AnimatedList 入场、running 状态、耗时、结果/失败原因，不把失败显示成成功）。
- 消息操作：保留原引用、回忆、结果卡、未懂标记、存笔记/闪卡、撤回修改/重新发送；助手消息新增简洁「复制」按钮（`IceCopyButton`）。
- 等待/流式动画：实时回复使用统一 `IceGenerationProgress`（阶段文案、TextShimmer、骨架/轨道占位、流式 Markdown、成功/失败/取消态）；`IceAvatar` 状态由发送/思考/工具/导航/流式/完成/失败/取消事件驱动。
- 滚动稳定：新增 `stickToBottom` 跟踪；仅当用户原本接近底部时自动跟随，并用 `requestAnimationFrame` 合并滚动写入；用户上滑后不再被拉回；`overflow-anchor: none` + 轻量消息入场（减少动效关闭）。
- `prefers-reduced-motion`：CompanionPanel、IceAvatar、IceGenerationProgress、IceStepTrail、IceToolSteps 及 Z8 原语均尊重减少动效。

### 持久化 Ice 入口（CONTRACT.md）
- `send()` 在 `getIcePageContext()` 可用时向 `sendChatMessageStream` 传入 `ice: { context, onEvent }`，只发送一次请求，不调用 `runIceTurn`；`onDelta` 继续渲染文字，`onEvent` 只更新步骤、头像状态（并在 `done.result.steps` 兜底合并步骤），避免双写；未取到上下文时保留原调用行为。
- 兼容原有 `onToolEvent`（旧学习工具轨迹）与 Ice `step` 事件（新执行步骤）。
- 测试覆盖：`ice.context` 来自 `getIcePageContext()`、`onEvent` 驱动 navigating/tool/speaking/done、步骤轨迹、流式显示、仅调用一次。

### 可替换角色与统一生成进度
- `IceAvatar`：纯 Svelte/CSS 静态占位（可传 `image`/`imageAlt` 未来替换立绘），状态 `idle/thinking/tool/navigating/speaking/done/error/cancelled`，`data-ice-avatar`、`data-state`、`role="img"`/`aria-label`，装饰模式隐藏读屏；CSS 动画只用 transform/opacity/filter，`prefers-reduced-motion` 全停用。
- `iceAvatarMachine`：纯函数状态机 `nextIceAvatarState` / `applyIceStreamEventToAvatar` / `isNavigationStep`（`nav.*`/`ui.*`/英语转交视为 navigating），由结构化事件驱动，不读取自然语言。
- `IceGenerationProgress`：可复用于 Ice 与其它生成任务（大纲/试卷/摘要/文件预览等），阶段 `idle/thinking/tool/organizing/streaming/done/error/cancelled`，支持自定义标题/提示、流式内容、骨架占位、错误消息、可重试按钮；只显示真实阶段，不渲染伪造百分比；`role="status"` / 错误 `role="alert"`，无 `%` 数字；活动文案用 Z8 `TextShimmer`。
- 三个 `index.ts` 统一导出：`IceAvatar`/状态机、`IceGenerationProgress`/阶段助手、`IceStepTrail`/`IceToolSteps`/`IceCopyButton`/步骤助手。

### ChatWelcome 与 Z8 原语接入
- `ChatWelcome` 默认 speaker 改为 `Ice`，欢迎文案（自由/课堂/备考/阅读）加入 Ice 身份且保留既有句式与前缀；speaker 用 Z8 `BlurText` 入场；原有逐字 `.tw-char` 动画与减少动效保留。
- Z8 就绪后直接按 `src/components/motion/index.ts` 导入：`TextShimmer`（生成进度）、`AnimatedList`（Ice 步骤）、`BorderTrail`（CompanionPanel 与 Coach 输入框）、`BlurText`（欢迎角色/Coach 首页标题）；未改任何 Z8 文件。

### 可选 P1：Coach 视觉对齐（保留全部 Coach 卡片/交互/测试）
- `CoachComposer.svelte`：输入框外层加 `BorderTrail`（聚焦/发送中激活），紧凑圆角卡片与 Ice composer 一致，发送/`@ 英语读` 逻辑不变。
- `CoachMessage.svelte`：Coach 消息头部加静态 `IceAvatar`（name=Coach，装饰模式），保留全部卡片/工具记录/判题/批改/发音/表达库/画像与文案。
- `CoachHome.svelte`：品牌行加 Coach 头像，首页标题用 `BlurText` 入场，学习记录/读取加载文案用 `TextShimmer`；所有交互与文案保持。
- 未改 `EnglishView.svelte`。

## 测试命令与结果

1. Z1 P0 定向：
```
npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts --maxWorkers=2 --minWorkers=1
→ Test Files 5 passed (5), Tests 59 passed (59), 退出码 0
```
2. P1 Coach 回归 + 新增视觉测试：
```
npx vitest run src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1
→ Test Files 3 passed (3), Tests 34 passed (34), 退出码 0
```
3. 类型检查：
```
npm run check
→ svelte-check found 0 errors and 4 warnings in 1 file
```
4 条警告全部在他人文件 `src/components/ice/host/HostHarness.svelte`（Z2 归属，state_referenced_locally），Z1 文件 0 错误 0 警告；未修他人文件。

未运行全量 `npm test` / `npm run build`（按要求只做定向验证）。

4. 领队复核（03:25）：
```
npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1
→ Test Files 8 passed (8), Tests 93 passed (93)
```
复核发现跨工作流回归：`FREE_PATTERNS` 变体 0/1 不含「自由问答」，导致既有 `ReaderChatPanel.test.ts` 的 `/自由问答/` 断言随随机 seed 偶发失败。已在 `ChatWelcome.svelte` 三个 free 变体都保留「自由问答」并保持 Ice 口径；复跑 `ReaderChatPanel.test.ts` + `ChatWelcome.test.ts` → 2 文件 24/24 通过。

## 未完成 / 遗留与说明

- `CompanionPanel` 的上下文提示行仍为 `AI 会参考：...`：既有测试 `renders the full context hint...` 明确锁定该文本，为保持既有测试通过未改；输入框/标题/欢迎语/placeholder 已切换 Ice。若后续统一文案可同步更新该测试。
- Ice 执行步骤目前只在当轮会话内展示（`IceStepTrail`），刷新后持久化研究结果仍走既有 `studyResults` 卡片；契约未提供持久化 Ice 步骤字段，已记入 `NEEDS-z1.md`。
- `EnglishView.svelte` 的 pending 气泡仍显示原文案「正在思考…」，按边界未改（已在 `NEEDS-z1.md` 记录可选后续）。
- 既有其他工作树警告（目前为 Z2 `HostHarness.svelte`）与 Z1 无关。
