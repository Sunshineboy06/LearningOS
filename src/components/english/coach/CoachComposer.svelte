<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '../../Icon.svelte';
  import { BorderTrail } from '../../motion';

  interface Props {
    value?: string;
    busy?: boolean;
    placeholder?: string;
    compact?: boolean;
    focusToken?: number;
    onSend: (text: string) => void | Promise<void>;
    onOpenArticles?: () => void;
  }

  let {
    value = $bindable(''),
    busy = false,
    placeholder = '说说你想练什么，或输入 @ 选文章…',
    compact = false,
    focusToken = 0,
    onSend,
    onOpenArticles
  }: Props = $props();

  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let focused = $state(false);

  $effect(() => {
    if (focusToken <= 0) return;
    void tick().then(() => {
      inputEl?.focus();
      const len = inputEl?.value.length ?? 0;
      try {
        inputEl?.setSelectionRange(len, len);
      } catch {
        // ignore
      }
    });
  });

  function handleInput(event: Event) {
    const target = event.currentTarget as HTMLTextAreaElement;
    const next = target.value;
    if (next.endsWith('@') && onOpenArticles) {
      value = next.slice(0, -1);
      onOpenArticles();
      return;
    }
    value = next;
  }

  function submit() {
    if (busy) return;
    const text = value.trim();
    if (!text) return;
    void onSend(text);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submit();
    }
  }
</script>

<BorderTrail active={focused || busy} radius={compact ? '13px' : '16px'} class="composer-trail">
  <div class="composer" class:is-compact={compact}>
    <textarea
      bind:this={inputEl}
      class="composer-input"
      rows={compact ? 2 : 3}
      {placeholder}
      aria-label="告诉 Coach 你想练什么"
      value={value}
      disabled={busy}
      oninput={handleInput}
      onkeydown={handleKeydown}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
    ></textarea>
    <div class="composer-actions">
      {#if onOpenArticles}
        <button type="button" class="btn btn-sm btn-ghost composer-article-btn" disabled={busy} onclick={onOpenArticles}>
          <Icon name="library" size={15} />@ 英语读
        </button>
      {:else}
        <span></span>
      {/if}
      <button type="button" class="btn btn-sm btn-primary" disabled={busy || !value.trim()} onclick={submit}>
        {busy ? '发送中…' : '发送'}
      </button>
    </div>
  </div>
</BorderTrail>

<style>
  .composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 13px 9px;
    border: 1px solid var(--rule);
    border-radius: 16px;
    background: var(--card);
    transition:
      border-color var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .composer:focus-within {
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
  }

  .composer-input {
    width: 100%;
    min-height: 76px;
    padding: 0;
    border: 0;
    outline: none;
    resize: vertical;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 15px;
    line-height: 1.65;
  }

  .composer-input::placeholder {
    color: var(--ink-3);
  }

  .composer.is-compact {
    padding: 9px 11px 8px;
    border-radius: 13px;
  }

  .composer.is-compact .composer-input {
    min-height: 50px;
    font-size: 14px;
  }

  .composer-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .composer-article-btn {
    padding-left: 8px;
    padding-right: 10px;
  }

  @media (max-width: 719px) {
    .composer-input {
      font-size: 15px;
    }
  }
</style>
