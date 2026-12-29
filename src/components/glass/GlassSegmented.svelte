<script lang="ts" generics="T extends string">
  import { liquid } from './liquid';

  let {
    options,
    value = $bindable(),
    label
  }: {
    options: { value: T; label: string }[];
    value: T;
    /** Accessible name of the group. */
    label: string;
  } = $props();

  let track = $state<HTMLDivElement>();
  let lens = $state({ left: 0, width: 0 });
  let moving = $state(false);
  let timer = 0;

  function measure() {
    const active = track?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`);
    if (!active) return;
    const next = { left: active.offsetLeft, width: active.offsetWidth };
    if (lens.width && next.left !== lens.left) {
      // Stretch the lens while it travels, like a drop of liquid being dragged.
      moving = true;
      clearTimeout(timer);
      timer = window.setTimeout(() => (moving = false), 260);
    }
    lens = next;
  }

  $effect(() => {
    void value;
    void options;
    measure();
  });

  $effect(() => {
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  });

  function onKey(e: KeyboardEvent) {
    const i = options.findIndex((o) => o.value === value);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const n = (i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length;
      value = options[n].value;
      track?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`)?.focus();
    }
  }
</script>

<div class="seg" role="radiogroup" aria-label={label} bind:this={track}>
  <span
    class="lens"
    class:moving
    style:transform={`translateX(${lens.left}px)`}
    style:width={`${lens.width}px`}
    aria-hidden="true"
    use:liquid={{ bezel: 14, refraction: 34, dispersion: 0.08, blur: 0.4, saturate: 1.8 }}
  ></span>
  {#each options as o (o.value)}
    <button
      type="button"
      role="radio"
      aria-checked={o.value === value}
      tabindex={o.value === value ? 0 : -1}
      data-value={o.value}
      onclick={() => (value = o.value)}
      onkeydown={onKey}
    >{o.label}</button>
  {/each}
</div>

<style>
  .seg {
    display: inline-flex;
    position: relative;
    padding: 4px;
    border-radius: 999px;
    gap: 2px;
    /* A plain track: a glass container would hide the page from the glass lens inside it. */
    background: color-mix(in srgb, var(--glass-fill) 45%, transparent);
    box-shadow: inset 0 1px 2px rgba(16, 32, 54, 0.12), inset 0 0 0 1px color-mix(in srgb, #ffffff 40%, transparent);
  }
  .lens {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 0;
    border-radius: 999px;
    --lg-tint: color-mix(in srgb, #ffffff 16%, transparent);
    transition:
      transform var(--lo-dur-spring-smooth, 320ms) var(--lo-spring-smooth, cubic-bezier(0.2, 1.3, 0.35, 1)),
      width var(--lo-dur-spring-smooth, 320ms) var(--lo-spring-smooth, cubic-bezier(0.2, 1.3, 0.35, 1)),
      scale var(--lo-dur-spring-snappy, 180ms) ease;
    z-index: 0;
  }
  .lens.moving { scale: 1.08 0.9; }
  button {
    position: relative;
    z-index: 1;
    border: 0;
    background: none;
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-2);
    padding: 8px 18px;
    border-radius: 999px;
    cursor: pointer;
    transition: color 0.2s ease;
  }
  button[aria-checked='true'] { color: var(--ink); }
  button:focus-visible { outline: 2px solid var(--color-cyan, #2b8cff); outline-offset: 1px; }
  @media (prefers-reduced-motion: reduce) {
    .lens { transition: none; }
    .lens.moving { scale: none; }
  }
</style>
