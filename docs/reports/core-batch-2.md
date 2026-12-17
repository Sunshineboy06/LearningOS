# 第二批底层修复 · 词典换行与 PDF 上下标

2026-12-17 · [任务单](../tasks/core-batch-2.md)

## 词典

在修复前，新增测试复现了字面 `\r\n` 留下 `\r` 和单独的字面 `\r` 无法断行。`scripts/build-dict.mjs` 现在让中英文释义共用换行分隔规则，优先匹配字面 `\r\n`，兼容字面 `\n`、`\r` 和真实 CRLF、LF、CR。测试对两种语言逐一验证六种输入。

`第一的\r\nart. [计] 累加器` 现在得到两条释义，第一条为「第一的」，第二条词性为 `art.`，释义为「[计] 累加器」。保留领域标记和原有 `DictEntry` 结构，专业释义分组由界面负责。

用已有 `scripts/.cache/ecdict.csv` 离线运行 `npm.cmd run dict`。命令退出码为 0，关键输出如下。

```text
> learningos-next@0.1.0 dict
> node scripts/build-dict.mjs

Rank 1–60000: 58226 entries, 11018481 bytes, largest s.json 1232876 bytes
Published rank 1–60000: 58226 entries, 11018481 bytes, largest s.json 1232876 bytes
```

| 文件 | 重建前（B） | 重建后（B） | 变化 |
| --- | ---: | ---: | ---: |
| `a.json` | 665,463 | 665,460 | −3 |
| 其余 25 个字母分片合计 | 10,349,492 | 10,349,492 | 0 |
| 26 个字母分片合计 | 11,014,955 | 11,014,952 | −3 |
| `meta.json` | 2,466 | 2,466 | 0 |

已对 26 个文件逐个核验 SHA-256 和 `meta.json`，只有 `a.json` 的摘要改变。逐文件检查 JSON 中代表字面反斜杠加 r 或 n 的转义串，命中 0 个。构建命令的总字节数包含许可文件和元数据。另运行 `node scripts/build-word-index.mjs`，输出 `58226 headwords, 658255 bytes`，`ranked.txt` 重建前后哈希相同。

## PDF 精读文本

先用手工构造的 `PdfTextPage` 复现错误。原代码将上一段结束在 `Information can be conveyed with`，下一段从 `n 2 outcomes with n bits.` 开始。修复后只保留一个段落。

> Information can be conveyed with 2ⁿ outcomes with n bits.

在 `src/lib/import/pdf-layout.ts` 的行聚类前，按视口坐标寻找紧贴前一片段右边缘的小字。字号至多为基字的 80%，基线偏移为基字字号的 0.2～0.7 倍，横向允许重叠 0.1 倍或间隔最多 0.3 倍。合并保留原基线与字号、更新右边界，后续分栏、段落、页边和注释处理仍沿用原算法。

优先使用 Unicode 上下标，无法整段映射时保留纯文本 `^(…)` / `_(…)`。坐标测试覆盖 `2ⁿ`、`x²`、`H₂O`、`aᵢ₊₁`、`b^(Δ)`、`c_(Q)`，还覆盖靠近正文的脚注编号、带上下标的双栏正文、重复页眉和变化页码。词典脚本 15 项、PDF 布局 13 项均通过。

## 范围和限制

- 按任务单使用坐标夹具，未用 MIT 原讲义实测。识别依赖 PDF 提供独立文字片段和正确坐标。对页边数字、疑似脚注、长片段和含空白片段采取保守处理，复杂公式可能仍需人工核对。未引入 HTML 或 OCR。
- 已导入资料不会自动重排，未迁移历史数据。重新导入会使用新逻辑。补回原件时，现有流程仅填充缺失正文和分页，保留已有非空文本，避免覆盖手动修改。
- 未改公共契约或界面，没有新增依赖请求。

## 全量验收

两份任务共用同一轮验收。Windows 下用 `npm.cmd` 调用 npm，三条命令退出码均为 0。以下保留检查输出、测试汇总和构建关键行，省略逐文件清单。

```text
> learningos-next@0.1.0 check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings

Loading svelte-check in workspace: c:\Users\21715\Desktop\learningosNext
Getting Svelte diagnostics...

svelte-check found 0 errors and 0 warnings

> learningos-next@0.1.0 test
> vitest run

 Test Files  79 passed (79)
      Tests  739 passed (739)
   Start at  20:55:48
   Duration  12.08s (transform 18.15s, setup 12.53s, collect 58.65s, tests 59.37s, environment 134.14s, prepare 19.16s)

> learningos-next@0.1.0 build
> vite build
vite v7.3.8 building client environment for production...
✓ 452 modules transformed.
dist/assets/index-D9Hb49eC.js                                       371.04 kB │ gzip: 123.87 kB
dist/assets/pdf-B9xD6m9y.js                                         414.89 kB │ gzip: 123.13 kB
(!) Some chunks are larger than 400 kB after minification. Consider:
✓ built in 8.18s
```

`dist/index.html` 引用的首屏 JS 为 **123.87 kB gzip**，低于 126.42 kB。Vite 对按需加载的 PDF 分块给出体积提示，未调整警告阈值。Vitest 中 `persistence.test.ts` 和 `contract.test.ts` 的标准错误输出包含本机 3000 端口的 `ECONNREFUSED` / `EACCES`，相关用例均通过。未改测试环境或公共契约，未装依赖，未执行改变 Git 状态的命令。
