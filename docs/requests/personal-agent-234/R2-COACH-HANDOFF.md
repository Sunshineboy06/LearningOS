# Coach R2 核心交接给 DeepSeek

新写入的 quiz_grade 卡带 quizId、materialId（均为可选 string，兼容旧记录）。请仅在两者齐全且与当前 quiz.id、quiz.materialId 和当前材料一致时，按 questionId 找题并显示实时状态。旧卡缺身份或不匹配时仅展示历史快照，禁用重试。重试沿用 retryEnglishCoachQuizGrade，传卡片原始 expectedQuizId、expectedMaterialId，附当前 expectedTaskId。仅当前题仍 pending_grade 且可重试时开放。

待判成功落库后 trace.ok=true 表示操作已保存，status=pending_grade、countedInScore=false，按 retryable 显示重试，不能按 correct=false 显示答错。保留完整反馈，不产生 invalid-action，degradedReason 类型不变。真正拒绝保留 ok=false。界面与 B03/B09/B10 走查请由 DeepSeek 处理。

## 并行检查反馈

19:34 的 npm run check 报 src/components/english/coach/pendingGrade.test.ts 第 28–30 行 b09Shape.card.kind/status 推断为 string，共三处。请 DeepSeek 在夹具保留字面量类型（例如 as const 或 satisfies）。本窗口不会改该文件。

内核遇到已有其他题组或无身份的同题号待判历史时，会拒绝无 expectedQuizId 的歧义重试。请继续传入两项原卡身份。

## Agent 评测接口反馈

UI 的 b09Shape 错误已消失。19:36 复查发现 src/lib/agent/eval-runner.ts 第 716 行 r1.toolTraces 不存在，应取 r1.toolCalls，720–721 行的隐式 any 随之可解。请 Antigravity 处理，内核无新增 toolTraces 契约。
