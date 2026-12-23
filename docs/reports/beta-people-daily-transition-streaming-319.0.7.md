# Learning OS Beta 319.0.7 打包与安装记录（2026-12-23，精选日报 / 页面过渡 / 流式输出）

## 一、交付

- 基线：当前工作树未提交改动（人民日报精选板块、页面切换柔和过渡、Ice 真实流式输出）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：10.33 秒。
  - Rust release 编译：1m 13s。
  - NSIS 打包成功：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe`（185,070,201 字节，176.50 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,070,201 字节
  - SHA-256：`E2556F8967BB3E6AD38A5C9446E9AC711116DD42DE6A563C42286CFE1357050E`
  - 同名 `.sha256` 已更新；Tauri 更新签名已用仓库外私钥重新生成（仅把私钥路径传给 `tauri signer sign`，未读取或输出私钥内容），`.sig` 452 字节。
- 构建日志：`docs/reports/beta-people-daily-transition-streaming-319.0.7/build.log`。
- 前端构建产物 `dist/assets/bookshelf-BjIOtuCq.js` 包含本轮新增文案「精选要闻 / 只抓取要闻」，确认打包内容来自本轮代码。

## 二、安装与启动

- 安装前只停止 Beta 进程（`learning-os.exe` PID 38804、`LearningOS.exe` PID 24908、`node.exe` PID 43044，均由 `C:\Users\21715\AppData\Local\Learning OS Beta` 启动）；正式版 `E:\Learning OS` 的 `learning-os.exe`（PID 6476）与 `LearningOS.exe`（PID 17308）保持运行。
- 静默覆盖安装：`LearningOS-Beta-319.0.7-x64-setup.exe /S`，退出码 0。
- 安装目录：`C:\Users\21715\AppData\Local\Learning OS Beta`
  - 安装后的 `learning-os.exe`：171,723,776 字节，2026-12-23 12:28:50，FileVersion / ProductVersion `319.0.7`，ProductName `Learning OS Beta`。
- 启动安装后的 Beta：主窗口进程 `learning-os.exe`（PID 26256）响应正常，窗口标题 `Ice`；独立安装目录内 `LearningOS.exe`（PID 27308）正常运行。
- 健康检查：`GET http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`。
- 正式版 `E:\Learning OS` 的进程、端口与数据未触碰。

## 三、说明

- 本轮 Beta 版本号沿用 `319.0.7`，覆盖旧 Beta 安装与发布目录同名安装包；更新签名与 `.sha256` 已同步刷新。
- 未执行 git 提交/推送；工作树仍未提交。
- 未发布到 R2 / CNB / GitHub / 官网；仅完成本地打包、发布目录同步与 Beta 安装启动。
