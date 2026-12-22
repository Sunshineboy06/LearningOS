# LearningOS 第二、三、四阶段联调返工 · DeepSeek C 报告（词典 F5a、F5b、F7）

> 2026-12-21 · 窗口 DeepSeek C（词典数据、审校、展示与 D2，独占端口 5550–5559）。  
> 本报告只记录本窗口返工实际修改与实测；不修改 Agent/Coach/Tauri、验收报告或脚本，不执行 Git 写命令，不安装依赖，不读取真实密钥或用户数据。  
> 原 `docs/reports/personal-agent-234-DeepSeek-C.md` 保留为上一轮历史报告；本轮返工同步刷新了其同级台账与抽样 JSON，并在新目录 `docs/reports/personal-agent-234-DeepSeek-C-rework/` 存放返工证据。

## 一、交付摘要

- **F5a 全量格式质检与清洗**：
  - 修复 `harder` 的 `enSenses[1]` 上游截断残缺（悬空分号半句），并在 `build-dict.mjs` 中过滤截断残片、补齐下一条完整释义；`hardest` 同步修复。
  - `structural-rules.mjs` + `build-dict.mjs` 新增并接入确定性规则：清洗 `enSenses` 悬空 `;`/`:` 与未闭合双引号；把裸 `a <分词>` 英文释义识别为 `adj.` 并去除残留冠词；合并同词条重复同词性普通义项行；将扩展搭配中的分词形容词误标 `v.` 自动改标 `adj.`。
  - 全库（58,226 条）最终扫描：`enSenses` 悬空标点 **0**、奇数引号 **0**、重复同词性行 **0**、搭配分词误标 `v.` **0**（`dict-rules-report.json`）。清洗 225 条 `enSenses` 文本（悬空分号 121、悬空冒号 3、未闭合引号 103，部分重叠），73 条裸 `a <分词>` 释义补正词性，合并 132 个词条的重复同词性行（如 `floor` 由两条 `n.` 合并为一行），33 处搭配词性由 `v.` 改为 `adj.`。
- **F5b 定向修复与持续审校**：
  - 按词头 key 覆写 15 个盲抽误导/错位词条：`deck`、`execute`、`fatal`、`incidence`、`essential`、`manifest`、`next`、`normally`、`corps`、`grim`、`organize`、`prospect`、`don`、`overtake`、`boast`，并同步英文释义、音标与台账。`deck` 原 `enSenses[1]` 中不适合学生词典的非正式俚语义项已按词头 key 替换为规范教学释义（仅保留船体甲板核心义 + 一副纸牌/演示文稿教学释义）。
  - 继续按高风险/高频优先逐词审校高频 889 剩余词，新增完成 **199 词**（批次 1–5，其中 68 词修订、131 词复核保留；`physic` 疑为上游词书 `physics` 拼写疏漏，保留待核）；计入 10 个命中 889 的盲抽定向词后，高频 889 语义台账由 **已审 116 / 待核 773** 更新为 **已审 325 / 待核 564**；11 本词书口径由 198 / 9,982 更新为 **412 / 9,768**；全库 58,226 仍不申报逐词语义已审。台账继续保持诚实口径（无 `retained_verified`）。
