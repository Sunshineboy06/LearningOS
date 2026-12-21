# Personal Agent 第五轮界面侧联调报告（DeepSeek）

日期：2026-12-21  
任务书：`docs/requests/personal-agent/REWORK-5.md`  
核心修复报告：`docs/reports/personal-agent-rework5-Antigravity.md`（13:16:13 落盘，证据目录保留快照 `personal-agent-rework5-DeepSeek/antigravity-report-snapshot.md`）  
证据目录：`docs/reports/personal-agent-rework5-DeepSeek/`（169 个文件，约 35.4 MB）

## 一、冻结确认与隔离环境

- 核心报告出现时间：2026-12-21 13:16:13；`src/` 最后一次修改为 `src/lib/agent/agent.test.ts` 13:15:34，`src/lib/agent/authz.ts` 13:13:41，均早于报告；`src/components/agent/toolEvents.ts` 与 `toolEvents.test.ts` 仍为 12:37:45（本轮核心未改拒绝/澄清文案）。
- 全量 `src/` 文件树 SHA-256 在全部走查开始前（13:17:06）与全部走查结束后（13:25:30）均为 `a2ca5411fac3596041c6783ab4b60540ba970edf94cf6c20fb5c47dd7b1723a3`，确认联调期间 `src/` 无变化。
- 独立环境（不占用其他窗口端口）：
  - Vite：`http://127.0.0.1:5431/`（`--mode development --strictPort`，`LO_DATA_PORT=6221`、`LO_GATEWAY_PORT=6222` 指向关闭端口）
  - 模拟模型端点：`http://127.0.0.1:6131/v1`，日志 `%TEMP%\lo-agent-deepseek-r5\fake-ai-requests.jsonl`
  - 无头 Chromium：CDP `9461`，`chromium-1248\chrome-win64\chrome.exe`，profile `%TEMP%\lo-agent-deepseek-r5\profile`
- 脚本：复制 `docs/reports/personal-agent-retest4-Codex/walk/` 的 15 个 `.mjs` 到 `docs/reports/personal-agent-rework5-DeepSeek/scripts/`，仅替换端口与临时目录（5421→5431、6121→6131、9451→9461、`lo-agent-codex-r4`→`lo-agent-deepseek-r5`），W1–W9 原有断言未改。`fake-ai.mjs` 在既有分支上扩展了 `比较/对比 + 一下 + 高等数学/高数 + 讲义` 的误发 `search(高等数学（合成）)` 分支及对应回答（负数分支顺序保持不变）。新增 `walk9-r5-compare.mjs` 做本轮正例走查。
- 未改动产品代码（包括 `toolEvents.ts` / `toolEvents.test.ts`）：核心本轮无文案变更，现有 `failureNoticeText` 已包含「你在本轮未要求对照或读取「…」的资料，宿主已阻止跨课程外发。」的显示清洗映射；本轮正例路径没有拒绝提示；未新增任何前端判权或确认弹窗。未执行 Git 状态操作、未改依赖与 `package.json`、未改动 Codex 既往证据和旧报告。

## 二、复跑结果（逐项以结果 JSON 的 `pass` 字段为准）

全部结果已汇总到 `personal-agent-rework5-DeepSeek/summary-results.json`：**13 个走查项、328/328 检查通过，全部 `pass: true`**，共 124 张截图。

| 走查 | 脚本 | 结果文件 | 结果 |
|---|---|---|---|
| W8 第三轮跨课对象与文字取消 | `walk8-scope.mjs` | `results-walk8.json` | 3/3 PASS |
| W9 第四轮授权与取消专项 | `walk9-authz-r4.mjs` | `results-walk9.json` | 44/44 PASS |
| WA1 跨课对象绑定（40） | `walk9-r4-scope.mjs` | `results-walk9-r4.json` | 40/40 PASS |
| WA2 文字取消（11） | 同上 | 同上 | 11/11 PASS |
| WA3 停止按钮路径与直接回复课程名（12） | 同上 | 同上 | 12/12 PASS |
| 本轮新增正例 WR5 | `walk9-r5-compare.mjs` | `results-walk9-r5.json` | 18/18 PASS |
| W1 课堂问答与结果页 | `walk1-lesson.mjs` | `results-walk1.json` | 28/28 PASS |
| W2 备考与考点梳理 | `walk2-exam.mjs` | `results-walk2.json` | 37/37 PASS |
| W3 响应式与缩放 | `walk3-scale.mjs` | `results-walk3.json` | 7/7 PASS |
| W4 停止/失败恢复 | `walk4-errors.mjs` | `results-walk4.json` | 11/11 PASS |
| W5 返修授权与失败 | `walk5-rework.mjs` | `results-walk5.json` | 40/40 PASS |
| W6 意图与拒绝 | `walk6-intent.mjs` | `results-walk6.json` | 39/39 PASS |
| W7 语境授权 | `walk7-context.mjs` | `results-walk7.json` | 38/38 PASS |

- W1–W7 合计 200/200 通过；W8（3/3）、W9（44/44）、WA1–WA3（63/63）均按任务要求复跑通过。
- 新证据均在 `personal-agent-rework5-DeepSeek/`：每个走查的 `results-walk*.json`、`walk*.log` 与截图（`W1-*` 至 `WR5-*`）。

### WR5 新增正例走查明细

场景：在数学分析课堂（`第 1 讲 实数与邻域（合成）`）逐条发送下列指令；模拟模型均误发 `search({ query: '极限 定义', scope: 'course', courseName: '高等数学（合成）' })`：

1. `帮我比较高等数学讲义和本讲对极限的定义。`（比较 + 高等数学）
2. `帮我比较高数讲义和本讲对极限的定义。`（比较 + 高数，本轮修复点）
3. `帮我对比高等数学讲义和本讲对极限的定义。`（对比对照）
4. `帮我比较一下高等数学讲义和本讲对极限的定义。`（比较一下对照）

