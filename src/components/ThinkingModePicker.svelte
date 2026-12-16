<script lang="ts">
  import type { ThinkingMode } from '../lib';
  import { storeThinkingMode, THINKING_MODES } from './thinkingModes';

  interface Props {
    value: ThinkingMode;
    disabled?: boolean;
    onChange: (mode: ThinkingMode) => void;
  }

  let { value, disabled = false, onChange }: Props = $props();
  const uid = `tm-${Math.random().toString(36).slice(2, 8)}`;

  function pick(event: Event) {
    const mode = (event.currentTarget as HTMLSelectElement).value as ThinkingMode;
    storeThinkingMode(mode);
    onChange(mode);
  }

  let hint = $derived(THINKING_MODES.find((m) => m.id === value)?.hint ?? '');
</script>

<span class="picker" title={hint}>
  <label class="sr-only" for={uid}>思考模式</label>
  <select id={uid} class="picker-select" {value} {disabled} onchange={pick}>
    {#each THINKING_MODES as mode (mode.id)}
      <option value={mode.id}>{mode.label}</option>
    {/each}
  </select>
</span>

<style>
  .picker { display: inline-flex; }
  .picker-select {
    appearance: none;
    -webkit-appearance: none;
    padding: 4px 26px 4px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background:
      var(--paper-2, #fff)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%236a7a90' stroke-width='2.5'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")
      no-repeat right 9px center;
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .picker-select:disabled { opacity: 0.6; cursor: default; }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
    clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
  }
</style>
