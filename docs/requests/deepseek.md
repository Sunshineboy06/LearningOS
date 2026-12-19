# DeepSeek 接口追加登记（v319.0.2 记忆系统改良，2026-12-18）

按 `docs/requests/deepseek-memory-319.0.2.md` 实现 M1–M4 / G1–G4 / R1–R5 时，UI 必须只从 `src/lib/index.ts` 导入核心能力；以下均为**追加导出**，既有导出与签名未改，`src/lib/types.ts` 未修改：

- 绘图（`src/lib/diagram.ts`）：`DIAGRAM_FENCE`、`DIAGRAM_VERSION`、`DIAGRAM_MAX_CHARS`、`DIAGRAM_PROMPT_GUIDE`、`DIAGRAM_FORMAT_EXAMPLE`、`parseDiagramSpec(input: string): DiagramParseResult`、`compileDiagramExpression(expr: string, allowedVars?: Iterable<string>): (scope: Record<string, number>) => number`、`evaluateDiagramExpression(expr: string, scope?: Record<string, number>): number`、`interpolateDiagramText(template: string, evaluate: (expr: string) => number): string`、`formatDiagramNumber(value: number): string`；类型 `DiagramColor`、`DiagramParam`、`DiagramView`、`DiagramElement`、`DiagramStep`、`DiagramSpec`、`DiagramParseResult`。
- 回忆练习（`src/lib/recall.ts`）：`onRecallChanged(cb: () => void): () => void`、`deriveRecallClue`、`recallClueOptions`、`saveRecallItem`、`listRecallItems`、`getRecallItem`、`getRecallItemForSource`、`updateRecallItem`、`removeRecallItem`、`addRecallToReview`、`findRecallSuggestion`、`recallSourceFromItem`、`buildRecallPractice`、`buildRecallOutline`、`extractRecallKeyPoints`、`checkRecallAnswer`、`recallTransferPrompt`、`recallCandidatesFromMessages`；类型 `RecallSourceKind`、`RecallSourceInput`、`RecallItem`、`RecallPracticeUnit`、`RecallPracticeBlock`、`RecallCheckResult`、`ListRecallOptions`、`RecallSuggestionContext`、`RecallSessionCandidate`。

如需把这些导出收回或调整命名，可随时由协调者决定；界面调用点集中在 `SafeMarkdown.svelte`、`DiagramBlock.svelte`、`RecallPanel.svelte` 及两个问答面板。

## 追加导出：问答撤回修改与失败重发（2026-12-18 追加）

用户要求：请求失败时在发送的提问下提供「重新发送」，并可撤回已发送提问修改后重新生成，旧回答立即删除、只展示新回答。为此在聊天接口追加：

- `withdrawChatMessage(messageId: string): Promise<WithdrawChatMessageResult>`：只允许撤回 `role === 'user'` 的消息；删除该消息及同一会话中之后的所有消息，递归删除挂在被删回答上的深究子窗口及其消息，软删除被撤回提问关联的 `inquiries`，并移除已删回答对应的时间线 `chat_asked` 记录。找不到消息/撤回回答时抛中文错误。会触发 `onChatChanged`、必要的 `onInquiriesChanged` / `onTimelineChanged`。
- 类型 `WithdrawChatMessageResult { removedMessageIds: string[]; removedSessionIds: string[]; removedInquiryIds: string[] }`。

既有导出与签名未改，`src/lib/types.ts` 未改；界面调用点：`ReaderChatPanel.svelte`、`ChatSubWindow.svelte`、`CompanionPanel.svelte`。

## 追加导出：考点梳理自动落地课程资料（2026-12-19 追加）

- `getExamOutlineMaterial(planId: string): Promise<ArticleSummary | undefined>`：返回该考试计划最近一次「考点梳理」自动创建/更新的课程资料（`kind: 'markdown'`、`sourceType: 'notes'`，归属计划关联的第一门课程；已删除或不存在时返回 `undefined`）。
- 映射存放在元数据键 `exam-outline-materials-v1`，不新增数据表；既有导出与签名未改，`src/lib/types.ts` 未改；界面调用点：`ExamPrepView.svelte`。
