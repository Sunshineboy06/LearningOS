<script lang="ts">
  import { untrack } from 'svelte';
  import {
    addRecallToReview,
    buildRecallOutline,
    buildRecallPractice,
    checkRecallAnswer,
    deriveRecallClue,
    getRecallItemForSource,
    listRecallItems,
    onRecallChanged,
    recallClueOptions,
    recallTransferPrompt,
    removeRecallItem,
    saveRecallItem,
    updateRecallItem,
    type RecallCheckResult,
    type RecallItem,
    type RecallSessionCandidate,
    type RecallSourceInput
  } from '../lib';
  import Icon from './Icon.svelte';
  import SafeMarkdown from './SafeMarkdown.svelte';
  import VoiceInputButton from './VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from './voiceShortcut';

  interface Props {
    source: RecallSourceInput;
    mode?: 'recall' | 'quiz' | 'session';
    sessionCandidates?: RecallSessionCandidate[];
    onClose: () => void;
    onJumpToSource?: (target: {
      articleId?: string;
      page?: number;
      blockIndex?: number;
      lessonId?: string;
      messageId?: string;
    }) => void;
  }

  let { source, mode = 'recall', sessionCandidates = [], onClose, onJumpToSource }: Props = $props();

  function sessionSource(candidate: RecallSessionCandidate): RecallSourceInput {
    return {
      kind: 'answer',
      content: candidate.content,
      question: candidate.question,
      clue: candidate.clue,
      ...(candidate.messageId ? { messageId: candidate.messageId } : {}),
      ...(source.articleId ? { articleId: source.articleId } : {}),
      ...(source.articleTitle ? { articleTitle: source.articleTitle } : {}),
      ...(source.lessonId ? { lessonId: source.lessonId } : {}),
      ...(source.spaceId ? { spaceId: source.spaceId } : {}),
      ...(source.examPlanId ? { examPlanId: source.examPlanId } : {}),
      ...(source.sessionId ? { sessionId: source.sessionId } : {}),
      ...(source.page !== undefined ? { page: source.page } : {})
    };
  }

  const initialQueue = untrack(() => [...sessionCandidates]);
  const initialSource = untrack(() => {
    if (mode === 'session' && initialQueue[0]) return sessionSource(initialQueue[0]);
    return source;
  });
  const fallbackQuestion = (input: RecallSourceInput) =>
    input.question?.trim() ||
    (input.kind === 'selection' ? '这段内容的关键意思是什么？' : '请用自己的话说清这个要点。');

  let modeState = $state<'recall' | 'quiz' | 'session'>(untrack(() => mode));
  let queue = $state<RecallSessionCandidate[]>(initialQueue);
  let queueIndex = $state(0);
  let sourceState = $state<RecallSourceInput>(initialSource);
  let stage = $state<'clue' | 'mask' | 'outline' | 'recall' | 'quiz' | 'summary'>(
    untrack(() => (mode === 'session' ? (initialQueue.length ? 'quiz' : 'summary') : mode === 'quiz' ? 'quiz' : 'clue'))
  );
  let questionText = $state(untrack(() => sourceState.question?.trim() || fallbackQuestion(sourceState)));
  let clueText = $state(
    untrack(() => sourceState.clue?.trim() || deriveRecallClue(sourceState.content, questionText))
  );
  let variant = $state(0);
  let answerText = $state('');
  let checkResult = $state<RecallCheckResult | null>(null);
  let selfAssess = $state<'idle' | 'right' | 'wrong'>('idle');
  let transferReady = $state(false);
  let independent = $state(false);
  let sawHint = $state(false);
  let sawFull = $state(false);
  let skipped = $state(false);
  let hintLevel = $state(0);
  let showFull = $state(false);
  let revealedUnits = $state<Set<string>>(new Set());
  let diagramLabelsHidden = $state(true);
  let keepDifficult = $state<Set<number>>(new Set());

  let savedItem = $state<RecallItem | null>(null);
  let savedClueDraft = $state('');
  let savedQuestionDraft = $state('');
  let savedList = $state<RecallItem[]>([]);
  let editingSavedId = $state('');
  let editingClue = $state('');
  let notice = $state('');
  let error = $state('');
  let busy = $state(false);
  let cardBusy = $state(false);

  let practice = $derived(buildRecallPractice(sourceState.content, variant));
  let outline = $derived(buildRecallOutline(sourceState.content));
  let cardLinked = $derived(Boolean(savedItem?.flashcardId));
  let panelTitle = $derived(
    modeState === 'session' ? '三分钟回忆' : modeState === 'quiz' ? '考考我' : '试着回忆'
  );
  let sourceLabel = $derived(
    sourceState.articleTitle
      ? `${sourceState.articleTitle}${sourceState.page !== undefined ? ` · 第 ${sourceState.page} 页` : ''}`
      : sourceState.kind === 'selection'
        ? '教材选段'
        : '本次回答'
  );
  let quizPrompt = $derived.by(() => {
    if (sourceState.kind === 'selection') return '不看原文，用自己的话解释这段内容。';
    const q = questionText.trim().replace(/[？?]$/, '');
    return q ? `不看上面的解释，试着回答：${q}？` : '不看上面的解释，用自己的话说清这个要点。';
  });
  let otherSaved = $derived(savedList.filter((item) => item.id !== savedItem?.id));

  function filterSaved(items: RecallItem[]): RecallItem[] {
    const current = sourceState;
    return items
      .filter((item) =>
        (current.articleId && item.articleId === current.articleId) ||
        (current.lessonId && item.lessonId === current.lessonId) ||
        (current.sessionId && item.sessionId === current.sessionId) ||
        (savedItem && item.id === savedItem.id)
      )
      .slice(0, 8);
  }

  async function refreshSaved(): Promise<void> {
    const all = await listRecallItems();
    savedList = filterSaved(all);
  }

  $effect(() => {
    let cancelled = false;
    void untrack(async () => {
      if (modeState !== 'session') {
        const existing = await getRecallItemForSource(sourceState);
        if (cancelled) return;
        if (existing) {
          savedItem = existing;
          savedClueDraft = existing.clue;
          savedQuestionDraft = existing.question;
          clueText = existing.clue;
          questionText = existing.question;
        }
      }
      const all = await listRecallItems();
      if (!cancelled) savedList = filterSaved(all);
    });
    const off = onRecallChanged(() => void untrack(refreshSaved));
    return () => {
      cancelled = true;
      off();
    };
  });

  function cycleClue() {
    const options = recallClueOptions(sourceState.content, questionText);
    variant = variant + 1;
    clueText = options[variant % options.length];
    revealedUnits = new Set();
    diagramLabelsHidden = true;
  }

  function revealUnit(key: string) {
    sawHint = true;
    independent = false;
    revealedUnits = new Set([...revealedUnits, key]);
  }

  function nextMaskedUnit() {
    const unit = practice.flatMap((block) => block.units ?? []).find((u) => u.masked && !revealedUnits.has(u.key));
    if (unit) revealUnit(unit.key);
  }

  function revealAll() {
    sawHint = true;
    independent = false;
    revealedUnits = new Set(
      practice.flatMap((block) => block.units ?? []).filter((u) => u.masked).map((u) => u.key)
    );
  }

  function revealHint() {
    sawHint = true;
    independent = false;
    hintLevel = Math.min(2, Math.max(1, hintLevel + 1));
  }

  function showAnswer() {
    showFull = true;
    sawFull = true;
    independent = false;
  }

  function insertAnswer(text: string) {
    const clean = text.trim();
    if (!clean) return;
    answerText = answerText.trim() ? `${answerText.trim()} ${clean}` : clean;
  }

  function submitAnswer() {
    const result = checkRecallAnswer(sourceState.content, answerText, clueText);
    checkResult = result;
    if (!result.ok) {
      hintLevel = Math.max(hintLevel, 1);
      independent = false;
      return;
    }
    transferReady = true;
    independent = !sawHint && !sawFull && !skipped && hintLevel === 0;
  }

  function assess(right: boolean) {
    if (right) {
      selfAssess = 'right';
      transferReady = true;
      independent = !sawHint && !sawFull && !skipped && hintLevel === 0;
    } else {
      selfAssess = 'wrong';
      hintLevel = Math.max(hintLevel, 1);
      independent = false;
    }
  }

  function skipAttempt() {
    skipped = true;
    independent = false;
    notice = '已跳过，这次不计入独立掌握。';
    if (modeState === 'session') nextSession();
  }

  function nextSession() {
    if (queueIndex < queue.length - 1) {
      loadCandidate(queueIndex + 1);
    } else {
      stage = 'summary';
    }
  }

  function loadCandidate(index: number) {
    const candidate = queue[index];
    if (!candidate) {
      stage = 'summary';
      return;
    }
    queueIndex = index;
    sourceState = sessionSource(candidate);
    questionText = candidate.question;
    clueText = candidate.clue;
    answerText = '';
    checkResult = null;
    selfAssess = 'idle';
    transferReady = false;
    independent = false;
    sawHint = false;
    sawFull = false;
    skipped = false;
    hintLevel = 0;
    showFull = false;
    revealedUnits = new Set();
    diagramLabelsHidden = true;
    savedItem = null;
    savedClueDraft = '';
    savedQuestionDraft = '';
    notice = '';
    error = '';
    stage = 'quiz';
  }

  function toggleKeep(index: number, checked: boolean) {
    const next = new Set(keepDifficult);
    if (checked) next.add(index);
    else next.delete(index);
    keepDifficult = next;
  }

  async function saveDifficult() {
    const chosen = [...keepDifficult].map((index) => queue[index]).filter(Boolean);
    if (!chosen.length) {
      onClose();
      return;
    }
    busy = true;
    error = '';
    try {
      for (const candidate of chosen) {
        await saveRecallItem(
          sessionSource(candidate)
        );
      }
      notice = `已保留 ${chosen.length} 条困难题线索。`;
    } catch (err) {
      error = err instanceof Error ? err.message : '保存线索失败，请再试一次。';
    } finally {
      busy = false;
    }
  }

  async function saveClueOnly(): Promise<RecallItem | null> {
    if (busy) return savedItem;
    busy = true;
    error = '';
    try {
      const item = await saveRecallItem({
        ...sourceState,
        question: questionText.trim() || sourceState.question,
        clue: clueText.trim() || undefined
      });
      savedItem = item;
      savedClueDraft = item.clue;
      savedQuestionDraft = item.question;
      clueText = item.clue;
      questionText = item.question;
      notice = '线索已保存，之后可在相关内容处再次想起。';
      await refreshSaved();
      return item;
    } catch (err) {
      error = err instanceof Error ? err.message : '保存线索失败，请再试一次。';
      return null;
    } finally {
      busy = false;
    }
  }

  async function applySavedEdit(): Promise<void> {
    if (busy) return;
    const item = savedItem;
    if (!item) return;
    busy = true;
    error = '';
    try {
      const updated = await updateRecallItem(item.id, {
        clue: savedClueDraft,
        question: savedQuestionDraft
      });
      if (updated) {
        savedItem = updated;
        clueText = updated.clue;
        questionText = updated.question;
        notice = '线索修改已保存。';
        await refreshSaved();
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '更新线索失败，请再试一次。';
    } finally {
      busy = false;
    }
  }

  async function removeSaved(id: string): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await removeRecallItem(id);
      if (savedItem?.id === id) {
        savedItem = null;
        savedClueDraft = '';
        savedQuestionDraft = '';
      }
      if (editingSavedId === id) editingSavedId = '';
      notice = '已移除这条线索，之后不会再主动引用它。';
      await refreshSaved();
    } catch (err) {
      error = err instanceof Error ? err.message : '移除线索失败，请再试一次。';
    } finally {
      busy = false;
    }
  }

  async function startEditing(item: RecallItem) {
    editingSavedId = item.id;
    editingClue = item.clue;
  }

  async function commitEditing(item: RecallItem) {
    if (!editingClue.trim()) return;
    const updated = await updateRecallItem(item.id, { clue: editingClue });
    if (updated) {
      if (savedItem?.id === item.id) {
        savedItem = updated;
        savedClueDraft = updated.clue;
        clueText = updated.clue;
      }
      editingSavedId = '';
      notice = '线索修改已保存。';
      await refreshSaved();
    }
  }

  async function addCard(): Promise<void> {
    if (cardBusy || cardLinked) return;
    cardBusy = true;
    error = '';
    try {
      let item = savedItem;
      if (!item) {
        busy = true;
        try {
          item = await saveRecallItem({
            ...sourceState,
            question: questionText.trim() || sourceState.question,
            clue: clueText.trim() || undefined
          });
        } finally {
          busy = false;
        }
        savedItem = item;
        savedClueDraft = item.clue;
        savedQuestionDraft = item.question;
      } else if (
        savedClueDraft.trim() !== item.clue ||
        savedQuestionDraft.trim() !== item.question
      ) {
        const updated = await updateRecallItem(item.id, {
          clue: savedClueDraft,
          question: savedQuestionDraft
        });
        if (updated) item = updated;
        savedItem = item;
      }
      const result = await addRecallToReview(item.id);
      savedItem = result.item;
      notice = result.created ? '已加入复习队列，之后可按 FSRS 排期复习。' : '这张卡已经在复习队列里了。';
      await refreshSaved();
    } catch (err) {
      error = err instanceof Error ? err.message : '加入复习失败，请再试一次。';
    } finally {
      cardBusy = false;
    }
  }

  function jumpToSource() {
    if (onJumpToSource) {
      onJumpToSource({
        ...(sourceState.articleId ? { articleId: sourceState.articleId } : {}),
        ...(sourceState.page !== undefined ? { page: sourceState.page } : {}),
        ...(sourceState.blockIndex !== undefined ? { blockIndex: sourceState.blockIndex } : {}),
        ...(sourceState.lessonId ? { lessonId: sourceState.lessonId } : {}),
        ...(sourceState.messageId ? { messageId: sourceState.messageId } : {})
      });
      return;
    }
    if (sourceState.articleId) {
      location.hash = `#/read/${encodeURIComponent(sourceState.articleId)}${sourceState.page !== undefined ? `?page=${sourceState.page}` : ''}`;
    } else if (sourceState.lessonId) {
      location.hash = `#/lessons/${encodeURIComponent(sourceState.lessonId)}`;
    }
  }

  function stageLabel(current: typeof stage): string {
    if (current === 'clue') return '线索';
    if (current === 'mask') return '遮关键词';
    if (current === 'outline') return '提纲';
    return '复述';
  }
