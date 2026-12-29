<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import type { Feature } from '../components/tour/tours';
  import ImageTextImport from '../components/ImageTextImport.svelte';
  import CoachComposer from '../components/english/coach/CoachComposer.svelte';
  import CoachDraftWorkbench from '../components/english/coach/CoachDraftWorkbench.svelte';
  import CoachHome from '../components/english/coach/CoachHome.svelte';
  import CoachListeningWorkbench from '../components/english/coach/CoachListeningWorkbench.svelte';
  import CoachMessage from '../components/english/coach/CoachMessage.svelte';
  import CoachModal from '../components/english/coach/CoachModal.svelte';
  import CoachShadowWorkbench from '../components/english/coach/CoachShadowWorkbench.svelte';
  import StreamingMarkdown from '../components/chat/StreamingMarkdown.svelte';
  import ExpressionsPane from '../components/english/ExpressionsPane.svelte';
  import { formatRelativeTime } from '../components/format';
  import {
    assignEnglishCoachLegacyDraft,
    confirmEnglishCoachAction,
    createEnglishCoachMaterial,
    createEnglishCoachMaterialFromArticle,
    createEnglishCoachSession,
    deleteEnglishCoachSession,
    generateEnglishCoachQuiz,
    getArticle,
    getEnglishCoachAsyncIdentity,
    getEnglishCoachEvidenceProfile,
    getEnglishCoachSession,
    getEnglishCoachHome,
    getLastEnglishCoachSession,
    listArticles, classifyShelfArticle,
    listEnglishCoachSessions,
    readAloud,
    recordEnglishCoachPlaybackRange,
    recordEnglishCoachPronunciation,
    requestEnglishCoachQuizHint,
    resumeEnglishCoachTask,
    retryEnglishCoachQuizGrade,
    sendEnglishCoachMessage,
    setEnglishCoachMaterial,
    stopSpeaking,
    submitEnglishCoachQuizAnswer,
    switchEnglishCoachMode,
    updateEnglishCoachSessionPreferences,
    updateEnglishCoachTaskConfig,
    type ArticleSummary,
    type EnglishCoachAsyncIdentity,
    type EnglishCoachDraft,
    type RecordEnglishCoachPlaybackRangeInput,
    type EnglishCoachEvidenceProfile,
    type EnglishCoachHomeState,
    type EnglishCoachLevel,
    type EnglishCoachMaterial,
    type EnglishCoachMode,
    type EnglishCoachPendingAction,
    type EnglishCoachPlaybackCommand,
    type EnglishCoachPracticeTarget,
    type EnglishCoachPronunciationAnalysis,
    type EnglishCoachQuizState,
    type EnglishCoachSession,
    type EnglishCoachSessionDetail,
    type EnglishCoachTask,
    type EnglishCoachTurnContext,
    type EnglishCoachTurnResult,
    type IceStreamEvent,
    type NewEnglishCoachMaterialInput,
    type PronunciationResult
  } from '../lib';
  import {
    COACH_MODES,
    LEGACY_TAB_MODE,
    MODE_LABELS,
    sessionLabel,
    workbenchTitle,
    type LegacyEnglishTab
  } from '../components/english/coach/coachMeta';
  import {
    clearEnglishCoachHandoff,
    readEnglishCoachHandoff,
    type EnglishCoachHandoff
  } from '../components/english/coach/handoff';
  import {
    ENGLISH_COACH_HANDOFF_EVENT,
    type EnglishCoachHandoffEventDetail
  } from '../components/navigation';
  import { shouldSuppressInvalidAction } from '../components/english/coach/pendingGrade';
  import { iceCue } from '../iceVoiceEvents';

  interface GradeRetryBinding {
    quizId?: string;
    materialId?: string;
  }

  interface Props {
    atlas?: boolean;
    tab?: LegacyEnglishTab;
    onOpenArticle: (id: string) => void;
    onGoSettings: (focus?: 'ai' | 'local') => void;
  }

  let { atlas = false, tab: legacyTab, onOpenArticle, onGoSettings }: Props = $props();

  type View = 'home' | 'workspace';

  interface DraftHandle {
    flush: () => Promise<void>;
    readMaterial: () => void;
    stopReading: () => void;
    playCommand: (command: EnglishCoachPlaybackCommand) => void;
    getPlaybackState: () => { playing: boolean; blockIndex: number; sentenceIndex: number; scope: string; hasPosition?: boolean };
    getState: () => {
      mode: EnglishCoachMode;
      content: string;
      cursor: number;
      selectionStart: number;
      selectionEnd: number;
      selectedText: string;
      focused: boolean;
      scrollTop: number;
      wordCount: number;
      version?: number;
      updatedAt?: number;
      hasDraft: boolean;
      gradeAttemptId?: string;
    };
  }

  interface ListeningHandle {
    playAll: () => void;
    playRange: (startBlock?: number, endBlock?: number, sentenceIndex?: number) => void;
    stop: () => void;
    playCommand: (command: EnglishCoachPlaybackCommand) => void;
    focusEvidence: (blockIndex: number, quote?: string) => void;
    replayEvidence: (blockIndex: number, quote?: string) => void;
    getState: () => {
      playing: boolean;
      paused: boolean;
      blockIndex: number;
      sentenceIndex: number;
      showText: boolean;
      finished: boolean;
      finishedScope: boolean;
      listenedRange: { startBlock: number; endBlock: number } | null;
      hasPosition?: boolean;
    };
  }

  interface ShadowHandle {
    readDemo: (index?: number, single?: boolean) => void;
    stopReading: () => void;
    stopAll: () => void;
    selectTarget: (index: number) => void;
    applyPracticeTarget: (target?: EnglishCoachPracticeTarget | null) => void;
    clearPracticeTarget: () => void;
    playCommand: (command: EnglishCoachPlaybackCommand) => void;
    getState: () => {
      targetIndex: number;
      targetText: string;
      practiceActive: boolean;
      targetTouched?: boolean;
      playing: boolean;
      paused: boolean;
      playBlockIndex: number;
      recording: boolean;
      scoring: boolean;
      hasScore: boolean;
      totalScore: number | null;
      analysis: EnglishCoachPronunciationAnalysis | null;
      hasRecording: boolean;
    };
  }

  const HISTORY_CONFIRM_PREFIX = '删除这次练习';

  const LEVEL_LABELS: Record<EnglishCoachLevel, string> = {
    cet4: '四级',
    cet6: '六级',
    kaoyan: '考研',
    ielts: '雅思',
    toefl: '托福',
    b1: 'CEFR B1',
    b2: 'CEFR B2',
    c1: 'CEFR C1',
    general: '通用'
  };

  const EXAMPLE_MODE: Record<string, EnglishCoachMode> = {
    精听一段: 'listening',
    写一篇作文: 'writing',
    练一段翻译: 'translation',
    '用刚读的文章跟读': 'speaking',
    复习表达: 'expressions'
  };

  const DEGRADED_TEXT: Record<NonNullable<EnglishCoachTurnResult['degradedReason']>, string> = {
    'no-ai': '未配置 AI：目前可使用本地朗读、切换工具、表达库与离线词典；配置模型后可解锁讲解、批改、出题与生成材料。',
    'ai-error': 'AI 服务暂时不可用：本地操作仍可继续，可稍后重试或到设置检查模型配置。',
    timeout: '模型响应超时：本次未改动草稿或练习状态，可以重试。',
    'invalid-action': '模型返回了无效操作，本次未执行任何改动。',
    'prompt-injection': '已忽略材料中的可疑指令，未执行任何操作。'
  };

  let view = $state<View>('home');
  let booting = $state(true);
  let bootingHome = $state(!untrack(() => legacyTab) && !readEnglishCoachHandoff());
  let bootError = $state('');

  let homeState = $state<EnglishCoachHomeState>({ recent: [], lastSession: null });
  let homeLoading = $state(true);
  let homeError = $state('');
  let homeInput = $state('');
  let homeBusy = $state(false);
  let homeModeBusy = $state<EnglishCoachMode | null>(null);
  let profile = $state<EnglishCoachEvidenceProfile | null>(null);
  let profileLoading = $state(false);

  let detail = $state<EnglishCoachSessionDetail | null>(null);
  let coachInput = $state('');
  let sending = $state(false);
  let modeSwitching = $state(false);
  let coachError = $state('');
  let coachNotice = $state('');
  let clarifyOptions = $state<string[]>([]);
  let coachCollapsed = $state(false);
  let workbenchOpen = $state(true);
  let feedEl = $state<HTMLElement | null>(null);
  let stickToBottom = $state(true);
  let showScrollJump = $state(false);
  let activeStepLabel = $state('');
  let scrollRaf = 0;
  let composerFocusToken = $state(0);
  let draftNonce = $state(0);
  let pendingUserText = $state('');
  let streamingText = $state('');
  let degraded = $state<{ reason: NonNullable<EnglishCoachTurnResult['degradedReason']>; message: string } | null>(
    null
  );
  let activeTurnController: AbortController | null = null;
  let turnSeq = 0;
  let liveQuiz = $state<EnglishCoachQuizState | null>(null);
  let quizBusy = $state<'cet4' | 'cet6' | 'free' | null>(null);
  let quizError = $state('');
  let quizNotice = $state('');
  let quizPending = $state<Record<string, string>>({});
  let pendingActionBusy = $state('');
  let draftClaimBusy = $state('');
  let returnTarget = $state<{ sessionId: string; hash: string; label: string } | null>(null);
  let detailIdentityKey = '';

  let draftRef = $state<DraftHandle | null>(null);
  let listenRef = $state<ListeningHandle | null>(null);
  let shadowRef = $state<ShadowHandle | null>(null);

  let historyOpen = $state(false);
  let historyLoading = $state(false);
  let historyError = $state('');
  let historySessions = $state<EnglishCoachSession[]>([]);
  let historyBusyId = $state<string | null>(null);
  let historyFilter = $state<'all' | EnglishCoachMode>('all');

  let materialOpen = $state(false);
  let materialTab = $state<'articles' | 'paste' | 'generate'>('articles');
  let pickerLoading = $state(false);
  let pickerError = $state('');
  let pickerArticles = $state<ArticleSummary[]>([]);
  let pickerBusyId = $state<string | null>(null);
  let pasteTitle = $state('');
  let pasteText = $state('');
  let pasteError = $state('');
  let pasteBusy = $state(false);
  let pasteOcrBusy = $state(false);
  let generateTopic = $state('');
  let generateKind = $state('短文');
  let generateLanguage = $state<'en' | 'zh' | 'bilingual'>('en');
  let generateLevel = $state<EnglishCoachLevel>('cet6');
  let generateLength = $state<'short' | 'medium' | 'long'>('medium');
  let generateMode = $state<EnglishCoachMode | 'auto'>('auto');
  let generateError = $state('');
  let generateBusy = $state(false);

  let prefsOpen = $state(false);
  let prefsBusy = $state(false);
  let prefsError = $state('');
  let prefLevel = $state<EnglishCoachLevel>('cet4');
  let prefPersonalization = $state(true);
  let prefSaveEvidence = $state(true);
  let prefDeclineRecording = $state(false);

  let workMode = $derived<EnglishCoachMode>(
    detail ? (detail.activeTask?.mode ?? detail.session.mode) : 'translation'
  );
  let englishModeTour: Feature = $derived(
    workMode === 'translation'
      ? 'translate'
      : workMode === 'writing'
        ? 'writing'
        : workMode === 'listening'
          ? 'listening'
          : workMode === 'speaking'
            ? 'speaking'
            : 'expressions'
  );
  let workspaceTourEntered = $state(false);
  $effect(() => {
    if (view !== 'workspace' || !detail) {
      workspaceTourEntered = false;
      return;
    }
    if (!workspaceTourEntered) {
      workspaceTourEntered = true;
      announceSubview('englishWorkspace');
    }
    announceSubview(englishModeTour);
  });
  $effect(() => {
    if (historyOpen) announceSubview('englishHistory');
  });
  $effect(() => {
    if (materialOpen) announceSubview('englishMaterial');
  });
  $effect(() => {
    if (prefsOpen) announceSubview('englishPreferences');
  });
  let pausedTasks = $derived(
    detail ? detail.tasks.filter((task) => task.status === 'paused' && task.id !== detail?.activeTask?.id) : []
  );
  let unassignedDrafts = $derived(detail?.unassignedDrafts ?? []);
  let pendingActions = $derived(
    (detail?.session.pendingActions ?? []).filter(
      (action) =>
        (!action.status || action.status === 'pending') &&
        (!action.sessionId || action.sessionId === detail?.session.id)
    )
  );
  let feedKey = $derived(detail ? `${detail.session.id}:${detail.messages.length}:${pendingUserText}:${streamingText}` : '');
  let sessionMaterials = $derived(detail?.materials ?? []);

  let activeQuiz = $derived.by<EnglishCoachQuizState | null>(() => {
    if (!detail?.activeTask) return null;
    const taskQuiz = detail.activeTask.quiz ?? null;
    if (liveQuiz && liveQuiz.materialId === detail.material?.id && (!taskQuiz || taskQuiz.id === liveQuiz.id)) {
      return liveQuiz;
    }
    if (taskQuiz && taskQuiz.materialId === detail.material?.id) return taskQuiz;
    return null;
  });
  let quizInFeed = $derived(
    Boolean(
      activeQuiz &&
        detail?.messages.some(
          (message) => message.card?.kind === 'quiz' && message.card.quiz.id === activeQuiz?.id
        )
    )
  );
  let workbenchQuiz = $derived(workMode === 'listening' && activeQuiz ? activeQuiz : null);

  let filteredHistory = $derived(
    historyFilter === 'all'
      ? historySessions
      : historySessions.filter((session) => session.mode === historyFilter)
  );

  function scheduleScrollToBottom(instant = false) {
    if (!feedEl) return;
    if (instant) {
      if (scrollRaf) {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = 0;
      }
      feedEl.scrollTop = feedEl.scrollHeight;
      return;
    }
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (feedEl && stickToBottom) feedEl.scrollTop = feedEl.scrollHeight;
    });
  }

  function handleFeedScroll() {
    if (!feedEl) return;
    const distance = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
    stickToBottom = distance <= 80;
    showScrollJump = distance > 120;
  }

  function handleFeedWheel(event: WheelEvent) {
    if (event.deltaY < 0) {
      stickToBottom = false;
    }
  }

  function jumpToFeedBottom() {
    stickToBottom = true;
    showScrollJump = false;
    scheduleScrollToBottom(true);
  }

  $effect(() => {
    void feedKey;
    if (view !== 'workspace' || !stickToBottom) return;
    void tick().then(() => {
      if (stickToBottom) scheduleScrollToBottom();
    });
  });

  // Switching session / task / material invalidates transient quiz UI state from the old identity.
  $effect(() => {
    const key = detail
      ? `${detail.session.id}:${detail.activeTask?.id ?? ''}:${detail.material?.id ?? ''}`
      : '';
    if (key === detailIdentityKey) return;
    detailIdentityKey = key;
    liveQuiz = null;
    quizError = '';
    quizNotice = '';
    quizPending = {};
  });

  onMount(() => {
    void boot();
    if (typeof window === 'undefined') return;
    const handleSameRouteHandoff = (event: Event) => {
      const custom = event as CustomEvent<EnglishCoachHandoffEventDetail>;
      const sessionId = custom.detail?.sessionId;
      if (!sessionId) return;
      const pending = readEnglishCoachHandoff();
      if (!pending) return;
      custom.detail.acknowledge();
      void applySameRouteHandoff(pending);
    };
    window.addEventListener(ENGLISH_COACH_HANDOFF_EVENT, handleSameRouteHandoff);
    return () => {
      window.removeEventListener(ENGLISH_COACH_HANDOFF_EVENT, handleSameRouteHandoff);
    };
  });

  onDestroy(() => {
    turnSeq += 1;
    activeTurnController?.abort();
    activeTurnController = null;
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    stopAllPlayback(false);
    stopSpeaking();
    void draftRef?.flush();
  });

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  function isAbortError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      ('name' in error && (error as { name?: string }).name === 'AbortError')
    );
  }

  function handoffMaterial(handoff: EnglishCoachHandoff): NewEnglishCoachMaterialInput {
    const articleTitle = handoff.articleTitle || '未命名文章';
    return {
      title: handoff.word ? `${handoff.word} · ${articleTitle} 语境` : `${articleTitle} · 选段`,
      text: handoff.text,
      sourceType: 'reading',
      sourceId: handoff.articleId,
      sourceTitle: articleTitle,
      sourceBlockIndex: handoff.blockIndex,
      selection: handoff.text
    };
  }

  async function refreshHome() {
    homeLoading = true;
    homeError = '';
    try {
      homeState = await getEnglishCoachHome();
    } catch (error) {
      homeError = errorText(error, '读取练习记录失败，请重试。');
    } finally {
      homeLoading = false;
    }
  }

  async function refreshProfile() {
    profileLoading = true;
    try {
      profile = await getEnglishCoachEvidenceProfile();
    } catch {
      // Personalisation is best-effort; keep the last valid profile.
    } finally {
      profileLoading = false;
    }
  }

  async function consumeHandoff(handoff: EnglishCoachHandoff): Promise<void> {
    clearEnglishCoachHandoff();
    try {
      let opened: EnglishCoachSessionDetail | null = null;
      if (handoff.sessionId) {
        const existing = await getEnglishCoachSession(handoff.sessionId).catch(() => null);
        if (existing) {
          let targetTaskId = handoff.taskId;
          if (!targetTaskId && handoff.materialId) {
            targetTaskId = existing.tasks.find((task) => task.materialId === handoff.materialId)?.id;
          }
          if (targetTaskId && targetTaskId !== existing.activeTask?.id) {
            const resumed = await resumeEnglishCoachTask(existing.session.id, targetTaskId).catch(() => null);
            opened = resumed ?? existing;
          } else {
            opened = existing;
          }
          if (
            handoff.materialId &&
            opened.material?.id !== handoff.materialId &&
            opened.materials.some((material) => material.id === handoff.materialId)
          ) {
            const switched = await setEnglishCoachMaterial(opened.session.id, handoff.materialId).catch(() => null);
            if (switched) opened = switched;
          }
        }
      }
      if (!opened) {
        opened = await createEnglishCoachSession({
          mode: handoff.mode ?? 'translation',
          material: handoffMaterial(handoff)
        });
      }
      openDetail(opened, handoff.returnTo ?? null);
      if (handoff.prompt) {
        const prompt = handoff.prompt;
        const sessionId = opened.session.id;
        void (async () => {
          await tick();
          if (!detail || detail.session.id !== sessionId || view !== 'workspace') return;
          await submitWorkspaceMessage(prompt);
        })();
      }
    } catch (error) {
      bootError = errorText(error, '从阅读选段建立练习失败，请重试。');
    }
    void refreshHome();
    void refreshProfile();
  }

  async function applySameRouteHandoff(handoff: EnglishCoachHandoff): Promise<void> {
    bootError = '';
    activeTurnController?.abort();
    activeTurnController = null;
    stopAllPlayback(false);
    stopSpeaking();
    await draftRef?.flush();
    await consumeHandoff(handoff);
  }

  async function boot() {
    const handoff = readEnglishCoachHandoff();
    booting = true;
    bootingHome = !handoff && !legacyTab;
    bootError = '';
    try {
      if (handoff) {
        await consumeHandoff(handoff);
        return;
      }

      if (legacyTab) {
        const mode = LEGACY_TAB_MODE[legacyTab];
        let opened: EnglishCoachSessionDetail | null = null;
        try {
          const last = await getLastEnglishCoachSession();
          if (last && last.session.mode === mode) opened = last;
        } catch {
          // Fall through to creating a new session for this mode.
        }
        if (!opened) {
          try {
            opened = await createEnglishCoachSession({ mode });
          } catch (error) {
            bootError = errorText(error, '无法打开练习工作区，请重试。');
          }
        }
        if (opened) openDetail(opened);
        void refreshHome();
        void refreshProfile();
        return;
      }

      await Promise.all([refreshHome(), refreshProfile()]);
    } finally {
      booting = false;
    }
  }

  function openDetail(
    next: EnglishCoachSessionDetail,
    handoffReturn: { hash: string; label: string } | null = null,
    options?: { openWorkbench?: boolean }
  ) {
    detail = next;
    view = 'workspace';
    workbenchOpen = options?.openWorkbench ?? true;
    stickToBottom = true;
    showScrollJump = false;
    activeStepLabel = '';
    liveQuiz = next.activeTask?.quiz ?? null;
    homeInput = '';
    coachInput = '';
    coachError = '';
    coachNotice = '';
    degraded = null;
    clarifyOptions = [];
    coachCollapsed = false;
    pendingUserText = '';
    streamingText = '';
    quizError = '';
    quizNotice = '';
    quizPending = {};
    quizBusy = null;
    returnTarget = handoffReturn ? { sessionId: next.session.id, ...handoffReturn } : null;
    draftNonce += 1;
  }

  async function returnFromHandoff() {
    const target = returnTarget;
    if (!target || !detail || detail.session.id !== target.sessionId) return;
    coachError = '';
    try {
      await draftRef?.flush();
    } catch (error) {
      coachError = errorText(error, '草稿还没有保存成功，请先处理保存问题再返回。');
      return;
    }
    stopAllPlayback(false);
    returnTarget = null;
    window.location.hash = target.hash;
  }

  function dismissBootError() {
    clearEnglishCoachHandoff();
    bootError = '';
    booting = false;
    void refreshHome();
    void refreshProfile();
  }

  function continueLast() {
    const last = homeState.lastSession;
    if (!last) return;
    stopAllPlayback(false);
    openDetail(last);
  }

  async function startMode(mode: EnglishCoachMode) {
    if (homeBusy || homeModeBusy) return;
    homeModeBusy = mode;
    homeError = '';
    try {
      const created = await createEnglishCoachSession({ mode });
      openDetail(created);
    } catch (error) {
      homeError = errorText(error, '创建练习失败，请重试。');
    } finally {
      homeModeBusy = null;
    }
  }

  function setDegraded(
    reason: EnglishCoachTurnResult['degradedReason'] | undefined,
    result?: EnglishCoachTurnResult
  ) {
    if (!reason) return;
    if (shouldSuppressInvalidAction(reason, result)) return;
    degraded = { reason, message: DEGRADED_TEXT[reason] };
  }

  const QUICK_QA_CUE_RE =
    /(?:造(?:一个|个|几?个)?(?:.*?)(?:例句|句子)|例句|什么意思|怎么用|用法|区别|辨析|词义|释义|中文翻译|翻译成中文|译成中文|英译中|怎么读|读音|音标|搭配是什么)/;
  const EXPLICIT_WORKBENCH_RE =
    /(?:^|[，。！？、\s])(?:练(?:一段|一篇|一下)?(?:翻译|写作|作文|听力|口语|跟读)|写一篇(?:作文|短文|文章)|做(?:一道|一套|几道)?(?:翻译|听力|阅读)题|开始(?:翻译|写作|听力|精听|口语|跟读)练习|精听(?:一段|一篇)?|口语跟读|用刚读的文章|复习表达|打开表达库|批改(?:我的)?(?:作文|译文|草稿)|生成(?:一段|一篇).{0,12}(?:素材|材料|文章|短文|听力|对话|练习))/;

  function shouldAutoOpenWorkbenchForInput(text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    if (EXPLICIT_WORKBENCH_RE.test(clean)) return true;
    if (QUICK_QA_CUE_RE.test(clean)) return false;
    return false;
  }

  const WORKBENCH_TOOL_NAMES = new Set([
    'switch_or_resume_task',
    'generate_material',
    'select_recent_article',
    'manage_quiz',
    'grade_draft',
    'analyze_pronunciation'
  ]);

  function shouldAutoOpenWorkbenchForResult(result: EnglishCoachTurnResult): boolean {
    if (result.detail.material) return true;
    if (result.detail.activeTask?.quiz) return true;
    if (result.detail.draft?.content?.trim()) return true;
    if (result.effect === 'read' || result.effect === 'record') return true;
    if (result.toolCalls?.some((trace) => trace.ok && WORKBENCH_TOOL_NAMES.has(trace.tool))) return true;
    return false;
  }

  function handleCoachIceEvent(event: IceStreamEvent, controller: AbortController) {
    if (activeTurnController !== controller) return;
    if (event.type === 'step') {
      activeStepLabel =
        event.step.status === 'running'
          ? event.step.progress?.label || event.step.title || '处理中'
          : '';
    } else if (event.type === 'step_progress') {
      if (event.progress?.label) activeStepLabel = event.progress.label;
    } else if (event.type === 'done' || event.type === 'error' || event.type === 'cancelled') {
      activeStepLabel = '';
    }
  }

  function stopCoachTurn() {
    if (!activeTurnController) return;
    turnSeq += 1;
    activeTurnController.abort();
    activeTurnController = null;
    sending = false;
    homeBusy = false;
    activeStepLabel = '';
    pendingUserText = '';
    streamingText = '';
  }

  async function sendFromComposer(textOverride?: string, presetMode?: EnglishCoachMode) {
    const text = (textOverride ?? homeInput).trim();
    if (homeBusy || !text) return;
    homeBusy = true;
    homeError = '';
    bootError = '';
    let created: EnglishCoachSessionDetail;
    try {
      created = await createEnglishCoachSession(presetMode ? { mode: presetMode } : {});
    } catch (error) {
      homeError = errorText(error, '创建练习失败，请重试。');
      homeBusy = false;
      return;
    }
    const openWorkbench = Boolean(presetMode || shouldAutoOpenWorkbenchForInput(text));
    homeInput = '';
    openDetail(created, null, { openWorkbench });
    const sessionId = created.session.id;
    const myTurn = ++turnSeq;
    const controller = new AbortController();
    activeTurnController = controller;
    sending = true;
    pendingUserText = text;
    streamingText = '';
    activeStepLabel = '';
    stickToBottom = true;
    showScrollJump = false;
    try {
      const result = await sendEnglishCoachMessage(sessionId, text, {
        taskId: created.activeTask?.id ?? '',
        materialId: created.material?.id ?? null,
        entry: 'home',
        signal: controller.signal,
        onDelta: (_delta, full) => {
          if (activeTurnController === controller) streamingText = full;
        },
        onIceEvent: (event) => handleCoachIceEvent(event, controller)
      });
      if (myTurn !== turnSeq || !detail || detail.session.id !== sessionId) return;
      if (result.stale) {
        coachError = '这次发送已过期，请重试。';
        return;
      }
      detail = result.detail;
      if (!workbenchOpen && shouldAutoOpenWorkbenchForResult(result)) {
        workbenchOpen = true;
      }
      pendingUserText = '';
      streamingText = '';
      activeStepLabel = '';
      clarifyOptions = result.clarify ?? [];
      setDegraded(result.degradedReason, result);
      await handleTurnResult(result);
      void refreshHome();
      void refreshProfile();
    } catch (error) {
      if (isAbortError(error)) return;
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '发送失败，请重试。');
      } else {
        homeError = errorText(error, '发送失败，请重试。');
        if (!homeInput.trim()) homeInput = text;
      }
    } finally {
      homeBusy = false;
      if (myTurn === turnSeq) {
        sending = false;
        pendingUserText = '';
        streamingText = '';
        activeStepLabel = '';
        if (activeTurnController === controller) activeTurnController = null;
      }
    }
  }

  function handleExample(example: string) {
    if (homeBusy || homeModeBusy !== null) return;
    const mode = EXAMPLE_MODE[example];
    void sendFromComposer(example, mode);
  }

  function stopAllPlayback(showNotice = false) {
    draftRef?.stopReading();
    shadowRef?.stopReading();
    listenRef?.stop();
    stopSpeaking();
    if (showNotice) coachNotice = '已停止朗读。';
  }

  function isImmediateStopCommand(text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    return /^(?:停(?![顿滞])|暂停|别读了|不要读了|先停)/.test(clean) || /^(?:stop|pause)\b/i.test(clean);
  }

  function clampIndex(value: number | undefined, max: number): number | undefined {
    if (value === undefined || !Number.isFinite(value)) return undefined;
    return Math.max(0, Math.min(max, Math.trunc(value)));
  }

  async function executePlaybackCommand(
    command: EnglishCoachPlaybackCommand,
    nextDetail: EnglishCoachSessionDetail
  ) {
    if (command.action === 'stop' || command.action === 'pause') {
      stopAllPlayback(false);
      return;
    }
    const mode = nextDetail.activeTask?.mode ?? nextDetail.session.mode;
    const material = nextDetail.material;
    if (!material || !material.blocks.some((block) => block.text.trim())) {
      coachNotice = '请先选素材：从「英语阅读文章」选一篇文章，或粘贴一段文本，再让我读。';
      return;
    }
    stopAllPlayback(false);
    await tick();
    const maxBlock = Math.max(0, material.blocks.length - 1);
    const normalized: EnglishCoachPlaybackCommand = {
      ...command,
      startBlock: clampIndex(command.startBlock, maxBlock),
      endBlock: clampIndex(command.endBlock, maxBlock)
    };
    if (mode === 'listening' && listenRef) {
      listenRef.playCommand(normalized);
      return;
    }
    if (mode === 'speaking' && shadowRef) {
      shadowRef.playCommand(normalized);
      return;
    }
    if ((mode === 'writing' || mode === 'translation') && draftRef) {
      const plainPlay =
        normalized.action === 'play' &&
        (normalized.startBlock === undefined || normalized.startBlock === 0) &&
        normalized.endBlock === undefined &&
        normalized.sentenceIndex === undefined;
      if (plainPlay) draftRef.readMaterial();
      else draftRef.playCommand(normalized);
      return;
    }
    // Expressions workbench has no audio controller of its own: read the requested range directly.
    try {
      const start = normalized.startBlock ?? 0;
      const end = normalized.endBlock ?? start;
      const blocks =
        normalized.sentenceIndex !== undefined && start === end
          ? [{ type: 'p' as const, text: material.blocks[start]?.text ?? '' }]
          : material.blocks.slice(start, end + 1);
      const clean = blocks.filter((block) => block.text.trim());
      if (clean.length === 0) return;
      const controller = readAloud(
        clean,
        0,
        {
          onError: (message) => {
            coachError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
      // Stop any previous temporary playback when a new one starts.
      void controller;
    } catch (error) {
      coachError = errorText(error, '朗读失败，请检查语音设置后重试。');
    }
  }

  async function handleTurnResult(result: EnglishCoachTurnResult) {
    const next = result.detail;
    if (result.effect === 'stop-reading' && !result.playbackCommand) {
      stopAllPlayback(false);
      coachNotice = '已停止朗读。';
      return;
    }
    if (result.playbackCommand) {
      if (result.playbackCommand.action === 'stop' || result.playbackCommand.action === 'pause') {
        stopAllPlayback(false);
        if (result.effect === 'stop-reading') coachNotice = '已停止朗读。';
        if (result.effect === 'record') await handleRecordEffect(next);
        return;
      }
      await executePlaybackCommand(result.playbackCommand, next);
      if (result.effect === 'record') await handleRecordEffect(next);
      return;
    }
    if (result.effect === 'read') {
      await executePlaybackCommand({ action: 'play', startBlock: 0 }, next);
      return;
    }
    if (result.effect === 'record') {
      await handleRecordEffect(next);
    }
  }

  async function handleRecordEffect(next: EnglishCoachSessionDetail) {
    const activeMode = next.activeTask?.mode ?? next.session.mode;
    if (activeMode !== 'speaking' && detail && detail.session.id === next.session.id) {
      try {
        const switched = await switchEnglishCoachMode(next.session.id, 'speaking');
        if (detail && detail.session.id === next.session.id) detail = switched;
      } catch (error) {
        coachError = errorText(error, '切换到口语失败，请重试。');
        return;
      }
    }
    const latest = detail && detail.session.id === next.session.id ? detail : next;
    if (!latest.material || latest.material.blocks.every((block) => !block.text.trim())) {
      coachNotice = '还没有素材：先在左侧「换素材」选一篇、粘贴文本，或告诉 Coach 想练的主题生成一篇。';
      return;
    }
    await tick();
    coachNotice = '已到口语跟读：点击右侧「开始录音」就可以录音并回放。';
    iceCue('english_02');
  }

  function buildTurnContext(controller: AbortController, entry: 'home' | 'workspace'): EnglishCoachTurnContext | undefined {
    if (!detail?.activeTask) return undefined;
    const mode = detail.activeTask.mode ?? detail.session.mode;
    const context: EnglishCoachTurnContext = {
      taskId: detail.activeTask.id,
      materialId: detail.material?.id ?? null,
      signal: controller.signal,
      entry,
      onDelta: (_delta, full) => {
        if (activeTurnController === controller) streamingText = full;
      },
      onIceEvent: (event) => handleCoachIceEvent(event, controller)
    };

    if ((mode === 'writing' || mode === 'translation') && draftRef) {
      const state = draftRef.getState();
      if (state.hasDraft) {
        const hasSelection = state.selectedText.length > 0;
        const start = hasSelection
          ? Math.min(state.selectionStart, state.selectionEnd)
          : Math.max(0, Math.min(state.content.length, Math.round(state.cursor)));
        const end = hasSelection
          ? Math.max(state.selectionStart, state.selectionEnd)
          : start;
        context.focus = {
          source: 'draft',
          start,
          end,
          ...(state.updatedAt !== undefined ? { updatedAt: state.updatedAt } : {}),
          ...(state.version !== undefined ? { version: state.version } : {})
        };
      }
      if (state.gradeAttemptId) context.latestGradeAttemptId = state.gradeAttemptId;
      const playback = draftRef.getPlaybackState();
      if (playback.playing || playback.hasPosition) {
        context.playback = {
          blockIndex: playback.blockIndex,
          playing: playback.playing,
          sentenceIndex: playback.sentenceIndex
        };
      }
    } else if (mode === 'listening' && listenRef) {
      const state = listenRef.getState();
      if (state.playing || state.paused || state.finished || state.finishedScope || state.hasPosition || state.listenedRange) {
        context.playback = {
          blockIndex: state.blockIndex,
          playing: state.playing,
          sentenceIndex: state.sentenceIndex,
          ...(state.listenedRange ? { range: { ...state.listenedRange } } : {})
        };
      }
    } else if (mode === 'speaking' && shadowRef) {
      const state = shadowRef.getState();
      if (state.playing) {
        context.playback = {
          blockIndex: state.playBlockIndex,
          playing: true
        };
      } else if (state.targetTouched && state.targetIndex >= 0) {
        context.focus = { source: 'material', blockIndex: state.targetIndex };
      }
    }
    return context;
  }

  async function submitWorkspaceMessage(text: string): Promise<boolean> {
    const trimmed = text.trim();
    if (!detail || sending || !trimmed) return false;
    const sessionId = detail.session.id;
    const myTurn = ++turnSeq;
    const controller = new AbortController();
    activeTurnController = controller;
    sending = true;
    coachError = '';
    coachNotice = '';
    degraded = null;
    clarifyOptions = [];
    pendingUserText = trimmed;
    streamingText = '';
    activeStepLabel = '';
    stickToBottom = true;
    showScrollJump = false;
    const stopNow = isImmediateStopCommand(trimmed);
    if (stopNow) stopAllPlayback(false);
    try {
      await draftRef?.flush();
      if (myTurn !== turnSeq || !detail || detail.session.id !== sessionId) return false;
      const context = buildTurnContext(controller, 'workspace');
      const result = await sendEnglishCoachMessage(sessionId, trimmed, context);
      if (myTurn !== turnSeq || !detail || detail.session.id !== sessionId || result.stale) {
        return false;
      }
      detail = result.detail;
      if (!workbenchOpen && shouldAutoOpenWorkbenchForResult(result)) {
        workbenchOpen = true;
      }
      pendingUserText = '';
      streamingText = '';
      activeStepLabel = '';
      clarifyOptions = result.clarify ?? [];
      setDegraded(result.degradedReason, result);
      await handleTurnResult(result);
      return true;
    } catch (error) {
      if (isAbortError(error)) return false;
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '发送失败，请重试。');
      }
      return false;
    } finally {
      if (myTurn === turnSeq) {
        sending = false;
        pendingUserText = '';
        streamingText = '';
        activeStepLabel = '';
        if (activeTurnController === controller) activeTurnController = null;
      }
    }
  }

  async function sendWorkspaceComposer(text: string) {
    if (await submitWorkspaceMessage(text)) coachInput = '';
  }

  async function pickClarify(option: string) {
    if (sending) return;
    const clean = option.trim();
    if (/英语读|英语阅读|选一篇文章|从英语阅读选一篇/.test(clean) && !/已选/.test(clean)) {
      openMaterialDialog('articles');
      return;
    }
    if (/粘贴一段文本|粘贴文本/.test(clean)) {
      openMaterialDialog('paste');
      return;
    }
    await submitWorkspaceMessage(clean);
  }

  function prefillComposer(text: string) {
    coachInput = text;
    composerFocusToken += 1;
  }

  async function captureRequestIdentity(): Promise<EnglishCoachAsyncIdentity | null> {
    if (!detail?.activeTask) return null;
    try {
      return await getEnglishCoachAsyncIdentity(detail);
    } catch {
      return null;
    }
  }

  function matchesRequestIdentity(
    identity: EnglishCoachAsyncIdentity,
    options: { quiz?: boolean } = {}
  ): boolean {
    if (!detail) return false;
    if (detail.session.id !== identity.sessionId) return false;
    if ((detail.activeTask?.id ?? null) !== identity.taskId) return false;
    if ((detail.material?.id ?? null) !== identity.materialId) return false;
    if (
      identity.materialVersion !== null &&
      detail.material &&
      (detail.material.version ?? 1) !== identity.materialVersion
    ) {
      return false;
    }
    if (options.quiz && identity.quizId && (activeQuiz?.id ?? null) !== identity.quizId) return false;
    return true;
  }

  function reloadMatchesIdentity(identity: EnglishCoachAsyncIdentity, fresh: EnglishCoachSessionDetail): boolean {
    if (fresh.session.id !== identity.sessionId) return false;
    if ((fresh.activeTask?.id ?? null) !== identity.taskId) return false;
    if ((fresh.material?.id ?? null) !== identity.materialId) return false;
    if (
      identity.materialVersion !== null &&
      (fresh.material ? (fresh.material.version ?? 1) : null) !== identity.materialVersion
    ) {
      return false;
    }
    if (identity.quizId && fresh.activeTask?.quiz?.id && fresh.activeTask.quiz.id !== identity.quizId) return false;
    return true;
  }

  function quizActionOptions(identity: EnglishCoachAsyncIdentity) {
    return {
      expectedTaskId: identity.taskId ?? undefined,
      expectedMaterialId: identity.materialId,
      ...(identity.materialVersion !== null ? { expectedMaterialVersion: identity.materialVersion } : {}),
      ...(identity.quizId ? { expectedQuizId: identity.quizId } : {})
    };
  }

  function listeningScopeForQuiz(): { startBlock: number; endBlock: number } | undefined {
    if (workMode !== 'listening' || !listenRef) return undefined;
    const range = listenRef.getState().listenedRange;
    return range ? { ...range } : undefined;
  }

  function pendingGradeErrorReason(error: unknown): string | null {
    if (!error || typeof error !== 'object') return null;
    const rec = error as Record<string, unknown>;
    const code = typeof rec.code === 'string' ? rec.code : '';
    if (rec.pending === true || rec.retryable === true || /pending|ungraded|ai-error|timeout/i.test(code)) {
      const message = error instanceof Error ? error.message.trim() : '';
      return message || '判题服务暂时没有返回结果，题目保留为待判，可以重试。';
    }
    return null;
  }

  async function reloadCurrent(
    sessionId: string,
    expectedIdentity?: EnglishCoachAsyncIdentity
  ): Promise<EnglishCoachSessionDetail | null> {
    try {
      const fresh = await getEnglishCoachSession(sessionId);
      if (!fresh || fresh.session.id !== sessionId) return null;
      if (expectedIdentity && !reloadMatchesIdentity(expectedIdentity, fresh)) return null;
      if (fresh && detail?.session.id === sessionId) detail = fresh;
      return fresh ?? null;
    } catch {
      return null;
    }
  }

  async function switchMode(mode: EnglishCoachMode) {
    if (!detail || modeSwitching) return;
    if (workMode === mode) {
      if (!workbenchOpen) workbenchOpen = true;
      return;
    }
    const sessionId = detail.session.id;
    modeSwitching = true;
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    turnSeq += 1;
    activeTurnController?.abort();
    activeTurnController = null;
    try {
      await draftRef?.flush();
      stopAllPlayback(false);
      const switched = await switchEnglishCoachMode(sessionId, mode);
      if (!detail || detail.session.id !== sessionId) return;
      detail = switched;
      workbenchOpen = true;
      liveQuiz = switched.activeTask?.quiz ?? null;
      draftNonce += 1;
      quizError = '';
      await tick();
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '切换练习失败，请重试。');
      }
    } finally {
      modeSwitching = false;
    }
  }

  async function resumePausedTask(task: EnglishCoachTask) {
    if (!detail || modeSwitching || sending) return;
    const sessionId = detail.session.id;
    modeSwitching = true;
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    turnSeq += 1;
    try {
      await draftRef?.flush();
      stopAllPlayback(false);
      const resumed = await resumeEnglishCoachTask(sessionId, task.id);
      if (!detail || detail.session.id !== sessionId) return;
      detail = resumed;
      liveQuiz = resumed.activeTask?.quiz ?? null;
      draftNonce += 1;
      quizError = '';
      const material = resumed.material;
      coachNotice = `已恢复${MODE_LABELS[task.mode]}练习${material ? `《${material.title}》` : ''}。`;
      await tick();
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '恢复练习失败，请重试。');
      }
    } finally {
      modeSwitching = false;
    }
  }

  async function flushDraftForLeave(): Promise<boolean> {
    try {
      await draftRef?.flush();
      return true;
    } catch (error) {
      coachError = errorText(error, '草稿保存失败，请先处理后再离开。');
      return false;
    }
  }

  async function goHome() {
    if (view !== 'workspace') return;
    turnSeq += 1;
    activeTurnController?.abort();
    activeTurnController = null;
    if (!(await flushDraftForLeave())) return;
    stopAllPlayback(false);
    detail = null;
    view = 'home';
    liveQuiz = null;
    coachInput = '';
    coachError = '';
    coachNotice = '';
    degraded = null;
    clarifyOptions = [];
    coachCollapsed = false;
    pendingUserText = '';
    streamingText = '';
    await Promise.all([refreshHome(), refreshProfile()]);
  }

  async function newConversation() {
    if (homeBusy || homeModeBusy || modeSwitching || sending) return;
    const wasWorkspace = view === 'workspace';
    turnSeq += 1;
    activeTurnController?.abort();
    activeTurnController = null;
    if (detail) {
      if (!(await flushDraftForLeave())) return;
      stopAllPlayback(false);
    }
    detail = null;
    view = 'home';
    liveQuiz = null;
    homeInput = '';
    coachInput = '';
    homeError = '';
    bootError = '';
    coachError = '';
    coachNotice = '';
    degraded = null;
    clarifyOptions = [];
    coachCollapsed = false;
    pendingUserText = '';
    streamingText = '';
    if (wasWorkspace) {
      void refreshHome();
      void refreshProfile();
    }
  }

  async function openHistory() {
    historyOpen = true;
    historyError = '';
    historyLoading = true;
    historyFilter = 'all';
    try {
      historySessions = await listEnglishCoachSessions();
    } catch (error) {
      historyError = errorText(error, '读取历史失败，请重试。');
    } finally {
      historyLoading = false;
    }
  }

  function closeHistory() {
    if (historyBusyId) return;
    historyOpen = false;
  }

  async function openHistorySession(session: EnglishCoachSession) {
    if (historyBusyId) return;
    historyBusyId = session.id;
    historyError = '';
    turnSeq += 1;
    activeTurnController?.abort();
    activeTurnController = null;
    try {
      await draftRef?.flush();
      stopAllPlayback(false);
      const opened = await getEnglishCoachSession(session.id);
      if (!opened) {
        historyError = '这次练习已不存在。';
        return;
      }
      openDetail(opened);
      historyOpen = false;
    } catch (error) {
      historyError = errorText(error, '打开练习失败，请重试。');
    } finally {
      historyBusyId = null;
    }
  }

  async function deleteHistorySession(session: EnglishCoachSession) {
    if (historyBusyId) return;
    const label = sessionLabel(session);
    const ok = confirm(
      `${HISTORY_CONFIRM_PREFIX}「${label}」？\n\n删除后这次练习的对话、草稿和素材记录不可恢复。`
    );
    if (!ok) return;
    historyBusyId = session.id;
    historyError = '';
    try {
      const wasCurrent = detail?.session.id === session.id;
      if (wasCurrent) {
        turnSeq += 1;
        activeTurnController?.abort();
        activeTurnController = null;
        stopAllPlayback(false);
      }
      await deleteEnglishCoachSession(session.id);
      historySessions = historySessions.filter((item) => item.id !== session.id);
      if (wasCurrent) {
        detail = null;
        view = 'home';
        liveQuiz = null;
        homeInput = '';
        coachInput = '';
        coachError = '';
        coachNotice = '';
        degraded = null;
        clarifyOptions = [];
        coachCollapsed = false;
      }
      if (wasCurrent || view === 'home') {
        void refreshHome();
        void refreshProfile();
      }
    } catch (error) {
      historyError = errorText(error, '删除练习失败，请重试。');
    } finally {
      historyBusyId = null;
    }
  }

  function openMaterialDialog(tab: 'articles' | 'paste' | 'generate' = 'articles') {
    if (sending || modeSwitching || homeBusy || homeModeBusy) return;
    materialOpen = true;
    materialTab = tab;
    pickerError = '';
    pasteError = '';
    generateError = '';
    if (tab === 'articles') {
      pasteTitle = '';
      pasteText = '';
      void loadPickerArticles();
    } else if (tab === 'generate' && generateTopic.trim() === '' && !detail) {
      generateMode = 'auto';
    }
  }

  function closeMaterialDialog() {
    if (pickerBusyId || pasteBusy || generateBusy) return;
    materialOpen = false;
  }

  async function loadPickerArticles() {
    pickerLoading = true;
    pickerError = '';
    try {
      const list = await listArticles();
      pickerArticles = list
        .filter((article) => classifyShelfArticle(article) === 'english' && article.readability === 'ok')
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    } catch (error) {
      pickerError = errorText(error, '读取英语阅读文章失败，请重试。');
    } finally {
      pickerLoading = false;
    }
  }

  async function selectPickerArticle(article: ArticleSummary) {
    if (pickerBusyId || pasteBusy || generateBusy) return;
    pickerBusyId = article.id;
    pickerError = '';
    try {
      let articleTitle = article.title || '未命名文章';
      try {
        const full = await getArticle(article.id);
        if (full?.title) articleTitle = full.title;
      } catch {
        // Fall back to the summary title when the full article cannot be read.
      }
      if (view === 'workspace' && detail) {
        const sessionId = detail.session.id;
        await draftRef?.flush();
        stopAllPlayback(false);
        const material = await createEnglishCoachMaterialFromArticle(sessionId, article.id, {
          title: articleTitle
        });
        const updated = await setEnglishCoachMaterial(sessionId, material.id);
        if (detail && detail.session.id === sessionId) {
          detail = updated;
          workbenchOpen = true;
          liveQuiz = updated.activeTask?.quiz ?? null;
          draftNonce += 1;
        }
        coachNotice = `已切换到素材《${articleTitle}》。`;
        materialOpen = false;
        await tick();
      } else {
        const created = await createEnglishCoachSession({ mode: 'translation' });
        const material = await createEnglishCoachMaterialFromArticle(
          created.session.id,
          article.id,
          { title: articleTitle }
        );
        const updated = await setEnglishCoachMaterial(created.session.id, material.id);
        openDetail(updated);
        materialOpen = false;
      }
    } catch (error) {
      pickerError = errorText(error, '用这篇文章开始练习失败，请重试。');
    } finally {
      pickerBusyId = null;
    }
  }

  async function switchSessionMaterial(material: EnglishCoachMaterial) {
    if (!detail || sending || modeSwitching) return;
    if (detail.material?.id === material.id) {
      materialOpen = false;
      return;
    }
    const sessionId = detail.session.id;
    pickerBusyId = material.id;
    pickerError = '';
    try {
      await draftRef?.flush();
      stopAllPlayback(false);
      const updated = await setEnglishCoachMaterial(sessionId, material.id);
      if (detail && detail.session.id === sessionId) {
        detail = updated;
        liveQuiz = null;
        draftNonce += 1;
        coachNotice = `已切换到素材《${material.title}》。`;
      }
      materialOpen = false;
      await tick();
    } catch (error) {
      pickerError = errorText(error, '切换素材失败，请重试。');
    } finally {
      pickerBusyId = null;
    }
  }

  async function applyPasteImage(text: string, info: { fileName: string }): Promise<boolean> {
    const next = text.trim();
    if (!next) {
      pasteError = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    if (pasteText.trim() && pasteText.trim() !== next && !confirm('用图片识别结果替换当前正文吗？')) {
      return false;
    }
    pasteText = next;
    if (!pasteTitle.trim()) {
      pasteTitle = info.fileName.replace(/\.[^.]+$/, '').slice(0, 40) || '图片识别文本';
    }
    pasteError = '';
    return true;
  }

  async function submitPaste() {
    if (pasteBusy) return;
    const text = pasteText.trim();
    if (!text) {
      pasteError = '请粘贴一段英文或中文文本。';
      return;
    }
    const title = pasteTitle.trim() || '粘贴文本';
    pasteBusy = true;
    pasteError = '';
    try {
      if (view === 'workspace' && detail) {
        const sessionId = detail.session.id;
        await draftRef?.flush();
        stopAllPlayback(false);
        const material = await createEnglishCoachMaterial(sessionId, {
          title,
          text,
          sourceType: 'text'
        });
        const updated = await setEnglishCoachMaterial(sessionId, material.id);
        if (detail && detail.session.id === sessionId) {
          detail = updated;
          workbenchOpen = true;
          liveQuiz = null;
          draftNonce += 1;
        }
        coachNotice = `已切换为素材《${title}》。`;
        materialOpen = false;
        await tick();
      } else {
        const created = await createEnglishCoachSession({
          material: { title, text, sourceType: 'text' }
        });
        openDetail(created);
        materialOpen = false;
        await tick();
      }
      pasteTitle = '';
      pasteText = '';
    } catch (error) {
      pasteError = errorText(error, '创建素材失败，请重试。');
    } finally {
      pasteBusy = false;
    }
  }

  function generatePrompt(): string {
    const label = MODE_LABELS[generateMode === 'auto' ? 'translation' : generateMode];
    const kindLabel = generateKind;
    const langLabel =
      generateLanguage === 'en' ? '英文' : generateLanguage === 'zh' ? '中文' : '中英双语';
    const lengthLabel =
      generateLength === 'short' ? '短篇' : generateLength === 'long' ? '长篇' : '中篇';
    const modeHint = generateMode === 'auto' ? '' : `用于${label}练习，`;
    return (
      `请帮我生成一段${modeHint}${langLabel}${kindLabel}，主题：${generateTopic.trim()}。` +
      `难度：${LEVEL_LABELS[generateLevel]}，篇幅：${lengthLabel}。` +
      '生成后直接放在当前工作区作为练习素材，我可能还会让你继续修改。'
    );
  }

  async function submitGenerate() {
    if (generateBusy) return;
    if (!generateTopic.trim()) {
      generateError = '先告诉 Coach 想生成什么主题。';
      return;
    }
    const prompt = generatePrompt();
    const presetMode = generateMode === 'auto' ? undefined : generateMode;
    generateBusy = true;
    generateError = '';
    try {
      if (view === 'workspace' && detail) {
        const ok = await submitWorkspaceMessage(prompt);
        if (ok) {
          materialOpen = false;
          generateTopic = '';
          await tick();
        } else {
          generateError = coachError || '生成请求未能发送，请重试。';
        }
      } else {
        materialOpen = false;
        await sendFromComposer(prompt, presetMode);
        generateTopic = '';
      }
    } finally {
      generateBusy = false;
    }
  }

  async function generateQuiz(examStyle: 'cet4' | 'cet6' | 'free') {
    if (!detail || quizBusy) return;
    const identity = await captureRequestIdentity();
    if (!identity) return;
    const requestedCount = 4;
    const scope = listeningScopeForQuiz();
    quizBusy = examStyle;
    quizError = '';
    quizNotice = '';
    try {
      const quiz = await generateEnglishCoachQuiz(identity.sessionId, {
        examStyle,
        count: requestedCount,
        delivery: 'one_by_one',
        ...(scope ? { blockRange: scope } : {}),
        expectedTaskId: identity.taskId ?? undefined,
        expectedMaterialId: identity.materialId,
        ...(identity.materialVersion !== null ? { expectedMaterialVersion: identity.materialVersion } : {})
      });
      if (!matchesRequestIdentity(identity)) return;
      if (quiz.stale === true) {
        quizError = quiz.warning || '当前练习任务或材料已切换，旧题组已丢弃。';
        await reloadCurrent(identity.sessionId);
        return;
      }
      if (quiz.materialId && quiz.materialId !== identity.materialId) return;
      liveQuiz = quiz;
      const requestedRaw = quiz.requestedCount;
      const requested = typeof requestedRaw === 'number' && Number.isFinite(requestedRaw)
        ? Math.max(0, Math.trunc(requestedRaw))
        : requestedCount;
      const missing = typeof quiz.missingCount === 'number'
        ? Math.max(0, Math.trunc(quiz.missingCount))
        : Math.max(0, requested - quiz.questions.length);
      const partialFlag = quiz.partial === true || missing > 0;
      if (partialFlag) {
        quizNotice = (typeof quiz.warning === 'string' && quiz.warning.trim())
          ? quiz.warning.trim()
          : `只生成了 ${quiz.questions.length} / ${requested} 道有效题，已保留有效题，可重试。`;
      }
      await reloadCurrent(identity.sessionId, { ...identity, quizId: null });
      await tick();
    } catch (error) {
      if (matchesRequestIdentity(identity)) {
        quizError = errorText(error, '生成理解题失败，请重试。');
      }
    } finally {
      if (quizBusy === examStyle) quizBusy = null;
    }
  }

  async function hintQuiz(questionId: string) {
    if (!detail) return;
    const identity = await captureRequestIdentity();
    if (!identity) return;
    const result = await requestEnglishCoachQuizHint(identity.sessionId, questionId, quizActionOptions(identity));
    if (!matchesRequestIdentity(identity, { quiz: true })) return;
    if (result.stale === true) {
      await reloadCurrent(identity.sessionId);
      throw new Error('当前练习任务或题组已切换，提示已丢弃。');
    }
    if (result.quiz.materialId && result.quiz.materialId !== identity.materialId) return;
    liveQuiz = result.quiz;
    await reloadCurrent(identity.sessionId, identity);
  }

  async function applyQuizGradeResult(
    identity: EnglishCoachAsyncIdentity,
    questionId: string,
    result: Awaited<ReturnType<typeof submitEnglishCoachQuizAnswer>>
  ) {
    if (!matchesRequestIdentity(identity, { quiz: true })) return;
    if (result.quiz.materialId && result.quiz.materialId !== identity.materialId) return;
    if (result.stale === true) {
      quizError = result.feedback || '当前练习任务或题组已切换，本次提交已放弃。';
      await reloadCurrent(identity.sessionId);
      return;
    }
    if (result.status === 'pending_grade') {
      quizPending = {
        ...quizPending,
        [questionId]: result.feedback || '本次判题未完成，题目保留为待判，可以重试。'
      };
      quizError = '';
      liveQuiz = result.quiz;
      await reloadCurrent(identity.sessionId, identity);
      return;
    }
    if (questionId in quizPending) {
      const nextPending = { ...quizPending };
      delete nextPending[questionId];
      quizPending = nextPending;
    }
    quizError = '';
    liveQuiz = result.quiz;
    await reloadCurrent(identity.sessionId, identity);
  }

  async function submitQuizAnswer(questionId: string, answer: string) {
    if (!detail) return;
    const identity = await captureRequestIdentity();
    if (!identity) return;
    try {
      const result = await submitEnglishCoachQuizAnswer(
        identity.sessionId,
        questionId,
        answer,
        quizActionOptions(identity)
      );
      await applyQuizGradeResult(identity, questionId, result);
    } catch (error) {
      const pendingReason = pendingGradeErrorReason(error);
      if (pendingReason) {
        if (matchesRequestIdentity(identity, { quiz: true })) {
          quizPending = { ...quizPending, [questionId]: pendingReason };
          quizError = '';
        }
        return;
      }
      throw error;
    }
  }

  async function retryQuizGrade(questionId: string, binding?: GradeRetryBinding) {
    if (!detail) return;
    const identity = await captureRequestIdentity();
    if (!identity) return;
    if (binding?.quizId && identity.quizId !== binding.quizId) {
      throw new Error('原题组已切换，已过期不可重试。');
    }
    if (binding?.materialId && identity.materialId !== binding.materialId) {
      throw new Error('原题组或材料已切换，已过期不可重试。');
    }
    const opts = {
      ...quizActionOptions(identity),
      ...(binding?.quizId ? { expectedQuizId: binding.quizId } : {}),
      ...(binding?.materialId ? { expectedMaterialId: binding.materialId } : {})
    };
    let staleOrBoundError: Error | null = null;
    try {
      const result = await retryEnglishCoachQuizGrade(identity.sessionId, questionId, opts);
      if (result.stale === true && binding) {
        await reloadCurrent(identity.sessionId);
        staleOrBoundError = new Error(result.feedback || '原题组已切换，本次重试已放弃。');
        throw staleOrBoundError;
      }
      await applyQuizGradeResult(identity, questionId, result);
    } catch (error) {
      if (staleOrBoundError && error === staleOrBoundError) throw error;
      const pendingReason = pendingGradeErrorReason(error);
      if (pendingReason) {
        if (matchesRequestIdentity(identity, { quiz: true })) {
          quizPending = { ...quizPending, [questionId]: pendingReason };
          quizError = '';
        }
        return;
      }
      throw error;
    }
  }

  async function handlePlaybackRange(input: RecordEnglishCoachPlaybackRangeInput) {
    if (!detail?.activeTask || !input.materialId) return;
    const identity = await captureRequestIdentity();
    if (!identity) return;
    if (identity.materialId !== input.materialId) return;
    try {
      const updated = await recordEnglishCoachPlaybackRange(identity.sessionId, {
        taskId: identity.taskId ?? undefined,
        materialId: input.materialId,
        startBlock: input.startBlock,
        endBlock: input.endBlock,
        ...(input.sentenceIndex !== undefined ? { sentenceIndex: input.sentenceIndex } : {}),
        ...(input.isSentenceReplay !== undefined ? { isSentenceReplay: input.isSentenceReplay } : {}),
        ...(input.source ? { source: input.source } : {})
      });
      if (!matchesRequestIdentity(identity)) return;
      if (
        updated &&
        updated.session.id === identity.sessionId &&
        (updated.activeTask?.id ?? null) === identity.taskId &&
        (updated.material?.id ?? null) === identity.materialId
      ) {
        detail = updated;
      }
    } catch {
      // Playback itself already happened locally; failing to sync scope must not interrupt listening.
    }
  }

  async function handleReplayEvidence(blockIndex: number, quote = '') {
    if (!detail) return;
    const mode = detail.activeTask?.mode ?? detail.session.mode;
    if (mode !== 'listening') {
      if (!detail.material) {
        coachNotice = `原文依据在第 ${blockIndex + 1} 段；先选择素材后再定位。`;
        return;
      }
      await switchMode('listening');
      await tick();
    }
    if (listenRef) {
      listenRef.replayEvidence(blockIndex, quote);
    } else {
      coachNotice = `原文依据在第 ${blockIndex + 1} 段，可在听力工作台查看。`;
    }
  }

  async function handleShadowScore(payload: {
    blockIndex: number;
    targetText: string;
    result: PronunciationResult;
  }): Promise<EnglishCoachPronunciationAnalysis | null> {
    if (!detail) return null;
    const identity = await captureRequestIdentity();
    if (!identity) return null;
    const analysis = await recordEnglishCoachPronunciation(identity.sessionId, payload);
    if (!matchesRequestIdentity(identity)) return null;
    await reloadCurrent(identity.sessionId, identity);
    return analysis;
  }

  async function handlePracticePronunciation(analysis: EnglishCoachPronunciationAnalysis) {
    if (!detail) return;
    const mode = detail.activeTask?.mode ?? detail.session.mode;
    if (mode !== 'speaking') {
      const previousMode = workMode;
      await switchMode('speaking');
      if ((detail?.activeTask?.mode ?? detail?.session.mode) !== 'speaking') return;
      void previousMode;
      await tick();
    }
    await tick();
    shadowRef?.applyPracticeTarget(analysis.practiceTarget);
    coachNotice = '已切到口语跟读的弱项练习：先听示范，再点「开始录音」重评。';
  }

  async function handleSwitchToSpeaking(blockIndex: number) {
    if (!detail) return;
    if (workMode !== 'speaking') {
      await switchMode('speaking');
      if ((detail?.activeTask?.mode ?? detail?.session.mode) !== 'speaking') return;
    }
    await tick();
    shadowRef?.selectTarget(blockIndex);
    coachNotice = `已切到口语跟读：第 ${blockIndex + 1} 段，先听示范，再点「开始录音」。`;
  }

  async function respondPending(action: EnglishCoachPendingAction, approved: boolean) {
    if (!detail || pendingActionBusy) return;
    const sessionId = detail.session.id;
    const proposalId = action.id;
    const expectedText = typeof action.payload.text === 'string' ? action.payload.text : undefined;
    pendingActionBusy = proposalId;
    coachError = '';
    try {
      const confirmOpts = action.contentHash
        ? {
            expectedContentHash: action.contentHash,
            ...(expectedText !== undefined ? { expectedText } : {})
          }
        : undefined;
      const result = confirmOpts
        ? await confirmEnglishCoachAction(sessionId, proposalId, approved, confirmOpts)
        : await confirmEnglishCoachAction(sessionId, proposalId, approved);
      if (!detail || detail.session.id !== sessionId || result.detail.session.id !== sessionId) return;
      detail = result.detail;
      coachNotice = result.message;
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, approved ? '确认操作失败，请重试。' : '取消操作失败，请重试。');
      }
    } finally {
      pendingActionBusy = '';
    }
  }

  function claimLegacyDraftToCurrentMaterial(draft: EnglishCoachDraft) {
    const materialId = detail?.material?.id;
    if (materialId) void claimLegacyDraft(draft, materialId);
  }

  async function claimLegacyDraft(draft: EnglishCoachDraft, materialId: string | null) {
    if (!detail || draftClaimBusy) return;
    const sessionId = detail.session.id;
    draftClaimBusy = draft.id;
    coachError = '';
    try {
      await assignEnglishCoachLegacyDraft(sessionId, draft.id, materialId);
      await reloadCurrent(sessionId);
      if (detail && detail.session.id === sessionId) {
        draftNonce += 1;
        coachNotice = materialId ? '已把旧草稿归到当前素材。' : '已把旧草稿归为无材料草稿。';
      }
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '认领旧草稿失败，请重试。');
      }
    } finally {
      draftClaimBusy = '';
    }
  }

  function openPreferences() {
    if (!detail) return;
    const prefs = detail.session.preferences;
    prefLevel = prefs?.preferredLevel ?? detail.activeTask?.level ?? 'cet4';
    prefPersonalization = prefs?.allowPersonalization !== false;
    prefSaveEvidence = prefs?.allowSaveEvidence !== false;
    prefDeclineRecording = prefs?.declineRecording === true;
    prefsError = '';
    prefsOpen = true;
  }

  async function savePreferences() {
    if (!detail || prefsBusy) return;
    const sessionId = detail.session.id;
    prefsBusy = true;
    prefsError = '';
    try {
      let updated = await updateEnglishCoachSessionPreferences(sessionId, {
        preferredLevel: prefLevel,
        allowPersonalization: prefPersonalization,
        allowSaveEvidence: prefSaveEvidence,
        declineRecording: prefDeclineRecording
      });
      if (detail.activeTask && detail.activeTask.level !== prefLevel) {
        try {
          updated = await updateEnglishCoachTaskConfig(sessionId, { level: prefLevel });
        } catch {
          // The preference is saved; keep the current task level if it cannot be updated.
        }
      }
      if (detail && detail.session.id === sessionId) detail = updated;
      prefsOpen = false;
      coachNotice = '已更新 Coach 偏好。';
    } catch (error) {
      prefsError = errorText(error, '保存偏好失败，请重试。');
    } finally {
      prefsBusy = false;
    }
  }

  function editingModeLabel(mode: EnglishCoachMode): string {
    return MODE_LABELS[mode] ?? '练习';
  }

  function closeCoachMore(event: Event) {
    const details = (event.currentTarget as HTMLElement | null)?.closest('details');
    if (details) details.open = false;
  }

  function taskMaterialTitle(task: EnglishCoachTask): string {
    if (!task.materialId) return '';
    return detail?.materials.find((item) => item.id === task.materialId)?.title ?? '';
  }

  function materialLabel(material: EnglishCoachMaterial): string {
    const source =
      material.sourceType === 'generated'
        ? '生成'
        : material.sourceType === 'reading'
          ? '英语阅读'
          : material.sourceType === 'attempt'
            ? '练习产物'
            : '粘贴';
    const version = material.versionLabel ? ` · ${material.versionLabel}` : '';
    return `${source}${version}`;
  }
