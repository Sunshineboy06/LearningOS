# 英语 Coach 界面交接（DeepSeek B）

> 2026-12-21 · 基线 HEAD `8fe2fd8`（保留工作区既有未提交英语/词典成果）。本文件供 Antigravity（Coach 核心/契约）、DeepSeek A（课堂/备考跨模块入口）与本窗口 B 协同；后续按 `CORE-HANDOFF.md` 实际接口调整并在本文件标注已接入/模拟状态。

## 1. 本窗口边界与端口

- 本窗口独占：`src/views/EnglishView.svelte`、`src/views/EnglishView.test.ts`、`src/components/english/coach/**`、`src/components/english/ExpressionsPane.svelte`。只通过 `src/lib/index.ts` 调核心，不改核心/类型/词典/伴学/App/依赖。
- 隔离端口段：5540–5549（建议 Vite `5540`、模拟端点 `5541`、CDP `5542`）；临时目录 `%TEMP%\lo-agent-deepseek-234-b\`；证据目录 `docs/reports/personal-agent-234-DeepSeek-B/`。
- 不在本窗口范围：`DictionaryBrowser`、词本/背词/词库数据、`public/dict/**`、Tauri/浏览器壳、`src/lib/english-coach/**`。

## 2. 界面消费的状态与身份约定

### 2.1 待确认表达（A1）

- 数据来源：`EnglishCoachSession.pendingActions`（`EnglishCoachPendingAction`，`kind: 'save_expression'`，`payload: { text, meaning?, example?, source?, sourceId? }`），由 `sendEnglishCoachMessage` / `getEnglishCoachSession` 的 `detail.session.pendingActions` 返回；确认接口 `confirmEnglishCoachAction(sessionId, proposalId, approved): Promise<EnglishCoachActionResult>`。
- 界面行为（`EnglishView.svelte`）：
  - 在输入框上方渲染所有待确认卡片（标题 `action.title`、说明 `action.description`、「暂不 / 确认」）；点击后以 `pendingActionBusy = action.id` 锁定全部确认按钮，防止重复提交。
  - 调用前捕获 `sessionId` 与 `action.id`；返回后仅当当前会话仍为同一 `sessionId` 且 `result.detail.session.id` 一致时应用 `detail = result.detail` 与 `coachNotice = result.message`；会话已切换则丢弃迟到结果。
  - 界面绝不直接写表达库、不自行判断授权；用户拒绝（暂不）只调用核心，不显示成功写入；核心返回已处理/过期时只提示，不重复写入。
- 需核心保证（A1，Antigravity）：
  1. 模型发起的 `manage_expressions` `save` 与 `propose_save` 一律转为 `pendingAction`，在用户点击确认前不调用 `saveExpression`、不新增表达；用户口头拒绝保存时不产生待确认、不写入。
  2. 确认动作绑定 `sessionId + proposalId + 原内容快照`；重复确认最多新增一条、第二次返回 `applied: false` 与已处理提示；跨会话、未知/过期、篡改 `payload` 的确认拒绝且不写入。
  3. `confirmEnglishCoachAction` 失败(拒绝权限/过期)时返回结构化结果或可展示错误，不抛崩溃；界面已捕获并显示 `coachError`。

### 2.2 出题状态、判题与证据（A3 / A4）

- 现有状态：`EnglishCoachQuizState { id, materialId, examStyle, delivery, currentIndex, blockRange?, questions[] }`；题目 `{ id, index, kind:'choice'|'open', stem, options?, hint?, explanation?, evidence?:{blockIndex, quote}, attempts[], status, revealed? }`。客户端数据不含未揭示题的 `answer/explanation`。
- 界面行为（`EnglishView.svelte` / `CoachQuizPanel.svelte`）：
  - 出题请求当前固定 `count: 4, delivery: 'one_by_one'`，并将在听力模式附带实际播放范围（见 2.4）。
  - 未揭示不显示答案/解析；提示按钮在提示可见后禁用；逐题一次一题；提交/提示异常保留在题目下方显示并可重试。
  - **需要适配的待判与重试（A3）**：界面将支持“待判 / 重新判题”：当核心返回待判结果（建议在 `EnglishCoachQuizGradeResult` 增加可选 `pending?: boolean; retryable?: boolean; reason?: string`，或抛出带 `retryable` 的错误）时，题目保持未答对、不增加 `attempts`、不增加正确数/已答题统计，保留用户答案并显示「待判：…可重试」与「重新判题」按钮；只有真正完成判题的那一次写入并计数（重试后仅 1 条 attempt）。空答案由界面先行拦截；核心应对空答案、否定句、单字符答案、缺少答案键、模型返回空对象/失败一律不判对、不虚增正确率，移除双向子串兜底。
  - **需要适配的部分成功与证据校验（A4）**：界面记录本次请求的 `requestedCount=4`；若返回 `quiz.questions.length < requestedCount`（或核心附带 `requestedCount/partial/warnings` 可选字段），展示明确提示「只生成了 N / 4 道有效题，可重试」并保留有效题，不把缺题当满题；核心可附带 `partial?: boolean; requestedCount?: number; warnings?: string[]` 于 `EnglishCoachQuizState`（可选，无则界面按数量差判断）。核心须校验题型（六级选择题不降级为开放题）、4 选项唯一、答案键、blockIndex 在授权范围、quote 是原文真实引句；拒绝越界/虚构证据、不得自动改题型。界面防御性校验证据（见下）：仅当 `blockIndex` 合法且位于 `quiz.blockRange`（若有）内、`quote` 非空且能在对应段落原文中找到（忽略首尾空白与连续空白差异）时渲染「原文依据」与「定位原文」；否则不显示虚构证据并可提示「依据未能核验」，不提供定位。
  - 长段落证据：核心按句拆分/保留原始 `blockIndex` 与原文引句坐标（可另加 `charStart/charEnd/sentenceIndex` 可选字段）；界面按 `blockIndex` 高亮并展开对应段落/句子定位，支持第 1400 字符后的事实引句。
- 需核心保证（A3/A4，Antigravity）：见上；由 `CORE-HANDOFF.md` 给出最终字段名后本窗口接入。未到位前界面用夹具模拟 `pending` / `partial` / 无效证据展示。

### 2.3 材料 / 任务 / 题组身份（A2）

- 界面捕获的请求身份：`{ sessionId, taskId: activeTask.id, materialId: material?.id ?? null, quizId: activeQuiz?.id ?? null }`；素材切换或模式切换后 `detail.activeTask`、`detail.material`、`activeQuiz` 派生都按新身份重算。
- 界面行为（需要改造）：
  - `generateQuiz` / `hintQuiz` / `submitQuizAnswer` / `respondPending` / `recordEnglishCoachPronunciation` / `reloadCurrent` 等异步操作在发请求前捕获完整身份（含 `taskId/materialId/quizId`）；返回后只有当前 `detail.session.id + activeTask.id + material.id` 与捕获值一致（`quizId` 对 quiz 操作）且 `result.stale !== true` 时才应用 `detail`/`liveQuiz`，否则静默丢弃迟到结果（不覆盖当前 B 材料/题组、不改可见页面）。
  - `liveQuiz` 需绑定 `materialId/taskId`；`activeQuiz` 仅在 `quiz.materialId === 当前 material.id` 时显示。切换材料/会话时清空 `liveQuiz`、`quizError`、题组 UI 状态。
  - 停止/断网/模型失败时保留原任务与草稿，不显示成功卡。
- 需核心保证（A2，Antigravity）：挂起的出题/提示/判题/生成材料/批改等异步写入在事务内重读任务、材料、版本与题组，过期则丢弃并返回 `stale`/可识别错误，不覆盖新状态。

### 2.4 听力实际播放范围（A5，本窗口主责）

- 界面定义（`CoachListeningWorkbench.svelte` 维护）：
  - `listenedRange: { startBlock: number; endBlock: number } | null`：最近一次**非单句**播放的范围（含 `playAll` / `playBlock` / `playRange` / `playCommand` 的 `startBlock,endBlock`）；`playSentence`、`重播当前句`、`replayEvidence` 等单句重播**不改变** `listenedRange`。
  - 整段/范围播放成功结束（或成功开始）后 `finishedScope=true`，用于出现听后自主选择卡（四级/六级/自由/先不做）并显示实际范围（如「已听完第 2–3 段」）；此前仅在整段播放完（`finishedFull`）才出现的选择卡将扩展到实际范围播放。
  - 换材料（`material.id` 或段落文本变化）清空 `listenedRange`、播放状态、听后选择与题组（已有 `$effect` 重置逻辑扩展）。
  - `getState()` 暴露 `listenedRange`、`finishedScope`；`EnglishView` 的 `buildTurnContext` 在 `playback` 中传 `range: listenedRange`（已有类型 `EnglishCoachTurnContext.playback.range`）；从听力工作台按钮出题时 `generateEnglishCoachQuiz(sessionId, { examStyle, count: 4, delivery:'one_by_one', blockRange: listenedRange ?? undefined })`。
- 对话播放命令：用户说「只听最后两段」→ 核心返回 `playbackCommand: { action:'play', startBlock:1, endBlock:2 }` → 界面 `executePlaybackCommand` 调听力工作台 `playCommand`，播放成功即记录 `listenedRange=[1,2]`。
- 需核心保证（A5，Antigravity）：
  1. 出题请求（含 `generateEnglishCoachQuiz` 的 `blockRange`、对话工具 `manage_quiz create`）只取 `blockRange` 内段落，不把范围外原文（如首段 `PRIVATE FIRST`）放入模型请求；
  2. 提示、判题、原文证据及后续相关模型请求保持同一范围（题目存 `quiz.blockRange`；证据越界/虚构必须拒绝或丢弃；提示不泄露范围外内容）；
  3. 单句重播不改变整场范围；换材料清空旧范围/旧题（旧题不再显示或用于新素材）；
  4. 若用户在对话里明确指定新范围/全文，按当轮明确指令处理（可覆盖旧 `playback.range`），否则默认沿用 `turnContext.playback.range`。

## 3. A1–A5 隔离夹具与预期断言（先夹具后切真实接口）

| 编号 | 隔离夹具输入（合成数据 + 模拟模型） | 预期界面/行为断言 |
|---|---|---|
| A1 | 用户只问「第一句的时态有问题吗？」；模拟模型返回 `manage_expressions {operation:'save', text:'UNASKED EXPRESSION'}` | 不直接新增表达；出现待确认收藏卡（会话+提案绑定）；点「暂不」→表达库/DB 无新增；点「确认」→只新增 1 条；再次触发/重复确认不重复写入；跨会话/篡改提案不写入；用户明确说「别保存」时无待确认且不写入 |
| A2 | 听力材料 A，点六级出题（模拟端点挂起请求）；切换/新建材料 B 并确认返回 B；再释放 A 响应 | 数据库与可见工作台、题组均停在 B；A 的迟到题组/回调不覆盖 B（按 sessionId+taskId+materialId+quizId 核验）；提示/判题/批改迟到同样丢弃 |
| A3 | 开放题参考答案 `Because of the long delay.`，只答 `a`；模拟判题返回 `{}`；另测空答案、否定句、缺答案键、模型失败 | `a` 不判对、不显示「回答正确/已答对」、正确数不增；显示待判+重试；重试成功后仅一条 attempt/一次计数；空答案前端拦截 |
| A4 | 指定六级 4 题模拟仅返回 1 题；某题缺选项；`blockIndex=99`、`quote='Invented quote.'`；长段落第 1400 字符后唯一事实 | 界面明确显示部分成功（1/4）或错误且可重试；不静默缩短；无效证据不显示/不能定位，越界索引被拒绝；长段证据可定位并回跳；题型不静默降级 |
| A5 | 3 段材料，第 1 段含标记 `PRIVATE FIRST`；对话「只听最后两段」→播放 `[1,2]`→重播其中一句→选六级题→提示→作答→定位证据；另一轮换材料再出题 | 所有出题/提示/判题/证据相关模拟请求均不含 `PRIVATE FIRST`；单句重播不改变 `[1,2]`；换材料后旧范围与旧题清空；证据只落在 2–3 段内并高亮原句 |

## 4. 给 DeepSeek A 的进入/返回约定

- 既有阅读/查词交接（`src/components/english/coach/handoff.ts`）：写 `sessionStorage['lo.english.handoff']`（`EnglishCoachHandoff`：`articleId`、`articleTitle`、`text`、可选 `blockIndex/page/prompt/word/sentence`），再跳转 `#/english?from=read`；EnglishView `boot()` 一次性消费并清空，创建翻译会话 + 素材（`sourceType:'reading'`、`sourceId`、`sourceTitle`、`sourceBlockIndex`、`selection`），若带 `prompt` 自动发送。`openWordInCoach(word, {sentence, articleId, articleTitle})` 已用于词典/词本/查词卡。
- 本轮跨模块（课堂/备考选段精读、英语任务进入与返回，CORE-HANDOFF `coach_handoff` 结果卡）约定已实现：
  ```ts
  // src/components/english/coach/handoff.ts 已导出（A 只读导入，不改本文件）
  interface EnglishCoachHandoff {
    articleId: string; articleTitle: string; text: string;
    blockIndex?: number; page?: number; prompt?: string; word?: string; sentence?: string;
    mode?: EnglishCoachMode;            // 新建任务时默认 'translation'（精读/翻译）
    sessionId?: string; materialId?: string; taskId?: string; // 已有 Coach 任务身份
    returnTo?: { hash: string; label: string }; // 如 { hash: '#/lessons/<id>?session=<chatId>', label: '← 返回课堂' }
  }
  export function openEnglishCoachHandoff(payload: EnglishCoachHandoff): void; // 写 sessionStorage + 跳 #/english?from=read
  ```
  - **推荐 A 的点击处理**：`openEnglishCoachHandoff({ articleId: 'lesson:'+lessonId+':'+blockIndex, articleTitle: sourceTitle, text: selectedText, prompt: '请带我精读这段英文，并解释关键词。', mode: 'translation', sessionId: result.sessionId, materialId: result.materialId, taskId: result.taskId, returnTo: { hash: '#/lessons/'+lessonId+'?session='+chatSessionId, label: '← 返回课堂' } })`。`articleId/text/articleTitle` 仍是必填（用于 source 元数据与校验）；`sessionId/materialId/taskId` 来自 `StudyResult coach_handoff` 或 A 通过公共核心创建的记录时，EnglishView 会 `getEnglishCoachSession(sessionId)` 核验存在（缺失时回退新建），按 `taskId/materialId` `resumeEnglishCoachTask`/`setEnglishCoachMaterial` 打开指定任务，不重复导入。
  - **返回**：EnglishView workspace 顶栏在 `returnTo` 且会话匹配时显示 `returnTo.label` 按钮；点击前 `draftRef?.flush()`（保存失败则留在 Coach 并提示，不丢草稿），成功跳转 `returnTo.hash`。`returnTo.hash` 只接受内部路由（拒绝外部 URL/协议）。
  - 旧入口 `#/english?tab=...`、ReaderView `openEnglishPractice`、词典/词本 `openWordInCoach` 保持兼容。

## 5. 状态与待确认

- [x] 初始交接完成（本文件）。
- [x] 已按 `CORE-HANDOFF.md` 接入 A1–A5 真实公共接口：
  - A1：`confirmEnglishCoachAction(sessionId, proposalId, approved, {expectedContentHash, expectedText})`；过滤已处理/其他会话提案；幂等由核心保障。
  - A2：`getEnglishCoachAsyncIdentity(detail)` + `expectedTaskId/expectedMaterialId/expectedMaterialVersion/expectedQuizId`；`stale` 结果丢弃；`reloadCurrent`/计时回调按完整身份核验。
  - A3：识别 `status:'pending_grade'` / `quizPendingCount`；显示「待判」与「重新判题」，通过 `retryEnglishCoachQuizGrade` 重试（仅计一次，分母只用 `gradedCount`）。
  - A4：展示核心 `partial/missingCount/warning` 部分成功与「重新出题」；证据展示前按材料与 `blockRange` 防御性校验（拒绝越界/虚构/未核验证据，不提供定位）；长段证据按引句定位。
  - A5：`CoachListeningWorkbench` 记录实际播放范围（单句重播仅标 `isSentenceReplay` 不改整场范围）；调用 `recordEnglishCoachPlaybackRange` 持久化；`generateEnglishCoachQuiz` 传 `blockRange`、`sendEnglishCoachMessage` 上下文传 `playback.range`；换材料清空旧范围/旧题。
- [x] A1–A5 组件测试与隔离浏览器走查脚本/结果写入 `docs/reports/personal-agent-234-DeepSeek-B/`：组件/视图测试 8 文件 55/55；隔离浏览器 `results-walk-coach.json` 8 组 **35/35**（B01 J01/A1、B02 EN1、B03 J02/EN2/A5/A3、B04 A2、B05 A4、B06 EN3/J03、B07 EN4、B08 J04；14 张截图）。
- [x] 独立抽查 DeepSeek C 的 A6/A7：`scripts/audit-dict.mjs` 独立重算 60 词盲抽（种子 `learningos-r2-2026-12-21`，30/20/10，全部在 889 域、无排除词、哈希排序与 C `blind-sample.json` 完全一致）；实际交付词典 60/60 词条结构/例句/快照一致（`independent-dict-audit.json`）；A6 派生 2280 条全部「同根派生」、算法式误连为 0、`career/display/floor/tense/record/present` 交叉误连全部不存在、人工正例均在；控制词 `judgment`/`enrich`/`turnover` 及 889 扩展覆盖（覆盖 873、搭配 865、例句 866、熟词僻义 11、辨析 69、派生 189、读音 17、异常 5）与 C `meta` 完全一致。语义复核 60 条主体验收通过，保留 4 处非阻断旧义提示（`enrol` vi. 参军、`grab` n. 东方沿岸帆船、`keen` n. 挽歌、`dean` [法] 外交团长；均非首义/非例句义，未改数据）。
- [x] 最终命令见 `docs/reports/personal-agent-234-DeepSeek-B.md`（`npm run check` 0/0；`npm test` 176 文件 1368/1368；`npm run build` 628 modules，12.47s）。
- [x] **2026-12-21 Antigravity 返工同步（B3 / F6，无需 UI 破坏性改动）**：
  - **B3（工具层 `playbackScope` 硬边界）**：`src/lib/english-coach/tools.ts` 中 `read_material_range` 与 `manage_quiz(create)` 均已强制受限于当前活动 `playbackScope`；当用户本轮未明确要求读取全文/首段时，模型显式传入越界范围（如 `[0, 0]`）会被拦截或裁剪到有效播放范围内，杜绝未播放首段（如 `PRIVATE FIRST`）泄露。
  - **F6（`quiz_grade` 聊天卡待判状态同步）**：`manage_quiz(grade)` 返回的 `quiz_grade` 卡片现透传可选字段 `status?: 'graded' | 'pending_grade'`、`countedInScore?: boolean`、`retryable?: boolean`（并检查 `graded.stale`）；当结果为 `pending_grade` 时，工具 trace `ok: false` 且 `summary` 明确显示 `待判题（未计入成绩）`，不再误报「已完成第 X 题判题」。请 DeepSeek B 后续按需在聊天判题卡展示 `status === 'pending_grade'` 徽标与重试入口。
