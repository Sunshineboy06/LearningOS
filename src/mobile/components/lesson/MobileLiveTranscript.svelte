<script module lang="ts">
  export type LessonMarkTag = 'confused' | 'important' | 'revisit';

  export interface LessonMarkTagDef {
    tag: LessonMarkTag;
    label: string;
    hint: string;
  }

  export const LESSON_MARK_TAGS: readonly LessonMarkTagDef[] = [
    { tag: 'confused', label: '没听懂', hint: '不懂的卡点，下课后定向拆解' },
    { tag: 'important', label: '老师强调', hint: '老师反复强调的重点或考点' },
    { tag: 'revisit', label: '回头看', hint: '课后再回看这一段' }
  ];

  export const LESSON_MARK_LABELS: Record<LessonMarkTag, string> = {
    confused: '没听懂',
    important: '老师强调',
    revisit: '回头看'
  };

  export interface LessonTranscriptSegment {
    id: string;
    timeMs: number;
    text: string;
    durationMs?: number;
    tier?: string;
  }

  export interface LessonBoardPhoto {
    id: string;
    timeMs: number;
    src?: string;
    caption?: string;
  }

  export interface LessonAnchor {
    id: string;
    timeMs: number;
    tag: LessonMarkTag;
    text?: string;
    segmentId?: string;
  }

  export function formatLessonTime(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  }
</script>

