# AI4S 使用助手 v1.2.4 官网发布（2026-12-25，ZCode）

按用户通知「各个桌面版更新了 v1.2.4」，将 GitHub `v1.2.4` 的 Windows 与 macOS 桌面安装包上传 CNB `v1.2.4` Release，更新官网自动更新清单与下载页（含 `/hfut/` 下载入口），Android 仍保持内测、不在官网公开。

## 做了什么

### 1. GitHub v1.2.4 产物下载与校验

- GitHub 仓库 `Sunshineboy06/ai4s-helper`，Tag `v1.2.4` 指向提交 `4ec5221cc22560e715bd73da4b442d59599d403e`（`main` 最新提交为 `98962af`，tag 为 `android-v1.2.4`，是拆分 desktop/android 发布通道的提交）。
- 从 GitHub Release `v1.2.4` 下载三个桌面安装包（GitHub 附件名被脱敏为 `AI4S.-...`），均与 Release digest 一致：
  - Windows x64：6,525,440 字节，SHA-256 `e3ddf64c0ba69ccb6734c0ac4998fc87461510f8a9108782c77bf4d85ea01637`
  - macOS Apple Silicon：4,248,160 字节，SHA-256 `8fdb822db8ed6432fbc8e8354ee86dc849c5625e49aadf0c51fc07c56fe9a134`
  - macOS Intel：4,472,564 字节，SHA-256 `79f86e5b83ba917e004274038400a64714a1fea2a2e71f99f71aa6b97c5f2ea4`
- 说明：本次下载期间 GitHub release-assets TLS 偶发断开，前两个 DMG 经 Node 重试下载成功，Windows exe 经 curl 重试下载成功。

### 2. CNB 仓库与 Release

- 向 `https://cnb.cool/sunshineboy06/ai4s-helper-release` 推送 `main`（`5c3fee1..98962af`）及 tags `v1.2.3`、`v1.2.4`、`android-v1.2.4`。
- 创建 CNB Release：tag `v1.2.4`，release id `2136473534220320768`，`is_latest=true`，非 draft/非 prerelease。
- 通过 CNB OpenAPI `asset-upload-url → PUT → verify_url`（`ttl=0` 永久）上传三个中文文件名附件：
  - `合肥工业大学AI4S使用助手-Windows-x64.exe`
  - `合肥工业大学AI4S使用助手-macOS-AppleSilicon.dmg`
  - `合肥工业大学AI4S使用助手-macOS-Intel.dmg`
- 三个公开直链（百分号编码已写入清单与页面）：
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.4/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-Windows-x64.exe`
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.4/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-macOS-AppleSilicon.dmg`
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.4/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-macOS-Intel.dmg`
- CNB Release tag 页面返回 200；Android APK 未上传，CNB 保持无 Android 附件。

### 3. 官网自动更新清单

- `website/public/ai4s/latest.json` 更新为：
  - `version`: `1.2.4`
  - `pub_date`: `2026-12-25`
  - `notes`: `桌面端 v1.2.4：修复学校 WrdVPN SSE 尾部截断处理中丢失工具调用（tool_calls / Anthropic tool_use）与停止原因（stop_reason）的问题，让流式工具调用与多轮对话更稳定。`（依据 `v1.2.2..v1.2.4` 桌面端实际变更：v1.2.3 的 SSE tool_calls / Anthropic tool_use stop_reason 修复 + v1.2.4 版本号更新）
  - `release_page`: `https://learningos2026.xyz/ai4s/`
  - `downloads.windows_x64` / `macos_arm64` / `macos_x64`: 上述三个 CNB v1.2.4 直链
  - `downloads.android_apk`: `""`

### 4. 官网页面更新

