# NEEDS P2-C（Z6 记忆数据安全，需要 Core / 后续配合）

- 日期：2026-12-22
- 对应工作流：ZCode P2 工作流 C（Z6 记忆数据安全 P2）
- 说明：以下均为 UI 侧无法单独解决、或需要 core 保持契约一致的项；本次未修改 `src/lib/**`。

## 1. 删除长期记忆时 core 侧原子清理关联 Ice 冲突（建议）

- 现状：`deleteMemory(id)` 只软删长期记忆并写入回收站，不清理 `ice.memory.journal.v1` 中 `conflicts[].existingMemoryId === id` 的冲突；`resolveIceMemoryConflict` 在该原记忆不存在时一律抛“记忆已变化”，导致冲突无法通过正常操作解决。
- 本次 UI 补偿：删除成功后由 `memoryView.ts` 的 `cleanupConflictsForDeletedMemories` 读取最新 `getIceMemoryState()`，对相关 `conflict.candidateMemoryId` 调用已公开的 `rejectIceMemoryCandidate(candidateId)`（最多清除候选及其冲突），再刷新状态；失败时如实报错并把冲突标为“已失效”。
- 请 core 考虑：在 `deleteMemory` 内部同步移除 `existingMemoryId === id` 的冲突（可连同候选），或提供按 `conflictId` / 失效冲突清理的公开 API，避免 UI 分步补偿。

## 2. `clearIceMemoryData(filter)` 无法表达“仅无课程范围（全局）事件”（阻塞一个 UI 子场景）

- 现状签名：`clearIceMemoryData(filter?: { spaceId?: string; kind?: IceMemoryEvent['kind']; from?: number; to?: number })`。
  - `filter` 缺省 → 删除整个 journal metadata key；
  - `filter.spaceId === undefined` → 视为不限制课程；
  - `filter.spaceId === string` → 仅匹配 `event.spaceId === string`。
- 结果：无法只清除 `event.spaceId === undefined`（全局/无课程）的 events。`MemoryDataPanel` 在 footprints 模式 `dataScope='global'` 时已禁用行为记录清除并提示用户切换范围，避免误清其它课程；但产品上仍缺该能力。
- 建议：过滤条件支持 `spaceId: null`（仅无课程范围）或显式 `globalOnly?: boolean`；同时可返回实际移除数量（当前 `Promise<void>`，UI 只能按同一推导规则预估数量）。

## 3. 敏感内容过滤统一到 core（安全一致性）

- 现状：`src/lib/ice/memory.ts` 的 `sensitive` 正则 / `safeMemory` 只用于 `getIceMemoryState()` 过滤展示、`consolidate` 清理和 AI 工具入口；`createMemory` / `updateMemory` 不拒绝敏感内容，`buildMemoryPromptContext` 也未按 `safeMemory` 过滤。因此手动或历史写入的含 URL/邮箱/≥11 位数字/`sk-`/密码/密钥/验证码/身份证/银行卡等内容的记忆可能从 UI 消失但仍进入 AI 上下文。
- 本次 UI 防护：`memoryView.ts` 复制了与 core 完全一致的 `sensitive` 正则，在新增/编辑（含锁定记忆）/合并提交前拒绝并给出中文错误；`buildMemoryPromptContext` 的老数据风险仍在。
- 建议 core：
  - 在 `createMemory` / `updateMemory` 入口与 `safeMemory` 使用同一判定并抛出明确错误（或返回可识别失败），保证 UI/工具/导入路径一致；
  - `buildMemoryPromptContext` 与 `selectIceMemories` 统一按 `safeMemory`（或 `clean`）过滤，确保敏感内容不进入模型上下文；
  - 若以后调整敏感正则，请同步通知 UI（当前 `memoryView.ts` 保持同一字符串）。

## 4. 失效冲突/孤立候选清理 API（建议）

- 现状：`rejectIceMemoryCandidate(candidateId)` 在候选不存在时直接返回 `false`，不会移除引用该候选的 conflict；若冲突候选已被历史操作删除而 conflict 残留，则没有公开 API 能清掉它。UI 只能标记“已失效”并说明无法通过界面清理。
- `getIceMemoryState()` 目前原样返回所有 `conflicts`（包括指向已删除长期记忆/已缺失候选的条目）。
- 建议：core 提供 `pruneIceMemoryConflicts()` 或在 `getIceMemoryState()` 中过滤/清理无效冲突；或让 `rejectIceMemoryCandidate` 在候选缺失时仍清理匹配的 conflicts。

## 5. CONTRACT.md 补齐 Z6 导出记录（建议）

- `resolveIceMemoryConflict(conflictId, resolution, content?)`（既有 NEEDS-z6 第 4 节）与本次已消费的 `rejectIceMemoryCandidate(candidateId: string): Promise<boolean>`、`clearIceMemoryData(filter?)` 的过滤字段应补入 `CONTRACT.md` / `docs/requests/learningos-night/CONTRACT.md`，避免后续再次出现“未导出/仅支持全部清除”的过时描述。
- 旧 `NEEDS-z6.md` / `STATUS-zcode-z6.md` 中“行为与对话摘要仅支持全部清除”“未消费 rejectIceMemoryCandidate”等已由本次实现覆盖，请以 `STATUS-zcode-p2-C.md` 与本文为准同步修订。

## 6. 记忆变更广播（沿用 NEEDS-z6 #3，仍开放）

- `consolidateIceMemory`、`resolveIceMemoryConflict`、`undoIceMemoryBatch`、`clearIceMemoryData` 完成后仍不 emit `memoryChanged`/`onMemoryChanged`；记忆中心操作后会自行重新 `getIceMemoryState()`，但其它已挂载视图不会自动刷新。建议 core 在上述操作完成后广播 `memoryChanged`（或新增 `onIceMemoryChanged` 并从 `src/lib/index.ts` 导出）。

## 7. 非阻塞：与 UI 推导保持一致的清除规则

- UI 的确认数量按 core 语义推导：`filter` 匹配的 events 被移除 → 引用这些事件的 summaries 被移除 → 对应 candidates 被移除（同时移除 `candidateMemoryId` 匹配的 conflicts）→ `summaryIds` 含受影响摘要的 batches 被移除；无 filter 为整 journal（包括没有 events 关联的摘要/候选/冲突/批次）。
- 若 core 后续调整 `clearIceMemoryData` 的派生/清理规则（例如只移除完全由被删 events 构成的 summary，而非 `some`），请同步修改 `journalClearTargets`，避免确认数量与实际不一致。
