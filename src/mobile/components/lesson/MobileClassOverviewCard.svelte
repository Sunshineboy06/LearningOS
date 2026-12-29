<script module lang="ts">
  import type {
    LessonAnchor,
    LessonBoardPhoto,
    LessonTranscriptSegment
  } from './MobileLiveTranscript.svelte';

  export interface LessonOverviewTopic {
    id: string;
    timeMs: number;
    title: string;
    summary?: string;
    segmentId?: string;
  }

  export interface LessonOverviewConfusion {
    id: string;
    timeMs: number;
    text: string;
    segmentId?: string;
    hint?: string;
  }

  export interface LessonOverview {
    title?: string;
    durationMs?: number;
    generatedAt?: number;
    /** true when built locally offline and can be upgraded once AI is reachable */
    pendingSync?: boolean;
    topics: LessonOverviewTopic[];
    confusions: LessonOverviewConfusion[];
    examPoints: string[];
    homework: string[];
    boardGallery: LessonBoardPhoto[];
  }

  export interface LessonEndPayload {
    title?: string;
    segments: LessonTranscriptSegment[];
    photos: LessonBoardPhoto[];
    anchors: LessonAnchor[];
    durationMs: number;
  }

  const EXAM_KEYWORDS = /考点|考试|期末|期中|重点|必考|常考/;
  const HOMEWORK_KEYWORDS = /作业|习题|练习|预习|截止/;

  function shortenText(text: string, max = 24): string {
    const clean = text.trim();
    if (clean.length <= max) return clean;
    return `${clean.slice(0, max)}…`;
  }

  /**
   * 断网或无 AI 回调时的本机整理结果：全部来自真实转写、锚点与板书，不编造内容。
   */
  export function buildLocalLessonOverview(payload: LessonEndPayload): LessonOverview {
    const sortedSegments = [...payload.segments].sort((a, b) => a.timeMs - b.timeMs);
    const segmentById = new Map(payload.segments.map((segment) => [segment.id, segment]));
    const sortedAnchors = [...payload.anchors].sort((a, b) => a.timeMs - b.timeMs);

    const topics: LessonOverviewTopic[] = sortedSegments
      .filter((segment) => segment.text.trim().length > 0)
      .map((segment) => {
        const clean = segment.text.trim();
        return {
          id: `topic-${segment.id}`,
          timeMs: segment.timeMs,
          title: shortenText(clean),
          summary: clean.length > 24 ? clean : undefined,
          segmentId: segment.id
        };
      });

    const confusions: LessonOverviewConfusion[] = [];
    const examPointSet = new Set<string>();
    const homeworkSet = new Set<string>();

    for (const anchor of sortedAnchors) {
      const segment = anchor.segmentId ? segmentById.get(anchor.segmentId) : undefined;
      const text = (anchor.text || segment?.text || '').trim();
      if (anchor.tag === 'confused') {
        confusions.push({
          id: `conf-${anchor.id}`,
          timeMs: anchor.timeMs,
          text: text || '此处标记为没听懂',
          segmentId: anchor.segmentId,
          hint: '可向 Ice 定向拆解这个卡点'
        });
      } else if (anchor.tag === 'important') {
        examPointSet.add(text ? `老师强调：${text}` : '老师强调的重点');
      } else if (anchor.tag === 'revisit') {
        homeworkSet.add(text ? `回头再看：${text}` : '回头再看标记段落');
      }
    }

    for (const segment of sortedSegments) {
      const text = segment.text.trim();
      if (!text) continue;
      if (EXAM_KEYWORDS.test(text)) examPointSet.add(shortenText(text, 48));
      if (HOMEWORK_KEYWORDS.test(text)) homeworkSet.add(shortenText(text, 48));
    }

    return {
      title: payload.title,
      durationMs: payload.durationMs,
      generatedAt: Date.now(),
      pendingSync: true,
      topics,
      confusions: confusions.sort((a, b) => a.timeMs - b.timeMs),
      examPoints: [...examPointSet],
      homework: [...homeworkSet],
      boardGallery: [...payload.photos].sort((a, b) => a.timeMs - b.timeMs)
    };
  }
</script>

