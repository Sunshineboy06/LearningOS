# v319.0.0 正式版发布、本机更新与 Beta/正式版隔离（2026-12-18，DeepSeek）

按用户 2026-12-18 指示：
- 允许生成正式更新签名私钥；
- 第一版正式版版本号暂定 **v319.0.0**；
- 用签名版替换之前上传到 Cloudflare R2 的未签名 0.1.0，并删除错误上传；
- 将本机更新到最新；
- 以后开发按 Beta 和正式版区分，不影响本地正式版使用。

## 1. 正式签名密钥

- 私钥生成在仓库外：`C:\Users\21715\.learningos-keys\updater.key`（无口令；目录已用 `icacls` 移除继承、仅当前用户可访问）。
- 公钥从 `updater.key.pub` 读取后写入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`。
- 私钥没有进入仓库、日志、报告或聊天，也没有复制到 ECS/R2。
- 注意：该私钥是后续自动更新签名的唯一凭据；请用户自行离线备份，丢失后已安装用户无法验证后续自动更新（需要换公钥并重装）。
- `src-tauri/tauri.conf.json` 的更新地址已改为真实清单：`https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/latest.json`。

## 2. 构建并发布 v319.0.0（带签名产物）

版本号同步更新：
- `src-tauri/tauri.conf.json`：`version = "319.0.0"`
- `src-tauri/Cargo.toml`：`version = "319.0.0"`（`Cargo.lock` 随构建更新）
- `package.json` / `package-lock.json`：`version = "319.0.0"`
- `website/changelog/index.html`：更新日志由 `0.1.0` 改为 `319.0.0`

构建命令：
```
set PATH=%USERPROFILE%\.cargo\bin;%PATH%
set TAURI_SIGNING_PRIVATE_KEY=%USERPROFILE%\.learningos-keys\updater.key
set TAURI_SIGNING_PRIVATE_KEY_PASSWORD=
npx tauri build --config src-tauri/tauri.release.conf.json
```

产物：
- `src-tauri/target/release/bundle/nsis/Learning OS_319.0.0_x64-setup.exe`（113.97 MiB）
- `Learning OS_319.0.0_x64-setup.exe.sig`（由 Tauri CLI 用正式私钥生成）
- 发布脚本 `node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --notes "Learning OS 319.0.0 第一版正式版：..."` 生成到 `release/desktop/`：
  - `LearningOS-319.0.0-x64-setup.exe`
  - 大小：**119,510,782 字节**
  - SHA-256：`d27f71552fb1593180b7509f7b8bdc8792f628384097713c55b18bcf2a9491be`
  - `LearningOS-319.0.0-x64-setup.exe.sig`
  - `latest.json`（`version=319.0.0`，含 `pub_date`、`size`、`sha256`、`platforms.windows-x86_64.signature`（正式签名）与 R2 直链）

Cloudflare R2 公开桶 `learningos-release` 变更：
- **已删除**旧的错误上传：`releases/LearningOS-0.1.0-x64-setup.exe`（公网访问已返回 404）。
- 当前对象（最终列表）：
  - `latest.json`（963 字节，`application/json; charset=utf-8`，`Cache-Control: no-store`）
  - `releases/LearningOS-319.0.0-x64-setup.exe`（119,510,782 字节，`Cache-Control: immutable`）
  - `releases/LearningOS-319.0.0-x64-setup.exe.sig`（448 字节）
- 公网下载验证：完整下载 119,510,782 字节，SHA-256 与 `latest.json` 完全一致：`d27f71552fb1593180b7509f7b8bdc8792f628384097713c55b18bcf2a9491be`。
- 旧 Flask `/api/releases` 清单 `/etc/learningos/releases.json` 同步更新为 `319.0.0` / `releases/LearningOS-319.0.0-x64-setup.exe`。
- 官网更新日志重新构建并部署到 ECS（新静态发布目录，`/srv/learningos-site/current` 软链切换）；官网下载页通过同源 `/desktop/latest.json` 实测显示：
  - 状态「已读取最新版本信息。」
  - 版本 `319.0.0`、日期 `2026年12月18日`、大小 `114.0 MB`、SHA-256 `d27f7155…91be`
  - 按钮「下载 Windows 安装包」指向 `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases/LearningOS-319.0.0-x64-setup.exe`
  - 页面 0 个外部请求（记录：`docs/reports/website/prod-check-319.json`）。

## 3. 本机正式版更新到 v319.0.0

- 先关闭正在运行的旧正式版进程（`E:\Learning OS\learning-os.exe` 及子进程），确认 5180/5181 释放。
- 使用签名安装包静默就地安装：`LearningOS-319.0.0-x64-setup.exe /S /D=E:\Learning OS`（退出码 0）。
- 升级结果：
  - `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Learning OS`：`DisplayVersion = 319.0.0`，`InstallLocation = E:\Learning OS`（目录不变）。
  - `E:\Learning OS\learning-os.exe`、`LearningOS.exe` 已替换为新版本。
  - 用户数据目录 `C:\Users\21715\Documents\LearningOS-Data` 未受影响；`%LOCALAPPDATA%\LearningOS\accounts.json` 保留。
- 已重新启动正式版并保持运行：窗口标题 `Learning OS`，监听 5180（网关）/ 5181（数据），无报错。

## 4. Beta 与正式版隔离

### 配置与脚本

- 新增 `src-tauri/tauri.beta.conf.json`：
  - `productName = "Learning OS Beta"`（独立安装目录、快捷方式、卸载项、窗口标题）
  - `identifier = "com.learningos.desktop.beta"`（独立 WebView2 用户数据目录）
  - `build.devUrl = http://localhost:5273`、`beforeDevCommand` 使用 5273 端口（与默认 5173 分开）
  - `plugins.updater.endpoints = ["https://download.example.invalid/beta/latest.json"]`：Beta 永不读取正式版 `latest.json`、不会自动更新到正式版（后续如要发 Beta 更新，再配置真实的 `/beta/latest.json` 并单独上传签名产物）。
  - 其余配置从 `src-tauri/tauri.conf.json` 继承。
