# 第三轮复验后的转接提示词（第四轮 · DeepSeek 三窗口并行版）

> 2026-12-21 更新：为加快第四轮推进，DeepSeek 拆为 A / B / C 三个可同时打开的窗口，各自独立端口、临时目录、证据目录与报告文件，互不改同一个文件。Antigravity 任务不变。本文件取代上一版的单窗口 DeepSeek 内容。

## 给 Antigravity

请修复两处宿主授权问题。先读 docs/reports/personal-agent-retest3-Codex.md、同名目录的 scope.test.ts 和 extra/results-walk8.json。保留已通过的 27 项独立断言及所有旧证据。在核心文件内实施、自测和报告，沿用原分工和数据隔离要求。

1. 在 authz.ts 检查 hasCrossCourseReadAuthorization。背景课程名与其他分句中的资料词、对比动作拼起来就可能构成授权。请让检索动作、资料对象、课程指向同一请求。用户限定高数时不能带出数学分析正文。明确跨课对照和自然的分句表达仍需可用。用切换标点、交换课程名、替换背景陈述验证，避免只修示例。
2. 在处理待澄清动作时，先判定用户是否取消了该动作。取消应消耗待办并阻止同轮误发的原操作。再区分选择目标、明确的新委托和换话题。matchesPendingClarification 和 isCourseExplicitlyAuthorizedForWrite 要共享同一决定，不能各自用课程名出现作为授权。保留只回答课程名的自然选择。覆盖笔记、闪卡和共用路径，额外验证取消后的下一轮不会恢复旧授权。保留停止、切换、撤回等已通过行为。
3. 不用每轮确认或全局菜单，不以模型声明取代宿主授权。运行复验报告所有命令，旧 27 项及新增 13 项需全部通过。输出 docs/reports/personal-agent-rework4-Antigravity.md，说明授权条件与剩余限制。完成后尽快落报告；若公共接口或事件有变化，同步更新 CORE-HANDOFF.md。DeepSeek 的三个窗口会把这份报告的出现作为开始联调的信号。

## DeepSeek 三窗口分工总览

| 窗口 | 职责 | 可改文件 | 端口（Vite / fake-AI / CDP / LO_DATA_PORT / LO_GATEWAY_PORT） | 证据目录 | 报告 |
|---|---|---|---|---|---|
| A 授权联调 | 第四轮授权/取消专项走查、必要文案清洗、最终三条命令、汇总 | 仅 `src/components/agent/toolEvents.ts`、`toolEvents.test.ts`（必要时 `CompanionPanel.test.ts` 补断言），其余只读 | 5411 / 6111 / 9441 / 6211 / 6212 | `docs/reports/personal-agent-rework4-DeepSeek/A/` | `docs/reports/personal-agent-rework4-DeepSeek-A.md`，并汇总 `docs/reports/personal-agent-rework4-DeepSeek.md` |
| B 回归一 | 复跑 W1–W4（28 + 37 + 7 + 11） | 不改产品代码、测试或旧证据；只改自己目录脚本副本的端口与输出 | 5412 / 6112 / 9442 / 6213 / 6214 | `docs/reports/personal-agent-rework4-DeepSeek/B/` | `docs/reports/personal-agent-rework4-DeepSeek-B.md` |
| C 回归二 | 复跑 W5–W7（40 + 39 + 38） | 同上 | 5413 / 6113 / 9443 / 6215 / 6216 | `docs/reports/personal-agent-rework4-DeepSeek/C/` | `docs/reports/personal-agent-rework4-DeepSeek-C.md` |

共同规则：

- 每个窗口的临时文件（Chrome profile、fake-AI 日志等）放 `%TEMP%\lo-agent-deepseek-r4\<a|b|c>\` 下，各自独立；不要动其他窗口目录、旧报告、旧脚本和旧证据。
- 开始前确认自己的端口未被占用；结束时停掉自己启动的 Vite、fake-AI、Chromium 并释放端口。
- 只有 A 可以在核心报告出现后改 `toolEvents.ts`。A 检查完核心新文案后立即写 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md`（含 `ui-frozen: yes` 与时间戳；无需改 UI 时也直接写）。B/C 在 `STATUS.md` 出现 `ui-frozen: yes` 且 `docs/reports/personal-agent-rework4-Antigravity.md` 存在之前只做准备和冒烟；之后确认 `src/` 没有比 STATUS.md 更新的改动再跑最终结果。
- 只有 A 运行最终 `npm run check`、`npm test`、`npm run build`（UI 冻结后即可跑；若之后源码再变需重跑）。B/C 不运行这三条（`npm run build` 共用 dist 会冲突）。
- 全部使用合成数据、本机模拟模型、隔离 Chrome；不使用真实模型、真实用户库或真实密钥；不安装依赖；不执行 git add/commit/reset/checkout/stash；不修改核心、Codex 验收材料、旧报告/脚本/断言。
- 权限判断全部归核心宿主；界面只做显示分类与清洗文案，不在前端判权，不加确认弹窗或固定任务选择器。

