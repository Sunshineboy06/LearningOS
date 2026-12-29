<script lang="ts">
  import { untrack } from 'svelte';
  import { sentenceAt, wordAtPoint } from '../../lib';

  export interface PdfRectBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }

  type PdfJsModule = typeof import('pdfjs-dist');
  type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;
  type PdfRenderTask = import('pdfjs-dist').RenderTask;
  type PdfTextLayerInstance = import('pdfjs-dist').TextLayer;

  interface Props {
    doc: PdfDocumentProxy;
    pdfjs: PdfJsModule;
    pageNumber: number;
    scale: number;
    rotation: number;
    width: number;
    height: number;
    /** When true (e.g. fast scrollbar thumb scrubbing), skip starting new heavy renders until released. */
    deferRender?: boolean;
    onWordClick?: (word: string, sentence: string, rect: PdfRectBox) => void;
    onTextSelect?: (text: string, rect: PdfRectBox) => void;
    onError?: (message: string) => void;
  }

  let {
    doc,
    pdfjs,
    pageNumber,
    scale,
    rotation,
    width,
    height,
    deferRender = false,
    onWordClick,
    onTextSelect,
    onError
  }: Props = $props();

  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let textLayerEl = $state<HTMLElement | null>(null);
  let rendering = $state(true);
  let renderError = $state('');

  let activeRenderTask: PdfRenderTask | null = null;
  let activeTextLayer: PdfTextLayerInstance | null = null;
  let activePage: { cleanup?: () => void } | null = null;
  let renderSeq = 0;
  let renderedKey = '';
  let currentSpec: {
    key: string;
    doc: PdfDocumentProxy;
    pdfjs: PdfJsModule;
    pageNumber: number;
    scale: number;
    rotation: number;
    width: number;
    height: number;
    canvas: HTMLCanvasElement;
    textLayer: HTMLElement;
  } | null = null;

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

  function extractSentenceAroundSpan(node: Text, offset: number): string {
    if (!textLayerEl) return sentenceAt(node.data, offset);
    const spans = Array.from(textLayerEl.querySelectorAll('span'));
    const parentSpan = node.parentElement?.closest('span');
    const idx = parentSpan ? spans.indexOf(parentSpan) : -1;
    if (idx < 0) return sentenceAt(node.data, offset);

    const startIdx = Math.max(0, idx - 8);
    const endIdx = Math.min(spans.length - 1, idx + 8);
    let combined = '';
    let caretPos = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      const s = spans[i].textContent ?? '';
      if (i === idx) {
        caretPos = combined.length + Math.min(offset, s.length);
      }
      combined += (combined && !combined.endsWith(' ') && !s.startsWith(' ') ? ' ' : '') + s;
    }
    return sentenceAt(combined, caretPos) || node.data;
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

  function cancelActiveRender(clearCanvas: boolean) {
    renderSeq += 1;
    activeRenderTask?.cancel();
    activeRenderTask = null;
    activeTextLayer?.cancel();
    activeTextLayer = null;
    if (clearCanvas && canvasEl) {
      canvasEl.width = 0;
      canvasEl.height = 0;
    }
    activePage?.cleanup?.();
    activePage = null;
  }

  function startRender(spec: NonNullable<typeof currentSpec>) {
    cancelActiveRender(false);
    const seq = renderSeq;
    rendering = true;
    renderError = '';

    void (async () => {
      try {
        const pdfPage = await spec.doc.getPage(spec.pageNumber);
        if (seq !== renderSeq) {
          (pdfPage as { cleanup?: () => void }).cleanup?.();
          return;
        }
        activePage = pdfPage as { cleanup?: () => void };
        const viewport = pdfPage.getViewport({ scale: spec.scale, rotation: spec.rotation });
        // Match physical pixels without oversampling: large scanned pages stay smooth and bounded.
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
        const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));

        spec.canvas.width = pixelWidth;
        spec.canvas.height = pixelHeight;
        spec.canvas.style.width = `${spec.width}px`;
        spec.canvas.style.height = `${spec.height}px`;
        const renderTask = pdfPage.render({
          canvas: spec.canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });
        activeRenderTask = renderTask;
        await renderTask.promise;
        if (seq !== renderSeq) return;
        renderedKey = spec.key;
        rendering = false;

        // Yield one frame after canvas paint so scrolling stays responsive before building TextLayer DOM.
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
          else setTimeout(resolve, 0);
        });
        if (seq !== renderSeq) return;

        const textContent = await pdfPage.getTextContent();
        if (seq !== renderSeq) return;
        // Build TextLayer off-DOM: pdf.js interleaves append(span) with ctx.measureText() on a
        // body-attached canvas, which triggers O(N^2) Blink style recalculations when container is live.
        const scratch = document.createElement('div');
        const layer = new spec.pdfjs.TextLayer({
          textContentSource: textContent,
          container: scratch,
          viewport
        });
        activeTextLayer = layer;
        await layer.render();
        if (seq !== renderSeq) return;

        const minFontSize = scratch.style.getPropertyValue('--min-font-size');
        if (minFontSize) {
          spec.textLayer.style.setProperty('--min-font-size', minFontSize);
        }
        const mainRotation = scratch.getAttribute('data-main-rotation');
        if (mainRotation !== null) {
          spec.textLayer.setAttribute('data-main-rotation', mainRotation);
        }
        spec.textLayer.style.setProperty('--scale-factor', String(spec.scale));
        spec.textLayer.style.setProperty('--total-scale-factor', String(spec.scale));
        spec.textLayer.style.width = `${spec.width}px`;
        spec.textLayer.style.height = `${spec.height}px`;
        spec.textLayer.replaceChildren(...scratch.childNodes);
      } catch (err) {
        if (seq !== renderSeq) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
        const message = err instanceof Error ? err.message : `渲染第 ${spec.pageNumber} 页失败`;
        renderError = message;
        onError?.(message);
      } finally {
        if (seq === renderSeq) rendering = false;
      }
    })();
  }

  $effect(() => {
    const currentDoc = doc;
    const mod = pdfjs;
    const currentPage = pageNumber;
    const currentScale = scale;
    const currentRotation = rotation;
    const cssWidth = width;
    const cssHeight = height;
    const targetCanvas = canvasEl;
    const targetTextLayer = textLayerEl;
    if (!currentDoc || !mod || !targetCanvas || !targetTextLayer) return;

    const key = `${currentPage}:${currentScale}:${currentRotation}:${cssWidth}x${cssHeight}`;
    const spec = {
      key,
      doc: currentDoc,
      pdfjs: mod,
      pageNumber: currentPage,
      scale: currentScale,
      rotation: currentRotation,
      width: cssWidth,
      height: cssHeight,
      canvas: targetCanvas,
      textLayer: targetTextLayer
    };
    currentSpec = spec;

    if (!untrack(() => deferRender)) {
      startRender(spec);
    } else {
      rendering = renderedKey !== key;
    }

    return () => {
      if (currentSpec === spec) currentSpec = null;
      renderedKey = '';
      cancelActiveRender(true);
    };
  });

  // When thumb scrubbing settles or ends, render any mounted page that was deferred.
  $effect(() => {
    if (deferRender) return;
    const spec = currentSpec;
    if (!spec || renderedKey === spec.key) return;
    untrack(() => startRender(spec));
  });
