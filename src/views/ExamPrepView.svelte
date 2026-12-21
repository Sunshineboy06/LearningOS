<script lang="ts">
  import { tick, untrack } from 'svelte';
  import {
    collectExamScope,
    deleteExamPlan,
    deleteExamSheet,
    EXAM_SHEET_TITLES,
    generateExamSheet,
    getExamOutlineMaterial,
    getExamPlan,
    getExamPracticeOverview,
    listDiagnosticSessions,
    listExamPlans,
    listExamSheets,
    listExams,
    listLessons,
    listSpaces,
    migrateSpaceExamDates,
    onExamPlansChanged,
    onExamsChanged,
    onInquiriesChanged,
    onLessonsChanged,
    onNotesChanged,
    onProvidersChanged,
    onSpacesChanged,
    previewSpaceExamMigration,
    updateExamPlan,
    type ArticleSummary,
    type BankQuestion,
    type DiagnosticSession,
    type ExamPlan,
    type ExamPlanStage,
    type ExamPracticeOverview,
    type ExamScope,
    type ExamSheet,
    type ExamSheetKind,
    type Lesson,
    type MockExam,
    type StudySpace
  } from '../lib';
  import { aiReady } from '../components/aiReady';
  import CompanionPanel from '../components/CompanionPanel.svelte';
  import { loadCompanionSidebarOpen, saveCompanionSidebarOpen } from '../components/companionPref';
  import ExamPractice from '../components/exam/ExamPractice.svelte';
  import ExamMaterials from '../components/exam/ExamMaterials.svelte';
  import ExamStartEmpty from '../components/exam/ExamStartEmpty.svelte';
  import QuickExamForm from '../components/exam/QuickExamForm.svelte';
  import type { PracticeRequest } from '../components/agent/contract';
  import { registerCompanionToggle } from '../components/companionHotkey';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';

  interface Props {
    planId?: string;
    create?: boolean;
    chatSessionId?: string;
    returnCourse?: { spaceId: string; tab?: string } | null;
    onReturnCourse?: () => void;
    onNavigate: (hash: string) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onOpenSpace: (id: string, tab?: string, mode?: 'sprint') => void;
    onGoSettings: (focus?: 'ai') => void;
  }

  let {
    planId,
    create = false,
    chatSessionId,
    returnCourse,
    onReturnCourse,
    onNavigate,
    onOpenArticle,
    onOpenSpace,
    onGoSettings
  }: Props = $props();

  const KIND_LABEL: Record<ExamPlan['kind'], string> = { quiz: '小测', midterm: '期中', final: '期末', other: '其他' };
  const STAGES: { id: ExamPlanStage; label: string; hint: string }[] = [
    { id: 'outline', label: '考点梳理', hint: '看清范围里这学期都留下了什么' },
    { id: 'diagnose', label: '诊断测试', hint: '先测一轮，找出真正的薄弱点' },
    { id: 'drill', label: '专项训练', hint: '错题和薄弱知识点逐个击破' },
    { id: 'mock', label: '限时模考', hint: '按真实时长做一套' },
    { id: 'final', label: '考前冲刺', hint: '考前一晚清单、当天早晨速记、完整讲义' }
  ];
  const SHEET_KINDS: ExamSheetKind[] = ['night_before', 'morning', 'review_pdf'];

  let plans = $state<ExamPlan[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let plan = $state<ExamPlan | null>(null);
  let scope = $state<ExamScope | null>(null);
  let sheets = $state<ExamSheet[]>([]);
  let outlineMaterial = $state<ArticleSummary | null>(null);
  let allLessons = $state<Lesson[]>([]);
  let loading = $state(true);
  let error = $state('');
  let busySheet = $state<ExamSheetKind | null>(null);
  let streamingSheet = $state('');
  let outlineProgress = $state(0);

  function estimateOutlineProgress(chars: number): number {
    if (chars <= 0) return 0;
    return Math.min(95, Math.max(1, Math.round(100 * (1 - Math.exp(-chars / 1400)))));
  }
  let openSheetId = $state<string | null>(null);
  let overview = $state<ExamPracticeOverview | null>(null);
  let overviewLoading = $state(true);
  let overviewError = $state('');
  let includeUnassigned = $state(false);
  let resumeDiag = $state<DiagnosticSession | null>(null);
  let resumeMock = $state<MockExam | null>(null);
  let autoAction = $state<{ id: number; kind: 'start' | 'resume-diagnose' | 'resume-mock'; count?: number } | null>(null);
  let actionSeq = 0;
  let aiReadyNow = $state(aiReady());
  // A study result's verified question group opened from the companion; never auto-starts a mock.
  let practiceSet = $state<PracticeRequest | null>(null);

  function openPracticeSet(target: { planId: string; questionIds: string[]; label?: string }) {
    if (!plan || target.planId !== plan.id) {
      onNavigate(`/exam/${encodeURIComponent(target.planId)}`);
      return;
    }
    practiceSet = {
      id: `set:${target.planId}:${target.questionIds.join(',')}`,
      planId: target.planId,
      questionIds: target.questionIds.slice(),
      ...(target.label ? { label: target.label } : {})
    };
  }

  // Without an AI endpoint the companion stays collapsed by default; an explicit manual
  // expand/collapse choice is still remembered, and the 问 AI button remains available.
  function examSidebarInitialOpen(): boolean {
    if (aiReady()) return loadCompanionSidebarOpen('exam');
    try {
      const raw = localStorage.getItem('lo.companion.examOpen');
      if (raw === '1') return true;
      if (raw === '0') return false;
    } catch {
      // Storage unavailable: keep collapsed when AI is not configured.
    }
    return false;
  }
  let showCompanion = $state(examSidebarInitialOpen() || Boolean(untrack(() => chatSessionId)));
  function setCompanionOpen(next: boolean) {
    showCompanion = next;
    saveCompanionSidebarOpen('exam', next);
  }
  // Deep links (?chat=<sessionId>) always expand the companion panel to show the conversation.
  $effect(() => {
    if (chatSessionId) showCompanion = true;
  });
  let hasPlan = $derived(plan !== null);
  // Ctrl+J opens the exam Q&A only on a plan's page (the list has no companion).
  $effect(() => {
    if (!hasPlan) return;
    return registerCompanionToggle(() => setCompanionOpen(!showCompanion));
  });
  $effect(() => {
    const off = onProvidersChanged(() => {
      aiReadyNow = aiReady();
    });
    return () => off();
  });
  let editing = $state(false);
  let sheetEl = $state<HTMLElement | null>(null);

  // Create (QuickExamForm) / edit ("改范围") form
  let showForm = $state(false);
  let fTitle = $state('');
  let fDate = $state('');
  let fTime = $state('');
  let fKind = $state<ExamPlan['kind']>('final');
  let fSpaces = $state<string[]>([]);
  let fScope = $state('');
  let fGoal = $state('');
  let fLessons = $state<string[]>([]);

  // Legacy course exam-date migration prompt, only on the exam list page.
  let migrationCandidates = $state<Awaited<ReturnType<typeof previewSpaceExamMigration>>>([]);
  let migrationBusy = $state(false);
  let migrationNotice = $state('');
  let migrationError = $state('');

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  function daysLeft(date: string): number {
    return Math.round((Date.parse(date) - Date.parse(todayStr)) / 86_400_000);
  }

  let refreshSeq = 0;
  let overviewSeq = 0;

  async function refreshOverview(pid: string | undefined): Promise<ExamPracticeOverview | null> {
    const seq = ++overviewSeq;
    if (!pid) {
      overview = null;
      overviewError = '';
      overviewLoading = false;
      return null;
    }
    try {
      const ov = await getExamPracticeOverview(pid, { includeUnassigned });
      if (seq === overviewSeq) {
        overview = ov;
        overviewError = '';
      }
      return ov;
    } catch (err) {
      if (seq === overviewSeq) {
        overview = null;
        overviewError = err instanceof Error ? err.message : '加载范围内的题目统计失败';
      }
      return null;
    } finally {
      if (seq === overviewSeq) overviewLoading = false;
    }
  }

  async function refresh() {
    const seq = ++refreshSeq;
    const [list, sp, preview] = await Promise.all([
      listExamPlans(),
      listSpaces(),
      planId ? Promise.resolve([]) : previewSpaceExamMigration()
    ]);
    if (seq !== refreshSeq) return;
    plans = list;
    spaces = sp;
    migrationCandidates = preview;
    if (planId) {
      const p = (await getExamPlan(planId)) ?? null;
      if (seq !== refreshSeq) return;
      plan = p;
      if (p) {
        const [sc, sh, ls, diagLists, exams] = await Promise.all([
          collectExamScope(p.id).catch(() => null),
          listExamSheets(p.id),
          listLessons(),
          Promise.all(p.spaceIds.map((id) => listDiagnosticSessions(id).catch(() => [] as DiagnosticSession[]))),
          p.spaceIds[0] ? listExams(p.spaceIds[0]).catch(() => [] as MockExam[]) : Promise.resolve([] as MockExam[])
        ]);
        if (seq !== refreshSeq) return;
        scope = sc;
        sheets = sh;
        allLessons = ls;
        type TaggedSession = DiagnosticSession & { examPlanId?: string };
        type TaggedMock = MockExam & { examPlanId?: string };
        resumeDiag =
          diagLists
            .flat()
            .find(
              (s) =>
                (s as TaggedSession).examPlanId === p.id &&
                s.status === 'in_progress' &&
                s.answers.length < s.targetQuestionCount
            ) ?? null;
        resumeMock = exams.find((e) => (e as TaggedMock).examPlanId === p.id && e.status !== 'submitted') ?? null;
        // An unfinished diagnostic/mock remembers whether its scope counted unassigned questions.
        // On first load restore that choice so a lesson-limited exam can resume the same paper
        // instead of falling back to the "add unassigned questions" prompt. When both exist,
        // follow the current stage so one paper's scope never silently widens the other.
        const activeResume =
          p.stage === 'mock'
            ? resumeMock
            : p.stage === 'diagnose'
              ? resumeDiag
              : (resumeDiag ?? resumeMock);
        if (loading && p.lessonIds.length > 0 && activeResume?.includeUnassigned) {
          includeUnassigned = true;
        }
        outlineMaterial = (await getExamOutlineMaterial(p.id).catch(() => undefined)) ?? null;
        await refreshOverview(p.id);
      } else {
        scope = null;
        sheets = [];
        outlineMaterial = null;
        overview = null;
        overviewError = '';
        overviewLoading = false;
        resumeDiag = null;
        resumeMock = null;
      }
    } else {
      plan = null;
      outlineMaterial = null;
      overview = null;
      overviewError = '';
      overviewLoading = false;
      resumeDiag = null;
      resumeMock = null;
    }
    if (seq === refreshSeq) loading = false;
  }

  $effect(() => {
    void planId;
    loading = true;
    overviewLoading = true;
    overview = null;
    overviewError = '';
    includeUnassigned = false;
    autoAction = null;
    resumeDiag = null;
    resumeMock = null;
    editing = false;
    practiceSet = null;
    void refresh();
    // Questions, lessons and notes asked or written elsewhere change the scope counts; coalesce bursts.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refresh();
      }, 120);
    };
    const unsubs = [
      onExamPlansChanged(schedule),
      onExamsChanged(schedule),
      onSpacesChanged(schedule),
      onInquiriesChanged(schedule),
      onLessonsChanged(schedule),
      onNotesChanged(schedule)
    ];
    return () => {
      for (const u of unsubs) u();
      if (timer) clearTimeout(timer);
    };
  });

  $effect(() => {
    void planId;
    void includeUnassigned;
    untrack(() => {
      if (!planId) return;
      void refreshOverview(planId);
    });
  });

  // Open the form once when arriving at #/exam?new (after courses have loaded), never again on refreshes.
  let createOpened = false;
  $effect(() => {
    if (!create || planId || loading || createOpened) return;
    createOpened = true;
    untrack(openCreate);
  });

  let spaceName = $derived(Object.fromEntries(spaces.map((s) => [s.id, s.name])) as Record<string, string>);
  let companionContextLabel = $derived.by(() => {
    if (!plan) return '考试范围内的笔记、板书、转写与参考资料，回答会标出处';
    const names = plan.spaceIds.map((id) => spaceName[id]).filter(Boolean);
    if (names.length > 1) {
      return `考试涉及：${names.join('、')}；范围内的笔记、板书、转写与参考资料。保存笔记或闪卡时会先确认归属；考点梳理默认只保存在本次备考`;
    }
    return '考试范围内的笔记、板书、转写与参考资料，回答会标出处';
  });
  // Where the outline material actually lives right now. Never assume the first course:
  // an old mapping can point at an earlier target, and a new version can stay exam-only.
  let outlineMaterialPlace = $derived.by(() => {
    if (!outlineMaterial) return '';
    const targetId = outlineMaterial.spaceId;
    const targetName = targetId ? (spaceName[targetId] ?? '原关联课程') : '';
    return targetId ? `「${targetName}」资料` : '资料库';
  });
  let outlineMaterialLabel = $derived.by(() => {
    if (!outlineMaterial) return '';
    const location = outlineMaterialPlace;
    const targetId = outlineMaterial.spaceId;
    if (!plan) return location;
    const names = plan.spaceIds.map((id) => spaceName[id]).filter(Boolean);
    const outside = Boolean(targetId && !plan.spaceIds.includes(targetId));
    if (outside) return `${location}（该课程不在当前考试范围）`;
    if (plan.spaceIds.length > 1) {
      const scope = names.length > 1 ? `（考试涉及 ${names.join('、')}；只写入了这一门）` : '';
      return `${location}${scope}`;
    }
    return location;
  });
  function normalizeOutline(text: string | undefined): string {
    return (text ?? '').replace(/\r\n/g, '\n').trim();
  }
  let outlineBeforeGenerateNote = $derived.by(() => {
    if (!plan) return '';
    const names = plan.spaceIds.map((id) => spaceName[id]).filter(Boolean);
    if (names.length > 1) return '首次自由排版，之后沿用；仅保存在本次备考，不会自动写入某门课程的资料';
    if (names.length === 1) return `首次自由排版，之后沿用；完成后保存到「${names[0]}」资料`;
    return '首次自由排版，之后沿用；未关联课程，仅保存在本次备考';
  });
  let upcoming = $derived(plans.filter((p) => p.date >= todayStr));
  let past = $derived(plans.filter((p) => p.date < todayStr));
  let latestSheet = $derived.by(() => {
    const map: Partial<Record<ExamSheetKind, ExamSheet>> = {};
    for (const s of sheets) {
      const current = map[s.kind];
      if (!current || s.createdAt > current.createdAt) map[s.kind] = s;
    }
    return map;
  });
  let openSheet = $derived(sheets.find((s) => s.id === openSheetId) ?? null);
  let outlines = $derived(sheets.filter(s => s.kind === 'outline'));
  let openOutlineMaterialState = $derived.by(() => {
    if (!openSheet || openSheet.kind !== 'outline') {
      return { state: 'none' as const, target: '', title: '', id: '' };
    }
    const info = outlineMaterial
      ? {
          target: outlineMaterialPlace,
          title: outlineMaterial.title,
          id: outlineMaterial.id
        }
      : { target: '', title: '', id: '' };
    if (!outlineMaterial) return { state: 'exam-only' as const, ...info };
    if (normalizeOutline(outlineMaterial.rawMarkdown) === normalizeOutline(openSheet.markdown)) {
      return { state: 'saved' as const, ...info };
    }
    const isLatest = outlines[0]?.id === openSheet.id;
    return { state: isLatest ? ('mismatch-latest' as const) : ('history' as const), ...info };
  });
  async function showOutline(id: string) {
    const examId = plan?.id;
    if (!examId) return;
    const [versions, material] = await Promise.all([
      listExamSheets(examId).catch(() => null),
      getExamOutlineMaterial(examId).catch(() => undefined)
    ]);
    if (plan?.id !== examId) return;
    if (!versions?.some(s => s.id === id && s.kind === 'outline')) {
      error = '无法打开这版考点梳理，请检查它是否已删除。';
      return;
    }
    error = '';
    sheets = versions;
    outlineMaterial = material ?? null;
    openSheetId = id;
    await tick();
    sheetEl?.closest('section')?.scrollIntoView?.({ block: 'start' });
  }
  let hasScopeContent = $derived.by(() => {
    if (!plan) return false;
    if (plan.scopeText.trim()) return true;
    if (outlineMaterial || sheets.length > 0) return true;
    if (!scope) return false;
    return (
      scope.lessons.length +
        scope.materials.length +
        scope.notes.length +
        scope.inquiries.length +
        scope.wrongQuestions.length +
        scope.weakPoints.length +
        scope.marks.length >
      0
    );
  });
  let studyMaterialChars = $derived.by(() => {
    if (!scope) return 0;
    let n = 0;
    for (const l of scope.lessons) n += (l.notesMarkdown ?? l.draftMarkdown ?? '').trim().length;
    for (const note of scope.notes) n += (note.markdown ?? '').trim().length;
    for (const q of scope.inquiries) n += (q.text ?? '').trim().length;
    return n;
  });
  let hasStudyMaterial = $derived(studyMaterialChars >= 300);
  let canAutoGenerate = $derived(aiReadyNow && hasStudyMaterial);
  let showReadyBar = $derived.by(() => {
    if (!plan || !overview || overview.questionCount === 0) return false;
    if (plan.stage === 'outline' || plan.stage === 'final') return true;
    if (plan.stage === 'drill' && (resumeDiag || resumeMock)) return true;
    return false;
  });
  let showOutlineSection = $derived.by(() => {
    if (!plan || !overview || overviewLoading) return false;
    if (overview.questionCount > 0) return plan.stage === 'outline';
    if (overview.unassignedCount > 0 && !includeUnassigned) return false;
    return plan.stage === 'outline' && hasScopeContent;
  });

  function openCreate() {
    showForm = true;
  }

  function startEdit() {
    if (!plan) return;
    fTitle = plan.title;
    fDate = plan.date;
    fTime = plan.time ?? '';
    fKind = plan.kind;
    fSpaces = [...plan.spaceIds];
    fScope = plan.scopeText;
    fGoal = plan.goal ?? '';
    fLessons = [...plan.lessonIds];
    editing = true;
  }

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  // The lesson choices follow the courses ticked in the form right now, not the saved plan.
  let formLessons = $derived(allLessons.filter((l) => fSpaces.includes(l.spaceId)));
  let formLessonIds = $derived(fLessons.filter((id) => formLessons.some((l) => l.id === id)));

  function toggleSpace(id: string) {
    fSpaces = toggle(fSpaces, id);
    // Drop lessons of a course that was just unticked so they cannot leak into the saved scope.
    fLessons = fLessons.filter((lid) => allLessons.some((l) => l.id === lid && fSpaces.includes(l.spaceId)));
  }

  function handleQuickCreated(plan: ExamPlan, goToExam: boolean) {
    showForm = false;
    error = '';
    if (goToExam) onNavigate(`/exam/${encodeURIComponent(plan.id)}`);
    else void refresh();
  }

  async function migrateCandidates() {
    if (migrationBusy || !migrationCandidates.length) return;
    migrationBusy = true;
    migrationError = '';
    migrationNotice = '';
    try {
      const current = await previewSpaceExamMigration();
      if (JSON.stringify(current) !== JSON.stringify(migrationCandidates)) {
        migrationCandidates = current;
        migrationNotice = '课程日期有变化，请重新核对后确认。';
        return;
      }
      const { created } = await migrateSpaceExamDates();
      migrationCandidates = await previewSpaceExamMigration();
      migrationNotice = `已迁移 ${created.length} 场考试，原课程日期已保留。`;
      await refresh();
    } catch (err) {
      migrationError = err instanceof Error ? err.message : '迁移失败，请重试。';
    } finally {
      migrationBusy = false;
    }
  }

  async function submitEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!plan) return;
    await updateExamPlan(plan.id, {
      title: fTitle.trim() || plan.title,
      date: fDate || plan.date,
      time: fTime || undefined,
      kind: fKind,
      spaceIds: fSpaces,
      scopeText: fScope.trim(),
      goal: fGoal.trim() || undefined,
      lessonIds: formLessonIds
    });
    editing = false;
  }

  async function setStage(stage: ExamPlanStage) {
    if (!plan || plan.stage === stage) return;
    const updated = await updateExamPlan(plan.id, { stage });
    if (updated) plan = updated;
  }

  function sendAutoAction(kind: 'start' | 'resume-diagnose' | 'resume-mock', count?: number) {
    actionSeq += 1;
    autoAction = { id: actionSeq, kind, count };
  }

  function handleAutoActionHandled(id: number) {
    if (autoAction?.id === id) autoAction = null;
  }

  async function runBarAction(kind: 'start' | 'resume-diagnose' | 'resume-mock', countOverride?: number) {
    if (!plan) return;
    const targetStage: ExamPlanStage = kind === 'resume-mock' ? 'mock' : 'diagnose';
    if (plan.stage !== targetStage) {
      const updated = await updateExamPlan(plan.id, { stage: targetStage });
      if (updated) plan = updated;
      void refresh();
    }
    sendAutoAction(kind, kind === 'start' ? (countOverride ?? overview?.questionCount) : undefined);
  }

  async function includeUnassignedAndStart() {
    if (!plan) return;
    includeUnassigned = true;
    const ov = await refreshOverview(plan.id);
    const count = ov?.questionCount ?? 0;
    if (count === 0) return;
    await runBarAction('start', count);
  }

  async function handleQuestionSaved(_question: BankQuestion, _spaceId: string) {
    if (!plan) return;
    if (plan.lessonIds.length > 0) includeUnassigned = true;
    if (plan.stage !== 'diagnose') {
      const updated = await updateExamPlan(plan.id, { stage: 'diagnose' });
      if (updated) plan = updated;
    }
    const ov = await refreshOverview(plan.id);
    void refresh();
    const count = ov?.questionCount ?? overview?.questionCount ?? 0;
    if (count > 0) sendAutoAction('start', count);
  }

  async function makeSheet(kind: ExamSheetKind) {
    if (!plan || busySheet) return;
    busySheet = kind;
    streamingSheet = '';
    if (kind === 'outline') outlineProgress = 0;
    error = '';
    try {
      const sheet = await generateExamSheet(plan.id, kind, {
        useAi: aiReady(),
        onDelta: (_d, full) => {
          streamingSheet = full;
          if (kind === 'outline') outlineProgress = estimateOutlineProgress(full.length);
        }
      });
      openSheetId = sheet.id;
      if (kind === 'outline') {
        outlineProgress = 100;
        await refresh();
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '生成失败';
    } finally {
      busySheet = null;
      streamingSheet = '';
      if (kind === 'outline') outlineProgress = 0;
    }
  }

  function printSheet() {
    if (!sheetEl || !openSheet) return;
    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) return;
    const doc = win.document;
    doc.title = openSheet.title;
    const style = doc.createElement('style');
    style.textContent = `body{font:15px/1.75 "Literata","Noto Serif SC",serif;max-width:760px;margin:32px auto;padding:0 24px;color:#1b2230}
      h1,h2,h3{font-family:system-ui,"Microsoft YaHei",sans-serif;line-height:1.3}math{font-size:1.05em}
      table{border-collapse:collapse}td,th{border:1px solid #ccd;padding:4px 8px}@page{margin:18mm}`;
    doc.head.appendChild(style);
    doc.body.appendChild(doc.importNode(sheetEl, true));
    win.setTimeout(() => win.print(), 300);
  }

  async function removePlan() {
    if (!plan) return;
    await deleteExamPlan(plan.id);
    onNavigate('/exam');
  }