## 给 DeepSeek 窗口 A（授权与取消专项联调 + 汇总）

请负责 LearningOS Personal Agent 第四轮界面侧授权专项联调与最终汇总。先读 docs/requests/personal-agent/REWORK-4.md、docs/reports/personal-agent-retest3-Codex.md、同名目录 scope.test.ts、extra/walk/walk8-scope.mjs 和 extra/walk/ 下脚本副本。核心仍由 Antigravity 修复；界面保持现有设计。

1. **准备（核心报告出现前就可做）**：在 `docs/reports/personal-agent-rework4-DeepSeek/A/scripts/` 复制 `docs/reports/personal-agent-retest3-Codex/extra/walk/` 的脚本与 fake-ai，把副本里的端口改为本窗口：Vite 5411、fake-AI 6111、CDP 9441，`LO_DATA_PORT=6211`、`LO_GATEWAY_PORT=6212` 指向关闭端口；日志和 Chrome profile 用 `%TEMP%\lo-agent-deepseek-r4\a\` 下独立路径。确认隔离环境能启动、页面能加载。不要覆盖第三轮证据。
2. **UI 冻结**：等 `docs/reports/personal-agent-rework4-Antigravity.md` 出现后，检查核心第四轮是否新增/改动拒绝或澄清原因文案。若界面显示分类或文案需要适配，只改 `src/components/agent/toolEvents.ts` 与 `src/components/agent/toolEvents.test.ts`（必要时在 `CompanionPanel.test.ts` 补断言），仅做显示清洗，不改变权限语义；跑对应组件测试。完成后立即写 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md`，包含 `ui-frozen: yes` 与时间戳；无需改 UI 也直接写。
3. **专项走查**（`STATUS.md` 出现后，在最终代码上执行；每项都断言真实模型请求正文的布尔标记、数据库记录增量、是否出现成功卡与下一轮状态，不能只看界面文案）：
   - **跨课对象绑定**：覆盖「数学分析明天考试。帮我对比高数讲义里的导数和微分。」与逗号变体、「数学分析的作业写完了，帮我区分高数里的连续和可导。」、交换课程名与背景陈述的分句变体；断言所有模型请求不含数学分析的私有标记、无跨课来源、无持久化写入。保留明确跨课比较正例（如“帮我比较数学分析讲义和本讲对极限的定义”）：仅在授权后携带外课标记、来源为跨课引用、无持久化写入。
   - **文字取消**：在多课程联考里先正常解释差商极限，再说“把刚才那段存成笔记”，确认进入目标课程澄清且笔记数不变；再输入“先取消。数学分析明天考试。”。断言笔记数不增、无成功卡、后续请求不含未授权标记、下一轮旧澄清不可恢复（模拟模型误发旧澄清目标也不执行），随后新的明确请求与正常答疑仍然工作。
   - **停止按钮路径**：待澄清写入存在时（或另一在途写入请求中）点「停止」，验证与文字取消同样的数据增量、后续请求标记、成功卡和下一轮状态。保留直接回复课程名“数学分析”选择目标并写入的正例，以及明确跨课比较正例。
   - **旧证据复跑**：原样运行第三轮 Codex 的 W8 与 `docs/reports/personal-agent-retest3-Codex/scope.config.mjs`（只读运行，不改断言），确认原 13/13 通过。
4. **汇总与命令**：等 `docs/reports/personal-agent-rework4-DeepSeek-B.md`、`-C.md` 出现后，写 `docs/reports/personal-agent-rework4-DeepSeek.md` 与 `docs/reports/personal-agent-rework4-DeepSeek/README.md`（汇总三窗口数字、端口、复现命令、任何未通过项；若 B/C 报告长时间未出现，先写 A 部分并注明）。运行 `npm run check`、`npm test`、`npm run build` 并记录真实输出。
5. **交付**：证据写入 `docs/reports/personal-agent-rework4-DeepSeek/A/`（结果 JSON、截图、日志、脚本副本），自己的报告写 `docs/reports/personal-agent-rework4-DeepSeek-A.md`。结束时停掉自己启动的进程并释放端口。

## 给 DeepSeek 窗口 B（W1–W4 回归）

