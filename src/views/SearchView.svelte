<script lang="ts">
  import MissingOriginal from '../components/MissingOriginal.svelte';
  let repairId = $state('');
  import { tick, untrack } from 'svelte';
  import {
    buildSearchHash,
    normalizeSearchMode,
    readCurrentScroll,
    replaceCurrentHash,
    saveCurrentScroll
  } from '../components/navigation';
  import {
    globalSearch, listArticles,
    listSpaces,
    onSpacesChanged,
    type SearchHit,
    type SearchHitType,
    type SearchMode,
    type SearchResult,
    type StudySpace
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';

  interface Props {
    initialQuery?: string;
    initialMode?: SearchMode;
    initialSpaceId?: string;
    initialTypes?: string[];
    onNavigate: (hash: string) => void;
  }

  let { initialQuery, initialMode, initialSpaceId, initialTypes, onNavigate }: Props = $props();

  const HISTORY_KEY = 'lo.search.history';
  const MAX_HISTORY = 8;
  const DEBOUNCE_MS = 350;

  type Tone = 'primary' | 'accent' | 'success' | 'danger' | 'neutral';

  interface HitTypeMeta {
    type: SearchHitType;
    label: string;
    shortLabel: string;
    tone: Tone;
  }

  const HIT_TYPES: HitTypeMeta[] = [
    { type: 'article', label: '阅读资料', shortLabel: '资料', tone: 'primary' },
    { type: 'page', label: '分页内容', shortLabel: '分页', tone: 'primary' },
    { type: 'capture', label: '阅读摘录', shortLabel: '摘录', tone: 'accent' },
    { type: 'knowledge', label: '知识点', shortLabel: '知识', tone: 'success' },
    { type: 'flashcard', label: '知识闪卡', shortLabel: '闪卡', tone: 'success' },
    { type: 'word', label: '英语生词', shortLabel: '生词', tone: 'accent' },
    { type: 'chat', label: '伴读对话', shortLabel: '对话', tone: 'primary' },
    { type: 'wrong_question', label: '错题本', shortLabel: '错题', tone: 'danger' },
    { type: 'question', label: '题库题目', shortLabel: '题库', tone: 'neutral' },
    { type: 'task', label: '学习任务', shortLabel: '任务', tone: 'success' },
    { type: 'memory', label: '长期记忆', shortLabel: '记忆', tone: 'accent' },
    { type: 'space', label: '课程', shortLabel: '课程', tone: 'primary' },
    { type: 'lesson', label: '课堂', shortLabel: '课堂', tone: 'primary' },
    { type: 'inquiry', label: '我问过的问题', shortLabel: '提问', tone: 'accent' },
    { type: 'note', label: '知识笔记', shortLabel: '笔记', tone: 'success' }
  ];

  const HIT_TYPE_MAP = new Map<SearchHitType, HitTypeMeta>(HIT_TYPES.map((item) => [item.type, item]));
  const VALID_HIT_TYPES = new Set<SearchHitType>(HIT_TYPES.map((item) => item.type));

  function normalizeTypes(raw?: string[]): SearchHitType[] {
    if (!raw || raw.length === 0) return [];
    const seen = new Set<SearchHitType>();
    const next: SearchHitType[] = [];
    for (const item of raw) {
      const type = item.trim() as SearchHitType;
      if (VALID_HIT_TYPES.has(type) && !seen.has(type)) {
        seen.add(type);
        next.push(type);
      }
    }
    return next;
  }

  const SEARCH_MODES: Array<{ value: SearchMode; label: string; desc: string }> = [
    { value: 'all', label: '混合检索', desc: '综合关键词精确匹配与中英双语语义相关度' },
    { value: 'keyword', label: '精确关键词', desc: '优先命中完整短语与标题/正文关键词' },
    { value: 'semantic', label: '语义检索', desc: '按词干与中文双字特征召回语义相关条目' }
  ];

  function readHistory(): string[] {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        .map((item) => item.trim())
        .slice(0, MAX_HISTORY);
    } catch {
      return [];
    }
  }

  function writeHistory(items: string[]) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  const initialSearchProps = untrack(() => ({
    query: initialQuery ?? '',
    mode: normalizeSearchMode(initialMode),
    spaceId: initialSpaceId?.trim() ?? '',
    types: normalizeTypes(initialTypes)
  }));
  let inputEl = $state<HTMLInputElement | null>(null);
  let query = $state(initialSearchProps.query);
  let mode = $state<SearchMode>(initialSearchProps.mode);
  let spaceId = $state(initialSearchProps.spaceId);
  let selectedTypes = $state<SearchHitType[]>(initialSearchProps.types);
  let lastPropToken = `${initialSearchProps.query}|${initialSearchProps.mode}|${initialSearchProps.spaceId}|${initialSearchProps.types.join(',')}`;
  let pendingScrollRestore = readCurrentScroll() || null;
  let scrollSaveFrame = 0;
  // Until a saved scroll position is restored, ignore mount-time scroll resets (App scrolls to
  // the top when committing a route) so they cannot write 0 back into the history entry.
  let scrollSaveEnabled = pendingScrollRestore === null;
  let shouldFocusAfterRestore = pendingScrollRestore !== null;

  let spaces = $state<StudySpace[]>([]);
  let history = $state<string[]>(readHistory());
  let searching = $state(false);
  let result = $state<SearchResult | null>(null);
  let typeCounts = $state<Partial<Record<SearchHitType, number>>>({});
  let errorMsg = $state('');

  let searchSeq = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastCountCacheKey = '';
  let compositionEndedAt = 0;

  let spaceMap = $derived(new Map(spaces.map((s) => [s.id, s])));
  let activeModeInfo = $derived(SEARCH_MODES.find((m) => m.value === mode) ?? SEARCH_MODES[0]);
  let hasQuery = $derived(query.trim().length > 0);
  let selectedTypeSet = $derived(new Set(selectedTypes));

  async function loadSpaces() {
    try {
      spaces = await listSpaces({ includeArchived: true });
    } catch {
      // Ignore transient DB errors
    }
  }

  function pushHistory(term: string) {
    const clean = term.trim();
    if (clean.length < 2) return;
    const next = [clean, ...history.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
      0,
      MAX_HISTORY
    );
    history = next;
    writeHistory(next);
  }

  function removeHistoryItem(term: string) {
    history = history.filter((item) => item !== term);
    writeHistory(history);
  }

  function clearHistory() {
    history = [];
    writeHistory([]);
  }

  function computeCountsFromHits(hits: SearchHit[]): Partial<Record<SearchHitType, number>> {
    const counts: Partial<Record<SearchHitType, number>> = {};
    for (const hit of hits) {
      counts[hit.type] = (counts[hit.type] ?? 0) + 1;
    }
    return counts;
  }

  let unavailable = $state(new Set<string>());
  async function executeSearch(saveHistory = false) {
    const clean = query.trim();
    const seq = ++searchSeq;
    errorMsg = '';

    if (!clean) {
      searching = false;
      result = null;
      typeCounts = {};
      lastCountCacheKey = '';
      return;
    }

    searching = true;
    const currentSpace = spaceId || undefined;
    const activeTypes = selectedTypes.length > 0 ? [...selectedTypes] : undefined;
    const countKey = `${clean}|${mode}|${currentSpace ?? ''}`;

    try {
      const needCountQuery = Boolean(activeTypes) && countKey !== lastCountCacheKey;
      const [mainRes, allRes, shelf] = await Promise.all([
        globalSearch({
          query: clean,
          mode,
          ...(currentSpace ? { spaceId: currentSpace } : {}),
          ...(activeTypes ? { types: activeTypes } : {}),
          topK: 40
        }),
        needCountQuery
          ? globalSearch({
              query: clean,
              mode,
              ...(currentSpace ? { spaceId: currentSpace } : {}),
              topK: 200
            })
          : Promise.resolve(null), listArticles()
      ]);

      if (seq !== searchSeq) return;

      unavailable = new Set(shelf.filter(a => a.readability === 'missing-original').map(a => a.id));
      result = mainRes;
      if (!activeTypes) {
        typeCounts = computeCountsFromHits(mainRes.hits);
        lastCountCacheKey = countKey;
      } else if (allRes) {
        typeCounts = computeCountsFromHits(allRes.hits);
        lastCountCacheKey = countKey;
      }

      if (saveHistory) {
        pushHistory(clean);
      }
    } catch (err) {
      if (seq !== searchSeq) return;
      errorMsg = err instanceof Error ? err.message : '检索失败，请稍后重试。';
      result = null;
    } finally {
      if (seq === searchSeq) {
        searching = false;
      }
    }

    if (seq === searchSeq && pendingScrollRestore !== null && result) {
      const restoreY = pendingScrollRestore;
      pendingScrollRestore = null;
      await tick();
      if (seq !== searchSeq) return;
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: restoreY, behavior: 'instant' as ScrollBehavior });
      }
      // Let any queued mount-time scroll events settle before recording the restored position
      // and re-enabling scroll persistence.
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 0);
      });
      if (seq !== searchSeq) return;
      if (typeof window !== 'undefined') {
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        saveCurrentScroll(y);
      }
      scrollSaveEnabled = true;
      if (shouldFocusAfterRestore) {
        shouldFocusAfterRestore = false;
        focusSearchInput();
      }
    } else if (seq === searchSeq && pendingScrollRestore !== null && !searching) {
      // Failure/empty result cannot restore a results position; release focus instead of
      // leaving auto-focus blocked forever.
      pendingScrollRestore = null;
      scrollSaveEnabled = true;
      if (shouldFocusAfterRestore) {
        shouldFocusAfterRestore = false;
        focusSearchInput();
      }
    }
  }

  function scheduleSearch(immediate = false, saveHistory = false) {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (immediate) {
      void executeSearch(saveHistory);
      return;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void executeSearch(saveHistory);
    }, DEBOUNCE_MS);
  }

  function toggleType(type: SearchHitType) {
    if (selectedTypeSet.has(type)) {
      selectedTypes = selectedTypes.filter((t) => t !== type);
    } else {
      selectedTypes = [...selectedTypes, type];
    }
  }

  function clearTypeFilters() {
    selectedTypes = [];
  }

  function applyHistoryTerm(term: string) {
    query = term;
    scheduleSearch(true, true);
    focusSearchInput();
  }

  function handleFormSubmit(e: SubmitEvent) {
    e.preventDefault();
    scheduleSearch(true, true);
  }

  function handleInputKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      // Enter confirms IME candidates; swallow the stray Enter some browsers emit right after
      // compositionend so it cannot submit a half-typed query.
      if (e.isComposing) return;
      if (Date.now() - compositionEndedAt < 400) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      query = '';
      scheduleSearch(true, false);
    }
  }

  function openHit(hit: SearchHit) {
    saveScrollNow();
    if (query.trim()) {
      pushHistory(query.trim());
    }
    if (hit.articleId && unavailable.has(hit.articleId)) {repairId = hit.articleId; return;}
    if (hit.route) {
      onNavigate(hit.route);
      return;
    }
    if (hit.articleId) {
      const pageSuffix = hit.page && hit.page > 1 ? `?page=${hit.page}` : '';
      onNavigate(`#/read/${encodeURIComponent(hit.articleId)}${pageSuffix}`);
      return;
    }
    if (hit.spaceId) {
      onNavigate(`#/spaces/${encodeURIComponent(hit.spaceId)}`);
      return;
    }
    onNavigate('#/reading');
  }

  function formatMatchStrength(hit: SearchHit): { label: string; percent: number } {
    if (hit.matchMode === 'semantic') {
      const pct = Math.min(99, Math.max(15, Math.round(hit.score * 100)));
      return { label: `语义相关 ${pct}%`, percent: pct };
    }
    const normalized = Math.min(100, Math.max(25, Math.round((hit.score / 4.2) * 100)));
    return { label: `匹配度 ${normalized}%`, percent: normalized };
  }

  function getHitTypeMeta(type: SearchHitType): HitTypeMeta {
    return HIT_TYPE_MAP.get(type) ?? { type, label: type, shortLabel: type, tone: 'neutral' };
  }

  function saveScrollNow() {
    if (typeof window === 'undefined') return;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    saveCurrentScroll(y);
  }

  function focusSearchInput() {
    const el = inputEl;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }

  function handleWindowScroll() {
    if (!scrollSaveEnabled || pendingScrollRestore !== null) return;
    if (scrollSaveFrame) return;
    const run = () => {
      scrollSaveFrame = 0;
      if (!scrollSaveEnabled || pendingScrollRestore !== null) return;
      saveScrollNow();
    };
    if (typeof requestAnimationFrame === 'function') {
      scrollSaveFrame = requestAnimationFrame(run);
    } else {
      scrollSaveFrame = setTimeout(run, 60) as unknown as number;
    }
  }

  $effect(() => {
    const incomingTypes = normalizeTypes(initialTypes);
    const token = `${initialQuery ?? ''}|${normalizeSearchMode(initialMode)}|${initialSpaceId ?? ''}|${incomingTypes.join(',')}`;
    if (token === lastPropToken) return;
    lastPropToken = token;
    query = initialQuery ?? '';
    mode = normalizeSearchMode(initialMode);
    spaceId = initialSpaceId?.trim() ?? '';
    selectedTypes = incomingTypes;
  });

  // Keep the address in sync without adding history entries for every keystroke/filter change.
  $effect(() => {
    if (typeof window === 'undefined') return;
    const target = `#${buildSearchHash({
      q: query,
      mode,
      spaceId,
      types: selectedTypes
    })}`;
    void query;
    void mode;
    void spaceId;
    void selectedTypes;
    if (!window.location.hash.startsWith('#/search')) return;
    if (window.location.hash !== target) replaceCurrentHash(target);
  });

  $effect(() => {
    void loadSpaces();
    const unsub = onSpacesChanged(() => {
      void loadSpaces();
    });
    window.addEventListener('scroll', handleWindowScroll, { passive: true });
    // Auto-focus search box on entry. When a saved scroll position is being restored, defer
    // focus until after the restore (and never let focus scroll the page away from results).
    let raf = 0;
    if (pendingScrollRestore === null) {
      raf = requestAnimationFrame(() => {
        focusSearchInput();
      });
    }
    return () => {
      unsub();
      window.removeEventListener('scroll', handleWindowScroll);
      if (scrollSaveFrame) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(scrollSaveFrame);
        else clearTimeout(scrollSaveFrame);
      }
      if (raf) cancelAnimationFrame(raf);
      if (debounceTimer !== null) clearTimeout(debounceTimer);
    };
  });

  // Trigger debounced search when query changes; the first run (deep link / restored search)
  // runs immediately.
  let firstQueryEffect = true;
  $effect(() => {
    const q = query;
    const first = firstQueryEffect;
    firstQueryEffect = false;
    untrack(() => {
      if (!q.trim() || first) {
        scheduleSearch(true, false);
      } else {
        scheduleSearch(false, false);
      }
    });
  });

  // Re-run immediately when mode, space, or type filters change while a query is active
  $effect(() => {
    mode;
    spaceId;
    selectedTypes;
    untrack(() => {
      if (query.trim()) {
        scheduleSearch(true, false);
      }
    });
  });