- `package.json` 新增脚本：
  - `npm run beta:dev`：`tauri dev --config src-tauri/tauri.beta.conf.json`
  - `npm run beta:build`：`tauri build --config src-tauri/tauri.beta.conf.json`
- Rust `src-tauri/src/lib.rs` 按 identifier 区分运行配置：

| 项 | 正式版（`com.learningos.desktop`） | Beta（`com.learningos.desktop.beta`） |
|---|---|---|
| 默认数据目录 | `Documents\LearningOS-Data` | `Documents\LearningOS-Beta-Data` |
| 配置文件 | `%APPDATA%\LearningOS\config.json` | `%APPDATA%\LearningOS-Beta\config.json` |
| 网关端口 | 5180 | 5190 |
| 数据服务端口 | 5181 | 5191 |
| 全局快捷键 | `Ctrl+Shift+J` | `Ctrl+Shift+Alt+J` |
| 网关账号目录 | `%LOCALAPPDATA%\LearningOS` | `%LOCALAPPDATA%\LearningOS-Beta`（通过环境变量 `LO_ACCOUNT_DIR`） |
| 安装目录 | `E:\Learning OS` | `%LOCALAPPDATA%\Learning OS Beta` |

- `launcher/Gateway.cs`：非测试构建支持 `LO_ACCOUNT_DIR` 环境变量覆盖 `accounts.json` 所在目录；未设置时仍为原来的 `%LOCALAPPDATA%\LearningOS\accounts.json`。已用 `launcher/build.ps1` 重新编译 `launcher/LearningOS.exe`（261,120 字节），并随两个安装包一起分发。
- 正式版更新地址仍为 R2 `latest.json`；Beta 的更新地址为占位 `/beta/latest.json`，不参与正式版自动更新。

### 本机安装与共存实测

- 构建 Beta：`npx tauri build --config src-tauri/tauri.beta.conf.json` → `Learning OS Beta_319.0.0_x64-setup.exe`（113.96 MiB），安装到 `C:\Users\21715\AppData\Local\Learning OS Beta`。
- 两个卸载注册项并存：
  - `Learning OS` → `E:\Learning OS`，`319.0.0`
  - `Learning OS Beta` → `C:\Users\21715\AppData\Local\Learning OS Beta`，`319.0.0`
