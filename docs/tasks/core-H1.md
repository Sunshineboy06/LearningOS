# 任务 core-H1 — Codex：词汇画像、文章难度与今日任务的核心实现

**前置：polish-P1 交付并验收后再开始。**

方案：`docs/design/today-vocab.md`（先读完，规则以它为准）。契约：`src/lib/types.ts`「vocabulary profile & today plan (H1)」
与 `src/lib/index.ts` 新增的 10 个函数，桩在 `src/lib/vocab.ts`。**不改任何导出签名和类型**；契约不够用写进报告。

1. **词表文件**：`scripts/build-dict.mjs` 生成 `public/dict/lemmas.json`（按词频名次排序的词头、考试标签位、屈折形式），
   与分片同一次构建、写进 `meta.json` 的哈希。gzip ≤ 450 KB；放不下就截到某个名次并在报告写明。补 `build-dict.test.mjs`。
2. **离线**：`public/sw.js` 像分片一样缓存 `lemmas.json`（本任务允许改 `public/sw.js`），词典更新时一起更新；
   断网且从未下载过时 `articleDifficulty` 返回 `null`、`getTodayPlan` 的 `difficulty` 为 `null`，不抛错。
3. **懒加载**：`vocab.ts` 只保留薄门面（`getVocabLevel` / `setVocabLevel` / `onVocabChanged` 可留在门面），其余实现放独立模块
   `await import()`。`lemmas.json` 只在调用难度、画像、今日任务时才取。首屏入口 gzip（zlib level 6）不得超过 85,000 B，报告前后数字。
4. **存储**：Dexie 新版本——
   - 词汇画像表：词头 → 明确认识标记、无查阅遇见次数、最近查阅时间、已计入的文章 id（保证 `markArticleRead` 每篇只计一次）。
   - 文章词频缓存表：articleId → 词头出现次数、计入总次数、词表版本；删除文章时一并删除；词表版本变化时重算。
   - 旧库升级无损；水平存 `localStorage`（键 `lo.vocabLevel`，与桩一致）。
5. **规则**：严格按方案第 1、3、4、5 节——状态优先级、查过清零、3 篇遇见门槛、已掌握（`state === 2` 且 `scheduledDays ≥ 21`）、
   覆盖率按出现次数、难度档边界、生词预览排序、推荐规则（含示例文章只在无其他候选时推荐）、复习分钟数、`reviewedToday`
   （本地日内 `srs.lastReview` 落在今天的不同词数）。门槛与名次写成文件顶部常量，方便以后调。
6. **事件**：`setWordKnown`、`noteLookup`、`markArticleRead`、`setVocabLevel` 以及词本变化、复习、文章增删后触发 `onVocabChanged`。
7. **性能**：5,000 词文章首次计算难度 < 150 ms（缓存后 < 10 ms）；书架 50 篇文章逐篇取难度不卡主线程（必要时分批让出）。报告实测数字。
8. **测试**（vitest）：每条状态规则与优先级、遇见计数跨文章去重、查阅清零、难度档边界值、预览排序、推荐规则各分支、
   删除文章级联、Dexie 升级、词表缺失返回 `null`、`contract.test.ts` 通过。

## 交付

`docs/reports/core-H1.md`（简体中文）：做了什么、没做什么及原因、三条命令实测结果、首屏体积、`lemmas.json` 原始与 gzip 体积、性能数字。
`npm run check`、`npm test`、`npm run build` 通过。不改界面文件（`src/views`、`src/components`、`src/App.svelte`），不改 package.json，
不改变 git 状态，不读 `C:\Users\21715\wb2api-panel`。全程简体中文。
