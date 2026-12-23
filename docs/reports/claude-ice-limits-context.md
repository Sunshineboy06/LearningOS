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

- `src/lib/ice/runtime.ts`：`rounds()` 增加可选 `finalInstruction`；最后一轮不传工具并追加收尾指令；工具输出被 `finish_reason=length` 截断时不再终止整个回合（交给 turn 层恢复）。
- `src/lib/ice/turn.ts`：轮次上限 8 → 32；第 32 轮强制文本总结（模型仍要调工具则返回 `step_limit`）；每次请求 `maxTokens: 8192`；新增 `compactIceTranscript()`，回合内按模型窗口的一半压缩较早工具结果（先截断旧结果，仍超则丢弃最早工具轮，最后保留至少一轮）；工具调用被截断时提示模型拆分内容后继续（同一回合最多恢复 2 次）；未知异常会展示安全的真实原因，不再一律吞成通用提示。
- `src/lib/chat-store.ts`：无内容时优先显示真实错误信息，不再一律兜底。
- `src/lib/model-context.ts`（新增）：按模型覆盖上下文窗口（localStorage `lo.modelContextWindows`，校验 1024–10,000,000），内置估算保留为默认值；`modelContextWindow` / `contextCompressThreshold` 优先读覆盖值。
- `src/lib/index.ts` / `src/lib/contract.test.ts`：导出并登记 `getModelContextWindowOverrides`、`setModelContextWindowOverride`、`onModelContextWindowChanged`（以及 `autoModelContextWindow`、`modelContextWindow`、`contextCompressThreshold`）。
- `src/components/settings/ModelTiersCard.svelte`：设置 › 高级 › 模型分工新增「上下文窗口」一栏，列出已启用服务商和分档模型，可填写 tokens（留空恢复自动）。

## 验证

- `node scripts/dev.mjs test src/lib/ice/runtime.test.ts src/lib/chat-context-compression.test.ts src/lib/contract.test.ts src/lib/chat-turn.test.ts`：4 个文件、**553 个用例全部通过**。
  - 新增用例：超过 8 轮继续执行、32 轮强制总结、截断错误展示、按模型覆盖窗口、Ice 中途压缩旧工具结果。
- `npm run check`：**0 errors / 0 warnings**。
- 浏览器打开 `http://127.0.0.1:5373/#/settings`：高级 › 模型分工出现「上下文窗口」，填入 `256000` 后保存成功，`modelContextWindow('demo-model')=256000`，压缩阈值 128000。（使用独立 Playwright 临时配置，未改动 Dev 窗口数据。）

## Dev 真实模型复测（2026-12-23）

在 Dev 前端（`http://127.0.0.1:5373`）的独立临时浏览器数据里，配置 Dev 的 `dev-deepseek-local`（`deepseek-flash`，走 `/__dev/deepseek/v1` 真实代理），用模拟数据「数学分析 期中考试（模拟）」复现「看资料 → 生成考前讲义 + 3 道带答案模拟题」：

- 第一次尝试：11 次模型请求、24 次工具调用，第 11 次输出 8192 tokens 撞上单次输出上限，`工具输出被截断` 被外层吞成通用错误。据此补了截断恢复（提示拆分后继续）与真实错误展示，并新增单测。
- 最终复测（同一提示）：用时约 78 秒，**12 次模型请求、22 次工具调用全部成功**（旧上限 8 轮会在此前被截断），最终给出完整回复（约 4349 字）并保存笔记《数学分析 期中考试 · 考前讲义（含 3 道模拟题与答案）》；回复明确说明当前没有直接导出 PDF 的能力，把讲义与模拟题完整写入笔记。`studyResults` 返回该笔记，说明写入工具真实执行成功。

注：模拟数据里没有用户 Dev 窗口导入的那份《数学分析III课程测试》，所以复测用的是内置模拟期中考试；测试在独立 Playwright 配置中进行，没有改动用户正在运行的 Dev 窗口数据。

## 未做 / 风险

