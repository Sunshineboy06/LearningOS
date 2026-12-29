<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    exportPdfBytes,
    getDataBackendStatus,
    importFile,
    importMarkdown,
    importReadableHtml,
    readIceWorkspaceBinary,
    readIceWorkspaceFile,
    renderPrintableHtml,
    writeIceWorkspaceBinary,
    type PdfExportResult
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import { iceCue } from '../../iceVoiceEvents';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import HtmlReader from '../reader/HtmlReader.svelte';
  import { localSaveNotice, mimeForFileName, saveWorkspaceFileAs } from './save-local';

  interface Props {
    path: string;
    title?: string;
    spaceId?: string;
    live?: boolean;
    onClose: () => void;
    onSaved?: (article: { id: string; title: string; url: string }) => void;
    onWorkspaceChange?: () => void;
  }
  let { path, title = '', spaceId, live = false, onClose, onSaved, onWorkspaceChange }: Props = $props();

  let text = $state<string | null>(null);
  let binary = $state<{ bytes: Uint8Array; mime: string } | null>(null);
  let binaryUrl = $state('');
  let loading = $state(true);
  let error = $state('');
  let notice = $state('');
  let busy = $state(false);
  let workspaceDir = $state('');
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastSignature = '';

  let ext = $derived((/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase());
  let kind = $derived.by(() => {
    if (binary) {
      if (binary.mime === 'application/pdf' || ext === 'pdf') return 'pdf';
      if (binary.mime.startsWith('image/')) return 'image';
      return 'binary';
    }
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (ext === 'html' || ext === 'htm') return 'html';
    return 'text';
  });
  let displayTitle = $derived(title || path.split('/').pop() || path);
  let lines = $derived((text ?? '').split('\n'));

  function revokeUrl() {
    if (binaryUrl) { URL.revokeObjectURL(binaryUrl); binaryUrl = ''; }
  }

  async function load(force = false) {
    try {
      if (!force && (busy || loading)) return;
      const isPdfExt = ext === 'pdf';
      if (isPdfExt) {
        const data = await readIceWorkspaceBinary(path);
        if (!data) { error = '文件不存在或已被删除'; binary = null; loading = false; return; }
        const sig = `${data.bytes.byteLength}:${data.bytes[0] ?? 0}:${data.bytes[data.bytes.byteLength - 1] ?? 0}`;
        if (!force && sig === lastSignature && binary) { loading = false; return; }
        lastSignature = sig;
        revokeUrl();
        binary = data;
        text = null;
        binaryUrl = URL.createObjectURL(new Blob([data.bytes.slice().buffer], { type: data.mime || 'application/pdf' }));
      } else {
        const content = await readIceWorkspaceFile(path);
        if (content === null) {
          const data = await readIceWorkspaceBinary(path);
          if (!data) { error = '文件不存在或已被删除'; text = null; loading = false; return; }
          binary = data;
          text = null;
          revokeUrl();
          binaryUrl = URL.createObjectURL(new Blob([data.bytes.slice().buffer], { type: data.mime || 'application/octet-stream' }));
        } else {
          binary = null;
          revokeUrl();
          text = content;
        }
      }
      error = '';
    } catch (err) {
      error = err instanceof Error && err.message ? err.message : '读取文件失败';
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    iceCue('file_04');
    void load(true);
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      void getDataBackendStatus()
        .then((status) => {
          const dir = status?.dataDir?.trim();
          if (!dir) return;
          const clean = dir.replace(/[\\/]+$/, '');
          workspaceDir = `${clean}${clean.includes('\\') ? '\\' : '/'}files`;
        })
        .catch(() => {});
    }
  });

  // Auto-refresh while Ice is appending to the file in the workspace.
  $effect(() => {
    if (!live) {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      return;
    }
    pollTimer = setInterval(() => { void load(); }, 1200);
    return () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
  });

  onDestroy(() => {
    if (pollTimer) clearInterval(pollTimer);
    revokeUrl();
  });

  async function saveToLocal() {
    if (busy) return;
    busy = true;
    notice = '';
    error = '';
    try {
      let payload: string | Uint8Array = binary ? binary.bytes : (text ?? '');
      // Export controlled HTML files as self-contained styled documents (embedded CSS + MathML + static SVG)
      // so opening the saved file in any external browser looks crisp instead of unstyled raw fragments.
      if (!binary && kind === 'html' && text !== null && !/<!doctype\s+html/i.test(text.trimStart())) {
        const base = displayTitle.replace(/\.html?$/i, '') || '文档';
        payload = await renderPrintableHtml('', text, base);
      }
      const result = await saveWorkspaceFileAs(
        path,
        payload,
        displayTitle,
        binary?.mime || mimeForFileName(displayTitle)
      );
      notice = localSaveNotice(result);
    } catch (err) {
      error = err instanceof Error && err.message ? err.message : '保存失败';
    } finally {
      busy = false;
    }
  }

  async function saveArticle(openAfter: boolean) {
    if (busy) return;
    busy = true;
    notice = '';
    error = '';
    try {
      let article;
      const source = path;
      if (binary?.mime === 'application/pdf' || ext === 'pdf') {
        if (!binary) throw new Error('PDF 文件尚未读取完成');
        const file = new File([binary.bytes.slice().buffer], displayTitle, { type: 'application/pdf' });
        article = await importFile(file, { ...(spaceId ? { spaceId } : {}), sourceType: 'notes' });
      } else {
        if (text === null) throw new Error('文件尚未读取完成');
        const opts = { source, sourceType: 'notes' as const, ...(spaceId ? { spaceId } : {}) };
        article = kind === 'html' ? await importReadableHtml(text, displayTitle, opts) : await importMarkdown(text, displayTitle, opts);
      }
      const url = `#/read/${encodeURIComponent(article.id)}`;
      notice = `已保存到资料库《${article.title}》`;
      onSaved?.({ id: article.id, title: article.title, url });
      if (openAfter) location.hash = url;
    } catch (err) {
      error = err instanceof Error && err.message ? err.message : '保存失败';
    } finally {
      busy = false;
    }
  }

  async function makePdf() {
    if (busy) return;
    busy = true;
    notice = '';
    error = '';
    try {
      if (ext === 'pdf') { notice = '这已经是 PDF 文件'; return; }
      if (text === null) throw new Error('文件尚未读取完成');
      const base = displayTitle.replace(/\.(md|markdown|html?|txt)$/i, '') || '文档';
      const printable = await renderPrintableHtml(kind === 'html' ? '' : text, kind === 'html' ? text : '', base);
      let result: PdfExportResult | null = null;
      try { result = await exportPdfBytes(printable, { title: base }); } catch (err) {
        throw new Error(err instanceof Error ? err.message : 'PDF 生成失败');
      }
      if (!result) {
        const win = window.open('', '_blank', 'noopener,noreferrer');
        if (win) {
          win.document.open();
          win.document.write(printable);
          win.document.close();
          setTimeout(() => { try { win.print(); } catch { /* user can print manually */ } }, 400);
          notice = '当前环境无法直接生成 PDF，已打开打印预览，请在打印中选择「另存为 PDF」';
        } else {
          throw new Error('无法打开打印预览，请允许弹出窗口后重试');
        }
        return;
      }
      const outputPath = `${base.slice(0, 80)}.pdf`;
      await writeIceWorkspaceBinary(outputPath, result.bytes, 'application/pdf');
      notice = `已生成 PDF：${outputPath}（${Math.max(1, Math.round(result.bytes.byteLength / 1024))} KB）`;
      onWorkspaceChange?.();
    } catch (err) {
      error = err instanceof Error && err.message ? err.message : '生成 PDF 失败';
    } finally {
      busy = false;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="file-preview-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
  <div class="file-preview" role="dialog" tabindex="-1" aria-modal="true" aria-label={`文件预览：${displayTitle}`} data-file-preview={path}>
    <header class="preview-head">
      <div class="preview-title-wrap">
        <span class="preview-type">{kind === 'markdown' ? 'Markdown' : kind === 'html' ? '网页' : kind === 'pdf' ? 'PDF' : kind === 'image' ? '图片' : '文本'}</span>
        <strong class="preview-title" title={path}>{displayTitle}</strong>
        {#if live}<span class="preview-live" role="status">写入中，自动刷新</span>{/if}
      </div>
      <div class="preview-actions">
        <button type="button" class="preview-btn is-primary" disabled={loading || !!error || busy} onclick={() => void saveToLocal()} title="弹出保存对话框，选择电脑上的保存位置"><Icon name="upload" size={13} />保存到本地…</button>
        {#if !loading && !error && kind !== 'binary' && kind !== 'image'}
          <button type="button" class="preview-btn" disabled={busy} onclick={() => void saveArticle(false)}><Icon name="library" size={13} />保存到资料库</button>
          <button type="button" class="preview-btn" disabled={busy} onclick={() => void saveArticle(true)}><Icon name="library" size={13} />在阅读器中打开</button>
        {/if}
        {#if !loading && !error && ext !== 'pdf'}
          <button type="button" class="preview-btn" disabled={busy} onclick={() => void makePdf()}><Icon name="convert" size={13} />生成 PDF</button>
        {/if}
        <button type="button" class="preview-close" aria-label="关闭预览" onclick={onClose}><Icon name="close" size={15} /></button>
      </div>
    </header>
    <p class="preview-origin" data-preview-origin title={workspaceDir ? `${workspaceDir}/${path}` : path}>
      <Icon name="folder" size={11} />
      <span>已自动同步到阅读书架 · 文件：<strong>{path}</strong>（点右上角可另存到电脑任意位置）</span>
    </p>
    {#if notice}<p class="preview-notice" role="status">{notice}</p>{/if}
    {#if error}<p class="preview-error" role="alert">{error}</p>{/if}
    <div class="preview-body" class:browser={kind === 'html'}>
      {#if loading}
        <p class="preview-loading">正在读取文件…</p>
      {:else if error && text === null && !binary}
        <p class="preview-empty">无法预览：{error}</p>
      {:else if kind === 'pdf' && binaryUrl}
        <iframe class="preview-pdf" src={binaryUrl} title={displayTitle}></iframe>
      {:else if kind === 'image' && binaryUrl}
        <img class="preview-image" src={binaryUrl} alt={displayTitle} />
      {:else if kind === 'binary'}
        <p class="preview-empty">这种文件暂不支持在对话内预览，请下载后查看。</p>
      {:else if kind === 'markdown' && text !== null}
        <div class="preview-paper markdown-body">
          <SafeMarkdown source={text} diagrams={true} />
        </div>
      {:else if kind === 'html' && text !== null}
        <div class="preview-paper html-paper">
          <HtmlReader source={text} title={displayTitle} />
        </div>
      {:else if text !== null}
        <div class="preview-code">
          {#each lines as line, i}
            <div class="code-line"><span class="line-no">{i + 1}</span><span class="line-text">{line || ' '}</span></div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .file-preview-backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    justify-content: flex-end;
    background: color-mix(in srgb, #0d1117 34%, transparent);
    backdrop-filter: blur(2px);
  }
  .file-preview {
    width: min(760px, 94vw);
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--paper, #fff);
    color: var(--ink, #1f2328);
    border-left: 1px solid var(--rule, #e3e7ec);
    box-shadow: -18px 0 46px rgba(15, 23, 42, 0.18);
    animation: preview-slide-in 180ms ease-out;
  }
  @keyframes preview-slide-in {
    from { transform: translateX(18px); opacity: 0.4; }
    to { transform: translateX(0); opacity: 1; }
  }
  .preview-head {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px 10px;
    border-bottom: 1px solid var(--rule, #e3e7ec);
  }
  .preview-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .preview-type {
    flex: none;
    padding: 1px 7px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--green-700, #2f6f55) 10%, var(--paper, #fff));
    color: var(--green-700, #2f6f55);
    font-size: 10.5px;
    font-weight: 650;
  }
  .preview-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
  }
  .preview-live {
    flex: none;
    font-size: 10.5px;
    color: var(--green-700, #2f6f55);
    animation: preview-breathe 1.4s ease-in-out infinite;
  }
  @keyframes preview-breathe { 50% { opacity: 0.55; } }
  .preview-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .preview-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 9px;
    border: 1px solid var(--rule, #dfe4ea);
    border-radius: 8px;
    background: var(--paper-2, #f7f8fa);
    color: var(--ink-2, #3b4450);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .preview-btn:disabled { opacity: 0.55; cursor: default; }
  .preview-btn.is-primary {
    border-color: color-mix(in srgb, var(--green-700, #2f6f55) 35%, var(--rule, #dfe4ea));
    background: color-mix(in srgb, var(--green-700, #2f6f55) 10%, var(--paper, #fff));
    color: var(--green-700, #2f6f55);
  }
  .preview-close {
    margin-left: auto;
    width: 28px;
    height: 28px;
    display: inline-grid;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-2, #3b4450);
    cursor: pointer;
  }
  .preview-close:hover { background: var(--paper-2, #f1f3f5); }
  .preview-origin {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    padding: 6px 16px;
    border-bottom: 1px solid var(--rule, #e3e7ec);
    background: var(--paper-2, #f7f8fa);
    color: var(--ink-3, #68727f);
    font-size: 11px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .preview-origin :global(svg) { flex: none; }
  .preview-origin strong { color: var(--ink-2, #3b4450); font-weight: 600; }
  .preview-notice, .preview-error {
    margin: 8px 16px 0;
    padding: 6px 10px;
    border-radius: 8px;
    font-size: 12px;
    line-height: 1.5;
  }
  .preview-notice { background: color-mix(in srgb, var(--green-700, #2f6f55) 9%, var(--paper, #fff)); color: var(--green-700, #2f6f55); }
  .preview-error { background: color-mix(in srgb, #b42318 9%, var(--paper, #fff)); color: #b42318; }
  .preview-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--paper-2, #f7f8fa);
  }
  .preview-body.browser { background: var(--paper, #fff); }
  .preview-loading, .preview-empty {
    margin: 0;
    padding: 40px 20px;
    text-align: center;
    color: var(--ink-3, #68727f);
    font-size: 13px;
  }
  .preview-pdf { width: 100%; height: 100%; border: 0; background: #fff; }
  .preview-image { display: block; max-width: 100%; margin: 20px auto; border-radius: 8px; }
  .preview-paper {
    max-width: 760px;
    margin: 16px auto;
    padding: 26px 30px 40px;
    background: var(--paper, #fff);
    border: 1px solid var(--rule, #e3e7ec);
    border-radius: 12px;
  }
  .preview-body.browser .preview-paper { max-width: none; margin: 0; border: 0; border-radius: 0; padding: 24px 30px 48px; }
  .preview-paper.markdown-body {
    font-family: var(--serif, Georgia, "Songti SC", serif);
    font-size: 15px;
    line-height: 1.85;
  }
  .preview-code {
    padding: 12px 0;
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 12px;
    line-height: 1.65;
    color: var(--ink, #1f2328);
    background: var(--paper, #fff);
  }
  .code-line { display: flex; gap: 10px; padding: 0 14px; }
  .code-line:hover { background: var(--paper-2, #f6f8fa); }
  .line-no { flex: none; width: 2.6em; text-align: right; color: var(--ink-3, #8a949f); user-select: none; }
  .line-text { white-space: pre; }
  @media (prefers-reduced-motion: reduce) {
    .file-preview, .preview-live { animation: none; }
  }
</style>