<script lang="ts">
  /**
   * 下课即得的「本课知识概览」卡：
   * 核心知识脉络（时间戳跳转）、「没听懂」卡点定向拆解、考点作业提醒与板书画廊。
   */
  import { androidBridge } from '../../bridge';
  import { formatLessonTime } from './MobileLiveTranscript.svelte';

  interface Props {
    overview: LessonOverview;
    pendingSync?: boolean;
    onJumpToTime?: (timeMs: number, segmentId?: string) => void;
    onAskIce?: (confusion: LessonOverviewConfusion) => void;
    onRefreshOverview?: () => void;
    onBack?: () => void;
  }

  let {
    overview,
    pendingSync,
    onJumpToTime,
    onAskIce,
    onRefreshOverview,
    onBack
  }: Props = $props();

  const isPendingSync = $derived(pendingSync ?? overview.pendingSync ?? false);
  const durationText = $derived(formatLessonTime(overview.durationMs ?? 0));
  const hasChecklist = $derived(overview.examPoints.length > 0 || overview.homework.length > 0);

  function jumpTo(timeMs: number, segmentId?: string) {
    androidBridge.haptic('selection');
    onJumpToTime?.(timeMs, segmentId);
  }

  function askIce(confusion: LessonOverviewConfusion) {
    androidBridge.haptic('tap');
    onAskIce?.(confusion);
  }

  function refresh() {
    androidBridge.haptic('tap');
    onRefreshOverview?.();
  }

  function goBack() {
    androidBridge.haptic('tap');
    onBack?.();
  }
</script>

