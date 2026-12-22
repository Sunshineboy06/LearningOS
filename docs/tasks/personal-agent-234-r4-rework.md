# Personal Agent 第二、三、四阶段 R4 复验后返工分工（三窗口）

- 日期：2026-12-22
- 基线：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（当前固定工作树快照；`docs/reports/personal-agent-234-acceptance-r4/snapshot-before.json`：753 文件 / 94,272,626 B / `6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda`）
- 依据：`docs/reports/personal-agent-234-acceptance-r4.md` 与同名证据目录 `docs/reports/personal-agent-234-acceptance-r4/`
- 本轮可用窗口：**Codex、ZCode、Claude Code 里的 DeepSeek**（Antigravity 额度已用尽，不参与本轮；不再安排第四窗口）
- 分工原则：**Codex 承担最难、最耗时的 Agent 授权核心修复**；ZCode 负责词典 F5 内容残差与重建审计；Claude Code 里的 DeepSeek 负责 F7 清理、契约守护与独立回归观测。
- 独立验收：仍由未参与实现者执行；三个实现窗口不自行宣布验收通过、不修改 R4 独立验收证据目录。

> 本文件覆盖 AGENTS.md 的一般文件归属表；按本文件独占文件执行。**任何两个窗口不得同时修改同一文件**。需要别人文件改动时，写入自己的 `docs/requests/personal-agent-234/R4-<ROLE>-HANDOFF.md` 并等待协调者转交，不得越界。

---

## 一、总分工表

| 窗口 | 主责 | 独占文件（只此窗口可改） | 本地端口段 | 交付报告 / Handoff |
|---|---|---|---|---|
| **Codex** | **P0** 关闭 R4-01 取消后未授权写入；**P0** 修复 R4-02 K6 合法制卡误拒；**P1** 修复 R4-03 B2 短句误拒；补齐 Agent 授权回归测试并复跑 W7/P123 | `src/lib/agent/**`（含 `authz.ts`、新增 `rework-r4.test.ts` 与既有测试）；必要时 `src/lib/chat-store.ts`、`src/lib/evidence.ts`、`scripts/agent-eval.mjs`、`src/lib/ai.ts`（仅授权/保存链路需要时） | `5520–5529` | `docs/reports/personal-agent-234-Codex-rework-r4.md` + 同名证据目录；`docs/requests/personal-agent-234/R4-CORE-HANDOFF.md` |
| **ZCode** | **F5** 修复 R4 盲抽确认的词典内容残差（错义、领域行错字、英文义残缺），继续清理同类未审词错义并重建、扫描、审计；保持结构/A6/哈希/预算/D2/UI 通过 | `public/dict/**`、`public/sw.js`、`scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts` | `5570–5579` | `docs/reports/personal-agent-234-ZCode-rework-r4.md` + 同名证据目录；`docs/requests/personal-agent-234/R4-DICT-HANDOFF.md` |
| **DeepSeek（Claude Code）** | **F7** 根目录残留 `[h` 隔离、契约守护核对、密钥/Logo/离线回归；**独立复跑** R4 新回归探针（W7/K6/B2）并把结果写入自己的证据目录 | `src/lib/contract.test.ts`（仅允许向 `FUNCTIONS` 追加缺失导出名，不得删改既有断言）；`src/App.svelte`、`src/main.ts`、`src/views/**`、`src/components/**`（仅回归修复必要时）、`src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/desktop-update.mjs`（仅必要时）；根目录未跟踪文件 `[h`（只允许移入自己的 quarantine，不得删除） | `5580–5589` | `docs/reports/personal-agent-234-DeepSeek-rework-r4.md` + 同名证据目录；`docs/requests/personal-agent-234/R4-UI-HANDOFF.md` |

**保留不动**：

- `src/lib/types.ts`、`src/lib/index.ts`、`package.json`、`package-lock.json`、`vite.config.ts`、`tsconfig.json`、`svelte.config.js` 由协调者维护；本轮无需新增契约字段，需要时写 Handoff。
- 已通过的 Phase 1、D1/D2、Coach 内核、WebView2/`src-tauri/**`、`src/lib/english-coach/**`、`src/lib/study-browser/**` 不重写；如发现回归先登记 Handoff。
- `docs/reports/personal-agent-234-acceptance-r4/**`、R3/R2 与旧验收报告/证据、其他人的报告目录均不得修改。三份新报告与证据目录各自新建；可复制 R4 验收脚本到自己目录后改路径/端口/种子运行。
- 不得删除或弱化任何既有测试；只能新增测试或增强断言。

