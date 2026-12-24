# 内置浏览器统一为持久化「学习浏览器」窗口（2026-12-24）

## 背景与目标

用户希望 Ice 从内置浏览器打开 zlib 登录后下次仍保留账号，并让阅读板块的内置浏览器也能用来打开视频站。原实现有两个独立窗口：

- `open_book_browser` 创建的 `books` 窗口显式 `.incognito(true)`，关闭即清空 cookie，且导航只允许 `zh.z-library.sk`。
- `open_reading_browser` 创建的 `reading-browser` 窗口不启用无痕（数据持久化在 WebView2 用户目录），但只能通过今日阅读/每日推送的条目打开，且没有给 Ice 的通用打开能力。

## 改动

- `src-tauri/src/lib.rs`
  - 新增统一窗口 `study-browser` 与 `open_study_browser_window`：不启用无痕，复用默认 WebView2 持久化数据目录，重启后保留 cookie/localStorage；顶层导航限制为公开网页地址（`reading_web_origin`，拒绝 IP、内网、localhost、非标准端口、`file:`/`javascript:` 等），拒绝新窗口弹窗。
  - `open_book_browser` 仍校验入口为 `https://zh.z-library.sk/` 的 `/` 或 `/s/`，改为在统一窗口打开并设置标题「找书 · 学习浏览器」。
  - `open_reading_browser` 改用同一窗口，标题后缀由「阅读」改为「学习浏览器」。
  - Rust 单测补充 `reading_web_origin` 允许 `zh.z-library.sk`、`bilibili.com/video/...`、`icourse163.org`。
- `src/lib/ice/manifest.ts`、`names.ts`、`gateway.ts`、`turn.ts`
  - 新增 Ice 能力 `library.open_in_browser`（`url` 必填、`title?`），调用既有 `openReadingBrowser` 在持久化学习浏览器窗口打开公开网页或视频。
  - 更新 `library.search_books` 与系统提示词描述为内置学习浏览器，并说明登录数据会保留；`library.open_browser` 仍只对应页面内的网页资料对照面板。
- `src/lib/desktop-api.ts`
  - `openReadingBrowser` 校验失败文案改为通用的「网页链接无效。」「仅支持打开公开网页链接。」。
- `src/lib/ice/services.test.ts`
  - 新增 `library.open_in_browser` 用例：公开视频链接可打开、缺少 url 返回 `invalid_input`、内网地址被拒绝。
- `src/views/ReadingHomeView.svelte`
  - 页头新增「学习浏览器」按钮，打开网址输入弹层：可粘贴网页/视频链接（自动补 `https://`）或点选常用站点（B 站、中国大学 MOOC、Z-Library 找书），确认后通过 `openReadingBrowser` / `openBookBrowser` 在同一个持久化学习浏览器窗口打开；失败时在弹层内显示原因，支持 Esc / 点击遮罩 / 取消关闭。
- `src/views/ReadingHomeView.test.ts`
  - 新增用例覆盖：空链接提示、输入视频地址自动补全并打开、快捷站点打开、内网地址被拒绝并显示错误、Esc 关闭弹层。

## 验证

