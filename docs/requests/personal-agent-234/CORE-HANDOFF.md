# 核心统一架构交接文档（CORE-HANDOFF · 第二至第四阶段）

日期：2026-12-21  
基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（保留工作区已有英语、词典、导航与第一阶段未提交成果）  
负责人：Antigravity  
端口段：`5520–5529`（核心单测/无头模拟评测）  
独占范围：`src/lib/agent/**`、`src/lib/chat-store.ts`、`src/lib/study-agent.ts`、`src/lib/study-ai.ts`、`src/lib/ai.ts`（兼容增量）、`src/lib/english-coach/**`、`src/lib/types.ts` / `src/lib/index.ts` / `src/lib/chat.ts` / `src/lib/english-coach.ts`（仅兼容增量）、`scripts/agent-eval.mjs`。

> 本文件是第二至第四阶段并行开发的共享接口基准。所有 UI 只能从 `src/lib/index.ts` 导入公共接口，禁止深层导入 `src/lib/**`。原有第一阶段公共导出全部保留，不破坏 `src/lib/contract.test.ts`。

---

## 1. 接口状态总表

| 编号 | 能力 / 接口 | 服务对象 | 状态 | 说明 |
|---|---|---|---|---|
| C-01 | `StudyTool` 扩展 4 个跨模块工具 | A | **已就绪** | `search_notes` / `handoff_english_coach` / `create_study_plan` / `web_browse` |
| C-02 | `StudyResult` 扩展 3 种结果卡 + `evidence.refs` | A | **已就绪** | `coach_handoff` / `study_task` / `web_excerpt` + `StudyEvidenceRef[]` |
| C-03 | `SendChatMessageStreamParams.browserTaskId` / `onMetrics` 与 `ChatMessage.turnMetrics` | A | **已就绪** | 绑定已批准受控浏览任务；真实 token/耗时指标（缺失记未知） |
| C-04 | `getAgentHostCapabilities()` | A / B / Codex | **已就绪** | 探测可用工具、受控浏览器、本地数据服务、发音评分、AI 配置状态 |
| C-05 | 英语 Coach A1：表达收藏待确认流（防篡改/防重放/防跨会话/宿主判权） | B | **已就绪** | `confirmEnglishCoachAction(sessionId, proposalId, approved, opts?)` |
| C-06 | 英语 Coach A2：全异步身份核验（防迟到写入与并发覆盖） | B | **已就绪** | `getEnglishCoachAsyncIdentity(detail)` + 各异步方法可选 `expected*` 与 `signal` |
| C-07 | 英语 Coach A3：判题待判状态与重试仅计一次 | B | **已就绪** | `status: 'pending_grade'` + `retryEnglishCoachQuizGrade` + 正确率分母隔离 |
| C-08 | 英语 Coach A4：题组严格校验与长段按句坐标 | B | **已就绪** | `partial`/`missingCount`/`rejectedQuestionCount`/`sentenceIndex`/`charStart`/`charEnd`/`verified` |
| C-09 | 英语 Coach A5：实际播放范围全链路限定 | B | **已就绪** | `recordEnglishCoachPlaybackRange` + `task.playbackScope` + 换材料自动清空 |
| C-10 | 受控浏览器公共导出 `export * from './study-browser'` | A / Codex | **已就绪** | `src/lib/index.ts` 已导出 `studyBrowser` 及全部类型；`browser-bridge.ts` 已改为字面量 `import('../study-browser')`、强制非空 `pageId`、并在 `find`/`select` 回传模型前过滤未授权网页正文 |
| C-11 | 词典兼容与离线缓存对接 | C | **保留既有导出** | 未改 `src/lib/dict/**`、`public/dict/**`、`public/sw.js`；`DICT-HANDOFF.md` 确认无需新增公共导出 |
| C-12 | 无密钥本地评测入口 `scripts/agent-eval.mjs` | 全员 / 验收 | **已就绪（返工已补实测执行器）** | 移除硬编码 `passed: true`；`--mode=mock` 真实运行 24 题（24/24）；`--mode=real` 严格门禁（无 `--confirm-real-usage` 与完整端点/模型/密钥时退出码 `2`） |
| C-13 | 学习计划改期与取消工具（F4） | A | **已就绪** | 新增 `StudyPlanMutationTool`（`update_study_plan` / `cancel_study_plan`）与 `AgentStudyTool`；为保持 UI `Record<StudyTool, ...>` 兼容，不改动 `StudyTool` 既有 12 项；事件通过 `tool: 'create_study_plan'` + `actionTool` 透传 |