- `website/ai4s/index.html`：静态版本号 `1.2.2 → 1.2.4`；三个下载按钮静态 href 改为 CNB `v1.2.4` 直链；JS 动态读取清单逻辑沿用（显示 v1.2.4、更新说明、按钮链接；Android 仍为「内测中 · 即将上线」禁用）。
- `website/hfut/index.html`：下载面板版本标签改为 `最新版本 v1.2.4 · 2026-12-25`；三个下载按钮改为 CNB `v1.2.4` 直链；更新说明改为 v1.2.4 内容；Android 仍为禁用「内测中 · 即将上线」；保留 `noindex,nofollow`。
- 确认：`website/index.html` 不含 `hfut`；`website/public/sitemap.xml` 不含 `hfut` 且含 `/ai4s/`；`website/hfut/index.html` 保留 `<meta name="robots" content="noindex,nofollow">`。

### 5. 构建与部署（避免发布其他窗口的 319.1.2 在途改动）

- 构建时发现工作区同时存在其他窗口为 Learning OS `319.1.2` 改动的 `website/index.html`、`website/download/index.html`、`website/changelog/index.html` 与 `package.json`；为不提前发布这些尚未上线的改动，本次部署采用**在当前线上版本上仅覆盖 AI4S 三个文件**的方式：
  - 在 ECS 复制当前线上目录 `/srv/learningos-site/releases/20261225-222812` → `/srv/learningos-site/releases/20261225-224702`；
  - 仅覆盖 `ai4s/index.html`、`ai4s/latest.json`、`hfut/index.html`（共享资源哈希 `site-D3LQyt_1.css` / `site-6fluAChX.js` 与线上版本一致）；
  - `/srv/learningos-site/current` 切换至 `20261225-224702`；`nginx -t` 通过并 `systemctl reload nginx`。
- 本地 `npm run website:build` 通过（构建产物包含工作区当前全部官网源码，包括其他窗口的 319.1.2 官网文案改动，但这些文件本次未部署）。

## 验证结果

### 线上清单与 CNB 直链

- `https://learningos2026.xyz/ai4s/latest.json`：HTTP 200，`version=1.2.4`、`pub_date=2026-12-25`、`android_apk=""`，字段结构与约定一致。
- 从线上清单读取三个 CNB 直链并实际 GET 校验：
  - Windows x64：HEAD 200 / GET 200，6,525,440 字节，SHA-256 一致。
  - macOS Apple Silicon：HEAD 200 / GET 200，4,248,160 字节，SHA-256 一致。
  - macOS Intel：HEAD 200 / GET 200，4,472,564 字节，SHA-256 一致。

### 线上浏览器（无头 Chromium，1440 与 375）

- `/ai4s/`：
  - 桌面 1440：状态「已读取最新版本信息。」，版本 `1.2.4`，日期 `2026年12月25日`，更新说明显示，三个下载按钮指向 CNB `v1.2.4`，Android 禁用「内测中 · 即将上线」；8 个请求全部同源、0 外部、0 失败、0 控制台错误、无横向溢出。
  - 手机 375：同样读取成功，无横向溢出、0 外部、0 失败、0 控制台错误。
- `/hfut/`：1440 / 375 均无横向溢出；`meta robots=noindex,nofollow`；3 个 v1.2.4 CNB 下载链接与 Android「内测中 · 即将上线」禁用按钮；顶部导航不含 hfut。
- 首页不含 `hfut`；`sitemap.xml` 含 `/ai4s/`、不含 `hfut`；`/ai4s/`、`/hfut/`、`/`、`/sitemap.xml`、CNB Release 页面均 200。

### 未运行

- 未运行 `npm run check` / `npm test` / `npm run build`：本次只改官网静态文件与 CNB 发布，未改应用 `src/**` / `src-tauri/**`；官网 `npm run website:build` 已通过。

## 未做 / 说明

- 未上传 Android APK，未改动 `downloads.android_apk`（保持空），官网 Android 仍显示内测中。
- 未发布其他窗口正在准备的 Learning OS `319.1.2` 官网页面改动（线上首页/下载页/更新日志保持上一版）。
- 回滚：`ln -sfn /srv/learningos-site/releases/20261225-222812 /srv/learningos-site/current`（新目录 `20261225-224702` 保留）。
