<script lang="ts">
  import { getArticle, type ArticleSummary } from '../lib';
  import {
    getImageCoverUrl,
    getPdfCoverUrl,
    hasExplicitArticleTitle,
    isFileMaterial,
    loadFirstPagePreview,
    summarizeUntitledArticle,
    type CoverLine
  } from './bookCover';

  interface Props {
    article: ArticleSummary;
    originLabel: string;
  }

  let { article, originLabel }: Props = $props();

  let isFile = $derived(isFileMaterial(article));
  let fileKindLabel = $derived(
    article.kind === 'pdf'
      ? 'PDF'
      : article.kind === 'image'
        ? '图片'
        : article.kind === 'pptx'
        ? 'PPT'
        : article.kind === 'docx'
          ? 'DOCX'
          : article.kind === 'xlsx' || article.kind === 'csv'
            ? '表格'
            : article.kind === 'markdown'
              ? 'MD'
              : '文件'
  );
  let rootEl = $state<HTMLDivElement | null>(null);
  let visible = $state(false);
  let started = false;

  let loading = $state(true);
  let pdfUrl = $state<string | null>(null);
  let previewLines = $state<CoverLine[]>([]);
  let pageLabel = $state('');
  let coverText = $state('');
  let isSummary = $state(false);

  let displayText = $derived(coverText || article.title);

  $effect(() => {
    const el = rootEl;
    if (!el || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          visible = true;
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (article.readability === 'missing-original') { loading = false; return; }
    if (!visible || started) return;
    started = true;
    void loadCover();
  });

  async function loadCover(): Promise<void> {
    loading = true;
    try {
      if (isFile) {
        if (article.kind === 'image') {
          const url = await getImageCoverUrl(article.id).catch(() => null);
          if (url) {
            pdfUrl = url;
            loading = false;
            return;
          }
        } else if (article.kind === 'pdf' || article.hasBlob) {
          const url = await getPdfCoverUrl(article.id).catch(() => null);
          if (url) {
            pdfUrl = url;
            loading = false;
            return;
          }
        }
        const preview = await loadFirstPagePreview(article);
        previewLines = preview.lines;
        pageLabel = preview.pageLabel;
        loading = false;
        return;
      }

      const loaded = await getArticle(article.id).catch(() => undefined);
      const blocks = loaded?.blocks ?? [];
      if (hasExplicitArticleTitle(article, blocks)) {
        coverText = article.title;
        isSummary = false;
        loading = false;
        return;
      }
      coverText = '正在生成摘要…';
      isSummary = true;
      const summary = await summarizeUntitledArticle(article, blocks);
      coverText = summary || article.title;
      loading = false;
    } catch {
      coverText = article.title;
      isSummary = false;
      loading = false;
    }
  }
</script>

<div class="cover-content" class:is-file-content={isFile} bind:this={rootEl}>
  <span class="src">{originLabel}</span>
  {#if isFile}
    {#if pdfUrl}
      <img class="file-pdf-img" src={pdfUrl} alt="" draggable="false" />
    {:else if previewLines.length > 0}
      <div
        class="file-page"
        class:is-slide={article.kind === 'pptx'}
        class:is-sheet={article.kind === 'xlsx' || article.kind === 'csv'}
      >
        <div class="file-page-top">
          <span class="file-page-title">{article.title}</span>
          {#if pageLabel}
            <span class="file-page-num">{pageLabel}</span>
          {/if}
        </div>
        <div class="file-page-body">
          {#each previewLines as line, index (index)}
            <p class:is-heading={line.heading}>{line.text}</p>
          {/each}
        </div>
      </div>
    {:else if loading}
      <div class="file-page is-loading">
        <span class="file-loading-kicker">{fileKindLabel}</span>
        <span class="file-loading-title">{article.title}</span>
        <span class="file-loading-text">正在截取首页…</span>
      </div>
    {:else}
      <div class="file-page is-fallback">
        <span class="file-loading-kicker">{fileKindLabel}</span>
        <span class="file-fallback-title">{article.title}</span>
        <span class="file-fallback-meta">
          {#if article.readability === 'missing-original'}缺原件 · 点击补回{:else}共 {Math.max(article.pageCount ?? 1, 1)} 页 · 首页暂无法预览{/if}
        </span>
      </div>
    {/if}
  {:else}
    <h3 class:is-summary={isSummary} class:is-loading={loading}>{displayText}</h3>
  {/if}
</div>

<style>
  .cover-content {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    width: 100%;
    height: 100%;
    min-width: 0;
  }

  .src {
    position: absolute;
    top: 13px;
    left: 16px;
    right: 40px;
    z-index: 2;
    font-size: 11px;
    opacity: 0.85;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cover-content.is-file-content .src {
    top: 10px;
    left: 10px;
    right: auto;
    max-width: calc(100% - 20px);
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.86);
    color: #333;
    opacity: 1;
    font-weight: 600;
    backdrop-filter: blur(4px);
  }

  h3 {
    margin: 0;
    margin-top: auto;
    font-family: var(--font-display);
    font-size: 18px;
    line-height: 1.35;
    font-weight: 700;
    letter-spacing: -0.01em;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
    color: var(--color-inverse, #f0f0f0);
  }

  h3.is-summary {
    font-size: 15px;
    line-height: 1.55;
    font-weight: 600;
    -webkit-line-clamp: 5;
    line-clamp: 5;
  }

  h3.is-loading {
    opacity: 0.78;
  }

  .file-pdf-img {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
    background: #fff;
  }

  .file-page {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 38px 14px 14px;
    background: #ffffff;
    color: #242424;
    text-align: left;
    overflow: hidden;
  }

  .file-page.is-slide {
    background: linear-gradient(160deg, #ffffff 0%, #f4f8fb 100%);
    padding-top: 46px;
  }

  .file-page.is-sheet {
    background:
      repeating-linear-gradient(
        to bottom,
        #ffffff 0,
        #ffffff 13px,
        #eef1f4 13px,
        #eef1f4 14px
      );
    font-family: ui-monospace, 'SFMono-Regular', Consolas, monospace;
  }

  .file-page.is-loading {
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 20px;
    text-align: center;
    color: #8a8a8a;
  }

  .file-page.is-fallback {
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 48px 18px 20px;
    text-align: center;
    background: linear-gradient(160deg, #ffffff 0%, #f4f6f8 100%);
  }

  .file-loading-kicker {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: #007fa8;
  }

  .file-loading-title {
    font-size: 12px;
    font-weight: 700;
    line-height: 1.4;
    color: #222;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }

  .file-fallback-title {
    font-family: var(--font-display, serif);
    font-size: 15px;
    font-weight: 700;
    line-height: 1.4;
    color: #222;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }

  .file-fallback-meta {
    font-size: 9.5px;
    color: #8a8a8a;
  }

  .file-loading-text {
    font-size: 11px;
  }

  .file-page-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    padding-bottom: 5px;
    border-bottom: 1px solid #e5e5e5;
    flex-shrink: 0;
  }

  .file-page-title {
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .file-page-num {
    font-size: 7.5px;
    color: #9a9a9a;
    flex-shrink: 0;
  }

  .file-page-body {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-height: 0;
    overflow: hidden;
  }

  .file-page-body p {
    margin: 0;
    font-size: 6.5px;
    line-height: 1.45;
    color: #3b3b3b;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .file-page-body p.is-heading {
    font-size: 8px;
    font-weight: 700;
    color: #1a1a1a;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
</style>
