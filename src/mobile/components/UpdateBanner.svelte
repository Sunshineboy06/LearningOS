<script lang="ts">
  /**
   * 移动端前端增量热更新卡片/横幅（双槽位 Ed25519 差分热更）：
   * - 优先走电脑伴侣局域网/内网通道（/api/v1/companion/android-bundle/*），并可切换公网通道；
   * - 展示差异文件数与 KB 大小、一键增量下载校验、重启生效与异常回退兜底；
   * - 全交互接入 androidBridge.haptic 与 Sonner 风格轻提示。
   */
  import { onMount } from 'svelte';
  import {
    androidBridge,
    type HotUpdateApplyResult,
    type HotUpdateCheckResult,
    type MobileFormFactor,
    type MobileShellInfo
  } from '../bridge';
  import { mobileToast } from '../theme/toast.svelte';
  import { getCompanionConfig } from '../../lib';
  import type { CompanionClientConfig } from '../../lib';
  import { DEFAULT_UPDATE_MANIFEST_URL } from './mobileUpdate';

  const DEFAULT_PUBLIC_MANIFEST_URL = DEFAULT_UPDATE_MANIFEST_URL;

  interface Props {
    formFactor?: MobileFormFactor;
    /** 是否在挂载后自动检查一次更新（默认 false，由用户点击「检查更新」触发） */
    autoCheck?: boolean;
    /** 公网热更清单地址（以 manifest.json 结尾） */
    publicManifestUrl?: string;
    /** 电脑伴侣内网地址（如 http://192.168.1.8:5202），留空时自动读取已配对配置 */
    companionBaseUrl?: string | null;
    /** 有无可用更新或待重启状态变化时回调（用于导航红点等） */
    onHasUpdateChange?: (hasUpdate: boolean) => void;
  }

  let {
    formFactor = 'phone',
    autoCheck = false,
    publicManifestUrl = DEFAULT_PUBLIC_MANIFEST_URL,
    companionBaseUrl = null,
    onHasUpdateChange
  }: Props = $props();

  type UpdatePhase = 'idle' | 'checking' | 'uptodate' | 'available' | 'applying' | 'ready' | 'error';
  type UpdateChannel = 'companion' | 'public';

  let phase = $state<UpdatePhase>('idle');
  let channel = $state<UpdateChannel>('public');
  let checkResult = $state<HotUpdateCheckResult | null>(null);
  let applyResult = $state<HotUpdateApplyResult | null>(null);
  let errorText = $state('');
  let shellInfo = $state<MobileShellInfo | null>(null);
  let companionConfig = $state<CompanionClientConfig | null>(null);
  let restarting = $state(false);

  function readCompanionConfig(): CompanionClientConfig | null {
    try {
      return typeof getCompanionConfig === 'function' ? getCompanionConfig() : null;
    } catch {
      return null;
    }
  }

  const companionBase = $derived(
    (
      companionBaseUrl ||
      companionConfig?.activeEndpoint?.url ||
      companionConfig?.endpoints?.[0]?.url ||
      ''
    ).replace(/\/+$/, '')
  );

  const hasCompanionChannel = $derived(Boolean(companionBase));

  const busy = $derived(phase === 'checking' || phase === 'applying');

  const phaseLabel = $derived(
    phase === 'checking'
      ? '检查中…'
      : phase === 'available'
        ? '发现新版本'
        : phase === 'applying'
          ? '下载校验中…'
          : phase === 'ready'
            ? '待重启生效'
            : phase === 'uptodate'
              ? '已是最新'
              : phase === 'error'
                ? '更新异常'
                : '未检查'
  );

  const activeEndpoints = $derived.by(() => {
    if (channel === 'companion' && companionBase) {
      const base = companionBase;
      return {
        manifestUrl: `${base}/api/v1/companion/android-bundle/manifest.json`,
        filesBaseUrl: `${base}/api/v1/companion/android-bundle/files/`
      };
    }
    const clean = publicManifestUrl.trim().replace(/\/+$/, '');
    const dir = clean.replace(/\/[^/]+$/, '/');
    return {
      manifestUrl: clean,
      filesBaseUrl: `${dir}files/`
    };
  });

  const requestHeaders: Record<string, string> = $derived.by((): Record<string, string> => {
    if (channel !== 'companion' || !companionConfig) return {};
    return {
      Authorization: `Bearer ${companionConfig.deviceToken}`,
      'X-LO-Device-Id': companionConfig.deviceId
    };
  });

  function errText(err: unknown, fallback: string): string {
    return err instanceof Error && err.message ? err.message : fallback;
  }

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function notify(hasUpdate: boolean) {
    onHasUpdateChange?.(hasUpdate);
  }

  function switchChannel(next: UpdateChannel) {
    if (next === channel) return;
    if (next === 'companion' && !hasCompanionChannel) {
      mobileToast.warning('尚未配对电脑伴侣', '请先在「同步」页配对电脑后再使用内网通道');
      return;
    }
    androidBridge.haptic('selection');
    channel = next;
    phase = 'idle';
    checkResult = null;
    applyResult = null;
    errorText = '';
    restarting = false;
    notify(false);
  }

  async function runCheck() {
    if (busy) return;
    androidBridge.haptic('tap');
    phase = 'checking';
    errorText = '';
    applyResult = null;
    const { manifestUrl } = activeEndpoints;
    const headers = requestHeaders;
    try {
      const res = await androidBridge.checkBundleUpdate(manifestUrl, headers);
      if (res.error) {
        phase = 'error';
        errorText = res.error;
        notify(false);
        mobileToast.error('检查更新失败', res.error);
        return;
      }
      checkResult = res;
      if (!res.hasUpdate) {
        phase = 'uptodate';
        notify(false);
        mobileToast.info('已是最新前端版本', `当前 ${res.currentBundleVersion}`);
      } else {
        phase = 'available';
        notify(true);
        mobileToast.info('发现前端增量更新', `差异 ${res.diffFileCount} 个文件 · 约 ${formatBytes(res.diffBytes)}`);
      }
    } catch (err) {
      const message = errText(err, '检查更新失败，请检查网络或通道状态');
      phase = 'error';
      errorText = message;
      notify(false);
      mobileToast.error('检查更新失败', message);
    }
  }

  async function runApply() {
    if (busy || !checkResult?.hasUpdate) return;
    androidBridge.haptic('tap');
    phase = 'applying';
    errorText = '';
    const { manifestUrl, filesBaseUrl } = activeEndpoints;
    const headers = requestHeaders;
    try {
      const res = await androidBridge.applyBundleUpdate(manifestUrl, filesBaseUrl, headers);
      if (!res.ok) {
        throw new Error(res.error || '增量热更新下载或验签失败');
      }
      applyResult = res;
      phase = 'ready';
      restarting = false;
      androidBridge.haptic('toolDone');
      mobileToast.success('增量热更新已就绪', `重启生效 · 新文件 ${res.downloadedFiles ?? 0} 个 · 复用 ${res.reusedFiles ?? 0} 个`);
    } catch (err) {
      const message = errText(err, '增量热更新失败，已保留当前稳定版本');
      phase = 'error';
      errorText = message;
      mobileToast.error('增量热更新失败', message);
    }
  }

  async function restartNow() {
    if (restarting) return;
    androidBridge.haptic('tap');
    restarting = true;
    try {
      await androidBridge.restartToPendingBundle();
    } catch (err) {
      restarting = false;
      mobileToast.error('重启失败', errText(err, '请手动重新打开 App 以启用新版本'));
    }
  }

  async function rollbackToBuiltin() {
    androidBridge.haptic('snap');
    try {
      await androidBridge.rollbackToBuiltinBundle();
      phase = 'idle';
      checkResult = null;
      applyResult = null;
      errorText = '';
      restarting = false;
      notify(false);
      const info = await androidBridge.getShellInfo().catch(() => null);
      if (info) shellInfo = info;
      mobileToast.info('已回退到内置前端版本', '可随时重新检查增量热更新');
    } catch (err) {
      mobileToast.error('回退失败', errText(err, '请重新打开 App 尝试恢复内置版本'));
    }
  }

  onMount(() => {
    let cancelled = false;
    shellInfo = null;
    const infoPromise = androidBridge
      .getShellInfo()
      .then((info) => {
        if (!cancelled) shellInfo = info;
        return info;
      })
      .catch(() => null);
    const cfg = readCompanionConfig();
    companionConfig = cfg;
    if (companionBaseUrl || cfg?.activeEndpoint?.url || cfg?.endpoints?.[0]?.url) {
      channel = 'companion';
    }
    if (autoCheck) {
      void infoPromise.then((info) => {
        if (cancelled) return;
        if (info?.isNativeAndroid) void runCheck();
      });
    }
    return () => {
      cancelled = true;
    };
  });
