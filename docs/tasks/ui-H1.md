# 任务 ui-H1 — Antigravity：首页今日任务、生词率与「我认识」

**前置：ui-D1 交付后开始。** 现在核心是桩（`src/lib/vocab.ts`，内存状态、按文章 id 轮换四档难度），可以直接对桩开发。

方案：`docs/design/today-vocab.md`。只用 `src/lib/index.ts` 导出的函数和类型：`getTodayPlan`、`getVocabProfile`、
`getVocabLevel`、`setVocabLevel`、`articleDifficulty`、`wordStatus`、`setWordKnown`、`noteLookup`、`markArticleRead`、
`onVocabChanged`。只改界面文件，不改 `src/lib/**`。

## 1. 首页「今天」卡片（书架页顶部，替换现有统计区的首要位置）

- 三项任务，各带完成勾：
  - **复习**：「复习 N 个词 · 约 M 分钟」→ 去复习页；`reviewDue === 0` 时显示「已清空」，`reviewedToday > 0` 时附「今天复习了 K 个」。
  - **读一篇**：文章标题、来源、理由（`continue`「接着读 · 已读 x%」/ `fit`「难度合适」）、难度标签与生词数、
    生词预览（最多 5 个，纯文本）→ 打开阅读页。`reading === null`：「书架上的文章都读完了」+「导入文章」「去发现页」两个按钮。
    `difficulty === null`：只显示标题，不显示难度。
  - **今日目标**：已读 / 目标 进度条。
- 三项都完成：卡片切换为完成态（「今天完成了」+ 连续 N 天），并保留一个「再读一篇」入口。按设计方向：不用彩带、不用表情符号。
- **水平询问**：`getVocabLevel() === null` 时，在卡片上方一行询问「你的英语大约在哪个水平？」七个选项
  （初中 / 高中 / 四级 / 六级 / 考研 / 雅思托福 / GRE）+「跳过」（跳过即 `setVocabLevel('senior')`）。选完即消失。
- 现有统计（连续阅读、本周新词等）保留，但退到今日卡片之后；新增「估算词汇量 N」和一个考纲覆盖条
  （用户水平的下一个词表：初中/高中 → 四级，四级 → 六级，六级 → 考研，考研 → 雅思，雅思托福 → GRE，GRE → GRE）。
- 订阅 `onVocabChanged`、`onWordsChanged`、`onStatsChanged`、`onArticlesChanged` 刷新。

## 2. 书架文章列表

- 每篇文章行加难度标签：「轻松 / 合适 / 有挑战 / 吃力」+「生词 N」。中性色块，与考试标签同一风格，不做彩虹色；
  可以只用一个强调色区分「合适」。难度逐篇异步加载，加载前不占位跳动。

## 3. 阅读页

- 标题下一行：「生词约 N 个 · 合适」，可展开生词预览（最多 8 个），点预览词打开该词的词卡（与正文点词同一张卡）。
- 打开词卡时调用 `noteLookup(word, articleId)`（正文点词和预览点词都算）。
- 阅读进度首次 ≥ 0.9 时调用一次 `markArticleRead(articleId)`。

## 4. 词卡

- 未收藏的词显示「我认识」文字按钮（`setWordKnown(word, true)`），已认识的显示「已认识 · 取消」；已收藏的词不显示。
  键盘：`K` 切换（与 `S` 收藏并列，卡片打开时有效）。

## 5. 设置页

- 「英语水平」一行，七个选项，调用 `setVocabLevel`，附一句说明：「用于估算你认识哪些词，阅读和查词会自动修正」。

## 通用

- 四套配色 × 深浅、375 px 手机宽度、键盘操作、焦点可见、`prefers-reduced-motion`、axe 无 serious/critical。
- 首屏入口 gzip（zlib level 6）不得超过 85,000 B；超了先报告，不要自行删功能。

## 交付

`docs/reports/ui-H1.md`（简体中文）：改了什么、截图路径（含首页三种状态：有任务 / 全部完成 / 无文章，以及水平询问）、自测方法、首屏体积。
`npm run check`、`npm test`、`npm run build` 通过。不改变 git 状态，不改 package.json。全程简体中文。
