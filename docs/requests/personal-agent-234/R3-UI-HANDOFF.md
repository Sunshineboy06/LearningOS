# R3 UI 返工交接（DeepSeek · Claude Code）

- 日期：2026-12-21
- 角色：DeepSeek（Claude Code），R3 工单第六节：契约导出守护、根目录残留隔离、UI/视觉/密钥回归
- 报告：[docs/reports/personal-agent-234-DeepSeek-rework-r3.md](../../reports/personal-agent-234-DeepSeek-rework-r3.md)
- 证据目录：[docs/reports/personal-agent-234-DeepSeek-rework-r3/](../../reports/personal-agent-234-DeepSeek-rework-r3/)

## 1. 给协调者：契约守护改动

- 修改文件：`src/lib/contract.test.ts`（本轮预批准，仅向 `FUNCTIONS` 追加）
- 修前：`FUNCTIONS` 257 项；运行时扫描 `src/lib/index.ts` 的实际函数/构造器导出共 **494** 项，缺失 **237** 项（含 `retryEnglishCoachQuizGrade`、`recordEnglishCoachPlaybackRange`、`getEnglishCoachAsyncIdentity`、`getAgentHostCapabilities`、`getManualAiSettings` 以及大量既有模块函数；完整修前清单见 `logs/runtime-exports.log`）。
- 修后：在 `FUNCTIONS` 末尾追加全部 237 个缺失运行时导出名（含 6 个构造函数导出：`AccountError`、`AiError`、`BilingualQueue`、`ExerciseError`、`ImportError`、`StudyBrowserError`，其余为函数），总数 **494** 项，无重复；未删除、改名或改写任何既有项（仅给原最后一项补了数组尾逗号）。
- 验证：
  - 运行 `npx vitest run --config docs/reports/personal-agent-234-DeepSeek-rework-r3/scripts/runtime-scan.config.mjs`：`RUNTIME_FUNCTIONS=494 MISSING=0 EXTRA=0`（`logs/runtime-exports-after.log`、`logs/runtime-exports.json`）。
  - 运行 `npx vitest run src/lib/contract.test.ts`：exit 0，**501 / 501 passed**（`logs/contract-test.log`）。
- 未改 `src/lib/index.ts`、`src/lib/types.ts`、`package.json`、`vite.config.ts`。

## 2. 给协调者：根目录残留处置建议

