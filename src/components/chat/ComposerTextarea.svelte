<script lang="ts">
  import { tick } from 'svelte';

  interface Props {
    value?: string;
    placeholder?: string;
    ariaLabel: string;
    disabled?: boolean;
    /** While busy, Enter keeps editing instead of submitting or queueing another request. */
    busy?: boolean;
    minHeight?: number;
    maxHeight?: number;
    rows?: number;
    className?: string;
    dataCompanionInput?: boolean;
    element?: HTMLTextAreaElement | null;
    onSubmit?: () => void;
    onKeydown?: (event: KeyboardEvent) => void;
    onInputChange?: (value: string) => void;
    onFocus?: () => void;
    onBlur?: () => void;
  }

  let {
    value = $bindable(''),
    placeholder = '',
    ariaLabel,
    disabled = false,
    busy = false,
    minHeight = 40,
    maxHeight = 132,
    rows = 1,
    className = '',
    dataCompanionInput = false,
    element = $bindable(null),
    onSubmit,
    onKeydown,
    onInputChange,
    onFocus,
    onBlur
  }: Props = $props();

  let composing = $state(false);
  let compositionEndedAt = 0;

  function resize() {
    const el = element;
    if (!el) return;
    el.style.height = 'auto';
    const measured = typeof el.scrollHeight === 'number' ? el.scrollHeight : 0;
    const next = Math.min(maxHeight, Math.max(minHeight, measured || minHeight));
    el.style.height = `${next}px`;
    el.style.overflowY = measured > maxHeight ? 'auto' : 'hidden';
  }

  $effect(() => {
    void value;
    void element;
    void tick().then(resize);
  });

  function onCompositionStart() {
    composing = true;
  }

  function onCompositionEnd() {
    composing = false;
    compositionEndedAt = Date.now();
    void tick().then(resize);
  }

  function handleInput(event: Event) {
    const next = (event.currentTarget as HTMLTextAreaElement).value;
    if (next !== value) value = next;
    resize();
    onInputChange?.(next);
  }

  function handleKeydown(event: KeyboardEvent) {
    onKeydown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.isComposing || composing || event.keyCode === 229) return;
    if (Date.now() - compositionEndedAt < 60) return;
    if (disabled || busy || !onSubmit) return;
    event.preventDefault();
    onSubmit();
  }
</script>

<textarea
  bind:this={element}
  class="composer-input {className}"
  data-companion-input={dataCompanionInput ? '' : undefined}
  aria-label={ariaLabel}
  rows={rows}
  bind:value
  {placeholder}
  {disabled}
  oninput={handleInput}
  onkeydown={handleKeydown}
  oncompositionstart={onCompositionStart}
  oncompositionend={onCompositionEnd}
  onfocus={() => onFocus?.()}
  onblur={() => onBlur?.()}
  style:min-height={`${minHeight}px`}
  style:max-height={`${maxHeight}px`}
></textarea>

<style>
  .composer-input {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    color: var(--ink);
    font: inherit;
    line-height: 1.55;
    overflow-y: hidden;
  }
  .composer-input::placeholder {
    color: var(--ink-3);
  }
  .composer-input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
</style>