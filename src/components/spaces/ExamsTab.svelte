<script lang="ts">
  import {
    aiConfigured,
    assembleMockExam,
    createQuestion,
    deleteQuestion,
    generateSpaceQuestions,
    getExam,
    getSpace,
    listArticles,
    listExams,
    listKnowledgePoints,
    listQuestions,
    listWrongQuestions,
    onExamsChanged,
    onKnowledgeChanged,
    resolveWrongQuestion,
    saveExamDraft,
    startMockExam,
    submitMockExam,
    submitQuestionAttempt,
    type ArticleSummary,
    type BankQuestion,
    type BankQuestionType,
    type DetailedMockExamReport,
    type KnowledgePoint,
    type MockExam,
    type MockExamErrorDistribution,
    type MockExamKnowledgeStat,
    type MockExamTypeStat,
    type QuestionAttemptResult,
    type StudySpace,
    type WrongQuestion,
    type WrongQuestionStatus
  } from '../../lib';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import AdaptiveDiagnostic from './AdaptiveDiagnostic.svelte';

  interface Props {
    pane?: string;
    onPaneChange?: (tab: string) => void;
    spaceId: string;
    onChanged?: () => void;
    onOpenArticle?: (id: string, page?: number) => void;
  }

  let { spaceId, pane, onPaneChange, onChanged, onOpenArticle }: Props = $props();

  type SubTab = 'bank' | 'mock' | 'diagnostic';
  type BankPane = 'questions' | 'wrongs';

  const TYPE_LABELS: Record<BankQuestionType, string> = {
    choice: '单选题',
    true_false: '判断题',
    fill_blank: '填空题',
    short_answer: '简答题'
  };

  const WRONG_STATUS_LABELS: Record<WrongQuestionStatus, string> = {
    open: '待攻克',
    reviewing: '复习中',
    mastered: '已掌握'
  };

  let subTab = $derived<SubTab>(pane === 'mock' || pane === 'diagnostic' ? pane : 'bank');
  let bankPane = $derived<BankPane>(pane === 'wrongs' ? 'wrongs' : 'questions');

  function selectPane(next: 'exams' | 'wrongs' | 'mock' | 'diagnostic') {
    subTab = next === 'mock' || next === 'diagnostic' ? next : 'bank';
    bankPane = next === 'wrongs' ? 'wrongs' : 'questions';
    onPaneChange?.(next);
  }

  let space = $state<StudySpace | undefined>(undefined);
  let questions = $state<BankQuestion[]>([]);
  let wrongQuestions = $state<WrongQuestion[]>([]);
  let exams = $state<MockExam[]>([]);
  let knowledgePoints = $state<KnowledgePoint[]>([]);
  let articles = $state<ArticleSummary[]>([]);
  let loading = $state(true);

  let noticeMsg = $state('');
  let errorMsg = $state('');

  // Question bank filters
  let typeFilter = $state<BankQuestionType | 'all'>('all');
  let kpFilter = $state('');
  let search = $state('');

  // Wrong book filter
  let wrongStatusFilter = $state<WrongQuestionStatus | 'all'>('all');

  // AI question generation
  let genCount = $state(6);
  let genArticleId = $state('');
  let genKpId = $state('');
  let generatingQuestions = $state(false);
  let genSourceBanner = $state<{ source: 'ai' | 'local'; count: number; reason?: string } | null>(null);

  // Manual create question form
  let showCreateForm = $state(false);
  let qType = $state<BankQuestionType>('choice');
  let qPrompt = $state('');
  let qOptA = $state('');
  let qOptB = $state('');
  let qOptC = $state('');
  let qOptD = $state('');
  let qAnswer = $state('A');
  let qExplanation = $state('');
  let qDifficulty = $state<1 | 2 | 3 | 4 | 5>(3);
  let qKpId = $state('');
  let creatingQuestion = $state(false);

  // Inline practice state
  let practiceDrafts = $state<Record<string, string>>({});
  let practiceResults = $state<Record<string, QuestionAttemptResult>>({});
  let practicingIds = $state<Set<string>>(new Set());
  let confirmingDeleteId = $state<string | null>(null);

  // Mock exam assembly form
  let examTitle = $state('');
  let examDuration = $state(30);
  let examCount = $state(10);
  let examRangeDays = $state(0);
  let examIncludeWrong = $state(true);
  let examType = $state<'mock' | 'practice' | 'diagnostic'>('mock');
  let assembling = $state(false);

  // Active exam taking state
  let activeExam = $state<MockExam | null>(null);
  let examAnswers = $state<Record<string, string>>({});
  let examRemainingSec = $state(0);
  let draftState = $state<'idle' | 'saving' | 'saved'>('idle');
  let submittingExam = $state(false);
  let confirmSubmitEarly = $state(false);
  let draftTimer: ReturnType<typeof setTimeout> | null = null;

  // Exam report state
  let viewingExam = $state<MockExam | null>(null);
  let viewingReport = $state<DetailedMockExamReport | null>(null);

  let loadSeq = 0;

  let kpMap = $derived(new Map(knowledgePoints.map((kp) => [kp.id, kp])));
  let questionMap = $derived(new Map(questions.map((q) => [q.id, q])));
  let articleMap = $derived(new Map(articles.map((a) => [a.id, a])));
  let hasAi = $derived(aiConfigured());

  async function refresh() {
    const seq = ++loadSeq;
    try {
      const [sp, qs, wrongs, exs, kps, arts] = await Promise.all([
        getSpace(spaceId),
        listQuestions(spaceId),
        listWrongQuestions(spaceId),
        listExams(spaceId),
        listKnowledgePoints(spaceId),
        listArticles({ spaceId })
      ]);
      if (seq !== loadSeq) return;
      space = sp;
      questions = qs;
      wrongQuestions = wrongs;
      exams = exs;
      knowledgePoints = kps;
      articles = arts;
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '加载题库与考试数据失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    const currentSpace = spaceId;
    if (!currentSpace) return;
    loading = true;
    void refresh();
    const unsubExams = onExamsChanged(() => {
      void refresh();
    });
    const unsubKp = onKnowledgeChanged(() => {
      void refresh();
    });
    return () => {
      unsubExams();
      unsubKp();
    };
  });

  // Countdown timer during active exam
  $effect(() => {
    const exam = activeExam;
    if (!exam || exam.status === 'submitted') return;
    const startedAt = exam.startedAt ?? Date.now();
    const endAt = startedAt + exam.durationMinutes * 60_000;

    const tick = () => {
      examRemainingSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });

  // Clear pending draft timer on unmount
  $effect(() => {
    return () => {
      if (draftTimer) clearTimeout(draftTimer);
    };
  });

  let openWrongCount = $derived(wrongQuestions.filter((w) => w.status !== 'mastered').length);

  let filteredQuestions = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (kpFilter && item.knowledgePointId !== kpFilter) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        (item.explanation?.toLowerCase().includes(q) ?? false)
      );
    });
  });

  let filteredWrongs = $derived.by(() => {
    return wrongQuestions.filter((w) => {
      if (wrongStatusFilter !== 'all' && w.status !== wrongStatusFilter) return false;
      return true;
    });
  });

  let activeExamAnsweredCount = $derived.by(() => {
    if (!activeExam) return 0;
    return activeExam.items.filter((item) => (examAnswers[item.questionId] ?? '').trim().length > 0).length;
  });

  function setPracticing(id: string, busy: boolean) {
    const next = new Set(practicingIds);
    if (busy) next.add(id);
    else next.delete(id);
    practicingIds = next;
  }

  function formatCountdown(totalSec: number): string {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatDurationLabel(sec: number): string {
    if (sec < 60) return `${sec} 秒`;
    const m = Math.floor(sec / 60);
    const rem = sec % 60;
    return rem > 0 ? `${m} 分 ${rem} 秒` : `${m} 分钟`;
  }

  function handleQuestionTypeSwitch(nextType: BankQuestionType) {
    qType = nextType;
    if (nextType === 'choice') qAnswer = 'A';
    else if (nextType === 'true_false') qAnswer = 'true';
    else qAnswer = '';
  }

  async function handleCreateQuestion(e: SubmitEvent) {
    e.preventDefault();
    if (creatingQuestion) return;
    const prompt = qPrompt.trim();
    if (!prompt) {
      errorMsg = '请填写题目题干';
      return;
    }
    const options =
      qType === 'choice'
        ? [qOptA, qOptB, qOptC, qOptD]
            .map((v, i) => {
              const t = v.trim();
              if (!t) return '';
              const prefix = `${String.fromCharCode(65 + i)}. `;
              return /^[A-Za-z][.)、:]\s*/.test(t) ? t : `${prefix}${t}`;
            })
            .filter(Boolean)
        : undefined;

    if (qType === 'choice' && (!options || options.length < 2)) {
      errorMsg = '单选题至少填写 2 个选项';
      return;
    }
    if (!qAnswer.trim()) {
      errorMsg = '请填写标准答案';
      return;
    }

    creatingQuestion = true;
    errorMsg = '';
    noticeMsg = '';
    try {
      await createQuestion({
        spaceId,
        type: qType,
        prompt,
        options,
        answer: qAnswer.trim(),
        explanation: qExplanation.trim() || undefined,
        difficulty: qDifficulty,
        knowledgePointId: qKpId || undefined,
        sourceType: 'manual'
      });
      qPrompt = '';
      qOptA = '';
      qOptB = '';
      qOptC = '';
      qOptD = '';
      qExplanation = '';
      qAnswer = qType === 'choice' ? 'A' : qType === 'true_false' ? 'true' : '';
      showCreateForm = false;
      noticeMsg = '已将新题目录入本课程题库。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '录题失败';
    } finally {
      creatingQuestion = false;
    }
  }

  async function handleGenerateQuestions() {
    if (generatingQuestions) return;
    generatingQuestions = true;
    errorMsg = '';
    noticeMsg = '';
    genSourceBanner = null;
    try {
      const res = await generateSpaceQuestions(spaceId, {
        count: genCount,
        articleId: genArticleId || undefined,
        knowledgePointId: genKpId || undefined
      });
      genSourceBanner = {
        source: res.source,
        count: res.questions.length,
        reason: res.fallbackReason
      };
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '生成练习题失败';
    } finally {
      generatingQuestions = false;
    }
  }

  async function handlePracticeSubmit(questionId: string) {
    if (practicingIds.has(questionId)) return;
    const ans = (practiceDrafts[questionId] ?? '').trim();
    if (!ans) {
      errorMsg = '请先作答后再判分';
      return;
    }
    setPracticing(questionId, true);
    errorMsg = '';
    try {
      const res = await submitQuestionAttempt(questionId, ans);
      practiceResults = { ...practiceResults, [questionId]: res };
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '判分失败';
    } finally {
      setPracticing(questionId, false);
    }
  }

  async function handleDeleteQuestion(id: string) {
    errorMsg = '';
    try {
      await deleteQuestion(id);
      confirmingDeleteId = null;
      noticeMsg = '题目已移入回收站。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '删除题目失败';
    }
  }

  async function handleResolveWrong(wrong: WrongQuestion) {
    errorMsg = '';
    try {
      await resolveWrongQuestion(wrong.id);
      noticeMsg = '已将该错题标记为已掌握。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '标记失败';
    }
  }

  // ---------- Mock exam workflows ----------

  async function handleAssembleAndStart(e: SubmitEvent) {
    e.preventDefault();
    if (assembling || questions.length === 0) return;
    assembling = true;
    errorMsg = '';
    noticeMsg = '';
    try {
      const assembled = await assembleMockExam(spaceId, {
        title: examTitle.trim() || undefined,
        durationMinutes: Math.max(5, Math.min(240, Math.round(Number(examDuration) || 30))),
        questionCount: Math.max(1, Math.min(questions.length, Math.round(Number(examCount) || 10))),
        rangeDays: examRangeDays > 0 ? examRangeDays : undefined,
        includeWrong: examIncludeWrong,
        examType
      });
      const started = await startMockExam(assembled.id);
      openExamForTaking(started);
      examTitle = '';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '组卷失败';
    } finally {
      assembling = false;
    }
  }

  function openExamForTaking(exam: MockExam) {
    viewingExam = null;
    viewingReport = null;
    confirmSubmitEarly = false;
    draftState = 'idle';
    activeExam = exam;
    const initAnswers: Record<string, string> = {};
    for (const item of exam.items) {
      if (item.userAnswer) initAnswers[item.questionId] = item.userAnswer;
    }
    examAnswers = initAnswers;
  }

  async function handleContinueExam(exam: MockExam) {
    errorMsg = '';
    try {
      const fresh = (await getExam(exam.id)) ?? exam;
      const ready = fresh.status === 'draft' ? await startMockExam(fresh.id) : fresh;
      openExamForTaking(ready);
      await refresh();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '无法进入考试';
    }
  }

  function handleExamAnswerChange(questionId: string, value: string) {
    examAnswers = { ...examAnswers, [questionId]: value };
    const current = activeExam;
    if (!current || current.status === 'submitted') return;
    draftState = 'saving';
    if (draftTimer) clearTimeout(draftTimer);
    const snapshot = { ...examAnswers };
    const examId = current.id;
    draftTimer = setTimeout(async () => {
      try {
        await saveExamDraft(examId, snapshot);
        if (activeExam?.id === examId) {
          draftState = 'saved';
        }
      } catch {
        // Ignore background draft error if already submitted
      }
    }, 450);
  }

  async function handlePauseExitExam() {
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    if (activeExam && activeExam.status !== 'submitted') {
      try {
        await saveExamDraft(activeExam.id, examAnswers);
      } catch {
        // ignore
      }
    }
    activeExam = null;
    confirmSubmitEarly = false;
    await refresh();
  }

  async function handleSubmitActiveExam() {
    if (!activeExam || submittingExam) return;
    const unanswered = activeExam.items.length - activeExamAnsweredCount;
    if (unanswered > 0 && !confirmSubmitEarly) {
      confirmSubmitEarly = true;
      return;
    }
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    submittingExam = true;
    errorMsg = '';
    try {
      const report = await submitMockExam(activeExam.id, examAnswers);
      const saved = await getExam(activeExam.id);
      activeExam = null;
      confirmSubmitEarly = false;
      viewingReport = report;
      viewingExam = saved ?? null;
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '交卷失败';
    } finally {
      submittingExam = false;
    }
  }

  function buildHistoricalReport(exam: MockExam): DetailedMockExamReport {
    const totalQuestions = exam.items.length;
    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;

    const kpBuckets = new Map<string, { total: number; correct: number }>();
    const typeBuckets = new Map<
      BankQuestionType,
      { total: number; correct: number; earnedPoints: number; totalPoints: number }
    >();
    const errorDistribution: MockExamErrorDistribution = {
      unanswered: 0,
      wrongObjective: 0,
      lowScoreSubjective: 0,
      byDifficulty: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    };

    for (const item of exam.items) {
      const q = questionMap.get(item.questionId);
      const isBlank = !(item.userAnswer ?? '').trim();
      if (isBlank) {
        unansweredCount++;
        errorDistribution.unanswered++;
        if (q) errorDistribution.byDifficulty[q.difficulty]++;
      } else if (item.correct) {
        correctCount++;
      } else {
        wrongCount++;
        if (q?.type === 'short_answer') errorDistribution.lowScoreSubjective++;
        else errorDistribution.wrongObjective++;
        if (q) errorDistribution.byDifficulty[q.difficulty]++;
      }

      if (q) {
        const tb = typeBuckets.get(q.type) ?? {
          total: 0,
          correct: 0,
          earnedPoints: 0,
          totalPoints: 0
        };
        tb.total++;
        if (item.correct) tb.correct++;
        tb.earnedPoints = Math.round((tb.earnedPoints + (item.earnedPoints ?? 0)) * 10) / 10;
        tb.totalPoints += item.points;
        typeBuckets.set(q.type, tb);

        if (q.knowledgePointId) {
          const kb = kpBuckets.get(q.knowledgePointId) ?? { total: 0, correct: 0 };
          kb.total++;
          if (item.correct) kb.correct++;
          kpBuckets.set(q.knowledgePointId, kb);
        }
      }
    }

    const byKnowledgePoint: MockExamKnowledgeStat[] = Array.from(kpBuckets.entries())
      .map(([kpId, st]) => ({
        knowledgePointId: kpId,
        knowledgePointName: kpMap.get(kpId)?.name ?? kpId,
        total: st.total,
        correct: st.correct,
        accuracy: Math.round((st.correct / st.total) * 100)
      }))
      .sort((a, b) => a.accuracy - b.accuracy);

    const typePerformance: MockExamTypeStat[] = Array.from(typeBuckets.entries()).map(([type, st]) => ({
      type,
      label: TYPE_LABELS[type],
      total: st.total,
      correct: st.correct,
      accuracy: Math.round((st.correct / st.total) * 100),
      earnedPoints: st.earnedPoints,
      totalPoints: st.totalPoints
    }));

    const weakKnowledgePointIds = byKnowledgePoint.filter((k) => k.accuracy < 70).map((k) => k.knowledgePointId);
    const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const score = exam.score ?? 0;
    const durationSeconds =
      exam.startedAt && exam.submittedAt
        ? Math.max(1, Math.round((exam.submittedAt - exam.startedAt) / 1000))
        : exam.durationMinutes * 60;

    const suggestions: string[] = [];
    if (weakKnowledgePointIds.length > 0) {
      const names = byKnowledgePoint
        .filter((k) => k.accuracy < 70)
        .slice(0, 3)
        .map((k) => k.knowledgePointName ?? k.knowledgePointId);
      suggestions.push(`优先复习失分较多的知识点：${names.join('、')}。`);
    }
    if (unansweredCount > 0) {
      suggestions.push(`本卷有 ${unansweredCount} 题未作答，建议加强限时做题节奏控制。`);
    }
    if (wrongCount + unansweredCount > 0) {
      suggestions.push(`错题已同步进入错题本，建议 24 小时内完成首轮复盘。`);
    } else {
      suggestions.push('本卷全部答对，表现优秀！');
    }

    return {
      examId: exam.id,
      spaceId: exam.spaceId,
      title: exam.title,
      score,
      totalPoints: exam.totalPoints,
      accuracy,
      correctCount,
      wrongCount,
      unansweredCount,
      durationSeconds,
      byKnowledgePoint,
      knowledgePerformance: byKnowledgePoint,
      weakKnowledgePointIds,
      typePerformance,
      errorDistribution,
      suggestions,
      summary: `得分 ${score}/${exam.totalPoints}（正确率 ${accuracy}%）。`,
      generatedAt: exam.submittedAt ?? exam.updatedAt
    };
  }

  async function handleViewHistoryReport(exam: MockExam) {
    const fresh = (await getExam(exam.id)) ?? exam;
    activeExam = null;
    viewingExam = fresh;
    viewingReport = buildHistoricalReport(fresh);
  }

  let reportScorePercent = $derived.by(() => {
    if (!viewingReport || viewingReport.totalPoints <= 0) return 0;
    return Math.round((viewingReport.score / viewingReport.totalPoints) * 100);
  });

  let reportErrorRate = $derived.by(() => {
    if (!viewingReport) return 0;
    const total = viewingReport.correctCount + viewingReport.wrongCount + viewingReport.unansweredCount;
    if (total <= 0) return 0;
    return Math.round(((viewingReport.wrongCount + viewingReport.unansweredCount) / total) * 100);
  });