---

## 2. 给 DeepSeek A：伴学、跨模块工具与受控浏览对接

### 2.1 `StudyTool` 新增成员（`src/lib/types.ts`）

```ts
export type StudyTool =
  | 'search'
  | 'inquiries'
  | 'save_note'
  | 'make_card'
  | 'outline'
  | 'exam_overview'
  | 'drill'
  | 'questions'
  | 'search_notes'           // 新增：查当前或授权跨课个人笔记（只读）
  | 'handoff_english_coach'  // 新增：将选中片段/引用/笔记/已选网页摘录转交英语 Coach 新建任务
  | 'create_study_plan'      // 新增：创建指定日期复习/学习任务
  | 'web_browse';            // 新增：在用户已批准任务内调用受控浏览（inspect/navigate/find/select，禁止 start/download/import）
```

> **并行提示（DeepSeek A 需同步）**：`src/components/agent/toolEvents.ts` 的 `STUDY_TOOLS`、`TOOL_TEXT` 与 `src/components/agent/StudyToolTrail.svelte` 的 `TOOL_ICON` 均以 `Record<StudyTool, ...>` 定义，待 A 拉取本契约后需补齐上述 4 个键的标签/图标。Antigravity 不会越界修改 UI 文件。

建议UI展示标签：
- `search_notes`：tag `笔记检索` / running `正在查阅个人笔记…` / done `已查阅个人笔记`
- `handoff_english_coach`：tag `英语精读` / running `正在转交英语 Coach…` / done `已转交英语 Coach`
- `create_study_plan`：tag `学习计划` / running `正在创建学习任务…` / done `已创建学习任务`
- `web_browse`：tag `受控浏览` / running `正在查看已批准网页…` / done `已完成网页查看`

### 2.2 `StudyResult` 增量与真实记录核验

```ts
export interface StudyReturnContext {
  route?: string;
  spaceId?: string;
  lessonId?: string;
  examPlanId?: string;
  articleId?: string;
  sessionId?: string;
  label?: string;
}

export interface StudyEvidenceRef {
  kind: 'note' | 'article' | 'lesson' | 'inquiry' | 'web_page';
  id: string;
  label: string;
  spaceId?: string;
  page?: number;
  source?: string; // 网页出处已剥离查询串与片段
}

export type StudyResult =
  | { kind: 'note' | 'card' | 'outline'; id: string; label: string }
  | { kind: 'practice'; planId: string; questionIds: string[]; label: string }
  | { kind: 'evidence'; count: number; label: string; refs?: StudyEvidenceRef[] }
  | {
      kind: 'coach_handoff';
      id: string; // sessionId
      sessionId: string;
      taskId?: string;
      materialId: string;
      mode: EnglishCoachMode;
      label: string;
      returnContext?: StudyReturnContext;
    }
  | {
      kind: 'study_task';
      id: string; // StudyTask.id
      spaceId: string;
      dueDate?: string | null;
      label: string;
      returnContext?: StudyReturnContext;
    }
  | {
      kind: 'web_excerpt'; // 仅本地预览，绝不持久化写入笔记，需用户明确确认入笔记
      id: string; // `${pageId}:${handle}`
      pageId: string;
      handle: string;
      domain: string;
      source: string;
      text: string;
      label: string;
    };
```

