# Ice 长任务限制修复与按模型配置上下文窗口（2026-12-23）

## 背景

Dev 版 Ice 在「数学分析III 第四次测试 → 生成讲义/模拟题」对话中连续三次只回复
「请核对已完成的操作，后续步骤未完成。」。从 Dev 数据读到每轮 `modelCalls=8`、工具调用 10–15 次全部成功、最终内容为空。

根因：
1. `runBoundIceTurn` 的回合循环硬限 8 轮，且用完不强制模型停止工具调用并总结；旧伴读 agent 的 `forceFinalAnswer` 机制没有落到 Ice 上。
2. `chat-store` 在 `out.content` 为空且已有成功工具步骤时，用兜底句覆盖了真实错误（`step_limit`）。
3. 单次回复沿用 `max_tokens` 默认 2048，生成长讲义或大段工具参数容易被截断。
4. 上下文窗口是 `chat-store` 里写死的估算表，不能按模型覆盖；Ice 回合内也没有上下文压缩。

## 做了什么

- `src/lib/ice/runtime.ts`：`rounds()` 增加可选 `finalInstruction`；最后一轮不传工具并追加收尾指令。
- `src/lib/ice/turn.ts`：轮次上限 8 → 32；第 32 轮强制文本总结（模型仍要调工具则返回 `step_limit`）；每次请求 `maxTokens: 8192`；新增 `compactIceTranscript()`，回合内按模型窗口的一半压缩较早工具结果（先截断旧结果，仍超则丢弃最早工具轮，最后保留至少一轮）。
- `src/lib/chat-store.ts`：无内容时优先显示真实错误信息，不再一律兜底。
- `src/lib/model-context.ts`（新增）：按模型覆盖上下文窗口（localStorage `lo.modelContextWindows`，校验 1024–10,000,000），内置估算保留为默认值；`modelContextWindow` / `contextCompressThreshold` 优先读覆盖值。
- `src/lib/index.ts` / `src/lib/contract.test.ts`：导出并登记 `getModelContextWindowOverrides`、`setModelContextWindowOverride`、`onModelContextWindowChanged`（以及 `autoModelContextWindow`、`modelContextWindow`、`contextCompressThreshold`）。
- `src/components/settings/ModelTiersCard.svelte`：设置 › 高级 › 模型分工新增「上下文窗口」一栏，列出已启用服务商和分档模型，可填写 tokens（留空恢复自动）。

## 验证

- `node scripts/dev.mjs test src/lib/ice/runtime.test.ts src/lib/chat-context-compression.test.ts src/lib/contract.test.ts src/lib/chat-turn.test.ts`：4 个文件、**553 个用例全部通过**。
  - 新增用例：超过 8 轮继续执行、32 轮强制总结、截断错误展示、按模型覆盖窗口、Ice 中途压缩旧工具结果。
- `npm run check`：**0 errors / 0 warnings**。
- 浏览器打开 `http://127.0.0.1:5373/#/settings`：高级 › 模型分工出现「上下文窗口」，填入 `256000` 后保存成功，`modelContextWindow('demo-model')=256000`，压缩阈值 128000。（使用独立 Playwright 临时配置，未改动 Dev 窗口数据。）

## 未做 / 风险

- 未在 Dev 里用真实 DeepSeek 重新跑那条数学分析对话，需用户在热更新后的 Dev 窗口复测。
- 未运行 `npm run build`（日常开发不打包）。
- Ice 中途压缩目前是截断/丢弃旧工具结果，不是模型摘要；如果某一轮单个工具结果本身极大，仍可能被压缩到只剩前 500 字。
- 修改未提交。