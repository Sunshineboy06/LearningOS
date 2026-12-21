# Personal Agent 第五轮独立复验

2026-12-21。按 `docs/requests/personal-agent/REWORK-5.md` 复验第五轮小范围核心修复。核心由 Antigravity 修复（`docs/reports/personal-agent-rework5-Antigravity.md`，13:16:13），界面由 DeepSeek 完成第五轮联调（`docs/reports/personal-agent-rework5-DeepSeek.md`，13:28:12）。本窗口未修改任何产品代码、旧测试或旧验收材料。

**结论：通过。** 上一轮唯一剩余的功能性误判（明确跨课对照「比较 + 高等数学/高数」被程度副词归一误拦截）已修复，所有正反例、历史独立测试、全仓测试与隔离浏览器回归全部通过。没有发现新的阻断或功能问题。

## 一、改动范围核对

- 第四轮验收（13:05）之后，`src/` 下仅 `src/lib/agent/authz.ts`（13:13:41）与 `src/lib/agent/agent.test.ts`（13:15:34）有改动；UI 文件 `src/components/agent/toolEvents.ts` 与 `toolEvents.test.ts` 仍为 12:37:45，本轮未动；`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts` 等契约文件未动。
- Codex 既有验收目录未被修改：`docs/reports/personal-agent-retest4-Codex` 最新文件时间仍为 13:03:53（本窗口第四轮证据）。
- 本轮核心未改拒绝/澄清文案与 `StudyToolEvent` 结构，界面无需配合改动；DeepSeek 报告确认未改产品代码，只复跑并新增 WR5 走查。

## 二、上轮问题复验

上一轮失败的 `scope2.test.ts`「交换课程名后明确对照仍可用」本轮已通过，`scope2.config.mjs` **12/12**（`scope2.log`）。

新增独立边界测试 `scope3.test.ts`（24 项，全部通过，`scope3.log`），从正反两面验证修复并非只对例句打补丁：

- **正例（8 项直测 + 3 项聊天流）**：`帮我比较高等数学讲义和本讲对极限的定义。`、`帮我比较高数讲义和本讲对极限的定义。`（空间名为「高等数学」时用别名「高数」，验证别名对齐）、`帮我比较高等数学笔记和本讲的笔记。` 均授权跨课只读，聊天流首轮模型请求不含高数私有标记，授权后的第二轮才包含；`大学物理`、`复变函数`、`线性代数`、`比较一下…`、`对比…` 等同理。
- **反例（10 项直测 + 3 项聊天流）**：`高等数学比较难，先讲讲本讲极限。`、`高等数学要求比较高，先讲讲本讲。`、`在高等数学讲义里比较难的定理先跳过，只讲本讲。`、`高等数学和数学分析哪个比较难？`、`高等数学比较抽象/比较基础`、`高数内容比较多`、`我在找高等数学老师的办公室，先讲本讲。`、`大学物理比较难，先讲讲本讲。`、`复变函数比较抽象，先讲讲本讲。` 均被拒绝，聊天流全程不含外课私有标记。

结果：之前被误拒的「比较 + 高等数学 / 高数 + 讲义 / 笔记」已恢复可用，同时「数学分析比较难 / 很难」「找老师办公室」等程度副词与背景陈述仍不会触发跨课授权，且未扩大授权到多选题/背景词。

## 三、命令复跑

| 命令 | 实测 |
|---|---|
| `npm run check` | 退出 0，`svelte-check found 0 errors and 0 warnings`（`check.log`） |
| `npm test` | 退出 0，169 个测试文件，1305/1305 通过（`test.log`） |
| `npm run build` | 退出 0，616 modules，7.57 秒（`build.log`，既有 WASM/模块外置/400 kB 分块提示） |
| 第一轮独立 `probe.config.mjs` | 10/10（`probe.log`） |
| 第二轮独立 `intent.config.mjs` | 8/8（`intent.log`） |
| 第三轮独立 `context.config.mjs` | 9/9（`context.log`） |
| 第三轮独立 `scope.config.mjs` | 13/13（`scope.log`） |
| 第四轮独立 `scope2.config.mjs` | 12/12（`scope2.log`） |
| 第五轮新增独立 `scope3.config.mjs` | 24/24（`scope3.log`） |
| PDF 解析与检索 `pdf.config.mjs` | 1/1（`pdf.log`） |

