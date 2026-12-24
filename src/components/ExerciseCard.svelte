<script lang="ts">
  import { untrack } from 'svelte';
  import {
    AiError,
    ExerciseError,
    checkAnswer,
    lookup,
    readAloud,
    saveWord,
    speakWord,
    ttsSupported,
    type DictEntry,
    type Exercise,
    type ExerciseAnswer,
    type ExerciseKind,
    type ExerciseResult,
    type ReadAloudController
  } from '../lib';
  import Icon from './Icon.svelte';
  import ImageTextImport from './ImageTextImport.svelte';
  import StateButton from './StateButton.svelte';
  import SynthesisWait from './motion/SynthesisWait.svelte';
  import { pendingSummaryText } from './motion/synthesisEta';

  interface Props {
    index: number;
    setId: string;
    exercise: Exercise;
    articleId: string;
    articleTitle: string;
    result: ExerciseResult | undefined;
    savedFormSet: Set<string>;
    onResult: (result: ExerciseResult) => void;
    onLookupWord?: (e: MouseEvent, container: HTMLElement, sentence?: string) => void;
    onBeforeSpeak?: () => void;
    onGoSettingsAi: () => void;
  }

  let {
    index,
    setId,
    exercise,
    articleId,
    articleTitle,
    result,
    savedFormSet,
    onResult,
    onLookupWord,
    onBeforeSpeak,
    onGoSettingsAi
  }: Props = $props();

  const KIND_LABELS: Record<ExerciseKind, string> = {
    choice: '单选',
    truefalse: '判断',
    gapfill: '填空',
    matching: '配对',
    order: '排序',
    discussion: '讨论',
    dictation: '听写',
    vocab: '生词表'
  };

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];
  const DICTATION_RATES = [0.8, 1] as const;

  let choiceSelected = $state<number | null>(null);
  let tfSelected = $state<boolean | null>(null);
  let gapAnswers = $state<string[]>([]);
  let matchingPairs = $state<number[]>([]);
  let selectedLeft = $state<number | null>(null);
  let selectedRight = $state<number | null>(null);
  let orderList = $state<number[]>([]);
  let textInput = $state('');

  let submitting = $state(false);
  let ocrBusy = $state(false);
  let submitError = $state('');
  let submitErrorNeedsAi = $state(false);
  let submitAbort: AbortController | null = null;

  // Dictation TTS state
  const hasTts = ttsSupported();
  let dictationSpeaking = $state(false);
  let dictationPreparing = $state(false);
  let dictationHasPlayed = $state(false);
  let dictationRate = $state<number>(1);
  let dictationError = $state('');
  let dictationController: ReadAloudController | null = null;

  // Vocab save state
  let savingWords = $state<Record<string, boolean>>({});
  let localSavedWords = $state<Record<string, boolean>>({});
  let wordErrors = $state<Record<string, string>>({});

  let lastCardKey = '';
  $effect(() => {
    const key = `${setId}:${exercise.id}`;
    if (key === lastCardKey) return;
    lastCardKey = key;
    untrack(() => {
      submitAbort?.abort();
      submitAbort = null;
      stopDictation();
      choiceSelected = null;
      tfSelected = null;
      gapAnswers = exercise.kind === 'gapfill' ? exercise.blanks.map(() => '') : [];
      matchingPairs = exercise.kind === 'matching' ? exercise.left.map(() => -1) : [];
      selectedLeft = null;
      selectedRight = null;
      orderList = exercise.kind === 'order' ? exercise.items.map((_, i) => i) : [];
      textInput = '';
      submitting = false;
      submitError = '';
      submitErrorNeedsAi = false;
      dictationHasPlayed = false;
      dictationError = '';
      savingWords = {};
      localSavedWords = {};
      wordErrors = {};
    });
  });

  $effect(() => {
    return () => {
      submitAbort?.abort();
      submitAbort = null;
      dictationController?.stop();
      dictationController = null;
    };
  });

  function stopDictation() {
    dictationController?.stop();
    dictationController = null;
    dictationSpeaking = false;
    dictationPreparing = false;
  }

  function playDictation() {
    if (exercise.kind !== 'dictation' || !hasTts) return;
    dictationError = '';
    onBeforeSpeak?.();
    dictationController?.stop();
    dictationSpeaking = true;
    dictationPreparing = true;
    dictationHasPlayed = true;
    dictationController = readAloud(
      [{ type: 'p', text: exercise.answer }],
      0,
      {
        onStart() {
          dictationPreparing = false;
        },
        onEnd() {
          dictationSpeaking = false;
          dictationPreparing = false;
          dictationController = null;
        },
        onError(msg) {
          dictationError = msg;
          dictationSpeaking = false;
          dictationPreparing = false;
          dictationController = null;
        }
      },
      dictationRate
    );
  }

  function changeDictationRate(rate: number) {
    dictationRate = rate;
    if (dictationSpeaking) {
      playDictation();
    }
  }

  type GapPart = { type: 'text'; value: string } | { type: 'blank'; index: number };

  let gapParts = $derived.by<GapPart[]>(() => {
    if (exercise.kind !== 'gapfill') return [];
    const parts: GapPart[] = [];
    const re = /\{\{(\d+)\}\}/g;
    let cursor = 0;
    for (const match of exercise.text.matchAll(re)) {
      const start = match.index;
      if (start > cursor) {
        parts.push({ type: 'text', value: exercise.text.slice(cursor, start) });
      }
      const blankIndex = Number(match[1]) - 1;
      if (blankIndex >= 0 && blankIndex < exercise.blanks.length) {
        parts.push({ type: 'blank', index: blankIndex });
      } else {
        parts.push({ type: 'text', value: match[0] });
      }
      cursor = start + match[0].length;
    }
    if (cursor < exercise.text.length) {
      parts.push({ type: 'text', value: exercise.text.slice(cursor) });
    }
    return parts;
  });

  function gapPreviewSentence(): string {
    if (exercise.kind !== 'gapfill') return '';
    return exercise.text.replace(/\{\{(\d+)\}\}/g, (_, n) => {
      const idx = Number(n) - 1;
      return exercise.blanks[idx]?.answer ?? '';
    });
  }

  // Matching helpers
  function ownerOfRight(rightIdx: number): number {
    return matchingPairs.indexOf(rightIdx);
  }

  function clickLeft(leftIdx: number) {
    if (exercise.kind !== 'matching') return;
    if (selectedRight !== null) {
      const next = matchingPairs.slice();
      const prevOwner = next.indexOf(selectedRight);
      if (prevOwner >= 0) next[prevOwner] = -1;
      next[leftIdx] = selectedRight;
      matchingPairs = next;
      selectedLeft = null;
      selectedRight = null;
      return;
    }
    selectedLeft = selectedLeft === leftIdx ? null : leftIdx;
  }

  function clickRight(rightIdx: number) {
    if (exercise.kind !== 'matching') return;
    if (selectedLeft !== null) {
      const next = matchingPairs.slice();
      const prevOwner = next.indexOf(rightIdx);
      if (prevOwner >= 0) next[prevOwner] = -1;
      next[selectedLeft] = rightIdx;
      matchingPairs = next;
      selectedLeft = null;
      selectedRight = null;
      return;
    }
    selectedRight = selectedRight === rightIdx ? null : rightIdx;
  }

  function unpairLeft(leftIdx: number) {
    const next = matchingPairs.slice();
    next[leftIdx] = -1;
    matchingPairs = next;
    if (selectedLeft === leftIdx) selectedLeft = null;
  }

  function resetMatching() {
    if (exercise.kind !== 'matching') return;
    matchingPairs = exercise.left.map(() => -1);
    selectedLeft = null;
    selectedRight = null;
  }

  // Order helpers
  function moveOrder(pos: number, delta: -1 | 1) {
    const target = pos + delta;
    if (target < 0 || target >= orderList.length) return;
    const next = orderList.slice();
    const tmp = next[pos];
    next[pos] = next[target];
    next[target] = tmp;
    orderList = next;
  }

  let canSubmit = $derived.by(() => {
    if (submitting || ocrBusy) return false;
    switch (exercise.kind) {
      case 'choice':
        return choiceSelected !== null;
      case 'truefalse':
        return tfSelected !== null;
      case 'gapfill':
        return gapAnswers.some((v) => v.trim().length > 0);
      case 'matching':
        return matchingPairs.length === exercise.left.length && matchingPairs.every((v) => v >= 0);
      case 'order':
        return orderList.length > 0;
      case 'discussion':
      case 'dictation':
        return textInput.trim().length > 0;
      case 'vocab':
        return false;
    }
  });

  function currentAnswer(): ExerciseAnswer | null {
    switch (exercise.kind) {
      case 'choice':
        return choiceSelected;
      case 'truefalse':
        return tfSelected;
      case 'gapfill':
        return gapAnswers.map((s) => s.trim());
      case 'matching':
        return matchingPairs.slice();
      case 'order':
        return orderList.slice();
      case 'discussion':
      case 'dictation':
        return textInput.trim();
      case 'vocab':
        return null;
    }
  }

  async function submitRecognizedText(recognized: string): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      submitError = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    textInput = next;
    submitError = '';
    await handleSubmit();
    return !submitError;
  }

  async function handleSubmit(e?: SubmitEvent) {
    e?.preventDefault();
    const answer = currentAnswer();
    if (answer === null || submitting) return;
    submitAbort?.abort();
    const controller = new AbortController();
    submitAbort = controller;
    submitting = true;
    submitError = '';
    submitErrorNeedsAi = false;

    try {
      const res = await checkAnswer(setId, exercise.id, answer, controller.signal);
      if (submitAbort === controller) {
        onResult(res);
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      if (submitAbort === controller) {
        const noKey = err instanceof AiError && err.code === 'no-key';
        submitErrorNeedsAi = noKey;
        if (noKey) {
          submitError = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可提交点评。';
        } else if (err instanceof AiError || err instanceof ExerciseError) {
          submitError = err.message;
        } else {
          submitError = err instanceof Error ? err.message : '提交失败，请重试。';
        }
      }
    } finally {
      if (submitAbort === controller) {
        submitting = false;
        submitAbort = null;
      }
    }
  }

  function cancelSubmit() {
    submitAbort?.abort();
    submitAbort = null;
    submitting = false;
  }

  function isWordSaved(word: string): boolean {
    const key = word.trim().toLowerCase();
    return Boolean(localSavedWords[key] || savedFormSet.has(key));
  }

  async function saveVocabItem(item: { word: string; gloss: string; sentence?: string }) {
    const key = item.word.trim().toLowerCase();
    if (!key || savingWords[key]) return;
    savingWords = { ...savingWords, [key]: true };
    wordErrors = { ...wordErrors, [key]: '' };
    try {
      const res = await lookup(item.word);
      const entry: DictEntry = res.entry ?? {
        word: key,
        senses: [{ pos: '', meaning: item.gloss }],
        tags: [],
        collins: 0,
        oxford: false,
        forms: [key]
      };
      await saveWord(entry, {
        articleId,
        articleTitle,
        sentence: item.sentence?.trim() || item.word
      });
      localSavedWords = { ...localSavedWords, [key]: true };
    } catch (err) {
      wordErrors = {
        ...wordErrors,
        [key]: err instanceof Error ? err.message : '收入词本失败，请重试。'
      };
    } finally {
      savingWords = { ...savingWords, [key]: false };
    }
  }

  function handleTextLookup(e: MouseEvent, customSentence?: string) {
    if (!onLookupWord) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('button, input, select, textarea, a, label')) return;
    onLookupWord(e, e.currentTarget as HTMLElement, customSentence);
  }

  let resultTone = $derived.by(() => {
    if (!result) return null;
    if (result.correct === true) return 'correct';
    if (result.correct === false && (result.score ?? 0) > 0) return 'partial';
    if (result.correct === false) return 'wrong';
    return 'neutral';
  });

  let statusLabel = $derived.by(() => {
    if (!result) return '';
    if (result.correct === true) return '回答正确';
    if (result.correct === false && (result.score ?? 0) > 0) return '部分正确';
    if (result.correct === false) return '回答有误';
    return '已作答';
  });

  let scorePercent = $derived(
    result?.score !== undefined ? Math.round(result.score * 100) : null
  );
