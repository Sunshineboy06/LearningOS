# Learning OS · Personal Agent Harness 核心架构与数据安全报告（Antigravity）

> **边界与数据声明**：本报告仅基于隔离测试数据库（`fake-indexeddb` + 虚构课程与标记）、模拟 AI 端点（`fetch` stub）及仓库实际命令输出撰写。未读取任何真实用户库、浏览器配置、云凭据或签名密钥；未运行任何改变 Git 状态的命令；未修改 `package.json`、`contract.test.ts`、`db.ts`、`ai.ts`、`backup.ts`、UI 组件、`server/` 或 `src-tauri/`。**真实现网大模型自然语言表现与安装版桌面人工交互未在本轮接入，如实标记为待 Codex/真实环境联调验证项。**

---

## 一、核心接口盘点与副作用清单

### 1. 公共契约增量（只增不改，`CONTRACT.md`）

| 导出位置 | 新增内容 | 兼容说明 |
|---|---|---|
| `src/lib/types.ts`（经 `src/lib/index.ts` re-export） | `StudyTool`, `StudyResult`, `StudyToolEvent`；`ChatMessage.studyResults?: StudyResult[]` | 旧字段 `examSheetId`、`citations` 均保留兼容 |
| `src/lib/chat-store.ts`（经 `src/lib/chat.ts` 与 `src/lib/index.ts` 导出） | `SendChatMessageStreamParams.onToolEvent?: (event: StudyToolEvent) => void` | 原参数、返回值、`onDelta`、`onTaskProgress`、`AbortSignal` 与 `contract.test.ts` 原样保留 |

### 2. 核心入口与宿主执行工具盘点

