# core 任务：同样的内容不重复请求 AI（翻译与释义缓存复用）

负责人：Core（Codex）。审查：协调者（Claude）。日期：2026-12-17。

## 用户反馈

同一篇书架文章，用户先后点了阅读器顶栏的「译文」、学习工具里的「逐页对齐对照」和「实时双语栏」，
三个入口各自又请求了一遍翻译。三处翻译的是同一份原文，却重复消耗了三次 AI 调用和 Token。

协调者把所有发 AI 请求的地方都查了一遍，同类问题共三处，见下面的 A、B、C。
其余 AI 调用（出题、模考、课堂整理、复习资料、学习周报、写作与口语批改、问题分类、记忆提取、伴学对话）
都是用户主动点「生成」才触发，结果也会保存，属于有意重新生成，**不在本任务范围内**。

以下现状是协调者读代码得出的，Codex 动手前要先用测试复现确认；如果发现与描述不符，在报告里说明。

---

## A. 三个翻译入口互不复用（主要问题）

### 现状

三个入口最后都调用 `translateBilingualStream`（`src/lib/bilingual.ts:198`），共用
`db.bilingualTranslations` 这张表。问题在于缓存键和查找条件太严，同一段文字换个入口就命中不了：

1. **缓存键包含 `scope`**：键为 `articleId:scope:direction:model:sourceHash`（`bilingual.ts:59-67`）。
   `getCachedBilingual`（`bilingual.ts:115-138`）只在同一 `[articleId+scope]` 下查找。三个入口用的 scope 各不相同：
   - 「译文」（原地对齐）和「逐页对齐对照」：`aligned-page:N`（`page-alignment.ts:1287`）；
   - 实时双语栏的分页模式：`aligned-page:N` 或 `page:N`（`BilingualPane.svelte:234-253`）；
   - 实时双语栏的段落模式：`block:i`（`BilingualPane.svelte:543`）。书架上的网页文章没有真实分页，
     走的多半是这一种。
2. **切分粒度不同，原文哈希也不同**：对齐流程按虚拟页翻译，原文由 `reconstructAlignedSourceText(record)`
   生成，含跨页续句。双语栏分页模式用的是 `slice.translateText` 或 `extractPageText`，段落模式则按单个 block 翻译。
   即使去掉 scope，整页的哈希和单段的哈希也对不上。
3. **articleId 可能不一致**：对齐流程用 `copy.sourceArticleId ?? copy.id`（`page-alignment.ts:1214、1566`），
   双语栏直接用当前文章 id（`BilingualPane.svelte:298、318`）。打开的是「复制生成的逐页对齐副本」时，两边 id 不同。
4. **按模型过滤**：带上 `model` 时只认同一模型的缓存（`bilingual.ts:123-136`）。两个入口按任务路由到不同服务商时，
   同一段文字也会被当成没翻译过。

### 建议方案（Codex 可以调整，在报告里说明理由）

在 `src/lib` 内部增加一层**按段落的共享翻译缓存**，不改变 UI 层的调用方式：

- 新建内部表，例如 `translationParagraphs`，键为 `direction + 规范化段落文本的哈希`，不含 articleId、scope 和 model。
  值记录译文、模型、来源（`ai` / `browser`）、更新时间。需要升级 Dexie 版本，并保证老数据不丢。
- 每次 `translateBilingualStream` 成功后，把原文和译文按空行切成段落。**段数一致时**逐段写入段落缓存；
  段数对不上时不写，避免错配。已有的 `bilingualTranslations` 行要做一次性回填，规则相同。
- 请求前先拆段查段落缓存：**所有段落都命中**时，直接拼出整段译文返回（触发 `cached: true` 的事件，
  并写一行当前 scope 的 `bilingualTranslations`，下次可以直接命中），不发请求。只有部分命中时，
  可以只翻译缺的段落，也可以整段请求；选哪种在报告里说明。
- 按模型过滤改为「优先同模型，没有就用任意模型的缓存」；`force: true` 时照旧跳过缓存。
- 跨页续句（`contextBefore` 和页尾补句）不能破坏段落对应关系，请在测试里覆盖。

---

## B. 划句翻译、听力逐句翻译不和上面的译文互通

### 现状

- 阅读器里选中一段文字点翻译（`ReaderView.svelte:2199`），以及英语空间听力练习里逐句翻译
  （`ListeningPane.svelte:165`），走的是 `translateText`（`src/lib/translate.ts:168`）。
  它有自己的缓存表 `db.translations`，键为 `[source, engine]`（`translate.ts:81-112`），和 A 的翻译缓存完全分开。
