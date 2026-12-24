# Learning OS 开发版整改方案（2026-12-25）

> 来源：本轮产品评估（隔离空库真实走查 + 五个空间与 Ice/英语代码审读）。
> 用途：把「整改包」逐个发给其他对话框执行。每个包只碰自己列出的文件；先看 §0 决策与 §1 并行安排。
> 原则：步子小、可验证、不动契约、不覆盖别人未提交的改动。
>
> **进度（2026-12-25）**：第一批 **A / B / C / D**、第二批 **E / F / G / H / I / J / K** 与第三批 **L** 均已完成并核对；D2 已按用户要求撤回（每日推送恢复默认开启，见下方 D2 与包 C 说明）。整合时额外统一了：足迹「学习记忆」页头与内部重复标题、备考按钮「问 Ice」、`ChatSubWindow` 角色名「Ice」与 tours 对应文案。另已修复用户实测发现的 Ice 重复写入 60 步循环（`docs/reports/claude-ice-repeat-write-loop-2026-12-25.md`），并完成 Ice 流式生成中断恢复（`docs/reports/ice-interrupt-recovery-2026-12-25.md`）。**最终三项检查已通过**：`npm run check` 1757 文件 0 errors / 0 warnings；全量 `npm test` 283 个测试文件 2455 项全部通过；`npm run build` 成功。未提交、未打包；包 N（冗余清理）与记忆蒸馏按计划留待用户确认/另立任务。

---

## 0. 已拍板的 5 个决策（用户 2026-12-25 确认：按默认执行）

> 已确认，执行窗口无需再向用户询问 D1–D5。

| 编号 | 决策 | 默认建议 | 影响包 |
|---|---|---|---|
| D1 | 「阅读」与「英语」的边界 | **保留「阅读」为独立一级空间**，全站统一为六个一级入口：今天 / 课程 / 阅读 / 英语 / 备考 / 足迹；英语空间保留「练 / 词」，提供一个轻量的「英语阅读」入口跳到阅读里的「英语资料」文件夹（`#/reading?tab=shelf&folder=english`）；同步更新 `docs/design/vision.md` 与 `AGENTS.md` 的空间表述 | E1 |
| D2 | 每日推送是否默认开启 | ~~默认关闭；今日页与阅读页提供「去开启」，开启后才在每天首次进入阅读空间时抓取~~ **已按用户 2026-12-25 要求恢复为默认开启**（保持原行为：新库默认开启，首次进入阅读时自动抓取；今日页与阅读页仍保留关闭后的「去开启」提示） | A、C |
| D3 | 导览是否自动弹出 | **所有自动弹出全部取消**（页面首访、版本更新后的主页导览、子视图排队导览）；首次三选一引导保留；手动「怎么用 / 重播功能动画导览」保留，且手动打开时默认不自动翻页，用户点了「自动演示」才翻页 | B |
| D4 | Z-Library 入口 | **从课程 / 备考「资料」主操作栏移除**；保留在「学习浏览器」的常用站点，以及 Ice 在用户明确要求找书时的能力（不主动在资料页宣传） | K |
| D5 | 记忆能力范围 | 本次只做「知识库可见、可整理」「记忆中心白话化与开关、提炼入口」「通知降噪」的小闭环；**不做完整 memory-distill（提取→归并→画像）**，它另立任务按 `docs/design/memory-distill.md` 推进 | D、G、H |

> 如果用户对 D1/D4 有不同想法，先暂停对应包；其余包不受影响。

---

## 1. 通用执行规则（每个接手的窗口先读）

