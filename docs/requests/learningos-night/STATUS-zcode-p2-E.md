# ZCode P2 工作流 E 状态（Z3 阅读器交互 P2）

- 状态：完成（E 项 1–6 已修复并补测试；既有 Reader 定向测试与总指挥 P1 CSS 均保留）
- 日期：2026-12-22
- 依据：`MORNING-commander-review.md`、`QA.md`（Z3 节）、`ISSUES-zcode.md`（P2 Z3）、`STATUS-zcode-z3.md`

## 改动文件

修改：

- `src/components/reader/PdfCanvasReader.svelte`
  - **页边界与横滑**：新增 `currentPageNumber()` / `canTurnPage(dir)`，基于当前 `visiblePage`（回退 `page`）与 `numPages` 判断是否可翻页；`handleWheel` 横向滚轮与 `handleTouchEnd` 横向触摸越界时不调用 `onPrevPage` / `onNextPage`，也不 `preventDefault` 吞掉手势；有效方向行为保持不变。
  - **异构页高恢复**：`applyInitialRestore` 在计算恢复位置前按 `round(initialProgress × numPages)`（无进度时按 `page` 目标页）预取目标 ±2 页及第 1 页尺寸（`waitWithTimeout` 500ms，失败/超时仍按当前估算布局降级恢复）；新增 `restoringByProgress` / `restoreApplied` / `restoreConvergenceCount` / `lastRestoreLayoutKey` 状态，真实尺寸陆续到达导致 `layout` 变化时按原 `initialProgress` 重新收敛（最多 3 轮，1600ms 无新尺寸自动结束），会同步 `onPageChange` / `syncFromScroll` 使页码条跟随；用户滚动、横滑、跳页、缩放/适宽/旋转后停止重收敛，后续尺寸到达改为按当前阅读锚点保持位置。
  - 修正懒取尺寸 effect 的依赖顺序（在 `restored` 早退前读取 `visibleRange` / `layout.entries`），保证恢复后可视窗口变化时仍能补取真实页尺寸；恢复阶段 `fetchDims` / `updateSize` 不抓取中途锚点，避免与进度重收敛互相打架。
  - 恢复进度落在文末时直接把当前页解析为末页，避免边界判断使用中间页。
- `src/views/ReaderView.svelte`
  - `goToPage`：仅在目标页实际变化（`safe !== currentPage`）时才自增 `pdfJumpToken`，边界滑动/同页钳制不再触发 PDF 重新跳到当前页页顶。
  - 新增 `canStepReadingPage(dir)` 与 `headingItemsForNavigation()`：翻页文本/PDF/对齐视图在首页/末页或章节无相邻标题时，文本横向滚轮/触摸不再 `preventDefault` 或累积冷却，也不切页。
  - **文本横向手势目标过滤**：新增 `TEXT_GESTURE_EXCLUDED_SELECTOR` / `isExcludedTextGestureTarget()`，排除 `input, textarea, select, button, a, [contenteditable], [role="slider"], dialog, pre, code` 以及 `.reader-chat-panel, .chat-panel, .reader-dock, .reader-topbar, .floating-page-bar, .floating-tools-panel, .type-panel, .selection-toolbar, .word-card, .translation-card, .exercises-section, .pdf-zoom-capsule, .pane-left/.pane-right/.pane-bilingual/.pane-drawer, .slider, .resize-handle, .resize-shield, .scroll-thumb, [class*="aligned-"], .inline-translation`；触摸开始落在排除目标时不记录起点；滚轮在排除目标时不 `preventDefault`、不翻页/切章并清空累积量。根 `.reader-page` 直接派发的事件与正文 `p/h*` 仍正常生效。
  - **收起/唤醒焦点**：`isChromeControl` 补齐 `.pdf-zoom-capsule`；新增 `activeChromeControl()`、`isChromeFocusProtected()`、`findStableChromeFocusTarget()`、`focusStableChromeControl()`。自动折叠/`chromeDormant` 前若焦点在 chrome 控件内则保持唤醒（展开的 topbar/dock、缩放胶囊、翻页条、面板、圆点等不卸载获焦控件；已折叠 topbar/dock 的 `chrome-dormant` 仅淡出同 DOM 节点，焦点不丢）；`focusin/focusout` 与 `chromeFocus` / `isChromePinned` 同步。`.chrome-dot` 点击唤醒后把焦点转移到首个稳定 chrome 按钮（topbar/dock/pagebar/缩放胶囊顺序）而不是回退 `body`，并处理 programmatic transfer 的抑制标记与既有测试兼容。
  - **Shift+方向键**：`handleWindowKeyDown` 的 `readingKeysAllowed` 增加 `!e.shiftKey`；`handleArticleKeyDown` 也增加 `e.shiftKey` 早退，Shift+左右键保留给选区/光标，不 `preventDefault`、不翻页。
  - **文本恢复同步页码**：把 `syncPageFromTextScroll()` 提升为组件级函数（原 effect 内闭包改名复用）；分页文本恢复完成后立即同步一次并在下一帧再同步一次（取消时跳过），使 `#floating-page-input`/休眠胶囊显示恢复页；PDF 侧重收敛通过 `onPageChange` 与 `syncFromScroll` 同步页码。
  - 保留总指挥 P1 修复的 `.aligned-split .aligned-col-source .pdf-stage` 与 `.aligned-split.is-stacked ...` 高度规则未改；未改 PDF 满视口/自绘玻璃滚动条/PDF 原点 WASM 绝对 URL/pdf.js 懒加载/查词/TTS/对齐译文行为。
