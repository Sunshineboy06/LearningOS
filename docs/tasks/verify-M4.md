# 验收任务 verify-M4 — Codex 担任测试：真实网页和真实论文的导入

你是测试员：**不要修改产品代码**（`src/**`、`public/**`、`index.html`）。测试脚本放 `scripts/e2e/`（可复用），
下载的 PDF、截图、临时文件一律放 `scripts/.cache/verify-M4/`（已被 git 忽略，**不要提交 PDF**）。
不做任何改变 git 状态的操作。应用自己起在 **5181** 端口，测完关掉。可以复用 `scripts/e2e/verify-M3b.mjs` 的 CDP 驱动代码。

用户已同意下载以下公开论文 PDF（来自 arxiv.org）用于测试。

## 一、书签导入真实网页（真实 Chrome，有头或无头均可）

书签的真实流程：在文章页执行 `bookmarkletSource(appUrl)` 生成的代码（`javascript:` 链接里的那段脚本），它会
**新开一个窗口**到 `appUrl#/import`，再用 postMessage 把整页 HTML 发过去。用 CDP 在文章页执行这段脚本即可模拟
用户点书签（等同于点击书签栏）。依次测试下面的页面，先记录每个页面能否访问（国内网络可能打不开，打不开记为
「无法访问」，不算产品缺陷）：

1. https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
2. https://arxiv.org/abs/1706.03762 （论文摘要页）
3. https://www.theguardian.com/ 上任意一篇新闻正文页（自己挑一篇）
4. https://www.bbc.com/news 上任意一篇新闻正文页
5. https://www.chinadaily.com.cn/ 英文版任意一篇新闻正文页
6. https://www.gutenberg.org/ 任意一本书的章节页

每个页面检查并记录：导入是否成功、用时；文章标题是否正确；段落数；**正文是否完整**（和原页面比对开头和结尾两段）；
是否混入导航、广告、评论、版权栏等杂质；小标题、列表、引用是否保留；导入后点正文里的一个词能否弹出释义卡；
滚动阅读后首页「今日目标」的词数是否增加。

## 二、真实论文 PDF

下载这三篇（URL 用 `https://arxiv.org/pdf/<编号>`）：
- `1706.03762` *Attention Is All You Need*（单栏）
- `1512.03385` *Deep Residual Learning for Image Recognition*（双栏）
- `1810.04805` *BERT*（双栏）

用应用的文件导入（模拟拖入或文件选择器 `#import-file`）导入每一篇，记录：导入用时；标题是否正确；
**双栏的阅读顺序是否正确**（左栏读完再读右栏，不能左右交错成一行）；断行连字符是否已合并（例如 "infor-\nmation"
应变成 "information"）；页眉页脚、页码是否已去掉；参考文献是否作为单独一节；公式、表格、图注被处理成什么样
（允许不完美，但要描述清楚）；抽查 3 个段落和原 PDF 对照，正文是否有缺失或重复。

## 三、交付

写 `docs/reports/verify-M4.md`（简体中文）：环境、每个网页和每篇论文的结果表、**发现的问题按严重程度排序**
（每条写复现步骤，并判断是核心层导入解析的问题还是界面的问题）、整体结论。截图链接到 `scripts/.cache/verify-M4/`。
同时跑 `npm run check`、`npm test`、`npm run build`。
