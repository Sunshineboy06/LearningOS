# R4-DICT-HANDOFF · 词典 F5 返工交接（ZCode）

- 日期：2026-12-22
- 基线 HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`
- 详细报告：`docs/reports/personal-agent-234-ZCode-rework-r4.md`
- 证据目录：`docs/reports/personal-agent-234-ZCode-rework-r4/`
- 范围：只改词典独占文件；未改 Agent/Coach/UI/契约/`package.json`/`public/sw.js`，未改 R4 验收目录或其他窗口报告。

## 1. 新词典版本与离线基线

| 项目 | 值 |
|---|---|
| 基础词典 `public/dict/meta.json` | `buildDate=2026-12-21`（构建时 UTC 日期；本机 2026-12-22 构建），`rankLimit=60000`，`entryCount=58226`，SHA-256 `eaf55a5f9fd6eba95bd8c0f8c7054653fdbf1c482472f09b51e81931f6590cd8` |
| 基础分片 / 预算 | 26 分片合计 **11,045,720 B**，含 meta+LICENSE 共 **11,049,249 B**（≤12,000,000），最大分片 `s.json` **1,233,075 B**（≤1,500,000），哈希 0 错配 |
| `ranked.txt` | 58,226 行 / 658,255 B，SHA-256 `f0b6766b52c20ffe232a8d050a4fc9408e4b480082f37fadc1237f4c63c183f1`（未变） |
| 扩展词典 `public/dict/ext/meta.json` | **`version=ext-105ded126f18`**（R4 基线 `ext-5f85245b0fbb`），`entryCount=2144`，`totalBytes=746,078 B`，最大分片 100,922 B，哈希 0 错配 |
| A6 派生 | 2,280 条、非白名单 0、悬空 0、反例干净、正例存在 |
| `public/dict` 文件数 / 树哈希 | 56 文件；`verify-dict-outdir` 口径树哈希 **`4146fe8cc6dd8a56c8f11b866488a38125f56981a35b62c00d88551204e6b01e`**（`public/dict` 构建前后、隔离 `--out-dir`、`dist-prod/dict` 三处一致） |
| 离线缓存代际 | 仍由 `public/sw.js` 按 base meta + ext meta + ranked hash 运行时生成；`sw.js` 未改；D2 已验证 |

## 2. 本轮修改文件清单（词典独占范围）

### 2.1 源数据与台账
- `scripts/dict-learner/r4-rework.mjs`（新增）：`r4Definitions` 55 键、`r4EnSenses` 71 键、`r4ReviewedWords` 70 键、`r4Phonetics` 0 键；覆盖 13 个 R4 点名词、3 处 `欧州` 错字、pending 高频/九书同类清理、已审 retained 词主英文义补齐。
- `scripts/dict-learner/content-review.mjs`：接入并合并 R4 数据（最后合并以覆盖旧值），导出 `rework4Words`。
- `scripts/dict-learner/export-audit.mjs`：`manualReviewWords` 纳入 `rework4Words`。
- `scripts/dict-learner.test.mjs`：新增 `R4: fixes blind-sample residual defects and protects main English senses`（13 点名词禁用错义/必备主英文义/英文义完整性 + R3 回归保护）。

### 2.2 生成产物（由 `node scripts/build-dict.mjs` 重建，未手改分片）
- 相对 R4 快照变化的文件：`public/dict/{a,b,c,d,e,f,g,h,i,j,k,l,m,o,p,r,s,t,v}.json`、`public/dict/meta.json`、`public/dict/ext/e.json`、`public/dict/ext/meta.json`（22 文件）。
- `public/dict/` 与 `public/dict/ext/` 共 56 文件全部哈希与 meta 自洽。

## 3. 构建与验证命令

```text
node scripts/build-dict.mjs
node scripts/dict-learner/export-audit.mjs --out docs/reports/personal-agent-234-ZCode-rework-r4/dict/ledger
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/full-scan-r4.mjs
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/structure-scan-r4.mjs
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/audit-dict-independent-r4.mjs
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/verify-dict-outdir-r4.mjs
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/verify-d2-r4.mjs
node docs/reports/personal-agent-234-ZCode-rework-r4/scripts/verify-dictionary-ui-r4.mjs
npm run check
npm test
npm run build -- --outDir C:\Users\21715\AppData\Local\Temp\lo-zcode-r4-build\dist-prod --emptyOutDir
```

| 检查 | 结果 | 证据 |
|---|---|---|
| `npm run check` | exit 0；0 errors / 0 warnings | `logs/check.log` |
| `npm test` | exit 0；182 文件 / 1,706 项通过（含其他并发窗口改动） | `logs/test.log` |
| `npm run build`（隔离 outDir） | exit 0；630 modules，10.39s；`dist-prod/dict` 与 `public/dict` 同哈希 | `logs/build-prod.log` |
| 词典/离线专项单测 | exit 0；3 文件 / 44 项 | `logs/dict-unit-tests.log` |
| 全库结构扫描 | exit 0；`checksAllPass=true`；`danglingEn=0, oddQuotes=0, parenIssues=0, emptyEnMeaning=0, emptyZhMeaning=0, emptyPosSenses=0, emptyEnPos=167`；See-only 41/40/39（不恶化）；旧 IPA 0 | `dict/full-scan.json`、`logs/full-scan.log` |
| 独立结构扫描 | exit 0；`danglingEn=0, oddQuotes=0, emptyPos=0, emptyEnPos=167, badCollocPos=1`（合法误报） | `dict/structure-scan.json`、`logs/structure-scan.log` |
| 独立审计（自有种子） | exit 0；A6 2,280 / 0 / 0 / 反例干净 / 正例存在；哈希 0 错配；`hasRetainedVerified=false` | `dict/independent-dict-summary.json`、`logs/independent-dict-summary.log` |
| `--out-dir` 隔离 | exit 0；`publicUnchanged=true`；56 文件树哈希 `4146fe8c…` | `dict/build-outdir-check.json`、`logs/build-outdir.log` |
| D2（端口 5571/5572，数据 5578/5579，自有副本） | **11/11**，`errors=[]`，469 同源请求、零外域 | `d2-independent.json`、`logs/d2-r4.log` |
| 词典 UI（端口 5573/5574，数据 5578/5579，自有副本） | **28/28**，`pageErrors=[]`（脚本副本加入点击前就绪等待/滚动定位/重试，未改验收原脚本） | `ui-dictionary-report.json`、`logs/ui-dictionary-r4.log`、`UI-*.png` |

## 4. 覆盖前后数字（如实口径）

| 范围 | R4 基线 reviewed / pending | 本轮后 reviewed / pending | 比例 |
|---|---|---|---|
| 高频 889 | 478 / 411（53.8%） | **507 / 382**（57.03%） | ≥478 达标 |
| 九书 10,180 | 656 / 9,524（6.44%） | **704 / 9,476**（6.92%） | ≥656 达标 |
| 全库 58,226 | 0 / 58,226 | **0 / 58,226** | 未虚报 |

- `hasRetainedVerified=false`；新增 reviewed 均逐词复核并同步修改源数据（中文/英文释义或领域行），无只改状态充数。
- 13 个点名词修前/修后明细见报告第二节；另修复全库 3 处 `欧州`→`欧洲`（`race`、`earn`、`CERN`），重建后 `欧州` 扫描 0 命中。

## 5. 等待项 / 给协调者与独立验收

1. 独立验收请以 `LO_R3_LEDGER_DIR` 或 `export-audit.mjs --out <独立目录>` 重新生成台账；本窗口只写自有 `docs/reports/personal-agent-234-ZCode-rework-r4/dict/ledger/`，未改 `docs/reports/personal-agent-234-DeepSeek-C/` 或其他报告目录。独立验收盲抽种子请使用新的独立种子（本窗口自有种子 `zcode-r4-20261222-blind` / `zcode-r4-j05-20261222` 不复用验收种子）。
2. 全库仍未逐词语义审校（0/58,226），高频/九书仍各有 382 / 9,476 个 pending；剩余未审词仍可能存在 ECDICT 弱释义或领域残留，不能视为“全库语义完成”。
3. 扩展版本从 `ext-5f85245b0fbb` 变为 `ext-105ded126f18`；若后续还有词典源数据改动，需重新运行 `node scripts/build-dict.mjs` 并同步验证 D2 与哈希。
4. 本窗口未做真实模型教学质量评测（B5 不在范围），未触碰安装版/用户数据，零外部网络；不自我宣布验收通过。
