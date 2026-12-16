<script lang="ts">
  export type SolarPhase = 'dawn' | 'noon' | 'sunset';

  interface Props {
    phase: SolarPhase;
    /** True on Reading (sunrise) / Courses (noon) / Review (sunset); false on utility views. */
    showSun: boolean;
  }

  let { phase, showSun }: Props = $props();
</script>

<div
  class="solar-backdrop"
  data-phase={phase}
  class:is-calm={!showSun}
  aria-hidden="true"
>
  <!-- Soft fallback sky gradient while images decode -->
  <div class="sky-fallback"></div>

  <!-- Three 2K photorealistic sky photographs in chronological solar order:
       Reading (sunrise, low-left) -> Courses (noon, high-center) -> Review (sunset, low-right) -->
  <div class="sky-photo is-dawn" class:is-active={phase === 'dawn'}></div>
  <div class="sky-photo is-noon" class:is-active={phase === 'noon'}></div>
  <div class="sky-photo is-sunset" class:is-active={phase === 'sunset'}></div>

  <!-- Light atmospheric veil to keep dark page headings & frosted glass panels effortlessly readable
       while letting the real 2K sky photography shine clearly through -->
  <div class="sky-veil"></div>
</div>

<style>
  .solar-backdrop {
    position: fixed;
    inset: 0 0 auto;
    height: min(46vh, 420px);
    opacity: 0.24;
    mask-image: linear-gradient(black, transparent);
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    contain: strict;
  }

  .sky-fallback {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, #6baef2 0%, #c6e2fb 52%, #eef4f9 100%);
    transition: background 680ms ease;
  }

  .solar-backdrop[data-phase='dawn'] .sky-fallback {
    background: linear-gradient(180deg, #86b4e6 0%, #ebd4c7 58%, #f8d8b8 100%);
  }

  .solar-backdrop[data-phase='sunset'] .sky-fallback {
    background: linear-gradient(180deg, #8696cf 0%, #dfc6d2 56%, #f6c29a 100%);
  }

  .sky-photo {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center center;
    background-repeat: no-repeat;
    opacity: 0;
    transform: scale(1.022);
    transition:
      opacity 760ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 960ms cubic-bezier(0.22, 1, 0.36, 1),
      filter 520ms ease;
    will-change: opacity, transform;
  }

  .sky-photo.is-active {
    opacity: 1;
    transform: scale(1);
  }

  .sky-photo.is-dawn {
    background-image: url('/images/air-sky-sunrise.jpg');
    background-position: center 62%;
  }

  .sky-photo.is-noon {
    background-image: url('/images/air-sky-noon.jpg');
    background-position: center top;
  }

  .sky-photo.is-sunset {
    background-image: url('/images/air-sky-sunset.jpg');
    background-position: center 62%;
  }

  /* Gentle light-mode air veil: preserves vivid 2K clouds & solar glow while ensuring
     sharp contrast for page titles and controls directly over the sky */
  .sky-veil {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      180deg,
      rgba(244, 250, 255, 0.34) 0%,
      rgba(246, 251, 255, 0.14) 44%,
      rgba(242, 248, 255, 0.24) 100%
    );
    transition: background 680ms ease;
  }

  .solar-backdrop[data-phase='dawn'] .sky-veil {
    background: linear-gradient(
      180deg,
      rgba(255, 251, 247, 0.28) 0%,
      rgba(255, 252, 248, 0.1) 46%,
      rgba(255, 246, 238, 0.18) 100%
    );
  }

  .solar-backdrop[data-phase='sunset'] .sky-veil {
    background: linear-gradient(
      180deg,
      rgba(250, 247, 254, 0.28) 0%,
      rgba(255, 250, 246, 0.1) 46%,
      rgba(255, 244, 236, 0.18) 100%
    );
  }

  /* Utility views (records / tools / settings) soften the sky slightly for calm focus */
  .solar-backdrop.is-calm .sky-veil {
    background: linear-gradient(
      180deg,
      rgba(242, 247, 253, 0.56) 0%,
      rgba(242, 247, 253, 0.42) 50%,
      rgba(242, 247, 253, 0.52) 100%
    );
  }

  /* Dark theme: twilight-graded real sky photography with high readability for light ink */
  :global([data-theme='dark']) .sky-fallback {
    background: linear-gradient(180deg, #0b162a 0%, #10203a 55%, #0d182b 100%);
  }

  :global([data-theme='dark']) .sky-photo {
    filter: brightness(0.68) saturate(0.95) contrast(1.04);
  }

  :global([data-theme='dark']) .sky-veil {
    background: linear-gradient(
      180deg,
      rgba(8, 17, 34, 0.54) 0%,
      rgba(10, 20, 38, 0.44) 50%,
      rgba(8, 16, 30, 0.62) 100%
    );
  }

  :global([data-theme='dark']) .solar-backdrop.is-calm .sky-veil {
    background: linear-gradient(
      180deg,
      rgba(8, 17, 34, 0.72) 0%,
      rgba(10, 20, 38, 0.64) 50%,
      rgba(8, 16, 30, 0.76) 100%
    );
  }

  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light']):not([data-theme='dark'])) .sky-fallback {
      background: linear-gradient(180deg, #0b162a 0%, #10203a 55%, #0d182b 100%);
    }

    :global(:root:not([data-theme='light']):not([data-theme='dark'])) .sky-photo {
      filter: brightness(0.68) saturate(0.95) contrast(1.04);
    }

    :global(:root:not([data-theme='light']):not([data-theme='dark'])) .sky-veil {
      background: linear-gradient(
        180deg,
        rgba(8, 17, 34, 0.54) 0%,
        rgba(10, 20, 38, 0.44) 50%,
        rgba(8, 16, 30, 0.62) 100%
      );
    }

    :global(:root:not([data-theme='light']):not([data-theme='dark'])) .solar-backdrop.is-calm .sky-veil {
      background: linear-gradient(
        180deg,
        rgba(8, 17, 34, 0.72) 0%,
        rgba(10, 20, 38, 0.64) 50%,
        rgba(8, 16, 30, 0.76) 100%
      );
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sky-photo {
      transform: none;
      transition: opacity 240ms ease;
    }

    .sky-photo.is-active {
      transform: none;
    }
  }
</style>
