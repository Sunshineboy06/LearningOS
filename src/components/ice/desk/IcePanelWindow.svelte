<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import Icon from '../../Icon.svelte';
  import IceAvatar from '../avatar/IceAvatar.svelte';
  import type { IceAvatarState } from '../avatar/iceAvatarMachine';
  import IceAuthorizationCard from '../host/IceAuthorizationCard.svelte';
  import IceUsageLine from '../chat/IceUsageLine.svelte';
  import IceSessionUsage from '../chat/IceSessionUsage.svelte';
  import IceStepTrail from '../chat/IceStepTrail.svelte';
  import { formatTokenCount, formatUsageSeconds, summarizeIceConversation } from '../chat/iceUsage';
  import ComposerTextarea from '../../chat/ComposerTextarea.svelte';
  import SafeMarkdown from '../../SafeMarkdown.svelte';
  import StreamingMarkdown from '../../chat/StreamingMarkdown.svelte';
  import {
    deleteIceWorkspaceFile,
    getAiSettings,
    getModelTiers,
    importIceWorkspaceFile,
    listIceWorkspaceFiles,
    readIceWorkspaceBinary,
    readIceWorkspaceFile,
    resolveAiProvider
  } from '../../../lib';
  import ArtifactReview from '../../chat/ArtifactReview.svelte';
  import GeneratedFilePreview from '../../chat/GeneratedFilePreview.svelte';
  import { localSaveNotice, mimeForFileName, saveWorkspaceFileAs } from '../../chat/save-local';
  import type {
    ChatAttachment,
    IceDeskApprovalDecision,
    IceDeskIntent,
    IceDeskMotion,
    IceDeskPatch,
    IceDeskSnapshot,
    IceWorkspaceFile
  } from '../../../lib';
  import { applyIceDeskPatch } from './iceDeskState';
  import {
    fetchDeskSnapshot,
    isDeskTauriWindow,
    listenDeskPatch,
    onDeskWindowFocus,
    sendDeskIntent,
    startDeskWindowDrag,
    startDeskWindowResize,
    type DeskResizeDirection
  } from './deskTauri';

  const RESIZE_HANDLES: Array<{ direction: DeskResizeDirection; label: string }> = [
    { direction: 'North', label: '向上拖动调整窗口大小' },
    { direction: 'South', label: '向下拖动调整窗口大小' },
    { direction: 'West', label: '向左拖动调整窗口大小' },
    { direction: 'East', label: '向右拖动调整窗口大小' },
    { direction: 'NorthWest', label: '向左上拖动调整窗口大小' },
    { direction: 'NorthEast', label: '向右上拖动调整窗口大小' },
    { direction: 'SouthWest', label: '向左下拖动调整窗口大小' },
    { direction: 'SouthEast', label: '向右下拖动调整窗口大小' }
  ];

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
  let followFrame: number | null = null;
  let submitting = $state(false);
  let stopRequested = $state(false);
  let copied = $state(false);
  let stickToBottom = $state(true);
  let lastSubmittedText = '';
  let attachments = $state<ChatAttachment[]>([]);
  let uploadInput = $state<HTMLInputElement | null>(null);
  let uploadBusy = $state(false);
  let uploadError = $state('');
  let workspaceOpen = $state(false);
  let workspaceFiles = $state<IceWorkspaceFile[]>([]);
  let workspaceBusy = $state(false);
  let workspaceNotice = $state('');
  let previewPath = $state('');
  let historyOpen = $state(false);

  const historySections = $derived.by(() => {
    const list = snapshot?.history ?? [];
    const grouped = new Map<string, typeof list>();
    for (const item of list) {
      const label = item.group?.trim() ?? '';
      const bucket = grouped.get(label) ?? [];
      bucket.push(item);
      grouped.set(label, bucket);
    }
    return [...grouped.entries()].map(([label, items]) => ({ label, items }));
  });

  let turn = $derived(snapshot?.activeTurn);
  let panelUsage = $derived(
    snapshot?.usage ?? (turn?.turnMetrics ? summarizeIceConversation([turn.turnMetrics]) : null)
  );
  let approval = $derived(snapshot?.pendingApproval);
  let motion = $derived<IceDeskMotion>(snapshot?.motion ?? 'idle');
  let avatarState = $derived<IceAvatarState>(AVATAR_STATE[motion] ?? 'idle');
  let turnBusy = $derived(turn?.phase === 'waiting' || turn?.phase === 'streaming');
  // The waiting row stays short and constant; live step names live in the trail and header.
  let thinkingLabel = $derived(
    turn?.statusText === '正在停止…'
      ? '正在停止…'
      : turn?.phase === 'streaming'
        ? '正在生成…'
        : '正在思考…'
  );
  let busy = $derived(turnBusy || submitting);
  let title = $derived(snapshot?.sessionTitle?.trim() || 'Ice 快捷对话');
  let subtitle = $derived.by(() => {
    if (approval) return '等待你的确认';
    if (!turn) return snapshot?.messages?.length ? '继续这段对话' : (snapshot?.contextLabel || '有什么想快速问的？');
    if (turn.phase === 'waiting' || turn.phase === 'streaming') {
      if (turn.statusText === '正在停止…') return '正在停止…';
      if ((turn.steps?.length ?? 0) > 0) return '正在处理…';
      return turn.phase === 'streaming' ? '正在生成…' : '正在思考…';
    }
    if (turn.phase === 'stopped') return turn.statusText || '已停止';
    if (turn.phase === 'error') return '未完成';
    return '已完成';
  });
  let canRetry = $derived(turn?.phase === 'stopped' || turn?.phase === 'error');
  let hasText = $derived(Boolean(turn?.assistantText.trim()));
  let usageLive = $derived(turnBusy && !turn?.turnMetrics);
  let usageNow = $state(Date.now());
  $effect(() => {
    if (!usageLive) return;
    usageNow = Date.now();
    const timer = setInterval(() => {
      usageNow = Date.now();
    }, 500);
    return () => clearInterval(timer);
  });
  let usageLiveText = $derived(
    usageLive && turn?.startedAt !== undefined
      ? formatUsageSeconds(Math.max(0, usageNow - turn.startedAt))
      : ''
  );
  let hasSessionUsage = $derived(
    usageLive ||
      Boolean(turn && turn.contextTokens !== undefined) ||
      Boolean(
        panelUsage &&
          (panelUsage.totalTokens !== undefined ||
            panelUsage.contextTokens !== undefined ||
            panelUsage.outputTokensPerSec !== undefined)
      )
  );
  let usageSummaryHint = $derived.by(() => {
    if (usageLiveText) return '';
    if (panelUsage?.totalTokens !== undefined) {
      return `共 ${formatTokenCount(panelUsage.totalTokens)}`;
    }
    const ctxTokens = turn?.contextTokens ?? panelUsage?.contextTokens;
    const ctxWindow = turn?.contextWindow ?? panelUsage?.contextWindow;
    if (ctxTokens !== undefined && ctxWindow && ctxWindow > 0) {
      return `上下文 ${Math.min(999, Math.round((ctxTokens / ctxWindow) * 100))}%`;
    }
    if (ctxTokens !== undefined) {
      return `上下文 ${formatTokenCount(ctxTokens)}`;
    }
    return '';
  });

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
    if (approval) return;
    historyOpen = false;
    submitting = false;
    stopRequested = false;
    input = '';
    attachments = [];
    uploadError = '';
    copied = false;
    stickToBottom = true;
    try {
      await sendDeskIntent({ type: 'new_session' });
    } catch {
      // Ignore IPC failures.
    }
    await focusInput();
  }

  async function selectHistorySession(sessionId: string) {
    if (approval) return;
    historyOpen = false;
    submitting = false;
    stopRequested = false;
    try {
      await sendDeskIntent({ type: 'select_session', sessionId });
    } catch {
      // Ignore IPC failures.
    }
    await focusInput();
  }

  function historyStamp(ts: number): string {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatFileSize(size: number | undefined): string {
    if (size === undefined || !Number.isFinite(size) || size < 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function refreshWorkspaceFiles() {
    try {
      workspaceFiles = await listIceWorkspaceFiles();
    } catch {
      // Workspace listing is optional when storage is still initializing.
    }
  }

  async function pickFiles(event: Event) {
    const target = event.currentTarget as HTMLInputElement;
    const files = Array.from(target.files ?? []);
    target.value = '';
    if (busy || uploadBusy) return;
    uploadBusy = true;
    uploadError = '';
    workspaceNotice = '';
    try {
      for (const file of files.slice(0, 4)) {
        if (attachments.length >= 4) {
          uploadError = '一次最多附带 4 个文件';
          break;
        }
        try {
          const uploaded = await importIceWorkspaceFile(file);
          attachments = [
            ...attachments,
            {
              kind: 'file',
              mime: uploaded.mime,
              name: uploaded.name,
              size: uploaded.size,
              workspacePath: uploaded.path,
              text: uploaded.text.slice(0, 20_000),
              ...(uploaded.truncated ? { truncated: true } : {})
            }
          ];
          if (uploaded.truncated) {
            workspaceNotice = `${uploaded.name} 内容较长，已截取前 ${uploaded.text.length} 字保存到工作区`;
          }
        } catch (err) {
          uploadError = err instanceof Error && err.message.trim() ? err.message : '文件读取失败';
        }
      }
      await refreshWorkspaceFiles();
    } finally {
      uploadBusy = false;
    }
  }

  async function toggleWorkspace() {
    workspaceOpen = !workspaceOpen;
    workspaceNotice = '';
    if (workspaceOpen) await refreshWorkspaceFiles();
  }

  async function downloadWorkspaceFile(path: string) {
    try {
      const text = await readIceWorkspaceFile(path);
      let bytes: Uint8Array | string = text ?? '';
      let mime = mimeForFileName(path);
      let exists = text !== null;
      if (!exists) {
        const binary = await readIceWorkspaceBinary(path);
        if (binary) {
          bytes = binary.bytes;
          mime = binary.mime || mime;
          exists = true;
        }
      }
      if (!exists) {
        workspaceNotice = '文件已不在工作区中';
        await refreshWorkspaceFiles();
        return;
      }
      const result = await saveWorkspaceFileAs(path, bytes, path, mime);
      const notice = localSaveNotice(result);
      if (notice) workspaceNotice = notice;
    } catch (err) {
      workspaceNotice = err instanceof Error && err.message.trim() ? err.message : '保存文件失败';
    }
  }

  async function removeWorkspaceFile(path: string) {
    if (workspaceBusy) return;
    workspaceBusy = true;
    try {
      if (await deleteIceWorkspaceFile(path)) {
        attachments = attachments.filter((item) => item.workspacePath !== path);
        workspaceNotice = `已删除 ${path}`;
      }
      await refreshWorkspaceFiles();
    } catch (err) {
      workspaceNotice = err instanceof Error && err.message.trim() ? err.message : '删除文件失败';
    } finally {
      workspaceBusy = false;
    }
  }

  async function send(override?: string) {
    const usingOverride = typeof override === 'string';
    const rawText = (override ?? input).trim();
    const hasAttachments = usingOverride ? false : attachments.length > 0;
    if ((!rawText && !hasAttachments) || busy || approval) return;
    const text = rawText || '请阅读并处理我上传的文件';
    const sentAttachments = usingOverride ? [] : attachments.slice();
    const clientRequestId = crypto.randomUUID();
    lastSubmittedText = text;
    submitting = true;
    stopRequested = false;
    copied = false;
    stickToBottom = true;
    if (!usingOverride) {
      input = '';
      attachments = [];
      uploadError = '';
    }
    try {
      await sendDeskIntent({
        type: 'send',
        text,
        ...(snapshot?.sessionId ? { sessionId: snapshot.sessionId } : {}),
        ...(sentAttachments.length ? { attachments: sentAttachments } : {}),
        clientRequestId
      });
    } catch {
      submitting = false;
      if (!usingOverride) {
        input = rawText;
        attachments = sentAttachments;
      }
      return;
    }
    setTimeout(() => {
      if (snapshot?.activeTurn?.userText.trim() !== text) submitting = false;
    }, 1800);
  }

  function currentModelName(): string {
    try {
      const tiers = getModelTiers();
      const strongModel = tiers.strongModel?.trim();
      if (strongModel) return strongModel;
      const provider = resolveAiProvider(tiers.strong || undefined, tiers.strong ? undefined : 'chat');
      if (provider?.model?.trim()) return provider.model.trim();
      return getAiSettings()?.model?.trim() ?? '';
    } catch {
      return '';
    }
  }

  function priorUserText(
    list: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }> | undefined,
    index: number
  ): string {
    if (!list) return '';
    for (let i = index - 1; i >= 0; i -= 1) {
      if (list[i]?.role === 'user') return list[i].content;
    }
    return '';
  }

  async function syncDeskTurn() {
    try {
      replaceSnapshot(await fetchDeskSnapshot());
    } catch {
      // A later push or the next idle check can recover a missed update.
    }
  }

  async function stop() {
    if (!turn || !turnBusy || stopRequested) return;
    stopRequested = true;
    try {
      await sendDeskIntent({ type: 'stop', sessionId: turn.sessionId, turnId: turn.turnId });
      await syncDeskTurn();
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

  function onResizePointerDown(event: PointerEvent, direction: DeskResizeDirection) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    void startDeskWindowResize(direction).catch(() => {});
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

  function scheduleFollowLatest() {
    if (followFrame !== null) return;
    followFrame = requestAnimationFrame(() => {
      followFrame = null;
      if (!stickToBottom) return;
      const el = logEl;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  function cancelFollowLatest() {
    if (followFrame === null) return;
    cancelAnimationFrame(followFrame);
    followFrame = null;
  }

  $effect(() => {
    void turn?.assistantText;
    void turn?.phase;
    void approval?.approvalId;
    void snapshot?.sessionId;
    void snapshot?.messages?.length;
    if (!stickToBottom) return;
    scheduleFollowLatest();
  });

  onDestroy(() => {
    cancelFollowLatest();
  });

  $effect(() => {
    if (!submitting) return;
    if (snapshot?.activeTurn?.userText.trim() === lastSubmittedText) {
      submitting = false;
    }
    if (snapshot?.activeTurn?.phase === 'error') submitting = false;
  });

  $effect(() => {
    if (!turnBusy) {
      stopRequested = false;
      return;
    }
    if (!stopRequested) return;
    // Sending the intent only acknowledges transport, not cancellation.
    const retry = setTimeout(() => {
      stopRequested = false;
      void syncDeskTurn();
    }, 2500);
    return () => clearTimeout(retry);
  });

  $effect(() => {
    if (!turnBusy || !isDeskTauriWindow()) return;
    // Restart on each patch. Text can still stream after a full snapshot was lost.
    void snapshot?.seq;
    const poll = setInterval(() => void syncDeskTurn(), 5000);
    return () => clearInterval(poll);
  });

  $effect(() => {
    if (turn?.phase === 'done') {
      void refreshWorkspaceFiles();
    }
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
      <button
        type="button"
        class="panel-history-btn"
        class:is-open={historyOpen}
        aria-label="历史对话"
        aria-expanded={historyOpen}
        aria-controls="ice-panel-history"
        title="查看历史对话"
        onclick={() => (historyOpen = !historyOpen)}
      >
        <Icon name="timeline" size={13} />
        <span>历史</span>
      </button>
      <button
        type="button"
        class="panel-icon-btn"
        aria-label="开始新对话"
        title="新对话"
        disabled={Boolean(approval)}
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

    {#if snapshot?.contextLabel}
      <div class="panel-context" title={snapshot.contextLabel} data-ice-desk-context>
        <Icon name="note" size={12} />
        <span>{snapshot.contextLabel}</span>
      </div>
    {/if}

    <div class="panel-log-wrap">
      {#if historyOpen}
        <div id="ice-panel-history" class="panel-history" role="region" aria-label="历史对话">
          <div class="panel-history-head">
            <strong>历史对话</strong>
            <button type="button" class="panel-history-close" aria-label="关闭历史对话" onclick={() => (historyOpen = false)}>
              <Icon name="close" size={12} />
            </button>
          </div>
          {#if !snapshot?.history?.length}
            <p class="panel-history-empty">还没有历史对话</p>
          {:else}
            {#each historySections as section (section.label)}
              {#if section.label}
                <div class="panel-history-group">{section.label}</div>
              {/if}
              <ul class="panel-history-list">
                {#each section.items as item (item.id)}
                  <li>
                    <button
                      type="button"
                      class="panel-history-item"
                      class:is-current={snapshot.sessionId === item.id}
                      disabled={Boolean(approval)}
                      onclick={() => void selectHistorySession(item.id)}
                    >
                      <span class="panel-history-title">{item.title || '未命名对话'}</span>
                      <span class="panel-history-meta">{historyStamp(item.updatedAt)}{snapshot.sessionId === item.id ? ' · 当前' : ''}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/each}
          {/if}
        </div>
      {/if}
      <div class="panel-log" bind:this={logEl} onscroll={onLogScroll}>
        {#if !turn && !(snapshot?.messages?.length)}
          <div class="panel-welcome">
            <div class="welcome-mark" aria-hidden="true">
              <IceAvatar state="idle" size={52} name="Ice" decorative />
            </div>
            <h2>嗨，我是 Ice</h2>
            <p>有什么想快速问的，直接告诉我。</p>
            <div class="welcome-suggestions">
              {#each SUGGESTIONS as suggestion (suggestion)}
                <button type="button" class="suggestion-chip" onclick={() => useSuggestion(suggestion)}>
                  {suggestion}
                </button>
              {/each}
            </div>
          </div>
        {:else}
          {#each snapshot?.messages ?? [] as msg, msgIndex (msg.id)}
            <div class="turn-row" class:user-row={msg.role === 'user'} class:assistant-row={msg.role === 'assistant'}>
              {#if msg.role === 'user'}
                <div class="bubble user-bubble">{msg.content}</div>
              {:else}
                <div class="assistant-avatar" aria-hidden="true">
                  <IceAvatar state="idle" size={26} name="Ice" decorative />
                </div>
                <div class="assistant-body">
                  <div class="assistant-content">
                    <SafeMarkdown source={msg.content} compact={true} diagrams={true} />
                  </div>
                  <ArtifactReview
                    request={priorUserText(snapshot?.messages, msgIndex)}
                    reply={msg.content}
                    busy={busy}
                    failed={msg.status === 'failed' || msg.status === 'cancelled'}
                    onOpenFile={(path) => (previewPath = path)}
                    onContinue={(prompt) => void send(prompt)}
                  />
                </div>
              {/if}
            </div>
          {/each}
          {#if turn}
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
                  <span class="thinking-text">{thinkingLabel}</span>
                </div>
              {/if}

              {#if (turn.steps?.length ?? 0) > 0 || turn.reasoning?.trim()}
                <IceStepTrail
                  steps={turn.steps ?? []}
                  reasoning={turn.reasoning ?? ''}
                  running={turnBusy}
                />
              {/if}

              {#if turn.assistantText.trim()}
                <ArtifactReview
                  request={turn.userText}
                  reply={turn.assistantText}
                  steps={turn.steps ?? []}
                  model={currentModelName()}
                  busy={busy}
                  failed={turn.phase === 'error' || turn.phase === 'stopped'}
                  onOpenFile={(path) => (previewPath = path)}
                  onContinue={(prompt) => void send(prompt)}
                />
              {/if}

              {#if turnBusy || turn.turnMetrics || turn.contextTokens !== undefined}
                <div class="panel-usage">
                  <IceUsageLine
                    metrics={turn.turnMetrics}
                    live={turnBusy && !turn?.turnMetrics}
                    startedAt={turn.startedAt}
                    timingOnly
                    hideBreakdown={(turn.steps?.length ?? 0) > 0}
                  />
                </div>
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
      {#if attachments.length > 0}
        <div class="panel-attachments" aria-label="待发送文件">
          {#each attachments as file, i (file.workspacePath ?? `${file.name ?? 'file'}-${i}`)}
            <span class="panel-file-chip" title={file.workspacePath ?? file.name ?? '文件'}>
              <Icon name="folder" size={11} />
              <span class="panel-file-name">{file.name ?? file.workspacePath ?? '文件'}</span>
              {#if file.truncated}<span class="panel-file-tag">已截断</span>{/if}
              <button
                type="button"
                aria-label="移除文件"
                disabled={busy}
                onclick={() => (attachments = attachments.filter((_, index) => index !== i))}
              >
                <Icon name="close" size={10} />
              </button>
            </span>
          {/each}
        </div>
      {/if}
      {#if uploadError}
        <p class="composer-hint is-error" role="alert">{uploadError}</p>
      {/if}
      {#if workspaceOpen}
        <section class="panel-workspace" aria-label="Ice 文件工作区" data-ice-workspace>
          <header class="panel-workspace-head">
            <strong>文件工作区</strong>
            <span>先保存在 Ice 工作区，打开后可另存到本地或资料库</span>
            <button type="button" class="panel-workspace-close" aria-label="关闭文件工作区" onclick={() => (workspaceOpen = false)}>
              <Icon name="close" size={11} />
            </button>
          </header>
          {#if workspaceNotice}<p class="panel-workspace-notice" role="status">{workspaceNotice}</p>{/if}
          {#if workspaceFiles.length === 0}
            <p class="panel-workspace-empty">还没有文件。点击上传按钮添加资料，或让 Ice 生成文件。</p>
          {:else}
            <ul class="panel-workspace-list">
              {#each workspaceFiles as file (file.path)}
                <li class="panel-workspace-item">
                  <span class="panel-workspace-name" title={file.path}>{file.path}</span>
                  <span class="panel-workspace-size">{formatFileSize(file.size)}</span>
                  <button type="button" class="panel-workspace-btn" onclick={() => (previewPath = file.path)}>打开</button>
                  <button type="button" class="panel-workspace-btn" title="弹出保存对话框，选择电脑上的保存位置" onclick={() => void downloadWorkspaceFile(file.path)}>另存为…</button>
                  <button
                    type="button"
                    class="panel-workspace-btn is-danger"
                    disabled={workspaceBusy}
                    onclick={() => void removeWorkspaceFile(file.path)}
                  >删除</button>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
      <div class="composer-box" class:is-busy={busy}>
        <input
          bind:this={uploadInput}
          type="file"
          accept=".pdf,.docx,.pptx,.ppt,.xlsx,.csv,.tsv,.txt,.md,.markdown,.html,.htm,.json,.py,.ts,.tsx,.js,.mjs,.jsx,.css,.xml,.yaml,.yml,.sql,.log,.tex,text/*,application/pdf"
          multiple
          hidden
          onchange={pickFiles}
        />
        <button
          type="button"
          class="composer-tool"
          aria-label="上传文件"
          title="上传文件（PDF / Word / PPT / Excel / 文本 / 代码）"
          disabled={busy || Boolean(approval) || uploadBusy}
          onclick={() => uploadInput?.click()}
        >
          <Icon name="upload" size={14} />
        </button>
        <button
          type="button"
          class="composer-tool"
          class:is-active={workspaceOpen}
          aria-label="文件工作区"
          title="文件工作区（上传与生成的文件）"
          aria-expanded={workspaceOpen}
          disabled={Boolean(approval)}
          onclick={() => void toggleWorkspace()}
        >
          <Icon name="folder" size={14} />
        </button>
        <ComposerTextarea
          className="panel-input"
          bind:value={input}
          bind:element={inputEl}
          ariaLabel="给 Ice 发消息"
          placeholder={approval ? '请先确认或拒绝上面的操作' : '问问 Ice…（Enter 发送）'}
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
            disabled={(!input.trim() && attachments.length === 0) || busy || Boolean(approval)}
            onclick={() => void send()}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        {/if}
      </div>
      {#if hasSessionUsage}
        <div class="panel-session-usage" data-ice-session-usage-bar>
          <details class="usage-fold" data-usage-fold>
            <summary class="usage-fold-summary">
              <span class="usage-fold-label">用量</span>
              {#if usageLiveText}
                <span class="usage-fold-live" data-usage-fold-live><span class="usage-fold-dot" aria-hidden="true"></span>生成中 · 已用时 {usageLiveText}</span>
              {:else if usageSummaryHint}
                <span class="usage-fold-hint">{usageSummaryHint}</span>
              {/if}
              <span class="usage-fold-caret" aria-hidden="true"><Icon name="chevron-down" size={11} /></span>
            </summary>
            <div class="usage-fold-body">
              <IceSessionUsage
                usage={panelUsage}
                liveContext={turn && turn.contextTokens !== undefined
                  ? { promptTokens: turn.contextTokens, contextWindow: turn.contextWindow }
                  : null}
                live={turnBusy && !turn?.turnMetrics}
                startedAt={turn?.startedAt}
              />
            </div>
          </details>
        </div>
      {/if}
    </footer>
  </section>
  {#each RESIZE_HANDLES as handle (handle.direction)}
    <button
      type="button"
      class="panel-resize resize-{handle.direction.toLowerCase()}"
      tabindex="-1"
      aria-label={handle.label}
      title="拖动调整窗口大小（范围有限）"
      onpointerdown={(event) => onResizePointerDown(event, handle.direction)}
    ></button>
  {/each}
</div>

{#if previewPath}
  <GeneratedFilePreview path={previewPath} live={busy} onClose={() => (previewPath = '')} />
{/if}

<style>
  .panel-backdrop {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 6px;
    display: flex;
  }

  .panel-shell {
    position: relative;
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
    box-shadow: none;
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

  .panel-usage {
    margin-top: 2px;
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

  .panel-history-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px;
    border-radius: 999px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    background: color-mix(in srgb, var(--card, #fff) 70%, transparent);
    color: var(--ink-2, #475467);
    font-size: 10.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
  }

  .panel-history-btn:hover,
  .panel-history-btn.is-open {
    background: var(--green-wash, #e9f5ef);
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 28%, var(--rule));
    color: var(--green-800, #14523d);
  }

  .panel-history-btn:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 2px;
  }

  .panel-context {
    flex: none;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 14px;
    border-bottom: 1px solid var(--rule, rgba(0, 0, 0, 0.07));
    background: color-mix(in srgb, var(--green-wash, #e9f5ef) 42%, var(--card, #fff));
    color: var(--ink-2, #475467);
    font-size: 11px;
    line-height: 1.4;
  }

  .panel-context span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-history {
    position: absolute;
    z-index: 8;
    top: 0;
    left: 8px;
    right: 8px;
    max-height: min(330px, 62%);
    overflow-y: auto;
    padding: 8px;
    border-radius: 14px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    background: var(--card, #fff);
    box-shadow: 0 18px 38px -18px rgba(16, 32, 54, 0.45);
  }

  .panel-history-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 2px 5px;
  }

  .panel-history-head strong {
    font-size: 12px;
    color: var(--ink, #1c2430);
  }

  .panel-history-close {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-3, #667085);
    cursor: pointer;
  }

  .panel-history-close:hover {
    background: var(--green-wash, #e9f5ef);
    color: var(--ink, #1c2430);
  }

  .panel-history-empty {
    margin: 4px 2px 2px;
    font-size: 11.5px;
    color: var(--ink-3, #667085);
  }

  .panel-history-group {
    margin: 8px 2px 4px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--ink-3, #667085);
  }

  .panel-history-group:first-child {
    margin-top: 2px;
  }

  .panel-history-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .panel-history-item {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 6px 8px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .panel-history-item:hover:not(:disabled),
  .panel-history-item.is-current {
    background: var(--paper-2, #f7f8fa);
    border-color: var(--rule, rgba(0, 0, 0, 0.08));
  }

  .panel-history-item:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .panel-history-title {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink, #1c2430);
  }

  .panel-history-meta {
    font-size: 10.5px;
    color: var(--ink-3, #667085);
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
    font-family: var(--font-talk);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .panel-welcome p {
    margin: 0;
    max-width: 300px;
    font-family: var(--font-talk);
    font-size: 13px;
    line-height: 1.65;
    letter-spacing: 0.02em;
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
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-2, #475467);
    padding: 5px 0;
  }

  .thinking-text {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .thinking-dots {
    flex: none;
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

  .composer-hint.is-error {
    color: var(--danger, #b42318);
  }

  .panel-attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
    max-height: 60px;
    overflow-y: auto;
  }

  .panel-file-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 3px 4px 3px 8px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    border-radius: 10px;
    background: var(--paper-2, #f7f8fa);
    color: var(--ink-2, #475467);
    font-size: 11px;
    line-height: 1.5;
  }

  .panel-file-chip > :global(svg) {
    flex: none;
    color: var(--green-700, #1d6b4f);
  }

  .panel-file-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-file-tag {
    flex: none;
    padding: 0 4px;
    border-radius: 99px;
    background: var(--warn-wash, #fff4e5);
    color: var(--warn, #b45309);
    font-size: 9.5px;
  }

  .panel-file-chip button {
    flex: none;
    width: 17px;
    height: 17px;
    display: inline-grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-3, #667085);
    cursor: pointer;
  }

  .panel-file-chip button:hover:not(:disabled) {
    background: var(--green-wash, #e9f5ef);
    color: var(--ink, #1c2430);
  }

  .panel-workspace {
    margin-bottom: 7px;
    padding: 6px 8px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    border-radius: 11px;
    background: var(--paper-2, #f7f8fa);
    max-height: 140px;
    overflow-y: auto;
  }

  .panel-workspace-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .panel-workspace-head strong {
    flex: none;
    font-size: 11.5px;
    color: var(--ink, #1c2430);
  }

  .panel-workspace-head span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    color: var(--ink-3, #667085);
  }

  .panel-workspace-close {
    flex: none;
    width: 19px;
    height: 19px;
    display: inline-grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-3, #667085);
    cursor: pointer;
  }

  .panel-workspace-close:hover {
    background: var(--green-wash, #e9f5ef);
    color: var(--ink, #1c2430);
  }

  .panel-workspace-notice {
    margin: 4px 0 0;
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--warn, #b45309);
    overflow-wrap: anywhere;
  }

  .panel-workspace-empty {
    margin: 5px 0 1px;
    font-size: 10.5px;
    line-height: 1.45;
    color: var(--ink-3, #667085);
  }

  .panel-workspace-list {
    list-style: none;
    margin: 5px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .panel-workspace-item {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding-top: 3px;
    border-top: 1px dashed var(--rule, rgba(0, 0, 0, 0.08));
  }

  .panel-workspace-name {
    flex: 1 1 60px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--ink, #1c2430);
  }

  .panel-workspace-size {
    flex: none;
    font-size: 10px;
    color: var(--ink-3, #667085);
  }

  .panel-workspace-btn {
    flex: none;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.1));
    border-radius: 6px;
    background: var(--card, #fff);
    color: var(--ink-2, #475467);
    padding: 1px 5px;
    font: inherit;
    font-size: 10px;
    cursor: pointer;
  }

  .panel-workspace-btn:hover:not(:disabled) {
    border-color: var(--green-700, #1d6b4f);
    color: var(--green-800, #14523d);
  }

  .panel-workspace-btn.is-danger:hover:not(:disabled) {
    border-color: var(--danger, #b42318);
    color: var(--danger, #b42318);
  }

  .panel-workspace-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .composer-box {
    display: flex;
    align-items: flex-end;
    gap: 4px;
    padding: 6px 6px 6px 6px;
    border-radius: 16px;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.14));
    background: var(--card, #fff);
    box-shadow: inset 0 1px 2px rgba(16, 32, 54, 0.04), 0 1px 2px rgba(16, 32, 54, 0.04);
    transition: border-color 140ms ease, box-shadow 140ms ease;
  }

  .composer-box:focus-within {
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 62%, var(--rule, rgba(0, 0, 0, 0.14)));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700, #1d6b4f) 10%, transparent), 0 1px 2px rgba(16, 32, 54, 0.04);
  }

  .panel-composer :global(.panel-input) {
    flex: 1;
    min-width: 0;
    font-size: 13.5px;
    line-height: 1.5;
    padding: 8px 2px;
  }

  .composer-tool {
    flex: none;
    width: 32px;
    height: 34px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-3, #667085);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .composer-tool:hover:not(:disabled),
  .composer-tool.is-active {
    background: var(--green-wash, #e9f5ef);
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 20%, transparent);
    color: var(--green-800, #14523d);
  }

  .composer-tool:focus-visible,
  .composer-send:focus-visible {
    outline: 2px solid var(--green-700, #1d6b4f);
    outline-offset: 1px;
  }

  .composer-tool:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .panel-session-usage {
    display: flex;
    justify-content: flex-start;
    min-width: 0;
    margin-top: 6px;
    padding: 0 2px;
  }

  .usage-fold {
    min-width: 0;
    max-width: 100%;
  }

  .usage-fold-summary {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    line-height: 1.55;
    color: var(--ink-3, #667085);
    cursor: pointer;
    list-style: none;
    user-select: none;
  }

  .usage-fold-summary::-webkit-details-marker { display: none; }
  .usage-fold-summary:hover { background: var(--paper-2, #f7f8fa); color: var(--ink-2, #475467); }
  .usage-fold-summary:focus-visible { outline: 2px solid var(--green-700, #1d6b4f); outline-offset: 1px; }
  .usage-fold[open] .usage-fold-summary { color: var(--ink-2, #475467); }
  .usage-fold-label { font-weight: 600; }
  .usage-fold-hint { color: var(--ink-3, #667085); font-variant-numeric: tabular-nums; }
  .usage-fold-caret { display: inline-flex; align-items: center; opacity: 0.65; transition: transform 140ms ease; }
  .usage-fold[open] .usage-fold-caret { transform: rotate(180deg); }
  .usage-fold-live {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--green-700, #1d6b4f);
    font-weight: 600;
    white-space: nowrap;
  }
  .usage-fold-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--green-700, #1d6b4f);
    animation: usage-fold-pulse 1.1s ease-in-out infinite;
  }
  .usage-fold-body { padding-top: 3px; }

  @keyframes usage-fold-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .usage-fold-dot { animation: none; }
  }

  .composer-send {
    flex: none;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    padding: 0;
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

  .panel-resize {
    position: absolute;
    z-index: 5;
    padding: 0;
    border: 0;
    background: transparent;
    touch-action: none;
    -webkit-appearance: none;
    appearance: none;
  }

  .resize-north,
  .resize-south {
    left: 18px;
    right: 18px;
    height: 9px;
    cursor: ns-resize;
  }

  .resize-north {
    top: 0;
  }

  .resize-south {
    bottom: 0;
  }

  .resize-west,
  .resize-east {
    top: 18px;
    bottom: 18px;
    width: 9px;
    cursor: ew-resize;
  }

  .resize-west {
    left: 0;
  }

  .resize-east {
    right: 0;
  }

  .resize-northwest,
  .resize-northeast,
  .resize-southwest,
  .resize-southeast {
    width: 18px;
    height: 18px;
  }

  .resize-northwest {
    top: 0;
    left: 0;
    cursor: nwse-resize;
  }

  .resize-southeast {
    right: 0;
    bottom: 0;
    cursor: nwse-resize;
  }

  .resize-northeast {
    top: 0;
    right: 0;
    cursor: nesw-resize;
  }

  .resize-southwest {
    bottom: 0;
    left: 0;
    cursor: nesw-resize;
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