1. 先读 `AGENTS.md` 与 `docs/requests/dev-workflow.md`；开工先跑 `node scripts/dev.mjs doctor`。已有 Dev 就复用，不随意关进程、清数据或重启。
2. 动手前看当前差异：`git status --short`、`git diff -- <本包文件>`；**只改本包列出的文件**，不覆盖、不回滚别人未提交的改动，发现冲突写进回复里。
3. 不改 git 状态（不 `add/commit/reset/checkout/stash`）；不安装/升级依赖；不改 `package.json`/lock；不改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`（本方案没有任何包需要改契约；确实缺接口就写 `docs/requests/<role>.md`，不要深改）。
4. UI 只从 `src/lib/index.ts` 导入；不可信内容不进 `{@html}`/`innerHTML`；面向用户文案用简体中文。
5. 验证：先跑相关定向用例 `node scripts/dev.mjs test <相关 .test.ts>`；跨模块或收尾加 `npm run check`（0 errors / 0 warnings）。日常不打包。完整 `npm test`/`npm run build` 由最后集成时统一跑（并发下个别超时用例重新单跑即可）。
6. 每个窗口结束在回复里写清：改动文件、实际跑过的命令与结果、未验证项/风险。不要声称未验证的事。

### 并行安排

| 批次 | 可同时开的包 | 说明 |
|---|---|---|
| 第一批（P0，建议先做） | **A（UI）、B（UI）、C（Core）、D（UI）** | 文件完全不重叠 |
| 第二批（P1） | **E（UI）、F（UI）、G（Core）、H（UI）、I（UI）、J（Core）、K（UI）** | 各包文件不重叠；同字母拆阶段（E1→E2、F1→F2）由同一窗口顺序做 |
| 第三批（P2 / 后续） | **L（UI，与 A 同窗口）**、**N（清理）**、记忆蒸馏一期 | 见 §4 |

**独占文件提醒**：`src/App.svelte` 只由 B（第一批）改；E2 若需改 `App.svelte` 的 `openEnglishPractice`，必须等 B 完成后进行，且同一时间只允许一个窗口改它。`src/views/ExamPrepView.test.ts` 由 K 只改 Z-Library 断言；F2 的错误态测试写到 `ExamPrepView.newuser.test.ts` 或新测试文件，避免同文件冲突。`src/views/TodayView.svelte` / `TodayReadingEntry.svelte` 由 A 与 L 先后改（同一窗口）。

---

## 2. 第一批 P0（本周先做）

### 包 A｜今日页整改（UI，估 S–M）
**负责**：UI / 协调者
**文件**：`src/components/reading/TodayReadingEntry.svelte`、`TodayReadingEntry.test.ts`、`src/views/TodayView.svelte`、`TodayView.test.ts`
**改什么**
1. 修复导入死路：「添加资料 / 导入」按钮 `onNavigate('/import')` 改为 `onNavigate('/reading?tab=import')`；今天页空态兜底动作 `onNavigate('/reading')` 也改为 `/reading?tab=import`。`/import` 仅保留给书签接收页使用。
2. 清理过时文案：`TodayReadingEntry` 的「英语精读材料仍在英语板块」改为与新定位一致（如「英语阅读材料在阅读的『英语资料』文件夹里」）。
3. 每日推送卡片减噪（D2）：
   - 未开启时显示「每日推送未开启」+ 一个「去开启」按钮 → `/reading?tab=daily`；不自动抓取。
   - 已开启时按钮收敛为：主按钮「浏览器打开」，次按钮「精读」+「今日推送」；移除重复的「阅读空间」按钮（底部/侧栏已有阅读入口），最多保留一行。
4. 消除今天页双主按钮：当「接着来」有主操作（继续阅读/继续备考等）时，今日推送卡不再使用 primary 样式。
**验收**
- 点「添加资料 / 导入」进入阅读的导入面板，不再出现「正在接收文章…」；
- 新库（或关闭每日推送）时卡片显示未开启 + 去开启；开启后恢复原有展示；
- 按钮不再一行四个、今天页同一屏只有一个主按钮样式。
**测试**：`node scripts/dev.mjs test src/components/reading/TodayReadingEntry.test.ts src/views/TodayView.test.ts`（更新原来的 `/import` 断言）；`npm run check`。

### 包 B｜导览降噪（UI，估 S–M）
**负责**：UI / 协调者
**文件**：`src/App.svelte`、`src/components/HowTo.svelte`、`src/components/tour/HowTo.test.ts`、`src/components/tour/tour-state.ts`、`src/components/tour/tour-state.test.ts`、`src/views/SettingsView.svelte`
**改什么**
1. `App.svelte`：
   - 停掉版本更新后的主页自动导览 effect（约 1661–1667 行）与所有页面首访自动导览 effect（约 1669–1686 行）；
   - 停掉子视图自动排队弹导览（`queueSubviewTour` / `schedulePendingSubviews` / `runPendingSubviews` 的自动触发）；保留手动入口 `openTour` 与 `TOUR_OPEN_EVENT`；
   - 保留「今天」页右上角「重播功能动画导览」与设置「关于 → 重播功能动画导览」手动入口；不再一进应用/关更新说明就自动弹。
2. `HowTo.svelte`：手动打开默认 `autoPlay = false`；只有用户点「自动演示」才按 `AUTO_STEP_MS` 翻页。自动打开的 `auto` 参数不再生效。
3. `SettingsView.svelte`：去掉首次进入 AI 分组时自动 `advancedOpen = true` 的逻辑（约 177–178 行），「高级」保持默认折叠。
4. 不删 `tours.ts` 的内容（80 套留待后续精简，手动看仍可用）。
**验收**
- 新装完成三选一后，不选/选任意路径都不自动弹任何导览；阅读、课程、设置、备考、足迹等首访也不再弹；
- 关闭更新说明后不自动播主页导览；
- 点任意「怎么用」可手动看完整导览，初始暂停；点「自动演示」才会自动翻页；
- 首次打开设置 › AI，「高级」是收起的；
- 三选一首次引导（`Onboarding.svelte`）保持不变。
**测试**：`node scripts/dev.mjs test src/components/tour/HowTo.test.ts src/components/tour/tour-state.test.ts`；补充/更新断言（如手动导览默认不自动播放、设置不自动展开）；`npm run check`。隔离预览实走一遍首访路径。

### 包 C｜Core 小修：每日推送默认关闭 + 记忆搜索路由（Core，估 S）
**负责**：Core / Codex
**文件**：`src/lib/ice/bookshelf.ts`、`src/lib/ice/services.test.ts`、`src/lib/ice/bookshelf-cleanup.test.ts`、`src/lib/search.ts`、`src/lib/search.test.ts`
**改什么**
1. ~~每日推送默认关闭：`src/lib/ice/bookshelf.ts:71-75` 的 `defaults.enabled` 改为 `false`。~~ **已撤回（2026-12-25 用户要求恢复）**：`defaults.enabled` 保持 `true`（原行为）；已保存的用户设置继续生效，不清不覆盖；关闭后不会触发任何抓取/刷新请求。
2. 记忆搜索路由：`src/lib/search.ts:573` 的全局记忆结果改为 `#/footprints?tab=memory&memory=<encodeURIComponent(mem.id)>`；带 `spaceId` 的记忆也统一改为 `#/footprints?tab=memory&space=<id>&memory=<id>`（`components/navigation.ts` 的 footprints 解析已支持 memory/space 参数）。
**验收**
- 新库 `getBookshelfSettings()` 返回 `enabled: true`（用户 2026-12-25 要求恢复默认开启）；显式关闭后不发起抓取；
- 已开启用户升级后保持开启；已关闭保持关闭；
- 搜索命中记忆点开 → 打开 足迹›记忆 并聚焦该条（若 focusId 行为在 MemoriesPane 中已有，则只修路由）。
**测试**：`node scripts/dev.mjs test src/lib/ice/services.test.ts src/lib/ice/bookshelf-cleanup.test.ts src/lib/search.test.ts`；`npm run check`。

