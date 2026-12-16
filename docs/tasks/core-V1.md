# 任务 core-V1：Codex 实现愿景第一批核心能力

协调者：Claude。日期：2026-12-16。
分工已调整：Claude 兼任协调者和前端，Codex 负责核心层，具体见 `AGENTS.md`。Claude 会照着同一份契约并行开发界面，所以**契约不能改**。

## 先读

1. `docs/design/vision.md`：产品愿景，规则以它为准。尤其注意第一节的六条底线、第四节 AI 的边界、第五节的数据骨架。
2. `AGENTS.md`：文件归属和三条命令。
3. 契约：
   - `src/lib/types.ts` 末尾的「Vision V1」一节，另有几处小扩展：`ChatSession.lessonId/examPlanId`、`ChatMessage.thinkingMode/attachments`，以及 `TimelineEventType`、`AiFeatureKind`、`SearchHitType` 的新成员。
   - `src/lib/index.ts` 末尾的「Vision V1」导出块。
   - `src/lib/chat.ts` 里 `SendChatMessageStreamParams` 和 `CreateChatSessionInput` 新增的可选字段，`src/lib/ai.ts` 里 `StreamCompleteOptions.tier`。这几处字段是协调者加的，目前实现会忽略它们。
4. 桩：`model-tiers.ts`、`lessons.ts`、`inquiries.ts`、`insights.ts`、`notes.ts`、`exam-plans.ts`、`today.ts`、`english.ts`，以及辅助文件 `v1-stub.ts`。它们都是内存实现，注释里写了每个函数的语义。**导出签名一个都不改，只替换内部实现。** 做完后删掉 `v1-stub.ts`。

契约不够用时，写进 `docs/requests/core.md`，先绕开，等协调者决定。

## 总原则（每个函数都要遵守）

- **冷启动可用**：没配 AI 时，所有带 `useAi` 的函数走本地拼装，不报错；只有本身必须用 AI 的函数（`gradeWriting`、`generateInsights`、`classifyInquiryGap`、`reviewSpeaking`、`processLessonAsset` 的图片识别）抛 `AiError('no-key')`。
- **不在后台烧 Token**：任何 AI 调用都只能由用户显式触发的函数发起，不加定时器，不在 `onXxxChanged` 回调里调 AI，也不在列表或今天页的读取路径里调 AI。
- **模型分级**：轻量任务走 `light`（标签、分类、小结、口语反馈）；强推理走 `strong`（课堂整理、盲区洞察、写译批改、考前资料）。每次调用都用 `recordAiUsage` 记一条，`feature` 用新的 `AiFeatureKind`。
- **证据溯源**：AI 输出里引用的 id 必须存在于传入的证据里，不存在的直接丢弃。AI 不得编造缺失的推导；板书识别时看不清的地方必须标为低置信度。
- **数据稀疏时保持克制**：证据不够就返回空数组或 `ready: false`，绝不拿一两条记录硬下结论。
- **保护用户手写内容**：`notesMarkdown`、`userEdited` 为真的笔记、`gapSource === 'user'` 的分类，AI 都不能覆盖。
- **首屏体积**：重逻辑（提示词、解析、聚合、AI 调用）放在独立模块里，用 `await import()` 加载。入口 chunk 的 gzip 体积相比本任务开始时（`index-*.js` 124.42 kB）增长不超过 2 kB，报告里写前后数字。

## 1. 存储（Dexie v8）

在 `db.ts` 加 `version(8)`，只加表、不改旧表，旧库升级无损：

