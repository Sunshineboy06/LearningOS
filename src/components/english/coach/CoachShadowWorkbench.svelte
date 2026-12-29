<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Icon from '../../Icon.svelte';
  import SynthesisWait from '../../motion/SynthesisWait.svelte';
  import { pendingSummaryText } from '../../motion/synthesisEta';
  import SpeakingPane from '../SpeakingPane.svelte';
  import {
    listLocalModels,
    onLocalModelsChanged,
    readAloud,
    releasePronunciation,
    scorePronunciation,
    stopSpeaking,
    type EnglishCoachMaterial,
    type EnglishCoachPlaybackCommand,
    type EnglishCoachPracticeTarget,
    type EnglishCoachPronunciationAnalysis,
    type PronunciationProgress,
    type PronunciationResult,
    type ReadAloudController
  } from '../../../lib';
  import { dismissTtsPackPrompt, shouldShowTtsPackPromptNow } from '../../ttsPrompt';
  import { iceCue, quietIce } from '../../../iceVoiceEvents';

  interface Props {
    material: EnglishCoachMaterial | null;
    onGoSettings?: () => void;
    analysis?: EnglishCoachPronunciationAnalysis | null;
    onScoreResult?: (payload: {
      blockIndex: number;
      targetText: string;
      result: PronunciationResult;
    }) => Promise<EnglishCoachPronunciationAnalysis | null | void> | EnglishCoachPronunciationAnalysis | null | void;
  }

  let { material, onGoSettings, analysis: analysisProp = null, onScoreResult }: Props = $props();

  let blocks = $derived(material?.blocks ?? []);

  let demoPlaying = $state(false);
  let demoPreparing = $state(false);
  let preparingText = $state('');
  let demoPaused = $state(false);
  let demoIndex = $state<number | null>(null);
  let demoError = $state('');
  let showTtsPackPrompt = $state(false);
  let ttsPromptToken = 0;
  let controller: ReadAloudController | null = null;

  let recording = $state(false);
  let starting = $state(false);
  let audioUrl = $state('');
  let recordError = $state('');
  let audioEl = $state<HTMLAudioElement | null>(null);
  let legacyOpen = $state(false);

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: BlobPart[] = [];
  let recordedBlob = $state<Blob | null>(null);
  let destroyed = false;

  // Pronunciation scoring: user picks one paragraph as the target text; the package is optional.
  let targetIndex = $state(-1);
  let targetTouched = $state(false);
  let materialKey: string | undefined;
  let packReady = $state(false);
  let packLoaded = $state(false);
  let packError = $state('');
  let offModels: (() => void) | null = null;

  let scoring = $state(false);
  let scoreProgress = $state<PronunciationProgress | null>(null);
  let scoreError = $state('');
  let scoreResult = $state<PronunciationResult | null>(null);
  let scoreAbort: AbortController | null = null;
  let pronunciationReleased = false;

  let overrideTarget = $state<{
    blockIndex: number;
    text: string;
    title?: string;
    focusWords?: string[];
  } | null>(null);
  let localAnalysis = $state<EnglishCoachPronunciationAnalysis | null>(null);
  let syncError = $state('');

  let targetBlock = $derived(targetIndex >= 0 ? blocks[targetIndex] ?? null : null);
  let targetText = $derived(targetBlock?.text.trim() ?? '');
  let activeBlockIndex = $derived(overrideTarget?.blockIndex ?? targetIndex);
  let activeTargetText = $derived(overrideTarget?.text.trim() || targetText);
  let hasTarget = $derived(activeTargetText.length > 0);
  let analysis = $derived(localAnalysis ?? analysisProp ?? null);
  let progressLabel = $derived(
    scoreProgress?.stage === 'loading'
      ? '正在加载评分模型…'
      : scoreProgress?.stage === 'decoding'
        ? '正在解码录音…'
        : '正在评分…'
  );
  let totalScore = $derived(scoreResult ? totalPercent(scoreResult) : 0);
  let metricRows = $derived(scoreResult ? pronunciationMetrics(scoreResult) : []);
  let warningMessages = $derived(
    scoreResult ? (scoreResult.warnings ?? []).map((warning) => friendlyWarning(warning)) : []
  );
  let resultWords = $derived(scoreResult?.words ?? []);

  $effect(() => {
    const key = material
      ? `${material.id}:${material.blocks.map((block) => block.text).join('\u0001')}`
      : '';
    if (key === materialKey) return;
    materialKey = key;
    stopDemo();
    resetScore(scoring);
    clearPlayback();
    cleanupRecording();
    scoreResult = null;
    scoreError = '';
    overrideTarget = null;
    localAnalysis = null;
    syncError = '';
    targetTouched = false;
    targetIndex = firstScorableIndex(material?.blocks ?? []);
  });

  onMount(() => {
    void refreshPack();
    try {
      offModels = onLocalModelsChanged(() => void refreshPack());
    } catch {
      offModels = null;
    }
  });

  onDestroy(() => {
    destroyed = true;
    offModels?.();
    offModels = null;
    stopDemo();
    resetScore(true);
    releaseWorker();
    clearPlayback();
    cleanupRecording();
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
    stopSpeaking();
  });

  async function refreshPack() {
    try {
      const models = await listLocalModels();
      if (destroyed) return;
      const pack = models.find((item) => item.pack === 'pronunciation-en');
      const ready = pack?.state === 'installed';
      packReady = ready;
      packError = '';
      if (!ready && scoring) resetScore(true);
    } catch (error) {
      if (destroyed) return;
      packReady = false;
      packError =
        error instanceof Error && error.message ? error.message : '读取发音评分功能包状态失败。';
    } finally {
      if (!destroyed) packLoaded = true;
    }
  }

  function firstScorableIndex(list: { text: string }[]): number {
    const index = list.findIndex((block) => block.text.trim().length > 0);
    return index >= 0 ? index : -1;
  }

  export function selectTarget(index: number) {
    if (index === targetIndex && !overrideTarget) return;
    const block = blocks[index];
    if (!block || !block.text.trim()) return;
    if (scoring) {
      resetScore(true);
    } else {
      scoreResult = null;
      scoreError = '';
    }
    overrideTarget = null;
    localAnalysis = null;
    syncError = '';
    targetIndex = index;
    targetTouched = true;
  }

  export function applyPracticeTarget(target?: EnglishCoachPracticeTarget | null) {
    const practice = target ?? analysis?.practiceTarget;
    if (!practice || !practice.targetText.trim()) return;
    const fallbackBlock = targetIndex >= 0 ? targetIndex : 0;
    overrideTarget = {
      blockIndex: practice.blockIndex ?? fallbackBlock,
      text: practice.targetText.trim(),
      ...(practice.title ? { title: practice.title } : {}),
      ...(practice.focusWords?.length ? { focusWords: practice.focusWords } : {})
    };
    scoreError = '';
    recordError = '';
    targetTouched = true;
  }

  export function clearPracticeTarget() {
    overrideTarget = null;
    scoreError = '';
  }

  function playPracticeTarget() {
    if (!overrideTarget?.text.trim()) return;
    playCustomText(overrideTarget.text, overrideTarget.blockIndex);
  }

  function clampProb(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
  }

  function toPercent(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const pct = value <= 1 ? value * 100 : value;
    return Math.max(0, Math.min(100, Math.round(pct)));
  }

  function totalPercent(result: PronunciationResult): number {
    const total = result.scores?.total;
    if (typeof total === 'number' && Number.isFinite(total)) return toPercent(total);
    return toPercent(clampProb(result.prob));
  }

  function pronunciationMetrics(
    result: PronunciationResult
  ): { key: string; label: string; value: number }[] {
    const rows: { key: string; label: string; value: number }[] = [];
    const scores = result.scores;
    if (scores?.accuracy !== undefined) {
      rows.push({ key: 'accuracy', label: '准确度', value: toPercent(scores.accuracy) });
    }
    if (scores?.fluency !== undefined) {
      rows.push({ key: 'fluency', label: '流利度', value: toPercent(scores.fluency) });
    }
    if (scores?.prosodic !== undefined) {
      rows.push({ key: 'prosodic', label: '韵律', value: toPercent(scores.prosodic) });
    }
    if (result.completeness !== undefined) {
      rows.push({ key: 'completeness', label: '完整度', value: toPercent(result.completeness) });
    }
    return rows;
  }

  function probTone(prob: number): 'good' | 'mid' | 'low' {
    const value = clampProb(prob);
    if (value >= 0.8) return 'good';
    if (value >= 0.55) return 'mid';
    return 'low';
  }

  function wordPercent(prob: number): number {
    return toPercent(clampProb(prob));
  }

  function friendlyWarning(warning: string): string {
    const text = String(warning ?? '');
    const lower = text.toLowerCase();
    if (lower.includes('silent')) return '没有听到清晰语音，请靠近麦克风重录。';
    if (lower.includes('none of')) {
      return '没有听到清晰语音，请靠近麦克风重录（录音里没有识别到与文本对应的词）。';
    }
    if (lower.includes('too short')) return '录音太短，请完整朗读当前段落后再评测。';
    if (lower.includes('too long')) return '录音过长，请只朗读当前评分段落后再评测。';
    return text || '评分时出现提示，请检查录音后重试。';
  }

  function releaseWorker() {
    if (pronunciationReleased) return;
    try {
      releasePronunciation();
    } catch {
      // Releasing an already-stopped worker is harmless.
    }
    pronunciationReleased = true;
  }

  function cancelScoring(release = false) {
    if (scoreAbort) {
      const current = scoreAbort;
      scoreAbort = null;
      current.abort();
    }
    scoring = false;
    scoreProgress = null;
    if (release) releaseWorker();
  }

  function resetScore(release = false) {
    cancelScoring(release);
    scoreResult = null;
    scoreError = '';
  }

  function cancelScoringFromButton() {
    resetScore(true);
  }

  async function scoreRecording() {
    if (scoring) return;
    if (!recordedBlob) {
      scoreError = '请先录一段语音，再评测发音。';
      return;
    }
    if (!hasTarget) {
      scoreError = '请先选择要评分的素材段落。';
      return;
    }
    if (!packReady) return;

    stopDemo();
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
    const text = activeTargetText;
    const blockIndex = activeBlockIndex;
    const blob = recordedBlob;
    const request = new AbortController();
    scoreAbort = request;
    scoring = true;
    scoreError = '';
    syncError = '';
    scoreResult = null;
    scoreProgress = { stage: 'loading' };
    pronunciationReleased = false;
    try {
      const result = await scorePronunciation(blob, text, {
        signal: request.signal,
        onProgress: (progress) => {
          if (!request.signal.aborted && scoreAbort === request) {
            scoreProgress = { ...progress };
          }
        }
      });
      if (request.signal.aborted || scoreAbort !== request) return;
      scoreResult = result;
      const pct = totalPercent(result);
      const warnings = (result.warnings ?? []).join(' ');
      if (/no.?speech|太短|too short|没有听/i.test(warnings)) iceCue('english_10');
      else iceCue(pct >= 80 ? 'english_07' : 'english_05');
      if (onScoreResult) {
        try {
          const returned = await onScoreResult({ blockIndex, targetText: text, result });
          if (!destroyed && scoreAbort === request && returned) localAnalysis = returned;
        } catch (error) {
          if (!destroyed) {
            syncError =
              error instanceof Error && error.message
                ? `评分已完成，但同步到 Coach 失败：${error.message}`
                : '评分已完成，但同步到 Coach 失败。';
          }
        }
      }
    } catch (error) {
      if (request.signal.aborted || scoreAbort !== request) return;
      scoreError =
        error instanceof Error && error.message ? error.message : '发音评分失败，请稍后重试。';
      releaseWorker();
    } finally {
      if (scoreAbort === request) {
        scoreAbort = null;
        scoring = false;
        scoreProgress = null;
      }
    }
  }

  function stopDemo() {
    controller?.stop();
    controller = null;
    demoPlaying = false;
    demoPreparing = false;
    demoPaused = false;
    demoIndex = null;
    stopSpeaking();
  }

  export function stopReading() {
    stopDemo();
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  function playDemo(index = 0, single = false) {
    if (recording || starting) {
      demoError = '录音时不能同时播放示范，请先停止录音。';
      return;
    }
    if (scoring) {
      demoError = '评分中，请稍候或先取消评分。';
      return;
    }
    if (!material || blocks.length === 0) {
      demoError = '还没有素材，先选一篇文章或粘贴一段文本。';
      return;
    }
    stopDemo();
    demoError = '';
    iceCue('english_02');
    const currentBlock = blocks[index];
    const list = single ? (currentBlock ? [currentBlock] : []) : blocks;
    if (list.length === 0) {
      demoError = '这一段没有可朗读的文字。';
      return;
    }
    demoIndex = single ? index : 0;
    demoPlaying = true;
    demoPreparing = true;
    preparingText = pendingSummaryText(list.map((block) => block.text));
    demoPaused = false;
    try {
      controller = readAloud(
        list,
        0,
        {
          onStart: () => {
            demoPreparing = false;
          },
          onBlock: (i) => {
            demoIndex = single ? index : i;
          },
          onEnd: () => {
            controller = null;
            demoPlaying = false;
            demoPreparing = false;
            demoPaused = false;
            if (!recording) iceCue('english_03');
          },
          onError: (message) => {
            controller = null;
            demoPlaying = false;
            demoPreparing = false;
            demoPaused = false;
            demoError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
      void maybeShowTtsPackPrompt();
    } catch (error) {
      controller = null;
      demoPlaying = false;
      demoPreparing = false;
      demoPaused = false;
      demoError = error instanceof Error && error.message ? error.message : '朗读失败，请检查语音设置后重试。';
    }
  }

  function playCustomText(text: string, blockIndex: number) {
    if (recording || starting) {
      demoError = '录音时不能同时播放示范，请先停止录音。';
      return;
    }
    if (scoring) {
      demoError = '评分中，请稍候或先取消评分。';
      return;
    }
    if (!text.trim()) {
      demoError = '这句没有可朗读的文字。';
      return;
    }
    stopDemo();
    demoError = '';
    iceCue('english_04');
    demoIndex = blockIndex;
    demoPlaying = true;
    demoPreparing = true;
    preparingText = pendingSummaryText([text]);
    demoPaused = false;
    try {
      controller = readAloud(
        [{ type: 'p' as const, text }],
        0,
        {
          onStart: () => {
            demoPreparing = false;
          },
          onEnd: () => {
            controller = null;
            demoPlaying = false;
            demoPreparing = false;
            demoPaused = false;
          },
          onError: (message) => {
            controller = null;
            demoPlaying = false;
            demoPreparing = false;
            demoPaused = false;
            demoError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
      void maybeShowTtsPackPrompt();
    } catch (error) {
      controller = null;
      demoPlaying = false;
      demoPreparing = false;
      demoPaused = false;
      demoError = error instanceof Error && error.message ? error.message : '朗读失败，请检查语音设置后重试。';
    }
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

  export function readDemo(index = 0, single = false) {
    playDemo(index, single);
  }

  function togglePauseDemo() {
    if (!controller || demoPreparing) return;
    if (demoPaused) {
      controller.resume();
      demoPaused = false;
    } else {
      controller.pause();
      demoPaused = true;
    }
  }

  function stopDemoFromButton() {
    stopDemo();
    demoError = '';
  }

  function releaseStream() {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
    stream = null;
  }

  function cleanupRecording() {
    if (recorder) {
      const current = recorder;
      recorder = null;
      try {
        if (current.state !== 'inactive') current.stop();
      } catch {
        // ignore
      }
    }
    releaseStream();
    quietIce('recording', false);
    chunks = [];
    recording = false;
    starting = false;
  }

  function clearPlayback() {
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
    if (audioUrl) {
      try {
        URL.revokeObjectURL(audioUrl);
      } catch {
        // ignore
      }
    }
    audioUrl = '';
    recordedBlob = null;
  }

  function clearRecording() {
    if (recording || starting || scoring) return;
    resetScore(false);
    clearPlayback();
  }

  export function stopAll() {
    stopReading();
    resetScore(true);
    releaseWorker();
    clearPlayback();
    cleanupRecording();
    stopSpeaking();
  }

  function stopRecording() {
    if (!recorder) {
      recording = false;
      return;
    }
    recording = false;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      cleanupRecording();
    }
  }

  function microphoneError(error: unknown): string {
    const name =
      error && typeof error === 'object' && 'name' in error
        ? String((error as { name?: unknown }).name)
        : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      return '没有麦克风权限，请在浏览器设置中允许录音后重试。';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '没有找到可用的麦克风，请检查设备后重试。';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return '麦克风被其他程序占用，请关闭后重试。';
    }
    return error instanceof Error && error.message
      ? error.message
      : '无法开始录音，请检查麦克风权限后重试。';
  }

  async function startRecording() {
    if (recording || starting || recorder || scoring) return;
    if (!hasTarget) {
      recordError = '请先选择要评分的素材段落，再开始录音。';
      return;
    }
    stopDemo();
    if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (
      !mediaDevices ||
      typeof mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      recordError = '当前环境不支持录音，请使用支持麦克风的浏览器。';
      return;
    }
    starting = true;
    recordError = '';
    try {
      const acquired = await mediaDevices.getUserMedia({ audio: true });
      if (destroyed) {
        for (const track of acquired.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        starting = false;
        return;
      }
      // Starting a fresh recording clears the previous clip, score and result.
      resetScore(false);
      clearPlayback();
      localAnalysis = null;
      syncError = '';
      stream = acquired;
      chunks = [];
      const rec = new MediaRecorder(acquired);
      recorder = rec;
      rec.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      rec.onstop = () => {
        if (stream === acquired) releaseStream();
        if (recorder === rec) recorder = null;
        quietIce('recording', false);
        recording = false;
        starting = false;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        chunks = [];
        if (destroyed) return;
        recordedBlob = blob;
        if (audioUrl) {
          try {
            URL.revokeObjectURL(audioUrl);
          } catch {
            // ignore
          }
        }
        try {
          audioUrl = URL.createObjectURL(blob);
        } catch {
          recordError = '录音回放生成失败，请重试。';
        }
      };
      rec.onerror = () => {
        recordError = '录音失败，请检查麦克风后重试。';
        if (stream === acquired) releaseStream();
        if (recorder === rec) recorder = null;
        quietIce('recording', false);
        recording = false;
      };
      rec.start();
      recording = true;
      quietIce('recording', true);
    } catch (error) {
      releaseStream();
      recorder = null;
      recording = false;
      recordError = microphoneError(error);
    } finally {
      starting = false;
    }
  }

  function splitSentenceList(text: string): string[] {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+|$)/g);
    const parts = (matches ?? [clean]).map((item) => item.trim()).filter(Boolean);
    return parts.length > 0 ? parts : [clean];
  }

  export function playCommand(command: EnglishCoachPlaybackCommand) {
    if (command.action === 'stop' || command.action === 'pause') {
      stopReading();
      return;
    }
    if (command.startBlock === undefined && command.endBlock === undefined) {
      readDemo(0, false);
      return;
    }
    if (command.startBlock === 0 && command.endBlock === undefined && command.sentenceIndex === undefined) {
      readDemo(0, false);
      return;
    }
    const maxBlock = Math.max(0, blocks.length - 1);
    const clamp = (n: number) => Math.max(0, Math.min(maxBlock, Math.round(n)));
    const start = clamp(command.startBlock ?? command.endBlock ?? 0);
    const end = clamp(command.endBlock ?? command.startBlock ?? maxBlock);
    if (start === end && command.sentenceIndex !== undefined) {
      const sentences = splitSentenceList(blocks[start]?.text ?? '');
      const sentence = sentences[command.sentenceIndex];
      if (sentence) {
        playCustomText(sentence, start);
        return;
      }
    }
    playDemo(start, true);
  }

  export function getState() {
    return {
      targetIndex: activeBlockIndex >= 0 ? activeBlockIndex : 0,
      targetText: activeTargetText,
      practiceActive: Boolean(overrideTarget),
      targetTouched,
      playing: demoPlaying,
      paused: demoPaused,
      playBlockIndex: demoIndex ?? 0,
      recording,
      scoring,
      hasScore: Boolean(scoreResult),
      totalScore: scoreResult ? totalPercent(scoreResult) : null,
      analysis,
      hasRecording: Boolean(recordedBlob)
    };
  }

  function handleLegacyToggle(event: Event) {
    legacyOpen = (event.currentTarget as HTMLDetailsElement).open;
  }
</script>

<section class="shadow-workbench" aria-label="跟读与录音回放" data-tour="english-speaking">
  <header class="shadow-head">
    <div>
      <h3>跟读这段</h3>
      <p class="v-hint">先听示范，再录下自己的声音对照；只在本页回放，不保存原始录音。</p>
    </div>
    <div class="shadow-actions">
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled={blocks.length === 0 || demoPlaying || scoring}
        onclick={() => playDemo(0, false)}
      >
        <Icon name="volume" size={15} />读整段
      </button>
      <button type="button" class="btn btn-sm" disabled={!demoPlaying || demoPreparing} onclick={togglePauseDemo}>
        <Icon name={demoPaused ? 'play' : 'pause'} size={14} />{demoPaused ? '继续' : '暂停'}
      </button>
      <button type="button" class="btn btn-sm" disabled={!demoPlaying} onclick={stopDemoFromButton}>
        <Icon name="stop" size={14} />停止
      </button>
    </div>
  </header>

  {#if demoPlaying}
    <p class="v-hint demo-status" role="status">
      {#if demoPreparing}
        <SynthesisWait text={preparingText} />
      {:else}
        {demoPaused ? '示范朗读已暂停' : '正在播放示范朗读…'}
      {/if}
    </p>
  {/if}
  {#if demoError}<p class="alert alert-error" role="alert">{demoError}</p>{/if}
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

  {#if material && blocks.length > 0}
    <div class="passage-list" aria-label="跟读素材">
      {#each blocks as block, index (index)}
        {#if block.text.trim()}
          <div
            class="passage-row"
            class:is-reading={demoPlaying && demoIndex === index}
            class:is-target={!overrideTarget && targetIndex === index}
          >
            <button
              type="button"
              class="passage-select"
              aria-pressed={!overrideTarget && targetIndex === index}
              title="点击设为评分文本"
              onclick={() => selectTarget(index)}
            >
              {#if !overrideTarget && targetIndex === index}
                <span class="target-badge">评分文本</span>
              {/if}
              <span class="passage-text" lang="en">{block.text}</span>
            </button>
            <button
              type="button"
              class="btn btn-sm passage-play"
              disabled={(demoPlaying && demoIndex === index) || scoring}
              aria-label={`朗读第 ${index + 1} 段`}
              onclick={() => {
                selectTarget(index);
                playDemo(index, true);
              }}
            >
              <Icon name="volume" size={14} />读这段
            </button>
          </div>
        {/if}
      {/each}
    </div>
  {:else}
    <p class="work-hint">还没有素材。先选一篇文章或粘贴一段文本，再来跟读。</p>
  {/if}

  {#if overrideTarget}
    <section class="practice-banner" aria-label="弱项再练">
      <div class="practice-main">
        <span class="practice-kicker">弱项再练 · 第 {overrideTarget.blockIndex + 1} 段</span>
        {#if overrideTarget.title}<strong class="practice-title">{overrideTarget.title}</strong>{/if}
        <p class="practice-text" lang="en">{overrideTarget.text}</p>
        {#if overrideTarget.focusWords && overrideTarget.focusWords.length > 0}
          <div class="practice-chips" aria-label="重点词">
            {#each overrideTarget.focusWords as word, index (word + ':' + index)}
              <span class="practice-chip" lang="en">{word}</span>
            {/each}
          </div>
        {/if}
      </div>
      <div class="practice-actions">
        <button
          type="button"
          class="btn btn-sm"
          disabled={demoPlaying || scoring || recording}
          onclick={playPracticeTarget}
        >
          <Icon name="volume" size={14} />听示范
        </button>
        <button type="button" class="btn btn-sm btn-ghost" onclick={clearPracticeTarget}>恢复整段评分</button>
      </div>
    </section>
  {/if}

  <section class="record-box" aria-label="录音与发音评分" data-tour="english-record">
    <div class="record-head">
      <div>
        <h4>录音与发音评分</h4>
        <p class="v-hint">录音只在本页回放，不会上传或保存原始录音；评分只在本机计算。</p>
      </div>
      <div class="record-actions">
        {#if recording}
          <button type="button" class="btn btn-sm btn-danger" onclick={stopRecording}>
            <Icon name="stop" size={14} />停止录音
          </button>
        {:else}
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled={starting || !hasTarget || scoring}
            onclick={() => void startRecording()}
          >
            <Icon name="mic" size={15} />{starting ? '正在打开麦克风…' : '开始录音'}
          </button>
        {/if}
      </div>
    </div>

    {#if hasTarget}
      <p class="target-hint v-hint">
        {#if overrideTarget}
          当前评分文本：弱项练习（第 {overrideTarget.blockIndex + 1} 段）
        {:else}
          当前评分文本：第 {targetIndex + 1} 段
        {/if}
      </p>
    {:else}
      <p class="target-hint v-hint">当前没有可用于评分的段落，请先选择或粘贴素材。</p>
    {/if}

    {#if recording}
      <p class="recording-status" role="status">
        <span class="rec-dot" aria-hidden="true"></span>正在录音… 说一段英文，完成后点「停止录音」。
      </p>
    {/if}
    {#if recordError}<p class="alert alert-error" role="alert">{recordError}</p>{/if}

    {#if !packLoaded}
      <p class="v-hint pack-status" role="status">正在检查发音评分功能包…</p>
    {:else if !packReady}
      <div class="pack-callout">
        <p class="v-hint">安装英语发音评分功能包后可评测发音（约 76 MB）</p>
        <button
          type="button"
          class="btn btn-sm"
          disabled={!onGoSettings}
          onclick={() => onGoSettings?.()}
        >
          <Icon name="settings" size={15} />去设置安装
        </button>
      </div>
    {:else}
      <p class="v-hint pack-status">评分功能包已安装，录音后可在本机评测发音。</p>
    {/if}
    {#if packError}<p class="alert alert-error" role="alert">{packError}</p>{/if}

    {#if scoring}
      <div class="score-progress" role="status">
        <span class="score-spinner" aria-hidden="true"></span>
        <span class="score-progress-label">{progressLabel}</span>
        <button type="button" class="btn btn-sm" onclick={cancelScoringFromButton}>
          <Icon name="stop" size={14} />取消
        </button>
      </div>
    {/if}
    {#if scoreError}<p class="alert alert-error" role="alert">{scoreError}</p>{/if}

    {#if audioUrl || recordedBlob}
      <div class="playback-box">
        {#if audioUrl}
          <span class="v-hint">回放刚才的录音（仅保存在本次页面，不会上传或保存原始录音）</span>
          <audio bind:this={audioEl} controls src={audioUrl} aria-label="录音回放"></audio>
        {/if}
        <div class="playback-actions">
          {#if packReady && recordedBlob}
            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={scoring || !hasTarget || recording || starting}
              onclick={() => void scoreRecording()}
            >
              <Icon name="sparkles" size={15} />评测发音
            </button>
          {/if}
          {#if audioUrl}
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={recording || starting || scoring}
              onclick={clearRecording}
            >清除录音</button>
          {/if}
        </div>
      </div>
    {/if}
  </section>

  {#if scoreResult}
    <section class="score-result" aria-label="发音评分结果">
      <header class="score-head">
        <div>
          <h4>发音评分</h4>
          <p class="v-hint">来自本机评分；分数仅供跟读练习参考。</p>
        </div>
        <div class="score-overall">
          <strong class="score-title">综合评分 {totalScore}</strong>
          <span class="score-max">/ 100</span>
        </div>
      </header>

      {#if warningMessages.length > 0}
        <div class="score-warnings" role="alert">
          <strong>注意</strong>
          <ul>
            {#each warningMessages as warning, index (index)}
              <li>{warning}</li>
            {/each}
          </ul>
          <p class="warning-note">这次评分可能不够可靠，建议重录后再看分数。</p>
        </div>
      {/if}

      {#if metricRows.length > 0}
        <div class="score-metrics" aria-label="各项得分">
          {#each metricRows as metric (metric.key)}
            <span class="score-metric">
              <span class="metric-label">{metric.label}</span>
              <strong class="metric-value">{metric.value}%</strong>
            </span>
          {/each}
        </div>
      {/if}

      {#if resultWords.length > 0}
        <div class="score-words" aria-label="逐词反馈">
          {#each resultWords as word, index (index)}
            {@const tone = word.omitted ? 'low' : probTone(word.prob)}
            {@const phones = word.phones ?? []}
            {#if phones.length > 0}
              <details class="score-word is-expandable tone-{tone}" class:is-omitted={word.omitted}>
                <summary>
                  <span class="word-text" lang="en">{word.text}</span>
                  {#if word.omitted}<span class="omitted-tag">漏读</span>{/if}
                  <span class="word-score">{wordPercent(word.prob)}%</span>
                </summary>
                <div class="phone-list">
                  {#each phones as phone, phoneIndex (phoneIndex)}
                    {@const phoneTone = phone.omitted ? 'low' : probTone(phone.prob)}
                    <span class="phone-item tone-{phoneTone}">
                      <span class="phone-dot" aria-hidden="true"></span>
                      <span class="phone-ipa">{phone.ipa}</span>
                      <span class="phone-prob">{wordPercent(phone.prob)}%</span>
                      {#if phone.omitted}<span class="omitted-tag">漏读</span>{/if}
                    </span>
                  {/each}
                </div>
              </details>
            {:else}
              <span class="score-word tone-{tone}" class:is-omitted={word.omitted}>
                <span class="word-text" lang="en">{word.text}</span>
                {#if word.omitted}<span class="omitted-tag">漏读</span>{/if}
                <span class="word-score">{wordPercent(word.prob)}%</span>
              </span>
            {/if}
          {/each}
        </div>
      {:else}
        <p class="v-hint">这次没有返回逐词反馈，可以重新录音后再试。</p>
      {/if}

      {#if syncError}<p class="alert alert-error" role="alert">{syncError}</p>{/if}

      {#if analysis}
        <div class="analysis-box" aria-label="评分分析">
          <div class="analysis-head">
            <strong>评分分析</strong>
            {#if analysis.summary.deltaTotal !== undefined}
              <span
                class="delta-chip"
                class:is-up={analysis.summary.deltaTotal > 0}
                class:is-down={analysis.summary.deltaTotal < 0}
              >
                较上次 {analysis.summary.deltaTotal > 0 ? '+' : ''}{analysis.summary.deltaTotal} 分
              </span>
            {/if}
          </div>
          <p class="analysis-guidance">{analysis.guidance}</p>
          {#if analysis.summary.improvedWords && analysis.summary.improvedWords.length > 0}
            <p class="analysis-improved">
              已改善：{analysis.summary.improvedWords.join('、')}
            </p>
          {/if}
          <div class="analysis-actions">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={recording || starting || scoring}
              onclick={() => applyPracticeTarget(analysis.practiceTarget)}
            >
              <Icon name="rotate" size={14} />用弱项句再练
            </button>
            {#if overrideTarget}
              <span class="v-hint">已切到弱项句：听示范后点「开始录音」重评，可与本次分数对比。</span>
            {:else}
              <span class="v-hint">会聚焦最薄弱的词或句，录音后再次评分。</span>
            {/if}
          </div>
        </div>
      {/if}

      <p class="v-hint">想再练一遍？可以先听上面的示范朗读，或重新录音后再评测。</p>
    </section>
  {/if}

  <details class="legacy-tools" ontoggle={handleLegacyToggle}>
    <summary>外部口语陪练与口语复盘（原工具）</summary>
    {#if legacyOpen}
      <div class="legacy-body">
        <SpeakingPane />
      </div>
    {/if}
  </details>
</section>

<style>
  .shadow-workbench {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .practice-banner {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
    padding: 11px 13px;
    border: 1px solid color-mix(in srgb, var(--brass) 38%, var(--rule));
    border-radius: 12px;
    background: color-mix(in srgb, var(--brass-wash) 42%, var(--card));
  }

  .practice-main {
    flex: 1 1 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .practice-kicker {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--brass-ink);
  }

  .practice-title {
    font-size: 13px;
    line-height: 1.45;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .practice-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14.5px;
    line-height: 1.65;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .practice-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .practice-chip {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--brass) 30%, var(--rule));
    background: var(--card);
    font-family: var(--font-display);
    font-size: 12px;
    color: var(--brass-ink);
  }

  .practice-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .analysis-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 11px 12px;
    border: 1px solid var(--rule);
    border-radius: 11px;
    background: var(--card);
  }

  .analysis-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .analysis-head strong {
    font-family: var(--font-display);
    font-size: 14px;
    color: var(--ink);
  }

  .delta-chip {
    padding: 1px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .delta-chip.is-up {
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .delta-chip.is-down {
    border-color: color-mix(in srgb, var(--danger) 28%, var(--rule));
    background: var(--danger-wash);
    color: var(--danger);
  }

  .analysis-guidance {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .analysis-improved {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .analysis-actions {
    display: flex;
    align-items: center;
    gap: 6px 10px;
    flex-wrap: wrap;
  }

  .shadow-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .shadow-head h3 {
    margin: 0 0 3px;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .shadow-head p {
    margin: 0;
  }

  .shadow-actions,
  .record-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
  }

  .demo-status {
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

  .passage-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 280px;
    overflow-y: auto;
  }

  .passage-row {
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

  .passage-row.is-reading {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 42%, var(--card));
  }

  .passage-row.is-target {
    border-color: color-mix(in srgb, var(--accent) 36%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 26%, var(--card));
  }

  .passage-select {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .passage-select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
    border-radius: 6px;
  }

  .target-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 99px;
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1.5;
    color: var(--green-800);
    background: var(--green-wash);
  }

  .passage-text {
    margin: 0;
    width: 100%;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.7;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .passage-play {
    flex: none;
  }

  .record-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
  }

  .record-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .record-head h4 {
    margin: 0 0 3px;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
  }

  .record-head p {
    margin: 0;
  }

  .recording-status {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--green-800);
  }

  .rec-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--danger);
    animation: rec-pulse 1.1s ease-in-out infinite;
  }

  @keyframes rec-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.45;
      transform: scale(0.8);
    }
  }

  .playback-box {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .playback-box audio {
    width: 100%;
    max-width: 100%;
  }

  .playback-actions {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    flex-wrap: wrap;
    gap: 7px;
  }

  .target-hint,
  .pack-status {
    margin: 0;
  }

  .pack-callout {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border: 1px dashed color-mix(in srgb, var(--accent) 35%, var(--rule));
    border-radius: 10px;
    background: var(--paper-2);
  }

  .pack-callout p {
    margin: 0;
    flex: 1;
    min-width: 180px;
  }

  .score-progress {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--green-800);
  }

  .score-progress-label {
    flex: 1;
    min-width: 0;
  }

  .score-spinner {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--green-700) 25%, transparent);
    border-top-color: var(--green-700);
    animation: score-spin 0.8s linear infinite;
    flex: none;
  }

  @keyframes score-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .score-result {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
  }

  .score-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .score-head h4 {
    margin: 0 0 3px;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
  }

  .score-head p {
    margin: 0;
  }

  .score-overall {
    display: flex;
    align-items: baseline;
    gap: 4px;
    flex-wrap: wrap;
  }

  .score-title {
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    color: var(--green-800);
    white-space: nowrap;
  }

  .score-max {
    font-size: 12px;
    color: var(--ink-3);
  }

  .score-warnings {
    padding: 9px 11px;
    border: 1px solid color-mix(in srgb, var(--danger) 30%, var(--rule));
    border-radius: 10px;
    background: color-mix(in srgb, var(--danger-wash) 55%, var(--card));
    color: var(--ink);
    font-size: 12.5px;
    line-height: 1.6;
  }

  .score-warnings strong {
    display: block;
    margin-bottom: 2px;
    color: var(--danger);
  }

  .score-warnings ul {
    margin: 0;
    padding-left: 18px;
  }

  .score-warnings .warning-note {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--ink-2);
  }

  .score-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .score-metric {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 12px;
    color: var(--ink-2);
  }

  .score-metric .metric-value {
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .score-words {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px;
  }

  .score-word {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 4px 8px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--paper-2);
    font-size: 12.5px;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
  }

  .score-word .word-text {
    font-family: var(--font-display);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .score-word .word-score {
    font-size: 11px;
    opacity: 0.82;
  }

  .score-word.is-expandable {
    display: block;
    padding: 0;
    min-width: 72px;
  }

  .score-word.is-expandable > summary {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    cursor: pointer;
    list-style: none;
  }

  .score-word.is-expandable > summary::-webkit-details-marker {
    display: none;
  }

  .score-word.is-expandable > summary::before {
    content: '▸';
    font-size: 10px;
    opacity: 0.65;
  }

  .score-word.is-expandable[open] > summary::before {
    content: '▾';
  }

  .score-word.is-expandable > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-radius: 8px;
  }

  .score-word.tone-good {
    border-color: color-mix(in srgb, var(--success) 38%, var(--rule));
    background: var(--success-wash);
    color: var(--success);
  }

  .score-word.tone-mid {
    border-color: color-mix(in srgb, var(--success) 22%, var(--danger) 22%, var(--rule));
    background: color-mix(in srgb, var(--success-wash) 45%, var(--danger-wash));
    color: color-mix(in srgb, var(--success) 40%, var(--danger));
  }

  .score-word.tone-low {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: var(--danger-wash);
    color: var(--danger);
  }

  .score-word.is-omitted {
    border-style: dashed;
  }

  .omitted-tag {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--danger);
    color: var(--card);
    font-size: 10px;
    font-weight: 700;
    line-height: 1.6;
    white-space: nowrap;
  }

  .phone-list {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    padding: 5px 8px 7px;
    border-top: 1px dashed color-mix(in srgb, currentColor 24%, var(--rule));
  }

  .phone-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--card) 72%, transparent);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.6;
  }

  .phone-ipa {
    font-family: var(--font-display);
    color: var(--ink);
  }

  .phone-prob {
    font-size: 10.5px;
    color: var(--ink-3);
  }

  .phone-item.tone-good .phone-dot {
    background: var(--success);
  }

  .phone-item.tone-mid .phone-dot {
    background: color-mix(in srgb, var(--success) 40%, var(--danger));
  }

  .phone-item.tone-low .phone-dot {
    background: var(--danger);
  }

  .phone-item.tone-good .phone-prob {
    color: var(--success);
  }

  .phone-item.tone-mid .phone-prob {
    color: color-mix(in srgb, var(--success) 40%, var(--danger));
  }

  .phone-item.tone-low .phone-prob {
    color: var(--danger);
  }

  .phone-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
  }

  .work-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  .legacy-tools {
    margin-top: 4px;
    border-top: 1px dashed var(--rule);
    padding-top: 10px;
  }

  .legacy-tools summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .legacy-tools summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .legacy-body {
    margin-top: 12px;
  }

  @media (prefers-reduced-motion: reduce) {
    .score-spinner {
      animation: none;
    }
  }

  @media (max-width: 719px) {
    .shadow-actions,
    .record-actions {
      width: 100%;
    }

    .shadow-actions .btn,
    .record-actions .btn {
      flex: 1 1 auto;
    }

    .passage-row {
      flex-direction: column;
      align-items: stretch;
    }

    .passage-play {
      align-self: flex-start;
    }

    .pack-callout p {
      min-width: 0;
    }

    .score-head {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