### 包 D｜知识库小闭环：raw 可见 + 一键整理为知识（UI，估 S）
**负责**：UI / 协调者
**文件**：`src/components/footprints/NotesPane.svelte`、`src/components/footprints/NotesPane.test.ts`
**改什么**
1. `refresh()` 的 `listNotes({ layer: ['digest', 'knowledge'] })` 改为包含 `'raw'`。
2. 列表筛选加「待整理」（`raw`），仅当有 raw 条目时显示；标签沿用 `LAYER_LABEL`（原始 → 建议显示为「待整理」，小结/知识保持）。
3. 打开一条 raw 笔记时，提供轻按钮「整理为知识」：调用既有 `saveNote(id, { layer: 'knowledge' })`（用户确认制、可编辑标题正文后保存）；不调 AI。整理后从「待整理」移到「知识」，给出成功提示。
4. 列表/详情补一句轻提示：「从问答存进知识库的内容先放在『待整理』；确认有用后再整理为知识。」
**验收**
- 任意回答点「存进知识库」→ 足迹›知识库 立即可见（待整理），不再“存完消失”；
- 点「整理为知识」后进入知识列表并被视为正式知识（digest/knowledge 过滤可见）；不调用 AI、不改契约。
**测试**：`node scripts/dev.mjs test src/components/footprints/NotesPane.test.ts`（新增 raw 可见与整理用例）；`npm run check`。

