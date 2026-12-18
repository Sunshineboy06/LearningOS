<script lang="ts">
  import type { ThinkingMode } from '../lib';
  import { storeThinkingMode, THINKING_MODES } from './thinkingModes';
  import GlassSelect from './GlassSelect.svelte';

  interface Props {
    value: ThinkingMode;
    disabled?: boolean;
    onChange: (mode: ThinkingMode) => void;
  }

  let { value, disabled = false, onChange }: Props = $props();

  const options = THINKING_MODES.map((mode) => ({
    value: mode.id,
    label: mode.label,
    description: mode.hint
  }));

  let hint = $derived(THINKING_MODES.find((m) => m.id === value)?.hint ?? '');

  function pick(next: string) {
    const mode = next as ThinkingMode;
    storeThinkingMode(mode);
    onChange(mode);
  }
</script>

<GlassSelect
  {value}
  {options}
  onChange={pick}
  label="思考方式"
  title={`思考方式：${THINKING_MODES.find((m) => m.id === value)?.label ?? ''}——${hint}`}
  {disabled}
  variant="chip"
  icon="brain"
  align="right"
/>
