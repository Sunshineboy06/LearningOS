<script lang="ts">
  import { scheduledCourses } from './spaces/examDates';
  import { tick } from 'svelte';
  import {
    listArticles,
    listSpaces,
    type ArticleKind,
    type ArticleSummary,
    type SpaceCategory,
    type StudySpace
  } from '../lib';
  import Icon, { type IconName } from './Icon.svelte';
  import Guide from './Guide.svelte';
  import { announceSubview } from './tour/tour-events';
  import { getTheme, setTheme, THEME_OPTIONS, type ThemeId } from './theme';

  interface Props {
    open: boolean;
    onClose: () => void;
    onNavigate: (hash: string) => void;
  }

  let { open, onClose, onNavigate }: Props = $props();

  type GroupKey = 'pages' | 'spaces' | 'articles' | 'actions';

  interface CommandItem {
    id: string;
    group: GroupKey;
    title: string;
    subtitle?: string;
    meta?: string;
    keywords: string;
    icon: IconName;
    swatch?: string;
    activeTag?: string;
    run: () => void;
  }

  interface ScoredItem {
    item: CommandItem;
    score: number;
  }

  interface DisplayGroup {
    key: GroupKey;
    label: string;
    items: CommandItem[];
  }

  const GROUP_LABELS: Record<GroupKey, string> = {
    pages: '页面入口',
    spaces: '课程',
    articles: '阅读材料',
    actions: '快捷操作'
  };

  const GROUP_ORDER: GroupKey[] = ['pages', 'spaces', 'articles', 'actions'];

  const SPACE_CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '通用',
    math: '数学',
    science: '科学',
    language: '语言',
    programming: '编程',
    custom: '自定义'
  };

  const KIND_LABELS: Record<ArticleKind, string> = {
    web: '网页',
    html: '网页',
    pdf: 'PDF',
    text: '文本',
    sample: '示例',
    docx: 'DOCX',
    pptx: 'PPTX',
    xlsx: 'XLSX',
    csv: 'CSV',
    markdown: 'Markdown'
  };

  let query = $state('');
  let activeIndex = $state(0);
  let compositionEndedAt = 0;
  let loading = $state(false);
  let spaces = $state<StudySpace[]>([]);
  let articles = $state<ArticleSummary[]>([]);
  let currentTheme = $state<ThemeId>(getTheme());

  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let dialogEl = $state<HTMLDivElement | null>(null);
  let previousFocus: HTMLElement | null = null;
  let loadSeq = 0;

  function go(hash: string) {
    onClose();
    onNavigate(hash);
  }

  function applyTheme(id: ThemeId) {
    setTheme(id);
    currentTheme = id;
    onClose();
  }

  const PAGE_ITEMS: CommandItem[] = [
    {
      id: 'page-today',
      group: 'pages',
      title: '今天',
      subtitle: '阅读与课程的每日总览：下一步、本周进度与待复习',
      meta: '#/',
      keywords: 'today home dashboard 今天 首页 总览 阅读 课程 任务',
      icon: 'today',
      run: () => go('#/')
    },
    {
      id: 'page-reading',
      group: 'pages',
      title: '英语 · 书架',
      subtitle: '导入外刊与学术 PDF、继续阅读、语境查词',
      meta: '#/reading',
      keywords: 'library read shelf 阅读 书架 文章 导入 英语',
      icon: 'library',
      run: () => go('#/reading')
    },
    {
      id: 'page-spaces',
      group: 'pages',
      title: '课程',
      subtitle: '按课程管理资料、章节知识、学习规划、模考与长期记忆',
      meta: '#/spaces',
      keywords: 'courses spaces study 课程 课程 知识图谱 规划 模考 冲刺',
      icon: 'spaces',
      run: () => go('#/spaces')
    },
    {
      id: 'page-review-learn',
      group: 'pages',
      title: '背单词 · 学新词',
      subtitle: '按当前词书学习今天的新词',
      meta: '#/review',
      keywords: 'review learn vocab words 背单词 学新词 新词 英语 词书',
      icon: 'review',
      run: () => go('#/review')
    },
    {
      id: 'page-review-words',
      group: 'pages',
      title: '英语生词 · 今日复习',
      subtitle: '只复习到期的英语生词（FSRS 间隔重复）',
      meta: '#/review?tab=words',
      keywords: 'review words vocab srs fsrs 英语 生词 今日复习 复习 单词',
      icon: 'words',
      run: () => go('#/review?tab=words')
    },
    {
      id: 'page-review-cards',
      group: 'pages',
      title: '知识闪卡',
      subtitle: '复习各课程与未归属课程的知识闪卡（FSRS 间隔重复）',
      meta: '#/review?tab=cards',
      keywords: 'review flashcards srs fsrs 知识闪卡 闪卡 复习 记忆 间隔重复',
      icon: 'note',
      run: () => go('#/review?tab=cards')
    },
    {
      id: 'page-sites',
      group: 'pages',
      title: '发现好文章',
      subtitle: '精选英语阅读与学术资讯来源，一键配合书签导入',
      meta: '#/sites',
      keywords: 'sites discover explore 发现 站点 网站 推荐 英语源',
      icon: 'compass',
      run: () => go('#/sites')
    },
    {
      id: 'page-words',
      group: 'pages',
      title: '英语词本',
      subtitle: '浏览、筛选与回看已收藏的英语生词及原句语境',
      meta: '#/words',
      keywords: 'words vocabulary dict 词本 生词 单词 词汇 英语',
      icon: 'words',
      run: () => go('#/words')
    },
    {
      id: 'page-english',
      group: 'pages',
      title: '英语训练',
      subtitle: '四六级写作批改、汉译英、精听阶梯与口语提示词',
      meta: '#/english',
      keywords: 'english writing translate speaking listening cet 英语 写作 翻译 口语 听力 四六级',
      icon: 'english',
      run: () => go('#/english')
    },
    {
      id: 'page-exam',
      group: 'pages',
      title: '备考',
      subtitle: '建考试，一步步准备到考场',
      meta: '#/exam',
      keywords: 'exam prep final sprint 备考 考试 期末 冲刺 复习清单 考场',
      icon: 'exam',
      run: () => go('#/exam')
    },
    {
      id: 'page-footprints',
      group: 'pages',
      title: '足迹',
      subtitle: '我的所有问题、盲区洞察、成长记录与知识库',
      meta: '#/footprints',
      keywords: 'footprints questions insights knowledge notes 足迹 问题 盲区 洞察 成长 知识库 笔记',
      icon: 'footprints',
      run: () => go('#/footprints')
    },
    {
      id: 'page-timeline',      group: 'pages',
      title: '足迹 · 时间线',
      subtitle: '按日期回溯阅读、摘录、复习、测验与课程动态时间线',
      meta: '#/timeline',
      keywords: 'timeline history log 足迹 时间线 历史 记录 动态',
      icon: 'timeline',
      run: () => go('#/timeline')
    },
    {
      id: 'page-analytics',
      group: 'pages',
      title: '学习数据',
      subtitle: '足迹 › 成长：正确率趋势、课程掌握度、生成学习周报（AI 用量在设置 › AI › 高级）',
      meta: '#/footprints?tab=stats',
      keywords: 'analytics stats report chart 分析 统计 报表 周报 图表 用量 学习数据 成长',
      icon: 'analytics',
      run: () => go('#/footprints?tab=stats')
    },
    {
      id: 'page-notifications',
      group: 'pages',
      title: '消息提醒',
      subtitle: '查看到期复习、今日任务、考试倒计时与预算告警',
      meta: '#/notifications',
      keywords: 'notifications alerts bell 消息 提醒 通知 铃铛 告警 倒计时',
      icon: 'bell',
      run: () => go('#/notifications')
    },
    {
      id: 'page-search',
      group: 'pages',
      title: '全局检索',
      subtitle: '跨文章、摘录、闪卡、知识点与记忆的混合/语义搜索',
      meta: '#/search',
      keywords: 'search find query 检索 搜索 查找 全局 语义',
      icon: 'search',
      run: () => go('#/search')
    },
    {
      id: 'page-convert',
      group: 'pages',
      title: '文档转换',
      subtitle: '纯前端本地将 PDF / Office / HTML 转为 Markdown 或排版 PDF',
      meta: '#/convert',
      keywords: 'convert pdf markdown docx pptx xlsx 转换 文档 格式 导出 打印',
      icon: 'convert',
      run: () => go('#/convert')
    },
    {
      id: 'page-ice-appearance',
      group: 'pages',
      title: 'Ice 形象',
      subtitle: '手动开关桌面 Ice 形象、调整大小与切换外观皮肤',
      meta: '#/ice-appearance',
      keywords: 'ice appearance pet skin wardrobe 形象 桌宠 皮肤 换装 衣橱',
      icon: 'sparkles',
      run: () => go('#/ice-appearance')
    },
    {
      id: 'page-settings',
      group: 'pages',
      title: '系统设置',
      subtitle: '外观主题、多 AI 服务商与预算、朗读音色、备份与回收站',
      meta: '#/settings',
      keywords: 'settings preferences config 设置 系统 配置 偏好 主题 ai',
      icon: 'settings',
      run: () => go('#/settings')
    }
  ];

  let spaceItems = $derived<CommandItem[]>(
    spaces.map((space) => {
      const catLabel = SPACE_CATEGORY_LABELS[space.category] ?? '课程';
      const metaParts = [catLabel];
      if (space.examDate) metaParts.push(`考试 ${space.examDate}`);
      return {
        id: `space-${space.id}`,
        group: 'spaces',
        title: space.name,
        subtitle: space.description || '打开课程的持续学习空间',
        meta: metaParts.join(' · '),
        keywords: `${space.name} ${catLabel} ${space.description} ${space.examDate ?? ''} space 课程 空间`,
        icon: space.isFavorite ? 'award' : 'spaces',
        activeTag: space.isFavorite ? '星标' : undefined,
        run: () => go(`#/spaces/${encodeURIComponent(space.id)}`)
      };
    })
  );

  let articleItems = $derived<CommandItem[]>(
    articles.map((article) => {
      const kindLabel = KIND_LABELS[article.kind] ?? article.kind;
      let progressText = '';
      if (article.studyStatus === 'completed') {
        progressText = '已学完';
      } else if (article.lastPage && article.pageCount) {
        progressText = `第 ${article.lastPage}/${article.pageCount} 页`;
      } else if (article.progress > 0) {
        progressText = `${Math.round(article.progress * 100)}%`;
      }
      const metaParts = [kindLabel];
      if (progressText) metaParts.push(progressText);
      const targetHash =
        article.lastPage && article.lastPage > 1
          ? `#/read/${encodeURIComponent(article.id)}?page=${article.lastPage}`
          : `#/read/${encodeURIComponent(article.id)}`;

      return {
        id: `article-${article.id}`,
        group: 'articles',
        title: article.title,
        subtitle: article.readability === 'missing-original' ? '缺原件 · 点击补回' : article.siteName || article.source || '阅读材料',
        meta: metaParts.join(' · '),
        keywords: `${article.title} ${article.siteName ?? ''} ${article.source ?? ''} ${kindLabel} read article 材料 文章 阅读`,
        icon: 'library',
        run: () => go(targetHash)
      };
    })
  );

  let actionItems = $derived<CommandItem[]>([
    ...THEME_OPTIONS.map((opt) => ({
      id: `action-theme-${opt.id || 'study'}`,
      group: 'actions' as const,
      title: `切换主题：${opt.label}`,
      subtitle: opt.desc,
      keywords: `theme color appearance ${opt.label} ${opt.id || 'study'} ${opt.desc} 主题 配色 外观 皮肤`,
      icon: 'sparkles' as IconName,
      swatch: opt.swatch,
      activeTag: currentTheme === opt.id ? '当前' : undefined,
      run: () => applyTheme(opt.id)
    })),
    {
      id: 'action-trash',
      group: 'actions',
      title: '前往回收站',
      subtitle: '查看 30 天内软删除的课程、材料、闪卡与记忆并一键还原',
      meta: '设置 · 回收站',
      keywords: 'trash recycle bin restore delete 回收站 还原 删除 误删',
      icon: 'trash',
      run: () => go('#/settings?tab=trash')
    },
    {
      id: 'action-backup',
      group: 'actions',
      title: '前往数据备份与恢复',
      subtitle: '导出/导入全量 JSON 备份、管理本地快照与保留清理策略',
      meta: '设置 · 备份',
      keywords: 'backup snapshot export import restore 备份 快照 导出 导入 恢复',
      icon: 'archive',
      run: () => go('#/settings?tab=backup')
    },
    {
      id: 'action-ai-settings',
      group: 'actions',
      title: '配置 AI 服务商与预算',
      subtitle: '管理多模型服务商、测试连接及月/日 Token 预算上限',
      meta: '设置 · AI',
      keywords: 'ai provider key token budget model 模型 密钥 预算 服务商',
      icon: 'brain',
      run: () => go('#/settings?tab=ai')
    }
  ]);

  function fuzzyTokenScore(text: string, token: string): number {
    if (!token) return 1;
    const exactIdx = text.indexOf(token);
    if (exactIdx === 0) return 100;
    if (exactIdx > 0) return 72 - Math.min(30, exactIdx);

    // Subsequence fuzzy match
    let ti = 0;
    let gaps = 0;
    let lastMatch = -1;
    for (let i = 0; i < text.length && ti < token.length; i++) {
      if (text[i] === token[ti]) {
        if (lastMatch !== -1) gaps += i - lastMatch - 1;
        lastMatch = i;
        ti++;
      }
    }
    if (ti === token.length) {
      return Math.max(12, 42 - Math.min(30, gaps));
    }
    return 0;
  }

  function matchItem(item: CommandItem, tokens: string[]): number {
    const titleLower = item.title.toLowerCase();
    const subLower = (item.subtitle ?? '').toLowerCase();
    const keyLower = item.keywords.toLowerCase();
    let total = 0;

    for (const token of tokens) {
      const titleScore = fuzzyTokenScore(titleLower, token) * 2;
      const subScore = fuzzyTokenScore(subLower, token);
      const keyScore = fuzzyTokenScore(keyLower, token);
      const best = Math.max(titleScore, subScore, keyScore);
      if (best <= 0) return 0;
      total += best;
    }
    return total;
  }

  let groupedResults = $derived.by<DisplayGroup[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const tokens = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];

    const buckets: Record<GroupKey, CommandItem[]> = {
      pages: PAGE_ITEMS,
      spaces: spaceItems,
      articles: articleItems,
      actions: actionItems
    };

    const groups: DisplayGroup[] = [];

    for (const key of GROUP_ORDER) {
      const source = buckets[key];
      if (!tokens.length) {
        const cap = key === 'articles' ? 8 : key === 'spaces' ? 6 : source.length;
        const sliced = source.slice(0, cap);
        if (sliced.length > 0) {
          groups.push({ key, label: GROUP_LABELS[key], items: sliced });
        }
        continue;
      }

      const scored: ScoredItem[] = [];
      for (const item of source) {
        const score = matchItem(item, tokens);
        if (score > 0) scored.push({ item, score });
      }
      scored.sort((a, b) => b.score - a.score);
      if (scored.length > 0) {
        const cap = key === 'articles' || key === 'spaces' ? 12 : scored.length;
        groups.push({
          key,
          label: GROUP_LABELS[key],
          items: scored.slice(0, cap).map((s) => s.item)
        });
      }
    }

    return groups;
  });

  let flatItems = $derived<CommandItem[]>(groupedResults.flatMap((g) => g.items));

  let indexById = $derived.by(() => {
    const map = new Map<string, number>();
    flatItems.forEach((item, idx) => map.set(item.id, idx));
    return map;
  });

  $effect(() => {
    const len = flatItems.length;
    if (len === 0) {
      if (activeIndex !== -1) activeIndex = -1;
    } else if (activeIndex < 0 || activeIndex >= len) {
      activeIndex = 0;
    }
  });

  async function loadDynamicData() {
    const seq = ++loadSeq;
    loading = true;
    try {
      const [loadedSpaces, loadedArticles] = await Promise.all([
        listSpaces({ includeArchived: false }).then(scheduledCourses),
        listArticles()
      ]);
      if (seq !== loadSeq) return;
      spaces = loadedSpaces;
      articles = loadedArticles;
    } catch {
      if (seq !== loadSeq) return;
      spaces = [];
      articles = [];
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    if (!open) return;

    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    query = '';
    activeIndex = 0;
    currentTheme = getTheme();
    void loadDynamicData();

    void tick().then(() => {
      inputEl?.focus();
      announceSubview('commandPalette');
    });

    const onWindowKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', onWindowKeydown);
    return () => {
      window.removeEventListener('keydown', onWindowKeydown);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
      previousFocus = null;
    };
  });

  function scrollActiveIntoView(index: number) {
    void tick().then(() => {
      const target = listEl?.querySelector<HTMLElement>(`[data-cmd-index="${index}"]`);
      target?.scrollIntoView({ block: 'nearest' });
    });
  }

  function handleDialogKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      // Keep keyboard focus trapped inside the modal dialog.
      const focusables = Array.from(
        dialogEl?.querySelectorAll<HTMLElement>(
          'input, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = document.activeElement;
      if (e.shiftKey && (activeEl === first || activeEl === dialogEl)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && activeEl === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      activeIndex = (activeIndex + 1) % flatItems.length;
      scrollActiveIntoView(activeIndex);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      activeIndex = (activeIndex - 1 + flatItems.length) % flatItems.length;
      scrollActiveIntoView(activeIndex);
      return;
    }
    if (e.key === 'Home' && flatItems.length > 0) {
      e.preventDefault();
      activeIndex = 0;
      scrollActiveIntoView(activeIndex);
      return;
    }
    if (e.key === 'End' && flatItems.length > 0) {
      e.preventDefault();
      activeIndex = flatItems.length - 1;
      scrollActiveIntoView(activeIndex);
      return;
    }
    if (e.key === 'Enter') {
      // IME composition Enter confirms candidates; also swallow the extra Enter some browsers
      // emit right after compositionend so the highlighted command is not run by accident.
      if (e.isComposing || Date.now() - compositionEndedAt < 400) return;
      // A focused button already activates itself natively; only the search box needs this.
      if (e.target instanceof HTMLButtonElement) return;
      const target = flatItems[activeIndex];
      if (!target) return;
      e.preventDefault();
      target.run();
    }
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      onClose();
    }
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="cmd-backdrop" onclick={handleBackdropClick}>
    <div
      bind:this={dialogEl}
      class="cmd-dialog"
      data-tour="command-palette"
      role="dialog"
      aria-modal="true"
      aria-label="全局命令面板"
      tabindex="-1"
      onkeydown={handleDialogKeydown}
    >
      <div class="cmd-header">
        <span class="cmd-search-icon" aria-hidden="true">
          <Icon name="search" size={18} />
        </span>
        <input
          bind:this={inputEl}
          type="text"
          class="cmd-input"
          data-tour="command-palette-input"
          placeholder="搜索页面、课程、阅读材料或快捷操作…"
          bind:value={query}
          oninput={() => {
            activeIndex = 0;
          }}
          oncompositionend={() => {
            compositionEndedAt = Date.now();
          }}
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="cmd-palette-listbox"
          aria-activedescendant={flatItems[activeIndex] ? `cmd-opt-${flatItems[activeIndex].id}` : undefined}
        />
        {#if query}
          <button
            type="button"
            class="cmd-clear-btn"
            aria-label="清空搜索"
            onclick={() => {
              query = '';
              inputEl?.focus();
            }}
          >
            <Icon name="close" size={14} />
          </button>
        {/if}
        <Guide id="commandPalette" />
        <button type="button" class="cmd-esc-btn" onclick={onClose} title="关闭 (Esc)">
          Esc
        </button>
      </div>

      <div
        bind:this={listEl}
        id="cmd-palette-listbox"
        class="cmd-list"
        data-tour="command-palette-list"
        role="listbox"
        aria-label="命令搜索结果"
      >
        {#if loading && spaces.length === 0 && articles.length === 0 && query.trim()}
          <div class="cmd-status">正在加载课程与材料索引…</div>
        {/if}

        {#if groupedResults.length === 0}
          <div class="cmd-empty">
            <p class="cmd-empty-title">没有找到与「{query.trim()}」匹配的命令或内容</p>
            <button type="button" class="btn btn-sm btn-accent" onclick={() => go('#/search')}>
              <Icon name="search" size={14} />
              <span>前往全局知识库深度检索</span>
            </button>
          </div>
        {:else}
          {#each groupedResults as group (group.key)}
            <div class="cmd-group" role="group" aria-label={group.label}>
              <div class="cmd-group-title">
                <span>{group.label}</span>
                <span class="cmd-group-count">{group.items.length}</span>
              </div>
              {#each group.items as item (item.id)}
                {@const idx = indexById.get(item.id) ?? -1}
                {@const isSelected = idx === activeIndex}
                <button
                  type="button"
                  id="cmd-opt-{item.id}"
                  data-cmd-index={idx}
                  class="cmd-item"
                  class:is-active={isSelected}
                  role="option"
                  aria-selected={isSelected}
                  onmouseenter={() => (activeIndex = idx)}
                  onclick={() => item.run()}
                >
                  <span class="cmd-item-icon" aria-hidden="true">
                    {#if item.swatch}
                      <span class="theme-swatch" style:background={item.swatch}></span>
                    {:else}
                      <Icon name={item.icon} size={16} />
                    {/if}
                  </span>
                  <span class="cmd-item-body">
                    <span class="cmd-item-title">{item.title}</span>
                    {#if item.subtitle}
                      <span class="cmd-item-sub">{item.subtitle}</span>
                    {/if}
                  </span>
                  {#if item.activeTag}
                    <span class="cmd-tag">{item.activeTag}</span>
                  {/if}
                  {#if item.meta}
                    <span class="cmd-item-meta">{item.meta}</span>
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        {/if}
      </div>

      <div class="cmd-footer" data-tour="command-palette-footer">
        <span class="cmd-hints">
          <span><kbd>↑</kbd><kbd>↓</kbd> 移动</span>
          <span><kbd>Enter</kbd> 执行</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </span>
        <span class="cmd-summary">
          {spaces.length} 个课程 · {articles.length} 份材料
        </span>
      </div>
    </div>
  </div>
{/if}

<style>
  .cmd-backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: var(--backdrop);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: min(12vh, 96px) 16px 24px;
    animation: cmd-fade-in var(--duration-fast) ease-out;
  }

  .cmd-dialog {
    width: 100%;
    max-width: 620px;
    max-height: min(72vh, 580px);
    display: flex;
    flex-direction: column;
    background: var(--card);
    color: var(--ink);
    border: var(--hairline, 1px) solid var(--rule);
    border-radius: 18px;
    box-shadow: var(--shadow-card);
    overflow: hidden;
    animation: cmd-pop-in var(--duration-card) var(--ease-out-spring);
  }

  .cmd-header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .cmd-search-icon {
    display: inline-flex;
    color: var(--green-700);
    flex-shrink: 0;
  }

  .cmd-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-size: 15px;
    line-height: 1.45;
    outline: none;
  }

  .cmd-input::placeholder {
    color: var(--ink-3);
  }

  .cmd-clear-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    color: var(--ink-3);
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .cmd-clear-btn:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .cmd-esc-btn {
    padding: 3px 8px;
    border-radius: 7px;
    border: 0;
    background: var(--card);
    color: var(--ink-3);
    font-size: 11px;
    font-weight: 600;
    flex-shrink: 0;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .cmd-esc-btn:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .cmd-list {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
    overscroll-behavior: contain;
  }

  .cmd-status {
    padding: 10px 12px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .cmd-group {
    margin-bottom: 8px;
  }

  .cmd-group:last-child {
    margin-bottom: 0;
  }

  .cmd-group-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px 4px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--ink-3);
  }

  .cmd-group-count {
    font-weight: 500;
    opacity: 0.8;
  }

  .cmd-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 9px 11px;
    border-radius: 10px;
    text-align: left;
    color: var(--ink);
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .cmd-item.is-active {
    background: var(--green-wash);
    color: var(--ink);
  }

  .cmd-item-icon {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--paper-2);
    color: var(--green-700);
    flex-shrink: 0;
  }

  .cmd-item.is-active .cmd-item-icon {
    background: var(--card);
  }

  .theme-swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--card), 0 0 0 3px var(--rule);
  }

  .cmd-item-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .cmd-item-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cmd-item-sub {
    font-size: 12px;
    color: var(--ink-2);
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cmd-tag {
    padding: 2px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--brass-wash);
    color: var(--brass-ink);
    flex-shrink: 0;
  }

  .cmd-item-meta {
    font-size: 11.5px;
    color: var(--ink-3);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .cmd-empty {
    padding: 32px 16px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .cmd-empty-title {
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .cmd-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 16px;
    border-top: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .cmd-hints {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .cmd-hints kbd {
    display: inline-block;
    padding: 1px 5px;
    margin-right: 3px;
    border-radius: 5px;
    border: 0;
    background: var(--card);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--ink-2);
  }

  .cmd-summary {
    white-space: nowrap;
  }

  @keyframes cmd-fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes cmd-pop-in {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (max-width: 719px) {
    .cmd-backdrop {
      padding: 12px 10px 16px;
    }

    .cmd-dialog {
      max-height: 82dvh;
      border-radius: 16px;
    }

    .cmd-item-meta,
    .cmd-hints {
      display: none;
    }
  }
</style>
