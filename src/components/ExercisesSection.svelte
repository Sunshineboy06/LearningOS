<script lang="ts">
  import { untrack } from 'svelte';
  import {
    AiError,
    ExerciseError,
    deleteExerciseSet,
    exerciseAvailability,
    generateExercises,
    listExerciseSets,
    listResults,
    onExercisesChanged,
    onWordsChanged,
    savedForms,
    type Article,
    type Exercise,
    type ExerciseAvailability,
    type ExerciseResult,
    type ExerciseSet,
    type ExerciseSource
  } from '../lib';
  import AiOrb from './AiOrb.svelte';
  import ExerciseCard from './ExerciseCard.svelte';
  import Icon from './Icon.svelte';
  import StateButton from './StateButton.svelte';
  import TextShimmer from './motion/TextShimmer.svelte';

  interface Props {
    article: Article;
    onGoSettings: (focus?: 'ai') => void;
    onLookupWord?: (e: MouseEvent, container: HTMLElement, sentence?: string) => void;
    onBeforeSpeak?: () => void;
  }

  let { article, onGoSettings, onLookupWord, onBeforeSpeak }: Props = $props();

  let loadingInitial = $state(true);
  let availability = $state<ExerciseAvailability | null>(null);
  let sets = $state<ExerciseSet[]>([]);
  let activeSetId = $state<string | null>(null);
  let resultsByExerciseId = $state<Record<string, ExerciseResult>>({});
  let savedFormSet = $state<Set<string>>(new Set());

  let generating = $state(false);
  let generatingSource = $state<ExerciseSource | null>(null);
  let deleting = $state(false);
  let errorMessage = $state('');
  let errorNeedsSettings = $state(false);
  let lastAttemptSource = $state<ExerciseSource | undefined>(undefined);
  let genAbort: AbortController | null = null;
  let loadSeq = 0;

  let activeSet = $derived.by(() => {
    if (sets.length === 0) return null;
    if (activeSetId) {
      const match = sets.find((s) => s.id === activeSetId);
      if (match) return match;
    }
    return sets[0];
  });

  function isGradable(ex: Exercise): boolean {
    return ex.kind !== 'vocab' && ex.kind !== 'discussion';
  }

  let summary = $derived.by(() => {
    if (!activeSet) return null;
    let totalCount = 0;
    let answeredCount = 0;
    let gradableCount = 0;
    let gradedAnswered = 0;
    let totalScore = 0;

    for (const ex of activeSet.exercises) {
      if (ex.kind === 'vocab') continue;
      totalCount += 1;
      const res = resultsByExerciseId[ex.id];
      if (res) answeredCount += 1;
      if (isGradable(ex)) {
        gradableCount += 1;
        if (res && res.score !== undefined) {
          gradedAnswered += 1;
          totalScore += res.score;
        }
      }
    }

    return {
      totalCount,
      answeredCount,
      gradableCount,
      gradedAnswered,
      totalScoreText: Number.isInteger(totalScore)
        ? String(totalScore)
        : totalScore.toFixed(1)
    };
  });

  async function refreshSavedForms() {
    savedFormSet = await savedForms();
  }

  async function loadResultsForSet(setId: string | null) {
    if (!setId) {
      resultsByExerciseId = {};
      return;
    }
    const list = await listResults(setId);
    const map: Record<string, ExerciseResult> = {};
    for (const r of list) {
      map[r.exerciseId] = r;
    }
    resultsByExerciseId = map;
  }

  async function loadAll(targetArticleId: string, preferredSetId?: string | null) {
    const seq = ++loadSeq;
    try {
      const [avail, fetchedSets, forms] = await Promise.all([
        exerciseAvailability(targetArticleId),
        listExerciseSets(targetArticleId),
        savedForms()
      ]);
      if (seq !== loadSeq) return;
      availability = avail;
      sets = fetchedSets;
      savedFormSet = forms;

      const candidateId =
        preferredSetId && fetchedSets.some((s) => s.id === preferredSetId)
          ? preferredSetId
          : activeSetId && fetchedSets.some((s) => s.id === activeSetId)
            ? activeSetId
            : fetchedSets[0]?.id ?? null;

      activeSetId = candidateId;
      await loadResultsForSet(candidateId);
    } finally {
      if (seq === loadSeq) {
        loadingInitial = false;
      }
    }
  }

  // Reload whenever article changes
  $effect(() => {
    const id = article.id;
    untrack(() => {
      genAbort?.abort();
      genAbort = null;
      generating = false;
      generatingSource = null;
      deleting = false;
      errorMessage = '';
      errorNeedsSettings = false;
      activeSetId = null;
      resultsByExerciseId = {};
      loadingInitial = true;
    });
    void loadAll(id);
    return () => {
      genAbort?.abort();
      genAbort = null;
    };
  });

  // Refresh availability & saved word state when words change
  $effect(() => {
    const id = article.id;
    const unsubWords = onWordsChanged(() => {
      void Promise.all([exerciseAvailability(id), refreshSavedForms()]).then(([avail]) => {
        availability = avail;
      });
    });
    const unsubExercises = onExercisesChanged(() => {
      void loadAll(id, activeSetId);
    });
    return () => {
      unsubWords();
      unsubExercises();
    };
  });

  async function selectSet(nextId: string) {
    activeSetId = nextId;
    await loadResultsForSet(nextId);
  }

  async function handleGenerate(source?: ExerciseSource) {
    if (generating) return;
    genAbort?.abort();
    const controller = new AbortController();
    genAbort = controller;
    const resolvedSource: ExerciseSource =
      source ?? (availability?.ai ? 'ai' : 'words');
    lastAttemptSource = source;
    generating = true;
    generatingSource = resolvedSource;
    errorMessage = '';
    errorNeedsSettings = false;

    try {
      const created = await generateExercises(
        article.id,
        source ? { source } : {},
        controller.signal
      );
      if (genAbort !== controller) return;
      await loadAll(article.id, created.id);
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      if (genAbort === controller) {
        const noKey = err instanceof AiError && err.code === 'no-key';
        errorNeedsSettings =
          noKey ||
          (err instanceof ExerciseError && err.code === 'no-source');
        if (noKey) {
          errorMessage = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可出题。';
        } else if (err instanceof AiError || err instanceof ExerciseError) {
          errorMessage = err.message;
        } else {
          errorMessage = err instanceof Error ? err.message : '出题失败，请重试。';
        }
      }
    } finally {
      if (genAbort === controller) {
        generating = false;
        generatingSource = null;
        genAbort = null;
      }
    }
  }

  function cancelGenerate() {
    genAbort?.abort();
    genAbort = null;
    generating = false;
    generatingSource = null;
  }

  async function handleDeleteSet() {
    if (!activeSet || deleting) return;
    const targetId = activeSet.id;
    deleting = true;
    errorMessage = '';
    try {
      await deleteExerciseSet(targetId);
      const remaining = sets.filter((s) => s.id !== targetId);
      await loadAll(article.id, remaining[0]?.id ?? null);
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : '删除题组失败，请重试。';
    } finally {
      deleting = false;
    }
  }

  function handleCardResult(res: ExerciseResult) {
    resultsByExerciseId = { ...resultsByExerciseId, [res.exerciseId]: res };
  }

  function formatSetLabel(set: ExerciseSet, index: number): string {
    const src = set.source === 'ai' ? 'AI 出题' : '收藏词出题';
    const d = new Date(set.createdAt);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${index === 0 ? '最新 · ' : `第 ${sets.length - index} 组 · `}${src} (${hh}:${mm})`;
  }
</script>

<section
  id="reader-exercises"
  class="exercises-section"
  aria-labelledby="exercises-heading"
>
  <div class="ex-section-head">
    <div class="ex-heading-wrap">
      <h2 id="exercises-heading" class="ex-section-title">练习</h2>
      {#if activeSet}
        <span class="ex-source-badge" class:is-ai={activeSet.source === 'ai'}>
          {activeSet.source === 'ai' ? 'AI 出题' : '收藏词出题'}
        </span>
      {/if}
    </div>

    {#if activeSet && summary}
      <div class="ex-summary" aria-live="polite">
        {#if summary.totalCount > 0}
          <span>已答 {summary.answeredCount} / {summary.totalCount} 题</span>
        {/if}
        {#if summary.gradableCount > 0 && summary.gradedAnswered > 0}
          <span class="ex-score-pill">
            得分 {summary.totalScoreText} / {summary.gradableCount}
          </span>
        {/if}
      </div>
    {/if}
  </div>

  {#if loadingInitial}
    <div class="ex-empty-card">
      <p class="ex-muted">正在加载练习状态…</p>
    </div>
  {:else if activeSet}
    <div class="ex-toolbar">
      {#if sets.length > 1}
        <label class="set-picker">
          <span class="sr-only">选择题组</span>
          <select
            class="field-select set-select"
            value={activeSet.id}
            onchange={(e) => void selectSet(e.currentTarget.value)}
          >
            {#each sets as s, idx (s.id)}
              <option value={s.id}>{formatSetLabel(s, idx)}</option>
            {/each}
          </select>
        </label>
      {/if}

      <div class="ex-toolbar-actions">
        {#if generating}
          <div class="gen-progress">
            {#if generatingSource === 'ai'}
              <AiOrb size={16} />
            {:else}
              <span class="gen-spinner" aria-hidden="true"></span>
            {/if}
            <TextShimmer
              text={generatingSource === 'ai' ? '正在请 AI 出题…' : '正在生成收藏词练习…'}
              active={generating}
            />
            <StateButton
              mode="active"
              icon="close"
              size={24}
              label="取消"
              ariaLabel="取消出题"
              onclick={cancelGenerate}
            />
          </div>
        {:else if availability && (availability.ai || availability.savedInArticle >= 3)}
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled={deleting}
            onclick={() => void handleGenerate()}
          >
            <Icon name="sparkles" size={14} />
            <span>再出一组</span>
          </button>
          {#if availability.ai && availability.savedInArticle >= 3}
            <button
              type="button"
              class="btn btn-sm"
              disabled={deleting}
              onclick={() => void handleGenerate('words')}
            ><Icon name="sparkles" size={16} />
              用收藏词出题
            </button>
          {/if}
        {/if}

        <button
          type="button"
          class="btn btn-sm btn-danger"
          disabled={deleting || generating}
          onclick={() => void handleDeleteSet()}
        >
          <Icon name="trash" size={14} />
          <span>{deleting ? '删除中…' : '删除这组'}</span>
        </button>
      </div>
    </div>

    {#if errorMessage}
      <div class="ex-top-error">
        <p class="alert alert-error" role="alert">{errorMessage}</p>
        <div class="ex-error-btns">
          <button type="button" class="btn btn-sm" onclick={() => void handleGenerate(lastAttemptSource)}>
            重试
          </button>
          {#if errorNeedsSettings}
            <button type="button" class="btn btn-sm btn-accent" onclick={() => onGoSettings('ai')}><Icon name="settings" size={16} />
              去设置
            </button>
          {/if}
        </div>
      </div>
    {/if}

    <div class="ex-list">
      {#each activeSet.exercises as exercise, i (exercise.id)}
        <ExerciseCard
          index={i}
          setId={activeSet.id}
          {exercise}
          articleId={article.id}
          articleTitle={article.title}
          result={resultsByExerciseId[exercise.id]}
          {savedFormSet}
          onResult={handleCardResult}
          {onLookupWord}
          {onBeforeSpeak}
          onGoSettingsAi={() => onGoSettings('ai')}
        />
      {/each}
    </div>
  {:else}
    <div class="ex-empty-card">
      {#if generating}
        <div class="gen-progress-panel" role="status" aria-live="polite">
          <div class="gen-progress-head">
            {#if generatingSource === 'ai'}
              <AiOrb size={18} />
            {:else}
              <span class="gen-spinner" aria-hidden="true"></span>
            {/if}
            <strong>
              {generatingSource === 'ai'
                ? '正在根据文章正文生成 6 道练习题…'
                : '正在根据本文收藏词生成练习…'}
            </strong>
          </div>
          <p class="ex-muted">
            {generatingSource === 'ai'
              ? '题目基于原文内容即时生成并做本机校验，通常需要几秒钟。'
              : '正在匹配原句语境与本机词典释义。'}
          </p>
          <StateButton
            mode="active"
            icon="close"
            size={26}
            label="取消生成"
            ariaLabel="取消生成练习"
            onclick={cancelGenerate}
          />
        </div>
      {:else if availability?.ai}
        <h3 class="empty-title">读完了？来检验一下理解</h3>
        <p class="ex-muted">
          点击后会根据这篇文章的正文即时生成单选、判断、填空、配对、排序、听写、讨论与生词表等练习。
        </p>
        <div class="empty-actions">
          <button
            type="button"
            class="btn btn-primary"
            onclick={() => void handleGenerate('ai')}
          >
            <Icon name="sparkles" size={16} />
            <span>用 AI 出 6 道题</span>
          </button>
          {#if availability.savedInArticle >= 3}
            <button
              type="button"
              class="btn"
              onclick={() => void handleGenerate('words')}
            ><Icon name="sparkles" size={16} />
              用本文收藏的 {availability.savedInArticle} 个词出题
            </button>
          {/if}
        </div>
      {:else if availability && availability.savedInArticle >= 3}
        <h3 class="empty-title">用收藏词巩固这篇阅读</h3>
        <p class="ex-muted">
          还没配好 AI 时，也可以直接用你在本文收藏的 {availability.savedInArticle} 个词生成填空、配对、听写与生词表练习。
        </p>
        <div class="empty-actions">
          <button
            type="button"
            class="btn btn-primary"
            onclick={() => void handleGenerate('words')}
          >
            <Icon name="sparkles" size={16} />
            <span>用本文收藏的 {availability.savedInArticle} 个词出题</span>
          </button>
          <button type="button" class="btn btn-ghost" onclick={() => onGoSettings('ai')}><Icon name="settings" size={16} />
            去设置
          </button>
        </div>
      {:else}
        <h3 class="empty-title">还没配好 AI，或先收藏几个词</h3>
        <p class="ex-muted">
          还没配好 AI。可以用账号登录，也可以自己填 API Key；也可以先在本文点击生词收藏 3 个以上的词，即可一键出题练习。
          {#if availability && availability.savedInArticle > 0}
            （当前已在本文收藏 {availability.savedInArticle} 个词）
          {/if}
        </p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" onclick={() => onGoSettings('ai')}>
            <Icon name="settings" size={16} />去设置
          </button>
        </div>
      {/if}

      {#if errorMessage}
        <div class="ex-top-error">
          <p class="alert alert-error" role="alert">{errorMessage}</p>
          <div class="ex-error-btns">
            <button type="button" class="btn btn-sm" onclick={() => void handleGenerate(lastAttemptSource)}>
              重试
            </button>
            {#if errorNeedsSettings}
              <button type="button" class="btn btn-sm btn-accent" onclick={() => onGoSettings('ai')}><Icon name="settings" size={16} />
                去设置
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .exercises-section {
    margin-top: 28px;
    scroll-margin-top: 72px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .ex-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 0 2px;
  }

  .ex-heading-wrap {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .ex-section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    color: var(--ink);
  }

  .ex-source-badge {
    font-size: 12px;
    font-weight: 600;
    padding: 2px 10px;
    border-radius: 99px;
    background: var(--brass-wash);
    color: var(--brass-ink);
    border: 1px solid var(--brass-soft);
  }

  .ex-source-badge.is-ai {
    background: var(--green-wash);
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 30%, transparent);
  }

  .ex-summary {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .ex-score-pill {
    font-weight: 600;
    padding: 2px 10px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .ex-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .set-picker {
    min-width: 0;
    max-width: 100%;
  }

  .set-select {
    width: auto;
    max-width: 100%;
    padding: 6px 10px;
    font-size: 13px;
  }

  .ex-toolbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-left: auto;
  }

  .ex-empty-card {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    padding: 22px 24px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .ex-muted {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .empty-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-top: 4px;
  }

  .gen-progress-panel {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    width: 100%;
  }

  .gen-progress-head,
  .gen-progress {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    color: var(--ink);
    flex-wrap: wrap;
  }

  .gen-spinner {
    width: 15px;
    height: 15px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--green-700) 25%, transparent);
    border-top-color: var(--green-700);
    animation: ex-spin 0.8s linear infinite;
    flex-shrink: 0;
  }

  @keyframes ex-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gen-spinner {
      animation: none;
      border-color: var(--green-700);
    }
  }

  .ex-top-error {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ex-error-btns {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ex-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  @media (max-width: 719px) {
    .ex-empty-card {
      padding: 18px 16px;
    }

    .ex-toolbar-actions {
      margin-left: 0;
      width: 100%;
    }
  }
</style>
