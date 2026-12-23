# Learning OS Beta 319.0.7 打包与安装记录（2026-12-23，Ice 通用页面控制）

## 一、交付

- 基线：当前工作树未提交改动（Ice 阅读状态、边读边问、快捷窗历史与固定尺寸、Ice 通用页面控件发现与 `ui.click` / `ui.fill`）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 构建命令：`npm run beta:build`（退出码 0）。
  - Vite Beta 构建：8.08 秒。
  - Rust release 编译：1m 46s。
  - NSIS 打包成功：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe`（185,064,624 字节，176.49 MiB）。
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,064,624 字节
  - SHA-256：`094C6971F00976F308347675480E117A876B7D64D881184DEF01603AF89D186A`
  - 同名 `.sha256` 已更新；Tauri 更新签名已用仓库外私钥重新生成（仅把私钥路径传给 `tauri signer sign`，未读取或输出私钥内容），`.sig` 452 字节。
- 构建日志：`docs/reports/beta-ice-universal-controls-319.0.7/build.log`。

## 二、安装与启动

- 安装前确认无 Beta 进程；正式版进程 `learning-os.exe`（PID 6476）与 `LearningOS.exe`（PID 17308）保持运行。
- 静默覆盖安装：`LearningOS-Beta-319.0.7-x64-setup.exe /S`，退出码 0。
- 安装目录：`C:\Users\21715\AppData\Local\Learning OS Beta`
  - 安装后的 `learning-os.exe`：171,723,776 字节，2026-12-23 12:06:22，FileVersion / ProductVersion `319.0.7`，ProductName `Learning OS Beta`。
- 启动安装后的 Beta：主窗口进程 `learning-os.exe`（PID 38804）响应正常，窗口标题 `Ice`；独立安装目录内 `LearningOS.exe`、`node.exe` 正常运行。
- 健康检查：`GET http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`。
- 构建出的前端资源中包含本轮新增文案「点击当前页面上的按钮」「操作时会自动滚动」，确认安装包来自本轮代码。
- 正式版 `E:\Learning OS` 的进程、端口与数据未触碰。

## 三、说明

- 本轮 Beta 版本号沿用 `319.0.7`，覆盖旧 Beta 安装与发布目录同名安装包；更新签名与 `.sha256` 已同步刷新。
- 未执行 git 提交/推送；工作树仍未提交。
- 未发布到 R2 / CNB / GitHub / 官网；仅完成本地打包、发布目录同步与 Beta 安装启动。