# 协调者 / UI · Ice 桌面交互改造第一轮

日期：2026-12-22。范围：基线归档、Phase 0 契约与 UI 改造、zcode 核心层回传审查集成、Tauri 两窗口
与桌宠/浮窗前端及主窗口 runtime。**本轮改动尚未提交**，等待用户确认后由协调者统一提交。

## 解决了什么

### 1. 基线（已提交）

提交 `cc5c5b2`（100 个文件，+4568/-804）归档 Ice 视觉/交互设计文档与既有源码，排除疑似密钥说明、
空临时文件、未跟踪报告与截图。提交 `74a8a0e` 是 Phase 0 界面与契约改造（语音快捷键 `Ctrl+Alt+M`、
设置页朗读语音包去重、共享 `ComposerTextarea`、流式 Markdown、伴学面板增强、面板内授权卡、桌宠快照 reducer）。

### 2. 核心层（zcode 回传，Claude 审查并集成）

- `src/lib/chat-store.ts`：
  - `CreateChatSessionInput` 增加 `origin` / `originContext`；`createChatSubSession` 继承来源；
    `ListChatSessionsFilter` 支持 `origin`、`originContext`、`lessonId`、`examPlanId`；
  - `SendChatMessageStreamParams` 增加 `turnId` / `contextSnapshot`；流式过程统一记录最新全文，
    abort 时保存部分正文为 `cancelled`，失败保存 `failed` 且不掩盖原错误；
  - 同一 `turnId` 重试复用原 user message、更新原 assistant 消息，不重复写入 inquiry/timeline，
    保留 explorations。
- `src/lib/chat-turn.test.ts`：6 项测试覆盖来源、上下文快照、部分正文、失败、重试去重。
- 未改动 zcode 的核心实现，只做审查与集成验证。

### 3. Tauri 两窗口与 IPC

- `src-tauri/src/lib.rs`：
  - 新增桌宠窗口 `ice-pet`（164×224 逻辑像素，透明、无边框、置顶、跳过任务栏、不可聚焦、可拖动）
    与快捷对话浮窗 `ice-panel`（420×660，透明、无边框、置顶、跳过任务栏、隐藏启动、有焦点）。
    两窗口限制为本地 URL 导航并拒绝新开窗口。
  - 主窗口关闭调用 `app.exit(0)` 退出应用；最小化不再关闭，桌宠继续常驻；桌宠/浮窗的关闭请求被拦截为隐藏。
  - 桌宠隐藏状态与位置持久化到应用配置目录 `ice-desk.json`（位置移动节流 300ms 写入）；
    浮窗显示时定位在桌宠旁边，并按当前显示器工作区/Dpi clamp 在屏幕内。
  - 命令：`ice_desk_get_state`、`ice_desk_snapshot`、`ice_desk_publish`（仅 main）、
    `ice_desk_intent`（仅 pet/panel，严格字段/长度/类型校验）、`ice_desk_set_hidden`（main/pet）。
  - 快照缓存；主窗口发布 `snapshot` / `turn_text` / `turn_phase` / `approval` / `panel` / `motion`，
    正文补丁限 10Hz；桌宠只收脱敏状态（不含 `turn_text`、清除 `assistantText` 与 `pendingApproval`）。
  - **事件路由修复**：所有 `ice-desk:*` 发射改为具体 `EventTarget::webview_window(label)`，前端监听
    显式传入 `WebviewWindow` target。此前 Tauri JS `listen` 默认 `Any`，导致 Rust 先发给桌宠的脱敏
    快照也被浮窗收到（正文为空且 seq 相同），浮窗把空正文快照当最新状态并丢弃随后正式快照，出现
    “已完成但无正文”的现象；同时脱敏约束也被绕过。修复后桌宠、浮窗、主窗口各自只收发给自己的事件。
  - 新增 Rust 单元测试：`desk_intent_validation_is_strict`、
    `pet_snapshots_never_carry_answer_bodies_or_approval_params`。
- `src-tauri/capabilities/ice-desk.json`：为 `ice-pet` / `ice-panel` 仅开放最小权限
  （`core:default`、`core:event:default`、`core:window:allow-start-dragging`）。
- `vite.config.ts`：增加 `pet.html`、`panel.html` 多入口构建；开发服务器忽略 `src-tauri/**`
  监听，避免 Windows 锁定 DLL 导致 Vite 崩溃；预缓存排除桌宠资源 `ice/` 与 `pet.html`。

### 4. 桌宠 / 浮窗 / 主窗口桥接

- 入口：`pet.html`、`panel.html`、`src/pet.ts`、`src/panel.ts`、`src/styles/desk.css`。
- `src/components/ice/desk/IceSprite.svelte`：Canvas 播放原型 12×6、72 帧（每帧 144×288、20fps）图集，
  最多缓存 2 张，页面隐藏暂停，`prefers-reduced-motion` 固定静态帧；`public/ice/motion/*.webp`
  为复制自用户原型的 8 个动作图集。
