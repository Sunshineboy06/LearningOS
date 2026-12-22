# ZCode P2 工作流 D 状态（Z1 Ice Chat 状态与无障碍 P2）

- 状态：完成（D 项 1–5 已修复并补测试；D 项 6 既有回归全过）
- 日期：2026-12-22
- 依据：`MORNING-commander-review.md`、`QA.md`（Z1 节）、`ISSUES-zcode.md`（P2 Z1）、`STATUS-zcode-z1.md`、`NEEDS-z1.md`

## 改动文件

修改：

- `src/components/CompanionPanel.svelte`
  - Ice 本轮真实终态记录：新增 `iceTerminal`（`success` / `error` / `cancelled`）与 `terminalLocked()`；`onEvent` 的 `error`、`cancelled` 以及 `done.result.ok === false` 记为失败/取消终态，`done.result.ok === true` 仅在无失败终态时记为成功；终态锁定后不再被后续 `delta`/`step`/`done(ok)` 覆写头像。
  - `finally` 仅在 `turnSucceeded`（请求 resolve 且无失败/取消终态）时派发 `success`；失败/取消终态分别保持 `error` / `cancelled`，不再被 `done` 覆盖；同时按终态正确结算 `toolEvents` / `iceSteps`、`liveTurnIncomplete` 与回答后提示。
  - 失败/取消提示与重试：新增 `iceNotice` 状态，在本轮结束后渲染 `IceGenerationProgress`（`error` 为 `role="alert"` + 可重试按钮，`cancelled` 为明确「已停止」提示且无成功态）；新增 `retryIceTurn()`，优先找到已持久化的上一条用户消息，沿用 `withdrawTurn()` + `send()` 现有流程重试，否则用保存的文本/附件/思考模式调用 `send()`；重试前清空通知并受 `sending`/`withdrawing` 保护，连续点击只发一次请求。
  - 创建会话失败归位：`createChatSession` 失败时头像从 `thinking` 归位为 `error`，并保证有可读错误文案（`Error` 消息为空时回退「无法创建对话，请稍后重试。」）。
  - 步骤/工具增长自动跟随：`onEvent` 的 `step`/`done`、`onToolEvent`、`onTaskProgress` 增长处调用现有 `scheduleScrollDown()`（复用 `stickToBottom` + rAF 合并，用户上滑后不拉回）；`overflow-anchor: none` 保留。
  - 保留总指挥修复的 `getIcePageContext()` 默认合成快照 `{page:'ice', route:'#/ice'}` 判断与旧运行路径/旧控制块兼容，未改动该判断与既有功能；为两个仅带 `aria-label` 的步骤容器补 `role="group"`。
- `src/components/ice/progress/IceGenerationProgress.svelte`
  - 活动阶段根元素改为 `role="group"` 且不带 `aria-live`，由内部 `TextShimmer` 作为唯一 polite live region（`TextShimmer` 只读且无关闭 live 的 prop，因此不再在外层再包 live）；阶段提示合并进 `TextShimmer` 的 `label`。
  - 流式正文仅在活动阶段渲染，使用普通区域 + `aria-busy="true"`，不在任何 live region 内；终态（error/done/cancelled/idle）才由根元素承担 `role="alert"` / `role="status"` 与 `aria-live`、`aria-atomic="true"`，`aria-label` 在终态包含 message；错误重试按钮保持原生可聚焦 `<button type="button">`。
- `src/components/ice/avatar/iceAvatarMachine.ts`
  - `isNavigationStep` 补齐 manifest 真实导航能力：`review.open_review`、`library.open_article`、`settings.open_section`、`english.open_coach`、`english.handoff_to_coach`、`exam.create_plan`（manifest `effects: ['navigate']`），并保留 `nav.*` 与既有 `ui.focus` / `ui.scroll` / `ui.open_panel`；`ui.toast`、`ui.highlight` 不再视为导航（落入普通 tool 状态）。
- `src/components/CompanionPanel.test.ts`
  - 新增 5 条测试：`error` 事件后 `finally` 不覆盖为 done 且可重试、连续点击重试只发一次请求；`done.result.ok=false` 显示失败不显示成功；`cancelled` 终态明确取消提示且无成功；创建会话失败头像归位 `error` 且显示错误；步骤与工具事件增长仅在接近底部时自动跟随。
- `src/components/ice/progress/IceGenerationProgress.test.ts`
  - 新增 3 条测试：活动/流式状态仅一个 live region（`TextShimmer`）、流式正文不在 live region 且带 `aria-busy`；错误态唯一 `role="alert"`、`aria-live="assertive"`、`aria-atomic="true"`、重试按钮可聚焦并可触发；`cancelled`/`done` 唯一 polite status region 且无 shimmer。
- `src/components/ice/avatar/IceAvatar.test.ts`
  - 扩展导航判断测试（新增真实导航能力、`ui.focus`/`ui.scroll`/`ui.open_panel`、非导航能力），新增 `ui.toast`/`ui.highlight` 保持 tool 状态的测试。
- `docs/requests/learningos-night/STATUS-zcode-p2-D.md`、`docs/requests/learningos-night/NEEDS-p2-D.md`（本文件与需求记录）。

未修改：`src/lib/**`、`src/App.svelte`、`src/views/**`、`src/components/ice/host/**`、`src/components/english/**`、`src/components/motion/**`、`src/components/ice/chat/**`（仅只读核对）、`package.json`/lock、构建配置、`.env`/密钥、R2–R5 证据。未执行任何 git 命令、未安装依赖、未发起外网请求。

## 未做项 / 说明

- 按要求未运行 `npm test`、`npm run build`、`npm run check`、全量浏览器走查（由主会话合并后执行 `npm run check`）。
- QA Z1 的其余 P3（骨架 shimmer 用 `background-position`、`IceAvatar.svelte` 的 `border-color/color/background-color` 过渡、复制原始 `msg.content`、`liveGenerationPhase` 启发式、步骤跨刷新持久化等）不在 D 任务清单内，未改动。
- `done.result.ok=false` 失败提示与重试仅在当前实时会话显示；刷新/重开历史会话后只看到已持久化的助手消息，没有失败标记（需要 core 持久化本轮终态，已记入 `NEEDS-p2-D.md`）。
- `IceGenerationProgress` 的 `TextShimmer` 无关闭 live 的 prop（motion 只读边界），通过“不在外层再包 live”消除嵌套；若后续 Z8 提供装饰/关闭 live prop，可进一步显式化，已记入 `NEEDS-p2-D.md`。

## 测试命令与结果（准确）

命令：

```
cd C:\Users\21715\Desktop\learningosNext
npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
```

结果（2026-12-22，退出码 0）：

- **Test Files 8 passed (8)**
- **Tests 102 passed (102)**（原 Z1 基线 93 项 + 本轮新增 9 项：CompanionPanel +5、IceGenerationProgress +3、IceAvatar +1）
- 耗时约 11.70s；无 stderr 警告。

额外只读回归（确认未破坏总指挥修复的旧控制块/旧运行路径）：

```
npx vitest run src/views/ExamPrepView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
```

结果：**Test Files 1 passed (1)，Tests 13 passed (13)**，耗时约 5.32s，退出码 0。
