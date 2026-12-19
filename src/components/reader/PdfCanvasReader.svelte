<script lang="ts">
  import { onDestroy } from 'svelte';
  import { sentenceAt, wordAtPoint } from '../../lib';
  import Icon from '../Icon.svelte';
  import { liquid } from '../glass/liquid';

  const THUMB_GLASS = { radius: 8, bezel: 7, refraction: 16, dispersion: 0.14, blur: 1.4, saturate: 1.5 };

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
    /** Controlled by the reader so the zoom capsule folds together with the other floating bars. */
    collapsed?: boolean;
    onToggleCollapsed?: () => void;
    /** In the reader, a collapsed zoom capsule is tucked away completely, not shown as a chip. */
    hideWhenCollapsed?: boolean;
  }

  let {
    data,
    page,
    title,
    onNumPages,
    onTextSelect,
    onWordClick,
    onPrevPage,
    onNextPage,
    collapsed = $bindable(false),
    onToggleCollapsed,
    hideWhenCollapsed = false
  }: Props = $props();

  type FitMode = 'fit-width' | 'fit-page' | 'manual';
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 4.0;
  const ZOOM_STEP = 0.15;

  let viewportEl = $state<HTMLElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let textLayerEl = $state<HTMLElement | null>(null);
  let vTrackEl = $state<HTMLElement | null>(null);
  let hTrackEl = $state<HTMLElement | null>(null);

  // Custom glass scroll slider (replaces the native scrollbar inside the PDF viewport).
  let thumbTop = $state(0);
  let thumbHeight = $state(64);
  let vScrollable = $state(false);
  let vDragging = $state(false);
  let vVisible = $state(false);
  let hThumbLeft = $state(0);
  let hThumbWidth = $state(56);
  let hScrollable = $state(false);
  let hDragging = $state(false);
  let hVisible = $state(false);
  let scrollHideTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollRaf = 0;
  let pointerRaf = 0;
  let metricsRaf = 0;
  let scrollMetrics = { scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0, maxY: 0, maxX: 0 };
  let dragState = { axis: 'v' as 'v' | 'h', startPos: 0, startScroll: 0, range: 1, max: 0 };

  // A transient message-style reminder shown when the reader opens, never pinned at the bottom.
  let hintVisible = $state(false);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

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
    if (onToggleCollapsed) onToggleCollapsed();
    else collapsed = !collapsed;
  }

  function updateScrollMetrics() {
    const el = viewportEl;
    if (!el) return;
    const sh = el.scrollHeight;
    const ch = el.clientHeight;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const maxY = Math.max(0, sh - ch);
    const maxX = Math.max(0, sw - cw);
    scrollMetrics = { scrollHeight: sh, clientHeight: ch, scrollWidth: sw, clientWidth: cw, maxY, maxX };
    vScrollable = maxY > 2;
    if (vScrollable && vTrackEl) {
      const trackH = vTrackEl.clientHeight;
      thumbHeight = Math.max(44, Math.min(132, Math.round(trackH * (ch / Math.max(1, sh)))));
      const range = Math.max(1, trackH - thumbHeight);
      thumbTop = Math.round((el.scrollTop / maxY) * range);
    } else {
      thumbTop = 0;
    }

    hScrollable = maxX > 2;
    if (hScrollable && hTrackEl) {
      const trackW = hTrackEl.clientWidth;
      hThumbWidth = Math.max(44, Math.min(140, Math.round(trackW * (cw / Math.max(1, sw)))));
      const range = Math.max(1, trackW - hThumbWidth);
      hThumbLeft = Math.round((el.scrollLeft / maxX) * range);
    } else {
      hThumbLeft = 0;
    }
  }

  function scheduleScrollHide() {
    if (scrollHideTimer) clearTimeout(scrollHideTimer);
    scrollHideTimer = setTimeout(() => {
      scrollHideTimer = undefined;
      if (!vDragging) vVisible = false;
      if (!hDragging) hVisible = false;
    }, 1300);
  }

  function revealScrollbar() {
    updateScrollMetrics();
    if (vScrollable) vVisible = true;
    if (hScrollable) hVisible = true;
    scheduleScrollHide();
  }

  function handleViewportScroll() {
    // Coalesce scroll metrics + thumb updates into one animation frame to avoid layout thrash.
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      revealScrollbar();
    });
  }

  function handleViewportPointer(e: PointerEvent) {
    if (pointerRaf) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = 0;
      const el = viewportEl;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (clientX > rect.right - 32 || clientY > rect.bottom - 26) revealScrollbar();
    });
  }

  function startThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (!viewportEl) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    if (axis === 'v') {
      vDragging = true;
      const trackH = vTrackEl?.clientHeight ?? 1;
      dragState = {
        axis,
        startPos: e.clientY,
        startScroll: viewportEl.scrollTop,
        range: Math.max(1, trackH - thumbHeight),
        max: Math.max(0, viewportEl.scrollHeight - viewportEl.clientHeight)
      };
    } else {
      hDragging = true;
      const trackW = hTrackEl?.clientWidth ?? 1;
      dragState = {
        axis,
        startPos: e.clientX,
        startScroll: viewportEl.scrollLeft,
        range: Math.max(1, trackW - hThumbWidth),
        max: Math.max(0, viewportEl.scrollWidth - viewportEl.clientWidth)
      };
    }
    revealScrollbar();
  }

  function moveThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (!viewportEl) return;
    if (axis === 'v' ? !vDragging : !hDragging) return;
    const delta = (axis === 'v' ? e.clientY : e.clientX) - dragState.startPos;
    const next = dragState.startScroll + (delta / dragState.range) * dragState.max;
    const clamped = Math.max(0, Math.min(dragState.max, next));
    if (axis === 'v') viewportEl.scrollTop = clamped;
    else viewportEl.scrollLeft = clamped;
    if (!metricsRaf) {
      metricsRaf = requestAnimationFrame(() => {
        metricsRaf = 0;
        updateScrollMetrics();
      });
    }
  }

  function endThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (axis === 'v' ? !vDragging : !hDragging) return;
    if (axis === 'v') vDragging = false;
    else hDragging = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Already released.
    }
    revealScrollbar();
  }

  function showReadingHint() {
    hintVisible = true;
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintVisible = false;
      hintTimer = undefined;
    }, 6500);
  }

  $effect(() => {
    if (!loadingDoc && !errorMsg && numPages > 0) showReadingHint();
  });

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
    updateScrollMetrics();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              updateSize();
              updateScrollMetrics();
            }, 80);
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
        requestAnimationFrame(() => revealScrollbar());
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
    if (scrollMetrics.scrollHeight <= 0) updateScrollMetrics();
    const atBottom = scroller.scrollTop >= scrollMetrics.maxY - 2;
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

  onDestroy(() => {
    if (scrollHideTimer) clearTimeout(scrollHideTimer);
    if (hintTimer) clearTimeout(hintTimer);
    if (wheelResetTimer) clearTimeout(wheelResetTimer);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    if (pointerRaf) cancelAnimationFrame(pointerRaf);
    if (metricsRaf) cancelAnimationFrame(metricsRaf);
  });
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="pdf-reader-shell" aria-label={`原版 PDF：${title}`}>
  <!-- Collapsible floating zoom & rotation capsule -->
  {#if !(collapsed && hideWhenCollapsed)}
  <div class="pdf-zoom-capsule" class:is-collapsed={collapsed} role="toolbar" aria-label="PDF 缩放控制">
    {#if collapsed}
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
  {/if}

  <!-- Scrollable PDF canvas stage -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={viewportEl}
    class="pdf-viewport"
    role="region"
    aria-label={`PDF 页面：${title}`}
    onwheel={handleWheel}
    onscroll={handleViewportScroll}
    onpointermove={handleViewportPointer}
    onpointerenter={() => revealScrollbar()}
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

  </div>

  <!-- Glass scroll sliders (the native scrollbar is hidden) -->
  <div
    bind:this={vTrackEl}
    class="pdf-scrollbar-v"
    class:is-visible={vVisible || vDragging}
    aria-hidden="true"
  >
    {#if vScrollable}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="pdf-scroll-thumb is-v"
        class:is-dragging={vDragging}
        style:top="{thumbTop}px"
        style:height="{thumbHeight}px"
        use:liquid={THUMB_GLASS}
        onpointerdown={(e) => startThumbDrag('v', e)}
        onpointermove={(e) => moveThumbDrag('v', e)}
        onpointerup={(e) => endThumbDrag('v', e)}
        onpointercancel={(e) => endThumbDrag('v', e)}
      ></div>
    {/if}
  </div>
  <div
    bind:this={hTrackEl}
    class="pdf-scrollbar-h"
    class:is-visible={hVisible || hDragging}
    aria-hidden="true"
  >
    {#if hScrollable}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="pdf-scroll-thumb is-h"
        style:left="{hThumbLeft}px"
        style:width="{hThumbWidth}px"
        use:liquid={THUMB_GLASS}
        onpointerdown={(e) => startThumbDrag('h', e)}
        onpointermove={(e) => moveThumbDrag('h', e)}
        onpointerup={(e) => endThumbDrag('h', e)}
        onpointercancel={(e) => endThumbDrag('h', e)}
      ></div>
    {/if}
  </div>

  {#if hintVisible && !loadingDoc && !errorMsg && numPages > 0}
    <button
      type="button"
      class="pdf-footer-hint"
      title="点击关闭提示"
      onclick={() => {
        hintVisible = false;
        if (hintTimer) clearTimeout(hintTimer);
        hintTimer = undefined;
      }}
    >
      第 {page} / {numPages} 页 · ← → / PgUp PgDn 翻页 · 点击英文词查词 · 拖选摘录或翻译 · Ctrl + 滚轮缩放
    </button>
  {/if}
</div>

<style>
  .pdf-reader-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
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
    scrollbar-width: none;
    -ms-overflow-style: none;
    padding: 16px 14px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }

  .pdf-viewport::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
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

  .pdf-scrollbar-v {
    position: absolute;
    top: 54px;
    right: 4px;
    bottom: 18px;
    width: 16px;
    z-index: 15;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease;
  }

  .pdf-scrollbar-v.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .pdf-scrollbar-h {
    position: absolute;
    left: 16px;
    right: 22px;
    bottom: 5px;
    height: 14px;
    z-index: 15;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease;
  }

  .pdf-scrollbar-h.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .pdf-scroll-thumb {
    position: absolute;
    border-radius: 99px;
    --lg-tint: color-mix(in srgb, var(--primary) 26%, transparent);
    cursor: grab;
    touch-action: none;
  }

  .pdf-scroll-thumb.is-v {
    right: 1px;
    width: 14px;
  }

  .pdf-scroll-thumb.is-h {
    top: 2px;
    height: 10px;
  }

  .pdf-scroll-thumb::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 4px;
    height: 46%;
    min-height: 18px;
    max-height: 30px;
    transform: translate(-50%, -50%);
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.84);
    box-shadow: 0 0 0 1px rgba(19, 57, 106, 0.1);
  }

  .pdf-scroll-thumb.is-h::after {
    width: 46%;
    height: 4px;
    min-height: 0;
    max-height: none;
    max-width: 30px;
  }

  .pdf-scroll-thumb.is-dragging {
    cursor: grabbing;
  }

  .pdf-footer-hint {
    position: absolute;
    left: 50%;
    bottom: 18px;
    transform: translateX(-50%);
    z-index: 16;
    max-width: min(92%, 720px);
    padding: 8px 14px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
    line-height: 1.45;
    text-align: center;
    cursor: pointer;
    animation: pdf-hint-in 0.24s ease both;
  }

  @keyframes pdf-hint-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
  }

  :global(.immersive) .pdf-scrollbar-v {
    top: 12px;
    bottom: 12px;
  }

  @media (prefers-reduced-motion: reduce) {
    .pdf-scrollbar-v,
    .pdf-scrollbar-h {
      transition: none;
    }
    .pdf-footer-hint {
      animation: none;
    }
  }

  @media (prefers-reduced-transparency: reduce) {
    .pdf-scroll-thumb {
      --lg-tint: var(--primary-wash);
    }
  }
</style>
