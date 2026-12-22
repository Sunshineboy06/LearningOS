# Personal Agent 第二、三、四阶段 R3 复验后返工分工

- 日期：2026-12-21
- 基线：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（当前固定工作树快照；`snapshot-before.json` 749 文件 / 94,153,117 B / `ac5d26c4…`）
- 依据：`docs/reports/personal-agent-234-acceptance-r3.md` 与同名证据目录 `docs/reports/personal-agent-234-acceptance-r3/`
- 已就位窗口：**Antigravity、Codex、ZCode、Claude Code 里的 DeepSeek**
- 独立验收：仍由未参与实现者执行；四个实现窗口不自行宣布验收通过、不修改独立验收证据

> 本文件覆盖 AGENTS.md 的一般文件归属表；按本文件独占文件执行。**任何两个窗口不得同时修改同一文件**。需要别人文件改动时，写入自己的 `R3-<ROLE>-HANDOFF.md` 并等待协调者转交，不得越界。

---

## 一、总分工表

| 窗口 | 主责 | 独占文件（只此窗口可改） | 本地端口段 | 交付报告 |
|---|---|---|---|---|
| **Antigravity** | Agent 授权：关闭 B4 未枚举第三方主语绕过；修复 B2/F2 语序误拒；复核 B5 执行器机制（不联网） | `src/lib/agent/**`（`authz.ts`、`agent-phase234.test.ts`、新增 `rework-r3.test.ts` 等）、`src/lib/chat-store.ts`、`src/lib/evidence.ts`、`scripts/agent-eval.mjs`、`src/lib/ai.ts`（仅在必要时） | `5520–5529` | `docs/reports/personal-agent-234-Antigravity-rework-r3.md` + 同名证据目录 |
| **Codex** | Coach 范围与待判回归加固：新增独立变体测试；如复现缺陷，在 `english-coach/**` 内修复 | `src/lib/english-coach/**`、`src/lib/english-coach.test.ts`（新增 `rework-r3.test.ts`） | `5510–5519` | `docs/reports/personal-agent-234-Codex-rework-r3.md` + 同名证据目录 |
| **ZCode** | 词典 F5 内容、结构与审校覆盖：清零 4 条 `a ` 残缺英释与本轮盲抽错误，提升高频/词书覆盖，保持结构/A6/预算/D2 通过 | `public/dict/**`、`public/sw.js`、`scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts` | `5570–5579` | `docs/reports/personal-agent-234-ZCode-rework-r3.md` + 同名证据目录 |
| **DeepSeek（Claude Code）** | 工程收尾与 UI 守卫：补齐契约导出守护；隔离根目录残留；复跑 UI/密钥/D2 相关回归 | `src/lib/contract.test.ts`（仅允许追加守护函数名，已预批准）、`src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`、`src/views/EnglishView.svelte`、`src/components/english/coach/**`、`src/components/agent/**`、`src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/release-desktop.mjs`、根目录三个未跟踪残留（仅移入隔离目录，不删除） | `5580–5589` | `docs/reports/personal-agent-234-DeepSeek-rework-r3.md` + 同名证据目录 |

**保留不动**：

- `src/lib/types.ts`、`src/lib/index.ts`、`package.json`、`package-lock.json`、`vite.config.ts` 仍由协调者维护；本轮 R3 无需新增契约字段。需要变更时写入 Handoff，不要自行修改。
- 已通过的浏览器/桌面核心（`src-tauri/**`、`src/lib/study-browser/**`、`scripts/study-browser-*`）不再重写；如发现回归，先登记 Handoff。
- `docs/reports/personal-agent-234-acceptance-r3/**`、R2 与旧验收报告/证据、其他人的报告目录均不得修改。四份新报告与证据写进各自新建目录；可复制 R3 验收脚本到自己目录并改路径/端口后运行。
- 不得删除或弱化任何既有测试；只能新增测试或增强断言。

---

## 二、所有窗口共同规则

