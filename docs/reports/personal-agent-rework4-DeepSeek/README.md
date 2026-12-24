# Personal Agent 第四轮联调证据与复现说明（DeepSeek 三窗口）

本目录保存 2026-12-21 第四轮 Personal Agent 授权/取消联调的结果、截图、日志与可复现脚本副本。全部为隔离测试：合成数据、本机模拟模型端点、独立无头 Chromium 与浏览器上下文；不使用真实模型、真实用户库或真实密钥，不修改 Git 状态。

## 三窗口端口与职责

| 窗口 | 职责 | Vite / fake-AI / CDP | 关闭的 LO_DATA_PORT / LO_GATEWAY_PORT | 临时目录 | 证据与报告 |
|---|---|---|---|---|---|
| A | UI 冻结、第四轮授权/取消专项 W9、旧 W8 与 scope 只读复跑、最终三条命令、汇总 | 5411 / 6111 / 9441 | 6211 / 6212 | `%TEMP%\lo-agent-deepseek-r4\a\` | `A/`、`../personal-agent-rework4-DeepSeek-A.md`、本汇总 |
| B | 复跑 W1–W4（28+37+7+11=83） | 5412 / 6112 / 9442 | 6213 / 6214 | `%TEMP%\lo-agent-deepseek-r4\b\` | `B/`、`../personal-agent-rework4-DeepSeek-B.md` |
| C | 复跑 W5–W7（40+39+38=117） | 5413 / 6113 / 9443 | 6215 / 6216 | `%TEMP%\lo-agent-deepseek-r4\c\` | `C/`、`../personal-agent-rework4-DeepSeek-C.md` |

UI 冻结信号：`STATUS.md`（`ui-frozen: yes`，timestamp `2026-12-21 12:37:55`）；核心报告：`../personal-agent-rework4-Antigravity.md`（12:37:20）。窗口 A 在冻结时确认 `src/` 最新修改时间为 `12:37:45`（`toolEvents.ts` / `toolEvents.test.ts`），早于 `STATUS.md`。

## 窗口 A 结果（本目录 `A/`）

- **W9 第四轮专项走查**：`44/44` 通过（`A/results-walk9.json`、`A/walk9.log`、17 张 `W9-*.png`）。覆盖跨课对象绑定负例 7 组（句号/逗号/作业背景及分句交换）、明确跨课比较正例、多课程联考文字取消、停止按钮路径、直接回复课程名「数学分析」目标选择正例；断言真实模型请求正文布尔标记、数据库记录增量、成功卡与待澄清 metadata 下一轮状态。
- **旧 W8 原样断言复跑**：`3/3` 通过（`A/results-walk8.json`、`A/walk8.log`、`W8-01-contrast.png`、`W8-02-cancel.png`）；`walk8-scope.mjs` 除端口 URL 外与第三轮 `extra/walk/walk8-scope.mjs` 一致。
- **第三轮 Codex `scope.config.mjs` 只读复跑**：`13/13` 通过（`A/scope.log`，1.52s）。
- **组件测试（文案清洗）**：`npx vitest run src/components/agent/toolEvents.test.ts` → `9/9` 通过（`A/toolEvents-test.log`）。
- **三条仓库命令**（UI 冻结后最终代码）：
  - `npm run check` → 退出 0，`svelte-check found 0 errors and 0 warnings`（`A/check.log`）
  - `npm test` → 退出 0，`Test Files 169 passed (169)`、`Tests 1304 passed (1304)`、`28.84s`（`A/test.log`）
  - `npm run build` → 退出 0，`616 modules transformed.`、`built in 8.57s`，保留既有 WASM/模块外置/400 kB 分块提示（`A/build.log`）

### 窗口 A 复现步骤（Windows，仓库根目录）

1. 启动隔离 Vite（端口 5411，关闭的本地数据/网关端口）：

```powershell
$env:LO_DATA_PORT='6211'; $env:LO_GATEWAY_PORT='6212'
node node_modules/vite/bin/vite.js --port 5411 --strictPort --host 127.0.0.1 --mode development
```

2. 启动模拟模型端点（默认 6111，日志默认 `%TEMP%\lo-agent-deepseek-r4\a\fake-ai-requests.jsonl`）：

```powershell
node docs/reports/personal-agent-rework4-DeepSeek/A/scripts/fake-ai.mjs
```

3. 启动全新无头 Chromium（CDP 9441，独立 profile）：

```powershell
& "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" `
  --headless=new --remote-debugging-port=9441 `
  --user-data-dir="$env:TEMP\lo-agent-deepseek-r4\a\profile" `
  --no-first-run --no-default-browser-check --disable-gpu about:blank
```

4. 运行走查与旧证据复跑（证据写回 `A/`）：

```powershell
node docs/reports/personal-agent-rework4-DeepSeek/A/scripts/walk9-authz-r4.mjs
node docs/reports/personal-agent-rework4-DeepSeek/A/scripts/walk8-scope.mjs
npx vitest run --config docs/reports/personal-agent-retest3-Codex/scope.config.mjs --reporter=verbose
```

5. 最终三条命令与组件测试：

```powershell
npx vitest run src/components/agent/toolEvents.test.ts
npm run check
npm test
npm run build
```

6. 结束后停止 Vite、模拟端点与 Chromium，并释放 5411/6111/9441。

说明：`A/scripts/` 中 `walk1`–`walk8`、`cdp.mjs`、`seed-agent.mjs`、`walk-lib.mjs` 均复制自 `docs/reports/personal-agent-retest3-Codex/extra/walk/`，只改了本窗口端口与日志/profile 路径；`fake-ai.mjs` 额外为 W9 增加了模拟分支与请求正文布尔记录，未改变 W8 依赖的既有字段。`walk9-authz-r4.mjs` 为本轮新增专项脚本。

## 窗口 B / C 结果

- 截至本文件写入时（2026-12-21 12:45 左右），`docs/reports/personal-agent-rework4-DeepSeek-B.md` 与 `docs/reports/personal-agent-rework4-DeepSeek-C.md` 尚未出现（窗口 C 目录仅见准备阶段脚本/日志；窗口 B 目录尚未出现），因此本汇总先记录窗口 A 部分；如 B/C 报告随后落盘，以其各自报告为准并更新 `../personal-agent-rework4-DeepSeek.md` 汇总表。
- 注意：本目录 `A/` 中出现了 `WA1-*`/`WA2-*`/`WA3-*` 与 `walk9-r4-scope.mjs`、`results-walk9-r4.json` 文件，非本窗口（A 主流程）产生；本报告所列结果为 `results-walk9.json`（W9）与 `results-walk8.json`（W8）。

## 说明

- 多课程联考作用域包含高数与数学分析两门课程，联考页检索证据会合法包含数学分析资料，因此 W9 在联考文字取消/停止场景使用真实请求正文的 `hasHostWriteSuccess` / `hasHostFailure` 布尔标记配合数据库零增量、成功卡与待澄清状态断言，而非要求 `hasMathBMarker=false`；课堂跨课场景（高数课堂，数学分析为外部课程）则直接断言所有请求 `hasMathBMarker=false`。
- 界面只做显示分类与文案清洗（`src/components/agent/toolEvents.ts`），权限判定全部由核心宿主完成；未新增前端判权、确认弹窗或固定任务选择器。
- 模拟模型只验证“模型发出合法但与用户意图不符的工具调用时宿主拦截与界面呈现链路”，不代表真实模型误调用频率或自然语言理解能力。
