# Z5 状态（独立阅读空间 / 每日推送 UI / Today 卡片）

- 状态：完成（Z5 文件与定向测试全部通过；Z2 路由接线待 Z2 按下方说明接入；全树 `npm run check` 最终复跑被其他工作流并行改动阻塞，见下方记录）
- 日期：2026-12-22

## 改动文件（均在 Z5 独占范围内）

新建：

- `src/views/ReadingHomeView.svelte`：独立阅读空间首页（今日推送 / 书架 / 发现 / 导入 四个 tab）
- `src/views/ReadingHomeView.test.ts`
- `src/views/TodayView.test.ts`
- `src/components/reading/bookshelfClient.ts`：CONTRACT 中 `getBookshelfDaily` / `refreshBookshelf` / `getBookshelfSettings` / `setBookshelfSettings` 的薄适配层；默认走真实 `src/lib/index.ts` 导出，测试可注入确定性 client
- `src/components/reading/pushState.ts`：今日推送「保存 / 不感兴趣」本地偏好（localStorage，key `lo.reading.push.saved.v1` / `lo.reading.push.dismissed.v1`；storage 不可用时降级内存）
- `src/components/reading/DailyPushCard.svelte`：推送卡片（标题/来源/作者/摘要/预计阅读时长/保存/开始读/不感兴趣；纯文本渲染；使用 Z8 `SpotlightCard`）
- `src/components/reading/DailyPushPanel.svelte`：今日推送状态与操作（加载、进页按日期检查一次、立即刷新 `{force:true}`、真实阶段文案 + 不确定进度条、失败原因、设置表单、关闭/开启推送、空态、离线可读；列表使用 Z8 `AnimatedList`）
- `src/components/reading/DailyPushPanel.test.ts`
- `src/components/reading/ReadingShelf.svelte`：通用阅读书架（仅 `listReadingArticles('reading')`；继续阅读、搜索、打开、删除确认、缺原件补回、空态、英语板块链接）
- `src/components/reading/ReadingImport.svelte`：导入（粘贴正文 → `createArticle(..., readingNamespace:'reading')`；文件/网页链接/书签/拖拽导入；文件与链接导入后 `updateArticleMeta({roleOverride:'course-material'})` 归入通用阅读，见 NEEDS-z5.md）
- `src/components/reading/DiscoverPane.svelte`：复用 `components/sites.ts` 的分组/等级过滤/外链语义（沿用 `lo.sites.level`），保留 `#/sites` 完整发现页链接
- `src/components/reading/TodayReadingEntry.svelte`：Today 的「今日推送 · 独立阅读」入口卡片与「添加资料 / 导入」入口
- `src/components/reading/TodayReadingEntry.test.ts`

修改：

- `src/views/TodayView.svelte`：仅追加 `TodayReadingEntry` 卡片（位于既有 `.next` 卡片之后），未改既有数据加载/动作逻辑，未改 `src/App.svelte`

未修改（保留既有能力与测试）：

- `src/views/LibraryView.svelte`、`src/views/SitesView.svelte`（保持原样，`LibraryView.test.ts` 2/2 通过；新阅读空间保留同等导入/发现/书架能力与链接语义）

## 实现要点

- **命名空间分离**：通用阅读只查询 `listReadingArticles('reading')`；`readingNamespace:'reading'` 的文章由 core 分类为 `course-material` 并归入 reading 命名空间，不会出现在英语阅读列表；英语精读材料仍走 `#/english` 英语板块，不混入通用书架。
- **今日推送**：
  - 进入今日推送页时按 CONTRACT 调用 `refreshBookshelf()`（无 `force`）检查一次；手动「立即刷新」传 `{force:true}`。
  - 刷新中只展示真实阶段文案（`正在按本地日期检查今日推送…` / `正在读取 N 个来源并提取正文…`）与不确定进度条（无 `aria-valuenow`、无百分比）；不伪造进度。
  - `daily.errors` 原样列出失败原因并提示已跳过；`refreshBookshelf` 抛错时保留已存推送可继续打开；`daily.enabled` / 设置控制关闭与开启。
  - 设置表单提交 `{enabled, sources, dailyLimit}`；本地校验篇数 1–20，URL 校验交由 core 并展示 core 的中文错误信息。
  - 「保存」= 本地收藏标记（可取消）；「不感兴趣」= 本地隐藏今日推送并提供撤销（不删除文章，离线仍可读）。
