# NEEDS p2-A（跨文件缺口 / 后续建议）

- 阻塞项：无。工作流 A 在可写范围内已完成 Z2 宿主/路由 P2 修复；定向测试 12 文件 90/90 通过，`App.svelte` Svelte 编译无警告。

## 1. `EnglishView.svelte`：精确会话回执与 handoff 同路由消费（非阻塞，Z2/App 已做边界变通）

- 现状：`EnglishView.svelte` 只在 `onMount` 的 `boot()` 里读取一次 `sessionStorage` handoff，且会立即 `clearEnglishCoachHandoff()`；组件不监听 `#/english` 的 prop/hash 变化，也没有暴露当前 `sessionId` 的 DOM 属性或打开回调。
- 本工作流做法（未改该文件）：
  - App 在 `prepareIceNavigation` 写 handoff 后，`navigateForIce` 对带 `sessionId` 的 `english_coach` 导航递增 `englishCoachViewKey`，通过模板 `{#key}` 重挂载 `EnglishView`，让同路由 handoff 也能被 `onMount` 消费；
  - abort / 路由加载失败 / 工作区未出现时调用 `clearEnglishCoachHandoff()` 清理陈旧 handoff；
  - 用 `waitForEnglishCoachWorkspace` 检查真实 DOM（`.main-area .english-coach-page` 存在、无 `.coach-loading`、存在 `.coach-workspace`），失败返回 `英语会话未打开`。
- 缺口/建议：
  1. `EnglishView` 在根元素或 workspace 上暴露 `data-session-id={detail.session.id}`（或提供 `onSessionOpened(sessionId)` 回调 / 接受 `sessionId` prop 并在变化时消费 handoff）；这样 App/Ice 回执可以精确校验「打开的是请求的会话」，而不仅是「工作区出现」。
  2. 若希望避免整组件重挂载，可让 `EnglishView` 监听 `hashchange`/`popstate` 或新增的 `handoffNonce` prop，在已挂载时消费新 handoff；当前重挂载方案在现有组件边界内可用，但会丢失当前草稿输入焦点等瞬时 UI 状态（草稿由组件在 `onDestroy` 时 flush 保存）。

## 2. 选区提示文案（UI 边界，`CompanionPanel.svelte`）

- QA 建议在 UI 明示「选区会发送给模型」。本工作流已将 `pageContext.readSelectionText` 收窄到 `.main-area` 并排除表单控件/可编辑区域，但 `CompanionPanel.svelte` 属于 D/Z1 可写文件，未修改；如需该提示，请在 `CompanionPanel` 的上下文/输入区文案中补充。

## 3. 双入口/双面板策略（QA Z2 P2，仍未关闭）

- 课堂/备考/阅读页同时存在页面侧边伴学面板与根级 Ice 球/面板的问题不在本任务 A 1–5 清单内，本工作流未改；仍建议协调者明确产品策略（例如有侧边伴学的页面隐藏根级 orb，或统一由根面板走页面会话），再决定是否需要改 `App.svelte`/各页面。

## 4. `ReadingHomeView` / `LibraryView` 协调确认（B 已落盘）

- 本工作流测试期间观察到 B 已在 `src/views/ReadingHomeView.svelte` 添加 `initialTab` prop effect 与 `hashchange`/`popstate` 同步，在 `src/views/LibraryView.svelte` 添加 `namespace?: 'english' | 'reading'`；App 已传 `namespace="english"`，两者一致。
- 若后续 B 调整 `ReadingHomeView` 的默认 tab 行为（当前 `initialTab` 为 `undefined` 时 B 的 prop effect 不重置，依赖 hash 值或已有 tab），请保持 `#/reading` 回归 `daily` 的行为，避免与 App 的 route 同步出现边界差异。

## 5. 测试覆盖建议

- 当前未挂载整棵 `App.svelte`：路由懒加载拆分/失败重试/英语 handoff 编排通过真实 `ReadingHomeView`/`EnglishView` 集成测试、`coachHandoff` 单测与 Svelte 编译检查覆盖。若后续具备 App 级测试环境（mock 掉 IndexedDB/视图依赖），建议补：
  - `#/english` 仅加载 `EnglishView`、`#/english?tab=read` 仅加载 `LibraryView`，其中一方 chunk 失败不阻塞另一方；
  - 阅读路由 chunk 失败显示重试并可在恢复后进入；
  - 同路由 `english_coach` + `sessionId` handoff 导航 abort 时 `sessionStorage` handoff 被清理且回执为 `已取消`。

## 6. 浏览器动态 import 失败重试边界（记录，无需改契约）

- `preloadView` 失败后会清除 inflight 缓存并允许点击「重试」再次调用 `import()`；若浏览器/WebView 缓存了失败的 chunk 模块解析结果，再次 `import()` 可能仍失败，需要整页刷新。若后续在真实发布环境遇到该问题，可在构建/Service Worker 层处理，当前未改构建配置。
