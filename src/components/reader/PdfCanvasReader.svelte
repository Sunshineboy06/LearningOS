<script lang="ts">
  import { sentenceAt, wordAtPoint } from '../../lib';
  import Icon from '../Icon.svelte';

  export interface PdfRectBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }

  interface Props {
    data: ArrayBuffer;
    page: number;
    title: string;
    onNumPages?: (n: number) => void;
    onTextSelect?: (text: string, rect: PdfRectBox) => void;
    onWordClick?: (word: string, sentence: string, rect: PdfRectBox) => void;
    onPrevPage?: () => void;
    onNextPage?: () => void;
  }

  let { data, page, title, onNumPages, onTextSelect, onWordClick, onPrevPage, onNextPage }: Props = $props();

  type FitMode = 'fit-width' | 'fit-page' | 'manual';
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 4.0;
  const ZOOM_STEP = 0.15;
  const COLLAPSE_KEY = 'lo.pdfZoomCollapsed';

  function loadCollapsed(): boolean {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function saveCollapsed(val: boolean) {
    try {
      localStorage.setItem(COLLAPSE_KEY, val ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }

  let viewportEl = $state<HTMLElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let textLayerEl = $state<HTMLElement | null>(null);

  let loadingDoc = $state(true);
  let renderingPage = $state(false);
  let errorMsg = $state('');
  let numPages = $state(0);

  let fitMode = $state<FitMode>('fit-width');
  let manualScale = $state(1.0);
  let effectiveScale = $state(1.0);
  let rotation = $state(0);
  let pageCssWidth = $state(0);
  let pageCssHeight = $state(0);
  let containerWidth = $state(0);
  let containerHeight = $state(0);
  let zoomCollapsed = $state(loadCollapsed());

  // Loaded pdf.js module and active document proxy (non-reactive handles)
  type PdfJsModule = typeof import('pdfjs-dist');
  type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;
  type PdfRenderTask = import('pdfjs-dist').RenderTask;
  type PdfTextLayerInstance = import('pdfjs-dist').TextLayer;

  let pdfjsMod: PdfJsModule | null = null;
  let pdfDoc = $state.raw<PdfDocumentProxy | null>(null);
  let activeRenderTask: PdfRenderTask | null = null;
  let activeTextLayer: PdfTextLayerInstance | null = null;
  let renderSeq = 0;
  let lastPageForScroll = 0;

  // Wheel-to-turn state: accumulate at a page boundary and rate-limit page turns.
  let wheelAccum = 0;
  let wheelDir = 0;
  let wheelCooldownUntil = 0;
  let wheelResetTimer: ReturnType<typeof setTimeout> | null = null;

  // Pending scroll anchor to keep viewport stable across zoom changes
  interface ZoomAnchor {
    ratioX: number;
    ratioY: number;
    offsetX: number;
    offsetY: number;
  }
  let pendingAnchor: ZoomAnchor | null = null;

  let zoomPercent = $derived(Math.round(effectiveScale * 100));

  function clampScale(val: number): number {
    // Floor so fit-width/fit-page never round past the available box and spawn a scrollbar.
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.floor(val * 100) / 100));
  }

  function captureAnchor(clientX?: number, clientY?: number) {
    const scroller = viewportEl;
    if (!scroller || pageCssWidth <= 0 || pageCssHeight <= 0) return;
    const rect = scroller.getBoundingClientRect();
    const offsetX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const offsetY = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    const contentX = scroller.scrollLeft + offsetX;
    const contentY = scroller.scrollTop + offsetY;
    const ratioX = scroller.scrollWidth > 0 ? contentX / scroller.scrollWidth : 0.5;
    const ratioY = scroller.scrollHeight > 0 ? contentY / scroller.scrollHeight : 0.5;
    pendingAnchor = { ratioX, ratioY, offsetX, offsetY };
  }

  function restoreAnchor() {
    const anchor = pendingAnchor;
    pendingAnchor = null;
    const scroller = viewportEl;
    if (!anchor || !scroller) return;
    requestAnimationFrame(() => {
      if (!viewportEl) return;
      const targetLeft = anchor.ratioX * viewportEl.scrollWidth - anchor.offsetX;
      const targetTop = anchor.ratioY * viewportEl.scrollHeight - anchor.offsetY;
      viewportEl.scrollLeft = Math.max(0, Math.round(targetLeft));
      viewportEl.scrollTop = Math.max(0, Math.round(targetTop));
    });
  }

  function setFit(mode: FitMode) {
    captureAnchor();
    fitMode = mode;
  }

  function zoomBy(delta: number, clientX?: number, clientY?: number) {
    captureAnchor(clientX, clientY);
    const base = effectiveScale || manualScale || 1;
    manualScale = clampScale(base + delta);
    fitMode = 'manual';
  }

  function resetZoom() {
    captureAnchor();
    manualScale = 1.0;
    fitMode = 'fit-width';
  }

  function rotateClockwise() {
    captureAnchor();
    rotation = (rotation + 90) % 360;
  }

  function toggleCollapsed() {
    zoomCollapsed = !zoomCollapsed;
    saveCollapsed(zoomCollapsed);
  }

  // Track container dimensions via ResizeObserver for fit-width / fit-page
  $effect(() => {
    const el = viewportEl;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const updateSize = () => {
      // clientWidth/clientHeight exclude the scrollbar so fit-width never overflows by its width.
      if (el.clientWidth > 0) containerWidth = el.clientWidth;
      if (el.clientHeight > 0) containerHeight = el.clientHeight;
    };

    updateSize();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(updateSize, 80);
          })
        : null;
    ro?.observe(el);

    return () => {
      if (timer) clearTimeout(timer);
      ro?.disconnect();
    };
  });

  // Load PDF document whenever `data` changes
  $effect(() => {
    const rawBuffer = data;
    let cancelled = false;
    let loadingTask: ReturnType<PdfJsModule['getDocument']> | null = null;
    let loadedDoc: PdfDocumentProxy | null = null;

    loadingDoc = true;
    errorMsg = '';
    pdfDoc = null;

    void (async () => {
      try {
        if (!pdfjsMod) {
          const [pdfjs, worker] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url')
          ]);
          pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
          pdfjsMod = pdfjs;
        }
        if (cancelled) return;

        // Clone buffer before transfer so caller's ArrayBuffer is never detached
        const bytes = new Uint8Array(rawBuffer.slice(0));
        // Absolute URLs: the pdf.js worker resolves them relative to the worker script otherwise.
        const assetBase = new URL('./pdfjs/', document.baseURI).href;
        loadingTask = pdfjsMod.getDocument({
          data: bytes,
          cMapUrl: `${assetBase}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${assetBase}standard_fonts/`,
          wasmUrl: `${assetBase}wasm/`
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.destroy().catch(() => {});
          return;
        }
        loadedDoc = doc;
        pdfDoc = doc;
        numPages = doc.numPages;
        onNumPages?.(doc.numPages);
      } catch (err) {
        if (cancelled) return;
        errorMsg = err instanceof Error ? `无法加载 PDF：${err.message}` : '无法加载原版 PDF 文件';
      } finally {
        if (!cancelled) {
          loadingDoc = false;
        }
      }
    })();

    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
      activeRenderTask = null;
      activeTextLayer?.cancel();
      activeTextLayer = null;
      if (loadedDoc) {
        void loadedDoc.destroy().catch(() => {});
      } else if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  });

  // Render active page to offscreen canvas + TextLayer
  $effect(() => {
    const doc = pdfDoc;
    const mod = pdfjsMod;
    const targetCanvas = canvasEl;
    const targetTextLayer = textLayerEl;
    const currentPage = Math.max(1, Math.min(page, doc?.numPages ?? Math.max(1, page)));
    const mode = fitMode;
    const userScale = manualScale;
    const rot = rotation;
    const cw = containerWidth;
    const ch = containerHeight;

    if (!doc || !mod || !targetCanvas || !targetTextLayer) return;

    // A page turn always starts at the top-left of the new page; zoom changes keep their anchor.
    if (currentPage !== lastPageForScroll) {
      lastPageForScroll = currentPage;
      pendingAnchor = null;
      if (viewportEl) {
        viewportEl.scrollTop = 0;
        viewportEl.scrollLeft = 0;
      }
    }

    const seq = ++renderSeq;
    let cancelled = false;

    activeRenderTask?.cancel();
    activeRenderTask = null;
    activeTextLayer?.cancel();
    activeTextLayer = null;

    renderingPage = true;
    errorMsg = '';

    void (async () => {
      try {
        const pdfPage = await doc.getPage(currentPage);
        if (cancelled || seq !== renderSeq) return;

        const baseViewport = pdfPage.getViewport({ scale: 1, rotation: rot });
        const padX = 36;
        const padY = 44;
        const availW = Math.max(240, (cw || 760) - padX);
        const availH = Math.max(240, (ch || 640) - padY);

        let computedScale = userScale;
        if (mode === 'fit-width') {
          computedScale = clampScale(availW / Math.max(1, baseViewport.width));
        } else if (mode === 'fit-page') {
          const sx = availW / Math.max(1, baseViewport.width);
          const sy = availH / Math.max(1, baseViewport.height);
          computedScale = clampScale(Math.min(sx, sy));
        } else {
          computedScale = clampScale(userScale);
        }

        effectiveScale = computedScale;
        const viewport = pdfPage.getViewport({ scale: computedScale, rotation: rot });
        // Supersample on 1x displays so vector text and scanned pages stay crisp.
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.5);
        const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));

        // Render onto an offscreen canvas first to eliminate flicker on zoom/page turn
        const offscreen = document.createElement('canvas');
        offscreen.width = pixelWidth;
        offscreen.height = pixelHeight;

        const renderTask = pdfPage.render({
          canvas: offscreen,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });
        activeRenderTask = renderTask;
        await renderTask.promise;

        if (cancelled || seq !== renderSeq) return;

        // Atomically commit offscreen pixels onto the visible canvas
        pageCssWidth = Math.round(viewport.width);
        pageCssHeight = Math.round(viewport.height);
        targetCanvas.width = pixelWidth;
        targetCanvas.height = pixelHeight;
        targetCanvas.style.width = `${pageCssWidth}px`;
        targetCanvas.style.height = `${pageCssHeight}px`;

        const visibleCtx = targetCanvas.getContext('2d');
        if (visibleCtx) {
          visibleCtx.clearRect(0, 0, pixelWidth, pixelHeight);
          visibleCtx.drawImage(offscreen, 0, 0);
        }

        // Render transparent TextLayer for native text selection & English word lookup
        targetTextLayer.replaceChildren();
        targetTextLayer.style.setProperty('--scale-factor', String(computedScale));
        targetTextLayer.style.setProperty('--total-scale-factor', String(computedScale));
        targetTextLayer.style.width = `${pageCssWidth}px`;
        targetTextLayer.style.height = `${pageCssHeight}px`;

        const textContent = await pdfPage.getTextContent();
        if (cancelled || seq !== renderSeq) return;

        const layer = new mod.TextLayer({
          textContentSource: textContent,
          container: targetTextLayer,
          viewport
        });
        activeTextLayer = layer;
        await layer.render();

        if (cancelled || seq !== renderSeq) return;
        restoreAnchor();
      } catch (err) {
        if (cancelled || seq !== renderSeq) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
        errorMsg = err instanceof Error ? `渲染第 ${currentPage} 页失败：${err.message}` : '渲染 PDF 页面失败';
      } finally {
        if (!cancelled && seq === renderSeq) {
          renderingPage = false;
        }
      }
    })();

    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
      activeRenderTask = null;
      activeTextLayer?.cancel();
      activeTextLayer = null;
    };
  });

  function handleWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.12 : -0.12;
      zoomBy(step, e.clientX, e.clientY);
      return;
    }

    const scroller = viewportEl;
    if (!scroller || e.deltaY === 0) return;

    const dir = e.deltaY > 0 ? 1 : -1;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    const atTop = scroller.scrollTop <= 2;
    const canTurn = dir > 0 ? atBottom && page < numPages : atTop && page > 1;
    if (!canTurn) {
      wheelAccum = 0;
      wheelDir = 0;
      return;
    }

    e.preventDefault();
    const now = performance.now();
    if (now < wheelCooldownUntil) return;

    if (wheelDir !== dir) {
      wheelDir = dir;
      wheelAccum = 0;
    }
    wheelAccum += Math.abs(e.deltaY);
    if (wheelResetTimer) clearTimeout(wheelResetTimer);
    wheelResetTimer = setTimeout(() => {
      wheelAccum = 0;
      wheelDir = 0;
    }, 240);

    if (wheelAccum >= 60) {
      wheelAccum = 0;
      wheelCooldownUntil = now + 550;
      if (dir > 0) onNextPage?.();
      else onPrevPage?.();
    }
  }

  function isTypingTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return (
      !!el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable)
    );
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (isTypingTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomBy(-ZOOM_STEP);
    } else if (e.key === '0') {
      e.preventDefault();
      resetZoom();
    }
  }

  function toRectBox(r: DOMRect): PdfRectBox {
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height
    };
  }

  function handleTextLayerPointerUp() {
    if (!textLayerEl) return;
    requestAnimationFrame(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!textLayerEl?.contains(range.startContainer) || !textLayerEl.contains(range.endContainer)) {
        return;
      }
      const text = sel.toString().replace(/\s+/g, ' ').trim();
      if (!text || text.length < 2) return;
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      onTextSelect?.(text, toRectBox(rect));
    });
  }

  function extractSentenceAroundSpan(node: Text, offset: number): string {
    if (!textLayerEl) return sentenceAt(node.data, offset);
    // Combine nearby text spans on the page for natural English sentence context
    const spans = Array.from(textLayerEl.querySelectorAll('span'));
    const parentSpan = node.parentElement?.closest('span');
    const idx = parentSpan ? spans.indexOf(parentSpan) : -1;
    if (idx < 0) return sentenceAt(node.data, offset);

    const startIdx = Math.max(0, idx - 8);
    const endIdx = Math.min(spans.length - 1, idx + 8);
    let combined = '';
    let caretPos = 0;

    for (let i = startIdx; i <= endIdx; i++) {
      const s = spans[i].textContent ?? '';
      if (i === idx) {
        caretPos = combined.length + Math.min(offset, s.length);
      }
      combined += (combined && !combined.endsWith(' ') && !s.startsWith(' ') ? ' ' : '') + s;
    }

    return sentenceAt(combined, caretPos) || node.data;
  }

  function handleTextLayerClick(e: MouseEvent) {
    if (!textLayerEl || !onWordClick) return;
    const selText = window.getSelection()?.toString().trim() ?? '';
    if (selText.length > 0) return;

    const hit = wordAtPoint(e.clientX, e.clientY, textLayerEl);
    if (!hit) return;

    const range = document.createRange();
    range.setStart(hit.node, hit.start);
    range.setEnd(hit.node, hit.end);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const sentence = extractSentenceAroundSpan(hit.node, hit.start);
    onWordClick(hit.word, sentence, toRectBox(rect));
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="pdf-reader-shell" aria-label={`原版 PDF：${title}`}>
  <!-- Collapsible floating zoom & rotation capsule -->
  <div class="pdf-zoom-capsule" class:is-collapsed={zoomCollapsed} role="toolbar" aria-label="PDF 缩放控制">
    {#if zoomCollapsed}
      <button
        type="button"
        class="capsule-pill-toggle"
        title="展开缩放控制（+ / - / 0 / Ctrl+滚轮）"
        aria-expanded="false"
        onclick={toggleCollapsed}
      >
        <span class="zoom-readout">{zoomPercent}%</span>
        <Icon name="chevron-down" size={13} />
      </button>
    {:else}
      <button
        type="button"
        class="capsule-btn"
        class:is-active={fitMode === 'fit-page'}
        title="整页显示"
        onclick={() => setFit('fit-page')}
      >
        整页
      </button>
      <button
        type="button"
        class="capsule-btn"
        class:is-active={fitMode === 'fit-width'}
        title="适合宽度 (0)"
        onclick={() => setFit('fit-width')}
      >
        适宽
      </button>

      <span class="capsule-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="缩小 (-)"
        title="缩小 (-)"
        disabled={effectiveScale <= ZOOM_MIN + 0.01}
        onclick={() => zoomBy(-ZOOM_STEP)}
      >
        <Icon name="minus" size={13} />
      </button>
      <button
        type="button"
        class="zoom-readout-btn"
        title="重置缩放 (0)"
        onclick={resetZoom}
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="放大 (+)"
        title="放大 (+)"
        disabled={effectiveScale >= ZOOM_MAX - 0.01}
        onclick={() => zoomBy(ZOOM_STEP)}
      >
        <Icon name="plus" size={13} />
      </button>

      <span class="capsule-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="顺时针旋转 90 度"
        title="顺时针旋转 90°"
        onclick={rotateClockwise}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>
      </button>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="折叠缩放控制条"
        title="收起缩放胶囊"
        aria-expanded="true"
        onclick={toggleCollapsed}
      >
        <Icon name="chevron-up" size={13} />
      </button>
    {/if}
  </div>

  <!-- Scrollable PDF canvas stage -->
  <div
    bind:this={viewportEl}
    class="pdf-viewport"
    onwheel={handleWheel}
  >
    {#if errorMsg}
      <div class="pdf-state-card">
        <p class="alert alert-error" role="alert">{errorMsg}</p>
      </div>
    {:else if loadingDoc}
      <div class="pdf-state-card" role="status">
        <span class="pdf-spinner" aria-hidden="true"></span>
        <span>正在解析原版 PDF…</span>
      </div>
    {/if}

    <div
      class="pdf-page-frame"
      class:is-hidden={loadingDoc || Boolean(errorMsg)}
      style={pageCssWidth > 0 ? `width: ${pageCssWidth}px; height: ${pageCssHeight}px;` : ''}
    >
      <canvas bind:this={canvasEl} class="pdf-canvas"></canvas>

      <!-- Transparent TextLayer enables native selection & English click-to-lookup -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        bind:this={textLayerEl}
        class="textLayer pdf-text-layer"
        onpointerup={handleTextLayerPointerUp}
        onclick={handleTextLayerClick}
      ></div>

      {#if renderingPage && !loadingDoc}
        <div class="pdf-page-loading" role="status" aria-label="正在渲染页面">
          <span class="pdf-spinner" aria-hidden="true"></span>
        </div>
      {/if}
    </div>

    {#if !loadingDoc && !errorMsg && numPages > 0}
      <div class="pdf-footer-hint">
        第 {page} / {numPages} 页 · ← → / PgUp PgDn 翻页 · 点击英文词查词 · 拖选摘录或翻译 · Ctrl + 滚轮缩放
      </div>
    {/if}
  </div>
</div>

<style>
  .pdf-reader-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 520px;
    background: color-mix(in srgb, var(--paper) 78%, var(--rule));
    border-radius: 10px;
    overflow: hidden;
  }

  .pdf-zoom-capsule {
    position: absolute;
    top: 12px;
    right: 14px;
    z-index: 12;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--card) 92%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    font-size: 12px;
    color: var(--ink-2);
  }

  .capsule-pill-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 99px;
    color: var(--ink);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .capsule-pill-toggle:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .capsule-btn {
    padding: 4px 9px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .capsule-btn:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .capsule-btn.is-active {
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .capsule-icon-btn {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    color: var(--ink-2);
  }

  .capsule-icon-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .zoom-readout-btn {
    min-width: 44px;
    padding: 3px 6px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    text-align: center;
  }

  .zoom-readout-btn:hover {
    background: var(--paper-2);
  }

  .capsule-sep {
    width: 1px;
    height: 15px;
    background: var(--rule);
    margin: 0 2px;
  }

  .pdf-viewport {
    flex: 1;
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    padding: 18px 18px 92px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }

  .pdf-state-card {
    margin: auto;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 16px 22px;
    border-radius: 12px;
    background: var(--card);
    border: 1px solid var(--rule);
    color: var(--ink-2);
    font-size: 13.5px;
    box-shadow: var(--shadow);
  }

  .pdf-page-frame {
    position: relative;
    background: #ffffff;
    border-radius: 4px;
    box-shadow: 0 12px 34px -16px rgba(15, 20, 30, 0.35), 0 0 0 1px rgba(0, 0, 0, 0.08);
    flex-shrink: 0;
    overflow: hidden;
  }

  .pdf-page-frame.is-hidden {
    display: none;
  }

  .pdf-canvas {
    display: block;
    user-select: none;
  }

  /* pdf.js v5 TextLayer alignment rules */
  .pdf-text-layer {
    position: absolute;
    inset: 0;
    overflow: hidden;
    line-height: 1;
    text-size-adjust: none;
    forced-color-adjust: none;
    transform-origin: 0 0;
    z-index: 2;
    --min-font-size: 1;
    --text-scale-factor: calc(var(--total-scale-factor, 1) * var(--min-font-size));
    --min-font-size-inv: calc(1 / var(--min-font-size));
  }

  .pdf-text-layer :global(:is(span, br)) {
    color: transparent;
    position: absolute;
    white-space: pre;
    cursor: text;
    transform-origin: 0% 0%;
  }

  .pdf-text-layer :global(> :not(.markedContent)),
  .pdf-text-layer :global(.markedContent span:not(.markedContent)) {
    z-index: 1;
    --font-height: 0;
    font-size: calc(var(--text-scale-factor) * var(--font-height));
    --scale-x: 1;
    --rotate: 0deg;
    transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
  }

  .pdf-text-layer :global(.markedContent) {
    display: contents;
  }

  .pdf-text-layer :global(::selection) {
    background: color-mix(in srgb, var(--green-500) 28%, transparent);
  }

  .pdf-text-layer :global(br::selection) {
    background: transparent;
  }

  .pdf-page-loading {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 5;
    padding: 6px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--card) 90%, transparent);
    border: 1px solid var(--rule);
    display: grid;
    place-items: center;
  }

  .pdf-spinner {
    width: 15px;
    height: 15px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: pdf-spin 0.7s linear infinite;
  }

  @keyframes pdf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .pdf-footer-hint {
    font-size: 12px;
    color: var(--ink-3);
    text-align: center;
    padding-bottom: 8px;
  }
</style>
