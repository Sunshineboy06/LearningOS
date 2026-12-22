# 协调者 · Beta 版打包与冒烟测试（Ice 桌面两窗口）

日期：2026-12-22。基于提交 `1f12894`（Ice 桌面两窗口、桌宠浮窗与聊天桥接）。

## 产物

- 构建命令：`npm run beta:build`（退出码 0；Vite beta 构建 8.39s，Rust release 编译 1m05s）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,017,715 字节（176.45 MiB）
  - SHA-256：`A9E26717EDECB2B126E36F3D1FA3F52F167E7070F4D2BD9C0C589212C56B2DB2`
  - `.sha256` 已同步更新；`dist` 密钥扫描：540 个文件，命中 0。
- 安装包版本信息：FileVersion/ProductVersion `319.0.7`，ProductName `Learning OS Beta`。

## 隔离测试（未触碰用户正在运行的 Beta）

用户原有 Beta 进程 PID `28228`（`%LOCALAPPDATA%\Learning OS Beta\learning-os.exe`，端口 `5190/5191`，
数据目录 `Documents\LearningOS-Beta-Data`）全程保持运行，未关闭、未覆盖安装、未读写其数据。

测试使用 `src-tauri/target/release/learning-os.exe`（本次构建产物），并设置：
临时 `APPDATA`/`LOCALAPPDATA`/`USERPROFILE`/`WEBVIEW2_USER_DATA_FOLDER`，
临时 `config.json` 数据目录与端口 `5291`，`LO_GATEWAY_PORT=5290`；
全局快捷键注册因被现有 Beta 占用而失败（未抢占）。

验证结果：

| 验证 | 结果 |
| --- | --- |
| 隔离启动 | `GET http://127.0.0.1:5291/api/v1/health` 返回 200；子进程监听 `5290/5291`，未使用 `5190/5191` |
| 初始窗口 | 主窗口 `Learning OS Beta` 可见；桌宠 `Ice` 可见；浮窗 `Ice 快捷对话` 隐藏 |
| 最小化主窗口 | 主窗口最小化后桌宠仍可见 |
| 关闭桌宠窗口 | 桌宠隐藏；`ice-desk.json` 写入 `"hidden": true`；主窗口保持运行 |
| 重启隔离实例 | 主窗口可见；桌宠按持久化偏好保持隐藏；浮窗隐藏 |
| 关闭主窗口 | 应用退出；`5290/5291` 监听及子进程正常清理 |
| 桌宠点击打开浮窗（UI Automation） | 触发桌宠按钮后浮窗变为可见，显示欢迎页「嗨，我是 Ice」，位置在桌宠左侧并受屏幕约束 |
| 浮窗关闭按钮（UI Automation） | 点击「关闭 Ice 快捷对话」后浮窗隐藏，主窗口仍运行 |
| 清理 | 测试结束无残留 `5290/5291` 进程；用户原有 Beta PID `28228` 仍在运行 |

说明：早期一次通过窗口消息 `PostMessage` 模拟点击未触发 WebView 内部点击，改用定向到隔离窗口的
UI Automation 后验证通过；全程未移动系统光标、未写入剪贴板。

## 未测 / 限制

- 未在安装后的 `%LOCALAPPDATA%\Learning OS Beta` 覆盖安装（避免影响正在运行的 Beta）；
  安装包仅完成构建、归档、校验和隔离运行测试。
- 未在隔离实例中配置 AI 端点，未实测真实问答、权限确认卡与停止/重试的端到端链路。
- 未执行代码签名与上传更新；未创建新的 git 提交（本轮无代码改动）。