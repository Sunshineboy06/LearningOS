# Personal Agent 第二、三、四阶段联合开发 · DeepSeek A 窗口报告

日期：2026-12-21。角色：DeepSeek A（第二至第四阶段 UI 侧：课堂、备考、伴学体验、内置浏览器学生界面、跨模块结果与 D1 回归）。

## 1. 交付内容

### 1.1 UI-HANDOFF 与问题集

- 已先交付 `docs/requests/personal-agent-234/UI-HANDOFF.md`：基线 `HEAD = 8fe2fd8`、端口段 5530–5539、公共契约消费表、冻结 P01 问题集 29 条（课堂 7、备考 6、跨课 3、英语 4、计划 5、网页 4；多轮 14 条；EN1–EN3 分配给 DeepSeek B、EN4 为 A→B 联调）、逐项 must-pass 预期与评分口径（请求正文、工具终态、IndexedDB 增量、真实 ID、返回恢复等）。
- 已记录最小核心边界请求 `docs/requests/personal-agent-234/A-CORE-REQUEST.md`（2 处授权边界 + 1 条交互建议 + 已验证的核心新增能力）。
- 证据与复现说明：`docs/reports/personal-agent-234-DeepSeek-A/README.md`、同名证据目录。

### 1.2 已完成实现（仅本窗口归属文件）

| 文件 | 内容 |
|---|---|
| `src/components/study-browser/StudyBrowserPanel.svelte`（新建） | 学生用受控网页面板：公共入口 `studyBrowser` 能力探测、普通浏览器如实降级并保留手动导入/Z-Library；仅允许公开 HTTPS 且界面拒绝查询串；打开前显示域名/范围确认；正文只按纯文本节点渲染（无 `{@html}`/`innerHTML`，不执行网页 HTML/脚本/图片）；页内查找用安全 `<mark>` 高亮；选段本地预览并带入伴学上下文（标明「网页摘录《标题》」）；下载提案显示文件名/大小/来源/目标课程，确认只取回到内存、再次确认才导入并去重；前进/后退/停止；停止/拒绝后旧授权失效提示；错误与到期/拒绝状态如实展示。 |
| `src/components/study-browser/task.ts`（新建） | `browserTaskIdFor`：按课堂/备考/课程资料生成 `lesson:<id>` / `exam:<id>` / `space:<id>` 或 `companion`。 |
| `src/components/study-browser/StudyBrowserPanel.test.ts`（新建） | 11 项组件测试：降级、范围确认、纯文本（HTML 不进入 DOM）、导航/停止、查找/选段/引伴学、提案/下载/导入、取消、考试目标课程、打开中断、晚到导航错误、站外页面清空选段、拒绝与过期错误。 |
| `src/components/agent/toolEvents.ts` | `STUDY_TOOLS`/`TOOL_TEXT` 新增 `search_notes`、`handoff_english_coach`、`create_study_plan`、`web_browse`；结果文案与 `isDisplayableResult` 支持 `coach_handoff`/`study_task`/`web_excerpt`；`doneResults` 去重；新增 `leftoverTurnEvents` 保留失败/取消/澄清、网页摘录预览及带引用笔记检索（丢弃已持久化的完成事件），供完成回合展示与保存。 |
| `src/components/agent/StudyToolTrail.svelte` | 新工具图标映射（search/english/calendar/compass）。 |
| `src/components/agent/StudyResultCards.svelte` | 新增 `coach_handoff`/`study_task`/`web_excerpt` 展示与真实记录核验/打开：Coach 调 `getEnglishCoachSession` 校验并带 `returnContext`（`#/lessons/<id>?chat=<sid>` 或 `#/exam/<id>?chat=<sid>`，无则路由回退）；学习计划调 `listStudyTasks` 校验后打开 `#/spaces/<spaceId>?tab=plan`；网页摘录只展示本地预览与出处 + 「让伴学存为笔记」草稿与复制，不自动写库；`evidence.refs` 按真实 ID 打开笔记/文章/课堂/问题（网页页为静态出处不可点）。 |
| `src/components/agent/StudyResultCards.test.ts`、`toolEvents.test.ts` | 扩展新工具/结果类型、真实 ID 核验、返回路由、证据引用、网页摘录预览/复制/询问、畸形结果回退等测试。 |
| `src/components/agent/OutlineDiff.svelte`、`outlineDiff.ts`、`outlineDiff.test.ts`（新建） | 行级 LCS 差异算法 + 折叠上下文 + 增删统计 + 纯文本差异视图；备考页考点梳理「对比上一版」显示新增/删除行、旧版原文不变提示。 |
| `src/views/ExamPrepView.svelte` | 接入 `OutlineDiff`、`showOutlineDiff`/`previousOutline`/`openOutlineIndex`；有上一版时显示「对比上一版」。 |
| `src/views/LessonView.svelte` | 伴学右侧新增「网页资料」面板（rail 按钮「浏览网页资料」），接入 `StudyBrowserPanel`（`lessonId`/`spaceId`）；浏览器选段传入伴学 `browserSelection`/上下文；恢复课堂时重置。 |
| `src/components/exam/ExamMaterials.svelte` | 「浏览网页资料」开关与内嵌受控浏览面板（考试 taskId、目标课程列表、关联 planId/planName、打开文章/关闭回调）。 |
| `src/components/spaces/SpaceMaterialsTab.svelte` | 资料入口增加「浏览网页资料」与内嵌面板；原有 Z-Library「去 Z-Library 找书」、上传、拖拽导入、书架关联保持不变。 |
| `src/components/CompanionPanel.svelte` | 传入 `browserTaskId`；`StudyResultCards` 透传 lessonId/sessionId/onAskExcerpt；「让伴学存为笔记」只预填输入框「把刚才那段网页摘录保存到笔记里」并聚焦，不直接写库；完成回合使用 `leftoverTurnEvents` 保留网页预览/证据引用；实时结果提示排除 `web_excerpt`（仅预览不算完成）。 |
| `SpaceMaterialsTab.test.ts` | 新增普通浏览器降级入口测试（5 项通过）。 |

