<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    bookmarkletSource,
    createArticle,
    importFile,
    importFromUrl,
    isDesktopShell,
    type Block
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import {
    ENGLISH_FOLDER_ID,
    assignArticleToCustomFolder,
    createCustomFolder,
    readShelfFolderState,
    writeShelfFolderState,
    type ShelfFolderState
  } from './shelfFolders';

  const IMPORT_HINT_KEY = 'lo.reading.importHint.v1';
  const NEW_FOLDER = '__new';

  interface ImportTarget {
    importNamespace: 'reading' | 'english';
    folderState?: ShelfFolderState;
    folderId?: string;
    createdFolder?: boolean;
  }

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings?: (focus?: 'bookmarklet') => void;
    onPreloadSettings?: () => void;
    onGoReview?: () => void;
    onPreloadReview?: () => void;
    namespace?: 'reading' | 'english';
    /** Increment to open the file picker after this panel mounts (or from its header button). */
    pickFileSignal?: number;
    /** Called once the picker request above has been handled, so it is never replayed on remount. */
    onPickFileHandled?: () => void;
  }

  let {
    onOpenArticle,
    onGoSettings,
    onPreloadSettings,
    onGoReview,
    onPreloadReview,
    namespace = 'reading',
    pickFileSignal = 0,
    onPickFileHandled
  }: Props = $props();

  let quickInput = $state('');
  let pastedMultiline = $state('');
  let pasteTitle = $state('');
  let showAdvancedImport = $state(false);
  let importing = $state(false);
  let importStatus = $state('');
  let importError = $state('');
  let dragDepth = $state(0);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let lastPickSignal = 0;
  let showImportHint = $state(false);
  let folderChoice = $state<string>(untrack(() => namespace === 'english' ? ENGLISH_FOLDER_ID : ''));
  let newFolderName = $state('');
  let folderState = $state<ShelfFolderState>({ folders: [], assignments: {} });
  let syncedNamespace = untrack(() => namespace);

  $effect(() => {
    if (namespace === syncedNamespace) return;
    const wasBuiltin = folderChoice === '' || folderChoice === ENGLISH_FOLDER_ID;
    syncedNamespace = namespace;
    if (wasBuiltin) folderChoice = namespace === 'english' ? ENGLISH_FOLDER_ID : '';
  });

  let folderHint = $derived.by(() => {
    if (folderChoice === NEW_FOLDER) return '导入时创建新文件夹并归入';
    if (folderChoice === ENGLISH_FOLDER_ID) return '导入到书架「英语资料」文件夹';
    if (folderChoice) {
      const folder = folderState.folders.find((item) => item.id === folderChoice);
      return folder ? `导入后归入「${folder.name}」` : '导入后归入所选文件夹';
    }
    return '不归入文件夹，导入后放在阅读空间书架';
  });

  function refreshFolderState() {
    const state = readShelfFolderState();
    folderState = state;
    return state;
  }

  function onFolderChoiceChange(event: Event) {
    folderChoice = (event.currentTarget as HTMLSelectElement).value;
    importError = '';
  }

  function onNewFolderInput(event: Event) {
    newFolderName = (event.currentTarget as HTMLInputElement).value;
    importError = '';
  }

  function resolveImportTarget(): { target?: ImportTarget; error?: string } {
    const state = refreshFolderState();
    if (folderChoice === NEW_FOLDER) {
      const created = createCustomFolder(state, newFolderName);
      if (created.error || !created.folder) {
        return { error: created.error ?? '创建文件夹失败，请重试。' };
      }
      return {
        target: {
          importNamespace: 'reading',
          folderState: created.state,
          folderId: created.folder.id,
          createdFolder: true
        }
      };
    }
    if (folderChoice === ENGLISH_FOLDER_ID) {
      return { target: { importNamespace: 'english' } };
    }
    if (folderChoice) {
      if (state.folders.some((folder) => folder.id === folderChoice)) {
        return {
          target: { importNamespace: 'reading', folderState: state, folderId: folderChoice }
        };
      }
      folderChoice = '';
    }
    return { target: { importNamespace: 'reading' } };
  }

  function commitImportTarget(target: ImportTarget, articleId: string) {
    if (!target.folderId || !target.folderState) return;
    const next = assignArticleToCustomFolder(target.folderState, articleId, target.folderId);
    folderState = next;
    writeShelfFolderState(next);
    if (target.createdFolder) {
      folderChoice = target.folderId;
      newFolderName = '';
    }
  }

  onMount(() => {
    refreshFolderState();
    try {
      if (!localStorage.getItem(IMPORT_HINT_KEY)) {
        showImportHint = true;
        // Shown once per profile: the user only needs to be told where to click once.
        localStorage.setItem(IMPORT_HINT_KEY, '1');
      }
    } catch {
      showImportHint = true;
    }
  });

  function dismissImportHint() {
    showImportHint = false;
    try {
      localStorage.setItem(IMPORT_HINT_KEY, '1');
    } catch {
      // Storage unavailable: hiding for this mount is enough.
    }
  }

  $effect(() => {
    const token = pickFileSignal;
    if (token === lastPickSignal) return;
    const input = fileInputEl;
    if (!input) return;
    lastPickSignal = token;
    if (token > 0) {
      input.click();
      onPickFileHandled?.();
    }
  });

  const desktop = isDesktopShell();
  let webUrl = $state('');
  let webImporting = $state(false);
  let bookmarkletCopied = $state(false);
  let bookmarkletHint = $state('');
  let appUrl = $derived(typeof window !== 'undefined' ? window.location.href.split('#')[0] : '');
  let bookmarkletHref = $derived(appUrl ? bookmarkletSource(appUrl) : 'javascript:void(0)');

  function textToBlocks(text: string): Block[] {
    return text
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((paragraph) => ({ type: 'p' as const, text: paragraph }));
  }

  async function createReadingText(rawText: string, title: string, importNamespace: 'reading' | 'english') {
    const blocks = textToBlocks(rawText);
    if (blocks.length === 0) throw new Error('请先粘贴要阅读的正文，或选择文件导入。');
    const firstLine = blocks[0].text.slice(0, 60);
    return createArticle({
      title: title.trim() || firstLine || '未命名资料',
      kind: 'text',
      blocks,
      readingNamespace: importNamespace
    });
  }

  function handleQuickPaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    pastedMultiline = text.includes('\n') ? text : '';
  }

  async function handleImportSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (importing) return;
    importError = '';

    const rawText = (showAdvancedImport ? pastedMultiline : pastedMultiline || quickInput).trim();
    if (!rawText) {
      importError = '请先粘贴要阅读的正文，或选择文件导入。';
      return;
    }
    const { target, error } = resolveImportTarget();
    if (!target) {
      importError = error ?? '请检查分类文件夹设置。';
      return;
    }

    importing = true;
    importStatus = '正在导入文本…';
    try {
      const article = await createReadingText(
        rawText,
        showAdvancedImport ? pasteTitle : '',
        target.importNamespace
      );
      commitImportTarget(target, article.id);
      quickInput = '';
      pastedMultiline = '';
      pasteTitle = '';
      showAdvancedImport = false;
      onOpenArticle(article.id, article.lastPage);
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
    const { target, error } = resolveImportTarget();
    if (!target) {
      importError = error ?? '请检查分类文件夹设置。';
      if (fileInputEl) fileInputEl.value = '';
      return;
    }
    importing = true;
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    importStatus = isPdf ? `正在解析 PDF「${file.name}」…` : `正在导入「${file.name}」…`;
    try {
      const article = await importFile(file, { readingNamespace: target.importNamespace });
      commitImportTarget(target, article.id);
      onOpenArticle(article.id, article.lastPage);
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

  async function handleUrlImport() {
    if (webImporting) return;
    const url = webUrl.trim();
    importError = '';
    if (!url) {
      importError = '请先粘贴网页或文件链接，例如 https://example.com/article';
      return;
    }
    const { target, error } = resolveImportTarget();
    if (!target) {
      importError = error ?? '请检查分类文件夹设置。';
      return;
    }
    webImporting = true;
    importStatus = '正在读取链接…';
    try {
      const article = await importFromUrl(url, { readingNamespace: target.importNamespace });
      commitImportTarget(target, article.id);
      webUrl = '';
      onOpenArticle(article.id);
    } catch (err) {
      importError = err instanceof Error ? err.message : '链接导入失败，请检查链接后重试。';
    } finally {
      webImporting = false;
      importStatus = '';
    }
  }

  async function copyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      bookmarkletCopied = true;
      bookmarkletHint =
        '脚本已复制。在书签栏右键「添加网页 / 新建书签」，名称填「导入 Learning OS」，网址粘贴并保存即可。';
      setTimeout(() => (bookmarkletCopied = false), 2200);
    } catch {
      bookmarkletHint = '无法自动写入剪贴板，请直接把「导入 Learning OS」按钮拖到书签栏。';
    }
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
      <p class="drop-title">松开即可导入到阅读空间</p>
      <p class="drop-hint">支持 PDF、Word、PPT、Excel、CSV、TXT、MD、HTML 文件</p>
    </div>
  </div>
{/if}

<section class="import-panel" aria-labelledby="reading-import-heading" data-reading-section="import">
  <header class="import-head">
    <div>
      <h2 id="reading-import-heading">导入资料</h2>
      <p class="import-sub">
        粘贴正文、选择文件或粘贴链接；导入后会出现在阅读空间书架，并可在阅读器里查词、做笔记。
      </p>
    </div>
    <button
      type="button"
      class="btn btn-primary"
      disabled={importing}
      onclick={() => fileInputEl?.click()}
    >
      <Icon name="upload" size={16} />导入文件
    </button>
  </header>

  <div class="folder-picker" data-import-folder>
    <label for="reading-import-folder">
      <Icon name="folder" size={15} />分类文件夹
    </label>
    <select
      id="reading-import-folder"
      value={folderChoice}
      onchange={onFolderChoiceChange}
      disabled={importing}
    >
      <option value="">未分类</option>
      <option value={ENGLISH_FOLDER_ID}>英语资料</option>
      {#each folderState.folders as folder (folder.id)}
        <option value={folder.id}>{folder.name}</option>
      {/each}
      <option value={NEW_FOLDER}>＋新建文件夹…</option>
    </select>
    {#if folderChoice === NEW_FOLDER}
      <label class="sr-only" for="reading-import-new-folder">新文件夹名称</label>
      <input
        id="reading-import-new-folder"
        type="text"
        maxlength="30"
        placeholder="新文件夹名称，例如：期末复习"
        value={newFolderName}
        oninput={onNewFolderInput}
        disabled={importing}
      />
    {/if}
    <span class="folder-picker-hint">{folderHint}</span>
  </div>

  {#if showImportHint}
    <div class="import-hint" role="status" data-import-hint>
      <p>
        点右上角「导入文件」选择文件；也可以直接粘贴正文或网页链接。取消文件选择后仍会留在这个导入页。
      </p>
      <button type="button" class="btn btn-sm" onclick={dismissImportHint}>知道了</button>
    </div>
  {/if}

  <form class="import-wrap tile-card" onsubmit={handleImportSubmit} aria-label="导入阅读资料" data-tour="reading-import-paste">
    {#if !showAdvancedImport}
      <div class="import">
        <label class="sr-only" for="reading-quick-import">粘贴正文</label>
        <input
          id="reading-quick-import"
          type="text"
          placeholder="粘贴要阅读的正文，或拖入文件"
          bind:value={quickInput}
          oninput={() => {
            pastedMultiline = '';
          }}
          onpaste={handleQuickPaste}
          disabled={importing}
        />
        <button type="submit" disabled={importing}>导入文本</button>
      </div>
    {:else}
      <div class="import-expanded">
        <label class="sr-only" for="reading-import-title">文章标题（可选）</label>
        <input
          id="reading-import-title"
          type="text"
          class="field-input"
          placeholder="文章标题（留空自动取首行）"
          bind:value={pasteTitle}
          disabled={importing}
        />
        <label class="sr-only" for="reading-import-textarea">粘贴多段正文</label>
        <textarea
          id="reading-import-textarea"
          class="field-textarea"
          rows="5"
          placeholder="粘贴文章、书摘、论文摘要或多段正文……"
          bind:value={pastedMultiline}
          disabled={importing}
        ></textarea>
        <div class="expanded-actions">
          <button type="submit" class="btn btn-primary" disabled={importing}>
            <Icon name="upload" size={16} />导入文本
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            onclick={() => (showAdvancedImport = false)}
          >
            收起
          </button>
        </div>
      </div>
    {/if}

    <div class="import-sub" data-tour="reading-import-links">
      <input
        bind:this={fileInputEl}
        id="reading-import-file"
        type="file"
        accept=".pdf,.docx,.pptx,.ppt,.xlsx,.csv,.txt,.md,.html,.htm"
        class="sr-only"
        tabindex="-1"
        aria-label="选择 PDF、Word、PPT、Excel、CSV、TXT、MD 或 HTML 文件导入"
        onchange={onFileChange}
      />
      {#if !showAdvancedImport}
        <button
          type="button"
          class="sub-link"
          onclick={() => {
            if (quickInput && !pastedMultiline) pastedMultiline = quickInput;
            showAdvancedImport = true;
          }}
        >
          多段文本
        </button>
      {/if}

      <a class="sub-link" href="#/convert">转换格式</a>
      {#if onGoReview}
        <button
          type="button"
          class="sub-link"
          onmouseenter={() => onPreloadReview?.()}
          onfocus={() => onPreloadReview?.()}
          onclick={onGoReview}
        >
          去复习
        </button>
      {/if}

      <details data-tour="reading-import-web">
        <summary>网页导入</summary>
        <div class="web-import">
          {#if desktop}
            <div class="web-import-label">
              <strong>网页 / 文件链接导入（桌面版）</strong>
              <span>粘贴网页、PDF、DOCX、PPTX、XLSX、CSV、TXT 或 Markdown 链接，由本机读取后放进阅读空间</span>
            </div>
            <div class="web-url-form">
              <label class="sr-only" for="reading-web-url">网页或文件链接</label>
              <input
                id="reading-web-url"
                type="url"
                class="web-url-input"
                placeholder="粘贴链接，例如 https://example.com/article 或 https://example.com/book.pdf"
                autocomplete="off"
                bind:value={webUrl}
                disabled={webImporting}
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleUrlImport();
                  }
                }}
              />
              <button
                type="button"
                class="btn btn-sm btn-primary"
                disabled={webImporting}
                onclick={() => void handleUrlImport()}
              >
                <Icon name="upload" size={14} />{webImporting ? '读取中…' : '导入链接'}
              </button>
            </div>
            <p class="web-import-hint">
              支持网页正文与 PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown 文件链接（HTML 网页最多 8 MB，文件最多 100 MB）。需要登录或付费的内容可能读不到，这时请在浏览器里复制正文，粘贴到上方的文本导入框。旧版浏览器版仍可使用书签导入（见设置 › 网页导入）。
            </p>
          {:else}
            <div class="web-import-label">
              <strong>网页一键导入</strong>
              <span>浏览器版：把按钮拖到浏览器书签栏，读网页时点一下即可导入</span>
            </div>
            <div class="web-import-actions">
              <a
                href={bookmarkletHref}
                class="bookmarklet-pill"
                draggable="true"
                onclick={(e) => {
                  e.preventDefault();
                  void copyBookmarklet();
                }}
              >
                <Icon name="bookmark" size={14} />
                <span>导入 Learning OS</span>
                <span class="bookmarklet-drag-tag">拖到书签栏</span>
              </a>
              <button type="button" class="btn btn-sm" onclick={copyBookmarklet}>
                <Icon name={bookmarkletCopied ? 'check' : 'copy'} size={14} />
                <span>{bookmarkletCopied ? '已复制' : '复制脚本'}</span>
              </button>
              {#if onGoSettings}
                <button
                  type="button"
                  class="sub-link"
                  onmouseenter={() => onPreloadSettings?.()}
                  onfocusin={() => onPreloadSettings?.()}
                  onclick={() => onGoSettings?.('bookmarklet')}
                >
                  安装说明
                </button>
              {:else}
                <a class="sub-link" href="#/settings?tab=bookmarklet">安装说明</a>
              {/if}
            </div>
            {#if bookmarkletHint}
              <p class="web-import-hint" role="status">{bookmarkletHint}</p>
            {:else}
              <p class="web-import-hint">
                旧版浏览器版（通过本机地址打开）可以用书签导入；如果书签没有反应，直接复制网页正文粘贴到上方文本框即可。桌面安装版请使用网页链接导入。
              </p>
            {/if}
          {/if}
        </div>
      </details>
    </div>

    {#if importStatus}
      <div class="import-status" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span>{importStatus}</span>
      </div>
    {/if}

    {#if importError}
      <div class="alert alert-error" role="alert">{importError}</div>
    {/if}
  </form>

  <p class="import-note">
    课程课件请到 <a href="#/spaces">课程空间</a> 导入，会自动归入书架里对应课程的文件夹；上方可选择分类文件夹，新文件夹会随导入创建。英语阅读材料导入后可归入书架「<a href="#/reading?tab=shelf&folder=english">英语资料</a>」文件夹。
  </p>
</section>

<style>
  .import-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .import-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .import-head > div {
    min-width: 0;
    flex: 1 1 260px;
  }

  .import-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .import-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .import-hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 10px 12px;
    border: 1px solid color-mix(in srgb, var(--primary) 26%, transparent);
    border-radius: 12px;
    background: var(--primary-wash, var(--green-wash));
    color: var(--ink);
    font-size: 13px;
    line-height: 1.5;
  }

  .import-hint p {
    margin: 0;
    flex: 1 1 260px;
    min-width: 0;
  }

  .import-hint .btn {
    flex: none;
  }

  .folder-picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 10px 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2, var(--card));
  }

  .folder-picker > label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 650;
    color: var(--ink);
    flex: none;
  }

  .folder-picker select,
  .folder-picker input {
    height: 34px;
    min-width: 0;
    padding: 0 10px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
  }

  .folder-picker select {
    flex: 0 1 180px;
    max-width: 100%;
  }

  .folder-picker input {
    flex: 1 1 170px;
    max-width: 250px;
  }

  .folder-picker select:focus,
  .folder-picker input:focus {
    outline: none;
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 12%, transparent);
  }

  .folder-picker-hint {
    flex: 1 1 190px;
    min-width: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .import-wrap {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px;
    margin: 0;
  }

  .import {
    display: flex;
    gap: 8px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    padding: 8px;
    border-radius: 14px;
    width: 100%;
    min-width: 0;
  }

  .import:focus-within {
    border-color: var(--accent);
  }

  .import input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    font: inherit;
    font-size: 14px;
    padding: 0 10px;
    background: transparent;
    color: var(--ink);
  }

  .import input::placeholder {
    color: var(--ink-3);
  }

  .import button {
    border: 0;
    border-radius: 8px;
    font-size: 14px;
    padding: 8px 14px;
    font-weight: 600;
    color: var(--green-700);
    background: var(--primary-wash);
    flex-shrink: 0;
  }

  .import button:hover:not(:disabled) {
    color: var(--btn-fg);
    background: var(--btn-hover-bg);
  }

  .import-expanded {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .expanded-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .import-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    padding: 0 2px;
  }

  .sub-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    color: var(--ink-2);
    background: transparent;
    border: 0;
    padding: 0;
    text-decoration: none;
  }

  .sub-link:hover {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  summary {
    font-size: 13px;
    color: var(--ink-2);
    cursor: pointer;
  }

  details[open] {
    order: 2;
    width: 100%;
  }

  .web-import {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-card, 11px);
    border: 1px solid var(--color-cyan);
    background: var(--accent-wash);
  }

  .web-import-label {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }

  .web-import-label strong {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .web-import-label span {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .web-import-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .bookmarklet-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 9px 15px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 2px dashed var(--color-cyan);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 700;
    cursor: grab;
    text-decoration: none;
    box-shadow: var(--shadow-soft);
  }

  .bookmarklet-pill :global(svg) {
    color: var(--color-cyan);
  }

  .bookmarklet-drag-tag {
    padding: 2px 7px;
    border-radius: 99px;
    background: var(--color-cyan);
    color: #101010;
    font-size: 11px;
    font-weight: 700;
  }

  .web-import-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .web-url-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .web-url-input {
    flex: 1 1 240px;
    min-width: 0;
    height: 34px;
    padding: 0 11px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
  }

  .web-url-input:focus {
    outline: none;
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 12%, transparent);
  }

  .import-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .import-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .import-note a {
    color: var(--green-700);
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
    background: var(--card);
    border: 2px dashed var(--green-700);
    border-radius: 16px;
    padding: 32px 40px;
    text-align: center;
    color: var(--green-700);
    box-shadow: var(--shadow-card);
    max-width: 100%;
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
    .import-head h2 {
      font-size: 19px;
    }

    .import-wrap {
      padding: 14px;
    }

    .import input {
      padding: 0 5px;
    }

    .import button {
      padding: 8px 10px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }

    .bookmarklet-pill:hover {
      transform: none;
    }
  }
</style>
