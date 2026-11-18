# M4 真实网页与论文导入验收

**需要返工。** 四个可访问网页和三篇 PDF 均成功导入并进入阅读页。MDN 丢失开头四段正文，ResNet 的双栏内容出现阅读顺序错误，两篇双栏论文的标题回退为文件名。《卫报》和 Project Gutenberg 在测试网络中无法访问，网页导入未能开始。

## 环境与口径

- Windows 本机 Google Chrome **157.0.8103.40**，无头模式，独立临时用户目录，1280 × 900 视口。使用 CDP 在原站文章页以用户手势执行设置页实际生成的书签代码，经弹窗和 `postMessage` 进入应用。三篇 PDF 通过主页 `#import-file` 的原生文件输入导入。
- Vite 7.3.8 预览运行在 `127.0.0.1:5181`。浏览器最终复测使用的构建入口为 `index-CWrSm6FV.js`，包含验收期间前端工程师已有的路由懒加载工作区改动。验收只新增脚本与报告，产品代码由负责团队维护。复测录得 0 条应用未捕获异常。预览已关闭，复查端口返回 `ECONNREFUSED`。
- 网页耗时从执行书签到阅读页出现正文 DOM，PDF 耗时从给文件输入选择本地文件到正文 DOM。网页的「段落」按 `<p>` 计，另列全部正文块，包括标题、列表、引用和代码等。首页词数在导入前与滚动停留后读取。
- PDF 以相同下载文件的 Poppler 页面图和 PDFPlumber 坐标文本作对照。样段文本比对统一空白、Unicode 字形及标点，断行连字符和标点保真另行目视核对。Attention 的 HTTP 206 响应按段校验字节范围后合并为完整文件，另两篇直接收到 HTTP 200。三个文件均能解析出预期页数，下载件和验证产物存放在 `scripts/.cache/verify-M4/`。

## 书签导入

四个可访问页面的查词与阅读计数均通过。浏览器对每个样本真正在页面内点击词语，滚动至两个正文位置并各停留约 1.9 秒，再读取书架「今日目标」。词数为同一独立浏览器配置中的当日累计值。[段落对照数据](../../scripts/.cache/verify-M4/web-paragraph-comparison.json)