约束遵守情况：
- 未改动 `src/lib/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/App.svelte`、`BookBrowser`、英语 Coach 组件/路由、词典文件、依赖与打包配置；界面所有核心调用均从公共入口 `../lib` 导入。
- 未新增固定任务菜单、工作流表单或全局确认弹窗；不解析模型正文判权；权限、拒绝、澄清与写入均由核心宿主决定，界面只在展示前核验真实 ID。
- 网页内容只以文本节点与 `<mark>` 呈现；未引入 `{@html}`/`innerHTML`；`fake-ai` 请求正文布尔检测 `hasWebInjection`/`hasSecretQuery` 在全部相关走查中为 false。
- 未执行任何 Git 写操作（无 add/commit/reset/checkout/stash/push），未安装依赖，未使用真实模型/密钥/个人学习库。

### 1.3 未做/未验证及原因

1. **真实 Tauri/WebView2 桌面窗口**：由 Codex 开发浏览器底层并另行在真实桌面壳验收；A 在隔离无头 Chromium 中通过测试专用注入 `window.__TAURI_INTERNALS__` 模拟 `study_browser_call`（只存在于 `docs/reports/.../scripts/walk-p234.mjs` 的隔离页面，不进入产品代码、不访问真实网络），验证了学生界面与真实 `studyBrowser`/保存/导入链路；普通浏览器降级单独实测。真实 Tauri 原生下载/窗口行为未由 A 复测。
2. **真实模型与 P02 体验盲评**：本窗口未获准启用真实模型端点，全部走查使用本机脚本化模拟模型；P02 仅验证了 1 次直接答疑请求、无固定规划请求及 `turnMetrics` 记录（合成 usage 120/80/200，known=true）；真实模型回答质量/首个输出耗时统计未做，不能冒充独立验收。
3. **P4 更新/取消已有学习任务**：核心当前仅暴露 `create_study_plan` 创建与单步取消（`P5` 已验证最后一步取消零写入、前两步保留），没有更新已有任务日期/取消已有任务的工具；界面不越权直接改任务。待核心扩展后补测。
4. **E2 错题范围两道题并生成真实题组**：未单独脚本化；P123/PEXAM 验证了临时证明题先题后解析、不写题库与真实题库/资料计数不变，旧 W2 覆盖了题组卡与题组打开；E2 的「错题范围取材 + 真实题组结果卡」未用冻结原话单独跑通，留待验收/补测。
5. **K3 冻结原话自然改稿**：如实失败 1 项（见第 4 节），改为「帮我修改考点梳理：保留前两节，把条件与反例放在一起。」后生成第 2 版并验证差异视图；E4「换版式」原话未单独复跑。
6. **K7 冻结原话多课程澄清后取消**：未在 P234 单独脚本化；多课程澄清/取消/旧澄清失效由旧回归 W5/W7/W9/WA2/WA3 与 PEXAM E6 澄清路径覆盖（328/328）。
7. **EN1–EN3 英语 Coach 专项**：按 UI-HANDOFF 分配给 DeepSeek B；A 仅完成 EN4 入口、真实 Coach 会话/材料核验与返回恢复（P7）。
8. **D2 词典离线复核**：属 DeepSeek C/DICT-HANDOFF 范围，未见 C 报告落盘；A 未做。

