# 适配「合肥工业大学AI4S使用助手」外部本地桥接（2026-12-25）

## 本轮完成

- **Tauri 后端发现命令**（`src-tauri/src/hfut_helper.rs`，在 `src-tauri/src/lib.rs` 注册 `probe_hfut_ai4s_helper`）：
  - 优先读取 `%APPDATA%\cn.edu.hfut.ai4s-helper\runtime.json`（非 Windows 回退到 `~/.config/cn.edu.hfut.ai4s-helper/runtime.json`），仅接受本机 `http://127.0.0.1` / `localhost` 的 `sync_url`（或由 `port` 推导 `/local/sync`）；
  - 请求 `GET {sync_url}` 并验证 `app === "hfut-ai4s-helper"`，返回结构化结果（`ready`、`sessionState`、`baseUrl`、`apiKey`、`hasApiKey`、`defaultModel`、`models`、`port` 等）；
  - `runtime.json` 缺失、过期、端口变更或内容无效时，轻量回退探测 `127.0.0.1:8787..=8792/local/sync`，总预算 1200ms（运行时地址连接 250ms、回退端口 120ms、读超时 700ms，整体截止 1200ms）；
  - 所有请求在 `spawn_blocking` 中执行，不阻塞 WebView/主线程；仅主窗口可调用；无助手时返回 `null`；
  - 自实现极简 HTTP/1.1 客户端（std `TcpStream`，支持 `Content-Length` 与 `Transfer-Encoding: chunked`），未新增任何 Cargo 依赖。
- **前端自动发现与幂等同步**（`src/lib/ai-providers.ts`，经 `src/lib/index.ts` 增量导出）：
  - 固定服务商 ID `hfut-ai4s-helper`，名称 `合肥工业大学 AI4S 平台（校外助手）`；
  - `applyHfutHelperProbe`：助手在线且 `hasApiKey` 为真、`apiKey`/`baseUrl`/模型可用时，自动创建服务商；本地无任何可用 AI 服务商（含已登录网关）时设为默认，已有其他可用默认服务商时不抢占；已有 `hfut-ai4s-helper` 时就地更新 `baseUrl`、`apiKey`、`model`、`models`，仅在字段变化时写入并触发 `providersChanged`，保持幂等与单条记录；
  - 保留用户已设置的 `enabled`、单价、任务偏好与 `createdAt`；端口顺延后 `baseUrl` 自动跟随更新；
  - `baseUrl` 仅接受 `http://127.0.0.1:<port>/v1` 或 `http://localhost:<port>/v1`；现有 `inferProviderLabel` 与 `normalizeProviderBaseUrl` 未改动，不会误伤本地助手 URL，也未改动 `hfut-ai4s` 校园网直连预设；
  - 探测结果进入共享状态 `getHfutHelperState` / `onHfutHelperState`，未安装助手时状态保持 `offline/unknown`，界面不显示任何提示；
  - `syncHfutAi4sHelper`：桌面端通过 Tauri `invoke('probe_hfut_ai4s_helper')` 探测；非桌面端直接静默跳过；非强制调用 15 秒节流（`HFUT_HELPER_SYNC_THROTTLE_MS = 15_000`），`force` 可绕过节流。
- **触发时机**：
  - `src/App.svelte`：桌面端启动后延迟 800ms 异步执行一次，并监听窗口 `focus` 触发（模块内 15 秒节流）；
  - `src/components/settings/AiSetup.svelte`：挂载（进入「设置 › AI」）时强制刷新一次。
- **AI 设置页体验**（新增 `src/components/settings/HfutHelperStatus.svelte`，接入 `AiSetup.svelte` 与 `SettingsView.svelte` 的 `hfut-ai4s` 预设提示）：
  - 助手在线且 `ready === true`、已连接、有密钥且已同步：显示「已自动同步校外助手」、当前端口（如 `127.0.0.1:8787`）、当前模型与可用模型数量，以及「立即重新同步」按钮；
  - `session_state !== 'connected'` 或 `has_api_key === false` 或尚未同步：温和提示前往「合肥工业大学AI4S使用助手」完成 WebVPN 登录或验证密钥，随后可点击「立即重新同步」重试；
  - 助手离线或无助手时不渲染任何内容；`SettingsView` 中仅在 `hfut-ai4s` 预设提示区域出现紧凑状态。
