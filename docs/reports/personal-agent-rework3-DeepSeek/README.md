# Personal Agent 第三轮界面联调走查 · 可复现脚本与证据

本目录保存 2026-12-21 第三轮界面联调的 JSON 结果、截图与可复现脚本。全部为隔离测试：不读取真实用户库、个人浏览器配置、云或签名凭据，不调用真实模型，不修改产品数据或 Git 状态。

## 内容

- `results-walk1.json` … `results-walk7.json`：各走查的逐项断言结果。
- `W1-*.png` … `W7-*.png`：对应截图（共 76 张）。
- `scripts/`：
  - `cdp.mjs`：轻量 CDP 客户端（默认连接 `127.0.0.1:9335`）。
  - `seed-agent.mjs`：合成数据（两门合成课程、课件、课堂笔记、旧考点、题目、错题、多课程联考等）。
  - `walk-lib.mjs`：公共 CDP/等待/截图封装；证据输出目录自动指向本目录；`LO_BASE_URL`、`LO_FAKE_AI_LOG` 可覆盖默认值。
  - `fake-ai.mjs`：本机模拟 OpenAI 兼容端点（默认 `127.0.0.1:5998`），按脚本返回 SSE/JSON、工具控制块与生成结果；日志记录是否出现数学分析私有标记、考点改稿底稿标记等布尔值；支持 `LO_FAKE_AI_PORT`、`LO_FAKE_AI_LOG`。
  - `walk1-lesson.mjs`：W1 课堂流（28 项）。
  - `walk2-exam.mjs`：W2 备考流（37 项）。
  - `walk3-scale.mjs`：W3 响应式与 125% 等效缩放（7 项）。
  - `walk4-errors.mjs`：W4 停止/断网恢复/草稿保留/切换课堂（11 项）。
  - `walk5-rework.mjs`：W5 第一轮返修专项（40 项）。
  - `walk6-intent.mjs`：W6 第二轮意图授权专项（39 项）。
  - `walk7-context.mjs`：W7 第三轮语境授权专项（38 项）：数学分析比较难/很难、找数学分析老师办公室、明确查讲义与跨课比较、老师布置制卡任务转述 vs 明确引文制卡/委托制卡、明确拒绝、停止取消、考点连续改稿保留旧版、澄清取消后继续失效与重新明确委托。

## 复现步骤（Windows，仓库根目录）

1. 启动隔离 Vite（端口 5299；`LO_DATA_PORT`/`LO_GATEWAY_PORT` 指向关闭端口，避免命中本机正式数据/网关服务）：

```powershell
$env:LO_DATA_PORT='5996'; $env:LO_GATEWAY_PORT='5997'
node node_modules/vite/bin/vite.js --port 5299 --strictPort --host 127.0.0.1 --mode development
```

2. 启动本机模拟模型端点（默认 5998；日志默认写到 `%TEMP%\lo-agent-deepseek\fake-ai-requests.jsonl`）：

```powershell
node docs/reports/personal-agent-rework3-DeepSeek/scripts/fake-ai.mjs
```

3. 启动全新无头 Chromium 临时用户目录（CDP 9335）：

```powershell
& "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" `
  --headless=new --remote-debugging-port=9335 `
  --user-data-dir="$env:TEMP\lo-agent-deepseek\profile-rework3" `
  --no-first-run --no-default-browser-check --disable-gpu about:blank
```

4. 运行脚本（在任意目录执行；脚本会写回本目录的 JSON 与截图）：

```powershell
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk1-lesson.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk2-exam.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk3-scale.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk4-errors.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk5-rework.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk6-intent.mjs
node docs/reports/personal-agent-rework3-DeepSeek/scripts/walk7-context.mjs
```

5. 结束后停止 Vite、模拟端与 Chromium，并释放 5299/5998/9335。

## 说明

- 所有截图均为无头 Chromium 桌面视口：W1 1440×900，W2/W4/W5/W6/W7 1280×800，W3 为 1152×720（等效 125% 页面缩放）。
- W5 的消息保存失败通过页面内临时包装 `IDBObjectStore.prototype.add`（仅对 `chatMessages` 存储的 `assistant` 记录拒绝一次）注入；使用 IndexedDB 层注入可避免 Vite HMR 时间戳导致同名模块多实例时仅覆盖模块实例无效的问题。该注入只作用于走查页面上下文，不修改产品代码或真实数据库。
- 脚本中的权限判断全部交由应用核心宿主完成；模拟模型只按用户输入脚本化返回“合法但可能误解”的工具调用，用于验证宿主拦截与界面呈现，不代表真实模型行为或自然语言理解能力。
- W7 第 5、9 场景与 W1–W6 的证据均来自最终核心与界面代码；W7 的截图文件名已统一为单 `.png` 扩展名，脚本与证据一致。
