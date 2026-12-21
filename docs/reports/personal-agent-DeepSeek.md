# Learning OS · 个人学习 Agent 界面交付报告（DeepSeek）

> **返修说明（2026-12-21）**：Codex 验收后按 `docs/requests/personal-agent/REWORK.md` 进行针对性返修，内容与最新自测/走查证据见 `docs/reports/personal-agent-rework-DeepSeek.md`。本报告保留首轮交付记录；其中多课程考点资料归属、宿主拒绝/澄清展示与消息保存失败重试相关描述以返修报告及当前源码为准。

> **范围声明**：本报告对应 `docs/requests/personal-agent/DEEPSEEK.md` 的 D1–D3，负责伴学对话体验、课程与备考使用体验升级及 Agent 工具结果界面。未修改 `src/lib/**`、`src/App.svelte`、全局路由、全局样式、英语、桌面壳、依赖、打包配置，也未改动 Git 状态。核心接口全部经 `src/lib/index.ts` 公共入口消费；测试与走查使用隔离数据库/隔离 Vite 5299/全新无头 Chromium 临时用户目录和本机模拟模型端点，不读取真实用户库、安装版个人数据、云或签名凭据。

## 一、实际完成内容

### D1 对话体验

- **自然输入与既有能力保留**：保留自然语言输入、选中文段追问、附件、停止、撤回修改、重新发送、五种思考方式、公式/Markdown/图示流式渲染与来源引用；未新增固定任务栏、命令前缀、工具选择器或权限开关；欢迎示例保持原样。
- **学习动作进度（复用 `onTaskProgress` + `onToolEvent`）**：
  - 新增 `src/components/agent/toolEvents.ts`、`StudyToolTrail.svelte`：实时事件按 `callId` 合并（先到终态为准，忽略重复/晚到/无效事件），显示正在执行的动作、简短结果或明确失败原因；校验并转义纯文本，不解析模型文字执行操作，不显示内部指令、思维过程或素材全文。
  - 进度位于 `.log` 消息流内，不遮挡底部输入框；仅当读者贴近底部时跟随，用户向上阅读不被抢滚动。
  - 完成后清空临时运行事件，改用持久化 `ChatMessage.studyResults` 展示；停止/断网/失败时把未终结动作收敛为 `cancelled`，已成功的动作结果仍以可打开卡片保留。
- **持久化真实结果卡**：新增 `src/components/agent/StudyResultCards.svelte`，在 `CompanionPanel` 历史消息与当前消息统一渲染笔记、闪卡、考点梳理、题组与证据摘要；旧 `examSheetId` 与新结果按 `id` 去重为一张卡；点击前通过公共接口重新解析真实目标（`getNote` / `getFlashcard` / `listExamSheets` / `getExamPlan`+`listQuestions`），已删除或不可读时给出中文失效提示且绝不打开同名诱饵记录。
- **多动作、部分成功与失败恢复**：
  - 多写工具消息中成功部分持久化展示，失败步骤显示明确未完成原因；断网/失败/停止/晚到回调不会把结果或进度写入当前另一会话。
  - 切换课堂/考试或关闭伴学面板时中止在途请求并递增会话/发送令牌，旧回调不再影响新会话。
  - 断网或失败后「撤回修改」恢复原话继续编辑；若输入框已有新草稿，则保留在草稿条中，可一键「换回草稿」，不丢新输入。
- **今日任务与找书**：继续由用户点击触发（`SuggestedTask`、`BookBrowser`），未自动打开网站或写入计划。

### D2 课程与备考

- **课堂（`LessonView.svelte` + `CompanionPanel`）**：
  - 出处标签区分「本讲 / 本讲课件 / 本课程资料 / 同课其他讲 / 跨课引用」；本讲出处点击在课堂内打开对应课件页；跨课引用只读跳转阅读器或外课课堂，不改变当前课堂的课件归属与记录。
  - 选中文本后伴学上下文行如实显示材料名、页码与选中内容；从笔记/闪卡结果打开真实页面后，浏览器返回可恢复原课堂、已打开的课件页与聊天记录（课堂标签页与页码本地持久化）。
