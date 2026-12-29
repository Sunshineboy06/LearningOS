<script lang="ts">
  // Context-aware AI study companion used beside lessons and exam plans. Every question is also
  // filed as an Inquiry by the core layer, so it shows up later in 足迹.
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    AiError,
    answerFlags,
    chatMessageToFlashcard,
    chatClientLabel,
    createChatFolder,
    createChatSession,
    assignChatSessionFolder,
    deleteChatFolder,
    findRecallSuggestion,
    getArticle,
    getChatSession,
    getDataBackendStatus,
    getExamPlan,
    getIcePageContext,
    getLesson,
    groupChatHistory,
    importIceWorkspaceFile,
    isProviderUsable,
    listAiProviders,
    listChatFolders,
    listChatMessages,
    listChatSessions,
    listIceWorkspaceFiles,
    listSpaces,
    listInquiries,
    listMemories,
    onChatChanged,
    onInquiriesChanged,
    onMemoryChanged,
    onProvidersChanged,
    readIceWorkspaceBinary,
    readIceWorkspaceFile,
    deleteIceWorkspaceFile,
    recallCandidatesFromMessages,
    recallSourceFromItem,
    saveAnswerToNotes,
    sendChatMessageStream,
    setAnswerNotUnderstood,
    shouldOfferDiagramInteraction,
    withdrawChatMessage,
    type AiContextHint,
    type AiProviderConfig,
    type ChatAttachment,
    type ChatCitation,
    type ChatFolder,
    type ChatMessage,
    type ChatSession,
    type IceStreamEvent,
    type IceToolStep,
    type IceWorkspaceFile,
    type LongTermMemory,
    type RecallItem,
    type RecallSessionCandidate,
    type RecallSourceInput,
    type SendChatMessageStreamParams,
    type ThinkingMode
  } from '../lib';
  import { aiReady } from './aiReady';
  import AnswerActions from './AnswerActions.svelte';
  import GlassSelect from './GlassSelect.svelte';
  import StudyResultCards from './agent/StudyResultCards.svelte';
  import type { StudyResult, StudyToolEvent } from './agent/contract';
  import {
    appendToolEvent,
    doneResults,
    iceStepsToStudyResults,
    isToolEvent,
    leftoverTurnEvents,
    mergeDoneResults,
    settleRunningToolEvents
  } from './agent/toolEvents';
  import IceAvatar from './ice/avatar/IceAvatar.svelte';
  import {
    ICE_AVATAR_LABELS,
    nextIceAvatarState,
    type IceAvatarState,
    type IceAvatarVisualProps
  } from './ice/avatar/iceAvatarMachine';
  import IceGenerationProgress from './ice/progress/IceGenerationProgress.svelte';
  import { liveGenerationPhase } from './ice/progress/iceProgress';
  import IceStepTrail from './ice/chat/IceStepTrail.svelte';
  import GeneratedFilePreview from './chat/GeneratedFilePreview.svelte';
  import { localSaveNotice, mimeForFileName, saveWorkspaceFileAs } from './chat/save-local';
  import ArtifactReview from './chat/ArtifactReview.svelte';
  import IceCopyButton from './ice/chat/IceCopyButton.svelte';
  import IceUsageLine from './ice/chat/IceUsageLine.svelte';
  import IceSessionUsage from './ice/chat/IceSessionUsage.svelte';
  import type { IceUsageContext } from './ice/chat/iceUsage';
  import { formatUsageSeconds, summarizeIceConversation } from './ice/chat/iceUsage';
  import { mergeIceStep, settleIceSteps } from './ice/chat/iceSteps';
    import ChatWelcome, {
    quickGroupForArticle,
    type QuickGroup,
    type WelcomeSpec
  } from './ChatWelcome.svelte';
  import Icon from './Icon.svelte';
  import { iceCue } from '../iceVoiceEvents';
  import SafeMarkdown from './SafeMarkdown.svelte';
  import BookBrowser from './BookBrowser.svelte';
  import SuggestedTask from './SuggestedTask.svelte';
  import ThinkingModePicker from './ThinkingModePicker.svelte';
  import VoiceInputButton from './VoiceInputButton.svelte';
  import ComposerTextarea from './chat/ComposerTextarea.svelte';
  import { triggerVoiceShortcut } from './voiceShortcut';
  import RecallPanel from './RecallPanel.svelte';
  import {
    dismissCompanionHint,
    isCompanionEnabled,
    isCompanionHintDismissed
  } from './companionPref';
  import { loadThinkingMode, thinkingModeMeta } from './thinkingModes';
  import { browserTaskIdFor } from './study-browser/task';
  import type { Snippet } from 'svelte';

  interface RecallView {
    key: string;
    mode: 'recall' | 'quiz' | 'session';
    source: RecallSourceInput;
    messageId?: string;
    candidates?: RecallSessionCandidate[];
  }

  interface FailedContext {
    key: string;
    messageId?: string;
    text: string;
    attachments: ChatAttachment[];
    thinkingMode?: ThinkingMode;
  }

  interface IceTurnNotice {
    kind: 'error' | 'cancelled';
    message: string;
    text: string;
    attachments: ChatAttachment[];
    thinkingMode: ThinkingMode;
  }

  interface SendOptions {
    attachmentsOverride?: ChatAttachment[];
    keepComposer?: boolean;
    thinkingMode?: ThinkingMode;
  }

  interface Props {
    title: string;
    spaceId?: string;
    lessonId?: string;
    examPlanId?: string;
    outlineId?: string;
    onOpenOutline?: (id: string) => void;
    /** Extra environment, e.g. the formula the user is checking. */
    selection?: string;
    /** The material open beside the conversation, and the page being read. */
    articleId?: string;
    page?: number;
    /** Short human line saying what the AI will look at, e.g. 《讲义》第 3 页 · 选中 "…". */
    contextLabel?: string;
    /** Opens a cited source in place; without it the panel navigates to the reader or lesson. */
    onOpenCitation?: (citation: ChatCitation) => void;
    /** Opens a verified question set from a study result, e.g. inside the exam page. */
    onOpenPractice?: (target: { planId: string; questionIds: string[]; label?: string }) => void;
    /** Short scope badge for a citation (e.g. 本讲 / 本课程资料 / 跨课引用). */
    citationTag?: (citation: ChatCitation) => string;
    /** Deep link (?chat=<id>): activate this session after the panel opens. */
    initialSessionId?: string;
    sessionTitle: string;
    emptyHint: string;
    allowImages?: boolean;
    /** Allow uploading documents/code/text into the Ice workspace. */
    allowFiles?: boolean;
    onGoSettings?: () => void;
    onOpenTasks?: () => void;
    onClose?: () => void;
    tools?: Snippet;
    /** Embedded permission card or other trusted host affordance shown inside the conversation. */
    approval?: Snippet;
    /** Optional replaceable Ice/Coach avatar visual for the panel header. */
    avatarVisual?: Snippet<[IceAvatarVisualProps]>;
  }

  let {
    title,
    spaceId,
    lessonId,
    examPlanId,
    outlineId,
    onOpenOutline,
    selection,
    articleId,
    page,
    contextLabel,
    onOpenCitation,
    onOpenPractice,
    citationTag,
    initialSessionId,
    sessionTitle,
    emptyHint = '',
    allowImages = false,
    allowFiles = false,
    onGoSettings,
    onOpenTasks,
    onClose,
    tools,
    approval,
    avatarVisual
  }: Props = $props();

  let session = $state<ChatSession | null>(null);
  let targetSessionNotice = $state('');
  let ignoreInitialSession = $state(false);
  let lastSessionProp = untrack(() => initialSessionId) ?? '';
  let messages = $state<ChatMessage[]>([]);
  // Welcome line: shown above an empty conversation and kept once the first message is sent.
  let showWelcome = $state(false);
  let welcomeFrozen = $state<WelcomeSpec | null>(null);
  let welcomeSeq = 0;
  let loadedTitle = $state('');
  let loadedArticle = $state<{ title: string; group: QuickGroup } | null>(null);
  let thinkingMode = $state<ThinkingMode>(loadThinkingMode());
  let input = $state('');
  let taskStatus = $state('');
  function splitSuggestions(content: string) {
    let body = content.trimEnd();
    let book = '';
    let action = '';
    if (lessonId || examPlanId) {
      for (let i = 0; i < 2; i++) {
        const start = body.lastIndexOf('\n') + 1;
        const line = body.slice(start);
        const term = line.match(/^建议书名：《?([^》\r\n]{1,80})》?$/)?.[1]?.trim();
        const title = line.match(/^今日任务：([^\r\n]{1,60})$/)?.[1]?.trim();
        if (term && !book) book = term;
        else if (spaceId && title && !action) action = title;
        else break;
        body = body.slice(0, start).trimEnd();
      }
    }
    return { body, book, action };
  }
  let sending = $state(false);
  let withdrawing = $state(false);
  let pendingText = $state('');
  let streaming = $state('');
  let toolEvents = $state<StudyToolEvent[]>([]);
  /** True when the last live turn ended without a completed reply (failed/aborted), for the partial-save notice. */
  let liveTurnIncomplete = $state(false);
  let sendToken = 0;
  let draftStash = $state('');
  let error = $state('');
  let failedContext = $state<FailedContext | null>(null);
  /** Terminal failure/cancellation notice for an Ice turn that resolved without a clean finish. */
  let iceNotice = $state<IceTurnNotice | null>(null);
  let ready = $state(aiReady());
  let providers = $state<AiProviderConfig[]>([]);
  let selectedProviderId = $state('');
  function refreshProviders() {
    ready = aiReady();
    try {
      providers = typeof listAiProviders === 'function' ? listAiProviders() : [];
    } catch {
      providers = [];
    }
    if (selectedProviderId && !providers.some((p) => p.id === selectedProviderId)) {
      selectedProviderId = '';
    }
  }
  $effect(() => {
    untrack(() => refreshProviders());
    if (typeof onProvidersChanged !== 'function') return;
    return onProvidersChanged(() => {
      refreshProviders();
    });
  });
  let selectedProvider = $derived(providers.find((p) => p.id === selectedProviderId));
  let providerShort = $derived(selectedProvider ? selectedProvider.label : '自动');
  let providerTitle = $derived(
    selectedProvider
      ? `${selectedProvider.label}${selectedProvider.model ? ` · ${selectedProvider.model}` : ''}`
      : '默认模型（自动选择已配置的服务商）'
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
  function goSettings() {
    if (onGoSettings) {
      onGoSettings();
      return;
    }
    if (typeof window !== 'undefined') window.location.hash = '#/settings?tab=ai';
  }
  let attachments = $state<ChatAttachment[]>([]);
  let listEl = $state<HTMLElement | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let uploadInput = $state<HTMLInputElement | null>(null);
  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let abort: AbortController | null = null;
  /** Ice runtime steps (step events from the optional persisted ice entry). */
  let iceSteps = $state<IceToolStep[]>([]);
  /** Thinking/reasoning text streamed by reasoning models during the live turn. */
  let iceReasoning = $state('');
  let avatarState = $state<IceAvatarState>('idle');
  let liveTurnId = $state('');
  let liveContext = $state<IceUsageContext | null>(null);
  let liveStartedAt = $state<number | undefined>(undefined);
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
  let conversationUsage = $derived(
    summarizeIceConversation(
      messages.filter((message) => message.role === 'assistant').map((message) => message.turnMetrics)
    )
  );
  let hasUsageData = $derived(
    sending ||
      Boolean(liveContext) ||
      conversationUsage.turns > 0 ||
      conversationUsage.totalTokens !== undefined ||
      conversationUsage.contextTokens !== undefined
  );
  let expandedStudyActions = $state<Record<string, boolean>>({});
  const STUDY_EXPLAIN_ASK_RE =
    /(?:为什么|原理|推导|证明|解释|讲讲|讲解|怎么理解|区别|例题|公式|定义|含义|总结这一讲|整理考点|出.*?题)/;
  const TRANSACTIONAL_USER_RE =
    /^(?:帮我|请帮我|麻烦|请)?\s*(?:查一下|查看|查询|看看|列出|有哪些|打开|跳转|进入|切换|新建|创建|添加|删除|取消|修改|更新|导出|保存|安排|提醒|同步|设置|你好|您好|在吗|谢谢|感谢|好的|收到|明白)|(?:课表|课程列表|有哪些课|几门课|考试安排|什么时候考|还有几天|待办|今日任务|学习计划|工作区文件|文件列表|打开.*?页面|打开.*?课堂|打开.*?资料)/;
  const TRANSACTIONAL_REPLY_RE =
    /^(?:好的[，,。！!]?\s*)?(?:已为你|已经为你|已帮你|已经帮你|已打开|已跳转|已切换|已创建|已添加|已取消|已删除|已更新|已保存|已导出|当前共有|目前共有|你目前有|你当前有|暂未找到|没有找到|好的，已|不客气|不用谢|你好|您好)/;
  function isTransactionalAnswer(msg: ChatMessage, priorUserContent: string): boolean {
    if (msg.status === 'failed' || msg.status === 'cancelled') return true;
    if (msg.citations?.length) return false;
    const text = msg.content.trim();
    if (!text) return true;
    if (/```|\$\$|\\\(|lo-diagram/.test(text) || text.length > 450) return false;
    const results = studyResultsOf(msg);
    if (results.length > 0 && results.every((r) => r.kind === 'study_task') && text.length < 180) {
      return true;
    }
    const q = priorUserContent.trim();
    if (q && STUDY_EXPLAIN_ASK_RE.test(q)) return false;
    if (q && TRANSACTIONAL_USER_RE.test(q)) return true;
    if (TRANSACTIONAL_REPLY_RE.test(text) && text.length < 280) return true;
    return false;
  }
  let workspaceFiles = $state<IceWorkspaceFile[]>([]);
  let workspaceDir = $state('');
  let previewPath = $state('');
  let workspaceOpen = $state(false);
  let workspaceNotice = $state('');
  let workspaceBusy = $state(false);
  let uploadBusy = $state(false);
  // Only follow streaming output when the user was already near the bottom.
  let stickToBottom = $state(true);
  let historyOpen = $state(false);
  let historyLoading = $state(false);
  let historyError = $state('');
  let historySessions = $state<ChatSession[]>([]);
  let historyFolders = $state<ChatFolder[]>([]);
  let historySpaces = $state<Array<{ id: string; name: string }>>([]);
  let newFolderName = $state('');
  let historyBusy = $state(false);
  const historyScoped = $derived(Boolean(articleId || lessonId || examPlanId));
  const historyGroups = $derived(
    groupChatHistory(historySessions, { spaces: historySpaces, folders: historyFolders })
  );
  const historyHasGroups = $derived(
    historyGroups.folders.length > 0 ||
      historyGroups.courses.length > 0 ||
      historyGroups.unclassified.length > 0
  );
  let scrollFrame: number | null = null;
  const LEGACY_CHAT_TITLES = new Set(['AI 伴学', 'AI伴学', '备考问答', 'AI 助手', '助手']);
  let displayTitle = $derived.by(() => {
    const raw = (title ?? '').trim();
    return !raw || LEGACY_CHAT_TITLES.has(raw) ? 'Ice' : raw;
  });
  let composerPlaceholder = $derived(
    `问 ${displayTitle}：${thinkingModeMeta(thinkingMode).placeholder}`
  );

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
  let lastPageSeen = untrack(() => page);
  let collapsedAnswerId = $derived(
    recallState?.mode === 'quiz' && recallState.messageId ? recallState.messageId : ''
  );
  let liveDoneResults = $derived(
    mergeDoneResults(
      doneResults(toolEvents),
      sending || liveTurnIncomplete ? iceStepsToStudyResults(iceSteps) : []
    )
  );
  let lastAssistantIndex = $derived.by(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return i;
    }
    return -1;
  });
  let liveHasRunningStep = $derived(
    iceSteps.some((step) => step.status === 'running') ||
      toolEvents.some((event) => isToolEvent(event) && event.state === 'running')
  );
  let livePhase = $derived(
    liveGenerationPhase({
      sending,
      streaming: Boolean(streaming.trim()),
      hasSteps: iceSteps.length > 0 || toolEvents.length > 0,
      hasRunningStep: liveHasRunningStep,
      taskStatus
    })
  );
  let headStatusLabel = $derived.by(() => {
    if (!sending) return ICE_AVATAR_LABELS[avatarState];
    if (avatarState === 'done' || avatarState === 'error' || avatarState === 'cancelled') {
      return ICE_AVATAR_LABELS[avatarState];
    }
    if (liveHasRunningStep) {
      return avatarState === 'navigating' ? ICE_AVATAR_LABELS.navigating : ICE_AVATAR_LABELS.tool;
    }
    // Once a turn uses tools, hold the tool label instead of flipping back on every model round.
    if (iceSteps.length > 0 || toolEvents.length > 0) return ICE_AVATAR_LABELS.tool;
    if (streaming.trim() || avatarState === 'speaking') return ICE_AVATAR_LABELS.speaking;
    return ICE_AVATAR_LABELS.thinking;
  });

  function insertDictation(text: string) {
    const clean = text.trim();
    if (!clean) return;
    const el = inputEl;
    if (!el) {
      input = input.trim() ? `${input.trim()} ${clean}` : clean;
      return;
    }
    const start = el.selectionStart ?? input.length;
    const end = el.selectionEnd ?? start;
    const before = input.slice(0, start);
    const after = input.slice(end);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const inserted = `${needsSpace ? ' ' : ''}${clean}`;
    input = `${before}${inserted}${after}`;
    void tick().then(() => {
      const pos = before.length + inserted.length;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  // D2: answer actions (复习卡 / 知识库 / 没懂). Loaded once per conversation.
  let answerFlagMap = $state<Record<string, { noteId?: string; notUnderstood: boolean }>>({});
  let inquiryMessageIds = $state<Set<string>>(new Set());
  let flashcardBusy = $state<Record<string, boolean>>({});
  let flashcardSaved = $state<Record<string, boolean>>({});
  let flashcardError = $state<Record<string, string>>({});
  let noteBusy = $state<Record<string, boolean>>({});
  let noteNotice = $state<Record<string, string>>({});
  let noteError = $state<Record<string, string>>({});
  let markBusy = $state<Record<string, boolean>>({});
  let markError = $state<Record<string, string>>({});
  let markHidden = $state<Record<string, boolean>>({});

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

  // W4: which learning memories each answer was given. Shown as they are now (edited or deleted
  // since then is visible), loaded only when some answer used memories.
  let memoryById = $state<Map<string, LongTermMemory>>(new Map());
  let usesMemories = $derived(messages.some((m) => m.memoryIds?.length));
  $effect(() => {
    if (!usesMemories) return;
    const loadMemories = async () => { memoryById = new Map((await listMemories()).map((m) => [m.id, m])); };
    void loadMemories();
    return onMemoryChanged(() => void loadMemories());
  });

  function resetConversationTransientState() {
    welcomeFrozen = null;
    answerFlagMap = {};
    expandedStudyActions = {};
    markHidden = {};
    noteNotice = {};
    noteError = {};
    markError = {};
    flashcardSaved = {};
    flashcardError = {};
    recallState = null;
    failedContext = null;
    iceNotice = null;
    toolEvents = [];
    iceSteps = [];
    iceReasoning = '';
    avatarState = 'idle';
    liveContext = null;
    liveStartedAt = undefined;
    withdrawing = false;
    proactiveHint = null;
    recurrence = null;
    recurrenceKey = '';
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintSeq++;
    recurrenceSeq++;
  }

  async function load(
    sid: string | undefined,
    lid: string | undefined,
    eid: string | undefined,
    sessionId?: string
  ) {
    const seq = ++welcomeSeq;
    // Switching lesson / exam / deep-linked session must stop the old turn and drop its late
    // progress so results and status lines can never leak into the newly opened conversation.
    sendToken += 1;
    if (abort) {
      const running = abort;
      abort = null;
      running.abort();
    }
    sending = false;
    pendingText = '';
    streaming = '';
    taskStatus = '';
    iceNotice = null;
    toolEvents = [];
    iceSteps = [];
    iceReasoning = '';
    avatarState = 'idle';
    targetSessionNotice = '';
    let found: ChatSession | null = null;
    if (sessionId) {
      const candidate = await getChatSession(sessionId).catch(() => undefined);
      if (seq !== welcomeSeq) return;
      if (
        !candidate ||
        (lid !== undefined && candidate.lessonId !== lid) ||
        (eid !== undefined && candidate.examPlanId !== eid)
      ) {
        session = null;
        messages = [];
        showWelcome = false;
        resetConversationTransientState();
        targetSessionNotice = '找不到这个对话，它可能已被删除或不存在。';
        return;
      }
      found = candidate;
    } else {
      const sessions = await listChatSessions(sid ? { spaceId: sid } : {});
      if (seq !== welcomeSeq) return;
      found = sessions
        .filter((s) => (lid ? s.lessonId === lid : eid ? s.examPlanId === eid : false))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
    }
    const rows = found ? await listChatMessages(found.id) : [];
    if (seq !== welcomeSeq) return;
    session = found;
    messages = rows;
    showWelcome = rows.length === 0;
    resetConversationTransientState();
    void refreshInquiriesAndFlags(rows);
    await tick();
    stickToBottom = true;
    scrollDown();
  }

  // Re-run only when the actual target changes; parent refreshes with the same ids must not reset the chat.
  let targetKey = $derived(
    `${spaceId ?? ''}\u0000${lessonId ?? ''}\u0000${examPlanId ?? ''}\u0000${initialSessionId ?? ''}`
  );
  let resourceKey = $derived(`${lessonId ?? ''}\u0000${examPlanId ?? ''}\u0000${articleId ?? ''}`);

  // Load the lesson / exam / material name for the welcome line.
  $effect(() => {
    void resourceKey;
    const lid = untrack(() => lessonId);
    const eid = untrack(() => examPlanId);
    const aid = untrack(() => articleId);
    let cancelled = false;
    loadedTitle = '';
    loadedArticle = null;
    if (!lid && !eid && !aid) return;
    void (async () => {
      try {
        if (lid) {
          const lesson = await getLesson(lid);
          if (!cancelled && lesson) loadedTitle = lesson.title;
        } else if (eid) {
          const plan = await getExamPlan(eid);
          if (!cancelled && plan) loadedTitle = plan.title;
        } else if (aid) {
          const article = await getArticle(aid);
          if (!cancelled && article) loadedArticle = { title: article.title, group: quickGroupForArticle(article) };
        }
      } catch {
        // Fall back to the title carried by sessionTitle.
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  function fallbackTitle(): string {
    const raw = sessionTitle ?? '';
    if (examPlanId) return raw.replace(/\s*·\s*备考\s*$/, '').trim();
    const parts = raw.split('·').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] ?? '';
  }

  let liveWelcome: WelcomeSpec | null = $derived.by(() => {
    if (!showWelcome) return null;
    if (lessonId) {
      return { kind: 'lesson', title: loadedTitle || fallbackTitle(), materialGroup: 'textbook' };
    }
    if (examPlanId) {
      return { kind: 'exam', title: loadedTitle || fallbackTitle(), materialGroup: 'exam' };
    }
    if (articleId) {
      return {
        kind: 'reader',
        title: loadedArticle?.title || fallbackTitle(),
        page,
        materialGroup: loadedArticle?.group ?? 'textbook'
      };
    }
    return { kind: 'free', materialGroup: 'free' };
  });
  let welcomeSpec: WelcomeSpec | null = $derived(welcomeFrozen ?? liveWelcome);

  $effect(() => {
    void targetKey;
    const sid = untrack(() => spaceId);
    const lid = untrack(() => lessonId);
    const eid = untrack(() => examPlanId);
    const sessionId = untrack(() => initialSessionId);
    if ((initialSessionId ?? '') !== lastSessionProp) {
      lastSessionProp = initialSessionId ?? '';
      ignoreInitialSession = false;
    }
    const useInitial = untrack(() => ignoreInitialSession);
    void load(sid, lid, eid, useInitial ? undefined : sessionId);
    void refreshWorkspaceFiles();
    const unsubChat = onChatChanged(() => {
      if (!sending && session) {
        void listChatMessages(session.id).then((m) => {
          messages = m;
          void refreshInquiriesAndFlags(m);
        });
      }
    });
    const unsubInquiries = onInquiriesChanged(() => {
      void refreshInquiriesAndFlags(untrack(() => messages));
    });
    return () => {
      unsubChat();
      unsubInquiries();
    };
  });

  function cancelScheduledScroll() {
    if (scrollFrame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollFrame);
    }
    scrollFrame = null;
  }

  function scrollDown() {
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  /** True while the reader is still following the latest answer (not reading further up). */
  function nearBottom(): boolean {
    if (!listEl) return true;
    return listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 90;
  }

  function onLogScroll() {
    stickToBottom = nearBottom();
  }

  function jumpToLatest() {
    stickToBottom = true;
    cancelScheduledScroll();
    scrollDown();
  }

  function historyStamp(ts: number): string {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function scopedHistory(list: ChatSession[]): ChatSession[] {
    const origin = session?.origin;
    return list
      .filter((item) => !item.parentSessionId)
      .filter((item) => {
        if (articleId) return item.articleId === articleId;
        if (lessonId) return item.lessonId === lessonId;
        if (examPlanId) return item.examPlanId === examPlanId;
        if (item.lessonId || item.examPlanId || item.articleId) return false;
        return !origin || !item.origin || item.origin === origin;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 30);
  }

  async function refreshHistoryData(): Promise<void> {
    const [list, folders, spaces] = await Promise.all([
      listChatSessions(spaceId ? { spaceId } : {}),
      typeof listChatFolders === 'function' ? listChatFolders() : Promise.resolve([]),
      typeof listSpaces === 'function' ? listSpaces() : Promise.resolve([])
    ]);
    historyFolders = folders;
    historySpaces = spaces
      .filter((space) => space.deletedAt === undefined)
      .map((space) => ({ id: space.id, name: space.name }));
    historySessions =
      articleId || lessonId || examPlanId
        ? scopedHistory(list)
        : list.filter((item) => !item.parentSessionId);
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
      await refreshHistoryData();
    } catch (err) {
      historyError = err instanceof Error && err.message.trim() ? err.message : '读取历史对话失败，请稍后重试。';
      historySessions = [];
    } finally {
      historyLoading = false;
    }
  }

  async function createHistoryFolder() {
    const name = newFolderName.trim();
    if (!name || historyBusy) return;
    historyBusy = true;
    historyError = '';
    try {
      await createChatFolder(name);
      newFolderName = '';
      await refreshHistoryData();
    } catch (err) {
      historyError = err instanceof Error && err.message.trim() ? err.message : '新建文件夹失败，请稍后重试。';
    } finally {
      historyBusy = false;
    }
  }

  async function deleteHistoryFolder(folderId: string) {
    if (historyBusy) return;
    historyBusy = true;
    historyError = '';
    try {
      await deleteChatFolder(folderId);
      await refreshHistoryData();
    } catch (err) {
      historyError = err instanceof Error && err.message.trim() ? err.message : '删除文件夹失败，请稍后重试。';
    } finally {
      historyBusy = false;
    }
  }

  async function assignHistoryFolder(sessionId: string, folderId: string) {
    if (historyBusy) return;
    historyBusy = true;
    historyError = '';
    try {
      await assignChatSessionFolder(sessionId, folderId || null);
      await refreshHistoryData();
    } catch (err) {
      historyError = err instanceof Error && err.message.trim() ? err.message : '移动文件夹失败，请稍后重试。';
    } finally {
      historyBusy = false;
    }
  }

  async function selectHistorySession(item: ChatSession) {
    if (sending || withdrawing) return;
    historyOpen = false;
    await load(spaceId, lessonId, examPlanId, item.id);
  }

  /**
   * Follows new output only when the user was already near the bottom. Coalesces scroll writes
   * into one animation frame so long streaming answers do not layout-jitter.
   */
  function scheduleScrollDown() {
    if (!stickToBottom) return;
    if (typeof requestAnimationFrame !== 'function') {
      scrollDown();
      return;
    }
    if (scrollFrame !== null) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      if (stickToBottom) scrollDown();
    });
  }

  function startNewConversation() {
    if (sending || withdrawing) return;
    historyOpen = false;
    sendToken += 1;
    welcomeSeq += 1;
    if (abort) {
      const running = abort;
      abort = null;
      running.abort();
    }
    session = null;
    messages = [];
    showWelcome = true;
    welcomeFrozen = null;
    targetSessionNotice = '';
    error = '';
    cancelScheduledScroll();
    resetConversationTransientState();
    void tick().then(() => inputEl?.focus());
  }

  function studyResultsOf(msg: ChatMessage): StudyResult[] {
    return Array.isArray(msg.studyResults) ? msg.studyResults : [];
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
      ...(loadedArticle?.title ? { articleTitle: loadedArticle.title } : {}),
      ...(articleId ? { articleId } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(lessonId ? { lessonId } : {}),
      ...(examPlanId ? { examPlanId } : {}),
      ...(page !== undefined ? { page } : {}),
      ...(session?.id ? { sessionId: session.id } : {}),
      messageId: msg.id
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

  function openSelectionRecall(text: string) {
    const clean = text.trim();
    if (!clean) return;
    proactiveHint = null;
    recurrence = null;
    recallState = {
      key: `selection:${page ?? ''}:${clean.slice(0, 40)}:${Date.now()}`,
      mode: 'recall',
      source: {
        kind: 'selection',
        content: clean,
        question: '这段内容的关键意思是什么？',
        ...(loadedArticle?.title ? { articleTitle: loadedArticle.title } : {}),
        ...(articleId ? { articleId } : {}),
        ...(spaceId ? { spaceId } : {}),
        ...(lessonId ? { lessonId } : {}),
        ...(examPlanId ? { examPlanId } : {}),
        ...(page !== undefined ? { page } : {})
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
        ...(loadedArticle?.title ? { articleTitle: loadedArticle.title } : {}),
        ...(articleId ? { articleId } : {}),
        ...(spaceId ? { spaceId } : {}),
        ...(lessonId ? { lessonId } : {}),
        ...(examPlanId ? { examPlanId } : {}),
        ...(page !== undefined ? { page } : {}),
        ...(session?.id ? { sessionId: session.id } : {})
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
    if (target.articleId) {
      if (onOpenCitation) {
        onOpenCitation({
          articleId: target.articleId,
          ...(target.page !== undefined ? { page: target.page } : {}),
          label: loadedArticle?.title ?? '原资料',
          excerpt: ''
        });
      } else {
        location.hash = `#/read/${encodeURIComponent(target.articleId)}${target.page !== undefined ? `?page=${target.page}` : ''}`;
      }
      return;
    }
    if (target.lessonId) {
      location.hash = `#/lessons/${encodeURIComponent(target.lessonId)}`;
      return;
    }
    if (target.messageId) {
      const el = listEl?.querySelector<HTMLElement>(`[data-message-id="${target.messageId}"]`);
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
      openSelectionRecall(hint.selection);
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
    const sel = (selection ?? '').trim();
    const currentPageValue = page;
    const contextKey = `${articleId ?? ''}\u0000${lessonId ?? ''}\u0000${currentPageValue ?? ''}`;
    void contextKey;
    untrack(() => {
      if (hintTimer) {
        clearTimeout(hintTimer);
        hintTimer = null;
      }
      if (currentPageValue !== lastPageSeen) {
        lastPageSeen = currentPageValue;
        proactiveHint = null;
        return;
      }
      if (!sel || sel.length < 12) {
        if (proactiveHint && !proactiveHint.messageId) proactiveHint = null;
        return;
      }
      if (inputFocused || sending || recallState || !isCompanionEnabled()) return;
      const key = `selection:${articleId ?? ''}:${lessonId ?? ''}:${currentPageValue ?? ''}:${sel.slice(0, 60)}`;
      if (isCompanionHintDismissed(key)) return;
      const seq = ++hintSeq;
      hintTimer = setTimeout(() => {
        hintTimer = null;
        if (seq !== hintSeq) return;
        if (!isCompanionEnabled() || inputFocused || sending || recallState) return;
        if ((selection ?? '').trim() !== sel || page !== currentPageValue) return;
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
    const currentPageValue = page;
    const aid = articleId ?? '';
    const lid = lessonId ?? '';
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
          ...(aid ? { articleId: aid } : {}),
          ...(lid ? { lessonId: lid } : {}),
          ...(spaceId ? { spaceId } : {}),
          ...(currentPageValue !== undefined ? { page: currentPageValue } : {}),
          ...(query ? { query } : {})
        });
        if (seq !== recurrenceSeq || !found) return;
        const key = `suggest:${found.id}:${aid}:${currentPageValue ?? ''}`;
        if (isCompanionHintDismissed(key)) return;
        if (recallState || sending || inputFocused || !isCompanionEnabled()) return;
        recurrence = found;
        recurrenceKey = key;
      } catch {
        // Local lookup unavailable: stay quiet rather than interrupt studying.
      }
    });
  });

  onDestroy(() => {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintSeq++;
    recurrenceSeq++;
    sendToken += 1;
    welcomeSeq += 1;
    cancelScheduledScroll();
    if (abort) {
      const running = abort;
      abort = null;
      running.abort();
    }
  });

  async function pickImages(event: Event) {
    const files = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
    for (const file of files.slice(0, 4)) {
      if (attachments.filter((item) => item.kind === 'image').length >= 4) {
        error = '一次最多附带 4 张图片';
        break;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      attachments = [...attachments, { kind: 'image', mime: file.type || 'image/jpeg', dataUrl, name: file.name }];
    }
    if (fileInput) fileInput.value = '';
  }

  function formatFileSize(size: number | undefined): string {
    if (size === undefined || !Number.isFinite(size) || size < 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function refreshWorkspaceFiles() {
    try {
      workspaceFiles = await listIceWorkspaceFiles();
    } catch {
      // Workspace listing is optional before the first file is saved.
    }
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !workspaceDir) {
      try {
        const status = await getDataBackendStatus();
        const dir = status?.dataDir?.trim();
        if (dir) {
          const clean = dir.replace(/[\\/]+$/, '');
          workspaceDir = `${clean}${clean.includes('\\') ? '\\' : '/'}files`;
        }
      } catch {
        // Location hint is optional.
      }
    }
  }

  async function pickFiles(event: Event) {
    const inputEl = event.currentTarget as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (sending || uploadBusy) return;
    uploadBusy = true;
    error = '';
    workspaceNotice = '';
    try {
      for (const file of files.slice(0, 4)) {
        if (attachments.filter((item) => item.kind === 'file').length >= 4) {
          error = '一次最多附带 4 个文件';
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
            workspaceNotice = `${uploaded.name} 内容较长，已截取前 ${uploaded.text.length} 字保存到工作区`;
          }
        } catch (err) {
          error = err instanceof Error && err.message.trim() ? err.message : '文件读取失败';
        }
      }
      await refreshWorkspaceFiles();
    } finally {
      uploadBusy = false;
    }
  }

  async function toggleWorkspace() {
    workspaceOpen = !workspaceOpen;
    workspaceNotice = '';
    if (workspaceOpen) {
      iceCue('file_10');
      await refreshWorkspaceFiles();
    }
  }

  async function downloadWorkspaceFile(path: string) {
    try {
      const text = await readIceWorkspaceFile(path);
      let bytes: Uint8Array | string = text ?? '';
      let mime = mimeForFileName(path);
      let exists = text !== null;
      if (!exists) {
        const binary = await readIceWorkspaceBinary(path);
        if (binary) {
          bytes = binary.bytes;
          mime = binary.mime || mime;
          exists = true;
        }
      }
      if (!exists) {
        error = '文件已不在工作区中';
        await refreshWorkspaceFiles();
        return;
      }
      const result = await saveWorkspaceFileAs(path, bytes, path, mime);
      const notice = localSaveNotice(result);
      if (notice) workspaceNotice = notice;
    } catch (err) {
      error = err instanceof Error && err.message.trim() ? err.message : '保存文件失败';
    }
  }

  async function removeWorkspaceFile(path: string) {
    if (workspaceBusy) return;
    workspaceBusy = true;
    try {
      const removed = await deleteIceWorkspaceFile(path);
      if (removed) {
        attachments = attachments.filter((item) => item.workspacePath !== path);
        workspaceNotice = `已删除 ${path}`;
      }
      await refreshWorkspaceFiles();
    } catch (err) {
      error = err instanceof Error && err.message.trim() ? err.message : '删除文件失败';
    } finally {
      workspaceBusy = false;
    }
  }

  function fileAttachmentsOf(list: ChatAttachment[] | undefined): ChatAttachment[] {
    return (list ?? []).filter((item) => item.kind === 'file');
  }

  function imageAttachmentsOf(list: ChatAttachment[] | undefined): ChatAttachment[] {
    return (list ?? []).filter((item) => item.kind === 'image');
  }

  function sendFailureMessage(e: unknown): string {
    if (e instanceof AiError) return e.message;
    if (e instanceof Error) {
      const message = e.message.trim();
      if (message && /[\u4e00-\u9fff]/.test(message)) return message;
    }
    return '回复保存或发送失败，请重新发送；已经完成的学习动作不会重复保存。';
  }

  async function send(custom?: string, options?: SendOptions) {
    const rawText = (custom ?? input).trim();
    const hasAttachments = attachments.length > 0;
    if ((!rawText && !hasAttachments) || sending) return;
    const hasFileAttachment = attachments.some((item) => item.kind === 'file');
    const text = rawText || (hasFileAttachment ? '请阅读并处理我上传的文件' : '请讲解图片中的内容');
    ready = aiReady();
    if (!ready) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key；不配也能记标记和整理笔记，要追问请先配好。';
      return;
    }
    error = '';
    targetSessionNotice = '';
    proactiveHint = null;
    recurrence = null;
    failedContext = null;
    iceNotice = null;
    toolEvents = [];
    iceSteps = [];
    iceReasoning = '';
    avatarState = nextIceAvatarState(avatarState, { type: 'send' });
    liveTurnIncomplete = false;
    liveContext = null;
    liveStartedAt = Date.now();
    workspaceNotice = '';
    let completed = false;
    let aborted = false;
    let failed = false;
    const sessionSeq = welcomeSeq;
    const token = ++sendToken;
    const isCurrent = () => welcomeSeq === sessionSeq && sendToken === token;
    sending = true;
    let active = session;
    if (!active) {
      try {
        const created = await createChatSession({ spaceId, lessonId, examPlanId, title: sessionTitle, sourceMode: 'chat' });
        if (!isCurrent()) return;
        active = created;
        session = created;
      } catch (e) {
        if (isCurrent()) {
          sending = false;
          avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
          const message = e instanceof Error ? e.message.trim() : '';
          error = message || '无法创建对话，请稍后重试。';
        }
        return;
      }
    }
    // Once the user speaks, the opening line and its quick questions stay as they were.
    if (showWelcome && !welcomeFrozen && liveWelcome) {
      welcomeFrozen = liveWelcome;
    }
    const sentAttachments = options?.attachmentsOverride ?? attachments;
    const sendThinkingMode = options?.thinkingMode ?? thinkingMode;
    if (custom === undefined && !options?.keepComposer) {
      if (input.trim() === text) draftStash = '';
      input = '';
    }
    if (!options?.keepComposer) attachments = [];
    pendingText = text;
    liveTurnId = crypto.randomUUID();
    taskStatus = '';
    streaming = '';
    const controller = new AbortController();
    abort = controller;
    const startedAt = Date.now();
    stickToBottom = true;
    cancelScheduledScroll();
    await tick();
    if (!isCurrent()) return;
    scrollDown();
    const context: AiContextHint = {
      spaceId, lessonId, examPlanId,
      ...(selection ? { selection } : {}),
      ...(articleId ? { articleId, ...(page ? { page } : {}) } : {})
    };
    // The Ice runtime may resolve while reporting a failed/cancelled turn. Remember its real
    // terminal state so the finally block never turns an error into a success.
    let iceTerminal: { kind: 'success' | 'error' | 'cancelled'; message?: string } | null = null;
    // Read through a function so TypeScript does not narrow the closure-mutated value to `null`.
    const currentIceTerminal = (): { kind: 'success' | 'error' | 'cancelled'; message?: string } | null =>
      iceTerminal;
    const terminalLocked = () => {
      const terminal = currentIceTerminal();
      return terminal?.kind === 'error' || terminal?.kind === 'cancelled';
    };
    const handleIceEvent = (event: IceStreamEvent) => {
      if (!isCurrent()) return;
      if (event.type === 'step_progress') {
        iceSteps = iceSteps.map((step) => step.id === event.id
          ? { ...step, progress: { ...step.progress, ...event.progress } }
          : step);
        return;
      }
      if (event.type === 'step') {
        iceSteps = mergeIceStep(iceSteps, event.step);
        if (event.step.status !== 'running' && workspaceOpen) void refreshWorkspaceFiles();
        scheduleScrollDown();
        if (!terminalLocked()) {
          avatarState = nextIceAvatarState(avatarState, { type: 'stream', event });
        }
        return;
      }
      if (event.type === 'reasoning') {
        if (event.delta) {
          iceReasoning += event.delta;
          scheduleScrollDown();
        }
        return;
      }
      if (event.type === 'done') {
        for (const step of event.result?.steps ?? []) {
          iceSteps = mergeIceStep(iceSteps, step);
        }
        scheduleScrollDown();
        if (!event.result?.ok) {
          iceTerminal = {
            kind: 'error',
            message: event.result?.error?.message?.trim() || '本轮执行未完成，请稍后重试。'
          };
          avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
        } else if (!terminalLocked()) {
          iceTerminal = { kind: 'success' };
          avatarState = nextIceAvatarState(avatarState, { type: 'stream', event });
        }
        return;
      }
      if (event.type === 'error') {
        iceTerminal = {
          kind: 'error',
          message: event.error?.message?.trim() || '生成失败，请稍后重试。'
        };
        avatarState = nextIceAvatarState(avatarState, { type: 'failure' });
        return;
      }
      if (event.type === 'cancelled') {
        iceTerminal = {
          kind: 'cancelled',
          message: event.error?.message?.trim() || '已停止本轮生成。'
        };
        avatarState = nextIceAvatarState(avatarState, { type: 'stop' });
        return;
      }
      if (terminalLocked()) return;
      avatarState = nextIceAvatarState(avatarState, { type: 'stream', event });
    };
    const fallbackIceContext = (): ReturnType<typeof getIcePageContext> => ({
      page: 'ice',
      route: '#/ice',
      title: 'Ice'
    });
    let iceContext: ReturnType<typeof getIcePageContext>;
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ice-request-fresh-context'));
      }
      const current = typeof getIcePageContext === 'function' ? getIcePageContext() : undefined;
      // The host may not have published a real page yet; never silently fall back to the legacy
      // study-agent path — keep using Ice with the synthetic root context instead.
      iceContext = current ?? fallbackIceContext();
    } catch {
      iceContext = fallbackIceContext();
    }
    const params: SendChatMessageStreamParams = {
      sessionId: active.id,
      outlineId,
      spaceId,
      lessonId,
      browserTaskId: browserTaskIdFor({ lessonId, examPlanId, spaceId }),
      content: text,
      sourceMode: 'chat',
      providerId: selectedProviderId || undefined,
      thinkingMode: sendThinkingMode,
      context,
      attachments: sentAttachments.length > 0 ? sentAttachments : undefined,
      signal: controller.signal,
      ice: { context: iceContext, onEvent: handleIceEvent },
      onContextInfo: (info) => {
        if (!isCurrent()) return;
        liveContext = { promptTokens: info.promptTokens, contextWindow: info.contextWindow, model: info.model };
      },
            onTaskProgress: (status) => {
        if (!isCurrent()) return;
        taskStatus = status;
        scheduleScrollDown();
        if (status) {
          avatarState = nextIceAvatarState(avatarState, {
            type: 'step',
            step: { name: 'study', status: 'running' }
          });
        }
      },
      onToolEvent: (event) => {
        if (!isCurrent() || !isToolEvent(event)) return;
        toolEvents = appendToolEvent(toolEvents, event);
        scheduleScrollDown();
        if (event.state === 'running') {
          avatarState = nextIceAvatarState(avatarState, {
            type: 'step',
            step: { name: event.tool, status: 'running' }
          });
        } else if (event.state === 'failed') {
          avatarState = nextIceAvatarState(avatarState, {
            type: 'step',
            step: { name: event.tool, status: 'error' }
          });
        } else if (event.state === 'cancelled') {
          avatarState = nextIceAvatarState(avatarState, { type: 'stop' });
        } else {
          avatarState = nextIceAvatarState(avatarState, {
            type: 'step',
            step: { name: event.tool, status: 'done' }
          });
        }
      },
      onDelta: (_d, full) => {
        if (!isCurrent()) return;
        streaming = full;
        avatarState = nextIceAvatarState(avatarState, { type: 'speaking' });
        scheduleScrollDown();
      }
    };
    try {
      const reply = await sendChatMessageStream(params);
      completed = true;
      if (reply?.examSheetId && isCurrent() && context.examPlanId === examPlanId) {
        onOpenOutline?.(reply.examSheetId);
      }
    } catch (e) {
      failed = true;
      if (e instanceof AiError && e.code === 'aborted') {
        aborted = true;
      } else if (isCurrent()) {
        error = sendFailureMessage(e);
      }
    } finally {
      if (abort === controller) abort = null;
      if (!isCurrent()) return;
      const terminal = currentIceTerminal();
      const terminalKind = terminal?.kind ?? null;
      const iceFailed = terminalKind === 'error';
      const iceCancelled = terminalKind === 'cancelled';
      const turnFailed = failed || iceFailed;
      const turnAborted = aborted || iceCancelled;
      const turnSucceeded = completed && !turnFailed && !turnAborted;
      const settleStatus = turnAborted ? 'cancelled' : 'error';
      const settleMessage = turnAborted
        ? '已停止，未完成的操作不会保存。'
        : iceFailed
          ? terminal?.message || '本轮执行未完成，未完成的操作不会保存。'
          : '连接中断，未完成的操作没有保存。';
      const failureMessage = terminal?.message || '本轮执行未完成，请稍后重试。';
      const cancelMessage =
        terminal?.kind === 'cancelled' && terminal.message?.trim()
          ? terminal.message
          : '已停止本轮生成。';
      const rows = await listChatMessages(active.id).catch(() => null);
      if (!isCurrent()) return;
      if (rows) {
        const followBottom = stickToBottom || nearBottom();
        messages = rows;
        void refreshInquiriesAndFlags(rows);
        if (failed && !completed && !aborted) {
          const last = rows[rows.length - 1];
          const persisted = last?.role === 'user' && last.content === text && last.createdAt >= startedAt - 1000;
          failedContext = {
            key: crypto.randomUUID(),
            ...(persisted ? { messageId: last.id } : {}),
            text,
            attachments: sentAttachments.slice(),
            thinkingMode: sendThinkingMode
          };
        } else if (completed) {
          failedContext = null;
        }
        liveTurnIncomplete = !turnSucceeded;
        if (turnSucceeded) {
          // Persisted studyResults live on the assistant message; only notices and local-only
          // web excerpt previews stay in the live trail after the turn.
          toolEvents = leftoverTurnEvents(toolEvents);
        } else {
          toolEvents = settleRunningToolEvents(toolEvents, settleMessage);
          iceSteps = settleIceSteps(iceSteps, settleStatus, settleMessage);
        }
        avatarState = nextIceAvatarState(avatarState, {
          type: turnAborted ? 'stop' : turnFailed || !completed ? 'failure' : 'success'
        });
        if (completed && iceFailed) {
          iceNotice = {
            kind: 'error',
            message: failureMessage,
            text,
            attachments: sentAttachments.slice(),
            thinkingMode: sendThinkingMode
          };
        } else if (turnAborted) {
          iceNotice = {
            kind: 'cancelled',
            message: cancelMessage,
            text,
            attachments: sentAttachments.slice(),
            thinkingMode: sendThinkingMode
          };
        } else {
          iceNotice = null;
        }
        sending = false;
        pendingText = '';
        streaming = '';
        liveContext = null;
        liveStartedAt = undefined;
        await refreshWorkspaceFiles();
        await tick();
        if (followBottom) {
          stickToBottom = true;
          scrollDown();
        }
        if (turnSucceeded) {
          const last = [...rows].reverse().find((m) => m.role === 'assistant');
          if (last) scheduleAnswerHint(last.id);
        }
      } else {
        liveTurnIncomplete = !turnSucceeded;
        if (turnSucceeded) error = '回答已完成，但刷新对话记录失败，请重新打开当前对话。';
        else if (completed && iceFailed) error = failureMessage;
        else if (turnAborted) error = cancelMessage;
        if (completed && iceFailed) {
          iceNotice = {
            kind: 'error',
            message: failureMessage,
            text,
            attachments: sentAttachments.slice(),
            thinkingMode: sendThinkingMode
          };
        } else if (turnAborted) {
          iceNotice = {
            kind: 'cancelled',
            message: cancelMessage,
            text,
            attachments: sentAttachments.slice(),
            thinkingMode: sendThinkingMode
          };
        } else {
          iceNotice = null;
        }
        toolEvents = settleRunningToolEvents(toolEvents, settleMessage);
        iceSteps = settleIceSteps(iceSteps, settleStatus, settleMessage);
        avatarState = nextIceAvatarState(avatarState, {
          type: turnAborted ? 'stop' : turnFailed || !completed ? 'failure' : 'success'
        });
        sending = false;
        pendingText = '';
        streaming = '';
        liveContext = null;
        liveStartedAt = undefined;
        void refreshWorkspaceFiles();
      }
    }
  }

  function isUnansweredUser(msg: ChatMessage): boolean {
    if (msg.role !== 'user' || messages.length === 0) return false;
    return messages[messages.length - 1]?.id === msg.id;
  }

  function attachmentsForMessage(msg: ChatMessage): ChatAttachment[] {
    if (failedContext?.messageId === msg.id) return failedContext.attachments.slice();
    return (msg.attachments ?? []).slice();
  }

  async function withdrawTurn(msg: ChatMessage): Promise<boolean> {
    if (sending || withdrawing) return false;
    withdrawing = true;
    error = '';
    failedContext = null;
    iceNotice = null;
    toolEvents = [];
    iceSteps = [];
    iceReasoning = '';
    avatarState = 'idle';
    proactiveHint = null;
    recurrence = null;
    try {
      await withdrawChatMessage(msg.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '撤回消息失败，请稍后重试';
      return false;
    } finally {
      withdrawing = false;
    }
    const rows = await listChatMessages(msg.sessionId).catch(() => null);
    if (rows) {
      messages = rows;
      void refreshInquiriesAndFlags(rows);
      if (rows.length === 0) {
        showWelcome = true;
        welcomeFrozen = null;
      }
    }
    return true;
  }

  async function resendUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    ready = aiReady();
    if (!ready) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可重新发送。';
      return;
    }
    const sentAttachments = attachmentsForMessage(msg);
    const sendThinkingMode = msg.thinkingMode ?? thinkingMode;
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    await send(msg.content, {
      attachmentsOverride: sentAttachments,
      keepComposer: true,
      thinkingMode: sendThinkingMode
    });
  }

  /** Puts a message back into the composer without throwing away a draft the user just typed. */
  function restoreComposer(text: string, nextAttachments: ChatAttachment[]) {
    const current = input;
    if (current.trim() && current.trim() !== text.trim()) draftStash = current;
    input = text;
    attachments = nextAttachments;
  }

  function swapDraft() {
    if (!draftStash) return;
    const current = input;
    input = draftStash;
    draftStash = current.trim() ? current : '';
    void tick().then(() => inputEl?.focus());
  }

  async function editUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    const restoredAttachments = attachmentsForMessage(msg);
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    restoreComposer(msg.content, restoredAttachments);
    await tick();
    inputEl?.focus();
    scrollDown();
  }

  async function resendFailedContext() {
    const failed = failedContext;
    if (!failed || sending) return;
    ready = aiReady();
    if (!ready) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可重新发送。';
      return;
    }
    failedContext = null;
    await send(failed.text, {
      attachmentsOverride: failed.attachments,
      keepComposer: true,
      thinkingMode: failed.thinkingMode ?? thinkingMode
    });
  }

  function editFailedContext() {
    const failed = failedContext;
    if (!failed || sending) return;
    failedContext = null;
    restoreComposer(failed.text, failed.attachments.slice());
    error = '';
    void tick().then(() => {
      inputEl?.focus();
      scrollDown();
    });
  }

  /**
   * Retries an Ice turn that resolved with a failed/cancelled terminal state. Reuses the existing
   * withdraw + send flow when the user message was persisted, so a retry never duplicates rows or
   * sends more than one request.
   */
  async function retryIceTurn() {
    const notice = iceNotice;
    if (!notice || sending || withdrawing) return;
    ready = aiReady();
    if (!ready) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可重新发送。';
      return;
    }
    iceNotice = null;
    const lastUser = [...messages]
      .reverse()
      .find((m) => m.role === 'user' && m.content === notice.text);
    if (lastUser) {
      const ok = await withdrawTurn(lastUser);
      if (!ok) {
        iceNotice = notice;
        return;
      }
    }
    await send(notice.text, {
      attachmentsOverride: notice.attachments.slice(),
      keepComposer: true,
      thinkingMode: notice.thinkingMode
    });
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

  async function handleToFlashcard(messageId: string) {
    if (flashcardBusy[messageId] || flashcardSaved[messageId]) return;
    flashcardBusy = { ...flashcardBusy, [messageId]: true };
    const errors = { ...flashcardError };
    delete errors[messageId];
    flashcardError = errors;
    try {
      await chatMessageToFlashcard(messageId, { spaceId: spaceId ?? session?.spaceId });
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

  function openCitation(c: ChatCitation) {
    if (onOpenCitation) { onOpenCitation(c); return; }
    if (c.articleId) {
      location.hash = `#/read/${encodeURIComponent(c.articleId)}${c.page ? `?page=${c.page}` : ''}`;
    } else if (c.lessonId) {
      location.hash = `#/lessons/${encodeURIComponent(c.lessonId)}`;
    }
  }

  /** Web excerpts are preview-only; let the learner review and send the save request themselves. */
  function askSaveExcerpt(_result: Extract<StudyResult, { kind: 'web_excerpt' }>) {
    input = '把刚才那段网页摘录保存到笔记里';
    void tick().then(() => {
      inputEl?.focus();
      scrollDown();
    });
  }

  function openTasksView() {
    if (onOpenTasks) {
      onOpenTasks();
      return;
    }
    if (typeof location !== 'undefined') {
      location.hash = '#/notifications?tab=tasks';
    }
  }

</script>

{#snippet historyRow(item: ChatSession)}
  <li class="history-row">
    <button
      type="button"
      class="history-item"
      class:is-current={session?.id === item.id}
      disabled={sending || withdrawing}
      onclick={() => void selectHistorySession(item)}
    >
      <span class="history-title">{item.title || '未命名对话'}</span>
      <span class="history-meta">
        {historyStamp(item.updatedAt)} · {chatClientLabel(item.client)}{session?.id === item.id ? ' · 当前' : ''}
      </span>
    </button>
    <select
      class="history-folder-select"
      aria-label="归入文件夹"
      title="归入文件夹"
      value={item.folderId ?? ''}
      disabled={historyBusy}
      onclick={(event) => event.stopPropagation()}
      onchange={(event) => void assignHistoryFolder(item.id, (event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="">未分类</option>
      {#each historyFolders as folder (folder.id)}
        <option value={folder.id}>{folder.name}</option>
      {/each}
    </select>
  </li>
{/snippet}

<section class="companion" aria-label={displayTitle}>
  <header class="head">
    <div class="head-main">
      <IceAvatar state={avatarState} size={26} name={displayTitle} visual={avatarVisual} />
      <div class="head-titles">
        <div class="head-title-row">
          <strong class="head-title">{displayTitle}</strong>
          {#if displayTitle === 'Ice'}
            <span class="head-role">个人管家</span>
          {/if}
          {#if sending}
            <span class="head-status" role="status">{headStatusLabel}</span>
          {/if}
        </div>
        {#if sessionTitle}
          <span class="head-session" title={sessionTitle}>{sessionTitle}</span>
        {/if}
      </div>
    </div>
    <div class="head-actions">
      {#if (selection ?? '').trim().length >= 12}
        <button type="button" class="recall-entry" title="从选中的内容开始试着回忆" onclick={() => openSelectionRecall(selection ?? '')}>回忆选中</button>
      {/if}
      {#if messages.some((m) => m.role === 'assistant')}
        <button type="button" class="recall-entry" title="结束前做一至三题回忆（约三分钟，可以随时跳过）" onclick={openSessionRecall}>三分钟回忆</button>
      {/if}
      <button
        type="button"
        class="recall-entry"
        data-ice-open-tasks
        title="查看定时计划与可继续的学习任务"
        onclick={openTasksView}
      ><Icon name="clock" size={11} />任务</button>
      <button
        type="button"
        class="recall-entry"
        aria-expanded={historyOpen}
        aria-controls="companion-history"
        title="查看历史对话（按课程、文件夹与使用端分类）"
        onclick={() => void toggleHistory()}
      ><Icon name="timeline" size={11} />历史</button>
      <button
        type="button"
        class="recall-entry head-new"
        title="新建对话（保留当前输入草稿）"
        disabled={sending || withdrawing}
        onclick={startNewConversation}
      ><Icon name="plus" size={11} />新对话</button>
      <ThinkingModePicker value={thinkingMode} disabled={sending} onChange={(m) => (thinkingMode = m)} />
      {#if onClose}
        <button type="button" class="icon-btn" aria-label="收起" onclick={onClose}><Icon name="close" size={14} /></button>
      {/if}
    </div>
  </header>

  {#if historyOpen}
    <div id="companion-history" class="history-panel" role="region" aria-label="历史对话">
      <div class="history-head">
        <strong>历史对话</strong>
        <button type="button" class="icon-btn" aria-label="关闭历史对话" onclick={() => (historyOpen = false)}>
          <Icon name="close" size={12} />
        </button>
      </div>
      {#if historyLoading}
        <p class="history-empty" role="status">正在读取历史对话…</p>
      {:else}
        {#if historyError}
          <p class="history-empty is-error" role="alert">{historyError}</p>
        {/if}
        <div class="history-toolbar">
          <input
            class="history-folder-input"
            bind:value={newFolderName}
            placeholder="新建文件夹，如 期末复习"
            aria-label="新建文件夹名称"
            maxlength="40"
            onkeydown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void createHistoryFolder();
              }
            }}
          />
          <button
            type="button"
            class="history-folder-add"
            disabled={!newFolderName.trim() || historyBusy}
            onclick={() => void createHistoryFolder()}
          >新建文件夹</button>
        </div>
        {#if historyScoped}
          {#if historySessions.length === 0}
            <p class="history-empty">当前范围还没有历史对话</p>
          {:else}
            <ul class="history-list">
              {#each historySessions as item (item.id)}
                {@render historyRow(item)}
              {/each}
            </ul>
          {/if}
        {:else if !historyHasGroups && historySessions.length === 0}
          <p class="history-empty">还没有历史对话</p>
        {:else}
          {#if historyGroups.folders.length > 0}
            <section class="history-group" aria-label="文件夹分类">
              <h4 class="history-group-title"><Icon name="folder" size={11} />文件夹</h4>
              {#each historyGroups.folders as group (group.folderId)}
                <div class="history-subgroup">
                  <div class="history-subgroup-head">
                    <span>{group.name}</span>
                    <button
                      type="button"
                      class="history-folder-del"
                      aria-label={`删除文件夹 ${group.name}`}
                      title="删除文件夹（其中对话回到自动分类）"
                      onclick={() => void deleteHistoryFolder(group.folderId)}
                    ><Icon name="trash" size={11} /></button>
                  </div>
                  {#if group.sessions.length === 0}
                    <p class="history-empty is-compact">暂无对话，可在任意对话右侧选择归入此文件夹</p>
                  {:else}
                    <ul class="history-list">
                      {#each group.sessions as item (item.id)}
                        {@render historyRow(item)}
                      {/each}
                    </ul>
                  {/if}
                </div>
              {/each}
            </section>
          {/if}
          {#if historyGroups.courses.length > 0}
            <section class="history-group" aria-label="课程分类">
              <h4 class="history-group-title"><Icon name="library" size={11} />课程</h4>
              {#each historyGroups.courses as group (group.spaceId)}
                <div class="history-subgroup">
                  <div class="history-subgroup-head"><span>{group.title}</span></div>
                  <ul class="history-list">
                    {#each group.sessions as item (item.id)}
                      {@render historyRow(item)}
                    {/each}
                  </ul>
                </div>
              {/each}
            </section>
          {/if}
          {#if historyGroups.unclassified.length > 0}
            <section class="history-group" aria-label="未分类会话">
              <h4 class="history-group-title"><Icon name="timeline" size={11} />未分类</h4>
              {#each historyGroups.unclassified as group (group.client)}
                <div class="history-subgroup">
                  <div class="history-subgroup-head"><span>{group.label}</span></div>
                  <ul class="history-list">
                    {#each group.sessions as item (item.id)}
                      {@render historyRow(item)}
                    {/each}
                  </ul>
                </div>
              {/each}
            </section>
          {/if}
        {/if}
      {/if}
    </div>
  {/if}

  {#if tools}<div class="tools">{@render tools()}</div>{/if}

  {#if targetSessionNotice}
    <div class="alert alert-error target-session-notice" role="alert">
      <span>{targetSessionNotice}</span>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => {
          ignoreInitialSession = true;
          targetSessionNotice = '';
          void load(spaceId, lessonId, examPlanId);
        }}
      >
        打开当前对话
      </button>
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
  <div class="log-wrap">
  <div class="log" bind:this={listEl} onscroll={onLogScroll}>
    {#if welcomeSpec}
      <ChatWelcome
        spec={welcomeSpec}
        speaker={displayTitle}
        disabled={sending}
        onAsk={(question) => void send(question)}
      />
      {#if emptyHint.trim()}
        <p class="empty-hint" data-companion-empty-hint>{emptyHint}</p>
      {/if}
    {/if}
    {#each messages as msg, idx (msg.id)}
      {#if msg.role === 'user'}
        <div class="msg-wrap is-user">
          <div class="msg is-user">
            <p class="user-text">{msg.content}</p>
            {#if msg.attachments?.length}
              <div class="msg-attachments">
                {#if imageAttachmentsOf(msg.attachments).length}
                  <span class="v-chip">附图 {imageAttachmentsOf(msg.attachments).length} 张</span>
                {/if}
                {#each fileAttachmentsOf(msg.attachments) as file, i (file.workspacePath ?? `${file.name ?? 'file'}-${i}`)}
                  {#if file.workspacePath}
                    <button
                      type="button"
                      class="v-chip file-chip"
                      title={`预览 ${file.name ?? file.workspacePath}`}
                      onclick={() => (previewPath = file.workspacePath!)}
                    ><Icon name="folder" size={11} />{file.name ?? file.workspacePath}</button>
                  {:else}
                    <span class="v-chip file-chip"><Icon name="folder" size={11} />{file.name ?? '文件'}</span>
                  {/if}
                {/each}
              </div>
            {/if}
          </div>
          {#if isUnansweredUser(msg) && !sending}
            <div class="user-message-actions is-failed">
              <span class="user-fail-label">未收到回复</span>
              <button type="button" class="msg-act is-primary" disabled={withdrawing} onclick={() => void resendUserMessage(msg)}>重新发送</button>
              <button type="button" class="msg-act" disabled={withdrawing} onclick={() => void editUserMessage(msg)}>撤回修改</button>
            </div>
          {:else}
            <div class="user-message-actions">
              <button type="button" class="msg-act" disabled={sending || withdrawing} title="撤回这条提问和之后的回复，填入输入框修改" onclick={() => void editUserMessage(msg)}>撤回修改</button>
            </div>
          {/if}
        </div>
      {:else}
        <div class="msg">
          {#if collapsedAnswerId === msg.id}
            <div class="answer-collapsed" role="status">
              <p>本轮答案已收起，先回答右侧「考考我」里的问题；答完或关闭后再回来对照。</p>
              <button type="button" class="btn btn-sm" onclick={closeRecall}>先不考了，显示答案</button>
            </div>
          {:else}
          {@const result = splitSuggestions(msg.content)}
          {@const priorUser = idx > 0 ? [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user') : undefined}
          {@const offerDiagram = idx === messages.length - 1 && !sending && Boolean(priorUser) && shouldOfferDiagramInteraction(priorUser?.content ?? '', msg.content)}
          <div class="assistant-content" data-message-id={msg.id}><div class="font-talk"><SafeMarkdown source={result.body} compact={true} diagrams={true} /></div></div>
          <ArtifactReview
            request={priorUser?.content ?? ''}
            reply={msg.content}
            steps={idx === lastAssistantIndex && messages[messages.length - 1]?.role === 'assistant' ? iceSteps : []}
            model={msg.model ?? ''}
            busy={sending || withdrawing}
            failed={msg.status === 'failed' || msg.status === 'cancelled'}
            onOpenFile={(path) => (previewPath = path)}
            onContinue={(prompt) => void send(prompt)}
          />
          {#if offerDiagram}
            <div class="suggestions">
              <button
                type="button"
                class="btn btn-sm diagram-offer"
                onclick={() => void send('请用一张可交互的 lo-diagram 图把刚才的关键关系画出来，并说明看图要点。')}
              >
                <Icon name="sparkles" size={13} />让 Ice 画一张可交互动图
              </button>
            </div>
          {/if}
          {#if msg.examSheetId || studyResultsOf(msg).length}
            <StudyResultCards
              results={studyResultsOf(msg)}
              examSheetId={msg.examSheetId}
              {spaceId}
              {examPlanId}
              {lessonId}
              sessionId={session?.id}
              {onOpenOutline}
              {onOpenPractice}
              onAskExcerpt={askSaveExcerpt}
            />
          {/if}
          {#if result.book || result.action}
            <div class="suggestions">
              {#if result.book}<BookBrowser term={result.book} />{/if}
              {#if spaceId && result.action}<SuggestedTask {spaceId} title={result.action} />{/if}
            </div>
          {/if}
          {#if msg.citations?.length}
            <div class="sources" aria-label="出处">
              <span class="sources-label">出处</span>
              {#each msg.citations as c, i (i)}
                {@const scopeTag = citationTag?.(c) ?? ''}
                <button type="button" class="source" title={c.excerpt} onclick={() => openCitation(c)}>
                  <span class="source-num">[{i + 1}]</span>{#if scopeTag}<span class="source-scope">{scopeTag}</span>{/if}{c.label}
                </button>
              {/each}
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
          {#if msg.status === 'cancelled'}<span class="status-tag is-cancelled">已停止，已保留已生成部分</span>{:else if msg.status === 'failed'}<span class="status-tag is-failed">生成中断</span>{/if}
          {#if msg.thinkingMode}<span class="mode-tag">{thinkingModeMeta(msg.thinkingMode).label}</span>{/if}
          {#if msg.turnMetrics}
            <IceUsageLine
              metrics={msg.turnMetrics}
              timingOnly
              hideBreakdown={idx === lastAssistantIndex && iceSteps.length > 0}
            />
          {/if}
          {@const transactional = isTransactionalAnswer(msg, priorUser?.content ?? '')}
          {@const showStudyActions = !transactional || Boolean(expandedStudyActions[msg.id])}
          {#if showStudyActions}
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
          {/if}
          <div class="assistant-actions-row">
            <IceCopyButton text={msg.content} label="复制回答" class="msg-act" />
            {#if transactional}
              <button
                type="button"
                class="msg-act"
                data-toggle-study-actions
                aria-expanded={showStudyActions}
                onclick={() =>
                  (expandedStudyActions = {
                    ...expandedStudyActions,
                    [msg.id]: !expandedStudyActions[msg.id]
                  })
                }
              >
                {showStudyActions ? '收起学习动作' : '学习动作'}
              </button>
            {/if}
          </div>
          {/if}
        </div>
      {/if}
    {/each}
    {#if failedContext && !failedContext.messageId && !sending}
      <div class="msg-wrap is-user is-failed">
        <div class="msg is-user">
          <p class="user-text">{failedContext.text}</p>
          {#if failedContext.attachments.length}<span class="v-chip">附图 {failedContext.attachments.length} 张</span>{/if}
        </div>
        <div class="user-message-actions is-failed">
          <span class="user-fail-label">未收到回复</span>
          <button type="button" class="msg-act is-primary" onclick={() => void resendFailedContext()}>重新发送</button>
          <button type="button" class="msg-act" onclick={editFailedContext}>撤回修改</button>
        </div>
      </div>
    {/if}
    {#if pendingText}
      <div class="live-turn" data-turn-id={liveTurnId}>
        <div class="msg-wrap is-user">
          <div class="msg is-user"><p class="user-text">{pendingText}</p></div>
        </div>
        <div class="msg ice-live">
          <IceGenerationProgress
            phase={livePhase}
            hint={taskStatus}
            streamingText={streaming}
            skeleton={!(livePhase === 'tool' && (iceSteps.length > 0 || toolEvents.length > 0))}
          >
            {#snippet children()}
              {#if iceSteps.length > 0 || toolEvents.length > 0 || iceReasoning.trim()}
                <IceStepTrail
                  steps={iceSteps}
                  toolEvents={toolEvents}
                  reasoning={iceReasoning}
                  running={sending}
                  onPreviewFile={(filePath) => (previewPath = filePath)}
                />
              {/if}
            {/snippet}
          </IceGenerationProgress>
        </div>
      </div>
    {/if}
    {#if !sending && (iceSteps.length > 0 || toolEvents.length > 0 || iceReasoning.trim())}
      <div class="msg" role="group" aria-label={iceSteps.length > 0 ? 'Ice 执行步骤' : '本次学习动作'}>
        <IceStepTrail
          steps={iceSteps}
          toolEvents={toolEvents}
          reasoning={iceReasoning}
          running={false}
          onPreviewFile={(filePath) => (previewPath = filePath)}
        />
        {#if liveDoneResults.length > 0}
          {#if liveTurnIncomplete && liveDoneResults.some((r) => r.kind !== 'evidence' && r.kind !== 'web_excerpt')}
            <p class="v-hint live-result-note">上面已完成的学习动作已经真实保存；本轮回复没有完成，重新发送不会重复写入。</p>
          {/if}
          <StudyResultCards
            results={liveDoneResults}
            {spaceId}
            {examPlanId}
            {lessonId}
            sessionId={session?.id}
            {onOpenOutline}
            {onOpenPractice}
            onAskExcerpt={askSaveExcerpt}
          />
        {/if}
      </div>
    {/if}
    {#if !sending && iceNotice?.kind === 'error'}
      <div class="msg ice-live" data-ice-notice="error">
        <IceGenerationProgress
          phase="error"
          message={iceNotice?.message ?? ''}
          skeleton={false}
          retryable={true}
          onRetry={() => void retryIceTurn()}
        />
      </div>
    {:else if !sending && iceNotice?.kind === 'cancelled'}
      <div class="msg ice-live" data-ice-notice="cancelled">
        <IceGenerationProgress
          phase="cancelled"
          message={iceNotice?.message ?? ''}
          skeleton={false}
        />
      </div>
    {/if}
    {#if approval}<div class="approval-slot">{@render approval()}</div>{/if}
  </div>
  {#if !stickToBottom && (sending || messages.length > 0)}
    <button type="button" class="jump-latest" onclick={jumpToLatest}>
      <Icon name="chevron-down" size={12} />回到最新
    </button>
  {/if}
  </div>

  {#if error}
    <p class="alert alert-error err" role="alert">
      {error}
      {#if !ready && onGoSettings}<button type="button" class="link" onclick={onGoSettings}>去设置</button>{/if}
    </p>
  {/if}

  {#if workspaceOpen && allowFiles}
    <section class="workspace-panel" aria-label="Ice 文件工作区" data-ice-workspace>
      <header class="workspace-head">
        <strong>文件工作区</strong>
        <span class="workspace-sub">
          {#if workspaceDir}本机位置：<strong>{workspaceDir}</strong> · {/if}上传和生成的文件先保存在这里，打开预览后可另存到本地或资料库
        </span>
        <button type="button" class="workspace-close" aria-label="关闭文件工作区" onclick={() => (workspaceOpen = false)}>
          <Icon name="close" size={11} />
        </button>
      </header>
      {#if workspaceNotice}<p class="workspace-notice" role="status">{workspaceNotice}</p>{/if}
      {#if workspaceFiles.length === 0}
        <p class="workspace-empty">还没有文件。点击上传按钮添加资料，或让 Ice 生成文件后会显示在这里。</p>
      {:else}
        <ul class="workspace-list">
          {#each workspaceFiles as file (file.path)}
            <li class="workspace-item">
              <button type="button" class="workspace-name is-link" title={`预览 ${file.path}`} onclick={() => (previewPath = file.path)}>{file.path}</button>
              <span class="workspace-size">{formatFileSize(file.size)}</span>
              <button type="button" class="workspace-btn is-primary" onclick={() => (previewPath = file.path)}>打开</button>
              <button type="button" class="workspace-btn" title="弹出保存对话框，选择电脑上的保存位置" onclick={() => void downloadWorkspaceFile(file.path)}>另存为…</button>
              <button type="button" class="workspace-btn is-danger" disabled={workspaceBusy} onclick={() => void removeWorkspaceFile(file.path)}>删除</button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  {#if previewPath}
    <GeneratedFilePreview
      path={previewPath}
      spaceId={spaceId}
      live={sending}
      onClose={() => (previewPath = '')}
      onSaved={() => { if (workspaceOpen) void refreshWorkspaceFiles(); }}
      onWorkspaceChange={() => void refreshWorkspaceFiles()}
    />
  {/if}

  {#if draftStash}
    <div class="draft-stash" role="note">
      <span>已保留你刚才输入的新草稿</span>
      <button type="button" class="hint-btn" onclick={swapDraft}>换回草稿</button>
      <button type="button" class="hint-close" aria-label="丢弃保留的草稿" onclick={() => (draftStash = '')}>
        <Icon name="close" size={11} />
      </button>
    </div>
  {/if}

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

  {#if !ready && !error}
    <div class="ai-setup-banner" role="status" data-companion-ai-banner>
      <span class="ai-setup-text">还没配好 AI。可以用账号登录，也可以自己填 API Key；不配也能查词、记标记。</span>
      <button type="button" class="hint-btn" onclick={goSettings}>去设置</button>
    </div>
  {/if}

  <footer class="composer" data-voice-scope>
    {#if attachments.length > 0 || contextLabel}
      <div class="composer-context">
        {#if attachments.length > 0}
          <div class="attach-row" aria-label="待发送附件">
            {#each attachments as a, i (i)}
              {#if a.kind === 'image'}
                <span class="thumb">
                  {#if a.dataUrl}<img src={a.dataUrl} alt={a.name ?? '附图'} />{/if}
                  <button type="button" aria-label="移除这张图" onclick={() => (attachments = attachments.filter((_, j) => j !== i))}>
                    <Icon name="close" size={11} />
                  </button>
                </span>
              {:else}
                <span class="file-attach" title={a.workspacePath ?? a.name ?? '文件'}>
                  <Icon name="folder" size={12} />
                  <span class="file-attach-name">{a.name ?? a.workspacePath ?? '文件'}</span>
                  {#if a.truncated}<span class="file-attach-tag">已截断</span>{/if}
                  <button type="button" aria-label="移除文件" onclick={() => (attachments = attachments.filter((_, j) => j !== i))}>
                    <Icon name="close" size={11} />
                  </button>
                </span>
              {/if}
            {/each}
          </div>
        {/if}
        {#if contextLabel}
          <p class="ctx-line" title={contextLabel + (lessonId || examPlanId ? '。需要时可自动补查，最多额外调用模型 3 次。' : '')}><Icon name="library" size={12} /><span class="ctx-text">AI 会参考：{contextLabel}</span></p>
        {/if}
      </div>
    {/if}
    <ComposerTextarea
      className="companion-input"
      bind:value={input}
      bind:element={inputEl}
      ariaLabel={`向 ${displayTitle} 提问`}
      placeholder={composerPlaceholder}
      busy={sending}
      minHeight={40}
      maxHeight={132}
      dataCompanionInput={true}
      onKeydown={(e) => {
        triggerVoiceShortcut(e, inputEl);
      }}
      onSubmit={() => void send()}
      onFocus={() => (inputFocused = true)}
      onBlur={() => (inputFocused = false)}
    />
    <div class="composer-actions">
      <div class="composer-tools" role="group" aria-label="添加内容">
        <VoiceInputButton onText={insertDictation} disabled={sending} />
        {#if allowFiles}
          <input
            bind:this={uploadInput}
            type="file"
            accept=".pdf,.docx,.pptx,.ppt,.xlsx,.csv,.tsv,.txt,.md,.markdown,.html,.htm,.json,.py,.ts,.tsx,.js,.mjs,.jsx,.css,.xml,.yaml,.yml,.sql,.log,.tex,.c,.cpp,.h,.java,.go,.rs,.toml,.ini,text/*,application/pdf"
            multiple
            hidden
            onchange={pickFiles}
          />
          <button
            type="button"
            class="composer-tool"
            title="上传文件（PDF / Word / PPT / Excel / 文本 / 代码）"
            aria-label="上传文件"
            disabled={sending || uploadBusy}
            onclick={() => uploadInput?.click()}
          >
            <Icon name="upload" size={16} />
          </button>
          <button
            type="button"
            class="composer-tool"
            class:is-active={workspaceOpen}
            title="文件工作区（上传与生成的文件）"
            aria-label="文件工作区"
            aria-expanded={workspaceOpen}
            onclick={() => void toggleWorkspace()}
          >
            <Icon name="folder" size={16} />
          </button>
        {/if}
        {#if allowImages}
          <input bind:this={fileInput} type="file" accept="image/*" capture="environment" multiple hidden onchange={pickImages} />
          <button type="button" class="composer-tool" title="贴一张板书照片" aria-label="添加图片" onclick={() => fileInput?.click()}>
            <Icon name="image" size={16} />
          </button>
        {/if}
        {#if providers.length > 0}
          <GlassSelect
            class="companion-provider-select"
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
        {/if}
      </div>
      <div class="composer-submit">
        {#if !sending}
          <span class="composer-keyhint" aria-hidden="true">Enter 发送 · Shift+Enter 换行</span>
        {/if}
        {#if sending}
          <button type="button" class="btn btn-sm composer-send is-stop" onclick={() => abort?.abort()}><Icon name="stop" size={12} />停止</button>
        {:else}
          <button type="button" class="btn btn-sm btn-primary composer-send" disabled={!input.trim() && attachments.length === 0} onclick={() => void send()}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            <span>发送</span>
          </button>
        {/if}
      </div>
    </div>
  </footer>
  {#if hasUsageData}
    <div class="session-usage-bar" data-ice-session-usage-bar>
      <details class="usage-fold" data-usage-fold>
        <summary class="usage-fold-summary">
          <span class="usage-fold-label">用量</span>
          {#if usageLiveText}
            <span class="usage-fold-live" data-usage-fold-live><span class="usage-fold-dot" aria-hidden="true"></span>生成中 · 已用时 {usageLiveText}</span>
          {/if}
        </summary>
        <div class="usage-fold-body">
          <IceSessionUsage
            usage={conversationUsage}
            liveContext={liveContext}
            live={sending}
            startedAt={liveStartedAt}
          />
        </div>
      </details>
    </div>
  {/if}
  {/if}
</section>

<style>
  .companion { display: flex; flex-direction: column; min-height: 0; height: 100%; gap: 9px; position: relative; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap;
    padding: 2px 0 6px; border-bottom: 1px solid color-mix(in srgb, var(--rule) 62%, transparent); }
  .head-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 150px; }
  .head-titles { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
  .head-title-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; }
  .head-title { font-size: 14.5px; font-weight: 700; line-height: 1.25; color: var(--ink); }
  .head-role { padding: 0 6px; border-radius: 99px; background: var(--green-wash); color: var(--green-800);
    font-size: 10px; font-weight: 600; line-height: 1.65; white-space: nowrap; }
  .head-session { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: 11px; line-height: 1.35; color: var(--ink-3); }
  .head-status { font-size: 10.5px; font-weight: 600; color: var(--green-700); white-space: nowrap; }
  .head-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; flex: 0 1 auto; }
  .recall-host { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
  .recall-entry { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 99px;
    border: 0; background: var(--paper-2); color: var(--ink-2); font: inherit; font-size: 11px; cursor: pointer; white-space: nowrap; }
  .recall-entry:hover:not(:disabled) { background: var(--green-wash); color: var(--green-800); }
  .recall-entry:disabled { opacity: 0.5; cursor: default; }
  .history-panel { position: absolute; z-index: 30; top: 42px; right: 0; left: 0; margin: 0 auto; width: min(360px, 94%);
    max-height: min(440px, 62vh); overflow: auto; padding: 8px; border: 1px solid var(--rule); border-radius: 12px;
    background: var(--card); box-shadow: 0 10px 28px rgba(20, 40, 32, 0.14); }
  .history-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 4px 6px; }
  .history-head strong { font-size: 12.5px; color: var(--ink); }
  .history-empty { margin: 4px 4px 6px; font-size: 12px; line-height: 1.55; color: var(--ink-3); }
  .history-empty.is-error { color: var(--danger, #b42318); }
  .history-empty.is-compact { margin: 0 6px 4px; font-size: 11px; }
  .history-toolbar { display: flex; gap: 6px; margin: 2px 2px 8px; }
  .history-folder-input { flex: 1 1 auto; min-width: 0; padding: 5px 8px; border: 1px solid var(--rule); border-radius: 8px;
    background: var(--paper); color: var(--ink); font: inherit; font-size: 11.5px; }
  .history-folder-add { padding: 5px 9px; border: 1px solid var(--rule); border-radius: 8px; background: var(--paper-2);
    color: var(--ink-2); font: inherit; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
  .history-folder-add:hover:not(:disabled) { background: var(--green-wash); color: var(--green-800); }
  .history-folder-add:disabled { opacity: 0.5; cursor: default; }
  .history-group { margin-top: 8px; }
  .history-group-title { display: flex; align-items: center; gap: 4px; margin: 0 4px 4px; font-size: 11px;
    font-weight: 700; color: var(--ink-3); letter-spacing: 0.02em; }
  .history-subgroup { margin-bottom: 6px; }
  .history-subgroup-head { display: flex; align-items: center; justify-content: space-between; gap: 6px;
    padding: 2px 6px; font-size: 11.5px; font-weight: 600; color: var(--ink-2); }
  .history-folder-del { display: inline-flex; align-items: center; justify-content: center; border: 0; background: transparent;
    color: var(--ink-3); cursor: pointer; padding: 2px; border-radius: 6px; }
  .history-folder-del:hover { background: var(--paper-2); color: var(--danger, #b42318); }
  .history-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .history-row { display: flex; align-items: stretch; gap: 4px; min-width: 0; }
  .history-item { width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 7px 9px;
    border: 1px solid transparent; border-radius: 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .history-row .history-item { flex: 1 1 auto; min-width: 0; }
  .history-item:hover:not(:disabled), .history-item.is-current { background: var(--paper-2); border-color: var(--rule); }
  .history-item:disabled { opacity: 0.55; cursor: default; }
  .history-title { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; color: var(--ink); }
  .history-meta { font-size: 11px; color: var(--ink-3); }
  .history-folder-select { flex: 0 0 86px; max-width: 86px; border: 1px solid var(--rule); border-radius: 8px;
    background: var(--paper); color: var(--ink-3); font: inherit; font-size: 10.5px; padding: 0 4px; }
  .live-turn { display: flex; flex-direction: column; gap: 11px; min-width: 0; }
  .approval-slot { min-width: 0; }
  .status-tag { display: inline-block; margin-top: 4px; padding: 1px 7px; border-radius: 99px; font-size: 11px; line-height: 1.55;
    background: var(--paper-2); color: var(--ink-3); }
  .status-tag.is-failed { color: var(--danger, #b42318); }
  .recall-hint-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    padding: 6px 9px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper-2);
    font-size: 11.5px; line-height: 1.5; color: var(--ink-2); }
  .recall-hint-text { display: inline-flex; align-items: center; gap: 4px; min-width: 0; flex: 1 1 140px; overflow-wrap: anywhere; }
  .recall-hint-actions { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .hint-btn { border: 1px solid var(--rule); border-radius: 7px; background: var(--card); color: var(--green-800);
    padding: 2px 8px; font: inherit; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .hint-btn:hover { background: var(--green-wash); }
  .hint-close { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 5px; border: 0;
    background: transparent; color: var(--ink-3); cursor: pointer; }
  .hint-close:hover { background: var(--green-wash); color: var(--ink); }
  .answer-collapsed { display: flex; flex-direction: column; align-items: flex-start; gap: 7px; padding: 6px 4px;
    font-size: 12.5px; line-height: 1.6; color: var(--ink-2); }
  .answer-collapsed p { margin: 0; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; }
  .log-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .log { flex: 1; min-height: 160px; overflow-y: auto; overflow-anchor: none; scroll-behavior: auto;
    display: flex; flex-direction: column; gap: 11px; padding-right: 4px; }
  .jump-latest { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); display: inline-flex; align-items: center;
    gap: 4px; padding: 4px 10px; border: 1px solid var(--rule); border-radius: 99px; background: var(--card);
    color: var(--ink-2); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
    box-shadow: 0 4px 14px rgba(20, 40, 32, 0.12); }
  .jump-latest:hover { background: var(--green-wash); color: var(--green-800); }
  .log > .msg, .log > .msg-wrap { animation: companion-msg-in 180ms var(--ease-out-spring, ease) both; }
  .msg { font-size: 14px; line-height: 1.65; color: var(--ink); min-width: 0; }
  .msg.ice-live { min-width: 0; }
  .assistant-content { min-width: 0; }
  .assistant-actions-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 2px; }
  @keyframes companion-msg-in {
    from { opacity: 0; transform: translateY(3px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .msg-wrap { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .msg-wrap.is-user { align-self: flex-end; align-items: flex-end; max-width: 88%; }
  .msg.is-user { max-width: 100%; padding: 8px 12px; border-radius: 12px 12px 4px 12px; background: var(--primary-wash, #eaf2ff); }
  .user-message-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 3px; max-width: 100%; }
  .user-fail-label { margin-right: 2px; color: var(--danger); font-size: 10.5px; font-weight: 600; }
  .msg-act { border: 0; border-radius: 6px; background: transparent; padding: 2px 6px; color: var(--ink-3);
    font: inherit; font-size: 11px; line-height: 1.5; white-space: nowrap; cursor: pointer; }
  .msg-act:hover:not(:disabled) { background: var(--green-wash); color: var(--green-800); }
  .msg-act.is-primary { border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule)); background: var(--card);
    color: var(--green-800); font-weight: 600; }
  .msg-act:disabled { opacity: 0.5; cursor: default; }
  .user-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .mode-tag { display: inline-block; margin-top: 4px; font-size: 11.5px; color: var(--ink-3); }
  .sources { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin-top: 6px; }
  .sources-label { font-size: 11.5px; color: var(--ink-3); }
  .source { display: inline-flex; align-items: center; gap: 3px; max-width: 100%; padding: 2px 8px; border-radius: 999px;
    border: 1px solid var(--rule); background: var(--paper); color: var(--ink-2); font: inherit; font-size: 12px;
    cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .source:hover { border-color: var(--color-cyan, #4aa3c7); color: var(--ink); }
  .source-num { color: var(--green-700); font-weight: 650; font-variant-numeric: tabular-nums; }
  .source-scope { flex: none; padding: 0 5px; border-radius: 99px; background: var(--paper-2); color: var(--ink-3); font-size: 10.5px; line-height: 1.6; }
  .draft-stash { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 5px 8px; border: 1px dashed var(--rule);
    border-radius: 9px; background: var(--paper-2); font-size: 11.5px; color: var(--ink-2); }
  .draft-stash > span { flex: 1 1 120px; min-width: 0; overflow-wrap: anywhere; }
  .mem-used { margin-top: 6px; font-size: 12px; color: var(--ink-3); }
  .mem-used summary { cursor: pointer; width: fit-content; }
  .mem-used summary:hover { color: var(--ink-2); }
  .mem-used ul { margin: 4px 0 2px; padding-left: 18px; }
  .mem-used li { margin: 2px 0; overflow-wrap: anywhere; }
  .mem-used a { color: var(--ink-2); }
  .mem-used a:hover { color: var(--green-700); }
  .mem-used .mem-manage { color: var(--green-700); }
  .gone { font-style: italic; }
  .live-result-note { margin: 4px 0 6px; }
  .err { margin: 0; font-size: 13px; }
  .link { margin-left: 8px; border: 0; background: none; color: var(--green-700); text-decoration: underline; cursor: pointer; font: inherit; }
  .attach-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; min-width: 0; }
  .thumb { position: relative; width: 48px; height: 48px; border-radius: 10px; overflow: hidden; border: 1px solid var(--rule); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .thumb button { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; display: grid; place-items: center;
    border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.55); color: #fff; cursor: pointer; }
  .file-attach { display: inline-flex; align-items: center; gap: 5px; max-width: 240px; padding: 4px 5px 4px 8px;
    border: 1px solid var(--rule); border-radius: 10px; background: var(--paper-2); color: var(--ink-2); font-size: 11.5px; line-height: 1.5; }
  .file-attach > :global(svg) { flex: none; color: var(--green-700); }
  .file-attach-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .file-attach-tag { flex: none; padding: 0 5px; border-radius: 99px; background: var(--warning-wash, #fff4e5); color: var(--warning, #90420f); font-size: 10px; }
  .file-attach button { flex: none; display: inline-grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 50%;
    background: transparent; color: var(--ink-3); cursor: pointer; }
  .file-attach button:hover { background: var(--green-wash); color: var(--ink); }
  .msg-attachments { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
  .file-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 220px; overflow: hidden; text-overflow: ellipsis;
    white-space: nowrap; border: 1px solid var(--rule); background: var(--card); color: var(--ink-2); font: inherit; font-size: 11px;
    border-radius: 99px; padding: 1px 7px; cursor: pointer; }
  .file-chip:hover { border-color: var(--green-700); color: var(--green-800); }
  .workspace-panel { border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); padding: 7px 9px; max-height: 190px;
    overflow-y: auto; }
  .workspace-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .workspace-head strong { font-size: 12px; color: var(--ink); }
  .workspace-sub { flex: 1 1 140px; min-width: 0; font-size: 10.5px; color: var(--ink-3); }
  .workspace-close { flex: none; display: inline-grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 6px;
    background: transparent; color: var(--ink-3); cursor: pointer; }
  .workspace-close:hover { background: var(--green-wash); color: var(--ink); }
  .workspace-notice { margin: 5px 0 0; font-size: 11px; color: var(--warning, #90420f); line-height: 1.45; }
  .workspace-empty { margin: 6px 0 2px; font-size: 11.5px; color: var(--ink-3); line-height: 1.5; }
  .workspace-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .workspace-item { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 3px 0; border-top: 1px dashed var(--rule); }
  .workspace-name { flex: 1 1 80px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--ink); }
  .workspace-size { flex: none; font-size: 10.5px; color: var(--ink-3); }
  .workspace-btn { flex: none; border: 1px solid var(--rule); border-radius: 6px; background: var(--card); color: var(--ink-2);
    padding: 1px 6px; font: inherit; font-size: 10.5px; cursor: pointer; }
  .workspace-btn:hover:not(:disabled) { border-color: var(--green-700); color: var(--green-800); }
  .workspace-btn.is-danger:hover:not(:disabled) { border-color: var(--danger, #b42318); color: var(--danger, #b42318); }
  .workspace-btn:disabled { opacity: 0.5; cursor: default; }
  .session-usage-bar { display: flex; justify-content: flex-start; padding: 0 4px 1px; min-width: 0; }
  .usage-fold { min-width: 0; max-width: 100%; }
  .usage-fold-summary { display: inline-flex; align-items: center; gap: 5px; min-width: 0; padding: 1px 6px; border-radius: 99px;
    font-size: 10.5px; line-height: 1.55; color: var(--ink-3); cursor: pointer; list-style: none; user-select: none; }
  .usage-fold-summary::-webkit-details-marker { display: none; }
  .usage-fold-summary:hover { background: var(--paper-2); color: var(--ink-2); }
  .usage-fold-summary:focus-visible { outline: 2px solid var(--green-700); outline-offset: 1px; }
  .usage-fold[open] .usage-fold-summary { color: var(--ink-2); }
  .usage-fold-label { font-weight: 600; }
  .usage-fold-live { display: inline-flex; align-items: center; gap: 4px; color: var(--green-700); font-weight: 600; white-space: nowrap; }
  .usage-fold-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--green-700); animation: usage-fold-pulse 1.1s ease-in-out infinite; }
  .usage-fold-body { padding-top: 3px; }
  @keyframes usage-fold-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .usage-fold-dot { animation: none; }
  }
  .empty-hint { margin: 0; padding: 0 2px; font-size: 11.5px; line-height: 1.5; color: var(--ink-3); }
  .ai-setup-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    padding: 7px 10px; border: 1px solid color-mix(in srgb, var(--warning, #90420f) 28%, var(--rule)); border-radius: 10px;
    background: var(--warning-wash, #fdf0e6); font-size: 11.5px; line-height: 1.5; color: var(--ink-2); }
  .ai-setup-banner .hint-btn {
    border-color: color-mix(in srgb, var(--warning, #90420f) 34%, var(--rule));
    background: color-mix(in srgb, var(--card) 78%, var(--warning-wash, #fdf0e6));
    color: var(--warning, #90420f);
  }
  .ai-setup-banner .hint-btn:hover {
    background: color-mix(in srgb, var(--warning, #90420f) 14%, var(--card));
  }
  .ai-setup-text { flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
  .composer { container-type: inline-size; display: flex; flex-direction: column; gap: 7px; padding: 9px 10px 8px;
    border: 1px solid var(--rule); border-radius: 16px; background: var(--card);
    box-shadow: 0 1px 2px rgba(20, 40, 32, 0.04);
    transition: border-color var(--duration-fast) ease, box-shadow var(--duration-fast) ease; }
  .composer:focus-within { border-color: color-mix(in srgb, var(--green-700) 70%, var(--rule));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent, var(--green-500)) 14%, transparent), 0 1px 2px rgba(20, 40, 32, 0.04); }
  .suggestions { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }

  .composer-context { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding-bottom: 7px;
    border-bottom: 1px solid color-mix(in srgb, var(--rule) 55%, transparent); }
  .ctx-line { display: flex; align-items: flex-start; gap: 5px; margin: 0; min-width: 0; padding: 5px 7px; border-radius: 8px;
    background: var(--paper-2); font-size: 11.5px; line-height: 1.45; color: var(--ink-2); white-space: normal; }
  .ctx-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; text-wrap: pretty; }
  .ctx-line :global(svg) { flex: none; margin-top: 1px; color: var(--green-700); }
  .composer :global(.companion-input) { font-size: 14px; padding: 0 2px; }
  .composer-actions { display: flex; justify-content: space-between; gap: 6px; align-items: center; flex-wrap: wrap; }
  .composer-tools { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; min-width: 0; }
  .composer-tools :global(.voice-btn) { width: 32px; height: 32px; border-radius: 10px; }
  .composer-tools :global(.voice-btn:hover:not(:disabled)) { background: var(--green-wash); color: var(--green-800); }
  .composer-tools :global(.companion-provider-select .gs-trigger) { max-width: 112px; }
  .composer-tool { flex: none; width: 32px; height: 32px; display: inline-grid; place-items: center; padding: 0;
    border: 1px solid transparent; border-radius: 10px; background: transparent; color: var(--ink-2); cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease, border-color var(--duration-fast) ease; }
  .composer-tool:hover:not(:disabled), .composer-tool.is-active { background: var(--green-wash); color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 20%, transparent); }
  .composer-tool:focus-visible { outline: 2px solid var(--green-700); outline-offset: 1px; }
  .composer-tool:disabled { opacity: 0.45; cursor: default; }
  .composer-submit { display: flex; align-items: center; gap: 7px; margin-left: auto; min-width: 0; }
  .composer-keyhint { font-size: 11px; line-height: 1.4; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .composer-actions .composer-send { display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    height: 32px; min-height: 32px; padding: 0 13px; border-radius: 10px; font-size: 12.5px; font-weight: 650; }
  .composer-actions .composer-send:disabled { opacity: 0.42; cursor: not-allowed; }
  .composer-actions .composer-send.is-stop { background: color-mix(in srgb, var(--danger) 10%, var(--card));
    border-color: color-mix(in srgb, var(--danger) 28%, var(--rule)); color: var(--danger); }

  @container (max-width: 360px) {
    .composer-keyhint { display: none; }
  }

  @media (prefers-reduced-motion: reduce) {
    .log > .msg, .log > .msg-wrap { animation: none; }
    .composer { transition: none; }
  }
</style>
