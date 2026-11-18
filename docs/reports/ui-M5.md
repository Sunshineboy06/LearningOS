# M5 界面回归修复报告（ui）

> 对应任务：[docs/tasks/ui-M5.md](../tasks/ui-M5.md)  
> 参考回归报告：[docs/reports/verify-full.md](./verify-full.md)

## 一、修复清单与根因说明

### 1. 高 · K01：朗读状态自动复位、`暂停 / 继续 / 语速 / 停止` 失效
- **根因**：[ReaderView.svelte](../../src/views/ReaderView.svelte) 中将 `ttsController` 声明为 `$state`，同时 `articleId` 的 `$effect` 初始化阶段与清理阶段调用的 `stopReading()` 会读取 `ttsController`。用户点击「朗读」执行 `startReadAloud(0)` 赋值 `ttsController = readAloud(...)` 后，触发 Svelte 5 重跑文章加载 `$effect`：先执行清理函数（调用 `stopReading()` 停止语音、将 `ttsState` 复位为 `'idle'`、清空 `lo-reading` 高亮），再重新请求文章数据。
- **修复**：
  1. 将 `ttsController` 改为普通非响应式变量 `let ttsController: ReadAloudController | null = null;`；
  2. 将文章加载 `$effect` 中的清理与状态重置（`closeCard`、`closeToolbar`、`closeTranslation`、`stopReading`、`clearAllHighlights`）包裹在 `untrack(() => ...)` 中，避免任何辅助清理函数让文章加载副作用意外订阅其它状态；
  3. 确认组件卸载或切换文章时清理函数仍会执行 `stopReading()` 立即中止朗读。

### 2. 高 · M01：正文支持键盘查词（方向键逐词 / 换段、`Enter` 查词、`Esc` 返还焦点）
- **改动**：在 [ReaderView.svelte](../../src/views/ReaderView.svelte) 中为 `<article class="reader-article">` 增加完整键盘查词支持，同时不破坏原有“段落仅渲染纯文本节点、无词级子按钮”的约束：
  - 将 `<article>` 设为 `tabindex="0"` 并设置 `aria-label`（不再使用冲突的 `role="presentation"`），提供清晰的 `.reader-article:focus-visible` 与 `.reader-article.is-kb-focused:focus` 焦点轮廓；
  - 使用与核心分词一致的正则 `/[A-Za-z]+(?:['’\u2010\u2011-][A-Za-z]+)*/g` 定位段落内英文单词，利用 `Range` + CSS Custom Highlight API（`::highlight(lo-kb-word)`，定义在 [tokens.css](../../src/styles/tokens.css)）绘制键盘词光标高亮；
  - 增加 `class="sr-only" aria-live="polite" aria-atomic="true"` 实时播报区域，移动词光标时播报当前单词与段落/词序号；
  - 提取共享查词函数 `openWordLookup(node, start, end, word, viaKeyboard)` 供鼠标点击与键盘 `Enter` 共用；
  - 正文键盘聚焦时，在顶部栏下方以不占文档流高度的浮动提示条显示一行操作说明（`键盘查词：← → 逐词 · ↑ ↓ 换段 · Enter 查词 · Esc 关闭`），避免增高页面影响阅读位置；
  - 鼠标点击正文或点击段落内空白仍保持原有查词逻辑与无焦点框体验。
- **键盘使用方式**：
  1. `Tab` 聚焦正文容器 `<article>`，自动选中视口内首段首词；
  2. `→` / `←` 逐词向右/向左移动词光标（跨段自动衔接上/下段）；
  3. `↓` / `↑` 跳转到下一段/上一段首词；
  4. `Enter` 在当前焦点词处打开释义卡片；
  5. `Esc` 关闭释义卡片后，焦点回到 `<article>` 并保留原词的 `lo-kb-word` 焦点光标高亮。

### 3. 高 · M02：无障碍属性与全主题对比度系统性修复
- **文件选择输入缺少 accessible name**：在 [LibraryView.svelte](../../src/views/LibraryView.svelte) 的 `#import-file` 上补充 `aria-label="选择 PDF、TXT、MD 或 HTML 文件导入"` 与 `tabindex="-1"`（保留可见按钮作为键盘 Tab 入口）。
- **语义与 ARIA 角色冲突修复**：
  - [ReaderView.svelte](../../src/views/ReaderView.svelte)：移除 `<article>` 上的 `role="presentation"`，改用原生 `<article tabindex="0" aria-label=...>`，解决 `presentation-role-conflict` 且完整保留正文标题层级（附加说明 `<article>` 保留原生 landmark 语义而不伪装为 button/application 的 `svelte-ignore` 注释，使 `svelte-check --fail-on-warnings` 零警告）；
  - [LibraryView.svelte](../../src/views/LibraryView.svelte)：将 `.tiles .tile` 卡片标题由 `<h4>` 调整为 `<h2>`（对应同步样式选择器 `.tile h2`），使页面标题顺序严格按 `h1 -> h2 -> h3` 递进，修复 `heading-order` 跳跃。
