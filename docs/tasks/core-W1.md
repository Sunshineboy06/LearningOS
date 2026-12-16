# 任务 core-W1 — Codex：按考试范围的诊断、专项训练与模考

**前置**：core-V2 已验收（`37ddc85`）。方案依据 `docs/design/vision.md` 第三节第 4 条：系统串联该范围内本学期的
课堂板书、转写重点、历史提问与错题，逐步支持「考点梳理 → 诊断测试 → 针对性专项训练 → 限时模拟考 → 考前冲刺」。

## 现状与问题

备考页五个阶段里，诊断、专项、模考三步现在只是跳到**整门课**的题库（`startDiagnostic(spaceId)`、
`assembleMockExam(spaceId)`、错题本）。题目不知道自己属于哪节课堂，所以：

- 考试只考第 1–6 讲时，诊断和模考仍然会抽到第 7 讲以后的题；
- 跨两门课的考试（`spaceIds.length > 1`）没法一起诊断或组卷；
- 题库空的时候没有办法从范围内的课堂笔记、板书识别文字和提问里出题，学生只能先手动导题。

## 工作方式（本轮特殊）

工作区里有另一方正在修改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`vite.config.ts`、
`src/lib/ai.ts`、`src/lib/ai-providers.ts`、`src/lib/chat-store.ts` 等文件，尚未提交。**本任务不要修改这些文件**，
也不要提交、暂存或还原它们。

- 新的类型和函数全部写在新文件 `src/lib/exam-practice.ts`（可再拆 `src/lib/exam-practice/**`），
  类型先从这个文件自己 `export`。协调者在工作区干净后把它们登记进 `types.ts` / `index.ts` / `contract.test.ts`，
  届时签名**不得再变**，所以请严格按下面的签名实现。
- 需要给已有记录加字段（`BankQuestion.lessonId` 等，见下）时，在 `exam-practice.ts` 里用扩展接口表达
  （如 `type ScopedQuestion = BankQuestion & { lessonId?: string; sources?: NoteSource[] }`），数据照常写进现有
  `questionBank` / `exams` / `diagnosticSessions` 表；不升级 Dexie 版本、不加索引（字段只是多存，不按它查询）。
- AI 调用只用现有导出的函数（`streamComplete` 等）且只 import，不改 `ai.ts`。

## 合同（协调者会原样登记）

```ts
// 现有记录上的可选新字段（只多存，不建索引）
BankQuestion.lessonId?: string;          // 题目出自哪节课堂
BankQuestion.sources?: NoteSource[];     // 出题依据：课堂笔记、板书、提问、知识笔记
MockExam.examPlanId?: string;            // 按考试范围组的卷
DiagnosticSession.examPlanId?: string;   // 按考试范围做的诊断

export interface ExamWeakSpot {
  kind: 'knowledge_point' | 'lesson';
  id: string;
  label: string;
  /** 0..1，来自最近一次范围诊断及之后的作答 */
  accuracy: number;
  attempts: number;
}

export interface ExamPracticeOverview {
  planId: string;
  /** 范围内可用的题目数 */
  questionCount: number;
  /** 课程里没有标课堂、默认不算进范围的题目数（界面可让学生选择一起用） */
  unassignedCount: number;
  byLesson: { lessonId: string; title: string; questions: number }[];
  latestDiagnostic?: { sessionId: string; completedAt: number; accuracy: number; weak: ExamWeakSpot[] };
  openWrong: number;
  masteredWrong: number;
  latestMock?: { examId: string; submittedAt: number; score: number; totalPoints: number };
}

export interface ExamDrillItem {
  question: BankQuestion;
  reason: 'wrong' | 'weak_spot';
  wrongQuestionId?: string;
  weakSpot?: ExamWeakSpot;
}

export interface ExamScopeOptions {
  /** 把课程里未标课堂的题也算进范围；默认 false */
  includeUnassigned?: boolean;
}

export interface GenerateExamQuestionsOptions {
  count?: number;              // 默认 8，上限 20
  lessonIds?: string[];        // 只从这些课堂出题；默认整个考试范围
  signal?: AbortSignal;
}

export interface GenerateExamQuestionsResult {
  planId: string;
  source: 'ai' | 'local';
  fallbackReason?: string;
  questions: BankQuestion[];
}

export function getExamPracticeOverview(planId: string, opts?: ExamScopeOptions): Promise<ExamPracticeOverview>;
export function generateExamQuestions(planId: string, opts?: GenerateExamQuestionsOptions): Promise<GenerateExamQuestionsResult>;
export function startExamDiagnostic(planId: string, opts?: ExamScopeOptions & { maxQuestions?: number }): Promise<StartDiagnosticOutput>;
export function getExamDrillQueue(planId: string, opts?: ExamScopeOptions & { limit?: number }): Promise<ExamDrillItem[]>;
export function assembleExamMock(planId: string, opts?: ExamScopeOptions & AssembleMockExamOptions): Promise<MockExam>;
```

