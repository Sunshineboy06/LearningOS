<script module lang="ts">
  import type { IconName } from '../Icon.svelte';

  export interface AndroidPrimaryTab {
    key: 'today' | 'spaces' | 'reading' | 'english';
    label: string;
    hash: string;
    icon: IconName;
  }

  export const ANDROID_PRIMARY_TABS: readonly AndroidPrimaryTab[] = [
    { key: 'today', label: '今天', hash: '#/', icon: 'today' },
    { key: 'spaces', label: '课程', hash: '#/spaces', icon: 'spaces' },
    { key: 'reading', label: '阅读', hash: '#/reading', icon: 'library' },
    { key: 'english', label: '英语', hash: '#/english', icon: 'english' }
  ];
</script>

<script lang="ts">
  import Icon from '../Icon.svelte';
  import { createMotionSpring } from '../../android/motion';
  import type { AndroidFormFactor } from '../../android/platform';

  interface Props {
    formFactor: AndroidFormFactor;
    currentSection: string;
    isMainPage: boolean;
    online: boolean;
    wordsDueBadgeText?: string | null;
    cardsDueBadgeText?: string | null;
    alertBadgeText?: string | null;
    unreadAlerts?: number;
    railExpanded?: boolean;
    onToggleRail?: () => void;
    onBack?: () => void;
    onWarm?: (key: string, hash: string) => void;
  }

  let {
    formFactor,
    currentSection,
    isMainPage,
    online,
    wordsDueBadgeText = '',
    cardsDueBadgeText = '',
    alertBadgeText = '',
    unreadAlerts = 0,
    railExpanded = false,
    onToggleRail,
    onBack,
    onWarm
  }: Props = $props();

  const isRail = $derived(formFactor === 'tablet-landscape');
  const isFloatingPill = $derived(formFactor === 'tablet-portrait');
  const activePrimaryIndex = $derived(
    ANDROID_PRIMARY_TABS.findIndex((tab) => tab.key === currentSection)
  );
  const indicatorIndex = createMotionSpring('smooth', 0);

  $effect(() => {
    if (activePrimaryIndex >= 0) {
      indicatorIndex.target = activePrimaryIndex;
    }
  });

  function badgeForTab(key: AndroidPrimaryTab['key']): string {
    if (key === 'spaces') return cardsDueBadgeText ?? '';
    if (key === 'english') return wordsDueBadgeText ?? '';
    return '';
  }

  function warmTab(key: string, hash: string) {
    onWarm?.(key, hash);
  }
</script>

