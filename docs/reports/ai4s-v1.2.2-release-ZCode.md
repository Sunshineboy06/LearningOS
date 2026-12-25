# AI4S 使用助手 v1.2.2 官网发布（2026-12-25，ZCode）

按用户要求，将「合肥工业大学AI4S使用助手」v1.2.2 的 Windows 与 macOS 桌面安装包上传 CNB `v1.2.2` Release，更新官网自动更新清单与下载页（含 `/hfut/` 下载入口），本次不上线 Android APK（内测中）。

## 做了什么

### 1. GitHub v1.2.2 产物下载与校验

- GitHub 仓库：`Sunshineboy06/ai4s-helper`，Tag `v1.2.2`，提交 `5c3fee1aef100d47bb38770abd49e651c5a1503f`（GitHub Release 为私有仓库，需本机已保存的 GitHub 凭据访问 API）。
- GitHub Release 实际附件名被 GitHub 脱敏为 `AI4S.-Windows-x64.exe`、`AI4S.-macOS-AppleSilicon.dmg`、`AI4S.-macOS-Intel.dmg`；已下载到临时目录并核对大小与 SHA-256（均与 GitHub Release digest 一致）：
  - Windows x64：6,523,392 字节，SHA-256 `6e9e8c99f0337f9b7fb94f5206aa59d361c2f58198246f0b423b18c0f756f5b6`
  - macOS Apple Silicon：4,248,014 字节，SHA-256 `5ecde6a7434287c2d4b0948673edd945e008d08ad95ea644565216656b61682f`
  - macOS Intel：4,470,895 字节，SHA-256 `feb5a0c190c2da1f5a81c73638624434f0a8d768a52e7313386fe65e9176e30a`
- 未下载/上传 Android APK；`android_apk` 在清单中留空，页面显示「内测中 · 即将上线」。

### 2. CNB 仓库与 Release

- 将本地助手仓库 `main` 更新到 `5c3fee1` 并推送新 tag `v1.2.2` 到 `https://cnb.cool/sunshineboy06/ai4s-helper-release`。
- 创建 CNB Release：tag `v1.2.2`，release id `2136468269244727296`，`is_latest=true`，非 draft/非 prerelease。
- 按用户要求的原中文文件名上传三个桌面附件（通过 CNB OpenAPI `asset-upload-url → PUT → verify_url`，`ttl=0` 永久保留）：
  - `合肥工业大学AI4S使用助手-Windows-x64.exe`（6,523,392 字节，sha256 与上一致）
  - `合肥工业大学AI4S使用助手-macOS-AppleSilicon.dmg`（4,248,014 字节，sha256 与上一致）
  - `合肥工业大学AI4S使用助手-macOS-Intel.dmg`（4,470,895 字节，sha256 与上一致）
- 三个公开直链（以百分号编码写入清单与页面）：
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.2/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-Windows-x64.exe`
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.2/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-macOS-AppleSilicon.dmg`
  - `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/download/v1.2.2/%E5%90%88%E8%82%A5%E5%B7%A5%E4%B8%9A%E5%A4%A7%E5%AD%A6AI4S%E4%BD%BF%E7%94%A8%E5%8A%A9%E6%89%8B-macOS-Intel.dmg`
- CNB Release 页面 `https://cnb.cool/sunshineboy06/ai4s-helper-release/-/releases/tag/v1.2.2` 返回 200。

### 3. 官网自动更新清单

- `website/public/ai4s/latest.json` 已按用户给定结构更新为：
  - `version`: `1.2.2`
  - `pub_date`: `2026-12-25`
  - `notes`: 用户提供的 v1.2.2 统一桌面端说明
  - `release_page`: `https://learningos2026.xyz/ai4s/`
  - `downloads.windows_x64` / `macos_arm64` / `macos_x64`: 上述三个 CNB 直链（百分号编码）
  - `downloads.android_apk`: `""`

### 4. 官网页面更新