| 表 | 主键与索引 |
|---|---|
| `lessons` | `id, spaceId, [spaceId+index], date, status, updatedAt, deletedAt` |
| `lessonAssets` | `id, lessonId, spaceId, sha256, kind, processState, updatedAt, deletedAt` |
| `objects` | `sha256`（字段：`blob`、`size`、`mime`、`refCount`，同样的字节只存一份） |
| `lessonMarks` | `id, lessonId, spaceId, kind, resolved, createdAt, deletedAt` |
| `inquiries` | `id, spaceId, lessonId, articleId, sessionId, messageId, status, gapKind, createdAt, updatedAt, deletedAt` |
| `insights` | `id, status, gapKind, updatedAt` |
| `knowledgeNotes` | `id, layer, spaceId, lessonId, &path, updatedAt, deletedAt` |
| `noteProposals` | `id, noteId, fromNoteId, status, createdAt` |
| `examPlans` | `id, date, stage, *spaceIds, updatedAt, deletedAt` |
| `examSheets` | `id, planId, kind, createdAt, deletedAt` |
| `listeningProgress` | `articleId, updatedAt` |
| `writingAttempts` | `id, kind, createdAt, deletedAt` |
| `expressions` | `id, &textLower, updatedAt, deletedAt` |
| `skillEvidence` | `term, updatedAt`（值是 `WordSkills`） |
| `speakingReviews` | `id, articleId, createdAt, deletedAt` |

同时补齐配套模块：

- **备份**：`backup.ts` 的导出、导入、快照要包含上表。`objects` 里的 blob 走现有的素材二进制方案，`BACKUP_SCHEMA_VERSION` 加一，旧备份仍能导入。
- **回收站**：`TrashEntityType` 加 `'lesson' | 'note' | 'exam_plan'`（`types.ts` 里留了注释，这一处允许你改），在 `trash.ts` 补对应的处理器。删课堂时，它的素材和标记跟着进回收站；删课程（space）时，连同它的课堂一起处理。
- **全局搜索**：`search.ts` 加 `lesson`（标题加笔记）、`inquiry`、`note` 三种命中，`route` 分别是 `/spaces/<id>?tab=lessons&lesson=<id>`、`/footprints?inquiry=<id>`、`/footprints/notes/<id>`。
- **时间线**：新事件在对应动作发生时记录：创建课堂、确认笔记、问题标为已懂或已验证、应用知识建议、新建考试、批改完成。

## 2. AI 思考模式与模型分级（`model-tiers.ts`、`ai.ts`、`chat.ts`）

- `getModelTiers` 和 `setModelTiers` 存 `localStorage`，键沿用桩里的 `lo.modelTiers`。
- 新增内部函数 `resolveTierProvider(tier)`。`streamComplete` 在没传 `providerId` 但传了 `tier` 时用它选模型。没配置的层级回落到默认模型。
- `sendChatMessageStream`：
  - `thinkingMode` 决定系统提示词，默认 `deep`。五种模式的提示词各写一段，放在单独的懒加载模块里：
    - `direct`：给完整推导；
    - `deep`：讲直觉、定义的动机和知识间的联系；
    - `socratic`：每次只给一步提示，然后等用户；
    - `critique`：用户给出证明或思路，AI 只查漏洞和断层，不替用户重写；
    - `explore`：反例、边界条件、推广、其他解法。
    写入的 `ChatMessage.thinkingMode` 要记录实际用的模式。
  - `context` 里的 `selection`、`page`、`lessonId`、`examPlanId` 作为环境写进提示词。传了 `lessonId` 时，带上该课的标记和已确认笔记的摘要；传了 `examPlanId` 时，带上考试范围。
  - `attachments` 里的图片按 OpenAI 兼容格式发送（`content` 数组加 `image_url`）。消息里只存 `assetId`，不存 `dataUrl`；带 `dataUrl` 的附件先通过 `addLessonAssets` 存入（有 `lessonId` 时）。模型不支持图片导致失败时，给中文提示，不吞掉错误。
  - 每条用户消息自动生成一个 `Inquiry`：`source` 取 `lesson`（有 `lessonId`）、`reader`（有 `articleId`）或 `chat`。除非 `recordInquiry === false`。AI 回复失败时 Inquiry 也保留。
- `createChatSession` 要存 `lessonId` 和 `examPlanId`；新增内部函数 `getOrCreateLessonChatSession`，供课堂伴随面板使用。

## 3. 课堂（`lessons.ts`）

