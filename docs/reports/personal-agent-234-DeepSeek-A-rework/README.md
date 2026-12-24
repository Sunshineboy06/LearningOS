# DeepSeek A 返工轮证据目录 · 2026-12-21

对应报告：[personal-agent-234-DeepSeek-A-rework.md](../personal-agent-234-DeepSeek-A-rework.md)。本目录保存返工最终代码上的命令日志、走查结果与新增用例截图；走查脚本与原始运行环境仍在 `docs/reports/personal-agent-234-DeepSeek-A/scripts/`（隔离端口 5530 Vite / 5531 模拟模型 / 5532 CDP Chromium；`LO_DATA_PORT=5538`、`LO_GATEWAY_PORT=5539` 指向关闭端口；临时目录 `%TEMP%\lo-agent-deepseek-a234-rw`，默认 fake-AI 日志目录 `%TEMP%\lo-agent-deepseek-a234`）。

## 文件

- `final-check.log`：`npm run check` → 0 errors / 0 warnings。
- `final-test.log`：`npm test` → 177 文件 / 1393 项全部通过（57.24s）。
- `final-build.log`：`npm run build -- --outDir "%TEMP%\lo-agent-deepseek-a234-rw\dist-build"` → 629 modules，23.57s，退出码 0（构建输出在系统临时目录，不在仓库根目录）。
- `final-exit.txt`：`check=0 test=0 build=0`。
- `results-p234.json` + `final-walk-p234.log`：P01–P09 最终走查 **74/74**（P123 9/9、PEXAM 13/13、PBROWSER 23/23、P7 11/11、P7TURN2 5/5、P4PLAN 7/7、P9 6/6）。
- `results-d1.json` + `final-walk-d1.log`：D1 最终走查 **18/18**（无已选词书 11/11 + 已选词书且同时存在 3 到期词与 6 闪卡的双路径 7/7）。
- `final-walks-old.log` + `results-walk1..9*.json`：旧 W1–W9/WA1–WA3/WR5 最终复跑 **328/328**（各脚本退出码 0；逐脚本日志 `walk*.log` 与截图在 `docs/reports/personal-agent-234-DeepSeek-A/`）。
- 新增用例截图：
  - `PEXAM-10-e4-layout-diff.png`：E4 冻结原话四栏版式第 3 版与「对比上一版」差异视图。
  - `P7TURN2-22..25-*.png`：跨轮 search_notes → 英语 Coach 结果卡/进入/返回。
  - `P4PLAN-26..29-*.png`：任务创建→改期周五（结果卡/计划页）→取消周五（结果卡/空计划页）。
  - `D1BOOK-29..32-*.png`：已选词书 + 到期词 + 闪卡今晚/复习/书架双路径。
  - `P9-22-zoom-formula.png`：修复后伴学输入框上方提示语完整换行。
- F7 诊断证据：`narrow-logo-overlap-repro-819x614@125.png`（滚动后 Logo 与首卡词头重叠复现）、`narrow-logo-top-819x614@125.png`（scrollY=0 无重叠）、`hint-wrap-1280.png`、`hint-wrap-819x614@125.png`、`_probe-narrow.mjs`、`_probe-hint.mjs`。

## 复跑概要

```powershell
# 1) 隔离 Vite + 模拟模型 + 无头 Chromium（端口 5530/5531/5532）
node node_modules/vite/bin/vite.js --port 5530 --strictPort --host 127.0.0.1 --mode development
node docs/reports/personal-agent-234-DeepSeek-A/scripts/fake-ai.mjs
# Chromium 见 personal-agent-234-DeepSeek-A/README.md 的完整命令
# 2) 最终走查
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-p234.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-d1.mjs
# 3) 旧回归：walk1-lesson..walk9-r5-compare（11 个脚本）
# 4) 命令与临时目录构建
npm run check; npm test
npm run build -- --outDir "%TEMP%\lo-agent-deepseek-a234-rw\dist-build"
```

## 说明

- 全程隔离合成数据库与模拟模型；未使用真实模型、真实密钥、个人学习库或真实网站；未修改 `src/lib/**`、`src/App.svelte`、`src-tauri/**`、词典产物或验收脚本；未执行任何 Git 写命令。
- P04–P06 受控浏览仍使用 `walk-p234.mjs` 中测试专用模拟 Tauri 桥（真实 Tauri 桌面壳由 Codex 窗口/独立验收复测，不在本窗口范围）。
- 取消任务结果卡在当前完成回合可见（核心取消工具返回 `persisted:false`，界面用完成后实时事件保留）；重载历史后取消卡不会随消息恢复，已记录在报告与 `A-CORE-REQUEST.md` 第 5 节。
- 1024px@125% 悬浮 Logo 遮挡属共用 `App.svelte` 窄屏吸顶布局；最小补丁已登记在 `UI-HANDOFF.md` 第 6 节，本窗口未改该文件。
