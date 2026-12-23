# Learning OS Beta 319.0.7 打包与安装记录（2026-12-23，性能优化与 Ice 大小调节）

## 一、交付

- 基线：提交 `cb93ed1`（优化运行性能并支持调节桌面 Ice 大小）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：8.41 秒。
  - Rust release 编译：1m 14s。
  - NSIS 打包成功：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe`（176.50 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,069,551 字节
  - SHA-256：`C5737115A4E163B9FD30A3F2B1F660FF9D8E351F8F1597CF60FF57C3DAB750B8`
  - 同名 `.sha256` 已更新；Tauri 更新签名已用仓库外私钥重新生成（仅把私钥路径传给 `tauri signer sign`，未读取或输出私钥内容），`.sig` 452 字节。
- 构建日志：`docs/reports/beta-perf-ice-scale-319.0.7/build.log`。

## 二、安装与启动

- 安装前没有 Learning OS 正式版或 Beta 进程在运行。
- 静默覆盖安装由用户在终端执行 `LearningOS-Beta-319.0.7-x64-setup.exe /S`，命令返回成功。
- 安装目录：`C:\Users\21715\AppData\Local\Learning OS Beta`
  - 安装后的 `learning-os.exe`：171,743,232 字节，2026-12-23 14:56:04，FileVersion / ProductVersion `319.0.7`，ProductName `Learning OS Beta`；替换了原先 13:43:44 的 171,723,776 字节旧版本。
- 启动安装后的 Beta：主进程 `learning-os.exe`（PID 3836）运行中；伴随 `LearningOS.exe`（PID 5168）、`node.exe`（PID 23408）正常运行；监听 5190 / 5191。
- 健康检查：`GET http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`。

## 三、说明

- 本轮 Beta 版本号沿用 `319.0.7`，覆盖旧 Beta 安装与发布目录同名安装包；更新签名与 `.sha256` 已同步刷新。
- 未发布到 R2 / CNB / GitHub / 官网；仅完成本地打包、发布目录同步与 Beta 安装启动。