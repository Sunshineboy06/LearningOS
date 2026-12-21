# DeepSeek · 导航返回、页签同步与目标页消费

先读 `AGENTS.md`、`docs/reports/core-navigation-audit.md` 和 `docs/requests/navigation/CONTRACT.md`。只修改以下范围：

- `src/App.svelte`
- `src/views/**`（**不含** `TimelineView.svelte`、`NotificationsView.svelte`）
- `src/components/**`
- 对应测试文件（可新增 `src/components/navigation.ts` 及测试等 UI 层模块）
- 报告：`docs/reports/navigation-DeepSeek.md`

不得改 `src/lib/search.ts`、`src/lib/search.test.ts`、`src/lib/notifications.ts`、`src/lib/notifications.test.ts`、`src/views/TimelineView.svelte`、`src/views/NotificationsView.svelte`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json` 或依赖；不改 Git 状态。Antigravity 会按 `CONTRACT.md` 生成新地址，你负责目标页真正消费这些参数。

## 任务

1. **统一历史栈与返回（N01、N04、N05、N06、通用）**
   - 建立 UI 层统一的导航来源记录（可用 `history.state` + `sessionStorage` 记录每一条历史项的 `from` 和唯一 key；监听 `hashchange` 以覆盖普通 `<a href="#/...">`、`navigate()` 和浏览器前进后退）。
   - 「返回」按钮：仅当当前历史项的来源就是期望目标且上一历史项能确认匹配时调用 `history.back()`；否则使用替换或导航到有效父级。禁止只凭 `history.length > 1`，禁止无条件 `history.back()`，禁止用 `navigate()` 新增历史项假装返回。
   - 刷新后尽量保留来源。
   - 阅读器「返回」用来源历史项回退，不新增历史项（课程资料 → 讲义 → 返回后浏览器后退不得重新进入讲义）。
   - 闪卡/复习页返回按来源：从课程列表进回到课程列表，从单课程进回到原课程页签，从搜索/时间线进回到原搜索（带状态）/时间线；不再在「参考讲义 ↔ 知识闪卡」之间打转。
   - 直接链接进入时回退到有效父级，不产生循环。

2. **N02 学习规划返回**
   - 进入 `?tab=plan` 时保存来源页签/子页/`mode`（资料、课堂、知识与练习·错题本等）。
   - `SpaceDetailView.svelte` 关闭规划时恢复原页签并更新地址；从「资料」进去回资料，从错题本进去回知识与练习且错题本子页不丢。
   - 进入规划时 `$effect` 重置选中页签的行为必须调整，不能丢失来源。

3. **N03、N13 英语复习与词本页签**
   - `VocabView.svelte` 支持从 props/路由同步 `tab`（`learn`/`review`/`books`），组件已挂载时路由 `/?tab=words` 等变化也要切换；内部切换页签时通过回调同步地址（按 CONTRACT 的 `#/review?tab=...` 写法）。
   - 手动选择「今日复习」后地址必须是 `#/review?tab=words`；从生词展开原文再返回必须恢复今日复习与当前词，不能落回学新词或要求选词书。
   - 今天「去背单词」到期任务、英语书架「开始复习」进入 `#/review?tab=words`；保留普通「背单词」入口默认学新词行为。
   - 知识闪卡、课程闪卡进入 `#/review?tab=cards[&space=...]`；`?tab=cards` 渲染 `FlashcardReviewView`。
   - `VocabView` 未选词书时直接进入今日复习的行为需符合审计：不要出现无关的学习目标选择弹窗（除非确实没有可复习词时给正常空态）。

4. **N04、N05 备考与课程互跳**
   - 课程「知识与练习」→「继续备考」进入考试详情后，保留「全部考试」入口，同时当来源是课程时显示「返回课程」并回到原课程页签/子页。
   - 考试范围里的课堂链接：课堂页在来源为考试时提供「返回考试」入口（回原考试详情）；左上角课程名是父级导航，保留。
   - 冲刺模式 `mode=sprint`：从冲刺课程进入课堂再返回课程或点课程名，保留 `mode=sprint`（课堂地址可带 `?mode=sprint`）。
   - `ExamPrepView.svelte`、`LessonView.svelte`、`SpaceDetailView.svelte`、`App.svelte` 联动实现。

