# ui-pdf-blank-fix

## 问题
导入的 PDF（扫描版/含 JPEG2000 图片页，例如 162 页 MIT 教材）在阅读页显示白屏：页码和缩放正常，但画布始终空白。

## 根因
- `PdfCanvasReader.svelte` 调用 `pdfjs.getDocument` 时写了 `useWasm: false`，pdf.js 5.7 无法解码 JPEG2000（JPX）图片页，渲染任务一直挂起，画布保持初始 300×150 空白。
- `public/pdfjs/` 下缺少 `wasm/`、`cmaps/`、`standard_fonts/` 资源；且相对路径在 worker fetch 模式下会相对 worker 脚本地址解析，导致 404。

## 修复
- `src/components/reader/PdfCanvasReader.svelte`：移除 `useWasm: false`，传入绝对地址的 `wasmUrl`、`cMapUrl`、`standardFontDataUrl`（基于 `document.baseURI` 的 `./pdfjs/...` 资源）。
- `public/pdfjs/`：从 `node_modules/pdfjs-dist` 拷贝 `wasm/`、`cmaps/`、`standard_fonts/` 静态资源（约 3.2 MB，按需加载，不进首屏 JS）。

## 验证
- 使用用户导入的 162 页 PDF 在 `localhost:5180` 实际打开阅读页：第 1 页封面与第 2 页正文均正常渲染，翻页和缩放正常。
- `npm run check`：0 errors, 0 warnings
- `npm test`：38 files / 418 tests passed
- `npm run build`：成功

## 未做
- 未改 `src/lib/import/pdf.ts`（核心侧文本提取逻辑）；阅读原版 PDF 已不再依赖其图片解码路径。
- 未改导入契约。

## 后续调整（阅读空间与清晰度）
- `ReaderView.svelte`：原版 PDF 视图（`.reader-column.is-pdf-view`）不再受 922px 正文最大宽度限制，铺满可用宽度；PDF 舞台高度改为 `calc(100dvh - 82px)`（移动端 `- 78px`），充分使用窗口高度。
- `PdfCanvasReader.svelte`：画布渲染像素比至少 1.5 倍（`max(devicePixelRatio, 1.5)`，封顶 2.5），1x 屏幕上的文字和扫描页更清晰；`clampScale` 改为向下取整并给视口加 `scrollbar-gutter: stable`，避免 fit-width 时出现横向滚动条；视口底部预留 92px，避免悬浮工具栏遮挡最后几行。
- 验证结果：`npm run check` 0 错误 0 警告；`npm test` 418 项通过；`npm run build` 成功；实测 1280×720 下 PDF 舞台约 1231×636（此前约 922×520）。

