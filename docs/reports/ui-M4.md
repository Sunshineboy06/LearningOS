# UI M4 汇报 — 压缩首屏体积与按需分包

## 一、首屏体积改动前后对比

| 指标 | M3 改动前（实测） | M4 改动后（实测） | 变化 |
| --- | --- | --- | --- |
| 首屏入口 JS（原始体积） | `294.39 kB` | `221.79 kB` | `-72.60 kB`（`-24.7%`） |
| **首屏入口 JS（gzip）** | **`102.62 kB`**（任务说明基准 `100.5 kB`） | **`77.71 kB`** | **`-24.91 kB`（≤ 90 kB 目标已达成，余量 `12.29 kB`）** |
| 首屏入口 CSS（原始 / gzip） | `73.56 kB` / `14.20 kB` | `40.21 kB` / `9.19 kB` | `-33.35 kB` / `-5.01 kB` |

## 二、拆出的分块及各自大小（`vite build` 实测）

1. **路由级视图按需拆包（[src/App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)）**
   - `ReaderView`（阅读页，含 `translate.ts`）：JS `25.53 kB`（gzip `9.67 kB`）+ CSS `6.39 kB`（gzip `1.75 kB`）
   - `SettingsView`（设置页）：JS `13.76 kB`（gzip `5.81 kB`）+ CSS `4.83 kB`（gzip `1.28 kB`）
   - `WordsView`（词本页）：JS `8.28 kB`（gzip `3.60 kB`）+ CSS `5.23 kB`（gzip `1.42 kB`）
   - `ReviewView`（复习页）：JS `6.70 kB`（gzip `3.12 kB`）+ CSS `4.88 kB`（gzip `1.39 kB`）
   - `ImportView`（导入页）：JS `2.29 kB`（gzip `1.29 kB`）+ CSS `0.88 kB`（gzip `0.44 kB`）
2. **阅读页交互组件按需拆包（[src/views/ReaderView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ReaderView.svelte)）**
   - `WordCard`（点词释义卡）：JS `9.26 kB`（gzip `3.96 kB`）+ CSS `5.90 kB`（gzip `1.64 kB`）
   - `TranslationCard`（选句译文卡）：JS `6.33 kB`（gzip `2.81 kB`）+ CSS `5.02 kB`（gzip `1.47 kB`）
   - `SelectionToolbar`（选区胶囊工具条）：JS `1.98 kB`（gzip `1.04 kB`）+ CSS `1.13 kB`（gzip `0.46 kB`）
3. **随页面拆出自动分离的共享依赖分块**
   - `ai`（`src/lib/ai.ts`）：JS `3.65 kB`（gzip `2.04 kB`）
   - `bookmarklet`（`src/lib/import/bookmarklet.ts`）：JS `2.02 kB`（gzip `1.09 kB`）
   - `TextHighlight`（`src/components/TextHighlight.svelte`）：JS `1.20 kB`（gzip `0.73 kB`）+ CSS `0.47 kB`（gzip `0.28 kB`）
   - 原有按需分块保持不变：`Readability`（`index-BtY-g_wd.js` `34.69 kB` / gzip `11.81 kB`）、`pdf-Ou7DoTSs.js`（`5.18 kB` / gzip `2.74 kB`）、`pdfjs-dist`（`pdf-B9xD6m9y.js` `414.89 kB` / gzip `123.13 kB`）。

### 打包分析说明

使用 Vite 编程构建 API 分析入口分块模块组成时发现，`ts-fsrs`（未压缩源码约 `59.3 kB`）仍留在主入口分块中，原因是首屏调用的 `getHomeStats`（`src/lib/stats.ts`）引用了 `src/lib/review.ts` 的 `dueCount`，而 `review.ts` 顶层直接执行了 `fsrs({ enable_fuzz: true })`。按任务规则本次未改动 `src/lib/`，仅通过拆出 UI 视图与交互组件，首屏入口 JS gzip 已降至 **`77.71 kB`**；若后续需要进一步压减首屏余量，可由核心层把 `dueCount` 拆出或延迟初始化 `fsrs`。

## 三、如何保证切换不闪烁且首次交互不卡顿

1. **路由切换无空白闪烁与 View Transition 保留（[src/App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)）**
   - `applyRoute` 在调用 `commitRoute` 之前先 `await preloadView(next.name)`（带并发去重与 `routeSeq` 竞态保护）。因此旧视图会保持展示直到目标组件分块加载完毕，再进入 `document.startViewTransition(() => flushSync(...))` 过渡（同时保留 `prefers-reduced-motion: reduce` 降级跳过逻辑）。
   - 对顶部导航链接、底部标签触摸起点以及 [src/views/LibraryView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/LibraryView.svelte) 中的「开始复习」「安装网页导入小书签」按钮添加 `onmouseenter` / `onfocusin` 预加载，点击时目标视图通常已在本地模块缓存中，可同步进入过渡。
2. **首页空闲预加载与悬停预加载阅读包**
   - 首页挂载后通过 `requestIdleCallback`（不支持时降级为 `900ms` 定时器）在浏览器空闲时预加载 `ReaderView` 与 `WordCard`；同时在书架书封和「继续阅读」按钮上绑定 `onmouseenter` / `onfocusin` 预加载，确保首次点开文章无明显加载等待。
3. **首次点词 / 首次选句不丢点击、即时响应（[src/views/ReaderView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ReaderView.svelte)）**
   - 进入 `ReaderView` 后在 `requestIdleCallback`（降级 `400ms` 定时器）中预热 `WordCard`、`SelectionToolbar` 和 `TranslationCard`。
   - 即便用户在预热完成前极快地点击生词：查词请求 `lookup(hit.word)` 与 `loadWordCard()` **并行发起**，`cardOpen` 立即设为 `true` 并在锚点位置渲染索引卡样式的轻量骨架（显示「词条」标签与所点单词），组件加载完成后直接接管，**点击与查词结果均不会丢失**，骨架态同样支持点空白与 `Esc` 关闭。
   - 选区首次出现时触发 `loadSelectionToolbar()` 并提前预热 `loadTranslationCard()`；点击「翻译」时并行发起 `translateText()` 与 `loadTranslationCard()`，加载期间同样展示「译文」索引卡骨架占位。

## 四、命令验证结果

以下三条命令均在最后一次代码修改之后执行并通过：

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 11 passed (11)`，`Tests 163 passed (163)`
- `npm run build`：`✓ built in 1.78s`（首屏入口 JS `dist/assets/index-CWrSm6FV.js` **`221.79 kB` / gzip `77.71 kB`**）