作答、交卷沿用现有导出：`submitDiagnosticAnswer`、`submitQuestionAttempt`、`startMockExam`、`saveExamDraft`、
`submitMockExam`。变更通知沿用 `onExamsChanged` / `onExamPlansChanged`，不新增信号。

## 规则

1. **范围判定**：题目属于考试范围，当且仅当 `spaceId ∈ plan.spaceIds`，并且满足其一——
   `plan.lessonIds` 为空；或 `lessonId ∈ plan.lessonIds`；或 `knowledgePointId ∈ plan.knowledgePointIds`。
   没有 `lessonId` 的题在 `plan.lessonIds` 非空时只计入 `unassignedCount`，`includeUnassigned: true` 时才进范围。
   已删除（`deletedAt`）的题、课堂、课程一律不算。
2. **出题** `generateExamQuestions`：只在学生点击时调用，用强推理档（`tier: 'strong'`）。材料按顺序取范围内的
   课堂笔记（`notesMarkdown`/`draftMarkdown`）、已核对的板书识别文字、课堂附件转写、未解决的提问、知识笔记（layer ≠ raw）。
   - 每道题写入 `questionBank`，带 `spaceId`、`lessonId`（能确定时）、`sourceType: 'ai'`、`sources`（逐题指向真实材料）。
   - **不编造**：模型返回的题如果找不到对应材料、或 `sources` 指向范围外，丢弃。材料总字数不足（建议 < 300 字）或没配置 AI 时，
     返回 `source: 'local'`、`questions: []` 和中文 `fallbackReason`，不抛错。
   - 支持 `signal` 取消；取消时已写入的题保留，不回滚。
3. **诊断** `startExamDiagnostic`：题池 = 范围内的题，复用现有自适应选题；会话写 `examPlanId`，`spaceId` 取 `plan.spaceIds[0]`。
   题池为空时抛中文错误，提示先出题或导题。
4. **弱项**：`ExamWeakSpot` 由最近一次带 `examPlanId` 的已完成诊断，加上之后范围内题目的作答记录计算；按正确率升序，
   至少 2 次作答才算弱项。课堂维度用 `lessonId`，知识点维度用 `knowledgePointId`。
5. **专项** `getExamDrillQueue`：先放范围内 `open`/`reviewing` 的错题（按 `nextReviewAt`、`wrongCount`），再从弱项里补
   没做对过的题；去重；默认 `limit` 20。
6. **模考** `assembleExamMock`：从范围内组卷，跨多门课时题目可混合；`spaceId` 取 `plan.spaceIds[0]`，写 `examPlanId`。
   请确认现有 `startMockExam` / `submitMockExam` / 报告在题目来自多门课时仍然正确，不正确就修（这些在你的文件里）。
7. **概览** `getExamPracticeOverview`：纯本地计算，不调用 AI，单次 < 50 ms（示例库规模）。
8. 本地数据服务（V2）照常工作：新字段随记录写透；全文检索不需要改。
9. 懒加载：`exam-practice.ts` 里的 AI 提示词和组卷逻辑放在 `await import()` 之后，入口体积不增加（以构建结果为准）。

## 测试（fake-indexeddb）

- 范围判定：`lessonIds` 为空 / 非空、`knowledgePointIds`、`includeUnassigned`、跨两门课、已删除记录。
- 出题：mock AI 返回含伪造来源的题 → 被丢弃；材料不足 → `local` + 原因；取消 → 已写题保留。
- 诊断与模考带 `examPlanId`；只抽范围内的题；跨课组卷后作答、交卷、报告正确。
- 弱项与专项队列的排序、去重、2 次作答门槛。
- 不修改上面列出的“另一方正在修改”的文件（交付时 `git status` 里这些文件的改动应与开工前完全一致）。

## 交付

`docs/reports/core-W1.md`（简体中文）：做了什么、没做什么及原因、三条命令实测结果、首屏体积前后、对合同的任何疑问
（写在 `docs/requests/core.md`，不要自行改签名）。不改界面文件、不改 `package.json`、不装依赖、不改变 git 状态。