- **F7 构建与临时产物规范**：`scripts/build-dict.mjs` 新增可选 `--out-dir <path>`（支持 `--out-dir=<path>`），默认仍写 `public/dict`；新增单测验证传入临时目录重建时不改动 `public/dict`。本轮生产构建输出到 `%TEMP%\lo-dict-c-build`；仓库根目录原 `dist-c/` 残留已删除。
- **F7 UI-Q07 125% 遮挡核查**：确认截图是 `#/words` 在窄屏滚动后的状态，属于 `src/App.svelte` 全局窄屏悬浮顶栏（`.compact-top` sticky 透明叠层）而非词典/词本容器顶部间距不足；最小补丁需求已写入 `docs/requests/personal-agent-234/DICT-HANDOFF.md` 第六节，转交 DeepSeek A，本窗口未改 `App.svelte`/`WordsView`。
- **重建与校验**：`public/dict` 与 `public/dict/ext` 重建并校验双哈希、预算与 A6 规则：
  - 基础 `meta.json` SHA-256 `81856dbc840870461bfa6e28fad96f3f8aa3d0c7345a83f07da34b39a2332975`；26 分片合计 10,974,160 B，加 meta/LICENSE 共 **10,977,689 B**（≤12,000,000）；最大 `s.json` 1,225,298 B（≤1,500,000）；`ranked.txt` 未变（SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`）。
  - 扩展 `ext/meta.json`：`version=ext-625a6cfe2853`，`entryCount=2144`，`totalBytes=746036`，最大分片 `c.json` 100,922 B，SHA-256 `a42069eedbfc57b54b3b204b05a47da082b6b377b9b11252423fe540b49e7040`。
  - A6：派生链接 **2,280** 条全部为人工词族（`nonCuratedRelations=0`），悬空目标 **0**；12 组反例全部干净，7 组正例全部存在。
- **工程命令**：`npm run check` 0 errors / 0 warnings；词典专项单测 **4 文件 38 项全部通过**；全量 `npm test` 结果见第五节（如实记录）；`npm run build -- --outDir "%TEMP%\lo-dict-c-build"` 成功（629 modules，7.69s）；词典 UI 走查 Q04–Q07 **28/28**；D2 离线升级/回滚 **17/17**。

## 二、本轮修改与严格边界

### 实际修改/新增（均在 C 窗口所有权内）

- 词典规则与审校：`scripts/dict-learner/structural-rules.mjs`、`scripts/dict-learner/content-review.mjs`、`scripts/dict-learner/high-freq-889.mjs`、`scripts/dict-learner/build-extensions.mjs`、`scripts/dict-learner.mjs`、`scripts/build-dict.mjs`。
- 词典测试：`scripts/dict-learner.test.mjs`、`scripts/build-dict.test.mjs`。
- 生成词典：`public/dict/**`（26 个基础分片、`meta.json` 重建；`ranked.txt` 未变）与 `public/dict/ext/**`（26 个扩展分片、`meta.json` 重建）。
- 交接：`docs/requests/personal-agent-234/DICT-HANDOFF.md`（追加第六节返工版本清单、F5a/F5b 记录与给 DeepSeek A 的 UI-Q07 最小补丁）。
- 台账与报告：刷新 `docs/reports/personal-agent-234-DeepSeek-C/audit-summary.json`、`high-freq-889-ledger.json`、`wordbooks-10180-ledger.json`、`changes-this-round.json`、`derivations-diff.json`、`blind-sample.json`、`j05-book-sample.json`；新增本报告与 `docs/reports/personal-agent-234-DeepSeek-C-rework/**`。
- 未修改：`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`src/views/**`（含 `EnglishView.svelte`、`WordsView.svelte`）、`src/components/english/DictionaryBrowser.svelte`、Coach/Agent 组件、`src/components/CompanionPanel.svelte`、`src-tauri/**`、依赖/锁文件、打包配置、验收报告/脚本；未修改任何公共契约。`src/components/english/dictionary/**` 本轮无需改动。
- 未执行 `git add/commit/reset/checkout/stash`；未安装依赖。

## 三、F5a：全量自动化格式质检与清洗

### 1. 规则实现

- `structural-rules.mjs`：
  - `cleanEnglishSenseText`：去除 `enSenses` 末尾悬空 `;`/`:`；奇数双引号时清理引号残片；过滤带分号残留的 `a/an + 单词` 截断片段；`englishSenseFormatIssues` 供全量质检。
  - `cleanEntryStructurally`：清理 `packed[5]` 的 `enSenses`；在普通义项去重后按词性合并重复同词性行，保留领域义；括号内逗号不拆。
  - `normalizeCollocationPos` / `collocationPosIssue`：按“副词 + 分词”“分词/复合分词 + 名词”“be + 副词 + 分词”等模式将误标 `v.` 的形容词性搭配改标 `adj.`，并通过停用表保护 `spring into action`、`breed distrust`、`fluctuate widely` 等真实动词短语。
- `build-dict.mjs`：
  - `splitEnSenses` 在截断到 `MAX_EN_SENSES=2` 之前清理残片，使 `harder`/`hardest` 丢弃截断项并自动补入下一条完整释义；裸 `a <分词>` 行识别为 `adj.` 并去除残留冠词 `a `。
  - 新增 `parseBuildArgs` 与 `--out-dir` 参数；`main()` 使用参数指定输出目录，不传时默认仍写 `public/dict`。
- `build-extensions.mjs`：构建扩展搭配时统一经过 `normalizeCollocation`，输出与源码输入解耦，确保全量生效。

### 2. 修复样例与全量结果

- `harder`: `enSenses` 由截断半句修复为两条完整英文释义（`not easy; requiring great physical or mental effort...` / `resisting weight or pressure`）；`hardest` 同步修复。
- `enclose`: `enSenses[0]` 未闭合引号残片清理为 `close in; darkness enclosed him`。
- `identical`: `enSenses[1]` 末尾悬空冒号清理为 `being the exact same one; not any other`。
- `floor`: 两条 `n.` 行合并为 `n. 地板，楼层，底部，底价，地面，基底`，保留 `vt. 铺地板，打倒` 与 `[计] 基底`；全库不再有重复同词性普通义项行。
- 搭配词性：`overwhelming majority`、`highly organized desk`、`culturally enriching experience` 等 **33 处**由 `v.` 改为 `adj.`；`prices fluctuate widely`、`spring into action / spring up`、`breed distrust / resentment` 等保持 `v.`。
- 量化结果（`dict-rules-report.json`）：enSenses 悬空标点 0、奇数引号 0、重复同词性行 0、搭配 `v.` 误标 0；问题列表为空。
- 新增测试：`scripts/dict-learner.test.mjs` 新增“全库 F5a 扫描（含 harder/enclose/identical/floor）”与“搭配词性”两项；`scripts/build-dict.test.mjs` 新增 `enSenses` 清洗与 `--out-dir` 临时输出不改 `public/dict` 两项（4 文件 38 项全通过）。

## 四、F5b：定向修复与继续审校高频 889

### 1. 盲抽定向修复（15 词 + harder）

- `deck`：首义保留甲板核心义并补全“一副（纸牌）；演示文稿”以对齐 `a deck of cards / slide deck`；`enSenses` 移除原不适宜学生词典的非正式俚语义项（已按词头 key 替换为规范教学释义：船体甲板 + 纸牌/演示文稿）；删除生硬 `[计]` 标签。
- `execute`：英文释义改为高频核心学习释义 `carry out or put into effect (a plan, order, or command)`，保留依法处决义；中文首义“执行，实施，实行”与扩展例句一致。
- `fatal`：删除中文释义中上游误译“粗心的”，英文释义同步为致死 / 灾难性两义。
- `incidence`：删除中文释义中生僻错位的“负担者”。
- `essential`：移除冷门数字电路条目 `[计] 本质冒险`（并从 `highFreqRetainDomains` 移除保留项），保留“必不可少的，极其重要的；本质的”与名词“要素，要点；必需品”。
- `manifest`：将高频核心义 `adj. 明显的，显而易见的` 与 `vt. 表明，显现` 置首并同步首条英文释义，`n. 载货单` 后置。
- `next`：移除全大写通信缩写混入的 `[计] 近邻干扰`，整理为 adj./adv./n. 常用顺序。
- `normally`：首义补全“通常，一般，正常地”，删除“合规则”；音标更正为 `ˈnɔːməli`。
- `corps`：清理错乱的 `[医] 对，团；体，物体`；音标更正为 `kɔː`。
- `grim`：前置“严峻的，黯淡的，令人沮丧的”，英文释义同步为严肃阴郁 / 严厉两义。
- `organize`：补齐“整理，整理思路；筹办，举办”，音标 `ˈɔːɡənaɪz`；与 `organize thoughts / an event`、`highly organized desk` 一致。
- `prospect`：补齐并前置“前景，可能性；展望，预期；景色”。
- `don`：补充“（英国大学的）导师，院士”，英文释义同步为穿上 / 大学导师；与 `Oxford don` 一致。
- `overtake`：补齐“超过，超越”。
- `boast`：补齐“以拥有……为荣，拥有（值得自豪的事物）”。
- `harder`：审校结论更新为清洗 `enSenses[1]` 截断残片并补全释义；`floor` 审校说明补充 F5a 合并重复 `n.` 行。

### 2. 继续逐词审校（批次 1–5，新增 199 词）

- 审校方法：按高风险/高频优先从未审 889 队列中逐条读取中文释义、英文释义、扩展搭配与双语例句，核对词性、首义、音标及扩展一致性；通过词条写入 `reviewedWords` 复核保留，有问题词条直接覆写并单列结论。
- 新增修订 **68 词**：
  - 批次 1：`occupy`、`anticipate`、`bore`、`capture`、`comply`、`convert`、`entitle`、`hop`、`induce`、`overwhelm`、`accommodate`、`blend`、`bullet`、`chill`、`closer`、`commission`、`commute`、`contend`、`depression`、`disrupt`、`drawn`。
  - 批次 2：`elite`、`engage`、`engagement`、`evolve`、`extend`、`facility`、`forge`、`frame`、`grid`、`harness`、`intact`、`knit`、`held`。
  - 批次 3：`obsession`、`outlet`、`perfectionism`、`render`、`spark`、`struck`、`supportive`、`vulnerable`、`bind`、`despite`、`driven`、`echo`。
  - 批次 4：`favor`、`flavor`、`fruitful`、`gadget`、`intensive`、`justify`、`mall`、`oversee`。
  - 批次 5：`perfectionist`、`prior`、`recreate`、`scary`、`substantial`、`sustainable`、`tech`、`administer`、`analogy`、`appliance`、`chip`、`cognition`、`derive`、`dictate`。
  - 其中较典型的误义/错位修复：`scary` 原误作“容易受惊的，胆小的”→改为“可怕的，吓人的；令人担忧的”；`disrupt` 原首义为 `adj. 分裂的`→改为及物动词“扰乱，打乱；使中断；使分裂，瓦解”；`supportive` 原混入动词义列表→改为“支持的，支援的；给予帮助的，鼓励的”；`vulnerable` 删除错乱词“成局的”；`flavor`/`intact` 英文释义分别移除仅物理夸克义与不适当/无关条目；`render`/`bind`/`spark`/`driven`/`echo`/`elite`/`engage`/`engagement`/`forge`/`closer`/`drawn` 英文释义与中文首义对齐；`bore`/`capture`/`convert`/`forge`/`harness`/`despite` 常用词性前置；`hop` 清理“服麻醉药”等非学习向/易误导义项；`chip` 补全芯片义；其余逐条结论见台账。
- 复核保留 **131 词**：逐条核对无阻断问题，均已在 `reviewedWords` 写入“返工审校通过”结论与批次依据，完整名单见 `docs/reports/personal-agent-234-DeepSeek-C/high-freq-889-ledger.json`。
- `physic`：扩展内容是 `physics`（物理学）示例，疑为上游词书拼写/切分疏漏；保留词书主键未改，未标已审，继续留在待核（建议后续由词书归属窗口评估异常标记）。
- 台账结果（刷新 `docs/reports/personal-agent-234-DeepSeek-C/audit-summary.json` 与 ledger）：高频 889 结构通过 **889/889**，语义 **已审 325 / 待核 564**（较上一轮 116/773 新增 209 个已审，其中 10 个盲抽定向 + 199 个批次审校）；词书 10,180 语义 **已审 412 / 待核 9,768**；全库 58,226 仅结构统计，语义 0/58,226 待核；无 `retained_verified`。高频结构残差仅 `wil` 缺音标异常标记（不伪造）。

## 五、F7：`--out-dir`、临时产物与 125% 遮挡核查

1. **`scripts/build-dict.mjs` `--out-dir`**：支持 `node scripts/build-dict.mjs --out-dir <path>` 与 `--out-dir=<path>`；不传时仍写 `public/dict`；未知参数或缺失路径抛错。`scripts/build-dict.test.mjs` 单测用临时目录执行构建，并比较执行前后 `public/dict` 全部 28 个基础文件 SHA-256 不变，同时验证临时目录 26 分片哈希与 meta 一致、LICENSE 存在（测试耗时 1.8s，通过）。
2. **临时产物规范**：本轮生产构建使用 `npm run build -- --outDir "%TEMP%\lo-dict-c-build"`（629 modules，7.69s）；核对构建目录 `dict/**` 与 `public/dict/**` 55 个文件 SHA-256 全部一致；仓库根 `dist-c/` 已清理（`dist:false`）。
3. **UI-Q07 125% 缩放遮挡核查**：查看 `docs/reports/personal-agent-234-acceptance/UI-Q07-125pct-long-word.png`，截图处于 `#/words` 词本页滚动后位置（页面标题/搜索栏已滚出视口）：`src/App.svelte` 在 `max-width: 900px` 下使用 `position: sticky; top: var(--titlebar-h)` 的透明 `.compact-top`（`.logo-ball` 44px + padding 12/6px），卡片滚动上移时从透明顶栏下穿过，左上角 Logo 轻微遮住首卡词头 `app`；`WordsView` `.page` 的 `--page-top-pad` 在窄屏为 16px，容器顶部间距本身没有缺失。该问题属全局窄屏悬浮顶栏叠层，不属于 `src/components/english/dictionary/**` 或词典数据；未改 `App.svelte`/`WordsView`，已在 `docs/requests/personal-agent-234/DICT-HANDOFF.md` 第六节第 4 小节写明最小补丁需求转交 DeepSeek A（给 `.compact-top` 增加全宽磨砂/渐变遮罩，或窄屏改为 `position: relative` 随页滚走）。

## 六、命令与验证结果

| 验证 | 结果 | 证据 |
|---|---|---|
| `npm run check` | `svelte-check found 0 errors and 0 warnings` | `logs/check.log` |
| 词典专项单测 `npx vitest run scripts/build-dict.test.mjs scripts/dict-learner.test.mjs src/components/english/dictionary` | **4 文件 / 38 项全部通过**（3.71s） | `logs/dict-tests.log` |
| 全量 `npm test` | 最终重跑 **177 文件 / 1,393 项全部通过**（38.08s） | `logs/test-final.log`、`logs/test.log` |
| 生产构建 `npm run build -- --outDir "%TEMP%\lo-dict-c-build"` | 成功：629 modules，7.69s；保留 >400 kB 分块告警 | `logs/build.log` |
| 词典规则/哈希/预算/A6 `verify-dict-rules.mjs` | 通过：双哈希 0 不符；基础 10,977,689 B / 最大 1,225,298 B；扩展 746,036 B / 最大 100,922 B；A6 2,280 条人工派生、0 悬空、12 反例干净、7 正例存在；F5a 四项全 0 | `dict-rules-report.json` |
| 词典 UI 走查 Q04–Q07（隔离 dev Vite 5550 + 全新 Chromium profile） | **28/28**（首次运行在阅读查词卡点击等待超时 15s：25 通过 + 1 超时；重跑 28/28 通过，无未捕获页面异常） | `ui-dictionary-report.json`、`UI-*.png`、`logs/ui-walk.log` |
| D2 离线词典验证（隔离 preview 5551 + 全新 Chromium profile + CDP） | **17/17**：旧代际 `ext-bedcbcbe479c` → 新代际 `ext-625a6cfe2853`；联网/断网冷启动 `address` 可用；哈希不符中断保留旧代际且无 staged 残留；升级成功切换 `.active` 并清理旧代际，断网可见 `judgment` 新释义；全程无外域请求 | `d2-offline-report.json`、`D2-*.png`、`logs/d2-walk.log` |

**关于全量 `npm test` 的如实说明**：本轮首次全量运行（17:25）出现 1 个与词典无关的失败：`src/views/ExamPrepView.test.ts > outline save-failure retry > reuses the same multi-course outline version after an assistant-message save failure`（`ExamPrepView.test.ts:493` 期望 `上面已完成的学习动作已经真实保存`，但当时 `src/components/CompanionPanel.svelte` 输出的错误提示文案为另一版本）。该文件不在本窗口 ownership 内，且期间 `src/components/CompanionPanel.svelte` 正被其他窗口并发修改（17:20、17:28 均有更新，17:30 后更新）；本窗口未修改该文件。待该并发修改落定后，最终全量重跑 **177 文件 / 1,393 项全部通过**（`logs/test-final.log`，38.08s）。

## 七、已知限制与待办

1. **语义审校仍未全量覆盖**：高频 889 仍有 **564** 词待核、词书 10,180 仍有 **9,768** 词待核；全库 58,226 未做逐词语义审校。本轮未将任何未审词标为已审，也未出现 `retained_verified`。
2. **全库结构残差为既有项**：缺音标 10,656、无词性 7,172、仅领域义 3,877、跨义项重复义 50；词书口径仍有 1 条 `layering` 既有 `duplicate_meaning`（领域标签 `[计]/[医] 分层` 与普通义重复，属上一轮已记录遗留，不在 F5a 三类污染内）。
3. **`physic` 上游词书疑点**：高频词书中的 `physic` 对应扩展为 `physics` 内容，建议后续确认是否加异常标记；本轮未改词书主键，仍标待核。
4. **UI-Q07 遮挡未改产品代码**：已按范围转入 `DICT-HANDOFF.md` 第六节给 DeepSeek A 的最小补丁需求；本窗口未改 `App.svelte` 或 `WordsView`。
5. **验证环境**：词典 UI 与 D2 在隔离 Chromium（dev / preview）实测，未在真实 Tauri/WebView2、真实用户数据或真实语音包/外部模型上实测；未安装任何依赖。
6. **首次 UI 走查超时**：首次运行时阅读查词卡真实鼠标点击步骤等待 15s 超时（前 25 项通过）；重跑 28/28 通过。保留记录供复核，不归因于产品代码改动。

## 八、证据索引

- 返工报告：`docs/reports/personal-agent-234-DeepSeek-C-rework.md`（本文件）；交接：`docs/requests/personal-agent-234/DICT-HANDOFF.md` 第六节。
- 规则/哈希/预算/A6：`docs/reports/personal-agent-234-DeepSeek-C-rework/dict-rules-report.json`；脚本 `scripts/verify-dict-rules.mjs`。
- UI Q04–Q07：`docs/reports/personal-agent-234-DeepSeek-C-rework/ui-dictionary-report.json`、`UI-Q05-address-1280.png`、`UI-Q05-reading-wordcard.png`、`UI-Q05-vocab-card.png`、`UI-Q06-*.png`、`UI-Q07-*.png`、`logs/ui-walk.log`、脚本 `scripts/verify-dictionary-ui.mjs`。
- D2：`docs/reports/personal-agent-234-DeepSeek-C-rework/d2-offline-report.json`、`D2-01..04-*.png`、`logs/d2-walk.log`、脚本 `scripts/verify-d2.mjs`。
- 台账（已刷新）：`docs/reports/personal-agent-234-DeepSeek-C/audit-summary.json`、`high-freq-889-ledger.json`、`wordbooks-10180-ledger.json`、`changes-this-round.json`、`derivations-diff.json`、`blind-sample.json`、`j05-book-sample.json`。
- 命令日志：`docs/reports/personal-agent-234-DeepSeek-C-rework/logs/{check.log,test.log,test-final.log,dict-tests.log,build.log,ui-walk.log,d2-walk.log,audit-export.log}`。
- 临时构建与工作目录：`%TEMP%\lo-dict-c-build`（生产构建）、`%TEMP%\lo-dict-c-rework`（返工快照/脚本中间产物）；仓库根无 `dist-c/` 残留。
