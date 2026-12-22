# NEEDS z6（记忆与行为数据管理 UI）

- 日期：2026-12-22
- 状态：非阻塞。Z6 所需的核心接口已经由 `src/lib/index.ts` 导出并完成真实接线（`getIceMemoryState`、`consolidateIceMemory`、`confirmIceMemory`、`resolveIceMemoryConflict`、`undoIceMemoryBatch`、`clearIceMemoryData`、`exportIceMemoryData` 及原有 memory API）。以下为可选增强或跨工作流说明，供 core / lead 早晨决定。

## 1. 按范围清除行为事件 / 对话摘要（可选）

- 现状：`clearIceMemoryData()` 仅清除元数据 journal 全部（events / summaries / candidates / conflicts / batches），不清长期记忆。Z6 已实现：
  - 清除全部行为/对话摘要与整理记录（保留长期记忆）；
  - 清除当前课程范围内未锁定的长期记忆（逐条 `deleteMemory`，移入回收站，跳过锁定条目）；
  - 以上两者一起清除。
- 需要 core 的缺口：若要求按类型（行为/对话）、日期或课程清除 journal 子集，请增量提供例如：
  - `clearIceMemoryData(filter?: { kind?: 'behavior' | 'conversation'; date?: string; spaceId?: string; before?: number }): Promise<void>`
  - 或 `clearIceMemoryEvents(filter)` / `clearIceMemorySummaries(filter)`。
- 当前 UI 明确标注“行为与对话摘要仅支持全部清除”，不会把全部清除伪装成范围清除。

## 2. 整理候选（journal candidates）确认前编辑 / 锁定 / 单条删除（可选）

- 现状：`IceMemoryState.candidates` 目前只有 `confirmIceMemory`、`undoIceMemoryBatch`、`resolveIceMemoryConflict` 三个出口；无法单独编辑、锁定或删除单条整理候选。
- Z6 当前行为：
  - 整理候选：确认（无冲突时）、去处理冲突、撤销所属批次；来源摘要/事件可展开查看；
  - 长期记忆 store candidates（`state.memories` 中 `status:'candidate'`）：支持编辑、锁定、归档、删除/忘记；
  - 确认后的长期记忆在“已确认”中支持编辑、锁定、归档、删除/忘记。
- 若需要候选确认前编辑/锁定，请 core 增加例如：
  - `updateIceMemoryCandidate(candidateId: string, patch: { content?: string; category?: MemoryCategory }): Promise<IceMemoryCandidate>`
  - `deleteIceMemoryCandidate(candidateId: string): Promise<boolean>`
  - 锁定候选的语义（不可自动覆盖）需 core 定义；UI 可再补按钮。

## 3. 整理 / 冲突 / 清除后向其他视图广播变更（建议）

- 现状：`confirmIceMemory` 内部调用 `createMemory` 会触发 `onMemoryChanged`；但 `consolidateIceMemory`、`resolveIceMemoryConflict`、`undoIceMemoryBatch`、`clearIceMemoryData` 不会 emit `memoryChanged`。Z6 记忆中心在操作后自行重新 `getIceMemoryState()`，但其他已挂载的视图无法自动刷新。
- 建议：上述函数完成后触发 `memoryChanged`（`onMemoryChanged`），或新增 `onIceMemoryChanged` 并从 `src/lib/index.ts` 导出。Z6 的 API 适配层可在一行内改为订阅新信号。

## 4. CONTRACT.md Z6 段补齐（建议）

- `resolveIceMemoryConflict(conflictId, resolution, content?)` 已在 `src/lib/index.ts` 导出且被 `contract.test.ts` 守护，但 `CONTRACT.md` 的 Z6 段落只列了 confirm/undo/clear/export。Z6 用它在“冲突”页实现“保留原记忆 / 用候选替换 / 合并（可编辑合并文本）/ 两条均保留”。
- 请 core 确认签名稳定并补入 CONTRACT.md：
  - `resolution: 'keep_existing' | 'replace' | 'merge' | 'keep_both'`
  - `merge` 时第三参 `content` 为合并文本；返回 `Promise<boolean>`；锁定原记忆、内容变化或不安全合并文本会抛错（UI 已原样展示错误，不伪报成功）。

## 5. 记忆总开关与“关闭自动记忆/整理”

- 现状 core 只有 `isMemoryEnabled()` / `setMemoryEnabled()` 一个总开关，同时控制 AI 读取、`recordIceMemoryEvent` 记录与 `consolidateIceMemory()` 整理。
- Z6 数据管理页的“自动记忆与整理”开关与顶部“让 AI 使用学习记忆”开关联动为同一状态，文案已说明，没有新增伪开关。
- 若产品需要“保留 AI 使用已有记忆，但停止采集与自动整理”，请 core 拆分独立开关（例如 `setMemoryAutoCapture` / `isMemoryAutoCapture`），UI 再拆成两个独立开关。

## 6. 跨工作流编译阻塞（仅记录，Z6 未改他人文件）

- 2026-12-22 最后一次运行 `npm run check`（全树并行修改中，结果随时间变化）：Z6 新增/修改文件 **0 error / 0 warning**；全树结果为 0 errors、4 warnings，全部集中在 `src/components/ice/host/HostHarness.svelte:40,42`（`state_referenced_locally` warning ×4，属 Z2 文件）。
- 此前一次运行（约 03:09）全树为 2 errors / 2 warnings，位于 `ReaderView.svelte`（`stepReadingPage`）、`PdfCanvasReader.svelte`、`ExamPrepView.svelte`；这些不是 Z6 文件，随后已被对应工作流修改，未由 Z6 处理。
- 请 Z2 对应文件所有者处理剩余 warning；Z6 未修改他人文件。
