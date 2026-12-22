# Z8 状态 — 轻量动效原语

- 状态：完成（定向单测 10 文件 30/30 通过；`npm run check` 最终 0 errors / 0 warnings）
- 更新：2026-12-22 03:03
- 归属文件：`src/components/motion/**`（新建）；可选 `src/views/FootprintsView.svelte`（尚未接入）
- 未触碰：`src/lib/**`、`package.json`、其他工作流文件、任何键值/网络/Git 操作

## 导出与用法（Z1/Z2/Z3/Z4/Z5 可直接导入）

导入方式：`import { TextShimmer, BlurText, ... } from '../components/motion'`（或相对路径 `../components/motion/index.ts`）。
全部为 Svelte 5 + CSS/轻 JS，无第三方依赖；颜色全部走设计令牌（`--ink`/`--ink-2`/`--ink-3`/`--accent`/`--card`/`--rule`/`--shadow-soft` 等），适配四套配色 × 深浅；所有组件带 `data-motion`、`data-reduced` 属性并遵守 `prefers-reduced-motion`（CSS `@media` + `matchMedia` 双保险）。

| 组件 | Props | 无障碍/语义 | 说明 |
|---|---|---|---|
| `TextShimmer` (`text?: string`, `children?: Snippet`, `active?: boolean = true`, `as?: string = 'span'`, `class?: string`, `label?: string`) | 用于思考/生成中状态文字 | `role="status"` `aria-live="polite"`，`label` 写入 `aria-label` | 纯 CSS `background-clip` 扫光（motion-2 指定做法，仅 paint，不改布局）；`active=false` 或减少动效时静态文字 |
| `ShinyText` | 同上 | 同上 | `TextShimmer` 别名（附加 `.motion-shiny`） |
| `BlurText` (`text?: string`, `children?: Snippet`, `delay?: number = 30`, `duration?: number = 280`, `as?: string = 'span'`, `class?: string`, `animate?: boolean = true`, `label?: string`) | 回答块/标题/欢迎语入场 | `label` 存在时 `role="group"` + `aria-label` | 词级 stagger（空白分词；无空格中文按字符分词，stagger 上限 8 个单位）；keyed by index，追加文本不重播旧词；流式可传 `animate={false}`；减少动效渲染纯文本 |
| `CountUp` (`value: number`, `from?: number = 0`, `duration?: number = 900`, `decimals?: number = 0`, `prefix?: string`, `suffix?: string`, `class?: string`, `label?: string`) | 足迹/统计数字 | `role="img"` `aria-label`（默认最终值文本） | rAF easeOutCubic；减少动效直接显示终值；仅改文本内容，无布局动画 |
| `SlidingNumber` (`value: number`, `decimals?: number = 0`, `duration?: number = 280`, `minDigits?: number = 1`, `class?: string`, `label?: string`) | 复习进度、倒计时、剩余时间 | `role="img"` `aria-label`（完整数字），数字列 `aria-hidden` | 每位数字纵向滚动（column + strip `translateY(-digit em)`，仅 transform 过渡）；支持负数/小数；减少动效取消过渡 |
| `SpotlightCard` (`children?: Snippet`, `class?: string`, `label?: string`, `disabled?: boolean = false`) | 课程/词卡/推送卡悬停 | `role="group"` + `aria-label` | `pointermove` 写 `--spot-x/--spot-y` + 低饱和 radial-gradient；触屏 / 减少动效 / 禁用时不点亮；内容区 z-index 高于光斑 |
| `ScrollProgress` (`target?: HTMLElement \| null`, `value?: number \| null`, `height?: number = 2`, `class?: string`, `label?: string = '阅读进度'`, `position?: 'top' \| 'bottom' = 'top'`) | 长文/PDF 顶部阅读进度 | `role="progressbar"` `aria-valuemin/max/now` | 默认监听 window，可传滚动容器 `target` 或外部 `value`（0..1）；rAF 节流，仅 `transform: scaleX()`；同时导出 `computeScrollProgress(scroller)` / `scrollToProgress(scroller, progress)` / `clampProgress(n)` |
| `AnimatedList<T>` (`items: T[]`, `key?: (item, index) => string \| number`, `children: Snippet<[T, number]>`, `stagger?: number = 40`, `duration?: number = 220`, `class?: string`, `as?: string = 'div'`, `label?: string`) | 生词本/复习队列/推送列表 | 传 `label` 时 `role="list"` / 子项 `role="listitem"` | keyed each，仅新挂载项播放 `opacity + translateY` 入场；减少动效不播放 |
| `BorderTrail` (`children?: Snippet`, `active?: boolean = true`, `class?: string`, `as?: string = 'div'`, `radius?: string`, `label?: string`) | 当前复习卡/输入框聚焦/待确认项 | 装饰环 `aria-hidden`；传 `label` 时 `role="region"` | 低饱和 `--accent` conic-gradient 环，`mask-composite: exclude` 只显边框，仅 `transform: rotate` 旋转；减少动效静止；`active=false` 不渲染环 |
| `TransitionPanel` (`panelKey: string \| number`, `children?: Snippet`, `duration?: number = 180`, `class?: string`, `label?: string`) | 页签/面板切换 | 传 `label` 时 `role="region"` | `{#key panelKey}` remount + 180ms opacity/translateY 入场；减少动效仅瞬时切换 |
| `AnimatedBackground` (`items: Array<{ key: string \| number; label: string; disabled?: boolean }>`, `active: string \| number`, `onselect?: (key) => void`, `label?: string = '导航'`, `class?: string`) | 侧边/子导航选中态滑块 | `<nav aria-label>`，选中项 `aria-current="page"`，原生 button | 等宽 grid + 指示条 `translateX(index*100%)` 仅 transform 过渡；减少动效只变色不动画；键盘/读屏正常 |

