<script lang="ts">
  import Icon from '../../Icon.svelte';
  import SafeMarkdown from '../../SafeMarkdown.svelte';
  import IceAvatar from '../../ice/avatar/IceAvatar.svelte';
  import CoachQuizPanel from './CoachQuizPanel.svelte';
  import CoachLookupCard from './CoachLookupCard.svelte';
  import CoachTextDiff from './CoachTextDiff.svelte';
  import { validateQuizEvidence } from './quizEvidence';
  import type {
    EnglishCoachMessage,
    EnglishCoachMode,
    EnglishCoachPronunciationAnalysis,
    EnglishCoachQuizEvidence,
    EnglishCoachQuizState,
    EnglishCoachSessionDetail
  } from '../../../lib';
  import { MODE_LABELS } from './coachMeta';

  type QuizGradeCard = Extract<NonNullable<EnglishCoachMessage['card']>, { kind: 'quiz_grade' }> & {
    status?: 'graded' | 'pending_grade';
    gradeStatus?: 'graded' | 'pending_grade';
    countedInScore?: boolean;
    retryable?: boolean;
    quizId?: string;
    materialId?: string;
  };

  interface GradeRetryBinding {
    quizId?: string;
    materialId?: string;
  }

  interface GradeDisplay {
    pending: boolean;
    resolvedFromRetry: boolean;
    correct: boolean;
    feedback: string;
    evidence?: EnglishCoachQuizEvidence;
    retryable: boolean;
    snapshotNote?: string;
  }

  interface Props {
    message: EnglishCoachMessage;
    detail: EnglishCoachSessionDetail;
    liveQuiz?: EnglishCoachQuizState | null;
    pendingGrades?: Record<string, string>;
    quizInWorkbench?: boolean;
    onHint?: (questionId: string) => Promise<void> | void;
    onSubmit?: (questionId: string, answer: string) => Promise<void> | void;
    onRetryGrade?: (questionId: string, binding?: GradeRetryBinding) => Promise<void> | void;
    onReplayEvidence?: (blockIndex: number, quote?: string) => void;
    onStartMode?: (mode: EnglishCoachMode) => void;
    onPracticePronunciation?: (analysis: EnglishCoachPronunciationAnalysis) => void;
    onPrefillComposer?: (text: string) => void;
    onOpenArticle?: (id: string, page?: number) => void;
  }

  let {
    message,
    detail,
    liveQuiz = null,
    pendingGrades = {},
    quizInWorkbench = false,
    onHint,
    onSubmit,
    onRetryGrade,
    onReplayEvidence,
    onStartMode,
    onPracticePronunciation,
    onPrefillComposer,
    onOpenArticle
  }: Props = $props();

  const TONE_LABEL: Record<string, string> = {
    read: '阅读',
    words: '生词',
    writing: '写作',
    expressions: '表达',
    speaking: '口语',
    skills: '技能'
  };
  const CONFIDENCE_LABEL: Record<string, string> = { high: '高', medium: '中', low: '低' };

  let card = $derived(message.card ?? null);
  let profileEvidenceOpen = $state(false);
  let gradeRetryBusy = $state(false);
  let gradeRetryError = $state('');

  function cardQuiz(cardQuizProp: EnglishCoachQuizState): EnglishCoachQuizState {
    return liveQuiz && liveQuiz.id === cardQuizProp.id ? liveQuiz : cardQuizProp;
  }

  let gradeCard = $derived(card?.kind === 'quiz_grade' ? (card as QuizGradeCard) : null);
  let gradeCurrentQuiz = $derived(liveQuiz ?? detail.activeTask?.quiz ?? null);
  // A quiz_grade card may only read the live question when it is bound to the currently active
  // quiz/material. Legacy cards and cards from a previous quiz (even if it reused `q-1`) stay
  // historical snapshots and can never retry against the new quiz.
  let gradeIdentityCurrent = $derived.by(() => {
    if (!gradeCard?.quizId || !gradeCard?.materialId) return false;
    const quiz = gradeCurrentQuiz;
    if (!quiz) return false;
    if (quiz.id !== gradeCard.quizId) return false;
    if (quiz.materialId !== gradeCard.materialId) return false;
    return detail.material?.id === gradeCard.materialId;
  });
  let gradeQuestion = $derived.by(() => {
    if (!gradeCard || !gradeIdentityCurrent || !gradeCurrentQuiz) return null;
    return gradeCurrentQuiz.questions.find((question) => question.id === gradeCard!.questionId) ?? null;
  });
  let gradeDisplay = $derived.by<GradeDisplay | null>(() => {
    if (!gradeCard) return null;
    const explicitStatus = gradeCard.status ?? gradeCard.gradeStatus;
    const qStatus = gradeQuestion?.status;
    const questionPending = qStatus === 'pending_grade';
    const questionGraded = qStatus === 'correct' || qStatus === 'incorrect';
    const legacyPending = !explicitStatus && /待判|重新判题|未计入成绩/.test(gradeCard.feedback || '');
    const cardPending =
      explicitStatus === 'pending_grade' || (!explicitStatus && questionPending) || legacyPending;
    const resolvedFromRetry = cardPending && gradeIdentityCurrent && questionGraded;
    if (cardPending && !resolvedFromRetry) {
      const retryAllowed = gradeCard.retryable !== false;
      const canRetry = Boolean(gradeIdentityCurrent && gradeQuestion && questionPending && retryAllowed);
      let snapshotNote: string | undefined;
      if (!gradeIdentityCurrent) {
        snapshotNote =
          gradeCard.quizId || gradeCard.materialId
            ? '原题组或材料已切换，仅展示当时的历史结果，已过期不可重试。'
            : '这条历史记录缺少题组标识，仅展示当时结果，已过期不可重试。';
      } else if (!gradeQuestion) {
        snapshotNote = '当前题组中已找不到这道题，已过期不可重试。';
      } else if (!questionPending) {
        snapshotNote = '当前题目已不在待判状态，不可再重试。';
      } else if (!retryAllowed) {
        snapshotNote = '本题目前不支持重试判题，已保留待判记录（未计入成绩）。';
      }
      return {
        pending: true,
        resolvedFromRetry: false,
        correct: false,
        feedback:
          (gradeIdentityCurrent ? pendingGrades[gradeCard.questionId] : '') ||
          gradeCard.feedback ||
          '本次判题未完成，题目保留为待判（未计入成绩），可以重试。',
        retryable: canRetry,
        ...(snapshotNote ? { snapshotNote } : {})
      };
    }
    if (resolvedFromRetry && gradeQuestion) {
      const attempts = gradeQuestion.attempts ?? [];
      const graded = [...attempts]
        .reverse()
        .find((attempt) => (attempt.status ?? 'graded') === 'graded' && attempt.countedInScore !== false) ??
        attempts[attempts.length - 1];
      const evidence = gradeQuestion.evidence ?? gradeCard.evidence;
      return {
        pending: false,
        resolvedFromRetry: true,
        correct: gradeQuestion.status === 'correct',
        feedback: graded?.feedback || gradeCard.feedback,
        retryable: false,
        ...(evidence ? { evidence } : {})
      };
    }
    return {
      pending: false,
      resolvedFromRetry: false,
      correct: gradeCard.correct,
      feedback: gradeCard.feedback,
      retryable: false,
      ...(gradeCard.evidence ? { evidence: gradeCard.evidence } : {})
    };
  });
  let stalePendingReply = $derived(
    Boolean(
      gradeDisplay?.resolvedFromRetry &&
      message.content.trim() &&
      /待判|重新判题|未计入成绩/.test(message.content)
    )
  );

  function isGradeTrace(call: NonNullable<EnglishCoachMessage['toolCalls']>[number]): boolean {
    return Boolean(
      gradeCard &&
      gradeDisplay &&
      call.tool === 'manage_quiz' &&
      /判题|待判/.test(call.summary) &&
      (gradeDisplay.pending || gradeDisplay.resolvedFromRetry)
    );
  }

  function displayTraceSummary(call: NonNullable<EnglishCoachMessage['toolCalls']>[number]): string {
    const base = call.ok ? call.summary : `${call.summary}${call.rejectedReason ? `（${call.rejectedReason}）` : ''}`;
    if (gradeCard && gradeDisplay && isGradeTrace(call)) {
      if (gradeDisplay.pending) return `第 ${gradeCard.questionId} 题待判题（未计入成绩）`;
      return `已完成第 ${gradeCard.questionId} 题判题（重试成功，仅计入一次）`;
    }
    return base;
  }

  async function retryGradeFromCard() {
    if (!gradeCard || !onRetryGrade || gradeRetryBusy || !gradeDisplay?.retryable) return;
    gradeRetryBusy = true;
    gradeRetryError = '';
    try {
      const binding: GradeRetryBinding | undefined =
        gradeCard.quizId || gradeCard.materialId
          ? {
              ...(gradeCard.quizId ? { quizId: gradeCard.quizId } : {}),
              ...(gradeCard.materialId ? { materialId: gradeCard.materialId } : {})
            }
          : undefined;
      await onRetryGrade(gradeCard.questionId, binding);
    } catch (error) {
      gradeRetryError = error instanceof Error && error.message ? error.message : '重新判题失败，请稍后再试。';
    } finally {
      gradeRetryBusy = false;
    }
  }

  let noopHint = async (_questionId: string) => {};
  let noopSubmit = async (_questionId: string, _answer: string) => {};
