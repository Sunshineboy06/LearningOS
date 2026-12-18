# Beta 与正式版隔离及后续发布流程（2026-12-18，DeepSeek）

## 现状确认：隔离已完成

此前已实现并实测通过，本轮再次核验仍然生效：

| 项目 | 正式版 `Learning OS` | Beta `Learning OS Beta` |
| --- | --- | --- |
| 配置 | `src-tauri/tauri.conf.json`（productName `Learning OS`，identifier `com.learningos.desktop`） | `src-tauri/tauri.beta.conf.json`（productName `Learning OS Beta`，identifier `com.learningos.desktop.beta`） |
| 本机安装目录 | `E:\Learning OS` | `C:\Users\21715\AppData\Local\Learning OS Beta` |
| 当前版本（2026-12-18） | **319.0.1** | **319.0.1**（本轮已从 319.0.0 同步到当前正式版基础） |
| 窗口标题 | `Learning OS` | `Learning OS Beta` |
| WebView 数据目录 | `%LOCALAPPDATA%\com.learningos.desktop` | `%LOCALAPPDATA%\com.learningos.desktop.beta` |
| 默认数据目录 | `Documents\LearningOS-Data` | `Documents\LearningOS-Beta-Data` |
| 配置文件 | `%APPDATA%\LearningOS\config.json` | `%APPDATA%\LearningOS-Beta\config.json` |
| 本地网关端口 / 数据端口 | 5180 / 5181 | 5190 / 5191 |
| 全局快捷键 | `Ctrl+Shift+J` | `Ctrl+Shift+Alt+J` |
| 网关账号目录 | `%LOCALAPPDATA%\LearningOS\accounts.json` | `%LOCALAPPDATA%\LearningOS-Beta\accounts.json`（`LO_ACCOUNT_DIR`） |
| 自动更新通道 | R2 正式版 `latest.json` | 占位 `download.example.invalid/beta/latest.json`（不读取正式版更新，不自动升级成正式版） |
| 开发端口 | Vite 5173 | Vite 5273 |
| 构建/开发命令 | 正式发布流程 | `npm run beta:dev` / `npm run beta:build` |

相关代码与资源：
- `src-tauri/src/lib.rs`：按 identifier 区分正式/Beta 的数据目录、配置、端口、账号目录和快捷键。
- `launcher/Gateway.cs`：非测试构建支持 `LO_ACCOUNT_DIR` 覆盖 `accounts.json` 目录；默认路径仍是正式版的 `%LOCALAPPDATA%\LearningOS\accounts.json`。
- `src-tauri/tauri.beta.conf.json`：Beta 独立产品名、标识、窗口标题、开发端口 5273 与占位更新地址；其余配置继承 `tauri.conf.json`。
- `package.json`：`beta:dev`、`beta:build` 脚本。

## 本轮验证

1. 正式版本机已是 **319.0.1**，安装目录 `E:\Learning OS`，当前保持运行。
2. 以现有正式版 319.0.1 为基础构建 Beta：`npx tauri build --config src-tauri/tauri.beta.conf.json` → `Learning OS Beta_319.0.1_x64-setup.exe`（113.98 MiB），静默安装只更新 `%LOCALAPPDATA%\Learning OS Beta`。
3. 安装后两个卸载注册项并存：`Learning OS` 319.0.1（`E:\Learning OS`）、`Learning OS Beta` 319.0.1（`%LOCALAPPDATA%\Learning OS Beta`）。
4. 同时启动实测：
   - 正式版进程 `E:\Learning OS\learning-os.exe`（窗口 `Learning OS`），监听 5180/5181；
   - Beta 进程 `...\Learning OS Beta\learning-os.exe`（窗口 `Learning OS Beta`），监听 5190/5191；
   - 两套数据目录、账号目录、配置目录、WebView 目录互不共享。
5. 关闭 Beta 后，5190/5191 释放，正式版仍在 5180/5181 正常运行，正式版文件和设置未被触碰。Beta 测试后已关闭。

## 后续流程（按用户 2026-12-18 要求）

1. **Beta 永远以当前正式版为基础**
   - 每次正式版发布后，先以新的正式版为基线重建一次 Beta（`npx tauri build --config src-tauri/tauri.beta.conf.json` 后只安装 Beta），保证 Beta 的基底 = 最新正式版。
   - 新功能、改动先只在 Beta 上修改和构建/安装：日常用 `npm run beta:dev`，需要独立桌面安装包时用 `npm run beta:build` 并安装 `Learning OS Beta_<版本>_x64-setup.exe`；不得用正式版安装包名/目录测试未验收改动。
2. **人工验收与修错**
   - 改动完成后交给用户在 `Learning OS Beta` 中人工验收。
   - 验收发现的问题继续只在 Beta 上修复、重装、复验；整个过程不覆盖 `E:\Learning OS`、不改正式版数据目录/账号/更新通道。
3. **验收通过后更新正式版**
   - 升版本号（`src-tauri/tauri.conf.json`、`Cargo.toml`、`package.json` 等保持一致）；
   - 用正式签名密钥构建：`npx tauri build --config src-tauri/tauri.release.conf.json`（`TAURI_SIGNING_PRIVATE_KEY=%USERPROFILE%\.learningos-keys\updater.key`）；
   - 生成并上传正式发布文件：`node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --notes "..."`，把 `release/desktop/` 的安装包、`.sig`、`latest.json` 上传到 R2 `learningos-release`，并同步 `/etc/learningos/releases.json` 与官网更新日志；
   - 本机正式版用新安装包就地升级 `E:\Learning OS`；再把 Beta 重建/同步到新的正式版基线。
4. **回滚**
   - 正式版保留上一版安装包/R2 文件；本机 Beta 可随时单独卸载/重装，不影响正式版。

本轮未运行 git 提交类命令，未改动正式版安装与数据；仅更新了本机 Beta 到 319.0.1 并记录本流程。