---

## 3. 第二批 P1（两周内，和第一批文件不冲突）

### 包 E｜阅读与英语：命名/入口（E1）+ 练习体验（E2）（UI，同一窗口顺序做）
**负责**：UI / 协调者

#### E1｜命名、入口与文档（估 S–M）
**文件**：`docs/design/vision.md`、`AGENTS.md`、`src/views/EnglishView.svelte`、`EnglishView.test.ts`、`src/views/ReadingHomeView.svelte`、`ReadingHomeView.test.ts`、`src/components/reading/ReadingImport.svelte`、`src/components/tour/tours.ts`（只改文案）、`src/components/english/coach/CoachHome.svelte`、`CoachDraftWorkbench.svelte`（先只改文案，体验改动留给 E2 同窗口）
**改什么**
1. 按 D1 更新 `docs/design/vision.md`（§开头五空间 → 六个一级空间：今天/课程/阅读/英语/备考/足迹；§二.2 表格加「阅读」一行、英语行去掉「读」的归属；§三.3 英语小节说明英语阅读在阅读的英语资料文件夹）与 `AGENTS.md` 开头空间列表；其余愿景内容不动。
2. 英语空间（`EnglishView.svelte`）增加一个轻量「英语阅读」入口链接到 `#/reading?tab=shelf&folder=english`（放在页头/练-词切换旁，不新增第三个大 tab）；把「英语读文章」统一改称「英语阅读文章」（Coach 占位、空态等）。
3. `ReadingHomeView.svelte`：页头 kicker 统一为中文语气（去掉 `READING · 独立阅读空间` 的拼写混用，改为「阅读 · 你的书架与学习浏览器」之类的统一称谓）；同一屏只保留一个导入入口（建议保留页头「添加资料」主按钮，移除与它重复的「导入」tab；若反过来则保留 tab 删页头按钮），提示文案同步。
4. 搜一遍并改掉残留旧称：「英语板块」「英语读文章」「独立阅读空间」「我的书架……英语精读材料仍在英语板块」等（`ReadingImport.svelte`、`tours.ts` 文案、`CoachHome.svelte`、`CoachDraftWorkbench.svelte`；`TodayReadingEntry.svelte` 由包 A 改）。`tours.ts` 主页首步仍写「卡片会自动翻页」，一并改为「可手动切换，点『自动演示』才会自动翻页」（包 B 已取消自动翻页）。
**验收**：从英语页一步到英语资料；全站不再出现「英语板块」等旧称；阅读页只有一个导入主入口；`ReadingHomeView.test.ts`、`EnglishView.test.ts` 同步更新。

#### E2｜英语与阅读体验（估 L，等包 B 完成后再动 `App.svelte`）
**文件**：`src/views/ReaderView.svelte`、`ReaderView.test.ts`、`src/views/EnglishView.svelte`、`EnglishView.test.ts`、`src/components/english/coach/CoachDraftWorkbench.svelte`、`CoachDraftWorkbench.test.ts`、`CoachTextDiff.svelte`（如需）、`src/components/WordCard.svelte`（如涉及）、`src/views/VocabView.svelte`、`VocabView.test.ts`、`src/views/WordsView.svelte`、`WordsView.test.ts`、`src/views/ReviewView.svelte`、`ReviewView.test.ts`、`src/App.svelte`（仅 `openEnglishPractice` 透传 mode，须在包 B 后）
**改什么**
1. **一材多用**：阅读选区「去练」不再固定进翻译——给出轻选择（翻译 / 精听 / 跟读 / 写作）或按选区跳对应模式；在阅读器顶栏/工具区增加整篇「用这篇练」（同样可选模式）。`openEnglishPractice` 透传 `mode`（`handoff.mode` 已支持 translate/listening/speaking/writing）。
2. **写作主台**：`CoachDraftWorkbench` 主区直接露出当前题目（从最近读过的文章/题库取，可「换一题」）与错因画像摘要；把 `details` 里的题库/按文章出题入口上移或并入主台，不再默认藏在折叠区。
3. **批改表达入库**：批改推荐的表达/改写（`CoachTextDiff` 或草稿结果里的推荐表达）可一键存入表达库（复用现有表达库 API / Coach 工具；缺接口写请求）。
4. **词汇文案与反馈**：词书进度与词集按钮的「已背诵」改为不会与“掌握”混淆的表述（如「已加入背诵 x / y」或「在背 x / y」，全站统一并在 `tours.ts`/`WordsView` 同步）；学新词评分后显示下次复习间隔（若 `SavedWord.srs` 可用则本地格式化；缺字段写请求，不改契约）。
5. **失败与返回**：`WordsView` 读取失败显示可重试错误态而不是「词本里还没有单词」；`ReviewView` 加载失败同理；生词复习入口默认直达卡片模式（少一步选模式）；闪卡从 Today 进入完成后返回 Today（若需改 `App.svelte` 返回逻辑，仍在包 B 之后做）。
6. **文案校正**：划线重逢只对 HTML 生效 → 词本/说明里注明“网页与部分文章高亮”，不留夸大（或明确暂不支持 PDF，不承诺）。
**验收**：阅读选段可选任意模式进入对应 Coach 工作台；写作主台首屏可见题目和换一题；新词评分后可见下次间隔；词本文案不再把已加入背诵写成已掌握；Words/Review 失败有重试；相关测试更新并通过。
**测试**：`src/views/ReaderView.test.ts`、`src/views/EnglishView.test.ts`、`src/components/english/coach/CoachDraftWorkbench.test.ts`、`src/views/VocabView.test.ts`、`src/views/WordsView.test.ts`、`src/views/ReviewView.test.ts`；`npm run check`。

