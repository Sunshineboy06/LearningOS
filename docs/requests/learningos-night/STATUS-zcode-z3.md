# STATUS Z3 — 阅读器连续滚动、方向语义与紧凑悬浮工具条

- 日期：2026-12-22
- 状态：完成（定向验证通过；真实浏览器大 PDF 手感留待早晨抽查）
- 归属文件（全部在 Z3 允许范围内）：
  - `src/views/ReaderView.svelte`（修改）
  - `src/components/reader/PdfCanvasReader.svelte`（重写为连续滚动 + 虚拟化）
  - `src/components/reader/PdfPageCanvas.svelte`（新增：单页画布/TextLayer 懒渲染子组件）
  - `src/components/reader/FloatingPageBar.svelte`（修改：休眠紧凑胶囊、唤醒、窄屏定位/触摸目标）
  - `src/components/reader/ReaderProgress.svelte`（新增：包装 Z8 `ScrollProgress`）
  - `src/components/reader/readerScroll.ts`（新增：连续 PDF 布局/虚拟化窗口/同步/手势/按键纯逻辑）
  - `src/components/reader/readerScroll.test.ts`（新增：8 tests）
  - `src/components/reader/PdfCanvasReader.test.ts`（新增：mock pdfjs，3 tests）
  - `src/components/reader/readerViewNight.test.ts`（新增：happy-dom + Svelte 5，6 tests）
  - `src/components/reader/readerViewPdf.test.ts`（新增：ReaderView + mock pdfjs 集成，1 test）
- 未改动：`src/lib/**`、`src/components/motion/**`（只导入 Z8 `ScrollProgress`）、其他视图/组件、样式令牌、`package.json`/lock、发布配置。无 Git 操作、无安装依赖、无外网访问、未读取密钥/账户。未写 `NEEDS-z3.md`（无 core 接口缺口）。

## 测试命令与准确结果（最终）

- `npx vitest run src/components/reader/readerScroll.test.ts --maxWorkers=1 --minWorkers=1`
  → 1 file / 8 tests passed
- `npx vitest run src/components/reader/PdfCanvasReader.test.ts --maxWorkers=1 --minWorkers=1`
  → 1 file / 3 tests passed（mock pdfjs：30 页布局仅挂载可见窗口 + overscan；保存进度/页码恢复；纵向滚动同步页码/进度；横向触控板/触摸切页；纵向滚轮不翻页；画布像素比 ≥1.5x）
- `npx vitest run src/components/reader/readerViewNight.test.ts --maxWorkers=1 --minWorkers=1`
  → 1 file / 6 tests passed（左右键换页、上下键只滚动不换页；横向滚轮/触摸换页且纵向滚轮不劫持；文本恢复原位置 + 顶部进度条 aria 同步；分页文本滚动同步页码；滚动后 chrome 休眠/点击/键盘聚焦/边缘指针唤醒；翻页条休眠紧凑 + 悬停唤醒）
- `npx vitest run src/components/reader/readerViewPdf.test.ts --maxWorkers=1 --minWorkers=1`
  → 1 file / 1 test passed（ReaderView 打开 PDF：恢复 50% 进度并把页码同步到翻页条；左右键通过 jumpToken 跳页；上下键只滚动 PDF viewport；纵向滚轮不翻页）
- `npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1`
  → 10 files / 56 tests passed（含既有 ReaderView 3+1、ReaderChatPanel 14、alignedWindow 12、materialText 6、ChatSubWindow 2 与全部新增测试）
- `npx svelte-check --tsconfig ./tsconfig.json --output machine`
  → COMPLETED 1621 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS（最终运行；过程中 Z2 的 `src/components/ice/host/pageContext.ts` 曾短暂报错，随后已由 Z2 修复，现全工作树 0 错 0 警）
- 按夜间计划未跑全量 `npm test` / `npm run build` / 浏览器走查。

## 已实现要点

1. **PDF 连续滚动与懒渲染/虚拟化**
   - `PdfCanvasReader` 改为纵向连续多页：`pages` 均有确定性布局高度（`computePdfLayout`），仅挂载视口窗口 ±1 页的 `PdfPageCanvas`，其余由上下 spacer 撑起精确滚动高度；页面尺寸只为视口附近 ±2 页懒取，大 PDF 的 DOM/画布/文本层数量有界，离屏画布随组件卸载释放。
   - 保留原版 PDF 满视口约束：不改 922px 正文栏逻辑、PDF 下 `showExercises` 仍为 false、`.reader-column.is-pdf-view` 满宽；画布 `dpr = clamp(devicePixelRatio,1.5,2.5)`；保留自绘玻璃滚动条（垂直/水平拖动、悬浮显示、自动隐藏）；`public/pdfjs` 绝对 URL（`cmaps/`、`standard_fonts/`、`wasm/`）保留；pdf.js 仍懒加载。
   - 缩放/旋转/容器 resize/异步页面尺寸到达时按阅读线锚点恢复滚动位置；页面跳转与 `fit-width` 不产生横向滚动。
