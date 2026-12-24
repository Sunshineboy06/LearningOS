# R5 词典新种子盲抽 96 词独立复核记录

- 日期：2026-12-22
- 基线：HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397` 工作树快照（`snapshot-before.json`）
- 样本来源：
  - 60 词盲抽：`independent-blind-60.json`（种子 `accept-r5-8f3c1d6a92b4`，`revised` 30 / `retained` 20 / `risk` 10）
  - 九书 36 词：`independent-j05-36.json`（种子 `accept-r5-j05-c74e19b2d806`，9 个逻辑词书各 4 词）
- 样本／台账由独立脚本 `audit-dict-independent.mjs` 在重新生成的 R5 台账（`dict/ledger/`）上重新抽取；复核原文见 `fresh-sample-review.txt`（827 行），紧凑清单见 `fresh-review-compact-r5.txt`。
- 本记录只做阅读复核，不修改任何词典产物或产品代码。

## 一、样本结构概况

| 项 | 结果 |
|---|---|
| 盲抽 60 词状态（台账） | `reviewed` 19（其中 `inheritedChanged` 13，其余 6 为「本轮复核保留」）；`pending` 41（其中 `inheritedChanged` 27，纯 pending 14） |
| 盲抽 60 词扩展层 | 59 词有扩展；`collocations` 59 词、`examples` 59 词、`confusables` 3 词、`derivations` 10 词；未出现空搭配位置、空中文义或空英文义 |
| 九书 36 词扩展层 | 7 词仅有辅助字段（`confusables` 1、`derivations` 4、`secondarySenses` 2），其余 29 词无扩展；所有词均有中文义与英文义 |
| 新样本结构异常 | 未发现 R3 类 `a ...` 残缺英文释义、未闭合引号、无词性义项或悬空派生链接 |
| 样本与 R4 点名修复 | 新样本未抽中 R4 的 13 个点名修复词；13 词由 `targeted-words-check.txt`、`full-scan-r4.json` 的 `targetedChecks`（30/30）及词典单测覆盖，均已修复且未回退 |

说明：`export-audit.mjs` 未传 `--before` 时不会计算 `changedThisRound`（本次独立重生成台账未提供 R4 原始分片副本），因此样本中 `changedThisRound` 全为 `false`；这不影响通过 `semanticReview.status` 重新计数的覆盖结果。样本命中 `pending` 的条目仍按未审校内容评价。

## 二、目标词修复与回归保护核对

- R4 盲抽点名的 13 词均已按修复后内容重建：
  - `collaboration`：删除「通敌卖国者，奸细」，改为「合作，协作；勾结，通敌」并补英文两义；
  - `vegetarian`：删除「食草动物」，改为「素食者／素食的」并补英文；
  - `race`：`[计]` 行改为「欧洲高级通信研究开发计划」（「欧州」清零），补赛跑/竞赛义（同时 `earn`、`CERN` 的「欧州」也已清零）；
  - `devise`/`grant`/`crawl`/`lobby`/`sour`/`plus`/`evolve`/`sensible`/`trash`/`critical`：主词性／主英文义与重复中文均按要求修正。
- R2/R3 点名及控制词（`unrecorded`/`unalienable`/`unsaleable`/`unseeable`、`ethical`、`ounce`、`append`、`donkey`、`charm`、`overall`、`lump`、`stir`、`curb`、`damp`、`everybody`、`corruption`、`decent`、`canvas`、`illustration`、`vehicle`、`container`、`harder`、`deck`、`solve` 等）复核未见回退；`fixed-words.txt` 记录 19 个控制词。
- 仍需记录的控制词小瑕疵（非本轮新增、非阻断）：
  - `harder` 中文有 `adj.`/`adv.`，英文只给两条 `adj.`；
  - `next` 英文只给 `adv.` 一条；
  - `enclose` 英文首义带例句残留 `close in; darkness enclosed him`；
  - `identical` 中文仍带 `:[医]` 领域行。

## 三、新 96 词中仍发现的语义／内容残差

以下问题均位于 ECDICT 继承条目或尚未逐词语义审校的 `pending` 条目，非本轮 R4 改动引入；未发现结构破损。

### 3.1 英文释义缺主词性或主主义（影响学习者英英理解）

- `initiate`（reviewed/inherited）：英文仍只有名词「新加入者；被引入某领域的人」，缺中文已有的动词「开始，发起；使初步了解」。
- `current`（reviewed/inherited）：英文只有名词「电流；水流」，缺形容词「当前的；流行的」。
- `hence`（reviewed/inherited）：英文只有副词「from this place」「from this time」，缺主义「因此，所以」。
- `guideline`（pending/inherited）：英文只有「a light line used in lettering to help align the letters」（排字辅助线），缺主义「指导方针／准则」。
- `asset`（pending）：英文只有「a useful or valuable quality」，缺中文已有的「资产」金融义。
- `conceive`（九书，pending）：英文只有「become pregnant」，缺动词「构思，设想；认为」。
- `entail`（九书，pending）：英文只有名词「限定继承／fee tail」，缺动词「使成为必需，需要」。
- `then`（九书，pending）：英文只有名词「that time」与形容词「at a specific prior time」，缺副词「然后，当时」。
- `simulate`（九书，pending）：英文仅「make a pretence of」（假装），对「模拟，模仿」主义偏弱。
- `critical`（R4 点名修复）：中文重复已修，但英文首义仍偏「找错／挑剔」与物理临界义，未把「至关重要的，关键的」放在显要位置（R4 原要求为中文去重，记为残留质量点）。

### 3.2 中文词条瑕疵／生僻义混入

- `journal`（reviewed/inherited）：中文含无词性领域行 `:[化] 轴颈`（原 ECDICT 机械义，对「杂志/日记」学习义造成干扰）。
- `humor`（reviewed/inherited）：中文「迎合，牵就，顺应」中「牵就」疑为「迁就」错字。
- `collaborate`（reviewed/inherited）：中文保留「勾结／通敌」与英文「cooperate as a traitor」；作为贬义第二义可解释，但易误导主义「合作」。
- `gradual`：中文含 `n. 弥撒升阶圣歌`、英文对应 Roman Catholic antiphon，生僻义与主形容词义并列。
- `nap`、`grab`、`tender`、`butter` 等条仍混有古旧/冷僻义（如 `nap` 的「细毛、孤注一掷、预测获胜马」，`butter` 英文第二义「a fighter who strikes the opponent with his head」），且 `butter` 英文第二义与中文「奶油，黄油」主条无关。
- `exception`（reviewed/inherited）：英文第二义内嵌例句 `; the only exception was her last child`，首义「a deliberate act of omission」偏弱。
- `greenberg`（reviewed/inherited）：专有姓氏条无扩展，释义仅「格林伯格（英语姓氏）／United States linguist…」；属词典基底专名条目，不属 CET 词书学习义错误。
- `dealer`（pending）：英文保留「a seller of illicit goods」但中文仅「经销商，商人」，中英不完全对应。
- `lass`（九书，pending）：中文含「爱人，情妇」，英文为「a girl or young woman who is unmarried」，中英感情色彩不一致。
- `inborn`（九书，pending）：英文「present at birth but not necessarily hereditary; acquired during fetal development」表述自相矛盾/怪异。
- `dietary`、`advancement` 等条含 ECDICT 领域行（如 `[医] 徙前术`），非主学习义但可接受。

### 3.3 其他核对

- 盲抽样本中未见重复义项或空义项；`badCollocPos=0`。
- 扩展层搭配、例句、派生链接在样本内未发现结构错误；`register`、`flag` 的次要义项与主条不冲突；`stabilize` 派生 `stable` 取名词「马房」义，属同根派生信息而非 `stabilize` 释义错误。
- 抽样中 `pending` 词占多数（盲抽 41/60、九书 36 词全部未申报逐词审校），不能据此认定全库已审校。

## 四、结论

- **结构、工程与覆盖**：独立全扫 `checksAllPass=true`；结构计数继续收敛（`emptyEnPos 167`、`danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`）；A6 2,280 条派生链接 0 越权、0 悬空；基底/扩展哈希 0 错配；覆盖重算为高频 **507/889**、九书 **704/10,180**、全库 **0/58,226**，台账 `hasRetainedVerified=false` 诚实，达到 R4 返工门槛。
- **内容质量**：R4 点名的 13 个明显错义/残缺已修复，新样本无结构回归；但新种子 96 词仍发现 10 个左右英文缺主义/主词性（`initiate`、`current`、`hence`、`guideline`、`asset`、`conceive`、`entail`、`then`、`simulate` 等）以及若干生僻义、中英不对称和局部错字（`journal` 空词性领域行、`humor`「牵就」等）。因此 **F5 工程/结构/覆盖达标，但全库逐词语义审校未完成，内容质量仍不足以按“已审校词典”发布**。
- 建议（不阻断结构合并评审，但属于发布前内容返工）：继续在台账中优先处理上述 `pending` 高频/词书词，并给 `reviewed` 样本补核英文主义（尤其 `initiate`、`current`、`hence`、`guideline` 等 inherited reviewed 条目）。

## 五、证据索引

- [fresh-sample-review.txt](docs/reports/personal-agent-234-acceptance-r5/dict/fresh-sample-review.txt)
- [fresh-review-compact-r5.txt](docs/reports/personal-agent-234-acceptance-r5/dict/fresh-review-compact-r5.txt)
- [independent-blind-60.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-blind-60.json)
- [independent-j05-36.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-j05-36.json)
- [targeted-words-check.txt](docs/reports/personal-agent-234-acceptance-r5/logs/targeted-words-check.txt)
- [fixed-words.txt](docs/reports/personal-agent-234-acceptance-r5/dict/fixed-words.txt)
- [full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r5/dict/full-scan-r4.json)