### 包 F｜课程 / 知识 / 成长页去后台感与失败态（UI，同一窗口顺序做）
**负责**：UI / 协调者

#### F1｜零值统计与层级清理（估 M）
**文件**：`src/views/SpacesView.svelte`、`SpacesView` 相关测试（如有；无则新建或在组件测试覆盖）、`src/components/spaces/CourseStatus.svelte`、`CourseStatus.test.ts`、`src/components/spaces/KnowledgeTab.svelte`、`src/views/FootprintsView.svelte`、`src/views/TimelineView.svelte`、`TimelineView.test.ts`、`src/views/AnalyticsView.svelte`
**改什么**
1. 课程卡（`SpacesView.svelte:525-585`）：未开始的课不显示三格零值指标（待办任务/到期闪卡/未解错题）与「更新于」；空课卡直接引导「开始第一讲 / 加第一份资料」；保留考试倒计时。有数据时最多显示一项真实值得看的数字或一行一句话，不堆进度条。
2. `CourseStatus.svelte`：知识点不足 3 个时不要显示「综合掌握度 0%」横幅；改为引导建立知识点/开始第一讲。
3. `KnowledgeTab.svelte:483-505`：知识点为空态时不渲染「共 0 个知识点 · 已掌握 0 · 学习中 0 · 薄弱 0 · 未开始 0」和空筛选条；只留一句空态说明与「新建知识点」。
4. 成长页：`FootprintsView.svelte` 按 `tab` 显示对应标题与副标题（`insights/memory/timeline/stats` 不再都挂「成长」标题）；`TimelineView.svelte` 去掉内层「学习足迹」H1 和重复的「学习数据」按钮；`AnalyticsView.svelte` 在 `part="growth"` 时把趋势/周报等收进「更多数据」折叠（默认只留成长叙事与薄弱点；不要删功能，只降层）。`memory` tab 的标题由包 H 负责，F1 只负责 `insights/timeline/stats`。
**验收**：新课程卡、空知识点页无任何零值统计/空筛选；成长页每个子页只有一个清晰标题；已有点击路径不变、测试更新通过。

