# core-V3a · Tauri v2 桌面壳交付报告

2026-12-16，Windows 11（`x86_64-pc-windows-msvc`），Node `24.19.0`。临时担任 Core 完成 **V3a（Tauri v2 桌面壳）** 实现与 NSIS 安装包构建；按任务要求未开始 V3b / V3c，未改动契约文件与任何界面文件，未执行 git 写操作。

## 1. Rust 工具链安装记录

本机原无 `rustup` / `rustc` / `cargo`，通过官方 `rustup-init.exe` 安装 `stable-x86_64-pc-windows-msvc`：

```powershell
$tmp = Join-Path $env:TEMP "rustup-init.exe"
Invoke-WebRequest -Uri "https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe" -OutFile $tmp
& $tmp -y --default-toolchain stable-x86_64-pc-windows-msvc
```

- **总耗时**：`1m0s`（含下载 `rustup-init.exe` 与安装 6 个默认组件）。
- **实测版本**：`rustc 1.100.1 (20ddd0171 2026-11-25)`、`cargo 1.100.1 (3acc79c0c 2026-11-05)`，默认目标三元组 `x86_64-pc-windows-msvc`。
- 补充：未重启宿主机环境前，新开命令行若尚未刷新用户 `PATH`，需将 `%USERPROFILE%\.cargo\bin` 加入当前会话 `PATH`。

## 2. 做了什么

### 2.1 Tauri v2 工程与 Sidecar 编排（`src-tauri/**`、`scripts/prepare-tauri.mjs`）
- 初始化 `src-tauri/`（`Cargo.toml`、`build.rs`、`tauri.conf.json`、`capabilities/default.json`、`src/main.rs`、`src/lib.rs`、`src-tauri/.gitignore`），并使用 `npx tauri icon public/icons/icon-512.png` 生成窗口与安装包图标。
- `tauri.conf.json` 复用现有 Vite 构建：`beforeDevCommand` 为 `node scripts/prepare-tauri.mjs && npm run dev`（`devUrl: http://localhost:5173`），`beforeBuildCommand` 为 `node scripts/prepare-tauri.mjs && npm run build`（`frontendDist: ../dist`）。
- 新增 `scripts/prepare-tauri.mjs`，打包前同步便携版 `node.exe`（88.53 MiB → `src-tauri/binaries/node-x86_64-pc-windows-msvc.exe`）、`launcher/LearningOS.exe`（206 KiB → `src-tauri/binaries/LearningOS-x86_64-pc-windows-msvc.exe`）及 `server/{index,store,files,knowledge}.mjs`（→ `src-tauri/resources/server/`）。
- `src-tauri/src/lib.rs` 在启动阶段：
  - 按与 `server/index.mjs` 一致的规则读取 `%APPDATA%\LearningOS\config.json`（含 UTF-8 BOM 兼容）与默认数据目录 `%USERPROFILE%\Documents\LearningOS-Data`、默认端口 `5181` / 网关端口 `5180`。
  - **端口冲突检查**：先试探绑定 `127.0.0.1:5181` 与 `127.0.0.1:5180`，任一被占用时弹出中文错误对话框并终止启动，绝不静默切换端口导致数据分家。
  - 去除 Windows `resource_dir()` 的 `\\?\` UNC 前缀（实测 Node 24 ESM 入口判定 `import.meta.url === pathToFileURL(process.argv[1]).href` 在 `\\?\` 前缀下会失配退出），以 `CREATE_NO_WINDOW` 静默拉起 `LearningOS.exe`（`--port 5180 --gateway-port 5180 --serve <cache/temporary> --no-browser`）与 `node.exe server/index.mjs`（传 `LO_GATEWAY_PORT=5180`），轮询就绪并读取 `LearningOS-Data/.token`。
  - 使用 Windows Job Object（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`）与 `RunEvent::Exit` 双重保证：主窗口退出或异常终止时，两个 sidecar 进程随之全部退出。