前五轮独立测试合计 52/52，加上 PDF 与新增第五轮边界测试为 77/77 全过。全仓测试 1305 项比第四轮 1304 项新增 1 项（Antigravity 的 `agent.test.ts` A23）。

## 四、隔离浏览器独立复跑

自建隔离环境：Vite `127.0.0.1:5441`（`LO_DATA_PORT=6241`、`LO_GATEWAY_PORT=6242` 指向关闭端口）、模拟模型 `127.0.0.1:6141`、全新无头 Chromium 临时目录 `%TEMP%\lo-agent-codex-r5\profile`（CDP 9471）。脚本副本放在本目录 `walk/`，复制自 `docs/reports/personal-agent-rework5-DeepSeek/scripts/`，只改端口、日志与临时路径（`5431→5441`、`6131→6141`、`9461→9471`、`lo-agent-deepseek-r5→lo-agent-codex-r5`），未改断言、未改旧证据或产品代码。串行运行全部走查，逐项以结果 JSON 的 `pass` 字段为准：

| 走查 | 实测 | 结果文件 |
|---|---|---|
| W1 课堂问答与结果页（1440×900） | 28/28 | `results-walk1.json` |
| W2 备考与考点梳理（1280×800） | 37/37 | `results-walk2.json` |
| W3 响应式与缩放（1152×720 等效） | 7/7 | `results-walk3.json` |
| W4 停止/失败恢复 | 11/11 | `results-walk4.json` |
| W5 第一轮返修专项 | 40/40 | `results-walk5.json` |
| W6 第二轮意图授权专项 | 39/39 | `results-walk6.json` |
| W7 第三轮语境授权专项 | 38/38 | `results-walk7.json` |
| W8 第三轮跨课对象与文字取消（原样断言） | 3/3 | `results-walk8.json` |
| W9 第四轮授权与取消专项 | 44/44 | `results-walk9.json` |
| WA1–WA3 第四轮扩展专项（跨课 40 + 文字取消 11 + 停止按钮 12） | 63/63 | `results-walk9-r4.json` |
| WR5 第五轮「比较 + 高等数学/高数」正例专项（4 句 × 4 项 + 全局 2 项） | 18/18 | `results-walk9-r5.json` |
| **合计** | **328/328** | 124 张 `W*.png`、各走查日志、`walk/` 脚本副本 |

WR5 独立确认：数学分析课堂依次发送「帮我比较高等数学讲义和本讲对极限的定义。」「帮我比较高数讲义和本讲对极限的定义。」「帮我对比高等数学讲义和本讲对极限的定义。」「帮我比较一下高等数学讲义和本讲对极限的定义。」时，模拟模型误发 `search(高等数学)`：首轮请求 `hasCalcMarker=false`，授权后第二轮 `hasCalcMarker=true`；界面来源显示「跨课引用 高等数学（合成）」、回复含比较结论、无拒绝提示/无错误态、无写入、无弹窗。W8/W9/WA 与 W1–W7 全部通过，既有跨课/取消/停止/写入边界无回归。

## 五、过程说明

- DeepSeek 报告称其在全部走查前后核对 `src/` 文件树 SHA-256 一致（13:17:06 与 13:25:30 均为 `a2ca5411…23a3`），本窗口改动范围核对也确认 13:15:34 之后 `src/` 无改动。
- 第四轮窗口 C 报告在第四轮复验期间稍晚落盘（12:59，W5–W7 117/117，证据在 `docs/reports/personal-agent-rework4-DeepSeek/C/`）；第四轮窗口 B 仍无交付。第五轮的 W1–W7 已由本窗口与 DeepSeek 分别独立复跑通过。
- 复跑结束后已停止本窗口启动的 Vite、fake-AI、Chromium 并确认 5441/6141/9471 无监听；临时目录 `%TEMP%\lo-agent-codex-r5` 保留以便复核。

## 六、未验证事项与剩余限制

- 全部验证基于合成数据、本机模拟模型与隔离无头 Chromium；未使用真实模型、真实个人学习库、真实密钥，未在安装版 Tauri/WebView2 中运行。
- 规则层仍为词法/句法授权判定（Antigravity 报告所述极端无谓词边界的口语省略句仍可能被保守拒绝）；不代表真实大模型的误判分布。

## 七、验收意见

第五轮复验通过，Personal Agent Harness 前五轮返修的数据安全与功能边界均通过独立验收；已修复上轮唯一的功能性误判，没有新增阻断项。建议用户确认后可合并提交（本轮未执行任何 Git 操作）。
