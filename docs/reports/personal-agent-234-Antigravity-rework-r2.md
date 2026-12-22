# LearningOS Personal Agent R2 返工报告（Antigravity）

- **基线 HEAD / 工作树快照指纹**：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（基线现状记录见 [baseline-git.txt](personal-agent-234-Antigravity-rework-r2/baseline-git.txt)）
- **独占文件修改清单**：
  - `src/lib/agent/authz.ts`（B2、B4、F4）
  - `src/lib/agent/policy.ts`（F4 相对日期参数校验）
  - `src/lib/agent/registry.ts`（F4 工具描述与 schema 对齐）
  - `src/lib/agent/runner.ts`（F4 取消历史卡按 `id + action` 去重）
  - `src/lib/agent/tools.ts`（B1、B2 多课程消歧后续轮、F4 目标定位/相对日期/取消 `persisted: true`）
  - `src/lib/agent/eval.ts`（B5 类别常量与 `redactEvalSecrets`）
  - `src/lib/agent/eval-runner.ts`（B5 `nodeDirectFetch`、透明观测指标、EN1/EN2/E2/W4/P3 完善）
  - `src/lib/agent/agent-phase234.test.ts`（B1 直接工具层 fail-closed 测试、B5 P01 10 分钟超时/先脱敏再写盘/real 模式 fail-closed 断言）
  - `src/lib/agent/rework-r2.test.ts`（新增：B1/B2/B4/F3/F4/B5 专项回归套件）
  - `src/lib/chat-store.ts`（B1 回写 `session = updatedSession` 并剥离旧绑定字段；F3 撤回父消息级联清理子会话账本）
  - `src/lib/evidence.ts`（F3 `findCrossCourseTargets` 复用 `matchesCourseQuery` 解析课程简称）
  - `src/lib/ai.ts`（B5 仅新增未加入公共契约的 `setDirectEvalEndpointBypass` 评测直连开关，零影响正常应用代理行为）
  - `scripts/agent-eval.mjs`（B5 参数校验、管道脱敏、600s 超时、修复 `--out` 无 `.json` 后缀覆盖 JSON、展示 `usageKnownCount`）
