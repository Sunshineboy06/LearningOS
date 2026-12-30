<script lang="ts">
  /**
   * 课堂录音回放器：支持单段与分段自动续播（录音按 8 秒左右切段，回看时连续播放）。
   */
  import { onDestroy } from 'svelte';
  import { tick } from 'svelte';
  import type { ClassAssetFile } from '../../bridge';
  import Icon from '../../../components/Icon.svelte';
  import { formatLessonTime } from './MobileLiveTranscript.svelte';

  interface Props {
    parts: ClassAssetFile[];
  }

  let { parts }: Props = $props();

  let audioEl: HTMLAudioElement | null = $state(null);
  let index = $state(0);
  let playing = $state(false);
  let currentTime = $state(0);
  let duration = $state(0);
  let error = $state('');

  const safeIndex = $derived(Math.min(index, Math.max(0, parts.length - 1)));
  const currentUrl = $derived(parts[safeIndex]?.url ?? '');
  const knownTotalMs = $derived(
    parts.length > 0 && parts.every((part) => (part.durationMs ?? 0) > 0)
      ? parts.reduce((sum, part) => sum + (part.durationMs ?? 0), 0)
      : 0
  );
  // Ogg/Opus 在 WebView 里 duration 可能非有限，退回原生扫描出的分段时长。
  const effectiveDuration = $derived(
    duration > 0 ? duration : (parts[safeIndex]?.durationMs ?? 0) / 1000
  );

  $effect(() => {
    if (index !== safeIndex) index = safeIndex;
  });

  $effect(() => {
    if (!currentUrl) {
      playing = false;
      currentTime = 0;
      duration = 0;
    }
  });

  onDestroy(() => {
    try {
      audioEl?.pause();
    } catch {
      // ignore teardown errors
    }
  });

  async function togglePlay() {
    const el = audioEl;
    if (!el || !currentUrl) return;
    if (playing) {
      try {
        el.pause();
      } catch {
        // ignore pause errors
      }
      playing = false;
      return;
    }
    error = '';
    try {
      await el.play();
      playing = true;
    } catch {
      error = '录音无法播放，请确认文件仍然存在';
      playing = false;
    }
  }

  function handleTimeUpdate() {
    if (!audioEl) return;
    currentTime = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) duration = audioEl.duration;
  }

  function handleDurationChange() {
    if (!audioEl) return;
    duration = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
  }

  function handleLoadedMetadata() {
    if (!audioEl) return;
    duration = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
    currentTime = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
  }

  function handleSeek(event: Event) {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    if (!Number.isFinite(value)) return;
    currentTime = value;
    if (audioEl) {
      try {
        audioEl.currentTime = value;
      } catch {
        // ignore seek errors before metadata is ready
      }
    }
  }

  async function handleEnded() {
    if (safeIndex + 1 < parts.length) {
      index = safeIndex + 1;
      currentTime = 0;
      duration = 0;
      await tick();
      try {
        await audioEl?.play();
        playing = true;
      } catch {
        playing = false;
        error = '录音无法继续播放，请确认文件仍然存在';
      }
      return;
    }
    playing = false;
    currentTime = 0;
  }

  function handleError() {
    playing = false;
    error = error || '录音无法播放，请确认文件仍然存在';
  }
</script>

<div class="lap" data-audio-player data-parts={parts.length}>
  <button
    type="button"
    class="lap-btn m-pressable"
    data-action="toggle-audio"
    aria-label={playing ? '暂停录音' : '播放录音'}
    disabled={!currentUrl}
    onclick={togglePlay}
  >
    <Icon name={playing ? 'pause' : 'play'} size={17} />
  </button>
  <div class="lap-main">
    <input
      class="lap-range"
      type="range"
      min="0"
      max={effectiveDuration > 0 ? effectiveDuration : 0}
      step="0.1"
      value={currentTime}
      aria-label="录音播放进度"
      oninput={handleSeek}
    />
    <div class="lap-meta">
      <span class="lap-time">{formatLessonTime(currentTime * 1000)}</span>
      <span class="lap-time">{formatLessonTime(effectiveDuration * 1000)}</span>
      {#if parts.length > 1}
        <span class="lap-parts">
          第 {safeIndex + 1}/{parts.length} 段 · 自动连播{knownTotalMs > 0
            ? ` · 共 ${formatLessonTime(knownTotalMs)}`
            : ''}
        </span>
      {:else}
        <span class="lap-parts">课堂录音</span>
      {/if}
    </div>
    {#if error}
      <p class="lap-error" role="status">{error}</p>
    {/if}
  </div>
  <audio
    bind:this={audioEl}
    src={currentUrl}
    preload="metadata"
    ontimeupdate={handleTimeUpdate}
    onloadedmetadata={handleLoadedMetadata}
    ondurationchange={handleDurationChange}
    onended={handleEnded}
    onerror={handleError}
  ></audio>
</div>

<style>
  .lap {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
  }

  .lap-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 50%;
    background: var(--m-primary);
    color: var(--m-primary-fg);
    cursor: pointer;
  }

  .lap-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .lap-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .lap-range {
    width: 100%;
    height: 20px;
    margin: 0;
    accent-color: var(--m-accent);
  }

  .lap-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .lap-time {
    font-family: var(--m-font-mono);
    font-variant-numeric: tabular-nums;
  }

  .lap-parts {
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lap-error {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-danger);
  }

  audio {
    display: none;
  }
</style>
