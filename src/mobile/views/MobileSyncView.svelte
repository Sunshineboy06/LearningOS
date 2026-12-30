<script lang="ts">
  /**
   * 移动端伴侣同步页（晴空极简 × Apple HIG 留白 × M3 响应式）：
   * 复用 src/lib/index.ts 已实测的电脑伴侣底座：
   * - 顶部连接状态大卡：LAN / USB / P2P 通道徽标、电脑名称、立即同步、配对/粘贴配对串面板；
   * - 轻量同步概览：生词 / 笔记 / 问答 / 课程实时状态；
   * - 电脑资料按需拉取清单（3 并发 Range 分片进度条）与照片/文件直传电脑；
   * - 本机存储与缓存管理（一键清资料缓存不删电脑原件、孤儿缓存自检修复）。
   */
  import { onMount } from 'svelte';
  import {
    androidBridge,
    isNativeAndroidShell,
    type CompanionDiscoveryItem,
    type MobileFormFactor
  } from '../bridge';
  import {
    diagnoseCompanionPairFailure,
    inspectCompanionPairingInput,
    type CompanionPairFailureDiagnostics
  } from '../bridge/companionTransport';
  import { parseScannedPairingQr } from '../bridge/qrScan';
  import {
    fetchCompanionCapabilities,
    type CompanionCapabilities
  } from '../bridge/companionCapabilities';
  import { mobileToast } from '../theme/toast.svelte';
  import MobileSwitch from '../components/MobileSwitch.svelte';
  import MobileQrScanSheet from '../components/MobileQrScanSheet.svelte';
  import {
    addCompanionEndpoint,
    clearCompanionConfig,
    evictAllLocalArticleCaches,
    evictLocalArticleCache,
    fetchCompanionCatalog,
    getAndroidP2pTunnelStatus,
    getAndroidRealtimeSyncState,
    getAndroidStorageSummary,
    getCompanionConfig,
    listLocalArticleIds,
    onAndroidRealtimeSyncState,
    onCompanionChanged,
    pairWithCompanion,
    pairWithCompanionApproval,
    refreshCompanionConnection,
    removeCompanionEndpoint,
    repairAndroidLocalCache,
    sendFileToCompanion,
    switchCompanionEndpoint,
    syncLightweightWithCompanion,
    syncSelectedFromCompanion,
    updateCompanionPrefs,
    type AndroidP2pTunnelStatus,
    type AndroidRealtimeSyncState,
    type AndroidStorageSummary,
    type CompanionCatalog,
    type CompanionClientConfig,
    type CompanionEndpoint
  } from '../../lib';

  interface Props {
    formFactor?: MobileFormFactor;
  }

  let { formFactor = 'phone' }: Props = $props();

  type BusyAction = '' | 'pair' | 'sync' | 'ping' | 'catalog' | 'download' | 'upload' | 'storage';

  const DEFAULT_REALTIME_STATE: AndroidRealtimeSyncState = {
    enabled: true,
    running: false,
    status: 'idle',
    pendingChanges: 0,
    lastSyncAt: null,
    lastError: null
  };

  const CHANNEL_BADGES: ReadonlyArray<{ key: 'lan' | 'usb' | 'p2p'; label: string }> = [
    { key: 'lan', label: 'LAN 局域网' },
    { key: 'usb', label: 'USB 直连' },
    { key: 'p2p', label: 'P2P 跨网段' }
  ];

  type CapabilityKey = 'aiChat' | 'asr' | 'pronunciation' | 'otaBundle';

  interface CapabilityItem {
    key: CapabilityKey;
    label: string;
    onText: string;
    offText: string;
  }

  const CAPABILITY_ITEMS: ReadonlyArray<CapabilityItem> = [
    {
      key: 'aiChat',
      label: 'AI 大脑',
      onText: '电脑端 AI 已就绪，Ice 与下课概览优先走电脑 AI（支持跨网 P2P）',
      offText: '电脑端未配 AI；手机可在「设置 › AI 接口」配置 API 直连兜底'
    },
    {
      key: 'asr',
      label: 'SenseVoice 转写',
      onText: '电脑端 SenseVoiceSmall 免费代转',
      offText: '需在电脑端开启 SenseVoice 转写'
    },
    {
      key: 'pronunciation',
      label: '口语代评',
      onText: '电脑端 0 MB 口语评分已就绪',
      offText: '需在电脑端开启口语评分'
    },
    {
      key: 'otaBundle',
      label: '书架热更',
      onText: '电脑端书架与热更通道已就绪',
      offText: '需在电脑端开启书架与热更'
    }
  ];

  let capabilities = $state<CompanionCapabilities | null>(null);
  let capabilitiesLoading = $state(false);
  let capabilitiesError = $state('');

  let clientConfig = $state<CompanionClientConfig | null>(null);
  let realtimeState = $state<AndroidRealtimeSyncState>({ ...DEFAULT_REALTIME_STATE });
  let storageSummary = $state<AndroidStorageSummary | null>(null);
  let p2pTunnel = $state<AndroidP2pTunnelStatus | null>(null);
  let catalog = $state<CompanionCatalog | null>(null);
  let localArticleIds = $state<string[]>([]);
  let selectedIds = $state<string[]>([]);

  let pairAddress = $state('');
  let pairPin = $state('');
  let pairDiagnostics = $state<CompanionPairFailureDiagnostics | null>(null);
  let quickPairWaiting = $state<{ label: string; url: string; expiresAt: number } | null>(null);
  let quickPairAbort: AbortController | null = null;
  let scanOpen = $state(false);
  let discovered = $state<CompanionDiscoveryItem[]>([]);
  let discovering = $state(false);
  let discoveryMessage = $state('');
  let deviceName = $state(
    typeof window !== 'undefined' && Math.max(window.innerWidth, window.innerHeight) >= 840
      ? 'Android 平板'
      : 'Android 手机'
  );

  let busyAction = $state<BusyAction>('');
  let errorMessage = $state('');
  let statusMessage = $state('');
  let progressLabel = $state('');
  let progressPercent = $state<number | null>(null);
  let syncPercent = $state<number | null>(null);
  let latencyMs = $state<number | null>(null);

  let searchQuery = $state('');
  let onlyUncached = $state(false);
  let downloadBinaries = $state(true);
  let showChannels = $state(false);
  let newChannelUrl = $state('');
  let fileInputEl = $state<HTMLInputElement | null>(null);

  const busy = $derived(busyAction !== '');
  const isWide = $derived(formFactor !== 'phone');

  const pairInputInspection = $derived(
    inspectCompanionPairingInput(pairAddress, { pin: pairPin })
  );
  const pairInputNotice = $derived.by(() => {
    const info = pairInputInspection;
    if (info.kind === 'pair-json' || info.kind === 'pair-uri') {
      if (info.error) return info.error;
      const parts = [`已识别配对串：自动填入 6 位配对码 ${info.pin}`];
      if (info.portWarning) parts.push(info.portWarning);
      return parts.join(' · ');
    }
    if (info.kind === 'address') {
      if (info.portWarning) return info.portWarning;
      if (info.hints.length > 0) return info.hints[0];
    }
    return '';
  });

  const activeEndpoint = $derived(
    clientConfig?.activeEndpoint ?? clientConfig?.endpoints?.[0] ?? null
  );

  const activeChannelKey = $derived.by(() => {
    const ep = activeEndpoint;
    if (!ep) return '';
    if (ep.kind === 'p2p') return 'p2p';
    try {
      const host = new URL(ep.url).hostname;
      if (host === '127.0.0.1' || host === 'localhost') return 'usb';
    } catch {
      // ignore malformed url
    }
    return 'lan';
  });

  const localSet = $derived(new Set(localArticleIds));

  const filteredItems = $derived.by(() => {
    if (!catalog) return [];
    const q = searchQuery.trim().toLowerCase();
    return catalog.items.filter((item) => {
      if (onlyUncached && localSet.has(item.id)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) || (item.spaceName ?? '').toLowerCase().includes(q)
      );
    });
  });

  const selectedBytes = $derived.by(() => {
    if (!catalog || selectedIds.length === 0) return 0;
    let total = 0;
    for (const item of catalog.items) {
      if (selectedIds.includes(item.id)) total += item.sizeBytes;
    }
    return total;
  });

  const p2pLabel = $derived(
    p2pTunnel?.connected
      ? '已连打洞节点'
      : p2pTunnel?.running
        ? '正在握手'
        : clientConfig?.p2p?.enabled
          ? '已配置待命'
          : ''
  );

  const capabilityOnCount = $derived(
    CAPABILITY_ITEMS.reduce((count, item) => count + (capabilityEnabled(item.key) ? 1 : 0), 0)
  );

  function capabilityEnabled(key: CapabilityKey): boolean {
    return capabilities?.[key] === true;
  }

  function capabilityStateLabel(key: CapabilityKey): string {
    if (!capabilities) return capabilitiesLoading ? '检测中' : '待检测';
    return capabilityEnabled(key) ? '已就绪' : '未开启';
  }

  function capabilityDetail(item: CapabilityItem): string {
    if (!capabilityEnabled(item.key)) return item.offText;
    if (item.key === 'aiChat') {
      const label = capabilities?.aiLabel?.trim();
      if (label) return label;
    }
    return item.onText;
  }

  function resetCapabilities() {
    capabilities = null;
    capabilitiesLoading = false;
    capabilitiesError = '';
  }

  async function loadCapabilities(force: boolean) {
    const config = getCompanionConfig();
    if (!config) {
      resetCapabilities();
      return;
    }
    capabilitiesLoading = true;
    capabilitiesError = '';
    try {
      const res = await fetchCompanionCapabilities({ config, force });
      if (!res) {
        capabilitiesError = '无法读取电脑能力状态，请确认电脑伴侣在线';
        return;
      }
      if (!res.ok) {
        capabilitiesError = '电脑端暂未就绪能力状态，请确认电脑伴侣已更新';
        return;
      }
      capabilities = res;
      capabilitiesError = '';
    } catch (err) {
      capabilitiesError = errText(err, '无法读取电脑能力状态，请确认电脑伴侣在线');
    } finally {
      capabilitiesLoading = false;
    }
  }

  async function handleRefreshCapabilities() {
    if (capabilitiesLoading || !getCompanionConfig()) return;
    androidBridge.haptic('tap');
    await loadCapabilities(true);
    if (!capabilitiesError && capabilities) {
      statusMessage = `已刷新电脑能力状态：${capabilityOnCount} / ${CAPABILITY_ITEMS.length} 项已就绪`;
    }
  }

  function errText(err: unknown, fallback: string): string {
    return err instanceof Error && err.message ? err.message : fallback;
  }

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatTime(ts?: number | null): string {
    if (!ts) return '尚未同步';
    try {
      return new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '刚刚';
    }
  }

  function endpointBadge(ep?: CompanionEndpoint | null): string {
    if (!ep) return '未连接';
    if (ep.kind === 'p2p') return 'P2P 跨网段';
    try {
      const host = new URL(ep.url).hostname;
      if (host === '127.0.0.1' || host === 'localhost') return 'USB 直连';
    } catch {
      // ignore
    }
    return ep.kind === 'vpn' ? '跨网段 VPN' : '局域网 Wi-Fi';
  }

  function realtimeStatusLabel(st: AndroidRealtimeSyncState): string {
    if (!clientConfig) return '尚未配对';
    if (!st.enabled) return '已暂停自动同步（可手动点击立即同步）';
    if (st.status === 'syncing') return '正在实时同步轻量数据…';
    if (st.status === 'offline') {
      return st.pendingChanges > 0
        ? `离线暂存（${st.pendingChanges} 条待联网自动推送）`
        : '离线模式（连回电脑后自动同步）';
    }
    if (st.status === 'error') return st.lastError || '实时同步待重试';
    if (st.pendingChanges > 0) return `待自动推送 ${st.pendingChanges} 条改动`;
    return '轻量数据已与电脑保持实时同步';
  }

  async function refreshStorage() {
    try {
      const [summary, ids] = await Promise.all([
        getAndroidStorageSummary(),
        listLocalArticleIds()
      ]);
      storageSummary = summary;
      localArticleIds = [...ids];
    } catch {
      // ignore storage probe failures
    }
  }

  async function refreshP2p() {
    try {
      p2pTunnel = await getAndroidP2pTunnelStatus();
    } catch {
      // ignore p2p probe failures
    }
  }

  async function reloadCatalog(silent: boolean) {
    try {
      const [cat, p2pSt] = await Promise.all([
        fetchCompanionCatalog(),
        getAndroidP2pTunnelStatus().catch(() => null)
      ]);
      catalog = cat;
      p2pTunnel = p2pSt ?? p2pTunnel;
      clientConfig = getCompanionConfig();
      await refreshStorage();
    } catch (err) {
      if (!silent) errorMessage = errText(err, '无法读取电脑资料清单');
    }
  }

  async function handleRefreshCatalog() {
    if (!clientConfig || busy) return;
    androidBridge.haptic('tap');
    busyAction = 'catalog';
    errorMessage = '';
    try {
      await reloadCatalog(false);
      if (catalog && !errorMessage) {
        statusMessage = `已刷新电脑资料清单（共 ${catalog.counts.articles} 份资料）`;
      }
    } finally {
      busyAction = '';
    }
  }

  async function applyPairedConfig(cfg: CompanionClientConfig) {
    pairDiagnostics = null;
    clientConfig = cfg;
    pairPin = '';
    statusMessage = `已连接 ${cfg.serverName}，正在同步轻量学习数据并加载电脑资料清单…`;
    mobileToast.success('已配对电脑伴侣', cfg.serverName);
    await syncLightweightWithCompanion({ quiet: true });
    await reloadCatalog(true);
    void loadCapabilities(true);
    if (catalog) {
      statusMessage = `已连接 ${cfg.serverName}：轻量学习数据已实时同步，电脑共有 ${catalog.counts.articles} 份资料可按需勾选`;
    }
  }

  async function handleQuickPair(url: string, via: 'usb' | 'lan', label: string) {
    if (busy) return;
    androidBridge.haptic('tap');
    quickPairAbort?.abort();
    const controller = new AbortController();
    quickPairAbort = controller;
    busyAction = 'pair';
    errorMessage = '';
    statusMessage = '';
    pairDiagnostics = null;
    discoveryMessage = '';
    try {
      const cfg = await pairWithCompanionApproval({
        url,
        deviceName,
        via,
        signal: controller.signal,
        onProgress: (phase, info) => {
          if (phase === 'waiting') {
            quickPairWaiting = { label, url: info.url, expiresAt: info.expiresAt };
            statusMessage = `已向「${label}」发出配对请求，请在电脑端「设置 → 局域网伴侣」点击允许…`;
          } else if (phase === 'approved') {
            quickPairWaiting = null;
          }
        }
      });
      quickPairWaiting = null;
      quickPairAbort = null;
      discovered = [];
      await applyPairedConfig(cfg);
    } catch (err) {
      quickPairWaiting = null;
      if (quickPairAbort === controller) quickPairAbort = null;
      if (controller.signal.aborted) {
        statusMessage = '已取消配对请求';
        return;
      }
      const message = errText(err, '一键配对失败');
      errorMessage = message;
      mobileToast.error('配对失败', message);
    } finally {
      if (quickPairAbort === controller) quickPairAbort = null;
      busyAction = '';
    }
  }

  function handleUsbPair() {
    void handleQuickPair('http://127.0.0.1:5202', 'usb', 'USB 直连电脑');
  }

  function handleCancelQuickPair() {
    quickPairAbort?.abort();
  }

  async function handleDiscoverCompanions() {
    if (busy || discovering) return;
    androidBridge.haptic('selection');
    discovering = true;
    discoveryMessage = '';
    errorMessage = '';
    discovered = [];
    try {
      if (!isNativeAndroidShell()) {
        discoveryMessage = '浏览器预览不支持自动发现，请在 Android App 中使用，或手动填写地址与配对码。';
        return;
      }
      const list = await androidBridge.discoverCompanions(2500);
      discovered = list;
      if (!list.length) {
        discoveryMessage =
          '未发现附近电脑：请确认电脑端已开启伴侣开关、与电脑处于同一 Wi-Fi / 热点，或改用 USB 一键配对。';
      }
    } finally {
      discovering = false;
    }
  }

  async function handlePairSubmit(e: SubmitEvent) {
    e.preventDefault();
    await submitPairing(pairAddress, pairPin);
  }

  async function submitPairing(rawInput: string, pinInput: string) {
    if (busy) return;
    androidBridge.haptic('tap');
    busyAction = 'pair';
    errorMessage = '';
    statusMessage = '';
    pairDiagnostics = null;
    try {
      const inspection = inspectCompanionPairingInput(rawInput, {
        pin: pinInput,
        requirePin: true,
        now: Date.now()
      });
      if (inspection.error) {
        errorMessage = inspection.error;
        pairDiagnostics = diagnoseCompanionPairFailure(new Error(inspection.error), {
          input: rawInput,
          pin: pinInput,
          attemptedUrls: inspection.attemptedUrls
        });
        mobileToast.error('配对失败', errorMessage);
        return;
      }
      const cfg = await pairWithCompanion({
        rawOrUrl: inspection.normalizedInput || rawInput,
        pin: inspection.pin || pinInput,
        deviceName
      });
      await applyPairedConfig(cfg);
    } catch (err) {
      errorMessage = errText(err, '配对失败，请核对地址与配对码');
      pairDiagnostics = diagnoseCompanionPairFailure(err, {
        input: rawInput,
        pin: pinInput
      });
      mobileToast.error('配对失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  function handleOpenScan() {
    if (busy) return;
    androidBridge.haptic('tap');
    errorMessage = '';
    scanOpen = true;
  }

  function handleCloseScan() {
    scanOpen = false;
  }

  async function handleScanResult(raw: string) {
    scanOpen = false;
    if (busy) return;
    const parsed = parseScannedPairingQr(raw, Date.now());
    if (parsed.kind === 'invalid') {
      errorMessage = parsed.error;
      pairDiagnostics = null;
      mobileToast.error('无法识别二维码', parsed.error);
      return;
    }
    if (parsed.kind === 'address') {
      handlePairAddressInput(parsed.normalizedInput);
      statusMessage = '已识别电脑地址，请输入电脑端显示的 6 位配对码后点击「配对并连接电脑」';
      mobileToast.info('已识别电脑地址', '请输入 6 位配对码完成配对');
      return;
    }
    pairAddress = parsed.normalizedInput;
    pairPin = parsed.pin;
    statusMessage = '';
    await submitPairing(parsed.normalizedInput, parsed.pin);
  }

  function handlePairAddressEvent(event: Event) {
    const target = event.currentTarget as HTMLInputElement | null;
    if (target) handlePairAddressInput(target.value);
  }

  function handlePairAddressInput(value: string) {
    pairAddress = value;
    if (pairDiagnostics) pairDiagnostics = null;
    const inspection = inspectCompanionPairingInput(value);
    if (
      (inspection.kind === 'pair-json' || inspection.kind === 'pair-uri') &&
      inspection.pin
    ) {
      pairPin = inspection.pin;
    }
  }

  function fillUsbAddress() {
    androidBridge.haptic('selection');
    handlePairAddressInput('127.0.0.1:5202');
    errorMessage = '';
  }

  async function handleSyncNow() {
    if (busy || !clientConfig) return;
    androidBridge.haptic('tap');
    busyAction = 'sync';
    errorMessage = '';
    statusMessage = '';
    syncPercent = 0;
    progressLabel = '正在同步轻量学习数据…';
    try {
      const summary = await syncLightweightWithCompanion({
        quiet: false,
        onProgress: (p) => {
          progressLabel = p.label ?? `同步轻量数据 ${p.done}/${p.total}`;
          if (p.total > 0) syncPercent = Math.min(100, Math.round((p.done / p.total) * 100));
        }
      });
      clientConfig = getCompanionConfig();
      await refreshStorage();
      if (summary) {
        const conflicts = summary.conflicts ?? 0;
        const conflictNote = conflicts > 0 ? `，合并冲突 ${conflicts} 条` : '';
        statusMessage = `同步完成（${endpointBadge(summary.endpoint)}）：推送 ${summary.pushedRows} 条，拉取 ${summary.pulledRows} 条${conflictNote}（大文件未改动）`;
        mobileToast.success(
          '轻量学习数据已同步',
          `推送 ${summary.pushedRows} 条 · 拉取 ${summary.pulledRows} 条${conflictNote}`
        );
      } else {
        statusMessage = '暂时无法连接电脑端，请检查局域网 Wi-Fi、USB 或内置 P2P 跨网段通道';
        mobileToast.warning('暂未连通电脑端');
      }
    } catch (err) {
      errorMessage = errText(err, '轻量同步失败');
      mobileToast.error('同步失败', errorMessage);
    } finally {
      progressLabel = '';
      syncPercent = null;
      busyAction = '';
    }
  }

  async function handlePing() {
    if (busy || !clientConfig) return;
    androidBridge.haptic('tap');
    busyAction = 'ping';
    errorMessage = '';
    statusMessage = '';
    try {
      const res = await refreshCompanionConnection({ force: true });
      clientConfig = getCompanionConfig();
      await refreshP2p();
      if (!res) {
        latencyMs = null;
        errorMessage = '暂未连通电脑端，请检查局域网 Wi-Fi、USB 或内置 P2P 跨网段开关';
        mobileToast.warning('暂未连通电脑端');
      } else {
        latencyMs = res.latencyMs;
        statusMessage = `已连通 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
        mobileToast.success('已连通电脑端', `${endpointBadge(res.endpoint)} · ${res.latencyMs}ms`);
        await reloadCatalog(true);
        void loadCapabilities(true);
      }
    } catch (err) {
      errorMessage = errText(err, '连接检测失败');
      clientConfig = getCompanionConfig();
      mobileToast.error('连接检测失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  async function handleSwitchChannel(url: string) {
    if (busy) return;
    androidBridge.haptic('snap');
    busyAction = 'ping';
    errorMessage = '';
    try {
      const res = await switchCompanionEndpoint(url);
      clientConfig = getCompanionConfig();
      await refreshP2p();
      latencyMs = res.latencyMs;
      statusMessage = `已切换到 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
      mobileToast.success('已切换通道', endpointBadge(res.endpoint));
      await reloadCatalog(true);
      void loadCapabilities(true);
    } catch (err) {
      errorMessage = errText(err, '切换通道失败');
      mobileToast.error('切换通道失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  async function handleAddChannel(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !newChannelUrl.trim()) return;
    androidBridge.haptic('tap');
    busyAction = 'ping';
    errorMessage = '';
    try {
      const targetUrl = newChannelUrl.trim();
      const updated = addCompanionEndpoint(targetUrl);
      clientConfig = updated;
      newChannelUrl = '';
      const added = updated?.endpoints[0];
      if (added) {
        const res = await switchCompanionEndpoint(added.url);
        clientConfig = getCompanionConfig();
        latencyMs = res.latencyMs;
        statusMessage = `已切换到 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
        mobileToast.success('已添加并切换通道', endpointBadge(res.endpoint));
        await reloadCatalog(true);
        void loadCapabilities(true);
      }
    } catch (err) {
      errorMessage = errText(err, '通道添加或连接失败');
      mobileToast.error('通道添加失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  function handleRemoveChannel(url: string) {
    androidBridge.haptic('selection');
    clientConfig = removeCompanionEndpoint(url);
  }

  function handleAutoRealtimeToggle(checked: boolean) {
    clientConfig = updateCompanionPrefs({ autoRealtimeSync: checked });
    statusMessage = checked ? '已开启轻量数据自动实时同步' : '已暂停自动同步，可手动点击立即同步';
  }

  function handleWifiOnlyToggle(checked: boolean) {
    clientConfig = updateCompanionPrefs({ wifiOnlyLargeFiles: checked });
  }

  function handleDownloadBinariesToggle(checked: boolean) {
    downloadBinaries = checked;
  }

  function toggleSelect(id: string) {
    androidBridge.haptic('selection');
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
  }

  function selectUncachedVisible() {
    androidBridge.haptic('selection');
    const next = new Set(selectedIds);
    for (const item of filteredItems) {
      if (!localSet.has(item.id)) next.add(item.id);
    }
    selectedIds = [...next];
  }

  function clearSelection() {
    androidBridge.haptic('selection');
    selectedIds = [];
  }

  async function handleDownloadSelected() {
    if (busy || selectedIds.length === 0) return;
    androidBridge.haptic('tap');
    busyAction = 'download';
    errorMessage = '';
    statusMessage = '';
    progressLabel = '准备 3 并发 Range 分片下载…';
    progressPercent = 0;
    const ids = [...selectedIds];
    try {
      const summary = await syncSelectedFromCompanion({
        articleIds: ids,
        syncLearningData: true,
        downloadBinaries,
        onProgress: (p) => {
          progressLabel = p.label
            ? `3 并发分片下载 · ${p.label}`
            : `3 并发分片下载 ${p.done}/${p.total}`;
          if (p.totalBytes && p.totalBytes > 0 && p.loadedBytes !== undefined) {
            progressPercent = Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100));
          }
        }
      });
      clientConfig = getCompanionConfig();
      await refreshStorage();
      selectedIds = [];
      statusMessage = `已下载 ${ids.length} 份资料（${endpointBadge(summary.endpoint)}），电脑原件保持不变`;
      mobileToast.success(
        '资料已下载到本机',
        `${ids.length} 份 · ${formatBytes(summary.transferredBytes ?? selectedBytes)}`
      );
    } catch (err) {
      errorMessage = errText(err, '下载失败，本地资料已安全保留');
      mobileToast.error('下载失败', errorMessage);
    } finally {
      progressLabel = '';
      progressPercent = null;
      busyAction = '';
    }
  }

  function triggerUpload() {
    if (busy) return;
    androidBridge.haptic('press');
    fileInputEl?.click();
  }

  async function handleFilesSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    androidBridge.haptic('tap');
    busyAction = 'upload';
    errorMessage = '';
    statusMessage = '';
    progressLabel = '';
    try {
      const titles: string[] = [];
      for (let i = 0; i < files.length; i++) {
        progressLabel = `正在传给电脑 (${i + 1}/${files.length})：${files[i].name || '图片'}…`;
        const res = await sendFileToCompanion(files[i]);
        titles.push(res.title);
      }
      clientConfig = getCompanionConfig();
      await reloadCatalog(true);
      statusMessage = `已传给电脑并入书架：${titles.join('、')}`;
      mobileToast.success('已传回电脑', titles.join('、'));
    } catch (err) {
      errorMessage = errText(err, '文件传输失败，文件已保存在本地书架');
      mobileToast.error('传输失败', errorMessage);
    } finally {
      progressLabel = '';
      busyAction = '';
    }
  }

  async function handleEvictOne(articleId: string, title: string) {
    if (busy) return;
    androidBridge.haptic('tap');
    busyAction = 'storage';
    errorMessage = '';
    try {
      await evictLocalArticleCache(articleId);
      await refreshStorage();
      selectedIds = selectedIds.filter((x) => x !== articleId);
      statusMessage = `已释放本机缓存：《${title}》（电脑原件与本机生词、笔记不受影响）`;
      mobileToast.success('已释放本机缓存', title);
    } catch (err) {
      errorMessage = errText(err, '清理缓存失败');
      mobileToast.error('清理缓存失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  async function handleEvictAll() {
    if (busy) return;
    androidBridge.haptic('tap');
    busyAction = 'storage';
    errorMessage = '';
    try {
      const res = await evictAllLocalArticleCaches();
      await refreshStorage();
      statusMessage = `已释放本机 ${res.evictedArticles} 份资料缓存（回收 ${formatBytes(res.reclaimedBytes)}），电脑原件与生词笔记完整保留`;
      mobileToast.success('资料缓存已清理', `回收 ${formatBytes(res.reclaimedBytes)}`);
    } catch (err) {
      errorMessage = errText(err, '清空资料缓存失败');
      mobileToast.error('清理缓存失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  async function handleRepair() {
    if (busy) return;
    androidBridge.haptic('tap');
    busyAction = 'storage';
    errorMessage = '';
    try {
      const report = await repairAndroidLocalCache();
      await refreshStorage();
      const total =
        report.removedOrphanSummaries +
        report.removedOrphanBlobs +
        report.removedOrphanPages +
        report.removedOrphanObjects;
      statusMessage =
        total === 0
          ? '本机数据自检通过：无孤儿缓存或残片，数据结构干净一致'
          : `已清理 ${total} 条孤儿缓存记录（回收 ${formatBytes(report.reclaimedBytes)}），数据结构已恢复一致`;
      mobileToast.success(
        total === 0 ? '自检通过' : '孤儿缓存已清理',
        total === 0 ? '数据结构干净一致' : `回收 ${formatBytes(report.reclaimedBytes)}`
      );
    } catch (err) {
      errorMessage = errText(err, '本机缓存自检失败');
      mobileToast.error('自检失败', errorMessage);
    } finally {
      busyAction = '';
    }
  }

  function handleUnpair() {
    androidBridge.haptic('snap');
    clearCompanionConfig();
    clientConfig = null;
    catalog = null;
    selectedIds = [];
    latencyMs = null;
    p2pTunnel = null;
    showChannels = false;
    resetCapabilities();
    errorMessage = '';
    statusMessage = '已解除与电脑端的配对（本机已缓存的资料与生词仍保留）';
    mobileToast.info('已解除配对', '本机缓存与学习数据仍保留');
  }

  onMount(() => {
    const offCfg = onCompanionChanged(() => {
      clientConfig = getCompanionConfig();
      if (!clientConfig) resetCapabilities();
    });
    const offRt = onAndroidRealtimeSyncState((st) => {
      realtimeState = st;
    });
    clientConfig = getCompanionConfig();
    realtimeState = getAndroidRealtimeSyncState() ?? { ...DEFAULT_REALTIME_STATE };
    void refreshStorage();
    void refreshP2p();
    if (clientConfig) {
      void loadCapabilities(false);
      void (async () => {
        try {
          const res = await refreshCompanionConnection();
          clientConfig = getCompanionConfig();
          await refreshP2p();
          if (res) {
            latencyMs = res.latencyMs;
            await reloadCatalog(true);
            void loadCapabilities(true);
          } else {
            statusMessage = '正在尝试连接电脑端（内置 P2P 握手约 5–15 秒）…';
          }
        } catch (err) {
          errorMessage = errText(err, '连接检测失败');
        }
      })();
    }
    return () => {
      offCfg();
      offRt();
    };
  });
</script>

<section
  class="m-sync m-page"
  class:is-wide={isWide}
  data-form-factor={formFactor}
  data-sync-layout={clientConfig ? (isWide ? 'paired-two-pane' : 'paired-focus') : (isWide ? 'unpaired-two-pane' : 'unpaired-focus')}
  aria-label="电脑伴侣同步"
>
  <div class="m-sync-wrap">
    <header class="m-sync-head">
      <h1 class="m-sync-title">电脑伴侣同步</h1>
    </header>

    <div class="m-sync-layout" class:is-unpaired={!clientConfig} class:is-paired={Boolean(clientConfig)}>
      <!-- 顶部连接状态大卡 / 配对面板 -->
      <section class="m-card m-sync-hero" aria-labelledby="m-sync-status-title">
        {#if !clientConfig}
          <div class="m-pair-head">
            <h3 id="m-sync-status-title" class="m-sync-card-title">配对电脑伴侣</h3>
            <span class="m-sync-pill">尚未配对</span>
          </div>

          <div class="m-pair-quick m-pair-quick-actions">
            <button
              type="button"
              class="m-sync-primary m-btn-primary m-pressable"
              disabled={busy}
              onclick={handleOpenScan}
            >
              扫码配对
            </button>
            <button
              type="button"
              class="m-chip-btn m-pressable"
              disabled={busy}
              onclick={handleUsbPair}
            >
              USB 一键配对
            </button>
            <button
              type="button"
              class="m-chip-btn m-pressable"
              disabled={busy || discovering}
              onclick={handleDiscoverCompanions}
            >
              {discovering ? '正在搜索附近的电脑…' : '搜索附近的电脑'}
            </button>
          </div>
          <p class="m-sync-meta">
            扫描电脑端「设置 → 局域网伴侣」显示的二维码即可自动配对。也可以点「USB 一键配对」（需已建立 adb reverse），或搜索附近的电脑后在电脑端点击允许。
          </p>

          {#if discovered.length > 0}
            <div class="m-pair-quick" role="list" aria-label="发现的电脑">
              {#each discovered as item (item.serverId + item.url)}
                <button
                  type="button"
                  class="m-chip-btn m-pressable"
                  disabled={busy}
                  onclick={() => handleQuickPair(item.url, 'lan', item.serverName)}
                >
                  {item.serverName} · {item.url}
                </button>
              {/each}
            </div>
          {/if}
          {#if discoveryMessage}
            <p class="m-sync-meta" role="status">{discoveryMessage}</p>
          {/if}
          {#if quickPairWaiting}
            <div class="m-pair-quick" role="status">
              <span class="m-sync-meta">
                等待电脑端确认：{quickPairWaiting.label}（电脑端「设置 → 局域网伴侣」→ 允许）
              </span>
              <button
                type="button"
                class="m-chip-btn m-pressable"
                onclick={handleCancelQuickPair}
              >
                取消配对请求
              </button>
            </div>
          {/if}

          <form class="m-pair-form" onsubmit={handlePairSubmit}>
            <label class="m-field">
              <span>电脑地址或配对串（也可用系统相机扫码后粘贴）</span>
              <input
                type="text"
                placeholder="粘贴配对串，或填写 Wi-Fi 地址 192.168.1.8:5202 / USB 127.0.0.1:5202"
                bind:value={pairAddress}
                oninput={handlePairAddressEvent}
                required
              />
            </label>
            {#if pairInputNotice}
              <span class="m-sync-meta">{pairInputNotice}</span>
            {/if}
            <div class="m-pair-row">
              <label class="m-field">
                <span>6 位配对码</span>
                <input
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  placeholder="粘贴配对串可留空"
                  bind:value={pairPin}
                />
              </label>
              <label class="m-field">
                <span>本机名称</span>
                <input type="text" maxlength="40" bind:value={deviceName} />
              </label>
            </div>
            <div class="m-pair-quick">
              <button
                type="button"
                class="m-chip-btn m-pressable"
                onclick={fillUsbAddress}
              >
                填入 USB 直连地址
              </button>
              <span class="m-sync-meta">无法使用相机扫码时，可用系统相机扫描电脑端二维码后复制配对串粘贴</span>
            </div>
            <button
              type="submit"
              class="m-sync-primary m-btn-primary m-pressable"
              disabled={busy}
            >
              {busyAction === 'pair' ? '正在配对连接…' : '配对并连接电脑'}
            </button>
          </form>

          {#if errorMessage}
            <p class="m-sync-msg is-err" role="alert">{errorMessage}</p>
          {:else if statusMessage}
            <p class="m-sync-msg is-ok" role="status">{statusMessage}</p>
          {/if}

          {#if pairDiagnostics}
            <details class="m-sync-msg is-err">
              <summary>展开配对失败排查（尝试的 URL 与具体报错）</summary>
              <div class="m-sync-meta">
                {#if pairDiagnostics.attemptedUrls.length > 0}
                  <p class="m-sync-meta">
                    尝试的 URL：<code class="m-sync-code">{pairDiagnostics.attemptedUrls.join('、')}</code>
                  </p>
                {/if}
                <p class="m-sync-meta">具体报错：{pairDiagnostics.rawError}</p>
                {#if pairDiagnostics.hints.length > 0}
                  <ul class="m-sync-meta">
                    {#each pairDiagnostics.hints as hint (hint)}
                      <li>{hint}</li>
                    {/each}
                  </ul>
                {/if}
              </div>
            </details>
          {/if}
        {:else}
          <div class="m-hero-top">
            <div class="m-hero-title-wrap">
              <h3 id="m-sync-status-title" class="m-sync-card-title">{clientConfig.serverName}</h3>
              <span class="m-sync-pill" class:is-offline={realtimeState.status === 'offline'}>
                {#if latencyMs !== null}
                  {endpointBadge(activeEndpoint)} · {latencyMs}ms
                {:else if realtimeState.status === 'offline'}
                  未连通（上次：{endpointBadge(activeEndpoint)}）
                {:else}
                  {endpointBadge(activeEndpoint)}
                {/if}
              </span>
            </div>
            <button
              type="button"
              class="m-chip-btn m-pressable"
              onclick={handleUnpair}
            >
              解除配对
            </button>
          </div>

          <div class="m-channel-row" role="group" aria-label="连接通道">
            {#each CHANNEL_BADGES as badge (badge.key)}
              <span
                class="m-channel-badge"
                class:is-active={activeChannelKey === badge.key}
                class:is-online={badge.key === 'p2p' && Boolean(p2pTunnel?.connected)}
              >
                {badge.label}
              </span>
            {/each}
            {#if p2pLabel}
              <span class="m-channel-note">P2P：{p2pLabel}</span>
            {/if}
          </div>

          <p class="m-sync-meta">
            实时同步：{realtimeStatusLabel(realtimeState)} · 上次同步：{formatTime(realtimeState.lastSyncAt ?? clientConfig.lastSyncAt)}
          </p>
          {#if realtimeState.lastSummary}
            <p class="m-sync-meta" data-sync-summary="true">
              最近一次同步：推送 {realtimeState.lastSummary.pushedRows} 条 · 拉取 {realtimeState.lastSummary.pulledRows} 条{#if (realtimeState.lastSummary.conflicts ?? 0) > 0} · 合并冲突 {realtimeState.lastSummary.conflicts} 条{/if}{#if realtimeState.lastSummary.epochReset} · 已重置旧库游标{/if}
            </p>
          {/if}
          {#if busyAction === 'sync'}
            <div class="m-progress-wrap" data-sync-progress="true">
              <div
                class="m-progress-bar"
                role="progressbar"
                aria-label="轻量同步进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={syncPercent ?? 0}
              >
                <div
                  class="m-progress-fill"
                  style:transform={`scaleX(${Math.max(0.04, (syncPercent ?? 15) / 100)})`}
                ></div>
              </div>
              <span class="m-sync-meta" role="status">{progressLabel || '正在同步轻量学习数据…'}</span>
            </div>
          {/if}

          <div class="m-caps-panel" data-capabilities-panel="true" aria-label="电脑能力状态">
            <div class="m-caps-head">
              <p class="m-caps-title">电脑能力状态</p>
              <button
                type="button"
                class="m-chip-btn m-pressable"
                data-capabilities-refresh="true"
                disabled={capabilitiesLoading}
                onclick={handleRefreshCapabilities}
              >
                {capabilitiesLoading ? '检测中…' : '刷新能力'}
              </button>
            </div>
            <p class="m-sync-meta">
              {#if capabilities}
                已亮起 {capabilityOnCount} / {CAPABILITY_ITEMS.length} 项
              {:else if capabilitiesLoading}
                正在检测电脑端能力…
              {:else}
                连上电脑后展示能力是否就绪
              {/if}
            </p>

            {#if capabilitiesError}
              <p class="m-caps-error" role="status">{capabilitiesError}</p>
            {/if}

            <div class="m-caps-grid" role="list">
              {#each CAPABILITY_ITEMS as item (item.key)}
                {@const enabled = capabilityEnabled(item.key)}
                <div
                  class="m-cap-item"
                  class:is-on={enabled}
                  data-capability={item.key}
                  data-enabled={enabled ? 'true' : 'false'}
                  role="listitem"
                >
                  <span class="m-cap-head">
                    <strong class="m-cap-name">{item.label}</strong>
                    <span class="m-cap-state">{capabilityStateLabel(item.key)}</span>
                  </span>
                  <span class="m-cap-detail">{capabilityDetail(item)}</span>
                </div>
              {/each}
            </div>
          </div>

          <div class="m-hero-actions">
            <button
              type="button"
              class="m-sync-primary m-btn-primary m-pressable"
              disabled={busy}
              onclick={handleSyncNow}
            >
              {#if busyAction === 'sync'}
                <span class="m-spin" aria-hidden="true"></span>
                {progressLabel || '正在同步…'}
              {:else}
                立即同步
              {/if}
            </button>
            <button
              type="button"
              class="m-btn-soft m-pressable"
              disabled={busy}
              onclick={handlePing}
            >
              {busyAction === 'ping' ? '检测中…' : '测速切换'}
            </button>
            <button
              type="button"
              class="m-btn-soft m-pressable"
              onclick={() => {
                androidBridge.haptic('selection');
                showChannels = !showChannels;
              }}
            >
              {showChannels ? '收起通道' : `通道 (${clientConfig.endpoints.length})`}
            </button>
          </div>

          <div class="m-switch-list">
            <div class="m-switch-row">
              <div class="m-switch-copy">
                <strong>自动实时同步轻量学习数据</strong>
                <span>生词、笔记、问答与课程目录</span>
              </div>
              <MobileSwitch
                label="自动实时同步轻量学习数据"
                checked={clientConfig.autoRealtimeSync !== false}
                onchange={handleAutoRealtimeToggle}
              />
            </div>
            <div class="m-switch-row">
              <div class="m-switch-copy">
                <strong>仅 Wi-Fi 下预缓存大体积原件</strong>
                <span>移动网络下大文件手动确认</span>
              </div>
              <MobileSwitch
                label="仅 Wi-Fi 下预缓存大体积原件"
                checked={clientConfig.wifiOnlyLargeFiles}
                onchange={handleWifiOnlyToggle}
              />
            </div>
          </div>

          {#if showChannels}
            <div class="m-channel-panel">
              <p class="m-sync-meta m-sync-code">当前地址：{activeEndpoint?.url ?? '未记录'}</p>
              <div class="m-channel-list">
                {#each clientConfig.endpoints as ep (ep.url)}
                  {@const isActive = activeEndpoint?.url === ep.url}
                  <div class="m-channel-item">
                    <span class="m-channel-badge is-static">{endpointBadge(ep)}</span>
                    <code class="m-sync-code">{ep.url}</code>
                    <button
                      type="button"
                      class="m-chip-btn m-pressable"
                      class:is-current={isActive}
                      disabled={busy}
                      onclick={() => handleSwitchChannel(ep.url)}
                    >
                      {isActive ? '当前通道' : '切换'}
                    </button>
                    {#if clientConfig.endpoints.length > 1 && ep.kind !== 'p2p'}
                      <button
                        type="button"
                        class="m-chip-btn m-pressable"
                        disabled={busy}
                        onclick={() => handleRemoveChannel(ep.url)}
                      >
                        移除
                      </button>
                    {/if}
                  </div>
                {/each}
              </div>
              <form class="m-channel-add" onsubmit={handleAddChannel}>
                <input
                  type="text"
                  aria-label="追加备用通道地址"
                  placeholder="追加备用通道，如 10.88.122.115:5202"
                  bind:value={newChannelUrl}
                />
                <button
                  type="submit"
                  class="m-chip-btn m-pressable"
                  disabled={busy}
                >
                  添加并切换
                </button>
              </form>
            </div>
          {/if}

          {#if errorMessage}
            <p class="m-sync-msg is-err" role="alert">{errorMessage}</p>
          {:else if statusMessage}
            <p class="m-sync-msg is-ok" role="status">{statusMessage}</p>
          {/if}
        {/if}
      </section>

      {#if clientConfig}
      <!-- 轻量同步概览 -->
      <section class="m-card m-sync-card m-overview-card" aria-labelledby="m-overview-title">
        <div class="m-card-head">
          <h3 id="m-overview-title" class="m-sync-card-title">轻量同步概览</h3>
          <span class="m-sync-pill" class:is-ok={Boolean(clientConfig) && realtimeState.status === 'idle'}>
            {clientConfig ? (realtimeState.enabled ? '实时双向' : '已暂停') : '未配对'}
          </span>
        </div>
        <div class="m-stat-grid">
          <div class="m-stat-box">
            <span class="m-stat-label">生词</span>
            <strong>{storageSummary?.lightweightWordCount ?? '—'}</strong>
          </div>
          <div class="m-stat-box">
            <span class="m-stat-label">笔记</span>
            <strong>{storageSummary?.lightweightNoteCount ?? '—'}</strong>
          </div>
          <div class="m-stat-box">
            <span class="m-stat-label">问答</span>
            <strong>{storageSummary?.lightweightInquiryCount ?? '—'}</strong>
          </div>
          <div class="m-stat-box">
            <span class="m-stat-label">课程</span>
            <strong>{storageSummary?.lightweightCourseCount ?? '—'}</strong>
          </div>
        </div>
        <p class="m-sync-meta">
          待推送 {realtimeState.pendingChanges} 条
          {#if catalog}
            · 电脑词库 {catalog.counts.words} 词 · 资料 {catalog.counts.articles} 份
          {/if}
        </p>
      </section>

      <!-- 按需拉取课件清单 -->
      <section class="m-card m-sync-card m-catalog-card" aria-labelledby="m-catalog-title">
        <div class="m-card-head">
          <div>
            <h3 id="m-catalog-title" class="m-sync-card-title">从电脑按需拉取课件</h3>
            <p class="m-sync-meta">
              {#if catalog}
                电脑共 {catalog.counts.articles} 份资料 · 本机已缓存 {localArticleIds.length} 份；未勾选资料 0 字节不占存储
              {:else if clientConfig}
                点击「刷新清单」读取电脑资料目录；大文件下载自动使用 3 并发 Range 分片
              {:else}
                配对电脑后即可按需勾选下载 PDF / 课件等大文件
              {/if}
            </p>
          </div>
          {#if clientConfig}
            <button
              type="button"
              class="m-chip-btn m-pressable"
              disabled={busy}
              onclick={handleRefreshCatalog}
            >
              {busyAction === 'catalog' ? '加载中…' : '刷新清单'}
            </button>
          {/if}
        </div>

        {#if !clientConfig}
          <p class="m-empty">配对电脑伴侣后，电脑上的课程课件与 PDF 会显示在这里，按需勾选即可下载到本机。</p>
        {:else}
          <div class="m-catalog-tools">
            <input
              type="search"
              class="m-search"
              aria-label="搜索电脑资料或课程名"
              placeholder="搜索电脑资料或课程名…"
              bind:value={searchQuery}
            />
            <div class="m-catalog-chips">
              <button
                type="button"
                class="m-filter-chip m-pressable"
                class:is-on={!onlyUncached}
                aria-pressed={!onlyUncached}
                onclick={() => {
                  androidBridge.haptic('selection');
                  onlyUncached = false;
                }}
              >
                全部
              </button>
              <button
                type="button"
                class="m-filter-chip m-pressable"
                class:is-on={onlyUncached}
                aria-pressed={onlyUncached}
                onclick={() => {
                  androidBridge.haptic('selection');
                  onlyUncached = true;
                }}
              >
                仅未缓存
              </button>
              <button type="button" class="m-filter-chip m-pressable" onclick={selectUncachedVisible}>
                勾选未缓存
              </button>
              <button type="button" class="m-filter-chip m-pressable" onclick={clearSelection}>
                清空勾选
              </button>
            </div>
          </div>

          {#if !catalog}
            <p class="m-empty">正在等待读取电脑资料清单，如果尚未加载请点击右上角「刷新清单」。</p>
          {:else if filteredItems.length === 0}
            <p class="m-empty">
              {catalog.counts.articles === 0 && catalog.pcMigrated === false
                ? '电脑端资料尚未同步到本地伴侣库，请在电脑端「设置 › 数据 › 局域网伴侣」点击「同步电脑资料给伴侣」后刷新清单。'
                : '当前筛选下没有资料。'}
            </p>
          {:else}
            <div class="m-catalog-list" role="list">
              {#each filteredItems as item (item.id)}
                {@const inLocal = localSet.has(item.id)}
                {@const checked = selectedIds.includes(item.id)}
                <div class="m-catalog-row" class:is-checked={checked} role="listitem">
                  <label class="m-catalog-main">
                    <input
                      type="checkbox"
                      checked={checked}
                      onchange={() => toggleSelect(item.id)}
                    />
                    <span class="m-catalog-info">
                      <strong>{item.title}</strong>
                      <span class="m-sync-meta">
                        {item.spaceName ? `${item.spaceName} · ` : ''}
                        {item.hasBinary ? '含原件' : '文本'} · 约 {formatBytes(item.sizeBytes)}
                      </span>
                    </span>
                  </label>
                  <div class="m-catalog-side">
                    {#if inLocal}
                      <span class="m-local-tag">本机已有</span>
                      <button
                        type="button"
                        class="m-chip-btn m-pressable"
                        disabled={busy}
                        onclick={() => handleEvictOne(item.id, item.title)}
                      >
                        清缓存
                      </button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}

          <div class="m-switch-row">
            <div class="m-switch-copy">
              <strong>下载所选资料的 PDF / 原件字节</strong>
              <span>关闭后仅同步文字摘要，进一步节省手机空间</span>
            </div>
            <MobileSwitch
              label="下载所选资料的 PDF 或原件字节"
              checked={downloadBinaries}
              onchange={handleDownloadBinariesToggle}
            />
          </div>

          {#if progressLabel || progressPercent !== null}
            <div class="m-progress-wrap">
              <div
                class="m-progress-bar"
                role="progressbar"
                aria-label="资料下载进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent ?? 0}
              >
                <div
                  class="m-progress-fill"
                  style:transform={`scaleX(${Math.max(0.04, (progressPercent ?? 0) / 100)})`}
                ></div>
              </div>
              <span class="m-sync-meta" role="status">{progressLabel}</span>
            </div>
          {/if}

          <div class="m-transfer-actions">
            <button
              type="button"
              class="m-sync-primary m-btn-primary m-pressable"
              disabled={busy || selectedIds.length === 0}
              onclick={handleDownloadSelected}
            >
              {#if busyAction === 'download'}
                {progressLabel || '正在下载…'}
              {:else if selectedIds.length > 0}
                下载已选（{selectedIds.length} 份 · {formatBytes(selectedBytes)}）
              {:else}
                请先勾选要下载的资料
              {/if}
            </button>
            <button
              type="button"
              class="m-btn-soft m-pressable"
              disabled={busy}
              onclick={triggerUpload}
            >
              {busyAction === 'upload' ? progressLabel || '正在传给电脑…' : '传照片 / 文件给电脑'}
            </button>
          </div>

          <input
            bind:this={fileInputEl}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.ppt,.pptx,.md,.markdown,.txt,.html,.htm,image/*"
            class="m-hidden-input"
            aria-label="选择要传给电脑的照片或文件"
            tabindex="-1"
            onchange={handleFilesSelected}
          />
        {/if}
      </section>
      {/if}

      <!-- 本机存储与缓存管理 -->
      <section class="m-card m-sync-card m-storage-card" aria-labelledby="m-storage-title">
        <div class="m-card-head">
          <div>
            <h3 id="m-storage-title" class="m-sync-card-title">本机存储与缓存管理</h3>
            <p class="m-sync-meta">只释放本机资料缓存，不删电脑原件</p>
          </div>
          {#if storageSummary}
            <span class="m-sync-pill" class:is-ok={storageSummary.orphanRecordCount === 0} class:is-warn={storageSummary.orphanRecordCount > 0}>
              {storageSummary.orphanRecordCount === 0 ? '结构正常' : `孤儿 ${storageSummary.orphanRecordCount} 条`}
            </span>
          {/if}
        </div>

        {#if storageSummary}
          <div class="m-stat-grid is-pair">
            <div class="m-stat-box">
              <span class="m-stat-label">本机已缓存资料</span>
              <strong>{storageSummary.cachedArticleCount} 份</strong>
            </div>
            <div class="m-stat-box">
              <span class="m-stat-label">PDF / 原件占用</span>
              <strong>{formatBytes(storageSummary.cachedMediaBytes)}</strong>
            </div>
          </div>
          <div class="m-storage-actions">
            <button
              type="button"
              class="m-btn-soft m-pressable"
              disabled={busy}
              onclick={handleRepair}
            >
              {storageSummary.orphanRecordCount > 0
                ? `清理 ${storageSummary.orphanRecordCount} 条孤儿缓存`
                : '自检孤儿缓存'}
            </button>
            {#if storageSummary.cachedArticleCount > 0}
              <button
                type="button"
                class="m-btn-danger m-pressable"
                disabled={busy}
                onclick={handleEvictAll}
              >
                清理全部资料缓存
              </button>
            {/if}
          </div>
        {:else}
          <p class="m-empty">正在统计本机缓存占用…</p>
        {/if}
      </section>
    </div>
  </div>
  {#if scanOpen}
    <MobileQrScanSheet onclose={handleCloseScan} onresult={handleScanResult} />
  {/if}
</section>

<style>
  .m-sync-wrap {
    width: 100%;
    max-width: 1080px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
  }

  .m-sync-head {
    padding: var(--m-space-2) 0 0;
  }

  .m-sync-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--m-ink);
  }

  .m-sync-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--m-space-4);
    align-items: start;
  }

  .m-sync-layout > .m-sync-hero {
    order: 1;
  }

  .m-sync-layout > .m-catalog-card {
    order: 2;
  }

  .m-sync-layout > .m-overview-card {
    order: 3;
  }

  .m-sync-layout > .m-storage-card {
    order: 4;
  }

  .m-sync-hero,
  .m-sync-card {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
  }

  .m-sync-card-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-sync-meta {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
    word-break: break-word;
  }

  .m-sync-code {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
  }

  .m-sync-pill {
    flex-shrink: 0;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    white-space: nowrap;
  }

  .m-sync-pill.is-offline {
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
  }

  .m-sync-pill.is-ok {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-sync-pill.is-warn {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-pair-head,
  .m-card-head,
  .m-hero-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-hero-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .m-pair-form {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-pair-row {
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

  .m-field input,
  .m-search,
  .m-channel-add input {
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

  .m-field input:focus,
  .m-search:focus,
  .m-channel-add input:focus {
    border-color: var(--m-accent);
    background: var(--m-surface);
  }

  .m-pair-quick {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
    flex-wrap: wrap;
  }

  .m-pair-quick-actions .m-sync-primary {
    flex: 1 1 auto;
  }

  .m-channel-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-channel-badge {
    padding: 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    transition:
      background-color 200ms var(--m-ease-smooth),
      color 180ms ease,
      border-color 180ms ease;
  }

  .m-channel-badge.is-active {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .m-channel-badge.is-online {
    background: var(--m-success-wash);
    border-color: color-mix(in srgb, var(--m-success) 30%, transparent);
    color: var(--m-success);
  }

  .m-channel-badge.is-static {
    flex-shrink: 0;
  }

  .m-channel-note {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-hero-actions,
  .m-transfer-actions,
  .m-storage-actions {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
    flex-wrap: wrap;
  }

  .m-caps-panel {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding: 8px;
    border-radius: var(--m-radius-md);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
  }

  .m-caps-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-caps-title {
    margin: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-caps-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .m-cap-item {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface);
    transition:
      border-color 180ms ease,
      background-color 180ms ease;
  }

  .m-cap-item.is-on {
    border-color: color-mix(in srgb, var(--m-success) 32%, transparent);
    background: color-mix(in srgb, var(--m-success-wash) 70%, var(--m-surface-solid));
  }

  .m-cap-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .m-cap-name {
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.35;
    color: var(--m-ink);
    min-width: 0;
  }

  .m-cap-state {
    flex-shrink: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
    white-space: nowrap;
  }

  .m-cap-item.is-on .m-cap-state {
    color: var(--m-success);
  }

  .m-cap-detail {
    font-size: var(--m-type-meta);
    line-height: 1.4;
    color: var(--m-ink-3);
    overflow-wrap: anywhere;
  }

  .m-cap-item.is-on .m-cap-detail {
    color: var(--m-ink-2);
  }

  .m-caps-error {
    margin: 0;
    font-size: var(--m-type-meta);
    line-height: 1.45;
    color: var(--m-danger);
  }

  .m-sync-primary,
  .m-btn-soft,
  .m-btn-danger {
    min-height: 42px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    font-size: var(--m-type-meta);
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

  .m-sync-primary {
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    border: none;
    box-shadow: var(--m-btn-primary-shadow);
    flex: 0 1 auto;
  }

  .m-btn-soft {
    background: var(--m-btn-soft-bg);
    border: none;
    color: var(--m-btn-soft-fg);
  }

  .m-btn-danger {
    background: var(--m-danger-wash);
    border: none;
    color: var(--m-danger);
  }

  .m-sync-primary:active:not(:disabled),
  .m-btn-soft:active:not(:disabled),
  .m-btn-danger:active:not(:disabled) {
    transform: scale(0.972);
  }

  .m-sync-primary:disabled,
  .m-btn-soft:disabled,
  .m-btn-danger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-spin {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, currentColor 28%, transparent);
    border-top-color: currentColor;
    animation: m-spin 0.8s linear infinite;
  }

  @keyframes m-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .m-chip-btn {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      transform var(--m-dur-snappy) var(--m-ease-snappy),
      background-color 180ms ease,
      opacity 180ms ease;
  }

  .m-chip-btn.is-current {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .m-chip-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .m-chip-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-switch-list {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
    padding: 8px 16px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
  }

  .m-switch-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0px;
  }

  .m-switch-copy strong {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-switch-copy span {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.45;
  }

  .m-channel-panel {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
  }

  .m-channel-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-channel-item {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-channel-item .m-sync-code {
    flex: 1;
    min-width: 120px;
  }

  .m-channel-add {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-channel-add input {
    flex: 1;
    min-width: 160px;
  }

  .m-sync-msg {
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    font-size: var(--m-type-meta);
    line-height: 1.45;
  }

  .m-sync-msg.is-ok {
    background: var(--m-accent-wash);
    color: var(--m-ink);
  }

  .m-sync-msg.is-err {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-stat-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--m-space-2);
  }

  .m-stat-box {
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-stat-label {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-stat-box strong {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-empty {
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-catalog-tools {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-catalog-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-filter-chip {
    min-height: 34px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      transform var(--m-dur-snappy) var(--m-ease-snappy);
  }

  .m-filter-chip.is-on {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .m-filter-chip:active {
    transform: scale(0.97);
  }

  .m-catalog-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 340px;
    overflow-y: auto;
    padding-right: 0;
  }

  .m-catalog-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    transition: border-color 180ms ease, background-color 180ms ease;
  }

  .m-catalog-row.is-checked {
    border-color: var(--m-accent-soft);
    background: var(--m-accent-wash);
  }

  .m-catalog-main {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }

  .m-catalog-main input[type='checkbox'] {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    accent-color: var(--m-accent);
  }

  .m-catalog-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-catalog-info strong {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-catalog-side {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-local-tag {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-success-wash);
    color: var(--m-success);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-progress-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-progress-bar {
    height: 8px;
    border-radius: 999px;
    background: var(--m-surface-muted);
    overflow: hidden;
  }

  .m-progress-fill {
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: var(--m-accent);
    transform-origin: left center;
    transition: transform 180ms linear;
    will-change: transform;
  }

  .m-hidden-input {
    display: none;
  }

  @media (min-width: 600px) {
    .m-stat-grid:not(.is-pair) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .m-sync-layout {
      grid-template-columns: minmax(0, 1fr) var(--m-side-pane);
      column-gap: var(--m-pane-gap);
    }

    .m-sync-layout.is-paired > .m-sync-hero {
      grid-column: 1 / -1;
      grid-row: 1;
    }

    .m-sync-layout.is-paired > .m-overview-card {
      grid-column: 1;
      grid-row: 2;
    }

    .m-sync-layout.is-paired > .m-storage-card {
      grid-column: 1;
      grid-row: 3;
    }

    .m-sync-layout.is-paired > .m-catalog-card {
      grid-column: 2;
      grid-row: 2 / span 2;
    }

    .m-sync-layout.is-unpaired > .m-sync-hero {
      grid-column: 1;
      grid-row: 1;
    }

    .m-sync-layout.is-unpaired > .m-storage-card {
      grid-column: 2;
      grid-row: 1;
    }
  }

  @media (min-width: 840px) and (min-aspect-ratio: 23/20) {
    .m-stat-grid:not(.is-pair) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .m-catalog-list {
      max-height: 480px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-spin {
      animation: none;
    }

    .m-sync-primary:active:not(:disabled),
    .m-btn-soft:active:not(:disabled),
    .m-btn-danger:active:not(:disabled),
    .m-chip-btn:active:not(:disabled),
    .m-filter-chip:active {
      transform: none;
    }
  }
</style>
