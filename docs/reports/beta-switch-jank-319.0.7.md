# Learning OS Beta 319.0.7 打包与安装记录（2026-12-23，修复页面切换卡顿）

## 一、交付

- 基线：当前工作树未提交改动（`src/App.svelte`、`src/styles/app.css`，移除 View Transitions 快照改用轻量淡入）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：8.34 秒。
  - Rust release 编译：1m 06s。
  - NSIS 打包成功：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe`（185,062,483 字节，176.49 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,062,483 字节
  - SHA-256：`6E25F4F58C2F6E5B968576942D77610E4AB9229BC1D763024F754C75F0248049`
  - 同名 `.sha256` 已更新；Tauri 更新签名已用仓库外私钥重新生成（仅把私钥路径传给 `tauri signer sign`，未读取或输出私钥内容），`.sig` 452 字节。
- 构建日志：`docs/reports/beta-switch-jank-319.0.7/build.log`。

## 二、安装与启动

- 安装前只停止 Beta 进程（`learning-os.exe` PID 38352、`LearningOS.exe` PID 31468、`node.exe` PID 24092，均由 `C:\Users\21715\AppData\Local\Learning OS Beta` 启动）；正式版 `E:\Learning OS` 进程保持运行。
- 静默覆盖安装：`LearningOS-Beta-319.0.7-x64-setup.exe /S`，退出码 0。
- 启动安装后的 Beta：主窗口进程 `learning-os.exe`（PID 25988）响应正常，窗口标题 `Ice`；独立安装目录内 `LearningOS.exe`（PID 17556）正常运行。
- 健康检查：`GET http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`。
- 正式版 `E:\Learning OS` 的进程、端口与数据未触碰。

## 三、说明

- 本轮 Beta 版本号沿用 `319.0.7`，覆盖旧 Beta 安装与发布目录同名安装包；更新签名与 `.sha256` 已同步刷新。
- 未执行 git 提交/推送；未发布到 R2 / CNB / GitHub / 官网。
