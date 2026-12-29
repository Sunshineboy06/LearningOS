<script lang="ts">
  import Icon from '../../../components/Icon.svelte';

  let { paragraphs, active, pins = $bindable(), onJump, onClose, embedded = false }: {
    paragraphs: string[];
    active: number;
    pins: number[];
    onJump: (index: number) => void;
    onClose: () => void;
    embedded?: boolean;
  } = $props();
  let query = $state('');
  let savedOnly = $state(false);
  const results = $derived.by(() => {
    const term = query.trim().toLowerCase();
    return paragraphs.flatMap((text, i) => {
      if (savedOnly && !pins.includes(i)) return [];
      const pos = text.toLowerCase().indexOf(term);
      if (pos < 0) return [];
      const start = Math.max(0, pos - 12);
      return [{ i, sample: (start ? '…' : '') + text.slice(start, start + 90) }];
    });
  });
</script>

<aside class="m-pi" class:is-embedded={embedded} aria-label="段落导航">
  <header class="m-pi-head">
    <div class="m-pi-title">
      <span class="m-pi-kicker">段落导航</span>
      <strong>第 {active + 1} / {paragraphs.length} 段</strong>
    </div>
    {#if !embedded}
      <button type="button" class="m-pi-close" aria-label="收起段落" onclick={onClose}>
        <Icon name="close" size={16} />
      </button>
    {/if}
  </header>
  <input type="search" data-find-paragraph aria-label="搜索正文" placeholder="搜索正文" bind:value={query} />
  <button type="button" class="filter" aria-pressed={savedOnly} onclick={() => (savedOnly = !savedOnly)}>
    本次回看 {pins.length}
  </button>
  <div class="results">
    {#each results as row (row.i)}
      <div class="row" class:current={active === row.i}>
        <button class="jump" type="button" data-jump-para={row.i} onclick={() => onJump(row.i)}>
          <span>{row.i + 1}　{row.sample}</span>
        </button>
        <button
          type="button"
          class="pin"
          aria-label={`回看第 ${row.i + 1} 段`}
          aria-pressed={pins.includes(row.i)}
          data-pin-para={row.i}
          onclick={() => (pins = pins.includes(row.i) ? pins.filter((i) => i !== row.i) : [...pins, row.i])}
        >
          <Icon name="bookmark" size={16} />
        </button>
      </div>
    {:else}
      <p class="m-pi-empty">{query ? '没有匹配的段落' : '轻点段落旁的书签，留在这里回看。'}</p>
    {/each}
  </div>
</aside>

<style>
  .m-pi {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    flex: 1;
    color: var(--m-ink);
    font-size: var(--m-type-meta);
  }

  .m-pi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-pi-title {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .m-pi-kicker {
    font-size: var(--m-type-meta);
    font-weight: 500;
    color: var(--m-ink-3);
  }

  .m-pi-title strong {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-pi-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: 1px solid var(--m-air-border);
    border-radius: 50%;
    background: var(--m-surface);
    color: var(--m-ink-2);
    cursor: pointer;
  }

  input,
  button {
    border: 0;
    border-radius: var(--m-radius-pill);
    color: inherit;
    font: inherit;
    background: transparent;
    min-height: 44px;
    min-width: 44px;
    cursor: pointer;
  }

  input,
  .filter {
    background: var(--m-surface);
    border: 1px solid var(--m-air-border);
    padding-inline: 12px;
  }

  input[type='search']::-webkit-search-cancel-button {
    display: none;
  }

  input:focus-visible {
    outline: none;
    border-color: var(--m-accent-soft);
  }

  input::placeholder {
    color: var(--m-ink-3);
  }

  .filter {
    text-align: left;
    padding-inline: 16px;
    font-weight: 500;
  }

  .filter[aria-pressed='true'] {
    color: var(--m-primary-fg);
    background: var(--m-btn-primary-bg);
    border-color: transparent;
  }

  .results {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-bottom: 1px solid var(--m-rule-soft);
  }

  .current {
    border-radius: 12px;
    color: var(--m-primary);
    background: var(--m-accent-wash);
    border-bottom-color: transparent;
  }

  .jump {
    text-align: left;
    padding: 8px;
    flex: 1;
    min-width: 0;
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .jump span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .pin {
    color: var(--m-ink-3);
    flex-shrink: 0;
  }

  .pin[aria-pressed='true'] {
    color: var(--m-primary);
    background: transparent;
  }

  .m-pi-empty {
    margin: 0;
    padding: 8px;
    color: var(--m-ink-3);
    line-height: 1.55;
  }
</style>
