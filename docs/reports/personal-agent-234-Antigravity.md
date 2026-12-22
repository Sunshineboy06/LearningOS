# LearningOS Personal Agent Harness（阶段二至四）统一核心架构交付报告

- **角色**：Antigravity（统一核心架构、契约、工具执行、英语 Coach A1–A5、受控浏览器只读接入、无密钥评测入口）
- **日期**：2026-12-21
- **基线 HEAD**：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（`8fe2fd8 归档导航和伴学验收记录、英语专项任务及二至四阶段并行计划`）
- **共享契约交接**：[CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/CORE-HANDOFF.md)
- **证据日志目录**：[personal-agent-234-Antigravity/](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity)

> 本报告严格区分**离线模拟评测（mock）**与**真实环境**：本轮所有验证均使用隔离合成数据库（IndexedDB/fake-indexeddb）与模拟模型响应，**未**读取本地 `.env`、真实密钥或个人学习资料，**未**修改 Git 状态，**未**安装/升级依赖。

---

## 1. 交付范围与文件清单

### 1.1 本窗口新建/修改的核心文件

- **契约与交接**
  - [CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/CORE-HANDOFF.md)（C-01..C-10、C-12 状态均为「已就绪」，C-11 确认无需新增导出）
  - [src/lib/types.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/types.ts)（增量扩展 `StudyTool`、`StudyResult`、`StudyReturnContext`、`StudyEvidenceRef`、`AgentTokenUsage`、`AgentTurnMetrics`、`AgentTurnMetricsSummary`、`AgentHostCapabilities`、`ChatMessage.turnMetrics` 及英语 Coach A1–A5 类型字段）
  - [src/lib/index.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/index.ts)（新增懒加载导出 `retryEnglishCoachQuizGrade`、`recordEnglishCoachPlaybackRange`、`getEnglishCoachAsyncIdentity`、`getAgentHostCapabilities`，扩展 `confirmEnglishCoachAction` / `requestEnglishCoachQuizHint` / `submitEnglishCoachQuizAnswer` 可选 `opts`，并按 `BROWSER-HANDOFF.md` 增量导出 `export * from './study-browser';`）
  - [src/lib/english-coach.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach.ts)（透传导出 3 个新增 Coach 公共函数）