</script>

<article class="ex-card" aria-labelledby="ex-title-{setId}-{exercise.id}">
  <header class="ex-head">
    <div class="ex-title-group">
      <span class="ex-num" id="ex-title-{setId}-{exercise.id}">第 {index + 1} 题</span>
      <span class="ex-kind">{KIND_LABELS[exercise.kind]}</span>
    </div>

    {#if result}
      <span
        class="ex-status"
        class:is-correct={resultTone === 'correct'}
        class:is-partial={resultTone === 'partial'}
        class:is-wrong={resultTone === 'wrong'}
      >
        {statusLabel}
        {#if scorePercent !== null}
          · {scorePercent}%
        {/if}
      </span>
    {/if}
  </header>

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <p
    class="ex-prompt exercise-lookup-text"
    onclick={(e) => handleTextLookup(e, exercise.prompt)}
  >{exercise.prompt}</p>

  {#if exercise.kind === 'vocab'}
    <ul class="vocab-list">
      {#each exercise.items as item (item.word)}
        {@const key = item.word.trim().toLowerCase()}
        {@const saved = isWordSaved(item.word)}
        {@const busy = Boolean(savingWords[key])}
        <li class="vocab-row">
          <div class="vocab-main">
            <div class="vocab-top">
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <span
                class="vocab-word exercise-lookup-text"
                onclick={(e) => handleTextLookup(e, item.sentence || item.word)}
              >{item.word}</span>
              {#if hasTts}
                <button
                  type="button"
                  class="icon-btn vocab-speak"
                  aria-label={`朗读 ${item.word}`}
                  title={`朗读 ${item.word}`}
                  onclick={() => {
                    onBeforeSpeak?.();
                    speakWord(item.word);
                  }}
                >
                  <Icon name="volume" size={15} />
                </button>
              {/if}
              <span class="vocab-gloss">{item.gloss}</span>
            </div>
            {#if item.sentence}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <p
                class="vocab-sentence exercise-lookup-text"
                onclick={(e) => handleTextLookup(e, item.sentence)}
              >{item.sentence}</p>
            {/if}
            {#if wordErrors[key]}
              <p class="vocab-err" role="alert">{wordErrors[key]}</p>
            {/if}
          </div>

          <button
            type="button"
            class="btn btn-sm vocab-save-btn"
            class:is-saved={saved}
            disabled={saved || busy}
            onclick={() => void saveVocabItem(item)}
          >
            <Icon name={saved ? 'check' : 'bookmark'} size={14} />
            <span>{busy ? '收入中…' : saved ? '已收入词本' : '收入词本'}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <form class="ex-form" onsubmit={handleSubmit}>
      {#if exercise.kind === 'choice'}
        <div class="choice-list" role="radiogroup" aria-labelledby="ex-title-{setId}-{exercise.id}">
          {#each exercise.options as opt, i}
            {@const isAnswer = result && i === exercise.answer}
            {@const isPickedWrong = result && choiceSelected === i && i !== exercise.answer}
            <label
              class="choice-item"
              class:is-selected={choiceSelected === i}
              class:is-answer={isAnswer}
              class:is-wrong-pick={isPickedWrong}
            >
              <input
                type="radio"
                class="choice-radio"
                name="choice-{setId}-{exercise.id}"
                value={i}
                checked={choiceSelected === i}
                onchange={() => (choiceSelected = i)}
              />
              <span class="choice-letter">{LETTERS[i] ?? String(i + 1)}</span>
              <span class="choice-text">{opt}</span>
            </label>
          {/each}
        </div>

      {:else if exercise.kind === 'truefalse'}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <blockquote
          class="tf-statement exercise-lookup-text"
          onclick={(e) => handleTextLookup(e, exercise.statement)}
        >{exercise.statement}</blockquote>

        <div class="tf-options" role="radiogroup" aria-labelledby="ex-title-{setId}-{exercise.id}">
          {#each [true, false] as val}
            {@const isAnswer = result && exercise.answer === val}
            {@const isPickedWrong = result && tfSelected === val && exercise.answer !== val}
            <label
              class="tf-item"
              class:is-selected={tfSelected === val}
              class:is-answer={isAnswer}
              class:is-wrong-pick={isPickedWrong}
            >
              <input
                type="radio"
                class="choice-radio"
                name="tf-{setId}-{exercise.id}"
                value={String(val)}
                checked={tfSelected === val}
                onchange={() => (tfSelected = val)}
              />
              <span>{val ? '正确（True）' : '错误（False）'}</span>
            </label>
          {/each}
        </div>

      {:else if exercise.kind === 'gapfill'}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
          class="gapfill-passage exercise-lookup-text"
          onclick={(e) => handleTextLookup(e, gapPreviewSentence())}
        >
          {#each gapParts as part}
            {#if part.type === 'text'}
              <span>{part.value}</span>
            {:else}
              {@const blank = exercise.blanks[part.index]}
              {#if blank?.options && blank.options.length > 0}
                <select
                  class="gap-select"
                  aria-label={`第 ${part.index + 1} 空`}
                  bind:value={gapAnswers[part.index]}
                >
                  <option value="">请选择</option>
                  {#each blank.options as opt}
                    <option value={opt}>{opt}</option>
                  {/each}
                </select>
              {:else}
                <input
                  type="text"
                  class="gap-input"
                  aria-label={`第 ${part.index + 1} 空`}
                  placeholder={`空 ${part.index + 1}`}
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  style="width: {Math.max(8, (gapAnswers[part.index]?.length ?? 0) + 3)}ch;"
                  bind:value={gapAnswers[part.index]}
                />
              {/if}
            {/if}
          {/each}
        </div>

      {:else if exercise.kind === 'matching'}
        <div class="matching-bar">
          <span class="matching-hint">点击左侧词项与右侧释义配对（可用 Tab 与回车操作）</span>
          {#if matchingPairs.some((v) => v >= 0)}
            <button type="button" class="btn btn-sm btn-ghost" onclick={resetMatching}><Icon name="trash" size={16} />
              清空重配
            </button>
          {/if}
        </div>

        <div class="matching-grid">
          <div class="matching-col" role="group" aria-label="待配对英文">
            {#each exercise.left as word, i}
              {@const pairedRight = matchingPairs[i]}
              {@const isPaired = pairedRight >= 0}
              <div class="match-left-wrap">
                <button
                  type="button"
                  class="match-btn"
                  class:is-active={selectedLeft === i}
                  class:is-paired={isPaired}
                  aria-pressed={selectedLeft === i}
                  aria-label={isPaired
                    ? `${word}，已配对第 ${i + 1} 组：${exercise.right[pairedRight]}，点击可重新选择`
                    : `${word}，未配对，点击后选择右侧释义`}
                  onclick={() => clickLeft(i)}
                >
                  <span class="match-badge" class:is-empty={!isPaired}>{i + 1}</span>
                  <span class="match-text">{word}</span>
                </button>
                {#if isPaired}
                  <button
                    type="button"
                    class="icon-btn match-clear-btn"
                    aria-label={`取消 ${word} 的配对`}
                    title="取消配对"
                    onclick={() => unpairLeft(i)}
                  >
                    <Icon name="close" size={13} />
                  </button>
                {/if}
              </div>
            {/each}
          </div>

          <div class="matching-col" role="group" aria-label="待配对中文释义">
            {#each exercise.right as gloss, j}
              {@const owner = ownerOfRight(j)}
              {@const isPaired = owner >= 0}
              <button
                type="button"
                class="match-btn"
                class:is-active={selectedRight === j}
                class:is-paired={isPaired}
                aria-pressed={selectedRight === j}
                aria-label={isPaired
                  ? `${gloss}，已与左侧第 ${owner + 1} 项 ${exercise.left[owner]} 配对`
                  : `${gloss}，未配对`}
                onclick={() => clickRight(j)}
              >
                <span class="match-badge" class:is-empty={!isPaired}>
                  {isPaired ? owner + 1 : '·'}
                </span>
                <span class="match-text">{gloss}</span>
              </button>
            {/each}
          </div>
        </div>

      {:else if exercise.kind === 'order'}
        <ol class="order-list">
          {#each orderList as itemIdx, pos (itemIdx)}
            <li class="order-item">
              <span class="order-pos">{pos + 1}</span>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <span
                class="order-text exercise-lookup-text"
                onclick={(e) => handleTextLookup(e, exercise.items[itemIdx])}
              >{exercise.items[itemIdx]}</span>
              <div class="order-actions">
                <button
                  type="button"
                  class="icon-btn order-move-btn"
                  aria-label={`上移第 ${pos + 1} 项`}
                  title="上移"
                  disabled={pos === 0}
                  onclick={() => moveOrder(pos, -1)}
                >
                  <Icon name="chevron-up" size={15} />
                </button>
                <button
                  type="button"
                  class="icon-btn order-move-btn"
                  aria-label={`下移第 ${pos + 1} 项`}
                  title="下移"
                  disabled={pos === orderList.length - 1}
                  onclick={() => moveOrder(pos, 1)}
                >
                  <Icon name="chevron-down" size={15} />
                </button>
              </div>
            </li>
          {/each}
        </ol>

      {:else if exercise.kind === 'discussion'}
        <textarea
          class="field-textarea ex-textarea"
          rows="3"
          aria-label="讨论题作答"
          placeholder="用英文写下你的想法（建议 2–3 句）…"
          bind:value={textInput}
        ></textarea>
        <div class="ex-ocr-row">
          <ImageTextImport
            label="传图判分"
            busyLabel="识别并提交中…"
            successLabel="已识别并提交"
            hint="讨论题的手写或打印英文答案"
            title="上传手写讨论答案照片，识别文字后直接提交点评"
            disabled={submitting}
            onBusyChange={(busy) => (ocrBusy = busy)}
            onText={(text) => submitRecognizedText(text)}
          />
          <span class="v-hint">也可以先手写，再拍照识别后直接提交。</span>
        </div>

      {:else if exercise.kind === 'dictation'}
        <div class="dictation-controls">
          {#if hasTts}
            <StateButton
              mode={dictationPreparing ? 'loading' : dictationSpeaking ? 'active' : 'idle'}
              icon={dictationPreparing ? 'volume' : dictationSpeaking ? 'stop' : 'volume'}
              size={26}
              label={dictationPreparing ? '合成中' : dictationSpeaking ? '停止' : dictationHasPlayed ? '重播' : '播放听写'}
              ariaLabel={dictationPreparing ? '正在合成语音，点击取消' : dictationSpeaking ? '停止听写朗读' : dictationHasPlayed ? '重播听写' : '播放听写'}
              onclick={dictationSpeaking ? stopDictation : playDictation}
            />

            {#if dictationPreparing}
              <span class="v-hint"><SynthesisWait text={pendingSummaryText([exercise.answer])} rate={dictationRate} /></span>
            {/if}

            <div class="dictation-rates" role="group" aria-label="听写语速">
              {#each DICTATION_RATES as r}
                <button
                  type="button"
                  class="dictation-rate-btn"
                  class:is-active={dictationRate === r}
                  onclick={() => changeDictationRate(r)}
                >
                  {r}×
                </button>
              {/each}
            </div>
          {:else}
            <span class="dictation-no-tts">当前浏览器不支持语音朗读</span>
          {/if}
        </div>

        {#if dictationError}
          <p class="alert alert-error" role="alert">{dictationError}</p>
        {/if}

        <textarea
          class="field-textarea ex-textarea dictation-input"
          rows="2"
          aria-label="听写输入"
          placeholder="输入听到的英文句子…"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          bind:value={textInput}
        ></textarea>
        <div class="ex-ocr-row">
          <ImageTextImport
            label="传图判分"
            busyLabel="识别并判分中…"
            successLabel="已识别并提交判分"
            hint="手写的听写答案"
            title="上传手写听写照片，识别文字后直接提交判分"
            disabled={submitting}
            onBusyChange={(busy) => (ocrBusy = busy)}
            onText={(text) => submitRecognizedText(text)}
          />
          <span class="v-hint">听写也可以先写在纸上，再传图识别后直接判分。</span>
        </div>
      {/if}

      <div class="ex-actions">
        {#if submitting}
          <button type="button" class="btn btn-sm btn-primary" disabled>
            {exercise.kind === 'discussion' ? '正在提交点评…' : '判分中…'}
          </button>
          {#if exercise.kind === 'discussion'}
            <button type="button" class="btn btn-sm" onclick={cancelSubmit}>取消</button>
          {/if}
        {:else}
          <button type="submit" class="btn btn-sm btn-primary" disabled={!canSubmit}>
            {result ? '重新提交' : '提交'}
          </button>
        {/if}

        {#if exercise.kind === 'matching' && matchingPairs.some((v) => v < 0)}
          <span class="ex-action-hint">完成全部配对后可提交</span>
        {/if}
      </div>

      {#if submitError}
        <div class="ex-error-box">
          <p class="alert alert-error" role="alert">{submitError}</p>
          <div class="ex-error-actions">
            <button type="button" class="btn btn-sm" onclick={() => void handleSubmit()}>重试</button>
            {#if submitErrorNeedsAi}
              <button type="button" class="btn btn-sm btn-accent" onclick={onGoSettingsAi}><Icon name="settings" size={16} />
                去设置
              </button>
            {/if}
          </div>
        </div>
      {/if}

      {#if result}
        <div
          class="ex-result"
          class:is-correct={resultTone === 'correct'}
          class:is-partial={resultTone === 'partial'}
          class:is-wrong={resultTone === 'wrong'}
        >
          <div class="ex-result-head">
            <strong>{statusLabel}</strong>
            {#if scorePercent !== null}
              <span class="ex-result-score">得分 {scorePercent}%</span>
            {/if}
          </div>

          {#if result.feedback}
            <p class="ex-feedback">{result.feedback}</p>
          {/if}

          <div class="ex-answer-reveal">
            {#if exercise.kind === 'choice'}
              <span class="reveal-label">正确答案：</span>
              <span class="reveal-val">
                {LETTERS[exercise.answer] ?? String(exercise.answer + 1)}. {exercise.options[exercise.answer]}
              </span>
            {:else if exercise.kind === 'truefalse'}
              <span class="reveal-label">正确答案：</span>
              <span class="reveal-val">{exercise.answer ? '正确（True）' : '错误（False）'}</span>
            {:else if exercise.kind === 'gapfill'}
              <span class="reveal-label">正确答案：</span>
              <span class="reveal-val">
                {#each exercise.blanks as blank, bi}
                  <span class="reveal-chip">
                    {CIRCLED_NUMS[bi] ?? `(${bi + 1})`} {blank.answer}
                  </span>
                {/each}
              </span>
            {:else if exercise.kind === 'matching'}
              <span class="reveal-label">正确配对：</span>
              <ul class="reveal-list">
                {#each exercise.left as word, i}
                  <li>{word} → {exercise.right[exercise.answer[i]]}</li>
                {/each}
              </ul>
            {:else if exercise.kind === 'order'}
              <span class="reveal-label">正确顺序：</span>
              <ol class="reveal-list is-ordered">
                {#each exercise.answer as idx}
                  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
                  <li
                    class="exercise-lookup-text"
                    onclick={(e) => handleTextLookup(e, exercise.items[idx])}
                  >{exercise.items[idx]}</li>
                {/each}
              </ol>
            {:else if exercise.kind === 'discussion'}
              {#if exercise.reference}
                <span class="reveal-label">参考回答：</span>
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
                <p
                  class="reveal-passage exercise-lookup-text"
                  onclick={(e) => handleTextLookup(e, exercise.reference)}
                >{exercise.reference}</p>
              {:else if !result.feedback}
                <span class="reveal-label">已记录作答。配置 AI 后可获取实时表达点评。</span>
              {/if}
            {:else if exercise.kind === 'dictation'}
              <span class="reveal-label">原文句：</span>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <p
                class="reveal-passage exercise-lookup-text"
                onclick={(e) => handleTextLookup(e, exercise.answer)}
              >{exercise.answer}</p>
            {/if}
          </div>
        </div>
      {/if}
    </form>
  {/if}
</article>

<style>
  .ex-card {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    padding: 18px 20px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ex-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ex-title-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .ex-num {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .ex-kind {
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .ex-status {
    font-size: 12px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
    font-variant-numeric: tabular-nums;
  }

  .ex-status.is-correct {
    background: var(--success-wash);
    color: var(--success);
    border-color: color-mix(in srgb, var(--success) 30%, transparent);
  }

  .ex-status.is-partial {
    background: var(--brass-wash);
    color: var(--brass-ink);
    border-color: var(--brass-soft);
  }

  .ex-status.is-wrong {
    background: var(--danger-wash);
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  }

  .ex-prompt {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .exercise-lookup-text {
    cursor: text;
  }

  .ex-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* Choice & True/False */
  .choice-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .tf-statement {
    margin: 0;
    padding: 12px 14px;
    border-left: 3px solid var(--brass);
    background: var(--paper-2);
    border-radius: 0 10px 10px 0;
    font-family: var(--font-display);
    font-size: 15.5px;
    line-height: 1.65;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .tf-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .choice-item,
  .tf-item {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    cursor: pointer;
    font-size: 14.5px;
    line-height: 1.5;
    color: var(--ink);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .tf-item {
    align-items: center;
    justify-content: center;
    font-weight: 600;
  }

  .choice-item:hover,
  .tf-item:hover {
    border-color: var(--rule-strong);
  }

  .choice-item.is-selected,
  .tf-item.is-selected {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .choice-item.is-answer,
  .tf-item.is-answer {
    border-color: var(--success);
    background: var(--success-wash);
  }

  .choice-item.is-wrong-pick,
  .tf-item.is-wrong-pick {
    border-color: var(--danger);
    background: var(--danger-wash);
  }

  .choice-item:has(:focus-visible),
  .tf-item:has(:focus-visible) {
    outline: 2px solid var(--green-700);
    outline-offset: 2px;
  }

  .choice-radio {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    pointer-events: none;
  }

  .choice-letter {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid var(--rule-strong);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
    margin-top: 1px;
  }

  .choice-item.is-selected .choice-letter {
    background: var(--green-800);
    border-color: var(--green-800);
    color: var(--btn-fg);
  }

  .choice-text {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* Gapfill */
  .gapfill-passage {
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-family: var(--font-display);
    font-size: 16px;
    line-height: 2.05;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .gap-input,
  .gap-select {
    display: inline-block;
    vertical-align: baseline;
    margin: 0 3px;
    padding: 1px 8px;
    min-width: 78px;
    max-width: 100%;
    height: 30px;
    font-family: var(--sans);
    font-size: 14px;
    line-height: 1.3;
    border: 1px solid var(--rule-strong);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink);
  }

  .gap-input:focus,
  .gap-select:focus {
    outline: none;
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px var(--green-wash);
  }

  /* Matching */
  .matching-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .matching-hint {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .matching-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
  }

  .matching-col {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .match-left-wrap {
    display: flex;
    align-items: stretch;
    gap: 4px;
    min-width: 0;
  }

  .match-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    font-size: 13.5px;
    line-height: 1.45;
    color: var(--ink);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .match-btn:hover {
    border-color: var(--rule-strong);
  }

  .match-btn.is-paired {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 55%, var(--rule));
  }

  .match-btn.is-active {
    background: var(--green-wash);
    border-color: var(--green-700);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--green-700) 20%, transparent);
  }

  .match-badge {
    flex-shrink: 0;
    width: 21px;
    height: 21px;
    border-radius: 99px;
    background: var(--green-800);
    color: var(--btn-fg);
    font-size: 11.5px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-variant-numeric: tabular-nums;
  }

  .match-badge.is-empty {
    background: var(--card);
    color: var(--ink-3);
    border: 1px solid var(--rule-strong);
  }

  .match-text {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .match-clear-btn {
    width: 28px;
    height: auto;
    flex-shrink: 0;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  /* Order */
  .order-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .order-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .order-pos {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-variant-numeric: tabular-nums;
  }

  .order-text {
    flex: 1;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.55;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .order-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .order-move-btn {
    width: 32px;
    height: 32px;
    border: 1px solid var(--rule);
    background: var(--card);
  }

  /* Discussion & Dictation */
  .ex-textarea {
    resize: vertical;
    min-height: 76px;
  }

  .ex-ocr-row {
    display: flex;
    align-items: center;
    gap: 6px 10px;
    flex-wrap: wrap;
  }

  .ex-ocr-row .v-hint {
    margin: 0;
  }

  .dictation-input {
    font-family: var(--font-display);
    font-size: 15.5px;
    min-height: 64px;
  }

  .dictation-controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .dictation-rates {
    display: inline-flex;
    border: 1px solid var(--rule);
    border-radius: 8px;
    overflow: hidden;
    background: var(--paper-2);
  }

  .dictation-rate-btn {
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
    border-right: 1px solid var(--rule);
  }

  .dictation-rate-btn:last-child {
    border-right: none;
  }

  .dictation-rate-btn.is-active {
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .dictation-no-tts {
    font-size: 13px;
    color: var(--ink-3);
  }

  /* Vocab */
  .vocab-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .vocab-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .vocab-main {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .vocab-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
  }

  .vocab-word {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    color: var(--green-800);
  }

  .vocab-speak {
    width: 26px;
    height: 26px;
  }

  .vocab-gloss {
    font-size: 14px;
    color: var(--ink);
  }

  .vocab-sentence {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .vocab-err {
    margin: 2px 0 0;
    font-size: 12.5px;
    color: var(--danger);
  }

  .vocab-save-btn {
    flex-shrink: 0;
  }

  .vocab-save-btn.is-saved {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-800);
    opacity: 0.9;
  }

  /* Actions & Result */
  .ex-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .ex-action-hint {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .ex-error-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ex-error-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ex-result {
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13.5px;
    line-height: 1.6;
  }

  .ex-result.is-correct {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 30%, transparent);
  }

  .ex-result.is-partial {
    background: var(--brass-wash);
    border-color: var(--brass-soft);
  }

  .ex-result.is-wrong {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  }

  .ex-result-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .ex-result-score {
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .ex-feedback {
    margin: 0;
    color: var(--ink);
  }

  .ex-answer-reveal {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--ink-2);
  }

  .reveal-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .reveal-val {
    color: var(--ink);
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    overflow-wrap: anywhere;
  }

  .reveal-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 8px;
    border-radius: 6px;
    background: var(--card);
    border: 1px solid var(--rule);
    font-size: 13px;
  }

  .reveal-list {
    margin: 0;
    padding-left: 18px;
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .reveal-passage {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14.5px;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  @media (max-width: 719px) {
    .ex-card {
      padding: 15px 14px;
    }

    .tf-options {
      grid-template-columns: minmax(0, 1fr);
    }

    .vocab-row {
      flex-direction: column;
      align-items: stretch;
    }

    .vocab-save-btn {
      align-self: flex-start;
    }

    .matching-grid {
      gap: 6px;
    }

    .match-btn {
      padding: 8px;
      font-size: 13px;
      gap: 6px;
    }
  }
</style>
