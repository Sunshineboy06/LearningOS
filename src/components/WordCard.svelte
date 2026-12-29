<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import { untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    explainInContext,
    lookupLearnerExtension,
    matchContextSense,
    onProvidersChanged,
    saveWord,
    speakWord,
    ttsSupported,
    unsaveWord,
    type ContextMeaning,
    type DictContextMatch,
    type DictLearnerExtension,
    type LookupResult,
    type Sense
  } from '../lib';
  import { EXAM_LABELS } from './format';
  import {
    fetchSimpleEnglish,
    getCachedSimpleEnglish,
    getSimpleEnEnabled,
    hasSimpleEnglishAi,
    setSimpleEnEnabled
  } from './simpleEnglish';
  import AiOrb from './AiOrb.svelte';
  import Icon from './Icon.svelte';
  import TextHighlight from './TextHighlight.svelte';
  import LearnerExtension from './english/dictionary/LearnerExtension.svelte';
  import { openWordInCoach } from './english/coach/handoff';
  import { cleanMeaning, phoneticText, shapeEntry } from './english/dictionary/senses';

  export interface AnchorRect {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }

  interface Props {
    query: string;
    result: LookupResult | null;
    loading: boolean;
    anchorRect: AnchorRect | null;
    sentence: string;
    articleId: string;
    articleTitle: string;
    saved: boolean;
    onSavedChange: (saved: boolean) => void;
    onClose: () => void;
    onGoSettings: () => void;
  }

  let {
    query,
    result,
    loading,
    anchorRect,
    sentence,
    articleId,
    articleTitle,
    saved,
    onSavedChange,
    onClose,
    onGoSettings
  }: Props = $props();

  let cardEl = $state<HTMLElement | null>(null);
  let viewportW = $state(typeof window !== 'undefined' ? window.innerWidth : 1280);
  let viewportH = $state(typeof window !== 'undefined' ? window.innerHeight : 900);
  let isMobile = $derived(viewportW < 720);
  let cardHeight = $state(280);

  let saving = $state(false);
  let saveError = $state('');
  let savePulse = $state(false);

  let hasAi = $state(aiConfigured() || hasSimpleEnglishAi());
  let aiLoading = $state(false);
  let aiResult = $state<ContextMeaning | null>(null);
  let aiError = $state('');
  let aiAbort: AbortController | null = null;

  let simpleEnEnabled = $state(getSimpleEnEnabled());
  let simpleEnLoading = $state(false);
  let simpleEnText = $state('');
  let simpleEnCached = $state(false);
  let simpleEnError = $state('');
  let simpleEnAbort: AbortController | null = null;

  let dragY = $state(0);
  let dragStartY = 0;
  let dragging = $state(false);

  function measureCardHeight() {
    if (!cardEl) return;
    // Use untransformed layout height so entry scale(0.86) animation never underestimates card height
    const h = cardEl.offsetHeight;
    if (h > 0) cardHeight = h;
  }

  $effect(() => {
    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      measureCardHeight();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  });

  $effect(() => {
    const el = cardEl;
    if (!el) return;
    measureCardHeight();
    let cancelled = false;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measureCardHeight();
          })
        : null;
    ro?.observe(el);
    void document.fonts?.ready.then(() => {
      if (!cancelled) measureCardHeight();
    });
    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  });

  $effect(() => {
    void result;
    void aiResult;
    void aiError;
    void aiLoading;
    void loading;
    void saveError;
    void saved;
    void simpleEnEnabled;
    void simpleEnText;
    void simpleEnLoading;
    void simpleEnError;
    measureCardHeight();
  });

  $effect(() => {
    return onProvidersChanged(() => {
      hasAi = aiConfigured() || hasSimpleEnglishAi();
    });
  });

  $effect(() => {
    const target = entry;
    const contextSentence = sentence;
    if (!target) {
      extension = null;
      contextMatch = null;
      extLoading = false;
      return;
    }
    let active = true;
    extLoading = true;
    void lookupLearnerExtension(target.word)
      .then(async (ext) => {
        const match = contextSentence.trim()
          ? await matchContextSense(target, contextSentence, ext)
          : null;
        if (!active) return;
        extension = ext;
        contextMatch = match;
      })
      .catch(() => {
        if (!active) return;
        extension = null;
        contextMatch = null;
      })
      .finally(() => {
        if (active) extLoading = false;
      });
    return () => {
      active = false;
    };
  });

  $effect(() => {
    void query;
    void sentence;
    aiAbort?.abort();
    aiAbort = null;
    aiLoading = false;
    aiResult = null;
    aiError = '';
    saveError = '';
    hasAi = aiConfigured() || hasSimpleEnglishAi();
    return () => {
      aiAbort?.abort();
      aiAbort = null;
    };
  });

  $effect(() => {
    const el = cardEl;
    if (!el) return;
    untrack(() => {
      el.focus({ preventScroll: true });
    });
  });

  let entry = $derived(result?.entry ?? null);
  let headword = $derived(entry?.word ?? query);
  let extension = $state<DictLearnerExtension | null>(null);
  let contextMatch = $state<DictContextMatch | null>(null);
  let extLoading = $state(false);
  let displayPhonetic = $derived(
    phoneticText(entry?.phonetic) ||
      phoneticText(extension?.pronunciations?.[0]?.ipa)
  );
  let dictEnSenses = $derived(entry?.enSenses ?? []);
  let hasDictEn = $derived(dictEnSenses.length > 0 && entry?.enSource !== 'ai');
  let hasCachedAiEn = $derived(dictEnSenses.length > 0 && entry?.enSource === 'ai');
  // Without AI and without dictionary English senses there is nothing to show in the
  // simple-English box; hide it so the card carries one AI setup prompt, not two.
  let showSimpleEnBox = $derived(
    hasAi || hasDictEn || hasCachedAiEn || !!simpleEnText || !!simpleEnError || simpleEnLoading
  );

  async function runSimpleEnglish(opts: {
    word: string;
    query: string;
    sentence: string;
    senses?: Sense[];
    articleId: string;
    forceRefresh: boolean;
  }) {
    simpleEnAbort?.abort();
    const controller = new AbortController();
    simpleEnAbort = controller;
    simpleEnLoading = true;
    simpleEnError = '';
    simpleEnCached = false;
    if (opts.forceRefresh) {
      simpleEnText = '';
    }
    try {
      const res = await fetchSimpleEnglish({
        word: opts.word,
        query: opts.query,
        sentence: opts.sentence,
        senses: opts.senses,
        articleId: opts.articleId,
        signal: controller.signal,
        forceRefresh: opts.forceRefresh,
        onDelta: (partial) => {
          if (simpleEnAbort === controller) {
            simpleEnText = partial;
          }
        }
      });
      if (simpleEnAbort === controller) {
        simpleEnText = res.text;
        simpleEnCached = res.cached;
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      if (simpleEnAbort === controller) {
        simpleEnError = err instanceof Error ? err.message : '简单英文释义生成失败';
      }
    } finally {
      if (simpleEnAbort === controller) {
        simpleEnLoading = false;
      }
    }
  }

  $effect(() => {
    const targetWord = headword.trim();
    const isLookupLoading = loading;
    const enabled = simpleEnEnabled;
    const dictHasEn = hasDictEn;
    const cachedAiEn = hasCachedAiEn;
    const canUseAi = hasAi;
    const currentQuery = query;
    const currentSentence = sentence;
    const currentSenses = entry?.senses;
    const currentArticleId = articleId;

    simpleEnAbort?.abort();
    simpleEnAbort = null;
    simpleEnLoading = false;
    simpleEnError = '';

    if (!enabled || isLookupLoading || !targetWord || dictHasEn || cachedAiEn) {
      if (isLookupLoading || !targetWord || dictHasEn || cachedAiEn) {
        simpleEnText = '';
        simpleEnCached = false;
      }
      return;
    }

    const cached = getCachedSimpleEnglish(targetWord);
    if (cached) {
      simpleEnText = cached;
      simpleEnCached = true;
      return;
    }

    simpleEnText = '';
    simpleEnCached = false;
    if (!canUseAi) return;

    void untrack(() =>
      runSimpleEnglish({
        word: targetWord,
        query: currentQuery,
        sentence: currentSentence,
        senses: currentSenses,
        articleId: currentArticleId,
        forceRefresh: false
      })
    );

    return () => {
      simpleEnAbort?.abort();
      simpleEnAbort = null;
    };
  });

  function toggleSimpleEnglish() {
    const next = !simpleEnEnabled;
    simpleEnEnabled = next;
    setSimpleEnEnabled(next);
  }

  function refreshSimpleEnglish() {
    const targetWord = headword.trim();
    if (!targetWord || simpleEnLoading || !hasAi || hasDictEn) return;
    void runSimpleEnglish({
      word: targetWord,
      query,
      sentence,
      senses: entry?.senses,
      articleId,
      forceRefresh: true
    });
  }

  let inflectionNotice = $derived.by(() => {
    if (!result?.entry) return '';
    if (result.via !== 'inflection' && result.via !== 'rule') return '';
    if (result.query.toLowerCase() === result.entry.word.toLowerCase()) return '';
    return `由 ${result.query} 变形而来`;
  });

  let highlightForms = $derived.by(() => {
    const set = new Set<string>([query]);
    if (entry) {
      set.add(entry.word);
      for (const f of entry.forms) set.add(f);
    }
    return Array.from(set);
  });

  let popoverStyle = $derived.by(() => {
    if (isMobile || !anchorRect) return '';
    const vw = viewportW;
    const vh = viewportH;
    const margin = 14;
    const tabHeight = 26;
    const gap = 10;
    const width = Math.min(350, vw - margin * 2);
    const maxCardHeight = Math.max(160, vh - margin * 2 - tabHeight);
    const effectiveHeight = Math.min(cardHeight, maxCardHeight);

    const anchorCenterX = (anchorRect.left + anchorRect.right) / 2;
    const anchorCenterY = (anchorRect.top + anchorRect.bottom) / 2;
    const left = Math.max(margin, Math.min(anchorCenterX - width / 2, vw - width - margin));

    const spaceBelow = vh - anchorRect.bottom - margin;
    const spaceAbove = anchorRect.top - margin - tabHeight;
    const placeAbove =
      spaceBelow < effectiveHeight + tabHeight + gap && spaceAbove > spaceBelow;

    const minTop = margin + tabHeight;
    const maxTop = Math.max(minTop, vh - margin - effectiveHeight);
    const desiredTop = placeAbove
      ? anchorRect.top - effectiveHeight - gap
      : anchorRect.bottom + gap + tabHeight;
    const top = Math.max(minTop, Math.min(desiredTop, maxTop));

    const originX = Math.max(18, Math.min(width - 18, anchorCenterX - left));
    const originY = anchorCenterY - top;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; width: ${Math.round(width)}px; transform-origin: ${Math.round(originX)}px ${Math.round(originY)}px;`;
  });

  async function toggleSave() {
    if (!entry || saving) return;
    saving = true;
    saveError = '';
    try {
      if (saved) {
        await unsaveWord(entry.word);
        onSavedChange(false);
      } else {
        const extraSenses = !(entry.enSenses && entry.enSenses.length > 0) && simpleEnText.trim()
          ? simpleEnText
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((meaning) => ({ pos: '', meaning }))
          : null;
        await saveWord(
          extraSenses && extraSenses.length > 0
            ? { ...entry, enSenses: extraSenses, enSource: 'ai' }
            : entry,
          {
            articleId,
            articleTitle,
            sentence: sentence || entry.word
          }
        );
        onSavedChange(true);
        iceCue('read_04');
        savePulse = true;
        setTimeout(() => (savePulse = false), 260);
      }
    } catch (err) {
      saveError = err instanceof Error ? err.message : '保存失败，请重试';
    } finally {
      saving = false;
    }
  }

  async function askAi() {
    if (aiLoading) return;
    aiAbort?.abort();
    const controller = new AbortController();
    aiAbort = controller;
    aiLoading = true;
    aiError = '';
    try {
      const targetSentence = sentence || query;
      const res = await explainInContext(query, targetSentence, controller.signal);
      if (aiAbort === controller) {
        aiResult = res;
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      aiError = err instanceof Error ? err.message : 'AI 释义请求失败';
    } finally {
      if (aiAbort === controller) {
        aiLoading = false;
      }
    }
  }

  function openInCoach() {
    const targetWord = headword.trim();
    if (!targetWord) return;
    const contextSentence = sentence.trim();
    onClose();
    openWordInCoach(targetWord, {
      sentence: contextSentence,
      articleId,
      articleTitle,
      defaultTitle: '阅读词卡'
    });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const target = e.target as HTMLElement | null;
    const inField =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    if (!inField && (e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (entry) {
        e.preventDefault();
        void toggleSave();
      }
    }
  }

  function onSheetPointerDown(e: PointerEvent) {
    if (!isMobile) return;
    dragging = true;
    dragStartY = e.clientY;
    dragY = 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onSheetPointerMove(e: PointerEvent) {
    if (!dragging) return;
    dragY = Math.max(0, e.clientY - dragStartY);
  }

  function onSheetPointerUp() {
    if (!dragging) return;
    dragging = false;
    if (dragY > 64) {
      onClose();
    }
    dragY = 0;
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isMobile}
  <button
    type="button"
    class="sheet-backdrop"
    aria-label="关闭词卡"
    onclick={onClose}
  ></button>
{/if}

<div
  bind:this={cardEl}
  class="word-card card"
  data-tour="reader-word-card"
  class:is-mobile={isMobile}
  class:is-desktop={!isMobile}
  style={isMobile && dragY > 0 ? `transform: translateY(${dragY}px); transition: none;` : popoverStyle}
  role="dialog"
  aria-modal={isMobile ? 'true' : 'false'}
  aria-labelledby="word-card-headword"
  tabindex="-1"
>
  {#if isMobile}
    <div
      class="sheet-handle-area"
      role="presentation"
      onpointerdown={onSheetPointerDown}
      onpointermove={onSheetPointerMove}
      onpointerup={onSheetPointerUp}
      onpointercancel={onSheetPointerUp}
    >
      <span class="sheet-handle" aria-hidden="true"></span>
    </div>
  {/if}

  <div class="card-top-row">
    <div class="headword-wrap">
      <div class="headword-line">
        {#if isMobile}
          <span class="mobile-tag">词条</span>
        {/if}
        <h2 id="word-card-headword" class="hw">{headword}</h2>
      </div>
      <div class="ipa">
        {#if displayPhonetic}
          <span lang="en">{displayPhonetic}</span>
        {/if}
        {#if ttsSupported()}
          <button
            type="button"
            class="icon-btn speak-btn"
            aria-label="朗读单词发音"
            title="发音"
            onclick={() => speakWord(headword)}
          >
            <Icon name="volume" size={15} />
          </button>
        {/if}
        {#if inflectionNotice}
          <span class="inflection-note">{inflectionNotice}</span>
        {/if}
      </div>
    </div>

    <button
      type="button"
      class="icon-btn close-btn"
      aria-label="关闭词卡 (Esc)"
      title="关闭 (Esc)"
      onclick={onClose}
    >
      <Icon name="close" size={16} />
    </button>
  </div>

  {#if saveError}
    <p class="inline-error" role="alert">{saveError}</p>
  {/if}

  <div class="card-body">
    {#if loading}
      <p class="card-status">正在查词…</p>
    {:else if entry}
      {@const shape = shapeEntry(entry)}
      {#if shape.common.length > 0}
        <div class="senses" aria-label="中文释义">
          {#each shape.common as group, gi (group.pos + ':' + gi)}
            <div class="sense-group">
              {#if group.pos}<em class="sense-pos" lang="en">{group.pos}</em>{/if}
              <div class="sense-meanings">
                {#each group.meanings as meaning, mi (mi)}
                  <span class="sense-meaning">{cleanMeaning(meaning)}</span>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        {#if shape.domain.length > 0}
          <details class="domain-details">
            <summary>专业释义 · {shape.domain.length}</summary>
            <div class="senses is-domain" aria-label="专业释义">
              {#each shape.domain as item, di (di)}
                <div class="sense-group">
                  <em class="domain-tag">[{item.label}]</em>
                  <div class="sense-meanings">
                    {#if item.pos}<span class="domain-pos" lang="en">{item.pos}</span>{/if}
                    <span class="sense-meaning">{cleanMeaning(item.meaning)}</span>
                  </div>
                </div>
              {/each}
            </div>
          </details>
        {/if}
      {:else if shape.domain.length > 0}
        <div class="senses" aria-label="专业释义">
          {#each shape.domain as item, di (di)}
            <div class="sense-group">
              <em class="domain-tag">[{item.label}]</em>
              <div class="sense-meanings">
                {#if item.pos}<span class="domain-pos" lang="en">{item.pos}</span>{/if}
                <span class="sense-meaning">{cleanMeaning(item.meaning)}</span>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <p class="card-status">词典中暂无中文释义。</p>
      {/if}
    {:else}
      <p class="not-found">词库暂未收录 “{query}”。</p>
    {/if}

    {#if !loading && headword.trim() && showSimpleEnBox}
      <div class="simple-en-box" class:is-collapsed={!simpleEnEnabled}>
        <div class="simple-en-head">
          <span class="simple-en-title">
            <span>英文释义</span>
            {#if simpleEnEnabled}
              {#if hasDictEn}
                <span class="simple-en-source">词典</span>
              {:else if hasCachedAiEn && !simpleEnText && !simpleEnLoading && !simpleEnError}
                <span class="simple-en-source is-ai">AI · 已沉淀</span>
              {:else if simpleEnText && simpleEnCached && !simpleEnLoading}
                <span class="simple-en-source is-ai">AI · 已沉淀</span>
              {:else if simpleEnText || simpleEnLoading}
                <span class="simple-en-source is-ai">AI</span>
              {/if}
            {/if}
          </span>
          <div class="simple-en-actions">
            {#if simpleEnEnabled && !hasDictEn && hasAi && !simpleEnLoading && (simpleEnText || simpleEnError || hasCachedAiEn)}
              <button
                type="button"
                class="simple-en-icon-btn"
                aria-label="重新生成简单英文释义"
                title="重新生成"
                onclick={refreshSimpleEnglish}
              >
                <Icon name="rotate" size={12} />
              </button>
            {/if}
            <button
              type="button"
              class="simple-en-toggle-btn"
              aria-expanded={simpleEnEnabled}
              onclick={toggleSimpleEnglish}
            >
              <Icon name={simpleEnEnabled ? 'eye-off' : 'eye'} size={12} />
              <span>{simpleEnEnabled ? '隐藏' : '显示'}</span>
            </button>
          </div>
        </div>

        {#if simpleEnEnabled}
          {#if hasDictEn}
            <div class="simple-en-list">
              {#each dictEnSenses as sense}
                <div class="simple-en-sense">
                  {#if sense.pos}
                    <em>{sense.pos}</em>
                  {/if}
                  <span>{sense.meaning}</span>
                </div>
              {/each}
            </div>
          {:else if simpleEnText}
            <p class="simple-en-text" class:is-streaming={simpleEnLoading}>
              {simpleEnText}{#if simpleEnLoading}<span class="stream-caret" aria-hidden="true"></span>{/if}
            </p>
          {:else if simpleEnLoading}
            <div class="simple-en-loading">
              <AiOrb size={13} />
              <span>词典暂无英解，正在用 AI 生成…</span>
            </div>
          {:else if simpleEnError}
            <div class="simple-en-error-row">
              <span class="inline-error simple-en-error" role="alert">{simpleEnError}</span>
              <button type="button" class="simple-en-retry-btn" onclick={refreshSimpleEnglish}>
                重试
              </button>
            </div>
          {:else if hasCachedAiEn}
            <div class="simple-en-list">
              {#each dictEnSenses as sense}
                <div class="simple-en-sense">
                  {#if sense.pos}
                    <em>{sense.pos}</em>
                  {/if}
                  <span>{sense.meaning}</span>
                </div>
              {/each}
            </div>
          {:else if !hasAi}
            <p class="card-status">词典暂无英文释义。</p>
          {/if}
        {/if}
      </div>
    {/if}

    {#if !loading && entry}
      <LearnerExtension {extension} {contextMatch} loading={extLoading} compact />
    {/if}

    {#if !loading && entry && entry.tags.length > 0}
      <div class="chips" aria-label="考试标签">
        {#each entry.tags as tag}
          <span>{EXAM_LABELS[tag] ?? tag}</span>
        {/each}
      </div>
    {/if}

    {#if sentence}
      <div class="sentence-box">
        <span class="section-label">当前语境</span>
        <p class="sentence-text">
          <TextHighlight {sentence} forms={highlightForms} />
        </p>
      </div>
    {/if}

    <div class="ai-section">
      {#if hasAi}
        {#if aiResult}
          <div class="ai-result">
            <div class="ai-result-head">
              <span class="ai-badge">
                <Icon name="sparkles" size={13} />
                语境释义
              </span>
              {#if aiResult.pos}
                <span class="ai-pos">{aiResult.pos}</span>
              {/if}
            </div>
            <p class="ai-meaning">{aiResult.meaning}</p>
            {#if aiResult.note}
              <p class="ai-note">{aiResult.note}</p>
            {/if}
          </div>
        {:else if aiLoading}
          <div class="ai-loading">
            <AiOrb size={15} />
            <span>正在结合句意分析…</span>
          </div>
        {:else}
          <button type="button" class="ai-trigger" onclick={askAi}>
            <Icon name="sparkles" size={14} />
            <span>看语境释义</span>
          </button>
          {#if aiError}
            <p class="inline-error" role="alert">{aiError}</p>
          {/if}
        {/if}
      {:else}
        <div class="ai-setup-box">
          <p class="ai-setup-text">还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后可以看这个词在句中的意思，并补充英文释义。</p>
          <button type="button" class="ai-setup-btn" onclick={onGoSettings}>去设置</button>
        </div>
      {/if}
    </div>
  </div>

  {#if entry}
    <div class="card-save-row">
      <button
        type="button"
        class="card-save-btn save-btn"
        class:is-saved={saved}
        class:is-pulsing={savePulse}
        disabled={saving}
        aria-pressed={saved}
        title={saved ? '取消收藏 (S)' : '收藏到词本 (S)'}
        onclick={toggleSave}
      >
        <Icon name={saved ? 'bookmark-filled' : 'bookmark'} size={15} />
        <span>{saved ? '已收藏' : '收入词本'}</span>
      </button>
      {#if saved}
        <a
          class="card-vocab-link"
          href="#/words"
          title="去词本核对原句与语境"
        >
          去词本
        </a>
      {/if}
      <button
        type="button"
        class="card-coach-btn"
        title="带着当前句子去英语 Coach 讨论这个词"
        onclick={openInCoach}
      >
        <Icon name="sparkles" size={14} />用 Coach 学这个词
      </button>
    </div>
  {/if}
</div>

<style>
  .sheet-backdrop {
    position: fixed;
    inset: 0;
    background: var(--backdrop);
    z-index: 48;
    animation: fade-in var(--duration-fast) ease-out;
  }

  .word-card {
    position: fixed;
    z-index: 50;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    color: var(--ink);
    outline: none;
    display: flex;
    flex-direction: column;
  }

  .word-card.is-desktop {
    border-radius: 4px 14px 14px 14px;
    padding: 18px 20px 16px;
    max-height: min(calc(100dvh - var(--titlebar-h, 0px) - 54px), 520px);
    animation: card-grow var(--duration-card) var(--ease-out-spring);
  }

  .word-card.is-desktop::before {
    content: '词条';
    position: absolute;
    top: -25px;
    left: -1px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    font-weight: 500;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
    line-height: 1.2;
  }

  .word-card.is-mobile {
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    max-height: 80dvh;
    border-radius: 18px 18px 0 0;
    border-bottom: none;
    padding: 4px 20px calc(18px + env(safe-area-inset-bottom));
    animation: sheet-up var(--duration-card) var(--ease-out-spring);
    transition: transform var(--duration-card) var(--ease-out-spring);
  }

  @keyframes card-grow {
    from {
      opacity: 0;
      transform: scale(0.86);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes sheet-up {
    from {
      opacity: 0;
      transform: translateY(24px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .sheet-handle-area {
    display: flex;
    justify-content: center;
    padding: 8px 0 10px;
    touch-action: none;
    cursor: grab;
  }

  .sheet-handle {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--rule-strong);
  }

  .card-top-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .headword-wrap {
    min-width: 0;
  }

  .headword-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .mobile-tag {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
  }

  .hw {
    margin: 0;
    font-family: var(--font-display);
    font-style: italic;
    font-size: 30px;
    font-weight: 600;
    line-height: 1.12;
    color: var(--green-800);
    word-break: break-word;
  }

  .ipa {
    color: var(--ink-2);
    font-size: 14px;
    margin-top: 3px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .speak-btn {
    width: 26px;
    height: 26px;
    color: var(--green-500);
  }

  .inflection-note {
    font-size: 12px;
    color: var(--ink-3);
  }

  .close-btn {
    width: 30px;
    height: 30px;
    flex-shrink: 0;
  }

  .card-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .card-status,
  .not-found {
    margin: 6px 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .senses {
    margin: 4px 0 2px;
    padding: 10px 0;
    border-top: 1px dashed var(--rule);
    border-bottom: 1px dashed var(--rule);
    font-size: 14px;
    line-height: 1.7;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .sense-group {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }

  .sense-pos {
    flex: 0 0 30px;
    font-family: var(--font-display);
    font-style: italic;
    font-size: 13px;
    color: var(--brass-ink);
    text-align: right;
  }

  .sense-meanings {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sense-meaning {
    overflow-wrap: anywhere;
    color: var(--ink);
  }

  .domain-tag {
    flex: 0 0 auto;
    align-self: flex-start;
    padding: 0 5px;
    margin-top: 2px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.6;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .domain-pos {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 12.5px;
    color: var(--brass-ink);
    margin-right: 4px;
  }

  .domain-details {
    margin: 2px 0;
    font-size: 13.5px;
  }

  .domain-details > summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .domain-details > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .domain-details .senses {
    margin-top: 6px;
    padding: 8px 0 6px;
    border-top: 1px dashed var(--rule);
    border-bottom: 0;
  }

  .simple-en-box {
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .simple-en-box.is-collapsed {
    padding: 6px 10px;
    gap: 0;
  }

  .simple-en-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .simple-en-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .simple-en-source {
    font-size: 10.5px;
    font-weight: 500;
    padding: 1px 6px;
    border-radius: 99px;
    background: var(--paper);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .simple-en-source.is-ai {
    border-color: transparent;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .simple-en-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .simple-en-sense {
    font-family: var(--font-display);
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink);
    word-break: break-word;
  }

  .simple-en-sense em {
    font-style: italic;
    color: var(--brass-ink);
    margin-right: 6px;
  }

  .simple-en-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .simple-en-icon-btn,
  .simple-en-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 11px;
    color: var(--ink-3);
    padding: 2px 5px;
    border-radius: 5px;
    transition:
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .simple-en-icon-btn:hover,
  .simple-en-toggle-btn:hover {
    color: var(--green-700);
    background: var(--green-wash);
  }

  .simple-en-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink);
    white-space: pre-line;
    word-break: break-word;
  }

  .stream-caret {
    display: inline-block;
    width: 2px;
    height: 1em;
    margin-left: 2px;
    vertical-align: -0.15em;
    background: var(--green-700);
    animation: caret-blink 0.9s steps(2, start) infinite;
  }

  @keyframes caret-blink {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0;
    }
  }

  .simple-en-loading {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .simple-en-error-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .simple-en-error {
    margin: 0;
    flex: 1;
    min-width: 0;
  }

  .simple-en-retry-btn {
    flex-shrink: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-700);
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--green-wash);
    transition: background-color var(--duration-fast) ease;
  }

  .simple-en-retry-btn:hover {
    background: color-mix(in srgb, var(--green-500) 22%, var(--green-wash));
  }

  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .chips span {
    font-size: 11px;
    font-weight: 500;
    padding: 3px 9px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .sentence-box {
    padding: 8px 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 8px;
  }

  .section-label {
    display: block;
    font-size: 11px;
    color: var(--ink-3);
    margin-bottom: 3px;
  }

  .sentence-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .ai-section {
    padding-top: 2px;
  }

  .ai-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--green-700);
    background: var(--green-wash);
    transition: background-color var(--duration-fast) ease;
  }

  .ai-trigger:hover {
    background: color-mix(in srgb, var(--green-500) 22%, var(--green-wash));
  }

  .ai-loading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .ai-result {
    padding: 9px 11px;
    border-radius: 8px;
    background: var(--green-wash);
    border: 1px solid color-mix(in srgb, var(--green-700) 20%, transparent);
  }

  .ai-result-head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 3px;
  }

  .ai-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-800);
  }

  .ai-pos {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 12px;
    color: var(--ink-2);
  }

  .ai-meaning {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .ai-note {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .ai-setup-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ai-setup-text {
    margin: 0;
    min-width: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .ai-setup-btn {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 5px;
    background: var(--green-wash);
    color: var(--green-700);
    font-size: 12px;
    font-weight: 600;
  }

  .ai-setup-btn:hover {
    background: color-mix(in srgb, var(--green-500) 22%, var(--green-wash));
  }

  .card-save-row {
    margin-top: 12px;
    display: flex;
    align-items: stretch;
    flex-wrap: wrap;
    gap: 8px;
  }

  .card-coach-btn {
    flex: 1 1 100%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 34px;
    padding: 6px 12px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .card-coach-btn:hover {
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .card-coach-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .card-vocab-link {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 14px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--green-700) 35%, var(--rule));
    background: var(--card);
    color: var(--green-800);
    font-size: 13px;
    font-weight: 650;
    text-decoration: none;
    white-space: nowrap;
  }

  .card-vocab-link:hover {
    background: var(--green-wash);
  }

  .card-save-btn {
    margin-top: 0;
    flex: 1 1 auto;
    min-width: 0;
    flex-shrink: 0;
    padding: 10px 14px;
    border: 0;
    border-radius: 10px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 14px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.25);
    transition:
      transform var(--duration-fast) var(--ease-out-spring),
      background-color var(--duration-fast) ease;
  }

  .card-save-btn:hover:not(:disabled) {
    background: var(--btn-hover-bg);
  }

  .card-save-btn.is-saved {
    background: var(--brass-wash);
    color: var(--green-800);
    border: 1px solid var(--brass-soft);
    box-shadow: none;
  }

  .card-save-btn.is-saved:hover:not(:disabled) {
    background: var(--brass-soft);
    color: var(--green-800);
  }

  .card-save-btn.is-pulsing {
    transform: scale(1.03);
  }

  .inline-error {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--danger);
  }
</style>