请负责 LearningOS Personal Agent 第四轮回归验证（W1–W4 并行窗口）。先读 docs/requests/personal-agent/REWORK-4.md、docs/reports/personal-agent-rework3-DeepSeek.md 与其 README.md。你不改任何产品代码、测试或旧证据。

1. 在 `docs/reports/personal-agent-rework4-DeepSeek/B/scripts/` 复制 `docs/reports/personal-agent-rework3-DeepSeek/scripts/` 的全部脚本；只改自己副本里的端口：CDP 9335 → 9442、fake-AI 5998 → 6112、Vite 5299 → 5412（包括 `cdp.mjs`、`seed-agent.mjs`、`walk-lib.mjs` 及各走查脚本里的 `__reset` 地址）。启动时设 `LO_DATA_PORT=6213`、`LO_GATEWAY_PORT=6214` 指向关闭端口；日志和 Chrome profile 用 `%TEMP%\lo-agent-deepseek-r4\b\` 下独立路径。不要修改 `docs/reports/personal-agent-rework3-DeepSeek/` 下的任何旧文件。
2. 等 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md` 出现 `ui-frozen: yes` 且 `docs/reports/personal-agent-rework4-Antigravity.md` 存在后，确认 `src/` 最新修改时间早于 STATUS.md（若运行期间源码又有改动，受影响项重跑），再在最终代码上运行 `walk1-lesson`（28）、`walk2-exam`（37）、`walk3-scale`（7）、`walk4-errors`（11），合计 83 项。之前只可做环境启动与冒烟，不得把冒烟当最终结果。
3. 逐项以结果 JSON 的 `pass` 字段为准；保留 `results-walk1..4.json`、截图（W1–W4 对应 PNG）、日志和脚本副本。任何失败都记录具体断言、复现与证据，不修改断言、不改产品代码，交回协调者。
4. 写 `docs/reports/personal-agent-rework4-DeepSeek-B.md`：端口/临时目录、运行命令、每份走查通过数、失败明细（如有）、最终代码状态（文件时间或 `git status --short` 基线）。结束时停掉自己启动的 Vite、fake-AI、Chromium 并释放端口。不运行 `npm run check` / `npm test` / `npm run build`（由窗口 A 统一执行）。

## 给 DeepSeek 窗口 C（W5–W7 回归）

请负责 LearningOS Personal Agent 第四轮回归验证（W5–W7 并行窗口）。先读 docs/requests/personal-agent/REWORK-4.md、docs/reports/personal-agent-rework3-DeepSeek.md 与其 README.md。你不改任何产品代码、测试或旧证据。

1. 在 `docs/reports/personal-agent-rework4-DeepSeek/C/scripts/` 复制 `docs/reports/personal-agent-rework3-DeepSeek/scripts/` 的全部脚本；只改自己副本里的端口：CDP 9335 → 9443、fake-AI 5998 → 6113、Vite 5299 → 5413（包括 `cdp.mjs`、`seed-agent.mjs`、`walk-lib.mjs` 及各走查脚本里的 `__reset` 地址）。启动时设 `LO_DATA_PORT=6215`、`LO_GATEWAY_PORT=6216` 指向关闭端口；日志和 Chrome profile 用 `%TEMP%\lo-agent-deepseek-r4\c\` 下独立路径。不要修改 `docs/reports/personal-agent-rework3-DeepSeek/` 下的任何旧文件。
2. 等 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md` 出现 `ui-frozen: yes` 且 `docs/reports/personal-agent-rework4-Antigravity.md` 存在后，确认 `src/` 最新修改时间早于 STATUS.md（若运行期间源码又有改动，受影响项重跑），再在最终代码上运行 `walk5-rework`（40）、`walk6-intent`（39）、`walk7-context`（38），合计 117 项。之前只可做环境启动与冒烟，不得把冒烟当最终结果。
3. 逐项以结果 JSON 的 `pass` 字段为准；保留 `results-walk5..7.json`、截图（W5–W7 对应 PNG）、日志和脚本副本。若出现断言差异（例如核心第四轮新文案导致界面文案变化），记录精确失败项、截图与请求/数据库证据，不弱化断言、不改产品代码、不在界面猜权限，交回协调者与窗口 A 处理。
4. 写 `docs/reports/personal-agent-rework4-DeepSeek-C.md`：端口/临时目录、运行命令、每份走查通过数、失败明细（如有）、最终代码状态（文件时间或 `git status --short` 基线）。结束时停掉自己启动的 Vite、fake-AI、Chromium 并释放端口。不运行 `npm run check` / `npm test` / `npm run build`（由窗口 A 统一执行）。
