# R2-DICT-HANDOFF · ZCode 词典返工交接

日期：2026-12-21  
基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（基线快照指纹沿用 R2 验收报告 `6f0b5ee175f89e08fb5ce63d632d13b329706eac6eb48c33c856988dc649e595`）  
证据目录：`docs/reports/personal-agent-234-ZCode-rework-r2/`  
详细报告：`docs/reports/personal-agent-234-ZCode-rework-r2.md`

## 1. 词典版本与离线基线（给 DeepSeek / 协调者）

| 项目 | 值 |
|---|---|
| 基础词典 `public/dict/meta.json` | `buildDate=2026-12-21`，`rankLimit=60000`，`entryCount=58226`，SHA-256 `1bd79efbb086d90aff137b37ecf15e4b42c9bbcb151ef6c64fddce90c3c5e97d` |
| 基础分片/预算 | 26 分片合计 11,043,129 B，含 meta+LICENSE 共 **11,046,658 B**（≤ 12,000,000），最大分片 `s.json` 1,232,888 B（≤ 1,500,000），哈希 0 错配 |
| 基础词典构建日期/内容 | 全库结构规则 + 音标体系统一 + R2 点名词条修订（详见报告，不在本文重复释义） |
| 扩展词典 `public/dict/ext/meta.json` | `version=ext-c34b21692840`，`entryCount=2144`，`totalBytes=746028`，最大分片 100,922 B，哈希 0 错配 |
| `ranked.txt` | 58,226 行，SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`（内容未变） |
| `public/dict` 文件数 | 56（26 基础分片 + meta + LICENSE + ranked + 26 扩展分片 + ext/meta） |
| 离线缓存代际 | 仍为 **55 文件**（26 基础 + 26 扩展 + ranked + 双 meta）；`public/sw.js` 运行时按 `sha256(baseMetaText + extMetaText + rankedHash)` 生成代际，本轮**无需改 sw.js**；D2 11/11 已验证旧代际 → 新代际升级、损坏回滚与零外域请求 |
| 最终自有文件指纹 | 65 个自有文件（56 词典 + 9 脚本/离线文件）合并 SHA-256 `fe01c319f0427d77c32ea627c6b2165423af0decc361c51ab9b076818123850b`（见 `dict/final-fingerprint.json`） |

## 2. 本轮修改文件清单

### 2.1 源数据与词条（不手改分片）
- `scripts/dict-learner/content-review.mjs`：R2 点名已审词/领域行修订；J05 8 词修订纳入已审；R2 点名其余待核普通词 52 词审校纳入已审（49 词补齐/整理学习义项与英文释义，3 词复核既有修订）；`reviewedWords` 结论更新；`spotCheckedWords` 拆分为 27 个盲抽样本词 + 12 个非样本定向复核词；新增 `rework2Words` 供台账区分手工修订与规则清洗。
- `scripts/dict-learner/high-freq-889.mjs`：移除已迁移到普通义项的重复领域保留项（code/current/device/mode/negative）。
- `scripts/dict-learner/extensions-data/collocations-g-p.mjs`、`collocations-q-z.mjs`：修正 justify / instance / safer 搭配释义。
- `scripts/dict-learner.mjs`：移除 online 领域保留；对已有音标人工覆盖词跳过自动音标统一，保证既定音标不被改写。

### 2.2 构建与结构规则
- `scripts/dict-learner/structural-rules.mjs`：新增 `modernizeIpa`（统一 `əː/ɒː/ei/ai/au/əu/ou/ɔi/ɒi/hw` 等旧记法到现代英式 IPA，保留已有人工音标与普通非音标占位串）；`cleanEnglishSenseText` 清理尾部逗号/分号/冒号；`englishSenseFormatIssues` 增加尾逗号与括号配对检查；`cleanEntryStructurally` 支持跳过人工音标现代化。
- `scripts/build-dict.mjs`：合并 ECDICT 换行续行；识别 WordNet 裸 `a ` 形容词标记（含单行 + 形容词词条提示）并保留真实冠词开头释义；优先丢弃纯 `See X.` 交叉引用；扩展 POS 标记（interj./aux）；导出 `encodeDictionary`；`--out-dir` 现覆盖完整管线（基础分片 + `ranked.txt` + 扩展分片/meta）。
- `scripts/build-word-index.mjs`：导出 `buildWordIndex`，支持 `--out-dir/--dict-dir`。
- `scripts/dict-learner/build-extensions.mjs`：导出 `buildExtensions({ dictDir })`，支持 `--out-dir/--dict-dir`。

### 2.3 测试与离线
- `scripts/build-dict.test.mjs`：缓存缺失时改为显式 `it.skipIf` + `console.warn` 原因；新增自包含 fixture 哈希/meta 测试；`--out-dir` 测试校验基础分片哈希、`ranked.txt`、扩展 26 分片哈希，并快照比对 `public/dict` 56 文件前后完全不变。
- `scripts/dict-learner.test.mjs`：新增 R2 词条/搭配/领域行断言、全库 IPA 统一断言；既有全库格式扫描自动覆盖新增括号/尾逗号规则。
- `src/components/offline.test.ts`：修正原“pointer 存在但无 legacy cache”命名场景，并新增“lo-dict 仅含指针、指向缺失代际时返回 0”用例。

### 2.4 重新生成产物
- `public/dict/`：26 基础分片、`meta.json`、`ext/` 26 分片与 `ext/meta.json` 重建；`ranked.txt` 内容未变；`LICENSE-ECDICT.txt` 未变。
- 未修改：`public/sw.js`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`scripts/build-wordbooks.mjs`、`Server/Agent/Coach/UI/beta-env`、`src/lib/types.ts`、`src/lib/index.ts`、`contract.test.ts`、`package.json`/lock、`vite.config.ts`；未执行 Git 写操作、未安装依赖、未读取 `.env`/真实 Key。

## 3. 台账与跨目录说明（请协调者确认）

- 语义审校台账由 `scripts/dict-learner/export-audit.mjs` 生成，原有读取路径（独立验收脚本 `audit-dict-independent.mjs` 也读取）为 `docs/reports/personal-agent-234-DeepSeek-C/`。
- 本轮按“更新语义审校台账”要求刷新了该目录下 7 个**生成型** JSON：
  `audit-summary.json`、`high-freq-889-ledger.json`、`wordbooks-10180-ledger.json`、`changes-this-round.json`、`derivations-diff.json`、`blind-sample.json`、`j05-book-sample.json`。
  未修改该目录的 `*.md` 报告、未修改 `docs/reports/personal-agent-234-acceptance-r2/**`、旧验收报告/证据或其他窗口报告正文。
- `evidence` 内自查摘要见 `docs/reports/personal-agent-234-ZCode-rework-r2/dict/ledger-summary.json`。
- 覆盖前后（如实口径）：
  - 高频 889：已审 **325 → 356**，待核 **564 → 533**；本轮手工修订/审校 44；无 `retained_verified`。
  - 11 本词书 10,180：已审 **412 → 472**，待核 **9,768 → 9,708**；本轮 73。
  - 全库 58,226：语义已审仍 **0 / 58,226 待核**（不申报逐词语义已审）。
  - 规则化整体统计：`ruleNormalized.ipaEntries=30803`、`enSensesEntries=833`，与手工修订分开计数。

## 4. 验证命令（最终状态）

| 检查 | 结果 | 证据 |
|---|---|---|
| `npm run check` | exit 0；`svelte-check found 0 errors and 0 warnings` | `logs/check.log` |
| `npm test` | exit 0；179 文件 / 1,417 项全部通过（49.13s） | `logs/test.log` |
| `npm run build -- --outDir "%TEMP%\lo-zcode-r2\dist-prod"` | exit 0；630 modules，14.85s；产物 `dict/` 56 文件与 `public/dict` 哈希集合一致 | `logs/build-prod.log` |
| 词典/离线专项单测 | 3 文件 / 40 项通过（8.32s） | `logs/dict-tests.log` |
| 独立结构扫描（本地 Node，仅输出计数/布尔/哈希） | danglingEn 0、oddQuotes 0、parenIssues 0、bare-a 0、seeOnly 38 条（37 词条，均为仅剩显式交叉引用）、IPA 旧记法计数全 0；A6 2280 派生全白名单/0 悬空/12 反例净/7 正例在；预算与哈希通过 | `dict/structure-scan-rework-r2.json`、`dict/structure-scan-before-after.json`、`scripts/safe-scan.mjs` |
| D2 离线升级/回滚（独立 preview 5571 + CDP 5572） | **11/11** | `d2-rework-r2.json`、`logs/d2-r2.log` |
| 词典 UI Q04–Q07（隔离 dev 5573 + CDP 5574） | **28/28**，`pageErrors=0` | `ui-dictionary-report.json`、`logs/ui-r2.log` |
| 端口自查 | 5570–5579 无 LISTENING 残留（仅 5573/5574 TIME_WAIT） | — |

## 5. 剩余事项 / 风险

1. 语义覆盖仍不完整（高频 356/889；词书 472/10,180；全库未逐词审校）；本轮只处理 R2 报告点名的普通词条，未读取/打印/修改敏感词条。
2. `See X.` 仍余 38 条 / 37 词条，已从“有实质释义时优先保留实质释义”规则规范化，剩余均为纯交叉引用（结构扫描已单独计数）。
3. `emptyEnPos`（无词性英文释义）由 852 降至 172（补充 interj./aux 与裸 `a ` 解析、合并续行后），未强制清零。
4. `scripts/.cache/ecdict.csv` 为 git 忽略缓存；缺失时 `build-dict.test.mjs` 会显式 skip 完整 `--out-dir` 重建测试并打印原因，其余 fixture 哈希测试始终运行。
5. 验证均在隔离无头 Chromium / 本地临时目录完成，未在真实 Tauri 安装包或真实用户数据上运行。
6. 本轮未改 UI/契约；词典侧只改数据与离线代际版本，DeepSeek 侧无需适配接口。若需回滚词典，恢复 `public/dict/**` 与上述脚本即可（未提交）。
