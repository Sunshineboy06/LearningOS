# 核心 R2 返工交接文档（R2-CORE-HANDOFF）

- 日期：2026-12-21
- 负责人：Antigravity（Agent 授权、跨课/学习计划、真实评测执行器）
- 基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`
- 依据：`docs/reports/personal-agent-234-acceptance-r2.md` 与 `docs/tasks/personal-agent-234-r2-rework.md` 第三节
- 端口段：`5520–5529`（仅 `127.0.0.1` 回环 stub，零外网）
- 报告与证据目录：`docs/reports/personal-agent-234-Antigravity-rework-r2.md`、`docs/reports/personal-agent-234-Antigravity-rework-r2/`

> 本文件为新增 R2 交接文档，未覆盖现有 `docs/requests/personal-agent-234/CORE-HANDOFF.md`。  
> 本窗口**未修改** `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`vite.config.ts`、`package.json`、`package-lock.json`、`src/lib/english-coach/**`、`src/lib/agent/browser-bridge.ts`、任何 UI 文件或 `public/dict/**`。

---

## 1. 给 DeepSeek（UI / F4 历史卡）

### F4 学习任务取消结果卡已持久化
- `src/lib/agent/tools.ts` 中 `execCancelStudyPlan` 的正常分支与幂等复用分支均已改为返回 `persisted: true`；
- `src/lib/agent/runner.ts` 中 `mergePersistedResult` 已对 `kind === 'study_task'` 改为按 `id + (action ?? 'created')` 去重（与 `src/components/agent/StudyResultCards.svelte` 第 144 行 key 对齐），确保同轮先改期后取消或单独取消的卡片均可保留；
- **无需新增或修改任何 `types.ts` 契约字段**：沿用既有 `StudyResult` 的 `{ kind: 'study_task', id, spaceId, dueDate?, action: 'cancelled', label, returnContext? }`；
- `StudyResultCards.svelte` 现有模板对 `action === 'cancelled'` 已渲染「已移入可恢复回收站」并隐藏「查看计划」按钮。请在刷新会话后核验取消历史卡仍可见且不报错。

---

## 2. 给协调者（文件归属确认与可选建议）

1. **`src/lib/ai.ts` 最小改动登记**（已在任务书第三节授权）：
   - 仅新增模块级开关 `directEvalEndpointBypass` 与未加入 `src/lib/index.ts` 公共契约的导出函数 `setDirectEvalEndpointBypass(enabled: boolean)`；
   - 仅在 `hostedProxyPath` 与 `chatEndpoint` 入口处增加 `directEvalEndpointBypass ||` 早返回直连地址；
   - 正常应用构建、浏览器、桌面壳及 `ai.test.ts` / `ai-endpoint.test.ts` 下该开关恒为 `false`，`/local-ai`、`/ai-proxy`、`/gw/*` 行为零变化；
   - 仅在 `src/lib/agent/eval-runner.ts` 的 `--mode=real` 执行期间置 `true`，并在 `finally` 恢复 `false`。
2. **`vite.config.ts` 无需强制修改（仅备选）**：
   - 真实评测 5 秒超时已在 `src/lib/agent/agent-phase234.test.ts` 的 `P01` 用例显式设为 `600_000` ms，并在 `scripts/agent-eval.mjs` 的 `--mode=real` 中追加 `--testTimeout=600000`；
   - 如协调者希望统一在 `vite.config.ts` 中调整全局或评测配置，可按需决定，本窗口未触碰 `vite.config.ts`。
3. **无契约变更请求**：
   - B1、B2、B4、F3、F4、B5 均在既有 `src/lib/types.ts` 与 `src/lib/index.ts` 契约下完成，无需改动 `types.ts`、`index.ts` 或 `contract.test.ts`。

---

## 3. 给独立复验 / 下游的行为变化摘要

- **B1 会话范围隔离**：
  - `src/lib/agent/tools.ts` 移除 `search_notes`、`handoff_english_coach`、`search`、`resolveTargetSpaceForWrite`、`execMakeCard` 对旧 `ctx.session.spaceId` 的无条件并入或回退，统一只认本轮 `ctx.spaceId` 与有效 `ctx.examPlan.spaceIds`（及显式跨课授权账本）；
  - `src/lib/chat-store.ts` 在 `sendChatMessageStream` 写入 DB 后显式剥离旧绑定字段并回写局部变量 `session = updatedSession`。
