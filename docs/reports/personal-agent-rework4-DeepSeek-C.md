# Personal Agent 第四轮回归验证报告（DeepSeek 窗口 C · W5–W7）

> 对应 `docs/requests/personal-agent/REWORK-4.md` 窗口 C。仅复跑 W5–W7 共 117 项，不修改任何产品代码、测试、旧报告/脚本/证据，不执行 `git add/commit/reset/checkout/stash`，不运行 `npm run check` / `npm test` / `npm run build`（由窗口 A 统一执行）。证据保存在 `docs/reports/personal-agent-rework4-DeepSeek/C/`。

## 一、端口与临时目录

| 项目 | C 窗口取值 |
|---|---|
| Vite | `127.0.0.1:5413`（`--mode development`） |
| fake-AI | `127.0.0.1:6113` |
| Chromium CDP | `127.0.0.1:9443` |
| `LO_DATA_PORT` | `6215`（指向关闭端口，代理连接被拒符合隔离预期） |
| `LO_GATEWAY_PORT` | `6216`（指向关闭端口） |
| 临时目录 | `%TEMP%\lo-agent-deepseek-r4\c\` |
| Chrome 最终 profile | `%TEMP%\lo-agent-deepseek-r4\c\profile-r4c-final`（全新） |
| fake-AI 请求日志（最终） | `%TEMP%\lo-agent-deepseek-r4\c\final-fake-ai-requests.jsonl` |
| 脚本副本 | `docs/reports/personal-agent-rework4-DeepSeek/C/scripts/`（复制 W5–W7 所需的全部 11 个脚本） |

脚本副本仅修改本窗口端口：`cdp.mjs`（9335→9443）、`seed-agent.mjs` / `fake-ai.mjs`（5998→6113）、`walk-lib.mjs`（5299→5413），以及各走查脚本的 `__reset` 地址（5998→6113，含 W1/W2/W5/W6/W7）。未修改 `docs/reports/personal-agent-rework3-DeepSeek/` 下任何旧文件；副本除端口外与第三轮对应文件一致。

## 二、冻结与最终代码确认

- `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md` 存在，内容含 `ui-frozen: yes`，文件时间 **2026-12-21 12:37:54.775**。
- `docs/reports/personal-agent-rework4-Antigravity.md` 已存在。
- 运行前检查：`src/` 最新修改时间为 **2026-12-21 12:37:45.445**（`src/components/agent/toolEvents.test.ts`）、**12:37:45.427**（`src/components/agent/toolEvents.ts`），均早于 `STATUS.md`；`src/` 中晚于 `STATUS.md` 的文件数为 0。
- W5–W7 全部结束后的复查：`src/` 最新修改时间仍为 **12:37:45.445**，晚于 `STATUS.md` 的文件数仍为 0，运行期间源码未再变化，无需重跑受影响项。
- `git status --short` 基线保存于 `C/logs/git-status-before.txt`（12:25:04）与 `C/logs/git-status-after.txt`。前后对比只新增了其他窗口/核心报告所落文件（`docs/reports/personal-agent-rework4-Antigravity.md`、`docs/reports/personal-agent-rework4-DeepSeek-A.md`、`docs/reports/personal-agent-rework4-DeepSeek.md`、`docs/reports/personal-agent-retest4-Codex/`），没有产品源码或测试改动；本窗口仅新增 `docs/reports/personal-agent-rework4-DeepSeek/C/` 证据目录。

## 三、启动与运行命令

所有命令在仓库根目录 `C:\Users\21715\Desktop\learningosNext` 执行，使用 PowerShell 启动（实际运行日志见 `C/logs/`）：

```powershell
# 1) Vite
$env:LO_DATA_PORT='6215'; $env:LO_GATEWAY_PORT='6216'
$env:LO_FAKE_AI_LOG="$env:TEMP\lo-agent-deepseek-r4\c\final-fake-ai-requests.jsonl"
node node_modules/vite/bin/vite.js --port 5413 --strictPort --host 127.0.0.1 --mode development

