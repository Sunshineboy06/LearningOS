# Ice 生成中断恢复报告（2026-12-25）

## 改动文件

- `src/lib/chat-store.ts`：Ice 流式生成期间按 500ms 节流（步骤落定、thinking 时立即）把半截助手消息写入 IndexedDB，使用同一 `turnId` 并复用已有助手行；状态为 `failed`（不标 complete）。正常完成前停止调度并等待写入队列，用同一 id 覆盖为 complete；显式停止写 `cancelled`，真实失败写 `failed`。`turnMetrics` 等已有字段随 partial 一起保存。失败且已有半截文本时不将错误文本当 complete 提交。仅对 `params.ice` 路径启用周期落盘，非 Ice 行为不变。
- `src/lib/ice/resume.ts`：检查点新增可选 `draft`（正文、状态、步骤摘要、context 用量）；同 turn 合并保留已有 rounds/notes；`buildIceResume` 支持 draft-only 并在宿主提示中要求「接着已保留部分继续，不重复开头和已成功操作」。原有只读结果回放、写入 notes、TTL 与完成清理逻辑保留。
- `src/components/ice/desk/IceDeskBridge.svelte`：在已有未提交改动之上仅做最小追加。记住上次快捷弹窗会话（localStorage），挂载及 `select_session` 时若末条助手消息为非 complete 状态，则重建中断的 activeTurn（显示「已中断，保留已生成的部分」/「已停止，保留已生成的部分」，含正文、turnMetrics、context 用量与附件），并发布 snapshot。未修改 `IcePanelWindow.svelte`、`CompanionPanel.svelte`、`IceStepTrail.svelte`、`IceUsageLine.svelte`。
- `src/components/ice/desk/iceDeskRecovery.ts`（新增）：从 ChatMessage 行识别中断 turn 并构造 `IceDeskTurnView`，以及 remembered session 读写。
- 测试新增：`src/lib/ice/interrupt-recovery.test.ts`（6 项）、`src/components/ice/desk/iceDeskRecovery.test.ts`（3 项）、`src/components/ice/desk/IceDeskBridge.test.ts`（追加 3 项）。

未修改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`、`scripts/**`、`server/**`、`src/lib/ice/turn.ts` 及禁止触碰目录。未改 git 状态、未安装/升级依赖。

## 实际运行的命令与结果

- `node scripts/dev.mjs test src/lib/chat-turn.test.ts src/lib/ice/resume.test.ts src/lib/ice/runtime.test.ts`：3 files / 56 tests passed。
- `node scripts/dev.mjs test src/lib/ice/interrupt-recovery.test.ts`：1 file / 6 tests passed。
- `node scripts/dev.mjs test src/components/ice/desk/iceDeskRecovery.test.ts src/components/ice/desk/IceDeskBridge.test.ts`：2 files / 6 tests passed。
- `node scripts/dev.mjs test src/lib/ice/ src/components/ice/ src/lib/chat-turn.test.ts src/lib/chat-v1.test.ts`：37 files / 293 tests passed。
- `npm run check`：1757 FILES，0 ERRORS，0 WARNINGS，0 FILES_WITH_PROBLEMS。

覆盖场景：流式工具步骤 + 半截文本整页重载后从 IndexedDB 读取（无 abort 信号、内存 Promise 已消失）、显式停止、真实流失败、正常完成覆盖 partial 且只留一条助手消息并清理检查点、重载后再次提问/重试复用 `ice/resume` 检查点且不重复成功写入、timeline/inquiry/未读通知不重复、快捷弹窗恢复与 retry。

## 未验证项与风险

- 未在共享 Dev 上做真实桌面重载手动演练（避免触发共享 Dev 热更新/动到用户数据）；以上均为 vitest + happy-dom + fake-indexeddb 自动化验证。
- 快捷弹窗恢复仅还原正文、状态形态、`turnMetrics`（含工具计数/耗时/context 用量）及附件，不还原完整步骤 trail（未改契约导出检查点步骤）；步骤详情保存在 resume 检查点供续写。
- 主窗口 `#/ice` 合成页的旧通道不经过 Ice runtime（`params.ice` 为空），未启用周期 partial 落盘，行为保持原样。
- 未运行全量 `npm test` 与 `npm run build`；未提交 git。