- 同时启动两套应用的实测结果：
  - 进程：正式版 `E:\Learning OS\learning-os.exe`（窗口标题 `Learning OS`）；Beta `...\Learning OS Beta\learning-os.exe`（窗口标题 `Learning OS Beta`）。
  - 端口：正式版 5180/5181；Beta 5190/5191，互不冲突。
  - WebView 数据目录：`%LOCALAPPDATA%\com.learningos.desktop` 与 `%LOCALAPPDATA%\com.learningos.desktop.beta` 分离。
  - 数据目录：`Documents\LearningOS-Data` 与 `Documents\LearningOS-Beta-Data` 分离（Beta 启动时自动创建自己的目录）。
  - Beta 数据服务命令行确认：`...\Learning OS Beta\server\index.mjs --data C:\Users\21715\Documents\LearningOS-Beta-Data --port 5191`。
- 关闭 Beta 后：5190/5191 释放，正式版仍在 5180/5181 运行，状态与数据不受影响。Beta 现已关闭，正式版保持运行。

## 5. 以后的开发/发布约定

- **日常开发与自测**：用 `npm run beta:dev`（Tauri 开发模式，Beta 标识、5273 开发端口、5190/5191、独立数据目录），或 `npm run beta:build` 后安装 `Learning OS Beta_319.0.0_x64-setup.exe`；只影响 `Learning OS Beta`，不会读写/覆盖/抢占正式版 `E:\Learning OS` 的端口、数据、配置、账号、快捷键或更新通道。
- **发布正式版**：先修改 `src-tauri/tauri.conf.json`（及 `Cargo.toml`/`package.json`）版本号 → 用正式私钥执行 `npx tauri build --config src-tauri/tauri.release.conf.json` → 运行 `node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --notes "..."` → 上传 `release/desktop/` 的安装包、`.sig`、`latest.json` 到 R2 `learningos-release`（更新 `releases/...` + 根 `latest.json`），并同步 `/etc/learningos/releases.json` 与官网更新日志。
- 不要在发布正式版时使用 `npm run beta:build`；也不要用普通 `tauri build` 覆盖正式版产物（`tauri.release.conf.json` 才会生成 `.sig` 更新产物）。
- 未改变正式版用户的数据位置和默认行为（仍是 `Documents\LearningOS-Data`、5180/5181、`Ctrl+Shift+J`、`%LOCALAPPDATA%\LearningOS\accounts.json`）。

## 6. 命令与检查结果

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 95 passed (95)`，`Tests 821 passed (821)`
- `npx tauri build --config src-tauri/tauri.release.conf.json`：成功，产出 NSIS + `.sig`（signing 使用正式私钥，未泄露私钥）
- `npx tauri build --config src-tauri/tauri.beta.conf.json`：成功，产出 `Learning OS Beta_319.0.0_x64-setup.exe`
- 官网 `npm run website:build`：成功并已部署（changelog 319.0.0）

## 7. 已知问题 / 提醒

- 安装包仍**未做 Windows Authenticode 代码签名**（本次签名是 Tauri 自动更新签名，不是 SmartScreen 的代码签名证书）；首次运行可能仍有 SmartScreen 提示。
- 签名私钥无口令，依赖 `C:\Users\21715\.learningos-keys\` 的 Windows ACL 保护；请用户自行做好离线备份，不要上传仓库或发给他人。
- 本机已安装 Beta 供以后开发/自测使用；如不再需要，可从 Windows「应用」中卸载 `Learning OS Beta`，不会影响正式版。
- `npm run beta:dev` 的 Vite 端口使用 5273，默认 `npm run dev` 仍为 5173；如同时在 5273 有其他服务占用需先释放。
- 官网本地 `npm run website:dev` 使用生产下载地址 `https://learningos2026.xyz/desktop` 时，因生产清单接口未加 CORS 头，本地预览下载页会显示读取失败；正式部署在 `learningos2026.xyz` 时同源正常（该状态此前已记录）。
- 旧的部署报告 `docs/reports/deploy-DeepSeek.md` 中关于 0.1.0 未签名上传的记录已被本次发布取代；R2 上旧 0.1.0 文件已删除。
