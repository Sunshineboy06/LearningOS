# Ice 重复写入 60 步循环修复（2026-12-25）

## 背景

用户在 Dev 的 Ice 快捷弹窗里让 Ice「继续」优化讲义 `数学分析III_第四次课程测试_讲义_v3.html`，执行步骤出现 60 步全部未完成：每步都是同一个 `files.patch`，参数 `oldText` 与 `newText` 都是 `"  </section>\n</article>"`，返回 `{"code":"conflict","message":"本轮已经执行，禁止重复写入"}`，直到用户停止。

另外用户反馈该轮之前页面又发生了一次自动刷新。核对 Dev 事件日志（`%LOCALAPPDATA%\LearningOS-Dev\events.log`）与文件时间：

- 18:43:51 UTC（本地 2:43:51）整页 `loaded/ready`，与 ZCode 的 J 会话编辑 `src/lib/english-coach/personalization.ts`（2:43:51）吻合；2:43:59 `updated` 与 ZCode 的 L 会话编辑 `src/views/TodayView.svelte` 吻合。
- 2:49–2:50 另有会话在编辑 `src/components/ice/desk/IcePanelWindow.svelte`、`src/components/ice/CompanionPanel.svelte` 及测试。
- 本次修复写入 `src/lib/ice/turn.ts`（2:50:42）、`src/lib/ice/files.ts`（2:50:43）时，Dev 在 18:50:41–43 UTC 再次整页重载；这是加载本修复触发的，之后未再改源码文件。

结论：反复自动刷新来自多个窗口同时编辑共享工作树，不是 Ice 自身刷新；在测试 Ice 前需要暂停仍在写 `src/**` 的窗口（ZCode 的 J/L、正在改 Ice 界面的会话）。

## 根因

1. **重复写入冲突绕过了失败熔断**：`turn.ts` 里 `writes.has(key)` 直接 `return fail('conflict', '本轮已经执行，禁止重复写入')`，在执行回调的失败计数与 `ICE_MAX_SAME_FAILURE`（同一调用失败 2 次后 `denied`）之前返回，所以模型每次收到冲突都能继续重试，既不计失败也不会被拦下，直到步数上限或用户停止。
2. **无实际改动的 `files.patch` 被当作成功写入**：`oldText === newText`（或替换后内容不变）时 `files.patch` 仍正常落盘成功并进入 `writes`；之后同一参数再调用就永远命中重复写入冲突。
3. **没有连续熔断轮次的硬上限**：即使全部结果都是 `REPEAT_BLOCK_PREFIX` 的 `denied`，此前只追加提示，模型若继续重复仍可循环到步数上限。

## 改动

- `src/lib/ice/turn.ts`
  - 新增 `duplicateWriteSkip`：本轮已成功执行过的相同写入（以及回抄压缩占位 `echo === 'full'`）第一次重复时返回成功跳过（步骤摘要「重复写入已跳过：本轮已经执行过相同操作，无需再次写入」，步骤状态 `done`），第二次起返回 `denied` + `REPEAT_BLOCK_PREFIX`；不再产生「本轮已经执行，禁止重复写入」冲突。
  - 连续 2 轮结果全部为 `REPEAT_BLOCK_PREFIX` 时直接收尾（「已停止重复操作：本轮相同操作已经执行过或已被阻止，没有产生新的改动；请核对当前内容后继续。」），不再继续请求模型。
  - `benignError` 移除已不再产生的旧冲突消息。
- `src/lib/ice/files.ts`
  - `files.patch` 计算完修改结果后若 `next === before`，在确认弹窗和写入之前直接返回 `invalid_input`（「这次修改不会改变文件内容（新旧文本相同）；请提供实际要新增或替换的内容，不要重复提交相同修改」）。
- 回归用例
  - `src/lib/ice/file-binary.test.ts` 新增 4 项：无改动 patch 直接拒绝且不弹确认；重复成功 append 写入被跳过且不会追加两次；模型固执重复同一成功写入时 4 步内熔断收尾；重复无效 patch 循环 4 步内停止。
  - `src/lib/ice/runtime.test.ts` 更新 2 项旧断言：重复成功写入的步骤状态由 `error` 改为 `done`（并断言摘要为「重复写入已跳过」）。

## 验证结果

- `node scripts/dev.mjs test src/lib/ice/file-binary.test.ts src/lib/ice/runtime.test.ts src/lib/ice/organize-tools.test.ts`：3 个文件、62 项全部通过。
- `node scripts/dev.mjs test src/lib/ice/`：12 个文件、108 项全部通过。
- `node scripts/dev.mjs test src/components/ice/`：20 个文件、158 项全部通过。
- `npm run check`：1749 files，0 errors，0 warnings。

## 未做 / 风险

- 没有在 Dev 窗口里用真实模型重跑这一轮「继续优化讲义」；循环由新增的模拟模型回归用例覆盖，需用户在 Dev 里再试一次确认。
- 未处理「刷新导致正在生成的内容丢失」的中断恢复（流式半截回答周期落盘/重载恢复）；如需要另开修复，避免与正在修改 Ice 界面（`IcePanelWindow.svelte`、`CompanionPanel.svelte`）的会话冲突。
- 日常流程未跑全量 `npm test` 与 `npm run build`，留待集成阶段统一执行。
