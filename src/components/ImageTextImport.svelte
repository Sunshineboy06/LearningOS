<script lang="ts">
  import { onDestroy } from 'svelte';
  import { AiError, recognizeImageText } from '../lib';
  import Icon from './Icon.svelte';

  interface Props {
    label?: string;
    busyLabel?: string;
    successLabel?: string;
    title?: string;
    /** Short scene hint sent with the image, e.g. "手写的英语译文". */
    hint?: string;
    disabled?: boolean;
    primary?: boolean;
    onText: (text: string, info: { fileName: string }) => void | boolean | Promise<void | boolean>;
    onBusyChange?: (busy: boolean) => void;
    onError?: (message: string) => void;
  }

  let {
    label = '上传图片识字',
    busyLabel = '识别中…',
    successLabel = '已识别并填入',
    title,
    hint,
    disabled = false,
    primary = false,
    onText,
    onBusyChange,
    onError
  }: Props = $props();

  const MAX_FILE_BYTES = 15 * 1024 * 1024;
  const IMAGE_NAME_RE = /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i;

  let inputEl = $state<HTMLInputElement | null>(null);
  let busy = $state(false);
  let errorMessage = $state('');
  let previewUrl = $state('');
  let notice = $state('');
  let abort: AbortController | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function guessImageType(name: string): string {
    const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'bmp') return 'image/bmp';
    if (ext === 'heic') return 'image/heic';
    if (ext === 'heif') return 'image/heif';
    return '';
  }

  function setBusy(next: boolean) {
    busy = next;
    onBusyChange?.(next);
  }

  function clearPreview() {
    if (previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(previewUrl);
      } catch {
        // Ignore preview cleanup failures.
      }
    }
    previewUrl = '';
  }

  function fail(message: string) {
    errorMessage = message;
    notice = '';
    onError?.(message);
  }

  function showNotice(message: string) {
    notice = message;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notice = '';
      noticeTimer = null;
    }, 3500);
  }

  function makePreview(file: File) {
    clearPreview();
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      previewUrl = '';
    }
  }

  async function handleFile(file: File) {
    errorMessage = '';
    notice = '';
    const isImage = (file.type || '').toLowerCase().startsWith('image/') || IMAGE_NAME_RE.test(file.name);
    if (!isImage) {
      fail('请选择图片文件（JPG、PNG、WebP 等）');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      fail('图片超过 15 MB，请压缩或裁剪后再试');
      return;
    }
    const type = file.type || guessImageType(file.name);
    const image = type ? (file.type ? file : new File([file], file.name, { type })) : file;
    makePreview(file);
    abort?.abort();
    const controller = new AbortController();
    abort = controller;
    setBusy(true);
    try {
      const result = await recognizeImageText(image, { signal: controller.signal, hint });
      if (destroyed || abort !== controller) return;
      const text = result.text.trim();
      if (!text) {
        fail('没有从图片中识别到文字，请换一张更清晰、光线均匀的图片。');
        return;
      }
      const handled = await onText(text, { fileName: file.name });
      if (destroyed || abort !== controller) return;
      if (handled !== false) showNotice(successLabel);
    } catch (error) {
      if (destroyed || abort !== controller) return;
      if (error instanceof AiError && error.code === 'aborted') return;
      fail(error instanceof Error && error.message ? error.message : '图片识别失败，请重试。');
    } finally {
      if (abort === controller) {
        abort = null;
        if (!destroyed) setBusy(false);
      }
    }
  }

  function onPick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy || disabled) return;
    void handleFile(file);
  }

  onDestroy(() => {
    destroyed = true;
    abort?.abort();
    abort = null;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = null;
    clearPreview();
  });
</script>

<span class="image-ocr">
  <input
    bind:this={inputEl}
    class="sr-only"
    type="file"
    accept="image/*"
    tabindex="-1"
    aria-hidden="true"
    onchange={onPick}
  />
  <button
    type="button"
    class="btn btn-sm image-ocr-btn"
    class:btn-primary={primary}
    disabled={disabled || busy}
    title={title ?? label}
    aria-label={title ?? label}
    onclick={() => inputEl?.click()}
  >
    {#if busy}
      <span class="image-ocr-spinner" aria-hidden="true"></span>
    {:else}
      <Icon name="image" size={14} />
    {/if}
    <span>{busy ? busyLabel : label}</span>
  </button>
  {#if busy && previewUrl}
    <img class="image-ocr-thumb" src={previewUrl} alt="正在识别的图片" />
  {/if}
  {#if errorMessage}
    <span class="image-ocr-error" role="alert">{errorMessage}</span>
  {:else if notice}
    <span class="image-ocr-done" role="status">{notice}</span>
  {/if}
</span>

<style>
  .image-ocr {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
    max-width: 100%;
  }

  .image-ocr-btn {
    white-space: nowrap;
  }

  .image-ocr-btn:disabled {
    opacity: 0.62;
  }

  .image-ocr-spinner {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
    border-top-color: currentColor;
    animation: image-ocr-spin 0.8s linear infinite;
  }

  .image-ocr-thumb {
    width: 26px;
    height: 26px;
    object-fit: cover;
    border-radius: 6px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .image-ocr-error,
  .image-ocr-done {
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .image-ocr-error {
    color: var(--danger, #b42318);
  }

  .image-ocr-done {
    color: var(--green-700);
    font-weight: 600;
  }

  @keyframes image-ocr-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .image-ocr-spinner {
      animation: none;
    }
  }
</style>