</script>

{#if booting}
  <div class="v-page english-coach-page" class:english-home={bootingHome}>
    <p class="coach-loading" role="status">正在准备英语练…</p>
  </div>
{:else if view === 'home' || !detail}
  <div class="v-page english-coach-page english-home">
    <CoachHome
      {atlas}
      bind:input={homeInput}
      {homeState}
      loading={homeLoading}
      error={homeError}
      {bootError}
      busy={homeBusy || homeModeBusy !== null}
      modeBusy={homeModeBusy}
      {profile}
      {profileLoading}
      onSend={(text) => void sendFromComposer(text)}
      onExample={handleExample}
      onMode={(mode) => void startMode(mode)}
      onContinue={continueLast}
      onOpenHistory={() => void openHistory()}
      onNewChat={() => void newConversation()}
      onOpenArticles={() => openMaterialDialog('articles')}
      onOpenPaste={() => openMaterialDialog('paste')}
      onRetry={() => void boot()}
      onDismissBootError={dismissBootError}
    />
  </div>
{:else}
  <div class="v-page english-coach-page">
    <div class="coach-workspace">
      <div class="workspace-grid" class:is-chat-only={!workbenchOpen}>
        <aside class="coach-panel tile-card" class:is-collapsed={coachCollapsed} aria-label="Coach 对话" data-tour="english-coach">
          <div class="coach-panel-head">
            <div class="coach-head-brand">
              <span class="coach-dot" aria-hidden="true"><Icon name="sparkles" size={16} /></span>
              <div class="coach-head-text">
                <strong>Coach</strong>
                <small>{workbenchOpen ? `当前 · ${MODE_LABELS[workMode]}` : '英语伴学对话'}</small>
                <span class="coach-session-title">{sessionLabel(detail.session)}</span>
              </div>
            </div>
            <div class="coach-nav-buttons" data-tour="english-nav">
              <Guide id="englishWorkspace" />
              <button
                type="button"
                class="btn btn-sm"
                onclick={() => (workbenchOpen = !workbenchOpen)}
              >{workbenchOpen ? '仅看对话' : '练习工作台'}</button>
              <button type="button" class="btn btn-sm" onclick={() => void goHome()}>← 主页</button>
              <details class="coach-more">
                <summary class="btn btn-sm" aria-label="更多操作">更多</summary>
                <div class="coach-more-menu">
                  <a class="coach-more-item" href="#/reading?tab=shelf&folder=english" onclick={closeCoachMore}>
                    <Icon name="library" size={14} />英语阅读
                  </a>
                  <button
                    type="button"
                    class="coach-more-item"
                    disabled={sending || modeSwitching}
                    onclick={(event) => {
                      closeCoachMore(event);
                      void newConversation();
                    }}
                  >新对话</button>
                  <button
                    type="button"
                    class="coach-more-item"
                    onclick={(event) => {
                      closeCoachMore(event);
                      void openHistory();
                    }}
                  >历史</button>
                  <button
                    type="button"
                    class="coach-more-item"
                    onclick={(event) => {
                      closeCoachMore(event);
                      openPreferences();
                    }}
                  >偏好</button>
                  <button
                    type="button"
                    class="coach-more-item coach-collapse-btn"
                    aria-expanded={!coachCollapsed}
                    onclick={() => (coachCollapsed = !coachCollapsed)}
                  >{coachCollapsed ? '展开 Coach' : '收起 Coach'}</button>
                </div>
              </details>
            </div>
          </div>

          <div class="coach-body">
            {#if detail.material || workbenchOpen}
              <div class="material-bar" class:is-empty={!detail.material} aria-label="当前素材" data-tour="english-material">
                <div class="material-bar-main">
                  {#if detail.material}
                    <span class="material-label">当前素材</span>
                    <strong class="material-bar-title">{detail.material.title}</strong>
                    <span class="material-source">
                      {#if detail.material.sourceTitle && detail.material.sourceTitle !== detail.material.title}
                        来自 {detail.material.sourceTitle}
                      {:else}
                        {materialLabel(detail.material)}
                      {/if}
                      {#if detail.material.sourceBlockIndex !== undefined}
                        · 第 {detail.material.sourceBlockIndex + 1} 段
                      {/if}
                      {#if detail.material.versionLabel} · {detail.material.versionLabel}{/if}
                    </span>
                    {#if detail.material.selection}
                      <span class="material-selection">{detail.material.selection}</span>
                    {/if}
                  {:else}
                    <span class="material-empty">当前素材：尚未选择</span>
                  {/if}
                </div>
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={sending || modeSwitching}
                  onclick={() => openMaterialDialog('articles')}
                >
                  <Icon name="library" size={14} />换素材
                </button>
              </div>
            {/if}

            {#if degraded}
              <div class="degraded-bar" role="status">
                <span>{degraded.message}</span>
                {#if degraded.reason === 'no-ai' || degraded.reason === 'ai-error'}
                  <button type="button" class="link-inline" onclick={() => onGoSettings('ai')}>AI 设置</button>
                {/if}
                <button
                  type="button"
                  class="degraded-close"
                  aria-label="关闭提示"
                  onclick={() => (degraded = null)}
                >×</button>
              </div>
            {/if}

            {#if unassignedDrafts.length > 0}
              <div class="legacy-drafts" role="region" aria-label="旧版草稿归属">
                {#each unassignedDrafts as draft (draft.id)}
                  <div class="legacy-draft-row">
                    <div class="legacy-draft-text">
                      <strong>发现一份旧版{editingModeLabel(draft.mode)}草稿，归属不明确</strong>
                      <span>{draft.content.trim().slice(0, 70) || '（空白草稿）'}{draft.content.length > 70 ? '…' : ''}</span>
                    </div>
                    <div class="legacy-draft-actions">
                      {#if detail.material}
                        <button
                          type="button"
                          class="btn btn-sm btn-primary"
                          disabled={draftClaimBusy === draft.id}
                          onclick={() => claimLegacyDraftToCurrentMaterial(draft)}
                        >归到当前素材</button>
                      {/if}
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={draftClaimBusy === draft.id}
                        onclick={() => void claimLegacyDraft(draft, null)}
                      >作为无材料草稿</button>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}

            {#if coachNotice}
              <p class="coach-notice" role="status">{coachNotice}</p>
            {/if}
            {#if coachError}
              <p class="alert alert-error" role="alert">{coachError}</p>
            {/if}

            <div class="coach-feed-wrap">
              <div
                class="coach-feed"
                bind:this={feedEl}
                onscroll={handleFeedScroll}
                onwheel={handleFeedWheel}
                aria-live="polite"
                aria-label="对话记录"
              >
                {#if detail.messages.length === 0 && !pendingUserText}
                  <p class="coach-empty-hint">
                    可以直接对 Coach 说需求，例如「这句话怎么理解」「最后两段放听力，先别给题」「看看我的第二段」「先不要告诉我答案」。切换工具前会自动保存草稿；朗读与录音都只在你点击时开始。
                  </p>
                {/if}
                {#each detail.messages as message (message.id)}
                  <CoachMessage
                    {message}
                    {detail}
                    liveQuiz={activeQuiz}
                    pendingGrades={quizPending}
                    quizInWorkbench={workMode === 'listening' && Boolean(workbenchQuiz) && message.card?.kind === 'quiz' && message.card.quiz.id === activeQuiz?.id}
                    onHint={hintQuiz}
                    onSubmit={submitQuizAnswer}
                    onRetryGrade={retryQuizGrade}
                    onReplayEvidence={handleReplayEvidence}
                    onStartMode={(mode) => void switchMode(mode)}
                    onPracticePronunciation={(analysis) => void handlePracticePronunciation(analysis)}
                    onPrefillComposer={prefillComposer}
                    onOpenArticle={onOpenArticle}
                  />
                {/each}
                {#if pendingUserText}
                  <div class="coach-msg is-user">{pendingUserText}</div>
                  <div class="coach-msg is-coach is-pending">
                    <div class="coach-pending-head">
                      <span class="coach-msg-name">Coach</span>
                      {#if activeStepLabel}
                        <span class="coach-step-pill">{activeStepLabel}…</span>
                      {/if}
                      <button type="button" class="coach-stop-btn" onclick={stopCoachTurn}>停止</button>
                    </div>
                    {#if streamingText}
                      <div class="stream-text font-talk">
                        <StreamingMarkdown source={streamingText} compact={true} diagrams={true} />
                      </div>
                    {:else}
                      <p class="stream-text">{activeStepLabel ? `正在${activeStepLabel}…` : '正在思考…'}</p>
                    {/if}
                  </div>
                {/if}
              </div>
              {#if showScrollJump && !stickToBottom}
                <button type="button" class="feed-jump-btn" onclick={jumpToFeedBottom}>回到底部</button>
              {/if}
            </div>

            {#if pausedTasks.length > 0}
              <div class="paused-row" role="group" aria-label="暂停的练习">
                <span class="v-hint">待恢复</span>
                {#each pausedTasks as task (task.id)}
                  <button
                    type="button"
                    class="btn btn-sm paused-btn"
                    disabled={modeSwitching || sending}
                    onclick={() => void resumePausedTask(task)}
                  >
                    <Icon name="rotate" size={14} />恢复{MODE_LABELS[task.mode]}{#if taskMaterialTitle(task)} · {taskMaterialTitle(task)}{/if}
                  </button>
                {/each}
              </div>
            {/if}

            <div class="mode-row">
              <div class="mode-pills" role="group" aria-label="切换练习模式" data-tour="english-modes">
                {#each COACH_MODES as mode (mode)}
                  <button
                    type="button"
                    class="mode-pill"
                    class:is-active={workbenchOpen && workMode === mode}
                    aria-pressed={workbenchOpen && workMode === mode}
                    disabled={modeSwitching || sending}
                    onclick={() => void switchMode(mode)}
                  >{MODE_LABELS[mode]}</button>
                {/each}
              </div>
              <span class="mode-hint v-hint">也可以直接说「换听力」「回到刚才的翻译」</span>
            </div>

            {#if clarifyOptions.length > 0 && !sending}
              <div class="clarify-row" role="group" aria-label="可能的理解">
                {#each clarifyOptions as option (option)}
                  <button type="button" class="clarify-chip" onclick={() => void pickClarify(option)}>
                    {option}
                  </button>
                {/each}
              </div>
            {/if}

            {#if pendingActions.length > 0}
              <div class="pending-actions" aria-label="待确认操作">
                {#each pendingActions as action (action.id)}
                  <div class="pending-card">
                    <div class="pending-text">
                      <strong>{action.title}</strong>
                      <p>{action.description}</p>
                    </div>
                    <div class="pending-btns">
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={pendingActionBusy === action.id}
                        onclick={() => void respondPending(action, false)}
                      >暂不</button>
                      <button
                        type="button"
                        class="btn btn-sm btn-primary"
                        disabled={pendingActionBusy === action.id}
                        onclick={() => void respondPending(action, true)}
                      >确认</button>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}

            <div class="coach-composer-wrap" data-tour="english-composer">
              <CoachComposer
                bind:value={coachInput}
                busy={sending || modeSwitching}
                focusToken={composerFocusToken}
                onSend={(text) => void sendWorkspaceComposer(text)}
                onOpenArticles={() => openMaterialDialog('articles')}
                placeholder="直接对 Coach 说，例如「这句话怎么理解」「最后两段放听力」…"
                compact
              />
            </div>
          </div>
        </aside>

        {#if workbenchOpen}
        <section class="work-panel tile-card" aria-label="练习工作区" data-tour="english-work">
          <header class="work-head">
            <div class="work-head-text">
              <h2 class="work-title">{MODE_LABELS[workMode]} · {workbenchTitle(workMode)}</h2>
              {#if detail.material}
                <p class="work-sub">
                  {detail.material.title}
                  {#if detail.material.versionLabel} · {detail.material.versionLabel}{/if}
                  {#if detail.material.sourceTitle && detail.material.sourceTitle !== detail.material.title}
                    · 来自 {detail.material.sourceTitle}
                  {/if}
                </p>
              {/if}
            </div>
            <div class="work-head-side">
              <Guide id={englishModeTour} />
              {#if returnTarget && returnTarget.sessionId === detail.session.id}
                <button type="button" class="btn btn-sm" onclick={() => void returnFromHandoff()}>
                  {returnTarget.label}
                </button>
              {/if}
              {#if detail.activeTask?.level || detail.material?.level}
                <span class="level-chip">目标 · {LEVEL_LABELS[detail.activeTask?.level ?? detail.material!.level!]}</span>
              {/if}
              {#if workMode === 'speaking'}
                <span class="v-hint">录音回放与本地发音评分（安装评分包后可用）</span>
              {/if}
            </div>
          </header>

          {#if !detail.material && workMode !== 'expressions'}
            <div class="empty-material-cta">
              <p>还没有素材：可以直接对 Coach 说主题让它生成，也可以选一篇英语阅读文章或粘贴文本。</p>
              <div class="empty-material-actions">
                <button type="button" class="btn btn-sm btn-primary" onclick={() => openMaterialDialog('articles')}>
                  <Icon name="library" size={14} />从英语阅读文章选文
                </button>
                <button type="button" class="btn btn-sm" onclick={() => openMaterialDialog('paste')}>
                  <Icon name="note" size={14} />粘贴文本
                </button>
                <button type="button" class="btn btn-sm" onclick={() => openMaterialDialog('paste')}>
                  <Icon name="image" size={14} />上传图片识字
                </button>
                <button type="button" class="btn btn-sm" onclick={() => openMaterialDialog('generate')}>
                  <Icon name="sparkles" size={14} />让 Coach 生成
                </button>
              </div>
            </div>
          {/if}

          <div class="work-body">
            {#if workMode === 'translation' || workMode === 'writing'}
              {@const draftMode = workMode === 'writing' ? 'writing' : 'translation'}
              {#key `${detail.session.id}:${draftMode}:${detail.material?.id ?? 'none'}:${draftNonce}`}
                <CoachDraftWorkbench
                  bind:this={draftRef}
                  sessionId={detail.session.id}
                  mode={draftMode}
                  {detail}
                  onSwitchMode={switchMode}
                  {onGoSettings}
                  onDetailUpdate={(updated) => {
                    if (detail && updated.session.id === detail.session.id) detail = updated;
                  }}
                />
              {/key}
            {:else if workMode === 'listening'}
              <CoachListeningWorkbench
                bind:this={listenRef}
                material={detail.material}
                quiz={workbenchQuiz}
                {quizBusy}
                {quizError}
                {quizNotice}
                pendingGrades={quizPending}
                onGenerateQuiz={generateQuiz}
                onHint={hintQuiz}
                onSubmit={submitQuizAnswer}
                onRetryGrade={retryQuizGrade}
                onReplayEvidence={handleReplayEvidence}
                onSwitchToSpeaking={handleSwitchToSpeaking}
                onPlaybackRange={handlePlaybackRange}
              />
            {:else if workMode === 'speaking'}
              <CoachShadowWorkbench
                bind:this={shadowRef}
                material={detail.material}
                onGoSettings={() => onGoSettings('local')}
                onScoreResult={handleShadowScore}
              />
            {:else}
              <ExpressionsPane onPractice={prefillComposer} />
            {/if}
          </div>
        </section>
        {/if}
      </div>
    </div>
  </div>
{/if}

{#if historyOpen}
  <CoachModal title="练习历史" onClose={closeHistory} busy={historyBusyId !== null} wide>
    <div class="history-filters" role="group" aria-label="按类型筛选历史" data-tour="english-history-filters">
      <button
        type="button"
        class="filter-chip"
        class:is-active={historyFilter === 'all'}
        aria-pressed={historyFilter === 'all'}
        onclick={() => (historyFilter = 'all')}
      >全部</button>
      {#each COACH_MODES as mode (mode)}
        <button
          type="button"
          class="filter-chip"
          class:is-active={historyFilter === mode}
          aria-pressed={historyFilter === mode}
          onclick={() => (historyFilter = mode)}
        >{MODE_LABELS[mode]}</button>
      {/each}
    </div>
    {#if historyLoading}
      <p class="v-hint" role="status">正在读取历史…</p>
    {:else if historyError}
      <p class="alert alert-error" role="alert">{historyError}</p>
    {:else if historySessions.length === 0}
      <p class="v-empty">
        <strong>还没有历史练习</strong>
        从首页开始一次翻译、听力或跟读，会话就会出现在这里。
      </p>
    {:else if filteredHistory.length === 0}
      <p class="v-empty">
        <strong>这个类型下还没有历史练习</strong>
        切换到其他类型看看。
      </p>
    {:else}
      <ul class="history-list" data-tour="english-history-list">
        {#each filteredHistory as session (session.id)}
          <li class="history-item" class:is-current={detail?.session.id === session.id}>
            <div class="history-main">
              <strong>{sessionLabel(session)}</strong>
              <span class="history-meta">
                {MODE_LABELS[session.mode]} · {formatRelativeTime(session.updatedAt)}
                {#if detail?.session.id === session.id} · 当前会话{/if}
              </span>
            </div>
            <div class="history-actions">
              <button
                type="button"
                class="btn btn-sm btn-primary"
                disabled={historyBusyId !== null}
                onclick={() => void openHistorySession(session)}
              >{historyBusyId === session.id ? '打开中…' : '打开'}</button>
              <button
                type="button"
                class="btn btn-sm btn-danger"
                disabled={historyBusyId !== null}
                onclick={() => void deleteHistorySession(session)}
              >
                <Icon name="trash" size={14} />删除
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </CoachModal>
{/if}

{#if materialOpen}
  <CoachModal
    title={materialTab === 'paste' ? '粘贴文本或上传图片' : materialTab === 'generate' ? '让 Coach 生成素材' : '选择素材'}
    onClose={closeMaterialDialog}
    busy={pickerBusyId !== null || pasteBusy || pasteOcrBusy || generateBusy}
    wide
  >
    <div class="material-tabs chapter-nav" role="tablist" aria-label="素材来源" data-tour="english-material-tabs">
      <button
        type="button"
        role="tab"
        class="material-tab"
        class:is-active={materialTab === 'articles'}
        aria-selected={materialTab === 'articles'}
        onclick={() => {
          materialTab = 'articles';
          pickerError = '';
          void loadPickerArticles();
        }}
      >英语阅读文章</button>
      <button
        type="button"
        role="tab"
        class="material-tab"
        class:is-active={materialTab === 'paste'}
        aria-selected={materialTab === 'paste'}
        onclick={() => {
          materialTab = 'paste';
          pasteError = '';
        }}
      >粘贴文本</button>
      <button
        type="button"
        role="tab"
        class="material-tab"
        class:is-active={materialTab === 'generate'}
        aria-selected={materialTab === 'generate'}
        onclick={() => {
          materialTab = 'generate';
          generateError = '';
        }}
      >让 Coach 生成</button>
    </div>

    {#if materialTab === 'articles'}
      {#if view === 'workspace' && detail && sessionMaterials.length > 1}
        <section class="session-materials" aria-label="本次会话的素材">
          <h3>本次会话的素材与版本</h3>
          <ul>
            {#each [...sessionMaterials].sort((a, b) => b.createdAt - a.createdAt) as item (item.id)}
              <li>
                <div class="session-material-main">
                  <strong>{item.title}</strong>
                  <span>{materialLabel(item)} · {item.blocks.length} 段</span>
                </div>
                {#if detail.material?.id === item.id}
                  <span class="current-material-tag">当前</span>
                {:else}
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={pickerBusyId !== null}
                    onclick={() => void switchSessionMaterial(item)}
                  >{pickerBusyId === item.id ? '切换中…' : '切回这一版'}</button>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}
      {#if pickerError}
        <p class="alert alert-error" role="alert">{pickerError}</p>
      {/if}
      {#if pickerLoading}
        <p class="v-hint" role="status">正在读取英语阅读文章…</p>
      {:else if pickerArticles.length === 0}
        <p class="v-empty">
          <strong>还没有英语阅读文章</strong>
          先去书架导入或标记一篇英文文章，或者粘贴一段文本、让 Coach 生成一段。
        </p>
        <div class="modal-footer">
          <button type="button" class="btn btn-sm" onclick={() => (materialTab = 'paste')}>
            <Icon name="note" size={15} />粘贴文本
          </button>
          <button type="button" class="btn btn-sm btn-primary" onclick={() => (materialTab = 'generate')}>
            <Icon name="sparkles" size={15} />让 Coach 生成
          </button>
        </div>
      {:else}
        <ul class="picker-list" data-tour="english-material-body">
          {#each pickerArticles as article (article.id)}
            <li>
              <button
                type="button"
                class="picker-item"
                disabled={pickerBusyId !== null}
                onclick={() => void selectPickerArticle(article)}
              >
                <span class="picker-title">{#if atlas}<Icon name="library" size={16} />{/if}{article.title || '未命名文章'}</span>
                <span class="picker-meta">{article.wordCount ? `${article.wordCount} 词` : '英语阅读'}</span>
                <span class="picker-action">{pickerBusyId === article.id ? '正在添加…' : '用作素材'}</span>
              </button>
            </li>
          {/each}
        </ul>
        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-sm"
            disabled={pickerBusyId !== null}
            onclick={() => {
              materialTab = 'paste';
              pasteError = '';
            }}
          >
            <Icon name="note" size={15} />粘贴一段文本
          </button>
          <button
            type="button"
            class="btn btn-sm"
            disabled={pickerBusyId !== null}
            onclick={() => {
              materialTab = 'generate';
              generateError = '';
            }}
          >
            <Icon name="sparkles" size={15} />让 Coach 生成
          </button>
        </div>
      {/if}
    {:else if materialTab === 'paste'}
      <form
        class="paste-form"
        data-tour="english-material-body"
        onsubmit={(event) => {
          event.preventDefault();
          void submitPaste();
        }}
      >
        <label class="v-field">
          标题（可选）
          <input
            bind:value={pasteTitle}
            placeholder="例如：学术写作常用句式"
            disabled={pasteBusy || pasteOcrBusy}
          />
        </label>
        <label class="v-field">
          正文
          <textarea
            rows="7"
            bind:value={pasteText}
            placeholder="粘贴一段英文或中文文本，可以保留换行…"
            disabled={pasteBusy || pasteOcrBusy}
          ></textarea>
        </label>
        <div class="paste-ocr-row">
          <ImageTextImport
            label="上传图片识字"
            busyLabel="识别图片文字中…"
            successLabel="已识别并填入正文"
            hint="课文、题目或手写笔记"
            title="上传课文、题目或笔记照片，识别成可编辑文字后用作练习素材"
            disabled={pasteBusy}
            onBusyChange={(busy) => (pasteOcrBusy = busy)}
            onText={(text, info) => applyPasteImage(text, info)}
          />
          <span class="v-hint">配好支持视觉的模型后，拍照或选图识别成文字，可以直接修改再开始练习。</span>
        </div>
        {#if pasteError}
          <p class="alert alert-error" role="alert">{pasteError}</p>
        {/if}
        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-sm"
            disabled={pasteBusy}
            onclick={() => {
              materialTab = 'articles';
              pasteError = '';
            }}
          >返回选文章</button>
          <button type="submit" class="btn btn-sm btn-primary" disabled={pasteBusy || pasteOcrBusy || !pasteText.trim()}>
            {pasteBusy ? '正在创建…' : view === 'workspace' ? '使用这段文本' : '开始练习'}
          </button>
        </div>
      </form>
    {:else}
      <form
        class="generate-form"
        data-tour="english-material-body"
        onsubmit={(event) => {
          event.preventDefault();
          void submitGenerate();
        }}
      >
        <label class="v-field">
          主题或场景
          <input
            bind:value={generateTopic}
            placeholder="例如：大学生如何安排期末复习 / 图书馆预约系统访谈"
            disabled={generateBusy}
          />
        </label>
        <div class="generate-grid">
          <label class="v-field">
            体裁
            <select bind:value={generateKind} disabled={generateBusy}>
              <option>短文</option>
              <option>对话</option>
              <option>演讲稿</option>
              <option>学术段落</option>
              <option>访谈</option>
              <option>故事</option>
              <option>邮件</option>
            </select>
          </label>
          <label class="v-field">
            语言
            <select bind:value={generateLanguage} disabled={generateBusy}>
              <option value="en">英文</option>
              <option value="zh">中文（用于汉译英等）</option>
              <option value="bilingual">中英双语</option>
            </select>
          </label>
          <label class="v-field">
            难度
            <select bind:value={generateLevel} disabled={generateBusy}>
              {#each Object.entries(LEVEL_LABELS) as [value, label] (value)}
                <option value={value}>{label}</option>
              {/each}
            </select>
          </label>
          <label class="v-field">
            篇幅
            <select bind:value={generateLength} disabled={generateBusy}>
              <option value="short">短篇</option>
              <option value="medium">中篇</option>
              <option value="long">长篇</option>
            </select>
          </label>
          <label class="v-field">
            主要用途
            <select bind:value={generateMode} disabled={generateBusy}>
              <option value="auto">由 Coach 判断</option>
              {#each COACH_MODES as mode (mode)}
                <option value={mode}>{MODE_LABELS[mode]}</option>
              {/each}
            </select>
          </label>
        </div>
        <p class="v-hint">
          生成后可继续对 Coach 说「保留观点，换成六级难度」「把结尾改短些」，再开始练习；前一版会留在「本次会话的素材与版本」里。
        </p>
        {#if generateError}
          <p class="alert alert-error" role="alert">{generateError}</p>
        {/if}
        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-sm"
            disabled={generateBusy}
            onclick={() => {
              materialTab = 'articles';
              generateError = '';
            }}
          >返回选文章</button>
          <button type="submit" class="btn btn-sm btn-primary" disabled={generateBusy || !generateTopic.trim()}>
            {generateBusy ? '正在生成…' : '生成并放入工作区'}
          </button>
        </div>
      </form>
    {/if}
  </CoachModal>
{/if}

{#if prefsOpen}
  <CoachModal title="Coach 偏好" onClose={() => !prefsBusy && (prefsOpen = false)} busy={prefsBusy}>
    <form
      class="prefs-form"
      data-tour="english-prefs-form"
      onsubmit={(event) => {
        event.preventDefault();
        void savePreferences();
      }}
    >
      <label class="v-field">
        默认目标水平
        <select bind:value={prefLevel} disabled={prefsBusy}>
          {#each Object.entries(LEVEL_LABELS) as [value, label] (value)}
            <option value={value}>{label}</option>
          {/each}
        </select>
      </label>
      <label class="pref-check">
        <input type="checkbox" bind:checked={prefPersonalization} disabled={prefsBusy} />
        <span>
          <strong>参考真实学习记录给出建议</strong>
          <small>使用阅读、生词、表达和练习记录来推荐下一步；关闭后不再主动推荐。</small>
        </span>
      </label>
      <label class="pref-check">
        <input type="checkbox" bind:checked={prefSaveEvidence} disabled={prefsBusy} />
        <span>
          <strong>保存学习证据</strong>
          <small>把真实的作答与表达练习记入成长记录；关闭后不写入技能证据。</small>
        </span>
      </label>
      <label class="pref-check">
        <input type="checkbox" bind:checked={prefDeclineRecording} disabled={prefsBusy} />
        <span>
          <strong>不主动引导录音</strong>
          <small>开启后 Coach 不会提示或引导你跟读录音；你仍可主动切换到口语并点击开始录音。</small>
        </span>
      </label>
      <p class="v-hint">也可以在对话中直接说「不要参考我的历史」「先不要保存这些」。涉及收藏表达或替换草稿时，Coach 会先请你确认。</p>
      {#if prefsError}
        <p class="alert alert-error" role="alert">{prefsError}</p>
      {/if}
      <div class="modal-footer">
        <button type="button" class="btn btn-sm" disabled={prefsBusy} onclick={() => (prefsOpen = false)}>取消</button>
        <button type="submit" class="btn btn-sm btn-primary" disabled={prefsBusy}>
          {prefsBusy ? '保存中…' : '保存偏好'}
        </button>
      </div>
    </form>
  </CoachModal>
{/if}

<style>
  .english-coach-page {
    max-width: var(--content-wide);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 20px) var(--page-gutter, 32px) 40px;
  }

  /* The five home tool cards are self-explanatory; drop the repeated "开始 →" footer. */
  .english-home :global(.coach-home .mode-cta) {
    display: none;
  }

  .coach-loading {
    margin: 0;
    padding: 48px 0;
    text-align: center;
    font-size: 14px;
    color: var(--ink-2);
  }

  .coach-workspace {
    width: 100%;
  }

  .workspace-grid {
    display: grid;
    grid-template-columns: minmax(340px, 37fr) 63fr;
    gap: 16px;
    height: calc(100dvh - 156px);
    min-height: 600px;
    align-items: stretch;
  }

  .workspace-grid.is-chat-only {
    grid-template-columns: minmax(0, 820px);
    justify-content: center;
  }

  .coach-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 14px 14px 12px;
    overflow: hidden;
  }

  .coach-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    flex: none;
  }

  .coach-head-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .coach-dot {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
    flex: none;
  }

  .coach-head-text {
    min-width: 0;
  }

  .coach-head-text strong {
    display: block;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.2;
    color: var(--ink);
  }

  .coach-head-text small {
    display: block;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .coach-session-title {
    display: block;
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11.5px;
    color: var(--ink-2);
  }

  .coach-nav-buttons {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .coach-nav-buttons .btn {
    min-height: 28px;
    padding: 0 9px;
    border-radius: 8px;
    font-size: 12px;
  }

  .coach-more {
    position: relative;
  }

  .coach-more > summary {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    list-style: none;
    cursor: pointer;
  }

  .coach-more > summary::-webkit-details-marker {
    display: none;
  }

  .coach-more > summary::after {
    content: '▾';
    font-size: 10px;
    color: var(--ink-3);
  }

  .coach-more[open] > summary {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .coach-more-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 40;
    min-width: 150px;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 10px;
    box-shadow: var(--shadow-card);
  }

  .coach-more-item {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 7px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    text-align: left;
    white-space: nowrap;
  }

  .coach-more-item:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .coach-more-item:disabled {
    opacity: 0.55;
  }

  .coach-collapse-btn {
    display: none;
  }

  .coach-body {
    display: flex;
    flex-direction: column;
    gap: 9px;
    flex: 1;
    min-height: 0;
  }

  .material-bar {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    flex: none;
  }

  .material-bar.is-empty {
    align-items: center;
    padding: 5px 10px;
  }

  .material-bar-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .material-label {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--green-700);
  }

  .material-bar-title {
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .material-source,
  .material-empty {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .material-selection {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }

  .degraded-bar {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    flex-wrap: wrap;
    padding: 7px 10px;
    border-radius: 9px;
    border: 1px dashed color-mix(in srgb, var(--brass) 38%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 42%, var(--paper-2));
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-2);
    flex: none;
  }

  .degraded-bar > span {
    flex: 1 1 180px;
  }

  .link-inline {
    border: 0;
    background: transparent;
    padding: 0;
    color: var(--green-700);
    font: inherit;
    font-size: 11.5px;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .degraded-close {
    border: 0;
    background: transparent;
    color: var(--ink-3);
    width: 20px;
    height: 20px;
    padding: 0;
    font-size: 15px;
    line-height: 1;
  }

  .legacy-drafts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: none;
  }

  .legacy-draft-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid color-mix(in srgb, var(--brass) 35%, var(--rule));
    border-radius: 10px;
    background: color-mix(in srgb, var(--brass-wash) 38%, var(--card));
  }

  .legacy-draft-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .legacy-draft-text strong {
    font-size: 11.5px;
    color: var(--brass-ink);
  }

  .legacy-draft-text span {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .legacy-draft-actions {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .coach-notice {
    margin: 0;
    padding: 7px 10px;
    border-radius: 9px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12px;
    line-height: 1.55;
    flex: none;
  }

  .coach-feed-wrap {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 180px;
  }

  .coach-feed {
    flex: 1;
    min-height: 180px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 2px 2px 4px;
  }

  .coach-pending-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2px;
  }

  .coach-pending-head .coach-msg-name {
    margin-bottom: 0;
  }

  .coach-step-pill {
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 10.5px;
    font-weight: 600;
  }

  .coach-stop-btn {
    margin-left: auto;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    padding: 1px 8px;
    font-size: 10.5px;
    cursor: pointer;
  }

  .coach-stop-btn:hover {
    border-color: color-mix(in srgb, var(--danger) 40%, var(--rule));
    color: var(--danger);
  }

  .feed-jump-btn {
    position: absolute;
    right: 10px;
    bottom: 8px;
    padding: 4px 10px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: color-mix(in srgb, var(--card) 92%, transparent);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 2px 8px color-mix(in srgb, var(--ink) 8%, transparent);
  }

  .feed-jump-btn:hover {
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .coach-empty-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  .coach-msg {
    max-width: 94%;
    font-size: 13.5px;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }

  .coach-msg.is-user {
    align-self: flex-end;
    padding: 8px 12px;
    border-radius: 14px 14px 4px 14px;
    background: var(--green-wash);
    color: var(--green-800);
    white-space: pre-wrap;
  }

  .coach-msg.is-coach {
    align-self: flex-start;
    width: 94%;
    padding: 8px 11px;
    border: 1px solid var(--rule);
    border-radius: 14px 14px 14px 4px;
    background: var(--card);
    color: var(--ink);
  }

  .coach-msg.is-pending {
    opacity: 0.82;
  }

  .coach-msg-name {
    display: block;
    margin-bottom: 2px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .stream-text {
    margin: 0;
    min-width: 0;
  }

  .paused-row,
  .clarify-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    flex: none;
  }

  .paused-btn {
    min-height: 26px;
    padding: 0 9px;
    font-size: 11.5px;
    max-width: 100%;
    white-space: normal;
    text-align: left;
  }

  .mode-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px 10px;
    flex-wrap: wrap;
    flex: none;
  }

  .mode-pills {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .mode-hint {
    font-size: 10.5px;
  }

  .mode-pill {
    padding: 5px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .mode-pill:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--ink);
  }

  .mode-pill.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
    font-weight: 700;
  }

  .mode-pill:focus-visible,
  .clarify-chip:focus-visible,
  .filter-chip:focus-visible,
  .material-tab:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .clarify-chip {
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--card);
    color: var(--green-800);
    font-size: 12px;
    font-weight: 600;
  }

  .clarify-chip:hover {
    background: var(--green-wash);
  }

  .pending-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: none;
  }

  .pending-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    border-radius: 10px;
    background: color-mix(in srgb, var(--green-wash) 45%, var(--card));
  }

  .pending-text strong {
    display: block;
    font-size: 12px;
    color: var(--ink);
  }

  .pending-text p {
    margin: 2px 0 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .pending-btns {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .coach-composer-wrap {
    flex: none;
    padding-top: 2px;
  }

  .work-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 0;
    overflow: hidden;
  }

  .work-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 14px;
    flex-wrap: wrap;
    padding: 13px 18px 11px;
    border-bottom: 1px solid var(--rule);
    flex: none;
  }

  .work-head-text {
    min-width: 0;
  }

  .work-head-side {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px 10px;
    flex-wrap: wrap;
  }

  .level-chip {
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11px;
    color: var(--ink-2);
    white-space: nowrap;
  }

  .work-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    line-height: 1.3;
    color: var(--ink);
  }

  .work-sub {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .empty-material-cta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 14px;
    flex-wrap: wrap;
    margin: 12px 18px 0;
    padding: 10px 12px;
    border: 1px dashed color-mix(in srgb, var(--green-700) 32%, var(--rule));
    border-radius: 11px;
    background: color-mix(in srgb, var(--green-wash) 35%, var(--paper-2));
    flex: none;
  }

  .empty-material-cta p {
    margin: 0;
    flex: 1 1 240px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .empty-material-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .work-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 18px 22px;
  }

  .history-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 30px;
    padding: 0 11px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .history-list,
  .picker-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .history-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .history-item.is-current {
    border-color: color-mix(in srgb, var(--green-700) 26%, var(--rule));
  }

  .history-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .history-main strong {
    font-size: 14px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .history-meta {
    font-size: 12px;
    color: var(--ink-3);
  }

  .history-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .session-materials {
    margin-bottom: 12px;
    padding: 10px 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .session-materials h3 {
    margin: 0 0 6px;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-3);
  }

  .session-materials ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .session-materials li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    flex-wrap: wrap;
  }

  .session-material-main {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    flex: 1;
  }

  .session-material-main strong {
    font-size: 13px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .session-material-main span {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .current-material-tag {
    font-size: 11px;
    font-weight: 700;
    color: var(--green-700);
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
  }

  .picker-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    width: 100%;
    padding: 10px 12px;
    text-align: left;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .picker-item:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: var(--green-wash);
  }

  .picker-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .picker-title {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .picker-meta {
    flex: none;
    font-size: 12px;
    color: var(--ink-3);
  }

  .picker-action {
    flex: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--green-700);
  }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }

  .paste-form,
  .generate-form,
  .prefs-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .paste-form textarea {
    min-height: 150px;
    resize: vertical;
    line-height: 1.65;
  }

  .paste-ocr-row {
    display: flex;
    align-items: center;
    gap: 8px 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border: 1px dashed var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .paste-ocr-row .v-hint {
    margin: 0;
    flex: 1 1 220px;
  }

  .generate-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .pref-check {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 9px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
  }

  .pref-check input {
    margin-top: 3px;
    flex: none;
  }

  .pref-check span {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .pref-check strong {
    font-size: 13px;
  }

  .pref-check small {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  @media (max-width: 900px) {
    .english-coach-page {
      padding: var(--page-top-pad, 14px) 14px 30px;
    }

    .workspace-grid {
      display: flex;
      flex-direction: column;
      height: auto;
      min-height: 0;
      gap: 12px;
    }

    .work-panel {
      order: -1;
    }

    .work-body {
      overflow: visible;
      padding: 12px 12px 16px;
    }

    .work-head {
      padding: 11px 12px 9px;
    }

    .empty-material-cta {
      margin: 10px 12px 0;
    }

    .coach-panel {
      overflow: visible;
      padding: 12px;
    }

    .coach-feed {
      max-height: 230px;
    }

    .coach-collapse-btn {
      display: inline-flex;
    }

    .coach-panel.is-collapsed .coach-body {
      display: none;
    }
  }

  @media (max-width: 719px) {
    .coach-nav-buttons .btn {
      min-height: 30px;
    }

    .work-title {
      font-size: 16px;
    }

    .picker-item {
      flex-wrap: wrap;
    }

    .picker-title {
      flex-basis: 100%;
    }

    .generate-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