- **全主题对比度系统性提升（4 套主题 × 浅色 / 深色）**：
  - 在 [tokens.css](../../src/styles/tokens.css) 中收紧全部 4 套主题（`study` 书房、`mist` 晨雾蓝、`mint` 青瓷、`violet` 紫檀）浅色与深色模式下的 `--ink-2`、`--ink-3`，并新增正文语义文字专用高对比强调色 `--brass-ink`（浅色模式明显加深，深色模式保持亮铜/橙色高对比，原 `--brass` 仅保留给热力图、竖线、下划线等装饰元素）；
  - 为 `.sky-layer` 增加底部渐变遮罩（`mask-image: linear-gradient(to bottom, #000 0%, #000 56%, transparent 94%)`），防止薄荷主题青色极光背景 `#aedfdc` 渗入「我的书架」标题右侧的 `small` 说明文字区域，并将 `.section-heading small`（[app.css](../../src/styles/app.css)）及 `.hero .side small`（[LibraryView.svelte](../../src/views/LibraryView.svelte)）提升至 `var(--ink-2)`；
  - 将浅色底色 `--green-wash` 上的徽章/标签/提示文字（[tokens.css](../../src/styles/tokens.css) `.exam-chip`、[WordCard.svelte](../../src/components/WordCard.svelte) `.chips span` / `.ai-badge`、[LibraryView.svelte](../../src/views/LibraryView.svelte) `.entry-chips span`、[TextHighlight.svelte](../../src/components/TextHighlight.svelte) `.blank-slot`、[ReaderView.svelte](../../src/views/ReaderView.svelte) `.reading-hint`）由 `--green-700` 统一切换为 `--green-800`，避免 `mint-light` 主题中 `--green-700` 在 `--green-wash` 上低于 4.5:1 的情况；
  - 将词性标记/提示等文字 `var(--brass)`（[WordCard.svelte](../../src/components/WordCard.svelte)、[TranslationCard.svelte](../../src/components/TranslationCard.svelte)、[WordsView.svelte](../../src/views/WordsView.svelte)、[ReviewView.svelte](../../src/views/ReviewView.svelte)、[LibraryView.svelte](../../src/views/LibraryView.svelte) `.entry-sense em` 与 `.demo .plus`）改为 `var(--brass-ink)`。

#### 修复前后对比度汇总（WCAG AA 文本标准 ≥ 4.5:1）
回归前主要超标点：`--ink-3`（`#8c93ab` 在 `#fff` 上仅 `3.05:1`，`#fff` 卡片副文本普遍 `2.59–3.05:1`）、`em`（`#ff7a59` 在 `#fff` 上 `2.56:1`）、`h2 > small` 在青色极光上 `2.09:1`。修复后按当前 [tokens.css](../../src/styles/tokens.css) 实际色值核算如下：

| 主题与模式 | `--ink-3` 新色值 | `--ink-3` / `--card` | `--ink-3` / `--paper` | `--ink-3` / `--green-wash` | `--brass-ink` / `--card` | `--green-800` / `--green-wash` | 最小文本对比度 |
|---|---:|---:|---:|---:|---:|---:|---:|
| `study` 浅色 | `#63685c` | `5.64:1` | `5.08:1` | `4.89:1` | `5.84:1` | `10.18:1` | **`4.89:1`** |
| `mist` 浅色 | `#5a627d` | `6.04:1` | `5.58:1` | `5.12:1` | `5.67:1` | `8.08:1` | **`5.12:1`** |
| `mint` 浅色 | `#546869` | `5.90:1` | `5.50:1` | `5.18:1` | `5.85:1` | `5.58:1` | **`4.69:1`** |
| `violet` 浅色 | `#5f5d7a` | `6.30:1` | `5.80:1` | `5.42:1` | `5.78:1` | `6.43:1` | **`5.42:1`** |
| `study` 深色 | `#99a094` | `6.07:1` | `6.77:1` | `5.25:1` | `8.11:1` | `6.90:1` | **`5.25:1`** |
| `mist` 深色 | `#98a1bd` | `6.37:1` | `7.08:1` | `5.78:1` | `7.20:1` | `7.11:1` | **`5.78:1`** |
| `mint` 深色 | `#91a8a7` | `6.28:1` | `7.11:1` | `5.58:1` | `8.58:1` | `7.95:1` | **`4.80:1`** |
| `violet` 深色 | `#9d9abc` | `6.22:1` | `6.80:1` | `5.70:1` | `9.08:1` | `7.23:1` | **`5.70:1`** |

（注：`mint-light` 最低项为 `--green-700` 在 `--paper-2` 上 `4.69:1`，`mint-dark` 最低项为 `--btn-fg` 在 `--btn-bg` 上 `4.80:1`，8 套组合全部满足 ≥ 4.5:1。）

