<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { ArticleSummary } from '../../lib';

  interface Props {
    articles: ArticleSummary[];
    selectedId: string;
    hint?: string;
    meta?: string;
    badge?: string;
    badgeTone?: 'ok' | 'neutral';
    disabled?: boolean;
    onSelect: (id: string) => void;
    primaryLabel?: string;
    onPrimary?: () => void;
    secondaryLabel?: string;
    onSecondary?: () => void;
    /** When the article cannot drive this pane yet (e.g. no AI), show the reason and 去设置. */
    lockedTitle?: string;
    lockedNote?: string;
    onGoSettings?: () => void;
  }

  let {
    articles,
    selectedId,
    hint = '',
    meta = '',
    badge = '',
    badgeTone = 'neutral',
    disabled = false,
    onSelect,
    primaryLabel = '',
    onPrimary,
    secondaryLabel = '',
    onSecondary,
    lockedTitle = '',
    lockedNote = '',
    onGoSettings
  }: Props = $props();

  let open = $state(false);
  let selected = $derived(articles.find((a) => a.id === selectedId) ?? articles[0] ?? null);

  function readPos(a: ArticleSummary): string {
    const pct = Math.round(Math.max(0, Math.min(1, a.progress || 0)) * 100);
    const page = a.pageCount && a.lastPage
      ? `第 ${a.lastPage} / ${a.pageCount} 页 · `
      : a.lastPage
        ? `第 ${a.lastPage} 页 · `
        : '';
    return `${page}已读 ${pct}%`;
  }

  function pick(id: string) {
    if (disabled) return;
    open = false;
    if (id !== selectedId) onSelect(id);
  }
</script>

