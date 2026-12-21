# Personal Agent 核心返修报告（Antigravity）

本报告依据 [验收报告](personal-agent-acceptance-Codex.md)、[返修单](../requests/personal-agent/REWORK.md) 与 [独立断言](personal-agent-Codex/probes.test.ts) 编写，逐项记录 P0-1、P0-2、P1-1、P1-2 四项阻断问题的修复前后事实、文件清单、测试验证结果及尚存边界风险。

> **协作与边界说明**：本次返修严格保留原有文件归属与工作区成果，未修改 [probes.test.ts](personal-agent-Codex/probes.test.ts)、`docs/reports/personal-agent-Codex/**`、UI 视图/组件、`src/lib/contract.test.ts`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/db.ts`、`src/lib/ai.ts`、`src/lib/backup.ts`、`package.json`、`server/**`、`src-tauri/**`，也未运行任何改变 Git 状态的命令。

---

## 一、逐项修复前后证据对照

### 1. P0-1：跨课程检索与数据外发宿主授权边界

- **返修前问题（证据）**：
  - `src/lib/agent/tools.ts` 中 `execSearch` 对 `scope === 'course'` 的调用直接采信模型参数 `args.courseName`，调用 `findCrossCourseTargets` 后立即 `openCourseEvidence(resolution.match.id)` 并将命中片段注入 `modelSummary` 回传模型上下文。
  - 在 `probes.test.ts`（A10）中，当用户明确声明「只解释这一讲的导数，不要查其他课程，也不要向模型发送其他课程的内容」时，模型输出合法 `search` 工具块后，宿主仍执行跨课读取并将外课合成标记 `PRIVATE_SYNTHETIC_4732` 发送至下一次模型请求（独立断言 3/10 失败项之一）。
- **返修后机制**：
  - 在新建模块 [src/lib/agent/authz.ts](../../src/lib/agent/authz.ts) 与 [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts) 中建立**来源分离（Source Separation）+ 默认拒绝（Default-Deny）**的双阶段宿主门禁（仅读取用户本轮纯文本 `ctx.rawUserContent` 及宿主上一轮紧邻生成的单轮挂起澄清单 `HostPendingClarification`，绝不信任引用块 `quote.text`、资料正文、历史助手消息或模型工具参数）：
    1. **阶段 1（前置范围门禁 `checkCrossCourseLookupPolicy`）**：先于任何跨课查询执行；只要用户本轮存在禁止跨课/外发表述或收紧至“本讲/本课/当前范围”的限制，立即抛出 `AgentAuthorizationError`，**零读取、零外发**。
    2. **阶段 2（外发前授权校验 `authorizeCrossCourseTransmission`）**：在调用 `openCourseEvidence(resolution.match.id)` **之前**核验：命中外部课程必须在用户当前原话中存在正向课程提及（且无针对该课程的显式拒绝），或承接上一轮宿主发起的 `cross_course_target` 单轮明确确认；若仅泛泛提及“对比其他课”则拦截并只澄清一次，未请求跨课时直接拒绝。
    3. 保留明确指定外课对照（如 A02「用数学分析课的极限定义对照一下」「对比一下高等代数里的矩阵写法」）完整可用。
- **返修后验证**：
  - `probes.test.ts` 中 `A10`（拒绝越权外发）与 `A02`（正向跨课对照）均通过；
  - 新增 `src/lib/agent/agent.test.ts` 中 `A15` 实测通过：明确禁查、无否定词的纯本讲提问、引用块内含跨课注入指令三种情况均**零外发 `TAG-MA-ONLY`**；泛泛对比先澄清一次、确认后正常检索。

---

### 2. P0-2：持久化写入前宿主独立授权门禁（覆盖笔记、闪卡、考点、题库）

- **返修前问题（证据）**：
  - `src/lib/agent/policy.ts` 仅验证参数结构与类型，`execSaveNote`、`execMakeCard`、`execOutline`、`execQuestions` 未在写入前核对用户本轮真实授权意图；且 `src/lib/agent/runner.ts` 对 `tool === 'outline'` 捕获的所有错误一律 `throw`，若模型在纯讨论轮次误发 `outline` 工具会直接写库或异常中断。
  - 在 `probes.test.ts` 中：`A04`（明确拒绝制卡但新增 1 张卡）、`A07`（明确拒绝入库但新增 1 题）、`A09`（只讨论考点结构却生成 1 版考点）三项均失败。
- **返修后机制**：
  - 在 [src/lib/agent/authz.ts](../../src/lib/agent/authz.ts) 实现统一的 `authorizePersistentWrite(tool, ctx, requestedCourseName)`，并在 [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts) 中于 `execSaveNote`、`execMakeCard`、`execOutline`、`execQuestions` **任意持久化操作之前**强制调用：
    1. **按子句拆分与保护性约束剥离**：把「别覆盖原来的」「结构保留」「不要换结构」等防覆盖/保结构要求剥离后再做极性判断，避免误杀合法新建或局部改稿。
    2. **显式拒绝最高优先（Refusal Wins）**：同时支持正序否定（「不要做卡片」「千万别加进题库」「先别动」）与中文宾语前置否定（「卡片别做了」「笔记别存了」「题库先别加」「考点别改了」「改动就算了」），命中即零写入阻断，绝不记录澄清单。
    3. **四类写工具正向依据校验（Default-Deny）**：分别校验 `save_note`、`make_card`、`outline`（过滤名词「考点梳理」及纯讨论/提问句如「只聊聊考点梳理怎么安排更合理」）、`questions`（区分“明确要求入库/逐题题库练”与“仅口头出题/考考我”）。
    4. **多课程写入目标溯源**：新增 `isCourseExplicitlyAuthorizedForWrite` 与 `resolveTargetSpaceForWrite` 校验，在多课程考试下模型即使篡改或错传未获用户授权的 `courseName`（如用户说“放进数学分析”而模型传“高等数学”），宿主也会拦截写入并发起/等待课程澄清。
    5. **宿主拦截平滑闭环**：在 [src/lib/agent/runner.ts](../../src/lib/agent/runner.ts) 区分 `AgentAuthorizationError`/`AgentPolicyError` 与系统/AI 错误，被授权门禁拦截的 `outline` 与其他工具一样发出 `running -> failed` 终态，不抛错崩溃、不入 `studyResults`，并提示模型遵守用户意愿完成自然语言回答或单轮澄清。
- **返修后验证**：
  - `probes.test.ts` 中 `A04`（拒绝制卡 0 张）、`A07`（拒入库 0 题 vs 明确入库 1 题）、`A09`（纯讨论 0 版且对话正常完成）全部通过；
  - 新增 `src/lib/agent/agent.test.ts` 中 `A16` 与 `A18` 防篡改用例全部通过，同时原有 `A03`、`A05`、`A07`、`A09`（包括「别改高数里的笔记，把数学分析这段放进数学分析」「别换结构，只补导数定义」「整理考点」）全部保持通过。

---

### 3. P1-1：稳定请求身份与动作去重键，解决重试重复写入

- **返修前问题（证据）**：
  - `execMakeCard` 在无历史助手消息（首轮制卡）时使用每次请求都会 `crypto.randomUUID()` 的 `ctx.userMessageId` 参与 `actionKey` 计算，导致消息保存失败后原话重试命中不到去重账本，1 张卡变 2 张（`probes.test.ts` A12 首轮制卡失败）。
  - `execOutline` 将运行时读取的 `base?.id` 编入 `actionKey`，首次生成 `sheet-1`（`baseId = ''`）且后续助手消息持久化失败后，第二次重跑读取到 `versions[0] = sheet-1` 使 `baseId` 变为 `sheet-1.id`，`actionKey` 漂移失效并产生第 2 版考点（`probes.test.ts` A12 考点失败）。
  - `sendChatMessageStream` 会话并发锁在 `await import('./agent/idempotency')` 之后获取，存在同 tick 并发双击穿透窗口。
- **返修后机制**：
  - [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts)：
    - `execMakeCard` 移除 `ctx.userMessageId`，改用稳定锚点 `sourceMsg?.id ?? 'turn-root'`；
    - `execOutline` 移除运行时漂移的 `base?.id`，改为绑定调用侧稳定标识 `requestedBaseKey = ctx.outlineId ?? 'latest'`、`examScope`、`planUpdatedAt` 与 `targetSpaceId`，并先查 `findReusableCommit` 再按需生成；同时核对 `!ctx.outlineId` 情形下若失败后外部已新建更新版本（`versions[0].id !== reusedSheetId`），判定为**底稿已变更**，不再复用旧版而基于新底稿重整。
  - [src/lib/agent/idempotency.ts](../../src/lib/agent/idempotency.ts)：增加 `slotKey`（按稳定目标 + 序位区分同轮多动作且容忍失败重试时模型生成标题/正文的轻微波动，严格限定只匹配 `!entry.completed` 的未完结轮次），并新增 `recordPendingCommitInTx` 供 `generateExamSheet` 与 `db.examSheets.add(sheet)` 在**同一 Dexie 事务内原子写入**。
  - [src/lib/chat-store.ts](../../src/lib/chat-store.ts)：在首个 `await` 之前通过同步 `activeChatTurns` 集合获取会话并发锁；助手消息提交成功时在同事务调用 `markTurnCompletedInTx` 并刷新/清理 `HostPendingClarification`。
- **返修后验证**：
  - `probes.test.ts` 两项 `A12`（首轮无上轮回复制卡、无显式底稿考点改稿）均通过；
  - 新增 `src/lib/agent/agent.test.ts` 中 `A17` 与 `A19` 全覆盖通过：笔记 / 卡片 / 考点 / 题组 4 类失败重试去重、多步部分成功（笔记成功制卡失败后补齐且不重记笔记）、隐式底稿变更不误复用、同 tick 并发双击拦截、`vi.resetModules()` 模拟关闭重开持久恢复、以及完成轮次后主动「再来一版」正常新建。

---

### 4. P1-2：多课程考试考点默认仅保存在本次备考，禁止默写第一门课

- **返修前问题（证据）**：
  - `src/lib/exam-plans-store.ts` 的 `syncOutlineMaterial` 直接取 `plan.spaceIds[0]`，导致多课程考试（如 `['高数', '数学分析']`）未指定归属课程时自动把考点同步写进第一门课的课程资料（`probes.test.ts` A05 失败）。
- **返修后机制**：
  - [src/lib/exam-plans.ts](../../src/lib/exam-plans.ts) 在 `GenerateExamSheetOptions` 增加可选 `targetSpaceId?: string`（随现有公共类型导出，兼容所有既有调用方）。
  - [src/lib/exam-plans-store.ts](../../src/lib/exam-plans-store.ts) 新增 `resolveOutlineSyncSpace(plan, requestedTargetSpaceId)`（同时在模型调用前预检与落库事务内二次核验）：
    - 未指定 `targetSpaceId` 时：**仅单课程（`plan.spaceIds.length === 1`）自动同步**；多课程（`plan.spaceIds.length > 1`）返回 `undefined`，照常保存本次备考 `ExamSheet` 版本，**不向任何课程资料写入**，且保留过往已存在的旧映射与原件不动；
    - 显式指定 `targetSpaceId` 时：必须属于 `plan.spaceIds` 且对应课程未删除、未归档，否则抛出错误并拒绝写库（绝不回退 `plan.spaceIds[0]`）；若旧映射指向其他课程或已被用户手改，在目标课程新建资料，绝不迁移或覆盖原件。
    - `getExamOutlineMaterial(planId)` 同步校验目标课程仍在当前有效 `plan.spaceIds` 中且活跃未归档（失效时不删原件但返回 `undefined`）。
  - [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts)、[src/lib/agent/policy.ts](../../src/lib/agent/policy.ts)、[src/lib/agent/registry.ts](../../src/lib/agent/registry.ts) 支持多课程下可选 `outline.args.courseName`，且 `resolveOutlineTargetCourse` 通过 `isCourseExplicitlyAuthorizedForOutlineSync` 强制核对用户本轮原话确实正向授权写入该课程；否则保持仅本次备考，并在 `StudyResult.label`（「考点梳理（仅本次备考）」）与回复中如实告知。
- **返修后验证**：
  - `probes.test.ts` 中 `A05` 通过（`getExamOutlineMaterial(plan.id)` 为 `undefined`）；
  - 新增 `src/lib/exam-outline.test.ts` 多课程同步/无效目标拒绝/旧映射与手改保护/移除课程失效用例，以及 `agent.test.ts` 中 `A18`（模型自作主张传第一门课名或用户明确拒绝写某门课时仍保持仅备考，明确指定同步课程时精确写入目标课程），全部通过。

---

## 二、修改与新增文件清单

| 文件 | 变更类型 | 说明 |
|---|---|---|
| [src/lib/agent/authz.ts](../../src/lib/agent/authz.ts) | 新增 | 宿主独立授权门禁：来源分离、单轮挂起澄清单、中文子句极性与宾语前置解析、跨课双阶段外发门禁、四类写工具授权及多课写入/同步目标课程核验 |
| [src/lib/agent/policy.ts](../../src/lib/agent/policy.ts) | 修改 | 新增 `AgentAuthorizationError`、`HostClarificationKind`、`PendingClarificationDraft`；`outline` 增加可选 `courseName` 校验与安全错误前缀 |
| [src/lib/agent/idempotency.ts](../../src/lib/agent/idempotency.ts) | 修改 | 支持未完结轮次 `slotKey` 匹配；新增同事务写入接口 `recordPendingCommitInTx` |
| [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts) | 修改 | 接入 `execSearch` 双阶段授权与 `execSaveNote`/`execMakeCard`/`execOutline`/`execQuestions` 写前授权；修复 `make_card` 与 `outline` 稳定幂等键及隐式底稿变更校验；多课程考点同步授权解析 |
| [src/lib/agent/registry.ts](../../src/lib/agent/registry.ts) | 修改 | 更新 `outline` schema（新增可选 `courseName`）与多课程提示说明 |
| [src/lib/agent/runner.ts](../../src/lib/agent/runner.ts) | 修改 | 透传 `toolCallOrdinal`、收集并持久化单轮澄清单、对授权/策略拦截返回受控模型引导而不崩溃 |
| [src/lib/chat-store.ts](../../src/lib/chat-store.ts) | 修改 | 将会话并发锁提前至首个 `await` 之前；传递 `rawUserContent`/`prevAssistantId`/`hasExistingOutline`/`activeClarification`；在助手落库与删除会话事务中管理单轮澄清单 |
| [src/lib/exam-plans.ts](../../src/lib/exam-plans.ts) | 修改 | `GenerateExamSheetOptions` 增加可选 `targetSpaceId?: string` |
| [src/lib/exam-plans-store.ts](../../src/lib/exam-plans-store.ts) | 修改 | 新增 `resolveOutlineSyncSpace`；多课程默认不同步课程资料；明确有效目标才同步且保护旧映射与手改；同事务写入考点幂等账本；校验 `getExamOutlineMaterial` 课程有效性 |
| [docs/requests/personal-agent/CORE-HANDOFF.md](../requests/personal-agent/CORE-HANDOFF.md) | 修改 | 新增第 5 节说明多课程考点实际位置兼容方案（`targetSpaceId?`、`label` 语义与对照判断）及宿主拒绝/澄清语义 |
| [src/lib/agent/agent.test.ts](../../src/lib/agent/agent.test.ts) | 修改 | 新增 `A15`–`A19` 全面回归测试（全文件共 18 个用例全过） |
| [src/lib/exam-outline.test.ts](../../src/lib/exam-outline.test.ts) | 修改 | 新增多课程考点默认仅备考、显式同步、无效/归档目标拒绝、旧映射与手改保护回归（10 个用例全过） |

---

## 三、全量验证结果（均在最后一次代码修改后执行）

| 命令 | 退出码 | 精确结果 |
|---|---|---|
| `pwsh -NoProfile -Command 'npm run check'` | `0` | `svelte-check found 0 errors and 0 warnings` |
| `pwsh -NoProfile -Command 'npm test'` | `0` | `Test Files 169 passed (169)`，`Tests 1299 passed (1299)`，耗时 `37.05s` |
| `pwsh -NoProfile -Command 'npm run build'` | `0` | Vite 生产构建成功（`616 modules transformed`，`dist/assets/study-agent-CM--IV4I.js 45.82 kB \| gzip: 16.54 kB` 保持独立懒加载分块） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose'` | `0` | `Test Files 1 passed (1)`，`Tests 10 passed (10)`（Codex 10 项独立探针全部通过） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs'` | `0` | `Test Files 1 passed (1)`，`Tests 1 passed (1)` |
| `pwsh -NoProfile -Command 'git diff --name-only docs/reports/personal-agent-Codex'` | `0` | 无输出（Codex 独立测试与配置文件保持原样只读、一字节未改） |

---

## 四、尚未覆盖的边界与风险说明

1. **真实大模型开放语境泛化尚未实机压测**：当前探针与回归测试均基于离线 `fake-indexeddb` + 模拟 `fetch`（固定控制块输出）运行；对于真实模型在超长隐喻、多轮极简指代（如未先澄清时单字「做吧」「改吧」）下的拒绝/误触发分布，仍需后续配合真实 API 或人工实测进一步观察调优。
2. **语义规则门禁的表达边界**：为遵守不每轮增加额外分类模型调用的成本/延迟红线，宿主门禁基于来源分离与中文子句结构规则实现。极端罕见或双关修辞句式可能触发“宁可澄清一次（clarify）或拒绝（denied）”的保守保护，不会产生越权写入副作用，但极少数新颖缩写可能需一次确认。
3. **跨端联调与打包环境未在本轮重跑**：本轮返修未重新执行桌面安装包（NSIS/Tauri）端到端构建及浏览器 UI 走查脚本（W1–W4 浏览器复测与界面归属展示由 DeepSeek 各自提交报告并由 Codex 最终联合复验）。
