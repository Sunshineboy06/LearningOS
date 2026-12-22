# LearningOS Personal Agent R4 返工报告（ZCode · 词典 F5）

- **窗口**：ZCode（词典 F5 内容残差修复与重建审计）
- **日期**：2026-12-22
- **基线 HEAD**：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（与 R4 任务书一致；本窗口未执行任何 Git 写操作，HEAD 未变；R4 快照基线 `753 文件 / 94,272,626 B / combinedSha256 6e4dee2b…`）
- **端口段**：`5570–5579`（D2：`5571/5572`，数据端口 `5578/5579`；词典 UI：`5573/5574`，数据端口 `5578/5579`）
- **Handoff**：[docs/requests/personal-agent-234/R4-DICT-HANDOFF.md](docs/requests/personal-agent-234/R4-DICT-HANDOFF.md)
- **证据目录**：[docs/reports/personal-agent-234-ZCode-rework-r4/](docs/reports/personal-agent-234-ZCode-rework-r4/)

## 一、本窗口改动文件清单（与 R4 快照对比）

与 R4 固定快照（`docs/reports/personal-agent-234-acceptance-r4/snapshot-before.json`）比较，本窗口在独占范围内实际改动：

| 类别 | 文件 |
|---|---|
| 新增源数据 | `scripts/dict-learner/r4-rework.mjs`（新文件；`r4Definitions` 55 键、`r4EnSenses` 71 键、`r4ReviewedWords` 70 键、`r4Phonetics` 0 键） |
| 台账/管线源数据 | `scripts/dict-learner/content-review.mjs`（接入并合并 R4 数据，导出 `rework4Words`）、`scripts/dict-learner/export-audit.mjs`（`manualReviewWords` 纳入 `rework4Words`） |
| 测试 | `scripts/dict-learner.test.mjs`（新增 R4 定点回归测试，既有测试一条未删/未弱化） |
| 生成产物（相对 R4 快照有变化的 22 个文件） | `public/dict/{a,b,c,d,e,f,g,h,i,j,k,l,m,o,p,r,s,t,v}.json`、`public/dict/meta.json`、`public/dict/ext/e.json`、`public/dict/ext/meta.json` |
| 本窗口证据 | `docs/reports/personal-agent-234-ZCode-rework-r4/**`（脚本、日志、汇总 JSON、截图） |
| 报告/Handoff | `docs/reports/personal-agent-234-ZCode-rework-r4.md`、`docs/requests/personal-agent-234/R4-DICT-HANDOFF.md` |

- 说明：`src/lib/agent/authz.ts` 在同期被 Codex 窗口修改，不属于本窗口改动（本窗口未触碰任何 Agent/Coach/UI/契约/package 文件）。
- 未修改：`src/lib/**`、`src/App.svelte`、`src/views/**`、`src/components/**`（含 `offline-*`、`WordCard` 等均未触碰）、`public/sw.js`、`scripts/build-dict.mjs` / `build-word-index.mjs` / `build-wordbooks.mjs` / `dict-learner.mjs`、`package.json`/`package-lock.json`、`docs/reports/personal-agent-234-acceptance-r4/**` 及 R2/R3/其他窗口报告目录。未读取 `.env`、真实密钥、账户或私人学习数据；本轮零外部网络请求。

## 二、任务 A：R4 盲抽点名条目修前 / 修后

修前取自 `logs/before-targets.json`（重建前 `public/dict`），修后取自 `logs/after-targets.json`（最终重建后），并由 `scripts/dict-learner.test.mjs` 的 R4 断言固化。

