# 二级与三级界面功能动画导览（2026-12-24）

## 做了什么

在原 29 套主页面 / 工具导览的基础上，把动画导览扩展到二级、三级界面，并在 `App.svelte` 中加入主页面导览优先、子界面导览排队串行的机制。

### 1. 导览引擎

- `src/components/tour/tour-events.ts`：新增 `SUBVIEW_ENTER_EVENT`（`lo:subview-enter`）、`SubviewEnterDetail`、`announceSubview(id)`。
- `src/App.svelte`：
  - `autoTour` 增加 `source: 'subview'`；
  - 新增 `pendingSubviews` 队列、`currentHashKey()`、`schedulePendingSubviews()`、`runPendingSubviews()`、`queueSubviewTour()`；
  - 监听 `lo:subview-enter`，已看过或同路由已排队的 id 自动去重；
  - 路由 hash 变化时清理过期队列；
  - 当前页面级导览结束后自动开启队列中的下一个子界面导览；跳过 / 完成子界面导览后同样写入 `markTourSeen`；
  - 页面级导览（`autoPageTourForRoute`）仍优先于子界面导览；开始页的主动演示、新人引导、更新说明会挡住队列并在关闭后继续。
- `src/components/tour/tours.ts`：新增 47 套子界面导览，并修正若干旧导览与现界面的锚点 / 文案。

### 2. 各空间子界面接入

| 空间 | 子界面导览 | 入口 / 触发 |
|---|---|---|
| 阅读 | `readingShelf`、`readingDaily`、`readingDiscover`、`readingImport`、`readingBrowserDialog` | 顶部标签切换、打开学习浏览器弹层 |
| 阅读器 | `readerToc`、`readerBrowserPane`、`readerToolsPanel`、`readerSelection`、`readerWordCard`、`readerSentenceCard`、`translation` / `bilingual` / `chat` 锚点修正 | 左栏、学习浏览器、学习工具、划词工具条、词卡、译文卡、对齐译文、双语、伴读面板 |
| 全局 | `commandPalette` | `Ctrl + K` 打开命令面板 |
| 课程 | `spaceLessons`、`spaceMaterials`、`spaceKnowledge`、`spaceExams`、`spacePlanner` | 课程详情标签页、题库 / 错题切换、打开学习规划 |
| 课堂 | `lessonLive`、`lessonAssets`、`lessonBoard`、`lessonNotes`、`lessonWeb`、`lessonSplit`、`lessonCompanion` | 课中 / 资料 / 板书 / 笔记 / 网页分栏、双栏、伴学 |
| 背单词 | `vocabReview`、`vocabLearn`、`vocabImmersive`、`vocabBooks` | 今日复习 / 学新词 / 专注模式 / 我的词书 |
| 英语 | `englishWorkspace`、`englishHistory`、`englishMaterial`、`englishPreferences`、`translate`、`writing`、`listening`、`speaking`、`expressions` 工作区锚点 | 进入 Coach 工作区、历史、材料库、偏好，及各写作 / 翻译 / 听力 / 口语 / 表达工作台 |
| 备考 | `examPlan`、`examOutlineStage`、`examPracticeStage`、`examFinalStage`、`examSheet`、`examForm` | 计划详情、各阶段切换、资料详情、新建 / 编辑考试 |
| 足迹 | `inquiry`、`footprintsNotes`、`noteEditor`、`footprintsInsights`、`footprintsMemory`、`footprintsTimeline`、`footprintsStats` | 我的问题 / 知识库 / 笔记详情 / 成长 / 学习记忆 / 时间线 / 学习数据 |
| 设置 | `settingsAppearance`、`settingsReading`、`settingsBookmarklet`、`settingsAi`、`settingsBackup`、`settingsTrash`、`settingsAbout`、`localModels` | 按 `tab` 分组进入，逐组自动演示；首次进入 AI 分组时自动展开「高级」以便导览定位 |
| 页面级 | `settings` 主页面级导览 | 设置页首组导览完成后自动接续对应分组导览 |

- 各视图 / 组件同步补充 `Guide`（「怎么用」）动态入口和 `data-tour` 锚点：`ReadingHomeView`、`ReadingShelf`、`DailyPushPanel`、`DiscoverPane`、`ReadingImport`、`ReaderView`、`FloatingTools`、`SelectionToolbar`、`TranslationCard`、`WordCard`、`StudyBrowserSurface`、`LessonView`、`SpaceDetailView`、`LessonsTab`、`SpaceMaterialsTab`、`KnowledgeTab`、`ExamsTab`、`PlannerTab`、`VocabView`、`ReviewView`、`VocabImmersive`、`VocabStudyLauncher`、`EnglishView`、三个 Coach 工作台、`ExpressionsPane`、`ExamPrepView`、`ExamMaterials`、`QuickExamForm`、`FootprintsView`、`NotesPane`、`InsightsPane`、`MemoriesPane`、`TimelineView`、`AnalyticsView`、`SettingsView`、`CommandPalette`。
- 原生子 WebView 遮挡继续由 `StudyBrowserSurface` 监听 `TOUR_VISIBLE_EVENT` 隐藏，本次补充浏览器工具栏锚点。

### 3. 测试

- `src/components/tour/HowTo.test.ts`：新增全部 47 套嵌套导览存在且每套至少 2 步的断言，并检查所有 `TOURS` 至少 2 步。
- `src/components/tour/tour-state.test.ts`：新增 `announceSubview` 派发 `lo:subview-enter` 的测试。

## 节奏调整（用户反馈演示过多）

用户反馈自动演示过密后，将子界面导览调整为「中间点」：

