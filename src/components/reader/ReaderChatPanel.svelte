<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    answerFlags,
    chatMessageToFlashcard,
    getArticle,
    getMonthlyAiUsage,
    getOrCreateArticleChatSession,
    isMemoryEnabled,
    isProviderUsable,
    listAiProviders,
    listChatMessages,
    listInquiries,
    listMemories,
    onChatChanged,
    onInquiriesChanged,
    onMemoryChanged,
    onProvidersChanged,
    saveAnswerToNotes,
    sendChatMessageStream,
    setAnswerNotUnderstood,
    type AiProviderConfig,
    type ChatCitation,
    type ChatMessage,
    type ChatSession,
    type ChatSourceMode,
    type LongTermMemory,
    type ThinkingMode
  } from '../../lib';
  import AnswerActions from '../AnswerActions.svelte';
  import ChatWelcome, {
    quickGroupForArticle,
    type QuickGroup,
    type WelcomeSpec
  } from '../ChatWelcome.svelte';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import { loadThinkingMode, storeThinkingMode, thinkingModeMeta, THINKING_MODES } from '../thinkingModes';

  interface Props {
    articleId: string;
    spaceId?: string;
    currentPage?: number;
    onJumpToPage?: (page: number) => void;
    onJumpToBlock?: (blockIndex: number) => void;
    onClose?: () => void;
    onGoSettings?: (focus?: 'ai' | 'account') => void;
  }

  let {
    articleId,
    spaceId,
    currentPage,
    onJumpToPage,
    onJumpToBlock,
    onClose,
    onGoSettings
  }: Props = $props();

  let session = $state<ChatSession | null>(null);
  let messages = $state<ChatMessage[]>([]);
  let loadingSession = $state(true);

  // Welcome line: only shown in the UI (never stored or sent), built locally from the scene.
  interface WelcomeArticleMeta {
    title: string;
    group: QuickGroup;
  }
  let welcomeArticle = $state<WelcomeArticleMeta | null>(null);
  let welcomeArticleSeq = 0;
  let showWelcome = $state(false);
  let welcomeFrozen = $state<WelcomeSpec | null>(null);

  let sourceMode = $state<ChatSourceMode>('material_assisted');
  let thinkingMode = $state<ThinkingMode>(loadThinkingMode());
  let providers = $state<AiProviderConfig[]>([]);
  let selectedProviderId = $state('');
  let hasLegacyKey = $state(false);
  let budgetBlocked = $state(false);
  let budgetBlockedMsg = $state('');
  let confirmedMemoryCount = $state(0);
  // W4: the user's memory switch, and which memories each answer was given (shown as they are now).
  let memoryEnabled = $state(isMemoryEnabled());
  let memoryById = $state<Map<string, LongTermMemory>>(new Map());
  let usesMemories = $derived(messages.some((m) => m.memoryIds?.length));
  $effect(() => {
    if (!usesMemories) return;
    const loadMemories = async () => { memoryById = new Map((await listMemories()).map((m) => [m.id, m])); };
    void loadMemories();
    return onMemoryChanged(() => void loadMemories());
  });

  let inputText = $state('');
  let sending = $state(false);
  let pendingUserText = $state('');
  let streamingText = $state('');
  let errorBanner = $state('');
  let errorNeedsSettings = $state(false);

  let flashcardBusy = $state<Record<string, boolean>>({});
  let flashcardSaved = $state<Record<string, boolean>>({});
  let flashcardError = $state<Record<string, string>>({});
  // D2: answer actions (知识库 note + 标记为没懂). Loaded once per conversation.
  let answerFlagMap = $state<Record<string, { noteId?: string; notUnderstood: boolean }>>({});
  let inquiryMessageIds = $state<Set<string>>(new Set());
  let noteBusy = $state<Record<string, boolean>>({});
  let noteNotice = $state<Record<string, string>>({});
  let noteError = $state<Record<string, string>>({});
  let markBusy = $state<Record<string, boolean>>({});
  let markError = $state<Record<string, string>>({});
  let markHidden = $state<Record<string, boolean>>({});

  let listEl = $state<HTMLElement | null>(null);
  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let autoFollow = $state(true);
  let showJump = $state(false);
  let composing = $state(false);
  let compositionEndedAt = 0;

  let activeAbort: AbortController | null = null;
  let sessionLoadSeq = 0;

  let usableProviders = $derived(providers.filter((p) => isProviderUsable(p)));
  let hasUsableAi = $derived(usableProviders.length > 0 || hasLegacyKey);

  // Re-run only when the actual target changes; parent re-renders with the same ids must not reset the chat.
  let sessionKey = $derived(`${articleId}\u0000${spaceId ?? ''}`);
  let welcomeArticleKey = $derived(articleId);

  // Load the material's title/type for the welcome line alongside the session.
  $effect(() => {
    const targetId = welcomeArticleKey;
    const seq = ++welcomeArticleSeq;
    welcomeArticle = null;
    if (!targetId) return;
    void getArticle(targetId)
      .then((article) => {
        if (seq !== welcomeArticleSeq) return;
        welcomeArticle = article
          ? { title: article.title, group: quickGroupForArticle(article) }
          : null;
      })
      .catch(() => {
        if (seq === welcomeArticleSeq) welcomeArticle = null;
      });
  });

  let liveWelcome: WelcomeSpec | null = $derived.by(() => {
    if (!showWelcome) return null;
    if (sourceMode === 'chat') return { kind: 'free', materialGroup: 'free' };
    return {
      kind: 'reader',
      title: welcomeArticle?.title ?? '',
      page: currentPage,
      materialGroup: welcomeArticle?.group ?? 'textbook'
    };
  });
  let welcomeSpec: WelcomeSpec | null = $derived(welcomeFrozen ?? liveWelcome);

  // Chips in the composer bar: a long label, plus a short one for a narrow panel.
  let materialLabel = $derived(
    sourceMode === 'material_assisted'
      ? currentPage !== undefined ? `结合材料 · 第 ${currentPage} 页` : '结合材料'
      : '自由问答'
  );
  let materialShort = $derived(
    sourceMode === 'material_assisted' ? (currentPage !== undefined ? `p${currentPage}` : '材料') : '自由'
  );
  let selectedProvider = $derived(providers.find((p) => p.id === selectedProviderId));
  let providerShort = $derived(selectedProvider ? selectedProvider.label : '自动');
  let providerTitle = $derived(
    selectedProvider ? `${selectedProvider.label} · ${selectedProvider.model}` : '默认模型（自动选择已配置的服务商）'
  );

  function pickThinking(event: Event) {
    const mode = (event.currentTarget as HTMLSelectElement).value as ThinkingMode;
    storeThinkingMode(mode);
    thinkingMode = mode;
  }

  function goSettings(focus: 'ai' | 'account' = 'ai') {
    if (onGoSettings) {
      onGoSettings(focus);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = `#/settings?tab=${focus}`;
    }
  }

  function refreshProviders() {
    providers = listAiProviders();
    hasLegacyKey = aiConfigured();
    if (selectedProviderId && !providers.some((p) => p.id === selectedProviderId)) {
      selectedProviderId = '';
    }
    void refreshBudget();
  }

  async function refreshBudget() {
    try {
      const usage = await getMonthlyAiUsage();
      budgetBlocked = usage.blocked;
      if (usage.blocked) {
        budgetBlockedMsg =
          usage.dailyRatio >= 1 && (usage.config.dailyTokenLimit || usage.config.dailyCostLimitUsd)
            ? '今日 AI 用量已达你在设置中配置的预算上限'
            : '本月 AI 用量已达你在设置中配置的预算上限';
      } else {
        budgetBlockedMsg = '';
      }
    } catch {
      budgetBlocked = false;
      budgetBlockedMsg = '';
    }
  }

  async function refreshMemoryCount(targetSpaceId?: string) {
    if (!targetSpaceId) {
      confirmedMemoryCount = 0;
      return;
    }
    try {
      const [spaceMems, globalMems] = await Promise.all([
        listMemories(targetSpaceId, 'confirmed'),
        listMemories(null, 'confirmed')
      ]);
      confirmedMemoryCount = spaceMems.length + globalMems.length;
    } catch {
      confirmedMemoryCount = 0;
    }
  }

  async function refreshInquiriesAndFlags(rows: ChatMessage[]) {
    const ids = rows.filter((m) => m.role === 'assistant').map((m) => m.id);
    try {
      const [flags, inquiries] = await Promise.all([
        ids.length > 0 ? answerFlags(ids) : Promise.resolve({}),
        listInquiries()
      ]);
      answerFlagMap = { ...answerFlagMap, ...flags };
      inquiryMessageIds = new Set(
        inquiries.map((i) => i.messageId).filter((id): id is string => Boolean(id))
      );
    } catch {
      // Keep whatever we have on transient read errors.
    }
  }

  async function reloadMessages(sessionId: string) {
    try {
      const rows = await listChatMessages(sessionId);
      if (session?.id === sessionId) {
        messages = rows;
        void refreshInquiriesAndFlags(rows);
      }
    } catch {
      // Keep current view on transient read errors
    }
  }

  function scrollToBottom(instant = false) {
    if (!listEl) return;
    if (instant) {
      listEl.scrollTop = listEl.scrollHeight;
    } else {
      listEl.scrollTo({ top: listEl.scrollHeight, behavior: 'smooth' });
    }
  }

  function handleListScroll() {
    if (!listEl) return;
    const distanceToBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    const rawLineHeight = parseFloat(getComputedStyle(listEl).lineHeight);
    const lineHeight = Number.isFinite(rawLineHeight) && rawLineHeight > 0 ? rawLineHeight : 24;
    // Follow only while the viewport is within one line of the bottom.
    autoFollow = distanceToBottom <= lineHeight;
    // Show the jump button once the user has scrolled about three lines away.
    showJump = distanceToBottom > lineHeight * 3;
  }

  function handleListWheel(e: WheelEvent) {
    if (e.deltaY < 0) {
      // User-initiated scroll-up hands control back to the reader immediately.
      autoFollow = false;
    }
  }

  function handleCompositionStart() {
    composing = true;
  }

  function handleCompositionEnd() {
    composing = false;
    compositionEndedAt = Date.now();
  }

  function stopStreaming() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  }

  // Subscribe to provider, chat, and memory changes
  $effect(() => {
    refreshProviders();
    const unsubProviders = onProvidersChanged(() => refreshProviders());
    const unsubChat = onChatChanged(() => {
      const sid = untrack(() => session?.id);
      if (sid && !untrack(() => sending)) {
        void reloadMessages(sid);
      }
    });
    const unsubInquiries = onInquiriesChanged(() => {
      const rows = untrack(() => messages);
      void refreshInquiriesAndFlags(rows);
    });
    const unsubMemory = onMemoryChanged(() => {
      memoryEnabled = isMemoryEnabled();
      void refreshMemoryCount(spaceId);
    });
    return () => {
      unsubProviders();
      unsubChat();
      unsubInquiries();
      unsubMemory();
    };
  });

  // Load or switch session when articleId / spaceId changes
  $effect(() => {
    void sessionKey;
    const targetArticleId = untrack(() => articleId);
    const targetSpaceId = untrack(() => spaceId);
    const seq = ++sessionLoadSeq;

    untrack(() => {
      stopStreaming();
      sending = false;
      pendingUserText = '';
      streamingText = '';
      errorBanner = '';
      errorNeedsSettings = false;
      loadingSession = true;
      autoFollow = true;
      showJump = false;
      showWelcome = false;
      welcomeFrozen = null;
    });

    void refreshMemoryCount(targetSpaceId);

    void (async () => {
      try {
        const s = await getOrCreateArticleChatSession(targetArticleId, targetSpaceId);
        if (seq !== sessionLoadSeq) return;
        session = s;
        if (s.sourceMode === 'chat' || s.sourceMode === 'material_assisted') {
          sourceMode = s.sourceMode;
        }
        const rows = await listChatMessages(s.id);
        if (seq !== sessionLoadSeq) return;
        messages = rows;
        showWelcome = rows.length === 0;
        welcomeFrozen = null;
        loadingSession = false;
        answerFlagMap = {};
        markHidden = {};
        noteNotice = {};
        noteError = {};
        markError = {};
        void refreshInquiriesAndFlags(rows);
        await tick();
        scrollToBottom(true);
      } catch (err) {
        if (seq !== sessionLoadSeq) return;
        loadingSession = false;
        errorBanner = err instanceof Error ? err.message : '加载伴读会话失败';
      }
    })();

    return () => {
      stopStreaming();
    };
  });

  // Auto-follow streaming output when user hasn't scrolled up
  $effect(() => {
    const _len = streamingText.length;
    const _count = messages.length;
    const _sending = sending;
    if (!autoFollow || (_len === 0 && _count === 0 && !_sending)) return;
    void tick().then(() => {
      if (autoFollow) scrollToBottom(true);
    });
  });

  onDestroy(() => {
    stopStreaming();
  });

  function isBudgetError(err: unknown): boolean {
    if (err instanceof AiError && err.status === 429 && err.message.includes('预算')) return true;
    if (err instanceof Error && (err.message.includes('Token 用量') || err.message.includes('预算'))) {
      return true;
    }
    return false;
  }

  async function handleSend(customPrompt?: string) {
    const text = (customPrompt ?? inputText).trim();
    if (!text || sending) return;

    if (!hasUsableAi) {
      errorBanner = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可发起伴读对话。';
      errorNeedsSettings = true;
      return;
    }

    errorBanner = '';
    errorNeedsSettings = false;

    let activeSession = session;
    if (!activeSession) {
      try {
        activeSession = await getOrCreateArticleChatSession(articleId, spaceId);
        session = activeSession;
      } catch (err) {
        errorBanner = err instanceof Error ? err.message : '无法创建对话会话';
        return;
      }
    }

    // Once the user speaks, the opening line and its quick questions stay as they were.
    if (showWelcome && !welcomeFrozen && liveWelcome) {
      welcomeFrozen = liveWelcome;
    }

    if (!customPrompt) {
      inputText = '';
      if (inputEl) {
        inputEl.style.height = 'auto';
      }
    }

    const controller = new AbortController();
    activeAbort = controller;
    sending = true;
    pendingUserText = text;
    streamingText = '';
    autoFollow = true;
    await tick();
    scrollToBottom(true);

    try {
      await sendChatMessageStream({
        sessionId: activeSession.id,
        articleId,
        spaceId,
        content: text,
        sourceMode,
        currentPage,
        providerId: selectedProviderId || undefined,
        thinkingMode,
        context: { articleId, spaceId, page: currentPage },
        signal: controller.signal,
        onDelta: (_delta, full) => {
          streamingText = full;
        }
      });
      await reloadMessages(activeSession.id);
      await refreshBudget();
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') {
        await reloadMessages(activeSession.id);
      } else if (err instanceof AiError && err.code === 'no-key') {
        errorBanner = err.message;
        errorNeedsSettings = true;
      } else if (isBudgetError(err)) {
        errorBanner = err instanceof Error ? err.message : 'AI 预算已达上限';
        errorNeedsSettings = true;
        await refreshBudget();
      } else {
        errorBanner = err instanceof Error ? err.message : '发送失败，请稍后重试';
        errorNeedsSettings = err instanceof AiError && err.status === 401;
        await reloadMessages(activeSession.id);
      }
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
      sending = false;
      pendingUserText = '';
      streamingText = '';
      await tick();
      if (autoFollow) scrollToBottom(true);
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.shiftKey) return;
    // During IME composition Enter confirms candidates, never sends. Some browsers fire an
    // extra Enter right after compositionend, so ignore keys inside a short debounce window.
    if (e.isComposing || composing) return;
    if (Date.now() - compositionEndedAt < 400) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    void handleSend();
  }

  function handleTextareaInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(132, Math.max(40, inputEl.scrollHeight))}px`;
  }

  function handleCitationClick(citation: ChatCitation) {
    if (citation.page !== undefined && onJumpToPage) {
      onJumpToPage(citation.page);
      return;
    }
    if (citation.blockIndex !== undefined && onJumpToBlock) {
      onJumpToBlock(citation.blockIndex);
      return;
    }
    if (citation.page !== undefined && onJumpToBlock) {
      onJumpToBlock(Math.max(0, citation.page - 1));
    }
  }

  let answerHasInquiry = $derived.by(() => {
    const out: Record<string, boolean> = {};
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.role !== 'assistant') continue;
      let prev: ChatMessage | undefined;
      for (let j = i - 1; j >= 0; j--) {
        if (messages[j].role === 'user') {
          prev = messages[j];
          break;
        }
      }
      out[m.id] = Boolean(prev && inquiryMessageIds.has(prev.id) && !markHidden[m.id]);
    }
    return out;
  });

  async function handleSaveNote(messageId: string) {
    if (noteBusy[messageId]) return;
    noteBusy = { ...noteBusy, [messageId]: true };
    const errors = { ...noteError };
    delete errors[messageId];
    noteError = errors;
    try {
      const res = await saveAnswerToNotes(messageId);
      answerFlagMap = {
        ...answerFlagMap,
        [messageId]: { ...(answerFlagMap[messageId] ?? { notUnderstood: false }), noteId: res.note.id }
      };
      if (!res.created) {
        noteNotice = { ...noteNotice, [messageId]: '已经存过了' };
        setTimeout(() => {
          if (noteNotice[messageId] === '已经存过了') {
            const next = { ...noteNotice };
            delete next[messageId];
            noteNotice = next;
          }
        }, 2600);
      }
    } catch (err) {
      noteError = { ...noteError, [messageId]: err instanceof Error ? err.message : '存入知识库失败' };
    } finally {
      noteBusy = { ...noteBusy, [messageId]: false };
    }
  }

  async function handleToggleNotUnderstood(messageId: string) {
    if (markBusy[messageId]) return;
    const next = !(answerFlagMap[messageId]?.notUnderstood ?? false);
    markBusy = { ...markBusy, [messageId]: true };
    const errors = { ...markError };
    delete errors[messageId];
    markError = errors;
    try {
      const inquiry = await setAnswerNotUnderstood(messageId, next);
      if (!inquiry) {
        markHidden = { ...markHidden, [messageId]: true };
        return;
      }
      answerFlagMap = {
        ...answerFlagMap,
        [messageId]: { ...(answerFlagMap[messageId] ?? {}), notUnderstood: next }
      };
    } catch (err) {
      markError = { ...markError, [messageId]: err instanceof Error ? err.message : '标记失败' };
    } finally {
      markBusy = { ...markBusy, [messageId]: false };
    }
  }

  async function handleToFlashcard(messageId: string) {
    if (flashcardBusy[messageId] || flashcardSaved[messageId]) return;
    flashcardBusy = { ...flashcardBusy, [messageId]: true };
    const nextErrors = { ...flashcardError };
    delete nextErrors[messageId];
    flashcardError = nextErrors;
    try {
      await chatMessageToFlashcard(messageId, { spaceId });
      flashcardSaved = { ...flashcardSaved, [messageId]: true };
    } catch (err) {
      flashcardError = {
        ...flashcardError,
        [messageId]: err instanceof Error ? err.message : '加入复习队列失败'
      };
    } finally {
      flashcardBusy = { ...flashcardBusy, [messageId]: false };
    }
  }

  // Avoid duplicating the just-sent user message once IndexedDB has persisted it
  let showOptimisticUser = $derived.by(() => {
    if (!sending || !pendingUserText) return false;
    const last = messages[messages.length - 1];
    if (last && last.role === 'user' && last.content === pendingUserText) return false;
    return true;
  });
</script>

<section class="chat-panel" aria-label="边读边问 AI 助手">
  <header class="chat-head">
    <div class="chat-title-wrap">
      <span class="chat-title-icon" aria-hidden="true">
        <Icon name="sparkles" size={15} />
      </span>
      <h2 class="chat-title">边读边问</h2>
      {#if spaceId}
        <a
          class="memory-pill"
          class:has-items={memoryEnabled && confirmedMemoryCount > 0}
          href="#/footprints?tab=memory"
          title={!memoryEnabled
            ? '学习记忆已关闭，AI 不会读取任何记忆。点此管理'
            : confirmedMemoryCount > 0
              ? `已自动注入 ${confirmedMemoryCount} 条已确认的长期学习记忆。点此查看或修改`
              : '已关联当前课程，确认后的长期记忆将自动注入对话'}
        >
          <Icon name="brain" size={12} />
          <span>{!memoryEnabled ? '学习记忆已关闭' : confirmedMemoryCount > 0 ? `记忆已注入 (${confirmedMemoryCount})` : '课程记忆已就绪'}</span>
        </a>
      {/if}
    </div>
    {#if onClose}
      <button
        type="button"
        class="icon-btn"
        aria-label="收起边读边问"
        title="收起边读边问"
        onclick={onClose}
      >
        <Icon name="close" size={14} />
      </button>
    {/if}
  </header>

  {#if !hasUsableAi}
    <div class="notice-bar is-warn" role="status">
      <div class="notice-text">还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可边读边问。</div>
      <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {:else if budgetBlocked}
    <div class="notice-bar is-warn" role="status">
      <div class="notice-text">{budgetBlockedMsg || 'AI 用量已达到预算上限。'}</div>
      <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {/if}

  {#if errorBanner}
    <div class="notice-bar is-error" role="alert">
      <div class="notice-text">{errorBanner}</div>
      <div class="notice-actions">
        {#if errorNeedsSettings}
          <button type="button" class="notice-action" onclick={() => goSettings('ai')}>
            去设置
          </button>
        {/if}
        <button
          type="button"
          class="notice-dismiss"
          aria-label="关闭提示"
          onclick={() => (errorBanner = '')}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  {/if}

  <div class="messages-wrap">
    <div
      class="messages-list"
      bind:this={listEl}
      onscroll={handleListScroll}
      onwheel={handleListWheel}
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {#if loadingSession}
        <div class="empty-state">
          <p class="empty-desc">正在加载伴读会话…</p>
        </div>
      {:else}
        {#if welcomeSpec}
          <ChatWelcome
            spec={welcomeSpec}
            speaker="伴读助手"
            disabled={!hasUsableAi || budgetBlocked || sending}
            onAsk={(question) => void handleSend(question)}
          />
        {/if}
        {#each messages as msg (msg.id)}
          <article class="msg-item" class:is-user={msg.role === 'user'} class:is-assistant={msg.role === 'assistant'}>
            <div class="msg-meta">
              <span class="msg-role">{msg.role === 'user' ? '你' : '伴读助手'}</span>
              {#if msg.role === 'assistant' && msg.model}
                <span class="msg-model">{msg.model}</span>
              {/if}
              {#if msg.sourceMode === 'chat'}
                <span class="msg-mode-tag">自由问答</span>
              {/if}
            </div>

            {#if msg.role === 'user'}
              <div class="msg-bubble user-bubble">{msg.content}</div>
            {:else}
              <div class="msg-bubble assistant-bubble">
                <SafeMarkdown source={msg.content} compact={true} />

                {#if msg.citations && msg.citations.length > 0}
                  <div class="citations-box" aria-label="原文引用出处">
                    <span class="citations-label">引用出处</span>
                    <div class="citations-list">
                      {#each msg.citations as cite, cIdx (cIdx)}
                        <button
                          type="button"
                          class="citation-chip"
                          title={cite.excerpt.length > 160 ? cite.excerpt.slice(0, 160).trimEnd() + '…' : cite.excerpt}
                          onclick={() => handleCitationClick(cite)}
                        >
                          <span class="cite-num">[{cIdx + 1}]</span>
                          <span class="cite-loc">{cite.label}</span>
                        </button>
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if msg.memoryIds?.length}
                  <details class="mem-used">
                    <summary>参考了 {msg.memoryIds.length} 条学习记忆</summary>
                    <ul>
                      {#each msg.memoryIds as id (id)}
                        {@const m = memoryById.get(id)}
                        <li>
                          {#if m}
                            <a href={`#/footprints?tab=memory&memory=${encodeURIComponent(id)}`}>{m.content}</a>
                          {:else}
                            <span class="gone">这条记忆已删除</span>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                    <a class="mem-manage" href="#/footprints?tab=memory">管理学习记忆</a>
                  </details>
                {/if}

                <AnswerActions
                  noteId={answerFlagMap[msg.id]?.noteId}
                  notUnderstood={answerFlagMap[msg.id]?.notUnderstood ?? false}
                  canMark={answerHasInquiry[msg.id] ?? false}
                  flashcardSaved={Boolean(flashcardSaved[msg.id])}
                  flashcardBusy={Boolean(flashcardBusy[msg.id])}
                  flashcardError={flashcardError[msg.id] ?? ''}
                  noteBusy={Boolean(noteBusy[msg.id])}
                  noteNotice={noteNotice[msg.id] ?? ''}
                  noteError={noteError[msg.id] ?? ''}
                  markBusy={Boolean(markBusy[msg.id])}
                  markError={markError[msg.id] ?? ''}
                  onFlashcard={() => void handleToFlashcard(msg.id)}
                  onSaveNote={() => void handleSaveNote(msg.id)}
                  onToggleMark={() => void handleToggleNotUnderstood(msg.id)}
                />
              </div>
            {/if}
          </article>
        {/each}

        {#if showOptimisticUser}
          <article class="msg-item is-user">
            <div class="msg-meta">
              <span class="msg-role">你</span>
            </div>
            <div class="msg-bubble user-bubble">{pendingUserText}</div>
          </article>
        {/if}

        {#if sending}
          <article class="msg-item is-assistant is-streaming">
            <div class="msg-meta">
              <span class="msg-role">伴读助手</span>
              <span class="stream-badge">生成中…</span>
            </div>
            <div class="msg-bubble assistant-bubble">
              {#if streamingText}
                <SafeMarkdown source={streamingText} compact={true} />
                <span class="stream-caret" aria-hidden="true"></span>
              {:else}
                <div class="thinking-row">
                  <span class="thinking-dot"></span>
                  <span>{sourceMode === 'material_assisted' ? '正在检索原文并组织回答…' : '正在思考…'}</span>
                </div>
              {/if}
            </div>
          </article>
        {/if}
      {/if}
    </div>

    {#if showJump && (messages.length > 0 || sending)}
      <button
        type="button"
        class="jump-bottom-btn"
        onclick={() => {
          autoFollow = true;
          showJump = false;
          scrollToBottom(true);
        }}
      >
        <Icon name="chevron-down" size={13} />
        <span>回到底部</span>
      </button>
    {/if}
  </div>

  <footer class="chat-composer">
    <div class="composer-card">
    <label class="sr-only" for="reader-chat-input">输入你的问题</label>
    <textarea
      id="reader-chat-input"
      data-companion-input
      bind:this={inputEl}
      bind:value={inputText}
      class="composer-input"
      rows="1"
      placeholder={hasUsableAi
        ? `${thinkingModeMeta(thinkingMode).placeholder}（Enter 发送）`
        : '请先在设置中配好 AI…'}
      disabled={!hasUsableAi}
      onkeydown={handleKeyDown}
      oninput={handleTextareaInput}
      oncompositionstart={handleCompositionStart}
      oncompositionend={handleCompositionEnd}
    ></textarea>
    <div class="composer-bar">
      <button
        type="button"
        class="chip mat-chip"
        class:is-on={sourceMode === 'material_assisted'}
        aria-pressed={sourceMode === 'material_assisted'}
        disabled={sending}
        title={sourceMode === 'material_assisted'
          ? '结合当前材料回答（检索时优先参考当前阅读页），点一下切到自由问答'
          : '自由问答，不检索本文。点一下改为结合当前材料'}
        onclick={() => (sourceMode = sourceMode === 'material_assisted' ? 'chat' : 'material_assisted')}
      >
        <Icon name="note" size={13} />
        <span class="chip-long">{materialLabel}</span>
        <span class="chip-short" aria-hidden="true">{materialShort}</span>
      </button>

      <span class="chip chip-select" class:is-disabled={sending} title={`模型：${providerTitle}`}>
        <Icon name="sparkles" size={13} />
        <span class="chip-long" aria-hidden="true">{providerShort}</span>
        <Icon name="chevron-down" size={11} />
        <label class="sr-only" for="reader-chat-provider">选择 AI 服务商</label>
        <select id="reader-chat-provider" class="chip-native" bind:value={selectedProviderId} disabled={sending}>
          <option value="">默认模型（自动）</option>
          {#each providers as p (p.id)}
            <option value={p.id} disabled={!isProviderUsable(p)}>
              {p.label} · {p.model}{!p.enabled ? '（已停用）' : !isProviderUsable(p) ? '（未配置）' : ''}
            </option>
          {/each}
        </select>
      </span>

      <span class="chip chip-select" class:is-disabled={sending} title={`思考方式：${thinkingModeMeta(thinkingMode).label}——${thinkingModeMeta(thinkingMode).hint}`}>
        <Icon name="brain" size={13} />
        <span class="chip-long" aria-hidden="true">{thinkingModeMeta(thinkingMode).label}</span>
        <Icon name="chevron-down" size={11} />
        <label class="sr-only" for="reader-chat-thinking">思考方式</label>
        <select id="reader-chat-thinking" class="chip-native" value={thinkingMode} disabled={sending} onchange={pickThinking}>
          {#each THINKING_MODES as mode (mode.id)}
            <option value={mode.id}>{mode.label}</option>
          {/each}
        </select>
      </span>

      <span class="bar-spacer"></span>

      {#if sending}
        <button
          type="button"
          class="send-btn is-stop"
          aria-label="停止生成"
          title="停止生成"
          onclick={stopStreaming}
        >
          <Icon name="stop" size={13} />
        </button>
      {:else}
        <button
          type="button"
          class="send-btn"
          aria-label="发送"
          title="发送（Enter）"
          disabled={!hasUsableAi || budgetBlocked || !inputText.trim()}
          onclick={() => void handleSend()}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </button>
      {/if}
    </div>
    </div>
  </footer>
</section>

<style>
  .chat-panel {
    overflow: hidden;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    max-height: 100%;
    background: var(--card);
    color: var(--ink);
  }

  .chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--rule);
    flex-shrink: 0;
  }

  .chat-title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .chat-title-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .chat-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
    margin: 0;
    white-space: nowrap;
  }

  .memory-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 500;
    background: var(--paper-2);
    color: var(--ink-2);
    white-space: nowrap;
    text-decoration: none;
  }

  .memory-pill:hover {
    color: var(--ink);
  }

  .memory-pill.has-items {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mem-used { margin-top: 8px; font-size: 12px; color: var(--ink-3); }
  .mem-used summary { cursor: pointer; width: fit-content; }
  .mem-used summary:hover { color: var(--ink-2); }
  .mem-used ul { margin: 4px 0 2px; padding-left: 18px; }
  .mem-used li { margin: 2px 0; overflow-wrap: anywhere; }
  .mem-used a { color: var(--ink-2); }
  .mem-used a:hover { color: var(--green-700); }
  .mem-used .mem-manage { color: var(--green-700); }
  .gone { font-style: italic; }

  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--ink-3);
    flex-shrink: 0;
  }

  .icon-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .notice-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    font-size: 12px;
    line-height: 1.45;
    border-bottom: 1px solid var(--rule);
    flex-shrink: 0;
  }

  .notice-bar.is-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .notice-bar.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .notice-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .notice-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .notice-action {
    flex-shrink: 0;
    padding: 3px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 600;
    background: color-mix(in srgb, var(--card) 82%, transparent);
    border: 0;
    color: inherit;
  }

  .notice-action:hover {
    background: var(--card);
  }

  .notice-dismiss {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: inherit;
  }

  .messages-wrap {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .messages-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .empty-state {
    margin: auto 0;
    padding: 20px 10px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .empty-desc {
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.55;
    max-width: 28ch;
  }

  .msg-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .msg-item.is-user {
    align-items: flex-end;
  }

  .msg-item.is-assistant {
    align-items: flex-start;
  }

  .msg-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 2px;
    font-size: 11px;
    color: var(--ink-3);
  }

  .msg-role {
    font-weight: 600;
  }

  .msg-model {
    font-family: var(--font-mono);
    font-size: 10.5px;
    opacity: 0.85;
  }

  .msg-mode-tag {
    padding: 0 5px;
    border-radius: 4px;
    background: var(--paper-2);
    font-size: 10px;
  }

  .stream-badge {
    color: var(--green-700);
    font-weight: 600;
  }

  .msg-bubble {
    max-width: 100%;
    border-radius: 12px;
    padding: 9px 12px;
    word-break: break-word;
  }

  .user-bubble {
    max-width: 90%;
    background: var(--green-wash);
    border: 0;
    color: var(--ink);
    font-size: 13.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    border-bottom-right-radius: 4px;
  }

  .assistant-bubble {
    width: 100%;
    background: var(--paper-2);
    border: 0;
    border-bottom-left-radius: 4px;
  }

  .citations-box {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .citations-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .citations-list {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .citation-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 99px;
    border: 0;
    background: var(--card);
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 500;
    transition: background-color var(--duration-fast) ease;
  }

  .citation-chip:hover {
    background: var(--green-wash);
  }

  .cite-num {
    font-weight: 700;
    color: var(--brass-ink);
  }

  .thinking-row {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .thinking-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--green-700);
    animation: chat-pulse 1.1s ease-in-out infinite;
  }

  .stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    margin-left: 3px;
    vertical-align: text-bottom;
    border-radius: 2px;
    background: var(--green-700);
    animation: chat-pulse 0.8s ease-in-out infinite;
  }

  @keyframes chat-pulse {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 1;
    }
  }

  .jump-bottom-btn {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 11px;
    border-radius: 99px;
    border: 0;
    background: var(--card);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 600;
    box-shadow: 0 8px 20px -8px color-mix(in srgb, var(--ink) 40%, transparent);
  }

  .jump-bottom-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .chat-composer {
    flex: 0 0 auto;
    padding: 8px 10px 10px;
    border-top: 1px solid var(--rule);
    background: var(--card);
    container-type: inline-size;
  }

  .composer-card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--rule-strong, var(--rule));
    border-radius: 14px;
    background: var(--paper-2);
    transition: border-color var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
  }

  .composer-card:focus-within {
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 14%, transparent);
    background: var(--card);
  }

  .composer-input {
    display: block;
    width: 100%;
    min-height: 40px;
    max-height: 132px;
    resize: none;
    padding: 10px 12px 4px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-size: 13px;
    line-height: 1.45;
  }

  .composer-input:focus {
    outline: none;
  }

  .composer-input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .composer-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 6px 7px;
    min-width: 0;
  }

  .bar-spacer {
    flex: 1 1 auto;
  }

  .chip {
    position: relative;
    flex: 0 0 auto;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 26px;
    padding: 0 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .chip:hover:not(:disabled):not(.is-disabled) {
    border-color: var(--rule-strong, var(--rule));
    color: var(--ink);
  }

  .chip:focus-within,
  .chip:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .chip:disabled,
  .chip.is-disabled {
    opacity: 0.6;
    cursor: default;
  }

  .chip.is-on {
    background: var(--primary-wash, var(--green-wash));
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-700);
  }

  /* Only the material chip gives way when space runs short; model and thinking chips keep their names. */
  .mat-chip {
    flex-shrink: 1;
  }

  .chip-long {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .chip-short {
    display: none;
  }

  /* The real <select> lies invisibly over the chip, so the chip shows a short name and the menu stays native. */
  .chip-native {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    font-size: 13px;
  }

  .chip-native:disabled {
    cursor: default;
  }

  .send-btn {
    flex-shrink: 0;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--btn-bg);
    color: var(--btn-fg);
    display: inline-grid;
    place-items: center;
    transition: background-color var(--duration-fast) ease, opacity var(--duration-fast) ease;
  }

  .send-btn:hover:not(:disabled) {
    background: var(--btn-hover-bg);
  }

  .send-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .send-btn.is-stop {
    background: var(--danger);
    color: #ffffff;
  }

  .send-btn.is-stop:hover {
    opacity: 0.9;
  }

  /* A narrow panel keeps one row: chips drop to icons (the page shrinks to "p3"). */
  @container (max-width: 330px) {
    .mat-chip .chip-long {
      display: none;
    }
    .mat-chip .chip-short {
      display: inline;
    }
    .chip-select .chip-long,
    .chip-select :global(svg:nth-of-type(2)) {
      display: none;
    }
    .chip {
      padding: 0 7px;
    }
  }
</style>