5. **N06 搜索状态恢复**
   - `SearchView.svelte` 将 `q`、`mode`、`space`、`types` 同步到 `#/search?...`（`replaceState`，不新增历史项），App 解析这些参数并作为 props 传入或由视图读取同步。
   - 从搜索结果打开资料再点返回，恢复原查询、筛选、结果列表和滚动位置；直接打开 `#/search` 保持空白。
   - 搜索结果/时间线进入目标页时来源记录应包含完整搜索地址。
   - 搜索命中目标已删除或不存在时，目标页给出明确提示，不静默落回无关页面。

6. **N07、N08、N10、N11、N12 目标页消费**
   - `App.svelte` 的 `parseHash`/`routeToHash` 支持并保留：`/review` 的 `tab=learn|words|books|cards` 与 `card`、`space`；`/spaces/<id>` 的 `tab=plan|lessons|materials|knowledge|wrongs|exams`、`wrong`、`question`、`kp`、`session`、`mode`；`/lessons/<id>` 的 `chat`（及 `mode`）；`/exam/<id>` 的 `chat`；`/words` 的 `q`；`/search` 的 `q/mode/space/types`。
   - 兼容旧地址：`?tab=exams&wrong=<id>` 按错题本打开；无 actionRoute 以外的旧路由已由 Antigravity 侧处理，但目标页不能静默忽略参数。
   - 闪卡：`FlashcardReviewView.svelte` 接受指定 `card`，即使未到期也展示该卡；`space` 作上下文；卡不存在/已删除给出明确提示和返回；当前卡/队列表述不要误导。
   - 课程错题：`SpaceDetailView.svelte` + `ExamsTab.svelte` 接收 `wrong`，自动切到错题本子页并定位/展开该错题（高亮或滚动）。
   - 题库题目：接收 `question`，自动切到题库并定位该题。
   - 知识点：`KnowledgeTab.svelte` 接收 `kp`，选中/展开/高亮并滚动；不存在给出提示。
   - 生词：`WordsView.svelte` 接收 `q`，预填搜索并过滤/高亮该词；找不到提示。
   - 聊天：
     - `ReaderView.svelte` 接收 `session`（`?tab=chat&session=<id>`）并打开对应会话；
     - `LessonView.svelte` 接收 `chat`，展开伴读面板并激活该会话；
     - `ExamPrepView.svelte` 接收 `chat`，展开伴读面板并激活该会话；
     - `SpaceDetailView.svelte` 遇到 `?tab=chat&session=` 时显示明确提示或会话内容，不静默回课堂；
     - 需给 `CompanionPanel.svelte` / `ReaderChatPanel.svelte` 增加按 session id 激活的入口（可加可选 prop，不破坏既有调用）。
   - 目标不存在或被删除时都必须有可见中文提示，不能静默落到课堂、学新词、今天。

7. **N09 快捷命令**
   - `CommandPalette.svelte` 拆分生词复习、知识闪卡、学新词命令，分别跳 `#/review?tab=words`、`#/review?tab=cards`、`#/review`（或 `?tab=learn`）；删除「统一复习队列」旧描述。
   - 检查其它快捷跳转/最近学习入口是否有同类旧地址。

8. **自测**
   - 为 `VocabView` 路由同步、`App` 解析/返回、`SpaceDetailView` 规划返回与错题定位、`FlashcardReviewView` 指定卡片、`WordsView` 查询、`CommandPalette` 命令补组件/单元测试；尽量新增浏览器自测脚本或说明手动路径。
   - 运行 `npm run check`、`npm test`、`npm run build`。若失败来自 Antigravity 正在编辑的文件，在报告中写明，不要改对方文件。

## 交付

写 `docs/reports/navigation-DeepSeek.md`：按 N01–N13 列出修复、改动文件、测试与实际结果、三项命令结果、未完成项、需 Antigravity 配合的地方。全程简体中文。
