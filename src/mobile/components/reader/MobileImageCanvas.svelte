<script module lang="ts">
  export const MOBILE_IMAGE_ZOOM_MIN = 0.75;
  export const MOBILE_IMAGE_ZOOM_MAX = 3;
  export const MOBILE_IMAGE_ZOOM_STEP = 0.25;

  export function clampMobileImageZoom(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(
      MOBILE_IMAGE_ZOOM_MAX,
      Math.max(MOBILE_IMAGE_ZOOM_MIN, Math.round(value * 100) / 100)
    );
  }
</script>

<script lang="ts">
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import { androidBridge } from '../../bridge';
  import Icon from '../../../components/Icon.svelte';
  import * as libApi from '../../../lib';

  type BlobLike =
    | Blob
    | { data?: ArrayBuffer | ArrayBufferView; mimeType?: string; mime?: string; type?: string; blob?: Blob };

  interface Props {
    articleId?: string;
    blob?: BlobLike | null;
    title?: string;
    initialProgress?: number;
    toolbarLeading?: Snippet;
    onProgress?: (progress: number) => void;
  }

  let {
    articleId = '',
    blob = null,
    title = '',
    initialProgress = 0,
    toolbarLeading,
    onProgress
  }: Props = $props();

  function initialViewportWidth(): number {
    if (typeof window === 'undefined') return 1;
    const width = window.innerWidth || 0;
    return Math.max(1, Math.round(width));
  }

  let hostEl = $state<HTMLDivElement | null>(null);
  let scrollEl = $state<HTMLDivElement | null>(null);
  let containerW = $state(initialViewportWidth());
  let loadState = $state<'loading' | 'ready' | 'error'>('loading');
  let errorMsg = $state('');
  let imageSrc = $state('');
  let zoom = $state(1);
  let pinchZoom = $state<number | null>(null);
  let pinchOrigin = $state({ x: 0, y: 0 });
  let naturalSize = $state<{ width: number; height: number } | null>(null);

  let objectUrl: string | null = null;
  let loadSeq = 0;
  let lastProgress = -1;
  let pendingProgress = 0;
  let progressTimer: ReturnType<typeof setTimeout> | null = null;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let hadPinch = false;
  let touchCandidate: { x: number; y: number; at: number } | null = null;
  let lastTapAt = 0;
  let dragState: {
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null = null;

  function normalizeMaterialBlob(value: unknown): Blob | null {
    if (!value) return null;
    if (typeof Blob !== 'undefined' && value instanceof Blob) return value;
    const nested = (value as { blob?: unknown }).blob;
    if (typeof Blob !== 'undefined' && nested instanceof Blob) return nested;
    const record = value as {
      data?: ArrayBuffer | ArrayBufferView;
      mimeType?: string;
      mime?: string;
      type?: string;
    };
    if (!record || !record.data) return null;
    let buffer: ArrayBuffer;
    if (record.data instanceof ArrayBuffer) {
      buffer = record.data;
    } else if (ArrayBuffer.isView(record.data)) {
      const view = record.data;
      buffer = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
    } else {
      return null;
    }
    const type = record.mimeType || record.mime || record.type || 'image/*';
    return new Blob([buffer], { type });
  }

  async function readMaterialBlob(id: string): Promise<Blob | null> {
    if (!id) return null;
    const api = libApi as unknown as Record<string, unknown>;
    const getMaterialBlob = api.getMaterialBlob;
    if (typeof getMaterialBlob === 'function') {
      try {
        const direct = normalizeMaterialBlob(
          await (getMaterialBlob as (articleId: string) => Promise<unknown>)(id)
        );
        if (direct) return direct;
      } catch {
        // fall through to the bundled article blob getter
      }
    }
    const fallback = api.getArticleBlob;
    if (typeof fallback !== 'function') return null;
    try {
      return normalizeMaterialBlob(
        await (fallback as (articleId: string) => Promise<unknown>)(id)
      );
    } catch {
      return null;
    }
  }

  function releaseObjectUrl() {
    const url = objectUrl;
    objectUrl = null;
    if (!url) return;
    try {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    } catch {
      // revoking is best-effort
    }
    imageSrc = '';
  }

  function flushProgress() {
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }
    const id = articleId;
    const value = pendingProgress;
    if (!id || value <= 0) return;
    const api = libApi as unknown as Record<string, unknown>;
    const update = api.updateProgress;
    if (typeof update !== 'function') return;
    try {
      void Promise.resolve(
        (update as (articleId: string, progress: number) => unknown)(id, value)
      ).catch(() => {});
    } catch {
      // progress persistence is best-effort
    }
  }

  function scheduleProgressPersist() {
    if (progressTimer) return;
    progressTimer = setTimeout(() => {
      progressTimer = null;
      flushProgress();
    }, 400);
  }

  function reportProgress(value: number, persist: boolean) {
    const next = Math.min(1, Math.max(0, value));
    if (Math.abs(next - lastProgress) < 0.001) return;
    lastProgress = next;
    onProgress?.(next);
    if (persist) {
      pendingProgress = next;
      scheduleProgressPersist();
    }
  }

  function handleScroll() {
    const el = scrollEl;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const fraction = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 1;
    reportProgress(fraction, true);
  }

  function setZoom(next: number, haptic = true) {
    const clamped = clampMobileImageZoom(next);
    pinchZoom = null;
    if (Math.abs(clamped - zoom) < 0.001) return;
    zoom = clamped;
    if (haptic) androidBridge.haptic('selection');
  }

  function zoomIn() {
    setZoom(zoom + MOBILE_IMAGE_ZOOM_STEP);
  }

  function zoomOut() {
    setZoom(zoom - MOBILE_IMAGE_ZOOM_STEP);
  }

  function resetZoomToFit() {
    const changed = Math.abs(zoom - 1) > 0.001 || pinchZoom !== null;
    pinchZoom = null;
    zoom = 1;
    if (changed) androidBridge.haptic('selection');
  }

  function handleDoubleClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, label')) return;
    resetZoomToFit();
  }

  function handleImageLoad(e: Event) {
    const img = e.currentTarget as HTMLImageElement;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      naturalSize = { width: img.naturalWidth, height: img.naturalHeight };
    }
    if (initialProgress > 0.001 && untrack(() => lastProgress) < 0) {
      lastProgress = Math.min(1, Math.max(0, initialProgress));
      onProgress?.(lastProgress);
    }
  }

  function touchDistance(a: Touch, b: Touch): number {
    const dx = a.clientX - b.clientX;
    const dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function beginPinch(e: TouchEvent) {
    if (e.touches.length !== 2 || pinchStartDist > 0) return;
    const distance = touchDistance(e.touches[0], e.touches[1]);
    if (!(distance > 0)) return;
    hadPinch = true;
    pinchStartDist = distance;
    pinchStartZoom = zoom;
    const el = scrollEl;
    if (el) {
      const rect = el.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left + el.scrollLeft;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top + el.scrollTop;
      pinchOrigin = { x: Math.max(0, midX), y: Math.max(0, midY) };
    }
    pinchZoom = clampMobileImageZoom(zoom);
  }

  function updatePinch(e: TouchEvent) {
    if (e.touches.length !== 2 || pinchStartDist <= 0) return;
    e.preventDefault();
    const distance = touchDistance(e.touches[0], e.touches[1]);
    if (!(distance > 0)) return;
    pinchZoom = clampMobileImageZoom(pinchStartZoom * (distance / pinchStartDist));
  }

  function commitPinch() {
    const next = pinchZoom;
    pinchStartDist = 0;
    hadPinch = false;
    touchCandidate = null;
    lastTapAt = 0;
    if (next === null) return;
    const committed = clampMobileImageZoom(next);
    pinchZoom = null;
    if (Math.abs(committed - zoom) > 0.001) {
      zoom = committed;
      androidBridge.haptic('selection');
    }
  }

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length === 2) {
      touchCandidate = null;
      beginPinch(e);
      return;
    }
    if (e.touches.length === 1) {
      touchCandidate = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        at: Date.now()
      };
    }
  }

  function handleTouchMove(e: TouchEvent) {
    if (e.touches.length === 2) {
      if (pinchStartDist <= 0) beginPinch(e);
      updatePinch(e);
      return;
    }
    if (touchCandidate && e.touches.length === 1) {
      const dx = e.touches[0].clientX - touchCandidate.x;
      const dy = e.touches[0].clientY - touchCandidate.y;
      if (dx * dx + dy * dy > 100) touchCandidate = null;
    }
  }

  function handleTouchEnd(e: TouchEvent) {
    if (hadPinch) {
      if (e.touches.length < 2) commitPinch();
      return;
    }
    if (e.touches.length > 0) return;
    const candidate = touchCandidate;
    touchCandidate = null;
    if (!candidate) return;
    if (Date.now() - candidate.at > 300) return;
    const now = Date.now();
    if (lastTapAt > 0 && now - lastTapAt < 320) {
      lastTapAt = 0;
      resetZoomToFit();
    } else {
      lastTapAt = now;
    }
  }

  function handleTouchCancel(e: TouchEvent) {
    if (hadPinch && e.touches.length < 2) commitPinch();
    else {
      touchCandidate = null;
      pinchStartDist = 0;
    }
  }

  function handlePointerDown(e: PointerEvent) {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    if ((pinchZoom ?? zoom) <= 1.001) return;
    const el = scrollEl;
    if (!el) return;
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // pointer capture is best-effort
    }
  }

  function handlePointerMove(e: PointerEvent) {
    const drag = dragState;
    if (!drag || drag.pointerId !== e.pointerId || e.pointerType === 'touch') return;
    const el = scrollEl;
    if (!el) return;
    e.preventDefault();
    el.scrollLeft = drag.scrollLeft - (e.clientX - drag.startX);
    el.scrollTop = drag.scrollTop - (e.clientY - drag.startY);
  }

  function handlePointerUp(e: PointerEvent) {
    if (!dragState || dragState.pointerId !== e.pointerId) return;
    dragState = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {
      // already released
    }
  }

  $effect(() => {
    const el = hostEl;
    if (!el) return;
    const applyWidth = (widthInput?: number) => {
      const width = Math.round(widthInput && widthInput > 0 ? widthInput : el.clientWidth || 0);
      if (width > 0) containerW = width;
    };
    applyWidth();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      const onResize = () => applyWidth();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      const rect = entry?.contentRect;
      applyWidth(rect?.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    const direct = normalizeMaterialBlob(blob);
    const id = articleId;
    const seq = ++loadSeq;
    let disposed = false;

    releaseObjectUrl();
    loadState = 'loading';
    errorMsg = '';
    naturalSize = null;
    zoom = 1;
    pinchZoom = null;
    dragState = null;
    lastProgress = -1;
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }

    void (async () => {
      try {
        let source = direct;
        if (!source && id) source = await readMaterialBlob(id);
        if (disposed || seq !== loadSeq) return;
        if (!source) {
          loadState = 'error';
          errorMsg = '未找到图片原件，请重新导入或同步该资料。';
          return;
        }
        if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
          loadState = 'error';
          errorMsg = '当前环境不支持显示高清原图。';
          return;
        }
        const url = URL.createObjectURL(source);
        if (disposed || seq !== loadSeq) {
          try {
            if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
          return;
        }
        objectUrl = url;
        imageSrc = url;
        loadState = 'ready';
      } catch (err) {
        if (disposed || seq !== loadSeq) return;
        loadState = 'error';
        errorMsg = err instanceof Error ? `无法加载图片：${err.message}` : '无法加载原版图片';
      }
    })();

    return () => {
      disposed = true;
      if (seq === loadSeq) loadSeq += 1;
      releaseObjectUrl();
    };
  });

  onDestroy(() => {
    loadSeq += 1;
    dragState = null;
    releaseObjectUrl();
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }
    flushProgress();
  });

  const baseWidth = $derived(Math.max(1, containerW));
  const displayWidth = $derived(Math.max(1, Math.round(baseWidth * zoom)));
  const effectiveZoom = $derived(pinchZoom ?? zoom);
  const gestureScale = $derived(pinchZoom !== null && zoom > 0 ? pinchZoom / zoom : 1);
  const sheetStyle = $derived(
    `transform:${pinchZoom !== null ? `scale(${gestureScale.toFixed(4)})` : 'none'};transform-origin:${pinchOrigin.x}px ${pinchOrigin.y}px;`
  );
  const zoomPercent = $derived(Math.round(effectiveZoom * 100));
  const label = $derived(title ? `原版图片：${title}` : '原版图片');
  const canDrag = $derived(effectiveZoom > 1.001);