</script>

{#if message.role === 'user'}
  <div class="coach-msg is-user">{message.content}</div>
{:else}
  <div class="coach-msg is-coach">
    <div class="coach-msg-head">
      <IceAvatar state="idle" size={18} name="Coach" decorative={true} />
      <span class="coach-msg-name">Coach</span>
    </div>
    {#if message.content.trim() && !stalePendingReply}
      <div class="coach-reply">
        <SafeMarkdown source={message.content} />
      </div>
    {/if}

    {#if message.toolCalls && message.toolCalls.length > 0}
      <details class="tool-trace">
        <summary>
          {message.toolCalls.length} 项工具记录
          {#if gradeDisplay?.pending}
            <span class="trace-pending">待判题（未计入成绩）</span>
          {:else if gradeDisplay?.resolvedFromRetry}
            <span class="trace-resolved">重试判题成功（仅计入一次）</span>
          {/if}
          {#if message.toolCalls.some((call) => !call.ok && !isGradeTrace(call))}<span class="trace-warn">含未执行项</span>{/if}
        </summary>
        <ul>
          {#each message.toolCalls as call, index (`${call.tool}:${index}`)}
            <li class:is-failed={!call.ok && !isGradeTrace(call)}>
              <span class="trace-tool" lang="en">{call.tool}</span>
              <span class="trace-summary">{displayTraceSummary(call)}</span>
            </li>
          {/each}
        </ul>
      </details>
    {/if}

    {#if card}
      <div class="coach-card">
        {#if card.kind === 'quiz'}
          {@const currentQuiz = cardQuiz(card.quiz)}
          {#if quizInWorkbench}
            <div class="card-note">
              <Icon name="headphones" size={15} />
              <span>已准备好 {currentQuiz.questions.length} 道理解题（{currentQuiz.examStyle === 'cet6' ? '六级' : currentQuiz.examStyle === 'cet4' ? '四级' : '自由理解'}风格），请在右侧工作台逐题作答。</span>
            </div>
          {:else}
            <CoachQuizPanel
              quiz={currentQuiz}
              material={detail.material}
              {pendingGrades}
              onHint={onHint ?? noopHint}
              onSubmit={onSubmit ?? noopSubmit}
              {onRetryGrade}
              {onReplayEvidence}
              compact
            />
          {/if}
        {:else if card.kind === 'quiz_grade'}
          {@const grade = gradeDisplay}
          {#if grade}
            {@const gradeEvidenceCheck = grade.evidence && gradeIdentityCurrent
              ? validateQuizEvidence(detail.material, detail.activeTask?.quiz?.blockRange, grade.evidence)
              : null}
            <div class="grade-feedback" class:is-correct={!grade.pending && grade.correct} class:is-pending={grade.pending}>
              <p class="feedback-title">
                <Icon name={grade.pending ? 'question' : grade.correct ? 'check' : 'close'} size={14} />
                {grade.pending ? '待判题（未计入成绩）' : grade.correct ? '回答正确' : '需要再注意'}
              </p>
              <p class="feedback-text">{grade.feedback}</p>
              {#if grade.pending && onRetryGrade && grade.retryable}
                <div class="grade-pending-actions">
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={gradeRetryBusy}
                    onclick={() => void retryGradeFromCard()}
                  ><Icon name="sync" size={13} />{gradeRetryBusy ? '判题中…' : '重新判题'}</button>
                  {#if gradeRetryError}<span class="grade-retry-error" role="alert">{gradeRetryError}</span>{/if}
                </div>
              {:else if grade.pending && grade.snapshotNote}
                <p class="grade-snapshot-note" role="note">{grade.snapshotNote}</p>
              {/if}
              {#if grade.evidence && gradeIdentityCurrent && gradeEvidenceCheck?.ok}
                <div class="evidence-line">
                  <q lang="en">{grade.evidence.quote}</q>
                  {#if onReplayEvidence}
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => onReplayEvidence?.(grade.evidence!.blockIndex, grade.evidence!.quote)}
                    ><Icon name="headphones" size={13} />定位原文</button>
                  {/if}
                </div>
              {:else if grade.evidence && gradeIdentityCurrent && gradeEvidenceCheck && !gradeEvidenceCheck.ok}
                <div class="evidence-line is-unverified" role="note">
                  <span>原文依据未能核验：{gradeEvidenceCheck.reason}已隐藏这条依据。</span>
                </div>
              {/if}
            </div>
          {/if}
        {:else if card.kind === 'pronunciation'}
          {@const analysis = card.analysis}
          {@const summary = analysis.summary}
          <div class="pron-card">
            <div class="pron-head">
              <div>
                <span class="card-kicker">跟读评分分析</span>
                <strong>综合 {summary.totalScore} 分</strong>
              </div>
              {#if summary.deltaTotal !== undefined}
                <span class="delta" class:is-up={summary.deltaTotal > 0} class:is-down={summary.deltaTotal < 0}>
                  较上次 {summary.deltaTotal > 0 ? '+' : ''}{summary.deltaTotal} 分
                </span>
              {/if}
            </div>
            <div class="pron-metrics">
              {#if summary.accuracy !== undefined}<span>准确度 <b>{summary.accuracy}</b></span>{/if}
              {#if summary.fluency !== undefined}<span>流利度 <b>{summary.fluency}</b></span>{/if}
              {#if summary.prosodic !== undefined}<span>韵律 <b>{summary.prosodic}</b></span>{/if}
              {#if summary.omittedWords.length > 0}<span>漏读 <b>{summary.omittedWords.length}</b></span>{/if}
            </div>
            <p class="pron-guidance">{analysis.guidance}</p>
            {#if summary.weakWords.length > 0}
              <div class="weak-row" aria-label="薄弱单词">
                {#each summary.weakWords as item, index (`${item.word}:${index}`)}
                  <span class="weak-chip"><span lang="en">{item.word}</span> {item.score}</span>
                {/each}
              </div>
            {/if}
            {#if analysis.practiceTarget?.targetText}
              <div class="practice-line">
                <span class="card-kicker">{analysis.practiceTarget.title || '针对性再练'}</span>
                <p lang="en">{analysis.practiceTarget.targetText}</p>
              </div>
            {/if}
            {#if onPracticePronunciation}
              <div class="card-actions">
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  onclick={() => onPracticePronunciation?.(analysis)}
                ><Icon name="mic" size={14} />去跟读弱项再练</button>
              </div>
            {/if}
          </div>
        {:else if card.kind === 'writing_feedback'}
          {@const attempt = card.attempt}
          <div class="writing-card">
            <div class="writing-head">
              <span class="card-kicker">{card.hintOnly ? '修改提示（未评分）' : '写作 / 翻译反馈'}</span>
              {#if attempt?.score !== undefined}<strong>{attempt.score} / 15</strong>{/if}
            </div>
            <p class="writing-summary">{card.summary}</p>
            {#if attempt && attempt.improved && attempt.improved !== attempt.text}
              <CoachTextDiff before={attempt.text} after={attempt.improved} />
            {/if}
            {#if attempt?.expressions && attempt.expressions.length > 0}
              <div class="chips">
                {#each attempt.expressions as expression, index (index)}
                  <span class="expr-chip" lang="en">{expression}</span>
                {/each}
              </div>
            {/if}
          </div>
        {:else if card.kind === 'expression_practice'}
          <div class="expr-card">
            <span class="card-kicker">表达输出练习</span>
            <p class="expr-prompt">{card.promptText}</p>
            {#if card.expressions.length > 0}
              <ul class="expr-list">
                {#each card.expressions as expr, index (expr.id + ':' + index)}
                  <li>
                    <div class="expr-main">
                      <strong lang="en">{expr.text}</strong>
                      {#if expr.meaning}<span>{expr.meaning}</span>{/if}
                      {#if expr.example}<span class="expr-example" lang="en">{expr.example}</span>{/if}
                    </div>
                    {#if onPrefillComposer}
                      <button
                        type="button"
                        class="btn btn-sm"
                        onclick={() => onPrefillComposer?.(`用「${expr.text}」写一个自然的英文句子：`)}
                      >试着造句</button>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else if card.kind === 'profile'}
          {@const profile = card.profile}
          <div class="profile-card">
            <div class="profile-head">
              <span class="card-kicker">基于真实学习记录的建议</span>
              <button
                type="button"
                class="link-quiet"
                aria-expanded={profileEvidenceOpen}
                onclick={() => (profileEvidenceOpen = !profileEvidenceOpen)}
              >{profileEvidenceOpen ? '收起依据' : '查看依据'}</button>
            </div>
            {#if profile.insufficientEvidence}
              <p class="profile-note">目前练习记录还不多，不做能力推断；先从下面的小练习开始，数据会随真实练习积累。</p>
            {/if}
            {#if profile.recommendations.length > 0}
              <ul class="rec-list">
                {#each profile.recommendations as rec, index (rec.title + ':' + index)}
                  <li>
                    <div class="rec-main">
                      <strong>{rec.title}</strong>
                      <span>{rec.reason}</span>
                    </div>
                    {#if onStartMode}
                      <button type="button" class="btn btn-sm" onclick={() => onStartMode?.(rec.mode)}>
                        开始{MODE_LABELS[rec.mode]}
                      </button>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
            {#if profile.evidence.length > 0}
              <details class="profile-evidence" bind:open={profileEvidenceOpen}>
                <summary>依据明细（{profile.evidence.length} 项）</summary>
                <ul>
                  {#each profile.evidence as item, index (index)}
                    <li>
                      <span class="evidence-source">{TONE_LABEL[item.source] ?? item.source}</span>
                      <span>{item.summary}</span>
                      {#if item.count !== undefined}<b>×{item.count}</b>{/if}
                    </li>
                  {/each}
                </ul>
              </details>
            {/if}
          </div>
        {:else if card.kind === 'lookup'}
          <CoachLookupCard
            lookup={card.lookup}
            articleId={detail.material?.sourceId ?? ''}
            articleTitle={detail.material?.sourceTitle ?? detail.material?.title ?? 'Coach'}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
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
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .coach-msg-head {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .coach-msg-name {
    display: block;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .coach-reply {
    min-width: 0;
  }

  .coach-reply :global(p) {
    margin: 0 0 6px;
  }

  .coach-reply :global(p:last-child) {
    margin-bottom: 0;
  }

  .coach-reply :global(ul),
  .coach-reply :global(ol) {
    margin: 2px 0 6px;
    padding-left: 18px;
  }

  .coach-reply :global(strong) {
    color: var(--ink);
  }

  .tool-trace {
    font-size: 11px;
    color: var(--ink-3);
  }

  .tool-trace summary {
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .trace-warn {
    color: var(--danger);
    font-weight: 600;
  }

  .trace-pending {
    color: color-mix(in srgb, var(--brass) 72%, var(--ink));
    font-weight: 600;
  }

  .trace-resolved {
    color: var(--green-700);
    font-weight: 600;
  }

  .tool-trace ul {
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tool-trace li {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    line-height: 1.5;
  }

  .tool-trace li.is-failed {
    color: var(--danger);
  }

  .trace-tool {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    color: var(--ink-2);
  }

  .coach-card {
    min-width: 0;
  }

  .card-kicker {
    display: block;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .card-note {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .grade-feedback {
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .grade-feedback.is-correct {
    border-color: color-mix(in srgb, var(--green-700) 28%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 45%, var(--card));
  }

  .grade-feedback.is-pending {
    border-color: color-mix(in srgb, var(--brass) 40%, var(--rule));
    background: color-mix(in srgb, var(--brass) 12%, var(--card));
  }

  .grade-pending-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 3px;
  }

  .grade-retry-error {
    font-size: 11.5px;
    color: var(--danger);
  }

  .grade-snapshot-note {
    margin: 0;
    padding-top: 3px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .feedback-title {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink);
  }

  .feedback-text {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
    white-space: pre-wrap;
  }

  .evidence-line {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 5px;
    border-top: 1px dashed var(--rule);
    font-size: 12px;
    color: var(--ink-2);
  }

  .evidence-line q {
    flex: 1;
    min-width: 140px;
    font-family: var(--font-display);
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .evidence-line.is-unverified {
    border-top-style: dashed;
    color: var(--ink-3);
  }

  .pron-card,
  .writing-card,
  .expr-card,
  .profile-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 11px;
    border: 1px solid var(--rule);
    border-radius: 11px;
    background: var(--paper-2);
    min-width: 0;
  }

  .pron-head,
  .writing-head,
  .profile-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .pron-head strong,
  .writing-head strong {
    font-family: var(--font-display);
    font-size: 15px;
    color: var(--ink);
  }

  .delta {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 11px;
    color: var(--ink-2);
  }

  .delta.is-up {
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash);
  }

  .delta.is-down {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 28%, var(--rule));
    background: var(--danger-wash);
  }

  .pron-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .pron-metrics span {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 11px;
    color: var(--ink-2);
  }

  .pron-metrics b {
    color: var(--ink);
  }

  .pron-guidance,
  .writing-summary,
  .expr-prompt {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .weak-row,
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .weak-chip,
  .expr-chip {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 11.5px;
    color: var(--ink-2);
  }

  .weak-chip span,
  .expr-chip {
    font-family: var(--font-display);
  }

  .practice-line {
    padding: 7px 9px;
    border-left: 2px solid color-mix(in srgb, var(--brass) 45%, var(--rule));
    border-radius: 0 8px 8px 0;
    background: var(--card);
  }

  .practice-line p {
    margin: 3px 0 0;
    font-family: var(--font-display);
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .card-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    flex-wrap: wrap;
  }

  .link-quiet {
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

  .expr-list,
  .rec-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .expr-list li,
  .rec-list li {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .expr-main,
  .rec-main {
    flex: 1 1 170px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .expr-main strong,
  .rec-main strong {
    font-family: var(--font-display);
    font-size: 13.5px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .expr-example {
    color: var(--ink-3);
    font-style: italic;
    overflow-wrap: anywhere;
  }

  .profile-note {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .profile-evidence summary {
    cursor: pointer;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .profile-evidence ul {
    margin: 5px 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .profile-evidence li {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
  }

  .evidence-source {
    font-size: 10.5px;
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-3);
    white-space: nowrap;
  }
</style>
