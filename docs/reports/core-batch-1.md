# 第一批使用反馈 · Core 验收报告

2026-12-17 · 基线 `4593728` · [问题汇总](../tasks/issues-batch.md) · [任务单](../tasks/core-batch-1.md)

按顺序完成前七项及选做的原件补回。**没有打开用户的生产数据库，没有执行真实考试迁移。** 验证使用 fake-indexeddb、测试用文件、模拟 AI 和临时目录里的本地回环服务。前端、首次演示和桌面打包由协调者接手。

## 实现与接入注意事项

1. **可读性**。书架每批取 64 份正文，仅在正文无字时读对应分页。原件只查主键，不加载二进制数据。按已有 `getArticleBlob` 的规则追溯对齐副本的原件，最多检查四层。原件、非空正文和有字的分页三者有一即可读。轻量备份留下的 `hasBlob` 可能已过期，界面请使用 `listArticles()` 的判定或单篇查询。继续阅读、今日阅读建议和新生成的学习计划会跳过空资料。原规划和位置测试只造了摘要，现补上正文并增加空资料反例。
2. **足迹**。创建时先用本地规则，疑义保留为知识卡点。原有 AI 分类一次返回类别和卡点，兼容旧格式，保存前复查手动标记。未过滤的 `listInquiries()` 保留一般提问，指定掌握状态的查询、复看、洞察证据、成长故事、备考范围和专项出题剔除一般提问。界面从全量列表自行计数时也需排除 `kind === 'general'`。旧问题和既有历史报告不删除。
3. **词本和词库**。每次标记刷新时间，相同例句不重复存，不重置首次收藏时间或 FSRS。旧迁移和重复收藏测试现核对新字段，仍检查原有内容。分片只保留释义、标签等信息，排名来自原 ECDICT 的 BNC、FRQ 较小正排名，同排名按 Collins 星级降序和词头排序。无有效排名者在后。索引按排序后的词头顺序保存排名，用位掩码保存标签。当前 58,226 条，658,255 B。首次查询按需读取同源 `dict/ranked.txt`，后续复用索引，只读本页所需的分片。保留原始大小写和词条，不做词形还原。用已有的 `scripts/.cache/ecdict.csv` 和发布分片运行 `node scripts/build-word-index.mjs` 即可重建。两次生成的 SHA-256 一致。更新词典时应在构建词典后重跑该脚本。
4. **资料性质**。按手动覆盖、教材等四种来源、课程归属、正文语言的顺序判定。取前 1,500 个字符，正文为空时取有字的分页，复用双语方向检测。英文示例归入英文阅读。显式传入 `{ roleOverride: undefined }` 可以恢复自动判断。单篇读取如需即时判断，可调用 `classifyMaterial` 并提供正文样本。
5. **考试**。预览只读。界面展示预览并获得用户确认后，才调用 `migrateSpaceExamDates()`。该函数在同一写事务内重新检查全部符合条件的课程。已有同课程同日期的未删除期末考试会跳过，`skipped` 是这些课程 ID。不同类型的同日考试可共存。并发确认仅创建一次，保留旧字段。课程规划以计划起始日为基准，通知按今天倒排最近未过期考试，搜索涵盖关联的考试名称、日期、范围和目标分。今天页原本已读取正式考试，本轮补了旧课程回退。只有没有任何未删除正式考试的课程才回退。旧日期的展示对象使用 `legacy-space:` 前缀，不落库，建议链接指向课程，界面不要把该临时 ID 当成正式考试 ID。
6. **每日新词**。按本地自然日固定一批，跳过已收藏词，同一设置重复保存不重排。次日先给未在前一天发出的词，再用前一天未完成的词补足。改变词库或数量会重建批次。优先从有阅读记录、阅读进度或已完成的文章中按完整单词取原句，没有匹配则留空。学习时用评分初始化 FSRS，在同一事务写入词本和进度，重复提交不会再次评级。到期后沿用 `dueWords()`。真实回环 HTTP 测试覆盖本地服务迁移、空库恢复、增量进度同步。
7. **英语素材**。原创 104 份。每级 20 道作文、20 段汉译英、12 篇英文短文。四级原文 140～152 个汉字，六级 156～166 个汉字，含标点也均不超过 200 字。按空白分词，四级短文 155～164 词，六级 156～163 词。按级别和题型在当前会话轮换，写作和翻译参考最近 40 次同类练习，全部练过可重用。显式排除所有题时提示重置筛选。AI 优先用指定重点，否则取反复出现的问题或高频错误类别。格式、篇幅或语言不合格重试一次。无配置抛 `AiError('no-key')`，由界面选择内置题。短文用 `practice:<id>` 作为来源，在写事务中按来源查重。
8. **补回原件**。从原导入流程抽出只解析文件的步骤。先检查扩展名对应的资料类型，再用相同解析器校验，仍限制 50 MB。原件已存在时拒绝覆盖。页数不同返回警告并允许补回。事务中重读最新记录，只填空白正文和缺字分页，不覆盖已有文字或对齐记录，保留原 ID、阅读位置和课程关系，不改动笔记、问答等关联表。原来的阅读页码可能超过新文件总页数，界面需显示警告并在渲染时限制页码。类型相同不代表同一版教材，软件不能自动核实内容完全一致。