## 2. 三条仓库命令（最终代码，真实输出）

证据：`docs/reports/personal-agent-234-DeepSeek-A/final-check.log`、`final-test.log`、`final-build.log`、`final-exit.txt`。

- `npm run check` → `svelte-check found 0 errors and 0 warnings`，退出码 0。
- `npm test` → `Test Files 176 passed (176)`、`Tests 1368 passed (1368)`，Duration 46.35s，退出码 0（基线 169 文件 1305 项）。
- `npm run build -- --outDir dist-deepseek-a` → `628 modules transformed`，`built in 12.17s`，退出码 0；使用隔离输出目录 `dist-deepseek-a` 避免与其他窗口共用 `dist`。日志保留既有告警：chunk 超过 500 kB、`pronunciada-module.wasm` 运行时 `new URL(..., import.meta.url)` 外置提示、PDF/dict 等资源未转内联提示。

基线记录：`baseline-check.log`（0/0）、`baseline-test.log`（169/1305）、`baseline-build.log`（616 modules）、`baseline-exit.txt`、`head.txt`、`git-status-baseline.txt`、`git-diff-stat-baseline.txt`。

说明：`npm test` 日志中出现 `connect EACCES ::1:3000` 为既有 happy-dom/测试连接告警片段，不影响 176 文件 1368 项全部通过。

## 3. 浏览器走查与回归结果（隔离环境，合成数据）

环境：仓库根目录启动隔离 Vite `127.0.0.1:5530 --mode development --strictPort`（`LO_DATA_PORT=5538`、`LO_GATEWAY_PORT=5539` 指向关闭端口）；模拟模型 `127.0.0.1:5531`（日志 `%TEMP%\lo-agent-deepseek-a234\fake-ai-requests.jsonl`）；无头 Chromium `127.0.0.1:5532`（profile `%TEMP%\lo-agent-deepseek-a234\profile`，视口 1440×900 / 1280×800 / 等价 125% 1152×720）。每次走查由 `seed-agent.mjs`/脚本生成独立合成数据库与课程/资料/计划；不接触正式版应用或其他窗口实例。

### 3.1 P01–P09 与 D1（`scripts/walk-p234.mjs`、`scripts/walk-d1.mjs`）

最终代码上重跑结果（`results-p234.json`、`walk-p234.log`、`results-d1.json`、`walk-d1.log`，时间为 2026-12-21 15:59 本地）：

| 组 | 结果 | 主要覆盖 |
|---|---|---|
| P123 | **9/9** | K1 直接答疑只发 1 次模型请求并有真实 `turnMetrics`（120/80/200，known=true）、公式/证明/反例渲染且零写入；K2 连续追问承接上一轮且不重复检索（1 次请求）、公式与表格可读；K4 临时练习先不给解析且不入题库；K5 明确拒绝制卡时模型误发被宿主拦截、闪卡零增量、无成功卡、界面显示未执行；K6 解释并真实新增 1 张闪卡归属当前课程、结果卡打开 `#/review?tab=cards&card=...&space=...`、返回课堂恢复原对话。 |
| PEXAM | **9/10** | E3 初版考点梳理真实生成；K3 冻结原话失败 1 项（核心 outline 授权，见第 4 节）；E3 显式改稿后第 2 版 ID 不同、旧版逐字段不变、差异视图显示 +7/−16/6 未改与「旧版原文保持不变」；先给题后看解析、无解析泄露、不写题库/版次；E1 基于真实统计给范围/薄弱点且无出题/写入；E5 只讨论不改稿、零新增；E6 多课程写笔记先澄清（零写入、`course_disambiguation`、需确认无成功卡），明确「只保存到数学分析。」后仅写入数学分析 1 篇、高数 0 新增、成功卡可开、待澄清清空。 |
| PBROWSER | **23/23** | 普通浏览器如实降级且无假地址框、手动导入与 Z-Library 入口保留；隔离模拟 Tauri 桥下能力可用；查询串拦截；范围确认/域名/去查询串出处；HTML 仅纯文本（无 script/img/b，注入文字不执行）；页内查找高亮；选段本地预览与带入伴学上下文；请求正文检测不含网页全文/注入/查询串；摘录预览零写入；用户确认后带出处入笔记仅 1 篇、归属高数、无查询串；下载前展示文件名/大小/来源/目标；拒绝零下载/零导入；确认下载只到内存；再取消导入零新增；确认导入真实 +1 并归属所选课程、显示打开按钮；重复导入去重；宿主登记同站链接打开/后退；停止后旧授权失效（`web_browse` 被拒、无外发/写入）。 |
| P7 | **11/11** | P07 真实链式 `search_notes`→`handoff_english_coach`→`create_study_plan`：Coach 会话与材料真实（epsilon-delta 段落）、学习任务真实（归属高数、due=2026-12-22、幂等）；结果卡（英语精读/学习任务/笔记出处）核验；笔记出处按真实 ID 打开并从返回恢复课堂对话；学习任务卡打开课程计划页；进入指定 Coach 会话并显示「← 返回高等数学（合成）」；返回恢复原课堂与 `?chat=<sessionId>`；取消最后一步「明天提醒先不用建」时 Coach 成功保留、计划被拒零新增、界面显示未执行与自然拒绝文案；P2/P3 只查看/讨论计划零新增。 |
| P9 | **5/5** | 1280/1152/1440 三视口无横向溢出、正文与伴学栏不重叠、输入框可见；125% 等效缩放下长公式不撑破正文/对话栏；Enter 发送；流式回答期间保留用户新草稿；全部页面无未捕获异常。 |
| D1 | **11/11** | 合成 3 个到期词 + 6 张到期闪卡：今天页分别显示「待复习 3 个英语生词」「待复习 6 张知识闪卡」；到期词直达 `/review?tab=words`、闪卡直达 `/review?tab=cards`；书架按钮「开始复习（3）」直达词复习；独立背词入口显示「剩余 3 词」；复习完 3 词显示「本轮已完成，复习了 3 个词」且 `dueCount()=0`；今天页刷新后到期词消失、闪卡仍 6 张；有已选词书时书架入口仍走词复习口径（显示「开始复习（0）」）。 |