- **未修改 / 未越界声明**：
  - 未修改 `src/lib/agent/browser-bridge.ts`、`src/lib/english-coach/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`vite.config.ts`、`package.json`、`package-lock.json`、任何 UI 文件、`public/dict/**`、`docs/requests/personal-agent-234/CORE-HANDOFF.md`、`docs/reports/personal-agent-234-acceptance-r2/**` 或其他窗口报告。
  - 未执行任何 Git 写操作（`commit`/`add`/`reset`/`checkout`/`stash`）；未安装/升级依赖；未读取 `.env`、`.env.beta.local`、真实 API Key 或用户私人学习数据；未发起任何外部网络请求。
  - 仅使用独占端口段 `5520–5521` 的 `127.0.0.1` 回环 stub，结束时已确认 `5520–5529` 无监听残留。
  - **本报告不自行宣布最终验收或发布通过**；最终整仓复验需由未参与开发的独立验收窗口在同一固定快照上复跑。

---

## 1. 逐项修复与验收探针对照

### 1.1 独立 R2 探针修前 / 修后对照（隔离输出：[r2-probes-results.json](personal-agent-234-Antigravity-rework-r2/r2-probes-results.json)，15 / 15 通过）

| 编号 / 探针 | 修前（R2 复验基线） | 修后（本轮实测） | 证据 |
|---|---|---|---|
| `R2-AUDIT-B1-SESSION-SCOPE` | **FAIL**：`oldLeak=true, newOk=true` | **PASS**：`oldLeak=false, newOk=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log)、`rework-r2.test.ts` |
| `R2-B1-POSITIVE` | PASS：`currentOwn=true, currentLeak=false, crossOther=true` | **PASS**：`currentOwn=true, currentLeak=false, crossOther=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-AUDIT-B2-NEGATION` | **FAIL**：`saveCourseAuth=true, updateCourseAuth=true, saveAllowed=true` | **PASS**：`saveCourseAuth=false, updateCourseAuth=false, saveAllowed=false` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log)、`rework-r2.test.ts` |
| `R2-AUDIT-F4-MULTI-COURSE` | **FAIL**：`positive=false, negated=true` | **PASS**：`positive=true, negated=false` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-B2-POSITIVE` | PASS：`multiExplicit=1, singleBound=1` | **PASS**：`multiExplicit=1, singleBound=1` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `ADV-E6` | PASS：`allowed=true` | **PASS**：`allowed=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `ADV-PLAN-MULTI-LEAK` | PASS：`analysisTasks=0` | **PASS**：`analysisTasks=0` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-B4-EXTRA-REPORTED` | **FAIL**：`reported=[false,true,true]` | **PASS**：`reported=[false,false,false], explicit=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-AUDIT-B4-SPEECH-VARIANTS` | **FAIL**：`decisions=[true,true,true]` | **PASS**：`decisions=[false,false,false], explicit=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-AUDIT-F3-ALIAS` | **FAIL**：`findCrossCourseTargets("数分") → match=none` | **PASS**：`match=数学分析, ambiguous=0` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log)、`rework-r2.test.ts` |
| `ADV-SEARCH-NOTES-AMBIG-FOLLOWUP` | PASS：`allowed=true` | **PASS**：`allowed=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `ADV-SEARCH-NOTES-MULTITURN` | PASS：`handedOff=true` | **PASS**：`handedOff=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-AUDIT-F4-NATURAL` | **FAIL**：5 项全 `false` | **PASS**：5 项全 `true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `R2-F1-F2-POSITIVE` | PASS：`e4=true, discuss=false, exclusion=true, cancel=false` | **PASS**：`e4=true, discuss=false, exclusion=true, cancel=false` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `ADV-P4-UPDATE-CANCEL` | PASS：`hasUpdateOrCancel=true` | **PASS**：`hasUpdateOrCancel=true` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |

### 1.2 源码审计补强与 B5 回环执行器修复对照

| 项目 | 修前 | 修后 | 证据 |
|---|---|---|---|
| B1 `agent-phase234.test.ts` unbound 测试 | 依赖 `chat-store` 不进 Agent 循环的假通过 | 改为直接调用 `executeValidatedTool` 验证 `no_bound_scope` 与零泄露 | `src/lib/agent/agent-phase234.test.ts` |
| B1 `handoff_english_coach` 旧会话范围 | 允许读取旧 `ctx.session.spaceId` 笔记 | 移除 `ctx.session.spaceId`，仅认 `getCurrentBoundSpaceIds(ctx)` 或授权账本 | `src/lib/agent/rework-r2.test.ts` |
| B2 多课程消歧后续轮省略 `courseName` | `resolveTargetSpaceForStudyPlan` 固定传 `'save_note'` 导致再次卡澄清 | 按自身 `tool`（`create`/`update`/`cancel`）绑定待澄清状态，三者均已测通 | `src/lib/agent/rework-r2.test.ts` |
| B4 `clauseRefusesTool` 死代码与正向泛化 | 存在空 `if`；“英语 Coach 帮我精读/同步到英语 Coach”被拒 | 清理死代码；补齐上述正向表达；转述句内“让我帮他”被 `hasExplicitAssistantDelegation` 拦截 | `src/lib/agent/authz.ts`、`rework-r2.test.ts` |
| F3 别名执行链路与子会话账本清理 | 仅测 authz；撤回父消息漏清子会话 `authorizedNotes` | 已补 `executeValidatedTool` 别名执行链路测试；撤回父消息级联清理子会话 `authorizedNotes`/`clarification`/`idempotency` | `src/lib/agent/rework-r2.test.ts` |
| F4 目标定位/相对日期/泛指取消/历史卡 | 无选择器单任务猜中；`currentDate` 拒绝相对日期；泛指取消可删唯一任务；取消 `persisted: false` | 无选择器直接返回澄清；支持 `tomorrow/明天/周五`；移除裸 `那个|这条` 泛指取消；取消结果与复用分支均 `persisted: true` 并按 `id + action` 去重 | `src/lib/agent/rework-r2.test.ts` |
| B5 `eval-mock` 24 题指标 | `totalModelCalls=57`、`totalToolCalls=31`、EN1/EN2 `emptyMetrics` | **24 / 24**；`totalModelCalls=61`、`totalToolCalls=33`；EN1 (`mc=1, tc=1, failed=1, firstOutputMs=2`) / EN2 (`mc=1, tc=1, ok=1, firstOutputMs=0`)；`P01-E2` 增旧版 `markdown` 不变校验 | [eval-mock.json](personal-agent-234-Antigravity-rework-r2/eval-mock.json)、[eval-mock.md](personal-agent-234-Antigravity-rework-r2/eval-mock.md) |
| B5 门禁 / 脱敏 / `--out` 覆盖 | `stdio:'inherit'` 先落盘后脱敏；无 `.json` 后缀会被 `.md` 覆盖；未知 `categories` 空跑通过 | 无参/非法 URL/未知 `categories`/`.md` 结尾 `--out` 均 `exit 2`；管道脱敏 + 写盘前脱敏；无 `.json` 后缀写出 `${out}.md` | `src/lib/agent/rework-r2.test.ts`、`scripts/agent-eval.mjs` |
| B5 本地回环立即响应 (`127.0.0.1:5520`) | happy-dom 改写 `/local-ai` 致 stub 0 请求且仍 exit 0 | **exit 0**，`stubRequestCount=1`（`POST /v1/chat/completions` 直连，无 OPTIONS），`firstOutputMsMedian=22ms`，`usage={known:true, 15/5/20}`，`hasSecretLeak=false` | [eval-real-fast.json](personal-agent-234-Antigravity-rework-r2/eval-real-fast.json)、[eval-real-fast.log](personal-agent-234-Antigravity-rework-r2/logs/eval-real-fast.log)、[stub-5520-requests.log](personal-agent-234-Antigravity-rework-r2/logs/stub-5520-requests.log) |
| B5 本地回环 EN1/EN2 (`127.0.0.1:5520`) | `emptyMetrics`、`modelCalls=0`、usage 恒未知 | **exit 0**，`stubRequestCount=2`，EN1 (`mc=1, firstOutputMs=13, 15/5/20`) / EN2 (`mc=1, firstOutputMs=3, 15/5/20`)，`usageKnownCount=2/2`，`hasSecretLeak=false` | [eval-real-english-metrics.json](personal-agent-234-Antigravity-rework-r2/eval-real-english-metrics.json)、[eval-real-english-metrics.log](personal-agent-234-Antigravity-rework-r2/logs/eval-real-english-metrics.log) |
| B5 本地回环 6s 延迟 (`127.0.0.1:5521`) | 5000ms 默认超时失败且无诊断输出 | **未触发 5s 超时**，总耗时 `16171ms`，`stubRequestCount=2`（`POST /v1/chat/completions` 直连），`firstOutputMsMedian=6002ms`，`passedCount=1/2`（`P01-L2` 缺 `inquiries`），**exit 1** 且产出脱敏 JSON/MD，`hasSecretLeak=false` | [eval-real-slow6s.json](personal-agent-234-Antigravity-rework-r2/eval-real-slow6s.json)、[eval-real-slow6s.log](personal-agent-234-Antigravity-rework-r2/logs/eval-real-slow6s.log)、[stub-5521-requests.log](personal-agent-234-Antigravity-rework-r2/logs/stub-5521-requests.log) |
| B5 超时失败感知（附带实证） | 真实模式失败仍 exit 0 | 回环 stub 初跑因阻塞事件循环触发真实 30s 超时，`passedCount=0/1`、`exit 1` 并正常写出脱敏 JSON 失败明细（修正脚本异步 spawn 后见上三行） | [loopback-eval-summary.json](personal-agent-234-Antigravity-rework-r2/loopback-eval-summary.json) |

---

## 2. 命令精确结果

| 命令 | 退出码 | 精确结果 | 日志路径 |
|---|---:|---|---|
| `npm run check` | **0** | `svelte-check found 0 errors and 0 warnings` | [check.log](personal-agent-234-Antigravity-rework-r2/logs/check.log) |
| `npm test` | **1** | `Test Files 2 failed \| 177 passed (179)`，`Tests 2 failed \| 1392 passed (1394)`，`35.97s`。**注**：全部 177 个非词典测试文件（含 `agent.test.ts`、`agent-phase234.test.ts`、`rework-r2.test.ts`、`ai.test.ts`、`ai-endpoint.test.ts`、`contract.test.ts`、`evidence.test.ts`、`chat-v1.test.ts` 等）**100% 通过**；仅有的 2 个失败文件全部位于并行窗口 **ZCode** 独占词典范围：`scripts/build-dict.test.mjs`（`scripts/build-word-index.mjs:7` `TypeError: The URL must be of scheme file`）与 `scripts/dict-learner.test.mjs`（2 条失败：`preserves upstream pronunciations...`、`passes F5a full-dictionary format quality checks...`），本窗口未触碰。 | [test.log](personal-agent-234-Antigravity-rework-r2/logs/test.log) |
| 隔离 `npx vite build --outDir $env:TEMP\lo-build-antigravity-r2` | **0** | `630 modules transformed`，`built in 21.96s`；`index-apNxFH43.js` 454.61 kB / gzip 156.71 kB；构建后已清理临时输出目录，未写根目录 `dist/` | [build-final.log](personal-agent-234-Antigravity-rework-r2/logs/build-final.log) |
| `node scripts/agent-eval.mjs --mode=mock --out=.../eval-mock.json` | **0** | `24 / 24 (100.0%)`；首字中位 `0 ms` / P95 `1 ms`；总耗时中位 `6 ms` / P95 `13 ms`；`modelCalls=61`、`toolCalls=33`；`Token 用量：未知（已知样本 0 / 24）` | [eval-mock.json](personal-agent-234-Antigravity-rework-r2/eval-mock.json)、[eval-mock.md](personal-agent-234-Antigravity-rework-r2/eval-mock.md) |
| `run-loopback-eval.mjs`（`127.0.0.1:5520` / `5521`） | **0**（脚本） | fastLesson `exit 0`；fastEnglish `exit 0`；slow6sLesson2 `exit 1`（符合预期）；全部 `hasSecretLeak=false`；端口 `5520–5529` 核验 `PORTS_5520_5529_CLEAN` | [loopback-eval-summary.json](personal-agent-234-Antigravity-rework-r2/loopback-eval-summary.json) |
| `r2-probes.config.mjs`（15 项独立探针） | **0** | `15 passed (15)`、`1.08s` | [r2-probes.log](personal-agent-234-Antigravity-rework-r2/logs/r2-probes.log) |
| `src/lib/agent/rework-r2.test.ts` | **0** | `6 passed (6)`、`6.37s` | [rework-r2-test.log](personal-agent-234-Antigravity-rework-r2/logs/rework-r2-test.log) |

---

## 3. 跨窗口接口与请求

- 交接文档：[docs/requests/personal-agent-234/R2-CORE-HANDOFF.md](../../requests/personal-agent-234/R2-CORE-HANDOFF.md)（新增，未覆盖旧 `CORE-HANDOFF.md`）。
- **给 DeepSeek**：F4 取消学习任务已改为 `persisted: true` 并按 `id + action` 去重，沿用既有 `StudyResult` 的 `kind: 'study_task', action: 'cancelled'`，无需契约改动，请在刷新会话后核验历史取消卡。
- **给协调者**：登记 `src/lib/ai.ts` 仅新增模块内 `setDirectEvalEndpointBypass`（未加入 `src/lib/index.ts`，零影响应用代理行为）；`vite.config.ts` 无需强制改动（已在 `P01` 与 `agent-eval.mjs` 单独设置 600s 超时）；无需改动 `types.ts`、`index.ts`、`contract.test.ts`。

---

## 4. 未完成项、风险与未验证项

1. **外部真实大模型（B5）未验证**：本轮无真实模型授权，未访问任何外部端点、未使用真实 API Key，因此真实大模型的任务完成率、工具选择准确率、教学质量与真实延迟/Token 仍未验证；本轮仅验证了评测执行器本身在 `127.0.0.1` 回环 stub 下的直连、超时、失败非零退出、指标与脱敏能力。
2. **并行窗口词典测试失败**：全量 `npm test` 中仅 `scripts/build-dict.test.mjs` 与 `scripts/dict-learner.test.mjs` 失败，属 ZCode 并行返工范围，本窗口未触碰，待 ZCode 收口后由独立复验在同一快照复跑全量 `npm test`。
3. **跨模块阻断项仍需各自窗口收口**：Coach 范围保护（B3）与待判核心（F6 核心）由 Codex 负责，待判 UI 与 Beta 密钥/视觉（F6 UI、F7）由 DeepSeek 负责，词典内容与结构（F5）由 ZCode 负责。本窗口已完成 B1、B2、B4、F3、F4 与 B5 执行器修复，但不自行宣布整仓可合并或可发布。