## 公共契约新增

`types.ts`、`index.ts`、`contract.test.ts` 均只有新增行。以下 15 个函数都加入了 `FUNCTIONS`。类型别名在这里展开为公开类型。

```ts
getArticleReadability(id: string): Promise<ArticleReadability>
classifyInquiryKind(text: string): InquiryKind
listDictionaryWords(opts?: { tag?: ExamTag; query?: string; offset?: number; limit?: number }): Promise<DictionaryWordPage>
classifyMaterial(a: Pick<ArticleSummary, 'kind' | 'spaceId' | 'sourceType' | 'title' | 'roleOverride'> & { sample?: string }): MaterialRole
listExamPlansForSpace(spaceId: string): Promise<ExamPlan[]>
previewSpaceExamMigration(): Promise<{ spaceId: string; spaceName: string; examDate: string; targetScore?: number }[]>
migrateSpaceExamDates(): Promise<{ created: ExamPlan[]; skipped: string[] }>
getVocabPlan(): Promise<VocabPlan | null>
setVocabPlan(input: { tag: ExamTag; dailyNew: number }): Promise<VocabPlan>
getVocabToday(): Promise<VocabToday>
markNewWordLearned(word: string, rating: Rating): Promise<SavedWord>
nextPracticePrompt(opts: { kind: PracticePrompt['kind']; level: PracticePrompt['level']; excludeIds?: string[] }): Promise<PracticePrompt>
generatePracticePrompt(opts: { kind: PracticePrompt['kind']; level: PracticePrompt['level']; focus?: string; signal?: AbortSignal }): Promise<PracticePrompt>
savePassageToShelf(prompt: PracticePrompt): Promise<Article>
attachArticleOriginal(articleId: string, file: File): Promise<{ article: Article; warnings: string[] }>
```

与任务单的差异仅有两处。词库参数整体可省略，默认从第 0 条起取 50 条。资料判定的输入补入可选的 `roleOverride`，允许直接传入手动选择。练习级别使用的索引类型等价于 `'cet4' | 'cet6'`。新类型 `ArticleReadability`、`InquiryKind`、`DictionaryWordPage`、`MaterialRole`、`VocabPlan`、`VocabToday`、`PracticePrompt` 均按任务单定义。原有编辑参数只扩展可选项，`updateInquiry` 接受 `kind`，`updateArticleMeta` 接受 `roleOverride`，创建和编辑考试可传 `targetScore`。

## 数据库、同步与备份

