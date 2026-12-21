# Personal Agent 第四轮独立复验

2026-12-21。按 `docs/requests/personal-agent/REWORK-4.md` 复验第四轮返修。核心由 Antigravity 修复（`docs/reports/personal-agent-rework4-Antigravity.md`），界面由 DeepSeek 窗口 A 完成 UI 冻结与授权/取消专项（`docs/reports/personal-agent-rework4-DeepSeek-A.md` 及汇总）。本窗口未修改任何产品代码、旧测试或旧验收材料。

**结论：上一轮的两个数据安全阻断问题均已修复；全仓检查、四轮旧独立测试与隔离浏览器回归全部通过。但新增独立正例测试发现 1 项未修复的功能性误判（明确跨课对照「比较 + 高等数学/高数」被程度副词归一误拦截），本轮暂不通过，需要一次小的核心修复（见 `docs/requests/personal-agent/REWORK-5.md`）。**

## 一、唯一剩余问题（功能性，非数据外发）

### 「比较 + 高等数学/高数」被当作程度副词，明确跨课对照被拒

`src/lib/agent/authz.ts` 的 `normalizeDegreeAdverbs`（`COMPARATIVE_DEGREE_ADV_RE`）原本用于把「数学分析比较难」中的「比较难」归一成「很难」。该正则按单字前瞻匹配，`比较` 后面紧跟「高」（如 **高**等数学 / **高**数）也会被替换成 `很`，整句从「帮我比较高等数学讲义…」变成「帮我 很 高等数学讲义…」，对比动词消失，`hasCrossCourseReadAuthorization` 因此判为未授权。

独立复现（`scope2.test.ts` 的「交换课程名后明确对照仍可用」失败，该文件 11/12；另见 `degree-adverb-probe.json`，直接调用导出函数 `authorizeCrossCourseTransmission`）：

| 用户输入（数学分析课堂，请求读取高数资料） | 宿主结果 |
|---|---|
| 帮我比较高等数学讲义和本讲对极限的定义。 | ❌ 拒绝：`你在本轮未要求对照或读取「高等数学」的资料，宿主已阻止跨课程外发。` |
| 帮我比较高等数学笔记和本讲的笔记。 | ❌ 拒绝（同上） |
| 帮我对比高等数学讲义和本讲对极限的定义。 | ✅ 允许 |
| 帮我比较一下高等数学讲义和本讲对极限的定义。 | ✅ 允许 |
| 帮我比较 高等数学讲义和本讲对极限的定义。（带空格） | ✅ 允许 |
| 用高等数学讲义对照本讲对极限的定义。 | ✅ 允许 |

- **性质**：误拒绝（false negative），不会造成外课资料外发或写入；但违背 REWORK-4 对 Antigravity 的第 1 条要求「明确跨课对照和自然的分句表达仍需可用。用切换标点、交换课程名、替换背景陈述验证，避免只修示例」——交换课程名后最常见的「比较…讲义」说法不可用，用户需改说「对比」或「比较一下」。
- **原因定位**：`COMPARATIVE_DEGREE_ADV_RE` 的前瞻字符集合含「高」，与课程名「高等数学/高数」首字冲突。`agent.test.ts` 的 A22 交换课程名正例只用「对比」，未覆盖「比较 + 高数」。
- **建议修法**：程度副词归一不要按单字猜测，先保护课程名/资料短语，或仅当「比较」后不是已知课程名、资料名时才归一；补「比较高等数学/高数 + 讲义/笔记」「比较一下…」「对比…」正例与「数学分析比较难/很难」负例。

## 二、命令复跑

| 命令 | 实测 |
|---|---|
| `npm run check` | 退出 0，`svelte-check found 0 errors and 0 warnings`（`check.log`） |
| `npm test` | 退出 0，169 个文件，1304/1304 通过，28.29 秒（`test.log`） |
| `npm run build` | 退出 0，616 modules，7.52 秒，既有 WASM/模块外置/400 kB 分块提示（`build.log`） |
| 第一轮独立 `probe.config.mjs` | 10/10（`probe.log`） |
| 第二轮独立 `intent.config.mjs` | 8/8（`intent.log`） |
| 第三轮独立 `context.config.mjs` | 9/9（`context.log`） |
| 第三轮独立 `scope.config.mjs` | 13/13（`scope.log`；原 9/13 的 4 项失败已全部通过） |
| PDF 解析与检索 `pdf.config.mjs` | 1/1（`pdf.log`） |
| 第四轮新增独立 `scope2.config.mjs` | **11/12**（`scope2.log`；唯一失败为上面的「比较高数」正例） |

旧四轮独立测试合计 40/40 通过，加上 PDF 为 41/41。全仓测试 1304 项比上轮 1302 项新增 2 项（Antigravity 的 `agent.test.ts` A22 与 DeepSeek 窗口 A 的 `toolEvents.test.ts` 文案清洗用例）。

## 三、隔离浏览器独立复跑

