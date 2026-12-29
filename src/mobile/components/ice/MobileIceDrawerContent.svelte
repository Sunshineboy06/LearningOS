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
  import {
    createMobileIceRuntime,
    type MobileIceMessage,
    type MobileIceRuntime
  } from './mobileIceRuntime';

  interface ContextRef {
    label: string;
    detail?: string;
  }

  type IceChatMessage = MobileIceMessage;

  interface Props {
    scene?: IceOrbScene;
    contextRef?: ContextRef | null;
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

  let {
    scene = 'base',
    contextRef = null,
    quickPrompts = ['帮我梳理这节的核心考点', '用一句话解释没懂的地方', '给我出 3 道自测题'],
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

  let localMessages = $state<IceChatMessage[]>([]);
  let draft = $state('');
  let listEl = $state<HTMLDivElement | null>(null);
  let avatarFailed = $state(false);
  let seq = 0;

  let runtime = $state<MobileIceRuntime | null>(null);
  let runtimeMessages = $state<IceChatMessage[]>([]);
  let runtimeThinking = $state(false);
  let runtimeBusy = $state(false);
  let autoSentPrompt = '';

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
    listEl.scrollTop = listEl.scrollHeight;
  });

  function sendRuntimeMessage(text: string, isVoicePrompt = false) {
    if (!runtime) {
      appendLocalUserMessage(text);
      return;
    }
    const context =
      !isVoicePrompt && contextRef && contextRef.label !== '语音提问'
        ? { contextLabel: contextRef.label, contextDetail: contextRef.detail }
        : undefined;
    void runtime.send(text, context);
  }

  onMount(() => {
    if (!usesRuntime) return;
    const rt = createMobileIceRuntime({
      onStateChange: (state) => {
        runtimeMessages = state.messages;
        runtimeThinking = state.thinking;
        runtimeBusy = state.busy;
      },
      onMoodChange: (mood) => onMoodChange?.(mood)
    });
    runtime = rt;
    const initial = rt.getState();
    runtimeMessages = initial.messages;
    runtimeThinking = initial.thinking;
    runtimeBusy = initial.busy;

    if (!autoSendContext) return;
    const prompt = contextRef?.detail?.trim() ?? '';
    if (!prompt) return;
    autoSentPrompt = prompt;
    androidBridge.haptic('tap');
    sendRuntimeMessage(prompt, true);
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
    controller.dispose();
    runtime?.dispose();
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
  {#if contextRef}
    <div class="context-card m-card">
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

  <div class="ice-chat-list" bind:this={listEl}>
    {#if displayedMessages.length === 0 && !showThinking}
      <div class="ice-empty">
        <div class="ice-empty-portrait" aria-hidden="true">
          {#if !avatarFailed}
            <img src={avatarSrc} alt="" draggable="false" onerror={() => (avatarFailed = true)} />
          {:else}
            <Icon name="sparkles" size={22} />
          {/if}
        </div>
        <div class="ice-empty-title">在书房里随时问 Ice</div>
        <div class="ice-empty-sub">卡住的推导、英语长难句或今天的复习节奏，直接说就行。</div>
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
            <div class="bubble-text">{message.content}</div>
          {:else if message.streaming}
            <div class="bubble-text is-shimmer">正在组织语言…</div>
          {/if}
          {#if message.streaming && message.content}
            <span class="stream-caret" aria-hidden="true"></span>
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

  {#if quickPrompts.length > 0}
    <div class="quick-prompts" role="group" aria-label="快捷提问">
      {#each quickPrompts as prompt}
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
    max-height: none;
  }

  .context-card {
    display: flex;
    align-items: center;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    border-color: var(--m-rule);
    box-shadow: none;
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
    max-height: 46dvh;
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
    font-size: var(--m-type-body);
    line-height: 1.65;
    word-break: break-word;
  }

  /* 承袭桌面旧皮肤 ice-steward.jpg：Ice 回复以温润文楷落于净白纸面，不套厚重灰泡 */
  .chat-row.is-assistant .bubble {
    padding: 0 0 8px;
    background: transparent;
    color: var(--m-ink);
    font-family: var(--m-font-talk);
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

  .stream-caret {
    display: inline-block;
    width: 2px;
    height: 1em;
    margin-left: 0;
    vertical-align: -2px;
    background: var(--m-accent);
    border-radius: 1px;
    animation: ice-caret-blink 0.95s steps(2, start) infinite;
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
    flex-wrap: wrap;
    gap: 8px;
  }

  .quick-pill {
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

  @keyframes ice-caret-blink {
    0%,
    50% {
      opacity: 1;
    }
    50.1%,
    100% {
      opacity: 0;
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
    .stream-caret,
    .assistant-avatar.is-thinking {
      animation: none;
    }
  }
</style>
