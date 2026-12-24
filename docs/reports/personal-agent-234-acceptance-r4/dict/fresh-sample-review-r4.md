# R4 词典新种子盲抽复核记录（独立验收）

- 种子：`accept-r4-2cb7a708167a`（60 词盲抽）、`accept-r4-j05-0703e84b061d`（九书 36 词）
- 样本文件：`independent-blind-60.json`、`independent-j05-36.json`、`fresh-sample-review.txt`、`fresh-review-compact.txt`
- 复核范围：逐词核对 96 个词条的 IPA、中文释义、英文释义、搭配与异常结构。

## 1. R3 点名问题与覆盖目标复核

- R3 的 4 条无词性残缺英文释义 `unrecorded`、`unalienable`、`unsaleable`、`unseeable` 已补齐词性与完整英文义；8 条合法冠词/缩略项保留（`poslessArticleStarts=8`）。
- 直接核对 `ethical`、`ounce`、`append`、`donkey`、`charm`、`overall`、`lump`、`stir`、`curb`、`damp`、`everybody`、`corruption`、`decent` 及 `canvas`/`illustration`/`vehicle`/`container`：R3 点名错误均已修正；`targetedChecks` 30 项全为 true。
- 独立重新生成台账：高频 `reviewed=478 / pending=411`（53.8%，目标 ≥445）、九书 `reviewed=656 / pending=9,524`（6.44%，目标 ≥611）、全库 `reviewed=0 / pending=58,226`；`hasRetainedVerified=false`。覆盖目标达到。

## 2. 新样本仍发现的质量问题（均为 pending/未审词或局部英文义残缺）

### 较明显语义错误

1. **`collaboration`**（pending）：中文保留了「合作，勾结」与 `[法] 通敌卖国者，奸细`；后者把“通敌行为”译成了“人（卖国者/奸细）”，属于明显错译/错配；建议删除该人物化义项或改为“通敌行为”。
2. **`vegetarian`**（pending）：中文 `n.` 包含「食草动物」，与 vegetarian（素食者）不是同一概念，属多余错义。
3. **`race`**（未审）：`[计]` 领域行中「欧州高级通信研究开发计划」有错字“欧州”（应为“欧洲”）。

### 英文释义残缺/弱化（中文主词义通常存在，但英英信息不足）

- `devise`：`enSenses` 仅保留法律名词“遗赠”，缺主要动词“设计/发明/想出”英文义；
- `grant`：`enSenses` 仅名词“拨款/补助”，缺主要动词“授予/准予”；
- `crawl`：`enSenses` 仅名词“缓慢移动/泳姿”，缺主要动词“爬行”；
- `lobby`：`enSenses` 仅“游说团体/人群”，缺名词“大厅、休息室”；
- `sour`：`enSenses` 仅名词“酸味/酸酒”，缺主要形容词“酸的”；
- `plus`：`enSenses` 仅两条形容词义，缺介词/名词主要义；
- `evolve`：`enSenses[0]` 为较弱的 `work out`；
- `sensible`：`enSenses` 只覆盖“可感觉的/能感知的”，缺常用“明智的、合情理的”；
- `trash`：`enSenses[0]` 为 `worthless people`，未先给“垃圾/废物”名词主英义。

### 局部冗余/提示

- `critical` 中文「危急的，临界的；危急的，危象的」重复“危急的”；
- `advancement` 仍有 `[医] 徙前术`；`john`、`passion` 等保留原始词典中的敏感/口语义项，均属 pending/retained，不构成本轮回归；
- 其余 60 词样本中多数本轮修订/已审词（`closer`、`convert`、`chronic`、`occupy`、`easier`、`intangible`、`identify`、`selective`、`margin`、`assure`、`priority`、`capacity`、`cease`、`melt`、`evil`、`humble` 等）释义与搭配正常。

## 3. 结论

- 结构、哈希、预算、A6、`--out-dir`、D2、UI 均通过；覆盖数字达到 R3 返工目标且台账诚实。
- 新种子样本未再出现 R3 级别的污染义项/残缺英文释义，但 `collaboration`、`vegetarian` 等未审词仍有局部错义，`devise` 等多词英文义残缺；发布前建议继续清理，独立验收不将“覆盖达标”视为“全库语义完成”。