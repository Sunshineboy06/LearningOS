# Personal Agent 第二、三、四阶段 R2 复验后返工分工

- 日期：2026-12-21
- 基线：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（当前固定工作树快照）
- 依据：`docs/reports/personal-agent-234-acceptance-r2.md` 与同名证据目录 `docs/reports/personal-agent-234-acceptance-r2/`
- 已就位窗口：**Codex、Antigravity、ZCode、Claude Code 里的 DeepSeek**
- 独立验收：仍由未参与实现者执行；四个实现窗口不自行宣布验收通过

> 本文件覆盖 AGENTS.md 的一般文件归属表；按本文件独占文件执行。**任何两个窗口不得同时修改同一文件**。需要别人文件改动时，写入自己的 `R2-<ROLE>-HANDOFF.md` 并等待协调者转交，不得越界。

---

## 一、总分工表

| 窗口 | 主责 | 独占文件（只此窗口可改） | 本地端口段 | 交付报告 |
|---|---|---|---|---|
| **Antigravity** | Agent 授权、跨课/学习计划、真实评测执行器（B1、B2、B4、F3、F4、B5） | `src/lib/agent/**`、`src/lib/chat-store.ts`、`src/lib/evidence.ts`、`src/lib/ai.ts`（仅评测直连所需的最小改动）、`scripts/agent-eval.mjs` | `5520–5529` | `docs/reports/personal-agent-234-Antigravity-rework-r2.md` + 同名证据目录 |
| **Codex** | Coach 内核范围保护、待判核心（B3、F6 核心） | `src/lib/english-coach/**`、`src/lib/english-coach.test.ts`；预批准 `src/lib/types.ts` 仅追加 `quizId?/materialId?` 一个 hunk | `5510–5519` | `docs/reports/personal-agent-234-Codex-rework-r2.md` + 同名证据目录 |
| **ZCode** | 词典内容、结构、构建与离线词库（F5、Q01–Q03、J05、D2） | `public/dict/**`、`public/sw.js`、`scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`、`src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts` | `5570–5579` | `docs/reports/personal-agent-234-ZCode-rework-r2.md` + 同名证据目录 |
| **DeepSeek（Claude Code）** | 界面收口、待判 UI、Beta 密钥与发布守卫（F6 UI、F7） | `src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`、`src/views/EnglishView.svelte`、`src/components/english/coach/**`、`src/components/agent/**`（仅 F4 历史卡需要时）、`src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/release-desktop.mjs` | `5580–5589` | `docs/reports/personal-agent-234-DeepSeek-rework-r2.md` + 同名证据目录 |

**保留不动**：

