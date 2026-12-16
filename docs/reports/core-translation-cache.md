# 翻译与语境释义缓存验收报告

2026-12-17 · Core · 基线 `f97aa18` · 任务单 [core-translation-cache.md](../tasks/core-translation-cache.md)

A、B、C 已完成。新增 19 项专项测试，最终 62 个测试文件共 643 项通过。首屏入口 gzip 为 124.60 kB，距 126.42 kB 上限还有 1,820 B。

## 请求次数复现

先在原实现上运行 `npm test -- src/lib/translation-cache.test.ts`，首批四项断言全部失败。修改后用同一组输入和计数断言复跑。每行从空库开始，计数包含首次请求。测试用 Vitest、fake-indexeddb 和模拟的流式或 JSON 回复，统计实际调用 `fetch` 的次数。

| 操作顺序 | 修改前 | 修改后 | 首次之后新增 |
| --- | ---: | ---: | ---: |
| A · 原文整页 `aligned-page:1` → 副本首段 `block:0` → 原文 `page:1` | 3 | 1 | 0 |
| B · 先整页翻译，再用 `translateText` 查第一段 | 2 | 1 | 0 |
| B · 先用 AI 翻译完整选段，再从双语栏请求同段 | 2 | 1 | 0 |
| C · 对同一句中的同一词连续查询两次 | 2 | 1 | 0 |

原文两段分别为 “Learning takes practice.” 和 “Repetition helps.”，以空行连接。A 的 3 次对应三个不同的缓存范围。若顶栏和逐页对齐本来就用了相同文章、范围、方向、模型和原文，原实现已经可以命中，不能据此断定每次点击三处 UI 都必然发出 3 次请求。

另用 `createArticle` 创建无物理分页的网页，连续调用两次 `cloneAndAlignTranslateArticle`，再从原文、副本和停用 AI 后的听力入口取译文，合计请求 1 次。反向先翻译两个段落再请求整页，组页新增 0 次，顺序按原文排列。强制重译新增 1 次。

## 实现和取舍

- **A · 双语共享**。保留原有范围缓存。新增 `translationParagraphs`，按翻译方向和规范化段落哈希查询，命中后逐字核对规范化原文。来源标识用于保留多份候选和按文章清理。优先同模型，缺失时允许其他模型，混合组页标记为 `mixed`。全命中时写回当前范围，流式接口发送带 `cached: true` 的开始、结果和完成事件。直接调用 `getCachedBilingual` 的分页入口也能命中。强制重译绕过两层缓存。
- **配对边界**。只统一换行符、首尾空白及连续普通空格，保留单换行、大小写和标点。按空行分段，段数不同只保留原范围译文，强制重译时同步移除该来源的旧配对。仅部分命中时整页重译一次，以保留上下文与流式输出顺序。沿用 `page-alignment.ts` 的续句重建，单独传入的 `contextBefore` 不参与配对。测试覆盖从页首扣除已吸收内容、跨页连字符拼接及页尾残句。
- **B · 划句与听力**。保留原有选段缓存、注释和浏览器回退。共享层仅使用 AI 译文，命中返回空注释、`engine: 'ai'` 和 `cached: true`。用 `detectBilingualDirection` 统一方向，中文输入的 AI 提示同步指定译成英文。阅读器传入完整上下文时校验段落边界，半句不参与共享。听力未传上下文时将输入视为独立文本块，接口本身无法进一步判定无上下文的任意选段是否为残句。只精确匹配，不做子串检索。
- **C · 语境释义**。`contextMeanings` 按去首尾空白的小写词和规范化句子哈希查询，并核对句子。仅保存校验成功的释义。读写都在事务中更新使用顺序，超过 2,000 条淘汰最久未用项。请求失败、解析失败、空释义与预先取消均有回归测试。

## 数据兼容和清理

- Dexie 升至 v9，旧双语记录每批 100 条回填一次。测试从含 101 条记录的 v8 库升级，核对老文章和全部旧记录仍在，跳过 100 条错配译文，重新打开不重复回填。现有迁移用例更新版本和表数量预期，保留旧数据、索引与内容断言。
- JSON 备份和快照升至 v9，纳入两张新表，仍接收 v6、v7、v8。旧备份导入时从已有双语记录重新生成配对。按文章清空双语缓存和永久删除文章会清理该文章的配对，保留其他来源。语境释义没有原有的独立清除按钮，按容量淘汰。
- 两张新表仅保存在当前浏览器数据库，迁移、增量队列和拉取均不向服务端请求新表。既有双语记录仍按原流程同步，恢复和删除时在同一事务中维护本机索引。独立选段生成的配对和语境释义可经备份转移，换端口时不单独同步这些缓存。备份快照本身仍按原策略保存。
- 首轮全量测试发现迁移报告只列 50 张表，既有真实 HTTP 测试要求覆盖全部 52 张表。现按可迁移行数统计，两张本机表均列为 0 / 0。未改服务端或原迁移脚本。真实回环 HTTP 的 6 项迁移测试全部通过，另用模拟服务验证新表没有进入请求和发送队列，双语记录拉取和删除会更新索引。

## 最终验证

在项目根目录运行，以下为实际输出节选，三条命令退出码均为 0。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
✓ scripts/data-migration.test.mjs (6 tests) 1904ms
✓ src/lib/translation-cache.test.ts (19 tests) 460ms
Test Files  62 passed (62)
     Tests  643 passed (643)
  Start at  00:15:13
  Duration  10.15s (transform 7.36s, setup 7.09s, collect 22.35s, tests 30.20s, environment 88.26s, prepare 11.76s)

npm run build
vite v7.3.8 building client environment for production...
✓ 398 modules transformed.
dist/assets/index-sPFkcGwv.js  371.76 kB │ gzip: 124.60 kB
dist/assets/pdf-B9xD6m9y.js    414.89 kB │ gzip: 123.13 kB
(!) Some chunks are larger than 400 kB after minification. Consider:
✓ built in 5.08s
```

基线构建入口 `index-CMN1ZWJp.js` 为 gzip 123.49 kB，本轮增加约 1.11 kB。用 Node 的 `zlib.gzipSync` 对最终 HTML 指向的入口复核，原始 371,762 B，gzip 124,600 B。构建仍有原先的懒加载 PDF 分块体积提示。`git diff --check` 通过。

## 交付边界

未调用真实模型或消耗用户额度，未做浏览器点击验收。复用以已完成且已写入的结果为准，未合并同时在途的请求，也未对段落数相同但语义错位的模型输出做二次 AI 校验。未修改 UI、公共类型和导出、契约测试、依赖、启动器、网关或服务端，未暂存或提交。无需新增契约。
