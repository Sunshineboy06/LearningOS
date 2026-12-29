<script lang="ts">
  import { revealAtlasEditor } from '../atlasDialog';
  import { onMount, untrack } from 'svelte';
  import {
    deleteArticle,
    getArticle,
    listArticles,
    listSpaces, onSpacesChanged,
    onArticlesChanged,
    type Article,
    type ArticleKind,
    type ArticleSummary,
    type StudySpace
  } from '../../lib';
  import BookCover from '../BookCover.svelte';
  import Icon from '../Icon.svelte';
  import MissingOriginal from '../MissingOriginal.svelte';
  import { isFileMaterial } from '../bookCover';
  import {
    displayCountFromBlocks,
    fallbackDisplayCount,
    formatDisplayCount,
    readingProgressForDisplay as readingProgress,
    resolveDisplayCounts,
    type DisplayCount
  } from '../reader/materialText';
  import {
    COURSE_FOLDER_ID,
    COURSE_UNFILED_FOLDER_ID,
    ENGLISH_FOLDER_ID,
    createShelfCourse, moveShelfArticle, convertShelfFolder,
    classifyShelfArticle,
    courseFolderId,
    createCustomFolder,
    customFolderForArticle,
    deleteCustomFolder,
    onReadingFoldersChanged,
    readShelfFolderState,
    renameCustomFolder,
    writeShelfFolderState,
    type CustomShelfFolder,
    type ShelfFolderState
  } from './shelfFolders';
  import {
    orderReadingHomeItems,
    type ReadingHomeFolderItem
  } from './readingHomeOrder';

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onGoImport: () => void;
    onGoDiscover?: () => void;
    onPreloadReader?: () => void;
    initialFolder?: string | null;
    onFolderChange?: (folder: string | null) => void;
  }

  let {
    onOpenArticle,
    onGoImport,
    onGoDiscover,
    onPreloadReader,
    initialFolder = null,
    onFolderChange
  }: Props = $props();

  type ContinueMode = 'continue' | 'start' | 'again';
  const CONTINUE_COPY: Record<ContinueMode, { heading: string; button: string }> = {
    continue: { heading: '继续阅读', button: '继续阅读' },
    start: { heading: '开始阅读', button: '开始阅读' },
    again: { heading: '再读一遍', button: '再读一遍' }
  };

  const KIND_LABELS: Record<ArticleKind, string> = {
    web: '网页',
    html: '网页',
    pdf: 'PDF',
    image: '图片',
    text: '文本',
    sample: '示例',
    docx: 'Word',
    pptx: 'PPT',
    xlsx: 'Excel',
    csv: 'CSV',
    markdown: 'Markdown'
  };

  let articles = $state<ArticleSummary[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let folderState = $state<ShelfFolderState>({ folders: [], assignments: {} });
  let displayCounts = $state<Record<string, DisplayCount>>({});
  let loadingList = $state(true);
  let loadError = $state('');
  let query = $state('');

  let activeFolder = $state<string | null>(untrack(() => initialFolder ?? null));

  let creatingFolder = $state(false);
  let newFolderName = $state('');
  let pendingMoveArticleId = $state<string | null>(null);
  let folderError = $state('');
  let renamingFolder = $state(false);
  let renameFolderName = $state('');
  let confirmingFolderDelete = $state(false);

  let confirmingId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let repairId = $state('');

  let continueArticle = $state<Article | null>(null);
  let continueMode = $state<ContinueMode>('start');
  let continueProgress = $state(0);
  let continueExcerpt = $state('');

  let loadSeq = 0;
  let continueSeq = 0;
  let alive = true;

  let lastInitialFolder = untrack(() => initialFolder ?? null);
  $effect(() => {
    const next = initialFolder ?? null;
    if (next === lastInitialFolder) return;
    lastInitialFolder = next;
    activeFolder = next;
    query = '';
    creatingFolder = false;
    pendingMoveArticleId = null;
    renamingFolder = false;
    confirmingFolderDelete = false;
    folderError = '';
  });

  interface CourseShelfFolder {
    id: string;
    spaceId: string | null;
    name: string;
    count: number;
  }

  let courseArticles = $derived(articles.filter((article) => classifyShelfArticle(article) === 'course'));
  let englishArticles = $derived(articles.filter((article) => classifyShelfArticle(article) === 'english'));
  let purpose = $state<'course' | 'english' | 'other'>('other');
  let folderBusy = $state(false);

  let courseFolders = $derived.by((): CourseShelfFolder[] => {
    const known = new Set(spaces.map((space) => space.id));
    const bySpace = new Map<string, ArticleSummary[]>();
    const unassigned: ArticleSummary[] = [];
    for (const article of courseArticles) {
      const spaceId = article.spaceId?.trim();
      if (spaceId && known.has(spaceId)) {
        const list = bySpace.get(spaceId) ?? [];
        list.push(article);
        bySpace.set(spaceId, list);
      } else {
        unassigned.push(article);
      }
    }
    const entries: CourseShelfFolder[] = spaces.map((space) => ({
      id: courseFolderId(space.id),
      spaceId: space.id,
      name: space.name,
      count: bySpace.get(space.id)?.length ?? 0
    }));
    if (unassigned.length > 0) {
      entries.push({
        id: COURSE_UNFILED_FOLDER_ID,
        spaceId: null,
        name: '未归属课程',
        count: unassigned.length
      });
    }
    return entries;
  });

  function courseArticlesForFolder(folderId: string): ArticleSummary[] {
    const folder = courseFolders.find((item) => item.id === folderId);
    if (!folder) return [];
    if (folder.spaceId === null) {
      const known = new Set(spaces.map((space) => space.id));
      return courseArticles.filter((article) => {
        const spaceId = article.spaceId?.trim();
        return !spaceId || !known.has(spaceId);
      });
    }
    return courseArticles.filter((article) => article.spaceId?.trim() === folder.spaceId);
  }

  let customArticlesByFolder = $derived.by(() => {
    const map = new Map<string, ArticleSummary[]>();
    for (const folder of folderState.folders) map.set(folder.id, []);
    for (const article of articles) {
      const assigned = customFolderForArticle(article, folderState)?.id;
      if (assigned && map.has(assigned)) map.get(assigned)!.push(article);
    }
    return map;
  });

  let rootItems = $derived(orderReadingHomeItems(articles, spaces, folderState));
  let rootFolders = $derived.by((): ReadingHomeFolderItem[] => {
    const folders = rootItems.filter(
      (item): item is ReadingHomeFolderItem => item.kind === 'folder'
    );
    const seen = new Set(folders.map((folder) => folder.id));
    if (!seen.has(ENGLISH_FOLDER_ID)) {
      folders.push({
        kind: 'folder',
        id: ENGLISH_FOLDER_ID,
        folderKind: 'english',
        title: '英语资料',
        count: 0,
        updatedAt: 0,
        articles: []
      });
      seen.add(ENGLISH_FOLDER_ID);
    }
    for (const folder of folderState.folders) {
      if (seen.has(folder.id)) continue;
      folders.push({
        kind: 'folder',
        id: folder.id,
        folderKind: folder.purpose === 'english' ? 'english' : 'custom',
        title: folder.name,
        count: 0,
        updatedAt: folder.createdAt,
        articles: []
      });
    }
    const rank: Record<ReadingHomeFolderItem['folderKind'], number> = {
      course: 0,
      english: 1,
      custom: 2
    };
    return folders.sort(
      (a, b) =>
        rank[a.folderKind] - rank[b.folderKind] ||
        b.updatedAt - a.updatedAt ||
        a.title.localeCompare(b.title, 'zh-Hans-CN')
    );
  });
  let rootLooseArticles = $derived(
    rootItems.flatMap((item) => (item.kind === 'article' ? [item.article] : []))
  );
  let unfiledArticles = $derived(rootLooseArticles);

  let activeCustomFolder = $derived<ShelfFolderState['folders'][number] | null>(
    folderState.folders.find((folder) => folder.id === activeFolder) ?? null
  );
  let activeCourseFolder = $derived<CourseShelfFolder | null>(
    courseFolders.find((folder) => folder.id === activeFolder) ?? null
  );
  let activeBuiltin = $derived(
    activeFolder === ENGLISH_FOLDER_ID ? ENGLISH_FOLDER_ID : null
  );
  let folderViewOpen = $derived(
    activeBuiltin !== null || activeCustomFolder !== null || activeCourseFolder !== null
  );
  let activeFolderName = $derived(
    activeCourseFolder
      ? activeCourseFolder.name
      : activeBuiltin === ENGLISH_FOLDER_ID
        ? '英语资料'
        : activeCustomFolder?.name ?? '我的书架'
  );
  let activeFolderDescription = $derived(
    activeCourseFolder
      ? activeCourseFolder.spaceId
        ? `「${activeCourseFolder.name}」课程的教材、课件、笔记与习题会自动归入这里。`
        : '没有对应课程或课程已移除的资料集中在这里，可以回到课程空间重新归档。'
      : activeBuiltin === ENGLISH_FOLDER_ID
        ? '英语精读、双语与英语学习材料集中在这里。'
        : activeCustomFolder
          ? '自定义文件夹里的资料可以继续移动、重命名，或整体移回未分类。'
          : ''
  );

  let currentArticles = $derived.by(() => {
    if (activeCourseFolder) return courseArticlesForFolder(activeCourseFolder.id);
    if (activeBuiltin === ENGLISH_FOLDER_ID) return englishArticles;
    if (activeCustomFolder) return customArticlesByFolder.get(activeCustomFolder.id) ?? [];
    return unfiledArticles;
  });

  let searching = $derived(query.trim().length > 0);

  function matchesQuery(article: ArticleSummary): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const haystack = [article.title, article.source ?? '', article.siteName ?? '']
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  }

  let searchResults = $derived.by(() => {
    if (!searching) return [];
    const pool = folderViewOpen ? currentArticles : articles;
    return pool.filter(matchesQuery);
  });
  let continueCount = $derived(
    continueArticle
      ? displayCountFromBlocks(continueArticle.wordCount, continueArticle.blocks)
      : null
  );

  function kindLabel(kind: ArticleKind): string {
    return KIND_LABELS[kind] ?? '资料';
  }

  function folderLabelFor(article: ArticleSummary): string {
    const category = classifyShelfArticle(article);
    if (category === 'course') {
      const spaceId = article.spaceId?.trim();
      const space = spaceId ? spaces.find((item) => item.id === spaceId) : undefined;
      return space?.name ?? '未归属课程';
    }
    if (category === 'english') return '英语资料';
    return customFolderForArticle(article, folderState)?.name ?? '未分类';
  }

  function folderKindLabel(kind: ReadingHomeFolderItem['folderKind']): string {
    if (kind === 'course') return '课程资料';
    if (kind === 'english') return '英语精读';
    return '自定义文件夹';
  }

  function folderIcon(kind: ReadingHomeFolderItem['folderKind']): 'spaces' | 'english' | 'folder' {
    if (kind === 'course') return 'spaces';
    if (kind === 'english') return 'english';
    return 'folder';
  }

  function excerptOf(article: Article): string {
    const paras = article.blocks
      .filter((block) => block.type === 'p')
      .map((block) => block.text);
    const text = paras[0] ?? article.blocks[0]?.text ?? '';
    const merged = text.length < 160 && paras[1] ? `${text} ${paras[1]}` : text;
    return merged.length > 260 ? `${merged.slice(0, 260)}…` : merged;
  }

  function articleOriginLabel(article: ArticleSummary): string {
    if (article.kind === 'sample') return '示例文章';
    if (article.kind === 'pdf') return article.siteName || 'PDF';
    if (article.siteName) return article.siteName;
    if (article.source) {
      try {
        return new URL(article.source).hostname.replace(/^www\./, '');
      } catch {
        return article.source;
      }
    }
    return '导入文本';
  }

  function progressLabel(progress: number): string {
    const pct = Math.round(progress * 100);
    if (pct <= 0) return '未读';
    if (pct >= 99) return '已读完';
    return `读到 ${pct}%`;
  }

  function materialCountLabel(article: ArticleSummary): string {
    return formatDisplayCount(displayCounts[article.id] ?? fallbackDisplayCount(article.wordCount));
  }

  function hashArticleId(id: string): number {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function coverClasses(id: string): string {
    const h = hashArticleId(id);
    const colorIdx = (h % 4) + 1;
    const patIdx = ((h >> 3) % 4) + 1;
    return `cover c${colorIdx} pat${patIdx}`;
  }

  async function refreshContinue(list: ArticleSummary[]) {
    const seq = ++continueSeq;
    const readable = list.filter((article) => article.readability !== 'missing-original');
    if (continueArticle && !list.some((article) => article.id === continueArticle!.id)) {
      continueArticle = null;
      continueExcerpt = '';
      continueProgress = 0;
    }
    const byRecent = [...readable].sort((a, b) => b.updatedAt - a.updatedAt);
    const progressOf = (article: ArticleSummary) => readingProgress(article);

    let pick = byRecent.find((article) => {
      const p = progressOf(article);
      return p > 0 && p < 0.99;
    });
    let mode: ContinueMode = 'continue';
    if (!pick) {
      pick = [...readable]
        .sort((a, b) => b.createdAt - a.createdAt)
        .find((article) => progressOf(article) === 0);
      mode = 'start';
    }
    if (!pick) {
      pick = byRecent[0];
      mode = 'again';
    }
    if (!pick) {
      if (seq !== continueSeq) return;
      continueArticle = null;
      continueExcerpt = '';
      continueProgress = 0;
      return;
    }

    const full = continueArticle?.id === pick.id ? continueArticle : ((await getArticle(pick.id)) ?? null);
    if (!alive || seq !== continueSeq) return;
    continueArticle = full;
    continueMode = mode;
    continueProgress = progressOf(pick);
    continueExcerpt = full ? excerptOf(full) : '';
  }

  $effect(() => {
    const scope = currentArticles;
    if (loadingList) return;
    void refreshContinue(scope);
  });

  $effect(() => {
    if (loadingList || !alive || !activeFolder) return;
    if (activeFolder === ENGLISH_FOLDER_ID) return;
    if (activeFolder === COURSE_FOLDER_ID) {
      untrack(() => setFolder(null));
      return;
    }
    if (courseFolders.some((folder) => folder.id === activeFolder)) return;
    if (folderState.folders.some((folder) => folder.id === activeFolder)) return;
    untrack(() => setFolder(null));
  });

  function setFolder(next: string | null) {
    if (activeFolder === next) return;
    activeFolder = next;
    query = '';
    creatingFolder = false;
    pendingMoveArticleId = null;
    renamingFolder = false;
    confirmingFolderDelete = false;
    folderError = '';
    onFolderChange?.(next);
  }

  function openFolder(folderId: string) {
    setFolder(folderId);
  }

  function selectedFolder(article: ArticleSummary) {
    const kind = classifyShelfArticle(article);
    if (kind === 'course') return courseFolders.find(f => f.spaceId === article.spaceId)?.id ?? COURSE_UNFILED_FOLDER_ID;
    return customFolderForArticle(article, folderState)?.id ?? (kind === 'english' ? ENGLISH_FOLDER_ID : '');
  }

  async function runFolderAction(action: () => Promise<void>) {
    if (folderBusy) return;
    folderBusy = true;
    folderError = '';
    try { await action(); }
    catch (err) { folderError = err instanceof Error ? err.message : '操作失败，请重试'; }
    finally { folderBusy = false; }
  }

  function convertFolder(folder: CustomShelfFolder) {
    void runFolderAction(async () => {
      const existing = spaces.find(s => s.name.trim().replace(/\s+/g, ' ').toLowerCase() === folder.name.toLowerCase());
      if (existing && !window.confirm(`已有同名课程「${existing.name}」，将文件夹中的资料全部并入该课程？`)) return;
      const course = await convertShelfFolder(folder.id, existing?.id);
      await load();
      setFolder(courseFolderId(course.id));
    });
  }

  function onFolderSelectChange(articleId: string, event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    if (select.value === '__new') {
      select.value = selectedFolder(articles.find(a => a.id === articleId)!);
      creatingFolder = true;
      pendingMoveArticleId = articleId;
      newFolderName = '';
      folderError = '';
      return;
    }
    const target = select.value;
    select.value = selectedFolder(articles.find(a => a.id === articleId)!);
    void runFolderAction(() => moveShelfArticle(articleId, target));
  }

  function startCreateFolder() {
    creatingFolder = true;
    pendingMoveArticleId = null;
    newFolderName = '';
    folderError = '';
  }

  function cancelCreateFolder() {
    creatingFolder = false;
    pendingMoveArticleId = null;
    newFolderName = '';
    folderError = '';
  }

  function submitCreateFolder(e: SubmitEvent) {
    e.preventDefault();
    const pending = pendingMoveArticleId;
    if (purpose === 'course') {
      void runFolderAction(async () => {
        const course = await createShelfCourse(newFolderName);
        const target = courseFolderId(course.id);
        cancelCreateFolder();
        if (pending) await moveShelfArticle(pending, target);
        await load();
        setFolder(target);
      });
      return;
    }
    const result = createCustomFolder(folderState, newFolderName, Date.now(), purpose);
    if (!result.folder) { folderError = result.error ?? '创建失败'; return; }
    if (!writeShelfFolderState(result.state)) { folderError = '无法保存文件夹，请检查本地存储空间'; return; }
    const target = result.folder.id;
    cancelCreateFolder();
    if (pending) void runFolderAction(() => moveShelfArticle(pending, target));
  }

  function startRenameFolder() {
    if (!activeCustomFolder) return;
    renameFolderName = activeCustomFolder.name;
    folderError = '';
    renamingFolder = true;
    confirmingFolderDelete = false;
  }

  function cancelRenameFolder() {
    renamingFolder = false;
    renameFolderName = '';
    folderError = '';
  }

  function submitRenameFolder(e: SubmitEvent) {
    e.preventDefault();
    if (!activeCustomFolder) return;
    const result = renameCustomFolder(folderState, activeCustomFolder.id, renameFolderName);
    if (result.error) {
      folderError = result.error;
      return;
    }
    if (!writeShelfFolderState(result.state)) { folderError = '无法保存新名称'; return; }
    renamingFolder = false;
    renameFolderName = '';
    folderError = '';
  }

  function confirmDeleteFolder() {
    if (!activeCustomFolder) return;
    const next = deleteCustomFolder(folderState, activeCustomFolder.id);
    if (!writeShelfFolderState(next)) { folderError = '无法保存删除操作'; return; }
    confirmingFolderDelete = false;
    setFolder(null);
  }

  async function load() {
    const seq = ++loadSeq;
    loadError = '';
    try {
      const [list, spaceList, state] = await Promise.all([
        listArticles(),
        listSpaces({ includeArchived: true }).catch(() => []),
        Promise.resolve(readShelfFolderState())
      ]);
      if (!alive || seq !== loadSeq) return;
      articles = list;
      spaces = spaceList;
      folderState = state;
      loadingList = false;
      void resolveDisplayCounts(list)
        .then((map) => {
          if (alive && seq === loadSeq) displayCounts = map;
        })
        .catch(() => {});
    } catch (err) {
      if (!alive || seq !== loadSeq) return;
      loadingList = false;
      loadError = err instanceof Error ? err.message : '读取阅读空间失败，请重试';
    }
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

  onMount(() => {
    void load();
    const unsub = onArticlesChanged(() => {
      if (alive) void load();
    });
    const unsubSpaces = onSpacesChanged(() => { if (alive) void load(); });
    const unsubFolders = onReadingFoldersChanged(() => {
      if (alive) folderState = readShelfFolderState();
    });
    return () => {
      alive = false;
      unsub();
      unsubFolders();
      unsubSpaces();
    };
  });
</script>

{#snippet articleCard(article: ArticleSummary)}
  <article class="book">
    <div class="cover-wrap">
      <button
        type="button"
        class={coverClasses(article.id)}
        class:is-file-cover={isFileMaterial(article)}
        aria-label={`打开《${article.title}》`}
        onmouseenter={() => onPreloadReader?.()}
        onfocusin={() => onPreloadReader?.()}
        onclick={() =>
          article.readability === 'missing-original'
            ? (repairId = article.id)
            : onOpenArticle(article.id, article.lastPage)}
      >
        <BookCover {article} originLabel={articleOriginLabel(article)} />
      </button>

      {#if confirmingId === article.id}
        <div class="book-confirm" role="group" aria-label="确认删除">
          <span>确认删除？</span>
          <div class="book-confirm-btns">
            <button
              type="button"
              class="btn btn-sm btn-danger"
              disabled={deletingId === article.id}
              onclick={() => void confirmDelete(article.id)}
            >
              删除
            </button>
            <button type="button" class="btn btn-sm" onclick={() => (confirmingId = null)}>
              取消
            </button>
          </div>
        </div>
      {:else}
        <button
          type="button"
          class="book-del"
          aria-label={`删除《${article.title}》`}
          title="删除资料"
          onclick={(e) => {
            e.stopPropagation();
            confirmingId = article.id;
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      {/if}
    </div>

    <div class="badges">
      {#if article.readability === 'missing-original'}<span class="badge">缺原件</span>{/if}
      {#if !folderViewOpen && searching}<span class="badge">{folderLabelFor(article)}</span>{/if}
      <span class="badge">{kindLabel(article.kind)}</span>
      <span class="badge">{progressLabel(readingProgress(article))}</span>
    </div>

    <h4 class="book-title">{article.title}</h4>
    <div class="meta">
      <span>{materialCountLabel(article)}</span>
      <span>{articleOriginLabel(article)}</span>
    </div>

      <div class="book-folder-row">
        <select
          class="folder-select"
          aria-label={`归入文件夹：${article.title}`}
          value={selectedFolder(article)} disabled={folderBusy}
          onchange={(e) => onFolderSelectChange(article.id, e)}
        >
          <optgroup label="课程资料">
            {#each courseFolders as f}<option value={f.id} disabled={!f.spaceId}>{f.name}</option>{/each}
          </optgroup>
          <optgroup label="英语资料">
            <option value={ENGLISH_FOLDER_ID}>英语资料</option>
            {#each folderState.folders.filter(f => f.purpose === 'english') as f}<option value={f.id}>{f.name}</option>{/each}
          </optgroup>
          <optgroup label="个人专题">
            <option value="">未分类</option>
            {#each folderState.folders.filter(f => f.purpose !== 'english') as f}<option value={f.id}>{f.name}</option>{/each}
          </optgroup>
          <option value="__new">＋ 新建文件夹…</option>
        </select>
      </div>
    <div class="bar" aria-hidden="true">
      <i style="width: {Math.round(readingProgress(article) * 100)}%"></i>
    </div>
  </article>
{/snippet}

<section class="shelf-panel" aria-label="阅读空间书架" data-reading-section="shelf">
  <div class="shelf-toolbar" data-tour="reading-shelf-toolbar">
    <div class="shelf-title-wrap">
      <h2>我的书架</h2>
      <p class="shelf-sub">
        课程资料自动同步，其他资料可按专题整理。
      </p>
    </div>
    <div class="shelf-tools">
      {#if articles.length > 0}
        <label class="sr-only" for="reading-shelf-search">搜索阅读空间资料</label>
        <input
          id="reading-shelf-search"
          class="field-input shelf-search"
          type="search"
          placeholder="搜索全部书架资料"
          bind:value={query}
        />
      {/if}
        <button type="button" class="btn btn-sm" onclick={startCreateFolder}>
          <Icon name="folder" size={14} />新建文件夹
        </button>
    </div>
  </div>

  {#if creatingFolder}
    <form class="folder-form" use:revealAtlasEditor onsubmit={submitCreateFolder} aria-label="新建书架文件夹">
      <label class="sr-only" for="reading-shelf-folder-name">文件夹名称</label>
      <input
        id="reading-shelf-folder-name"
        class="field-input folder-name-input"
        type="text"
        maxlength="30"
        placeholder="给文件夹起个名字，例如：论文写作"
        bind:value={newFolderName}
      />
      <select aria-label="文件夹用途" class="field-input folder-purpose" bind:value={purpose}>
        <option value="course">课程学习资料（同步建课）</option>
        <option value="english">英语学习资料</option>
        <option value="other">自由阅读 / 个人专题</option>
      </select>
      <button disabled={folderBusy} type="submit" class="btn btn-sm btn-primary">创建</button>
      <button type="button" class="btn btn-sm" onclick={cancelCreateFolder}>取消</button>
      {#if pendingMoveArticleId}
        <span class="folder-form-hint">创建后会把这篇资料放进去</span>
      {/if}
    </form>
  {/if}
  {#if folderError}
    <div class="alert alert-error" role="alert">{folderError}</div>
  {/if}

  {#if loadingList}
    <p class="empty-hint" aria-busy="true">正在读取书架…</p>
  {:else if loadError}
    <div class="alert alert-error" role="alert">
      <span>{loadError}</span>
      <button type="button" class="btn btn-sm" onclick={() => void load()}>重试</button>
    </div>
  {:else if articles.length === 0 && !folderViewOpen && !spaces.length && !folderState.folders.length}
    <div class="empty-state tile-card">
      <p class="empty-title">阅读空间还是空的</p>
      <p class="empty-desc">
        导入 PDF、文档、网页或粘贴一段正文，就会出现在这里；不需要先加入课程，英语阅读材料归入「英语资料」文件夹。
      </p>
      <div class="empty-actions">
        <button type="button" class="btn btn-primary" onclick={onGoImport}>
          <Icon name="upload" size={16} />导入第一份资料
        </button>
        {#if onGoDiscover}
          <button type="button" class="btn" onclick={onGoDiscover}>去发现看看</button>
        {/if}
      </div>
    </div>
  {:else}
    {#if folderViewOpen}
      <div class="folder-view-head">
        <button type="button" class="btn btn-sm folder-back" onclick={() => setFolder(null)}>
          <Icon name="back" size={14} />全部书架
        </button>
        <div class="folder-title-wrap">
          <h3><Icon name="folder" size={18} />{activeFolderName}</h3>
          <p>{activeFolderDescription}</p>
        </div>
        <button type="button" class="btn btn-sm btn-primary" onclick={onGoImport}>添加资料到此文件夹</button>
        {#if activeCustomFolder}
          <div class="folder-actions">
            <button type="button" class="btn btn-sm" disabled={folderBusy} onclick={() => activeCustomFolder && convertFolder(activeCustomFolder)}>转为课程</button>
            {#if !renamingFolder}
              <button type="button" class="btn btn-sm" onclick={startRenameFolder}>
                <Icon name="pen" size={14} />重命名
              </button>
            {/if}
            {#if !confirmingFolderDelete}
              <button
                type="button"
                class="btn btn-sm"
                onclick={() => {
                  confirmingFolderDelete = true;
                  renamingFolder = false;
                  folderError = '';
                }}
              >
                <Icon name="trash" size={14} />删除文件夹
              </button>
            {/if}
          </div>
        {/if}
      </div>

      {#if renamingFolder && activeCustomFolder}
        <form class="folder-form" onsubmit={submitRenameFolder} aria-label="重命名文件夹">
          <label class="sr-only" for="reading-shelf-rename-folder">新的文件夹名称</label>
          <input
            id="reading-shelf-rename-folder"
            class="field-input folder-name-input"
            type="text"
            maxlength="30"
            bind:value={renameFolderName}
          />
          <button type="submit" class="btn btn-sm btn-primary">保存名称</button>
          <button type="button" class="btn btn-sm" onclick={cancelRenameFolder}>取消</button>
        </form>
      {:else if confirmingFolderDelete && activeCustomFolder}
        <div class="folder-delete-confirm" role="group" aria-label="确认删除文件夹">
          <span>删除「{activeCustomFolder.name}」不会删除资料，里面的资料会回到{activeCustomFolder.purpose === 'english' ? '英语资料' : '未分类'}。</span>
          <div class="folder-confirm-btns">
            <button type="button" class="btn btn-sm btn-danger" onclick={confirmDeleteFolder}>
              确认删除
            </button>
            <button
              type="button"
              class="btn btn-sm"
              onclick={() => (confirmingFolderDelete = false)}
            >
              取消
            </button>
          </div>
        </div>
      {/if}
    {/if}

    {#if continueArticle && !searching}
      {@const targetId = continueArticle.id}
      {@const targetPage = continueArticle.lastPage}
      {@const copy = CONTINUE_COPY[continueMode]}
      {@const pct = Math.round(continueProgress * 100)}
      <section class="continue-card tile-card" aria-labelledby="reading-continue-heading" data-tour="reading-shelf-continue">
        <div class="continue-copy">
          <h3 id="reading-continue-heading">{copy.heading}</h3>
          <p class="continue-title">{continueArticle.title}</p>
          {#if continueExcerpt}
            <p class="continue-excerpt">{continueExcerpt}</p>
          {/if}
          <div class="continue-meta">
            <span>
              {continueCount
                ? formatDisplayCount(continueCount)
                : `${continueArticle.wordCount.toLocaleString()} 词`}{continueMode === 'continue'
                ? ` · 阅读位置 ${pct}%`
                : continueMode === 'again'
                  ? ' · 已读完'
                  : ''}
            </span>
            <span>{articleOriginLabel(continueArticle)}</span>
          </div>
          <div class="bar" aria-hidden="true"><i style="width: {pct}%"></i></div>
        </div>
        <button
          type="button"
          class="btn btn-primary continue-btn"
          onmouseenter={() => onPreloadReader?.()}
          onfocusin={() => onPreloadReader?.()}
          onclick={() => onOpenArticle(targetId, targetPage)}
        >
          <Icon name="library" size={16} />{copy.button}
        </button>
      </section>
    {/if}

    <div class="list-head">
      {#if searching}
        <h3>搜索结果 · {searchResults.length} 份</h3>
        <button type="button" class="sub-link" onclick={() => (query = '')}>清除搜索</button>
      {:else if folderViewOpen}
        <h3>{activeFolderName} · {currentArticles.length} 份</h3>
      {:else}
        <h3>书架总览 · {articles.length} 份</h3>
        <span class="list-note">
          {rootFolders.length} 个文件夹 · {rootLooseArticles.length} 份未分类
        </span>
      {/if}
    </div>

    {#if searching}
      {#if searchResults.length === 0}
        <div class="empty-state tile-card">
          <p class="empty-title">没有找到匹配的资料</p>
          <p class="empty-desc">试试更换关键词，或清除搜索查看全部资料。</p>
          <div class="empty-actions">
            <button type="button" class="btn" onclick={() => (query = '')}>清除搜索</button>
          </div>
        </div>
      {:else}
        <div class="shelf">
          {#each searchResults as article (article.id)}
            {@render articleCard(article)}
          {/each}
        </div>
      {/if}
    {:else if folderViewOpen}
      {#if currentArticles.length === 0}
        <div class="empty-state tile-card">
          <p class="empty-title">
            {#if activeCourseFolder}
              {activeCourseFolder.name}文件夹是空的
            {:else if activeBuiltin === ENGLISH_FOLDER_ID}
              英语资料文件夹是空的
            {:else}
              这个文件夹还没有资料
            {/if}
          </p>
          <p class="empty-desc">
            {#if activeCourseFolder}
              {#if activeCourseFolder.spaceId}
                在此添加资料后，会同步到课程「{activeCourseFolder.name}」。
              {:else}
                没有对应课程或课程已移除的资料会出现在这里。
              {/if}
            {:else if activeBuiltin === ENGLISH_FOLDER_ID}
              在「导入」里导入英语精读材料，或从英语 Coach 选文时，材料会集中在这里。
            {:else}
              回到全部书架，在资料卡片下方选择这个文件夹，即可把资料收进来。
            {/if}
          </p>
          <div class="empty-actions">
            <button type="button" class="btn" onclick={() => setFolder(null)}>返回全部书架</button>
          </div>
        </div>
      {:else}
        <div class="shelf">
          {#each currentArticles as article (article.id)}
            {@render articleCard(article)}
          {/each}
        </div>
      {/if}
    {:else}
      <div class="shelf shelf-root" data-tour="reading-shelf-list">
        {#each rootFolders as folder (folder.id)}
          <button
            type="button"
            class="folder-card"
            data-folder={folder.id}
            title={`${folder.title} · ${folder.count} 份资料`}
            onclick={() => openFolder(folder.id)}
          >
            <span class="folder-art" aria-hidden="true">
              <span class="folder-icon"><Icon name={folderIcon(folder.folderKind)} size={22} /></span>
              <span class="folder-sheet back"></span>
              <span class="folder-sheet front"></span>
            </span>
            <span class="folder-copy">
              <strong>{folder.title}</strong>
              <small>{folder.count} 份 · {folderKindLabel(folder.folderKind)}</small>
            </span>
          </button>
        {/each}
        {#each rootLooseArticles as article (article.id)}
          {@render articleCard(article)}
        {/each}
      </div>
    {/if}
  {/if}
</section>

{#if repairId}
  <MissingOriginal
    id={repairId}
    onClose={(result) => {
      const id = repairId;
      repairId = '';
      if (result !== 'cancel' && id) void load();
    }}
  />
{/if}

<style>
  .shelf-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .shelf-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .shelf-title-wrap {
    min-width: 0;
    flex: 1 1 260px;
  }

  .shelf-toolbar h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .shelf-sub {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .shelf-tools {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
  }

  .shelf-search {
    width: min(168px, 100%);
  }

  .folder-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border: 1px dashed var(--rule-strong);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .folder-purpose { width: auto; max-width: 100%; }

  .folder-name-input {
    flex: 1 1 180px;
    max-width: 280px;
  }

  .folder-form-hint {
    font-size: 12px;
    color: var(--ink-3);
  }

  .folder-art {
    position: relative;
    width: 100%;
    aspect-ratio: 3 / 4;
    overflow: hidden;
    border-radius: var(--radius-card, 11px);
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--green-700) 14%, var(--paper-2)), var(--paper-2));
    border: 1px solid color-mix(in srgb, var(--green-700) 20%, var(--rule));
    box-shadow: var(--shadow-soft);
    transition: transform 0.24s var(--ease-out-spring), box-shadow 0.24s var(--ease-out-spring);
  }

  .folder-card:hover .folder-art {
    transform: translateY(-3px);
    box-shadow: var(--shadow-float);
  }

  .folder-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
  }

  .folder-card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
    border-radius: var(--radius-card, 11px);
  }

  .folder-icon {
    position: absolute;
    left: 14px;
    top: 14px;
    width: 42px;
    height: 42px;
    display: grid;
    place-items: center;
    border-radius: 11px;
    background: color-mix(in srgb, var(--green-700) 14%, var(--paper));
    color: var(--green-700);
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  }

  .folder-sheet {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 22px;
    height: 52px;
    border-radius: 8px;
    background: var(--paper);
    border: 1px solid var(--rule);
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.07);
  }

  .folder-sheet.back {
    transform: translateY(-8px) rotate(-2.2deg);
    opacity: 0.55;
  }

  .folder-sheet.front {
    background:
      repeating-linear-gradient(
        to bottom,
        transparent 0,
        transparent 12px,
        color-mix(in srgb, var(--green-700) 16%, transparent) 12px,
        color-mix(in srgb, var(--green-700) 16%, transparent) 13px
      ),
      var(--paper);
  }

  .folder-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    padding: 8px 2px 0;
  }

  .folder-copy strong {
    font-size: 14px;
    font-weight: 650;
    line-height: 1.35;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-copy small {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-view-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 12px;
    padding-bottom: 12px;
    border-bottom: 1px dashed var(--rule);
  }

  .folder-back {
    flex: none;
  }

  .folder-title-wrap {
    flex: 1 1 220px;
    min-width: 0;
  }

  .folder-title-wrap h3 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    color: var(--ink);
  }

  .folder-title-wrap h3 :global(svg) {
    color: var(--green-700);
    flex: none;
  }

  .folder-title-wrap p {
    margin: 3px 0 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .folder-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .folder-delete-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--danger) 32%, var(--rule));
    background: var(--danger-wash);
    font-size: 12.5px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .folder-confirm-btns {
    display: flex;
    gap: 6px;
  }

  .continue-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 20px 22px;
  }

  .continue-copy {
    flex: 1 1 320px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .continue-copy h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    color: var(--green-700);
  }

  .continue-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .continue-excerpt {
    margin: 2px 0 0;
    font-family: var(--serif);
    font-size: 14.5px;
    line-height: 1.7;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .continue-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .continue-btn {
    flex: none;
  }

  .list-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 4px;
  }

  .list-head h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    color: var(--ink);
  }

  .list-note {
    font-size: 12px;
    color: var(--ink-3);
  }

  .sub-link {
    font-size: 12.5px;
    color: var(--ink-2);
    background: transparent;
    border: 0;
    padding: 2px 4px;
    border-radius: 6px;
  }

  .sub-link:hover {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 156px), 1fr));
    gap: 18px 12px;
    align-items: start;
  }

  .book {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .cover-wrap {
    position: relative;
  }

  .cover {
    width: 100%;
    aspect-ratio: 3 / 4;
    border-radius: var(--radius-card, 11px);
    position: relative;
    overflow: hidden;
    color: var(--color-inverse, #f0f0f0);
    padding: 18px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    text-align: left;
    box-shadow: var(--shadow-soft);
    transition: transform 0.24s var(--ease-out-spring);
  }

  .cover.is-file-cover {
    padding: 0;
    background: #fff;
    color: var(--ink);
  }

  .book:hover .cover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-float);
  }

  .c1 {
    --bk-a: var(--cv1);
    --bk-b: var(--cv1b);
  }
  .c2 {
    --bk-a: var(--cv2);
    --bk-b: var(--cv2b);
  }
  .c3 {
    --bk-a: var(--cv3);
    --bk-b: var(--cv3b);
  }
  .c4 {
    --bk-a: var(--cv4);
    --bk-b: var(--cv4b);
  }

  .pat1 {
    background:
      radial-gradient(circle at 75% 25%, var(--cv1d) 0 18%, transparent 19%),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat2 {
    background:
      repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0 10px, transparent 10px 20px),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat3 {
    background:
      radial-gradient(circle at 30% 30%, rgba(255, 255, 255, 0.2) 0 22%, transparent 23%),
      radial-gradient(circle at 70% 55%, rgba(255, 255, 255, 0.12) 0 30%, transparent 31%),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat4 {
    background:
      repeating-radial-gradient(circle at 50% 120%, rgba(255, 255, 255, 0.18) 0 2px, transparent 2px 14px),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .book-del {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: rgba(0, 0, 0, 0.32);
    color: rgba(255, 255, 255, 0.92);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.15s ease, background-color 0.15s ease;
  }

  .cover-wrap:hover .book-del,
  .book-del:focus-visible {
    opacity: 1;
  }

  .book-del:hover {
    background: rgba(184, 50, 39, 0.88);
  }

  .book-confirm {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-card, 11px);
    background: rgba(18, 21, 32, 0.88);
    backdrop-filter: blur(4px);
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 12px;
    font-size: 13px;
    font-weight: 600;
  }

  .book-confirm-btns {
    display: flex;
    gap: 6px;
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
  }

  .badge {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 11px;
    line-height: 1.4;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    color: var(--ink-2);
    white-space: nowrap;
  }

  .book-title {
    margin: 6px 0 0;
    font-size: 14px;
    font-weight: 650;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .meta {
    margin-top: 5px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--ink-2);
    min-width: 0;
  }

  .meta span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .book-folder-row {
    margin-top: 8px;
    min-width: 0;
  }

  .folder-select {
    width: 100%;
    max-width: 100%;
    height: 28px;
    padding: 0 6px;
    border: 1px solid var(--rule);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 11.5px;
    cursor: pointer;
  }

  .folder-select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .bar {
    height: 3px;
    background: var(--rule);
    border-radius: 3px;
    margin-top: 6px;
    overflow: hidden;
  }

  .bar i {
    display: block;
    height: 100%;
    background: var(--green-500);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 26px 22px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .empty-desc {
    margin: 0;
    max-width: 62ch;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .empty-hint {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
  }

  @media (max-width: 719px) {
    .shelf-toolbar h2 {
      font-size: 19px;
    }

    .shelf-tools {
      flex: 1 1 100%;
      justify-content: flex-start;
    }

    .shelf-search {
      flex: 1 1 160px;
      width: auto;
    }

    .shelf {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px 12px;
    }

    .book-del {
      opacity: 1;
    }

    .continue-btn {
      width: 100%;
    }

    .cover {
      padding: 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .cover,
    .book:hover .cover,
    .folder-art,
    .folder-card:hover .folder-art {
      transition: none;
      transform: none;
    }
  }
</style>