- `npm run check`：0 errors、0 warnings（1726 files；中途一次因并行会话正在改 `DiagramBlock.svelte`/`diagram.ts` 报 7 个无关错误，对方补上 `index.ts` 导出后复跑通过）。
- `node scripts/dev.mjs test src/views/ReadingHomeView.test.ts`：11 项测试全部通过（含新增的学习浏览器弹层用例）。
- `node scripts/dev.mjs test src/lib/contract.test.ts src/lib/ice/services.test.ts src/lib/ice/tool-budget.test.ts`：3 个文件、525 项测试全部通过。
- `npm test`：264 个测试文件通过、1 个失败（`src/components/RecallPanel.test.ts` 期望「已在复习中」的环境相关断言，与本次改动无关；该文件单独复跑 3/3 通过）。
- `cargo run`（当前 Dev 使用的 `--no-default-features`）在改动后成功重新编译并启动 `src-tauri/target/debug/learning-os.exe`（12:05:22 产出，12:05:25 启动），确认 Rust 改动可编译。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib` 未通过：运行中的 Dev 实例占用 `src-tauri/target/debug/node.exe`，`tauri-build` 复制 sidecar 时返回 `PermissionDenied`，因此新增的 Rust 断言未实际执行。

## 未做与未验证

- 未在隔离的桌面实例中实际登录 zlib/视频站并重启验证 cookie 保留；持久化依赖 WebView2 默认用户目录（实测目录为 `%LOCALAPPDATA%\com.learningos.desktop\EBWebView`）。
- 部分登录流程依赖新窗口弹窗或跨域 OAuth 时仍会被 `on_new_window(Deny)` / 公开域名导航规则拦住；如需放开需单独评估。
- 去掉了 `books` 与 `reading-browser` 两个旧窗口标签，统一为 `study-browser`；打开新链接会复用同一窗口并导航到新页面（替换当前页面）。
- 阅读空间页头已新增「学习浏览器」入口（网址输入 + 常用站点快捷打开）；浏览器窗口本身仍没有地址栏，再次导航需从阅读空间入口或让 Ice 打开。
- 未运行 `npm run build`、未打包。

---

# 续：地址栏、单/双/三栏联动与视频字幕总结（2026-12-24）

## 改动

- **学习浏览器壳窗口与原生子 WebView**
  - `src-tauri/Cargo.toml` 给 `tauri` 启用 `unstable` feature（不新增/升级依赖）。
  - 新增 `src-tauri/src/study_browser_view.rs`：管理阅读页 `reader-browser-page` 与壳窗口 `study-browser-page` 两个原生子 WebView，按调用窗口绑定表面；统一用 `reading_web_origin` 做公开网址白名单，拒绝新窗口；命令覆盖打开/导航、位置尺寸、显示隐藏、后退/前进/刷新/停止、页面脚本执行与壳窗口目标读取；页面加载事件回传 `url/loading/title`。
  - `study-browser` 窗口改为加载本地壳页面 `index.html?browserShell=1`，新增 `src-tauri/capabilities/study-browser.json`；`src/main.ts` 检测 `browserShell` 时直接挂载壳页面，不加载主应用逻辑；新增 `BrowserShell.svelte`。
  - 新增 `StudyBrowserSurface.svelte`：地址栏（自动补 `https://`、公开网址校验与错误提示）、后退/前进/刷新或停止、在独立窗口打开、用系统浏览器打开、快捷站点；通过 `ResizeObserver` + 滚动监听同步原生子 WebView 边界，浮层打开或离开页面时隐藏原生层。桌面 API 包装加入 `desktop-api.ts` / `index.ts`。
  - 修复阅读页顶栏在浏览器侧栏位于左侧时遮挡浏览器标题、以及浏览器位于右侧时与顶栏工具重叠的问题（`--top-left` / `--top-right` 同时计入浏览器宽度）。
- **阅读页窗口内单/双/三栏**
  - `ReaderView.svelte` 工具栏新增「单栏 / 双栏 / 三栏」分段切换（单栏仅阅读，双栏默认阅读+学习浏览器或当前单个侧栏，三栏为浏览器+阅读+边读边问），保留目录、问答、浏览器独立开关。
  - 学习浏览器侧栏支持左右交换、关闭、拖拽/方向键调宽、双击复位，宽度与位置持久化；三栏时自动收缩浏览器/问答宽度，保留至少 320px 阅读区；窄屏降级为底部抽屉；词卡/译文/对齐弹层或专注模式时隐藏原生子 WebView。
- **视频转文本与总结**
  - 新增 `src/lib/browser-video-scripts.ts` 与 `src/lib/browser-video.ts`：识别 B 站 / YouTube 视频页；在用户点击「总结视频」后用页面上下文提取字幕（B 站 WBI 签名后取字幕列表与字幕 JSON，YouTube 取 `captionTracks` 的 `json3`）；只有用户点击时才执行，懒加载，不上传链接到第三方。
  - 使用现有 AI 通道生成中文 Markdown 学习笔记（主题、核心要点、关键术语、时间线、自测问题），预览支持复制或通过 `importMarkdown` 保存到阅读空间并写入来源链接；无字幕/失败时显示可读错误。
