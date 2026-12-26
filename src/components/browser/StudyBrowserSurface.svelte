<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    browserShellTarget,
    browserSurfaceAction,
    browserSurfaceOpen,
    browserSurfaceSetBounds,
    browserSurfaceSetVisible,
    isDesktopShell,
    normalizePublicBrowserUrl,
    onBrowserShellOpen,
    onBrowserSurfaceState,
    openExternalLink,
    openReadingBrowser,
    extractVideoTranscript,
    summarizeVideoTranscript,
    saveVideoSummary,
    videoSiteFromUrl,
    type StudyBrowserSurfaceKey
  } from '../../lib';
  import { TOUR_VISIBLE_EVENT } from '../tour/tour-events';

  interface Props {
    surface: StudyBrowserSurfaceKey;
    initialUrl?: string;
    visible?: boolean;
    onUrlChange?: (info: { url: string; title: string }) => void;
  }

  let { surface, initialUrl = '', visible = true, onUrlChange }: Props = $props();

  const desktop = isDesktopShell();
  let hostEl = $state<HTMLDivElement | null>(null);
  let address = $state('');
  let currentUrl = $state('');
  let title = $state('');
  let loading = $state(false);
  let error = $state('');
  let loaded = $state(false);
  let lastRect = '';

  let summaryOpen = $state(false);
  let hiddenForOverlay = $state(false);
  let tourCovered = $state(false);
  let summaryStage = $state<'idle' | 'extracting' | 'summarizing' | 'done' | 'error'>('idle');
  let summaryText = $state('');
  let summaryTitle = $state('');
  let summaryError = $state('');
  let summarySaved = $state('');
  let summaryAbort: AbortController | null = null;
  let summarySite = $derived(videoSiteFromUrl(currentUrl));

  function errorMessage(err: unknown, fallback: string): string {
    return err instanceof Error && err.message ? err.message : fallback;
  }

  function withScheme(raw: string): string {
    const value = raw.trim();
    if (!value) return '';
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) ? value : `https://${value}`;
  }

  async function navigateTo(raw: string, pageTitle = '') {
    error = '';
    const candidate = withScheme(raw);
    if (!candidate) {
      error = '请输入要打开的网址。';
      return;
    }
    let href: string;
    try {
      href = normalizePublicBrowserUrl(candidate);
    } catch (err) {
      error = errorMessage(err, '网址无效。');
      return;
    }
    address = href;
    try {
      await browserSurfaceOpen(surface, href);
      currentUrl = href;
      loaded = true;
      if (pageTitle) title = pageTitle;
    } catch (err) {
      error = errorMessage(err, '无法打开这个网页，请检查链接后重试。');
    }
  }

  function submitAddress(e: SubmitEvent) {
    e.preventDefault();
    if (!desktop) return;
    void navigateTo(address);
  }

  async function runAction(action: 'back' | 'forward' | 'reload' | 'stop') {
    if (!desktop || !loaded) return;
    try {
      await browserSurfaceAction(surface, action);
    } catch (err) {
      error = errorMessage(err, '浏览器操作失败。');
    }
  }

  async function openInWindow() {
    if (!currentUrl) return;
    try {
      await openReadingBrowser(currentUrl, title);
    } catch (err) {
      error = errorMessage(err, '无法在独立窗口打开。');
    }
  }

  function openInSystemBrowser() {
    if (!currentUrl) return;
    void openExternalLink(currentUrl).catch((err) => {
      error = errorMessage(err, '无法用系统浏览器打开。');
    });
  }

  let syncFrame = 0;
  function scheduleSync() {
    if (syncFrame) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      syncBounds();
    });
  }

  // The host page's interface zoom scales every CSS pixel, while the native child webview is
  // positioned in unzoomed logical pixels. Without multiplying by the zoom factor a 125% zoomed
  // interface leaves the page covering only 1/1.25 of its pane. The standalone shell window
  // never applies the main window's zoom.
  function readInterfaceZoom(): number {
    if (surface === 'window') return 1;
    try {
      const raw = Number(localStorage.getItem('lo.uiZoom'));
      if (Number.isFinite(raw) && raw >= 0.8 && raw <= 1.5) return raw;
    } catch {
      // Storage unavailable: assume 100%.
    }
    return 1;
  }

  function syncBounds() {
    if (!desktop || !hostEl) return;
    const rect = hostEl.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const zoom = readInterfaceZoom();
    const key = `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)},${zoom}`;
    if (key === lastRect) return;
    lastRect = key;
    void browserSurfaceSetBounds(
      surface,
      rect.left * zoom,
      rect.top * zoom,
      rect.width * zoom,
      rect.height * zoom
    ).catch(() => {});
  }

  $effect(() => {
    if (!desktop) return;
    const show = visible && !hiddenForOverlay && !tourCovered && loaded;
    void browserSurfaceSetVisible(surface, show).then(() => {
      if (show) {
        lastRect = '';
        scheduleSync();
      }
    }).catch(() => {});
  });

  $effect(() => {
    const el = hostEl;
    if (!desktop || !el) return;
    const observer = new ResizeObserver(() => scheduleSync());
    observer.observe(el);
    const onZoom = () => {
      lastRect = '';
      scheduleSync();
    };
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, true);
    window.addEventListener('lo:ui-zoom', onZoom);
    scheduleSync();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
      window.removeEventListener('lo:ui-zoom', onZoom);
      if (syncFrame) cancelAnimationFrame(syncFrame);
      syncFrame = 0;
    };
  });

  onMount(() => {
    address = initialUrl;
    currentUrl = initialUrl;
    if (!desktop) return;
    let disposed = false;
    let offState: (() => void) | undefined;
    let offOpen: (() => void) | undefined;
    void (async () => {
      const unlistenState = await onBrowserSurfaceState((state) => {
        if (state.surface !== surface) return;
        loading = state.loading;
        if (state.url) {
          currentUrl = state.url;
          address = state.url;
          loaded = true;
        }
        if (state.title) title = state.title;
        if (state.url || state.title) onUrlChange?.({ url: currentUrl, title });
      });
      if (disposed) { unlistenState(); return; }
      offState = unlistenState;
      if (surface === 'window') {
        const unlistenOpen = await onBrowserShellOpen((target) => {
          void navigateTo(target.url, target.title).then(() => {
            lastRect = '';
            scheduleSync();
          });
        });
        if (disposed) { unlistenOpen(); return; }
        offOpen = unlistenOpen;
        const target = await browserShellTarget();
        if (target?.url) void navigateTo(target.url, target.title);
      } else if (initialUrl) {
        void navigateTo(initialUrl);
      }
    })();
    return () => {
      disposed = true;
      offState?.();
      offOpen?.();
    };
  });

  onMount(() => {
    const onTourVisibility = (event: Event) => {
      tourCovered = Boolean((event as CustomEvent<boolean>).detail);
    };
    window.addEventListener(TOUR_VISIBLE_EVENT, onTourVisibility);
    return () => window.removeEventListener(TOUR_VISIBLE_EVENT, onTourVisibility);
  });

  onDestroy(() => {
    summaryAbort?.abort();
    if (syncFrame) cancelAnimationFrame(syncFrame);
    if (desktop && loaded) void browserSurfaceSetVisible(surface, false).catch(() => {});
  });

  async function runVideoSummary() {
    if (!currentUrl || !desktop) return;
    summaryAbort?.abort();
    const controller = new AbortController();
    summaryAbort = controller;
    summaryOpen = true;
    hiddenForOverlay = true;
    summaryStage = 'extracting';
    summaryText = '';
    summaryTitle = '';
    summaryError = '';
    summarySaved = '';
    try {
      const transcript = await extractVideoTranscript(surface, currentUrl, { signal: controller.signal });
      summaryTitle = transcript.title || title || '视频学习笔记';
      summaryStage = 'summarizing';
      const markdown = await summarizeVideoTranscript(transcript, { signal: controller.signal });
      if (controller.signal.aborted) return;
      summaryText = markdown;
      summaryStage = 'done';
    } catch (err) {
      if (controller.signal.aborted) return;
      summaryError = errorMessage(err, '视频总结失败，请稍后重试。');
      summaryStage = 'error';
    } finally {
      if (summaryAbort === controller) summaryAbort = null;
    }
  }

  function closeSummary() {
    summaryAbort?.abort();
    summaryAbort = null;
    summaryOpen = false;
    hiddenForOverlay = false;
    summaryStage = 'idle';
  }

  async function saveSummary() {
    if (!summaryText) return;
    summarySaved = '';
    try {
      await saveVideoSummary(summaryTitle, summaryText, currentUrl);
      summarySaved = '已保存到阅读空间，可在书架中继续阅读。';
    } catch (err) {
      summaryError = errorMessage(err, '保存到阅读空间失败。');
    }
  }

  async function copySummary() {
    if (!summaryText || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(summaryText);
      summarySaved = '已复制到剪贴板。';
    } catch {
      summarySaved = '复制失败，请手动选择文字复制。';
    }
  }
