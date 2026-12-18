<script lang="ts">
  // E1: in a narrow window the page's own scrollbar is hidden and this clear glass thumb stands in
  // for it. It shows while the page scrolls, fades a second after, and can be dragged.
  import { onMount } from 'svelte';
  import { liquid } from './liquid';

  /** Room kept free at the bottom, e.g. for the narrow window's tab bar. */
  let { bottom = 0, right = 5 }: { bottom?: number; right?: number } = $props();
  const EDGE = 12;
  let thumb = $state<HTMLDivElement>();
  let visible = $state(false);
  let dragging = $state(false);
  let top = $state(0);
  let height = $state(56);
  let scrollable = $state(false);
  let hideTimer = 0;
  let startY = 0;
  let startScroll = 0;

  function layout() {
    const doc = document.documentElement;
    const viewH = window.innerHeight - titlebar() - bottom;
    const maxScroll = doc.scrollHeight - window.innerHeight;
    scrollable = maxScroll > 8;
    if (!scrollable) return;
    height = Math.max(48, Math.min(104, Math.round(viewH * (window.innerHeight / doc.scrollHeight))));
    top = titlebar() + EDGE + (window.scrollY / maxScroll) * (viewH - EDGE * 2 - height);
  }

  function titlebar() {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h')) || 0;
  }

  function reveal() {
    layout();
    if (!scrollable) return;
    visible = true;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => { if (!dragging) visible = false; }, 1100);
  }

  function down(e: PointerEvent) {
    dragging = true;
    startY = e.clientY;
    startScroll = window.scrollY;
    thumb?.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function move(e: PointerEvent) {
    if (!dragging) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const track = Math.max(1, window.innerHeight - titlebar() - bottom - EDGE * 2 - height);
    window.scrollTo(0, Math.max(0, Math.min(maxScroll, startScroll + (e.clientY - startY) * (maxScroll / track))));
  }

  function up(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    try { thumb?.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
    reveal();
  }

  // A mouse near the right edge also shows the thumb, so it can always be found and dragged.
  function edge(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.clientX > window.innerWidth - right - 28) reveal();
  }

  onMount(() => {
    document.documentElement.classList.add('glass-scroll');
    window.addEventListener('scroll', reveal, { passive: true });
    window.addEventListener('pointermove', edge, { passive: true });
    window.addEventListener('resize', layout);
    const ro = new ResizeObserver(layout);
    ro.observe(document.body);
    layout();
    return () => {
      document.documentElement.classList.remove('glass-scroll');
      window.removeEventListener('scroll', reveal);
      window.removeEventListener('pointermove', edge);
      window.removeEventListener('resize', layout);
      ro.disconnect();
      window.clearTimeout(hideTimer);
    };
  });
</script>

{#if scrollable}
  <div
    bind:this={thumb}
    class="scroll-thumb"
    class:is-visible={visible || dragging}
    class:is-dragging={dragging}
    style:top="{top}px"
    style:right="{right}px"
    style:height="{height}px"
    aria-hidden="true"
    use:liquid={{ radius: 8, bezel: 7, refraction: 16, dispersion: 0.14, blur: 1.4, saturate: 1.5 }}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  ></div>
{/if}

<style>
  .scroll-thumb {
    position: fixed;
    z-index: 40;
    width: 14px;
    border-radius: 99px;
    --lg-tint: color-mix(in srgb, var(--primary) 26%, transparent);
    opacity: 0;
    pointer-events: none;
    cursor: grab;
    touch-action: none;
    transition: opacity 0.24s ease;
  }
  .scroll-thumb::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 4px;
    height: 46%;
    max-height: 30px;
    transform: translate(-50%, -50%);
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.82);
    box-shadow: 0 0 0 1px rgba(19, 57, 106, 0.1);
  }
  .scroll-thumb.is-visible { opacity: 1; pointer-events: auto; }
  .scroll-thumb.is-dragging { cursor: grabbing; }
  :global(html.glass-scroll) { scrollbar-width: none; scrollbar-gutter: auto; }
  :global(html.glass-scroll::-webkit-scrollbar) { display: none; }
  @media (prefers-reduced-transparency: reduce) {
    .scroll-thumb { --lg-tint: var(--primary-wash); }
  }
  @media (prefers-reduced-motion: reduce) {
    .scroll-thumb { transition: none; }
  }
</style>