- `IcePet.svelte`：显示动作与气泡（回复好了/等你确认/正在回复/想一想/处理中/出错），
  点击发 `open_panel`，拖动超过 6px 后调用窗口拖动，悬停显示隐藏按钮。
- `IcePanelWindow.svelte`：快捷聊天窗口，复用 `IceAvatar`、`ComposerTextarea`、`StreamingMarkdown`、
  内嵌 `IceAuthorizationCard`；支持发送、停止（保留部分并标“已停止”）、重试、复制、新对话、关闭、
  Esc 关闭、滚动跟随与回到最新、标题栏拖动；收到 patch 时对过期/重复状态安全忽略。
- `IceDeskBridge.svelte`（仅桌面主窗口挂载）：唯一会话 runtime；会话来源 `origin: 'ice'`；
  流式正文节流发布 `turn_text`；阶段/审批/状态发布完整 snapshot；审批绑定单次 `approvalId` +
  `requestId` + `sessionId` + `turnId` 校验，支持批准/拒绝/停止清理；意图含
  `clientRequestId` 去重。
- `src/App.svelte` 挂载桥接；`SettingsView.svelte` 增加「显示桌面 Ice 宠物」开关，读取并切换
  持久化隐藏状态。
- `deskTauri.ts` 封装桌面 IPC，并新增 `deskTauri.test.ts` 验证 patch/intent 监听显式绑定当前
  `WebviewWindow`。

### 5. Phase 0 已完成内容（`74a8a0e`）

语音快捷键 `Ctrl+Alt+M`（`Ctrl+V` 恢复粘贴）、设置页 TTS 去重、共享 `ComposerTextarea`、
流式 Markdown、伴学面板历史/滚动/live 轮次、面板内嵌授权卡、桌宠快照 reducer。

## 怎么验证的 / 精确结果

### 命令结果（最终工作树）

- `npm run check`：`1653 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`。
- `npm test`：最终一次 `230 passed (230)`、`2048 passed (2048)`，exit 0。
  中间一次并行全量运行出现既有偶发超时
  `TodayView.test.ts > reading entry card`（单独重跑 1 passed，87ms；再次全量通过）。
- `npm run build`：通过（8.31s）。仅既有警告：`pronunciada-module.wasm` 运行时解析提示，
  以及若干 chunk 超过 400kB 提示；`dist/pet.html`、`dist/panel.html` 已生成。
- `cargo test --manifest-path src-tauri/Cargo.toml`：5 passed（含 2 项新增桌宠安全测试）。
- `cargo check`、`cargo build`、`cargo build --release`：均通过。
- 定向测试：`iceDeskState.test.ts` 4 passed、`chat-turn.test.ts` 6 passed、
  `deskTauri.test.ts` 1 passed。

### 隔离桌面验证（修复最终事件路由前）

- 使用临时 `APPDATA` / `LOCALAPPDATA` / `USERPROFILE` / `WEBVIEW2_USER_DATA_FOLDER`，临时数据目录
  端口 `5291`、网关端口 `5290`，未占用正式版端口 `5180/5181`，未关闭或改动正式版进程
  （同时运行中的正式版 PID `24148`、`28228` 保持运行）；测试实例中全局快捷键注册失败（被正式版占用），
  未抢占正式版快捷键。
- 通过 Win32 枚举确认：主窗口 `Learning OS`、桌宠 `Ice` 可见（164×224 逻辑像素，@150% 物理
  246×336）、浮窗 `Ice 快捷对话` 初始隐藏；点击桌宠后浮窗显示并定位在桌宠左侧且被屏幕边界限制。
- 真实发送流程日志确认：浮窗发送意图送达主窗口 runtime，流式 `turn_text` 持续送达浮窗，
  主窗口完成回合并发布最终快照。诊断发现一次 `app.emit_to` 的快照被浮窗收到两次（先脱敏空正文、
  后正式正文，同 seq），据此定位到 `listen` 默认 `Any` target 跨窗口串投问题。
- **最终事件路由修复后未再次运行全局鼠标/键盘/剪贴板自动化**，以避免影响用户正在运行的正式版；
  该修复由 `deskTauri.test.ts`（监听目标断言）、Rust 编译/测试与构建验证覆盖。修复后的完整
  UI 交互（正文显示、停止、重试、浮窗审批、隐藏持久化、拖动位置、主窗口退出）尚未做新一轮真实窗口
  端到端复测，需要在方便时用隔离实例补验。

## 没有做 / 已知事项

- 网站浏览体验改造（应用内阅读模式优先 + 系统浏览器兜底）未开始，属后续任务。
- 换装未实现：本轮只有一套原型动作图集，按用户决定暂不上线换装。
- 浏览器预览和真实窗口截图验证在修复前完成；修复后没有重新截图。
- `docs/tasks/zcode-ice-core.md` 等未跟踪文档/报告/截图未纳入提交；疑似密钥说明、`setTimeout(r`
  空临时文件未读取或提交。
- 没有执行任何 git commit/add/reset/checkout/stash；所有本轮代码改动保留在工作树等待用户确认。

## 请求

无。
