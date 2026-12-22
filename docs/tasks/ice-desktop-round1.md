# Ice 桌面交互改造 · 第一轮任务单（Codex 负责核心与 Tauri）

日期：2026-12-22。用户已确认两窗口桌宠、持久隐藏、停止保留已生成部分并标记已停止、审批可在桌宠浮窗答复、
语音快捷键 `Ctrl+Alt+M`、设置中朗读语音包只在「阅读与语音」管理。Claude 已完成 UI 侧 Phase 0；本单只列
Codex 负责的文件与验收，不改 Claude 已完成的组件。

## 已落契约（`src/lib/types.ts`，Claude 已写入）

- `ChatOrigin = 'ice' | 'companion' | 'reader'`
- `ChatContextSnapshot`：`route/title/spaceId?/lessonId?/examPlanId?/articleId?/page?/selection?`
- `ChatTurnStatus = 'complete' | 'cancelled' | 'failed'`
- `ChatSession.origin?` / `ChatSession.originContext?`
- `ChatMessage.turnId?` / `ChatMessage.status?` / `ChatMessage.contextSnapshot?`
- 桌宠桥接：`IceDeskWindow`、`IceDeskSurface`、`IceDeskTurnPhase`、`IceDeskMotion`、
  `IceDeskApprovalDecision`、`IceDeskApproval`、`IceDeskTurnView`、`IceDeskSnapshot`、`IceDeskPatch`、
  `IceDeskIntent`（全部从 `src/lib/index.ts` 的 `export * from './types'` 自动导出）。

不要修改上述字段的含义；如需补充先告诉协调者。

## A. 核心（`src/lib/chat-store.ts`、`src/lib/chat.ts`、`src/lib/index.ts` 所需导出）

1. **会话来源与恢复**
   - `CreateChatSessionInput` 支持 `origin?: ChatOrigin`、`originContext?: ChatContextSnapshot`，写入 `ChatSession`。
   - `ListChatSessionsFilter` 增加 `lessonId?`、`examPlanId?`、`origin?`；`listChatSessions` 按这些字段过滤，
     默认仍排除 deep-dive 子会话。
   - 如果用户从没有 `lessonId/examPlanId/articleId` 的 Ice 浮窗创建直连会话，`listChatSessions` / `getChatSession`
     能按 `origin + originContext` 恢复；不要把学习页会话混进 Ice 浮窗历史。
   - 与 UI 约定：`CompanionPanel` 已在创建会话/加载会话时按当前 `lessonId/examPlanId/articleId` 过滤；
     控制器后续会传 `origin`，请接受这些可选字段而不破坏旧调用。

2. **稳定轮次与停止保留**
   - `SendChatMessageStreamParams` 增加 `turnId?: string`、`contextSnapshot?: ChatContextSnapshot`（可选）。
   - 一次发送只写一次 user 消息；assistant 消息使用同一 `turnId`（若 UI 未传则由核心生成），
     等待、流式、落库共用它。`onDelta(_delta, full)` 仍是唯一正文来源，不得把 `delta` 再追加到 `full`。
   - 正常完成写 `status: 'complete'`（或保持兼容缺省）；用户停止（`AbortError` / abort）若已有部分正文，
     **保留部分正文**并写 `status: 'cancelled'`；失败若已有部分正文同样保留并写 `status: 'failed'`。
     已有学习工具/写入记录不得因重试重复执行或重复写入。
   - 重试不重复插入 user 消息：沿用现有 `withdrawChatMessage` 路径或核心的去重记录，确保同一会话中不出现
     两条相同 user 行叠加；若旧会话没有 `turnId`，按消息 id 兼容。
   - 终止或切换会话后迟到的事件不得写入旧 turn；核心应拒绝过期 `turnId` 的写入。
   - 为 A 写单元测试覆盖：abort 后部分保存、failed 后部分保存、正常完成只存一条 assistant、重试无重复 user/动作。

3. **会话历史与上下文快照**
   - `createChatSession` 记录 `origin` / `originContext`；`sendChatMessageStream` 把发送时捕获的
     `contextSnapshot` 存到 user 消息（或按现有 schema 最小增量保存）。上下文必须是显式快照，不得在发送时
     从另一个窗口的全局 `getIcePageContext()` 补读页面/选区。
   - UI 已在 `src/components/CompanionPanel.svelte` 增加历史列表、上下文提示和 `msg.status` 标签；核心保存后
     即可显示。

## B. 桌面常驻与两窗口（`src-tauri/**`、`src/lib/desktop-api.ts` 等 Codex 文件）

