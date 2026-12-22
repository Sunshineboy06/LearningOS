# NEEDS P2-B（需要 App/A 工作流或后续配合）

- 日期：2026-12-22
- 对应工作流：ZCode P2 工作流 B（Z5 阅读链接与 tab 同步）

## 1. App.svelte 需要给英语阅读书架传 `namespace="english"`（A 工作流 / App 接线，必须）

- 现状：`src/App.svelte` 中 `{:else if route.name === 'english' && route.tab === 'read' && LoadedLibrary}` 渲染 `<LoadedLibrary ... />` 时，截至本记录写入时尚未传入 `namespace` prop。
- 本次已在 `src/views/LibraryView.svelte` 定义并实现可选 prop：
  - `namespace?: 'english' | 'reading'`
  - 传入 `namespace="english"` 时只显示英语阅读命名空间文章（规则同 core `listReadingArticles`，并排除已归属课程的 `spaceId` 资料）；不传时保持原有展示行为。
- 需要的接线（A 在工作流 A 中从 `src/App.svelte` 完成）：

```svelte
{:else if route.name === 'english' && route.tab === 'read' && LoadedLibrary}
  <LoadedLibrary
    namespace="english"
    onOpenArticle={openArticle}
    onOpenSpace={openSpace}
    onGoReview={() => navigate('/review?tab=words')}
    onGoSettings={goToSettings}
    onPreloadReader={preloadReaderBundle}
    onPreloadReview={() => void preloadView('review')}
    onPreloadSettings={() => void preloadView('settings')}
  />
```

- 未接线前的影响：`#/english?tab=read` 的英语书架仍会按旧逻辑列出通用阅读文章（`readingNamespace: 'reading'` 且未归属课程的文章会进入「其他资料」）。阅读空间 `#/reading` 使用 `ReadingHomeView`（`listReadingArticles('reading')`），不受影响。

## 2. ReadingHomeView 同步已自包含，App 现有接线可保留（无需额外改动）

- `ReadingHomeView` 现已：
  - 响应 `initialTab` prop 变化（合法值才切换，不回调 `onTabChange`）；
  - 监听 `window` 的 `hashchange` / `popstate`，在 `#/reading?tab=...` / `#/library?tab=...` 同路由下同步内部 tab，裸 `#/reading`、无 tab 或非法 tab 回到 `daily`，其他路由忽略；
  - 点击 tab 仍调用 `onTabChange`；相同 tab 跳过，避免与 App `replaceCurrentHash` 形成死循环。
- App 的 `initialTab={route.name === 'reading' ? route.tab : undefined}` 与 `onTabChange={handleReadingTabChange}` 可原样保留；`#/reading` 作为 `daily` 的规范 hash 与组件处理一致。
- A 负责的 effectQueue/导航回执请按真实 DOM 校验 `aria-selected="true"` 与对应 `[data-panel]` 可见；本次测试已覆盖真实 `aria-selected` 与 `[data-panel]` 断言。

## 3. 可选后续：ReadingImport 文件/链接导入改用 `readingNamespace`（非阻塞）

- `src/lib/import/index.ts` 的 `ImportOptions` 现已支持 `readingNamespace`，但 `ReadingImport.svelte` 的文件/链接导入仍使用既有变通：先 `importFile` / `importFromUrl`，再 `updateArticleMeta({ roleOverride: 'course-material' })`。
- 本次任务范围为阅读链接与 tab 同步/书架过滤，未扩大改动导入链路；该变通的有效命名空间仍为 `reading`，与 `LibraryView` 过滤规则兼容。
- 如后续需要更纯正的命名空间，可将 `ReadingImport.svelte` 中两处调用改为 `importFile(file, { readingNamespace: 'reading' })` / `importFromUrl(url, { readingNamespace: 'reading' })`（需先确认 core 的 `importFile`/`importFromUrl` 类型导出已同步支持，当前运行时已有该选项）。

## 4. 说明：LibraryView `namespace="english"` 会排除哪些内容

- 按 core `listReadingArticles` 判定：`(article.readingNamespace ?? (article.role === 'english-reading' ? 'english' : 'reading')) === 'english'`，并排除 `spaceId` 已归属课程的资料。
- 因此英语书架会显示：显式 `readingNamespace: 'english'` 的文章、`roleOverride: 'english-reading'` / 自动判定为 `english-reading` 的未归属课程文章。
- 不会显示：`readingNamespace: 'reading'` 的通用阅读文章、未归属课程的普通 `course-material` 文章（有效命名空间为 `reading`）、已归属课程的资料。
- 如产品希望英语书架额外保留一个其他资料入口，需另给明确设计；当前按任务要求优先保证通用阅读文章不混入。

## 5. 其他阅读入口检查结果

- `TodayView.svelte`、`TodayReadingEntry.svelte` 及 `src/components/reading/**` 其余文件未发现指向 `#/english` 的链接或入口（`TodayReadingEntry` 只有「英语精读材料仍在英语板块」说明文字，无链接）；无需 App 配合。
