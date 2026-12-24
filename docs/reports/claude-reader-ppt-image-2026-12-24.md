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