<script lang="ts">
  /**
   * 课堂实时滚动转写流：
   * - 最新一句柔光渐显，向上回看自动锁滚并浮现「回最新」胶囊；
   * - 板书照片以缩略图卡嵌入时间线；
   * - 轻点任意段落打标高亮（没听懂 / 老师强调 / 回头看）。
   */
  import { untrack } from 'svelte';
  import { androidBridge } from '../../bridge';
  import { prefersReducedMotion } from '../../theme/motion';
  import Icon from '../../../components/Icon.svelte';

  interface Props {
    segments?: LessonTranscriptSegment[];
    photos?: LessonBoardPhoto[];
    anchors?: LessonAnchor[];
    compact?: boolean;
    recording?: boolean;
    emptyHint?: string;
    focusSegmentId?: string | null;
    onTagSegment?: (segment: LessonTranscriptSegment, tag: LessonMarkTag | null) => void;
    onOpenPhoto?: (photo: LessonBoardPhoto) => void;
    onAnchorRemove?: (anchorId: string) => void;
    onAskIceAnchor?: (anchor: LessonAnchor) => void;
  }

  let {
    segments = [],
    photos = [],
    anchors = [],
    compact = false,
    recording = false,
    emptyHint,
    focusSegmentId = null,
    onTagSegment,
    onOpenPhoto,
    onAnchorRemove,
    onAskIceAnchor
  }: Props = $props();

  interface SegmentTimelineItem {
    kind: 'segment';
    key: string;
    timeMs: number;
    segment: LessonTranscriptSegment;
  }

  interface PhotoTimelineItem {
    kind: 'photo';
    key: string;
    timeMs: number;
    photo: LessonBoardPhoto;
  }

  interface AnchorTimelineItem {
    kind: 'anchor';
    key: string;
    timeMs: number;
    anchor: LessonAnchor;
  }

  type TimelineItem = SegmentTimelineItem | PhotoTimelineItem | AnchorTimelineItem;

  let listEl: HTMLDivElement | null = $state(null);
  let locked = $state(false);
  let openPickerId = $state<string | null>(null);
  let renderedItemCount = 0;

  const latestSegmentId = $derived(segments.length > 0 ? segments[segments.length - 1].id : null);

  const markBySegment = $derived.by(() => {
    const map = new Map<string, LessonAnchor>();
    for (const anchor of anchors) {
      if (anchor.segmentId) map.set(anchor.segmentId, anchor);
    }
    return map;
  });

  const timeline = $derived.by<TimelineItem[]>(() => {
    const segmentIds = new Set(segments.map((segment) => segment.id));
    const raw: Array<{ item: TimelineItem; seq: number; timeMs: number }> = [];
    let seq = 0;
    for (const segment of segments) {
      raw.push({
        item: { kind: 'segment', key: `seg-${segment.id}`, timeMs: segment.timeMs, segment },
        seq: seq++,
        timeMs: segment.timeMs
      });
    }
    for (const photo of photos) {
      raw.push({
        item: { kind: 'photo', key: `photo-${photo.id}`, timeMs: photo.timeMs, photo },
        seq: seq++,
        timeMs: photo.timeMs
      });
    }
    for (const anchor of anchors) {
      if (anchor.segmentId && segmentIds.has(anchor.segmentId)) continue;
      raw.push({
        item: { kind: 'anchor', key: `anchor-${anchor.id}`, timeMs: anchor.timeMs, anchor },
        seq: seq++,
        timeMs: anchor.timeMs
      });
    }
    raw.sort((a, b) => a.timeMs - b.timeMs || a.seq - b.seq);
    return raw.map((entry) => entry.item);
  });

  $effect(() => {
    const count = timeline.length;
    if (!listEl) return;
    if (count !== renderedItemCount) {
      renderedItemCount = count;
      if (!untrack(() => locked)) {
        listEl.scrollTop = listEl.scrollHeight;
      }
    }
  });

  $effect(() => {
    if (!focusSegmentId || !listEl) return;
    const target = Array.from(listEl.querySelectorAll<HTMLElement>('[data-segment-id]')).find(
      (node) => node.dataset.segmentId === focusSegmentId
    );
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    }
  });

  const resolvedEmptyHint = $derived(
    emptyHint ?? (recording ? '正在聆听课堂内容，转写会实时滚现在这里…' : '还没有转写内容')
  );

  function handleScroll() {
    if (!listEl) return;
    const distance = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    const nextLocked = distance > 48;
    if (nextLocked !== locked) locked = nextLocked;
  }

  function jumpToLatest() {
    locked = false;
    androidBridge.haptic('tap');
    if (!listEl) return;
    if (typeof listEl.scrollTo === 'function' && !prefersReducedMotion()) {
      try {
        listEl.scrollTo({ top: listEl.scrollHeight, behavior: 'smooth' });
        return;
      } catch {
        // fall through to direct scrollTop
      }
    }
    listEl.scrollTop = listEl.scrollHeight;
  }

  function togglePicker(segmentId: string) {
    openPickerId = openPickerId === segmentId ? null : segmentId;
    androidBridge.haptic('press');
  }

  function pickTag(segment: LessonTranscriptSegment, tag: LessonMarkTag) {
    const current = markBySegment.get(segment.id);
    const next = current?.tag === tag ? null : tag;
    androidBridge.haptic('toggle');
    openPickerId = null;
    onTagSegment?.(segment, next);
  }

  function removeAnchor(anchor: LessonAnchor) {
    androidBridge.haptic('toggle');
    onAnchorRemove?.(anchor.id);
  }
</script>

