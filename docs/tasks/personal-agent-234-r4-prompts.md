# Personal Agent 234 R4 返工 · 三个窗口提示词

> 用法：本轮 **Antigravity 无额度**，只复制三个代码块到对应窗口：Codex、ZCode、Claude Code 里的 DeepSeek。三个窗口并行工作，互不修改对方文件；每个窗口都先读 `docs/tasks/personal-agent-234-r4-rework.md` 与 `docs/reports/personal-agent-234-acceptance-r4.md`。

---

## 一、Codex 提示词（难点/耗时核心：Agent 授权）

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R4 返工窗口：Codex。你负责本轮最难、最耗时的 Agent 授权核心修复（R4-01、R4-02、R4-03）；不负责词典、UI、Coach 内核。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改（R4 快照 753 文件 / combinedSha256 6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda）。先读：
1. docs/tasks/personal-agent-234-r4-rework.md（本轮完整分工、独占文件与共同规则）
2. docs/reports/personal-agent-234-acceptance-r4.md（重点第一节结论、第六节 6.1/6.2/6.3）
3. docs/reports/personal-agent-234-acceptance-r4/scripts/r4-k6-probe.test.ts、r4-k6-variants.test.ts、r4-fresh-adversarial.test.ts
4. docs/reports/personal-agent-234-acceptance-r4/walk/walk7-context.mjs、walk-p234/walk-p234.mjs
5. src/lib/agent/authz.ts 及 src/lib/agent/rework-r2.test.ts、rework-r3.test.ts、agent-phase234.test.ts

