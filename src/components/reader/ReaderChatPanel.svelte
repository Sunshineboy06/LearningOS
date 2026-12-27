<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    answerFlags,
    chatMessageToFlashcard,
    createChatSession,
    createChatSubSession,
    findRecallSuggestion,
    getArticle,
    getChatSession,
    getMonthlyAiUsage,
    getIcePageContext,
    getOrCreateArticleChatSession,
    importIceWorkspaceFile,
    isMemoryEnabled,
    isProviderUsable,
    listAiProviders,
    listChatMessages,
    listChatSessions,
    listInquiries,
    listMemories,
    onChatChanged,
    onInquiriesChanged,
    onMemoryChanged,
    onProvidersChanged,
    recallCandidatesFromMessages,
    recallSourceFromItem,
    saveAnswerToNotes,
    sendChatMessageStream,
    setAnswerNotUnderstood,
    shouldOfferDiagramInteraction,
    withdrawChatMessage,
    type AiProviderConfig,
    type ChatAttachment,
    type ChatCitation,
    type ChatExploration,
    type ChatMessage,
    type ChatQuote,
    type ChatSession,
    type ChatSourceMode,
    type IceStreamEvent,
    type IcePageContext,
    type IceToolStep,
    type LongTermMemory,
    type RecallItem,
    type RecallSessionCandidate,
    type RecallSourceInput,
    type ThinkingMode
  } from '../../lib';
  import AnswerActions from '../AnswerActions.svelte';
  import ChatWelcome, {
    quickGroupForArticle,
    type QuickGroup,
    type WelcomeSpec
  } from '../ChatWelcome.svelte';
  import ChatSubWindow from './ChatSubWindow.svelte';
  import Icon from '../Icon.svelte';
  import GlassSelect from '../GlassSelect.svelte';
  import VoiceInputButton from '../VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from '../voiceShortcut';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import StreamingMarkdown from '../chat/StreamingMarkdown.svelte';
  import IceAvatar from '../ice/avatar/IceAvatar.svelte';
  import { nextIceAvatarState, type IceAvatarState } from '../ice/avatar/iceAvatarMachine';
  import IceStepTrail from '../ice/chat/IceStepTrail.svelte';
  import GeneratedFilePreview from '../chat/GeneratedFilePreview.svelte';
  import ArtifactReview from '../chat/ArtifactReview.svelte';
  import IceCopyButton from '../ice/chat/IceCopyButton.svelte';
  import IceUsageLine from '../ice/chat/IceUsageLine.svelte';
  import IceSessionUsage from '../ice/chat/IceSessionUsage.svelte';
  import { formatUsageSeconds, summarizeIceConversation } from '../ice/chat/iceUsage';
  import { mergeIceStep, settleIceSteps } from '../ice/chat/iceSteps';
  import RecallPanel from '../RecallPanel.svelte';
  import {
    dismissCompanionHint,
    isCompanionEnabled,
    isCompanionHintDismissed
  } from '../companionPref';
  import { loadThinkingMode, storeThinkingMode, thinkingModeMeta, THINKING_MODES } from '../thinkingModes';
  import { readerPageNeedsImage } from './readerPageImage';
  import { prepareReaderPageContext } from './readerPageOcr';
  import { materialSelectionKey, type MaterialSelectionQuote } from './readerSelection';

  interface RecallRequestProp {
    id: number;
    text: string;
    page?: number;
    blockIndex?: number;
  }

  interface RecallView {
    key: string;
    mode: 'recall' | 'quiz' | 'session';
    source: RecallSourceInput;
    messageId?: string;
    candidates?: RecallSessionCandidate[];
  }

  interface FailedSend {
    key: string;
    text: string;
    quote?: ChatQuote;
    sourceMode: ChatSourceMode;
    thinkingMode: ThinkingMode;
    attachments?: ChatAttachment[];
  }

  interface SendOptions {
    quote?: ChatQuote | null;
    sourceMode?: ChatSourceMode;
    thinkingMode?: ThinkingMode;
    keepComposer?: boolean;
    attachmentsOverride?: ChatAttachment[];
  }

  interface Props {
    articleId: string;
    spaceId?: string;
    currentPage?: number;
    onJumpToPage?: (page: number) => void;
    onJumpToBlock?: (blockIndex: number) => void;
    onClose?: () => void;
    onGoSettings?: (focus?: 'ai' | 'account') => void;
    /** Notifies the reader when the deep-dive sub window opens/closes (for three-pane sizing). */
    onSplitChange?: (open: boolean) => void;
    /** Text selected in the reader, used for quiet local recall hints. */
    selection?: string;
    /** Material text pinned from a reader selection; stays quoted until removed, replaced, or sent. */
    materialSelection?: MaterialSelectionQuote | null;
    onClearMaterialSelection?: () => void;
    /** Explicit "试着回忆" request from the reader selection toolbar. */
    recallRequest?: RecallRequestProp | null;
    onRecallRequestHandled?: () => void;
    /** Deep link (?tab=chat&session=<id>): activate this specific conversation. */
    initialSessionId?: string;
  }

  interface SelectedExcerpt {
    messageId: string;
    text: string;
    start: number;
    end: number;
  }

  let {
    articleId,
    spaceId,
    currentPage,
    onJumpToPage,
    onJumpToBlock,
    onClose,
    onGoSettings,
    onSplitChange,
    selection,
    materialSelection,
    onClearMaterialSelection,
    recallRequest,
    onRecallRequestHandled,
    initialSessionId
  }: Props = $props();

  let session = $state<ChatSession | null>(null);
  let messages = $state<ChatMessage[]>([]);
  let sessionNotice = $state('');
  let ignoreInitialSession = $state(false);
  let lastSessionProp = untrack(() => initialSessionId) ?? '';
  let lastArticleProp = untrack(() => articleId);
  let selectedSessionId = $state('');
  let sessionReload = $state(0);
  let historyOpen = $state(false);
  let historySessions = $state<ChatSession[]>([]);
  let historyLoading = $state(false);
  let historyError = $state('');
  let iceSteps = $state<IceToolStep[]>([]);
  let iceReasoning = $state('');
  let previewPath = $state('');
  let lastAssistantIndex = $derived.by(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === 'assistant') return i;
    }
    return -1;
  });
  let visibleCitationsByMessage = $derived.by(() => {
    const out = new Map<string, Array<{ citation: ChatCitation; number: number }>>();
    for (const msg of messages) {
      if (msg.role !== 'assistant' || !msg.citations?.length) continue;
      const referenced = new Set<number>();
      for (const match of msg.content.matchAll(/\[(\d{1,2})\]/g)) {
        const number = Number(match[1]);
        if (Number.isInteger(number) && number > 0) referenced.add(number);
      }
      if (referenced.size === 0) continue;
      const matched = msg.citations
        .map((citation, index) => ({ citation, number: index + 1 }))
        .filter((item) => referenced.has(item.number));
      if (matched.length > 0) out.set(msg.id, matched);
    }
    return out;
  });
  let iceNotice = $state('');
  let avatarState = $state<IceAvatarState>('idle');
  let taskStatus = $state('');
  let liveContext = $state<{ promptTokens?: number; contextWindow?: number } | null>(null);
  let liveStartedAt = $state<number | undefined>(undefined);
  let sessionUsage = $derived(
    summarizeIceConversation(messages.filter((m) => m.role === 'assistant').map((m) => m.turnMetrics))
  );
  let loadingSession = $state(true);
  let panelEl = $state<HTMLElement | null>(null);
  let selectedExcerpt = $state<SelectedExcerpt | null>(null);
  let quoted = $state<ChatQuote | null>(null);
  let pendingQuote = $state<ChatQuote | null>(null);
  let dismissedSelectionKey = $state('');
  let activeMaterialSelection = $derived(
    materialSelection && materialSelectionKey(materialSelection) !== dismissedSelectionKey
      ? materialSelection
      : null
  );
  let imageContextPage = $derived(activeMaterialSelection?.page ?? currentPage);
  let legacySelectionText = $derived(
    materialSelection === undefined ? (selection ?? '').trim() : ''
  );
  let activeSubSession = $state<ChatSession | null>(null);
  let splitOpenNotified = false;

  // Welcome line: only shown in the UI (never stored or sent), built locally from the scene.
  interface WelcomeArticleMeta {
    title: string;
    group: QuickGroup;
    kind?: string;
  }
  let welcomeArticle = $state<WelcomeArticleMeta | null>(null);
  let welcomeArticleSeq = 0;
  let pageImageHint = $state(false);
  let pageImageWarning = $state('');
  let showWelcome = $state(false);
  let welcomeFrozen = $state<WelcomeSpec | null>(null);

  let sourceMode = $state<ChatSourceMode>('material_assisted');
  let thinkingMode = $state<ThinkingMode>(loadThinkingMode());
  let providers = $state<AiProviderConfig[]>([]);
  let selectedProviderId = $state('');
  let hasLegacyKey = $state(false);
  let budgetBlocked = $state(false);
  let budgetBlockedMsg = $state('');
  let confirmedMemoryCount = $state(0);
  // W4: the user's memory switch, and which memories each answer was given (shown as they are now).
  let memoryEnabled = $state(isMemoryEnabled());
  let memoryById = $state<Map<string, LongTermMemory>>(new Map());
  let usesMemories = $derived(messages.some((m) => m.memoryIds?.length));
  $effect(() => {
    if (!usesMemories) return;
    const loadMemories = async () => { memoryById = new Map((await listMemories()).map((m) => [m.id, m])); };
    void loadMemories();
    return onMemoryChanged(() => void loadMemories());
  });

  let inputText = $state('');
  let sending = $state(false);
  let usageNow = $state(Date.now());
  $effect(() => {
    if (!sending) return;
    usageNow = Date.now();
    const timer = setInterval(() => {
      usageNow = Date.now();
    }, 500);
    return () => clearInterval(timer);
  });
  let usageLiveText = $derived(
    sending && liveStartedAt !== undefined
      ? formatUsageSeconds(Math.max(0, usageNow - liveStartedAt))
      : ''
  );
  let hasUsageData = $derived(
    sending ||
      Boolean(liveContext) ||
      sessionUsage.turns > 0 ||
      sessionUsage.totalTokens !== undefined ||
      sessionUsage.contextTokens !== undefined
  );
  let withdrawing = $state(false);
  let pendingUserText = $state('');
  let pendingUserAttachments = $state<ChatAttachment[]>([]);
  let streamingText = $state('');
  let errorBanner = $state('');
  let errorNeedsSettings = $state(false);
  let failedSend = $state<FailedSend | null>(null);
  let attachments = $state<ChatAttachment[]>([]);
  let attachmentBusy = $state(false);
  let attachmentNotice = $state('');
  let attachImageInput = $state<HTMLInputElement | null>(null);
  let attachFileInput = $state<HTMLInputElement | null>(null);

  let flashcardBusy = $state<Record<string, boolean>>({});
  let flashcardSaved = $state<Record<string, boolean>>({});
  let flashcardError = $state<Record<string, string>>({});
  // D2: answer actions (知识库 note + 标记为没懂). Loaded once per conversation.
  let answerFlagMap = $state<Record<string, { noteId?: string; notUnderstood: boolean }>>({});
  let inquiryMessageIds = $state<Set<string>>(new Set());
  let noteBusy = $state<Record<string, boolean>>({});
  let noteNotice = $state<Record<string, string>>({});
  let noteError = $state<Record<string, string>>({});
  let markBusy = $state<Record<string, boolean>>({});
  let markError = $state<Record<string, string>>({});
  let markHidden = $state<Record<string, boolean>>({});

  let listEl = $state<HTMLElement | null>(null);
  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let autoFollow = $state(true);
  let showJump = $state(false);
  let composing = $state(false);
  let compositionEndedAt = 0;

  let activeAbort: AbortController | null = null;
  let sessionLoadSeq = 0;
  let followFrame: number | null = null;
  const AUTO_FOLLOW_THRESHOLD = 80;
  const JUMP_TO_BOTTOM_THRESHOLD = 160;

  // Recall practice / quiz and quiet local hints (no extra model requests).
  let recallState = $state<RecallView | null>(null);
  let inputFocused = $state(false);
  let proactiveHint = $state<{
    key: string;
    text: string;
    messageId?: string;
    selection?: string;
  } | null>(null);
  let recurrence = $state<RecallItem | null>(null);
  let recurrenceKey = $state('');
  let hintTimer: ReturnType<typeof setTimeout> | null = null;
  let hintSeq = 0;
  let recurrenceSeq = 0;
  let recallRequestSeq = 0;
  let lastPageSeen = untrack(() => currentPage);
  let collapsedAnswerId = $derived(
    recallState?.mode === 'quiz' && recallState.messageId ? recallState.messageId : ''
  );

  let usableProviders = $derived(providers.filter((p) => isProviderUsable(p)));
  let hasUsableAi = $derived(usableProviders.length > 0 || hasLegacyKey);

  // Re-run only when the actual target changes; parent re-renders with the same ids must not reset the chat.
  let sessionKey = $derived(
    `${articleId}\u0000${spaceId ?? ''}\u0000${selectedSessionId}\u0000${initialSessionId ?? ''}\u0000${sessionReload}`
  );
  let welcomeArticleKey = $derived(articleId);

  // Load the material's title/type for the welcome line alongside the session.
  $effect(() => {
    const targetId = welcomeArticleKey;
    const seq = ++welcomeArticleSeq;
    welcomeArticle = null;
    if (!targetId) return;
    void getArticle(targetId)
      .then((article) => {
        if (seq !== welcomeArticleSeq) return;
        welcomeArticle = article
          ? { title: article.title, group: quickGroupForArticle(article), kind: article.kind }
          : null;
      })
      .catch(() => {
        if (seq === welcomeArticleSeq) welcomeArticle = null;
      });
  });

  // Tell the learner when the current PDF page is image-only so they know a screenshot is sent.
  $effect(() => {
    const kind = welcomeArticle?.kind;
    const targetId = articleId;
    const page = imageContextPage;
    pageImageWarning = '';
    if (!targetId || page === undefined || kind !== 'pdf') {
      pageImageHint = false;
      return;
    }
    let cancelled = false;
    pageImageHint = false;
    void readerPageNeedsImage(targetId, page)
      .then((needed) => {
        if (!cancelled) pageImageHint = needed;
      })
      .catch(() => {
        if (!cancelled) pageImageHint = false;
      });
    return () => {
      cancelled = true;
    };
  });

  let liveWelcome: WelcomeSpec | null = $derived.by(() => {
    if (!showWelcome) return null;
    if (sourceMode === 'chat') return { kind: 'free', materialGroup: 'free' };
    return {
      kind: 'reader',
      title: welcomeArticle?.title ?? '',
      page: currentPage,
      materialGroup: welcomeArticle?.group ?? 'textbook'
    };
  });
  let welcomeSpec: WelcomeSpec | null = $derived(welcomeFrozen ?? liveWelcome);

  // Chips in the composer bar: a long label, plus a short one for a narrow panel.
  let materialLabel = $derived(
    sourceMode === 'material_assisted'
      ? currentPage !== undefined ? `结合材料 · 第 ${currentPage} 页` : '结合材料'
      : '自由问答'
  );
  let materialShort = $derived(
    sourceMode === 'material_assisted' ? (currentPage !== undefined ? `p${currentPage}` : '材料') : '自由'
  );
  let selectedProvider = $derived(providers.find((p) => p.id === selectedProviderId));
  let providerShort = $derived(selectedProvider ? selectedProvider.label : '自动');
  let providerTitle = $derived(
    selectedProvider ? `${selectedProvider.label} · ${selectedProvider.model}` : '默认模型（自动选择已配置的服务商）'
  );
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
  const thinkingOptions = THINKING_MODES.map((mode) => ({
    value: mode.id,
    label: mode.label,
    description: mode.hint
  }));

  function pickThinking(mode: ThinkingMode) {
    storeThinkingMode(mode);
    thinkingMode = mode;
  }

  function insertDictation(text: string) {
    const clean = text.trim();
    if (!clean) return;
    const el = inputEl;
    if (!el) {
      inputText = inputText.trim() ? `${inputText.trim()} ${clean}` : clean;
      return;
    }
    const start = el.selectionStart ?? inputText.length;
    const end = el.selectionEnd ?? start;
    const before = inputText.slice(0, start);
    const after = inputText.slice(end);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const inserted = `${needsSpace ? ' ' : ''}${clean}`;
    inputText = `${before}${inserted}${after}`;
    void tick().then(() => {
      const pos = before.length + inserted.length;
      el.focus();
      el.setSelectionRange(pos, pos);
      handleTextareaInput();
    });
  }

  function goSettings(focus: 'ai' | 'account' = 'ai') {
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
        budgetBlockedMsg =
          usage.dailyRatio >= 1 && (usage.config.dailyTokenLimit || usage.config.dailyCostLimitUsd)
            ? '今日 AI 用量已达你在设置中配置的预算上限'
            : '本月 AI 用量已达你在设置中配置的预算上限';
      } else {
        budgetBlockedMsg = '';
      }
    } catch {
      budgetBlocked = false;
      budgetBlockedMsg = '';
    }
  }

  async function refreshMemoryCount(targetSpaceId?: string) {
    if (!targetSpaceId) {
      confirmedMemoryCount = 0;
      return;
    }
    try {
      const [spaceMems, globalMems] = await Promise.all([
        listMemories(targetSpaceId, 'confirmed'),
        listMemories(null, 'confirmed')
      ]);
      confirmedMemoryCount = spaceMems.length + globalMems.length;
    } catch {
      confirmedMemoryCount = 0;
    }
  }

  async function refreshInquiriesAndFlags(rows: ChatMessage[]) {
    const ids = rows.filter((m) => m.role === 'assistant').map((m) => m.id);
    try {
      const [flags, inquiries] = await Promise.all([
        ids.length > 0 ? answerFlags(ids) : Promise.resolve({}),
        listInquiries()
      ]);
      answerFlagMap = { ...answerFlagMap, ...flags };
      inquiryMessageIds = new Set(
        inquiries.map((i) => i.messageId).filter((id): id is string => Boolean(id))
      );
    } catch {
      // Keep whatever we have on transient read errors.
    }
  }

  async function reloadMessages(sessionId: string): Promise<ChatMessage[] | null> {
    try {
      const rows = await listChatMessages(sessionId);
      if (session?.id === sessionId) {
        messages = rows;
        void refreshInquiriesAndFlags(rows);
      }
      return rows;
    } catch {
      // Keep current view on transient read errors
      return null;
    }
  }

  function scrollToBottom(instant = false) {
    if (!listEl) return;
    if (instant) {
      listEl.scrollTop = listEl.scrollHeight;
    } else {
      listEl.scrollTo({ top: listEl.scrollHeight, behavior: 'smooth' });
    }
  }

  function scheduleFollowScroll() {
    if (followFrame !== null) return;
    followFrame = requestAnimationFrame(() => {
      followFrame = null;
      if (!autoFollow || !listEl) return;
      listEl.scrollTop = listEl.scrollHeight;
    });
  }

  function cancelFollowScroll() {
    if (followFrame === null) return;
    cancelAnimationFrame(followFrame);
    followFrame = null;
  }

  function handleListScroll() {
    if (!listEl) return;
    const distanceToBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    autoFollow = distanceToBottom <= AUTO_FOLLOW_THRESHOLD;
    showJump = distanceToBottom > JUMP_TO_BOTTOM_THRESHOLD;
  }

  function handleListWheel(e: WheelEvent) {
    if (e.deltaY < 0) {
      // User-initiated scroll-up hands control back to the reader immediately.
      autoFollow = false;
    }
  }

  function handleCompositionStart() {
    composing = true;
  }

  function handleCompositionEnd() {
    composing = false;
    compositionEndedAt = Date.now();
  }

  function stopStreaming() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  }

  // Subscribe to provider, chat, and memory changes
  $effect(() => {
    refreshProviders();
    const unsubProviders = onProvidersChanged(() => refreshProviders());
    const unsubChat = onChatChanged(() => {
      const sid = untrack(() => session?.id);
      if (sid && !untrack(() => sending)) {
        void reloadMessages(sid);
      }
    });
    const unsubInquiries = onInquiriesChanged(() => {
      const rows = untrack(() => messages);
      void refreshInquiriesAndFlags(rows);
    });
    const unsubMemory = onMemoryChanged(() => {
      memoryEnabled = isMemoryEnabled();
      void refreshMemoryCount(spaceId);
    });
    return () => {
      unsubProviders();
      unsubChat();
      unsubInquiries();
      unsubMemory();
    };
  });

  // Load or switch session when articleId / spaceId changes
  $effect(() => {
    void sessionKey;
    const targetArticleId = untrack(() => articleId);
    const targetSpaceId = untrack(() => spaceId);
    const sessionId = untrack(() => initialSessionId);
    if (targetArticleId !== lastArticleProp) {
      lastArticleProp = targetArticleId;
      selectedSessionId = '';
      ignoreInitialSession = false;
      historyOpen = false;
    }
    if ((initialSessionId ?? '') !== lastSessionProp) {
      lastSessionProp = initialSessionId ?? '';
      ignoreInitialSession = false;
    }
    const useInitial = untrack(() => ignoreInitialSession);
    const explicitSessionId = untrack(() => selectedSessionId) || sessionId;
    const targetSessionId = useInitial ? undefined : explicitSessionId;
    const seq = ++sessionLoadSeq;

    untrack(() => {
      stopStreaming();
      sending = false;
      withdrawing = false;
      pendingUserText = '';
      pendingUserAttachments = [];
      attachments = [];
      attachmentNotice = '';
      attachmentBusy = false;
      streamingText = '';
      errorBanner = '';
      errorNeedsSettings = false;
      sessionNotice = '';
      failedSend = null;
      loadingSession = true;
      autoFollow = true;
      showJump = false;
      showWelcome = false;
      welcomeFrozen = null;
      selectedExcerpt = null;
      quoted = null;
      pendingQuote = null;
      activeSubSession = null;
      recallState = null;
      proactiveHint = null;
      recurrence = null;
      recurrenceKey = '';
      iceSteps = [];
      iceReasoning = '';
      iceNotice = '';
      avatarState = 'idle';
      taskStatus = '';
      liveContext = null;
      liveStartedAt = undefined;
      if (hintTimer) {
        clearTimeout(hintTimer);
        hintTimer = null;
      }
      hintSeq++;
      recurrenceSeq++;
    });

    void refreshMemoryCount(targetSpaceId);

    void (async () => {
      try {
        let s: ChatSession | null = null;
        if (targetSessionId) {
          const candidate = await getChatSession(targetSessionId).catch(() => undefined);
          if (seq !== sessionLoadSeq) return;
          if (
            !candidate ||
            (candidate.articleId && candidate.articleId !== targetArticleId) ||
            candidate.parentSessionId
          ) {
            session = null;
            messages = [];
            loadingSession = false;
            showWelcome = false;
            sessionNotice = '找不到这个对话，它可能已被删除或不存在。';
            return;
          }
          s = candidate;
        } else {
          s = await getOrCreateArticleChatSession(targetArticleId, targetSpaceId);
          if (seq !== sessionLoadSeq) return;
        }
        session = s;
        if (s.sourceMode === 'chat' || s.sourceMode === 'material_assisted') {
          sourceMode = s.sourceMode;
        }
        const rows = await listChatMessages(s.id);
        if (seq !== sessionLoadSeq) return;
        messages = rows;
        showWelcome = rows.length === 0;
        welcomeFrozen = null;
        loadingSession = false;
        answerFlagMap = {};
        markHidden = {};
        noteNotice = {};
        noteError = {};
        markError = {};
        void refreshInquiriesAndFlags(rows);
        await tick();
        scrollToBottom(true);
      } catch (err) {
        if (seq !== sessionLoadSeq) return;
        loadingSession = false;
        errorBanner = err instanceof Error ? err.message : '加载 Ice 对话失败';
      }
    })();

    return () => {
      stopStreaming();
    };
  });

  function historyStamp(ts: number): string {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function toggleHistory() {
    if (historyOpen) {
      historyOpen = false;
      return;
    }
    historyOpen = true;
    historyLoading = true;
    historyError = '';
    try {
      const list = await listChatSessions(spaceId ? { spaceId } : {});
      historySessions = list
        .filter((item) => !item.parentSessionId && item.articleId === articleId)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20);
    } catch (err) {
      historyError = err instanceof Error && err.message.trim() ? err.message : '读取历史对话失败，请稍后重试。';
      historySessions = [];
    } finally {
      historyLoading = false;
    }
  }

  function selectHistorySession(item: ChatSession) {
    if (sending || withdrawing) return;
    historyOpen = false;
    selectedSessionId = item.id;
    ignoreInitialSession = false;
    sessionReload += 1;
  }

  async function startNewArticleChat() {
    if (sending || withdrawing) return;
    historyOpen = false;
    try {
      const created = await createChatSession({
        articleId,
        ...(spaceId ? { spaceId } : {}),
        sourceMode: 'material_assisted',
        origin: 'reader'
      });
      selectedSessionId = created.id;
      ignoreInitialSession = false;
      sessionReload += 1;
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : '新建对话失败';
    }
  }

  // Auto-follow streaming output when user hasn't scrolled up
  $effect(() => {
    const _len = streamingText.length;
    const _count = messages.length;
    const _sending = sending;
    if (!autoFollow || (_len === 0 && _count === 0 && !_sending)) return;
    scheduleFollowScroll();
  });

  onDestroy(() => {
    stopStreaming();
    cancelFollowScroll();
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintSeq++;
    recurrenceSeq++;
    if (splitOpenNotified) {
      splitOpenNotified = false;
      onSplitChange?.(false);
    }
  });

  $effect(() => {
    const open = activeSubSession !== null;
    if (open === splitOpenNotified) return;
    splitOpenNotified = open;
    onSplitChange?.(open);
  });

  // ---- Quote selected output / deep-dive sub window -------------------------------------------

  function assistantContentEl(messageId: string): HTMLElement | null {
    if (!panelEl) return null;
    return (
      Array.from(panelEl.querySelectorAll<HTMLElement>('.assistant-content')).find(
        (el) => el.dataset.messageId === messageId
      ) ?? null
    );
  }

  function textLength(node: Node): number {
    if (node.nodeType === Node.TEXT_NODE) return (node as Text).data.length;
    let total = 0;
    for (const child of Array.from(node.childNodes)) total += textLength(child);
    return total;
  }

  function offsetIn(root: HTMLElement, container: Node, offset: number): number | null {
    if (!root.contains(container)) return null;
    let total = 0;
    function visit(node: Node): boolean {
      if (node === container) {
        if (node.nodeType === Node.TEXT_NODE) {
          total += Math.min(offset, (node as Text).data.length);
          return true;
        }
        const children = Array.from(node.childNodes);
        const limit = Math.min(offset, children.length);
        for (let i = 0; i < limit; i++) total += textLength(children[i]);
        return true;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        total += (node as Text).data.length;
        return false;
      }
      for (const child of Array.from(node.childNodes)) {
        if (visit(child)) return true;
      }
      return false;
    }
    return visit(root) ? total : null;
  }

  function captureSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      selectedExcerpt = null;
      return;
    }
    const range = sel.getRangeAt(0);
    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as Element)
        : range.startContainer.parentElement;
    const endEl =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as Element)
        : range.endContainer.parentElement;
    const content = startEl?.closest<HTMLElement>('.assistant-content') ?? null;
    if (!content || content !== (endEl?.closest<HTMLElement>('.assistant-content') ?? null)) {
      selectedExcerpt = null;
      return;
    }
    const messageId = content.dataset.messageId ?? '';
    const start = offsetIn(content, range.startContainer, range.startOffset);
    const end = offsetIn(content, range.endContainer, range.endOffset);
    if (!messageId || start === null || end === null || end <= start) {
      selectedExcerpt = null;
      return;
    }
    const full = content.textContent ?? '';
    if (start >= full.length) {
      selectedExcerpt = null;
      return;
    }
    const raw = full.slice(start, Math.min(end, full.length));
    const text = raw.trim();
    if (!text) {
      selectedExcerpt = null;
      return;
    }
    const lead = raw.length - raw.trimStart().length;
    const bounded = text.slice(0, 6000);
    selectedExcerpt = {
      messageId,
      text: bounded,
      start: start + lead,
      end: start + lead + bounded.length
    };
  }

  function clearSelection() {
    selectedExcerpt = null;
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // Selection API may be unavailable in tests.
    }
  }

  function handleDocumentMouseUp(event: MouseEvent) {
    if ((event.target as Element | null)?.closest('.chat-composer, .answer-quote-actions, .explored-list')) {
      return;
    }
    captureSelection();
  }

  function handleDocumentKeyUp(event: KeyboardEvent) {
    if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (event.key === 'Escape') {
      clearSelection();
      return;
    }
    if (event.shiftKey || ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      captureSelection();
    }
  }

  function setQuote(excerpt: SelectedExcerpt) {
    const text = excerpt.text.trim();
    if (!text) return;
    quoted = { messageId: excerpt.messageId, text: text.slice(0, 4000) };
    clearSelection();
    void tick().then(() => {
      inputEl?.focus();
      handleTextareaInput();
    });
  }

  function quoteSelection() {
    if (selectedExcerpt) setQuote(selectedExcerpt);
  }

  function wholeMessageExcerpt(message: ChatMessage): SelectedExcerpt | null {
    const el = assistantContentEl(message.id);
    const raw = el?.textContent ?? message.content;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const lead = raw.length - raw.trimStart().length;
    const text = trimmed.slice(0, 4000);
    return { messageId: message.id, text, start: lead, end: lead + text.length };
  }

  function quoteFromMessage(message: ChatMessage) {
    const excerpt =
      selectedExcerpt?.messageId === message.id
        ? selectedExcerpt
        : wholeMessageExcerpt(message);
    if (excerpt) setQuote(excerpt);
  }

  async function startExploration(excerpt: SelectedExcerpt) {
    if (!session) {
      errorBanner = '会话尚未加载，请稍后再试。';
      return;
    }
    if (!hasUsableAi) {
      errorBanner = '还没配好 AI。可以先在设置里配置服务商或进入账号登录，再继续追问。';
      errorNeedsSettings = true;
      return;
    }
    errorBanner = '';
    errorNeedsSettings = false;
    try {
      const child = await createChatSubSession({
        parentSessionId: session.id,
        parentMessageId: excerpt.messageId,
        quote: excerpt.text,
        ...(excerpt.start >= 0 ? { start: excerpt.start, end: excerpt.end } : {})
      });
      clearSelection();
      await reloadMessages(session.id);
      activeSubSession = child;
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : '打开深究子窗口失败';
    }
  }

  function exploreSelection() {
    if (selectedExcerpt) void startExploration(selectedExcerpt);
  }

  function exploreFromMessage(message: ChatMessage) {
    const excerpt =
      selectedExcerpt?.messageId === message.id
        ? selectedExcerpt
        : wholeMessageExcerpt(message);
    if (excerpt) void startExploration(excerpt);
  }

  async function openExploration(sessionId: string) {
    try {
      const child = await getChatSession(sessionId);
      if (!child?.parentSessionId) {
        errorBanner = '找不到这个深究子窗口的记录。';
        return;
      }
      errorBanner = '';
      activeSubSession = child;
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : '打开深究子窗口失败';
    }
  }

  function handleAssistantContentClick(event: MouseEvent) {
    const mark = (event.target as Element | null)?.closest<HTMLElement>('.explored-mark');
    if (!mark) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) return;
    const content = event.currentTarget as HTMLElement;
    const message = messages.find((m) => m.id === content.dataset.messageId);
    const exploration = message?.explorations?.find((x) => x.id === mark.dataset.explorationId);
    if (exploration) void openExploration(exploration.sessionId);
  }

  function applyExplorationMarks(el: HTMLElement, explorations?: ChatExploration[]) {
    for (const mark of Array.from(el.querySelectorAll('mark.explored-mark'))) {
      const parent = mark.parentNode;
      if (!parent) continue;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
    }
    el.normalize();
    const full = el.textContent ?? '';
    if (!full) return;
    const fullTrimmed = full.trim();
    // Whole-answer deep dives stay reachable from the explored list below the message; wrapping
    // the entire answer in mark.explored-mark just looks like every word is selected.
    const list = (explorations ?? []).filter((item) => {
      const text = item.text.trim();
      return text.length > 0 && text !== fullTrimmed;
    });
    if (list.length === 0) return;
    const ranges: Array<{ start: number; end: number; id: string }> = [];
    for (const exploration of list) {
      const text = exploration.text.trim();
      let start = typeof exploration.start === 'number' ? exploration.start : -1;
      let end = typeof exploration.end === 'number' ? exploration.end : -1;
      if (start < 0 || end <= start || full.slice(start, end) !== exploration.text) {
        const typed = typeof exploration.start === 'number' && typeof exploration.end === 'number'
          ? full.slice(exploration.start, exploration.end)
          : '';
        if (!(typed === text)) {
          const found = full.indexOf(text);
          if (found < 0) continue;
          start = found;
          end = found + text.length;
        } else {
          start = exploration.start!;
          end = exploration.end!;
        }
      }
      if (start < 0 || end <= start) continue;
      ranges.push({ start: Math.max(0, start), end: Math.min(full.length, end), id: exploration.id });
    }
    if (ranges.length === 0) return;
    const textNodes: Array<{ node: Text; start: number; text: string }> = [];
    let position = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const textNode = node as Text;
      textNodes.push({ node: textNode, start: position, text: textNode.data });
      position += textNode.data.length;
    }
    for (const item of textNodes) {
      const nodeStart = item.start;
      const nodeEnd = nodeStart + item.text.length;
      const overlapping = ranges.filter((r) => r.end > nodeStart && r.start < nodeEnd);
      if (overlapping.length === 0) continue;
      const boundaries = new Set<number>([nodeStart, nodeEnd]);
      for (const range of overlapping) {
        boundaries.add(Math.max(nodeStart, range.start));
        boundaries.add(Math.min(nodeEnd, range.end));
      }
      const points = [...boundaries].sort((a, b) => a - b);
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < points.length - 1; i++) {
        const from = points[i];
        const to = points[i + 1];
        if (to <= from) continue;
        const slice = item.text.slice(from - nodeStart, to - nodeStart);
        const cover = overlapping.filter((r) => r.start <= from && r.end >= to);
        if (cover.length > 0) {
          const chosen = cover[cover.length - 1];
          const mark = document.createElement('mark');
          mark.className = 'explored-mark';
          mark.dataset.explorationId = chosen.id;
          mark.title = '已深究 · 点击打开对应子窗口';
          mark.textContent = slice;
          fragment.appendChild(mark);
        } else {
          fragment.appendChild(document.createTextNode(slice));
        }
      }
      item.node.parentNode?.replaceChild(fragment, item.node);
    }
  }

  $effect(() => {
    const rows = messages;
    if (!panelEl) return;
    void tick().then(() => {
      if (!panelEl) return;
      for (const el of panelEl.querySelectorAll<HTMLElement>('.assistant-content[data-message-id]')) {
        const message = rows.find((m) => m.id === el.dataset.messageId);
        applyExplorationMarks(el, message?.explorations);
      }
    });
  });

  function isBudgetError(err: unknown): boolean {
    if (err instanceof AiError && err.status === 429 && err.message.includes('预算')) return true;
    if (err instanceof Error && (err.message.includes('Token 用量') || err.message.includes('预算'))) {
      return true;
    }
    return false;
  }

  // ---- Recall practice, quiz and quiet local hints ---------------------------------------------

  function questionBefore(messageId: string): string {
    const index = messages.findIndex((m) => m.id === messageId);
    for (let i = index - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].content;
    }
    return '';
  }

  function answerSourceFor(msg: ChatMessage): RecallSourceInput {
    return {
      kind: 'answer',
      content: msg.content,
      question: questionBefore(msg.id),
      ...(welcomeArticle?.title ? { articleTitle: welcomeArticle.title } : {}),
      articleId,
      ...(spaceId ? { spaceId } : {}),
      ...(session?.id ? { sessionId: session.id } : {}),
      messageId: msg.id,
      ...(currentPage !== undefined ? { page: currentPage } : {})
    };
  }

  function openRecallForMessage(msg: ChatMessage) {
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `answer-recall:${msg.id}:${Date.now()}`,
      mode: 'recall',
      source: answerSourceFor(msg),
      messageId: msg.id
    };
  }

  function openQuizForMessage(msg: ChatMessage) {
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `answer-quiz:${msg.id}:${Date.now()}`,
      mode: 'quiz',
      source: answerSourceFor(msg),
      messageId: msg.id
    };
  }

  function openSelectionRecall(text: string, page?: number, blockIndex?: number) {
    const clean = text.trim();
    if (!clean) return;
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `selection:${page ?? ''}:${blockIndex ?? ''}:${clean.slice(0, 40)}:${Date.now()}`,
      mode: 'recall',
      source: {
        kind: 'selection',
        content: clean,
        question: '这段内容的关键意思是什么？',
        ...(welcomeArticle?.title ? { articleTitle: welcomeArticle.title } : {}),
        articleId,
        ...(spaceId ? { spaceId } : {}),
        ...(page !== undefined ? { page } : {}),
        ...(blockIndex !== undefined ? { blockIndex } : {})
      }
    };
  }

  function openItemRecall(item: RecallItem) {
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `item-recall:${item.id}:${Date.now()}`,
      mode: 'recall',
      source: recallSourceFromItem(item)
    };
  }

  function openSessionRecall() {
    const candidates = recallCandidatesFromMessages(messages);
    if (!candidates.length) return;
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `session:${Date.now()}`,
      mode: 'session',
      source: {
        kind: 'answer',
        content: '',
        ...(welcomeArticle?.title ? { articleTitle: welcomeArticle.title } : {}),
        articleId,
        ...(spaceId ? { spaceId } : {}),
        ...(session?.id ? { sessionId: session.id } : {}),
        ...(currentPage !== undefined ? { page: currentPage } : {})
      },
      candidates
    };
  }

  function closeRecall() {
    recallState = null;
  }

  function jumpFromRecall(target: {
    articleId?: string;
    page?: number;
    blockIndex?: number;
    lessonId?: string;
    messageId?: string;
  }) {
    recallState = null;
    if (target.articleId && target.articleId !== articleId) {
      location.hash = `#/read/${encodeURIComponent(target.articleId)}${target.page !== undefined ? `?page=${target.page}` : ''}`;
      return;
    }
    if (target.blockIndex !== undefined && onJumpToBlock) {
      onJumpToBlock(target.blockIndex);
      return;
    }
    if (target.page !== undefined && onJumpToPage) {
      onJumpToPage(target.page);
      return;
    }
    if (target.messageId) {
      const el = assistantContentEl(target.messageId);
      el?.scrollIntoView({ block: 'center' });
    }
  }

  function scheduleAnswerHint(messageId: string) {
    const key = `after:${messageId}`;
    if (!isCompanionEnabled() || isCompanionHintDismissed(key) || recallState || sending) return;
    proactiveHint = {
      key,
      messageId,
      text: '刚讲完一个要点，试着合上答案，用自己的话讲一遍？'
    };
    recurrence = null;
  }

  function dismissHint() {
    if (proactiveHint) {
      dismissCompanionHint(proactiveHint.key);
      proactiveHint = null;
    }
  }

  function dismissRecurrence() {
    if (recurrence) dismissCompanionHint(recurrenceKey);
    recurrence = null;
  }

  function openCurrentRecurrence() {
    if (recurrence) openItemRecall(recurrence);
  }

  function jumpCurrentRecurrence() {
    const item = recurrence;
    recurrence = null;
    if (!item) return;
    jumpFromRecall({
      ...(item.articleId ? { articleId: item.articleId } : {}),
      ...(item.page !== undefined ? { page: item.page } : {}),
      ...(item.blockIndex !== undefined ? { blockIndex: item.blockIndex } : {}),
      ...(item.lessonId ? { lessonId: item.lessonId } : {}),
      ...(item.messageId ? { messageId: item.messageId } : {})
    });
  }

  function openHintRecall() {
    const hint = proactiveHint;
    if (!hint) return;
    if (hint.messageId) {
      const msg = messages.find((m) => m.id === hint.messageId);
      if (msg) openRecallForMessage(msg);
    } else if (hint.selection) {
      openSelectionRecall(hint.selection, currentPage);
    }
    proactiveHint = null;
  }

  function openHintQuiz() {
    const hint = proactiveHint;
    if (!hint) return;
    if (hint.messageId) {
      const msg = messages.find((m) => m.id === hint.messageId);
      if (msg) openQuizForMessage(msg);
    }
    proactiveHint = null;
  }

  $effect(() => {
    const request = recallRequest;
    if (!request) return;
    untrack(() => {
      if (request.id === recallRequestSeq) return;
      recallRequestSeq = request.id;
      openSelectionRecall(request.text, request.page, request.blockIndex);
      onRecallRequestHandled?.();
    });
  });

  $effect(() => {
    const sel = (selection ?? '').trim();
    const page = currentPage;
    const aid = articleId;
    untrack(() => {
      if (hintTimer) {
        clearTimeout(hintTimer);
        hintTimer = null;
      }
      if (page !== lastPageSeen) {
        lastPageSeen = page;
        proactiveHint = null;
        return;
      }
      if (!sel || sel.length < 12) {
        if (proactiveHint && !proactiveHint.messageId) proactiveHint = null;
        return;
      }
      if (inputFocused || sending || recallState || !isCompanionEnabled()) return;
      const key = `selection:${aid}:${page ?? ''}:${sel.slice(0, 60)}`;
      if (isCompanionHintDismissed(key)) return;
      const seq = ++hintSeq;
      hintTimer = setTimeout(() => {
        hintTimer = null;
        if (seq !== hintSeq) return;
        if (!isCompanionEnabled() || inputFocused || sending || recallState) return;
        if ((selection ?? '').trim() !== sel || currentPage !== page) return;
        proactiveHint = {
          key,
          text: '选中的这段，先合上原文回想它的意思，再看一眼？',
          selection: sel
        };
        recurrence = null;
      }, 900);
    });
  });

  $effect(() => {
    const page = currentPage;
    const aid = articleId;
    const sel = (selection ?? '').trim();
    const count = messages.length;
    void count;
    untrack(async () => {
      const seq = ++recurrenceSeq;
      recurrence = null;
      recurrenceKey = '';
      if (!isCompanionEnabled() || sending || recallState || inputFocused) return;
      if (typeof findRecallSuggestion !== 'function') return;
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
      const query = sel || lastUser;
      try {
        const found = await findRecallSuggestion({
          articleId: aid,
          ...(spaceId ? { spaceId } : {}),
          ...(page !== undefined ? { page } : {}),
          ...(query ? { query } : {})
        });
        if (seq !== recurrenceSeq || !found) return;
        const key = `suggest:${found.id}:${aid}:${page ?? ''}`;
        if (isCompanionHintDismissed(key)) return;
        if (recallState || sending || inputFocused || !isCompanionEnabled()) return;
        recurrence = found;
        recurrenceKey = key;
      } catch {
        // Local lookup unavailable: stay quiet rather than interrupt reading.
      }
    });
  });

  function dismissMaterialSelection() {
    const current = activeMaterialSelection;
    if (!current) return;
    dismissedSelectionKey = materialSelectionKey(current);
    onClearMaterialSelection?.();
  }

  function imageAttachmentsOf(list: ChatAttachment[] | undefined): ChatAttachment[] {
    return (list ?? []).filter((item) => item.kind === 'image');
  }

  function fileAttachmentsOf(list: ChatAttachment[] | undefined): ChatAttachment[] {
    return (list ?? []).filter((item) => item.kind === 'file');
  }

  function removeAttachment(index: number) {
    attachments = attachments.filter((_, i) => i !== index);
  }

  async function pickAttachmentImages(event: Event) {
    const inputEl = event.currentTarget as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (sending) return;
    errorBanner = '';
    errorNeedsSettings = false;
    attachmentNotice = '';
    for (const file of files.slice(0, 4)) {
      if (!file.type.startsWith('image/')) continue;
      if (attachments.filter((item) => item.kind === 'image').length >= 4) {
        errorBanner = '一次最多附带 4 张图片';
        break;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'));
          reader.readAsDataURL(file);
        });
        attachments = [...attachments, { kind: 'image', mime: file.type || 'image/jpeg', dataUrl, name: file.name }];
      } catch (err) {
        errorBanner = err instanceof Error && err.message ? err.message : '图片读取失败';
      }
    }
  }

  async function pickAttachmentFiles(event: Event) {
    const inputEl = event.currentTarget as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (sending || attachmentBusy) return;
    attachmentBusy = true;
    errorBanner = '';
    errorNeedsSettings = false;
    attachmentNotice = '';
    try {
      for (const file of files.slice(0, 4)) {
        if (attachments.filter((item) => item.kind === 'file').length >= 4) {
          errorBanner = '一次最多附带 4 个文件';
          break;
        }
        try {
          const uploaded = await importIceWorkspaceFile(file);
          attachments = [
            ...attachments,
            {
              kind: 'file',
              mime: uploaded.mime,
              name: uploaded.name,
              size: uploaded.size,
              workspacePath: uploaded.path,
              ...(uploaded.truncated ? { truncated: true } : {})
            }
          ];
          if (uploaded.truncated) {
            attachmentNotice = `${uploaded.name} 内容较长，已截取前 ${uploaded.text.length} 字保存到工作区`;
          }
        } catch (err) {
          errorBanner = err instanceof Error && err.message.trim() ? err.message : '文件读取失败';
        }
      }
    } finally {
      attachmentBusy = false;
    }
  }

  function readerIceContext(): IcePageContext {
    const raw = typeof getIcePageContext === 'function' ? getIcePageContext() : undefined;
    const currentBase = raw && raw.page === 'reader' && raw.articleId === articleId ? raw : undefined;
    const route = `#/read/${encodeURIComponent(articleId)}?tab=chat`;
    const selected = activeMaterialSelection;
    const selectedPage = selected?.page;
    const selectedText = selected?.text.trim() || legacySelectionText;
    return {
      ...(currentBase ?? {
        page: 'reader' as const,
        route,
        title: '沉浸阅读',
        ...(raw?.availablePageActions?.length
          ? { availablePageActions: [...raw.availablePageActions] }
          : {})
      }),
      page: 'reader',
      route,
      title: currentBase?.title || '沉浸阅读',
      articleId,
      ...(spaceId ? { spaceId } : {}),
      ...(sourceMode === 'material_assisted' ? { tab: 'chat' } : {}),
      ...(welcomeArticle?.title
        ? { articleTitle: welcomeArticle.title }
        : currentBase?.articleTitle
          ? { articleTitle: currentBase.articleTitle }
          : {}),
      ...(selectedPage !== undefined
        ? { pageNumber: selectedPage }
        : currentPage !== undefined
          ? { pageNumber: currentPage }
          : {}),
      ...(selectedText ? { selection: selectedText } : {})
    };
  }

  function handleIceEvent(event: IceStreamEvent) {
    if (event.type === 'step_progress') {
      iceSteps = iceSteps.map((step) => step.id === event.id
        ? { ...step, progress: { ...step.progress, ...event.progress } }
        : step);
      return;
    }
    if (event.type === 'step') {
      iceSteps = mergeIceStep(iceSteps, event.step);
      avatarState = nextIceAvatarState(avatarState, { type: 'stream', event });
      return;
    }
    if (event.type === 'reasoning') {
      if (event.delta) iceReasoning += event.delta;
      return;
    }
    if (event.type === 'delta') {
      avatarState = nextIceAvatarState(avatarState, { type: 'speaking' });
      return;
    }
    if (event.type === 'done') {
      for (const step of event.result?.steps ?? []) iceSteps = mergeIceStep(iceSteps, step);
      if (!event.result?.ok) {
        iceNotice = event.result?.error?.message?.trim() || '本轮执行未完成，请稍后重试。';
        avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
      } else {
        avatarState = nextIceAvatarState(avatarState, { type: 'stream', event });
      }
      return;
    }
    if (event.type === 'error') {
      iceNotice = event.error?.message?.trim() || '生成失败，请稍后重试。';
      avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
      return;
    }
    if (event.type === 'cancelled') {
      iceNotice = event.error?.message?.trim() || '已停止，保留已生成的部分。';
      avatarState = nextIceAvatarState(avatarState, { type: 'stop' });
    }
  }

  async function handleSend(customPrompt?: string, options?: SendOptions) {
    const rawText = (customPrompt ?? inputText).trim();
    const sendAttachments = (options?.attachmentsOverride ?? attachments).slice();
    const hasAttachments = sendAttachments.length > 0;
    if ((!rawText && !hasAttachments) || sending) return;
    const hasFileAttachment = sendAttachments.some((item) => item.kind === 'file');
    const text = rawText || (hasFileAttachment ? '请阅读并处理我上传的文件' : '请讲解图片中的内容');

    if (!hasUsableAi) {
      errorBanner = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可向 Ice 提问。';
      errorNeedsSettings = true;
      return;
    }

    const quoteOverride = options !== undefined && Object.prototype.hasOwnProperty.call(options, 'quote');
    const quote = quoteOverride ? options?.quote ?? null : quoted;
    const sendSourceMode = options?.sourceMode ?? sourceMode;
    const sendThinkingMode = options?.thinkingMode ?? thinkingMode;
    const sendPage = currentPage;
    const sendMaterialSelection = activeMaterialSelection;
    const sendSelectionText = (sendMaterialSelection?.text ?? legacySelectionText).trim();
    const sendSelectionContext = (sendMaterialSelection?.context ?? '').trim();
    const contextPage = sendMaterialSelection?.page ?? sendPage;
    const sendSeq = sessionLoadSeq;

    errorBanner = '';
    errorNeedsSettings = false;
    sessionNotice = '';
    attachmentNotice = '';
    pageImageWarning = '';
    proactiveHint = null;
    recurrence = null;
    failedSend = null;
    let completed = false;
    let aborted = false;
    let failed = false;

    let activeSession = session;
    if (!activeSession) {
      try {
        activeSession = await getOrCreateArticleChatSession(articleId, spaceId);
        session = activeSession;
      } catch (err) {
        errorBanner = err instanceof Error ? err.message : '无法创建对话会话';
        return;
      }
    }

    // Once the user speaks, the opening line and its quick questions stay as they were.
    if (showWelcome && !welcomeFrozen && liveWelcome) {
      welcomeFrozen = liveWelcome;
    }

    if (!customPrompt && !options?.keepComposer) {
      inputText = '';
      if (inputEl) {
        inputEl.style.height = 'auto';
      }
    }
    if (!options?.keepComposer) attachments = [];
    if (!quoteOverride && quote) quoted = null;
    pendingQuote = quote;

    const controller = new AbortController();
    activeAbort = controller;
    sending = true;
    pendingUserText = text;
    pendingUserAttachments = sendAttachments;
    streamingText = '';
    autoFollow = true;
    iceSteps = [];
    iceReasoning = '';
    iceNotice = '';
    taskStatus = '';
    liveContext = null;
    liveStartedAt = Date.now();
    avatarState = 'thinking';
    const startedAt = Date.now();
    await tick();
    scrollToBottom(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ice-request-fresh-context'));
    }
    const iceContext = readerIceContext();

    try {
      let pageAttachments: ChatAttachment[] | undefined;
      let pageWarning = '';
      if (sendSourceMode === 'material_assisted' && contextPage !== undefined) {
        if (pageImageHint) taskStatus = `正在识别第 ${contextPage} 页文字（首次较慢，之后使用缓存）…`;
        const pageContext = await prepareReaderPageContext(articleId, contextPage, text, {
          title: welcomeArticle?.title,
          ...(sendSelectionText ? { selection: sendSelectionText } : {}),
          signal: controller.signal
        });
        if (pageContext.attachment) pageAttachments = [pageContext.attachment];
        if (pageContext.warning) pageWarning = pageContext.warning;
        if (pageContext.ocrUsed) pageImageHint = false;
        taskStatus = '';
      }
      if (controller.signal.aborted) throw new AiError('aborted', '已停止');
      if (pageWarning) pageImageWarning = pageWarning;
      const outgoingAttachments = [...(pageAttachments ?? []), ...sendAttachments];
      await sendChatMessageStream({
        sessionId: activeSession.id,
        articleId,
        spaceId,
        content: text,
        sourceMode: sendSourceMode,
        currentPage: contextPage,
        providerId: selectedProviderId || undefined,
        thinkingMode: sendThinkingMode,
        ...(outgoingAttachments.length > 0 ? { attachments: outgoingAttachments } : {}),
        context: {
          articleId,
          spaceId,
          page: contextPage,
          ...(sendSelectionText ? { selection: sendSelectionText.slice(0, 8000) } : {}),
          ...(sendSelectionText && sendSelectionContext
            ? { selectionContext: sendSelectionContext.slice(0, 4000) }
            : {})
        },
        ice: {
          context: iceContext,
          onEvent: handleIceEvent
        },
        onContextInfo: (info) => {
          liveContext = { promptTokens: info.promptTokens, contextWindow: info.contextWindow };
        },
        onTaskProgress: (status) => {
          taskStatus = status;
          if (status) {
            avatarState = nextIceAvatarState(avatarState, {
              type: 'step',
              step: { name: 'study', status: 'running' }
            });
          }
        },
        ...(quote ? { quote } : {}),
        signal: controller.signal,
        onDelta: (_delta, full) => {
          streamingText = full;
          avatarState = nextIceAvatarState(avatarState, { type: 'speaking' });
        }
      });
      completed = true;
      if (sendMaterialSelection) {
        const sentKey = materialSelectionKey(sendMaterialSelection);
        if (materialSelectionKey(materialSelection) === sentKey) {
          dismissedSelectionKey = sentKey;
          onClearMaterialSelection?.();
        }
      }
      await refreshBudget();
    } catch (err) {
      failed = true;
      if (err instanceof AiError && err.code === 'aborted') {
        aborted = true;
        avatarState = nextIceAvatarState(avatarState, { type: 'stop' });
      } else if (err instanceof AiError && err.code === 'no-key') {
        errorBanner = err.message;
        errorNeedsSettings = true;
        avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
      } else if (isBudgetError(err)) {
        errorBanner = err instanceof Error ? err.message : 'AI 预算已达上限';
        errorNeedsSettings = true;
        avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
        await refreshBudget();
      } else {
        errorBanner = err instanceof Error ? err.message : '发送失败，请稍后重试';
        errorNeedsSettings = err instanceof AiError && err.status === 401;
        avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
      }
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
      sending = false;
      pendingUserText = '';
      pendingUserAttachments = [];
      pendingQuote = null;
      streamingText = '';
      taskStatus = '';
      liveContext = null;
      liveStartedAt = undefined;
      if (!completed && !aborted) {
        iceSteps = settleIceSteps(iceSteps, 'error', iceNotice || '本轮没有完成。');
      } else if (aborted) {
        iceSteps = settleIceSteps(iceSteps, 'cancelled', iceNotice || '已停止，保留已生成的部分。');
      } else if (!iceNotice) {
        avatarState = nextIceAvatarState(avatarState, { type: 'success' });
      }
      const rows = await reloadMessages(activeSession.id);
      if (sessionLoadSeq === sendSeq) {
        if (failed && !completed && !aborted) {
          const last = rows?.[rows.length - 1];
          const persisted = last?.role === 'user' && last.content === text && last.createdAt >= startedAt - 1000;
          if (!persisted) {
            failedSend = {
              key: crypto.randomUUID(),
              text,
              ...(quote ? { quote } : {}),
              sourceMode: sendSourceMode,
              thinkingMode: sendThinkingMode,
              ...(sendAttachments.length > 0 ? { attachments: sendAttachments.slice() } : {})
            };
          }
        } else if (completed) {
          failedSend = null;
        }
      }
      await tick();
      if (autoFollow) scrollToBottom(true);
      if (completed) {
        const latest = rows ?? untrack(() => messages);
        const last = [...latest].reverse().find((m) => m.role === 'assistant');
        if (last) scheduleAnswerHint(last.id);
      }
    }
  }

  function isUnansweredUser(msg: ChatMessage): boolean {
    if (msg.role !== 'user' || messages.length === 0) return false;
    return messages[messages.length - 1]?.id === msg.id;
  }

  async function withdrawTurn(msg: ChatMessage): Promise<boolean> {
    if (sending || withdrawing) return false;
    const activeSessionId = msg.sessionId || session?.id || '';
    if (!activeSessionId) return false;
    const index = messages.findIndex((m) => m.id === msg.id);
    let closeSubWindow = false;
    if (activeSubSession && activeSubSession.parentSessionId === activeSessionId) {
      const parentIndex = messages.findIndex((m) => m.id === activeSubSession?.parentMessageId);
      if (parentIndex >= 0 && index >= 0 && parentIndex >= index) closeSubWindow = true;
    }

    withdrawing = true;
    errorBanner = '';
    errorNeedsSettings = false;
    failedSend = null;
    proactiveHint = null;
    recurrence = null;
    try {
      await withdrawChatMessage(msg.id);
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : '撤回消息失败，请稍后重试';
      return false;
    } finally {
      withdrawing = false;
    }

    if (closeSubWindow) activeSubSession = null;
    const rows = await reloadMessages(activeSessionId);
    if (rows && rows.length === 0) {
      showWelcome = true;
      welcomeFrozen = null;
    }
    clearSelection();
    pendingQuote = null;
    return true;
  }

  async function resendUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    if (!hasUsableAi) {
      errorBanner = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可重新发送。';
      errorNeedsSettings = true;
      return;
    }
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    await handleSend(msg.content, {
      quote: msg.quote ?? null,
      sourceMode: msg.sourceMode ?? sourceMode,
      thinkingMode: msg.thinkingMode ?? thinkingMode,
      keepComposer: true,
      attachmentsOverride: msg.attachments ?? []
    });
  }

  async function editUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    inputText = msg.content;
    attachments = msg.attachments ? [...msg.attachments] : [];
    attachmentNotice = '';
    quoted = msg.quote ? { ...msg.quote } : null;
    if (inputEl) inputEl.style.height = 'auto';
    await tick();
    handleTextareaInput();
    inputEl?.focus();
    scrollToBottom(true);
  }

  async function resendFailedSend() {
    const failed = failedSend;
    if (!failed || sending) return;
    if (!hasUsableAi) {
      errorBanner = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可重新发送。';
      errorNeedsSettings = true;
      return;
    }
    failedSend = null;
    await handleSend(failed.text, {
      quote: failed.quote ?? null,
      sourceMode: failed.sourceMode,
      thinkingMode: failed.thinkingMode,
      keepComposer: true,
      attachmentsOverride: failed.attachments ?? []
    });
  }

  function editFailedSend() {
    const failed = failedSend;
    if (!failed || sending) return;
    failedSend = null;
    inputText = failed.text;
    attachments = failed.attachments ? [...failed.attachments] : [];
    attachmentNotice = '';
    quoted = failed.quote ? { ...failed.quote } : null;
    errorBanner = '';
    errorNeedsSettings = false;
    void tick().then(() => {
      handleTextareaInput();
      inputEl?.focus();
    });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (triggerVoiceShortcut(e, inputEl)) return;
    if (e.key !== 'Enter' || e.shiftKey) return;
    // During IME composition Enter confirms candidates, never sends. Some browsers fire an
    // extra Enter right after compositionend, so ignore keys inside a short debounce window.
    if (e.isComposing || composing) return;
    if (Date.now() - compositionEndedAt < 400) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    void handleSend();
  }

  function handleTextareaInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(132, Math.max(40, inputEl.scrollHeight))}px`;
  }

  function handleCitationClick(citation: ChatCitation) {
    if (citation.page !== undefined && onJumpToPage) {
      onJumpToPage(citation.page);
      return;
    }
    if (citation.blockIndex !== undefined && onJumpToBlock) {
      onJumpToBlock(citation.blockIndex);
      return;
    }
    if (citation.page !== undefined && onJumpToBlock) {
      onJumpToBlock(Math.max(0, citation.page - 1));
    }
  }

  let answerHasInquiry = $derived.by(() => {
    const out: Record<string, boolean> = {};
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.role !== 'assistant') continue;
      let prev: ChatMessage | undefined;
      for (let j = i - 1; j >= 0; j--) {
        if (messages[j].role === 'user') {
          prev = messages[j];
          break;
        }
      }
      out[m.id] = Boolean(prev && inquiryMessageIds.has(prev.id) && !markHidden[m.id]);
    }
    return out;
  });

  async function handleSaveNote(messageId: string) {
    if (noteBusy[messageId]) return;
    noteBusy = { ...noteBusy, [messageId]: true };
    const errors = { ...noteError };
    delete errors[messageId];
    noteError = errors;
    try {
      const res = await saveAnswerToNotes(messageId);
      answerFlagMap = {
        ...answerFlagMap,
        [messageId]: { ...(answerFlagMap[messageId] ?? { notUnderstood: false }), noteId: res.note.id }
      };
      if (!res.created) {
        noteNotice = { ...noteNotice, [messageId]: '已经存过了' };
        setTimeout(() => {
          if (noteNotice[messageId] === '已经存过了') {
            const next = { ...noteNotice };
            delete next[messageId];
            noteNotice = next;
          }
        }, 2600);
      }
    } catch (err) {
      noteError = { ...noteError, [messageId]: err instanceof Error ? err.message : '存入知识库失败' };
    } finally {
      noteBusy = { ...noteBusy, [messageId]: false };
    }
  }

  async function handleToggleNotUnderstood(messageId: string) {
    if (markBusy[messageId]) return;
    const next = !(answerFlagMap[messageId]?.notUnderstood ?? false);
    markBusy = { ...markBusy, [messageId]: true };
    const errors = { ...markError };
    delete errors[messageId];
    markError = errors;
    try {
      const inquiry = await setAnswerNotUnderstood(messageId, next);
      if (!inquiry) {
        markHidden = { ...markHidden, [messageId]: true };
        return;
      }
      answerFlagMap = {
        ...answerFlagMap,
        [messageId]: { ...(answerFlagMap[messageId] ?? {}), notUnderstood: next }
      };
    } catch (err) {
      markError = { ...markError, [messageId]: err instanceof Error ? err.message : '标记失败' };
    } finally {
      markBusy = { ...markBusy, [messageId]: false };
    }
  }

  async function handleToFlashcard(messageId: string) {
    if (flashcardBusy[messageId] || flashcardSaved[messageId]) return;
    flashcardBusy = { ...flashcardBusy, [messageId]: true };
    const nextErrors = { ...flashcardError };
    delete nextErrors[messageId];
    flashcardError = nextErrors;
    try {
      await chatMessageToFlashcard(messageId, { spaceId });
      flashcardSaved = { ...flashcardSaved, [messageId]: true };
    } catch (err) {
      flashcardError = {
        ...flashcardError,
        [messageId]: err instanceof Error ? err.message : '加入复习队列失败'
      };
    } finally {
      flashcardBusy = { ...flashcardBusy, [messageId]: false };
    }
  }

  // Avoid duplicating the just-sent user message once IndexedDB has persisted it
  let showOptimisticUser = $derived.by(() => {
    if (!sending || !pendingUserText) return false;
    const last = messages[messages.length - 1];
    if (last && last.role === 'user' && last.content === pendingUserText) return false;
    return true;
  });
</script>

{#snippet attachmentSummary(list: ChatAttachment[])}
  <div class="msg-attachments" aria-label="消息附件">
    {#if imageAttachmentsOf(list).length > 0}
      <span class="attach-chip"><Icon name="image" size={11} />附图 {imageAttachmentsOf(list).length} 张</span>
    {/if}
    {#each fileAttachmentsOf(list) as file, index (file.workspacePath ?? `${file.name ?? 'file'}-${index}`)}
      {#if file.workspacePath}
        <button
          type="button"
          class="attach-chip file-chip"
          title={`预览 ${file.name ?? file.workspacePath}`}
          onclick={() => (previewPath = file.workspacePath!)}
        >
          <Icon name="folder" size={11} />
          <span class="attach-chip-name">{file.name ?? file.workspacePath}</span>
        </button>
      {:else}
        <span class="attach-chip">
          <Icon name="folder" size={11} />
          <span class="attach-chip-name">{file.name ?? '文件'}</span>
        </span>
      {/if}
    {/each}
  </div>
{/snippet}

<svelte:document onmouseup={handleDocumentMouseUp} onkeyup={handleDocumentKeyUp} />

<section class="chat-panel" class:is-split={activeSubSession !== null} bind:this={panelEl} aria-label="边读边问 · Ice">
  <div class="chat-main-pane">
  <header class="chat-head">
    <div class="chat-title-wrap">
      <span class="chat-title-icon" aria-hidden="true">
        <IceAvatar state={avatarState} size={26} name="Ice" decorative />
      </span>
      <h2 class="chat-title">边读边问</h2>
      <span class="chat-ice-tag">Ice 陪读</span>
      {#if welcomeArticle?.title && currentPage !== undefined}
        <span class="reading-pill" title={`${welcomeArticle.title} · 第 ${currentPage} 页`}>
          《{welcomeArticle.title}》· 第 {currentPage} 页
        </span>
      {/if}
      {#if spaceId}
        <a
          class="memory-pill"
          class:has-items={memoryEnabled && confirmedMemoryCount > 0}
          href="#/footprints?tab=memory"
          title={!memoryEnabled
            ? '学习记忆已关闭，AI 不会读取任何记忆。点此管理'
            : confirmedMemoryCount > 0
              ? `已自动注入 ${confirmedMemoryCount} 条已确认的长期学习记忆。点此查看或修改`
              : '已关联当前课程，确认后的长期记忆将自动注入对话'}
        >
          <Icon name="brain" size={12} />
          <span>{!memoryEnabled ? '学习记忆已关闭' : confirmedMemoryCount > 0 ? `记忆已注入 (${confirmedMemoryCount})` : '课程记忆已就绪'}</span>
        </a>
      {/if}
      {#if messages.some((m) => m.role === 'assistant')}
        <button
          type="button"
          class="recall-entry"
          title="结束前做一至三题回忆（约三分钟，可以随时跳过）"
          onclick={openSessionRecall}
        >
          <Icon name="brain" size={12} /><span>三分钟回忆</span>
        </button>
      {/if}
      <button
        type="button"
        class="recall-entry"
        aria-expanded={historyOpen}
        aria-controls="reader-chat-history"
        title="查看这篇文章的历史对话"
        onclick={() => void toggleHistory()}
      >
        <Icon name="timeline" size={12} /><span>历史</span>
      </button>
      <button
        type="button"
        class="recall-entry"
        title="新建这篇文章的对话"
        disabled={sending || withdrawing}
        onclick={startNewArticleChat}
      >
        <Icon name="plus" size={12} /><span>新对话</span>
      </button>
    </div>
    {#if onClose}
      <button
        type="button"
        class="icon-btn"
        aria-label="收起边读边问"
        title="收起边读边问"
        onclick={onClose}
      >
        <Icon name="close" size={14} />
      </button>
    {/if}
  </header>

  {#if historyOpen}
    <div id="reader-chat-history" class="reader-history" role="region" aria-label="边读边问历史对话">
      <div class="reader-history-head">
        <strong>历史对话</strong>
        <button type="button" class="icon-btn" aria-label="关闭历史对话" onclick={() => (historyOpen = false)}>
          <Icon name="close" size={12} />
        </button>
      </div>
      {#if historyLoading}
        <p class="history-empty" role="status">正在读取历史对话…</p>
      {:else if historyError}
        <p class="history-empty is-error" role="alert">{historyError}</p>
      {:else if historySessions.length === 0}
        <p class="history-empty">这篇文章还没有历史对话</p>
      {:else}
        <ul class="history-list">
          {#each historySessions as item (item.id)}
            <li>
              <button
                type="button"
                class="history-item"
                class:is-current={session?.id === item.id}
                disabled={sending || withdrawing}
                onclick={() => selectHistorySession(item)}
              >
                <span class="history-title">{item.title || '未命名对话'}</span>
                <span class="history-meta">{historyStamp(item.updatedAt)}{session?.id === item.id ? ' · 当前' : ''}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if !hasUsableAi && !errorBanner}
    <div class="notice-bar is-warn" role="status">
      <div class="notice-text">还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可边读边问。</div>
      <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {:else if budgetBlocked}
    <div class="notice-bar is-warn" role="status">
      <div class="notice-text">{budgetBlockedMsg || 'AI 用量已达到预算上限。'}</div>
      <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {/if}

  {#if errorBanner}
    <div class="notice-bar is-error" role="alert">
      <div class="notice-text">{errorBanner}</div>
      <div class="notice-actions">
        {#if errorNeedsSettings}
          <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
            去设置
          </button>
        {/if}
        <button
          type="button"
          class="notice-dismiss"
          aria-label="关闭提示"
          onclick={() => (errorBanner = '')}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  {/if}

  {#if sessionNotice}
    <div class="notice-bar is-error" role="alert">
      <div class="notice-text">{sessionNotice}</div>
      <div class="notice-actions">
        <button
          type="button"
          class="notice-action"
          onclick={() => {
            ignoreInitialSession = true;
            selectedSessionId = '';
            sessionNotice = '';
            sessionReload += 1;
          }}
        >
          打开当前文章的对话
        </button>
      </div>
    </div>
  {/if}

  {#if selectedExcerpt}
    <div class="selection-bar" role="status">
      <div class="selection-bar-head">
        <span class="selection-bar-label">已选中的回答文字</span>
        <button
          type="button"
          class="selection-bar-close"
          aria-label="取消选择"
          title="取消选择"
          onclick={clearSelection}
        >
          <Icon name="close" size={11} />
        </button>
      </div>
      <p class="selection-bar-text" title={selectedExcerpt.text}>{selectedExcerpt.text}</p>
      <div class="selection-bar-actions">
        <button
          type="button"
          class="selection-btn"
          onmousedown={(e) => e.preventDefault()}
          onclick={quoteSelection}
        >
          <Icon name="note" size={12} />
          <span>引用到输入框</span>
        </button>
        <button
          type="button"
          class="selection-btn is-primary"
          onmousedown={(e) => e.preventDefault()}
          onclick={exploreSelection}
        >
          <Icon name="sparkles" size={12} />
          <span>新开子窗口深究</span>
        </button>
      </div>
    </div>
  {/if}

  {#if recallState}
    <div class="recall-host">
      {#key recallState.key}
        <RecallPanel
          source={recallState.source}
          mode={recallState.mode}
          sessionCandidates={recallState.candidates ?? []}
          onClose={closeRecall}
          onJumpToSource={jumpFromRecall}
        />
      {/key}
    </div>
  {:else}
  <div class="messages-wrap">
    <div
      class="messages-list"
      bind:this={listEl}
      onscroll={handleListScroll}
      onwheel={handleListWheel}
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {#if loadingSession}
        <div class="empty-state">
          <p class="empty-desc">正在加载 Ice 对话…</p>
        </div>
      {:else}
        {#if welcomeSpec}
          <ChatWelcome
            spec={welcomeSpec}
            speaker="Ice"
            disabled={!hasUsableAi || budgetBlocked || sending}
            onAsk={(question) => void handleSend(question)}
          />
        {/if}
        {#each messages as msg, idx (msg.id)}
          <article class="msg-item" class:is-user={msg.role === 'user'} class:is-assistant={msg.role === 'assistant'}>
            <div class="msg-meta">
              {#if msg.role === 'assistant'}
                <IceAvatar state={msg.turnMetrics ? 'done' : 'idle'} size={20} name="Ice" decorative />
              {/if}
              <span class="msg-role">{msg.role === 'user' ? '你' : 'Ice'}</span>
              {#if msg.role === 'assistant' && msg.model}
                <span class="msg-model">{msg.model}</span>
              {/if}
              {#if msg.sourceMode === 'chat'}
                <span class="msg-mode-tag">自由问答</span>
              {/if}
            </div>

            {#if msg.role === 'user'}
              {#if msg.quote?.text}
                <div class="user-quote">
                  <span class="user-quote-label">引用回答</span>
                  <p>{msg.quote.text}</p>
                </div>
              {/if}
              <div class="msg-bubble user-bubble">{msg.content}</div>
              {#if msg.attachments?.length}
                {@render attachmentSummary(msg.attachments)}
              {/if}
              {#if isUnansweredUser(msg) && !sending}
                <div class="user-message-actions is-failed">
                  <span class="user-fail-label">未收到回复</span>
                  <button
                    type="button"
                    class="msg-act is-primary"
                    disabled={withdrawing}
                    onclick={() => void resendUserMessage(msg)}
                  >重新发送</button>
                  <button
                    type="button"
                    class="msg-act"
                    disabled={withdrawing}
                    onclick={() => void editUserMessage(msg)}
                  >撤回修改</button>
                </div>
              {:else}
                <div class="user-message-actions">
                  <button
                    type="button"
                    class="msg-act"
                    disabled={sending || withdrawing}
                    title="撤回这条提问和之后的回复，填入输入框修改"
                    onclick={() => void editUserMessage(msg)}
                  >撤回修改</button>
                </div>
              {/if}
            {:else}
              <div class="msg-bubble assistant-bubble">
                {#if collapsedAnswerId === msg.id}
                  <div class="answer-collapsed" role="status">
                    <p>本轮答案已收起，先回答右侧「考考我」里的问题；答完或关闭后再回来对照。</p>
                    <button type="button" class="btn btn-sm" onclick={closeRecall}>先不考了，显示答案</button>
                  </div>
                {:else}
                {@const priorUser = idx > 0 ? [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user') : undefined}
                {@const offerDiagram = idx === messages.length - 1 && !sending && Boolean(priorUser) && shouldOfferDiagramInteraction(priorUser?.content ?? '', msg.content)}
                <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
                <div class="assistant-content" data-message-id={msg.id} onclick={handleAssistantContentClick}>
                  <SafeMarkdown source={msg.content} compact={true} diagrams={true} />
                </div>
                <ArtifactReview
                  request={priorUser?.content ?? ''}
                  reply={msg.content}
                  steps={idx === lastAssistantIndex && messages[messages.length - 1]?.role === 'assistant' ? iceSteps : []}
                  model={msg.model ?? ''}
                  busy={sending || withdrawing}
                  failed={msg.status === 'failed' || msg.status === 'cancelled'}
                  onOpenFile={(path) => (previewPath = path)}
                  onContinue={(prompt) => void handleSend(prompt)}
                />

                {@const visibleCitations = visibleCitationsByMessage.get(msg.id) ?? []}
                {#if visibleCitations.length > 0}
                  <div class="citations-box" aria-label="原文引用出处">
                    <span class="citations-label">引用出处</span>
                    <div class="citations-list">
                      {#each visibleCitations as item (item.number)}
                        <button
                          type="button"
                          class="citation-chip"
                          title={item.citation.excerpt.length > 160 ? item.citation.excerpt.slice(0, 160).trimEnd() + '…' : item.citation.excerpt}
                          onclick={() => handleCitationClick(item.citation)}
                        >
                          <span class="cite-num">[{item.number}]</span>
                          <span class="cite-loc">{item.citation.label}</span>
                        </button>
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if msg.memoryIds?.length}
                  <details class="mem-used">
                    <summary>参考了 {msg.memoryIds.length} 条学习记忆</summary>
                    <ul>
                      {#each msg.memoryIds as id (id)}
                        {@const m = memoryById.get(id)}
                        <li>
                          {#if m}
                            <a href={`#/footprints?tab=memory&memory=${encodeURIComponent(id)}`}>{m.content}</a>
                          {:else}
                            <span class="gone">这条记忆已删除</span>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                    <a class="mem-manage" href="#/footprints?tab=memory">管理学习记忆</a>
                  </details>
                {/if}

                {#if msg.turnMetrics}
                  <div class="msg-usage">
                    <IceUsageLine metrics={msg.turnMetrics} timingOnly />
                  </div>
                {/if}

                <div class="answer-quote-actions">
                  {#if offerDiagram}
                    <button
                      type="button"
                      class="quote-act"
                      onmousedown={(e) => e.preventDefault()}
                      onclick={() => void handleSend('请用一张可交互的 lo-diagram 图把刚才的关键关系画出来，并说明看图要点。')}
                      title="让 Ice 用可交互动图重新解释刚才的问题"
                    >
                      <Icon name="sparkles" size={12} />
                      <span>让 Ice 画一张可交互动图</span>
                    </button>
                  {/if}
                  <IceCopyButton text={msg.content} label="复制回答" class="quote-act" />
                  <button
                    type="button"
                    class="quote-act"
                    onmousedown={(e) => e.preventDefault()}
                    onclick={() => quoteFromMessage(msg)}
                    title="引用这段回答到输入框继续追问（先选中文字可只引用所选部分）"
                  >
                    <Icon name="note" size={12} />
                    <span>{selectedExcerpt?.messageId === msg.id ? '引用所选' : '引用'}</span>
                  </button>
                  <button
                    type="button"
                    class="quote-act"
                    onmousedown={(e) => e.preventDefault()}
                    onclick={() => void exploreFromMessage(msg)}
                    title="新开深究子窗口：先选中文字则深究所选部分，未选中时以整条回答为片段"
                  >
                    <Icon name="sparkles" size={12} />
                    <span>{selectedExcerpt?.messageId === msg.id ? '深究所选' : '新开子窗口深究'}</span>
                  </button>
                </div>

                <AnswerActions
                  noteId={answerFlagMap[msg.id]?.noteId}
                  notUnderstood={answerFlagMap[msg.id]?.notUnderstood ?? false}
                  canMark={answerHasInquiry[msg.id] ?? false}
                  flashcardSaved={Boolean(flashcardSaved[msg.id])}
                  flashcardBusy={Boolean(flashcardBusy[msg.id])}
                  flashcardError={flashcardError[msg.id] ?? ''}
                  noteBusy={Boolean(noteBusy[msg.id])}
                  noteNotice={noteNotice[msg.id] ?? ''}
                  noteError={noteError[msg.id] ?? ''}
                  markBusy={Boolean(markBusy[msg.id])}
                  markError={markError[msg.id] ?? ''}
                  onFlashcard={() => void handleToFlashcard(msg.id)}
                  onSaveNote={() => void handleSaveNote(msg.id)}
                  onToggleMark={() => void handleToggleNotUnderstood(msg.id)}
                  onRecall={() => openRecallForMessage(msg)}
                  onQuiz={() => openQuizForMessage(msg)}
                />

                {#if msg.explorations?.length}
                  <div class="explored-list" aria-label="已使用过的深究子窗口">
                    <span class="explored-label">
                      <Icon name="sparkles" size={12} />
                      已深究子窗口 {msg.explorations.length}
                    </span>
                    {#each msg.explorations as exploration (exploration.id)}
                      <button
                        type="button"
                        class="explored-chip"
                        title={`打开深究子窗口：${exploration.text}`}
                        onclick={() => void openExploration(exploration.sessionId)}
                      >
                        <span class="explored-chip-text">
                          {exploration.text.length > 44 ? `${exploration.text.slice(0, 44).trimEnd()}…` : exploration.text}
                        </span>
                        <span class="explored-chip-arrow" aria-hidden="true">›</span>
                      </button>
                    {/each}
                  </div>
                {/if}
                {/if}
              </div>
            {/if}
          </article>
        {/each}

        {#if failedSend}
          <article class="msg-item is-user is-failed">
            <div class="msg-meta">
              <span class="msg-role">你</span>
            </div>
            {#if failedSend.quote?.text}
              <div class="user-quote">
                <span class="user-quote-label">引用回答</span>
                <p>{failedSend.quote.text}</p>
              </div>
            {/if}
            <div class="msg-bubble user-bubble">{failedSend.text}</div>
            {#if failedSend.attachments?.length}
              {@render attachmentSummary(failedSend.attachments)}
            {/if}
            <div class="user-message-actions is-failed">
              <span class="user-fail-label">未收到回复</span>
              <button
                type="button"
                class="msg-act is-primary"
                onclick={() => void resendFailedSend()}
              >重新发送</button>
              <button
                type="button"
                class="msg-act"
                onclick={editFailedSend}
              >撤回修改</button>
            </div>
          </article>
        {/if}

        {#if showOptimisticUser}
          <article class="msg-item is-user">
            <div class="msg-meta">
              <span class="msg-role">你</span>
            </div>
            {#if pendingQuote?.text}
              <div class="user-quote">
                <span class="user-quote-label">引用回答</span>
                <p>{pendingQuote.text}</p>
              </div>
            {/if}
            <div class="msg-bubble user-bubble">{pendingUserText}</div>
            {#if pendingUserAttachments.length}
              {@render attachmentSummary(pendingUserAttachments)}
            {/if}
          </article>
        {/if}

        {#if sending}
          <article class="msg-item is-assistant is-streaming">
            <div class="msg-meta">
              <IceAvatar state={avatarState} size={20} name="Ice" decorative />
              <span class="msg-role">Ice</span>
              <span class="stream-badge">{taskStatus || '生成中…'}</span>
            </div>
            <div class="msg-bubble assistant-bubble">
              {#if iceSteps.length > 0 || iceReasoning.trim()}
                <IceStepTrail steps={iceSteps} reasoning={iceReasoning} running={true} onPreviewFile={(filePath) => (previewPath = filePath)} />
              {/if}
              {#if streamingText}
                <StreamingMarkdown source={streamingText} compact={true} diagrams={true} />
                <span class="stream-caret" aria-hidden="true"></span>
              {:else}
                <div class="thinking-row">
                  <span class="thinking-dot"></span>
                  <span>{taskStatus || (sourceMode === 'material_assisted' ? '正在检索原文并组织回答…' : '正在思考…')}</span>
                </div>
              {/if}
            </div>
          </article>
        {/if}
        {#if !sending && (iceSteps.length > 0 || iceReasoning.trim())}
          <div class="msg-ice-steps" role="group" aria-label="Ice 执行步骤">
            <IceStepTrail steps={iceSteps} reasoning={iceReasoning} running={false} onPreviewFile={(filePath) => (previewPath = filePath)} />
          </div>
        {/if}
        {#if !sending && iceNotice}
          <div class="msg-ice-notice" role="status">
            <Icon name="sparkles" size={12} />
            <span>{iceNotice}</span>
          </div>
        {/if}
      {/if}
    </div>

    {#if showJump && (messages.length > 0 || sending || failedSend)}
      <button
        type="button"
        class="jump-bottom-btn"
        onclick={() => {
          autoFollow = true;
          showJump = false;
          scrollToBottom(true);
        }}
      >
        <Icon name="chevron-down" size={13} />
        <span>回到底部</span>
      </button>
    {/if}
  </div>

  {#if isCompanionEnabled() && !inputFocused && !sending && (recurrence || proactiveHint)}
    <div class="recall-hint-bar" role="note">
      {#if recurrence}
        <span class="recall-hint-text">
          <Icon name="brain" size={12} /> 上次你在这里记过：“{recurrence.clue}”
        </span>
        <span class="recall-hint-actions">
          <button type="button" class="hint-btn" onclick={openCurrentRecurrence}>再看一眼</button>
          <button type="button" class="hint-btn" onclick={jumpCurrentRecurrence}>回看来源</button>
          <button type="button" class="hint-close" aria-label="关闭提示" onclick={dismissRecurrence}>
            <Icon name="close" size={11} />
          </button>
        </span>
      {:else if proactiveHint}
        <span class="recall-hint-text">
          <Icon name="sparkles" size={12} /> {proactiveHint.text}
        </span>
        <span class="recall-hint-actions">
          {#if proactiveHint.messageId}
            <button type="button" class="hint-btn" onclick={openHintRecall}>试着回忆</button>
            <button type="button" class="hint-btn" onclick={openHintQuiz}>考考我</button>
          {:else}
            <button type="button" class="hint-btn" onclick={openHintRecall}>试着回忆</button>
          {/if}
          <button type="button" class="hint-close" aria-label="关闭提示" onclick={dismissHint}>
            <Icon name="close" size={11} />
          </button>
        </span>
      {/if}
    </div>
  {/if}

  <footer class="chat-composer">
    <div class="composer-card" data-voice-scope>
    {#if pageImageWarning}
      <p class="page-image-note is-warn" role="status">
        <Icon name="image" size={12} />
        <span>{pageImageWarning}</span>
      </p>
    {:else if pageImageHint && sourceMode === 'material_assisted' && imageContextPage !== undefined}
      <p class="page-image-note" role="status">
        <Icon name="image" size={12} />
        <span>本页是图片课件，首次提问会自动识别文字并缓存，之后回答更快。</span>
      </p>
    {/if}
    {#if activeMaterialSelection}
      <div class="composer-quote material-quote" role="group" aria-label="引用的原文">
        <div class="composer-quote-head">
          <span class="composer-quote-label">
            <Icon name="note" size={11} />
            引用原文{activeMaterialSelection.page !== undefined ? ` · 第 ${activeMaterialSelection.page} 页` : ''}
          </span>
          <button
            type="button"
            class="composer-quote-close"
            aria-label="取消引用原文"
            title="取消引用原文"
            onclick={dismissMaterialSelection}
          >
            <Icon name="close" size={11} />
          </button>
        </div>
        <p class="composer-quote-text">{activeMaterialSelection.text}</p>
      </div>
    {/if}
    {#if quoted}
      <div class="composer-quote" role="group" aria-label="引用的回答内容">
        <div class="composer-quote-head">
          <span class="composer-quote-label">
            <Icon name="note" size={11} />
            引用回答
          </span>
          <button
            type="button"
            class="composer-quote-close"
            aria-label="取消引用"
            title="取消引用"
            onclick={() => (quoted = null)}
          >
            <Icon name="close" size={11} />
          </button>
        </div>
        <p class="composer-quote-text">{quoted.text}</p>
      </div>
    {/if}
    {#if attachments.length > 0 || attachmentNotice || attachmentBusy}
      <div class="composer-attachments" aria-label="待发送附件">
        {#if attachments.length > 0}
          <div class="attach-row">
            {#each attachments as a, i (i)}
              {#if a.kind === 'image'}
                <span class="thumb" title={a.name ?? '附图'}>
                  {#if a.dataUrl}<img src={a.dataUrl} alt={a.name ?? '附图'} />{/if}
                  <button type="button" aria-label="移除这张图" title="移除这张图" onclick={() => removeAttachment(i)}>
                    <Icon name="close" size={10} />
                  </button>
                </span>
              {:else}
                <span class="file-attach" title={a.workspacePath ?? a.name ?? '文件'}>
                  <Icon name="folder" size={12} />
                  <span class="file-attach-name">{a.name ?? a.workspacePath ?? '文件'}</span>
                  {#if a.truncated}<span class="file-attach-tag">已截断</span>{/if}
                  <button type="button" aria-label="移除文件" title="移除文件" onclick={() => removeAttachment(i)}>
                    <Icon name="close" size={10} />
                  </button>
                </span>
              {/if}
            {/each}
          </div>
        {/if}
        {#if attachmentBusy}<p class="attach-note" role="status">正在读取文件…</p>{/if}
        {#if attachmentNotice}<p class="attach-note" role="status">{attachmentNotice}</p>{/if}
      </div>
    {/if}
    <label class="sr-only" for="reader-chat-input">输入你的问题</label>
    <textarea
      id="reader-chat-input"
      data-companion-input
      bind:this={inputEl}
      bind:value={inputText}
      class="composer-input"
      rows="1"
      placeholder={!hasUsableAi
        ? '请先在设置中配好 AI…'
        : activeMaterialSelection
          ? '对这段话提问，或写下你的想法（Enter 发送）'
          : `${thinkingModeMeta(thinkingMode).placeholder}（Enter 发送）`}
      disabled={!hasUsableAi}
      onkeydown={handleKeyDown}
      oninput={handleTextareaInput}
      oncompositionstart={handleCompositionStart}
      oncompositionend={handleCompositionEnd}
      onfocus={() => (inputFocused = true)}
      onblur={() => (inputFocused = false)}
    ></textarea>
    <div class="composer-bar">
      <button
        type="button"
        class="chip mat-chip"
        class:is-on={sourceMode === 'material_assisted'}
        aria-pressed={sourceMode === 'material_assisted'}
        disabled={sending}
        title={sourceMode === 'material_assisted'
          ? '结合当前材料回答（检索时优先参考当前阅读页），点一下切到自由问答'
          : '自由问答，不检索本文。点一下改为结合当前材料'}
        onclick={() => (sourceMode = sourceMode === 'material_assisted' ? 'chat' : 'material_assisted')}
      >
        <Icon name="note" size={13} />
        <span class="chip-long">{materialLabel}</span>
        <span class="chip-short" aria-hidden="true">{materialShort}</span>
      </button>

      <GlassSelect
        id="reader-chat-provider"
        class="chip-select"
        label="选择 AI 服务商"
        title={`模型：${providerTitle}`}
        value={selectedProviderId}
        display={providerShort}
        icon="sparkles"
        variant="chip"
        placement="up"
        options={providerOptions}
        onChange={(value) => (selectedProviderId = value)}
        disabled={sending}
      />

      <GlassSelect
        id="reader-chat-thinking"
        class="chip-select"
        label="思考方式"
        title={`思考方式：${thinkingModeMeta(thinkingMode).label}——${thinkingModeMeta(thinkingMode).hint}`}
        value={thinkingMode}
        display={thinkingModeMeta(thinkingMode).label}
        icon="brain"
        variant="chip"
        placement="up"
        options={thinkingOptions}
        onChange={(value) => pickThinking(value as ThinkingMode)}
        disabled={sending}
      />

      <input
        bind:this={attachImageInput}
        class="reader-attach-image"
        data-reader-attach="image"
        type="file"
        accept="image/*"
        multiple
        hidden
        onchange={pickAttachmentImages}
      />
      <button
        type="button"
        class="chip attach-btn"
        title="添加图片（最多 4 张）"
        aria-label="添加图片"
        disabled={!hasUsableAi || sending}
        onclick={() => attachImageInput?.click()}
      >
        <Icon name="image" size={13} />
      </button>
      <input
        bind:this={attachFileInput}
        class="reader-attach-file"
        data-reader-attach="file"
        type="file"
        accept=".pdf,.docx,.pptx,.ppt,.xlsx,.csv,.tsv,.txt,.md,.markdown,.html,.htm,.json,.py,.ts,.tsx,.js,.mjs,.jsx,.css,.xml,.yaml,.yml,.sql,.log,.tex,.c,.cpp,.h,.java,.go,.rs,.toml,.ini,text/*,application/pdf"
        multiple
        hidden
        onchange={pickAttachmentFiles}
      />
      <button
        type="button"
        class="chip attach-btn"
        title="上传文件（PDF / Word / PPT / Excel / 文本 / 代码）"
        aria-label="上传文件"
        disabled={!hasUsableAi || sending || attachmentBusy}
        onclick={() => attachFileInput?.click()}
      >
        <Icon name="upload" size={13} />
      </button>

      <span class="bar-spacer"></span>

      <VoiceInputButton
        onText={insertDictation}
        disabled={!hasUsableAi || sending}
        title={hasUsableAi ? '语音转文字（本机转写）' : '配好 AI 后可以语音提问'}
      />

      {#if sending}
        <button
          type="button"
          class="send-btn is-stop"
          aria-label="停止生成"
          title="停止生成"
          onclick={stopStreaming}
        >
          <Icon name="stop" size={13} />
        </button>
      {:else}
        <button
          type="button"
          class="send-btn"
          aria-label="发送"
          title="发送（Enter）"
          disabled={!hasUsableAi || budgetBlocked || (!inputText.trim() && attachments.length === 0)}
          onclick={() => void handleSend()}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </button>
      {/if}
    </div>
    </div>
    {#if hasUsageData}
    <div class="reader-session-usage" data-reader-session-usage>
      <details class="usage-fold" data-usage-fold>
        <summary class="usage-fold-summary">
          <span class="usage-fold-label">用量</span>
          {#if usageLiveText}
            <span class="usage-fold-live" data-usage-fold-live><span class="usage-fold-dot" aria-hidden="true"></span>生成中 · 已用时 {usageLiveText}</span>
          {/if}
        </summary>
        <div class="usage-fold-body">
          <IceSessionUsage
            usage={sessionUsage}
            liveContext={liveContext}
            live={sending}
            startedAt={sending ? liveStartedAt : undefined}
          />
        </div>
      </details>
    </div>
    {/if}
  </footer>
  {/if}
  </div>
  {#if activeSubSession}
    <div class="chat-split-divider" aria-hidden="true"></div>
    <div class="chat-sub-pane">
      <ChatSubWindow
        session={activeSubSession}
        {articleId}
        {spaceId}
        {currentPage}
        providerId={selectedProviderId || undefined}
        {thinkingMode}
        {hasUsableAi}
        onClose={() => (activeSubSession = null)}
        {onGoSettings}
        {onJumpToPage}
        {onJumpToBlock}
      />
    </div>
  {/if}
</section>

{#if previewPath}
  <GeneratedFilePreview
    path={previewPath}
    spaceId={spaceId}
    live={sending}
    onClose={() => (previewPath = '')}
  />
{/if}

<style>
  .chat-panel {
    overflow: hidden;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    max-height: 100%;
    background: var(--card);
    color: var(--ink);
  }

  .chat-panel.is-split {
    flex-direction: row;
  }

  .chat-main-pane,
  .chat-sub-pane {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .chat-split-divider {
    flex: 0 0 1px;
    width: 1px;
    align-self: stretch;
    background: var(--rule);
  }

  @media (max-width: 719px) {
    .chat-panel.is-split {
      flex-direction: column;
    }

    .chat-split-divider {
      width: auto;
      height: 1px;
      flex-basis: 1px;
    }
  }

  .chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--rule);
    flex-shrink: 0;
  }

  .chat-title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .chat-title-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .chat-ice-tag {
    padding: 2px 7px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 10.5px;
    font-weight: 650;
    white-space: nowrap;
  }

  .reading-pill {
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 2px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 10.5px;
  }

  .reader-history {
    flex: none;
    margin: 8px 10px 0;
    padding: 7px 8px;
    border: 1px solid var(--rule);
    border-radius: 11px;
    background: var(--paper-2);
    max-height: 190px;
    overflow-y: auto;
  }

  .reader-history-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 2px 4px;
  }

  .reader-history-head strong {
    font-size: 12px;
    color: var(--ink);
  }

  .history-empty {
    margin: 4px 2px 2px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .history-empty.is-error {
    color: var(--danger, #b42318);
  }

  .history-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .history-item {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 6px 8px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .history-item:hover:not(:disabled),
  .history-item.is-current {
    background: var(--card);
    border-color: var(--rule);
  }

  .history-item:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .history-title {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
  }

  .history-meta {
    font-size: 10.5px;
    color: var(--ink-3);
  }

  .msg-usage {
    margin-top: 5px;
  }

  .msg-ice-steps {
    padding: 0 2px;
  }

  .msg-ice-notice {
    display: flex;
    align-items: flex-start;
    gap: 5px;
    padding: 6px 9px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .reader-session-usage {
    margin-top: 6px;
    padding: 0 2px;
    min-width: 0;
  }

  .usage-fold {
    min-width: 0;
    max-width: 100%;
  }

  .usage-fold-summary {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    line-height: 1.55;
    color: var(--ink-3);
    cursor: pointer;
    list-style: none;
    user-select: none;
  }

  .usage-fold-summary::-webkit-details-marker { display: none; }
  .usage-fold-summary:hover { background: var(--paper-2); color: var(--ink-2); }
  .usage-fold-summary:focus-visible { outline: 2px solid var(--green-700); outline-offset: 1px; }
  .usage-fold[open] .usage-fold-summary { color: var(--ink-2); }
  .usage-fold-label { font-weight: 600; }
  .usage-fold-live {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--green-700);
    font-weight: 600;
    white-space: nowrap;
  }
  .usage-fold-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--green-700);
    animation: usage-fold-pulse 1.1s ease-in-out infinite;
  }
  .usage-fold-body { padding-top: 3px; }

  @keyframes usage-fold-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .usage-fold-dot { animation: none; }
  }

  .chat-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
    margin: 0;
    white-space: nowrap;
  }

  .memory-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 500;
    background: var(--paper-2);
    color: var(--ink-2);
    white-space: nowrap;
    text-decoration: none;
  }

  .memory-pill:hover {
    color: var(--ink);
  }

  .memory-pill.has-items {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mem-used { margin-top: 8px; font-size: 12px; color: var(--ink-3); }
  .mem-used summary { cursor: pointer; width: fit-content; }
  .mem-used summary:hover { color: var(--ink-2); }
  .mem-used ul { margin: 4px 0 2px; padding-left: 18px; }
  .mem-used li { margin: 2px 0; overflow-wrap: anywhere; }
  .mem-used a { color: var(--ink-2); }
  .mem-used a:hover { color: var(--green-700); }
  .mem-used .mem-manage { color: var(--green-700); }
  .gone { font-style: italic; }

  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--ink-3);
    flex-shrink: 0;
  }

  .icon-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .notice-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    font-size: 12px;
    line-height: 1.45;
    border-bottom: 1px solid var(--rule);
    flex-shrink: 0;
  }

  .notice-bar.is-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .notice-bar.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .notice-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .notice-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .notice-action {
    flex-shrink: 0;
    padding: 3px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 600;
    background: color-mix(in srgb, var(--card) 82%, transparent);
    border: 0;
    color: inherit;
  }

  .notice-action:hover {
    background: var(--card);
  }

  .notice-dismiss {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: inherit;
  }

  .messages-wrap {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .messages-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .empty-state {
    margin: auto 0;
    padding: 20px 10px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .empty-desc {
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.55;
    max-width: 28ch;
  }

  .msg-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .msg-item.is-user {
    align-items: flex-end;
  }

  .msg-item.is-assistant {
    align-items: flex-start;
  }

  .msg-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 2px;
    font-size: 11px;
    color: var(--ink-3);
  }

  .msg-role {
    font-weight: 600;
  }

  .msg-model {
    font-family: var(--font-mono);
    font-size: 10.5px;
    opacity: 0.85;
  }

  .msg-mode-tag {
    padding: 0 5px;
    border-radius: 4px;
    background: var(--paper-2);
    font-size: 10px;
  }

  .stream-badge {
    color: var(--green-700);
    font-weight: 600;
  }

  .msg-bubble {
    max-width: 100%;
    border-radius: 12px;
    padding: 9px 12px;
    word-break: break-word;
  }

  .user-bubble {
    max-width: 90%;
    background: var(--green-wash);
    border: 0;
    color: var(--ink);
    font-size: 13.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    border-bottom-right-radius: 4px;
  }

  .assistant-bubble {
    width: 100%;
    background: var(--paper-2);
    border: 0;
    border-bottom-left-radius: 4px;
  }

  .user-message-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 3px;
    max-width: 90%;
    margin-top: -1px;
  }

  .user-fail-label {
    margin-right: 2px;
    color: var(--danger);
    font-size: 10.5px;
    font-weight: 600;
  }

  .msg-act {
    border: 0;
    border-radius: 6px;
    background: transparent;
    padding: 2px 6px;
    color: var(--ink-3);
    font-family: inherit;
    font-size: 11px;
    line-height: 1.5;
    white-space: nowrap;
    cursor: pointer;
  }

  .msg-act:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .msg-act.is-primary {
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
  }

  .msg-act:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .assistant-content {
    min-width: 0;
  }

  .assistant-content :global(mark.explored-mark) {
    background: color-mix(in srgb, var(--brass, #d9a441) 30%, transparent);
    color: inherit;
    border-radius: 3px;
    padding: 0 1px;
    text-decoration: underline dotted;
    text-decoration-color: var(--brass, #d9a441);
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .assistant-content :global(mark.explored-mark:hover) {
    background: color-mix(in srgb, var(--brass, #d9a441) 45%, transparent);
  }

  .user-quote {
    max-width: 90%;
    padding: 6px 9px;
    border-left: 3px solid var(--green-700);
    border-radius: 6px 6px 6px 2px;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .user-quote-label {
    display: block;
    font-size: 10px;
    font-weight: 700;
    color: var(--green-700);
    margin-bottom: 2px;
  }

  .user-quote p {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .answer-quote-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }

  .quote-act {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 7px;
    border: 0;
    background: var(--card);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.5;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .quote-act:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .explored-list {
    margin-top: 8px;
    padding-top: 7px;
    border-top: 1px dashed var(--rule);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }

  .explored-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 700;
    color: var(--green-800);
    white-space: nowrap;
  }

  .explored-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 3px 8px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    background: var(--card);
    color: var(--ink-2);
    font-size: 11px;
    line-height: 1.45;
    text-align: left;
    cursor: pointer;
  }

  .explored-chip:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .explored-chip-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .explored-chip-arrow {
    flex-shrink: 0;
    font-size: 13px;
    line-height: 1;
    color: var(--green-700);
  }

  .selection-bar {
    flex-shrink: 0;
    margin: 8px 10px 0;
    padding: 7px 9px;
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    border-radius: 11px;
    background: var(--green-wash);
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .selection-bar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .selection-bar-label {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-800);
  }

  .selection-bar-close {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    color: var(--ink-3);
  }

  .selection-bar-close:hover {
    background: color-mix(in srgb, var(--green-700) 12%, transparent);
    color: var(--ink);
  }

  .selection-bar-text {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }

  .selection-bar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .selection-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 9px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .selection-btn:hover {
    background: var(--card);
    color: var(--green-800);
  }

  .selection-btn.is-primary {
    background: var(--green-700);
    border-color: var(--green-700);
    color: #fff;
  }

  .selection-btn.is-primary:hover {
    background: var(--green-800);
    color: #fff;
  }

  .page-image-note {
    display: flex;
    align-items: flex-start;
    gap: 5px;
    margin: 7px 10px 0;
    color: var(--ink-2);
    font-size: 11px;
    line-height: 1.45;
  }

  .page-image-note :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .page-image-note.is-warn {
    color: var(--danger);
  }

  .composer-attachments {
    margin: 7px 8px 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .attach-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .thumb {
    position: relative;
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: 9px;
    overflow: hidden;
    border: 1px solid var(--rule);
    background: var(--paper);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .thumb button {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 17px;
    height: 17px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--ink) 68%, transparent);
    color: #fff;
  }

  .file-attach {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    min-width: 0;
    padding: 4px 5px 4px 8px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--paper);
    color: var(--ink-2);
    font-size: 11.5px;
  }

  .file-attach > :global(svg) {
    flex: none;
    color: var(--green-700);
  }

  .file-attach-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .file-attach-tag {
    flex: none;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--warn-wash, #fff4e5);
    color: var(--warn, #b45309);
    font-size: 10px;
  }

  .file-attach button {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 19px;
    height: 19px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-3);
  }

  .file-attach button:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .attach-note {
    margin: 0;
    color: var(--ink-3);
    font-size: 11px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .attach-btn {
    padding: 0 6px;
  }

  .msg-attachments {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    max-width: 90%;
    margin-top: 1px;
  }

  .attach-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 220px;
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 11px;
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .attach-chip-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  button.attach-chip {
    cursor: pointer;
  }

  button.attach-chip:hover {
    border-color: var(--green-700);
    color: var(--green-800);
  }

  .composer-quote {
    margin: 7px 8px 0;
    padding: 6px 8px;
    border-left: 3px solid var(--green-700);
    border-radius: 7px;
    background: var(--green-wash);
    color: var(--ink-2);
  }

  .composer-quote-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 2px;
  }

  .composer-quote-label {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-800);
  }

  .composer-quote-close {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    color: var(--ink-3);
  }

  .composer-quote-close:hover {
    background: color-mix(in srgb, var(--green-700) 12%, transparent);
    color: var(--ink);
  }

  .composer-quote-text {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }

  .citations-box {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .citations-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .citations-list {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .citation-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 99px;
    border: 0;
    background: var(--card);
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 500;
    transition: background-color var(--duration-fast) ease;
  }

  .citation-chip:hover {
    background: var(--green-wash);
  }

  .cite-num {
    font-weight: 700;
    color: var(--brass-ink);
  }

  .thinking-row {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .thinking-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--green-700);
    animation: chat-pulse 1.1s ease-in-out infinite;
  }

  .stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    margin-left: 3px;
    vertical-align: text-bottom;
    border-radius: 2px;
    background: var(--green-700);
    animation: chat-pulse 0.8s ease-in-out infinite;
  }

  @keyframes chat-pulse {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 1;
    }
  }

  .jump-bottom-btn {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 11px;
    border-radius: 99px;
    border: 0;
    background: var(--card);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 600;
    box-shadow: 0 8px 20px -8px color-mix(in srgb, var(--ink) 40%, transparent);
  }

  .jump-bottom-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .recall-host {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .recall-entry {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 500;
    background: var(--paper-2);
    color: var(--ink-2);
    white-space: nowrap;
    border: 0;
    cursor: pointer;
  }

  .recall-entry:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .recall-hint-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin: 0 10px 6px;
    padding: 6px 9px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .recall-hint-text {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex: 1 1 140px;
    overflow-wrap: anywhere;
  }

  .recall-hint-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .hint-btn {
    border: 1px solid var(--rule);
    border-radius: 7px;
    background: var(--card);
    color: var(--green-800);
    padding: 2px 8px;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .hint-btn:hover {
    background: var(--green-wash);
  }

  .hint-close {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    border: 0;
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
  }

  .hint-close:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .answer-collapsed {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 7px;
    padding: 6px 4px;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .answer-collapsed p {
    margin: 0;
  }

  .chat-composer {
    flex: 0 0 auto;
    padding: 8px 10px 10px;
    border-top: 1px solid var(--rule);
    background: var(--card);
    container-type: inline-size;
  }

  .composer-card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--rule-strong, var(--rule));
    border-radius: 14px;
    background: var(--paper-2);
    transition: border-color var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
  }

  .composer-card:focus-within {
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 14%, transparent);
    background: var(--card);
  }

  .composer-input {
    display: block;
    width: 100%;
    min-height: 40px;
    max-height: 132px;
    resize: none;
    padding: 10px 12px 4px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-size: 13px;
    line-height: 1.45;
  }

  .composer-input:focus {
    outline: none;
  }

  .composer-input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .composer-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 6px 7px;
    min-width: 0;
  }

  .bar-spacer {
    flex: 1 1 auto;
  }

  .composer-bar :global(.chip-select) {
    flex: 0 0 auto;
  }

  .chip {
    position: relative;
    flex: 0 0 auto;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 26px;
    padding: 0 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .chip:hover:not(:disabled):not(.is-disabled) {
    border-color: var(--rule-strong, var(--rule));
    color: var(--ink);
  }

  .chip:focus-within,
  .chip:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .chip:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .chip.is-on {
    background: var(--primary-wash, var(--green-wash));
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-700);
  }

  /* Only the material chip gives way when space runs short; model and thinking chips keep their names. */
  .mat-chip {
    flex-shrink: 1;
  }

  .chip-long {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .chip-short {
    display: none;
  }

  .send-btn {
    flex-shrink: 0;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--btn-bg);
    color: var(--btn-fg);
    display: inline-grid;
    place-items: center;
    transition: background-color var(--duration-fast) ease, opacity var(--duration-fast) ease;
  }

  .send-btn:hover:not(:disabled) {
    background: var(--btn-hover-bg);
  }

  .send-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .send-btn.is-stop {
    background: var(--danger);
    color: #ffffff;
  }

  .send-btn.is-stop:hover {
    opacity: 0.9;
  }

  /* A narrow panel keeps one row: the page shrinks to "p3" and chip icons fold away so every label stays readable. */
  @container (max-width: 420px) {
    .composer-bar {
      gap: 3px;
      padding: 4px 4px 6px 5px;
    }
    .mat-chip {
      flex: 0 0 auto;
    }
    .mat-chip .chip-long {
      display: none;
    }
    .mat-chip .chip-short {
      display: inline;
    }
    .chip {
      padding: 0 7px;
    }
    .composer-bar :global(.chip-select .gs-icon) {
      display: none;
    }
    .composer-bar :global(.chip-select .gs-trigger) {
      gap: 3px;
      padding: 0 7px 0 8px;
    }
  }
</style>