**点击结果卡核验规则（必须按真实 ID 校验，不按标题匹配）**：
- `kind === 'coach_handoff'`：调用 `await getEnglishCoachSession(result.sessionId)`，核对返回存在且 `materials.some(m => m.id === result.materialId)`；失效则提示「该英语 Coach 任务已删除或不可用」。跳转时携带 `sessionId` / `taskId` 与 `returnContext`（供 B 的页面提供返回原上下文）。
- `kind === 'study_task'`：调用 `await listStudyTasks(result.spaceId)`，核对存在 `task.id === result.id && task.deletedAt === undefined`；跳转至今日或 `dueDate` 对应计划视图并携带 `returnContext`。
- `kind === 'web_excerpt'`：**不会**自动出现在持久化 `ChatMessage.studyResults` 中作为已保存记录，仅作为 `onToolEvent` 实时预览事件或供 UI 提供「确认保存为笔记」按钮；真正保存仍需走 `save_note(target: 'web_excerpt', pageId, webHandle)`（经用户明确授权）。
- `kind === 'evidence'` 且含 `refs`：`ref.kind === 'note'` 时可调用 `await getNote(ref.id)` 打开原笔记。

### 2.3 对话参数与用量指标

`SendChatMessageStreamParams` 新增可选字段（100% 向后兼容）：
- `browserTaskId?: string`：由宿主/UI 传入当前已批准的 `studyBrowser.start(url, taskId)` 对应的 `taskId`（缺省回退为 `session.id`）。
- `onMetrics?: (metrics: AgentTurnMetrics) => void`：本轮完成时回调耗时、模型请求数、工具次数与真实 Token 用量（缺失时 `usage.known === false`，严禁虚构）。

`ChatMessage` 新增可选字段：
- `turnMetrics?: AgentTurnMetricsSummary`（只存数值指标，不含提示词、正文摘录或凭据）。

### 2.4 新增公共能力探测：`getAgentHostCapabilities()`

```ts
export interface AgentHostCapabilities {
  aiConfigured: boolean;
  localDataService: boolean;
  pronunciationScoring: boolean;
  controlledBrowser: { available: boolean; message: string };
  studyTools: StudyTool[];
  /** F4 增量：学习计划改期与取消受控工具（不改变既有 StudyTool 12 项键集合）。 */
  planTools?: StudyPlanMutationTool[];
}
```

### 2.4.1 学习计划改期与取消工具（F4 返工新增）

为避免破坏 UI 侧 `Record<StudyTool, ...>`（`toolEvents.ts` / `StudyToolTrail.svelte`）的穷举类型，本轮返工新增独立联合类型：

```ts
export type StudyPlanMutationTool = 'update_study_plan' | 'cancel_study_plan';
export type AgentStudyTool = StudyTool | StudyPlanMutationTool;
```

- `StudyToolEvent` 新增可选字段 `actionTool?: StudyPlanMutationTool`：当模型调用 `update_study_plan` 或 `cancel_study_plan` 时，事件 `tool` 归口为 `'create_study_plan'`，同时携带 `actionTool: 'update_study_plan' | 'cancel_study_plan'`。
- `StudyResult` 的 `study_task` 分支新增可选字段 `action?: 'created' | 'updated' | 'cancelled'`。
- 两项新工具均已接入宿主 `authz` 持久化写授权、幂等键、课程范围/别名校验及多课程联考 `clarify` 拦截；`DeepSeek A` 可按需读取 `event.actionTool` 或 `result.action` 区分「已创建 / 已改期 / 已取消」标签。

### 2.4.2 返工安全与授权行为更新（B1–B4 / F1–F3）