</script>

{#snippet planForm(onsubmit: (e: SubmitEvent) => void, submitLabel: string, onCancel: () => void, withLessons: boolean)}
  <form class="v-surface plan-form" {onsubmit}>
    <div class="v-form-grid">
      <label class="v-field">考试名称<input bind:value={fTitle} placeholder="比如：概率论期末" required /></label>
      <label class="v-field">日期<input type="date" bind:value={fDate} required /></label>
      <label class="v-field">时间（可不填）<input type="time" bind:value={fTime} /></label>
      <label class="v-field">类型
        <select bind:value={fKind}>
          {#each Object.entries(KIND_LABEL) as [id, label] (id)}<option value={id}>{label}</option>{/each}
        </select>
      </label>
    </div>
    <fieldset class="v-field courses">
      <legend>涉及的课程</legend>
      {#if spaces.length === 0}
        <span class="v-hint">还没有课程。可以先建考试，之后再关联；或者先去「课程」建一门。</span>
      {/if}
      <div class="chips">
        {#each spaces as s (s.id)}
          <button type="button" class="v-chip" aria-pressed={fSpaces.includes(s.id)} onclick={() => toggleSpace(s.id)}>{s.name}</button>
        {/each}
      </div>
    </fieldset>
    {#if withLessons && formLessons.length > 0}
      <fieldset class="v-field courses">
        <legend>范围内的课堂（不选就是所选课程的全部课堂）</legend>
        <div class="chips">
          {#each formLessons as l (l.id)}
            <button type="button" class="v-chip" aria-pressed={formLessonIds.includes(l.id)} onclick={() => (fLessons = toggle(fLessons, l.id))}>
              {#if fSpaces.length > 1}{spaceName[l.spaceId] ?? '课程'} · {/if}{l.title}
            </button>
          {/each}
        </div>
      </fieldset>
    {/if}
    <label class="v-field">老师划的范围<textarea bind:value={fScope} rows="3" placeholder="比如：第 1–6 章，4.3 节不考；大题偏重随机变量函数的分布"></textarea></label>
    <label class="v-field">目标（可不填）<input bind:value={fGoal} placeholder="比如：85 分以上 / 先保证及格" /></label>
    <div class="v-actions">
      <button type="submit" class="btn btn-primary"><Icon name="check" size={16} />{submitLabel}</button>
      <button type="button" class="btn btn-ghost" onclick={onCancel}>取消</button>
    </div>
  </form>
{/snippet}

{#if loading}
  <div class="v-page"><p class="v-empty" role="status">正在加载…</p></div>
  {:else if planId && !plan}
  <div class="v-page">
    <div class="v-empty"><strong>找不到这场考试</strong>它可能已经被删除了。</div>
    <div class="v-actions">
      {#if returnCourse && onReturnCourse}
        <button type="button" class="btn btn-primary" onclick={() => onReturnCourse?.()}>
          <Icon name="back" size={16} />返回课程
        </button>
      {/if}
      <button type="button" class="btn" onclick={() => onNavigate('/exam')}><Icon name="back" size={16} />返回备考</button>
    </div>
  </div>
{:else if plan}
  {@const left = daysLeft(plan.date)}
  <div class="exam-layout" class:with-side={showCompanion}>
    <div class="v-page exam-main">
      <div class="exam-back-row">
        <button type="button" class="back" onclick={() => onNavigate('/exam')}><Icon name="back" size={14} />全部考试</button>
        {#if returnCourse && onReturnCourse}
          <button type="button" class="btn btn-sm return-course-btn" onclick={() => onReturnCourse?.()}>
            <Icon name="back" size={14} />返回课程
          </button>
        {/if}
      </div>
      <header class="v-head">
        <div class="v-head-row">
          <div>
            <h1 class="v-title">{plan.title}</h1>
            <p class="v-sub">
              {plan.date}{plan.time ? ` ${plan.time}` : ''} · {KIND_LABEL[plan.kind]}
              {#each plan.spaceIds as id (id)}{#if spaceName[id]} · {spaceName[id]}{/if}{/each}
            </p>
          </div>
          <div class="countdown" class:is-near={left >= 0 && left <= 7}>
            {#if left > 0}<strong>{left}</strong><span>天后</span>{:else if left === 0}<strong>今天</strong>{:else}<span>已结束</span>{/if}
          </div>
        </div>
        {#if plan.scopeText}<p class="scope-text">{plan.scopeText}</p>{:else}<p class="v-hint">还没填写考试范围 · 不填默认整门课</p>{/if}
        {#if plan.goal}<p class="v-hint">目标：{plan.goal}</p>{/if}
        <div class="v-actions">
          <button type="button" class="btn btn-sm" onclick={startEdit}><Icon name="pen" size={13} />改范围</button>
          <button type="button" class="btn btn-sm" aria-pressed={showCompanion} title="Ctrl + J" onclick={() => setCompanionOpen(!showCompanion)}>
            <Icon name="sparkles" size={13} />{showCompanion ? '收起 AI' : '问 AI'}
          </button>
          <button type="button" class="btn btn-sm btn-ghost" onclick={removePlan}><Icon name="trash" size={13} />删除</button>
        </div>
      </header>

      {#if editing}
        {@render planForm(submitEdit, '保存', () => (editing = false), true)}
      {/if}
      {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

      {#if practiceSet && practiceSet.planId === plan.id}
        <section class="v-section practice-set" aria-label="本次题组">
          <div class="sheet-head">
            <h2 class="v-section-title">本次题组 <small>{practiceSet.label ?? `${practiceSet.questionIds.length} 道题`}</small></h2>
            <div class="v-actions">
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (practiceSet = null)}>收起</button>
            </div>
          </div>
          {#key practiceSet.id}
            <ExamPractice
              {plan}
              stage={plan.stage === 'diagnose' || plan.stage === 'drill' || plan.stage === 'mock' ? plan.stage : 'drill'}
              {spaceName}
              questionSet={practiceSet}
              onCloseQuestionSet={() => (practiceSet = null)}
              onOpenSpace={(id, tab) => onOpenSpace(id, tab)}
              onGoSettings={() => onGoSettings('ai')}
            />
          {/key}
        </section>
      {/if}

      {#if overviewLoading || (!overview && !overviewError)}
        <p class="v-empty" role="status">正在统计范围内的题目…</p>
      {:else if !overview}
        <p class="alert alert-error" role="alert">{overviewError || '暂时无法统计范围内的题目。'}</p>
        <div class="v-actions">
          <button type="button" class="btn btn-sm" onclick={() => void refreshOverview(plan?.id)}>重试</button>
        </div>
      {:else if overview.questionCount === 0}
        {#if overview.unassignedCount > 0 && !includeUnassigned}
          <section class="exam-state-card" aria-label="纳入未归课堂的题目">
            <div class="exam-state-copy">
              <strong>题库里有 {overview.unassignedCount} 道题还没归到课堂</strong>
              <p>这场考试限定了具体课堂，这些题暂时不算在范围内。要把它们一起算进来做诊断吗？</p>
            </div>
            <div class="v-actions">
              <button type="button" class="btn btn-primary" onclick={() => void includeUnassignedAndStart()}>
                <Icon name="play" size={15} />纳入并开始诊断（{overview.unassignedCount} 题）
              </button>
            </div>
          </section>
        {:else}
          <ExamStartEmpty
            {plan}
            {spaces}
            {spaceName}
            aiReady={aiReadyNow}
            {canAutoGenerate}
            {hasStudyMaterial}
            onOpenArticle={(id) => onOpenArticle(id)}
            onOpenSpace={(id, tab) => onOpenSpace(id, tab)}
            {onGoSettings}
            onQuestionSaved={handleQuestionSaved}
          />
        {/if}
      {:else}
        {#if showReadyBar}
          <section class="exam-next" aria-label="下一步">
            <div class="exam-next-copy">
              <strong>
                {#if resumeDiag}上次诊断还有 {resumeDiag.targetQuestionCount - resumeDiag.answers.length} 题没做完
                {:else if resumeMock}有一套模考还没交卷
                {:else}范围内的题准备好了{/if}
              </strong>
              <span class="v-hint">
                范围内共 {overview.questionCount} 道题{#if overview.openWrong} · {overview.openWrong} 道错题待练{/if}{#if overview.questionCount === 1} · 只有 1 道题，先试做熟悉流程{/if}
              </span>
            </div>
            <div class="v-actions">
              {#if resumeDiag}
                <button type="button" class="btn btn-primary" onclick={() => void runBarAction('resume-diagnose')}>
                  <Icon name="play" size={15} />继续上次诊断（{resumeDiag.answers.length}/{resumeDiag.targetQuestionCount}）
                </button>
              {:else if resumeMock}
                <button type="button" class="btn btn-primary" onclick={() => void runBarAction('resume-mock')}>
                  <Icon name="exam" size={15} />继续没交卷的模考
                </button>
              {:else}
                <button type="button" class="btn btn-primary" onclick={() => void runBarAction('start')}>
                  <Icon name="brain" size={15} />开始诊断（{overview.questionCount} 题）
                </button>
              {/if}
            </div>
          </section>
        {/if}

        <ol class="stages" aria-label="备考阶段">
          {#each STAGES as s, i (s.id)}
            {@const idx = STAGES.findIndex((x) => x.id === plan!.stage)}
            <li>
              <button type="button" class="stage" class:is-current={s.id === plan.stage} class:is-done={i < idx} onclick={() => setStage(s.id)}>
                <span class="stage-n">{i + 1}</span>
                <span class="stage-label">{s.label}</span>
              </button>
            </li>
          {/each}
        </ol>
        <p class="v-hint stage-hint">{STAGES.find((s) => s.id === plan!.stage)?.hint}</p>
      {/if}

      {#key plan.id}
        <ExamMaterials {plan} names={spaceName} empty={scope?.materials.length === 0} onOpen={onOpenArticle} />
      {/key}

      {#if showOutlineSection}
        <section class="v-section">
          <h2 class="v-section-title">这学期在范围里留下的 <small>来自课堂、提问、错题和笔记</small></h2>
          {#if !scope}
            <p class="v-hint">正在收集…</p>
          {:else}
            {@const openInq = scope.inquiries.filter((q) => q.status === 'open')}
            {@const openMarks = scope.marks.filter((m) => !m.resolved)}
            <ul class="v-list">
              <li class="scope-row"><span class="scope-n">{scope.lessons.length}</span>节课堂
                <span class="scope-items">{#each scope.lessons.slice(0, 8) as l (l.id)}<a href={`#/lessons/${encodeURIComponent(l.id)}`}>{l.title}</a>{/each}</span></li>
              <li class="scope-row"><span class="scope-n">{openMarks.length}</span>处课上标了「回头再看」还没解决
                <span class="scope-items">{#each openMarks.slice(0, 5) as m (m.id)}<span>{m.text}</span>{/each}</span></li>
              <li class="scope-row"><span class="scope-n">{openInq.length}</span>个问过但还没验证的问题
                <span class="scope-items">{#each openInq.slice(0, 5) as q (q.id)}<a href={`#/footprints?inquiry=${encodeURIComponent(q.id)}`}>{q.text}</a>{/each}</span></li>
              <li class="scope-row"><span class="scope-n">{scope.wrongQuestions.length}</span>道没掌握的错题</li>
              <li class="scope-row"><span class="scope-n">{scope.weakPoints.length}</span>个薄弱知识点
                <span class="scope-items">{#each scope.weakPoints.slice(0, 8) as k (k.id)}<span>{k.name}</span>{/each}</span></li>
              <li class="scope-row"><span class="scope-n">{scope.notes.length}</span>篇笔记 · <span class="scope-n">{scope.materials.length}</span>份资料
                <span class="scope-items">
                  {#each scope.notes.slice(0, 5) as n (n.id)}<a href={`#/footprints/notes/${encodeURIComponent(n.id)}`}>{n.title}</a>{/each}
                  {#each scope.materials.slice(0, 5) as m (m.id)}<button type="button" class="link-like" onclick={() => onOpenArticle(m.id)}>{m.title}</button>{/each}
                </span></li>
            </ul>
            {#if scope.lessons.length + scope.inquiries.length + scope.wrongQuestions.length === 0}
              <p class="v-hint">范围里还几乎没有积累。导入课程资料或写好课堂笔记后，考点梳理会更完整。</p>
            {/if}
          {/if}
          <div class="v-actions outline-actions">
            {#if latestSheet.outline && busySheet !== 'outline'}
              <button type="button" class="btn btn-primary" onclick={() => (openSheetId = latestSheet.outline!.id)}>
                <Icon name="eye" size={15} />查看考点梳理
              </button>
              <button
                type="button"
                class="btn btn-sm outline-refresh-btn"
                disabled={busySheet !== null}
                aria-label="刷新考点梳理"
                title="对当前内容或版式有异议？换一种输出版式重新梳理"
                onclick={() => void makeSheet('outline')}
              >
                <Icon name="rotate" size={14} />刷新一版
              </button>
            {:else}
              <button type="button" class="btn btn-primary" disabled={busySheet !== null} onclick={() => void makeSheet('outline')}>
                <Icon name="sparkles" size={15} />{busySheet === 'outline' ? '正在梳理…' : '梳理考点'}
              </button>
            {/if}
            <span class="v-hint outline-format-note">
              仅据资料与笔记{#if outlineMaterial}
                {` · 实际保存位置：已同步到${outlineMaterialLabel} · 刷新一版换版式`}
              {:else if latestSheet.outline}
                {' · 仅保存在本次备考，不会自动写入课程资料 · 刷新一版换版式'}
              {:else}
                {` · ${outlineBeforeGenerateNote}`}
              {/if}
            </span>
            {#if outlineMaterial}
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenArticle(outlineMaterial!.id)}>
                <Icon name="library" size={15} />打开课程资料
              </button>
            {/if}
          </div>
        </section>
      {:else if overview && overview.questionCount > 0 && (plan.stage === 'diagnose' || plan.stage === 'drill' || plan.stage === 'mock')}
        <section class="v-section">
          <h2 class="v-section-title">{STAGES.find((s) => s.id === plan!.stage)?.label}
            <small>{plan.lessonIds.length ? `只用范围内 ${plan.lessonIds.length} 节课堂的题` : '用所选课程全部课堂的题'}</small></h2>
          {#if plan.spaceIds.length === 0}
            <p class="v-hint">这场考试还没关联课程。点「改范围」选上课程，就能用课程里的题库做{plan.stage === 'mock' ? '模考' : '练习'}。</p>
          {:else}
            <ExamPractice
              {plan}
              stage={plan.stage}
              {spaceName}
              bind:includeUnassigned
              {autoAction}
              onAutoActionHandled={handleAutoActionHandled}
              onOpenSpace={(id, tab) => onOpenSpace(id, tab)}
              onGoSettings={() => onGoSettings('ai')}
            />
          {/if}
        </section>
      {:else if overview && overview.questionCount > 0}
        <section class="v-section">
          <h2 class="v-section-title">考前资料 <small>{aiReady() ? '有 AI 时由强推理模型撰写，没有时本地整理' : '没配 AI，按你的积累本地整理'}</small></h2>
          <ul class="v-list">
            {#each SHEET_KINDS as kind (kind)}
              <li class="sheet-row">
                <span class="v-row-main">
                  <span class="v-row-title">{EXAM_SHEET_TITLES[kind]}</span>
                  <span class="v-row-meta">
                    {#if latestSheet[kind]}<span>上次生成于 {new Date(latestSheet[kind]!.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>{/if}
                  </span>
                </span>
                {#if latestSheet[kind]}
                  <button type="button" class="btn btn-sm btn-ghost" onclick={() => (openSheetId = latestSheet[kind]!.id)}>查看</button>
                {/if}
                <button type="button" class="btn btn-sm" disabled={busySheet !== null} onclick={() => makeSheet(kind)}>
                  {busySheet === kind ? '生成中…' : latestSheet[kind] ? '重新生成' : '生成'}
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if busySheet === 'outline'}
        <article class="sheet outline-progress" role="status" aria-live="polite">
          <div class="outline-progress-head">
            <p class="outline-progress-title"><Icon name="sparkles" size={15} />{latestSheet.outline ? '正在换一种版式梳理考点…' : '正在梳理考点…'}</p>
            <span class="outline-progress-pct" aria-label={`梳理进度 ${outlineProgress}%`}>{outlineProgress}%</span>
          </div>
          <div class="outline-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={outlineProgress}>
            <div class="outline-progress-fill" style={`width: ${outlineProgress}%`}></div>
          </div>
          <p class="v-hint">
            首次由 AI 自由选择版式，之后沿用已生成的梳理版式；刷新一版会换一种版式。仅依据课程资料、课堂笔记与已有记录，没有试卷时不推断题型或分值；内容较多时会自动续写完整。
          </p>
        </article>
      {:else if busySheet && streamingSheet}
        <article class="sheet"><SafeMarkdown source={streamingSheet} /></article>
      {:else if openSheet}
        <section class="v-section">
          <div class="sheet-head">
            <h2 class="v-section-title">{openSheet.title}<small>{openSheet.origin === 'ai' ? 'AI 撰写' : '本地整理'}{openSheet.kind === 'outline' ? ' · 版式可刷新' : ''}</small></h2>
            <div class="v-actions">
              <button type="button" class="btn btn-sm" onclick={printSheet}><Icon name="external" size={13} />打印 / 存为 PDF</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (openSheetId = null)}>收起</button>
              <button type="button" class="icon-btn" aria-label="删除这份资料" onclick={async () => { await deleteExamSheet(openSheet!.id); openSheetId = null; }}>
                <Icon name="trash" size={13} />
              </button>
            </div>
          </div>
          {#if openSheet.kind === 'outline'}
            <div class="v-actions">
              {#if outlines.length > 1}
                <select aria-label="考点梳理版本" value={openSheet.id} onchange={e => openSheetId = e.currentTarget.value}>
                  {#each outlines as version, i (version.id)}
                    <option value={version.id}>第 {outlines.length - i} 版{i === 0 ? '（最新）' : ''} · {new Date(version.createdAt).toLocaleString('zh-CN')}</option>
                  {/each}
                </select>
              {/if}
              {#if !showCompanion}
                <button type="button" class="btn btn-sm" onclick={() => setCompanionOpen(true)}>和 AI 改这版</button>
              {/if}
              <span class="v-hint">在备考问答里说出修改要求，改稿会另存为新版。</span>
            </div>
          {/if}
          <article class="sheet" bind:this={sheetEl}><SafeMarkdown source={openSheet.markdown} strict={true} /></article>
          {#if openSheet.kind === 'outline'}
            <p class="v-hint outline-saved-line">
              {#if openOutlineMaterialState.state === 'saved'}
                这版已保存到{openOutlineMaterialState.target}：
                <button type="button" class="link-like" onclick={() => onOpenArticle(outlineMaterial!.id)}>打开《{openOutlineMaterialState.title}》</button>
              {:else if openOutlineMaterialState.state === 'mismatch-latest'}
                当前这版仅保存在本次备考；{openOutlineMaterialState.target}中的同名文档与当前版本不同（是另一个版本或已被手动修改）：
                <button type="button" class="link-like" onclick={() => onOpenArticle(outlineMaterial!.id)}>打开《{openOutlineMaterialState.title}》</button>
              {:else if openOutlineMaterialState.state === 'history'}
                正在查看历史版本，这版仅保存在本次备考；{openOutlineMaterialState.target}中保存的是另一版：
                <button type="button" class="link-like" onclick={() => onOpenArticle(outlineMaterial!.id)}>打开《{openOutlineMaterialState.title}》</button>
              {:else}
                这版仅保存在本次备考，没有写入任何课程资料。
              {/if}
            </p>
          {/if}
          {#if openSheet.sources.length > 0}
            <p class="v-hint">依据：{openSheet.sources.map((s) => s.label).join('、')}</p>
          {/if}
        </section>
      {/if}
    </div>

    {#if showCompanion}
      <aside class="exam-side">
        <CompanionPanel
          title="备考问答"
          spaceId={plan.spaceIds.length === 1 ? plan.spaceIds[0] : undefined}
          examPlanId={plan.id}
          outlineId={openSheet?.kind === 'outline' ? openSheet.id : undefined}
          onOpenOutline={showOutline}
          onOpenPractice={openPracticeSet}
          initialSessionId={chatSessionId}
          sessionTitle={`${plan.title} · 备考`}
          contextLabel={companionContextLabel}
          emptyHint="AI 知道这场考试的范围。考前着急可以切到「直接解答」，想吃透就用「深度理解」。"
          allowImages={true}
          onGoSettings={() => onGoSettings('ai')}
          onClose={() => setCompanionOpen(false)}
        />
      </aside>
    {/if}
  </div>
{:else}
  <div class="v-page is-narrow">
    <header class="v-head">
      <div class="v-head-row">
        <div>
          <h1 class="v-title">备考 <Guide id="exam"/></h1>
          <p class="v-sub">小测、期中、期末都在这里。填好范围，系统会把这学期范围内的课堂、提问和错题串起来，一步步带你到考场。</p>
        </div>
        {#if !showForm}
          <button type="button" class="btn btn-primary" onclick={openCreate}><Icon name="plus" size={15} />新建一场考试</button>
        {/if}
      </div>
    </header>

    {#if migrationCandidates.length > 0}
      <section class="migration-card" aria-label="迁移课程考试日期">
        <div>
          <strong>将以下课程的旧日期转为期末考试？</strong>
          <p>确认后会在备考中创建考试，原日期和目标分数会保留。</p>
          <ul>
            {#each migrationCandidates as c (c.spaceId)}
              <li>
                {c.spaceName} · {c.examDate}{c.targetScore != null ? ` · 目标 ${c.targetScore} 分` : ''}
              </li>
            {/each}
          </ul>
        </div>
        <button type="button" class="btn btn-sm" disabled={migrationBusy} onclick={migrateCandidates}><Icon name="sync" size={16} />
          {migrationBusy ? '正在迁移…' : `确认迁移全部 ${migrationCandidates.length} 门课程`}
        </button>
      </section>
    {/if}
    {#if migrationNotice}<p class="v-hint" role="status">{migrationNotice}</p>{/if}
    {#if migrationError}<p class="alert alert-error" role="alert">{migrationError}</p>{/if}

    {#if showForm}
      <div class="quick-create">
        <QuickExamForm
          courses={spaces}
          initialSpaceIds={spaces.length === 1 ? [spaces[0].id] : []}
          onCreated={handleQuickCreated}
          onCancel={() => (showForm = false)}
        />
      </div>
    {/if}
    {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

    {#if plans.length === 0 && !showForm}
      <div class="v-empty">
        <strong>还没有要准备的考试</strong>
        平时不用来这里。等老师说了考试时间和范围，建一场考试，剩下的交给它。
      </div>
    {/if}

    {#if upcoming.length > 0}
      <ul class="v-list">
        {#each upcoming as p (p.id)}
          {@const left = daysLeft(p.date)}
          <li>
            <a class="v-row" href={`#/exam/${encodeURIComponent(p.id)}`}>
              <span class="mini-count" class:is-near={left <= 7}>{left === 0 ? '今天' : `${left}天`}</span>
              <span class="v-row-main">
                <span class="v-row-title">{p.title}</span>
                <span class="v-row-meta">
                  <span>{p.date}</span><span>{KIND_LABEL[p.kind]}</span>
                  {#each p.spaceIds as id (id)}{#if spaceName[id]}<span>{spaceName[id]}</span>{/if}{/each}
                </span>
              </span>
              <span class="v-chip">{STAGES.find((s) => s.id === p.stage)?.label}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}

    {#if past.length > 0}
      <details class="past">
        <summary>已经考完的（{past.length}）</summary>
        <ul class="v-list">
          {#each past as p (p.id)}
            <li><a class="v-row" href={`#/exam/${encodeURIComponent(p.id)}`}><span class="v-row-main"><span class="v-row-title">{p.title}</span><span class="v-row-meta"><span>{p.date}</span></span></span></a></li>
          {/each}
        </ul>
      </details>
    {/if}
  </div>
{/if}

<style>
  .exam-layout { display: grid; grid-template-columns: minmax(0, 1fr); }
  .exam-layout.with-side { grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); gap: 8px; }
  .exam-main { max-width: 920px; }
  .exam-side { position: sticky; top: calc(var(--titlebar-h, 0px) + 16px); height: calc(100dvh - 32px - var(--titlebar-h, 0px)); margin: 16px 16px 16px 0; padding: 14px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); }
  .back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--ink-2); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 6px; margin: 0 0 8px -6px; border-radius: 6px; }
  .back:hover { background: var(--nav-hover); }
  .exam-back-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 0 8px -6px; }
  .exam-back-row .back { margin: 0; }
  .return-course-btn { display: inline-flex; align-items: center; gap: 4px; }
  .countdown { text-align: right; color: var(--ink-2); }
  .countdown strong { display: block; font-family: var(--font-display); font-size: 44px; line-height: 1; color: var(--ink); }
  .countdown span { font-size: 13px; }
  .countdown.is-near strong { color: var(--phase-sunset-accent, #d9705a); }
  .scope-text { margin: 12px 0 0; padding-left: 12px; border-left: 3px solid var(--rule); font-size: 14px; line-height: 1.7; color: var(--ink-2); white-space: pre-wrap; }
  .plan-form { display: flex; flex-direction: column; gap: 14px; margin-bottom: 22px; }
  .quick-create { margin-bottom: 22px; }
  .migration-card { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 16px; margin-bottom: 18px; border-radius: 12px; background: var(--green-wash); border: 1px solid var(--rule); }
  .migration-card strong { display: block; font-size: 14.5px; color: var(--ink); }
  .migration-card p { margin: 6px 0; font-size: 13px; color: var(--ink-2); line-height: 1.6; }
  .migration-card ul { margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink-2); line-height: 1.7; }
  .migration-card .btn { flex: 0 0 auto; }
  .courses { border: 0; padding: 0; margin: 0; }
  .courses legend { padding: 0; margin-bottom: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .stages { list-style: none; margin: 6px 0 4px; padding: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
  .stage { width: 100%; display: flex; align-items: center; gap: 8px; padding: 10px 10px; border-radius: 10px; border: 1px solid var(--rule);
    background: transparent; color: var(--ink-2); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; text-align: left; }
  .stage:hover { border-color: var(--glass-edge-hover); color: var(--ink); }
  .stage-n { flex: none; width: 22px; height: 22px; display: grid; place-items: center; border-radius: 50%; font-size: 12px; background: var(--paper-2); border: 1px solid var(--rule); }
  .stage.is-done { color: var(--ink-3); }
  .stage.is-done .stage-n { background: var(--success, #2ba882); border-color: transparent; color: #fff; }
  .stage.is-current { border-color: var(--ink); color: var(--ink); background: var(--paper-2); }
  .stage.is-current .stage-n { background: var(--ink); color: var(--paper-2); border-color: var(--ink); }
  .stage-hint { margin: 0; }
  .scope-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; padding: 12px 2px; font-size: 14px; color: var(--ink-2); }
  .scope-n { font-family: var(--font-display); font-size: 20px; font-weight: 700; color: var(--ink); min-width: 1.4em; }
  .scope-items { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 4px 14px; padding-left: 2.2em; font-size: 13px; color: var(--ink-3); }
  .scope-items a { color: var(--ink-2); }
  .link-like { border: 0; background: none; padding: 0; font: inherit; color: var(--ink-2); text-decoration: underline; cursor: pointer; }
  .sheet-row { display: flex; align-items: center; gap: 10px; padding: 12px 2px; }
  .sheet-head { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; }
  .sheet-head .v-actions { margin: 0; }
  .sheet { padding: 24px 28px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 15px; line-height: 1.75; }
  .outline-actions { align-items: center; }
  .outline-format-note { margin-left: 2px; }
  .outline-refresh-btn { white-space: nowrap; }
  .outline-progress { display: flex; flex-direction: column; gap: 8px; }
  .outline-progress-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .outline-progress-title { margin: 0; display: flex; align-items: center; gap: 6px; color: var(--ink); font-weight: 600; }
  .outline-progress-pct { flex: none; font-size: 13px; font-weight: 700; color: var(--green-800); font-variant-numeric: tabular-nums; }
  .outline-progress-track { height: 6px; border-radius: 99px; background: var(--paper); border: 1px solid var(--rule); overflow: hidden; }
  .outline-progress-fill { height: 100%; border-radius: inherit; background: var(--green-700); transition: width 180ms ease; }
  .outline-saved-line { margin: 10px 0 0; }
  .mini-count { flex: none; min-width: 48px; padding: 4px 0; text-align: center; border-radius: 8px; font-weight: 700; font-size: 13px; background: var(--paper-2); border: 1px solid var(--rule); color: var(--ink-2); }
  .mini-count.is-near { color: #9a4a17; background: #fdf0e6; border-color: transparent; }
  .past { margin-top: 28px; }
  .past summary { cursor: pointer; font-size: 13.5px; color: var(--ink-3); margin-bottom: 8px; }
  .exam-state-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    margin: 14px 0 18px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }
  .exam-state-copy { min-width: 0; }
  .exam-state-copy strong { display: block; font-size: 14.5px; color: var(--ink); }
  .exam-state-copy p { margin: 4px 0 0; font-size: 13px; line-height: 1.55; color: var(--ink-2); }
  .exam-state-card .v-actions { margin: 0; }
  .exam-next {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    margin: 12px 0 14px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }
  .exam-next-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .exam-next-copy strong { font-size: 14.5px; color: var(--ink); }
  .exam-next .v-actions { margin: 0; }
  @media (max-width: 1000px) {
    .exam-layout.with-side { grid-template-columns: minmax(0, 1fr); }
    .exam-side { position: static; height: 520px; margin: 0 16px 24px; }
    .stages { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