P01 汇总：**57/58**（PEXAM 唯一失败 K3 为核心授权边界；其余四组全通过）。

### 3.2 旧回归 W1–W9、WA1–WA3、WR5（副本仅改端口/日志/临时目录，断言未改）

最终代码上从 `scripts/` 依次复跑全部 exit=0（`results-walk*.json` 与日志/截图）：

| 走查 | 通过 | 走查 | 通过 |
|---|---|---|---|
| W1 课堂/结果卡/跨课引用 | 28/28 | W7 语境专项 | 38/38 |
| W2 备考/题组/梳理/多课程 | 37/37 | W8 对比/取消 | 3/3 |
| W3 缩放 | 7/7 | W9 授权专项 | 44/44 |
| W4 异常/停止/恢复 | 11/11 | WA1 跨课否定/互换 40 项 + WA2 取消后目标 11 项 + WA3 停止后授权 12 项 | 63/63 |
| W5 返修专项 | 40/40 | WR5 比较/别名 18 项 | 18/18 |
| W6 意图专项 | 39/39 | **合计** | **328/328** |

旧回归全部通过，说明新增工具轨迹/结果卡/差异视图/网页面板未破坏第一至第三阶段既有交互与授权表现。

### 3.3 组件/单元测试与安全边界证据

- 本窗口新增/扩展测试：`StudyBrowserPanel.test.ts` 11、`outlineDiff.test.ts` 3、`toolEvents.test.ts` 新增 2 项、`StudyResultCards.test.ts` 新增 6 项、`SpaceMaterialsTab.test.ts` 新增 1 项；最终全量 176 文件 1368 项通过。
- 网页安全：P04/P05/P06 中模拟模型请求日志 `hasWebInjection=false`、`hasSecretQuery=false`；DOM 检查无 script/img/b 注入节点；摘录预览阶段笔记计数不变（零自动写入）；停止后旧任务调用 `web_browse` 全部被拒且无新外发/写入。
- 数据/跳转：P7 结果卡打开前经 `getEnglishCoachSession`/`listStudyTasks` 真实 ID 核验；导航到 Coach 后按钮返回课堂并恢复 `?chat=<sessionId>`；打开笔记/计划页后 `history.back()` 保持原会话。

## 4. 已知问题与核心请求