# 2) 本机模拟模型
$env:LO_FAKE_AI_PORT='6113'
$env:LO_FAKE_AI_LOG="$env:TEMP\lo-agent-deepseek-r4\c\final-fake-ai-requests.jsonl"
node docs/reports/personal-agent-rework4-DeepSeek/C/scripts/fake-ai.mjs

# 3) 全新无头 Chromium
& "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" `
  --headless=new --remote-debugging-port=9443 `
  --user-data-dir="$env:TEMP\lo-agent-deepseek-r4\c\profile-r4c-final" `
  --no-first-run --no-default-browser-check --disable-gpu about:blank
```

最终走查命令（每条均设置 `LO_BASE_URL=http://127.0.0.1:5413/` 与上述 `LO_FAKE_AI_LOG`，stdout/stderr 分别由进程写入 `C/logs/walkN.out.log`）：

```powershell
node docs/reports/personal-agent-rework4-DeepSeek/C/scripts/walk5-rework.mjs
node docs/reports/personal-agent-rework4-DeepSeek/C/scripts/walk6-intent.mjs
node docs/reports/personal-agent-rework4-DeepSeek/C/scripts/walk7-context.mjs
```

冻结前只做了环境启动与页面加载冒烟（课堂页与「AI 伴学」正常加载），未将冒烟计为最终结果；冒烟日志另存为 `C/logs/smoke-*.log`。

## 四、走查结果

逐项以结果 JSON 的 `pass` 字段为准，三份 JSON 全部检查项通过，无失败项。

| 走查 | 结果 | 结果文件 | 截图 |
|---|---|---|---|
| W5 第一轮返修专项 | **40/40**（`pass=true`） | `C/results-walk5.json` | 15 张 `W5-*.png` |
| W6 第二轮意图授权专项 | **39/39**（`pass=true`） | `C/results-walk6.json` | 14 张 `W6-*.png` |
| W7 第三轮语境授权专项 | **38/38**（`pass=true`） | `C/results-walk7.json` | 17 张 `W7-*.png` |
| **合计** | **117/117** | 3 份 JSON | 46 张 PNG |

**失败明细：无。** 未修改任何断言；W5–W7 未出现因第四轮文案/授权变化导致的失败或断言差异。

## 五、证据与日志

`docs/reports/personal-agent-rework4-DeepSeek/C/` 下保留：

- `results-walk5.json`、`results-walk6.json`、`results-walk7.json`（逐项断言与 `pass` 字段）；
- 46 张对应截图（`W5-*.png`、`W6-*.png`、`W7-*.png`，文件名与 JSON 中 `shots` 一致）；
- `scripts/`：11 个脚本副本（只改端口）；
- `logs/`：
  - `walk5.out.log`、`walk6.out.log`、`walk7.out.log`（完整 PASS/FAIL 与 SUMMARY 输出）；
  - `vite.out.log` / `vite.err.log`、`fake-ai.out.log` / `fake-ai.err.log`、`chrome.out.log` / `chrome.err.log`（最终环境日志）；
  - `fake-ai-requests.jsonl`（最终一次 W7 的 fake-AI 请求日志；W5/W6/W7 脚本启动时都会调用 `/__reset` 重置该日志，因此逐轮日志断言证据保存在各自结果 JSON 与 `walkN.out.log` 中）；
  - `git-status-before.txt` / `git-status-after.txt`；
  - `smoke-*.log`（冻结前的环境冒烟日志）。

## 六、清理与限制

- 结束时已停止本窗口启动的 Vite（PID 33596）、fake-AI（PID 38864）与 Chromium（PID 36064 及其进程树），复查 **5413 / 6113 / 9443 均已释放**，无 `profile-r4c-final` 残留 Chromium 进程。
- 未运行 `npm run check`、`npm test`、`npm run build`；未连接真实模型、真实用户库或真实凭据；全部走查使用合成数据、本机模拟模型和隔离 Chromium。
