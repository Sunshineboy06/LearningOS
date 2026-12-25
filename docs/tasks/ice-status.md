# Ice 当前状态与长期目标（2026-12-25）

> 本文是 Ice 的**当前实现状态与缺口清单**，与 `docs/tasks/ice-upgrade.md`（目标与验收标准）一起作为现行依据。
> `docs/reports/**` 只是历史快照，不得再引用其中的「受限工具循环」「未实现」来限制 Ice 或作为不再扩展的理由。
> 每次改动 Ice 能力后，请同步更新本文件；尚未完成的目标写在「待办/缺口」，不要静默略过。

## 1. 当前定位

Ice 是贯穿整个 Learning OS 的个人学习管家（Personal Agent）：自然语言理解与决策交给模型，
宿主负责能力清单、参数校验、资源归属、用户确认与真实回执；Ice 与英语 Coach 共用同一套
`IceRuntime` 与能力网关（`src/lib/ice/**`），Coach 是 `mode: 'coach'` 的英语皮肤，不是第二套引擎。

## 2. 已实现

| 方向 | 状态 | 说明 / 证据 |
|---|---|---|
| 能力网关与全模块覆盖 | 已完成 | `src/lib/ice/names.ts` 共 **170** 个能力（其中 12 个 `coach.*` 仅 Coach 皮肤加载，Ice 主模式 158 个）；覆盖课程、课堂、笔记、闪卡、错题、考试、知识点、学习任务、词书/背单词、资料/找书、每日推送、足迹/记忆、回收站、全局搜索、统计、通知、设置、文件工作区、页面控件等。 |
| 主循环与工具调用上限 | 已完成（本轮解除人为瓶颈） | 回合上限 `8 → 32 → 120 → 400`，最后一轮仍无文本才返回 `step_limit`，有文本会保留总结；工具调用被截断恢复 `2 → 4` 次、思考耗尽重试 `3 → 5` 次、长回答续写 `3 → 8` 次；每轮最多工具调用 `16 → 32`；单回合可加载能力 `64 → 160`；步骤轨迹显示 `60 → 200`。保留「同一失败调用 2 次后阻止」「连续 2 轮全重复则收尾」作为防死循环兜底，不限制正常推进。 |
| 通用浏览器操控 | 已实现基础闭环（2026-12-25） | `library.open_in_browser` 打开持久化学习浏览器；`browser.read` 读取当前页标题/网址/正文摘要/可交互元素 ref；`browser.click`、`browser.fill`、`browser.navigate`（打开网址/后退/前进/刷新）、`browser.find`、`browser.scroll` 可继续操作页面；独立学习浏览器窗口优先，阅读页侧栏兜底。仅公开网页；页面内容视为不可信数据。 |
| 跨会话恢复 | 已实现（2026-12-25） | 中断检查点保留 `1 小时 → 7 天`，可存 48 条只读结果、24 条步骤摘要与更完整草稿；新增跨会话任务索引；新会话首轮对「继续/接着/刚才/上次/中断/恢复……」自动加载最近未完成任务；写入仍只记录摘要、不自动重放；成功续写后清理来源会话检查点。 |
| 长期后台任务 | 已实现用户显式安排的定时任务（2026-12-25） | `background.schedule`（`runAt` 或 `delayMinutes`）、`background.list`、`background.cancel`；主窗口 `IceHost` 启动 30 秒轮询，到点调用 `runIceTurn` 执行，结果与错误写入通知中心，可取消正在运行任务，单任务最长 10 分钟。只做用户明确安排的任务，不在后台静默自主消耗 Token；后台无界面回执，需点击页面或文件授权确认的操作会诚实失败。 |
| 英语 Coach 迁移 | 已接入同一引擎（本轮放宽限制） | Coach 已使用 `IceRuntime({ mode: 'coach' })` 与 manifest 中 12 个 `coach.*` 能力（而非独立循环）；提示词与沉浸工作台按皮肤保留。独立 harness 步数 `3 → 16`、单次输出上限 `1600 → 8192`，可完成多步查询/出题/批改。 |
| 每日推送、备考极简创建、页面上下文、文件工作区、文档技能、悬浮球/桌宠 | 已完成 | 见对应 `docs/reports/` 历史报告与代码。 |
| 文件产出展示与本地保存体验 | 已完成（2026-12-25） | 任意回复写入文件后都会显示可点击的「已生成文件」卡片（主对话、阅读页对话与桌面快捷窗）；预览中显示 Ice 工作区真实路径，`保存到本地…` / `另存为…` 调起系统另存为对话框选择保存位置（`.html` 自动导出含排版 CSS / MathML / 静态 SVG 的自包含美观网页），另可保存到资料库。 |
| 图示底层重构（统一内核 + 强容错） | 已完成（2026-12-25） | 新增安全强容错表达式内核 `src/lib/visual/expr.ts`（隐式乘法、三角幂、常见 LaTeX 宏、绝对值）与统一 2D 渲染 IR `src/lib/visual/engine2d.ts`；`DiagramBlock.svelte` 与 `diagram-static.ts` 统一消费单一 IR；增强 `loose-json.ts`、Sugiyama 关系图布局、缺省视口自动包围盒、非 ASCII ID 自动映射、奇点断笔、双向边分离，并在 `html-reader.ts` 新增块级安全图示容器（解决单引号截断）。 |
| 文档排版美化与自动后处理管线 | 已完成（2026-12-25） | 新增 `src/lib/document-polish.ts`（数学不等号 `<` 保护、残余 Markdown 粗体/行内代码清理、短文档紧凑封面、重复 H1 去重、损坏目录自动校准）；统一升级 `print-html.ts` 与 `HtmlReader.svelte` 学术讲义排版（三线表、语义眉标提示卡、数字步骤圆标、定理框、PDF 页码与打印自动展开答案）。 |
| 工作流并发、局部修复与提示词第二批清理 | 已完成（2026-12-25） | `IceRuntime.batch` 改为分段并发（连续只读并行、写/UI 串行）；`ai-review.ts` 支持长回答单坏图示块局部精准修复，`turn.ts` 修复 `repairReply` 4096 截断上限并减少纯咨询句写声称误判；经用户确认完成第二批提示词精简（Ice 回合去掉 P06/P07 冲突旧身份句、保留全部边读边问数据与引用规则，精简 P03 两条冗余规训句）。 |
| 提示词清理（第一批） | 已完成（2026-12-25） | 按用户审核删除：P13「本轮重点」、P17「本轮图形策略」、Ice 回合的 P10 旧资料产出政策、Ice 回合重复的不可信内容句、P03 过时的 `page.controls` 与“只读并行”句；均未新增提示词。清单与逐项后果见 `docs/tasks/ice-prompt-inventory.md`。 |

