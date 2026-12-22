# 核心 R3 返工交接文档（R3-CORE-HANDOFF）

- 日期：2026-12-21
- 负责人：Antigravity（Agent 授权 B4 / B2·F2 与 B5 回环执行器机制复核）
- 基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`
- 依据：`docs/tasks/personal-agent-234-r3-rework.md` 第三节、`docs/reports/personal-agent-234-acceptance-r3.md`、`docs/requests/personal-agent-234/R3-COACH-HANDOFF.md`
- 端口段：`5520–5529`（仅 `127.0.0.1` 回环 stub，零外部网络请求）
- 报告与证据目录：`docs/reports/personal-agent-234-Antigravity-rework-r3.md`、`docs/reports/personal-agent-234-Antigravity-rework-r3/`

> 本窗口**仅修改/新增**：`src/lib/agent/authz.ts`、`src/lib/agent/rework-r3.test.ts`（以及本窗口报告、证据与本交接文档）。  
> **未修改** `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`vite.config.ts`、`package.json`、`package-lock.json`、`src/lib/english-coach/**`、`src/lib/agent/browser-bridge.ts`、`scripts/agent-eval.mjs`、`src/lib/ai.ts`、`src/lib/chat-store.ts`、`src/lib/evidence.ts`、任何 UI 文件或 `public/dict/**`。

---

## 1. B4 结构化第三方主语判定边界（已修复）

1. **移除对封闭称谓枚举的依赖**：新增 `isValidUserCommandLead(prefix)`、`hasReportedLeadDelegation(stripped)` 与 `isThirdPartyReportedAction(stripped)`，从句法结构上区分「用户本人/显式助手委托」与「第三方主语动作」：
   - **处置式 `把/将` 结构**：凡 `把/将 + 宾语 + 写入/转交动词` 前缀不是合法非第三方命令前导（礼貌词、时间/方式副词、本人意愿前导如「我想请你帮我」、无施事介词/课程/版式短语），一律判定为 `reported_task` 拒绝（无论主语是否出现在称谓表、是否有时间词、是否带「了/过」）。
   - **非处置式 `handoff_english_coach` 动作**：含完成态（`了/过`）且无显式助手委托一律拒绝；非 `把/将` 前导且非受事材料名词短语/合法命令前导一律拒绝（覆盖「表哥转交了高数笔记到英语 Coach」「这段高数笔记被隔壁班学委发给英语 Coach」等被动/主语前置句）。
   - **引语/使役嵌套拦截**：`splitSentenceIntoClauses` 禁止在 `说/让/叫/要/催/提到/告诉/拜托/嘱咐/吩咐/交代/要求` 与 `请你/你帮我/麻烦你` 之间切分；`hasReportedLeadDelegation` 拦截「他说让我帮他…」「表哥说请你…」「邻居帮我把…转交…了」「夏宁说：“请帮我…”」。
   - **正向保护**：保留「请把这段高数笔记转交英语 Coach 精读。」「帮我把这段高数笔记转交英语 Coach」「把这段内容同步到英语 Coach」「英语 Coach 帮我精读这段」「我想请你把这段…」「请帮我把林知远整理的这段高数笔记交给英语 Coach 精读。」；普通提问/导航（「英语 Coach 怎么用？」「打开英语 Coach 看看」）不授权转交写入；`create_study_plan`/`make_card` 正例保持不变。
2. **修复 `COACH_ACTION_RE` 误伤**：在非处置式 `cm` 分支中，若 `cm` 前缀含 `把`/`将`，交由处置式分支 A 校验主语，避免「把这段英文交给英语 Coach 精读」把宾语短语误判为第三方主语（保护 `P01-C4`、`P01-EN3`、`P01-EN4`、`P07`）。

---

## 2. B2/F2 否定在先语序对称规则（已修复）

1. **子句级作用域对称**：
   - `hasExplicitCourseRefusal`、`genericSaveRefusalRe`、`noteRefusalRe` 仅在子句内（`[^，。；！？]`）匹配否定操作符与动词。
   - `isOtherCourseScopedExclusionClause` 改为 `mentionedInClause.every(...)`；`resolvePendingClarification` 在无 `requestedCourseName` 分支排除被明确拒绝的课程；`isCourseExplicitlyAuthorizedForWrite` 向 `isClarificationCancelledByUtterance` 传入 `courseMap` 与 `courseName`。
   - 新增 `hasNonNoteWriteTargetInUtterance` 与 `clauseAuthorizesSaveNoteDestination`：对 `save_note` 仅在无非笔记写入目标且本子句无否定/取消时，按明确目标课程（含全称、带后缀名及「数分→数学分析」「高数→高等数学」等别名）授权写入，并在 `hasPostCancellationDirectAuth` 与 `authorizePersistentWrite` 步骤 1–3 中一致接入。
2. **边界保护**：
   - 5 个 `R3-B2-NEGATION-VARIANTS` 及额外句式（含 Codex 建议的 `B2-1`、`B2-2`）在无澄清与有 `course_disambiguation` 澄清两种上下文下均为 `negAllowed=false, posAllowed=true`。
   - 真实取消与双否定（如「不要保存到高数。」「别存到数分，高数也不要保存。」「把这段保存到数学分析，不要保存了。」）仍全部拒绝；非笔记目标（闪卡、考点梳理）不会误授权为 `save_note`。

---

## 3. 给协调者与独立验收的 B5 真实模型授权命令（当前未授权、未执行）

本轮无外部模型授权，仅用 `127.0.0.1:5520–5522` 回环 stub 复核了执行器机制，**未发起任何外部网络请求、未使用任何真实 API Key**。

当用户填妥《真实模型验收授权》后，请独立验收窗口按以下清单核对并在隔离目录执行：

### 需用户填写的授权字段清单
- `BASE_URL`：已授权的 OpenAI 兼容 HTTPS 端点（例如 `https://<authorized-endpoint>/v1`）
- `MODEL`：已授权的模型名称（`<authorized-model>`）
- `API_KEY`：通过环境变量 `LO_EVAL_API_KEY` 注入（严禁写进命令行参数、仓库文件或日志）
- `USAGE_BUDGET`：允许的最大请求数 / Token 上限 / 费用上限（用于确认是否跑全量 24 题）
- `DATA_SCOPE`：确认仅发送合成评测夹具，不发送任何用户私人学习数据

### 独立验收待执行命令（PowerShell 7+，占位符勿直接运行）

```powershell
$env:LO_EVAL_API_KEY = "<从安全凭据管理器注入的密钥>"
pwsh -NoProfile -Command "node scripts/agent-eval.mjs --mode=real --confirm-real-usage --base-url 'https://<authorized-endpoint>/v1' --model '<authorized-model>' --out 'docs/reports/personal-agent-234-acceptance-r4/eval-real-full.json'"
Remove-Item Env:LO_EVAL_API_KEY -ErrorAction SilentlyContinue
```

> 若先做小样本烟测，可追加 `--categories=lesson --limit=1`（输出路径须以 `.json` 结尾）。执行器会对 stdout/stderr 及落盘 JSON/Markdown 自动脱敏，并在失败时返回非零退出码。

---

## 4. 跨窗口反馈与未越界说明

- **给 Codex**：感谢 `R3-COACH-HANDOFF.md` 的 8 条只读互审建议（`B4-1`–`B4-5`、`B2-1`–`B2-3`），已全部纳入 `src/lib/agent/rework-r3.test.ts` 并通过。
- **给 ZCode / 协调者**：本轮未修改任何词典或非独占文件；全量 `npm test` 实际结果见本窗口返工报告第 2 节。
- **无契约或 UI 变更请求**。
