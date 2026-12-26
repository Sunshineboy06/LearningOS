<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../Icon.svelte';
  import {
    ENGLISH_PUSH_PRESETS,
    openReadingBrowser,
    type BookshelfSettings
  } from '../../lib';
  import {
    IMPORT_HINT,
    SITE_LEVELS,
    buildDiscoverGroups,
    isSiteInPushSources,
    sitePushDirectionLabels,
    toggleSitePushSource,
    type Site,
    type SiteLevel
  } from '../sites';
  import { realBookshelfClient, type BookshelfClient } from './bookshelfClient';

  interface Props {
    /** Inject a deterministic client in tests; production defaults to the real bookshelf contract. */
    bookshelfClient?: BookshelfClient;
    /** Switch directly to the Daily Push tab inside ReadingHomeView. */
    onGoDaily?: () => void;
    /** True when rendered as the standalone #/sites page. */
    standalone?: boolean;
  }

  let { bookshelfClient = realBookshelfClient, onGoDaily, standalone = false }: Props = $props();

  const LEVEL_KEY = 'lo.sites.level';

  function readLevel(): SiteLevel | null {
    try {
      const raw = localStorage.getItem(LEVEL_KEY);
      return (SITE_LEVELS as string[]).includes(raw ?? '') ? (raw as SiteLevel) : null;
    } catch {
      return null;
    }
  }

  let level = $state<SiteLevel | null>(readLevel());
  let pushSettings = $state<BookshelfSettings | null>(null);
  let savingFeed = $state<string | null>(null);
  let feedback = $state('');
  let feedbackError = $state('');

  onMount(() => {
    let cancelled = false;
    void bookshelfClient
      .getSettings()
      .then((settings) => {
        if (!cancelled) pushSettings = settings;
      })
      .catch(() => {
        // Browsing curated sites stays usable even if settings storage is unavailable.
      });
    return () => {
      cancelled = true;
    };
  });

  function pick(next: SiteLevel | null) {
    level = next;
    try {
      if (next) localStorage.setItem(LEVEL_KEY, next);
      else localStorage.removeItem(LEVEL_KEY);
    } catch {
      // Remembering the filter is a convenience only.
    }
  }

  let activeDirection = $derived(pushSettings?.englishExam);
  let groups = $derived(buildDiscoverGroups(level, activeDirection));

  let category = $state<string | null>(null);
  let activeCategory = $derived(groups.find((group) => group.id === category)?.id ?? groups[0]?.id);
  let activeDirectionLabel = $derived(
    activeDirection ? ENGLISH_PUSH_PRESETS[activeDirection].label : ''
  );

  const host = (url: string) => {
    const hostname = new URL(url).hostname.replace(/^www\./, '');
    return hostname === 'space.bilibili.com' ? '哔哩哔哩 · UP 主' : hostname;
  };
  const assetUrl = (path: string) =>
    typeof document === 'undefined' ? `./${path}` : new URL(path, document.baseURI).href;

  let failedShots = $state<string[]>([]);
  function markShotFailed(key: string) {
    if (!failedShots.includes(key)) failedShots = [...failedShots, key];
  }

  function subscribed(site: Site): boolean {
    if (!site.feedUrl || !pushSettings) return false;
    return isSiteInPushSources(site, pushSettings.sources);
  }

  async function togglePush(site: Site) {
    if (!site.feedUrl || savingFeed) return;
    savingFeed = site.feedUrl;
    feedback = '';
    feedbackError = '';
    try {
      const current = pushSettings ?? (await bookshelfClient.getSettings());
      const { next, added } = toggleSitePushSource(current, site);
      pushSettings = await bookshelfClient.setSettings(next);
      feedback = added
        ? `已将「${site.name}」加入今日推送来源`
        : `已将「${site.name}」移出今日推送来源`;
    } catch (err) {
      feedbackError = err instanceof Error ? err.message : '更新今日推送来源失败，请稍后重试';
    } finally {
      savingFeed = null;
    }
  }

  async function openInStudyBrowser(site: Site) {
    feedbackError = '';
    try {
      await openReadingBrowser(site.url, site.name);
    } catch (err) {
      feedbackError = err instanceof Error ? err.message : '打开内置学习浏览器失败';
    }
  }

  function goDaily() {
    if (onGoDaily) {
      onGoDaily();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = '#/reading?tab=daily';
    }
  }