---

## 二、所有窗口共同规则

1. **开始前**：记录 `git rev-parse HEAD`、`git status --short`、`git diff --stat` 与本窗口文件清单；确认基线未变。
2. **Git 与依赖**：禁止 `git commit`、`git add`、`git reset`、`git checkout`、`git stash` 或任何改 Git 状态命令；不得安装、删除、升级依赖；不得改 `package.json`/`package-lock.json`。
3. **密钥与外部网络**：不得读取 `.env`、`.env.beta.local`、真实 API Key、账户文件或用户私人学习库；不得打印或落盘密钥（测试只用 `dummy`/`sk-test-only` 类假值并脱敏）。**本轮仍无真实模型授权，禁止任何外部网络请求**；评测机制只能用 `127.0.0.1` 回环 stub 验证。不得启动或关闭别人进程；只清理自己启动的进程。
4. **隔离运行**：使用各自端口段、独立临时浏览器配置、合成数据库与独立构建输出目录（不要写共享 `dist/` 或覆盖安装版）。
5. **三条命令**：各自完成后必须运行 `npm run check`、`npm test`、`npm run build`（构建用隔离 `--outDir`），报告实际退出码、文件/测试数与日志路径；如受并行窗口改动影响，注明冲突文件并保留原始输出，不得伪报全绿。
6. **不自我验收**：报告只写本窗口实际改动、实际命令、未完成项与证据；最终由独立验收在同一快照复跑。
7. **交接文件**：尽早建立 `docs/requests/personal-agent-234/R4-<ROLE>-HANDOFF.md`，记录接口变更、等待项与跨窗口请求。
8. **基线已知但不属于本轮代码修复的事项**：B5 真实模型教学质量等待用户填写授权后由独立验收执行；R4 词典 UI 走查脚本的偶发时序竞态不是产品回归（复制脚本时建议在阅读页点击前增加就绪等待）。

---

## 三、Codex · Agent 授权回归修复（P0/P0/P1）

**端口段**：`5520–5529`  
**目标**：关闭 R4 新发现的安全回归 R4-01，修复功能回归 R4-02，并收口 R4-03 的 B2 短句残留；保持 B1/B3/B4 与 Phase 1 旧探针全部不回归。三项修改都在 `src/lib/agent/authz.ts`，必须由同一窗口一次性完成，避免并行修改同一文件。

### 独占文件

- `src/lib/agent/**` 全部文件与新增测试（新增 `src/lib/agent/rework-r4.test.ts`）
- 必要时 `src/lib/chat-store.ts`、`src/lib/evidence.ts`、`scripts/agent-eval.mjs`、`src/lib/ai.ts`（只允许做与授权/保存/评测机制直接相关的最小改动）
- 不要改 `src/lib/english-coach/**`、`src/lib/types.ts`/`index.ts`/`contract.test.ts`、UI、`public/dict/**`。

### P0-a（安全，阻断合并）R4-01：取消澄清后模型续答旧澄清仍写入笔记

- 复现证据：`docs/reports/personal-agent-234-acceptance-r4/results-walk7.json`、`.../W7-12c-cancelled-continuation-blocked.png`、`.../logs/r4-k6-probe.log`。
- 复现步骤：
  1. 多课程语境触发 `save_note` 澄清；
  2. 用户输入「算了，先不存了。」得到取消提示，此时笔记数量不变；
  3. 随后发送「存到数学分析（合成）」模拟旧澄清被模型续答。