</script>

<div
  class="m-image-canvas"
  class:is-loading={loadState === 'loading'}
  class:is-error={loadState === 'error'}
  bind:this={hostEl}
  data-image-zoom={effectiveZoom.toFixed(2)}
  data-container-width={Math.round(containerW)}
  data-natural-width={naturalSize?.width ?? 0}
  data-natural-height={naturalSize?.height ?? 0}
  aria-label={label}
>
  <div class="m-image-toolbar" role="toolbar" aria-label="图片缩放">
    {#if toolbarLeading}
      <div class="m-image-leading">{@render toolbarLeading()}</div>
    {:else}
      <span class="m-image-caption">
        <Icon name="image" size={15} />
        <span>{loadState === 'ready' ? '高清原图' : '正在载入原图…'}</span>
      </span>
    {/if}
    <div class="m-image-zoomer">
      <button
        type="button"
        class="m-image-icon-btn m-pressable"
        aria-label="缩小"
        disabled={effectiveZoom <= MOBILE_IMAGE_ZOOM_MIN + 0.001}
        onclick={zoomOut}
      >
        <Icon name="minus" size={14} />
      </button>
      <button
        type="button"
        class="m-image-zoom-readout m-pressable"
        aria-label="重置缩放"
        onclick={resetZoomToFit}
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        class="m-image-icon-btn m-pressable"
        aria-label="放大"
        disabled={effectiveZoom >= MOBILE_IMAGE_ZOOM_MAX - 0.001}
        onclick={zoomIn}
      >
        <Icon name="plus" size={14} />
      </button>
    </div>
  </div>

  <div class="m-image-viewport">
    {#if loadState === 'error'}
      <div class="m-image-state is-error" role="alert">
        <Icon name="image" size={22} />
        <span>{errorMsg}</span>
      </div>
    {:else if loadState === 'loading'}
      <div class="m-image-state" role="status">
        <span class="m-image-spinner" aria-hidden="true"></span>
        <span>正在载入高清原图…</span>
      </div>
    {/if}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="m-image-scroll"
      class:is-hidden={loadState !== 'ready'}
      class:is-pinching={pinchZoom !== null}
      class:can-drag={canDrag}
      bind:this={scrollEl}
      role="region"
      aria-label="图片页面"
      onscroll={handleScroll}
      ondblclick={handleDoubleClick}
      ontouchstart={handleTouchStart}
      ontouchmove={handleTouchMove}
      ontouchend={handleTouchEnd}
      ontouchcancel={handleTouchCancel}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onpointercancel={handlePointerUp}
    >
      {#if imageSrc}
        <div class="m-image-sheet" style={sheetStyle}>
          <img
            class="m-image-el"
            src={imageSrc}
            alt={title || '原版图片'}
            draggable="false"
            style:width={`${displayWidth}px`}
            onload={handleImageLoad}
          />
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .m-image-canvas {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    color: var(--m-ink);
  }

  .m-image-toolbar {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: calc(var(--m-reader-safe-top, 0px) + 8px) var(--m-margin) 8px;
  }

  .m-image-leading {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-image-caption {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-image-zoomer {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-image-icon-btn,
  .m-image-zoom-readout {
    min-height: 36px;
    border: 1px solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-image-icon-btn {
    width: 36px;
    padding: 0;
  }

  .m-image-zoom-readout {
    min-width: 58px;
    padding: 0 8px;
    color: var(--m-ink);
    font-variant-numeric: tabular-nums;
  }

  .m-image-icon-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }

  .m-image-viewport {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .m-image-scroll {
    width: 100%;
    height: 100%;
    overflow: auto;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-x pan-y;
    overscroll-behavior: contain;
    padding: 0 0 calc(var(--m-reader-safe-bottom, 0px) + 64px);
    scrollbar-width: none;
  }

  .m-image-scroll::-webkit-scrollbar {
    display: none;
  }

  .m-image-scroll.is-hidden {
    visibility: hidden;
  }

  .m-image-scroll.can-drag {
    cursor: grab;
  }

  .m-image-scroll.can-drag:active {
    cursor: grabbing;
  }

  .m-image-sheet {
    width: fit-content;
    margin: 0 auto;
    will-change: transform;
  }

  .m-image-scroll.is-pinching .m-image-sheet {
    transition: none;
  }

  .m-image-el {
    display: block;
    height: auto;
    max-width: none;
    margin: 0 auto;
    background: #ffffff;
    user-select: none;
    -webkit-user-drag: none;
  }

  .m-image-state {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 40px);
    padding: 16px;
    border-radius: var(--m-radius-md);
    background: var(--m-surface-solid);
    border: 1px solid var(--m-rule-soft);
    box-shadow: var(--m-card-shadow);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    text-align: center;
    z-index: 2;
  }

  .m-image-state.is-error {
    color: var(--m-danger);
    background: var(--m-danger-wash);
  }

  .m-image-spinner {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--m-rule);
    border-top-color: var(--m-accent);
    animation: m-image-spin 0.8s linear infinite;
  }

  @keyframes m-image-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-image-spinner {
      animation: none;
    }
  }
</style>
