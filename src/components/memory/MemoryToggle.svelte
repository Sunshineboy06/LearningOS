<script lang="ts">
  interface Props {
    checked: boolean;
    /** Accessible name for the switch. */
    label: string;
    disabled?: boolean;
    onchange: () => void;
    showText?: boolean;
  }

  let { checked, label, disabled = false, onchange, showText = true }: Props = $props();
</script>

<button
  type="button"
  role="switch"
  class="mem-toggle"
  class:on={checked}
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={onchange}
>
  <span class="track" aria-hidden="true"><span class="thumb"></span></span>
  {#if showText}<span class="state-text">{checked ? '开' : '关'}</span>{/if}
</button>

<style>
  .mem-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 3px 4px;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-2);
    cursor: pointer;
    flex-shrink: 0;
  }
  .mem-toggle:disabled { opacity: 0.55; cursor: not-allowed; }
  .mem-toggle:focus-visible { outline: 2px solid var(--color-cyan, #2b7fff); outline-offset: 2px; }
  .track {
    position: relative;
    width: 42px;
    height: 24px;
    border-radius: 999px;
    background: var(--rule-strong, #b4c6dc);
    border: 1px solid var(--rule);
    transition: background-color 0.18s ease, border-color 0.18s ease;
    flex-shrink: 0;
  }
  .mem-toggle.on .track {
    background: var(--color-cyan, #2b7fff);
    border-color: transparent;
  }
  .thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--paper-2, #ffffff);
    box-shadow: 0 1px 3px rgba(19, 57, 106, 0.28);
    transition: transform 0.18s ease;
  }
  .mem-toggle.on .thumb { transform: translateX(18px); }
  .state-text { font-size: 12.5px; font-weight: 600; color: var(--ink-2); }
  .mem-toggle.on .state-text { color: var(--green-800, #13396a); }

  @media (prefers-reduced-motion: reduce) {
    .track, .thumb { transition: none; }
  }
</style>