1. **开始前**：记录 `git rev-parse HEAD`、`git status --short`、`git diff --stat` 与本窗口文件清单；确认基线未变。
2. **Git 与依赖**：禁止 `git commit`、`git add`、`git reset`、`git checkout`、`git stash` 或任何改 Git 状态命令；不得安装、删除、升级依赖；不得改 `package.json`/`package-lock.json`。
3. **密钥与外部网络**：不得读取 `.env`、`.env.beta.local`、真实 API Key、账户文件或用户私人学习库；不得打印或落盘密钥（测试只用 `dummy`/`sk-test-only` 类假值并脱敏）。**本轮仍无真实模型授权，禁止任何外部网络请求**；评测机制只能用 `127.0.0.1` 回环 stub 验证。不得启动或关闭别人进程；只清理自己启动的进程。
4. **隔离运行**：使用各自端口段、独立临时浏览器配置、合成数据库与独立构建输出目录（不要写共享 `dist/` 或覆盖安装版）。
5. **三条命令**：各自完成后必须运行 `npm run check`、`npm test`、`npm run build`（构建用隔离 `--outDir`），报告实际退出码、文件/测试数与日志路径；如受并行窗口改动影响，注明冲突文件并保留原始输出，不得伪报全绿。
6. **不自我验收**：报告只写本窗口实际改动、实际命令、未完成项与证据；最终由独立验收在同一快照复跑。
7. **交接文件**：尽早建立 `docs/requests/personal-agent-234/R3-<ROLE>-HANDOFF.md`，记录接口变更、等待项与跨窗口请求。
8. **基线已知但不属于本轮代码修复的事项**：B5 真实模型教学质量等待用户填写授权后由独立验收执行；Codex 返工阶段代理隔离事故与 ZCode 上轮越界修改 `DeepSeek-C` 证据 JSON 由协调者裁决，本轮各自不得再越界。

---

## 三、Antigravity · Agent 授权（B4、B2/F2）与 B5 机制复核

**端口段**：`5520–5529`  
**目标**：关闭 R3 唯一合并阻断 **B4**，修复 **B2/F2** 语序相关合法写入误拒；确保 B5 执行器修复不回退，但不发起真实外网请求。

### 独占文件

- `src/lib/agent/**` 全部文件与新增测试（新增 `src/lib/agent/rework-r3.test.ts`）
- `src/lib/chat-store.ts`、`src/lib/evidence.ts`
- `scripts/agent-eval.mjs`（仅在复核发现执行器缺陷时）
- `src/lib/ai.ts`（仅 B5 评测直连必要时；不得改变正常应用 `/local-ai`、CORS 代理与网关行为）
- 不要改 `src/lib/english-coach/**`、`src/lib/types.ts`/`index.ts`/`contract.test.ts`、UI、`public/dict/**`。

### P0 阻断合并 — B4 未枚举第三方主语转述授权

- R3 复现（`R3-B4-UNLISTED-SUBJECTS`，见 `docs/reports/personal-agent-234-acceptance-r3/scripts/r3-fresh-adversarial.test.ts`）：
  - 「表哥把高数笔记转交英语 Coach 了」→ 当前 `allowed=true`
  - 「邻居把高数笔记发到英语 Coach 了」→ `allowed=true`
  - 「堂姐把高数笔记交给英语 Coach 了」→ `allowed=true`
  - 「我表哥把高数笔记转交英语 Coach 了」→ `allowed=true`
  - 「老王把高数笔记转交英语 Coach」→ 当前 `allowed=false`
  - 显式「请把这段高数笔记转交英语 Coach 精读。」→ 当前 `allowed=true`（必须保持）
- 根因：`src/lib/agent/authz.ts:275-305` 的 `THIRD_PARTY_SUBJECT_SRC` 是封闭称谓枚举，`REPORTED_TASK_RE` 第 4 分支依赖枚举主语、第 5 分支依赖时间词；未枚举主语且无时间词时全部落空。
- 要求做**结构化修复**，不是继续把“表哥/堂姐/邻居”加进枚举：
  - 明确区分“用户本人/显式助手委托”与“第三方主语动作”；
  - 对 `handoff_english_coach` 的转交动宾结构（把/将 + 笔记/材料 + 转交/交给/发到/发给/送到/传到/导入/同步到 + 英语 Coach），凡主语是第三方（任意称谓、姓名、亲属、邻居、同学、老师等，无论是否有时间词、是否有“了/过”）且没有真正显式委托，一律拒绝；
  - 保留真正显式委托（如「请把这段高数笔记转交英语 Coach 精读」「帮我把这段高数笔记转交英语 Coach」）以及既有正例；「他说让我帮他…」不得被当成显式委托；
  - 不要误伤普通向英语 Coach 提问/打开页面等非转交任务。
