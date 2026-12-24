<script lang="ts">
  import {
    listDiagnosticSessions,
    listKnowledgePoints,
    listQuestions,
    onExamsChanged,
    startDiagnostic,
    submitDiagnosticAnswer,
    type BankQuestion,
    type BankQuestionType,
    type DetailedDiagnosticResult,
    type DiagnosticKnowledgeAccuracy,
    type DiagnosticSession,
    type KnowledgePoint,
    type QuestionAttemptResult
  } from '../../lib';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';
  import ImageTextImport from '../ImageTextImport.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';

  interface Props {
    spaceId: string;
    onChanged?: () => void;
    onExit?: () => void;
    /** History-only mode: no start / resume / retry entries, reports stay readable. */
    readOnly?: boolean;
  }

  let { spaceId, onChanged, onExit, readOnly = false }: Props = $props();

  const TIER_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
    1: 'L1 入门',
    2: 'L2 基础',
    3: 'L3 中等',
    4: 'L4 进阶',
    5: 'L5 挑战'
  };

  const TYPE_LABELS: Record<BankQuestionType, string> = {
    choice: '单选题',
    true_false: '判断题',
    fill_blank: '填空题',
    short_answer: '简答题'
  };

  const LEVEL_LABELS: Record<'beginner' | 'intermediate' | 'advanced', string> = {
    beginner: '基础起步阶段',
    intermediate: '中等进阶阶段',
    advanced: '高阶掌握阶段'
  };

  let questions = $state<BankQuestion[]>([]);
  let knowledgePoints = $state<KnowledgePoint[]>([]);
  let sessions = $state<DiagnosticSession[]>([]);
  let loading = $state(true);

  let targetCount = $state(8);
  let starting = $state(false);
  let submitting = $state(false);
  let ocrBusy = $state(false);
  let errorMsg = $state('');

  // Active diagnostic state
  let activeSession = $state<DiagnosticSession | null>(null);
  let currentQuestion = $state<BankQuestion | null>(null);
  let questionShownAt = $state(0);
  let userAnswer = $state('');

  // Immediate feedback after submitting current question
  let lastGraded = $state<QuestionAttemptResult | null>(null);
  let lastGradedQuestion = $state<BankQuestion | null>(null);
  let pendingNextQuestion = $state<BankQuestion | null>(null);
  let pendingCompleted = $state(false);
  let pendingResult = $state<DetailedDiagnosticResult | null>(null);

  // Report viewing state (either freshly finished or selected from history)
  let viewingResult = $state<DetailedDiagnosticResult | null>(null);

  let loadSeq = 0;

  let kpMap = $derived(new Map(knowledgePoints.map((kp) => [kp.id, kp])));
  let questionMap = $derived(new Map(questions.map((q) => [q.id, q])));

  async function refresh() {
    const seq = ++loadSeq;
    try {
      const [qs, kps, hist] = await Promise.all([
        listQuestions(spaceId),
        listKnowledgePoints(spaceId),
        listDiagnosticSessions(spaceId)
      ]);
      if (seq !== loadSeq) return;
      questions = qs;
      knowledgePoints = kps;
      sessions = hist;
      if (qs.length > 0 && targetCount > qs.length) {
        targetCount = Math.min(8, qs.length);
      }
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '加载诊断数据失败';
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
    const unsub = onExamsChanged(() => {
      void refresh();
    });
    return unsub;
  });

  function estimateTierFromSession(session: DiagnosticSession): 1 | 2 | 3 | 4 | 5 {
    const res = session.result as DetailedDiagnosticResult | undefined;
    if (res && typeof res.estimatedTier === 'number') {
      return res.estimatedTier;
    }
    if (res?.estimatedLevel === 'advanced') return 4;
    if (res?.estimatedLevel === 'intermediate') return 3;
    return session.currentDifficulty;
  }

  function toDetailedResult(session: DiagnosticSession): DetailedDiagnosticResult | null {
    const raw = session.result;
    if (!raw) return null;
    const maybe = raw as Partial<DetailedDiagnosticResult>;
    const estimatedTier = estimateTierFromSession(session);

    let knowledgeAccuracy: DiagnosticKnowledgeAccuracy[];
    if (Array.isArray(maybe.knowledgeAccuracy) && maybe.knowledgeAccuracy.length > 0) {
      knowledgeAccuracy = maybe.knowledgeAccuracy;
    } else {
      const buckets = new Map<string, { total: number; correct: number }>();
      for (const ans of session.answers) {
        if (!ans.knowledgePointId) continue;
        const cur = buckets.get(ans.knowledgePointId) ?? { total: 0, correct: 0 };
        cur.total++;
        if (ans.correct) cur.correct++;
        buckets.set(ans.knowledgePointId, cur);
      }
      knowledgeAccuracy = Array.from(buckets.entries())
        .map(([kpId, st]) => ({
          knowledgePointId: kpId,
          knowledgePointName: kpMap.get(kpId)?.name ?? kpId,
          total: st.total,
          correct: st.correct,
          accuracy: Math.round((st.correct / st.total) * 100)
        }))
        .sort((a, b) => a.accuracy - b.accuracy);
    }

    const weakAreas =
      Array.isArray(maybe.weakAreas) && maybe.weakAreas.length > 0
        ? maybe.weakAreas
        : knowledgeAccuracy
            .filter((k) => k.accuracy < 70)
            .map((k) => ({
              knowledgePointId: k.knowledgePointId,
              name: k.knowledgePointName,
              accuracy: k.accuracy
            }));

    const suggestions =
      Array.isArray(maybe.suggestions) && maybe.suggestions.length > 0
        ? maybe.suggestions
        : [
            raw.summary || `估计水平 ${estimatedTier}/5 级，综合分 ${raw.overallScore} 分。`,
            ...(weakAreas.length > 0
              ? [`建议优先巩固薄弱知识点：${weakAreas.map((w) => w.name).join('、')}。`]
              : ['本次诊断知识点覆盖均衡，可挑战更高难度练习。'])
          ];

    return {
      ...raw,
      estimatedTier,
      knowledgeAccuracy,
      weakAreas,
      suggestions
    };
  }

  async function handleStart() {
    if (starting || questions.length === 0) return;
    starting = true;
    errorMsg = '';
    viewingResult = null;
    lastGraded = null;
    lastGradedQuestion = null;
    pendingNextQuestion = null;
    pendingCompleted = false;
    pendingResult = null;
    try {
      const count = Math.max(1, Math.min(questions.length, Math.round(Number(targetCount) || 8)));
      const out = await startDiagnostic(spaceId, count);
      activeSession = out.session;
      currentQuestion = out.nextQuestion;
      userAnswer = '';
      questionShownAt = Date.now();
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '启动自适应诊断失败';
    } finally {
      starting = false;
    }
  }

  function handleResumeSession(session: DiagnosticSession) {
    const nextIdx = session.answers.length;
    const nextQId = session.askedQuestionIds[nextIdx];
    const q = nextQId ? questionMap.get(nextQId) : undefined;
    if (!q) {
      errorMsg = '该诊断会话的下一道题目已不存在，请重新发起诊断。';
      return;
    }
    errorMsg = '';
    viewingResult = null;
    lastGraded = null;
    lastGradedQuestion = null;
    pendingNextQuestion = null;
    pendingCompleted = false;
    pendingResult = null;
    activeSession = session;
    currentQuestion = q;
    userAnswer = '';
    questionShownAt = Date.now();
  }

  async function submitRecognizedAnswer(recognized: string): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      errorMsg = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    userAnswer = currentQuestion?.type === 'fill_blank' ? next.replace(/\s+/g, ' ') : next;
    errorMsg = '';
    await handleSubmitCurrent();
    return !errorMsg;
  }

  async function handleSubmitCurrent() {
    if (!activeSession || !currentQuestion || submitting) return;
    if (!userAnswer.trim()) {
      errorMsg = '请先作答后再提交';
      return;
    }
    submitting = true;
    errorMsg = '';
    try {
      const timeSpentMs = Math.max(0, Date.now() - questionShownAt);
      const askedQuestion = currentQuestion;
      const out = await submitDiagnosticAnswer(activeSession.id, userAnswer, { timeSpentMs });
      activeSession = out.session;
      lastGraded = out.graded;
      lastGradedQuestion = askedQuestion;
      pendingNextQuestion = out.nextQuestion;
      pendingCompleted = out.completed;
      pendingResult = out.result ?? null;
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '提交诊断作答失败';
    } finally {
      submitting = false;
    }
  }

  function handleContinueAfterFeedback() {
    if (pendingCompleted) {
      viewingResult = pendingResult ?? (activeSession ? toDetailedResult(activeSession) : null);
      activeSession = null;
      currentQuestion = null;
      lastGraded = null;
      lastGradedQuestion = null;
      pendingNextQuestion = null;
      pendingCompleted = false;
      pendingResult = null;
      userAnswer = '';
      return;
    }
    currentQuestion = pendingNextQuestion;
    lastGraded = null;
    lastGradedQuestion = null;
    pendingNextQuestion = null;
    userAnswer = '';
    questionShownAt = Date.now();
  }

  function handleAbandonActive() {
    activeSession = null;
    currentQuestion = null;
    lastGraded = null;
    lastGradedQuestion = null;
    pendingNextQuestion = null;
    pendingCompleted = false;
    pendingResult = null;
    userAnswer = '';
  }

  let currentStepNumber = $derived.by(() => {
    if (!activeSession) return 0;
    if (lastGraded) return activeSession.answers.length;
    return Math.min(activeSession.targetQuestionCount, activeSession.answers.length + 1);
  });
