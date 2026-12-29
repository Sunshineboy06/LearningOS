<script lang="ts">
  import type { EnglishCoachEvidenceProfile, EnglishCoachHomeState, EnglishCoachMode } from '../../../lib';
  import Icon from '../../Icon.svelte';
  import Guide from '../../Guide.svelte';
  import { BlurText, TextShimmer } from '../../motion';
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
    atlas?: boolean;
    homeState: EnglishCoachHomeState;
    loading: boolean;
    error: string;
    bootError: string;
    input: string;
    busy: boolean;
    modeBusy: EnglishCoachMode | null;
    profile?: EnglishCoachEvidenceProfile | null;
    profileLoading?: boolean;
    onSend: (text: string) => void;
    onExample: (example: string) => void;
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
    atlas = false,
    homeState,
    loading,
    error,
    bootError,
    input = $bindable(''),
    busy,
    modeBusy,
    profile = null,
    profileLoading = false,
    onSend,
    onExample,
    onMode,
    onContinue,
    onOpenHistory,
    onNewChat,
    onOpenArticles,
    onOpenPaste,
    onRetry,
    onDismissBootError
  }: Props = $props();

  const SOURCE_LABEL: Record<string, string> = {
    reading: '阅读',
    words: '生词',
    writing: '写作',
    expressions: '表达',
    speaking: '口语',
    skills: '技能'
  };
</script>

