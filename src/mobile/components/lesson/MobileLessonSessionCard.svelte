<script lang="ts">
  /**
   * 课堂记录回看卡：一节课录下的语音、板书照片、转写文字与标记集中在这里查看。
   */
  import Icon from '../../../components/Icon.svelte';
  import LessonAudioPlayer from './LessonAudioPlayer.svelte';
  import {
    LESSON_MARK_LABELS,
    formatLessonTime,
    type LessonAnchor,
    type LessonBoardPhoto
  } from './MobileLiveTranscript.svelte';
  import type { LessonSessionView } from './lessonSessionView';

  interface Props {
    session: LessonSessionView;
    expanded?: boolean;
    onToggle?: () => void;
  }

  let { session, expanded = false, onToggle }: Props = $props();

  let previewPhoto = $state<LessonBoardPhoto | null>(null);

  const markBySegment = $derived.by(() => {
    const map = new Map<string, LessonAnchor>();
    for (const anchor of session.anchors) {
      if (anchor.segmentId) map.set(anchor.segmentId, anchor);
    }
    return map;
  });
  const looseAnchors = $derived(
    session.anchors.filter((anchor) => !anchor.segmentId || !session.segments.some((seg) => seg.id === anchor.segmentId))
  );

  function formatStartedAt(ms: number): string {
    if (!ms) return '';
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
  }
</script>

<article class="mls" class:is-expanded={expanded} data-session-id={session.sessionId}>
  <button
    type="button"
    class="mls-head m-pressable"
    aria-expanded={expanded}
    data-action="toggle-session"
    onclick={() => onToggle?.()}
  >
    <span class="mls-head-main">
      <span class="mls-title">{session.title}</span>
      <span class="mls-meta">
        {formatStartedAt(session.startedAt)}
        {#if session.durationMs > 0} · {formatLessonTime(session.durationMs)}{/if}
      </span>
      <span class="mls-badges">
        {#if session.recordings.length > 0}
          <span class="mls-badge" data-badge="audio"><Icon name="mic" size={12} /> 录音</span>
        {/if}
        {#if session.photos.length > 0}
          <span class="mls-badge" data-badge="photos"><Icon name="image" size={12} /> 板书 {session.photos.length}</span>
        {/if}
        {#if session.segments.length > 0}
          <span class="mls-badge" data-badge="transcript">转写 {session.segments.length} 段</span>
        {/if}
      </span>
    </span>
    <span class="mls-arrow" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
  </button>

  {#if expanded}
    <div class="mls-body">
      {#if session.recordings.length > 0}
        <LessonAudioPlayer parts={session.recordings} />
      {:else}
        <p class="mls-empty">这节课暂无录音文件。</p>
      {/if}

      {#if session.photos.length > 0}
        <div class="mls-photos" data-session-photos>
          {#each session.photos as photo, index (photo.id)}
            <button
              type="button"
              class="mls-photo m-pressable"
              data-photo-index={index}
              aria-label={`查看板书 ${photo.caption ?? index + 1}`}
              onclick={() => {
                if (photo.src) previewPhoto = photo;
              }}
            >
              {#if photo.src}
                <img src={photo.src} alt={photo.caption ?? `板书 ${index + 1}`} loading="lazy" />
              {:else}
                <span class="mls-photo-placeholder" aria-hidden="true">▤</span>
              {/if}
              <span class="mls-photo-cap">{photo.caption ?? `板书 ${index + 1}`}</span>
            </button>
          {/each}
        </div>
      {:else}
        <p class="mls-empty">这节课还没有板书照片。</p>
      {/if}

      {#if session.segments.length > 0}
        <div class="mls-transcript" data-session-transcript>
          <strong class="mls-section-title">转写文字</strong>
          {#each session.segments as segment (segment.id)}
            {@const mark = markBySegment.get(segment.id)}
            <div class="mls-seg" data-segment-id={segment.id}>
              <span class="mls-seg-time">{formatLessonTime(segment.timeMs)}</span>
              <span class="mls-seg-text">{segment.text}</span>
              {#if mark}
                <span class="mls-mark" data-mark={mark.tag}>{LESSON_MARK_LABELS[mark.tag]}</span>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="mls-empty" data-session-no-transcript>
          这节课还没有转写文字。录音保存在本机，联网或连接电脑伴侣后可补转。
        </p>
      {/if}

      {#if looseAnchors.length > 0}
        <div class="mls-marks">
          {#each looseAnchors as anchor (anchor.id)}
            <div class="mls-mark-row">
              <span class="mls-mark" data-mark={anchor.tag}>{LESSON_MARK_LABELS[anchor.tag]}</span>
              <span class="mls-seg-time">{formatLessonTime(anchor.timeMs)}</span>
              {#if anchor.text}<span class="mls-seg-text">{anchor.text}</span>{/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if previewPhoto?.src}
    <div
      class="mls-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="板书大图"
      tabindex="-1"
    >
      <button
        type="button"
        class="mls-viewer-backdrop"
        aria-label="关闭板书大图"
        onclick={() => (previewPhoto = null)}
      ></button>
      <img src={previewPhoto.src} alt={previewPhoto.caption ?? '板书照片'} />
      <button
        type="button"
        class="mls-viewer-close m-pressable"
        data-action="close-photo"
        aria-label="关闭板书大图"
        onclick={() => (previewPhoto = null)}
      >
        ✕
      </button>
    </div>
  {/if}
</article>

<style>
  .mls {
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    overflow: hidden;
  }

  .mls-head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 12px;
    border: none;
    background: transparent;
    color: var(--m-ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
  }

  .mls-head-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .mls-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mls-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .mls-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .mls-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mls-arrow {
    display: inline-flex;
    color: var(--m-ink-3);
    transition: transform 160ms ease;
  }

  .mls.is-expanded .mls-arrow {
    transform: rotate(180deg);
  }

  .mls-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 12px 12px;
  }

  .mls-empty {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.55;
  }

  .mls-photos {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 4px;
    -webkit-overflow-scrolling: touch;
  }

  .mls-photo {
    flex: none;
    width: 112px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .mls-photo img,
  .mls-photo-placeholder {
    width: 112px;
    height: 78px;
    border-radius: 10px;
    object-fit: cover;
    background: var(--m-surface-muted);
    display: block;
  }

  .mls-photo-placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--m-ink-3);
  }

  .mls-photo-cap {
    font-size: var(--m-type-meta);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mls-transcript {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 240px;
    overflow-y: auto;
    padding: 8px;
    border-radius: 12px;
    background: var(--m-surface);
  }

  .mls-section-title {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .mls-seg,
  .mls-mark-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .mls-seg-time {
    flex-shrink: 0;
    font-family: var(--m-font-mono);
    color: var(--m-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .mls-seg-text {
    flex: 1;
    min-width: 0;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mls-mark {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.5;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .mls-mark[data-mark='confused'] {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .mls-mark[data-mark='important'] {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mls-marks {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mls-viewer {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(8, 14, 24, 0.94);
  }

  .mls-viewer-backdrop {
    position: absolute;
    inset: 0;
    border: none;
    background: transparent;
    cursor: pointer;
  }

  .mls-viewer img {
    position: relative;
    z-index: 1;
    max-width: 100%;
    max-height: 100%;
    border-radius: 12px;
    object-fit: contain;
  }

  .mls-viewer-close {
    position: absolute;
    z-index: 2;
    top: calc(16px + var(--m-safe-top));
    right: 16px;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.92);
    color: #111827;
    font-size: var(--m-type-title);
    cursor: pointer;
  }
</style>