#### F2｜失败态、返回与页面称呼顺手统一（估 M）
**文件**：`src/views/SpacesView.svelte`、`src/views/SpaceDetailView.svelte`、`SpaceDetailView.test.ts`、`src/views/LessonView.svelte`、`LessonView.test.ts`、`src/views/ExamPrepView.svelte`、`ExamPrepView.newuser.test.ts`、`src/views/FlashcardReviewView.svelte`、`FlashcardReviewView.test.ts`
**改什么**
1. 课程列表加载失败：显示可重试错误卡（复用 Today 的错误卡样式/文案），不再显示「添加第一门课」；详情加载失败区分「未找到」与「加载失败，可重试」。
2. 课堂、备考加载失败补 `catch` 与可重试错误卡，不再卡在加载中。
3. 闪卡从今天进入完成/返回回到今天（记录来源；与 E2 的 Review 返回同原则，但 `FlashcardReviewView` 只由 F2 改）。
4. 顺便统一页面文案：`LessonView`/`ExamPrepView` 的 AI 入口统一称「Ice」或按场景称呼（如「备考助手」可保留，但说明是 Ice）；不要保留多个产品名。
**验收**：断网/模拟抛错时各页有可读错误与重试；从 Today 进闪卡返回 Today；文案一致；测试更新通过。
**测试**：`node scripts/dev.mjs test src/views/SpaceDetailView.test.ts src/views/LessonView.test.ts src/views/ExamPrepView.newuser.test.ts src/views/FlashcardReviewView.test.ts`；`npm run check`。

### 包 G｜Core：到期复习不再制造未读通知（Core，估 S）
**负责**：Core / Codex
**文件**：`src/lib/notifications.ts`、`src/lib/notifications.test.ts`
**改什么**
1. 停止为每天的到期生词/闪卡生成未读通知（`review_due_words:*`、`review_due_cards:*` 候选）；到期复习继续由「今天」页的行动项展示，不再进铃铛。
2. 保留任务到期、考试倒计时、预算预警等真正需要用户决策的通知；已有历史 `review_due` 未读不再新增（可保留读取兼容，不要求迁移删除）。
3. 如果担心用户想保留提醒：不要新增复杂设置，本次直接停发即可（愿景明确不搞催命红点）。
**验收**：有到期单词/闪卡时，刷新通知后 `unreadNotificationCount()` 不增加，通知列表无新 `review_due`；今天页仍显示「去背单词 / 复习闪卡」。
**测试**：`node scripts/dev.mjs test src/lib/notifications.test.ts`；`npm run check`。

### 包 H｜记忆中心白话化 + 提炼入口（UI，估 M）
**负责**：UI / 协调者
**文件**：`src/components/memory/MemoryCenter.svelte`、`MemoryCenter.test.ts`、`src/components/memory/memoryView.ts`、相关测试（如有）、`src/components/memory/MemoryDataPanel.svelte`、`src/components/memory/MemoryToggle.svelte`、`src/components/footprints/MemoriesPane.svelte`、`MemoriesPane.test.ts`
**改什么**
1. 页签收成白话五块（内部 key 可不变）：`已确认 → 已记住`、`候选 → 待确认`、`已归档 → 不再使用`、`冲突 → 和之前不一致`、`行为与摘要 → 高级`（把技术细节/批次/日志收在「高级」）。顶部计数重复与重复总开关（`MemoryCenter` 头部与 `MemoryDataPanel` 各一处）只保留一处。
2. 把面向用户的主要文案里的「候选/置信度/批次/A·B/已失效冲突」换成白话（保留详情折叠里的技术字段）：例如候选卡「要不要记住？」、冲突「和之前的记录不一致：保留旧的 / 换成新的 / 都保留」。`locked` 叫「锁定，不让自动整理改动」。
3. `MemoriesPane` 传给 `MemoryCenter` 一个 `heading` 策略：知识库/成长页内不再出现「记忆中心」这个二级大标题压过页头（直接使用“学习记忆”或与 `FootprintsView` 标题统一，与包 F1 的 tab 标题对齐）。
4. 加回可见的提炼入口：在 `MemoryCenter`（课程范围被选中/`mode="space"` 时）提供「从本课程对话提炼记忆」按钮，复用 `memoryCenterApi.analyzeSpaceMemories(spaceId)`；全局范围时提示“先选一门课程”，不调用不存在的全局接口；AI 未配置时按原有文案提示但禁用/说明。`src/components/spaces/MemoryTab.svelte` 若继续无人引用可暂留（删除属包 N）。
**验收**：记忆中心五个页签文案为白话；开关只出现一次；有课程上下文时可从对话提炼候选记忆；原有确认/忽略/锁定/删除/冲突处理/导出功能不回归；`MemoryCenter.test.ts`、`MemoriesPane.test.ts` 更新通过。
**测试**：`node scripts/dev.mjs test src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts`；`npm run check`。

