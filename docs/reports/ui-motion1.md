# ui-motion1 汇报：阅读页动效重塑

2026-11-26，总指挥按用户要求直接实现（未派 Antigravity）。方案见 `docs/design/motion-1.md`，第 1–3 节已完成，第 4 节底部工具坞未做。

## 改了什么

| 方案 | 实现 | 文件 |
| --- | --- | --- |
| 聚焦阅读 | 朗读时当前段全黑、其余段落降到 46%；顶栏新增「专注」开关，记在 `lo.readerFocus`，开启后视口中线所在段为当前段（IntersectionObserver，落在段间空隙时取离中线最近的段），`J` / `K` 换段；查词、键盘选词所在段临时保持全黑；上下边缘渐进模糊只在专注或朗读时出现 | `src/views/ReaderView.svelte` |
| 选区聚焦 | 划句后选中段落以外降到 68% | 同上 |
| 原地展开的翻译面板 | 点「翻译」后面板从工具条胶囊的位置伸展开（Web Animations：位移 + 缩放 + 圆角，内容在后半段淡入），优先开在工具条所在一侧；左上角「‹ 返回」收回成工具条，选区与聚焦保留。错误、取消、缓存标记逻辑未动 | `src/components/TranslationCard.svelte`、`ReaderView.svelte` |
| AI 小圆球 | 主题色锥形渐变 + 固定高光，缓慢旋转与呼吸；用于翻译、语境释义、AI 出题的加载态，替换原转圈 | `src/components/AiOrb.svelte`、`WordCard.svelte`、`ExercisesSection.svelte` |
| 通用状态按钮 | 进行中外圈虚线环（6 秒一圈）、暂停时停转变灰；图标切换做模糊 + 缩放过渡。用于顶栏朗读、听写播放、出题中的「取消」 | `src/components/StateButton.svelte`、`ReaderView.svelte`、`ExerciseCard.svelte`、`ExercisesSection.svelte` |
| 字号与字体 | 原「− 字号 +」换成「Aa」弹层：字号步进器（整数 16–25，数字滚动过渡），字体「衬线 Literata / 无衬线 Instrument Sans」带 Aa 预览，实时生效，记在 `lo.readerFont` | `ReaderView.svelte` |

顺带修复一个旧问题：`html, body` 同时 `overflow-x: hidden` 让 body 成了不滚动的滚动容器，所有 `position: sticky` 顶栏（阅读页、书架）都不吸顶。改为 `overflow-x: clip`（`src/styles/tokens.css`）。

## 约束

- 动效全部只动 `transform` / `opacity` / `filter` / `mask-image`；**不用 Svelte 的 `transition:` 与 `{#key}`**，改用 CSS 动画和 Web Animations，否则 Svelte 过渡运行时会被打进首屏入口。
- `prefers-reduced-motion`：不旋转、不模糊、不缩放；聚焦淡化保留但无过渡。
- 首屏入口 gzip（zlib level 6）：改动前 83,558 B → 改动后 **83,590 B**（+32 B，为入口里新分块文件名的预加载表）。新组件在 `AiOrb`、`StateButton` 共享懒加载块和阅读页块内。

## 自测

- `npm run check` 0 错误 0 警告；`npm test` 16 个文件 274 项通过；`npm run build` 通过。
- 内置浏览器（Chromium）生产预览：专注模式淡化与边缘模糊、刷新后记住开关；划句选区聚焦；工具条 → 翻译面板伸展（截到中间帧）→「返回」收回；「Aa」弹层字号 19→20、切换无衬线实时生效；用假语音引擎触发朗读，按钮变为「暂停」并出现虚线环、当前段高亮其余淡化；375 px 深色模式下顶栏不溢出（`scrollWidth` 375），底部模糊在导航栏之上。

## 第二轮：底部悬浮工具栏（方案第 4 节）

用户 2026-11-26 要求继续做。决定：**所有宽度都用底部工具栏**，不再保留顶栏按钮（方案原写由 Antigravity 出两版对比，用户直接要求实现）。

- 顶栏只留「‹ 书架」，正文标题滚出视口后，标题淡入到顶栏中间（IntersectionObserver）。
- 底部居中一条毛玻璃胶囊：朗读（状态按钮）· 语速 1× 循环 · 朗读中出现停止 ｜ 专注 · 出题；右侧单独圆形「Aa」，字号与字体面板改为向上弹出。
- 手机宽度：胶囊位于底部导航栏之上，专注、出题只显示图标（有读屏名称），朗读保留文字。
- 进场有一次上浮动画，减少动效时关闭；正文底部留白加到 120 px，末行不会被挡住。
- 原顶栏三档语速按钮改为工具栏里的一个循环按钮。

验证：`npm run check` 0 错误 0 警告，`npm test` 274 项通过，构建通过，首屏入口仍为 83,590 B。Playwright Chromium 截图：
`scripts/.cache/ui-motion1/dock-desktop-idle.jpeg`（1280 px 静止态）、`dock-desktop-reading-type-panel.jpeg`（朗读中 + 专注 + Aa 面板，书房配色）、
`dock-mobile-dark-reading.jpeg`（375 px 深色朗读中；工具栏横向 24–336 px，底边 690 px 在导航栏 702 px 之上）。

## 未覆盖

- 真实英文语音朗读（测试环境只有中文本机语音，用假引擎验证 UI 状态）、真实 AI 翻译结果态、Edge 与 Safari、四套配色中除默认外的三套、读屏软件实测。建议并入下一次 Codex 验收。
- 工具栏在 iOS Safari（`env(safe-area-inset-bottom)`、毛玻璃）上的表现。
