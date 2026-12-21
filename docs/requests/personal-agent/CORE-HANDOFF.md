# 核心契约与伴学工具交接文档（CORE-HANDOFF）

本文件面向 DeepSeek 界面开发与 Codex 验收，记录 `CONTRACT.md` 约定的核心公共接口、事件顺序、持久化结果与真实记录读取方式。所有内容以当前源码为准，绝不把模拟数据当成生产能力。

---

## 1. 公共导出与契约字段

以下类型与入口均仅从 `src/lib/index.ts` 导出（UI 禁止深层导入 `src/lib/**`）：

| 名称 | 形态 | 状态 | 说明 |
|---|---|---|---|
| `StudyTool` | 类型导出 | **已可用** | `'search' \| 'inquiries' \| 'save_note' \| 'make_card' \| 'outline' \| 'exam_overview' \| 'drill' \| 'questions'` |
| `StudyResult` | 类型导出 | **已可用** | 见下表结果联合类型 |
| `StudyToolEvent` | 类型导出 | **已可用** | `{ callId, tool, state: 'running' \| 'done' \| 'failed' \| 'cancelled', ... }` |
| `ChatMessage.studyResults` | 可选字段 `StudyResult[]` | **已可用** | 仅持久化本轮真实落库的结果卡；历史旧消息仍兼容 `examSheetId` |
| `SendChatMessageStreamParams.onToolEvent` | 可选回调 `(event: StudyToolEvent) => void` | **已可用** | 实时工具运行/终态回调，原有 `onDelta`、`onTaskProgress`、`signal`、`outlineId` 均保持兼容 |
| 真实伴学工具执行接线 | 运行时执行（8 大工具 + 幂等 + 安全拦截） | **已可用** | `search`、`inquiries`、`save_note`、`make_card`、`outline`、`exam_overview`、`drill`、`questions` 全部已接入真实核心接口与事件流 |

### `StudyTool` 与 `StudyResult` 对应关系

| `tool` | 模式 | `onToolEvent` `done.result` | 是否写入 `ChatMessage.studyResults` | 备注 |
|---|---|---|---|---|
| `search` | 只读 | `{ kind: 'evidence', count, label }` | 否 | 真实命中片段继续写入 `ChatMessage.citations` |
| `inquiries` | 只读 | `{ kind: 'evidence', count, label }` | 否 | 检索学生真实历史困惑，不进入 `citations` |
| `exam_overview` | 只读 | `{ kind: 'evidence', count, label }` | 否 | 统计当前考试错题与诊断薄弱点（仅备考） |
| `drill` | 只读 | `{ kind: 'evidence', count, label }` | 否 | 读取真实待攻克错题/薄弱题队列（仅备考） |
| `save_note` | 写入 | `{ kind: 'note', id, label }` | 是 | `id` 为 `KnowledgeNote.id` |
| `make_card` | 写入 | `{ kind: 'card', id, label }` | 是 | `id` 为 `Flashcard.id` |
| `outline` | 写入 | `{ kind: 'outline', id, label }` | 是 | 同时设置 `ChatMessage.examSheetId = id`（仅备考）；单课程同步唯一课程，多课程默认 `label` 为「考点梳理（仅本次备考）」（除非用户明确指定同步某门课）；UI 须按 `id` 与 `examSheetId` 去重 |
| `questions` | 写入 | `{ kind: 'practice', planId, questionIds, label }` | 是（仅实际入库 ≥ 1 题） | 仅用户明确要求入库时调用；临时出题直接走对话回答不写库 |

---

## 2. 事件顺序、终态与取消语义

1. **普通问答**：当模型无需调用工具直接作答时，不触发 `onToolEvent`，保持原流式 `onDelta` 输出与 `citations`。
2. **工具调用生命周期**：
   - `callId` 由宿主生成，每个工具动作先派发 1 次 `{ callId, tool, state: 'running' }`；
   - 随后必然且仅派发 1 次终态事件：`done`、`failed` 或 `cancelled`；
   - 同步通过 `onTaskProgress` 发送简短中文进度文案（如「正在检索课程资料…」「正在保存学习笔记…」），旧监听器保持兼容；
   - 若工具执行过程中收到 `AbortSignal` 取消或主流程已结束，立即发出 `{ callId, tool, state: 'cancelled', message: '操作已取消' }`（仅未发终态的动作），此后不再派发任何晚到 `onToolEvent`、`onDelta` 或 `onTaskProgress`。
3. **多动作与部分失败**：
   - 若一条消息中先后执行多个写工具（例如先 `save_note` 成功，再 `make_card` 失败），已成功落库的写入保留在 `ChatMessage.studyResults` 中；失败的工具派发 `failed`，由模型在回复中明确告知未完成部分。
