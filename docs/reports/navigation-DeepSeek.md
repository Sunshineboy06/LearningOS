# 跨板块导航专项 · DeepSeek 交付报告

负责范围：导航返回、页签同步、快捷命令与目标页消费（N01–N06、N09、N13，以及 N07、N08、N10、N11、N12 的目标页消费）。
本报告只记录本窗口实际修改与验证的内容；未执行任何 `git add` / `commit` / `reset` / `checkout` / `stash`，未修改 `src/lib/search.ts`、`src/lib/notifications.ts`、`src/views/TimelineView.svelte`、`src/views/NotificationsView.svelte`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json` 或依赖。

## 一、总体改动与文件清单

### 新增文件

- `src/components/navigation.ts`：UI 层统一路由解析/构建、历史项来源记录、返回确认、搜索状态构建、课程规划返回目标与滚动位置存储。
- `src/components/navigation.test.ts`：路由契约、历史来源、前进后退、刷新恢复、替换地址、flashcard 返回来源与课程返回目标测试。
- `src/components/CommandPalette.navigation.test.ts`：快捷命令拆分测试。
- `src/views/SearchView.test.ts`：搜索状态恢复、地址同步与滚动恢复测试。
- `src/views/VocabViewRouteHarness.svelte`：仅测试用包装组件，用于验证已挂载 VocabView 在路由页签变化时的行为。

### 修改文件

- `src/App.svelte`
- `src/components/CommandPalette.svelte`
- `src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`
- `src/components/reader/ReaderChatPanel.svelte`、`src/components/reader/ReaderChatPanel.test.ts`
- `src/components/spaces/ExamsTab.svelte`
- `src/components/spaces/KnowledgeTab.svelte`
- `src/views/VocabView.svelte`、`src/views/VocabView.test.ts`
- `src/views/FlashcardReviewView.svelte`、`src/views/FlashcardReviewView.test.ts`
- `src/views/WordsView.svelte`、`src/views/WordsView.test.ts`
- `src/views/SearchView.svelte`
- `src/views/SpaceDetailView.svelte`、`src/views/SpaceDetailView.test.ts`
- `src/views/ReaderView.svelte`
- `src/views/ExamPrepView.svelte`、`src/views/ExamPrepView.test.ts`
- `src/views/LessonView.svelte`
- `docs/reports/navigation-DeepSeek.md`（本报告）

注：工作树中 `src/lib/search.ts`、`src/lib/notifications.ts`、`src/views/TimelineView.svelte`、`src/views/NotificationsView.svelte` 等由 Antigravity 同步修改，本窗口未触碰；最终三项命令是在双方改动合并后的当前工作树上运行的。

## 二、按编号列出修复

### N01 历史项来源与统一返回

- 在 `src/components/navigation.ts` 中为每条历史项记录 `{ key, hash, from, fromKey }`，保存在 `history.state.loNav` 与 `sessionStorage` 注册表（`lo.nav.entries.v1`）中；`initNavigation` / `syncNavigation` 覆盖初始打开、普通 `<a href="#/...">`、`navigate()`、浏览器前进后退，刷新后从 `history.state` 恢复来源；`replaceCurrentHash` 在替换地址时不新增历史项并保持 key。
- `App.svelte` 的 `returnToSource(fallback, expected?)` 仅在 `canReturnToSource` 通过时调用 `history.back()`：要求当前历史项记录了 `from/fromKey`，且注册表中来源项仍指向同一地址，并且来源不是当前自身；否则使用 `replaceCurrentHash(..., { clearSource: true })` 替换到有效父级，绝不依靠 `history.length`，也不用 `navigate()` 推送假返回项。
- 阅读器返回改为 `handleReaderBack`：来源匹配时 `history.back()`，直接链接无来源时回退并替换为 `/reading`；直接打开课程资料时 `ReaderView` 走 `onDirectBack` → `handleDirectReaderBack`，替换当前项到 `/spaces/<id>?tab=materials`，不留“返回后浏览器后退又进讲义”的历史项。
- 闪卡页 `leaveFlashcards` 按来源返回：来源为课程列表、单课程页签、搜索（完整查询地址）、时间线时用 `history.back()`；直接链接回退到 `/spaces/<id>?tab=knowledge` 或 `/spaces`；`isFlashcardReturnSource` 拒绝 `read` / `lesson` 来源，避免「讲义 ↔ 知识闪卡」打转。
- 删除旧的 `history.length > 1` 判断与旧的 `history.replaceState(article/readerFrom)` reader 来源机制。

### N02 学习规划返回

- `SpaceDetailView.svelte` 重写页签同步：非 `plan` 路由记录当前页签/子页到组件状态与 `sessionStorage`（`rememberCourseReturn`）；`?tab=plan` 不再把 `selectedTab` 重置为空，而是保留进入前页签；`openPlanner` 记住 `currentSubKey`（`materials` / `wrongs` / `exams` / `knowledge` 等）；`closePlanner` 恢复原页签/子页并调用 `onTabChange`；直接打开 `?tab=plan` 时优先读取 `sessionStorage` 中上次页签，否则回退 `lessons`。
- `App.svelte` 的 `updateSpaceRoute` 继续通过 `replaceCurrentHash` 更新地址并保留 `mode=sprint`；从「资料」进入规划关闭后回资料，从错题本进入规划关闭后回「知识与练习 · 错题本」，Web 实测通过。

### N03 / N13 英语复习与词本页签、今日复习入口

- `App.svelte` / `navigation.ts` 的 `/review` 路由支持并保留 `tab=learn|words|books|cards`、`space`、`card`；`tab=flashcards` 兼容为 `cards`；`routeToHash` 完整编码输出。
- `VocabView.svelte` 支持外部 `tab` prop（`learn` / `words` / `books` / `cards` 映射到内部页签）与新增 `onTabChange`；组件已挂载时外部路由变化通过 `$effect` 切换页签，内部点击页签通过回调由 App 用 `replaceCurrentHash` 同步为 `#/review?tab=words|learn|books`；未选词书进入今日复习时直接渲染 `ReviewView`，不显示学习目标选择弹窗。
- App 给 `TodayView`、`LibraryView` 的 `onGoReview` 改为 `navigate('/review?tab=words')`；普通「背单词」入口（`#/review`、顶部「背单词」、快捷命令学新词）保持默认学新词。
- `TodayView` 知识闪卡仍进入 `#/review?tab=cards`；`SpacesView` / `SpaceDetailView` 闪卡入口进入 `#/review?tab=cards[&space=...]`；`?tab=cards` 渲染独立 `FlashcardReviewView`。
- 浏览器实测：`#/review` 默认学新词；点击「今日复习」地址变为 `#/review?tab=words`；切到其他页签再改地址、书架「开始复习」均正确进入今日复习；进入今日复习不出现目标选择弹窗。