- **备考（`ExamPrepView.svelte` + `CompanionPanel`）**：
  - 保留自然改稿、原版/新版并存、版本选择器打开指定历史版本与打印 / 存为 PDF；普通讨论（先别动）不触发新版本；改稿使用当前选中的历史版本作为底稿。
  - 多课程考试在伴学上下文展示全部课程名称与归属确认提示；未把第一门课作为默认写入目标传给工具，跨课程写入由核心按契约澄清（浏览器实测未产生任何笔记写入）。
  - **题组练习**：扩展 `ExamPractice.svelte` 的 `questionSet` 模式，复用 `ExamPractice` 与 `QuestionInput`，按结果返回的 `questionIds` 顺序逐题呈现，先作答再显示反馈、参考答案、出处与解析；不调用生成、诊断、模考、交卷接口。题目部分被删时显示实际可用数量并继续剩余题；全部被删时明确提示失效。结果卡标注「已存入题库」，与只在对话中展示的临时题明确区分。
- **资料空态**：`SpaceMaterialsTab` 与 `ExamMaterials` 的空态保留本地导入与现有 Z-Library 入口；`BookBrowser` 仅用户点击后通过既有 `openBookBrowser(term)` 打开，建议书名时显示实际发送的书名；`SpaceMaterialsTab.test.ts` 新增“仅点击才打开”断言。

### D3 测试、走查与交付

- 组件级失败与恢复测试及相关组件测试全部通过（详见第二节）。
- 使用隔离环境完成四组浏览器桌面视口走查（模拟模型），证据保存在 `docs/reports/personal-agent-DeepSeek/`。
- 三条仓库命令独立运行通过（详见第三节）。

## 二、A01–A14 界面断言覆盖与可见记录

> 说明：核心侧断言（工具循环、外发目标、注入拦截、幂等、回滚等）由 Antigravity 在 `docs/reports/personal-agent-Antigravity.md` 记录，本报告仅记录界面侧实际执行与证据。模型全部为本机模拟端点（SSE/JSON），不代表真实大模型的自然语言理解能力。

