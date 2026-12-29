<script lang="ts">
  import { atlasDialog } from '../atlasDialog';
  import { onDestroy, untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    cloneAndAlignTranslateArticle,
    getMonthlyAiUsage,
    isProviderUsable,
    listAiProviders,
    onProvidersChanged,
    type AiProviderConfig,
    type AlignedTranslationProgress,
    type Article,
    type BilingualDirection
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import GlassSelect from '../GlassSelect.svelte';

  interface Props {
    open: boolean;
    articleId: string;
    articleTitle: string;
    spaceId?: string;
    defaultDirection?: BilingualDirection;
    onClose: () => void;
    onOpenCopy: (copyId: string) => void;
    onGoSettings?: (focus?: 'ai' | 'account') => void;
  }

  let {
    open,
    articleId,
    articleTitle,
    spaceId,
    defaultDirection = 'en-zh',
    onClose,
    onOpenCopy,
    onGoSettings
  }: Props = $props();

  type ModalPhase = 'form' | 'running' | 'finished';

  let phase = $state<ModalPhase>('form');
  let direction = $state<BilingualDirection>('en-zh');
  let copyTitle = $state('');
  let titleEdited = $state(false);
  let providers = $state<AiProviderConfig[]>([]);
  let selectedProviderId = $state('');
  let hasLegacyKey = $state(false);
  let budgetBlocked = $state(false);
  let budgetMessage = $state('');

  let progress = $state<AlignedTranslationProgress | null>(null);
  let createdCopy = $state<Article | null>(null);
  let runError = $state('');
  let runErrorNeedsSettings = $state(false);
  let pausing = $state(false);

  let abortCtrl: AbortController | null = null;
  let wasOpen = false;

  let usableProviders = $derived(providers.filter((p) => isProviderUsable(p)));
  let hasUsableAi = $derived(usableProviders.length > 0 || hasLegacyKey);
  let selectedProvider = $derived(providers.find((p) => p.id === selectedProviderId));
  let providerShort = $derived(selectedProvider ? selectedProvider.label : '自动选择服务商');
  let providerOptions = $derived([
    { value: '', label: '默认模型（自动）', description: '自动选择已配置的服务商' },
    ...providers.map((p) => ({
      value: p.id,
      label: `${p.label}${p.model ? ` · ${p.model}` : ''}`,
      ...(!p.enabled
        ? { description: '已停用', disabled: true }
        : !isProviderUsable(p)
          ? { description: '未配置', disabled: true }
          : {})
    }))
  ]);

  let progressPercent = $derived.by(() => {
    if (!progress || progress.totalPages <= 0) return 0;
    const processed = progress.completedPages + progress.failedPages;
    return Math.min(100, Math.round((processed / progress.totalPages) * 100));
  });

  let createdCopyId = $derived(createdCopy?.id ?? progress?.copyArticleId ?? '');

  function buildDefaultTitle(baseTitle: string, dir: BilingualDirection): string {
    const clean = baseTitle.trim() || '未命名材料';
    const label = dir === 'en-zh' ? '中文' : '英文';
    return `${clean}（${label}对齐译本）`;
  }

  function goSettings(focus: 'ai' | 'account' = 'ai') {
    onClose();
    if (onGoSettings) {
      onGoSettings(focus);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = `#/settings?tab=${focus}`;
    }
  }

  function refreshProviders() {
    providers = listAiProviders();
    hasLegacyKey = aiConfigured();
    if (selectedProviderId && !providers.some((p) => p.id === selectedProviderId)) {
      selectedProviderId = '';
    }
    void refreshBudget();
  }

  async function refreshBudget() {
    try {
      const usage = await getMonthlyAiUsage();
      budgetBlocked = usage.blocked;
      if (usage.blocked) {
        budgetMessage =
          usage.dailyRatio >= 1 && (usage.config.dailyTokenLimit || usage.config.dailyCostLimitUsd)
            ? '今日 AI Token 用量已达预算上限，请前往设置调整后再生成。'
            : '本月 AI Token 用量已达预算上限，请前往设置调整后再生成。';
      } else {
        budgetMessage = '';
      }
    } catch {
      budgetBlocked = false;
      budgetMessage = '';
    }
  }

  $effect(() => {
    refreshProviders();
    const unsub = onProvidersChanged(() => refreshProviders());
    return () => unsub();
  });

  // Reset form each time modal transitions from closed -> open; abort in-flight work if forced closed
  $effect(() => {
    const isOpen = open;
    const title = articleTitle;
    const defDir = defaultDirection;
    if (isOpen && !wasOpen) {
      untrack(() => {
        phase = 'form';
        direction = defDir;
        titleEdited = false;
        copyTitle = buildDefaultTitle(title, defDir);
        progress = null;
        createdCopy = null;
        runError = '';
        runErrorNeedsSettings = false;
        pausing = false;
        refreshProviders();
      });
    } else if (!isOpen && wasOpen) {
      untrack(() => {
        if (abortCtrl) {
          abortCtrl.abort();
          abortCtrl = null;
        }
        pausing = false;
      });
    }
    wasOpen = isOpen;
  });

  function selectDirection(next: BilingualDirection) {
    if (direction === next) return;
    direction = next;
    if (!titleEdited) {
      copyTitle = buildDefaultTitle(articleTitle, next);
    }
  }

  function handleTitleInput() {
    titleEdited = true;
  }

  function handleSafeClose() {
    if (phase === 'running') {
      return;
    }
    onClose();
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (!open || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (phase !== 'running') {
        onClose();
      }
    }
  }

  async function handleStart(e: SubmitEvent) {
    e.preventDefault();
    if (phase === 'running' || !hasUsableAi || budgetBlocked) return;

    const finalTitle = copyTitle.trim() || buildDefaultTitle(articleTitle, direction);
    copyTitle = finalTitle;
    phase = 'running';
    pausing = false;
    runError = '';
    runErrorNeedsSettings = false;
    createdCopy = null;
    progress = {
      copyArticleId: '',
      totalPages: 1,
      completedPages: 0,
      failedPages: 0,
      currentPage: 1,
      stitchedCount: 0,
      cachedPages: 0,
      status: 'running',
      message: '正在准备逐页切片与跨页断句衔接…'
    };

    const controller = new AbortController();
    abortCtrl = controller;

    try {
      const result = await cloneAndAlignTranslateArticle(articleId, {
        direction,
        providerId: selectedProviderId || undefined,
        title: finalTitle,
        spaceId,
        signal: controller.signal,
        onProgress: (p) => {
          progress = p;
        }
      });
      createdCopy = result;
      phase = 'finished';
      void refreshBudget();
    } catch (err) {
      runError = err instanceof Error ? err.message : '生成对齐译本失败，请稍后重试。';
      runErrorNeedsSettings =
        (err instanceof AiError && (err.code === 'no-key' || err.status === 401)) ||
        runError.includes('预算') ||
        runError.includes('API Key');
      phase = 'finished';
    } finally {
      if (abortCtrl === controller) {
        abortCtrl = null;
      }
      pausing = false;
    }
  }

  function handlePause() {
    if (!abortCtrl || pausing) return;
    pausing = true;
    abortCtrl.abort();
  }

  function handleOpenResult() {
    if (!createdCopyId) return;
    const targetId = createdCopyId;
    onClose();
    onOpenCopy(targetId);
  }

  onDestroy(() => {
    abortCtrl?.abort();
    abortCtrl = null;
  });
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

{#if open}
  <div class="acm-backdrop">
    <button
      type="button"
      class="acm-hit"
      aria-label="关闭弹窗"
      disabled={phase === 'running'}
      onclick={handleSafeClose}
    ></button>

    <div
      class="acm-dialog" use:atlasDialog={handleSafeClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="aligned-copy-modal-title"
    >
      <header class="acm-head">
        <div class="acm-head-title">
          <span class="acm-badge-icon" aria-hidden="true">
            <Icon name="columns" size={16} />
          </span>
          <div>
            <h2 id="aligned-copy-modal-title">复制生成逐页对齐译本</h2>
            <p class="acm-sub">基于《{articleTitle}》创建独立译本副本</p>
          </div>
        </div>
        {#if phase !== 'running'}
          <button type="button" class="acm-close" aria-label="关闭弹窗 (Esc)" onclick={handleSafeClose}>
            <Icon name="close" size={16} />
          </button>
        {/if}
      </header>

      {#if phase === 'form'}
        <form class="acm-body" onsubmit={handleStart}>
          <div class="acm-info-box">
            <span class="acm-info-icon" aria-hidden="true">
              <Icon name="sparkles" size={15} />
            </span>
            <p>
              保留原材料一字不动，新建逐页对齐副本；页尾不完整句子将自动匹配下一页续句完成翻译，已缓存页面秒跳过不重复消耗 Token。
            </p>
          </div>

          <div class="acm-field">
            <label class="acm-label" for="aligned-copy-title">译本标题</label>
            <input
              id="aligned-copy-title"
              type="text"
              class="acm-input"
              bind:value={copyTitle}
              oninput={handleTitleInput}
              placeholder="输入新译本标题"
              required
            />
          </div>

          <div class="acm-field">
            <span class="acm-label" id="aligned-direction-label">翻译方向</span>
            <div class="acm-dir-group" role="group" aria-labelledby="aligned-direction-label">
              <button
                type="button"
                class="acm-dir-btn"
                class:is-active={direction === 'en-zh'}
                aria-pressed={direction === 'en-zh'}
                onclick={() => selectDirection('en-zh')}
              >
                <span class="dir-main">英 → 中</span>
                <span class="dir-sub">英文原著生成中文译本</span>
              </button>
              <button
                type="button"
                class="acm-dir-btn"
                class:is-active={direction === 'zh-en'}
                aria-pressed={direction === 'zh-en'}
                onclick={() => selectDirection('zh-en')}
              >
                <span class="dir-main">中 → 英</span>
                <span class="dir-sub">中文材料生成英文译本</span>
              </button>
            </div>
          </div>

          <div class="acm-field">
            <span class="acm-label">翻译模型服务商</span>
            <GlassSelect
              id="aligned-provider-select"
              class="acm-select"
              label="翻译模型服务商"
              title="翻译模型服务商"
              value={selectedProviderId}
              display={providerShort}
              icon="sparkles"
              variant="field"
              placement="down"
              options={providerOptions}
              onChange={(value) => (selectedProviderId = value)}
            />
          </div>

          {#if !hasUsableAi}
            <div class="acm-warn" role="status">
              <div class="acm-warn-text">
                还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可开始逐页对齐翻译。
              </div>
              <button type="button" class="acm-warn-btn" onclick={() => goSettings('ai')}>
                去设置
              </button>
            </div>
          {:else if budgetBlocked}
            <div class="acm-warn" role="status">
              <div class="acm-warn-text">{budgetMessage}</div>
              <button type="button" class="acm-warn-btn" onclick={() => goSettings('ai')}>
                去设置
              </button>
            </div>
          {/if}

          <footer class="acm-foot">
            <button type="button" class="acm-btn" onclick={handleSafeClose}>取消</button>
            <button
              type="submit"
              class="acm-btn is-primary"
              disabled={!hasUsableAi || budgetBlocked || !copyTitle.trim()}
            >
              <Icon name="translate" size={14} />
              <span>开始生成逐页对齐译本</span>
            </button>
          </footer>
        </form>
      {:else if phase === 'running'}
        <div class="acm-body" aria-live="polite">
          <div class="acm-progress-head">
            <span class="acm-progress-title">
              {#if progress}
                正在翻译第 {progress.currentPage} / {progress.totalPages} 页
              {:else}
                正在初始化逐页对齐任务…
              {/if}
            </span>
            <span class="acm-progress-pct">{progressPercent}%</span>
          </div>

          <div
            class="acm-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <div class="acm-bar-fill" style="width: {progressPercent}%"></div>
          </div>

          {#if progress?.message}
            <p class="acm-status-line">{progress.message}</p>
          {/if}

          <div class="acm-metrics">
            <div class="acm-metric">
              <span class="metric-label">已完成页</span>
              <strong class="metric-val">{progress?.completedPages ?? 0} / {progress?.totalPages ?? 0}</strong>
            </div>
            <div class="acm-metric is-accent">
              <span class="metric-label">已自动衔接跨页断句</span>
              <strong class="metric-val">{progress?.stitchedCount ?? 0} 处</strong>
            </div>
            <div class="acm-metric is-success">
              <span class="metric-label">缓存命中</span>
              <strong class="metric-val">{progress?.cachedPages ?? 0} 页</strong>
            </div>
            <div class="acm-metric" class:is-danger={(progress?.failedPages ?? 0) > 0}>
              <span class="metric-label">失败</span>
              <strong class="metric-val">{progress?.failedPages ?? 0} 页</strong>
            </div>
          </div>

          <p class="acm-pause-hint">
            每译完一页都会实时保存到本地书架；如文档较长，随时可暂停并先阅读已译页面，稍后在阅读器内一键断点续译。
          </p>

          <footer class="acm-foot">
            <button
              type="button"
              class="acm-btn is-warn"
              disabled={pausing}
              onclick={handlePause}
            >
              <Icon name="pause" size={13} />
              <span>{pausing ? '正在保存已完成页…' : '暂停并保存已完成页'}</span>
            </button>
          </footer>
        </div>
      {:else}
        {@const status = progress?.status ?? (runError ? 'error' : 'completed')}
        <div class="acm-body">
          <div
            class="acm-result-banner"
            class:is-done={status === 'completed' && (progress?.failedPages ?? 0) === 0}
            class:is-paused={status === 'paused' || (status === 'completed' && (progress?.failedPages ?? 0) > 0)}
            class:is-error={status === 'error'}
          >
            <div class="acm-result-head">
              <span class="acm-result-dot" aria-hidden="true">
                {#if status === 'completed' && (progress?.failedPages ?? 0) === 0}
                  <Icon name="check" size={15} />
                {:else if status === 'paused'}
                  <Icon name="pause" size={14} />
                {:else}
                  <Icon name="bell" size={15} />
                {/if}
              </span>
              <strong>
                {#if runError}
                  生成未能完成
                {:else if status === 'error'}
                  翻译因配置或服务错误已中止
                {:else if status === 'paused'}
                  已暂停并保存已完成页面
                {:else if (progress?.failedPages ?? 0) > 0}
                  逐页对齐译本已生成（部分页面待重试）
                {:else}
                  逐页对齐译本已生成完成
                {/if}
              </strong>
            </div>
            <p class="acm-result-msg">
              {#if runError}
                {runError}
              {:else if progress?.message}
                {progress.message}
              {:else}
                译本副本已保存到书架，原材料保持完整未做任何修改。
              {/if}
            </p>
          </div>

          {#if progress && progress.totalPages > 0 && !runError}
            <div class="acm-metrics">
              <div class="acm-metric">
                <span class="metric-label">已完成页</span>
                <strong class="metric-val">{progress.completedPages} / {progress.totalPages}</strong>
              </div>
              <div class="acm-metric is-accent">
                <span class="metric-label">跨页断句衔接</span>
                <strong class="metric-val">{progress.stitchedCount} 处</strong>
              </div>
              <div class="acm-metric is-success">
                <span class="metric-label">缓存命中</span>
                <strong class="metric-val">{progress.cachedPages} 页</strong>
              </div>
              <div class="acm-metric" class:is-danger={progress.failedPages > 0}>
                <span class="metric-label">失败</span>
                <strong class="metric-val">{progress.failedPages} 页</strong>
              </div>
            </div>
          {/if}

          <footer class="acm-foot">
            {#if runErrorNeedsSettings || status === 'error'}
              <button type="button" class="acm-btn" onclick={() => goSettings('ai')}>
                去设置
              </button>
            {/if}
            {#if !createdCopyId}
              <button type="button" class="acm-btn" onclick={() => (phase = 'form')}>
                返回调整
              </button>
            {/if}
            <button type="button" class="acm-btn" onclick={handleSafeClose}>
              {createdCopyId ? '稍后查看' : '关闭'}
            </button>
            {#if createdCopyId}
              <button type="button" class="acm-btn is-primary" onclick={handleOpenResult}>
                <Icon name="external" size={14} />
                <span>立即打开对齐译本</span>
              </button>
            {/if}
          </footer>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .acm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .acm-hit {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
    cursor: default;
  }

  .acm-dialog {
    position: relative;
    z-index: 1;
    width: min(540px, 100%);
    max-height: min(88dvh, 680px);
    overflow-y: auto;
    border-radius: 16px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    animation: acm-in 170ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes acm-in {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.97);
    }
  }

  .acm-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 20px 14px;
    border-bottom: 1px solid var(--rule);
  }

  .acm-head-title {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    min-width: 0;
  }

  .acm-badge-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .acm-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--ink);
  }

  .acm-sub {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 380px;
  }

  .acm-close {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: inline-grid;
    place-items: center;
    color: var(--ink-3);
    flex-shrink: 0;
  }

  .acm-close:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .acm-body {
    padding: 16px 20px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .acm-info-box {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 11px 13px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--green-700) 24%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12.5px;
    line-height: 1.55;
  }

  .acm-info-icon {
    display: inline-flex;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .acm-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .acm-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .acm-input {
    width: 100%;
    height: 38px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13.5px;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .acm-input:focus {
    outline: none;
    border-color: var(--green-700);
    background: var(--card);
  }

  .acm-dir-group {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .acm-dir-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .acm-dir-btn:hover {
    border-color: var(--rule-strong);
  }

  .acm-dir-btn.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 50%, var(--rule));
  }

  .dir-main {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
  }

  .acm-dir-btn.is-active .dir-main {
    color: var(--green-800);
  }

  .dir-sub {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .acm-warn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--brass) 45%, var(--rule));
    background: var(--brass-wash);
    color: var(--brass-ink);
    font-size: 12.5px;
    line-height: 1.5;
  }

  .acm-warn-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .acm-warn-btn {
    flex-shrink: 0;
    padding: 5px 11px;
    border-radius: 7px;
    border: 1px solid currentColor;
    background: var(--card);
    color: inherit;
    font-size: 12px;
    font-weight: 600;
  }

  .acm-progress-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }

  .acm-progress-title {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .acm-progress-pct {
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 700;
    color: var(--green-800);
  }

  .acm-bar {
    height: 9px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .acm-bar-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--green-700);
    transition: width 220ms ease;
  }

  .acm-status-line {
    font-size: 12.5px;
    color: var(--ink-2);
    line-height: 1.45;
  }

  .acm-metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .acm-metric {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .acm-metric.is-accent {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 35%, var(--rule));
  }

  .acm-metric.is-success {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 30%, var(--rule));
  }

  .acm-metric.is-danger {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
  }

  .metric-label {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .metric-val {
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .acm-metric.is-accent .metric-val {
    color: var(--brass-ink);
  }

  .acm-metric.is-success .metric-val {
    color: var(--success);
  }

  .acm-metric.is-danger .metric-val {
    color: var(--danger);
  }

  .acm-pause-hint {
    font-size: 12px;
    color: var(--ink-3);
    line-height: 1.5;
  }

  .acm-result-banner {
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .acm-result-banner.is-done {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 35%, var(--rule));
    color: var(--success);
  }

  .acm-result-banner.is-paused {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 40%, var(--rule));
    color: var(--brass-ink);
  }

  .acm-result-banner.is-error {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    color: var(--danger);
  }

  .acm-result-head {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 14px;
  }

  .acm-result-dot {
    display: inline-flex;
  }

  .acm-result-msg {
    font-size: 12.5px;
    color: var(--ink-2);
    line-height: 1.5;
  }

  .acm-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
  }

  .acm-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 14px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 600;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .acm-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .acm-btn.is-primary {
    background: var(--btn-bg);
    color: var(--btn-fg);
    border-color: transparent;
  }

  .acm-btn.is-primary:hover:not(:disabled) {
    background: var(--btn-hover-bg);
    color: var(--btn-fg);
    border-color: transparent;
  }

  .acm-btn.is-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
    border-color: color-mix(in srgb, var(--brass) 45%, var(--rule));
  }

  .acm-btn.is-warn:hover:not(:disabled) {
    background: var(--brass-soft);
    color: var(--brass-ink);
  }

  @media (max-width: 520px) {
    .acm-dir-group,
    .acm-metrics {
      grid-template-columns: 1fr;
    }

    .acm-sub {
      max-width: 240px;
    }
  }
</style>
