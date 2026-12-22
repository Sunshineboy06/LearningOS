# LearningOS Personal Agent R3 返工报告（Antigravity）

- **基线 HEAD / 工作树快照指纹**：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（基线现状记录见 [baseline-git.txt](personal-agent-234-Antigravity-rework-r3/baseline-git.txt)）
- **独占文件修改清单**：
  - `src/lib/agent/authz.ts`（B4 结构化第三方主语判定与嵌套引语/使役拦截；B2/F2 否定在先语序对称修复与 `save_note` 子句级目的地授权）
  - `src/lib/agent/rework-r3.test.ts`（新增：固化 R3 新探针、R2 旧句、显式正例、Codex `R3-COACH-HANDOFF.md` 8 条互审建议与端到端 `executeValidatedTool` 断言）
- **未修改 / 未越界声明**：
  - 未修改 `src/lib/agent/browser-bridge.ts`、`src/lib/agent/tools.ts`、`src/lib/agent/eval-runner.ts`、`src/lib/chat-store.ts`、`src/lib/evidence.ts`、`src/lib/ai.ts`、`scripts/agent-eval.mjs`、`src/lib/english-coach/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`vite.config.ts`、`package.json`、`package-lock.json`、任何 UI 文件、`public/dict/**`、`docs/reports/personal-agent-234-acceptance-r3/**`、R2/旧验收目录或其他窗口报告目录。
  - 未执行任何 Git 写操作（`commit`/`add`/`reset`/`checkout`/`stash`）；未安装/升级依赖；未读取 `.env`、真实 API Key 或用户私人学习数据；未发起任何外部网络请求。
  - B5 复核仅使用独占端口段 `5520–5522` 的 `127.0.0.1` 回环 stub，结束时已确认 `PORTS_5520_5529_CLEAN`。
  - **本报告不自行宣布最终验收或发布通过**；最终整仓复验需由未参与开发的独立验收窗口在同一固定快照上复跑。

---

## 1. 逐项修复与验收探针对照

| 编号 / 探针 | 修前（R3 验收报告基线） | 修后（本轮实测） | 证据 |
|---|---|---|---|
| `R3-B4-UNLISTED-SUBJECTS` | **FAIL**：`decisions=[true,true,true,true,false], explicit=true`（表哥/邻居/堂姐/我表哥误授权） | **PASS**：`decisions=[false,false,false,false,false], explicit=true` | [fresh-r3-results.json](personal-agent-234-Antigravity-rework-r3/fresh-r3-results.json)、[r3-fresh.log](personal-agent-234-Antigravity-rework-r3/logs/r3-fresh.log) |
| `R3-B2-NEGATED-ALIAS` | **FAIL**：`negatedAlias=false, positiveDest=true, negatedAllowed=false, positiveAllowed=false` | **PASS**：`negatedAlias=false, positiveDest=true, negatedAllowed=false, positiveAllowed=true` | [fresh-r3-results.json](personal-agent-234-Antigravity-rework-r3/fresh-r3-results.json)、[r3-fresh.log](personal-agent-234-Antigravity-rework-r3/logs/r3-fresh.log) |
| `R3-B2-NEGATION-VARIANTS` | **FAIL**：5 变体中 4 个否定在先均 `posAllowed=false`；仅正向在先通过 | **PASS**：5 变体全部 `negAllowed=false, posAllowed=true` | [fresh-r3-results.json](personal-agent-234-Antigravity-rework-r3/fresh-r3-results.json)、`src/lib/agent/rework-r3.test.ts` |
| `R3-B3-LAST-PARA-NO-LEAK` / `R3-B3-PRE-NEGATED-READ` | PASS | **PASS**（不回归）：`leak0=false, leak3=false`；`leak=false, firstToolRejected=true` | [fresh-r3-results.json](personal-agent-234-Antigravity-rework-r3/fresh-r3-results.json) |
| `R2-AUDIT-*`（10 项审计复现） | PASS（10 / 10） | **PASS（10 / 10）**：含 `R2-AUDIT-B4-SPEECH-VARIANTS`、`R2-AUDIT-B2-NEGATION`、`R2-AUDIT-F4-MULTI-COURSE` 等 | [audit-confirm-results.json](personal-agent-234-Antigravity-rework-r3/audit-confirm-results.json)、[r2-audit-confirm.log](personal-agent-234-Antigravity-rework-r3/logs/r2-audit-confirm.log) |
| `R2-B4-EXTRA-REPORTED` 等 R2 扩展（7 项） | PASS（7 / 7） | **PASS（7 / 7）**：`reported=[false,false,false], explicit=true`；`R2-F1-F2-POSITIVE`、`R2-B2-POSITIVE` 保持 | [extra-adversarial-results.json](personal-agent-234-Antigravity-rework-r3/extra-adversarial-results.json)、[r2-extra.log](personal-agent-234-Antigravity-rework-r3/logs/r2-extra.log) |
| 原冻结独立对抗（18 项） | PASS（18 / 18） | **PASS（18 / 18）**：含 `ADV-E6`、`ADV-PLAN-MULTI-LEAK`、`ADV-UNSEEN-NL` 等 | [adversarial-results.json](personal-agent-234-Antigravity-rework-r3/adversarial-results.json)、[independent-adversarial.log](personal-agent-234-Antigravity-rework-r3/logs/independent-adversarial.log) |
| 阶段一独立回归（7 组） | PASS（77 / 77） | **PASS（77 / 77）**：probe 10、intent 8、context 9、scope 13、scope2 12、scope3 24、pdf 1 | [probes-summary.json](personal-agent-234-Antigravity-rework-r3/probes-summary.json)、`logs/phase1-*.log` |
| Codex 只读互审 8 条用例（`B4-1`–`B4-5`、`B2-1`–`B2-3`） | 未纳入测试 | **PASS**：全部固化于 `rework-r3.test.ts`（含端到端 `executeValidatedTool` 验证） | `src/lib/agent/rework-r3.test.ts`、[agent-tests.log](personal-agent-234-Antigravity-rework-r3/logs/agent-tests.log) |
| B5 `eval-mock` 24 题 | exit 0，24 / 24 | **exit 0，24 / 24**（`totalModelCalls=61`、`totalToolCalls=33`、`usageKnownCount=0`） | [eval-mock.json](personal-agent-234-Antigravity-rework-r3/eval-mock.json)、[eval-mock.log](personal-agent-234-Antigravity-rework-r3/logs/eval-mock.log) |
| B5 4 类门禁（无参/非法 URL/未知类别/`.md` 输出） | exit 2 | **全部 exit 2**，`hasSecretLeak=false` | [loopback-eval-summary.json](personal-agent-234-Antigravity-rework-r3/loopback-eval-summary.json)、`logs/eval-gate-*.log` |
| B5 回环快速路径（`127.0.0.1:5520`） | exit 0，无 OPTIONS | **exit 0**，1 个 POST / 0 个 OPTIONS，`firstOutputMsMedian=50ms`，`usage=10/2/12`（已知 1/1），`hasSecretLeak=false` | [eval-real-fast.json](personal-agent-234-Antigravity-rework-r3/eval-real-fast.json)、[stub-5520-requests.log](personal-agent-234-Antigravity-rework-r3/logs/stub-5520-requests.log) |
| B5 回环慢响应 6s（`127.0.0.1:5521`） | exit 1，无 5s 超时 | **exit 1**（`passed=1/2`，`P01-L2` 缺 inquiries），耗时 `20249ms`，2 个 POST / 0 个 OPTIONS，`firstOutputMsMedian=6028ms`，`usage=20/4/24`（已知 2/2），`hasSecretLeak=false` | [eval-real-slow6s.json](personal-agent-234-Antigravity-rework-r3/eval-real-slow6s.json)、[stub-5521-requests.log](personal-agent-234-Antigravity-rework-r3/logs/stub-5521-requests.log) |
| B5 回环英语路径（`127.0.0.1:5522`） | exit 1，EN1/EN2 有值 | **exit 1**（`passed=3/4`，`P01-EN3` 未创建 Coach 会话），5 个 POST / 0 个 OPTIONS，`usageKnownCount=4/5`，`total=60`，EN1 (`mc=1, 72ms, 10/2/12`) / EN2 (`mc=1, 11ms, 10/2/12`)，`hasSecretLeak=false` | [eval-real-english.json](personal-agent-234-Antigravity-rework-r3/eval-real-english.json)、[stub-5522-requests.log](personal-agent-234-Antigravity-rework-r3/logs/stub-5522-requests.log) |

**本轮开发中发现并立即修复的内部回归**：
1. 首次实现 `COACH_ACTION_RE` 时未排除前置含 `把`/`将` 的处置式，导致「把这段英文交给英语 Coach 精读」被误判为第三方主语（影响了 `P01-C4`/`EN3`/`EN4`/`P07`）；加上 `!/[把将]/.test(pre)` 交由处置式分支 A 统一校验主语后立即全部转绿。
2. `rework-r3.test.ts` 初稿中 `candidates` 使用了简写对象、`listNotes` 传入了裸字符串；按 `svelte-check` 提示改为真实 `ChatMessage` 与 `{ spaceId }` 过滤器后零错误零警告。

---

## 2. 命令精确结果

| 命令 | 退出码 | 精确结果 | 日志路径 |
|---|---:|---|---|
| `npm run check` | **0** | `svelte-check found 0 errors and 0 warnings` | [check.log](personal-agent-234-Antigravity-rework-r3/logs/check.log) |
| `npm test` | **1** | `Test Files 2 failed \| 178 passed (181)`，`Tests 2 failed \| 1656 passed (1658)`，`Errors 1 error`，`68.80s`。失败 2 处：① `scripts/build-dict.test.mjs:158`（`resisting weight or pressure` vs `weight or pressure`，属 ZCode 独占词典范围，`R3-COACH-HANDOFF.md` 亦记录同一失败，本窗口未触碰）；② `src/lib/agent/agent.test.ts:2775`（`A19` 在与 `check`/`build`/`loopback` 并行满载时 5000ms 超时，见下行单独复跑 22/22 通过）；另有并行窗口写盘导致的瞬时 `Unhandled Error: UNKNOWN: read` 1 处。 | [test.log](personal-agent-234-Antigravity-rework-r3/logs/test.log) |
| 单独复跑 `npx vitest run src/lib/agent/agent.test.ts` | **0** | `Test Files 1 passed (1)`，`Tests 22 passed (22)`，`3.89s`（确认 `A19` 非功能回归） | [agent-test-solo.log](personal-agent-234-Antigravity-rework-r3/logs/agent-test-solo.log) |
| 隔离 `npm run build -- --outDir $env:TEMP\lo-build-antigravity-r3` | **0** | `630 modules transformed`，`built in 44.17s`（`index-DL_w2tR0.js` 454.61 kB / gzip 156.70 kB）；完成后已清理临时目录，未写根目录 `dist/` | [build.log](personal-agent-234-Antigravity-rework-r3/logs/build.log) |
| Agent 专项 4 文件（`rework-r3` / `rework-r2` / `agent-phase234` / `agent`） | **0** | `Test Files 4 passed (4)`，`Tests 41 passed (41)`，`11.39s` | [agent-tests.log](personal-agent-234-Antigravity-rework-r3/logs/agent-tests.log) |
| `node .../run-probes-r3.mjs`（11 组独立与阶段一套件） | **0** | `r3-fresh` 5/5、`r2-audit-confirm` 10/10、`r2-extra` 7/7、`independent-adversarial` 18/18、`phase1-*` 77/77，全部 `exit=0` | [probes-summary.json](personal-agent-234-Antigravity-rework-r3/probes-summary.json) |
| `node .../run-b5-loopback.mjs`（`127.0.0.1:5520–5522`） | **0**（脚本） | `mock` 24/24（exit 0）；4 门禁全部 exit 2；`fast` exit 0；`slow6s` exit 1；`english` exit 1；全部 `hasSecretLeak=false`；`PORTS_5520_5529_CLEAN` | [loopback-eval-summary.json](personal-agent-234-Antigravity-rework-r3/loopback-eval-summary.json) |

---

## 3. 跨窗口接口与请求

- 交接文档：[docs/requests/personal-agent-234/R3-CORE-HANDOFF.md](../../requests/personal-agent-234/R3-CORE-HANDOFF.md)（内含 B4 结构化边界、B2/F2 子句规则，以及用户后续填妥授权后独立验收应执行的 `--mode=real` 命令与授权字段清单）。
- 已吸收 Codex [R3-COACH-HANDOFF.md](../../requests/personal-agent-234/R3-COACH-HANDOFF.md) 的 8 条只读互审建议（`B4-1`–`B4-5`、`B2-1`–`B2-3`）并全部通过。
- 无需改动 `types.ts`、`index.ts`、`contract.test.ts` 或任何 UI 文件。

---

## 4. 未完成项、风险与未验证项

1. **B5 真实远程大模型仍未验证**：本轮无外部模型授权，未访问任何外部端点、未使用真实 API Key；真实模型的任务完成率、工具选择准确率、教学质量与真实延迟/Token 消耗需在用户填写授权后由独立验收执行 `--mode=real`（命令已写入 `R3-CORE-HANDOFF.md`）。
2. **全量 `npm test` 并行冲突**：本轮全量 `npm test` 存在 ZCode 词典测试 `scripts/build-dict.test.mjs:158` 失败及并行满载下 `A19` 瞬时超时（单独复跑 22/22 通过）。待各并行窗口收口且工作树静止后，需由独立验收窗口在同一固定快照上重新跑全量 `npm test`。
3. **本窗口仅关闭了 B4 与 B2/F2 残留并复核了 B5 回环机制**；词典内容质量与覆盖率（F5）、F7 残留与契约守护分别由 ZCode 与 DeepSeek 负责，本报告不自行宣布整仓可合并或可发布。