辅助导出：`prefersReducedMotion()`, `observeReducedMotion(cb)`, `prefersHover()`, `REDUCED_MOTION_QUERY`, `splitBlurWords(text)`。
测试辅助：`motion.test-helpers.ts`（`installMatchMedia`/`renderComponent`/`cleanupMounted`，仅测试使用）。

## 用法示例

```svelte
<script lang="ts">
  import { TextShimmer, BlurText, AnimatedList, BorderTrail, ScrollProgress, CountUp } from '../components/motion';
</script>

<TextShimmer text="正在思考…" active={thinking} label="Ice 正在思考" />
<BlurText text="今天想从哪里开始？" label="欢迎语" />
<AnimatedList items={rows} key={(r) => r.id} label="复习队列">
  {#snippet children(item, index)}
    <div class="row">{index + 1}. {item.title}</div>
  {/snippet}
</AnimatedList>
<BorderTrail active={focused} radius="12px">
  <input aria-label="向 Ice 提问" />
</BorderTrail>
<ScrollProgress value={scrollRatio} />
<CountUp value={totalWords} suffix=" 词" />
```

## 测试命令与结果

```
npx vitest run src/components/motion --maxWorkers=2 --minWorkers=1
→ Test Files 10 passed (10), Tests 30 passed (30)
```

每个原语测试覆盖：渲染内容、`data-reduced` / 类切换（减少动效）、`aria` 角色或标签。
测试文件：`TextShimmer.test.ts`、`BlurText.test.ts`、`CountUp.test.ts`、`SlidingNumber.test.ts`、`SpotlightCard.test.ts`、`ScrollProgress.test.ts`、`AnimatedList.test.ts`、`BorderTrail.test.ts`、`TransitionPanel.test.ts`、`AnimatedBackground.test.ts`。

## 遗留/说明

- `TextShimmer` 按 motion-2「纯 CSS `background-clip` 动画」实现，动画属性是 `background-position`（仅绘制，不触发布局/重排）；其余动画只用 `transform`/`opacity`/`filter`。
- `BorderTrail` 环使用 `transform: rotate` + `mask-composite`；无 WebGL/第三方库/彩虹色。
- `CountUp` 首次挂载若 `from` 与 `value` 不同会从 `from` 动画到 `value`。
- 未改 `src/views/FootprintsView.svelte`：该文件只负责页签与懒加载子面板，统计数字位于 `src/components/footprints/InsightsPane.svelte` 与 `AnalyticsView.svelte`，不在 Z8 可写文件范围内；后续由对应工作流接入 `CountUp` 即可（API 已就绪）。
- 类型检查：运行 `npx svelte-check --tsconfig ./tsconfig.json --output machine`，`src/components/motion` 下无任何 ERROR/WARNING；过程中其他工作流的报错均已由对应工作流修复，最终 03:31 领队复跑 `npm run check` → `svelte-check found 0 errors and 0 warnings`（全工作树），退出码 0。
