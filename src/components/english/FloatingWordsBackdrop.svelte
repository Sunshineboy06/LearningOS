<script lang="ts">
  import { listSavedWords, onWordsChanged } from '../../lib';

  const FALLBACK_WORDS = [
    'glance',
    'retrieval',
    'consolidate',
    'vivid',
    'serendipity',
    'encounter',
    'curious',
    'interval',
    'anchor',
    'resonate',
    'linger',
    'eloquent',
    'nuance',
    'detour',
    'kindle'
  ];

  let layerEl = $state<HTMLElement | null>(null);
  let tabHidden = $state(typeof document !== 'undefined' ? document.hidden : false);
  let reducedMotion = $state(
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  let pool = $state<string[]>([...FALLBACK_WORDS]);

  async function loadPool() {
    try {
      const saved = await listSavedWords();
      const userWords = saved.map((w) => w.word);
      if (userWords.length >= 8) {
        pool = userWords;
      } else {
        const merged = new Set<string>(userWords);
        for (const fw of FALLBACK_WORDS) {
          merged.add(fw);
          if (merged.size >= 15) break;
        }
        pool = Array.from(merged);
      }
    } catch {
      pool = [...FALLBACK_WORDS];
    }
  }

  $effect(() => {
    void loadPool();
    return onWordsChanged(() => void loadPool());
  });

  // Track visibility & prefers-reduced-motion
  $effect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mq.matches;
    const onMqChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    const onVisChange = () => {
      tabHidden = document.hidden;
    };
    mq.addEventListener('change', onMqChange);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      mq.removeEventListener('change', onMqChange);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  });

  // Floating words spawner: a quiet, sparse backdrop (paused when the tab is hidden,
  // static with reduced motion). Words come from the user's saved words first.
  $effect(() => {
    if (reducedMotion || tabHidden) return;
    const layer = layerEl;
    if (!layer) return;
    const words = pool.length > 0 ? pool : FALLBACK_WORDS;

    function spawnWord() {
      if (!layer || document.hidden || reducedMotion || layer.childElementCount >= 6) return;
      const span = document.createElement('span');
      const size = 14 + Math.random() * 22;
      const dur = 18 + Math.random() * 14;
      span.className = 'floating-word';
      span.textContent = words[(Math.random() * words.length) | 0];
      span.style.left = `${(4 + Math.random() * 88).toFixed(1)}%`;
      span.style.fontSize = `${size.toFixed(1)}px`;
      span.style.setProperty('--o', (0.08 + ((size - 14) / 22) * 0.14).toFixed(2));
      span.style.setProperty('--sway', `${((Math.random() - 0.5) * 120).toFixed(0)}px`);
      span.style.animationDuration = `${dur.toFixed(1)}s`;
      span.addEventListener('animationend', () => span.remove(), { once: true });
      layer.appendChild(span);
    }

    const timer = setInterval(spawnWord, 2800);
    return () => {
      clearInterval(timer);
    };
  });

  // With reduced motion, keep a few words still so the backdrop is present but calm.
  let staticWords = $derived.by(() => {
    const words = pool.length > 0 ? pool : FALLBACK_WORDS;
    return Array.from({ length: 10 }, (_, i) => {
      const word = words[i % words.length];
      const size = 15 + ((i * 7) % 20);
      return {
        word,
        style: [
          `left: ${(6 + ((i * 19) % 84)).toFixed(1)}%`,
          `top: ${(10 + ((i * 23) % 78)).toFixed(1)}%`,
          `font-size: ${size}px`,
          `--o: ${(0.07 + ((size - 14) / 20) * 0.11).toFixed(2)}`
        ].join('; ')
      };
    });
  });
</script>

<div
  class="ambient"
  class:is-paused={tabHidden}
  class:is-static={reducedMotion}
  aria-hidden="true"
>
  <div class="spot"></div>
  {#if reducedMotion}
    <div class="words is-static">
      {#each staticWords as item, i (i)}
        <span class="floating-word" style={item.style}>{item.word}</span>
      {/each}
    </div>
  {:else}
    <div class="words" bind:this={layerEl}></div>
  {/if}
</div>

<style>
  .ambient {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .spot {
    position: absolute;
    inset: 0;
    display: none;
    /* A static soft light keeps the ambient glow without repainting on every pointer move. */
    background: radial-gradient(
      420px circle at 50% 30%,
      color-mix(in srgb, var(--paper) 70%, transparent),
      transparent 62%
    );
  }

  :global(:root[data-theme='dark']) .spot {
    background: radial-gradient(
      420px circle at 50% 30%,
      color-mix(in srgb, var(--ink) 8%, transparent),
      transparent 62%
    );
  }

  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .spot {
      background: radial-gradient(
        420px circle at 50% 30%,
        color-mix(in srgb, var(--ink) 8%, transparent),
        transparent 62%
      );
    }
  }

  @media (pointer: fine) {
    .spot {
      display: block;
    }
  }

  .words {
    position: absolute;
    inset: 0;
  }

  .words :global(.floating-word) {
    position: absolute;
    bottom: -40px;
    font-family: var(--serif);
    font-style: italic;
    color: var(--green-700);
    white-space: nowrap;
    will-change: transform, opacity;
    animation: floating-word-rise linear forwards;
  }

  .words.is-static :global(.floating-word) {
    bottom: auto;
    animation: none;
    opacity: var(--o, 0.12);
    will-change: auto;
  }

  @keyframes floating-word-rise {
    0% {
      transform: translate3d(0, 0, 0);
      opacity: 0;
    }
    12% {
      opacity: var(--o, 0.12);
    }
    85% {
      opacity: var(--o, 0.12);
    }
    100% {
      transform: translate3d(var(--sway, 0px), -110vh, 0);
      opacity: 0;
    }
  }

  .is-paused .words :global(.floating-word) {
    animation-play-state: paused !important;
  }

  @media (prefers-reduced-motion: reduce) {
    .words :global(.floating-word) {
      animation: none !important;
    }
  }
</style>