<div class="coach-home" data-tour="english-home">
  <header class="home-head" data-tour="english-home-head">
    <div class="home-brand">
      <p class="home-eyebrow"><img src="./ice/skins/listen.webp" width="38" height="57" alt="" data-ice-avatar="coach" />英语练 · Coach</p>
      <h1 class="home-title"><BlurText text="今天，想怎么练英语？" /></h1>
      <p class="home-sub">
        {#if atlas}贴一段英文，或告诉 Coach 今天想练什么。{:else}直接告诉 Coach 你想做什么：读一段、听一段、译一句、写一段或复习表达。它会结合当前材料和草稿，把工具带到你身边。{/if}
      </p>
    </div>
    <div class="home-top-actions">
      <Guide id="english" />
      <a class="btn btn-sm" href="#/reading?tab=shelf&folder=english">
        <Icon name="library" size={15} />英语阅读
      </a>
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

  <section class="home-composer tile-card" aria-label="开始练习" data-tour="english-home-composer">
    <CoachComposer
      bind:value={input}
      {busy}
      onSend={onSend}
      onOpenArticles={onOpenArticles}
      placeholder="说说你想练什么，或输入 @ 选一篇英语阅读文章…"
    />
    <div class="home-composer-foot">
      <div class="composer-shortcuts">
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={onOpenPaste}>
          <Icon name="note" size={15} />粘贴一段文本
        </button>
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={onOpenPaste}>
          <Icon name="image" size={15} />上传图片识字
        </button>
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={onOpenArticles}>
          <Icon name="library" size={15} />从英语阅读文章选文
        </button>
      </div>
      <span class="v-hint">Enter 发送 · Shift+Enter 换行 · 也可以直接描述主题让我生成材料</span>
    </div>
  </section>

  <section class="home-examples" aria-label="示例起手式" data-tour="english-home-examples">
    <span class="example-label">可以这样说</span>
    <div class="example-row">
      {#each COACH_EXAMPLES as example (example)}
        <button
          type="button"
          class="example-chip"
          disabled={busy || modeBusy !== null}
          onclick={() => onExample(example)}
        >{example}</button>
      {/each}
    </div>
  </section>

  {#snippet modes()}
    <section class="home-section" aria-labelledby="coach-home-modes">
      <div class="home-section-head">
        <h2 id="coach-home-modes">{atlas ? '专项练习' : '或者直接选一种工具'}</h2>
        <span class="v-hint">{atlas ? '练习中可以随时切换' : '进入工作区后也可以随时切换或直接对 Coach 说'}</span>
      </div>
      <div class="mode-grid" data-tour="english-home-modes">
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
                开始
              {/if}
            </span>
          </button>
        {/each}
      </div>
    </section>
  {/snippet}
  {#if atlas}{@render modes()}{/if}

  {#if homeState.lastSession}
    {@const last = homeState.lastSession}
    <section class="continue-card tile-card" aria-label="继续上次练习">
      <div class="continue-main">
        <span class="continue-label">继续上次练习</span>
        <strong class="continue-title">{sessionLabel(last.session)}</strong>
        <span class="continue-meta">
          {MODE_LABELS[last.session.mode]} · {formatRelativeTime(last.session.updatedAt)}{#if last.material}
            · {last.material.title}{/if}
          {#if last.draft?.content?.trim()} · 已有草稿{/if}
        </span>
      </div>
      <button type="button" class="btn btn-primary" onclick={onContinue}>
        <Icon name="play" size={14} />继续上次练习
      </button>
    </section>
  {/if}

  {#if profileLoading && !profile}
    <div class="home-loading v-hint"><TextShimmer text="正在整理你的学习记录…" /></div>
  {:else if profile && (!atlas || profile.insufficientEvidence || profile.recommendations.length || profile.evidence.length || profile.recentSavedWords.length || profile.savedExpressionCount || profile.writingAttempts || profile.latestPronunciation)}
    <section class="profile-card tile-card" aria-label="根据学习记录的建议" data-tour="english-home-profile">
      <div class="profile-head">
        <div>
          <p class="profile-eyebrow">根据你的真实学习记录</p>
          <h2 class="profile-title">{atlas && !profile.recommendations.length ? '练习记录' : '接下来可以练这些'}</h2>
        </div>
        <details class="profile-basis">
          <summary>查看依据</summary>
          <ul>
            {#if profile.recentSavedWords.length > 0}
              <li>最近收藏的生词：{[...profile.recentSavedWords].slice(0, 6).join('、')}</li>
            {/if}
            {#if profile.savedExpressionCount > 0}
              <li>表达库已收藏 {profile.savedExpressionCount} 条表达</li>
            {/if}
            {#if profile.writingAttempts > 0}
              <li>已有 {profile.writingAttempts} 次写作 / 翻译批改记录</li>
            {/if}
            {#if profile.latestPronunciation}
              <li>最近跟读综合分 {profile.latestPronunciation.totalScore}</li>
            {/if}
            {#each profile.evidence as item, index (index)}
              <li>
                {SOURCE_LABEL[item.source] ?? item.source}：{item.summary}{#if item.count !== undefined}（{item.count} 条）{/if}
              </li>
            {/each}
            {#if profile.evidence.length === 0 && profile.recentSavedWords.length === 0 && profile.savedExpressionCount === 0 && profile.writingAttempts === 0 && !profile.latestPronunciation}
              <li>目前还没有足够的练习记录，建议不会推断你的能力。</li>
            {/if}
          </ul>
        </details>
      </div>
      {#if profile.insufficientEvidence}
        <p class="profile-note">目前练习记录还不多，先从一次精听、翻译或跟读开始；有了真实作答后建议才会更有针对性。</p>
      {/if}
      {#if profile.recommendations.length > 0}
        <div class="rec-grid">
          {#each profile.recommendations as rec, index (rec.title + ':' + index)}
            <button
              type="button"
              class="rec-item"
              disabled={busy || modeBusy !== null}
              onclick={() => onMode(rec.mode)}
            >
              <span class="rec-icon" aria-hidden="true"><Icon name={MODE_ICONS[rec.mode]} size={16} /></span>
              <span class="rec-body">
                <strong>{rec.title}</strong>
                <span>{rec.reason}</span>
              </span>
              <span class="rec-mode">{MODE_LABELS[rec.mode]}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  {#if !atlas}{@render modes()}{/if}

  {#if loading}
    <div class="home-loading v-hint"><TextShimmer text="正在读取练习记录…" /></div>
  {/if}
</div>

<style>
  .coach-home {
    width: min(860px, 100%);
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
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--green-700);
  }

  .home-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(28px, 3.2vw, 38px);
    font-weight: 700;
    line-height: 1.18;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .home-sub {
    margin: 8px 0 0;
    max-width: 60ch;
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

  .composer-shortcuts {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .home-examples {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
  }

  .example-label {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .example-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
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

  .example-chip:disabled {
    opacity: 0.58;
  }

  .example-chip:focus-visible,
  .rec-item:focus-visible {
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

  .profile-card {
    padding: 15px 17px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .profile-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 14px;
    flex-wrap: wrap;
  }

  .profile-eyebrow {
    margin: 0 0 2px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--green-700);
  }

  .profile-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .profile-basis {
    font-size: 12px;
    color: var(--ink-2);
  }

  .profile-basis summary {
    cursor: pointer;
    color: var(--green-700);
    font-weight: 600;
  }

  .profile-basis ul {
    margin: 6px 0 0;
    padding-left: 17px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .profile-note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .rec-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
  }

  .rec-item {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 10px 11px;
    text-align: left;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .rec-item:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 36%, var(--rule));
    background: var(--green-wash);
  }

  .rec-item:disabled {
    opacity: 0.6;
  }

  .rec-icon {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 9px;
    background: var(--card);
    color: var(--green-700);
  }

  .rec-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .rec-body strong {
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .rec-body span {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .rec-mode {
    flex: none;
    align-self: center;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-700);
    white-space: nowrap;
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