- **401 WebVPN 错误指引**（`src/lib/ai.ts`）：
  - 401 且响应错误码/内容包含 `webvpn_not_logged_in` 或 `webvpn_session_expired` 时，统一转换为中文提示：「合肥工业大学 AI4S 使用助手提示：尚未登录 WebVPN / WebVPN 登录已过期，请打开『合肥工业大学AI4S使用助手』重新登录后再试（…）」；`complete`、`streamComplete`、`testAiConnection` 共用该错误构建逻辑。
- **测试**：
  - `src/lib/ai-providers.test.ts` 新增 7 项（总 24 项）：创建与幂等、端口/密钥/模型变化就地更新、不抢占已有可用默认服务商、既有服务商均不可用时接管默认、未就绪不修改服务商、无助手静默跳过与 15 秒节流、非桌面端跳过、401 WebVPN 两类错误提示（其中 401 为 1 项）；
  - `src/lib/hfut-helper-desktop.test.ts` 新增 2 项：mock Tauri `invoke` 校验命令名与同步结果、返回 `null` 时保持静默；
  - `src/components/settings/HfutHelperStatus.test.ts` 新增 3 项：离线不渲染、已同步展示端口/模型、未就绪展示 WebVPN/密钥指引；
  - `src-tauri/src/hfut_helper.rs` 内置 3 项 Rust 单元测试：仅接受本机 HTTP 地址、解析并校验 sync 载荷、本地 Socket HTTP JSON 解析。

## 修改文件

- 新增：`src-tauri/src/hfut_helper.rs`、`src/lib/hfut-helper-desktop.test.ts`、`src/components/settings/HfutHelperStatus.svelte`、`src/components/settings/HfutHelperStatus.test.ts`、本报告
- 修改：`src-tauri/src/lib.rs`、`src/lib/ai-providers.ts`、`src/lib/ai.ts`、`src/lib/index.ts`、`src/lib/ai-providers.test.ts`、`src/components/settings/AiSetup.svelte`、`src/views/SettingsView.svelte`、`src/App.svelte`

## 验证结果

- 定向测试：`node scripts/dev.mjs test src/lib/ai-providers.test.ts src/lib/hfut-helper-desktop.test.ts src/components/settings/HfutHelperStatus.test.ts` → **3 个文件 29 项全部通过**。
- `npm run check`：**1783 files，0 errors，0 warnings**。
- `npm run build`：**退出码 0**（仅有既有 chunk 体积提示）。
- 全量 Vitest（`npm test` 等价运行：`npx vitest run --reporter=dot --maxWorkers=2 --minWorkers=1`）：**295 个测试文件通过、1 个失败；2605 项通过、3 项失败**；失败仅为工作区既有未提交改动导致的 `src/components/reader/readerViewHtml.test.ts` 3 项，与本轮无关。
- `cargo check`：因正在运行的 Dev 占用 `src-tauri/target/debug` 下 sidecar，改用隔离目录 `CARGO_TARGET_DIR=%TEMP%\lo-cargo-target` 执行，**通过**；`cargo test hfut_helper` 3 项通过。
- 真实助手环境核对（只读，不打印密钥）：本机存在并运行「合肥工业大学AI4S使用助手」v1.1.0（`%APPDATA%\cn.edu.hfut.ai4s-helper\runtime.json`，端口 8787）；直接请求 `GET /local/sync` 返回 `ready=false`、`session_state=disconnected`、`has_api_key=false`、4 个模型；临时 Rust 冒烟测试（验证后已移除）调用 `probe_blocking()` 成功返回 `app=hfut-ai4s-helper port=8787 ready=false session=disconnected`。当前助手未登录，因此真实环境下的「ready=true + 有密钥」路径由单元测试覆盖，未在真实助手上验证。
- 浏览器实测（`dev-isolated` 5174，未碰其他会话的 Dev）：打开 设置 › AI，页面正常渲染，校外助手状态条在非桌面环境不显示（无助手用户零打扰）；测试用 Dev 已停止。控制台 500 来自隔离环境故意停用的本地数据服务（`LO_DATA_PORT=9`），与本改动无关。