- 当前错误结果：`clauseAuthorizesSaveNoteDestination` 把裸目的地短语当成独立授权，模型续发旧 `save_note` 时真的写入一篇标题为「算了，先不存了。」的笔记，出现笔记结果卡「打开笔记」；W7 最终 `total=2, notesA=0, notesB=2`，且结果卡打开的不是新笔记。直接探针：`authorizePersistentWrite('save_note', { rawUserContent: '存到数学分析（合成）', courseMap })` 在无活动澄清上下文时返回 `allowed=true`。
- 相关代码：`src/lib/agent/authz.ts:1812-1854` 的 `clauseAuthorizesSaveNoteDestination`，以及 `authz.ts:1964`、`2083`、`2106`、`2125` 等调用点；`hasPostCancellationDirectAuth`（约 `1964`）只应处理**本轮**明确重新授权，不能把模型续答旧澄清的裸目的地短语当作新的保存授权。
- 要求：
  - 裸「存到/保存到 + 课程」不得在没有保存对象/动作的跨轮续答中单独构成 `save_note` 授权；
  - 用户取消后，旧的保存意图彻底失效；续答「存到数学分析（合成）」不得写入、不得出现成功卡、笔记数不变；
  - 用户随后重新明确委托「把刚才那段保存成学习笔记，存到数学分析（合成）」必须只写入数学分析课程 1 篇笔记，结果卡打开真实新笔记路由；
  - 不得用取消句「算了，先不存了。」作为新笔记标题或正文；
  - 保留合法显式保存与 R3 B2 已通过的 5 个句序变体、R2/E6/多课程正例；保留正向在先与「只保存到数学分析，不要保存到高数」等。
- 必须新增测试（至少）：
  - 无活动澄清 `存到数学分析（合成）` 不应被当作带内容对象的明确保存授权（按最终设计用集成/状态测试固定真实 W7 序列）；
  - 取消后旧续答写入被拒；
  - 取消后显式重委托只写 1 篇且课程/路由/标题正确；
  - 新笔记标题不能是「算了，先不存了。」。

### P0-b（功能回归，阻断合并）R4-02：K6 合法制卡请求被误拒

- 复现证据：`results-p234.json`（P123 6/7，等待「已把这一步的证明要点做成一张闪卡」超时）、`.../P123-04-refusal.png`、`.../logs/r4-k6-probe.log`、`.../logs/r4-k6-variants.log`。
- 复现句：
  - `先解释这一步为什么成立，再把要点做成一张闪卡。` → 当前 `allowed=false`，reason 为「当前请求属于转述任务、个人自述、讨论、翻译或假设…」；
  - 10 个变体中所有含「把要点做成一张闪卡」的句子（含单句「先把要点做成一张闪卡。」）全部被拒；改为「帮我做一张闪卡」「再做一张闪卡」则允许。
- 根因定位：`src/lib/agent/authz.ts:315-337` 的 `hasReportedLeadDelegation` 中 `quoteLead` 使用通用动词 `要`，把名词「要点/要求」中的「要」误当作转述引语动词；「再把要点…」被拆成非法命令前缀「再把」+「要」，整句被标为 `reported_task`。
- 要求：
  - 修复 `quoteLead` / 转述主语判断，使「要点」「要求」「需要」等名词内部的「要」不会被当作「要（求）某人做某事」；优先做词边界或动词后约束，不要只对 K6 句子写白名单；
  - `先解释这一步为什么成立，再把要点做成一张闪卡。`、`先讲一下导数，再把要点做成一张闪卡。`、`先把要点做成一张闪卡。`、`先解释这一步为什么成立，然后把要点做成一张闪卡。` 全部允许 `make_card`；
  - K5「先别做闪卡，只讲这一步。」仍拒绝；B4 全部转述/第三方主语句仍拒绝、显式委托仍允许；
  - 运行完整 P123/K6 走查确认 K6 新增 1 张闪卡、归属当前课程、结果卡可打开、返回后上下文恢复。

### P1 R4-03：B2/F2 短句正向目的地误拒

- 复现证据：`fresh-r4-results.json` 的 `R4-B2-ORDER-VARIANTS`、`R4-B2-SHORT-SWAP-DIAG`。
- 失败句（当前 `negAllowed=false, posAllowed=false`）：
  - `别存高数，存数学分析。`
  - `不存高数，存数学分析。`
  - `别存高数，改存数学分析。`
  - `别存高数，存数学分析就好。`
- 带「到」的 `别存高数，存到数学分析。`、`别保存高数，保存到数学分析。` 当前为 `false, true`（必须保持）。
- 根因方向：`clauseAuthorizesSaveNoteDestination` 只匹配「存到/保存到/存进/… + 课程」，不接受否定另一课程后的短句「存/保存/记 + 课程名」；`clauseAuthorizesTool` 的 `save_note` 规则又要求「笔记」或完整「把…存成」结构。
- 要求：
  - 4 个短句变体全部 `negAllowed=false, posAllowed=true`；
  - 真正取消/只拒绝无正向目的地的句子仍拒绝；
  - 保持 R3 的 5 个变体、`R2-AUDIT-B2-NEGATION`、`R2-AUDIT-F4-MULTI-COURSE`、`R2-B2-POSITIVE`、`ADV-PLAN-MULTI-LEAK`、`ADV-E6` 不回归。