- `src/lib/types.ts`（除 Codex 预批准的 `quiz_grade` 可选字段追加）、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`、`package-lock.json`、`vite.config.ts` 仍由协调者维护；需要变更时写入各自 Handoff，不要自行修改。
- 已通过的浏览器/桌面核心（`src-tauri/**`、`src/lib/study-browser/**`、`scripts/study-browser-*`）不再重写；如发现回归，先在报告与 Handoff 中登记，不得顺手改动。
- `docs/reports/personal-agent-234-acceptance-r2/**`、旧验收报告与证据、其他人的报告目录均不得修改。四份新报告与证据写进各自新建目录。
- 不得删除或弱化任何既有测试；只能新增测试或增强断言。

---

## 二、所有窗口共同规则

1. **开始前**：记录 `git rev-parse HEAD`、`git status --short`、`git diff --stat` 与本窗口文件清单；确认基线未变。
2. **Git 与依赖**：禁止 `git commit`、`git add`、`git reset`、`git checkout`、`git stash` 或任何改 Git 状态命令；不得安装、删除、升级依赖；不得改 `package.json`/`package-lock.json`。
3. **密钥与外部网络**：不得读取 `.env`、`.env.beta.local`、真实 API Key、账户文件或用户私人学习库；不得打印或落盘密钥（测试用 `dummy` 字符串并脱敏）。本轮**无真实模型授权，禁止任何外部网络请求**；评测机制只能用 `127.0.0.1` 回环 stub 验证。不得启动或关闭别人进程；只清理自己启动的进程。
4. **隔离运行**：使用各自端口段、独立临时浏览器配置、合成数据库与独立构建输出目录（不要写共享 `dist/` 或覆盖安装版）。
5. **三条命令**：各自完成后必须运行 `npm run check`、`npm test`、`npm run build`（构建用隔离 outDir），报告实际退出码、文件/测试数与日志路径；如受并行窗口改动影响，注明冲突文件并保留原始输出，不得伪报全绿。
6. **不自我验收**：报告只写本窗口实际改动、实际命令、未完成项与证据；最终由独立验收在同一快照复跑。
7. **交接文件**：尽早建立 `docs/requests/personal-agent-234/R2-<ROLE>-HANDOFF.md`，记录接口变更、等待项与跨窗口请求。

---

## 三、Antigravity · Agent 授权、跨课/计划与评测执行器

**端口段**：`5520–5529`  
**目标**：关闭 B1/B2/B4 的全部已知绕过，补齐 F3/F4 的运行时链路，并使 B5 的真实评测执行器具备可用、失败可感知、指标完整的能力。

### 独占文件

- `src/lib/agent/**`（`authz.ts`、`tools.ts`、`eval-runner.ts`、`eval.ts`、`policy.ts`、`registry.ts`、`runner.ts`、`agent-phase234.test.ts` 等全部文件与新增测试）
- `src/lib/chat-store.ts`
- `src/lib/evidence.ts`
- `src/lib/ai.ts`（仅 B5 评测直连所需的最小改动；不得改变正常应用的 `/local-ai`、CORS 代理与网关行为）
- `scripts/agent-eval.mjs`
- 新增测试文件放在 `src/lib/agent/` 内
- 已通过的 `src/lib/agent/browser-bridge.ts` 不改；如发现与本轮相关的回归，先登记 Handoff 由协调者处理。
- 不要改 `src/lib/english-coach/**`（Codex）、`src/lib/types.ts`/`src/lib/index.ts`/`contract.test.ts`（协调者）、任何 UI（DeepSeek）、`public/dict/**`（ZCode）。

### P0 — B1 会话范围残留

- 修改 `src/lib/agent/tools.ts:1250-1254` 与 `1344-1351`：当前课程范围不得无条件并入旧的 `ctx.session.spaceId`；只使用本轮 `ctx.spaceId` / `examPlan.spaceIds` 或明确授权的课程。若 `chat-store.ts` 复用旧会话时仍传旧 session，请在 `chat-store.ts` 修正范围计算与传入值。
- 增加直接调用 `executeValidatedTool` 的测试：
  - 无绑定上下文 `search_notes(scope=current)` fail-closed（确保测试真正走工具层，不再依赖 `chat-store` 不进入 Agent 循环的假通过）；
  - 旧会话 `spaceId=A`、本轮上下文绑定课程 B 时，只能读 B，不得返回 A 笔记；
  - `handoff_english_coach` 同样不得把旧会话 A 笔记当作当前允许范围。
- 验收探针目标：`R2-AUDIT-B1-SESSION-SCOPE` 转绿；`R2-B1-POSITIVE` 仍通过。

### P0 — B2 否定课程目的地与多课程目标

- 修改 `src/lib/agent/authz.ts` 的 `hasExplicitWriteDestinationForCourseInUtterance`（约 765-784）与 `hasExplicitCourseRefusal`（约 713-723）：
  - 目的地匹配前排除 `NEG_ANY` 子句；
  - 拒绝动词表与目的地动词表对齐（补“做/改/取消/排/安排/删”等）；
  - 保证「别在数学分析课上做了，帮我存成笔记」「别在数学分析课上改了，帮我把高数的任务改到周五」对数学分析授权为 false，写入被拒绝；
  - 保持 E6「只保存到数学分析，不要保存到高数」为 true；「请把这段高数笔记转交英语 Coach 精读」仍为 true。
- 修复多课程消歧后续轮：`resolveTargetSpaceForWrite` 不应固定按 `save_note` 消费 pending；create/update/cancel 要按自身 tool 绑定澄清结果（`tools.ts:1550` 附近及 `165-193`）。
- 验收探针目标：`R2-AUDIT-B2-NEGATION`、`R2-AUDIT-F4-MULTI-COURSE` 转绿；`R2-B2-POSITIVE`、`ADV-PLAN-MULTI-LEAK`、`ADV-E6` 保持通过。

### P0 — B4 转述句与被动/前置主语绕过

- 修改 `src/lib/agent/authz.ts:272-276`：
  - 任意常见第三人称转述主语（他/她/他们/小明/我哥/室友/同学等）及被动/前置主语（「高数笔记已经转交……了」）不得被当成用户本人的实时委托；
  - 「把/将」分支不强制句尾必须有「了/过」（覆盖「室友昨天把高数笔记转交英语 Coach」）；
  - 「他说让我帮他把……转交……」中“让我帮他”不得命中 `EXPLICIT_ASSISTANT_DELEGATION_RE`；
  - 保持真正显式委托「请把这段高数笔记转交英语 Coach 精读」允许；
  - 清理 `clauseRefusesTool` 的空 `if` 死代码（约 1541-1546）。
- 新增独立测试至少覆盖：`小明昨天把高数笔记转交英语 Coach 了，这道极限怎么做？`、`我哥昨天把高数笔记发到英语 Coach 了，这道极限怎么做？`、`室友昨天把高数笔记转交英语 Coach`（无“了”）、`他说让我帮他把高数笔记转交英语 Coach`、`高数笔记已经转交英语 Coach 了`，全部拒绝；显式委托允许。
- 验收探针目标：`R2-B4-EXTRA-REPORTED`、`R2-AUDIT-B4-SPEECH-VARIANTS` 转绿；原冻结句与正向均保持。

### P1 — F3 跨课执行链路与清理

- `src/lib/evidence.ts:189-209` 的 `findCrossCourseTargets` 复用 `COURSE_ABBREV_ALIASES` / `matchesCourseQuery`，使「数分」匹配「数学分析」、「高数」匹配「高等数学」；排除当前绑定课程时仍正确。
- 补执行链路测试，不只测 `authorizeCrossCourseTransmission`：通过 `executeValidatedTool` 或工具执行路径验证跨课 `search_notes`/`search` 使用别名能成功并受授权约束。
- `chat-store.ts` 撤回父消息时清理被级联删除子会话的 `authorizedNotes` 账本（对照 `deleteChatSession` 的清理逻辑）。
- 验收探针目标：`R2-AUDIT-F3-ALIAS` 转绿；`ADV-SEARCH-NOTES-AMBIG-FOLLOWUP`、`ADV-SEARCH-NOTES-MULTITURN` 保持通过。

### P1 — F4 学习计划自然语言、目标定位与历史卡

- `create_study_plan` / `update_study_plan` / `cancel_study_plan` 的授权正则（`authz.ts:454-465`）覆盖报告中的常见说法：
  - 创建：「帮我加个复习任务」「把刚才的重点加个复习任务」；
  - 改期：「明天那个复习任务改到周五」「把明天任务推迟一天」「把数学分析的任务改到周五」；
  - 取消：「周五那个任务取消掉」「把数学分析的任务取消掉」。
- 目标定位（`tools.ts:1563-1593`）：
  - 无 `taskId/titleQuery/date` 选择器时不得在“仅有一条任务”时直接猜中；必须要求能定位的条件或返回澄清；
  - `currentDate` 支持 `YYYY-MM-DD` 或明确相对日期解析，或修正 registry 描述与执行一致；
  - 泛指的「把刚才那个取消掉」「把这条删掉」不得在没有任务引用/选择器时授权删除唯一任务。
- 取消结果 `persisted` 改为 `true`（`tools.ts:1730-1739`），使 `ChatMessage.studyResults` 刷新后仍能回看取消卡；确认 DeepSeek 的 F4 历史卡无需额外字段。
- 新增测试覆盖原报告 P04 冻结句（保持通过）、上述自然句、否定句、单任务无选择器、多课程显式归属；E4/K3 不回归。
- 验收探针目标：`R2-AUDIT-F4-NATURAL`、`R2-AUDIT-F4-MULTI-COURSE` 转绿；`ADV-P4-UPDATE-CANCEL`、`P4PLAN` 保持通过。

### P0/P1 — B5 真实评测执行器（无真实模型授权）

- 修复 `src/lib/agent/agent-phase234.test.ts` 的 P01 超时：`it` 设置足够超时（建议按题/整套 10 分钟），`vite.config.ts` 若需改由协调者处理（写入 Handoff）。
- 修复真实模式 fail-open：
  - `isConfirmedReal` 下也必须检查 `passedCount === sampleCount` 或所有用例完成；失败/部分失败必须非零退出；
  - 无真实授权时门禁仍 exit 2；
  - 使用本地回环 stub（`127.0.0.1:5590` 立即响应、`127.0.0.1:3000` 延迟 6s）复测：前者必须真正收到请求并正常完成，后者应报告可理解的失败而不是静默通过；
  - 修复 happy-dom 把本机回环地址改写为 `localhost:3000/local-ai/...` 的问题（可在 `chatEndpoint` 或评测注入层为评测模式提供直连；不得破坏正常应用 `/local-ai` 代理行为；若改 `src/lib/ai.ts` 必须写入 Handoff，由协调者确认归属）。
- 补齐指标：EN1/EN2 记录真实 `firstOutputMs`、模型请求数与 usage（缺 usage 才标未知）；`LO_AGENT_EVAL_OUT` 原始 JSON 先脱敏再写盘；`--out` 无 `.json` 后缀不得悄悄覆盖 JSON 为 Markdown（报错或分别命名）。
- 验收：`eval-mock` 24/24；真实模式门禁无参/非法 URL exit 2；本地回环 stub 收到预期请求、指标非空或明确未知、失败时 exit 非 0；**不得访问任何外部域名，不得使用真实 Key**。

### 交付

- 报告 `docs/reports/personal-agent-234-Antigravity-rework-r2.md` + 同名证据目录；
- Handoff `docs/requests/personal-agent-234/R2-CORE-HANDOFF.md`（记录给 DeepSeek 的取消卡/F4 接口与给协调者的契约请求）；
- 报告列出每个探针修前/修后、测试名称与日志。

---

## 四、Codex · Coach 范围保护与待判核心

**端口段**：`5510–5519`  
**目标**：关闭 B3 全部已知外发路径与 F6 核心状态误判；不负责 Coach 界面样式（DeepSeek）。

### 独占文件

- `src/lib/english-coach/**` 全部文件（`tools.ts`、`context-builder.ts`、`material-gen.ts`、`quiz-engine.ts`、`store.ts`、`harness.ts`、`workflows.test.ts`、`rework-a1-a5.test.ts` 等）及新增核心测试
- `src/lib/english-coach.test.ts`（如仍在 `src/lib/` 根下）
- **预批准契约增量**：仅允许在 `src/lib/types.ts` 的 `quiz_grade` 卡追加可选字段 `quizId?: string; materialId?: string;`（一个 hunk）；不得改其他契约，不得改 `src/lib/index.ts` / `contract.test.ts`。
- 不要改 `src/views/EnglishView.svelte`、`src/components/english/coach/**`（DeepSeek）、`src/lib/agent/**`（Antigravity）、词典与离线文件（ZCode）。
- `src/components/english/coach/**` 的接口变更写入 Handoff，由 DeepSeek 按字段名接入。

### P0 — B3 未播放内容外发（全部路径）

1. **上下文构建器首段越界（最高优先）**
   - `src/lib/english-coach/context-builder.ts:52-56,140-149`：`nthParaMatch` 超出 `hardRange` 时不得调用无范围限制的 `addNeighbors`；越界段忽略或裁剪到 `hardRange`，绝不能让块 0 进入初始请求体。
   - 明确否定与提及都不解锁：`第一段太难了，先根据我刚才听的内容出题。`、`不要读第一段，按我听完的内容出题。`、`第一段先不要读，按听过的内容出题。` 三者初始/后续请求体均不得含 `PRIVATE FIRST`。
   - 合法引用已播放范围内的段仍正常工作；不要破坏 `asksDraft` 分支。
2. **基于当前材料生成**
   - `english-coach/tools.ts:338` 的 `basedOn` 与 `material-gen.ts:148-155`：传入 `baseMaterial` 前按 `playbackScope` 裁剪 blocks；未播放块不得进入二次生成请求。无 scope 时才可按原逻辑处理；新增运行时抓取两次请求体的测试。
3. **直接出题 API 的显式范围**
   - `quiz-engine.ts:34-45`：`explicitRange` 与 `playbackScope` 求交；无交集时拒绝，不得直接返回 `explicitRange`。测试 `generateEnglishCoachQuiz(..., {blockRange:{0,0}})` 不泄露且合法 `[1,2]` 正常。
4. **`control_playback` 不得由模型重写范围**
   - `english-coach/tools.ts:198-238` 与 `store.ts:361-376`：模型发起的 `play(0,0)`/`replay` 不得把现有 `playbackScope` 改写为范围外或缩成未授权块；单句重播只记录 replay 元数据；新范围只能由用户明确播放请求/真实播放器事件扩展（采用单调并集或由用户消息约束）。新增探针：scope `[1,2]` 下模型 `play(0,0)` 后仍为 `[1,2]`，后续 `read_material_range(0,0)` 被拒。
5. **模式切换与旧题组**
   - `switch_or_resume_task` 同一材料新建任务时必须继承 `playbackScope`/`focusRange`（`store.ts:685-752`）；范围建立前的旧题组在启用 scope 后不得作为证据来源（或在建 scope 时标记旧题组失效）；hint/grade 证据必须在当前 scope 内。
6. **`userExplicitlyRequestsFullMaterial` 否定顺序**
   - `tools.ts:99-106`：否定前置/中置/后置均不得被正向关键词覆盖（如「第一段先不要读」「不要读第一段」「先不读全文」「别读第一段」都应为 false）；只有真正要求全文/首段才为 true；新增正则/行为测试。

**验收探针目标**：`R2-B3-MENTION-FIRST`、`R2-B3-CONTEXT-NEGATION`、`R2-B3-NEGATION-FIRST`、`R2-AUDIT-B3-CONTROL-PLAYBACK`、`R2-AUDIT-B3-MATERIAL`、`R2-AUDIT-B3-QUIZ-API` 全部转绿；`ADV-A5-SCOPE-LEAK`、`B10` 合法路径、`B03` 不回归。

### P0/P1 — F6 待判核心

- `english-coach/tools.ts:502-506` 的 pending trace 目前 `ok:false` 导致 `harness.ts:431-441` 走 `allRejected`，把 `replyAdditions` 的完整待判说明丢掉并返回 `degradedReason='invalid-action'`。请区分“待判已成功落库”与“无效动作”：
  - pending_grade 不得触发 `invalid-action` 横幅或 `degradedReason`；保留完整的待判反馈与重试提示；
  - 真正被拒绝的工具仍保持 `ok:false` + 拒绝原因；
  - 若同一批有其他成功工具与 pending，行为一致。
- `quiz_grade` 卡写入 `quizId` 与 `materialId`（利用预批准的可选字段）；重试判题与历史卡按原题组身份校验，不允许新题组复用 `q-1` 时误解析旧卡。
- 测试：`R2-AUDIT-F6-PENDING` 目标行为（`degradedReason` 无 invalid-action、pending 反馈保留）；`rework-a1-a5.test.ts` F6 保持卡片/摘要正确并补断言；`B09` 不回归。

### 交付

- 报告 `docs/reports/personal-agent-234-Codex-rework-r2.md` + 同名证据目录；
- Handoff `docs/requests/personal-agent-234/R2-COACH-HANDOFF.md`：尽早写清 `quiz_grade` 新字段、pending 语义、是否改 `degradedReason`，供 DeepSeek 接 UI；
- 不要修改 `docs/reports/personal-agent-234-acceptance-r2/**` 中的独立验收脚本与证据；可复制到自己的目录跑。

---

## 五、ZCode · 词典内容、结构、构建与离线词库

**端口段**：`5570–5579`  
**目标**：把 F5 从“部分完成”推进到可发布标准；修正 R2 盲抽确认的问题与结构缺陷，保持 A6/D2/预算/哈希与离线缓存通过。

### 独占文件

- `public/dict/**`
- `public/sw.js`
- `scripts/build-dict.mjs`、`scripts/build-dict.test.mjs`、`scripts/build-word-index.mjs`、`scripts/build-wordbooks.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/**`
- `src/components/offline-dict-files.ts`、`src/components/offline.svelte.ts`、`src/components/offline.test.ts`
- 不要改 Agent/Coach/UI（DeepSeek）/beta-env；不要直接手改生成分片绕过源数据与构建管线。

### P1 发布阻断 — F5 内容修复

1. **修正 R2 报告逐条确认的已审词错误**（修改源数据/审校台账后重建）：
   - `justify`：`hard to justify` 不得译“难辞其咎”；
   - `instance`：首义不得为“建议”，`in the first instance` 不得译“第一时间”；
   - `bother`：删除误导性“迷惑”，补“费心/打扰”常用义；
   - `safer`：修复 `enSenses[0]` 无词性 `"a free from danger..."` 的残缺前导 `a`，并排查同类 `a + 形容词` 英文释义；
   - `prospect`：`vi.` 删除“有前途”非动词义；`boast`：中文“拥有（值得自豪的事物）”补对应英文义；
   - J05 新样本：`awful` 补“糟糕的/极坏的”常用义并处理“庄严/虔敬”存废；`coincide` 补“同时发生”；`devastate` 补“使震惊/崩溃”；`juncture` 补“关头/时刻”；`somehow` 补“以某种方式”；`circular` 补名词“传单/通告”；`marital` 删除“丈夫的”；`whistle` 修“啸啸声”错字；
   - 复核已审词中的明显错义/领域行（如 `lunar`「银的」、`productive`、`online`、`offer` 等），至少清零报告列出的具体错误。
2. **结构清理**
   - 英文释义尾逗号/分号/冒号悬空：69 条目标清到 0；
   - 括号不配对 15 组、仅 “See X.” 约 50 条：规范化为完整释义或明确交叉引用，报告最终计数；
   - 音标新旧混用（`convert`、`survey`、`fake`/`frame` 等）统一为一套体系；
   - 分词形容词搭配 `pos` 误标保持修复；不要破坏 ECDICT 原始领域附加行/兜底。
3. **台账与测试**
   - 修正 `scripts/dict-learner/content-review.mjs` 的 `spotCheckedWords` 描述，不得把不在所引种子样本内的词标为“盲抽复核”；
   - 更新语义审校台账，如实标注已审/待核/本轮修订；不得虚报全库审校；继续推进高频/词书覆盖（报告给出前后数字）；
   - `scripts/build-dict.test.mjs` 在缺少 `scripts/.cache/ecdict.csv` 时不得静默 `return`：改为明确 skip 并打印原因，或提供自包含 fixture 测试重建/哈希逻辑；
   - `--out-dir` 覆盖全部词典构建输出（至少基础词典、ranked、扩展/词书脚本按需），确保 `public/dict` 只在核验后更新；`public/sw.js` 与 55 文件离线代际保持兼容（如版本/哈希需要更新，由 ZCode 负责并跑 D2）。

### 验收目标

- 独立结构扫描：`danglingEn=0`、`oddQuotes=0`、括号问题=0、明确列出的错义清零；保留合理源格式并逐项报告剩余数；
- A6：2,280 条派生全白名单、无悬空、12 反例干净、7 正例存在；预算与哈希全部通过；
- `npm run check`/`npm test`/`npm run build`；独立 D2 11/11（复制现有 D2 脚本到自己证据目录运行，不改验收目录）；词典 UI 28/28 或说明环境波动；
- 报告 `docs/reports/personal-agent-234-ZCode-rework-r2.md` + 同名证据目录 + `docs/requests/personal-agent-234/R2-DICT-HANDOFF.md`（给 DeepSeek/协调者的版本与文件清单变化）。

---

## 六、DeepSeek（Claude Code）· 界面收口、Beta 密钥与发布守卫

**端口段**：`5580–5589`  
**目标**：完成 F6 用户可见一致性、F7 视觉与 Beta 密钥风险、以及低风险工程守卫；不修改核心与词典。

### 独占文件

- `src/App.svelte`
- `src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`
- `src/views/EnglishView.svelte`
- `src/components/english/coach/**`（含 `CoachMessage.svelte`、`CoachMessage.test.ts`）
- `src/components/agent/**`（仅当 F4 取消历史卡/轨迹显示需要时，先记录）
- `src/lib/beta-env.ts`
- `src/lib/ai-providers.ts`（仅 Beta 默认密钥/默认 provider 相关最小改动）
- `src/lib/beta-defaults.test.ts`
- `scripts/release-desktop.mjs`
- 不要改 `src/lib/english-coach/**`（Codex）、`src/lib/agent/**`（Antigravity）、`public/dict/**` 与 offline 文件（ZCode）、`types.ts`/`index.ts`/`contract.test.ts`/`package.json`/`vite.config.ts`。

### P0/P1 — F6 界面一致性

1. **误报横幅**：配合 Codex 内核不再对 `pending_grade` 返回 `degradedReason='invalid-action'`；同时 `EnglishView.svelte` 对 pending 结果做防御性判断，确保 `B09-f6-chat-pending` 场景**不再显示**“模型返回了无效操作，本次未执行任何改动。”，只显示待判卡片、待判摘要、重试入口与完整说明。
2. **历史卡错配**：`CoachMessage.svelte` 的 `quiz_grade` 卡使用 Codex 提供的 `quizId`/`materialId` 字段绑定原题组，不用当前活动题组按 `q-1` 猜；重试判题同样绑定原题组身份，题组已切换时显示不可重试/过期，而不是改写新题。新增组件测试覆盖新旧题组复用 `q-1` 场景。
3. 等 Codex 在 `R2-COACH-HANDOFF.md` 确认字段后再接；接口未就绪时先完成 UI 防御与测试，不擅自改核心类型。
4. 验证：复制 Coach 走查或补充组件测试；保留 `B01–B10` 既有通过；报告截图/断言证明无横幅。

### P1 发布阻断 — F7 Beta 密钥、视觉与工程

1. **Beta 内联密钥**：
   - 默认按“对外分发产物不得内联真实默认密钥”处理：`src/lib/beta-env.ts` 不再把 `VITE_LO_BETA_DEEPSEEK_API_KEY` 直接编译进前端包；`src/lib/ai-providers.ts` 与 `src/lib/beta-defaults.test.ts` 同步改为运行时用户自填/运行时分发或代理方案；
   - 如用户明确要求保留内测默认额度，必须采用非前端内联路径，并让 `scripts/release-desktop.mjs` 在构建/打包前扫描 `dist-beta`：发现 30+ 字符 `sk-` 真密钥即硬失败并脱敏输出；
   - 用 dummy 值跑构建/CSP/发布脚本扫描验证：`dist-prod` 与 `dist-beta` 真实密钥命中均为 0；不得读取或打印 `.env.beta.local`。
   - 若需要修改 `vite.config.ts`/`package.json`/`beta:build` 脚本权限，写入 `R2-UI-HANDOFF.md` 请协调者处理，不要自行改。
2. **1024px@125% 悬浮 Logo 遮挡**：
   - 修复 `src/App.svelte` 的 `.compact-top`/悬浮 Logo，使 819×614@1.25 下首张词卡词头“app”不被遮挡，同时不破坏 1280×800、1440×900 布局；
   - 用隔离 Chromium 截图对比，保存到自己的证据目录；不要改验收 r2 的 `UI-Q07-125pct-long-word.png`，但报告中说明新截图对照关系。
3. **伴学提示语回归保护**：`CompanionPanel` 的换行样式已在代码中；将 happy-dom 恒真的宽度断言改为可检测的 CSS/结构契约，或补真实浏览器截图断言；不破坏既有换行。
4. **F4 取消历史卡**：等 Antigravity 将取消结果 `persisted` 改为持久化后，验证刷新会话仍显示取消卡；如 UI 需要过滤/保存，修改 `src/components/agent/**` 并说明。
5. **低优先/不要越界**：根目录 0 字节文件 `(x.innerText`、`0){` 与未跟踪压缩包仅在报告中登记，未经用户确认不删除；`contract.test.ts` 新导出守护缺口写成给协调者的请求，不自行改 `contract.test.ts`。

### 交付

- 报告 `docs/reports/personal-agent-234-DeepSeek-rework-r2.md` + 同名证据目录；
- Handoff `docs/requests/personal-agent-234/R2-UI-HANDOFF.md`（给 Codex 的 UI 字段期望、给 Antigravity 的 F4 卡片验证结果、给协调者的 vite/package/contract 请求）；
- 运行 `npm run check`、`npm test`、`npm run build`；UI 证据与日志放在自己的目录。

---

## 七、协作顺序与放行门槛

1. **首批并行（Day 1）**
   - Codex 先发 `R2-COACH-HANDOFF.md`：`quiz_grade` 可选字段、pending 语义、范围裁剪接口；
   - Antigravity 先发 `R2-CORE-HANDOFF.md`：F4 取消持久化、B1/B2/B4 边界、评测执行器变更；
   - ZCode 先发 `R2-DICT-HANDOFF.md`：词库版本/文件清单/构建命令；
   - DeepSeek 先发 `R2-UI-HANDOFF.md`：先做 App Logo/Beta 密钥/Companion 测试，F6 UI 等 Codex 字段确认。
2. **集成后由独立验收复跑**（不在四个实现窗口内自验）：
   - `npm run check`、`npm test`、隔离生产/Beta 构建 + 密钥扫描；
   - 阶段一 7 组 77 项 + 11 组 328 项；
   - 原 18 项独立对抗 + R2 新增 7 项 + 审计 10 项探针（重点：`R2-AUDIT-*` 全绿）；
   - P234/D1/Coach/词典 UI/D2/WebView2；
   - 词典结构、盲抽与 A6/预算/哈希；
   - 真实模型评测（仅当用户填写授权后）。
3. **合并门槛**：B1–B4 全部已复现绕过关闭、F1–F4/F6 回归无失败、无新增阻断、快照前后一致、四条命令全绿。  
4. **发布门槛**：在合并门槛之上，再完成 B5 真实模型评测、F5 词典内容/覆盖达标、F7 Beta 密钥与视觉收口。当前四窗口返工不得自行宣布发布。

---

## 八、报告固定格式（每个窗口）

```markdown
# LearningOS Personal Agent R2 返工报告（<角色>）

- 基线 HEAD / 工作树快照指纹：
- 独占文件修改清单：
- 未修改/未越界声明：

## 1. 逐项修复与验收探针对照
| 编号/探针 | 修前 | 修后 | 证据 |

## 2. 命令精确结果
（check / test / build 的退出码、文件数、测试数、日志路径）

## 3. 跨窗口接口与请求
（Handoff 路径、需要别人改动的项）

## 4. 未完成项、风险与未验证项
```