| 单词 | 修前问题 | 修后内容（中文 / 英文要点） | 证据 |
|---|---|---|---|
| `collaboration` | 中文 `n. 合作，勾结` + `[法] 通敌卖国者，奸细`（把通敌行为误译为人物） | `n. 合作，协作；勾结，通敌`；en `n. the act of working together…` / `n. traitorous cooperation with an enemy occupying one's country` | `logs/after-targets.json`、R4 测试 |
| `vegetarian` | 中文 `n. 素食者，食草动物` | `n. 素食者`、`adj. 素食的`；en 补 `n. a person who eats no meat or fish…` / `adj. containing no meat or fish…` | 同上 |
| `race` | `[计] …欧州高级通信研究开发计划` 错字；en 缺动词义 | 领域行改为 `[计] 竞争；追赶；欧洲高级通信研究开发计划`；中文整理 `n./vi./vt.`；en 补 `n. a contest of speed…` / `v. compete in a race…` | 同上；`logs/risk-scan-after.json` `欧州` 命中 0 |
| `devise` | en 仅法律名词 `n. a will disposing of real property` / `(law) a gift…`，缺动词主义 | 中文 `vt. 设计，发明，想出；图谋；遗赠给` / `n. 遗赠`；en 首义 `v. plan, invent, or work out…`，保留 `n. (law) a gift of real property by will` | 同上 |
| `grant` | en 仅名词 `any monetary aid` / `act of providing a subsidy`，缺动词主义 | 中文 `vt. 授予，给予；准许，准予；承认（某事属实）` / `n. 拨款，补助金，助学金`；en 首义 `v. agree to give or allow…; bestow or confer`，保留名词资助义 | 同上 |
| `crawl` | 中文 n./v.；en 仅名词缓慢移动/泳姿，缺动词主义 | 中文 `n. 爬行，缓慢移动；爬泳，自由泳；养鱼池` / `v. 爬行，匍匐行进；缓慢行进`；en 首义 `v. move forward on hands and knees…`，保留名词泳姿/缓慢移动 | 同上 |
| `lobby` | en 仅游说团体两条名词义，缺“大厅/门厅”主义与动词 | 中文 `n. 大厅，门厅，休息室；游说团体，游说议员者` / `v. 游说议员，游说`；en `n. a room or entrance hall…; a group…` / `v. to try to influence legislators…` | 同上 |
| `sour` | en 仅名词酸饮料/酸味两条，缺形容词主主义 | 中文整理 `adj./vi./vt./n.`；en 首义 `adj. having a sharp, acidic taste…`，保留 `n. …sour cocktail…; …taste experience…` | 同上 |
| `plus` | en 仅两条形容词义，缺介词/名词主义 | 中文保留 `prep./adj./n.` 与 `[计] 正差`；en `prep. with the addition of; together with` / `n. a positive quantity or sign (+); an advantage…` | 同上 |
| `evolve` | en 首义 `work out` 偏弱 | 中文保持 `vi. 演变，逐渐发展；进化` / `vt. 使发展，使进化`；en 首义改为 `v. develop gradually over time…; undergo evolution`，第二义 `v. cause to develop or change gradually` | 同上 |
| `sensible` | 中文含 `[医] 可感觉的`；en 仅“可感觉的/能感知的”，缺“明智的” | 中文 `adj. 明智的，合情理的；有感觉的，可感觉的；敏感的`；en 首义 `adj. having or showing good sense; practical, reasonable, or wise`，保留可感觉义 | 同上 |
| `trash` | en 首义 `n. worthless people`，未先给垃圾/废物 | 中文 `n. 垃圾，废物；劣质品，无用之物` / `vt. 丢弃，废弃；捣毁，破坏`；en 首义 `n. worthless or discarded material; refuse, garbage`，第二义 `v. to dispose of…; discard or wreck` | 同上 |
| `critical` | 中文 `…危急的，临界的；危急的，危象的` 重复“危急的” | 中文 `adj. 至关重要的，关键的；批评的，挑剔的；危急的，临界的；危象的`（“危急的”仅 1 次，保留危象专业义）；en 两义保留 | 同上；R4 测试断言 `危急的` ≤1 且含 `危象的` |

**同类错字复核**：全库扫描 `欧州` 仅 3 处，已全部修复并由重建后扫描确认 0 命中：