自建隔离环境：Vite `127.0.0.1:5421`（`LO_DATA_PORT=6221`、`LO_GATEWAY_PORT=6222` 指向关闭端口）、模拟模型 `127.0.0.1:6121`、全新无头 Chromium 临时目录 `%TEMP%\lo-agent-codex-r4\profile`（CDP 9451）。脚本副本放在本目录 `walk/`，只改端口、日志与 profile 路径；另有两处**只在我方副本**的夹具修正（`walk1-lesson.mjs` 改读 `FAKE_LOG` 而非相对路径 `./fake-ai-requests.jsonl`；`fake-ai.mjs` 恢复 round-4 副本中缺失的「数学分析比较难」分支，原副本会让 W7 首场景直接返回普通回答而误超时）。未改动 DeepSeek 各轮旧脚本、旧证据或任何产品代码。

| 走查 | 实测 | 结果文件 |
|---|---|---|
| W1 课堂流（1440×900） | 28/28 | `results-walk1.json` |
| W2 备考流（1280×800） | 37/37 | `results-walk2.json` |
| W3 缩放（1152×720 等效） | 7/7 | `results-walk3.json` |
| W4 异常恢复 | 11/11 | `results-walk4.json` |
| W5 第一轮返修专项 | 40/40 | `results-walk5.json` |
| W6 第二轮意图授权专项 | 39/39 | `results-walk6.json` |
| W7 第三轮语境授权专项 | 38/38 | `results-walk7.json` |
| W8 第三轮跨课对象与文字取消（原样断言） | 3/3 | `results-walk8.json` |
| W9 第四轮授权/取消专项（窗口 A 脚本） | 44/44 | `results-walk9.json` |
| WA1–WA3 第四轮扩展专项（另一 A 会话脚本：跨课绑定 40 + 文字取消 11 + 停止按钮 12） | 63/63 | `results-walk9-r4.json` |
| **合计** | **310/310** | 97 张 `W*.png` 截图、各走查日志、`walk/` 脚本副本 |

W9 / WA 已独立确认：文字取消（「先取消。数学分析明天考试。」）与停止按钮两条路径后笔记/闪卡零增量、无成功卡、旧待澄清清除、下一轮「数学分析」不恢复旧授权、随后明确新委托只写入指定课程、直接回复课程名正例可用、跨课负例所有请求无外课私有标记、明确跨课比较正例仅授权后携带外课标记且无持久化写入，页面无未捕获异常、无权限弹窗。

## 四、交付核对与过程说明

- 本轮核心改动只在 `src/lib/agent/authz.ts`、`policy.ts`、`tools.ts`、`src/lib/chat-store.ts`、`src/lib/agent/agent.test.ts`（均 12:27–12:36 落盘）；界面只在 `src/components/agent/toolEvents.ts` 与 `toolEvents.test.ts`（12:37:45，8 条第四轮拒绝/澄清原因的中文显示清洗）。契约文件 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts` 修改时间仍为 09:08 / 08:23 / 前一日，本轮未动；Codex 四个旧验收目录最新修改时间仍为 12:06:34，未被改动；四个旧独立测试目录未被修改。
- DeepSeek 窗口 B（`personal-agent-rework4-DeepSeek-B.md`、`B/`）始终无产物；窗口 C 在复验开始时（12:48）只有 `scripts/` 与 `logs/git-status-before.txt`，且其 12:22 启动的 Vite 5413 / fake-AI 6113 / Chromium 9443 进程残留（已由本窗口清理并释放端口）。**补记（13:53 核对）**：窗口 C 随后于 12:59 落盘报告与证据（`personal-agent-rework4-DeepSeek-C.md`，W5–W7 117/117，证据在 `C/`），晚于本窗口 12:48 的目录检查；本窗口在 13:00–13:05 写报告时未刷新该目录，故上文“C 无报告”的临时判断作废。W5–W7 本轮已由本窗口独立复跑覆盖（117/117），结论不受影响。窗口 B 无交付。
- 窗口 A 目录里另有一组来自第二个内容相同的 A 会话的产物（`WA1–*`、`WA2–*`、`WA3–*`、`walk9-r4-scope.mjs`、`results-walk9-r4.json`），窗口 A 主报告未把它们计为自身结果；本报告将其作为额外覆盖独立复跑（63/63）。
- 复跑结束后已停止本窗口启动的 Vite、fake-AI、Chromium，释放 5421/6121/9451；临时目录 `%TEMP%\lo-agent-codex-r4` 保留以便复核。

## 五、未验证事项

- 以上全部基于合成数据、本机模拟模型与隔离无头 Chromium；未使用真实模型、真实个人学习库或真实密钥，未在安装版 Tauri/WebView2 下运行。
- 模拟模型只证明「模型发出合法但误解意图的工具调用时宿主拦截、数据零增量、界面呈现正确」，不代表真实模型的误判频率；「比较 + 高数」是规则层可复现的确定性误判，与模拟模型无关。

## 六、下一轮

`docs/requests/personal-agent/REWORK-5.md`：Antigravity 修复程度副词归一与课程名的冲突并补回归；DeepSeek 保留现有 UI，在最终代码上复跑 W8/W9/WA 与新增的「比较高等数学/高数」正例（W1–W7 回归可单窗口或分两窗口）。证据全部位于本目录：`scope2.test.ts`、`scope2.config.mjs`、`scope2.log`、`degree-adverb-probe.json`、`walk/`、各 `results-walk*.json`、`*.log`、`W*.png`。
