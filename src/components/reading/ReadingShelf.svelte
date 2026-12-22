<script lang="ts">
  import { onMount } from 'svelte';
  import {
    deleteArticle,
    getArticle,
    listReadingArticles,
    onArticlesChanged,
    type Article,
    type ArticleKind,
    type ArticleSummary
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

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onGoImport: () => void;
    onGoDiscover?: () => void;
    onPreloadReader?: () => void;
  }

  let { onOpenArticle, onGoImport, onGoDiscover, onPreloadReader }: Props = $props();

  type ContinueMode = 'continue' | 'start' | 'again';
  const CONTINUE_COPY: Record<ContinueMode, { heading: string; button: string }> = {
    continue: { heading: '继续阅读', button: '继续阅读' },
    start: { heading: '开始阅读', button: '开始阅读' },
    again: { heading: '再读一遍', button: '再读一遍' }
  };

  const KIND_LABELS: Record<ArticleKind, string> = {
    web: '网页',
    pdf: 'PDF',
    text: '文本',
    sample: '示例',
    docx: 'Word',
    pptx: 'PPT',
    xlsx: 'Excel',
    csv: 'CSV',
    markdown: 'Markdown'
  };

  let articles = $state<ArticleSummary[]>([]);
  let displayCounts = $state<Record<string, DisplayCount>>({});
  let loadingList = $state(true);
  let loadError = $state('');
  let query = $state('');

  let confirmingId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let repairId = $state('');

  let continueArticle = $state<Article | null>(null);
  let continueMode = $state<ContinueMode>('start');
  let continueProgress = $state(0);
  let continueExcerpt = $state('');

  let loadSeq = 0;
  let alive = true;

  let filteredArticles = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter((article) => {
      const haystack = [article.title, article.source ?? '', article.siteName ?? '']
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  });

  let continueCount = $derived(
    continueArticle
      ? displayCountFromBlocks(continueArticle.wordCount, continueArticle.blocks)
      : null
  );

  function kindLabel(kind: ArticleKind): string {
    return KIND_LABELS[kind] ?? '资料';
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

  async function pickContinue(list: ArticleSummary[], seq: number) {
    const readable = list.filter((article) => article.readability !== 'missing-original');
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
      continueArticle = null;
      continueExcerpt = '';
      continueProgress = 0;
      return;
    }

    const full = continueArticle?.id === pick.id ? continueArticle : ((await getArticle(pick.id)) ?? null);
    if (!alive || seq !== loadSeq) return;
    continueArticle = full;
    continueMode = mode;
    continueProgress = progressOf(pick);
    continueExcerpt = full ? excerptOf(full) : '';
  }

  async function load() {
    const seq = ++loadSeq;
    loadError = '';
    try {
      const list = await listReadingArticles('reading');
      if (!alive || seq !== loadSeq) return;
      articles = list;
      loadingList = false;
      void resolveDisplayCounts(list)
        .then((map) => {
          if (alive && seq === loadSeq) displayCounts = map;
        })
        .catch(() => {});
      await pickContinue(list, seq);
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
    return () => {
      alive = false;
      unsub();
    };
  });
</script>

<section class="shelf-panel" aria-label="阅读空间书架" data-reading-section="shelf">
  <div class="shelf-toolbar">
    <div class="shelf-title-wrap">
      <h2>我的书架</h2>
      <p class="shelf-sub">
        书籍、PDF、文章与网页都在这里；英语精读材料仍在 <a href="#/english?tab=read">英语板块</a>。
      </p>
    </div>
    <div class="shelf-tools">
      {#if articles.length > 0}
        <label class="sr-only" for="reading-shelf-search">搜索阅读空间资料</label>
        <input
          id="reading-shelf-search"
          class="field-input shelf-search"
          type="search"
          placeholder="搜索标题或来源"
          bind:value={query}
        />
      {/if}
      <a class="btn btn-sm" href="#/english?tab=read">英语阅读</a>
    </div>
  </div>

  {#if loadingList}
    <p class="empty-hint" aria-busy="true">正在读取书架…</p>
  {:else if loadError}
    <div class="alert alert-error" role="alert">
      <span>{loadError}</span>
      <button type="button" class="btn btn-sm" onclick={() => void load()}>重试</button>
    </div>
  {:else if articles.length === 0}
    <div class="empty-state tile-card">
      <p class="empty-title">阅读空间还是空的</p>
      <p class="empty-desc">
        导入 PDF、文档、网页或粘贴一段正文，就会出现在这里；不需要先加入课程，也不需要放进英语板块。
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
    {#if continueArticle}
      {@const targetId = continueArticle.id}
      {@const targetPage = continueArticle.lastPage}
      {@const copy = CONTINUE_COPY[continueMode]}
      {@const pct = Math.round(continueProgress * 100)}
      <section class="continue-card tile-card" aria-labelledby="reading-continue-heading">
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
      <h3>{query.trim() ? `搜索结果 · ${filteredArticles.length} 份` : `全部资料 · ${articles.length} 份`}</h3>
      {#if query.trim()}
        <button type="button" class="sub-link" onclick={() => (query = '')}>清除搜索</button>
      {/if}
    </div>

    {#if filteredArticles.length === 0}
      <div class="empty-state tile-card">
        <p class="empty-title">没有找到匹配的资料</p>
        <p class="empty-desc">试试更换关键词，或清除搜索查看全部资料。</p>
      </div>
    {:else}
      <div class="shelf">
        {#each filteredArticles as article (article.id)}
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
              <span class="badge">{kindLabel(article.kind)}</span>
              <span class="badge">{progressLabel(readingProgress(article))}</span>
            </div>

            <h4 class="book-title">{article.title}</h4>
            <div class="meta">
              <span>{materialCountLabel(article)}</span>
              <span>{articleOriginLabel(article)}</span>
            </div>
            <div class="bar" aria-hidden="true">
              <i style="width: {Math.round(readingProgress(article) * 100)}%"></i>
            </div>
          </article>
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
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .shelf-search {
    width: min(220px, 100%);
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
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 175px), 1fr));
    gap: 20px;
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

    .shelf {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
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
    .book:hover .cover {
      transition: none;
      transform: none;
    }
  }
</style>