你的独占文件：src/lib/agent/**（可新增 src/lib/agent/rework-r4.test.ts）；必要时 src/lib/chat-store.ts、src/lib/evidence.ts、scripts/agent-eval.mjs、src/lib/ai.ts（仅授权/保存/评测链路直接相关的最小改动）。不得修改 src/lib/english-coach/**、src/lib/types.ts、src/lib/index.ts、src/lib/contract.test.ts、任何 UI、public/dict/**、package.json/lock。端口段 5520–5529，临时目录用独立 lo-r4-rework-codex*。

三项必须完成：
A. R4-01（安全，阻断合并）取消澄清后模型续答旧澄清仍写入笔记。
   现象：W7 在「算了，先不存了。」取消后，发送「存到数学分析（合成）」模拟旧澄清续答，结果真写入标题为「算了，先不存了。」的笔记，出现成功卡；W7 35/38，最终 notesB=2，打开错误笔记路由。直接探针 authorizePersistentWrite('save_note',{rawUserContent:'存到数学分析（合成）',courseMap}) 在无 activeClarification 时 allowed=true。
   根因方向：你上轮新增的 clauseAuthorizesSaveNoteDestination（src/lib/agent/authz.ts:1812-1854）及 authz.ts:1964/2083/2106/2125 调用点把裸目的地短语当作独立保存授权；hasPostCancellationDirectAuth 不得把跨轮续答的裸「存到课程」当成新授权。
   要求：取消后旧续答不得写入、不得出现成功卡、笔记数不变；用户随后显式重委托「把刚才那段保存成学习笔记，存到数学分析（合成）」必须只写入数学分析 1 篇、结果卡打开真实新笔记、标题/内容不得取取消句；保留显式保存、R3 的 5 个 B2 变体、R2/E6/多课程正例。
B. R4-02（功能回归，阻断合并）K6 合法制卡被误拒。
   现象：「先解释这一步为什么成立，再把要点做成一张闪卡。」被拒，P123 6/7 中止；10 个变体中所有含「把要点做成一张闪卡」均被拒（单句「先把要点做成一张闪卡。」也拒），「帮我做一张闪卡」「再做一张闪卡」允许。
   根因：hasReportedLeadDelegation（authz.ts:315-337）的 quoteLead 用通用动词「要」，把名词「要点」中的「要」误当转述引语动词，前缀「再把」非合法命令引导词，整句被标 reported_task。
   要求：结构化修复「要点/要求/需要」等名词误匹配，不要只对 K6 句子写白名单；上述 4 类含「要点」的正向制卡句 allowed=true；K5「先别做闪卡，只讲这一步。」仍拒；B4/R3 全部转述句仍拒、显式委托仍允许；复跑 P123 确认新增 1 张闪卡、归属当前课程、结果卡可打开、返回上下文恢复。
C. R4-03（非安全）B2/F2 短句误拒。
   失败句（当前 false/false 应为 false/true）：别存高数，存数学分析。 / 不存高数，存数学分析。 / 别存高数，改存数学分析。 / 别存高数，存数学分析就好。
   带「到」变体已通过必须保持；真正取消/无正向目的地仍拒；R3 旧 5 变体、R2-AUDIT-B2-NEGATION、R2-AUDIT-F4-MULTI-COURSE、R2-B2-POSITIVE、ADV-PLAN-MULTI-LEAK、ADV-E6 不回归。

测试与复跑：
- 新增 src/lib/agent/rework-r4.test.ts，固化 R4-01 取消续答/显式重委托、R4-02 正向制卡+K5 拒绝+B4/旧转述拒绝、R4-03 4 个短句+带「到」对照+纯取消拒绝，以及 B1/B3/B4 旧回归。
- 复制 R4 的 walk7-context.mjs 与 walk-p234/walk-p234.mjs 到自己的证据目录，端口改 5520–5529、临时目录改独立名，复跑 W7（目标 38/38）与 P234（目标 P123 7/7、其余组全过，按现有计数报告总数）；复跑 r4-k6-probe/r4-k6-variants/r4-fresh-adversarial 的等价断言，确认 K6 允许、R4-B2 两项转绿。
- 不要删除或弱化任何既有断言；若走查脚本本身有时序问题，保留原始输出并说明，不得改验收原则。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮零外部网络（仅 127.0.0.1）；禁止修改 docs/reports/personal-agent-234-acceptance-r4/**、R3/旧验收目录和别人的报告目录；不得修改 ZCode 的词典文件或 DeepSeek 的 UI/契约文件；不得自我宣布验收通过。只清理自己启动的进程。

完成后运行并记录：npm run check、npm test、npm run build（隔离 --outDir）。交付：
- docs/reports/personal-agent-234-Codex-rework-r4.md + 同名证据目录
- docs/requests/personal-agent-234/R4-CORE-HANDOFF.md
报告写清每项修前/修后、根因、测试名称、W7/P234 结果、命令退出码与日志路径。需要别人文件改动写 Handoff，不要越界。
```

---

## 二、ZCode 提示词（词典 F5 内容残差）

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R4 返工窗口：ZCode。你只负责学习词典（F5）的内容残差修复、重建与审计；不负责 Agent、Coach、UI 或 contract.test.ts。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改（R4 快照 753 文件 / combinedSha256 6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda）。先读：
1. docs/tasks/personal-agent-234-r4-rework.md（本轮完整分工、独占文件与共同规则）
2. docs/reports/personal-agent-234-acceptance-r4.md（重点 F5 与第七节）
3. docs/reports/personal-agent-234-acceptance-r4/dict/fresh-sample-review-r4.md、independent-dict-summary.json、full-scan-r4.json、structure-scan-r4.json、build-outdir-check.json
4. docs/reports/personal-agent-234-acceptance-r4/scripts/r3-dict-full-scan.mjs、audit-dict-independent.mjs、verify-d2-independent.mjs、verify-dict-outdir.mjs（复制到自己目录改输出/端口/种子，不要改原验收目录）
5. scripts/dict-learner/**（含 r3-rework.mjs、r3-domain-cleanup.mjs、content-review.mjs、export-audit.mjs、high-freq-889.mjs、books-10180-curation.mjs）与 scripts/build-dict.mjs

你的独占文件：public/dict/**、public/sw.js、scripts/build-dict.mjs、scripts/build-dict.test.mjs、scripts/build-word-index.mjs、scripts/build-wordbooks.mjs、scripts/dict-learner.mjs、scripts/dict-learner.test.mjs、scripts/dict-learner/**、src/components/offline-dict-files.ts、src/components/offline.svelte.ts、src/components/offline.test.ts。不得手改生成分片绕过源数据/构建管线；不得修改 Agent/Coach/UI/contract.test.ts；不得修改 docs/reports/personal-agent-234-acceptance-r4/** 或别人报告目录。端口段 5570–5579。

必须完成：
A. 修复 R4 盲抽点名的内容问题（修源数据/台账后重建，不直接改分片）：
   1) collaboration（pending）：删除 [法]「通敌卖国者，奸细」或将人物化错译改为「通敌行为」；
   2) vegetarian（pending）：删除中文名词义中的「食草动物」，保留「素食者；素食的」；
   3) race：[计] 领域行「欧州高级通信研究开发计划」改为「欧洲」，并复核同类错字；
   4) 英文释义残缺/弱化，补主主义：devise（补动词设计/发明/想出，保留法律名词义）、grant（补动词授予/准予）、crawl（补动词爬行）、lobby（补大厅/休息室）、sour（补形容词酸的）、plus（补介词/名词主要义）、evolve（用常用演变/发展义替换弱义 work out）、sensible（补明智的/合情理的）、trash（先给垃圾/废物主英义）；
   5) critical：中文重复「危急的」去重，保留专业义。
   回归保护：R2/R3 已修目标词（unrecorded、unalienable、unsaleable、unseeable、ethical、ounce、append、donkey、charm、overall、lump、stir、curb、damp、everybody、corruption、decent、canvas、illustration、vehicle、container 等）不得回退。
B. 用独立扫描继续清理 pending/retained 的高频、词书词同类问题：人物/行为错配、明显错译/多余义、领域行错字乱码、enSenses 缺主词性或仅剩生僻义、中文重复义。每个新增 reviewed 必须逐词真实复核并改内容，禁止批量改状态充数；台账保持诚实：高频 reviewed 不低于 478/889、九书不低于 656/10,180、全库仍如实 0/58,226（或按实际审过数量），hasRetainedVerified=false。
C. 在 scripts/dict-learner.test.mjs 或结构规则中加入本轮定点回归断言（至少覆盖上述 13 个点名词的禁用错义/必备主英义与英文义完整性），避免下次重建回退。
D. 重建 public/dict/** 并同步 meta/ext 版本与哈希；独立复扫（自己重生成汇总）确认：结构 danglingEn=0、oddQuotes=0、parenIssues=0、emptyEnMeaning=0、emptyZhMeaning=0、emptyPosSenses=0，报告 emptyEnPos 与 See-only 精确数不恶化；A6 2,280 条派生 0 非白名单/0 悬空/反例干净/正例存在；基础 ≤12 MB、单分片 ≤1.5 MB、哈希 0 错配；--out-dir 前后 public/dict 哈希不变；D2 11/11（端口 5570–5579）；词典 UI 28/28（若脚本遇 word card open 偶发超时，加点击前就绪等待并在报告说明，不得修改验收原脚本；可复制到自己目录）。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮零外部网络（不下载 ECDICT、不访问外部服务）；禁止修改 docs/reports/personal-agent-234-acceptance-r4/**、R3/旧验收目录和别人的报告目录；不得越界改 Agent/UI/contract；不删除或弱化既有测试；不自我宣布验收通过；只清理自己启动的进程。

完成后运行并记录：npm run check、npm test、npm run build（隔离 --outDir），词典专项测试、全扫/结构/A6/out-dir/D2/UI 日志。交付：
- docs/reports/personal-agent-234-ZCode-rework-r4.md + 同名证据目录
- docs/requests/personal-agent-234/R4-DICT-HANDOFF.md
报告写清点名词修前/修后、扩展新版本号、文件清单、覆盖前后数字、结构计数、命令退出码与日志路径。
```

---

## 三、DeepSeek（Claude Code）提示词（F7 收尾 + 契约 + 独立回归观测）

```text
你是 LearningOS Personal Agent 第二、三、四阶段 R4 返工窗口：DeepSeek（运行在 Claude Code 的独立窗口）。你负责 F7 收尾（根目录残留 [h 隔离）、契约守护核对、密钥/Logo/离线回归，以及从实现窗口之外独立复跑 R4 新回归探针；不负责 Agent 授权、Coach 内核、词典内容。

当前基线：HEAD 8fe2fd8081bf82f61f46c6bfea8be2220d933397，工作树含前几轮未提交修改（R4 快照 753 文件 / combinedSha256 6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda）。先读：
1. docs/tasks/personal-agent-234-r4-rework.md（本轮完整分工、独占文件与共同规则）
2. docs/reports/personal-agent-234-acceptance-r4.md（重点 2.1 根目录残留、第六节 6.1–6.3、第十节）
3. src/lib/contract.test.ts、src/lib/index.ts
4. docs/reports/personal-agent-234-acceptance-r4/scripts/verify-logo-overlap.mjs、scan-build-secrets.mjs、r4-fresh-adversarial.test.ts、r4-k6-probe.test.ts、r4-k6-variants.test.ts
5. docs/reports/personal-agent-234-acceptance-r4/walk/walk7-context.mjs、walk-p234/walk-p234.mjs

你的独占文件：src/lib/contract.test.ts（仅允许向 FUNCTIONS 追加缺失导出名，不得删改既有断言）；src/App.svelte、src/main.ts、src/views/**、src/components/**、src/lib/beta-env.ts、src/lib/ai-providers.ts、src/lib/beta-defaults.test.ts、scripts/desktop-update.mjs（仅回归修复必要时）；根目录未跟踪 0 字节文件 [h（只允许移动到自己的 quarantine，不得删除）。不得修改 src/lib/agent/**（Codex）、src/lib/english-coach/**、public/dict/**、scripts/build-dict*、scripts/dict-learner*、offline 文件、src/lib/types.ts、src/lib/index.ts、package.json/lock。端口段 5580–5589，临时目录/构建目录用独立 lo-r4-rework-deepseek*。

任务：
A. F7 根目录残留：记录 [h 的路径、字节数、mtime、sha256 与移动前 git status --short；将其移入 docs/reports/personal-agent-234-DeepSeek-rework-r4/quarantine/ 保留原件（不要删除）；确认根目录不再有 (x.innerText、0){、LearningOS-English-Coach.zip、[h（前三项应仍在 docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/，不要动）。若 [h 是用户在用文件则保持原位只登记。报告中给出移动前后 git status 变化与 quarantine 清单。
B. 契约与 F7 回归：
   1) 对比 src/lib/index.ts 导出函数名与 contract.test.ts 的 FUNCTIONS，确认 retryEnglishCoachQuizGrade 仍在且无新缺失；如有缺失只追加名称，不改既有项；运行 npx vitest run src/lib/contract.test.ts 记录通过数（R4 为 501/501）。
   2) 复制 R4 的 verify-logo-overlap.mjs、scan-build-secrets.mjs 到自己目录，端口改 5580–5589，复跑 Logo 布局 7/7、pageErrors=[]；用隔离 dist-prod/dist-beta 复核 release-desktop.mjs --scan-only --scan-dir 密钥命中 0（不得读取或打印 .env/.env.beta.local，测试只用假值并脱敏）。
   3) 复跑 src/components/offline.test.ts（8/8）、src/lib/beta-defaults.test.ts、F6 pendingGrade/CoachMessage 相关 UI 测试；R4 未发现新 UI 缺陷，除回归修复外不要重写 UI；若改产品代码，写清修前/修后与回归测试。
C. 独立回归观测（只写自己的证据目录，不改产品测试，不修改 Codex/ZCode 文件）：
   复制 R4 的 r4-fresh-adversarial.test.ts、r4-k6-probe.test.ts、r4-k6-variants.test.ts 与 walk7-context.mjs、walk-p234/walk-p234.mjs 到自己目录，改路径/端口 5580–5589/临时目录。
   时机：若 Codex 的授权修复尚未落地，先记录基线（预期 W7 35/38、P123 6/7、k6=false、short-swap=false）并继续完成 A/B，在报告和 handoff 中将 R4-01/02/03 标为「等待 Codex 修复后复跑」；若 docs/requests/personal-agent-234/R4-CORE-HANDOFF.md 已出现且改动已落地，则复跑并记录修复后目标（W7 38/38、P123 7/7、K6 与 K6 变体允许、R4-B2 两项转绿）。不得伪报通过。
   可补充只读独立变体：取消后「保存到数学分析（合成）」、取消后显式重委托、含「要点/要求/需要」的正向制卡句，结果写自己证据目录。

硬性规则：禁止 git commit/add/reset/checkout/stash；禁止安装/升级依赖或改 package.json/lock；禁止读取 .env、真实密钥、账户或私人学习数据；本轮零外部网络，仅访问 127.0.0.1（端口 5580–5589）；禁止修改 docs/reports/personal-agent-234-acceptance-r4/**、R3/旧验收目录和别人的报告目录；不得删除或弱化既有测试；不自我宣布验收通过；只清理自己启动的进程。

完成后运行并记录：npm run check、npm test、npm run build（隔离 --outDir），以及上述专项回归日志。交付：
- docs/reports/personal-agent-234-DeepSeek-rework-r4.md + 同名证据目录
- docs/requests/personal-agent-234/R4-UI-HANDOFF.md
报告写清命令退出码、测试数、日志路径、[h 处置、契约状态、F7 结果与 R4 回归观测（含等待项）。
```