</script>

<section class="recall-panel" aria-label={panelTitle}>
  <header class="recall-head">
    <div class="recall-title-wrap">
      <span class="recall-title-icon" aria-hidden="true"><Icon name="brain" size={14} /></span>
      <strong class="recall-title">{panelTitle}</strong>
      <span class="recall-source">{sourceLabel}</span>
    </div>
    <button type="button" class="icon-btn" aria-label="关闭回忆面板" title="关闭" onclick={onClose}>
      <Icon name="close" size={14} />
    </button>
  </header>

  {#if modeState === 'session' && stage !== 'summary'}
    <p class="recall-progress">第 {queueIndex + 1} / {queue.length} 题 · 可以随时跳过或关闭</p>
  {/if}

  {#if notice}<p class="recall-notice" role="status">{notice}</p>{/if}
  {#if error}<p class="recall-error" role="alert">{error}</p>{/if}

  {#if modeState === 'recall' && stage !== 'summary'}
    <nav class="recall-steps" aria-label="回忆步骤">
      {#each (['clue', 'mask', 'outline', 'recall'] as const) as item (item)}
        <button
          type="button"
          class="recall-step-pill"
          class:is-active={stage === item}
          aria-current={stage === item ? 'step' : undefined}
          onclick={() => (stage = item)}
        >{stageLabel(item)}</button>
      {/each}
    </nav>
  {/if}

  {#if stage === 'clue'}
    <div class="recall-stage">
      <p class="recall-kicker">先看一句线索，想起它背后的关系</p>
      <p class="recall-clue">{clueText}</p>
      <p class="recall-target">回忆目标：{questionText}</p>
      <div class="recall-actions">
        <button type="button" class="btn btn-sm" onclick={cycleClue}><Icon name="rotate" size={13} />换个记法</button>
        <button type="button" class="btn btn-sm" onclick={() => (stage = 'mask')}>下一步：遮住关键词</button>
        <button type="button" class="btn btn-sm btn-primary" onclick={() => (stage = 'recall')}>直接独立复述</button>
      </div>
    </div>
  {:else if stage === 'mask'}
    <div class="recall-stage">
      <p class="recall-kicker">练习副本 · 遮住的地方先自己补，再点开核对</p>
      <div class="recall-practice">
        {#each practice as block (block.key)}
          {#if block.type === 'diagram' && block.text}
            {#if diagramLabelsHidden}
              <button
                type="button"
                class="recall-mini-btn"
                onclick={() => {
                  diagramLabelsHidden = false;
                  sawHint = true;
                  independent = false;
                }}
              >揭晓图上标注</button>
            {/if}
            <SafeMarkdown source={block.text} compact={true} diagrams={true} diagramLabelsHidden={diagramLabelsHidden} />
          {:else if block.type === 'formula' && block.text}
            {#if revealedUnits.has(block.key)}
              <SafeMarkdown source={block.text} compact={true} />
            {:else}
              <button type="button" class="mask-blank" onclick={() => revealUnit(block.key)}>公式 · 点击揭晓</button>
            {/if}
          {:else if block.units}
            <p class="recall-para" class:is-heading={block.type === 'heading'}>
              {#each block.units as unit (unit.key)}
                {#if unit.masked && !revealedUnits.has(unit.key)}
                  <button type="button" class="mask-blank" aria-label="揭晓这个空白" onclick={() => revealUnit(unit.key)}>？ 回忆</button>
                {:else if unit.kind === 'math'}
                  <span class="recall-math"><SafeMarkdown source={unit.text} compact={true} /></span>
                {:else if unit.kind === 'bold'}
                  <strong>{unit.text}</strong>
                {:else if unit.kind === 'code'}
                  <code>{unit.text}</code>
                {:else}
                  {unit.text}
                {/if}
              {/each}
            </p>
          {/if}
        {/each}
      </div>
      <div class="recall-actions">
        <button type="button" class="btn btn-sm" onclick={nextMaskedUnit}>揭晓下一个</button>
        <button type="button" class="btn btn-sm" onclick={revealAll}>全部揭晓</button>
        <button type="button" class="btn btn-sm" onclick={cycleClue}>换个记法</button>
        <button type="button" class="btn btn-sm" onclick={() => (stage = 'outline')}>只看提纲</button>
        <button type="button" class="btn btn-sm btn-primary" onclick={() => (stage = 'recall')}>独立复述</button>
      </div>
    </div>
  {:else if stage === 'outline'}
    <div class="recall-stage">
      <p class="recall-kicker">只留提纲，顺着骨架把内容讲完整</p>
      <ol class="recall-outline">
        {#each outline as line, index (index)}
          <li>{line}</li>
        {/each}
      </ol>
      <div class="recall-actions">
        <button type="button" class="btn btn-sm" onclick={() => (stage = 'mask')}>回到遮词</button>
        <button type="button" class="btn btn-sm btn-primary" onclick={() => (stage = 'recall')}>独立复述</button>
      </div>
    </div>
  {:else if stage === 'recall'}
    <div class="recall-stage" data-voice-scope>
      <p class="recall-kicker">合上原文，用自己的话讲清楚</p>
      <p class="recall-question">{questionText}</p>
      {#if hintLevel > 0}
        <div class="recall-hint-box">
          <p><strong>线索：</strong>{clueText}</p>
          {#if hintLevel > 1 && outline.length > 0}<p><strong>提纲：</strong>{outline.slice(0, 3).join(' · ')}</p>{/if}
        </div>
      {/if}
      <textarea
        class="recall-answer"
        rows="4"
        aria-label="用自己的话复述"
        placeholder="默念一遍，或在这里写下来；再检查遗漏…"
        bind:value={answerText}
        onkeydown={(e) => triggerVoiceShortcut(e)}
      ></textarea>
      <div class="recall-voice-row">
        <VoiceInputButton onText={insertAnswer} disabled={busy} title="语音回答（本机转写，不乱跑）" />
        <span class="recall-small">想说就说，也可以直接打字或默想自评</span>
      </div>
      {#if checkResult}
        <div class="recall-feedback" class:is-ok={checkResult.ok} role="status">
          <p>{checkResult.hint}</p>
          {#if checkResult.missing.length > 0}
            <ul>
              {#each checkResult.missing as missing (missing)}
                <li>{missing}</li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}
      {#if transferReady}
        <div class="recall-transfer">
          <p>{recallTransferPrompt(sourceState.content)}</p>
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => {
              answerText = '';
              checkResult = null;
              selfAssess = 'idle';
              transferReady = false;
            }}
          >换个条件再试</button>
        </div>
      {/if}
      <div class="recall-actions">
        <button type="button" class="btn btn-sm btn-primary" disabled={busy} onclick={submitAnswer}>检查我的复述</button>
        <button type="button" class="btn btn-sm" onclick={revealHint}>看线索</button>
        <button type="button" class="btn btn-sm" onclick={showAnswer}>对照原文</button>
        <button type="button" class="btn btn-sm" onclick={() => assess(true)}>想起来了</button>
        <button type="button" class="btn btn-sm" onclick={() => assess(false)}>还没想起</button>
        <button type="button" class="btn btn-sm" onclick={skipAttempt}>跳过</button>
      </div>
      {#if selfAssess === 'right'}
        <p class="recall-small">{independent ? '没有借助额外提示，这次算独立想起。' : '这次用过提示或揭晓，不计为独立掌握。'}</p>
      {:else if skipped}
        <p class="recall-small">已跳过，不计入独立掌握。</p>
      {:else if sawFull}
        <p class="recall-small">已看过对照原文，这次不计为独立掌握。</p>
      {/if}
    </div>
  {:else if stage === 'quiz'}
    <div class="recall-stage" data-voice-scope>
      <p class="recall-kicker">{modeState === 'session' ? '结束前，合上书想一想' : '答案已收起，一次只回答当前这个疑点'}</p>
      <p class="recall-question">{quizPrompt}</p>
      {#if hintLevel > 0}
        <div class="recall-hint-box">
          <p><strong>最少提示：</strong>{clueText}</p>
          {#if hintLevel > 1 && outline.length > 0}<p><strong>再一步：</strong>{outline.slice(0, 2).join(' · ')}</p>{/if}
        </div>
      {/if}
      {#if !skipped}
        <textarea
          class="recall-answer"
          rows="4"
          aria-label="回答回忆问题"
          placeholder="默想后也可以写下来或说出来，再检查…"
          bind:value={answerText}
          onkeydown={(e) => triggerVoiceShortcut(e)}
        ></textarea>
        <div class="recall-voice-row">
          <VoiceInputButton onText={insertAnswer} disabled={busy} title="语音回答（本机转写）" />
          <span class="recall-small">一次只问这一题，可以跳过或直接看答案</span>
        </div>
      {/if}
      {#if checkResult}
        <div class="recall-feedback" class:is-ok={checkResult.ok} role="status">
          <p>{checkResult.hint}</p>
          {#if checkResult.missing.length > 0}
            <ul>
              {#each checkResult.missing as missing (missing)}
                <li>{missing}</li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}
      {#if selfAssess === 'right' || checkResult?.ok}
        <div class="recall-transfer">
          <p>{recallTransferPrompt(sourceState.content)}</p>
        </div>
      {/if}
      {#if selfAssess === 'wrong' && hintLevel > 0}
        <p class="recall-small">还没想起也没关系：先从上面的最少提示开始，再试一次。</p>
      {/if}
      <div class="recall-actions">
        {#if !skipped}
          <button type="button" class="btn btn-sm btn-primary" disabled={busy} onclick={submitAnswer}>提交回答</button>
          <button type="button" class="btn btn-sm" onclick={revealHint}>提示</button>
          <button type="button" class="btn btn-sm" onclick={showAnswer}>直接看答案</button>
          <button type="button" class="btn btn-sm" onclick={() => assess(true)}>默想：想起来了</button>
          <button type="button" class="btn btn-sm" onclick={() => assess(false)}>默想：没想起</button>
          <button type="button" class="btn btn-sm" onclick={skipAttempt}>跳过</button>
        {:else if modeState === 'session'}
          <button type="button" class="btn btn-sm btn-primary" onclick={nextSession}>
            {queueIndex < queue.length - 1 ? '下一题' : '查看小结'}
          </button>
        {/if}
      </div>
      {#if skipped && modeState !== 'session'}
        <p class="recall-small">已跳过，不计入独立掌握；需要时可以再看答案或稍后再试。</p>
      {:else if selfAssess === 'right'}
        <p class="recall-small">{independent ? '这次没有看提示或答案，算独立想起。' : '这次看过提示或答案，不计为独立掌握。'}</p>
      {:else if sawFull}
        <p class="recall-small">已看过答案，这次看过提示或答案，不计为独立掌握。</p>
      {/if}
    </div>
  {:else if stage === 'summary'}
    <div class="recall-stage">
      <p class="recall-kicker">本次回忆小结</p>
      {#if queue.length === 0}
        <p class="recall-small">这次还没有足够的内容来回忆，可以继续学习，或先问一个真正卡住你的问题。</p>
        <div class="recall-actions">
          <button type="button" class="btn btn-sm btn-primary" onclick={onClose}>继续学习</button>
        </div>
      {:else}
        <p class="recall-small">按实际内容选了 {queue.length} 题。只勾选仍然觉得困难的题，才会保留成之后可再次想起的线索。</p>
        <ul class="recall-summary-list">
          {#each queue as candidate, index (index)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={keepDifficult.has(index)}
                  onchange={(event) => toggleKeep(index, event.currentTarget.checked)}
                />
                <span>{candidate.question}</span>
              </label>
            </li>
          {/each}
        </ul>
        <div class="recall-actions">
          <button type="button" class="btn btn-sm btn-primary" disabled={busy} onclick={() => void saveDifficult()}>
            {keepDifficult.size ? `保留勾选的 ${keepDifficult.size} 题` : '都不保留，完成'}
          </button>
          <button type="button" class="btn btn-sm" onclick={onClose}>关闭</button>
        </div>
      {/if}
    </div>
  {/if}

  {#if showFull}
    <div class="recall-full" aria-label="完整解释">
      <SafeMarkdown source={sourceState.content} compact={true} diagrams={true} />
    </div>
  {/if}

  {#if stage !== 'summary'}
    {#if savedItem}
      <div class="recall-saved-editor">
        <p class="recall-saved-title">已保存的线索 · 可以修正或移除</p>
        <label class="recall-field">
          <span>线索</span>
          <textarea rows="2" aria-label="修改线索" bind:value={savedClueDraft}></textarea>
        </label>
        <label class="recall-field">
          <span>问题</span>
          <input type="text" aria-label="修改问题" bind:value={savedQuestionDraft} />
        </label>
        <div class="recall-actions">
          <button type="button" class="btn btn-sm" disabled={busy} onclick={() => void applySavedEdit()}>保存修改</button>
          <button
            type="button"
            class="btn btn-sm btn-danger"
            disabled={busy}
            onclick={() => savedItem && void removeSaved(savedItem.id)}
          >移除线索</button>
          {#if cardLinked}<span class="recall-ok">已在复习队列</span>{/if}
        </div>
      </div>
    {/if}

    {#if otherSaved.length > 0}
      <details class="recall-saved-list">
        <summary>已保存的线索（{otherSaved.length}）</summary>
        <ul>
          {#each otherSaved as item (item.id)}
            <li>
              {#if editingSavedId === item.id}
                <input type="text" aria-label="修改这条线索" bind:value={editingClue} />
                <div class="recall-actions">
                  <button type="button" class="btn btn-sm" onclick={() => void commitEditing(item)}>保存</button>
                  <button type="button" class="btn btn-sm" onclick={() => (editingSavedId = '')}>取消</button>
                </div>
              {:else}
                <span class="recall-saved-clue">{item.clue}</span>
                <div class="recall-actions">
                  <button type="button" class="btn btn-sm" onclick={() => void startEditing(item)}>修正</button>
                  <button type="button" class="btn btn-sm btn-danger" onclick={() => void removeSaved(item.id)}>移除</button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </details>
    {/if}

    <div class="recall-footer">
      <button type="button" class="btn btn-sm" disabled={busy} onclick={() => void saveClueOnly()}>
        {savedItem ? '更新线索' : '保存线索'}
      </button>
      <button type="button" class="btn btn-sm btn-primary" disabled={cardBusy || cardLinked} onclick={() => void addCard()}>
        {cardBusy ? '加入中…' : cardLinked ? '已在复习中' : '加入复习'}
      </button>
      {#if onJumpToSource || sourceState.articleId || sourceState.lessonId}
        <button type="button" class="btn btn-sm btn-ghost" onclick={jumpToSource}>
          <Icon name="external" size={12} />回看来源
        </button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .recall-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    overflow-y: auto;
    padding: 12px;
    container-type: inline-size;
    color: var(--ink);
  }

  .recall-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .recall-title-wrap {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px 7px;
    min-width: 0;
  }

  .recall-title-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .recall-title {
    font-size: 13.5px;
    font-weight: 700;
  }

  .recall-source {
    font-size: 11px;
    color: var(--ink-3);
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--paper-2);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icon-btn {
    flex-shrink: 0;
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--ink-3);
  }

  .icon-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .recall-progress,
  .recall-kicker,
  .recall-small {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .recall-progress {
    padding: 5px 8px;
    border-radius: 8px;
    background: var(--paper-2);
  }

  .recall-notice,
  .recall-error {
    margin: 0;
    padding: 6px 9px;
    border-radius: 8px;
    font-size: 11.5px;
    line-height: 1.5;
  }

  .recall-notice {
    background: var(--success-wash, #eaf5ee);
    color: var(--success, #1d6b48);
  }

  .recall-error {
    background: var(--danger-wash, #fdecea);
    color: var(--danger, #b42318);
  }

  .recall-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .recall-step-pill {
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink-2);
    border-radius: 99px;
    padding: 2px 8px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }

  .recall-step-pill.is-active {
    background: var(--green-wash, #edf5f1);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-800, #1e5c47);
    font-weight: 650;
  }

  .recall-stage {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .recall-clue {
    margin: 0;
    padding: 10px 11px;
    border-left: 3px solid var(--accent, #2f7d65);
    border-radius: 0 10px 10px 0;
    background: var(--surface-subtle, #f6f4ee);
    font-size: 13px;
    line-height: 1.65;
  }

  .recall-target {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .recall-question {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.65;
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .recall-answer {
    width: 100%;
    min-height: 88px;
    resize: vertical;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--card);
    color: var(--ink);
    padding: 8px 10px;
    font: inherit;
    font-size: 13px;
    line-height: 1.55;
  }

  .recall-answer:focus {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .recall-voice-row {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .recall-practice {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 9px 10px;
    border: 1px dashed var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .recall-para {
    margin: 0;
    font-size: 13px;
    line-height: 1.75;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .recall-para.is-heading {
    font-weight: 650;
  }

  .recall-math {
    display: inline-flex;
    max-width: 100%;
    vertical-align: middle;
  }

  .recall-math :global(.safe-md) {
    display: inline;
  }

  .mask-blank {
    display: inline-flex;
    align-items: center;
    margin: 0 3px;
    padding: 0 7px;
    min-height: 22px;
    border: 1px dashed var(--accent, #2f7d65);
    border-radius: 6px;
    background: var(--green-wash, #edf5f1);
    color: var(--green-800, #1e5c47);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    vertical-align: baseline;
  }

  .mask-blank:hover {
    background: color-mix(in srgb, var(--accent, #2f7d65) 20%, transparent);
  }

  .recall-mini-btn {
    align-self: flex-start;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    border-radius: 7px;
    padding: 2px 8px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }

  .recall-outline {
    margin: 0;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink);
  }

  .recall-hint-box,
  .recall-feedback,
  .recall-transfer {
    padding: 8px 10px;
    border-radius: 9px;
    font-size: 12px;
    line-height: 1.6;
    background: var(--surface-subtle, #f6f4ee);
    color: var(--ink-2);
  }

  .recall-hint-box p,
  .recall-feedback p,
  .recall-transfer p {
    margin: 0;
  }

  .recall-hint-box p + p {
    margin-top: 4px;
  }

  .recall-feedback {
    border-left: 3px solid var(--brass, #b7791f);
  }

  .recall-feedback.is-ok {
    border-left-color: var(--success, #1d6b48);
    background: var(--success-wash, #eaf5ee);
    color: var(--success, #1d6b48);
  }

  .recall-feedback ul {
    margin: 4px 0 0;
    padding-left: 17px;
  }

  .recall-transfer {
    display: flex;
    flex-direction: column;
    gap: 5px;
    align-items: flex-start;
  }

  .recall-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
  }

  .recall-saved-editor {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 9px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--card);
  }

  .recall-saved-title {
    margin: 0;
    font-size: 12px;
    font-weight: 650;
    color: var(--ink);
  }

  .recall-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11px;
    color: var(--ink-3);
  }

  .recall-field input,
  .recall-field textarea,
  .recall-saved-list input {
    width: 100%;
    border: 1px solid var(--rule);
    border-radius: 8px;
    background: var(--paper-2);
    color: var(--ink);
    padding: 6px 8px;
    font: inherit;
    font-size: 12.5px;
    line-height: 1.5;
    resize: vertical;
  }

  .recall-ok {
    font-size: 11px;
    color: var(--success, #1d6b48);
    font-weight: 600;
  }

  .recall-saved-list {
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--card);
    padding: 6px 10px;
    font-size: 12px;
  }

  .recall-saved-list summary {
    cursor: pointer;
    color: var(--ink-2);
  }

  .recall-saved-list ul {
    list-style: none;
    margin: 7px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .recall-saved-list li {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 6px;
    border-top: 1px dashed var(--rule);
  }

  .recall-saved-clue {
    overflow-wrap: anywhere;
    line-height: 1.55;
  }

  .recall-full {
    padding: 9px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    max-height: 320px;
    overflow: auto;
  }

  .recall-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
    margin-top: auto;
  }

  .recall-summary-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .recall-summary-list label {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink);
  }

  .recall-summary-list input {
    margin-top: 3px;
  }

  @container (max-width: 300px) {
    .recall-panel {
      padding: 9px;
    }
    .recall-answer {
      font-size: 12.5px;
    }
  }
</style>
