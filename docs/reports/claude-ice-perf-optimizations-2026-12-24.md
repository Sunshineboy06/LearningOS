# Ice 响应耗时优化（工具裁剪、按需加载、写入参数压缩与耗时展示）

日期：2026-12-24

## 目标与背景

分析一次「帮我重新生成该讲义好不好」的 Ice 运行（用户侧约 288.6 s，其中成功轮 177.0 s = 模型 169.49 s + 工具 7.51 s）：

- 每轮请求发送全部 128 个工具 schema，实测约 9,218 tokens，占 12.8k 基础 prompt 的约 72%，6 轮重复约 55k tokens；
- 写入工具成功后，assistant `tool_calls` 中的大段正文会在后续每轮 prompt 中重复携带；
- 多个互不依赖的读取没有并行引导；
- 步骤条「已完成 6 步 · 7.5s」只统计工具耗时，容易被误解为整体很快；
- 中断后下一轮无法续接上一轮已读到的上下文（已在独立报告 `claude-ice-resume-2026-12-24.md` 中实现）。

## 本次改动

### 1. 工具 schema 裁剪与按需加载（Core）

涉及文件：`src/lib/ice/manifest.ts`、`src/lib/ice/gateway.ts`、`src/lib/ice/runtime.ts`、`src/lib/ice/turn.ts`、新增 `src/lib/ice/tool-budget.test.ts`。

- `ice` 模式默认只发送 37 个高频/系统提示明确点名的工具：`ice.*` 4 个、`files.*` 10 个、`library.*` 7 个、`notes.*` 5 个、`study.save/undo`、`wrongs.add`、`exam.save_outline`、`deps.install`、`nav.open_today/space/lesson/article/exam/review`。
- 实测：全部 128 个工具约 9,218 tokens → 默认 37 个工具约 3,274 tokens，每轮减少约 5,944 tokens（约 64%）。
- `coach` 模式保持全部 12 个 coach 工具不变；`listIceCapabilities` / `getIceToolSchemas` 公开行为不变（契约测试通过）。
- `ice.search_capabilities` 改为按关键词相关度排序、最多返回 12 条，只包含 `name/title/description/readOnly/inputSchema`；runtime 在该调用成功后自动启用命中的工具，同一轮下一次请求即可调用（单轮启用上限 64）。
- `ice.list_capabilities` 只返回紧凑的 `{ name, title }`，不自动启用全部工具。
- 兼容通道回退（`switchToCompatibility`）仍在系统提示中携带全部工具 schema，保证不支持原生 function calling 的通道可用。
- 系统提示改为列出默认已加载能力，并提示：未加载能力先用 `ice.search_capabilities` 查找加载；互不依赖的只读查询/读取尽量同轮并行发起，写入与界面操作按顺序。

### 2. 成功写入参数压缩（Core）

涉及文件：`src/lib/ice/runtime.ts`。

- `IceRuntime.feedback` 记录 assistant `tool_calls` 历史时，对 `readOnly === false` 且执行成功、字符串参数超过 400 字符的写入调用，把大段字符串（递归处理数组/对象）替换为「…（已成功写入，共 N 字，正文不再在历史中重复携带）」占位，保留路径/标题等小参数；执行用的原始调用与 tool 结果不变，失败写入和只读调用不压缩。

### 3. 步骤与耗时展示口径（UI）

涉及文件：`src/components/ice/chat/IceStepTrail.svelte`、`src/components/ice/chat/iceUsage.ts`、`src/components/ice/chat/IceUsageLine.svelte`、`src/components/ice/chat/iceChat.test.ts`、`src/components/ice/chat/iceUsage.test.ts`。

- 步骤条完成态改为「已完成 N 步 · 工具耗时 X」，明确该时长仅为工具执行时间。
- 用量行在有 `generationMs` 且 `totalMs >= generationMs` 时，在保留原「总耗时 X」基础上追加「模型 X · 工具 Y」拆分，并写入悬浮 `title`；缺少 `generationMs` 时输出保持原样。

## 验证结果

- 相关回归测试（10 个文件：`tool-budget`、`runtime`、`resume`、`contract`、`chat-turn`、`chat-withdraw`、`chat-context-compression`、`iceChat`、`iceUsage`、`IcePanelWindow`）：**10 passed / 599 tests passed**。
- `npm run check`：**1704 files, 0 errors, 0 warnings**（修复了新增测试中的 2 处类型收窄问题后复验）。
- `npm test`：首次运行退出码 1（输出被截断，未保留失败项）；随后重跑 **255 test files passed / 2242 tests passed**，失败未能复现。
- `npm run build`：成功，**built in 14.05s**（仅有既有 chunk 体积/动态导入提示）。

## 未做与风险

- 未在真实桌面端连接真实模型手动验证完整 Ice 流程；现有测试均为 mock 模型请求。
- 默认工具集之外的能力需要模型先调用 `ice.search_capabilities`；系统提示已明确引导，但若模型不遵从可能先遇到一次「未加载」再搜索。兼容回退通道不受此影响（仍注入全部 schema）。
- 未处理模型侧隐藏思考/思考开关控制（当前 provider 请求未暴露可安全映射的参数）。
- 未持久化步骤轨迹（分析仍依赖 IndexedDB 用量日志推断）；如后续需要可另做。
- 首次全量测试出现一次未复现失败，若 CI 再次出现需结合完整日志定位。