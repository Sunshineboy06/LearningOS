# UI M2 汇报 — 按 `docs/design/final-home.html` 定稿样本重做全部界面

## 一、完成内容

1. **全局设计系统与首帧防闪色**
   - [src/styles/tokens.css](file:///C:/Users/21715/Desktop/learningosNext/src/styles/tokens.css)：按定稿样本建立「书房（`:root`）」「晨雾（`[data-theme="mist"]`，默认）」「薄荷（`[data-theme="mint"]`）」「晴紫（`[data-theme="violet"]`）」四套完整配色变量（含封面 `--cv1..4`、极光 `--sky1/2`、热力格 `--h0..2`、导航毛玻璃变量及语义别名 `--primary` / `--accent` 等），并为四套配色全部推导了 `prefers-color-scheme: dark` 深色模式变量；增加 `--page-shadow` 以适配深浅色纸张卡片内高光。
   - [src/styles/app.css](file:///C:/Users/21715/Desktop/learningosNext/src/styles/app.css)：统一 `.btn`、`.tile-card`、`.section-heading`、`.field-input`、`.alert` 等全局工具类至新视觉规范。
   - [src/components/theme.ts](file:///C:/Users/21715/Desktop/learningosNext/src/components/theme.ts)、[index.html](file:///C:/Users/21715/Desktop/learningosNext/index.html)、[src/main.ts](file:///C:/Users/21715/Desktop/learningosNext/src/main.ts)：通过 `lo.theme` 持久化主题，并在 `index.html` 首帧渲染前注入内联脚本读取 `localStorage` 设置 `data-theme`，避免首屏闪色。
   - [public/favicon.svg](file:///C:/Users/21715/Desktop/learningosNext/public/favicon.svg)：制作方形圆角缩略图标（主色底、白色斜体 `L`、下方点缀色划线）。

2. **顶部胶囊导航与响应式底栏（[src/App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)）**
   - 移除 M1 左侧栏，桌面端改为顶部透明 sticky 顶栏：左侧 `Learning OS` 文字标志（「OS」主色斜体 + 点缀色斜向底线），右侧毛玻璃胶囊导航（`backdrop-filter: blur(14px)`），并在「词本」「复习」两项同时显示数字角标（通过 `getHomeStats()` 并在 `onWordsChanged` / `onStatsChanged` 时刷新）。
   - 移动端（`< 720px`）隐藏胶囊导航、保留底部 4 标签栏 `.bottom-tabs` 并同步为新配色与毛玻璃样式；在阅读页（`#/read/:id`）自动隐藏全局 `.topbar`，由阅读页自身顶栏独占顶部，避免双顶栏叠压。

3. **首页 / 书架（[src/views/LibraryView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/LibraryView.svelte)）**
   - **首屏极光背景与叠加效果**：470px 高 `.sky-layer`（五团极光光斑流动变形 + 三层横向波浪 SVG + 颗粒纹理 + `(pointer: fine)` 下的鼠标柔光 `.spot` 与视差）；背景漂浮词优先取用户 `listSavedWords()` 收藏词（不足 8 个用内置高频词补足，最多同时 14 个，页面隐藏或开启减少动态效果时暂停）。
   - **首屏主角区**：左侧白卡内置循环产品演示动画（光标移动点击 `glance` → 弹出释义卡 → 点击收藏 → 词面出现点缀色下划线 → 本周新词 `+1`；`prefers-reduced-motion: reduce` 时静止展示已收藏状态）；右侧按时段显示问候语（早上好/下午好/晚上好）、本周已读词数与上周对比、快速导入框（支持单行/多段粘贴、选择 PDF/TXT/MD/HTML 文件、整页拖放、导入状态与中文错误、设置页小书签入口）。
   - **四张数据卡**：接入 `getHomeStats()`（随 `onStatsChanged` / `onWordsChanged` 刷新），展示今日目标进度环、连续阅读天数与 14 天 4 档热力格、待复习数量与预计用时（20 秒/词）及「开始复习」按钮、本周新词与四级/六级/考研拆分。
   - **我的书架与继续阅读**：封面按文章 `id` FNV-1a 哈希确定性分配「4 种花纹 × 当前主题 4 组封面色」，保留悬停删除与确认；存在未读完文章时显示「继续阅读」区（带内框纸张卡片首段首字下沉 + 右侧进度卡）。

4. **阅读页与释义卡（[src/views/ReaderView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ReaderView.svelte)、[src/components/WordCard.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/WordCard.svelte)）**
   - 阅读页采用纯色纸张背景（无极光、漂浮词和指尖光），正文置于带内框的 `.reader-paper` 卡片中，首段首字下沉，收藏下划线使用 `--brass` 点缀色。
   - 顶栏兼容 375 / 414 / 470 / 719px：单行 50px 高，触控按钮 ≥ 40×40px，窄屏返回只留图标并保留 `aria-label`，语速收起为单按钮循环切换（`0.8×` / `1×` / `1.2×`）。
   - 滚动进度前进时按增量调用 `logReading(articleId, deltaWords)`（回滚不报，读完后不重复计）。
   - `WordCard` 改为样本索引卡样式（左上角「词条」标签、斜体大词头、虚线分隔释义、主色「收入词本」按钮），保留桌面弹出 / 移动抽屉、180ms 弹簧动画、AI 语境释义和键盘 `S`/`Esc`。

5. **词本、复习、设置、导入页**
   - [src/views/WordsView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/WordsView.svelte)：纯纸色背景 + `.tile-card` 单词卡片，Literata 标题与斜体词头，点缀色词性标注，圆角胶囊筛选标签，保留搜索、展开语境与移除撤销 toast。
   - [src/views/ReviewView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ReviewView.svelte)：采用索引卡样式（左上角「复习词卡」标签、虚线分隔释义区、4 档评分按钮），保留 `Space` / `1-4` 快捷键与原句跳转。
   - [src/views/SettingsView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/SettingsView.svelte)：新增「**外观配色**」四套配色切换卡片（即时生效并写 `localStorage`）和「**每日阅读目标**」（500 / 1000 / 2000 / 自定义 ≥ 100 词，调用 `setDailyGoal`），保留 AI 设置、TTS 语音、网页导入小书签。
   - [src/views/ImportView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ImportView.svelte)：统一为 `.tile-card` 与 Literata 标题样式。

## 二、与定稿样本的差异及原因

1. **演示动画中的 `本周新词` 初始值**：当用户实际本周新词数为 `0` 时，演示舞台卡片内部保留 `36 → 37` 的示范数值（与样本一致，避免空态演示看起来像无变化），下方四张数据卡中的「本周新词」严格展示真实统计值。
2. **右下角浮动配色切换器**：样本中的 `.switch` 为评审演示控件，正式版按任务要求移入「设置 → 外观配色」。
3. **阅读页隐藏全局顶栏**：样本中首页顶部有透明胶囊导航，而阅读页已有自带粘性操作顶栏（含返回书架、朗读、语速、字号），因此 `#/read/:id` 路由隐藏全局 `.topbar`，避免桌面和移动端出现双粘性顶栏遮挡或超限（保证移动端顶栏 ≤ 52px）。
4. **顶部栏在移动端取消粘性**：在 `< 720px` 下导航已由底部标签栏承担，`.topbar` 设为静态定位，防止透明顶栏的 Logo 在非首页滚动时与正文文字重叠。

## 三、性能与无障碍观察

- **首屏包体积（`vite build` 实测）**：入口 JS `dist/assets/index-CyQfQS46.js` 为 `270.48 kB`（**gzip `94.28 kB`**，满足 ≤ 120 kB 要求）；PDF 解析包 `pdf-B9xD6m9y.js`（gzip `123.13 kB`）与 `pdf.worker` 保持按需懒加载。
- **动画与空闲性能（无头 Chrome CDP 实测）**：
  - 极光、波浪、漂浮词与产品演示仅操作 `transform`、`opacity` 与已合成层的 `filter`，不触发几何布局属性变更；鼠标视差与指尖光通过 `requestAnimationFrame` 插值节流。
  - 在 `1280×800` 首页空闲态采样 1 秒：累积布局偏移 `CLS = 0.0001`，帧间隔平稳；标签页不可见（`document.hidden`）或系统启用 `prefers-reduced-motion: reduce` 时，极光/波浪/漂浮词/演示循环均正确暂停或退化为静态画面。
- **四套配色 × 浅色/深色对比度（无头 Chrome `getComputedStyle` 实测）**：
  - 浅色卡片正文对比度：晨雾 `15.77:1`、书房 `14.96:1`、薄荷 `15.11:1`、晴紫 `16.71:1`。
  - 深色卡片正文对比度：晨雾 `14.38:1`、书房 `14.06:1`、薄荷 `14.06:1`、晴紫 `14.51:1`。
  - 全部明显高于 `4.5:1` 标准。
- **多视口自检（无头 Chrome CDP 实测）**：
  - `1280px` 首页：4 张数据卡同排齐平，无横向溢出，`sky-layer` 高度 `470px`。
  - `375px` 首页：首屏上下堆叠，数据卡 2 列，书架 2 列，底部标签栏 `58px`，无横向溢出。
  - `375 / 414 / 470 / 719px` 阅读页：顶栏高度均为 `50px`（≤ 52px），所有可见按钮均达到 `40px` 触控高度，单行无折行、无横向溢出。
  - 运行时控制台报错：`0` 条。

## 四、检查命令结果

均在最后一次代码修改之后运行：

1. `npm run check` (`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`)：**通过**（`0 errors and 0 warnings`）。
2. `npm test` (`vitest run`)：**通过**（`10` 个测试文件，`122` 个测试全部通过）。
3. `npm run build` (`vite build`)：**通过**（`dist/assets/index-CyQfQS46.js` `270.48 kB` / gzip `94.28 kB`，`dist/assets/index-DwZ9jK20.css` `64.95 kB` / gzip `13.07 kB`）。

## 五、未完成项与说明

- 本次所有前端界面与样式需求已全部完成，未修改 `src/lib/**`、`package.json` 及 git 状态。
- 无向总指挥的额外契约变更请求。
