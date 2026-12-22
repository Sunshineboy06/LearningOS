# R4 UI / 独立观测交接（DeepSeek · Claude Code）

- 日期：2026-12-22
- 窗口：DeepSeek（Claude Code，负责 F7 清理、契约守护与从实现窗口外独立复跑 R4 回归探针）
- 基线：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`
- 报告：[docs/reports/personal-agent-234-DeepSeek-rework-r4.md](../../reports/personal-agent-234-DeepSeek-rework-r4.md)
- 证据目录：[docs/reports/personal-agent-234-DeepSeek-rework-r4/](../../reports/personal-agent-234-DeepSeek-rework-r4/)

## 1. 契约状态

- `src/lib/index.ts` 运行时函数导出 **494** 个与 `src/lib/contract.test.ts` 的 `FUNCTIONS` **494** 个完全一致；`missingExports=[]`、`unguardedFunctions=[]`。
- R4 补齐的 `retryEnglishCoachQuizGrade` 仍在守护清单中；无新缺失，无需改 `contract.test.ts`。
- `npx vitest run src/lib/contract.test.ts`：**501/501 passed**（exit 0，`logs/contract-test.log`）。
- 本窗口无契约改动请求。

## 2. F7 根目录 `[h` 处置

- `[h`：0 字节，mtime `2026-12-21T21:21:24+08:00`，sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`，移动前 `git status --short -- '[h'` 为 `?? [h`。
- 已移入 `docs/reports/personal-agent-234-DeepSeek-rework-r4/quarantine/[h` 保留原件，未删除；移动后根目录 `git status --short -- '[h'` 为空，哈希一致。
- 根目录 `(x.innerText`、`0){`、`LearningOS-English-Coach.zip`、`[h` 四项均不存在；前三项仍在 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/`，未移动、未删除。

## 3. 密钥 / Logo / 离线回归结果

- 隔离构建：`%TEMP%/lo-r4-rework-deepseek-build/dist-prod`、`dist-beta`，均退出码 0。
- `release-desktop.mjs --scan-only --scan-dir`：`dist-prod` 501 文件命中 0，`dist-beta` 502 文件命中 0。
- 独立 `scan-build-secrets.mjs`：exit 0；12 条模式命中均为已知误报（`study-agent` 的 `task_` 子串 2 条、`transformers.min.js` 的 `task_prompts_*`/`mask_threshold` 9 条、`dict/b.json` 的 `Bearer Code` 1 条），无真实密钥；未读取 `.env` / `.env.beta.local`。
- Logo 布局独立检查（端口 5580/5582/5583/5584，隔离 Vite 配置）：**7/7 PASS**，`failures=[]`，`pageErrors=[]`。
- 离线与 UI 回归：`offline.test.ts` **8/8**、`beta-defaults.test.ts` 4/4、`pendingGrade.test.ts` 3/3、`CoachMessage.test.ts` 10/10、`StudyResultCards.test.ts` 14/14、`CompanionPanel.test.ts` 21/21（合计 6 文件 60/60，exit 0）。

## 4. R4 新回归观测（Codex 修复落地后复跑）

- Codex 的 `R4-CORE-HANDOFF.md` 已于 2026-12-22 00:58 出现，最终 `authz.ts` mtime 01:00:57、sha256 `2eedc895ec100fdeb2121f5610f0a5151f0d4179ea47c6082fce271283e86e7a`；本窗口走查前后该哈希一致。
- 按 Codex Handoff 使用隔离 Vite 配置（`envDir:false`、仅允许 `POST /local-ai/5581/v1/chat/completions`、拦截 `/gw` `/api` 与其余 POST），端口 `5580–5584`，日志 `blocked` 计数 0，走查后 `5580–5589` 全部释放。
- **R4-01/02/03 已复跑并转绿，无「等待 Codex 修复后复跑」项**：
  - W7：**38/38**（R4 基线 35/38）；取消后续答被拒、笔记数不变、无成功卡；取消后显式重委托仅写数学分析 1 篇且结果卡打开真实笔记。
  - P234：**74/74**（R4 基线 71/72），其中 **P123 9/9**（K6 制卡、归属、结果卡路由、返回上下文恢复全过），PEXAM 13/13、PBROWSER 23/23、P7 11/11、P7TURN2 5/5、P4PLAN 7/7、P9 6/6。
  - `r4-fresh-adversarial.test.ts`：**8/8**，R4-B2 `ORDER-VARIANTS` 9/9（含 `short-swap`）与 `SHORT-SWAP-DIAG` 全部 `false/true`。
  - `r4-k6-probe.test.ts`：**1/1**，`k6.allowed=true`、`k5.allowed=false`、`cancelCont.allowed=false`。
  - `r4-k6-variants.test.ts`：10 个变体全部 `allowed=true`。

## 5. 交给 Codex / 协调者的补充观察（非本轮阻断，未修改任一 Codex 文件）

独立补充探针（`scripts/extra-probes.test.ts`，35 条记录 26 通过 / 9 未达预期）额外发现：

1. **R4-02 残留语序（5 条）**：名词「要」未位于「把/将」宾语位的自然正向制卡句仍被拒绝：`按这些要点做一张闪卡。`、`把这段需要记住的内容做成一张闪卡。`、`按要点做一张闪卡。`、`根据要点做一张闪卡。`、`按这些要求做一张闪卡。`（均 `allowed=false`）。R4 点名的 K6 句、10 变体及「把/将 + 要求/需要/要点」正向句均已允许。建议评估是否将 `quoteLead` 的 `要` 限制为动词边界（排除名词「要点/要求/需要」内部），消除同类残余。
2. **课程目标绑定（防御纵深）**：对「把这段保存到数学分析（合成）。」等显式正向句，直接调用 `authorizePersistentWrite('save_note', …, '高等数学（合成）')` 返回 `allowed=true`；但 `isCourseExplicitlyAuthorizedForWrite(raw, '高等数学（合成）')` 返回 `false`，实际工具路径 `resolveTargetSpaceForWrite` 在多课程备考上下文中使用后者校验课程名，W7/P234 未复现越权。建议 Codex 复核 `authorizePersistentWrite` 是否也应对显式正向目的地与 `requestedCourseName` 做一致拒绝，避免未来调用方绕过 `resolveTargetSpaceForWrite`。

## 6. 三条命令与未完成项

- `npm run check`：exit 0，1523 文件 0 错误 0 警告。
- `npm test`：exit 0，182 文件 / 1706 测试全部通过。
- `npm run build`（隔离 `--outDir`）与 Beta 构建：均 exit 0。
- 未完成/等待：B5 真实模型教学质量仍无授权、未调用任何外部模型（本轮仅 `127.0.0.1`）。ZCode 词典返工在看本窗口最终命令运行时尚未写出 `R4-DICT-HANDOFF.md`，若词典继续变更，最终验收需在同一快照复跑。
- 本窗口未改产品代码、未改 `package.json`/lock、未执行 git commit/add/reset/checkout/stash。