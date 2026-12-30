<script lang="ts">
  /**
   * Ice 伴学抽屉内容（承袭桌面旧皮肤 Ice 管家书房对话体验）：
   * - 复用工作空间真实 Ice 形象（基础 / 书院阅读 / 英语听说按场景切换），搭配温润文楷语态（--m-font-talk）；
   * - 用户气泡采用柔和天光浅蓝底 #e6f0fe + 深墨字，Ice 回复静谧落于纯白纸面，清爽无气泡堆砌感；
   * - 完整保留流式回复、工具回执、快捷提问、上下文引用与 streamHaptics 触觉编排。
   */
  import { onDestroy, onMount } from 'svelte';
  import Icon from '../../../components/Icon.svelte';
  import { androidBridge, type HapticPattern, type IceOrbMood, type IceOrbScene } from '../../bridge';
  import { createStreamHapticController } from './streamHaptics';
  import MobileIceMarkdown from './MobileIceMarkdown.svelte';
  import {
    createMobileIceRuntime,
    type MobileIceActivity,
    type MobileIceMessage,
    type MobileIceRuntime
  } from './mobileIceRuntime';
  import {
    clearLastMobileChatSessionId,
    deleteMobileChatSession,
    formatMobileHistoryTime,
    loadMobileChatHistory,
    loadMobileChatSession,
    mobileHistoryClientLabel,
    readLastMobileChatSessionId,
    writeLastMobileChatSessionId,
    type MobileChatHistorySection
  } from './mobileChatHistory';
  import type { ChatSession } from '../../../lib';

  interface ContextRef {
    label: string;
    detail?: string;
  }

  type DrawerView = 'chat' | 'history';

  type IceChatMessage = MobileIceMessage;

  interface Props {
    scene?: IceOrbScene;
    contextRef?: ContextRef | null;
    /** 用户当前正在做什么（例如正在阅读某篇资料），展示在对话顶部并随请求同步到电脑端。 */
    activity?: MobileIceActivity | null;
    quickPrompts?: string[];
    messages?: IceChatMessage[];
    thinking?: boolean;
    busy?: boolean;
    placeholder?: string;
    autoSendContext?: boolean;
    /** Fill the parent rail height instead of the bottom-sheet's capped scroll area. */
    fill?: boolean;
    onSend?: (text: string) => void;
    onQuickPrompt?: (text: string) => void;
    onDismissContext?: () => void;
    onMoodChange?: (mood: IceOrbMood) => void;
    onOpenSettings?: () => void;
  }

  const DEFAULT_QUICK_PROMPTS = [
    '帮我梳理这节的核心考点',
    '用一句话解释没懂的地方',
    '给我出 3 道自测题'
  ];
  const READING_QUICK_PROMPTS = [
    '概括这篇资料的核心内容',
    '解释我没懂的地方',
    '帮我整理重点与考点'
  ];

  let {
    scene = 'base',
    contextRef = null,
    activity = null,
    quickPrompts,
    messages,
    thinking = false,
    busy = false,
    placeholder = '问 Ice：这一步为什么这样定义？',
    autoSendContext = true,
    fill = false,
    onSend,
    onQuickPrompt,
    onDismissContext,
    onMoodChange,
    onOpenSettings
  }: Props = $props();

  const effectiveQuickPrompts = $derived(
    quickPrompts ?? (activity?.kind === 'reading' ? READING_QUICK_PROMPTS : DEFAULT_QUICK_PROMPTS)
  );

  let localMessages = $state<IceChatMessage[]>([]);
  let draft = $state('');
  let listEl = $state<HTMLDivElement | null>(null);
  let pinnedToBottom = true;
  let avatarFailed = $state(false);
  let seq = 0;

  let runtime = $state<MobileIceRuntime | null>(null);
  let activeRuntime: MobileIceRuntime | null = null;
  let runtimeMessages = $state<IceChatMessage[]>([]);
  let runtimeThinking = $state(false);
  let runtimeBusy = $state(false);
  let runtimeSessionId = $state<string | null>(null);
  let autoSentPrompt = '';

  let view = $state<DrawerView>('chat');
  let historySections = $state<MobileChatHistorySection[]>([]);
  let historyLoading = $state(false);
  let historyLoaded = $state(false);
  let historyError = $state('');
  let openingSessionId = $state<string | null>(null);
  let pendingDeleteId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let disposed = false;
  let interacted = false;
  let restoring = false;

  const avatarSrc = $derived(
    scene === 'reading'
      ? './ice/academy.webp'
      : scene === 'english'
        ? './ice/listen.webp'
        : './ice/ice-avatar.png'
  );

  $effect(() => {
    void avatarSrc;
    avatarFailed = false;
  });

  const usesRuntime = $derived(messages === undefined && !onSend && !onQuickPrompt);
  const displayedMessages = $derived(usesRuntime ? runtimeMessages : (messages ?? localMessages));
  const effectiveBusy = $derived(usesRuntime ? runtimeBusy : busy);

  const lastStreaming = $derived.by(() => {
    for (let i = displayedMessages.length - 1; i >= 0; i -= 1) {
      const item = displayedMessages[i];
      if (item.role === 'assistant') return Boolean(item.streaming);
    }
    return false;
  });

  const showThinking = $derived((usesRuntime ? runtimeThinking : thinking) && !lastStreaming);
  const isEmptyHistorySession = $derived(
    usesRuntime && Boolean(runtimeSessionId) && displayedMessages.length === 0 && !showThinking
  );
  const canSend = $derived(draft.trim().length > 0 && !effectiveBusy);

  const controller = createStreamHapticController((mood) => {
    onMoodChange?.(mood);
  });

  $effect(() => {
    if (!messages) return;
    localMessages = messages;
  });

  function findLastAssistant(list: IceChatMessage[]): IceChatMessage | null {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].role === 'assistant') return list[i];
    }
    return null;
  }

  let trackedAssistantId: string | null = null;
  let trackedLength = 0;
  let trackedStreaming = false;
  let trackedErrorId: string | null = null;
  let wasThinking = false;
  let streamTrackingReady = false;

  $effect(() => {
    if (usesRuntime) return;
    const last = findLastAssistant(displayedMessages);
    if (!streamTrackingReady) {
      streamTrackingReady = true;
      trackedAssistantId = last?.id ?? null;
      trackedLength = last?.content.length ?? 0;
      trackedStreaming = Boolean(last?.streaming);
      trackedErrorId = last?.error ? last.id : null;
      wasThinking = Boolean(thinking);
      return;
    }
    if (thinking) {
      if (!wasThinking) controller.onStart();
      wasThinking = true;
    } else {
      wasThinking = false;
    }
    if (!last) return;
    if (last.error) {
      if (trackedErrorId !== last.id) {
        trackedErrorId = last.id;
        controller.onError();
      }
      return;
    }
    if (trackedAssistantId !== last.id) {
      trackedAssistantId = last.id;
      trackedLength = 0;
      trackedStreaming = Boolean(last.streaming);
    }
    if (last.content.length > trackedLength) {
      controller.onToken(last.content.slice(trackedLength));
      trackedLength = last.content.length;
    }
    if (trackedStreaming && !last.streaming) {
      trackedStreaming = false;
      controller.onDone();
    }
  });

  $effect(() => {
    const count = displayedMessages.length;
    const tail = displayedMessages[count - 1]?.content.length ?? 0;
    void count;
    void tail;
    void thinking;
    if (!listEl) return;
    pinnedToBottom = true;
    listEl.scrollTop = listEl.scrollHeight;
  });

  function handleChatListScroll() {
    if (!listEl) return;
    pinnedToBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight <= 24;
  }

  $effect(() => {
    const el = listEl;
    if (!el || typeof ResizeObserver === 'undefined') return;
    pinnedToBottom = true;
    const observer = new ResizeObserver(() => {
      if (pinnedToBottom) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  });

  function sendRuntimeMessage(text: string, isVoicePrompt = false) {
    interacted = true;
    if (view === 'history') {
      view = 'chat';
      pendingDeleteId = null;
    }
    if (!runtime) {
      appendLocalUserMessage(text);
      return;
    }
    const context =
      !isVoicePrompt && contextRef && contextRef.label !== '语音提问'
        ? { contextLabel: contextRef.label, contextDetail: contextRef.detail }
        : undefined;
    const activityPayload = activity
      ? {
          kind: activity.kind,
          label: activity.label,
          ...(activity.articleId ? { articleId: activity.articleId } : {}),
          ...(activity.articleTitle ? { articleTitle: activity.articleTitle } : {}),
          ...(activity.excerpt ? { excerpt: activity.excerpt } : {})
        }
      : undefined;
    void runtime.send(text, {
      ...(context ?? {}),
      ...(activityPayload ? { activity: activityPayload } : {})
    });
  }

  async function restoreLastSession(rt: MobileIceRuntime) {
    const sessionId = readLastMobileChatSessionId();
    if (!sessionId || restoring) return;
    restoring = true;
    try {
      const loaded = await loadMobileChatSession(sessionId);
      if (disposed || activeRuntime !== rt) return;
      if (!loaded) {
        clearLastMobileChatSessionId();
        return;
      }
      if (interacted) return;
      const state = rt.getState();
      if (state.messages.length > 0 || state.busy || state.thinking) return;
      if (rt.openSession(loaded.session.id, loaded.messages)) {
        runtimeSessionId = loaded.session.id;
      }
    } catch {
      // Restore is best effort; a failed restore keeps the fresh conversation.
    } finally {
      restoring = false;
    }
  }

  async function loadHistory() {
    historyLoading = true;
    historyError = '';
    try {
      const snapshot = await loadMobileChatHistory();
      if (disposed) return;
      historySections = snapshot.sections;
      historyLoaded = true;
    } catch {
      if (!disposed) historyError = '读取历史会话失败，请稍后重试';
    } finally {
      if (!disposed) historyLoading = false;
    }
  }

  function openHistory() {
    if (effectiveBusy) return;
    interacted = true;
    pendingDeleteId = null;
    view = 'history';
    androidBridge.haptic('tap');
    void loadHistory();
  }

  function backToChat() {
    androidBridge.haptic('selection');
    view = 'chat';
    pendingDeleteId = null;
  }

  async function openHistorySession(session: ChatSession) {
    if (!runtime || effectiveBusy || openingSessionId) return;
    androidBridge.haptic('selection');
    openingSessionId = session.id;
    historyError = '';
    try {
      const loaded = await loadMobileChatSession(session.id);
      if (disposed || !runtime) return;
      if (!loaded) {
        historyError = '找不到这个会话，可能已在电脑端删除';
        await loadHistory();
        return;
      }
      if (!runtime.openSession(loaded.session.id, loaded.messages)) return;
      writeLastMobileChatSessionId(loaded.session.id);
      interacted = true;
      pendingDeleteId = null;
      view = 'chat';
    } catch {
      if (!disposed) historyError = '打开会话失败，请稍后重试';
    } finally {
      if (!disposed) openingSessionId = null;
    }
  }

  function handleNewChat() {
    if (!runtime || effectiveBusy) return;
    if (!runtime.startNewSession()) return;
    clearLastMobileChatSessionId();
    interacted = true;
    pendingDeleteId = null;
    view = 'chat';
    draft = '';
    androidBridge.haptic('tap');
  }

  function requestDeleteSession(sessionId: string) {
    if (effectiveBusy || deletingId) return;
    androidBridge.haptic('selection');
    pendingDeleteId = sessionId;
  }

  function cancelDeleteSession() {
    androidBridge.haptic('selection');
    pendingDeleteId = null;
  }

  async function confirmDeleteSession(sessionId: string) {
    if (deletingId) return;
    deletingId = sessionId;
    pendingDeleteId = null;
    historyError = '';
    try {
      const removed = await deleteMobileChatSession(sessionId);
      if (!removed) {
        if (!disposed) historyError = '删除失败，请稍后重试';
        return;
      }
      if (runtime?.getState().sessionId === sessionId) {
        runtime.startNewSession();
        clearLastMobileChatSessionId();
      } else if (readLastMobileChatSessionId() === sessionId) {
        clearLastMobileChatSessionId();
      }
      await loadHistory();
    } catch {
      if (!disposed) historyError = '删除失败，请稍后重试';
    } finally {
      if (!disposed) deletingId = null;
    }
  }

  onMount(() => {
    if (!usesRuntime) return;
    const rt = createMobileIceRuntime({
      onStateChange: (state) => {
        runtimeMessages = state.messages;
        runtimeThinking = state.thinking;
        runtimeBusy = state.busy;
        runtimeSessionId = state.sessionId;
        if (state.sessionId) writeLastMobileChatSessionId(state.sessionId);
      },
      onMoodChange: (mood) => onMoodChange?.(mood)
    });
    runtime = rt;
    activeRuntime = rt;
    const initial = rt.getState();
    runtimeMessages = initial.messages;
    runtimeThinking = initial.thinking;
    runtimeBusy = initial.busy;
    runtimeSessionId = initial.sessionId;

    if (autoSendContext) {
      const prompt = contextRef?.detail?.trim() ?? '';
      if (prompt) {
        autoSentPrompt = prompt;
        interacted = true;
        clearLastMobileChatSessionId();
        androidBridge.haptic('tap');
        sendRuntimeMessage(prompt, true);
        return;
      }
    }
    void restoreLastSession(rt);
  });

  $effect(() => {
    if (!autoSendContext || usesRuntime) return;
    const prompt = contextRef?.detail?.trim() ?? '';
    if (!prompt || autoSentPrompt === prompt) return;
    autoSentPrompt = prompt;
    if (!effectiveBusy) emitSend(prompt, 'tap');
  });

  $effect(() => {
    if (!autoSendContext || !usesRuntime) return;
    const prompt = contextRef?.detail?.trim() ?? '';
    if (!prompt || autoSentPrompt === prompt || !runtime) return;
    autoSentPrompt = prompt;
    androidBridge.haptic('tap');
    sendRuntimeMessage(prompt, true);
  });

  onDestroy(() => {
    disposed = true;
    activeRuntime = null;
    controller.dispose();
    runtime?.dispose();
    runtime = null;
  });

  function appendLocalUserMessage(text: string) {
    if (messages) return;
    seq += 1;
    localMessages = [
      ...localMessages,
      { id: `local_user_${Date.now()}_${seq}`, role: 'user', content: text }
    ];
  }

  function emitSend(text: string, pattern: HapticPattern) {
    if (!text || effectiveBusy) return;
    interacted = true;
    androidBridge.haptic(pattern);
    if (usesRuntime) {
      sendRuntimeMessage(text);
      return;
    }
    appendLocalUserMessage(text);
    onSend?.(text);
  }

  function handleQuickPrompt(prompt: string) {
    if (effectiveBusy) return;
    interacted = true;
    androidBridge.haptic('selection');
    if (usesRuntime) {
      sendRuntimeMessage(prompt);
      return;
    }
    appendLocalUserMessage(prompt);
    if (onQuickPrompt) onQuickPrompt(prompt);
    else onSend?.(prompt);
  }

  function handleSubmit() {
    const text = draft.trim();
    if (!text || effectiveBusy) return;
    draft = '';
    emitSend(text, 'tap');
  }

  function handleOpenSettings() {
    androidBridge.haptic('tap');
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = '#/settings';
    }
  }

  function handleComposerKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  }

  function handleDismissContext() {
    androidBridge.haptic('selection');
    onDismissContext?.();
  }
