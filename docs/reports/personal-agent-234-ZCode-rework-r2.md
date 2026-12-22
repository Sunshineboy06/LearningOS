# LearningOS Personal Agent R2 返工报告（ZCode · 词典内容、结构、构建与离线词库）

- 基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`  
- 工作树基线：R2 复验固定快照（`snapshot-before.json` 合并 SHA-256 `6f0b5ee175f89e08fb5ce63d632d13b329706eac6eb48c33c856988dc649e595`）；本轮动手前 `public/dict` 快照为 `meta.json` SHA-256 `81856dbc840870461bfa6e28fad96f3f8aa3d0c7345a83f07da34b39a2332975`、扩展 `ext-625a6cfe2853`。
- 独占文件修改清单：
  - 源/规则：`scripts/dict-learner/structural-rules.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner/content-review.mjs`、`scripts/dict-learner/high-freq-889.mjs`、`scripts/dict-learner/extensions-data/collocations-g-p.mjs`、`scripts/dict-learner/extensions-data/collocations-q-z.mjs`、`scripts/dict-learner/build-extensions.mjs`。
  - 构建：`scripts/build-dict.mjs`、`scripts/build-word-index.mjs`。
  - 测试：`scripts/build-dict.test.mjs`、`scripts/dict-learner.test.mjs`、`src/components/offline.test.ts`。
  - 生成产物：`public/dict/**`（26 基础分片、`meta.json`、`ext/**`；`ranked.txt` 与 `LICENSE-ECDICT.txt` 内容未变）。
  - 新报告/证据/交接：`docs/reports/personal-agent-234-ZCode-rework-r2.md`、`docs/reports/personal-agent-234-ZCode-rework-r2/**`、`docs/requests/personal-agent-234/R2-DICT-HANDOFF.md`。
  - 生成型台账刷新（见 §3 说明）：`docs/reports/personal-agent-234-DeepSeek-C/` 下 7 个由 `scripts/dict-learner/export-audit.mjs` 生成的 JSON。
- 未修改/未越界声明：未改 `src/lib/types.ts`/`src/lib/index.ts`/`contract.test.ts`/`package.json`/`package-lock.json`/`vite.config.ts`；未改 Agent、Coach、UI（含 `src/App.svelte` 等）、`beta-env`、`src-tauri/**`、`server/**`；未改 `public/sw.js`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`scripts/build-wordbooks.mjs`；未改 `docs/reports/personal-agent-234-acceptance-r2/**` 或旧验收证据；未改其他人的报告正文。未执行 `git add/commit/reset/checkout/stash`；未安装/升级依赖；未读取 `.env`、真实 Key 或用户数据；无外部网络请求。全程未在对话/日志/命令输出打印 `public/dict`、扩展或验收样本的释义正文；扫描脚本只输出计数、布尔、哈希与路径。
- 最终自有文件指纹（65 文件：56 词典 + 9 脚本/离线）：`fe01c319f0427d77c32ea627c6b2165423af0decc361c51ab9b076818123850b`（`dict/final-fingerprint.json`）。

## 1. 逐项修复与验收探针对照

| 编号/探针 | 修前 | 修后 | 证据 |
|---|---|---|---|
| F5 已审词：justify / instance / bother / safer / prospect / boast | `hard to justify` 误译“难辞其咎”；instance 首义含“建议”、`in the first instance` 误译“在第一时间”；bother 含“迷惑”且缺“费心/打扰”；safer 英释首条无词性 `a free from danger...`、搭配非惯用；prospect vi 含“有前途”；boast 英释缺“拥有”义 | 源数据（content-review / collocations / high-freq 规则）修订后重建；对应 6 项与搭配断言全部 PASS（29 项 R2 检查中修前 0 通过 / 29 失败 → 修后 29/29 通过） | `scripts/dict-learner/content-review.mjs`、`extensions-data/collocations-*.mjs`；`dict/structure-scan-before-after.json`；`dict/structure-scan-rework-r2.json` |
| F5 J05 新样本：awful / coincide / devastate / juncture / somehow / circular / marital / whistle | 缺常用义/错译/错字（awful 缺“糟糕/极坏”、coincide 缺“同时发生”、devastate 缺“使震惊/崩溃”、juncture 缺“关头/时刻”、somehow 缺“以某种方式”、circular 缺名词义、marital 含“丈夫的”、whistle 含“啸啸声”） | 8 词全部修订并纳入已审；对应检查全部 PASS；音标 awful/circular/whistle 人工更正并被保留 | `content-review.mjs`；`dict/structure-scan-rework-r2.json` 的 `checks` |
| F5 其他已审词明显错义/领域行：lunar / productive / employment / hijack / online，以及 code / current / device / mode / negative 的重复 `[计]` 行 | lunar 含“银的”+`[医]`；productive/employment 含生硬 `[医]`/`[经]`；hijack 含 `[法]` 重复行；online/code/current/device/mode/negative 保留与台账结论矛盾的重复领域行 | 对应领域保留已移除并重建；安全扫描逐项断言 11 词均无上述重复/错误领域行（29/29 PASS）；其余已审词保留的 104 个领域标签为有区分度的手工/专业义项，不在本轮清零范围 | `content-review.mjs`、`dict-learner.mjs`、`high-freq-889.mjs`；`dict/structure-scan-rework-r2.json` |
| 结构：英文释义尾部标点悬空 | `danglingEn=69`（含尾逗号、无分号悬空 0） | **0** | `dict/structure-scan-before-after.json` |
| 结构：括号不配对 | `parenIssues=15`（主要为 ECDICT 换行续行被拆成两条释义） | **0**（新增换行续行合并） | 同上 |
| 结构：奇数引号 | `oddQuotes=0` | **0** | 同上 |
| 结构：仅 `See X.` 交叉引用 | `seeOnly=51` 条 / 50 词条 | **38 条 / 37 词条**：有实质释义时丢弃纯交叉引用；仅剩纯交叉引用者保留为显式交叉引用 | 同上 |
| 结构：无词性裸 `a <形容词>` 英释 | `bareALeakCount=30`（R2 报告逐条列出 21 条，另含同类单行/多行） | **0**（多行 WordNet 裸 `a ` 标记 + 单行形容词条目提示；真实冠词开头释义保留） | 同上；`scripts/build-dict.test.mjs` fixture 回归 |
| 结构：`emptyEnPos`（无词性英文释义） | 852 | 172（补充 `interj.`/`aux` 词性识别、续行合并与裸 `a ` 修复后自然下降；未强制清零） | 同上 |
| 音标体系统一 | 旧记法计数：`əː`1783、`ɒː`1849、`ei`5573、`ai`4805、`au`914、`əu`4325、`ou`19、`ɔi`149、`ɒi`289、`hw`153；同词条内混用（convert/survey/fake/frame 等） | 全部旧记法计数 **0**；人工音标覆盖词保持原值（字典单测“unifies IPA notation”通过）；`convert/survey/fake/frame/awful/circular/whistle` 目标音标断言通过 | `scripts/dict-learner/structural-rules.mjs`、`dict/structure-scan-rework-r2.json` |
| 分词形容词搭配 `pos` 修复保持 | 33 处已由 `v.` 改 `adj.` | 保持通过（`collocPosOk=true`，`overwhelming majority`/`highly organized desk`/`culturally enriching experience` 均 `adj.`；`fluctuate/spring/breed` 保持 `v.`） | `scripts/dict-learner.test.mjs`；`dict/structure-scan-rework-r2.json` |
| spotCheckedWords 台账溯源 | 39 词全部标“盲抽复核（seed learningos-r2-2026-12-21）”，其中 12 词不在种子样本内 | 拆分为 27 个种子样本词（盲抽复核）+ 12 个样本外词（定向复核，非盲抽种子）；脚本校验 27/27 在样本、12/12 不在样本；J05 61 词全部在 J05 种子样本内 | `content-review.mjs`；`dict/ledger-summary.json` |
| 语义审校台账/覆盖（如实） | 高频 325/889（待核 564）；词书 412/10,180（待核 9,768）；全库 0/58,226；`retained_verified=false` | 高频 **356/889**（待核 **533**，本轮修订 44）；词书 **472/10,180**（待核 **9,708**，本轮 73）；全库仍 **0/58,226**；`retained_verified` 仍为 false；规则化清洗单独计数（`ipaEntries=30803`、`enSensesEntries=833`） | `docs/reports/personal-agent-234-DeepSeek-C/audit-summary.json`、`high-freq-889-ledger.json`；`dict/ledger-summary.json`；`logs/` 中 audit 运行结果 |
| build-dict.test 缺缓存静默通过 | 缺 `scripts/.cache/ecdict.csv` 时 `return` 空跑通过 | 改为 `it.skipIf` + 模块加载 `console.warn` 明确原因；新增自包含 fixture `encodeDictionary` 哈希/meta 测试始终运行；`--out-dir` 测试校验基础 26 分片哈希、`ranked.txt`、扩展 26 分片哈希，并比对 `public/dict` 56 文件前后不变 | `scripts/build-dict.test.mjs`；`logs/dict-tests.log` |
| `--out-dir` 覆盖全部词典输出 | 只写基础 28 文件；ranked/ext 脚本硬编码 `public/dict` | `build-dict --out-dir` 现生成基础 26 分片+meta+LICENSE、`ranked.txt`、`ext/` 26 分片+meta 全部 56 文件；`build-word-index.mjs` 与 `build-extensions.mjs` 均支持 `--out-dir/--dict-dir`；`public/dict` 仅在核验临时目录哈希后由本窗口更新 | `scripts/build-dict.mjs`、`scripts/build-word-index.mjs`、`build-extensions.mjs`；`dict-tests.log` |
| A6 派生与反例 | 2,280 派生全部白名单、悬空 0、12 反例干净、7 正例存在 | 保持：2,280 / nonCurated 0 / dangling 0 / negativeClean true / positivePresent true | `dict/structure-scan-rework-r2.json` |
| 预算与哈希 | 基础 10,977,689 B / 最大 1,225,298 B；扩展 746,036 B | 基础 **11,046,658 B**（≤12,000,000）/ 最大 **1,232,888 B**（≤1,500,000）；扩展 **746,028 B** / 最大 100,922 B；双哈希 0 错配；`ranked.txt` 未变 | `dict/structure-scan-rework-r2.json` |
| 离线代际 55 文件 | sw.js 动态代际 + 55 文件 | `public/sw.js` 无需改动（运行时由 base/ext meta 文本 + ranked 哈希生成代际）；新代际 `ext-c34b21692840` 升级/回滚 D2 **11/11**；offline 单测 8 项通过（含新增指针缺失场景） | `d2-rework-r2.json`、`logs/d2-r2.log`、`logs/dict-tests.log` |
| 词典 UI Q04–Q07 | 28/28（R2 无并发重跑） | **28/28**（隔离 dev 5573 + CDP 5574，`pageErrors=0`） | `ui-dictionary-report.json`、`logs/ui-r2.log` |

## 2. 命令精确结果

| 命令 | 退出码 | 结果 | 日志 |
|---|---:|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` | `docs/reports/personal-agent-234-ZCode-rework-r2/logs/check.log` |
| `npm test` | 0 | `Test Files 179 passed (179)`；`Tests 1417 passed (1417)`；`49.13s` | `docs/reports/personal-agent-234-ZCode-rework-r2/logs/test.log` |
| `npm run build -- --outDir "%TEMP%\lo-zcode-r2\dist-prod"` | 0 | `630 modules transformed`；`built in 14.85s`；产物 `dict/` 56 文件与 `public/dict` 哈希集合一致 | `docs/reports/personal-agent-234-ZCode-rework-r2/logs/build-prod.log` |
| 词典/离线专项单测 `npx vitest run scripts/build-dict.test.mjs scripts/dict-learner.test.mjs src/components/offline.test.ts` | 0 | 3 文件 / 40 项通过（8.32s）；其中完整 `--out-dir` 重建测试实跑通过 | `docs/reports/personal-agent-234-ZCode-rework-r2/logs/dict-tests.log` |
| 独立结构/哈希/预算/A6 扫描（`scripts/safe-scan.mjs`） | 0 | dangling 0 / oddQuotes 0 / paren 0 / bare-a 0 / IPA 旧记法 0 / 29 checks PASS / A6 通过 / 双哈希 0 错配 | `docs/reports/personal-agent-234-ZCode-rework-r2/dict/structure-scan-rework-r2.json`、`structure-scan-before-after.json` |
| D2 离线升级/回滚（`scripts/verify-d2-r2.mjs`，preview 5571 / CDP 5572 / LO_DATA 5578 / LO_GATEWAY 5579） | 0 | **11/11**；`requestCount=471`；全程零外域请求 | `docs/reports/personal-agent-234-ZCode-rework-r2/d2-rework-r2.json`、`logs/d2-r2.log` |
| 词典 UI Q04–Q07（`scripts/verify-dictionary-ui-r2.mjs`，dev 5573 / CDP 5574） | 0 | **28/28**；`pageErrors=0` | `docs/reports/personal-agent-234-ZCode-rework-r2/ui-dictionary-report.json`、`logs/ui-r2.log` |
| 端口清理 | — | 5570–5579 无 LISTENING；仅 5573/5574 TIME_WAIT | — |

- 构建产物校验：`public/dict` 56 文件，临时 `dist-prod/dict` 56 文件，相对路径与 SHA-256 集合完全一致。
- 无外部网络：所有验证仅访问 `127.0.0.1` 回环（preview/dev/CDP）或本地文件；未调用真实模型/账号网关/外部下载。

## 3. 跨窗口接口与请求

- Handoff：`docs/requests/personal-agent-234/R2-DICT-HANDOFF.md`（版本/hash/文件清单/台账覆盖前后/命令结果/剩余项）。
- **无契约或 UI 接口变更**：未改 `types.ts`/`index.ts`；词典运行时读取路径与 shard 结构不变；`public/dict/ext` 版本号变化由 sw.js 运行时自动识别，旧代际自动升级（D2 验证）。
- **需协调者确认一项范围**：按“更新语义审校台账”要求，刷新了 `docs/reports/personal-agent-234-DeepSeek-C/` 下 7 个由 `export-audit.mjs` 生成的 JSON（含 `audit-summary.json`、`high-freq-889-ledger.json` 等；独立验收脚本 `audit-dict-independent.mjs` 也从该路径读取）。未改该目录 `*.md` 报告、未改 `acceptance-r2/**`。若协调者认为该目录属于其他窗口不可写，请将本次刷新视为待裁定项；最新摘要副本见 `dict/ledger-summary.json`。
- 给 DeepSeek：无需 UI 适配；若需要引用具体新释义/搭配，请以 `public/dict` 与 `public/dict/ext` 为准（本轮未提交）。
- 给协调者：构建入口变化——`npm run dict` / `node scripts/build-dict.mjs` 现在会依次重建基础分片、`ranked.txt` 与 `ext/`；加 `--out-dir <dir>` 可完全隔离输出全部 56 个词典文件，不触碰 `public/dict`。

## 4. 未完成项、风险与未验证项

1. 语义审校覆盖仍未全量：高频 356/889（40.0%）、词书 472/10,180（4.6%）、全库 0/58,226；本轮新增 60 个已审词（J05 8 词 + R2 点名其余待核普通词 52 词）均来自 R2 报告点名的普通词条，未扩展排查/读取敏感词条；未虚报全库已审，`hasRetainedVerified=false`。
2. `See X.` 仍有 38 条 / 37 词条（纯交叉引用，已与实质释义分离计数）；未从目标词条反推生成释义以免引入未经审校内容。
3. `emptyEnPos=172`、结构统计中高频 `duplicate_meaning=1` / 词书 `duplicate_meaning=2` 为既有遗留，不在本轮修复目标内。
4. `--out-dir` 完整重建测试依赖本地 git 忽略缓存 `scripts/.cache/ecdict.csv`；缺失时显式 skip 并打印原因，fixture 哈希测试始终运行。
5. 验证环境为隔离无头 Chromium（preview/dev）与本地临时构建目录，未在真实 Tauri/WebView2 安装包、真实用户数据或真实模型/账号网关上验证。
6. 未执行任何 Git 写操作；全部改动保留在工作树待协调者按流程提交。无 `data_inspection_failed` 发生；所有扫描/日志均只含计数、布尔、哈希与路径。
7. 证据目录索引：`logs/`（check/test/build-prod/dict-tests/d2-r2/ui-r2/git-status-owned/git-diff-stat-owned）、`dict/`（before/after 结构扫描、ledger-summary、final-fingerprint）、`scripts/`（safe-scan、verify-d2-r2、verify-dictionary-ui-r2）、`d2-rework-r2.json`、`ui-dictionary-report.json`、`screenshots/`、`UI-*.png`。