- **编号**：`createLesson` 的 `index` 取同课程最大值加一（`deleteLesson` 之后不回收编号），标题默认「第 N 讲」。`getCurrentLesson` 返回今天、状态为 `live` 的那一讲。
- **素材入库**：`addLessonAssets` 对文件算 SHA-256，`objects` 表按 sha 去重并维护引用计数。同一节课里重复的文件放进 `duplicates` 返回；跨课程的同一文件只存一份字节，各自建 asset。类型判断：
  - 图片默认是板书（`board`）；
  - 音频是 `audio`；
  - `.txt`、`.md`、`.srt`、`.vtt` 是转写（`transcript`）。字幕格式要解析成按时间排好的纯文本，保留 `[mm:ss]` 前缀；
  - `.pdf`、`.pptx`、`.docx` 是课件（`slides`），并调用现有的 `importFile(file, { spaceId })` 导入成课程资料，把文章 id 追加到 `lesson.articleIds`。
- **时间**：`takenAt` 优先读 JPEG EXIF 里的 DateTimeOriginal（自己写一个小解析器，不加依赖），读不到就用 `file.lastModified`。
- **原图保护**：`getLessonAssetBlob` 永远返回原始字节，任何处理都不覆盖原图。
- **识别**：`processLessonAsset` 处理板书或照片时调用 strong 层的视觉模型，输出 Markdown 加 LaTeX。约定模型把看不清的地方写成 `⟦?原文猜测|说明⟧`，核心层把标记剥掉，换算成 `lowConfidence` 区间（偏移基于剥离后的文本）。`processState` 依次走 `queued`、`processing`、`done` 或 `failed`，失败时写 `processError`。处理转写时只做整理（分段、去口头禅），不调 AI 也行。音频暂不转写（等 V3 的本地 ASR），直接返回 `processState: 'none'` 并说明。
- **整理**：`organizeLesson` 把这些内容合流成一份草稿：已识别的板书（按 `takenAt` 排序）、转写、课件文字（取对应文章的块）、本讲的 Inquiry 和 AI 回答要点、课堂标记。
  - `useAi !== false` 且配了 AI 时，调 strong 层流式生成 `draftMarkdown`；
  - 否则在本地按「板书、转写摘录、课上问题、标记」的结构拼装。
  - 要求不编造推导；有低置信度的地方保留 `⟦?⟧` 标记，留给用户在对照视图里校对。
- **确认**：`confirmLessonNotes` 写入 `notesMarkdown`，状态改为 `organized`。同时创建或更新一条 `layer: 'knowledge'` 的 `KnowledgeNote`（带 `lessonId`，路径是 `courses/<课程名>/第N讲 <标题>.md`），记录时间线。
- **标记**：`createLessonMark` 和 `listLessonMarks` 按桩的语义实现。

## 4. 足迹：问题库、盲区洞察、成长叙事（`inquiries.ts`、`insights.ts`）

- **问题库**：`listInquiries` 支持全部过滤条件。`query` 先用子串匹配，同时接入 `globalSearch`。`updateInquiry` 的规则照桩实现（`gapSource`、`resolvedAt`）。
- **分类**：`classifyInquiryGap` 用 light 层，带上该问题的对话上下文，要求模型输出五类之一。用户已经手动分类的，直接原样返回。
- **最近值得再看**：`getRevisitInquiries` 的规则照桩注释，额外排除 24 小时内刚问的（刚问完不需要再看）。
- **洞察门槛**：`insightReadiness` 的证据包括：有 `gapKind` 的 Inquiry、有 `errorReason` 或 `wrongCount ≥ 2` 的错题、`confused`/`revisit` 类型的标记。至少 12 条才算 `ready`。要出跨课程洞察，还需要至少 2 门课各有 3 条以上证据。门槛写成常量。
- **生成洞察**：`generateInsights` 调 strong 层，模型返回 JSON：`{ title, summary, gapKind, spaceIds, evidenceIds[] }[]`。至少要有 3 条有效证据 id 才保留，无效 id 一律丢弃。存为 `candidate`，与已有洞察标题高度相似的不重复写入。证据不够时直接抛中文错误。
- **成长叙事**：`getGrowthStories` 只从真实记录推导，不调 AI：
  - 错题：做错过、后来 `status === 'mastered'` 或连续做对，中间的复习和尝试作为 `steps`；
  - Inquiry：从 `open` 走到 `verified`，同一知识点或同一讲里后来的提问作为 `steps`。
  按 `after.at` 从新到旧排序。

