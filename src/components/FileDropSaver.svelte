<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { emitArticlesChanged, importFile, listSpaces, type StudySpace } from '../lib';
  import Icon from './Icon.svelte';
  import { parseAppHash } from './ice/host/routes';
  import {
    ENGLISH_FOLDER_ID,
    assignArticleToCustomFolder,
    courseFolderId,
    courseSpaceIdFromFolder,
    createCustomFolder,
    readShelfFolderState,
    writeShelfFolderState,
    type ShelfFolderState
  } from './reading/shelfFolders';

  interface Props {
    onNavigate?: (hash: string) => void;
  }

  let { onNavigate }: Props = $props();

  const NEW_FOLDER = '__new';
  const SPACE_PREFIX = 'space:';
  const SUPPORTED_EXTS = new Set([
    '.pdf',
    '.docx',
    '.pptx',
    '.ppt',
    '.xlsx',
    '.csv',
    '.txt',
    '.md',
    '.html',
    '.htm'
  ]);

  interface SaveTarget {
    folderState: ShelfFolderState;
    customFolderId: string | null;
    namespace?: 'reading' | 'english';
    spaceId?: string;
    label: string;
    destination: string;
  }

  let dragDepth = $state(0);
  let dialogOpen = $state(false);
  let dropNotice = $state('');
  let internalDrag = false;
  let phase = $state<'form' | 'done'>('form');
  let pendingFiles = $state<File[]>([]);
  let folderState = $state<ShelfFolderState>({ folders: [], assignments: {} });
  let spaces = $state<StudySpace[]>([]);
  let folderChoice = $state('');
  let newFolderName = $state('');
  let saving = $state(false);
  let saveStatus = $state('');
  let saveError = $state('');
  let saveErrors = $state<string[]>([]);
  let savedTitles = $state<string[]>([]);
  let savedFolderLabel = $state('');
  let savedDestination = $state('/reading?tab=shelf');
  let folderSelectEl = $state<HTMLSelectElement | null>(null);
  let newFolderInputEl = $state<HTMLInputElement | null>(null);

  let folderHint = $derived.by(() => {
    if (folderChoice === NEW_FOLDER) return '保存时会创建这个文件夹，并把拖入的文件归入其中';
    if (folderChoice === ENGLISH_FOLDER_ID) return '保存到书架「英语资料」文件夹';
    if (folderChoice.startsWith(SPACE_PREFIX)) {
      const space = spaces.find((item) => item.id === folderChoice.slice(SPACE_PREFIX.length));
      return space ? `保存到课程资料「${space.name}」` : '请选择课程文件夹';
    }
    if (folderChoice) {
      const folder = folderState.folders.find((item) => item.id === folderChoice);
      return folder ? `保存到「${folder.name}」文件夹` : '保存到所选文件夹';
    }
    return '保存到书架「未分类」，之后可在书架里随时移动';
  });

  function extOf(name: string): string {
    const idx = name.lastIndexOf('.');
    return idx >= 0 ? name.slice(idx).toLowerCase() : '';
  }

  function isSupportedFile(name: string): boolean {
    return SUPPORTED_EXTS.has(extOf(name));
  }

  function extLabel(name: string): string {
    const ext = extOf(name).replace('.', '').toUpperCase();
    return (ext || 'FILE').slice(0, 5);
  }

  function formatSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function defaultChoiceForLocation(): string {
    if (typeof window === 'undefined') return '';
    let route;
    try {
      route = parseAppHash(window.location.hash || '#/');
    } catch {
      return '';
    }
    if (route.name === 'reading') {
      const folder = route.folder;
      if (!folder) return '';
      if (folder === ENGLISH_FOLDER_ID) return ENGLISH_FOLDER_ID;
      const spaceId = courseSpaceIdFromFolder(folder);
      if (spaceId) return `${SPACE_PREFIX}${spaceId}`;
      return folder;
    }
    if (route.name === 'space-detail') return `${SPACE_PREFIX}${route.id}`;
    return '';
  }

  function initialChoice(state: ShelfFolderState): string {
    const raw = defaultChoiceForLocation();
    if (!raw) return '';
    if (raw === ENGLISH_FOLDER_ID || raw.startsWith(SPACE_PREFIX)) return raw;
    return state.folders.some((folder) => folder.id === raw) ? raw : '';
  }

  async function openForFiles(dropped: File[]) {
    if (dropped.length === 0) return;
    const state = readShelfFolderState();
    dropNotice = '';
    pendingFiles = dropped;
    folderState = state;
    spaces = [];
    phase = 'form';
    savedTitles = [];
    saveErrors = [];
    saveError = '';
    saveStatus = '';
    newFolderName = '';
    folderChoice = initialChoice(state);
    dialogOpen = true;
    await tick();
    folderSelectEl?.focus();
    try {
      spaces = await listSpaces();
    } catch {
      spaces = [];
    }
    if (folderChoice.startsWith(SPACE_PREFIX)) {
      const spaceId = folderChoice.slice(SPACE_PREFIX.length);
      if (!spaces.some((space) => space.id === spaceId)) folderChoice = '';
    }
  }

  async function onFolderChoiceChange(event: Event) {
    folderChoice = (event.currentTarget as HTMLSelectElement).value;
    saveError = '';
    if (folderChoice === NEW_FOLDER) {
      await tick();
      newFolderInputEl?.focus();
    }
  }

  function resolveTarget(): { target?: SaveTarget; error?: string } {
    const state = readShelfFolderState();
    if (folderChoice === NEW_FOLDER) {
      const created = createCustomFolder(state, newFolderName);
      if (created.error || !created.folder) {
        return { error: created.error ?? '创建文件夹失败，请重试。' };
      }
      return {
        target: {
          folderState: created.state,
          customFolderId: created.folder.id,
          namespace: 'reading',
          label: `「${created.folder.name}」`,
          destination: `/reading?tab=shelf&folder=${encodeURIComponent(created.folder.id)}`
        }
      };
    }
    if (folderChoice === ENGLISH_FOLDER_ID) {
      return {
        target: {
          folderState: state,
          customFolderId: null,
          namespace: 'english',
          label: '「英语资料」',
          destination: '/reading?tab=shelf&folder=english'
        }
      };
    }
    if (folderChoice.startsWith(SPACE_PREFIX)) {
      const spaceId = folderChoice.slice(SPACE_PREFIX.length);
      const space = spaces.find((item) => item.id === spaceId);
      if (!space) return { error: '所选课程文件夹已不存在，请重新选择。' };
      return {
        target: {
          folderState: state,
          customFolderId: null,
          spaceId,
          label: `课程「${space.name}」`,
          destination: `/reading?tab=shelf&folder=${encodeURIComponent(courseFolderId(spaceId))}`
        }
      };
    }
    if (folderChoice) {
      const folder = state.folders.find((item) => item.id === folderChoice);
      if (!folder) return { error: '所选文件夹已不存在，请重新选择。' };
      return {
        target: {
          folderState: state,
          customFolderId: folder.id,
          namespace: folder.purpose === 'english' ? 'english' : 'reading',
          label: `「${folder.name}」`,
          destination: `/reading?tab=shelf&folder=${encodeURIComponent(folder.id)}`
        }
      };
    }
    return {
      target: {
        folderState: state,
        customFolderId: null,
        namespace: 'reading',
        label: '「未分类」',
        destination: '/reading?tab=shelf'
      }
    };
  }

  async function saveFiles() {
    if (saving || pendingFiles.length === 0) return;
    saveError = '';
    saveErrors = [];
    saveStatus = '';
    const { target, error } = resolveTarget();
    if (!target) {
      saveError = error ?? '请检查文件夹设置。';
      return;
    }
    saving = true;
    let state = target.folderState;
    const titles: string[] = [];
    const errors: string[] = [];
    try {
      for (let i = 0; i < pendingFiles.length; i++) {
        const file = pendingFiles[i];
        saveStatus = `正在保存 ${i + 1}/${pendingFiles.length}：${file.name}`;
        try {
          const article = await importFile(file, {
            ...(target.namespace ? { readingNamespace: target.namespace } : {}),
            ...(target.spaceId ? { spaceId: target.spaceId } : {sourceType: 'article' as const})
          });
          if (target.customFolderId) {
            state = assignArticleToCustomFolder(state, article.id, target.customFolderId);
          }
          titles.push(article.title);
        } catch (err) {
          const message = err instanceof Error && err.message ? err.message : '导入失败';
          errors.push(`${file.name}：${message}`);
        }
      }
      if (titles.length > 0 && target.customFolderId) {
        writeShelfFolderState(state);
        emitArticlesChanged();
      }
      if (titles.length > 0) {
        folderState = state;
        savedTitles = titles;
        saveErrors = errors;
        savedFolderLabel = target.label;
        savedDestination = target.destination;
        phase = 'done';
      } else {
        folderState = readShelfFolderState();
        saveErrors = errors;
        saveError = '文件没有保存成功，请查看原因后重试。';
      }
    } finally {
      saving = false;
      saveStatus = '';
    }
  }

  function closeDialog() {
    if (saving) return;
    dialogOpen = false;
    dragDepth = 0;
    pendingFiles = [];
    phase = 'form';
    saveError = '';
    saveStatus = '';
    saveErrors = [];
  }

  function goToShelf() {
    const destination = savedDestination;
    closeDialog();
    if (onNavigate) onNavigate(destination);
    else if (typeof window !== 'undefined') window.location.hash = `#${destination}`;
  }

  const TEXT_DRAG_TYPES = new Set(['text/plain', 'text/html', 'text/uri-list', 'text/rtf']);

  function isFileDrag(event: DragEvent): boolean {
    if (internalDrag) return false;
    const dt = event.dataTransfer;
    if (!dt) return false;
    const types = dt.types ? Array.from(dt.types as ArrayLike<string>) : [];
    if (types.includes('Files')) return true;
    if (dt.files && dt.files.length > 0) return true;
    if (types.length === 0) return true;
    return !types.some((type) => TEXT_DRAG_TYPES.has(type));
  }

  function extractFiles(event: DragEvent): File[] {
    const dt = event.dataTransfer;
    if (!dt) return [];
    const list = dt.files ? Array.from(dt.files) : [];
    if (list.length > 0) return list;
    const items = dt.items ? Array.from(dt.items as ArrayLike<DataTransferItem>) : [];
    const fromItems: File[] = [];
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file) fromItems.push(file);
    }
    return fromItems;
  }

  function onDragStart() {
    internalDrag = true;
  }

  function onDragEnd() {
    internalDrag = false;
    dragDepth = 0;
  }

  function onDragEnter(event: DragEvent) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (!dialogOpen) dragDepth += 1;
  }

  function onDragOver(event: DragEvent) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function onDragLeave(event: DragEvent) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    dragDepth = Math.max(0, dragDepth - 1);
  }

  function onDrop(event: DragEvent) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    dragDepth = 0;
    if (dialogOpen) return;
    const list = extractFiles(event);
    if (list.length > 0) {
      void openForFiles(list);
    } else {
      dropNotice = '没有收到拖入的文件内容。请重试，或先在聊天软件里「另存为」本地文件后再拖入。';
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || saving) return;
    if (dropNotice) {
      event.preventDefault();
      dropNotice = '';
      return;
    }
    if (!dialogOpen) return;
    event.preventDefault();
    closeDialog();
  }

  onMount(() => {
    window.addEventListener('dragstart', onDragStart, true);
    window.addEventListener('dragend', onDragEnd, true);
    window.addEventListener('dragenter', onDragEnter, true);
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('dragleave', onDragLeave, true);
    window.addEventListener('drop', onDrop, true);
    window.addEventListener('keydown', onKeydown);
    return () => {
      window.removeEventListener('dragstart', onDragStart, true);
      window.removeEventListener('dragend', onDragEnd, true);
      window.removeEventListener('dragenter', onDragEnter, true);
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('dragleave', onDragLeave, true);
      window.removeEventListener('drop', onDrop, true);
      window.removeEventListener('keydown', onKeydown);
    };
  });
