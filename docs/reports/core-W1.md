# core-W1 报告：按考试范围的诊断、专项训练与模考

日期：2026-12-16。实现由 Codex 完成大部分；Codex 额度用尽后，协调者（Claude）接手收尾、修复与核对。任务单：`docs/tasks/core-W1.md`。

## 做了什么

### 新文件（全部在 core 层，界面未改）

| 文件 | 内容 |
|---|---|
| `src/lib/exam-practice.ts` | 合同类型（`ExamWeakSpot`、`ExamPracticeOverview`、`ExamDrillItem`、`ExamScopeOptions`、`GenerateExamQuestionsOptions/Result`）与五个入口函数；扩展记录类型 `ScopedQuestion` / `ScopedMockExam` / `ScopedDiagnosticSession`。本文件只含类型和 `await import()` 外壳 |
| `src/lib/exam-practice/scope.ts` | 范围判定：`practiceScope`、`questionPool`、`scopedWrongs` |
| `src/lib/exam-practice/progress.ts` | 概览、弱项（最近一次范围诊断及之后的作答，≥2 次且正确率 < 0.7）、专项队列 |
| `src/lib/exam-practice/start.ts` | 范围诊断、范围组卷 |
| `src/lib/exam-practice/generate.ts` | 从范围内材料出题（强推理档），逐题核对来源 |
| `src/lib/exam-practice.test.ts` | 8 组测试 |

### 对 `src/lib/exams-store.ts` 的改动（Codex）

- 抽出 `assembleFromPool`、`startFromPool`，原 `assembleMockExam`、`startDiagnostic` 行为不变；`parseAiQuestions` 改为导出供出题复用。
- 带 `examPlanId` 的诊断：后续每次作答都按同一考试范围选下一题，不会退回整门课的题库。
- 交卷报告的知识点名称改为按题目实际的知识点查，跨两门课时第二门课的知识点名称也能显示。
- `submitQuestionAttempt`：把写错题本、更新知识点、记一条 `exercise_completed`（`meta.kind = 'bank_attempt'`）放进同一个事务，弱项统计据此计入单题练习。已核对：事务内只用到错题、知识点、闪卡、时间线四张表，都在事务范围内。
- 范围诊断与范围模考提交后额外发 `examplansChanged`，备考页可据此刷新。

### 协调者接手后的修改

- **出题材料去重**（`generate.ts`）：确认课堂笔记时，系统会把同样的文字镜像成一份知识笔记，原实现会把同一段文字给模型送两遍，占掉最多 6000 字额度。改为材料按全文去重，重复的只送一次。这也是接手时唯一失败的测试（期望 5 份材料，实际 6 份）的原因。

## 与任务单逐条核对

1. 范围判定：按课程、课堂、知识点三条判定。考试选了具体课堂时，没标课堂的题只计入 `unassignedCount`，`includeUnassigned: true` 时才算进范围。已删除的题、课堂、课程、知识点都不算。课堂选择里如果有已删除的课堂，**不会**退化成“全部课堂”。✔
2. 出题：只在调用时请求一次模型，用 `strong` 档。材料依次为课堂笔记、已核对板书、转写、未解决提问、非 raw 知识笔记。来源伪造、来源在范围外、混用不同课堂来源、模型自报的课程或课堂对不上的题，一律丢弃。模型运行期间材料被删改的，也不信任。材料不足 300 字或未配置 AI 时返回 `local` 和原因，不发请求。取消时已写入的题保留。✔
3. 诊断：题池为范围内的题；会话带 `examPlanId`，`spaceId` 取第一门课；题池为空时抛中文错误。✔
4. 弱项：按课堂和知识点两个维度统计，正确率升序，至少 2 次作答才算弱项。✔
5. 专项：先排错题（按 `nextReviewAt`、`wrongCount`），再从弱项里补没做对过的题；去重；`limit` 默认 20。✔
6. 模考：跨课混合组卷，两门课的题尽量均衡；作答、草稿、交卷、报告、错题本、知识点掌握度在跨课时都正确（有测试）。✔
7. 概览：纯本地计算。两门课 500 题，三次实测 67.05 / 73.98 / 76.36 ms（fake-indexeddb，冷启动单次）。任务单要求 < 50 ms；fake-indexeddb 比真实 IndexedDB 慢，真实浏览器里未测。△
8. 本地数据服务：新字段随记录照常写透，未改服务端。✔
9. 懒加载：入口包里没有 exam-practice 的任何代码（核对了构建产物）。✔

## 没做什么及原因

- **还没登记进合同**（`types.ts` / `index.ts` / `contract.test.ts`）。这三个文件里有另一方（网关任务）未提交的改动，本轮不碰。界面现在还不能调用这些函数。等工作区干净后由协调者登记，签名按任务单原样不变。
- **备考页前端**没做，依赖上一条。
- 没有用真实 AI 服务出题，测试里用的是模拟回复。
- 没有在真实浏览器里测概览耗时。

## 三条命令（2026-12-16，工作区含另一方未提交改动）

```
npm run check  → svelte-check 1067 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS
npm test       → Test Files 58 passed (58)，Tests 593 passed (593)
npm run build  → ✓ built in 6.46s；入口 index-*.js 365.51 kB，gzip 122.21 kB
```

入口 gzip 比 V2 验收（120.03 kB）多 2.2 kB，来自另一方的网关代码（产物中可检出 `gateway` 字样，检不出 exam-practice 的任何字符串）。预算 126.42 kB 内。

## 已知问题

- `submitQuestionAttempt` 现在每次单题练习都会写一条时间线事件，足迹时间线里会多出“题库练习答对/答错”的条目。这是弱项统计需要的，但界面是否展示它们需要协调者决定（目前 `exercise_completed` 类型已在时间线里显示）。
- 弱项计算每次都扫一遍范围内所有课程的诊断与考试记录，题量很大时可能变慢。
