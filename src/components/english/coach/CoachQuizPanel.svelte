<script lang="ts">
  import Icon from '../../Icon.svelte';
  import ImageTextImport from '../../ImageTextImport.svelte';
  import type {
    EnglishCoachMaterial,
    EnglishCoachQuizQuestion,
    EnglishCoachQuizState
  } from '../../../lib';
  import { validateQuizEvidence } from './quizEvidence';

  interface Props {
    quiz: EnglishCoachQuizState;
    material?: EnglishCoachMaterial | null;
    pendingGrades?: Record<string, string>;
    onHint: (questionId: string) => Promise<void> | void;
    onSubmit: (questionId: string, answer: string) => Promise<void> | void;
    onRetryGrade?: (questionId: string) => Promise<void> | void;
    onReplayEvidence?: (blockIndex: number, quote?: string) => void;
    compact?: boolean;
  }

  let {
    quiz,
    material,
    pendingGrades = {},
    onHint,
    onSubmit,
    onRetryGrade,
    onReplayEvidence,
    compact = false
  }: Props = $props();

  let displayId = $state<string | null>(null);
  let lastQuizId = '';
  let selected = $state<Record<string, string>>({});
  let openAnswers = $state<Record<string, string>>({});
  let pending = $state<Record<string, 'hint' | 'submit' | null>>({});
  let ocrBusy = $state<Record<string, boolean>>({});
  let localErrors = $state<Record<string, string>>({});
  let hintRequested = $state<Record<string, boolean>>({});

  function defaultQuestion(qz: EnglishCoachQuizState): EnglishCoachQuizQuestion | null {
    return qz.questions[qz.currentIndex] ?? qz.questions.find((q) => q.status !== 'correct') ?? qz.questions[0] ?? null;
  }

  function evidenceState(question: EnglishCoachQuizQuestion): { ok: boolean; reason: string } | null {
    if (!question.evidence) return null;
    if (material === undefined) return { ok: true, reason: '' };
    const check = validateQuizEvidence(material, quiz.blockRange, question.evidence);
    return check.ok ? { ok: true, reason: '' } : { ok: false, reason: check.reason };
  }

  $effect(() => {
    if (quiz.id === lastQuizId) return;
    lastQuizId = quiz.id;
    displayId = defaultQuestion(quiz)?.id ?? null;
    selected = {};
    openAnswers = {};
    pending = {};
    ocrBusy = {};
    localErrors = {};
    hintRequested = {};
  });

  let currentIndex = $derived.by(() => {
    if (quiz.delivery !== 'one_by_one') return -1;
    const found = quiz.questions.findIndex((q) => q.id === displayId);
    return found >= 0 ? found : Math.min(quiz.currentIndex, Math.max(0, quiz.questions.length - 1));
  });
  let currentQuestion = $derived(
    quiz.delivery === 'one_by_one' ? quiz.questions[currentIndex] ?? null : null
  );
  let visibleQuestions = $derived(
    quiz.delivery === 'one_by_one' ? (currentQuestion ? [currentQuestion] : []) : quiz.questions
  );
  let correctCount = $derived(quiz.questions.filter((q) => q.status === 'correct').length);
  let answeredCount = $derived(
    quiz.questions.filter((q) => q.status === 'correct' || q.status === 'incorrect').length
  );
  let gradedCount = $derived(typeof quiz.gradedCount === 'number' ? quiz.gradedCount : answeredCount);
  let correctDisplay = $derived(typeof quiz.correctCount === 'number' ? quiz.correctCount : correctCount);
  let pendingCount = $derived(
    typeof quiz.pendingGradeCount === 'number'
      ? quiz.pendingGradeCount
      : quiz.questions.filter((q) => q.status === 'pending_grade').length
  );
  let allDone = $derived(gradedCount >= quiz.questions.length);

  const STYLE_LABEL: Record<EnglishCoachQuizState['examStyle'], string> = {
    cet4: '四级风格',
    cet6: '六级风格',
    free: '自由理解'
  };

  function latestAttempt(question: EnglishCoachQuizQuestion) {
    return question.attempts[question.attempts.length - 1] ?? null;
  }

  function optionLetter(option: string, index: number): string {
    const match = option.trim().match(/^([A-Da-d])(?:[.)、:：\s]|$)/);
    return match ? match[1].toUpperCase() : String.fromCharCode(65 + index);
  }

  function optionBody(option: string): string {
    return option.trim().replace(/^([A-Da-d])(?:[.)、:：]|\s)+/, '').trim() || option.trim();
  }

  function isChoiceSelected(question: EnglishCoachQuizQuestion, option: string, index: number): boolean {
    const chosen = selected[question.id];
    if (!chosen) return false;
    const chosenLetter = chosen.trim().match(/^([A-Da-d])/)?.[1]?.toUpperCase();
    return chosenLetter === optionLetter(option, index) || chosen.trim() === option.trim();
  }

  function currentAnswer(question: EnglishCoachQuizQuestion): string {
    if (question.kind === 'open') {
      const typed = openAnswers[question.id];
      if (typed !== undefined) return typed.trim();
      if (question.status === 'pending_grade') return (latestAttempt(question)?.answer ?? '').trim();
      return '';
    }
    return (selected[question.id] ?? '').trim();
  }

  function chooseOption(question: EnglishCoachQuizQuestion, option: string, index: number) {
    if (pending[question.id] || question.status === 'correct') return;
    selected = { ...selected, [question.id]: optionLetter(option, index) };
    localErrors = { ...localErrors, [question.id]: '' };
  }

  function updateOpenAnswer(question: EnglishCoachQuizQuestion, value: string) {
    openAnswers = { ...openAnswers, [question.id]: value };
    if (localErrors[question.id]) localErrors = { ...localErrors, [question.id]: '' };
  }

  async function askHint(question: EnglishCoachQuizQuestion) {
    if (pending[question.id] || question.status === 'correct') return;
    pending = { ...pending, [question.id]: 'hint' };
    localErrors = { ...localErrors, [question.id]: '' };
    try {
      await onHint(question.id);
      hintRequested = { ...hintRequested, [question.id]: true };
    } catch (err) {
      localErrors = {
        ...localErrors,
        [question.id]: err instanceof Error && err.message ? err.message : '获取提示失败，请重试。'
      };
    } finally {
      pending = { ...pending, [question.id]: null };
    }
  }

  async function submitRecognizedAnswer(
    question: EnglishCoachQuizQuestion,
    recognized: string
  ): Promise<boolean> {
    const answer = recognized.trim();
    if (!answer) {
      localErrors = { ...localErrors, [question.id]: '没有从图片中识别到文字，请换一张更清晰的照片。' };
      return false;
    }
    if (pending[question.id] || ocrBusy[question.id] || question.status === 'correct') return false;
    ocrBusy = { ...ocrBusy, [question.id]: true };
    openAnswers = { ...openAnswers, [question.id]: answer };
    localErrors = { ...localErrors, [question.id]: '' };
    try {
      await submitAnswer(question);
      return !localErrors[question.id];
    } finally {
      ocrBusy = { ...ocrBusy, [question.id]: false };
    }
  }

  async function submitAnswer(question: EnglishCoachQuizQuestion) {
    if (pending[question.id] || question.status === 'correct') return;
    const isPendingGrade = question.status === 'pending_grade';
    const stored = (latestAttempt(question)?.answer ?? '').trim();
    const typed = currentAnswer(question);
    const answer = typed || stored;
    if (!answer) {
      localErrors = { ...localErrors, [question.id]: '先选择或写下你的答案。' };
      return;
    }
    const useRetry = isPendingGrade && Boolean(onRetryGrade) && typed === stored;
    pending = { ...pending, [question.id]: 'submit' };
    localErrors = { ...localErrors, [question.id]: '' };
    try {
      if (useRetry && onRetryGrade) await onRetryGrade(question.id);
      else await onSubmit(question.id, answer);
    } catch (err) {
      localErrors = {
        ...localErrors,
        [question.id]: err instanceof Error && err.message ? err.message : '提交答案失败，请重试。'
      };
    } finally {
      pending = { ...pending, [question.id]: null };
    }
  }

  function nextQuestion() {
    if (!currentQuestion) return;
    const idx = quiz.questions.findIndex((q) => q.id === currentQuestion.id);
    const after = quiz.questions.slice(idx + 1).find((q) => q.status !== 'correct');
    const elsewhere = quiz.questions.find((q) => q.id !== currentQuestion.id && q.status !== 'correct');
    const next = after ?? elsewhere;
    if (next) displayId = next.id;
  }

  let hasNext = $derived(
    quiz.delivery === 'one_by_one' && currentQuestion
      ? quiz.questions.some((q) => q.id !== currentQuestion!.id && q.status !== 'correct')
      : false
  );
  let isLastQuestion = $derived(
    quiz.delivery === 'one_by_one' &&
      !!currentQuestion &&
      quiz.questions[quiz.questions.length - 1]?.id === currentQuestion.id
  );
