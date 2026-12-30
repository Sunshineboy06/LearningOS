<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../Icon.svelte';
  import { isAndroidShellActive } from '../../android/platform';
  import {
    ANDROID_SYNC_POLICY,
    addCompanionEndpoint,
    approveCompanionPairRequest,
    clearCompanionConfig,
    encodeQrMatrix,
    evictAllLocalArticleCaches,
    evictLocalArticleCache,
    fetchCompanionCatalog,
    getAndroidP2pTunnelStatus,
    getAndroidRealtimeSyncState,
    getAndroidStorageSummary,
    getCompanionConfig,
    getCompanionServerStatus,
    getDataBackendStatus,
    listCompanionPairRequests,
    listLocalArticleIds,
    migrateToLocalService,
    onAndroidRealtimeSyncState,
    onCompanionChanged,
    pairWithCompanion,
    qrMatrixPath,
    refreshCompanionConnection,
    rejectCompanionPairRequest,
    removeCompanionEndpoint,
    repairAndroidLocalCache,
    revokeCompanionDevice,
    sendFileToCompanion,
    startCompanionPairing,
    stopAndroidP2pTunnel,
    switchCompanionEndpoint,
    syncLightweightWithCompanion,
    syncSelectedFromCompanion,
    toggleCompanionP2p,
    toggleCompanionServer,
    updateCompanionPrefs,
    type AndroidP2pTunnelStatus,
    type AndroidRealtimeSyncState,
    type AndroidStorageSummary,
    type CompanionCatalog,
    type CompanionClientConfig,
    type CompanionEndpoint,
    type CompanionPairQrPayload,
    type CompanionPendingPairRequest,
    type CompanionServerStatus,
    type DataBackendStatus
  } from '../../lib';

  const isAndroid = isAndroidShellActive();

  // Desktop-side state
  let serverStatus = $state<CompanionServerStatus | null>(null);
  let backendStatus = $state<DataBackendStatus | null>(null);
  let migratingPc = $state(false);
  let pcNotice = $state('');
  let serverBusy = $state(false);
  let serverError = $state('');
  let pairPayload = $state<CompanionPairQrPayload | null>(null);
  let pairSecondsLeft = $state(0);
  let copiedPair = $state(false);
  let pairRequests = $state<CompanionPendingPairRequest[]>([]);
  let pairRequestBusyId = $state('');
  let pairRequestTimer: ReturnType<typeof setInterval> | null = null;

  // Android-side state
  let clientConfig = $state<CompanionClientConfig | null>(getCompanionConfig());
  let realtimeState = $state<AndroidRealtimeSyncState>(getAndroidRealtimeSyncState());
  let storageSummary = $state<AndroidStorageSummary | null>(null);
  let showPolicy = $state(false);
  let pairAddress = $state('');
  let pairPin = $state('');
  let deviceName = $state(
    typeof window !== 'undefined' && Math.max(window.innerWidth, window.innerHeight) >= 840
      ? 'Android 平板'
      : 'Android 手机'
  );
  let clientBusy = $state(false);
  let catalogBusy = $state(false);
  let transferBusy = $state(false);
  let clientMessage = $state('');
  let clientError = $state('');
  let progressLabel = $state('');
  let transferPercent = $state<number | null>(null);
  let latencyMs = $state<number | null>(null);
  let fileInputEl = $state<HTMLInputElement | null>(null);

  // Multi-channel endpoint manager (Wi-Fi LAN / USB / Built-in P2P / VPN)
  let showChannels = $state(false);
  let newChannelUrl = $state('');
  let p2pTunnelStatus = $state<AndroidP2pTunnelStatus | null>(null);
  let showPcP2pPeers = $state(false);
  let pcP2pPeersInput = $state('');

  // Selective sync catalog state
  let catalog = $state<CompanionCatalog | null>(null);
  let localArticleIds = $state<Set<string>>(new Set());
  let selectedIds = $state<Set<string>>(new Set());
  let catalogQuery = $state('');
  let courseFilter = $state<string>('all');
  let downloadBinaries = $state(true);

  let pairTimer: ReturnType<typeof setInterval> | null = null;

  const activeDevices = $derived(
    (serverStatus?.devices ?? []).filter((device) => !device.revokedAt)
  );

  const pairQr = $derived.by(() => {
    if (!pairPayload) return null;
    try {
      const matrix = encodeQrMatrix(JSON.stringify(pairPayload));
      return { size: matrix.size + 8, path: qrMatrixPath(matrix) };
    } catch {
      return null;
    }
  });

  function isDeviceOnline(lastSeenAt?: number | null): boolean {
    return typeof lastSeenAt === 'number' && Date.now() - lastSeenAt <= 120_000;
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

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatSpeed(bytesPerSec?: number): string {
    if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
    if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
    return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
  }

  function endpointBadge(ep?: CompanionEndpoint): string {
    if (!ep) return '未连接';
    if (ep.kind === 'p2p') return '内置 P2P 跨网段';
    try {
      const host = new URL(ep.url).hostname;
      if (host === '127.0.0.1' || host === 'localhost') return 'USB 直连';
    } catch { /* ignore */ }
    return ep.kind === 'vpn' ? '跨网段 VPN' : '局域网 Wi-Fi';
  }

  function realtimeStatusLabel(st: AndroidRealtimeSyncState): string {
    if (!st.enabled) return '已暂停自动同步（可手动点击同步）';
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

  function tierBadge(tier: string): string {
    if (tier === 'realtime-rw') return '实时双向';
    if (tier === 'realtime-ro') return '实时下发';
    if (tier === 'manual-heavy') return '手动勾选';
    return '仅本机';
  }

  const filteredItems = $derived.by(() => {
    if (!catalog) return [];
    const q = catalogQuery.trim().toLowerCase();
    return catalog.items.filter((item) => {
      if (courseFilter === 'uncategorized' && item.spaceId) return false;
      if (courseFilter !== 'all' && courseFilter !== 'uncategorized' && item.spaceId !== courseFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.spaceName ?? '').toLowerCase().includes(q)
      );
    });
  });

  const selectedBytes = $derived.by(() => {
    if (!catalog || selectedIds.size === 0) return 0;
    let total = 0;
    for (const item of catalog.items) {
      if (selectedIds.has(item.id)) total += item.sizeBytes;
    }
    return total;
  });

  async function refreshAndroidStorage() {
    if (!isAndroid) return;
    try {
      const [summary, ids] = await Promise.all([
        getAndroidStorageSummary(),
        listLocalArticleIds()
      ]);
      storageSummary = summary;
      localArticleIds = ids;
    } catch {
      // ignore storage probe failures
    }
  }

  async function loadServerStatus() {
    if (isAndroid) return;
    serverBusy = true;
    serverError = '';
    try {
      const [status, backend] = await Promise.all([
        getCompanionServerStatus(),
        getDataBackendStatus().catch(() => null)
      ]);
      serverStatus = status;
      backendStatus = backend;
      if (status.p2p?.peers) {
        pcP2pPeersInput = status.p2p.peers.join(', ');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('未找到请求的资源') || raw.includes('404')) {
        serverError = '当前连接的本地数据服务为旧版本（尚未包含伴侣接口），请重启 Learning OS 桌面端后点击「重新检测」。';
      } else {
        serverError = raw || '当前仅在使用本地数据服务时可开启局域网伴侣';
      }
      serverStatus = null;
    } finally {
      serverBusy = false;
    }
  }

  async function ensurePcDataSyncedToService(): Promise<boolean> {
    const backend = await getDataBackendStatus().catch(() => null);
    backendStatus = backend;
    if (!backend || !backend.serviceAvailable) return true;
    if (backend.kind === 'local-service' && backend.migratedAt) return true;
    migratingPc = true;
    pcNotice = '正在将电脑端的课程、书架资料与生词本同步到本地伴侣库…';
    try {
      const report = await migrateToLocalService({
        onProgress: (p) => {
          pcNotice = `正在同步电脑资料给伴侣（${p.table} ${p.done}/${p.total}）…`;
        }
      });
      backendStatus = await getDataBackendStatus().catch(() => backendStatus);
      if (!report.ok) {
        serverError = report.error || '电脑资料同步到本地服务未完成，请稍后重试';
        pcNotice = '';
        return false;
      }
      pcNotice = '电脑资料已同步到本地伴侣库，平板现在刷新清单即可看到全部课程与资料';
      return true;
    } finally {
      migratingPc = false;
    }
  }

  async function loadPairRequests() {
    if (isAndroid || !serverStatus?.enabled) {
      pairRequests = [];
      return;
    }
    try {
      pairRequests = await listCompanionPairRequests();
    } catch {
      // keep the previous list on transient loopback failures
    }
  }

  async function handlePairRequestDecision(id: string, approve: boolean) {
    if (pairRequestBusyId) return;
    pairRequestBusyId = id;
    serverError = '';
    try {
      const request = approve
        ? await approveCompanionPairRequest(id)
        : await rejectCompanionPairRequest(id);
      pairRequests = pairRequests.filter((item) => item.id !== id);
      pcNotice = approve
        ? `已允许「${request.deviceName}」配对，设备将自动连接`
        : `已拒绝「${request.deviceName}」的配对请求`;
      await loadPairRequests();
      serverStatus = await getCompanionServerStatus();
    } catch (err) {
      serverError = err instanceof Error ? err.message : '处理配对请求失败';
    } finally {
      pairRequestBusyId = '';
    }
  }

  async function handleToggleServer(enabled: boolean) {
    serverBusy = true;
    serverError = '';
    try {
      if (enabled) {
        await ensurePcDataSyncedToService();
      }
      serverStatus = await toggleCompanionServer(enabled);
      if (!enabled) {
        pairPayload = null;
        pairRequests = [];
      } else {
        void loadPairRequests();
      }
    } catch (err) {
      serverError = err instanceof Error ? err.message : '切换局域网伴侣失败';
    } finally {
      serverBusy = false;
    }
  }

  async function handleStartPairing() {
    serverBusy = true;
    serverError = '';
    try {
      await ensurePcDataSyncedToService();
      const payload = await startCompanionPairing();
      pairPayload = payload;
      serverStatus = await getCompanionServerStatus();
      updatePairCountdown();
    } catch (err) {
      serverError = err instanceof Error ? err.message : '生成配对码失败';
    } finally {
      serverBusy = false;
    }
  }

  function updatePairCountdown() {
    if (pairTimer) clearInterval(pairTimer);
    if (!pairPayload) {
      pairSecondsLeft = 0;
      return;
    }
    const tick = () => {
      if (!pairPayload) return;
      const left = Math.max(0, Math.ceil((pairPayload.expiresAt - Date.now()) / 1000));
      pairSecondsLeft = left;
      if (left <= 0) {
        pairPayload = null;
        if (pairTimer) clearInterval(pairTimer);
        pairTimer = null;
      }
    };
    tick();
    pairTimer = setInterval(tick, 1000);
  }

  async function copyPairString() {
    if (!pairPayload) return;
    try {
      await navigator.clipboard?.writeText(JSON.stringify(pairPayload));
      copiedPair = true;
      setTimeout(() => (copiedPair = false), 1500);
    } catch {
      copiedPair = false;
    }
  }

  async function handleToggleP2p(enabled: boolean) {
    serverBusy = true;
    serverError = '';
    try {
      serverStatus = await toggleCompanionP2p({ enabled });
      pcNotice = enabled
        ? '已开启内置跨网段 P2P 加密穿透（EasyTier 无 TUN），手机/平板跨 Wi-Fi 或 4G 均可自动直连'
        : '已关闭跨网段 P2P 穿透（局域网 Wi-Fi 与 USB 不受影响）';
    } catch (err) {
      serverError = err instanceof Error ? err.message : '切换跨网段 P2P 失败';
    } finally {
      serverBusy = false;
    }
  }

  async function handleSaveP2pPeers(e: Event) {
    e.preventDefault();
    const peers = pcP2pPeersInput
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!peers.length) {
      serverError = '请至少填写一个打洞节点地址（如 udp://host:11010）';
      return;
    }
    serverBusy = true;
    serverError = '';
    try {
      serverStatus = await toggleCompanionP2p({ peers, enabled: true });
      pcP2pPeersInput = serverStatus.p2p?.peers?.join(', ') ?? pcP2pPeersInput;
      pcNotice = '已保存跨网段 P2P 打洞节点并自动重连';
    } catch (err) {
      serverError = err instanceof Error ? err.message : '保存打洞节点失败';
    } finally {
      serverBusy = false;
    }
  }

  async function handleRevoke(deviceId: string) {
    serverBusy = true;
    serverError = '';
    try {
      await revokeCompanionDevice(deviceId);
      serverStatus = await getCompanionServerStatus();
    } catch (err) {
      serverError = err instanceof Error ? err.message : '吊销设备失败';
    } finally {
      serverBusy = false;
    }
  }

  // Android actions
  async function loadCatalog() {
    if (!getCompanionConfig()) return;
    catalogBusy = true;
    clientError = '';
    try {
      const [cat, p2pSt] = await Promise.all([
        fetchCompanionCatalog(),
        getAndroidP2pTunnelStatus()
      ]);
      catalog = cat;
      p2pTunnelStatus = p2pSt;
      clientConfig = getCompanionConfig();
      await refreshAndroidStorage();
    } catch (err) {
      clientError = err instanceof Error ? err.message : '无法读取电脑资料清单';
    } finally {
      catalogBusy = false;
    }
  }

  async function handlePairSubmit(e: Event) {
    e.preventDefault();
    clientBusy = true;
    clientError = '';
    clientMessage = '';
    try {
      const cfg = await pairWithCompanion({
        rawOrUrl: pairAddress,
        pin: pairPin,
        deviceName
      });
      clientConfig = cfg;
      pairPin = '';
      clientMessage = `已连接到 ${cfg.serverName}，正在同步轻量学习数据并加载电脑资料清单（大文件需手动勾选）…`;
      await syncLightweightWithCompanion({ quiet: true });
      await loadCatalog();
      if (catalog) {
        clientMessage = `已连接到 ${cfg.serverName}：轻量学习数据已实时同步，电脑共有 ${catalog.counts.articles} 份资料可按需勾选`;
      }
    } catch (err) {
      clientError = err instanceof Error ? err.message : '配对失败，请核对地址与配对码';
    } finally {
      clientBusy = false;
    }
  }

  async function handlePing() {
    clientBusy = true;
    clientError = '';
    clientMessage = '';
    try {
      const res = await refreshCompanionConnection({ force: true });
      clientConfig = getCompanionConfig();
      p2pTunnelStatus = await getAndroidP2pTunnelStatus();
      if (!res) {
        latencyMs = null;
        clientError = '暂未连通电脑端，请检查局域网 Wi-Fi、USB 转发或内置 P2P 跨网段开关';
      } else {
        latencyMs = res.latencyMs;
        clientMessage = `已连通 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
        await loadCatalog();
      }
    } catch (err) {
      clientError = err instanceof Error ? err.message : '连接检测失败';
      clientConfig = getCompanionConfig();
    } finally {
      clientBusy = false;
    }
  }

  async function handleSyncLightweightNow() {
    clientBusy = true;
    clientError = '';
    clientMessage = '';
    progressLabel = '同步轻量学习数据…';
    try {
      const summary = await syncLightweightWithCompanion({
        quiet: false,
        onProgress: (p) => {
          progressLabel = p.label ?? '同步轻量数据…';
        }
      });
      clientConfig = getCompanionConfig();
      await refreshAndroidStorage();
      progressLabel = '';
      if (summary) {
        clientMessage = `轻量数据同步完成（${endpointBadge(summary.endpoint)}）：推送 ${summary.pushedRows} 条，拉取 ${summary.pulledRows} 条（大文件未改动）`;
      }
    } catch (err) {
      progressLabel = '';
      clientError = err instanceof Error ? err.message : '轻量同步失败';
    } finally {
      clientBusy = false;
    }
  }

  function toggleSelectItem(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedIds = next;
  }

  function selectUnsyncedVisible() {
    const next = new Set(selectedIds);
    for (const item of filteredItems) {
      if (!localArticleIds.has(item.id)) next.add(item.id);
    }
    selectedIds = next;
  }

  function clearSelection() {
    selectedIds = new Set();
  }

  async function handleSyncSelected() {
    if (selectedIds.size === 0) {
      clientError = '请先在下方资料目录中勾选至少 1 份要下载到本机的资料（轻量数据已自动实时同步）';
      return;
    }
    clientBusy = true;
    clientError = '';
    clientMessage = '';
    progressLabel = '准备同步所选资料…';
    transferPercent = null;
    try {
      const ids = [...selectedIds];
      const summary = await syncSelectedFromCompanion({
        articleIds: ids,
        syncLearningData: true,
        downloadBinaries,
        onProgress: (p) => {
          progressLabel = p.label ?? `同步中 ${p.done}/${p.total}`;
          if (p.totalBytes && p.totalBytes > 0 && p.loadedBytes !== undefined) {
            transferPercent = Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100));
          }
        }
      });
      clientConfig = getCompanionConfig();
      await refreshAndroidStorage();
      selectedIds = new Set();
      progressLabel = '';
      transferPercent = null;
      const speedDetail =
        summary.transferredBytes && summary.transferDurationMs
          ? ` · 共传输 ${formatBytes(summary.transferredBytes)}，耗时 ${(summary.transferDurationMs / 1000).toFixed(1)}s，均速 ${formatSpeed(summary.avgSpeedBytesPerSec)}`
          : '';
      clientMessage = `已同步 ${ids.length} 份勾选资料（${endpointBadge(summary.endpoint)}）${speedDetail}`;
    } catch (err) {
      progressLabel = '';
      transferPercent = null;
      clientError = err instanceof Error ? err.message : '同步失败，本地资料已安全保留';
    } finally {
      clientBusy = false;
    }
  }

  async function handleEvictLocal(articleId: string, title: string) {
    clientBusy = true;
    clientError = '';
    try {
      await evictLocalArticleCache(articleId);
      await refreshAndroidStorage();
      clientMessage = `已释放本机缓存：《${title}》（电脑原件与本机生词/笔记不受影响）`;
    } catch (err) {
      clientError = err instanceof Error ? err.message : '清理缓存失败';
    } finally {
      clientBusy = false;
    }
  }

  async function handleEvictAllLocal() {
    clientBusy = true;
    clientError = '';
    try {
      const res = await evictAllLocalArticleCaches();
      await refreshAndroidStorage();
      clientMessage = `已释放本机全部 ${res.evictedArticles} 份资料缓存（回收 ${formatBytes(res.reclaimedBytes)}），生词/笔记/问答与电脑原件均完整保留`;
    } catch (err) {
      clientError = err instanceof Error ? err.message : '清空资料缓存失败';
    } finally {
      clientBusy = false;
    }
  }

  async function handleRepairLocalCache() {
    clientBusy = true;
    clientError = '';
    try {
      const report = await repairAndroidLocalCache();
      await refreshAndroidStorage();
      const total =
        report.removedOrphanSummaries +
        report.removedOrphanBlobs +
        report.removedOrphanPages +
        report.removedOrphanObjects;
      clientMessage =
        total === 0
          ? '本机数据自检通过：无孤儿缓存或残片，数据结构干净一致'
          : `已清理 ${total} 条孤儿缓存记录（回收 ${formatBytes(report.reclaimedBytes)}），数据结构已恢复一致`;
    } catch (err) {
      clientError = err instanceof Error ? err.message : '本机缓存自检失败';
    } finally {
      clientBusy = false;
    }
  }

  async function handleAddChannel(e: Event) {
    e.preventDefault();
    if (!newChannelUrl.trim()) return;
    clientError = '';
    clientBusy = true;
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
        clientMessage = `已切换到 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
        await loadCatalog();
      }
    } catch (err) {
      clientError = err instanceof Error ? err.message : '通道添加或连接失败';
    } finally {
      clientBusy = false;
    }
  }

  async function handleSwitchChannel(url: string) {
    clientBusy = true;
    clientError = '';
    clientMessage = '';
    try {
      const res = await switchCompanionEndpoint(url);
      clientConfig = getCompanionConfig();
      p2pTunnelStatus = await getAndroidP2pTunnelStatus();
      latencyMs = res.latencyMs;
      clientMessage = `已切换到 ${endpointBadge(res.endpoint)}（${res.endpoint.url} · ${res.latencyMs}ms）`;
      await loadCatalog();
    } catch (err) {
      p2pTunnelStatus = await getAndroidP2pTunnelStatus();
      clientError = err instanceof Error ? err.message : '切换通道失败';
    } finally {
      clientBusy = false;
    }
  }

  async function handleQuickAddUsb() {
    newChannelUrl = '127.0.0.1:5202';
    await handleAddChannel(new Event('submit'));
  }

  function handleRemoveChannel(url: string) {
    clientConfig = removeCompanionEndpoint(url);
  }

  function triggerFilePicker() {
    fileInputEl?.click();
  }

  async function handleFileSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    transferBusy = true;
    clientError = '';
    clientMessage = '';
    try {
      const titles: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        progressLabel = `正在传给电脑 (${i + 1}/${files.length})：${file.name || '图片'}…`;
        const res = await sendFileToCompanion(file);
        titles.push(res.title);
      }
      progressLabel = '';
      clientConfig = getCompanionConfig();
      await loadCatalog();
      clientMessage = `已传给电脑并入书架：${titles.join('、')}`;
    } catch (err) {
      progressLabel = '';
      clientError = err instanceof Error ? err.message : '文件传输失败，文件已保存在本地书架';
    } finally {
      transferBusy = false;
    }
  }

  function handleAutoRealtimeToggle(checked: boolean) {
    clientConfig = updateCompanionPrefs({ autoRealtimeSync: checked });
  }

  function handleWifiOnlyToggle(checked: boolean) {
    clientConfig = updateCompanionPrefs({ wifiOnlyLargeFiles: checked });
  }

  function handleUnpair() {
    void stopAndroidP2pTunnel();
    clearCompanionConfig();
    clientConfig = null;
    p2pTunnelStatus = null;
    catalog = null;
    selectedIds = new Set();
    latencyMs = null;
    clientMessage = '已解除与电脑端的配对（本机已缓存的资料与生词仍保留）';
    clientError = '';
  }

  onMount(() => {
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubCfg = onCompanionChanged(() => {
      clientConfig = getCompanionConfig();
    });
    const unsubRt = onAndroidRealtimeSyncState((st) => {
      const prevStatus = realtimeState.status;
      const prevSyncAt = realtimeState.lastSyncAt;
      realtimeState = st;
      if (isAndroid && st.status === 'idle' && st.lastSyncAt && !st.lastError) {
        if (clientError) clientError = '';
        if (clientMessage.startsWith('正在连接电脑端')) clientMessage = '';
        if (st.lastSyncAt !== prevSyncAt || prevStatus === 'offline' || prevStatus === 'error') {
          void getAndroidP2pTunnelStatus().then((p2pSt) => {
            p2pTunnelStatus = p2pSt;
          });
          void refreshAndroidStorage();
          if (!catalog && !catalogBusy) {
            void loadCatalog();
          }
        }
      }
    });
    if (!isAndroid) {
      let statusTick = 0;
      void loadServerStatus().then(() => loadPairRequests());
      pairRequestTimer = setInterval(() => {
        void loadPairRequests();
        statusTick += 1;
        // Refresh three-way device telemetry periodically while the companion is enabled.
        if (statusTick % 5 === 0 && serverStatus?.enabled && !serverBusy) {
          void getCompanionServerStatus()
            .then((status) => {
              serverStatus = status;
            })
            .catch(() => {});
        }
      }, 2000);
    } else {
      void refreshAndroidStorage();
      if (clientConfig) {
        clientMessage = '正在连接电脑端，稍候自动加载资料清单…';
        void refreshCompanionConnection().then(async (res) => {
          clientConfig = getCompanionConfig();
          p2pTunnelStatus = await getAndroidP2pTunnelStatus();
          if (res) {
            latencyMs = res.latencyMs;
            clientError = '';
            if (clientMessage.startsWith('正在连接电脑端')) clientMessage = '';
            await loadCatalog();
          } else {
            clientMessage = '内置 P2P 正在握手打洞（通常需 5–15 秒），连通后将自动加载资料清单…';
            reconnectTimer = setTimeout(async () => {
              if (!getCompanionConfig() || catalog) return;
              const retryRes = await refreshCompanionConnection();
              clientConfig = getCompanionConfig();
              p2pTunnelStatus = await getAndroidP2pTunnelStatus();
              if (retryRes) {
                latencyMs = retryRes.latencyMs;
                clientError = '';
                clientMessage = '';
                await loadCatalog();
              }
            }, 6000);
          }
        });
      }
    }
    return () => {
      unsubCfg();
      unsubRt();
      if (pairTimer) clearInterval(pairTimer);
      if (pairRequestTimer) clearInterval(pairRequestTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  });
</script>

<section id="companion-sync-section" class="tile-card settings-card cmp-card" aria-labelledby="cmp-heading">
  <div class="cmp-head">
    <div>
      <h2 id="cmp-heading">
        {isAndroid ? '电脑同步与本机数据管理' : '局域网伴侣（Android 平板 / 手机同步）'}
      </h2>
      <p class="cmp-sub">
        {#if isAndroid}
          生词、笔记、问答、课程目录与学习进度<strong>默认实时自动同步</strong>；PDF / 课件等大文件<strong>绝不自动拉取</strong>，按需手动勾选同步与清缓存。
        {:else}
          默认关闭；开启后允许已配对的手机与平板通过局域网 Wi-Fi、USB 或内置 P2P 跨网段实时同步轻量学习数据，并按需手动勾选下载书架资料。
        {/if}
      </p>
    </div>
    <div class="cmp-inline-actions">
      <button
        type="button"
        class="btn btn-sm lo-pressable"
        onclick={() => (showPolicy = !showPolicy)}
      >
        {showPolicy ? '收起同步规则' : '同步规则说明'}
      </button>
      {#if !isAndroid && serverStatus}
        <button
          type="button"
          class="btn btn-sm lo-pressable"
          class:btn-primary={!serverStatus.enabled}
          disabled={serverBusy}
          onclick={() => handleToggleServer(!serverStatus!.enabled)}
        >
          {serverStatus.enabled ? '关闭伴侣' : '开启伴侣'}
        </button>
      {/if}
    </div>
  </div>

  {#if showPolicy}
    <div class="cmp-policy-grid">
      {#each ANDROID_SYNC_POLICY as group (group.tier)}
        <div class="cmp-policy-card">
          <div class="cmp-policy-head">
            <strong>{group.title}</strong>
            <span class="cmp-pill" class:is-manual={group.tier === 'manual-heavy'} class:is-local={group.tier === 'local-only'}>
              {tierBadge(group.tier)}
            </span>
          </div>
          <p class="cmp-meta">{group.summary}</p>
        </div>
      {/each}
    </div>
  {/if}

  {#if isAndroid}
    <!-- Android Local Storage & Hygiene Dashboard (always visible even before pairing) -->
    {#if storageSummary}
      <div class="cmp-storage-panel">
        <div class="cmp-catalog-head">
          <div>
            <h3>本机存储与数据健康</h3>
            <p class="cmp-meta">清缓存仅释放本机空间，不会删除电脑原件，也不会丢失生词、摘录、问答与阅读统计。</p>
          </div>
          <div class="cmp-inline-actions">
            <button type="button" class="btn btn-sm lo-pressable" disabled={clientBusy} onclick={handleRepairLocalCache}>
              {storageSummary.orphanRecordCount > 0 ? `清理 ${storageSummary.orphanRecordCount} 条孤儿缓存` : '自检修复'}
            </button>
            {#if storageSummary.cachedArticleCount > 0}
              <button type="button" class="btn btn-sm cmp-danger-btn lo-pressable" disabled={clientBusy} onclick={handleEvictAllLocal}>
                释放全部资料缓存
              </button>
            {/if}
          </div>
        </div>
        <div class="cmp-stat-grid">
          <div class="cmp-stat-box">
            <span class="cmp-stat-label">本机已缓存资料</span>
            <strong>{storageSummary.cachedArticleCount} 份</strong>
          </div>
          <div class="cmp-stat-box">
            <span class="cmp-stat-label">PDF / 原件占用</span>
            <strong>{formatBytes(storageSummary.cachedMediaBytes)}</strong>
          </div>
          <div class="cmp-stat-box">
            <span class="cmp-stat-label">轻量学习资产</span>
            <strong>{storageSummary.lightweightWordCount} 词 · {storageSummary.lightweightNoteCount} 笔记 · {storageSummary.lightweightCourseCount} 课</strong>
          </div>
          <div class="cmp-stat-box">
            <span class="cmp-stat-label">数据结构状态</span>
            <strong>{storageSummary.orphanRecordCount === 0 ? '正常无残片' : `发现 ${storageSummary.orphanRecordCount} 条孤儿残片`}</strong>
          </div>
        </div>
      </div>
    {/if}

    {#if !clientConfig}
      <form class="cmp-form" onsubmit={handlePairSubmit}>
        <label class="cmp-field">
          <span>电脑地址或配对串</span>
          <input
            type="text"
            placeholder="Wi-Fi 例 192.168.137.1:5202 · USB 用 127.0.0.1:5202"
            bind:value={pairAddress}
            required
          />
        </label>
        <div class="cmp-row">
          <label class="cmp-field">
            <span>6 位配对码</span>
            <input
              type="text"
              inputmode="numeric"
              maxlength="6"
              placeholder="粘贴配对串可留空"
              bind:value={pairPin}
            />
          </label>
          <label class="cmp-field">
            <span>本机名称</span>
            <input type="text" maxlength="40" bind:value={deviceName} />
          </label>
        </div>
        <button type="submit" class="btn btn-primary cmp-primary-btn lo-pressable" disabled={clientBusy}>
          <Icon name="sync" size={17} />
          <span>{clientBusy ? '正在配对连接…' : '配对并连接电脑'}</span>
        </button>
      </form>
    {:else}
      <div class="cmp-status-box">
        <!-- Connection & Realtime Tier-1 Sync Bar -->
        <div class="cmp-realtime-card">
          <div class="cmp-status-line">
            <div class="cmp-title-wrap">
              <strong>{clientConfig.serverName}</strong>
              <span class="cmp-pill" class:is-local={latencyMs === null && realtimeState.status === 'offline'}>
                {#if latencyMs !== null}
                  {endpointBadge(clientConfig.activeEndpoint ?? clientConfig.endpoints[0])} · {latencyMs}ms
                {:else if realtimeState.status === 'offline'}
                  未连通（上次：{endpointBadge(clientConfig.activeEndpoint ?? clientConfig.endpoints[0])}）
                {:else}
                  {endpointBadge(clientConfig.activeEndpoint ?? clientConfig.endpoints[0])}
                {/if}
              </span>
            </div>
            <div class="cmp-inline-actions">
              <button
                type="button"
                class="btn btn-sm btn-primary lo-pressable"
                disabled={clientBusy || transferBusy}
                onclick={handleSyncLightweightNow}
              >
                <Icon name="sync" size={15} />
                <span>立即同步轻量数据</span>
              </button>
              <button
                type="button"
                class="btn btn-sm lo-pressable"
                disabled={clientBusy || catalogBusy}
                onclick={handlePing}
              >
                <Icon name="compass" size={15} />
                <span>测速切换</span>
              </button>
              <button
                type="button"
                class="btn btn-sm lo-pressable"
                onclick={() => (showChannels = !showChannels)}
              >
                {showChannels ? '收起通道' : `通道 (${clientConfig.endpoints.length})`}
              </button>
            </div>
          </div>
          <p class="cmp-meta">
            实时同步：{realtimeStatusLabel(realtimeState)} · 上次同步：{formatTime(realtimeState.lastSyncAt ?? clientConfig.lastSyncAt)}
          </p>
          <p class="cmp-meta">
            当前地址：{clientConfig.activeEndpoint?.url ?? clientConfig.endpoints[0]?.url ?? '未记录'}
            {#if clientConfig.p2p?.enabled}
              · 内置跨网段 P2P：{p2pTunnelStatus?.connected ? '已连打洞节点' : p2pTunnelStatus?.running ? '握手中' : '已配置（断局域网自动切换）'}
            {/if}
          </p>
          <label class="cmp-switch-row">
            <input
              type="checkbox"
              checked={clientConfig.autoRealtimeSync !== false}
              onchange={(e) => handleAutoRealtimeToggle((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>默认自动实时同步轻量学习数据（生词/FSRS、课程目录、笔记、问答、阅读打卡，不含大 PDF）</span>
          </label>
          {#if clientError}
            <p class="cmp-msg is-err" role="alert">{clientError}</p>
          {:else if clientMessage}
            <p class="cmp-msg is-ok" role="status">{clientMessage}</p>
          {/if}
        </div>

        {#if showChannels}
          <div class="cmp-channels">
            <div class="cmp-channel-list">
              {#each clientConfig.endpoints as ep (ep.url)}
                {@const isActive = clientConfig.activeEndpoint?.url === ep.url}
                <div class="cmp-channel-row">
                  <span class="cmp-pill">{endpointBadge(ep)}</span>
                  <code class="cmp-code">{ep.url}</code>
                  <button
                    type="button"
                    class="btn btn-sm lo-pressable"
                    class:btn-primary={!isActive}
                    disabled={clientBusy}
                    onclick={() => handleSwitchChannel(ep.url)}
                  >
                    {isActive ? '当前通道' : '切换并测试'}
                  </button>
                  {#if clientConfig.endpoints.length > 1 && ep.kind !== 'p2p'}
                    <button
                      type="button"
                      class="btn btn-sm lo-pressable"
                      disabled={clientBusy}
                      onclick={() => handleRemoveChannel(ep.url)}
                    >
                      移除
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
            <form class="cmp-add-channel" onsubmit={handleAddChannel}>
              <input
                type="text"
                placeholder="追加备用通道，如 10.88.122.115:5202 或 100.x.x.x:5202"
                bind:value={newChannelUrl}
              />
              <button type="submit" class="btn btn-sm btn-primary lo-pressable" disabled={clientBusy}>添加并切换</button>
              <button type="button" class="btn btn-sm lo-pressable" disabled={clientBusy} onclick={handleQuickAddUsb}>
                + USB 直连
              </button>
            </form>
          </div>
        {/if}

        <!-- Tier 2: Selective Heavy Material Sync Catalog -->
        <div class="cmp-catalog">
          <div class="cmp-catalog-head">
            <div>
              <h3>手动勾选要同步到本机的电脑资料（重型原件）</h3>
              <p class="cmp-meta">
                {#if catalog}
                  电脑共 {catalog.counts.articles} 份资料（本机已缓存 {localArticleIds.size} 份；未勾选资料 0 字节不占存储）
                {:else}
                  点击「刷新清单」读取电脑资料目录，按需勾选下载。
                {/if}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-sm lo-pressable"
              disabled={catalogBusy || clientBusy}
              onclick={loadCatalog}
            >
              <Icon name="sync" size={15} />
              <span>{catalogBusy ? '加载中…' : '刷新清单'}</span>
            </button>
          </div>

          {#if catalog}
            <div class="cmp-filter-bar">
              <input
                type="search"
                class="cmp-search"
                placeholder="搜索电脑资料或课程名…"
                bind:value={catalogQuery}
              />
              <div class="cmp-chips">
                <button
                  type="button"
                  class="cmp-chip lo-pressable"
                  class:is-on={courseFilter === 'all'}
                  onclick={() => (courseFilter = 'all')}
                >
                  全部 ({catalog.items.length})
                </button>
                <button
                  type="button"
                  class="cmp-chip lo-pressable"
                  class:is-on={courseFilter === 'uncategorized'}
                  onclick={() => (courseFilter = 'uncategorized')}
                >
                  独立书架
                </button>
                {#each catalog.courses as course (course.id)}
                  {#if course.articleCount > 0}
                    <button
                      type="button"
                      class="cmp-chip lo-pressable"
                      class:is-on={courseFilter === course.id}
                      onclick={() => (courseFilter = course.id)}
                    >
                      {course.name} ({course.articleCount})
                    </button>
                  {/if}
                {/each}
              </div>
              <div class="cmp-select-tools">
                <button type="button" class="btn btn-sm lo-pressable" onclick={selectUnsyncedVisible}>
                  勾选未同步项
                </button>
                <button type="button" class="btn btn-sm lo-pressable" onclick={clearSelection}>
                  清空勾选
                </button>
              </div>
            </div>

            {#if filteredItems.length === 0}
              {#if catalog.counts.articles === 0 && catalog.pcMigrated === false}
                <p class="cmp-msg is-ok">
                  电脑端资料仍在浏览器缓存中，尚未同步到本地伴侣库。请在电脑端「设置 → 数据 → 局域网伴侣」点一下「同步电脑资料给伴侣」，然后点上方「刷新清单」即可看到全部课程和资料。
                </p>
              {:else}
                <p class="cmp-empty">当前筛选下没有资料。</p>
              {/if}
            {:else}
              <div class="cmp-item-list" role="list">
                {#each filteredItems as item (item.id)}
                  {@const inLocal = localArticleIds.has(item.id)}
                  {@const checked = selectedIds.has(item.id)}
                  <div class="cmp-item-row" class:is-checked={checked} role="listitem">
                    <label class="cmp-item-main">
                      <input
                        type="checkbox"
                        checked={checked}
                        onchange={() => toggleSelectItem(item.id)}
                      />
                      <div class="cmp-item-info">
                        <strong>{item.title}</strong>
                        <span class="cmp-meta">
                          {item.spaceName ? `${item.spaceName} · ` : ''}
                          {item.hasBinary ? '含原件' : '文本'} · 约 {formatBytes(item.sizeBytes)}
                        </span>
                      </div>
                    </label>
                    <div class="cmp-item-right">
                      {#if inLocal}
                        <span class="cmp-local-tag">本机已有</span>
                        <button
                          type="button"
                          class="btn btn-sm lo-pressable"
                          disabled={clientBusy}
                          onclick={() => handleEvictLocal(item.id, item.title)}
                        >
                          清缓存
                        </button>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          {/if}

          <div class="cmp-options">
            <label class="cmp-switch-row">
              <input type="checkbox" bind:checked={downloadBinaries} />
              <span>下载所选资料的 PDF / 原件字节（关闭则仅同步文字摘要，节省空间）</span>
            </label>
            <label class="cmp-switch-row">
              <input
                type="checkbox"
                checked={clientConfig.wifiOnlyLargeFiles}
                onchange={(e) => handleWifiOnlyToggle((e.currentTarget as HTMLInputElement).checked)}
              />
              <span>仅在 Wi-Fi 下自动预缓存大体积 PDF 原件</span>
            </label>
          </div>

          {#if progressLabel && transferPercent !== null}
            <div class="cmp-progress-wrap" role="progressbar" aria-valuenow={transferPercent} aria-valuemin={0} aria-valuemax={100}>
              <div class="cmp-progress-bar">
                <div class="cmp-progress-fill" style:width={`${transferPercent}%`}></div>
              </div>
              <span class="cmp-meta">{progressLabel}</span>
            </div>
          {/if}

          <div class="cmp-btn-grid">
            <button
              type="button"
              class="btn btn-primary cmp-touch-btn lo-pressable"
              disabled={clientBusy || transferBusy || selectedIds.size === 0}
              onclick={handleSyncSelected}
            >
              <Icon name="sync" size={17} />
              <span>
                {#if clientBusy}
                  {progressLabel || '同步中…'}
                {:else if selectedIds.size > 0}
                  下载已勾选资料（{selectedIds.size} 份 · {formatBytes(selectedBytes)}）
                {:else}
                  请先勾选要下载的资料
                {/if}
              </span>
            </button>

            <button
              type="button"
              class="btn cmp-touch-btn lo-pressable"
              disabled={clientBusy || transferBusy}
              onclick={triggerFilePicker}
            >
              <Icon name="upload" size={17} />
              <span>{transferBusy ? (progressLabel || '正在传给电脑…') : '传文件给电脑'}</span>
            </button>
          </div>
        </div>

        <input
          bind:this={fileInputEl}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.ppt,.pptx,.md,.markdown,.txt,.html,.htm,image/*"
          class="cmp-hidden-input"
          onchange={handleFileSelected}
        />

        <div class="cmp-foot-actions">
          <button type="button" class="btn btn-sm cmp-danger-btn lo-pressable" onclick={handleUnpair}>
            解除配对
          </button>
        </div>
      </div>
    {/if}

    {#if !clientConfig && clientMessage}
      <p class="cmp-msg is-ok" role="status">{clientMessage}</p>
    {/if}
    {#if !clientConfig && clientError}
      <p class="cmp-msg is-err" role="alert">{clientError}</p>
    {/if}
  {:else}
    {#if serverError}
      <div class="cmp-msg is-err cmp-err-row" role="alert">
        <span>{serverError}</span>
        <button type="button" class="btn btn-sm lo-pressable" disabled={serverBusy} onclick={loadServerStatus}>
          重新检测
        </button>
      </div>
    {/if}
    {#if serverStatus}
      <div class="cmp-pc-box">
        <div class="cmp-status-line">
          <span>状态：<strong>{serverStatus.enabled ? `已开启（端口 ${serverStatus.port}）` : '已关闭（仅本机回环）'}</strong></span>
          <div class="cmp-inline-actions">
            {#if backendStatus && (backendStatus.kind !== 'local-service' || !backendStatus.migratedAt)}
              <button
                type="button"
                class="btn btn-sm btn-primary lo-pressable"
                disabled={serverBusy || migratingPc}
                onclick={() => void ensurePcDataSyncedToService()}
              >
                {migratingPc ? '正在同步资料…' : '同步电脑资料给伴侣'}
              </button>
            {/if}
            <button
              type="button"
              class="btn btn-sm btn-primary lo-pressable"
              disabled={serverBusy || migratingPc}
              onclick={handleStartPairing}
            >
              生成配对码
            </button>
          </div>
        </div>

        {#if pcNotice}
          <p class="cmp-msg is-ok" role="status">{pcNotice}</p>
        {/if}

        <div class="cmp-overview" data-sync-overview="true" aria-label="三端同步总览">
          <div class="cmp-overview-head">
            <strong>三端同步总览</strong>
            <span class="cmp-meta">本机电脑作为同步中心，手机与平板通过局域网 / USB / P2P 实时同步轻量学习数据</span>
          </div>
          <div class="cmp-overview-grid">
            <div class="cmp-endpoint-card is-local">
              <div class="cmp-endpoint-top">
                <span class="cmp-status-dot is-online" aria-hidden="true"></span>
                <strong>{serverStatus.serverName || '本机电脑'}</strong>
                <span class="cmp-pill">本机电脑</span>
              </div>
              <span class="cmp-meta">
                {serverStatus.enabled ? `同步中心已开启（端口 ${serverStatus.port ?? '—'}）` : '同步中心未开启（仅本机回环）'}
              </span>
              <span class="cmp-meta">
                {activeDevices.length > 0 ? `已绑定 ${activeDevices.length} 台设备` : '尚未绑定手机或平板'}
              </span>
            </div>
            {#each activeDevices as dev (dev.deviceId)}
              {@const online = isDeviceOnline(dev.lastSeenAt)}
              <div class="cmp-endpoint-card" data-device-card={dev.deviceId}>
                <div class="cmp-endpoint-top">
                  <span class="cmp-status-dot" class:is-online={online} aria-hidden="true"></span>
                  <strong>{dev.deviceName}</strong>
                  <span class="cmp-pill" class:is-offline={!online}>{online ? '在线' : '离线'}</span>
                </div>
                <span class="cmp-meta">
                  {dev.platform === 'android-tablet' ? '平板' : '手机'}{dev.lastSyncAt ? ` · 上次同步 ${formatTime(dev.lastSyncAt)}` : ' · 尚未完成同步'}
                </span>
                {#if dev.lastSyncAt}
                  <span class="cmp-meta" data-device-sync-stats="true">
                    推送 {dev.lastPushedRows ?? 0} 条 · 拉取 {dev.lastPulledRows ?? 0} 条{#if (dev.lastConflicts ?? 0) > 0} · 冲突合并 {dev.lastConflicts} 条{/if}{#if dev.lastSyncMs} · 耗时 {(dev.lastSyncMs / 1000).toFixed(1)}s{/if}
                  </span>
                {/if}
                <span class="cmp-meta">最近活跃 {formatTime(dev.lastSeenAt)}</span>
              </div>
            {/each}
          </div>
        </div>

        {#if serverStatus.enabled && serverStatus.endpoints.length > 0}
          <div class="cmp-endpoints">
            {#each serverStatus.endpoints as ep (ep.url)}
              <span class="cmp-pill">{ep.kind === 'vpn' ? 'VPN' : 'LAN'} · {ep.url}</span>
            {/each}
          </div>
        {/if}

        {#if pairRequests.length > 0}
          <div class="cmp-pair-card" role="group" aria-label="待确认的配对请求">
            <div>
              <strong>附近设备请求配对（{pairRequests.length}）</strong>
              <p class="cmp-meta">
                手机点「USB 一键配对」或「搜索附近的电脑」后在这里确认放行，无需在手机上填写地址和验证码。
              </p>
            </div>
            {#each pairRequests as req (req.id)}
              <div class="cmp-device-row">
                <div>
                  <strong>{req.deviceName}</strong>
                  <span class="cmp-meta">
                    {req.platform === 'android-tablet' ? '平板' : '手机'} · {req.via === 'usb' ? 'USB 直连' : '局域网'} · {req.remoteIp || '附近'} · 请求配对
                  </span>
                </div>
                <div class="cmp-inline-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary lo-pressable"
                    disabled={pairRequestBusyId === req.id}
                    onclick={() => handlePairRequestDecision(req.id, true)}
                  >
                    允许
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm lo-pressable"
                    disabled={pairRequestBusyId === req.id}
                    onclick={() => handlePairRequestDecision(req.id, false)}
                  >
                    拒绝
                  </button>
                </div>
              </div>
            {/each}
          </div>
        {/if}

        {#if serverStatus.p2p}
          <div class="cmp-pair-card">
            <div class="cmp-status-line">
              <div>
                <strong>内置跨网段 P2P（EasyTier 无 TUN · 端到端加密）</strong>
                <p class="cmp-meta">
                  {#if !serverStatus.p2p.available}
                    未检测到 easytier-core 组件（局域网 Wi-Fi 与 USB 同步仍可正常使用）
                  {:else if !serverStatus.enabled}
                    开启上方伴侣开关后将自动随伴侣启动，平板与手机无需装任何 VPN 软件即可跨网段同步
                  {:else if !serverStatus.p2p.enabled}
                    已关闭（仅局域网与 USB 同步）
                  {:else if serverStatus.p2p.connected}
                    已连上打洞节点 · 虚拟 IP {serverStatus.p2p.pcVirtualIp} · 手机/平板跨 Wi-Fi 或 4G 可自动直连
                  {:else if serverStatus.p2p.running}
                    正在连接打洞节点（{serverStatus.p2p.peers[0]}）…
                  {:else}
                    未启动{serverStatus.p2p.lastError ? `：${serverStatus.p2p.lastError}` : ''}
                  {/if}
                </p>
              </div>
              <div class="cmp-inline-actions">
                {#if serverStatus.p2p.available}
                  <button
                    type="button"
                    class="btn btn-sm lo-pressable"
                    disabled={serverBusy}
                    onclick={() => handleToggleP2p(!serverStatus!.p2p!.enabled)}
                  >
                    {serverStatus.p2p.enabled ? '关闭 P2P' : '开启 P2P'}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm lo-pressable"
                    onclick={() => (showPcP2pPeers = !showPcP2pPeers)}
                  >
                    {showPcP2pPeers ? '收起节点' : '打洞节点'}
                  </button>
                {/if}
              </div>
            </div>
            {#if showPcP2pPeers}
              <form class="cmp-add-channel" onsubmit={handleSaveP2pPeers}>
                <input
                  type="text"
                  placeholder="逗号分隔，例如 udp://225284.xyz:11010, tcp://225284.xyz:11010"
                  bind:value={pcP2pPeersInput}
                />
                <button type="submit" class="btn btn-sm btn-primary lo-pressable" disabled={serverBusy}>
                  保存并重连
                </button>
              </form>
            {/if}
          </div>
        {/if}

        {#if pairPayload}
          <div class="cmp-pair-card cmp-pair-qr-card">
            {#if pairQr}
              <div class="cmp-qr-box" data-pair-qr="true">
                <svg
                  viewBox="0 0 {pairQr.size} {pairQr.size}"
                  role="img"
                  aria-label="手机扫码配对二维码"
                  shape-rendering="crispEdges"
                >
                  <rect width="100%" height="100%" fill="#ffffff"></rect>
                  <path d={pairQr.path} fill="#0b1220"></path>
                </svg>
              </div>
            {/if}
            <div class="cmp-qr-side">
              <div class="cmp-pin-row">
                <div>
                  <span class="cmp-pin-label">一次性配对码（{pairSecondsLeft}s 内有效）</span>
                  <div class="cmp-pin-code">{pairPayload.pin}</div>
                </div>
                <button type="button" class="btn btn-sm lo-pressable" onclick={copyPairString}>
                  <Icon name={copiedPair ? 'check' : 'copy'} size={15} />
                  <span>{copiedPair ? '已复制配对串' : '复制配对串'}</span>
                </button>
              </div>
              <p class="cmp-meta">
                手机打开「同步传文件」点「扫码配对」扫描二维码即可自动完成配对，无需输入地址和配对码。也可以手动输入上方 6 位配对码，或粘贴配对串。轻量数据会自动实时同步，大文件需在手机手动勾选下载。
              </p>
            </div>
          </div>
        {/if}

        {#if serverStatus.devices.length > 0}
          <div class="cmp-devices">
            <h3>已绑定设备（{serverStatus.devices.filter((d) => !d.revokedAt).length}）</h3>
            {#each serverStatus.devices.filter((d) => !d.revokedAt) as dev (dev.deviceId)}
              <div class="cmp-device-row">
                <div>
                  <strong>{dev.deviceName}</strong>
                  <span class="cmp-meta">
                    {dev.platform === 'android-tablet' ? '平板' : '手机'} · {dev.lastSyncAt ? `上次同步 ${formatTime(dev.lastSyncAt)}` : '尚未同步'} · 最近活跃 {formatTime(dev.lastSeenAt)}
                  </span>
                </div>
                <button
                  type="button"
                  class="btn btn-sm lo-pressable"
                  disabled={serverBusy}
                  onclick={() => handleRevoke(dev.deviceId)}
                >
                  吊销
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  .cmp-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cmp-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .cmp-head h2 {
    margin: 0;
    font-size: 16px;
  }

  .cmp-sub {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--ink-3);
    line-height: 1.5;
  }

  .cmp-policy-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
  }

  .cmp-policy-card {
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper) 65%, var(--paper-2));
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .cmp-policy-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 13px;
  }

  .cmp-storage-panel,
  .cmp-realtime-card {
    padding: 12px 14px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper) 55%, var(--paper-2));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cmp-storage-panel h3 {
    margin: 0;
    font-size: 14px;
    color: var(--ink);
  }

  .cmp-stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 8px;
  }

  .cmp-stat-box {
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cmp-stat-label {
    font-size: 11px;
    color: var(--ink-3);
  }

  .cmp-stat-box strong {
    font-size: 13px;
    color: var(--ink);
  }

  .cmp-form,
  .cmp-status-box,
  .cmp-pc-box {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .cmp-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 10px;
  }

  .cmp-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .cmp-field input,
  .cmp-search,
  .cmp-add-channel input {
    min-height: 44px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 14px;
  }

  .cmp-primary-btn,
  .cmp-touch-btn {
    min-height: 46px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }

  .cmp-btn-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 10px;
  }

  .cmp-progress-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cmp-progress-bar {
    height: 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-cyan) 14%, var(--rule));
    overflow: hidden;
  }

  .cmp-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--color-cyan);
    transition: width 180ms linear;
  }

  .cmp-status-line,
  .cmp-catalog-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cmp-title-wrap,
  .cmp-inline-actions,
  .cmp-select-tools {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cmp-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-cyan);
    background: color-mix(in srgb, var(--color-cyan) 12%, transparent);
    flex-shrink: 0;
  }

  .cmp-pill.is-manual {
    color: var(--cv4, #b45309);
    background: color-mix(in srgb, var(--cv4, #b45309) 12%, transparent);
  }

  .cmp-pill.is-local {
    color: var(--ink-3);
    background: color-mix(in srgb, var(--ink-3) 12%, transparent);
  }

  .cmp-pill.is-offline {
    color: var(--ink-3);
    background: color-mix(in srgb, var(--ink-3) 12%, transparent);
  }

  .cmp-overview {
    padding: 12px 14px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper) 55%, var(--paper-2));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cmp-overview-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cmp-overview-head strong {
    font-size: 14px;
    color: var(--ink);
  }

  .cmp-overview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 8px;
  }

  .cmp-endpoint-card {
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .cmp-endpoint-card.is-local {
    border-color: color-mix(in srgb, var(--color-cyan) 30%, var(--rule));
    background: color-mix(in srgb, var(--color-cyan) 6%, var(--paper-2));
  }

  .cmp-endpoint-top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cmp-endpoint-top strong {
    font-size: 13px;
    color: var(--ink);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmp-endpoint-top .cmp-pill {
    margin-left: auto;
  }

  .cmp-status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--ink-3) 55%, transparent);
  }

  .cmp-status-dot.is-online {
    background: var(--cv1, #257d64);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--cv1, #257d64) 18%, transparent);
  }

  .cmp-channels {
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper) 65%, transparent);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cmp-channel-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cmp-channel-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cmp-code {
    font-size: 12px;
    color: var(--ink-2);
    flex: 1;
    min-width: 140px;
    word-break: break-all;
  }

  .cmp-add-channel {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cmp-add-channel input {
    flex: 1;
    min-width: 200px;
  }

  .cmp-catalog {
    padding: 12px 14px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper) 55%, var(--paper-2));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cmp-catalog h3 {
    margin: 0;
    font-size: 14px;
    color: var(--ink);
  }

  .cmp-filter-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .cmp-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .cmp-chip {
    min-height: 34px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .cmp-chip.is-on {
    border-color: var(--color-cyan);
    background: color-mix(in srgb, var(--color-cyan) 12%, transparent);
    color: var(--color-cyan);
  }

  .cmp-item-list {
    max-height: 300px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-right: 2px;
  }

  .cmp-item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .cmp-item-row.is-checked {
    border-color: var(--color-cyan);
    background: color-mix(in srgb, var(--color-cyan) 6%, var(--paper-2));
  }

  .cmp-item-main {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }

  .cmp-item-main input[type='checkbox'] {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
  }

  .cmp-item-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cmp-item-info strong {
    font-size: 13px;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmp-item-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .cmp-local-tag {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    color: var(--cv1, #257d64);
    background: color-mix(in srgb, var(--cv1, #257d64) 12%, transparent);
  }

  .cmp-empty {
    margin: 4px 0;
    font-size: 13px;
    color: var(--ink-3);
  }

  .cmp-options {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-top: 4px;
    border-top: 1px solid var(--rule);
  }

  .cmp-endpoints {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .cmp-pair-card {
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--color-cyan) 32%, var(--rule));
    background: color-mix(in srgb, var(--color-cyan) 6%, var(--paper-2));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .cmp-pin-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .cmp-pair-qr-card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 14px;
  }

  .cmp-qr-box {
    width: 172px;
    height: 172px;
    padding: 8px;
    border-radius: 12px;
    background: #ffffff;
    border: 1px solid var(--rule);
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
  }

  .cmp-qr-box svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .cmp-qr-side {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  @media (max-width: 620px) {
    .cmp-pair-qr-card {
      grid-template-columns: 1fr;
      justify-items: center;
    }

    .cmp-qr-side {
      width: 100%;
    }
  }

  .cmp-pin-label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .cmp-pin-code {
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 0.16em;
    color: var(--color-cyan);
    line-height: 1.2;
    margin-top: 2px;
  }

  .cmp-meta {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
    word-break: break-all;
  }

  .cmp-switch-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 38px;
    font-size: 13px;
    color: var(--ink-2);
    cursor: pointer;
  }

  .cmp-hidden-input {
    display: none;
  }

  .cmp-foot-actions {
    display: flex;
    justify-content: flex-end;
  }

  .cmp-danger-btn {
    color: #c2410c;
  }

  .cmp-devices {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 6px;
    border-top: 1px solid var(--rule);
  }

  .cmp-devices h3 {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .cmp-device-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--paper) 65%, transparent);
  }

  .cmp-device-row strong {
    display: block;
    font-size: 13px;
  }

  .cmp-msg {
    margin: 0;
    padding: 8px 12px;
    border-radius: 10px;
    font-size: 13px;
  }

  .cmp-err-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .cmp-msg.is-ok {
    background: color-mix(in srgb, var(--color-cyan) 10%, transparent);
    color: var(--ink);
  }

  .cmp-msg.is-err {
    background: rgba(220, 38, 38, 0.1);
    color: #b91c1c;
  }
</style>