Dexie 从 v9 升到 v10，底层 IndexedDB 版本 100。升级只创建新表、补派生字段，不读取旧考试日期来创建正式考试。备份格式升至 v10，导入兼容 v6～v9。旧备份缺表时保留当前未提供的表。

| 数据 | 升级、备份与本地服务 |
| --- | --- |
| `Article.readability?`、`role?` | 摘要是 `Omit<Article, 'blocks'>`，所以在 Article 增加可选字段。两项运行时派生，不另存或同步。 |
| `Article.roleOverride?` | 保存于 `articleSummaries`，随整行备份和同步。 |
| `Inquiry.kind?`、`kindSource?` | 旧库、旧备份和本地服务旧记录缺少分类时按规则回填，手动设置优先。两项随 `inquiries` 备份和同步。未分类按知识卡点兼容。 |
| `SavedWord.lastMarkedAt?` | 有例句时取最新 `addedAt`，否则取 `savedAt`。随 `words` 备份和本地服务同步。旧账号同步协议不变，缺少该字段时从例句推算，无法还原仅重复点击相同例句的时间。 |
| `ExamPlan.targetScore?` | 随 `examPlans` 备份和同步。没有自动迁移旧考试，没有修改旧字段。 |
| 新表 `vocabPlans` | 主键 `id`，当前计划固定为 `daily`，保存词库、数量、时间和当天词头、例句、已学记录。用户数据，纳入 JSON、快照、迁移、发送队列和增量同步。原服务支持通用 id 主键，不需要修改服务端。 |
| 原件与练习 | 补回内容沿用 `articles`、`materialPages`、`materialBlobs`，原件仍需选择含附件备份。保存的短文按普通文章处理。内置素材及词头索引是可重建资源，不增加用户表。 |

## 最终验证

项目根目录执行，三条命令退出码都为 0。以下为实际输出节选。

```text
npm run check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
svelte-check found 0 errors and 0 warnings

npm test
> vitest run
✓ scripts/data-migration.test.mjs (7 tests) 2023ms
✓ src/lib/db-v10.test.ts (2 tests) 100ms
✓ src/lib/course-exams.test.ts (2 tests) 390ms
✓ src/lib/vocab-plan.test.ts (1 test) 357ms
✓ src/lib/practice-prompts.test.ts (4 tests) 180ms
Test Files  70 passed (70)
     Tests  676 passed (676)
  Start at  01:29:51
  Duration  9.54s (transform 8.68s, setup 7.31s, collect 27.76s, tests 33.96s, environment 88.12s, prepare 11.59s)

npm run build
> vite build
vite v7.3.8 building client environment for production...
✓ 407 modules transformed.
dist/assets/index-Wa_ZTmsM.js  371.92 kB │ gzip: 124.78 kB
dist/assets/pdf-B9xD6m9y.js    414.89 kB │ gzip: 123.13 kB
(!) Some chunks are larger than 400 kB after minification. Consider:
✓ built in 5.41s
```

用 Node `zlib.gzipSync` 对 `dist/index.html` 指向的入口复核。原始 371,919 B，gzip 124,777 B，距 126,420 B 上限还有 1,643 B。任务单基线 124.60 kB。另用 Vite `write:false` 在内存中模拟入口同时引用全部 15 个新函数，首次测得 126,576 B。把示例文章改为只在未初始化书架时加载后，重测为 **125,593 B**。内置素材独立分块 gzip 25,070 B，词库索引由同源请求按需读取。实际界面接入后仍需复测入口大小。

`git diff --check` 通过。已有持久化与契约用例在探测本机服务时输出过 `localhost:3000` 连接失败日志，用例通过。临时服务的真实 HTTP 同步单独验证通过。构建保留 PDF 懒加载大分块提示。

未进行用户界面点击、真实模型调用或桌面重打包。原件补回测试使用模拟 PDF 解析结果和真实文本文件，未使用用户的原件。未修改 `.svelte`、启动器、服务端、项目配置和依赖。未运行暂存、提交或回退操作。无待批契约请求。
