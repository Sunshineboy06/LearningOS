# 核心层 M4b 导入解析修复

已修复 MDN 开头四段丢失、ResNet 首页引言被图表打断和第 9 页参考文献交错的问题。ResNet、BERT 的标题恢复，BERT 摘要重新分为两段，任务指定的四个复合词保留连字符。已用真实 Chrome 和原三份 PDF 复验。[结构化对照](../../scripts/.cache/verify-M4/core-M4b-comparison.json)

## 实现与原因

- MDN 的引言与正文分属同一 `main` 下的两个容器。直接检查 Readability 返回的 DOM，第一项已是下一节标题，说明引言在候选选择时丢失。解析前记录语义正文区域中主标题后的引言段，解析后补回结果缺少的前缀。规则依赖页面结构，不使用站点域名。分享文字按独立控件识别，下载操作和版本历史按其标签与结构判定。结构化署名带空格合并到现有署名字段，时间和署名容器从正文候选中剔除。
- PDF 栏序从逐行文字的左右边缘和可分割的栏缝判定。普通双栏带先左后右，真正跨栏的行按纵向位置单列成带。图注和可识别的页底脚注从段落流中取出，排在对应位置，避免插入跨栏续句。只在图注附近存在成组短行且有小字号证据时去掉图内碎文字，其余短行保留。提取前清除非空白控制字符。参考文献标题按所在栏取得，并作为 `h2`。
- PDF 有元数据标题时沿用元数据。无元数据时，取首页上部显著最大字号的标题行，按字号、垂直距离和水平对齐合并相邻标题行，并从正文块移除。段界结合行距、首行缩进与明显短的末行。只对相邻行的连字符断词查询本地词典，去连字符形式有词典依据而原连字符形式无匹配时才移除符号。单篇按词去重并并发查询，由现有词典缓存合并同一分片的读取。
- 新增 6 项合成测试，覆盖网页引言、署名与控件，以及 PDF 跨行标题、段界、参考文献、跨栏续句、图内短标签、控制字符和词典判定。新增夹具使用自写文字。

## 真实样本修复前后

块号为自 0 起算的 `data-block-index`。网页开头四段按标准化空白后逐段比对，ResNet 引言按原 PDF 两栏的字母数字序列比对。

| 样本 | 修复前 | 修复后 |
| --- | --- | --- |
| MDN CORS 开头 | 跳过四段引言，从下一节开始。 | 4 段原文在块 0–3 按原顺序各出现一次，下一节从块 4 开始。[原页 DOM](../../scripts/.cache/verify-M4/web-mdn-source.json) · [修复前](../../scripts/.cache/core-M4b-before/web-mdn-reader.json) · [修复后截图](../../scripts/.cache/verify-M4/web-mdn-reader.png) |
| ResNet 首页引言 | 跨栏的首段被脚注、图 1 图注和坐标数字打断。 | 首段完整位于块 8，右栏续句紧跟左栏正文。图 1 图注及脚注仍单独可读，首页的 `20 20` 等已定位的图轴碎文字不再进入正文。[原 PDF 首页](../../scripts/.cache/verify-M4/original-1512.03385-01.png) · [修复前](../../scripts/.cache/core-M4b-before/pdf-1512.03385-reader.json) · [修复后](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.json) |
| ResNet 第 9 页参考文献 | 普通段落将标题与右栏 [28] 粘连，左右栏条目交错。 | 块 241 仅含 `References`，类型为 `h2`。随后抽取条目首个编号，确认 [1]–[50] 顺序连续。[原 PDF 第 9 页](../../scripts/.cache/verify-M4/original-1512.03385-09.png) · [修复后](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.json) |
| 两篇双栏论文标题 | `1512.03385.pdf` 和 `1810.04805.pdf`。 | 正确显示 **Deep Residual Learning for Image Recognition** 与 **BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding**。两份标题均未在正文块重复。[ResNet 截图](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.png) · [BERT 截图](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.png) |
| 四个连字符词 | `positionwise`、`highlevel`、`finetuned` 和 `taskspecific`。 | Attention、ResNet 和 BERT 的对应样本中分别保留 `position-wise`、`high-level`、`fine-tuned` 和 `task-specific`，扫描未发现旧的误合并形式。普通断词 `transduc-\ntion` 仍可合并。[词形对照](../../scripts/.cache/verify-M4/core-M4b-comparison.json) |
| BERT 摘要 | 两段合为一段。 | `Abstract` 至引言之间有两个独立普通段落。页 1 左栏正文在右栏正文之前。[修复前](../../scripts/.cache/core-M4b-before/pdf-1810.04805-reader.json) · [修复后](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.json) |
| 网页控件和署名 | 中国日报有 `Share` 和微信操作，arXiv 有 PDF/HTML 操作与提交历史，BBC 正文开头重复时间和署名。 | 中国日报的独立分享标签消失。arXiv 首块是摘要，PDF/HTML 操作和提交历史消失，DOI 等学术元数据保留。BBC 时间及重复署名从正文移除，标题下仅展示一份带空格的双人署名。[中国日报](../../scripts/.cache/verify-M4/web-china-daily-reader.png) · [arXiv](../../scripts/.cache/verify-M4/web-arxiv-reader.png) · [BBC](../../scripts/.cache/verify-M4/web-bbc-reader.png) |
| PDF 控制字符 | ResNet 图 2 文本曾含 `U+0001`。 | 三篇导入后的正文块均无扫描范围内的非空白控制字符。[结构化对照](../../scripts/.cache/verify-M4/core-M4b-comparison.json) |

## 复测与耗时

在 Windows 本机 Chrome 157.0.8103.40 上，使用同一入口的 `node scripts/e2e/verify-M4.mjs` 重跑，固定原 BBC 样本。三篇 PDF 经 `#import-file` 导入。MDN、arXiv、BBC、中国日报仍可导入，《卫报》本轮恢复访问并成功导入。五篇网页均可查词且阅读计数增加。Project Gutenberg 仍返回 HTTP 503。应用未捕获异常为 0，测试退出码为 0，5181 预览端口已关闭。[浏览器记录](../../scripts/.cache/verify-M4/results.json)

下表为从选文件到阅读 DOM 出现的本机单次测量，含浏览器和应用开销。不同轮次存在波动，实测额外耗时约 12–38 毫秒。

| PDF | 修复前 | 修复后 |
| --- | ---: | ---: |
| Attention | 335.8 毫秒 | 374.0 毫秒 |
| ResNet | 178.2 毫秒 | 200.6 毫秒 |
| BERT | 175.9 毫秒 | 188.4 毫秒 |

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.core-M4b-runner.mjs` | 退出码 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，11 个测试文件、169 项测试全部通过，含 49 项契约测试。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-M4/build` | 退出码 0，172 个模块，1.81 秒。首屏入口 gzip 为 78,830 字节，延迟加载的 PDF.js 分块仍有 414.89 kB 体积提示。 |

类型检查的临时 Svelte 配置为样式预处理传入 runner，命令完成后已清除。

## 范围与已知问题

嵌套列表的层级需要调整 `Block` 契约，按任务划定的范围留待独立任务。表格网格、公式二维排版及难以确定归属的图内文本仍沿用纯文本表示。MDN 正文中段另有两条 WebKit 附注仍被 Readability 清理，这两处与已恢复的四段开头在不同区域。产品改动限于 `src/lib/import/**`，无对外接口变更请求。