- **设置客户端注入**：`ReadingHomeView` / `DailyPushPanel` / `TodayReadingEntry` 支持可选 `client` / `bookshelfClient` 注入，仅用于测试与集成；生产默认使用 `src/lib/index.ts` 真实导出。
- **Z8 动效接入（可选，已完成）**：`DailyPushCard` 使用 `SpotlightCard`；推送列表使用 `AnimatedList`（keyed by `contentHash || articleId`；减少动效由原语 CSS/JS 与全局 token 处理）；未修改 Z8 文件。
- **无障碍/响应式**：tablist/tab/tabpanel 语义、`aria-selected`/`aria-controls`、左右/Home/End 键盘切换与焦点移动；按钮含明确 `aria-label`/`aria-pressed`；`prefers-reduced-motion` 关闭 spinner/不确定条/过渡；375/1024 布局使用 `min-width:0`、自动换行与响应式网格，无横向溢出设计。

## Z2 接线说明（未改 App.svelte）

`ReadingHomeView.svelte` props：

```ts
initialTab?: 'daily' | 'shelf' | 'discover' | 'import'; // 可选；未传时读取 location.hash 中 ?tab=
onOpenArticle: (id: string, page?: number) => void;     // 必需
onGoReview?: () => void;
onGoSettings?: (focus?: 'ai' | 'account' | 'bookmarklet' | 'reading') => void;
onNavigate?: (hash: string) => void;                    // 页头「英语板块」；可省略，回退为 <a href="#/english">
onTabChange?: (tab: ReadingHomeTab) => void;            // 可选：Z2 可同步 URL query
onPreloadReader?: () => void;
onPreloadReview?: () => void;
onPreloadSettings?: () => void;
bookshelfClient?: BookshelfClient;                      // 仅测试/集成注入，可省略
```

- 建议 `#/reading` 渲染 `<ReadingHomeView onOpenArticle={openArticle} onGoReview={...} onGoSettings={goToSettings} onNavigate={navigate} ... />`；默认显示「今日推送」tab；`#/reading?tab=shelf|discover|import` 由 Z2 解析后传 `initialTab`（组件自身也会读 hash `?tab=` 兜底）。
- 旧 `#/library` 兼容跳转由 Z2 处理；`SitesView` 完整发现页保持在 `#/sites`；`LibraryView` 可继续用于英语板块或由 Z2 决定去向。
- Today 新卡片通过 TodayView 既有 `onNavigate` 发起：`/reading?tab=daily`、`/reading`、`/import`，无需修改 App.svelte。
- 若 Z2 需要英语阅读入口指向 `#/english?tab=read`：当前新组件链接为 `#/english`（按现有 navigation.ts 兼容），Z2 可在路由层将 `#/english`/`#/english?tab=read` 映射到英语阅读实现。

## 测试命令与结果（准确）

```
cd C:\Users\21715\Desktop\learningosNext
npx vitest run src/views/LibraryView.test.ts src/views/ReadingHomeView.test.ts src/views/TodayView.test.ts src/components/reading/DailyPushPanel.test.ts src/components/reading/TodayReadingEntry.test.ts
```

结果：**Test Files 5 passed (5)，Tests 18 passed (18)**（DailyPushPanel 8、ReadingHomeView 5、TodayView 1、TodayReadingEntry 2、LibraryView 2）。
说明：`LibraryView.test.ts` 输出既有本地 127.0.0.1:3000 `ECONNREFUSED` stderr（与 Codex 状态中记录的样例文章本地连接失败一致），测试仍通过；Z5 新增测试全部使用本地/fake-indexeddb/注入 client，无外部请求。

```
npm run check
```

- 03:05（Z5 修复自身 3 个 CSS line-clamp 警告后）：退出 0，`svelte-check found 0 errors and 0 warnings`。
- 03:07 最终复跑：全树出现其他工作流并行改动导致的诊断，`svelte-check found 2 errors and 1 warning in 2 files`：`src/components/ice/avatar/IceAvatar.test.ts`（2 errors，第 78/79 行 `readonly` steps 与 `IceToolStep[]`）、`src/components/reader/PdfCanvasReader.svelte:119`（1 warning）。对 Z5 文件路径过滤检查无任何 ERROR/WARNING；未修改他人文件。

未运行：全量 `npm test`、`npm run build`（夜间计划要求各工作流只做定向验证，避免全量走查）。

## 遗留问题 / 需要配合

- 见 `docs/requests/learningos-night/NEEDS-z5.md`：
  1. core 导入接口缺 `readingNamespace`（当前粘贴正文直接走 `createArticle`，文件/链接导入用 `roleOverride:'course-material'` 变通）。
  2. `refreshBookshelf` 无分来源进度事件（当前 UI 只展示真实不确定阶段，不伪造百分比）。
  3. 「保存 / 不感兴趣」为本地 UI 偏好（不感兴趣仅隐藏并支持撤销，不删除本地文章）；core 若需持久收藏/移除请导出对应函数。
- `DailyPushPanel` 未在页面内提供批量编辑来源的高级管理（设置表单为每行一个链接的纯文本编辑，够用且校验由 core 保证）。
- Z2 路由接线尚未完成（App.svelte 仍为旧路由；本工作流未改）。
