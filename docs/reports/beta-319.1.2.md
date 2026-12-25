# Learning OS Beta 319.1.2 打包记录（2026-12-25）

## 交付

- 版本号同步位置：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/components/settings/releaseNotes.ts`（319.1.2 更新说明）、`AboutCard.test.ts`、`UpdateNotes.test.ts`、`website/changelog/index.html`。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：**`319.1.2`**。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：22.89 秒。
  - Rust release 编译：3m 33s。
  - NSIS 打包：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.1.2_x64-setup.exe`（181.53 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.1.2-x64-setup.exe`
  - 大小：**190,345,216 字节**（181.53 MiB）
  - SHA-256：**`925bd6b5838376bffd9090c5f3b5cb8a5d0848dc9cb223169f4ce4be4d787056`**（`.sha256` 已同步）
  - FileVersion / ProductVersion：`319.1.2`，ProductName：`Learning OS Beta`
  - Tauri 更新签名：`.sig`（452 字节，SHA-256 `77d61f263d4a2bc8d661db42ae2acf7089ef5c7373671d9b70ab3befdc9e346c`），trusted comment 含 `version:319.1.2`；私钥只传路径，未读取或输出内容。
- 构建日志：`docs/reports/beta-319.1.2/build.log`（本地留档，不提交）。

## 本机 Beta 更新

- 静默覆盖安装 `release/desktop/beta/LearningOS-Beta-319.1.2-x64-setup.exe /S`，退出码 0。
- 注册表：`Learning OS Beta` 版本 `319.1.2`，安装位置 `C:\Users\21715\AppData\Local\Learning OS Beta`。
- `learning-os.exe` 文件版本 `319.1.2`；安装前未运行 Beta 进程。
- 正式版 `E:\Learning OS`（319.1.1）及其进程、Dev 进程均未触碰。

## 检查结果

- `npm run check`：1783 files，**0 errors / 0 warnings**。
- 定向测试：14 个文件 113 项全部通过；更新说明 2 个文件 4 项通过。
- 全量 `npm test`（`--maxWorkers=2 --minWorkers=1`）：**296 个测试文件 2609 项全部通过**。
- `npm run build`：成功（18.70s，仅既有大 chunk 提示）。
- `npm run website:build`：成功（380ms）。
- `npm run beta:build`：退出码 0。

## 未做 / 说明

- 未上传 Beta 安装包到公开下载渠道；Beta 目录仅保留本地归档。
- 未做 Windows Authenticode 代码签名；上述签名为 Tauri 更新签名。