- 未在用户正在运行的 Dev 窗口里用真实导入的《数学分析III课程测试》复跑，需用户自行再试。
- 未运行 `npm run build`（日常开发不打包）。
- Ice 中途压缩目前是截断/丢弃旧工具结果，不是模型摘要；如果某一轮单个工具结果本身极大，仍可能被压缩到只剩前 500 字。
- 截断恢复在同回合最多 2 次；连续 3 次单次输出超长会停止并提示拆分任务。截断恢复目前由单测覆盖（真实模型复测未触发）。
- 基础修复已提交 `3ffae6b`；截断恢复与真实错误展示为 Dev 复测后补充的修复。

## 后续修复与真实 Dev 验证（2026-12-23 晚）

用户 Dev 窗口复跑时在第 18 次模型请求失败：思考模型把 `max_tokens: 8192` 全部消耗在思考上，返回 `finish_reason=length` 且没有正文，被显示为「AI 模型输出被长度限制截断…」。本次改动：

- `src/lib/ice/turn.ts` / `runtime.ts`：输出上限默认 32768，思考耗尽且无正文时自动翻倍重试（最高 131072，最多 3 次）；长回答中途被截断时自动续写（最多 3 次）；工具轮上限 120。
- `src/lib/ai.ts`：新增 `onReasoningDelta` 并累计 `reasoning`，思考内容与正文分离；`IceStreamEvent` 新增 `reasoning` 事件；`IceToolStep` 新增 `args`。
- `IceStepTrail.svelte` / `iceSteps.ts`：新增「查看思考与工具详情 / 收起详情」按钮，展开后显示完整思考过程、每次工具调用的参数与返回结果（纯文本、限高滚动）；CompanionPanel、ReaderChatPanel、快捷窗口均接入。
- `IceDeskTurnView` 新增 `reasoning` / `steps`，新增 `turn_reasoning` 补丁；桌宠快照会剥离这些字段。
- `src-tauri/src/lib.rs`：`ice-panel` 可缩放，范围 320–720 × 420–1080，尺寸写入 `ice-desk.json`，定位按实际窗口大小贴靠桌宠；`capabilities/ice-desk.json` 增加 `core:window:allow-start-resize-dragging`；快捷窗口右下角新增拖拽手柄。

实际验证（重启 Dev 通道后，用 CDP + Win32 检查真实 Tauri 窗口）：

- 快捷窗口还原为 420×660 逻辑尺寸；`WM_GETMINMAXINFO` 报告 `minTrack=400×525`、`maxTrack=900×1350` 物理像素（DPR 1.25，即 320×420 至 720×1080 逻辑尺寸），`WS_THICKFRAME` 已设置且无最大化/最小化按钮。
- 调整窗口到 700×1000 逻辑尺寸后，`ice-desk.json` 写入 `panelWidth: 700, panelHeight: 1000`；关闭再从桌宠打开后尺寸保持 700×1000，并按桌宠位置贴靠（x = 桌宠 x − 700 − 10，y 越界时夹到显示器顶部 8px）。
- 在快捷窗口向真实 Dev 模型发送「查看当前页面 → 查询课程 → 总结」：2 次工具调用全部完成；点击「查看思考与工具详情」后展开，显示思考过程（205 字英文推理）、工具调用过程 2 次（`ice.current_context`、`courses.list`）及各自的返回结果 JSON。
- `node scripts/dev.mjs test src/lib/ice/runtime.test.ts src/components/ice/chat/iceChat.test.ts`：47 项通过；`npm run check` 0 错误 0 警告；`cargo check` 通过；完整测试 2125 项中仅 TodayView 一项并发超时，单独重跑通过。

未验证：真实拖动鼠标拖拽手柄（通过权限探测、窗口样式/尺寸约束与窗口尺寸变更事件验证了同一链路）；真实模型触发思考耗尽重试仅由单测覆盖。

## Dev 通道第三方 AI 转发与合肥工业大学 AI4S 平台适配（2026-12-24）

