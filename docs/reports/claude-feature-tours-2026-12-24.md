# 功能动画导览（更新后主页主动演示 + 页面首次进入演示）

日期：2026-12-24
负责：Claude（协调 + UI）

## 本次完成

### 1. 统一动画导览引擎

- 新增 `src/components/tour/tours.ts`：共 29 套导览、约 130 步，覆盖：
  - 主页更新导览 `home`（10 步）：首页天空氛围/问候、接着来、今日推送与导入、六空间导航、快速跳转、Ice、全局检索、消息/设置、阅读工作台与学习浏览器；
  - 页面导览：`reading`、`reader`、`spaces`、`spaceDetail`、`lesson`、`english`、`vocab`、`flashcards`、`words`、`exam`、`footprints`、`search`、`settings`、`notifications`、`convert`、`import`；
  - 小设计/工具导览：`browser`（地址栏、单/双/三栏、左右交换、拖拽调宽、视频字幕总结、独立壳窗口）、`focus`、`translation`、`bilingual`、`chat`、`inquiry`、`writing`、`translate`、`listening`、`speaking`、`expressions`、`localModels`。
- 重写 `src/components/HowTo.svelte`：
  - 真实 DOM 高亮：聚光遮罩 + 脉冲描边、动画指针/点击波纹、步骤切换时跟随目标滚动与尺寸变化（ResizeObserver/scroll/resize）；
  - 卡片自动避让目标（上/下/左/右/居中/窄屏底部抽屉），无目标时显示内置演示小动画；
  - 自动演示：默认在自动打开的导览中每 12 秒前进，可切换暂停/继续，悬停卡片自动暂停；支持 `←`/`→`、`Esc`、步骤圆点、上一步/下一步/跳过/完成；
  - 保留原 `<dialog>` 形态、隐藏容器安全放弃和 `Guide` 手动入口；原有“怎么用”按钮升级为同一套动画导览，仍记录 `lo.guide.<feature>`；
  - 开启导览时广播 `lo:tour-visible`，原生子 WebView（`StudyBrowserSurface`）自动隐藏，关闭后恢复，避免原生浏览器层盖住导览。
- 新增 `src/components/tour/tour-state.ts`：
  - `lo.tourProgress.v1` 记录每套页面导览是否已看，以及 `homeVersion`（按 `APP_VERSION` 每个版本只自动播放一次主页导览）；
  - 提供 `shouldAutoHomeTour`、`markHomeTourSeen`、`isTourSeen`、`markTourSeen`、`resetTourProgress`、`autoPageTourForRoute`；
  - 首次安装引导仍优先：完成/展示首次引导后不再叠加“更新后主页导览”，但各页面首次进入导览仍会出现。
- 新增 `src/components/tour/tour-events.ts`：`requestTour`、`notifyTourVisible`。

### 2. 主页主动演示与更新联动

- `src/App.svelte`：
  - 更新说明 `UpdateNotes` 关闭后，若当前版本的主页导览尚未看过，自动在主页启动 `home` 导览；若更新说明已看过但导览未看，则直接启动；
  - 主页导览等待开场动画结束后再出现，避免与开场冲突；导览加载保持懒加载，不进入首屏包；
  - 更新后首次进入非主页（深链）时，先显示该页面首次进入导览，回到主页后再自动演示主页导览；
  - 每次完成/跳过主页导览后写入 `homeVersion`，同一版本不再重复打扰；升级新版本后再次自动演示。
- `src/views/TodayView.svelte`：天空栏新增「重播功能动画导览」按钮；头部、接着来、今日推送区域添加 `data-tour` 锚点。
- `src/views/SettingsView.svelte`：「关于 → 重新体验新人引导」卡片新增「重播功能动画导览」按钮，重置导览进度并回到主页重新自动演示。

### 3. 页面首次进入演示