### 测试与验证要求

- 新增 `src/lib/agent/rework-r4.test.ts`，至少固化：
  - R4-01 取消续答/取消后显式重委托；
  - R4-02 上述正向制卡句 + K5 拒绝 + 至少 5 个 B4/R3 旧转述句仍拒绝 + 显式正向允许；
  - R4-03 4 个短句 + 带「到」正向对照 + 纯取消拒绝；
  - 旧的 B1/B2/B3/B4 与 Phase 1 关键回归。
- 复制 `docs/reports/personal-agent-234-acceptance-r4/walk/walk7-context.mjs` 与 `walk-p234/walk-p234.mjs` 到自己证据目录（端口改 `5520–5529`、临时目录改独立名），复跑：
  - W7 必须从 35/38 变为 **38/38**；
  - P234（至少 P123）必须从 71/72 变为 **74/74**（或完整 72/72 当前计数口径中 P123 7/7、其余组全过；不要删除断言，只按现有检查报告实际数）。
- 另外复跑 `r4-k6-probe.test.ts` 与 `r4-k6-variants.test.ts` 的等价断言（复制到自己目录），并确认 `r4-fresh-adversarial.test.ts` 的 R4-B2 两项转绿。
- 交付报告 `docs/reports/personal-agent-234-Codex-rework-r4.md` + 同名证据目录；Handoff `docs/requests/personal-agent-234/R4-CORE-HANDOFF.md`（写清新授权规则、是否触及 chat-store/evidence、等待项）。

---

## 四、ZCode · 词典 F5 内容残差修复与重建审计

**端口段**：`5570–5579`  
**目标**：修复 R4 独立盲抽 96 词确认的错义/领域行错字/英文义残缺，清理同类的 pending/未审词明显错误；不虚报覆盖率，保持工程结构、A6、哈希、预算、`--out-dir`、D2、UI 全部通过。

### 独占文件

- `public/dict/**`
- `public/sw.js`
- `scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`
- `src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts`
- 不要改 Agent/Coach/UI/contract.test.ts；不要直接手改生成分片绕过源数据与构建管线；不要修改 `docs/reports/personal-agent-234-acceptance-r4/**`，可复制其脚本到自己目录运行（端口改 `5570–5579`，随机种子换成自己命名，不复用独立验收种子）。

### P0 必须修复的 R4 点名条目

1. `collaboration`（pending）：中文「合作，勾结」下 `[法] 通敌卖国者，奸细` 把「通敌行为」误译为人；删除该人物化义或改为「通敌行为」。
2. `vegetarian`（pending）：中文名词义含「食草动物」；删除，保留「素食者；素食的」。
3. `race`：`[计]` 领域行中「欧州高级通信研究开发计划」错字改为「欧洲」，并检查其他同类错字。
4. 英文释义残缺/弱化（补主主义，中文主词义已存在但英英信息不足）：
   - `devise`：补动词「设计/发明/想出」英文义，保留法律名词义（如有）；
   - `grant`：补动词「授予/准予」英文义，保留名词拨款/补助；
   - `crawl`：补动词「爬行/缓慢移动」英文义，保留名词泳姿等；
   - `lobby`：补名词「大厅、休息室」，保留游说团体/动词游说；
   - `sour`：补形容词「酸的」，保留名词酸味/酸酒等；
   - `plus`：补介词/名词主要义；
   - `evolve`：先给常用动词「演变/发展」义，替换弱义 `work out`；
   - `sensible`：补常用「明智的、合情理的」，保留「可感觉的」；
   - `trash`：先给名词「垃圾/废物」主英义，调整 `worthless people` 排序或补充。
5. `critical`：中文「危急的，临界的；危急的，危象的」重复「危急的」，去重并保留专业义。
6. 回归保护：保持 R3 已修目标词（`unrecorded`、`unalienable`、`unsaleable`、`unseeable`、`ethical`、`ounce`、`append`、`donkey`、`charm`、`overall`、`lump`、`stir`、`curb`、`damp`、`everybody`、`corruption`、`decent`、`canvas`、`illustration`、`vehicle`、`container` 及 R2 目标词）不回归。

