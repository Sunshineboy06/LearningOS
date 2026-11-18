<script lang="ts">
  import {
    deleteArticle,
    importFile,
    importText,
    listArticles,
    onArticlesChanged,
    type ArticleSummary
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import Icon from '../components/Icon.svelte';

  interface Props {
    onOpenArticle: (id: string) => void;
    onGoSettings: () => void;
  }

  let { onOpenArticle, onGoSettings }: Props = $props();

  let articles = $state<ArticleSummary[]>([]);
  let loadingList = $state(true);

  // Import state
  let pasteTitle = $state('');
  let pasteText = $state('');
  let pasteExpanded = $state(false);
  let importing = $state(false);
  let importStatus = $state('');
  let importError = $state('');
  let dragDepth = $state(0);
  let fileInputEl = $state<HTMLInputElement | null>(null);

  // Inline delete confirm state
  let confirmingId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);

  async function refresh() {
    articles = await listArticles();
    loadingList = false;
  }

  $effect(() => {
    void refresh();
    const unsub = onArticlesChanged(() => {
      void refresh();
    });
    return unsub;
  });

  async function handlePasteImport(e: SubmitEvent) {
    e.preventDefault();
    if (importing) return;
    importError = '';
    const text = pasteText.trim();
    if (!text) {
      importError = '请先粘贴要阅读的英文内容。';
      return;
    }
    importing = true;
    importStatus = '正在导入文本…';
    try {
      const article = await importText(text, pasteTitle.trim() || undefined);
      pasteText = '';
      pasteTitle = '';
      pasteExpanded = false;
      onOpenArticle(article.id);
    } catch (err) {
      importError = err instanceof Error ? err.message : '文本导入失败，请重试。';
    } finally {
      importing = false;
      importStatus = '';
    }
  }

  async function processFile(file: File) {
    if (importing) return;
    importError = '';
    importing = true;
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    importStatus = isPdf ? `正在解析 PDF「${file.name}」…` : `正在导入「${file.name}」…`;
    try {
      const article = await importFile(file);
      onOpenArticle(article.id);
    } catch (err) {
      importError = err instanceof Error ? err.message : '文件导入失败，请检查文件格式。';
    } finally {
      importing = false;
      importStatus = '';
      if (fileInputEl) fileInputEl.value = '';
    }
  }

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void processFile(file);
  }

  function hasFiles(e: DragEvent): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }

  function onWindowDragEnter(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
  }

  function onWindowDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
  }

  function onWindowDragLeave(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
  }

  function onWindowDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  }

  async function confirmDelete(id: string) {
    if (deletingId) return;
    deletingId = id;
    try {
      await deleteArticle(id);
      confirmingId = null;
    } finally {
      deletingId = null;
    }
  }

  function articleOriginLabel(a: ArticleSummary): string {
    if (a.kind === 'sample') return '示例文章';
    if (a.siteName) return a.siteName;
    if (a.source) {
      try {
        const u = new URL(a.source);
        return u.hostname.replace(/^www\./, '');
      } catch {
        return a.source;
      }
    }
    return '粘贴文本';
  }

  function progressLabel(progress: number): string {
    const pct = Math.round(progress * 100);
    if (pct <= 0) return '未读';
    if (pct >= 99) return '已读完';
    return `已读 ${pct}%`;
  }
</script>

<svelte:window
  ondragenter={onWindowDragEnter}
  ondragover={onWindowDragOver}
  ondragleave={onWindowDragLeave}
  ondrop={onWindowDrop}
/>