### 4. 中 · O01：快速连续切页触发未捕获 `AbortError`
- **根因**：[App.svelte](../../src/App.svelte) 的 `commitRoute` 直接调用 `doc.startViewTransition(...)`，在快速连点导航时新过渡跳过旧过渡，旧 `ViewTransition` 对象的 `.ready` / `.finished` Promise 被拒绝抛出未捕获的 `AbortError: Transition was skipped. New ViewTransition started`。
- **修复**：在 `App.svelte` 中记录 `activeTransition`，在开启新 `ViewTransition` 前先安全调用 `activeTransition.skipTransition?.()` 清理旧过渡，并对新建过渡的 `.updateCallbackDone`、`.ready`、`.finished` 全部挂载 `.catch(() => {})` 与 `finally` 清理，结合 `applyRoute` 原有的 `routeSeq` 序列号守卫确保快速连点最终落到最后一次点击的目标视图且无未捕获拒绝。

### 5. 中 · D01：长文恢复阅读位置发生偏移（268px → 210px）
- **根因**：[ReaderView.svelte](../../src/views/ReaderView.svelte) 原先在 `article = loaded; await tick();` 后立即读取 `document.documentElement.scrollHeight - window.innerHeight` 恢复滚动位置；此时 `@fontsource-variable/literata` 字体尚未完成加载与排版重流，导致恢复时的可滚动总高度偏小，字体就绪后页面变高但滚动条停在较浅位置。
- **修复**：在 `await tick()` 后等待 `await (document.fonts?.ready ?? Promise.resolve())` 再执行第一次 `restoreProgress(loaded.progress)`；若 `loaded.progress > 0.01`，再经过两帧 `requestAnimationFrame` 待字体排版和容器尺寸完全稳定后执行一次 `restoreProgress(loaded.progress)` 校准，最后才置位 `progressRestored = true` 启用滚动进度监听与保存。

### 6. 低 · A01：首屏演示卡计数与下方真实「本周新词」磁贴数字口径冲突
- **改动**：按任务建议采用“明确标注示例词本”方案，将 [LibraryView.svelte](../../src/views/LibraryView.svelte) Hero 演示区 `.demo .tally` 文案由 `本周新词` 改为 `示例词本`，使示例交互计数与真实学习数据磁贴区分清楚，无闪烁也不误导新用户。

## 二、未做事项与原因说明
- **无新增功能需求遗漏**。
- **浏览器端自动化验收未在本端运行**：按任务要求「不用自己做浏览器验收」，由交接后统一运行 `scripts/e2e/full.mjs` 进行端到端验证。
- **对比度全量覆盖**：配色指标基于所有主题在 `tokens.css` 中的色值由脚本精确核算（4 主题 × 深浅色共 8 组全部 ≥ 4.69:1），动态渐变叠加区域 `.sky-layer` 已通过遮罩隔离 `h2 > small` 并将上方文本提升至 `--ink-2`，待 `full.mjs` 在真实渲染像素下复用 axe-core 做最终复核。

## 三、构建与检查命令实测结果

在完成全部修改后依次执行以下三条命令（Windows PowerShell 7）：

1. **`npm run check`**（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`）：
   - 结果：通过，退出码 `0`
   - 输出：`svelte-check found 0 errors and 0 warnings`

2. **`npm test`**（`vitest run`）：
   - 结果：通过，退出码 `0`
   - 输出：`Test Files  11 passed (11)`，`Tests  176 passed (176)`（含 `contract.test.ts` 49 条全部通过）

3. **`npm run build`**（`vite build`）：
   - 结果：通过，退出码 `0`
   - 关键产物与首屏包体积：
     - `dist/index.html`: `1.05 kB │ gzip: 0.60 kB`（仅引用入口 `index-DT5x3Tyk.js` 与 `index-BC_QsO9h.css`）
     - 首屏入口 JS `dist/assets/index-DT5x3Tyk.js`: `225.44 kB │ gzip: 79.33 kB`（保持在 `<= 90 kB` 预算内）
     - 懒加载分块保持按需拆分：`ReaderView` (`10.80 kB` gz)、`WordCard` (`3.96 kB` gz)、`TranslationCard` (`2.81 kB` gz)、`SettingsView` (`5.81 kB` gz)、`WordsView` (`3.60 kB` gz)、`ReviewView` (`3.12 kB` gz)、`ImportView` (`1.29 kB` gz)

## 四、已知事项与协作请求

- **请 Coordinator / Codex 在复跑 `scripts/e2e/full.mjs` 时留意标题选择器变更**：
  - 为修复 `LibraryView` 的 axe `heading-order`（`h1` 直接跳到 `h4`）违规，`.tiles .tile` 内的四个卡片标题（今日目标、连续阅读、待复习、本周新词）已从 `<h4>` 改为 `<h2>`；若 `scripts/e2e/full-cases.mjs` 中仪表盘检查仍查询 `.tiles .tile h4`，请按新语义调整为 `h2`。
- **无 `src/lib/**` 契约或 `package.json` 依赖变更请求**。
