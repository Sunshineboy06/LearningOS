# Ice 阅读状态、边读边问与快捷窗历史修复

日期：2026-12-23

## 完成了什么

1. **Ice 识别当前阅读状态**
   - `IcePageContext` 新增可选字段 `articleTitle`、`pageNumber`、`pageCount`，并在 `src/lib/ice/context.ts` 的投影与 `pageContext.ts` 的克隆中保留。
   - `ReaderView` 在 `.reader-page` 上输出当前文章标题、页码和总页数，并在变化时通知 Ice；`IceHost` 采样后写入页面上下文。
   - 实测浏览器中 `getIcePageContext()` 返回：`page: "reader"`、`articleId`、`articleTitle: "Why Does Nature Rhyme? | Quanta Magazine"`、`pageNumber: 1`、`availablePageActions` 含 `open_reader_chat` / `focus_reader_chat`。
   - `IceDeskBridge` 不再写死 `#/ice` 上下文，快捷窗每轮发送、会话创建和快照都使用当前真实页面上下文，并在快捷窗顶部显示「正在阅读《…》· 第 n 页」一类的状态条。

2. **边读边问接入 Ice 运行时并更新界面**
   - `ReaderChatPanel` 的发送请求现在携带 `ice.context` 与 `ice.onEvent`，由 Ice 运行时处理（能力调用、步骤、用量），不再走旧聊天路径。
   - 顶部加入 Ice 头像、当前文章/页码提示、历史对话、新对话；消息显示 Ice 头像、步骤轨迹、复制回答、单轮耗时与底部会话用量统计。
   - 支持按当前文章读取历史会话并切换；「新对话」会创建新的文章会话（`createChatSession`），而不是复用旧会话。
   - 阅读页新增语义动作 `open_reader_chat`、`focus_reader_chat`；Ice 在快捷窗或主面板里可调用它们打开/聚焦边读边问。快捷窗的 UI 处理器不再一律拒绝页面操作，而是委托主窗口 `IceHost` 执行；需要授权时仍在快捷窗内确认。

3. **快捷窗历史对话与固定尺寸**
   - `IceDeskSnapshot` 新增可选 `contextLabel`、`history`、`messages`。
   - `IceDeskBridge` 读取最近顶层会话并在挂载、打开快捷窗、发送完成等时机刷新；选择历史会话时加载并显示已存消息，后续追问沿用同一会话。
   - `IcePanelWindow` 顶部新增「历史」按钮与历史面板，可查看会话列表、选择历史会话并渲染对应消息。
   - 快捷窗窗口在 `src-tauri/src/lib.rs` 中改为 `resizable(false)`，保持 420×660 固定大小；桌宠快照同时剔除 `messages` / `history`，避免把回答正文推给桌宠窗口。

## 没有做什么

- 没有重新打包或安装桌面版/Beta，也没有提交 git；`src-tauri/src/lib.rs` 的固定尺寸改动需要下次 Tauri 构建后才会进入安装包。
- 没有改动 AI 服务商配置、今日推送、发布流程或官网。
- `ChatSubWindow`（深究子窗口）仍走原有请求路径，本次只更新了主「边读边问」面板。

## 验证结果

- `npm run check`：1671 files，0 errors，0 warnings。
- `npm test`（完整运行在并发负载下曾出现 `stats.test.ts` 等计时/超时抖动；单独重跑均通过；随后用 `npx vitest run --maxWorkers=2` 完整通过）：239 files / 2104 tests passed。
- `npm run build`：成功（Vite 构建完成，仅有原有大 chunk 提示）。
- `cargo check --manifest-path src-tauri/Cargo.toml`：成功。
- `cargo test --manifest-path src-tauri/Cargo.toml`：5 passed。
- 浏览器预览（隔离 dev 协议，端口 5174）：打开 Quanta 文章后确认阅读页属性、Ice 页面上下文、边读边问新头部/会话用量/历史列表均正常；调用 `focus_reader_chat` 动作返回 `ok: true` 且焦点落到 `#reader-chat-input`。

## 已知问题

- 快捷窗历史列表在快捷窗保持打开期间，如果只在主窗口新建了会话而快捷窗未重新打开/聚焦，列表要等下一次发送或重新打开才刷新。
- 网页文章没有固定总页数时 `pageCount` 可能为 0，此时上下文只带页码、不带总页数。