{#if !isRail}
  <header class="an-topbar" data-form={formFactor}>
    <div class="an-top-left">
      {#if isMainPage}
        <a href="#/" class="an-brand lo-pressable" aria-label="Learning OS 首页">
          <img src="favicon.svg" width="24" height="24" alt="" aria-hidden="true" />
          <span>Learning OS</span>
        </a>
      {:else}
        <button
          type="button"
          class="an-icon-btn lo-pressable"
          aria-label="返回上一页"
          onclick={() => onBack?.()}
        >
          <Icon name="back" size={20} />
          <span>返回</span>
        </button>
      {/if}
      {#if !online}
        <span class="an-offline-pill" role="status">离线</span>
      {/if}
    </div>

    <div class="an-top-right" role="group" aria-label="二级入口与工具">
      <a
        class="an-util-btn lo-pressable"
        href="#/settings?tab=backup"
        aria-label="同步传文件"
        title="电脑同步与传文件"
        onpointerdown={() => warmTab('settings', '#/settings?tab=backup')}
      >
        <Icon name="sync" size={18} />
        <span class="an-util-label">同步</span>
      </a>
      <a
        class="an-util-btn lo-pressable"
        href="#/footprints"
        aria-label="足迹"
        aria-current={currentSection === 'footprints' ? 'page' : undefined}
        onpointerdown={() => warmTab('footprints', '#/footprints')}
      >
        <Icon name="footprints" size={18} />
        <span class="an-util-label">足迹</span>
      </a>
      <a
        class="an-util-btn lo-pressable"
        href="#/notifications"
        aria-label="消息提醒"
        aria-current={currentSection === 'notifications' ? 'page' : undefined}
        onpointerdown={() => warmTab('notifications', '#/notifications')}
      >
        <Icon name="bell" size={18} />
        {#if alertBadgeText}
          <b class="an-dot-badge" aria-label={`${unreadAlerts} 条未读提醒`}>{alertBadgeText}</b>
        {/if}
      </a>
      <a
        class="an-util-btn lo-pressable"
        href="#/settings"
        aria-label="设置"
        aria-current={currentSection === 'settings' ? 'page' : undefined}
        onpointerdown={() => warmTab('settings', '#/settings')}
      >
        <Icon name="settings" size={18} />
      </a>
      {#if import.meta.env.DEV}
        <a
          class="an-util-btn is-dev lo-pressable"
          href="#/lab/android-motion"
          aria-label="动效手感调试台"
          title="DEV 动效手感调试台"
          aria-current={currentSection === 'android-motion-lab' ? 'page' : undefined}
        >
          <Icon name="sparkles" size={17} />
        </a>
      {/if}
    </div>
  </header>

  <nav
    class="an-bottom-nav"
    class:is-pill={isFloatingPill}
    aria-label="Android 主导航"
    data-form={formFactor}
  >
    <div class="an-bottom-track">
      {#if activePrimaryIndex >= 0}
        <div
          class="an-tab-indicator"
          aria-hidden="true"
          style={`transform: translate3d(${indicatorIndex.current * 100}%, 0, 0);`}
        ></div>
      {/if}
      {#each ANDROID_PRIMARY_TABS as tab (tab.key)}
        {@const badge = badgeForTab(tab.key)}
        <a
          class="an-tab lo-pressable"
          class:is-active={currentSection === tab.key}
          href={tab.hash}
          aria-current={currentSection === tab.key ? 'page' : undefined}
          onpointerdown={() => warmTab(tab.key, tab.hash)}
        >
          <span class="an-tab-icon">
            <Icon name={tab.icon} size={21} />
            {#if badge}
              <b class="an-tab-badge">{badge}</b>
            {/if}
          </span>
          <span class="an-tab-label">{tab.label}</span>
        </a>
      {/each}
    </div>
  </nav>
{:else}
  <aside
    class="an-rail"
    class:is-expanded={railExpanded}
    aria-label="平板侧边导航轨"
    data-form={formFactor}
  >
    <div class="an-rail-top">
      {#if isMainPage}
        <a href="#/" class="an-rail-brand lo-pressable" aria-label="Learning OS 首页">
          <img src="favicon.svg" width="26" height="26" alt="" aria-hidden="true" />
          {#if railExpanded}<span>Learning OS</span>{/if}
        </a>
      {:else}
        <button
          type="button"
          class="an-rail-action lo-pressable"
          aria-label="返回上一页"
          onclick={() => onBack?.()}
        >
          <Icon name="back" size={20} />
          {#if railExpanded}<span>返回</span>{/if}
        </button>
      {/if}
      <button
        type="button"
        class="an-rail-toggle lo-pressable"
        aria-label={railExpanded ? '收起导航轨' : '展开导航轨'}
        aria-expanded={railExpanded}
        onclick={() => onToggleRail?.()}
      >
        <Icon name="panel-left" size={18} />
      </button>
    </div>

    <nav class="an-rail-primary" aria-label="主空间">
      {#if activePrimaryIndex >= 0}
        <div
          class="an-rail-indicator"
          aria-hidden="true"
          style={`transform: translate3d(0, ${indicatorIndex.current * 56}px, 0);`}
        ></div>
      {/if}
      {#each ANDROID_PRIMARY_TABS as tab (tab.key)}
        {@const badge = badgeForTab(tab.key)}
        <a
          class="an-rail-item lo-pressable"
          class:is-active={currentSection === tab.key}
          href={tab.hash}
          aria-current={currentSection === tab.key ? 'page' : undefined}
          onpointerdown={() => warmTab(tab.key, tab.hash)}
        >
          <span class="an-tab-icon">
            <Icon name={tab.icon} size={21} />
            {#if badge}
              <b class="an-tab-badge">{badge}</b>
            {/if}
          </span>
          <span class="an-rail-label">{tab.label}</span>
        </a>
      {/each}
    </nav>

    <div class="an-rail-secondary" role="group" aria-label="二级入口与工具">
      {#if !online}
        <span class="an-offline-pill is-rail" role="status">离线</span>
      {/if}
      <a
        class="an-rail-sub lo-pressable"
        href="#/settings?tab=backup"
        aria-label="电脑同步与传文件"
        onpointerdown={() => warmTab('settings', '#/settings?tab=backup')}
      >
        <Icon name="sync" size={19} />
        <span class="an-rail-sub-label">{railExpanded ? '同步传文件' : '同步'}</span>
      </a>
      <a
        class="an-rail-sub lo-pressable"
        class:is-active={currentSection === 'footprints'}
        href="#/footprints"
        aria-label="足迹"
        aria-current={currentSection === 'footprints' ? 'page' : undefined}
        onpointerdown={() => warmTab('footprints', '#/footprints')}
      >
        <Icon name="footprints" size={19} />
        {#if railExpanded}<span>足迹</span>{/if}
      </a>
      <a
        class="an-rail-sub lo-pressable"
        class:is-active={currentSection === 'notifications'}
        href="#/notifications"
        aria-label="消息提醒"
        aria-current={currentSection === 'notifications' ? 'page' : undefined}
        onpointerdown={() => warmTab('notifications', '#/notifications')}
      >
        <span class="an-tab-icon">
          <Icon name="bell" size={19} />
          {#if alertBadgeText}
            <b class="an-tab-badge">{alertBadgeText}</b>
          {/if}
        </span>
        {#if railExpanded}<span>提醒</span>{/if}
      </a>
      <a
        class="an-rail-sub lo-pressable"
        class:is-active={currentSection === 'settings'}
        href="#/settings"
        aria-label="设置"
        aria-current={currentSection === 'settings' ? 'page' : undefined}
        onpointerdown={() => warmTab('settings', '#/settings')}
      >
        <Icon name="settings" size={19} />
        {#if railExpanded}<span>设置</span>{/if}
      </a>
      {#if import.meta.env.DEV}
        <a
          class="an-rail-sub is-dev lo-pressable"
          class:is-active={currentSection === 'android-motion-lab'}
          href="#/lab/android-motion"
          aria-label="动效手感调试台"
          aria-current={currentSection === 'android-motion-lab' ? 'page' : undefined}
        >
          <Icon name="sparkles" size={18} />
          {#if railExpanded}<span>手感台</span>{/if}
        </a>
      {/if}
    </div>
  </aside>
{/if}

<style>
  .an-topbar {
    position: fixed;
    top: var(--lo-safe-top, 0px);
    left: var(--lo-safe-left, 0px);
    right: var(--lo-safe-right, 0px);
    z-index: 60;
    height: var(--android-top-bar-h, 52px);
    padding: 0 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--paper, #edf3f9);
    border-bottom: 1px solid color-mix(in srgb, var(--rule, #d5e0ec) 76%, transparent);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--ink, #1b2230) 5%, transparent);
  }

  .an-top-left,
  .an-top-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .an-brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--lo-touch-min, 44px);
    padding: 0 6px;
    color: var(--ink, #1b2230);
    text-decoration: none;
    font-weight: 700;
    font-size: 16px;
    letter-spacing: -0.015em;
  }

  .an-icon-btn,
  .an-util-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: var(--lo-touch-min, 44px);
    min-height: var(--lo-touch-min, 44px);
    padding: 0 10px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--ink-2, #46556b);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .an-util-btn[aria-current='page'] {
    color: var(--color-cyan, #2b7fff);
    background: color-mix(in srgb, var(--color-cyan, #2b7fff) 12%, transparent);
  }

  .an-util-btn.is-dev {
    color: var(--color-cyan, #2b7fff);
  }

  .an-util-label {
    font-size: 13px;
  }

  .an-offline-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2, #46556b);
    background: color-mix(in srgb, var(--rule, #d5e0ec) 72%, transparent);
  }

  .an-bottom-nav {
    position: fixed;
    left: var(--lo-safe-left, 0px);
    right: var(--lo-safe-right, 0px);
    bottom: 0;
    z-index: 45;
    padding: 6px 12px calc(6px + var(--lo-safe-bottom, 0px));
    background: color-mix(in srgb, var(--paper-2, #ffffff) 84%, var(--paper, #edf3f9));
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-top: 1px solid color-mix(in srgb, var(--rule, #d5e0ec) 72%, transparent);
  }

  .an-bottom-nav.is-pill {
    left: 50%;
    right: auto;
    bottom: calc(12px + var(--lo-safe-bottom, 0px));
    width: min(440px, calc(100vw - 48px));
    transform: translate3d(-50%, 0, 0);
    padding: 6px;
    border-radius: 22px;
    border: 1px solid color-mix(in srgb, var(--rule, #d5e0ec) 76%, transparent);
    box-shadow: var(--shadow-float);
  }

  .an-bottom-track {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: center;
    min-height: 52px;
  }

  .an-tab-indicator {
    position: absolute;
    top: 2px;
    left: 2px;
    width: calc(25% - 4px);
    height: calc(100% - 4px);
    border-radius: 16px;
    background: color-mix(in srgb, var(--color-cyan, #2b7fff) 13%, transparent);
    pointer-events: none;
    will-change: transform;
  }

  .an-tab {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-height: var(--lo-touch-comfort, 48px);
    color: var(--ink-2, #46556b);
    text-decoration: none;
    font-size: 11px;
    font-weight: 600;
    user-select: none;
  }

  .an-tab.is-active {
    color: var(--color-cyan, #2b7fff);
  }

  .an-tab-icon {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .an-tab-badge,
  .an-dot-badge {
    position: absolute;
    top: -6px;
    right: -10px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--color-cyan, #2b7fff);
    color: #ffffff;
    font-size: 10px;
    font-weight: 700;
    line-height: 16px;
    text-align: center;
  }

  .an-dot-badge {
    top: 6px;
    right: 4px;
  }

  /* Tablet landscape collapsible navigation rail */
  .an-rail {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 45;
    width: calc(var(--android-rail-w, 76px) + var(--lo-safe-left, 0px));
    padding: calc(12px + var(--lo-safe-top, 0px)) 10px calc(12px + var(--lo-safe-bottom, 0px))
      calc(10px + var(--lo-safe-left, 0px));
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    background: color-mix(in srgb, var(--paper-2, #ffffff) 86%, var(--paper, #edf3f9));
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-right: 1px solid color-mix(in srgb, var(--rule, #d5e0ec) 74%, transparent);
  }

  .an-rail.is-expanded {
    width: calc(var(--android-rail-expanded-w, 196px) + var(--lo-safe-left, 0px));
  }

  .an-rail-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .an-rail:not(.is-expanded) .an-rail-top {
    flex-direction: column;
  }

  .an-rail-brand,
  .an-rail-action,
  .an-rail-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: var(--lo-touch-min, 44px);
    min-height: var(--lo-touch-min, 44px);
    padding: 0 8px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--ink, #1b2230);
    text-decoration: none;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
  }

  .an-rail-toggle {
    color: var(--ink-2, #46556b);
  }

  .an-rail-primary {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
  }

  .an-rail-indicator {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 48px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--color-cyan, #2b7fff) 13%, transparent);
    pointer-events: none;
    will-change: transform;
  }

  .an-rail-item {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    height: 48px;
    box-sizing: border-box;
    padding: 0 10px;
    border-radius: 14px;
    color: var(--ink-2, #46556b);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
  }

  .an-rail:not(.is-expanded) .an-rail-item {
    flex-direction: column;
    gap: 2px;
    padding: 4px;
    font-size: 11px;
  }

  .an-rail.is-expanded .an-rail-item {
    justify-content: flex-start;
    font-size: 14px;
  }

  .an-rail-item.is-active {
    color: var(--color-cyan, #2b7fff);
  }

  .an-rail-secondary {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 8px;
    border-top: 1px solid color-mix(in srgb, var(--rule, #d5e0ec) 68%, transparent);
  }

  .an-rail-sub {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: var(--lo-touch-min, 44px);
    padding: 4px 10px;
    border-radius: 12px;
    color: var(--ink-2, #46556b);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
  }

  .an-rail:not(.is-expanded) .an-rail-sub {
    flex-direction: column;
    gap: 2px;
    padding: 4px;
    font-size: 11px;
  }

  .an-rail-sub-label {
    line-height: 1.1;
  }

  .an-rail.is-expanded .an-rail-sub {
    justify-content: flex-start;
  }

  .an-rail-sub.is-active,
  .an-rail-sub.is-dev {
    color: var(--color-cyan, #2b7fff);
  }

  .an-offline-pill.is-rail {
    align-self: center;
    margin-bottom: 4px;
  }

  @media (max-width: 380px) {
    .an-util-label {
      display: none;
    }
  }
</style>
