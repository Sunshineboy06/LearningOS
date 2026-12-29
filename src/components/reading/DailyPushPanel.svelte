<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ENGLISH_PUSH_PRESETS,
    isPeopleEpaperUrl,
    onArticlesChanged,
    openReadingBrowser,
    type BookshelfItem,
    type BookshelfSettings,
    type EnglishPushDirection
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import { iceCue } from '../../iceVoiceEvents';
  import AnimatedList from '../motion/AnimatedList.svelte';
  import DailyPushCard from './DailyPushCard.svelte';
  import { realBookshelfClient, type BookshelfClient } from './bookshelfClient';
  import {
    pushKey,
    readDismissedPushKeys,
    readSavedPushKeys,
    writeDismissedPushKeys,
    writeSavedPushKeys
  } from './pushState';

  interface Props {
    atlas?: boolean;
    onOpenArticle: (id: string, page?: number) => void;
    onOpenBrowser?: (item: BookshelfItem) => void | Promise<void>;
    client?: BookshelfClient;
    /** Entering the page checks once by local date (non-force); tests may turn this off. */
    autoRefresh?: boolean;
  }

  let { atlas = false, onOpenArticle, onOpenBrowser, client = realBookshelfClient, autoRefresh = true }: Props = $props();

  let daily = $state<Awaited<ReturnType<BookshelfClient['getDaily']>> | null>(null);
  let settings = $state<BookshelfSettings | null>(null);
  let loading = $state(true);
  let loadError = $state('');

  let refreshing = $state(false);
  let refreshStage = $state('');
  let refreshError = $state('');
  let actionError = $state('');
  let lastMessage = $state('');
  let cleanupBusy = $state<'delete' | 'snooze' | 'keep' | null>(null);

  let savedKeys = $state<Set<string>>(readSavedPushKeys());
  let dismissedKeys = $state<Set<string>>(readDismissedPushKeys());
  let lastDismissed = $state<BookshelfItem | null>(null);

  const DIRECTION_ORDER: EnglishPushDirection[] = ['cet', 'kaoyan', 'toefl', 'ielts'];
  const PRESET_SOURCE_URLS = new Set(
    Object.values(ENGLISH_PUSH_PRESETS).flatMap((preset) => preset.sources)
  );

  let settingsOpen = $state(false);
  let formEnabled = $state(false);
  let formLimit = $state<number | null>(2);
  let formExam = $state<EnglishPushDirection>('cet');
  let formSourcesText = $state('');
  let savingSettings = $state(false);
  let disabling = $state(false);
  let settingsError = $state('');

  let disposed = false;

  let pushEnabled = $derived(settings?.enabled ?? false);
  let configuredSourceCount = $derived(settings?.sources.length ?? 0);
  let englishLimit = $derived(settings?.englishLimit ?? 2);

  let visibleItems = $derived(
    (daily?.items ?? []).filter((item) => !dismissedKeys.has(pushKey(item)))
  );
  let savedCount = $derived(visibleItems.filter((item) => savedKeys.has(pushKey(item))).length);
  let expiredRead = $derived(daily?.expiredRead ?? []);

  function syncForm(next: BookshelfSettings) {
    formEnabled = next.enabled;
    formLimit = next.englishLimit ?? 2;
    formExam = next.englishExam ?? 'cet';
    formSourcesText = next.sources.join('\n');
  }

  function selectDirection(next: EnglishPushDirection) {
    if (formExam === next) return;
    formExam = next;
    const lines = formSourcesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const epaper = lines.filter((url) => isPeopleEpaperUrl(url));
    const custom = lines.filter((url) => !isPeopleEpaperUrl(url) && !PRESET_SOURCE_URLS.has(url));
    formSourcesText = [...new Set([...epaper, ...ENGLISH_PUSH_PRESETS[next].sources, ...custom])].join('\n');
  }

  async function reloadDaily() {
    try {
      const next = await client.getDaily();
      if (!disposed && next) daily = next;
    } catch {
      // Keep the previous snapshot; the reader can still open locally stored items.
    }
  }

  async function loadInitial() {
    loading = true;
    loadError = '';
    try {
      const [nextDaily, nextSettings] = await Promise.all([
        client.getDaily(),
        client.getSettings()
      ]);
      if (disposed) return;
      daily = nextDaily;
      settings = nextSettings;
      syncForm(nextSettings);
      loading = false;
      if (autoRefresh) {
        if (nextSettings.enabled) {
          void runRefresh(false);
        } else {
          // Core refresh is a no-op while disabled; still invoke it once per the contract.
          void client
            .refresh()
            .then((checked) => {
              if (!disposed && checked) daily = checked;
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      if (disposed) return;
      loading = false;
      loadError = err instanceof Error ? err.message : '读取今日推送失败，请重试';
    }
  }

  let pendingForceRefresh = false;
  let refreshWaiters: Array<() => void> = [];

  async function runRefresh(force: boolean) {
    if (refreshing) {
      if (force) pendingForceRefresh = true;
      await new Promise<void>((resolve) => refreshWaiters.push(resolve));
      return;
    }
    refreshing = true;
    refreshError = '';
    actionError = '';
    let nextForce = force;
    try {
      do {
        pendingForceRefresh = false;
        if (nextForce) lastMessage = '';
        refreshStage = nextForce
          ? `正在读取 ${configuredSourceCount} 个来源并提取正文…`
          : '正在按本地日期检查今日推送…';
        try {
          const next = await client.refresh(nextForce ? { force: true } : undefined);
          if (disposed) return;
          daily = next;
          if (nextForce) {
            lastMessage =
              next.errors.length > 0
                ? `刷新完成，有 ${next.errors.length} 个来源失败并已跳过`
                : '今日推送已更新';
          }
        } catch (err) {
          if (disposed) return;
          refreshError = err instanceof Error ? err.message : '刷新今日推送失败，请稍后重试';
          break;
        }
        nextForce = true;
      } while (pendingForceRefresh && !disposed);
    } finally {
      if (!disposed) {
        refreshing = false;
        refreshStage = '';
      }
      const waiters = refreshWaiters;
      refreshWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }

  function manualRefresh() {
    if (refreshing) return;
    if (!settings?.enabled) {
      actionError = '每日推送已关闭，请先在推送设置中开启。';
      return;
    }
    void runRefresh(true);
  }

  async function keepCleanup() {
    if (cleanupBusy || expiredRead.length === 0) return;
    if (!client.keepExpired) {
      actionError = '当前版本不支持永久保留。';
      return;
    }
    const ids = expiredRead.map((item) => item.articleId);
    cleanupBusy = 'keep';
    actionError = '';
    try {
      await client.keepExpired(ids);
      if (disposed) return;
      lastMessage = `已永久保留 ${ids.length} 篇推送，不再自动清理`;
      await reloadDaily();
    } catch (err) {
      if (!disposed) actionError = err instanceof Error ? err.message : '永久保留失败，请重试';
    } finally {
      if (!disposed) cleanupBusy = null;
    }
  }

  async function confirmCleanup() {
    if (cleanupBusy || expiredRead.length === 0) return;
    if (!client.confirmDeleteExpired) {
      actionError = '当前版本不支持清理过期推送。';
      return;
    }
    const ids = expiredRead.map((item) => item.articleId);
    cleanupBusy = 'delete';
    actionError = '';
    try {
      await client.confirmDeleteExpired(ids);
      if (disposed) return;
      lastMessage = `已删除 ${ids.length} 篇过期已读推送并释放空间`;
      await reloadDaily();
    } catch (err) {
      if (!disposed) actionError = err instanceof Error ? err.message : '删除过期推送失败，请重试';
    } finally {
      if (!disposed) cleanupBusy = null;
    }
  }

  async function snoozeCleanup() {
    if (cleanupBusy || expiredRead.length === 0) return;
    if (!client.snoozeExpiredCleanup) {
      actionError = '当前版本不支持暂缓清理。';
      return;
    }
    const ids = expiredRead.map((item) => item.articleId);
    cleanupBusy = 'snooze';
    actionError = '';
    try {
      await client.snoozeExpiredCleanup(ids);
      if (disposed) return;
      lastMessage = '已暂缓删除，明天再提醒；最多保留 7 天后自动删除';
      iceCue('task_12');
      await reloadDaily();
    } catch (err) {
      if (!disposed) actionError = err instanceof Error ? err.message : '暂缓删除失败，请重试';
    } finally {
      if (!disposed) cleanupBusy = null;
    }
  }

  function openSettings() {
    const base: BookshelfSettings = settings ?? { enabled: false, sources: [], dailyLimit: 3, englishExam: 'cet', englishLimit: 2 };
    syncForm(base);
    settingsError = '';
    actionError = '';
    settingsOpen = true;
  }

  function openSettingsToEnable() {
    openSettings();
    formEnabled = true;
  }

  async function saveSettings(e: SubmitEvent) {
    e.preventDefault();
    if (savingSettings || disabling) return;
    settingsError = '';
    const limit = Number(formLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 5) {
      settingsError = '每日英文篇数需为 1–5 的整数。';
      return;
    }
    const sources = formSourcesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const dailyLimit = limit + (sources.some((source) => isPeopleEpaperUrl(source)) ? 1 : 0);
    savingSettings = true;
    try {
      const saved = await client.setSettings({
        enabled: formEnabled,
        sources,
        dailyLimit,
        englishExam: formExam,
        englishLimit: limit
      });
      if (disposed) return;
      settings = saved;
      syncForm(saved);
      settingsOpen = false;
      lastMessage = saved.enabled ? '推送设置已保存' : '每日推送已关闭';
      await reloadDaily();
      if (daily) daily = { ...daily, enabled: saved.enabled };
      if (saved.enabled) {
        await runRefresh(true);
        if (!disposed) {
          lastMessage =
            refreshError || (daily?.errors.length ?? 0) > 0
              ? '推送设置已保存'
              : '推送设置已保存，今日推送已更新';
        }
      }
    } catch (err) {
      if (disposed) return;
      settingsError = err instanceof Error ? err.message : '保存推送设置失败，请检查来源链接。';
    } finally {
      if (!disposed) savingSettings = false;
    }
  }

  async function disablePush() {
    if (!settings || disabling || savingSettings) return;
    disabling = true;
    actionError = '';
    lastMessage = '';
    try {
      const saved = await client.setSettings({ ...settings, enabled: false });
      if (disposed) return;
      settings = saved;
      syncForm(saved);
      lastMessage = '每日推送已关闭，已保存的推送仍可离线阅读。';
      await reloadDaily();
      if (daily) daily = { ...daily, enabled: false };
    } catch (err) {
      if (disposed) return;
      actionError = err instanceof Error ? err.message : '关闭每日推送失败，请重试。';
    } finally {
      if (!disposed) disabling = false;
    }
  }

  function startItem(item: BookshelfItem) {
    onOpenArticle(item.articleId);
  }

  async function openItemInBrowser(item: BookshelfItem) {
    actionError = '';
    try {
      if (onOpenBrowser) await onOpenBrowser(item);
      else await openReadingBrowser(item.url, item.title);
    } catch (err) {
      if (!disposed) actionError = err instanceof Error ? err.message : '打开浏览器窗口失败，请稍后重试';
    }
  }

  function toggleSave(item: BookshelfItem) {
    const key = pushKey(item);
    const next = new Set(savedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    savedKeys = next;
    writeSavedPushKeys(next);
  }

  function dismissItem(item: BookshelfItem) {
    const key = pushKey(item);
    const next = new Set(dismissedKeys);
    next.add(key);
    dismissedKeys = next;
    writeDismissedPushKeys(next);
    lastDismissed = item;
  }

  function undoDismiss() {
    if (!lastDismissed) return;
    const key = pushKey(lastDismissed);
    const next = new Set(dismissedKeys);
    next.delete(key);
    dismissedKeys = next;
    writeDismissedPushKeys(next);
    lastDismissed = null;
  }

  onMount(() => {
    const unsub = onArticlesChanged(() => {
      if (!disposed && !refreshing) void reloadDaily();
    });
    void loadInitial();
    return () => {
      disposed = true;
      unsub();
    };
  });
</script>

<section
  class="daily-panel"
  aria-labelledby="daily-push-heading"
  aria-busy={refreshing}
  data-reading-section="daily"
>
  <header class="daily-head" data-tour="reading-daily-head">
    <div class="daily-title-wrap">
      <div class="daily-title-row">
        <h2 id="daily-push-heading">今日推送</h2>
        {#if settings}
          <span class="status-pill" class:is-on={pushEnabled}>{pushEnabled ? '已开启' : '已关闭'}</span>
        {/if}
      </div>
      {#if atlas}
        <p class="daily-sub">
          {#if daily?.date}{daily.date} · {/if}{ENGLISH_PUSH_PRESETS[settings?.englishExam ?? 'cet'].label} · 每日最多 {englishLimit} 篇英文 · 离线可读
        </p>
        <details class="push-policy">
          <summary>更新与保留规则</summary>
          每天按本地日期检查一次。文章保存在本机，最多保留 7 天。过期推送自动清理，读过的推送会请你确认后再删除。
        </details>
      {:else}
      <p class="daily-sub">
        {#if daily?.date}{daily.date} · {/if}每天按本地日期检查一次；英文按所选方向（{ENGLISH_PUSH_PRESETS[settings?.englishExam ?? 'cet'].label}）推送，内容已保存到本机，离线可读。过期推送自动清理，读过的推送请确认后再删除，最多保留 7 天。
      </p>
      {/if}
    </div>

    <div class="daily-actions" data-tour="reading-daily-actions">
      {#if settings}
        {#if pushEnabled}
          <button
            type="button"
            class="btn btn-sm btn-ghost daily-close-push"
            disabled={disabling || savingSettings || refreshing}
            onclick={() => void disablePush()}
          >
            <Icon name="close" size={14} />{disabling ? '正在关闭…' : '关闭每日推送'}
          </button>
        {:else}
          <button
            type="button"
            class="btn btn-sm daily-enable-push"
            disabled={savingSettings || disabling}
            onclick={openSettingsToEnable}
          >
            <Icon name="plus" size={14} />开启每日推送
          </button>
        {/if}
      {/if}
      <button
        type="button"
        class="btn btn-sm daily-settings-toggle"
        aria-expanded={settingsOpen}
        aria-controls="daily-push-settings"
        onclick={() => (settingsOpen ? (settingsOpen = false) : openSettings())}
      >
        <Icon name="settings" size={14} />推送设置
      </button>
      <button
        type="button"
        class="btn btn-sm btn-primary daily-refresh"
        disabled={refreshing || loading}
        onclick={manualRefresh}
      >
        <Icon name="rotate" size={14} />{refreshing ? '刷新中…' : '立即刷新'}
      </button>
    </div>
  </header>

  {#if lastMessage}
    <div class="daily-notice" role="status">
      <Icon name="check" size={14} />
      <span>{lastMessage}</span>
    </div>
  {/if}

  {#if actionError}
    <div class="alert alert-error" role="alert">{actionError}</div>
  {/if}

  {#if expiredRead.length > 0}
    <section class="cleanup-card tile-card" aria-labelledby="expired-push-cleanup-title">
      <div class="cleanup-copy">
        <strong id="expired-push-cleanup-title">有 {expiredRead.length} 篇读过的过期推送待确认删除</strong>
        <p>
          未读推送过期后会直接删除；读过的推送在删除前先请你确认，可选择永久保留或延后处理，未确认最多保留 7 天，到期自动删除。之前已保存的推送长期保留。
        </p>
        <ul class="cleanup-list">
          {#each expiredRead as item (item.articleId)}
            <li>{item.date} · {item.title}</li>
          {/each}
        </ul>
      </div>
      <div class="cleanup-actions">
        <button
          type="button"
          class="btn btn-sm cleanup-keep"
          disabled={cleanupBusy !== null}
          onclick={() => void keepCleanup()}
        >
          {cleanupBusy === 'keep' ? '正在保存…' : '永久保留'}
        </button>
        <button
          type="button"
          class="btn btn-sm btn-danger cleanup-delete"
          disabled={cleanupBusy !== null}
          onclick={() => void confirmCleanup()}
        >
          {cleanupBusy === 'delete' ? '正在删除…' : `删除这 ${expiredRead.length} 篇并释放空间`}
        </button>
        <button
          type="button"
          class="btn btn-sm cleanup-snooze"
          disabled={cleanupBusy !== null}
          onclick={() => void snoozeCleanup()}
        >
          {cleanupBusy === 'snooze' ? '正在保存…' : '暂不删除（明天再提醒）'}
        </button>
      </div>
    </section>
  {/if}

  {#if settingsOpen}
    <form id="daily-push-settings" class="daily-settings" onsubmit={saveSettings}>
      <div class="settings-head">
        <h3>推送设置</h3>
        <button
          type="button"
          class="icon-btn"
          aria-label="关闭推送设置"
          onclick={() => (settingsOpen = false)}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <label class="check-row">
        <input type="checkbox" bind:checked={formEnabled} />
        <span>开启每日推送（每天首次打开自动检查一次）</span>
      </label>

      <fieldset class="direction-group">
        <legend>英语推送方向</legend>
        <div class="direction-grid">
          {#each DIRECTION_ORDER as dir (dir)}
            <label class="direction-option" class:is-selected={formExam === dir}>
              <input
                type="radio"
                name="daily-english-exam"
                value={dir}
                checked={formExam === dir}
                onchange={() => selectDirection(dir)}
              />
              <span class="direction-copy">
                <strong>{ENGLISH_PUSH_PRESETS[dir].label}</strong>
                <span>{ENGLISH_PUSH_PRESETS[dir].summary}</span>
              </span>
            </label>
          {/each}
        </div>
      </fieldset>

      <label class="field-row">
        <span>每日英文篇数（1–5）</span>
        <input
          class="field-input limit-input"
          type="number"
          min="1"
          max="5"
          step="1"
          bind:value={formLimit}
        />
      </label>

      <label class="field-row">
        <span>来源链接（每行一个公开的 RSS/Atom 订阅地址或网站首页）</span>
        <textarea
          class="field-textarea"
          rows="5"
          placeholder={'https://example.com/feed\nhttps://example.org/articles'}
          bind:value={formSourcesText}
        ></textarea>
      </label>

      <p class="settings-hint">
        已预置人民日报电子报（每天自动抓取要闻、人文、文化、国际、综合板块并合并为一份 PDF 电子报），英文来源按所选方向自动填入：四六级、考研英语、托福、雅思各预置 3 个不同网站，每天轮换其中 2 个站点各取 1 篇（也可继续调高每日英文篇数），可自由增删。切换方向会更新预置英文来源，并保留人民日报电子报和你自己添加的来源。订阅地址会自动解析最新文章；电子报会自动下载所选板块 PDF 原版并导入阅读器，译文需手动开启，开启后随阅读位置自动推进。过期推送会自动清理：未读的直接删除，读过的先确认，最多保留 7 天；已保存的推送长期保留。
      </p>

      {#if settingsError}
        <div class="alert alert-error" role="alert">{settingsError}</div>
      {/if}

      <div class="settings-actions">
        <button
          type="submit"
          class="btn btn-primary btn-sm"
          disabled={savingSettings || disabling}
        >
          {savingSettings ? '正在保存…' : '保存设置'}
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          disabled={savingSettings}
          onclick={() => {
            settingsError = '';
            if (settings) syncForm(settings);
            settingsOpen = false;
          }}
        >
          取消
        </button>
      </div>
    </form>
  {/if}

  {#if refreshing}
    <div class="refresh-progress" role="status" aria-live="polite">
      <span class="spinner" aria-hidden="true"></span>
      <span class="refresh-stage">{refreshStage || '正在更新今日推送…'}</span>
      <span class="refresh-meta">
        来源 {configuredSourceCount} 个 · 每日英文 {englishLimit} 篇
      </span>
      <div
        class="progress-track"
        role="progressbar"
        aria-label="刷新今日推送进度"
        aria-valuetext={refreshStage || '正在更新今日推送'}
      >
        <i></i>
      </div>
    </div>
  {/if}

  {#if refreshError}
    <div class="alert alert-error refresh-error" role="alert">
      <span>{refreshError}</span>
      <button type="button" class="btn btn-sm" disabled={refreshing} onclick={manualRefresh}>重试</button>
    </div>
  {/if}

  {#if loading}
    <p class="empty-hint" aria-busy="true">正在读取今日推送…</p>
  {:else if loadError}
    <div class="alert alert-error" role="alert">
      <span>{loadError}</span>
      <button type="button" class="btn btn-sm" onclick={() => void loadInitial()}>重试</button>
    </div>
  {:else if settings && !pushEnabled}
    <div class="push-empty tile-card">
      <p class="empty-title">每日推送已关闭</p>
      <p class="empty-desc">
        开启后每天首次进入阅读空间会自动检查并更新今日推送，不需要手动点击；已预置人民日报每日精选电子报（仅抓取要闻、人文、文化、国际、综合板块并合并为一份 PDF），英文按所选考试方向（四六级 / 考研英语 / 托福 / 雅思）从预置来源轮换取文。译文需在阅读器里手动开启，开启后随阅读位置自动翻译。只有获取失败或想立即更新时才需要手动点击「立即刷新」。已保存的推送始终可以离线阅读。
      </p>
      <div class="empty-actions">
        <button type="button" class="btn btn-primary" onclick={openSettingsToEnable}>开启并配置来源</button>
      </div>
    </div>
  {:else if settings}
    {#if daily?.errors && daily.errors.length > 0 && (!atlas || visibleItems.length > 0 || configuredSourceCount === 0)}
      <div class="push-errors" role="alert">
        <strong>部分来源刷新失败，已如实记录并跳过：</strong>
        <ul>
          {#each daily.errors as reason, i (i)}
            <li>{reason}</li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if visibleItems.length === 0}
      {#if configuredSourceCount === 0}
        <div class="push-empty tile-card">
          <p class="empty-title">还没有配置推送来源</p>
          <p class="empty-desc">
            在推送设置里添加你想每天读的公开文章链接，每行一个，例如 https://example.com/article。
          </p>
          <div class="empty-actions">
            <button type="button" class="btn btn-primary" onclick={openSettings}>打开推送设置</button>
          </div>
        </div>
      {:else if refreshing}
        <p class="empty-hint" role="status">正在从已配置的 {configuredSourceCount} 个来源获取今日内容…</p>
      {:else if atlas && daily?.errors?.length}
        <div class="push-empty tile-card" role="status">
          <p class="empty-title">这次没能获取文章</p>
          <p class="empty-desc">已配置 {configuredSourceCount} 个来源。可以稍后点上方的「立即刷新」，或换个来源。</p>
          <details class="push-failure">
            <summary>查看失败详情（{daily.errors.length}）</summary>
            <ul>{#each daily.errors as reason}<li>{reason}</li>{/each}</ul>
          </details>
          <button type="button" class="btn" onclick={openSettings}>调整来源</button>
        </div>
      {:else}
        <div class="push-empty tile-card">
          <p class="empty-title">今天还没有推送</p>
          <p class="empty-desc">
            已配置 {configuredSourceCount} 个来源，点击「立即刷新」获取今天的文章；每天最多推送 {englishLimit} 篇英文（英文来自所选方向的不同网站）。
          </p>
          <div class="empty-actions">
            {#if !atlas}<button type="button" class="btn btn-primary" onclick={manualRefresh}>立即刷新</button>{/if}
            <button type="button" class="btn" onclick={openSettings}>调整来源</button>
          </div>
        </div>
      {/if}
    {:else}
      <div class="push-list-head">
        <span>今日 {visibleItems.length} 篇</span>
        {#if savedCount > 0}<span>已保存 {savedCount} 篇</span>{/if}
        {#if daily?.lastPushDate}<span>上次更新 {daily.lastPushDate}</span>{/if}
      </div>
      <div data-tour="reading-daily-list">
      <AnimatedList
        items={visibleItems}
        key={(item) => pushKey(item)}
        label="今日推送文章"
        class="push-list"
      >
        {#snippet children(item)}
          <div class="push-item">
            <DailyPushCard
              {item}
              saved={savedKeys.has(pushKey(item))}
              onStart={startItem}
              onOpenBrowser={openItemInBrowser}
              onToggleSave={toggleSave}
              onDismiss={dismissItem}
            />
          </div>
        {/snippet}
      </AnimatedList>
      </div>
    {/if}
  {/if}

  {#if lastDismissed}
    <div class="dismiss-undo" role="status">
      <span>已隐藏《{lastDismissed.title}》，不会再出现在今日推送。</span>
      <button type="button" class="btn btn-sm" onclick={undoDismiss}>撤销</button>
    </div>
  {/if}
</section>

<style>
  .push-policy, .push-failure { font-size: 13px; color: var(--ink-2); max-width: 60ch; overflow-wrap: anywhere; }
  .push-policy summary, .push-failure summary { cursor: pointer; font-weight: 500; }
  .push-failure ul { text-align: left; margin: 10px 0; }
  .daily-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .daily-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .daily-title-wrap {
    min-width: 0;
    flex: 1 1 260px;
  }

  .daily-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .daily-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .daily-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .status-pill {
    font-size: 11.5px;
    font-weight: 650;
    padding: 2px 9px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    color: var(--ink-2);
    background: var(--paper-2);
  }

  .status-pill.is-on {
    color: var(--green-800);
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
  }

  .daily-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .daily-notice {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 9px 12px;
    border-radius: var(--radius-sm, 8px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    color: var(--ink-2);
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .daily-notice :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--green-700);
  }

  .cleanup-card {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    border-color: color-mix(in srgb, var(--danger) 28%, var(--rule));
    background: color-mix(in srgb, var(--danger-wash) 55%, var(--paper));
  }

  .cleanup-copy {
    min-width: 0;
    flex: 1 1 320px;
  }

  .cleanup-copy strong {
    display: block;
    font-size: 14px;
    color: var(--ink);
  }

  .cleanup-copy p {
    margin: 4px 0 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .cleanup-list {
    margin: 7px 0 0;
    padding-left: 18px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .cleanup-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .daily-settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    border-radius: var(--radius-card, 12px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
  }

  .settings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .settings-head h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
  }

  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 13.5px;
    color: var(--ink);
    cursor: pointer;
  }

  .check-row input {
    margin-top: 3px;
    accent-color: var(--green-700);
  }

  .direction-group {
    margin: 0;
    padding: 0;
    border: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .direction-group legend {
    padding: 0;
    margin-bottom: 6px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .direction-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  @media (max-width: 560px) {
    .direction-grid {
      grid-template-columns: 1fr;
    }
  }

  .direction-option {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper);
    cursor: pointer;
    min-width: 0;
  }

  .direction-option.is-selected {
    border-color: color-mix(in srgb, var(--green-700) 45%, var(--rule));
    background: var(--green-wash);
  }

  .direction-option input {
    margin-top: 2px;
    accent-color: var(--green-700);
    flex: none;
  }

  .direction-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .direction-copy strong {
    font-size: 13px;
    color: var(--ink);
  }

  .direction-copy span {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .field-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .limit-input {
    max-width: 120px;
  }

  .settings-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .settings-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .refresh-progress {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 12px 14px;
    border-radius: var(--radius-card, 12px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    font-size: 13px;
    color: var(--ink-2);
  }

  .refresh-stage {
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .refresh-meta {
    margin-left: auto;
    color: var(--ink-3);
    font-size: 12px;
  }

  .spinner {
    width: 14px;
    height: 14px;
    flex: none;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .progress-track {
    flex: 1 1 100%;
    height: 4px;
    border-radius: 4px;
    background: var(--rule);
    overflow: hidden;
  }

  .progress-track i {
    display: block;
    width: 38%;
    height: 100%;
    border-radius: 4px;
    background: var(--green-500);
    animation: indeterminate 1.25s ease-in-out infinite;
  }

  @keyframes indeterminate {
    0% {
      transform: translateX(-110%);
    }
    100% {
      transform: translateX(280%);
    }
  }

  .refresh-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .push-errors {
    padding: 12px 14px;
    border-radius: var(--radius-card, 12px);
    border: 1px solid color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: var(--danger-wash);
    color: var(--ink);
    font-size: 13px;
    line-height: 1.55;
  }

  .push-errors strong {
    display: block;
    margin-bottom: 4px;
  }

  .push-errors ul {
    margin: 0;
    padding-left: 18px;
    overflow-wrap: anywhere;
  }

  .push-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 24px 22px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .empty-desc {
    margin: 0;
    max-width: 62ch;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .empty-hint {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
  }

  .push-list-head {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  :global(.push-list) {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
    gap: 14px;
  }

  :global(.push-list .motion-list-item) {
    display: flex;
    min-width: 0;
  }

  .push-item {
    display: flex;
    flex: 1;
    min-width: 0;
  }

  .dismiss-undo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    border-radius: var(--radius-sm, 8px);
    border: 1px dashed var(--rule-strong);
    font-size: 13px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  @media (max-width: 719px) {
    .daily-head h2 {
      font-size: 19px;
    }

    .daily-settings {
      padding: 14px;
    }

    .refresh-meta {
      margin-left: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner,
    .progress-track i {
      animation: none;
    }

    .progress-track i {
      width: 100%;
      opacity: 0.55;
    }
  }
</style>
