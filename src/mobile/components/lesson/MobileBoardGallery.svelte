<script lang="ts">
  /**
   * 板书画廊接线组件（Stage 3 Z3）：
   * - 挂载时启动系统分享接收器（原生 getPendingSharedFilesJson / acknowledgeSharedFile 与
   *   `lo:shared-files` 事件），并把分享的 PDF/图片导入当前课堂或本地书架；
   * - 拍照回执 `captureResult` / `handleCaptureResult()` 立即把原生 localUrl 作为低内存预览加入画廊，
   *   同时在后台把原图异步回传电脑伴侣（离线自动入队，联网/伴侣恢复后补传）。
   * 仅做逻辑接线，不引入额外视觉主题或动效曲线。
   */
  import { onMount } from 'svelte';
  import { androidBridge, type CapturedPhotoResult } from '../../bridge';
  import {
    getSharedImportHandler,
    type BoardPhotoCaptureInput,
    type SharedImportSummary
  } from '../../bridge/sharedImportHandler';
  import {
    formatLessonTime,
    type LessonBoardPhoto
  } from './MobileLiveTranscript.svelte';

  interface Props {
    photos?: LessonBoardPhoto[];
    lessonId?: string;
    spaceId?: string;
    sessionId?: string;
    captureResult?: CapturedPhotoResult | null;
    onPhotoAdded?: (photo: LessonBoardPhoto) => void;
    onPhotosChange?: (photos: LessonBoardPhoto[]) => void;
    onOpenPhoto?: (photo: LessonBoardPhoto) => void;
    onSharedImport?: (summary: SharedImportSummary) => void;
  }

  let {
    photos = $bindable([]),
    lessonId,
    spaceId,
    sessionId,
    captureResult = null,
    onPhotoAdded,
    onPhotosChange,
    onOpenPhoto,
    onSharedImport
  }: Props = $props();

  const handler = getSharedImportHandler();
  let pendingUploads = $state(0);
  let lastCaptureRef: CapturedPhotoResult | null = null;

  function refreshPendingCount() {
    pendingUploads = handler.getPendingBoardUploads().length;
  }

  export function handleCaptureResult(
    result: CapturedPhotoResult | BoardPhotoCaptureInput | null | undefined
  ): LessonBoardPhoto | null {
    if (!result) return null;
    if ('ok' in result && result.ok === false) return null;
    const input: BoardPhotoCaptureInput = {
      localUrl: result.localUrl,
      filePath: result.filePath,
      bytes: result.bytes,
      id: 'id' in result && typeof result.id === 'string' ? result.id : undefined,
      name: 'name' in result && typeof result.name === 'string' ? result.name : undefined,
      mimeType: 'mimeType' in result && typeof result.mimeType === 'string' ? result.mimeType : undefined,
      timeMs: 'timeMs' in result && typeof result.timeMs === 'number' ? result.timeMs : undefined,
      caption: 'caption' in result && typeof result.caption === 'string' ? result.caption : undefined,
      sessionId:
        'sessionId' in result && typeof result.sessionId === 'string'
          ? result.sessionId
          : sessionId
    };
    const { photo, upload } = handler.handleBoardPhotoCapture(input, {
      lessonId,
      spaceId,
      sessionId,
      photoIndex: photos.length + 1
    });
    const nextPhoto: LessonBoardPhoto = {
      id: photo.id,
      timeMs: photo.timeMs,
      ...(photo.src ? { src: photo.src } : {}),
      caption: photo.caption
    };
    photos = [...photos, nextPhoto];
    refreshPendingCount();
    onPhotoAdded?.(nextPhoto);
    onPhotosChange?.(photos);
    void upload.then(() => {
      refreshPendingCount();
    });
    return nextPhoto;
  }

  onMount(() => {
    refreshPendingCount();
    const stop = handler.startReceiver({
      getContext: () => ({
        lessonId,
        spaceId,
        sessionId,
        photoIndex: photos.length + 1
      }),
      onSharedImport: (summary) => onSharedImport?.(summary),
      onBoardUpload: () => refreshPendingCount()
    });
    refreshPendingCount();
    return () => {
      stop();
    };
  });

  $effect(() => {
    const result = captureResult;
    if (!result || result === lastCaptureRef) return;
    if ('ok' in result && result.ok === false) return;
    lastCaptureRef = result;
    handleCaptureResult(result);
  });

  function openPhoto(photo: LessonBoardPhoto) {
    androidBridge.haptic('selection');
    onOpenPhoto?.(photo);
  }
</script>

<section class="mbg" aria-label="板书画廊">
  <header class="mbg-head">
    <h3 class="mbg-title">板书画廊</h3>
    <span class="mbg-count">{photos.length} 张</span>
    {#if pendingUploads > 0}
      <span class="mbg-pending" role="status">待回传电脑 {pendingUploads}</span>
    {/if}
  </header>

  {#if photos.length === 0}
    <p class="mbg-empty">本课暂无板书照片，拍完会自动出现在这里。</p>
  {:else}
    <div class="mbg-grid">
      {#each photos as photo (photo.id)}
        <button
          type="button"
          class="mbg-item m-pressable"
          data-photo-id={photo.id}
          aria-label={`板书照片 ${photo.caption ?? formatLessonTime(photo.timeMs)}`}
          onclick={() => openPhoto(photo)}
        >
          {#if photo.src}
            <img
              class="mbg-thumb"
              src={photo.src}
              alt={photo.caption ?? '板书照片'}
              loading="lazy"
              decoding="async"
            />
          {:else}
            <span class="mbg-thumb is-placeholder" aria-hidden="true">?</span>
          {/if}
          <span class="mbg-meta">
            <span class="mbg-time">{formatLessonTime(photo.timeMs)}</span>
            <span class="mbg-cap">{photo.caption ?? '板书照片'}</span>
          </span>
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .mbg {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    color: var(--m-ink);
  }

  .mbg-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .mbg-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .mbg-count,
  .mbg-pending {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mbg-pending {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mbg-empty {
    margin: 0;
    padding: var(--m-space-4);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    text-align: center;
  }

  .mbg-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
  }

  .mbg-item {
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

  .mbg-thumb {
    width: 100%;
    height: 104px;
    border-radius: 8px;
    object-fit: cover;
    background: var(--m-surface-muted);
  }

  .mbg-thumb.is-placeholder {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-ink-3);
    font-size: var(--m-type-section);
  }

  .mbg-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .mbg-time {
    flex-shrink: 0;
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .mbg-cap {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
