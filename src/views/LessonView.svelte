<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import MissingOriginal from '../components/MissingOriginal.svelte';
  import Guide from '../components/Guide.svelte';
  import type { Feature } from '../components/tour/tours';
  let repairId = $state('');
  import { untrack } from 'svelte';
  import {
    addLessonAssets,
    confirmLessonNotes,
    createLessonMark,
    deleteLessonAsset,
    deleteLessonMark,
    getLesson,
    getLessonAssetBlob,
    getSpace,
    listArticles,
    listInquiries,
    listLessonAssets,
    listLessonMarks,
    listLessons,
    listLocalModels,
    onArticlesChanged,
    onInquiriesChanged,
    onLessonsChanged,
    onLocalModelsChanged,
    transcribeLessonAudio,
    proofreadTranscript,
    type TranscriptionProgress,
    type ProofreadProgress,
    organizeLesson,
    processLessonAsset,
    saveLastLearningLocation,
    updateLesson,
    updateLessonAsset,
    updateLessonMark,
    type ArticleSummary,
    type ChatCitation,
    type Inquiry,
    type Lesson,
    type LessonAsset,
    type LessonAssetKind,
    type LessonMark,
    type LessonMarkKind,
    type StudySpace
  } from '../lib';
  import { aiReady } from '../components/aiReady';
  import CompanionPanel from '../components/CompanionPanel.svelte';
  import {
    ICE_WORKING_EVENT,
    isIceWorking,
    notifyCompanionPanel,
    registerCompanionPanel,
    registerCompanionToggle
  } from '../components/companionHotkey';
  import { loadCompanionSidebarOpen, saveCompanionSidebarOpen } from '../components/companionPref';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import MaterialPane from '../components/lesson/MaterialPane.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';
  import StudyBrowserPanel from '../components/study-browser/StudyBrowserPanel.svelte';
  import { browserTaskIdFor } from '../components/study-browser/task';

  interface Props {
    lessonId: string;
    chatSessionId?: string;
    mode?: 'sprint';
    returnExamId?: string | null;
    onReturnExam?: () => void;
    onBack: (spaceId: string) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings: (focus?: 'ai') => void;
    onNavigate: (hash: string) => void;
  }

  let {
    lessonId,
    chatSessionId,
    mode,
    returnExamId,
    onReturnExam,
    onBack,
    onOpenArticle,
    onGoSettings,
    onNavigate
  }: Props = $props();

  type Pane = 'live' | 'assets' | 'board' | 'notes' | 'web';
  /** Fixed panes plus one tab per opened course material ("m:<articleId>"). */
  type PaneId = Pane | `m:${string}`;
  const PANES: { id: Pane; label: string; icon: IconName }[] = [
    { id: 'live', label: '课中', icon: 'lesson' },
    { id: 'assets', label: '课后素材', icon: 'upload' },
    { id: 'board', label: '板书对照', icon: 'image' },
    { id: 'notes', label: '课堂笔记', icon: 'note' },
    { id: 'web', label: '网页资料', icon: 'compass' }
  ];

  const MARK_KINDS: { id: LessonMarkKind; label: string }[] = [
    { id: 'revisit', label: '回头再看' },
    { id: 'confused', label: '没听懂' },
    { id: 'important', label: '老师强调' }
  ];

  const KIND_LABEL: Record<LessonAssetKind, string> = {
    board: '板书', photo: '照片', audio: '录音', transcript: '转写', slides: '课件', file: '文件'
  };

  let lesson = $state<Lesson | null>(null);
  let space = $state<StudySpace | null>(null);
  let siblings = $state<Lesson[]>([]);
  let assets = $state<LessonAsset[]>([]);
  let marks = $state<LessonMark[]>([]);
  let inquiries = $state<Inquiry[]>([]);
  let materials = $state<ArticleSummary[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let pane = $state<PaneId | null>(null);
  // Materials opened as tabs inside the lesson, the pane shown side by side, and each tab's page.
  let openMats = $state<string[]>([]);
  let split = $state<PaneId | null>(null);
  let matPages = $state<Record<string, number>>({});
  let matSelection = $state<{ id: string; text: string } | null>(null);
  let browserSelection = $state<{ text: string; source: string; title: string } | null>(null);
  // Laptops (1280–1440px) keep the rail open by default; narrower screens fold it away.
  let showRail = $state(typeof window === 'undefined' || window.innerWidth >= 1200);
  let showCompanion = $state((!isIceWorking() && loadCompanionSidebarOpen('lesson')) || Boolean(untrack(() => chatSessionId)));
  function setCompanionOpen(next: boolean) {
    showCompanion = next;
    saveCompanionSidebarOpen('lesson', next);
    notifyCompanionPanel(next);
    if (next) announceSubview('lessonCompanion');
  }
  $effect(() => registerCompanionToggle(() => setCompanionOpen(!showCompanion)));
  $effect(() => registerCompanionPanel({ isOpen: () => showCompanion, setOpen: (open) => setCompanionOpen(open) }));
  $effect(() => notifyCompanionPanel(showCompanion));
  $effect(() => {
    if (typeof window === 'undefined') return;
    const onIceWorking = (event: Event) => {
      if ((event as CustomEvent<{ active?: boolean }>).detail?.active) showCompanion = false;
    };
    window.addEventListener(ICE_WORKING_EVENT, onIceWorking);
    return () => window.removeEventListener(ICE_WORKING_EVENT, onIceWorking);
  });
  $effect(() => {
    if (typeof window === 'undefined') return;
    const onBrowserCommand = (event: Event) => {
      if ((event as CustomEvent<{ action?: string }>).detail?.action === 'open') pane = 'web';
    };
    window.addEventListener('ice-study-browser-command', onBrowserCommand);
    return () => window.removeEventListener('ice-study-browser-command', onBrowserCommand);
  });
  // Deep links (?chat=<sessionId>) always expand the companion panel to show the conversation.
  $effect(() => {
    if (chatSessionId) showCompanion = true;
  });
  let notice = $state('');
  let error = $state('');

  let markKind = $state<LessonMarkKind>('revisit');
  let markText = $state('');

  let dragging = $state(false);
  let uploading = $state(false);
  let assetInput = $state<HTMLInputElement | null>(null);
  let processing = $state<Record<string, boolean>>({});

  let boardId = $state<string | null>(null);
  let boardUrl = $state<string | null>(null);
  let boardText = $state('');
  let boardDirty = $state(false);
  let boardPreview = $state(false);

  let organizing = $state(false);
  let draft = $state('');
  let editingNotes = $state(false);
  let notesText = $state('');
  let organizeAbort: AbortController | null = null;
  let editingTitle = $state(false);
  let titleText = $state('');

  let matTitle = $derived(Object.fromEntries(materials.map((m) => [m.id, m.title])) as Record<string, string>);
  // Tabs of materials that were deleted meanwhile simply disappear.
  let matTabs = $derived(openMats.filter((id) => matTitle[id] !== undefined));
  let defaultPane = $derived<Pane>(lesson?.status === 'organized' ? 'notes' : lesson?.status === 'pending' ? 'assets' : 'live');
  let activePane = $derived<PaneId>(pane && isOpen(pane) ? pane : defaultPane);
  let splitPane = $derived<PaneId | null>(split && split !== activePane && isOpen(split) ? split : null);
  let touchedMat = $state<string | null>(null);
  /** The material the AI should know about: the one in front, else the one beside it. */
  let focusMat = $derived.by(() => {
    const visible = [matId(activePane), splitPane ? matId(splitPane) : null].filter((x): x is string => x !== null);
    // Two materials side by side: follow the one the user last clicked, paged or selected in.
    return touchedMat && visible.includes(touchedMat) ? touchedMat : (visible[0] ?? null);
  });

  let companionContext = $derived.by(() => {
    if ((activePane === 'web' || splitPane === 'web') && browserSelection) {
      const sel = browserSelection.text.replace(/\s+/g, ' ');
      return `网页摘录《${browserSelection.title}》${sel ? ` · 选中「${sel.length > 24 ? `${sel.slice(0, 24)}…` : sel}」` : ''}`;
    }
    if (!focusMat) return '本课程的笔记、板书、转写与课件，回答会标出处';
    const p = matPages[focusMat];
    const sel = matSelection?.id === focusMat ? matSelection.text.replace(/\s+/g, ' ') : '';
    return `《${matTitle[focusMat] ?? '课件'}》${p ? ` 第 ${p} 页` : ''}${sel ? ` · 选中「${sel.length > 24 ? `${sel.slice(0, 24)}…` : sel}」` : ''}`;
  });

  function matId(id: PaneId): string | null {
    return id.startsWith('m:') ? id.slice(2) : null;
  }

  function isOpen(id: PaneId): boolean {
    const m = matId(id);
    return m === null || matTabs.includes(m);
  }

  function paneLabel(id: PaneId): string {
    const m = matId(id);
    return m ? (matTitle[m] ?? '课件') : (PANES.find((p) => p.id === id)?.label ?? '');
  }

  function openMaterial(id: string) {
    if (materials.find(m => m.id === id)?.readability === 'missing-original') { repairId = id; return; }
    if (!openMats.includes(id)) openMats = [...openMats, id];
    const tab: PaneId = `m:${id}`;
    // Already shown beside the main pane: leave the layout alone.
    if (splitPane === tab) return;
    pane = tab;
  }

  function closeMaterial(id: string) {
    const tab: PaneId = `m:${id}`;
    openMats = openMats.filter((m) => m !== id);
    if (pane === tab) pane = null;
    if (split === tab) split = null;
    if (matSelection?.id === id) matSelection = null;
  }

  /** Brings a pane into view; if it is already the side-by-side one, the layout stays. */
  function showPane(id: PaneId) {
    if (splitPane !== id) pane = id;
  }

  /** W3: a source the AI cited. Everything of this lesson opens in place; other lessons navigate. */
  function openCitation(c: ChatCitation) {
    if (c.articleId) {
      const id = c.articleId;
      if (matTitle[id] === undefined) { onOpenArticle(id, c.page); return; }
      openMaterial(id);
      if (c.page) matPages = { ...matPages, [id]: c.page };
      touchedMat = id;
      return;
    }
    if (c.lessonId && c.lessonId !== lesson?.id) { onNavigate(`/lessons/${encodeURIComponent(c.lessonId)}`); return; }
    if (c.source === 'board') {
      if (c.assetId) boardId = c.assetId;
      showPane('board');
    } else if (c.source === 'transcript') {
      showPane('assets');
    } else {
      showPane('notes');
    }
  }

  /** Marks each citation as belonging to this lesson, this course, or another course (read-only). */
  function citationTag(c: ChatCitation): string {
    if (c.lessonId) {
      if (c.lessonId === lesson?.id) return '本讲';
      if (siblings.some((s) => s.id === c.lessonId)) return '同课其他讲';
      return '跨课引用';
    }
    if (c.articleId) {
      if (lesson?.articleIds.includes(c.articleId)) return '本讲课件';
      if (materials.some((m) => m.id === c.articleId)) return '本课程资料';
      return '跨课引用';
    }
    return '本讲';
  }

  /** Candidates for the right-hand side: everything except what is already in front. */
  let splitChoices = $derived<PaneId[]>([...PANES.map((p) => p.id), ...matTabs.map((id) => `m:${id}` as const)]
    .filter((id) => id !== activePane));

  function toggleSplit() {
    if (splitPane) { split = null; return; }
    // A material in front pairs naturally with the notes or the board; notes pair with a material.
    const preferred: PaneId[] = matId(activePane)
      ? [boards.length ? 'board' : 'notes', 'notes']
      : matTabs.map((id) => `m:${id}` as const);
    split = preferred.find((id) => splitChoices.includes(id)) ?? splitChoices[0] ?? null;
    // Two columns need the room; the rail is one click away.
    if (split) showRail = false;
  }

  let paneSubviewTour: Feature | null = $derived(
    activePane === 'live'
      ? 'lessonLive'
      : activePane === 'assets'
        ? 'lessonAssets'
        : activePane === 'board'
          ? 'lessonBoard'
          : activePane === 'notes'
            ? 'lessonNotes'
            : activePane === 'web'
              ? 'lessonWeb'
              : null
  );
  let guideTourId: Feature = $derived(splitPane ? 'lessonSplit' : (paneSubviewTour ?? 'lesson'));
  $effect(() => {
    if (paneSubviewTour) announceSubview(paneSubviewTour);
  });
  let lastLessonSplit = $state(false);
  $effect(() => {
    const on = Boolean(splitPane);
    if (on && !lastLessonSplit) announceSubview('lessonSplit');
    lastLessonSplit = on;
  });

  // Each lesson remembers its open tabs, side-by-side pane and pages.
  const tabsKey = (id: string) => `lo.lessonTabs.${id}`;
  let restoredFor = $state<string | null>(null);
  $effect(() => {
    const id = lessonId;
    untrack(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(tabsKey(id)) ?? 'null') as
          { open?: string[]; active?: PaneId | null; split?: PaneId | null; pages?: Record<string, number> } | null;
        openMats = Array.isArray(saved?.open) ? saved.open.filter((x) => typeof x === 'string') : [];
        pane = typeof saved?.active === 'string' ? saved.active : null;
        split = typeof saved?.split === 'string' ? saved.split : null;
        matPages = saved?.pages && typeof saved.pages === 'object' ? saved.pages : {};
      } catch {
        openMats = [];
        pane = null;
        split = null;
        matPages = {};
      }
      matSelection = null;
      browserSelection = null;
      touchedMat = null;
      restoredFor = id;
    });
  });
  $effect(() => {
    const id = restoredFor;
    const snapshot = JSON.stringify({ open: openMats, active: pane, split, pages: matPages });
    if (!id) return;
    try { localStorage.setItem(tabsKey(id), snapshot); } catch { /* storage full or disabled */ }
  });
  let boards = $derived(assets.filter((a) => a.kind === 'board' || a.kind === 'photo'));
  let selectedBoard = $derived(boards.find((a) => a.id === boardId) ?? boards[0] ?? null);
  let linkedMaterials = $derived(materials.filter((m) => lesson?.articleIds.includes(m.id)));
  let unlinkedMaterials = $derived(materials.filter((m) => !lesson?.articleIds.includes(m.id)));
  let openMarks = $derived(marks.filter((m) => !m.resolved));

  // Light progress chain across the four after-class tabs (课中 → 课后素材 → 板书对照 → 课堂笔记).
  let flowStages = $derived.by(() => {
    const records = marks.length + inquiries.length;
    const boardsReady = boards.some((b) => b.verified || Boolean(b.recognizedMarkdown));
    const hasNotes = Boolean(lesson?.notesMarkdown?.trim());
    return [
      { id: 'live' as const, label: '课中', done: records > 0, meta: records > 0 ? `${records} 条记录` : '待记录' },
      { id: 'assets' as const, label: '课后素材', done: assets.length > 0, meta: assets.length > 0 ? `${assets.length} 份` : '待添加' },
      {
        id: 'board' as const,
        label: '板书对照',
        done: boards.length > 0 && boardsReady,
        meta: boards.length === 0 ? '待添加' : boardsReady ? `${boards.length} 张` : `${boards.length} 张 · 待识别`
      },
      { id: 'notes' as const, label: '课堂笔记', done: hasNotes, meta: hasNotes ? '已整理' : draft.trim() ? '有草稿' : '待整理' }
    ];
  });
  let flowStageIndex = $derived(flowStages.findIndex((stage) => stage.id === activePane));
  let currentFlowStage = $derived(flowStageIndex >= 0 ? flowStages[flowStageIndex] : null);
  let nextFlowStage = $derived(flowStageIndex >= 0 && flowStageIndex < flowStages.length - 1 ? flowStages[flowStageIndex + 1] : null);

  async function refresh() {
    const id = lessonId;
    try {
      const l = await getLesson(id);
      if (id !== lessonId) return;
      if (!l) {
        lesson = null;
        loadError = '';
        return;
      }
      const [sp, sib, as, mk, inq, mats] = await Promise.all([
        space?.id === l.spaceId ? Promise.resolve(space) : getSpace(l.spaceId),
        listLessons(l.spaceId),
        listLessonAssets(id),
        listLessonMarks({ lessonId: id }),
        listInquiries({ lessonId: id }),
        listArticles({ spaceId: l.spaceId })
      ]);
      if (id !== lessonId) return;
      lesson = l;
      space = sp ?? null;
      siblings = sib;
      assets = as;
      marks = mk;
      inquiries = inq;
      materials = mats;
      if (!draft && l.draftMarkdown) draft = l.draftMarkdown;
      loadError = '';
    } catch (err) {
      if (id !== lessonId) return;
      if (!lesson) {
        loadError = err instanceof Error && err.message ? err.message : '加载课堂失败，请稍后重试。';
      }
    } finally {
      if (id === lessonId) loading = false;
    }
  }

  function retryLoad() {
    loadError = '';
    loading = true;
    void refresh();
  }

  $effect(() => {
    void lessonId;
    loading = true;
    loadError = '';
    void refresh();
    const unsubs = [
      onLessonsChanged(() => void refresh()),
      onInquiriesChanged(() => void refresh()),
      onArticlesChanged(() => void refresh())
    ];
    return () => {
      for (const u of unsubs) u();
      organizeAbort?.abort();
    };
  });

  $effect(() => {
    if (!lesson || !space) return;
    saveLastLearningLocation({
      route: `#/lessons/${encodeURIComponent(lesson.id)}`,
      label: `${space.name} · ${lesson.title}`,
      spaceId: space.id
    });
  });

  // Refreshes hand us new asset objects; only reset the editor when the board or its recognised
  // text really changed, so unsaved edits survive unrelated updates.
  let boardAssetId = $derived(selectedBoard?.id ?? null);
  let boardSource = $derived(selectedBoard?.recognizedMarkdown ?? selectedBoard?.text ?? '');

  $effect(() => {
    void boardAssetId;
    const source = boardSource;
    untrack(() => {
      if (boardDirty && boardText !== source) return;
      boardText = source;
      boardDirty = false;
    });
  });

  $effect(() => {
    void boardAssetId;
    untrack(() => {
      boardDirty = false;
      boardText = boardSource;
    });
  });

  // Load the original board image for the comparison view.
  $effect(() => {
    const id = boardAssetId;
    let url: string | null = null;
    let cancelled = false;
    if (id) {
      void getLessonAssetBlob(id).then((blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        boardUrl = url;
      });
    } else {
      boardUrl = null;
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  });

  function flash(text: string) {
    notice = text;
    setTimeout(() => {
      if (notice === text) notice = '';
    }, 3200);
  }

  async function addMark() {
    if (!lesson) return;
    const text = markText.trim() || MARK_KINDS.find((k) => k.id === markKind)!.label;
    await createLessonMark({ lessonId: lesson.id, kind: markKind, text });
    if (markKind === 'confused') iceCue('course_12');
    markText = '';
  }

  async function endLive() {
    if (!lesson) return;
    await updateLesson(lesson.id, { status: 'pending' });
    iceCue('course_07');
    pane = 'assets';
  }

  async function saveTitle() {
    if (!lesson) return;
    const title = titleText.trim();
    if (title && title !== lesson.title) await updateLesson(lesson.id, { title });
    editingTitle = false;
  }

  async function uploadFiles(files: File[]) {
    if (!lesson || files.length === 0) return;
    uploading = true;
    error = '';
    try {
      const result = await addLessonAssets(lesson.id, files);
      if (result.added.length) iceCue('course_01');
      else if (result.duplicates.length) iceCue('course_13');
      const parts = [];
      if (result.added.length) parts.push(`收下 ${result.added.length} 份`);
      if (result.duplicates.length) parts.push(`${result.duplicates.length} 份之前已经传过，没有重复保存`);
      flash(parts.join('，') || '没有新文件');
    } catch (e) {
      error = e instanceof Error ? e.message : '保存失败';
    } finally {
      uploading = false;
      if (assetInput) assetInput.value = '';
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    void uploadFiles(Array.from(e.dataTransfer?.files ?? []));
  }

  async function processAsset(asset: LessonAsset) {
    if (!aiReady() && (asset.kind === 'board' || asset.kind === 'photo')) {
      error = '识别板书需要一个支持看图的 AI 模型。也可以直接在「板书对照」里手动录入。';
      return;
    }
    processing = { ...processing, [asset.id]: true };
    error = '';
    try {
      iceCue('course_02');
      await processLessonAsset(asset.id);
      iceCue('course_03');
    } catch (e) {
      error = e instanceof Error ? e.message : '识别失败';
    } finally {
      processing = { ...processing, [asset.id]: false };
    }
  }

  // V3c: local speech-to-text for recordings, available once an ASR pack is installed.
  let asrReady = $state(false);
  let transcribing = $state<Record<string, TranscriptionProgress>>({});
  const transcribeAborts = new Map<string, AbortController>();

  async function refreshAsr() {
    try {
      asrReady = (await listLocalModels()).some((m) => m.pack === 'asr-sensevoice' && m.state === 'installed');
    } catch {
      asrReady = false;
    }
  }

  $effect(() => {
    void refreshAsr();
    const off = onLocalModelsChanged(() => void refreshAsr());
    return () => {
      off();
      for (const c of transcribeAborts.values()) c.abort();
      for (const c of proofreadAborts.values()) c.abort();
    };
  });

  function localTranscriptOf(audio: LessonAsset): LessonAsset | undefined {
    return assets.find((x) => x.kind === 'transcript' && x.sourceAssetId === audio.id);
  }

  function clock(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function transcribeLabel(p: TranscriptionProgress): string {
    if (p.stage === 'loading-model') return '正在加载模型…';
    if (p.stage === 'decoding') return '正在读取录音…';
    if (p.stage === 'saving') return '正在保存…';
    return p.total > 0 ? `转写中 ${clock(p.done)} / ${clock(p.total)}` : '转写中…';
  }

  async function transcribe(audio: LessonAsset) {
    if (transcribeAborts.has(audio.id)) return;
    const controller = new AbortController();
    transcribeAborts.set(audio.id, controller);
    transcribing = { ...transcribing, [audio.id]: { stage: 'loading-model', done: 0, total: 0 } };
    error = '';
    try {
      await transcribeLessonAudio(audio.id, {
        replace: localTranscriptOf(audio) !== undefined,
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) transcribing = { ...transcribing, [audio.id]: p };
        }
      });
      if (!controller.signal.aborted) iceCue('course_08');
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '转写失败，请重试。';
    } finally {
      transcribeAborts.delete(audio.id);
      const { [audio.id]: _done, ...rest } = transcribing;
      transcribing = rest;
    }
  }

  // V3d: the user's AI fixes homophone errors in a transcript. Only the text is sent.
  let proofreading = $state<Record<string, ProofreadProgress>>({});
  const proofreadAborts = new Map<string, AbortController>();

  async function proofread(asset: LessonAsset) {
    if (proofreadAborts.has(asset.id)) return;
    const controller = new AbortController();
    proofreadAborts.set(asset.id, controller);
    proofreading = { ...proofreading, [asset.id]: { done: 0, total: 0 } };
    error = '';
    try {
      await proofreadTranscript(asset.id, {
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) proofreading = { ...proofreading, [asset.id]: p };
        }
      });
      flash('AI 校对完成，旧版放进了回收站。改过的稿子仍需你核对');
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : 'AI 校对失败，请重试。';
    } finally {
      proofreadAborts.delete(asset.id);
      const { [asset.id]: _done, ...rest } = proofreading;
      proofreading = rest;
    }
  }

  async function saveBoard(verified?: boolean) {
    if (!selectedBoard) return;
    // A plain save never clears the "unsure" marks: the core moves them along with the edit.
    // Only an explicit "checked against the original" removes them.
    const saved = await updateLessonAsset(selectedBoard.id, {
      recognizedMarkdown: boardText,
      ...(verified === true ? { verified: true, lowConfidence: [] } : {}),
      ...(verified === false ? { verified: false } : {})
    });
    boardDirty = false;
    const left = saved?.lowConfidence?.length ?? 0;
    flash(verified === true ? '已标记为核对过' : verified === false ? '已撤销核对，可以重新识别' : left > 0 ? `已保存，还有 ${left} 处待核对` : '已保存');
  }

  /** Text with low-confidence spans cut out so they can be highlighted as plain text nodes. */
  let boardSegments = $derived.by(() => {
    const asset = selectedBoard;
    const text = asset?.recognizedMarkdown ?? '';
    const spans = [...(asset?.lowConfidence ?? [])].sort((a, b) => a.start - b.start);
    const out: { text: string; low: boolean; note?: string }[] = [];
    let at = 0;
    for (const s of spans) {
      if (s.start < at || s.end > text.length) continue;
      if (s.start > at) out.push({ text: text.slice(at, s.start), low: false });
      out.push({ text: text.slice(s.start, s.end), low: true, note: s.note });
      at = s.end;
    }
    if (at < text.length) out.push({ text: text.slice(at), low: false });
    return out;
  });

  async function organize() {
    if (!lesson || organizing) return;
    organizing = true;
    error = '';
    const controller = new AbortController();
    organizeAbort = controller;
    try {
      draft = await organizeLesson(lesson.id, {
        useAi: aiReady(),
        signal: controller.signal,
        onDelta: (_d, full) => (draft = full)
      });
      if (draft && !controller.signal.aborted) iceCue('course_04','course_10');
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '整理失败';
    } finally {
      organizing = false;
      organizeAbort = null;
    }
  }

  async function confirmDraft() {
    if (!lesson || !draft.trim()) return;
    await confirmLessonNotes(lesson.id, draft);
    flash('已存为课堂笔记，也同步进了足迹的知识库');
  }

  async function saveNotes() {
    if (!lesson) return;
    await confirmLessonNotes(lesson.id, notesText);
    iceCue('course_09');
    editingNotes = false;
    flash('笔记已保存');
  }

  async function linkMaterial(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    const id = select.value;
    select.value = '';
    if (!lesson || !id) return;
    await updateLesson(lesson.id, { articleIds: [...lesson.articleIds, id] });
  }

  async function unlinkMaterial(id: string) {
    if (!lesson) return;
    await updateLesson(lesson.id, { articleIds: lesson.articleIds.filter((a) => a !== id) });
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function time(ms: number): string {
    return new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
</script>

{#if loading}
  <div class="v-page"><p class="v-empty" role="status">正在打开课堂…</p></div>
{:else if loadError && !lesson}
  <div class="v-page">
    <div class="v-empty" role="alert"><strong>课堂加载失败</strong>{loadError}</div>
    <div class="v-actions">
      <button type="button" class="btn btn-primary" onclick={retryLoad}>
        <Icon name="sync" size={16} />重试
      </button>
      <button type="button" class="btn" onclick={() => onNavigate('/spaces')}><Icon name="back" size={16} />返回课程</button>
    </div>
  </div>
{:else if !lesson}
  <div class="v-page">
    <div class="v-empty"><strong>找不到这节课</strong>它可能已经被删除了。</div>
    <div class="v-actions">
      {#if returnExamId && onReturnExam}
        <button type="button" class="btn btn-primary" onclick={() => onReturnExam?.()}>
          <Icon name="back" size={16} />返回考试
        </button>
      {/if}
      <button type="button" class="btn" onclick={() => onNavigate('/spaces')}><Icon name="back" size={16} />返回课程</button>
    </div>
  </div>
{:else}
  <div class="workspace" class:no-rail={!showRail} class:no-companion={!showCompanion}>
    <header class="ws-head" data-tour="lesson-head">
      <button type="button" class="back" onclick={() => onBack(lesson!.spaceId)}>
        <Icon name="back" size={15} />{space?.name ?? '课程'}
      </button>
      <div class="ws-title">
        {#if editingTitle}
          <input
            class="v-input title-input"
            bind:value={titleText}
            onblur={saveTitle}
            onkeydown={(e) => e.key === 'Enter' && saveTitle()}
            aria-label="课堂标题"
          />
        {:else}
          <h1>
            <button type="button" class="title-btn" title="改标题" onclick={() => { titleText = lesson!.title; editingTitle = true; }}>
              {lesson.title}
            </button>
          </h1>
        {/if}
        <span class="v-hint">{lesson.date}</span>
        <Guide id={guideTourId}/>
        {#if lesson.status === 'live'}
          <span class="v-chip is-accent">上课中</span>
        {:else if lesson.status === 'pending'}
          <span class="v-chip is-warn">待整理</span>
        {:else}
          <span class="v-chip is-ok">已整理</span>
        {/if}
      </div>
      <div class="ws-actions">
        {#if returnExamId && onReturnExam}
          <button type="button" class="btn btn-sm" onclick={() => onReturnExam?.()}>
            <Icon name="back" size={14} />返回考试
          </button>
        {/if}
        {#if lesson.status === 'live'}
          <button type="button" class="btn btn-sm" onclick={endLive}><Icon name="note" size={16} />下课了，去整理</button>
        {/if}
        <button type="button" class="icon-btn" aria-pressed={showRail} title="课程资料栏" onclick={() => (showRail = !showRail)}>
          <Icon name="panel-left" size={17} />
        </button>
        <button type="button" class="icon-btn" aria-pressed={showCompanion} title="Ice 课堂答疑（Ctrl + J）" aria-label="Ice 课堂答疑" onclick={() => setCompanionOpen(!showCompanion)}>
          <Icon name="panel-right" size={17} />
        </button>
      </div>
    </header>

    {#if notice}<p class="toast" role="status">{notice}</p>{/if}
    {#if error}<p class="alert alert-error ws-error" role="alert">{error}</p>{/if}

    {#if showRail}
      <aside class="rail" aria-label="课程资料与课堂" data-tour="lesson-rail">
        <h2 class="rail-title">本讲课件</h2>
        {#if linkedMaterials.length === 0}
          <p class="v-hint">还没关联课件。可以从课程资料里选，或者把 PDF/PPT 拖进「课后素材」。</p>
        {:else}
          <ul class="rail-list">
            {#each linkedMaterials as m (m.id)}
              <li>
                <button type="button" class="rail-link" title="在课堂里打开" aria-current={focusMat === m.id ? 'true' : undefined}
                  onclick={() => openMaterial(m.id)}>{#if m.readability === 'missing-original'}【缺原件】{/if}{m.title}</button>
                <button type="button" class="icon-btn tiny" aria-label="取消关联" onclick={() => unlinkMaterial(m.id)}>
                  <Icon name="close" size={11} />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if unlinkedMaterials.length > 0}
          <select class="v-input rail-select" onchange={linkMaterial} aria-label="从课程资料关联">
            <option value="">从课程资料关联…</option>
            {#each unlinkedMaterials as m (m.id)}<option value={m.id}>{#if m.readability === 'missing-original'}【缺原件】{/if}{m.title}</option>{/each}
          </select>
        {/if}
        <div class="rail-web">
          <button type="button" class="rail-link rail-web-btn" onclick={() => (pane = 'web')}>
            <Icon name="compass" size={13} />浏览网页资料
          </button>
        </div>

        <h2 class="rail-title">这门课的课堂</h2>
        <ul class="rail-list">
          {#each siblings as s (s.id)}
            <li>
              <a class="rail-link" href={`#/lessons/${encodeURIComponent(s.id)}${mode === 'sprint' ? '?mode=sprint' : ''}`} aria-current={s.id === lesson.id ? 'page' : undefined}>
                {s.title}<small>{s.date.slice(5)}</small>
              </a>
            </li>
          {/each}
        </ul>
      </aside>
    {/if}

    <main class="center">
      <div class="tabbar" data-tour="lesson-tabs">
        <div class="v-tabs" role="tablist" aria-label="课堂内容">
          {#each PANES as p (p.id)}
            <button type="button" role="tab" class="v-tab" class:is-beside={splitPane === p.id} aria-selected={activePane === p.id} onclick={() => (pane = p.id)}>
              <Icon name={p.icon} size={14} />{p.label}
              {#if p.id === 'live' && openMarks.length > 0}<small>{openMarks.length}</small>{/if}
              {#if p.id === 'assets' && assets.length > 0}<small>{assets.length}</small>{/if}
            </button>
          {/each}
          {#each matTabs as id (id)}
            <span class="mat-tab" class:is-beside={splitPane === `m:${id}`}>
              <button type="button" role="tab" class="v-tab" aria-selected={activePane === `m:${id}`} title={matTitle[id]} onclick={() => (pane = `m:${id}`)}>
                <Icon name="library" size={14} /><span class="mat-tab-name">{matTitle[id]}</span>
              </button>
              <button type="button" class="mat-close" aria-label={`关闭 ${matTitle[id]}`} onclick={() => closeMaterial(id)}><Icon name="close" size={11} /></button>
            </span>
          {/each}
        </div>
        <button type="button" class="btn btn-sm btn-ghost split-btn" data-tour="lesson-split" aria-pressed={splitPane !== null}
          title="左右两栏对照：课件和板书、课件和笔记、两份课件" onclick={toggleSplit}>
          <Icon name="columns" size={14} />{splitPane ? '取消并排' : '并排'}
        </button>
      </div>
      {#if matTabs.length === 0 && linkedMaterials.length > 0 && !showRail}
        <p class="v-hint tab-hint">
          本讲关联了 {linkedMaterials.length} 份课件，打开左侧资料栏就能在这里以标签打开。
          <button type="button" class="link-like" onclick={() => (showRail = true)}>打开资料栏</button>
        </p>
      {/if}

      {#if !splitPane && currentFlowStage}
        <nav class="flow-strip" aria-label="课后整理进度" data-tour="lesson-flow">
          <ol class="flow-steps">
            {#each flowStages as stage, index (stage.id)}
              <li>
                <button
                  type="button"
                  class="flow-step"
                  class:is-current={stage.id === activePane}
                  class:is-done={stage.done}
                  aria-current={stage.id === activePane ? 'step' : undefined}
                  onclick={() => (pane = stage.id)}
                >
                  <span class="flow-n" aria-hidden="true">
                    {#if stage.done}<Icon name="check" size={11} />{:else}{index + 1}{/if}
                  </span>
                  <span class="flow-label">{stage.label}</span>
                  <span class="flow-meta">{stage.meta}</span>
                </button>
              </li>
            {/each}
          </ol>
          {#if nextFlowStage}
            <button type="button" class="btn btn-sm btn-ghost flow-next" onclick={() => (pane = nextFlowStage!.id)}>
              下一步：{nextFlowStage.label}
            </button>
          {/if}
        </nav>
      {/if}

      {#if splitPane}
        <div class="duo" data-tour="lesson-duo">
          <div class="duo-col">{@render body(activePane)}</div>
          <div class="duo-col">
            <div class="duo-head">
              <label class="duo-pick">对照栏
                <select bind:value={split} aria-label="对照栏显示">
                  {#each splitChoices as id (id)}<option value={id}>{paneLabel(id)}</option>{/each}
                </select>
              </label>
              <button type="button" class="btn btn-sm btn-ghost" title="两栏交换位置" onclick={() => { const left = activePane; pane = splitPane; split = left; }}>互换</button>
            </div>
            {@render body(splitPane)}
          </div>
        </div>
      {:else}
        {@render body(activePane)}
      {/if}
    </main>

    {#snippet body(id: PaneId)}
      {#if !lesson}
        <!-- unreachable: the workspace only renders with a lesson -->
      {:else if matId(id)}
        {@const mid = matId(id)!}
        <MaterialPane
          articleId={mid}
          page={matPages[mid] ?? 0}
          onPage={(p) => (matPages = { ...matPages, [mid]: p })}
          onSelect={(text) => { matSelection = { id: mid, text }; touchedMat = mid; }}
          onActivate={() => (touchedMat = mid)}
          onOpenInReader={onOpenArticle}
        />
      {:else if id === 'web'}
        <section class="pane web-pane" data-tour="lesson-web">
          <StudyBrowserPanel
            taskId={browserTaskIdFor({ lessonId: lesson.id, spaceId: lesson.spaceId })}
            spaceId={lesson.spaceId}
            spaceName={space?.name ?? '当前课程'}
            onOpenArticle={onOpenArticle}
            onUseSelection={(sel) => {
              browserSelection = sel;
              setCompanionOpen(true);
            }}
          />
        </section>
      {:else if id === 'live'}
        <section class="pane" data-tour="lesson-live">
          <p class="v-hint">
            边听边开着。跳步了就在右边追问，或者先记一笔「回头再看」，不打断听课。这里的标记和提问都归到这一讲。
          </p>
          <form class="mark-form" data-tour="lesson-mark-form" onsubmit={(e) => { e.preventDefault(); void addMark(); }}>
            <div class="mark-kinds" role="group" aria-label="标记类型">
              {#each MARK_KINDS as k (k.id)}
                <button type="button" class="v-chip" aria-pressed={markKind === k.id} onclick={() => (markKind = k.id)}>{k.label}</button>
              {/each}
            </div>
            <input class="v-input" bind:value={markText} placeholder="哪里？比如：第二个等号怎么来的（可留空）" />
            <button type="submit" class="btn btn-sm btn-primary"><Icon name="pen" size={16} />记一笔</button>
          </form>

          <h3 class="v-section-title" data-tour="lesson-live-list">标记 <small>{openMarks.length} 处未解决</small></h3>
          {#if marks.length === 0}
            <p class="v-hint">还没有标记。</p>
          {:else}
            <ul class="v-list">
              {#each marks as m (m.id)}
                <li class="mark-row" class:is-done={m.resolved}>
                  <span class="v-chip">{MARK_KINDS.find((k) => k.id === m.kind)?.label}</span>
                  <span class="mark-text">{m.text}</span>
                  <span class="v-row-aside">{time(m.createdAt)}</span>
                  <button type="button" class="btn btn-sm btn-ghost" onclick={() => updateLessonMark(m.id, { resolved: !m.resolved })}><Icon name="check" size={16} />
                    {m.resolved ? '重新打开' : '弄懂了'}
                  </button>
                  <button type="button" class="icon-btn tiny" aria-label="删除标记" onclick={() => deleteLessonMark(m.id)}>
                    <Icon name="trash" size={12} />
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          <h3 class="v-section-title">这一讲问过的问题 <small>{inquiries.length} 个</small></h3>
          {#if inquiries.length === 0}
            <p class="v-hint">在右边问的问题会自动出现在这里，也会进入「足迹 · 我的问题」。</p>
          {:else}
            <ul class="v-list">
              {#each inquiries as q (q.id)}
                <li>
                  <a class="v-row" href={`#/footprints?inquiry=${encodeURIComponent(q.id)}`}>
                    <span class="v-row-main"><span class="v-row-title">{q.text}</span></span>
                    <span class="v-chip" class:is-ok={q.status !== 'open'}>{q.status === 'open' ? '待验证' : q.status === 'understood' ? '懂了' : '已验证'}</span>
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {:else if id === 'assets'}
        <section class="pane" data-tour="lesson-assets">
          <div
            class="drop"
            data-tour="lesson-assets-drop"
            class:is-over={dragging}
            role="button"
            tabindex="0"
            aria-label="添加板书照片、录音、转写文本或课件"
            ondragover={(e) => { e.preventDefault(); dragging = true; }}
            ondragleave={() => (dragging = false)}
            ondrop={onDrop}
            onclick={() => assetInput?.click()}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && assetInput?.click()}
          >
            <Icon name="upload" size={22} />
            <strong>{uploading ? '正在保存…' : '把板书照片、录音、转写文本（txt / srt / vtt）、课件拖到这里'}</strong>
            <span class="v-hint">原图原样保存，重复的文件只存一份。录音也可以拖进来，装了语音转写功能包就能在本机转成文字。</span>
            <input
              bind:this={assetInput}
              type="file"
              multiple
              hidden
              accept="image/*,audio/*,.txt,.md,.srt,.vtt,.pdf,.ppt,.pptx,.docx"
              onchange={(e) => uploadFiles(Array.from((e.currentTarget as HTMLInputElement).files ?? []))}
            />
          </div>

          {#if assets.length === 0}
            <p class="v-hint">还没有素材。</p>
          {:else}
            <ul class="v-list" data-tour="lesson-assets-list">
              {#each assets as a (a.id)}
                <li class="asset-row">
                  <span class="v-chip">{KIND_LABEL[a.kind]}</span>
                  <span class="v-row-main">
                    <span class="v-row-title">{a.name}</span>
                    <span class="v-row-meta">
                      <span>{formatSize(a.size)}</span>
                      {#if a.processState === 'done'}<span>已识别{a.verified ? ' · 已核对' : ''}</span>{/if}
                      {#if a.processState === 'failed'}<span class="bad">识别失败：{a.processError}</span>{/if}
                      {#if a.lowConfidence?.length}<span>{a.lowConfidence.length} 处看不清</span>{/if}
                      {#if a.kind === 'audio' && localTranscriptOf(a)}<span>已有本地转写</span>{/if}
                      {#if a.kind === 'transcript' && (a.sourceAssetId || a.proofreadAt)}
                        <span>{a.sourceAssetId ? '本机转写' : '转写'}{a.proofreadAt ? ' · 已 AI 校对' : ''}{a.verified ? ' · 已核对' : ' · 待核对'}</span>
                      {/if}
                    </span>
                  </span>
                  {#if a.kind === 'board' || a.kind === 'photo'}
                    <button type="button" class="btn btn-sm" disabled={processing[a.id] || a.verified}
                      title={a.verified ? '已核对过，为避免覆盖你的核对结果不再重新识别' : undefined} onclick={() => processAsset(a)}><Icon name="sparkles" size={16} />
                      {processing[a.id] ? '识别中…' : a.verified ? '已核对' : a.processState === 'done' ? '重新识别' : '识别公式'}
                    </button>
                    <button type="button" class="btn btn-sm btn-ghost" onclick={() => { boardId = a.id; pane = 'board'; }}>对照</button>
                  {:else if a.kind === 'transcript'}
                    {@const fix = proofreading[a.id]}
                    {#if fix}
                      <span class="transcribe-status" role="status">{fix.total ? `AI 校对中 ${fix.done} / ${fix.total} 行` : 'AI 校对中…'}</span>
                      <button type="button" class="btn btn-sm btn-ghost" onclick={() => proofreadAborts.get(a.id)?.abort()}>取消</button>
                    {:else}
                      {#if !a.verified && aiReady()}
                        <button type="button" class="btn btn-sm" disabled={processing[a.id]}
                          title="用你配置的 AI 改正同音错字，只发送文字，不发送录音。旧版会放进回收站"
                          onclick={() => void proofread(a)}><Icon name="sparkles" size={16} />{a.proofreadAt ? '再校对一次' : 'AI 校对'}</button>
                      {/if}
                      <button type="button" class="btn btn-sm btn-ghost" disabled={processing[a.id]} onclick={() => processAsset(a)}><Icon name="note" size={16} />整理分段</button>
                    {/if}
                  {:else if a.kind === 'audio'}
                    {@const job = transcribing[a.id]}
                    {#if job}
                      <span class="transcribe-status" role="status">{transcribeLabel(job)}</span>
                      <button type="button" class="btn btn-sm btn-ghost" onclick={() => transcribeAborts.get(a.id)?.abort()}>取消</button>
                    {:else if asrReady}
                      <button type="button" class="btn btn-sm" onclick={() => void transcribe(a)}><Icon name="mic" size={16} />
                        {localTranscriptOf(a) ? '重新转写' : '本地转写'}
                      </button>
                    {:else}
                      <a class="btn btn-sm btn-ghost" href="#/settings?tab=local" title="在设置里安装语音转写功能包后，可以在本机把录音转成文字"><Icon name="mic" size={16} />安装转写功能包</a>
                    {/if}
                  {/if}
                  <button type="button" class="icon-btn tiny" aria-label="删除素材" onclick={() => deleteLessonAsset(a.id)}>
                    <Icon name="trash" size={12} />
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          <div class="v-actions" data-tour="lesson-assets-notes">
            <button type="button" class="btn btn-primary" onclick={() => (pane = 'notes')}>
              <Icon name="sparkles" size={15} />合流整理成笔记
            </button>
          </div>
        </section>
      {:else if id === 'board'}
        <section class="pane" data-tour="lesson-board">
          {#if boards.length === 0}
            <div class="v-empty"><strong>还没有板书照片</strong>先在「课后素材」里拖入照片。</div>
          {:else}
            <div class="board-picker" role="tablist" aria-label="选择板书">
              {#each boards as b, i (b.id)}
                <button type="button" role="tab" class="v-chip board-tab" aria-selected={selectedBoard?.id === b.id} onclick={() => (boardId = b.id)}>
                  {i + 1}{b.verified ? ' ✓' : ''}
                </button>
              {/each}
            </div>
            {#if selectedBoard}
              <div class="board-compare" data-tour="lesson-board-compare">
                <figure class="board-original">
                  {#if boardUrl}<img src={boardUrl} alt="原始板书：{selectedBoard.name}" />{/if}
                  <figcaption class="v-hint">原图 · {selectedBoard.name}</figcaption>
                </figure>
                <div class="board-text" data-tour="lesson-board-editor">
                  {#if !selectedBoard.recognizedMarkdown && !boardDirty && !boardText}
                    <p class="v-hint">还没识别。可以点「识别公式」，也可以直接照着原图手动录入（支持 Markdown 和 $LaTeX$）。</p>
                  {/if}
                  {#if (selectedBoard.lowConfidence?.length ?? 0) > 0 && !boardDirty}
                    <p class="v-hint low-note">黄色是识别时没看清的地方，请对照原图确认。AI 不会替你补上缺的推导。</p>
                    <pre class="segments">{#each boardSegments as seg, i (i)}{#if seg.low}<mark title={seg.note ?? '看不清'}>{seg.text}</mark>{:else}{seg.text}{/if}{/each}</pre>
                  {/if}
                  <div class="board-toggle">
                    <button type="button" class="v-chip" aria-pressed={!boardPreview} onclick={() => (boardPreview = false)}>编辑</button>
                    <button type="button" class="v-chip" aria-pressed={boardPreview} onclick={() => (boardPreview = true)}>预览公式</button>
                  </div>
                  {#if boardPreview}
                    <div class="preview"><SafeMarkdown source={boardText} /></div>
                  {:else}
                    <textarea class="v-input board-input" bind:value={boardText} oninput={() => (boardDirty = true)} aria-label="整理后的板书"></textarea>
                  {/if}
                  <div class="v-actions" data-tour="lesson-board-actions">
                    {#if selectedBoard.verified}
                      <span class="v-chip is-ok">已核对</span>
                      <button type="button" class="btn btn-sm" disabled={!boardDirty} onclick={() => saveBoard()}><Icon name="check" size={16} />保存修改</button>
                      <button type="button" class="btn btn-sm btn-ghost" onclick={() => saveBoard(false)}><Icon name="rotate" size={16} />撤销核对</button>
                      <span class="v-hint">已核对的板书不再重新识别，免得覆盖你的核对结果。</span>
                    {:else}
                      <button type="button" class="btn btn-sm" disabled={processing[selectedBoard.id]} onclick={() => processAsset(selectedBoard!)}><Icon name="sparkles" size={16} />
                        {processing[selectedBoard.id] ? '识别中…' : selectedBoard.processState === 'done' ? '重新识别' : '识别公式'}
                      </button>
                      <button type="button" class="btn btn-sm" disabled={!boardDirty} onclick={() => saveBoard()}><Icon name="check" size={16} />保存修改</button>
                      <button type="button" class="btn btn-sm btn-primary" onclick={() => saveBoard(true)}>
                        <Icon name="check" size={13} />核对无误
                      </button>
                      {#if (selectedBoard.lowConfidence?.length ?? 0) > 0}
                        <span class="v-hint">还有 {selectedBoard.lowConfidence?.length} 处待核对，普通保存不会去掉这些标记。</span>
                      {/if}
                    {/if}
                  </div>
                </div>
              </div>
            {/if}
          {/if}
        </section>
      {:else}
        <section class="pane" data-tour="lesson-notes">
          {#if lesson.notesMarkdown && !editingNotes}
            <div class="v-actions top-actions" data-tour="lesson-notes-actions">
              <button type="button" class="btn btn-sm" onclick={() => { notesText = lesson!.notesMarkdown ?? ''; editingNotes = true; }}>
                <Icon name="pen" size={13} />编辑
              </button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={organize} disabled={organizing}><Icon name="rotate" size={16} />重新合流一份草稿</button>
            </div>
            <article class="notes" data-tour="lesson-notes-body"><SafeMarkdown source={lesson.notesMarkdown} /></article>
            {#if draft && draft !== lesson.notesMarkdown}
              <details class="draft-details">
                <summary>新的整理草稿（还没替换笔记）</summary>
                <textarea class="v-input draft-input" bind:value={draft} aria-label="整理草稿"></textarea>
                <button type="button" class="btn btn-sm btn-primary" onclick={confirmDraft}><Icon name="note" size={16} />用草稿替换笔记</button>
              </details>
            {/if}
          {:else if editingNotes}
            <textarea class="v-input notes-input" bind:value={notesText} aria-label="课堂笔记"></textarea>
            <div class="v-actions">
              <button type="button" class="btn btn-primary btn-sm" onclick={saveNotes}>保存</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (editingNotes = false)}>取消</button>
            </div>
          {:else}
            <p class="v-hint">
              把这一讲的板书识别、转写、课件、课上提问和标记合流成一份草稿。{aiReady() ? '会调用强推理模型。' : '没配 AI 时按原样拼在一起，你再手动整理。'}
              草稿要你确认后才会成为笔记。
            </p>
            <div class="v-actions" data-tour="lesson-notes-actions">
              <button type="button" class="btn btn-primary" onclick={organize} disabled={organizing}>
                <Icon name="sparkles" size={15} />{organizing ? '正在合流…' : draft ? '重新合流' : '开始合流整理'}
              </button>
              {#if organizing}<button type="button" class="btn btn-sm" onclick={() => organizeAbort?.abort()}>停止</button>{/if}
            </div>
            {#if draft}
              <div class="v-split draft-split" data-tour="lesson-notes-body">
                <textarea class="v-input draft-input" bind:value={draft} aria-label="整理草稿"></textarea>
                <div class="preview"><SafeMarkdown source={draft} /></div>
              </div>
              <div class="v-actions">
                <button type="button" class="btn btn-primary" disabled={organizing} onclick={confirmDraft}>
                  <Icon name="check" size={15} />确认为课堂笔记
                </button>
              </div>
            {/if}
          {/if}
        </section>
      {/if}
    {/snippet}

    {#if showCompanion}
      <aside class="side" data-tour="lesson-companion">
        <CompanionPanel
          title="Ice"
          spaceId={lesson.spaceId}
          lessonId={lesson.id}
          initialSessionId={chatSessionId}
          selection={browserSelection && (activePane === 'web' || splitPane === 'web') ? browserSelection.text
            : focusMat && matSelection?.id === focusMat ? matSelection.text
            : activePane === 'board' || splitPane === 'board' ? boardText.slice(0, 1200) : undefined}
          articleId={focusMat ?? undefined}
          page={focusMat ? matPages[focusMat] || undefined : undefined}
          contextLabel={companionContext}
          onOpenCitation={openCitation}
          citationTag={citationTag}
          sessionTitle={`${space?.name ?? ''} · ${lesson.title}`}
          emptyHint="老师跳步了？打一句或贴一张刚拍的板书，把断层当场补上。问过的问题会归到这一讲。"
          allowImages={true}
          onGoSettings={() => onGoSettings('ai')}
          onClose={() => setCompanionOpen(false)}
        />
      </aside>
    {/if}
  </div>
{/if}

{#if repairId}
  <MissingOriginal id={repairId} onClose={() => { repairId = '';  }} />
{/if}

<style>
  .workspace {
    display: grid;
    grid-template-columns: 210px minmax(0, 1fr) minmax(290px, 350px);
    grid-template-rows: auto auto 1fr;
    grid-template-areas: 'head head head' 'msg msg msg' 'rail center side';
    gap: 0 18px;
    min-height: calc(100dvh - var(--titlebar-h, 0px));
    padding: 18px var(--page-gutter, 24px) 40px;
    background: var(--paper, #edf3f9);
  }
  .workspace.no-rail { grid-template-columns: minmax(0, 1fr) minmax(290px, 350px); grid-template-areas: 'head head' 'msg msg' 'center side'; }
  .workspace.no-companion { grid-template-columns: 210px minmax(0, 1fr); grid-template-areas: 'head head' 'msg msg' 'rail center'; }
  .workspace.no-rail.no-companion { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'head' 'msg' 'center'; }

  .ws-head { grid-area: head; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--rule); margin-bottom: 16px; }
  .back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--ink-2); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
  .back:hover { background: var(--nav-hover); color: var(--ink); }
  .ws-title { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; flex-wrap: wrap; }
  .ws-title h1 { margin: 0; font-family: var(--font-display); font-size: 24px; font-weight: 700; }
  .title-btn { border: 0; background: none; padding: 0; font: inherit; color: var(--ink); cursor: text; }
  .title-input { max-width: 320px; font-size: 18px; }
  .ws-actions { display: flex; align-items: center; gap: 6px; }
  .icon-btn[aria-pressed='true'] { color: var(--green-700); background: var(--primary-wash); }
  .icon-btn.tiny { width: 24px; height: 24px; }
  .toast, .ws-error { grid-area: msg; margin: 0 0 12px; }
  .toast { font-size: 13px; color: var(--success, #1d6b48); }

  .rail { grid-area: rail; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
  .rail-title { margin: 10px 0 2px; font-size: 12.5px; font-weight: 700; color: var(--ink-3); }
  .rail-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .rail-list li { display: flex; align-items: center; gap: 4px; }
  .rail-link { flex: 1; display: flex; justify-content: space-between; gap: 6px; padding: 6px 8px; border-radius: 6px; border: 0; background: none;
    color: var(--ink-2); font: inherit; text-align: left; text-decoration: none; cursor: pointer; overflow-wrap: anywhere; }
  .rail-link:hover { background: var(--nav-hover); color: var(--ink); text-decoration: none; }
  .rail-link[aria-current='page'] { background: var(--primary-wash); color: var(--green-700); font-weight: 650; }
  .rail-link small { color: var(--ink-3); font-size: 11.5px; }
  .rail-select { font-size: 13px; padding: 6px 8px; }

  .center { grid-area: center; min-width: 0; }
  .v-tab small { font-size: 11px; color: var(--ink-3); }
  .tabbar { display: flex; align-items: flex-start; gap: 8px; }
  .tabbar .v-tabs { flex: 1; min-width: 0; flex-wrap: wrap; }
  .split-btn { flex: none; margin-top: 2px; }
  .split-btn[aria-pressed='true'] { color: var(--green-700); background: var(--primary-wash); }
  .v-tab.is-beside, .mat-tab.is-beside .v-tab { box-shadow: inset 0 -2px 0 var(--color-cyan, #4aa3c7); }
  .mat-tab { display: inline-flex; align-items: center; }
  .mat-tab .v-tab { max-width: 200px; }
  .mat-tab-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mat-close { display: grid; place-items: center; width: 20px; height: 20px; margin-left: -4px; border: 0; border-radius: 50%;
    background: none; color: var(--ink-3); cursor: pointer; }
  .mat-close:hover { background: var(--nav-hover); color: var(--ink); }
  .tab-hint { margin: 0 0 8px; }
  .flow-strip { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 12px; padding: 8px 10px;
    border: 1px solid var(--rule); border-radius: 12px; background: var(--glass-fill); }
  .flow-steps { list-style: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0; padding: 0; flex: 1; min-width: 0; }
  .flow-steps li { display: inline-flex; min-width: 0; }
  .flow-step { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 0; border-radius: 8px;
    background: none; color: var(--ink-2); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
  .flow-step:hover { background: var(--nav-hover); color: var(--ink); }
  .flow-step.is-current { background: var(--primary-wash); color: var(--green-700); font-weight: 650; }
  .flow-n { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%;
    border: 1px solid var(--rule-strong, var(--rule)); background: var(--paper); color: var(--ink-3); font-size: 11px; font-weight: 700; }
  .flow-step.is-done .flow-n { border-color: color-mix(in srgb, var(--green-700) 35%, transparent); color: var(--green-700);
    background: color-mix(in srgb, var(--green-700) 10%, transparent); }
  .flow-meta { color: var(--ink-3); font-size: 11.5px; font-weight: 500; }
  .flow-next { flex: none; }
  .duo { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; align-items: start; }
  .duo-col { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .duo-head { display: flex; align-items: center; gap: 8px; padding-bottom: 6px; border-bottom: 1px dashed var(--rule); }
  .duo-pick { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-3); flex: 1; min-width: 0; }
  .duo-pick select { min-width: 0; max-width: 100%; font: inherit; font-size: 13px; padding: 3px 8px; border-radius: 8px; border: 1px solid var(--rule); background: var(--paper); color: var(--ink); }
  .pane { display: flex; flex-direction: column; gap: 14px; }
  .web-pane { padding: 12px; border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); }
  .rail-web { margin-top: 12px; }
  .rail-web-btn { width: 100%; justify-content: flex-start; gap: 6px; color: var(--green-800); border: 1px dashed var(--rule); }
  .pane .v-section-title { margin-top: 14px; }

  .mark-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .mark-form .v-input { flex: 1 1 260px; }
  .mark-kinds { display: flex; gap: 6px; }
  .mark-row { display: flex; align-items: center; gap: 10px; padding: 10px 2px; }
  .mark-row.is-done .mark-text { color: var(--ink-3); text-decoration: line-through; }
  .mark-text { flex: 1; min-width: 0; font-size: 14px; }

  .drop { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 30px 18px; border: 1.5px dashed var(--rule);
    border-radius: 12px; text-align: center; color: var(--ink-2); cursor: pointer; background: var(--glass-fill); }
  .drop.is-over, .drop:hover { border-color: var(--color-cyan); color: var(--ink); }
  .asset-row { display: flex; align-items: center; gap: 10px; padding: 10px 2px; }
  .transcribe-status { font-size: 12.5px; color: var(--ink-2); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .bad { color: var(--danger, #b42318); }

  .board-picker { display: flex; gap: 6px; flex-wrap: wrap; }
  .board-tab[aria-selected='true'] { background: var(--ink); color: var(--paper-2, #fff); border-color: var(--ink); }
  .board-compare { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; align-items: start; }
  .board-original { margin: 0; position: sticky; top: calc(var(--titlebar-h, 0px) + 12px); }
  .board-original img { width: 100%; border-radius: 10px; border: 1px solid var(--rule); background: #222; }
  .board-text { display: flex; flex-direction: column; gap: 10px; }
  .board-toggle { display: flex; gap: 6px; }
  .board-input { min-height: 320px !important; font-family: var(--mono, ui-monospace, monospace); font-size: 13px; }
  .segments { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--paper-2); border: 1px solid var(--rule);
    white-space: pre-wrap; font-size: 13px; line-height: 1.6; max-height: 220px; overflow: auto; }
  .segments mark { background: var(--warning-wash); color: var(--warning); border-radius: 3px; padding: 0 2px; }
  .low-note { margin: 0; }
  .preview { padding: 12px 14px; border-radius: 8px; background: var(--paper-2); border: 1px solid var(--rule); min-height: 120px; overflow: auto; }

  .top-actions { margin-top: 0; }
  .notes { padding: 22px 26px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 15.5px; line-height: 1.75; }
  .notes-input, .draft-input { min-height: 380px !important; font-family: var(--mono, ui-monospace, monospace); font-size: 13px; }
  .draft-split { align-items: start; }
  .draft-details { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .draft-details summary { cursor: pointer; font-size: 13px; color: var(--ink-2); }

  .side { grid-area: side; position: sticky; top: calc(var(--titlebar-h, 0px) + 12px); height: calc(100dvh - 140px - var(--titlebar-h, 0px)); min-height: 420px;
    padding: 14px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); }

  @media (max-width: 1100px) {
    .workspace, .workspace.no-rail, .workspace.no-companion, .workspace.no-rail.no-companion {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: 'head' 'msg' 'center' 'side' 'rail';
    }
    .side { position: static; height: 520px; margin-top: 20px; }
    .rail { margin-top: 20px; }
    .board-compare { grid-template-columns: minmax(0, 1fr); }
    .board-original { position: static; }
    .duo { grid-template-columns: minmax(0, 1fr); }
  }
</style>