### 包 I｜Ice 统一与降噪（UI，估 M）
**负责**：UI / 协调者
**文件**：`src/components/ChatWelcome.svelte`、`ChatWelcome.test.ts`、`src/components/CompanionPanel.svelte`、`CompanionPanel.test.ts`、`src/components/reader/ReaderChatPanel.svelte`（若有测试一并）、`src/components/ice/desk/IcePanelWindow.svelte`、`IcePanelWindow.test.ts`、`src/components/ice/chat/IceUsageLine.svelte`（及测试如存在）、`src/components/ice/chat/IceStepTrail.svelte`（仅文案）
**改什么**
1. 自由态开场白（`ChatWelcome` 的 `free` 组）加 3–5 条真实可用的示例问题（例如「帮我建一张闪卡：正面…反面…」「今天有哪些复习」「把这篇整理成笔记」「导出成 PDF」），替换只有「随便问问」的状态；按现有能力选不夸大。`emptyHint` 若已定义则真正渲染（CompanionPanel 约 156 行）。
2. 统一称呼：主要位置统一称 **Ice**；「边读边问 / 备考问答 / 伴读」只作为场景说明副标题，不再写成不同产品名；「英语里它叫 Coach」可在 Coach 空态/Ice 首次进英语时一句说明（Coach 侧文案由 E 窗口或此处仅 CoachHome 一处，避免双改——**本包不改 CoachHome**，只改 Ice 组件与阅读器问答标题中除“边读边问”外仍叫“伴读助手”的文案）。
3. 未配 AI 的前置提示：`CompanionPanel` 打开且未配置 AI 时，在输入区上方显示横幅「还没配好 AI — 用账号登录 / 自填 API Key，不配也能查词、记标记；」+「去设置」，发送后仍保留现有内联提示兜底（与阅读器一致）。
4. 用量条降噪：`IceUsageLine` 默认折叠为一个「用量」轻按钮/小字，展开才显示 总上下文 / 总消耗 Token / 速率；生成中仍显示已用时。保留预算硬阻断与超限提醒。
5. `IcePanelWindow` 文案：去掉让用户理解“快捷窗只能简单操作、复杂回主窗”的说明性长句，只留必要状态（历史/新对话/停止）；行为不改。
**验收**：自由态有 ≥3 条可一键发送的真实能力示例；界面主名称统一为 Ice；未配 AI 时发送前就能看到提示与去设置入口；看板默认不常驻 token/速率；既有 Ice 运行/取消/授权/历史测试全部通过。
**测试**：`node scripts/dev.mjs test src/components/ChatWelcome.test.ts src/components/CompanionPanel.test.ts src/components/ice/desk/IcePanelWindow.test.ts`（及 `src/components/ice/**` 相关）；`npm run check`。

### 包 J｜Core：跟读评分写入 speak 证据（Core，估 S–M）
**负责**：Core / Codex
**文件**：`src/lib/english-coach/harness.ts`、`src/lib/english-coach/workflows.test.ts`（或新增测试文件）、必要时 `src/lib/english-coach/personalization.ts` / 测试
**改什么**
1. `recordEnglishCoachPronunciation`（`harness.ts:565`）在保存发音评分摘要时，对目标文本中命中的已保存词/表达写入 `speak` 维度证据（`recordSkillEvidence(term, 'speak', ...)`）：以逐词得分判断通过与否（不记录/不上传原始录音）；没有命中收藏词时只在 Coach 证据画像里保留跟读评分记录，不编造。
2. 使 `buildEvidenceProfile` 的 speaking 维度能反映这次跟读结果；关闭记忆或拒绝保存时沿用既有边界（评分只在本机）。
**验收**：调用一次 `recordEnglishCoachPronunciation` 后，`recordSkillEvidence(..., 'speak', ...)` 被触发且画像更新；不上传录音；既有发音流程/工作流测试不回归。
**测试**：`node scripts/dev.mjs test src/lib/english-coach/workflows.test.ts src/lib/english-coach/harness.test.ts`；`npm run check`。

