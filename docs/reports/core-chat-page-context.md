# 阅读器问答的当前页与指定题目上下文

2026-12-17 · [任务单](../tasks/core-chat-page-context.md)

## 改动

- 修改 `src/lib/chat-store.ts`，新增 `src/lib/chat-page-context.test.ts`。一次读取原始分页，按页码和块顺序组织材料。保留原始块定位题目，另外为 BM25 合并同页相邻短块。每块少于 80 字，合并含换行不超过 600 字，引用指向首块。长块、跨页和无分页正文不合并。
- 「结合当前材料」已知页码时，当前页独立于检索结果进入系统提示。一般保留约 6000 字，到段落边界停止，节选明确标记。首段本身超长时完整保留。当前页引用使用「第 N 页」及页码，摘录不套用 220 字限制。其他页的 BM25 命中最多 4 条，编号从 [1] 起。当前页和跨页题干的页级引用接在这些编号之后，与消息保存的引用顺序一致。
- 识别中文数字、阿拉伯数字、全半角标点及空格。当前页优先，其次按页距查找。区分中文大题、数字题和括号小题，到下一个同级或更高层级的题号前停止。小数不作为题号。`1.(2)` 保留第一题共享条件，由用户问题指定第二问。整题可跨页、越过长度预算，不依赖关键词命中。同页原文用起止标记框出题目，避免重复发送。第二题仍可出现在完整页中，不进入第一题的标记范围。
- 提示词要求以当前页为准，用户要求带做时按原题逐步推导到最终答案并自检，不编造小问、条件或数值，只有核对后确实缺少必要信息才说明。保留既有思考模式、记忆和对话历史。
- 未更改 UI、公共契约、数据库结构、依赖或 Git 状态，无需契约申请。旧资料未迁移。如果旧抽取文本把 `x²` 写成了 `x2`，需要重新导入以取得新版抽取结果。

## 验证

测试替换 `streamComplete`，检查实际交给它的 `AiMessage[]` 和保存的引用。第 2 页概率题验证标记范围恰好包含题号、联合密度、`x² < y < x`、其他区域取零、`Cov(X,Y)` 和 `P(Y ≥ 0.4|X = 0.5)`，不含第二题。未向真实模型发送材料，未验证具体模型生成的解答。

新增 14 个用例，以下为测试名称。参数化一项展开 7 次。

- `sends the complete probability exercise and a separate page 2 link`
- `cuts long pages at whole blocks without a 220 character excerpt`
- `prioritizes %s beyond the cap through the next peer across pages`，参数为「第1题」「第 3 题」「题 2」「第二小题」「1.(2)」「第十二题」「第一题」
- `finds a nearby question and keeps its continuation ahead of a decimal`
- `keeps inline subquestions together beyond the page budget`
- `numbers other page hits alongside the current page`
- `keeps plain text retrieval and paragraph labels without a page`
- `merges short fragments only within a page and keeps the first block index`

## 已知边界

题号依赖可抽取的文本与段落开头。行内多个小问保留整段。若没有后续同级或更高层级题号，指定题目可能延伸到材料末尾，提示长度会超过常规页预算。扫描页没有文字时无法从原图恢复题目。本次未加入 OCR。

## 全量验收结果

三条命令均通过，退出码为 0。Windows 使用 npm.cmd，以下摘录最终运行结果。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 ✓ src/lib/chat-page-context.test.ts (14 tests) 331ms
 Test Files  80 passed (80)
      Tests  754 passed (754)
   Start at  23:52:47
   Duration  9.64s (transform 12.43s, setup 8.64s, collect 38.09s, tests 47.29s, environment 93.02s, prepare 13.73s)

npm run build
✓ 452 modules transformed.
dist/assets/index-9JA6VS_X.js                                       370.95 kB │ gzip: 123.80 kB
dist/assets/pdf-B9xD6m9y.js                                         414.89 kB │ gzip: 123.13 kB
✓ built in 7.09s
```

Vite 提示按需加载的 PDF 分块超过 400 kB，首屏入口 gzip 为 123.80 kB。全量测试中有本机 3000 端口连接失败的标准错误输出，相关测试通过。