2. **方向语义**
   - PDF：纵向滚轮/触控板纵向/触摸纵向/上下方向键/PageUp/PageDown 只滚动阅读位置，页面边界不再触发翻页（删除旧版滚轮与方向键边界翻页）；左右方向键、左右滑动（触摸横滑 + 触控板水平滚轮）、上一页/下一页按钮、页码输入才换页；连续模式按页顶留白语义定位对应页。
   - 文本/Markdown：纵向连续滚动；上下方向键/PageUp/PageDown 只滚动窗口；左右方向键在多页文本切页、长文按标题切章节（无标题时按屏步进）；横向触摸/触控板水平滚轮同样切页/章节。
   - 文章内键盘查词（←→逐词 / ↑↓换段）仅在显式进入键盘查词模式（Tab 聚焦文章或 Enter）后接管方向键；鼠标点击文章后的方向键走阅读方向语义。
3. **页码/进度 ↔ 滚动位置同步与返回恢复**
   - PDF 连续滚动通过 `onPageChange` / `onProgress` 更新 ReaderView `currentPage`、顶部进度、防抖写入 `updateProgress` 与 `saveLastLearningLocation`（离开/卸载时 flush pending）；外部翻页通过 `jumpToken` 令 PDF 跳到对应页。
   - PDF 首次打开按 `article.progress` 精确恢复滚动位置（无进度时按 `lastPage`/初始页恢复）；文本沿用现有 `restoreProgress` 并同步顶部进度；恢复/跳页/缩放锚点/章节跳转标记为程序化滚动，不触发工具条自动收隐。
   - 分页文本滚动时按阅读线所在块反查页码并防抖软同步页码条（不跳页）；顶部进度条对文本用 rAF 节流 window scroll，对 PDF 用视口滚动回调。
4. **紧凑悬浮工具条与自动收隐**
   - 阅读向下滚动后顶部胶囊/左侧 dock 自动折叠并进入 `chrome-dormant`（仅 `opacity/transform` 收隐），右上角保留一个 `.chrome-dot` 唤醒圆点（移动端 44px 触摸目标）；鼠标移入顶部/底部/左侧区域、点击/聚焦圆点、键盘 Tab 聚焦浮动控件、选中文字/划句/查词/打开面板均唤醒；隐藏时顶部胶囊/圆点不拦截点击。
   - 翻页条新增 `sleeping` 状态：休眠时收缩为页码胶囊（仍显示当前页/总页数），悬停/聚焦/点击唤醒；窄屏默认放在底部 dock 上方并收紧按钮尺寸（38–40px），避免横向溢出与遮挡正文。
   - 专注模式保持一键隐藏全部浮动控件（并清除休眠/悬停/聚焦状态），Esc 退出后恢复；原有 TTS 朗读聚焦与段落调淡逻辑未回归。
5. **顶部阅读进度（Z8 接入）**
   - Z8 `src/components/motion` 就绪后，新增 `ReaderProgress.svelte` 直接导入 `ScrollProgress`（受控 `value`），单行 `transform: scaleX`，置于标题栏下方，使用主题令牌；未修改 Z8 文件。
6. **动效与可访问性**
   - 新增过渡仅 `opacity` / `transform`；`prefers-reduced-motion` 下禁用工具条/圆点/翻页条过渡、PDF loading spin 旋转与 footer hint 动画；无新增模糊/缩放/旋转动画；四套配色 × 深浅沿用 `--green-*`/`--card`/`--rule`/`--ink-*` 等现有令牌；新按钮有 aria-label/title，读屏可辨识。

## 未完成 / 风险 / 说明

- 夜间未做真实浏览器大 PDF 走查：连续滚动手感、缩放锚点、玻璃滚动条、375px/1024px 窄屏视觉与触摸手势建议早晨验收时抽查真实 PDF。
- `pageStartIndex` 仍沿用既有 `p.blocks ?? 单块` 估算；若历史导入的 `materialPages` 只有整页文本而无分块，分页文本滚动反查页码会受旧数据形态限制（未改 core）。
- PDF 真实渲染路径只做了 mock pdfjs 的组件/集成测试（含虚拟化、恢复、同步、手势），未跑真实 pdf.js worker/WASM 渲染（遵循夜间无重浏览器走查约束）。
- `FloatingTools.svelte` 未改动（保留现有紧凑工具面板）；紧凑化主要通过自动折叠、休眠圆点/页码胶囊与可收起 dock 完成。
- 早前一次 reader 目录测试中 `ReaderChatPanel.test.ts` 曾因 Z1 欢迎语文案变更失败 1 项；根因是 Z1 `ChatWelcome.svelte` 的 free 变体 0/1 不含「自由问答」，随机 seed 下偶发失败。领队已修改 Z1 文案（三个变体均保留「自由问答」与 Ice 口径）；此后领队独立复跑全 reader 定向测试 `npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1` → 10 文件 56/56 通过；`npm run check` → 0 errors 0 warnings。Z3 文件本身无需再改。
