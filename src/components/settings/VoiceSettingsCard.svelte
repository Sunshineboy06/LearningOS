<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Icon from '../Icon.svelte';
  import {
    BUNDLED_PIPER_VOICE_AVAILABLE,
    PIPER_FEMALE_VOICE_ID,
    PIPER_GB_FEMALE_VOICE_ID,
    PIPER_MALE_VOICE_ID,
    getVoiceId,
    installLocalModel,
    isDesktopShell,
    listLocalModels,
    listVoices,
    onLocalModelsChanged,
    playVoicePreview,
    removeLocalModel,
    setVoiceId,
    speakWord,
    stopSpeaking,
    ttsSupported,
    type LocalModelPack,
    type LocalModelStatus,
    type ModelInstallProgress,
    type VoiceInfo
  } from '../../lib';

  interface VoiceOption {
    pack: LocalModelPack;
    voiceId: string;
    /** Student-facing title; technical model names live in the collapsed detail. */
    title: string;
    badge?: string;
    desc: string;
    detail: string;
  }

  const VOICE_OPTIONS: VoiceOption[] = [
    {
      pack: 'tts-std-female',
      voiceId: PIPER_FEMALE_VOICE_ID,
      title: '美式女声',
      badge: '推荐',
      desc: '清晰流畅，适合日常朗读与背单词（约 64 MB）',
      detail: 'LJSpeech Medium · 22 kHz · Public Domain'
    },
    {
      pack: 'tts-std-male',
      voiceId: PIPER_MALE_VOICE_ID,
      title: '美式男声',
      desc: '沉稳自然，适合偏好男声或长文听读（约 63 MB）',
      detail: 'Joe Medium · 22 kHz · CC0'
    },
    {
      pack: 'tts-std-gb-female',
      voiceId: PIPER_GB_FEMALE_VOICE_ID,
      title: '英式女声',
      badge: '英音',
      desc: '标准英式发音，适合四六级与雅思听力（约 63 MB）',
      detail: 'Cori Medium · 22 kHz · CC BY 4.0（NVIDIA Hi-Fi TTS）'
    }
  ];

  /** Only the US voices are bundled in Beta/dev builds; the British voice is always on demand. */
  const BUNDLED_PACKS = new Set<LocalModelPack>(['tts-std-female', 'tts-std-male']);
  const OFFLINE_VOICE_IDS = new Set(VOICE_OPTIONS.map((option) => option.voiceId));

  const desktop = isDesktopShell();
  const hasBrowserTts = ttsSupported();

  let packs = $state<LocalModelStatus[]>([]);
  let packsLoaded = $state(false);
  let voices = $state<VoiceInfo[]>([]);
  let loadingVoices = $state(hasBrowserTts);
  let currentVoiceId = $state<string | null>(getVoiceId());
  let previewing = $state<string | null>(null);
  let progress = $state<Partial<Record<LocalModelPack, ModelInstallProgress>>>({});
  let errors = $state<Partial<Record<LocalModelPack, string>>>({});
  let confirmRemove = $state<LocalModelPack | null>(null);
  let removing = $state<LocalModelPack | null>(null);
  let previewToken = 0;
  let destroyed = false;

  const controllers = new Map<LocalModelPack, AbortController>();
  let offModels: (() => void) | null = null;
  let offVoices: (() => void) | null = null;

  function isBundled(pack: LocalModelPack): boolean {
    return BUNDLED_PIPER_VOICE_AVAILABLE && BUNDLED_PACKS.has(pack);
  }

  function statusFor(pack: LocalModelPack): LocalModelStatus | undefined {
    return packs.find((item) => item.pack === pack);
  }

  function isInstalled(pack: LocalModelPack): boolean {
    if (isBundled(pack)) return true;
    return statusFor(pack)?.state === 'installed';
  }

  function isOfflineVoiceId(id: string | null | undefined): boolean {
    return Boolean(id && OFFLINE_VOICE_IDS.has(id));
  }

  function isVoiceAvailable(voiceId: string): boolean {
    const option = VOICE_OPTIONS.find((item) => item.voiceId === voiceId);
    return option ? isInstalled(option.pack) : false;
  }

  function availableOfflineOptions(): VoiceOption[] {
    return VOICE_OPTIONS.filter((option) => isInstalled(option.pack));
  }

  function normalizeVoicePreference(): void {
    const current = getVoiceId();
    if (current && isOfflineVoiceId(current) && !isVoiceAvailable(current)) {
      // The selected offline voice pack was removed: fall back to another installed offline
      // voice, or clear the offline preference so the system voice takes over.
      const fallback = availableOfflineOptions()[0]?.voiceId ?? null;
      setVoiceId(fallback);
      currentVoiceId = fallback;
      return;
    }
    if (!current) {
      // No saved preference: pick the bundled/installed offline voice so the synthesizer uses
      // the same voice the card marks as 「使用中」. With no offline pack, keep system voice.
      const fallback = availableOfflineOptions()[0]?.voiceId ?? null;
      if (fallback) setVoiceId(fallback);
      currentVoiceId = fallback;
      return;
    }
    currentVoiceId = current;
  }

  async function refreshPacks(): Promise<void> {
    try {
      const models = await listLocalModels();
      if (destroyed) return;
      packs = models;
    } catch {
      if (!destroyed) packs = [];
    } finally {
      if (!destroyed) packsLoaded = true;
    }
    if (!destroyed) normalizeVoicePreference();
  }

  function refreshVoices(): void {
    if (!hasBrowserTts) {
      loadingVoices = false;
      return;
    }
    void listVoices()
      .then((list) => {
        if (destroyed) return;
        voices = list;
        loadingVoices = false;
      })
      .catch(() => {
        if (!destroyed) loadingVoices = false;
      });
  }

  onMount(() => {
    refreshVoices();
    if (hasBrowserTts && typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
      offVoices = () => window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
    }
    void refreshPacks();
    try {
      offModels = onLocalModelsChanged(() => void refreshPacks());
    } catch {
      offModels = null;
    }
  });

  onDestroy(() => {
    destroyed = true;
    previewToken++;
    offModels?.();
    offModels = null;
    offVoices?.();
    offVoices = null;
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    if (previewing) stopSpeaking();
  });

  function mb(bytes: number): string {
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
    return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  }

  function pct(p: ModelInstallProgress): number {
    return p.totalBytes > 0 ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
  }

  async function togglePreview(option: VoiceOption): Promise<void> {
    if (previewing === option.voiceId) {
      stopSpeaking();
      previewToken++;
      previewing = null;
      return;
    }
    const token = ++previewToken;
    errors = { ...errors, [option.pack]: undefined };
    previewing = option.voiceId;
    try {
      const result = await playVoicePreview(option.voiceId);
      if (token !== previewToken || destroyed) return;
      previewing = null;
      if (result === 'error') {
        errors = { ...errors, [option.pack]: '试听失败，请稍后再试，或下载后直接朗读体验。' };
      }
    } catch {
      if (token !== previewToken || destroyed) return;
      previewing = null;
      errors = { ...errors, [option.pack]: '试听失败，请稍后再试，或下载后直接朗读体验。' };
    }
  }

  function useVoice(option: VoiceOption): void {
    if (previewing) {
      stopSpeaking();
      previewToken++;
      previewing = null;
    }
    confirmRemove = null;
    setVoiceId(option.voiceId);
    currentVoiceId = option.voiceId;
  }

  async function install(option: VoiceOption): Promise<void> {
    const pack = option.pack;
    if (controllers.has(pack) || !desktop) return;
    const controller = new AbortController();
    controllers.set(pack, controller);
    errors = { ...errors, [pack]: undefined };
    progress = { ...progress, [pack]: { pack, loadedBytes: 0, totalBytes: 0 } };
    try {
      await installLocalModel(pack, {
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) progress = { ...progress, [pack]: p };
        }
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        errors = {
          ...errors,
          [pack]: err instanceof Error && err.message ? err.message : '下载失败，请稍后再试。'
        };
      }
    } finally {
      controllers.delete(pack);
      progress = { ...progress, [pack]: undefined };
    }
    if (destroyed) return;
    // Refresh status and adopt the new voice when no offline voice is selected yet.
    await refreshPacks();
  }

  function cancel(pack: LocalModelPack): void {
    controllers.get(pack)?.abort();
  }

  async function remove(option: VoiceOption): Promise<void> {
    const pack = option.pack;
    if (confirmRemove !== pack) {
      confirmRemove = pack;
      return;
    }
    confirmRemove = null;
    removing = pack;
    errors = { ...errors, [pack]: undefined };
    try {
      await removeLocalModel(pack);
    } catch (err) {
      errors = {
        ...errors,
        [pack]: err instanceof Error && err.message ? err.message : '删除失败，请稍后再试。'
      };
    } finally {
      removing = null;
    }
    if (destroyed) return;
    await refreshPacks();
  }

  function onSystemVoiceChange(event: Event): void {
    if (previewing) {
      stopSpeaking();
      previewToken++;
      previewing = null;
    }
    const value = event.currentTarget instanceof HTMLSelectElement ? event.currentTarget.value : '';
    setVoiceId(value || null);
    currentVoiceId = value || null;
    confirmRemove = null;
  }

  let systemVoiceValue = $derived(
    currentVoiceId && voices.some((voice) => voice.id === currentVoiceId) ? currentVoiceId : ''
  );
  let anyOfflineAvailable = $derived(BUNDLED_PIPER_VOICE_AVAILABLE || VOICE_OPTIONS.some((option) => isInstalled(option.pack)));
  let usingOfflineVoice = $derived(
    Boolean(
      currentVoiceId &&
        VOICE_OPTIONS.some((option) => option.voiceId === currentVoiceId && isInstalled(option.pack))
    )
  );
  let systemPreviewBlockedByOffline = $derived(usingOfflineVoice && !systemVoiceValue);
  let systemPreviewDisabled = $derived(
    (loadingVoices && voices.length === 0 && !anyOfflineAvailable) || systemPreviewBlockedByOffline
  );

  function previewSystemVoice(): void {
    if (systemPreviewBlockedByOffline) return;
    if (previewing) {
      stopSpeaking();
      previewToken++;
      previewing = null;
    }
    speakWord('Reading makes a full person.');
  }