- 结果是：一篇文章已经用「译文」或「实时双语栏」整篇翻译过，在听力练习里逐句点翻译、或在阅读器里选中一整段
  点翻译，都会再请求一次 AI。反过来，用 `translateText` 翻过的段落，A 的三个入口也用不上。

### 要求

- `translateText` 在请求 AI 之前，如果选中的文本**正好是一个或多个完整段落**，并且这些段落在 A 的段落缓存里
  都有译文，就直接复用，不发请求。复用时 `notes` 可以为空数组，`engine` 标为 `'ai'`，`cached: true`。
- `translateText` 用 AI 翻译成功后，如果选中的文本是完整段落，就把结果也写进段落缓存，供 A 复用。
  浏览器内置翻译（`engine: 'browser'`）的结果质量较低，**不写**进段落缓存。
- 不要求句子级的复用（选中的是段落中的半句话时照旧请求），避免误配。
- 翻译方向用和 A 相同的判定（`detectBilingualDirection`），保证同一段文字的键一致。

---

## C. 语境释义完全没有缓存

### 现状

单词卡里的「AI 语境释义」调用 `explainInContext(word, sentence)`（`src/lib/ai.ts:1177`，
由 `WordCard.svelte:397` 调用），没有任何缓存。同一个词在同一个句子里，每次重新打开单词卡、再点一次释义，
都会再请求一次 AI。

### 要求

- 为 `explainInContext` 加本地缓存，键为「规范化的词（小写、去首尾空白）+ 规范化句子的哈希」。
  命中时直接返回，不发请求。
- 不改 `explainInContext` 的签名和返回类型（它在 `index.ts` 的导出契约里）。
- 缓存条目要有上限，超出时淘汰最久未用的，做法可参照 `translate.ts` 的 `MAX_CACHE_ENTRIES`。
- 只缓存成功的结果，解析失败、请求出错都不写缓存。

---

## 范围与约束（A、B、C 通用）

- 只改 `src/lib/**`（主要是 `bilingual.ts`、`page-alignment.ts`、`translate.ts`、`ai.ts`、`db.ts`），并补充测试。
  UI 文件（`BilingualPane.svelte`、`ReaderView.svelte`、`WordCard.svelte`、`ListeningPane.svelte`）由协调者负责；
  如果确实需要 UI 配合，写进 `docs/requests/core.md`，不要直接改。
- 不改 `types.ts`、`index.ts` 的导出契约。确实需要改时，先在 `docs/requests/core.md` 提出。
- 不新增依赖。
- 段落规范化要保守：只统一换行、首尾空白和连续空格。不能把内容不同的段落算成同一段。
- 新增的缓存表要接入现有的备份导出 / 导入和「清除缓存」逻辑（如果已有对应入口），
  并确认本地数据服务（`server/`、`storage/replicate`）的同步不会因为新表出错。
  缓存表是否需要同步到本地数据服务，由 Codex 判断并在报告里说明。

## 验收标准

1. 新增测试（vitest + fake-indexeddb），统计 AI 请求次数，证明：
   - **A**：先按 `aligned-page:N` 翻译一页，再按 `block:i` 请求这一页里的任一段落，AI 请求为 0 次；
     先按 `block:i` 逐段翻译完一页，再按 `aligned-page:N` 请求整页，AI 请求为 0 次，拼出的译文段落顺序正确；
     逐页对齐副本（`sourceArticleId` 不同）和原文章之间可以复用；换成另一个服务商或模型时复用已有译文；
     `force: true` 时会重新请求；译文段数和原文对不上时不写段落缓存，之后也不会拼出错位的译文。
   - **B**：整段已有译文时，`translateText` 选中这一整段，AI 请求为 0 次；`translateText` 用 AI 翻译完整段后，
     A 的入口请求同一段，AI 请求为 0 次；选中半句话时照旧请求；浏览器内置翻译的结果不进共享缓存。
   - **C**：同一词、同一句子第二次调用 `explainInContext`，AI 请求为 0 次；换一个句子会重新请求；
     请求失败的结果不缓存。
2. 已有测试全部通过；`npm run check`、`npm test`、`npm run build` 均通过，首屏 gzip 不超过 126.42 kB。
3. 报告写在 `docs/reports/core-translation-cache.md`，包括：
   - 复现过程：修复前 A、B、C 各请求几次，修复后各请求几次；
   - 方案取舍，以及没做的部分和原因；
   - 三条命令的实际输出。
