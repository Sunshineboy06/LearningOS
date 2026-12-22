# NEEDS-z1（Z1 → core / 其他工作流）

- 阻塞项：无。`getIcePageContext` 已从 `src/lib/index.ts` 导出；`sendChatMessageStream` 已按 `CONTRACT.md` 支持可选 `ice: { context, onEvent }`，Z1 已接线并通过定向测试，未修改 core。

## 可选后续（不阻塞）

1. **持久化 Ice 步骤（core 契约可选扩展）**
   - 现状：`ChatMessage` 只持久化 `studyResults`，`IceStepTrail` 只在当轮进行中/刚完成的会话内展示；刷新或切换会话后看不到 Ice 工具步骤轨迹，只能看到结果卡。
   - 建议：若希望跨刷新保留步骤轨迹，需要 core 在 `ChatMessage` 或 `sendChatMessageStream` 回写路径增加结构化 `iceSteps` / `toolSteps` 字段（只存 id/name/title/status/durationMs/摘要，不存敏感内容），Z1 可直接用 `IceStepTrail` 渲染。

2. **Ice step 的导航/效果标签（core 可选扩展）**
   - 现状：Z1 按 `IceToolStep` 的 `name`（`nav.*` / `ui.*`）判断 `navigating`，步骤行显示 `title`、`name`、`result.summary` 或错误 `message`。
   - 建议：若 core 在 step 事件中提供 UI effect 的 `stepLabel`（如「打开课堂」）或 `effects` 摘要，Z1 可优先展示真实步骤文案；当前无此字段也能正常显示能力标题。

3. **EnglishView 待回复气泡（Z2/负责人范围）**
   - `src/views/EnglishView.svelte` 的 pending 气泡仍为 `<p class="stream-text">{streamingText || '正在思考…'}</p>`；Z1 按文件边界未改。若允许，可改为复用 `src/components/ice/progress/IceGenerationProgress.svelte`（或至少 `TextShimmer`），保持 Coach 与 Ice 等待体验一致。

4. **上下文提示行文案（仅提示）**
   - `CompanionPanel` 的上下文提示仍为 `AI 会参考：...`，因为既有测试 `renders the full context hint...` 锁定该字符串；若决定统一为 `Ice 会参考：`，需同时更新该测试（Z1 可自行处理，若负责人确认可改）。