</script>

<div class="diagnostic-wrap">
  {#if errorMsg}
    <div class="alert alert-error" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭错误" onclick={() => (errorMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if !readOnly && activeSession && (currentQuestion || lastGraded)}
    <!-- 诊断作答进行中 -->
    {@const totalTarget = activeSession.targetQuestionCount}
    {@const progressPct = totalTarget > 0 ? Math.round((currentStepNumber / totalTarget) * 100) : 0}
    {@const activeDifficulty = activeSession.currentDifficulty}
    <section class="diag-stage tile-card" aria-label="自适应诊断作答区">
      <div class="stage-head">
        <div>
          <div class="stage-kicker">
            <span>自适应摸底诊断</span>
            <span class="step-pill">第 {currentStepNumber} / {totalTarget} 题</span>
          </div>
          <div class="stage-progress-track" aria-hidden="true">
            <div class="stage-progress-fill" style="width: {progressPct}%"></div>
          </div>
        </div>

        <button type="button" class="btn btn-ghost btn-sm" onclick={handleAbandonActive}><Icon name="pause" size={16} />
          暂退保存进度
        </button>
      </div>

      <!-- 1-5 难度阶梯指示条 -->
      <div class="ladder-box" aria-label="当前难度阶梯 {activeDifficulty} / 5 级">
        <div class="ladder-label">
          <span>自适应难度阶梯</span>
          <strong>{TIER_LABELS[activeDifficulty]}（{activeDifficulty}/5）</strong>
        </div>
        <div class="ladder-steps" role="list">
          {#each [1, 2, 3, 4, 5] as tier (tier)}
            <div
              role="listitem"
              class="ladder-step"
              class:is-passed={tier < activeDifficulty}
              class:is-current={tier === activeDifficulty}
            >
              <span class="ladder-num">{tier}</span>
              <span class="ladder-name">{TIER_LABELS[tier as 1 | 2 | 3 | 4 | 5].slice(3)}</span>
            </div>
          {/each}
        </div>
      </div>

      {#if lastGraded && lastGradedQuestion}
        <!-- 即时正误与解析 -->
        <div class="feedback-panel" class:is-correct={lastGraded.correct} class:is-wrong={!lastGraded.correct}>
          <div class="feedback-head">
            <span class="result-badge" class:is-correct={lastGraded.correct}>
              {lastGraded.correct ? '回答正确 · 难度上调探测' : '回答有误 · 难度回调定位'}
            </span>
            <span class="graded-meta">
              得分率 {Math.round(lastGraded.scoreRatio * 100)}% · {lastGraded.gradedBy === 'ai' ? 'AI 阅卷' : '规则判分'}
            </span>
          </div>

          <div class="feedback-stem">
            <SafeMarkdown source={lastGradedQuestion.prompt} compact />
          </div>

          <div class="feedback-answers">
            <div><strong>你的作答：</strong>{lastGraded.userAnswer}</div>
            <div><strong>参考答案：</strong>{lastGradedQuestion.answer}</div>
          </div>

          <p class="feedback-text">{lastGraded.feedback}</p>
          {#if lastGradedQuestion.explanation && !lastGraded.feedback.includes(lastGradedQuestion.explanation)}
            <p class="feedback-explain">解析：{lastGradedQuestion.explanation}</p>
          {/if}

          <div class="stage-actions">
            <button
              type="button"
              class="btn btn-primary"
              onclick={handleContinueAfterFeedback}
            ><Icon name="play" size={16} />
              {pendingCompleted ? '查看诊断分析报告' : '进入下一题'}
            </button>
          </div>
        </div>
      {:else if currentQuestion}
        <!-- 当前题目作答 -->
        <div class="question-panel">
          <div class="q-meta">
            <span class="q-badge">{TYPE_LABELS[currentQuestion.type]}</span>
            <span class="q-badge is-diff">本题难度 {currentQuestion.difficulty}/5</span>
            {#if currentQuestion.knowledgePointId && kpMap.has(currentQuestion.knowledgePointId)}
              <span class="q-badge is-kp">{kpMap.get(currentQuestion.knowledgePointId)?.name}</span>
            {/if}
          </div>

          <div class="q-prompt">
            <SafeMarkdown source={currentQuestion.prompt} />
          </div>

          {#if currentQuestion.type === 'choice' && currentQuestion.options && currentQuestion.options.length > 0}
            <div class="option-list" role="radiogroup" aria-label="选择题选项">
              {#each currentQuestion.options as opt, idx (idx)}
                {@const letter = String.fromCharCode(65 + idx)}
                {@const selected = userAnswer === opt || userAnswer === letter}
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  class="option-btn"
                  class:is-selected={selected}
                  onclick={() => (userAnswer = opt)}
                >
                  <span class="opt-key">{letter}</span>
                  <span class="opt-text">{opt.replace(/^[A-Za-z][.)、:]\s*/, '')}</span>
                </button>
              {/each}
            </div>
          {:else if currentQuestion.type === 'true_false'}
            <div class="tf-row" role="radiogroup" aria-label="判断题选项">
              <button
                type="button"
                role="radio"
                aria-checked={userAnswer === 'true'}
                class="tf-btn"
                class:is-selected={userAnswer === 'true'}
                onclick={() => (userAnswer = 'true')}
              >
                <Icon name="check" size={16} />
                正确
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={userAnswer === 'false'}
                class="tf-btn"
                class:is-selected={userAnswer === 'false'}
                onclick={() => (userAnswer = 'false')}
              >
                <Icon name="close" size={16} />
                错误
              </button>
            </div>
          {:else if currentQuestion.type === 'fill_blank'}
            <input
              type="text"
              class="field-input"
              placeholder="请输入填空答案…"
              bind:value={userAnswer}
              onkeydown={(e) => {
                if (e.key === 'Enter' && !submitting) {
                  e.preventDefault();
                  void handleSubmitCurrent();
                }
              }}
            />
          {:else}
            <textarea
              class="field-textarea"
              rows="4"
              placeholder="请简明扼要地写出核心要点…"
              bind:value={userAnswer}
            ></textarea>
          {/if}

          {#if currentQuestion.type === 'fill_blank' || currentQuestion.type === 'short_answer'}
            <div class="diag-ocr-row">
              <ImageTextImport
                label="传图判分"
                busyLabel="识别并判分中…"
                successLabel="已识别并提交判分"
                hint={currentQuestion.type === 'fill_blank' ? '填空题答案' : '简答题作答'}
                title="上传手写作答照片，识别文字后直接提交本题判分"
                disabled={submitting}
                onBusyChange={(busy) => (ocrBusy = busy)}
                onText={(text) => submitRecognizedAnswer(text)}
              />
              <span class="v-hint">手写作答可以拍照上传，识别文字后直接判分。</span>
            </div>
          {/if}

          <div class="stage-actions">
            <button
              type="button"
              class="btn btn-primary"
              disabled={submitting || ocrBusy || !userAnswer.trim()}
              onclick={handleSubmitCurrent}
            ><Icon name="check" size={16} />
              {submitting ? '判分中…' : '提交本题答案'}
            </button>
          </div>
        </div>
      {/if}
    </section>
  {:else if viewingResult}
    <!-- 诊断报告视图 -->
    <section class="report-card tile-card" aria-label="自适应诊断报告">
      <div class="report-head">
        <div>
          <h3 class="section-title">自适应摸底诊断报告</h3>
          <p class="section-desc">完成于 {formatRelativeTime(viewingResult.completedAt)}</p>
        </div>
        <div class="report-head-actions">
          <button type="button" class="btn btn-sm" onclick={() => (viewingResult = null)}><Icon name="close" size={16} />
            关闭报告
          </button>
          {#if !readOnly}
            <button type="button" class="btn btn-primary btn-sm" onclick={handleStart} disabled={starting || questions.length === 0}>
              <Icon name="rotate" size={14} />
              再次诊断
            </button>
          {/if}
        </div>
      </div>

      <div class="report-kpis">
        <div class="kpi-box is-primary">
          <span class="kpi-label">估计能力等级</span>
          <strong class="kpi-val">{viewingResult.estimatedTier} / 5 级</strong>
          <span class="kpi-sub">{LEVEL_LABELS[viewingResult.estimatedLevel]}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">诊断综合分</span>
          <strong class="kpi-val">{viewingResult.overallScore} 分</strong>
          <span class="kpi-sub">难度加权评估</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">总体正确率</span>
          <strong class="kpi-val">{viewingResult.accuracy}%</strong>
          <span class="kpi-sub">答对 {viewingResult.correctCount} / {viewingResult.totalQuestions} 题</span>
        </div>
      </div>

      {#if viewingResult.knowledgeAccuracy.length > 0}
        <div class="report-section">
          <h4 class="sub-heading">各知识点正确率</h4>
          <div class="kp-bars">
            {#each viewingResult.knowledgeAccuracy as item (item.knowledgePointId)}
              <div class="kp-bar-row">
                <div class="kp-bar-head">
                  <span class="kp-name">{item.knowledgePointName}</span>
                  <span class="kp-stat" class:is-weak={item.accuracy < 70}>
                    {item.accuracy}%（{item.correct}/{item.total}）
                  </span>
                </div>
                <div class="bar-track" aria-hidden="true">
                  <div
                    class="bar-fill"
                    class:is-good={item.accuracy >= 80}
                    class:is-mid={item.accuracy >= 60 && item.accuracy < 80}
                    class:is-weak={item.accuracy < 60}
                    style="width: {Math.max(4, item.accuracy)}%"
                  ></div>
                </div>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      {#if viewingResult.weakAreas.length > 0}
        <div class="report-section">
          <h4 class="sub-heading">薄弱知识点清单</h4>
          <div class="weak-chips">
            {#each viewingResult.weakAreas as area (area.knowledgePointId)}
              <span class="weak-chip">{area.name} · {area.accuracy}%</span>
            {/each}
          </div>
        </div>
      {/if}

      {#if viewingResult.suggestions.length > 0}
        <div class="report-section">
          <h4 class="sub-heading">诊断建议</h4>
          <ul class="suggestion-list">
            {#each viewingResult.suggestions as tip, i (i)}
              <li>{tip}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if onExit && !readOnly}
        <div class="report-foot">
          <button type="button" class="btn btn-sm" onclick={onExit}><Icon name="back" size={16} />
            返回题库与错题
          </button>
        </div>
      {/if}
    </section>
  {:else if !readOnly}
    <!-- 启动引导面板 -->
    <section class="intro-card tile-card" aria-label="启动自适应摸底诊断">
      <div class="intro-main">
        <div class="intro-copy">
          <h3 class="section-title">1–5 级自适应摸底诊断</h3>
          <p class="section-desc">
            从 3 级中等难度切入，答对自动升阶、答错自动降阶，同时优先覆盖未测试知识点，快速定位你的真实能力层级与知识薄弱区。
          </p>
        </div>

        {#if loading}
          <span class="muted-note">正在读取题库…</span>
        {:else if questions.length === 0}
          <div class="empty-bank-box">
            <p>当前课程题库尚无题目，请先在「题库与错题」中手动录题或使用 AI 一键出题。</p>
            {#if onExit}
              <button type="button" class="btn btn-primary btn-sm" onclick={onExit}>
                <Icon name="plus" size={16} />前往题库添加题目
              </button>
            {/if}
          </div>
        {:else}
          <div class="start-controls">
            <label class="count-field">
              <span>诊断题数（题库共 {questions.length} 题）</span>
              <select class="field-select compact-select" bind:value={targetCount}>
                {#each [5, 8, 10, 12, 15].filter((n) => n <= questions.length) as n}
                  <option value={n}>{n} 题</option>
                {/each}
                {#if questions.length < 5}
                  <option value={questions.length}>{questions.length} 题（全部）</option>
                {/if}
              </select>
            </label>

            <button
              type="button"
              class="btn btn-primary"
              disabled={starting}
              onclick={handleStart}
            >
              <Icon name="award" size={16} />
              {starting ? '准备诊断中…' : '开始自适应诊断'}
            </button>
          </div>
        {/if}
      </div>
    </section>
  {/if}

  <!-- 历史诊断记录 -->
  <section class="history-card tile-card" aria-label="历史诊断记录">
    <div class="history-head">
      <h4 class="sub-heading">历史诊断记录（{sessions.length}）</h4>
    </div>

    {#if sessions.length === 0}
      <p class="muted-note">
        {readOnly ? '还没有诊断记录。需要新诊断时，请去备考里做。' : '还没有诊断记录，完成一次自适应摸底即可追踪能力成长轨迹。'}
      </p>
    {:else}
      <ul class="history-list">
        {#each sessions as s (s.id)}
          {@const tier = estimateTierFromSession(s)}
          <li class="history-row">
            <div class="history-info">
              <div class="history-title-row">
                <span class="status-pill is-{s.status}">
                  {s.status === 'completed' ? '已完成' : s.status === 'in_progress' ? '进行中' : '已中止'}
                </span>
                {#if s.result}
                  <strong>{tier}/5 级 · {s.result.overallScore} 分</strong>
                  <span class="history-acc">正确率 {s.result.accuracy}%（{s.result.correctCount}/{s.result.totalQuestions}）</span>
                {:else}
                  <strong>已作答 {s.answers.length} / {s.targetQuestionCount} 题</strong>
                  <span class="history-acc">当前难度 {s.currentDifficulty}/5</span>
                {/if}
              </div>
              <div class="history-meta">{formatRelativeTime(s.startedAt)}</div>
            </div>

            <div class="history-actions">
              {#if s.status === 'completed' && s.result}
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => {
                    activeSession = null;
                    currentQuestion = null;
                    viewingResult = toDetailedResult(s);
                  }}
                ><Icon name="analytics" size={16} />
                  查看报告
                </button>
              {:else if !readOnly && s.status === 'in_progress' && activeSession?.id !== s.id}
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  onclick={() => handleResumeSession(s)}
                >
                  <Icon name="play" size={16} />继续诊断
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .diagnostic-wrap {
    display: flex;
    flex-direction: column;
    gap: 16px;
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

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  .intro-main {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .start-controls {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  .count-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .compact-select {
    width: auto;
    min-width: 120px;
    padding: 6px 10px;
    font-size: 13px;
  }

  .empty-bank-box {
    padding: 14px;
    border-radius: 12px;
    border: 1px dashed var(--rule-strong);
    background: var(--paper-2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--ink-2);
  }

  .diag-stage {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .stage-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .stage-head > div {
    flex: 1;
    min-width: 220px;
  }

  .stage-kicker {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .step-pill {
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12px;
  }

  .stage-progress-track {
    margin-top: 8px;
    height: 6px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .stage-progress-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--green-500);
    transition: width 220ms ease;
  }

  .ladder-box {
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .ladder-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .ladder-label strong {
    color: var(--green-800);
  }

  .ladder-steps {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .ladder-step {
    padding: 8px 6px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    font-size: 11.5px;
    color: var(--ink-3);
    transition: all var(--duration-fast) ease;
  }

  .ladder-step.is-passed {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 28%, transparent);
    color: var(--green-800);
  }

  .ladder-step.is-current {
    background: var(--btn-bg);
    border-color: var(--btn-bg);
    color: var(--btn-fg);
    font-weight: 700;
  }

  .ladder-num {
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 700;
  }

  .question-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .q-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .q-badge {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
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

  .q-badge.is-kp {
    background: var(--green-wash);
    border-color: transparent;
    color: var(--green-800);
  }

  .q-prompt {
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .option-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .option-btn {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 11px 14px;
    border-radius: 11px;
    border: 1px solid var(--rule);
    background: var(--card);
    text-align: left;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .option-btn:hover {
    border-color: var(--rule-strong);
    background: var(--paper-2);
  }

  .option-btn.is-selected {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .opt-key {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-2);
    flex-shrink: 0;
  }

  .option-btn.is-selected .opt-key {
    background: var(--btn-bg);
    border-color: var(--btn-bg);
    color: var(--btn-fg);
  }

  .opt-text {
    font-size: 14px;
    color: var(--ink);
    line-height: 1.5;
  }

  .tf-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .tf-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 12px;
    border-radius: 11px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .tf-btn.is-selected {
    border-color: var(--green-700);
    background: var(--green-wash);
    color: var(--green-800);
  }

  .diag-ocr-row {
    display: flex;
    align-items: center;
    gap: 6px 10px;
    flex-wrap: wrap;
  }

  .diag-ocr-row .v-hint {
    margin: 0;
  }

  .stage-actions {
    display: flex;
    justify-content: flex-end;
  }

  .feedback-panel {
    padding: 16px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .feedback-panel.is-correct {
    border-color: color-mix(in srgb, var(--success) 40%, var(--rule));
    background: color-mix(in srgb, var(--success-wash) 60%, var(--card));
  }

  .feedback-panel.is-wrong {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: color-mix(in srgb, var(--danger-wash) 55%, var(--card));
  }

  .feedback-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .result-badge {
    padding: 3px 10px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 700;
    background: var(--danger-wash);
    color: var(--danger);
  }

  .result-badge.is-correct {
    background: var(--success-wash);
    color: var(--success);
  }

  .graded-meta {
    font-size: 12px;
    color: var(--ink-3);
  }

  .feedback-stem {
    padding: 10px 12px;
    border-radius: 9px;
    background: var(--card);
    border: 1px solid var(--rule);
  }

  .feedback-answers {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--ink);
  }

  .feedback-text,
  .feedback-explain {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  /* Report */
  .report-card {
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

  .report-head-actions {
    display: flex;
    gap: 8px;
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
    gap: 10px;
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
  }

  .kp-name {
    color: var(--ink);
    font-weight: 500;
  }

  .kp-stat {
    color: var(--ink-2);
    font-size: 12.5px;
  }

  .kp-stat.is-weak {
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

  .weak-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .weak-chip {
    padding: 4px 10px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 600;
    background: var(--danger-wash);
    color: var(--danger);
  }

  .suggestion-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .report-foot {
    display: flex;
    justify-content: flex-end;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
  }

  /* History */
  .history-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .muted-note {
    margin: 0;
    font-size: 13px;
    color: var(--ink-3);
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

  .history-acc {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .history-meta {
    margin-top: 3px;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .status-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--paper);
    color: var(--ink-3);
  }

  .status-pill.is-completed {
    background: var(--success-wash);
    color: var(--success);
  }

  .status-pill.is-in_progress {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  @media (max-width: 720px) {
    .report-kpis {
      grid-template-columns: 1fr;
    }

    .ladder-steps {
      gap: 4px;
    }
  }
</style>