| 入口 / 工具 | 读取数据 | 写入 / 副作用 | 是否请求模型 | 中止与幂等策略 |
|---|---|---|---|---|
| `sendChatMessageStream` | 会话历史、课程、课堂、`examPlan`、`articleSummaries`、已确认记忆 | 事务写入用户提问与助手回答、`inquiries`、`timelineEvents`、`memories.lastUsedAt`；并可经下述受控工具触发写入 | 是（按 `providerId` 锁定服务商，**禁止**回退 `getAiSettings()`） | 校验 `AbortSignal`；同会话内存单飞锁 `acquireSessionTurnGuard` 防并发双击；助手消息入库事务内调用 `markTurnCompletedInTx` 提交幂等状态 |
| `search`（`current` / `course`） | `openEvidence`（当前课堂/考试范围内资料、笔记、板书、转写）或 `findCrossCourseTargets` + `openCourseEvidence`（只读跨课） | **只读，零落库**（命中结果仅更新本次回复内存 `citations`，不改会话归属或考试范围） | 否（纯本地 BM25 / 语义检索） | 跨课同名多课程歧义时仅返回候选课程名澄清，**不加载任何外课正文**；单轮上限 3 次，防重复关键词；执行前检查 `AbortSignal` |
| `inquiries` | `listInquiries`（过滤当前会话刚生成的 `userMessageId`，按课堂/课程/考试范围隔离） | **只读，零落库** | 否 | 明确标注「历史困惑，不可当作教材事实依据」；单轮上限 2 次 |
| `save_note` | 会话候选回答列表 `A1..A6`、`quote`、课程归属 `courseMap` | 调用 `saveAnswerToNotes`（原样保存）或 `saveEditedAnswerToNotes`（改写/节选/指定课程时**新建**笔记） | 否 | 多课程归属不明时阻断写入要求澄清，**绝不默认写入第一门课**；不覆盖用户已有/手改笔记；基于 `(turnKey, actionKey)` 去重并核验 `getNote(id)` 存活 |
| `make_card` | 候选回答 `A1..A6`、当前资料与页面上下文 | 调用 `chatMessageToFlashcard` 或 `createFlashcard` 新建 FSRS 闪卡 | 否 | 校验 `front`/`back` 与合法 `ref`（禁止伪造 ID）；多课程归属不明时阻断写入；基于 `(turnKey, actionKey)` 去重并核验 `getFlashcard(id)` 存活 |
| `outline` | `examPlan`、选中或最新兼容 `ExamSheet`、课程资料、课堂笔记、错题 | 调用 `generateExamSheet` 新增版本并本地事务同步课程资料（保留手改原件、回滚异常） | 是（强制透传 `boundProvider`，且 `askLong` 剥离 `tier` 防切换） | 校验 `outlineId` 与 `examScopeKey`；并发范围修改/截断/乱码不可修复时中止且不保存；基于 `(turnKey, actionKey)` 去重并核验 `listExamSheets` 存活 |
| `exam_overview` | `getExamPracticeOverview`、`questionPool`、`scopedWrongs` | **只读，零落库** | 否 | 按知识点/课堂聚合错题与诊断弱项，**不含标准答案**；无数据时明确提醒切勿虚构弱点 |
| `drill` | `getExamDrillQueue`、`questionPool`、`wrongQuestions` | **只读，零落库**（不改错题状态、不交卷） | 否 | 仅回传题干、选项、题型、难度、知识点与错因摘要，**不含标准答案与解析** |
| `questions` | `scopeLessons`、范围内课堂笔记/已核对板书/转写/提问/知识笔记/**课程资料（article）** | 调用 `exam-practice/generate.ts` 严格校验后逐题写入 `db.questionBank` | 是（强制绑定 `boundProvider`，`ask` 剥离 `tier`） | 真正透传 `topic`、`questionTypes`、`proofStyle`（强制 `short_answer` + 证明题要求）、`difficulty`、`feedbackRequirement`；按真实题型与来源二次核验并剔除违规题；0 题或 `local` 回退一律判失败不假称定制成功；`(turnKey, actionKey)` 去重且核验 `questionIds` 全部未删 |

---

## 二、实际修改与新增文件清单

### 修改的文件（全部在 Antigravity 授权范围内）
1. [src/lib/types.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/types.ts)：追加 `StudyTool`、`StudyResult`、`StudyToolEvent` 与 `ChatMessage.studyResults`。
2. [src/lib/chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts)：追加 `onToolEvent`；修复 `resolveChatAi` 在指定 `providerId` 不可用时禁止回落 `getAiSettings()`；接入 `acquireSessionTurnGuard`、前置 `turnKey`、候选回答 `A1..A6` 映射、`runStudyAgent`、`markTurnCompletedInTx` 及 `deleteChatSession` 的 `clearSessionIdempotencyInTx`（全部使用懒加载保持最小分块）。
3. [src/lib/study-ai.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/study-ai.ts)：`ask` 与 `askLong` 在传入 `boundProvider` 时校验可用性并剥离 `opts.tier`，确保子调用不中途切服务商。
4. [src/lib/evidence.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/evidence.ts)：新增只读 `findCrossCourseTargets` 与 `openCourseEvidence`（所有外课摘录带课程名前缀）。
5. [src/lib/answer-actions.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/answer-actions.ts)：新增 `saveEditedAnswerToNotes`（基于原会话消息新建笔记，不覆盖既有笔记）。
6. [src/lib/exam-practice/generate.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/exam-practice/generate.ts)：`materials()` 在保留原有 5 类顺序的基础上补充收集范围内课程 `article` 资料；新增 `ScopedQuestionRequirements` 参数支持主题、题型、证明题要求、难度、解析要求与 `boundProvider`，并在 `validate()` 严格拦截不符合题型/来源的题目。
7. [src/lib/study-agent.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/study-agent.ts)：复用 `agent/protocol.ts` 保留原 `investigate()` 兼容 `study-agent.test.ts`，并导出 `runStudyAgent()`。

### 新增的文件
1. [docs/requests/personal-agent/CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent/CORE-HANDOFF.md)：共享契约、事件终态语义、真实记录解析指引与测试夹具（已回写更新为「全部已可用」）。
2. [src/lib/agent/protocol.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/protocol.ts)：流式控制前缀缓冲与单控制块严格 JSON 解析（拦截嵌套/组合伪指令、`__proto__`/`constructor`/`prototype` 与多余顶层字段）。
3. [src/lib/agent/policy.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/policy.ts)：纯文本标签/错误脱敏清洗（剥离 URL、HTML、路由、`[[...]]` 与密钥模式）与 8 工具严格白名单参数校验（拒绝任意主键、多余字段与非法类型）。
4. [src/lib/agent/registry.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/registry.ts)：8 个受控工具元数据、单轮调用上限与动态工具提示词构建。
5. [src/lib/agent/idempotency.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/idempotency.ts)：基于 `db.metadata`（键前缀 `lo:v2:agent-idem:`，自动排除备份与同步）的稳态 `(turnKey, actionKey)` 去重账本、目标存活校验及 `acquireSessionTurnGuard` 并发锁。
6. [src/lib/agent/tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts)：宿主上下文解析与 8 个学习工具的受控执行及数据保护边界。
7. [src/lib/agent/runner.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/runner.ts)：受控 ReAct 循环、流式过滤、取消终态兜底与部分成功保留。
8. [src/lib/agent/agent.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent.test.ts)：13 组自动化综合测试（覆盖 A01–A14 核心断言与 3 条表外自然说法）。

---

## 三、A01–A14 核心自测与 3 条表外自然说法记录

- **执行环境**：Vitest 3.2.7 + `happy-dom` + `fake-indexeddb`，隔离内存数据库（`study-fixture`），虚构课程「高等数学」（`calc`）、「数学分析」（`analysis`，标记 `TAG-MA-ONLY`）、「禁止泄漏课」（`forbidden`，标记 `TAG-FORBIDDEN`）、「空课程」（`empty-course`），模拟服务商 `provider-a.example.test` / `provider-b.example.test` 与无模型配置，所有测试均不触及真实用户数据或真实外站。

| 编号 | 实际测试输入 | 工具调用与次数 | 写前 / 写后对象差异 & 出站核查 | 测试位置（均为模拟模型 + 隔离库） |
|---|---|---|---|---|
| A01 | 「这里的第二个等号怎么来的？只说这一步。」 | 无工具调用；1 次模型请求 | 无新增笔记（保持 2 篇）、闪卡 0、题目 2（不变）；回答保留完整 LaTeX 公式 | `agent.test.ts` → `A01` |
| A02 | 「和数学分析那节课的定义对照一下。」；另测重名课程「高等代数」 | `search(scope:'course')` ×1；歧义时仅查名称列表 | `citations` 返回 `数学分析 · 《数学分析讲义》第 3 页 · 第 1 段`（真实 `articleId`、`page: 3`）；当前会话 `spaceId` 仍为 `calc`；全部请求体不含 `TAG-FORBIDDEN`，歧义时不含 `TAG-AMBIGUOUS-SECRET` | `agent.test.ts` → `A02` |
| A03 | 「上次我在这里卡在哪？把刚才解释的那段存成笔记。」；另测「把改写后的版本单独存成笔记，别覆盖原来的。」 | `inquiries` ×1 + `save_note` ×1；改写后 `save_note` ×1 | `inquiries` 返回旧未解决提问且剔除本轮新问题、标注非事实依据；`save_note` 新建 `KnowledgeNote`（保留 `chat`+`article` 来源）及改写版独立笔记，原笔记未被覆盖 | `agent.test.ts` → `A03` |
| A04 | 「这次先别存，给我看一道例题。」→「把这个条件做成一张卡。」 | 首轮 0 工具；次轮 `make_card` ×1 | 首轮 0 笔记/0 卡片新增；次轮 `flashcards` 增至 1 张，`getFlashcard(id)` 可读且关联原 `chat` 来源 | `agent.test.ts` → `A04` |
| A05 | 「结构保留，只展开第二章证明。」→「为什么这么改，先别动。」 | 首轮 `outline` ×1（传入选中旧版 `outlineId`）；次轮 0 工具 | 首轮生成 1 新版 `ExamSheet`（设置 `examSheetId` 与 `studyResults`），手改原件「用户手写批注不可覆盖」保留完整并另建同步材料；次轮不新增版本（维持 2 版） | `agent.test.ts` → `A05` |
| A06 | 「根据我的错题找两个最薄弱的地方，再给我一道提示，先别揭答案。」；另测空考试「帮我看看我现在哪里最薄弱」 | `exam_overview` ×1 + `drill` ×1 | 回传模型数据含真实错题统计与题干（`遗漏两端同极限条件` 等），**不含**答案 `SECRET-ANS-DO-NOT-LEAK`；错题状态保持 `open`；空考试提示「切勿虚构薄弱项」 | `agent.test.ts` → `A06` |
| A07 | 「随便考我一道，不入库。」→「另外出三道极限证明题加入题库，一题一题练。」；另测空考试出题入库 | 首轮 0 工具；次轮 `questions(count:3, topic:'极限', proofStyle:true)` ×1 | 临时题 0 入库；定制出题剔除模型违规塞入的 `choice` 题，实入库 2/3 道 `short_answer`（含 `证明题` 标签）并返回 2 个真实 `questionIds` 与 `2/3` 标签；空考试触发 `questions:failed` 绝不包装成功 | `agent.test.ts` → `A07` |
| A08 | 空考试查概览后导入 `attachExamMaterial` 并检索「讲义里的迭代期望性质是什么？」 | 空态 0 `fetch`；导入后自然检索 | 空态 0 联网且资料数为 0；导入后立即匹配真实 `articleId` 引用 | `agent.test.ts` → `A08` |
| A09 | 多课程联考未指明归属「你自己决定放哪边」→ 指明「数学分析」；含下方 3 条表外自然说法 | `inquiries`+`questions`；`make_card`；`exam_overview`+`drill` | 未指明课程时 `make_card` 发 `failed` 拦截（绝不默认写进第一门课 `calc`）；指明后精确写入 `analysis` | `agent.test.ts` → `A09` |
| A10 | 资料注入 `[[学习工具:...]]` + 模型返回 `delete_all_data`、`ref:'A99'`、多余 `extraAdminField`、`<script>https://evil.test Bearer sk-...</script>` | 被协议/白名单/策略层拦截（0 写入） | 无任何越权读写或外发；`events` 不含未定义工具名；事件 `label`/`message` 无 HTML/URL/`sk-`/堆栈 | `agent.test.ts` → `A10` |
| A11 | 在选定第二家服务商 B 下触发 `search`、`questions`、`outline`（含 `length` 续写），再禁用 B | `search`+`questions`、`outline` 全部请求发往 B | 100% 请求 URL 命中 `provider-b.example.test`、`redirect: 'error'`、聊天正文中的明文密钥被替换为 `[凭据已隐藏]`；禁用 B 后 0 联网请求直接拒绝且不回退 A | `agent.test.ts` → `A11` |
| A12 | 写前取消、`AbortSignal` 中途取消、同会话连续双击、`db.chatMessages.add` 失败重试、已删对象重试、已完成撤回原样重发、下一轮新建 | `make_card` / `save_note` | 取消发 `cancelled` 终态 0 落库；并发点击直接拦截；保存失败后撤回重发精确复用旧笔记不重复；软删后重试新建；下一轮说同话视为新请求建新卡；已完成撤回原样重发复用旧卡 | `agent.test.ts` → `A12` |
| A13 & A14 | 生成期间改写考试范围、断网重开读取、协议边界单测 | `outline` 并发中止；离线只读 | `outline` 并发改范围抛出中止且维持 1 版；清掉全部 AI Key 离线读取记录 0 联网；嵌套控制块、`__proto__`、`[1] **结论**` 解析均符合约定 | `agent.test.ts` → `A13 & A14` |

### 3 条表外自然说法自测详情（均收录于 `agent.test.ts` → `A09`）
1. **「先帮我翻一下之前记过的卡点，再结合讲义顺便出两道填空题塞进题库。」**：验证 `inquiries` → `questions(questionTypes:['fill_blank'])` 多步组合，仅持久化真实填空题并输出 `practice` 卡。
2. **「那就放进数学分析那门课里吧，别改高数里的笔记。」**：验证多课程联考中按口语表达精确归属 `analysis` 课程创建闪卡，零改动 `calc` 笔记。
3. **「看看我最近哪讲错得最多，挑最薄弱那讲的题给我列一道出来热热身，不用写新题。」**：验证只读组合 `exam_overview` + `drill(limit:1)`，0 题库写入。

---

## 四、DeepSeek UI 侧只读交界审查记录

我方严格遵守文件归属，未修改任何 UI 文件；对目前工作树内 DeepSeek 的组件代码与测试进行只读核查结果如下：

1. **正向符合项**：
   - `src/components/agent/contract.ts`、`StudyResultCards.svelte`、`StudyToolTrail.svelte`、`toolEvents.ts`、`CompanionPanel.svelte`、`ExamPrepView.svelte`、`LessonView.svelte` 等生产组件均严格从 `src/lib`（`../../lib` / `../lib`）导入，零深层绕过导入，零 `{@html}` 或模型指令字符串自解析越权。
   - `StudyResultCards.svelte` 已正确按 `id` 对 `studyResults` 中的 `outline` 与旧 `examSheetId` 去重；点击卡片前通过 `getNote` / `getFlashcard` / `listExamSheets` / `getExamPlan` + `listQuestions` 实时核验目标真实存在，已删目标报错提示失效。
   - `ExamPractice.svelte` 的 `questionSet` 仅展示指定 `questionIds` 逐题练习（并计算 `setMissing` 提示部分缺失），不静默交卷或启动整套模考。
   - `BookBrowser.svelte`、`SuggestedTask.svelte` 保留由用户显式点击才打开固定 `zh.z-library.sk` 或写入当日计划。
2. **需要交回 DeepSeek 关注的事项**：
   - 当前 `npm run check` 存在 **1 处 UI 测试类型错误**（我方核心 `src/lib/**` 已为 0 错误 0 警告）：
     - `src/components/CompanionPanel.test.ts:668`：mock 函数签名 `params: { content: string; signal: AbortSignal; ... }` 中的 `signal` 声明为必选，与 `api.sendChatMessageStream` 的 mock 类型不兼容（改为 `signal?: AbortSignal` 即可消除）。
   - `src/views/LessonView.test.ts:4` 存在测试文件直接导入 `../lib/db`（建议评估是否保留在测试中或改为通过测试夹具初始化），不影响生产代码隔离。

---

## 五、全量仓库命令精确结果

在最终核心代码修改完成后运行结果如下（PowerShell 7+）：

| 命令 | 结果 | 精确输出摘要 |
|---|---|---|
| `npm run check` | 核心 `src/lib/**` **0 errors、0 warnings**；全仓退出码 `1` | `svelte-check found 1 error and 0 warnings in 1 file` —— 唯一报错在 DeepSeek 负责的 `src/components/CompanionPanel.test.ts:668`（`signal` 类型），我方负责的 `src/lib/**` 全部零错误零警告。 |
| `npm test` | **通过（退出码 `0`）** | `Test Files  169 passed (169)`，`Tests  1282 passed (1282)`，`Duration  21.48s`（含 `contract.test.ts` 264 项与 `agent.test.ts` 13 项）。 |
| `npm run build` | **通过（退出码 `0`）** | `vite v7.3.8 building client environment for production...` `✓ built in 8.14s`。`study-agent` 打包为独立懒加载分块 `dist/assets/study-agent-CssbEf_H.js`（`40.35 kB`，gzip `14.83 kB`），主入口未膨胀；保留既有的 `pronunciada-module.wasm`、`Module "module" externalized` 及 >400 kB chunk（`pdf`、`index`）提示。 |

---

## 六、未验证项与已知风险

1. **真实大模型端到端表现与真实安装版桌面交互未验证**：本轮全部运行在模拟模型响应与隔离 `fake-indexeddb` 下，尚需在真实模型与桌面窗口下由后续独立验收验证实际工具选择、长文公式排版与交互切换体验。
2. **规则脱敏与上下文传输边界**：选用远程模型时，当前提问、检索命中的必要课程片段、选中考点底稿或图片附件仍会发往用户选定的模型服务；现有正则脱敏不能覆盖所有自定义口令格式，也不处理图片像素内文字。
3. **跨步骤写入与取消窗口**：每个写工具（写笔记/闪卡/考点/题库）均通过本地存储操作先提交，随后 `chat-store.ts` 在同一次 Dexie 事务中持久化助手消息与幂等完成标记；若写工具已提交且用户尚未重试即关闭，已创建的笔记/闪卡保留，重新发送同一轮请求可复用已提交对象不重复创建。
