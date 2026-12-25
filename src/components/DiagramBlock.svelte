<script lang="ts">
  import { untrack } from 'svelte';
  import {
    buildDiagramScene,
    compileDiagramExpression,
    downloadSvgFigure,
    formatDiagramNumber,
    INTERACTIVE_DIAGRAM_THEME,
    interpolateDiagramText,
    renderDiagramSvgString,
    safeFigureFilename,
    type DiagramRenderScene,
    type DiagramSpec
  } from '../lib';

  interface Props {
    spec: DiagramSpec;
    compact?: boolean;
    /** Starts with annotation labels hidden (used by recall practice copies). */
    initialHideLabels?: boolean;
  }

  let { spec, compact = false, initialHideLabels }: Props = $props();

  const W = 420;
  const H = 300;

  function defaultsForParams(): Record<string, number> {
    return Object.fromEntries(spec.params.map((param) => [param.id, param.value]));
  }

  function paramsForStep(index: number): Record<string, number> {
    const values = defaultsForParams();
    if (index < 0) return values;
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      const step = spec.steps[i];
      if (step.params) Object.assign(values, step.params);
    }
    return values;
  }

  function labelHiddenForStep(index: number): boolean {
    let hidden = Boolean(spec.hideLabels);
    if (index < 0) return hidden;
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      const value = spec.steps[i].hideLabels;
      if (value !== undefined) hidden = value;
    }
    return hidden;
  }

  const hasOverview = $derived(spec.steps.some((step) => step.show?.length || step.hide?.length));
  let overview = $state(untrack(() => spec.steps.some((step) => step.show?.length || step.hide?.length)));
  let stepIndex = $state(0);
  let paramValues = $state<Record<string, number>>(untrack(() => overview ? defaultsForParams() : paramsForStep(0)));
  let labelsHidden = $state(untrack(() => initialHideLabels ?? (overview ? labelHiddenForStep(-1) : labelHiddenForStep(0))));
  let revealedLabels = $state<Set<string>>(new Set());
  let playing = $state(false);
  let zoomed = $state(false);
  let showTicks = $state(untrack(() => spec.density === 'detailed'));
  let showAllLabels = $state(untrack(() => spec.density === 'detailed'));
  const hasAnimation = $derived(Boolean(spec.animation));
  let animElapsed = 0;
  let animPlaying = $state(untrack(() => Boolean(spec.animation?.autoplay)));
  const animHint = $derived(
    spec.animation
      ? `动态演示 · ${spec.params.find((param) => param.id === spec.animation!.param)?.label ?? spec.animation.param}`
      : ''
  );

  const expressionCache = new Map<string, (scope: Record<string, number>) => number>();
  const hasLabels = $derived(
    spec.elements.some((el) => {
      if (el.label !== undefined) return true;
      return el.kind === 'label' || el.kind === 'node';
    })
  );
  const anyInteractiveParam = $derived(spec.params.some((param) => param.interactive !== false));
  const hasSteps = $derived(spec.steps.length > 0);
  const needsControls = $derived(hasSteps || hasAnimation || anyInteractiveParam || hasLabels);

  function ev(expr: number | string | undefined, extra: Record<string, number> = {}): number {
    if (expr === undefined) return NaN;
    if (typeof expr === 'number') return Number.isFinite(expr) ? expr : NaN;
    const scope = { ...paramValues, ...extra };
    const key = Object.keys(scope).sort().join(',') + '|' + expr;
    let fn = expressionCache.get(key);
    if (!fn) {
      try {
        fn = compileDiagramExpression(expr, Object.keys(scope));
        expressionCache.set(key, fn);
      } catch {
        return NaN;
      }
    }
    try {
      const value = fn(scope);
      return Number.isFinite(value) ? value : NaN;
    } catch {
      return NaN;
    }
  }

  function text(template: string): string {
    return interpolateDiagramText(template, (expr) => ev(expr));
  }

  function visibleIdsForStep(index: number): Set<string> | null {
    const hasVisibilityRules = spec.steps.some((step) => step.show?.length || step.hide?.length);
    if (!hasVisibilityRules) return null;
    const ids = new Set<string>();
    for (const el of spec.elements) if (el.id) ids.add(el.id);
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      for (const id of spec.steps[i].hide ?? []) ids.delete(id);
      for (const id of spec.steps[i].show ?? []) ids.add(id);
    }
    return ids;
  }

  let visibleIds = $derived(overview ? null : visibleIdsForStep(stepIndex));
  const stepPosition = $derived(overview ? -1 : stepIndex);

  let model = $derived(
    buildDiagramScene(spec, {
      width: W,
      height: H,
      params: paramValues,
      visibleIds,
      labelsHidden,
      revealedLabels,
      showTicks,
      showAllLabels,
      theme: INTERACTIVE_DIAGRAM_THEME,
      curveKind: 'path'
    })
  );

  // Draw the SVG imperatively from the validated scene IR. Svelte's block updates inside inline SVG
  // can drop newly added <text> nodes; a small action redraws shapes and labels atomically.
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function svgNode(tag: string): SVGElement {
    return document.createElementNS(SVG_NS, tag);
  }

  function setAttr(node: SVGElement, name: string, value: string | number | undefined): void {
    if (value !== undefined) node.setAttribute(name, String(value));
  }

  function drawDiagram(node: SVGElement, data: DiagramRenderScene): void {
    const existing = new Map<string, SVGElement>();
    for (const child of Array.from(node.children)) {
      const key = child.getAttribute('data-render-key');
      if (key) existing.set(key, child as SVGElement);
    }
    const used = new Set<SVGElement>();
    const ordered: SVGElement[] = [];
    const acquire = (key: string, tag: string): SVGElement => {
      let el = existing.get(key);
      if (el && (used.has(el) || el.tagName.toLowerCase() !== tag)) el = undefined;
      if (!el) el = svgNode(tag);
      el.setAttribute('data-render-key', key);
      used.add(el);
      ordered.push(el);
      return el;
    };

    const background = acquire('background', 'rect');
    setAttr(background, 'x', 0);
    setAttr(background, 'y', 0);
    setAttr(background, 'width', W);
    setAttr(background, 'height', H);
    setAttr(background, 'rx', 10);
    setAttr(background, 'fill', data.background);

    for (const shape of data.shapes) {
      const el = acquire(`shape:${shape.key}`, shape.kind);
      setAttr(el, 'data-key', shape.key);
      if (shape.kind === 'polygon' || shape.kind === 'polyline') {
        setAttr(el, 'points', shape.points);
        setAttr(el, 'fill', shape.kind === 'polygon' ? shape.fill : 'none');
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? (shape.kind === 'polyline' ? 1.5 : 1));
        if (shape.kind === 'polyline') {
          setAttr(el, 'stroke-linecap', 'round');
          setAttr(el, 'stroke-linejoin', 'round');
        }
      } else if (shape.kind === 'path') {
        setAttr(el, 'd', shape.d);
        setAttr(el, 'fill', shape.fill ?? 'none');
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
        setAttr(el, 'stroke-linecap', 'round');
        setAttr(el, 'stroke-linejoin', 'round');
      } else if (shape.kind === 'circle') {
        setAttr(el, 'cx', shape.cx);
        setAttr(el, 'cy', shape.cy);
        setAttr(el, 'r', shape.r);
        setAttr(el, 'fill', shape.fill);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
      } else if (shape.kind === 'rect') {
        setAttr(el, 'x', shape.x);
        setAttr(el, 'y', shape.y);
        setAttr(el, 'width', shape.width);
        setAttr(el, 'height', shape.height);
        setAttr(el, 'rx', shape.rx ?? 4);
        setAttr(el, 'fill', shape.fill);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1);
      } else if (shape.kind === 'line') {
        setAttr(el, 'x1', shape.x1);
        setAttr(el, 'y1', shape.y1);
        setAttr(el, 'x2', shape.x2);
        setAttr(el, 'y2', shape.y2);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
        setAttr(el, 'stroke-linecap', 'round');
      }
      if (shape.dashed) setAttr(el, 'stroke-dasharray', '5 4');
      else el.removeAttribute('stroke-dasharray');
      if (shape.opacity !== undefined) setAttr(el, 'opacity', shape.opacity);
      else el.removeAttribute('opacity');
    }

    for (const label of data.labels) {
      const el = acquire(`label:${label.key}`, 'text');
      setAttr(el, 'x', label.x);
      setAttr(el, 'y', label.y);
      setAttr(el, 'text-anchor', label.anchor);
      setAttr(el, 'fill', label.color ?? 'var(--ink, #1d2420)');
      setAttr(el, 'font-size', label.size);
      setAttr(el, 'font-weight', label.weight);
      setAttr(el, 'stroke', data.halo);
      setAttr(el, 'stroke-width', '3');
      setAttr(el, 'stroke-linejoin', 'round');
      setAttr(el, 'stroke-opacity', '0.9');
      setAttr(el, 'paint-order', 'stroke');
      if (label.masked) setAttr(el, 'class', 'masked');
      else el.removeAttribute('class');
      el.textContent = label.text;
      if (label.fullText) {
        const tooltip = svgNode('title');
        tooltip.textContent = label.fullText;
        el.appendChild(tooltip);
      }
    }

    let cursor = node.firstChild;
    for (const el of ordered) {
      if (el === cursor) cursor = cursor.nextSibling;
      else node.insertBefore(el, cursor);
    }
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
  }

  function diagramSvg(node: SVGElement, initial: DiagramRenderScene) {
    drawDiagram(node, initial);
    return {
      update(next: DiagramRenderScene) {
        drawDiagram(node, next);
      }
    };
  }

  function toggleLabels() {
    labelsHidden = !labelsHidden;
    revealedLabels = new Set();
  }

  interface StepPlaybackFrame {
    phase: 'hold' | 'tween';
    step: number;
    startedAt: number | null;
    duration: number;
    from: Record<string, number>;
    to: Record<string, number>;
    keys: string[];
  }

  let playRaf = 0;
  let playFrame: StepPlaybackFrame | null = null;

  function clampPlayDuration(value: number | undefined, fallback: number): number {
    const raw = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.max(250, Math.min(12000, raw));
  }

  function easeInOut(t: number): number {
    return t * t * (3 - 2 * t);
  }

  function changedParamKeys(from: Record<string, number>, to: Record<string, number>): string[] {
    return Object.keys(to).filter((key) => typeof from[key] === 'number' && Math.abs(from[key] - to[key]) > 1e-9);
  }

  function cancelStepRaf() {
    if (playRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(playRaf);
    playRaf = 0;
    playFrame = null;
  }

  function stopStepPlayback() {
    cancelStepRaf();
    playing = false;
  }

  function applyStepState(index: number) {
    const clamped = Math.max(0, Math.min(spec.steps.length - 1, index));
    animPlaying = false;
    overview = false;
    stepIndex = clamped;
    labelsHidden = labelHiddenForStep(clamped);
    revealedLabels = new Set();
  }

  function enterPlaybackStep(index: number, now: number) {
    applyStepState(index);
    const from = { ...paramValues };
    const to = paramsForStep(index);
    const keys = changedParamKeys(from, to);
    const duration = clampPlayDuration(spec.steps[index]?.duration, keys.length ? 1600 : 1400);
    if (keys.length) {
      playFrame = { phase: 'tween', step: index, startedAt: now, duration, from, to, keys };
      return;
    }
    paramValues = to;
    playFrame = { phase: 'hold', step: index, startedAt: now, duration, from: to, to, keys: [] };
  }

  function tickStepPlayback(now: number) {
    const frame = playFrame;
    if (!frame || !playing) return;
    if (frame.startedAt === null) frame.startedAt = now;
    const elapsed = Math.max(0, now - frame.startedAt);
    const t = Math.min(1, elapsed / frame.duration);
    if (frame.phase === 'tween') {
      if (frame.keys.length) {
        const eased = easeInOut(t);
        const values = { ...paramValues };
        for (const key of frame.keys) values[key] = frame.from[key] + (frame.to[key] - frame.from[key]) * eased;
        paramValues = values;
      }
      if (t < 1) {
        playRaf = requestAnimationFrame(tickStepPlayback);
        return;
      }
      paramValues = { ...frame.to };
      const last = spec.steps.length - 1;
      if (frame.step >= last) {
        stopStepPlayback();
        return;
      }
      const linger = Math.max(300, Math.min(650, clampPlayDuration(spec.steps[frame.step]?.duration, 1400) * 0.3));
      playFrame = { phase: 'hold', step: frame.step, startedAt: now, duration: linger, from: { ...paramValues }, to: { ...paramValues }, keys: [] };
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    if (t < 1) {
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    const last = spec.steps.length - 1;
    if (frame.step >= last) {
      stopStepPlayback();
      return;
    }
    enterPlaybackStep(frame.step + 1, now);
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function startStepPlayback() {
    if (!spec.steps.length || typeof requestAnimationFrame !== 'function') return;
    const last = spec.steps.length - 1;
    const restart = overview || stepIndex >= last;
    cancelStepRaf();
    animPlaying = false;
    if (restart) {
      applyStepState(0);
      paramValues = paramsForStep(0);
    } else {
      applyStepState(stepIndex);
    }
    playing = true;
    const duration = clampPlayDuration(spec.steps[stepIndex]?.duration, 800);
    playFrame = { phase: 'hold', step: stepIndex, startedAt: null, duration, from: { ...paramValues }, to: paramsForStep(stepIndex), keys: [] };
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function goStep(next: number) {
    stopStepPlayback();
    animPlaying = false;
    if (next < 0) {
      overview = true;
      stepIndex = 0;
      labelsHidden = labelHiddenForStep(-1);
      revealedLabels = new Set();
      paramValues = defaultsForParams();
      return;
    }
    applyStepState(next);
    paramValues = paramsForStep(stepIndex);
  }

  function setParam(id: string, raw: string) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    stopStepPlayback();
    paramValues = { ...paramValues, [id]: value };
    const anim = spec.animation;
    if (anim && anim.param === id) {
      animPlaying = false;
      const span = anim.to - anim.from;
      animElapsed = span === 0 ? 0 : Math.max(0, Math.min(1, (value - anim.from) / span)) * anim.duration;
    }
  }

  function toggleAnim() {
    const anim = spec.animation;
    if (!anim) return;
    if (animPlaying) {
      animPlaying = false;
      return;
    }
    stopStepPlayback();
    if (reducedMotion()) {
      animElapsed = anim.duration;
      paramValues = { ...paramValues, [anim.param]: anim.to };
      return;
    }
    if (!anim.loop && animElapsed >= anim.duration) animElapsed = 0;
    animPlaying = true;
  }

  function replayAnim() {
    const anim = spec.animation;
    if (!anim) return;
    stopStepPlayback();
    animElapsed = 0;
    paramValues = { ...paramValues, [anim.param]: anim.from };
    animPlaying = !reducedMotion();
  }

  function reset() {
    zoomed = false;
    const anim = spec.animation;
    goStep(overview ? -1 : stepIndex);
    if (anim) {
      animElapsed = 0;
      paramValues = { ...paramValues, [anim.param]: anim.from };
      animPlaying = anim.autoplay && !reducedMotion();
    }
  }

  function exportSvg() {
    const svg = renderDiagramSvgString(spec, {
      width: W,
      height: H,
      stepIndex: stepPosition,
      params: paramValues,
      hideLabels: labelsHidden
    });
    downloadSvgFigure(svg, safeFigureFilename(spec.title, '图示'));
  }

  function reducedMotion(): boolean {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function togglePlay() {
    if (playing) {
      stopStepPlayback();
      return;
    }
    if (!hasSteps) return;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
      // Respect reduced-motion: advance one step without running an animation loop.
      if (overview) goStep(0);
      else if (stepIndex < spec.steps.length - 1) goStep(stepIndex + 1);
      return;
    }
    startStepPlayback();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!hasSteps) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goStep(stepPosition + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goStep(stepPosition - 1);
    } else if (event.key === ' ') {
      event.preventDefault();
      togglePlay();
    }
  }

  function diagramKeyboard(node: HTMLElement) {
    node.tabIndex = 0;
    node.setAttribute('role', 'group');
    node.addEventListener('keydown', handleKeydown);
    return {
      destroy() {
        node.removeEventListener('keydown', handleKeydown);
      }
    };
  }

  let autoplayStarted = false;
  $effect(() => {
    if (autoplayStarted || !hasSteps) return;
    autoplayStarted = true;
    if (spec.steps.some((step) => step.autoplay) && !reducedMotion() && typeof requestAnimationFrame === 'function') {
      startStepPlayback();
    }
  });

  $effect(() => () => cancelStepRaf());

  $effect(() => {
    const anim = spec.animation;
    if (!anim || !animPlaying) return;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    let raf = 0;
    let baseTime: number | null = null;
    const baseElapsed = animElapsed;
    const tick = (now: number) => {
      if (!animPlaying) return;
      if (baseTime === null) baseTime = now;
      animElapsed = baseElapsed + Math.max(0, now - baseTime);
      const rawProgress = animElapsed / anim.duration;
      const progress = anim.loop ? ((rawProgress % 1) + 1) % 1 : Math.min(1, rawProgress);
      const eased = anim.ease === 'ease' ? progress * progress * (3 - 2 * progress) : progress;
      paramValues = { ...paramValues, [anim.param]: anim.from + (anim.to - anim.from) * eased };
      if (!anim.loop && rawProgress >= 1) {
        paramValues = { ...paramValues, [anim.param]: anim.to };
        animPlaying = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  $effect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') zoomed = false;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

{#snippet figure()}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    class="diagram-svg"
    viewBox={`0 0 ${W} ${H}`}
    role="img"
    aria-label={spec.title ?? '教学示意图'}
    use:diagramSvg={model}
  ></svg>
{/snippet}

<div
  class="diagram-block"
  class:is-compact={compact}
  class:is-zoomed={zoomed}
  aria-label={spec.title ? `交互图形：${spec.title}` : '交互图形'}
  use:diagramKeyboard
>
  <div class="diagram-head">
    {#if spec.title}<strong class="diagram-title">{spec.title}</strong>{:else}<span></span>{/if}
    <div class="diagram-zoom-buttons">
      {#if !zoomed}
        <button type="button" class="diagram-btn" onclick={() => (zoomed = true)}>放大</button>
      {/if}
      <button type="button" class="diagram-btn" onclick={exportSvg}>下载 SVG</button>
      <button type="button" class="diagram-btn" onclick={reset}>复位</button>
    </div>
  </div>

  {#if spec.predict}
    <p class="diagram-predict"><span>先想一想：</span>{spec.predict}</p>
  {/if}

  <figure class="diagram-figure">
    {@render figure()}
    {#if spec.caption}
      <figcaption class="diagram-caption">{text(spec.caption)}</figcaption>
    {/if}
  </figure>

  {#if needsControls}
    <div class="diagram-controls">
      {#if hasAnimation}
        <div class="diagram-anim">
          <button type="button" class="diagram-btn" aria-pressed={animPlaying} onclick={toggleAnim}>
            {animPlaying ? '暂停动态' : '播放动态'}
          </button>
          <button type="button" class="diagram-btn" onclick={replayAnim}>重播动态</button>
          <span class="diagram-anim-hint">{animHint}</span>
        </div>
      {/if}

      {#if spec.params.some((p) => p.interactive !== false)}
        <div class="diagram-params">
          {#each spec.params.filter((p) => p.interactive !== false) as param (param.id)}
            <label class="diagram-param">
              <span class="diagram-param-label">{param.label}</span>
              <input
                type="range"
                min={param.min}
                max={param.max}
                step={param.step ?? (param.max - param.min) / 100}
                value={paramValues[param.id] ?? param.value}
                aria-label={param.label}
                oninput={(event) => setParam(param.id, event.currentTarget.value)}
              />
              <span class="diagram-param-value">{formatDiagramNumber(paramValues[param.id] ?? param.value)}{param.unit ?? ''}</span>
            </label>
          {/each}
        </div>
      {/if}

      {#if hasSteps}
        <div class="diagram-steps">
          <button type="button" class="diagram-btn" disabled={overview || (!hasOverview && stepIndex <= 0)} onclick={() => goStep(stepPosition - 1)}>上一步</button>
          <button type="button" class="diagram-btn" aria-pressed={playing} onclick={togglePlay}>
            {playing ? '暂停' : '播放'}
          </button>
          <button type="button" class="diagram-btn" disabled={!overview && stepIndex >= spec.steps.length - 1} onclick={() => goStep(stepPosition + 1)}>下一步</button>
          <span class="diagram-step-count">{overview ? `全图 · 共 ${spec.steps.length} 步` : `第 ${stepIndex + 1}/${spec.steps.length} 步`}</span>
        </div>
        <p class="diagram-step-text" role="status">{overview ? '全图：先看完整关系，再点「下一步」分步演示' : spec.steps[stepIndex].label}</p>
        {#if !overview && spec.steps[stepIndex].detail}
          <details class="diagram-step-detail">
            <summary>步骤说明</summary>
            <p>{spec.steps[stepIndex].detail}</p>
          </details>
        {/if}
      {/if}

      {#if hasLabels}
        <div class="diagram-label-controls">
          <button type="button" class="diagram-btn" aria-pressed={!labelsHidden} onclick={toggleLabels}>
            {labelsHidden ? '揭晓标注' : '隐藏标注'}
          </button>
          {#if spec.type === 'plot'}
            <button type="button" class="diagram-btn" aria-pressed={showTicks} onclick={() => (showTicks = !showTicks)}>
              {showTicks ? '隐藏刻度' : '显示刻度'}
            </button>
          {/if}
          {#if model.totalCoreLabels > 6}
            <button type="button" class="diagram-btn" aria-pressed={showAllLabels} onclick={() => (showAllLabels = !showAllLabels)}>
              {showAllLabels ? '简洁标注' : `显示全部标注（+${model.totalCoreLabels - 6}）`}
            </button>
          {/if}
          <span class="diagram-hint-small">隐藏后先自己回忆，再点揭晓核对</span>
        </div>
      {/if}
    </div>
  {/if}

  {#if zoomed}
    <div
      class="diagram-zoom-layer"
      role="dialog"
      aria-modal="true"
      aria-label={spec.title ? `放大的图形：${spec.title}` : '放大的图形'}
      onclick={(event) => {
        if (event.target === event.currentTarget) zoomed = false;
      }}
      onkeydown={(event) => {
        if (event.key === 'Escape') zoomed = false;
      }}
      tabindex="-1"
    >
      <div class="diagram-zoom-card">
        <div class="diagram-head">
          <strong class="diagram-title">{spec.title ?? '图形'}</strong>
          <div class="diagram-zoom-buttons">
            <button type="button" class="diagram-btn" onclick={() => (zoomed = false)}>复位</button>
            <button type="button" class="diagram-btn" onclick={() => (zoomed = false)}>关闭</button>
          </div>
        </div>
        <figure class="diagram-figure is-zoom">
          {@render figure()}
        </figure>
        {#if hasSteps}
          <p class="diagram-step-text">{overview ? '全图：先看完整关系，再点「下一步」分步演示' : spec.steps[stepIndex].label}</p>
          <div class="diagram-steps">
            <button type="button" class="diagram-btn" disabled={overview || (!hasOverview && stepIndex <= 0)} onclick={() => goStep(stepPosition - 1)}>上一步</button>
            <button type="button" class="diagram-btn" aria-pressed={playing} onclick={togglePlay}>
              {playing ? '暂停' : '播放'}
            </button>
            <button type="button" class="diagram-btn" disabled={!overview && stepIndex >= spec.steps.length - 1} onclick={() => goStep(stepPosition + 1)}>下一步</button>
            <span class="diagram-step-count">{overview ? `全图 · 共 ${spec.steps.length} 步` : `第 ${stepIndex + 1}/${spec.steps.length} 步`}</span>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .diagram-block {
    position: relative;
    margin: 0.85em 0;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--surface);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    overflow: visible;
    outline: none;
  }

  .diagram-block:focus-visible {
    border-color: var(--accent, #2f7d65);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #2f7d65) 18%, transparent);
  }

  .diagram-block.is-compact {
    padding: 8px;
  }

  .diagram-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .diagram-title {
    font-size: 13px;
    font-weight: 650;
    color: var(--ink);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .diagram-zoom-buttons {
    display: inline-flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .diagram-btn {
    border: 1px solid var(--rule);
    background: var(--paper, #f7f5ef);
    color: var(--ink-2);
    border-radius: 7px;
    padding: 3px 8px;
    font: inherit;
    font-size: 11.5px;
    line-height: 1.4;
    cursor: pointer;
    white-space: nowrap;
  }

  .diagram-btn:hover:not(:disabled) {
    background: var(--green-wash, #edf5f1);
    color: var(--green-800, #1e5c47);
  }

  .diagram-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .diagram-btn[aria-pressed='true'] {
    border-color: color-mix(in srgb, var(--accent, #2f7d65) 40%, transparent);
    background: var(--green-wash, #edf5f1);
    color: var(--green-800, #1e5c47);
  }

  .diagram-predict {
    margin: 0;
    padding: 6px 9px;
    border-radius: 8px;
    background: var(--surface-subtle, #f6f4ee);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.55;
  }

  .diagram-predict span {
    font-weight: 650;
    color: var(--ink);
  }

  .diagram-figure {
    margin: 0;
    min-width: 0;
    width: 100%;
  }

  .diagram-svg {
    display: block;
    width: 100%;
    height: auto;
    max-width: 100%;
    font-family: var(--sans, system-ui, sans-serif);
    overflow: hidden;
  }

  .diagram-caption {
    margin: 6px 4px 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .diagram-svg :global(text) {
    user-select: none;
  }

  .diagram-svg :global(text.masked) {
    font-weight: 700;
    fill: var(--ink-3, #667085);
  }

  .diagram-controls {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
  }

  .diagram-params {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .diagram-anim {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .diagram-anim-hint {
    font-size: 11px;
    color: var(--ink-3);
  }

  .diagram-param {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    color: var(--ink-2);
    min-width: 0;
  }

  .diagram-param-label {
    white-space: nowrap;
    font-weight: 550;
  }

  .diagram-param input[type='range'] {
    width: 100%;
    min-width: 0;
    accent-color: var(--accent, #2f7d65);
  }

  .diagram-param-value {
    min-width: 44px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .diagram-steps {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .diagram-step-count {
    margin-left: auto;
    font-size: 11px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .diagram-step-text {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink);
  }

  .diagram-step-detail {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .diagram-step-detail summary {
    cursor: pointer;
    color: var(--ink-2);
    font-weight: 550;
  }

  .diagram-step-detail p {
    margin: 4px 0 0;
  }

  .diagram-label-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
  }

  .diagram-hint-small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .diagram-zoom-layer {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 20px;
    background: rgba(15, 23, 20, 0.42);
    backdrop-filter: blur(4px);
  }

  .diagram-zoom-card {
    width: min(94vw, 980px);
    max-height: 92vh;
    overflow: auto;
    border-radius: 18px;
    background: var(--card, #fff);
    border: 1px solid var(--rule);
    box-shadow: 0 24px 60px -20px rgba(0, 0, 0, 0.4);
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .diagram-figure.is-zoom .diagram-svg {
    max-height: 70vh;
    width: auto;
    max-width: 100%;
    margin: 0 auto;
  }

  @media (max-width: 520px) {
    .diagram-param {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .diagram-param-label {
      grid-column: 1 / -1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .diagram-block,
    .diagram-btn {
      transition: none;
    }
  }
</style>
