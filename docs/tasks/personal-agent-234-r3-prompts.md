# Personal Agent 234 R3 返工 · 四个窗口提示词

> 用法：将对应代码块整段复制到对应窗口（Antigravity、Codex、ZCode、Claude Code 里的 DeepSeek）。四个窗口并行工作，互不修改对方文件；所有窗口先读 `docs/tasks/personal-agent-234-r3-rework.md` 与 `docs/reports/personal-agent-234-acceptance-r3.md`。

---

## 一、Antigravity 提示词

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R3 返工窗口：Antigravity。你只负责 Agent 授权（B4、B2/F2）与 B5 回环机制复核，不负责 Coach、UI、词典。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改。先读：
1. docs/tasks/personal-agent-234-r3-rework.md（本轮完整分工与规则）
2. docs/reports/personal-agent-234-acceptance-r3.md（R3 验收报告，重点第四节 B2/B4/B5 与第六节 6.1）
3. docs/reports/personal-agent-234-acceptance-r3/scripts/r3-fresh-adversarial.test.ts（R3 新失败探针原句）
4. src/lib/agent/authz.ts、src/lib/agent/rework-r2.test.ts、src/lib/agent/agent-phase234.test.ts

你的独占文件：src/lib/agent/**（可新增 rework-r3.test.ts）、src/lib/chat-store.ts、src/lib/evidence.ts、scripts/agent-eval.mjs、src/lib/ai.ts（仅必要时）。不得修改 src/lib/english-coach/**、types.ts、index.ts、contract.test.ts、任何 UI、public/dict/**。

必须完成：
A. B4（阻断合并与发布）：修复「表哥/邻居/堂姐/我表哥/老王把高数笔记转交/发到/交给英语 Coach」等未枚举第三方主语、无时间词转述句被授权的问题。做结构化判定（区分用户本人/显式助手委托/第三方主语动作），不要只往 THIRD_PARTY_SUBJECT_SRC 里加词；保留显式委托「请把这段高数笔记转交英语 Coach 精读」「帮我把这段高数笔记转交英语 Coach」等正例，以及 R2 既有转述句全部拒绝；「他说让我帮他…」不得误判为显式委托。
B. B2/F2 语序功能残留：修复「别在数学分析课上存，帮我存到高数。」「不要保存在数学分析课上，帮我保存到高数。」「别在数分课上存，帮我存到高数。」等否定在先句式把合法正向目的地一并拒绝的问题，使 5 个变体全部达到 negAllowed=false 且 posAllowed=true；同时保持「把这段保存到高数，不要在数学分析课上存。」等正向在先变体、真实取消/停止写入拒绝、E6、ADV-PLAN-MULTI-LEAK、R2-AUDIT-B2-NEGATION、R2-AUDIT-F4-MULTI-COURSE 不回归。
C. 在 src/lib/agent/rework-r3.test.ts 固化上述全部用例（含 5 个 B2 变体、至少 5 个 B4 新句、显式正例与 R2 旧句）。
D. B5：仅用 127.0.0.1 回环 stub（端口 5520–5529）复跑执行器快速/慢响应/英语机制，确认 R3 修复不回退；真实模型授权仍未填写，禁止任何外部网络或真实 Key。把用户后续填授权后应执行的 --mode=real 命令写入 Handoff。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；禁止修改 docs/reports/personal-agent-234-acceptance-r3/**、R2/旧验收目录和别人的报告目录；不删除或弱化既有测试；不自我宣布验收通过。

完成后运行并记录：npm run check、npm test、npm run build（用隔离 --outDir），复跑相关探针与 R3/B3 不回归测试。交付：
- docs/reports/personal-agent-234-Antigravity-rework-r3.md + 同名证据目录
- docs/requests/personal-agent-234/R3-CORE-HANDOFF.md
报告按 R3 分工文档第八节格式，写清每项修前/修后、测试名称、命令退出码与日志路径。如发现其他窗口文件需要改动，写 Handoff，不要越界。
```

---

## 二、Codex 提示词

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R3 返工窗口：Codex。你只负责 Coach 内核范围保护与待判核心的回归加固；不负责 Agent 授权、UI、词典。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改。先读：
1. docs/tasks/personal-agent-234-r3-rework.md（本轮完整分工与规则）
2. docs/reports/personal-agent-234-acceptance-r3.md（重点 B3、F6 与第七节验收矩阵）
3. src/lib/english-coach/ 下现行实现与测试（tools.ts、context-builder.ts、material-gen.ts、quiz-engine.ts、store.ts、harness.ts、rework-a1-a5.test.ts 等）

你的独占文件：src/lib/english-coach/**（可新增 rework-r3.test.ts）、src/lib/english-coach.test.ts。不得修改 types.ts、index.ts、contract.test.ts、src/components/english/coach/**、src/views/EnglishView.svelte、src/lib/agent/**、public/dict/**。

R3 在 Coach 未复现新缺陷（B3/F6 已转绿），本轮不重写已通过逻辑，任务如下：
A. 在 src/lib/english-coach/rework-r3.test.ts 新增独立回归变体，至少覆盖：
   1) 4 段材料、已播放范围 [1,2]：用户提及末尾段并诱发工具调用 read_material_range(0,3)/(3,3)，任何请求体不得出现块 0/块 3，scope 保持 [1,2]；
   2) 用户明确拒绝首段（前置/中置/后置否定）时，初始与后续请求体不得出现块 0，越界工具调用被拒；合法 [1,2] 读取与出题仍正常；
   3) generate_material(basedOnCurrentMaterial:true) 的二次请求不得含未播放块；
   4) 直接 generateEnglishCoachQuiz 传入显式 blockRange 覆盖到范围外时被裁剪/拒绝，合法范围正常；
   5) 模型发起 control_playback 缩小/扩大到范围外时不得改写 scope；仅用户明确播放/真实播放器事件可扩展；
   6) switch_or_resume_task 同材料切换/恢复时继承 playbackScope；建立范围前的旧题组/提示/证据不得引用块 0；
   7) F6：pending 落库 degradedReason 不为 invalid-action，卡片 pending_grade/countedInScore=false/retryable=true；新题组复用 q-1 时历史 quiz_grade 卡按 quizId/materialId 绑定原题组，重试只计一次；真正拒绝的工具仍 ok:false。
B. 只有复现缺陷时才在 src/lib/english-coach/** 内修复，并在报告写清修前/修后与根因；若全部通过，明确写「仅新增回归测试，无产品逻辑改动」并列出新增测试数。
C. 在 R3-COACH-HANDOFF.md 中列出 5–8 条你认为 Antigravity 应补的 B4/B2 转述主语与语序边界用例（只读互审，不要修改 src/lib/agent/**）。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮禁止任何外部网络请求，测试只用 mock/fetch stub；禁止修改 docs/reports/personal-agent-234-acceptance-r3/** 和别人的报告目录；不删除或弱化既有测试；不自我宣布验收通过。

完成后运行并记录：npm run check、npm test、npm run build（用隔离 --outDir）。交付：
- docs/reports/personal-agent-234-Codex-rework-r3.md + 同名证据目录
- docs/requests/personal-agent-234/R3-COACH-HANDOFF.md
报告按分工文档第八节格式，写清测试名称、命令退出码与日志路径。需要别人文件改动时写 Handoff，不要越界。
```

---

## 三、ZCode 提示词

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R3 返工窗口：ZCode。你只负责学习词典（F5）的内容、结构、构建与审校覆盖；不负责 Agent、Coach、UI 或 contract.test.ts。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改。先读：
1. docs/tasks/personal-agent-234-r3-rework.md（本轮完整分工与规则）
2. docs/reports/personal-agent-234-acceptance-r3.md（重点 F5 与 6.4）
3. docs/reports/personal-agent-234-acceptance-r3/dict/fresh-sample-review-r3.txt 与 full-scan-r3.json
4. docs/reports/personal-agent-234-acceptance-r3/scripts/r3-dict-full-scan.mjs、audit-dict-independent.mjs（可复制到自己目录改种子/输出，不要改原验收目录）

你的独占文件：public/dict/**、public/sw.js、scripts/build-dict.mjs、scripts/build-dict.test.mjs、scripts/build-word-index.mjs、scripts/build-wordbooks.mjs、scripts/dict-learner.mjs、scripts/dict-learner.test.mjs、scripts/dict-learner/**、src/components/offline-dict-files.ts、src/components/offline.svelte.ts、src/components/offline.test.ts。不得直接手改生成分片绕过源数据/构建管线；不得修改验收 r3 证据或别人文件。

必须完成：
A. 全库清零 4 条真实 `a ` 残缺英释：unrecorded("a actually being performed at the time of hearing or viewing")、unalienable("a incapable of being repudiated or transferred to another")、unsaleable("a impossible to sell")、unseeable("a impossible or nearly impossible to see; imperceptible by the eye")；保留 8 条合法项（ain't、buzzsaw、can't、I'd、I'm、litho、OE、won't）；在结构规则/单测中加入「无词性英文释义以 a + 小写词开头」检测，修正你方 bareALeakCount 正则漏检。
B. 逐词修复 R3 盲抽 96 词确认的问题：ethical（删「民族的，民族特有的」与误挂 [医]）、ounce（删「雪豹」与 [医] 英两, Г 乱码）、append（删 DOS 污染义项）、donkey/charm（补主要英文义）、overall/lump/stir/curb/damp（补主要形容词/名词/动词英文义）、everybody 词性改 pron.、corruption 修「[计] 论误」、decent 补常见「像样的/得体的」义、canvas/illustration/vehicle/container 等误挂 [化]/[计] 领域行逐条核实修正；保持 R2 已修复词不回归。
C. 推进并如实记录审校覆盖：本轮目标高频 889 词 reviewed 从 356 提升到 ≥445（≥50%），九书 10,180 词从 472 提升到 ≥611（≥6%），全库仍如实 reviewed=0（除非逐词实际审过），hasRetainedVerified=false。每个新增 reviewed 必须基于真实逐词复核并修改源数据/台账，不得批量改状态充数；独立验收会用新种子重生成台账并盲抽。
D. 保持并复验：全库结构扫描 danglingEn=0、oddQuotes=0、parenIssues=0、emptyEnMeaning=0、emptyZhMeaning=0、emptyPosSenses=0；emptyEnPos 与 See-only 报告精确数且不恶化；A6 派生全白名单/无悬空/反例干净/正例存在；基础 ≤12MB、单分片 ≤1.5MB、哈希 0 错配；扩展版本/哈希同步；--out-dir 不污染 public/dict；离线代际与 SW 兼容，D2 11/11（用端口 5570–5579 复跑）、词典 UI 28/28（如可复跑）。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮禁止任何外部网络请求（不下载 ECDICT、不访问外部服务）；不删除或弱化既有测试；不自我宣布验收通过。注意上轮你曾修改 docs/reports/personal-agent-234-DeepSeek-C/ 下生成 JSON，本轮只允许写入自己的报告/证据目录与独占文件。

完成后运行并记录：npm run check、npm test、npm run build（隔离 --outDir），词典专项测试与 D2/UI 证据。交付：
- docs/reports/personal-agent-234-ZCode-rework-r3.md + 同名证据目录
- docs/requests/personal-agent-234/R3-DICT-HANDOFF.md
报告按分工文档第八节格式，写清审校覆盖前后数字、结构扫描计数、命令退出码与日志路径。
```

---

## 四、DeepSeek（Claude Code）提示词

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R3 返工窗口：DeepSeek（运行在 Claude Code 的独立窗口）。你负责契约导出守护、根目录残留隔离与 UI/视觉/密钥回归；不负责 Agent 授权、Coach 核心、词典内容。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改。先读：
1. docs/tasks/personal-agent-234-r3-rework.md（本轮完整分工与规则）
2. docs/reports/personal-agent-234-acceptance-r3.md（重点 F6/F7、第三节 3.1、第十节）
3. src/lib/contract.test.ts、src/lib/index.ts、docs/reports/personal-agent-234-acceptance-r3/scripts/verify-logo-overlap.mjs

你的独占文件：src/lib/contract.test.ts（本轮已预批准，仅允许向 FUNCTIONS 追加缺失导出函数名，不得删除/改名/弱化任何既有断言）、src/App.svelte、src/components/CompanionPanel.svelte、src/components/CompanionPanel.test.ts、src/views/EnglishView.svelte、src/components/english/coach/**、src/components/agent/**、src/lib/beta-env.ts、src/lib/ai-providers.ts、src/lib/beta-defaults.test.ts、scripts/release-desktop.mjs；以及根目录未跟踪残留 (x.innerText、0){、LearningOS-English-Coach.zip（只允许移动到你的证据目录 quarantine/，不得删除）。不得修改 types.ts、index.ts、package.json、vite.config.ts、src/lib/agent/**、src/lib/english-coach/**、public/dict/**、offline 文件。

任务：
A. 对比 src/lib/index.ts 导出函数名与 contract.test.ts 的 FUNCTIONS，补齐全部缺失名称（至少 retryEnglishCoachQuizGrade）；只追加，不改既有项；运行 npx vitest run src/lib/contract.test.ts 记录通过数。
B. 先记录 (x.innerText、0){、LearningOS-English-Coach.zip 的原始路径/大小/mtime/sha256，将三者移入 docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/ 保留原件，不删除；报告中给出移动前后根目录 git status 变化。若发现是用户正在使用的文件则保持原位只登记。
C. 复制 R3 的 verify-logo-overlap.mjs 到自己目录，改端口至 5580–5589 复跑，确认 7/7、pageErrors=[]，保存新报告/截图；用隔离 dist-prod/dist-beta 复核密钥扫描命中 0（输出脱敏），不得读取或打印真实 .env/.env.beta.local。
D. 复跑 src/components/offline.test.ts（8/8）、pendingGrade/CoachMessage 相关测试与 src/lib/beta-defaults.test.ts，确认 F6/F7 不回归。R3 未发现新 UI 缺陷，除回归修复外不要重写 UI；如改动产品代码，写清修前/修后。
E. 在 Handoff 中给协调者列出：契约守护改动、根目录残留处置结果与是否建议提交前删除、EOL 变化、UI 回归结论。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮禁止任何外部网络请求，走查仅访问 127.0.0.1（端口 5580–5589）；禁止修改 docs/reports/personal-agent-234-acceptance-r3/** 和别人的报告目录；不删除或弱化既有测试；不自我宣布验收通过。

完成后运行并记录：npm run check、npm test、npm run build（隔离 --outDir）。交付：
- docs/reports/personal-agent-234-DeepSeek-rework-r3.md + 同名证据目录
- docs/requests/personal-agent-234/R3-UI-HANDOFF.md
报告按分工文档第八节格式，写清命令退出码、测试数、日志路径与隔离文件清单。
```