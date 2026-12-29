<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { voiceProofreadEnabled } from './dictation';
  import { quietIce } from '../iceVoiceEvents';
  import { VOICE_SHORTCUT_ARIA, VOICE_SHORTCUT_LABEL } from './voiceShortcut';

  interface Props {
    /** Called with the recognized plain text; the parent inserts it into its input. */
    onText: (text: string) => void;
    disabled?: boolean;
    language?: 'zh' | 'en' | 'auto';
    /** Extra class for the round button (e.g. to match `.icon-btn` sizing). */
    class?: string;
    title?: string;
  }

  let {
    onText,
    disabled = false,
    language = 'zh',
    class: className = '',
    title = '语音转文字（本机转写）'
  }: Props = $props();

  const TARGET_RATE = 16000;
  const MAX_RECORD_MS = 60_000;

  type VoicePhase = 'idle' | 'recording' | 'transcribing';
  let phase = $state<VoicePhase>('idle');
  let elapsedMs = $state(0);
  let notice = $state('');
  let noticeKind = $state<'info' | 'error' | 'install'>('info');
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let tickTimer: ReturnType<typeof setInterval> | undefined;
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let sinkNode: GainNode | null = null;
  let chunks: Float32Array[] = [];
  let recordStartedAt = 0;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;
  let transcribeAbort: AbortController | null = null;

  function clearNoticeTimer() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = undefined;
    }
  }

  function showNotice(text: string, kind: 'info' | 'error' | 'install' = 'info', autoHideMs = 0) {
    clearNoticeTimer();
    notice = text;
    noticeKind = kind;
    if (autoHideMs > 0) {
      noticeTimer = setTimeout(() => {
        notice = '';
        noticeTimer = undefined;
      }, autoHideMs);
    }
  }

  function hideNotice() {
    clearNoticeTimer();
    notice = '';
  }

  function formatElapsed(ms: number): string {
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
    if (fromRate === toRate) return input;
    const ratio = fromRate / toRate;
    if (ratio > 1) {
      // Average a short window of source samples per output sample. Point sampling 48 kHz
      // down to 16 kHz folds microphone hiss into the speech band and hurts recognition.
      const length = Math.max(1, Math.floor(input.length / ratio));
      const out = new Float32Array(length);
      const half = ratio / 2;
      for (let i = 0; i < length; i++) {
        const center = (i + 0.5) * ratio;
        const lo = Math.max(0, Math.round(center - half));
        const hi = Math.min(input.length, Math.max(lo + 1, Math.round(center + half)));
        let sum = 0;
        for (let j = lo; j < hi; j++) sum += input[j] ?? 0;
        out[i] = sum / (hi - lo);
      }
      return out;
    }
    const length = Math.max(1, Math.round(input.length / ratio));
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[idx] ?? 0;
      const b = input[idx + 1] ?? a;
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  function warmSpeech() {
    void import('../lib')
      .then(({ warmLocalSpeech }) => warmLocalSpeech())
      .catch(() => {});
  }

  function encodeWav(samples: Float32Array, sampleRate: number): Blob {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeAscii = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function stopTickers() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = undefined;
    }
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = undefined;
    }
  }

  async function releaseRecorder() {
    stopTickers();
    quietIce('recording', false);
    try {
      processorNode?.disconnect();
      sourceNode?.disconnect();
      sinkNode?.disconnect();
    } catch {
      // Already disconnected.
    }
    processorNode = null;
    sourceNode = null;
    sinkNode = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (audioCtx) {
      const ctx = audioCtx;
      audioCtx = null;
      await ctx.close().catch(() => {});
    }
  }

  async function checkPack(): Promise<boolean> {
    const { listLocalModels } = await import('../lib');
    const models = await listLocalModels();
    const installed = models.some(
      (model) => (model.pack === 'asr-base' || model.pack === 'asr-small') && model.state === 'installed'
    );
    if (!installed) {
      showNotice('语音转文字需要先安装本地语音转写功能包。', 'install');
      return false;
    }
    return true;
  }

  async function startRecording() {
    if (disabled || phase !== 'idle') return;
    hideNotice();
    try {
      if (!(await checkPack())) return;
    } catch {
      showNotice('无法读取本地功能包状态，请稍后再试。', 'error', 5000);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      showNotice('当前环境不支持录音，请在桌面版或新版浏览器中使用。', 'error', 5000);
      return;
    }
    // Start loading the ASR model while the microphone opens and the user is speaking.
    warmSpeech();

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      sourceNode = audioCtx.createMediaStreamSource(stream);
      processorNode = audioCtx.createScriptProcessor(2048, 1, 1);
      sinkNode = audioCtx.createGain();
      sinkNode.gain.value = 0;
      chunks = [];
      processorNode.onaudioprocess = (event) => {
        if (phase !== 'recording') return;
        const input = event.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(input));
      };
      sourceNode.connect(processorNode);
      processorNode.connect(sinkNode);
      sinkNode.connect(audioCtx.destination);
      recordStartedAt = performance.now();
      elapsedMs = 0;
      phase = 'recording';
      quietIce('recording', true);
      showNotice('正在录音，点击麦克风结束并转写。', 'info');
      tickTimer = setInterval(() => {
        elapsedMs = performance.now() - recordStartedAt;
      }, 200);
      maxTimer = setTimeout(() => void stopAndTranscribe(), MAX_RECORD_MS);
    } catch (error) {
      await releaseRecorder();
      phase = 'idle';
      const name = (error as { name?: string } | null)?.name;
      showNotice(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? '没有麦克风权限，请在系统设置中允许麦克风访问。'
          : '无法打开麦克风，请检查设备是否可用。',
        'error',
        6000
      );
    }
  }

  async function stopAndTranscribe() {
    if (phase !== 'recording') return;
    const durationMs = Math.max(0, performance.now() - recordStartedAt);
    phase = 'transcribing';
    elapsedMs = durationMs;
    const sampleRate = audioCtx?.sampleRate ?? TARGET_RATE;
    await releaseRecorder();

    if (durationMs < 250 || chunks.length === 0) {
      chunks = [];
      phase = 'idle';
      showNotice('录音太短了，请按住说完整一句。', 'info', 3500);
      return;
    }

    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const merged = new Float32Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    chunks = [];
    let peak = 0;
    for (let i = 0; i < merged.length; i += 64) {
      const value = Math.abs(merged[i] ?? 0);
      if (value > peak) peak = value;
    }
    if (peak < 0.002) {
      phase = 'idle';
      showNotice('没有录到声音，请靠近麦克风再试一次。', 'info', 4000);
      return;
    }

    const samples = resample(merged, sampleRate, TARGET_RATE);
    const wav = encodeWav(samples, TARGET_RATE);
    const controller = new AbortController();
    transcribeAbort = controller;
    showNotice('正在本机转写…', 'info');
    let useProofread = false;
    try {
      const { transcribeAudioBlob, aiConfigured } = await import('../lib');
      useProofread = voiceProofreadEnabled() && aiConfigured();
      if (useProofread) showNotice('正在本机转写并 AI 校对…', 'info');
      const text = await transcribeAudioBlob(wav, { language, signal: controller.signal, proofread: useProofread });
      if (transcribeAbort !== controller) return;
      try {
        localStorage.setItem('lo.voice.used', '1');
      } catch {
        // Storage unavailable: the next click still warms the model while recording.
      }
      onText(text);
      showNotice(`已转写${useProofread ? '并校对' : ''}：${text.length > 26 ? text.slice(0, 26) + '…' : text}`, 'info', 2600);
    } catch (error) {
      if (controller.signal.aborted) {
        showNotice('已取消转写。', 'info', 2200);
      } else {
        showNotice(error instanceof Error ? error.message : '转写失败，请再试一次。', 'error', 6000);
      }
    } finally {
      if (transcribeAbort === controller) transcribeAbort = null;
      phase = 'idle';
    }
  }

  function handleClick() {
    if (disabled) return;
    if (phase === 'recording') {
      void stopAndTranscribe();
    } else if (phase === 'transcribing') {
      transcribeAbort?.abort();
    } else {
      void startRecording();
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && phase === 'recording') {
      event.preventDefault();
      event.stopPropagation();
      void stopAndTranscribe();
    }
  }

  onMount(() => {
    try {
      if (localStorage.getItem('lo.voice.used') === '1') warmSpeech();
    } catch {
      // Storage unavailable: warm when the microphone is next clicked instead.
    }
  });

  onDestroy(() => {
    void releaseRecorder();
    transcribeAbort?.abort();
    clearNoticeTimer();
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<span class="voice-wrap">
  <button
    type="button"
    class="voice-btn {className}"
    class:is-recording={phase === 'recording'}
    class:is-busy={phase === 'transcribing'}
    aria-label={phase === 'recording'
      ? '停止录音并转写'
      : phase === 'transcribing'
        ? '取消转写'
        : '语音转文字'}
    aria-pressed={phase === 'recording'}
    aria-keyshortcuts={VOICE_SHORTCUT_ARIA}
    data-voice-mic
    title={phase === 'recording'
      ? `点击结束录音并转写（${VOICE_SHORTCUT_LABEL}）`
      : phase === 'transcribing'
        ? '正在本机转写，点击取消'
        : `${title} · ${VOICE_SHORTCUT_LABEL}`}
    {disabled}
    onclick={handleClick}
  >
    {#if phase === 'transcribing'}
      <span class="voice-spin" aria-hidden="true"></span>
    {:else}
      <Icon name="mic" size={16} />
    {/if}
    {#if phase === 'recording'}
      <span class="voice-elapsed" aria-hidden="true">{formatElapsed(elapsedMs)}</span>
    {/if}
  </button>

  {#if notice}
    <span class="voice-notice is-{noticeKind}" role="status">
      <span>{notice}</span>
      {#if noticeKind === 'install'}
        <a class="voice-link" href="#/settings?tab=local" onclick={hideNotice}>去安装</a>
      {:else}
        <button type="button" class="voice-close" aria-label="关闭提示" onclick={hideNotice}>×</button>
      {/if}
    </span>
  {/if}
</span>

<style>
  .voice-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .voice-btn {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-2);
    cursor: pointer;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      transform 0.18s ease;
  }

  .voice-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .voice-btn:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .voice-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .voice-btn.is-recording {
    background: color-mix(in srgb, var(--danger, #c0392b) 14%, transparent);
    color: var(--danger, #c0392b);
  }

  .voice-btn.is-recording::before {
    content: '';
    position: absolute;
    inset: 2px;
    border-radius: 50%;
    border: 2px solid currentColor;
    opacity: 0.55;
    animation: voice-pulse 1.2s ease-in-out infinite;
  }

  .voice-btn.is-busy {
    color: var(--green-700);
  }

  .voice-elapsed {
    position: absolute;
    top: -16px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 10px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--danger, #c0392b);
    white-space: nowrap;
    pointer-events: none;
  }

  .voice-spin {
    width: 14px;
    height: 14px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: voice-spin 0.7s linear infinite;
  }

  .voice-notice {
    position: absolute;
    right: 0;
    bottom: calc(100% + 8px);
    z-index: 80;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: max-content;
    max-width: min(260px, 72vw);
    padding: 7px 9px 7px 11px;
    border-radius: 11px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--card) 97%, transparent);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    box-shadow: var(--shadow-card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.5;
    white-space: normal;
    text-align: left;
  }

  .voice-notice.is-error {
    color: var(--danger, #b42318);
    border-color: color-mix(in srgb, var(--danger, #b42318) 35%, var(--rule));
  }

  .voice-notice.is-install {
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
  }

  .voice-link {
    flex: none;
    color: var(--green-700);
    font-weight: 650;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .voice-close {
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    color: var(--ink-3);
    font-size: 14px;
    line-height: 1;
  }

  .voice-close:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  @keyframes voice-pulse {
    0%, 100% { opacity: 0.25; transform: scale(0.92); }
    50% { opacity: 0.7; transform: scale(1.04); }
  }

  @keyframes voice-spin {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .voice-btn.is-recording::before { animation: none; }
    .voice-spin { animation-duration: 1.4s; }
    .voice-btn { transition: none; }
  }
</style>