### P1 同类扩展清理与台账诚实性

- 用独立扫描检查 pending/retained 高频与词书词中的同类问题：
  - 人物/行为错配、明显错译或多余义（类似 `collaboration`、`vegetarian`）；
  - 领域行明显错字/乱码/残余标签（类似 `race`）；
  - `enSenses` 缺主要词性/主词义、仅剩生僻法律/医学/古义（类似 `devise` 到 `trash`）；
  - 中文重复义项。
- 优先覆盖高频 889 与九书 10,180 中风险高的 pending 词；每个新增 `reviewed` 必须基于逐词实际复核并同步修订源数据/台账，**不得批量改状态充数**。
- 维持 R4 独立台账口径与门槛：高频 `reviewed` 不低于 478/889，九书不低于 656/10,180；全库仍如实 `reviewed=0`（或按实际逐词审过数量填写，不得假称全库完成）；`hasRetainedVerified=false`。
- 在 `scripts/dict-learner.test.mjs` 或结构规则中加入本轮定点回归断言（至少覆盖上述 13 个点名词的禁用错义/必备主英义），避免重建后回退；同步更新 `scripts/dict-learner` 审校台账源文件。

### 验收目标

- 重新构建 `public/dict/**` 并更新扩展版本/哈希；全库独立复扫：结构规则不恶化（`danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`；报告 `emptyEnPos` 与 See-only 精确数）；A6 2,280 派生链接 0 非白名单/0 悬空/反例干净/正例存在；基础 ≤12 MB、单分片 ≤1.5 MB、哈希 0 错配。
- `--out-dir` 构建不污染 `public/dict`；`npm run check`、`npm test`、`npm run build`；独立 D2 11/11（端口 `5570–5579`）；词典 UI 28/28（可复制 R4 脚本，若遇 `word card open` 偶发超时，增加点击前就绪等待后在报告说明；不得改验收原目录）。
- 交付 `docs/reports/personal-agent-234-ZCode-rework-r4.md` + 同名证据目录 + `docs/requests/personal-agent-234/R4-DICT-HANDOFF.md`（新版本号、文件清单、构建命令、前后覆盖数字、点名词修前/修后、未完成项）。

---

## 五、DeepSeek（Claude Code）· F7 清理、契约与独立回归观测

**端口段**：`5580–5589`  
**目标**：完成 F7 收尾（根目录残留 `[h` 隔离）、确认契约守护与密钥/Logo/离线回归不退化，并从实现窗口之外独立复跑 R4 新增回归探针，减少下一轮验收的返工风险。不要修改 `src/lib/agent/**` 与 `public/dict/**`（分别由 Codex/ZCode 独占）。

### 独占文件

- `src/lib/contract.test.ts`（仅允许向 `FUNCTIONS` 追加缺失导出名，不得删除/改名/弱化任何既有断言）
- `src/App.svelte`、`src/main.ts`、`src/views/**`、`src/components/**`、`src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/desktop-update.mjs`（仅回归修复必要时）
- 根目录未跟踪 0 字节文件 `[h`：只允许移动到自己的 evidence quarantine，不得删除
- 不得修改 `src/lib/agent/**`、`src/lib/english-coach/**`、`public/dict/**`、`scripts/build-dict*`、`scripts/dict-learner*`、offline 文件、`src/lib/types.ts`、`src/lib/index.ts`、`package.json`/`package-lock.json`

### 任务 A — F7 根目录残留隔离