- `race`：`[计] 欧洲高级通信研究开发计划`
- `earn`：`[计] 欧洲学术研究网`（原 `欧州科学研究网`），同时补英文 `v. receive money in return for work or services` 并纳入审校
- `CERN`（全库非词书词）：`n. 欧洲核子研究组织（European Organization for Nuclear Research）` + `[计] 欧洲粒子物理实验室`（未计入 889/九书覆盖）

**回归保护**：R2/R3 点名目标词未回退——`unrecorded`/`unalienable`/`unsaleable`/`unseeable`、`ethical`、`ounce`、`append`、`donkey`、`charm`、`overall`、`lump`、`stir`、`curb`、`damp`、`everybody`、`corruption`、`decent`、`canvas`、`illustration`、`vehicle`、`container` 及 R2 目标词均由既有 R3/R4 单测与全扫 `targetedChecks`（`checksAllPass=true`）覆盖并通过。

## 三、任务 B：同类扩展清理与诚实台账

用自有扫描脚本 `scripts/r4-dict-risk-scan.mjs` 对全库及 pending/retained 高频/词书词做风险扫描（输出 `dict/risk-scan-before.json`、`dict/risk-scan-after.json`），逐词复核后新增/更新：

- 新增 29 个高频 889 已审词、48 个九书词（覆盖从 478/656 提升到 507/704），**每个新增 reviewed 都修改了源数据（中文/英文释义或领域行）**并写入 `r4ReviewedWords` 结论/依据，没有只改状态不改内容；
- 高频 pending 修复（除点名项外）：`halt`、`consent`、`esteem`、`ornament`、`counsel`、`curse`、`discipline`、`embrace`、`exile`、`fatigue`、`gamble`、`hint`、`levy`、`manufacture`、`perspective`、`strain`、`audio`、`encounter`、`hacker`、`joint`、`peter`、`fil`、`contaminate`、`frustrate`、`heritage` 等：补主词性/主英文义（如 `hacker` 原首义 “someone who plays golf poorly” → 计算机入侵者；`invalid` 原英文缺形容词“无效的”；`fil` 原英文为错误词源 “imp. of Fall”；`peter` 原英文仅人名而缺动词“逐渐消失”；`contaminate` 原英文仅放射性污染）；清理误挂 `[计]/[医]/[化]` 领域行（如 `apt` 的 3 条自动控制缩略语噪声、`heritage` 的 `[医] 遗传性`、`aim` 的 3 条计算机缩略语噪声）；
- 九书 pending 修复：`deadlock`、`lurk`、`reply`、`access`、`extract`、`revise`、`scare`、`earn`、`aim`、`provided`（原英文误列 give 过去分词）、`apt`、`awesome`、`adjacent`（去除英文中 “Conncecticut” 拼写错误示例）、`flirt`、`pity` 等；
- 已审 retained 词缺主英文义/生僻首义修复：`devise`、`grant`、`evolve`、`critical`、`invalid`、`heal`、`pity`，以及 `chase`（原首义为美国政治家人名/印刷金属框）、`chip`（原首义为原木浮标/牛粪干）、`keen`（原首义为挽歌）、`loan`、`flourish`、`boost`、`blend`、`display`、`dictate`、`lower`、`lag`、`claim`、`contact`、`contrast`、`exhaust` 等补主词性主英文义。

**台账诚实性（独立重新生成）**：

| 范围 | R4 基线 reviewed / pending | 本轮后 reviewed / pending | 比例 |
|---|---|---|---|
| 高频 889（cet4-frequency ∪ cet6-frequency 去重） | 478 / 411 | **507 / 382** | **57.03%**（R4 门槛 ≥478 达标） |
| 九书 10,180（11 本词书去重） | 656 / 9,524 | **704 / 9,476** | **6.92%**（R4 门槛 ≥656 达标） |
| 全库 58,226 | 0 / 58,226 | **0 / 58,226** | 如实未申报全库逐词审校 |

