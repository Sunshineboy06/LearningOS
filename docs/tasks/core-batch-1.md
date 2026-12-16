# core 任务：第一批使用反馈（底层部分）

负责人：Core（Codex）。审查：协调者（Claude）。日期：2026-12-17。

用户在使用桌面版时提了 13 条问题，协调者逐条查过原因，记在 [`issues-batch.md`](issues-batch.md)。
**动手前先读完那份文档里对应的条目**，里面有用户原话、现状和代码位置。本任务单只列**底层要做的部分**。
界面部分（第 2、4、5、6、7、8 条全部，以及其他各条的界面改动）由协调者做，**不要改任何 `.svelte` 文件**。

以下现状是协调者读代码得出的，动手前先确认；如果发现与描述不符，在报告里说明。

## 契约改动的特别授权

本任务需要新增不少导出。为了不来回走 `docs/requests/`，协调者在此**预先批准**下面「契约新增」各节列出的签名，
Codex 可以直接把它们加进 `src/lib/types.ts` 和 `src/lib/index.ts`，并把新函数名补进 `src/lib/contract.test.ts` 的 `FUNCTIONS` 列表。限制如下：

- **只能新增**。不能删除、改名，也不能改动任何已有导出的签名或已有类型的已有字段。新增的类型字段一律可选（`?:`）。
- 签名可以微调（参数名、可选项），但要在报告里逐条列出最终签名，并说明和本文的差异。
- 本文没列出、又确实需要的契约改动，照旧写进 `docs/requests/core.md`，先不实现。

## 通用约束

- 只改 `src/lib/**`、`scripts/**`，加上上面授权的三个契约文件。不新增依赖。
- Dexie 升级要保证老数据不丢，并补迁移测试。可以参照 `db-v8.test.ts` 和上一轮 v9 的写法。
- 新表要接入备份导出 / 导入（`backup.ts`）。是否参与本地数据服务同步（`storage/outbox.ts`、`storage/replicate.ts`），
  按「用户数据要同步，派生缓存不同步」判断，并在报告里写明每张新表的处理。
- **不迁移用户的真实数据**：所有迁移都只写在代码和测试里。会改变用户数据含义的迁移（第 9 条）必须做成显式函数，
  由界面在用户确认后调用，不能在数据库升级时自动执行。
- 新的大块数据（词库索引、内置练习素材）一律懒加载（`await import(...)` 或按需 `fetch` 同源静态文件），
  首屏 gzip 不超过 126.42 kB（当前 124.60 kB）。
- 内置文本素材必须是**原创**的，不能照搬四六级真题原文或任何有版权的文章。
- 用户可见的文案用简体中文。

---

## 优先级与范围

按顺序做。前一项通过自测后再做下一项；时间不够时，按顺序完成，没做的写进报告。

| 顺序 | 对应条目 | 内容 |
|---|---|---|
| 1 | 第 3 条 | 判断资料有没有可读内容 |
| 2 | 第 13 条 | 足迹问题分「知识卡点 / 一般提问」 |
| 3 | 第 11 条 | 生词最近标记时间、自带词库分页查询 |
| 4 | 第 10 条 | 资料性质判断（英文阅读 / 课程资料） |
| 5 | 第 9 条 | 课程考试统一到 `ExamPlan` |
| 6 | 第 12 条 | 背单词：每日新词计划 |
| 7 | 第 1 条 | 英语训练素材：内置题目 + AI 出题 |
| 8（可选） | 第 3 条 | 给已有资料补回原件 |

---

## 1. 判断资料有没有可读内容（第 3 条）

导入了不含原件的备份后，扫描版 PDF 既没有原件，也没有提取出的文字，阅读器只能显示空白页。界面要在所有入口拦住这类资料，需要一个统一的判断。

**契约新增**

```ts
// types.ts
export type ArticleReadability = 'ok' | 'missing-original';
// ArticleSummary 新增可选字段
readability?: ArticleReadability;

// index.ts
getArticleReadability, // (id: string) => Promise<ArticleReadability>
```

**要求**

