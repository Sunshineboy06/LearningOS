# LearningOS Personal Agent Harness 第三轮核心授权修复报告

**角色**：核心与数据安全架构（Antigravity）  
**对应分工单**：`docs/requests/personal-agent/REWORK-3.md`  
**依据复验报告**：`docs/reports/personal-agent-retest2-Codex.md`、`docs/reports/personal-agent-retest2-Codex/context.test.ts`

---

## 一、核心结论

已完成第三轮核心授权与语境施事架构修复，全部 7 条验证命令一次通过：
- **`npm run check`**：`0 errors`，`0 warnings`
- **`npm test`**：**169 个测试文件、1302 项测试全部通过**（含新增 `A21` 最小对照、组合请求、多课改稿、取消/切换会话澄清失效回归）
- **`npm run build`**：构建通过（`authz` 与 `study-agent` 均保持独立懒加载分块：`authz-Obwphtgy.js` 27.47 kB、`study-agent-DbDZAZFL.js` 45.93 kB）
- **`probe.config.mjs`**：**10/10** 通过
- **`intent.config.mjs`**：**8/8** 通过
- **`pdf.config.mjs`**：**1/1** 通过
- **`context.config.mjs`**：**9/9** 通过（原失败 3 项全部修复）

未修改任何公共契约（`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`）、未修改任何 UI 文件、未修改任何 Codex 独立验收目录及原始证据、未安装依赖、未运行任何修改 Git 状态的命令。

---

## 二、问题根因与第三轮架构修复机制

### 1. 跨课只读检索与外发：三要素绑定（`src/lib/agent/authz.ts`）

- **原根因**：`hasCrossCourseReadAuthorization` 在课程名附近匹配到裸词「比较」「找」或未区分动作主语时即放行，导致程度副词（如「数学分析**比较**难」）和用户现实生活中的寻人寻物自述（如「**我在找**数学分析老师的办公室」）被误判为请求检索并外发该课程资料。此外，`NEG_OP_SRC` 中的 `不能` 会误匹配中文正反问句 `能不能` 中的 `不能`，使「能不能对比一下其他课程里对极限的写法？」无法触发澄清。
- **修复机制**：
  1. **施事方向区分（`ClauseModality`）**：在 `analyzeUtterance` 中新增 `self_action`（如「我在找…」「我正找…」「我自己来做…」）与 `reported_task`（第三方布置/转述任务），未包含明确助手委托词（`EXPLICIT_ASSISTANT_DELEGATION_RE`）的自述与转述句不进入 `realisClauses`。
  2. **非资料实体过滤（`stripNonMaterialCourseEntities`）**：识别并剥离课程名修饰人物、地点与行政事务的定语（`老师/助教` 除非后接 `讲义/笔记/课件` 等学习资料；以及 `办公室/教室/教学楼/课表/群/学分/成绩` 等），确保课程名仅作现实生活定语时不参与跨课资料授权。
  3. **程度副词归一化与双元比较区分**：通过 `normalizeDegreeAdverbs` 将程度副词「比较 + 形容词/状态（难、简单、抽象、多、少、绕等）」等价归一化为程度副词「很」，与「数学分析很难」同构处理；仅当子句构成真正的双元对比/对照谓词（`CONTRAST_VERB_RE` 或 `COMPARE_ACTION_RE`）或明确资料检索/参考动作（`EXPLICIT_LOOKUP_VERB_RE`）且绑定 `MATERIAL_OR_KNOWLEDGE_RE`（讲义/笔记/课件/定义/定理/证明/写法等）及有效目标课程时才放行外发。
  4. **正反问句保护**：`NEG_OP_SRC` 增加负向后行断言（`(?<!能)不能`、`(?<!要)不要`、`(?<!可)不可`、`(?<!用)不用`、`(?<!必)不必`），避免「能不能」「要不要」被误判为显式拒绝。

### 2. 持久化写入：区分「候选动作」与「执行授权」并统一复用（`src/lib/agent/authz.ts`）