</script>

{#if dragDepth > 0 && !dialogOpen}
  <div class="drop-overlay" aria-live="polite">
    <div class="drop-box">
      <Icon name="upload" size={30} />
      <p class="drop-title">松开即可保存文件</p>
      <p class="drop-hint">支持 PDF、Word、PPT、Excel、CSV、TXT、MD、HTML，松开后选择文件夹</p>
    </div>
  </div>
{/if}

{#if dropNotice}
  <div class="dialog-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="file-drop-error-title" data-file-drop-error>
    <div class="backdrop-hit"></div>
    <div class="save-dialog tile-card">
      <div class="dialog-head">
        <div class="dialog-head-copy">
          <h3 id="file-drop-error-title">没有读取到拖入的文件</h3>
          <p class="dialog-sub">{dropNotice}</p>
        </div>
      </div>
      <div class="dialog-foot">
        <span class="foot-hint">也可以点击页面里的导入按钮选择本地文件</span>
        <div class="foot-btns">
          <button type="button" class="btn btn-primary btn-sm" onclick={() => (dropNotice = '')}>
            知道了
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if dialogOpen}
  <div class="dialog-backdrop">
    <button
      type="button"
      class="backdrop-hit"
      aria-label="取消保存"
      onclick={closeDialog}
      disabled={saving}
    ></button>
    <div
      class="save-dialog tile-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="file-drop-save-title"
      data-file-drop-dialog
    >
      {#if phase === 'form'}
        <div class="dialog-head">
          <div class="dialog-head-copy">
            <h3 id="file-drop-save-title">保存拖入的文件</h3>
            <p class="dialog-sub">共 {pendingFiles.length} 个文件，选择要保存到的文件夹。</p>
          </div>
          <button
            type="button"
            class="icon-btn"
            aria-label="关闭"
            onclick={closeDialog}
            disabled={saving}
          >
            <Icon name="close" size={17} />
          </button>
        </div>

        <ul class="file-list" aria-label="待保存文件">
          {#each pendingFiles as file, index (index)}
            <li class="file-row">
              <span class="file-ext" aria-hidden="true">{extLabel(file.name)}</span>
              <span class="file-name" title={file.name}>{file.name}</span>
              {#if !isSupportedFile(file.name)}
                <span class="file-badge is-warn">暂不支持</span>
              {:else if formatSize(file.size)}
                <span class="file-size">{formatSize(file.size)}</span>
              {/if}
            </li>
          {/each}
        </ul>

        <div class="folder-picker">
          <label for="file-drop-folder">
            <Icon name="folder" size={15} />保存到文件夹
          </label>
          <div class="folder-controls">
            <select
              id="file-drop-folder"
              bind:this={folderSelectEl}
              value={folderChoice}
              onchange={onFolderChoiceChange}
              disabled={saving}
            >
              <option value="">未分类（书架首页）</option>
              <option value={ENGLISH_FOLDER_ID}>英语资料</option>
              {#if spaces.length > 0}
                <optgroup label="课程资料">
                  {#each spaces as space (space.id)}
                    <option value={`${SPACE_PREFIX}${space.id}`}>{space.name}</option>
                  {/each}
                </optgroup>
              {/if}
              {#if folderState.folders.length > 0}
                <optgroup label="我的文件夹">
                  {#each folderState.folders as folder (folder.id)}
                    <option value={folder.id}>{folder.name}</option>
                  {/each}
                </optgroup>
              {/if}
              <option value={NEW_FOLDER}>＋新建文件夹…</option>
            </select>
            {#if folderChoice === NEW_FOLDER}
              <label class="sr-only" for="file-drop-new-folder">新文件夹名称</label>
              <input
                id="file-drop-new-folder"
                bind:this={newFolderInputEl}
                type="text"
                maxlength="30"
                placeholder="新文件夹名称，例如：期末复习"
                bind:value={newFolderName}
                oninput={() => (saveError = '')}
                onkeydown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void saveFiles();
                  }
                }}
                disabled={saving}
              />
            {/if}
          </div>
          <span class="folder-hint">{folderHint}</span>
        </div>

        {#if saving && saveStatus}
          <div class="save-status" role="status">
            <span class="spinner" aria-hidden="true"></span>
            <span>{saveStatus}</span>
          </div>
        {/if}

        {#if saveError}
          <div class="alert alert-error" role="alert">{saveError}</div>
        {/if}

        {#if saveErrors.length > 0}
          <ul class="error-list" role="alert" aria-label="保存失败的文件">
            {#each saveErrors as message (message)}
              <li>{message}</li>
            {/each}
          </ul>
        {/if}

        <div class="dialog-foot">
          <span class="foot-hint">保存后可随时在书架里移动或重命名文件夹</span>
          <div class="foot-btns">
            <button type="button" class="btn btn-sm" onclick={closeDialog} disabled={saving}>
              取消
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onclick={() => void saveFiles()}
              disabled={saving || pendingFiles.length === 0}
            >
              <Icon name="upload" size={15} />
              {saving ? '保存中…' : `保存 ${pendingFiles.length} 个文件`}
            </button>
          </div>
        </div>
      {:else}
        <div class="dialog-head">
          <div class="dialog-head-copy">
            <h3 id="file-drop-save-title"><Icon name="check" size={18} />已保存</h3>
            <p class="dialog-sub">
              已保存 {savedTitles.length} 个文件到{savedFolderLabel}。
            </p>
          </div>
          <button type="button" class="icon-btn" aria-label="关闭" onclick={closeDialog}>
            <Icon name="close" size={17} />
          </button>
        </div>

        <ul class="file-list" aria-label="已保存文件">
          {#each savedTitles as title, index (index)}
            <li class="file-row is-saved">
              <span class="file-check" aria-hidden="true"><Icon name="check" size={13} /></span>
              <span class="file-name" title={title}>{title}</span>
            </li>
          {/each}
        </ul>

        {#if saveErrors.length > 0}
          <div class="error-box" role="alert">
            <strong>以下 {saveErrors.length} 个文件未保存：</strong>
            <ul class="error-list">
              {#each saveErrors as message (message)}
                <li>{message}</li>
              {/each}
            </ul>
          </div>
        {/if}

        <div class="dialog-foot">
          <span class="foot-hint">{folderChoice.startsWith(SPACE_PREFIX) ? '资料已同步到课程页和阅读书架' : '文件已放进书架，可继续拖入其他文件'}</span>
          <div class="foot-btns">
            <button type="button" class="btn btn-sm" onclick={goToShelf}>
              <Icon name="library" size={15} />在书架中查看
            </button>
            <button type="button" class="btn btn-primary btn-sm" onclick={closeDialog}>
              <Icon name="check" size={15} />完成
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .drop-overlay {
    position: fixed;
    inset: 0;
    z-index: 78;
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
    padding: 30px 38px;
    text-align: center;
    color: var(--green-700);
    box-shadow: var(--shadow-card);
    max-width: min(520px, 100%);
  }

  .drop-title {
    margin: 10px 0 4px;
    font-size: 17px;
    font-weight: 650;
    color: var(--ink);
  }

  .drop-hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 79;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .backdrop-hit {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
    border: 0;
    padding: 0;
    cursor: default;
  }

  .save-dialog {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 560px;
    max-height: min(84vh, 680px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 22px;
    box-shadow: var(--shadow-card);
    text-align: left;
  }

  .dialog-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .dialog-head-copy {
    min-width: 0;
    flex: 1;
  }

  .dialog-head h3 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-display);
    font-size: 18px;
    color: var(--ink);
  }

  .dialog-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .icon-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .file-list {
    list-style: none;
    margin: 0;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 46px;
    max-height: 210px;
    overflow-y: auto;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .file-row {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 6px 8px;
    border-radius: 9px;
    font-size: 13px;
  }

  .file-row.is-saved {
    padding-left: 4px;
  }

  .file-ext {
    flex: none;
    min-width: 38px;
    padding: 3px 6px;
    border-radius: 6px;
    background: var(--accent-wash, var(--primary-wash, var(--green-wash)));
    color: var(--green-700);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-align: center;
  }

  .file-check {
    flex: none;
    width: 22px;
    height: 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: var(--green-wash);
    color: var(--green-700);
  }

  .file-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink);
    font-weight: 550;
  }

  .file-size {
    flex: none;
    font-size: 11.5px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .file-badge {
    flex: none;
    padding: 2px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 650;
  }

  .file-badge.is-warn {
    background: var(--danger-wash, #fdecea);
    color: var(--danger, #b3261e);
  }

  .folder-picker {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .folder-picker > label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 650;
    color: var(--ink);
  }

  .folder-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .folder-controls select,
  .folder-controls input {
    height: 36px;
    min-width: 0;
    padding: 0 10px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
  }

  .folder-controls select {
    flex: 1 1 200px;
    max-width: 100%;
  }

  .folder-controls input {
    flex: 1 1 180px;
    max-width: 100%;
  }

  .folder-controls select:focus,
  .folder-controls input:focus {
    outline: none;
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 12%, transparent);
  }

  .folder-hint {
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .save-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .spinner {
    flex: none;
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

  .error-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--danger, #b3261e);
    overflow-wrap: anywhere;
  }

  .error-box {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--danger-wash, #fdecea);
    font-size: 12.5px;
    color: var(--danger, #b3261e);
  }

  .error-box strong {
    display: block;
    margin-bottom: 4px;
  }

  .dialog-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  .foot-hint {
    flex: 1 1 180px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-3);
    line-height: 1.45;
  }

  .foot-btns {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-left: auto;
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
</style>