## 3. 待办 / 缺口（不要忘记）

1. **统一任务记录（P0）**：目前 Ice 有中断检查点与后台任务记录，但课程/备考/英语 Coach 的草稿、口语、测验还没有写入同一套任务记录；恢复时重校验课程范围和权限也未统一。下一步按 `docs/reports/core-personal-agent.md` 的原始建议落地统一 `IceTask` 记录。
2. **英语 Coach 深度接入统一任务记录（P1）**：Coach 已共用引擎与能力清单，但草稿/口语/测验记录仍独立，需接入统一任务记录与恢复。
3. **后台任务增强（P1）**：支持周期任务（每天/每周）、后台任务列表 UI、运行中进度展示；当前结果通过通知中心与 `background.list` 查看。
4. **浏览器操控增强（P1）**：点击后等待 SPA 路由/网络就绪的显式等待；站内受控下载仍由用户确认后导入；登录/跨域 OAuth 仍受顶层域名白名单约束。
5. **记忆蒸馏一期（P2）**：按 `docs/design/memory-distill.md` 推进，另行立项。

## 4. 验证记录（2026-12-25 本轮）

- `npm run check`：1764 files，0 errors / 0 warnings。
- `node scripts/dev.mjs test src/lib/ice/ src/lib/english-coach/ src/components/ice/ src/lib/chat-turn.test.ts src/lib/chat.test.ts src/lib/chat-v1.test.ts src/lib/contract.test.ts`：46 个文件、860 项全部通过。
- `node scripts/dev.mjs test src/lib/ice/browser.test.ts src/lib/ice/background.test.ts`（实测修正后复跑）：2 个文件、9 项全部通过。
- `cargo test --no-default-features`（`src-tauri`）：12 项全部通过（含 `study_browser_view` 3 项）。
- **真实 Dev 桌面实测通过**（2026-12-25 04:00–04:10，WebView2 + 真实 DeepSeek）：
  - 浏览器：`browser.navigate` / `read` / `click` / `fill`（文本域与 `input[type=text]`）/ `find` / `scroll` / back / forward / reload 全部成功，`example.com → iana.org` 跳转与读取正常；真实模型自主完成「打开 → 读取 → 点击 → 再读取」多步任务。
  - 后台任务：`background.schedule`（1 分钟后）由真实 30 秒轮询器自动执行，状态 `scheduled → done`，结果写通知中心；真实模型自主安排任务后 `background.cancel` 成功取消。
  - 跨会话恢复：会话 A 在 `browser.read` 完成后主动取消并落盘检查点；新会话 B 说「继续刚才的任务」后，首次 `ai-forward` 请求体确认注入了会话 A 的任务前缀、`library__open_in_browser` 虚拟工具调用与真实结果、以及「另一个会话中未完成任务的执行记录」宿主提示，模型续做并正确完成，来源与本会话检查点均被清理；普通问候的新会话不会误加载检查点，原检查点仍保留。
  - 实测修复：学习浏览器窗口挂上子 WebView 后 `get_webview_window("study-browser")` 返回 `None` 导致再次打开报重名，已改用 `get_window` 复用窗口；主窗口同类判断一并改为 `get_window("main")`。`browser.fill` 对文件上传框改为中文明确拒绝。
- 尚未做：浏览器 SPA 异步就绪等待；后台周期任务与独立列表 UI；真实聊天 UI 上逐项点击停止的中断演练（本轮以同一条 `sendChatMessageStream` 取消路径验证）。未运行全量 `npm test` / `npm run build`（日常流程不打包）。

## 5. 提示词第一批清理验证（2026-12-25）

- `node scripts/dev.mjs test`（28 个相关测试文件，含全部 `src/lib/ice/*.test.ts`、`companion-policy`、`chat-v1`、`diagram`、`scene3d`、`CompanionPanel`、`ReaderChatPanel` 等）：784 项全部通过。
- `npm run check`：1766 files，0 errors / 0 warnings。
- `npm run build`：成功（11.41s）。
- 附带修复：选区直答轮连续调用被关闭的检索工具时，停滞兜底分支先于选区直答分支命中；已把 `stalledRounds >= 2` 兜底移到选区直答分支之后，修复 `chat-v1.test.ts` 对应断言。
- 未做：真实模型/桌面端重跑、全量 `npm test`；P06/P07 数据解耦、P01 分句删除等第二批未动。
- 第一批影响场景测试（2026-12-25）：用临时场景测试（10 个场景，已按用户要求删除）与既有 6 个相关测试文件共 86 项全部通过；`npm run check` 1767 files，0 errors / 0 warnings。场景与证据见 `docs/reports/claude-ice-prompt-cleanup-2026-12-25.md`。
