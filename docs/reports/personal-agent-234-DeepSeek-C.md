# LearningOS 第二、三、四阶段联合开发 · DeepSeek C 报告（词典质量、词本与离线可用性）

> 2026-12-21 · 窗口 DeepSeek C（`docs/requests/personal-agent-234/DEEPSEEK-C.md`）。  
> 基线 HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397` 加接手工作树已有未提交成果；本报告只记录本窗口实际修改与实测，不签署独立验收结论，不修改其他窗口成果，不执行 Git 暂存/提交/推送/还原，不安装依赖。

## 一、交付摘要

- **A6 派生关系**：移除 `scripts/dict-learner/extensions-data/word-families.mjs` 中按拼写/词干自动生成前后缀派生的规则，仅发布人工词族；派生链接从 6,136（含 3,960 条纯拼写推断）收缩为 **2,280 条全部人工词族**，`career/care`、`display/play`、`floor/flo`、`tense/intense`、`record/cord`、`present/represent` 等错误关系双向消失，`care→careful/careless`、`produce→product`、`decide→decision`、`judge→judgment`、`intense→intensity/intensify` 等人工正例保留。
- **A7 内容审校**：修正 `judgment`、`enrich`、`turnover`、`disable`、`extinction`、`invalid`、`odd`、`exhaustive`、`exhaustion`、`longer`、`cope`、`incentive`、`trigger`、`initiate`、`promotion`、`oven`、`celebrity` 等 80 个词书词条（其中高频 889 内 65 个），并修正 J05 分层抽查发现的 `employ`、`diversion`、`largely`、`vibrant`、`utter`、`tribute` 等。审校状态严格拆分为结构通过、语义已审、待核与异常标记，不再把未改词标为 `retained_verified`。
- **D2 离线词库**：`public/sw.js` 将基础 `meta.json` + 26 分片、`ranked.txt`、扩展 `ext/meta.json` + 26 分片作为同一 staged 代际缓存，逐个校验哈希并二次确认元数据未变后原子切换 `.active`；失败清理 staged 并保留旧代际；`learner-ext.ts`、`catalog.ts` 在词典更新时清除旧页内缓存。生产预览实测 **17/17**。
- **Q04–Q07 界面/词本实测**：真实浏览器走查 **28/28**（含 1280×800、1024×768、125% 等效缩放、键盘展开、Space 揭示、数字键评分、重开进度、双盲背、发音按钮、收藏持久化、分组/翻页、阅读查词卡、新词卡/列表）。
- **最终工程命令**：`npm run check` 0 errors/0 warnings；`npm test` 最终 **176 文件 / 1,368 项全部通过**；`npm run build -- --outDir dist-c` 成功（628 modules，16.58s）。
- **交接文件**：先落 `docs/requests/personal-agent-234/DICT-HANDOFF.md`，并在完成后回填最终版本清单、审校口径、D2/UI 实测与复现入口。

## 二、文件范围与权限边界

### 本窗口实际修改/新增

- 构建与审校脚本：`scripts/dict-learner.mjs`、`scripts/dict-learner/content-review.mjs`（新）、`scripts/dict-learner/extensions-data/word-families.mjs`、`extensions-data/collocations-g-p.mjs`、`extensions-data/examples-g-p.mjs`、`extensions-data/collocations-q-z.mjs`、`extensions-data/examples-q-z.mjs`、`scripts/dict-learner/export-audit.mjs`、`scripts/dict-learner.test.mjs`。
- 生成词典：`public/dict/**`（26 个基础分片与 `meta.json`、26 个扩展分片与 `ext/meta.json` 重建；`ranked.txt` 未变）。
- 离线：`public/sw.js`、`src/lib/dict/learner-ext.ts`、`src/lib/dict/catalog.ts`。
- 交接与证据：`docs/requests/personal-agent-234/DICT-HANDOFF.md`、`docs/reports/personal-agent-234-DeepSeek-C.md`、`docs/reports/personal-agent-234-DeepSeek-C/**`。
- 未修改：`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`src/views/EnglishView.svelte`、`src/components/english/coach/**`、`src/lib/english-coach*`、`src-tauri/**`、依赖/锁文件、打包配置；未修改任何旧报告/旧证据、Codex 验收材料或 Git 状态；未安装依赖。接手工作树原有词典/导航/Coach 修改全部保留。

### 最终版本清单（详见 `C/final-manifest.json`）

| 项目 | 最终值 |
|---|---|
| 基础词典 `meta.json` | `sourceBlob=0e527e22e0e0d22f012b0ed251a8dddd5891773b`，`entryCount=58226`，`buildDate=2026-12-21`，`rankLimit=60000`，SHA-256 `0a6bfc893628747d2b75c85200ce72ecdaefef0d43e917fbba10de715b205099` |
| 基础 26 分片 | 合计 10,974,897 B；加 meta（2,466 B）+ LICENSE（1,063 B）= **10,978,426 B**（≤12,000,000）；最大 `s.json` **1,225,427 B**（≤1,500,000）；含 `ranked.txt` 全目录 11,636,681 B |
| `ranked.txt` | 58,227 行、658,255 B，SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`（未改变） |
| 扩展包 `ext/meta.json` | `version=ext-adb5019126d8`，`entryCount=2144`，`totalBytes=745930`，`largestShardBytes=100918`，`buildDate=2026-12-21`，SHA-256 `99c7bbf27424fe30eedc919f8817b03fe57220a23c3e8905edcb64ba07f78fb0` |
| 重复构建 | 56 个基础/扩展文件连续重建 SHA-256 全部一致（`C/determinism-report.json`） |

## 三、A6：从生成规则上修复派生关系

- **根因**：`word-families.mjs` 对 10,180 词书词循环套用前后缀剥离规则（同首三字母/直接去 `un-/dis-/re-/in-/im-/il-/ir-/over-/under-/mis-` 等）并将结果双向发布，导致拼写巧合被当成词源关系。
- **修复**：删除全部自动前后缀/词干规则与规则表，仅保留带人工校验的词族清单；增加 `care` 人工词族与 `judge/judgment`、`rich/enrich`、`valid/invalid`、`odd/oddly/oddity/odds`、`extinct/extinction`、`exhaust/exhaustion/exhaustive` 等有依据词族，并扩充已知假阳性保护名单。未针对单个词打补丁绕过规则。
- **重建结果**：`derivations-diff.json`：旧 6,136 条（3,960 条算法推断）+ 新 2,280 条（0 条算法推断）；移除 3,964 条、新增 108 条人工关系；控制对正向/反向检查全部 `false`：
  `career↔care`、`display↔play`、`floor↔flo`、`tense↔intense`、`career↔careerism`、`record↔cord`、`present↔represent`。
- **正例保留**：`care→careful/careless`、`produce→product`、`decide→decision`、`apply→application`、`judgment→judge`、`intense→intensity/intensify`、`extinction→extinct`。
- **测试**：`scripts/dict-learner.test.mjs` 新增 A6 回归（7 项中的第 6 项）：已移除误连、保留人工正例、所有已发布派生目标均为真实词头且 relation 仅 `同根派生*`；旧 5 项断言全部保留并更新覆盖阈值为真实值。

## 四、A7：审校台账、覆盖与待核严格分离

### 1. 修订与重点条目

新增 `scripts/dict-learner/content-review.mjs` 作为本轮人工审校台账与修订入口，由 `dict-learner.mjs` 在结构清洗前应用：

- `judgment`：首义改为“判断，判断力；看法，评价；判决，裁决”，移除误置 `[医]` 标签，与 `Good judgment`、`exercise sound judgment`、`pass judgment on` 及例句一致。
- `enrich`：首义改为“丰富，充实；使富裕，使富足；使肥沃”，与 `enrich vocabulary / life` 及例句一致。
- `turnover`：首义改为“营业额，成交额；人员流动率，更替率；周转，流通；翻倒，翻转；半圆酥饼”，保留 `adj. 可翻转的`；补充原创搭配与双语例句（营业额/员工流动率）。
- 同类首义/词性/标签/缺义修复：`disable`、`extinction`、`invalid`（含主音标 `ɪnˈvælɪd` 与扩展异读）、`odd`（并改掉误用 `against all odds` 的例句）、`exhaustive`、`exhaustion`、`valid`、`longer`（修复异常拼接音标）、`cruise`、`dispute`、`cope`、`incentive`、`trigger`、`offender`、`fertile`、`economist`、`ethnic`、`initiate`、`highlight`、`mood`、`perception`、`promotion`、`genius`、`ensure`、`younger`、`infrastructure`、`implement`、`remarkable`、`ditch`、`assure`、`exclude`、`council`、`additional`、`liter`、`tribe`、`mode`、`current`、`online`、`code`、`device`、`negative`、`mere`、`remedy`、`sustainability`、`loan`、`orient`、`colony`、`internal`、`involve`、`profitable`、`frustration`、`dean`、`fraction`、`commerce`、`likeness`、`glow`、`cafe`（音标 `ˈkæfeɪ`）、`impact`、`eyebrow`、`expertise`、`oven`（去除“子宫”误义）、`revenue`、`celebrity`（音标 `səˈlebrəti`）、`marine`、`dependent`、`charity`、`diplomat`、`excess`、`gorgeous`、`conceal`，以及 J05 抽查的 `employ`、`diversion`、`largely`、`vibrant`、`utter`、`tribute`、`cute`、`organ`、`interface`、`holder`、`magnificent`。
- 本轮修改词书范围 80 词（高频 889 内 65 词）；接手工作树既有修改 1,007（词书）/169（889）单列为继承，未计作本轮新增。

### 2. 三口径与分离统计

`scripts/dict-learner/export-audit.mjs` 已重写为输出到独立 C 证据目录，不再覆盖旧 `english-joint-Antigravity` 证据；同一份台账明确分列：

| 口径 | 结构检查 | 语义审校 | 扩展覆盖（独立列） | 本轮变更 |
|---|---|---|---|---|
| 高频 889（cet4-frequency ∪ cet6-frequency 去重） | 通过 **889/889**；1 条缺音标仅 `wil`（异常标记，不伪造） | **已审 116 / 待核 773**（65 本轮修订并审校、24 复核保留、160 既有修订待核单列、635 待核、5 异常） | 873 覆盖（搭配 865、例句 866、派生 189、辨析 69、僻义 11、读音 17、异常 5） | 65 词（继承 169 不计新增） |
| 11 本词书去重 10,180 | 通过 **10,180/10,180**；1 条既有重复义项 `layering` 提示 | **已审 198 / 待核 9,982** | 1,992 覆盖（搭配 901、例句 902、派生 912、辨析 365、僻义 136、读音 104、异常 9） | 80 词（继承 1,007 不计新增） |
| 全库 58,226（仅结构/回归） | 通过 43,115；残差：缺音标 10,654、无词性 7,172、仅领域义 3,877、重复义 50；异常音标 0 | **不申报任何逐词语义已审**（58,226 全部待核） | 2,138 覆盖（仅作统计） | 80 词 |

- **覆盖下降说明**：旧扩展覆盖 4,318（889 为 874）主要来自算法拼写派生；按 A6 卸载这类关系后 2,766 个仅靠派生才进入扩展的词条退出，覆盖降为 1,992（889 仅少 1 词）；这是隔离未核验数据的预期结果。例句/搭配覆盖反增至 902/901（补充 `turnover`）。
- 逐项台账：`C/high-freq-889-ledger.json`（889 条每条含 `structure`、`semanticReview.status/conclusion/basis`、`extensionFields`、`before/after`）、`C/wordbooks-10180-ledger.json`（10,180 条）；`audit-summary.json` 不再出现 `retained_verified`。
- **盲抽**：`C/blind-sample.json` 使用种子 `learningos-r2-2026-12-21`，按 `sha256(seed|word)` 从 889 抽取 30 修订 / 20 保留 / 10 风险共 **60 个不重复词**，全部已逐条记录结论（未审 0）；保留方法供 B 独立复算。
- **J05 其余词书分层样本**：`C/j05-book-sample.json` 使用种子 `learningos-j05-r2-2026-12-21`，其余 9 本逻辑词书各 8 词（排除 889、全局去重）共 **72 词**，全部记录结论并纳入台账；发现并修复的阻断/明显问题见上，其余主要为领域标签冗余等非阻断措辞建议（如 `prompt` 的 `[计]` 提示符与普通义、`courtesy`/`idea`/`electoral`/`interface` 的重复标签），另列建议不改断言。

## 五、D2：离线词库版本化缓存与升级

- `public/sw.js`：
  - 固定世代所需全部资源：`dict/meta.json`、26 个 `dict/[a-z].json`、`dict/ranked.txt`、`dict/ext/meta.json`、26 个 `dict/ext/[a-z].json`、`dict/.version`。
  - 每次更新先取两套 meta + `ranked.txt`，验证基础/扩展分片 SHA-256（扩展 hash 兼容字母键与 `a.json` 键），全部写入新的 `lo-dict-<uuid>` 缓存；仅在所有资源成功且二次拉取 meta/ranked 未变化后，才更新 `lo-dict` 中的 `dict/.active` 指针。失败删除 staged 缓存并保留旧 `.active`。
  - 成功后清理旧代际缓存，并 `postMessage('dictionary-updated')`；`fetch` 仅拦截同源 `dict/**` 上述资源（不扩大远程网页缓存权限；页面壳/语音缓存逻辑保持原样）。
- 页面辅助：`src/lib/dict/learner-ext.ts` 在 `dictionary-updated` 时清内存并删除旧 `lo-dict-ext-v1` 回退；`catalog.ts` 清排名索引缓存。
- **生产预览实测**（`C/scripts/verify-d2.mjs`，隔离 `dist-c` 副本、全新 profile、CDP，`LO_DATA_PORT=5558`/`LO_GATEWAY_PORT=5559` 关闭、`Network.setCacheDisabled(true)`、断网时直接停止 preview 服务）：**17/17**：
  1. Service Worker 安装接管；联网缓存基础 26 + 扩展 26 分片、`ranked.txt`、双 meta；
  2. 分片 A 哈希与 meta 一致；旧词典 `ext-bedcbcbe479c` 缓存成功；
  3. 联网搜索展开 `address`（基础释义+扩展搭配）；停服务后断网冷启动重载仍可搜索展开 `address`，无词库加载失败；
  4. 哈希不符的中断更新返回 `ok:false`，`.active` 指针与旧代际缓存不变、无 staged 残留，断网仍读旧词典；
  5. 换成有效新词典后更新 `ok:true`，新代际缓存 meta/ranked/分片哈希与交付文件一致，旧代际被清理；
  6. 升级成功后断网可见 `judgment` 新释义“判断，判断力；判决，裁决”，`address` 仍可查；全程无外域请求。
- 证据：`C/d2-offline-report.json`、`C/D2-01..04-*.png`、`C/logs/d2-walk.log`。
- 未修改 `src/components/offline.svelte.ts`（不在 C 窗口权限）；现有 `refreshDictionaryStatus()` 只统计基础 26 分片，行为仍正确（当前 active 缓存含 26 个基础分片同名键）。

## 六、Q04–Q07 / 词本与界面走查

`C/scripts/verify-dictionary-ui.mjs` 使用隔离 dev Vite（5550）+ 全新 Chromium profile + 合成文章/生词/词书种子，实测 **28/28**：

- **Q04**：`wil` 查词 `phonetic==''`、不伪造音标、异常说明指向 `willing`；空音标不渲染空斜线（`phoneticText` 及组件测试）；`reservior` 不伪造音标由数据测试守护。
- **Q05**：词库列表摘要按数据顺序展示“地址；演说 / 处理，应对；向……讲话”；详情常用义、专业释义折叠、分词性读音、英文释义、常见搭配/双语例句分区块；长单词 `characteristically` 完整展开；真实点击阅读页 `address` 打开查词卡，显示基础+扩展+语境匹配与关闭入口；新词学习页卡片/列表可切换并展开释义。
- **Q06**：复习卡片揭示前无中文答案；Space 揭示、数字键 3 评分、词本词条与累计次数保留；重开后已评分词 `reps=1` 且不再到期；双向列表背词（英文/中文）揭示前无音标/发音/答案泄漏，中文侧 `blindZhPrompt` 去英文提示；键盘焦点 + Enter 揭示行并出现发音按钮；词库点击收藏真实写入词本并更新按钮；词库分组与上一页/下一页翻页可用（2967 页）；旧收藏快照/进度由现有持久化测试守护。
- **Q07**：1280×800、1024×768、125% 等效（819×614@1.25）下词库长单词详情与复习页无横向溢出；`details > summary` 可键盘聚焦（`tabIndex=0`）并 Enter 展开；`.row-toggle` 存在 `:focus-visible` 样式；组件已有 `overflow-wrap:anywhere` 与 `@media (max-width:719px)` 规则。
- 证据：`C/ui-dictionary-report.json`、`C/UI-*.png`、`C/logs/ui-walk.log`；走查期间无未捕获页面异常。
- 未修改 `DictionaryBrowser.svelte` / `WordCard.svelte` / `VocabView` / `WordsView` / `ReviewView` 等界面代码（接手工作树实现已满足断言），保留导航与复习分流。

## 七、J05 与 Q01–Q10 验证结论

| 编号 | 本窗口自测结论 | 依据 / 说明 |
|---|---|---|
| Q01 | **通过（C 可复查台账）** | 889 / 10,180 / 58,226 三口径分离；889 条每条有结论；解析键与变更名单见 `changes-this-round.json`、台账；本轮 65/80 与继承 169/1,007 分开，重复词位按唯一词计数 |
| Q02 | **通过（已审重点 + 抽样范围）** | `judgment`、`enrich`、`turnover`、`address`、`approach` 等重点多义词已修/复核；其余 773 高频词仍明确标待核，不冒充全量已审 |
| Q03 | **待 B/Codex 独立盲抽** | C 已冻结种子 `learningos-r2-2026-12-21`、60 词名单并逐条记录复核；独立盲抽由 B/验收窗口执行，C 不自签 |
| Q04 | **通过（C 实测）** | `wil` 缺音标不显示空斜线、异常建议 `willing`；`abnormalIpa=0`；旧 207 音标补充与异常保护测试保留 |
| Q05 | **通过（C 实测）** | 列表、详情、查词卡、新词卡片/列表、长释义/专业义与英文义分离见 UI 28/28 |
| Q06 | **通过（C 实测）** | 双向盲背、Space/数字键/Enter 键盘、发音按钮、收藏、翻页/分组、重开进度、旧快照保护见 UI + 组件测试 |
| Q07 | **通过（C 实测）** | 1280×800、1024×768、125% 等效无横向溢出；键盘聚焦/展开与 focus-visible 通过 |
| Q08 | **通过** | 基础/扩展各 26 分片 meta 哈希实测一致；预算 10,974,897/单分片 1,225,427；重复构建 56 文件 SHA-256 全一致（`determinism-report.json`、`final-manifest.json`） |
| Q09 | **通过（C 自测，A 独立复核待做）** | 生产预览断网冷启动、旧词典升级、中断保留旧版、成功切换与无外域请求 17/17；未配置 AI 场景下词典可用 |
| Q10 | **通过** | `npm run check` 0/0；`npm test` 最终 176 文件 1368 项全通过；`npm run build -- --outDir dist-c` 成功；边界见下 |
| J05 | **C 自测通过；独立抽查/复核待做** | 断网/旧数据升级后 `address`/`judgment` 查词与扩展内容通过；其余 9 本词书 72 词分层样本见 `j05-book-sample.json`；J01–J04 非本窗口范围，未改 Coach |

## 八、最终命令与结果（均在最终代码/词典上）

| 命令 | 退出码 | 实际结果 | 日志 |
|---|---|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` | `C/logs/check.log` |
| `npm test` | 0 | **176 个测试文件 / 1,368 项全部通过**（50.19s） | `C/logs/test-final-pass.log` |
| `npm run build -- --outDir dist-c` | 0 | 628 modules，built in 16.58s；主入口 `index-hLs8ajcJ.js` 454.20 kB（gzip 156.54 kB），`pdf` 414.89 kB；保留 400 kB 分块告警 | `C/logs/build.log` |
| `node scripts/dict-learner/export-audit.mjs --before <快照> --out docs/reports/personal-agent-234-DeepSeek-C` | 0 | 生成三口径台账、60 词盲抽、72 词 J05 分层样本 | `C/audit-summary.json` 等 |
| `node .../check-determinism.mjs`（临时复现脚本） | 0 | 56 文件重建哈希一致 | `C/determinism-report.json` |
| `node docs/reports/personal-agent-234-DeepSeek-C/scripts/verify-d2.mjs` | 0 | **17/17** | `C/logs/d2-walk.log` |
| `node docs/reports/personal-agent-234-DeepSeek-C/scripts/verify-dictionary-ui.mjs` | 0 | **28/28** | `C/logs/ui-walk.log` |

**并行说明与失败重试记录（如实保留）**：
- 首轮 `npm test` 中 `src/lib/study-browser/browser.test.ts` 在并行负载下触发 5s 超时（单跑该文件 11/11 通过，593ms）；日志 `test-first-run-timeout.log`。
- J05 复测轮次一次 `npm test` 中 `src/lib/stats.test.ts` 的性能阈值断言 69.7ms > 50ms 失败；重跑全量通过；日志 `test-stats-flake.log` 与 `test-final-pass.log`。
- 一次 `npm run check` 曾报其他窗口新增未跟踪文件 `src/components/study-browser/StudyBrowserPanel.svelte` 的 `proposal` 可能为 null（非 C 权限，未修改）；该窗口随后修正，最终 `check.log` 为 0 errors/0 warnings。
- 构建按 PLAN 建议使用隔离输出 `dist-c`（`npm run build -- --outDir dist-c`），未与其他窗口共用 default `dist`；未修改打包配置。

## 九、未完成 / 已知限制与待验事项

1. **语义审校仍未覆盖全量**：高频 889 中 773 词、词书 10,180 中 9,982 词明确标为待核，未冒充已审；全库 58,226 未做逐词语义审校（结构残差见第四节）。盲抽样本中发现的非阻断措辞/标签建议（如 `enrol` 可补“报名参加”、`evolutionary` 首义“展开的”可优化、部分重复领域标签）保留原状或仅记录，未改断言。
2. **扩展覆盖下降是 A6 的必然取舍**：覆盖 4,318→1,992（889 874→873），因为卸载未核验拼写派生；不能把覆盖下降解释为语义审校；例句/搭配/辨析等保留。
3. **独立复验未由本窗口完成**：Q03 盲抽由 B/验收窗口独立执行；Q09 离线行为请 A 按 `DICT-HANDOFF.md` 第四节复核；本报告不自签最终验收。
4. **未实测真实环境**：词典 UI 走查在隔离 Chromium（dev Vite）完成，D2 在隔离 Chromium 生产预览完成；未在安装版 Tauri/WebView2 实测离线升级/声音输出/真实语音包；未调用真实外部模型或读取真实用户数据/密钥；真实发音音频质量不在本轮断言范围。
5. **Q05–Q07 的样式与导航**：未改写现有界面实现；`DictionaryBrowser` 默认筛选仍为 `cet4`（用户可切换），`refreshDictionaryStatus` 仅计基础 26 分片（不影响断网查词，若 A 需要展示扩展分片计数可另提共享文件补丁）。
6. **J01–J04** 属其他窗口（Coach 界面/核心），本窗口未改其代码，也未代其签署结论。

## 十、证据索引（`docs/reports/personal-agent-234-DeepSeek-C/`）

- 台账/统计：`audit-summary.json`、`high-freq-889-ledger.json`、`wordbooks-10180-ledger.json`、`changes-this-round.json`、`derivations-diff.json`、`blind-sample.json`、`j05-book-sample.json`、`determinism-report.json`、`final-manifest.json`。
- 离线：`d2-offline-report.json`、`D2-01-online-address.png`、`D2-02-offline-address.png`、`D2-03-interrupted-old-retained.png`、`D2-04-upgraded-offline-judgment.png`。
- 界面：`ui-dictionary-report.json`、`UI-Q05-address-1280.png`、`UI-Q05-vocab-card.png`、`UI-Q05-reading-wordcard.png`、`UI-Q06-review-revealed.png`、`UI-Q06-list-zh-blind.png`、`UI-Q07-1024-long-word.png`、`UI-Q07-1024-review.png`、`UI-Q07-125pct-long-word.png`、`UI-Q07-keyboard-detail.png`（Q04 `wil` 为 API 数据/规则断言，未单列截图）。
- 脚本：`scripts/verify-d2.mjs`、`scripts/verify-dictionary-ui.mjs`。
- 日志：`logs/check.log`、`logs/test-final-pass.log`、`logs/test-first-run-timeout.log`、`logs/test-stats-flake.log`、`logs/build.log`、`logs/d2-walk.log`、`logs/ui-walk.log`、`logs/git-status-full.txt`。
- 结束状态：Vite 5550/5551、CDP 5553、数据/网关 5558/5559 已释放；未残留本窗口启动的 preview、Chrome（profile-d2/profile-ui）或 Vite 进程；临时目录保留在 `%TEMP%\lo-dict-c\` 供复核。
