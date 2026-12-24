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
