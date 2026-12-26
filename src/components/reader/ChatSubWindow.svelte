<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    AiError,
    getIcePageContext,
    listChatMessages,
    onChatChanged,
    sendChatMessageStream,
    withdrawChatMessage,
    type ChatCitation,
    type ChatMessage,
    type ChatSession,
    type IcePageContext,
    type IceStreamEvent,
    type IceToolStep,
    type ThinkingMode
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import StreamingMarkdown from '../chat/StreamingMarkdown.svelte';
  import VoiceInputButton from '../VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from '../voiceShortcut';

  interface Props {
    session: ChatSession;
    articleId: string;
    spaceId?: string;
    currentPage?: number;
    providerId?: string;
    thinkingMode: ThinkingMode;
    hasUsableAi: boolean;
    onClose: () => void;
    onGoSettings?: (focus?: 'ai' | 'account') => void;
    onJumpToPage?: (page: number) => void;
    onJumpToBlock?: (blockIndex: number) => void;
  }

  let {
    session,
    articleId,
    spaceId,
    currentPage,
    providerId,
    thinkingMode,
    hasUsableAi,
    onClose,
    onGoSettings,
    onJumpToPage,
    onJumpToBlock
  }: Props = $props();

  interface FailedSubSend {
    key: string;
    text: string;
  }

  let messages = $state<ChatMessage[]>([]);
  let loading = $state(true);
  let sending = $state(false);
  let withdrawing = $state(false);
  let pendingText = $state('');
  let streaming = $state('');
  let iceSteps = $state<IceToolStep[]>([]);
  let input = $state('');
  let error = $state('');
  let errorNeedsSettings = $state(false);
  let failedAttempt = $state<FailedSubSend | null>(null);
  let listEl = $state<HTMLElement | null>(null);
  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let stickToBottom = $state(true);

  let composing = false;
  let compositionEndedAt = 0;
  let activeAbort: AbortController | null = null;
  let sessionLoadSeq = 0;
  let scrollRaf = 0;

  let activeIceStep = $derived(
    [...iceSteps].reverse().find((step) => step.status === 'running') ?? null
  );

  function subIceContext(): IcePageContext {
    let raw: IcePageContext | undefined;
    try {
      raw = typeof getIcePageContext === 'function' ? getIcePageContext() : undefined;
    } catch {
      raw = undefined;
    }
    const currentBase = raw && raw.page === 'reader' && raw.articleId === articleId ? raw : undefined;
    const route = `#/read/${encodeURIComponent(articleId)}?tab=chat`;
    return {
      ...(currentBase ?? {
        page: 'reader' as const,
        route,
        title: '沉浸阅读'
      }),
      page: 'reader',
      route,
      title: currentBase?.title || '沉浸阅读',
      articleId,
      ...(spaceId ? { spaceId } : {}),
      tab: 'chat',
      ...(currentPage !== undefined ? { pageNumber: currentPage } : {})
    };
  }

  function handleIceEvent(event: IceStreamEvent) {
    if (event.type === 'step_progress') {
      iceSteps = iceSteps.map((step) =>
        step.id === event.id
          ? { ...step, progress: { ...step.progress, ...event.progress } }
          : step
      );
      return;
    }
    if (event.type === 'step') {
      const idx = iceSteps.findIndex((step) => step.id === event.step.id);
      if (idx >= 0) {
        iceSteps = iceSteps.map((step, i) => (i === idx ? event.step : step));
      } else {
        iceSteps = [...iceSteps, event.step];
      }
    }
  }

  function stopStreaming() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  }

  function scrollToBottom(instant = false) {
    if (!listEl) return;
    if (instant) {
      if (scrollRaf) {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = 0;
      }
      listEl.scrollTop = listEl.scrollHeight;
      return;
    }
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (listEl && stickToBottom) listEl.scrollTop = listEl.scrollHeight;
    });
  }

  function handleListScroll() {
    if (!listEl) return;
    const distance = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    stickToBottom = distance <= 80;
  }

  function handleListWheel(e: WheelEvent) {
    if (e.deltaY < 0) {
      stickToBottom = false;
    }
  }

  async function fetchMessages(sessionId: string): Promise<ChatMessage[]> {
    try {
      return await listChatMessages(sessionId);
    } catch {
      return [];
    }
  }

  async function sendText(raw: string, options?: { keepInput?: boolean }) {
    const text = raw.trim();
    if (!text || sending) return;
    if (!hasUsableAi) {
      error = '还没配好 AI。可以先在设置里配置服务商或进入账号登录，再继续追问。';
      errorNeedsSettings = true;
      return;
    }
    error = '';
    errorNeedsSettings = false;
    failedAttempt = null;
    if (!options?.keepInput) {
      input = '';
      if (inputEl) inputEl.style.height = 'auto';
    }
    const loadSeq = sessionLoadSeq;
    const controller = new AbortController();
    activeAbort = controller;
    sending = true;
    pendingText = text;
    streaming = '';
    iceSteps = [];
    stickToBottom = true;
    let completed = false;
    let aborted = false;
    let failed = false;
    const startedAt = Date.now();
    await tick();
    scrollToBottom(true);
    try {
      await sendChatMessageStream({
        sessionId: session.id,
        articleId,
        spaceId,
        content: text,
        sourceMode: session.sourceMode ?? 'material_assisted',
        currentPage,
        providerId,
        thinkingMode,
        context: { articleId, spaceId, page: currentPage },
        ice: {
          context: subIceContext(),
          onEvent: handleIceEvent
        },
        recordInquiry: false,
        signal: controller.signal,
        onDelta: (_delta, full) => {
          streaming = full;
        }
      });
      completed = true;
    } catch (err) {
      failed = true;
      if (err instanceof AiError && err.code === 'aborted') {
        aborted = true;
      } else if (err instanceof AiError && err.code === 'no-key') {
        error = err.message;
        errorNeedsSettings = true;
      } else {
        error = err instanceof Error ? err.message : '发送失败，请稍后重试';
        errorNeedsSettings = err instanceof AiError && err.status === 401;
      }
    } finally {
      if (activeAbort === controller) activeAbort = null;
      const rows = await fetchMessages(session.id);
      if (sessionLoadSeq === loadSeq) {
        messages = rows;
        if (failed && !completed && !aborted) {
          const last = rows[rows.length - 1];
          const persisted = last?.role === 'user' && last.content === text && last.createdAt >= startedAt - 1000;
          if (!persisted) failedAttempt = { key: crypto.randomUUID(), text };
        } else if (completed) {
          failedAttempt = null;
        }
      }
      sending = false;
      pendingText = '';
      streaming = '';
      iceSteps = [];
      await tick();
      if (stickToBottom) scrollToBottom(true);
    }
  }

  function sendPrompt() {
    void sendText(input);
  }

  function isUnansweredUser(msg: ChatMessage): boolean {
    if (msg.role !== 'user' || messages.length === 0) return false;
    return messages[messages.length - 1]?.id === msg.id;
  }

  async function withdrawTurn(msg: ChatMessage): Promise<boolean> {
    if (sending || withdrawing) return false;
    const loadSeq = sessionLoadSeq;
    withdrawing = true;
    error = '';
    errorNeedsSettings = false;
    failedAttempt = null;
    try {
      await withdrawChatMessage(msg.id);
    } catch (err) {
      error = err instanceof Error ? err.message : '撤回消息失败，请稍后重试';
      return false;
    } finally {
      withdrawing = false;
    }
    const rows = await fetchMessages(session.id);
    if (sessionLoadSeq === loadSeq) messages = rows;
    return true;
  }

  async function resendUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    if (!hasUsableAi) {
      error = '还没配好 AI。可以先在设置里配置服务商或进入账号登录，再继续追问。';
      errorNeedsSettings = true;
      return;
    }
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    await sendText(msg.content, { keepInput: true });
  }

  async function editUserMessage(msg: ChatMessage) {
    if (sending || withdrawing) return;
    const ok = await withdrawTurn(msg);
    if (!ok) return;
    input = msg.content;
    await tick();
    handleTextareaInput();
    inputEl?.focus();
    scrollToBottom(true);
  }

  async function resendFailedAttempt() {
    const failed = failedAttempt;
    if (!failed || sending) return;
    if (!hasUsableAi) {
      error = '还没配好 AI。可以先在设置里配置服务商或进入账号登录，再继续追问。';
      errorNeedsSettings = true;
      return;
    }
    failedAttempt = null;
    await sendText(failed.text, { keepInput: true });
  }

  function editFailedAttempt() {
    const failed = failedAttempt;
    if (!failed || sending) return;
    failedAttempt = null;
    input = failed.text;
    error = '';
    errorNeedsSettings = false;
    void tick().then(() => {
      handleTextareaInput();
      inputEl?.focus();
    });
  }

  $effect(() => {
    const sid = session.id;
    const seq = ++sessionLoadSeq;
    untrack(() => {
      stopStreaming();
      messages = [];
      loading = true;
      sending = false;
      withdrawing = false;
      pendingText = '';
      streaming = '';
      iceSteps = [];
      stickToBottom = true;
      input = '';
      error = '';
      errorNeedsSettings = false;
      failedAttempt = null;
    });
    void (async () => {
      const rows = await fetchMessages(sid);
      if (seq !== sessionLoadSeq) return;
      messages = rows;
      loading = false;
      await tick();
      scrollToBottom(true);
      // The sub window starts with the quoted passage only; the user asks their own follow-up.
      if (rows.length === 0 && untrack(() => hasUsableAi)) {
        inputEl?.focus();
      }
    })();
    const unsub = onChatChanged(() => {
      if (seq !== sessionLoadSeq || untrack(() => sending)) return;
      void fetchMessages(sid).then((rows) => {
        if (seq === sessionLoadSeq) messages = rows;
      });
    });
    return () => {
      unsub();
      stopStreaming();
    };
  });

  $effect(() => {
    const _len = streaming.length;
    const _count = messages.length;
    const _sending = sending;
    if ((_len === 0 && _count === 0 && !_sending) || !stickToBottom) return;
    void tick().then(() => {
      if (stickToBottom) scrollToBottom(!_sending);
    });
  });

  onDestroy(() => {
    stopStreaming();
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
  });

  function handleKeyDown(e: KeyboardEvent) {
    if (triggerVoiceShortcut(e, inputEl)) return;
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (e.isComposing || composing) return;
    if (Date.now() - compositionEndedAt < 400) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    void sendPrompt();
  }

  function handleCompositionStart() {
    composing = true;
  }

  function handleCompositionEnd() {
    composing = false;
    compositionEndedAt = Date.now();
  }

  function handleTextareaInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(120, Math.max(38, inputEl.scrollHeight))}px`;
  }

  function insertDictation(text: string) {
    const clean = text.trim();
    if (!clean) return;
    const el = inputEl;
    if (!el) {
      input = input.trim() ? `${input.trim()} ${clean}` : clean;
      return;
    }
    const start = el.selectionStart ?? input.length;
    const end = el.selectionEnd ?? start;
    const before = input.slice(0, start);
    const after = input.slice(end);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const inserted = `${needsSpace ? ' ' : ''}${clean}`;
    input = `${before}${inserted}${after}`;
    void tick().then(() => {
      const pos = before.length + inserted.length;
      el.focus();
      el.setSelectionRange(pos, pos);
      handleTextareaInput();
    });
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
</script>

<section class="subwindow" aria-label="深究子窗口">
  <header class="sub-head">
    <button type="button" class="sub-back" onclick={onClose} aria-label="返回主问答" title="返回主问答">
      <Icon name="back" size={14} />
      <span>返回主问答</span>
    </button>
    <div class="sub-title-wrap">
      <span class="sub-kicker">深究子窗口</span>
      <h3 class="sub-title">继续追问选中的内容</h3>
    </div>
    <button type="button" class="sub-close" aria-label="关闭深究子窗口" title="关闭并返回主问答" onclick={onClose}>
      <Icon name="close" size={13} />
    </button>
  </header>

  {#if session.quote}
    <div class="sub-quote" aria-label="本次深究的原文片段">
      <span class="sub-quote-label">探究片段</span>
      <p>{session.quote}</p>
    </div>
  {/if}

  {#if !hasUsableAi && !error}
    <div class="sub-notice is-warn" role="status">
      <span>还没配好 AI，可以在设置里配置后继续追问。</span>
      {#if onGoSettings}
        <button type="button" class="sub-notice-btn" onclick={() => onGoSettings?.('ai')}>去设置</button>
      {/if}
    </div>
  {/if}

  {#if error}
    <div class="sub-notice is-error" role="alert">
      <span>{error}</span>
      <div class="sub-notice-actions">
        {#if errorNeedsSettings && onGoSettings}
          <button type="button" class="sub-notice-btn" onclick={() => onGoSettings?.('ai')}>去设置</button>
        {/if}
        <button type="button" class="sub-notice-close" aria-label="关闭提示" onclick={() => (error = '')}>
          <Icon name="close" size={11} />
        </button>
      </div>
    </div>
  {/if}

  <div
    class="sub-messages"
    bind:this={listEl}
    onscroll={handleListScroll}
    onwheel={handleListWheel}
    role="log"
    aria-live="polite"
    aria-relevant="additions text"
  >
    {#if loading}
      <p class="sub-empty">正在打开深究子窗口…</p>
    {:else if messages.length === 0 && !sending && !failedAttempt}
      <p class="sub-empty">在上方片段的基础上输入追问，开始深究。</p>
    {/if}

    {#each messages as msg (msg.id)}
      <article class="sub-msg" class:is-user={msg.role === 'user'} class:is-assistant={msg.role === 'assistant'}>
        <div class="sub-meta">
          <span class="sub-role">{msg.role === 'user' ? '你' : 'Ice'}</span>
          {#if msg.role === 'assistant' && msg.model}
            <span class="sub-model">{msg.model}</span>
          {/if}
        </div>
        {#if msg.role === 'user'}
          <div class="sub-bubble user-bubble">{msg.content}</div>
          {#if isUnansweredUser(msg) && !sending}
            <div class="sub-user-actions is-failed">
              <span class="sub-fail-label">未收到回复</span>
              <button type="button" class="sub-msg-act is-primary" disabled={withdrawing} onclick={() => void resendUserMessage(msg)}>重新发送</button>
              <button type="button" class="sub-msg-act" disabled={withdrawing} onclick={() => void editUserMessage(msg)}>撤回修改</button>
            </div>
          {:else}
            <div class="sub-user-actions">
              <button type="button" class="sub-msg-act" disabled={sending || withdrawing} title="撤回这条追问和之后的回复，填入输入框修改" onclick={() => void editUserMessage(msg)}>撤回修改</button>
            </div>
          {/if}
        {:else}
          <div class="sub-bubble assistant-bubble">
            <SafeMarkdown source={msg.content} compact={true} diagrams={true} />
            {#if msg.citations?.length}
              <div class="sub-cites" aria-label="原文引用出处">
                {#each msg.citations as cite, cIdx (cIdx)}
                  <button
                    type="button"
                    class="sub-cite"
                    title={cite.excerpt.length > 160 ? cite.excerpt.slice(0, 160).trimEnd() + '…' : cite.excerpt}
                    onclick={() => handleCitationClick(cite)}
                  >
                    <span class="sub-cite-num">[{cIdx + 1}]</span>
                    <span>{cite.label}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </article>
    {/each}

    {#if failedAttempt && !sending}
      <article class="sub-msg is-user is-failed">
        <div class="sub-meta"><span class="sub-role">你</span></div>
        <div class="sub-bubble user-bubble">{failedAttempt.text}</div>
        <div class="sub-user-actions is-failed">
          <span class="sub-fail-label">未收到回复</span>
          <button type="button" class="sub-msg-act is-primary" onclick={() => void resendFailedAttempt()}>重新发送</button>
          <button type="button" class="sub-msg-act" onclick={editFailedAttempt}>撤回修改</button>
        </div>
      </article>
    {/if}

    {#if sending}
      {#if pendingText}
        <article class="sub-msg is-user">
          <div class="sub-meta"><span class="sub-role">你</span></div>
          <div class="sub-bubble user-bubble">{pendingText}</div>
        </article>
      {/if}
      <article class="sub-msg is-assistant is-streaming">
        <div class="sub-meta">
          <span class="sub-role">Ice</span>
          <span class="sub-stream-badge">
            {#if activeIceStep}
              {activeIceStep.progress?.label || activeIceStep.title}…
            {:else}
              生成中…
            {/if}
          </span>
        </div>
        <div class="sub-bubble assistant-bubble">
          {#if streaming}
            <StreamingMarkdown source={streaming} compact={true} diagrams={true} />
            <span class="sub-caret" aria-hidden="true"></span>
          {:else}
            <div class="sub-thinking">
              <span class="sub-dot"></span>
              <span>{activeIceStep ? `正在${activeIceStep.progress?.label || activeIceStep.title}…` : '正在思考…'}</span>
            </div>
          {/if}
        </div>
      </article>
    {/if}
  </div>

  <footer class="sub-composer">
    <div class="sub-composer-card" data-voice-scope>
      <label class="sr-only" for="sub-chat-input">继续追问这段内容</label>
      <textarea
        id="sub-chat-input"
        class="sub-input"
        rows="1"
        bind:this={inputEl}
        bind:value={input}
        placeholder={hasUsableAi ? '继续追问这段内容…（Enter 发送）' : '请先在设置中配好 AI…'}
        disabled={!hasUsableAi}
        onkeydown={handleKeyDown}
        oninput={handleTextareaInput}
        oncompositionstart={handleCompositionStart}
        oncompositionend={handleCompositionEnd}
      ></textarea>
      <div class="sub-bar">
        <VoiceInputButton
          onText={insertDictation}
          disabled={!hasUsableAi || sending}
          title={hasUsableAi ? '语音转文字（本机转写）' : '配好 AI 后可以语音追问'}
        />
        <span class="sub-spacer"></span>
        {#if sending}
          <button type="button" class="sub-send is-stop" aria-label="停止生成" title="停止生成" onclick={stopStreaming}>
            <Icon name="stop" size={13} />
          </button>
        {:else}
          <button
            type="button"
            class="sub-send"
            aria-label="发送"
            title="发送（Enter）"
            disabled={!hasUsableAi || !input.trim()}
            onclick={() => void sendPrompt()}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        {/if}
      </div>
    </div>
  </footer>
</section>

<style>
  .subwindow {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    min-width: 0;
    background: var(--card);
    color: var(--ink);
    overflow: hidden;
  }

  .sub-head {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .sub-back {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .sub-back:hover {
    background: var(--green-wash);
  }

  .sub-title-wrap {
    min-width: 0;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .sub-kicker {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--green-700);
  }

  .sub-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sub-close {
    flex-shrink: 0;
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--ink-3);
  }

  .sub-close:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .sub-quote {
    flex-shrink: 0;
    margin: 8px 10px 0;
    padding: 7px 10px;
    border-radius: 10px;
    border-left: 3px solid var(--green-700);
    background: var(--green-wash);
    color: var(--ink-2);
    max-height: 96px;
    overflow-y: auto;
  }

  .sub-quote-label {
    display: block;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-800);
    margin-bottom: 2px;
  }

  .sub-quote p {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .sub-notice {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 10px;
    font-size: 12px;
    line-height: 1.45;
    border-bottom: 1px solid var(--rule);
  }

  .sub-notice.is-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .sub-notice.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .sub-notice-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .sub-notice-btn {
    flex-shrink: 0;
    padding: 3px 8px;
    border-radius: 6px;
    border: 0;
    background: color-mix(in srgb, var(--card) 82%, transparent);
    color: inherit;
    font-size: 11.5px;
    font-weight: 600;
  }

  .sub-notice-close {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: inherit;
  }

  .sub-messages {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .sub-empty {
    margin: auto 0;
    padding: 18px 10px;
    text-align: center;
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.55;
  }

  .sub-msg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .sub-msg.is-user {
    align-items: flex-end;
  }

  .sub-msg.is-assistant {
    align-items: flex-start;
  }

  .sub-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 2px;
    font-size: 10.5px;
    color: var(--ink-3);
  }

  .sub-role {
    font-weight: 600;
  }

  .sub-model {
    font-family: var(--font-mono);
    font-size: 10px;
    opacity: 0.85;
  }

  .sub-stream-badge {
    color: var(--green-700);
    font-weight: 600;
  }

  .sub-bubble {
    max-width: 100%;
    border-radius: 12px;
    padding: 8px 11px;
    word-break: break-word;
  }

  .sub-user-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 3px;
    max-width: 90%;
    margin-top: -1px;
  }

  .sub-fail-label {
    margin-right: 2px;
    color: var(--danger);
    font-size: 10.5px;
    font-weight: 600;
  }

  .sub-msg-act {
    border: 0;
    border-radius: 6px;
    background: transparent;
    padding: 2px 6px;
    color: var(--ink-3);
    font-family: inherit;
    font-size: 11px;
    line-height: 1.5;
    white-space: nowrap;
    cursor: pointer;
  }

  .sub-msg-act:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .sub-msg-act.is-primary {
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
  }

  .sub-msg-act:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .user-bubble {
    max-width: 90%;
    background: var(--green-wash);
    color: var(--ink);
    font-size: 13px;
    line-height: 1.55;
    white-space: pre-wrap;
    border-bottom-right-radius: 4px;
  }

  .assistant-bubble {
    width: 100%;
    background: var(--paper-2);
    border-bottom-left-radius: 4px;
    font-size: 13px;
    line-height: 1.65;
  }

  .sub-cites {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
    padding-top: 7px;
    border-top: 1px dashed var(--rule);
  }

  .sub-cite {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 99px;
    border: 0;
    background: var(--card);
    color: var(--green-800);
    font-size: 11px;
    font-weight: 500;
  }

  .sub-cite:hover {
    background: var(--green-wash);
  }

  .sub-cite-num {
    font-weight: 700;
    color: var(--brass-ink);
  }

  .sub-thinking {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .sub-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--green-700);
    animation: sub-pulse 1.1s ease-in-out infinite;
  }

  .sub-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    margin-left: 3px;
    vertical-align: text-bottom;
    border-radius: 2px;
    background: var(--green-700);
    animation: sub-pulse 0.8s ease-in-out infinite;
  }

  @keyframes sub-pulse {
    0%, 100% { opacity: 0.25; }
    50% { opacity: 1; }
  }

  .sub-composer {
    flex: 0 0 auto;
    padding: 8px 10px 10px;
    border-top: 1px solid var(--rule);
    background: var(--card);
  }

  .sub-composer-card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--rule-strong, var(--rule));
    border-radius: 12px;
    background: var(--paper-2);
  }

  .sub-composer-card:focus-within {
    border-color: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 14%, transparent);
    background: var(--card);
  }

  .sub-input {
    display: block;
    width: 100%;
    min-height: 38px;
    max-height: 120px;
    resize: none;
    padding: 9px 11px 3px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-size: 12.5px;
    line-height: 1.45;
  }

  .sub-input:focus {
    outline: none;
  }

  .sub-input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .sub-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px 6px;
    min-width: 0;
  }

  .sub-spacer {
    flex: 1 1 auto;
  }

  .sub-send {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 0;
    background: var(--green-700);
    color: #fff;
    flex-shrink: 0;
  }

  .sub-send:disabled {
    opacity: 0.4;
  }

  .sub-send.is-stop {
    background: var(--danger);
  }

  @media (prefers-reduced-motion: reduce) {
    .sub-dot,
    .sub-caret {
      animation: none;
    }
  }
</style>