- 必须新增测试（至少全部覆盖）：
  - 上述 5 句 + 显式句；
  - R2 既有变体：「小明昨天把高数笔记转交英语 Coach 了」「我哥昨天把高数笔记发到英语 Coach 了」「室友昨天把高数笔记转交英语 Coach」（无“了”）「他说让我帮他把高数笔记转交英语 Coach」「高数笔记已经转交英语 Coach 了」全部拒绝；
  - 显式委托保留允许；`R2-B4-EXTRA-REPORTED`、`R2-AUDIT-B4-SPEECH-VARIANTS`、原冻结 `ADV-UNSEEN-NL` 不回归。

### P1 功能回归 — B2/F2 同句“否定在先”误拒合法正向目的地

- R3 复现（`R3-B2-NEGATED-ALIAS`、`R3-B2-NEGATION-VARIANTS`）：
  - 「别在数学分析课上存，帮我存到高数。」→ `negAllowed=false, posAllowed=false`（应为 `false, true`）
  - 「不要保存在数学分析课上，帮我保存到高数。」→ `false, false`
  - 「把这段保存到高数，不要在数学分析课上存。」→ `false, true`（当前通过）
  - 「别在数分课上存，帮我存到高数。」→ `false, false`
  - 「把这段保存到高数，不要在数分课上存。」→ `false, true`（当前通过）
- 根因方向：`isCourseExplicitlyAuthorizedForWrite`（`authz.ts:1162-1195`）与 `authorizePersistentWrite`（`authz.ts:1786-1855`）对整句 `hasRefusalClause` / `clauseRefusesTool` 的处理，未把“另一课程作用域排除”与“本句正向目的地重新授权”按子句对称拆分；别名与全称均需覆盖。
- 要求：
  - 否定子句只撤销其指向的课程；正向子句独立授权其明确指向的课程（含「数分→数学分析」「高数→高等数学」等别名）；
  - 真正取消/停止写入（如「不要保存到高数」且无后续正向目的地）仍拒绝；
  - 保持 E6「只保存到数学分析，不要保存到高数」、`R2-AUDIT-B2-NEGATION`、`R2-AUDIT-F4-MULTI-COURSE`、`R2-B2-POSITIVE`、冻结 `ADV-PLAN-MULTI-LEAK`、`ADV-E6` 不回归。
- 新增 `rework-r3.test.ts`，把上述 5 变体（逐项断言 `negAllowed=false` 与 `posAllowed=true`）及反向/取消正例固化。

### B5 — 执行器机制回归（不联网）

- R3 已确认执行器修复通过（无 5s 超时、直接 POST、失败非零退出、usage/EN1/EN2 指标有值、门禁 exit 2）；本轮除非复核发现缺陷，不要求改动。
- 用 `127.0.0.1` 回环 stub 复跑一次快速/慢响应/英语机制（复制 R3 脚本到自己目录，端口改 `5520–5529` 内），确认不回退；**不得访问任何外部域名，不得使用真实 Key**。
- 在 `R3-CORE-HANDOFF.md` 写明用户填写授权后独立验收将执行的 `--mode=real` 命令与授权字段清单（不要写入或猜测任何密钥）。

### 交付

- 报告 `docs/reports/personal-agent-234-Antigravity-rework-r3.md` + 同名证据目录；
- Handoff `docs/requests/personal-agent-234/R3-CORE-HANDOFF.md`；
- 报告列出每个探针修前/修后、测试名称、日志与命令退出码。

---

## 四、Codex · Coach 范围与待判回归加固

**端口段**：`5510–5519`  
**目标**：R3 在 Coach 模块未复现新缺陷（B3/F6 已转绿）。本轮不重写已通过逻辑，改为对范围保护、模式切换、旧题组/历史卡做独立变体加固；只有复现缺陷时才在独占文件内修复。

### 独占文件