- `website/ai4s/index.html`：
  - 下载区改为读取新清单结构 `downloads.{windows_x64,macos_arm64,macos_x64,android_apk}`、`version` / `pub_date` / `notes`；不再依赖旧的 `platforms` / `release_url` / size / SHA 字段。
  - Windows / macOS 三个下载按钮静态 HTML 即带 v1.2.2 CNB 直链（无 JS 也可下载），JS 读取清单后更新版本、日期、更新说明并同步链接；读取失败时保留静态直链。
  - 版本与日期显示 `1.2.2` / `2026年12月25日`，显示清单 `notes` 更新内容，新增 CNB 全部版本入口；移除页面上的大小/SHA 展示（新清单不含这些字段）。
  - 新增 Android 横条卡片：「AI4S 使用助手 for Android · 真机内测中」，按钮禁用并标「内测中 · 即将上线」，不暴露任何 APK 链接；未来清单填 `android_apk` 时 JS 会自动启用按钮。
  - 返回 Learning OS 主站按钮保持不变（顶栏、首屏、引导面板、页脚、移动菜单）。
- `website/hfut/index.html`：
  - 页面顶部新增「下载『合肥工业大学AI4S使用助手』」面板（最新版本 v1.2.2 · 2026-12-25），包含 Windows x64、macOS Apple Silicon、macOS Intel 三个 CNB v1.2.2 直链按钮，Android 显示「内测中 · 即将上线」禁用按钮；场景 A 第 1 步更新为链接到该下载面板；保留 `noindex,nofollow`。
  - 核对：首页 `website/index.html` 不含 `hfut` 链接；`website/public/sitemap.xml` 不含 `hfut`、含 `/ai4s/`；`website/hfut/index.html` 与构建产物均保留 `<meta name="robots" content="noindex,nofollow">`。

### 5. 构建与部署

- `npm run website:build` 成功（`website/dist/ai4s/index.html` 50.22 kB、`website/dist/hfut/index.html` 20.54 kB，`dist/ai4s/latest.json` 已同步为新清单）。
- 部署到 ECS 新发布目录 `/srv/learningos-site/releases/20261225-222812`，`/srv/learningos-site/current` 已切换；`nginx -t` 通过并 `systemctl reload nginx`；上一版 `20261225-202449` 保留可回滚。

## 验证结果

### 线上清单与 CNB 直链

- `https://learningos2026.xyz/ai4s/latest.json`：HTTP 200，解析字段与用户给定结构一致，`android_apk === ""`。
- 从线上清单读取三个 CNB 直链并实际 GET 下载：
  - Windows x64：HEAD 200 / GET 200，6,523,392 字节，SHA-256 一致。
  - macOS Apple Silicon：HEAD 200 / GET 200，4,248,014 字节，SHA-256 一致。
  - macOS Intel：HEAD 200 / GET 200，4,470,895 字节，SHA-256 一致。

### 线上浏览器（无头 Chromium，1440 与 375）

- `/ai4s/`：
  - 桌面 1440：状态「已读取最新版本信息。」，版本 `1.2.2`，日期 `2026年12月25日`，更新说明显示，三个下载按钮启用并指向 CNB v1.2.2，Android 禁用「内测中 · 即将上线」；8 个请求全部同源、0 外部、0 失败、0 控制台错误、无横向溢出。
  - 手机 375：同样读取成功，无横向溢出、0 外部、0 失败、0 控制台错误；返回主站按钮常驻。
  - 静态 HTML 包含 3 个 CNB v1.2.2 直链，`Android 内测中` 按钮存在。
- `/hfut/`：
  - 1440 / 375 均无横向溢出；`meta robots = noindex,nofollow`；页面含 3 个 CNB v1.2.2 下载链接与 Android「内测中 · 即将上线」禁用按钮；顶部导航不含 hfut 链接。
- 其他线上检查：`/ai4s/`、`/hfut/`、`/`、`/download/` 均 200；`sitemap.xml` 含 `/ai4s/` 不含 `hfut`；首页 HTML 不含 `hfut`；CNB Release tag 页面 200。

### 未运行

- 未运行 `npm run check` / `npm test` / `npm run build`：本次只改官网静态文件与 CNB/GitHub 发布操作，未改应用 `src/**` / `src-tauri/**`；官网 `npm run website:build` 已通过。

## 未做 / 说明

- 未上传 Android APK 到 CNB，也未在官网公开 Android 链接；GitHub Release 中存在的 Android 资产本次未下载、未改动。
- 未发布新 Learning OS 桌面版本，也未动 Learning OS 的 `website/download/` 与 `/desktop/latest.json`（`/desktop/latest.json` 仍为 319.1.1）。
- 未修改 `/ai4s/` 与 `/hfut/` 以外的官网页面；`/hfut/` 仍不进入首页导航与 sitemap。
- 回滚：`ln -sfn /srv/learningos-site/releases/20261225-202449 /srv/learningos-site/current`（保留旧版目录，新版本可回滚）。