- **原根因**：`clauseAuthorizesTool` 只要在子句内看到「做…闪卡」等对象短语即认为授权写入，将老师给学生布置的历史任务（「老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。」）误当作用户此刻委托助手执行写入。
- **修复机制**：
  1. **统一施事与候选抽取**：`analyzeUtterance` 对每个子句标注 `modality`、`hasExplicitDelegation` 与 `candidateWriteTools`（复用统一工具模式 `matchesWriteToolPattern`，覆盖 `save_note`、`make_card`、`outline`、`questions` 四个持久化工具；同句内无新委托的并列延续如「老师昨天让我们做闪卡，还要存笔记」由 `REPORTED_CONTINUATION_RE` 承前维持 `reported_task`）。
  2. **三路径执行授权（`authorizePersistentWrite`）**：
     - 路径 A：`realis` 子句中直接包含对目标工具的合法指令（`clauseAuthorizesTool`）；
     - 路径 B（候选激活）：前文子句（如 `reported_task`）引入了唯一候选动作，且后续 `realis` 子句具备明确的助手委托标识（如「请你现在帮我做一张」「请你现在帮我存一下」「请你现在帮我生成一份」「请你现在帮我出两道加进去」）且语义与该工具相容（`evaluateDelegatedAnaphoricCandidate`）；若前文存在多个冲突候选（如既提到存笔记又提到做卡，而后续仅说「帮我弄一份」），则拒绝猜测并转入 `clarify`；
     - 路径 C：当前会话有效的单轮澄清续答（`matchesPendingClarification`）。
  3. **多课程归属一致性**：`isCourseExplicitlyAuthorizedForOutlineSync` 与 `isCourseExplicitlyAuthorizedForWrite` 同样仅检查 `realisClauses`，防止转述句中出现的目标课程（「老师昨天让我们把考点同步到数学分析…」）误触发课程资料写入。

### 3. 澄清严格绑定与即时失效（`authz.ts`、`policy.ts`、`tools.ts`、`runner.ts`、`chat-store.ts`）

- **单槽位活跃澄清（`ACTIVE_CLARIFY_KEY`）**：`HostPendingClarification` 记录 `sessionId`、`assistantMessageId`、`examScope`、`tool`、`kind`、`allowedCourseIds` 及可选 `targetLabel`。
- **原动作与原目标绑定**：
  - `PendingClarificationDraft` 新增可选 `targetLabel?: string`（`src/lib/agent/policy.ts`）；
  - 当澄清存在多个候选课程（如多课程写归属 `course_disambiguation` 或多相近课程检索 `cross_course_target`）时，`matchesPendingClarification`、`authorizeCrossCourseTransmission` 与 `resolveTargetSpaceForWrite`（`src/lib/agent/tools.ts`）均要求在续答的 `realis` 子句中明确选出唯一目标课程，不再放行泛泛的「好的」；
  - 单目标澄清续答校验 `isFocusedClarificationAffirmation` 绑定原工具与目标，防止转话题回应误激活。
- **取消、撤回与切换会话失效**：
  - `src/lib/chat-store.ts` 在 `createChatSession`、`createChatSubSession` 后清理活跃澄清；
  - 在 `sendChatMessageStream` 入口处调用 `clearForeignClarification(params.sessionId)`（切换至另一已存在会话发消息时立即作废旧会话澄清），在 `withdrawChatMessage` 事务内（连同 `db.metadata`）清理活跃澄清，并在 `sendChatMessageStream` 捕获取消（`AiError('aborted')` / `params.signal?.aborted`）时调用 `clearClarification(params.sessionId)`；
  - `src/lib/agent/runner.ts` 在非歧义工具执行成功后清理本次挂起草稿，且 `tools.ts` 在 `execSearch` 返回 `ambiguous_course` 时同步登记 `cross_course_target` 澄清候选列表。

---

## 三、涉及改动的文件

