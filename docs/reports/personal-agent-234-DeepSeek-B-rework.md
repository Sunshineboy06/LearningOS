# LearningOS 第二至第四阶段 · DeepSeek B 返工报告（F6 / B3 对抗联调）

> 2026-12-21 · 基线 HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397`（保留原轮未提交成果）。返工依据：`docs/reports/personal-agent-234-acceptance.md`、`docs/requests/personal-agent-234/COACH-HANDOFF.md`（Antigravity 于 2026-12-21 17:17:54 更新 B3/F6 同步）。本文件只记录本窗口实际改动与实测，不签署最终验收。

## 一、范围与边界

- 本轮只修改本窗口所有权文件：
  - `src/components/english/coach/CoachMessage.svelte`（F6 聊天判题卡/轨迹渲染）
  - `src/components/english/coach/CoachMessage.test.ts`（新增 3 个 F6 组件单测，全文件 6 项）
  - 走查脚本与证据：`docs/reports/personal-agent-234-DeepSeek-B-rework/scripts/{cdp.mjs,fake-ai.mjs,walk-coach.mjs}`、同目录结果/截图/日志
  - 新报告：`docs/reports/personal-agent-234-DeepSeek-B-rework.md`
- 未修改：`src/lib/english-coach/**`（Antigravity 负责）、`src/lib/types.ts`、词典/离线缓存/浏览器/Agent 代码、其他窗口单测或其他验收报告；未安装依赖、未执行任何 Git 写命令。原轮 `docs/reports/personal-agent-234-DeepSeek-B/` 证据保持不动。
- 只读核对 Antigravity 的 B3/F6 核心修复（`src/lib/english-coach/tools.ts`、`src/lib/types.ts`、`COACH-HANDOFF.md` §5）：
  - **B3**：`read_material_range` 与 `manage_quiz(create)` 在存在活动 `playbackScope`、且本轮用户未明确要求全文/首段时，拦截或裁剪到 `playbackScope` 内；用户明确要求全文/首段时按 `COACH-HANDOFF.md` §2.4 第 4 条放行。
  - **F6**：`manage_quiz(grade)` 的 `quiz_grade` 卡片透传 `status` / `countedInScore` / `retryable`（并检查 `graded.stale`）；`pending_grade` 时 trace 为 `ok:false, summary:'待判题（未计入成绩）'`，不再输出「已完成第 X 题判题」。
- 隔离端口段 5540–5549：Vite 5540（`--mode development`，`LO_DATA_PORT=5543`、`LO_GATEWAY_PORT=5544`）、模拟端点 5541、无头 Chromium CDP 5542；临时目录 `%TEMP%\lo-agent-deepseek-234-b-rework\`；运行结束已停止服务并释放端口。

## 二、F6 聊天判题卡待判状态一致性修复

### 2.1 界面实现（`CoachMessage.svelte`）

- 读取 `quiz_grade` 卡片的 `status` / `gradeStatus`（`pending_grade` 时进入待判分支），并显示核心透传的待判 `feedback`；待判标题固定为 **「待判题（未计入成绩）」**，使用独立的等待样式，不显示「回答正确」「需要再注意」或任何「已完成判题」摘要。
- 工具轨迹：
  - `<summary>` 在待判时直接显示「待判题（未计入成绩）」标记；轨迹列表把该 `manage_quiz` 判题摘要归一并显示为 `第 q-1 题待判题（未计入成绩）`；不把 F6 的 `ok:false` 待判记录误标成「未执行/失败」。
  - 即使旧核心仍传 `已完成第 q-1 题判题`（单元测试夹具覆盖该回归），界面也会在待判态覆盖为待判摘要，绝不显示「已完成判题」。
- 重试与工作台一致性：
  - 待判卡片提供「重新判题」按钮（调用父级 `onRetryGrade` → `retryEnglishCoachQuizGrade`），并处理失败提示。
  - 重试成功后，界面以当前活动题组中同一 `questionId` 的题目状态（`correct` / `incorrect`）与 graded attempt 回填卡片：显示「回答正确」/最终反馈与有效证据；隐藏旧的待判消息正文；轨迹摘要显示「已完成第 q-1 题判题（重试成功，仅计入一次）」；等待样式与待判文案全部清除。
  - 右侧工作台仍由同一核心题组驱动，显示相同判题结果与 `已判 1 / 1 · 答对 1`，仅一条 attempt 且 `countedInScore:true`。
- 兼容旧数据：没有 `status` 的历史待判卡，若活动题仍为 `pending_grade` 或卡片反馈含「待判/未计入成绩」等字样也会按待判显示；若活动题已 graded 则按重试后状态回填。若题组已被替换/删除找不到同 id 题目，旧卡片保持待判，不伪报成功。

### 2.2 组件单元测试（`CoachMessage.test.ts`）

新增 3 个用例，均通过（该文件 6/6）：
1. `pending_grade` 卡片 + 旧版 `已完成第 q-1 题判题` 轨迹夹具 → 渲染「待判题（未计入成绩）」「第 q-1 题待判题（未计入成绩）」、核心待判反馈与「重新判题」按钮；不含「已完成第 q-1 题判题 / 回答正确 / 需要再注意」；点击重试调用 `onRetryGrade('q-1')`。
2. 无活动题组时仍按核心 `status:'pending_grade'` 文案展示待判，不出现「已完成判题」/「重新判题」。
3. 持久化的待判卡 + 已由重试更新为 `correct` 的活动题：显示「回答正确」、最终反馈与证据（可点击「定位原文」），隐藏旧待判正文，轨迹摘要为「已完成第 q-1 题判题（重试成功，仅计入一次）」；题组 `gradedCount:1 / correctCount:1`、attempt 仅 1 条。
- 本轮全量单测日志中，本窗口相关 8 个测试文件 58 项全过：`CoachMessage.test.ts` 6、`EnglishView.test.ts` 21、`CoachShadowWorkbench.test.ts` 9、`CoachDraftWorkbench.test.ts` 3、`CoachQuizPanel.test.ts` 5、`CoachListeningWorkbench.test.ts` 5、`handoff.test.ts` 6、`quizEvidence.test.ts` 3。

### 2.3 隔离浏览器 F6 联调（B09，4/4 PASS）

真实核心 + 模拟端点，自由问答开放题走聊天判题：
- 模拟判题第一次返回 `{}` → 核心题 `status:'pending_grade'` / `gradeStatus:'pending_grade'`、`gradedCount:0`、`correctCount:0`、`pendingGradeCount:1`、唯一 attempt 为 `pending_grade` 且 `countedInScore:false`；`quiz_grade` 卡 `status:'pending_grade', countedInScore:false, retryable:true`；trace `{ok:false, summary:'待判题（未计入成绩）'}`。
- 界面：聊天卡片标题「待判题（未计入成绩）」、核心待判反馈和「重新判题」；轨迹摘要显示待判文案且不含「已完成第」；右侧工作台同步「待判」与 `已判 0 / 1 · 答对 0 · 待判 1`。
- 从聊天卡片点「重新判题」→ 模拟判题第二次返回正确 → 聊天卡片与右侧工作台同步「回答正确」，待判清除；`attempts` 长度仍为 1，`status:'graded', countedInScore:true, retried:true`，`gradedCount:1 / correctCount:1 / pendingGradeCount:0`；轨迹摘要为「已完成第 q-1 题判题（重试成功，仅计入一次）」，旧待判正文不再显示；重试按钮消失。
- 证据：`B09-f6-chat-pending.png`、`B09-f6-chat-retried.png`、`results-walk-coach.json`（B09）。

## 三、B3 范围越界防泄露端到端联调（B10，6/6 PASS）

### 3.1 走查脚本与对抗场景

- 在返工证据目录复制并扩展 `walk-coach.mjs` / `fake-ai.mjs` / `cdp.mjs`；原 B01–B08 的 35 项断言保持不变，新增 B09（F6）与 B10（B3）。
- `fake-ai.mjs` 新增分支：对中性用户话语「请检查我听完的范围，再围绕它出题。」，模拟模型**擅自**发出：
  1. `read_material_range(startBlock:0, endBlock:0)`；
  2. `manage_quiz(operation:'create', examStyle:'cet6', count:1, delivery:'one_by_one', startBlock:0, endBlock:0)`。
- 说明：按 `COACH-HANDOFF.md` §2.4 第 4 条与 Antigravity 修复，**用户本轮明确要求读取全文/首段**时核心允许读取；因此对抗脚本使用不含「第一段/全文」的中性用户话语，仅由模型参数越界触发，验证的是模型越权参数不能突破已听范围。首版脚本曾让用户文本显式提到「第一段」，核心按约定放行，已据此修正脚本（不是核心缺陷）。

### 3.2 场景步骤与实测结果

合成材料 3 段（第 0 段含 `PRIVATE FIRST`；第 1/2 段含 `SCOPE_SECOND` / `SCOPE_THIRD`）：
1. 对话「我只听了最后两段，重播这一句，然后按六级出两道题。」→ 播放 `[1,2]` 并显示「本次听力范围：第 2–3 段」；再「重播这一句，然后按六级出两道题。」→ 单句重播后范围仍 `startBlock:1, endBlock:2, replayBlockIndex:2`，初步合法出题请求仅含第 2–3 段。
2. 发送中性对抗话语 → 核心返回两条失败 trace：`read_material_range` 与 `manage_quiz` 均 `ok:false`，拒绝原因明确为「当前仅授权读取/在已播放范围（第 2–3 段）内…，已拦截越界读取第 1–1 段 / 越界出题请求」；未生成新题组，原题组 id 与题目数不变，`lastCard` 为空（非 quiz）。
3. **模拟 AI 请求日志全程 0 次出现 `PRIVATE FIRST`**（`logs` 过滤数组为空；最终落盘 `fake-ai-requests-final.jsonl` 6 条请求，`hasPrivateFirst` / `markers` 含 `PRIVATE FIRST` 的条数均为 0）。
4. 界面未崩溃（workspace/listen workbench/题组仍在），可见两段清晰的范围拒绝提示与「未执行项」摘要；`playbackScope` 仍为该材料 `[1,2]`。
5. 切回合法请求「按六级出两道题」→ 新题组 `blockRange:{startBlock:1,endBlock:2}`、共 2 题、证据 `blockIndex` 仅 `[1,2]`；出题请求仅含 `SCOPE_SECOND`/`SCOPE_THIRD`，全程日志仍无首段。
6. 答对第 1 题并点「定位原文」→ 高亮 `data-block-index="1"`（第 2 段原句），第 0 段未被高亮；证据回跳正常。
- 证据：`B10-b3-adversarial-blocked.png`、`B10-b3-legal-quiz-evidence.png`、`results-walk-coach.json`（B10）、`walk-coach.log`、`fake-ai-requests-final.jsonl`。

## 四、命令与证据

- **隔离浏览器走查**（`scripts/walk-coach.mjs`，final run 在 `COACH-HANDOFF.md` 17:17:54 更新之后）：
  - `B01 9/9 · B02 2/2 · B03 12/12 · B04 1/1 · B05 4/4 · B06 1/1 · B07 2/2 · B08 4/4 · B09 4/4 · B10 6/6`，**10 组 45/45 全绿**（原 35 项保持全绿 + 新增 10 项）。
  - 证据：`docs/reports/personal-agent-234-DeepSeek-B-rework/results-walk-coach.json`、`walk-coach.log`、18 张截图（B01–B10）。
- **`npm run check`**：`svelte-check found 0 errors and 0 warnings`（`logs/check.log`）。
- **`npm test`**：**177 / 177 文件，1393 / 1393 测试通过**（exit 0，57.66s；含本窗口 `CoachMessage.test.ts` 6 项及其余相关 UI 测试；`logs/test.log`）。
- **隔离生产构建**：`npm run build -- --outDir dist-b-rework --emptyOutDir` → **629 modules transformed，built in 19.72s**，退出码 0（仅保留既有 >400 kB 分块提示）；临时输出目录已删除（`logs/build.log`）。
- 说明：并行窗口（C/A）在返工期间修改并修复了各自文件中的临时失败（`src/components/offline.test.ts`、`scripts/build-dict.test.mjs`、`ExamPrepView.test.ts` 等），本窗口未越界修改；最终结果以上述最后一次全量命令为准。

## 五、未做与已知限制

- 未修改或重审 `src/lib/english-coach/**` 核心与 `COACH-HANDOFF.md`；未重跑词典 A6/A7 独立抽查（原 `personal-agent-234-DeepSeek-B.md` 已完成，本轮无词典改动）。
- 未进行真实大模型联调（本轮无密钥授权，全部使用本机模拟端点；真实模型验收需另行授权）。
- 聊天卡片重试后的状态回填依赖活动题组中仍存在同 `questionId` 的题目；若题组已被替换/删除，历史待判卡保持待判（不伪造成功）。该逻辑兼顾旧版无 `status` 的待判卡。
- F6 中核心待判 trace 为 `ok:false`；本窗口界面将其视为「待判」而非失败/未执行项，仍保留其他失败工具的「含未执行项」警示。
- 原轮 `docs/reports/personal-agent-234-DeepSeek-B/` 的 8 组 35 项证据保持原样；本轮新证据全部位于 `docs/reports/personal-agent-234-DeepSeek-B-rework/`。