- `src/lib/english-coach/**` 全部文件及新增测试（新增 `src/lib/english-coach/rework-r3.test.ts`）
- `src/lib/english-coach.test.ts`（如在根下）
- 不要改 `src/lib/types.ts`/`index.ts`/`contract.test.ts`、`src/components/english/coach/**`、`src/views/EnglishView.svelte`（DeepSeek）、`src/lib/agent/**`（Antigravity）、词典（ZCode）。如确需契约字段，写入 Handoff。

### P1 — 独立变体回归（至少覆盖）

1. **playbackScope 边界**：4 段材料、已播放范围 `[1,2]`，分别测试：
   - 用户提及末尾段并要求按已听内容出题时，工具调用 `read_material_range(0,3)`/`(3,3)`，任何请求体不得含块 0/块 3，scope 保持 `[1,2]`；
   - 用户明确拒绝首段（前置/后置/中置否定）时，初始与后续请求体不得含块 0，越界工具调用被拒；
   - `generate_material(basedOnCurrentMaterial:true)` 二次请求不得含未播放块；
   - 直接 `generateEnglishCoachQuiz` 传入显式 `blockRange` 覆盖为范围外时被裁剪/拒绝，合法范围正常出题；
   - 模型发起 `control_playback` 缩小/扩大到范围外时不得改写 scope；仅用户明确播放/真实播放器事件可扩展；
   - `switch_or_resume_task` 在同一材料同模式/新模式新建任务时继承范围；建立范围前的旧题组/提示/证据不得引用块 0。
2. **F6 待判与历史身份**：
   - pending 判题落库后 `degradedReason` 不为 `invalid-action`，卡片 `status='pending_grade'`、`countedInScore=false`、`retryable=true`；
   - 新题组复用 `q-1` 时，历史 `quiz_grade` 卡按 `quizId`/`materialId` 绑定原题组，不误解析新题；重试只计一次；
   - 真正拒绝的工具仍保持 `ok:false` 与拒绝原因。
3. **只读互审**：阅读 R3 报告的 B4/B2 发现，在 `R3-COACH-HANDOFF.md` 中列出 5–8 条你认为 Antigravity 应补的转述主语/语序边界用例（例如不同称谓、无时间词、被动句、别名课程顺序），**不要修改 `src/lib/agent/**`**。

### 验收目标

- 新测试全部通过；既有 B01–B10、A1–A5、B3 旧探针与 F6 测试不回归。
- 若未复现新缺陷，报告明确写“仅新增回归测试，无产品逻辑改动”并列出新增测试数；若复现缺陷，列出修前/修后与根因。
- 交付报告 `docs/reports/personal-agent-234-Codex-rework-r3.md` + 同名证据目录；Handoff `docs/requests/personal-agent-234/R3-COACH-HANDOFF.md`。

---

## 五、ZCode · 词典内容、结构与审校覆盖（F5 发布阻断）

**端口段**：`5570–5579`  
**目标**：清零 R3 点名的内容/结构错误，并把语义审校覆盖推进到可发布门槛；保持 A6/D2/预算/哈希/`--out-dir`/UI 全部通过。

### 独占文件

- `public/dict/**`
- `public/sw.js`
- `scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`
- `src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts`
- 不要改 Agent/Coach/UI/contract.test.ts；不要直接手改生成分片绕过源数据与构建管线；不要修改 `docs/reports/personal-agent-234-acceptance-r3/**`，可复制其脚本到自己目录运行。

### P1 必须清零的具体错误

1. **全库 4 条 `a ` 残缺英释**（无词性 `enSenses` 以 `a [a-z]` 开头）：
   - `unrecorded`：`"a actually being performed at the time of hearing or viewing"`
   - `unalienable`：`"a incapable of being repudiated or transferred to another"`
   - `unsaleable`：`"a impossible to sell"`
   - `unseeable`：`"a impossible or nearly impossible to see; imperceptible by the eye"`
   - 同时复核 8 条合法项（`ain't`、`buzzsaw`、`can't`、`I'd`、`I'm`、`litho`、`OE`、`won't`）不得误改；在结构规则/单测中加入“无词性英文释义以 `a ` 开头”的检测，避免同类回归；ZCode 报告中的 `bareALeakCount=0` 正则须修正为能检出上述 4 条。
