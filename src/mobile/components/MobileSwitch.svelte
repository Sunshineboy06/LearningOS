<script lang="ts">
  import { androidBridge } from '../bridge';

  interface Props {
    checked?: boolean;
    disabled?: boolean;
    label: string;
    onchange?: (next: boolean) => void;
  }

  let { checked = $bindable(false), disabled = false, label, onchange }: Props = $props();

  function toggle() {
    if (disabled) return;
    checked = !checked;
    androidBridge.haptic('toggle');
    onchange?.(checked);
  }
</script>

<button
  type="button"
  class="m-switch"
  class:is-on={checked}
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={toggle}
>
  <span class="m-switch-thumb" aria-hidden="true"></span>
</button>

<style>
  .m-switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 50px;
    height: 30px;
    padding: 3px;
    border: 1px solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background-color 280ms var(--m-ease-smooth),
      border-color 280ms var(--m-ease-smooth);
  }

  .m-switch.is-on {
    background: var(--m-accent);
    border-color: var(--m-accent);
  }

  .m-switch:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .m-switch-thumb {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 2px 6px rgba(19, 57, 106, 0.22);
    transform: translateX(0);
    transition:
      transform 320ms var(--m-ease-bouncy),
      width 180ms var(--m-ease-snappy);
    will-change: transform;
  }

  .m-switch:active:not(:disabled) .m-switch-thumb {
    width: 26px;
  }

  .m-switch.is-on .m-switch-thumb {
    transform: translateX(20px);
  }

  .m-switch.is-on:active:not(:disabled) .m-switch-thumb {
    transform: translateX(16px);
  }
</style>
