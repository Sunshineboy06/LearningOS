# 任务 core-M2 — Codex：首页学习统计的正式实现

背景：用户确认了新的首页设计（`docs/design/final-home.html`），首页有四张数据卡：今日目标、连续阅读、
待复习、本周新词。总指挥已经把接口写进契约（`src/lib/types.ts` 的 `HomeStats`，`src/lib/index.ts` 的
`getHomeStats`、`logReading`、`getDailyGoal`、`setDailyGoal`、`onStatsChanged`），并在
`src/lib/stats.ts` 放了一个用 localStorage 的桩。Antigravity 正在同时按这些接口做界面。

**请把 `src/lib/stats.ts` 换成正式实现，不改任何导出的名字和签名。**

## 要求

1. **阅读记录存进 Dexie**：数据库升到 version 2，新增阅读记录表（按「本地日期 + 文章 id」累计词数，
   或你认为更好的结构）。升级要保留 version 1 的全部数据（文章、词本），写迁移测试。
2. **迁移桩数据**：如果 localStorage 里有 `lo.readingLog`（桩的格式：`{ "YYYY-MM-DD": 词数 }`），
   首次启动时导入数据库（文章 id 记为空或 `legacy`），导入后删除该键，只导入一次。
3. **`logReading(articleId, wordsRead)`**：界面只上报新增词数。核心层要防重复计：同一篇文章累计计入的
   词数不超过该文章的 `wordCount`（重读不重复计）。非正数、NaN 直接忽略。写入后触发 `onStatsChanged`。
4. **时间口径**：全部按用户本地时间。「今天」从本地 0 点起；「本周」从本周一 0 点起；「上周」是上一个
   周一 0 点到本周一 0 点。连续阅读天数：从今天往前数连续有阅读的天数；**今天还没读时从昨天开始数**
   （这样早上打开不会看到连续天数归零）。`last14Days` 最旧在前、今天在最后。
5. **`weekNewByTag`**：本周（周一 0 点起）收藏的词，按词条的考试标签计数。一个词有多个标签就各计一次。
6. **每日目标**：默认 1000；`setDailyGoal` 最小 100，取整；持久化方式你定（localStorage 或 Dexie 都行），
   改动后触发 `onStatsChanged`。
7. 词本变化（收藏、取消收藏、复习）也要让首页能刷新：界面会同时订阅 `onWordsChanged`，你不需要重复发信号，
   但要保证 `getHomeStats` 每次读到的是最新数据。
8. **性能**：`getHomeStats` 在 1 万条阅读记录、1000 个收藏词时要在 50ms 内返回（写一个测试测一下，
   测试环境的数字仅供参考，报告里写实测值）。

## 测试（vitest）

用固定的 `now` 参数或 fake timers，至少覆盖：跨午夜、跨周一、今天未读时的连续天数、断档、同一篇文章重读不重复计、
迁移桩数据只做一次、Dexie 从 v1 升级到 v2 数据不丢、`weekNewByTag` 多标签计数、性能测试。

## 规则

同 `AGENTS.md`：只改你负责的文件（`src/lib/**` 中除 `types.ts`、`index.ts`、`contract.test.ts` 外，
以及 `scripts/**`）；不改对外接口和 `package.json`；不做任何改变 git 状态的操作。
Antigravity 正在改 `src/views`、`src/components`、`src/styles`、`src/App.svelte`，不要碰。

## 完成标准

`npm run check`（0 错误 0 警告）、`npm test`、`npm run build` 全部通过（沙箱里默认配置加载失败就加
`--configLoader runner` 并在报告里说明）。写 `docs/reports/core-M2.md`（简体中文），包括迁移策略、
时间口径的实现说明、测试清单和性能实测值。
