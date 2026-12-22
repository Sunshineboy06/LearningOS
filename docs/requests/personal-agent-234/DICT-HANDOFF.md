# DICT-HANDOFF · DeepSeek C 词典、词本与离线词库交接

> 2026-12-21 · 窗口 DeepSeek C（词典生成与展示、内容审校、A6–A7、D2）。  
> 本文件为跨窗口交接与验收入口，先行提供当前基线；A6/A7/D2 完成重建后，本文件末尾的「最终版本清单与验证入口」会回填实际结果，不改变已有接口约定。

## 一、范围与权限边界

- 独占文件：`scripts/build-dict.mjs`、`scripts/dict-learner*`、`public/dict/**`、`src/lib/dict/**`、`src/components/english/DictionaryBrowser.svelte`、`src/components/english/dictionary/**`、`src/components/WordCard.svelte`、`src/components/VocabListStudy.svelte`、对应测试、`src/views/VocabView.svelte`、`src/views/WordsView.svelte`、`src/views/ReviewView.svelte`。
- D2 的 `public/sw.js` 由本窗口按已有权限修改；不修改 `vite.config.ts`、`package.json`、依赖、`src/lib/types.ts`、`src/lib/index.ts`、EnglishView、Coach 组件、桌面层或用户数据库。
- 不操作 Git 暂存/提交/推送/还原；不安装依赖；不读取真实密钥或个人学习数据。
- 基线：HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397`，工作区保留原有未提交英语/词典/导航成果；A6/A7/D2 均在此工作区上增量修改并重建 `public/dict/**`。

## 二、给 Antigravity 的导出需求

- **无需新增公共契约导出**。词典与离线层继续只通过 `src/lib/index.ts` 现有入口提供能力：`lookup(word)`、`lookupLearnerExtension(word)`、`getDictLearnerMeta()`、`lookupWithLearnerDetails(word, opts?)`、`matchContextSense(entry, sentence, ext?)`；学习词本继续使用既有 `saveWord` / `unsaveWord` / `getSavedWord` 等接口。
- 请保持 `DictEntry`、`LookupResult`、`DictLearnerExtension`、`DictLearnerExtMeta` 现有字段形状；本窗口只调整数据文件与 SW 离线缓存，不要求改类型。
- D2 的离线一致性由 `public/sw.js` 统一管理：基础 `meta.json` + `a-z.json`、`ranked.txt`、扩展 `ext/meta.json` + `ext/a-z.json` 必须在同一次提交式缓存中全部成功后才切换 `.active` 指针；失败保留上一代。页面侧 `src/lib/dict/catalog.ts` 与 `src/lib/dict/learner-ext.ts` 已在现有接口内消费这些资源，不需要 Antigravity 改公共接口。
- 如核心后续需要暴露「当前离线词典版本」或修改 `offline.svelte.ts` 的统计口径（当前 `refreshDictionaryStatus()` 只计 26 个基础分片），请由 Antigravity 在本人报告中确认；本窗口不越权改该共享文件，D2 验收以 SW 缓存实际内容与断网行为为准。

## 三、给 DeepSeek B 的词典调用与盲抽方法

### 1. 正确调用方式

- 全部通过 `src/lib/index.ts`，不要深导入 `src/lib/dict/**`：
  - 查词：`const res = await lookup(word)`；结果是 `{ query, entry: { word, phonetic, senses, enSenses, tags, forms, ... }, via }`。`entry` 为 `null` 表示未命中。
  - 扩展：`const ext = await lookupLearnerExtension(word)`；可读取 `examples`、`collocations`、`secondarySenses`、`confusables`、`derivations`、`pronunciations`、`anomaly`。扩展缺失或离线时应返回 `null`，不得阻塞基础查词。
  - 富查词（含扩展/语境）：`const rich = await lookupWithLearnerDetails(word, opts)`。
  - 版本：`const meta = await getDictLearnerMeta()`，当前基线版本字段为 `ext-bedcbcbe479c`（重建后更新）。
- 展示顺序以数据顺序为准，不在 UI/B 侧重排或硬编码修正；`src/components/english/dictionary/senses.ts` 负责普通义/领域义与摘要规则。专业义标签与英文释义分开呈现；无音标时不显示空斜线。

### 2. A7/Q03 盲抽方法（B 独立执行）

- **抽样域**：`cet4-frequency`（527）∪ `cet6-frequency`（500）按去重键合并的 **889 词**；不重复计数同词多词位。不要抽到 10,180 词书并集或全库 58,226 词作为替代。
- **抽样种子**：`learningos-r2-2026-12-21`（交付后会冻结在 `docs/reports/personal-agent-234-DeepSeek-C/` 的审校台账与抽样 JSON 中；B 可按同种子复算并与名单比对）。
- **排序函数**：对范围内每个词计算 `sha256(seed + '|' + word)` 的十六进制字符串，按字典序升序排列（同种子可复现）。先排除共同对照/明确修复词（`judgment`、`enrich`、`turnover`、`career`、`display`、`floor`、`tense`、`address`、`approach`、`record`、`present`、`can`、`will`、`mean`、`issue`、`download`、`laptop`、`funding`、`affordable`、`APP`、`China`、`polish`、`Polish`、`wil`、`mis`、`com`、`cal`、`pre`、`reservior`）。
- **三组抽 30 / 20 / 10 个不重复词**：
  1. `revised`（本轮修订）：30 个；
  2. `retained`（保留原义/既有修正）：20 个；
  3. `risk`（高风险：多义、带领域标签、规则清洗、异常标记、例句/首义可疑等）：10 个。
  组内不足时全查；缺额从其他组补足；三组不重复。样本清单、种子和分组定义写入 C 的审校台账，B 独立核对每条：
  - 词头是否正确、词性是否匹配、首义是否常用义、是否有重要遗漏；
  - 读音（不新造、不套用原形，注意大小写/多音）；
  - 例句与所标义项/词性是否一致（有扩展例句时逐条核对）。
- **判定纪律**：结构检查/哈希通过只代表结构，不代表逐词语义已审。若发现错误词头、首义误导、明显错音、丢学习记录、盲背泄漏或无法查词，列为阻断并回查同组；B 的抽查结论与争议项请写回 `COACH-HANDOFF.md` 或单独报告，不要改 C 的字典数据。

## 四、给 DeepSeek A 的离线验证入口与版本清单

### 1. 入口与步骤（生产预览）

1. 在仓库根目录执行新构建（建议隔离输出，避免与其他窗口 `dist` 冲突）：
   `npm run build -- --outDir dist-c`；随后启动生产预览 `node node_modules/vite/bin/vite.js preview --outDir dist-c --port 5551 --strictPort --host 127.0.0.1`（端口在 C 窗口 5550–5559 段内；不要与 C 的 5550 开发/构建验证同时占用同一目录）。
2. 全新无头 Chrome 上下文打开 `http://127.0.0.1:5551/#/words`，确认 Service Worker 已 `activated` 且 `navigator.serviceWorker.controller` 存在。
3. 联网状态下搜索 `address`，展开详情（加载 `dict/a.json`、`dict/ext/a.json`、`dict/meta.json`、`dict/ext/meta.json`、`dict/ranked.txt`），确认缓存中存在全部 26 个基础分片、26 个扩展分片、两份 meta 与 `ranked.txt`，且 `.active` 指向一个完整代际。
4. 通过 DevTools/CDP 设 `Network.emulateNetworkConditions(offline)`（或断网）后**冷启动/重载**页面，再次搜索并展开 `address`；应能读取基础释义、扩展例句/搭配与列表索引，无 `dict/ranked.txt` 加载失败；不得依赖普通 HTTP 缓存。
5. 升级/中断验证：在联网状态下制造一次更新（旧缓存代际存在、meta/分片版本变化或请求被阻断/哈希不符），验证中断时旧代际仍可读、指针不切换；再次完整联网更新成功后 `.active` 指向新代际，基础/扩展 meta/分片/ranked 全部来自同一版本且可离线复读 `address`。
6. 不扩大远程网页缓存权限；SW 只拦截同源 `dict/**` 与既有壳/语音资源。

### 2. 接手时版本清单（基线）

| 项目 | 接手时值 |
|---|---|
| 基础词典 `public/dict/meta.json` | `sourceBlob=0e527e22e0e0d22f012b0ed251a8dddd5891773b`，`entryCount=58226`，`buildDate=2026-12-20`，`rankLimit=60000` |
| 基础分片 | 26 个 `a.json`–`z.json`，合计 11,636,251 B（含 meta/LICENSE/ranked），最大单分片 1,225,424 B；预算 12,000,000 B / 单分片 1,500,000 B |
| `dict/ranked.txt` | 58,227 行（1 行表头 + 58,226 词），658,255 B，SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1` |
| 扩展包 `public/dict/ext/meta.json` | `version=ext-bedcbcbe479c`，`entryCount=4902`，`totalBytes=1212612`，`buildDate=2026-12-20`，26 个 `a.json`–`z.json` 分片 |
| 扩展覆盖（基线） | 高频 889 覆盖 874（搭配 865、例句 866、派生 462、辨析 69、熟词僻义 11、读音 17、异常 5）；词书 10,180 覆盖 4,318（搭配 900、例句 901、派生 3,679、辨析 365、熟词僻义 136、读音 104、异常 9） |
| 既有审计问题 | `retained_verified` 把 718/889 与 9,171/10,180 未改动词当作已审；A6 派生含拼写误连（career/care、display/play、floor/flo、tense/intense 等）；A7 `judgment`、`enrich`、`turnover` 首义/词性/例句需修正 |

## 五、A6 / A7 / D2 完成后的最终版本清单（2026-12-21 回填）

### 1. 基础词典与索引

| 项目 | 最终值 |
|---|---|
| `public/dict/meta.json` | `sourceBlob=0e527e22e0e0d22f012b0ed251a8dddd5891773b`，`entryCount=58226`，`buildDate=2026-12-21`，`rankLimit=60000`，SHA-256 `0a6bfc893628747d2b75c85200ce72ecdaefef0d43e917fbba10de715b205099` |
| 26 个基础分片 | 合计 **10,974,897 B**；加 meta（2,466 B）与 LICENSE（1,063 B）共 **10,978,426 B**（≤12,000,000 B）；最大单分片 `s.json` **1,225,427 B**（≤1,500,000 B）；含 `ranked.txt` 全目录 11,636,681 B |
| `public/dict/ranked.txt` | 未改变：58,227 行、658,255 B、SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1` |
| 重复构建 | 同源输入连续重建 56 个基础/扩展文件 SHA-256 **全部一致**（`C/determinism-report.json`） |

### 2. 扩展包（A6 修复与 A7 修订后）

| 项目 | 最终值 |
|---|---|
| `public/dict/ext/meta.json` | `version=ext-adb5019126d8`，`entryCount=2144`，`totalBytes=745930`，`largestShardBytes=100918`，`buildDate=2026-12-21`，SHA-256 `99c7bbf27424fe30eedc919f8817b03fe57220a23c3e8905edcb64ba07f78fb0` |
| 派生关系 | 修复前 6,136 条（其中 3,960 条为简单前后缀/词干拼写推断）；最终 **2,280 条全部来自人工词族**（`oldAlgorithmicLike=3960 → newAlgorithmicLike=0`）；`career→care/care→career`、`display→play/play→display`、`floor→flo/flo→floor`、`tense→intense/intense→tense`、`record→cord`、`present→represent` 等均为 false；保留 `care→careful/careless`、`produce→product`、`decide→decision`、`judge→judgment`、`intense→intensity/intensify` 等人工正例 |
| 扩展覆盖（结构口径，不等于语义已审） | 高频 889 覆盖 873（搭配 865、例句 866、派生 189、辨析 69、熟词僻义 11、读音 17、异常 5）；词书 10,180 覆盖 1,992（搭配 901、例句 902、派生 912、辨析 365、熟词僻义 136、读音 104、异常 9）。覆盖下降来自按 A6 卸载 2,766 个仅靠拼写派生才进入扩展的词条，已在 `ext/meta.json` 与 `audit-summary.json` 如实披露 |
| 本轮基础词条修订 | 词书范围 **80** 个词条（高频 889 内 **65** 个）修改释义/音标；含 `judgment`、`enrich`、`turnover`、`disable`、`extinction`、`invalid`、`odd`、`exhaustive`、`exhaustion`、`longer`、`cope`、`incentive`、`trigger`、`initiate`、`promotion`、`oven`、`celebrity`、`cafe` 及 J05 抽查修正的 `employ`、`diversion`、`largely`、`vibrant`、`utter`、`tribute` 等；接手工作树既有的 169（889 内）/ 1,007（10,180 内）修改单列为继承，不计本轮新增 |

### 3. 审校台账与盲抽

- 审校脚本：`node scripts/dict-learner/export-audit.mjs --before <接手快照目录> --out docs/reports/personal-agent-234-DeepSeek-C`；输出 `audit-summary.json`、`high-freq-889-ledger.json`（889 条逐项结论）、`wordbooks-10180-ledger.json`（10,180 条）、`changes-this-round.json`、`derivations-diff.json`、`blind-sample.json`、`j05-book-sample.json`。
- 结构/语义严格分列：889 高频结构通过 **889/889**，但逐词语义 **已审 116 / 待核 773**（含 65 本轮修订并审校、24 本轮复核保留、160 既有修订但语义单列、635 待逐词语义核实、5 异常标记）；10,180 词书结构通过 **10,180/10,180**（1 条既有重复义项 `layering` 保留提示），语义 **已审 198 / 待核 9,982**；全库 58,226 只做结构与回归统计（未申报任何逐词语义已审）。
- 盲抽样本：种子 `learningos-r2-2026-12-21`，从 889 词中按 `sha256(seed|word)` 取 30 修订 / 20 保留 / 10 风险共 **60 个不重复词**，已全部逐条记录复核结论（见 `blind-sample.json` 与台账 `semanticReview`）；B 独立抽查请按第四节方法复算并对争议项回传。
- J05 其余词书分层样本：种子 `learningos-j05-r2-2026-12-21`，其余 9 本逻辑词书各 8 词（排除 889 高频集、全局去重）共 **72 个不重复词**，均已逐条记录结论（`j05-book-sample.json`，对应台账 `semanticReview` 已更新）。

### 4. D2 与界面实测

- `public/sw.js` 最终把基础 `meta.json` + 26 分片、`ranked.txt`、`ext/meta.json` + 26 分片纳入同一 staged 代际，逐个校验 SHA-256，全部完成且二次核对未变更后原子切换 `.active`；失败删除 staged 并保留旧代际；`learner-ext.ts` / `catalog.ts` 在 `dictionary-updated`/`controllerchange` 清理旧页内缓存。不扩大远程网页缓存范围。
- D2 生产预览实测（`node docs/reports/personal-agent-234-DeepSeek-C/scripts/verify-d2.mjs`，隔离 `dist-c` + 全新 Chromium profile + CDP），**17/17**：联网缓存完整、`address` 联网/断网冷启动可用、旧词典升级中断保留旧代际且无残留、恢复后升级成功 `judgment` 显示新释义、全程同源零外域请求。证据：`d2-offline-report.json`、`D2-01..04-*.png`、`logs/d2-walk.log`。
- Q04–Q07 真实界面走查（`node docs/reports/personal-agent-234-DeepSeek-C/scripts/verify-dictionary-ui.mjs`），**28/28**：`wil` 缺音标不伪造、词库摘要/详情顺序与专业/英文分离、1280×800 / 1024×768 / 125% 等效缩放无横向溢出、键盘 Enter 展开折叠与 focus-visible、Space 揭示/数字键评分/重开进度保留、双向盲背无泄漏、发音按钮、界面收藏持久化、分组与翻页、阅读查词卡、新词卡/列表。证据：`ui-dictionary-report.json`、`UI-*.png`、`logs/ui-walk.log`。
- 最终命令（日志见 `docs/reports/personal-agent-234-DeepSeek-C/logs/`）：`npm run check` → 0 errors/0 warnings；`npm test` → 首跑曾因并行负载 `src/lib/study-browser/browser.test.ts` 5s 超时（单跑 11/11 通过）与 `src/lib/stats.test.ts` 50ms 性能阈值抖动（69.7ms）失败，重跑全量 **176 文件 1,368 项全部通过**；`npm run build -- --outDir dist-c` → 628 modules，16.58s（保留 >400 kB 分块告警，主入口 454.20 kB）。未修改公共契约、EnglishView、Coach 组件或桌面层。

## 六、2026-12-21 返工（F5a/F5b/F7）交接与给 DeepSeek A 的最小补丁

### 1. 新版本清单（返工后，2026-12-21）

| 项目 | 值 |
|---|---|
| 基础 `public/dict/meta.json` | `buildDate=2026-12-21`，`entryCount=58226`，SHA-256 `81856dbc840870461bfa6e28fad96f3f8aa3d0c7345a83f07da34b39a2332975` |
| 基础分片 | 26 分片合计 10,974,160 B；加 meta 与 LICENSE 共 **10,977,689 B**（≤12,000,000）；最大 `s.json` **1,225,298 B**（≤1,500,000）；`ranked.txt` 未变（SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`） |
| 扩展 `public/dict/ext/meta.json` | `version=ext-625a6cfe2853`，`entryCount=2144`，`totalBytes=746036`，最大分片 `c.json` 100,922 B，SHA-256 `a42069eedbfc57b54b3b204b05a47da082b6b377b9b11252423fe540b49e7040` |
| 双哈希 | 26 基础分片 + 26 扩展分片重建后全部与 meta 一致；`dict-rules-report.json` |
| 构建脚本 | `scripts/build-dict.mjs` 新增 `--out-dir <path>`（支持 `--out-dir=<path>`）；不传仍写 `public/dict`；单测覆盖传入临时目录不改动 `public/dict` |
| 构建临时目录 | 本轮生产构建输出到 `%TEMP%\lo-dict-c-build`（`npm run build -- --outDir "%TEMP%\lo-dict-c-build"`）；仓库根目录 `dist-c/` 已移除 |

### 2. F5a 全量格式质检与清洗

- `structural-rules.mjs` 与 `build-dict.mjs` 新增并接入确定性规则：
  - `enSenses` 清理悬空末尾 `;`/`:`、未闭合双引号（奇数引号去引号）、`a/an + 单词` 截断残片；`splitEnSenses` 在截断到 2 条前过滤残片并补入下一条完整释义，同时把裸 `a <分词>` 识别为 `adj.`；
  - 合并同词条重复的同一词性普通义项行（如 `floor` 两条 `n.` 合并为一行，保留领域义）；
  - 扩展搭配中分词/形容词性短语误标 `v.` 自动改为 `adj.`（如 `overwhelming majority`、`highly organized desk`、`culturally enriching experience`），真实动词短语保持 `v.`。
- 全库扫描结果（`docs/reports/personal-agent-234-DeepSeek-C-rework/dict-rules-report.json`）：enSenses 悬空标点 **0**、奇数引号 **0**、重复同词性行 **0**、搭配分词误标 `v.` **0**。
- `harder` 已修复为完整两条英文释义；`enclose` / `identical` 标点残缺同步清洗；`floor` 等同词性重复行全库归零。
- 新增单测：`scripts/dict-learner.test.mjs`（全库 F5a 扫描、F5b 定向词、搭配词性）；`scripts/build-dict.test.mjs`（`enSenses` 清洗、`--out-dir` 临时输出且不改 `public/dict`）。

### 3. F5b 盲抽定向修复与持续审校

- 按词头 key 覆写：`deck`（仅保留船体甲板核心英文义 + 一副牌/演示文稿；不适宜学生词典的非正式俚语义项已按词头key替换为规范教学释义）、`execute`、`fatal`、`incidence`、`essential`、`manifest`、`next`、`normally`、`corps`、`grim`、`organize`、`prospect`、`don`、`overtake`、`boast`，并同步英文释义/音标（`normally` `ˈnɔːməli`、`corps` `kɔː`、`organize` `ˈɔːɡənaɪz`）与台账 `reviewedWords`。
- `harder` 审校说明同步更新；`floor` 说明补充 F5a 合并。
- 继续按高风险/高频优先逐词审校高频 889 剩余词 **199 词**（批次 1–5：前 200 个高风险/连带待核词，其中 `physic` 疑为 wordbook 上游 `physics` 拼写疏漏，保留待核）：其中修订 68 词、复核保留 131 词；逐条读取中英释义、搭配与例句后写入台账。
- **精确口径**：高频 889 结构通过 889/889；语义已审 **325 / 待核 564**（原 116/773）；词书 10,180 已审 412 / 待核 9,768；全库 58,226 仅结构统计（不申报逐词语义已审）；仍无 `retained_verified`。修订清单见 `docs/reports/personal-agent-234-DeepSeek-C-rework.md` 与更新后的 `docs/reports/personal-agent-234-DeepSeek-C/high-freq-889-ledger.json`。

### 4. 给 DeepSeek A 的最小界面补丁需求（UI-Q07 125% 缩放悬浮 Logo 轻遮挡）

- 证据：`docs/reports/personal-agent-234-acceptance/UI-Q07-125pct-long-word.png`（1024px@125% 等效 819×614 CSS px）。该截图处于 `#/words` 词本页滚动后位置：`.compact-top`（`src/App.svelte`）在 `max-width: 900px` 为 `position: sticky; top: var(--titlebar-h)` 的透明悬浮容器（`.logo-ball` 44px、padding 12/6px），卡片滚动上移时穿过透明顶栏，左上角 logo 轻微遮住词卡词头 `app`。词典/词本视图 `.page` 顶部 `--page-top-pad` 在窄屏为 16px，容器本身顶部间距没有缺少；这是全局窄屏悬浮顶栏叠层，不应只在词典视图补 padding（滚动后仍会穿过）。
- 最小补丁建议（仅 `src/App.svelte` 的 `@media (max-width: 900px)` 样式）：给 `.compact-top` 增加全宽磨砂/渐变遮罩，例如 `background: linear-gradient(to bottom, color-mix(in srgb, var(--paper) 88%, transparent), color-mix(in srgb, var(--paper) 58%, transparent) 72%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);`；或把 `.compact-top` 改为 `position: relative` 随页面滚走。若保留悬浮，可同时保持 `z-index: 25` 与约 62px 高度不变。词典 UI 本窗口未改 `WordsView`/`App.svelte`。

### 5. 返工验证结果（2026-12-21）

- `npm run check` 0 errors / 0 warnings；词典专项单测 4 文件 38 项通过；全量 `npm test` 最终 **177 文件 / 1,393 项全部通过**（首次全量因其他窗口并发修改 `CompanionPanel.svelte` 的文案断言失败，待其更新后重跑通过）。
- 词典 UI Q04–Q07 走查 **28/28**；D2 离线升级/回滚 **17/17**；规则/哈希/预算/A6 见 `docs/reports/personal-agent-234-DeepSeek-C-rework/dict-rules-report.json`。
- 生产构建输出到 `%TEMP%\lo-dict-c-build`（未在仓库根产生 `dist-c/`）；返工证据目录 `docs/reports/personal-agent-234-DeepSeek-C-rework/`。

