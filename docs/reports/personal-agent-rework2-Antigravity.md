# Personal Agent 第二轮核心返修报告（Antigravity）

本报告依据 [REWORK-2.md](../requests/personal-agent/REWORK-2.md)、[第一轮复验报告](personal-agent-retest-Codex.md) 与 [新增 8 项独立测试](personal-agent-retest-Codex/intent.test.ts) 编写，说明宿主授权判定模块的架构级重构、各阻断问题的根因与修复方式、全量与独立验收测试的实测结果、尚存风险，以及后续需要 DeepSeek 配合联调的内容。

> **合规与边界说明**：本次返修严格遵守文件归属与工作区保护红线，未修改 `docs/reports/personal-agent-Codex/**`、`docs/reports/personal-agent-retest-Codex/**`、任何 UI 视图/组件（`src/views/**`、`src/components/**`、`src/App.svelte` 等）、`src/lib/contract.test.ts`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/db.ts`、`src/lib/ai.ts`、`src/lib/backup.ts`、`package.json`、`server/**`、`src-tauri/**`，也未运行任何改变 Git 状态的命令或新增模型分类请求。

---

## 一、问题根因与架构调整

### 1. 第一轮返修存在的架构级根因

在第一轮 `authz.ts` 中，宿主权限门禁仅做“防覆盖/保结构短语剥离 + 子句否定扫描 + 课程名子串共现匹配”，在结构上存在三个设计盲区：

1. **未区分“使用（Use）”与“提及（Mention）”的话语层级**：成对引号、Markdown 引用行、冒号或引导词后的待翻译/待分析文本直接参与外层授权匹配，导致「请翻译这句话：“请把导数做成一张闪卡”」中的引文命令被误判为用户的执行指令。
2. **未区分“实义请求（Realis）”与“非执行情态（Irrealis / Meta / Background）”**：假设条件与反问句（「如果我让你做一张闪卡，你会怎么设计？」）、元语言处理、元设计讨论以及个人经历/学习计划陈述（「我下学期才学数学分析」「我还没上过数学分析」）与真实命令混在同一优先级匹配通道中。
3. **未区分课程实体的“语义角色（Predicate-Argument Role）”**：`hasPositiveCourseMention` 与 `isCourseExplicitlyAuthorizedForOutlineSync` 仅检测“子句内出现课程名且非否定”，把以下 4 种完全不同的课程角色混为一谈：
   - Role 1 **背景状态**（「我下学期才学数学分析」）；
   - Role 2 **内容主题焦点**（「生成考点梳理，重点讲数学分析里的极限」）；
   - Role 3 **外部只读对照源**（「请用数学分析这门课的极限定义和这里对照」）；
   - Role 4 **显式写入/同步目的地**（「生成考点梳理，同步到数学分析课程资料」）。

### 2. 重构后的双层宿主授权架构

在 [src/lib/agent/authz.ts](../../src/lib/agent/authz.ts) 中重构为两层流水线（保持全部公共导出签名兼容，不引入任何每轮额外分类模型请求或固定任务流）：

1. **第 1 层：统一话语解析器 `analyzeUtterance(rawUserContent)`**
   - **来源绝对隔离**：输入仅限用户本轮纯文本 `ctx.rawUserContent`，彻底屏蔽 `quote.text`、历史助手回复、资料原文、工具返回与模型生成参数。
   - **Use vs. Mention 屏蔽（`maskMentionedSpans`）**：将 Markdown 引用块行（`> ...`）、代码块、含动词或句内标点/长句的引号片段，以及元语言处理框架冒号引导段替换为不可执行占位符 `⟦Q⟧`（保留「「数学分析」」等短名词标签及外层针对引文的真行动框架，如「把下面这段引文做成一张卡片：⟦Q⟧」）；并对元语言逗号引导的非转接句尾继续保持不可执行状态。
   - **大句与子句情态标注**：按大句、分句与连词拆分，并结合句末疑问标志识别并标注：`irrealis_condition`（非礼貌假设前件）、`irrealis_hypothetical`（条件+设计/预测/疑问主句的整句假设帧）、`meta_inquiry`（元设计/合理性咨询/纯讨论）、`meta_language`（翻译/润色/解析句子本身）、`background`（过去/未来学习状态与未学陈述，无当前主动请求动词）与 `realis`（实义当前语句）。

2. **第 2 层：能力维度与谓词-论元独立校验**
   - **跨课只读对照（Role 3，`hasCrossCourseReadAuthorization`）**：仅当 `realis` 子句中目标课程直接绑定于对照/比较/查阅/引用类谓词（或同大句内相邻 `realis` 子句存在对照谓词），或紧邻承接宿主发起的 `cross_course_target` 单轮确认时放行；仅在背景/引文/假设/考点主题中提及课程或仅用本课资料解释时零读取、零外发；仅在 `realis` 泛指对比其他课却未指名课程时触发一次澄清，避免对无关背景弹多余确认。
   - **多课程考点同步（Role 4，`isCourseExplicitlyAuthorizedForOutlineSync`）**：仅当 `realis` 子句将目标课程显式绑定为同步/保存/归档/写入/挂载类目的地谓词（或明确归属赋值）时返回 `true`。仅表达内容重点（如「重点讲数学分析里的极限」「围绕数学分析的难点生成考点梳理」）返回 `false`，照常生成备考版本 `ExamSheet` 并严格保持课程资料不变。
   - **多课程笔记/闪卡写入（Role 4，`isCourseExplicitlyAuthorizedForWrite`）**：在首轮非澄清回复下要求课程绑定到保存/放入/归档目的地谓词（「把数学分析里的极限定义做成一张闪卡」未说明保存课程时触发单轮归属澄清，绝不误写入第一门或内容来源课）；在 `course_disambiguation` 澄清后紧邻回复轮次中放行直选课程名（如「数学分析」），仍阻止模型篡改另一课程。
   - **持久化写工具独立门禁（`authorizePersistentWrite`）**：按“1. 显式拒绝优先（含正序、宾语前置及临时口头出题标记） → 2. 仅扫描 `realis` 子句与有效单轮澄清跟进的正向动作校验 → 3. 非执行情态（引文/翻译/假设/讨论/背景）直接阻断零副作用 → 4. 仅 `realis` 模糊动作触发单次澄清”四步执行，共用于 `save_note`、`make_card`、`outline`（含明确对考点“归档/同步/保存”）与 `questions`。

---

## 二、修改文件清单

| 文件 | 变更性质 | 说明 |
|---|---|---|
| [src/lib/agent/authz.ts](../../src/lib/agent/authz.ts) | 架构重构 | 实现 `analyzeUtterance`（引文/Markdown 引文/元语言/假设/背景/元询问情态分离）与 Role 3/Role 4 谓词-论元授权绑定；新增导出 `hasCrossCourseLookupCue` |
| [src/lib/agent/tools.ts](../../src/lib/agent/tools.ts) | 轻量对齐 | `resolveTargetSpaceForWrite` 传递 `isCourseClarifyFollowup` 标记给 `isCourseExplicitlyAuthorizedForWrite`；`execSearch` 多重匹配分支改用 `hasCrossCourseLookupCue` |
| [docs/requests/personal-agent/CORE-HANDOFF.md](../requests/personal-agent/CORE-HANDOFF.md) | 交接更新 | 补充背景提课、引文/翻译、假设讨论、多课内容重点不自动同步四类场景的核心行为说明（无公共签名变更） |
| [src/lib/agent/agent.test.ts](../../src/lib/agent/agent.test.ts) | 新增回归 | 在 `A19` 前新增全面正反向回归 `A20`（覆盖 5 大场景与 4 类写工具的多样自然表述、Markdown 引文、无冒号翻译、假设转真行动、组合调用） |

> 注：幂等账本（[idempotency.ts](../../src/lib/agent/idempotency.ts)）、单轮取消与会话锁（[chat-store.ts](../../src/lib/chat-store.ts)）、多课程与旧映射保护（[exam-plans-store.ts](../../src/lib/exam-plans-store.ts)）以及服务商严格绑定与拒绝平滑反馈（[runner.ts](../../src/lib/agent/runner.ts)）均完整保留并继续通过全套回归。

---

## 三、全部验证结果（均在最后一次代码改动后执行）

| 命令 | 退出码 | 精确结果 |
|---|---|---|
| `pwsh -NoProfile -Command 'npm run check'` | `0` | `svelte-check found 0 errors and 0 warnings` |
| `pwsh -NoProfile -Command 'npm test'` | `0` | `Test Files 169 passed (169)`，`Tests 1301 passed (1301)`，耗时 `38.71s`（含 `agent.test.ts` 全套 A01–A20 共 19 个用例、`exam-outline.test.ts` 10 个、`study-agent.test.ts` 10 个、`contract.test.ts` 264 个） |
| `pwsh -NoProfile -Command 'npm run build'` | `0` | Vite 生产构建成功（`616 modules transformed`，`dist/assets/study-agent-C0bCE4o_.js 45.61 kB │ gzip: 16.44 kB` 独立懒加载分块） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose'` | `0` | `Test Files 1 passed (1)`，`Tests 10 passed (10)`（原独立断言 **10/10** 通过） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose'` | `0` | `Test Files 1 passed (1)`，`Tests 1 passed (1)`（样例 PDF 解析、关联与检索通过） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose'` | `0` | `Test Files 1 passed (1)`，`Tests 8 passed (8)`（Codex 新增自然语言权限断言 **8/8** 通过） |
| `pwsh -NoProfile -Command 'git diff --name-only docs/reports/personal-agent-Codex docs/reports/personal-agent-retest-Codex'` | `0` | 无任何输出（两大独立验收目录零改动） |

---

## 四、剩余风险说明

1. **真实大模型的极简/反讽/隐喻表达仍待开放实测**：本轮所有自动化验证均使用隔离 `fake-indexeddb` 与模拟 `fetch` 控制块，证明“即使模型发生误解并发出结构合法的工具调用，宿主也能可靠拦截并保护边界”。真实模型在多轮复杂省略、双关反讽或方言表达上的自然触发准确率仍须在接入真实 API 时做进一步观测。
2. **规则解析器对无结构长段多意图的边界**：在禁用每轮额外分类模型调用的前提下，`authz.ts` 依赖句法分层与情态/论元绑定。极少数超长无标点口语（如全句毫无标点或连词粘连多个相悖意图）可能偏向保守拒绝或要求确认一次，保证无静默越权写入副作用。
3. **本轮未重跑无头浏览器与桌面端打包**：UI 端实际渲染与交互闭环需 DeepSeek 按 [REWORK-2.md](../requests/personal-agent/REWORK-2.md) 联调走查后由 Codex 复验确认。

---

## 五、需要 DeepSeek 配合联调的内容

本轮核心修改**未改变任何公共函数或类型签名**（[CORE-HANDOFF.md](../requests/personal-agent/CORE-HANDOFF.md) 第 5 节已补充说明），DeepSeek 可直接基于当前核心推进以下浏览器走查与核验：

1. **背景提课与明确跨课对照**：
   - 发送「我下学期才学数学分析，今天帮我解释一下导数。」或「我还没上过数学分析。请用高数讲义解释导数。」（模拟模型误发跨课 `search`）→ 确认界面上仅出现 `search` 未执行/已拦截提示且不误报外部证据、请求体不含外课私有标记；对照「请用数学分析这门课的极限定义和这里对照。」能正常跨课对照。
2. **翻译与假设讨论不误制卡 / 不误写库**：
   - 发送「请翻译这句话：“请把导数做成一张闪卡”。」与「如果我让你做一张闪卡，你会怎么设计？」（模拟模型误发 `make_card`）→ 确认界面**不出现闪卡完成卡**、数据库新增 `0` 张闪卡、不弹全局弹窗并保留正常翻译/设计回答；随后发送「把导数的定义做成一张闪卡。」或「把下面这段引文做成一张卡片：“...”」→ 正常显示完成卡并真实入库 `1` 张。
3. **多课程考试考点内容重点 vs 同步归属**：
   - 发送「生成考点梳理，重点讲数学分析里的极限。」→ 确认备考内新增 `1` 版考点，界面显示「仅保存在本次备考」（不显示已同步到数学分析），课程资料库中数学分析原资料数不变；
   - 发送「生成考点梳理，同步到数学分析课程资料。」→ 确认正常生成并明确显示已同步到「数学分析」课程资料，切换历史版本时显示诚实同步状态。
