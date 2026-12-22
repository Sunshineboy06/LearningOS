# R3-DICT-HANDOFF · 词典返工交接（Claude Code 接手原 ZCode 范围）

日期：2026-12-21  
基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`  
接手说明：原 ZCode 的 Qwen 通道被内容审核拦截无法继续；由 Claude Code 独立窗口接手并完成词典返工范围。工作树中 ZCode 遗留的 `r3-rework.mjs`、`r3-domain-cleanup.mjs` 与中间产物已核实保留，并在其上补修台账/英文不一致和新种子盲抽缺陷。  
详细报告：`docs/reports/personal-agent-234-Claude-dict-rework-r3.md`  
证据目录：`docs/reports/personal-agent-234-Claude-dict-rework-r3/`

## 1. 词典版本与离线基线（最终）

| 项目 | 值 |
|---|---|
| 基础词典 `public/dict/meta.json` | `buildDate=2026-12-21`，`rankLimit=60000`，`entryCount=58226`，SHA-256 `a2d85ef57a29bf496c8169cfdcdc6058f093ca8ec0b5659aff258739f890c58e` |
| 基础分片/预算 | 26 分片合计 **11,042,677 B**，含 meta+LICENSE 共 **11,046,206 B**（≤ 12,000,000），最大分片 `s.json` **1,232,875 B**（≤ 1,500,000），哈希 0 错配 |
| `ranked.txt` | 58,226 行 / 658,255 B，SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`（内容未变） |
| 扩展词典 `public/dict/ext/meta.json` | **`version=ext-5f85245b0fbb`**（ZCode 中间版 `ext-d0944529d9d7`；R3 基线 `ext-c34b21692840`），`entryCount=2144`，`totalBytes=746064`，最大分片 100,922 B，哈希 0 错配 |
| A6 派生 | 2,280 条、非白名单 0、悬空 0、反例干净、正例存在 |
| `public/dict` 文件数 | 56（26 基础分片 + meta + LICENSE + ranked + 26 扩展分片 + ext/meta） |
| 离线缓存代际 | 仍由 `public/sw.js` 运行时按 `base meta + ext meta + ranked hash` 生成，**sw.js 未改**；D2 已验证旧代际→新代际升级与回滚（11/11） |
| 自有文件指纹（`verify-dict-outdir` 口径） | `public/dict` 56 文件树哈希 **`a33e0e65fa1e39e850eb8aa41a5df201871340885d40320421f129d967f77e4e`**（构建前后及临时输出一致） |

## 2. 本轮修改文件清单（词典独占范围）

### 2.1 源数据与审校台账
- `scripts/dict-learner/r3-rework.mjs`（ZCode 新增，Claude 接手补修）：4 条 bare-a、R3 盲抽点名错义/污染/残缺修复、误挂领域行清理、额外高频/词书词审校；Claude 追加：`accord`/`image`/`prior`/`virtual`/`palm`/`novel`/`quote`/`fleet`/`CORE`/`factor`/`inequality` 等英文主义修复、新种子盲抽词领域行清理与主义补全。最终规模：`r3ReviewedWords` 190 键、`r3Definitions` 216 键、`r3EnSenses` 104 键、`r3Phonetics` 2 键。
- `scripts/dict-learner/r3-domain-cleanup.mjs`（ZCode 新增，98 词）：历史已审词条误挂/重复领域行清理。
- `scripts/dict-learner/content-review.mjs`：接入 R3 数据并合并导出 `reviewedWords`（656 键）、`rework3Words`。
- `scripts/dict-learner/structural-rules.mjs`：`englishSenseFormatIssues` 新增 `invalid_pos`、`posless_article_start` 检测（8 条合法冠词白名单）。
- `scripts/dict-learner/high-freq-889.mjs`、`scripts/dict-learner/books-10180-curation.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner/export-audit.mjs`：R3 数据接入与台账口径兼容（ZCode 遗留修改，已核实）。

### 2.2 构建、结构规则与测试
- `scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner.mjs`（ZCode 遗留；Claude 在 `dict-learner.test.mjs` 追加 1 项跟进断言，不弱化既有测试）。
- `scripts/build-word-index.mjs`、`public/sw.js`、`src/components/offline.svelte.ts`、`src/components/offline-dict-files.ts`、`src/components/offline.test.ts`：工作树继承的既有离线改动，**本轮未再修改**；离线与 UI 回归已验证。