- `src/App.svelte` 在路由懒加载完成后，按 `autoPageTourForRoute` 为该页面首次进入自动打开对应导览（约 0.9 秒后），记录已看；路由切换、首次引导、更新说明和已有导览期间不会叠加弹出。
- 各页面/组件补齐 `data-tour` 锚点与所属导览：
  - 阅读：`ReadingHomeView`（页头、学习浏览器、添加资料、四分区、书架/今日推送/导入面板）；
  - 阅读器：`ReaderView`（顶栏、目录、译文、问答、浏览器、单/双/三栏、学习工具、专注、侧栏交换、正文/标签/返回）；
  - 课程：`SpacesView`、`SpaceDetailView`（课程总览、筛选、卡片、详情头部/统计、模块、内容区、学习规划）；
  - 课堂：`LessonView`（抬头、资料栏、四分区、并排对照）；
  - 英语：`EnglishView`、`CoachHome`（首页、输入框、示例、推荐、工具模式、Coach 对话、素材栏、模式胶囊、工作区、导航按钮、历史/偏好）；
  - 背单词/闪卡/词本：`VocabView`、`FlashcardReviewView`、`WordsView`（分页、用途选择、词书、新词卡、评分、我的词书、闪卡队列/正反面/评分、生词/筛选/词典）；
  - 备考/足迹/检索：`ExamPrepView`、`FootprintsView`、`InquiryPane`、`SearchView`（考试卡片/添加/阶段/题组/考前资料、问题/知识库/成长、问题筛选、检索框/模式/类型/结果）；
  - 设置/消息/转换/导入：`SettingsView`、`NotificationsView`、`ConvertView`、`ImportView`。
- 新增/更新测试：`src/components/tour/tour-state.test.ts`、`src/components/tour/HowTo.test.ts`、`StudyBrowserSurface.test.ts` 增加“导览期间隐藏原生浏览器层”用例。

## 实际验证

- `npm run check`：0 errors，0 warnings（1738 files）。
- 相关测试（`node scripts/dev.mjs test ...`，19 个测试文件）：128 tests 全部通过，覆盖新增导览状态/组件测试、原 `batchSafety`、浏览器表面、Today/Reader/ReadingHome/English/Lesson/Vocab/Flashcard/Words/Exam*（3 个）/SpaceDetail/Search/Notifications。Vocab 测试中的 `ECONNREFUSED 127.0.0.1:3000` 为既有后台请求日志，不影响断言。
- `npm run build`：成功（37.35s，800 modules transformed）；仅有既有的 wasm/动态导入/大 chunk 警告，无构建错误。
- 隔离浏览器预览（`dev-isolated`，5174 端口）实测：
  1. 更新流程：写入旧 `lo.whatsNewSeen` / `homeVersion` 并刷新 → 先显示更新说明；点「知道了」后主页导览自动出现；关闭后 `homeVersion` 更新为 `319.0.7`；
  2. 主页导览：步骤卡片、聚光高亮、指针动画、自动换步、跳过、重播按钮正常；窄屏下为底部抽屉并保留高亮；
  3. 页面首次进入：阅读、阅读器、课程、备考、足迹、检索、词本、背单词、闪卡、消息提醒、文档转换、导入、设置均首次自动弹出对应导览；跳过/完成后写入 `lo.tourProgress.v1`，刷新后不再重复；
  4. 手动入口：各页「怎么用」按钮弹出同一套动画导览（默认不自动翻页）；设置「重播功能动画导览」会重置进度并回到主页重新演示；
  5. 预览控制台未见前端运行时异常（仅隔离服务配置 `LO_DATA_PORT=9` 导致的既有资源请求 500/502）。

## 未验证 / 未做

- 未在 Tauri 桌面真实窗口里跑完整导览流程；`StudyBrowserSurface` 在导览期间隐藏原生 WebView 仅由单测覆盖，尚未在桌面窗口内实测“浏览器侧栏已打开时首次进入阅读器弹出导览”的实际层级。
- 未跑全量 `npm test`（仅跑了本次涉及与回归相关的 19 个文件）；未新增截图基线。
- 未打包安装器（日常不打包）。
- 未修改 `src/lib/types.ts`、`src/lib/index.ts` 契约；未改依赖与 `package.json`。
- 工作区存在其他会话未跟踪的 `docs/reports/*` 等文件，本次未触碰；本次改动尚未提交，等待用户确认。

## 风险与说明

- 导览定位依赖目标元素当前可见；面板未打开、窄屏隐藏或当前 Tab 不同，会自动退化为最近的可解释区域或居中动画卡片，文案仍完整说明功能。
- 自动翻页默认 12 秒/步，悬停卡片或点击暂停可停留；如觉得节奏偏快/偏慢可再调 `HowTo.svelte` 的 `AUTO_STEP_MS`。
- 导览进度仅存在本地 `localStorage`，清空站点数据或切换机器后会重新首次演示。
