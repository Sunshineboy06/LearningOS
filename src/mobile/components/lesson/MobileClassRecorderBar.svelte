<script module lang="ts">
  export type LessonTranscriptChannel = 'companion' | 'local' | 'recorder-only';

  export interface LessonTranscriptChannelDef {
    id: LessonTranscriptChannel;
    label: string;
    hint: string;
  }

  export const LESSON_TRANSCRIPT_CHANNELS: readonly LessonTranscriptChannelDef[] = [
    { id: 'companion', label: '电脑远端', hint: '由电脑伴侣本地 SenseVoice 代转，0 外部账号' },
    { id: 'local', label: '本地引擎', hint: '用手机里的离线转写包实时转写，不联网也能出字' },
    { id: 'recorder-only', label: '仅存录音', hint: '不转写，只录 Opus 轻音频，回宿舍连电脑再补转文字' }
  ];

  export function nextLessonChannel(current: LessonTranscriptChannel): LessonTranscriptChannel {
    const index = LESSON_TRANSCRIPT_CHANNELS.findIndex((item) => item.id === current);
    const nextIndex = index < 0 ? 0 : (index + 1) % LESSON_TRANSCRIPT_CHANNELS.length;
    return LESSON_TRANSCRIPT_CHANNELS[nextIndex].id;
  }
</script>

<script lang="ts">
  /**
   * 课堂录音控制栏：
   * - 折叠/单栏：暂停/继续录音 + 计时器 + 一键拍照 + 3 枚速记锚点；
   * - 平板右栏面板：只保留录音主键、三态处理方式（电脑远端/本地引擎/仅存录音）、拍照快捷键与下课。
   */
  import { androidBridge } from '../../bridge';
  import Icon, { type IconName } from '../../../components/Icon.svelte';
  import {
    LESSON_MARK_TAGS,
    formatLessonTime,
    type LessonMarkTag
  } from './MobileLiveTranscript.svelte';

  interface Props {
    variant?: 'dock' | 'panel';
    status?: 'recording' | 'paused' | 'ended';
    elapsedMs?: number;
    channel?: LessonTranscriptChannel;
    anchorCounts?: Partial<Record<LessonMarkTag, number>>;
    busy?: boolean;
    ending?: boolean;
    onTogglePause?: () => void;
    onCapturePhoto?: () => void;
    onAnchor?: (tag: LessonMarkTag) => void;
    onChannelChange?: (channel: LessonTranscriptChannel) => void;
    onEndClass?: () => void;
  }

  let {
    variant = 'dock',
    status = 'recording',
    elapsedMs = 0,
    channel = $bindable('companion' as LessonTranscriptChannel),
    anchorCounts = {},
    busy = false,
    ending = false,
    onTogglePause,
    onCapturePhoto,
    onAnchor,
    onChannelChange,
    onEndClass
  }: Props = $props();

  const ANCHOR_ICONS: Record<LessonMarkTag, IconName> = {
    confused: 'question',
    important: 'sparkles',
    revisit: 'review'
  };

  let confirmEnd = $state(false);
  let confirmTimer: ReturnType<typeof setTimeout> | null = null;

  const isRecording = $derived(status === 'recording');
  const isPaused = $derived(status === 'paused');
  const channelDef = $derived(
    LESSON_TRANSCRIPT_CHANNELS.find((item) => item.id === channel) ?? LESSON_TRANSCRIPT_CHANNELS[0]
  );

  $effect(() => {
    return () => {
      if (confirmTimer) {
        clearTimeout(confirmTimer);
        confirmTimer = null;
      }
    };
  });

  function clearConfirm() {
    if (confirmTimer) {
      clearTimeout(confirmTimer);
      confirmTimer = null;
    }
    confirmEnd = false;
  }

  function togglePause() {
    if (status === 'ended' || busy) return;
    clearConfirm();
    androidBridge.haptic('toggle');
    onTogglePause?.();
  }

  function capturePhoto() {
    if (status === 'ended' || busy) return;
    clearConfirm();
    androidBridge.haptic('tap');
    onCapturePhoto?.();
  }

  function tapAnchor(tag: LessonMarkTag) {
    if (status === 'ended') return;
    clearConfirm();
    androidBridge.haptic('toggle');
    onAnchor?.(tag);
  }

  function cycleChannel() {
    if (status === 'ended') return;
    clearConfirm();
    const next = nextLessonChannel(channel);
    androidBridge.haptic('selection');
    channel = next;
    onChannelChange?.(next);
  }

  function tapEnd() {
    if (status === 'ended' || busy || ending) return;
    if (!confirmEnd) {
      if (confirmTimer) clearTimeout(confirmTimer);
      confirmEnd = true;
      androidBridge.haptic('press');
      confirmTimer = setTimeout(() => {
        confirmEnd = false;
        confirmTimer = null;
      }, 3200);
      return;
    }
    clearConfirm();
    androidBridge.haptic('tap');
    onEndClass?.();
  }
</script>

