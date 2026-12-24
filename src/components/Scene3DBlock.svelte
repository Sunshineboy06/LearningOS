<script lang="ts">
  import { untrack } from 'svelte';
  import {
    compileDiagramExpression,
    downloadSvgFigure,
    formatDiagramNumber,
    interpolateDiagramText,
    projectScene3D,
    renderScene3DSvgString,
    safeFigureFilename,
    scene3DCameraForStep,
    scene3DParamsForStep,
    scene3DVisibleIdsForStep,
    type Scene3DCamera,
    type Scene3DProjection,
    type Scene3DSpec
  } from '../lib';

  interface Props {
    spec: Scene3DSpec;
    compact?: boolean;
  }

  let { spec, compact = false }: Props = $props();

  const W = 520;
  const H = 380;

  let stepIndex = $state(0);
  let paramValues = $state<Record<string, number>>(untrack(() => scene3DParamsForStep(spec, 0)));
  let camera = $state<Scene3DCamera>(untrack(() => scene3DCameraForStep(spec, 0)));
  let showAllLabels = $state(untrack(() => spec.density === 'detailed'));
  let labelsHidden = $state(false);
  let playing = $state(false);
  let zoomed = $state(false);
  let canvas: HTMLCanvasElement | undefined = $state();
  let canvasUnavailable = $state(false);

  interface SceneStepPlaybackFrame {
    phase: 'hold' | 'tween';
    step: number;
    startedAt: number | null;
    duration: number;
    fromParams: Record<string, number>;
    toParams: Record<string, number>;
    paramKeys: string[];
    fromCamera: Scene3DCamera;
    toCamera: Scene3DCamera;
    cameraChanged: boolean;
  }

  let playRaf = 0;
  let playFrame: SceneStepPlaybackFrame | null = null;

  const hasSteps = $derived(spec.steps.length > 0);
  const visibleIds = $derived(scene3DVisibleIdsForStep(spec, stepIndex));
  const interactiveParams = $derived(spec.params.filter((p) => p.interactive !== false));
  const hasViews = $derived(Boolean(spec.views?.length));

  function drawProjection(): Scene3DProjection {
    return projectScene3D(spec, {
      width: W,
      height: H,
      params: paramValues,
      visibleIds,
      camera,
      showAllLabels,
      showLabels: !labelsHidden
    });
  }

  function paint(ctx: CanvasRenderingContext2D, projection: Scene3DProjection) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    for (const poly of projection.polygons) {
      if (poly.points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(poly.points[0][0], poly.points[0][1]);
      for (let i = 1; i < poly.points.length; i++) ctx.lineTo(poly.points[i][0], poly.points[i][1]);
      ctx.closePath();
      ctx.globalAlpha = poly.opacity ?? 0.3;
      ctx.fillStyle = poly.fill ?? '#2f7d65';
      ctx.fill();
      if (poly.stroke) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = poly.stroke;
        ctx.lineWidth = poly.strokeWidth ?? 0.8;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const line of projection.lines) {
      if (line.points.length < 2) continue;
      ctx.strokeStyle = line.color;
      ctx.fillStyle = line.color;
      ctx.lineWidth = Math.max(0.8, line.width);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(line.dashed ? [5, 4] : []);
      ctx.beginPath();
      ctx.moveTo(line.points[0][0], line.points[0][1]);
      for (let i = 1; i < line.points.length; i++) ctx.lineTo(line.points[i][0], line.points[i][1]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (line.arrow) {
        drawArrow(ctx, line.points[line.points.length - 2], line.points[line.points.length - 1]);
        if (line.arrow === 'both') drawArrow(ctx, line.points[1], line.points[0]);
      }
    }
    for (const point of projection.points) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, point.radius, 0, Math.PI * 2);
      ctx.fillStyle = point.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    for (const label of projection.labels) {
      ctx.font = `${label.weight} ${label.size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textAlign = label.anchor === 'middle' ? 'center' : label.anchor === 'end' ? 'right' : 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeText(label.text, label.x, label.y);
      ctx.fillStyle = label.color ?? '#1d2420';
      ctx.fillText(label.text, label.x, label.y);
    }
  }

  function drawArrow(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number]) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const ux = dx / len;
    const uy = dy / len;
    const size = 7;
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(b[0] - ux * size - uy * size * 0.45, b[1] - uy * size + ux * size * 0.45);
    ctx.lineTo(b[0] - ux * size + uy * size * 0.45, b[1] - uy * size - ux * size * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  const projection = $derived.by(() => drawProjection());

  $effect(() => {
    const el = canvas;
    if (!el) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = el.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) {
      canvasUnavailable = true;
      return;
    }
    canvasUnavailable = false;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) {
      el.width = Math.round(W * dpr);
      el.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(ctx, projection);
  });

  $effect(() => {
    return () => cancelPlayRaf();
  });

  $effect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') zoomed = false;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  function resetCamera() {
    stopPlay();
    const base = scene3DCameraForStep(spec, stepIndex);
    camera = { ...base };
  }

  function resetAll() {
    stopPlay();
    stepIndex = 0;
    paramValues = scene3DParamsForStep(spec, 0);
    camera = { ...scene3DCameraForStep(spec, 0) };
    showAllLabels = spec.density === 'detailed';
    labelsHidden = false;
  }

  function exportSvg() {
    const svg = renderScene3DSvgString(spec, {
      width: W,
      height: H,
      params: paramValues,
      visibleIds,
      camera,
      showAllLabels,
      showLabels: !labelsHidden,
      background: '#ffffff'
    });
    downloadSvgFigure(svg, safeFigureFilename(spec.title, '三维图示'));
  }

  function reducedMotion(): boolean {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function easeInOut(t: number): number {
    return t * t * (3 - 2 * t);
  }

  function shortestYawDelta(from: number, to: number): number {
    return ((((to - from) % 360) + 540) % 360) - 180;
  }

  function stepDuration(index: number, fallback: number): number {
    const raw = spec.steps[index]?.duration;
    return clamp(typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback, 250, 12000);
  }

  function changedSceneParamKeys(from: Record<string, number>, to: Record<string, number>): string[] {
    return Object.keys(to).filter((key) => typeof from[key] === 'number' && Math.abs(from[key] - to[key]) > 1e-9);
  }

  function cancelPlayRaf() {
    if (playRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(playRaf);
    playRaf = 0;
    playFrame = null;
  }

  function stopPlay() {
    playing = false;
    cancelPlayRaf();
  }

  function goStep(next: number) {
    stopPlay();
    const index = clamp(next, 0, Math.max(0, spec.steps.length - 1));
    stepIndex = index;
    paramValues = scene3DParamsForStep(spec, index);
    const baseStepCamera = scene3DCameraForStep(spec, index);
    camera = { ...baseStepCamera };
  }

  function enterPlaybackStep(index: number, now: number) {
    stepIndex = index;
    const fromParams = { ...paramValues };
    const toParams = scene3DParamsForStep(spec, index);
    const paramKeys = changedSceneParamKeys(fromParams, toParams);
    const fromCamera = { ...camera };
    const toCamera = scene3DCameraForStep(spec, index);
    const cameraChanged =
      Math.abs(shortestYawDelta(fromCamera.yaw, toCamera.yaw)) > 1e-6 ||
      Math.abs(fromCamera.pitch - toCamera.pitch) > 1e-6 ||
      Math.abs(fromCamera.zoom - toCamera.zoom) > 1e-6;
    const duration = stepDuration(index, paramKeys.length || cameraChanged ? 1600 : 1400);
    if (paramKeys.length || cameraChanged) {
      playFrame = { phase: 'tween', step: index, startedAt: now, duration, fromParams, toParams, paramKeys, fromCamera, toCamera, cameraChanged };
      return;
    }
    paramValues = toParams;
    camera = { ...toCamera };
    playFrame = { phase: 'hold', step: index, startedAt: now, duration, fromParams: toParams, toParams, paramKeys: [], fromCamera: toCamera, toCamera, cameraChanged: false };
  }

  function tickStepPlayback(now: number) {
    const frame = playFrame;
    if (!frame || !playing) return;
    if (frame.startedAt === null) frame.startedAt = now;
    const elapsed = Math.max(0, now - frame.startedAt);
    const t = Math.min(1, elapsed / frame.duration);
    if (frame.phase === 'tween') {
      const eased = easeInOut(t);
      if (frame.paramKeys.length) {
        const values = { ...paramValues };
        for (const key of frame.paramKeys) values[key] = frame.fromParams[key] + (frame.toParams[key] - frame.fromParams[key]) * eased;
        paramValues = values;
      }
      if (frame.cameraChanged) {
        camera = {
          yaw: frame.fromCamera.yaw + shortestYawDelta(frame.fromCamera.yaw, frame.toCamera.yaw) * eased,
          pitch: frame.fromCamera.pitch + (frame.toCamera.pitch - frame.fromCamera.pitch) * eased,
          zoom: frame.fromCamera.zoom + (frame.toCamera.zoom - frame.fromCamera.zoom) * eased
        };
      }
      if (t < 1) {
        playRaf = requestAnimationFrame(tickStepPlayback);
        return;
      }
      paramValues = { ...frame.toParams };
      camera = { ...frame.toCamera };
      const last = spec.steps.length - 1;
      if (frame.step >= last) {
        stopPlay();
        return;
      }
      const linger = Math.max(300, Math.min(650, stepDuration(frame.step, 1400) * 0.3));
      playFrame = { phase: 'hold', step: frame.step, startedAt: now, duration: linger, fromParams: { ...paramValues }, toParams: { ...paramValues }, paramKeys: [], fromCamera: { ...camera }, toCamera: { ...camera }, cameraChanged: false };
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    if (t < 1) {
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    const last = spec.steps.length - 1;
    if (frame.step >= last) {
      stopPlay();
      return;
    }
    enterPlaybackStep(frame.step + 1, now);
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function startPlay() {
    if (!spec.steps.length || typeof requestAnimationFrame !== 'function') return;
    const last = spec.steps.length - 1;
    cancelPlayRaf();
    if (stepIndex >= last) {
      stepIndex = 0;
      paramValues = scene3DParamsForStep(spec, 0);
      camera = { ...scene3DCameraForStep(spec, 0) };
    }
    playing = true;
    const duration = stepDuration(stepIndex, 800);
    playFrame = { phase: 'hold', step: stepIndex, startedAt: null, duration, fromParams: { ...paramValues }, toParams: { ...paramValues }, paramKeys: [], fromCamera: { ...camera }, toCamera: { ...camera }, cameraChanged: false };
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function togglePlay() {
    if (playing) {
      stopPlay();
      return;
    }
    if (!spec.steps.length) return;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
      if (stepIndex < spec.steps.length - 1) goStep(stepIndex + 1);
      else goStep(0);
      return;
    }
    startPlay();
  }

  let autoplayStarted = false;
  $effect(() => {
    if (autoplayStarted || !hasSteps) return;
    autoplayStarted = true;
    if (spec.steps.some((step) => step.autoplay) && !reducedMotion() && typeof requestAnimationFrame === 'function') {
      if (stepIndex >= spec.steps.length - 1) {
        stepIndex = 0;
        paramValues = scene3DParamsForStep(spec, 0);
        camera = { ...scene3DCameraForStep(spec, 0) };
      }
      startPlay();
    }
  });

  function zoomBy(factor: number) {
    stopPlay();
    camera = { ...camera, zoom: clamp(camera.zoom * factor, 0.3, 4) };
  }

  function applyView(view: { yaw: number; pitch: number; zoom?: number }) {
    stopPlay();
    camera = { yaw: view.yaw, pitch: view.pitch, zoom: clamp(view.zoom ?? camera.zoom, 0.3, 4) };
  }

  function setParam(id: string, raw: string) {
    stopPlay();
    const value = Number(raw);
    if (Number.isFinite(value)) paramValues = { ...paramValues, [id]: value };
  }

  let drag: { pointerId: number; x: number; y: number; yaw: number; pitch: number } | null = null;

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    stopPlay();
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, yaw: camera.yaw, pitch: camera.pitch };
    (event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    camera = {
      yaw: drag.yaw + dx * 0.55,
      pitch: clamp(drag.pitch + dy * 0.45, -85, 85),
      zoom: camera.zoom
    };
  }

  function onPointerUp(event: PointerEvent) {
    if (drag && drag.pointerId === event.pointerId) {
      drag = null;
      try {
        (event.currentTarget as HTMLCanvasElement).releasePointerCapture(event.pointerId);
      } catch {
        // Pointer capture may already be released.
      }
    }
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const factor = event.deltaY > 0 ? 0.9 : 1.1;
    zoomBy(factor);
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stopPlay();
      camera = { ...camera, yaw: camera.yaw - 8 };
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stopPlay();
      camera = { ...camera, yaw: camera.yaw + 8 };
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      stopPlay();
      camera = { ...camera, pitch: clamp(camera.pitch + 6, -85, 85) };
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      stopPlay();
      camera = { ...camera, pitch: clamp(camera.pitch - 6, -85, 85) };
    } else if (event.key === '+' || event.key === '=') {
      zoomBy(1.1);
    } else if (event.key === '-' || event.key === '_') {
      zoomBy(0.9);
    } else if (event.key === 'r' || event.key === 'R') {
      resetCamera();
    }
  }

  function text(template: string): string {
    return interpolateDiagramText(template, (expr) => {
      try {
        const fn = compileDiagramExpression(expr, Object.keys(paramValues));
        return fn(paramValues);
      } catch {
        return NaN;
      }
    });
  }

  const hiddenLabelCount = $derived(projection.hiddenLabelCount);

  const fallbackSvg = $derived.by(() => {
    if (!canvasUnavailable) return '';
    return renderScene3DSvgString(spec, { width: W, height: H, params: paramValues, visibleIds, camera, showAllLabels, showLabels: !labelsHidden, background: '#ffffff' });
  });

  const stepLabel = $derived(hasSteps ? (spec.steps[stepIndex]?.label ?? '') : '');
  const stepDetail = $derived(hasSteps ? (spec.steps[stepIndex]?.detail ?? '') : '');
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="scene-block"
  class:is-compact={compact}
  class:is-zoomed={zoomed}
  role="application"
  aria-label={spec.title ? `三维交互图形：${spec.title}` : '三维交互图形'}
  tabindex="0"
  onkeydown={onKeydown}
>
  <div class="scene-head">
    {#if spec.title}<strong class="scene-title">{spec.title}</strong>{:else}<span></span>{/if}
    <div class="scene-head-actions">
      {#if !zoomed}
        <button type="button" class="scene-btn" onclick={() => (zoomed = true)}>放大</button>
      {/if}
      <button type="button" class="scene-btn" onclick={exportSvg}>下载 SVG</button>
      <button type="button" class="scene-btn" onclick={resetAll}>复位</button>
      {#if zoomed}
        <button type="button" class="scene-btn" onclick={() => (zoomed = false)}>关闭</button>
      {/if}
    </div>
  </div>

  {#if spec.predict}
    <p class="scene-predict"><span>先想一想：</span>{text(spec.predict)}</p>
  {/if}

  <figure class="scene-figure">
    <div class="scene-stage">
      {#if canvasUnavailable}
        <img class="scene-fallback" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(fallbackSvg)}`} alt={spec.title ?? '三维教学图'} />
      {:else}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <canvas
          bind:this={canvas}
          class="scene-canvas"
          style={`aspect-ratio: ${W} / ${H};`}
          aria-label={spec.title ? `${spec.title}（可拖动旋转）` : '三维场景（可拖动旋转）'}
          onpointerdown={onPointerDown}
          onpointermove={onPointerMove}
          onpointerup={onPointerUp}
          onpointercancel={onPointerUp}
          onwheel={onWheel}
          ondblclick={resetCamera}
        ></canvas>
        <span class="scene-drag-badge" aria-hidden="true">拖动旋转视角</span>
      {/if}
    </div>
    <figcaption class="scene-caption">
      {#if spec.caption}{text(spec.caption)}{:else}拖动画面旋转视角，双击或按 R 复位。{/if}
    </figcaption>
  </figure>

  <div class="scene-toolbar">
    <span class="scene-hint">滚轮缩放 · 方向键微调</span>
    <div class="scene-toolbar-actions">
      <button type="button" class="scene-btn" onclick={resetCamera}>默认视角</button>
      <button type="button" class="scene-btn" aria-label="缩小" onclick={() => zoomBy(0.9)}>−</button>
      <span class="scene-zoom-value">{Math.round(camera.zoom * 100)}%</span>
      <button type="button" class="scene-btn" aria-label="放大视角" onclick={() => zoomBy(1.1)}>＋</button>
      {#if spec.elements.some((el) => el.label !== undefined) || hiddenLabelCount > 0}
        <button type="button" class="scene-btn" aria-pressed={labelsHidden} onclick={() => (labelsHidden = !labelsHidden)}>
          {labelsHidden ? '显示标注' : '隐藏标注'}
        </button>
        {#if hiddenLabelCount > 0 && !labelsHidden}
          <button type="button" class="scene-btn" aria-pressed={showAllLabels} onclick={() => (showAllLabels = !showAllLabels)}>
            {showAllLabels ? '简洁标注' : `显示全部标注（+${hiddenLabelCount}）`}
          </button>
        {/if}
      {/if}
    </div>
  </div>

  <div class="scene-controls">
    {#if hasViews}
      <div class="scene-views" role="group" aria-label="预设视角">
        {#each spec.views ?? [] as view, index (`${view.label ?? ''}:${index}`)}
          <button type="button" class="scene-btn" onclick={() => applyView(view)}>{view.label ?? `视角 ${index + 1}`}</button>
        {/each}
      </div>
    {/if}

    {#if interactiveParams.length > 0}
      <div class="scene-params">
        {#each interactiveParams as param (param.id)}
          <label class="scene-param">
            <span class="scene-param-label">{param.label}</span>
            <input
              type="range"
              min={param.min}
              max={param.max}
              step={param.step ?? (param.max - param.min) / 100}
              value={paramValues[param.id] ?? param.value}
              aria-label={param.label}
              oninput={(event) => setParam(param.id, event.currentTarget.value)}
            />
            <span class="scene-param-value">{formatDiagramNumber(paramValues[param.id] ?? param.value)}{param.unit ?? ''}</span>
          </label>
        {/each}
      </div>
    {/if}

    {#if hasSteps}
      <div class="scene-steps">
        <button type="button" class="scene-btn" disabled={stepIndex <= 0} onclick={() => goStep(stepIndex - 1)}>上一步</button>
        <button type="button" class="scene-btn" aria-pressed={playing} onclick={togglePlay}>{playing ? '暂停' : '播放'}</button>
        <button type="button" class="scene-btn" disabled={stepIndex >= spec.steps.length - 1} onclick={() => goStep(stepIndex + 1)}>下一步</button>
        <span class="scene-step-count">第 {stepIndex + 1}/{spec.steps.length} 步</span>
      </div>
      <p class="scene-step-text" role="status">{stepLabel}</p>
      {#if stepDetail}
        <details class="scene-step-detail">
          <summary>步骤说明</summary>
          <p>{stepDetail}</p>
        </details>
      {/if}
    {/if}
  </div>
</div>

<style>
  .scene-block {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px 12px;
    border: 1px solid var(--rule, #e4e7e2);
    border-radius: 14px;
    background: var(--card, #fff);
    min-width: 0;
  }

  .scene-block.is-compact {
    padding: 8px 10px 10px;
  }

  .scene-block.is-zoomed {
    position: fixed;
    inset: 24px;
    z-index: 80;
    max-height: calc(100vh - 48px);
    overflow: auto;
    padding: 16px 20px 18px;
    border-radius: 18px;
    box-shadow: 0 24px 60px -18px rgba(0, 0, 0, 0.45), 0 0 0 100vmax rgba(15, 23, 20, 0.4);
    background: var(--card, #fff);
  }

  .scene-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .scene-title {
    font-size: 13px;
    font-weight: 650;
    color: var(--ink, #1d2420);
    line-height: 1.45;
  }

  .scene-head-actions,
  .scene-toolbar-actions,
  .scene-views,
  .scene-steps {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .scene-btn {
    appearance: none;
    border: 1px solid var(--rule, #dde2dc);
    background: var(--card, #fff);
    color: var(--ink-2, #4b5563);
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11.5px;
    line-height: 1.35;
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
  }

  .scene-btn:hover:not(:disabled) {
    border-color: var(--accent, #2f7d65);
    color: var(--accent, #2f7d65);
  }

  .scene-btn[aria-pressed='true'] {
    background: var(--accent-soft, #edf5f1);
    border-color: var(--accent, #2f7d65);
    color: var(--accent, #2f7d65);
  }

  .scene-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .scene-predict {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-2, #4b5563);
  }

  .scene-predict span {
    font-weight: 650;
    color: var(--ink, #1d2420);
  }

  .scene-figure {
    margin: 0;
    min-width: 0;
  }

  .scene-stage {
    position: relative;
    width: 100%;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--rule, #e4e7e2);
    background: #fff;
  }

  .scene-drag-badge {
    position: absolute;
    left: 10px;
    bottom: 9px;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid rgba(29, 36, 32, 0.08);
    background: rgba(255, 255, 255, 0.82);
    color: var(--ink-3, #667085);
    font-size: 10.5px;
    line-height: 1.4;
    letter-spacing: 0.01em;
    pointer-events: none;
    backdrop-filter: blur(6px);
  }

  .scene-canvas,
  .scene-fallback {
    display: block;
    width: 100%;
    height: auto;
    max-width: 100%;
    touch-action: none;
    cursor: grab;
    user-select: none;
  }

  .scene-canvas:active {
    cursor: grabbing;
  }

  .scene-fallback {
    aspect-ratio: 520 / 380;
  }

  .scene-caption {
    margin: 6px 4px 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-2, #4b5563);
  }

  .scene-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px 10px;
  }

  .scene-hint {
    font-size: 11px;
    color: var(--ink-3, #667085);
  }

  .scene-zoom-value {
    font-size: 11px;
    color: var(--ink-3, #667085);
    min-width: 38px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .scene-controls {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .scene-params {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .scene-param {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    color: var(--ink-2, #4b5563);
    min-width: 0;
  }

  .scene-param-label {
    white-space: nowrap;
    font-weight: 550;
  }

  .scene-param input[type='range'] {
    width: 100%;
    min-width: 0;
    accent-color: var(--accent, #2f7d65);
  }

  .scene-param-value {
    min-width: 44px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--ink, #1d2420);
  }

  .scene-step-count {
    margin-left: auto;
    font-size: 11px;
    color: var(--ink-3, #667085);
    white-space: nowrap;
  }

  .scene-step-text {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink, #1d2420);
  }

  .scene-step-detail {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3, #667085);
  }

  .scene-step-detail summary {
    cursor: pointer;
    color: var(--ink-2, #4b5563);
    font-weight: 550;
  }

  .scene-step-detail p {
    margin: 4px 0 0;
  }

  @media (max-width: 520px) {
    .scene-param {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .scene-param-label {
      grid-column: 1 / -1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .scene-btn {
      transition: none;
    }
  }
</style>