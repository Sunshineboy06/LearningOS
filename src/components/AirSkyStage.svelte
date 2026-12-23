<script lang="ts">
  export type AirSkyMood = 'dawn' | 'day' | 'sunset' | 'night';

  interface Props {
    mood: AirSkyMood;
    introActive: boolean;
    playKey: number;
    onIntroComplete: () => void;
    onSkipIntro: () => void;
  }

  let { mood, introActive, playKey, onIntroComplete, onSkipIntro }: Props = $props();

  const INTRO_EXIT_AT_MS = 900;
  const INTRO_DONE_AT_MS = 1300;

  let exiting = $state(false);

  $effect(() => {
    const active = introActive;
    void playKey;

    if (!active) {
      exiting = false;
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      onIntroComplete();
      return;
    }

    exiting = false;
    const exitTimer = window.setTimeout(() => {
      exiting = true;
    }, INTRO_EXIT_AT_MS);

    const doneTimer = window.setTimeout(() => {
      onIntroComplete();
    }, INTRO_DONE_AT_MS);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!introActive) return;
    if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onSkipIntro();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="air-stage" data-mood={mood} class:is-intro={introActive} aria-hidden={!introActive}>
  <!-- Layer 1: Vivid azure base -->
  <div class="sky-base"></div>

  <!-- Layer 2: Lossless original v1 day sky + 2K sunrise/sunset real sky photographs -->
  <div class="sky-clouds-photo is-day" class:is-visible={mood === 'day' || mood === 'night'}></div>
  <div class="sky-clouds-photo is-dawn" class:is-visible={mood === 'dawn'}></div>
  <div class="sky-clouds-photo is-sunset" class:is-visible={mood === 'sunset'}></div>

  <!-- Layer 3: Mood tint overlay (dawn / sunset / night) + soft vignette -->
  <div class="sky-mood-tint"></div>
  <div class="sky-vignette"></div>

  <!-- Layer 4: Clean typographic wordmark reveal only (no unapproved icon) -->
  {#if introActive}
    {#key playKey}
      <div
        class="intro-overlay"
        class:is-exiting={exiting}
        role="presentation"
        onclick={onSkipIntro}
      >
        <div class="wordmark-block">
          <div class="wordmark-title">
            <span class="wm-learning">Learning</span>
            <span class="wm-os">OS</span>
          </div>
          <p class="wordmark-sub">阅读与课程，各自向前一步</p>
        </div>

        <button
          type="button"
          class="skip-intro-btn"
          onclick={(e) => {
            e.stopPropagation();
            onSkipIntro();
          }}
          aria-label="跳过开场动画，立即进入今天主页"
        >
          跳过开场
        </button>
      </div>
    {/key}
  {/if}
</div>

<style>
  .air-stage {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    contain: strict;
  }

  .air-stage.is-intro {
    position: fixed;
    z-index: 30;
    pointer-events: auto;
  }

  .sky-base {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, #0b5ed7 0%, #1c82f2 44%, #52b8f7 82%, #7fd1fb 100%);
  }

  .air-stage[data-mood='dawn'] .sky-base {
    background: linear-gradient(180deg, #27447d 0%, #5b78b5 40%, #b5a7c8 74%, #f1ccb8 100%);
  }

  .air-stage[data-mood='sunset'] .sky-base {
    background: linear-gradient(180deg, #1a2d5e 0%, #485492 36%, #ab6d88 68%, #e8966b 100%);
  }

  .air-stage[data-mood='night'] .sky-base {
    background: linear-gradient(180deg, #07142b 0%, #0e2852 46%, #183e75 80%, #24528e 100%);
  }

  .sky-clouds-photo {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center top;
    opacity: 0;
    transition: opacity 280ms ease;
  }

  .sky-clouds-photo.is-day {
    background-position: center top;
  }

  .sky-clouds-photo.is-dawn {
    background-position: center 62%;
  }

  .sky-clouds-photo.is-sunset {
    background-position: center 62%;
  }

  .sky-clouds-photo.is-day.is-visible {
    background-image: url('/images/air-sky-day.jpg');
  }

  .sky-clouds-photo.is-dawn.is-visible {
    background-image: url('/images/air-sky-sunrise.jpg');
  }

  .sky-clouds-photo.is-sunset.is-visible {
    background-image: url('/images/air-sky-sunset.jpg');
  }

  .sky-clouds-photo.is-visible {
    opacity: 0.98;
  }

  .air-stage[data-mood='night'] .sky-clouds-photo.is-day {
    filter: saturate(0.75) brightness(0.32) contrast(1.15);
    opacity: 0.45;
  }

  .sky-mood-tint {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: transparent;
  }

  .air-stage[data-mood='dawn'] .sky-mood-tint {
    background: linear-gradient(180deg, rgba(24, 44, 86, 0.24) 0%, rgba(16, 28, 52, 0.14) 52%, rgba(28, 22, 34, 0.22) 100%);
  }

  .air-stage[data-mood='sunset'] .sky-mood-tint {
    background: linear-gradient(180deg, rgba(24, 32, 68, 0.26) 0%, rgba(24, 24, 46, 0.14) 52%, rgba(36, 22, 26, 0.24) 100%);
  }

  .air-stage[data-mood='night'] .sky-mood-tint {
    background: linear-gradient(180deg, rgba(7, 20, 43, 0.55) 0%, rgba(24, 62, 117, 0.35) 100%);
  }

  .sky-vignette {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
      linear-gradient(180deg, rgba(8, 34, 78, 0.28) 0%, rgba(8, 34, 78, 0) 20%),
      radial-gradient(ellipse at 50% 46%, rgba(0, 0, 0, 0) 52%, rgba(6, 28, 66, 0.28) 100%);
  }

  .intro-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 1;
    transition: opacity 360ms ease;
  }

  .intro-overlay.is-exiting {
    opacity: 0;
    pointer-events: none;
  }

  .wordmark-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
    user-select: none;
  }

  .wordmark-title {
    display: inline-flex;
    align-items: baseline;
    gap: 12px;
    color: #ffffff;
    text-shadow: 0 4px 26px rgba(8, 34, 78, 0.32);
  }

  .wm-learning {
    font-family: var(--font-display);
    font-size: clamp(40px, 5vw, 60px);
    font-weight: 600;
    letter-spacing: -0.025em;
    line-height: 1;
  }

  .wm-os {
    position: relative;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: clamp(42px, 5.2vw, 62px);
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1;
  }

  .wm-os::after {
    content: '';
    position: absolute;
    left: 2px;
    right: 0;
    bottom: -6px;
    height: 3px;
    border-radius: 3px;
    background: linear-gradient(90deg, #a6e7ff 0%, #ffffff 100%);
  }

  .wordmark-sub {
    margin: 4px 0 0;
    font-family: var(--font-sans);
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.12em;
    color: rgba(255, 255, 255, 0.86);
    text-shadow: 0 2px 12px rgba(8, 34, 78, 0.25);
  }

  .skip-intro-btn {
    position: fixed;
    right: 24px;
    bottom: 24px;
    z-index: 35;
    height: 36px;
    padding: 0 14px;
    border-radius: 8px;
    background: rgba(11, 56, 128, 0.32);
    border: 1px solid rgba(255, 255, 255, 0.4);
    color: #ffffff;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 160ms ease,
      border-color 160ms ease;
  }

  .skip-intro-btn:hover {
    background: rgba(11, 56, 128, 0.5);
    border-color: #ffffff;
  }

  @media (prefers-reduced-motion: reduce) {
    .intro-overlay {
      transition: none;
    }
  }
</style>