- `missing-original` 的判定：没有原件（`materialBlobs` 里没有这份资料），同时 `blocks` 里没有非空文字，
  并且 `materialPages` 里也没有非空文字。其余情况都是 `ok`，包括有原件但没文字的扫描版、没原件但有文字的资料。
- `listArticles()` 返回的摘要带上 `readability`。要求不能明显拖慢书架加载：可以把它存在 `articleSummaries` 上，
  在导入、删除原件、备份恢复、同步拉取时维护；也可以用一次批量查询算出来。选哪种在报告里说明。
- 测试：有原件、无原件有文字、无原件无文字、只有 `materialPages` 有文字四种情况；备份恢复（不含原件）后，
  扫描版变成 `missing-original`。

## 2. 足迹问题分「知识卡点 / 一般提问」（第 13 条）

现在每条向 AI 的提问都记成「待验证」，概览类问题（「这门课主要学什么」）、操作请求（「总结这一页」「翻译这句」）、闲聊也一样。

**契约新增**

```ts
// types.ts
export type InquiryKind = 'knowledge' | 'general';
// Inquiry 新增可选字段（缺省视为 'knowledge'，兼容旧数据）
kind?: InquiryKind;
kindSource?: 'rule' | 'ai' | 'user';

// index.ts
classifyInquiryKind, // (text: string) => InquiryKind   纯本地规则，同步函数
```

**要求**

- `createInquiry` 创建时用本地规则判定 `kind`，`kindSource: 'rule'`。规则至少覆盖：
  - 概览类：「主要学什么」「讲什么」「是什么课」「有哪些章节」；
  - 操作请求：「总结」「概括」「翻译」「润色」「列出」「生成」「出几道题」；
  - 闲聊、致谢：「谢谢」「你好」等。
  规则要保守：判断不了的都归为 `knowledge`。
- 用户手动修改走现有的 `updateInquiry`（补上 `kind` 字段），`kindSource: 'user'`。之后的规则和 AI 都不能覆盖用户的设定。
- 现有的 AI 卡点分类（`classifyInquiryGap`）顺带判断 `kind`：同一次请求，返回的 JSON 加一个字段即可，不额外请求。
  `kindSource` 为 `'user'` 时不改。
- `kind === 'general'` 的问题不计入以下几处：「还没懂」的统计、盲区洞察（`insights-store.ts`）、
  备考范围里「问过但还没验证」的计数（`collectExamScope`）、首页「最近值得再看一眼」。
- 旧数据：数据库升级时，按规则给所有旧问题回填 `kind`（`kindSource: 'rule'`）。这属于派生分类，可以自动执行。
- 测试：规则正反例各至少 10 条；用户设定不被覆盖；各统计口径排除了 `general`。

## 3. 生词最近标记时间、自带词库分页查询（第 11 条）

**契约新增**

```ts
// types.ts — SavedWord 新增可选字段
lastMarkedAt?: number;
export interface DictionaryWordPage {
  items: { word: string; entry: DictEntry; saved: boolean }[];
  total: number;
  offset: number;
}

// index.ts
listDictionaryWords, // (opts: { tag?: ExamTag; query?: string; offset?: number; limit?: number }) => Promise<DictionaryWordPage>
```

**要求**

- 每次标记生词都更新 `lastMarkedAt`，包括第一次收藏，以及之后在别的文章里再标记同一个词（追加例句时）。
  `listSavedWords()` 改为按 `lastMarkedAt` 从新到旧排序。旧数据回填为最新一条例句的 `addedAt`，没有例句的用 `savedAt`。
- `listDictionaryWords`：在自带 ECDICT 词库（`public/dict/*.json`，58,226 条，带考试标签）上分页查询。
  - 按考试标签筛选，按词频从高到低排序（ECDICT 里有词频或排名就用它，没有就在报告里说明用了什么排序）；
  - 支持按前缀搜索；`saved` 标出用户是否已收藏。
  - 不能每次查询都加载全部 26 个分片。可以在 `scripts/` 里生成一个按标签分组的轻量索引（只含词头和排名），
    作为同源静态文件按需加载，生成脚本要可以重复运行。`public/dict/**` 归 Core 所有，可以在里面加文件。
- 测试：排序、标签筛选、分页边界、前缀搜索、已收藏标记；在 `lastMarkedAt` 排序下，再次标记的词排到最前。

