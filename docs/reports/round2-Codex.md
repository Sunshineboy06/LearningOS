# 第二轮底层执行报告 · Codex（双方功能验收通过）

## 最终结果

双方功能验收通过。最后一次检查 0 错误、0 警告，93 个测试文件共 814 项通过，构建成功，入口 index-CXxAP1w1.js gzip 121.88 kB。原样摘要见文末。未跑 Git、装依赖、打安装包或改路线图。

已知限制详见[验收记录](round2-acceptance-Codex.md)。L2 采用 Windows 原生自动化替代未监听的 CDP。DeepSeek 未留存 D1、D2、F2、F3、L2 的改前截图及 L4 改前数值表。公开批改输入类型扩展仍待协调者批准，不影响运行时传参。AI 全部用本地夹具，未验证真实模型输出质量。

## 接口交付

- D1 已提供 recentPracticeArticles(limit?: number) 和 articlePracticePrompt({kind,level,articleId?,signal?})，签名按策划书。PracticePrompt 增加 article 来源、articleId、articleTitle、reference、targetWords 可选字段。按 readingRecords 最新日期排序，同日以资料更新时间打破平局，排除未读、不可读、已删除和课程材料。默认 5 篇。写作只发送标题、前 1500 字和至多三个本文收藏词。汉译英优先收藏词和 12–40 词句，轮换本次运行用过的句子。整段缓存只有能完整对应 1–3 句才可用，不能把长段落译文当作其中一句的翻译。强模型出作文，轻量模型仅译选句。未配置时沿用 no-key。
- gradeWriting 支持调用方把 reference 放入输入变量（例如对象展开），参考仅用于批改，结果和存储不加字段。公开 GradeWritingInput 扩展已写入 [申请](../requests/codex.md)，批准前不改。精听未加新接口。
- D2 已提供 saveAnswerToNotes(answerMessageId)、setAnswerNotUnderstood(answerMessageId,value)、answerFlags(answerMessageIds)，返回类型按策划书。Inquiry 增加 stuckAt、statusBeforeStuck。复用 createNote 和已有 Dexie 事务，按 raw 笔记的 chat 来源反查，重复或并发点击不重复建笔记。找不到问题则标记接口返回 undefined。flags 返回每个 ID 的 notUnderstood 及可选 noteId，不含新字段。列表读到 stuckAt 时临时投影 kind=knowledge，不覆盖数据库原分类。撤销恢复原状态。手动改为已懂或已验证则清掉标记。标记优先，不受普通问题 1–14 天窗口限制。
- F3 证据有课程。listInsights({spaceId}) 以 spaceIds 或 evidence.spaceId 命中，保留原状态字符串调用。getGrowthStories(limit?,{spaceId}) 先筛后截。不选课程保持原行为。
- 无新增数据库表、索引或迁移。五个新函数已加入契约守卫。测试使用 fake-indexeddb 和模拟 AI，无真实用户数据。未改界面、路线图、配置，未安装依赖、执行 Git 或制作安装包。

## 首轮回归

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  92 passed (92)
      Tests  809 passed (809)
   Start at  02:18:34
   Duration  10.48s (transform 18.40s, setup 11.80s, collect 64.57s, tests 55.57s, environment 105.74s, prepare 18.43s)

npm run build
✓ 467 modules transformed.
dist/assets/index-B5dpi6sI.js                                     362.23 kB │ gzip: 121.12 kB
✓ built in 5.98s
```

构建另提示按需加载的 PDF 分块超过 400 kB，入口低于 126.42 kB。完整测试的独立假网关夹具沿用用户授权。

## 交叉验收

[交叉验收](round2-acceptance-Codex.md)已覆盖协调者交付。已测 D1、D2、F1–F4、L1、L2、L4，D2 桌面窄面板的换行和 F3 新测试的类型问题已修复并复验。[DeepSeek 独立验收](round2-acceptance-DeepSeek.md)确认 D1、D2、F3 底层通过，无退回项。L3 不在本轮。

### 浏览器底层联调

core1440x1797531688409、core375x1797531702456 两源。导入测试文章、logReading、默认汉译英只向假服务发出选中一句。使用公开接口建会话、提问、保存、标记。来源为 chat 和 article，首页候选有对应 messageId，刷新后 answerFlags 返回原 noteId 和 notUnderstood=true。两端合计只有四次本地假 AI 请求（两次翻译、两次提问），保存和标记未调用 AI，网关为零。此为自测，需 DeepSeek 独立验收。

### 补测后的三项结果

新增缓存覆盖不完整、异常与取消等回归后，第一次全套测试中 stats.test.ts 计时 50.66 ms 超过 50 ms，810/811 通过。未调整任何阈值，错开桌面程序启动后重新执行。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  92 passed (92)
      Tests  811 passed (811)
   Start at  02:31:59
   Duration  17.52s (transform 17.90s, setup 12.77s, collect 68.99s, tests 49.53s, environment 117.00s, prepare 18.70s)

npm run build
✓ 473 modules transformed.
dist/assets/index-Bo-hl_zq.js                                     364.30 kB │ gzip: 121.90 kB
✓ built in 6.24s
```

入口低于 126.42 kB。PDF 分块仍有体积提示。L2 已按第 8 节执行本机 Tauri 无安装包构建。

### 补充回归

新增回收站笔记不算已存、同一会话后续回答独立、课程仅在 evidence 中的筛选。npm test -- src/lib/answer-actions.test.ts src/lib/article-practice.test.ts 为 Test Files 2 passed (2)，Tests 14 passed (14)。联调期间界面新增的 InsightsPane.test.ts 出现两处类型错误，已在后续全量复验中关闭。

### 修后全量复验

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  93 passed (93)
      Tests  814 passed (814)
   Start at  02:45:09
   Duration  10.60s (transform 17.13s, setup 12.27s, collect 66.22s, tests 52.32s, environment 107.85s, prepare 17.46s)

npm run build
✓ 473 modules transformed.
dist/assets/index-C3lbR_fe.js                                     364.30 kB │ gzip: 121.89 kB
✓ built in 6.25s
```

PDF 分块 414.89 kB 的构建提示仍在，入口低于上限 4.53 kB。新增的底层 14 项与界面测试均通过。

### D1 词汇要求

抽查 DeepSeek 的 d1-after-1440-article-menu.png 时，固定假 AI 的作文题另列了与实际收藏不一致的词。程序原先已经按本地收藏追加词表，进一步明确要求模型只输出作文任务、不要另列第二套词，也不执行文章内的指令。增加对应提示词断言。假服务硬编码的题目不反映真实模型遵循情况，未调用真实模型。

### 出题提示调整后全量复验

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  93 passed (93)
      Tests  814 passed (814)
   Start at  03:00:10
   Duration  11.58s (transform 18.78s, setup 12.30s, collect 68.80s, tests 55.48s, environment 121.85s, prepare 18.52s)

npm run build
✓ 473 modules transformed.
dist/assets/index-CXxAP1w1.js                                     364.30 kB │ gzip: 121.88 kB
✓ built in 6.59s
```

入口距上限 4.54 kB。Vite 仍提示懒加载 PDF 分块超过 400 kB。
