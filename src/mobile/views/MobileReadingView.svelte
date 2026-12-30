<script lang="ts">
  /**
   * 阅读 · 晴空书架 + 沉浸阅读器
   * - 顶部三目录弹簧胶囊 + 晴空主行动卡 + 精致图标书架卡片流
   * - 点开已缓存资料直接进入沉浸阅读器（MobileSplitReader / MobileReaderShell）
   * - 支持多标签、Floating UI 选词查词、点「向 Ice 提问」带原文引用呼出 Ice 抽屉
   * - 平板横屏解锁双文件分屏对照；手机单列、竖屏 2 列、横屏 3 列
   */
  import { onDestroy, onMount } from 'svelte';
  import {
    classifyShelfArticle,
    listArticles,
    listLocalArticleIds,
    listSpaces,
    type AiMessage,
    type Article,
    type Block,
    type CompanionClientConfig,
    type DictEntry,
    type ArticleSummary,
    type StudySpace
  } from '../../lib';
  import * as libApi from '../../lib';
  import Icon, { type IconName } from '../../components/Icon.svelte';
  import { androidBridge, type MobileFormFactor } from '../bridge';
  import MobileSegmentedTabs from '../components/MobileSegmentedTabs.svelte';
  import { mobileToast } from '../theme/toast.svelte';
  import MobileSplitReader, {
    type SplitArticle
  } from '../components/reader/MobileSplitReader.svelte';
  import type {
    ReaderLookupInfo,
    ReaderWordSelection
  } from '../components/reader/MobileReaderShell.svelte';
  import type { IceWordQuestionContext } from '../components/reader/MobileWordLookupPopover.svelte';
  import type { MobileIceActivity } from '../components/ice/mobileIceRuntime';
  import {
    LOCAL_IMPORT_ACCEPT,
    classifyMaterialKind,
    describeImportError,
    getMaterialBlob,
    importLocalFiles,
    isCompanionPaired,
    pullArticleFromCompanion,
    type MaterialRenderKind
  } from '../components/reader/mobileFileImporter';

  type ShelfTab = 'shelf' | 'english' | 'personal';
  type ReaderArticle = SplitArticle & {
    kind?: MaterialRenderKind;
    pdfBlob?: Blob;
    imageBlob?: Blob;
  };

  interface Props {
    formFactor: MobileFormFactor;
    active?: boolean;
    onNavigate: (route: string) => void;
    onOpenIce: (context?: { prompt?: string; label?: string }) => void;
    openArticleId?: string | null;
    initialArticleId?: string | null;
    onImmersiveChange?: (immersive: boolean) => void;
    /** 把用户当前在做什么（正在阅读的资料）同步给宿主，随 Ice 请求发往电脑端。 */
    onActivityChange?: (activity: MobileIceActivity | null) => void;
  }

  let {
    formFactor,
    active = true,
    onNavigate,
    onOpenIce,
    openArticleId = null,
    initialArticleId = null,
    onImmersiveChange,
    onActivityChange
  }: Props = $props();

  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const margin = $derived(formFactor === 'phone' ? '16' : '24');
  const columns = $derived(
    formFactor === 'phone' ? '1' : formFactor === 'tablet-portrait' ? '2' : 'auto'
  );

  const TABS: { key: ShelfTab; label: string; icon: IconName }[] = [
    { key: 'shelf', label: '书架', icon: 'library' },
    { key: 'english', label: '英语', icon: 'english' },
    { key: 'personal', label: '个人收藏', icon: 'bookmark' }
  ];

  const KIND_LABELS: Record<string, string> = {
    article: '文章',
    web: '网页',
    html: '网页',
    pdf: 'PDF',
    text: '文本',
    markdown: 'Markdown',
    docx: 'Word',
    pptx: 'PPT',
    xlsx: '表格',
    csv: '表格',
    image: '图片',
    sample: '示例'
  };

  let tab = $state<ShelfTab>('shelf');
  let articles = $state<ArticleSummary[]>([]);
  let cachedIds = $state<Set<string>>(new Set());
  let spaces = $state<StudySpace[]>([]);
  let loading = $state(true);

  // 沉浸阅读器状态（多标签 + 横屏双分屏）
  let readerOpen = $state(false);
  let readerMounted = $state(false);
  let readerMountTimer: ReturnType<typeof setTimeout> | null = null;
  let readerArticles = $state<ReaderArticle[]>([]);
  let activeReaderId = $state('');
  let readerSplit = $state(false);
  let splitRightId = $state<string | null>(null);
  let selectedWord = $state<string | null>(null);
  let savedWords = $state<Set<string>>(new Set());
  let lastSelection = $state<ReaderWordSelection | null>(null);
  const checkedWords = new Set<string>();
  const lookupCache = new Map<string, ReaderLookupInfo>();
  const lookupEntries = new Map<string, DictEntry>();

  // 本机导入 / 云端一键拉取状态
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let importing = $state(false);
  let importLabel = $state('');
  let companionPaired = $state(false);
  let cloudTarget = $state<ArticleSummary | null>(null);
  let cloudPulling = $state(false);
  let cloudProgressLabel = $state('');
  let cloudProgressPercent = $state<number | null>(null);
  let cloudError = $state('');

  const requestedOpenId = $derived((openArticleId ?? initialArticleId ?? '').trim());
  let lastAutoOpenedId = '';
  let reportedActivityKey = '';

  onMount(() => {
    void load();
  });

  onDestroy(() => {
    if (readerMountTimer) {
      clearTimeout(readerMountTimer);
      readerMountTimer = null;
    }
    if (readerOpen) {
      androidBridge.setImmersiveMode(false);
      onImmersiveChange?.(false);
    }
    if (reportedActivityKey) {
      reportedActivityKey = '';
      onActivityChange?.(null);
    }
  });

  $effect(() => {
    const id = requestedOpenId;
    if (!id || loading || id === lastAutoOpenedId) return;
    lastAutoOpenedId = id;
    void openArticleById(id);
  });

  $effect(() => {
    if (!active) return;
    if (!readerOpen) return;
    return androidBridge.onSystemBack(() => {
      androidBridge.haptic('snap');
      closeReader();
      return true;
    });
  });

  // 云端资料拉取确认弹窗打开时，系统返回键先关闭弹窗（拉取中则暂不打断传输）。
  $effect(() => {
    if (!active || !cloudTarget) return;
    return androidBridge.onSystemBack(() => {
      if (cloudPulling) return true;
      cancelCloudPull();
      return true;
    });
  });

  async function load() {
    loading = true;
    const [articleRes, cachedRes, spaceRes] = await Promise.allSettled([
      listArticles(),
      listLocalArticleIds(),
      listSpaces()
    ]);
    if (articleRes.status === 'fulfilled') {
      articles = articleRes.value.filter((item) => !item.deletedAt);
    } else {
      articles = [];
    }
    cachedIds = cachedRes.status === 'fulfilled' ? cachedRes.value : new Set<string>();
    spaces = spaceRes.status === 'fulfilled' ? spaceRes.value : [];
    companionPaired = isCompanionPaired();
    loading = false;
  }

  async function callLib(name: string, ...args: unknown[]): Promise<unknown> {
    try {
      const api = libApi as unknown as Record<string, unknown>;
      const fn = api[name];
      if (typeof fn !== 'function') return undefined;
      return await (fn as (...a: unknown[]) => unknown)(...args);
    } catch {
      return undefined;
    }
  }

  function isEnglishArticle(article: ArticleSummary): boolean {
    if (classifyShelfArticle(article) === 'english') return true;
    // Daily English pushes live under reading namespace but belong to the English shelf;
    // the People's Daily e-paper issue is not English reading material.
    return Boolean(article.dailyPush) && article.dailyPush?.source !== '人民日报电子版';
  }

  function isCourseArticle(article: ArticleSummary): boolean {
    return !isEnglishArticle(article) && classifyShelfArticle(article) === 'course';
  }

  function isPersonalArticle(article: ArticleSummary): boolean {
    return !isEnglishArticle(article) && !isCourseArticle(article) && !article.dailyPush;
  }

  function belongsTo(article: ArticleSummary, target: ShelfTab): boolean {
    if (target === 'shelf') return true;
    if (target === 'english') return isEnglishArticle(article);
    return isPersonalArticle(article);
  }

  const counts = $derived.by(() => {
    const result: Record<ShelfTab, number> = { shelf: 0, english: 0, personal: 0 };
    for (const article of articles) {
      result.shelf += 1;
      if (isEnglishArticle(article)) result.english += 1;
      else if (isPersonalArticle(article)) result.personal += 1;
    }
    return result;
  });

  const activeArticles = $derived(articles.filter((article) => belongsTo(article, tab)));
  const cachedCount = $derived(articles.filter((article) => cachedIds.has(article.id)).length);

  const heroArticle = $derived.by(() => {
    const cached = activeArticles.filter((article) => cachedIds.has(article.id));
    if (cached.length === 0) return null;
    return [...cached].sort(
      (a, b) =>
        (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) ||
        clampProgress(b.progress) - clampProgress(a.progress)
    )[0];
  });

  const shelfArticles = $derived(
    !readerOpen && heroArticle
      ? activeArticles.filter(article => article.id !== heroArticle?.id)
      : activeArticles
  );

  const currentArticle = $derived(
    readerArticles.find((article) => article.id === activeReaderId) ?? null
  );

  const ACTIVITY_EXCERPT_LIMIT = 6000;

  function readingActivity(): MobileIceActivity | null {
    if (!readerOpen) return null;
    const article = currentArticle;
    if (!article) return null;
    const title = article.title?.trim() || '未命名资料';
    const text = article.paragraphs
      .map((paragraph) => paragraph.trim())
      .filter(Boolean)
      .join('\n')
      .trim();
    const excerpt =
      text.length > ACTIVITY_EXCERPT_LIMIT ? `${text.slice(0, ACTIVITY_EXCERPT_LIMIT)}…` : text;
    return {
      kind: 'reading',
      label: `正在阅读《${title}》`,
      articleId: article.id,
      articleTitle: title,
      ...(excerpt ? { excerpt } : {})
    };
  }

  $effect(() => {
    if (!active) {
      if (reportedActivityKey) {
        reportedActivityKey = '';
        onActivityChange?.(null);
      }
      return;
    }
    if (!onActivityChange) return;
    const activity = readingActivity();
    const key = activity
      ? `${activity.articleId ?? ''}|${activity.articleTitle ?? ''}|${(activity.excerpt ?? '').length}`
      : '';
    if (key === reportedActivityKey) return;
    reportedActivityKey = key;
    onActivityChange(activity);
  });

  const vocabSaved = $derived(
    selectedWord ? savedWords.has(selectedWord.toLowerCase()) : false
  );

  function selectTab(next: ShelfTab) {
    if (next === tab) return;
    androidBridge.haptic('selection');
    tab = next;
  }

  function spaceName(spaceId: string | undefined): string {
    if (!spaceId) return '';
    return spaces.find((space) => space.id === spaceId)?.name ?? '';
  }

  function clampProgress(value: number | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
  }

  function metaLine(article: ArticleSummary): string {
    const parts: string[] = [];
    parts.push(KIND_LABELS[article.kind] ?? article.kind.toUpperCase());
    const space = spaceName(article.spaceId);
    if (space) parts.push(space);
    else if (article.siteName) parts.push(article.siteName);
    else if (article.source && article.source.length <= 32) parts.push(article.source);
    return parts.join(' · ');
  }

  function openArticle(article: ArticleSummary) {
    if (cachedIds.has(article.id)) {
      androidBridge.haptic('tap');
      onNavigate(`read/${article.id}`);
      openReaderFor(article);
      return;
    }
    androidBridge.haptic('toast');
    if (isCompanionPaired()) {
      companionPaired = true;
      cloudTarget = article;
      cloudError = '';
      cloudProgressLabel = '';
      cloudProgressPercent = null;
      cloudPulling = false;
      return;
    }
    mobileToast.info('这份资料仅在云端', '先在电脑伴侣同步页完成配对，之后点一下即可直接拉取阅读');
  }

  async function openArticleById(articleId: string) {
    const id = articleId.trim();
    if (!id) return;
    let article = articles.find((item) => item.id === id);
    if (!article) {
      const summary = (await callLib('getArticleSummary', id)) as ArticleSummary | undefined;
      if (summary) article = summary;
    }
    if (!article) {
      const detail = (await callLib('getArticle', id)) as
        | (ArticleSummary & { blocks?: Block[] })
        | undefined;
      if (detail) article = detail as ArticleSummary;
    }
    if (!article && cachedIds.has(id)) {
      article = {
        id,
        title: '阅读资料',
        kind: 'text',
        wordCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        progress: 0
      };
    }
    if (!article) {
      mobileToast.warning('没有找到这份资料', '它可能已从书架中移除');
      return;
    }
    if (!cachedIds.has(article.id) && (companionPaired || isCompanionPaired())) {
      companionPaired = true;
      cloudTarget = article;
      cloudError = '';
      cloudProgressLabel = '';
      cloudProgressPercent = null;
      cloudPulling = false;
      return;
    }
    openReaderFor(article);
  }

  function openHero() {
    if (heroArticle) {
      openArticle(heroArticle);
    } else {
      askIce();
    }
  }

  function setReaderImmersive(enabled: boolean) {
    androidBridge.setImmersiveMode(enabled);
    onImmersiveChange?.(enabled);
  }

  function openReaderFor(article: ArticleSummary) {
    setReaderImmersive(true);
    androidBridge.warmEnglishTts();
    const wasMounted = readerMounted;
    readerOpen = true;
    activeReaderId = article.id;
    lastSelection = null;
    selectedWord = null;
    if (!wasMounted && !readerMountTimer) {
      readerMountTimer = setTimeout(() => {
        readerMountTimer = null;
        if (readerOpen) readerMounted = true;
      }, 0);
    }
    const existing = readerArticles.find((item) => item.id === article.id);
    if (!existing) {
      const next: ReaderArticle = {
        id: article.id,
        title: article.title,
        subtitle: metaLine(article),
        paragraphs: ['正在展开正文…']
      };
      readerArticles = [...readerArticles, next];
      void loadReaderArticle(article);
    } else if (existing.paragraphs.length === 0) {
      void loadReaderArticle(article);
    }
  }

  function summaryOf(article: Article): ArticleSummary {
    return article as unknown as ArticleSummary;
  }

  function blocksToParagraphs(blocks: Block[] | undefined): string[] {
    if (!Array.isArray(blocks)) return [];
    return blocks
      .map((block) => (block?.text ?? '').trim())
      .filter((text) => text.length > 0);
  }

  function pagesToParagraphs(pages: unknown): string[] {
    if (!Array.isArray(pages)) return [];
    const out: string[] = [];
    for (const raw of pages) {
      const page = raw as { blocks?: Block[]; text?: string };
      const fromBlocks = blocksToParagraphs(page.blocks);
      if (fromBlocks.length > 0) {
        out.push(...fromBlocks);
      } else if (typeof page.text === 'string') {
        out.push(
          ...page.text
            .split(/\n+/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0)
        );
      }
    }
    return out;
  }

  function fallbackParagraphs(article: ArticleSummary): string[] {
    if (article.kind === 'image') {
      return ['这是一份图片资料，当前以沉浸阅读模式打开；图片原件可在电脑端查看或重新导入。'];
    }
    return ['这份资料暂无可读文字内容，可能为扫描件或纯图片原件；可返回书架稍后重试，或在电脑端打开。'];
  }

  async function loadReaderArticle(article: ArticleSummary) {
    const [detailRes, pagesRes, material] = await Promise.all([
      callLib('getArticle', article.id),
      callLib('getArticlePages', article.id),
      getMaterialBlob(article.id)
    ]);
    const detail = detailRes as { blocks?: Block[]; rawHtml?: string } | undefined;
    let paragraphs: string[] = [];
    if (detail?.blocks?.length) {
      paragraphs = blocksToParagraphs(detail.blocks);
    }
    if (paragraphs.length === 0) {
      paragraphs = pagesToParagraphs(pagesRes);
    }
    const rawHtml =
      typeof detail?.rawHtml === 'string' && detail.rawHtml.trim() ? detail.rawHtml : undefined;
    const kind: MaterialRenderKind =
      material?.kind ??
      classifyMaterialKind({ kind: article.kind, fileName: article.source });
    if (paragraphs.length === 0) {
      if (kind === 'pdf' && !material) paragraphs = fallbackParagraphs(article);
      else if (kind === 'pdf') paragraphs = ['这是一份 PDF 原件，已交给高清分页画布渲染。'];
      else if (kind === 'image' && !material) paragraphs = fallbackParagraphs(article);
      else if (kind === 'image') paragraphs = ['这是一份图片原件，可双指缩放查看原图。'];
      else paragraphs = fallbackParagraphs(article);
    }
    readerArticles = readerArticles.map((item) =>
      item.id === article.id
        ? {
            ...item,
            kind,
            html: rawHtml,
            pdfBlob: kind === 'pdf' ? material?.blob : undefined,
            imageBlob: kind === 'image' ? material?.blob : undefined,
            paragraphs
          }
        : item
    );
  }

  function triggerImport() {
    if (importing) return;
    androidBridge.haptic('tap');
    fileInputEl?.click();
  }

  async function handleImportInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0) return;
    await importFiles(files);
  }

  async function importFiles(files: File[]) {
    if (importing) return;
    importing = true;
    importLabel = files.length === 1 ? `正在导入 ${files[0].name || '文件'}…` : `正在导入 1/${files.length}…`;
    try {
      const result = await importLocalFiles(files, {
        onProgress: (p) => {
          importLabel =
            p.total === 1
              ? `正在导入 ${p.fileName}…`
              : `正在导入 ${p.index + 1}/${p.total}：${p.fileName}`;
        }
      });
      if (result.imported.length > 0) {
        const nextCached = new Set(cachedIds);
        const byId = new Map(articles.map((item) => [item.id, item]));
        for (const item of result.imported) {
          nextCached.add(item.id);
          if (!byId.has(item.id)) byId.set(item.id, summaryOf(item));
        }
        cachedIds = nextCached;
        articles = [...byId.values()].sort(
          (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
        );
        const first = result.imported[0];
        const summary = summaryOf(first);
        tab = belongsTo(summary, 'english')
          ? 'english'
          : belongsTo(summary, 'personal')
            ? 'personal'
            : 'shelf';
        androidBridge.haptic('tap');
        openReaderFor(summary);
        if (result.failed.length > 0) {
          mobileToast.warning(
            '部分文件已导入',
            `${result.imported.length} 个成功，${result.failed.length} 个失败：${result.failed[0].message}`
          );
        } else {
          mobileToast.success(
            '已导入本机文件',
            result.imported.length === 1
              ? `已缓存到本机并打开《${first.title}》`
              : `已导入并缓存 ${result.imported.length} 个文件`
          );
        }
      }
      if (!result.imported.length && result.failed.length > 0) {
        mobileToast.error('导入失败', `${result.failed[0].fileName}：${result.failed[0].message}`);
      } else if (result.imported.length === 0) {
        mobileToast.warning('没有可导入的文件', '请选择 PDF、DOCX、TXT、MD、网页或图片文件');
      }
    } catch (err) {
      mobileToast.error('导入失败', describeImportError(err));
    } finally {
      importing = false;
      importLabel = '';
    }
  }

  function cancelCloudPull() {
    if (cloudPulling) return;
    androidBridge.haptic('selection');
    cloudTarget = null;
    cloudError = '';
    cloudProgressLabel = '';
    cloudProgressPercent = null;
  }

  async function confirmCloudPull() {
    const target = cloudTarget;
    if (!target || cloudPulling) return;
    androidBridge.haptic('tap');
    cloudPulling = true;
    cloudError = '';
    cloudProgressLabel = '正在连接电脑伴侣…';
    cloudProgressPercent = null;
    try {
      await pullArticleFromCompanion(target.id, {
        onProgress: (p) => {
          cloudProgressLabel = p.label;
          cloudProgressPercent = p.percent;
        }
      });
      const nextCached = new Set(cachedIds);
      nextCached.add(target.id);
      cachedIds = nextCached;
      if (!articles.some((item) => item.id === target.id)) {
        articles = [target, ...articles];
      }
      cloudTarget = null;
      cloudProgressLabel = '';
      cloudProgressPercent = null;
      mobileToast.success('资料已拉取到本机', `正在打开《${target.title}》`);
      openReaderFor(target);
    } catch (err) {
      const message = describeImportError(err);
      cloudError = message;
      mobileToast.error('拉取失败', message);
    } finally {
      cloudPulling = false;
    }
  }

  function resolveLookup(
    word: string,
    _context: string
  ): ReaderLookupInfo | null | Promise<ReaderLookupInfo | null> {
    const key = word.toLowerCase();
    const cached = lookupCache.get(key);
    if (cached) return cached;
    return (async () => {
      const res = (await callLib('lookup', word)) as
        | { query?: string; entry?: DictEntry | null }
        | undefined;
      if (!res) return null;
      const entry = res.entry ?? null;
      if (entry) lookupEntries.set(key, entry);
      const senses = entry?.senses ?? [];
      const info: ReaderLookupInfo = {
        word: res.query ?? entry?.word ?? word,
        phonetic: entry?.phonetic ? `/${entry.phonetic}/` : undefined,
        definition: senses.length
          ? senses
              .map((sense) => `${sense.pos ? `${sense.pos} ` : ''}${sense.meaning}`.trim())
              .join('；')
          : '离线词典未命中该词'
      };
      if (entry) lookupCache.set(key, info);
      return info;
    })();
  }

  function speakWord(word: string) {
    try {
      void androidBridge.speakEnglish(word, { voiceId: 'ljspeech' }).catch(() => {});
    } catch {
      // ignore speak errors
    }
  }

  const translationCache = new Map<string, string>();

  function translationErrorMessage(error: unknown): string {
    const raw = error instanceof Error ? error.message.trim() : '';
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'aborted' || /^aborted$/i.test(error instanceof Error ? error.name : '')) return '';
    if (code === 'no-key' || /还没有设置 AI|未配置 AI/i.test(raw)) {
      return '还没有可用的翻译引擎，请先连接电脑伴侣或配置 AI 接口';
    }
    if (code === 'network' || code === 'cors') return raw || '网络不可用，暂时无法翻译';
    return raw || '翻译暂时不可用，请稍后重试';
  }

  async function readCompanionCapabilitiesForTranslation(
    config: CompanionClientConfig,
    force = false
  ) {
    try {
      const { fetchCompanionCapabilities } = await import('../bridge/companionCapabilities');
      return await fetchCompanionCapabilities({ config, force, timeoutMs: 4000 });
    } catch {
      return null;
    }
  }

  async function resolveCompanionAiForTranslation(): Promise<CompanionClientConfig | null> {
    let companionConfig = (await callLib('getCompanionConfig')) as CompanionClientConfig | null;
    if (!companionConfig) return null;
    let caps = await readCompanionCapabilitiesForTranslation(companionConfig, false);
    if (!caps) {
      // 端点可能因换网/热点失效：刷新 LAN / VPN / P2P 跨网端点后再握手。
      const refreshed = await callLib('refreshCompanionConnection', {
        force: true,
        allowRestart: true
      });
      if (!refreshed) return null;
      const next = (await callLib('getCompanionConfig')) as CompanionClientConfig | null;
      if (!next) return null;
      companionConfig = next;
      caps = await readCompanionCapabilitiesForTranslation(companionConfig, true);
    }
    return caps?.aiChat === true ? companionConfig : null;
  }

  async function requestCompanionTranslation(
    config: CompanionClientConfig,
    text: string
  ): Promise<string> {
    const { streamViaCompanionAiChat } = await import('../components/ice/mobileIceRuntime');
    const messages: AiMessage[] = [
      {
        role: 'system',
        content:
          '你是英译中翻译助手。只输出简体中文译文，忠实、自然、准确；不要解释，不要保留原文，也不要添加引号。'
      },
      { role: 'user', content: text }
    ];
    const reply = await streamViaCompanionAiChat(config, messages, {
      maxTokens: 1600,
      temperature: 0.2
    });
    return String(reply ?? '').trim();
  }

  async function translateParagraphText(source: string, context?: string): Promise<string> {
    const text = source.trim();
    if (!text) return '';
    const cached = translationCache.get(text);
    if (cached) return cached;

    // 优先级：已配对电脑伴侣 AI（支持局域网 / USB / P2P 跨网）> 本机 API 直连兜底。
    let companionError: unknown = null;
    const companionConfig = await resolveCompanionAiForTranslation().catch(() => null);
    if (companionConfig) {
      try {
        const value = await requestCompanionTranslation(companionConfig, text);
        if (value) {
          translationCache.set(text, value);
          return value;
        }
      } catch (error) {
        companionError = error;
        try {
          const refreshed = await callLib('refreshCompanionConnection', {
            force: true,
            allowRestart: true
          });
          if (refreshed) {
            const next = (await callLib('getCompanionConfig')) as CompanionClientConfig | null;
            if (next) {
              const caps = await readCompanionCapabilitiesForTranslation(next, true);
              if (caps?.aiChat === true) {
                const value = await requestCompanionTranslation(next, text);
                if (value) {
                  translationCache.set(text, value);
                  return value;
                }
              }
            }
          }
        } catch (retryError) {
          companionError = retryError;
        }
      }
    }

    let apiError: unknown = null;
    const api = libApi as unknown as {
      translateText?: (input: string, ctx?: string) => Promise<{ text?: string }>;
    };
    if (typeof api.translateText === 'function') {
      try {
        const result = await api.translateText(text, context);
        const value = typeof result?.text === 'string' ? result.text.trim() : '';
        if (value) {
          translationCache.set(text, value);
          return value;
        }
        apiError = new Error('翻译接口没有返回译文');
      } catch (error) {
        apiError = error;
      }
    }
    const apiNoKey =
      apiError &&
      typeof apiError === 'object' &&
      (apiError as { code?: unknown }).code === 'no-key';
    const chosenError = apiNoKey && companionError ? companionError : apiError ?? companionError;
    const message = translationErrorMessage(chosenError);
    throw new Error(message || '翻译暂时不可用，请稍后重试');
  }

  function handleSelectWord(selection: ReaderWordSelection | null) {
    lastSelection = selection;
    selectedWord = selection?.word ?? null;
    if (!selection) return;
    const key = selection.word.toLowerCase();
    if (checkedWords.has(key)) return;
    checkedWords.add(key);
    void callLib('getSavedWord', key).then((saved) => {
      if (!saved) return;
      const next = new Set(savedWords);
      next.add(key);
      savedWords = next;
    });
  }

  async function toggleVocab(word: string, next: boolean) {
    const key = word.toLowerCase();
    if (!next) {
      await callLib('unsaveWord', key);
      const updated = new Set(savedWords);
      updated.delete(key);
      savedWords = updated;
      return;
    }
    let entry = lookupEntries.get(key) ?? null;
    if (!entry) {
      const res = (await callLib('lookup', word)) as { entry?: DictEntry | null } | undefined;
      entry = res?.entry ?? null;
      if (entry) lookupEntries.set(key, entry);
    }
    if (!entry) return;
    const article = currentArticle;
    const sentence =
      lastSelection && lastSelection.word.toLowerCase() === key ? lastSelection.context : '';
    await callLib('saveWord', entry, {
      articleId: article?.id ?? '',
      articleTitle: article?.title ?? '',
      sentence,
      addedAt: Date.now()
    });
    const updated = new Set(savedWords);
    updated.add(key);
    savedWords = updated;
    checkedWords.add(key);
  }

  function handleAskIce(ctx: IceWordQuestionContext) {
    const title = currentArticle?.title?.trim();
    const prompt = title ? `${ctx.prompt}\n\n—— 选自《${title}》` : ctx.prompt;
    androidBridge.haptic('tap');
    onOpenIce({ prompt, label: ctx.label });
  }

  function closeReaderTab(id: string) {
    const index = readerArticles.findIndex((item) => item.id === id);
    if (index < 0) return;
    const next = readerArticles.filter((item) => item.id !== id);
    readerArticles = next;
    if (splitRightId === id) splitRightId = null;
    if (next.length === 0) {
      closeReader();
      return;
    }
    if (activeReaderId === id) {
      const fallback = next[Math.max(0, index - 1)] ?? next[0];
      activeReaderId = fallback.id;
    }
  }

  function closeReader() {
    if (readerMountTimer) {
      clearTimeout(readerMountTimer);
      readerMountTimer = null;
    }
    androidBridge.stopSpeaking();
    setReaderImmersive(false);
    lastSelection = null;
    selectedWord = null;
    readerMounted = false;
    readerOpen = false;
    readerSplit = false;
  }

  function goSync() {
    androidBridge.haptic('selection');
    onNavigate('sync');
  }

  function askIce() {
    androidBridge.haptic('tap');
    onOpenIce({ prompt: '帮我从书架挑一篇今天适合读的资料', label: '阅读' });
  }