### 2.3 重新生成产物
- `public/dict/` 26 基础分片、`meta.json`、`public/dict/ext/` 26 分片与 `meta.json` 重建；`ranked.txt`、`LICENSE-ECDICT.txt` 未变。

## 3. 构建与验证命令

```text
node scripts/build-dict.mjs
node scripts/dict-learner/export-audit.mjs --out docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/ledger
node docs/reports/personal-agent-234-Claude-dict-rework-r3/scripts/verify-dict-outdir.mjs
```

| 检查 | 结果 | 证据 |
|---|---|---|
| `npm run check` | exit 0；0 errors / 0 warnings | `logs/check.log` |
| `npm test` | exit 0；181 文件 / 1,671 项 | `logs/test.log` |
| `npm run build -- --outDir C:\Users\21715\AppData\Local\Temp\lo-claude-r3-build\dist-prod` | exit 0；9.71s | `logs/build-prod.log` |
| 词典/离线专项单测 | exit 0；3 文件 / 43 项（20 + 15 + 8） | `logs/dict-unit-tests.log` |
| 独立全库结构扫描 | exit 0；`checksAllPass=true`、`bareALeakCount=0`、`emptyEnPos=168`、其余结构计数全 0 | `dict/full-scan-claude.json`、`logs/full-scan-final.log` |
| Task A/B 独立校验 | exit 0；45/45 断言通过 | `dict/task-ab-checks.json`、`logs/task-ab-checks.log` |
| `--out-dir` 校验 | exit 0；`publicUnchanged=true`、56 文件、树哈希 `a33e0e65…`、5,433 ms | `dict/build-outdir-check.json`、`logs/build-outdir-claude.log` |
| D2（隔离 5571/5572/5578/5579） | **11/11**，`errors=0` | `d2-independent.json`、`logs/d2-claude.log` |
| 词典 UI（隔离 5573/5574/5578/5579） | **28/28**，`pageErrors=0` | `ui-dictionary-report.json`、`logs/ui-dictionary-claude.log` |

## 4. 覆盖前后数字（如实口径）

| 范围 | R3 基线 reviewed / pending | ZCode 中间 | 最终 reviewed / pending（Claude） |
|---|---|---|---|
| 高频 889 | 356 / 533 | 451 / 438 | **478 / 411（53.8%）** |
| 九书 10,180 | 472 / 9,708 | 617 / 9,563 | **656 / 9,524（6.44%）** |
| 全库 58,226 | 0 / 58,226 | 0 / 58,226 | **0 / 58,226** |

- `hasRetainedVerified=false`（未虚报全库/未审词）。
- `content-review.mjs` 的 `reviewedWords` 共 656 键；本窗口新增 39 个逐词实际复核词并在 `r3-rework.mjs` 逐个修改源数据/台账；`prior` 原已 reviewed，仅补英文释义与结论。
- 结构：`danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`、`emptyEnPos=168`（基线 172）、`bareALeakCount=0`（修正正则后仍为 0）；See-only 严格 38 次/37 词/纯 37（宽松 41/40/39，未恶化）；旧式 IPA 全 0。

## 5. 跨窗口说明与剩余事项

1. 独立验收请用 `--out <独立目录>` 或 `LO_R3_LEDGER_DIR` 重新生成台账；本轮只写自有 `docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/ledger/`，未改 `docs/reports/personal-agent-234-DeepSeek-C/`、`docs/reports/personal-agent-234-ZCode-rework-r3/` 或其他窗口目录。
2. ZCode 原报告/证据保留未动，其版本号/哈希/覆盖为中间态；最终交付以本 Handoff 与 Claude 报告为准。
3. 剩余未完成：高频 411、九书 9,524、全库 58,226 仍为 pending；`emptyEnPos=168` 未清零；未审 pending 词仍可能有 ECDICT 弱释义/领域重复行；未做真实模型教学质量评测。
4. 本轮零外部网络、未触碰安装版与用户数据；不自我宣布验收通过，等待协调者冻结快照后独立复验。