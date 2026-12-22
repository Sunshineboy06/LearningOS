# NEEDS zcode-z2（需要 core / 其他工作流配合或后续处理的缺口）

- 阻塞项：无。Z2 在自身可写文件内完成根级 Ice 宿主、页面上下文、effect 队列、独立阅读路由与 Z1/Z5 接线；`npm run check` 0 errors / 0 warnings，定向测试 67/67 通过。

## 1. 其余页面的语义页面动作（后续增强，非阻塞）

- 现状：`availablePageActions` 目前真实可用的动作只有：
  - 阅读空间首页：`open_daily_push` / `open_shelf` / `open_discover` / `open_import`（真实点击 Z5 `ReadingHomeView` 的 tab 并校验面板可见）；
  - 所有非英语 Coach 页面：`open_ice`（展开根级 Ice 面板）；
  - 页面注册了伴学面板时：`open_companion`（调用 `openCompanion()` 打开该页侧边/浮层伴学）。
- 缺口：课堂 / 课程详情 / 阅读器 / 备考 / 复习 / 足迹等页面尚未注册自己的语义动作（如 `scroll_to_note`、`start_quiz`），因此 `ui.focus/highlight/scroll/open_panel` 对这些页面会诚实返回「当前页面没有这个动作」。
- 接口已预留：`IceHost.svelte` 接受可选 `actions?: Record<string, IcePageAction>`（定义在 `src/components/ice/host/types.ts`，支持 `run/resolve/focus/scroll/highlight`），当前 App.svelte 未传入额外动作；后续可在对应视图暴露 `data-ice-action` 或由 App/视图传入动作表，不需要改 core。

## 2. 英语阅读书架仍复用未改动的 `LibraryView.svelte`（Z5 范围内可选优化）

- 现状：`#/english?tab=read` 渲染既有 `LibraryView.svelte`（Z5 未改动该文件），它把 `role === 'english-reading'` 放在「英文阅读」分组，但「其他资料」分组仍列出所有 `role === 'course-material' && !spaceId` 的文章，其中会包含现在归入通用阅读命名空间（`readingNamespace: 'reading'`）的文章。
- 影响：独立阅读空间（`#/reading` → `ReadingHomeView` 使用 `listReadingArticles('reading')`）数据正确；仅英语板块的旧书架二次分组会重复显示通用阅读文章。
- 建议（Z5 后续）：若保留 `LibraryView` 作为英语阅读书架，将其筛选改为 `listReadingArticles('english')` 或按 `readingNamespace === 'english'` 过滤；Z2 未改 Z5 文件。

## 3. 阅读空间 tab 的浏览器前进/后退同步（Z5 组件边界，非阻塞）

- 现状：`ReadingHomeView` 只在初始化时读取 `initialTab` / hash `?tab=`；Z2 在 `onTabChange` 时用 `replaceCurrentHash` + `route` 同步 URL，并在 `#/reading?tab=...` 冷启动时传 `initialTab`。
- 缺口：已经停留在 `#/reading` 时通过浏览器前进/后退或外部 hash 变更切换 `?tab=`，组件内部 tab 不会跟随（因为未重新挂载且组件不监听 prop/hash 变化）。未采用强制 `{#key}` 重挂载以免每次点 tab 都重新拉取数据。
- 建议（Z5 后续，可选）：组件内监听 `window.hashchange` 或 `$effect` 响应 `initialTab` 变化；不阻塞当前功能。

## 4. 悬浮球步骤进度环为不确定态（core/宿主信息边界）

- 现状：UI 宿主只能从 `IceUiEffect` 与 `stepLabel` 得知当前步骤；`gateway` 是逐步调用 UI handler（每次一步），总步数未知，因此运行中步骤环为不确定旋转环 + 当前步序号/标签（如 `1 · 打开课堂`），完成后显示实心环 + `已完成 N 步`。
- 若后续希望像设计稿 `1/3 打开课堂` 一样显示确定比例，需要 core 在 `IceUiEffect.params` 或步骤事件中提供总步数/批次信息，或由 Z1 的 `onEvent(step)` 通过共享状态同步给宿主。当前行为诚实、不伪造百分比。

## 5. Core `IcePageContext.route` 快照会去掉查询串（仅为记录，不是问题）

- 观察：当前 `src/lib/ice/context.ts` 的 `snapshot()` 会把 `route` 的 `?query` 去掉（如 `#/reading?tab=shelf` 存为 `#/reading`），并把 `tab: 'shelf'` 单独保留；内部导航回执校验使用宿主完整 route（含 query），`gateway` 接受 `#/` 前缀并校验 page/ids。
- 影响：`getIcePageContext().route` 为路径形式，`tab` 字段仍准确；Z1 已读取同一份上下文。无需修改 core，仅提示模型看到的 `route` 不带 query。

## 6. 未做的可选事项（如实记录）

- 未把 Z8 `AnimatedBackground` / `TransitionPanel` 接入主导航选中态 / 页签切换：避免改动既有导航 DOM/样式与首屏逻辑；Z8 原语已由 Z1/Z5 组件实际使用，且 `npm run check` 无警告。
- 未新增完整 `App.svelte` 挂载测试：仓库原无 App 测试，App 依赖大量视图与 IndexedDB 初始化；路由与根级宿主行为通过 `routes.test.ts` + `HostHarness.svelte`（模拟 App 路由提交与最小页面 DOM）覆盖，避免重型 mock 造成不稳定。
- `nav.open_english_coach` 带 `sessionId` 时通过 `writeEnglishCoachHandoff({sessionId, articleId:'english-coach-session', text:'恢复已有英语会话'})` 复用 Z1/EnglishView 已有会话打开通道；`gateway` 已先校验 session 存在，极端竞态下若会话在打开前被删可能按兜底新建会话（建议后续 EnglishView 支持 `#/english?session=` 直开，可移除该兜底）。