### 2.2 窗口、全局快捷键、原生拖入与桌面端桥接（`src/lib/desktop-env.ts`、`src/lib/desktop.ts`）
- 窗口配置 `decorations: false`（`1280×840`，最小 `900×620`）。
- 拆分轻量探测模块 `src/lib/desktop-env.ts`（`isDesktopShell()`、`isTauriOrigin()`、`getDesktopConfig()`、`desktopServiceOrigin()`）与按需懒加载模块 `src/lib/desktop.ts`（全部 `@tauri-apps/api/*` 均通过 `await import()` 加载，非桌面环境零执行、零进入首屏包）。
- 封装窗口控制：`minimizeWindow()`、`toggleMaximizeWindow()`、`isWindowMaximized()`、`closeWindow()`、`startWindowDragging()`、`onWindowMaximizedChanged()`。
- **全局快捷键**：Rust 端注册 `Ctrl+Shift+J`（冲突时记录警告不崩溃），按下时唤醒/取消最小化/聚焦主窗口并发送 `desktop:open-companion` 事件。`desktop.ts` 暴露 `onDesktopOpenCompanion(cb)`，并在协调者接入 `App.svelte` 前兜底派发一次 `Ctrl+J` 键盘事件复用现有伴学开关。
- **原生文件拖入**：启用 `dragDropEnabled: true`；Rust 在 `WindowEvent::DragDrop(Drop)` 中登记 OS 拖入的规范化路径白名单，`read_dropped_file` 仅允许读取白名单内且 ≤ 50 MB 的常规文件；前端 `desktop.ts` 监听 `onDragDropEvent`，将拖入文件构造为标准 `File` 并按落点坐标向 DOM 派发 `dragenter` / `dragover` / `dragleave` / `drop`（直接命中现有 `LibraryView`、`LessonView`、`SpaceMaterialsTab`、`ConvertView` 的拖放流程），若落点无局部接管区且为文档扩展名则自动调用 `importFile()` 并跳转阅读器；另提供 `onDesktopFileDrop(cb)` 供协调者按需自定义。

### 2.3 同源/CORS、本地服务与严苛 CSP 适配（`server/index.mjs`、`src/lib/storage/api.ts`、`src/lib/data-backend.ts`、`src/lib/gateway.ts`、`src/lib/ai.ts`）
- `tauri.conf.json` 配置严格 CSP：仅放行 `'self'`、`ipc:`、`http://ipc.localhost`、`http://127.0.0.1:5181`、`http://127.0.0.1:5180`（及 `localhost` 对应端口）与必要的 `data:`/`blob:`/`'wasm-unsafe-eval'`；禁止 `frame-src`、`object-src`、`form-action`，**不放行任何外部 `https:`/`http:` 域名**。
- `server/index.mjs` 仅对显式白名单 `http://tauri.localhost` / `https://tauri.localhost`（与同源 `http://<host>`）开启 CORS 与 `OPTIONS` 预检，拒绝一切外部 `Origin`；`/gw/` 转发时将已验权的来自桌面壳的请求标记 `sec-fetch-site: same-origin` 交由 `LearningOS.exe` 处理（未修改 `launcher/**`）。
- `server/index.mjs` 新增需 `Bearer <token>` + 白名单 `Origin` 双重校验的 `POST /api/v1/ai-forward`（校验 `X-AI-Target` 仅限 `/chat/completions`，禁用凭据与回环自调用，流式透传 SSE/JSON）。`src/lib/ai.ts` 在 `tauri.localhost` 桌面壳下将用户自填 AI 地址转发至此端点、将网关模型路由至 `127.0.0.1:5181/gw/...`，从而同时满足严苛 CSP 与任意第三方 AI 接口可用（且消除浏览器 CORS 限制）；同时补齐 `workbuddy-intl` 在 `chatEndpoint()` 的网关正则。
- `src/lib/storage/api.ts` 与 `src/lib/gateway.ts` 在 `tauri.localhost` 下改走 `http://127.0.0.1:5181` 与 `mode: 'cors'`，并从 Tauri IPC 读取 `.token`，从而在首次启动桌面壳时自动连通既有 `LearningOS-Data` 并水合显示原有数据；`src/lib/data-backend.ts` 在 `isDesktopShell()` 为真时懒加载初始化 `desktop.ts`。
- 补充单元测试：`server/service.test.mjs` 新增 Tauri CORS 放行/拦截与 `/api/v1/ai-forward` 用例；新增 `src/lib/desktop.test.ts`。

