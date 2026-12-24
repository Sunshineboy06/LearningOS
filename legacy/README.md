# 历史版本归档（Legacy Archive）

本目录集中存放已淘汰版本的**可回溯源码、设计文档与 Git 历史**，仅作架构演进与历史对照参考；当前运行与开发均以仓库根目录的 `learningosNext`（Svelte 5 + Vite + Node 本地服务 + Tauri v2 桌面壳）为准，当前正式版为 V319.1.1，功能与运行说明见[根目录 README](../README.md)。

## 1. 旧版 LearningOS（Python + React 学习系统）

位置：`legacy/learningos-python/`（整理自原 `D:\learningosdata` 与 `E:\LearningOS`）

- `git-history/learning-os.bundle`：旧版完整 Git 仓库归档，可用以下命令检出全部历史提交：
  ```powershell
  git clone legacy/learningos-python/git-history/learning-os.bundle <目标目录>
  ```
- `src-snapshot.zip`：原 `_project/src/learning-os/` 源码完整快照（已剔除 `venv`、`node_modules`、`dist`、`__pycache__` 等可重建构建/依赖目录，压缩打包存放以避免工具扫描旧版 `vite.config.ts`）。
- `docs/`：旧版项目文档（已剔除 QA 测试数据库与音频大文件）。
- `project-README.md`、`Learning_OS_英语专项模块落地规划.md`：旧版工作区说明与英语专项规划。

> 原 `D:\learningosdata` 中的旧版运行时数据库（`learning_os.db`）、课程附件（`materials/`）、独立工具链（`tools/winlibs`、`tools/antigravity`）、旧备份（`backup-b4-0.1.6`、`E:\LearningOS\learning-os.tar.gz`）及无效桌面快捷方式已按要求清理。

## 2. 旧版 learningosNEXT（英语材料阅读器）

本仓库（`learningosNext`）正是在早期「英语材料阅读器（M1~M6）」基础上原地演进为双主线融合版（V1~V3a），其完整代码与演进记录已直接保存在本仓库中：

- **早期提交**：`git log --reverse`（起点 `fb60e24` 至 `4455e43` 为 M1/M2 阅读器骨架与核心实现）；
- **任务与验收文档**：`docs/BRIEF.md`、`docs/design/`、`docs/tasks/core-M*.md`、`docs/tasks/ui-M*.md`、`docs/reports/`。
