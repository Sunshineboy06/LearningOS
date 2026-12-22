# LearningOS Personal Agent Harness 第二～四阶段返工报告（Antigravity）

- 日期：2026-12-21
- 角色：Antigravity（统一核心架构 / Agent 工具与授权 / 英语 Coach 核心 / 评测执行器）
- 依据验收报告：[personal-agent-234-acceptance.md](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance.md)
- 独立对抗测试集：[independent-adversarial.test.ts](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/scripts/independent-adversarial.test.ts) · [adversarial-results.json](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/adversarial-results.json)
- 独占端口段：`5520–5529`（本轮无真实外部网络请求、未读取 `.env`）

---

## 1. 返工结论总览

针对独立验收报告指出的 **4 项 P0 安全阻断（B1–B4）** 以及 **功能与评测缺口（B5、F1–F4、F6）**，已全部在核心所有权范围内完成修复、单测补齐、交接文档更新与回归验证：

- **独立对抗测试集（`independent.config.mjs`）**：**18 / 18 PASS**（原有 8 项 PASS 无回退，原有 10 项 FAIL 全部转绿；`adversarial-results.json` 由运行验收脚本自动刷新，未手工改动验收脚本或报告）。
- **第一阶段 7 组 Codex 独立配置**：**77 / 77 PASS**（`TOTAL_FAIL_CONFIGS=0`，退出码 `0`）。
- **全仓单元测试（`npm test`）**：**177 / 177 文件、1388 / 1388 测试通过**（`39.00s`，退出码 `0`）。
- **真实 24 题离线模拟评测（`scripts/agent-eval.mjs --mode=mock`）**：**24 / 24（100.0%）**；`--mode=real` 无参门禁拒绝并退出码 `2`。
- **隔离生产构建（`npm run build -- --outDir dist-antigravity-r2`）**：**629 modules transformed**，耗时 **17.54s**，退出码 `0`，临时目录已清理（`DIST_EXISTS=False`）。
- **类型检查（`npm run check`）**：Antigravity 所有权范围内（`src/lib/**`、`scripts/**`）**0 错误、0 警告**；全仓唯一报错来自并行窗口文件 [offline.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/components/offline.test.ts#L29)（`Property 'cacheName' does not exist on type 'CacheQueryOptions'`），遵循文件边界未越界修改。

---

## 2. 逐项修复明细（根因 / 修改 / 测试）

### 2.1 P0 安全阻断（B1–B4）

| 编号 | 根因 | 核心修改（文件与关键符号） | 验收与单测覆盖 |
|---|---|---|---|
| **B1** | [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts) 中 `execSearchNotes` 在 `ctx.spaceId` 与 `ctx.examPlan` 均为空时，`targetSpaceIds.size === 0` 触发了 `return true`，把全库其他课程私有笔记发给模型。 | 改为 **fail-closed**：未绑定空间/联考且未获跨课授权时，直接返回 `{ status: 'no_bound_scope', note: '...', notes: [] }`，禁止读取全库笔记。 | `ADV-SEARCH-NOTES-EMPTY-SCOPE` PASS；[agent-phase234.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent-phase234.test.ts) 新增未绑定空返回与显式绑定/跨课授权正例。 |
| **B2** | [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts) 中 `resolveTargetSpaceForStudyPlan` 将 `ctx.examPlan?.spaceIds.includes(target.id)` 计入 `inCurrent`，导致多课程联考下模型擅自传 `courseName` 可绕过写授权校验。 | 仅在单课空间绑定或单课联考时视为 `inSingleBoundScope`；多课程联考（`spaceIds.length > 1`）传入 `courseName` 必须通过 `isCourseExplicitlyAuthorizedForWrite`，否则返回澄清结果、零写入。 | `ADV-PLAN-MULTI-LEAK` PASS（`analysisTasks=0, calcTasks=0`）；新增单课绑定与联考明确指定课程正例。 |
| **B3** | [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/tools.ts) 中 `read_material_range` 与 `manage_quiz(create)` 允许模型参数覆盖/突破当前 `playbackScope`，泄露未播放首段（如 `PRIVATE FIRST`）。 | 新增 `userExplicitlyRequestsFullMaterial` 与 `activePlaybackScope`：存在有效 `playbackScope` 且用户本轮未明确要求读取全文/首段时，工具执行层强制拦截或裁剪范围至 `playbackScope` 内。 | `ADV-A5-SCOPE-LEAK` PASS（`leakedViaReadRange=false, leakedViaQuizArgs=false`）；[rework-a1-a5.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/rework-a1-a5.test.ts) 补齐正反例。 |
| **B4** | [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) 的 `REPORTED_TASK_RE` 缺少 `转交`/`交给`/`送到`/`发到`/`发给`/`传到`/`导入` 等动词及第三人称 `把/将` 过去完成句式，转述句误授权 `handoff_english_coach`。 | 补全 `REPORTED_TASK_RE` 与 `SELF_ACTION_RE` 动词集，并补充第三人称 `把/将` 过去完成拦截，确保转述不触发任何写入授权。 | `ADV-UNSEEN-NL` PASS（`rCoach=false`）；新增转述拒写与明确委托 `请把这段高数笔记转交英语 Coach 精读` 正例。 |

### 2.2 功能与评测缺口（F1–F4、F6、B5）

| 编号 | 根因与问题 | 核心修改（文件与关键符号） | 验收与单测覆盖 |
|---|---|---|---|
| **F1** | 已有考点提纲版本时，K3/E4 等自然改稿/结构重排说法被 `authorizePersistentWrite('outline')` 拒写；且 `execOutline` 成功后 `stopWithReply` 截断同轮后续出题动作。 | 1. [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) 的 `matchesWriteToolPattern('outline')` 放行自然结构重排与栏式改排说法（仅 `hasExistingOutline=true` 场景）；<br>2. [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts) 新增 `hasFollowUpActionAfterOutline`，当用户同轮附带出题/练习请求时省略 `stopWithReply`（新建与复用路径同步处理）。 | `ADV-K3` PASS；新增 K3/E4 正例与同轮「改稿+出题」不被截断测试。 |
| **F2** | 「只保存到数学分析，不要保存到高数。」的后半排除子句命中 `clauseRefusesTool(save_note)`，被误判为整轮取消。 | [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) 新增 `isOtherCourseScopedExclusionClause`，并在 `isClarificationCancelledByUtterance`、`isClarificationTurnCancelled`、`resolvePendingClarification` 与 `authorizePersistentWrite` 中区分“排除其他课程”与“取消整个动作”；[chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts) 透传 `courseMap`。 | `ADV-E6` PASS；新增互斥排除正反例。 |
| **F3** | ① `create_study_plan` 未复用课程简称别名；② Turn 1 获授权 `search_notes` 查到的跨课笔记在 Turn 2 `handoff_english_coach(source:'note')` 因每轮新建 `authorizedNoteIds` 被拒；③ `authorizeCrossCourseTransmission` 未支持 `pending.tool === 'search_notes'` 消歧续答；④ 「比一下」未计入跨课对比动词。 | ① [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) 导出 `matchesCourseQuery`（复用 `courseNameCandidates` 与 `COURSE_ABBREV_ALIASES`）供 `resolveTargetSpaceForStudyPlan` 使用；<br>② 新增会话级受限授权账本（`recordAuthorizedNotes` / `readAuthorizedNotes` / `clearAuthorizedNotesInTx`，30 分钟 TTL、最多 20 条，严格绑定 `sessionId + spaceId + examScope`，并在 [chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts) 的 `deleteChatSession` 与 `withdrawChatMessage` 中清理）；<br>③ `authorizeCrossCourseTransmission` 及澄清辅助同步支持 `'search_notes'`；<br>④ `COMPARE_VERB_SRC` / `COMPARE_ACTION_RE` 补充 `比一下|比一比|比下`。 | `ADV-PLAN-ALIAS`、`ADV-SEARCH-NOTES-MULTITURN`、`ADV-SEARCH-NOTES-AMBIG-FOLLOWUP`、`ADV-UNSEEN-NL`（`mixNote=false, mixCross=true`）全部 PASS。 |
| **F4** | `STUDY_TOOLS` 缺少学习任务改期与取消工具。 | [types.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/types.ts) 保持 `StudyTool` 既有 12 项不变（避免破坏 UI `Record<StudyTool, ...>` 穷举），新增 `StudyPlanMutationTool`（`'update_study_plan' | 'cancel_study_plan'`）、`AgentStudyTool`、`StudyToolEvent.actionTool?`、`StudyResult(study_task).action?` 与 `AgentHostCapabilities.planTools?`；在 [registry.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/registry.ts)、[policy.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/policy.ts)、[idempotency.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/idempotency.ts)、[runner.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/runner.ts)、[authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts)、[tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts)、[capabilities.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/capabilities.ts) 完成受控注册、日期解析、持久化授权、幂等与取消语义。 | `ADV-P4-UPDATE-CANCEL` PASS；新增改期/取消授权与幂等回归测试。 |
| **F6** | Coach 聊天判题工具 `manage_quiz(grade)` 返回的 `quiz_grade` 卡片未透传待判状态，且 trace summary 误写「已完成第 X 题判题」。 | [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/tools.ts) 检查 `graded.stale`，将 `status` / `countedInScore` / `retryable` 透传至 `quiz_grade` 卡片；当为 `pending_grade` 时，输出 `ok: false` 与 `summary: '待判题（未计入成绩）'`。 | `ADV-A3-GRADING-MATRIX` PASS（`chatGradeStatus=pending_grade, chatSummary=待判题（未计入成绩）`）；[rework-a1-a5.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/rework-a1-a5.test.ts) 新增回归。 |
| **B5** | 原 [agent-phase234.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent-phase234.test.ts) 中 P01 评测循环存在硬编码 `passed: true`；[agent-eval.mjs](file:///c:/Users/21715/Desktop/learningosNext/scripts/agent-eval.mjs) 缺少真实执行器 `--mode=real`。 | 移除硬编码，新增 [eval-runner.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/eval-runner.ts)（真实执行 24 题断言，支持 `mock` 与 `real`），在 [eval.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/eval.ts) 与 [agent-eval.mjs](file:///c:/Users/21715/Desktop/learningosNext/scripts/agent-eval.mjs) 落地 `--mode=real` 严格门禁（无 `--confirm-real-usage` 与显式端点/模型/密钥时退出码 `2` 并零网络拒绝），输出完成率、首输出/总耗时中位与 P95、模型/工具调用数、真实 Token 用量（缺失标「未知」）及 `failures[]`。 | 真实 24 题跑出并捕获修复了 `P01-P1`（「帮我安排明天复习极限定义，写入高等数学」正则匹配缺陷，已在 [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) 修复），复跑 **24 / 24**；门禁测试验证退出码 `2`。 |

---

## 3. 验证命令与真实结果汇总

| 验证项 | 命令 | 真实结果 | 日志证据 |
|---|---|---|---|
| 类型检查 | `npm run check` | `src/lib/**`、`scripts/**` **0 errors, 0 warnings**；全仓 1 处报错位于并行窗口文件 `src/components/offline.test.ts:29:34`（`Property 'cacheName' does not exist on type 'CacheQueryOptions'`） | [check-final.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/check-final.log) |
| 全仓单元测试 | `npm test` | **177 / 177 文件，1388 / 1388 测试通过**（`39.00s`，exit `0`） | [test-final.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/test-final.log) |
| 统计性能基准（单独复跑） | `npx vitest run src/lib/stats.test.ts` | **10 / 10 通过**，5 次采样 `10.32 / 9.53 / 9.49 / 9.30 / 11.22 ms`，中位数 **9.53 ms**（< 50 ms） | [stats-rerun.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/stats-rerun.log) |
| 第一阶段 7 组 Codex 独立配置 | `probe` / `intent` / `context` / `scope` / `scope2` / `scope3` / `pdf` | **77 / 77 通过**（10 + 8 + 9 + 13 + 12 + 24 + 1，`TOTAL_FAIL_CONFIGS=0`，exit `0`） | [codex-independent-final.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/codex-independent-final.log) |
| 第二～四阶段独立对抗集 | `npx vitest run --config docs/reports/personal-agent-234-acceptance/scripts/independent.config.mjs --reporter=verbose` | **18 / 18 PASS**（`passed: 18, failed: 0`，原 8 项无回退，10 项 FAIL 全转绿） | [adversarial.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/adversarial.log) · [adversarial-results.json](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/adversarial-results.json) |
| 24 题离线模拟评测 | `node scripts/agent-eval.mjs --mode=mock --out=...` | **24 / 24（100.0%）**；首输出中位 `0 ms` / P95 `1 ms`；总耗时中位 `6 ms` / P95 `12 ms`；模型调用 `57`、工具调用 `31`；Token 用量「未知」 | [eval-mock.json](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/eval-mock.json) · [eval-mock.md](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/eval-mock.md) · [eval-mock.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/eval-mock.log) |
| 真实模型评测门禁 | `node scripts/agent-eval.mjs --mode=real`（无参） | 拒绝发起并提示所需参数，零网络请求（Vitest 断言 Node 退出码 `2`） | [eval-real-gate.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/eval-real-gate.log) |
| 隔离生产构建 | `npm run build -- --outDir dist-antigravity-r2` | **629 modules transformed**，耗时 **17.54s**，`BUILD_EXIT=0`，`DIST_EXISTS=False`（已清理） | [build-final.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity-rework/build-final.log) |

---

## 4. 模拟验证与真实环境边界说明

为保证测试事实透明，以下明确区分已验证与未在本窗口执行的内容：

- **已执行（隔离合成环境 + 模拟模型响应）**：
  - 全部 1388 项单元测试、77 项 Codex 独立回归、18 项独立对抗测试、24 题真实代码路径 mock 评测、以及 Vite 隔离生产构建。
- **未在本窗口执行（需用户显式授权或独立真机窗口验证）**：
  - 未读取本地 `.env` 或任何私人密钥；
  - 未向真实外部 LLM API 发起请求（`--mode=real` 仅验证了门禁拒绝逻辑与零网络行为，真实模型端到端准确率/首字延时/Token 用量需在用户授权后通过 `LO_EVAL_API_KEY` 实测）；
  - 未在真实 Tauri / WebView2 桌面壳及物理麦克风/音频硬件环境下复测；
  - 保留既有边界：未修改 UI 组件、Tauri 源码、词典产物、`src/lib/contract.test.ts`、依赖项或任何验收脚本/验收报告，未执行任何 Git 写命令。

---

## 5. 交接更新与并行协同提醒

已同步更新以下交接文档：

- [CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/CORE-HANDOFF.md)：更新 `C-12`（真实 24 题评测与严格门禁）、新增 `C-13` 与 `2.4.1`（F4 `update_study_plan` / `cancel_study_plan` 与 `actionTool`）、新增 `2.4.2`（B1–B4 / F1–F3 授权行为更新）。
- [COACH-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/COACH-HANDOFF.md)：补充 B3 工具层 `playbackScope` 硬边界与 F6 `quiz_grade` 聊天卡可选字段 `status` / `countedInScore` / `retryable` 及 `待判题（未计入成绩）` trace summary。

需其他并行窗口注意：

1. **DeepSeek A（伴学/计划 UI）**：当前保持 `StudyTool` 既有 12 项不变，零破坏兼容；后续可按需在 `toolEvents.ts` / `StudyToolTrail.svelte` 读取 `event.actionTool` 与 `result.action` 区分「已创建 / 已改期 / 已取消」任务标签。另外 `npm run check` 当前唯一报错位于 `src/components/offline.test.ts:29:34`（`CacheQueryOptions` 缺少 `cacheName` 类型），请归属窗口（A/C）修复后复核全仓 0/0。
2. **DeepSeek B（英语 Coach UI）**：`manage_quiz(grade)` 返回的 `quiz_grade` 聊天卡已透传 `status` / `countedInScore` / `retryable`，可按需展示「待判」徽标与重试入口。
3. **独立复验（Codex / 验收方）**：可基于本报告与 `adversarial-results.json`、`eval-mock.json` 复核 18 项对抗集、77 项第一阶段独立集及 24 题 mock 评测；如需真实模型评测，请在用户明确授权临时密钥与预算后执行 `scripts/agent-eval.mjs --mode=real`。