</script>

<div class="ice-drawer" class:is-fill={fill}>
  {#if usesRuntime}
    <div class="ice-toolbar" data-ice-view={view}>
      {#if view === 'history'}
        <button
          type="button"
          class="ice-tool-btn m-pressable"
          data-action="ice-history-back"
          onclick={backToChat}
        >
          <Icon name="back" size={15} />
          返回对话
        </button>
        <span class="ice-toolbar-title">历史会话</span>
        <button
          type="button"
          class="ice-tool-btn m-pressable"
          data-action="ice-history-refresh"
          disabled={historyLoading}
          onclick={() => void loadHistory()}
        >
          刷新
        </button>
      {:else}
        <button
          type="button"
          class="ice-tool-btn m-pressable"
          data-action="ice-history"
          disabled={effectiveBusy}
          onclick={openHistory}
        >
          <Icon name="clock" size={15} />
          历史会话
        </button>
        <button
          type="button"
          class="ice-tool-btn m-pressable"
          data-action="ice-new-chat"
          disabled={effectiveBusy}
          onclick={handleNewChat}
        >
          <Icon name="plus" size={15} />
          新对话
        </button>
      {/if}
    </div>
  {/if}

  {#if usesRuntime && view === 'history'}
    <div class="ice-history" data-ice-history-panel="true">
      {#if historyLoading && !historyLoaded}
        <div class="ice-history-state">正在读取历史会话…</div>
      {:else if historyError && historySections.length === 0}
        <div class="ice-history-state" data-history-error="true">{historyError}</div>
        <button
          type="button"
          class="ice-tool-btn m-pressable"
          data-action="ice-history-retry"
          onclick={() => void loadHistory()}
        >
          重试
        </button>
      {:else if historySections.length === 0}
        <div class="ice-history-empty">
          <div class="ice-history-empty-title">还没有历史会话</div>
          <div class="ice-history-empty-sub">在手机或电脑端问过 Ice 的对话会出现在这里。</div>
        </div>
      {:else}
        {#if historyError}
          <div class="ice-history-error" data-history-error="true">{historyError}</div>
        {/if}
        {#each historySections as section (section.key)}
          <section class="ice-history-group" data-history-group={section.key}>
            <h3 class="ice-history-group-title">
              {section.label}
              <span class="ice-history-count">{section.sessions.length}</span>
            </h3>
            {#each section.sessions as session (session.id)}
              <div
                class="ice-history-row"
                class:is-active={session.id === runtimeSessionId}
                data-history-row={session.id}
              >
                <button
                  type="button"
                  class="ice-history-open m-pressable"
                  data-history-session={session.id}
                  disabled={effectiveBusy || Boolean(openingSessionId)}
                  onclick={() => void openHistorySession(session)}
                >
                  <span class="ice-history-session-title">{session.title || '未命名会话'}</span>
                  <span class="ice-history-session-meta">
                    {mobileHistoryClientLabel(session.client)} · {formatMobileHistoryTime(session.updatedAt)}
                  </span>
                </button>
                {#if pendingDeleteId === session.id}
                  <span class="ice-history-confirm">
                    <button
                      type="button"
                      class="ice-history-danger m-pressable"
                      data-history-confirm-delete={session.id}
                      disabled={deletingId === session.id}
                      onclick={() => void confirmDeleteSession(session.id)}
                    >
                      删除
                    </button>
                    <button
                      type="button"
                      class="ice-history-cancel m-pressable"
                      data-history-cancel-delete={session.id}
                      onclick={cancelDeleteSession}
                    >
                      取消
                    </button>
                  </span>
                {:else}
                  <button
                    type="button"
                    class="ice-history-delete m-pressable"
                    aria-label={`删除会话 ${session.title || ''}`}
                    data-history-delete={session.id}
                    disabled={effectiveBusy || deletingId !== null}
                    onclick={() => requestDeleteSession(session.id)}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                {/if}
              </div>
            {/each}
          </section>
        {/each}
      {/if}
    </div>
  {:else}
  {#if activity?.label || contextRef}
    <div class="ice-context-bar">
      {#if activity?.label}
        <div class="context-card" data-ice-activity="true">
          <span class="context-mark" aria-hidden="true"><Icon name="library" size={14} /></span>
          <div class="context-body">
            <div class="context-label">{activity.label}</div>
          </div>
        </div>
      {/if}

      {#if contextRef}
        <div class="context-card">
          <span class="context-mark" aria-hidden="true"><Icon name="sparkles" size={14} /></span>
          <div class="context-body">
            <div class="context-label">{contextRef.label}</div>
            {#if contextRef.detail && !autoSendContext}
              <div class="context-detail">{contextRef.detail}</div>
            {/if}
          </div>
          <button
            type="button"
            class="context-dismiss m-pressable"
            aria-label="移除当前上下文引用"
            onclick={handleDismissContext}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      {/if}
    </div>
  {/if}

  <div class="ice-chat-list" bind:this={listEl} onscroll={handleChatListScroll}>
    {#if displayedMessages.length === 0 && !showThinking}
      <div class="ice-empty" data-empty-history-session={isEmptyHistorySession ? 'true' : 'false'}>
        <div class="ice-empty-portrait" aria-hidden="true">
          {#if !avatarFailed}
            <img src={avatarSrc} alt="" draggable="false" onerror={() => (avatarFailed = true)} />
          {:else}
            <Icon name="sparkles" size={22} />
          {/if}
        </div>
        {#if isEmptyHistorySession}
          <div class="ice-empty-title">这个会话还没有消息</div>
          <div class="ice-empty-sub">可能是在电脑端创建后还没开始对话。直接发送消息即可继续，或点上方「新对话」开始新的对话。</div>
        {:else}
          <div class="ice-empty-title">在书房里随时问 Ice</div>
          <div class="ice-empty-sub">卡住的推导、英语长难句或今天的复习节奏，直接说就行。</div>
        {/if}
      </div>
    {/if}

    {#each displayedMessages as message (message.id)}
      <div class="chat-row" class:is-user={message.role === 'user'} class:is-assistant={message.role !== 'user'}>
        {#if message.role !== 'user'}
          <div class="assistant-avatar" aria-hidden="true">
            {#if !avatarFailed}
              <img src={avatarSrc} alt="" draggable="false" onerror={() => (avatarFailed = true)} />
            {:else}
              <span>Ice</span>
            {/if}
          </div>
        {/if}
        <div class="bubble" class:is-error={message.error} class:is-streaming={message.streaming}>
          {#if message.content}
            {#if message.role !== 'user' && !message.error && !message.needsSetup}
              <div class="bubble-markdown">
                <MobileIceMarkdown source={message.content} streaming={Boolean(message.streaming)} />
              </div>
            {:else}
              <div class="bubble-text">{message.content}</div>
            {/if}
          {:else if message.streaming}
            <div class="bubble-text is-shimmer">正在组织语言…</div>
          {/if}
          {#if message.toolNote}
            <div class="tool-note">
              <span class="tool-dot" aria-hidden="true"></span>
              {message.toolNote}
            </div>
          {/if}
          {#if message.needsSetup}
            <div class="setup-wrap">
              <button
                type="button"
                class="quick-pill m-pressable"
                data-action="open-ai-settings"
                onclick={handleOpenSettings}
              >
                前往设置
              </button>
            </div>
          {/if}
        </div>
      </div>
    {/each}

    {#if showThinking}
      <div class="chat-row is-assistant">
        <div class="assistant-avatar is-thinking" aria-hidden="true">
          {#if !avatarFailed}
            <img src={avatarSrc} alt="" draggable="false" onerror={() => (avatarFailed = true)} />
          {:else}
            <span>Ice</span>
          {/if}
        </div>
        <div class="bubble">
          <div class="bubble-text is-shimmer">Ice 正在思考…</div>
        </div>
      </div>
    {/if}
  </div>

  {#if effectiveQuickPrompts.length > 0 && displayedMessages.length === 0 && !showThinking}
    <div class="quick-prompts" role="group" aria-label="快捷提问">
      {#each effectiveQuickPrompts as prompt}
        <button
          type="button"
          class="quick-pill m-pressable"
          disabled={effectiveBusy}
          onclick={() => handleQuickPrompt(prompt)}
        >
          {prompt}
        </button>
      {/each}
    </div>
  {/if}

  <div class="ice-composer">
    <textarea
      class="composer-input"
      rows="1"
      bind:value={draft}
      {placeholder}
      aria-label="输入想问 Ice 的内容"
      enterkeyhint="send"
      onkeydown={handleComposerKeydown}
    ></textarea>
    <button
      type="button"
      class="composer-send m-pressable"
      class:is-ready={canSend}
      disabled={!canSend}
      aria-label="发送消息"
      onclick={handleSubmit}
    >
      ↑
    </button>
  </div>
  {/if}
</div>

<style>
  .ice-drawer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 100%;
  }

  .ice-drawer.is-fill {
    height: 100%;
    min-height: 0;
  }

  .ice-drawer.is-fill .ice-chat-list {
    flex: 1;
    min-height: 0;
    max-height: none;
  }

  .ice-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .ice-context-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
  }

  .ice-toolbar-title {
    flex: 1;
    text-align: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
  }

  .ice-tool-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.2;
    cursor: pointer;
    flex-shrink: 0;
  }

  .ice-tool-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .ice-history {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-height: 130px;
    max-height: 52dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 8px 0;
  }

  .ice-drawer.is-fill .ice-history {
    flex: 1;
    min-height: 0;
    max-height: none;
  }

  .ice-history-state {
    padding: 16px;
    text-align: center;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }

  .ice-history-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px;
    text-align: center;
  }

  .ice-history-empty-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .ice-history-empty-sub {
    max-width: 30ch;
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .ice-history-error {
    padding: 8px 16px;
    border-radius: var(--m-radius-sm);
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-size: var(--m-type-meta);
  }

  .ice-history-group {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ice-history-group-title {
    margin: 0 0 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .ice-history-count {
    font-weight: 500;
    color: var(--m-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ice-history-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    border-bottom: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-sm);
  }

  .ice-history-row:last-child {
    border-bottom: none;
  }

  .ice-history-row.is-active {
    background: color-mix(in srgb, var(--m-accent-wash) 55%, transparent);
  }

  .ice-history-open {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    border: none;
    background: transparent;
    color: var(--m-ink);
    text-align: left;
    cursor: pointer;
  }

  .ice-history-open:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .ice-history-session-title {
    width: 100%;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ice-history-session-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ice-history-delete {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--m-ink-3);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .ice-history-delete:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .ice-history-confirm {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .ice-history-danger,
  .ice-history-cancel {
    min-height: 36px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .ice-history-danger {
    border-color: transparent;
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .ice-history-cancel {
    color: var(--m-ink-2);
  }

  .context-card {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    border: var(--m-hairline) solid var(--m-rule);
  }

  .context-mark {
    color: var(--m-accent);
    display: inline-flex;
    flex-shrink: 0;
  }

  .context-body {
    min-width: 0;
    flex: 1;
  }

  .context-label {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .context-detail {
    margin-top: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .context-dismiss {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 50%;
    background: var(--m-surface);
    color: var(--m-ink-2);
    cursor: pointer;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .ice-chat-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-height: 130px;
    max-height: 56dvh;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 8px 0;
  }

  .ice-empty {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 16px;
    color: var(--m-ink-3);
  }

  .ice-empty-portrait {
    width: 54px;
    height: 54px;
    border-radius: 50%;
    overflow: hidden;
    margin-bottom: 8px;
    background: var(--m-accent-wash);
    border: var(--m-hairline) solid var(--m-rule);
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    color: var(--m-accent);
  }

  .ice-empty-portrait img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .ice-empty-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .ice-empty-sub {
    margin-top: 8px;
    max-width: 30ch;
    font-family: var(--m-font-talk);
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .chat-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    max-width: 100%;
  }

  .chat-row.is-user {
    justify-content: flex-end;
  }

  .assistant-avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
    margin-top: 0;
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary);
    background: var(--m-accent-wash);
    border: var(--m-hairline) solid var(--m-rule);
  }

  .assistant-avatar img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .assistant-avatar.is-thinking {
    animation: ice-avatar-pulse 1.5s ease-in-out infinite;
  }

  .bubble {
    max-width: min(86%, 520px);
    min-width: 0;
    font-size: var(--m-type-body);
    line-height: 1.65;
    word-break: break-word;
  }

  /* 承袭桌面旧皮肤 ice-steward.jpg：Ice 回复以温润文楷落于净白纸面，不套厚重灰泡 */
  .chat-row.is-assistant .bubble {
    flex: 1;
    min-width: 0;
    max-width: none;
    padding: 0 0 8px;
    background: transparent;
    color: var(--m-ink);
    font-family: var(--m-font-talk);
  }

  .bubble-markdown {
    min-width: 0;
    max-width: 100%;
  }

  /* 用户提问：清雅天蓝浅底 + 深墨字，与桌面端一致 */
  .chat-row.is-user .bubble {
    padding: 8px 16px;
    border-radius: 14px;
    border-bottom-right-radius: 4px;
    background: var(--m-accent-wash);
    color: var(--m-ink);
    font-family: var(--m-font-sans);
  }

  .bubble.is-error {
    padding: 8px;
    border-radius: 12px;
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-family: var(--m-font-sans);
  }

  .bubble-text {
    white-space: pre-wrap;
  }

  .bubble-text.is-shimmer {
    background: linear-gradient(
      100deg,
      var(--m-ink-3) 20%,
      var(--m-accent) 45%,
      var(--m-ink-3) 70%
    );
    background-size: 220% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: ice-shimmer 1.8s linear infinite;
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
  }

  .tool-note {
    margin-top: 8px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-success-wash);
    color: var(--m-success);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .tool-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--m-success);
  }

  .setup-wrap {
    margin-top: 8px;
  }

  .quick-prompts {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    padding: 0 0 8px;
  }

  .quick-pill {
    flex-shrink: 0;
    white-space: nowrap;
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    border-radius: 10px;
    padding: 8px;
    font-size: var(--m-type-meta);
    font-weight: 500;
    line-height: 1.3;
    cursor: pointer;
    min-height: 34px;
    text-align: left;
  }

  .quick-pill:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .ice-composer {
    position: sticky;
    bottom: 0;
    flex-shrink: 0;
    display: flex;
    align-items: flex-end;
    gap: 8px;
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-divider);
  }

  .composer-input {
    flex: 1;
    min-height: 44px;
    max-height: 112px;
    padding: 8px 16px;
    border-radius: 12px;
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-body);
    line-height: 1.45;
    resize: none;
    outline: none;
  }

  .composer-input:focus {
    border-color: var(--m-accent);
    background: var(--m-surface);
  }

  .composer-input::placeholder {
    color: var(--m-ink-3);
  }

  .composer-send {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-size: var(--m-type-title);
    font-weight: 600;
    cursor: default;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .composer-send.is-ready {
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    cursor: pointer;
  }

  @keyframes ice-shimmer {
    from {
      background-position: 200% 0;
    }
    to {
      background-position: -20% 0;
    }
  }

  @keyframes ice-avatar-pulse {
    0%,
    100% {
      transform: scale(1);
      opacity: 0.78;
    }
    50% {
      transform: scale(1.06);
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bubble-text.is-shimmer,
    .assistant-avatar.is-thinking {
      animation: none;
    }
  }
</style>
