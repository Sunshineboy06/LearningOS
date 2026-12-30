<script lang="ts">
  // Mirrors the Android shell's page placeholder (m-placeholder / m-skeleton-*) with a
  // gentle fluid entrance and one GPU-only sweep across the skeleton cards.
  const cards = [0, 1, 2] as const;
</script>

<div class="view-loading motion-page-loading" role="status" aria-live="polite" data-motion="page-loading">
  <span class="sr-only">正在加载页面…</span>
  <div class="pl-head" aria-hidden="true">
    <span class="pl-line is-title"></span>
    <span class="pl-line is-sub"></span>
  </div>
  <div class="pl-grid" aria-hidden="true">
    {#each cards as card (card)}
      <div class="pl-card" class:is-short={card === 1}>
        <span class="pl-line is-meta" style:width={card === 0 ? '42%' : card === 1 ? '54%' : '36%'}></span>
        <span class="pl-line" style:width={card === 0 ? '78%' : '66%'}></span>
        <span class="pl-line is-soft" style:width={card === 2 ? '48%' : '58%'}></span>
      </div>
    {/each}
  </div>
</div>

<style>
  .motion-page-loading {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--content-max, 1120px);
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 24px) 80px;
    text-align: left;
    animation: pl-enter var(--lo-dur-spring-gentle, 240ms) var(--lo-ease-gentle, ease) both;
  }

  .pl-head {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .pl-line {
    display: block;
    height: 13px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }

  .pl-line.is-title {
    width: 38%;
    min-width: 180px;
    height: 30px;
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }

  .pl-line.is-sub {
    width: 24%;
    min-width: 120px;
  }

  .pl-line.is-meta {
    height: 11px;
    opacity: 0.75;
  }

  .pl-line.is-soft {
    opacity: 0.55;
  }

  .pl-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 14px;
    margin-top: 24px;
  }

  .pl-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 128px;
    padding: 18px;
    border-radius: 16px;
    background: var(--glass-fill);
    border: var(--hairline, 1px) solid var(--glass-edge);
    overflow: hidden;
  }

  .pl-card.is-short {
    min-height: 92px;
  }

  .pl-card::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      100deg,
      transparent 24%,
      color-mix(in srgb, var(--glass-highlight, #fff) 42%, transparent) 50%,
      transparent 76%
    );
    transform: translateX(-100%);
    animation: pl-sweep 1.6s ease-in-out infinite;
    pointer-events: none;
  }

  @keyframes pl-enter {
    from {
      opacity: 0;
      transform: translate3d(0, 4px, 0);
    }
    to {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }

  @keyframes pl-sweep {
    to {
      transform: translateX(100%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-page-loading {
      animation: none;
    }

    .pl-card::after {
      animation: none;
      opacity: 0;
    }
  }
</style>