- 已将三个根目录未跟踪残留**移动**（未删除）至 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/`，移动前后大小/mtime/sha256 一致：
  - `(x.innerText`：0 B，mtime `2026-12-21T07:28:22.6781927Z`，sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
  - `0){`：0 B，mtime `2026-12-21T07:56:15.5948540Z`，sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
  - `LearningOS-English-Coach.zip`：1,768,172 B，mtime `2026-12-19T14:16:04.0364575Z`，sha256 `ecbd8d7b2f3d233d34a0fb8d4632deba7799a94ea48d75e98df4943312fc5b9d`
- 根目录 `git status --short` 变化：移动前有 3 行 `?? (x.innerText`、`?? 0){`、`?? LearningOS-English-Coach.zip`；移动后根目录这三行全部消失（`logs/git-status-before.txt`、`logs/git-status-after.txt`、`logs/quarantine-manifest-{before,after}.json`）。
- **建议**：提交前请协调者确认后删除 `quarantine/`（或至少将 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/**` 排除在提交外），避免 1.7 MB 无关压缩包进入仓库历史。本窗口按规则未删除原件。

## 3. 给协调者：EOL 变化

- 产品源码本轮仅改 `src/lib/contract.test.ts`：保持文件原有 **CRLF**（编辑前 229 个 CRLF，编辑后 279 个 CRLF，裸 LF=0、裸 CR=0），未引入 EOL 转换。
- Git 仍会对该文件提示 `CRLF will be replaced by LF the next time Git touches it`（既有工作树/换行归一提示，不是本轮引入）；提交时请按仓库现有换行策略处理。
- 新增报告、Handoff、脚本与日志均为新建文件，不改变既有文件 EOL；被移动的三个残留文件保持原始字节与 mtime。

## 4. 给协调者：UI / 视觉 / 密钥回归结论

- **UI 代码改动**：无（R3 未修改 `src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/views/EnglishView.svelte`、`src/components/english/coach/**`、`src/components/agent/**`、`beta-env.ts`、`ai-providers.ts`、`release-desktop.mjs`）。R3 未发现新 UI 缺陷，因此不做界面重写。
- **Logo 走查**（复制 R3 `verify-logo-overlap.mjs` 到本窗口，端口 5583/5584/5586/5587，改动路径与临时目录；隔离 Chromium）：**7/7 PASS，`pageErrors=[]`**。819×614@1.25 滚动后 `.compact-top` 已滚出（`position: relative`，Logo bottom=-517 不可见），词头 `app` 完整可见且与 Logo 不相交；1280×800 与 1440×900 顶栏/侧栏/首卡正常、无横向溢出。证据：`logo-overlap-report.json`、`logs/logo-overlap-r3.log`、`new-UI-Q07-*.png`。
- **密钥扫描**：隔离构建 `dist-prod`（`npm run build -- --outDir ... --emptyOutDir`，dummy env）与 `dist-beta`（从无 `.env*` 的临时源码快照 `--mode beta` 构建，dummy env）：
  - `scan-build-secrets.mjs`：prod `780 文件 / 313 文本，realKeyHits=0，allPatternHits=0`；beta `783 文件 / 314 文本，realKeyHits=0，allPatternHits=0`，exit 0。
  - `scripts/release-desktop.mjs --scan-only --scan-dir`：prod 扫描 501 文件命中 0；beta 扫描 502 文件命中 0，exit 0。
  - dummy fixture 负向自检：exit 1，仅输出 `sk-***（已脱敏，长度 49）`，日志不含完整 dummy 值。
  - 证据：`logs/build-{prod,beta}.log`、`logs/build-secret-scan.log`、`logs/build-secret-scan.json`、`logs/secret-guard-dummy-fixture.log`。
- **定向单测**：`offline.test.ts` 8/8、`pendingGrade.test.ts` 3/3、`CoachMessage.test.ts` 10/10、`beta-defaults.test.ts` 4/4（合计 25/25，exit 0，`logs/regression-targeted.log`）。
- **全量 `npm test`**：首次运行有 2 项非本窗口失败（`scripts/build-dict.test.mjs`、`src/lib/wordbooks/data.test.ts` 超时，当时 ZCode 正在修改 `scripts/build-dict.mjs` 与 `public/dict/**`）；待其落定后复核两项 25/25 通过，全量重跑 **181 文件 / 1671 项全部通过**（exit 0，`logs/test-rerun.log`）。首次失败原始输出保留在 `logs/test.log`，未伪报全绿。
- **`npm run check`**：首次 exit 0（1521 文件 0 errors / 0 warnings），最终复核 exit 0（1522 文件 0 errors / 0 warnings），`logs/check.log`、`logs/check-final.log`。

## 5. 仍待协调者裁决 / 确认

1. **`src/lib/types.ts` 增量确认**：R3 工作树中 `quiz_grade` 可选 `quizId?` / `materialId?` 为前轮已落地的契约增量，请协调者确认是否接受（本窗口未修改 `types.ts`）。
2. **过程事项**：Codex 返工阶段代理隔离事故、ZCode 上轮越界修改 `DeepSeek-C` 证据 JSON，按分工文档留待协调者记录/裁决；本窗口未触碰相关目录。
3. **R2 遗留工程建议**（仍有效，未越权修改）：`vite.config.ts` 对 `VITE_LO_BETA_DEEPSEEK_API_KEY` 的屏蔽纵深防御、保留内测默认额度时的非前端路径、`scripts/release-desktop.test.mjs` 补充 dummy 用例、`package.json` 增加密钥扫描脚本入口。
4. **构建体积**：隔离 prod/beta 构建均有既有 >400 kB chunk 提示，不影响退出码；未做额外拆包。