<div class="mlt-wrap">
  <div
    class="mlt"
    class:is-compact={compact}
    bind:this={listEl}
    role="log"
    aria-live="polite"
    aria-label="课堂实时转写"
    onscroll={handleScroll}
  >
    {#if timeline.length === 0}
      <div class="mlt-empty">
        <span class="mlt-empty-dot" class:is-live={recording} aria-hidden="true"></span>
        <span>{resolvedEmptyHint}</span>
      </div>
    {:else}
      {#each timeline as item (item.key)}
        {#if item.kind === 'segment'}
          {@const mark = markBySegment.get(item.segment.id)}
          {@const isLatest = item.segment.id === latestSegmentId}
          <article
            class="mlt-seg"
            class:is-latest={isLatest}
            class:is-marked={Boolean(mark)}
            data-segment-id={item.segment.id}
            data-mark={mark?.tag}
          >
            <button
              type="button"
              class="mlt-seg-btn m-pressable"
              aria-expanded={openPickerId === item.segment.id}
              onclick={() => togglePicker(item.segment.id)}
            >
              <span class="mlt-seg-head">
                <span class="mlt-time">{formatLessonTime(item.segment.timeMs)}</span>
                {#if isLatest && recording}
                  <span class="mlt-live-tag">最新</span>
                {/if}
                {#if mark}
                  <span class="mlt-mark-pill" data-mark={mark.tag}>
                    {LESSON_MARK_LABELS[mark.tag]}
                  </span>
                {/if}
              </span>
              <span class="mlt-text">{item.segment.text}</span>
            </button>

            {#if openPickerId === item.segment.id}
              <div class="mlt-picker" role="group" aria-label="为这段内容打标">
                {#each LESSON_MARK_TAGS as tagDef (tagDef.tag)}
                  <button
                    type="button"
                    class="mlt-tag-btn m-pressable"
                    class:is-active={mark?.tag === tagDef.tag}
                    data-tag={tagDef.tag}
                    onclick={() => pickTag(item.segment, tagDef.tag)}
                  >
                    {tagDef.label}
                  </button>
                {/each}
              </div>
            {/if}
          </article>
        {:else if item.kind === 'photo'}
          <figure class="mlt-photo" data-photo-id={item.photo.id}>
            <button
              type="button"
              class="mlt-photo-card m-pressable"
              aria-label={`板书照片 ${formatLessonTime(item.photo.timeMs)}`}
              onclick={() => onOpenPhoto?.(item.photo)}
            >
              {#if item.photo.src}
                <img
                  class="mlt-photo-thumb"
                  src={item.photo.src}
                  alt={item.photo.caption ?? '板书照片'}
                  loading="lazy"
                />
              {:else}
                <span class="mlt-photo-thumb is-placeholder" aria-hidden="true">▤</span>
              {/if}
              <span class="mlt-photo-meta">
                <span class="mlt-time">{formatLessonTime(item.photo.timeMs)}</span>
                <span class="mlt-photo-cap">{item.photo.caption ?? '板书照片'}</span>
              </span>
            </button>
          </figure>
        {:else}
          <div class="mlt-anchor-item" data-anchor-id={item.anchor.id}>
            <span class="mlt-mark-pill" data-mark={item.anchor.tag}>
              {LESSON_MARK_LABELS[item.anchor.tag]}
            </span>
            <span class="mlt-time">{formatLessonTime(item.anchor.timeMs)}</span>
            {#if item.anchor.text}
              <span class="mlt-anchor-text">{item.anchor.text}</span>
            {/if}
            <div class="mlt-anchor-actions">
              {#if onAskIceAnchor}
                <button
                  type="button"
                  class="mlt-anchor-ice m-pressable"
                  data-ask-ice-anchor={item.anchor.id}
                  aria-label="向 Ice 提问这个标记"
                  onclick={() => onAskIceAnchor(item.anchor)}
                >
                  <Icon name="sparkles" size={13} />
                  问 Ice
                </button>
              {/if}
              {#if onAnchorRemove}
                <button
                  type="button"
                  class="mlt-anchor-remove m-pressable"
                  aria-label="移除标记"
                  onclick={() => removeAnchor(item.anchor)}
                >
                  ✕
                </button>
              {/if}
            </div>
          </div>
        {/if}
      {/each}
    {/if}
  </div>

  {#if locked}
    <button type="button" class="mlt-latest-pill m-pressable" onclick={jumpToLatest}>
      ↓ 回最新
    </button>
  {/if}
</div>

<style>
  .mlt-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .mlt {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--m-space-2) var(--m-margin) var(--m-space-6);
  }

  .mlt.is-compact {
    gap: 8px;
    padding: var(--m-space-2) var(--m-space-2) var(--m-space-4);
  }

  .mlt-empty {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: var(--m-space-8) var(--m-space-4);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    text-align: center;
  }

  .mlt-empty-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--m-ink-3);
  }

  .mlt-empty-dot.is-live {
    background: var(--m-danger);
    animation: mlt-pulse 1.4s ease-in-out infinite;
  }

  .mlt-seg {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlt-seg-btn {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    color: var(--m-ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
    box-shadow: none;
    transition:
      border-color 180ms ease,
      background-color 180ms ease;
  }

  .mlt-seg-btn:active {
    background: var(--m-surface);
  }

  .mlt.is-compact .mlt-seg-btn {
    padding: 8px 12px;
    border-radius: 12px;
  }

  .mlt-seg-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .mlt-time {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .mlt-text {
    font-size: var(--m-type-body);
    line-height: 1.55;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mlt.is-compact .mlt-text {
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .mlt-live-tag {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-accent);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mlt-mark-pill {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.5;
  }

  .mlt-mark-pill[data-mark='confused'] {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .mlt-mark-pill[data-mark='important'] {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mlt-mark-pill[data-mark='revisit'] {
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .mlt-seg.is-marked[data-mark='confused'] .mlt-seg-btn {
    border-color: color-mix(in srgb, var(--m-danger) 35%, var(--m-rule-soft));
  }

  .mlt-seg.is-marked[data-mark='important'] .mlt-seg-btn {
    border-color: color-mix(in srgb, var(--m-warning) 35%, var(--m-rule-soft));
  }

  .mlt-seg.is-marked[data-mark='revisit'] .mlt-seg-btn {
    border-color: var(--m-accent-soft);
  }

  .mlt-seg.is-latest .mlt-seg-btn {
    border-color: var(--m-accent-soft);
    animation: mlt-glow 1100ms var(--m-ease-gentle) both;
  }

  .mlt-picker {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding: 8px 0 0;
    animation: mlt-picker-in 160ms var(--m-ease-snappy) both;
  }

  .mlt-tag-btn {
    min-height: 44px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlt-tag-btn.is-active {
    background: var(--m-primary);
    border-color: var(--m-primary);
    color: var(--m-primary-fg);
  }

  .mlt-photo {
    margin: 0;
  }

  .mlt-photo-card {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    padding: 8px 16px 8px 8px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    color: var(--m-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    box-shadow: none;
  }

  .mlt-photo-thumb {
    width: 76px;
    height: 56px;
    border-radius: 10px;
    object-fit: cover;
    background: var(--m-surface-muted);
    flex-shrink: 0;
  }

  .mlt-photo-thumb.is-placeholder {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-ink-3);
    font-size: var(--m-type-title);
  }

  .mlt-photo-meta {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .mlt-photo-cap {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mlt-anchor-item {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 16px;
    background: var(--m-veil-strong);
    border: 1px solid var(--m-air-border);
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .mlt-anchor-text {
    flex: 1 0 100%;
    padding: 0 0 8px;
    font-size: var(--m-type-body);
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mlt-anchor-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .mlt-anchor-ice {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--m-accent-soft);
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlt-anchor-remove {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: var(--m-surface-muted);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    cursor: pointer;
    flex-shrink: 0;
  }

  .mlt-latest-pill {
    position: absolute;
    right: 16px;
    bottom: 16px;
    z-index: 2;
    min-height: 44px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: none;
    background: var(--m-primary);
    color: var(--m-primary-fg);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 6px 16px rgba(19, 57, 106, 0.24);
    animation: mlt-pill-in 180ms var(--m-ease-bouncy) both;
  }

  @keyframes mlt-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.45;
      transform: scale(0.82);
    }
  }

  @keyframes mlt-glow {
    0% {
      opacity: 0;
      transform: translateY(6px);
      box-shadow: 0 0 0 4px var(--m-accent-soft);
    }
    100% {
      opacity: 1;
      transform: translateY(0);
      box-shadow: var(--m-card-shadow);
    }
  }

  @keyframes mlt-picker-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes mlt-pill-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.94);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .mlt-empty-dot.is-live,
    .mlt-seg.is-latest .mlt-seg-btn,
    .mlt-picker,
    .mlt-latest-pill {
      animation: none;
    }
  }
</style>
