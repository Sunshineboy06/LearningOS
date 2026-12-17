# core-batch-2 · 第二批问题里留给底层的两件事（交给 Codex）

2026-12-17 由协调者（Claude）写。来源是用户第二批问题（`docs/tasks/issues-batch.md` 第 14、17 条），
界面部分已由协调者完成并提交（`8306ab5`），下面两件是底层的。可以和 `core-import-200mb.md` 一起做，
报告分开写。

## A. 词典数据里残留字面的 `\r`（第 17 条）

**现象**：词库里 a 的释义显示成「第一个字母 A; 一个；第一的\r、[计] 累加器……」。

**原因**（协调者查过）：ECDICT 原始数据（`scripts/.cache/ecdict.csv`）的 `translation` 字段里，
换行写成字面的 `\r\n` 两个转义序列，例如 a 这一行：

```
"第一个字母 A; 一个; 第一的\r\nart. [计] 累加器, 加法器, ……"
```

`scripts/build-dict.mjs:120` 的 `splitSenses` 和 `:137` 的 `splitEnSenses` 只按 `/\\n|\r\n|\n|\r/` 切分，
字面的 `\r` 留在了上一段末尾，写进了 `public/dict/a.json`。

**要做**：

- 两处切分都改为同时识别字面转义 `\r\n`、`\n`、`\r` 和真正的换行，例如 `/\\r\\n|\\n|\\r|\r\n|\n|\r/`。
- 在 `scripts/build-dict.test.mjs` 补测试：输入 `第一的\\r\\nart. [计] 累加器`，得到两条释义，都不含 `\`。
- 重新生成 `public/dict/*.json`，确认全部分片里不再出现字面的 `\r` / `\n`（协调者统计过，现在只有 a 这一处）。
  报告里写明分片的大小变化。
- **不要改 `DictEntry` 的结构。** `[计]`、`[经]` 这类领域释义由界面单独归到「专业释义」，底层保持原样即可。

## B. PDF 抽取的文字丢上标，句子被拆成两段（第 14 条）

**现象**：一份英文 PDF（MIT「Information and Entropy」讲义）在「精读文本」里显示成：

```
… can be conveyed with
n
2 outcomes with n bits …
```

原文是「2ⁿ outcomes with n bits」。上标 n 被拆成单独一行，夹在两行正文中间，原本连续的一段被断成两段。

**原因**（协调者读代码推断，请先用测试复现确认）：`src/lib/import/pdf-layout.ts:65-83` 的 `buildRows`
只把纵向距离不超过 `min(字号) × 0.33` 的文字片段并成同一行。上标字号更小、基线抬高约半个字号，超出这个阈值，
于是自成一行；后面的段落合并又被这行很短的「n」打断。

**要做**：

- 识别上标 / 下标：字号明显小于所在行正文（例如 ≤ 正文的 0.8），基线偏移在正文字号的约 0.2～0.7 之间，
  并且横向上紧贴前一个片段（间距小于约 0.3 个字号）的片段，并入相邻的那一行，而不是自成一行。
- 并入后的文字表示：能用 Unicode 上标 / 下标字符表示的（数字、`+ - = ( )`、`n`、`i` 等）直接转换，
  例如 `2ⁿ`、`x²`、`H₂O`；转换不了的写成 `^(…)` / `_(…)`。正文仍是纯文本，不引入任何 HTML。
- 不能误伤：脚注编号、页眉页脚、两栏排版的识别（`detectGutter`）和现有测试的结果都不能变。
- 在 `src/lib/import` 的测试里，用手工构造的 `PdfTextPage` 夹具（不需要真实 PDF）复现上面的例子：
  修好后得到一个段落「… can be conveyed with 2ⁿ outcomes with n bits …」。再补一个下标的例子和一个脚注编号不被吞进正文的例子。
- 已经导入的资料不会自动更新，这是预期的；用户可以重新导入，或用「补回原件」后再生成。报告里说明这一点即可，不做数据迁移。

## 验收

- `npm run check`（0 错误 0 警告）、`npm test`、`npm run build` 全部通过；首屏 gzip 不超过 126.42 kB。
- `scripts/build-dict.test.mjs` 已在 `npm test` 的范围内（`vite.config.ts` 的 `include`），随 `npm test` 一起通过即可。
- 重新生成词典用 `npm run dict`（读 `scripts/.cache/ecdict.csv`，不需要联网）。
- 报告写到 `docs/reports/core-batch-2.md`：做了什么、没做什么和原因、命令的原样结果、已知问题。

## 规则提醒

- 只改底层文件：`src/lib/**`（`types.ts`、`index.ts`、`contract.test.ts` 除外）、`scripts/**`、`public/dict/**`。
- 不装、不删、不升级依赖；不运行 `git commit` / `git add` 等改变 git 状态的命令。