### N04 课程继续备考与返回课程

- `App.svelte` 从当前历史项来源解析 `examReturnCourse`：当来源为 `/spaces/<id>?...` 时向 `ExamPrepView` 传入 `returnCourse` 与 `onReturnCourse`。
- `ExamPrepView.svelte` 保留「全部考试」入口，并在存在课程来源时显示「返回课程」按钮；点击通过 `handleReturnCourse` 优先 `history.back()` 回原课程页签/子页（含错题本子页），来源不匹配时替换为原来源地址，不会丢失原页签。
- `ExamPrepView` 新增 `?chat=<sessionId>` 支持：展开伴读面板并把会话 id 传给 `CompanionPanel`（见 N11）。

### N05 备考课堂互跳与冲刺模式保留

- 路由 `lesson` 支持并保留 `chat`、`mode=sprint`；`exam` 支持 `chat`。
- `App.svelte`：`SpaceDetailView` 的 `onOpenLesson` 改为 `openLessonFromSpace`，在 `mode=sprint` 下课堂地址自动带 `?mode=sprint`；`LessonView` 的课程名返回改为 `backToLessonCourse`，始终带当前 `mode`。
- `LessonView.svelte` 在来源为考试（`lessonReturnExamId` 非空）时提供「返回考试」按钮，调用 `handleReturnExam` 回原考试详情；左上角课程名父级导航保留；同课程其他课堂链接也保留 `?mode=sprint`。
- 浏览器实测：冲刺课程 → 开始课堂 → 地址含 `?mode=sprint`；点课程名返回课程仍保留 `mode=sprint`。

