<script lang="ts">
  import { iceCue } from '../../iceVoiceEvents';
  import { untrack } from 'svelte';
  import {
    assembleExamMock,
    generateExamQuestions,
    getExamDrillQueue,
    getExamPracticeOverview,
    listDiagnosticSessions,
    listExams,
    listQuestions,
    onExamPlansChanged,
    onExamsChanged,
    saveExamDraft,
    startExamDiagnostic,
    startMockExam,
    submitDiagnosticAnswer,
    submitMockExam,
    submitQuestionAttempt,
    type BankQuestion,
    type DetailedDiagnosticResult,
    type DetailedMockExamReport,
    type DiagnosticSession,
    type ExamDrillItem,
    type ExamPlan,
    type ExamPracticeOverview,
    type MockExam,
    type QuestionAttemptResult,
    type ScopedQuestion
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import QuestionInput from './QuestionInput.svelte';
  import type { PracticeRequest } from '../agent/contract';

  type Stage = 'diagnose' | 'drill' | 'mock';
  interface AutoAction {
    id: number;
    kind: 'start' | 'resume-diagnose' | 'resume-mock';
    count?: number;
  }
  interface Props {
    plan: ExamPlan;
    stage: Stage;
    spaceName: Record<string, string>;
    includeUnassigned?: boolean;
    autoAction?: AutoAction | null;
    onAutoActionHandled?: (id: number) => void;
    /** When present, run exactly these saved questions one by one instead of diagnose/drill/mock. */
    questionSet?: PracticeRequest | null;
    onCloseQuestionSet?: () => void;
    onOpenSpace: (id: string, tab?: string) => void;
    onGoSettings: () => void;
  }

  let {
    plan,
    stage,
    spaceName,
    includeUnassigned = $bindable(false),
    autoAction = null,
    onAutoActionHandled,
    questionSet = null,
    onCloseQuestionSet,
    onOpenSpace,
    onGoSettings
  }: Props = $props();

  // Records written by the W1 core carry the plan id; the base types do not declare it.
  type Tagged = { examPlanId?: string };

  let overview = $state<ExamPracticeOverview | null>(null);
  let drillQueue = $state<ExamDrillItem[]>([]);
  let resumeDiag = $state<DiagnosticSession | null>(null);
  let resumeMock = $state<MockExam | null>(null);
  let error = $state('');
  let ready = $state(aiReady());
  let loaded = $state(false);
  let refreshSeq = 0;
  let handledActionId = 0;

  // ---- generating questions ----
  let generating = $state(false);
  let genCount = $state(8);
  let genMsg = $state('');
  let genAbort: AbortController | null = null;

  // ---- runner (one at a time) ----
  type Mode = 'idle' | 'diagnose' | 'drill' | 'mock';
  let mode = $state<Mode>('idle');
  let byId = $state<Map<string, BankQuestion>>(new Map());
  let answer = $state('');
  let busy = $state(false);
  let graded = $state<QuestionAttemptResult | null>(null);
  let shownAt = 0;

  // diagnose
  let diagSession = $state<DiagnosticSession | null>(null);
  let diagQuestion = $state<BankQuestion | null>(null);
  let diagNext = $state<BankQuestion | null>(null);
  let diagDone = $state(false);
  let diagResult = $state<DetailedDiagnosticResult | null>(null);
  let diagCount = $state(8);

  // drill
  let drillItems = $state<ExamDrillItem[]>([]);
  let drillIndex = $state(0);
  let drillRight = $state(0);
  let drillFinished = $state(false);

  // mock
  let mockCount = $state(10);
  let mockMinutes = $state(60);
  let exam = $state<MockExam | null>(null);
  let mockAnswers = $state<Record<string, string>>({});
  let mockReport = $state<DetailedMockExamReport | null>(null);
  let now = $state(Date.now());
  let autoSubmitted = false;

  const opts = () => ({ includeUnassigned });

  function clampQuestionCount(value: number, max: number, fallback: number): number {
    const safeMax = Math.max(1, max);
    const n = Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.max(1, Math.min(safeMax, n));
  }

  let effectiveDiagCount = $derived(overview ? clampQuestionCount(diagCount, overview.questionCount, 8) : Math.max(1, Math.round(diagCount) || 8));
  let effectiveMockCount = $derived(overview ? clampQuestionCount(mockCount, overview.questionCount, 10) : Math.max(1, Math.round(mockCount) || 10));

  async function refresh() {
    const seq = ++refreshSeq;
    const planId = plan.id;
    loaded = false;
    ready = aiReady();
    try {
      const [ov, queue, diags, exams] = await Promise.all([
        getExamPracticeOverview(planId, opts()),
        stage === 'drill' ? getExamDrillQueue(planId, opts()) : Promise.resolve([] as ExamDrillItem[]),
        stage === 'diagnose' ? Promise.all(plan.spaceIds.map((id) => listDiagnosticSessions(id))) : Promise.resolve([]),
        stage === 'mock' && plan.spaceIds[0] ? listExams(plan.spaceIds[0]) : Promise.resolve([] as MockExam[])
      ]);
      if (seq !== refreshSeq || planId !== plan.id) return;
      overview = ov;
      drillQueue = queue;
      resumeDiag = diags.flat().find((s) => (s as Tagged).examPlanId === planId && s.status === 'in_progress' &&
        s.answers.length < s.targetQuestionCount) ?? null;
      resumeMock = exams.find((e) => (e as Tagged).examPlanId === planId && e.status !== 'submitted') ?? null;
      if (ov.questionCount > 0) {
        diagCount = clampQuestionCount(diagCount, ov.questionCount, Math.min(8, ov.questionCount));
        mockCount = clampQuestionCount(mockCount, ov.questionCount, Math.min(10, ov.questionCount));
      }
      error = '';
    } catch (err) {
      if (seq === refreshSeq) error = err instanceof Error ? err.message : '加载练习数据失败';
    } finally {
      if (seq === refreshSeq) loaded = true;
    }
  }

  $effect(() => {
    void plan.id;
    void plan.updatedAt;
    void stage;
    void includeUnassigned;
    untrack(() => void refresh());
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void refresh(); }, 150);
    };
    const offs = [onExamsChanged(schedule), onExamPlansChanged(schedule)];
    return () => { offs.forEach((off) => off()); if (timer) clearTimeout(timer); };
  });

  // Leaving the stage closes any runner; unsent answers in a mock stay as a saved draft.
  // `stage` comes from the parent's plan object, which is replaced on every refresh; the
  // derived only notifies when the value really changes.
  let currentStage = $derived(stage);
  $effect(() => {
    void currentStage;
    return () => untrack(() => { mode = 'idle'; genAbort?.abort(); });
  });

  // A start/resume request from the plan page (after adding the first question or picking
  // "继续上次诊断"): wait until the scope statistics and stored papers are loaded first.
  $effect(() => {
    const act = autoAction;
    if (!act || act.id === handledActionId) return;
    if (!loaded || !overview || overview.questionCount === 0) return;
    if (act.kind === 'start') {
      if (mode !== 'idle' || busy) return;
      handledActionId = act.id;
      untrack(() => {
        onAutoActionHandled?.(act.id);
        void startDiag(act.count);
      });
    } else if (act.kind === 'resume-diagnose') {
      if (!resumeDiag) return;
      handledActionId = act.id;
      untrack(() => {
        onAutoActionHandled?.(act.id);
        void resumeDiagnostic();
      });
    } else if (act.kind === 'resume-mock') {
      if (!resumeMock) return;
      handledActionId = act.id;
      untrack(() => {
        onAutoActionHandled?.(act.id);
        void continueMock();
      });
    }
  });

  async function loadQuestions() {
    const lists = await Promise.all(plan.spaceIds.map((id) => listQuestions(id)));
    byId = new Map(lists.flat().map((q) => [q.id, q]));
  }

  function tagsFor(q: BankQuestion, extra: string[] = []): string[] {
    const tags = [...extra];
    if (plan.spaceIds.length > 1 && spaceName[q.spaceId]) tags.unshift(spaceName[q.spaceId]);
    return tags;
  }

  function sourcesOf(q: BankQuestion | null): string {
    const s = (q as ScopedQuestion | null)?.sources;
    return s?.length ? s.map((x) => x.label).join('、') : '';
  }

  // Stored answers are machine-shaped ("C", "false"); show them the way the question reads.
  function answerText(q: BankQuestion): string {
    if (q.type === 'true_false') return /^(true|t|对|正确|是|√)$/i.test(q.answer.trim()) ? '正确' : '错误';
    if (q.type === 'choice' && q.options?.length) {
      const i = /^[A-Ha-h]$/.test(q.answer.trim()) ? q.answer.trim().toUpperCase().charCodeAt(0) - 65 : -1;
      const opt = q.options[i];
      if (opt) return `${q.answer.trim().toUpperCase()}. ${opt.replace(/^[A-Ha-h][.)、:：]\s*/, '')}`;
    }
    return q.answer;
  }

  function fail(err: unknown, fallback: string) {
    error = err instanceof Error ? err.message : fallback;
  }

  // ---------------- generate ----------------
  async function generate() {
    if (generating) return;
    ready = aiReady();
    if (!ready) { onGoSettings(); return; }
    generating = true;
    genMsg = '';
    error = '';
    genAbort = new AbortController();
    try {
      const res = await generateExamQuestions(plan.id, { count: genCount, signal: genAbort.signal });
      genMsg = res.source === 'ai' ? `新出了 ${res.questions.length} 道题，已放进题库。` : (res.fallbackReason ?? '这次没有出题。');
      await refresh();
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') genMsg = '已停止。已经出好的题保留在题库里。';
      else fail(err, '出题失败');
    } finally {
      generating = false;
      genAbort = null;
    }
  }

  // ---------------- diagnose ----------------
  function sayGrade(g: QuestionAttemptResult) {
    if (g.correct) iceCue('exam_04','exam_05');
    else iceCue(g.scoreRatio > 0 ? 'exam_06' : 'exam_07');
  }

  function resetAnswer() {
    answer = '';
    graded = null;
    shownAt = Date.now();
  }

  async function startDiag(maxQuestions?: number) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const available = overview?.questionCount ?? effectiveDiagCount;
      const wanted = maxQuestions ?? effectiveDiagCount;
      const count = clampQuestionCount(wanted, available, effectiveDiagCount);
      const out = await startExamDiagnostic(plan.id, { ...opts(), maxQuestions: count });
      diagSession = out.session;
      diagQuestion = out.nextQuestion;
      diagDone = false;
      diagResult = null;
      resetAnswer();
      mode = 'diagnose';
    } catch (err) {
      fail(err, '启动诊断失败');
    } finally {
      busy = false;
    }
  }

  async function resumeDiagnostic() {
    const s = resumeDiag;
    if (!s) return;
    await loadQuestions();
    const q = byId.get(s.askedQuestionIds[s.answers.length] ?? '');
    if (!q) { error = '上次诊断的下一题已经不在了，请重新开始一轮。'; return; }
    diagSession = s;
    diagQuestion = q;
    diagDone = false;
    diagResult = null;
    resetAnswer();
    mode = 'diagnose';
  }

  async function submitDiag() {
    if (!diagSession || !diagQuestion || busy || graded) return;
    if (!answer.trim()) { error = '先作答再提交。'; return; }
    busy = true;
    error = '';
    try {
      const out = await submitDiagnosticAnswer(diagSession.id, answer, {
        timeSpentMs: Date.now() - shownAt, useAiGrading: aiReady()
      });
      diagSession = out.session;
      graded = out.graded;
      sayGrade(graded);
      diagNext = out.nextQuestion;
      diagDone = out.completed;
      diagResult = out.result ?? null;
    } catch (err) {
      fail(err, '提交失败');
    } finally {
      busy = false;
    }
  }

  function nextDiag() {
    if (diagDone) { diagQuestion = null; graded = null; return; }
    diagQuestion = diagNext;
    diagNext = null;
    resetAnswer();
  }

  // ---------------- drill ----------------
  function startDrill() {
    if (!drillQueue.length) return;
    drillItems = [...drillQueue];
    drillIndex = 0;
    drillRight = 0;
    drillFinished = false;
    resetAnswer();
    mode = 'drill';
  }

  let drillItem = $derived(drillItems[drillIndex] ?? null);

  async function submitDrill() {
    if (!drillItem || busy || graded) return;
    if (!answer.trim()) { error = '先作答再提交。'; return; }
    busy = true;
    error = '';
    try {
      graded = await submitQuestionAttempt(drillItem.question.id, answer, { useAiGrading: aiReady() });
      sayGrade(graded);
      if (graded.correct) drillRight++;
    } catch (err) {
      fail(err, '提交失败');
    } finally {
      busy = false;
    }
  }

  function nextDrill() {
    if (drillIndex + 1 >= drillItems.length) { drillFinished = true; graded = null; return; }
    iceCue('exam_08');
    drillIndex++;
    resetAnswer();
  }

  function drillReason(item: ExamDrillItem): string {
    if (item.reason === 'wrong') return '错题重练';
    return item.weakSpot ? `薄弱：${item.weakSpot.label}` : '薄弱点';
  }

  // ---------------- mock ----------------
  async function openMock(target: MockExam) {
    await loadQuestions();
    const started = target.status === 'in_progress' && target.startedAt ? target : await startMockExam(target.id);
    exam = started;
    mockAnswers = Object.fromEntries(started.items.map((i) => [i.questionId, i.userAnswer ?? '']));
    mockReport = null;
    autoSubmitted = false;
    now = Date.now();
    mode = 'mock';
  }

  async function startMock() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const assembled = await assembleExamMock(plan.id, {
        ...opts(), questionCount: effectiveMockCount, durationMinutes: mockMinutes, examType: 'mock'
      });
      await openMock(assembled);
      iceCue('exam_20');
    } catch (err) {
      fail(err, '组卷失败');
    } finally {
      busy = false;
    }
  }

  async function continueMock() {
    if (!resumeMock || busy) return;
    busy = true;
    error = '';
    try { await openMock(resumeMock); } catch (err) { fail(err, '打开模考失败'); } finally { busy = false; }
  }

  let deadline = $derived(exam?.startedAt ? exam.startedAt + exam.durationMinutes * 60_000 : 0);
  let remaining = $derived(deadline ? Math.max(0, deadline - now) : 0);
  let answeredCount = $derived(Object.values(mockAnswers).filter((v) => v.trim()).length);

  function clock(ms: number): string {
    const s = Math.ceil(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  $effect(() => {
    if (mode !== 'mock' || mockReport) return;
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });

  // Time is up: hand in once, with whatever is written.
  $effect(() => {
    if (mode === 'mock' && exam && !mockReport && deadline && remaining === 0 && !autoSubmitted) {
      autoSubmitted = true;
      untrack(() => void handIn());
    }
  });

  // Keep a draft so closing the page never loses answers.
  $effect(() => {
    if (mode !== 'mock' || !exam || mockReport) return;
    const id = exam.id;
    const snapshot = JSON.stringify(mockAnswers);
    const t = setTimeout(() => void saveExamDraft(id, JSON.parse(snapshot)).catch(() => {}), 1200);
    return () => clearTimeout(t);
  });

  async function handIn() {
    if (!exam || busy) return;
    busy = true;
    error = '';
    try {
      mockReport = await submitMockExam(exam.id, { ...mockAnswers }, { useAiGrading: aiReady() });
      iceCue('exam_18','exam_09','exam_19');
    } catch (err) {
      fail(err, '交卷失败');
    } finally {
      busy = false;
    }
  }

  function closeRunner() {
    mode = 'idle';
    graded = null;
    void refresh();
  }

  let weak = $derived(overview?.latestDiagnostic?.weak ?? []);
  let pct = (x: number) => `${Math.round(x * 100)}%`;
  let when = (ms: number) => new Date(ms).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // ---------------- question set (from a study result, exact order, no generation/mock) ----------------
  let setActive = $derived(Boolean(questionSet && questionSet.planId === plan.id));
  let setLoading = $state(false);
  let setIssue = $state('');
  let setQuestions = $state<BankQuestion[]>([]);
  let setMissing = $state(0);
  let setTotal = $state(0);
  let setIndex = $state(0);
  let setRight = $state(0);
  let setFinished = $state(false);
  let setAnswer = $state('');
  let setBusy = $state(false);
  let setGraded = $state<QuestionAttemptResult | null>(null);
  let setShownAt = Date.now();
  let setLoadedKey = '';

  let setCurrent = $derived(setQuestions[setIndex] ?? null);

  function resetSetAnswer() {
    setAnswer = '';
    setGraded = null;
    setShownAt = Date.now();
  }

  async function loadQuestionSet(req: PracticeRequest) {
    setLoading = true;
    setIssue = '';
    setQuestions = [];
    setMissing = 0;
    setTotal = req.questionIds.length;
    setIndex = 0;
    setRight = 0;
    setFinished = false;
    setBusy = false;
    resetSetAnswer();
    try {
      const lists = await Promise.all(plan.spaceIds.map((id) => listQuestions(id)));
      const byQuestionId = new Map(lists.flat().map((q) => [q.id, q]));
      const found: BankQuestion[] = [];
      for (const id of req.questionIds) {
        const q = byQuestionId.get(id);
        if (q) found.push(q);
      }
      setQuestions = found;
      setMissing = req.questionIds.length - found.length;
      if (!found.length) setIssue = '这组题已从题库中删除，没有可练习的题目。';
    } catch (err) {
      setIssue = err instanceof Error ? err.message : '读取这组题失败，请稍后重试。';
    } finally {
      setLoading = false;
    }
  }

  $effect(() => {
    const req = questionSet;
    if (!req || req.planId !== plan.id) {
      setLoadedKey = '';
      return;
    }
    const key = `${req.planId}:${req.id}:${req.questionIds.join(',')}`;
    if (key === setLoadedKey) return;
    setLoadedKey = key;
    untrack(() => void loadQuestionSet(req));
  });

  async function submitSet() {
    if (!setCurrent || setBusy || setGraded) return;
    if (!setAnswer.trim()) {
      setIssue = '先作答再提交。';
      return;
    }
    setBusy = true;
    setIssue = '';
    try {
      const result = await submitQuestionAttempt(setCurrent.id, setAnswer, { useAiGrading: aiReady() });
      setGraded = result;
      sayGrade(result);
      if (result.correct) setRight++;
    } catch (err) {
      fail(err, '提交失败');
    } finally {
      setBusy = false;
    }
  }

  function nextSet() {
    if (setIndex + 1 >= setQuestions.length) {
      setFinished = true;
      setGraded = null;
      return;
    }
    iceCue('exam_08');
    setIndex++;
    resetSetAnswer();
  }

  function restartSet() {
    iceCue('exam_15','exam_02');
    setIndex = 0;
    setRight = 0;
    setFinished = false;
    setIssue = '';
    resetSetAnswer();
  }
</script>

{#snippet feedback(g: QuestionAttemptResult, q: BankQuestion)}
  <div class="fb" class:is-right={g.correct} role="status">
    <strong>{g.correct ? '答对了' : g.scoreRatio > 0 ? '部分正确' : '没答对'}</strong>
    <p>{g.feedback}</p>
    {#if !g.correct}<p class="fb-answer">参考答案：{answerText(q)}</p>{/if}
    {#if sourcesOf(q)}<p class="fb-src">出处：{sourcesOf(q)}</p>{/if}
  </div>
{/snippet}

<div class="practice">
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if setActive && questionSet}
    <div class="runner set-runner" aria-label="本次题组练习">
      <div class="runner-head">
        <span>本次题组{questionSet.label ? ` · ${questionSet.label}` : ''}</span>
        {#if onCloseQuestionSet}
          <button type="button" class="btn btn-sm btn-ghost" onclick={onCloseQuestionSet}><Icon name="back" size={15} />返回对话</button>
        {/if}
      </div>
      <p class="set-note">只练这次给出的题目（已存入题库），不会开始整套模考、不会重新出题，也不会自动交卷。先作答再显示解析。</p>
      {#if setLoading}
        <p class="v-hint" role="status">正在读取本次题组…</p>
      {:else if setIssue && setQuestions.length === 0}
        <div class="v-empty">
          <strong>无法开始这组题</strong>
          {setIssue}
          <div class="v-actions">
            {#if onCloseQuestionSet}<button type="button" class="btn btn-primary" onclick={onCloseQuestionSet}>返回对话</button>{/if}
          </div>
        </div>
      {:else if setQuestions.length > 0}
        {#if setMissing > 0}
          <p class="v-hint" role="status">这组题原本共 {setTotal} 道，其中 {setMissing} 道已从题库删除，已跳过。</p>
        {/if}
        {#if setIssue}<p class="alert alert-error" role="alert">{setIssue}</p>{/if}
        {#if setFinished}
          <div class="result">
            <h3>这一组练完了</h3>
            <p>答对 <strong>{setRight}</strong> / {setQuestions.length}{setMissing > 0 ? `（另有 ${setMissing} 道已从题库删除）` : ''}。</p>
            <div class="v-actions">
              <button type="button" class="btn btn-primary" onclick={restartSet}><Icon name="rotate" size={15} />再练一遍</button>
              {#if onCloseQuestionSet}<button type="button" class="btn" onclick={onCloseQuestionSet}>返回对话</button>{/if}
            </div>
          </div>
        {:else if setCurrent}
          <QuestionInput
            question={setCurrent}
            bind:value={setAnswer}
            disabled={setBusy || setGraded !== null}
            label={`第 ${setIndex + 1} / ${setQuestions.length} 题`}
            tags={tagsFor(setCurrent, ['本次题组'])}
            onSubmit={submitSet}
          />
          {#if setGraded}
            {@render feedback(setGraded, setCurrent)}
            {#if setCurrent.explanation}
              <div class="set-explanation">
                <strong>解析</strong>
                <SafeMarkdown source={setCurrent.explanation} />
              </div>
            {/if}
            <div class="v-actions">
              <button type="button" class="btn btn-primary" onclick={nextSet}>
                <Icon name="play" size={16} />{setIndex + 1 >= setQuestions.length ? '完成' : '下一题'}
              </button>
            </div>
          {:else}
            <div class="v-actions">
              <button type="button" class="btn btn-primary" disabled={setBusy} onclick={submitSet}>{setBusy ? '判分中…' : '提交'}</button>
            </div>
          {/if}
        {/if}
      {/if}
    </div>
  {:else if mode === 'idle'}
    <!-- Scope summary & question supply -->
    <div class="supply">
      {#if !overview}
        <p class="v-hint">正在统计范围内的题目…</p>
      {:else}
        <p class="supply-line">
          考试范围内有 <strong>{overview.questionCount}</strong> 道题
          {#if overview.openWrong}· <strong>{overview.openWrong}</strong> 道错题待练{/if}
          {#if overview.masteredWrong}· 已攻克 {overview.masteredWrong} 道{/if}
        </p>
        {#if overview.byLesson.length}
          <div class="lessons">
            {#each overview.byLesson as l (l.lessonId)}
              <span class="lesson-chip" class:is-empty={l.questions === 0}>{l.title}<b>{l.questions}</b></span>
            {/each}
          </div>
        {/if}
        {#if overview.unassignedCount > 0}
          <label class="unassigned">
            <input type="checkbox" bind:checked={includeUnassigned} />
            把课程题库里没标课堂的 {overview.unassignedCount} 道题也算进来
          </label>
        {/if}
        <div class="gen">
          <button type="button" class="btn btn-sm" disabled={generating} onclick={generate}>
            <Icon name="sparkles" size={13} />{generating ? '正在根据课堂材料出题…' : '根据范围内的课堂材料出题'}
          </button>
          {#if generating}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => genAbort?.abort()}>停止</button>
          {:else}
            <select bind:value={genCount} aria-label="出题数量">
              {#each [5, 8, 12, 20] as n (n)}<option value={n}>{n} 道</option>{/each}
            </select>
          {/if}
          <span class="v-hint">{ready ? '用强推理模型，每道题都标出处' : '需要先配置 AI'}</span>
        </div>
        {#if genMsg}<p class="v-hint gen-msg" role="status">{genMsg}</p>{/if}
      {/if}
    </div>

    {#if overview && overview.questionCount === 0}
      <div class="v-empty">
        <strong>范围里还没有题</strong>
        可以点上面的按钮，从这些课堂的笔记、板书和提问里出题；也可以去课程题库手动加题或导入往年卷。
        <div class="v-actions">
          {#each plan.spaceIds as id (id)}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenSpace(id, 'exams')}><Icon name="exam" size={16} />打开「{spaceName[id] ?? '课程'}」题库</button>
          {/each}
        </div>
      </div>
    {:else if overview && stage === 'diagnose'}
      {#if overview.latestDiagnostic}
        {@const d = overview.latestDiagnostic}
        <div class="last">
          <p>上次诊断 {when(d.completedAt)}，正确率 <strong>{d.accuracy}%</strong></p>
          {#if weak.length}
            <ul class="weak">
              {#each weak as w (w.kind + w.id)}
                <li><span class="weak-kind">{w.kind === 'lesson' ? '课堂' : '知识点'}</span>{w.label}<span class="weak-acc">{pct(w.accuracy)} · {w.attempts} 次</span></li>
              {/each}
            </ul>
            <p class="v-hint">这些会排进「专项训练」。</p>
          {:else}
            <p class="v-hint">暂时没有明显的薄弱点（至少做过 2 次、正确率低于 70% 才算）。</p>
          {/if}
        </div>
      {/if}
      {#if resumeDiag}
        <div class="v-actions">
          <button type="button" class="btn btn-primary" disabled={busy} onclick={resumeDiagnostic}>
            <Icon name="play" size={15} />继续上次诊断（{resumeDiag.answers.length}/{resumeDiag.targetQuestionCount}）
          </button>
          <label class="inline-field">题数
            <input type="number" min="1" max={overview.questionCount} bind:value={diagCount} />
          </label>
          <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => void startDiag()}>
            重新开始一轮（{effectiveDiagCount} 题）
          </button>
        </div>
      {:else}
        <div class="v-actions">
          <button type="button" class="btn btn-primary" disabled={busy} onclick={() => void startDiag()}>
            <Icon name="brain" size={15} />{overview.latestDiagnostic ? '再诊断一轮' : '开始诊断'}（{effectiveDiagCount} 题）
          </button>
          <label class="inline-field">题数
            <input type="number" min="1" max={overview.questionCount} bind:value={diagCount} />
          </label>
        </div>
      {/if}
      {#if overview.questionCount === 1}
        <p class="v-hint">范围内只有 1 道题，先试做熟悉流程；不会据此给出薄弱点结论。</p>
      {:else}
        <p class="v-hint">自适应出题：答对变难、答错变易，做完会标出范围里哪些课堂、哪些知识点最薄弱。</p>
      {/if}
    {:else if overview && stage === 'drill'}
      {#if drillQueue.length === 0}
        <div class="v-empty">
          <strong>暂时没有要专项训练的题</strong>
          错题和诊断出的薄弱点会自动排进来。可以先做一轮诊断，或者直接去模考。
        </div>
      {:else}
        <ul class="v-list drill-list">
          {#each drillQueue.slice(0, 6) as item (item.question.id)}
            <li class="drill-row">
              <span class="v-chip">{drillReason(item)}</span>
              <span class="drill-prompt">{item.question.prompt}</span>
            </li>
          {/each}
        </ul>
        {#if drillQueue.length > 6}<p class="v-hint">还有 {drillQueue.length - 6} 道。</p>{/if}
        <div class="v-actions">
          <button type="button" class="btn btn-primary" onclick={startDrill}><Icon name="review" size={15} />开始专项训练（{drillQueue.length} 道）</button>
        </div>
        <p class="v-hint">先练错题，再补薄弱点的题。同一道错题连续答对两次就算攻克。</p>
      {/if}
    {:else if overview && stage === 'mock'}
      {#if overview.latestMock}
        {@const m = overview.latestMock}
        <div class="last"><p>上次模考 {when(m.submittedAt)}：<strong>{m.score}</strong> / {m.totalPoints} 分</p></div>
      {/if}
      {#if resumeMock}
        <div class="v-actions">
          <button type="button" class="btn btn-primary" disabled={busy} onclick={continueMock}>
            <Icon name="exam" size={16} />继续没交卷的那套
          </button>
          <span class="v-hint">答案已自动保存，可以接着做。</span>
        </div>
      {/if}
      <div class="mock-form">
        <label class="inline-field">题量<input type="number" min="1" max={overview.questionCount} bind:value={mockCount} /></label>
        <label class="inline-field">时长（分钟）<input type="number" min="5" max="300" step="5" bind:value={mockMinutes} /></label>
        <button type="button" class={resumeMock ? 'btn btn-sm' : 'btn btn-primary'} disabled={busy} onclick={startMock}>
          <Icon name="award" size={15} />{resumeMock ? `重新组一套（${effectiveMockCount} 题）` : `组卷并开始计时（${effectiveMockCount} 题）`}
        </button>
      </div>
      <p class="v-hint">从范围内的题里组卷，错题优先，{plan.spaceIds.length > 1 ? '几门课的题会混在一起，' : ''}时间到自动交卷。</p>
    {/if}

  {:else if mode === 'diagnose'}
    <div class="runner">
      <div class="runner-head">
        <span>诊断 · {diagSession ? Math.min(diagSession.answers.length + (graded ? 0 : 1), diagSession.targetQuestionCount) : 0} / {diagSession?.targetQuestionCount ?? 0}</span>
        <button type="button" class="btn btn-sm btn-ghost" onclick={closeRunner}>{diagQuestion ? '先停在这里' : '返回'}</button>
      </div>
      {#if diagQuestion}
        <QuestionInput question={diagQuestion} bind:value={answer} disabled={busy || graded !== null} tags={tagsFor(diagQuestion)} onSubmit={submitDiag} />
        {#if graded}
          {@render feedback(graded, diagQuestion)}
          <div class="v-actions"><button type="button" class="btn btn-primary" onclick={nextDiag}><Icon name="play" size={16} />{diagDone ? '看诊断结果' : '下一题'}</button></div>
        {:else}
          <div class="v-actions"><button type="button" class="btn btn-primary" disabled={busy} onclick={submitDiag}>{busy ? '判分中…' : '提交'}</button></div>
        {/if}
      {:else}
        <div class="result">
          <h3>诊断完成</h3>
          {#if diagResult}
            <p>答对 <strong>{diagResult.correctCount}</strong> / {diagResult.totalQuestions}，正确率 <strong>{diagResult.accuracy}%</strong></p>
            {#if diagResult.totalQuestions > 1}
              {#if diagResult.weakAreas.length}
                <p>薄弱知识点：{diagResult.weakAreas.map((w) => `${w.name}（${w.accuracy}%）`).join('、')}</p>
              {/if}
              {#each diagResult.suggestions as s (s)}<p class="v-hint">{s}</p>{/each}
            {:else}
              <p class="v-hint">这只做了 1 道题，先当作试做熟悉流程；多练几道后才会统计薄弱点。</p>
            {/if}
          {/if}
          <div class="v-actions"><button type="button" class="btn btn-primary" onclick={closeRunner}><Icon name="back" size={16} />回到诊断概览</button></div>
        </div>
      {/if}
    </div>

  {:else if mode === 'drill'}
    <div class="runner">
      <div class="runner-head">
        <span>专项训练 · {Math.min(drillIndex + 1, drillItems.length)} / {drillItems.length} · 答对 {drillRight}</span>
        <button type="button" class="btn btn-sm btn-ghost" onclick={closeRunner}><Icon name="pause" size={16} />{drillFinished ? '返回' : '先练到这里'}</button>
      </div>
      {#if drillFinished}
        <div class="result">
          <h3>这一组练完了</h3>
          <p>答对 <strong>{drillRight}</strong> / {drillItems.length}。{drillRight < drillItems.length
            ? '答错的题已经记进错题本，过一天会再排进来。'
            : '同一道错题再答对一次就算攻克，之后不再排进来。'}</p>
          <div class="v-actions"><button type="button" class="btn btn-primary" onclick={closeRunner}><Icon name="back" size={16} />回到专项训练</button></div>
        </div>
      {:else if drillItem}
        <QuestionInput question={drillItem.question} bind:value={answer} disabled={busy || graded !== null}
          tags={tagsFor(drillItem.question, [drillReason(drillItem)])} onSubmit={submitDrill} />
        {#if graded}
          {@render feedback(graded, drillItem.question)}
          <div class="v-actions"><button type="button" class="btn btn-primary" onclick={nextDrill}><Icon name="play" size={16} />{drillIndex + 1 >= drillItems.length ? '完成' : '下一题'}</button></div>
        {:else}
          <div class="v-actions"><button type="button" class="btn btn-primary" disabled={busy} onclick={submitDrill}>{busy ? '判分中…' : '提交'}</button></div>
        {/if}
      {/if}
    </div>

  {:else if mode === 'mock' && exam}
    <div class="runner">
      <div class="runner-head mock-head">
        <span>{exam.title}</span>
        {#if !mockReport}
          <span class="timer" class:is-low={remaining < 5 * 60_000} role="timer" aria-label="剩余时间">{clock(remaining)}</span>
          <span>已答 {answeredCount} / {exam.items.length}</span>
          <button type="button" class="btn btn-sm btn-ghost" onclick={closeRunner} title="答案已自动保存，之后可以继续"><Icon name="close" size={16} />稍后继续</button>
        {:else}
          <button type="button" class="btn btn-sm btn-ghost" onclick={closeRunner}>返回</button>
        {/if}
      </div>
      {#if mockReport}
        <div class="result">
          <h3><strong>{mockReport.score}</strong> / {mockReport.totalPoints} 分</h3>
          <p>答对 {mockReport.correctCount} · 答错 {mockReport.wrongCount} · 未答 {mockReport.unansweredCount} · 正确率 {mockReport.accuracy}%</p>
          {#if mockReport.knowledgePerformance.length}
            <ul class="weak">
              {#each mockReport.knowledgePerformance as k (k.knowledgePointId)}
                <li>{k.knowledgePointName ?? '知识点'}<span class="weak-acc">{k.correct}/{k.total} · {k.accuracy}%</span></li>
              {/each}
            </ul>
          {/if}
          {#each mockReport.suggestions as s (s)}<p class="v-hint">{s}</p>{/each}
          <div class="v-actions"><button type="button" class="btn btn-primary" onclick={closeRunner}><Icon name="back" size={16} />回到模考</button></div>
        </div>
      {:else}
        <ol class="paper">
          {#each exam.items as item, i (item.questionId)}
            {@const q = byId.get(item.questionId)}
            <li class="paper-item">
              {#if q}
                <QuestionInput question={q} bind:value={mockAnswers[item.questionId]} disabled={busy}
                  label={`${i + 1}.`} tags={tagsFor(q, [`${item.points} 分`])} />
              {:else}
                <p class="v-hint">{i + 1}. 这道题已从题库删除，不计分。</p>
              {/if}
            </li>
          {/each}
        </ol>
        <div class="v-actions">
          <button type="button" class="btn btn-primary" disabled={busy} onclick={handIn}>{busy ? '正在判分…' : '交卷'}</button>
          {#if answeredCount < exam.items.length}<span class="v-hint">还有 {exam.items.length - answeredCount} 道没答</span>{/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .practice { display: flex; flex-direction: column; gap: 14px; }
  .supply { padding: 14px 16px; border-radius: 12px; border: 1px solid var(--rule); background: var(--paper-2); display: flex; flex-direction: column; gap: 10px; }
  .supply-line { margin: 0; font-size: 14px; color: var(--ink-2); }
  .supply-line strong { font-family: var(--font-display); font-size: 18px; color: var(--ink); }
  .lessons { display: flex; flex-wrap: wrap; gap: 6px; }
  .lesson-chip { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 999px; font-size: 12.5px; color: var(--ink-2); border: 1px solid var(--rule); background: var(--paper); }
  .lesson-chip b { font-weight: 700; color: var(--ink); }
  .lesson-chip.is-empty { color: var(--ink-3); }
  .lesson-chip.is-empty b { color: var(--phase-sunset-accent, #d9705a); }
  .unassigned { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-2); cursor: pointer; }
  .gen { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .gen select, .inline-field input { font: inherit; font-size: 13px; padding: 4px 8px; border-radius: 8px; border: 1px solid var(--rule); background: var(--paper); color: var(--ink); }
  .gen .v-hint, .gen-msg { margin: 0; }
  .inline-field { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-2); }
  .inline-field input { width: 72px; }
  .last { padding: 2px 2px; }
  .last p { margin: 0 0 6px; font-size: 14px; color: var(--ink-2); }
  .weak { list-style: none; margin: 6px 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .weak li { display: flex; align-items: baseline; gap: 8px; font-size: 14px; color: var(--ink); }
  .weak-kind { font-size: 11.5px; padding: 0 6px; border-radius: 6px; background: var(--paper-2); border: 1px solid var(--rule); color: var(--ink-3); }
  .weak-acc { margin-left: auto; font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .drill-row { display: flex; align-items: baseline; gap: 10px; padding: 9px 2px; }
  .drill-prompt { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; color: var(--ink-2); }
  .mock-form { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .runner { display: flex; flex-direction: column; gap: 14px; padding: 16px 18px; border-radius: 12px; border: 1px solid var(--rule); background: var(--paper-2); }
  .runner-head { display: flex; align-items: center; gap: 12px; font-size: 13px; color: var(--ink-3); }
  .runner-head > :first-child { font-weight: 600; color: var(--ink-2); margin-right: auto; }
  .mock-head { position: sticky; top: var(--titlebar-h, 0px); z-index: 1; background: var(--paper-2); padding: 4px 0; }
  .timer { font-family: var(--font-display); font-size: 20px; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
  .timer.is-low { color: var(--phase-sunset-accent, #d9705a); }
  .fb { padding: 10px 14px; border-radius: 10px; border-left: 3px solid var(--phase-sunset-accent, #d9705a); background: var(--paper); font-size: 14px; line-height: 1.65; }
  .fb.is-right { border-left-color: var(--success, #2ba882); }
  .fb p { margin: 4px 0 0; color: var(--ink-2); white-space: pre-wrap; }
  .fb-answer { color: var(--ink) !important; }
  .fb-src { font-size: 12.5px; color: var(--ink-3) !important; }
  .result h3 { margin: 0 0 8px; font-size: 18px; }
  .result h3 strong { font-family: var(--font-display); font-size: 30px; }
  .result p { margin: 0 0 6px; font-size: 14px; color: var(--ink-2); }
  .paper { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 18px; }
  .paper-item { padding-bottom: 16px; border-bottom: 1px dashed var(--rule); }
  .set-runner { gap: 12px; }
  .set-note { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--ink-3); }
  .set-explanation { padding: 10px 14px; border-radius: 10px; border: 1px solid var(--rule); background: var(--paper); font-size: 14px; line-height: 1.65; color: var(--ink); min-width: 0; overflow-wrap: anywhere; }
  .set-explanation strong { display: block; margin-bottom: 4px; font-size: 12.5px; color: var(--ink-2); }
  .set-explanation :global(p) { margin: 0 0 6px; }
  .set-explanation :global(table) { max-width: 100%; display: block; overflow-x: auto; }
</style>