<section class="mlo" aria-label="本课知识概览">
  <header class="mlo-head">
    <div class="mlo-head-top">
      <span class="mlo-eyebrow">下课即得</span>
      <span class="mlo-duration">本课 {durationText}</span>
    </div>
    <h2 class="mlo-title">本课知识概览</h2>
    {#if overview.title}
      <p class="mlo-subtitle">{overview.title}</p>
    {/if}
    {#if isPendingSync}
      <div class="mlo-pending" role="status">
        <span>离线暂存，联网后可补成完整 AI 概览</span>
        {#if onRefreshOverview}
          <button type="button" class="mlo-refresh m-pressable" onclick={refresh}>联网补成</button>
        {/if}
      </div>
    {/if}
  </header>

  <section class="mlo-section" aria-label="核心知识脉络">
    <h3 class="mlo-section-title">核心知识脉络</h3>
    {#if overview.topics.length === 0}
      <p class="mlo-empty">本课暂无转写内容，可回看录音或连电脑补转后再生成。</p>
    {:else}
      <ol class="mlo-topics">
        {#each overview.topics as topic (topic.id)}
          <li>
            <button
              type="button"
              class="mlo-topic m-pressable"
              data-time={topic.timeMs}
              onclick={() => jumpTo(topic.timeMs, topic.segmentId)}
            >
              <span class="mlo-time-chip">{formatLessonTime(topic.timeMs)}</span>
              <span class="mlo-topic-body">
                <span class="mlo-topic-title">{topic.title}</span>
                {#if topic.summary}
                  <span class="mlo-topic-summary">{topic.summary}</span>
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <section class="mlo-section" aria-label="没听懂卡点拆解">
    <h3 class="mlo-section-title">「没听懂」卡点拆解</h3>
    {#if overview.confusions.length === 0}
      <p class="mlo-empty">本课没有标记「没听懂」的卡点。</p>
    {:else}
      <div class="mlo-confusions">
        {#each overview.confusions as item (item.id)}
          <article class="mlo-confusion">
            <div class="mlo-confusion-head">
              <span class="mlo-time-chip">{formatLessonTime(item.timeMs)}</span>
              <span class="mlo-confusion-tag">没听懂</span>
            </div>
            <p class="mlo-confusion-text">{item.text}</p>
            {#if item.hint}
              <p class="mlo-confusion-hint">{item.hint}</p>
            {/if}
            <div class="mlo-confusion-actions">
              {#if item.segmentId}
                <button
                  type="button"
                  class="mlo-ghost-btn m-pressable"
                  data-action="replay-confusion"
                  onclick={() => jumpTo(item.timeMs, item.segmentId)}
                >
                  跳回原句
                </button>
              {/if}
              {#if onAskIce}
                <button
                  type="button"
                  class="mlo-primary-btn m-pressable"
                  data-action="ask-ice"
                  onclick={() => askIce(item)}
                >
                  向 Ice 定向拆解
                </button>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>

  <section class="mlo-section" aria-label="考点与作业提醒">
    <h3 class="mlo-section-title">考点与作业提醒</h3>
    {#if !hasChecklist}
      <p class="mlo-empty">本课暂未识别到明确的考点或作业提醒。</p>
    {:else}
      <div class="mlo-checklists">
        {#if overview.examPoints.length > 0}
          <div class="mlo-checklist" data-kind="exam">
            <div class="mlo-checklist-title">考点 / 重点</div>
            <ul>
              {#each overview.examPoints as point}
                <li>{point}</li>
              {/each}
            </ul>
          </div>
        {/if}
        {#if overview.homework.length > 0}
          <div class="mlo-checklist" data-kind="homework">
            <div class="mlo-checklist-title">作业 / 待办</div>
            <ul>
              {#each overview.homework as task}
                <li>{task}</li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <section class="mlo-section" aria-label="板书画廊">
    <h3 class="mlo-section-title">板书画廊</h3>
    {#if overview.boardGallery.length === 0}
      <p class="mlo-empty">本课暂无板书照片。</p>
    {:else}
      <div class="mlo-gallery">
        {#each overview.boardGallery as photo (photo.id)}
          <button
            type="button"
            class="mlo-gallery-item m-pressable"
            data-photo-id={photo.id}
            aria-label={`板书画廊 ${formatLessonTime(photo.timeMs)}`}
            onclick={() => jumpTo(photo.timeMs)}
          >
            {#if photo.src}
              <img
                class="mlo-gallery-thumb"
                src={photo.src}
                alt={photo.caption ?? '板书照片'}
                loading="lazy"
              />
            {:else}
              <span class="mlo-gallery-thumb is-placeholder" aria-hidden="true">▤</span>
            {/if}
            <span class="mlo-gallery-meta">
              <span class="mlo-time-chip">{formatLessonTime(photo.timeMs)}</span>
              <span class="mlo-gallery-cap">{photo.caption ?? '板书照片'}</span>
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  {#if onBack}
    <footer class="mlo-footer">
      <button type="button" class="mlo-back m-pressable" onclick={goBack}>返回课程</button>
    </footer>
  {/if}
</section>

<style>
  .mlo {
    width: 100%;
    max-width: var(--m-measure-prose);
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
    color: var(--m-ink);
  }

  .mlo-head {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--m-space-4);
    border-radius: var(--m-radius-lg);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .mlo-head-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mlo-eyebrow {
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--m-accent);
  }

  .mlo-duration {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .mlo-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-primary);
  }

  .mlo-subtitle {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .mlo-pending {
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-warning-wash);
    color: var(--m-warning);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mlo-refresh {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: none;
    background: var(--m-warning);
    color: #ffffff;
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlo-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--m-space-4);
    border-radius: var(--m-radius-md);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .mlo-section-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .mlo-empty {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .mlo-topics {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlo-topic {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .mlo-time-chip {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
  }

  .mlo-topic-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .mlo-topic-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .mlo-topic-summary {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .mlo-confusions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlo-confusion {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-danger-wash);
    border: 1px solid color-mix(in srgb, var(--m-danger) 22%, transparent);
  }

  .mlo-confusion-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mlo-confusion-tag {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-danger);
    color: #ffffff;
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mlo-confusion-text {
    margin: 0;
    font-size: var(--m-type-body);
    color: var(--m-ink);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .mlo-confusion-hint {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .mlo-confusion-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 0;
  }

  .mlo-ghost-btn,
  .mlo-primary-btn {
    min-height: 40px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlo-ghost-btn {
    border: 1px solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink-2);
  }

  .mlo-primary-btn {
    border: 1px solid var(--m-primary);
    background: var(--m-primary);
    color: var(--m-primary-fg);
  }

  .mlo-checklists {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlo-checklist {
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
  }

  .mlo-checklist-title {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary);
    margin-bottom: 8px;
  }

  .mlo-checklist ul {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.5;
  }

  .mlo-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 8px;
  }

  .mlo-gallery-item {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .mlo-gallery-thumb {
    width: 100%;
    height: 104px;
    border-radius: 8px;
    object-fit: cover;
    background: var(--m-surface-muted);
  }

  .mlo-gallery-thumb.is-placeholder {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-ink-3);
    font-size: var(--m-type-section);
  }

  .mlo-gallery-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .mlo-gallery-cap {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mlo-footer {
    display: flex;
    justify-content: center;
    padding-bottom: var(--m-space-4);
  }

  .mlo-back {
    min-height: 48px;
    padding: 0 24px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-body);
    font-weight: 600;
    cursor: pointer;
  }
</style>