### N06 搜索状态与滚动恢复

- `App.svelte` 解析 `/search` 的 `q`、`mode`、`space`、`types` 并传入 `SearchView`；`SearchView.svelte` 在挂载/外部路由变化时恢复查询、模式、课程与类型筛选。
- `SearchView.svelte` 将 `q/mode/space/types` 通过 `buildSearchHash` 与 `replaceCurrentHash` 用 `replaceState` 同步到 `#/search?...`，默认值（`mode=all`、无筛选）不写入地址，输入/筛选变化不新增历史项；直接打开 `#/search` 保持空白不发起搜索。
- 滚动位置：`SearchView` 在滚动（requestAnimationFrame 节流）和打开结果前保存当前历史项的 `scrollY`；重新进入/返回检索时在搜索结果渲染完成后恢复滚动位置；来源地址包含完整搜索参数，供阅读器等目标页 `history.back()` 回带状态搜索页。
- 浏览器实测：搜索输入与模式/类型筛选同步地址且 `history.length` 不变；离开后浏览器后退可恢复 URL 与查询条件；滚动恢复另有单元测试验证 `scrollTo` 被调用为目标位置。

### N07 / N08 知识闪卡目标与旧地址

- `navigation.ts` 的 `/review` 解析 `tab=cards`、`card`、`space`；`/spaces/<id>?tab=flashcards` 旧地址映射为 `#/review?tab=cards&space=<id>[&card=...]`，避免旧检索/通知落到课堂或学新词。
- `FlashcardReviewView.svelte` 新增 `cardId` prop：直接通过核心 `getFlashcard(id)` 加载指定卡片，即使尚未到期也展示；`space` 只作课程上下文（课程名 chip 与返回目标，不限制展示该卡）；指定查看时文案为「正在查看指定闪卡（即使尚未到期也可以查看）」「指定查看」，不显示误导性的「剩余 N 张」；卡片不存在或 `deletedAt` 已设置时显示「这张闪卡已删除或不存在」及「返回上一页」「查看全部到期闪卡」，不落到学新词或空队列。

### N09 快捷命令拆分

- `CommandPalette.svelte` 将原「背单词 · 今日复习 / 统一复习队列」拆为：
  - 「背单词 · 学新词」→ `#/review`
  - 「英语生词 · 今日复习」→ `#/review?tab=words`
  - 「知识闪卡」→ `#/review?tab=cards`
- 删除「英语生词与知识闪卡 FSRS 间隔重复统一复习队列」旧描述；检查视图与组件内其余复习入口地址，未再发现统一队列旧文案或 `/review` 裸地址误用于到期复习入口。
- 新增 `CommandPalette.navigation.test.ts` 验证命令、目标地址与旧文案不再出现。

### N10 错题与题库题目定位

- `navigation.ts` 解析 `/spaces/<id>` 的 `wrong`、`question`、`kp`、`session`、`mode` 并保留到 hash；兼容旧地址 `?tab=exams&wrong=<id>`。
- `SpaceDetailView.svelte` 将 `initialWrongId`、`initialQuestionId`、`initialKpId` 传给 `ExamsTab` / `KnowledgeTab`。
- `ExamsTab.svelte` 新增 `initialWrongId` / `initialQuestionId`：接收 `wrong` 自动切到错题本（`?tab=exams&wrong=` 旧地址也按错题本处理），放宽状态筛选定位并高亮、滚动到对应错题；接收 `question` 自动切到课程题库，清空筛选并高亮滚动到对应题目；目标不存在时显示「找不到这道错题…」「找不到这道题目…」明确提示。

### N11 聊天会话深链