- `hasRetainedVerified=false`（`dict/independent-dict-summary.json`）。
- `scripts/dict-learner/r4-rework.mjs`：`r4Definitions=55`、`r4EnSenses=71`、`r4ReviewedWords=70`；`r4-enSenses` 均按每词最多 2 条主英文义取舍（`MAX_EN_SENSES=2`），例如 `plus`/`sour` 优先补 `prep./n.` 与 `adj./n.`，未把全部次要词性塞入英文栏。

## 四、任务 C：定点回归测试

在 `scripts/dict-learner.test.mjs` 新增测试：`R4: fixes blind-sample residual defects and protects main English senses`

- 覆盖 13 个点名词：每个词英文释义 ≥2 条且均有 `pos` + `meaning`；逐词断言中文禁用错义（`collaboration` 无 `通敌卖国者|奸细`；`vegetarian` 无 `食草动物`；`race` 无 `欧州` 且含 `欧洲高级通信研究开发计划`；`critical` 的 `危急的` 不超过 1 次且含 `危象的`）、必备主英文义与词性（`devise`/`grant`/`crawl`/`lobby`/`sour`/`plus`/`evolve`/`sensible`/`trash`）、`earn`/`CERN` 的 `欧州` 清零；
- 覆盖 R3 已修目标词回归保护（`ethical`、`ounce`、`append`、`canvas`、`illustration`、`vehicle`、`container`、`corruption`、`decent`、`overall`、`curb`、`damp`、`everybody` 等）。

结果：`npx vitest run scripts/dict-learner.test.mjs scripts/build-dict.test.mjs src/components/offline.test.ts` → **3 文件 / 44 项全部通过**（20 + 16 + 8；`logs/dict-unit-tests.log`）。

## 五、任务 D：重建、版本、结构与专项复扫

### 5.1 重建产物

