# 阅读 PPT/截图型 PDF 时边读边问看不到当前页 — 修复记录

日期：2026-12-24
角色：Claude（UI + 协调），涉及 `src/lib/chat-store.ts` 跨模块改动

## 问题与根因

用户在阅读《概率论·录播课件（结课版）》第 396 页时，边读边问回答看不到题目，只说文本层里只有目录，要求用户贴题干或上传截图。

根因有三处叠加：

1. 该资料是每页截图的 PDF，`materialPages` 中当前页 `text` / `blocks` 为空。
2. `readerContext` 只把有文字块的页面放进 `pages`；当前页为空时 `pages` 为空，系统提示退化为检索片段，而检索片段命中的是目录页文字，模型因此以为资料只有目录。
3. `ReaderChatPanel` 发送消息时没有附带当前页图片，虽然 `sendChatMessageStream` 已支持 `attachments` 中转图片（`dataUrl` 不持久化进聊天记录）。

## 修复内容

### 1. 新增当前页图片渲染 helper

文件：`src/components/reader/readerPageImage.ts`

- 当前页文字层（`text` 与 `blocks` 合并去空白）少于 120 字时判定为图片型页面。
- 通过 `getArticleBlob` 取原材料 PDF，懒加载 `pdfjs-dist` 与 worker，使用与 `PdfCanvasReader` 相同的 cMap / standard fonts / wasm 配置，将当前页渲染为白底 JPEG（最长边 1600，质量 0.84，15 秒超时）。
- 内存 LRU 缓存最近 6 页，图片只作为临时 `ChatAttachment`（`dataUrl`）发送，不写入 IndexedDB / 聊天消息。
- 非 PDF 或没有原文件的资料返回 `needed: false`，不影响普通文本/网页资料；PDF 渲染失败返回 `needed: true, attachment: null` 交给界面提示。

### 2. 边读边问自动附带当前页图片

文件：`src/components/reader/ReaderChatPanel.svelte`

- 仅在「结合材料」模式下、当前文章为 PDF 且当前页需要图片时，发送前自动渲染并附带 `attachments: [当前页截图]`。
- 输入框上方增加轻量状态提示：「本页是图片课件，提问时会自动附带第 N 页截图」；若渲染失败则提示「没能读取页面图片，回答可能不完整」，不假装已读到。
- 失败重试/重新发送仍会重新计算当前页图片；发送期间可中止。

### 3. 提示词明确当前页图片优先

文件：`src/lib/chat-store.ts`

- 当本轮带有图片附件且处于材料伴读模式时，系统提示明确写明：当前页图片附在用户消息中，应以图片中的题干、公式、图表为准，不因文字层为空而声称看不到当前页，不用目录/其他页片段替代当前页；其他页检索片段标注为「仅作补充，不是当前页」。
- Ice 路径下模型不支持图片时补充中文错误提示，引导切换支持视觉的模型。

### 4. 回归测试

