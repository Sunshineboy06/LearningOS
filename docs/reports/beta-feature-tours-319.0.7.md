# Beta 打包记录（功能动画导览，319.0.7）

- 日期：2026-12-24
- 提交：`9dd8c74` 新增功能动画导览：更新后主页主动演示与页面首次进入演示
- 命令：`npm run beta:build`（`tauri build --config src-tauri/tauri.beta.conf.json`，PATH 前置 `%USERPROFILE%\.cargo\bin`）
- 结果：退出码 0
  - Vite beta 构建：800 modules transformed，11.38s
  - Rust release 编译：2m 49s
  - NSIS 安装包生成成功

## 产物

- 安装包：`src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe`
  - 大小：190,197,102 字节（181.39 MiB）
  - 时间：2026-12-24 14:53:52
  - SHA-256：`0B4B4C40470E8009784D7DB93666C243C2E3A491399CE95967C3223669E89F76`
- 可执行文件：`src-tauri/target/release/learning-os.exe`
  - 大小：172,589,568 字节
  - 时间：2026-12-24 14:53:53
  - SHA-256：`90D98C8CEF34E5ABE0B78357AFF7F443EDB0DE3D45FEE6DC654334B4AA062D2E`
- 产物核对：`dist/assets/main-D0qFgNTW.js` 包含 `lo.tourProgress.v1`；导览懒加载块 `HowTo-d6GftqVu.js`（48,516 字节）与 `HowTo-CFamYVFo.css`（9,820 字节）已生成。

## 安装与启动验证（2026-12-24）

- 静默安装：`Learning OS Beta_319.0.7_x64-setup.exe /S` 退出码 **0**。
- 安装目录：`%LOCALAPPDATA%\Learning OS Beta`；`learning-os.exe` 大小 172,589,568 字节，文件/产品版本均为 `319.0.7`，卸载注册表项 `DisplayName = Learning OS Beta`、`DisplayVersion = 319.0.7`。
- 隔离启动（临时 `APPDATA` / `LOCALAPPDATA` / `USERPROFILE` / `WEBVIEW2_USER_DATA_FOLDER`，数据端口 5291、网关端口 5290，窗口移至屏幕外、桌宠隐藏）：
  - 主进程、`LearningOS.exe`、`node.exe` 与 WebView2 子进程正常启动；窗口标题 `Learning OS Beta`，进程响应正常。
  - `GET http://127.0.0.1:5291/api/v1/health` → `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`；`GET http://127.0.0.1:5290/gw/health` → `200`。
  - 首次启动显示更新说明；UI Automation 点击「知道了」后自动出现「更新后的第一站 · 主页特色与全局功能」主页导览（1 / 10，自动演示中）；点击「跳过」后导览关闭。首页可见新增的「重播功能动画导览」按钮。
  - 关闭主窗口后进程退出、5290/5291 监听释放；用同一临时配置重启后，不再弹出更新说明和主页导览，首页与「重播功能动画导览」入口正常。
- 验证后已停止本次隔离测试进程并清理临时目录；测试结束本机 5290/5291 无残留监听。

## 未做 / 说明

- 未在正式版安装目录或正式发布通道执行任何操作。
- 工作区源码无未提交改动（其他会话未跟踪的文档/报告文件未纳入构建改动）。
- 打包产物大小较旧记录增大（含近期语音/词典等资源变更），构建过程仅有既有的 wasm、动态导入和大 chunk 提示，无错误。