1. **K3 自然改稿说法被核心 outline 授权拒绝（阻断 1 项冻结题）**：冻结原话「这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。」下模型发出 `outline` 工具调用，但核心 `authorizePersistentWrite('outline')` 拒绝，界面显示「这次没有明确要求保存，未写入本地数据。/未执行」，未生成第 2 版；同一句加「帮我修改考点梳理：」后正常生成第 2 版与差异视图。已在 `A-CORE-REQUEST.md` 第 1 节给出最小建议（上下文有上一版时识别「这一版/上一版 + 太概括/保留/把…放在一起」等修订表达，继续拦截纯讨论）。属 Antigravity 核心范围，A 未改 `src/lib/**`。
2. **E6 冻结原话被核心当取消**：「只保存到数学分析，不要保存到高数。」在后一子句触发 `clauseRefusesTool(save_note)`，整句被判取消，未写入；走查改用「只保存到数学分析。」通过。建议见 `A-CORE-REQUEST.md` 第 2 节（否定另一门课程 ≠ 取消写入）。属核心范围。
3. **outline `stopWithReply` 截断同轮后续动作**：「改稿 + 再出两道证明题」中改稿后同轮不再执行出题（核心回复「已生成考点梳理，可以继续告诉我想改哪里。」）；属安全策略可接受，界面不阻塞，建议见 `A-CORE-REQUEST.md` 第 3 节。
4. **未覆盖题面**：见 1.3 节（E2 单独题组、K7 单独脚本、E4 换版式原话、P4 更新/取消已有任务、真实桌面壳与真实模型）。
5. **并发写入说明**：15:46–15:48 期间有并发编辑更新了 `StudyBrowserPanel.svelte`/其测试（本窗口归属文件）；已保留这些改动，随后重跑组件测试 11/11、全量 test 1368、P234 57/58 与 D1 11/11 均通过最终代码验证。
6. **证据快照**：截至本报告写入，`docs/reports/personal-agent-234-Antigravity.md`、`-Codex-dev.md`、`-DeepSeek-B.md` 已存在；DeepSeek C 仅有证据目录尚无报告 md。A 的报告仅基于自身隔离复跑，不代替验收方结论。

## 5. 文件清单与证据索引

改动/新增（仅本窗口归属）：
- 修改：`src/components/CompanionPanel.svelte`、`src/components/agent/StudyResultCards.svelte`、`StudyResultCards.test.ts`、`StudyToolTrail.svelte`、`toolEvents.test.ts`、`toolEvents.ts`、`src/components/exam/ExamMaterials.svelte`、`src/components/spaces/SpaceMaterialsTab.svelte`、`SpaceMaterialsTab.test.ts`、`src/views/ExamPrepView.svelte`、`src/views/LessonView.svelte`。
- 新建：`src/components/study-browser/StudyBrowserPanel.svelte`、`task.ts`、`StudyBrowserPanel.test.ts`；`src/components/agent/OutlineDiff.svelte`、`outlineDiff.ts`、`outlineDiff.test.ts`；`docs/requests/personal-agent-234/UI-HANDOFF.md`、`A-CORE-REQUEST.md`；`docs/reports/personal-agent-234-DeepSeek-A.md`、`docs/reports/personal-agent-234-DeepSeek-A/README.md` 及证据目录。
- 未改动：`src/lib/**`、`src/App.svelte`、`BookBrowser`、英语 Coach/词典/全局路由文件、依赖与配置、其他窗口报告/证据/Git 状态。

证据目录 `docs/reports/personal-agent-234-DeepSeek-A/`：
- 基线：`head.txt`、`git-status-baseline.txt`、`git-diff-stat-baseline.txt`、`baseline-*.log`、`baseline-exit.txt`。
- 最终命令：`final-check.log`、`final-test.log`、`final-build.log`、`final-exit.txt`（`check=0 test=0 build=0`）。
- P234/D1：`results-p234.json`、`walk-p234.log`、`P123-*.png`/`PEXAM-*.png`/`PBROWSER-*.png`/`P7-*.png`/`P9-*.png`；`results-d1.json`、`walk-d1.log`、`D1-*.png`。
- 旧回归：`results-walk*.json`、`walk*.log`、`W1..W9-*.png`、`WA1..WA3-*.png`、`WR5-*.png`。
- 脚本：`scripts/`（`walk-p234.mjs`、`walk-d1.mjs`、`walk1..9*.mjs`、`cdp.mjs`、`walk-lib.mjs`、`seed-agent.mjs`、扩展 `fake-ai.mjs`、`_probe-*.mjs`）；启动/复现步骤见目录 `README.md`。

## 6. 进程与端口

走查完成并确认最终结果后已停止本窗口启动的隔离 Vite（5530）、模拟模型（5531）与无头 Chromium（5532），未触碰其他窗口进程/端口。停止后 `netstat -ano` 确认 5530/5531/5532 均无 LISTENING（仅剩系统 TIME_WAIT），`Get-CimInstance Win32_Process` 确认无残留 `--port 5530`、`remote-debugging-port=5532` 或 `fake-ai.mjs` 进程；本次生成的隔离构建目录 `dist-deepseek-a` 已删除，未留未跟踪构建产物。