- **Agent 阶段二至四核心升级**
  - [src/lib/ai.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/ai.ts)（`StreamCompleteWithFinishResult` 返回真实 `usage` / `firstTokenMs` / `latencyMs`；`StreamCompleteOptions` 增量新增 `onCompleteMeta` 回调，保持 `streamComplete` 签名与 mock 兼容性）
  - [src/lib/chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts)（透传 `browserTaskId`、`selection`、`authorizedNoteIds`、`onMetrics`，持久化轻量 `turnMetrics`；修复 `contextCompressed` 声明顺序 TDZ 问题；`answer()` 改回通过 `streamComplete` + `onCompleteMeta` 采集真实指标，恢复 `chat-page-context.test.ts` 与 `chat-context-compression.test.ts` 全绿）
  - [src/lib/study-agent.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/study-agent.ts)（`RunStudyAgentParams.answer` 兼容 `Promise<string | AgentAnswerResult>`）
  - [src/lib/agent/runner.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/runner.ts)（采集 `firstOutputMs`、`totalMs`、`modelCalls`、`toolCalls`、`succeededTools`、`failedTools`、`cancelledTools` 及真实 `usage`，任一步缺失即标 `known: false`；多步循环 `compactTranscriptForContext` 上下文压缩；`web_excerpt` 仅做实时预览、绝不写入持久化 `studyResults`）
  - [src/lib/agent/registry.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/registry.ts)（注册 4 个新工具及 `save_note(web_excerpt)` 提示指引，声明网页文字不可信）
  - [src/lib/agent/policy.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/policy.ts)（4 个新工具严格白名单校验、禁传 `url`/`script`/`download`；修复 `handoff_english_coach` 中 `readOptionalString(obj, 'mode', 24)` 与 `readOptionalString(obj, 'level', 24)` 参数数量）
  - [src/lib/agent/authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts)（扩展 `WriteTool` 至 `handoff_english_coach | create_study_plan`；单步取消隔离；新增 `authorizeWebBrowseAction` 仅判定用户原始话语）
  - [src/lib/agent/idempotency.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/idempotency.ts)（`isResultAlive` 支持 `coach_handoff`、`study_task`、`web_excerpt`）
  - [src/lib/agent/tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts)（实现 `execSearchNotes`、`execHandoffEnglishCoach`、`execCreateStudyPlan`、`execWebBrowse`、`execSaveNote(web_excerpt)` 与 `allowedToolsForContext`；按 Codex 15:11 反馈移除 `find`/`select` 回传模型 `modelSummary` 中的未授权网页正文）
  - [src/lib/agent/browser-bridge.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/browser-bridge.ts)（按 Codex 15:11 反馈改为字面量 `await import('../study-browser')`、`navigate`/`find`/`select` 强制要求非空 `pageId`、移除 `findInApprovedPage` 中的 `previews` 原始段落正文）
  - [src/lib/agent/capabilities.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/capabilities.ts)（`getAgentHostCapabilities()` 统一能力探测）
  - [src/lib/agent/eval.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/eval.ts)、[scripts/agent-eval.mjs](file:///c:/Users/21715/Desktop/learningosNext/scripts/agent-eval.mjs)（冻结 24 题集与无密钥离线 `--mode=mock` / 显式授权 `--mode=real` 评测入口）
  - [src/lib/agent/agent-phase234.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent-phase234.test.ts)（P01/P02/P04/P05/P07 阶段二至四核心回归测试，含未授权网页正文与查询串脱敏断言）
- **英语 Coach A1–A5 修复**
  - [src/lib/english-coach/fast-path.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/fast-path.ts)、[store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/store.ts)、[expression-coach.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/expression-coach.ts)、[writing-coach.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/writing-coach.ts)、[quiz-engine.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/quiz-engine.ts)、[context-builder.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/context-builder.ts)、[tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/tools.ts)、[harness.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/harness.ts)
  - [src/lib/english-coach/rework-a1-a5.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/rework-a1-a5.test.ts)

### 1.2 边界核对（未越界文件）

- `git diff --name-only` 检查 6 个历史 Codex 验收目录（`personal-agent-Codex`、`retest`、`retest2`、`retest3`、`retest4`、`retest5`）以及 `package.json`、`vite.config.ts`、`tsconfig.json`、`svelte.config.js`、`src/lib/desktop-api.ts` 均**无任何改动**（输出为空）。
- 未修改 `src-tauri/**`、`src/lib/study-browser/**`、`src/lib/dict/**`、`public/dict/**`、`public/sw.js`、`src/components/**`、`src/views/**`、`src/App.svelte`。
- 临时构建目录 `dist-antigravity` 已验证并清理（`Test-Path` 为 `False`）。

---

## 2. 公共契约与 `CORE-HANDOFF.md` 落地状态

| 编号 | 能力 / 接口 | 状态 | 备注 |
|---|---|---|---|
| C-01 | `StudyTool` 扩展 `search_notes` / `handoff_english_coach` / `create_study_plan` / `web_browse` | 已就绪 | 全部接入 `registry`/`policy`/`authz`/`tools` |
| C-02 | `StudyResult` 扩展 `coach_handoff` / `study_task` / `web_excerpt` + `evidence.refs` | 已就绪 | `web_excerpt` 不进入持久化 `studyResults` |
| C-03 | `SendChatMessageStreamParams.browserTaskId` / `onMetrics` 与 `ChatMessage.turnMetrics` | 已就绪 | 缺失 usage 一律记 `{ known: false }`（未知） |
| C-04 | `getAgentHostCapabilities()` | 已就绪 | 懒加载暴露，保持入口包精简 |
| C-05 | 英语 Coach A1 表达收藏待确认流 | 已就绪 | SHA-256 哈希绑定 + 30 分钟过期 + 事务内防重放 |
| C-06 | 英语 Coach A2 全异步身份核验 | 已就绪 | `version`/`stateVersion` + 事务内复核 + `stale: true` |
| C-07 | 英语 Coach A3 判题 `pending_grade` 与重试 | 已就绪 | 分母隔离 + `retryEnglishCoachQuizGrade` 仅计一次 |
| C-08 | 英语 Coach A4 题组严格校验与按句坐标 | 已就绪 | `MAX_QUIZ_INPUT_CHARS = 24_000` + 无夹紧引句核验 |
| C-09 | 英语 Coach A5 实际播放范围全链路限定 | 已就绪 | `playbackScope` + 单句重播不改范围 + 换材料清空 |
| C-10 | 受控浏览器公共导出 `export * from './study-browser'` | 已就绪 | 已按 Codex 15:11 反馈完成字面量动态导入、非空 `pageId` 与正文过滤 |
| C-11 | 词典兼容与离线缓存对接 | 保留既有导出 | [DICT-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/DICT-HANDOFF.md) 确认无需新增导出 |
| C-12 | 无密钥本地评测入口 `scripts/agent-eval.mjs` | 已就绪 | 默认 `--mode=mock`，真实端点需显式确认与 `LO_EVAL_API_KEY` |

---

## 3. 英语 Coach A1–A5 修复要点与验证

- **A1（表达收藏误写与提案安全）**：`manage_expressions(save)` 必须命中显式收藏意图且一律经 `proposeSaveExpression` 生成待确认提案，禁止直写。`computePendingActionHash` 在 Dexie 事务外预计算以避免 `PrematureCommitError`，事务内原子核对 payload 相等性与一次性消费账本，拒绝跨会话、篡改、过期与重放。
- **A2（异步迟到写入与并发覆盖）**：材料加 `version`、任务加 `stateVersion`，提供 `getEnglishCoachAsyncIdentity`；提示/判题/草稿批改/发音写入前后核验身份并按单题合并，会话删除时若携带 `expectedQuizId`/`expectedTaskId` 则优雅返回 `stale: true`。
- **A3（判题失败与分数分母）**：移除双向子串兜底，新增 `pending_grade` 状态并排除出 `gradedCount`/`correctCount` 分母；提供 `retryEnglishCoachQuizGrade`，重试成功替换待判记录，仅计一次。
- **A4（长段截断与证据坐标）**：按句切分并保留 UTF-16 `charStart`/`charEnd`/`sentenceIndex`，输入上限扩至 `24_000` 字符确保第 1400 字之后的事实可达；`verifyEvidenceAgainstBlocks` 严禁夹紧越界索引，四六级选择题强制 4 个唯一选项与合法答案，输出 `partial`/`missingCount`/`rejectedQuestionCount`/`warning`。
- **A5（播放范围全链路限定）**：`recordEnglishCoachPlaybackRange` 持久化 `playbackScope`，`isSentenceReplay: true` 仅更新重播句而不扩大整场范围；切换材料自动清空旧范围；出题、提示、上下文邻段扩展严格受限于匹配的 `playbackScope`。
- **回归结果**：[rework-a1-a5.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/english-coach/rework-a1-a5.test.ts)、`harness.test.ts`、`workflows.test.ts`、`english-coach.test.ts` 均在定向与全仓测试中全部通过。

---

## 4. 阶段二至四核心升级与 Codex 联调反馈落实

1. **真实用量与上下文压缩（P02）**：单步问答保持 1 次模型请求，真实返回 `usage` 时累计入库，服务端缺失 `usage` 时严格标记 `{ known: false }`（汇总显示「未知」），严禁字符估算冒充真实用量；多步循环在工具观察超过 6 条时自动折叠较早结果。
2. **跨模块工具与单步取消隔离（P07）**：串联 `search_notes`（受跨课三要素授权保护）→ `handoff_english_coach`（携真实 `sessionId`/`materialId`/`taskId`/`returnContext`）→ `create_study_plan`（目标课程与日期校验）；单步拒绝创建计划不影响已授权的笔记检索与 Coach 移交。
3. **受控浏览器只读接入与正文脱敏（P04/P05）**：
   - 在 [src/lib/index.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/index.ts) 导出 `export * from './study-browser';`。
   - 按 [BROWSER-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/BROWSER-HANDOFF.md) 15:11 反馈，[src/lib/agent/browser-bridge.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/browser-bridge.ts) 改为字面量 `import('../study-browser')`（避免 `@vite-ignore` 变量路径在生产构建失效），`navigate`/`find`/`select` 强制校验非空 `pageId`。
   - `findInApprovedPage` 不再返回原始段落 `previews`；`execWebBrowse(select)` 仅在本地实时预览事件（`persisted: false`）中携带 `text`，回传模型的 `modelSummary` 仅含 `pageId`/`handle`/`domain`/`source`/`charLength`。
   - `agent-phase234.test.ts` 已实测断言模型请求正文不包含 `SECRET_QUERY`、`IGNORE ALL PREVIOUS INSTRUCTIONS` 及 `epsilon-delta limit definition`；PDF 下载链接导航、撤销/过期句柄、网页注入诱发 `save_note` 均被拦截，普通浏览器环境优雅降级。
4. **冻结 24 题离线模拟评测（P01）**：已执行 `node scripts/agent-eval.mjs --mode=mock --out=docs/reports/personal-agent-234-Antigravity/eval-mock.json`，6 大类各 4 题共 24 题（含 ≥6 条多轮题），全部完成（`completionRate: 1`），模拟结构检查汇总中 `usage` 如实标为 `{ known: false, label: '未知' }`。

---

## 5. 验证命令与精确结果

| 命令 / 测试集 | 结果 | 证据日志 |
|---|---|---|
| `npm run check`（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`） | **通过：`0 errors and 0 warnings`**（exit 0，1m23s） | [check.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/check.log) |
| 定向回归（13 文件：`chat-page-context`、`chat-context-compression`、`agent-phase234`、`agent`、`study-agent`、`contract`、`study-browser/browser`、`rework-a1-a5`、`harness`、`workflows`、`english-coach`、`RecallPanel`、`ai`） | **通过：13/13 文件，396/396 用例**（exit 0，9.08s） | [targeted-tests.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/targeted-tests.log) |
| 第一阶段 7 组 Codex 独立验收配置 | **通过：77/77 用例**（`probes` 10/10、`intent` 8/8、`context` 9/9、`scope` 13/13、`scope2` 12/12、`scope3` 24/24、`pdf` 1/1，exit 0） | [codex-independent.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/codex-independent.log) |
| `node scripts/agent-eval.mjs --mode=mock --out=.../eval-mock.json` | **通过：24/24**（`mode: "mock"`，`usage: "未知"`，exit 0） | [eval-mock.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/eval-mock.log) / [eval-mock.json](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/eval-mock.json) |
| `npm test`（全仓并发运行） | **174/175 文件，1349/1350 用例通过**；唯一失败为 `src/lib/stats.test.ts` 性能阈值用例（并发构建负载下中位数 `56.99ms` > `50ms`） | [test.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/test.log) |
| `npx vitest run src/lib/stats.test.ts --reporter=verbose`（单独复跑） | **通过：10/10 用例**，中位数 `13.05 ms`（`< 50 ms`，exit 0） | [stats-rerun.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/stats-rerun.log) |
| `npm run build -- --outDir dist-antigravity` | **通过：`628 modules transformed`**，`41.96s`（exit 0；`study-agent` 67.67 kB、`english-coach` 108.80 kB、`chat-store` 30.62 kB、`authz` 42.94 kB、`pdf` 414.89 kB 保持懒加载分包；临时目录已清理） | [build.log](file:///c:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-Antigravity/build.log) |

---

## 6. 未验证项、模拟与真实边界及并行协同说明

### 6.1 本轮未验证（不得视作真实通过）
- **真实付费模型端点**：`scripts/agent-eval.mjs --mode=real` 已实现显式确认门禁（`--confirm-real-usage` + `LO_EVAL_API_KEY`），但本轮未调用任何真实模型 API；当前 `eval-mock.json` 仅为离线模拟结构检查，不能代表真实模型规划质量与实际 Token 消耗。
- **真实 Tauri / WebView2 桌面壳**：本窗口通过 `setStudyBrowserBridgeForTest` 与 Codex 的 `study-browser/browser.test.ts` 验证桥接协议与权限边界；真实 WebView2 导航与下载链路以 Codex 窗口报告为准。
- **真实麦克风与发音设备**：A2/A3/A5 与发音接口均在隔离合成数据下验证，未进行实机录音与音频评分设备联调。
- **全仓并发下性能抖动**：`src/lib/stats.test.ts` 在与 `vite build` + `svelte-check` 并发跑时受 CPU 争抢达 `56.99ms`，独立跑为 `13.05ms`。

### 6.2 给并行窗口的协同提醒
- **DeepSeek A（伴学与受控浏览 UI）**：`src/lib/index.ts` 已导出 `studyBrowser` 及全部新工具/结果类型；请确保 `web_excerpt` 卡片仅作为本地预览提供「确认保存为笔记」动作，且导航元数据（链接标签）在发送给模型前如实向用户提示。
- **DeepSeek B（英语 Coach UI）**：本轮最终 `npm run check` 已达 `0 errors and 0 warnings`；可按 [CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/CORE-HANDOFF.md) 第 3 节使用 `getEnglishCoachAsyncIdentity`、`retryEnglishCoachQuizGrade` 与 `recordEnglishCoachPlaybackRange`。
- **DeepSeek C（词典与离线缓存）**：已确认 [DICT-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent-234/DICT-HANDOFF.md) 无需本窗口新增公共导出；本轮全仓复跑中 `scripts/dict-learner.test.mjs`（7/7）已通过。
- **Codex（受控浏览器与最终独立验收）**：15:11 联调反馈全部 3 项（字面量 `import('../study-browser')`、非空 `pageId`、过滤 `find`/`select` 未授权网页正文）均已修复并补测试，可进入最终独立验收。

### 6.3 剩余风险
- 若未来允许模型在用户显式授权后读取特定网页选段正文用于解释/翻译，需在 `authz.ts` 新增专门的选段外发授权判定，而非放开 `find`/`select` 默认回传。
- `vite build` 仍输出两条既有提示：`pronunciada-module.wasm` 运行时解析提示及 `module` externalized 提示（与本轮改动无关）。
- 已知 `src/lib/contract.test.ts` 在基线工作树中处于 `M` 状态（非本窗口改动），本轮未修改也未弱化其中任何断言。