- `navigation.ts` 支持 `#/read/<id>?tab=chat&session=<id>`、`#/lessons/<id>?chat=<id>`、`#/exam/<id>?chat=<id>`、`#/spaces/<id>?tab=chat&session=<id>`。
- `ReaderView.svelte` 新增 `initialTab`、`chatSessionId`、`onDirectBack`；遇到 `tab=chat` 或 `session` 时自动展开问答面板（窄屏打开聊天抽屉）并在文章加载后保持打开，同时把 `initialSessionId` 传给 `ReaderChatPanel`。
- `ReaderChatPanel.svelte` 新增 `initialSessionId`：按 id 通过 `getChatSession` 加载指定文章会话（不再总是取当前文章默认会话），校验归属文章；会话不存在/不属于当前文章时显示「找不到这个对话，它可能已被删除或不存在。」并提供「打开当前文章的对话」恢复默认会话。
- `CompanionPanel.svelte` 新增 `initialSessionId`：课堂/考试深链按 id 激活目标会话并校验 `lessonId` / `examPlanId` 归属；找不到时显示明确中文提示和「打开当前对话」按钮，仍可继续使用面板。
- `LessonView.svelte` / `ExamPrepView.svelte` 在存在 `chatSessionId` 时强制展开伴读面板并传递 `initialSessionId`；`SpaceDetailView.svelte` 遇到 `?tab=chat&session=` 不再静默回课堂，而是展示「关于本课程的旧对话」与消息内容（纯文本渲染），会话缺失/不属于当前课程时显示「找不到这个对话」并给出「返回课堂」「全部课程」入口。

### N12 生词与知识点定位

- `WordsView.svelte` 新增 `initialQuery`（来自 `#/words?q=`）：预填搜索并过滤、高亮匹配词卡、展开并滚动到目标词；找不到时显示「词本里没有找到「…」…」与「清空搜索」按钮（同时用 `replaceCurrentHash` 清掉地址中的 `q`）；目标词不存在不再只落到普通空态。
- `KnowledgeTab.svelte` 新增 `focusKpId`：切到「知识与练习」后等待数据加载，清空筛选、展开详情与祖先节点、高亮并滚动到 `[data-kp-id]`；知识点不存在时显示「找不到这个知识点，它可能已被删除或不属于当前课程。」并停留在知识与练习页。

### N13 复习/闪卡地址与页签同步

- 与 N03 合并实现：`#/review` 默认学新词；`?tab=learn|words|books` 与 VocabView 内部页签双向同步；`?tab=cards[&space=]` 独立闪卡页；今天、书架、快捷命令与页签切换地址一致。
- 浏览器实测覆盖：裸 `/review` 默认学新词；手动切今日复习地址变 `#/review?tab=words`；外部改 hash 组件不重载也会切换页签；书架「开始复习」进入 `#/review?tab=words`；闪卡页返回 `history.back()` 且不新增历史项。

## 三、测试与实测结果

### 自动化测试（新增/扩展）

- `src/components/navigation.test.ts`：12 项通过（路由解析/编码、复习/课程/课堂/考试/文章会话/生词/搜索参数、旧 `tab=flashcards`、旧 `tab=exams&wrong`、历史来源、返回匹配、前进后退、replaceCurrentHash、clearSource、刷新恢复来源与滚动、课程规划返回目标）。
- `src/components/CommandPalette.navigation.test.ts`：2 项通过。
- `src/views/SearchView.test.ts`：4 项通过（含挂载滚动重置不覆盖历史项、恢复完成后 `preventScroll` 聚焦的竞态回归测试）。
- `src/views/FlashcardReviewView.test.ts`：由 3 项扩为 5 项通过（指定未到期卡片、缺失/已删除卡片提示与返回）。
- `src/views/WordsView.test.ts`：由 3 项扩为 4 项通过（`q` 预填/过滤/高亮/缺失提示/清空）。
- `src/views/VocabView.test.ts`：由 8 项扩为 9 项通过（已挂载路由页签同步与内部切换回调）。
- `src/views/SpaceDetailView.test.ts`：由 3 项扩为 8 项通过（规划从资料/错题本返回、直接 `?tab=plan` 恢复上次页签、错题/题目/知识点定位、三类缺失提示、课程旧对话内容/缺失提示）。
- `src/components/CompanionPanel.test.ts`：新增深链会话激活与缺失提示测试（共 7 项通过）。
- `src/components/reader/ReaderChatPanel.test.ts`：新增文章会话深链与缺失提示测试（共 14 项通过）。
- `src/views/ExamPrepView.test.ts`：新增保留「全部考试」、显示「返回课程」与 `?chat=` 展开伴读测试（共 4 项通过）。