</script>

<div class="page">
  <header class="page-head">
    <div class="head-main">
      <h1 class="page-title">全局检索 <Guide id="search"/></h1>
      <p class="page-subtitle">
        本地即时搜索全部资料、分页文本、摘录笔记、知识点、闪卡、生词本、错题与长期记忆。
      </p>
    </div>
  </header>

  <!-- Search & Controls -->
  <section class="tile-card search-panel" aria-label="全局检索条件" data-tour="search-panel">
    <form class="search-form" onsubmit={handleFormSubmit}>
      <div class="search-input-wrap">
        <span class="search-icon" aria-hidden="true">
          <Icon name="search" size={18} />
        </span>
        <label class="sr-only" for="global-search-input">输入检索关键词或语义描述</label>
        <input
          bind:this={inputEl}
          id="global-search-input"
          type="search"
          class="field-input search-input"
          placeholder="搜索资料标题、正文片段、知识点、生词、错题或伴读问答…"
          autocomplete="off"
          bind:value={query}
          onkeydown={handleInputKeydown}
          oncompositionend={() => {
            compositionEndedAt = Date.now();
          }}
        />
        {#if query}
          <button
            type="button"
            class="icon-btn clear-input-btn"
            aria-label="清空搜索词"
            onclick={() => {
              query = '';
              inputEl?.focus();
            }}
          >
            <Icon name="close" size={15} />
          </button>
        {/if}
      </div>

      <button type="submit" class="btn btn-primary search-submit" disabled={!hasQuery || searching}>
        {searching ? '检索中…' : '检索'}
      </button>
    </form>

    <div class="controls-row">
      <div class="mode-group" role="group" aria-label="检索模式" data-tour="search-modes">
        {#each SEARCH_MODES as m (m.value)}
          <button
            type="button"
            class="mode-btn"
            class:is-active={mode === m.value}
            aria-pressed={mode === m.value}
            title={m.desc}
            onclick={() => (mode = m.value)}
          >
            {m.label}
          </button>
        {/each}
      </div>

      <div class="space-filter">
        <label class="filter-label" for="search-space-select">课程</label>
        <select id="search-space-select" class="field-select compact-select" bind:value={spaceId}>
          <option value="">全部课程</option>
          {#each spaces as sp (sp.id)}
            <option value={sp.id}>
              {sp.name}{sp.status === 'archived' ? '（已归档）' : ''}
            </option>
          {/each}
        </select>
      </div>
    </div>

    <p class="mode-hint">{activeModeInfo.desc}</p>

    <!-- Data type multi-select filter chips -->
    <div class="type-filter-bar">
      <div class="type-filter-head">
        <span class="filter-label">数据类型筛选</span>
        {#if selectedTypes.length > 0}
          <button type="button" class="link-btn" onclick={clearTypeFilters}>
            清空类型筛选（已选 {selectedTypes.length} 项）
          </button>
        {/if}
      </div>

      <div class="type-chips" role="group" aria-label="按数据类型多选过滤" data-tour="search-types">
        <button
          type="button"
          class="type-chip"
          class:is-active={selectedTypes.length === 0}
          aria-pressed={selectedTypes.length === 0}
          onclick={clearTypeFilters}
        >
          <span>全部</span>
          {#if hasQuery && result}
            <span class="chip-count">
              {selectedTypes.length === 0
                ? result.total
                : Object.values(typeCounts).reduce((sum, v) => sum + (v ?? 0), 0)}
            </span>
          {/if}
        </button>

        {#each HIT_TYPES as item (item.type)}
          {@const active = selectedTypeSet.has(item.type)}
          {@const count = typeCounts[item.type] ?? 0}
          <button
            type="button"
            class="type-chip"
            class:is-active={active}
            class:is-zero={hasQuery && count === 0 && !active}
            aria-pressed={active}
            onclick={() => toggleType(item.type)}
          >
            <span>{item.label}</span>
            {#if hasQuery}
              <span class="chip-count">{count}</span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  </section>

  {#if errorMsg}
    <div class="alert alert-error state-banner" role="alert">{errorMsg}</div>
  {/if}

  <!-- Empty query: guidance & local recent search history -->
  {#if !hasQuery}
    <div class="empty-grid">
      <section class="tile-card guide-card" aria-labelledby="search-guide-heading">
        <h2 id="search-guide-heading" class="card-heading">跨模块混合检索</h2>
        <p class="guide-desc">
          所有检索均在浏览器本地 IndexedDB 完成，无需联网，支持中英文混合分词与词干召回。
        </p>
        <ul class="guide-list">
          <li><strong>混合检索</strong>：同时匹配精确关键词与双语语义片段，适合模糊回忆概念。</li>
          <li><strong>精确关键词</strong>：按完整词组精准定位资料、页码、摘录和生词释义。</li>
          <li><strong>语义检索</strong>：用一句话描述知识点或错题场景，快速找回相关笔记与闪卡。</li>
          <li><strong>组合过滤</strong>：可先限定单一课程，再多选若干数据类型缩小范围。</li>
        </ul>
      </section>

      <section class="tile-card history-card" aria-labelledby="search-history-heading">
        <div class="history-head">
          <h2 id="search-history-heading" class="card-heading">最近搜索</h2>
          {#if history.length > 0}
            <button type="button" class="link-btn" onclick={clearHistory}>清空历史</button>
          {/if}
        </div>

        {#if history.length === 0}
          <p class="muted-empty">暂无最近搜索记录。输入关键词并回车或点击结果后会自动保存在本机。</p>
        {:else}
          <ul class="history-list">
            {#each history as term (term)}
              <li class="history-item">
                <button
                  type="button"
                  class="history-term-btn"
                  onclick={() => applyHistoryTerm(term)}
                >
                  <Icon name="search" size={14} />
                  <span>{term}</span>
                </button>
                <button
                  type="button"
                  class="icon-btn history-del-btn"
                  aria-label="删除搜索历史：{term}"
                  onclick={() => removeHistoryItem(term)}
                >
                  <Icon name="close" size={13} />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  {:else if searching && !result}
    <div class="tile-card empty-state" role="status">
      <p class="empty-title">正在本地检索「{query.trim()}」…</p>
    </div>
  {:else if result && result.hits.length === 0}
    <div class="tile-card empty-state">
      <div class="empty-icon" aria-hidden="true">
        <Icon name="search" size={26} />
      </div>
      <h2 class="empty-title">未找到与「{result.query}」相关的内容</h2>
      <p class="empty-desc">
        {#if mode === 'keyword'}
          当前处于精确关键词模式，建议切换「混合检索」或「语义检索」，或放宽课程与类型筛选。
        {:else if selectedTypes.length > 0 || spaceId}
          可以尝试清空课程或数据类型筛选，扩大本地检索范围。
        {:else}
          试试更换更简短的关键词，或确认相关资料、笔记与词本已导入到当前浏览器。
        {/if}
      </p>
      <div class="empty-actions">
        {#if mode !== 'all'}
          <button type="button" class="btn btn-primary" onclick={() => (mode = 'all')}>
            <Icon name="search" size={16} />切换混合检索
          </button>
        {/if}
        {#if selectedTypes.length > 0 || spaceId}
          <button
            type="button"
            class="btn"
            onclick={() => {
              selectedTypes = [];
              spaceId = '';
            }}
          ><Icon name="rotate" size={16} />
            重置筛选条件
          </button>
        {/if}
      </div>
    </div>
  {:else if result}
    <section class="results-section" aria-label="检索结果列表" data-tour="search-results">
      <div class="results-meta">
        <span class="results-summary">
          找到 <strong>{result.total}</strong> 条结果
          {#if result.total > result.hits.length}
            （展示前 {result.hits.length} 条）
          {/if}
        </span>
        <span class="results-stats">
          耗时 {result.tookMs} ms ·
          {#if !result.usedSemantic}
            仅关键词匹配
          {:else if result.semanticEngine === 'embedding'}
            语义召回：本地语义模型
          {:else}
            语义召回：近似匹配
            {#if result.mode !== 'keyword'}<a class="engine-tip" href="#/settings?tab=local" title="在设置里安装「语义检索」功能包，按意思找得更准">安装语义检索包</a>{/if}
          {/if}
          {#if searching}
            · 更新中…
          {/if}
        </span>
      </div>

      <ol class="hit-list">
        {#each result.hits as hit (hit.id)}
          {@const meta = getHitTypeMeta(hit.type)}
          {@const strength = formatMatchStrength(hit)}
          {@const sp = hit.spaceId ? spaceMap.get(hit.spaceId) : undefined}
          <li>
            <button type="button" class="hit-card" onclick={() => openHit(hit)}>
              <div class="hit-top">
                <div class="hit-badges">
                  <span class="type-pill tone-{meta.tone}">{meta.label}</span>
                  {#if sp}
                    <span class="space-pill">{sp.name}</span>
                  {/if}
                  {#if hit.page !== undefined}
                    <span class="page-pill">第 {hit.page} 页</span>
                  {/if}
                </div>

                <div class="hit-score-wrap" title="综合得分 {hit.score}">
                  <span class="score-label">{strength.label}</span>
                  <span class="score-bar" aria-hidden="true">
                    <span class="score-fill" style="width: {strength.percent}%;"></span>
                  </span>
                </div>
              </div>

              <h3 class="hit-title">{#if hit.articleId && unavailable.has(hit.articleId)}【缺原件】{/if}{hit.title}</h3>

              {#if hit.snippet}
                <p class="hit-snippet">{hit.snippet}</p>
              {/if}

              <div class="hit-foot">
                <span class="hit-time">
                  {#if hit.updatedAt}
                    更新于 {formatRelativeTime(hit.updatedAt)}
                  {:else}
                    本地知识条目
                  {/if}
                </span>
                <span class="hit-jump">
                  <span>前往查看</span>
                  <Icon name="external" size={13} />
                </span>
              </div>
            </button>
          </li>
        {/each}
      </ol>
    </section>
  {/if}
</div>

{#if repairId}
  <MissingOriginal id={repairId} onClose={() => { repairId = ''; void executeSearch(); }} />
{/if}

<style>
  .page {
    max-width: var(--content-max);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 48px) 72px;
  }

  .page-head {
    margin-bottom: 20px;
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .search-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 22px;
  }

  .search-form {
    display: flex;
    gap: 10px;
    align-items: center;
  }

  .search-input-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .search-icon {
    position: absolute;
    left: 13px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    padding: 11px 40px 11px 40px;
    font-size: 15px;
    border-radius: 12px;
  }
  .search-input::-webkit-search-cancel-button {
    -webkit-appearance: none;
    appearance: none;
    display: none;
  }

  .clear-input-btn {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    width: 30px;
    height: 30px;
  }

  .search-submit {
    min-height: 44px;
    padding: 0 20px;
    border-radius: 12px;
    flex-shrink: 0;
  }

  .controls-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .mode-group {
    display: inline-flex;
    align-items: center;
    padding: 3px;
    border-radius: 11px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    gap: 2px;
  }

  .mode-btn {
    padding: 6px 13px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .mode-btn:hover {
    color: var(--ink);
  }

  .mode-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  }

  .space-filter {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 220px;
  }

  .filter-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .compact-select {
    padding: 7px 11px;
    font-size: 13.5px;
  }

  .mode-hint {
    margin: -4px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .type-filter-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  .type-filter-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .link-btn {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--green-700);
    padding: 2px 4px;
    border-radius: 6px;
  }

  .link-btn:hover {
    text-decoration: underline;
    color: var(--green-800);
  }

  .type-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .type-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 11px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      opacity var(--duration-fast) ease;
  }

  .type-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .type-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 45%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .type-chip.is-zero {
    opacity: 0.55;
  }

  .chip-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--card);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .type-chip.is-active .chip-count {
    background: var(--green-700);
    border-color: transparent;
    color: var(--btn-fg);
  }

  .state-banner {
    margin-bottom: 16px;
  }

  /* Empty query grid */
  .empty-grid {
    display: grid;
    grid-template-columns: 1.2fr 1fr;
    gap: 16px;
  }

  .guide-card,
  .history-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .card-heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    color: var(--ink);
  }

  .guide-desc {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.6;
  }

  .guide-list {
    margin: 2px 0 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.6;
  }

  .guide-list strong {
    color: var(--ink);
    font-weight: 600;
  }

  .history-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .muted-empty {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-3);
    line-height: 1.6;
  }

  .history-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .history-item {
    display: flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    border-radius: 10px;
    padding: 2px 4px 2px 10px;
    transition: border-color var(--duration-fast) ease;
  }

  .history-item:hover {
    border-color: var(--rule-strong);
  }

  .history-term-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 2px;
    text-align: left;
    font-size: 13.5px;
    color: var(--ink);
  }

  .history-term-btn span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .history-del-btn {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  /* Empty state */
  .empty-state {
    text-align: center;
    padding: 40px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .empty-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    background: var(--green-wash);
    color: var(--green-800);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-desc {
    margin: 0;
    max-width: 460px;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.6;
  }

  .empty-actions {
    display: flex;
    gap: 8px;
    margin-top: 6px;
    flex-wrap: wrap;
    justify-content: center;
  }

  /* Results */
  .results-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .results-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--ink-2);
    padding: 0 4px;
  }

  .results-summary strong {
    color: var(--ink);
    font-weight: 600;
  }

  .results-stats {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .engine-tip {
    margin-left: 6px;
    color: var(--accent);
  }

  .hit-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .hit-card {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 15px 18px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--card);
    box-shadow: var(--shadow);
    transition:
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .hit-card:hover {
    border-color: var(--green-700);
    transform: translateY(-1px);
  }

  .hit-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .hit-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .type-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .type-pill.tone-primary {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .type-pill.tone-accent {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .type-pill.tone-success {
    background: var(--success-wash);
    color: var(--success);
  }

  .type-pill.tone-danger {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .type-pill.tone-neutral {
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .space-pill,
  .page-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11.5px;
    color: var(--ink-2);
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .hit-score-wrap {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .score-label {
    font-size: 11.5px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .score-bar {
    width: 48px;
    height: 5px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .score-fill {
    display: block;
    height: 100%;
    border-radius: 99px;
    background: var(--green-700);
  }

  .hit-title {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.4;
    word-break: break-word;
  }

  .hit-snippet {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.6;
    word-break: break-word;
  }

  .hit-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .hit-jump {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--green-700);
    font-weight: 600;
  }

  @media (max-width: 719px) {
    .page {
      padding: var(--page-top-pad, 16px) 16px 40px;
    }

    .search-form {
      flex-direction: column;
      align-items: stretch;
    }

    .search-submit {
      width: 100%;
    }

    .controls-row {
      flex-direction: column;
      align-items: stretch;
    }

    .mode-group {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
    }

    .mode-btn {
      text-align: center;
      padding: 7px 6px;
      font-size: 12.5px;
    }

    .space-filter {
      min-width: 0;
    }

    .empty-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
