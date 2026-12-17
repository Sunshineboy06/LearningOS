<script lang="ts">
  import { liquid } from './liquid';

  let {
    value = $bindable(50),
    min = 0,
    max = 100,
    step = 1,
    label
  }: { value?: number; min?: number; max?: number; step?: number; label: string } = $props();

  const pct = $derived(((value - min) / (max - min || 1)) * 100);
  let active = $state(false);
</script>

<div class="slider" class:active style:--pct={`${pct}%`}>
  <div class="track" aria-hidden="true"><i></i></div>
  <span class="thumb" aria-hidden="true" use:liquid={{ bezel: 12, refraction: 32, dispersion: 0.06, blur: 0.3, saturate: 1.8 }}></span>
  <input
    type="range"
    {min}
    {max}
    {step}
    aria-label={label}
    bind:value
    onpointerdown={() => (active = true)}
    onpointerup={() => (active = false)}
    onpointercancel={() => (active = false)}
    onblur={() => (active = false)}
  />
</div>

<style>
  .slider { position: relative; flex: 1; height: 36px; min-width: 120px; }
  .track {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 6px;
    margin-top: -3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    overflow: hidden;
  }
  /* The filled part is the one place with colour: the Learning OS blue (dark themes swap it). */
  .track i { display: block; height: 100%; width: var(--pct); background: var(--accent, #2b7fff); }
  .thumb {
    position: absolute;
    top: 50%;
    left: var(--pct);
    width: 38px;
    height: 26px;
    margin: -13px 0 0 -19px;
    border-radius: 999px;
    --lg-tint: color-mix(in srgb, #ffffff 26%, transparent);
    pointer-events: none;
    transition: scale 0.4s cubic-bezier(0.2, 1.35, 0.35, 1);
  }
  .slider.active .thumb { scale: 1.35 1.2; }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .slider:has(input:focus-visible) .thumb { box-shadow: 0 0 0 2px var(--color-cyan, #2b8cff); }
  @media (prefers-reduced-motion: reduce) { .thumb { transition: none; } .slider.active .thumb { scale: none; } }
</style>