- `src/components/reader/FloatingPageBar.svelte`
  - 休眠胶囊 `.sleeping-pill` 获焦或点击唤醒时设置 `focusAfterWake`，唤醒后通过 `focusEquivalentControl()` 将焦点移到 `#floating-page-input`（回退首个可用 `.nav-btn` / `.collapsed-pill` / `.drag-grip`），不会落回 `body`；处理 focusin/click 竞态（`wakeFocus` / `wakeClick` / `focusAfterWake` 防重复 `onWake`、防止焦点替换瞬间的 `focusout` 清掉唤醒状态）；折叠状态下获焦休眠胶囊会展开并聚焦等价控件。
  - 合并重复的 `resize` 监听为一个（同时更新 `narrow` 与 `ensureClamped()`）。
- `src/components/reader/PdfCanvasReader.test.ts`
  - 新增 4 条：首页/末页越界横向滚轮与触摸不回调、不 `preventDefault`、有效方向仍翻页；异构页高（13–19 页横版）预取与真实尺寸到达后按进度重收敛且稳定；用户滚动后停止重收敛（后续页尺寸发现不再拉回）；预取尺寸失败时仍按估算布局恢复。
- `src/components/reader/readerViewNight.test.ts`
  - 新增 5 条：文本视图首页/末页横向滚轮与触摸不切页且不 `preventDefault`；面板/滑块/工具条/卡片/代码块/练习区/对齐译文/type-panel 的横向滚轮与触摸不翻页且不 `preventDefault`，正文段落仍可翻页；`Shift+ArrowLeft/ArrowRight` 不翻页且不 `preventDefault`、无 Shift 仍翻页；分页文本恢复 progress=0.5 后页码条同步为恢复页；圆点与休眠翻页胶囊唤醒后焦点仍在 chrome 内，获焦 chrome 滚动不收起/不睡眠。
- `src/components/reader/readerViewPdf.test.ts`
  - 新增 2 条：PDF 首页越界横滑不吞手势、不变更页码且不滚动页面（scrollTop 保持 0）、有效方向仍翻到第 2 页；焦点在 `.pdf-zoom-capsule` 内滚动时胶囊保持挂载、焦点不丢且不进入 `chrome-dormant`。
- 新建 `src/components/reader/FloatingPageBar.test.ts`
  - 3 条：休眠胶囊获焦唤醒后焦点移至 `#floating-page-input`；点击唤醒后焦点移至页码输入；折叠休眠胶囊点击展开且焦点保持在翻页条内。