### 2.4 NSIS 安装包配置
- 配置 `bundle.targets: ["nsis"]`、`installMode: "currentUser"`、中文+英文安装向导语言。应用默认安装于 `%LOCALAPPDATA%\Learning OS`，与数据目录 `%USERPROFILE%\Documents\LearningOS-Data` 完全分离，卸载时仅清理安装目录，**不删除数据目录**。

## 3. 没做什么与原因

1. **未开始 V3b（本地语义检索）与 V3c（本地语音转写）**：按指令额度有限仅交付 V3a，未安装 `@huggingface/transformers`。
2. **未修改契约与 UI 文件**：严守角色分工，未修改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`src/views/**`、`src/components/**`、`src/App.svelte`、`launcher/**`。已将需协调者处理的导出签名与一体化无边框标题栏 UI 需求写入 `docs/requests/core.md`（「core-V3a 桌面壳导出与一体化标题栏」）。
3. **未交互式运行 NSIS 安装向导并做真人桌面窗口点击/拖入测试**：本环境为无交互终端，已完成 `npm run tauri build` 生成 NSIS 安装包，并通过独立临时 `APPDATA`/`USERPROFILE` 对编出的 `learning-os.exe` 进行了冷启动、双 sidecar 健康检查、Tauri CORS 接口调用及关窗进程回收实测；未实际运行 `Learning OS_0.1.0_x64-setup.exe` 安装到本机用户目录，也未在真实桌面上以鼠标按键触发 `Ctrl+Shift+J` 和物理拖拽。
4. **未执行任何 git 写操作**：未运行 `git add / commit / reset / checkout / stash`。

## 4. 新增依赖与版本

按任务书仅新增以下 4 个 Tauri v2 包（以及 `package.json` 的 `"tauri": "tauri"` 脚本），其余依赖未变动：

| 包名 | 位置 | `package.json` 范围 | `node_modules` 实装版本 |
|---|---|---|---|
| `@tauri-apps/cli` | `devDependencies` | `^2.13.1` | `2.13.1` |
| `@tauri-apps/api` | `dependencies` | `^2.13.0` | `2.13.0` |
| `@tauri-apps/plugin-global-shortcut` | `dependencies` | `^2.4.1` | `2.4.1` |
| `@tauri-apps/plugin-shell` | `dependencies` | `^2.6.0` | `2.6.0` |

Rust 侧核心依赖（`src-tauri/Cargo.toml` / 编译输出）：`tauri v2.13.1`、`tauri-build v2.8.1`、`tauri-plugin-global-shortcut v2.4.1`、`tauri-plugin-shell v2.6.0`、`serde`、`serde_json`。

## 5. 验证结果（最终一次修改后实测）

### 5.1 三条必检命令

1. **`npm run check`**（退出码 `0`）：
   ```text
   svelte-check found 0 errors and 0 warnings
   ```
2. **`npm test`**（退出码 `0`）：
   ```text
    Test Files  61 passed (61)
         Tests  615 passed (615)
      Duration  11.34s (transform 10.91s, setup 10.11s, collect 31.66s, tests 39.24s, environment 127.77s, prepare 17.77s)
   ```
   （含新增 `src/lib/desktop.test.ts` 2 项、扩展 `server/service.test.mjs` 到 9 项，以及未改动的 `src/lib/contract.test.ts` 177 项；部分无服务运行的 happy-dom 用例在 stderr 记录的 `ECONNREFUSED` 属预期离线回退。）