<section class="source-card" class:is-locked={!!lockedTitle} aria-label="来自你读过的文章">
  <div class="src-badge" aria-hidden="true">Aa</div>
  <div class="src-main">
    <span class="src-kicker">来自你读过的文章</span>
    {#if selected}
      <h3 class="src-title">{selected.title}</h3>
      <div class="src-meta">
        <span>读到 <b>{readPos(selected)}</b></span>
        {#if meta}<span aria-hidden="true">·</span><span>{meta}</span>{/if}
        {#if badge}<span class="src-pill" class:is-ok={badgeTone === 'ok'}>{badge}</span>{/if}
      </div>
    {/if}
    {#if lockedTitle}
      <p class="src-note is-warn">{lockedTitle}</p>
      {#if lockedNote}<p class="src-note">{lockedNote}</p>{/if}
    {:else if hint}
      <p class="src-note">{hint}</p>
    {/if}
  </div>

  <div class="src-actions">
    {#if lockedTitle}
      {#if onGoSettings}
        <button type="button" class="btn btn-sm btn-soft" onclick={onGoSettings}><Icon name="settings" size={16} />去设置</button>
      {/if}
    {:else}
      {#if articles.length > 0}
        <details class="picker" bind:open>
          <summary class:is-disabled={disabled}>
            换一篇 <small>最近 {articles.length} 篇</small><span class="caret" aria-hidden="true">▾</span>
          </summary>
          <div class="menu" role="listbox" aria-label="最近读过的文章">
            {#each articles as a (a.id)}
              <button
                type="button"
                role="option"
                aria-selected={a.id === selectedId}
                class="menu-item"
                class:is-active={a.id === selectedId}
                disabled={disabled}
                onclick={() => pick(a.id)}
              >
                <span class="mi-main">
                  <strong>{a.title}</strong>
                  <small>{readPos(a)}</small>
                </span>
                {#if a.id === selectedId}<span class="tick" aria-hidden="true">✓</span>{/if}
              </button>
            {/each}
            <div class="menu-foot">只列最近读过、可正常阅读的英文文章，最多 5 篇。</div>
          </div>
        </details>
      {/if}
      {#if primaryLabel && onPrimary}
        <button type="button" class="btn btn-sm btn-soft" disabled={disabled} onclick={onPrimary}>{primaryLabel}</button>
      {/if}
      {#if secondaryLabel && onSecondary}
        <button type="button" class="btn btn-sm" disabled={disabled} onclick={onSecondary}>{secondaryLabel}</button>
      {/if}
    {/if}
  </div>
</section>

<style>
  .source-card {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 13px;
    padding: 14px 16px;
    border-radius: var(--radius-card, 16px);
    border: 1px solid color-mix(in srgb, var(--color-cyan) 28%, var(--glass-edge, var(--rule)));
    background: color-mix(in srgb, var(--green-wash) 55%, var(--glass-fill, var(--card)));
    margin-bottom: 16px;
  }
  .source-card.is-locked {
    border-style: dashed;
    border-color: var(--glass-edge-hover, var(--rule));
    background: color-mix(in srgb, var(--glass-fill, var(--card)) 88%, transparent);
  }
  .src-badge {
    flex: none;
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
    border-radius: var(--radius-sm, 11px);
    background: var(--glass-fill-hover, var(--paper-2));
    border: 1px solid var(--glass-edge, var(--rule));
    color: var(--green-700);
    font-weight: 700;
    font-size: 14px;
    letter-spacing: -0.02em;
  }
  .is-locked .src-badge { color: var(--ink-3); }
  .src-main {
    flex: 1 1 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .src-kicker {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--green-700);
    letter-spacing: 0.04em;
  }
  .src-title {
    margin: 0;
    font-size: 15px;
    line-height: 1.35;
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .src-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--ink-2);
  }
  .src-meta b { color: var(--ink); font-weight: 650; }
  .src-pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
    white-space: nowrap;
  }
  .src-pill.is-ok {
    border-color: transparent;
    background: var(--success-wash);
    color: var(--success);
  }
  .src-note {
    margin: 4px 0 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }
  .src-note.is-warn { color: var(--brass-ink, var(--ink)); }
  .src-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .btn-soft {
    background: color-mix(in srgb, var(--green-wash) 80%, var(--glass-fill, var(--card)));
    border-color: color-mix(in srgb, var(--green-700) 24%, var(--glass-edge, var(--rule)));
    color: var(--green-800);
  }

  .picker { position: relative; }
  .picker summary {
    list-style: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-sm, 9px);
    border: 1px solid var(--glass-edge, var(--rule));
    background: var(--glass-fill-hover, var(--paper-2));
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .picker summary::-webkit-details-marker { display: none; }
  .picker summary small { font-size: 11px; color: var(--ink-3); font-weight: 500; }
  .picker summary .caret { font-size: 10px; color: var(--ink-3); }
  .picker[open] summary {
    border-color: color-mix(in srgb, var(--color-cyan) 45%, transparent);
    box-shadow: 0 0 0 2px var(--green-wash);
  }
  .picker summary.is-disabled { opacity: 0.6; cursor: default; }
  .menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 6px);
    right: 0;
    width: 348px;
    max-width: calc(100vw - 48px);
    padding: 6px;
    border-radius: var(--radius-control, 13px);
    border: 1px solid var(--glass-edge, var(--rule));
    background: var(--paper-2);
    box-shadow: var(--shadow-float, 0 16px 38px rgba(19, 57, 106, 0.18));
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .menu-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 8px 10px;
    border: 0;
    border-radius: var(--radius-sm, 9px);
    background: transparent;
    text-align: left;
  }
  .menu-item:hover:not(:disabled), .menu-item.is-active { background: var(--green-wash); }
  .mi-main { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .mi-main strong {
    font-size: 12.5px;
    font-weight: 650;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 270px;
  }
  .mi-main small { font-size: 11px; color: var(--ink-3); white-space: nowrap; }
  .tick { flex: none; color: var(--green-700); font-size: 12px; font-weight: 700; padding-top: 1px; }
  .menu-foot {
    margin-top: 3px;
    padding: 7px 10px 4px;
    border-top: 1px solid var(--rule);
    font-size: 11px;
    color: var(--ink-3);
  }

  @media (max-width: 719px) {
    .source-card { flex-wrap: wrap; padding: 12px 13px; }
    .src-actions { width: 100%; }
    .menu { right: auto; left: 0; }
    .mi-main strong { max-width: 205px; }
  }
</style>
