# 移除文字弹出动画导致的页面卡顿

日期：2026-12-23

## 原因

上一轮移除整页 View Transitions 后，文字自身的入场动画仍在逐字创建高开销图层：

- `BlurText` 把中文逐字拆成 `inline-block` 的 `.motion-blur-unit`，每个字单独执行 `filter: blur(6px)` → `blur(0)`、`translateY(4px)` 和交错延迟。今天页问候语、英语 Coach 首页标题、聊天欢迎语角色名都会触发，中文长句会同时产生几十个带滤镜的图层。
- `ChatWelcome` 把整段开场白拆成 `.tw-char` 逐字节点，每字带最长 600ms 的延迟透明度动画。
- 今天页问候语还包在 `{#key greeting}` 中，默认占位文案更新为真实问候语、以及异步生成问候语时会重复重建整段文字并重播动画；`.greeting` 本身还有一层 `greet-in`。
- `AirSkyStage` 开场文字有三组分别延迟的 `wordmark-reveal`、`underline-draw`、`sub-reveal` 动画，背景层还叠加 500–620ms 的 `background` / `filter` / `opacity` 过渡。
- `AnimatedList` 给每个列表项加交错延迟和 `opacity` / `translateY` 入场动画，生词列表、待复习列表、推送列表和 Ice 步骤列表较长时会同时启动大量逐项动画。

## 修改

- `src/components/motion/BlurText.svelte`：保留 `text` / `children` / `as` / `class` / `label` 和 `data-motion="blur-text"`，改为直接渲染整段文字；删除逐字拆分、`filter: blur`、交错延迟和 `animate` / `delay` / `duration` 逻辑。
- `src/components/motion/index.ts`：删除 `splitBlurWords` 导出。
- `src/views/TodayView.svelte`：去掉 `{#key greeting}` 和 `.greeting` 的 `greet-in` 动画，问候语只在原位更新。
- `src/components/ChatWelcome.svelte`：开场白整段作为一个文本节点渲染，删除 `.tw-char` 逐字节点、逐个延迟样式和 `welcome-char` 关键帧。
- `src/components/english/coach/CoachHome.svelte`：标题改用静态 `BlurText` 渲染。
- `src/components/AirSkyStage.svelte`：开场文字改为静态显示，删除三组文字入场关键帧和 `will-change`；开场停留从 1400ms 退出 / 1900ms 完成缩短为 900ms 退出 / 1300ms 完成；移除天空背景 `background`、`filter` 过渡，只保留 280ms 天空照片透明度切换，开场遮罩只做 360ms 透明度淡出（减少动态效果时关闭）。
- `src/components/motion/AnimatedList.svelte`：保留列表语义与 `data-motion="animated-list"`，移除逐项交错动画、延迟样式及 `stagger` / `duration` 参数。
- `src/views/WordsView.svelte`、`src/components/VocabListStudy.svelte`、`src/components/ice/chat/IceStepTrail.svelte`：同步移除传递给 `AnimatedList` 的动画参数。
- 同步更新 `BlurText.test.ts`、`AnimatedList.test.ts`、`ChatWelcome.test.ts`，断言静态渲染、无逐字节点、无逐项动画节点。

## 验证

- `npm run check`：1671 files，0 errors，0 warnings。
- `npx vitest run --maxWorkers=2`：239 个测试文件，2112 个测试全部通过（136.86s）。
- `npm run build`：构建成功（8.86s）；仍存在原有的 chunk 超过 400kB 提示，与本轮无关。
- 隔离浏览器（dev-isolated 5174）实测：
  - 今天页：`.greeting` 内 `[data-motion-unit]` 为 0，页面无 `filter`（不含玻璃材质自身的 `backdrop-filter`）的文本节点，稳定后 `document.getAnimations()` 为 0。
  - 英语 Coach 首页：`.home-title` 内 `[data-motion-unit]` 为 0，全局 `[data-motion-unit]` 为 0。
  - Ice 快捷面板开场白：`.welcome` 内 `.tw-char` 为 0、`[data-motion-unit]` 为 0，`.welcome-text` 直接包含文本且无子节点。
  - 今天页重播开场：`.wordmark-title`、`.wordmark-sub`、`.wm-os::after` 的 `animation-name` 均为 `none`，`document.getAnimations()` 为 0。
  - 阅读页推送列表：3 个 `.motion-list-item`，`.is-animating` 为 0，`motion-list-in` 动画为 0；页面仅剩 `FloatingWordsBackdrop` 原有的 2–3 个 `.floating-word` 环境飘词动画。
- 说明：当前无头预览环境中 `requestAnimationFrame` 被节流（1 秒仅回调约 2 次），因此本轮以 DOM 节点数、计算样式与 `getAnimations()` 实测作为依据，未宣称帧率数字。

## 未做与当前状态

- 未执行 git 提交、暂存或推送。
- 未修改依赖、`package.json`、契约文件或 `docs/requests/`。
- 未重新打包、签名或覆盖安装 Beta；已安装的 Beta 319.0.7 仍不包含本轮文字动画移除。
- 阅读 / 书库 / 站点页的 `FloatingWordsBackdrop` 环境飘词背景动画未改动（属于持续背景动效，不是文字弹出动画）。