</script>

{#snippet questionBlock(question: EnglishCoachQuizQuestion)}
  {@const attempt = latestAttempt(question)}
  {@const busyKind = pending[question.id] ?? (ocrBusy[question.id] ? 'submit' : null)}
  {@const error = localErrors[question.id] ?? ''}
  {@const isCorrect = question.status === 'correct'}
  {@const shownHint = question.hint?.trim() ?? ''}
  {@const hintVisible = question.status === 'hinted' || question.status === 'correct' || question.status === 'incorrect' || question.revealed === true || hintRequested[question.id] === true}
  {@const showResult = question.revealed === true || question.status === 'correct' || question.status === 'incorrect'}
  {@const corePendingText = question.status === 'pending_grade'
    ? (attempt?.feedback?.trim() || '本题判题未完成，已保留为待判，可重新判题。')
    : ''}
  {@const gradePending = pendingGrades[question.id] ?? corePendingText}
  {@const evidenceCheck = evidenceState(question)}
  {@const evidenceOk = evidenceCheck?.ok === true}
  {@const evidenceReason = evidenceCheck && evidenceCheck.ok === false ? evidenceCheck.reason : ''}
  <article class="quiz-question" class:is-correct={isCorrect} aria-label={`第 ${question.index} 题`}>
    <header class="quiz-q-head">
      <span class="quiz-q-index">第 {question.index} 题</span>
      <span class="quiz-q-kind">{question.kind === 'choice' ? '选择题' : '简答题'}</span>
      {#if isCorrect}
        <span class="quiz-badge is-correct">已答对</span>
      {:else if question.status === 'incorrect'}
        <span class="quiz-badge is-wrong">待订正</span>
      {:else if question.status === 'pending_grade' || gradePending}
        <span class="quiz-badge is-pending">待判</span>
      {:else if hintVisible}
        <span class="quiz-badge is-hinted">已给提示</span>
      {/if}
    </header>

    <p class="quiz-stem" lang="en">{question.stem}</p>

    {#if hintVisible && shownHint}
      <div class="quiz-hint" role="note">
        <strong>提示</strong>
        <p>{shownHint}</p>
      </div>
    {/if}

    {#if question.kind === 'choice' && question.options && question.options.length > 0}
      <div class="quiz-options" role="group" aria-label={`第 ${question.index} 题选项`}>
        {#each question.options as option, optionIndex (optionIndex)}
          {@const selectedNow = isChoiceSelected(question, option, optionIndex)}
          <button
            type="button"
            class="quiz-option"
            class:is-selected={selectedNow}
            class:is-correct={isCorrect && selectedNow}
            aria-pressed={selectedNow}
            disabled={busyKind !== null || isCorrect}
            onclick={() => chooseOption(question, option, optionIndex)}
          >
            <span class="option-letter" lang="en">{optionLetter(option, optionIndex)}</span>
            <span class="option-text" lang="en">{optionBody(option)}</span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="quiz-open-field">
        <label class="sr-only" for={`quiz-answer-${question.id}`}>第 {question.index} 题作答</label>
        <textarea
          id={`quiz-answer-${question.id}`}
          rows="3"
          placeholder="写下你的答案，可以引用原文关键词…"
          value={openAnswers[question.id] ?? (question.status === 'pending_grade' ? latestAttempt(question)?.answer ?? '' : '')}
          disabled={busyKind !== null || isCorrect}
          oninput={(event) => updateOpenAnswer(question, event.currentTarget.value)}
        ></textarea>
        <div class="quiz-open-tools">
          <ImageTextImport
            label="传图判题"
            busyLabel="识别并判题中…"
            successLabel="已识别并提交判题"
            hint="简答题的手写或打印答案"
            title="上传手写答案照片，识别文字后直接提交判题"
            disabled={busyKind !== null || isCorrect}
            onText={(text) => submitRecognizedAnswer(question, text)}
          />
          <span class="v-hint">手写答案可以拍照上传，识别后直接判题。</span>
        </div>
      </div>
    {/if}

    {#if error}
      <p class="quiz-error" role="alert">{error}</p>
    {/if}

    {#if gradePending && !isCorrect}
      <div class="quiz-pending" role="status">
        <strong>待判</strong>
        <p>{gradePending}</p>
      </div>
    {/if}

    {#if showResult && attempt}
      <div class="quiz-feedback" class:is-correct={attempt.correct} class:is-wrong={!attempt.correct} role="status">
        <p class="feedback-head">
          <Icon name={attempt.correct ? 'check' : 'close'} size={14} />
          {attempt.correct ? '回答正确' : '这次没有答对'}
        </p>
        <p class="feedback-body">{attempt.feedback}</p>
      </div>
    {/if}

    {#if showResult && question.explanation && question.explanation.trim()}
      <details class="quiz-explanation" open={isCorrect || question.status === 'incorrect'}>
        <summary>解析</summary>
        <p>{question.explanation}</p>
      </details>
    {/if}

    {#if showResult && evidenceOk && question.evidence}
      <div class="quiz-evidence">
        <p class="evidence-quote">
          <span class="evidence-label">原文依据 · 第 {(question.evidence.blockIndex ?? 0) + 1} 段</span>
          <q lang="en">{question.evidence.quote}</q>
        </p>
        {#if onReplayEvidence}
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => onReplayEvidence?.(question.evidence!.blockIndex, question.evidence!.quote)}
          >
            <Icon name="headphones" size={14} />定位原文
          </button>
        {/if}
      </div>
    {:else if showResult && question.evidence && evidenceReason}
      <div class="quiz-evidence is-unverified" role="note">
        <p class="evidence-quote">
          <span class="evidence-label">原文依据未能核验</span>
          <span>{evidenceReason}已隐藏这条依据。</span>
        </p>
      </div>
    {/if}

    <footer class="quiz-actions">
      {#if !isCorrect}
        <button
          type="button"
          class="btn btn-sm"
          disabled={busyKind !== null || hintVisible}
          onclick={() => void askHint(question)}
        >
          <Icon name="sparkles" size={14} />{busyKind === 'hint' ? '正在找线索…' : hintVisible ? '已给提示' : '给点提示'}
        </button>
      {/if}
      {#if !isCorrect}
        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={busyKind !== null || question.status === 'correct'}
          onclick={() => void submitAnswer(question)}
        >
          {busyKind === 'submit' ? '判题中…' : gradePending ? '重新判题' : question.status === 'incorrect' ? '再交一次' : '提交答案'}
        </button>
      {/if}
      {#if isCorrect}
        <span class="quiz-correct-note">这题已答对</span>
      {/if}
    </footer>
  </article>
{/snippet}

<section class="quiz-panel" class:is-compact={compact} aria-label="理解题练习">
  <header class="quiz-head">
    <div class="quiz-head-main">
      <span class="quiz-kicker">理解题</span>
      <strong>{STYLE_LABEL[quiz.examStyle]} · 共 {quiz.questions.length} 题</strong>
    </div>
    <span class="quiz-progress" aria-live="polite">
      已判 {gradedCount} / {quiz.questions.length} · 答对 {correctDisplay}{pendingCount > 0 ? ` · 待判 ${pendingCount}` : ''}
    </span>
  </header>

  {#if quiz.delivery === 'one_by_one' && currentQuestion}
    <div class="quiz-list">
      {@render questionBlock(currentQuestion)}
    </div>
    {#if allDone && correctCount === quiz.questions.length}
      <p class="quiz-complete" role="status">
        <Icon name="check" size={15} />全部题目已答对，可以回到材料复听或继续下一项练习。
      </p>
    {:else if currentQuestion.status === 'correct' && hasNext}
      <div class="quiz-next-row">
        <button type="button" class="btn btn-sm btn-primary" onclick={nextQuestion}>
          下一题 <span aria-hidden="true">→</span>
        </button>
      </div>
    {:else if currentQuestion.status === 'correct' && !hasNext}
      <p class="quiz-complete" role="status">
        <Icon name="check" size={15} />已经完成当前题目。{allDone ? '可回看解析或回到材料复听。' : '还有未完成的题目，可在本页继续订正。'}
      </p>
    {:else if currentQuestion.status === 'incorrect' && hasNext}
      <div class="quiz-next-row">
        <button type="button" class="btn btn-sm" onclick={nextQuestion}>先看下一题 <span aria-hidden="true">→</span></button>
      </div>
    {/if}
    {#if isLastQuestion && currentQuestion.status === 'incorrect' && allDone}
      <p class="quiz-complete is-soft" role="status">所有题目都已看过，可以先看解析与原文依据，再决定是否重听。</p>
    {/if}
  {:else}
    <div class="quiz-list">
      {#each visibleQuestions as question (question.id)}
        {@render questionBlock(question)}
      {/each}
    </div>
    {#if allDone}
      <p class="quiz-complete" role="status">
        <Icon name="check" size={15} />已完成 {answeredCount} / {quiz.questions.length} 题，答对 {correctCount} 题。
      </p>
    {/if}
  {/if}
</section>

<style>
  .quiz-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border: 1px solid var(--rule);
    border-radius: 14px;
    background: var(--card);
    min-width: 0;
  }

  .quiz-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 12px;
    flex-wrap: wrap;
  }

  .quiz-head-main {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }

  .quiz-kicker {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--green-700);
  }

  .quiz-head-main strong {
    font-size: 13px;
    color: var(--ink);
  }

  .quiz-progress {
    font-size: 11.5px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .quiz-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .quiz-question {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 12px;
    border: 1px solid var(--rule);
    border-radius: 11px;
    background: var(--paper-2);
    min-width: 0;
  }

  .quiz-question.is-correct {
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 45%, var(--card));
  }

  .quiz-q-head {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    font-size: 11px;
    color: var(--ink-3);
  }

  .quiz-q-index {
    font-weight: 700;
    color: var(--green-700);
  }

  .quiz-badge {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 10.5px;
    color: var(--ink-2);
  }

  .quiz-badge.is-correct {
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
  }

  .quiz-badge.is-wrong {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 30%, var(--rule));
  }

  .quiz-badge.is-pending {
    color: var(--brass-800, var(--ink-2));
    border-color: color-mix(in srgb, var(--brass) 45%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 55%, var(--card));
  }

  .quiz-pending {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px dashed color-mix(in srgb, var(--brass) 45%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 45%, var(--card));
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.55;
  }

  .quiz-pending strong {
    font-size: 12px;
    color: var(--ink);
  }

  .quiz-pending p {
    margin: 0;
  }

  .quiz-evidence.is-unverified {
    border-style: dashed;
    color: var(--ink-2);
  }

  .quiz-stem {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14.5px;
    line-height: 1.65;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .quiz-hint {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 10px;
    border-radius: 9px;
    border: 1px dashed color-mix(in srgb, var(--brass) 45%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 50%, var(--card));
  }

  .quiz-hint strong {
    font-size: 10.5px;
    color: var(--brass-ink);
  }

  .quiz-hint p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .quiz-options {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .quiz-option {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    line-height: 1.5;
    text-align: left;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .quiz-option:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 45%, var(--card));
  }

  .quiz-option.is-selected {
    border-color: color-mix(in srgb, var(--green-700) 48%, var(--rule));
    background: var(--green-wash);
  }

  .quiz-option.is-correct {
    border-color: color-mix(in srgb, var(--green-700) 48%, var(--rule));
    background: var(--green-wash);
  }

  .quiz-option:disabled {
    opacity: 0.78;
  }

  .quiz-option:focus-visible,
  .quiz-open-field textarea:focus-visible,
  .quiz-evidence .btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .option-letter {
    flex: 0 0 18px;
    font-family: var(--font-display);
    font-weight: 700;
    color: var(--green-700);
  }

  .option-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .quiz-open-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quiz-open-tools {
    display: flex;
    align-items: center;
    gap: 6px 10px;
    flex-wrap: wrap;
  }

  .quiz-open-tools .v-hint {
    margin: 0;
  }

  .quiz-open-field textarea {
    width: 100%;
    min-height: 68px;
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    line-height: 1.6;
    resize: vertical;
  }

  .quiz-error {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--danger);
  }

  .quiz-feedback {
    padding: 8px 10px;
    border-radius: 9px;
    font-size: 12.5px;
    line-height: 1.6;
  }

  .quiz-feedback.is-correct {
    background: var(--green-wash);
    border: 1px solid color-mix(in srgb, var(--green-700) 25%, var(--rule));
  }

  .quiz-feedback.is-wrong {
    background: var(--danger-wash);
    border: 1px solid color-mix(in srgb, var(--danger) 22%, var(--rule));
  }

  .feedback-head {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0 0 2px;
    font-weight: 700;
    color: var(--ink);
  }

  .feedback-body {
    margin: 0;
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .quiz-explanation {
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .quiz-explanation summary {
    cursor: pointer;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--ink-3);
  }

  .quiz-explanation p {
    margin: 5px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .quiz-evidence {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border-left: 2px solid color-mix(in srgb, var(--green-700) 35%, var(--rule));
    border-radius: 0 9px 9px 0;
    background: var(--card);
  }

  .evidence-quote {
    margin: 0;
    flex: 1;
    min-width: 160px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .evidence-label {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-700);
  }

  .evidence-quote q {
    font-family: var(--font-display);
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .quiz-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 6px;
  }

  .quiz-correct-note {
    font-size: 11.5px;
    color: var(--green-700);
    font-weight: 600;
  }

  .quiz-next-row {
    display: flex;
    justify-content: flex-end;
  }

  .quiz-complete {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--green-800);
  }

  .quiz-complete.is-soft {
    color: var(--ink-2);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .quiz-panel.is-compact {
    padding: 11px;
    border-radius: 12px;
  }
</style>
