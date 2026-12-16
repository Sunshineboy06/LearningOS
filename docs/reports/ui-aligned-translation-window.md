# ui-aligned-translation-window

## 改动
- `src/components/reader/alignedInline.ts`
  - 新增 `alignedWindowPages(records, center, radius=2)`：返回当前阅读页前后各 2 页内仍为 `pending` 的页码（由近到远），已译页与失败页不计入，避免重复请求。
  - 新增 `normalizeAlignedTranslation()`：把模型返回的单换行段落规整为段落分隔，保留标题/列表分行。
  - 新增 `buildAlignedPairs()`：统一按段落配对原文与译文；单页翻译结果在保存前即做规整。
  - `retranslateInlineAlignedPage` 新增 `force` 选项（默认 `true`，窗口任务传 `false` 以复用本地缓存）。
- `src/views/ReaderView.svelte`
  - 对齐译文改为滑动窗口调度：进入对齐视图/开启译文时一次性翻译当前页及前后各 2 页；翻页只补充新进入窗口的页，已译页直接读取 `alignedPages`，来回翻动不重复请求。
  - 窗口翻译复用缓存（`force: false`）；用户点「暂停」后窗口不再自启动；「继续补译剩余」仍是全文补译的显式入口。
  - 对齐视图右栏译文改为逐段「原文 + 译文」配对排版，不再是一整块 Markdown；翻页/重译进度文案区分窗口与全文两种模式。
- `src/components/reader/BilingualPane.svelte`
  - 精译面板正文改为逐段配对渲染（每段先小字原文、后译文），单换行译文不再挤成一整段。
  - 后台预译从「下一页」扩展为「后两页」，并按 `文章+scope+方向+服务商` 记录已请求范围，来回翻页不会重复翻译。

## 未做
- 未改 `src/lib/**`（契约、`bilingual.ts` 提示词与缓存键）。译文分行不足的根因在模型输出，这里在 UI 层做规整与配对。
- 失败页不自动重试，仍需用户点「重试本页」。

## 验证
- `npm run check`：0 errors, 0 warnings
- `npm test`：39 files / 431 tests passed（新增 `src/components/reader/alignedWindow.test.ts` 12 项）
- `npm run build`：成功
- 浏览器实测（第 1、2 页注入本地译文）：右侧译文按段落与原文一一对齐显示；来回翻页期间 AI 请求数为 0。
