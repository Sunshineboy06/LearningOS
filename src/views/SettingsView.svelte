<script lang="ts">
  import { tick, untrack } from 'svelte';
  import {
    AI_PRESETS,
    applyBackupRetention,
    bookmarkletSource,
    checkDesktopUpdate,
    createLocalBackupSnapshot,
    deleteAiProvider,
    deleteBackupSnapshot,
    emptyTrash,
    exportBackupJson,
    fitDesktopWindowToScreen,
    getAiBudget,

    getMonthlyAiUsage,
    getTrashStats,
    importBackupJson,
    isDesktopShell,
    listAiProviders,
    listBackupSnapshots,
    listTrashItems,
    onProvidersChanged,
    onTrashChanged,
    previewBackupRetention,
    purgeTrashItem,
    restoreBackupSnapshot,
    restoreTrashItem,
    saveAiProvider,
    setAiBudget,
    setDefaultAiProvider,
    setDesktopUiZoom,
    testAiConnection,
    type AiFeatureKind,
    type AiProviderConfig,
    type BackupRetentionPreview,
    type LocalBackupSnapshot,
    type MonthlyAiUsage,
    type TrashEntityType,
    type TrashItem,
    type TrashStats
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import { getTheme, setTheme, THEME_OPTIONS, type ThemeId } from '../components/theme';
  import {
    getUiSkin,
    isAtlasSkinAvailable,
    onUiSkinChanged,
    setUiSkin,
    UI_SKIN_OPTIONS,
    type UiSkinId
  } from '../components/skin';
  import {
    downloadDictionary,
    offline,
    promptInstall,
    refreshDictionaryStatus
  } from '../components/offline.svelte';
  import AccountSettingsCard from '../components/AccountSettingsCard.svelte';
  import CompanionSettingsCard from '../components/settings/CompanionSettingsCard.svelte';
  import { isAndroidShellActive } from '../android/platform';
  import BackupAttachments from '../components/settings/BackupAttachments.svelte';
  import AiSetup from '../components/settings/AiSetup.svelte';
  import HfutHelperStatus from '../components/settings/HfutHelperStatus.svelte';
  import DataBackendCard from '../components/settings/DataBackendCard.svelte';
  import ModelTiersCard from '../components/settings/ModelTiersCard.svelte';
  import LocalModelsCard from '../components/settings/LocalModelsCard.svelte';
  import VoiceSettingsCard from '../components/settings/VoiceSettingsCard.svelte';
  import ReadingPreferencesCard from '../components/settings/ReadingPreferencesCard.svelte';
  import AboutCard from '../components/settings/AboutCard.svelte';
  import FileName from '../components/FileName.svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import GlassSwitch from '../components/glass/GlassSwitch.svelte';
  import { isCompanionEnabled, setCompanionEnabled } from '../components/companionPref';
  import { resetOnboardingForReplay } from '../components/onboarding/onboarding';
  import { resetTourProgress } from '../components/tour/tour-state';
  import { announceSubview, requestTour } from '../components/tour/tour-events';
  import type { Feature } from '../components/tour/tours';
  import type { SettingsFocus } from '../components/navigation';

  type Group = SettingsFocus;
  const ADVANCED_AI_SECTIONS = new Set<Group>(['model-tiers', 'providers', 'budget']);
  const groups = [
    ['ai', 'AI 与模型'],
    ['reading', '阅读与语音'],
    ['backup', '数据'],
    ['trash', '回收站'],
    ['appearance', '外观'],
    ['about', '关于']
  ] as const;
  const TOP_LEVEL_SETTINGS_GROUPS = new Set<Group>(groups.map(([id]) => id));

  interface Props {
    group?: Group;
    focusSection?: Group | null;
    onFocusHandled?: () => void;
    onNavigate?: (hash: string) => void;
  }

  let { group = 'ai', focusSection = null, onFocusHandled, onNavigate }: Props = $props();

  import { nickname, greetingEnabled, saveNickname, setGreetingEnabled } from '../components/greeting';
  let displayName = $state(nickname());
  let aiGreeting = $state(greetingEnabled());
  let companionOn = $state(isCompanionEnabled());
  let advancedOpen = $state(false);
  let replayGuideError = $state('');

  function replayOnboardingGuide() {
    replayGuideError = '';
    if (!resetOnboardingForReplay()) {
      replayGuideError = '无法重置新人引导：本地存储不可用，请检查权限后重试。';
      return;
    }
    try {
      window.location.hash = '#/';
    } catch {
      // Reloading still returns to the app shell; the route may restore on launch.
    }
    window.location.reload();
  }

  function replayFeatureTour() {
    resetTourProgress();
    requestTour('home');
    try {
      onNavigate?.('/');
    } catch {
      // The manual tour request still opens on the current page.
    }
  }

  const CURRENCY_STORAGE_KEY = 'lo.settings.currency';
  const USD_TO_CNY = 7.2;

  const AI_FEATURE_OPTIONS: Array<{ value: AiFeatureKind; label: string }> = [
    { value: 'explain', label: '语境释义' },
    { value: 'translate', label: '划句翻译' },
    { value: 'bilingual', label: '双语对照' },
    { value: 'chat', label: '伴读问答' },
    { value: 'exercise', label: '阅读练习' },
    { value: 'exam', label: '出题与模考' },
    { value: 'diagnostic', label: '能力诊断' },
    { value: 'planner', label: '学习规划' },
    { value: 'memory', label: '长期记忆' },
    { value: 'report', label: '学习周报' },
    { value: 'ocr', label: '图片识字' }
  ];

  const TRASH_TYPE_META: Array<{ type: TrashEntityType; label: string }> = [
    { type: 'article', label: '阅读资料' },
    { type: 'space', label: '课程' },
    { type: 'flashcard', label: '知识闪卡' },
    { type: 'knowledge_point', label: '知识点' },
    { type: 'study_task', label: '学习任务' },
    { type: 'question', label: '题库题目' },
    { type: 'wrong_question', label: '错题' },
    { type: 'exam', label: '模拟考试' },
    { type: 'memory', label: '长期记忆' },
    { type: 'lesson', label: '课堂' },
    { type: 'note', label: '知识笔记' },
    { type: 'exam_plan', label: '备考计划' }
  ];

  const TRASH_TYPE_LABEL = new Map<TrashEntityType, string>(
    TRASH_TYPE_META.map((item) => [item.type, item.label])
  );

  let active = $derived(
    group === 'local' || group === 'local-models' || group === 'model-tiers' || group === 'providers' || group === 'budget' || group === 'ai'
      ? 'ai'
      : group === 'appearance' || group === 'skin' || group === 'theme' || group === 'zoom'
        ? 'appearance'
        : group === 'reading' || group === 'bookmarklet' || group === 'voice' || group === 'companion'
          ? 'reading'
          : group === 'about' || group === 'trash'
            ? group
            : 'backup'
  );
  let subviewGuideId: Feature = $derived.by(() => {
    if (group === 'appearance' || group === 'skin' || group === 'theme' || group === 'zoom') return 'settingsAppearance';
    if (group === 'reading' || group === 'voice' || group === 'companion') return 'settingsReading';
    if (group === 'bookmarklet') return 'settingsBookmarklet';
    if (group === 'ai' || group === 'model-tiers' || group === 'providers' || group === 'budget') return 'settingsAi';
    if (group === 'local' || group === 'local-models') return 'localModels';
    if (group === 'trash') return 'settingsTrash';
    if (group === 'about') return 'settingsAbout';
    return 'settingsBackup';
  });
  let lastSubviewGuideId = '';
  $effect(() => {
    const id = subviewGuideId;
    if (id === lastSubviewGuideId) return;
    lastSubviewGuideId = id;
    announceSubview(id);
  });

  // Offline & install
  let installMessage = $state('');
  let dictPct = $derived(Math.round((offline.dictCached / offline.dictTotal) * 100));
  $effect(() => {
    if (offline.ready) void refreshDictionaryStatus();
  });

  async function handleInstall() {
    installMessage = '';
    const accepted = await promptInstall();
    installMessage = accepted
      ? '已安装，可以从桌面或开始菜单打开 Learning OS。'
      : '已取消安装，之后可以随时在这里再装。';
  }

  // App auto-update (desktop only).
  const UPDATE_CHECK_KEY = 'lo.updateCheck';
  const isAndroidUi = isAndroidShellActive();
  let desktopApp = $state(isDesktopShell());
  let appVersion = $state('');
  let autoCheckUpdate = $state(readAutoCheckUpdate());
  let checkingUpdate = $state(false);
  let updateCardMessage = $state('');
  let updateCardKind = $state<'info' | 'success' | 'error'>('info');

  function readAutoCheckUpdate(): boolean {
    try {
      return localStorage.getItem(UPDATE_CHECK_KEY) !== 'off';
    } catch {
      return true;
    }
  }

  function handleAutoCheckUpdateChange(checked: boolean) {
    autoCheckUpdate = checked;
    try {
      localStorage.setItem(UPDATE_CHECK_KEY, checked ? 'on' : 'off');
    } catch {
      // ignore storage failures
    }
  }

  async function handleCheckUpdate() {
    if (checkingUpdate) return;
    checkingUpdate = true;
    updateCardMessage = '';
    try {
      const update = await checkDesktopUpdate();
      if (update) {
        updateCardKind = 'success';
        updateCardMessage = `发现新版本 ${update.version}，已显示在右下角。`;
        window.dispatchEvent(new CustomEvent('lo:desktop-update-found', { detail: { update } }));
      } else {
        updateCardKind = 'info';
        updateCardMessage = '已是最新';
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      updateCardKind = 'error';
      updateCardMessage = /signature|minisign|verif|base64|decode|encoding|trusted comment|public key|signed|invalid/i.test(message)
        ? '更新文件校验失败，已拒绝安装'
        : '暂时连不上更新服务器';
    } finally {
      checkingUpdate = false;
    }
  }

  $effect(() => {
    if (!desktopApp) return;
    void import('@tauri-apps/api/app')
      .then((m) => m.getVersion())
      .then((version) => {
        appVersion = version;
      })
      .catch(() => {});
  });

  // Keep top-level tabs at the top of the page. Only scroll & highlight when deep-linking
  // to a specific subsection inside a tab, and auto-expand the AI advanced panel when targeting
  // model-tiers / providers / budget.
  $effect(() => {
    if (ADVANCED_AI_SECTIONS.has(group) || (focusSection && ADVANCED_AI_SECTIONS.has(focusSection))) {
      advancedOpen = true;
    }
    if (focusSection && focusSection !== 'account') {
      const target = focusSection;
      void tick().then(() => {
        if (!TOP_LEVEL_SETTINGS_GROUPS.has(target)) {
          const el =
            document.querySelector(`[data-tour="settings-${target}"]`) ??
            document.getElementById(target + '-section');
          if (el) {
            el.scrollIntoView({ block: 'center' });
            el.classList.add('ice-effect-highlight');
            window.setTimeout(() => el.classList.remove('ice-effect-highlight'), 1100);
          }
        }
        onFocusHandled?.();
      });
    }
  });

  // Theme appearance state
  let currentTheme = $state<ThemeId>(getTheme());
  const skinChoiceAvailable = isAtlasSkinAvailable();
  let currentSkin = $state<UiSkinId>(getUiSkin());

  $effect(() => {
    if (!skinChoiceAvailable) return;
    return onUiSkinChanged((next) => {
      currentSkin = next;
    });
  });

  function selectTheme(id: ThemeId) {
    currentTheme = id;
    setTheme(id);
  }

  function selectSkin(id: UiSkinId) {
    currentSkin = setUiSkin(id);
  }

  // Desktop interface zoom (adapts to Windows display scaling).
  const UI_ZOOM_MIN = 0.8;
  const UI_ZOOM_MAX = 1.5;

  function normalizeUiZoom(scale: number): number {
    const clamped = Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, Number.isFinite(scale) ? scale : 1));
    return Math.round(clamped * 1000) / 1000;
  }

  function readUiZoom(): number {
    try {
      const raw = Number(localStorage.getItem('lo.uiZoom'));
      if (Number.isFinite(raw) && raw >= UI_ZOOM_MIN && raw <= UI_ZOOM_MAX) return normalizeUiZoom(raw);
    } catch {
      // Storage unavailable.
    }
    return 1;
  }

  let uiZoom = $state(readUiZoom());

  async function chooseUiZoom(scale: number) {
    const next = normalizeUiZoom(scale);
    uiZoom = next;
    try {
      localStorage.setItem('lo.uiZoom', String(next));
    } catch {
      // Ignore storage errors.
    }
    await setDesktopUiZoom(next);
  }

  $effect(() => {
    const onZoom = (event: Event) => {
      const scale = (event as CustomEvent).detail?.scale;
      if (typeof scale === 'number' && Number.isFinite(scale)) uiZoom = normalizeUiZoom(scale);
    };
    window.addEventListener('lo:ui-zoom', onZoom);
    return () => window.removeEventListener('lo:ui-zoom', onZoom);
  });

  async function refitWindow() {
    await fitDesktopWindowToScreen();
  }

  // Bookmarklet state
  let copied = $state(false);
  let bookmarkletHint = $state('');
  let appUrl = $derived(typeof window !== 'undefined' ? window.location.href.split('#')[0] : '');
  let bookmarkletHref = $derived(appUrl ? bookmarkletSource(appUrl) : 'javascript:void(0)');

  async function copyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      copied = true;
      bookmarkletHint =
        '脚本已复制。在书签栏右键「添加网页 / 新建书签」，名称填「导入 Learning OS」，网址粘贴并保存即可。';
      setTimeout(() => (copied = false), 2200);
    } catch {
      bookmarkletHint = '无法自动写入剪贴板，请直接把「导入 Learning OS」按钮拖到书签栏。';
    }
  }

  // ==================== 1. Multi-AI Providers ====================
  const HFUT_HELP_URL = 'http://172.31.243.207/#/research/help?doc=user-models-playground';
  const HFUT_KEYS_URL = 'http://172.31.243.207/#/research/compute?tab=keys';
  const HFUT_MODELS_URL = 'http://172.31.243.207/#/research/models';
  let providers = $state<AiProviderConfig[]>(listAiProviders().filter(p => !p.gateway));
  let providerFormOpen = $state(false);
  let editingProviderId = $state<string | null>(null);
  let pfLabel = $state('');
  let pfBaseUrl = $state(AI_PRESETS[0].baseUrl);
  let pfApiKey = $state('');
  let pfShowKey = $state(false);
  let pfModel = $state(AI_PRESETS[0].model);
  let pfEnabled = $state(true);
  let pfIsDefault = $state(false);
  let pfInputPrice = $state('');
  let pfOutputPrice = $state('');
  let pfPreferredFor = $state<AiFeatureKind[]>([]);
  let providerNotice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  let testingProviderId = $state<string | null>(null);
  let confirmDeleteProviderId = $state<string | null>(null);

  function refreshProvidersState() {
    providers = listAiProviders().filter(p => !p.gateway);
    syncPricingFromDefaultProvider();
  }

  function openEditProviderForm(p: AiProviderConfig) {
    editingProviderId = p.id;
    pfLabel = p.label;
    pfBaseUrl = p.baseUrl;
    pfApiKey = p.apiKey;
    pfShowKey = false;
    pfModel = p.model;
    pfEnabled = p.enabled;
    pfIsDefault = Boolean(p.isDefault);
    pfInputPrice = p.inputPricePerMillion !== undefined ? String(p.inputPricePerMillion) : '';
    pfOutputPrice = p.outputPricePerMillion !== undefined ? String(p.outputPricePerMillion) : '';
    pfPreferredFor = p.preferredFor ? [...p.preferredFor] : [];
    providerFormOpen = true;
    providerNotice = null;
  }

  function toggleProviderFeature(feat: AiFeatureKind) {
    if (pfPreferredFor.includes(feat)) {
      pfPreferredFor = pfPreferredFor.filter((f) => f !== feat);
    } else {
      pfPreferredFor = [...pfPreferredFor, feat];
    }
  }

  function parseOptionalNonNeg(raw: string): number | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }

  function handleSaveProvider(e: SubmitEvent) {
    e.preventDefault();
    const cleanUrl = pfBaseUrl.trim();
    const cleanModel = pfModel.trim();
    if (!cleanUrl || !cleanModel) {
      providerNotice = { kind: 'error', text: '请填写完整的接口 Base URL 和模型名称。' };
      return;
    }

    const saved = saveAiProvider({
      ...(editingProviderId ? { id: editingProviderId } : {}),
      label: pfLabel.trim() || undefined,
      baseUrl: cleanUrl,
      apiKey: pfApiKey.trim(),
      model: cleanModel,
      enabled: pfEnabled,
      isDefault: pfIsDefault,
      inputPricePerMillion: parseOptionalNonNeg(pfInputPrice),
      outputPricePerMillion: parseOptionalNonNeg(pfOutputPrice),
      preferredFor: pfPreferredFor
    });

    providerFormOpen = false;
    editingProviderId = null;
    refreshProvidersState();
    void refreshBudgetUsage();
    providerNotice = { kind: 'success', text: `已保存 AI 服务商「${saved.label}」，并已同步默认配置。` };
  }

  function handleToggleProviderEnabled(p: AiProviderConfig) {
    saveAiProvider({
      id: p.id,
      baseUrl: p.baseUrl,
      model: p.model,
      enabled: !p.enabled
    });
    refreshProvidersState();
    providerNotice = {
      kind: 'success',
      text: `已${p.enabled ? '停用' : '启用'}服务商「${p.label}」。`
    };
  }

  function handleSetDefaultProvider(p: AiProviderConfig) {
    setDefaultAiProvider(p.id);
    refreshProvidersState();
    providerNotice = { kind: 'success', text: `已将「${p.label}」设为最高优先级默认服务商。` };
  }

  async function handleTestProvider(p: AiProviderConfig) {
    if (testingProviderId) return;
    testingProviderId = p.id;
    providerNotice = null;
    try {
      await testAiConnection({ baseUrl: p.baseUrl, apiKey: p.apiKey, model: p.model });
      providerNotice = { kind: 'success', text: `「${p.label}」连接测试成功！` };
    } catch (err) {
      providerNotice = {
        kind: 'error',
        text: `「${p.label}」测试失败：${err instanceof Error ? err.message : '无法连接服务'}`
      };
    } finally {
      if (testingProviderId === p.id) testingProviderId = null;
    }
  }

  function handleDeleteProvider(id: string) {
    const target = providers.find((p) => p.id === id);
    deleteAiProvider(id);
    confirmDeleteProviderId = null;
    refreshProvidersState();
    providerNotice = { kind: 'success', text: `已删除服务商「${target?.label ?? id}」。` };
  }

  // ==================== 2. AI Token Budget & Cost ====================
  function readCurrency(): 'CNY' | 'USD' {
    try {
      const v = localStorage.getItem(CURRENCY_STORAGE_KEY);
      return v === 'USD' ? 'USD' : 'CNY';
    } catch {
      return 'CNY';
    }
  }

  const initialBudget = getAiBudget();
  let currency = $state<'CNY' | 'USD'>(readCurrency());
  let monthlyUsage = $state<MonthlyAiUsage | null>(null);

  let budgetEnabled = $state(initialBudget.enabled);
  let budgetHardStop = $state(initialBudget.hardStop);
  let budgetWarnPct = $state(String(Math.round(initialBudget.warnThreshold * 100)));
  let budgetMonthlyTokens = $state(
    initialBudget.monthlyTokenLimit ? String(initialBudget.monthlyTokenLimit) : ''
  );
  let budgetDailyTokens = $state(
    initialBudget.dailyTokenLimit ? String(initialBudget.dailyTokenLimit) : ''
  );
  let budgetMonthlyCost = $state(
    initialBudget.monthlyCostLimitUsd ? String(initialBudget.monthlyCostLimitUsd) : ''
  );
  let budgetDailyCost = $state(
    initialBudget.dailyCostLimitUsd ? String(initialBudget.dailyCostLimitUsd) : ''
  );
  let priceInputPerM = $state('');
  let priceOutputPerM = $state('');
  let budgetNotice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  function syncPricingFromDefaultProvider() {
    const def = providers.find((p) => p.isDefault) ?? providers[0];
    if (def) {
      const mult = currency === 'CNY' ? USD_TO_CNY : 1;
      priceInputPerM =
        def.inputPricePerMillion !== undefined
          ? String(Math.round(def.inputPricePerMillion * mult * 1000) / 1000)
          : '';
      priceOutputPerM =
        def.outputPricePerMillion !== undefined
          ? String(Math.round(def.outputPricePerMillion * mult * 1000) / 1000)
          : '';
    }
  }

  function setCurrency(next: 'CNY' | 'USD') {
    currency = next;
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, next);
    } catch {
      // ignore
    }
    syncPricingFromDefaultProvider();
  }

  function formatMoney(usd: number): string {
    if (currency === 'CNY') {
      const cny = usd * USD_TO_CNY;
      if (cny <= 0) return '¥0.00';
      return cny < 0.01 ? `¥${cny.toFixed(4)}` : `¥${cny.toFixed(2)}`;
    }
    if (usd <= 0) return '$0.00';
    return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`;
  }

  async function refreshBudgetUsage() {
    try {
      monthlyUsage = await getMonthlyAiUsage();
    } catch {
      // ignore transient DB errors
    }
  }

  function parseOptionalPositive(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  async function handleSaveBudget(e: SubmitEvent) {
    e.preventDefault();
    const warnRatio = Math.min(1, Math.max(0.1, (Number(budgetWarnPct) || 80) / 100));
    setAiBudget({
      enabled: budgetEnabled,
      hardStop: budgetHardStop,
      warnThreshold: warnRatio,
      monthlyTokenLimit: parseOptionalPositive(budgetMonthlyTokens),
      dailyTokenLimit: parseOptionalPositive(budgetDailyTokens),
      monthlyCostLimitUsd: parseOptionalPositive(budgetMonthlyCost),
      dailyCostLimitUsd: parseOptionalPositive(budgetDailyCost)
    });

    // Also update default provider's per-million pricing if filled
    const def = providers.find((p) => p.isDefault) ?? providers[0];
    if (def) {
      const div = currency === 'CNY' ? USD_TO_CNY : 1;
      const inRaw = parseOptionalNonNeg(priceInputPerM);
      const outRaw = parseOptionalNonNeg(priceOutputPerM);
      if (inRaw !== undefined || outRaw !== undefined) {
        saveAiProvider({
          id: def.id,
          baseUrl: def.baseUrl,
          model: def.model,
          ...(inRaw !== undefined ? { inputPricePerMillion: Math.round((inRaw / div) * 10000) / 10000 } : {}),
          ...(outRaw !== undefined ? { outputPricePerMillion: Math.round((outRaw / div) * 10000) / 10000 } : {})
        });
        providers = listAiProviders().filter(p => !p.gateway);
      }
    }

    await refreshBudgetUsage();
    budgetNotice = { kind: 'success', text: 'AI 预算上限与单价设置已保存。' };
  }

  // ==================== 3. Local Backup & Retention ====================
  let snapshots = $state<LocalBackupSnapshot[]>([]);
  let loadingSnapshots = $state(true);
  let exportIncludeBlobs = $state(false);
  let exporting = $state(false);
  let newSnapshotLabel = $state('');
  let creatingSnapshot = $state(false);

  let importMode = $state<'merge' | 'replace'>('merge');
  let pendingImportFile = $state<{ name: string; raw: string; size: number } | null>(null);
  let importingBackup = $state(false);
  let backupFileInputEl = $state<HTMLInputElement | null>(null);

  let confirmRestoreId = $state<string | null>(null);
  let restoreMode = $state<'replace' | 'merge'>('replace');
  let restoringId = $state<string | null>(null);
  let confirmDeleteSnapId = $state<string | null>(null);

  let retentionPreview = $state<BackupRetentionPreview | null>(null);
  let previewingRetention = $state(false);
  let applyingRetention = $state(false);
  let backupNotice = $state<{ kind: 'success' | 'error'; text: string; skipped?: { title: string; size: number }[] } | null>(null);

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDateTime(ts: number): string {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
  }

  function snapshotReasonMeta(reason: LocalBackupSnapshot['reason']): { label: string; protected: boolean } {
    if (reason === 'pre_restore') return { label: '恢复前安全快照 · 受保护', protected: true };
    if (reason === 'auto') return { label: '自动快照', protected: false };
    return { label: '手动快照', protected: false };
  }

  function summarizeCounts(counts: Record<string, number>): string {
    const parts: string[] = [];
    if (counts.articleSummaries) parts.push(`${counts.articleSummaries} 篇资料`);
    if (counts.spaces) parts.push(`${counts.spaces} 个课程`);
    if (counts.words) parts.push(`${counts.words} 生词`);
    if (counts.flashcards) parts.push(`${counts.flashcards} 闪卡`);
    if (counts.knowledgePoints) parts.push(`${counts.knowledgePoints} 知识点`);
    return parts.length > 0 ? parts.join(' · ') : '本地学习数据快照';
  }

  async function refreshSnapshots() {
    loadingSnapshots = true;
    try {
      snapshots = await listBackupSnapshots();
    } finally {
      loadingSnapshots = false;
    }
  }

  async function handleExportJson() {
    if (exporting) return;
    exporting = true;
    backupNotice = null;
    try {
      const res = await exportBackupJson({ includeBlobs: exportIncludeBlobs });
      const blob = new Blob([res.json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const d = new Date(res.exportedAt);
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `learningos-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const skipped = res.skippedOriginals ?? [];
      backupNotice = {
        kind: 'success',
        text: `已导出本地备份文件（${formatBytes(res.sizeBytes)}，${summarizeCounts(res.counts)}）。` +
          (skipped.length
            ? `有 ${skipped.length} 个原件太大，单个备份文件放不下，没有写进去。请另外保存下面这些原文件；恢复备份后，在资料上点「缺原件」或「补回原件」选回它们即可，进度和笔记都会保留。`
            : ''),
        ...(skipped.length ? { skipped } : {})
      };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '导出备份失败。'
      };
    } finally {
      exporting = false;
    }
  }

  async function onBackupFilePicked(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    backupNotice = null;
    try {
      const raw = await file.text();
      pendingImportFile = { name: file.name, raw, size: file.size };
    } catch {
      backupNotice = { kind: 'error', text: '无法读取所选备份文件。' };
    }
  }

  async function confirmImportBackup() {
    if (!pendingImportFile || importingBackup) return;
    importingBackup = true;
    backupNotice = null;
    try {
      const res = await importBackupJson(pendingImportFile.raw, { mode: importMode });
      pendingImportFile = null;
      await Promise.all([refreshSnapshots(), refreshTrash(), refreshBudgetUsage()]);
      backupNotice = {
        kind: 'success',
        text: `备份已按「${res.mode === 'replace' ? '完全覆盖' : '合并'}」模式恢复（已自动生成恢复前安全快照）。${summarizeCounts(res.restoredCounts)}。`
      };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '导入恢复失败，请确认备份文件格式正确。'
      };
    } finally {
      importingBackup = false;
    }
  }

  async function handleCreateSnapshot(e: SubmitEvent) {
    e.preventDefault();
    if (creatingSnapshot) return;
    creatingSnapshot = true;
    backupNotice = null;
    try {
      const label = newSnapshotLabel.trim() || `手动备份 ${formatDateTime(Date.now())}`;
      const snap = await createLocalBackupSnapshot(label, { reason: 'manual', includeBlobs: false });
      newSnapshotLabel = '';
      retentionPreview = null;
      await refreshSnapshots();
      backupNotice = {
        kind: 'success',
        text: `已创建本地快照「${snap.label}」（${formatBytes(snap.sizeBytes)}）。`
      };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '创建快照失败。'
      };
    } finally {
      creatingSnapshot = false;
    }
  }

  async function handleRestoreSnapshot(id: string) {
    if (restoringId) return;
    restoringId = id;
    backupNotice = null;
    try {
      const res = await restoreBackupSnapshot(id, { mode: restoreMode });
      confirmRestoreId = null;
      retentionPreview = null;
      await Promise.all([refreshSnapshots(), refreshTrash(), refreshBudgetUsage()]);
      backupNotice = {
        kind: 'success',
        text: `快照已按「${res.mode === 'replace' ? '完全覆盖' : '合并'}」模式恢复，且已自动保存一份恢复前安全快照。`
      };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '恢复快照失败。'
      };
    } finally {
      restoringId = null;
    }
  }

  async function handleDeleteSnapshot(id: string) {
    backupNotice = null;
    try {
      await deleteBackupSnapshot(id);
      confirmDeleteSnapId = null;
      retentionPreview = null;
      await refreshSnapshots();
      backupNotice = { kind: 'success', text: '已删除该本地快照。' };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '删除快照失败。'
      };
    }
  }

  async function handlePreviewRetention() {
    if (previewingRetention) return;
    previewingRetention = true;
    backupNotice = null;
    try {
      retentionPreview = await previewBackupRetention({ keepCount: 10, keepDays: 30 });
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '预览保留策略失败。'
      };
    } finally {
      previewingRetention = false;
    }
  }

  async function handleApplyRetention() {
    if (!retentionPreview || retentionPreview.pruneIds.length === 0 || applyingRetention) return;
    applyingRetention = true;
    backupNotice = null;
    try {
      const res = await applyBackupRetention({
        keepCount: retentionPreview.maxSnapshots,
        keepDays: retentionPreview.maxAgeDays,
        pruneIds: retentionPreview.pruneIds
      });
      retentionPreview = null;
      await refreshSnapshots();
      backupNotice = {
        kind: 'success',
        text: `保留策略清理完成：移除 ${res.deletedIds.length} 份过期快照，释放 ${formatBytes(res.reclaimedBytes)}，当前剩余 ${res.remainingCount} 份。`
      };
    } catch (err) {
      backupNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '执行保留策略清理失败。'
      };
    } finally {
      applyingRetention = false;
    }
  }

  // ==================== 4. Trash Bin (30-day recovery) ====================
  let trashItems = $state<TrashItem[]>([]);
  let trashStats = $state<TrashStats>({ total: 0, expiringSoon: 0, byType: {} });
  let trashFilter = $state<TrashEntityType | ''>('');
  let loadingTrash = $state(true);
  let confirmPurgeId = $state<string | null>(null);
  let confirmEmptyTrash = $state(false);
  let trashBusy = $state(false);
  let trashNotice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  async function refreshTrash() {
    loadingTrash = true;
    try {
      const [items, stats] = await Promise.all([
        listTrashItems(trashFilter || undefined),
        getTrashStats()
      ]);
      trashItems = items;
      trashStats = stats;
    } finally {
      loadingTrash = false;
    }
  }

  function daysUntilExpire(expiresAt: number): number {
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
  }

  async function handleRestoreTrash(item: TrashItem) {
    if (trashBusy) return;
    trashBusy = true;
    trashNotice = null;
    try {
      const ok = await restoreTrashItem(item.id);
      await refreshTrash();
      trashNotice = ok
        ? { kind: 'success', text: `已还原「${item.title}」。` }
        : { kind: 'error', text: '未找到该回收站项目，可能已被清理。' };
    } catch (err) {
      trashNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '还原失败。'
      };
    } finally {
      trashBusy = false;
    }
  }

  async function handlePurgeTrash(item: TrashItem) {
    if (trashBusy) return;
    trashBusy = true;
    trashNotice = null;
    try {
      await purgeTrashItem(item.id);
      confirmPurgeId = null;
      await refreshTrash();
      trashNotice = { kind: 'success', text: `已彻底删除「${item.title}」。` };
    } catch (err) {
      trashNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '彻底删除失败。'
      };
    } finally {
      trashBusy = false;
    }
  }

  async function handleEmptyTrash() {
    if (trashBusy) return;
    trashBusy = true;
    trashNotice = null;
    try {
      const removed = await emptyTrash(trashFilter || undefined);
      confirmEmptyTrash = false;
      await refreshTrash();
      trashNotice = {
        kind: 'success',
        text: removed > 0 ? `已彻底清空 ${removed} 条回收站项目。` : '当前范围内没有可清空的项目。'
      };
    } catch (err) {
      trashNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '清空回收站失败。'
      };
    } finally {
      trashBusy = false;
    }
  }

  // Effects: providers, trash, backup
  $effect(() => {
    untrack(() => {
      syncPricingFromDefaultProvider();
      void Promise.all([refreshBudgetUsage(), refreshSnapshots()]);
    });

    const unsubProviders = onProvidersChanged(() => {
      refreshProvidersState();
      void refreshBudgetUsage();
    });

    const unsubTrash = onTrashChanged(() => {
      void refreshTrash();
    });

    return () => {
      unsubProviders();
      unsubTrash();
    };
  });

  $effect(() => {
    const _filter = trashFilter;
    void _filter;
    untrack(() => {
      confirmEmptyTrash = false;
      confirmPurgeId = null;
      void refreshTrash();
    });
  });