<section
  class="mcr"
  class:is-paused={isPaused}
  class:is-panel={variant === 'panel'}
  aria-label="课堂录音控制栏"
>
  <div class="mcr-status-row">
    <div class="mcr-live" data-status={status}>
      <span class="mcr-pulse-dot" aria-hidden="true"></span>
      <span class="mcr-timer">{formatLessonTime(elapsedMs)}</span>
      <span class="mcr-state-label">{ending ? '整理中…' : isRecording ? '录音中' : isPaused ? '已暂停' : '已下课'}</span>
    </div>

    <button
      type="button"
      class="mcr-channel m-pressable"
      data-action="cycle-channel"
      aria-label={`转写处理方式：${channelDef.label}，点击切换`}
      title={channelDef.hint}
      onclick={cycleChannel}
    >
      <span class="mcr-channel-icon" aria-hidden="true"><Icon name="convert" size={14} /></span>
      <span class="mcr-channel-k">转写</span>
      <span class="mcr-channel-v">{channelDef.label}</span>
    </button>
  </div>

  {#if variant !== 'panel'}
    <div class="mcr-anchors" role="group" aria-label="速记锚点">
      {#each LESSON_MARK_TAGS as item (item.tag)}
        <button
          type="button"
          class="mcr-anchor m-pressable"
          data-anchor={item.tag}
          title={item.hint}
          onclick={() => tapAnchor(item.tag)}
        >
          <span class="mcr-anchor-icon" aria-hidden="true">
            <Icon name={ANCHOR_ICONS[item.tag]} size={15} />
          </span>
          <span class="mcr-anchor-label">{item.label}</span>
          {#if (anchorCounts?.[item.tag] ?? 0) > 0}
            <span class="mcr-anchor-count">{anchorCounts?.[item.tag]}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  <div class="mcr-actions">
    <button
      type="button"
      class="mcr-btn mcr-pause m-pressable"
      data-action="toggle-pause"
      aria-pressed={isPaused}
      disabled={busy}
      onclick={togglePause}
    >
      <span class="mcr-btn-glyph" aria-hidden="true">
        <Icon name={isPaused ? 'play' : 'pause'} size={15} />
      </span>
      <span class="mcr-btn-label">{isPaused ? '继续录音' : '暂停录音'}</span>
    </button>

    <button
      type="button"
      class="mcr-btn mcr-photo m-pressable"
      data-action="capture-photo"
      aria-label={variant === 'panel' ? '拍照' : undefined}
      title={variant === 'panel' ? '拍照' : undefined}
      disabled={busy}
      onclick={capturePhoto}
    >
      <span class="mcr-btn-glyph" aria-hidden="true"><Icon name="image" size={16} /></span>
      {#if variant !== 'panel'}
        <span class="mcr-btn-label">一键拍照</span>
      {/if}
    </button>

    <button
      type="button"
      class="mcr-btn mcr-end m-pressable"
      class:is-confirm={confirmEnd}
      data-action="end-class"
      disabled={busy}
      onclick={tapEnd}
    >
      <span class="mcr-btn-glyph" aria-hidden="true"><Icon name="stop" size={14} /></span>
      <span class="mcr-btn-label">{confirmEnd ? '确认下课' : '下课'}</span>
    </button>
  </div>
</section>

<style>
  .mcr {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px var(--m-margin) calc(8px + var(--m-safe-bottom));
    background: var(--m-veil-strong);
    border-top: 1px solid var(--m-air-border);
    box-shadow: none;
  }

  .mcr-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mcr-live {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 8px 12px;
    border-radius: var(--m-radius-pill);
    background: var(--m-veil);
    border: 1px solid var(--m-air-border);
    box-shadow: none;
  }

  .mcr-pulse-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--m-ink-3);
    flex-shrink: 0;
  }

  .mcr-live[data-status='recording'] .mcr-pulse-dot {
    background: var(--m-danger);
    box-shadow: 0 0 0 4px var(--m-danger-wash);
    animation: mcr-pulse 1.3s ease-in-out infinite;
  }

  .mcr-live[data-status='paused'] .mcr-pulse-dot {
    background: var(--m-warning);
    box-shadow: 0 0 0 4px var(--m-warning-wash);
  }

  .mcr-timer {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    font-variant-numeric: tabular-nums;
  }

  .mcr-state-label {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
  }

  .mcr-channel {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-veil);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    cursor: pointer;
    flex-shrink: 0;
    box-shadow: none;
  }

  .mcr-channel-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--m-surface);
    color: var(--m-accent);
    box-shadow: inset 0 0 0 1px var(--m-rule-soft);
  }

  .mcr-channel-k {
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
  }

  .mcr-channel-v {
    font-weight: 600;
    color: var(--m-primary);
  }

  .mcr-anchors {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .mcr-anchor {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-veil);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
    box-shadow: none;
    transition:
      border-color 180ms ease,
      background-color 180ms ease,
      color 180ms ease;
  }

  .mcr-anchor:active {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
  }

  .mcr-anchor-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: var(--m-accent-wash);
    color: var(--m-accent);
    flex-shrink: 0;
  }

  .mcr-anchor[data-anchor='confused'] .mcr-anchor-icon {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .mcr-anchor[data-anchor='important'] .mcr-anchor-icon {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mcr-anchor-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mcr-anchor-count {
    min-width: 18px;
    height: 18px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-primary);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .mcr-actions {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 8px;
  }

  .mcr-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-veil);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    box-shadow: none;
    transition:
      transform var(--m-dur-snappy) var(--m-ease-snappy),
      background-color 180ms ease,
      border-color 180ms ease;
  }

  .mcr-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .mcr-btn-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    flex-shrink: 0;
  }

  .mcr-pause {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .mcr-photo {
    position: relative;
    overflow: hidden;
    background: var(--m-sky-hero);
    border-color: transparent;
    color: #ffffff;
    box-shadow: var(--m-sky-hero-shadow);
  }

  .mcr-end {
    background: var(--m-veil);
    color: var(--m-ink-2);
  }

  .mcr-end.is-confirm {
    background: var(--m-danger-wash);
    border-color: color-mix(in srgb, var(--m-danger) 45%, var(--m-rule));
    color: var(--m-danger);
    animation: mcr-confirm-in 260ms var(--m-ease-bouncy) both;
  }

  .mcr.is-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border: 1px solid var(--m-air-border);
    border-radius: 16px;
    background: var(--m-veil-strong);
  }

  .mcr.is-panel .mcr-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mcr.is-panel .mcr-live {
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .mcr.is-panel .mcr-state-label {
    display: inline;
    color: var(--m-ink-2);
  }

  .mcr.is-panel .mcr-channel {
    min-height: 36px;
    padding: 0 12px 0 8px;
    gap: 8px;
  }

  .mcr.is-panel .mcr-channel-icon {
    width: 22px;
    height: 22px;
  }

  .mcr.is-panel .mcr-channel-k {
    display: none;
  }

  .mcr.is-panel .mcr-actions {
    grid-template-columns: minmax(0, 1fr) 44px auto;
    gap: 8px;
  }

  .mcr.is-panel .mcr-btn {
    min-height: 44px;
    gap: 8px;
    padding: 0 8px;
  }

  .mcr.is-panel .mcr-pause {
    background: var(--m-primary);
    border-color: transparent;
    color: var(--m-primary-fg);
  }

  .mcr.is-panel .mcr-photo {
    width: 44px;
    padding: 0;
    gap: 0;
    background: var(--m-sky-hero);
    border-color: transparent;
    color: #ffffff;
    box-shadow: none;
  }

  .mcr.is-panel .mcr-end {
    padding: 0 12px;
    border-color: transparent;
    background: transparent;
    color: var(--m-ink-3);
  }

  .mcr.is-panel .mcr-end.is-confirm {
    border-color: color-mix(in srgb, var(--m-danger) 45%, var(--m-rule));
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  @media (min-width: 600px) {
    .mcr {
      display: grid;
      grid-template-columns: 176px minmax(0, 1fr);
      align-items: center;
      column-gap: 16px;
      padding-block: 12px calc(12px + var(--m-safe-bottom));
    }
    .mcr-status-row {
      grid-row: span 2;
      flex-direction: column;
      align-items: stretch;
    }
    .mcr-live, .mcr-channel { justify-content: center; min-height: 44px; }
    .mcr-anchor, .mcr-btn { min-height: 44px; }
  }

  @media (min-width: 840px) and (min-aspect-ratio: 23/20) {
    .mcr {
      grid-template-columns: auto minmax(0, 1.15fr) minmax(0, 1fr);
      gap: 8px;
      padding-block: 8px calc(8px + var(--m-safe-bottom));
    }
    .mcr-status-row {
      grid-row: auto;
      flex-direction: row;
      align-items: center;
      justify-content: flex-start;
    }
    .mcr-live {
      min-height: 0;
      padding: 0;
      border: 0;
      background: transparent;
    }
    .mcr-state-label,
    .mcr-channel-k {
      display: none;
    }
    .mcr-channel {
      min-height: 40px;
      padding: 0 12px 0 8px;
      gap: 4px;
    }
    .mcr-channel-icon {
      width: 22px;
      height: 22px;
    }
    .mcr-anchor,
    .mcr-btn {
      min-height: 44px;
      padding: 0 8px;
    }
    .mcr-anchor-icon {
      width: 22px;
      height: 22px;
    }
    .mcr-photo {
      box-shadow: none;
    }
  }

  @keyframes mcr-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.4;
      transform: scale(0.78);
    }
  }

  @keyframes mcr-confirm-in {
    0% {
      transform: scale(0.94);
    }
    60% {
      transform: scale(1.03);
    }
    100% {
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .mcr-live[data-status='recording'] .mcr-pulse-dot,
    .mcr-end.is-confirm {
      animation: none;
    }
  }
</style>
