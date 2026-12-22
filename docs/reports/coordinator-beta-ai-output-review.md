# Learning OS Beta 319.0.7 打包与隔离测试报告（2026-12-23）

## 一、本次完成内容

- 基于已提交的 `780f0e8 Review AI outputs and harden LaTeX rendering` 重新打包 Beta。
- 本次包包含：
  - 考点梳理、考试讲义、Ice 对话、英文 Coach、Agent 与知识库建议等 AI 输出在生成完成并审核后再输出；
  - LaTeX/数学公式渲染强化：行内/块级定界符、裸命令、矩阵/对齐/分段函数、扩展命令与异常兜底；
  - 公式审核不通过时尝试本地规范化，仍不通过再调用一次模型修复；结构化 JSON 输出使用本地审核。
- 构建方式：`npm run beta:build`（`tauri build --config src-tauri/tauri.beta.conf.json`）。
- 版本与标识保持不变：`Learning OS Beta`，`319.0.7`，`com.learningos.desktop.beta`。

## 二、Beta 产物

- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,027,415 字节（176.46 MiB）
  - SHA-256：`177AF651B03E806FA54EE96333508821FDC83020DFB33CFDD8BB18AD974A3249`
  - 同名 `.sha256` 已同步更新；此前 319.0.7 产物及哈希 `89E19AD1...` 已被本次新包覆盖。
- 同步后的安装包与 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.7_x64-setup.exe` 哈希一致。
- 未执行代码签名、未上传更新或发布到任何外部服务。

## 三、验证结果

| 验证 | 结果 |
| --- | --- |
| `npm run beta:build` | 退出码 0；Vite beta 构建 8.75s；Rust release 编译 1m13s；生成 `Learning OS Beta_319.0.7_x64-setup.exe` |
| `npm run check` | 退出码 0；1655 files，0 errors / 0 warnings |
| `npm test` | 退出码 0；231 个测试文件全部通过，2062 项测试全部通过，36.98s |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 库测试 5 passed / 0 failed；主程序 0 项；文档测试 0 项 |
| `npm run build` | 退出码 0；Vite 生产构建 8.70s；仅既有 `pronunciada-module.wasm` 运行时解析提示与 chunk 超过 400kB 提示 |
| `node scripts/release-desktop.mjs --scan-only --scan-dir dist` | 扫描 539 个文件，命中 0 |
| 隔离桌面测试（新版 release 可执行文件） | 主窗口/桌宠/浮窗、最小化、唤起浮窗、关闭浮窗、隐藏桌宠、主窗口退出、重启保持隐藏全部通过；数据服务健康接口 200 |
| 生产构建公式渲染冒烟（无头 Chrome + Vite preview 5197） | 笔记编辑器实时预览生成 6 个数学节点，0 个 `merror`，0 个原始 LaTeX 命令，异常 0 |

说明：首次将 `npm test` 与 `npm run check`、`cargo test` 并行执行时曾出现一次退出码 1；随后单独重跑 `npm test`（以及 `--reporter=dot` 方式）均全量通过 231 文件 / 2062 项测试，未复现功能失败。

## 四、隔离桌面测试详情

隔离环境：

- 临时 `%TEMP%\lo-prerelease-desktop-*` 作为 `APPDATA`、`LOCALAPPDATA`、`USERPROFILE`、`WEBVIEW2_USER_DATA_FOLDER` 和数据目录；
- 应用数据端口 `5291`，网关端口 `5290`；
- 只枚举和操作测试进程窗口，使用 UI Automation 点击测试窗口内按钮，未使用全局鼠标/键盘/剪贴板；
- 未占用用户运行中的 `5190/5191` 端口，未触碰用户原有 Beta 和正式版。

结果：

| 检查 | 结果 |
| --- | --- |
| 隔离启动与数据服务 | `GET http://127.0.0.1:5291/api/v1/health` 返回 200；仅监听 `5290/5291` |
| 初始窗口 | 主窗口 `Learning OS Beta` 可见；桌宠 `Ice` 可见；浮窗 `Ice 快捷对话` 已创建但隐藏 |
| 最小化主窗口 | 主窗口最小化后桌宠仍可见 |
| 桌宠唤起浮窗 | 点击「Ice 桌宠，点击唤起对话窗口」后浮窗可见 |
| 关闭浮窗 | 点击「关闭 Ice 快捷对话」后浮窗隐藏，主窗口继续运行 |
| 关闭桌宠窗口 | 桌宠隐藏且主窗口继续运行 |
| 关闭主窗口 | 应用退出，`5290/5291` 监听全部释放 |
| 同一配置重启 | 主窗口可见，桌宠保持隐藏（隐藏偏好持久化） |
| 清理 | 无残留测试进程/端口；用户原有 Beta PID `28228`、`29804` 仍在运行 |

补充：曾尝试通过 WebView2 远程调试端口直接检查已构建桌面窗口中的 DOM 公式节点，但当前 WebView2 159 未开放该调试端口；因此公式渲染 DOM 冒烟改在生产构建的 Vite preview 5197 端口由无头 Chrome 完成，隔离桌面测试仍覆盖窗口生命周期与数据服务健康。

## 五、未做与限制

- 未在用户正在运行的 Beta 上覆盖安装新包，避免影响现有会话；新安装包已构建并更新哈希，隔离桌面复测使用本次构建的 release 可执行文件。
- 未在 Beta 中发起真实模型请求（不触碰用户真实 Key/额度）；AI 输出审核链路由全量单元测试覆盖，公式排版由单元测试和生产构建渲染冒烟覆盖。
- 未执行代码签名、更新器发布、上传云存储或官网发布。
- 未创建或修改 git 提交；当前已跟踪工作树保持干净，仅新增本报告。

## 六、请求

无。
