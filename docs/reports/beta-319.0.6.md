# Learning OS Beta 319.0.6 打包记录（2026-12-22）

## 一、交付

- 基线：`d43f7ab` + 当前工作树未提交改动（含本轮考点梳理乱码、Ice 修订、双对话框互斥、AI 工作收起悬浮球、全局返回优化、单词页过渡）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.6`。
- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.6-x64-setup.exe`（180,364,653 字节，172.01 MiB）。
- SHA-256：`A61373CA802A34FDAFCD6B3DD5E13411C9A8720362BEF98420D479C14750E745`（同名 `.sha256` 已写入）。
- 已静默覆盖安装到隔离目录 `%LOCALAPPDATA%\Learning OS Beta`（退出码 0），安装目录 `learning-os.exe` 版本 `319.0.6`，启动后窗口标题 `Learning OS Beta` 且进程响应；`GET http://127.0.0.1:5191/api/v1/health` 返回 200。正式版 `E:\Learning OS` 未触碰。

## 二、与上一个 Beta（319.0.5）的主要不同

| 领域 | 本次变化 |
| --- | --- |
| 考点梳理 | `exam.generate_outline` 支持 `instruction`，可按用户要求基于当前版本修复乱码、重排版式或改写并另存新版；资料、笔记与编辑底稿送入模型前会清洗乱码；修订提示明确禁止照抄原始乱码；本地可修复结果不再多余二次复核。 |
| Ice 权限与能力 | 放宽 Ice 沙箱内执行提示，减少过度推辞；legacy 考点梳理授权支持「修复排版乱码」「重新排版」「编码/格式/版式」等请求。 |
| 乱码识别 | 技术类中文不再因低频汉字比例偏低被误判；支持混合文本逐行修复 Latin-1 形式的 GBK 乱码段。 |
| 双对话框 | 页面对话框与根级悬浮对话框互斥；打开一方自动收起另一方，修复按 F5 后两个对话框同时出现的问题。 |
| AI 跳转收起 | AI 执行页面操作时两个聊天面板都收起，仅保留悬浮球；步骤结束后不再自动重开聊天面板。 |
| 全局返回 | 今天、课程、阅读、英语、备考列表、足迹顶层、设置等顶层页面显示 logo，不再显示返回；下钻页显示返回并按父页或来源智能回退。 |
| 单词页 | 恢复页面切换过渡动效。 |

## 三、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0；1637 files，**0 errors / 0 warnings**。 |
| 设置定向测试 | `AboutCard.test.ts`：1 文件 3/3 通过。 |
| 全量测试 | `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1`：**225 文件 2023/2023**，147.56 秒，退出码 0。 |
| 生产构建 | `npm run build`：退出码 0，9.57 秒；仅既有 wasm/外部化/大分块提示。 |
| 密钥扫描 | `node scripts/release-desktop.mjs --scan-only --scan-dir dist`：523 文件，命中 0；beta 构建后复查 524 文件，命中 0。 |
| `npm run beta:build` | 退出码 0；Vite beta 构建 10.62 秒；Rust release 编译 2m47s；生成 `Learning OS Beta_319.0.6_x64-setup.exe`。 |
| 安装与启动 | 静默安装退出码 0；`learning-os.exe` 文件/产品版本 `319.0.6`；窗口标题 `Learning OS Beta`，进程响应；健康接口返回 200。 |

日志：`docs/reports/beta-319.0.6/build.log`。测试 stderr 保留既有样例文章访问 `127.0.0.1:3000` 的 `ECONNREFUSED / EACCES`，不影响断言。

## 四、未做与限制

- 未执行 git 提交/推送；工作树仍包含未提交改动。
- 未做代码签名与发布到 R2/CNB/官网；安装包仅保存在本地 `release/desktop/beta/`。
- 本轮桌面验证为安装、启动、版本与健康接口检查；真实模型下的考点梳理修订体验需在 Beta 内实际操作确认。