| 页面 | 访问、导入、标题与段落 | 完整性、杂质与结构 | 查词与今日目标 |
| --- | --- | --- | --- |
| [MDN CORS 指南](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) | HTTP 200，**1.053 秒**进入阅读页。标题与网页标签一致，带 MDN 站点后缀。106 段，195 块。 | **开头两段及紧接的两段丢失**，原文末两段正文保留。另有两段关于 WebKit 的附注缺失。左侧导航、页尾反馈和版权区未混入正文。保留正文中 8 个二级标题、12 个三级标题、45 个列表项、1 个引用块和 23 个代码块，嵌套列表层级展平。[原站截图](../../scripts/.cache/verify-M4/web-mdn-source.png) · [导入截图](../../scripts/.cache/verify-M4/web-mdn-reader.png) | 单击 `resource` 显示「资源」。今日目标 **0 → 264 词**。[词卡](../../scripts/.cache/verify-M4/web-mdn-word.png) · [计数](../../scripts/.cache/verify-M4/web-mdn-goal.png) |
| [arXiv 论文摘要页](https://arxiv.org/abs/1706.03762) | HTTP 200，**0.585 秒**。标题正确。7 段，加 1 个引用块和 1 个标题，共 9 块。 | 原页摘要本身是一整段，核对段首、段尾及全文，摘要完整并保留引用样式。页头导航、广告、版权栏未混入，正文仍含 PDF/HTML 操作、论文分类、DOI 和提交历史。原摘要无列表和内部小标题。[导入截图](../../scripts/.cache/verify-M4/web-arxiv-reader.png) | 单击 `sequence` 显示「序列」。今日目标 **264 → 505 词**。[词卡](../../scripts/.cache/verify-M4/web-arxiv-word.png) · [计数](../../scripts/.cache/verify-M4/web-arxiv-goal.png) |
| 《卫报》 | **无法访问。** 两篇新闻正文页尝试均发生 `ERR_CONNECTION_RESET`，无 HTTP 响应。 | 页面正文不可用，书签导入、结构和内容未测。 | 查词及计数未测。[候选一](https://www.theguardian.com/world/2025/jul/06/paris-river-seine-public-swimming-after-century-long-ban) · [候选二](https://www.theguardian.com/world/2025/jun/19/spree-berlin-urban-swimming-europe-paris-oslo-amsterdam-copenhagen) · [Chrome 错误页](../../scripts/.cache/verify-M4/web-guardian-failure.png) |
| [BBC News 新闻正文](https://www.bbc.com/news/articles/ck9d75x5wwwwo) | HTTP 200，**0.696 秒**，标题正确，24 段、24 块。 | 18 段新闻正文全部匹配，含开头和结尾各两段。额外保留时间、拼接的署名和两组图片署名及图注，缺少视频图注。正文未混入广告、导航、评论、版权栏。新闻正文无小标题、列表或块引用，末尾推荐链接的标题已去掉。[导入截图](../../scripts/.cache/verify-M4/web-bbc-reader.png) | 单击 `prepared` 显示「准备好的」。今日目标 **505 → 926 词**。[词卡](../../scripts/.cache/verify-M4/web-bbc-word.png) · [计数](../../scripts/.cache/verify-M4/web-bbc-goal.png) |
| [中国日报英文版新闻正文](https://www.chinadaily.com.cn/a/202507/09/WS686dbc74a31000e9a573ae6a.html) | HTTP 200，**0.473 秒**，标题正确，18 段、18 块。 | 当前网页的 13 段正文全部匹配，含开头和结尾各两段。副标题和图注转成普通段落，正文前混入作者日期及分享按钮文字。未混入全站导航、广告、评论、版权栏。本页无列表或块级引用，行内引语保留。站点原生分页的下一页未纳入当前页面的完整性计算。[导入截图](../../scripts/.cache/verify-M4/web-china-daily-reader.png) | 单击 `hiking` 显示「徒步旅行」。今日目标 **926 → 1,291 词**。[词卡](../../scripts/.cache/verify-M4/web-china-daily-word.png) · [计数](../../scripts/.cache/verify-M4/web-china-daily-goal.png) |
| Project Gutenberg | **无法访问。** 《爱丽丝梦游仙境》第一章的两个官方地址及《傲慢与偏见》第一章的替补地址均返回 HTTP 503 维护页。 | 页面正文不可用，书签导入、结构和内容未测。 | 查词及计数未测。[首选章节](https://www.gutenberg.org/files/11/11-h/11-h.htm#chap01) · [替补章节](https://www.gutenberg.org/cache/epub/1342/pg1342-images.html#CHAPTER_I) · [Chrome 维护页](../../scripts/.cache/verify-M4/web-gutenberg-failure.png) |

## 论文 PDF 导入

| 论文 | 导入、标题与栏序 | 连字符、页边文字和参考文献 | 公式、表格和图注 |
| --- | --- | --- | --- |
| **Attention Is All You Need**（15 页，单栏） | **335.8 毫秒**，212 块，标题正确。所抽查的摘要和引言顺序正确。 | 第 2 页的 `transduc-\ntion` 合并为 `transduction`。第 3 页 `position-\nwise` 变为 `positionwise`。侧边 arXiv 标记和抽查的独立页码被去掉，第 1 页顶部授权说明和会议页脚被保留。第 10 页参考文献导为单独 `h2`。 | 第 3 页图 1 图注保留，图形省略。第 4 页公式 (1) 的分子、分母和上下标失去原空间关系。第 6 页表 1 展平为文本行，表头和数据行边界被拆开。[arXiv 原文](https://arxiv.org/pdf/1706.03762) · [原 PDF 首页](../../scripts/.cache/verify-M4/original-1706.03762-01.png) · [导入截图](../../scripts/.cache/verify-M4/pdf-1706.03762-reader.png) · [DOM](../../scripts/.cache/verify-M4/pdf-1706.03762-reader.json) |
| **Deep Residual Learning for Image Recognition**（12 页，双栏） | **178.2 毫秒**，395 块。标题回退为 `1512.03385.pdf`，论文标题作为首个普通正文块保留。第 2 页抽查的普通双栏段落按左后右读取，第 1 页引言跨栏续句被脚注和图 1 打断，第 9 页参考文献逐行交错。 | `learn-\ning` 合并为 `learning`，`high-\nlevel` 变为 `highlevel`。侧边 arXiv 标记和抽查的独立页码已去掉，首页链接脚注留在正文。第 9 页 `References` 并入同一行的右栏 [28]，成为普通段落。 | 图 1、图 2 图注保留，坐标轴数字和框图标签也被当作段落。表格单元格展平成文本，公式附近可见符号错位，图 2 的 `F(x)+x` 所在块还含 `U+0001` 控制字符。[arXiv 原文](https://arxiv.org/pdf/1512.03385) · [原 PDF 首页](../../scripts/.cache/verify-M4/original-1512.03385-01.png) · [原 PDF 第 9 页](../../scripts/.cache/verify-M4/original-1512.03385-09.png) · [导入截图](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.png) · [DOM](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.json) |
| **BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding**（16 页，双栏） | **175.9 毫秒**，384 块。标题回退为 `1810.04805.pdf`，完整标题拆成两个普通正文块。第 1、2 页抽查的正文按左后右读取。第 1 页摘要原有两段，导入后合成一段。 | `representa-\ntion` 合并为 `representation`，`task-\nspecific` 变为 `taskspecific`。侧边 arXiv 标记消失。抽查的独立数字 `8` 是图表脚注号，`84` 等是图轴刻度。脚注仍留在正文。第 10 页参考文献导为单独 `h2`。 | 图 1 图注保留，图内标签散成普通文本。第 6 页表 1 从中间拆成左右文本块，行列对应关系丢失。公式的上下标以线性字符表示，位置有偏移。[arXiv 原文](https://arxiv.org/pdf/1810.04805) · [原 PDF 首页](../../scripts/.cache/verify-M4/original-1810.04805-01.png) · [原 PDF 第 6 页](../../scripts/.cache/verify-M4/original-1810.04805-06.png) · [导入截图](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.png) · [DOM](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.json) |

### 每篇三段对照

下列块号对应页面的 `data-block-index`，从 0 开始。逐段核对所选文字的开头、结尾与出现次数。[逐段对照数据](../../scripts/.cache/verify-M4/pdf-paragraph-comparison.json)

| 论文 | 第 1 段 | 第 2 段 | 第 3 段 |
| --- | --- | --- | --- |
| Attention | 第 1 页摘要，块 7，文字内容完整，出现 1 次。 | 第 2 页引言首段，块 12，完整，出现 1 次。 | 第 2 页引言关于注意力机制的段落，块 14，完整，出现 1 次，普通断行连字符正确合并。 |
| ResNet | 第 1 页左栏摘要首段，块 5，完整，出现 1 次。 | 第 1 页引言首段，块 9 与 15，前后两部分各出现 1 次。原文连读处在应用中插入块 10–14，含脚注、图轴文字和图注。 | 第 2 页右栏 `Residual Representations` 段，块 32，完整，出现 1 次。 |
| BERT | 第 1 页左栏摘要首段，块 6 前半，文字完整，出现 1 次，有复合词连字符丢失。 | 第 1 页左栏摘要次段，块 6 后半，文字完整，出现 1 次，段界消失。 | 第 1 页右栏首段，块 9，排在左栏引言之后，完整，出现 1 次。 |

## 发现的问题

| 严重程度 | 归属与问题 | 复现步骤与证据 |
| --- | --- | --- |
| 高 | **核心层网页提取。** MDN 导入时缺少标题后的四个介绍段，开篇直接跳到下一节。 | 打开 MDN CORS 页面，执行设置生成的导入书签。对比原站标题下的首两段及其后两段。阅读页块 0 为 `What requests use CORS?`，正文开头四段均无法在导入 DOM 找到。[原站正文 DOM](../../scripts/.cache/verify-M4/web-mdn-source.json) · [导入 DOM](../../scripts/.cache/verify-M4/web-mdn-reader.json) |
| 高 | **核心层 PDF 版面重建。** 双栏内容在图表附近断序，ResNet 的参考文献发生左右交错。 | 用 `#import-file` 导入 `1512.03385.pdf`。看首页引言首段的块 9–15，再到参考文献块 253–258。原 PDF 第 9 页左栏从 [1] 开始，右栏从 [28] 开始，导入后 [28] 与标题同块，两栏条目及续行交替出现。[原 PDF 第 9 页](../../scripts/.cache/verify-M4/original-1512.03385-09.png) · [导入 DOM](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.json) |
| 中 | **核心层 PDF 标题提取。** ResNet 和 BERT 未从首页识别论文标题，界面显示文件名。 | 按下载文件名分别导入 `1512.03385.pdf` 和 `1810.04805.pdf`。两份 PDF 元数据的标题为空，原首页清楚显示标题，阅读页的 `.article-title` 分别是两个文件名。[ResNet 导入截图](../../scripts/.cache/verify-M4/pdf-1512.03385-reader.png) · [BERT 导入截图](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.png) |
| 中 | **核心层 PDF 文本重建。** 断行处理删掉部分原有复合词连字符，段界也可能消失。 | 导入 BERT 查看第 1 页摘要对应块 6，原 `task-specific`、`fine-tuned` 分别显示为 `taskspecific`、`finetuned`，两段摘要并成一段。导入 Attention 查看第 3 页编码器段落，`position-wise` 显示为 `positionwise`。[BERT 原 PDF](../../scripts/.cache/verify-M4/original-1810.04805-01.png) · [BERT DOM](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.json) |
| 低 | **核心层网页清理。** 正文仍包含站点操作或元数据。 | 导入 arXiv 摘要页，摘要前出现 PDF/HTML 操作，之后出现提交历史和条目更新时间。导入中国日报样本，正文前出现分享及微信分享；导入 BBC 样本，正文前重复时间和作者，署名间空格丢失。[arXiv DOM](../../scripts/.cache/verify-M4/web-arxiv-reader.json) · [BBC DOM](../../scripts/.cache/verify-M4/web-bbc-reader.json) · [中国日报 DOM](../../scripts/.cache/verify-M4/web-china-daily-reader.json) |
| 低 | **核心层数据表示及界面渲染。** 嵌套列表层级丢失。 | 导入 MDN CORS 指南，查看 `What requests use CORS?` 下的列表。源页 HTML、CSS 和 JavaScript 下各有子项，导入数据把它们展开为平级项，阅读页逐项显示为独立项目符号。[原站 DOM](../../scripts/.cache/verify-M4/web-mdn-source.json) · [阅读页截图](../../scripts/.cache/verify-M4/web-mdn-reader.png) |
| 低 | **核心层 PDF 版面重建。** 表格、公式、图示扁平化，部分字符混入普通段落。 | 导入 BERT 对比第 6 页表 1 和块 114–119，表格被中间切开。导入 Attention 对比第 4 页公式 (1) 和块 36，分式关系丢失。此项作为已知解析限制记录。[Attention 原 PDF 第 4 页](../../scripts/.cache/verify-M4/original-1706.03762-04.png) · [BERT DOM](../../scripts/.cache/verify-M4/pdf-1810.04805-reader.json) |

## 项目命令

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/verify-M4/svelte.config.runner.mjs` | 退出码 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，11 个测试文件、163 项测试全部通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-M4/build` | 退出码 0，转换 172 个模块。PDF 延迟加载分块 414.89 kB，触发 400 kB 构建提示。 |

Windows 下使用 `npm.cmd` 及 runner 配置加载器。类型检查用临时 Svelte 配置给 `vitePreprocess` 样式处理传入 `configLoader: 'runner'`，命令完成后清除临时配置。构建后执行 `node scripts/e2e/verify-M4.mjs` 可重跑。要固定用本次 BBC 样本，运行前把 `VERIFY_M4_BBC_URL` 设为表中的 BBC 网址。最终浏览器运行退出码为 0，各用例的产品缺陷与站点不可访问情况以本报告和结构化结果为准。无对外接口变更请求。[可复用 CDP 脚本](../../scripts/e2e/verify-M4.mjs) · [Chrome 运行记录](../../scripts/.cache/verify-M4/results.json)