</script>

<div class="sb-surface" class:is-window={surface === 'window'} data-browser-surface={surface}>
  <div class="sb-toolbar" role="toolbar" aria-label="学习浏览器工具栏" data-tour="browser-toolbar">
    <button type="button" class="sb-icon-btn" aria-label="后退" title="后退" disabled={!desktop || !loaded} onclick={() => void runAction('back')}>
      ←
    </button>
    <button type="button" class="sb-icon-btn" aria-label="前进" title="前进" disabled={!desktop || !loaded} onclick={() => void runAction('forward')}>
      →
    </button>
    <button
      type="button"
      class="sb-icon-btn"
      aria-label={loading ? '停止加载' : '刷新'}
      title={loading ? '停止加载' : '刷新'}
      disabled={!desktop || !loaded}
      onclick={() => void runAction(loading ? 'stop' : 'reload')}
    >
      {loading ? '✕' : '↻'}
    </button>
    <form class="sb-address-form" onsubmit={submitAddress}>
      <input
        class="sb-address"
        aria-label="网址"
        bind:value={address}
        type="text"
        inputmode="url"
        placeholder="输入网址，例如 https://www.bilibili.com/video/..."
        autocomplete="off"
        spellcheck="false"
        disabled={!desktop}
      />
    </form>
    {#if summarySite}
      <button type="button" class="btn btn-sm sb-summarize" disabled={!desktop || summaryOpen} onclick={() => void runVideoSummary()}>
        总结视频
      </button>
    {/if}
    {#if surface === 'pane'}
      <button type="button" class="sb-icon-btn" aria-label="在独立窗口打开" title="在独立窗口打开" disabled={!currentUrl} onclick={() => void openInWindow()}>
        ⧉
      </button>
    {/if}
    <button type="button" class="sb-icon-btn" aria-label="用系统浏览器打开" title="用系统浏览器打开" disabled={!currentUrl} onclick={openInSystemBrowser}>
      ↗
    </button>
  </div>
  {#if error}
    <p class="sb-error" role="alert">{error}</p>
  {/if}
  <div class="sb-body">
    {#if !desktop}
      <div class="sb-fallback">
        <p>学习浏览器仅桌面端可用；当前可以继续使用系统浏览器打开网页。</p>
        {#if address}
          <button type="button" class="btn btn-sm" onclick={openInSystemBrowser}>用系统浏览器打开</button>
        {/if}
      </div>
    {:else}
      <div class="sb-host" class:is-covered={hiddenForOverlay} bind:this={hostEl}></div>
      {#if !loaded}
        <div class="sb-start" class:is-covered={hiddenForOverlay}>
          <p>输入网址或选择常用站点，在应用内置学习浏览器中打开；登录状态会保留在本机。</p>
          <div class="sb-quick">
            <button type="button" class="btn btn-sm" onclick={() => void navigateTo('https://www.bilibili.com')}>B 站</button>
            <button type="button" class="btn btn-sm" onclick={() => void navigateTo('https://www.icourse163.org')}>中国大学 MOOC</button>
            <button type="button" class="btn btn-sm" onclick={() => void navigateTo('https://zh.z-library.sk/')}>Z-Library 找书</button>
            <button type="button" class="btn btn-sm" onclick={() => void navigateTo('https://www.youtube.com/')}>YouTube</button>
          </div>
        </div>
      {/if}
      {#if summaryOpen}
        <div class="sb-summary" role="dialog" aria-modal="true" aria-label="视频总结">
          <header class="sb-summary-head">
            <strong>{summaryTitle || '总结当前视频'}</strong>
            <button type="button" class="sb-icon-btn" aria-label="关闭视频总结" onclick={closeSummary}>✕</button>
          </header>
          <div class="sb-summary-body">
            {#if summaryStage === 'extracting'}
              <p role="status">正在从当前视频页提取字幕…</p>
              <button type="button" class="btn btn-sm" onclick={closeSummary}>取消</button>
            {:else if summaryStage === 'summarizing'}
              <p role="status">字幕已提取，正在交给 AI 整理学习笔记…</p>
              <button type="button" class="btn btn-sm" onclick={closeSummary}>取消</button>
            {:else if summaryStage === 'error'}
              <p class="sb-summary-error" role="alert">{summaryError}</p>
              <div class="sb-summary-actions">
                <button type="button" class="btn btn-sm" onclick={closeSummary}>关闭</button>
                <button type="button" class="btn btn-sm btn-primary" onclick={() => void runVideoSummary()}>重试</button>
              </div>
            {:else if summaryStage === 'done'}
              <pre class="sb-summary-text">{summaryText}</pre>
              {#if summarySaved}
                <p class="sb-summary-note" role="status">{summarySaved}</p>
              {/if}
              <div class="sb-summary-actions">
                <button type="button" class="btn btn-sm" onclick={() => void copySummary()}>复制</button>
                <button type="button" class="btn btn-sm btn-primary" onclick={() => void saveSummary()}>保存到阅读空间</button>
                <button type="button" class="btn btn-sm" onclick={closeSummary}>关闭</button>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .sb-surface {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    background: var(--paper);
    color: var(--ink);
  }

  .sb-surface.is-window {
    height: 100dvh;
  }

  .sb-toolbar {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 6px;
    border-bottom: 1px solid var(--rule);
    background: var(--card);
    flex-shrink: 0;
  }

  .sb-icon-btn {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-2);
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
  }

  .sb-icon-btn:hover:not(:disabled) {
    background: var(--glass-fill);
    color: var(--ink);
  }

  .sb-icon-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .sb-address-form {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
  }

  .sb-address {
    width: 100%;
    min-width: 0;
    height: 28px;
    padding: 0 9px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2, var(--paper));
    color: var(--ink);
    font-size: 12.5px;
  }

  .sb-address:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .sb-summarize {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .sb-error {
    margin: 0;
    padding: 6px 10px;
    font-size: 12px;
    color: var(--red-700, #b42318);
    border-bottom: 1px solid var(--rule);
    background: var(--paper);
  }

  .sb-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .sb-host {
    position: absolute;
    inset: 0;
  }

  .sb-host.is-covered {
    visibility: hidden;
  }

  .sb-start,
  .sb-fallback {
    position: relative;
    z-index: 1;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
    color: var(--ink-2);
    font-size: 13px;
  }

  .sb-start.is-covered {
    display: none;
  }

  .sb-quick {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
  }

  .sb-summary {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    background: var(--paper);
  }

  .sb-summary-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--rule);
    font-size: 13.5px;
  }

  .sb-summary-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 13px;
    line-height: 1.65;
  }

  .sb-summary-error {
    margin: 0;
    color: var(--red-700, #b42318);
  }

  .sb-summary-text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: inherit;
    font-size: 13px;
    line-height: 1.7;
    color: var(--ink);
  }

  .sb-summary-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--green-700);
  }

  .sb-summary-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    justify-content: flex-end;
  }
</style>