- 构建命令：`node scripts/build-dict.mjs`（`logs/build-dict.log`，exit 0）
- 基础词典：`entryCount=58226`、`rankLimit=60000`、`buildDate=2026-12-21`（构建时 UTC 日期；本机日期 2026-12-22）
  - `meta.json` SHA-256：`eaf55a5f9fd6eba95bd8c0f8c7054653fdbf1c482472f09b51e81931f6590cd8`
  - 26 基础分片合计 **11,045,720 B**；含 meta+LICENSE 共 **11,049,249 B**（≤12,000,000；R4 基线 11,046,206 B，+3,043 B）
  - 最大分片 `s.json` **1,233,075 B**（≤1,500,000；R4 基线 1,232,875 B）
  - 26 基础分片哈希 **0 错配**；`ranked.txt` 58,226 行 / 658,255 B / SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`（未变）
- 扩展词典：**`version=ext-105ded126f18`**（R4 基线 `ext-5f85245b0fbb`），`entryCount=2144`，`totalBytes=746,078 B`（基线 746,064 B），最大分片 `100,922 B`，26 扩展分片哈希 **0 错配**
- `public/dict` 56 文件树哈希：**`4146fe8cc6dd8a56c8f11b866488a38125f56981a35b62c00d88551204e6b01e`**（与隔离 `--out-dir` 输出树及 `dist-prod/dict` 完全一致）
- 说明：扩展版本变化来自构建管线根据基础词典变化重新生成派生/词族关联字段；A6 派生链接仍为 2,280 条、全部 `同根派生` 白名单、0 悬空，反例干净、正例存在（`dict/full-scan.json`、`dict/independent-dict-summary.json`）。

### 5.2 结构扫描（全库 58,226，独立脚本副本）

| 指标 | R4 基线（验收报告/全扫） | 本轮后 | 结论 |
|---|---:|---:|---|
| `danglingEn` | 0 | **0** | 保持 |
| `oddQuotes` | 0 | **0** | 保持 |
| `parenIssues` | 0 | **0** | 保持 |
| `emptyEnMeaning` | 0 | **0** | 保持 |
| `emptyZhMeaning` | 0 | **0** | 保持 |
| `emptyPosSenses` | 0 | **0** | 保持 |
| `emptyEnPos` | 168 | **167** | 改善 1 |
| See-only（次/词/纯 See-only） | 41 / 40 / 39 | **41 / 40 / 39** | 不恶化 |
| `poslessArticleStarts` | 8 | **8** | 合法白名单保留 |
| 旧 IPA 规则十类计数 | 0 | **0** | 保持 |
| `targetedChecks`（R2/R3 定向检查） | 30/30 | **30/30，`checksAllPass=true`** | 通过 |
| `badCollocPos`（独立结构扫描） | 1（`reveal surprising trends` 合法 `v.` 误报） | **1（同）** | 非回归 |

- 证据：`dict/full-scan.json`、`logs/full-scan.log`、`dict/structure-scan.json`、`logs/structure-scan.log`。

### 5.3 独立审计与构建隔离

- `audit-dict-independent-r4.mjs`（自有种子 `zcode-r4-20261222-blind` / `zcode-r4-j05-20261222`，独立输出目录）：exit 0
  - 基底 58,226 词；预算/分片通过；哈希 0 错配；扩展 `ext-105ded126f18` 2,144 词、0 错配
  - A6：`totalDerivLinks=2280`、`nonCuratedRelationsCount=0`、`danglingTargetsCount=0`、`allNegativeClean=true`、`allPositivePresent=true`
  - 覆盖：高频 507/889、九书 704/10,180、全库 0/58,226、`hasRetainedVerified=false`
  - 证据：`dict/independent-dict-summary.json`、`dict/independent-blind-60.json`、`dict/independent-j05-36.json`、`logs/independent-dict-summary.log`
- `verify-dict-outdir-r4.mjs`：exit 0；`publicUnchanged=true`；`before=after=outTree` 56 文件 / `4146fe8c…`；`hasLicense=true`；`baseHashMetaOk=true`；`metaEntryCount=58226`；4,940 ms
  - 证据：`dict/build-outdir-check.json`、`logs/build-outdir.log`

### 5.4 D2 离线词典升级 / 回滚（端口 5571/5572，数据 5578/5579）

- 自有副本 `scripts/verify-d2-r4.mjs`（基于 R4 验收脚本改端口/临时目录/输出目录，未改原验收脚本）
- 结果：**11/11 通过**，`errors=[]`，469 个同源请求、零外域，覆盖旧代际 fixture → 新 `ext-105ded126f18` 升级、损坏新版回滚保留旧代际、双 meta/ranked 哈希一致、断网冷启动
- 证据：`d2-independent.json`、`logs/d2-r4.log`；脚本 `scripts/verify-d2-r4.mjs`

### 5.5 词典 UI Q04–Q07（端口 5573/5574，数据 5578/5579）

- 自有副本 `scripts/verify-dictionary-ui-r4.mjs`（基于 R4 验收脚本，改端口/临时目录/输出到本证据目录），并按任务书建议在阅读页点击前加入 600ms 阅读器布局就绪等待 + 滚动定位 `address` 后再取坐标 + 点击失败时重取坐标重试一次（仅测试脚本硬化，未改产品代码、未改验收原脚本）
- 结果：**28/28 通过**，`pageErrors=[]`，一次通过（无 `word card open` 超时）
- 证据：`ui-dictionary-report.json`、`logs/ui-dictionary-r4.log`、`UI-*.png` 截图（本证据目录根）

## 六、三条必跑命令与实际结果

| 命令 | 退出码 | 结果 | 日志路径 |
|---|---:|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` | `docs/reports/personal-agent-234-ZCode-rework-r4/logs/check.log` |
| `npm test` | 0 | **182 Test Files passed (182)**，**1,706 Tests passed (1,706)**，39.61s | `docs/reports/personal-agent-234-ZCode-rework-r4/logs/test.log` |
| `npm run build -- --outDir C:\Users\21715\AppData\Local\Temp\lo-zcode-r4-build\dist-prod --emptyOutDir` | 0 | 630 modules transformed，10.39s；`index-BXktiebM.js` 454.61 kB / gzip 156.70 kB；`dist-prod/dict` 56 文件哈希 `4146fe8c…` 与 `public/dict` 一致 | `docs/reports/personal-agent-234-ZCode-rework-r4/logs/build-prod.log` |