3. **`npm run build`**（退出码 `0`，耗时 `6.42s`）：
   - 入口 JS `dist/assets/index-BQohdCo6.js`：`366.94 kB │ gzip: 122.78 kB`（开工前基线 `366.10 kB │ gzip: 122.39 kB`，仅增加 **+0.39 kB** gzip，距 `126.42 kB` 上限仍有 **3.64 kB** 余量）。
   - 新增懒加载桌面分包：`dist/assets/desktop-a_sqTYOY.js`（`4.79 kB │ gzip: 1.97 kB`）、`dist/assets/webviewWindow-BDy86sfp.js`（`5.12 kB │ gzip: 1.51 kB`）、`dist/assets/window--jdefb47.js`（`14.03 kB │ gzip: 3.50 kB`）。
   - 既有懒加载 `dist/assets/pdf-B9xD6m9y.js`：`414.89 kB │ gzip: 123.13 kB`（Vite 400 kB chunk 提示与基线一致）。

### 5.2 Tauri 打包与桌面端实测

- **`npm run tauri build`**（退出码 `0`，总耗时 `143.52s`，其中 Release Rust 编译 `56.21s`）：
  - 主程序：`src-tauri/target/release/learning-os.exe` — `89,104,896 字节`（`84.98 MiB`）
  - NSIS 安装包：`src-tauri/target/release/bundle/nsis/Learning OS_0.1.0_x64-setup.exe` — `104,497,048 字节`（`99.66 MiB`；体积主要来自内嵌离线 Piper 语音模型约 89 MB 与便携版 `node.exe` 88.53 MiB）
- **冷启动与进程生命周期实测**（临时隔离 `APPDATA` / `USERPROFILE`，启动 `learning-os.exe`）：
  - 窗口句柄出现：`2154 ms`
  - `127.0.0.1:5181/api/v1/health` 与 `127.0.0.1:5180/gw/health` 均就绪：`2176 ms`
  - 活动子进程：`msedgewebview2.exe, LearningOS.exe, node.exe`
  - `Origin: http://tauri.localhost` 访问 `/api/v1/counts`（带 Bearer token）与 `/gw/health`：均为 HTTP `200`，`Access-Control-Allow-Origin: http://tauri.localhost`
  - 发送 `CloseMainWindow()` 关闭窗口后 400 ms 内检测：`5181` 与 `5180` 均已断开，无残留 sidecar 进程。

## 6. 已知问题与待协调者事项

1. **一体化标题栏与显式导出待接入**：由于 Core 不修改 `src/App.svelte` 与 `src/lib/index.ts`，当前 `decorations: false` 窗口尚无自定义标题栏拖拽区与最小化/最大化/关闭按钮。请协调者按 `docs/requests/core.md` 导出 `desktop.ts` 函数并在 `App.svelte` 增加桌面壳标题栏组件（以及接入 `onDesktopOpenCompanion`）。
2. **自定义数据服务端口与静态 CSP**：若用户在 `%APPDATA%\LearningOS\config.json` 将 `port` 改为非 `5181`，`tauri.conf.json` 静态 CSP 中的 `connect-src` 仍仅放行 `5181`/`5180`；标准配置下无影响。
3. **网关授权弹窗**：`startGatewayLogin` 沿用现有 `window.open` 打开平台授权页，尚未实测在 WebView2 子窗口中完整走完 4 家平台的 OAuth 登录流程。
4. **安装包体积**：便携 `node.exe`（88.53 MiB）与 `public/tts/`（约 89 MB）使安装包达 `99.66 MiB`，后续如有需要可考虑按需下载 TTS 语音包或做 Node 二进制裁剪。
