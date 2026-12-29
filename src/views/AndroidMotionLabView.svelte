<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import {
    ANDROID_EDGE_GUARD_PX,
    ANDROID_MOTION_PRESETS,
    createMotionSpring,
    type AndroidMotionTier
  } from '../android/motion';
  import { resolveAndroidFormFactor } from '../android/platform';

  // Live tunable parameters (seeded from locked presets; user can dial and copy back to motion.ts)
  let selectedTier = $state<AndroidMotionTier>('smooth');
  let stiffness = $state(ANDROID_MOTION_PRESETS.smooth.stiffness);
  let damping = $state(ANDROID_MOTION_PRESETS.smooth.damping);
  let durationMs = $state(ANDROID_MOTION_PRESETS.smooth.durationMs);
  let slowMo = $state(false);
  let copied = $state(false);

  const slowFactor = $derived(slowMo ? 4 : 1);
  const viewportWidth = $derived(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const formFactor = $derived(resolveAndroidFormFactor(viewportWidth));

  function selectTier(tier: AndroidMotionTier) {
    selectedTier = tier;
    const p = ANDROID_MOTION_PRESETS[tier];
    stiffness = p.stiffness;
    damping = p.damping;
    durationMs = p.durationMs;
  }

  function resetDefaults() {
    selectTier(selectedTier);
    slowMo = false;
  }

  async function copyPresetJson() {
    const payload = JSON.stringify(
      {
        tier: selectedTier,
        stiffness: Number(stiffness.toFixed(3)),
        damping: Number(damping.toFixed(3)),
        durationMs
      },
      null,
      2
    );
    try {
      await navigator.clipboard?.writeText(payload);
      copied = true;
      setTimeout(() => (copied = false), 1400);
    } catch {
      copied = false;
    }
  }

  // Demo 1: Bottom Tab spring indicator (interruptible on rapid taps)
  const demoTabs = ['今天', '课程', '阅读', '英语'];
  let activeTab = $state(0);
  const tabSpring = createMotionSpring('smooth', 0);
  $effect(() => {
    tabSpring.stiffness = Math.max(0.02, stiffness / slowFactor);
    tabSpring.damping = damping;
    tabSpring.target = activeTab;
  });

  // Demo 2: Card press + expand
  let cardExpanded = $state(false);
  const cardSpring = createMotionSpring('smooth', 0);
  $effect(() => {
    cardSpring.stiffness = Math.max(0.02, stiffness / slowFactor);
    cardSpring.damping = damping;
    cardSpring.target = cardExpanded ? 1 : 0;
  });

  // Demo 3: Side-snapping floating orb with 24px edge guard & 2s idle half-hide
  let stageEl = $state<HTMLDivElement | null>(null);
  let orbDragging = $state(false);
  let orbIdle = $state(false);
  let orbSide = $state<'left' | 'right'>('right');
  const orbX = createMotionSpring('smooth', 220);
  const orbY = createMotionSpring('smooth', 84);
  let orbIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let orbPointerId: number | null = null;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  $effect(() => {
    orbX.stiffness = Math.max(0.02, stiffness / slowFactor);
    orbX.damping = damping;
    orbY.stiffness = Math.max(0.02, stiffness / slowFactor);
    orbY.damping = damping;
  });

  function scheduleOrbIdle() {
    if (orbIdleTimer) clearTimeout(orbIdleTimer);
    orbIdle = false;
    orbIdleTimer = setTimeout(() => {
      if (!orbDragging) orbIdle = true;
    }, 2000);
  }

  function onOrbDown(e: PointerEvent) {
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    orbPointerId = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    orbDragging = true;
    orbIdle = false;
    if (orbIdleTimer) clearTimeout(orbIdleTimer);
    dragOffsetX = e.clientX - rect.left - orbX.current;
    dragOffsetY = e.clientY - rect.top - orbY.current;
  }

  function onOrbMove(e: PointerEvent) {
    if (!orbDragging || e.pointerId !== orbPointerId || !stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    const minX = ANDROID_EDGE_GUARD_PX;
    const maxX = Math.max(minX, rect.width - 52 - ANDROID_EDGE_GUARD_PX);
    const minY = 12;
    const maxY = Math.max(minY, rect.height - 64);
    orbX.set(Math.min(maxX, Math.max(minX, e.clientX - rect.left - dragOffsetX)), { instant: true });
    orbY.set(Math.min(maxY, Math.max(minY, e.clientY - rect.top - dragOffsetY)), { instant: true });
  }

  function onOrbUp(e: PointerEvent) {
    if (!orbDragging || e.pointerId !== orbPointerId || !stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    orbDragging = false;
    orbPointerId = null;
    const mid = rect.width / 2;
    const rightEdge = Math.max(ANDROID_EDGE_GUARD_PX, rect.width - 52 - 8);
    if (orbX.current + 26 < mid) {
      orbSide = 'left';
      orbX.target = 8;
    } else {
      orbSide = 'right';
      orbX.target = rightEdge;
    }
    scheduleOrbIdle();
  }

  // Demo 4: Interruptible Sheet / Drawer
  let sheetOpen = $state(false);
  const sheetProgress = createMotionSpring('smooth', 0);
  $effect(() => {
    sheetProgress.stiffness = Math.max(0.02, stiffness / slowFactor);
    sheetProgress.damping = damping;
    sheetProgress.target = sheetOpen ? 1 : 0;
  });

  // Demo 5: Optimistic FSRS rating & lecture anchors (0ms immediate visual update)
  const fsrsChoices = ['忘了', '模糊', '记得', '很熟'] as const;
  let lastRating = $state<string>('记得');
  let ratingCount = $state(12);
  let anchorMarks = $state<Array<{ label: string; sec: number }>>([
    { label: '没听懂', sec: 412 }
  ]);

  function rateWord(choice: string) {
    lastRating = choice;
    ratingCount += 1;
  }

  function addAnchor(label: string) {
    anchorMarks = [{ label, sec: 420 + anchorMarks.length * 37 }, ...anchorMarks.slice(0, 3)];
  }
</script>

<section class="mlab" aria-label="Android 动效手感调试台">
  <header class="mlab-head">
    <div>
      <h1>Android 动效手感调试台</h1>
      <p class="mlab-sub">
        仅 DEV 可见 · 当前形态 <strong>{formFactor}</strong> · 边缘防误触护栏 {ANDROID_EDGE_GUARD_PX}px
      </p>
    </div>
    <div class="mlab-actions">
      <button
        type="button"
        class="mlab-chip lo-pressable"
        class:is-on={slowMo}
        onclick={() => (slowMo = !slowMo)}
      >
        {slowMo ? '0.25x 慢放中' : '0.25x 慢放'}
      </button>
      <button type="button" class="mlab-chip lo-pressable" onclick={resetDefaults}>
        <Icon name="rotate" size={15} /><span>重置</span>
      </button>
      <button type="button" class="mlab-chip is-accent lo-pressable" onclick={copyPresetJson}>
        <Icon name={copied ? 'check' : 'copy'} size={15} />
        <span>{copied ? '已复制' : '复制参数'}</span>
      </button>
    </div>
  </header>

  <div class="mlab-controls glass-card">
    <div class="mlab-tiers" role="tablist" aria-label="预设档位">
      {#each Object.values(ANDROID_MOTION_PRESETS) as preset (preset.tier)}
        <button
          type="button"
          role="tab"
          class="mlab-tier lo-pressable"
          class:is-active={selectedTier === preset.tier}
          aria-selected={selectedTier === preset.tier}
          onclick={() => selectTier(preset.tier)}
        >
          <strong>{preset.tier}</strong>
          <span>{preset.label}</span>
        </button>
      {/each}
    </div>

    <div class="mlab-sliders">
      <label class="mlab-slider">
        <span>stiffness <b>{stiffness.toFixed(2)}</b></span>
        <input type="range" min="0.06" max="0.50" step="0.01" bind:value={stiffness} />
      </label>
      <label class="mlab-slider">
        <span>damping <b>{damping.toFixed(2)}</b></span>
        <input type="range" min="0.50" max="1.00" step="0.01" bind:value={damping} />
      </label>
      <label class="mlab-slider">
        <span>CSS duration <b>{durationMs}ms</b></span>
        <input type="range" min="80" max="360" step="10" bind:value={durationMs} />
      </label>
    </div>
  </div>

  <div class="mlab-grid">
    <!-- 1. Tab spring indicator -->
    <article class="mlab-card glass-card">
      <h2>1. 底部 Tab 弹簧指示器（可快速连点折返）</h2>
      <div class="demo-tab-bar">
        <div
          class="demo-tab-pill"
          style={`transform: translate3d(${tabSpring.current * 100}%, 0, 0);`}
        ></div>
        {#each demoTabs as label, i (label)}
          <button
            type="button"
            class="demo-tab-btn lo-pressable"
            class:is-active={activeTab === i}
            onclick={() => (activeTab = i)}
          >
            {label}
          </button>
        {/each}
      </div>
    </article>

    <!-- 2. Card press & expand -->
    <article class="mlab-card glass-card">
      <h2>2. 卡片按压与空间展开</h2>
      <button
        type="button"
        class="demo-expand-card lo-pressable"
        onclick={() => (cardExpanded = !cardExpanded)}
      >
        <div class="demo-expand-row">
          <span>线性代数 · 第 6 讲特征值</span>
          <span class="demo-tag">{cardExpanded ? '收起' : '展开'}</span>
        </div>
        <div
          class="demo-expand-body"
          style={`opacity: ${cardSpring.current}; transform: translate3d(0, ${(1 - cardSpring.current) * 8}px, 0);`}
        >
          {#if cardExpanded || cardSpring.current > 0.05}
            <p>仅动画 transform 与 opacity，保持 0 布局抖动与高刷跟手度。</p>
          {/if}
        </div>
      </button>
    </article>

    <!-- 3. Floating orb -->
    <article class="mlab-card glass-card">
      <h2>3. 侧边吸附悬浮球（24px 边缘护栏 + 2s 半隐藏）</h2>
      <div class="demo-orb-stage" bind:this={stageEl}>
        <div class="demo-edge-guard left" aria-hidden="true"></div>
        <div class="demo-edge-guard right" aria-hidden="true"></div>
        <p class="demo-stage-hint">用手指拖动圆球，松手后弹簧吸附贴边</p>
        <button
          type="button"
          class="demo-orb"
          class:is-idle={orbIdle}
          class:is-left={orbSide === 'left'}
          aria-label="拖拽悬浮球"
          style={`transform: translate3d(${orbX.current}px, ${orbY.current}px, 0) scale(${orbDragging ? 1.06 : 1});`}
          onpointerdown={onOrbDown}
          onpointermove={onOrbMove}
          onpointerup={onOrbUp}
          onpointercancel={onOrbUp}
        >
          <Icon name="sparkles" size={20} />
        </button>
      </div>
    </article>

    <!-- 4. Interruptible sheet / drawer -->
    <article class="mlab-card glass-card">
      <h2>4. 可中断抽屉 / 底部 Sheet</h2>
      <div class="demo-sheet-stage">
        <button
          type="button"
          class="mlab-chip is-accent lo-pressable"
          onclick={() => (sheetOpen = !sheetOpen)}
        >
          {sheetOpen ? '收起抽屉（连点可折返）' : '唤起 AI 抽屉'}
        </button>
        <div
          class="demo-sheet-panel"
          style={`transform: translate3d(0, ${(1 - sheetProgress.current) * 110}%, 0); opacity: ${0.2 + sheetProgress.current * 0.8};`}
        >
          <div class="demo-sheet-handle"></div>
          <strong>Ice 伴学抽屉</strong>
          <p>连续点击按钮测试中途折返，不闪跳、不重置。</p>
        </div>
      </div>
    </article>

    <!-- 5. Optimistic FSRS & lecture anchors -->
    <article class="mlab-card glass-card">
      <h2>5. 生词 FSRS 评分 & 课中三类标记（0ms 乐观更新）</h2>
      <div class="demo-fsrs-row">
        {#each fsrsChoices as choice (choice)}
          <button
            type="button"
            class="demo-rate-btn lo-pressable"
            class:is-selected={lastRating === choice}
            onclick={() => rateWord(choice)}
          >
            {choice}
          </button>
        {/each}
      </div>
      <p class="demo-stat">最近反馈：{lastRating}（累计 {ratingCount} 次）</p>
      <div class="demo-fsrs-row">
        {#each ['没听懂', '老师强调', '回头再看'] as mark (mark)}
          <button type="button" class="demo-mark-btn lo-pressable" onclick={() => addAnchor(mark)}>
            {mark}
          </button>
        {/each}
      </div>
      <div class="demo-anchor-list">
        {#each anchorMarks as item, idx (item.label + item.sec + idx)}
          <span class="demo-anchor-chip">{item.label} · {Math.floor(item.sec / 60)}:{String(item.sec % 60).padStart(2, '0')}</span>
        {/each}
      </div>
    </article>
  </div>
</section>

<style>
  .mlab {
    max-width: 980px;
    margin: 0 auto;
    padding: 16px 16px 32px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .mlab-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .mlab-head h1 {
    margin: 0;
    font-size: 20px;
    color: var(--ink);
  }

  .mlab-sub {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--ink-3);
  }

  .mlab-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .mlab-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .mlab-chip.is-on,
  .mlab-chip.is-accent {
    background: var(--color-cyan);
    border-color: var(--color-cyan);
    color: #ffffff;
  }

  .mlab-controls {
    padding: 14px;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mlab-tiers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .mlab-tier {
    min-height: 48px;
    padding: 8px 10px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: transparent;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    cursor: pointer;
  }

  .mlab-tier.is-active {
    border-color: var(--color-cyan);
    background: color-mix(in srgb, var(--color-cyan) 12%, transparent);
    color: var(--color-cyan);
  }

  .mlab-sliders {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
  }

  .mlab-slider {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .mlab-slider b {
    color: var(--ink);
    margin-left: 6px;
  }

  .mlab-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 14px;
  }

  .mlab-card {
    padding: 16px;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mlab-card h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--ink);
  }

  .demo-tab-bar {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    padding: 4px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--rule) 42%, transparent);
  }

  .demo-tab-pill {
    position: absolute;
    top: 4px;
    left: 4px;
    width: calc(25% - 2px);
    height: calc(100% - 8px);
    border-radius: 12px;
    background: var(--paper-2);
    box-shadow: var(--shadow-soft);
    pointer-events: none;
  }

  .demo-tab-btn {
    position: relative;
    z-index: 1;
    min-height: 44px;
    border: 0;
    background: transparent;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .demo-tab-btn.is-active {
    color: var(--color-cyan);
  }

  .demo-expand-card {
    width: 100%;
    text-align: left;
    padding: 14px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    cursor: pointer;
  }

  .demo-expand-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-weight: 600;
    font-size: 14px;
  }

  .demo-tag {
    font-size: 12px;
    color: var(--color-cyan);
  }

  .demo-expand-body {
    min-height: 36px;
    margin-top: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .demo-expand-body p {
    margin: 0;
  }

  .demo-orb-stage {
    position: relative;
    height: 176px;
    border-radius: 14px;
    border: 1px dashed var(--rule);
    overflow: hidden;
    touch-action: none;
    background: color-mix(in srgb, var(--paper) 75%, transparent);
  }

  .demo-edge-guard {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 24px;
    background: color-mix(in srgb, var(--color-cyan) 10%, transparent);
    pointer-events: none;
  }

  .demo-edge-guard.left {
    left: 0;
  }

  .demo-edge-guard.right {
    right: 0;
  }

  .demo-stage-hint {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
    pointer-events: none;
  }

  .demo-orb {
    position: absolute;
    top: 0;
    left: 0;
    width: 52px;
    height: 52px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.55);
    background: var(--color-cyan);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-shadow: var(--shadow-float);
    cursor: grab;
    transition: opacity var(--lo-dur-gentle) var(--lo-ease-gentle);
  }

  .demo-orb.is-idle {
    opacity: 0.45;
  }

  .demo-sheet-stage {
    position: relative;
    height: 168px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    padding: 12px;
    overflow: hidden;
    background: color-mix(in srgb, var(--paper) 70%, transparent);
  }

  .demo-sheet-panel {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    padding: 12px 14px;
    border-radius: 16px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    box-shadow: var(--shadow-float);
  }

  .demo-sheet-handle {
    width: 36px;
    height: 4px;
    border-radius: 999px;
    background: var(--rule);
    margin: 0 auto 8px;
  }

  .demo-sheet-panel p {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--ink-2);
  }

  .demo-fsrs-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .demo-rate-btn,
  .demo-mark-btn {
    flex: 1 1 64px;
    min-height: 44px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .demo-rate-btn.is-selected {
    background: var(--color-cyan);
    border-color: var(--color-cyan);
    color: #ffffff;
  }

  .demo-stat {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .demo-anchor-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .demo-anchor-chip {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    background: color-mix(in srgb, var(--color-cyan) 12%, transparent);
    color: var(--color-cyan);
    font-weight: 600;
  }
</style>