4. **纯文本与防注入保证**：
   - 所有 `StudyToolEvent.message`、`StudyResult.label` 均在核心层清洗并截断，保证为简短纯文本：不含 URL、HTML 标签、脚本/可执行代码、应用路由、原始堆栈、凭据或模型思维过程。

---

## 3. UI 点击结果卡时的真实记录解析（复用既有公共导出）

UI 仅把 `onToolEvent` 作为本轮临时执行反馈；完成后应读取持久化消息的 `studyResults`（与 `examSheetId` 按 `id` 去重），点击卡片时通过 `src/lib/index.ts` 的既有接口重新校验真实目标，已删除/不可读时明确提示失效，绝不按标题打开其他同名记录：

- `kind === 'note'`：`await getNote(result.id)`
  - 返回 `undefined` → 提示「该笔记已被删除或不可用」。
- `kind === 'card'`：`await getFlashcard(result.id)`
  - 返回 `undefined` → 提示「该复习闪卡已被删除或不可用」。
- `kind === 'outline'`：在当前考试中通过 `await listExamSheets(planId)` 核对是否存在 `sheet.id === result.id`（或搭配 `getExamOutlineMaterial(planId)`）
  - 仅在 `examPlanId` 匹配且版本仍存在时调用 `onOpenOutline(result.id)`；若已删除或跨考试则提示版本失效。
- `kind === 'practice'`：`const plan = await getExamPlan(result.planId)`；若存在，用 `await Promise.all(plan.spaceIds.map(id => listQuestions(id)))` 收集并按 `result.questionIds` 顺序过滤出有效题目；
  - 若有效题目为空 → 提示「对应练习题目已被删除或不可用」；
  - 若仅部分题目仍在 → 按实际可用题目逐题练习（作答调用 `submitQuestionAttempt(question.id, userAnswer)`，不自动交整套模考）。
- `citations` / `evidence`：沿用既有 `onOpenCitation(citation)`，按 `articleId`/`page`/`blockIndex`/`lessonId` 打开原出处。

---

## 4. 组件测试夹具样例（仅供界面组件测试，生产须接真实核心）

以下 3 组事件与消息夹具严格对齐 `CONTRACT.md`：

### 夹具 1：检索后保存笔记（`search running -> evidence done -> save_note running -> note done`）
```ts
const fixtureEvents1: StudyToolEvent[] = [
  { callId: 'call-1', tool: 'search', state: 'running' },
  { callId: 'call-1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 2, label: '查到 2 处相关资料' } },
  { callId: 'call-2', tool: 'save_note', state: 'running' },
  { callId: 'call-2', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '极限定义与推导' } }
];
```

### 夹具 2：定制出题失败（`questions running -> failed`）
```ts
const fixtureEvents2: StudyToolEvent[] = [
  { callId: 'call-3', tool: 'questions', state: 'running' },
  { callId: 'call-3', tool: 'questions', state: 'failed', message: '范围内的可用材料不足 300 字，未写入题库。' }
];
```

### 夹具 3：仅有 `examSheetId` 的历史旧消息（向后兼容且不得重复两张卡）
```ts
const legacyAssistantMessage: ChatMessage = {
  id: 'msg-legacy-outline',
  sessionId: 'session-1',
  role: 'assistant',
  content: '已按你的要求生成新版考点梳理，原版仍可查看。',
  examSheetId: 'sheet-legacy-1',
  sourceMode: 'chat',
  createdAt: 1734740000000
};
```

---

## 5. 返修兼容说明（多课程考点归属与宿主拦截语义）

1. **多课程考点默认仅留在本次备考（不写第一门课）**：
   - `GenerateExamSheetOptions` 新增可选字段 `targetSpaceId?: string`（已随 `src/lib/index.ts` 类型导出，无破坏性签名变更）。
   - 单课程考试（`plan.spaceIds.length === 1`）省略 `targetSpaceId` 时保持原有行为，自动同步到唯一课程资料。
   - 多课程考试（`plan.spaceIds.length > 1`）省略 `targetSpaceId` 时照常生成并保存本次备考的 `ExamSheet` 版本，**不会**自动写入 `plan.spaceIds[0]`；此前无同步时 `await getExamOutlineMaterial(plan.id)` 返回 `undefined`。
   - 仅当明确传入 `targetSpaceId`（且仍在当前 `plan.spaceIds` 内、课程未删除未归档）或在伴学对话中由学生明确指定同期课程名后，核心层才把本版考点同步为对应课程的资料文章。
   - 目标课程不在考试有效范围内或已失效时，`generateExamSheet` 直接拒绝并报错，绝不回落到第一门课；过往已映射至其他课程的原件或被用户手改的原件，永不被迁移或覆盖。
   - **UI 精确判定当前查看版本的实际保存位置**：调用 `const mat = await getExamOutlineMaterial(planId)` 后，仅当 `mat` 存在、`plan.spaceIds.includes(mat.spaceId ?? '')` 且 `mat.rawMarkdown === activeSheet.markdown` 时显示「已同步至课程资料 · <课程名>」；若 `mat` 为 `undefined` 或正在查看未同步的历史版本，明确展示「仅保存在本次备考」（并在存在其它已同步版本时区分说明，切勿误显示“已同步”）。
