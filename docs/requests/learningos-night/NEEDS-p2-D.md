# NEEDS-p2-D（ZCode 工作流 D → Core / Motion 可选增强）

- 阻塞项：无。D 项修复全部在 `CompanionPanel.svelte`、`src/components/ice/avatar/**`、`src/components/ice/progress/**` 内完成，未改契约、未改 `src/lib/**`、未改 motion。

## 可选后续（不阻塞合并）

1. **持久化 Ice 本轮终态（Core，可选）**
   - 现状：`done.result.ok === false` / `cancelled` 的失败/取消提示与重试仅在当前实时会话显示；刷新或重开历史会话后，`ChatMessage` 只有持久化的助手文本，没有失败标记，因此无法恢复失败提示与重试入口（`ChatMessage` 契约暂无字段）。
   - 建议：如需跨刷新保留失败/取消提示，可在 `ChatMessage` 增加可选结构化终态字段（如 `iceTurnStatus?: 'done' | 'error' | 'cancelled'` 或不含敏感信息的结果摘要），`CompanionPanel` 读取后即可复用现有 `IceGenerationProgress` 终态提示与重试入口。

2. **保证 `sendChatMessageStream` 始终发出终态事件（Core，契约说明）**
   - 现状：当前 core 的 `runBoundIceTurn.finish()` 在失败/取消时发 `error`/`cancelled` 事件、成功时发 `done`，UI 已据此记录真实终态并防止 `finally` 覆盖。但 `sendChatMessageStream` 返回类型是 `ChatMessage`，不包含 `IceTurnResult.ok`；若未来 core 在 resolve 前不发送终态事件，UI 无法从返回值判断本轮失败。
   - 建议：在 CONTRACT / core 测试中明确“resolve 前必发终态 `done` / `error` / `cancelled` 之一”，或把本轮 `ok` 摘要暴露给调用方。

3. **`TextShimmer` 关闭 live / 装饰模式 prop（Motion，可选）**
   - 现状：`src/components/motion/TextShimmer.svelte` 固定输出 `role="status"` + `aria-live="polite"`，且无 props 可关闭；`IceGenerationProgress` 已通过“活动阶段根元素不再带 live、只让 TextShimmer 成为唯一 live region”消除嵌套。
   - 建议：若后续希望由调用方显式管理 live region，可给 `TextShimmer` 增加如 `live?: boolean`（或 `decorative?: boolean`）prop，默认保持现状以兼容既有测试；非阻塞。

4. **导航能力元数据从公开导出读取（Core，可选）**
   - 现状：`isNavigationStep` 在 UI 侧静态维护 manifest 的导航能力白名单（与当前 `src/lib/ice/manifest.ts` 的 `navigation` map / `effects: ['navigate']` 一致：`nav.*`、`review.open_review`、`library.open_article`、`settings.open_section`、`english.open_coach`、`english.handoff_to_coach`、`exam.create_plan`，并保留 `ui.focus`/`ui.scroll`/`ui.open_panel`）。UI 按 AGENTS 不能深层导入 `src/lib/ice/manifest.ts`。
   - 建议：若未来 manifest 新增导航能力，可由 `src/lib/index.ts` 公开只读的导航能力名列表/查询函数，UI 直接消费，避免静态清单漂移。

5. **既有 Core P2 失败聚合（早晨复核项，非 D 范围）**
   - 现状：`src/lib/ice/turn.ts` / `runtime.ts` 的“失败写 → 成功读 → 最终 `ok:true`”洗白、`allowedSpaceIds=[]` 归属校验、`chat-store` scope 覆盖等仍由 Core 跟进；本轮 UI 已能在 core 发出 `error`/`cancelled` 终态时正确保持失败状态，并给出可读提示与重试。