## 补充：未检测到助手时的校友指引（同日）

- 全局「设置 › AI」顶部状态条保持原约束：未检测到助手时不渲染，非合工大用户完全无感知。
- 仅在用户主动选中 `hfut-ai4s` 预设后的提示区域（`AiSetup.svelte` 的 HFUT 预设提示与 `SettingsView.svelte` 的 HFUT 预设提示）增加离线指引：提示校友在校外使用时需先启动「合肥工业大学AI4S使用助手」并完成 WebVPN 登录/密钥验证，Learning OS 会自动同步端口与密钥；校内仍可直接使用校园网地址，并提供「重新检测助手」按钮。
- 验证：`HfutHelperStatus.test.ts` 新增 1 项（共 4 项，含重新检测提示）；`HfutHelperStatus` + `hfut-helper-desktop` 定向测试 6 项通过；`npm run check` 1783 files，0 errors，0 warnings。

## Dev 重建与实机验证（同日）

- 只停止了 Dev 进程树（`scripts/dev.cmd` → `tauri dev` → `learning-os.exe` 及 5200/5201/5373 子进程），正在运行的正式版 `E:\Learning OS\learning-os.exe`（PID 44592）未受影响。
- 通过 `node scripts/dev.mjs desktop` 重新构建并启动 Dev：Rust 重新编译耗时 30.95s，5373 / 5200 / 5201 均恢复监听，`events.log` 出现 `server started`、`loaded`、`ready`，无报错事件。
- 用 Windows UI Automation 读取 Dev 主窗口（PID 42372）的「设置 › AI」页面，实际显示：
  - `已检测到「合肥工业大学AI4S使用助手」`、`v1.1.0`
  - `请在「合肥工业大学AI4S使用助手」中完成 WebVPN 登录，完成后点「立即重新同步」。`
  - `立即重新同步` 按钮；调用该按钮后状态保持正常、无报错。
- 这验证了新增 Rust 命令能读取本机 `%APPDATA%\cn.edu.hfut.ai4s-helper\runtime.json`、访问真实助手 `127.0.0.1:8787/local/sync`，并通过 Tauri IPC 把状态送到前端界面。当前本机助手处于 `disconnected`、无密钥状态，因此实机呈现的是指引态；`ready=true + has_api_key=true` 的自动创建/就地更新路径仍由单元测试覆盖。
- 验证后 Dev 保持运行（端口 5373/5200/5201），窗口已回到「设置 › AI」。

## 未做与限制

- 未重新打包/重启桌面端，也未改动正在运行的 Dev/正式版进程；新增 Rust 命令需要下次重新构建桌面端后生效（旧二进制下前端 `invoke` 失败会被捕获并按「无助手」静默处理）。
- 未修改助手本身（不负责启动助手、不自动登录 WebVPN、不自动切换端口）；发现与同步仅按助手提供的协议工作。
- 未在真实「ready=true + has_api_key=true」助手上做端到端请求验证（当前本机助手处于 `disconnected`/无密钥状态）；该路径由 mock 与单元测试覆盖。
- 非 Windows 平台仅提供 `~/.config/...` 回退路径，实际助手协议以 Windows 为准，未在其他系统实测。
- 本轮同时修改了 Core（`ai-providers.ts`、`ai.ts`、`index.ts`）、UI 与 `src-tauri`，未经过互审；未执行 git 提交、未打包、未发布。
