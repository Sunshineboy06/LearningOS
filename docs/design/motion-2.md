# 设计 motion-2 — 轻量动效原语筛选（典雅纸面，Svelte 5）

- 日期：2026-12-22
- 来源：用户提供的《LearningOS 动效筛选清单（2026-12-22，带网址版）》，从 React Bits、Aceternity UI、Motion Primitives、Cult UI、Animate UI、Libraries.dev 六个 React 库中筛选。
- 关系：配合 [motion-1.md](motion-1.md) 的阅读聚焦/状态按钮语言；不照搬 React 组件，不安装 framer-motion，全部用 Svelte 5 + CSS/轻 JS 重写。
- 视觉约束：**典雅纸面（暖色、克制）**；动效服务于状态变化和可读性，不做炫技背景。

## 一、技术约束

1. 运行环境是 Svelte 5 + Tauri WebView2；只移植原理与交互，不引入 React 依赖。
2. 只使用 `transform`、`opacity`、`filter`、`mask-image`、CSS 变量与原生 Svelte transition；不在动画中修改布局属性。
3. 时长 120–280ms（高亮/加载类可到 900ms 呼吸），缓动自然；无 `prefers-reduced-motion: reduce` 时也保持短促，减少动效开启时只保留瞬时状态/颜色切换（聚焦淡化可保留）。
4. 所有组件适配现有四套配色 × 深浅，颜色用设计令牌，不硬编码彩虹/赛博色；纸面暖色、低饱和强调。
5. 新动效不得进入首屏关键路径的大包；阅读页相关仍走懒加载；首屏入口体积不增加。
6. 不阻塞操作、不影响键盘焦点、读屏名称完整，375px/1024px 视口不溢出。

## 二、采用清单

### 一梯队（优先移植）

| 效果 | 参考网址 | 用在哪里 | 实现方式 |
|---|---|---|---|
| Text Shimmer / Shiny Text（二选一，先做内部统一原语） | https://motion-primitives.com/docs/text-shimmer ｜ https://www.reactbits.dev/text-animations/shiny-text | Ice 思考中/生成中状态文字、等待首字、整理记忆/生成题集状态 | 纯 CSS `background-clip` 动画；`prefers-reduced-motion` 下静态文字 |
| CountUp / Animated Number（二选一） | https://www.reactbits.dev/text-animations/count-up ｜ https://motion-primitives.com/docs/animated-number | 足迹页学习时长、单词量、连续打卡、统计数字 | `requestAnimationFrame` 缓动；减少动效直接显示终值 |
| BlurText / Text Effect（二选一） | https://www.reactbits.dev/text-animations/blur-text ｜ https://motion-primitives.com/docs/text-effect | AI 回答分段入场、空状态/欢迎语标题 | 词级 stagger + blur；**不逐 token 重播**，流式增量只做轻淡入，避免与流式输出打架 |
| Spotlight Card / Spotlight（二选一） | https://www.reactbits.dev/components/spotlight-card ｜ https://motion-primitives.com/docs/spotlight | 课程卡片、词卡、今日推送卡悬停 | `mousemove` 写 CSS 变量 + radial-gradient，低饱和暖色；触屏/减少动效禁用 |
| Scroll Progress | https://motion-primitives.com/docs/scroll-progress ｜ https://animate-ui.com/docs/primitives/animate-ui/scroll-progress | 长文/PDF 阅读顶部进度 | scroll 比例 → 一行 `transform: scaleX`，不频繁 setState 重排 |
| Sliding Number | https://motion-primitives.com/docs/sliding-number ｜ https://animate-ui.com/docs/primitives/animate-ui/sliding-number | 复习进度、倒计时数字、阅读剩余时间 | 每位数字纵向滚动，CSS transform |
| Animated List | https://www.reactbits.dev/components/animated-list | 生词本、复习队列、推送列表逐项入场 | Svelte `each` + `transition:` 原生实现；只在首次/新增项播放，不要滚动重播 |
| Border Trail / Border Beam Card（克制的二选一） | https://motion-primitives.com/docs/border-trail ｜ https://www.cult-ui.com/docs/components/border-beam-card | 当前复习卡片、Ice 输入框聚焦、待确认项 | 低饱和暖色 conic-gradient 旋转，仅聚焦/激活时显示；不做彩虹流光 |

