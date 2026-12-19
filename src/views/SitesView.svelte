<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import FloatingWordsBackdrop from '../components/english/FloatingWordsBackdrop.svelte';
  import { IMPORT_HINT, SITE_GROUPS, SITE_LEVELS, type SiteLevel } from '../components/sites';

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

  function pick(next: SiteLevel | null) {
    level = next;
    try {
      if (next) localStorage.setItem(LEVEL_KEY, next);
      else localStorage.removeItem(LEVEL_KEY);
    } catch {
      // Remembering the filter is a convenience only.
    }
  }

  let groups = $derived(
    SITE_GROUPS.map((g) => ({
      ...g,
      sites: level ? g.sites.filter((s) => s.levels.includes(level!)) : g.sites
    })).filter((g) => g.sites.length > 0)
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

  let category = $state<string | null>(null);
  let activeCategory = $derived(groups.find(group => group.id === category)?.id ?? groups[0]?.id);
</script>

<FloatingWordsBackdrop />

<div class="page">
  <header class="page-head">
    <h1 class="page-title">发现好文章</h1>
    <p class="page-subtitle">
      找到喜欢的文章后，用
      <a href="#/settings?tab=bookmarklet">网页一键导入小书签</a>
      将它保存到书架。
    </p>
  </header>

  <div class="level-bar" role="group" aria-label="按水平筛选">
    <button type="button" class="preset-chip" class:is-active={level === null} onclick={() => pick(null)}>全部</button>
    {#each SITE_LEVELS as l}
      <button type="button" class="preset-chip" class:is-active={level === l} onclick={() => pick(l)}>{l}</button>
    {/each}
  </div>

  <div class="layout">
  <nav class="cat-nav" aria-label="分类">
    {#each groups as group (group.id)}
      <button class="cat-link" aria-pressed={activeCategory === group.id} onclick={() => (category = group.id)}>
        {group.title}<span class="cat-count">{group.sites.length}</span>
      </button>
    {/each}
  </nav>

  <div class="groups">
  {#each groups.filter(g => g.id === activeCategory) as group (group.id)}
    <section class="group" id="group-{group.id}" aria-labelledby="sites-{group.id}">
      <div class="group-head">
        <h2 id="sites-{group.id}" class="group-title">{group.title}</h2>
        <p class="group-desc">{group.desc}</p>
      </div>
      <ul class="site-list">
        {#each group.sites as site, i (site.url)}
          <li>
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
                  {#if i === 0}<span class="site-top-pick">首选</span>{/if}
                  {#if site.vpn}<span class="site-vpn" title="国内通常需要代理才能打开">需梯</span>{/if}
                  <span class="site-go"><Icon name="external" size={14} /></span>
                </div>
                <span class="site-host">{host(site.url)}</span>
                <p class="site-desc">{site.desc}</p>
                {#if site.proof}
                  <p class="site-proof"><Icon name="play" size={11} />{site.proof}</p>
                {/if}
                <div class="site-meta">
                  <span class="site-levels">{site.levels.join(' / ')}</span>
                  <span class="site-import" class:is-direct={site.import !== 'none'}>{IMPORT_HINT[site.import]}</span>
                </div>
              </div>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
  </div>
  </div>

  <p class="foot-note">「需梯」表示国内通常需要代理才能打开。网站名单参考了 EngLearner 英语学习导航。</p>
</div>

<style>
  .page {
    position: relative;
    z-index: 1;
    max-width: var(--content-max, 1440px);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter) 72px;
  }

  .page-head {
    margin-bottom: 24px;
  }

  .page-subtitle {
    margin: 12px 0 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
    max-width: 64ch;
  }

  .page-subtitle a {
    color: var(--ink);
    text-decoration: underline;
    text-decoration-color: var(--color-cyan, #00b2ff);
    text-underline-offset: 3px;
  }

  .level-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 22px;
  }

  .preset-chip {
    padding: 8px 16px;
    font-size: 13.5px;
    font-weight: 600;
    border-radius: var(--radius-control, 8px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    backdrop-filter: blur(var(--glass-blur));
    -webkit-backdrop-filter: blur(var(--glass-blur));
    color: var(--ink-2);
    cursor: pointer;
    transition:
      transform 0.24s var(--ease-out-spring),
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .preset-chip:hover {
    border-color: var(--glass-edge-hover);
    background: var(--glass-fill-hover);
    color: var(--ink);
    transform: translateY(-1px);
  }

  .preset-chip.is-active {
    background: var(--color-cyan, #00b2ff);
    border-color: transparent;
    color: var(--color-inverse, #f0f0f0);
    font-weight: 700;
  }

  .layout {
    display: grid;
    grid-template-columns: 170px minmax(0, 1fr);
    gap: 36px;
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
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 15px;
    color: var(--ink-2);
    text-decoration: none;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .cat-link[aria-pressed='true'] {
    background: var(--primary-wash);
    color: var(--green-700);
    font-weight: 650;
  }
  .cat-link:hover {
    background: var(--surface-hover);
    color: var(--ink);
    text-decoration: none;
  }

  .cat-count {
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .site-vpn {
    font-size: 11.5px;
    padding: 1px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .foot-note {
    margin: 56px 0 0;
    font-size: 13px;
    color: var(--ink-3);
  }

  @media (max-width: 859px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 18px;
    }

    .cat-nav {
      position: static;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0 -16px;
      padding: 0 16px 4px;
      scrollbar-width: none;
    }

    .cat-link {
      border: 1px solid var(--rule);
      border-radius: 99px;
      padding: 5px 9px;
      gap: 6px;
    }
  }

  .group-head {
    margin-bottom: 20px;
  }

  .group-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 700;
    letter-spacing: -0.015em;
    line-height: 1.2;
    color: var(--ink);
  }

  .group-desc {
    margin: 6px 0 0;
    font-size: 15px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .site-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    gap: 20px;
  }

  .site-list li {
    display: flex;
  }

  .site {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 0;
    overflow: hidden;
    border-radius: var(--radius-card, 11px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    backdrop-filter: blur(var(--glass-blur));
    -webkit-backdrop-filter: blur(var(--glass-blur));
    color: inherit;
    text-decoration: none;
    box-shadow: none;
    transition:
      transform 0.24s var(--ease-out-spring),
      background-color 220ms cubic-bezier(0.4, 0, 0.2, 1),
      border-color 220ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .site:hover {
    transform: translateY(-2px);
    background: var(--glass-fill-hover);
    border-color: var(--glass-edge-hover);
    text-decoration: none;
  }

  .site:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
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
    transition: transform 0.35s ease;
  }

  .site:hover .site-thumb img {
    transform: scale(1.025);
  }

  .site-thumb-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: linear-gradient(135deg, var(--green-wash), var(--brass-wash));
    color: var(--green-800);
    font-family: var(--font-display);
    font-size: 40px;
    font-weight: 600;
  }

  .site-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 20px 22px 22px;
  }

  .site-top {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .site-name {
    font-weight: 700;
    font-size: 20px;
    line-height: 1.35;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .site-top-pick {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--color-cyan, #00b2ff);
    color: var(--color-inverse, #f0f0f0);
  }

  .site-go {
    margin-left: auto;
    color: var(--ink-3);
    display: inline-flex;
  }

  .site-host {
    font-size: 13.5px;
    color: var(--color-muted, #757575);
  }

  .site-desc {
    margin: 8px 0 14px;
    font-size: 15.5px;
    line-height: 1.5;
    color: var(--ink);
  }

  .site-proof {
    display: inline-flex;
    align-items: flex-start;
    gap: 5px;
    width: fit-content;
    max-width: 100%;
    margin: -4px 0 12px;
    padding: 4px 9px;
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
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .site-import.is-direct {
    color: var(--ink);
    font-weight: 700;
  }

  @media (max-width: 719px) {
    .page {
      padding: var(--page-top-pad, 16px) 16px 36px;
    }

    .preset-chip { padding: 7px 9px; font-size: 12px; }
    .level-bar { gap: 5px; }
    .cat-link { font-size: 13px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .site,
    .site:hover,
    .site-thumb img {
      transition: none;
      transform: none;
    }
  }
</style>