</script>

<section class="tile-card settings-card voice-card" aria-labelledby="voice-heading">
  <div class="section-head">
    <h2 id="voice-heading" class="section-title">朗读语音</h2>
    <p class="section-desc">
      {#if BUNDLED_PIPER_VOICE_AVAILABLE}
        Beta 测试版已内置美式女声与美式男声，可直接切换；阅读内容不会上传到网络。
      {:else}
        先点「试听」听 2 秒，喜欢再下载；也可直接用系统自带语音。离线语音只在本机合成，阅读内容不会上传到网络。
      {/if}
    </p>
  </div>

  <ul class="voice-list" aria-label="离线英语语音">
    {#each VOICE_OPTIONS as option (option.pack)}
      {@const installed = isInstalled(option.pack)}
      {@const current = installed && currentVoiceId === option.voiceId}
      {@const prog = progress[option.pack]}
      {@const status = statusFor(option.pack)}
      {@const err =
        errors[option.pack] ??
        (desktop && (status?.state === 'failed' || status?.state === 'unsupported') ? status.error : undefined)}
      <li class="voice-row" class:is-current={current}>
        <div class="voice-main">
          <div class="voice-title-row">
            <strong class="voice-title">{option.title}</strong>
            {#if option.badge}<em class="badge">{option.badge}</em>{/if}
            {#if current}<span class="current-pill">使用中</span>{/if}
          </div>
          <p class="voice-desc">{option.desc}</p>
          <details class="voice-detail">
            <summary>详情</summary>
            <p>{option.detail}</p>
          </details>
        </div>

        <div class="voice-actions">
          <button
            type="button"
            class="btn btn-sm"
            aria-pressed={previewing === option.voiceId}
            onclick={() => void togglePreview(option)}
          >
            <Icon name={previewing === option.voiceId ? 'stop' : 'volume'} size={15} />
            {previewing === option.voiceId ? '停止' : '试听'}
          </button>

          {#if installed}
            {#if !current}
              <button type="button" class="btn btn-sm btn-primary" onclick={() => useVoice(option)}>
                <Icon name="check" size={15} />使用
              </button>
            {/if}
            {#if !isBundled(option.pack)}
              {#if confirmRemove === option.pack}
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  disabled={removing === option.pack}
                  onclick={() => void remove(option)}
                >
                  {removing === option.pack ? '删除中…' : '确认删除'}
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  disabled={removing === option.pack}
                  onclick={() => (confirmRemove = null)}
                >
                  <Icon name="close" size={14} />不删了
                </button>
              {:else}
                <button type="button" class="btn btn-sm btn-ghost" onclick={() => (confirmRemove = option.pack)}>
                  删除
                </button>
              {/if}
            {/if}
          {:else if prog}
            <button type="button" class="btn btn-sm" onclick={() => cancel(option.pack)}>
              <Icon name="close" size={15} />取消
            </button>
          {:else if desktop}
            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={!packsLoaded || status?.state === 'unsupported'}
              onclick={() => void install(option)}
            >
              {status?.state === 'failed' ? '重新下载' : '下载'}
            </button>
          {/if}
        </div>

        {#if prog}
          <div class="voice-progress">
            <div
              class="bar"
              role="progressbar"
              aria-label={`${option.title}下载进度`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={pct(prog)}
            >
              <i style:width="{pct(prog)}%"></i>
            </div>
            <p class="prog-line">
              {prog.totalBytes > 0
                ? `${mb(prog.loadedBytes)} / ${mb(prog.totalBytes)} · ${pct(prog)}%`
                : '正在连接下载来源…'}
            </p>
          </div>
        {/if}

        {#if !desktop && !installed}
          <p class="browser-hint">下载离线语音包请使用桌面版；当前可直接使用下方系统语音</p>
        {/if}
        {#if err}<p class="err" role="alert">{err}</p>{/if}
      </li>
    {/each}
  </ul>

  <details class="system-voice">
    <summary>系统本机语音（备选）</summary>
    <div class="system-voice-body">
      {#if !hasBrowserTts}
        <p class="muted-note">当前浏览器不支持系统语音朗读。</p>
      {:else}
        <div class="voice-controls">
          <div class="voice-select-wrap">
            <label class="sr-only" for="system-voice-select">选择系统语音</label>
            <select
              id="system-voice-select"
              class="field-select"
              disabled={loadingVoices && voices.length === 0}
              value={systemVoiceValue}
              onchange={onSystemVoiceChange}
            >
              {#if !systemVoiceValue}
                <option value="" disabled>选择一个系统语音（不下载离线语音包时使用）</option>
              {/if}
              {#each voices as voice (voice.id)}
                <option value={voice.id}>
                  {voice.name} ({voice.lang}){voice.natural ? ' · 自然语音' : ''}
                </option>
              {/each}
            </select>
          </div>
          <button
            type="button"
            class="btn btn-accent"
            disabled={systemPreviewDisabled}
            title={systemPreviewBlockedByOffline ? '请先选择一个具体系统语音' : undefined}
            onclick={previewSystemVoice}
          >
            <Icon name="volume" size={16} /> 试听
          </button>
        </div>
        {#if systemPreviewBlockedByOffline}
          <p class="muted-note">当前正在使用离线语音；想试听系统语音，请先在上方选择一个具体系统语音。</p>
        {/if}
        {#if voices.length > 0}
          <p class="muted-note">可在上方下拉框切换系统自带语音（不会上传阅读内容）。</p>
        {:else if !loadingVoices}
          <p class="muted-note">
            当前系统没有可用的本机语音；{BUNDLED_PIPER_VOICE_AVAILABLE || anyOfflineAvailable
              ? '可使用已内置/已下载的离线英语语音。'
              : '可先下载离线英语语音。'}
          </p>
        {/if}
      {/if}
    </div>
  </details>
</section>

<style>
  .voice-card { padding: 22px 24px; display: flex; flex-direction: column; gap: 14px; }
  .section-title { margin: 0; font-family: var(--font-display); font-size: 18px; font-weight: 600; color: var(--ink); }
  .section-desc { margin: 4px 0 0; font-size: 13.5px; color: var(--ink-2); line-height: 1.55; }
  .voice-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .voice-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 10px 14px;
    border: 1px solid var(--rule);
    border-radius: 14px;
    padding: 14px 16px;
    background: var(--card);
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }
  .voice-row.is-current {
    border-color: color-mix(in srgb, var(--green-700) 36%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 34%, var(--card));
  }
  .voice-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .voice-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .voice-title { font-size: 15px; font-weight: 700; color: var(--ink); }
  .badge {
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    font-style: normal;
    font-weight: 600;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .current-pill {
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--green-800);
    background: color-mix(in srgb, var(--green-700) 12%, transparent);
  }
  .voice-desc { margin: 0; font-size: 12.8px; line-height: 1.55; color: var(--ink-2); }
  .voice-detail { margin-top: 2px; font-size: 12px; color: var(--ink-3); }
  .voice-detail summary { width: fit-content; cursor: pointer; color: var(--ink-3); }
  .voice-detail summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
  .voice-detail p { margin: 4px 0 0; line-height: 1.5; }
  .voice-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
  .voice-progress { grid-column: 1 / -1; }
  .bar { height: 4px; border-radius: 2px; overflow: hidden; margin-top: 2px; background: var(--rule); }
  .bar i { display: block; height: 100%; background: var(--accent); transition: width 0.3s ease; }
  .prog-line { margin: 6px 0 0; font-size: 12px; color: var(--ink-3); }
  .browser-hint {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 12.3px;
    line-height: 1.55;
    color: var(--ink-3);
  }
  .err { grid-column: 1 / -1; margin: 0; font-size: 12.5px; color: var(--danger, #b42318); line-height: 1.6; }
  .system-voice {
    border-top: 1px dashed var(--rule);
    padding-top: 12px;
    font-size: 13px;
    color: var(--ink-2);
  }
  .system-voice summary { width: fit-content; cursor: pointer; font-weight: 600; color: var(--ink-2); }
  .system-voice summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
  .system-voice-body { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
  .voice-controls { display: flex; gap: 8px; align-items: center; }
  .voice-select-wrap { flex: 1; min-width: 0; }
  .muted-note { margin: 0; font-size: 12.5px; color: var(--ink-2); line-height: 1.55; }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  @media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
  @media (max-width: 719px) {
    .voice-card { padding: 18px 16px; }
    .voice-row { grid-template-columns: 1fr; }
    .voice-actions { justify-content: flex-start; }
    .voice-controls { flex-direction: column; align-items: stretch; }
  }
</style>