## 5. 知识库（`notes.ts`）

- **三层**：
  - `raw` 层指原始对话本身（`chatSessions`），不必复制成笔记；
  - `generateDigest` 把一段时间内的对话、Inquiry、课堂笔记归纳成一条 `digest`。有 AI 时用 light 层，没有时本地列出问题和结论；
  - `proposeFromDigest` 用 light 层，把小结对照已有的 `knowledge` 笔记（用 `textSimilarity` 找候选）产出 `NoteProposal`：命中已有笔记就填 `noteId`、只追加内容，否则作为新笔记。
  - `applyNoteProposal` 在目标笔记末尾追加一节「补充 · 日期」，**绝不改动已有文字**。
- **路径**：`path` 在笔记创建时生成：`knowledge` 放 `courses/<课程名>/<标题>.md`（无课程放 `courses/通用/`），`digest` 放 `reflections/<YYYY-MM-DD> <标题>.md`。路径重名时加「 2」「 3」，生成后不再变；改标题也不改路径。
- **关联**：`suggestNoteLinks` 用本地相似度，不调 AI，返回理由（同课程、同讲、共同术语）。`linkNotes` 双向存储。
- **导出**：`exportKnowledgeMarkdown` 输出 Obsidian 兼容的 front matter（`title`、`layer`、`course`、`lesson`、`sources`、`created`、`updated`），正文末尾追加 `## 相关` 加 `[[标题]]` 双链。LaTeX 原样保留。

## 6. 备考（`exam-plans.ts`）

- **CRUD**：照桩实现。`listExamPlans` 先列未来的（按日期升序），再列过去的（按日期降序）。
- **范围收集**：`collectExamScope` 收集考试范围内的全部积累：
  - `lessonIds` 指定的课堂（为空时取 `spaceIds` 下全部课堂）；
  - 这些课堂的标记、Inquiry（含同课程下 `examPlanId` 指向本考试的）；
  - 这些课程里未掌握的错题、薄弱知识点（`getSpaceWeakPoints`）、`knowledge` 和 `digest` 笔记；
  - `referenceArticleIds` 和课堂关联的资料。
- **生成资料**：`generateExamSheet` 生成四种资料：
  - `outline`：考点与题型梳理；
  - `night_before`：考前一晚清单。核心是没掌握的错题、`open` 的 Inquiry、薄弱点，按课堂顺序排；
  - `morning`：考试当天早晨速记。只留公式、定义和易错点，控制在一屏内；
  - `review_pdf`：完整讲义。章节结构加已确认的课堂笔记，供界面打印成 PDF。

  每种都有本地拼装版（`origin: 'local'`）和 strong 层 AI 版。`sources` 要列出实际用到的课堂、笔记和错题。
- **阶段**：`stage` 只由界面推进，核心层不自动改。诊断、专项训练和模考继续复用 `exams.ts`，有需要时可以加按知识点筛题的内部参数，但不改对外签名。

## 7. 今天（`today.ts`）

`getTodayDigest` 要轻、要快，不调 AI，书架 50 篇文章、20 门课的数据量下耗时不超过 50 ms：

- `resume`：取 `getLastLearningLocation`；同时找该位置（文章 id 或 `lessonId`）最近的聊天会话，作为 `sessionId`。
- `revisit`：取 `getRevisitInquiries(3)`。
- `upcomingExam`：21 天内最近的一场考试。
- `suggestion`：14 天内有考试时进入 `sprint`，`route` 是 `/exam/<id>`；否则平时为 `calm`，只在确实有事可做时给一句话（比如 N 个到期复习、上次课堂还没整理），没有就返回 `null`。