### 真实浏览器走查

使用隔离 Vite 开发服务（`--port 5298 --strictPort --mode development`，`LO_DATA_PORT=5996`、`LO_GATEWAY_PORT=5997` 指向关闭端口，避免命中正式版 5181 网关）与全新临时 Chromium profile，通过临时 CDP 脚本 `C:\Users\21715\AppData\Local\Temp\lo-english-walk\nav-walk.mjs` 实测，共 20/20 检查通过：

- N03/N13：裸 `/review` 默认学新词；点「今日复习」地址变 `#/review?tab=words` 且选中今日复习；直接进入今日复习不出现目标选择弹窗；已挂载时改 hash 切回/切到学新词与今日复习；书架「开始复习」进入 `#/review?tab=words`。
- N01：`#/spaces → #/review?tab=cards` 新增 1 条历史项；点「返回」回到 `#/spaces` 且未新增历史项（`history.length 9 → 9`）。
- N02：新建课程 → 资料 → 本周任务 → 返回课程回到资料；知识与练习·错题本 → 本周任务 → 返回课程回到知识与练习·错题本。
- N05：冲刺课程 → 开始课堂地址带 `?mode=sprint`；点课程名返回课程仍保留 `mode=sprint`。
- N06：搜索输入/模式/类型筛选同步地址且 `history.length` 不变；离开后浏览器后退恢复 URL 与查询。
- N09：命令面板不含「统一复习队列」，选「英语生词 · 今日复习」进入 `#/review?tab=words`。
- 无未捕获前端异常；仅有隔离端口 `/gw/health`、`/api/v1/health` 预期的 500 网络日志。

未做真实浏览器走查、但由自动化测试覆盖的路径（手动路径见下）：N04 课程→继续备考→返回课程；N05 备考范围→课堂→返回考试；N07/N08 检索/时间线→闪卡指定卡与已删除卡；N10/N12 错题/题目/知识点/生词定位；N11 文章/课堂/考试/课程旧对话深链；N06 检索结果→资料→阅读器返回后的滚动位置恢复。这些均已有组件/单元测试，建议 Codex 验收时按完整数据路径复测。

## 四、三项命令结果

在当前合并后的工作树执行：

- `npm run check`：`svelte-check found 0 errors and 0 warnings`。
- `npm test`：`163 passed (163)` 个测试文件、`1225 passed (1225)` 项测试，约 23.51 秒；stderr 中仍有既有的 `127.0.0.1:3000 ECONNREFUSED` 噪音（不影响通过）。
- `npm run build`：成功，`built in 7.08s`；保留既有构建警告（`pronunciada-module.wasm` 运行时解析、`pronunciada-module.mjs` 外部化、`english-coach/store.ts` 动态与静态混合导入提示、部分 chunk 超过 400 kB），无新增错误。

## 五、未完成项与需配合事项