{#if dragDepth > 0}
  <div class="drop-overlay" aria-live="polite">
    <div class="drop-box">
      <Icon name="upload" size={28} />
      <p class="drop-title">松开即可导入文章</p>
      <p class="drop-hint">支持 PDF、TXT、MD、HTML 文件</p>
    </div>
  </div>
{/if}

<div class="page">
  <header class="page-head">
    <div>
      <h1 class="page-title">书架</h1>
      <p class="page-subtitle">导入英文文章或学术 PDF，在真实语境里阅读和积累词汇。</p>
    </div>
  </header>

  <section class="import-panel" aria-label="导入文章">
    <form class="import-form" onsubmit={handlePasteImport}>
      {#if pasteExpanded || pasteText.length > 0}
        <label class="sr-only" for="import-title">文章标题（可选）</label>
        <input
          id="import-title"
          type="text"
          class="field-input title-input"
          placeholder="标题（留空则自动取首行）"
          bind:value={pasteTitle}
          disabled={importing}
        />
      {/if}

      <label class="sr-only" for="import-text">粘贴英文正文</label>
      <textarea
        id="import-text"
        class="field-textarea paste-area"
        rows={pasteExpanded || pasteText.length > 0 ? 5 : 2}
        placeholder="粘贴英文文章、新闻段落或论文摘要……"
        bind:value={pasteText}
        onfocus={() => (pasteExpanded = true)}
        disabled={importing}
      ></textarea>

      <div class="import-actions">
        <div class="import-left-actions">
          <button
            type="submit"
            class="btn btn-primary"
            disabled={importing || !pasteText.trim()}
          >
            导入文本
          </button>

          <input
            bind:this={fileInputEl}
            id="import-file"
            type="file"
            accept=".pdf,.txt,.md,.html,.htm"
            class="sr-only"
            onchange={onFileChange}
          />
          <button
            type="button"
            class="btn"
            disabled={importing}
            onclick={() => fileInputEl?.click()}
          >
            <Icon name="upload" size={15} />
            <span>选择 PDF / 文件</span>
          </button>
          <span class="drag-hint">也可直接把文件拖到页面上</span>
        </div>

        <button type="button" class="bookmarklet-link" onclick={onGoSettings}>
          在网页一键导入？安装小书签
        </button>
      </div>
    </form>

    {#if importStatus}
      <div class="import-status" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span>{importStatus}</span>
      </div>
    {/if}

    {#if importError}
      <div class="alert alert-error" role="alert">{importError}</div>
    {/if}
  </section>

  <section class="library-section" aria-label="文章列表">
    {#if loadingList}
      <p class="empty-hint">正在读取书架…</p>
    {:else if articles.length === 0}
      <div class="empty-state">
        <p class="empty-title">书架还是空的</p>
        <p class="empty-desc">
          可以在上方粘贴英文段落、拖入一篇 PDF 或 HTML 文章，或者在设置页安装浏览器小书签从任意网页导入。
        </p>
      </div>
    {:else}
      <div class="list-header">
        <span>共 {articles.length} 篇</span>
      </div>
      <ul class="article-list">
        {#each articles as article (article.id)}
          <li class="article-row">
            <button
              type="button"
              class="article-main"
              onclick={() => onOpenArticle(article.id)}
            >
              <span class="article-title">{article.title}</span>
              <span class="article-subhead">
                <span class="article-origin">{articleOriginLabel(article)}</span>
                <span class="article-time">{formatRelativeTime(article.updatedAt || article.createdAt)}</span>
              </span>
              <span class="article-stats">
                <span class="article-words">{article.wordCount.toLocaleString()} 词</span>
                <span
                  class="progress-indicator"
                  class:is-active-progress={article.progress > 0 && article.progress < 0.99}
                >
                  <span class="progress-track" aria-hidden="true">
                    <span
                      class="progress-fill"
                      style="width: {Math.round(article.progress * 100)}%;"
                    ></span>
                  </span>
                  <span>{progressLabel(article.progress)}</span>
                </span>
              </span>
            </button>

            <div class="row-actions">
              {#if confirmingId === article.id}
                <span class="confirm-inline">
                  <span class="confirm-label">确认删除？</span>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    disabled={deletingId === article.id}
                    onclick={() => confirmDelete(article.id)}
                  >
                    删除
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onclick={() => (confirmingId = null)}
                  >
                    取消
                  </button>
                </span>
              {:else}
                <button
                  type="button"
                  class="icon-btn row-delete"
                  aria-label={`删除 ${article.title}`}
                  title="删除文章"
                  onclick={() => (confirmingId = article.id)}
                >
                  <Icon name="trash" size={16} />
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .page {
    max-width: 780px;
    width: 100%;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }

  .page-head {
    margin-bottom: 22px;
  }

  .page-title {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .page-subtitle {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .import-panel {
    background: var(--surface);
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 14px 16px;
    margin-bottom: 28px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .import-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .title-input {
    font-weight: 500;
  }

  .paste-area {
    resize: vertical;
    min-height: 62px;
  }

  .import-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .import-left-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .drag-hint {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .bookmarklet-link {
    font-size: 13px;
    color: var(--blue-pencil);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .import-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--blue-pencil);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .list-header {
    font-size: 12.5px;
    color: var(--ink-3);
    padding-bottom: 8px;
    border-bottom: 1px solid var(--rule);
  }

  .article-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .article-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--rule);
    transition: background-color var(--duration-fast) ease;
  }

  .article-row:hover {
    background: color-mix(in srgb, var(--surface) 65%, transparent);
  }

  .article-main {
    flex: 1;
    min-width: 0;
    text-align: left;
    padding: 14px 4px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .article-title {
    font-family: var(--font-serif);
    font-size: 17.5px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--ink);
    word-break: break-word;
  }

  .article-main:hover .article-title {
    color: var(--blue-pencil);
  }

  .article-subhead {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
    font-size: 12.5px;
  }

  .article-origin {
    color: var(--ink-2);
  }

  .article-time {
    color: var(--ink-3);
  }

  .article-stats {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .progress-indicator {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .progress-track {
    width: 48px;
    height: 3px;
    border-radius: 99px;
    background: var(--rule);
    overflow: hidden;
  }

  .progress-fill {
    display: block;
    height: 100%;
    border-radius: 99px;
    background: var(--blue-pencil);
  }

  .is-active-progress {
    color: var(--blue-pencil);
    font-weight: 500;
  }

  .row-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  .row-delete {
    opacity: 0.6;
  }

  .article-row:hover .row-delete,
  .row-delete:focus-visible {
    opacity: 1;
  }

  .confirm-inline {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .confirm-label {
    font-size: 12.5px;
    color: var(--ink-2);
    margin-right: 2px;
  }

  .empty-state {
    padding: 40px 20px;
    text-align: center;
    border: 1px dashed var(--rule-strong);
    border-radius: 8px;
  }

  .empty-title {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 500;
    color: var(--ink);
  }

  .empty-desc,
  .empty-hint {
    margin: 0 auto;
    max-width: 440px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .drop-overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: var(--backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    pointer-events: none;
  }

  .drop-box {
    background: var(--surface);
    border: 2px dashed var(--blue-pencil);
    border-radius: 12px;
    padding: 36px 48px;
    text-align: center;
    color: var(--blue-pencil);
    box-shadow: var(--shadow-card);
  }

  .drop-title {
    margin: 10px 0 4px;
    font-size: 17px;
    font-weight: 600;
    color: var(--ink);
  }

  .drop-hint {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  @media (max-width: 719px) {
    .page {
      padding: 20px 16px 32px;
    }

    .drag-hint {
      display: none;
    }
  }
</style>