| 编号 | 界面侧实际验证内容 | 结果与证据 |
|---|---|---|
| A01 | 课堂正常提问：仅 1 轮自然回答，保留公式/表格/出处，无工具动作条、无额外分类请求；页面不横向溢出 | `results-walk1.json`（PASS ×6）；截图 `W1-02-answer-formula-table.png`；`CompanionPanel.test.ts` 自然输入用例 |
| A02 | 课堂“和数学分析那节课的定义对照一下。”：来源标「跨课引用」并显示真实课程名/课堂；点击跨课来源只读跳转外课阅读页/课堂；当前课堂与外课记录均未被改写；返回恢复原课堂、第 2 页课件与聊天 | `results-walk1.json`（PASS ×7）；截图 `W1-09-cross-course-citation.png`、`W1-09b-cross-article-reader.png`、`W1-09c-cross-lesson-page.png` |
| A03 | 保存笔记动作（`save_note`）进度与结果卡；笔记真实落库且内容来自上一轮回答；点击进入真实笔记页并定位正确 `note=<id>`；返回/刷新仍可定位；多动作顺序执行（保存笔记→制卡） | `results-walk1.json`（笔记落库、打开笔记、返回恢复、刷新恢复全部 PASS）；`W1-04-persisted-results.png`、`W1-05-note-page.png`、`W1-11-reload-history.png`；`CompanionPanel.test.ts` 工具进度/持久化结果用例 |
| A04 | 临时题只在对话中展示、不生成入库题组卡、不写题库；制卡结果卡可打开指定卡片（未到期也可查看）；失败/取消不产生写入 | `results-walk2.json`（临时题两项 PASS）；`W2-05-temp-question.png`；`results-walk1.json`（打开闪卡 PASS）；`W1-06-card-page.png` |
| A05 | 旧版选择（第 1 版）→ 自然改稿：生成新版第 3 版，第 1/2 版原样保留；模拟模型请求日志证明底稿为当前选中旧版（`hasBaseV1=true, hasBaseV2=false, isRevision=true`）；旧 `examSheetId` 与新结果去重为 1 张卡；新版自动打开；切回历史版本查看；打印/存为 PDF 调用；讨论“先别动”不新增版本 | `results-walk2.json`（PASS ×10）；截图 `W2-06-outline-new-version.png`、`W2-07-outline-discussion.png`；组件测试 `ExamPrepView.test.ts` 既有自然改稿用例仍通过 |
| A06 | “帮我分析一下我的错题和薄弱点。”：执行 `exam_overview`，进度标签“已查备考概览（2 道错题）”，回答依据真实错题数 2 道；不产生额外分类请求；空数据/不虚构薄弱点由核心返回的提示与 UI 原样呈现 | `results-walk2.json`（PASS ×3）；截图 `W2-01-overview-progress.png`；核心断言见 Antigravity 报告 A06 |
| A07 | “随便考我一道，不入库。”只口头出题；随后“另外出两道极限证明题加入题库，一题一题练。”：进度“正在出 2 道题并加入题库…”，真实题库新增 2 道 `short_answer`，消息持久化 `questionIds` 与题库真实记录一致，模拟模型子调用只发生 1 次；结果卡标「已存入题库」；点击“开始练习”按返回顺序只练这 2 道，不启动诊断/模考、不交卷；作答前无解析，提交后显示解析（含 MathML 公式），逐题推进并显示实际题数/答对数；部分题目被删的提示由 `ExamPractice.questionSet.test.ts` 覆盖 | `results-walk2.json`（PASS ×13）；截图 `W2-02-question-progress.png`、`W2-03-question-set.png`、`W2-04-question-feedback.png`、`W2-05-temp-question.png`；`ExamPractice.questionSet.test.ts`（4 tests） |
| A08 | 资料空态保留本地导入与 Z-Library 入口，按钮不自动打开，仅点击才调用 `openBookBrowser('')`；建议书名场景点击发送真实书名（`CompanionPanel.test.ts`）；空考试 Z-Library 与导入归属（`ExamPrepView.test.ts` 既有用例）；练习/对话无模型时仍可阅读、记笔记和已有练习 | `SpaceMaterialsTab.test.ts`（4 tests）；`CompanionPanel.test.ts`；`ExamPrepView.test.ts`（8 tests） |
| A09 | 界面不硬编码固定问句；模拟模型验证了表内与表外口语链路（见下方“自然说法与模拟边界”）；多课程联考未指明归属时先询问并点名两门课程，未写第一门课 | `results-walk2.json`（多课程两项 PASS）；`W2-08-multicourse-context.png`、`W2-09-multicourse-clarify.png`；核心 A09 组合测试见 Antigravity 报告 |
| A10 | 工具事件标签/消息仅按纯文本渲染（含 `<img onerror>` 样例在组件测试中不生成元素、不执行）；界面不解析模型文字执行操作、不拼接任意路由；越权工具/伪造 ID/多余参数由核心拦截 | `toolEvents.test.ts`（纯文本截断/校验）、`CompanionPanel.test.ts`（失败理由含 HTML 不生成元素）；核心 A10 由 Antigravity 测试覆盖 |
| A11 | 界面使用既有模型设置/渠道，不自动改发或拼接外链；选定服务商由核心绑定；浏览器走查只指向本机模拟端点 5998 | 核心 A11 由 Antigravity 测试覆盖；界面无新增外发入口 |
| A12 | 浏览器实测：流式回答中“停止”后回到可发送状态、原问题保留、半截回答不落库；断开模拟端点后中文错误+重新发送/撤回修改；恢复原话且保留新草稿并可换回；切走课堂时在途请求中止且晚到回答未写入/未显示。组件测试另覆盖关闭面板中止、切换课堂/会话晚到事件与结果隔离、失败后原地重试不重复结果卡 | `results-walk4.json`（11/11 PASS）；截图 `W4-01-stopped-turn.png`、`W4-02-network-failure.png`、`W4-03-restore-keep-draft.png`、`W4-04-switched-lesson.png`；`CompanionPanel.test.ts`（16 tests） |
| A13 | 界面侧：版本选择/打印/原版保留/讨论不新增版本；写失败不显示成功；刷新/重开历史结果卡仍可重新解析；手改原件保护与版本事务由核心负责 | `results-walk2.json`（版本与讨论 PASS）；`ExamPrepView.test.ts`；核心 A13 见 Antigravity 报告 |
| A14 | 窄侧栏长公式、长表格、多结果、历史重开：1440×900、1280×800、125% 页面缩放（CSS 视口 1152×720）均无整页/侧栏横向溢出，输入区不被遮挡；版本选择器与打印按钮完整可见；真实出处跳转保持布局；英语/导航/阅读/备考回归由全量测试覆盖 | `results-walk1.json`、`results-walk2.json`、`results-walk3.json`（7/7 PASS）；截图 `W1-02`、`W3-02-zoom-answer-formula-table.png`、`W3-03-zoom-material-page2.png`、`W3-04-zoom-exam-versions.png`；全量 `npm test` 169 文件 1282 项通过 |