</script>

<section
  class="m-update m-card"
  class:is-wide={formFactor !== 'phone'}
  data-update-phase={phase}
  aria-label="前端增量热更新"
>
  <div class="m-update-head">
    <div class="m-update-title-wrap">
      <span class="m-update-orb" aria-hidden="true">↻</span>
      <div class="m-update-heading">
        <h3 class="m-update-title">前端增量热更新</h3>
        <p class="m-update-sub">
          槽位 {shellInfo?.activeSlot ?? 'builtin'} · 前端 {shellInfo?.bundleVersion ?? '读取中…'}
          {#if shellInfo && !shellInfo.isNativeAndroid}· 浏览器预览态{/if}
        </p>
      </div>
    </div>
    <span
      class="m-update-chip"
      class:is-live={phase === 'available' || phase === 'ready'}
      class:is-err={phase === 'error'}
      class:is-ok={phase === 'uptodate'}
    >
      {phaseLabel}
    </span>
  </div>

  <div class="m-update-channels" role="group" aria-label="热更下载通道">
    <button
      type="button"
      class="m-update-channel m-pressable"
      class:is-on={channel === 'companion'}
      aria-pressed={channel === 'companion'}
      disabled={busy}
      onclick={() => switchChannel('companion')}
    >
      电脑伴侣内网
    </button>
    <button
      type="button"
      class="m-update-channel m-pressable"
      class:is-on={channel === 'public'}
      aria-pressed={channel === 'public'}
      disabled={busy}
      onclick={() => switchChannel('public')}
    >
      公网通道
    </button>
  </div>
  <p class="m-update-meta">
    {#if channel === 'companion' && hasCompanionChannel}
      优先经电脑伴侣内网直推（{companionBase}），局域网 0.5 秒内完成校验。
    {:else if hasCompanionChannel}
      当前走公网 CDN；已配对电脑伴侣，可切回内网通道免流量秒推。
    {:else}
      尚未配对电脑伴侣，将走公网通道；配对后可在内网免流量秒推。
    {/if}
  </p>

  {#if phase === 'available' && checkResult?.hasUpdate}
    <div class="m-update-diff-card">
      <div class="m-update-diff-line">
        <strong>差异文件 {checkResult.diffFileCount} 个</strong>
        <span>约 {formatBytes(checkResult.diffBytes)}</span>
      </div>
      {#if checkResult.latestBundleVersion}
        <p class="m-update-meta">
          目标版本 {checkResult.latestBundleVersion}（当前 {checkResult.currentBundleVersion}）
        </p>
      {/if}
      {#if checkResult.notes}
        <p class="m-update-notes">{checkResult.notes}</p>
      {/if}
      {#if checkResult.requiresShellUpgrade}
        <p class="m-update-warn" role="alert">
          本次更新要求更高版本的原生壳（最低 versionCode {checkResult.minShellVersionCode ?? '未知'}），请先安装新版 APK。
        </p>
      {/if}
    </div>
  {/if}

  {#if phase === 'applying'}
    <div class="m-update-progress" aria-hidden="true">
      <div class="m-update-progress-fill"></div>
    </div>
    <p class="m-update-meta" role="status">正在下载差异文件并校验 Ed25519 签名，期间请保持网络畅通…</p>
  {/if}

  {#if phase === 'ready' && applyResult}
    <div class="m-update-diff-card is-ready">
      <div class="m-update-diff-line">
        <strong>新版本已写入 {applyResult.targetSlot ?? '待用槽位'}，重启生效</strong>
        <span>{applyResult.bundleVersion ?? ''}</span>
      </div>
      <p class="m-update-meta">
        下载 {applyResult.downloadedFiles ?? 0} 个文件（{formatBytes(applyResult.downloadedBytes ?? 0)}），复用本地未变文件 {applyResult.reusedFiles ?? 0} 个。
        重启后若 5 秒内未完成加载将自动回滚旧槽位。
      </p>
    </div>
  {/if}

  {#if phase === 'error'}
    <p class="m-update-error" role="alert">{errorText || '更新检查失败'}</p>
    <p class="m-update-meta">当前页面与数据不会受影响；可切换通道重试，或一键回退到内置前端版本兜底。</p>
  {/if}

  <div class="m-update-actions">
    {#if phase === 'available' && checkResult?.hasUpdate}
      <button
        type="button"
        class="m-btn m-btn-primary m-pressable"
        disabled={busy || Boolean(checkResult.requiresShellUpgrade)}
        onclick={runApply}
      >
        立即增量热更新
      </button>
      <button type="button" class="m-btn m-btn-soft m-pressable" disabled={busy} onclick={runCheck}>
        重新检查
      </button>
    {:else if phase === 'ready'}
      <button
        type="button"
        class="m-btn m-btn-primary m-pressable"
        disabled={restarting}
        onclick={restartNow}
      >
        {restarting ? '正在重启生效…' : '立即重启生效'}
      </button>
      <button
        type="button"
        class="m-btn m-btn-soft m-pressable"
        disabled={restarting}
        onclick={rollbackToBuiltin}
      >
        回退到内置版本
      </button>
    {:else if phase === 'error'}
      {#if checkResult?.hasUpdate}
        <button type="button" class="m-btn m-btn-primary m-pressable" disabled={busy} onclick={runApply}>
          重试增量热更新
        </button>
      {:else}
        <button type="button" class="m-btn m-btn-primary m-pressable" disabled={busy} onclick={runCheck}>
          重试检查
        </button>
      {/if}
      <button type="button" class="m-btn m-btn-danger m-pressable" onclick={rollbackToBuiltin}>
        回退到内置版本
      </button>
    {:else if phase === 'applying' || phase === 'checking'}
      <button type="button" class="m-btn m-btn-primary m-pressable" disabled>
        {phase === 'checking' ? '检查中…' : '正在下载校验…'}
      </button>
    {:else}
      <button type="button" class="m-btn m-btn-soft m-pressable" disabled={busy} onclick={runCheck}>
        {phase === 'uptodate' ? '重新检查' : '检查更新'}
      </button>
      {#if phase === 'uptodate' && checkResult}
        <span class="m-update-meta">当前 {checkResult.currentBundleVersion} 已是最新</span>
      {/if}
    {/if}
  </div>
</section>

<style>
  .m-update {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
  }

  .m-update-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-update-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-update-orb {
    width: 38px;
    height: 38px;
    border-radius: 13px;
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-title);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .m-update-heading {
    min-width: 0;
  }

  .m-update-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-update-sub {
    margin: 0 0 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .m-update-chip {
    flex-shrink: 0;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    transition: background-color 200ms var(--m-ease-smooth), color 180ms ease;
  }

  .m-update-chip.is-live {
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-update-chip.is-ok {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-update-chip.is-err {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-update-channels {
    display: inline-flex;
    align-self: flex-start;
    padding: 0;
    gap: 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
  }

  .m-update-channel {
    min-height: 34px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 200ms var(--m-ease-smooth),
      color 180ms ease,
      transform var(--m-dur-snappy) var(--m-ease-snappy);
  }

  .m-update-channel.is-on {
    background: var(--m-surface);
    color: var(--m-primary);
    box-shadow: var(--m-card-shadow);
  }

  .m-update-channel:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-update-meta {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-update-diff-card {
    padding: var(--m-space-2);
    border-radius: var(--m-radius-sm);
    background: var(--m-accent-wash);
    border: 1px solid var(--m-accent-soft);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-update-diff-card.is-ready {
    background: var(--m-success-wash);
    border-color: color-mix(in srgb, var(--m-success) 28%, transparent);
  }

  .m-update-diff-line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--m-space-2);
    flex-wrap: wrap;
    color: var(--m-ink);
    font-size: var(--m-type-body);
  }

  .m-update-diff-line strong {
    font-size: var(--m-type-body);
    font-weight: 600;
  }

  .m-update-notes {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.5;
    white-space: pre-wrap;
  }

  .m-update-warn {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-warning);
    line-height: 1.45;
  }

  .m-update-error {
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-size: var(--m-type-meta);
    word-break: break-word;
  }

  .m-update-progress {
    height: 8px;
    border-radius: 999px;
    background: var(--m-surface-muted);
    overflow: hidden;
  }

  .m-update-progress-fill {
    width: 42%;
    height: 100%;
    border-radius: 999px;
    background: var(--m-accent);
    transform: translateX(-105%);
    animation: m-update-slide 1.1s var(--m-ease-smooth) infinite;
    will-change: transform;
  }

  @keyframes m-update-slide {
    0% {
      transform: translateX(-105%);
    }
    100% {
      transform: translateX(245%);
    }
  }

  .m-update-actions {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
    flex-wrap: wrap;
  }

  .m-btn {
    min-height: var(--m-touch-comfort);
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: 1px solid transparent;
    font-size: var(--m-type-body);
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition:
      transform var(--m-dur-snappy) var(--m-ease-snappy),
      background-color 180ms ease,
      opacity 180ms ease;
  }

  .m-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-btn-primary {
    background: var(--m-primary);
    color: var(--m-primary-fg);
  }

  .m-btn-primary:active:not(:disabled) {
    transform: scale(0.972);
  }

  .m-btn-soft {
    background: var(--m-surface-soft);
    border-color: var(--m-rule-soft);
    color: var(--m-ink-2);
  }

  .m-btn-soft:active:not(:disabled) {
    transform: scale(0.972);
  }

  .m-btn-danger {
    background: var(--m-danger-wash);
    border-color: color-mix(in srgb, var(--m-danger) 24%, transparent);
    color: var(--m-danger);
  }

  .m-btn-danger:active:not(:disabled) {
    transform: scale(0.972);
  }

  @media (prefers-reduced-motion: reduce) {
    .m-update-progress-fill {
      animation: none;
      transform: translateX(0);
      width: 100%;
      opacity: 0.55;
    }
  }
</style>