2. **宿主独立授权拒绝与单轮澄清状态**：
   - 当模型发出了超越用户授权（如禁止跨课检索外发，或用户仅讨论/翻译/引文/假设/背景陈述/临时口头出题/明确拒绝写入）的合法工具调用时，核心宿主会在执行前拦截，`onToolEvent` 依次发出 `running -> failed`（带纯文本安全拦截说明），**不会**写入本地数据，也**不会**将该动作放入 `ChatMessage.studyResults`。
   - 仅在真正指向学习行动但关键对象不明确时（如多课程写归属不明、未指明对照课程、泛指题目未明说是否入库），宿主发出 `failed` 后由模型在正常回复中向学生只澄清一次；用户正常请求保持直接流畅执行，绝不对正常操作弹强制确认；学生下一轮明确确认或指定课程即可继续完成。
   - 当学生在多课程考试中仅指定考点内容重点（例如「重点讲某门课里的某章」），未明确要求同步或写入该门课资料时，考点仍正常生成于本次备考中，`getExamOutlineMaterial(plan.id)` 保持不变，不误写入任何课程资料。
   - 所有失败/拦截后的重试保持幂等（涵盖首轮无上轮助手回复制卡、无显式底稿考点改稿、关闭重开与部分成功），仅当用户完成本轮后主动发出下一轮「再来一版」时才正常创建新版本。
3. **第三轮施事区分、跨课三要素绑定与澄清立即失效语义（公共接口与事件签名无变更）**：
   - **候选动作与执行授权分离**：老师/助教/同学布置的转述任务或学生个人自述（「我在找…」「我自己来做…」）只作答疑背景不触发持久化写入；只有用户在当前轮明确委托助手执行（直接委托或对单句前文候选的显式委托回指）才放行 `save_note`、`make_card`、`outline`、`questions`；
   - **跨课只读三要素绑定**：必须同时明确动作（检索/参考/对照/双元比较）、学习资料或知识来源、及有效目标课程；程度副词（「数学分析比较难」）和现实寻人寻物（「找数学分析老师办公室」）直接在当前上下文答疑，既不外发也不产生多余澄清；
   - **澄清严格绑定与即时失效**：宿主最多保存一条单槽位活跃澄清，续答绑定原工具动作、原课程范围及原目标；一旦用户取消当前回复（`AbortSignal`）、撤回消息（`withdrawChatMessage`）或新建/切换到其他会话发消息，挂起澄清立即作废。
4. **第四轮跨课单请求绑定与统一待澄清取消/换话题语义（公共接口与事件签名无变更）**：
   - **跨课同请求三要素绑定**：`hasCrossCourseReadAuthorization` 要求检索/对比动作、资料或知识对象、目标课程必须指向同一请求（同一实义子句内的句法绑定，或「纯未封闭资料话题 + 开放检索/对照动作」的相邻配对），禁止背景分句中出现的课程名与其他分句中的对比动作/资料词拼接授权；
   - **待澄清统一状态机（先判取消、再辨选择、换话题不借旧待办）**：`resolvePendingClarification` 与 `isCourseExplicitlyAuthorizedForWrite`、`authorizePersistentWrite`、`authorizeCrossCourseTransmission` 共享同一决定：
     - 用户表达文字取消（如「先取消」「取消」「算了」「不用了」「不存了」等，包括与后续背景陈述同轮发送如「先取消。数学分析明天考试。」）时，立即在入口消耗持久化待办、拦截同轮误发的原操作，且下一轮即使用户仅回复原课程名也不再恢复旧授权；
     - 在待澄清状态下出现与原待办无关的背景/换话题陈述（如「数学分析明天考试。」）时，不再视作选定目标课程，同时消耗旧待办并拦截写入；
     - 仅纯课程名选择（如「数学分析」「存到数学分析。」）或带新目标的独立完整委托才能继续执行；新增拦截文案（如 `已按你的要求取消待确认操作，宿主已拦截本次写入并保留原状。`、`已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。`、`当前提问已转向其他话题或未确认对照该课程，宿主已阻止跨课程外发。`）均已命中 `toolEvents.ts` 既有 `REJECTED_RE` 分类规则。
