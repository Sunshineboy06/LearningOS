<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import Icon from '../../Icon.svelte';
  import SynthesisWait from '../../motion/SynthesisWait.svelte';
  import { pendingSummaryText } from '../../motion/synthesisEta';
  import CoachQuizPanel from './CoachQuizPanel.svelte';
  import {
    getListeningProgress,
    listSavedWords,
    LISTENING_STAGES,
    readAloud,
    recordSkillEvidence,
    setListeningStage,
    stopSpeaking,
    toggleHardSentence,
    translateText,
    type EnglishCoachMaterial,
    type EnglishCoachPlaybackCommand,
    type EnglishCoachQuizState,
    type ListeningProgress,
    type ListeningStage,
    type ReadAloudController
  } from '../../../lib';
  import { dismissTtsPackPrompt, shouldShowTtsPackPromptNow } from '../../ttsPrompt';
  import { iceCue } from '../../../iceVoiceEvents';

  interface BlockRange {
    startBlock: number;
    endBlock: number;
  }

  interface Props {
    material: EnglishCoachMaterial | null;
    quiz?: EnglishCoachQuizState | null;
    quizBusy?: 'cet4' | 'cet6' | 'free' | null;
    quizError?: string;
    quizNotice?: string;
    pendingGrades?: Record<string, string>;
    onGenerateQuiz?: (examStyle: 'cet4' | 'cet6' | 'free') => Promise<void> | void;
    onHint?: (questionId: string) => Promise<void> | void;
    onSubmit?: (questionId: string, answer: string) => Promise<void> | void;
    onRetryGrade?: (questionId: string) => Promise<void> | void;
    onReplayEvidence?: (blockIndex: number, quote?: string) => void;
    onSwitchToSpeaking?: (blockIndex: number) => Promise<void> | void;
    onPlaybackRange?: (range: {
      materialId: string;
      startBlock: number;
      endBlock: number;
      sentenceIndex?: number;
      isSentenceReplay?: boolean;
      source?: 'played' | 'manual' | 'command';
    }) => void;
  }

  export interface ListeningWorkbenchState {
    playing: boolean;
    paused: boolean;
    blockIndex: number;
    sentenceIndex: number;
    showText: boolean;
    finished: boolean;
    finishedScope: boolean;
    listenedRange: BlockRange | null;
  }

  interface Unit {
    blockIndex: number;
    sentenceIndex: number;
    text: string;
  }

  interface BlockRow {
    blockIndex: number;
    units: Unit[];
  }

  let {
    material,
    quiz = null,
    quizBusy = null,
    quizError = '',
    quizNotice = '',
    pendingGrades = {},
    onGenerateQuiz,
    onHint,
    onSubmit,
    onRetryGrade,
    onReplayEvidence,
    onSwitchToSpeaking,
    onPlaybackRange
  }: Props = $props();

  const STAGE_META: Record<ListeningStage, { label: string; hint: string }> = {
    blind: { label: '盲听', hint: '先不看文字，听懂大意就行。' },
    en_sub: { label: '英文字幕', hint: '对照英文字幕再听一遍，找出没听出来的词。' },
    bilingual: { label: '双语对照', hint: '卡住的段落点「看中文」，弄清意思。' },
    intensive: { label: '逐句精听', hint: '逐句重听，把难句标出来，可反复听；也可以听写本段。' },
    shadow: { label: '跟读复述', hint: '每段播完会停一会儿，跟着复述；准备好后去跟读评分。' }
  };

  function splitBlockSentences(text: string): string[] {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+|$)/g);
    const parts = (matches ?? [clean]).map((item) => item.trim()).filter(Boolean);
    return parts.length > 0 ? parts : [clean];
  }

  let blockRows = $derived.by<BlockRow[]>(() => {
    const rows: BlockRow[] = [];
    (material?.blocks ?? []).forEach((block, blockIndex) => {
      const sentences = splitBlockSentences(block.text);
      if (sentences.length === 0) return;
      rows.push({
        blockIndex,
        units: sentences.map((text, sentenceIndex) => ({ blockIndex, sentenceIndex, text }))
      });
    });
    return rows;
  });

  let units = $derived(blockRows.flatMap((row) => row.units));
  let totalBlocks = $derived(material?.blocks.length ?? 0);

  let playing = $state(false);
  let preparing = $state(false);
  let preparingText = $state('');
  let paused = $state(false);
  let stage = $state<ListeningStage>('blind');
  let progress = $state<ListeningProgress | null>(null);
  let error = $state('');
  let translationError = $state('');
  let translations = $state<Record<number, string>>({});
  let zhOpen = $state<Set<number>>(new Set());
  let translating = $state<number | null>(null);
  let onlyHard = $state(false);
  let dictationIndex = $state<number | null>(null);
  let dictationText = $state('');
  let dictationResult = $state<{ matched: number; total: number } | null>(null);
  let formToWord = $state<Map<string, string>>(new Map());
  let played = $state<Set<number>>(new Set());
  let judged = $state<Record<string, boolean>>({});
  let rate = $state(1);
  let shadowTimer: ReturnType<typeof setTimeout> | null = null;
  let stageTouched = false;
  let showTtsPackPrompt = $state(false);
  let ttsPromptToken = 0;
  let controller: ReadAloudController | null = null;
  let destroyed = false;
  let materialKey = '';
  let playItems: Unit[] = [];
  let fullPlayback = false;
  let activeRange: BlockRange | null = null;
  let listenedRange = $state<BlockRange | null>(null);
  let completedRange = $state<BlockRange | null>(null);
  let currentUnitIndex = $state(-1);
  let lastBlockIndex = $state(-1);
  let lastSentenceIndex = $state(-1);
  let finishedFull = $state(false);
  let quizPromptDismissed = $state(false);
  let highlightedBlock = $state(-1);
  let evidenceQuote = $state('');
  let rowsEl = $state<HTMLElement | null>(null);

  let showText = $derived(stage !== 'blind');
  let hardSet = $derived(new Set(progress?.hardSentences ?? []));
  let visibleRows = $derived(onlyHard ? blockRows.filter((row) => hardSet.has(row.blockIndex)) : blockRows);

  let currentBlockIndex = $derived(
    currentUnitIndex >= 0 ? (playItems[currentUnitIndex]?.blockIndex ?? -1) : lastBlockIndex
  );
  let currentSentenceIndex = $derived(
    currentUnitIndex >= 0 ? (playItems[currentUnitIndex]?.sentenceIndex ?? -1) : lastSentenceIndex
  );
  let currentUnitPosition = $derived.by(() => {
    if (currentBlockIndex < 0) return null;
    const row = blockRows.find((item) => item.blockIndex === currentBlockIndex);
    if (!row) return null;
    const idx = row.units.findIndex((unit) => unit.sentenceIndex === currentSentenceIndex);
    return { block: currentBlockIndex, sentence: idx >= 0 ? idx + 1 : 1, totalSentences: row.units.length };
  });

  $effect(() => {
    const key = material
      ? `${material.id}:${material.blocks.map((block) => block.text).join('\u0001')}`
      : '';
    if (key === materialKey) return;
    materialKey = key;
    stopPlayback();
    lastBlockIndex = -1;
    lastSentenceIndex = -1;
    stage = 'blind';
    stageTouched = false;
    progress = null;
    translations = {};
    zhOpen = new Set();
    translating = null;
    translationError = '';
    onlyHard = false;
    dictationIndex = null;
    dictationText = '';
    dictationResult = null;
    played = new Set();
    judged = {};
    error = '';
    finishedFull = false;
    listenedRange = null;
    completedRange = null;
    activeRange = null;
    quizPromptDismissed = false;
    highlightedBlock = -1;
    evidenceQuote = '';
    if (material) void loadListeningState(material.id, key);
  });

  onDestroy(() => {
    destroyed = true;
    stopPlayback();
  });

  function stopPlayback() {
    if (shadowTimer) {
      clearTimeout(shadowTimer);
      shadowTimer = null;
    }
    controller?.stop();
    controller = null;
    playing = false;
    preparing = false;
    paused = false;
    currentUnitIndex = -1;
    playItems = [];
    fullPlayback = false;
    activeRange = null;
    stopSpeaking();
  }

  async function loadListeningState(id: string, key: string) {
    try {
      const [stored, words] = await Promise.all([
        getListeningProgress(id),
        listSavedWords().catch(() => [])
      ]);
      if (materialKey !== key) return;
      progress = stored;
      if (!stageTouched) stage = stored.stage ?? 'blind';
      const map = new Map<string, string>();
      for (const word of words) {
        map.set(word.word.toLowerCase(), word.word);
        for (const form of word.entry.forms) map.set(form.toLowerCase(), word.word);
      }
      formToWord = map;
    } catch {
      // Keep listening usable even if saved progress cannot be read.
    }
  }

  function savedWordsIn(text: string): string[] {
    const out: string[] = [];
    for (const token of text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []) {
      const word = formToWord.get(token);
      if (word && !out.includes(word)) out.push(word);
    }
    return out;
  }

  async function judgeWord(blockIndex: number, word: string, heard: boolean) {
    const key = `${blockIndex}:${word}`;
    if (key in judged) return;
    judged = { ...judged, [key]: heard };
    try {
      await recordSkillEvidence(word, 'listen', heard);
    } catch (caught) {
      const { [key]: _drop, ...rest } = judged;
      judged = rest;
      error = caught instanceof Error ? caught.message : '听辨记录失败';
    }
  }

  function applyStage(next: ListeningStage) {
    stageTouched = true;
    stage = next;
    if (next !== 'intensive') {
      onlyHard = false;
      closeDictation();
    }
    const id = material?.id;
    if (!id) return;
    translationError = '';
    void setListeningStage(id, next)
      .then((updated) => {
        if (material?.id === id) progress = updated;
      })
      .catch(() => {
        if (material?.id === id) error = '听力阶段保存失败，请重试。';
      });
  }

  async function goStage(next: ListeningStage) {
    if (stage === next) return;
    stop();
    applyStage(next);
  }

  async function finishStage() {
    const index = LISTENING_STAGES.indexOf(stage);
    const next = LISTENING_STAGES[Math.min(index + 1, LISTENING_STAGES.length - 1)];
    if (next === stage) {
      playShadowSequence(currentBlockIndex >= 0 ? currentBlockIndex : 0);
      return;
    }
    await goStage(next);
  }

  function toggleText() {
    void goStage(showText ? 'blind' : 'en_sub');
  }

  async function toggleHard(blockIndex: number) {
    if (!material) return;
    const id = material.id;
    try {
      const updated = await toggleHardSentence(id, blockIndex);
      if (material?.id !== id) return;
      progress = updated;
      if (onlyHard && updated.hardSentences.length === 0) onlyHard = false;
    } catch {
      if (material?.id === id) error = '难句标记保存失败，请重试。';
    }
  }

  function toggleTranslationOpen(blockIndex: number) {
    if (zhOpen.has(blockIndex)) {
      const next = new Set(zhOpen);
      next.delete(blockIndex);
      zhOpen = next;
      return;
    }
    if (translations[blockIndex]) {
      zhOpen = new Set([...zhOpen, blockIndex]);
      return;
    }
    void translateBlock(blockIndex);
  }

  async function translateBlock(blockIndex: number) {
    if (!material || translating !== null) return;
    const id = material.id;
    const text = material.blocks[blockIndex]?.text ?? '';
    if (!text.trim()) return;
    translating = blockIndex;
    translationError = '';
    try {
      const result = await translateText(text);
      if (material?.id !== id) return;
      translations = { ...translations, [blockIndex]: result.text };
      zhOpen = new Set([...zhOpen, blockIndex]);
    } catch (caught) {
      if (material?.id === id) {
        translationError = caught instanceof Error && caught.message ? caught.message : '翻译失败，请检查模型设置后重试。';
      }
    } finally {
      if (translating === blockIndex) translating = null;
    }
  }

  function translationLabel(blockIndex: number): string {
    if (translating === blockIndex) return '翻译中…';
    if (zhOpen.has(blockIndex)) return '收起中文';
    return translations[blockIndex] ? '看中文' : '看中文';
  }

  function startDictation(blockIndex: number) {
    stopPlayback();
    dictationIndex = blockIndex;
    dictationText = '';
    dictationResult = null;
    error = '';
    iceCue('english_11');
  }

  function closeDictation() {
    dictationIndex = null;
    dictationText = '';
    dictationResult = null;
  }

  function dictationWords(text: string): string[] {
    return text.toLowerCase().replace(/[^a-z0-9']+/g, ' ').trim().split(/\s+/).filter(Boolean);
  }

  function checkDictation(blockIndex: number) {
    const target = material?.blocks[blockIndex]?.text ?? '';
    const expected = dictationWords(target);
    const got = dictationWords(dictationText);
    let matched = 0;
    for (let i = 0; i < Math.max(expected.length, got.length); i += 1) {
      if (expected[i] === got[i]) matched += 1;
    }
    dictationResult = { matched, total: expected.length };
  }

  function switchToSpeaking(blockIndex = 0) {
    if (!onSwitchToSpeaking) return;
    stopPlayback();
    void Promise.resolve(onSwitchToSpeaking(blockIndex)).catch(() => {});
  }

  function resetPostListen() {
    finishedFull = false;
    completedRange = null;
    quizPromptDismissed = false;
  }

  type PlaybackSource = 'played' | 'manual' | 'command';

  function startPlayback(
    items: Unit[],
    isFull: boolean,
    playbackRange: BlockRange | null = null,
    options: {
      source?: PlaybackSource;
      single?: { blockIndex: number; sentenceIndex: number };
      shadowNextBlock?: number;
    } = {}
  ) {
    if (!material || items.length === 0) {
      error = '还没有可播放的素材内容。';
      return;
    }
    stopPlayback();
    error = '';
    iceCue(options.single ? 'english_04' : 'english_01');
    const previousRange = listenedRange;
    if (playbackRange) {
      resetPostListen();
      activeRange = { ...playbackRange };
      listenedRange = { ...playbackRange };
    } else {
      activeRange = null;
    }
    playItems = items;
    fullPlayback = isFull;
    currentUnitIndex = 0;
    lastBlockIndex = items[0].blockIndex;
    lastSentenceIndex = items[0].sentenceIndex;
    playing = true;
    preparing = true;
    paused = false;
    const source = items.map((unit) => ({ type: 'p' as const, text: unit.text }));
    preparingText = pendingSummaryText(items.map((unit) => unit.text));
    const shadowNextBlock = options.shadowNextBlock;
    try {
      controller = readAloud(
        source,
        0,
        {
          onStart: () => {
            preparing = false;
          },
          onBlock: (index) => {
            const unit = items[index];
            if (!unit) return;
            currentUnitIndex = index;
            lastBlockIndex = unit.blockIndex;
            lastSentenceIndex = unit.sentenceIndex;
            if (!played.has(unit.blockIndex)) {
              played = new Set([...played, unit.blockIndex]);
            }
          },
          onEnd: () => {
            const finishedRange = activeRange;
            const wasFull = fullPlayback;
            controller = null;
            playing = false;
            preparing = false;
            paused = false;
            currentUnitIndex = -1;
            activeRange = null;
            if (!destroyed && finishedRange) {
              completedRange = { ...finishedRange };
              if (wasFull) {
                finishedFull = true;
                iceCue('english_09');
              }
            }
            if (!destroyed && shadowNextBlock !== undefined) {
              const blockText = material?.blocks[finishedRange?.startBlock ?? lastBlockIndex]?.text ?? '';
              const words = blockText.split(/\s+/).filter(Boolean).length;
              const pause = Math.min(20000, 1200 + words * 420);
              shadowTimer = setTimeout(() => {
                shadowTimer = null;
                if (!destroyed) playShadowBlock(shadowNextBlock, true);
              }, pause);
            }
          },
          onError: (message) => {
            if (shadowTimer) {
              clearTimeout(shadowTimer);
              shadowTimer = null;
            }
            controller = null;
            playing = false;
            preparing = false;
            paused = false;
            currentUnitIndex = -1;
            if (activeRange) {
              listenedRange = previousRange;
              activeRange = null;
            }
            error = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        rate
      );
      if (onPlaybackRange && material) {
        const sourceKind = options.source ?? 'played';
        if (playbackRange) {
          onPlaybackRange({
            materialId: material.id,
            startBlock: playbackRange.startBlock,
            endBlock: playbackRange.endBlock,
            isSentenceReplay: false,
            source: sourceKind
          });
        } else if (options.single && listenedRange) {
          onPlaybackRange({
            materialId: material.id,
            startBlock: options.single.blockIndex,
            endBlock: options.single.blockIndex,
            sentenceIndex: options.single.sentenceIndex,
            isSentenceReplay: true,
            source: sourceKind
          });
        }
      }
      void maybeShowTtsPackPrompt();
    } catch (caught) {
      controller = null;
      playing = false;
      preparing = false;
      paused = false;
      currentUnitIndex = -1;
      if (activeRange) {
        listenedRange = previousRange;
        activeRange = null;
      }
      error = caught instanceof Error && caught.message ? caught.message : '朗读失败，请检查语音设置后重试。';
    }
  }

  function clampBlock(index: number): number {
    if (!material || material.blocks.length === 0) return 0;
    return Math.max(0, Math.min(material.blocks.length - 1, Math.round(index)));
  }

  /** Play the whole material, or an inclusive block range, or one sentence of a block. */
  export function playRange(
    startBlock?: number,
    endBlock?: number,
    sentenceIndex?: number,
    source: PlaybackSource = 'played'
  ) {
    if (!material || units.length === 0) {
      error = '还没有可播放的素材内容。';
      return;
    }
    if (startBlock !== undefined && endBlock === undefined && sentenceIndex !== undefined) {
      const unit = units.find(
        (item) => item.blockIndex === clampBlock(startBlock) && item.sentenceIndex === sentenceIndex
      );
      if (unit) startPlayback([unit], false, null, { source, single: unit });
      return;
    }
    const start = startBlock === undefined ? 0 : clampBlock(startBlock);
    const end = endBlock === undefined ? clampBlock(totalBlocks - 1) : clampBlock(endBlock);
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    let selected = units.filter((unit) => unit.blockIndex >= lo && unit.blockIndex <= hi);
    if (sentenceIndex !== undefined && lo === hi && selected.length > 1) {
      selected = selected.filter((unit) => unit.sentenceIndex === sentenceIndex);
    }
    const full = selected.length === units.length && lo === 0 && hi >= clampBlock(totalBlocks - 1) && sentenceIndex === undefined;
    // A single-sentence replay never changes the session listening scope; whole/range/block playback does.
    const playedRange = sentenceIndex !== undefined ? null : { startBlock: lo, endBlock: hi };
    startPlayback(selected, full, playedRange, {
      source,
      ...(playedRange ? {} : selected[0] ? { single: selected[0] } : {})
    });
  }

  export function playAll(source: PlaybackSource = 'played') {
    playRange(0, clampBlock(totalBlocks - 1), undefined, source);
  }

  export function playBlock(blockIndex: number, source: PlaybackSource = 'played') {
    playRange(blockIndex, blockIndex, undefined, source);
  }

  export function playSentence(blockIndex: number, sentenceIndex: number, source: PlaybackSource = 'played') {
    const unit = units.find(
      (item) => item.blockIndex === blockIndex && item.sentenceIndex === sentenceIndex
    );
    if (unit) startPlayback([unit], false, null, { source, single: unit });
  }

  export function replayCurrentSentence(source: PlaybackSource = 'played') {
    if (currentBlockIndex < 0 || currentSentenceIndex < 0) return;
    playSentence(currentBlockIndex, currentSentenceIndex, source);
  }

  export function playShadowBlock(blockIndex: number, chain = false) {
    const row = blockRows.find((item) => item.blockIndex === clampBlock(blockIndex));
    if (!row) return;
    const next = chain ? blockRows.find((item) => item.blockIndex > row.blockIndex)?.blockIndex : undefined;
    startPlayback(row.units, false, null, {
      source: 'manual',
      ...(next !== undefined ? { shadowNextBlock: next } : {})
    });
  }

  export function playShadowSequence(startBlock = 0) {
    const first = blockRows.find((item) => item.blockIndex >= startBlock) ?? blockRows[0];
    if (!first) return;
    playShadowBlock(first.blockIndex, true);
  }

  export function stop() {
    stopPlayback();
    error = '';
  }

  /** Execute a structured playback command returned by the Coach core. */
  export function playCommand(command: EnglishCoachPlaybackCommand, source: PlaybackSource = 'command') {
    if (command.action === 'stop' || command.action === 'pause') {
      stopPlayback();
      error = '';
      return;
    }
    if (command.action === 'replay' && command.startBlock === undefined && command.endBlock === undefined) {
      if (currentBlockIndex >= 0 && currentSentenceIndex >= 0) {
        replayCurrentSentence(source);
        return;
      }
      playAll(source);
      return;
    }
    playRange(command.startBlock, command.endBlock, command.sentenceIndex, source);
  }

  export function focusEvidence(blockIndex: number, quote = '') {
    if (stage === 'blind') applyStage('en_sub');
    onlyHard = false;
    dictationIndex = null;
    highlightedBlock = blockIndex;
    evidenceQuote = quote;
    void tick().then(() => {
      const el = rowsEl?.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
      el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
  }

  export function replayEvidence(blockIndex: number, quote = '') {
    focusEvidence(blockIndex, quote);
    const row = blockRows.find((item) => item.blockIndex === blockIndex);
    if (!row) return;
    const needle = quote.trim().toLowerCase();
    const unit = needle
      ? row.units.find((item) => item.text.toLowerCase().includes(needle.slice(0, 40)))
      : row.units[0];
    if (unit) startPlayback([unit], false, null, { source: 'played', single: unit });
    else playBlock(blockIndex);
  }

  export function getState(): ListeningWorkbenchState & { hasPosition: boolean } {
    return {
      playing,
      paused,
      blockIndex: currentBlockIndex >= 0 ? currentBlockIndex : 0,
      sentenceIndex: currentSentenceIndex >= 0 ? currentSentenceIndex : 0,
      showText,
      finished: finishedFull,
      finishedScope: Boolean(completedRange),
      listenedRange: listenedRange ? { ...listenedRange } : null,
      hasPosition: currentUnitIndex >= 0 || lastBlockIndex >= 0 || finishedFull || Boolean(completedRange)
    };
  }

  async function maybeShowTtsPackPrompt() {
    if (showTtsPackPrompt) return;
    const token = ++ttsPromptToken;
    const show = await shouldShowTtsPackPromptNow();
    if (token === ttsPromptToken) showTtsPackPrompt = show;
  }

  function closeTtsPackPrompt() {
    dismissTtsPackPrompt();
    ttsPromptToken++;
    showTtsPackPrompt = false;
  }

  function togglePause() {
    if (!controller || preparing) return;
    if (paused) {
      controller.resume();
      paused = false;
    } else {
      controller.pause();
      paused = true;
    }
  }

  function handleStop() {
    stopPlayback();
    if (!destroyed) error = '';
  }

  function dismissQuizPrompt() {
    quizPromptDismissed = true;
  }

  function askForQuiz(style: 'cet4' | 'cet6' | 'free') {
    if (quizBusy || !onGenerateQuiz) return;
    void Promise.resolve(onGenerateQuiz(style)).catch(() => {});
  }
</script>

<section class="listen-workbench" aria-label="听力材料" data-tour="english-listening">
  <header class="listen-head">
    <div class="listen-title">
      <h3>听这段材料</h3>
      <p class="v-hint">先盲听整段，再按需看英文字幕或双语对照，逐句精听标难句；听完可以出题或转跟读。</p>
    </div>
    <div class="listen-actions">
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled={units.length === 0 || playing}
        onclick={() => playAll()}
      >
        <Icon name="volume" size={15} />播放整段
      </button>
      <button type="button" class="btn btn-sm" disabled={!playing || preparing} onclick={togglePause}>
        <Icon name={paused ? 'play' : 'pause'} size={14} />{paused ? '继续' : '暂停'}
      </button>
      <button type="button" class="btn btn-sm" disabled={!playing} onclick={handleStop}>
        <Icon name="stop" size={14} />停止
      </button>
      <button
        type="button"
        class="btn btn-sm"
        disabled={currentBlockIndex < 0}
        onclick={() => replayCurrentSentence()}
      >
        <Icon name="rotate" size={14} />重播当前句
      </button>
      <label class="listen-rate">
        语速
        <select
          class="v-input"
          aria-label="播放语速"
          value={rate}
          disabled={playing}
          onchange={(event) => {
            const next = Number((event.currentTarget as HTMLSelectElement).value);
            if (Number.isFinite(next) && next > 0) rate = next;
            if (next > 0 && next < 1) iceCue('english_06');
          }}
        >
          {#each [0.75, 0.9, 1, 1.15, 1.25] as value (value)}
            <option value={value}>{value}×</option>
          {/each}
        </select>
      </label>
      <button
        type="button"
        class="btn btn-sm"
        aria-pressed={showText}
        disabled={units.length === 0}
        onclick={toggleText}
      >
        {showText ? '隐藏文字（盲听）' : '显示文字对照'}
      </button>
    </div>
  </header>

  <ol class="listen-ladder" aria-label="精听阶梯" data-tour="english-listen-ladder">
    {#each LISTENING_STAGES as item, index (item)}
      <li>
        <button
          type="button"
          class="listen-rung"
          class:is-current={item === stage}
          class:is-done={progress?.completed.includes(item)}
          onclick={() => void goStage(item)}
        >
          <span class="n">{index + 1}</span>{STAGE_META[item].label}
        </button>
      </li>
    {/each}
  </ol>
  <div class="stage-row">
    <p class="v-hint listen-stage-hint">{STAGE_META[stage].hint}</p>
    <div class="stage-actions">
      {#if stage === 'shadow'}
        <button
          type="button"
          class="btn btn-sm"
          onclick={() => playShadowSequence(currentBlockIndex >= 0 ? currentBlockIndex : 0)}
        >
          <Icon name="rotate" size={14} />逐段跟读
        </button>
        {#if onSwitchToSpeaking}
          <button
            type="button"
            class="btn btn-sm btn-primary"
            onclick={() => switchToSpeaking(currentBlockIndex >= 0 ? currentBlockIndex : 0)}
          >
            <Icon name="mic" size={14} />去跟读评分
          </button>
        {/if}
      {:else}
        <button type="button" class="btn btn-sm" onclick={() => void finishStage()}>
          <Icon name="check" size={13} />这一步完成了
        </button>
      {/if}
    </div>
  </div>

  {#if stage === 'intensive' && material}
    <div class="hard-tools">
      <button
        type="button"
        class="btn btn-sm"
        aria-pressed={onlyHard}
        disabled={hardSet.size === 0}
        onclick={() => (onlyHard = !onlyHard)}
      >只看难句（{hardSet.size}）</button>
      {#if hardSet.size > 0}
        <span class="v-hint">难句重听：</span>
        {#each progress?.hardSentences ?? [] as hardIndex (hardIndex)}
          <button type="button" class="hard-chip" onclick={() => playBlock(hardIndex)}>第 {hardIndex + 1} 段</button>
        {/each}
      {/if}
    </div>
  {/if}

  {#if playing}
    <p class="v-hint listen-status" role="status">
      {#if preparing}
        <SynthesisWait text={preparingText} rate={rate} />
      {:else if paused}
        已暂停
      {:else if currentUnitPosition}
        正在播放第 {currentUnitPosition.block + 1} 段第 {currentUnitPosition.sentence} / {currentUnitPosition.totalSentences} 句…
      {:else}
        正在播放材料…
      {/if}
    </p>
  {:else if finishedFull}
    <p class="v-hint listen-status" role="status">整段已听完。可以回听任意句子，或试着做几道理解题。</p>
  {:else if completedRange}
    <p class="v-hint listen-status" role="status">
      {completedRange.startBlock === completedRange.endBlock
        ? `第 ${completedRange.startBlock + 1} 段已听完。`
        : `第 ${completedRange.startBlock + 1}–${completedRange.endBlock + 1} 段已听完。`}可以回听任意句子，或试着做几道理解题。
    </p>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  {#if translationError}<p class="alert alert-error" role="alert">{translationError}</p>{/if}
  {#if showTtsPackPrompt}
    <div class="tts-pack-prompt" role="note">
      <span>当前使用系统语音，下载离线英语语音包后发音更清晰</span>
      <span class="tts-prompt-sep" aria-hidden="true">·</span>
      <a class="tts-prompt-link" href="#/settings?tab=reading">选择语音</a>
      <button
        type="button"
        class="tts-prompt-close"
        aria-label="关闭语音提示"
        title="不再提示"
        onclick={closeTtsPackPrompt}
      >×</button>
    </div>
  {/if}

  {#if material && blockRows.length > 0}
    {#if stage === 'intensive' && onlyHard && visibleRows.length === 0}
      <p class="v-hint">还没有难句，先听一遍并标出没听清的段落。</p>
    {:else}
      <div class="listen-list" bind:this={rowsEl} aria-label="材料段落" data-tour="english-listen-list">
        {#each visibleRows as row (row.blockIndex)}
          {@const readingThis = playing && currentBlockIndex === row.blockIndex}
          {@const blockText = material.blocks[row.blockIndex]?.text ?? row.units.map((unit) => unit.text).join(' ')}
          {@const rowWords = savedWordsIn(blockText)}
          {@const hard = hardSet.has(row.blockIndex)}
          <div
            class="listen-row"
            class:is-reading={readingThis}
            class:is-evidence={highlightedBlock === row.blockIndex}
            class:is-blind={!showText}
            data-block-index={row.blockIndex}
          >
            <div class="listen-row-main">
              <div class="row-top">
                <span class="listen-index">第 {row.blockIndex + 1} 段</span>
                {#if hard}<span class="hard-tag">难句</span>{/if}
                {#if highlightedBlock === row.blockIndex}
                  <span class="evidence-tag">题目依据</span>
                {/if}
              </div>
              {#if showText && dictationIndex === row.blockIndex}
                <div class="dictation-box">
                  <p class="v-hint">听写中：播放本段，把听到的句子写下来。</p>
                  <textarea
                    class="v-input dictation-input"
                    aria-label={`第 ${row.blockIndex + 1} 段听写`}
                    placeholder="写下你听到的内容…"
                    bind:value={dictationText}
                  ></textarea>
                  {#if dictationResult}
                    <p class="dictation-result" role="status">
                      核对结果：正确 {dictationResult.matched} / {dictationResult.total} 词。
                    </p>
                    <p class="listen-text" lang="en">{row.units.map((unit) => unit.text).join(' ')}</p>
                  {/if}
                  <div class="row-tools">
                    <button type="button" class="link-btn" onclick={() => playBlock(row.blockIndex)}>听本段</button>
                    <button type="button" class="link-btn" onclick={() => checkDictation(row.blockIndex)}>核对</button>
                    <button type="button" class="link-btn" onclick={closeDictation}>退出听写</button>
                  </div>
                </div>
              {:else if showText}
                <p class="listen-text" lang="en">
                  {#each row.units as unit (unit.sentenceIndex)}
                    <button
                      type="button"
                      class="sentence-btn"
                      class:is-current={playing && currentBlockIndex === unit.blockIndex && currentSentenceIndex === unit.sentenceIndex}
                      title="播放这一句"
                      onclick={() => playSentence(unit.blockIndex, unit.sentenceIndex)}
                    >{unit.text}</button>
                  {/each}
                </p>
                {#if stage === 'bilingual' || stage === 'intensive' || stage === 'shadow'}
                  <div class="row-tools">
                    {#if stage === 'bilingual' || stage === 'intensive'}
                      <button
                        type="button"
                        class="link-btn"
                        disabled={translating === row.blockIndex}
                        onclick={() => toggleTranslationOpen(row.blockIndex)}
                      >{translationLabel(row.blockIndex)}</button>
                    {/if}
                    {#if stage === 'intensive'}
                      <button
                        type="button"
                        class="link-btn"
                        aria-pressed={hard}
                        onclick={() => void toggleHard(row.blockIndex)}
                      >{hard ? '取消难句' : '标为难句'}</button>
                      <button type="button" class="link-btn" onclick={() => startDictation(row.blockIndex)}>听写本段</button>
                    {/if}
                    {#if stage === 'shadow'}
                      <button type="button" class="link-btn" onclick={() => playShadowBlock(row.blockIndex, false)}>听这段并跟读</button>
                    {/if}
                  </div>
                {/if}
                {#if (stage === 'bilingual' || stage === 'intensive') && zhOpen.has(row.blockIndex) && translations[row.blockIndex]}
                  <p class="listen-zh" lang="zh-CN">{translations[row.blockIndex]}</p>
                {/if}
              {:else}
                <p class="listen-blind-hint v-hint">
                  {readingThis && currentUnitPosition
                    ? `盲听中 · 第 ${currentUnitPosition.sentence} / ${currentUnitPosition.totalSentences} 句`
                    : '盲听模式 · 字幕已隐藏，点击右侧按钮重播这一段'}
                </p>
              {/if}
              {#if showText && dictationIndex !== row.blockIndex && played.has(row.blockIndex) && rowWords.length > 0}
                <div class="heard" role="group" aria-label="这段里的收藏词听出来了吗">
                  <span class="v-hint">这段里的收藏词，刚才听出来了吗？</span>
                  {#each rowWords as word (word)}
                    {@const key = `${row.blockIndex}:${word}`}
                    <span class="heard-word">
                      <b>{word}</b>
                      {#if key in judged}
                        <span class="v-chip" class:is-ok={judged[key]} class:is-warn={!judged[key]}>{judged[key] ? '听出了' : '没听出'}</span>
                      {:else}
                        <button type="button" class="link-btn" onclick={() => void judgeWord(row.blockIndex, word, true)}>听出了</button>
                        <button type="button" class="link-btn" onclick={() => void judgeWord(row.blockIndex, word, false)}>没听出</button>
                      {/if}
                    </span>
                  {/each}
                </div>
              {/if}
              {#if highlightedBlock === row.blockIndex && evidenceQuote}
                <p class="evidence-quote"><span>依据原文：</span><q lang="en">{evidenceQuote}</q></p>
              {/if}
            </div>
            <button
              type="button"
              class="btn btn-sm"
              disabled={playing}
              aria-label={`播放第 ${row.blockIndex + 1} 段`}
              onclick={() => playBlock(row.blockIndex)}
            >
              <Icon name="volume" size={14} />播放本段
            </button>
          </div>
        {/each}
      </div>
    {/if}
  {:else}
    <p class="work-hint">还没有素材。先选一篇文章、粘贴一段文本，或告诉 Coach 想听的主题来生成一段材料。</p>
  {/if}

  {#if material && units.length > 0 && !quiz && completedRange && !quizPromptDismissed && (onGenerateQuiz || onSwitchToSpeaking)}
    <section class="post-listen" aria-label="听后练习选择">
      <div class="post-listen-text">
        <strong>听完了，要做几道题检验一下吗？</strong>
        <span class="v-hint">
          {#if completedRange}
            本次听力范围：第 {completedRange.startBlock + 1}{completedRange.endBlock > completedRange.startBlock
              ? `–${completedRange.endBlock + 1}`
              : ''} 段。出题会只围绕已听内容。
          {/if}不会自动出题；你可以选一种风格、转跟读，也可以跳过直接继续。
        </span>
      </div>
      <div class="post-listen-actions">
        {#if onGenerateQuiz}
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled={quizBusy !== null}
            onclick={() => askForQuiz('cet4')}
          >
            {quizBusy === 'cet4' ? '正在出题…' : '四级风格'}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled={quizBusy !== null}
            onclick={() => askForQuiz('cet6')}
          >
            {quizBusy === 'cet6' ? '正在出题…' : '六级风格'}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            disabled={quizBusy !== null}
            onclick={() => askForQuiz('free')}
          >
            {quizBusy === 'free' ? '正在出题…' : '自由问答'}
          </button>
        {/if}
        {#if onSwitchToSpeaking}
          <button
            type="button"
            class="btn btn-sm"
            disabled={quizBusy !== null}
            onclick={() => switchToSpeaking(completedRange?.startBlock ?? 0)}
          >转跟读</button>
        {/if}
        <button type="button" class="btn btn-sm btn-ghost" disabled={quizBusy !== null} onclick={dismissQuizPrompt}>
          先不做
        </button>
      </div>
    </section>
  {/if}

  {#if quizError}
    <p class="alert alert-error" role="alert">{quizError}</p>
  {/if}
  {#if quizNotice}
    <div class="quiz-notice" role="status">
      <span>{quizNotice}</span>
      {#if quiz && onGenerateQuiz}
        <button
          type="button"
          class="btn btn-sm"
          disabled={quizBusy !== null}
          onclick={() => askForQuiz(quiz.examStyle)}
        >{quizBusy ? '正在重新出题…' : '重新出题'}</button>
      {/if}
    </div>
  {/if}

  {#if quiz && onHint && onSubmit}
    <div class="listen-quiz" data-tour="english-listen-quiz">
      <CoachQuizPanel
        {quiz}
        {material}
        {pendingGrades}
        onHint={onHint}
        onSubmit={onSubmit}
        {onRetryGrade}
        onReplayEvidence={onReplayEvidence}
      />
    </div>
  {/if}
</section>

<style>
  .listen-workbench {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .listen-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .listen-title {
    min-width: 0;
    flex: 1 1 250px;
  }

  .listen-head h3 {
    margin: 0 0 3px;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .listen-head p {
    margin: 0;
  }

  .listen-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
  }

  .listen-rate {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--ink-2);
    font-size: 12.5px;
  }

  .listen-rate .v-input {
    width: auto;
    padding: 4px 7px;
    font-size: 12.5px;
  }

  .listen-ladder {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
  }

  .listen-rung {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 11px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .listen-rung .n {
    width: 19px;
    height: 19px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    font-size: 11px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .listen-rung.is-done .n {
    background: var(--success, #2ba882);
    color: #fff;
    border-color: transparent;
  }

  .listen-rung.is-current {
    border-color: var(--ink);
    color: var(--ink);
    background: var(--paper-2);
  }

  .stage-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .listen-stage-hint {
    margin: 0;
  }

  .stage-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .hard-tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .hard-chip {
    border: 1px solid color-mix(in srgb, var(--brass) 40%, var(--rule));
    border-radius: 99px;
    background: color-mix(in srgb, var(--brass-wash) 60%, var(--card));
    color: var(--brass-ink);
    padding: 3px 9px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .hard-tag {
    padding: 0 6px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--danger) 30%, var(--rule));
    background: color-mix(in srgb, var(--danger) 8%, var(--card));
    color: var(--danger, #b42318);
    font-size: 10.5px;
    line-height: 1.6;
  }

  .listen-zh {
    margin: 5px 0 0;
    padding-left: 9px;
    border-left: 2px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    color: var(--ink-2);
    font-size: 13.5px;
    line-height: 1.7;
    overflow-wrap: anywhere;
  }

  .dictation-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .dictation-input {
    width: 100%;
    min-height: 70px;
    resize: vertical;
    font-family: var(--font-display);
    font-size: 14px;
    line-height: 1.6;
  }

  .dictation-result {
    margin: 0;
    color: var(--green-800);
    font-size: 12.5px;
    font-weight: 600;
  }

  .heard {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px 14px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
    font-size: 13px;
  }

  .heard-word {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
  }

  .v-chip {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    font-size: 11px;
    line-height: 1.6;
  }

  .v-chip.is-ok {
    color: var(--green-800);
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .v-chip.is-warn {
    color: var(--brass-ink);
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 35%, var(--rule));
  }

  .listen-status {
    margin: 0;
  }

  .tts-pack-prompt {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    padding: 8px 11px;
    border: 1px dashed color-mix(in srgb, var(--accent) 32%, var(--rule));
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.5;
  }

  .tts-prompt-sep { color: var(--ink-3); }
  .tts-prompt-link {
    color: var(--green-700);
    font-weight: 600;
    text-decoration: none;
  }
  .tts-prompt-link:hover { text-decoration: underline; }
  .tts-prompt-close {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 999px;
    color: var(--ink-3);
    font-size: 16px;
    line-height: 1;
  }
  .tts-prompt-close:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  .tts-prompt-close:focus-visible,
  .tts-prompt-link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .listen-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 480px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .listen-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 11px 13px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .listen-row.is-reading {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 42%, var(--card));
  }

  .listen-row.is-evidence {
    border-color: color-mix(in srgb, var(--brass) 48%, var(--rule));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--brass) 12%, transparent);
  }

  .listen-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .row-top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .listen-index {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .evidence-tag {
    padding: 0 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--brass-wash) 70%, var(--card));
    border: 1px solid color-mix(in srgb, var(--brass) 32%, var(--rule));
    color: var(--brass-ink);
    font-size: 10.5px;
    line-height: 1.6;
  }

  .listen-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.75;
    color: var(--ink);
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .sentence-btn {
    display: inline;
    padding: 1px 2px;
    margin: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    line-height: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .sentence-btn:hover {
    background: var(--card);
    color: var(--green-800);
  }

  .sentence-btn.is-current {
    background: var(--green-wash);
    color: var(--green-800);
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--green-700) 45%, transparent);
  }

  .sentence-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .listen-blind-hint {
    margin: 0;
  }

  .evidence-quote {
    margin: 2px 0 0;
    padding: 6px 9px;
    border-left: 2px solid color-mix(in srgb, var(--brass) 45%, var(--rule));
    border-radius: 0 8px 8px 0;
    background: var(--card);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .evidence-quote span {
    font-weight: 600;
    color: var(--brass-ink);
    margin-right: 4px;
  }

  .listen-row > .btn {
    flex: none;
  }

  .post-listen {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
    padding: 11px 13px;
    border: 1px solid color-mix(in srgb, var(--green-700) 26%, var(--rule));
    border-radius: 12px;
    background: color-mix(in srgb, var(--green-wash) 48%, var(--card));
  }

  .post-listen-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 220px;
  }

  .post-listen-text strong {
    font-size: 13.5px;
    color: var(--ink);
  }

  .post-listen-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .quiz-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 9px 11px;
    border: 1px dashed color-mix(in srgb, var(--accent) 34%, var(--rule));
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.5;
  }

  .listen-quiz {
    min-width: 0;
  }

  .work-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  @media (max-width: 719px) {
    .listen-actions {
      width: 100%;
    }

    .listen-actions .btn {
      flex: 1 1 auto;
    }

    .listen-row {
      flex-direction: column;
      align-items: stretch;
    }

    .listen-row > .btn {
      align-self: flex-start;
    }
  }
</style>
