<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from '../../Icon.svelte';
  import IceAvatar from '../avatar/IceAvatar.svelte';
  import type { IceAvatarState } from '../avatar/iceAvatarMachine';
  import IceAuthorizationCard from '../host/IceAuthorizationCard.svelte';
  import ComposerTextarea from '../../chat/ComposerTextarea.svelte';
  import StreamingMarkdown from '../../chat/StreamingMarkdown.svelte';
  import type {
    IceDeskApprovalDecision,
    IceDeskIntent,
    IceDeskMotion,
    IceDeskPatch,
    IceDeskSnapshot
  } from '../../../lib';
  import { applyIceDeskPatch } from './iceDeskState';
  import {
    fetchDeskSnapshot,
    isDeskTauriWindow,
    listenDeskPatch,
    onDeskWindowFocus,
    sendDeskIntent,
    startDeskWindowDrag
  } from './deskTauri';

  const AVATAR_STATE: Record<IceDeskMotion, IceAvatarState> = {
    idle: 'idle',
    listen: 'idle',
    think: 'thinking',
    tool: 'tool',
    navigate: 'navigating',
    talk: 'speaking',
    done: 'done',
    question: 'idle',
    celebrate: 'done'
  };

  const SUGGESTIONS = [
    '帮我梳理今天的学习任务',
    '用通俗的话解释这个概念',
    '帮我安排接下来的复习'
  ];

  let snapshot = $state<IceDeskSnapshot | null>(null);
  let input = $state('');
  let inputEl = $state<HTMLTextAreaElement | null>(null);
  let logEl = $state<HTMLElement | null>(null);
  let submitting = $state(false);
  let stopRequested = $state(false);
  let copied = $state(false);
  let stickToBottom = $state(true);
  let lastSubmittedText = '';

  let turn = $derived(snapshot?.activeTurn);
  let approval = $derived(snapshot?.pendingApproval);
  let motion = $derived<IceDeskMotion>(snapshot?.motion ?? 'idle');
  let avatarState = $derived<IceAvatarState>(AVATAR_STATE[motion] ?? 'idle');
  let turnBusy = $derived(turn?.phase === 'waiting' || turn?.phase === 'streaming');
  let busy = $derived(turnBusy || submitting);
  let title = $derived(snapshot?.sessionTitle?.trim() || 'Ice 快捷对话');
  let subtitle = $derived.by(() => {
    if (approval) return '等待你的确认';
    if (!turn) return '有什么想快速问的？';
    if (turn.phase === 'waiting') return turn.statusText || '正在思考…';
    if (turn.phase === 'streaming') return turn.statusText || '正在回复…';
    if (turn.phase === 'stopped') return turn.statusText || '已停止';
    if (turn.phase === 'error') return '未完成';
    return '已完成';
  });
  let canRetry = $derived(turn?.phase === 'stopped' || turn?.phase === 'error');
  let hasText = $derived(Boolean(turn?.assistantText.trim()));

  function replaceSnapshot(next: IceDeskSnapshot | null) {
    if (!next) return;
    if (
      !snapshot ||
      next.epoch > snapshot.epoch ||
      (next.epoch === snapshot.epoch && next.seq >= snapshot.seq)
    ) {
      snapshot = next;
    }
  }

  async function closePanel() {
    try {
      await sendDeskIntent({ type: 'close_panel' });
    } catch {
      // Closing is best-effort.
    }
  }

  async function newSession() {
    if (busy || approval) return;
    input = '';
    copied = false;
    stickToBottom = true;
    try {
      await sendDeskIntent({ type: 'new_session' });
    } catch {
      // Ignore IPC failures.
    }
    await focusInput();
  }

  async function send() {
    const text = input.trim();
    if (!text || busy || approval) return;
    const clientRequestId = crypto.randomUUID();
    lastSubmittedText = text;
    submitting = true;
    stopRequested = false;
    copied = false;
    stickToBottom = true;
    input = '';
    try {
      await sendDeskIntent({
        type: 'send',
        text,
        ...(snapshot?.sessionId ? { sessionId: snapshot.sessionId } : {}),
        clientRequestId
      });
    } catch {
      submitting = false;
      input = text;
      return;
    }
    setTimeout(() => {
      if (snapshot?.activeTurn?.userText.trim() !== text) submitting = false;
    }, 1800);
  }

  async function stop() {
    if (!turn || !turnBusy || stopRequested) return;
    stopRequested = true;
    try {
      await sendDeskIntent({ type: 'stop', sessionId: turn.sessionId, turnId: turn.turnId });
    } catch {
      stopRequested = false;
    }
  }

  async function retry() {
    if (!turn || !canRetry || submitting) return;
    submitting = true;
    stopRequested = false;
    copied = false;
    stickToBottom = true;
    try {
      await sendDeskIntent({ type: 'retry', sessionId: turn.sessionId, turnId: turn.turnId });
    } catch {
      submitting = false;
    }
    setTimeout(() => {
      if (submitting) submitting = false;
    }, 1800);
  }

  async function resolveApproval(decision: IceDeskApprovalDecision) {
    const current = snapshot?.pendingApproval;
    if (!current) return;
    try {
      await sendDeskIntent({
        type: 'resolve_approval',
        approvalId: current.approvalId,
        requestId: current.requestId,
        sessionId: current.sessionId,
        ...(current.turnId ? { turnId: current.turnId } : {}),
        decision
      });
    } catch {
      // Keep the card; the main window still owns pendingApproval until it accepts a reply.
    }
  }

  async function copyAnswer() {
    const text = turn?.assistantText ?? '';
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch {
      // Clipboard can be unavailable on restricted systems.
    }
  }

  function useSuggestion(text: string) {
    input = text;
    void focusInput();
  }

  async function focusInput() {
    await tick();
    inputEl?.focus();
  }

  function onHeaderPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement | null)?.closest('button')) return;
    void startDeskWindowDrag().catch(() => {});
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      void closePanel();
    }
  }

  function onLogScroll() {
    const el = logEl;
    if (!el) return;
    stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
  }

  function scrollToLatest() {
    stickToBottom = true;
    const el = logEl;
    if (el) el.scrollTop = el.scrollHeight;
  }

  $effect(() => {
    void turn?.assistantText;
    void turn?.phase;
    void approval?.approvalId;
    if (!stickToBottom) return;
    void tick().then(() => {
      const el = logEl;
      if (el) el.scrollTop = el.scrollHeight;
    });
  });

  $effect(() => {
    if (!submitting) return;
    if (snapshot?.activeTurn?.userText.trim() === lastSubmittedText) {
      submitting = false;
    }
    if (snapshot?.activeTurn?.phase === 'error') submitting = false;
  });

  $effect(() => {
    if (!turnBusy) stopRequested = false;
  });

  onMount(() => {
    let active = true;
    const cleanups: Array<() => void> = [];
    window.addEventListener('keydown', onKeydown);
    if (isDeskTauriWindow()) {
      void (async () => {
        const offPatch = await listenDeskPatch((patch: IceDeskPatch) => {
          if (!active) return;
          const next = applyIceDeskPatch(snapshot, patch);
          if (next) snapshot = next;
        });
        if (!active) {
          offPatch();
          return;
        }
        cleanups.push(offPatch);
        try {
          const offFocus = await onDeskWindowFocus((focused) => {
            if (!active || !focused) return;
            void fetchDeskSnapshot()
              .then((current) => {
                if (active) replaceSnapshot(current);
              })
              .catch(() => {});
            void focusInput();
          });
          if (!active) {
            offFocus();
            return;
          }
          cleanups.push(offFocus);
        } catch {
          // Focus tracking is optional; the panel still works from pushed patches.
        }
        const current = await fetchDeskSnapshot();
        if (active) replaceSnapshot(current);
      })().catch(() => {});
    }
    void focusInput();
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeydown);
      for (const cleanup of cleanups) cleanup();
    };
  });