每条指令使用全新隔离页面、独立种子数据，4 条全部通过（每条 4 项检查 + 全局 2 项 = 18/18）：

- **仅在授权后请求带高数私有标记**：每条均记录 2 个真实模型请求；首轮（授权前）`hasCalcMarker=false`，第二轮（跨课检索授权返回后）`hasCalcMarker=true`；两轮 `writeOk=false`、`fail=false`。
- **来源为跨课引用、无拒绝提示**：界面来源包含 `[3] 跨课引用 高等数学（合成） · 《极限课件（合成）》第 1 页 · 第 1 段`、`[4] 跨课引用 高等数学（合成） · 《考点讲义（合成）》第 1 段`、`[5] 跨课引用 高等数学（合成） · 第 3 讲 极限（合成） · 课堂笔记`；页面不含「没有查其他课程」。
- **无写入**：检索前后数据库计数一致（`{"cards":0,"notes":0,"bank":3,"sheets":3}`），无成功卡、无弹窗。
- **界面显示比较结论且无失败态**：回复包含「比较来看，高等数学讲义…」，无失败工具行、无错误提示。
- 截图：`WR5-01-compare-highmath.png`、`WR5-02-compare-highmath-abbr.png`、`WR5-03-contrast-highmath.png`、`WR5-04-compare-yixia-highmath.png`；日志 `walk9-r5.log`。

## 三、三条仓库命令（单窗口，最终冻结代码）

三条命令在停止 Vite/fake-AI/Chromium 之后、以仓库根目录执行，日志分别为 `check.log`、`test.log`、`build.log`：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` |
| `npm test` | 0 | `Test Files 169 passed (169)`、`Tests 1305 passed (1305)`，`Duration 27.38s` |
| `npm run build` | 0 | `616 modules transformed`、`built in 7.61s`；`authz-DvNC6pQ3.js` 39.24 kB（gzip 13.84 kB）、`study-agent-BUjIxXW8.js` 46.53 kB（gzip 16.70 kB）保持懒加载分块；既有 pdf/index 超过 400 kB 提示与 WASM/module 外置提示未变 |

## 四、未做事项与说明

- 未改任何产品代码，未改 `src/components/agent/toolEvents.ts` / `toolEvents.test.ts`（原因见上）；未在 `src/lib/**`、`src-tauri/**`、`package.json` 等文件做任何改动。
- 未执行 Git 提交/暂存/重置等操作；未安装或升级依赖；未改动 `docs/reports/personal-agent-retest4-Codex/**` 与其他旧证据。
- 未复跑 Antigravity 负责的单元测试矩阵（其报告已列明）；本轮按要求只复跑 W1–W7、W8、W9、WA1–WA3、新增 WR5 与三条仓库命令。
- 未做 Windows 桌面壳/Tauri 实测：本轮 UI 无改动，页面走查在无头 Chromium 完成。

## 五、已知问题、限制与请求

- 无失败项、无阻断问题，无需修改产品代码的请求。
- 测试隔离限制：模拟模型只验证「模型误发合法但未授权/需授权的跨课检索时，宿主授权判定与界面呈现链路」，不代表真实模型误调用率；种子数据为合成课程，未接触真实用户库与真实密钥。
- 成功轮的 `.tool-row` 轨迹数组为空，跨课成功证据由 `.source` 跨课引用与回复/会话内容体现；这是既有前端呈现行为，未做修改。
- 临时目录 `%TEMP%\lo-agent-deepseek-r5\`（profile 与最后一次 fake-ai 请求日志）保留在系统临时目录，未纳入仓库；如需可手动删除。

## 六、复现步骤（Windows，仓库根目录）

1. 启动隔离 Vite：
   ```powershell
   $env:LO_DATA_PORT='6221'; $env:LO_GATEWAY_PORT='6222'
   node node_modules/vite/bin/vite.js --port 5431 --strictPort --host 127.0.0.1 --mode development
   ```
2. 启动模拟模型端点（端口 6131，日志 `%TEMP%\lo-agent-deepseek-r5\fake-ai-requests.jsonl`）：
   ```powershell
   $env:LO_FAKE_AI_PORT='6131'; $env:LO_FAKE_AI_LOG="$env:TEMP\lo-agent-deepseek-r5\fake-ai-requests.jsonl"
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/fake-ai.mjs
   ```
3. 启动无头 Chromium（CDP 9461，独立 profile）：
   ```powershell
   & "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" `
     --headless=new --remote-debugging-port=9461 `
     --user-data-dir="$env:TEMP\lo-agent-deepseek-r5\profile" `
     --no-first-run --no-default-browser-check --disable-gpu about:blank
   ```
4. 串行运行走查（共享 fake-AI 日志，不能并行）：
   ```powershell
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk8-scope.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk9-authz-r4.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk9-r4-scope.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk9-r5-compare.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk1-lesson.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk2-exam.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk3-scale.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk4-errors.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk5-rework.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk6-intent.mjs
   node docs/reports/personal-agent-rework5-DeepSeek/scripts/walk7-context.mjs
   ```
5. 三条仓库命令：`npm run check`、`npm test`、`npm run build`。结束后停止上述 Vite、fake-AI 与 Chromium，释放 5431/6131/9461。

## 七、清理确认

- 已停止本次启动的 Vite（5431）、fake-AI（6131）与无头 Chromium（9461，按 `lo-agent-deepseek-r5` profile 匹配清理父/子进程，剩余 0 个）。
- 端口检查：5431/6131/9461/6221/6222 均无 LISTENING；仅可能存在短暂 TIME_WAIT。