- **测试**
  - 新增 `src/lib/browser-video.test.ts`（站点识别、轮询提取结果与错误、脚本语法、提示词结构、保存来源）、`src/components/browser/StudyBrowserSurface.test.ts`（地址规范化、内网拒绝、状态事件同步、总结浮层隐藏原生层、壳窗口初始目标）。
  - `ReaderView.test.ts` 新增浏览器侧栏开关/交换/持久化、单/双/三栏切换与调宽、窄屏抽屉用例。

## 验证

- `npm run check`：0 errors、0 warnings（1733 files）。
- `node scripts/dev.mjs test src/views/ReaderView.test.ts src/views/ReadingHomeView.test.ts src/components/browser/StudyBrowserSurface.test.ts src/lib/browser-video.test.ts src/lib/contract.test.ts src/lib/ice/services.test.ts`：6 个文件、551 项测试全部通过。
- `cargo check --manifest-path src-tauri/Cargo.toml` 与 `cargo test --manifest-path src-tauri/Cargo.toml --lib`（隔离 `CARGO_TARGET_DIR`，避免占用运行中 Dev 的 sidecar）：编译通过，11 项 Rust 单测全部通过（含子 WebView 表面权限、公开网址白名单、壳窗口目标序列化）。
- **隔离桌面实测**（临时 `APPDATA`/`LOCALAPPDATA`/`USERPROFILE`/`WEBVIEW2_USER_DATA_FOLDER`、数据端口 5291/网关 5290、窗口移到屏幕外；未影响运行中的 `learning-os` 正式/Dev 实例，结束后仅结束自己启动的进程并清理临时目录）：
  1. 阅读页切到双栏并点击「B 站」：原生子 WebView 在左侧 420px 侧栏内正确加载 B 站，地址栏显示 `https://www.bilibili.com/`，无错位；工具栏后退/前进/刷新可用。
  2. 切到三栏：左侧学习浏览器 + 中间阅读 + 右侧边读边问同屏，三栏宽度自动收缩保留阅读区。
  3. 点击「左右交换」：浏览器（含原生 WebView）移动到阅读与边读边问之间，顶栏随栏位重新居中，标题重叠问题已修复。
  4. 拖动浏览器分隔条：侧栏变宽，原生 WebView 跟随重排。
  5. 「在独立窗口打开」：独立壳窗口加载本地壳页面并显示地址栏，原生子 WebView 加载同一 B 站页面，标题更新为「哔哩哔哩 … · 学习浏览器」。
  6. 关闭侧栏：原生子 WebView 立即隐藏，阅读与边读边问恢复；关闭壳窗口正常退出。
- 全量 `npm test` 一次运行因与 Rust 编译并发出现 7 个失败（多为超时）；单独复跑后 4 个通过，`src/lib/diagram.test.ts` 1 项失败来自并行会话调整图示提示词（测试仍断言「核心标注 ≤ 6 个」，提示词已改为 ≤ 4），与本次改动无关。

## 未做与未验证

- B 站无字幕视频的「音频下载 + 本地 Whisper 转写」兜底本轮未实现；无字幕时提示可在 B 站开启 CC/AI 字幕后重试。YouTube 无字幕兜底不做。
- B 站/YouTube 真实视频页的字幕提取与 AI 总结链路未在隔离桌面中跑通（需登录态和已配置 AI）；已用单测覆盖脚本语法、轮询状态与错误、提示词与保存逻辑，桌面实测覆盖了站点加载与总结按钮出现前提。
- 阅读页 Ice 上下文尚未补充当前浏览器 URL/标题（计划中的可选项）。
- 窄屏抽屉与浮层隐藏逻辑主要由组件单测和代码路径覆盖，未在真实窄窗口逐项点测。
- 未运行 `npm run build`、未打包。
