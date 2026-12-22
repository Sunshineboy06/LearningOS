<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import {
    APP_VERSION,
    FEEDBACK_EMAIL,
    FEEDBACK_GITHUB,
    OFFICIAL_SITE,
    RELEASE_NOTES
  } from './settings/releaseNotes';

  let { onClose }: { onClose: () => void } = $props();
  const latest = RELEASE_NOTES[0];
  let cardEl = $state<HTMLElement | null>(null);

  onMount(() => {
    cardEl?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  });

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="whatsnew-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
  <div
    class="whatsnew-card"
    bind:this={cardEl}
    role="dialog"
    aria-modal="true"
    aria-labelledby="whatsnew-title"
  >
    <header class="wn-head">
      <div>
        <span class="wn-kicker">更新说明 · {APP_VERSION}</span>
        <h2 id="whatsnew-title">{latest?.title ?? 'Learning OS 更新'}</h2>
      </div>
      <button type="button" class="wn-close" aria-label="关闭更新说明" onclick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </header>

    {#if latest}
      {#if latest.summary}
        <p class="wn-summary">{latest.summary}</p>
      {/if}
      {#if latest.sections?.length}
        <div class="wn-sections">
          {#each latest.sections as section (section.title)}
            <section class="wn-section">
              <h3>{section.title}</h3>
              <ul class="wn-list">
                {#each section.items as item (item)}
                  <li>{item}</li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      {:else}
        <ul class="wn-list">
          {#each latest.items as item (item)}
            <li>{item}</li>
          {/each}
        </ul>
      {/if}
    {/if}

    <footer class="wn-foot">
      <div class="wn-feedback">
        <span>有建议或遇到问题？</span>
        <a href={`mailto:${FEEDBACK_EMAIL}`}>{FEEDBACK_EMAIL}</a>
        <a class="wn-github" href={FEEDBACK_GITHUB} target="_blank" rel="noopener noreferrer">GitHub Issues</a>
        <a href={`${OFFICIAL_SITE}/changelog/`} target="_blank" rel="noopener noreferrer">历史更新日志</a>
      </div>
      <button type="button" class="btn btn-primary" data-autofocus onclick={onClose}>知道了</button>
    </footer>
  </div>
</div>

<style>
  .whatsnew-backdrop {
    position: fixed;
    inset: var(--titlebar-h, 0px) 0 0 0;
    z-index: 85;
    display: grid;
    place-items: center;
    padding: 20px 16px;
    background: rgba(14, 25, 43, 0.32);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .whatsnew-card {
    width: min(560px, 100%);
    max-height: calc(100dvh - 48px);
    overflow-y: auto;
    padding: 24px 26px 20px;
    border-radius: 22px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .wn-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .wn-kicker { font-size: 12px; font-weight: 700; letter-spacing: 0.04em; color: var(--green-700); }
  h2 { margin: 4px 0 0; font-size: 21px; line-height: 1.35; }
  .wn-close {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    color: var(--ink-2);
    flex: none;
  }
  .wn-close:hover { background: var(--paper-2); color: var(--ink); }
  .wn-list {
    margin: 0;
    padding: 0 0 0 18px;
    display: grid;
    gap: 7px;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
  }
  .wn-summary {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--ink-2);
  }
  .wn-sections { display: grid; gap: 14px; }
  .wn-section { display: grid; gap: 6px; }
  .wn-section h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--ink);
  }
  .wn-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px solid var(--rule);
  }
  .wn-feedback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    font-size: 12.5px;
    color: var(--ink-3);
  }
  .wn-feedback a { color: var(--green-700); font-weight: 600; overflow-wrap: anywhere; }
  .wn-github { color: var(--ink-2) !important; }
  @media (max-width: 560px) {
    .whatsnew-card { padding: 20px 18px 16px; }
  }
</style>
