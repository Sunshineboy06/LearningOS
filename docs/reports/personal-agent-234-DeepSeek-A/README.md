# Personal Agent 第二至第四阶段 · DeepSeek A 证据与复现说明

本目录保存窗口 A（课堂、备考、伴学体验、内置浏览器学生界面、跨模块结果与 D1）的隔离环境证据与可复现脚本。全部使用合成数据、本机模拟模型、隔离无头 Chromium；未使用真实模型、真实学习库、真实密钥或签名材料；未提交/推送/暂存 Git。

## 环境与端口

- 基线：`HEAD = 8fe2fd8`（详见 `head.txt`、`git-status-baseline.txt`、`git-diff-stat-baseline.txt`）。
- Vite：`127.0.0.1:5530`（`--mode development --strictPort`）；`LO_DATA_PORT=5538`、`LO_GATEWAY_PORT=5539` 指向关闭端口。
- 模拟模型：`127.0.0.1:5531`（`scripts/fake-ai.mjs`，默认日志 `%TEMP%\lo-agent-deepseek-a234\fake-ai-requests.jsonl`）。
- CDP：`127.0.0.1:5532`，无头 Chromium `%LOCALAPPDATA%\ms-playwright\chromium-1248\chrome-win64\chrome.exe`，profile `%TEMP%\lo-agent-deepseek-a234\profile`。
- 临时目录：`%TEMP%\lo-agent-deepseek-a234\`；未修改其他窗口目录、旧报告/旧脚本或旧证据。

## 启动与复现（Windows，仓库根目录）

```powershell
# 1) 隔离 Vite
$env:LO_DATA_PORT='5538'; $env:LO_GATEWAY_PORT='5539'
node node_modules/vite/bin/vite.js --port 5530 --strictPort --host 127.0.0.1 --mode development

# 2) 模拟模型（可配置端口/日志）
node docs/reports/personal-agent-234-DeepSeek-A/scripts/fake-ai.mjs

# 3) 无头 Chromium
& "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" `
  --headless=new --remote-debugging-port=5532 `
  --user-data-dir="$env:TEMP\lo-agent-deepseek-a234\profile" `
  --no-first-run --no-default-browser-check --disable-gpu about:blank

# 4) 第二至第四阶段学生路径走查（P01-P09 + D1）
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-p234.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-d1.mjs

# 5) 旧回归走查（副本仅改端口/日志/profile 路径，断言未改）
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk1-lesson.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk2-exam.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk3-scale.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk4-errors.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk5-rework.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk6-intent.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk7-context.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk8-scope.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk9-authz-r4.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk9-r4-scope.mjs
node docs/reports/personal-agent-234-DeepSeek-A/scripts/walk9-r5-compare.mjs

# 6) 三条仓库命令（隔离构建目录避免与其他窗口冲突）
npm run check
npm test
npm run build -- --outDir dist-deepseek-a
```

## 内容

- `final-check.log` / `final-test.log` / `final-build.log` / `final-exit.txt`：最终代码上的三条命令真实输出（exit 0）。
- `baseline-check.log` / `baseline-test.log` / `baseline-build.log` / `baseline-exit.txt`：任务开始时基线。
- `results-p234.json` + `walk-p234.log` + `P123-*.png` / `PEXAM-*.png` / `PBROWSER-*.png` / `P7-*.png` / `P9-*.png`：P01–P09 浏览器走查结果与截图（1280×800，部分 1440×900/1152×720）。
- `results-d1.json` + `walk-d1.log` + `D1-*.png`：D1 到期复习入口回归（3 个到期词 + 6 张到期闪卡）。
- `results-walk1..9*.json`、`walk*.log`、`W*.png`、`WA*.png`、`WR5-*.png`：旧 W1–W9、WA1–WA3、WR5 副本复跑证据（328 项）。
- `scripts/`：上述走查脚本、第五轮模拟模型扩展（`fake-ai.mjs`，新增 P01/P04/P07 分支与请求正文布尔字段 `hasWebInjection`、`hasSecretQuery`、`hasNotesSearchSuccess`、`hasCoachSuccess`、`hasPlanSuccess`、`hasWebSuccess`、`hasWebPreview`）及 `_probe-*.mjs` 探查脚本副本。
- `scripts/walk-p234.mjs` 中 P04–P06 使用隔离 **模拟 Tauri 桥**（在 Chromium 页面注入测试用 `window.__TAURI_INTERNALS__`，只响应 `study_browser_call`/`get_desktop_config`，返回合成页面/文件，不访问任何真实网站；不修改产品代码）。普通浏览器降级路径在该注入前单独验证；真实 Tauri/WebView2 由 Codex 开发窗口另行验证。
- `scripts/walk-d1.mjs` 通过公共入口 `lookup`/`saveWord`/`createFlashcard` 与合成夹具验证到期入口。

## 说明

- `results-p234.json` 中 `PEXAM` 组 9/10：唯一失败为 P01 K3 冻结原话「这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。」被核心 outline 授权拒绝（界面未写入，显示未执行）；同一句加「帮我修改考点梳理：」后生成第 2 版并验证差异视图。最小补丁请求见 `docs/requests/personal-agent-234/A-CORE-REQUEST.md`。
- 多课程澄清冻结原话「只保存到数学分析，不要保存到高数。」被核心按全局取消处理（见同请求文档）；走查使用「只保存到数学分析。」验证目标选择与写入通过。
- 模拟模型只按输入脚本化返回合法工具调用，用来验证宿主拦截、真实记录与界面呈现链路，不代表真实模型能力或误判频率。
- 生产构建使用隔离输出（`dist-deepseek-a`）以避免与其他窗口共用 `dist`；日志保留既有 WASM/模块外置/分块告警。
- 结束时停止本窗口启动的 Vite(5530)、fake-AI(5531)、Chromium(5532)，并确认端口无监听。