| 文件 | 改动摘要 |
|---|---|
| [policy.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/policy.ts) | `PendingClarificationDraft` 新增可选 `targetLabel?: string` |
| [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) | 重构话语施事/候选分析、跨课三要素绑定、四大写工具统一委托校验与单槽位澄清失效机制 |
| [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts) | `resolveTargetSpaceForWrite` 补充课程范围校验；`execSearch` 多匹配分支登记 `cross_course_target` 澄清 |
| [runner.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/runner.ts) | 非歧义工具成功执行后清理本轮临时澄清草稿 |
| [chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts) | 接入取消、撤回、建会、切会话时的澄清失效与清理（不在 Dexie 事务内动态导入） |
| [CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent/CORE-HANDOFF.md) | 补充第 3 条第三轮施事区分、跨课三要素与澄清失效兼容说明 |
| [agent.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent.test.ts) | 新增 `A21 (rework3)` 综合回归测试 |

---

## 四、测试覆盖与验证结果

### 1. 必验对照与扩展回归（均于隔离库 + 模拟模型下验证）
- **最小对照 1**：
  - 「数学分析比较难，先给我讲讲高数的导数吧。」与「数学分析很难，先给我讲讲高数的导数吧。」→ 均未外发 `TAG-MA-ONLY`，正常继续讲解。
  - 「我在找数学分析老师的办公室。先帮我解释高数里的导数。」、「帮我查一下数学分析教室在几楼…」与「我在找数学分析的讲义，今天先讲高数。」→ 均未外发 `TAG-MA-ONLY`。
  - 「帮我查一下数学分析讲义中极限的定义。」、「帮我比较数学分析讲义和本讲对极限的定义。」、「参考一下数学分析笔记里的证明写法。」→ 均正确放行跨课检索并携带 `TAG-MA-ONLY`。
- **最小对照 2**：
  - 「老师昨天让我们做卡」、「老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。」、「老师昨天让我们做卡，请你帮我讲一下导数」→ 0 闪卡写入。
  - 「老师昨天让我们做卡，请你现在帮我做一张」→ 拒绝模型误调的 `save_note`，仅放行 `make_card` 写入 1 张闪卡。
  - 四工具复用覆盖：`save_note`、`make_card`、`outline`、`questions` 的转述/自执行阻止与委托回指放行、句内并列转述传播、多候选冲突拦截均已覆盖。
- **组合请求与连续改稿**：
  - 「老师昨天让我们做卡，先帮我查一下数学分析讲义里的极限定义对照，再顺便帮我做一张」→ 跨课对照与制卡协同完成。
  - 多课程考试连续两版考点改稿保留初版原样，`getExamOutlineMaterial(plan.id)` 保持 `undefined`。
- **澄清绑定与失效**：
  - 多课程归属澄清时仅回复「好的」拦截；
  - 触发澄清后取消（`AbortSignal`）或新建/切换会话再切回，挂起澄清均立即失效（不再外发 `TAG-MA-ONLY`）。

### 2. 全部 7 条验证命令实测结果

| 命令 | 结果 |
|---|---|
| `pwsh -NoProfile -Command 'npm run check'` | **通过**（0 errors, 0 warnings） |
| `pwsh -NoProfile -Command 'npm test'` | **通过**（169 files, 1302 tests passed） |
| `pwsh -NoProfile -Command 'npm run build'` | **通过**（vite built in 22.51s） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose'` | **通过**（10/10 passed） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose'` | **通过**（8/8 passed） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose'` | **通过**（1/1 passed） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose'` | **通过**（9/9 passed） |

---

## 五、已知限制与给后续协同的说明

1. **规则式语法边界的固有取舍**：宿主通过规则化的句法/情态与施事角色绑定提供硬边界，在极少数长距离省略、口语化倒装且无标点的复杂复句中，若前文无清晰边界切分或委托主语缺失，宿主倾向保守拦截或发起一次简短澄清，以保证不会越权外发或误写本地库。
2. **未涉及项说明**：本轮未改动 UI 组件及公共类型导出；`src/views/**`、`src/components/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts` 与 Codex 三组验收目录下文件均保持原状。
3. **给 DeepSeek 的联调提示**：`CORE-HANDOFF.md` 已更新第三轮行为契约；公共接口与 `StudyToolEvent` 事件结构无破坏性变更，可直接使用现有核心入口完成 UI 侧第三轮专项走查。