</script>

<div class="pdf-page-frame" style="width: {width}px; height: {height}px;">
  <canvas bind:this={canvasEl} class="pdf-canvas"></canvas>

  <!-- Transparent TextLayer enables native selection & English click-to-lookup -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    bind:this={textLayerEl}
    class="textLayer pdf-text-layer"
    onpointerup={handleTextLayerPointerUp}
    onclick={handleTextLayerClick}
  ></div>

  {#if rendering && !deferRender}
    <div class="pdf-page-loading" role="status" aria-label="正在渲染页面">
      <span class="pdf-spinner" aria-hidden="true"></span>
    </div>
  {:else if rendering && deferRender}
    <div class="pdf-page-placeholder" aria-hidden="true">第 {pageNumber} 页</div>
  {/if}
  {#if renderError}
    <div class="pdf-page-error" role="alert">{renderError}</div>
  {/if}
</div>

<style>
  .pdf-page-frame {
    position: relative;
    background: #ffffff;
    border-radius: 4px;
    box-shadow: 0 12px 34px -16px rgba(15, 20, 30, 0.35), 0 0 0 1px rgba(0, 0, 0, 0.08);
    flex-shrink: 0;
    overflow: hidden;
    contain: layout style paint;
  }

  .pdf-page-placeholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 500;
    color: var(--ink-3, #6a7a90);
    pointer-events: none;
    user-select: none;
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

  .pdf-page-error {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 5;
    padding: 6px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    border: 1px solid var(--rule);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.4;
  }

  .pdf-spinner {
    width: 15px;
    height: 15px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: pdf-page-spin 0.7s linear infinite;
  }

  @keyframes pdf-page-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .pdf-spinner {
      animation: none;
    }
  }
</style>
