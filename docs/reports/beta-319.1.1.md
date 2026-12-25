# Learning OS Beta 319.1.1 打包记录（2026-12-25）

## 交付

- 说明：319.1.0 仅作为内部 Beta 测试版验证，未上线正式版；本次统一升级为 **319.1.1**，Beta 与正式版同步发布。版本基线包含 `2dd35e2`（2D/3D 图示解析、动态演示与输出校验）与 `5c9b00d`（版本号、README、官网文案与演示更新）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：**`319.1.1`**。
- 版本号同步位置：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/components/settings/releaseNotes.ts`（319.1.1 更新说明）、`AboutCard.test.ts`、`UpdateNotes.test.ts`。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：11.63 秒。
  - Rust release 编译：2m 11s。
  - NSIS 打包：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.1.1_x64-setup.exe`（181.49 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.1.1-x64-setup.exe`
  - 大小：**190,301,816 字节**（181.49 MiB）
  - SHA-256：**`9b5a5be3e10c66ba02691cd079b28746266cbb29ec8e3cdff3b4c423de1ac66b`**（`.sha256` 已同步）
  - FileVersion / ProductVersion：`319.1.1`，ProductName：`Learning OS Beta`
  - Tauri 更新签名：`.sig`（452 字节，SHA-256 `c515ffccf75e8f2320580b1a067f5055dad5e4ba5417e35178cc5e68f0bf820b`），trusted comment 含 `version:319.1.1`；私钥只传路径，未读取或输出内容。
- 构建日志：`docs/reports/beta-319.1.1/build.log`。

## 检查结果

- `npm run check`：1768 files，**0 errors / 0 warnings**。
- 相关定向测试（图示/3D/审核/Ice/更新说明/persistence 等）：详见正式版报告；全部通过。
- `npm run build`：成功（11.42s，仅既有大 chunk 提示）。
- `npm run beta:build`：退出码 0。
- 本轮未安装或启动 Beta 安装包；正式版 319.0.7 与现有数据未触碰。

## 未做 / 说明

- 未上传 Beta 安装包到公开下载渠道；Beta 目录仅保留本地归档。
- 未做 Windows Authenticode 代码签名；上述签名为 Tauri 更新签名。
