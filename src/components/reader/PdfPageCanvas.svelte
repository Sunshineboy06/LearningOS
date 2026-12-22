<script lang="ts">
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
  let renderSeq = 0;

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

    const seq = ++renderSeq;
    let cancelled = false;
    rendering = true;
    renderError = '';

    activeRenderTask?.cancel();
    activeRenderTask = null;
    activeTextLayer?.cancel();
    activeTextLayer = null;

    void (async () => {
      try {
        const pdfPage = await currentDoc.getPage(currentPage);
        if (cancelled || seq !== renderSeq) return;
        const viewport = pdfPage.getViewport({ scale: currentScale, rotation: currentRotation });
        // Supersample on 1x displays so vector text and scanned pages stay crisp.
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.5);
        const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));

        // Render onto an offscreen canvas first to eliminate flicker on zoom/page turn.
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

        targetCanvas.width = pixelWidth;
        targetCanvas.height = pixelHeight;
        targetCanvas.style.width = `${cssWidth}px`;
        targetCanvas.style.height = `${cssHeight}px`;
        const visibleCtx = targetCanvas.getContext('2d');
        if (visibleCtx) {
          visibleCtx.clearRect(0, 0, pixelWidth, pixelHeight);
          visibleCtx.drawImage(offscreen, 0, 0);
        }

        targetTextLayer.replaceChildren();
        targetTextLayer.style.setProperty('--scale-factor', String(currentScale));
        targetTextLayer.style.setProperty('--total-scale-factor', String(currentScale));
        targetTextLayer.style.width = `${cssWidth}px`;
        targetTextLayer.style.height = `${cssHeight}px`;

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
      } catch (err) {
        if (cancelled || seq !== renderSeq) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
        const message = err instanceof Error ? err.message : `渲染第 ${currentPage} 页失败`;
        renderError = message;
        onError?.(message);
      } finally {
        if (!cancelled && seq === renderSeq) rendering = false;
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

  {#if rendering}
    <div class="pdf-page-loading" role="status" aria-label="正在渲染页面">
      <span class="pdf-spinner" aria-hidden="true"></span>
    </div>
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