1. **窗口**
   - 主窗口 label `main` 仍是唯一会话/运行时；新增 `ice-pet`（角色窗口，紧凑透明、无边框、非激活/不抢焦点、
     可拖动）与 `ice-panel`（对话浮窗，打开时聚焦）。若由 Claude 提供前端入口，请先与协调者确认入口路径；
     不要把 `sendChatMessageStream`、密钥或全量学习数据暴露给子窗口。
   - 主窗口关闭 = 退出应用并释放 sidecar；最小化 = 进程与主 WebView 常驻，桌宠继续工作；无托盘。
   - 隐藏桌宠是持久偏好（跨重启保留），恢复入口在设置或主窗口菜单；不要用全局热键唤起语音输入。
   - `Ctrl+Alt+M` 仅作输入框内的语音快捷键（UI 已完成），Tauri 不要注册为全局快捷键抢占其他应用。

2. **桥接协议**
   - 按 `IceDeskSnapshot` / `IceDeskPatch` / `IceDeskIntent` 实现主窗口 → 子窗口的快照/补丁和子窗口 → 主窗口的意图。
   - 每个 epoch 递增、seq 单调；子窗口丢弃旧 epoch 或 seq 不递增的 patch；打开面板/窗口恢复时先拉全量快照。
   - `turn_text` 传完整正文（对应 `onDelta(_, full)`），跨窗口补丁约 ≤10Hz；隐藏窗口不发 patch、不依赖 rAF；
     主窗口后台调度仍要能完成本轮并落库。
   - 子窗口可发送：`open_panel/close_panel/new_session/select_session/send/stop/retry/resolve_approval`；
     主窗口校验来源窗口、长度、会话 id 和 `turnId`。
   - 审批卡：主窗口为每次 `request_authorization` 生成单次 `approvalId` 与 `requestId`，附上 `sessionId/turnId`；
     只有当前活动审批匹配时才接受 `resolve_approval`，且只能调用主窗口可信的 `finishAuthorization`。
     模型输出或子窗口伪造的参数不能直接变成审批结果。主窗口面板内审批卡已复用
     `IceAuthorizationCard`（`embedded` 模式）。

3. **权限与安全**
   - `src-tauri/capabilities` 给 `ice-pet`/`ice-panel` 最小 capability；新命令校验调用窗口 label，
     不向子窗口返回 `get_desktop_config` token、文件能力、任意命令或密钥。
   - CSP 保持本地；`getIcePageContext()` 只在主窗口运行时内读取，子窗口只接收已授权的 `IceDeskSnapshot`。

4. **桌宠资源**
   - 第一轮只有一套衣服动画，不上线换装；动作由 `IceDeskMotion`/avatar 状态驱动。
   - 使用预烘焙图集/降帧率/按需加载，最多缓存 2 张，隐藏暂停；不要把约 5 MB 的 8 张 1728×1728 webp 全量预缓存。
     `vite.config.ts` 已排除 `ice/` 与 `pet.html` 的 precache，可把优化后资源放 `public/ice/**`（与本单约定后
     可例外修改此目录，需在 PR/报告中列出文件）。
   - 验证透明空白区域不挡鼠标、焦点不抢、多显示器/缩放、隐藏重启、主窗口最小化、应用退出无残留窗口。

## C. 验收（与 Claude 一起做）

- 同一问题在原面板发送、收起、再展开、加宽面板：只有一个请求、一条答案、同一 `turnId`。
- 中文输入法回车不误发；`Ctrl+V`/`Ctrl+Shift+V` 正常粘贴；`Ctrl+Alt+M` 在输入框内控制语音。
- 首包慢、突发长段、公式未闭合、停止后迟到事件、上翻、切换会话、草稿保留、拒绝授权。
- 最小化主窗口后回复完成并通知「回复好了/等你确认」；授权可在浮窗答复并正确回到主窗口执行。
- 隐藏桌宠重启后仍隐藏；退出应用无残留窗口；未授权文件/密钥不进入子窗口。
- 必跑：`npm run check`（零错误零警告）、`npm test`、`npm run build`。

## 已由 Claude 完成（本轮不要改）

- `src/components/chat/ComposerTextarea.svelte` 及测试；`CompanionPanel`、`CoachComposer` 接入。
- `src/components/chat/StreamingMarkdown.svelte`、`streamingMarkdown.ts` 及测试；接入
  `IceGenerationProgress`、`ReaderChatPanel`、`ChatSubWindow`、`EnglishView` Coach 流式显示。
- `CompanionPanel` 历史对话菜单、回到最新、上下文提示、空/停止状态标签、稳定 live turn 容器。
- `IceAuthorizationCard` `embedded` 模式与 `IceHost` 面板内授权卡挂载。
- 语音快捷键 `Ctrl+Alt+M`（`voiceShortcut.ts`、`VoiceInputButton.svelte`、测试）。
- `LocalModelsCard.svelte` 过滤 TTS 包并移除重复管理区；测试已更新；`releaseNotes.ts` 当前版本说明补充。
- `vite.config.ts` 排除 `ice/` 与 `pet.html` precache。