<script lang="ts">
  /**
   * 移动端设置页：
   * - 外观主题（浅色 / 深色 / 跟随系统），直接同步晴空令牌 dataset.theme 与状态栏样式；
   * - 触觉反馈三档（完整触感 / 仅关键节点 / 关闭），识别线性马达 vs 转子马达给出友好提示；
   * - 一键前端增量热更新（UpdateBanner，优先电脑伴侣内网通道）；
   * - 外置资源包占位卡（Joe 男声 / 口语评分 / 可选离线转写）与本机壳版本、活跃槽位信息。
   */
  import { onMount } from 'svelte';
  import {
    androidBridge,
    getMobileHapticLevel,
    setMobileHapticLevel,
    type ExternalPackId,
    type ExternalPackStatus,
    type MobileFormFactor,
    type MobileHapticLevel,
    type MobileShellInfo,
    type MobileThemeMode
  } from '../bridge';
  import { mobileToast } from '../theme/toast.svelte';
  import UpdateBanner from '../components/UpdateBanner.svelte';
  import MobileSegmentedTabs from '../components/MobileSegmentedTabs.svelte';
  import {
    READER_FONT_STEPS,
    READER_PAPER_OPTIONS,
    readerFontSizeLabel,
    readerFontStepIndex,
    readReaderFontSize,
    readReaderPaperTone,
    saveReaderFontSize,
    saveReaderPaperTone,
    type ReaderPaperTone
  } from '../components/reader/readerPrefs';

  interface Props {
    formFactor?: MobileFormFactor;
    onReplayOnboarding?: () => void;
  }

  let { formFactor = 'phone', onReplayOnboarding }: Props = $props();

  const isWide = $derived(formFactor !== 'phone');

  const THEME_KEY = 'lo.mobile.theme.v1';

  const THEME_OPTIONS: ReadonlyArray<{ value: MobileThemeMode; label: string }> = [
    { value: 'light', label: '浅色' },
    { value: 'dark', label: '深色' },
    { value: 'auto', label: '跟随系统' }
  ];

  const HAPTIC_OPTIONS: ReadonlyArray<{ value: MobileHapticLevel; label: string; desc: string }> = [
    { value: 'full', label: '完整触感', desc: '按钮、开关与流式输出微震全部开启。' },
    { value: 'key-only', label: '仅关键节点', desc: '仅主操作、开关与完成节点轻震。' },
    { value: 'off', label: '关闭', desc: '全程静默。' }
  ];

  const THEME_TABS = THEME_OPTIONS.map((opt) => ({ key: opt.value, label: opt.label }));
  const HAPTIC_TABS = HAPTIC_OPTIONS.map((opt) => ({ key: opt.value, label: opt.label }));

  const PACK_DEFS: ReadonlyArray<{
    id: ExternalPackId;
    name: string;
    file: string;
    sizeHint: string;
    short: string;
  }> = [
    {
      id: 'tts-joe',
      name: '扩展男声 Joe',
      file: 'en_US-joe-medium',
      sizeHint: '约 60 MB',
      short: '可切换的扩展男声，支持锁屏朗读'
    },
    {
      id: 'pronunciation-en',
      name: '音素级口语评分包',
      file: 'pronunciation-en',
      sizeHint: '约 73 MB',
      short: '本机离线口语评分，未安装时由电脑代评'
    },
    {
      id: 'sensevoice-small-int8',
      name: '可选离线实时转写包',
      file: 'sensevoice-small-int8',
      sizeHint: '约 220 MB',
      short: '装好后可离线本地转写，电脑不在线也能出字'
    }
  ];

  function readThemeOption(): MobileThemeMode {
    try {
      const raw = localStorage.getItem(THEME_KEY);
      if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
    } catch {
      // ignore
    }
    return 'auto';
  }

  let theme = $state<MobileThemeMode>(readThemeOption());
  let resolvedTheme = $state<'light' | 'dark'>('light');
  let hapticLevel = $state<MobileHapticLevel>(getMobileHapticLevel());
  let readerPaper = $state<ReaderPaperTone>(readReaderPaperTone());
  let readerFontSize = $state<number>(readReaderFontSize());
  let shellInfo = $state<MobileShellInfo | null>(null);
  let packs = $state<ExternalPackStatus[]>([]);
  let packsBusy = $state(false);
  let rollbackBusy = $state(false);
  let aiBaseUrl = $state('');
  let aiApiKey = $state('');
  let aiModel = $state('');
  let aiConfigured = $state(false);
  let aiBusy = $state(false);
  let aiMessage = $state('');

  const themeIndex = $derived(Math.max(0, THEME_OPTIONS.findIndex((o) => o.value === theme)));
  const hapticDesc = $derived(HAPTIC_OPTIONS.find((o) => o.value === hapticLevel)?.desc ?? '');
  const hasLinearMotor = $derived(shellInfo?.hasLinearMotor !== false);
  const readerFontIndex = $derived(readerFontStepIndex(readerFontSize));
  const readerFontLabel = $derived(readerFontSizeLabel(readerFontSize));
  const readerFontCanDec = $derived(readerFontIndex > 0);
  const readerFontCanInc = $derived(readerFontIndex < READER_FONT_STEPS.length - 1);

  function resolveTheme(mode: MobileThemeMode): 'light' | 'dark' {
    if (mode !== 'auto') return mode;
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
    } catch {
      // ignore
    }
    return 'light';
  }

  function applyTheme(mode: MobileThemeMode, withHaptic: boolean) {
    const resolved = resolveTheme(mode);
    resolvedTheme = resolved;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = resolved;
    }
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // ignore
    }
    androidBridge.setStatusBar(resolved, '');
    // 通知根组件同步 resolvedTheme（今天页天空背景、深浅色状态栏与主题记忆）。
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lo:mobile-theme', { detail: mode }));
    }
    if (withHaptic) androidBridge.haptic('selection');
  }

  function selectTheme(next: MobileThemeMode) {
    if (next === theme) return;
    theme = next;
    applyTheme(next, true);
    mobileToast.info(
      next === 'auto' ? '外观：跟随系统深浅色' : next === 'dark' ? '已切换为深色夜幕' : '已切换为浅色晴空'
    );
  }

  function selectHaptic(next: MobileHapticLevel) {
    if (next === hapticLevel) return;
    androidBridge.haptic('toggle');
    hapticLevel = next;
    setMobileHapticLevel(next);
    if (next === 'off') mobileToast.info('触觉反馈已关闭');
    else if (next === 'key-only') mobileToast.info('触觉反馈：仅关键节点');
    else mobileToast.info('触觉反馈：完整触感');
  }

  function stepReaderFont(delta: number) {
    const next = READER_FONT_STEPS[readerFontIndex + delta];
    if (next === undefined) return;
    readerFontSize = next;
    saveReaderFontSize(next);
    androidBridge.haptic('selection');
  }

  function selectReaderPaper(next: ReaderPaperTone) {
    if (next === readerPaper) return;
    readerPaper = next;
    saveReaderPaperTone(next);
    androidBridge.haptic('selection');
  }

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function slotLabel(slot: MobileShellInfo['activeSlot'] | undefined): string {
    if (slot === 'slot-a') return '热更槽位 A（slot-a）';
    if (slot === 'slot-b') return '热更槽位 B（slot-b）';
    return '内置安装包（builtin）';
  }

  function slotCode(slot: MobileShellInfo['activeSlot'] | undefined): string {
    if (slot === 'slot-a' || slot === 'slot-b') return slot;
    return 'builtin';
  }

  async function refreshShellInfo(): Promise<void> {
    try {
      shellInfo = await androidBridge.getShellInfo();
    } catch {
      // 保持现有信息，等待下次刷新
    }
  }

  async function rollbackBuiltin(): Promise<void> {
    if (rollbackBusy) return;
    androidBridge.haptic('snap');
    rollbackBusy = true;
    try {
      await androidBridge.rollbackToBuiltinBundle();
      mobileToast.info('已请求回退内置安全版', '应用将重启并恢复内置前端版本');
      await refreshShellInfo();
    } catch (err) {
      mobileToast.error('回退失败', err instanceof Error ? err.message : '请重新打开 App 重试');
    } finally {
      rollbackBusy = false;
    }
  }

  function packOf(id: ExternalPackId): ExternalPackStatus | undefined {
    return packs.find((p) => p.id === id);
  }

  async function refreshPacks(notify = false) {
    packsBusy = true;
    try {
      packs = await androidBridge.listExternalPacks();
      if (notify) mobileToast.info('扩展包状态已刷新');
    } catch (err) {
      if (notify) {
        mobileToast.error('读取扩展包失败', err instanceof Error ? err.message : '请稍后重试');
      }
    } finally {
      packsBusy = false;
    }
  }

  function showPackHint(name: string) {
    androidBridge.haptic('tap');
    mobileToast.info(`${name} 获取方式`, '连接电脑后可从「同步」页获取，这里显示本机是否已安装');
  }

  async function loadAiConfig(): Promise<void> {
    try {
      const lib = (await import('../../lib')) as unknown as {
        getAiSettings?: () => unknown;
        aiConfigured?: () => boolean;
      };
      const getter = lib.getAiSettings;
      if (typeof getter !== 'function') return;
      const raw = getter();
      if (raw && typeof raw === 'object') {
        const rec = raw as Record<string, unknown>;
        aiBaseUrl = typeof rec.baseUrl === 'string' ? rec.baseUrl : '';
        aiApiKey = typeof rec.apiKey === 'string' ? rec.apiKey : '';
        aiModel = typeof rec.model === 'string' ? rec.model : '';
      }
      const checker = lib.aiConfigured;
      aiConfigured =
        typeof checker === 'function' ? Boolean(checker()) : Boolean(aiApiKey.trim());
    } catch {
      // 读取失败时保持未配置指引
    }
  }

  async function saveAiConfig(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (aiBusy) return;
    androidBridge.haptic('tap');
    const baseUrl = aiBaseUrl.trim();
    const apiKey = aiApiKey.trim();
    const model = aiModel.trim();
    let problem = '';
    if (!baseUrl) problem = '请填写 AI 接口地址';
    else {
      try {
        const parsed = new URL(baseUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          problem = '接口地址需以 http:// 或 https:// 开头';
        }
      } catch {
        problem = '接口地址格式无效';
      }
    }
    if (!problem && !model) problem = '请填写模型名称';
    if (!problem && !apiKey) problem = '请填写 API Key';
    if (problem) {
      aiMessage = problem;
      mobileToast.error('无法保存 AI 接口', problem);
      return;
    }
    aiBusy = true;
    aiMessage = '';
    try {
      const lib = (await import('../../lib')) as unknown as {
        setAiSettings?: (settings: { baseUrl: string; apiKey: string; model: string } | null) => void;
      };
      if (typeof lib.setAiSettings !== 'function') throw new Error('当前环境不支持保存 AI 配置');
      lib.setAiSettings({ baseUrl, apiKey, model });
      aiBaseUrl = baseUrl;
      aiApiKey = apiKey;
      aiModel = model;
      aiConfigured = true;
      aiMessage = '已保存。电脑在线时优先用电脑 AI，离线时自动改用这里的接口。';
      mobileToast.success('AI 接口已保存');
    } catch (err) {
      const message = err instanceof Error ? err.message : '保存失败，请稍后重试';
      aiMessage = message;
      mobileToast.error('保存失败', message);
    } finally {
      aiBusy = false;
    }
  }

  async function clearAiConfig(): Promise<void> {
    if (aiBusy) return;
    androidBridge.haptic('selection');
    aiBusy = true;
    aiMessage = '';
    try {
      const lib = (await import('../../lib')) as unknown as {
        setAiSettings?: (settings: null) => void;
      };
      if (typeof lib.setAiSettings !== 'function') throw new Error('当前环境不支持保存 AI 配置');
      lib.setAiSettings(null);
      aiBaseUrl = '';
      aiApiKey = '';
      aiModel = '';
      aiConfigured = false;
      aiMessage = '已清除本机 AI 接口配置。';
      mobileToast.info('AI 接口配置已清除');
    } catch (err) {
      const message = err instanceof Error ? err.message : '清除失败，请稍后重试';
      aiMessage = message;
      mobileToast.error('清除失败', message);
    } finally {
      aiBusy = false;
    }
  }

  onMount(() => {
    applyTheme(theme, false);
    let media: MediaQueryList | null = null;
    const onMediaChange = () => {
      if (theme === 'auto') applyTheme('auto', false);
    };
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        media = window.matchMedia('(prefers-color-scheme: dark)');
        media.addEventListener?.('change', onMediaChange);
      }
    } catch {
      media = null;
    }
    void androidBridge
      .getShellInfo()
      .then((info) => {
        shellInfo = info;
      })
      .catch(() => {});
    void refreshPacks();
    void loadAiConfig();
    return () => {
      try {
        media?.removeEventListener?.('change', onMediaChange);
      } catch {
        // ignore
      }
    };
  });