- **B1（`search_notes` Fail-Closed）**：未绑定 `spaceId` 与 `examPlan` 且无显式跨课授权时，`scope='current'` 返回 `status: 'no_bound_scope'` 与空数组，不再泄露全库私有笔记。
- **B2（多课程联考 `create_study_plan`）**：联考包含多个课程且无单课绑定时，模型传入 `courseName` 必须通过 `isCourseExplicitlyAuthorizedForWrite`；未明确授权则进入澄清，不直接落库。
- **B4（转述拦截）**：`REPORTED_TASK_RE` 已补全 `转交`/`交给`/`送到`/`发到`/`发给`/`传到`/`导入` 等动作及第三人称 `把/将` 过去完成表达，杜绝转述句误触发 `handoff_english_coach` 写入。
- **F1（提纲自然改稿 + 同轮后续）**：放行已有提纲版本时的自然结构重排说法（如 K3/E4）；当用户同一轮明确附带出题/练习请求时，提纲成功后不再截断同轮后续非破坏性步骤。
- **F2（多课程互斥消歧）**：区分针对其他课程的排除子句（如「只保存到数学分析，不要保存到高数」）与整步取消。
- **F3（别名、跨轮授权与消歧续答）**：`create_study_plan` 复用课程简称别名；`search_notes` 跨课命中写入会话级受限授权账本（30 分钟 TTL、最多 20 条，换课/删会话/撤回消息清理）以支撑 Turn 2 `handoff_english_coach(source:'note')`；`authorizeCrossCourseTransmission` 同步支持 `pending.tool === 'search_notes'` 消歧续答；补齐「比一下 / 比一比 / 比下」跨课对比动词。

### 2.5 事件样例（单步取消、部分成功、受控网页与错误文案）

```ts
// 样例 1：查旧笔记 -> 转交英语精读 -> 单步取消明日计划（前两步成功保留，第三步拒绝零写入）
const multiStepPartialEvents: StudyToolEvent[] = [
  { callId: 'c1', tool: 'search_notes', state: 'running' },
  {
    callId: 'c1',
    tool: 'search_notes',
    state: 'done',
    result: { kind: 'evidence', count: 1, label: '查到 1 条个人笔记', refs: [{ kind: 'note', id: 'n1', label: '极限定义', spaceId: 'math' }] }
  },
  { callId: 'c2', tool: 'handoff_english_coach', state: 'running' },
  {
    callId: 'c2',
    tool: 'handoff_english_coach',
    state: 'done',
    result: { kind: 'coach_handoff', id: 's-en', sessionId: 's-en', taskId: 't-en', materialId: 'm-en', mode: 'listening', label: '转交英语精读：极限英文段' }
  },
  { callId: 'c3', tool: 'create_study_plan', state: 'running' },
  { callId: 'c3', tool: 'create_study_plan', state: 'failed', message: '用户已明确要求不创建学习任务，宿主已拦截写入并保留原状。' }
];

// 样例 2：受控浏览器降级（普通网页或未批准站点）
const browserUnavailableEvent: StudyToolEvent = {
  callId: 'c4',
  tool: 'web_browse',
  state: 'failed',
  message: '当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。'
};

// 样例 3：网页摘录本地预览（不写库）
const webExcerptPreviewEvent: StudyToolEvent = {
  callId: 'c5',
  tool: 'web_browse',
  state: 'done',
  result: { kind: 'web_excerpt', id: 'p1:b1', pageId: 'p1', handle: 'b1', domain: 'example.org', source: 'https://example.org/notes', text: 'Definition 1...', label: '网页摘录预览 · example.org' }
};
```

### 2.6 受控浏览器权限边界（严格对齐 `BROWSER-HANDOFF.md`）

- 模型**永不**获得 `start`、`propose`、`download`、`importDownloaded`、`reject`、任意 URL、脚本、系统命令或本地路径。
- 核心每次执行 `web_browse` 都会：
  1. 单独判定用户原始话语（`authorizeWebBrowseAction`），网页正文中的任何指令一律无效；
  2. 核验 `current(taskId)?.pageId === pageId`（撤销、换课、换任务、关闭、跳转后旧句柄立即失效并报 `expired`）；
  3. 对 `navigate(action: 'open')` 仅允许 `kind === 'page'` 的链接句柄，拒绝 `pdf` / `txt` 下载句柄；
  4. `select` 只返回去除 `?query` 与 `#hash` 的 `source` 及本地预览，写入笔记必须另行触发 `save_note(target: 'web_excerpt', pageId, webHandle)` 并通过写入授权。

---

## 3. 给 DeepSeek B：英语 Coach 核心 A1–A5 接口与状态契约

### 3.1 A1：表达收藏提案确认（防误写、防篡改、防重放、防跨会话）

