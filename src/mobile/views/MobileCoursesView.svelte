<script lang="ts">
  /**
   * 课程 · M3 List-Detail 范式
   * - 手机（<600）：单栏课程列表 → 推入课次详情；点「一键开始上课」或课次直接切入沉浸听课工作台，
   *   专注「实时录音转文字 + 一键拍板书」，不渲染重课件分栏。
   * - 平板竖屏（600–839）：2 列课程卡片 → 推入详情，解锁「展示资料」区。
   * - 平板横屏（>=840）：左 360px 固定课程列表 + 右弹性课次/资料详情，切课零跳页。
   */
  import { onDestroy, onMount, untrack } from 'svelte';
  import * as libApi from '../../lib';
  import {
    createStudyTask,
    listArticles,
    listLessons,
    listLocalArticleIds,
    listSpaces,
    listStudyTasks,
    onPlannerChanged,
    setTaskStatus,
    type ArticleSummary,
    type DictEntry,
    type Lesson,
    type SpaceCategory,
    type StudySpace,
    type StudyTask
  } from '../../lib';
  import { androidBridge, type MobileFormFactor, type ClassAssetSession, type ClassRecordingSegment, type ClassRecordingStatus } from '../bridge';
  import { mobileToast } from '../theme/toast.svelte';
  import Icon from '../../components/Icon.svelte';
  import MobileLessonWorkspace, {
    type LessonMaterial
  } from '../components/lesson/MobileLessonWorkspace.svelte';
  import type { LessonTranscriptChannel } from '../components/lesson/MobileClassRecorderBar.svelte';
  import type {
    LessonEndPayload,
    LessonOverview
  } from '../components/lesson/MobileClassOverviewCard.svelte';
  import type {
    LessonAnchor,
    LessonBoardPhoto,
    LessonTranscriptSegment
  } from '../components/lesson/MobileLiveTranscript.svelte';
  import type { ReaderLookupInfo } from '../components/reader/MobileReaderShell.svelte';
  import {
    LessonAsrPipeline,
    countPendingLessonRecordings,
    renderLessonOverviewMarkdown
  } from '../components/lesson/lessonAsrPipeline';
  import { lessonSessionStore } from '../components/lesson/lessonSessionStore.svelte';
  import {
    buildLessonSessionViews,
    hasTranscriptContent,
    mergeTranscriptSegments,
    parseLessonSessionId
  } from '../components/lesson/lessonSessionView';
  import {
    contentDurationMs,
    guessAudioMime,
    takeNewRecordingSegments
  } from '../components/lesson/lessonRecording';
  import MobileLessonSessionCard from '../components/lesson/MobileLessonSessionCard.svelte';

  interface Props {
    formFactor: MobileFormFactor;
    active?: boolean;
    openSpaceId?: string | null;
    onImmersiveChange?: (active: boolean) => void;
    onNavigate: (route: string) => void;
    onOpenIce: (context?: { prompt?: string; label?: string }) => void;
  }

  interface ActiveClassSession {
    sessionId: string;
    spaceId: string;
    title: string;
    subtitle: string;
    lessonId?: string;
    startedAt: number;
  }

  let { formFactor, active = true, openSpaceId, onNavigate, onOpenIce, onImmersiveChange }: Props = $props();

  const isPhone = $derived(formFactor === 'phone');
  const isTablet = $derived(formFactor !== 'phone');
  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const margin = $derived(isPhone ? '16' : '24');
  const columns = $derived(isPhone ? '1' : '2');

  const CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '通识',
    math: '数学',
    science: '理工',
    language: '语言',
    programming: '编程',
    custom: '自定义'
  };

  const LESSON_STATUS_LABELS: Record<Lesson['status'], string> = {
    live: '上课中',
    pending: '待整理',
    organized: '已整理'
  };

  let spaces = $state<StudySpace[]>([]);
  let tasksBySpace = $state<Record<string, StudyTask[]>>({});
  let selectedId = $state<string | null>(null);
  let lessons = $state<Lesson[]>([]);
  let materials = $state<ArticleSummary[]>([]);
  let localArticleIds = $state<Set<string>>(new Set());
  let addingTask = $state(false);
  let newTaskTitle = $state('');
  let newTaskDue = $state('');
  let taskBusyIds = $state<Set<string>>(new Set());
  let taskError = $state('');
  let taskNotice = $state('');
  let loading = $state(true);
  let detailLoading = $state(false);
  let detailOpen = $state(false);
  let activeSession = $state<ActiveClassSession | null>(null);
  let loadToken = 0;
  let asrPipeline: LessonAsrPipeline | null = null;
  let lastEndPayload: LessonEndPayload | null = null;
  let overviewAbort: AbortController | null = null;
  let workspaceSegments = $state<LessonTranscriptSegment[]>([]);
  let workspacePhotos = $state<LessonBoardPhoto[]>([]);
  let workspaceAnchors = $state<LessonAnchor[]>([]);
  let workspaceChannel = $state<LessonTranscriptChannel>('companion');
  let channelTouched = false;
  let transcriptHint = $state('');
  let classAssets = $state<ClassAssetSession[]>([]);
  let expandedSessionId = $state<string | null>(null);
  let pendingCount = $state(0);
  let backfillBusy = $state(false);
  let lastAutoBackfillAt = 0;
  let endingSessionId: string | null = null;
  let segmentPollTimer: ReturnType<typeof setInterval> | null = null;
  let seenSegmentIds = new Set<string>();
  let segmentQueue: ClassRecordingSegment[] = [];
  let drainingSegments = false;
  let lastTranscriptNoticeKey = '';

  let savedWords = $state<string[]>([]);
  const lookupCache = new Map<string, ReaderLookupInfo>();
  const lookupEntries = new Map<string, DictEntry>();
  const checkedWords = new Set<string>();

  const selectedSpace = $derived(spaces.find((space) => space.id === selectedId) ?? null);
  const selectedTasks = $derived(selectedId ? (tasksBySpace[selectedId] ?? []) : []);
  const selectedOpenTasks = $derived(
    selectedTasks
      .filter((task) => task.status === 'todo' || task.status === 'doing')
      .slice()
      .sort(
        (a, b) =>
          (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
          a.priority - b.priority ||
          b.createdAt - a.createdAt
      )
  );
  const selectedDoneCount = $derived(selectedTasks.filter((task) => task.status === 'done').length);
  const detailVisible = $derived(
    isLandscape ? Boolean(selectedSpace) : detailOpen && Boolean(selectedSpace)
  );
  const listVisible = $derived(isLandscape || !detailOpen || !selectedSpace);
  const activeLessons = $derived(
    lessons
      .filter((lesson) => !lesson.deletedAt)
      .slice()
      .sort((a, b) => b.index - a.index)
  );
  const activeMaterials = $derived(materials.filter((item) => !item.deletedAt));
  const workspaceMaterials = $derived(activeMaterials.map(toLessonMaterial));
  const sessionViews = $derived.by(() =>
    buildLessonSessionViews({
      spaceId: selectedId,
      spaceName: selectedSpace?.name ?? '',
      spaces: spaces.map((space) => ({ id: space.id, name: space.name })),
      lessons: activeLessons.map((lesson) => ({ id: lesson.id, title: lesson.title })),
      records: lessonSessionStore.list(),
      assets: classAssets
    })
  );

  let unsubPlanner: (() => void) | null = null;

  onMount(() => {
    void loadSpaces();
    try {
      unsubPlanner = onPlannerChanged(() => {
        if (selectedId) void loadTasks(selectedId);
      });
    } catch {
      unsubPlanner = null;
    }
  });

  onDestroy(() => {
    unsubPlanner?.();
    unsubPlanner = null;
    if (activeSession) onImmersiveChange?.(false);
    stopRecordingPoll();
    resetAsrPipeline();
  });

  // 课堂进行中实时把转写、照片和标记写入本机记录，离开工作台或重开课次后仍可回看。
  $effect(() => {
    const session = activeSession;
    if (!session) return;
    const segments = workspaceSegments;
    const photos = workspacePhotos;
    const anchors = workspaceAnchors;
    const durationMs = contentDurationMs({ segments, photos, anchors });
    untrack(() => {
      lessonSessionStore.upsert({
        sessionId: session.sessionId,
        spaceId: session.spaceId,
        ...(session.lessonId ? { lessonId: session.lessonId } : {}),
        title: session.title,
        startedAt: session.startedAt,
        durationMs,
        segments: segments.map((item) => ({ ...item })),
        photos: photos.map((item) => ({ ...item })),
        anchors: anchors.map((item) => ({ ...item }))
      });
    });
  });

  // 缓存视图切走后退出沉浸并收尾课堂录音，避免隐藏页面继续抢返回键或录音。
  $effect(() => {
    if (active) return;
    if (activeSession) closeWorkspace();
  });

  // 系统返回键先退当前子视图：听课工作台 → 课程详情 → 课程列表。
  $effect(() => {
    if (!active) return;
    if (activeSession) {
      return androidBridge.onSystemBack(() => {
        androidBridge.haptic('press');
        closeWorkspace();
        return true;
      });
    }
    if (!isLandscape && detailOpen && selectedSpace) {
      return androidBridge.onSystemBack(() => {
        backToList();
        return true;
      });
    }
  });

  async function loadSpaces() {
    loading = true;
    try {
      const list = await listSpaces();
      spaces = list.filter((space) => !space.deletedAt);
    } catch {
      spaces = [];
    }
    loading = false;
    void loadAllTasks(spaces.map((space) => space.id));
    const requested = spaces.find(space => space.id === openSpaceId);
    if (requested) {
      selectCourse(requested, { silent: true, openDetail: true });
    } else if (isLandscape && spaces.length > 0 && !selectedId) {
      selectCourse(spaces[0], { silent: true, openDetail: true });
    }
  }

  async function loadAllTasks(ids: string[]) {
    if (ids.length === 0) return;
    const entries = await Promise.all(
      ids.map(async (id) => {
        try {
          const rows = await listStudyTasks(id);
          return [id, rows.filter((task) => !task.deletedAt)] as const;
        } catch {
          return [id, null] as const;
        }
      })
    );
    const next = { ...tasksBySpace };
    for (const [id, rows] of entries) {
      if (rows) next[id] = rows;
    }
    tasksBySpace = next;
  }

  async function loadTasks(spaceId: string) {
    try {
      const rows = await listStudyTasks(spaceId);
      tasksBySpace = { ...tasksBySpace, [spaceId]: rows.filter((task) => !task.deletedAt) };
    } catch {
      // Keep existing rows when offline or mocked.
    }
  }

  function localTodayStr(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function taskDueMeta(task: StudyTask): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' | 'none' } {
    if (!task.dueDate) return { label: '未排日期', tone: 'none' };
    const today = localTodayStr();
    if (task.dueDate < today) return { label: `逾期 ${formatDate(task.dueDate)}`, tone: 'overdue' };
    if (task.dueDate === today) return { label: '今天截止', tone: 'today' };
    const base = new Date();
    base.setDate(base.getDate() + 1);
    const tomorrow = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
    if (task.dueDate === tomorrow) return { label: '明天截止', tone: 'soon' };
    return { label: `${formatDate(task.dueDate)} 截止`, tone: 'later' };
  }

  function openTasksFor(spaceId: string): StudyTask[] {
    return (tasksBySpace[spaceId] ?? []).filter(
      (task) => task.status === 'todo' || task.status === 'doing'
    );
  }

  async function addCourseTask() {
    const space = selectedSpace;
    const title = newTaskTitle.trim();
    if (!space || !title || addingTask) return;
    addingTask = true;
    taskError = '';
    taskNotice = '';
    try {
      await createStudyTask({ spaceId: space.id, title, dueDate: newTaskDue.trim() || null });
      newTaskTitle = '';
      newTaskDue = '';
      taskNotice = `已添加任务「${title}」`;
      androidBridge.haptic('tap');
      await loadTasks(space.id);
    } catch (err) {
      taskError = err instanceof Error ? err.message : '添加任务失败';
    } finally {
      addingTask = false;
    }
  }

  async function toggleCourseTask(task: StudyTask) {
    if (taskBusyIds.has(task.id)) return;
    taskBusyIds = new Set([...taskBusyIds, task.id]);
    try {
      await setTaskStatus(task.id, task.status === 'done' ? 'todo' : 'done');
      androidBridge.haptic('selection');
      await loadTasks(task.spaceId);
    } catch (err) {
      mobileToast.error('更新任务失败', err instanceof Error ? err.message : undefined);
    } finally {
      const next = new Set(taskBusyIds);
      next.delete(task.id);
      taskBusyIds = next;
    }
  }

  async function loadDetail(spaceId: string) {
    const token = ++loadToken;
    detailLoading = true;
    const [lessonRes, materialRes, localRes, taskRes] = await Promise.allSettled([
      listLessons(spaceId),
      listArticles({ spaceId }),
      listLocalArticleIds(),
      listStudyTasks(spaceId)
    ]);
    if (token !== loadToken) return;
    lessons = lessonRes.status === 'fulfilled' ? lessonRes.value : [];
    materials = materialRes.status === 'fulfilled' ? materialRes.value : [];
    localArticleIds =
      localRes.status === 'fulfilled' && localRes.value ? localRes.value : new Set<string>();
    if (taskRes.status === 'fulfilled' && Array.isArray(taskRes.value)) {
      tasksBySpace = {
        ...tasksBySpace,
        [spaceId]: taskRes.value.filter((task) => !task.deletedAt)
      };
    }
    detailLoading = false;
    void refreshSessionAssets();
    void refreshPendingCount();
  }

  async function refreshSessionAssets() {
    try {
      classAssets = await androidBridge.listClassAssets();
    } catch {
      classAssets = [];
    }
  }

  async function refreshPendingCount() {
    try {
      pendingCount = await countPendingLessonRecordings();
    } catch {
      pendingCount = 0;
    }
    if (
      pendingCount > 0 &&
      !activeSession &&
      !backfillBusy &&
      Date.now() - lastAutoBackfillAt > 60_000
    ) {
      lastAutoBackfillAt = Date.now();
      void backfillPendingRecordings({ spaceId: selectedId ?? undefined, silent: true });
    }
  }

  function toLessonMaterial(item: ArticleSummary): LessonMaterial {
    const kind: LessonMaterial['kind'] =
      item.kind === 'image'
        ? 'image'
        : item.sourceType === 'slides' || item.kind === 'pptx'
          ? 'slides'
          : item.kind === 'web' || item.kind === 'html'
            ? 'link'
            : 'pdf';
    return {
      id: item.id,
      title: item.title,
      kind,
      pages: item.pageCount,
      cached: localArticleIds.has(item.id),
      note: item.sourceType
    };
  }

  let expandedLessonId = $state<string | null>(null);

  function revealReview(node: HTMLElement) {
    const frame = requestAnimationFrame(() => {
      // Keep the start of long notes visible and short reviews clear of the Dock.
      if (node.offsetHeight + 200 > window.innerHeight) {
        node.previousElementSibling?.scrollIntoView?.({ block: 'start' });
      } else {
        node.scrollIntoView?.({ block: 'nearest' });
      }
    });
    return { destroy: () => cancelAnimationFrame(frame) };
  }

  function toggleReview(id: string) {
    androidBridge.haptic('selection');
    expandedLessonId = expandedLessonId === id ? null : id;
  }

  function selectCourse(space: StudySpace, opts: { silent?: boolean; openDetail?: boolean } = {}) {
    if (!opts.silent) androidBridge.haptic('selection');
    expandedLessonId = null;
    taskError = '';
    taskNotice = '';
    if (selectedId !== space.id) {
      lessons = [];
      materials = [];
      newTaskTitle = '';
      newTaskDue = '';
    }
    selectedId = space.id;
    if (opts.openDetail !== false && !isLandscape) detailOpen = true;
    void loadDetail(space.id);
  }

  function backToList() {
    androidBridge.haptic('press');
    detailOpen = false;
  }

  function createSessionId(spaceId: string, lessonId?: string): string {
    return `lesson-${spaceId}-${lessonId ?? 'live'}-${Date.now()}`;
  }

  function ensureAsrPipeline(session: ActiveClassSession): LessonAsrPipeline {
    if (asrPipeline) return asrPipeline;
    asrPipeline = new LessonAsrPipeline({
      sessionId: session.sessionId,
      spaceId: session.spaceId,
      lessonId: session.lessonId
    });
    return asrPipeline;
  }

  function stopRecordingPoll() {
    if (segmentPollTimer) {
      clearInterval(segmentPollTimer);
      segmentPollTimer = null;
    }
  }

  function resetAsrPipeline() {
    stopRecordingPoll();
    if (overviewAbort) {
      overviewAbort.abort();
      overviewAbort = null;
    }
    asrPipeline?.cancel();
    asrPipeline = null;
    lastEndPayload = null;
    endingSessionId = null;
    segmentQueue = [];
    drainingSegments = false;
    seenSegmentIds = new Set();
  }

  function startRecordingPoll() {
    stopRecordingPoll();
    segmentPollTimer = setInterval(() => {
      void pollRecordingSegments();
    }, 1500);
    void pollRecordingSegments();
  }

  async function pollRecordingSegments() {
    const session = activeSession;
    if (!session || endingSessionId === session.sessionId) return;
    try {
      const state = await androidBridge.getClassRecordingState();
      if (activeSession?.sessionId !== session.sessionId || endingSessionId === session.sessionId) return;
      if (!state?.key || state.key !== session.sessionId) return;
      enqueueNativeSegments(state);
    } catch {
      // 轮询失败不打断录音，下一轮继续
    }
  }

  function enqueueNativeSegments(state: ClassRecordingStatus | null | undefined) {
    const fresh = takeNewRecordingSegments(state, seenSegmentIds);
    if (fresh.length === 0) return;
    segmentQueue.push(...fresh);
    void drainSegmentQueue();
  }

  function notifyTranscriptOnce(
    key: string,
    kind: 'info' | 'warning' | 'error',
    message: string,
    detail?: string
  ) {
    if (lastTranscriptNoticeKey === key) return;
    lastTranscriptNoticeKey = key;
    if (kind === 'error') mobileToast.error(message, detail);
    else if (kind === 'warning') mobileToast.warning(message, detail);
    else mobileToast.info(message, detail);
  }

  async function drainSegmentQueue() {
    if (drainingSegments) return;
    drainingSegments = true;
    try {
      while (segmentQueue.length > 0) {
        const segment = segmentQueue.shift()!;
        const session = activeSession;
        if (!session) break;
        const channel = workspaceChannel;
        const pipeline = ensureAsrPipeline(session);
        try {
          const response = await fetch(segment.url, { cache: 'no-store' });
          if (!response.ok) throw new Error(`读取录音分段失败（HTTP ${response.status}）`);
          const blob = await response.blob();
          if (activeSession?.sessionId !== session.sessionId) break;
          const result = await pipeline.transcribeChunk(
            {
              id: segment.id,
              timeMs: segment.startMs,
              durationMs: segment.durationMs,
              blob,
              mime: guessAudioMime(segment.fileName),
              fileName: segment.fileName,
              sessionKey: session.sessionId
            },
            { channel }
          );
          if (activeSession?.sessionId !== session.sessionId) break;
          if (result.segment && result.segment.text.trim()) {
            workspaceSegments = mergeTranscriptSegments(workspaceSegments, {
              id: result.segment.id,
              timeMs: result.segment.timeMs,
              text: result.segment.text,
              ...(typeof result.segment.durationMs === 'number'
                ? { durationMs: result.segment.durationMs }
                : {}),
              tier: result.segment.tier
            });
            transcriptHint = '';
            lastTranscriptNoticeKey = '';
          } else if (result.tier === 'recorder-only') {
            const reason =
              channel === 'recorder-only'
                ? '仅存录音模式：连回电脑后可补转文字'
                : result.reason || '暂无可用的转写通道';
            transcriptHint = `正在纯录音保存：${reason}`;
            notifyTranscriptOnce(
              `queued:${reason}`,
              'warning',
              '实时转写暂不可用，已自动存录音',
              `${reason}；下课后可在「课堂记录」里补转`
            );
          }
        } catch (error) {
          if (activeSession?.sessionId !== session.sessionId) break;
          const message = error instanceof Error ? error.message : '读取录音失败';
          transcriptHint = `实时转写暂不可用：${message}`;
          notifyTranscriptOnce(
            `error:${message}`,
            'warning',
            '实时转写中断，录音仍在继续',
            `${message}；录音已保存在本机`
          );
        }
      }
    } finally {
      drainingSegments = false;
    }
  }

  async function waitForTranscriptDrain(timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while ((drainingSegments || segmentQueue.length > 0) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }

  function sessionAudioPaths(
    state: ClassRecordingStatus | null | undefined,
    sessionId: string
  ): string[] | undefined {
    if (!state || state.key !== sessionId) return undefined;
    const urls = (state.segments ?? []).map((item) => item.url).filter(Boolean);
    return urls.length > 0 ? urls : undefined;
  }

  function upsertBaseSession(
    session: ActiveClassSession,
    segments: LessonTranscriptSegment[],
    photos: LessonBoardPhoto[],
    anchors: LessonAnchor[],
    durationMs: number,
    state?: ClassRecordingStatus | null
  ) {
    const audioPaths = sessionAudioPaths(state, session.sessionId);
    lessonSessionStore.upsert({
      sessionId: session.sessionId,
      spaceId: session.spaceId,
      ...(session.lessonId ? { lessonId: session.lessonId } : {}),
      title: session.title,
      startedAt: session.startedAt,
      endedAt: lessonSessionStore.get(session.sessionId)?.endedAt ?? Date.now(),
      durationMs,
      segments: segments.map((item) => ({ ...item })),
      photos: photos.map((item) => ({ ...item })),
      anchors: anchors.map((item) => ({ ...item })),
      ...(audioPaths ? { audioPaths } : {})
    });
  }

  async function backfillPendingRecordings(opts: { spaceId?: string; silent?: boolean } = {}) {
    if (backfillBusy) return;
    backfillBusy = true;
    const spaceId = opts.spaceId ?? selectedId ?? undefined;
    const space = spaces.find((item) => item.id === spaceId);
    try {
      const pipeline =
        activeSession && asrPipeline ? asrPipeline : new LessonAsrPipeline({ spaceId });
      const flushed = await pipeline.flushPendingRecordings();
      const meaningful = flushed.transcribed.filter((segment) => hasTranscriptContent(segment.text));
      if (meaningful.length > 0) {
        for (const segment of meaningful) {
          const sid =
            segment.sessionId ||
            `lesson-${spaceId ?? 'unknown'}-live-${Math.max(1, Math.round(segment.timeMs))}`;
          const existing = lessonSessionStore.get(sid);
          const parsed = parseLessonSessionId(
            sid,
            spaces.map((item) => ({ id: item.id, name: item.name }))
          );
          const owner = existing?.spaceId || parsed.spaceId || spaceId || '';
          const lessonId = existing?.lessonId || parsed.lessonId;
          const lessonTitle = lessonId
            ? activeLessons.find((lesson) => lesson.id === lessonId)?.title
            : undefined;
          lessonSessionStore.upsert({
            sessionId: sid,
            spaceId: owner,
            ...(lessonId ? { lessonId } : {}),
            title: existing?.title || lessonTitle || `${space?.name ?? '课堂'} · 补转记录`,
            startedAt: existing?.startedAt || parsed.startedAt || Date.now(),
            durationMs: Math.max(
              existing?.durationMs ?? 0,
              segment.timeMs + (segment.durationMs ?? 0)
            ),
            segments: mergeTranscriptSegments(existing?.segments ?? [], segment),
            photos: existing?.photos ?? [],
            anchors: existing?.anchors ?? []
          });
        }
        mobileToast.success(
          `已补转 ${meaningful.length} 段离线录音`,
          '已合并到对应课堂记录的转写文字'
        );
        void refreshSessionAssets();
      } else if (flushed.transcribed.length > 0) {
        void refreshSessionAssets();
      } else if (!opts.silent && flushed.remaining > 0) {
        mobileToast.info('暂时无法补转', '请连接电脑伴侣或安装本地转写引擎后再试');
      }
    } catch {
      if (!opts.silent) mobileToast.error('补转失败，请稍后重试');
    } finally {
      backfillBusy = false;
      await refreshPendingCount();
    }
  }

  function handleWorkspaceChannelChange(channel: LessonTranscriptChannel) {
    workspaceChannel = channel;
    channelTouched = true;
    const session = activeSession;
    if (!session) return;
    transcriptHint = '';
    lastTranscriptNoticeKey = '';
    const pipeline = ensureAsrPipeline(session);
    pipeline.setPreferredChannel(channel);
    void pipeline.refreshState().catch(() => {});
  }

  async function generateWorkspaceOverview(
    payload: LessonEndPayload,
    session: ActiveClassSession,
    signal: AbortSignal
  ): Promise<LessonOverview | null> {
    const pipeline = ensureAsrPipeline(session);
    try {
      return await pipeline.generateLessonOverview(
        {
          ...payload,
          spaceId: session.spaceId,
          lessonId: session.lessonId,
          sessionId: session.sessionId
        },
        { signal }
      );
    } catch (error) {
      if (error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError') {
        return null;
      }
      throw error;
    }
  }

  async function handleWorkspaceEndClass(payload: LessonEndPayload): Promise<LessonOverview | null> {
    const session = activeSession;
    if (!session) return null;
    endingSessionId = session.sessionId;
    stopRecordingPoll();
    let endState: ClassRecordingStatus | null = null;
    try {
      endState = await androidBridge.getClassRecordingState();
      if (endState?.key === session.sessionId) enqueueNativeSegments(endState);
    } catch {
      endState = null;
    }
    await waitForTranscriptDrain(20_000);
    const finalSegments =
      workspaceSegments.length >= payload.segments.length ? [...workspaceSegments] : [...payload.segments];
    const finalPhotos = workspacePhotos.length > 0 ? [...workspacePhotos] : [...payload.photos];
    const finalAnchors = workspaceAnchors.length > 0 ? [...workspaceAnchors] : [...payload.anchors];
    const mergedPayload: LessonEndPayload = {
      title: payload.title,
      segments: finalSegments,
      photos: finalPhotos,
      anchors: finalAnchors,
      durationMs: Math.max(
        payload.durationMs,
        contentDurationMs({ segments: finalSegments, photos: finalPhotos, anchors: finalAnchors })
      )
    };
    lastEndPayload = mergedPayload;
    upsertBaseSession(session, finalSegments, finalPhotos, finalAnchors, mergedPayload.durationMs, endState);

    if (overviewAbort) overviewAbort.abort();
    const controller = new AbortController();
    overviewAbort = controller;
    let overview: LessonOverview | null = null;
    try {
      overview = await generateWorkspaceOverview(mergedPayload, session, controller.signal);
    } finally {
      if (overviewAbort === controller) overviewAbort = null;
    }
    if (overview) {
      const createdLessonId = asrPipeline?.getLessonId?.();
      const lessonId = createdLessonId || session.lessonId;
      if (lessonId && lessonId !== session.lessonId) {
        activeSession = { ...session, lessonId };
      }
      lessonSessionStore.upsert({
        sessionId: session.sessionId,
        spaceId: session.spaceId,
        ...(lessonId ? { lessonId } : {}),
        title: session.title,
        startedAt: session.startedAt,
        endedAt: lessonSessionStore.get(session.sessionId)?.endedAt ?? Date.now(),
        durationMs: mergedPayload.durationMs,
        segments: finalSegments.map((item) => ({ ...item })),
        photos: finalPhotos.map((item) => ({ ...item })),
        anchors: finalAnchors.map((item) => ({ ...item })),
        overview,
        overviewMarkdown: renderLessonOverviewMarkdown(overview)
      });
      expandedSessionId = session.sessionId;
      void loadDetail(session.spaceId);
    }
    void refreshPendingCount();
    return overview;
  }

  async function handleWorkspaceRefreshOverview(): Promise<LessonOverview | null> {
    const session = activeSession;
    const payload = lastEndPayload;
    if (!session || !payload) return null;
    if (overviewAbort) overviewAbort.abort();
    const controller = new AbortController();
    overviewAbort = controller;
    let overview: LessonOverview | null = null;
    try {
      overview = await generateWorkspaceOverview(payload, session, controller.signal);
    } finally {
      if (overviewAbort === controller) overviewAbort = null;
    }
    if (overview) {
      const createdLessonId = asrPipeline?.getLessonId?.();
      const lessonId = createdLessonId || session.lessonId;
      if (lessonId && lessonId !== session.lessonId) {
        activeSession = { ...session, lessonId };
      }
      lessonSessionStore.upsert({
        sessionId: session.sessionId,
        spaceId: session.spaceId,
        ...(lessonId ? { lessonId } : {}),
        title: session.title,
        startedAt: session.startedAt,
        endedAt: lessonSessionStore.get(session.sessionId)?.endedAt ?? Date.now(),
        durationMs: payload.durationMs,
        segments: payload.segments.map((item) => ({ ...item })),
        photos: payload.photos.map((item) => ({ ...item })),
        anchors: payload.anchors.map((item) => ({ ...item })),
        overview,
        overviewMarkdown: renderLessonOverviewMarkdown(overview)
      });
      void loadDetail(session.spaceId);
    }
    return overview;
  }

  function openWorkspace(space: StudySpace, lesson: Lesson | null) {
    resetAsrPipeline();
    workspaceSegments = [];
    workspacePhotos = [];
    workspaceAnchors = [];
    workspaceChannel = 'companion';
    channelTouched = false;
    transcriptHint = '';
    lastTranscriptNoticeKey = '';
    expandedSessionId = null;
    onImmersiveChange?.(true);
    const session: ActiveClassSession = {
      sessionId: createSessionId(space.id, lesson?.id),
      spaceId: space.id,
      title: lesson ? lesson.title : space.name,
      subtitle: lesson
        ? `${space.name} · 第 ${lesson.index} 讲`
        : `${space.name} · 实时课堂录音转写`,
      ...(lesson?.id ? { lessonId: lesson.id } : {}),
      startedAt: Date.now()
    };
    activeSession = session;
    lessonSessionStore.upsert({
      sessionId: session.sessionId,
      spaceId: session.spaceId,
      ...(session.lessonId ? { lessonId: session.lessonId } : {}),
      title: session.title,
      startedAt: session.startedAt,
      segments: [],
      photos: [],
      anchors: []
    });
    const pipeline = ensureAsrPipeline(session);
    void pipeline
      .refreshState()
      .then((state) => {
        if (activeSession?.sessionId === session.sessionId && !channelTouched) {
          workspaceChannel = state.preferredChannel;
        }
      })
      .catch(() => {});
    startRecordingPoll();
  }

  async function callLib(name: string, ...args: unknown[]): Promise<unknown> {
    try {
      const api = libApi as unknown as Record<string, unknown>;
      const fn = api[name];
      if (typeof fn !== 'function') return undefined;
      return await (fn as (...a: unknown[]) => unknown)(...args);
    } catch {
      return undefined;
    }
  }

  function resolveLessonLookup(
    word: string,
    _context: string
  ): ReaderLookupInfo | null | Promise<ReaderLookupInfo | null> {
    const key = word.toLowerCase();
    const cached = lookupCache.get(key);
    if (cached) return cached;
    return (async () => {
      const res = (await callLib('lookup', word)) as
        | { query?: string; entry?: DictEntry | null }
        | undefined;
      if (!res) return null;
      const entry = res.entry ?? null;
      if (entry) lookupEntries.set(key, entry);
      const senses = entry?.senses ?? [];
      const info: ReaderLookupInfo = {
        word: res.query ?? entry?.word ?? word,
        phonetic: entry?.phonetic ? `/${entry.phonetic}/` : undefined,
        definition: senses.length
          ? senses
              .map((sense) => `${sense.pos ? `${sense.pos} ` : ''}${sense.meaning}`.trim())
              .join('；')
          : '离线词典未命中该词'
      };
      if (entry) lookupCache.set(key, info);
      return info;
    })();
  }

  function handleLessonWordSelected(word: string) {
    const key = word.toLowerCase();
    if (checkedWords.has(key)) return;
    checkedWords.add(key);
    void callLib('getSavedWord', key).then((saved) => {
      if (!saved || savedWords.includes(key)) return;
      savedWords = [...savedWords, key];
    });
  }

  function speakLessonWord(word: string) {
    try {
      void androidBridge.speakEnglish(word, { voiceId: 'ljspeech' }).catch(() => {});
    } catch {
      // ignore speak errors
    }
  }

  async function toggleLessonVocab(word: string, next: boolean) {
    const key = word.toLowerCase();
    if (!next) {
      await callLib('unsaveWord', key);
      savedWords = savedWords.filter((item) => item !== key);
      return;
    }
    let entry = lookupEntries.get(key) ?? null;
    if (!entry) {
      const res = (await callLib('lookup', word)) as { entry?: DictEntry | null } | undefined;
      entry = res?.entry ?? null;
      if (entry) lookupEntries.set(key, entry);
    }
    if (!entry) return;
    await callLib('saveWord', entry, {
      articleId: '',
      articleTitle: activeSession?.title ?? '',
      sentence: '',
      addedAt: Date.now()
    });
    if (!savedWords.includes(key)) savedWords = [...savedWords, key];
    checkedWords.add(key);
  }

  function closeWorkspace() {
    const session = activeSession;
    stopRecordingPoll();
    if (session) {
      upsertBaseSession(
        session,
        workspaceSegments,
        workspacePhotos,
        workspaceAnchors,
        contentDurationMs({
          segments: workspaceSegments,
          photos: workspacePhotos,
          anchors: workspaceAnchors
        })
      );
      expandedSessionId = session.sessionId;
      void refreshSessionAssets();
      void androidBridge
        .stopClassRecording()
        .catch(() => null)
        .then(() => androidBridge.getClassRecordingState().catch(() => null))
        .then((state) => {
          if (state?.key === session.sessionId && state.segments?.length) {
            const record = lessonSessionStore.get(session.sessionId);
            if (record) {
              lessonSessionStore.upsert({
                sessionId: session.sessionId,
                spaceId: record.spaceId,
                ...(record.lessonId ? { lessonId: record.lessonId } : {}),
                title: record.title,
                startedAt: record.startedAt,
                endedAt: record.endedAt ?? Date.now(),
                durationMs: Math.max(record.durationMs, state.elapsedSec * 1000),
                segments: record.segments,
                photos: record.photos,
                anchors: record.anchors,
                audioPaths: state.segments.map((item) => item.url)
              });
            }
          }
          void refreshSessionAssets();
          void refreshPendingCount();
        });
    }
    resetAsrPipeline();
    activeSession = null;
    workspaceSegments = [];
    workspacePhotos = [];
    workspaceAnchors = [];
    workspaceChannel = 'companion';
    transcriptHint = '';
    onImmersiveChange?.(false);
    detailOpen = false;
  }

  function toggleSession(id: string) {
    androidBridge.haptic('selection');
    expandedSessionId = expandedSessionId === id ? null : id;
  }

  function openSessionFromLesson(sessionId: string) {
    androidBridge.haptic('selection');
    expandedSessionId = sessionId;
    requestAnimationFrame(() => {
      const target = Array.from(document.querySelectorAll<HTMLElement>('[data-session-id]')).find(
        (node) => node.dataset.sessionId === sessionId
      );
      target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
  }

  function sessionsForLesson(lessonId: string) {
    return sessionViews.filter((item) => item.lessonId === lessonId);
  }

  function startClass(space: StudySpace) {
    androidBridge.haptic('tap');
    onNavigate(`lesson/${space.id}`);
    openWorkspace(space, null);
  }

  function openLesson(space: StudySpace, lesson: Lesson) {
    androidBridge.haptic('tap');
    openWorkspace(space, lesson);
  }

  function openMaterial(material: ArticleSummary) {
    androidBridge.haptic('tap');
    onNavigate(`read/${material.id}`);
  }

  function askIce(space: StudySpace) {
    androidBridge.haptic('tap');
    onOpenIce({ prompt: `帮我看看《${space.name}》这节课该怎么听重点`, label: '课程' });
  }

  function formatDate(value: string | number | undefined): string {
    if (value === undefined || value === null || value === '') return '';
    const date = typeof value === 'number' ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '';
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

</script>

<div
  class="m-view m-courses m-page"
  class:is-workspace={Boolean(activeSession)}
  data-view="courses"
  data-form-factor={formFactor}
  data-margin={margin}
  data-columns={columns}
  data-has-side-pane={isLandscape ? 'true' : 'false'}
>
  {#if activeSession}
    <div class="m-workspace-host" data-workspace="lesson-workspace">
      <MobileLessonWorkspace
        {formFactor}
        title={activeSession.title}
        subtitle={activeSession.subtitle}
        materials={workspaceMaterials}
        sessionId={activeSession.sessionId}
        bind:segments={workspaceSegments}
        bind:photos={workspacePhotos}
        bind:anchors={workspaceAnchors}
        bind:channel={workspaceChannel}
        transcriptHint={transcriptHint}
        {savedWords}
        resolveLookup={resolveLessonLookup}
        onWordSelected={handleLessonWordSelected}
        onSpeakWord={speakLessonWord}
        onToggleVocab={toggleLessonVocab}
        onBack={closeWorkspace}
        onEndClass={handleWorkspaceEndClass}
        onRefreshOverview={handleWorkspaceRefreshOverview}
        onChannelChange={handleWorkspaceChannelChange}
        onOpenMaterial={(material) => {
          onNavigate(`read/${material.id}`);
        }}
        onAskIce={(context) => onOpenIce(context)}
      />
    </div>
  {:else}
    <header class="m-courses-head">
      <h1 class="m-page-title">课程</h1>
      {#if isTablet && spaces.length > 0}
        <button
          type="button"
          class="m-head-ghost m-pressable"
          data-action="ask-ice-courses"
          onclick={() => {
            if (selectedSpace) askIce(selectedSpace);
            else {
              androidBridge.haptic('tap');
              onOpenIce({ prompt: '看看我的课程，今天该先上哪一门', label: '课程' });
            }
          }}
        >
          <Icon name="sparkles" size={15} />
          <span>问 Ice</span>
        </button>
      {/if}
    </header>

    <div class="m-courses-layout" class:m-list-detail={isLandscape && spaces.length > 0}>
      {#if listVisible}
        <section
          class="m-course-master"
          data-master-pane={isLandscape ? 'courses' : undefined}
          aria-label="课程列表"
        >
          {#if loading}
            <div class="m-state-card m-card" data-state="loading">
              <span class="m-state-loading-dots" aria-hidden="true">
                <span></span><span></span><span></span>
              </span>
              <p>正在读取课程…</p>
            </div>
          {:else if spaces.length === 0}
            <div class="m-state-card m-card m-empty-course-card" data-state="empty-courses">
              <span class="m-empty-art" aria-hidden="true">
                <svg viewBox="0 0 112 84" fill="none">
                  <rect x="10" y="26" width="58" height="42" rx="12" fill="var(--m-accent-wash)" transform="rotate(-9 39 47)" />
                  <rect x="46" y="24" width="56" height="42" rx="12" fill="var(--art-card)" stroke="var(--art-stroke)" transform="rotate(7 74 45)" />
                  <rect x="24" y="14" width="64" height="46" rx="13" fill="var(--art-card)" stroke="var(--art-stroke)" stroke-width="1.5" />
                  <rect x="35" y="25" width="11" height="11" rx="3.5" fill="var(--m-accent)" />
                  <rect x="52" y="26.5" width="24" height="4" rx="2" fill="var(--art-stroke)" />
                  <rect x="52" y="34.5" width="16" height="4" rx="2" fill="var(--art-line)" />
                  <rect x="35" y="45" width="41" height="4" rx="2" fill="var(--art-line)" />
                  <path d="M92 10l2.2 5.3 5.3 2.2-5.3 2.2L92 25l-2.2-5.3L84.5 17.5l5.3-2.2L92 10Z" fill="var(--m-accent)" />
                  <circle cx="20" cy="13" r="3" fill="var(--art-stroke)" />
                </svg>
              </span>
              <div class="m-empty-copy">
                <p class="m-state-title">还没有课程</p>
                <p class="m-state-sub">
                  连接电脑伴侣同步课程与课件，或让 Ice 帮你先搭好学期课表。
                </p>
              </div>
              <div class="m-empty-actions">
                <button
                  type="button"
                  class="m-empty-action is-primary m-pressable"
                  onclick={() => {
                    androidBridge.haptic('selection');
                    onNavigate('sync');
                  }}
                >
                  <Icon name="sync" size={18} />
                  <span>连接电脑同步</span>
                </button>
                <button
                  type="button"
                  class="m-empty-action m-pressable"
                  onclick={() => {
                    androidBridge.haptic('tap');
                    onOpenIce({ prompt: '帮我规划这学期的课程', label: '课程' });
                  }}
                >
                  <Icon name="sparkles" size={18} />
                  <span>让 Ice 帮我规划</span>
                </button>
              </div>
            </div>
          {:else}
            <div class="m-course-grid" data-course-grid="true" data-columns={columns}>
              {#each spaces as space (space.id)}
                {@const openTaskCount = openTasksFor(space.id).length}
                <button
                  type="button"
                  class="m-course-card m-card m-pressable"
                  class:is-selected={space.id === selectedId}
                  aria-pressed={space.id === selectedId}
                  data-course-id={space.id}
                  onclick={() => selectCourse(space)}
                >
                  <span class="course-identity">
                    <span class="m-course-name">{space.name}</span>
                    {#if !isLandscape && space.description}
                      <span class="m-course-desc">{space.description}</span>
                    {/if}
                    {#if !isLandscape && space.notes}
                      <span class="m-course-note" data-course-note-preview={space.id}>
                        <Icon name="note" size={13} />
                        <span>{space.notes}</span>
                      </span>
                    {/if}
                    <span class="m-course-meta">
                      <span>{CATEGORY_LABELS[space.category] ?? space.category}</span>
                      {#if space.examDate}
                        <span>· 考试 {formatDate(space.examDate)}</span>
                      {/if}
                      {#if openTaskCount > 0}
                        <span class="m-course-task-count">待办 {openTaskCount}</span>
                      {/if}
                    </span>
                  </span>
                  {#if !isLandscape}
                    <span class="m-material-arrow" aria-hidden="true">
                      <Icon name="chevron-down" size={16} />
                    </span>
                  {/if}
                </button>
              {/each}
            </div>
          {/if}
        </section>
      {/if}

      {#if detailVisible && selectedSpace}
        <section
          class="m-course-detail"
          data-detail-pane={isLandscape ? 'courses' : undefined}
          data-detail-for={selectedSpace.id}
          aria-label="课程详情"
        >
          {#if !isLandscape}
            <button type="button" class="m-back-btn m-pressable" onclick={backToList}>
              <Icon name="back" size={16} />
              <span>返回课程列表</span>
            </button>
          {/if}

          <div class="m-detail-head m-card">
            <div class="m-detail-title-row">
              <div class="m-detail-heading">
                <h2 class="m-detail-title">{selectedSpace.name}</h2>
                <p class="m-detail-meta">
                  {CATEGORY_LABELS[selectedSpace.category] ?? selectedSpace.category}
                  {#if selectedSpace.examDate} · 考试 {formatDate(selectedSpace.examDate)}{/if}
                </p>
              </div>
            </div>
            {#if selectedSpace.description}
              <p class="m-detail-desc">{selectedSpace.description}</p>
            {/if}

            <button
              type="button"
              class="m-start-class m-pressable"
              data-action="start-class"
              onclick={() => startClass(selectedSpace)}
            >
              <Icon name="mic" size={18} />
              <span>{isLandscape ? '开始上课' : '一键开始上课'}</span>
            </button>

            <ul
              class="m-capture-list"
              data-capture-mode={isTablet ? 'tablet-materials-live-photo' : 'phone-recording-camera'}
            >
              <li class="m-capture-chip" data-capture="record">
                <span>{isTablet ? '实时转写' : '实时录音转文字'}</span>
              </li>
              <li class="m-capture-chip" data-capture="camera">
                <span>{isTablet ? '拍照' : '一键拍板书'}</span>
              </li>
              {#if isTablet}
                <li class="m-capture-chip" data-capture="materials">
                  <span>展示资料</span>
                </li>
              {/if}
            </ul>

            {#if isPhone}
              <p class="m-phone-focus-note" data-phone-focus-note="true">
                开课即自动录音，随时拍板书。
              </p>
            {/if}
          </div>

          <section class="m-course-brief" aria-label="课程任务与备注" data-course-brief>
            <div class="m-brief-card m-card" data-course-tasks>
              <div class="m-pane-head">
                <div>
                  <h3 class="m-pane-title">短期任务</h3>
                  <p class="m-pane-sub">作业、小测、要交的材料</p>
                </div>
                {#if selectedOpenTasks.length > 0}
                  <span class="m-pane-count">待办 {selectedOpenTasks.length}</span>
                {/if}
              </div>

              <form
                class="m-task-add"
                onsubmit={(e) => {
                  e.preventDefault();
                  void addCourseTask();
                }}
              >
                <input
                  type="text"
                  class="m-task-input"
                  placeholder="例如：第三章习题、周五交实验报告"
                  aria-label="添加短期任务"
                  bind:value={newTaskTitle}
                />
                <input
                  type="date"
                  class="m-task-date"
                  aria-label="任务截止日期"
                  bind:value={newTaskDue}
                />
                <button
                  type="submit"
                  class="m-task-add-btn m-pressable"
                  data-action="add-course-task"
                  disabled={addingTask || !newTaskTitle.trim()}
                >
                  <Icon name="plus" size={15} />
                  <span>{addingTask ? '添加中…' : '添加'}</span>
                </button>
              </form>

              {#if taskError}
                <p class="m-brief-msg is-error" role="alert">{taskError}</p>
              {/if}
              {#if taskNotice}
                <p class="m-brief-msg" role="status">{taskNotice}</p>
              {/if}

              {#if selectedOpenTasks.length === 0}
                <p class="m-pane-empty">暂无短期任务。作业、小测或要交的材料都可以记在这里。</p>
              {:else}
                <ul class="m-task-list">
                  {#each selectedOpenTasks as task (task.id)}
                    {@const due = taskDueMeta(task)}
                    {@const busy = taskBusyIds.has(task.id)}
                    <li class="m-task-row" data-course-task-id={task.id}>
                      <button
                        type="button"
                        class="m-task-check m-pressable"
                        aria-label={`完成任务：${task.title}`}
                        aria-pressed="false"
                        disabled={busy}
                        onclick={() => void toggleCourseTask(task)}
                      >
                        <span aria-hidden="true"></span>
                      </button>
                      <span class="m-task-copy">
                        <span class="m-task-title">{task.title}</span>
                        <span class="m-task-meta">
                          <span class="m-task-due" data-tone={due.tone}>{due.label}</span>
                          <span class="m-task-prio" data-prio={task.priority}>
                            {task.priority === 1 ? '高优先' : task.priority === 2 ? '中优先' : '低优先'}
                          </span>
                        </span>
                      </span>
                    </li>
                  {/each}
                </ul>
                {#if selectedDoneCount > 0}
                  <p class="m-task-done-note">已完成 {selectedDoneCount} 项</p>
                {/if}
              {/if}
            </div>

            <div class="m-brief-card m-card" data-course-notes>
              <div class="m-pane-head">
                <div>
                  <h3 class="m-pane-title">老师备注</h3>
                  <p class="m-pane-sub">考试范围、提交要求、注意事项</p>
                </div>
              </div>
              {#if selectedSpace.notes}
                <p class="m-notes-text" data-notes-content>{selectedSpace.notes}</p>
              {:else}
                <p class="m-pane-empty">还没有老师交代的事项。可在电脑端课程里写备注，会同步显示在这里。</p>
              {/if}
            </div>
          </section>

          <div class="m-detail-split">
          {#if isTablet}
            <section class="m-materials-pane m-card" data-materials-pane="true" aria-label="课程资料">
              <div class="m-pane-head">
                <h3 class="m-pane-title">展示资料</h3>
                {#if activeMaterials.length > 0}
                  <span class="m-pane-count">{activeMaterials.length} 份</span>
                {/if}
              </div>

              {#if detailLoading}
                <p class="m-pane-empty">正在读取资料…</p>
              {:else if activeMaterials.length === 0}
                <p class="m-pane-empty">暂无资料，可在电脑端同步或导入。</p>
              {:else}
                <div class="m-material-list">
                  {#each activeMaterials as material (material.id)}
                    <button
                      type="button"
                      class="m-material-row m-pressable"
                      data-material-id={material.id}
                      onclick={() => openMaterial(material)}
                    >
                      <span class="m-material-body">
                        <span class="m-material-title">{material.title}</span>
                        <span class="m-material-kind">
                          {material.kind.toUpperCase()}{#if material.pageCount} · {material.pageCount} 页{/if}
                        </span>
                      </span>
                      <span class="m-material-arrow" aria-hidden="true">
                        <Icon name="chevron-down" size={16} />
                      </span>
                    </button>
                  {/each}
                </div>
              {/if}
            </section>
          {:else if isPhone && !detailLoading && activeMaterials.length}
            <section class="m-handouts m-card" aria-label="课前资料">
              <h3 class="m-pane-title">课前资料</h3>
              {#snippet handout(item: ArticleSummary)}
                <button type="button" class="m-pressable" data-phone-handout={item.id}
                  onclick={() => openMaterial(item)}>
                  <span>{item.title}</span>
                  <span class="m-material-arrow" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
                </button>
              {/snippet}
              {@render handout(activeMaterials[0])}
              {#if activeMaterials.length > 1}
                {#key selectedSpace.id}
                  <details>
                    <summary>其他资料（{activeMaterials.length - 1}）</summary>
                    {#each activeMaterials.slice(1) as item (item.id)}
                      {@render handout(item)}
                    {/each}
                  </details>
                {/key}
              {/if}
            </section>
          {/if}

          <section class="m-lessons-pane m-card" aria-label="课次">
            <div class="m-pane-head">
              <h3 class="m-pane-title">课次</h3>
              {#if activeLessons.length > 0}
                <span class="m-pane-count">{activeLessons.length} 讲</span>
              {/if}
            </div>

            {#if detailLoading}
              <p class="m-pane-empty">正在读取课次…</p>
            {:else if activeLessons.length === 0}
              <div class="m-lessons-empty">
                <p class="m-pane-empty">下课后，在这里回看转写和板书。</p>
                {#if !isLandscape}
                <button
                  type="button"
                  class="m-primary-btn m-pressable"
                  onclick={() => startClass(selectedSpace)}
                >
                  <Icon name="mic" size={15} />
                  <span>开始第一讲</span>
                </button>
                {/if}
              </div>
            {:else}
              <div class="m-lesson-list">
                {#each activeLessons as lesson (lesson.id)}
                  <button
                    type="button"
                    class="m-lesson-row m-pressable"
                    data-lesson-id={lesson.id}
                    aria-expanded={expandedLessonId === lesson.id}
                    onclick={() => toggleReview(lesson.id)}
                  >
                    <span class="m-lesson-main">
                      <span class="m-lesson-title">
                        {#if !/^第\s*\d+\s*讲/.test(lesson.title)}第 {lesson.index} 讲 · {/if}{lesson.title}
                      </span>
                      <span class="m-lesson-meta">{formatDate(lesson.date)}</span>
                    </span>
                    <span class="m-lesson-status" data-status={lesson.status}>
                      {#if lesson.status === 'live'}
                        <span class="m-status-dot" aria-hidden="true"></span>
                      {/if}
                      {LESSON_STATUS_LABELS[lesson.status]}
                    </span>
                    <span class="m-lesson-arrow" aria-hidden="true">
                      <Icon name="chevron-down" size={16} />
                    </span>
                  </button>
                  {#if expandedLessonId === lesson.id}
                    {@const notes = lesson.notesMarkdown?.trim()}
                    {@const draft = lesson.draftMarkdown?.trim()}
                    {@const linked = activeMaterials.filter(item => lesson.articleIds?.includes(item.id))}
                    {@const lessonSessions = sessionsForLesson(lesson.id)}
                    <div class="m-review" use:revealReview data-lesson-review={lesson.id}>
                      {#if notes || draft}
                        <strong>{notes ? '课堂笔记' : '草稿 · 未确认'}</strong>
                        <p>{notes || draft}</p>
                      {:else}
                        <p>这节课还没有笔记</p>
                      {/if}
                      {#each lessonSessions as item (item.sessionId)}
                        <button
                          type="button"
                          class="m-review-session-link m-pressable"
                          data-open-session={item.sessionId}
                          onclick={() => openSessionFromLesson(item.sessionId)}
                        >
                          <Icon name="mic" size={15} />
                          <span>查看本讲录音与板书</span>
                          <span class="m-review-session-meta">
                            {[item.recordings.length > 0 ? '录音' : '', item.photos.length > 0 ? `板书 ${item.photos.length} 张` : '', item.segments.length > 0 ? `转写 ${item.segments.length} 段` : '暂无转写'].filter(Boolean).join(' · ')}
                          </span>
                        </button>
                      {/each}
                      {#each linked as item (item.id)}
                        <button type="button" class="m-pressable" data-linked-article={item.id}
                          onclick={() => openMaterial(item)}>查看课件 · {item.title}</button>
                      {/each}
                      <button type="button" class="m-pressable" onclick={() => openLesson(selectedSpace, lesson)}>
                        继续上课并录音
                      </button>
                    </div>
                  {/if}
                {/each}
              </div>
            {/if}
          </section>
          </div>

          <section class="m-sessions-pane m-card" data-sessions-pane aria-label="课堂记录">
            <div class="m-pane-head">
              <div>
                <h3 class="m-pane-title">课堂记录</h3>
                <p class="m-pane-sub">录下的语音、板书照片和转写文字都在这里回看</p>
              </div>
              {#if pendingCount > 0}
                <button
                  type="button"
                  class="m-session-backfill m-pressable"
                  data-action="backfill-recordings"
                  disabled={backfillBusy}
                  onclick={() => {
                    androidBridge.haptic('tap');
                    void backfillPendingRecordings({ spaceId: selectedSpace.id });
                  }}
                >
                  {backfillBusy ? '补转中…' : `补转离线录音（${pendingCount}）`}
                </button>
              {:else if sessionViews.length > 0}
                <span class="m-pane-count">{sessionViews.length} 节</span>
              {/if}
            </div>
            {#if sessionViews.length === 0}
              <p class="m-pane-empty">
                还没有课堂记录。点「一键开始上课」后会自动录音，拍下的板书和转写也会保存在这里。
              </p>
            {:else}
              <div class="m-session-list">
                {#each sessionViews as item (item.sessionId)}
                  <MobileLessonSessionCard
                    session={item}
                    expanded={expandedSessionId === item.sessionId}
                    onToggle={() => toggleSession(item.sessionId)}
                  />
                {/each}
              </div>
            {/if}
          </section>
        </section>
      {/if}
    </div>
  {/if}
</div>

<style>
  .m-courses {
    padding-top: var(--m-space-2);
    overflow-x: clip;
    padding-bottom: var(--m-space-4);
  }

  .m-courses.is-workspace {
    padding: 0;
    overflow: hidden;
  }

  .m-workspace-host {
    position: fixed;
    inset: 0;
    z-index: 130;
    background: var(--m-bg);
    animation: m-workspace-in var(--m-dur-smooth) var(--m-ease-smooth) both;
  }

  .m-courses-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--m-space-4);
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
  }

  .m-courses[data-form-factor='tablet-landscape'] .m-courses-head {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-page-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.18;
    color: var(--m-ink);
  }

  .m-head-ghost {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }

  .m-courses-layout {
    max-width: 1080px;
    margin-inline: auto;
    min-width: 0;
  }

  .m-courses[data-form-factor='tablet-landscape'] .m-courses-layout {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-course-master {
    min-width: 0;
  }

  .m-course-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .m-courses[data-form-factor='tablet-portrait'] .m-course-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .m-course-card {
    position: relative;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: var(--card-gap);
    padding: var(--card-inset);
    min-height: 72px;
    cursor: pointer;
    text-align: left;
    color: var(--m-ink);
    min-width: 0;
    background: var(--m-surface);
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
    transition:
      border-color 160ms ease,
      background-color 160ms ease;
  }

  .m-course-card.is-selected {
    border-color: var(--m-accent);
    background: color-mix(in srgb, var(--m-accent-wash) 44%, var(--m-surface));
    box-shadow: inset 3px 0 0 var(--m-accent);
  }

  .m-course-name {
    font-size: var(--m-type-body);
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .m-course-desc {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.48;
    display: -webkit-box;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .m-course-meta {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-course-task-count {
    padding: 1px 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-weight: 600;
  }

  .m-course-note {
    display: flex;
    align-items: flex-start;
    gap: 5px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.45;
    min-width: 0;
  }

  .m-course-note :global(svg) {
    flex: none;
    margin-top: 0;
    color: var(--m-ink-3);
  }

  .m-course-note span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-course-brief {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .m-brief-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
    min-width: 0;
  }

  .m-task-add {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    align-items: center;
  }

  .m-task-input,
  .m-task-date {
    min-height: 40px;
    padding: 0 12px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    min-width: 0;
  }

  .m-task-date {
    grid-column: 1 / 2;
    width: 100%;
  }

  .m-task-add-btn {
    grid-column: 2 / 3;
    grid-row: 1 / 3;
    align-self: stretch;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 40px;
    padding: 0 14px;
    border: none;
    border-radius: var(--m-radius-control);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-task-add-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .m-brief-msg {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-primary);
  }

  .m-brief-msg.is-error {
    color: var(--m-danger);
  }

  .m-task-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .m-task-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 0;
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .m-task-row:first-child {
    border-top: none;
    padding-top: 2px;
  }

  .m-task-check {
    flex: none;
    width: 24px;
    height: 24px;
    margin-top: 0;
    border-radius: 7px;
    border: 1.5px solid var(--m-accent-soft);
    background: var(--m-surface);
    display: grid;
    place-items: center;
    cursor: pointer;
  }

  .m-task-check span {
    width: 9px;
    height: 9px;
    border-radius: 2px;
    background: transparent;
  }

  .m-task-check:disabled {
    opacity: 0.5;
  }

  .m-task-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .m-task-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .m-task-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-task-due {
    font-weight: 600;
  }

  .m-task-due[data-tone='overdue'] {
    color: var(--m-danger);
  }

  .m-task-due[data-tone='today'] {
    color: var(--m-warning);
  }

  .m-task-due[data-tone='soon'] {
    color: var(--m-primary);
  }

  .m-task-prio {
    padding: 0 6px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
  }

  .m-task-prio[data-prio='1'] {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-task-prio[data-prio='2'] {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-task-done-note {
    margin: 0;
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-rule);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-notes-text {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font-size: var(--m-type-body);
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .m-empty-actions {
    width: 100%;
    max-width: 300px;
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .m-empty-action {
    flex: 1 1 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    min-height: 50px;
    padding: 0 20px;
    border-radius: var(--m-radius-pill);
    border: var(--m-hairline) solid transparent;
    font-family: inherit;
    font-size: var(--m-type-body);
    font-weight: 600;
    letter-spacing: 0.015em;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
  }

  .m-empty-action :global(svg) {
    flex-shrink: 0;
  }

  .m-empty-action.is-primary {
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    box-shadow: var(--m-btn-primary-shadow);
  }

  .m-empty-action:not(.is-primary) {
    background: rgba(255, 255, 255, 0.86);
    color: var(--m-primary);
    border-color: rgba(19, 57, 106, 0.12);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.95),
      0 6px 16px -10px rgba(19, 57, 106, 0.28);
  }

  .m-empty-action:not(.is-primary):active {
    background: var(--m-surface);
  }

  :global(html[data-theme='dark']) .m-empty-action:not(.is-primary) {
    background: rgba(36, 48, 64, 0.86);
    border-color: rgba(148, 163, 184, 0.2);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      0 6px 16px -10px rgba(0, 0, 0, 0.5);
  }

  @media (min-width: 600px) {
    .m-empty-actions {
      max-width: 380px;
      flex-direction: row;
    }
  }

  .m-detail-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }

  .m-courses[data-form-factor='tablet-landscape'] .m-detail-split {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 332px), 1fr));
  }

  .m-state-card {
    max-width: 560px;
    width: 100%;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--card-gap);
    padding: var(--card-inset);
    font-size: var(--m-type-body);
    color: var(--m-ink-2);
    text-align: center;
  }

  .m-state-card > p {
    margin: 0;
  }

  /* 空课程：晴空微光纸面 + 叠放课表插画 + 等宽双胶囊行动 */
  .m-state-card.m-empty-course-card {
    max-width: 440px;
    gap: 14px;
    padding: 26px 20px 22px;
    overflow: hidden;
    border-color: color-mix(in srgb, var(--m-accent) 14%, var(--m-crystal-border));
    background:
      radial-gradient(120% 90% at 86% -12%, rgba(43, 127, 255, 0.16) 0%, rgba(43, 127, 255, 0) 58%),
      radial-gradient(90% 80% at 6% 112%, rgba(125, 211, 252, 0.18) 0%, rgba(125, 211, 252, 0) 60%),
      linear-gradient(165deg, #ffffff 0%, #f4f9ff 56%, #e8f2ff 100%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.94),
      0 18px 40px -28px rgba(19, 57, 106, 0.42),
      var(--m-card-shadow);
  }

  :global(html[data-theme='dark']) .m-state-card.m-empty-course-card {
    border-color: var(--m-crystal-border);
    background:
      radial-gradient(120% 90% at 86% -12%, rgba(125, 211, 252, 0.12) 0%, rgba(125, 211, 252, 0) 58%),
      radial-gradient(90% 80% at 6% 112%, rgba(43, 127, 255, 0.10) 0%, rgba(43, 127, 255, 0) 60%),
      var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .m-empty-art {
    --art-card: var(--m-surface);
    --art-stroke: var(--m-accent-soft);
    --art-line: var(--m-surface-muted);
    position: relative;
    display: grid;
    place-items: center;
    width: 112px;
    height: 84px;
  }

  :global(html[data-theme='dark']) .m-empty-art {
    --art-card: #1c2836;
    --art-stroke: rgba(125, 211, 252, 0.34);
    --art-line: rgba(148, 163, 184, 0.24);
  }

  .m-empty-art::before {
    content: '';
    position: absolute;
    inset: -10px -18px;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--m-accent) 16%, transparent) 0%, transparent 68%);
    pointer-events: none;
  }

  .m-empty-art svg {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: visible;
    filter: drop-shadow(0 12px 16px rgba(19, 57, 106, 0.14));
    animation: m-empty-float 5.2s var(--m-ease-gentle) infinite;
  }

  :global(html[data-theme='dark']) .m-empty-art svg {
    filter: drop-shadow(0 12px 16px rgba(0, 0, 0, 0.4));
  }

  @keyframes m-empty-float {
    0%,
    100% {
      transform: translate3d(0, 0, 0);
    }
    50% {
      transform: translate3d(0, -3px, 0);
    }
  }

  .m-empty-copy {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 30ch;
  }

  .m-state-loading-dots {
    display: inline-flex;
    gap: 8px;
  }

  .m-state-loading-dots span {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--m-accent-soft);
    animation: m-dot 1.1s ease-in-out infinite;
  }

  .m-state-loading-dots span:nth-child(2) {
    animation-delay: 0.16s;
  }

  .m-state-loading-dots span:nth-child(3) {
    animation-delay: 0.32s;
  }

  .m-state-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    letter-spacing: -0.012em;
    line-height: 1.3;
    color: var(--m-ink);
  }

  .m-state-sub {
    margin: 0;
    max-width: 30ch;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.6;
  }

  @media (prefers-reduced-motion: reduce) {
    .m-empty-art svg {
      animation: none;
    }
  }

  .m-course-detail {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .m-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    min-height: 38px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-detail-head {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-detail-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .m-detail-heading {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .m-detail-meta {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-detail-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.25;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-detail-desc {
    margin: 0;
    max-width: var(--m-measure-prose);
    font-size: var(--m-type-body);
    color: var(--m-ink-2);
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  /* 2026 Liquid Glass 深海蓝胶囊主行动条（顶棱高光 + 圆润胶囊感） */
  .m-start-class {
    min-height: 48px;
    padding: 0 16px;
    border: none;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: var(--m-type-body);
    font-weight: 500;
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    cursor: pointer;
  }

  .m-capture-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-capture-chip {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .m-phone-focus-note {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-handouts {
    padding: 16px;
    border-radius: 24px;
    display: grid;
    gap: 8px;
    grid-template-columns: minmax(0, 1fr);
  }

  .m-handouts button, .m-handouts summary {
    width: 100%;
    background: transparent;
    color: var(--m-primary);
    font-size: var(--m-type-body);
    text-align: left;
    min-height: 48px;
    cursor: pointer;
    border: none;
    padding: 8px 0;
    overflow-wrap: anywhere;
  }

  .m-handouts button {
    display: flex;
    gap: 8px;
    justify-content: space-between;
    align-items: center;
  }

  .m-handouts summary {
    line-height: 32px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .m-materials-pane,
  .m-lessons-pane {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-pane-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-pane-count {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-pane-empty {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.55;
  }

  .m-lessons-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  /* 桌面旧皮肤单层描边原则：列表行用极细发丝线分隔，不再卡片套卡片 */
  .m-material-list,
  .m-lesson-list {
    display: flex;
    flex-direction: column;
  }

  .m-material-row,
  .m-lesson-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 52px;
    padding: 8px 0;
    border: none;
    border-top: var(--m-hairline) solid var(--m-rule);
    background: transparent;
    color: var(--m-ink);
    cursor: pointer;
    text-align: left;
  }

  .m-material-row:first-child,
  .m-lesson-row:first-child {
    border-top-color: transparent;
    padding-top: 8px;
  }

  .m-material-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
  }

  .m-material-title,
  .m-lesson-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: anywhere;
  }

  .m-material-kind {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-material-arrow,
  .m-lesson-arrow {
    display: inline-flex;
    color: var(--m-ink-3);
    flex-shrink: 0;
  }

  .m-material-arrow { transform: rotate(-90deg); }
  .m-lesson-row[aria-expanded="true"] .m-lesson-arrow { transform: rotate(180deg); }

  .m-lesson-row { scroll-margin-top: 80px; }

  .m-review {
    scroll-margin-bottom: calc(96px + var(--m-safe-bottom));
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 16px;
    border-radius: 8px;
    background: var(--m-accent-wash);
    overflow-wrap: anywhere;
    font-size: var(--m-type-body);
  }

  .m-review strong { color: var(--m-ink-2); font-size: var(--m-type-meta); font-weight: 500; }
  .m-review p { white-space: pre-wrap; margin: 0; line-height: 1.65; }
  .m-review button {
    background: transparent;
    color: var(--m-primary);
    border: none;
    border-top: var(--m-hairline) solid var(--m-rule);
    padding: 8px 0;
    min-height: 48px;
    text-align: left;
    font: inherit;
    cursor: pointer;
  }

  .m-review .m-review-session-link {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-review-session-meta {
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
  }

  .m-sessions-pane {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-pane-sub {
    margin: 8px 0 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-session-backfill {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-session-backfill:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .m-session-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-primary-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-control);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }


  .m-lesson-main {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .m-lesson-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-lesson-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-lesson-status[data-status='live'] {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-lesson-status[data-status='pending'] {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-lesson-status[data-status='organized'] {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  @keyframes m-workspace-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.992);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes m-dot {
    0%,
    100% {
      opacity: 0.35;
      transform: translateY(0);
    }
    50% {
      opacity: 1;
      transform: translateY(-3px);
    }
  }

  .course-identity {
    min-width: 0;
    display: grid;
    gap: 8px;
  }

  @media (min-width: 840px) and (min-aspect-ratio: 23/20) {
    .m-course-grid .m-course-card {
      flex-direction: row;
      align-items: center;
      min-height: 80px;
      background: transparent;
      border: none;
      border-radius: 16px;
      box-shadow: none;
    }
    .m-course-grid .m-course-card.is-selected {
      background: var(--m-surface);
      color: var(--m-primary);
    }
    .m-course-detail .m-card {
      border: none;
      box-shadow: none;
      background: var(--m-surface);
    }
    .m-course-detail .m-detail-head {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
    }
    .m-course-detail .m-start-class { grid-area: 1 / 2; }
    .m-course-detail .m-detail-desc, .m-course-detail .m-capture-list { grid-column: 1 / -1; }
    .m-course-detail .m-capture-list { gap: 16px; }

    .m-courses-layout.m-list-detail {
      grid-template-columns: minmax(0, min(36%, var(--m-side-pane))) minmax(0, 1fr);
      align-items: start;
      gap: var(--m-pane-gap);
    }

    .m-course-brief {
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
      align-items: start;
    }

    .m-course-master {
      position: sticky;
      top: calc(var(--m-safe-top) + 16px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-workspace-host,
    .m-state-loading-dots span {
      animation: none;
    }
  }
</style>
