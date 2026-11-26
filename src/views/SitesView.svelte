<script lang="ts">
  import Icon from '../components/Icon.svelte';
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

  const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

  // The app routes on the hash, so category links scroll instead of changing it.
  function jump(e: MouseEvent, id: string) {
    e.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(`group-${id}`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }
</script>

<div class="page">
  <header class="page-head">
    <h1 class="page-title">发现</h1>
    <p class="page-subtitle">
      找英文材料的好去处。每组按推荐程度排序；看到想精读的文章，用
      <a href="#/settings">网页一键导入小书签</a>
      把它带回书架。导入任何文章后，都能在阅读页一键出题。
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
      <a href="#/sites" class="cat-link" onclick={(e) => jump(e, group.id)}>
        {group.title}<span class="cat-count">{group.sites.length}</span>
      </a>
    {/each}
  </nav>

  <div class="groups">
  {#each groups as group (group.id)}
    <section class="group" id="group-{group.id}" aria-labelledby="sites-{group.id}">
      <div class="group-head">
        <h2 id="sites-{group.id}" class="group-title">{group.title}</h2>
        <p class="group-desc">{group.desc}</p>
      </div>
      <ul class="site-list">
        {#each group.sites as site, i (site.url)}
          <li>
            <a class="site" href={site.url} target="_blank" rel="noopener noreferrer">
              <div class="site-top">
                <span class="site-name">{site.name}</span>
                {#if i === 0}<span class="site-top-pick">首选</span>{/if}
                {#if site.vpn}<span class="site-vpn" title="国内通常需要代理才能打开">需梯</span>{/if}
                <span class="site-go"><Icon name="external" size={14} /></span>
              </div>
              <span class="site-host">{host(site.url)}</span>
              <p class="site-desc">{site.desc}</p>
              <div class="site-meta">
                <span class="site-levels">{site.levels.join(' / ')}</span>
                <span class="site-import" class:is-direct={site.import !== 'none'}>{IMPORT_HINT[site.import]}</span>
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
    max-width: 1040px;
    width: 100%;
    margin: 0 auto;
    padding: 28px 24px 72px;
  }

  .page-head {
    margin-bottom: 18px;
  }

  .page-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
    max-width: 62ch;
  }

  .page-subtitle a {
    color: var(--ink);
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-underline-offset: 3px;
  }

  .level-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 28px;
  }

  .preset-chip {
    padding: 5px 13px;
    font-size: 13px;
    font-weight: 500;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    cursor: pointer;
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .preset-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .preset-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .layout {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr);
    gap: 28px;
    align-items: start;
  }

  .cat-nav {
    position: sticky;
    top: 84px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cat-link {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 7px 10px;
    border-radius: 9px;
    font-size: 14px;
    color: var(--ink-2);
    text-decoration: none;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .cat-link:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .cat-count {
    font-size: 12px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .group {
    scroll-margin-top: 84px;
  }

  .group + .group {
    margin-top: 34px;
  }

  .site-vpn {
    font-size: 11.5px;
    padding: 0 6px;
    border-radius: 99px;
    border: 1px solid var(--rule-strong);
    color: var(--ink-2);
  }

  .foot-note {
    margin: 40px 0 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  @media (max-width: 859px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 18px;
    }

    .cat-nav {
      position: static;
      flex-direction: row;
      overflow-x: auto;
      gap: 6px;
      margin: 0 -16px;
      padding: 0 16px 4px;
      scrollbar-width: none;
    }

    .cat-link {
      border: 1px solid var(--rule);
      border-radius: 99px;
      padding: 5px 12px;
      gap: 6px;
    }
  }

  .group-head {
    margin-bottom: 12px;
  }

  .group-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 20px;
    font-weight: 600;
    color: var(--ink);
  }

  .group-desc {
    margin: 3px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .site-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 12px;
  }

  .site-list li {
    display: flex;
  }

  .site {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 16px 18px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: inherit;
    text-decoration: none;
    transition:
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .site:hover {
    border-color: var(--rule-strong);
    transform: translateY(-1px);
  }

  .site:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .site-top {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .site-name {
    font-weight: 600;
    font-size: 15.5px;
    color: var(--ink);
  }

  .site-top-pick {
    font-size: 11.5px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--brass-wash);
    color: var(--ink);
  }

  .site-go {
    margin-left: auto;
    color: var(--ink-2);
    display: inline-flex;
  }

  .site-host {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .site-desc {
    margin: 6px 0 10px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink);
  }

  .site-meta {
    margin-top: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .site-import.is-direct {
    color: var(--green-800);
    font-weight: 600;
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 36px;
    }

    .page-title {
      font-size: 24px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .site,
    .site:hover {
      transition: none;
      transform: none;
    }
  }
</style>