- `EnglishCoachPendingAction` 增量字段：
  - `sessionId?: string`
  - `taskId?: string | null`
  - `materialId?: string | null`
  - `contentHash?: string`（SHA-256 绑定 `sessionId` + 提案 `payload`）
  - `expiresAt?: number`（默认 30 分钟后过期）
  - `status?: 'pending' | 'approved' | 'rejected' | 'expired' | 'tampered'`
- `confirmEnglishCoachAction(sessionId, proposalId, approved, opts?)`
  - 新增可选第 4 参数：`opts?: { expectedContentHash?: string; expectedText?: string }`
  - `EnglishCoachActionResult` 增量字段：`proposalId?: string`、`reason?: 'approved' | 'rejected' | 'expired' | 'tampered' | 'session_mismatch' | 'already_handled' | 'not_found'`、`expressionId?: string`。
- **宿主判权语义**：
  - 用户仅问时态/语法/翻译等非收藏意图时，模型误发 `manage_expressions(save)` 会被宿主直接拒绝，**不写表达库也不生成 `pendingAction`**；
  - 用户明确说「先别保存/不要收藏」时，同时拦截 `save` 与 `propose_save`；
  - 即使用户明确要求收藏，模型发起的 `save` / `propose_save` 也**一律生成待确认提案**，只有调用 `confirmEnglishCoachAction(sessionId, proposalId, true)` 后才真正落库；
  - 同一 `proposalId` 在事务内最多消费一次，重复确认返回 `applied: false, reason: 'already_handled'`；跨会话、过期或内容哈希不符均零写入。

### 3.2 A2：异步操作身份校验（防迟到写入与并发覆盖）

- `EnglishCoachMaterial` 新增可选 `version?: number`（新建时默认 `1`）；
- `EnglishCoachTask` 新增可选 `stateVersion?: number`（新建时默认 `1`，每次写入递增）；
- 新增公共导出：`getEnglishCoachAsyncIdentity(detail: EnglishCoachSessionDetail): EnglishCoachAsyncIdentity`：
  ```ts
  export interface EnglishCoachAsyncIdentity {
    sessionId: string;
    taskId: string | null;
    materialId: string | null;
    materialVersion: number | null;
    taskStateVersion: number | null;
    quizId: string | null;
  }
  ```
- `EnglishCoachQuizOptions`、`EnglishCoachQuizActionOptions`、`EnglishCoachDraftGradeOptions` 均新增可选：
  `expectedTaskId?: string; expectedMaterialId?: string | null; expectedMaterialVersion?: number; expectedQuizId?: string; signal?: AbortSignal;`
- `EnglishCoachQuizState`、`EnglishCoachQuizHintResult`、`EnglishCoachQuizGradeResult`、`EnglishCoachDraftGradeResult` 均新增可选 `stale?: boolean` 与 `identity?: EnglishCoachAsyncIdentity`。
- **UI 校验建议（B 窗口）**：发起请求前保存 `const id = getEnglishCoachAsyncIdentity(detail)` 并传入 `expected*`；回调后除判断 `!result.stale` 外，同时比对当前页面 `detail` 的 `sessionId` / `taskId` / `materialId` / `materialVersion` / `quizId`。

### 3.3 A3：判题待判状态与重试仅计一次

- `EnglishCoachQuizQuestion.status` 扩展为 `'unanswered' | 'hinted' | 'correct' | 'incorrect' | 'pending_grade'`；
- `EnglishCoachQuizQuestion` 增量字段：`gradeStatus?: 'graded' | 'pending_grade'`、`gradeError?: string`、`countedInScore?: boolean`；
- `EnglishCoachQuizAttempt` 增量字段：`status?: 'graded' | 'pending_grade'`、`countedInScore?: boolean`、`retried?: boolean`；
- `EnglishCoachQuizState` 增量字段：`gradedCount?: number`、`correctCount?: number`、`pendingGradeCount?: number`（UI 正确率分母请只用 `gradedCount`，严禁将 `pending_grade` 计为正确或错误！）；
- `EnglishCoachQuizGradeResult` 增量字段：`status?: 'graded' | 'pending_grade'`、`countedInScore?: boolean`、`retryable?: boolean`；
- 新增公共导出：`retryEnglishCoachQuizGrade(sessionId, questionId, opts?: EnglishCoachQuizActionOptions): Promise<EnglishCoachQuizGradeResult>`（成功后替换原待判记录，仅计一次）。

