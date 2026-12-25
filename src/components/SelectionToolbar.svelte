<script lang="ts">
  import Icon from './Icon.svelte';
  import type { AnchorRect } from './WordCard.svelte';
  import { createCapture, type KnowledgePoint } from '../lib';

  interface Props {
    anchorRect: AnchorRect;
    copied: boolean;
    onAsk?: () => void;
    onCancel?: () => void;
    onTranslate?: () => void;
    onSpeak?: () => void;
    onPractice?: () => void;
    onRecall?: () => void;
    onCopy: () => void;
    articleId?: string;
    articleTitle?: string;
    spaceId?: string;
    page?: number;
    blockIndex?: number;
    knowledgePoints?: KnowledgePoint[];
    onCaptured?: () => void;
  }

  let {
    anchorRect,
    copied,
    onAsk,
    onCancel,
    onTranslate,
    onSpeak,
    onPractice,
    onRecall,
    onCopy,
    articleId,
    articleTitle = '',
    spaceId,
    page,
    blockIndex,
    knowledgePoints = [],
    onCaptured
  }: Props = $props();

  let barEl = $state<HTMLElement | null>(null);
  let barWidth = $state(216);
  let barHeight = $state(42);

  let formOpen = $state(false);
  let captureText = $state('');
  let note = $state('');
  let knowledgePointId = $state('');
  let makeCard = $state(true);
  let submitting = $state(false);
  let captureError = $state('');
  let captureDone = $state(false);

  $effect(() => {
    if (!barEl) return;
    const rect = barEl.getBoundingClientRect();
    if (rect.width > 0) barWidth = rect.width;
    if (rect.height > 0) barHeight = rect.height;
  });

  let barStyle = $derived.by(() => {
    if (typeof window === 'undefined') return '';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;
    const topbarEl = document.querySelector('.reader-topbar');
    const minTop = topbarEl ? topbarEl.getBoundingClientRect().bottom + 6 : margin;

    const centerX = (anchorRect.left + anchorRect.right) / 2;
    const left = Math.max(margin, Math.min(centerX - barWidth / 2, vw - barWidth - margin));

    const preferAboveTop = anchorRect.top - barHeight - gap;
    const placeBelow = preferAboveTop < minTop;
    const top = placeBelow
      ? Math.min(vh - barHeight - margin, Math.max(minTop, anchorRect.bottom + gap))
      : preferAboveTop;

    const originX = Math.max(16, Math.min(barWidth - 16, centerX - left));
    const originY = placeBelow ? 0 : barHeight;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; transform-origin: ${Math.round(originX)}px ${Math.round(originY)}px;`;
  });

  function readSelection(): string {
    try {
      return (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim();
    } catch {
      return '';
    }
  }

  function openCaptureForm() {
    captureError = '';
    captureDone = false;
    const text = readSelection();
    if (!text) {
      captureError = '没有检测到选中的文字';
      formOpen = true;
      return;
    }
    captureText = text;
    formOpen = true;
  }

  function closeCaptureForm() {
    formOpen = false;
    captureError = '';
  }

  async function submitCapture() {
    if (submitting) return;
    if (!articleId) {
      captureError = '当前材料无法摘录（缺少文章信息）';
      return;
    }
    if (!captureText.trim()) {
      captureError = '摘录原文不能为空';
      return;
    }
    submitting = true;
    captureError = '';
    try {
      await createCapture({
        articleId,
        articleTitle: articleTitle || '未命名材料',
        ...(spaceId ? { spaceId } : {}),
        ...(page !== undefined ? { page } : {}),
        ...(blockIndex !== undefined ? { blockIndex } : {}),
        text: captureText,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(knowledgePointId ? { knowledgePointId } : {}),
        createFlashcard: makeCard
      });
      captureDone = true;
      note = '';
      knowledgePointId = '';
      onCaptured?.();
    } catch (err) {
      captureError = err instanceof Error ? err.message : '摘录保存失败，请稍后重试';
    } finally {
      submitting = false;
    }
  }
</script>

<div
  bind:this={barEl}
  class="selection-toolbar"
  data-tour="reader-selection-toolbar"
  class:is-form={formOpen}
  style={barStyle}
  role="toolbar"
  aria-label="选区操作"
  tabindex="-1"
  onpointerdown={(e) => e.preventDefault()}
>
  <div class="tool-row">
    {#if onAsk}
      <button type="button" class="tool-btn is-primary" onclick={onAsk}>
        <Icon name="sparkles" size={14} />
        <span>提问</span>
      </button>

      <span class="sep" aria-hidden="true"></span>
    {/if}
    {#if onTranslate && onSpeak}
      <button type="button" class="tool-btn" class:is-primary={!onAsk} onclick={onTranslate}>
        <Icon name="translate" size={15} />
        <span>翻译</span>
      </button>

      <span class="sep" aria-hidden="true"></span>

      <button type="button" class="tool-btn" onclick={onSpeak}>
        <Icon name="volume" size={15} />
        <span>朗读</span>
      </button>
    {/if}
    {#if onPractice}
      {#if onTranslate && onSpeak}<span class="sep" aria-hidden="true"></span>{/if}
      <button type="button" class="tool-btn" onclick={onPractice}>
        <Icon name="pen" size={14} />
        <span>去练</span>
      </button>
    {/if}
    {#if onRecall}
      {#if (onTranslate && onSpeak) || onPractice}<span class="sep" aria-hidden="true"></span>{/if}
      <button type="button" class="tool-btn" onclick={onRecall}>
        <Icon name="brain" size={14} />
        <span>试着回忆</span>
      </button>
    {/if}
    {#if (onTranslate && onSpeak) || onPractice || onRecall}
      <span class="sep" aria-hidden="true"></span>
    {/if}
    <button type="button" class="tool-btn" class:is-copied={copied} onclick={onCopy}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />
      <span>{copied ? '已复制' : '复制'}</span>
    </button>

    {#if articleId}
      <span class="sep" aria-hidden="true"></span>

      <button
        type="button"
        class="tool-btn"
        class:is-active={formOpen}
        aria-expanded={formOpen}
        onclick={() => (formOpen ? closeCaptureForm() : openCaptureForm())}
      >
        <Icon name="bookmark" size={14} />
        <span>摘录入库</span>
      </button>
    {/if}

    {#if onCancel}
      <span class="sep" aria-hidden="true"></span>
      <button
        type="button"
        class="tool-btn is-cancel"
        title="取消选中"
        aria-label="取消选中"
        onclick={onCancel}
      >
        <Icon name="close" size={13} />
        <span>取消</span>
      </button>
    {/if}
  </div>

  {#if formOpen}
    <div class="capture-form">
      {#if captureDone}
        <p class="capture-ok">已存入知识库并加入复习队列</p>
        <div class="capture-actions">
          <button type="button" class="capture-btn" onclick={closeCaptureForm}>完成</button>
        </div>
      {:else}
        <p class="capture-quote">{captureText || '（未选中文本）'}</p>

        <label class="capture-field">
          <span class="capture-label">写一句自己的理解（可选）</span>
          <textarea
            rows="2"
            placeholder="用自己的话复述一遍…"
            bind:value={note}
            onpointerdown={(e) => e.stopPropagation()}
          ></textarea>
        </label>

        {#if knowledgePoints.length > 0}
          <label class="capture-field">
            <span class="capture-label">关联知识点（可选）</span>
            <select
              bind:value={knowledgePointId}
              onpointerdown={(e) => e.stopPropagation()}
            >
              <option value="">不关联</option>
              {#each knowledgePoints as kp (kp.id)}
                <option value={kp.id}>{kp.name}</option>
              {/each}
            </select>
          </label>
        {/if}

        <label class="capture-check" onpointerdown={(e) => e.stopPropagation()}>
          <input type="checkbox" bind:checked={makeCard} />
          <span>同时生成复习卡</span>
        </label>

        {#if captureError}
          <p class="capture-error" role="alert">{captureError}</p>
        {/if}

        <div class="capture-actions">
          <button type="button" class="capture-btn" onclick={closeCaptureForm} disabled={submitting}>
            取消
          </button>
          <button
            type="button"
            class="capture-btn is-primary"
            onclick={submitCapture}
            disabled={submitting}
          >
            {submitting ? '保存中…' : '保存摘录'}
          </button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .selection-toolbar {
    position: fixed;
    z-index: 46;
    display: inline-flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 4px 5px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    animation: toolbar-grow var(--duration-card) var(--ease-out-spring);
  }

  .selection-toolbar.is-form {
    border-radius: 16px;
    padding: 6px 8px 10px;
    width: min(320px, calc(100vw - 24px));
  }

  .tool-row {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  @keyframes toolbar-grow {
    from {
      opacity: 0;
      transform: scale(0.84);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 5px 12px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink);
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .tool-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .tool-btn.is-primary {
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-weight: 600;
  }

  .tool-btn.is-primary:hover {
    background: var(--btn-hover-bg);
    color: var(--btn-fg);
  }

  .tool-btn.is-copied {
    color: var(--green-800);
    background: var(--green-wash);
    font-weight: 600;
  }

  .tool-btn.is-active {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .tool-btn.is-cancel {
    color: var(--ink-2);
  }

  .sep {
    width: 1px;
    height: 16px;
    background: var(--rule);
    flex-shrink: 0;
  }

  .capture-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 2px 6px 0;
    min-width: 0;
  }

  .capture-quote {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-2);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    padding: 6px 9px;
    border-left: 3px solid var(--accent);
    background: var(--surface-subtle);
    border-radius: 0 8px 8px 0;
  }

  .capture-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .capture-label {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .capture-field textarea,
  .capture-field select {
    width: 100%;
    padding: 6px 9px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--surface);
    color: var(--ink);
    font-size: 13px;
    line-height: 1.5;
    resize: vertical;
  }

  .capture-field textarea:focus-visible,
  .capture-field select:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .capture-check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .capture-error {
    font-size: 12px;
    color: var(--danger);
    background: var(--danger-wash);
    padding: 5px 8px;
    border-radius: 8px;
  }

  .capture-ok {
    font-size: 13px;
    font-weight: 600;
    color: var(--success);
    background: var(--success-wash);
    padding: 8px 10px;
    border-radius: 8px;
  }

  .capture-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .capture-btn {
    min-height: 30px;
    padding: 4px 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
  }

  .capture-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .capture-btn.is-primary {
    background: var(--btn-bg);
    border-color: var(--btn-bg);
    color: var(--btn-fg);
    font-weight: 600;
  }

  .capture-btn.is-primary:hover {
    background: var(--btn-hover-bg);
    color: var(--btn-fg);
  }
</style>
