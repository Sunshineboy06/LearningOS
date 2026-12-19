<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../../Icon.svelte';
  import SpeakingPane from '../SpeakingPane.svelte';
  import {
    readAloud,
    stopSpeaking,
    type EnglishCoachMaterial,
    type ReadAloudController
  } from '../../../lib';

  interface Props {
    material: EnglishCoachMaterial | null;
  }

  let { material }: Props = $props();

  let blocks = $derived(material?.blocks ?? []);

  let demoPlaying = $state(false);
  let demoPaused = $state(false);
  let demoIndex = $state<number | null>(null);
  let demoError = $state('');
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
  let destroyed = false;

  onDestroy(() => {
    destroyed = true;
    stopDemo();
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

  function stopDemo() {
    controller?.stop();
    controller = null;
    demoPlaying = false;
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
    if (!material || blocks.length === 0) {
      demoError = '还没有素材，先选一篇文章或粘贴一段文本。';
      return;
    }
    stopDemo();
    demoError = '';
    const currentBlock = blocks[index];
    const list = single ? (currentBlock ? [currentBlock] : []) : blocks;
    if (list.length === 0) {
      demoError = '这一段没有可朗读的文字。';
      return;
    }
    demoIndex = single ? index : 0;
    demoPlaying = true;
    demoPaused = false;
    try {
      controller = readAloud(
        list,
        0,
        {
          onBlock: (i) => {
            demoIndex = single ? index : i;
          },
          onEnd: () => {
            controller = null;
            demoPlaying = false;
            demoPaused = false;
          },
          onError: (message) => {
            controller = null;
            demoPlaying = false;
            demoPaused = false;
            demoError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
    } catch (error) {
      controller = null;
      demoPlaying = false;
      demoPaused = false;
      demoError = error instanceof Error && error.message ? error.message : '朗读失败，请检查语音设置后重试。';
    }
  }

  export function readDemo() {
    playDemo(0, false);
  }

  function togglePauseDemo() {
    if (!controller) return;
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
  }

  export function stopAll() {
    stopReading();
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
    if (recording || starting || recorder) return;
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
        recording = false;
        starting = false;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        chunks = [];
        if (destroyed) return;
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
        recording = false;
      };
      rec.start();
      recording = true;
    } catch (error) {
      releaseStream();
      recorder = null;
      recording = false;
      recordError = microphoneError(error);
    } finally {
      starting = false;
    }
  }

  function handleLegacyToggle(event: Event) {
    legacyOpen = (event.currentTarget as HTMLDetailsElement).open;
  }
</script>

<section class="shadow-workbench" aria-label="跟读与录音回放">
  <header class="shadow-head">
    <div>
      <h3>跟读这段</h3>
      <p class="v-hint">先听示范，再录下自己的声音对照；只在本页回放，不保存原始录音。</p>
    </div>
    <div class="shadow-actions">
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled={blocks.length === 0 || demoPlaying}
        onclick={() => playDemo(0, false)}
      >
        <Icon name="volume" size={15} />读整段
      </button>
      <button type="button" class="btn btn-sm" disabled={!demoPlaying} onclick={togglePauseDemo}>
        <Icon name={demoPaused ? 'play' : 'pause'} size={14} />{demoPaused ? '继续' : '暂停'}
      </button>
      <button type="button" class="btn btn-sm" disabled={!demoPlaying} onclick={stopDemoFromButton}>
        <Icon name="stop" size={14} />停止
      </button>
    </div>
  </header>

  {#if demoPlaying}
    <p class="v-hint demo-status" role="status">{demoPaused ? '示范朗读已暂停' : '正在播放示范朗读…'}</p>
  {/if}
  {#if demoError}<p class="alert alert-error" role="alert">{demoError}</p>{/if}

  {#if material && blocks.length > 0}
    <div class="passage-list" aria-label="跟读素材">
      {#each blocks as block, index (index)}
        {#if block.text.trim()}
          <div class="passage-row" class:is-reading={demoPlaying && demoIndex === index}>
            <p class="passage-text" lang="en">{block.text}</p>
            <button
              type="button"
              class="btn btn-sm passage-play"
              disabled={demoPlaying && demoIndex === index}
              aria-label={`朗读第 ${index + 1} 段`}
              onclick={() => playDemo(index, true)}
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

  <section class="record-box" aria-label="录音与回放">
    <div class="record-head">
      <div>
        <h4>录音回放</h4>
        <p class="v-hint">当前仅录音回放，发音评分将在评分包接入后提供。</p>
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
            disabled={starting}
            onclick={() => void startRecording()}
          >
            <Icon name="mic" size={15} />{starting ? '正在打开麦克风…' : '开始录音'}
          </button>
        {/if}
      </div>
    </div>

    {#if recording}
      <p class="recording-status" role="status">
        <span class="rec-dot" aria-hidden="true"></span>正在录音… 说一段英文，完成后点「停止录音」。
      </p>
    {/if}
    {#if recordError}<p class="alert alert-error" role="alert">{recordError}</p>{/if}

    {#if audioUrl}
      <div class="playback-box">
        <span class="v-hint">回放刚才的录音（仅保存在本次页面，不会上传或保存原始录音）</span>
        <audio bind:this={audioEl} controls src={audioUrl} aria-label="录音回放"></audio>
        <div class="playback-actions">
          <button type="button" class="btn btn-sm btn-ghost" onclick={clearPlayback}>清除录音</button>
        </div>
      </div>
    {/if}
  </section>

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

  .passage-text {
    margin: 0;
    flex: 1;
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
    justify-content: flex-start;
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
  }
</style>