</script>

<section class="discover-pane" aria-labelledby="reading-discover-heading" data-reading-section="discover">
  <header class="discover-head" data-tour="discover-head">
    <div>
      {#if standalone}
        <h1 id="reading-discover-heading" class="standalone-title">发现好文章</h1>
      {:else}
        <h2 id="reading-discover-heading">发现好文章</h2>
      {/if}
      <p class="discover-sub">
        收录今日推送各备考方向的全部源站与精选外刊。支持直接加入今日推送，或用
        <a href="#/settings?tab=bookmarklet">网页一键导入小书签</a>
        保存到书架。
      </p>
    </div>
    {#if standalone}
      <a class="btn btn-sm" href="#/reading?tab=daily">回到阅读空间</a>
    {:else}
      <a class="btn btn-sm" href="#/sites">完整发现页</a>
    {/if}
  </header>

  {#if pushSettings}
    <div class="push-banner" role="region" aria-label="今日推送联动状态">
      <div class="push-banner-copy">
        <span class="push-banner-label">
          {#if activeDirectionLabel}
            当前推送方向：{activeDirectionLabel}
          {:else}
            今日推送来源
          {/if}
        </span>
        <span class="push-banner-meta">
          {pushSettings.enabled ? `已启用 ${pushSettings.sources.length} 个来源` : '今日推送尚未开启，点下方「加入今日推送」会自动开启'}
        </span>
      </div>
      <button type="button" class="push-banner-link" data-go-daily onclick={goDaily}>
        查看今日推送
      </button>
    </div>
  {/if}

  {#if feedback}
    <div class="push-feedback" role="status">
      <span>{feedback}</span>
      <button type="button" class="push-feedback-link" onclick={goDaily}>去今日推送刷新</button>
    </div>
  {/if}
  {#if feedbackError}
    <p class="push-feedback is-error" role="alert">{feedbackError}</p>
  {/if}

  <div class="level-bar" role="group" aria-label="按水平筛选" data-tour="discover-levels">
    <button type="button" class="preset-chip" class:is-active={level === null} onclick={() => pick(null)}>全部</button>
    {#each SITE_LEVELS as l (l)}
      <button type="button" class="preset-chip" class:is-active={level === l} onclick={() => pick(l)}>{l}</button>
    {/each}
  </div>

  <div class="layout">
    <nav class="cat-nav" aria-label="发现分类" data-tour="discover-cats">
      {#each groups as group (group.id)}
        <button
          type="button"
          class="cat-link"
          aria-pressed={activeCategory === group.id}
          onclick={() => (category = group.id)}
        >
          {group.title}<span class="cat-count">{group.sites.length}</span>
        </button>
      {/each}
    </nav>

    <div class="groups">
      {#each groups.filter((group) => group.id === activeCategory) as group (group.id)}
        <section class="group" id="reading-group-{group.id}" aria-labelledby="reading-sites-{group.id}">
          <div class="group-head">
            <h3 id="reading-sites-{group.id}" class="group-title">{group.title}</h3>
            <p class="group-desc">{group.desc}</p>
          </div>
          <ul class="site-list">
            {#each group.sites as site, i (site.url)}
              {@const isSubscribed = subscribed(site)}
              {@const directionLabels = sitePushDirectionLabels(site)}
              {@const isActiveDirMatch = Boolean(activeDirection && site.pushDirections?.includes(activeDirection))}
              <li class="site-card" class:is-subscribed={isSubscribed}>
                <a class="site" href={site.url} target="_blank" rel="noopener noreferrer">
                  <div class="site-thumb">
                    {#if site.image && !failedShots.includes(site.url)}
                      <img
                        src={assetUrl(site.image)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onerror={() => markShotFailed(site.url)}
                      />
                    {:else}
                      <div class="site-thumb-fallback" aria-hidden="true">
                        <span>{site.name.slice(0, 1)}</span>
                      </div>
                    {/if}
                  </div>
                  <div class="site-body">
                    <div class="site-top">
                      <span class="site-name">{site.name}</span>
                      {#if isActiveDirMatch}
                        <span class="site-dir-match">当前方向</span>
                      {:else if i === 0 && group.id !== 'daily-sources'}
                        <span class="site-top-pick">首选</span>
                      {/if}
                      {#if site.vpn}<span class="site-vpn" title="国内通常需要代理才能打开">需梯</span>{/if}
                      <span class="site-go"><Icon name="external" size={14} /></span>
                    </div>
                    <span class="site-host">{host(site.url)}</span>
                    <p class="site-desc">{site.desc}</p>
                    {#if site.proof}
                      <p class="site-proof"><Icon name="play" size={11} />{site.proof}</p>
                    {/if}
                    <div class="site-meta">
                      <span class="site-levels">
                        {directionLabels.length > 0 ? directionLabels.join(' / ') : site.levels.join(' / ')}
                      </span>
                      <span class="site-import" class:is-direct={site.import !== 'none'}>
                        {site.feedUrl ? '支持每日推送' : IMPORT_HINT[site.import]}
                      </span>
                    </div>
                  </div>
                </a>
                {#if site.feedUrl || site.import !== 'none'}
                  <div class="site-actions">
                    {#if site.feedUrl}
                      <button
                        type="button"
                        class="site-action-btn"
                        class:is-subscribed={isSubscribed}
                        data-push-feed={site.feedUrl}
                        aria-pressed={isSubscribed}
                        disabled={savingFeed === site.feedUrl}
                        onclick={() => void togglePush(site)}
                      >
                        <Icon name={isSubscribed ? 'check' : 'sparkles'} size={13} />
                        <span>
                          {savingFeed === site.feedUrl
                            ? '保存中…'
                            : isSubscribed
                              ? '已加入今日推送'
                              : '加入今日推送'}
                        </span>
                      </button>
                    {/if}
                    {#if site.import !== 'none'}
                      <button
                        type="button"
                        class="site-action-btn is-subtle"
                        onclick={() => void openInStudyBrowser(site)}
                      >
                        <Icon name="compass" size={13} />
                        <span>内置浏览</span>
                      </button>
                    {/if}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  </div>

  <p class="foot-note">「需梯」表示国内通常需要代理才能打开。网站名单与今日推送源站保持同步。</p>
</section>

<style>
  .discover-pane {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .discover-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .discover-head > div {
    min-width: 0;
    flex: 1 1 260px;
  }

  .discover-head h2,
  .standalone-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .standalone-title {
    font-size: 28px;
  }

  .discover-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .discover-sub a {
    color: var(--green-700);
  }

  .push-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 14px;
    padding: 10px 14px;
    border-radius: var(--radius-card, 11px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
  }

  .push-banner-copy {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
    min-width: 0;
  }

  .push-banner-label {
    font-size: 13.5px;
    font-weight: 650;
    color: var(--ink);
  }

  .push-banner-meta {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .push-banner-link,
  .push-feedback-link {
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid var(--glass-edge);
    background: transparent;
    color: var(--green-700);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .push-banner-link:hover,
  .push-feedback-link:hover {
    background: var(--primary-wash);
    border-color: transparent;
  }

  .push-feedback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0;
    padding: 8px 12px;
    border-radius: 9px;
    background: var(--green-wash);
    color: var(--ink);
    font-size: 13px;
  }

  .push-feedback.is-error {
    background: var(--warn-wash, #fff4e5);
    color: var(--danger, #b42318);
  }

  .level-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .preset-chip {
    padding: 6px 14px;
    font-size: 13px;
    font-weight: 600;
    border-radius: var(--radius-control, 8px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    color: var(--ink-2);
    cursor: pointer;
  }

  .preset-chip:hover {
    border-color: var(--glass-edge-hover);
    background: var(--glass-fill-hover);
    color: var(--ink);
  }

  .preset-chip.is-active {
    background: var(--color-cyan, #00b2ff);
    border-color: transparent;
    color: var(--color-inverse, #f0f0f0);
    font-weight: 700;
  }

  .layout {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr);
    gap: 28px;
    align-items: start;
  }

  .cat-nav {
    position: sticky;
    top: calc(var(--titlebar-h, 0px) + 24px);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cat-link {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 11px;
    border-radius: 8px;
    font-size: 14px;
    color: var(--ink-2);
    white-space: nowrap;
  }

  .cat-link[aria-pressed='true'] {
    background: var(--primary-wash);
    color: var(--green-700);
    font-weight: 650;
  }

  .cat-link:hover {
    background: var(--surface-hover);
    color: var(--ink);
  }

  .cat-count {
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .group-head {
    margin-bottom: 14px;
  }

  .group-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 23px;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .group-desc {
    margin: 4px 0 0;
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .site-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 16px;
  }

  .site-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    border-radius: var(--radius-card, 11px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    transition: transform 0.24s var(--ease-out-spring), border-color 0.2s ease, background 0.2s ease;
  }

  .site-card:hover {
    transform: translateY(-2px);
    background: var(--glass-fill-hover);
    border-color: var(--glass-edge-hover);
  }

  .site-card.is-subscribed {
    border-color: color-mix(in srgb, var(--green-700) 28%, var(--glass-edge));
  }

  .site {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: 0;
    color: inherit;
    text-decoration: none;
  }

  .site:hover {
    text-decoration: none;
  }

  .site-thumb {
    position: relative;
    aspect-ratio: 16 / 10;
    overflow: hidden;
    background: var(--paper-2);
    border-bottom: 1px solid var(--rule);
  }

  .site-thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
  }

  .site-thumb-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: linear-gradient(135deg, var(--green-wash), var(--brass-wash));
    color: var(--green-800);
    font-family: var(--font-display);
    font-size: 34px;
    font-weight: 600;
  }

  .site-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 16px 18px 14px;
    min-width: 0;
  }

  .site-top {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .site-name {
    font-weight: 700;
    font-size: 17px;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .site-top-pick,
  .site-dir-match {
    flex: none;
    font-size: 10.5px;
    font-weight: 650;
    padding: 1px 8px;
    border-radius: 99px;
  }

  .site-top-pick {
    background: var(--color-cyan, #00b2ff);
    color: var(--color-inverse, #f0f0f0);
  }

  .site-dir-match {
    background: var(--green-wash);
    color: var(--green-700);
  }

  .site-vpn {
    flex: none;
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .site-go {
    margin-left: auto;
    color: var(--ink-3);
    display: inline-flex;
    flex: none;
  }

  .site-host {
    font-size: 12.5px;
    color: var(--color-muted, #757575);
    overflow-wrap: anywhere;
  }

  .site-desc {
    margin: 6px 0 10px;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .site-proof {
    display: inline-flex;
    align-items: flex-start;
    gap: 5px;
    width: fit-content;
    max-width: 100%;
    margin: 0 0 10px;
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--green-wash);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .site-proof :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--green-700);
  }

  .site-meta {
    margin-top: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .site-import.is-direct {
    color: var(--ink-2);
    font-weight: 600;
  }

  .site-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px 12px;
    border-top: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper-2) 55%, transparent);
  }

  .site-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: 8px;
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .site-action-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--ink);
    border-color: var(--glass-edge-hover);
  }

  .site-action-btn.is-subscribed {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 24%, transparent);
    color: var(--green-700);
  }

  .site-action-btn.is-subtle {
    margin-left: auto;
    border-color: transparent;
    background: transparent;
    color: var(--ink-3);
  }

  .site-action-btn.is-subtle:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--ink);
  }

  .site-action-btn:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  .foot-note {
    margin: 12px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  @media (max-width: 859px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }

    .cat-nav {
      position: static;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 6px;
    }

    .cat-link {
      border: 1px solid var(--rule);
      border-radius: 99px;
      padding: 5px 9px;
      font-size: 12.5px;
      gap: 6px;
    }
  }

  @media (max-width: 719px) {
    .discover-head h2 {
      font-size: 19px;
    }

    .preset-chip {
      padding: 5px 10px;
      font-size: 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .site-card,
    .site-card:hover,
    .site-action-btn {
      transition: none;
      transform: none;
    }
  }
</style>