1. **入口侧地址由 Antigravity 负责**：当前工作树中其 `search.ts` / `TimelineView.svelte` / `NotificationsView.svelte` 已更新为 `#/review?tab=cards&card=...`、`#/spaces/...?tab=wrongs&wrong=`、`?tab=exams&question=`、`?tab=knowledge&kp=`、`#/words?q=` 等；本窗口的目标页均已消费并兼容旧地址（`tab=flashcards`、`tab=exams&wrong=` 等）。若其后续继续调整字段名，请保持 `CONTRACT.md` v1 参数名不变。
2. **旧 `/chat/<id>` 路由**：`CONTRACT.md` 未定义该旧地址的新形态，本窗口未在 `App.parseHash` 中增加 `/chat/<id>` 分支；需要 Antigravity 在其入口兼容层将其转换为 `#/read/<articleId>?tab=chat&session=<id>` 或 `#/spaces/<id>?tab=chat&session=<id>`，或由协调者确认是否要 App 兜底。
3. **真实浏览器未覆盖的路径**：见第三节末尾列表；不影响已完成的组件/单元测试结果，但在有真实课程、考试、闪卡、错题与聊天数据的环境下仍应做一次端到端复测，尤其检查 N04「返回课程」在来源页签为错题本时、N11 四类聊天深链展开伴读与注销/已删除目标的提示。
4. **手动复测路径**：
   - N01：`#/spaces → 课程到期闪卡 → 出自讲义 → 返回复习 → 返回`（应回课程列表/原课程页签，浏览器后退不回讲义）。
   - N02：`课程 → 资料/知识与练习·错题本 → 本周任务 → 返回课程`（回原页签/子页）。
   - N03/N13：`#/review → 点击今日复习`（地址 `#/review?tab=words`）；`#/review` 默认学新词；书架「开始复习」。
   - N04/N05：`课程知识与练习 → 继续备考 → 全部考试/返回课程`；`备考 → 考试范围课堂 → 返回考试`；`?mode=sprint` 课堂返回与课程名返回。
   - N06：`#/search` 输入查询并选模式/课程/类型 → 打开资料 → 阅读器返回（恢复查询/筛选/滚动）。
   - N07/N08：`#/review?tab=cards&card=<id>`（未到期可看；删除后显示明确提示）；检索/时间线闪卡命中。
   - N09：`Ctrl+K` 搜「生词」「闪卡」「学新词」。
   - N10/N12：`#/spaces/<id>?tab=wrongs&wrong=<id>`、`?tab=exams&question=<id>`、`?tab=knowledge&kp=<id>`、`#/words?q=<word>`。
   - N11：`#/read/<articleId>?tab=chat&session=<id>`、`#/lessons/<id>?chat=<id>`、`#/exam/<id>?chat=<id>`、`#/spaces/<id>?tab=chat&session=<id>`。

## 六、独立验收退回修复记录（2026-12-21）

针对 `docs/reports/navigation-acceptance-DeepSeek2.md` 的退回两项已修复：

1. **N06 检索滚动恢复竞态**：修改 `src/views/SearchView.svelte`：
   - 存在 `pendingScrollRestore` 时，挂载阶段不再立即聚焦搜索框；恢复完成后再以 `inputEl.focus({ preventScroll: true })` 聚焦（并兼容不支持 options 的降级）；
   - 恢复完成前禁止滚动监听保存位置，避免 App 在路由提交时的 `scrollTo(0)` 把 `0` 写回当前历史项；恢复时等待 `tick` + 一帧后记录实际位置并重新开启滚动保存；
   - 新增 `src/views/SearchView.test.ts` 回归测试覆盖「挂载时 scroll 事件不覆盖 900、恢复完成后聚焦且滚动保持 900」。
   - 真实无头浏览器重复验证（隔离 Vite 5298 + 全新临时 profile，临时脚本 `C:\Users\21715\AppData\Local\Temp\lo-english-walk\n06-regression.mjs`）：使用 26 份合成资料、精确关键词 + 课程 + 类型筛选，滚动到 900 → 打开资料 15 → 阅读器「返回检索」→ 连续 8 轮浏览器前进/后退 → 刷新检索页，**24/24 检查通过**；初始返回、8 轮前进/后退、刷新后 `scrollY` 均为 `900`，历史项 `scrollY` 保持 `900`（未被写回 0），查询/筛选/结果数量保持，无未捕获前端异常。
2. **日期敏感测试夹具**：`src/views/SpaceDetailView.test.ts` 中将 `本周复盘` 任务的 `dueDate` 由硬编码 `2026-12-18` 改为动态取测试运行当天本地日期，保证跨周后仍在当前周内；`src/views/SpaceDetailView.test.ts` 8 项通过。

修复后三项命令（2026-12-21）：
- `npm run check`：`svelte-check found 0 errors and 0 warnings`（退出码 0）。
- `npm test`：`163 passed (163)` 个测试文件、`1225 passed (1225)` 项测试，约 23.51 秒（退出码 0；仅既有 `127.0.0.1:3000 ECONNREFUSED` 日志噪音）。
- `npm run build`：成功，`built in 7.08s`（退出码 0，既有警告不变）。