## 4. 资料性质判断：英文阅读 / 课程资料（第 10 条）

书架列出所有资料，课本、试卷也进了为英文阅读设计的阅读器。界面要分组显示，并按性质切换阅读器工具，需要一个统一的判断。

**契约新增**

```ts
// types.ts
export type MaterialRole = 'english-reading' | 'course-material';
// ArticleSummary 新增可选字段
role?: MaterialRole;
// 可以由用户覆盖
roleOverride?: MaterialRole;

// index.ts
classifyMaterial, // (a: Pick<ArticleSummary, 'kind' | 'spaceId' | 'sourceType' | 'title'> & { sample?: string }) => MaterialRole
```

**要求**

- 判定依据按优先级：`roleOverride` → `sourceType` 为 `textbook` / `slides` / `notes` / `exercise` 时判为课程资料 →
  属于某门课（`spaceId`）时判为课程资料 → 正文中文占比高时判为课程资料（复用 `detectBilingualDirection` 的思路）→ 其余为英文阅读。
- `listArticles()` 的摘要带上 `role`。用户修改走 `updateArticleMeta(id, { roleOverride })`，需要把这个字段加进它允许修改的字段里。
- 测试：各条判定路径、用户覆盖优先；示例文章（`kind: 'sample'`）是英文阅读。

## 5. 课程考试统一到 `ExamPlan`（第 9 条）

课程里的「期末冲刺」只认课程上的 `examDate` / `targetScore`，没有考试范围和考试类型；「备考」的 `ExamPlan` 功能完整，
但课程页不读它。要统一成以 `ExamPlan` 为准。

**契约新增**

```ts
// types.ts — ExamPlan 新增可选字段
targetScore?: number;

// index.ts
listExamPlansForSpace,    // (spaceId: string) => Promise<ExamPlan[]>   未删除的，按日期升序，已过期的排在后面
previewSpaceExamMigration, // () => Promise<{ spaceId: string; spaceName: string; examDate: string; targetScore?: number }[]>
migrateSpaceExamDates,     // () => Promise<{ created: ExamPlan[]; skipped: string[] }>
```

**要求**

- `previewSpaceExamMigration`：列出所有填了 `examDate`、但还没有对应 `ExamPlan` 的课程，**只读**。
- `migrateSpaceExamDates`：由界面在用户确认后调用。给每门这样的课程建一场 `kind: 'final'` 的 `ExamPlan`：
  标题「<课程名> 期末」，`spaceIds: [spaceId]`，日期取 `examDate`，带上 `targetScore`，`scopeText` 为空。
  **不删除**课程上原来的 `examDate` / `targetScore`。重复调用不会重复创建（已有同课程、同日期的期末考试就跳过）。
- 学习规划（`planner-store.ts`）、通知（`notifications.ts`）、搜索（`search.ts`）、「今天」页的数据来源
  （找到提供 `upcomingExam` 的函数，`types.ts:1696` 附近）改为以 `ExamPlan` 为准。没有 `ExamPlan` 时退回读课程的 `examDate`，
  保证迁移前的行为不变。支持一门课有多场考试：规划和提醒按最近一场未过期的考试倒排。
- 测试：迁移幂等、原字段保留；有 `ExamPlan` 时规划用它，没有时退回 `examDate`；一门课多场考试时选最近的一场。

## 6. 背单词：每日新词计划（第 12 条）

**契约新增**

```ts
// types.ts
export interface VocabPlan {
  id: string;
  tag: ExamTag;        // 选的词库
  dailyNew: number;    // 每天新词数
  createdAt: number;
  updatedAt: number;
}
export interface VocabToday {
  plan: VocabPlan | null;
  newWords: { word: string; entry: DictEntry; example?: { sentence: string; articleId: string; articleTitle: string } }[];
  learnedToday: number;
  dueCount: number;
}

// index.ts
getVocabPlan,        // () => Promise<VocabPlan | null>
setVocabPlan,        // (input: { tag: ExamTag; dailyNew: number }) => Promise<VocabPlan>
getVocabToday,       // () => Promise<VocabToday>
markNewWordLearned,  // (word: string, rating: Rating) => Promise<SavedWord>
```