### 表外自然说法（模拟模型）

本轮界面走查与组件测试使用了任务表外的自然说法（均由模拟模型按脚本返回，仅证明程序链路与界面状态，不代表真实模型理解能力）：

1. “把刚才那段存成笔记，再做一张卡” → 一句内顺序触发 `save_note` → `make_card` 两个动作，结果卡分别展示且真实落库；
2. “请解释一下差商极限的定义。”+“把刚才那段存成笔记”（多课程联考未指明归属）→ 模型调用 `save_note` 无 `courseName`，核心按策略拦截并追问，两门课程名均展示，0 写入；
3. “慢慢讲一下这一步。”/“慢慢讲一下极限的证明。” → 长回答流式与中止/切课场景，停止后不落半截回答、切课不泄漏到另一课堂。

## 三、三条仓库命令实际结果

在隔离走查服务停止并确认核心/UI 文件稳定后独立运行（仓库根目录，Windows，2026-12-21）：

| 命令 | 退出码 | 实际输出摘要 |
|---|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` |
| `npm test` | 0 | `Test Files 169 passed (169)`，`Tests 1282 passed (1282)`，`Duration 19.16s`（含 `contract.test.ts`、`agent.test.ts` 13 项与本次新增 UI 测试） |
| `npm run build` | 0 | `✓ 615 modules transformed.` `✓ built in 8.21s`；保留既有提示：`pronunciada-module.wasm` 运行时解析、`Module "module" externalized`、`pdf` 414.89 kB 与 `index` 448.23 kB 超过 400 kB 的分块告警；本次未改动打包配置与依赖 |

## 四、隔离走查环境与证据

- 服务：Vite 开发服务 `127.0.0.1:5299 --mode development`，`LO_DATA_PORT=5996`、`LO_GATEWAY_PORT=5997`（关闭端口，不连接正式版 5180/5190 或本机真实数据服务）。
- 浏览器：全新临时用户目录的无头 Chromium（`chromium-1248/chrome-win64`，CDP 9335），每个场景新建独立 browser context；未使用本机安装版或个人浏览器配置。
- 数据：页面内通过 `import('/src/lib/index.ts')` 与 `/src/lib/db.ts` 写入合成课程「高等数学（合成）」「数学分析（合成）」、课件两页、课堂笔记、两版旧考点、3 道题、2 道错题、多课程联考等；未读取真实用户库。
- 模型：本机模拟 OpenAI 兼容端点 `127.0.0.1:5998`，经 Vite 既有 `/local-ai/5998` 转发；按脚本输出 SSE 流式 Markdown、工具控制块和题目/考点生成 JSON，并记录请求类别/底稿标记用于断言（不保留真实凭据）。
- 走查结果汇总（详见 `docs/reports/personal-agent-DeepSeek/`）：
  - `results-walk1.json`：课堂流（1440×900 CSS 视口）**28/28 PASS**；
  - `results-walk2.json`：备考流（1280×800 CSS 视口）**35/35 PASS**；
  - `results-walk3.json`：响应式与 125% 页面缩放（1152×720 CSS 视口）**7/7 PASS**；
  - `results-walk4.json`：停止、断网失败恢复、草稿保留、切换课堂晚到回调（1280×800 CSS 视口）**11/11 PASS**。
  - 共 81 项浏览器检查通过，页面无未捕获异常。
- 组件/测试证据：`src/components/agent/toolEvents.test.ts`（5）、`StudyResultCards.test.ts`（7）、`CompanionPanel.test.ts`（16）、`src/components/exam/ExamPractice.questionSet.test.ts`（4）、`src/views/LessonView.test.ts`（2）、`ExamPrepView.test.ts`（8）、`SpaceMaterialsTab.test.ts`（4）等全部通过。

## 五、未完成项、已知问题与范围限制

1. **桌面壳实际运行未做**：本轮运行环境为隔离 Vite + 无头 Chromium 桌面视口（1440×900、1280×800、125% 缩放），未启动真实 Tauri 安装版/Beta 桌面壳，不改动安装版或真实桌面数据；桌面原生窗口交互（如 Tauri 缩放/找书独立 WebView）仍需 Codex 独立验收或真实桌面环境复核。
2. **真实大模型未接入**：所有对话、工具调用与出题/改稿都经本机模拟模型驱动；模拟返回只能证明事件、持久化、真实记录解析与界面链路，真实模型是否稳定选择工具、多课程口语消歧与自然语言表现未验证。
3. **多课程考点资料同步目标（首轮遗留，已在返修解决）**：核心返修后多课程考试默认仅保存在本次备考，只有明确指定有效课程（`targetSpaceId`/自然语言）才同步；界面按真实 `getExamOutlineMaterial` 映射显示实际目标、旧映射与历史版本差异，不再预告或显示默认同步到第一门课。详见 `docs/reports/personal-agent-rework-DeepSeek.md`。
4. **核心既有错误文案**：断网/请求被拦截时核心 `ai.ts` 返回含“第三方服务还需要允许浏览器跨域访问（CORS）”的中文提示，界面按原样展示；本轮未改核心文案。
5. **未验证项**：A10/A11/A13 的核心安全与并发断言由 Antigravity 自测并由 Codex 独立复核；本报告不将其视为独立验收结论。测试中 `LessonView.test.ts` 直接导入 `db` 初始化隔离数据，与仓库既有测试一致，生产组件无深层导入。
6. **未修改项**：未修改 `src/lib/**`、`src/App.svelte`、全局路由、全局样式、英语、桌面壳、依赖、`package.json` 或 Git 状态；未安装/升级依赖；未访问真实用户库、外部网络或云凭据。

## 六、请求

- 无阻断性接口请求。公共类型 `StudyTool` / `StudyResult` / `StudyToolEvent`、`ChatMessage.studyResults`、`SendChatMessageStreamParams.onToolEvent` 已由 Antigravity 在 `CORE-HANDOFF.md` 交付并经公共入口导出，界面已完成真实接线与联调确认。
- 仅建议协调者评估第五节第 3 条（多课程考试考点资料默认同步到第一门课程的规则）。