- `src/components/reader/readerPageImage.test.ts`：文字页不渲染、图片页渲染与缓存、非 PDF 跳过、渲染失败状态。
- `src/components/reader/ReaderChatPanel.test.ts`：图片型当前页发送带 `attachments`、文字页不带、渲染失败显示警告。
- `src/lib/chat-v1.test.ts`：系统提示包含当前页图片优先说明，图片以 `image_url` 发送且不持久化 base64。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run check` | 通过：0 errors，0 warnings |
| `node scripts/dev.mjs test src/components/reader/readerPageImage.test.ts src/components/reader/ReaderChatPanel.test.ts src/lib/chat-v1.test.ts` | 通过：3 文件 / 26 项 |
| `npm test` | 通过：271 文件 / 2342 项 |
| `npm run build` | 通过（仅既有 chunk 体积提示） |
| 浏览器预览实测真实 PDF 渲染 | `renderPdfPageDataUrl` 渲染示例 PDF 第 1 页成功：约 468ms，JPEG dataURL 149,651 字节 |
| 浏览器预览实测图片型文章 | 用空文字层 + 示例 PDF blob 建临时文章并打开阅读页：界面正常显示「本页是图片课件，提问时会自动附带第 1 页截图」，PDF 画布与边读边问面板正常；helper 对该文章第 2 页返回 `needed: true`、220ms、JPEG 127,367 字符。临时文章已清理。 |

## 未验证 / 边界

- 没有用用户真实 AI 服务商发起带图请求，避免消耗额度；当前选用的模型需要支持视觉输入，否则会显示「模型未能处理图片…」的中文提示。
- 未打包；Dev 桌面窗口保持运行，热更新后可直接重试第 396 页。
- 纯图片的 `.pptx` 原文件仍不在本次范围（导入时只存文字块，不存原二进制）；本次覆盖的是带原 PDF 的课件/扫描 PDF。
- 文字层少于 120 字的普通 PDF 页也会附带图片，可能比纯文本多消耗少量视觉 token。

---

## 后续更新：按页 OCR 缓存（2026-12-24）

用户确认在直接附图的基础上接入按页 OCR 缓存：首次询问图片型页面时识别一次并保存，后续直接走文本，回复更快更省 token。

### 改动

- `src/lib/types.ts`：`MaterialPage` 增加可选 `ocr?: boolean` 标记。
- `src/lib/articles.ts` / `src/lib/index.ts`：新增 `saveArticlePageOcr(articleId, page, text)`，将识别文本写入 `materialPages` 并保留 `text`（按段落检索），不清空其他页；`contract.test.ts` 登记新导出。
- `src/components/reader/readerPageImage.ts`：抽出 `readerPageAttachment`（纯渲染与 LRU 缓存）、导出 `materialPageText`；OCR 缓存页不再被判定为待附图页。
- `src/components/reader/readerPageOcr.ts`（新增）：`prepareReaderPageContext(articleId, page, question, options)`
  - 页面已有可用文本或 OCR 缓存：直接走文本，不渲染、不调 OCR。
  - 图片型页面首次提问：渲染当前页（复用缓存）→ 用 `recognizeImageText`（强模型）识别文字 → `saveArticlePageOcr` 落库缓存 → 后续复用。
  - 复杂页/兜底：问题涉及图、图表、曲线、坐标、几何等视觉内容，OCR 文本过短（< 80 字）或包含多个 `[?]` 不确定标记时，同时附上当前页图片；OCR 失败或不可用时回退到直接附图，并提示用户，不写入假缓存。
  - 支持中途取消；识别失败不缓存。
- `src/components/reader/ReaderChatPanel.svelte`：发送前调用上述流程；提示文案改为「本页是图片课件，首次提问会自动识别文字并缓存，之后回答更快」，识别成功后将提示收起；失败/降级保留明确警告。
- 测试：新增 `readerPageOcr.test.ts`（8 项）；扩展 `readerPageImage.test.ts`、`ReaderChatPanel.test.ts`、`chat-v1.test.ts`（OCR 缓存页作为当前页进入系统提示）。

### 验证结果

| 检查 | 结果 |
|---|---|
| `npm run check` | 通过：0 errors，0 warnings（1742 文件） |
| `node scripts/dev.mjs test src/components/reader/readerPageOcr.test.ts src/components/reader/readerPageImage.test.ts src/components/reader/ReaderChatPanel.test.ts src/lib/chat-v1.test.ts src/lib/contract.test.ts` | 通过：5 文件 / 543 项 |
| `npm test` | 通过：272 文件 / 2353 项 |
| `npm run build` | 通过（仅既有 chunk 体积提示） |
| 浏览器预览端到端（真实 PDF + 真实 IndexedDB） | 建空文字层临时文章，`prepareReaderPageContext` 首次：真实 pdf.js 渲染 + 注入 OCR 文本 → 保存 `ocr: true`、`text` 162 字，约 413ms；二次同页：`ocrCached: true`、0ms、未再渲染/识别；视觉问题「图中曲线」：用缓存图直接附 attachment（149,651 字符），OCR 仍只调用 1 次。临时文章已清理。 |

### 边界与风险

- OCR 使用现有 `recognizeImageText`，走用户配置的强模型；强模型不可用或识别失败时自动退回直接附图，不破坏原有可用性。
- 首次提问会多一次 OCR 请求，因此首问比直接附图略慢；后续同页问答直接使用缓存文本。
- OCR 文本写入 `materialPages` 后，重新进入阅读器文本视图/检索也会看到该页文本；当前已打开的阅读器文本视图不会实时刷新，PDF 原始视图不受影响。
- 复杂页/视觉问题仍会附图片，需要聊天模型支持视觉；普通已缓存页可用纯文本模型回答。
- 仍不覆盖纯图片 `.pptx`（无原 PDF 二进制）。

---

## 后续更新：选中材料文字自动固定为引用原文并精简上下文（2026-12-24）

用户要求不增加选区工具栏按钮，保留现有工具栏，仅优化“选中材料文字后直接提问”的体验：选中即固定为「引用原文」条，不随选区消失，可移除；发送时只带选中文本、页码和少量上下文，避免整页重复。

### 改动

- `src/components/reader/readerSelection.ts`（新增）：`MaterialSelectionQuote` 类型与 `materialSelectionKey`，为每次选区生成独立 id，避免取消一次后同文本选区无法再次引用。
- `src/views/ReaderView.svelte`：
  - 在文本/HTML/PDF 文字层选区有效时自动固定选区（文本、页码、块索引、所在段上下文），选区消失后引用条保留；重复同选区不重复生成。
  - 切换文章时清空引用；将引用与清空回调传给桌面和窄屏两处 `ReaderChatPanel`。
  - 选区工具栏按钮保持不变，未新增「问 AI」。
- `src/components/reader/ReaderChatPanel.svelte`：
  - 输入框上方显示「引用原文 · 第 N 页」条（可点 × 或 `aria-label="取消引用原文"` 移除），与「引用回答」条可同时存在。
  - 发送时优先使用固定引用的选区与页码（即使当前阅读页已变化）；将选中文本传给 `prepareReaderPageContext`，OCR/视觉兜底同时参考问题与选中文本。
  - 发送上下文包含 `selection` 和 `selectionContext`；发送成功后清理引用条，失败或取消保留以便重试；用户主动取消后不再回退发送旧的工具栏选区。
  - Ice 页面上下文优先使用固定选区的页码与文本。
- `src/lib/types.ts`：`AiContextHint` 增加可选 `selectionContext`（additive）。
- `src/lib/chat-store.ts`：
  - `readerContext` 在存在选区时走专用分支：只输出用户选中的原文 + 附近少量前后文（总预算约 600 字，优先用阅读器传入的段落上下文定位），不再输出整页全文、目录或其他页检索片段。
  - 系统提示新增选区焦点指令：围绕选中原文回答，附近前后文仅辅助理解，不用整页/目录/其他页替代；选区模式不下发“其他页检索片段”。
  - 材料伴读已由 reader 接管选区上下文时，`environment()` 不再重复追加整段「选中内容」，减少重复 token。
- `src/components/reader/readerPageOcr.ts`：`ReaderPageContextOptions.selection`；视觉问题判断合并问题与选中文本，命中图片/图表/曲线等仍自动附当前页截图。

### 回归测试

- `src/components/reader/readerPageOcr.test.ts`：选中文本含视觉线索时，即使 OCR 页有长文本缓存也附页面图片。
- `src/components/reader/ReaderChatPanel.test.ts`：引用条显示页码与文本、发送带选区页码/上下文并触发清理；取消后关闭引用条且不发送选区；即使旧 `selection` prop 仍在也不回退。
- `src/components/reader/readerViewHtml.test.ts`：真实 HTML 阅读页选字后自动出现「引用原文」条，且工具栏不存在「问 AI」按钮。
- `src/lib/chat-v1.test.ts`：选区上下文只含选中原文与约 600 字附近上下文，远页/其他页/整页全文不得进入提示；系统提示强调选区焦点；`environment()` 不重复选中内容。

### 验证结果

| 检查 | 结果 |
|---|---|
| `npm run check` | 通过：0 errors，0 warnings（1743 文件） |
| `node scripts/dev.mjs test src/lib/chat-v1.test.ts src/components/reader/readerPageOcr.test.ts src/components/reader/ReaderChatPanel.test.ts src/components/reader/readerViewHtml.test.ts` | 通过：4 文件 / 41 项 |
| `npm test` | 通过：272 文件 / 2358 项（全量首次运行出现一次 `today-first-run` 并发超时，单跑及无预览服务重跑均通过） |
| `npm run build` | 通过（仅既有 chunk 体积提示） |
| 浏览器预览实测 | 隔离预览导入临时 HTML 文章并打开阅读页/问答：选中文字后工具栏仍为原 6 项（无「问 AI」），输入框上方立即出现「引用原文 Entropy always increases」；取消选区后引用条仍保留；点击取消引用后引用条消失。临时文章仅保留在隔离预览数据中。 |

### 边界与风险

- 纯图片 PDF/OCR 缓存页仍不能在画布上拖选文字；自动引用仅适用于本身可选中文字的材料（文本、HTML、Markdown、带文字层 PDF）。图片型页面仍走 OCR 缓存 + 必要时附当前页截图。
- 引用文本上限 8000 字，原始段落上下文上限 4000 字，进入提示词时再裁剪到约 600 字；超长选区的回答焦点仍以完整选中文本为主。
- 未使用真实 AI 服务商在浏览器中发送验证（避免消耗额度）；发送参数与提示词由单元测试覆盖。

---

## 后续修复：重排版/公式选区不出现引用原文（2026-12-24）

用户截图反馈：在含积分公式的“重排版”材料中拖选整道题后，右侧边读边问已打开但输入框上方没有「引用原文」条。

### 根因

1. **Markdown 阅读视图没有绑定正文选区容器**：`ReaderView.svelte` 的 Markdown 分支只渲染了 `<div class="markdown-body">`，没有 `bind:this={articleEl}`，`getValidSelection()` 因 `articleEl` 为空始终返回 `null`；同时该分支也缺少正文选区/查词事件绑定。
2. **公式选区被单词过滤误判**：原生 MathML 的 `window.getSelection().toString()` 会把字母返回成数学斜体码点（如 `𝑥`、`𝐿`、`𝑎`），旧的 `countWords()` 只认 `[A-Za-z]`，加上纯中文字符串也返回 0，导致整道中文公式题被当成“空/单词选区”直接忽略。
3. **公式选区与上下文匹配不一致**：选区文本来自渲染后的 MathML，而原块上下文是 LaTeX 源码（`\int_L ...`），且 Markdown 节点没有 `data-block-index`，无法截取少量上下文。

### 修复

- `src/components/reader/readerSelection.ts`：
  - 新增 `selectionTextFromRange`：从 DOM Range 片段提取干净选区文本（块级边界换行、去掉 MathML 换行、NFKC 归一化数学斜体码点）。
  - 新增 `hasSelectableText`：对 NFKC 归一化后的文本分别统计英文词和中文字符，合计 > 1 才算有效选区，仍保留单词点查行为。
  - 新增 `normalizeSelectionText` 供 PDF 选区文本清理。
- `src/views/ReaderView.svelte`：
  - Markdown 视图改为可交互 `<article bind:this={articleEl} class="markdown-body">`，补齐选区、查词和键盘事件绑定。
  - `getValidSelection()` 改用 `selectionTextFromRange` + `hasSelectableText`。
  - `handlePdfTextSelect()` 改用 `normalizeSelectionText` + `hasSelectableText`，避免 PDF 数学斜体码点被误拒。
  - 上下文提取：公式块优先使用渲染后的 DOM 文本；Markdown/HTML 没有 `data-block-index` 时取最近段落/列表项/单元格文本。
- `src/lib/chat-store.ts`：选区定位归一化加入 NFKC，数学斜体选区可匹配普通英文字母的 DOM 上下文。

### 回归测试与验证

- `src/components/reader/readerSelection.test.ts`（新增）：中文整句与 MathML 斜体公式选区通过、单词/单字拒绝、选区文本清理。
- `src/components/reader/readerViewHtml.test.ts`：渲染 Markdown 积分公式题并拖选整句，出现选区工具栏与「引用原文」条，引用文本干净且不含标题。
- `src/lib/chat-v1.test.ts`：数学斜体选区（`𝑥+𝑦`）可匹配普通字母上下文并进入附近少量上下文。
- 浏览器预览实测真实 Chromium 选中 Markdown 积分公式题：工具栏出现，输入框上方出现「引用原文 … ∫ L(x+y) 2ds …」且可正常移除。
- `npm run check`：0 errors，0 warnings（1744 文件）。
- 相关测试：5 文件 / 46 项通过。
- `npm test`：全量通过 273 文件 / 2363 项（中途出现过无关 `TodayView`、`data-service` 并发/网络偶发失败，单跑及最终全量重跑均通过）。
- `npm run build`：通过（仅既有 chunk 体积提示）。

---

## 后续优化：选区提问不再先触发 Ice 检索工具（2026-12-24）

用户反馈选中文字后边读边问里的 Ice 仍会先“检索文字/读取资料”再回答。

### 根因

- 边读边问的所有消息都走 Ice agent 工具循环（`params.ice`），默认工具清单包含 `ice.current_context`、`library.read_article`、`library.search_articles`、`notes.search`、`files.read/search` 等检索/读取能力，且系统提示鼓励“优先使用原生工具”。即使选区原文、页码和少量上下文已经放进提示词和页面上下文，模型仍容易先调用工具重复查资料。

### 修复

- `src/lib/ice/turn.ts`：在绑定的阅读会话且 `context.selection` 存在时进入“选区直接回答”模式：
  - Ice 系统提示追加明确指令：选中原文与附近上下文已完整提供，直接围绕选区作答，不要先检索文字、搜索资料、读取整篇资料或重复读取当前页面。
  - 本轮屏蔽重复检索能力（`ice.current_context`、`ice.current_input`、`library.read_article/search_articles/list_articles`、`notes.search/get`、`memory.search`、`files.search/read/read_many`、`courses.list_materials/get_overview/list_lessons`）；保留保存、写入、导航、界面操作等主动能力。
  - `ice.search_capabilities` 也不能再把被屏蔽能力重新加载回来。
- `src/lib/ice/runtime.ts`：新增 `blockCapabilities`，从 native / 兼容调用工具列表中移除被屏蔽能力，并在 dispatch 层兜底拒绝；非选区普通 Ice 会话不受影响。

### 回归测试与验证

- `src/lib/chat-v1.test.ts`：新增选区 Ice 请求检查：不发 `ice.current_context`、`library.read_article`、`library.search_articles`、`notes.search` 等检索工具，保留 `notes.create`，系统提示包含“【选区直接回答】”和选中原文，直接保存回答。
- `src/lib/ice/runtime.test.ts`：既有 44 项全部通过，普通 Ice 路径工具与行为未回归。
- 浏览器预览实测：选中 Markdown 积分公式题后在输入框提问，拦截真实请求确认只发出 1 次模型请求、工具列表不含检索/读取能力、系统提示包含直接回答指令，界面直接显示回答。
- `npm run check`：0 errors，0 warnings（1744 文件）。
- 相关测试：6 文件 / 91 项通过。
- `npm test`：272/273 文件、2363/2364 项通过；唯一失败为无关的 `today-first-run.test.ts` / `TodayView` 在满载并发下 1 秒等待偶发超时，单独运行通过，本机全量重跑多次该偶发超时在其他用例上出现，未涉及本次改动范围。
- `npm run build`：通过（仅既有 chunk 体积提示）。

## PPT（PPTX 重排版）选区与页码补充（2026-12-24）

用户说明反馈场景为 PPT 阅读。PPTX 导入后由 `ooxml.parsePptx` 生成按页 Markdown（`---` 分隔各页），在阅读器中以“重排版”视图展示，因此选区引用、公式/MathML 清理与 Ice 选区直接回答均覆盖该场景。

### 补充改动

- `src/views/ReaderView.svelte`：在 Markdown/HTML 视图（`pageCount > 1`）中，根据选区起点之前 `<hr>`（PPT 各页的 `---` 分隔）的数量推断幻灯片页码：`page = Math.min(Math.max(1, before + 1), pageCount)`。选中的文字发送时引用条显示「引用原文 · 第 N 页」，并作为 `currentPage` / 页面上下文传给边读边问。
- `src/components/reader/readerViewHtml.test.ts`：新增 PPT 两页 Markdown 测试，导入后设置 `pageCount = 2`，选中第二页公式题，断言出现 `.material-quote` 并包含「引用原文 · 第 2 页」。

### 验证

- 相关测试：6 个测试文件、92 项通过（含新增 PPT 页码测试与 `readerViewHtml` 原有 7 项）。
- `npm run check`：0 errors，0 warnings（1744 文件）。
- 浏览器隔离预览实测：两页 PPT 重排版中选中第二页公式题，引用条显示「引用原文 · 第 2 页」，发送请求系统提示包含选区直接回答指令、工具列表不含重复检索能力，界面直接给出回答。
- `npm run build`：通过（仅既有 chunk 体积提示）。
- 说明：全量 `npm test` 未在本次补充后重跑；此前同日全量结果见上节，唯一失败为无关 `TodayView` 并发超时（单跑通过）。