**要求**

- 新词按第 3 项的词频排序取，跳过已收藏的词。今天已经发出的那一批要稳定：同一天重复调用 `getVocabToday` 结果不变，
  学完的从列表里去掉。
- 例句优先从用户读过的文章里找含这个词的句子（可以复用现有的文章检索），找不到就不给，**不要**为此调用 AI。
- `markNewWordLearned` 把词收藏进词本，`contexts` 用找到的例句或留空，按 `rating` 初始化 FSRS 状态，进入现有的复习队列（`dueWords()`）。
- 计划存进新表，需要同步，属于用户数据。
- 测试：每日批次稳定、跨天刷新、跳过已收藏、学完进入复习队列、例句来源正确。

## 7. 英语训练素材：内置题目 + AI 出题（第 1 条）

写作、汉译英、精听、口语都要用户自己准备素材。要主动提供。

**契约新增**

```ts
// types.ts
export interface PracticePrompt {
  id: string;
  kind: 'cet_writing' | 'zh_to_en' | 'passage';
  level: 'cet4' | 'cet6';
  title: string;
  /** 作文题目要求 / 汉译英的中文原文 / 短文正文 */
  body: string;
  source: 'builtin' | 'ai';
}

// index.ts
nextPracticePrompt,      // (opts: { kind: PracticePrompt['kind']; level: 'cet4' | 'cet6'; excludeIds?: string[] }) => Promise<PracticePrompt>
generatePracticePrompt,  // (opts: { kind: PracticePrompt['kind']; level: 'cet4' | 'cet6'; focus?: string; signal?: AbortSignal }) => Promise<PracticePrompt>
savePassageToShelf,      // (prompt: PracticePrompt) => Promise<Article>   把短文存进书架，供精听和口语使用
```

**要求**

- 内置题库（全部原创，离线可用、懒加载）：四级、六级各 **至少 20 道作文题**、**至少 20 段汉译英**
  （中文原文 140～200 字，四六级常见话题：文化、科技、社会、教育等），以及 **至少 12 篇英文短文**（150～250 词，难度分四级、六级）。
- `nextPracticePrompt`：从内置题库里轮换出题，跳过 `excludeIds` 和用户最近练过的（看 `writingAttempts`），全部练过后从头开始。
- `generatePracticePrompt`：用 AI 现场出题。配置了 AI 时，可以按用户的薄弱项（`getEnglishErrorProfile`）定制，`focus` 为空时自动选择。
  没配置 AI 时抛 `AiError('no-key')`，界面会退回内置题库。AI 产出要校验格式，汉译英原文必须是中文，短文必须是英文，不合格就重试一次再报错。
- `savePassageToShelf`：存成书架上的英文文章（`role` 为英文阅读），可以重复调用，同一个 `id` 不会重复入库。
- 测试：轮换和排除、全部练过后的回绕、AI 结果校验（用模拟回复）、存书架幂等；内置题库的条数和字数满足上面的要求。

## 8（可选）. 给已有资料补回原件（第 3 条）

用户表示原件可以自己重新导入，这一项**可选**；前 7 项完成后时间允许再做。

```ts
// index.ts
attachArticleOriginal, // (articleId: string, file: File) => Promise<{ article: Article; warnings: string[] }>
```

- 校验文件类型和原资料一致。页数对不上时放进 `warnings`，但允许继续。写回原件，设置 `hasBlob`。
- 文本型 PDF 顺带补上 `materialPages` / `blocks`。不能覆盖已有的笔记、进度、问答、对齐记录和所属课程。

---

## 验收标准

1. 上面每一项都有对应的 vitest 测试，并覆盖各节列出的情况。
2. 已有测试全部通过。`npm run check` 0 错误 0 警告，`npm test`、`npm run build` 通过，首屏 gzip 不超过 126.42 kB。
3. 报告写在 `docs/reports/core-batch-1.md`，包括：
   - 每一项做了什么、没做什么及原因；
   - 最终的契约新增清单，逐条列出签名和与本文的差异；
   - 每张新表或新字段的同步与备份处理方式；
   - 数据库版本号和迁移说明；
   - 三条命令的实际输出。
