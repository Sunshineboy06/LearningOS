<script lang="ts">
  /** Small turning orb in the theme's accent colours, shown while an AI request is running. */
  interface Props {
    size?: number;
  }

  let { size = 16 }: Props = $props();
</script>

<span class="ai-orb" style="--orb-size: {size}px;" aria-hidden="true"></span>

<style>
  .ai-orb {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
    width: var(--orb-size);
    height: var(--orb-size);
    border-radius: 50%;
    background: conic-gradient(
      from 0deg,
      var(--green-700),
      var(--brass),
      color-mix(in srgb, var(--green-700) 35%, var(--card)),
      var(--brass-ink, var(--brass)),
      var(--green-700)
    );
    box-shadow: 0 0 calc(var(--orb-size) * 0.6) -2px color-mix(in srgb, var(--green-700) 55%, transparent);
    animation:
      orb-turn 2.4s linear infinite,
      orb-breathe 1.4s ease-in-out infinite alternate;
  }

  /* A fixed highlight turns against the orb so the light source stays put. */
  .ai-orb::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 28%, rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0) 58%);
    animation: orb-turn 2.4s linear infinite reverse;
  }

  @keyframes orb-turn {
    to {
      rotate: 360deg;
    }
  }

  @keyframes orb-breathe {
    from {
      scale: 0.88;
    }
    to {
      scale: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ai-orb,
    .ai-orb::after {
      animation: none;
    }
  }
</style>