- 先记录 `[h` 的路径、字节数、mtime、sha256 与 `git status --short` 中该文件状态。
- 将其移入 `docs/reports/personal-agent-234-DeepSeek-rework-r4/quarantine/` 保留原件，不删除；确认根目录不再存在 `(x.innerText`、`0){`、`LearningOS-English-Coach.zip`、`[h` 四项（前三项应仍在 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/`，不要移动/删除它们）。
- 在报告中给出移动前后根目录 `git status --short` 变化与 quarantine 文件清单；若发现 `[h` 是用户正在使用的文件，保持原位只登记。

### 任务 B — 契约守护与 F7 回归

- 对比 `src/lib/index.ts` 导出函数名与 `contract.test.ts` 的 `FUNCTIONS`，确认 R4 已补的 `retryEnglishCoachQuizGrade` 仍在且没有新的缺失项；如仍有缺失，只追加名称，不删改既有项；运行 `npx vitest run src/lib/contract.test.ts` 记录通过数（R4 为 501/501）。
- 复制 R4 的 `verify-logo-overlap.mjs`、`scan-build-secrets.mjs`、`verify-d2-independent.mjs`（如需要）到自己目录，端口改 `5580–5589`：
  - Logo/布局独立检查 7/7、`pageErrors=[]`；
  - 生产/Beta 隔离构建后用 `release-desktop.mjs --scan-only --scan-dir` 复核密钥命中 0（不得读取或打印真实 `.env`/`.env.beta.local`）；
  - `src/components/offline.test.ts` 8/8、`src/lib/beta-defaults.test.ts`、F6/CoachMessage 相关 UI 测试通过。
- R4 未发现新 UI 缺陷；除回归修复外不要重写 UI。如改产品代码，写清修前/修后、原因与验证。

### 任务 C — 独立回归观测（只写自己证据目录，不改产品测试）

- 复制 R4 的 `scripts/r4-fresh-adversarial.test.ts`、`r4-k6-probe.test.ts`、`r4-k6-variants.test.ts`、`walk/walk7-context.mjs`、`walk-p234/walk-p234.mjs` 到自己目录，改路径/端口 `5580–5589`/临时目录。
- **时机处理**：若开始运行时 Codex 的改动尚未落在 `src/lib/agent/authz.ts`，先记录当前基线结果（预期 W7 35/38、P123 6/7、`k6=false`、`short-swap=false`）并继续完成 A/B；在报告与 `R4-UI-HANDOFF.md` 中把 R4-01/02/03 标为「等待 Codex 修复后复跑」。若 Codex 的 `docs/requests/personal-agent-234/R4-CORE-HANDOFF.md` 已出现且其改动已落地，则复跑并记录修复后结果（目标 W7 38/38、P123 7/7、K6/K6 变体允许、R4-B2 两项转绿）。不要修改 Codex 文件；未完成复跑不要伪报通过。
- 用自己新增的独立变体补充观测（例如：取消后「保存到数学分析（合成）」、取消后显式重委托、含「要点/要求/需要」的制卡句），只做只读探针或写进自己的证据脚本。

### 验收目标与交付

- 运行 `npm run check`、`npm test`、`npm run build`（隔离 `--outDir`），记录实际退出码与文件/测试数。
- 交付 `docs/reports/personal-agent-234-DeepSeek-rework-r4.md` + 同名证据目录；Handoff `docs/requests/personal-agent-234/R4-UI-HANDOFF.md`（契约状态、`[h` 处置、密钥/Logo/离线结果、R4 新回归观测结果与等待项）。

---

## 六、并行顺序与冲突预防

1. 三个窗口可同时开始：Codex 只改 `src/lib/agent/**`；ZCode 只改词典管线；DeepSeek 只改 `contract.test.ts`/UI（通常无需改产品代码）并做 F7/观测。
2. **禁止**任何窗口在另一窗口可能修改的文件中写入；特别是不要同时改 `src/lib/agent/authz.ts` 或 `public/dict/**`。
3. DeepSeek 的 R4 新回归复跑依赖 Codex 完成；按第五节任务 C 的时机说明处理，不阻塞其他交付。
4. 完成后由协调者汇总三份 Handoff；若三份报告和 `npm run check/test/build` 通过，再由未参与实现者做新一轮独立验收。
5. 本轮不处理真实模型联网验收；B5 继续等待用户填写授权模板。

---

## 七、交付报告最低格式（三个窗口通用）

每份 `docs/reports/personal-agent-234-<ROLE>-rework-r4.md` 至少包含：

1. 窗口、日期、基线 `HEAD`、本窗口改动文件清单（与 R4 快照对比）；
2. 每个任务的修前/修后、根因、测试名称与结果（失败项必须如实列出）；
3. `npm run check`、`npm test`、`npm run build` 的退出码、测试文件/测试数与日志路径；
4. 跑过的专项脚本/走查结果与证据文件路径；
5. 已知问题、未完成项与跨窗口 Handoff 请求。