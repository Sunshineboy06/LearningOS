# ui-shell 报告 — Wave 2 外壳与导航（A3 命令面板 / A4 位置记忆 / F3 角标 / 打印样式）

## 1. 本次做了什么

### 1.1 `src/components/CommandPalette.svelte`（新建，A3 全局命令面板）
- 固定 Props：`{ open: boolean; onClose: () => void; onNavigate: (hash: string) => void }`。
- 打开时自动聚焦搜索框；`Esc`、点击遮罩、面板内「Esc」按钮均可关闭；关闭后把焦点归还给打开前的元素。
- 模态语义：`role="dialog" aria-modal="true"`、`role="combobox"` + `role="listbox"` + `role="option"`，带 `aria-activedescendant`；
  `Tab` / `Shift+Tab` 焦点被限制在对话框内；`↑` / `↓` / `Home` / `End` / `Enter` / `Esc` 全键盘可用。
- 实时加载并模糊匹配 4 个分区（带分区标题与命中计数）：
  1. **页面入口**：阅读书架、学科空间、统一复习、英语词本、发现站点、学习足迹、分析统计、消息提醒、全局检索、文档转换、系统设置；
  2. **学科空间**：`listSpaces({ includeArchived: false })` 的全部活跃空间（含门类/考试日期/星标）；
  3. **阅读材料**：`listArticles()` 的全部未删除材料（按 `lastPage` 精准跳页、按 `studyStatus`/`progress` 展示进度）；
  4. **快捷操作**：切换 4 套主题（书房/晨雾/薄荷/晴紫，标记「当前」）、前往回收站、前往数据备份与恢复、配置 AI 服务商与预算。
- 无结果时提供「前往全局知识库深度检索」兜底按钮。

### 1.2 `src/components/Icon.svelte`（扩展）
- 原有 30 个图标名与路径**一字未改**（仅在类型联合与模板末尾追加）。
- 新增 16 个图标：`spaces`, `timeline`, `analytics`, `bell`, `convert`, `command`, `panel-left`, `panel-right`,
  `columns`, `rotate`, `pin`, `archive`, `brain`, `calendar`, `award`, `keyboard`。

### 1.3 `src/App.svelte`（重构，双主线全局外壳）
- **路由系统**：支持 hash + query 参数（`#/read/<id>?page=3`、`#/spaces/<id>?tab=knowledge`、`#/settings?tab=backup|trash|ai|account`）；
  `#/` 同步导入 `LibraryView` 保持极速首屏，其余 14 个视图全部 `await import(...)` 懒加载并做在途去重 + 竞态序号保护。
- **视图 Props 严格按简报契约**：`ReaderView`（`articleId/initialPage/onBack/onGoSettings/onOpenSpace`）、
  `SpacesView`（`onOpenSpace`）、`SpaceDetailView`（`spaceId/initialTab/onBack/onOpenArticle/onGoSettings/onTabChange`）、
  `ReviewView`、`WordsView`、`SitesView`、`TimelineView`、`AnalyticsView`、`NotificationsView`、`SearchView`、
  `ConvertView`、`SettingsView`、`ImportView`、`PrivacyView`。
- **顶栏胶囊双主线**：阅读 / 空间 / 复习（角标 = `dueCount() + dueFlashcardCount()` 合并总到期）/ 记录（浮层菜单：学习足迹、分析统计、消息提醒，带未读红点）/
  工具（浮层菜单：全局检索、文档转换、英语词本、发现站点）/ 设置。右侧为命令面板按钮（`Ctrl+K`/`⌘K` 提示）+ 提醒铃铛（未读红点直达 `#/notifications`），
  完整保留同步状态点与离线徽章。
- **移动端底栏** 5 核心项：阅读 / 空间 / 复习（带角标）/ 检索 / 更多（唤起 `CommandPalette`）。
- **A4 位置记忆**：每次路由变化 `saveSectionRoute(section, hash)`；点击「空间」或「记录/工具」主按钮时，
  若当前不在该板块且有合法记忆子路由则恢复上次位置，否则回到板块根页（已在板块内的子页时再次点击回到根页）；
  每次路由变化同时 `recordPageView(path, { title, spaceId?, articleId? })` 供 G3 近 14 天访问排行。
  `SpaceDetailView.onTabChange` 用 `history.replaceState` 同步 `?tab=` 并更新板块记忆。
- **F3 提醒角标**：初始化调用 `refreshNotifications()` + `unreadNotificationCount()`；订阅
  `onWordsChanged` / `onFlashcardsChanged` / `onSpacesChanged` / `onPlannerChanged` / `onProvidersChanged` /
  `onTrashChanged` / `onNotificationsChanged` 做 220ms 防抖重算与红点刷新；`NotificationsView.onUpdated` 与 `ReviewView.onReviewed` 回调刷新。