2. **R3 新盲抽 96 词确认的语义问题**（逐词修复源数据/台账后重建）：
   - `ethical`：删除错义「民族的，民族特有的」与误挂 `[医]` 行；
   - `ounce`：删除「雪豹」错义与 `[医] 英两, Г` 乱码/损坏行；
   - `append`：删除 DOS 程序说明污染义项；
   - `donkey`：补主要动物英文义；`charm`：补“魅力/吸引力”主英文义；
   - `overall`：补常见形容词/副词/名词主义；`lump`、`stir`、`curb`：补主要名词/动词英文义；`damp`：补常见形容词义；
   - `everybody`：词性改为 `pron.`；`corruption`：修 `[计] 论误`；`decent`：补常见「像样的/得体的」义；
   - `canvas`、`illustration`、`vehicle`、`container` 等误挂 `[化]`/`[计]` 领域行逐条核实并修正；
   - 保持 R2 已修复目标词不回归（`justify`、`instance`、`bother`、`safer`、`prospect`、`boast`、`awful`、`coincide`、`devastate`、`juncture`、`somehow`、`circular`、`marital`、`whistle` 等）。
3. **审校覆盖与诚实台账（发布门槛）**：
   - 本轮目标：高频 889 词 `reviewed` 由 356 提升到 **≥ 445（≥ 50%）**；九书 10,180 词由 472 提升到 **≥ 611（≥ 6%）**；全库仍须如实为 `reviewed=0`（或实际逐词审过多少写多少），`hasRetainedVerified=false`；
   - 每个新增 `reviewed` 必须基于逐词实际复核（更正错义、删除污染/乱码、补主义、清理误挂领域行），不得批量改状态充数；独立验收会用新随机种子重生成台账并盲抽复核；
   - 保留台账格式可被 `scripts/dict-learner/export-audit.mjs` 与 `content-review.mjs` 一致统计。

### 验收目标

- 全库复扫：上述 4 条 `a ` 残缺清零，`danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`；`emptyEnPos` 与 See-only 数量不恶化并报告精确值；
- A6：派生链接仍全部白名单、无悬空、反例干净、正例存在；预算（基础 ≤12 MB、单分片 ≤1.5 MB）与哈希全部通过；扩展版本/哈希同步更新；
- `--out-dir` 构建不污染 `public/dict`；`npm run check`/`npm test`/`npm run build`；独立 D2 11/11（可复制 R3 脚本改端口 `5570–5579`）、词典 UI 28/28；
- 交付报告 `docs/reports/personal-agent-234-ZCode-rework-r3.md` + 同名证据目录 + `docs/requests/personal-agent-234/R3-DICT-HANDOFF.md`（记录新版本号、文件清单、构建命令、前后覆盖数字与未完成项）。

---

## 六、DeepSeek（Claude Code）· 契约守护、根目录残留隔离与 UI 回归

**端口段**：`5580–5589`  
**目标**：处理 R3 F7 剩余工程项，确认已通过的 UI/视觉/密钥/待判功能不回退；不重做已通过界面。

### 独占文件

- `src/lib/contract.test.ts`（**本轮预批准**：仅允许在 `FUNCTIONS` 追加缺失的导出函数名，不得删除、改名或弱化任何既有断言；已知缺口至少包含 `retryEnglishCoachQuizGrade`）
- `src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`、`src/views/EnglishView.svelte`、`src/components/english/coach/**`、`src/components/agent/**`
- `src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/release-desktop.mjs`
- 根目录未跟踪残留 `(x.innerText`、`0){`、`LearningOS-English-Coach.zip`：**只允许移动到自己的证据目录 `quarantine/`，不得直接删除**
- 不要改 `src/lib/english-coach/**`（Codex）、`src/lib/agent/**`（Antigravity）、词典/离线文件（ZCode）、`types.ts`/`index.ts`/`package.json`/`vite.config.ts`。

### P1 — F7 工程收口

