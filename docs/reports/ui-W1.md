# ui-W1 报告：备考页的范围诊断、专项训练与模考

日期：2026-12-16。协调者（Claude）完成。依赖 core-W1（`44a0a8d`）。

## 做了什么

- **合同登记**（工作区里另一方的网关改动尚未提交，所以只在文件末尾追加独立代码，不碰他们的行）：
  - `src/lib/index.ts`：导出 `getExamPracticeOverview`、`generateExamQuestions`、`startExamDiagnostic`、
    `getExamDrillQueue`、`assembleExamMock`，以及类型 `ExamWeakSpot`、`ExamPracticeOverview`、`ExamDrillItem`、
    `ExamScopeOptions`、`GenerateExamQuestionsOptions`、`GenerateExamQuestionsResult`、`ScopedQuestion`。
    这些类型直接从 `exam-practice.ts` 转出；`types.ts` 本轮没改，等网关改动提交后再挪进去。
  - `src/lib/contract.test.ts`：`FUNCTIONS` 末尾加 `// W1` 五项。
- **`src/components/exam/QuestionInput.svelte`**（新）：单选、判断、填空、简答四种题型的作答控件。
  - 题干走 `SafeMarkdown`，没有用 `{@html}`。
  - 「____」会被 Markdown 当成强调符号吃掉，显示前先换成「（　　）」。
  - 填空题按 Enter 提交。
- **`src/components/exam/ExamPractice.svelte`**（新）：备考页诊断、专项、模考三个阶段共用的面板。
  - 顶部：范围内题数、错题数、各课堂题数（0 题的课堂标红）。课程题库里没标课堂的题可勾选纳入。
    「根据范围内的课堂材料出题」可选 5/8/12/20 道，可中途停止；没配 AI 时点击跳到设置。
  - 诊断：开始、恢复没做完的诊断、逐题判分反馈、结果页。概览里列出上次诊断的正确率和薄弱课堂/知识点。
  - 专项：列出前 6 道并标明原因（「错题重练」或「薄弱：某某」），逐题作答，最后给汇总。
  - 模考：自选题量和时长，组卷后倒计时，答案 1.2 秒自动存草稿。「稍后继续」离开后可回来接着做，计时不重置。
    时间到自动交卷。交卷后显示分数、各知识点表现和建议。
  - 参考答案按题型显示：判断显示「正确/错误」，单选显示「C. 3/4」，不显示原始的 `false` / `C`。
  - 多门课的考试里，每道题标出所属课程。
  - 简答题在有 AI 时用 AI 判分（`useAiGrading: aiReady()`）。
- **`src/views/ExamPrepView.svelte`**：诊断、专项、模考三个阶段原来是跳去各门课的题库，现在直接在备考页里做。
  标题旁注明「只用范围内 N 节课堂的题」或「用所选课程全部课堂的题」。

## 浏览器实测（Browser pane，`http://127.0.0.1:5173`，临时测试数据，测完已删）

测试数据：一门课、三节课堂，考试只选前两节，6 道题（其中 1 道在第七讲，1 道没标课堂）。

| 检查项 | 结果 |
|---|---|
| 范围统计 | 4 道（第七讲那道被排除），没标课堂的 1 道可勾选；勾选后变 5 道 ✔ |
| 诊断 | 开始、两题故意答错、热更新后从「继续上次没做完的（2/4）」恢复、做完出结果（2/4，50%）✔ |
| 弱项 | 概览出现「课堂 · 第一讲 随机事件 · 0% · 2 次」✔ |
| 专项 | 队列是两道错题，标「错题重练」；两题答对，汇总正确 ✔ |
| 模考 | 含没标课堂的题，5 题倒计时；草稿写进数据库（`C`、`1`），且带 `examPlanId` 与 `includeUnassigned` ✔ |
| 稍后继续 | 回来后答案还在，计时接着走（59:22）✔ |
| 交卷 | 11/26 分，答对 2、未答 3，正确率 40% ✔ |
| 控制台 | 只有 `/api/v1/health` 的 500（本地数据服务没开，和 V2 验收时一样） |

实测中发现并修复了：
1. 点「开始诊断」后答题界面立刻被关掉。原因是父页面刷新后换了一个新的 `plan` 对象，「切换阶段就关闭答题」的 effect 因此误触发。改为只在阶段值真的变化时才触发。
2. 填空题的「____」不显示。
3. 判断题参考答案显示成 `false`。
4. 专项全部答对时仍提示「答错的题已经记进错题本」。
5. 模考报告里有一句提示和 core 给的建议重复，已删掉。

**没有测到**：
- 用真实 AI 出题，以及简答题的 AI 判分（这个浏览器里没配 AI）。
- 时间到自动交卷（要等满时长）。
- 两门课混合的考试，只在 core 的单元测试里测过。
- 手机宽度。

另外，`localhost:5173` 当时因为本机网络反复切换（`ERR_NETWORK_CHANGED`）加载不出来，所以改在 `127.0.0.1` 上测。

## 三条命令

```
npm run check  → 1069 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS
npm test       → Test Files 58 passed (58)，Tests 600 passed (600)
npm run build  → ✓ built in 11.84s；入口 index-*.js 365.60 kB，gzip 122.27 kB；ExamPrepView 48.05 kB，gzip 17.73 kB
```

入口 gzip 比 core-W1 时（122.21 kB）多 0.06 kB，是 `index.ts` 里的转出代码；诊断、专项、模考的逻辑仍然懒加载。

## 已知问题

- 诊断结果页的建议文字来自 core（课程诊断原有的文案）。题目没挂知识点时，也会出现「知识点表现均衡」这类说法。