- **沉浸阅读**：`route.name === 'read'` 时隐藏全局顶栏，但全局 `Ctrl/Cmd+K` 仍可用（输入焦点外生效，焦点在输入框内不劫持）。
- 浮层菜单支持悬停展开、点击固定、点击外部 / `Esc` 关闭，键盘可达（`role="menu"` / `role="menuitem"`）。

### 1.4 `src/styles/app.css`（仅追加）
- 追加通用弹窗/聚焦细节：模态对话框打开时 `body` 滚动锁定、对话框 `overscroll-behavior: contain`、
  `role="option"`/`role="menuitem"` 键盘态样式、命令面板与浮层的细滚动条。
- 追加 `@media print`：A4 页边距、隐藏顶栏/底栏/浮层/命令面板/非打印按钮（`.no-print`、`[data-no-print]`、`.print-hide`）、
  白底黑字、去阴影与毛玻璃、表格/引用/代码块边框统一、外链打印真实 URL、`.print-sheet` 排版区去外框、
  标题不与正文分页、代码/表格/图片 `break-inside: avoid`、`.print-only` 反向显隐。
- **原有 197 行样式全部保留，未删改一行。**

## 2. 没有做什么及原因
- 未改动 `src/views/**`、`src/lib/**`、`package.json`、`vite.config.ts` 等任何非本人独占文件。
- 未在 `App.svelte` 中为「记录/工具」浮层做移动端特化（移动端已由底栏「更多」→ 命令面板覆盖全部页面）。
- 未实现面板内 `Ctrl+K` 的二次打开（面板已打开时 `Ctrl+K` 与 `Esc` 等价关闭，避免重复监听）。

## 3. 验证命令与结果（如实记录）
```
pwsh -NoProfile -Command "Set-Location 'c:\Users\21715\Desktop\learningosNext'; npm run check"
→ svelte-check found 13 errors and 0 warnings in 1 file（exit 1）

pwsh -NoProfile -Command "Set-Location 'c:\Users\21715\Desktop\learningosNext'; npm test"
→ Test Files 35 passed (35)；Tests 371 passed (371)（exit 0）
```
`npm run build` 未执行：当前 `svelte-check` 仍有 13 个「模块不存在 / Props 尚未升级」错误，构建必然失败，
故按规则不声称构建通过。

### 13 个 check 错误全部为**等待其他 UI 工程师落盘 / 升级**的联调项，本人的 4 个文件自身 0 警告 0 独立错误：
1. `Cannot find module './views/SpacesView.svelte'`（×2：类型声明 + 动态导入）— 等 `@ui-spaces`；
2. `Cannot find module './views/SpaceDetailView.svelte'`（×2）— 等 `@ui-spaces`；
3. `Cannot find module './views/AnalyticsView.svelte'`（×2）— 等 `@ui-insights-tools`；
4. `Cannot find module './views/SearchView.svelte'`（×2）— 等 `@ui-insights-tools`；
5. `Cannot find module './views/ConvertView.svelte'`（×2）— 等 `@ui-insights-tools`；
6. `LibraryView` 尚未接受 `onOpenSpace` / `onNavigate` — 等 `@ui-reader` 按 #31 升级 Props；
7. `ReaderView` 尚未接受 `initialPage` / `onOpenSpace` — 等 `@ui-reader` 按 #31 升级 Props；
8. `SettingsView` 的 `focusSection` 仍为 `'ai' | 'account' | null`，未含 `'backup' | 'trash'` — 等 `@ui-insights-tools` 按 #33 升级 Props。

## 4. 已知问题
- 上述 8 类共 13 个联调错误需在其他 UI 工程师文件落盘后由 `verifier-ui` 统一复测；在那之前 `npm run check` / `npm run build` 无法全绿。
- 命令面板的学科空间与阅读材料列表在每次打开时重新查询（保证数据新鲜）；数据量极大时可能有短暂加载态（已有 `loading` 提示与竞态保护）。

## 5. 请求
- `@ui-spaces`：落盘 `SpacesView.svelte`、`SpaceDetailView.svelte`（Props 按 #32 契约）。
- `@ui-insights-tools`：落盘 `AnalyticsView.svelte`、`SearchView.svelte`、`ConvertView.svelte`；
  并把 `SettingsView` 的 `focusSection` 扩为 `'ai' | 'account' | 'backup' | 'trash' | null`、补 `onNavigate?: (hash: string) => void`。
- `@ui-reader`：`LibraryView` 补 `onOpenSpace?: (id, tab?) => void` 与 `onNavigate?: (hash) => void`；
  `ReaderView` 补 `initialPage?: number` 与 `onOpenSpace?: (id, tab?) => void`。
- `@coordinator`：待上述文件齐备后，由 `verifier-ui` 跑全量 `npm run check` / `npm test` / `npm run build` 并复审本报告第 3 节结论。