</script>

{#snippet shellBody()}
  <dl class="m-info-list">
    <div class="m-info-row">
      <dt>原生壳版本</dt>
      <dd>
        {#if shellInfo}
          {shellInfo.shellVersion}（versionCode {shellInfo.shellVersionCode}）
        {:else}
          读取中…
        {/if}
      </dd>
    </div>
    <div class="m-info-row">
      <dt>前端热更版本</dt>
      <dd>{shellInfo?.bundleVersion ?? '读取中…'}</dd>
    </div>
    <div class="m-info-row">
      <dt>活跃槽位</dt>
      <dd>{slotLabel(shellInfo?.activeSlot)}</dd>
    </div>
    <div class="m-info-row">
      <dt>系统与马达</dt>
      <dd>
        {#if shellInfo}
          Android SDK {shellInfo.sdkInt} · {hasLinearMotor ? '线性马达' : '转子马达'}
        {:else}
          读取中…
        {/if}
      </dd>
    </div>
  </dl>
  <div class="m-shell-actions">
    <button
      type="button"
      class="m-quiet-action m-pressable"
      disabled={
        rollbackBusy || !shellInfo?.isNativeAndroid || shellInfo?.activeSlot === 'builtin'
      }
      onclick={rollbackBuiltin}
    >
      {rollbackBusy ? '正在回退…' : '一键回退内置安全版'}
    </button>
    <p class="m-card-note">
      {#if shellInfo?.isNativeAndroid && shellInfo?.activeSlot === 'builtin'}
        当前已运行在内置安全版。
      {:else}
        仅在热更异常时使用。
      {/if}
    </p>
  </div>
  {#if shellInfo && !shellInfo.isNativeAndroid}
    <p class="m-card-note">当前运行在浏览器预览态，热更新、触觉马达与外置包读写仅在安卓原生壳内生效。</p>
  {/if}
{/snippet}

<section class="m-settings m-page" data-form-factor={formFactor} aria-label="移动端设置">
  <div class="m-settings-wrap">
    <header class="m-settings-head">
      <h2 class="m-settings-title">设置</h2>
    </header>

    <div class="m-settings-grid">
      <section class="m-card m-settings-card m-settings-theme" aria-labelledby="m-theme-title">
        <div class="m-card-head">
          <div>
            <h3 id="m-theme-title" class="m-card-title">外观主题</h3>
            <p class="m-card-sub">当前生效：{resolvedTheme === 'dark' ? '静谧深色' : '晴空浅色'}</p>
          </div>
          <span class="m-card-chip">{THEME_OPTIONS[themeIndex]?.label ?? '跟随系统'}</span>
        </div>
        <MobileSegmentedTabs
          items={THEME_TABS}
          value={theme}
          ariaLabel="外观主题"
          role="group"
          onSelect={(key) => selectTheme(key as MobileThemeMode)}
        />
      </section>

      <section
        class="m-card m-settings-card m-settings-reading"
        aria-labelledby="m-reading-title"
        data-settings-reading
      >
        <div class="m-card-head">
          <div>
            <h3 id="m-reading-title" class="m-card-title">阅读偏好</h3>
            <p class="m-card-sub">正文与课件的字号、纸张底色</p>
          </div>
          <span class="m-card-chip">{readerFontLabel} · {readerFontSize}px</span>
        </div>
        <div class="m-reading-row">
          <span class="m-reading-label">字号</span>
          <div class="m-reading-stepper" role="group" aria-label="字号调节">
            <button
              type="button"
              class="m-mini-btn m-pressable"
              data-reader-font="dec"
              aria-label="缩小字号"
              disabled={!readerFontCanDec}
              onclick={() => stepReaderFont(-1)}
            >
              A-
            </button>
            <span class="m-reading-font-value" data-reader-font-value
              >{readerFontLabel} · {readerFontSize}px</span
            >
            <button
              type="button"
              class="m-mini-btn m-pressable"
              data-reader-font="inc"
              aria-label="放大字号"
              disabled={!readerFontCanInc}
              onclick={() => stepReaderFont(1)}
            >
              A+
            </button>
          </div>
        </div>
        <div class="m-reading-row">
          <span class="m-reading-label">纸张底色</span>
          <div class="m-paper-options" role="group" aria-label="纸张底色">
            {#each READER_PAPER_OPTIONS as opt (opt.value)}
              <button
                type="button"
                class="m-paper-option m-pressable"
                class:is-active={readerPaper === opt.value}
                data-reader-paper={opt.value}
                aria-label={opt.ariaLabel}
                aria-pressed={readerPaper === opt.value}
                onclick={() => selectReaderPaper(opt.value)}
              >
                <span class="m-paper-swatch is-{opt.value}" aria-hidden="true"></span>
                <span>{opt.label}</span>
              </button>
            {/each}
          </div>
        </div>
      </section>

      <section class="m-card m-settings-card m-settings-haptic" aria-labelledby="m-haptic-title">
        <div class="m-card-head">
          <div>
            <h3 id="m-haptic-title" class="m-card-title">触觉反馈</h3>
            <p class="m-card-sub">切后台自动静默</p>
          </div>
          <span class="m-card-chip" class:is-warn={!hasLinearMotor}>
            {hasLinearMotor ? '线性马达' : '转子马达'}
          </span>
        </div>
        <MobileSegmentedTabs
          items={HAPTIC_TABS}
          value={hapticLevel}
          ariaLabel="触觉反馈档位"
          role="group"
          onSelect={(key) => selectHaptic(key as MobileHapticLevel)}
        />
        <p class="m-card-note">
          {hapticDesc}
          {#if hasLinearMotor}支持流式微震。{:else}当前设备为转子马达，流式微震已自动静默。{/if}
        </p>
      </section>

      <section class="m-card m-settings-card is-quiet m-settings-guide" aria-labelledby="m-guide-title">
        <div class="m-card-head">
          <div>
            <h3 id="m-guide-title" class="m-card-title">新手引导</h3>
            <p class="m-card-sub">重新查看新版安卓功能与使用说明，不影响任何数据</p>
          </div>
          <button
            type="button"
            class="m-mini-btn m-pressable"
            data-action="replay-onboarding"
            onclick={() => {
              androidBridge.haptic('selection');
              onReplayOnboarding?.();
            }}
          >
            查看引导
          </button>
        </div>
      </section>

      <div class="m-update-slot">
        <UpdateBanner {formFactor} autoCheck />
      </div>

      <details
        class="m-card m-settings-card is-quiet m-settings-advanced"
        data-settings-advanced
      >
        <summary class="m-advanced-summary">
          <span class="m-advanced-copy">
            <span class="m-advanced-title">高级设置</span>
            <span class="m-card-sub">AI 接口、离线资源包与版本信息，一般不用改</span>
          </span>
          <span class="m-advanced-state" aria-hidden="true"></span>
        </summary>
        <div class="m-advanced-body">
          <section
            class="m-settings-subcard m-settings-ai"
            aria-labelledby="m-ai-title"
            data-settings-ai
          >
            <div class="m-card-head">
              <div>
                <h3 id="m-ai-title" class="m-card-title">AI 接口（电脑伴侣优先）</h3>
                <p class="m-card-sub">
                  已连接电脑伴侣时自动用电脑 AI，不用填这里；电脑不在线时才用下面的接口。
                </p>
              </div>
              <span class="m-card-chip" class:is-warn={!aiConfigured} data-ai-status>
                {aiConfigured ? '已配置' : '未配置'}
              </span>
            </div>
            <form class="m-ai-form" onsubmit={saveAiConfig}>
              <label class="m-field">
                <span>接口地址</span>
                <input
                  type="url"
                  data-ai-base-url
                  autocomplete="off"
                  spellcheck="false"
                  placeholder="例如 https://api.deepseek.com/v1"
                  bind:value={aiBaseUrl}
                />
              </label>
              <div class="m-ai-row">
                <label class="m-field">
                  <span>API Key</span>
                  <input
                    type="password"
                    data-ai-api-key
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="sk-…"
                    bind:value={aiApiKey}
                  />
                </label>
                <label class="m-field">
                  <span>模型</span>
                  <input
                    type="text"
                    data-ai-model
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="例如 deepseek-chat"
                    bind:value={aiModel}
                  />
                </label>
              </div>
              <div class="m-ai-actions">
                <button
                  type="submit"
                  class="m-mini-btn m-pressable"
                  data-ai-save
                  disabled={aiBusy}
                >
                  {aiBusy ? '保存中…' : '保存 API 配置'}
                </button>
                {#if aiConfigured}
                  <button
                    type="button"
                    class="m-quiet-action m-pressable"
                    data-ai-clear
                    disabled={aiBusy}
                    onclick={() => void clearAiConfig()}
                  >
                    清除配置
                  </button>
                {/if}
              </div>
              {#if aiMessage}
                <p class="m-card-note" role="status" data-ai-message>{aiMessage}</p>
              {/if}
            </form>
            <p class="m-card-note">
              接口地址需以 https:// 或 http:// 开头，API Key 只保存在本机。
            </p>
          </section>

          <section class="m-settings-subcard m-settings-packs" aria-labelledby="m-packs-title">
            <div class="m-card-head">
              <div>
                <h3 id="m-packs-title" class="m-card-title">外置资源包</h3>
                <p class="m-card-sub">离线听说与口语评分用，连接电脑后可从「同步」页获取</p>
              </div>
              <button
                type="button"
                class="m-mini-btn m-pressable"
                disabled={packsBusy}
                onclick={() => {
                  androidBridge.haptic('selection');
                  void refreshPacks(true);
                }}
              >
                {packsBusy ? '扫描中…' : '刷新状态'}
              </button>
            </div>
            <ul class="m-pack-list">
              {#each PACK_DEFS as def (def.id)}
                {@const status = packOf(def.id)}
                <li
                  class="m-pack-row"
                  data-pack-id={def.id}
                  data-installed={status?.installed ? 'true' : 'false'}
                >
                  <div class="m-pack-main">
                    <div class="m-pack-title-line">
                      <strong class="m-pack-name">{def.name}</strong>
                      <span class="m-pack-status" class:is-installed={status?.installed}>
                        {status?.installed ? `已安装 · ${formatBytes(status.bytes)}` : '未安装'}
                      </span>
                    </div>
                    <span class="m-pack-meta">
                      {def.file} · {def.sizeHint}{status?.version ? ` · v${status.version}` : ''} · {def.short}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="m-mini-btn m-pressable"
                    onclick={() => showPackHint(def.name)}
                  >
                    获取方式
                  </button>
                </li>
              {/each}
            </ul>
          </section>

          <section
            class="m-settings-subcard m-settings-shell"
            aria-labelledby="m-shell-title"
            data-active-slot={slotCode(shellInfo?.activeSlot)}
          >
            {#if isWide}
              <div class="m-card-head">
                <h3 id="m-shell-title" class="m-card-title">本机壳与槽位</h3>
                <span class="m-card-chip is-quiet">
                  {shellInfo?.isNativeAndroid ? '安卓原生壳' : '浏览器预览态'}
                </span>
              </div>
              {@render shellBody()}
            {:else}
              <details class="m-shell-details">
                <summary class="m-shell-summary">
                  <span id="m-shell-title" class="m-card-title">本机壳与槽位</span>
                  <span class="m-card-chip is-quiet">
                    {shellInfo?.isNativeAndroid ? '安卓原生壳' : '浏览器预览态'}
                  </span>
                </summary>
                {@render shellBody()}
              </details>
            {/if}
          </section>
        </div>
      </details>
    </div>
  </div>
</section>

<style>
  .m-settings-wrap {
    width: 100%;
    max-width: 980px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
  }

  .m-settings-head {
    padding: var(--m-space-2) 0 0;
  }

  .m-settings-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--m-ink);
  }

  .m-settings-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--m-space-4);
    align-items: start;
  }

  .m-update-slot {
    min-width: 0;
    display: flex;
  }

  .m-update-slot > :global(*) {
    flex: 1;
    min-width: 0;
  }

  .m-shell-details {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-shell-summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 44px;
    cursor: pointer;
  }

  .m-shell-summary::-webkit-details-marker {
    display: none;
  }

  .m-shell-summary::after {
    content: '＋';
    flex-shrink: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-shell-details[open] .m-shell-summary::after {
    content: '－';
  }

  .m-settings-card {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
  }

  .m-settings-card.is-quiet {
    background: var(--m-surface-soft);
    box-shadow: none;
  }

  .m-settings-card.is-quiet .m-card-title {
    color: var(--m-ink-2);
    font-weight: 500;
  }

  .m-settings-advanced {
    min-width: 0;
  }

  .m-advanced-summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 48px;
    cursor: pointer;
  }

  .m-advanced-summary::-webkit-details-marker {
    display: none;
  }

  .m-advanced-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .m-advanced-title {
    font-size: var(--m-type-body);
    font-weight: 500;
    color: var(--m-ink-2);
  }

  .m-advanced-state {
    flex-shrink: 0;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.2;
  }

  .m-advanced-state::after {
    content: '展开';
  }

  .m-settings-advanced[open] .m-advanced-state::after {
    content: '收起';
  }

  .m-advanced-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--m-space-4);
    min-width: 0;
  }

  .m-settings-subcard {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    min-width: 0;
    padding-top: var(--m-space-4);
    border-top: var(--m-hairline) solid var(--m-divider);
  }

  .m-settings-subcard .m-card-title {
    color: var(--m-ink);
    font-weight: 600;
  }

  .m-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-card-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-card-sub {
    margin: 0 0 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.4;
  }

  .m-card-chip {
    flex-shrink: 0;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-card-chip.is-warn {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-card-chip.is-quiet {
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
  }

  .m-ai-form {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-ai-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: var(--m-space-2);
  }

  .m-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .m-field input {
    min-height: var(--m-touch-min);
    padding: 0 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font-size: var(--m-type-body);
    outline: none;
    transition: border-color 180ms ease, background-color 180ms ease;
  }

  .m-field input:focus {
    border-color: var(--m-accent);
    background: var(--m-surface);
  }

  .m-ai-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-reading-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-reading-label {
    flex-shrink: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .m-reading-stepper {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .m-reading-font-value {
    min-width: 88px;
    text-align: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    font-variant-numeric: tabular-nums;
  }

  .m-paper-options {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .m-paper-option {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      border-color 180ms ease,
      color 180ms ease;
  }

  .m-paper-option.is-active {
    border-color: var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-weight: 600;
  }

  .m-paper-swatch {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--m-ink-3) 35%, transparent);
    flex-shrink: 0;
  }

  .m-paper-swatch.is-sky { background: #edf3f9; }
  .m-paper-swatch.is-sepia { background: #f2e8d2; }
  .m-paper-swatch.is-night { background: #141c26; }

  .m-card-note {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-mini-btn {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    border: none;
    background: var(--m-btn-soft-bg);
    color: var(--m-btn-soft-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      transform var(--m-dur-snappy) var(--m-ease-snappy),
      background-color 180ms ease,
      opacity 180ms ease;
  }

  .m-mini-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .m-mini-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-shell-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-quiet-action {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 8px;
    border: none;
    border-radius: var(--m-radius-control);
    background: transparent;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
    transition: background-color 180ms ease, opacity 180ms ease;
  }

  .m-quiet-action:hover:not(:disabled) {
    background: var(--m-surface-muted);
  }

  .m-quiet-action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .m-pack-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .m-pack-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
    padding: 8px 0;
    border-top: 1px solid var(--m-divider);
  }

  .m-pack-row:first-child {
    border-top: none;
  }

  .m-pack-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .m-pack-title-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-pack-name {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-pack-status {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-pack-status.is-installed {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-pack-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-info-list {
    margin: 0;
    display: flex;
    flex-direction: column;
  }

  .m-info-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
    padding: 4px 0;
    border-bottom: 1px solid var(--m-rule-soft);
  }

  .m-info-row:first-child {
    padding-top: 0;
  }

  .m-info-row:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .m-info-row dt {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    flex-shrink: 0;
  }

  .m-info-row dd {
    margin: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    text-align: right;
    word-break: break-all;
  }

  @media (min-width: 600px) {
    .m-settings-grid {
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
      column-gap: var(--m-pane-gap);
      grid-template-areas:
        'theme reading'
        'haptic guide'
        'update update'
        'advanced advanced';
    }

    .m-settings-theme {
      grid-area: theme;
    }

    .m-settings-reading {
      grid-area: reading;
    }

    .m-settings-haptic {
      grid-area: haptic;
    }

    .m-settings-guide {
      grid-area: guide;
    }

    .m-update-slot {
      grid-area: update;
      align-items: start;
    }

    .m-settings-advanced {
      grid-area: advanced;
    }

    .m-advanced-body {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      grid-template-areas:
        'ai packs'
        'shell shell';
    }

    .m-settings-ai {
      grid-area: ai;
    }

    .m-settings-packs {
      grid-area: packs;
    }

    .m-settings-shell {
      grid-area: shell;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-mini-btn:active:not(:disabled) {
      transform: none;
    }
  }
</style>