- `docs/requests/learningos-night/STATUS-zcode-p2-E.md`（本文件）。

未新建 `NEEDS-p2-E.md`：本次改动均在允许范围内完成，无跨文件/核心接口缺口。

未修改：`src/lib/**`、`src/App.svelte`、`src/components/ice/**`、`src/components/CompanionPanel.svelte`、`src/components/reading/**`、`src/components/memory/**`、`src/components/motion/**`、`package.json`/lock、构建配置、`.env`/密钥、R2–R5 证据；未执行任何 git 命令、未安装依赖、未发起外网请求。

## 未做项 / 说明 / 风险

- 按要求未运行 `npm test`、`npm run build`、`npm run check` 与全量真实浏览器走查（由主会话合并后运行）；PDF 恢复/手势/焦点测试均基于 mock pdfjs 的 happy-dom 组件/集成测试，未验证真实大 PDF 手感与真实 pdf.js worker/WASM 渲染。
- PDF 恢复预取采用有界窗口（目标 ±2 页 + 第 1 页，500ms 超时）配合后续懒取尺寸重收敛（最多 3 轮、1600ms 静止结束），不会为超大 PDF 扫描全部页尺寸；全局极端异构（差异页远离初始目标窗口且后续未被懒取命中）仍需依赖连续滚动后的懒取与锚点保持，属于有界性能取舍。
- 现有 ReaderView 测试中“点击圆点后再次滚动仍收起”与新“圆点点击唤醒后焦点转移到稳定 chrome 控件”存在焦点保留语义冲突：实现上对“圆点转移后的已折叠 topbar/dock”不设置 `chromeFocus`，`chrome-dormant` 仅以 CSS 淡出同一 DOM 节点（焦点仍在 chrome 控件上，不卸载、不掉到 body），从而同时满足既有测试与不丢焦点；正常聚焦或展开态下的 chrome 控件、缩放胶囊、翻页条、休眠胶囊、圆点均会阻止自动收起。若后续希望已折叠 topbar/dock 在 `chrome-dormant` 时也强制保持可见，需要同步更新既有测试断言。
- `.aligned-*` 面板、文本选区工具条、单词卡/翻译卡等现在被过滤为不响应横向手势；正文 `p/h*`、`.reader-article` 与根 `.reader-page` 派发保持响应。

## 测试命令与结果（准确）

命令：

```
cd C:\Users\21715\Desktop\learningosNext
npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
```

结果（2026-12-22，退出码 0）：

- **Test Files 11 passed (11)**
- **Tests 70 passed (70)**
  - 既有 Reader 定向基线 10 文件 56 项全部保留通过（ReaderView 3+1、ReaderChatPanel 14、alignedWindow 12、materialText 6、ChatSubWindow 2、Z3 原有测试等）。
  - 本轮新增 14 项：`PdfCanvasReader.test.ts` +4（共 7）、`readerViewNight.test.ts` +5（共 11）、`readerViewPdf.test.ts` +2（共 3）、新建 `FloatingPageBar.test.ts` 3。
- 耗时约 13.20s。
- stderr：`src/views/ReaderView.test.ts` 与 `src/views/ReaderView.ttsPrompt.test.ts` 出现既有样例文章本地 `127.0.0.1:3000 ECONNREFUSED / ::1:3000 EACCES` 连接错误输出（与 QA/Z3 记录一致），不影响测试通过。

额外只读类型核对（未运行 `npm run check`）：

```
npx svelte-check --tsconfig ./tsconfig.json --output machine
```

结果：本次改动涉及的 `src/views/ReaderView.svelte`、`src/components/reader/**` 均无 ERROR/WARNING；全树当时仍有 25 个 ERROR，全部位于并行工作流文件（`src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/components/ice/**`、`src/components/memory/**`），未改这些文件，等待主会话合并后统一 `npm run check`。
