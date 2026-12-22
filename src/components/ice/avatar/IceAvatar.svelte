<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    ICE_AVATAR_LABELS,
    type IceAvatarState,
    type IceAvatarVisualProps
  } from './iceAvatarMachine';

  interface Props {
    /** Runtime-driven state; defaults to idle. */
    state?: IceAvatarState;
    /** Pixel size of the square container (default 28). */
    size?: number;
    /** Role name used for accessibility, e.g. Ice or Coach. */
    name?: string;
    /** Explicit accessible label; defaults to `${name} · ${stateLabel}`. */
    label?: string;
    /** Decorative avatars are hidden from assistive tech and skip the label. */
    decorative?: boolean;
    class?: string;
    /** Optional future static portrait/illustration; falls back to the built-in placeholder. */
    image?: string;
    imageAlt?: string;
    /** Optional full visual override (art/lottie-like CSS/SVG); keeps outer state hooks and a11y. */
    visual?: Snippet<[IceAvatarVisualProps]>;
  }

  let {
    state = 'idle',
    size = 28,
    name = 'Ice',
    label,
    decorative = false,
    class: className = '',
    image,
    imageAlt,
    visual
  }: Props = $props();

  let stateLabel = $derived(ICE_AVATAR_LABELS[state] ?? ICE_AVATAR_LABELS.idle);
  let accessibleLabel = $derived(label ?? `${name} · ${stateLabel}`);
</script>

<span
  class="ice-avatar is-{state} {className}"
  class:is-decorative={decorative}
  data-ice-avatar
  data-state={state}
  style={`--ice-avatar-size: ${size}px`}
  role={decorative ? undefined : 'img'}
  aria-label={decorative ? undefined : accessibleLabel}
  aria-hidden={decorative ? 'true' : undefined}
  title={decorative ? undefined : accessibleLabel}
