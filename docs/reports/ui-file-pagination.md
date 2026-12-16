# ui-file-pagination

## 改动
- `src/components/reader/PdfCanvasReader.svelte`
  - 切页时重置视口滚动到左上角（缩放仍保留位置锚点），修复翻页后停留在旧滚动位置的问题。
  - 滚轮在页底继续向下 / 页顶继续向上时自动翻到下一页 / 上一页（累积阈值 + 550ms 冷却，避免触控板连续翻页）。
  - 底部提示补充 `← → / PgUp PgDn` 翻页快捷键。
  - 新增 `onPrevPage` / `onNextPage` 回调。
- `src/views/ReaderView.svelte`
  - 原版 PDF 视图中：`←` / `→` 直接上一页/下一页；`PgUp` / `PgDn` / `↑` / `↓` 先滚动当前页，到页顶/页底再翻页；输入框/词卡/译文卡/悬浮面板打开时不触发。
  - 两处 PdfCanvasReader（原版 PDF 与对齐双栏）均接入翻页回调。
  - `.reader-block` 增加 `scroll-margin-top: 76px`，上传文件在文本/对齐视图按页跳转时不再被吸顶栏遮挡。

## 验证
- `npm run check`：0 errors, 0 warnings
- `npm test`：38 files / 419 tests passed
- `npm run build`：成功
- 浏览器实测对照 PDF：滚轮在页底切到第 2 页且 `scrollTop` 复位为 0；`ArrowRight` / `ArrowLeft` 正常切页。