## 8. 英语（`english.ts`）

- **精听阶梯**：照桩实现，存 Dexie。
- **写译批改**：`gradeWriting` 调 strong 层，要求返回 JSON（`score`，按四六级 15 分制；`issues`；`improved`；`expressions`）。
  - `excerpt` 不是原文子串的 issue 一律丢弃；
  - 识别原文里用到的已收藏生词，记一条 `write` 维度的正确证据；
  - 时间线记录 `writing_graded`。
- **错误画像**：`getEnglishErrorProfile` 按 issue 类型计数；`recurring` 把相似的 `excerpt`/`suggestion` 归成同一模式，次数 ≥ 2 才列出。
- **表达库**：`saveExpression` 按小写文本做到幂等。
- **四维掌握感知**：`recordSkillEvidence` 和 `getWordSkills` 的等级规则：
  - `none`：0 条证据；
  - `seen`：有证据，但一次都没做对；
  - `working`：至少做对过 1 次；
  - `solid`：做对 3 次以上，且分布在至少 2 个不同的日子。

  在核心层接入已有的证据来源：词本复习评分 ≥ 3 记一条 `read` 正确证据，评 1 记 `read` 错误证据；文章练习答对或答错收藏词也记 `read`。听和说的证据由界面或口语复盘调用。
- **口语提示词**：`buildSpeakingPrompt` 在本地生成英文提示词，不调 AI，内容包括：文章标题和前几段摘要（≤ 600 字符）、最近 14 天收藏的词（≤ 12 个）、错误画像里反复出现的问题（≤ 5 条），并按 `target` 和 `focus` 调整说法，比如 ChatGPT 语音模式、Gemini Live、四六级口试格式。
- **口语复盘**：`saveSpeakingReview` 统计用户实际用到的收藏词，填入 `usedWords`，每个词记一条 `speak` 正确证据。`reviewSpeaking` 调 light 层，给中文反馈。

## 9. 测试（vitest）

每个模块写一个测试文件，至少覆盖：

- **数据库**：Dexie 从 v7 升级到 v8 无损；
- **素材**：SHA-256 去重和引用计数；SRT/VTT 解析；EXIF 时间读取（准备一个最小的 JPEG 夹具）；
- **识别与整理**：低置信度标记的剥离和偏移计算；没配 AI 时 `organizeLesson` 走本地路径；`confirmLessonNotes` 生成 knowledge 笔记；
- **聊天**：自动生成 Inquiry；`recordInquiry: false`；思考模式进入系统提示词；`tier` 选到正确的模型；
- **问题库与洞察**：用户分类不被 AI 覆盖；洞察门槛的各种边界；无效证据 id 被丢弃；成长叙事的推导；
- **知识库**：`applyNoteProposal` 只追加内容；路径唯一且稳定；导出的 front matter 和双链；
- **备考与今天**：`collectExamScope` 的范围规则；四种资料的本地拼装；`getTodayDigest` 的 `calm`/`sprint` 分支；
- **英语**：`gradeWriting` 丢弃非子串的 issue；`recurring` 归并；四维等级规则；
- **配套模块**：备份往返包含新表；回收站恢复课堂时连同素材；
- `contract.test.ts` 通过（不改它）。

AI 一律在测试里 mock，不发真实请求。

## 交付

写 `docs/reports/core-V1.md`（简体中文），包括：做了什么、没做什么及原因、三条命令的实测结果、入口 chunk 前后体积、`getTodayDigest` 的耗时数字、已知问题和请求。

- `npm run check`、`npm test`、`npm run build` 全部通过。
- 不改界面文件（`src/views`、`src/components`、`src/App.svelte`、`src/styles`）。
- 不改 `package.json`，不装依赖。
- 不执行任何改变 git 状态的命令。
- 全程简体中文。

完成 core-V1 并通过验收后，再做 `docs/tasks/core-V2.md`（本地数据服务）。
