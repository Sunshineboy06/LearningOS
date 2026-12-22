# ZCode R3 词典返工脱敏工单（仅含词头与检查项）

> 本工单故意不包含任何异常释义、乱码或原始词条文本。开始工作前也**不要**读取 `fresh-sample-review-r3.txt`、`full-scan-r3.json` 之外的整段原始词条内容；需要核对时用脚本只输出词头、计数、哈希或布尔结果，不要打印释义原文。

## 基线与边界

- 基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`
- 独占文件：`public/dict/**`、`public/sw.js`、`scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts`
- 端口段：`5570–5579`
- 不得改 Agent/Coach/UI/`contract.test.ts`；不得改 `docs/reports/personal-agent-234-acceptance-r3/**`；不得直接手改生成分片绕过源数据与构建管线。
- 禁止 Git 写命令、禁止装/升级依赖、禁止读取密钥、零外部网络。
- 报告写入 `docs/reports/personal-agent-234-ZCode-rework-r3.md` + 同名证据目录；Handoff 写入 `docs/requests/personal-agent-234/R3-DICT-HANDOFF.md`。

## 任务 A：结构修复

1. 修复全库 4 条无词性英文释义的开头残缺问题：
   - `unrecorded`
   - `unalienable`
   - `unsaleable`
   - `unseeable`
2. 保留 8 条以冠词或缩略形式开头的合法项，不得误改：
   - `ain't`、`buzzsaw`、`can't`、`I'd`、`I'm`、`litho`、`OE`、`won't`
3. 在结构规则与单测中加入“无词性英文释义以 `a ` + 小写词开头”的检测；修正 `bareALeakCount` 统计使上述 4 条能被检出。
4. 全库复扫目标：
   - `danglingEn=0`
   - `oddQuotes=0`
   - `parenIssues=0`
   - `emptyEnMeaning=0`
   - `emptyZhMeaning=0`
   - `emptyPosSenses=0`
   - 报告 `emptyEnPos` 与 See-only 的精确计数且不恶化。

## 任务 B：按词头逐项修复本轮盲抽问题

只修改对应词条的源数据/审校台账，然后用构建脚本重建。修复类别：

| 词头 | 修复要求 |
|---|---|
| `ethical` | 删除一项错误的中文引申义；删除误挂领域行 |
| `ounce` | 删除一项与重量单位无关的错误义项；删除含异常字符的领域行 |
| `append` | 删除一条与词典无关的长文本污染义项 |
| `donkey` | 补充主要动物义项对应的英文释义 |
| `charm` | 补充主要“吸引力/魅力”义项对应的英文释义 |
| `overall` | 补充常见形容词/副词/名词主要英文义 |
| `lump` | 补充主要名词/动词英文义 |
| `stir` | 补充主要名词/动词英文义 |
| `curb` | 补充主要名词/动词英文义 |
| `damp` | 补充常见形容词英文义 |
| `everybody` | 词性修正为 `pron.` |
| `corruption` | 修正领域行中的错字 |
| `decent` | 补充常见中文义“像样的/得体的” |
| `canvas`、`illustration`、`vehicle`、`container` | 逐条核实误挂领域行并清理 |

同时保持 R2 已修词不回归：`justify`、`instance`、`bother`、`safer`、`prospect`、`boast`、`awful`、`coincide`、`devastate`、`juncture`、`somehow`、`circular`、`marital`、`whistle`。

## 任务 C：审校覆盖与诚实台账

- 高频 889 词：`reviewed` 从 356 提升到 **≥ 445（≥ 50%）**。
- 九书 10,180 词：`reviewed` 从 472 提升到 **≥ 611（≥ 6%）**。
- 全库：未逐词实际审过的条目不得标 `reviewed`；`hasRetainedVerified=false`。
- 每个新增 `reviewed` 必须基于逐词实际复核并修改源数据/台账，不得批量改状态充数。
- 用 `scripts/dict-learner/export-audit.mjs` 重新生成台账并报告前后计数；独立验收会用新随机种子盲抽。

## 任务 D：构建与回归

- A6：派生链接全部为人工白名单、无悬空、反例干净、正例存在。
- 预算：基础词典 ≤ 12 MB、单分片 ≤ 1.5 MB；基础/扩展/ranked 哈希 0 错配。
- `--out-dir` 构建不污染 `public/dict`。
- 离线字典代际与 `public/sw.js` 兼容；D2 11/11；词典 UI 28/28（如可复跑）。
- 完成后运行并记录：`npm run check`、`npm test`、`npm run build`（隔离 `--outDir`）。

## 输出与防审核规则

- 不要在对话、日志或命令输出中打印词典原始条目、完整 JSON 分片或异常释义文本。
- 需要查看条目时，用一次性 Node 脚本只输出：词头、字段名、长度、布尔检查结果、计数或哈希。
- 逐词修改分批执行，每批只报告词头与校验摘要。
- 遇到疑似触发内容审核的条目时，改为脚本内处理并只输出词头，不要重试打印原文。