# Z4 需要 core / 其他工作流配合的缺口

1. **无 core 接口缺口（已只读确认）**
   - `src/lib/index.ts` 已导出 `createExamPlan({title,date,spaceIds,kind?})`、`updateExamPlan`、`deleteExamPlan`、`getSectionRoute` 等；Z4 已按 CONTRACT 直接调用，未直接写 DB，无需新增接口。

2. **已解决（Z1 确认 + Z4 更新测试）：`ExamPrepView.newuser.test.ts` 旧标题断言**
   - Z1 已在 `STATUS-zcode-z1.md` 确认为所有非 Coach 对话统一 Ice 身份；旧标题「备考问答」不再渲染属预期。
   - Z4 已更新 `ExamPrepView.newuser.test.ts` 首条用例：验证默认收起、点击「问 AI」后 `.companion` 出现且含 Ice 身份、`[data-companion-input]` 可交互（输入后「发送」按钮由禁用变为可用）、点击「收起 AI」后卸载；未改 CompanionPanel。
   - 复跑 `npx vitest run src/views/ExamPrepView.newuser.test.ts --reporter=dot`：8/8 通过，0 失败。

3. **core / Z1：Ice 兼容回退保留旧控制块（影响 `ExamPrepView.test.ts` 2 条既有用例，仍开放）**
   - 失败用例：
     - `ExamPrepView outline flow > edits an outline from natural chat, opens it and keeps the previous version`
     - `ExamPrepView outline save-failure retry > reuses the same multi-course outline version after an assistant-message save failure`
   - 测试仍按旧协议模拟模型输出：`[[梳理考点:...]]` 与 `[[学习工具:{"tool":"outline","args":...}]]`。
   - 现状：CompanionPanel 接入 Ice 运行时后，`outline` 被当作能力名执行并返回 `unknown capability / 当前没有这个接口`，考点梳理未生成，2 条用例失败（`ExamPrepView.test.ts` 13 条中 11 通过）。
   - 已确认这 2 条不是 Z4 可自行更新掩盖的过时 UI 文案/控件断言：它们覆盖的是“聊天触发考点梳理 / 旧学习工具执行 / 保存失败重试复用同版本”的 core 兼容回退功能链路；若 Z4 改写成新协议或放宽断言，会掩盖 core 回退回归。Z4 保持原样，未改 `src/lib/**`、`CompanionPanel.svelte` 或 Ice 运行时。
   - 按夜间计划 C1「原生 tool_calls 优先 + 兼容回退」与「旧 agent 最小桥接」：请 core 在兼容回退中映射旧控制块/旧工具名（`outline` → `exam.generate_outline` 等），或由总指挥统一决定迁移口径后再改这 2 条既有用例。