### 二梯队（有余力再移植，不阻塞 P0）

| 效果 | 参考网址 | 用在哪里 | 备注 |
|---|---|---|---|
| Text Generate Effect | https://ui.aceternity.com/components/text-generate-effect | AI 回答逐词浮现 | 与流式输出协调，只用于非流式整段/完成后的收尾；不做打字机延迟 |
| Card Hover Effect | https://ui.aceternity.com/components/card-hover-effect | 课程/词书卡片组 | 与 Spotlight 同类，二选一 |
| Transition Panel | https://motion-primitives.com/docs/transition-panel | 今天/课程/英语/备考页签切换 | Svelte key + crossfade，避免整页闪白 |
| Animated Background | https://motion-primitives.com/docs/animated-background | 侧边导航选中态滑块 | Svelte `flip`；减少动效下只变色 |
| Tilt | https://motion-primitives.com/docs/tilt | 词卡翻面前微倾斜/官网功能卡 | 角度≤6°，触屏/减少动效禁用；应用内可选 |
| In View | https://motion-primitives.com/docs/in-view | 长页区块/官网滚动浮现 | IntersectionObserver + transition；应用内只用于非关键区域 |

### 明确避开（应用内不用）

- 所有 WebGL 背景：Aurora、Particles、Galaxy、LiquidChrome 等（https://www.reactbits.dev/backgrounds ）——耗电、与纸面冲突；需要纹理时用静态 CSS 渐变/噪点。
- 液态金属/电光/星轨边框：MetallicPaint、ElectricBorder、StarBorder——赛博感与纸面冲突。
- 光标跟随/拖尾：BlobCursor、SplashCursor、PixelTrail——学习场景干扰。
- 故障/解密文字：GlitchText、DecryptedText、ScrambledText——不适合阅读。
- 3D 画廊：CircularGallery、DomeGallery、MagicBento——展示型玩具，工具型软件不用。
- 官网专用（不进应用内）：Magnetic 下载按钮、Image Comparison 原文/译文滑杆、Text Morph 标题轮换、In View 滚动入场；官网改造另行安排，不占夜间工作流。

## 三、落地优先级与组件归属

1. 夜间优先原语集：`TextShimmer`、`BlurText`、`CountUp`、`SpotlightCard`、`ScrollProgress`、`SlidingNumber`、`AnimatedList`、`TransitionPanel`、`AnimatedBackground`、`BorderTrail`。
2. 统一放在 `src/components/motion/**`（Svelte 5 + CSS/轻 JS），不依赖第三方库；每个原语应有独立测试，至少覆盖渲染、`prefers-reduced-motion`、`aria` 状态。
3. 使用方只导入、不改原语文件：
   - Ice 对话框/等待/生成进度：TextShimmer、BlurText、AnimatedList、BorderTrail（Z1）；
   - 根级导航/页签：AnimatedBackground、TransitionPanel（Z2 可选）；
   - 阅读器：ScrollProgress、SlidingNumber（Z3 可选；未就绪则本地实现同样语义）；
   - 备考/阅读/今日推送卡片：SpotlightCard、AnimatedList（Z4/Z5 可选）；
   - 足迹统计：CountUp（Z8 可直接改 FootprintsView 应用）。
4. 原语未就绪时不阻塞：使用方可以先完成功能与本地轻量实现，原语出现后再替换；禁止抢改他人文件。
5. 流式输出规则：AI 流式增量文本不做逐 token BlurText/打字机；只在消息块入场、阶段切换、完成收尾使用轻量淡入/微光；长回答滚动稳定优先。

## 四、参考网址核对

- 来源清单核对至 2026-12-22：React Bits、Aceternity、Cult UI、Animate UI 可达；Motion Primitives 对脚本返回 403（机器人防护），其 `/docs/` 路径已按官方仓库目录核对，浏览器可正常访问。实现时如网址细节不可达，以效果原理与本文约束为准，不以照抄为准。