- 页面级导览与子界面导览不再同一次进入时连播：页面级导览播放时丢弃同路由排队的子界面导览；页面级导览结束后也不会立即接续子界面导览。
- 同一次进入某个空间 / 课程 / 课堂 / 考试计划期间，最多自动播放 1 套子界面导览；之后在同一页面切换标签或分组不会继续弹导览，离开后再进入才会演示下一个未看过的子界面。
- 瞬时交互类导览改为只保留手动重播，不再自动弹出：命令面板、阅读浏览器弹层、阅读器工具面板 / 划词工具条 / 词卡 / 译文卡、课堂分屏与伴学、英语历史 / 材料库 / 偏好弹窗、备考资料详情、笔记详情、网页导入小书签（已包含在设置阅读导览中）。
- 主要二级 / 三级界面（空间标签、课堂分栏、单词子页、英语工作区与各模式、备考计划与阶段、足迹各页、设置各分组等）仍会在进入时自动演示一次，但受上述单次访问上限约束。

验证：`npm run check` 通过；浏览器预览确认首次进入设置只播页面导览、再次进入才播 `settingsAppearance`、同次进入切换「阅读与语音」不再连播、`Ctrl + K` 打开命令面板不再弹出导览。

## 实际验证

- `npm run check`：0 errors, 0 warnings（1738 files）。
- 相关测试：
  - `node scripts/dev.mjs test src/components/tour/HowTo.test.ts src/components/tour/tour-state.test.ts`：2 文件 10 项通过。
  - `node scripts/dev.mjs test` 针对本次受影响组件 / 视图（CommandPalette、DailyPushPanel、NotesPane、QuickExamForm、ReadingHomeView、ReaderView、LessonView、SpaceDetailView、VocabView、EnglishView、ExamPrepView 三个测试文件）：全部通过。
- `npm test`（全量）：
  - 一轮 270 文件 / 2334 项全部通过；
  - 另一轮并发下出现 2 个时序类失败：`src/views/TodayView.test.ts` 超时、`src/components/reader/readerViewNight.test.ts` 保存阅读位置断言先于写入完成；两文件单跑均通过，另两轮全量其余 268 文件通过，判断与本次改动无关的既有并发波动。
- `npm run build`：构建成功（vite 7.3.8，800 modules transformed，13.15s）。
- 浏览器预览实测（独立端口 `dev-isolated`，模拟首次进入）：
  - 设置 `settings` 页面级导览先播放，跳过后自动接续 `settingsAppearance`；
  - 切到「阅读与语音」自动播放 `settingsReading`；
  - `Ctrl + K` 打开命令面板自动播放 `commandPalette`；
  - 备考页 `exam` 页面级导览跳过后，新建考试表单自动播放 `examForm`；创建考试进入计划详情自动播放 `examPlan`，跳过后自动接续 `examOutlineStage`；
  - 足迹知识库 `footprintsNotes` 自动播放；
  - 测试结束后已删除预览中临时创建的课程与考试，未改动正式数据。

## 未做与边界

- 没有新增打包或桌面安装验证；本次仅前端导览与锚点变更。
- 未对每个子导览在桌面端逐一点击实测（重点实测了设置分组串行、命令面板、备考计划 / 阶段串行、足迹知识库）；其余子导览通过 `svelte-check`、相关组件测试与锚点静态盘点覆盖。
- 原生桌面子 WebView（学习浏览器）的实际遮挡隐藏逻辑沿用既有实现，本轮未在 Tauri 桌面窗口内复测；浏览器预演中仅验证锚点与导览展示。

## 已知风险

- 同一页面内连续切换多个未看过的子界面时，每次切换都会排入对应导览；虽然串行不重叠、可跳过，首次使用时可能感觉导览较密。
- `vocabReview` 的「翻面、评分」步骤在用户尚未点击开始复习时没有具体评分目标，会回退高亮启动器；开始卡片后会高亮评分区。
- 设置 AI 分组首次进入会自动展开「高级」折叠区以便导览定位；导览看过之后下次进入仍按原默认折叠。
- 全量测试并发下存在既有偶发时序失败（上述 2 个无关测试），不是本次改动引入。

## 涉及文件

- `src/App.svelte`
- `src/components/tour/tours.ts`、`tour-events.ts`、`HowTo.test.ts`、`tour-state.test.ts`
- `src/views/ReadingHomeView.svelte`、`ReaderView.svelte`、`LessonView.svelte`、`SpaceDetailView.svelte`、`VocabView.svelte`、`ReviewView.svelte`、`EnglishView.svelte`、`ExamPrepView.svelte`、`FootprintsView.svelte`、`TimelineView.svelte`、`AnalyticsView.svelte`、`SettingsView.svelte`
- `src/components/CommandPalette.svelte`、`Guide.svelte`（未改）、`SelectionToolbar.svelte`、`TranslationCard.svelte`、`WordCard.svelte`、`VocabImmersive.svelte`、`VocabStudyLauncher.svelte`、`browser/StudyBrowserSurface.svelte`、`reader/FloatingTools.svelte`、`reading/ReadingShelf.svelte`、`reading/DailyPushPanel.svelte`、`reading/DiscoverPane.svelte`、`reading/ReadingImport.svelte`、`spaces/LessonsTab.svelte`、`spaces/SpaceMaterialsTab.svelte`、`spaces/KnowledgeTab.svelte`、`spaces/ExamsTab.svelte`、`spaces/PlannerTab.svelte`、`footprints/NotesPane.svelte`、`footprints/InsightsPane.svelte`、`footprints/MemoriesPane.svelte`、`exam/ExamMaterials.svelte`、`exam/QuickExamForm.svelte`、`english/ExpressionsPane.svelte`、`english/coach/CoachDraftWorkbench.svelte`、`english/coach/CoachListeningWorkbench.svelte`、`english/coach/CoachShadowWorkbench.svelte`