>
  {#if visual}
    <span class="avatar-visual" aria-hidden="true">
      {@render visual({ state, stateLabel, size, name })}
    </span>
  {:else}
    <span class="avatar-orbit" aria-hidden="true"></span>
    <span class="avatar-core" aria-hidden="true">
      {#if image}
        <img class="avatar-image" src={image} alt={imageAlt ?? ''} draggable="false" />
      {:else}
        <svg viewBox="0 0 32 32" focusable="false">
          <circle class="avatar-face" cx="16" cy="16" r="10.4" />
          <circle class="avatar-eye" cx="12.4" cy="14.8" r="1.25" />
          <circle class="avatar-eye" cx="19.6" cy="14.8" r="1.25" />
          <path class="avatar-mouth" d="M12.7 19.3c1.2 1.7 5.4 1.7 6.6 0" />
        </svg>
      {/if}
    </span>
    {#if state !== 'idle'}
      <span class="avatar-badge" aria-hidden="true">
        {#if state === 'done'}
          <span class="badge-mark">✓</span>
        {:else if state === 'error'}
          <span class="badge-mark">!</span>
        {:else if state === 'cancelled'}
          <span class="badge-mark">■</span>
        {:else if state === 'thinking'}
          <span class="avatar-dots"><i></i><i></i><i></i></span>
        {:else if state === 'speaking'}
          <span class="avatar-bars"><i></i><i></i><i></i></span>
        {/if}
      </span>
    {/if}
  {/if}
</span>

<style>
  .ice-avatar {
    position: relative;
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--ice-avatar-size, 28px);
    height: var(--ice-avatar-size, 28px);
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--green-700) 26%, var(--rule));
    background: radial-gradient(
      circle at 32% 26%,
      color-mix(in srgb, var(--green-wash) 78%, #fff 22%),
      var(--card) 64%,
      color-mix(in srgb, var(--green-700) 16%, var(--card))
    );
    color: var(--green-800);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--green-800) 12%, transparent);
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
    user-select: none;
  }

  .avatar-orbit {
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    border: 1.5px solid transparent;
    border-top-color: transparent;
    pointer-events: none;
  }

  .avatar-core {
    display: inline-grid;
    place-items: center;
    width: 78%;
    height: 78%;
    transform-origin: center;
  }

  .avatar-visual {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: inherit;
    overflow: visible;
    pointer-events: none;
  }

  .avatar-core svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .avatar-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 50%;
  }

  .avatar-face {
    fill: color-mix(in srgb, var(--card) 88%, #fff 12%);
    stroke: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    stroke-width: 1.1;
  }

  .avatar-eye {
    fill: currentColor;
  }

  .avatar-mouth {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linecap: round;
  }

  .avatar-badge {
    position: absolute;
    right: -3px;
    bottom: -3px;
    display: inline-grid;
    place-items: center;
    min-width: 12px;
    height: 12px;
    padding: 0 2px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    color: var(--green-800);
    font-size: 8px;
    font-weight: 800;
    line-height: 1;
  }

  .avatar-badge:empty {
    display: none;
  }

  .badge-mark {
    transform: translateY(-0.5px);
  }

  .avatar-dots,
  .avatar-bars {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 1.5px;
    width: 12px;
    height: 12px;
  }

  .avatar-dots i {
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: currentColor;
    animation: ice-avatar-dot 1.1s ease-in-out infinite;
  }

  .avatar-dots i:nth-child(2) {
    animation-delay: 140ms;
  }

  .avatar-dots i:nth-child(3) {
    animation-delay: 280ms;
  }

  .avatar-bars i {
    width: 1.8px;
    height: 7px;
    border-radius: 2px;
    background: currentColor;
    transform-origin: center;
    animation: ice-avatar-bar 0.9s ease-in-out infinite;
  }

  .avatar-bars i:nth-child(2) {
    animation-delay: 120ms;
  }

  .avatar-bars i:nth-child(3) {
    animation-delay: 240ms;
  }

  /* State-specific visual cues (transform / opacity only). */
  .is-thinking .avatar-core {
    animation: ice-avatar-breathe 1.7s ease-in-out infinite;
  }

  .is-thinking .avatar-orbit {
    border-color: color-mix(in srgb, var(--green-700) 16%, transparent);
    animation: ice-avatar-pulse 1.7s ease-in-out infinite;
  }

  .is-tool {
    color: var(--green-700);
  }

  .is-tool .avatar-orbit {
    border-color: color-mix(in srgb, var(--green-700) 18%, transparent);
    border-top-color: var(--green-700);
    animation: ice-avatar-spin 1.05s linear infinite;
  }

  .is-navigating {
    color: var(--brass-ink, var(--green-700));
    border-color: color-mix(in srgb, var(--brass, var(--green-700)) 38%, var(--rule));
  }

  .is-navigating .avatar-orbit {
    border-color: color-mix(in srgb, var(--brass, var(--green-700)) 20%, transparent);
    border-top-color: var(--brass, var(--green-700));
    border-right-color: color-mix(in srgb, var(--brass, var(--green-700)) 55%, transparent);
    animation: ice-avatar-spin 0.85s linear infinite;
  }

  .is-speaking .avatar-core {
    animation: ice-avatar-speak 1.05s ease-in-out infinite;
  }

  .is-speaking .avatar-orbit {
    border-color: color-mix(in srgb, var(--green-700) 20%, transparent);
  }

  .is-done {
    color: var(--green-700);
    border-color: color-mix(in srgb, var(--green-700) 34%, var(--rule));
  }

  .is-done .avatar-badge {
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
  }

  .is-error {
    color: var(--danger, #b42318);
    border-color: color-mix(in srgb, var(--danger, #b42318) 34%, var(--rule));
  }

  .is-error .avatar-badge {
    color: var(--danger, #b42318);
    border-color: color-mix(in srgb, var(--danger, #b42318) 36%, var(--rule));
  }

  .is-cancelled {
    color: var(--ink-3);
    filter: saturate(0.65);
  }

  .is-cancelled .avatar-badge {
    color: var(--ink-3);
  }

  @keyframes ice-avatar-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes ice-avatar-breathe {
    0%,
    100% {
      transform: scale(1);
      opacity: 1;
    }
    50% {
      transform: scale(1.045);
      opacity: 0.86;
    }
  }

  @keyframes ice-avatar-pulse {
    0%,
    100% {
      transform: scale(1);
      opacity: 0.55;
    }
    50% {
      transform: scale(1.04);
      opacity: 0.9;
    }
  }

  @keyframes ice-avatar-speak {
    0%,
    100% {
      transform: scaleY(1);
    }
    50% {
      transform: scaleY(0.94) scaleX(1.02);
    }
  }

  @keyframes ice-avatar-dot {
    0%,
    100% {
      transform: translateY(0);
      opacity: 0.45;
    }
    50% {
      transform: translateY(-1.5px);
      opacity: 1;
    }
  }

  @keyframes ice-avatar-bar {
    0%,
    100% {
      transform: scaleY(0.55);
      opacity: 0.6;
    }
    50% {
      transform: scaleY(1.25);
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ice-avatar,
    .ice-avatar *,
    .ice-avatar *::before {
      animation: none !important;
      transition: none !important;
    }

    .is-thinking .avatar-orbit,
    .is-speaking .avatar-orbit {
      opacity: 0.55;
    }
  }
</style>