### 包 K｜Z-Library 入口降级（UI，估 S）
**负责**：UI / 协调者
**文件**：`src/components/spaces/SpaceMaterialsTab.svelte`、`SpaceMaterialsTab.test.ts`、`src/components/exam/ExamMaterials.svelte`、`src/views/ExamPrepView.test.ts`（仅改含「去 Z-Library 找书」的两处断言，约 119/125 行）
**改什么**（按 D4）
1. 课程「资料」空态与备考资料区不再渲染 `<BookBrowser />`（不再出现「去 Z-Library 找书」主操作）；保留「上传新资料 / 从书架关联 / 浏览网页资料 / 转换格式」。
2. `BookBrowser.svelte` 组件与 `openBookBrowser` 接口保留：学习浏览器（`StudyBrowserSurface`、阅读页头弹层）的常用站点、Ice 在用户明确要求找书时仍可用。
3. 更新相关测试：`SpaceMaterialsTab.test.ts` 删/改 Z-Library 断言；`ExamPrepView.test.ts` 只调整相关断言，把文件其他改动留给 F2（见 §1 独占提醒）。
**验收**：课程与备考资料主界面不再出现 Z-Library；上传/关联/浏览网页正常；学习浏览器与 Ice 找书能力不受影响。
**测试**：`node scripts/dev.mjs test src/components/spaces/SpaceMaterialsTab.test.ts src/views/ExamPrepView.test.ts`；`npm run check`。

---

## 4. 第三批 P2 / 后续（不阻塞前两批）

- **包 L｜今日页「接着来」升级（UI，与 A 同窗口，A 合并后再做）**：文件 `TodayView.svelte`、`TodayReadingEntry.svelte` 及测试。把 `getTodayDigest()` 已算出的 `resume`（最近课堂/阅读会话）与 `suggestion`（考前 14 天冲刺条）接入今天页：最近是课堂时置顶「继续上次课堂」并恢复对话；阅读固定高优槽位不被 `slice(0,5)` 截掉；多个候选按「临近考试 > 课堂 > 复习 > 阅读」排序；「接着来」只保留一个主按钮。
- **包 N｜冗余清理（需要用户确认后再做）**：`SitesView` 并入阅读「发现」、`ConvertView` 收进导入、删除未挂载的 `MemoryTab.svelte` 及其测试、精简 `tours.ts`（259 步 → 按页面合并到 1 套 3–5 步）。先列清单给用户确认，不直接删代码。
- **记忆蒸馏一期**：按 `docs/design/memory-distill.md` 第 1 期单独立项（Core 提取升级 + 画像，UI MemoryCenter 画像页签），不在本次小整改里做。

---

## 5. 最终验收清单（用户在 Dev 里自测）

1. 新装/清空 localStorage 后完成三选一：**不自动出现任何导览**；点页面「怎么用」才出现，初始暂停。
2. 今天页点「添加资料 / 导入」→ 直接进入阅读导入面板（不再「正在接收文章…」）。
3. 新库「每日推送」为默认开启（用户 2026-12-25 要求恢复原行为，不自动抓取改为仅在用户关闭后）；关闭后点「去开启」才开始抓取。
4. 任意问答点「存进知识库」→ 足迹›知识库出现「待整理」→ 点「整理为知识」进入知识列表。
5. 全局搜索点一条记忆 → 打开足迹›记忆并定位，不再跳 `#/settings?tab=memory`。
6. 空课程卡没有三格零值；空知识点页没有一行 0 与空筛选；课程列表/详情/课堂/备考的失败态有重试。
7. 有到期生词/闪卡时，消息铃铛不新增未读；今天页仍有「去背单词 / 复习闪卡」。
8. Ice 自由态有 3–5 条真实示例；界面主称统一为 Ice；未配 AI 发送前可见提示；用量条默认收起。
9. 英语页可一步到「英语阅读」；阅读选区「去练」可选模式；写作主台直接看到题目；词本进度文案不把「已加入背诵」写成「已掌握」。
10. 课程/备考资料主栏不再出现 Z-Library；学习浏览器常用站点与 Ice 找书仍在。

## 6. 分派用语（可直接复制给其他窗口）

> 请阅读 `docs/tasks/remediation-2026-12-25.md`，只执行其中的 **整改包 X**（含它列出的文件与验收标准）。先读 `AGENTS.md`、`docs/requests/dev-workflow.md`，开工先 `node scripts/dev.mjs doctor` 并查看你负责文件的当前 diff；不要碰其他包的文件，不改 git 状态、不动依赖与契约。完成后回复：改动文件、实际执行的测试命令与结果、未验证项/风险。