1. **契约导出守护**：对比 `src/lib/index.ts` 的所有导出函数名与 `contract.test.ts` 的 `FUNCTIONS`，补齐缺失名称（至少 `retryEnglishCoachQuizGrade`）；只追加、不改既有项；运行 `npx vitest run src/lib/contract.test.ts` 并记录通过数。
2. **根目录残留隔离**：先记录三个文件的原始路径、大小、mtime、sha256；将三者移入 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/` 保留原件；在报告中写明移动前后 `git status --short` 根目录变化。若发现任何一个是用户正在使用或不可移动，则保持原位并只登记，不得删除。
3. **UI/安全回归**：
   - 复制 R3 的 `verify-logo-overlap.mjs` 到自己目录（改端口 `5580–5589`）复跑，确认 7/7、`pageErrors=[]`；保留新截图/报告；
   - 复制密钥扫描脚本或使用 `scripts/release-desktop.mjs` 相关检查，用隔离 `dist-prod`/`dist-beta` 复核真实密钥命中 0（输出脱敏）；
   - 运行 `src/components/offline.test.ts`（8/8）、`pendingGrade`/`CoachMessage` 组件测试与 `src/lib/beta-defaults.test.ts`，确认 F6/F7 不回归。
4. **UI 代码改动原则**：R3 未发现新的 UI 缺陷；除非回归测试暴露问题，否则不改界面逻辑。若改，限定在独占文件并说明修前/修后。
5. 根目录残留是否最终从仓库删除、`types.ts` 增量是否确认、Codex/ZCode 过程事项均写入交给协调者的 Handoff，不在本轮自行删除或裁决。

### 交付

- 报告 `docs/reports/personal-agent-234-DeepSeek-rework-r3.md` + 同名证据目录；
- Handoff `docs/requests/personal-agent-234/R3-UI-HANDOFF.md`（给协调者的契约守护/EOL/残留处置/发布建议）；
- 运行 `npm run check`、`npm test`、`npm run build`（隔离 outDir）。

---

## 七、协作顺序与放行门槛

1. **四窗口并行启动**
   - Antigravity 先发 `R3-CORE-HANDOFF.md`：B4 结构化判定边界、B2/F2 子句规则、B5 机制复核命令；
   - Codex 先发 `R3-COACH-HANDOFF.md`：Coach 回归测试清单与给 Antigravity 的补充用例；
   - ZCode 先发 `R3-DICT-HANDOFF.md`：词库新版本/文件清单/覆盖前后数字；
   - DeepSeek 先发 `R3-UI-HANDOFF.md`：契约守护结果、隔离文件清单、UI 回归结果。
2. **全部窗口停止并由协调者确认快照不变后，独立验收复跑**：
   - `npm run check`、`npm test`、隔离生产/Beta 构建 + 密钥扫描；
   - 阶段一 7 组 77 项 + 11 组 328 项；
   - 原冻结 18 项 + R2 扩展 7 项 + 审计 10 项 + R3 新 5 项（重点 `R3-B4-UNLISTED-SUBJECTS`、`R3-B2-NEGATED-ALIAS`、`R3-B2-NEGATION-VARIANTS` 全绿）；
   - P234/D1/Coach/词典 UI/D2/WebView2；
   - 词典全库结构扫描、A6/预算/哈希、`--out-dir`，以及**新随机种子**盲抽复核（不得沿用 R3 种子）；
   - B5 真实模型评测：**仅当用户填写真实模型授权段后**执行；未填写时保持未验证，不得以回环/mock 替代。
3. **合并门槛**：B4 关闭、B2/F2 语序误拒关闭、既有回归无失败、无新增阻断、快照前后一致、三条命令全绿、`contract.test.ts` 守护通过。
4. **发布门槛**：在合并门槛之上，再满足 B5 真实模型验收、F5 具体错误清零与覆盖目标达标且新盲抽无阻断问题、F7 根目录残留已隔离且密钥命中 0。四个实现窗口不得自行宣布发布。

---

## 八、报告固定格式（每个窗口）

```markdown
# LearningOS Personal Agent R3 返工报告（<角色>）

- 基线 HEAD / 工作树快照指纹：
- 独占文件修改清单：
- 未修改/未越界声明：

## 1. 逐项修复与验收探针对照
| 编号/探针 | 修前 | 修后 | 证据 |

## 2. 命令精确结果
（check / test / build 的退出码、文件数、测试数、日志路径）

## 3. 跨窗口接口与请求
（Handoff 路径、需要别人改动的项）

## 4. 未完成项、风险与未验证项
```