</script>

<div class="page">
  <header class="page-head" data-tour="settings-head">
    <h1 class="page-title">设置 <Guide id={subviewGuideId}/></h1>
    <nav class="quick-anchors v-tabs" aria-label="设置分区" data-tour="settings-groups">
      {#each groups as [id, label]}
        <a class="anchor-chip v-tab" href={`#/settings?tab=${id}`}
          aria-current={active === id ? 'page' : undefined}>
          {label}
        </a>
      {/each}
    </nav>
  </header>

  <div class="sections" hidden={active !== 'appearance'} data-tour="settings-appearance">
    <section class="tile-card settings-card" aria-label="称呼与问候">
      <div class="field-group">
        <label class="field-label" for="nickname">怎么称呼你</label>
        <input id="nickname" class="field-input" placeholder="可选" autocomplete="nickname"
          maxlength="12" bind:value={displayName}
          oninput={e => saveNickname(e.currentTarget.value)}
          onblur={() => displayName = saveNickname(displayName)} />
        <p class="nickname-hint">留空时，首页问候会省略称呼。</p>
      </div>
      <div class="greeting-setting">
        <div>
          <strong>用 AI 生成首页问候</strong>
          <p class="section-desc">每次打开调用一次轻量模型</p>
        </div>
        <GlassSwitch label="用 AI 生成首页问候" bind:checked={aiGreeting} onchange={setGreetingEnabled} />
      </div>
    </section>

    {#if skinChoiceAvailable}
      <section class="tile-card settings-card" aria-labelledby="skin-heading">
        <div class="section-head">
          <h2 id="skin-heading" class="section-title">学习空间风格</h2>
          <p class="section-desc">决定界面视觉氛围、下次启动画面与功能导览样式；随时可切换，不影响任何学习数据。</p>
        </div>

        <div class="skin-setting-grid" role="radiogroup" aria-label="选择学习空间风格" data-tour="settings-skin">
          {#each UI_SKIN_OPTIONS as opt (opt.id)}
            {@const active = currentSkin === opt.id}
            <button
              type="button"
              class="skin-setting-btn"
              class:is-active={active}
              role="radio"
              aria-checked={active}
              onclick={() => selectSkin(opt.id)}
            >
              <span class="skin-setting-thumb" aria-hidden="true">
                <img src={opt.preview} alt="" />
              </span>
              <span class="skin-setting-meta">
                <span class="skin-setting-name">
                  {opt.name}
                  {#if opt.badge}<em class="skin-setting-badge">{opt.badge}</em>{/if}
                </span>
                <span class="skin-setting-tagline">{opt.tagline}</span>
                <span class="skin-setting-desc">{opt.detail}</span>
              </span>
              {#if active}
                <span class="theme-check" aria-hidden="true">
                  <Icon name="check" size={15} />
                </span>
              {/if}
            </button>
          {/each}
        </div>
      </section>
    {/if}

    <!-- Appearance / Theme Section -->
    <section class="tile-card settings-card" aria-labelledby="theme-heading">
      <div class="section-head">
        <h2 id="theme-heading" class="section-title">外观配色</h2>
        <p class="section-desc">浅灰纸面、墨黑正文与单一青色强调；可跟随系统或手动选择明亮 / 深色。</p>
      </div>

      <div class="theme-grid" role="group" aria-label="选择外观配色" data-tour="settings-theme">
        {#each THEME_OPTIONS as opt (opt.id)}
          {@const active = currentTheme === opt.id}
          <button
            type="button"
            class="theme-btn"
            class:is-active={active}
            aria-pressed={active}
            onclick={() => selectTheme(opt.id)}
          >
            <span class="theme-swatches" aria-hidden="true">
              <span class="swatch-primary" style="background: {opt.swatch};"></span>
              <span class="swatch-accent" style="background: {opt.accent};"></span>
            </span>
            <span class="theme-meta">
              <span class="theme-name">{opt.label}</span>
              <span class="theme-desc">{opt.desc}</span>
            </span>
            {#if active}
              <span class="theme-check" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
            {/if}
          </button>
        {/each}
      </div>
    </section>

    {#if desktopApp}
      <!-- Desktop window & interface zoom -->
      <section class="tile-card settings-card" aria-labelledby="zoom-heading" data-tour="settings-zoom">
        <div class="section-head">
          <h2 id="zoom-heading" class="section-title">窗口与界面缩放</h2>
          <p class="section-desc">
            适配不同的屏幕缩放比例（如 Windows 125% / 150%）。启动时窗口超出可用区域会自动缩小并居中，也可以在这里手动调整界面大小。
          </p>
        </div>
        <div class="zoom-row">
          <div class="zoom-group">
            <div class="zoom-head">
              <span class="zoom-label">界面缩放</span>
              <strong class="zoom-value">{Math.round(uiZoom * 100)}%</strong>
            </div>
            <input
              class="zoom-slider"
              type="range"
              min={UI_ZOOM_MIN}
              max={UI_ZOOM_MAX}
              step="0.01"
              value={uiZoom}
              aria-label="界面缩放比例"
              oninput={(e) => void chooseUiZoom(Number(e.currentTarget.value))}
            />
            <div class="zoom-marks" aria-hidden="true">
              <span>{Math.round(UI_ZOOM_MIN * 100)}%</span>
              <span>100%</span>
              <span>{Math.round(UI_ZOOM_MAX * 100)}%</span>
            </div>
            <p class="zoom-hint">按住 Ctrl 滚动鼠标滚轮可无级缩放界面（{Math.round(UI_ZOOM_MIN * 100)}%–{Math.round(UI_ZOOM_MAX * 100)}%），不设固定档位。</p>
          </div>
          <div class="zoom-actions">
            <button type="button" class="btn btn-sm" onclick={() => void chooseUiZoom(1)}>
              恢复 100%
            </button>
            <button type="button" class="btn btn-sm" onclick={() => void refitWindow()}>
              <Icon name="rotate" size={14} />适配当前屏幕
            </button>
          </div>
        </div>
      </section>
    {/if}

    </div>
  <div class="sections" hidden={active !== 'reading'} data-tour="settings-reading">
    <div data-tour="settings-reading-prefs"><ReadingPreferencesCard /></div>
    <div data-tour="settings-voice"><VoiceSettingsCard /></div>
    <section class="tile-card settings-card" aria-labelledby="companion-default-heading" data-tour="settings-companion">
      <div class="section-head">
        <h2 id="companion-default-heading" class="section-title">伴学与回忆</h2>
        <p class="section-desc">阅读、课堂和备考的伴学栏默认开启；AI 先答当前问题，听懂追问再展开，只在有助理解时配图。</p>
      </div>
      <div class="checkbox-row">
        <GlassSwitch
          size="sm"
          label="默认开启伴学栏与适时提示"
          bind:checked={companionOn}
          onchange={(next) => setCompanionEnabled(next)}
        >默认开启伴学栏与适时提示</GlassSwitch>
      </div>
      <p class="muted-note">关闭后，普通问答、已有图形和主动发起的「试着回忆 / 考考我 / 三分钟回忆」仍可随时使用；你手动收起过的侧栏会继续保持收起。</p>
    </section>
  </div>
  <div class="sections" hidden={active !== 'reading'}>
    <!-- Bookmarklet Section -->
    <section id="bookmarklet-section" class="tile-card settings-card bookmarklet-card" aria-labelledby="bookmarklet-heading" data-tour="settings-bookmarklet">
      <div class="section-head">
        <h2 id="bookmarklet-heading" class="section-title">网页一键导入小书签</h2>
        <p class="section-desc">
          无需安装浏览器扩展，直接在任意英文新闻或博客页面提取正文导入 Learning OS。
        </p>
      </div>

      <div class="bookmarklet-box">
        {#if desktopApp}
          <p class="muted-note">
            桌面安装版：到「书架 › 网页导入」粘贴网页或文件链接即可，由本机读取后放进书架（支持网页正文、PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown）。遇到需要登录或付费的网页，请在浏览器里复制正文，粘贴到书架的文本导入框。
          </p>
          <div class="bookmarklet-actions">
            <a class="btn btn-sm btn-primary" href="#/reading"><Icon name="library" size={14} />去书架网页导入</a>
          </div>
          <p class="muted-note">
            旧版浏览器版（通过本机网址打开）仍然使用下面的书签导入；如果书签没有反应，直接复制正文粘贴即可。
          </p>
        {:else}
          <div class="bookmarklet-actions">
            <a
              href={bookmarkletHref}
              class="bookmarklet-pill"
              draggable="true"
              onclick={(e) => {
                e.preventDefault();
                void copyBookmarklet();
              }}
            >
              <Icon name="bookmark" size={16} />
              <span>导入 Learning OS</span>
              <span class="bookmarklet-drag-tag">拖到书签栏</span>
            </a>

            <button type="button" class="btn btn-sm" onclick={copyBookmarklet}>
              <Icon name={copied ? 'check' : 'copy'} size={14} />
              <span>{copied ? '已复制脚本' : '复制脚本'}</span>
            </button>
          </div>

          {#if bookmarkletHint}
            <p class="muted-note">{bookmarkletHint}</p>
          {:else}
            <p class="muted-note">
              旧版浏览器版：把上面黑色的「导入 Learning OS」按钮按住拖到浏览器书签栏；不方便拖动时点「复制脚本」也可以。桌面安装版请使用书架里的网页链接导入。
            </p>
          {/if}

          <ol class="steps-list">
            <li>
              按 <code>Ctrl+Shift+B</code>（Mac 为 <code>?+Shift+B</code>）显示浏览器书签栏，把上方「导入 Learning OS」拖进书签栏；或者点「复制脚本」，在书签栏新建书签、把脚本粘贴到网址栏（手机浏览器用这种方式）。
            </li>
            <li>阅读英文网页时点击该书签，网页正文会直接传送到本应用并打开阅读。若多次超时，请复制网页正文到书架粘贴导入。</li>
          </ol>
        {/if}
      </div>
    </section>
  </div>
  <div class="sections" hidden={active !== 'ai'} data-tour="settings-ai">
    {#if active === 'ai'}<div data-tour="settings-ai-setup"><AiSetup /></div>{/if}
    <div id="local-section" data-tour="settings-local"><div data-tour="settings-local-models"><LocalModelsCard /></div></div>
    <details class="advanced" bind:open={advancedOpen}>
      <summary>高级</summary>
    <div data-tour="settings-model-tiers"><ModelTiersCard /></div>
    <!-- NEW 1: Multi-AI Providers & Priority -->
    <section class="tile-card settings-card" aria-labelledby="multi-ai-heading" data-tour="settings-providers">
      <div class="section-head-row">
        <div class="section-head">
          <h2 id="multi-ai-heading" class="section-title">多服务商优先级</h2>
          <p class="section-desc">设置默认服务商、任务偏好与单价。新增服务商请使用上方的「自己填 API Key」。</p>
        </div>
      </div>
      {#if providerNotice}
        <div
          class="alert"
          class:alert-success={providerNotice.kind === 'success'}
          class:alert-error={providerNotice.kind === 'error'}
          role={providerNotice.kind === 'error' ? 'alert' : 'status'}
        >
          {providerNotice.text}
        </div>
      {/if}

      {#if providerFormOpen}
        <form class="sub-panel form-grid" onsubmit={handleSaveProvider}>
          <div class="sub-panel-head">
            <h3>{editingProviderId ? '编辑 AI 服务商' : '新增 AI 服务商'}</h3>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              onclick={() => (providerFormOpen = false)}
            >
              取消
            </button>
          </div>

          <div class="field-group">
            <span class="field-label">常用平台（快捷填入）</span>
            <div class="mini-chips">
              {#each AI_PRESETS as preset (preset.id)}
                <button
                  type="button"
                  class="mini-chip"
                  class:is-active={pfBaseUrl.trim() === preset.baseUrl && pfModel.trim() === preset.model}
                  onclick={() => {
                    pfLabel = preset.label;
                    pfBaseUrl = preset.baseUrl;
                    pfModel = preset.model;
                  }}
                >
                  {preset.label}
                </button>
              {/each}
            </div>
            {#if pfBaseUrl.includes('172.31.243.207')}
              <div class="muted-note hfut-note">
                <p>合肥工业大学 AI4S 平台需连接校园网（或学校 VPN）才能访问，手机流量/校外网络下页面和 API 都不可用；网页端用校园卡 CAS 登录，统一使用 OpenAI 兼容地址 http://172.31.243.207/v1，模型 ID 可在「模型服务」查看；粘贴平台页面链接保存时会自动纠正为该地址。</p>
                <div class="hfut-jumps">
                  <a class="hfut-jump is-primary" href={HFUT_KEYS_URL} target="_blank" rel="noopener noreferrer">
                    前往平台获取 API Key ↗
                  </a>
                  <a class="hfut-jump" href={HFUT_MODELS_URL} target="_blank" rel="noopener noreferrer">查看模型列表</a>
                  <a class="hfut-jump" href={HFUT_HELP_URL} target="_blank" rel="noopener noreferrer">接入说明</a>
                </div>
                <HfutHelperStatus compact showOfflineHint />
              </div>
            {/if}
          </div>

          <div class="two-field-row">
            <div class="field-group">
              <label class="field-label" for="pf-label">服务商名称</label>
              <input
                id="pf-label"
                type="text"
                class="field-input"
                placeholder="如 DeepSeek / OpenAI / 通义千问"
                bind:value={pfLabel}
              />
            </div>
            <div class="field-group">
              <label class="field-label" for="pf-model">默认模型名</label>
              <input
                id="pf-model"
                type="text"
                class="field-input"
                placeholder="如 deepseek-chat / gpt-4o-mini"
                required
                bind:value={pfModel}
              />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="pf-url">Base URL</label>
            <input
              id="pf-url"
              type="url"
              class="field-input"
              placeholder="https://api.deepseek.com/v1"
              required
              bind:value={pfBaseUrl}
            />
          </div>

          <div class="field-group">
            <label class="field-label" for="pf-key">API Key</label>
            <div class="password-wrap">
              <input
                id="pf-key"
                type={pfShowKey ? 'text' : 'password'}
                class="field-input password-input"
                placeholder="sk-..."
                autocomplete="off"
                bind:value={pfApiKey}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={pfShowKey ? '隐藏密钥' : '显示密钥'}
                onclick={() => (pfShowKey = !pfShowKey)}
              >
                <Icon name={pfShowKey ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
          </div>

          <div class="two-field-row">
            <div class="field-group">
              <label class="field-label" for="pf-in-price">输入单价（USD / 百万 Token，可选）</label>
              <input
                id="pf-in-price"
                type="number"
                min="0"
                step="0.001"
                class="field-input"
                placeholder="例如 0.27"
                bind:value={pfInputPrice}
              />
            </div>
            <div class="field-group">
              <label class="field-label" for="pf-out-price">输出单价（USD / 百万 Token，可选）</label>
              <input
                id="pf-out-price"
                type="number"
                min="0"
                step="0.001"
                class="field-input"
                placeholder="例如 1.10"
                bind:value={pfOutputPrice}
              />
            </div>
          </div>

          <div class="field-group">
            <span class="field-label">优先承担的任务类型（可选）</span>
            <div class="mini-chips">
              {#each AI_FEATURE_OPTIONS as opt (opt.value)}
                <button
                  type="button"
                  class="mini-chip"
                  class:is-active={pfPreferredFor.includes(opt.value)}
                  onclick={() => toggleProviderFeature(opt.value)}
                >
                  {opt.label}
                </button>
              {/each}
            </div>
          </div>

          <div class="checkbox-row">
            <GlassSwitch size="sm" label="启用该服务商" bind:checked={pfEnabled}>启用该服务商</GlassSwitch>
            <GlassSwitch size="sm" label="设为最高优先级默认服务商" bind:checked={pfIsDefault}>设为最高优先级默认服务商</GlassSwitch>
          </div>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary"><Icon name="check" size={16} />保存服务商</button>
            <button type="button" class="btn btn-ghost" onclick={() => (providerFormOpen = false)}>
              取消
            </button>
          </div>
        </form>
      {/if}

      {#if providers.length === 0}
        <p class="muted-note">暂未添加 AI 服务商。请在上方填写 API Key。</p>
      {:else}
        <ul class="item-list">
          {#each providers as p, idx (p.id)}
            <li class="list-card" class:is-disabled={!p.enabled}>
              <div class="list-card-top">
                <div class="list-card-title-row">
                  <span class="rank-badge">#{idx + 1}</span>
                  <strong class="list-card-title">{p.label}</strong>
                  {#if p.isDefault}
                    <span class="pill pill-primary">默认优先</span>
                  {/if}
                  <span class="pill" class:pill-success={p.enabled} class:pill-muted={!p.enabled}>
                    {p.enabled ? '已启用' : '已停用'}
                  </span>
                  {#if !p.apiKey.trim()}
                    <span class="pill pill-warn">未填 Key</span>
                  {/if}
                </div>

                <div class="inline-actions">
                  {#if !p.isDefault}
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => handleSetDefaultProvider(p)}
                    ><Icon name="check" size={16} />
                      设为默认
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={testingProviderId === p.id}
                    onclick={() => void handleTestProvider(p)}
                  ><Icon name="sync" size={16} />
                    {testingProviderId === p.id ? '测试中…' : '测试连接'}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onclick={() => handleToggleProviderEnabled(p)}
                  >
                    {p.enabled ? '停用' : '启用'}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onclick={() => openEditProviderForm(p)}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    onclick={() =>
                      (confirmDeleteProviderId = confirmDeleteProviderId === p.id ? null : p.id)}
                  >
                    删除
                  </button>
                </div>
              </div>

              <div class="list-card-meta">
                <span>模型：<code>{p.model}</code></span>
                <span>地址：<code>{p.baseUrl}</code></span>
                {#if p.inputPricePerMillion !== undefined || p.outputPricePerMillion !== undefined}
                  <span>
                    单价：输入 ${p.inputPricePerMillion ?? 0} / 输出 ${p.outputPricePerMillion ?? 0}（每百万 Token）
                  </span>
                {/if}
              </div>

              {#if p.preferredFor && p.preferredFor.length > 0}
                <div class="pref-tags">
                  <span class="pref-label">偏好任务：</span>
                  {#each p.preferredFor as feat (feat)}
                    <span class="pill pill-muted">
                      {AI_FEATURE_OPTIONS.find((o) => o.value === feat)?.label ?? feat}
                    </span>
                  {/each}
                </div>
              {/if}

              {#if confirmDeleteProviderId === p.id}
                <div class="confirm-strip" role="alert">
                  <span>确认删除服务商「{p.label}」吗？该操作不可撤销。</span>
                  <div class="inline-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => (confirmDeleteProviderId = null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      onclick={() => handleDeleteProvider(p.id)}
                    ><Icon name="trash" size={16} />
                      确认删除
                    </button>
                  </div>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <!-- NEW 2: AI Token Budget & Cost Estimation -->
    <section class="tile-card settings-card" aria-labelledby="budget-heading" data-tour="settings-budget">
      <div class="section-head-row">
        <div class="section-head">
          <h2 id="budget-heading" class="section-title">AI Token 预算与费用估算</h2>
          <p class="section-desc">
            本地统计当月与今日已记录的 AI Token 消耗与估算费用，支持 80% 预警与 100% 超限自动阻断。
          </p>
        </div>

        <div class="currency-switch" role="group" aria-label="选择费用显示币种">
          <button
            type="button"
            class="switch-pill"
            class:is-active={currency === 'CNY'}
            onclick={() => setCurrency('CNY')}
          >
            CNY (¥)
          </button>
          <button
            type="button"
            class="switch-pill"
            class:is-active={currency === 'USD'}
            onclick={() => setCurrency('USD')}
          >
            USD ($)
          </button>
        </div>
      </div>

      {#if monthlyUsage}
        {#if monthlyUsage.blocked}
          <div class="alert alert-error" role="alert">
            当前已达到 100% 预算上限并已触发硬阻断（暂停新的 AI 调用）。如需继续使用，请提高下方上限或关闭自动阻断。
          </div>
        {:else if monthlyUsage.isWarning}
          <div class="alert warn-banner" role="status">
            当前 AI 用量已超过 {Math.round(monthlyUsage.config.warnThreshold * 100)}% 预算预警线，请留意本月调用频次。
          </div>
        {/if}

        <div class="usage-grid">
          <div class="usage-box">
            <span class="usage-label">本月累计（{monthlyUsage.monthKey}）</span>
            <strong class="usage-val">{monthlyUsage.monthlyTokens.toLocaleString()} Tokens</strong>
            <span class="usage-sub">
              调用 {monthlyUsage.calls} 次（成功 {monthlyUsage.successCalls} / 失败 {monthlyUsage.failedCalls}）
            </span>
          </div>
          <div class="usage-box">
            <span class="usage-label">本月估算费用</span>
            <strong class="usage-val">{formatMoney(monthlyUsage.monthlyCostUsd)}</strong>
            <span class="usage-sub">
              输入 {monthlyUsage.promptTokens.toLocaleString()} · 输出 {monthlyUsage.completionTokens.toLocaleString()}
            </span>
          </div>
          <div class="usage-box">
            <span class="usage-label">今日消耗</span>
            <strong class="usage-val">{monthlyUsage.dailyTokens.toLocaleString()} Tokens</strong>
            <span class="usage-sub">今日估算费用 {formatMoney(monthlyUsage.dailyCostUsd)}</span>
          </div>
          <div class="usage-box">
            <span class="usage-label">预算状态</span>
            <strong
              class="usage-val"
              class:val-danger={monthlyUsage.blocked}
              class:val-warn={!monthlyUsage.blocked && monthlyUsage.isWarning}
              class:val-ok={!monthlyUsage.blocked && !monthlyUsage.isWarning}
            >
              {#if !monthlyUsage.config.enabled}
                未启用限额
              {:else if monthlyUsage.blocked}
                已阻断 (≥100%)
              {:else if monthlyUsage.isWarning}
                已达预警 ({Math.round(Math.max(monthlyUsage.monthlyRatio, monthlyUsage.dailyRatio) * 100)}%)
              {:else}
                正常 ({Math.round(Math.max(monthlyUsage.monthlyRatio, monthlyUsage.dailyRatio) * 100)}%)
              {/if}
            </strong>
            <span class="usage-sub">
              参考汇率 1 USD ≈ {USD_TO_CNY} CNY
            </span>
          </div>
        </div>
      {/if}

      <form class="form-grid" onsubmit={handleSaveBudget}>
        <div class="checkbox-row">
          <GlassSwitch size="sm" label="启用 AI 预算监控与限额" bind:checked={budgetEnabled}>启用 AI 预算监控与限额</GlassSwitch>
          <GlassSwitch size="sm" label="达到 100% 上限时自动阻断新的 AI 请求" bind:checked={budgetHardStop}>达到 100% 上限时自动阻断新的 AI 请求</GlassSwitch>
        </div>

        <div class="two-field-row">
          <div class="field-group">
            <label class="field-label" for="budget-monthly-tokens">月度 Token 上限（留空不限）</label>
            <input
              id="budget-monthly-tokens"
              type="number"
              min="0"
              step="10000"
              class="field-input"
              placeholder="例如 2000000"
              bind:value={budgetMonthlyTokens}
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="budget-daily-tokens">每日 Token 上限（留空不限）</label>
            <input
              id="budget-daily-tokens"
              type="number"
              min="0"
              step="5000"
              class="field-input"
              placeholder="例如 150000"
              bind:value={budgetDailyTokens}
            />
          </div>
        </div>

        <div class="two-field-row">
          <div class="field-group">
            <label class="field-label" for="budget-monthly-cost">月度费用上限（USD，留空不限）</label>
            <input
              id="budget-monthly-cost"
              type="number"
              min="0"
              step="0.5"
              class="field-input"
              placeholder="例如 10"
              bind:value={budgetMonthlyCost}
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="budget-daily-cost">每日费用上限（USD，留空不限）</label>
            <input
              id="budget-daily-cost"
              type="number"
              min="0"
              step="0.1"
              class="field-input"
              placeholder="例如 1"
              bind:value={budgetDailyCost}
            />
          </div>
        </div>

        <div class="three-field-row">
          <div class="field-group">
            <label class="field-label" for="budget-warn-pct">预警阈值 (%)</label>
            <input
              id="budget-warn-pct"
              type="number"
              min="10"
              max="100"
              step="5"
              class="field-input"
              bind:value={budgetWarnPct}
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="price-in-m">
              默认服务商输入单价（{currency} / 百万 Token）
            </label>
            <input
              id="price-in-m"
              type="number"
              min="0"
              step="0.01"
              class="field-input"
              placeholder={currency === 'CNY' ? '例如 2.0' : '例如 0.27'}
              bind:value={priceInputPerM}
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="price-out-m">
              默认服务商输出单价（{currency} / 百万 Token）
            </label>
            <input
              id="price-out-m"
              type="number"
              min="0"
              step="0.01"
              class="field-input"
              placeholder={currency === 'CNY' ? '例如 8.0' : '例如 1.10'}
              bind:value={priceOutputPerM}
            />
          </div>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary"><Icon name="check" size={16} />保存预算与单价设置</button>
        </div>

        {#if budgetNotice}
          <div
            class="alert"
            class:alert-success={budgetNotice.kind === 'success'}
            class:alert-error={budgetNotice.kind === 'error'}
            role={budgetNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {budgetNotice.text}
          </div>
        {/if}
      </form>
    </section>
    <!-- B6: AI usage and performance, moved here from the old statistics page. Loaded only when 高级 is opened. -->
    {#if advancedOpen}
      {#await import('./AnalyticsView.svelte') then view}
        <view.default part="ai" />
      {/await}
    {/if}
    </details>
  </div>
  <div class="sections" hidden={active !== 'backup'}>
    {#if !isAndroidUi}
    <!-- Offline & Install Section -->
    <section class="tile-card settings-card" aria-labelledby="offline-heading">
      <div class="section-head">
        <h2 id="offline-heading" class="section-title">离线与安装</h2>
        <p class="section-desc">
          {#if desktopApp}
            桌面版已内置界面与离线词典；断网时已导入的文章、查词、复习和统计都能照常使用，AI 释义、翻译和网页导入需要联网。
          {:else}
            安装后可以像应用一样从桌面打开；断网时已导入的文章、查词、复习和统计都能照常使用，AI 释义、翻译和网页导入需要联网。
          {/if}
        </p>
      </div>

      {#if desktopApp}
        <ul class="offline-status">
          <li>
            <span class="offline-dot is-on"></span>
            应用离线资源：已内置
          </li>
          <li>
            <span class="offline-dot is-on"></span>
            离线词典：已内置，无需下载（约 6.5 MB）
          </li>
          <li>
            <span class="offline-dot is-on"></span>
            正在以桌面应用运行
          </li>
        </ul>
      {:else if !offline.supported}
        <p class="offline-line">当前打开方式不支持离线（需要通过 https 或本机地址打开正式构建版本）。</p>
      {:else}
        <ul class="offline-status">
          <li>
            <span class="offline-dot" class:is-on={offline.ready}></span>
            应用离线缓存：{offline.ready ? '已就绪' : '准备中…'}
          </li>
          <li>
            <span class="offline-dot" class:is-on={offline.dictCached >= offline.dictTotal}></span>
            离线词典：{offline.dictCached >= offline.dictTotal
              ? '已全部下载（约 6.5 MB）'
              : `${offline.dictCached} / ${offline.dictTotal} 部分（${dictPct}%）`}
          </li>
          <li>
            <span class="offline-dot" class:is-on={offline.installed}></span>
            {offline.installed ? '正在以已安装的应用运行' : '尚未安装到桌面'}
          </li>
        </ul>

        {#if offline.dictCached < offline.dictTotal}
          <div class="offline-progress" aria-hidden="true"><i style:width="{dictPct}%"></i></div>
        {/if}

        <div class="offline-actions">
          {#if offline.dictCached < offline.dictTotal}
            <button
              type="button"
              class="btn btn-primary"
              disabled={offline.dictDownloading || !offline.online}
              onclick={() => void downloadDictionary()}
            ><Icon name="words" size={16} />
              {offline.dictDownloading ? '正在下载词典…' : '下载离线词典'}
            </button>
          {/if}
          {#if offline.canInstall && !offline.installed}
            <button type="button" class="btn btn-primary" onclick={handleInstall}><Icon name="pin" size={16} />安装到桌面</button>
          {:else if !offline.installed}
            <p class="offline-line">
              如果没有看到安装按钮：在浏览器地址栏右侧点「安装」图标，或在浏览器菜单里选「安装 Learning OS」。
            </p>
          {/if}
        </div>

        {#if offline.dictError}
          <div class="alert alert-error" role="alert">{offline.dictError}</div>
        {/if}
        {#if installMessage}
          <div class="alert alert-success" role="status">{installMessage}</div>
        {/if}
      {/if}
    </section>
    <p class="privacy-note"><a href="#/privacy">隐私说明</a></p>
    {/if}
  </div>
  <div class="sections" hidden={active !== 'backup'}>
    <CompanionSettingsCard />
    {#if !isAndroidUi}
      <DataBackendCard />
      <section class="tile-card settings-card" aria-labelledby="app-update-heading" data-tour="settings-update">
        <div class="section-head">
          <h2 id="app-update-heading" class="section-title">应用更新</h2>
          <p class="section-desc">
            桌面版启动 10 秒后在后台检查一次新版本；发现新版本时会在右下角提示，下载和安装由你确认。
          </p>
        </div>
        {#if !desktopApp}
          <p class="muted-note">自动更新只在 Windows 桌面版提供；浏览器版通过离线缓存自动更新。</p>
        {:else}
          <div class="update-setting-row">
            <div>
              <strong>启动时检查更新</strong>
              <p class="muted-note">关闭后只有手动点「检查更新」才会检查。</p>
            </div>
            <GlassSwitch
              size="sm"
              label="启动时检查更新"
              bind:checked={autoCheckUpdate}
              onchange={(checked) => handleAutoCheckUpdateChange(checked)}
            />
          </div>
          <div class="update-card-foot">
            <span class="update-version">当前版本：{appVersion ? appVersion : '读取中…'}</span>
            <button type="button" class="btn btn-sm" disabled={checkingUpdate} onclick={() => void handleCheckUpdate()}><Icon name="sync" size={16} />
              {checkingUpdate ? '正在检查…' : '检查更新'}
            </button>
          </div>
          {#if updateCardMessage}
            <div
              class="alert"
              class:alert-success={updateCardKind === 'success'}
              class:alert-error={updateCardKind === 'error'}
              role={updateCardKind === 'error' ? 'alert' : 'status'}
              style="margin-top: 12px;"
            >
              {updateCardMessage}
            </div>
          {/if}
        {/if}
      </section>
    {/if}
    <div data-tour="settings-account"><AccountSettingsCard focusRequested={focusSection === 'account'} {onFocusHandled} /></div>
    <!-- NEW 3: Local Data Backup & Retention Policy -->
    <section
      id="backup-section"
      data-tour="settings-backup"
      class="tile-card settings-card"
      aria-labelledby="backup-heading"
    >
      <div class="section-head">
        <h2 id="backup-heading" class="section-title">本地数据备份与保留策略</h2>
        <p class="section-desc">
          将全部阅读资料、词本、闪卡、课程、知识图谱与错题导出为 JSON，或通过本地快照随时回滚；导入与恢复前自动创建受保护的安全快照。
        </p>
      </div>

      {#if backupNotice}
        <div
          class="alert"
          class:alert-success={backupNotice.kind === 'success'}
          class:alert-error={backupNotice.kind === 'error'}
          role={backupNotice.kind === 'error' ? 'alert' : 'status'}
        >
          {backupNotice.text}
          {#if backupNotice.skipped?.length}
            <ul class="skipped-originals">
              {#each backupNotice.skipped as item (item.title + item.size)}
                <li><span>{item.title}</span><span>{formatBytes(item.size)}</span></li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}

      <!-- Export & Import JSON -->
      <div class="backup-ops-grid">
        <div class="sub-panel">
          <h3 class="sub-title">导出 JSON 备份</h3>
          <p class="muted-note">
            生成完整本地数据 JSON 文件并下载到设备，方便跨设备迁移或长期归档。
          </p>
          <BackupAttachments includeBlobs={exportIncludeBlobs} onChange={(v) => (exportIncludeBlobs = v)} />
          <button
            type="button"
            class="btn btn-primary"
            disabled={exporting}
            onclick={() => void handleExportJson()}
          ><Icon name="archive" size={16} />
            {exporting ? '正在打包导出…' : '导出 JSON 备份'}
          </button>
        </div>

        <div class="sub-panel">
          <h3 class="sub-title">导入 JSON 恢复</h3>
          <p class="muted-note">
            选择之前导出的 Learning OS 备份文件，恢复前会自动生成一份安全快照。
          </p>
          <div class="mode-radio-row" role="group" aria-label="导入恢复模式">
            <button
              type="button"
              class="mini-chip"
              class:is-active={importMode === 'merge'}
              onclick={() => (importMode = 'merge')}
            >
              合并导入（保留现有）
            </button>
            <button
              type="button"
              class="mini-chip"
              class:is-active={importMode === 'replace'}
              onclick={() => (importMode = 'replace')}
            >
              完全覆盖
            </button>
          </div>

          <input
            bind:this={backupFileInputEl}
            type="file"
            accept=".json,application/json"
            class="sr-only"
            onchange={(e) => void onBackupFilePicked(e)}
          />
          <button type="button" class="btn" onclick={() => backupFileInputEl?.click()}>
            <Icon name="upload" size={14} />
            <span>选择备份 JSON 文件</span>
          </button>

          {#if pendingImportFile}
            <div class="confirm-strip" role="alert">
              <span>
                已选择 <strong><FileName name={pendingImportFile.name} /></strong>（{formatBytes(pendingImportFile.size)}），将以「{importMode === 'replace' ? '完全覆盖' : '合并'}」模式导入。确认继续吗？
              </span>
              <div class="inline-actions">
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => (pendingImportFile = null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  disabled={importingBackup}
                  onclick={() => void confirmImportBackup()}
                ><Icon name="upload" size={16} />
                  {importingBackup ? '正在恢复…' : '确认导入恢复'}
                </button>
              </div>
            </div>
          {/if}
        </div>
      </div>

      <!-- Local Snapshots -->
      <div class="sub-panel">
        <div class="sub-panel-head">
          <h3 class="sub-title">本地快照列表（{snapshots.length} 份）</h3>
        </div>
        <p class="muted-note">快照保存在本机浏览器里，只含文字、进度和识别结果，不含板书原图、课堂录音和资料原件；要连原件一起保存，请用上方「导出 JSON 备份」并勾选导出原件。</p>

        <form class="snapshot-create-form" onsubmit={handleCreateSnapshot}>
          <label class="sr-only" for="new-snapshot-label">新快照名称</label>
          <input
            id="new-snapshot-label"
            type="text"
            class="field-input"
            placeholder="输入快照备注，例如：考前冲刺节点备份（可留空自动命名）"
            bind:value={newSnapshotLabel}
          />
          <button type="submit" class="btn btn-accent" disabled={creatingSnapshot}><Icon name="plus" size={16} />
            {creatingSnapshot ? '创建中…' : '创建快照'}
          </button>
        </form>

        {#if loadingSnapshots}
          <p class="muted-note">正在读取本地快照…</p>
        {:else if snapshots.length === 0}
          <p class="muted-note">暂无本地快照。创建快照后可一键回滚到当时的数据状态。</p>
        {:else}
          <ul class="item-list">
            {#each snapshots as snap (snap.id)}
              {@const meta = snapshotReasonMeta(snap.reason)}
              <li class="list-card">
                <div class="list-card-top">
                  <div class="list-card-title-row">
                    <strong class="list-card-title">{snap.label}</strong>
                    <span class="pill" class:pill-primary={meta.protected} class:pill-muted={!meta.protected}>
                      {meta.label}
                    </span>
                  </div>
                  <div class="inline-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => {
                        confirmRestoreId = confirmRestoreId === snap.id ? null : snap.id;
                        confirmDeleteSnapId = null;
                      }}
                    >
                      恢复
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      onclick={() => {
                        confirmDeleteSnapId = confirmDeleteSnapId === snap.id ? null : snap.id;
                        confirmRestoreId = null;
                      }}
                    >
                      删除
                    </button>
                  </div>
                </div>

                <div class="list-card-meta">
                  <span>时间：{formatDateTime(snap.createdAt)}</span>
                  <span>体积：{formatBytes(snap.sizeBytes)}</span>
                  <span>{summarizeCounts(snap.counts)}</span>
                </div>

                {#if confirmRestoreId === snap.id}
                  <div class="confirm-strip" role="alert">
                    <div class="restore-confirm-body">
                      <span>确认恢复快照「{snap.label}」吗？恢复前会自动创建一份恢复前安全快照。</span>
                      <div class="mode-radio-row">
                        <button
                          type="button"
                          class="mini-chip"
                          class:is-active={restoreMode === 'replace'}
                          onclick={() => (restoreMode = 'replace')}
                        >
                          完全覆盖回滚
                        </button>
                        <button
                          type="button"
                          class="mini-chip"
                          class:is-active={restoreMode === 'merge'}
                          onclick={() => (restoreMode = 'merge')}
                        >
                          合并恢复
                        </button>
                      </div>
                    </div>
                    <div class="inline-actions">
                      <button
                        type="button"
                        class="btn btn-sm"
                        onclick={() => (confirmRestoreId = null)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm btn-primary"
                        disabled={restoringId === snap.id}
                        onclick={() => void handleRestoreSnapshot(snap.id)}
                      ><Icon name="rotate" size={16} />
                        {restoringId === snap.id ? '恢复中…' : '确认恢复'}
                      </button>
                    </div>
                  </div>
                {/if}

                {#if confirmDeleteSnapId === snap.id}
                  <div class="confirm-strip" role="alert">
                    <span>确认删除快照「{snap.label}」吗？删除后无法找回。</span>
                    <div class="inline-actions">
                      <button
                        type="button"
                        class="btn btn-sm"
                        onclick={() => (confirmDeleteSnapId = null)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm btn-danger"
                        onclick={() => void handleDeleteSnapshot(snap.id)}
                      ><Icon name="trash" size={16} />
                        确认删除
                      </button>
                    </div>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <!-- Retention Policy Cleanup -->
      <div class="sub-panel">
        <div class="sub-panel-head">
          <h3 class="sub-title">快照保留策略清理</h3>
          <span class="pill pill-primary">安全快照永久受保护</span>
        </div>
        <p class="muted-note">
          规则：仅清理<strong>同时超过最近 10 份且早于 30 天</strong>的普通快照；所有「恢复前安全快照」均受保护，不会被清理。
        </p>

        <div class="form-actions">
          <button
            type="button"
            class="btn"
            disabled={previewingRetention}
            onclick={() => void handlePreviewRetention()}
          ><Icon name="eye" size={16} />
            {previewingRetention ? '正在扫描…' : '预览清理候选'}
          </button>

          {#if retentionPreview && retentionPreview.pruneIds.length > 0}
            <button
              type="button"
              class="btn btn-danger"
              disabled={applyingRetention}
              onclick={() => void handleApplyRetention()}
            >
              {applyingRetention
                ? '正在清理…'
                : `执行清理（删除 ${retentionPreview.pruneIds.length} 份，释放 ${formatBytes(retentionPreview.reclaimBytes)}）`}
            </button>
          {/if}
        </div>

        {#if retentionPreview}
          <div class="alert">
            {#if retentionPreview.pruneIds.length === 0}
              当前共有 {retentionPreview.totalCount} 份快照，暂无同时超过最近 {retentionPreview.maxSnapshots} 份且早于 {retentionPreview.maxAgeDays} 天的普通快照需要清理。
            {:else}
              预览结果：总快照 {retentionPreview.totalCount} 份，将保留 {retentionPreview.keepCount} 份（含全部受保护安全快照），预计清理 <strong>{retentionPreview.pruneIds.length}</strong> 份过期快照，可释放 <strong>{formatBytes(retentionPreview.reclaimBytes)}</strong>。
            {/if}
          </div>
        {/if}
      </div>
    </section>

  </div>
  <div class="sections" hidden={active !== 'trash'}>
    <section id="trash-section" class="tile-card settings-card" aria-labelledby="trash-heading" data-tour="settings-trash">
      <div class="section-head-row">
        <div class="section-head">
          <h2 id="trash-heading" class="section-title">回收站（30 天误删保护）</h2>
          <p class="section-desc">删除的资料、课程、闪卡、知识点、任务与错题会先保留 30 天，可随时一键还原或彻底清理。</p>
        </div>
        {#if trashItems.length > 0}
          <button
            type="button"
            class="btn btn-sm btn-danger"
            onclick={() => {
              confirmEmptyTrash = !confirmEmptyTrash;
              trashNotice = null;
            }}
          >
            <Icon name="trash" size={14} />
            <span>{trashFilter ? '清空当前分类' : '清空回收站'}</span>
          </button>
        {/if}
      </div>

      <div class="trash-stats-bar">
        <span class="pill pill-muted">回收站总计：{trashStats.total} 项</span>
        {#if trashStats.expiringSoon > 0}
          <span class="pill pill-warn">3 天内即将到期：{trashStats.expiringSoon} 项</span>
        {/if}
      </div>

      <div class="mini-chips" role="group" aria-label="按实体类型筛选回收站">
        <button
          type="button"
          class="mini-chip"
          class:is-active={trashFilter === ''}
          onclick={() => (trashFilter = '')}
        >
          全部 ({trashStats.total})
        </button>
        {#each TRASH_TYPE_META as item (item.type)}
          {@const cnt = trashStats.byType[item.type] ?? 0}
          <button
            type="button"
            class="mini-chip"
            class:is-active={trashFilter === item.type}
            onclick={() => (trashFilter = trashFilter === item.type ? '' : item.type)}
          >
            {item.label}{#if cnt > 0} ({cnt}){/if}
          </button>
        {/each}
      </div>

      {#if confirmEmptyTrash}
        <div class="confirm-strip" role="alert">
          <span>
            确认要彻底清空{trashFilter
              ? `「${TRASH_TYPE_LABEL.get(trashFilter) ?? trashFilter}」分类下的 ${trashItems.length} 条`
              : `回收站中全部 ${trashItems.length} 条`}项目吗？清空后将永久删除且不可恢复！
          </span>
          <div class="inline-actions">
            <button type="button" class="btn btn-sm" onclick={() => (confirmEmptyTrash = false)}>
              取消
            </button>
            <button
              type="button"
              class="btn btn-sm btn-danger"
              disabled={trashBusy}
              onclick={() => void handleEmptyTrash()}
            ><Icon name="trash" size={16} />
              {trashBusy ? '正在清空…' : '确认彻底清空'}
            </button>
          </div>
        </div>
      {/if}

      {#if trashNotice}
        <div
          class="alert"
          class:alert-success={trashNotice.kind === 'success'}
          class:alert-error={trashNotice.kind === 'error'}
          role={trashNotice.kind === 'error' ? 'alert' : 'status'}
        >
          {trashNotice.text}
        </div>
      {/if}

      {#if loadingTrash}
        <p class="muted-note">正在加载回收站…</p>
      {:else if trashItems.length === 0}
        <p class="muted-note">
          {trashFilter ? '该分类下暂无回收站记录。' : '回收站空空如也，目前没有被删除的项目。'}
        </p>
      {:else}
        <ul class="item-list" data-tour="settings-trash-list">
          {#each trashItems as item (item.id)}
            {@const remainDays = daysUntilExpire(item.expiresAt)}
            <li class="list-card">
              <div class="list-card-top">
                <div class="list-card-title-row">
                  <span class="pill pill-muted">
                    {TRASH_TYPE_LABEL.get(item.entityType) ?? item.entityType}
                  </span>
                  <strong class="list-card-title">{item.title}</strong>
                </div>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    disabled={trashBusy}
                    onclick={() => void handleRestoreTrash(item)}
                  >
                    还原
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    disabled={trashBusy}
                    onclick={() => (confirmPurgeId = confirmPurgeId === item.id ? null : item.id)}
                  ><Icon name="trash" size={16} />
                    彻底删除
                  </button>
                </div>
              </div>

              <div class="list-card-meta">
                <span>删除于 {formatRelativeTime(item.deletedAt)}</span>
                <span class:text-danger={remainDays <= 3}>
                  {remainDays > 0 ? `剩余 ${remainDays} 天后自动清除` : '已到期，将在下次清理时移除'}
                </span>
              </div>

              {#if confirmPurgeId === item.id}
                <div class="confirm-strip" role="alert">
                  <span>确认永久删除「{item.title}」吗？该操作不可恢复。</span>
                  <div class="inline-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => (confirmPurgeId = null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      disabled={trashBusy}
                      onclick={() => void handlePurgeTrash(item)}
                    ><Icon name="trash" size={16} />
                      确认彻底删除
                    </button>
                  </div>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
  <div class="sections" id="about-section" hidden={active !== 'about'} data-tour="settings-about">
    <div data-tour="settings-about-card"><AboutCard /></div>
    <section class="tile-card settings-card replay-guide-card" aria-labelledby="replay-guide-heading" data-tour="settings-replay">
      <div class="section-head">
        <h2 id="replay-guide-heading" class="section-title">重新体验新人引导</h2>
        <p class="section-desc">
          仅重置首次引导的使用状态，不改变任何课程、资料、笔记、词本、学习进度、AI 配置与账号数据。点击后会回到「今天」，重新显示「读英文材料 / 跟一门课 / 快考试了」三条路径的首次引导。
        </p>
      </div>
      {#if replayGuideError}
        <p class="alert alert-error" role="alert">{replayGuideError}</p>
      {/if}
      <div class="form-actions">
        <button type="button" class="btn" onclick={replayOnboardingGuide}>
          <Icon name="rotate" size={16} />重新体验新人引导
        </button>
        <button type="button" class="btn" onclick={replayFeatureTour}>
          <Icon name="compass" size={16} />重播功能动画导览
        </button>
      </div>
    </section>
  </div>
</div>

<style>
  .zoom-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-top: 14px; }
  .zoom-group { display: flex; flex-direction: column; align-items: stretch; gap: 6px; flex: 1 1 300px; max-width: 460px; min-width: 0; }
  .zoom-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .zoom-label { font-size: 13.5px; font-weight: 600; color: var(--ink-2); }
  .zoom-value { font-size: 14px; font-variant-numeric: tabular-nums; color: var(--ink); }
  .zoom-slider { width: 100%; accent-color: var(--accent, var(--green-700)); cursor: pointer; }
  .zoom-slider:focus-visible { outline: 2px solid var(--accent, var(--green-700)); outline-offset: 4px; border-radius: 6px; }
  .zoom-marks { display: flex; justify-content: space-between; font-size: 11px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .zoom-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--ink-3); }
  .zoom-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .greeting-setting { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .greeting-setting strong { font-size: 15px; font-weight: 600; }
  .nickname-hint { margin: 6px 0 0; font-size: 12.5px; line-height: 1.55; color: var(--ink-2); }
  .update-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 14px; }
  .update-setting-row strong { font-size: 15px; font-weight: 600; }
  .update-setting-row .muted-note { margin-top: 2px; }
  .update-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; flex-wrap: wrap; }
  .update-version { font-size: 13.5px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
  #nickname { max-width: 22rem; }
  .page {
    max-width: var(--content-max);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 48px) 72px;
  }

  .page-head {
    margin-bottom: 22px;
  }

  .quick-anchors { margin: 18px 0 0; }
  .sections[hidden] { display: none; }
  @media (max-width: 600px) {
    .quick-anchors { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .anchor-chip { text-align: center; padding: 8px 1px; font-size: 12px; }
  }

  .sections {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .settings-card {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-head-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.55;
  }


  .offline-status {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
    font-size: 14px;
    color: var(--ink);
  }

  .offline-status li {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .offline-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    background: var(--rule-strong);
  }

  .offline-dot.is-on {
    background: var(--accent);
  }

  .offline-progress {
    height: 4px;
    border-radius: 2px;
    overflow: hidden;
    margin-top: 12px;
    background: var(--rule);
  }

  .offline-progress i {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.3s ease;
  }

  .offline-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
  }

  .offline-line {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }


  /* Learning space style grid */
  .skin-setting-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 12px;
  }

  .skin-setting-btn {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 14px;
    border-radius: 14px;
    border: 1.5px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .skin-setting-btn:hover {
    border-color: var(--rule-strong);
    transform: translateY(-1px);
  }

  .skin-setting-btn.is-active {
    background: var(--green-wash);
    border-color: var(--green-700);
  }

  .skin-setting-thumb {
    width: 78px;
    height: 54px;
    flex-shrink: 0;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--ink) 12%, transparent);
    background: #10243f;
  }

  .skin-setting-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 26%;
    display: block;
  }

  .skin-setting-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .skin-setting-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14.5px;
    font-weight: 650;
    color: var(--ink);
  }

  .skin-setting-badge {
    font-style: normal;
    font-size: 11px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--primary-wash);
    color: var(--green-700);
  }

  .skin-setting-tagline {
    font-size: 12px;
    font-weight: 550;
    color: var(--green-700);
  }

  .skin-setting-desc {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-3);
  }

  /* Theme grid */
  .theme-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 10px;
  }

  .theme-btn {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .theme-btn:hover {
    border-color: var(--rule-strong);
    transform: translateY(-1px);
  }

  .theme-btn.is-active {
    background: var(--green-wash);
    border-color: var(--green-700);
  }

  .theme-swatches {
    position: relative;
    width: 30px;
    height: 30px;
    flex-shrink: 0;
  }

  .swatch-primary {
    display: block;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--card);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
  }

  .swatch-accent {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--card);
  }

  .theme-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .theme-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .theme-btn.is-active .theme-name {
    color: var(--green-800);
  }

  .theme-desc {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .theme-check {
    color: var(--green-700);
    flex-shrink: 0;
    display: inline-flex;
  }

  .advanced > summary { cursor:pointer; font-weight:600; padding:16px; }
  .advanced > section, .sections + .sections { margin-top:16px; }
  .form-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .two-field-row { display:grid; grid-template-columns:repeat(2,1fr); gap:12px; }
  .three-field-row { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .password-wrap {
    position: relative;
  }

  .password-input {
    padding-right: 40px;
  }

  .toggle-key-btn {
    position: absolute;
    right: 5px;
    top: 50%;
    transform: translateY(-50%);
  }

  .privacy-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.5;
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* Sub-panels, lists & pills for G3 sections */
  .sub-panel {
    padding: 15px 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .sub-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .sub-panel-head h3,
  .sub-title {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .checkbox-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
  }

  .checkbox-row :global(.sw-text) {
    font-size: 13.5px;
    color: var(--ink);
  }

  .mini-chips,
  .mode-radio-row,
  .trash-stats-bar,
  .pref-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .mini-chip {
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .mini-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .mini-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 45%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .item-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .list-card {
    padding: 13px 15px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--card);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .list-card.is-disabled {
    opacity: 0.72;
  }

  .list-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .list-card-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .rank-badge {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .list-card-title {
    font-size: 14.5px;
    color: var(--ink);
    word-break: break-word;
  }

  .list-card-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .inline-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .pill-primary {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .pill-success {
    background: var(--success-wash);
    color: var(--success);
  }

  .pill-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .pill-muted {
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .pref-label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .confirm-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--danger-wash);
    border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
    color: var(--danger);
    font-size: 13px;
  }

  .restore-confirm-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  /* Budget & usage */
  .currency-switch {
    display: inline-flex;
    padding: 2px;
    border-radius: 9px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .switch-pill {
    padding: 4px 10px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .switch-pill.is-active {
    background: var(--card);
    color: var(--green-800);
  }

  .warn-banner {
    background: var(--brass-wash);
    border-color: var(--brass-soft);
    color: var(--brass-ink);
  }

  .usage-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }

  .usage-box {
    padding: 12px 14px;
    border-radius: 11px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .usage-label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .usage-val {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .usage-val.val-ok {
    color: var(--success);
  }

  .usage-val.val-warn {
    color: var(--brass-ink);
  }

  .usage-val.val-danger {
    color: var(--danger);
  }

  .usage-sub {
    font-size: 12px;
    color: var(--ink-3);
  }

  /* Backup */
  .backup-ops-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
  }

  .snapshot-create-form {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .text-danger {
    color: var(--danger);
    font-weight: 600;
  }

  /* Page view table */
  /* Bookmarklet (Preserved 100%) */
  .muted-note {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  .hfut-note { display: grid; gap: 8px; }
  .hfut-note p { margin: 0; }
  .hfut-jumps { display: flex; flex-wrap: wrap; gap: 6px; }
  .hfut-jump {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
  }
  .hfut-jump:hover { border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule)); color: var(--ink); }
  .hfut-jump.is-primary {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: var(--green-wash, #e9f5ef);
    color: var(--green-800, #14523d);
  }

  .bookmarklet-card {
    border-color: var(--color-cyan);
    background: var(--accent-wash);
  }

  .bookmarklet-box {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .bookmarklet-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .bookmarklet-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 12px 20px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 2px dashed var(--color-cyan);
    color: var(--ink);
    font-size: 15px;
    font-weight: 700;
    cursor: grab;
    text-decoration: none;
    box-shadow: var(--shadow-soft);
    transition:
      transform var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .bookmarklet-pill:hover {
    background: var(--accent-wash);
    text-decoration: none;
    transform: translateY(-1px);
  }

  .bookmarklet-pill:active {
    cursor: grabbing;
    transform: translateY(0);
  }

  .bookmarklet-pill :global(svg) {
    color: var(--color-cyan);
  }

  .bookmarklet-drag-tag {
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--color-cyan);
    color: #101010;
    font-size: 11.5px;
    font-weight: 700;
  }

  .steps-list {
    margin: 0;
    padding-left: 18px;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  code {
    font-family: var(--font-mono);
    font-size: 12px;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  @media (max-width: 719px) {
    .page {
      padding: var(--page-top-pad, 16px) 16px 36px;
    }

    .settings-card {
      padding: 18px 16px;
    }

    .theme-grid,
    .two-field-row,
    .three-field-row,
    .usage-grid,
    .backup-ops-grid {
      grid-template-columns: 1fr;
    }

    .snapshot-create-form {
      flex-direction: column;
      align-items: stretch;
    }
  }
  .skipped-originals { list-style:none; margin:8px 0 0; padding:0; display:grid; gap:4px; font-size:13px; }
  .skipped-originals li { display:flex; justify-content:space-between; gap:12px; }
  .skipped-originals li span:first-child { min-width:0; overflow-wrap:anywhere; }
  .skipped-originals li span:last-child { white-space:nowrap; opacity:.8; }
</style>