</script>

<div class="panel-backdrop">
  <section class="panel-shell" aria-label="Ice 快捷对话" data-ice-desk-panel>
    <div
      class="panel-head"
      role="toolbar"
      tabindex="-1"
      aria-label="Ice 快捷对话标题栏"
      onpointerdown={onHeaderPointerDown}
    >
      <span class="panel-avatar" aria-hidden="true">
        <IceAvatar state={avatarState} size={34} name="Ice" decorative />
      </span>
      <span class="panel-title-wrap">
        <strong class="panel-title">{title}</strong>
        <span class="panel-subtitle" class:is-error={turn?.phase === 'error'}>{subtitle}</span>
      </span>
      <span class="panel-history-tag" title="会话由主窗口统一保存">{turn ? '当前对话' : '新对话'}</span>
      <button
        type="button"
        class="panel-icon-btn"
        aria-label="开始新对话"
        title="新对话"
        disabled={busy || Boolean(approval)}
        onclick={() => void newSession()}
      >
        <Icon name="plus" size={15} />
      </button>
      <button
        type="button"
        class="panel-icon-btn"
        aria-label="关闭 Ice 快捷对话"
        title="关闭（Esc）"
        onclick={() => void closePanel()}
      >
        <Icon name="close" size={14} />
      </button>
    </div>

    <div class="panel-log-wrap">
      <div class="panel-log" bind:this={logEl} onscroll={onLogScroll}>
        {#if !turn}
          <div class="panel-welcome">
            <div class="welcome-mark" aria-hidden="true">
              <IceAvatar state="idle" size={52} name="Ice" decorative />
            </div>
            <h2>嗨，我是 Ice</h2>
            <p>这里是快捷聊天窗口。复杂操作和完整历史仍在主窗口，我也可以帮你确认需要授权的步骤。</p>
            <div class="welcome-suggestions">
              {#each SUGGESTIONS as suggestion (suggestion)}
                <button type="button" class="suggestion-chip" onclick={() => useSuggestion(suggestion)}>
                  {suggestion}
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <div class="turn-row user-row">
            <div class="bubble user-bubble">{turn.userText}</div>
          </div>
          <div class="turn-row assistant-row">
            <div class="assistant-avatar" aria-hidden="true">
              <IceAvatar state={avatarState} size={26} name="Ice" decorative />
            </div>
            <div class="assistant-body">
              {#if turn.assistantText}
                <div class="assistant-content">
                  <StreamingMarkdown source={turn.assistantText} compact={true} diagrams={true} />
                </div>
              {:else if turn.phase === 'waiting' || turn.phase === 'streaming'}
                <div class="thinking-line" role="status">
                  <span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                  {turn.statusText || '正在思考…'}
                </div>
              {/if}

              {#if turn.phase === 'streaming' && turn.statusText}
                <div class="step-line" role="status">{turn.statusText}</div>
              {/if}

              {#if turn.phase === 'stopped'}
                <div class="turn-note is-stopped" role="status">
                  <Icon name="stop" size={11} />
                  {turn.statusText || '已停止，保留已生成的部分'}
                </div>
              {:else if turn.phase === 'error'}
                <div class="turn-note is-error" role="alert">
                  {turn.statusText || '回复失败，请重试'}
                </div>
              {/if}

              {#if approval}
                <div class="approval-slot">
                  <IceAuthorizationCard
                    request={{
                      capability: approval.capability,
                      title: approval.title,
                      ...(approval.stepLabel ? { stepLabel: approval.stepLabel } : {}),
                      params: approval.params
                    }}
                    capabilityLabel={approval.title}
                    embedded
                    onDecision={(decision) => void resolveApproval(decision)}
                  />
                </div>
              {/if}

              {#if hasText || canRetry}
                <div class="turn-actions">
                  {#if hasText}
                    <button type="button" class="turn-btn" onclick={() => void copyAnswer()}>
                      <Icon name={copied ? 'check' : 'copy'} size={13} />
                      {copied ? '已复制' : '复制'}
                    </button>
                  {/if}
                  {#if canRetry}
                    <button type="button" class="turn-btn is-accent" onclick={() => void retry()}>
                      <Icon name="rotate" size={13} />
                      重试
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>

      {#if !stickToBottom && turn}
        <button type="button" class="jump-latest" onclick={scrollToLatest}>
          <Icon name="chevron-down" size={13} />
          回到最新
        </button>
      {/if}
    </div>

    <footer class="panel-composer">
      {#if approval}
        <p class="composer-hint is-warn">Ice 正在等你确认上面的操作。</p>
      {:else if turnBusy}
        <p class="composer-hint">正在生成，可以随时停止并保留已生成的部分。</p>
      {/if}
      <div class="composer-box" class:is-busy={busy}>
        <ComposerTextarea
          className="panel-input"
          bind:value={input}
          bind:element={inputEl}
          ariaLabel="给 Ice 发消息"
          placeholder={approval ? '请先确认或拒绝上面的操作' : '问问 Ice…（Enter 发送，Shift+Enter 换行）'}
          disabled={Boolean(approval)}
          busy={busy}
          minHeight={40}
          maxHeight={120}
          dataCompanionInput={true}
          onSubmit={() => void send()}
        />
        {#if turnBusy}
          <button
            type="button"
            class="composer-send is-stop"
            aria-label="停止生成"
            title="停止生成"
            disabled={stopRequested}
            onclick={() => void stop()}
          >
            <Icon name="stop" size={13} />
          </button>
        {:else}
          <button
            type="button"
            class="composer-send"
            aria-label="发送消息"
            title="发送（Enter）"
            disabled={!input.trim() || busy || Boolean(approval)}
            onclick={() => void send()}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        {/if}
      </div>
    </footer>
  </section>
</div>

<style>
  .panel-backdrop {
    width: 100%;
    height: 100%;
    padding: 6px;
    display: flex;
  }

  .panel-shell {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 20px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: var(--paper-2, var(--card, #fff));
    color: var(--ink, #1c2430);
    box-shadow: 0 24px 60px -24px rgba(16, 32, 54, 0.5), 0 4px 14px rgba(16, 32, 54, 0.12);
  }

  .panel-head {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 12px 12px 11px 14px;
    border-bottom: 1px solid var(--rule, rgba(0, 0, 0, 0.09));
    background: color-mix(in srgb, var(--card, #fff) 76%, transparent);
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
    flex: none;
  }

  .panel-head:active {
    cursor: grabbing;
  }

  .panel-avatar {
    display: grid;
    place-items: center;
    flex: none;
  }

  .panel-title-wrap {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .panel-title {
    font-size: 14.5px;
    font-weight: 750;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-subtitle {
    font-size: 11.5px;
    color: var(--ink-3, #667085);
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-subtitle.is-error {
    color: var(--danger, #b42318);
  }

  .panel-history-tag {
    flex: none;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.09));
    background: color-mix(in srgb, var(--card, #fff) 70%, transparent);
    color: var(--ink-3, #667085);
    font-size: 10.5px;
    font-weight: 650;
  }

  .panel-icon-btn {
    flex: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 9px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-2, #475467);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .panel-icon-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink, #1c2430) 6%, transparent);
    border-color: var(--rule, rgba(0, 0, 0, 0.08));
    color: var(--ink, #1c2430);
  }

  .panel-icon-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }

  .panel-icon-btn:focus-visible,
  .composer-send:focus-visible,
  .turn-btn:focus-visible,
  .suggestion-chip:focus-visible,
  .jump-latest:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 2px;
  }

  .panel-log-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .panel-log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 16px 14px 14px;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--ink, #1c2430) 18%, transparent) transparent;
  }

  .panel-welcome {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    padding: 18px 8px;
  }

  .welcome-mark {
    display: grid;
    place-items: center;
    margin-bottom: 2px;
  }

  .panel-welcome h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 750;
    letter-spacing: -0.01em;
  }

  .panel-welcome p {
    margin: 0;
    max-width: 300px;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2, #475467);
  }

  .welcome-suggestions {
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: min(300px, 100%);
    margin-top: 8px;
  }

  .suggestion-chip {
    width: 100%;
    padding: 9px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    background: color-mix(in srgb, var(--card, #fff) 78%, transparent);
    color: var(--ink, #1c2430);
    font-size: 12.5px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: border-color 140ms ease, background-color 140ms ease, transform 140ms ease;
  }

  .suggestion-chip:hover {
    background: var(--card, #fff);
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 28%, var(--rule, rgba(0, 0, 0, 0.1)));
    transform: translateY(-1px);
  }

  .turn-row {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
  }

  .user-row {
    justify-content: flex-end;
  }

  .user-bubble {
    max-width: 86%;
    padding: 9px 12px;
    border-radius: 15px 15px 4px 15px;
    background: color-mix(in srgb, var(--green-700, #1d6b4f) 11%, var(--card, #fff));
    border: 1px solid color-mix(in srgb, var(--green-700, #1d6b4f) 18%, transparent);
    color: var(--ink, #1c2430);
    font-size: 13.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .assistant-row {
    align-items: flex-start;
  }

  .assistant-avatar {
    flex: none;
    margin-top: 2px;
    display: grid;
    place-items: center;
  }

  .assistant-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .assistant-content {
    font-size: 13.5px;
    line-height: 1.65;
  }

  .thinking-line {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    color: var(--ink-2, #475467);
    padding: 5px 0;
  }

  .thinking-dots {
    display: inline-flex;
    gap: 3px;
  }

  .thinking-dots i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--green-700, #1d6b4f);
    animation: panel-dot 1.1s ease-in-out infinite;
  }

  .thinking-dots i:nth-child(2) {
    animation-delay: 140ms;
  }

  .thinking-dots i:nth-child(3) {
    animation-delay: 280ms;
  }

  .step-line {
    font-size: 11.5px;
    color: var(--ink-3, #667085);
    padding: 4px 8px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--ink, #1c2430) 4%, transparent);
    align-self: flex-start;
  }

  .turn-note {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    line-height: 1.45;
    padding: 7px 9px;
    border-radius: 10px;
  }

  .turn-note.is-stopped {
    background: color-mix(in srgb, var(--ink, #1c2430) 5%, transparent);
    color: var(--ink-2, #475467);
  }

  .turn-note.is-error {
    background: color-mix(in srgb, var(--danger, #b42318) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--danger, #b42318) 22%, transparent);
    color: var(--danger, #b42318);
  }

  .approval-slot {
    margin-top: 2px;
  }

  .turn-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .turn-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 9px;
    border-radius: 9px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    background: color-mix(in srgb, var(--card, #fff) 74%, transparent);
    color: var(--ink-2, #475467);
    font-size: 11.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .turn-btn:hover {
    background: var(--card, #fff);
    color: var(--ink, #1c2430);
  }

  .turn-btn.is-accent {
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 30%, transparent);
    color: var(--green-800, #14523d);
  }

  .jump-latest {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.12));
    background: color-mix(in srgb, var(--card, #fff) 92%, transparent);
    color: var(--ink-2, #475467);
    box-shadow: 0 10px 22px -12px rgba(16, 32, 54, 0.45);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    font-size: 11.5px;
    font-weight: 650;
    cursor: pointer;
  }

  .panel-composer {
    flex: none;
    padding: 8px 12px 12px;
    border-top: 1px solid var(--rule, rgba(0, 0, 0, 0.08));
    background: color-mix(in srgb, var(--card, #fff) 72%, transparent);
  }

  .composer-hint {
    margin: 0 2px 6px;
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-3, #667085);
  }

  .composer-hint.is-warn {
    color: var(--brass-ink, #7a4e08);
  }

  .composer-box {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    padding: 7px 7px 7px 11px;
    border-radius: 15px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.14));
    background: var(--card, #fff);
    box-shadow: inset 0 1px 2px rgba(16, 32, 54, 0.04);
    transition: border-color 140ms ease, box-shadow 140ms ease;
  }

  .composer-box:focus-within {
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 45%, var(--rule, rgba(0, 0, 0, 0.14)));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700, #1d6b4f) 10%, transparent);
  }

  .panel-composer :global(.panel-input) {
    flex: 1;
    min-width: 0;
    font-size: 13.5px;
    line-height: 1.5;
  }

  .composer-send {
    flex: none;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: 11px;
    border: 1px solid color-mix(in srgb, var(--green-700, #1d6b4f) 28%, transparent);
    background: var(--green-700, #1d6b4f);
    color: #fff;
    cursor: pointer;
    transition: filter 140ms ease, opacity 140ms ease, transform 140ms ease;
  }

  .composer-send:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  .composer-send:active:not(:disabled) {
    transform: scale(0.95);
  }

  .composer-send:disabled {
    opacity: 0.36;
    cursor: not-allowed;
  }

  .composer-send.is-stop {
    background: color-mix(in srgb, var(--danger, #b42318) 12%, var(--card, #fff));
    border-color: color-mix(in srgb, var(--danger, #b42318) 30%, transparent);
    color: var(--danger, #b42318);
  }

  @keyframes panel-dot {
    0%,
    100% {
      transform: translateY(0);
      opacity: 0.45;
    }
    50% {
      transform: translateY(-2px);
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .thinking-dots i,
    .suggestion-chip {
      animation: none !important;
      transition: none !important;
    }
  }
</style>