| 专项命令 | 退出码 | 结果 | 日志 |
|---|---:|---|---|
| 词典/离线单测（`npx vitest run scripts/dict-learner.test.mjs scripts/build-dict.test.mjs src/components/offline.test.ts`） | 0 | 3 文件 / 44 项通过 | `logs/dict-unit-tests.log` |
| `node scripts/dict-learner/export-audit.mjs --out docs/reports/personal-agent-234-ZCode-rework-r4/dict/ledger` | 0 | 自有台账生成；高频 507/382、九书 704/9,476、全库 0/58,226 | `logs/export-audit.log`、`dict/ledger/*` |
| `node scripts/full-scan-r4.mjs` | 0 | `checksAllPass=true`、结构计数见 5.2 | `logs/full-scan.log` |
| `node scripts/structure-scan-r4.mjs` | 0 | `danglingEn=0, oddQuotes=0, emptyPos=0, emptyEnPos=167, badCollocPos=1` | `logs/structure-scan.log` |
| `node scripts/audit-dict-independent-r4.mjs` | 0 | 见 5.3 | `logs/independent-dict-summary.log` |
| `node scripts/verify-dict-outdir-r4.mjs` | 0 | `publicUnchanged=true`，56 文件 `4146fe8c…` | `logs/build-outdir.log` |
| `node scripts/verify-d2-r4.mjs` | 0 | 11/11 | `logs/d2-r4.log` |
| `node scripts/verify-dictionary-ui-r4.mjs` | 0 | 28/28 | `logs/ui-dictionary-r4.log` |

端口自查：`netstat -ano | findstr "LISTENING" | findstr ":557"` 无监听残留（本窗口只清理自己启动的进程）。

## 七、已知问题、未完成项与说明

1. **全库语义审校仍非全量**：全库 58,226 词仍如实申报 `reviewed=0`；高频仍余 382 个 pending、九书仍余 9,476 个 pending。剩余未审词可能仍有 ECDICT 原生弱释义、生僻义或领域残留，不能把“结构通过/覆盖达标”当作“全库语义完成”。
2. **英文释义 2 条上限**：`MAX_EN_SENSES=2`，如 `plus`（中文 prep./adj./n./[计]，英文优先 prep./n.）、`sour`（英文优先 adj./n.，未列 v.）、`crawl`（中文名词行在前、英文动词行在前）仍会在自动风险诊断中显示词性/顺序提示，但已覆盖任务要求的主主义与禁用错义。
3. **保留的专业领域行**：`race`、`earn`、`plus`、`deadlock`、`CERN` 等保留的 `[计]` 行属于有意保留的专业义（`race` 已修正“欧洲”），不在本轮“错字/乱码/误挂”清理范围。
4. **并发窗口**：`npm run check`/`npm test`/`npm run build` 运行时，Codex 窗口同时在修改 `src/lib/agent/**`（包括 `authz.ts`）；`npm test` 的 182 文件/1,706 项包含其工作树改动。独立验收请以协调者冻结快照复跑三条命令。
5. **构建日期**：本机 2026-12-22 凌晨构建时 UTC 日期仍为 2026-12-21，所以 `meta.json` `buildDate=2026-12-21`；内容/哈希为最终版本。
6. **未做/不越界**：未做真实模型教学质量评测（B5 超出本窗口范围）；未修改 Agent/Coach/UI/契约/依赖；未触碰安装版与真实用户数据；零外部网络请求；不自我宣布验收通过。
