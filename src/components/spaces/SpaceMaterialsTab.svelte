<script lang="ts">
  import { atlasDialog } from '../atlasDialog';
  import MissingOriginal from '../MissingOriginal.svelte';
  let repairId = $state('');
  import {
    deleteArticle,
    importFile,
    ImportError,
    MAX_IMPORT_LABEL,
    listArticles,
    onArticlesChanged,
    updateArticleMeta,
    type ArticleKind,
    type ArticleSummary,
    type MaterialSourceType,
    type MaterialStudyStatus
  } from '../../lib';
  import { formatRelativeTime } from '../format';
  import {
    fallbackDisplayCount,
    formatDisplayCount,
    readingProgressForDisplay as readingProgress,
    resolveDisplayCounts,
    type DisplayCount
  } from '../reader/materialText';
  import Icon from '../Icon.svelte';
  import StudyBrowserPanel from '../study-browser/StudyBrowserPanel.svelte';
  import { browserTaskIdFor } from '../study-browser/task';

  interface Props {
    spaceId: string;
    onOpenArticle: (id: string, page?: number) => void;
    browserRequest?: number;
  }

  let { spaceId, onOpenArticle, browserRequest = 0 }: Props = $props();
  let showBrowser = $state(false);
  $effect(() => {
    if (browserRequest > 0) showBrowser = true;
  });

  const SOURCE_OPTIONS: Array<{ value: MaterialSourceType; label: string }> = [
    { value: 'textbook', label: '教材' },
    { value: 'slides', label: '讲义' },
    { value: 'notes', label: '笔记' },
    { value: 'exercise', label: '习题' },
    { value: 'article', label: '文章' },
    { value: 'other', label: '其他' }
  ];

  const STATUS_OPTIONS: Array<{ value: MaterialStudyStatus; label: string }> = [
    { value: 'not_started', label: '未标记' },
    { value: 'in_progress', label: '学习中' },
    { value: 'completed', label: '已学习' }
  ];

  const KIND_LABELS: Record<ArticleKind, string> = {
    web: '网页',
    html: '网页',
    pdf: 'PDF',
    image: '图片',
    text: '文本',
    sample: '示例',
    docx: 'DOCX',
    pptx: 'PPTX',
    xlsx: 'XLSX',
    csv: 'CSV',
    markdown: 'MD'
  };

  let materials = $state<ArticleSummary[]>([]);
  let loading = $state(true);
  let sourceFilter = $state<MaterialSourceType | 'all'>('all');
  let statusFilter = $state<MaterialStudyStatus | 'all'>('all');
  let search = $state('');

  // Upload state
  let uploadSourceType = $state<MaterialSourceType>('textbook');
  let uploading = $state(false);
  let uploadMessage = $state('');
  let uploadError = $state('');
  let importedItems = $state<Array<{ id: string; title: string; lastPage?: number }>>([]);
  let multiImport = $state(false);
  let dragOver = $state(false);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let displayCounts = $state<Record<string, DisplayCount>>({});

  // Link existing library materials modal
  let showLinkModal = $state(false);
  let libraryCandidates = $state<ArticleSummary[]>([]);
  let candidateCounts = $state<Record<string, DisplayCount>>({});
  let loadingCandidates = $state(false);
  let showOtherSpaces = $state(false);
  let linkSearch = $state('');
  let selectedLinkIds = $state<Set<string>>(new Set());
  let linkSourceType = $state<MaterialSourceType>('article');
  let linking = $state(false);

  // Per-item busy & delete confirm
  let busyIds = $state<Set<string>>(new Set());
  let confirmingDeleteId = $state<string | null>(null);
  let actionMessage = $state('');

  /** Manual study status only; reading progress is shown separately as a reading record. */
  function effectiveStatus(article: ArticleSummary): MaterialStudyStatus {
    return article.studyStatus ?? 'not_started';
  }

  function readingRecordLabel(article: ArticleSummary): string {
    const pct = Math.round(readingProgress(article) * 100);
    if (pct <= 0) return '未读';
    if (pct >= 99) return '已读完';
    return `读到 ${pct}%`;
  }

  function materialCountLabel(article: ArticleSummary): string {
    return formatDisplayCount(displayCounts[article.id] ?? fallbackDisplayCount(article.wordCount));
  }

  function effectiveSource(article: ArticleSummary): MaterialSourceType {
    if (article.sourceType) return article.sourceType;
    if (article.kind === 'pptx') return 'slides';
    if (article.kind === 'web') return 'article';
    return 'other';
  }

  function sourceLabel(type?: MaterialSourceType): string {
    return SOURCE_OPTIONS.find((item) => item.value === type)?.label ?? '其他';
  }

  function statusLabel(status: MaterialStudyStatus): string {
    return STATUS_OPTIONS.find((item) => item.value === status)?.label ?? '未标记';
  }

  function alignedCopyLabel(article: ArticleSummary): string | null {
    const kind = article.sourceArticleId ? '对齐译本' : '对齐译文';
    if (article.alignedPages && article.alignedPages.length > 0) {
      const done = article.alignedPages.filter((p) => p.status === 'done').length;
      return `${kind} · ${done}/${article.alignedPages.length} 页`;
    }
    if (article.sourceArticleId) {
      return '对齐译本';
    }
    return null;
  }

  async function refresh() {
    const list = await listArticles({ spaceId });
    materials = list;
    loading = false;
    void resolveDisplayCounts(list).then((map) => {
      displayCounts = map;
    });
  }

  $effect(() => {
    const currentSpace = spaceId;
    if (!currentSpace) return;
    loading = true;
    void refresh();
    const unsub = onArticlesChanged(() => {
      void refresh();
    });
    return unsub;
  });

  let stats = $derived.by(() => {
    let completed = 0;
    let inProgress = 0;
    let notStarted = 0;
    for (const item of materials) {
      const st = effectiveStatus(item);
      if (st === 'completed') completed++;
      else if (st === 'in_progress') inProgress++;
      else notStarted++;
    }
    const total = materials.length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, inProgress, notStarted, rate };
  });

  let filteredMaterials = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((item) => {
      if (sourceFilter !== 'all' && effectiveSource(item) !== sourceFilter) return false;
      if (statusFilter !== 'all' && effectiveStatus(item) !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.source?.toLowerCase().includes(q) ?? false) ||
        (item.siteName?.toLowerCase().includes(q) ?? false)
      );
    });
  });

  let filteredCandidates = $derived.by(() => {
    const q = linkSearch.trim().toLowerCase();
    return libraryCandidates.filter((item) => {
      if (item.spaceId === spaceId) return false;
      if (!showOtherSpaces && item.spaceId) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.source?.toLowerCase().includes(q) ?? false)
      );
    });
  });

  function setBusy(id: string, busy: boolean) {
    const next = new Set(busyIds);
    if (busy) next.add(id);
    else next.delete(id);
    busyIds = next;
  }

  async function handleFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0 || uploading) return;
    uploading = true;
    uploadError = '';
    uploadMessage = '';
    importedItems = [];
    multiImport = list.length > 1;
    const wasEmpty = materials.length === 0;
    let successCount = 0;
    const imported: Array<{ id: string; title: string; lastPage?: number }> = [];
    const errors: string[] = [];

    try {
      for (const file of list) {
        try {
          const article = await importFile(file, {
            spaceId,
            sourceType: uploadSourceType
          });
          imported.push({ id: article.id, title: article.title, lastPage: article.lastPage });
          successCount++;
        } catch (err) {
          const msg =
            err instanceof ImportError
              ? err.message
              : err instanceof Error
                ? err.message
                : '导入失败';
          errors.push(`${file.name}：${msg}`);
        }
      }
      const errorText = errors.length > 0 ? errors.join('；') : '';
      if (successCount > 0) {
        importedItems = imported;
        uploadMessage = `已成功导入 ${successCount} 份资料到本课程。`;
        // Publish the success notice and any partial-failure details in the same update, so a
        // partial import never appears completely successful while listArticles() is refreshing.
        uploadError = errorText;
        await refresh();
        if (list.length === 1 && successCount === 1 && wasEmpty) {
          onOpenArticle(imported[0].id, imported[0].lastPage);
        }
      } else if (errorText) {
        uploadError = errorText;
      }
    } finally {
      uploading = false;
      if (fileInputEl) fileInputEl.value = '';
    }
  }

  function onFileInputChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void handleFiles(input.files);
    }
  }

  function onDropFiles(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      void handleFiles(files);
    }
  }

  async function openLinkModal() {
    showLinkModal = true;
    loadingCandidates = true;
    linkSearch = '';
    selectedLinkIds = new Set();
    candidateCounts = {};
    try {
      libraryCandidates = await listArticles();
      const list = libraryCandidates;
      void resolveDisplayCounts(list).then((map) => {
        candidateCounts = map;
      });
    } finally {
      loadingCandidates = false;
    }
  }

  function toggleLinkCandidate(id: string) {
    const next = new Set(selectedLinkIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedLinkIds = next;
  }

  async function confirmLinkMaterials() {
    if (selectedLinkIds.size === 0 || linking) return;
    linking = true;
    try {
      const ids = Array.from(selectedLinkIds);
      for (const id of ids) {
        await updateArticleMeta(id, {
          spaceId,
          sourceType: linkSourceType
        });
      }
      actionMessage = `已将 ${ids.length} 份书架材料关联到本课程。`;
      showLinkModal = false;
      await refresh();
    } finally {
      linking = false;
    }
  }

  async function handleSourceChange(id: string, value: string) {
    setBusy(id, true);
    try {
      await updateArticleMeta(id, { sourceType: value as MaterialSourceType });
    } finally {
      setBusy(id, false);
    }
  }

  async function handleStatusChange(id: string, value: string) {
    setBusy(id, true);
    try {
      await updateArticleMeta(id, { studyStatus: value as MaterialStudyStatus });
    } finally {
      setBusy(id, false);
    }
  }

  async function handleDetach(article: ArticleSummary) {
    setBusy(article.id, true);
    try {
      await updateArticleMeta(article.id, { spaceId: '' });
      actionMessage = `已将《${article.title}》移出本课程（仍保留在通用书架）。`;
    } finally {
      setBusy(article.id, false);
    }
  }

  async function handleTrash(article: ArticleSummary) {
    setBusy(article.id, true);
    try {
      await deleteArticle(article.id);
      confirmingDeleteId = null;
      actionMessage = `已将《${article.title}》移入回收站，30 天内可在设置中恢复。`;
    } finally {
      setBusy(article.id, false);
    }
  }
</script>

<div class="materials-tab" data-tour="space-materials">
  <!-- 三态进度总览（空课只保留操作工具，收起零值统计） -->
  <section class="stats-banner tile-card" class:is-empty={materials.length === 0} aria-label="资料学习进度统计" data-tour="space-materials-stats">
    <div class="stats-top">
      <div>
        <h2 class="section-title">{materials.length === 0 ? '给这门课添加第一份资料' : '资料学习进度'}</h2>
        <p class="section-desc">
          {#if materials.length === 0}
            上传教材、讲义或笔记，或从书架关联已有材料。
          {:else}
            共 {stats.total} 份学习材料 · 完成率 <strong>{stats.rate}%</strong>
          {/if}
        </p>
      </div>
      <div class="stats-actions">
        <a href="#/convert" class="btn btn-sm btn-ghost"><Icon name="convert" size={16} />转换格式</a>
        <button type="button" class="btn btn-sm" onclick={openLinkModal}>
          <Icon name="library" size={15} />
          从书架关联材料
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={uploading}
          onclick={() => fileInputEl?.click()}
        >
          <Icon name="upload" size={15} />
          {uploading ? '导入中…' : '上传新资料'}
        </button>
        <button
          type="button"
          class="btn btn-sm"
          aria-expanded={showBrowser}
          onclick={() => (showBrowser = !showBrowser)}
        >
          <Icon name="compass" size={15} />
          {showBrowser ? '收起网页资料' : '浏览网页资料'}
        </button>
      </div>
    </div>

    {#if showBrowser}
      <section class="materials-browser" aria-label="课程网页资料" data-tour="space-materials-browser">
        <StudyBrowserPanel
          taskId={browserTaskIdFor({ spaceId })}
          {spaceId}
          spaceName="当前课程"
          {onOpenArticle}
          onClose={() => (showBrowser = false)}
        />
      </section>
    {/if}

    {#if materials.length > 0}
      <div class="progress-track" aria-hidden="true">
        <div class="progress-fill is-completed" style="width: {stats.total ? (stats.completed / stats.total) * 100 : 0}%"></div>
        <div class="progress-fill is-progress" style="width: {stats.total ? (stats.inProgress / stats.total) * 100 : 0}%"></div>
      </div>

      <div class="stat-pills" role="group" aria-label="按学习状态筛选">
        <button
          type="button"
          class="stat-pill"
          class:is-active={statusFilter === 'all'}
          onclick={() => (statusFilter = 'all')}
        >
          <span class="pill-label">全部</span>
          <strong class="pill-num">{stats.total}</strong>
        </button>
        <button
          type="button"
          class="stat-pill is-done"
          class:is-active={statusFilter === 'completed'}
          onclick={() => (statusFilter = statusFilter === 'completed' ? 'all' : 'completed')}
        >
          <span class="dot"></span>
          <span class="pill-label">已学习</span>
          <strong class="pill-num">{stats.completed}</strong>
        </button>
        <button
          type="button"
          class="stat-pill is-doing"
          class:is-active={statusFilter === 'in_progress'}
          onclick={() => (statusFilter = statusFilter === 'in_progress' ? 'all' : 'in_progress')}
        >
          <span class="dot"></span>
          <span class="pill-label">学习中</span>
          <strong class="pill-num">{stats.inProgress}</strong>
        </button>
        <button
          type="button"
          class="stat-pill is-todo"
          class:is-active={statusFilter === 'not_started'}
          onclick={() => (statusFilter = statusFilter === 'not_started' ? 'all' : 'not_started')}
        >
          <span class="dot"></span>
          <span class="pill-label">未标记</span>
          <strong class="pill-num">{stats.notStarted}</strong>
        </button>
      </div>
    {/if}
  </section>

  <!-- 拖拽上传区 -->
  <div
    class="dropzone"
    class:is-over={dragOver}
    role="region"
    aria-label="拖拽上传课程资料"
    ondragover={(e) => {
      e.preventDefault();
      dragOver = true;
    }}
    ondragleave={() => (dragOver = false)}
    ondrop={onDropFiles}
  >
    <input
      bind:this={fileInputEl}
      type="file"
      class="sr-only"
      multiple
      accept=".pdf,.docx,.pptx,.ppt,.xlsx,.csv,.md,.txt,.html,.htm"
      onchange={onFileInputChange}
    />
    <div class="dropzone-left">
      <span class="dropzone-icon" aria-hidden="true">
        <Icon name="upload" size={18} />
      </span>
      <div>
        <div class="dropzone-title">拖拽文件到此处，或点击上传到本课程</div>
        <div class="dropzone-sub">支持 PDF、PPT/PPTX、DOCX、XLSX、CSV、Markdown、TXT、HTML（单文件 ≤ {MAX_IMPORT_LABEL}）</div>
      </div>
    </div>
    <div class="dropzone-right">
      <label class="inline-label" for="upload-source-type">归类为</label>
      <select
        id="upload-source-type"
        class="field-select compact-select"
        bind:value={uploadSourceType}
      >
        {#each SOURCE_OPTIONS as opt}
          <option value={opt.value}>{opt.label}</option>
        {/each}
      </select>
      <button
        type="button"
        class="btn btn-sm"
        disabled={uploading}
        onclick={() => fileInputEl?.click()}
      ><Icon name="upload" size={16} />
        选择文件
      </button>
    </div>
  </div>

  {#if uploadMessage}
    <div class="alert alert-success import-result" role="status">
      <div class="import-result-head">
        <span>{uploadMessage}</span>
        {#if multiImport && importedItems.length > 0}
          <button
            type="button"
            class="btn btn-primary btn-sm"
            onclick={() => onOpenArticle(importedItems[0].id, importedItems[0].lastPage)}
          >
            <Icon name="play" size={13} />
            打开第一份
          </button>
        {/if}
      </div>
      {#if multiImport && importedItems.length > 0}
        <ul class="import-result-list" aria-label="刚导入的资料">
          {#each importedItems as item (item.id)}
            <li>
              <button
                type="button"
                class="import-item-link"
                onclick={() => onOpenArticle(item.id, item.lastPage)}
              >
                {item.title}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  {#if uploadError}
    <div class="alert alert-error import-error" role="alert">
      <span>{uploadError}</span>
      <button type="button" class="dismiss-btn" onclick={() => (uploadError = '')} aria-label="关闭错误提示">
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}
  {#if actionMessage}
    <div class="alert" role="status">
      <span>{actionMessage}</span>
      <button type="button" class="dismiss-btn" onclick={() => (actionMessage = '')} aria-label="关闭提示">
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  <!-- 筛选与搜索（空课不显示） -->
  {#if materials.length > 0}
    <div class="filter-bar">
      <div class="filter-chips" role="group" aria-label="按来源分类筛选">
        <button
          type="button"
          class="filter-chip"
          class:is-active={sourceFilter === 'all'}
          onclick={() => (sourceFilter = 'all')}
        >
          全部分类
        </button>
        {#each SOURCE_OPTIONS as opt}
          <button
            type="button"
            class="filter-chip"
            class:is-active={sourceFilter === opt.value}
            onclick={() => (sourceFilter = sourceFilter === opt.value ? 'all' : opt.value)}
          >
            {opt.label}
          </button>
        {/each}
      </div>

      <div class="search-wrap">
        <span class="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
        <input
          type="search"
          class="search-input"
          placeholder="搜索资料标题或文件名…"
          bind:value={search}
          aria-label="搜索课程资料"
        />
      </div>
    </div>
  {/if}

  <!-- 资料列表 -->
  {#if loading}
    <div class="empty-box">正在加载课程资料…</div>
  {:else if materials.length > 0 && filteredMaterials.length === 0}
    <div class="empty-box tile-card">
      <p class="empty-title">没有符合当前筛选条件的资料</p>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => {
          sourceFilter = 'all';
          statusFilter = 'all';
          search = '';
        }}
      ><Icon name="rotate" size={16} />
        重置筛选条件
      </button>
    </div>
  {:else if materials.length > 0}
    <ul class="material-list" data-tour="space-materials-list">
      {#each filteredMaterials as item (item.id)}
        {@const st = effectiveStatus(item)}
        {@const src = effectiveSource(item)}
        {@const prog = Math.round(readingProgress(item) * 100)}
        {@const isBusy = busyIds.has(item.id)}
        <li class="material-card tile-card">
          <div class="material-main">
            <div class="material-head">
              <span class="kind-badge">{KIND_LABELS[item.kind] ?? item.kind.toUpperCase()}</span>
              <span class="source-badge">{sourceLabel(src)}</span>
              <span class="status-badge is-{st}" title="手动标记的学习状态">{statusLabel(st)}</span>
              {#if alignedCopyLabel(item)}
                <span class="aligned-badge">{alignedCopyLabel(item)}</span>
              {/if}
              {#if item.pageCount}
                <span class="meta-chip">
                  {#if item.lastPage && item.lastPage > 1}
                    第 {item.lastPage} / {item.pageCount} 页
                  {:else}
                    共 {item.pageCount} 页
                  {/if}
                </span>
              {/if}
            </div>

            <button
              type="button"
              class="material-title"
              onclick={() => item.readability === 'missing-original' ? repairId = item.id : onOpenArticle(item.id, item.lastPage)}
            >
              {#if item.readability === 'missing-original'}【缺原件】{/if}{item.title}
            </button>

            <div class="material-meta">
              {#if item.source}
                <span class="meta-source" title={item.source}>{item.source}</span>
                <span aria-hidden="true">·</span>
              {/if}
              <span>{materialCountLabel(item)}</span>
              <span aria-hidden="true">·</span>
              <span>阅读记录：{readingRecordLabel(item)}</span>
              <span aria-hidden="true">·</span>
              <span>更新于 {formatRelativeTime(item.updatedAt)}</span>
            </div>

            <div class="item-progress" aria-hidden="true">
              <div class="item-progress-fill is-{st}" style="width: {prog}%"></div>
            </div>
          </div>

          <div class="material-controls">
            <div class="control-selects">
              <label class="sr-only" for="src-{item.id}">资料分类</label>
              <select
                id="src-{item.id}"
                class="field-select mini-select"
                value={src}
                disabled={isBusy}
                onchange={(e) => handleSourceChange(item.id, e.currentTarget.value)}
              >
                {#each SOURCE_OPTIONS as opt}
                  <option value={opt.value}>{opt.label}</option>
                {/each}
              </select>

              <label class="sr-only" for="status-{item.id}">手动标记的学习状态</label>
              <select
                id="status-{item.id}"
                class="field-select mini-select"
                value={st}
                disabled={isBusy}
                onchange={(e) => handleStatusChange(item.id, e.currentTarget.value)}
              >
                {#each STATUS_OPTIONS as opt}
                  <option value={opt.value}>{opt.label}</option>
                {/each}
              </select>
            </div>

            <div class="control-buttons">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onclick={() => item.readability === 'missing-original' ? repairId = item.id : onOpenArticle(item.id, item.lastPage)}
              >
                <Icon name="play" size={13} />
                {#if item.readability === 'missing-original'}补回原件
                {:else if item.lastPage && item.lastPage > 1}
                  继续第 {item.lastPage} 页
                {:else if st === 'in_progress'}
                  继续学习
                {:else}
                  打开学习
                {/if}
              </button>

              <button
                type="button"
                class="btn btn-ghost btn-sm"
                disabled={isBusy}
                title="仅移出当前课程，保留在书架"
                onclick={() => handleDetach(item)}
              ><Icon name="trash" size={16} />
                移出课程
              </button>

              {#if confirmingDeleteId === item.id}
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  disabled={isBusy}
                  onclick={() => handleTrash(item)}
                ><Icon name="trash" size={16} />
                  确认移入回收站
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  onclick={() => (confirmingDeleteId = null)}
                >
                  取消
                </button>
              {:else}
                <button
                  type="button"
                  class="icon-btn"
                  disabled={isBusy}
                  title="移入回收站"
                  aria-label="移入回收站"
                  onclick={() => (confirmingDeleteId = item.id)}
                >
                  <Icon name="trash" size={15} />
                </button>
              {/if}
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<!-- 从通用书架关联材料弹窗 -->
{#if showLinkModal}
  <div class="modal-backdrop">
    <button
      type="button"
      class="backdrop-hit"
      aria-label="关闭弹窗"
      onclick={() => (showLinkModal = false)}
    ></button>
    <div class="modal-panel tile-card" use:atlasDialog={() => { if (!linking) showLinkModal = false; }} role="dialog" aria-modal="true" aria-labelledby="link-modal-title">
      <div class="modal-head">
        <h3 id="link-modal-title">从通用书架关联已有材料</h3>
        <button type="button" class="icon-btn" aria-label="关闭" onclick={() => (showLinkModal = false)}>
          <Icon name="close" size={17} />
        </button>
      </div>

      <div class="modal-toolbar">
        <input
          type="search"
          class="field-input"
          placeholder="搜索书架中的文章或文档…"
          bind:value={linkSearch}
        />
        <div class="modal-options">
          <label class="checkbox-label">
            <input type="checkbox" bind:checked={showOtherSpaces} />
            <span>包含已归属其他课程的材料</span>
          </label>
          <div class="inline-field">
            <label for="link-source-type">归类为</label>
            <select id="link-source-type" class="field-select mini-select" bind:value={linkSourceType}>
              {#each SOURCE_OPTIONS as opt}
                <option value={opt.value}>{opt.label}</option>
              {/each}
            </select>
          </div>
        </div>
      </div>

      <div class="candidate-list">
        {#if loadingCandidates}
          <p class="empty-sub">正在读取书架列表…</p>
        {:else if filteredCandidates.length === 0}
          <p class="empty-sub">没有可关联的书架材料。</p>
        {:else}
          {#each filteredCandidates as cand (cand.id)}
            {@const checked = selectedLinkIds.has(cand.id)}
            <label class="candidate-row" class:is-selected={checked}>
              <input
                type="checkbox"
                checked={checked}
                onchange={() => toggleLinkCandidate(cand.id)}
              />
              <div class="candidate-info">
                <div class="candidate-title">{cand.title}</div>
                <div class="candidate-meta">
                  <span>{KIND_LABELS[cand.kind] ?? cand.kind}</span>
                  <span>·</span>
                  <span>{formatDisplayCount(candidateCounts[cand.id] ?? fallbackDisplayCount(cand.wordCount))}</span>
                  {#if cand.spaceId}
                    <span>·</span>
                    <span class="warn-text">将从原课程迁移</span>
                  {/if}
                </div>
              </div>
            </label>
          {/each}
        {/if}
      </div>

      <div class="modal-foot">
        <span class="selected-hint">已选 {selectedLinkIds.size} 份</span>
        <div class="modal-foot-btns">
          <button type="button" class="btn btn-sm" onclick={() => (showLinkModal = false)}>取消</button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={selectedLinkIds.size === 0 || linking}
            onclick={confirmLinkMaterials}
          ><Icon name="check" size={16} />
            {linking ? '关联中…' : '确认关联'}
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if repairId}
  <MissingOriginal id={repairId} onClose={() => { repairId = '';  }} />
{/if}

<style>
  .materials-browser { margin: 12px 0 14px; padding: 12px; border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); }
  .materials-tab {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .stats-banner {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .stats-banner.is-empty {
    padding: 14px 18px;
  }

  .stats-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .stats-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .progress-track {
    height: 8px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
    display: flex;
  }

  .progress-fill {
    height: 100%;
    transition: width 220ms ease;
  }

  .progress-fill.is-completed {
    background: var(--success);
  }

  .progress-fill.is-progress {
    background: var(--brass);
  }

  .stat-pills {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .stat-pill {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .stat-pill:hover {
    border-color: var(--rule-strong);
  }

  .stat-pill.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
  }

  .stat-pill .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .stat-pill.is-done .dot {
    background: var(--success);
  }

  .stat-pill.is-doing .dot {
    background: var(--brass);
  }

  .stat-pill.is-todo .dot {
    background: var(--ink-3);
  }

  .pill-label {
    font-size: 12.5px;
    color: var(--ink-2);
    flex: 1;
  }

  .pill-num {
    font-size: 16px;
    font-weight: 700;
    color: var(--ink);
  }

  .dropzone {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 14px 18px;
    border-radius: 14px;
    border: 1.5px dashed var(--rule-strong);
    background: var(--paper-2);
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .dropzone.is-over {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .dropzone-left {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .dropzone-icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .dropzone-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .dropzone-sub {
    font-size: 12.5px;
    color: var(--ink-3);
    margin-top: 2px;
  }

  .dropzone-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .inline-label {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .compact-select {
    width: auto;
    min-width: 88px;
    padding: 5px 10px;
    font-size: 12.5px;
  }

  .mini-select {
    width: auto;
    padding: 4px 8px;
    font-size: 12px;
    border-radius: 8px;
  }

  .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .import-result {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .import-result-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .import-result-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .import-item-link {
    padding: 3px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 600;
  }

  .import-item-link:hover {
    border-color: var(--green-700);
    color: var(--green-800);
  }

  .import-error {
    justify-content: space-between;
    align-items: flex-start;
  }

  .dismiss-btn {
    color: var(--ink-3);
    display: inline-flex;
    padding: 4px;
    border-radius: 6px;
  }

  .dismiss-btn:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .filter-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .filter-chip {
    padding: 5px 12px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 500;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    transition: all var(--duration-fast) ease;
  }

  .filter-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .search-wrap {
    position: relative;
    min-width: 210px;
    flex: 0 1 280px;
  }

  .search-icon {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 7px 12px 7px 34px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
  }

  .search-input:focus {
    outline: none;
    border-color: var(--green-700);
  }

  .material-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .material-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 16px 18px;
  }

  .material-main {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .material-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .kind-badge,
  .source-badge,
  .status-badge,
  .aligned-badge,
  .meta-chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
  }

  .kind-badge {
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
    font-family: var(--font-mono);
  }

  .source-badge {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .status-badge.is-completed {
    background: var(--success-wash);
    color: var(--success);
  }

  .status-badge.is-in_progress {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .status-badge.is-not_started {
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .meta-chip {
    background: var(--paper-2);
    color: var(--ink-2);
    font-weight: 500;
  }

  .aligned-badge {
    background: var(--brass-wash);
    border: 1px solid color-mix(in srgb, var(--brass) 35%, var(--rule));
    color: var(--brass-ink);
    font-variant-numeric: tabular-nums;
  }

  .material-title {
    text-align: left;
    font-family: var(--font-display);
    font-size: 16.5px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.35;
    word-break: break-word;
  }

  .material-title:hover {
    color: var(--green-700);
  }

  .material-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--ink-3);
  }

  .meta-source {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item-progress {
    height: 4px;
    max-width: 240px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
    margin-top: 2px;
  }

  .item-progress-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--green-500);
  }

  .item-progress-fill.is-completed {
    background: var(--success);
  }

  .item-progress-fill.is-in_progress {
    background: var(--brass);
  }

  .material-controls {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    flex-shrink: 0;
  }

  .control-selects,
  .control-buttons {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .empty-box {
    text-align: center;
    padding: 36px 20px;
    color: var(--ink-2);
  }

  .empty-title {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-sub {
    margin: 6px auto 0;
    max-width: 440px;
    font-size: 13px;
    color: var(--ink-3);
  }

  /* Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .backdrop-hit {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
  }

  .modal-panel {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 560px;
    max-height: min(82vh, 660px);
    display: flex;
    flex-direction: column;
    gap: 14px;
    box-shadow: var(--shadow-card);
    text-align: left;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .modal-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    color: var(--ink);
  }

  .modal-toolbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .modal-options {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .inline-field {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .candidate-list {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 120px;
    max-height: 320px;
    padding-right: 4px;
  }

  .candidate-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    cursor: pointer;
  }

  .candidate-row.is-selected {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .candidate-info {
    min-width: 0;
    flex: 1;
  }

  .candidate-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
    word-break: break-word;
  }

  .candidate-meta {
    margin-top: 2px;
    font-size: 11.5px;
    color: var(--ink-3);
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .warn-text {
    color: var(--brass-ink);
  }

  .modal-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
  }

  .selected-hint {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .modal-foot-btns {
    display: flex;
    gap: 8px;
  }

  @media (max-width: 760px) {
    .stat-pills {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .material-card {
      flex-direction: column;
      align-items: stretch;
    }

    .material-controls {
      align-items: stretch;
      border-top: 1px solid var(--rule);
      padding-top: 10px;
    }

    .control-selects,
    .control-buttons {
      justify-content: flex-start;
    }
  }
</style>