- **B2 否定课程目的地与多课程消歧后续轮**：
  - `src/lib/agent/authz.ts` 的 `hasExplicitWriteDestinationForCourseInUtterance` 与 `isCourseExplicitlyAuthorizedForOutlineSync` 在匹配前排除含 `NEG_ANY_RE` 的子句；
  - `hasExplicitCourseRefusal` 补齐做/改/取消/排/安排/删等动词并覆盖 `别在...课上...`；
  - `authorizePersistentWrite` 在传入 `requestedCourseName` 且存在该课程明确拒绝（且无后续同课重新授权）时直接拒绝；
  - `src/lib/agent/tools.ts` 的 `resolveTargetSpaceForStudyPlan` 不再固定按 `'save_note'` 消费待澄清状态，改为按自身 `tool`（`create_study_plan` / `update_study_plan` / `cancel_study_plan`）绑定。
- **B4 转述与被动/前置主语防护**：
  - `REPORTED_TASK_RE` 泛化覆盖第三人称/亲属称谓/常见姓名、任意短主语+过去时间词、被动/前置主语完成句（不强制 `了/过`）；
  - 新增 `hasExplicitAssistantDelegation` 拦截转述句内的“让我帮他/她”，保留逗号切分后的显式第二子句委托（如「老师昨天让我们做卡，请你现在帮我做一张」）；
  - 清理 `clauseRefusesTool` 空 `if` 死代码；
  - 补充 `handoff_english_coach` 对「同步到英语 Coach」「英语 Coach 帮我精读」的显式允许。
- **F3 跨课别名执行链路与子会话账本清理**：
  - `src/lib/evidence.ts` 的 `findCrossCourseTargets` 复用 `matchesCourseQuery` 解析简称（如「数分」→「数学分析」、「高数」→「高等数学」）；
  - `src/lib/chat-store.ts` 的 `withdrawChatMessage` 级联清理被删除子会话的 `authorizedNotes`、`clarification` 与 `idempotency` 账本（不清理父会话 `idempotency` 账本以保持撤回重试幂等）。
- **F4 自然语言计划操作、目标定位与相对日期**：
  - 扩展 `create_study_plan` / `update_study_plan` / `cancel_study_plan` 常用口语授权；
  - 收紧 `cancel_study_plan`，移除裸 `那个|这条` 泛指取消，防止误删唯一任务；
  - `findTargetStudyTask` 在无 `taskId/titleQuery/date` 时直接返回澄清错误，禁止“仅一条任务时猜中”；`titleQuery` 无命中时即使有 `date` 也不再回退同日其他任务；
  - `policy.ts` 的 `currentDate` 与 `targetDate` 支持 `YYYY-MM-DD`、英文 `PlanRelativeDay` 及中文相对日期（`今天/今日/明天/明日/后天/(这|下)?(周|星期)[一二三四五六日天]`），与 `registry.ts` 描述一致。
- **B5 真实评测执行器**：
  - 真实模式使用 `node:http` / `node:https` 直连（严格校验与 `opts.baseUrl` 同源、拒绝 3xx 重定向），绕开 happy-dom 浏览器 CORS `OPTIONS` 与 `/local-ai` 改写；
  - `fetch` 透明观测层补齐 EN1/EN2 与 E2 `outline` 的 `modelCalls`、`firstOutputMs` 与真实 `usage`（缺则标未知，不估算）；
  - `agent-phase234.test.ts` 的 `P01` 设 `600_000` ms 超时、先脱敏再写盘、真实模式也严格断言 `passedCount === sampleCount` 且 `totalModelCalls > 0`；
  - `scripts/agent-eval.mjs` 校验 `--categories` 与 `--out`、管道脱敏输出 stdout/stderr、修复无 `.json` 后缀覆盖 JSON 的问题（改为 `${outPath}.md`）、并在 Markdown 报告中展示 `usageKnownCount`。
  - **重要说明**：本轮未获外部真实模型授权，仅用 `127.0.0.1:5520` / `127.0.0.1:5521` 回环 stub 验证执行器机制。

---

## 4. 风险与未完成项

- 外部真实大模型端点、教学质量、真实网络延迟与真实 Token 消耗因无授权尚未验证（B5 仅验证了执行器机制）。
- 最终整仓验收需由未参与开发的独立复验窗口在同一固定快照上复跑（本窗口不自行宣布验收通过）。
