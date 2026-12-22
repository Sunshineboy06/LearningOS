# Learning OS Beta 319.0.7 打包与隔离测试报告（背单词沉浸版，2026-12-23）

## 一、本次完成内容

- 基于当前工作树重新打包 Beta，包含本轮「背单词两级结构 + 全屏沉浸背诵」改动：
  - 背单词主页面只保留词书、进度、统计、每日新词设置与卡片/列表入口；
  - 卡片背诵和列表背诵进入独立全屏沉浸层，隐藏侧栏、书卡和设置项；
  - 沉浸层顶部仅保留退出、标题/词书、进度与剩余词数、卡片/列表切换；
  - 支持 Esc 退出、学新词/今日复习卡片快捷键（Space、1–4）、队列完成自动退出；
  - 列表背诵使用整页宽度的英文/中文两列表格；
  - 隐藏沉浸层灰色滚动条（仍可滚动），修复 `TransitionPanel` 残留 transform 与沉浸层背景变量。
- 构建方式：`npm run beta:build`（`tauri build --config src-tauri/tauri.beta.conf.json`）。
- 版本与标识保持：`Learning OS Beta`，`319.0.7`，`com.learningos.desktop.beta`。

## 二、Beta 产物

- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,020,528 字节（176.45 MiB）
  - SHA-256：`CD85B3E8CFDE79719C6C6BE6A2B9BB5EE4A0AD2F7E250F2EA87746FD16272348`
  - 同名 `.sha256` 已更新；上一份 319.0.7 产物及哈希 `177AF651...` 已被本次覆盖。
- 安装包已与 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe` 同步并校验一致。
- 未执行代码签名、未上传更新或发布到外部服务。

## 三、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run beta:build` | 退出码 0；Vite beta 构建 9.03s；Rust release 编译 1m04s；生成 `Learning OS Beta_319.0.7_x64-setup.exe` |
| `npm run check` | 退出码 0；1658 files，0 errors / 0 warnings |
| `npm test -- --maxWorkers=2 --minWorkers=1` | 退出码 0；232 个测试文件、2066 项测试全部通过，127.05s |
| 定向测试（列表/学新词/复习） | 3 个文件、20 项全部通过 |
| `npm run build` | 退出码 0；Vite 生产构建 7.93s（仅既有 chunk / pronunciada 提示） |
| `node scripts/release-desktop.mjs --scan-only --scan-dir dist` | 扫描 540 个文件，命中 0 |
| 隔离桌面测试（新版 release 可执行文件） | 双窗口、最小化、桌宠唤起/关闭浮窗、隐藏桌宠、主窗口退出、重启保持隐藏全部通过；健康接口 200 |
| 生产 Beta 沉浸流程实测（无头 Chrome + Vite preview 5198） | 主页面仅显示 2 个沉浸入口；列表/卡片全屏覆盖 1280×900 与 375×812；正文滚动锁定且滚动条宽度 0；列表 10 行、揭开后出现 4 个评分按钮；Esc 退出恢复主页面；无未捕获异常 |

说明：默认并发全量测试时曾出现既有测试的时序波动（`data-migration`、`today-first-run`、`TodayView` 等待超时），单独重跑或降低并发后均通过；本次报告采用稳定并发下的全量通过结果。相关测试代码不在本轮改动范围内。

## 四、隔离桌面测试详情

- 环境：临时 `%TEMP%\lo-prerelease-desktop-*` 作为 `APPDATA`、`LOCALAPPDATA`、`USERPROFILE`、`WEBVIEW2_USER_DATA_FOLDER` 与数据目录；应用端口 `5291`，网关端口 `5290`；只操作测试进程窗口。
- 结果：
  - 启动后主窗口 `Learning OS Beta` 与桌宠 `Ice` 可见，`Ice 快捷对话` 已创建但隐藏；`GET http://127.0.0.1:5291/api/v1/health` 返回 200，仅监听 `5290/5291`。
  - 最小化主窗口后桌宠保持可见。
  - UI Automation 点击桌宠唤起浮窗；点击浮窗关闭按钮后浮窗隐藏、主窗口继续运行。
  - 关闭桌宠后桌宠隐藏、主窗口存活；关闭主窗口后应用退出，`5290/5291` 监听释放；同一配置重启后主窗口可见、桌宠保持隐藏。
  - 测试结束无残留监听进程；测试前系统未运行 Learning OS 正式版或 Beta 进程。

## 五、生产 Beta 沉浸流程实测

测试对象为本次 `npm run beta:build` 生成的 `dist` 与 `src-tauri/target/release/learning-os.exe`：

- 主页面入口：仅 2 个 `.launcher-mode`，不渲染卡片、列表或沉浸层。
- 列表背诵：沉浸层边界 `0,0,1280,900` 与视口一致；`body` 滚动锁定；`.imm-body` 滚动条占用宽度 `0` 且 `scrollHeight > clientHeight`（可滚动）；10 行两列表格正常渲染；揭开首行后出现 1 个展开行与 4 个评分按钮。
- 卡片背诵：沉浸层内切换卡片成功，显示当前词 `online`，层仍覆盖全屏。
- 移动端：375×812 下沉浸层边界与视口一致，页面横向溢出为 0，顶栏高度约 89.6px。
- 退出：Esc 退出沉浸层并返回主页面入口，`body.style.overflow` 恢复为空。
- 全程 `exceptions: 0`。

## 六、未做与限制

- 未在用户正在运行的 Beta 上覆盖安装新包；本次用户机器测试前无 Learning OS 进程运行，隔离桌面测试直接使用新构建的 release 可执行文件。
- 未在 Beta 中发起真实模型请求；本轮改动为前端交互与样式，全量测试与生产包浏览器实测已覆盖。
- 未创建或修改 git 提交；当前改动仍保留在工作树中。
- 未执行代码签名、更新器发布或云上传。

## 七、请求

无。

## 八、安装与启动结果（2026-12-23）

- 静默安装 `LearningOS-Beta-319.0.7-x64-setup.exe /S`：退出码 0。
- 安装目录 `%LOCALAPPDATA%\Learning OS Beta` 中 `learning-os.exe` 已更新为 2026-12-23 1:24:20 构建，版本 `319.0.7`，大小 171,675,648 字节。
- 启动安装后的 `learning-os.exe`：PID `41528`，程序响应正常；主窗口 `Learning OS Beta` 可见，桌宠 `Ice` 可见，`Ice 快捷对话` 已创建但隐藏。
- 本地数据服务 `http://127.0.0.1:5191/api/v1/health` 返回 200；网关端口 `5190` 监听正常。