</script>

<div
  class="m-view m-reading m-page"
  data-view="reading"
  data-form-factor={formFactor}
  data-margin={margin}
  data-columns={columns}
  data-has-side-pane={isLandscape ? 'true' : 'false'}
  data-reader-open={readerOpen ? 'true' : 'false'}
>
  <header class="m-reading-head">
    <div class="m-reading-copy">
      <h1 class="m-page-title">阅读</h1>
    </div>
    <div class="m-reading-actions">
      <button
        type="button"
        class="m-sync-entry m-import-entry m-pressable"
        data-action="import-local"
        onclick={triggerImport}
        disabled={importing}
      >
        <Icon name="plus" size={20} />
        <span>{importing ? importLabel : '导入本机文件'}</span>
      </button>
      {#if !isLandscape}
        <button
          type="button"
          class="m-sync-entry m-pressable"
          data-action="sync-cache"
          onclick={goSync}
        >
          <span>管理缓存</span>
        </button>
      {/if}
      <input
        bind:this={fileInputEl}
        class="m-import-input"
        type="file"
        multiple
        accept={LOCAL_IMPORT_ACCEPT}
        aria-label="导入本机文件"
        data-import-input="true"
        onchange={handleImportInput}
      />
    </div>
  </header>

  {#snippet continuedReading()}
    {#if !readerOpen && heroArticle}
      <section
        class="m-sky-hero m-reading-hero m-pressable"
        data-hero-action="continue"
        aria-label={`继续阅读 ${heroArticle.title}`}
      >
        <button type="button" class="m-hero-btn" data-article-id={heroArticle.id} data-cached="true" onclick={openHero}>
          <span class="m-hero-top">
            <span class="m-hero-kicker">本机已缓存</span>
          </span>
          <span class="m-hero-title">
            {heroArticle.title}
          </span>
          <span class="m-hero-sub">
            {metaLine(heroArticle)} · {clampProgress(heroArticle.progress) > 0
              ? `已读 ${Math.round(clampProgress(heroArticle.progress) * 100)}%` : '随时接着读'}
          </span>
          <span class="m-hero-cta">
            <span>{clampProgress(heroArticle.progress) > 0 ? '继续阅读' : '打开阅读'}</span>
          </span>
        </button>
      </section>
    {/if}
  {/snippet}

  <div class="m-reading-layout" class:has-side={isLandscape}>
    <div class="m-reading-main">
      <div class="m-shelf-tabs">
        <MobileSegmentedTabs
          items={TABS}
          value={tab}
          ariaLabel="书架分类"
          dataKey="shelf-tab"
          {counts}
          onSelect={(key) => selectTab(key as ShelfTab)}
        />
      </div>

      {#if !isLandscape}
        {@render continuedReading()}
      {/if}

      {#if loading}
        <div class="m-shelf-state m-card m-skeleton-wrap" data-state="loading">
          {#each [0, 1] as index (index)}
            <div class="m-skeleton-card" aria-hidden="true">
              <span class="m-skeleton-line w70"></span>
              <span class="m-skeleton-line w45"></span>
            </div>
          {/each}
          <p class="m-sr-only">正在读取书架…</p>
        </div>
      {:else if activeArticles.length === 0}
        <div class="m-empty-shelf-grid" data-state="empty-shelf">
          <div class="m-shelf-state m-empty-shelf m-card">
            <span class="m-empty-ice" aria-hidden="true">
              <img src="./ice/academy.webp" alt="" draggable="false" />
            </span>
            <div class="m-empty-copy">
              <p class="m-state-title">
                {tab === 'shelf' ? '书架还是空的' : tab === 'english' ? '英语资料架是空的' : '还没有个人收藏'}
              </p>
              <p class="m-state-sub">
                {tab === 'shelf'
                  ? '在电脑端导入课件并同步后，会按课程自动归档；也可以从本机导入 PDF / 课件。'
                  : tab === 'english'
                    ? '每日轻量英文推送与英语精读材料会出现在这里。'
                    : '可直接导入本机 PDF、DOCX、Markdown、HTML 网页与图片。'}
              </p>
            </div>
            <div class="m-state-actions">
              <button type="button" class="m-empty-action is-primary m-pressable" onclick={triggerImport}>
                <Icon name="upload" size={18} />
                <span>导入本机文件</span>
              </button>
              <button type="button" class="m-empty-action m-pressable" onclick={goSync}>
                <Icon name="sync" size={18} />
                <span>去同步页拉取</span>
              </button>
            </div>
          </div>
        </div>
      {:else}
        <div class="m-shelf-grid" data-shelf-grid="true" data-columns={columns}>
          {#each shelfArticles as article, index (article.id)}
            {@const cached = cachedIds.has(article.id)}
            {@const progress = clampProgress(article.progress)}
            <button
              type="button"
              class="m-shelf-card m-card m-pressable"
              class:is-cloud={!cached}
              data-article-id={article.id}
              data-cached={cached ? 'true' : 'false'}
              style={`--stagger: ${Math.min(index, 8) * 34}ms;`}
              onclick={() => openArticle(article)}
            >
              <span class="m-shelf-title">{article.title}</span>
              <span class="m-shelf-meta">
                <span class="m-shelf-kind">{metaLine(article)}</span>
                <span class="m-cache-badge" class:is-local={cached}>
                  {cached ? '本机已缓存' : '仅云端'}
                </span>
              </span>
              {#if progress > 0}
                <span class="m-shelf-progress">
                  <span class="m-progress-track" aria-hidden="true">
                    <span class="m-progress-fill" style:transform={`scaleX(${progress})`}></span>
                  </span>
                  <span class="m-progress-label">已读 {Math.round(progress * 100)}%</span>
                </span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if isLandscape}
      <aside class="m-reading-side" data-side-pane="reading" aria-label="继续阅读与本机缓存">
        {@render continuedReading()}
        <section class="m-reading-side-card m-card" aria-label="本机缓存概览">
          <div class="m-side-head">
            <h2 class="m-side-title">本机缓存</h2>
            <span class="m-side-count">{cachedCount} 篇</span>
          </div>
          <p class="m-side-meta">已缓存资料可离线全屏阅读，其余按需从电脑拉取。</p>
          <button
            type="button"
            class="m-ghost-btn m-pressable"
            data-action="sync-cache"
            onclick={goSync}
          >
            <Icon name="sync" size={15} />
            <span>已缓存 {cachedCount} 篇 · 管理</span>
          </button>
        </section>
      </aside>
    {/if}
  </div>

  {#if cloudTarget}
    <div
      class="m-cloud-backdrop"
      data-cloud-pull-dialog="true"
      role="dialog"
      aria-modal="true"
      aria-label="拉取云端资料"
    >
      <div class="m-cloud-sheet m-card">
        <p class="m-cloud-kicker">
          <Icon name="sync" size={15} />
          <span>电脑伴侣 · 按需拉取</span>
        </p>
        <h2 class="m-cloud-title">{cloudTarget.title}</h2>
        <p class="m-cloud-sub">
          {cloudProgressLabel || '这份资料尚未缓存到本机，现在从电脑拉取原件并直接打开阅读。'}
        </p>
        {#if cloudPulling}
          <div class="m-cloud-progress" data-cloud-pull-progress="true">
            <span class="m-progress-track" aria-hidden="true">
              <span
                class="m-progress-fill"
                style:transform={`scaleX(${(cloudProgressPercent ?? 0) / 100})`}
              ></span>
            </span>
            <span class="m-cloud-progress-label">
              {cloudProgressPercent !== null ? `${cloudProgressPercent}%` : '传输中…'}
            </span>
          </div>
        {/if}
        {#if cloudError}
          <p class="m-cloud-error" role="alert">{cloudError}</p>
        {/if}
        <div class="m-cloud-actions">
          <button
            type="button"
            class="m-ghost-btn m-pressable"
            data-action="cloud-pull-cancel"
            onclick={cancelCloudPull}
            disabled={cloudPulling}
          >
            取消
          </button>
          <button
            type="button"
            class="m-ghost-btn is-sky m-pressable"
            data-action="cloud-pull-confirm"
            onclick={confirmCloudPull}
            disabled={cloudPulling}
          >
            <Icon name="sync" size={15} />
            <span>{cloudPulling ? '正在拉取…' : '拉取并阅读'}</span>
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if readerOpen}
    <div class="m-reader-overlay" data-reader-overlay="true">
      {#if readerMounted}
        <MobileSplitReader
          articles={readerArticles}
          {formFactor}
          bind:activeId={activeReaderId}
          bind:split={readerSplit}
          bind:splitRightId={splitRightId}
          resolveLookup={resolveLookup}
          {vocabSaved}
          onSpeakWord={speakWord}
          onToggleVocab={toggleVocab}
          onAskIce={handleAskIce}
          onBack={closeReader}
          onCloseTab={closeReaderTab}
          onSelectWord={handleSelectWord}
          translateParagraph={translateParagraphText}
        />
      {:else}
        <div class="m-reader-boot" data-reader-boot="true" aria-live="polite">
          <span class="m-reader-boot-badge" aria-hidden="true">
            <Icon name="library" size={22} />
          </span>
          <p class="m-reader-boot-title">{currentArticle?.title ?? '沉浸阅读'}</p>
          <p class="m-reader-boot-sub">正在打开沉浸阅读…</p>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .m-reading {
    padding-top: var(--m-space-2);
    overflow-x: clip;
    padding-bottom: var(--m-space-4);
  }

  .m-reading-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--m-space-2);
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
  }

  .m-reading[data-form-factor='tablet-landscape'] .m-reading-head {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-reading-layout {
    max-width: 1080px;
    margin-inline: auto;
    min-width: 0;
  }

  .m-reading[data-form-factor='tablet-landscape'] .m-reading-layout {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-reading-layout.has-side {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--m-side-pane);
    gap: var(--m-pane-gap);
    align-items: start;
  }

  .m-reading-main {
    min-width: 0;
  }

  .m-reading-side {
    position: sticky;
    top: calc(var(--m-safe-top) + 16px);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .m-reading-side-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-side-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-side-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-side-count {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .m-side-meta {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.5;
  }

  .m-reading-side-card .m-ghost-btn {
    justify-content: center;
    min-height: 44px;
  }

  .m-reading-copy {
    min-width: 0;
  }

  .m-page-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--m-ink);
  }

  .m-reading-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .m-sync-entry {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 8px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 500;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .m-import-entry {
    padding: 0 16px;
    font-size: var(--m-type-body);
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-sync-entry:disabled,
  .m-ghost-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .m-import-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .m-cloud-backdrop {
    position: fixed;
    inset: 0;
    z-index: 140;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--m-margin);
    background: var(--m-backdrop);
  }

  .m-cloud-sheet {
    width: 100%;
    max-width: 380px;
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
  }

  .m-cloud-kicker {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-accent);
  }

  .m-cloud-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .m-cloud-sub {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .m-cloud-progress {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .m-cloud-progress .m-progress-track {
    flex: 1;
  }

  .m-cloud-progress-label {
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
    color: var(--m-ink-3);
    white-space: nowrap;
  }

  .m-cloud-error {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-danger);
    line-height: 1.5;
  }

  .m-cloud-actions {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  /* 桌面旧皮肤同款纯净白卡继续阅读入口 */
  .m-sky-hero {
    background: var(--m-surface);
    border: var(--m-hairline) solid var(--m-rule);
    box-shadow: var(--m-card-shadow);
    color: var(--m-ink);
  }

  .m-reading-hero {
    position: relative;
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
    border-radius: var(--m-radius-md);
    overflow: hidden;
  }

  .m-reading-side .m-reading-hero {
    max-width: none;
    margin: 0;
  }

  .m-reading-side .m-hero-btn {
    padding: 16px;
  }

  .m-reading-side .m-hero-title {
    font-size: var(--m-type-body);
  }

  .m-reading-side .m-hero-cta {
    width: 100%;
    justify-content: center;
    min-height: 44px;
  }

  .m-hero-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    padding: 16px 24px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .m-hero-top {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }


  .m-hero-kicker {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-accent);
  }


  .m-hero-title {
    font-size: var(--m-type-title);
    font-weight: 600;
    letter-spacing: -0.015em;
    line-height: 1.35;
    color: var(--m-ink);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .m-hero-sub {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.5;
  }

  .m-hero-cta {
    margin-top: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 16px;
    border-radius: 8px;
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-shelf-tabs {
    width: 100%;
    max-width: 480px;
    margin: 0 auto var(--m-space-4);
  }

  .m-empty-shelf-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    max-width: 440px;
    margin-inline: auto;
  }

  .m-shelf-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--card-gap);
    max-width: 440px;
    margin: 0 auto;
    padding: var(--card-inset);
    color: var(--m-ink-2);
    text-align: center;
  }

  /* 空书架：晴空微光纸面 + 阅读 Ice 立体徽章 + 等宽双胶囊行动 */
  .m-empty-shelf.m-card {
    position: relative;
    width: 100%;
    gap: 14px;
    padding: 26px 20px 22px;
    overflow: hidden;
    border-color: color-mix(in srgb, var(--m-accent) 14%, var(--m-crystal-border));
    background:
      radial-gradient(120% 90% at 86% -12%, rgba(43, 127, 255, 0.16) 0%, rgba(43, 127, 255, 0) 58%),
      radial-gradient(90% 80% at 6% 112%, rgba(125, 211, 252, 0.18) 0%, rgba(125, 211, 252, 0) 60%),
      linear-gradient(165deg, #ffffff 0%, #f4f9ff 56%, #e8f2ff 100%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.94),
      0 18px 40px -28px rgba(19, 57, 106, 0.42),
      var(--m-card-shadow);
  }

  :global(html[data-theme='dark']) .m-empty-shelf.m-card {
    border-color: var(--m-crystal-border);
    background:
      radial-gradient(120% 90% at 86% -12%, rgba(125, 211, 252, 0.12) 0%, rgba(125, 211, 252, 0) 58%),
      radial-gradient(90% 80% at 6% 112%, rgba(43, 127, 255, 0.10) 0%, rgba(43, 127, 255, 0) 60%),
      var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .m-empty-ice {
    width: 92px;
    height: 92px;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    background:
      radial-gradient(circle at 32% 24%, rgba(255, 255, 255, 0.98) 0%, rgba(244, 250, 255, 0.94) 46%, var(--m-accent-wash) 100%);
    border: var(--m-hairline) solid color-mix(in srgb, var(--m-accent) 16%, var(--m-crystal-border));
    box-shadow:
      0 0 0 6px rgba(255, 255, 255, 0.62),
      0 0 0 11px color-mix(in srgb, var(--m-accent) 7%, transparent),
      0 14px 26px -14px rgba(19, 57, 106, 0.42);
  }

  :global(html[data-theme='dark']) .m-empty-ice {
    background: radial-gradient(circle at 32% 24%, rgba(52, 72, 96, 0.96) 0%, var(--m-accent-wash) 72%);
    box-shadow:
      0 0 0 6px rgba(22, 27, 34, 0.72),
      0 0 0 11px rgba(125, 211, 252, 0.06),
      0 14px 26px -14px rgba(0, 0, 0, 0.6);
  }

  .m-empty-ice img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
    animation: m-empty-float 5.2s var(--m-ease-gentle) infinite;
  }

  @keyframes m-empty-float {
    0%,
    100% {
      transform: translate3d(0, 0, 0);
    }
    50% {
      transform: translate3d(0, -3px, 0);
    }
  }

  .m-empty-copy {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 30ch;
  }

  .m-state-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    letter-spacing: -0.012em;
    line-height: 1.3;
    color: var(--m-ink);
  }

  .m-state-sub {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.6;
  }

  .m-state-actions {
    width: 100%;
    max-width: 300px;
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .m-empty-action {
    flex: 1 1 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    min-height: 50px;
    padding: 0 20px;
    border-radius: var(--m-radius-pill);
    border: var(--m-hairline) solid transparent;
    font-family: inherit;
    font-size: var(--m-type-body);
    font-weight: 600;
    letter-spacing: 0.015em;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
  }

  .m-empty-action :global(svg) {
    flex-shrink: 0;
  }

  .m-empty-action.is-primary {
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    box-shadow: var(--m-btn-primary-shadow);
  }

  .m-empty-action:not(.is-primary) {
    background: rgba(255, 255, 255, 0.86);
    color: var(--m-primary);
    border-color: rgba(19, 57, 106, 0.12);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.95),
      0 6px 16px -10px rgba(19, 57, 106, 0.28);
  }

  .m-empty-action:not(.is-primary):active {
    background: var(--m-surface);
  }

  :global(html[data-theme='dark']) .m-empty-action:not(.is-primary) {
    background: rgba(36, 48, 64, 0.86);
    border-color: rgba(148, 163, 184, 0.2);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      0 6px 16px -10px rgba(0, 0, 0, 0.5);
  }

  @media (min-width: 600px) {
    .m-state-actions {
      max-width: 380px;
      flex-direction: row;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-empty-ice img {
      animation: none;
    }
  }

  .m-ghost-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-ghost-btn.is-sky {
    border-color: transparent;
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
  }

  .m-skeleton-wrap {
    max-width: 1080px;
    width: 100%;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--card-gap);
  }

  .m-skeleton-card {
    flex: 1 1 240px;
    max-width: 340px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    border: var(--m-hairline) solid var(--m-rule);
  }

  .m-skeleton-line {
    height: 12px;
    border-radius: 6px;
    background: var(--m-surface-muted);
    animation: m-shimmer 1.4s ease-in-out infinite;
  }

  .m-skeleton-line.w70 {
    width: 70%;
  }

  .m-skeleton-line.w45 {
    width: 45%;
  }

  .m-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .m-shelf-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    max-width: 1080px;
    margin-inline: auto;
  }

  .m-reading[data-form-factor='tablet-portrait'] .m-shelf-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .m-reading[data-form-factor='tablet-landscape'] .m-shelf-grid {
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    max-width: none;
  }

  .m-shelf-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: var(--card-inset);
    text-align: left;
    cursor: pointer;
    color: var(--m-ink);
    min-width: 0;
    background: var(--m-surface);
    border-radius: var(--m-radius-md);
  }

  .m-shelf-card.is-cloud {
    background: var(--m-surface-soft);
    border-style: dashed;
  }

  .m-shelf-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .m-shelf-kind {
    flex: 1;
    font-size: var(--m-type-meta);
    font-weight: 500;
    color: var(--m-ink-3);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-cache-badge {
    display: inline-flex;
    align-items: center;
    min-height: 22px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    flex-shrink: 0;
  }

  .m-cache-badge.is-local {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-shelf-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    line-height: 1.42;
    color: var(--m-ink);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .m-shelf-progress {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .m-shelf-progress .m-progress-track {
    flex: 1;
  }

  .m-progress-track {
    display: block;
    height: 3px;
    border-radius: 99px;
    background: var(--m-surface-muted);
    overflow: hidden;
  }

  .m-progress-fill {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 99px;
    background: var(--m-accent);
    transform-origin: left center;
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
  }

  .m-progress-label {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-reader-overlay {
    position: fixed;
    inset: 0;
    z-index: 130;
    background: var(--m-bg);
    animation: m-reader-in 320ms var(--m-spring-smooth) both;
  }

  .m-reader-boot {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: var(--m-space-6);
    text-align: center;
  }

  .m-reader-boot-badge {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-reader-boot-title {
    margin: 8px 0 0;
    max-width: var(--m-measure-prose);
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-reader-boot-sub {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  @keyframes m-reader-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes m-shimmer {
    0%,
    100% {
      opacity: 0.55;
    }
    50% {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-skeleton-line,
    .m-reader-overlay {
      animation: none;
    }
    .m-progress-fill {
      transition: none;
    }
  }
</style>