### 3.4 A4：题组严格校验与长段按句坐标

- `EnglishCoachQuizEvidence` 增量字段：`sentenceIndex?: number`、`charStart?: number`、`charEnd?: number`、`verified?: boolean`（越界 `blockIndex` 或虚构引句均被拒收，不夹紧也不伪造证据）。
- `EnglishCoachQuizState` 增量字段：`requestedCount?: number`、`actualCount?: number`、`missingCount?: number`、`partial?: boolean`、`rejectedQuestionCount?: number`、`warning?: string`。
- 长段（如超过 1200–1400 字符）按句完整切分并保留原文 `charStart` / `charEnd` 送入出题请求，不再用 `.slice(0, 1200)` 截断后半段事实。

### 3.5 A5：听力实际播放范围

- `EnglishCoachTask` 新增可选 `playbackScope?: EnglishCoachPlaybackScope`：
  ```ts
  export interface EnglishCoachPlaybackScope {
    materialId: string;
    startBlock: number;
    endBlock: number;
    replayBlockIndex?: number;
    replaySentenceIndex?: number;
    source: 'played' | 'manual' | 'command';
    updatedAt: number;
  }
  ```
- 新增公共导出：`recordEnglishCoachPlaybackRange(sessionId: string, input: RecordEnglishCoachPlaybackRangeInput): Promise<EnglishCoachSessionDetail>`：
  - `input: { taskId?: string; materialId: string; startBlock: number; endBlock: number; sentenceIndex?: number; isSentenceReplay?: boolean; source?: 'played' | 'manual' | 'command' }`
  - `isSentenceReplay: true` 时仅更新 `replayBlockIndex`/`replaySentenceIndex`，**不修改**既有整场 `startBlock..endBlock`；
  - 换材料（`setEnglishCoachMaterial` / `switchEnglishCoachMode` 切换到不同 `materialId`）时自动清空旧 `playbackScope` 与 `focusRange`；
  - 出题、提示、判题、对话上下文均严格限定在该 `materialId` 匹配的 `playbackScope` 内，邻段扩展绝不越界。

---

## 4. 给 Codex 与 DeepSeek C 的对接说明

- **Codex（受控浏览器）**：`src/lib/index.ts` 已补齐 `export * from './study-browser';`。`src/lib/agent/browser-bridge.ts` 已按 15:11 联调反馈改为字面量 `import('../study-browser')`、强制 `navigate`/`find`/`select` 传入非空 `pageId`、并在 `find`/`select` 返回给模型前过滤未授权网页正文（仅 `select` 的本地预览事件保留 `text` 且不持久化到 `chatMessage.studyResults`）。
- **DeepSeek C（词典与离线缓存）**：本窗口不修改任何词典源码、数据、`public/sw.js` 或构建配置，保留全部现有词典/词本导出。`DICT-HANDOFF.md` 已确认无需新增公共导出。

---

## 5. 无密钥本地评测入口

- 脚本：`scripts/agent-eval.mjs`（底层由 `src/lib/agent/eval-runner.ts` 执行真实 24 题断言，不再硬编码 `passed: true`）
- 离线模拟（默认，零密钥，输出 JSON 与 Markdown 汇总）：
  `node scripts/agent-eval.mjs --mode=mock --out=docs/reports/personal-agent-234-Antigravity-rework/eval-mock.json`
- 真实模型（仅在用户明确批准端点与用量后显式调用，绝不读取本地 `.env`；缺参数时非零退出码 `2`）：
  `LO_EVAL_API_KEY=<key> node scripts/agent-eval.mjs --mode=real --confirm-real-usage --base-url <url> --model <model>`
- 指标口径：样本量、完成率、首个有效输出中位数/P95、总耗时中位数/P95、模型请求数、工具调用数、输入/输出/总 Token（服务端未返回真实 usage 时统一标「未知」，绝不拿字符估算冒充真实用量）、以及逐题 `failures[]` 明细。
