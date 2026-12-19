<script lang="ts">
  import type { EnglishCoachHomeState, EnglishCoachMode } from '../../../lib';
  import Icon from '../../Icon.svelte';
  import { formatRelativeTime } from '../../format';
  import CoachComposer from './CoachComposer.svelte';
  import {
    COACH_EXAMPLES,
    COACH_MODES,
    MODE_HINTS,
    MODE_ICONS,
    MODE_LABELS,
    sessionLabel
  } from './coachMeta';

  interface Props {
    homeState: EnglishCoachHomeState;
    loading: boolean;
    error: string;
    bootError: string;
    input: string;
    busy: boolean;
    modeBusy: EnglishCoachMode | null;
    onSend: (text: string) => void;
    onMode: (mode: EnglishCoachMode) => void;
    onContinue: () => void;
    onOpenHistory: () => void;
    onNewChat: () => void;
    onOpenArticles: () => void;
    onOpenPaste: () => void;
    onRetry: () => void;
    onDismissBootError: () => void;
  }

  let {
    homeState,
    loading,
    error,
    bootError,
    input = $bindable(''),
    busy,
    modeBusy,
    onSend,
    onMode,
    onContinue,
    onOpenHistory,
    onNewChat,
    onOpenArticles,
    onOpenPaste,
    onRetry,
    onDismissBootError
  }: Props = $props();

  function useExample(example: string) {
    if (busy) return;
    input = example;
  }
</script>

<div class="coach-home">
  <header class="home-head">
    <div class="home-brand">
      <p class="home-eyebrow">英语练 · Coach</p>
      <h1 class="home-title">今天，想怎么练英语？</h1>
      <p class="home-sub">选一篇读过的文章，或直接告诉 Coach 你的想法。左边对话、右边练习，草稿和进度都会保留。</p>
    </div>
    <div class="home-top-actions">
      <button type="button" class="btn btn-sm" onclick={onOpenHistory}>
        <Icon name="timeline" size={15} />历史
      </button>
      <button type="button" class="btn btn-sm" onclick={onNewChat} disabled={busy}>
        <Icon name="plus" size={15} />新对话
      </button>
    </div>
  </header>

  {#if bootError}
    <div class="home-alert" role="alert">
      <p class="alert alert-error">{bootError}</p>
      <div class="home-alert-actions">
        <button type="button" class="btn btn-sm" onclick={onRetry}>重试</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick={onDismissBootError}>忽略并留在首页</button>
      </div>
    </div>
  {/if}
  {#if error}
    <div class="home-alert" role="alert">
      <p class="alert alert-error">{error}</p>
      <div class="home-alert-actions">
        <button type="button" class="btn btn-sm" onclick={onRetry}>重试</button>
      </div>
    </div>
  {/if}

  <section class="home-composer tile-card" aria-label="开始练习">
    <CoachComposer
      bind:value={input}
      {busy}
      onSend={onSend}
      onOpenArticles={onOpenArticles}
      placeholder="说说你想练什么，或输入 @ 选文章…"
    />
    <div class="home-composer-foot">
      <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={onOpenPaste}>
        <Icon name="note" size={15} />粘贴一段文本
      </button>
      <span class="v-hint">Enter 发送 · Shift+Enter 换行 · 输入 @ 打开英语读</span>
    </div>
  </section>

  <section class="home-section" aria-labelledby="coach-home-modes">
    <div class="home-section-head">
      <h2 id="coach-home-modes">直接开始</h2>
      <span class="v-hint">先选练法，进入工作区后也可以随时切换</span>
    </div>
    <div class="mode-grid">
      {#each COACH_MODES as mode (mode)}
        <button
          type="button"
          class="mode-card"
          disabled={busy || modeBusy !== null}
          aria-label={`开始${MODE_LABELS[mode]}练习`}
          onclick={() => onMode(mode)}
        >
          <span class="mode-icon" aria-hidden="true">
            <Icon name={MODE_ICONS[mode]} size={18} />
          </span>
          <span class="mode-name">{MODE_LABELS[mode]}</span>
          <span class="mode-hint">{MODE_HINTS[mode]}</span>
          <span class="mode-cta">
            {#if modeBusy === mode}
              正在打开…
            {:else}
              开始 <span aria-hidden="true">→</span>
            {/if}
          </span>
        </button>
      {/each}
    </div>
  </section>

  <section class="home-section" aria-label="示例起手式">
    <div class="example-row">
      <span class="example-label">试试：</span>
      {#each COACH_EXAMPLES as example (example)}
        <button type="button" class="example-chip" disabled={busy} onclick={() => useExample(example)}>
          {example}
        </button>
      {/each}
    </div>
  </section>

  {#if homeState.lastSession}
    {@const last = homeState.lastSession}
    <section class="continue-card tile-card" aria-label="继续上次练习">
      <div class="continue-main">
        <span class="continue-label">继续上次练习</span>
        <strong class="continue-title">{sessionLabel(last.session)}</strong>
        <span class="continue-meta">
          {MODE_LABELS[last.session.mode]} · {formatRelativeTime(last.session.updatedAt)}{#if last.material}
            · {last.material.title}{/if}
        </span>
      </div>
      <button type="button" class="btn btn-primary" onclick={onContinue}>
        <Icon name="play" size={14} />继续上次练习
      </button>
    </section>
  {/if}

  {#if loading}
    <p class="home-loading v-hint" role="status">正在读取练习记录…</p>
  {/if}
</div>

<style>
  .coach-home {
    width: min(840px, 100%);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .home-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding-top: 4px;
  }

  .home-brand {
    min-width: 0;
  }

  .home-eyebrow {
    margin: 0 0 4px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--green-700);
  }

  .home-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(26px, 3vw, 36px);
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .home-sub {
    margin: 8px 0 0;
    max-width: 56ch;
    font-size: 14px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .home-top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .home-alert {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .home-alert p {
    margin: 0;
  }

  .home-alert-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .home-composer {
    padding: 14px 16px 10px;
    border-radius: 18px;
  }

  .home-composer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    flex-wrap: wrap;
    margin-top: 8px;
  }

  .home-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .home-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px 12px;
    flex-wrap: wrap;
  }

  .home-section-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    color: var(--ink);
  }

  .mode-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
    gap: 10px;
  }

  .mode-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    min-width: 0;
    padding: 13px 14px 11px;
    text-align: left;
    color: var(--ink);
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    box-shadow: var(--shadow);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .mode-card:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 36%, var(--card));
    transform: translateY(-2px);
    box-shadow: var(--shadow-card);
  }

  .mode-card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .mode-card:disabled {
    opacity: 0.62;
  }

  .mode-icon {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mode-name {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    line-height: 1.25;
    color: var(--ink);
  }

  .mode-hint {
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .mode-cta {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-top: auto;
    padding-top: 4px;
    font-size: 12px;
    font-weight: 700;
    color: var(--green-700);
  }

  .example-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
  }

  .example-label {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .example-chip {
    padding: 5px 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.5;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .example-chip:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .example-chip:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .continue-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 16px 18px;
  }

  .continue-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }

  .continue-label {
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--green-700);
  }

  .continue-title {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .continue-meta {
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .home-loading {
    margin: 0;
    text-align: center;
  }

  @media (max-width: 719px) {
    .coach-home {
      gap: 14px;
    }

    .home-head {
      align-items: flex-start;
    }

    .mode-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .home-composer {
      padding: 12px 12px 9px;
    }

    .continue-card {
      align-items: flex-start;
      flex-direction: column;
    }
  }
</style>