用户 Dev 设置里第二个服务商（`http://172.31.243.207/v1`）连接失败，报「浏览器无法访问 AI 服务…CORS」。排查：

- 该地址是合肥工业大学 AI4S 科研平台（gpustack 后端），提供标准 OpenAI 兼容接口（`/v1/models`、流式 SSE、`reasoning_content`、原生工具调用），但 nginx 不返回 CORS 头；平台当前可用模型为 `DeepSeek-V4.1-Flash`，`deepseek-chat` 会报模型不存在。
- 正式桌面版走 `tauri.localhost` 源，会经本地数据服务 `/api/v1/ai-forward` 转发；Dev 页面源是 `http://127.0.0.1:5373`，不在转发/信任白名单里。

改动：

- `src/lib/desktop-env.ts` / `src/lib/ai.ts`：新增 `isDesktopDevOrigin()` 与 `desktopAiForwardOrigin()`；桌面壳内 Dev 页面（5373）访问非同源 AI 地址时改走本地数据服务转发（Dev 内置 `/__dev/deepseek/v1` 同源代理保持直连）。
- `src-tauri/src/lib.rs`：Dev 标识启动 sidecar 时传入 `LO_DEV_ORIGIN=http://127.0.0.1:5373`；`server/index.mjs` 的 `trustedAppOrigins()` 在 `LO_DEV_ORIGIN` 合法时纳入信任源（仅回环 http）。
- `src/lib/ai.ts`：`AI_PRESETS` 增加「合肥工业大学 AI4S 平台」（`http://172.31.243.207/v1`，`DeepSeek-V4.1-Flash`）。
- `src/lib/ai-providers.ts`：`inferProviderLabel` 识别 `172.31.243.207` 显示为平台名；保存时把该主机的任意页面链接（如帮助页 `/#/research/help?...`）自动规范为 `http://172.31.243.207/v1`。
- `AiSetup.svelte`：常用平台快捷按钮（点击填入地址与模型）及平台说明；`SettingsView.svelte` 服务商编辑表单同样加入快捷填入与提示。
- 测试：`ai-providers.test.ts` 增加预设/链接规范化用例；`desktop.test.ts` 增加 Dev 转发源判断用例；`server/service.test.mjs` 增加 `LO_DEV_ORIGIN` 信任来源用例。

验证：

- 已把用户 Dev 里第二个服务商的模型名改为 `DeepSeek-V4.1-Flash`（密钥未读出或打印），测试连接成功，真实流式对话成功。
- `npm run check`：0 errors / 0 warnings。
- `node scripts/dev.mjs test src/lib/ai-providers.test.ts src/lib/ai.test.ts src/lib/contract.test.ts`：3 个文件、554 项通过。
- `node scripts/dev.mjs test scripts/data-service.test.mjs`：通过（含新增 `LO_DEV_ORIGIN` 用例）。
- 浏览器打开 Dev 设置（Playwright 独立临时配置）：点「合肥工业大学 AI4S 平台」按钮后，接口地址填入 `http://172.31.243.207/v1`、模型填入 `DeepSeek-V4.1-Flash`，并显示平台说明。

未做：未重新打包/发布；以上改动（Dev 转发修复 + 平台适配）尚未提交。用户 Dev 已有服务商的名称仍是旧名称，可在设置里编辑或重新保存自动识别。

补充（2026-12-24）：合工大平台提示中新增一键跳转链接——「前往平台获取 API Key」（`http://172.31.243.207/#/research/compute?tab=keys`）、「查看模型列表」（`http://172.31.243.207/#/research/models`）、「接入说明」（用户提供的帮助页）；说明文案注明平台需连接校园网（或学校 VPN），手机流量/校外网络下页面和 API 都不可用，网页端用校园卡 CAS 登录。在 Dev 桌面端验证了「自己填 API Key」和「编辑服务商」两处链接渲染正确；实际点击「接入说明」后主窗口保持在设置页，系统浏览器（Edge）打开目标链接。`npm run check` 0 错误 0 警告；`ai-providers.test.ts` 17 项通过。