</script>

<div class="exams-tab">
  <!-- 顶部三子视图切换 -->
  <div class="subtab-bar" role="tablist" aria-label="测验与题库功能切换">
    <button
      type="button"
      role="tab"
      aria-selected={subTab === 'bank'}
      class="subtab-btn"
      class:is-active={subTab === 'bank'}
      onclick={() => selectPane('exams')}
    >
      <span>题库与错题</span>
      <span class="subtab-count">{questions.length}</span>
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={subTab === 'mock'}
      class="subtab-btn"
      class:is-active={subTab === 'mock'}
      onclick={() => selectPane('mock')}
    >
      <span>模拟考试</span>
      <span class="subtab-count">{exams.length}</span>
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={subTab === 'diagnostic'}
      class="subtab-btn"
      class:is-active={subTab === 'diagnostic'}
      onclick={() => selectPane('diagnostic')}
    >
      <span>自适应诊断</span>
    </button>
  </div>

  {#if noticeMsg}
    <div class="alert alert-success" role="status">
      <span>{noticeMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭提示" onclick={() => (noticeMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}
  {#if errorMsg}
    <div class="alert alert-error" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭错误" onclick={() => (errorMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if subTab === 'diagnostic'}
    <AdaptiveDiagnostic {spaceId} {onChanged} onExit={() => selectPane('exams')} />
  {:else if subTab === 'bank'}
    <!-- ============ 题库与错题 ============ -->
    <div class="pane-switch-row">
      <div class="pane-switch" role="tablist" aria-label="题库与错题本切换">
        <button
          type="button"
          role="tab"
          aria-selected={bankPane === 'questions'}
          class="pane-btn"
          class:is-active={bankPane === 'questions'}
          onclick={() => selectPane('exams')}
        >
          课程题库（{questions.length}）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={bankPane === 'wrongs'}
          class="pane-btn"
          class:is-active={bankPane === 'wrongs'}
          onclick={() => selectPane('wrongs')}
        >
          错题本（{openWrongCount} 未掌握 / {wrongQuestions.length}）
        </button>
      </div>

      {#if bankPane === 'questions'}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => (showCreateForm = !showCreateForm)}
        >
          <Icon name={showCreateForm ? 'minus' : 'plus'} size={15} />
          {showCreateForm ? '收起录题表单' : '手动录题'}
        </button>
      {/if}
    </div>

    {#if bankPane === 'questions'}
      <!-- AI 一键出题横幅 -->
      <section class="ai-gen-card tile-card" aria-label="基于课程材料一键出题">
        <div class="ai-gen-head">
          <div>
            <h3 class="card-subtitle">智能出题（{hasAi ? 'AI 引擎已就绪' : '离线本地降级模式'}）</h3>
            <p class="card-hint">
              根据本课程上传资料、知识点与闪卡生成涵盖单选/判断/填空/简答的多题型题库。
            </p>
          </div>
          <button
            type="button"
            class="btn btn-accent btn-sm"
            disabled={generatingQuestions}
            onclick={handleGenerateQuestions}
          >
            <Icon name="sparkles" size={15} />
            {generatingQuestions ? '出题中…' : '一键出题'}
          </button>
        </div>

        <div class="ai-gen-opts">
          <label class="inline-opt">
            <span>题数</span>
            <select class="field-select mini-select" bind:value={genCount}>
              <option value={3}>3 题</option>
              <option value={6}>6 题</option>
              <option value={10}>10 题</option>
            </select>
          </label>

          <label class="inline-opt">
            <span>限定资料</span>
            <select class="field-select mini-select" bind:value={genArticleId}>
              <option value="">全部课程材料</option>
              {#each articles as art (art.id)}
                <option value={art.id}>{art.title}</option>
              {/each}
            </select>
          </label>

          <label class="inline-opt">
            <span>归属知识点</span>
            <select class="field-select mini-select" bind:value={genKpId}>
              <option value="">自动分配</option>
              {#each knowledgePoints as kp (kp.id)}
                <option value={kp.id}>{kp.name}</option>
              {/each}
            </select>
          </label>
        </div>

        {#if genSourceBanner}
          <div class="gen-banner" role="status">
            <span class="source-pill" class:is-ai={genSourceBanner.source === 'ai'}>
              {genSourceBanner.source === 'ai' ? 'AI 生成' : '本地规则降级'}
            </span>
            <span>已新增 {genSourceBanner.count} 道题目。</span>
            {#if genSourceBanner.reason}
              <span class="gen-reason">{genSourceBanner.reason}</span>
            {/if}
          </div>
        {/if}
      </section>

      <!-- 手动录题表单 -->
      {#if showCreateForm}
        <form class="create-card tile-card" onsubmit={handleCreateQuestion}>
          <h3 class="card-subtitle">手动录入新题目</h3>
          <div class="form-grid">
            <div class="form-field">
              <label for="q-type">题型</label>
              <select
                id="q-type"
                class="field-select"
                value={qType}
                onchange={(e) => handleQuestionTypeSwitch(e.currentTarget.value as BankQuestionType)}
              >
                <option value="choice">单选题</option>
                <option value="true_false">判断题</option>
                <option value="fill_blank">填空题</option>
                <option value="short_answer">简答题</option>
              </select>
            </div>

            <div class="form-field">
              <label for="q-diff">难度（1–5 级）</label>
              <select id="q-diff" class="field-select" bind:value={qDifficulty}>
                <option value={1}>1 级 · 入门</option>
                <option value={2}>2 级 · 基础</option>
                <option value={3}>3 级 · 中等</option>
                <option value={4}>4 级 · 进阶</option>
                <option value={5}>5 级 · 挑战</option>
              </select>
            </div>

            <div class="form-field">
              <label for="q-kp">关联知识点（可选）</label>
              <select id="q-kp" class="field-select" bind:value={qKpId}>
                <option value="">不关联</option>
                {#each knowledgePoints as kp (kp.id)}
                  <option value={kp.id}>{kp.name}</option>
                {/each}
              </select>
            </div>

            <div class="form-field is-wide">
              <label for="q-prompt">题干（支持 Markdown 与 LaTeX 公式）*</label>
              <textarea
                id="q-prompt"
                class="field-textarea"
                rows="3"
                placeholder="输入题目题干…"
                bind:value={qPrompt}
                required
              ></textarea>
            </div>

            {#if qType === 'choice'}
              <div class="form-field">
                <label for="q-opt-a">选项 A *</label>
                <input id="q-opt-a" type="text" class="field-input" bind:value={qOptA} placeholder="选项 A 内容" />
              </div>
              <div class="form-field">
                <label for="q-opt-b">选项 B *</label>
                <input id="q-opt-b" type="text" class="field-input" bind:value={qOptB} placeholder="选项 B 内容" />
              </div>
              <div class="form-field">
                <label for="q-opt-c">选项 C</label>
                <input id="q-opt-c" type="text" class="field-input" bind:value={qOptC} placeholder="选项 C 内容" />
              </div>
              <div class="form-field">
                <label for="q-opt-d">选项 D</label>
                <input id="q-opt-d" type="text" class="field-input" bind:value={qOptD} placeholder="选项 D 内容" />
              </div>
              <div class="form-field">
                <label for="q-ans-choice">正确选项 *</label>
                <select id="q-ans-choice" class="field-select" bind:value={qAnswer}>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                  <option value="D">D</option>
                </select>
              </div>
            {:else if qType === 'true_false'}
              <div class="form-field">
                <label for="q-ans-tf">标准答案 *</label>
                <select id="q-ans-tf" class="field-select" bind:value={qAnswer}>
                  <option value="true">正确</option>
                  <option value="false">错误</option>
                </select>
              </div>
            {:else}
              <div class="form-field is-wide">
                <label for="q-ans-text">标准答案（填空多个同义答案可用 | 分隔）*</label>
                <textarea
                  id="q-ans-text"
                  class="field-textarea"
                  rows="2"
                  bind:value={qAnswer}
                  placeholder={qType === 'fill_blank' ? '例如：特征值|eigenvalue' : '输入参考答案与得分要点…'}
                  required
                ></textarea>
              </div>
            {/if}

            <div class="form-field is-wide">
              <label for="q-exp">题目解析（可选）</label>
              <textarea
                id="q-exp"
                class="field-textarea"
                rows="2"
                bind:value={qExplanation}
                placeholder="写下解题思路或易错提醒…"
              ></textarea>
            </div>
          </div>

          <div class="form-actions">
            <button type="button" class="btn btn-sm" onclick={() => (showCreateForm = false)}>取消</button>
            <button type="submit" class="btn btn-primary btn-sm" disabled={creatingQuestion}>
              {creatingQuestion ? '保存中…' : '保存到题库'}
            </button>
          </div>
        </form>
      {/if}

      <!-- 题库筛选栏 -->
      <div class="filter-bar">
        <div class="filter-chips" role="group" aria-label="按题型筛选">
          <button
            type="button"
            class="filter-chip"
            class:is-active={typeFilter === 'all'}
            onclick={() => (typeFilter = 'all')}
          >
            全部 ({questions.length})
          </button>
          {#each ['choice', 'true_false', 'fill_blank', 'short_answer'] as t (t)}
            {@const bt = t as BankQuestionType}
            <button
              type="button"
              class="filter-chip"
              class:is-active={typeFilter === bt}
              onclick={() => (typeFilter = typeFilter === bt ? 'all' : bt)}
            >
              {TYPE_LABELS[bt]}
            </button>
          {/each}
        </div>

        <div class="filter-right">
          {#if knowledgePoints.length > 0}
            <select class="field-select mini-select" aria-label="按知识点筛选" bind:value={kpFilter}>
              <option value="">全部知识点</option>
              {#each knowledgePoints as kp (kp.id)}
                <option value={kp.id}>{kp.name}</option>
              {/each}
            </select>
          {/if}
          <div class="search-wrap">
            <span class="search-icon" aria-hidden="true"><Icon name="search" size={14} /></span>
            <input
              type="search"
              class="search-input"
              placeholder="搜索题干或解析…"
              bind:value={search}
            />
          </div>
        </div>
      </div>

      <!-- 题目列表（支持逐题在线练习与即刻判分） -->
      {#if loading}
        <div class="empty-box">正在加载课程题库…</div>
      {:else if filteredQuestions.length === 0}
        <div class="empty-box tile-card">
          <p class="empty-title">{questions.length === 0 ? '课程题库还没有题目' : '没有符合条件的题目'}</p>
          <p class="empty-sub">点击上方「一键出题」或「手动录题」建立你的专属题库。</p>
        </div>
      {:else}
        <ul class="question-list">
          {#each filteredQuestions as q (q.id)}
            {@const result = practiceResults[q.id]}
            {@const draft = practiceDrafts[q.id] ?? ''}
            {@const busy = practicingIds.has(q.id)}
            {@const linkedArticle = q.articleId ? articleMap.get(q.articleId) : undefined}
            <li class="q-card tile-card">
              <div class="q-card-head">
                <div class="q-badges">
                  <span class="q-badge">{TYPE_LABELS[q.type]}</span>
                  <span class="q-badge is-diff">难度 {q.difficulty}/5</span>
                  {#if q.sourceType === 'ai'}
                    <span class="q-badge is-ai">AI 出题</span>
                  {/if}
                  {#if q.knowledgePointId && kpMap.has(q.knowledgePointId)}
                    <span class="q-badge is-kp">{kpMap.get(q.knowledgePointId)?.name}</span>
                  {/if}
                  {#if linkedArticle && onOpenArticle}
                    <button
                      type="button"
                      class="source-link-btn"
                      onclick={() => onOpenArticle(linkedArticle.id, linkedArticle.lastPage)}
                    >
                      源自《{linkedArticle.title}》
                    </button>
                  {/if}
                </div>

                <div class="q-head-actions">
                  {#if confirmingDeleteId === q.id}
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      onclick={() => handleDeleteQuestion(q.id)}
                    >
                      确认删除
                    </button>
                    <button type="button" class="btn btn-ghost btn-sm" onclick={() => (confirmingDeleteId = null)}>
                      取消
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="icon-btn"
                      aria-label="删除题目"
                      title="移入回收站"
                      onclick={() => (confirmingDeleteId = q.id)}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  {/if}
                </div>
              </div>

              <div class="q-stem">
                <SafeMarkdown source={q.prompt} compact />
              </div>

              <!-- 逐题在线练习区 -->
              <div class="practice-box">
                {#if q.type === 'choice' && q.options}
                  <div class="inline-options">
                    {#each q.options as opt, idx (idx)}
                      {@const letter = String.fromCharCode(65 + idx)}
                      {@const selected = draft === opt || draft === letter}
                      <button
                        type="button"
                        class="opt-chip"
                        class:is-selected={selected}
                        onclick={() => (practiceDrafts = { ...practiceDrafts, [q.id]: opt })}
                      >
                        <span class="opt-key">{letter}</span>
                        <span>{opt.replace(/^[A-Za-z][.)、:]\s*/, '')}</span>
                      </button>
                    {/each}
                  </div>
                {:else if q.type === 'true_false'}
                  <div class="tf-inline">
                    <button
                      type="button"
                      class="opt-chip"
                      class:is-selected={draft === 'true'}
                      onclick={() => (practiceDrafts = { ...practiceDrafts, [q.id]: 'true' })}
                    >
                      正确
                    </button>
                    <button
                      type="button"
                      class="opt-chip"
                      class:is-selected={draft === 'false'}
                      onclick={() => (practiceDrafts = { ...practiceDrafts, [q.id]: 'false' })}
                    >
                      错误
                    </button>
                  </div>
                {:else if q.type === 'fill_blank'}
                  <input
                    type="text"
                    class="field-input"
                    placeholder="输入填空答案后点击提交判分…"
                    value={draft}
                    oninput={(e) => (practiceDrafts = { ...practiceDrafts, [q.id]: e.currentTarget.value })}
                  />
                {:else}
                  <textarea
                    class="field-textarea"
                    rows="2"
                    placeholder="输入你的简答要点…"
                    value={draft}
                    oninput={(e) => (practiceDrafts = { ...practiceDrafts, [q.id]: e.currentTarget.value })}
                  ></textarea>
                {/if}

                <div class="practice-actions">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={busy || !draft.trim()}
                    onclick={() => handlePracticeSubmit(q.id)}
                  >
                    {busy ? '判分中…' : '提交判分'}
                  </button>
                </div>

                {#if result}
                  <div class="attempt-result" class:is-correct={result.correct} class:is-wrong={!result.correct}>
                    <div class="attempt-head">
                      <strong>{result.correct ? '回答正确' : '回答有误（已记入错题本）'}</strong>
                      <span>得分率 {Math.round(result.scoreRatio * 100)}% · {result.gradedBy === 'ai' ? 'AI 阅卷' : '规则判分'}</span>
                    </div>
                    <p>{result.feedback}</p>
                    {#if q.explanation && !result.feedback.includes(q.explanation)}
                      <p class="explain-line">解析：{q.explanation}</p>
                    {/if}
                  </div>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <!-- ============ 错题本 ============ -->
      <div class="filter-bar">
        <div class="filter-chips" role="group" aria-label="按错题状态筛选">
          <button
            type="button"
            class="filter-chip"
            class:is-active={wrongStatusFilter === 'all'}
            onclick={() => (wrongStatusFilter = 'all')}
          >
            全部 ({wrongQuestions.length})
          </button>
          <button
            type="button"
            class="filter-chip"
            class:is-active={wrongStatusFilter === 'open'}
            onclick={() => (wrongStatusFilter = 'open')}
          >
            待攻克 ({wrongQuestions.filter((w) => w.status === 'open').length})
          </button>
          <button
            type="button"
            class="filter-chip"
            class:is-active={wrongStatusFilter === 'reviewing'}
            onclick={() => (wrongStatusFilter = 'reviewing')}
          >
            复习中 ({wrongQuestions.filter((w) => w.status === 'reviewing').length})
          </button>
          <button
            type="button"
            class="filter-chip"
            class:is-active={wrongStatusFilter === 'mastered'}
            onclick={() => (wrongStatusFilter = 'mastered')}
          >
            已掌握 ({wrongQuestions.filter((w) => w.status === 'mastered').length})
          </button>
        </div>
      </div>

      {#if filteredWrongs.length === 0}
        <div class="empty-box tile-card">
          <p class="empty-title">
            {wrongQuestions.length === 0 ? '太棒了，当前课程暂无错题' : '当前状态下没有错题'}
          </p>
          <p class="empty-sub">在题库练习、模拟考试或自适应诊断中答错的题目会自动汇总到这里。</p>
        </div>
      {:else}
        <ul class="question-list">
          {#each filteredWrongs as w (w.id)}
            {@const snap = w.questionSnapshot ?? questionMap.get(w.questionId)}
            {@const retryDraft = practiceDrafts[w.questionId] ?? ''}
            {@const retryRes = practiceResults[w.questionId]}
            {@const retrying = practicingIds.has(w.questionId)}
            <li class="q-card tile-card">
              <div class="q-card-head">
                <div class="q-badges">
                  <span class="wrong-status-badge is-{w.status}">{WRONG_STATUS_LABELS[w.status]}</span>
                  <span class="q-badge">累计错 {w.wrongCount} 次</span>
                  <span class="q-badge">连续答对 {w.consecutiveCorrect}/2</span>
                  {#if w.knowledgePointId && kpMap.has(w.knowledgePointId)}
                    <span class="q-badge is-kp">{kpMap.get(w.knowledgePointId)?.name}</span>
                  {/if}
                </div>

                {#if w.status !== 'mastered'}
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => handleResolveWrong(w)}
                  >
                    <Icon name="check" size={14} />
                    标记已掌握
                  </button>
                {/if}
              </div>

              {#if snap}
                <div class="q-stem">
                  <SafeMarkdown source={snap.prompt} compact />
                </div>
              {/if}

              <div class="wrong-diff-box">
                <div><span class="diff-label">上次错答：</span><span class="wrong-ans">{w.lastWrongAnswer || '（未作答）'}</span></div>
                <div><span class="diff-label">参考答案：</span><span class="correct-ans">{w.correctAnswer ?? snap?.answer ?? '—'}</span></div>
                {#if w.errorReason}
                  <div class="wrong-reason">错因 / 反馈：{w.errorReason}</div>
                {/if}
              </div>

              {#if snap && w.status !== 'mastered'}
                <div class="practice-box">
                  {#if snap.type === 'choice' && snap.options}
                    <div class="inline-options">
                      {#each snap.options as opt, idx (idx)}
                        {@const letter = String.fromCharCode(65 + idx)}
                        <button
                          type="button"
                          class="opt-chip"
                          class:is-selected={retryDraft === opt || retryDraft === letter}
                          onclick={() => (practiceDrafts = { ...practiceDrafts, [w.questionId]: opt })}
                        >
                          <span class="opt-key">{letter}</span>
                          <span>{opt.replace(/^[A-Za-z][.)、:]\s*/, '')}</span>
                        </button>
                      {/each}
                    </div>
                  {:else if snap.type === 'true_false'}
                    <div class="tf-inline">
                      <button
                        type="button"
                        class="opt-chip"
                        class:is-selected={retryDraft === 'true'}
                        onclick={() => (practiceDrafts = { ...practiceDrafts, [w.questionId]: 'true' })}
                      >
                        正确
                      </button>
                      <button
                        type="button"
                        class="opt-chip"
                        class:is-selected={retryDraft === 'false'}
                        onclick={() => (practiceDrafts = { ...practiceDrafts, [w.questionId]: 'false' })}
                      >
                        错误
                      </button>
                    </div>
                  {:else}
                    <input
                      type="text"
                      class="field-input"
                      placeholder="重新作答巩固（连续答对 2 次自动掌握）…"
                      value={retryDraft}
                      oninput={(e) => (practiceDrafts = { ...practiceDrafts, [w.questionId]: e.currentTarget.value })}
                    />
                  {/if}

                  <div class="practice-actions">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      disabled={retrying || !retryDraft.trim()}
                      onclick={() => handlePracticeSubmit(w.questionId)}
                    >
                      {retrying ? '判分中…' : '重做检验'}
                    </button>
                  </div>

                  {#if retryRes}
                    <div class="attempt-result" class:is-correct={retryRes.correct} class:is-wrong={!retryRes.correct}>
                      <p>{retryRes.feedback}</p>
                    </div>
                  {/if}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  {:else}
    <!-- ============ 模拟考试 ============ -->
    {#if activeExam}
      <!-- 正在考试作答态 -->
      <section class="exam-runner tile-card" aria-label="模拟考试作答">
        <header class="exam-sticky-bar">
          <div>
            <h3 class="section-title">{activeExam.title}</h3>
            <div class="exam-runner-meta">
              <span>已答 {activeExamAnsweredCount} / {activeExam.items.length} 题</span>
              <span>满分 {activeExam.totalPoints} 分</span>
              <span class="draft-indicator">
                {#if draftState === 'saving'}
                  正在保存草稿…
                {:else if draftState === 'saved'}
                  已自动保存草稿
                {:else}
                  实时草稿保护中
                {/if}
              </span>
            </div>
          </div>

          <div class="exam-runner-right">
            <div class="countdown-box" class:is-urgent={examRemainingSec <= 300}>
              <span>剩余时间</span>
              <strong>{formatCountdown(examRemainingSec)}</strong>
            </div>

            <button type="button" class="btn btn-sm" onclick={handlePauseExitExam}>
              暂存退出
            </button>

            {#if confirmSubmitEarly}
              <button
                type="button"
                class="btn btn-danger btn-sm"
                disabled={submittingExam}
                onclick={handleSubmitActiveExam}
              >
                {submittingExam ? '交卷阅卷中…' : `仍有 ${activeExam.items.length - activeExamAnsweredCount} 题未答，确认交卷`}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => (confirmSubmitEarly = false)}>
                继续作答
              </button>
            {:else}
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={submittingExam}
                onclick={handleSubmitActiveExam}
              >
                {submittingExam ? '交卷阅卷中…' : '提交交卷'}
              </button>
            {/if}
          </div>
        </header>

        <ol class="exam-items">
          {#each activeExam.items as item, idx (item.questionId)}
            {@const q = questionMap.get(item.questionId)}
            {@const val = examAnswers[item.questionId] ?? ''}
            <li class="exam-item-card">
              <div class="exam-item-head">
                <span class="exam-item-num">第 {idx + 1} 题</span>
                {#if q}
                  <span class="q-badge">{TYPE_LABELS[q.type]}</span>
                  <span class="q-badge is-diff">难度 {q.difficulty}/5</span>
                {/if}
                <span class="exam-item-pts">{item.points} 分</span>
              </div>

              {#if q}
                <div class="q-stem">
                  <SafeMarkdown source={q.prompt} compact />
                </div>

                {#if q.type === 'choice' && q.options}
                  <div class="inline-options">
                    {#each q.options as opt, oIdx (oIdx)}
                      {@const letter = String.fromCharCode(65 + oIdx)}
                      <button
                        type="button"
                        class="opt-chip"
                        class:is-selected={val === opt || val === letter}
                        onclick={() => handleExamAnswerChange(item.questionId, opt)}
                      >
                        <span class="opt-key">{letter}</span>
                        <span>{opt.replace(/^[A-Za-z][.)、:]\s*/, '')}</span>
                      </button>
                    {/each}
                  </div>
                {:else if q.type === 'true_false'}
                  <div class="tf-inline">
                    <button
                      type="button"
                      class="opt-chip"
                      class:is-selected={val === 'true'}
                      onclick={() => handleExamAnswerChange(item.questionId, 'true')}
                    >
                      正确
                    </button>
                    <button
                      type="button"
                      class="opt-chip"
                      class:is-selected={val === 'false'}
                      onclick={() => handleExamAnswerChange(item.questionId, 'false')}
                    >
                      错误
                    </button>
                  </div>
                {:else if q.type === 'fill_blank'}
                  <input
                    type="text"
                    class="field-input"
                    placeholder="填写本题答案…"
                    value={val}
                    oninput={(e) => handleExamAnswerChange(item.questionId, e.currentTarget.value)}
                  />
                {:else}
                  <textarea
                    class="field-textarea"
                    rows="3"
                    placeholder="请写下简答要点…"
                    value={val}
                    oninput={(e) => handleExamAnswerChange(item.questionId, e.currentTarget.value)}
                  ></textarea>
                {/if}
              {:else}
                <p class="muted-note">题目已被删除（ID: {item.questionId}）</p>
              {/if}
            </li>
          {/each}
        </ol>
      </section>
    {:else if viewingReport}
      <!-- 考后完整分析报告 -->
      <section class="exam-report tile-card" aria-label="模拟考试分析报告">
        <div class="report-head">
          <div>
            <h3 class="section-title">{viewingReport.title} · 分析报告</h3>
            <p class="section-desc">
              用时 {formatDurationLabel(viewingReport.durationSeconds)} · 交卷于 {formatRelativeTime(viewingReport.generatedAt)}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => {
              viewingReport = null;
              viewingExam = null;
            }}
          >
            返回模拟考试列表
          </button>
        </div>

        <div class="report-kpis">
          <div class="kpi-box is-primary">
            <span class="kpi-label">总分 / 满分</span>
            <strong class="kpi-val">{viewingReport.score} / {viewingReport.totalPoints}</strong>
            <span class="kpi-sub">得分率 {reportScorePercent}%</span>
          </div>

          <div class="kpi-box">
            <span class="kpi-label">与课程目标对比</span>
            {#if space?.targetScore != null}
              {@const delta = Math.round((viewingReport.score - space.targetScore) * 10) / 10}
              <strong class="kpi-val" class:is-good={delta >= 0} class:is-weak={delta < 0}>
                {delta >= 0 ? `超目标 +${delta}` : `距目标 ${delta}`}
              </strong>
              <span class="kpi-sub">课程目标分 {space.targetScore} 分</span>
            {:else}
              <strong class="kpi-val">{viewingReport.accuracy}%</strong>
              <span class="kpi-sub">未设定目标分（显示正确率）</span>
            {/if}
          </div>

          <div class="kpi-box">
            <span class="kpi-label">错题率 & 答题统计</span>
            <strong class="kpi-val">{reportErrorRate}%</strong>
            <span class="kpi-sub">
              对 {viewingReport.correctCount} · 错 {viewingReport.wrongCount} · 未答 {viewingReport.unansweredCount}
            </span>
          </div>
        </div>

        {#if viewingReport.knowledgePerformance.length > 0}
          <div class="report-section">
            <h4 class="sub-heading">知识点掌握度分布</h4>
            <div class="kp-bars">
              {#each viewingReport.knowledgePerformance as kp (kp.knowledgePointId)}
                <div class="kp-bar-row">
                  <div class="kp-bar-head">
                    <span>{kp.knowledgePointName ?? kp.knowledgePointId}</span>
                    <span class:is-weak-text={kp.accuracy < 70}>{kp.accuracy}%（{kp.correct}/{kp.total}）</span>
                  </div>
                  <div class="bar-track" aria-hidden="true">
                    <div
                      class="bar-fill"
                      class:is-good={kp.accuracy >= 80}
                      class:is-mid={kp.accuracy >= 60 && kp.accuracy < 80}
                      class:is-weak={kp.accuracy < 60}
                      style="width: {Math.max(4, kp.accuracy)}%"
                    ></div>
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        {#if viewingReport.typePerformance.length > 0}
          <div class="report-section">
            <h4 class="sub-heading">题型得分分布</h4>
            <div class="type-grid">
              {#each viewingReport.typePerformance as tp (tp.type)}
                <div class="type-card">
                  <div class="type-card-top">
                    <strong>{tp.label}</strong>
                    <span>{tp.accuracy}%</span>
                  </div>
                  <div class="type-card-sub">
                    答对 {tp.correct}/{tp.total} 题 · 得 {tp.earnedPoints}/{tp.totalPoints} 分
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        <div class="report-section">
          <h4 class="sub-heading">错因分布</h4>
          <div class="err-chips">
            <span class="err-chip">客观错题 {viewingReport.errorDistribution.wrongObjective} 题</span>
            <span class="err-chip">简答低分 {viewingReport.errorDistribution.lowScoreSubjective} 题</span>
            <span class="err-chip">未作答 {viewingReport.errorDistribution.unanswered} 题</span>
          </div>
        </div>

        {#if viewingReport.suggestions.length > 0}
          <div class="report-section">
            <h4 class="sub-heading">学习改进建议</h4>
            <ul class="suggestion-list">
              {#each viewingReport.suggestions as tip, i (i)}
                <li>{tip}</li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if viewingExam}
          <div class="report-section">
            <h4 class="sub-heading">逐题复盘</h4>
            <ol class="review-items">
              {#each viewingExam.items as item, idx (item.questionId)}
                {@const q = questionMap.get(item.questionId)}
                <li class="review-item" class:is-correct={item.correct} class:is-wrong={!item.correct}>
                  <div class="exam-item-head">
                    <span class="exam-item-num">第 {idx + 1} 题</span>
                    {#if q}<span class="q-badge">{TYPE_LABELS[q.type]}</span>{/if}
                    <span class="review-score">{item.earnedPoints ?? 0} / {item.points} 分</span>
                  </div>
                  {#if q}
                    <div class="q-stem"><SafeMarkdown source={q.prompt} compact /></div>
                  {/if}
                  <div class="wrong-diff-box">
                    <div><span class="diff-label">你的作答：</span>{item.userAnswer || '（未作答）'}</div>
                    {#if q}
                      <div><span class="diff-label">参考答案：</span>{q.answer}</div>
                    {/if}
                    {#if item.feedback}
                      <div class="wrong-reason">{item.feedback}</div>
                    {/if}
                  </div>
                </li>
              {/each}
            </ol>
          </div>
        {/if}
      </section>
    {:else}
      <!-- 组卷表单 + 历史试卷 -->
      <form class="assemble-card tile-card" onsubmit={handleAssembleAndStart}>
        <div class="assemble-head">
          <div>
            <h3 class="section-title">智能组卷模拟考试</h3>
            <p class="section-desc">
              按知识点均衡抽题，支持优先纳入未掌握错题；考中实时自动保存草稿，交卷生成多维学情报告。
            </p>
          </div>
        </div>

        {#if questions.length === 0}
          <div class="empty-inline">
            <span>当前课程题库为空，请先切到「题库与错题」添加或生成题目。</span>
            <button type="button" class="btn btn-primary btn-sm" onclick={() => selectPane('exams')}>
              前往题库
            </button>
          </div>
        {:else}
          <div class="form-grid">
            <div class="form-field is-wide">
              <label for="exam-title">试卷标题（留空自动命名）</label>
              <input
                id="exam-title"
                type="text"
                class="field-input"
                placeholder="例如：期中综合全真模拟卷"
                bind:value={examTitle}
              />
            </div>

            <div class="form-field">
              <label for="exam-type">试卷类型</label>
              <select id="exam-type" class="field-select" bind:value={examType}>
                <option value="mock">模拟考试</option>
                <option value="practice">专项练习</option>
                <option value="diagnostic">摸底测试</option>
              </select>
            </div>

            <div class="form-field">
              <label for="exam-count">题数（最多 {questions.length} 题）</label>
              <input
                id="exam-count"
                type="number"
                class="field-input"
                min="1"
                max={questions.length}
                bind:value={examCount}
              />
            </div>

            <div class="form-field">
              <label for="exam-duration">考试时长（分钟）</label>
              <input
                id="exam-duration"
                type="number"
                class="field-input"
                min="5"
                max="240"
                step="5"
                bind:value={examDuration}
              />
            </div>

            <div class="form-field">
              <label for="exam-range">抽题时间范围</label>
              <select id="exam-range" class="field-select" bind:value={examRangeDays}>
                <option value={0}>全部题目</option>
                <option value={7}>近 7 天新题优先</option>
                <option value={30}>近 30 天新题优先</option>
              </select>
            </div>

            <div class="form-field check-field">
              <label class="checkbox-label">
                <input type="checkbox" bind:checked={examIncludeWrong} />
                <span>优先抽选未掌握错题（占比约 40%）</span>
              </label>
            </div>
          </div>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" disabled={assembling}>
              <Icon name="play" size={14} />
              {assembling ? '组卷中…' : '立即组卷并开始考试'}
            </button>
          </div>
        {/if}
      </form>

      <!-- 历史试卷列表 -->
      <section class="history-card tile-card" aria-label="历史模拟考试">
        <h4 class="sub-heading">历史试卷记录（{exams.length}）</h4>
        {#if exams.length === 0}
          <p class="muted-note">还没有模拟考试记录，组一套试卷检验阶段学习成果吧。</p>
        {:else}
          <ul class="history-list">
            {#each exams as ex (ex.id)}
              <li class="history-row">
                <div class="history-info">
                  <div class="history-title-row">
                    <span class="exam-status-pill is-{ex.status}">
                      {ex.status === 'submitted' ? '已交卷' : ex.status === 'in_progress' ? '作答中' : '草稿'}
                    </span>
                    <strong>{ex.title}</strong>
                  </div>
                  <div class="history-meta">
                    <span>{ex.items.length} 题 · {ex.durationMinutes} 分钟</span>
                    {#if ex.status === 'submitted' && ex.score != null}
                      <span>· 得分 {ex.score} / {ex.totalPoints}</span>
                    {/if}
                    <span>· {formatRelativeTime(ex.createdAt)}</span>
                  </div>
                </div>

                <div class="history-actions">
                  {#if ex.status === 'submitted'}
                    <button type="button" class="btn btn-sm" onclick={() => handleViewHistoryReport(ex)}>
                      回看分析报告
                    </button>
                  {:else}
                    <button type="button" class="btn btn-primary btn-sm" onclick={() => handleContinueExam(ex)}>
                      {ex.status === 'in_progress' ? '继续作答' : '开始考试'}
                    </button>
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  {/if}
</div>

<style>
  .exams-tab {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .subtab-bar {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 5px;
    border-radius: 13px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    align-self: flex-start;
  }

  .subtab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: 9px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    transition: all var(--duration-fast) ease;
  }

  .subtab-btn:hover {
    color: var(--ink);
  }

  .subtab-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    box-shadow: var(--shadow);
  }

  .subtab-count {
    padding: 1px 7px;
    border-radius: 99px;
    font-size: 11px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .dismiss-btn {
    color: var(--ink-3);
    display: inline-flex;
    padding: 4px;
    border-radius: 6px;
  }

  .pane-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .pane-switch {
    display: inline-flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .pane-btn {
    padding: 6px 13px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 600;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
  }

  .pane-btn.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 5px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .card-subtitle {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .card-hint {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .ai-gen-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ai-gen-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .ai-gen-opts {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .inline-opt {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .mini-select {
    width: auto;
    min-width: 96px;
    padding: 5px 9px;
    font-size: 12.5px;
    border-radius: 8px;
  }

  .gen-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .source-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .source-pill.is-ai {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .gen-reason {
    color: var(--brass-ink);
  }

  .create-card,
  .assemble-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .form-field.is-wide {
    grid-column: 1 / -1;
  }

  .form-field.check-field {
    grid-column: span 2;
    justify-content: flex-end;
    padding-bottom: 6px;
  }

  .form-field label {
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .filter-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .filter-chip {
    padding: 5px 11px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 500;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .filter-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .search-wrap {
    position: relative;
    min-width: 190px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 6px 10px 6px 32px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
  }

  .question-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .q-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .q-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .q-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .q-badge,
  .wrong-status-badge {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .q-badge.is-diff {
    background: var(--brass-wash);
    border-color: transparent;
    color: var(--brass-ink);
  }

  .q-badge.is-ai,
  .q-badge.is-kp {
    background: var(--green-wash);
    border-color: transparent;
    color: var(--green-800);
  }

  .wrong-status-badge.is-open {
    background: var(--danger-wash);
    border-color: transparent;
    color: var(--danger);
  }

  .wrong-status-badge.is-reviewing {
    background: var(--brass-wash);
    border-color: transparent;
    color: var(--brass-ink);
  }

  .wrong-status-badge.is-mastered {
    background: var(--success-wash);
    border-color: transparent;
    color: var(--success);
  }

  .source-link-btn {
    font-size: 11.5px;
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .q-head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .q-stem {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .practice-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .inline-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .tf-inline {
    display: flex;
    gap: 8px;
  }

  .opt-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
    text-align: left;
  }

  .opt-chip:hover {
    border-color: var(--rule-strong);
    background: var(--paper-2);
  }

  .opt-chip.is-selected {
    border-color: var(--green-700);
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .opt-key {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11.5px;
    font-weight: 700;
    flex-shrink: 0;
  }

  .opt-chip.is-selected .opt-key {
    background: var(--btn-bg);
    border-color: var(--btn-bg);
    color: var(--btn-fg);
  }

  .practice-actions {
    display: flex;
    justify-content: flex-end;
  }

  .attempt-result {
    padding: 10px 12px;
    border-radius: 10px;
    font-size: 13px;
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .attempt-result.is-correct {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 35%, transparent);
    color: var(--success);
  }

  .attempt-result.is-wrong {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 30%, transparent);
    color: var(--danger);
  }

  .attempt-result p {
    margin: 0;
    color: var(--ink);
  }

  .attempt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12.5px;
  }

  .explain-line {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .wrong-diff-box {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--ink);
  }

  .diff-label {
    color: var(--ink-3);
    font-weight: 600;
  }

  .wrong-ans {
    color: var(--danger);
  }

  .correct-ans {
    color: var(--success);
    font-weight: 600;
  }

  .wrong-reason {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  /* Exam runner */
  .exam-runner {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .exam-sticky-bar {
    position: sticky;
    top: calc(var(--titlebar-h, 0px) + 64px);
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule-strong);
  }

  .exam-runner-meta {
    margin-top: 4px;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .draft-indicator {
    color: var(--green-700);
  }

  .exam-runner-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .countdown-box {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border-radius: 9px;
    background: var(--card);
    border: 1px solid var(--rule);
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .countdown-box strong {
    font-family: var(--font-mono);
    font-size: 15px;
    color: var(--ink);
  }

  .countdown-box.is-urgent {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
  }

  .countdown-box.is-urgent strong {
    color: var(--danger);
  }

  .exam-items,
  .review-items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .exam-item-card,
  .review-item {
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .review-item.is-correct {
    border-color: color-mix(in srgb, var(--success) 35%, var(--rule));
  }

  .review-item.is-wrong {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
  }

  .exam-item-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .exam-item-num {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .exam-item-pts,
  .review-score {
    margin-left: auto;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
  }

  /* Report */
  .exam-report {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .report-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .report-kpis {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .kpi-box {
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .kpi-box.is-primary {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
  }

  .kpi-label {
    font-size: 12px;
    color: var(--ink-2);
  }

  .kpi-val {
    font-family: var(--font-display);
    font-size: 22px;
    color: var(--ink);
  }

  .kpi-val.is-good {
    color: var(--success);
  }

  .kpi-val.is-weak {
    color: var(--danger);
  }

  .kpi-sub {
    font-size: 12px;
    color: var(--ink-3);
  }

  .report-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-heading {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .kp-bars {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .kp-bar-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .kp-bar-head {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
    color: var(--ink);
  }

  .is-weak-text {
    color: var(--danger);
    font-weight: 600;
  }

  .bar-track {
    height: 8px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .bar-fill {
    height: 100%;
    border-radius: 99px;
  }

  .bar-fill.is-good {
    background: var(--success);
  }

  .bar-fill.is-mid {
    background: var(--brass);
  }

  .bar-fill.is-weak {
    background: var(--danger);
  }

  .type-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 10px;
  }

  .type-card {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .type-card-top {
    display: flex;
    justify-content: space-between;
    font-size: 13.5px;
    color: var(--ink);
  }

  .type-card-sub {
    margin-top: 4px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .err-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .err-chip {
    padding: 4px 10px;
    border-radius: 99px;
    font-size: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .suggestion-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .empty-inline {
    padding: 14px;
    border-radius: 10px;
    border: 1px dashed var(--rule-strong);
    background: var(--paper-2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--ink-2);
  }

  .history-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .history-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .history-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .history-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 13.5px;
    color: var(--ink);
  }

  .history-meta {
    margin-top: 3px;
    font-size: 12px;
    color: var(--ink-3);
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .exam-status-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--paper);
    color: var(--ink-3);
  }

  .exam-status-pill.is-submitted {
    background: var(--success-wash);
    color: var(--success);
  }

  .exam-status-pill.is-in_progress {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .empty-box {
    text-align: center;
    padding: 32px 20px;
    color: var(--ink-2);
  }

  .empty-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-sub,
  .muted-note {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--ink-3);
  }

  @media (max-width: 760px) {
    .form-grid,
    .inline-options,
    .report-kpis {
      grid-template-columns: 1fr;
    }

    .form-field.check-field {
      grid-column: 1 / -1;
    }
  }
</style>
