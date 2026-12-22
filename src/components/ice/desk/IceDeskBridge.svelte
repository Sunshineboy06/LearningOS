<script lang="ts">
  // Main-window owner of Ice desk conversations. Pet and panel windows only receive snapshots
  // and send intents; every chat turn, approval and abort stays inside the main window.
  import { onMount } from 'svelte';
  import {
    AiError,
    createChatSession,
    getChatSession,
    listChatMessages,
    listIceCapabilities,
    sendChatMessageStream,
    type ChatAttachment,
    type ChatContextSnapshot,
    type ChatSession,
    type IceConversationUsage,
    type IceDeskApproval,
    type IceDeskApprovalDecision,
    type IceDeskIntent,
    type IceDeskMotion,
    type IceDeskPatch,
    type IceDeskSnapshot,
    type IceDeskSurface,
    type IceDeskTurnPhase,
    type IceDeskTurnView,
    type IceUiEffect,
    type IceUiHandler,
    type IceUiReceipt,
    type SendChatMessageStreamParams
  } from '../../../lib';
  import { summarizeIceConversation } from '../chat/iceUsage';
  import {
    isDeskTauriWindow,
    listenDeskIntent,
    publishDeskPatch
  } from './deskTauri';

  type DeskSessionInput = NonNullable<Parameters<typeof createChatSession>[0]> & {
    origin?: 'ice';
    originContext?: ChatContextSnapshot;
  };
  type DeskSendParams = SendChatMessageStreamParams & {
    turnId?: string;
    contextSnapshot?: ChatContextSnapshot;
  };

  const DESK_CONTEXT: ChatContextSnapshot = {
    route: '#/ice',
    title: 'Ice 快捷对话'
  };

  let epoch = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  let seq = 0;
  let panelOpen = false;
  let surface: IceDeskSurface = 'page';
  let motion: IceDeskMotion = 'idle';
  let notice: IceDeskSnapshot['notice'];
  let sessionId: string | undefined;
  let sessionTitle: string | undefined;
  let activeTurn: IceDeskTurnView | undefined;
  let pendingApproval: IceDeskApproval | undefined;
  let usageSummary: IceConversationUsage | undefined;
  let lastAttachments: ChatAttachment[] = [];
  let approvalResolver: ((decision: IceDeskApprovalDecision) => void) | null = null;
  let approvalIdentity:
    | { approvalId: string; requestId: string; sessionId: string; turnId?: string }
    | null = null;
  let abortController: AbortController | null = null;
  let sending = false;
  let disposed = false;
  let textPatchTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingText = '';
  let lastTextPatchAt = 0;
  const seenRequests = new Set<string>();
  const requestOrder: string[] = [];
  const capabilityTitles = new Map<string, string>();

  function nextSeq(): number {
    seq += 1;
    return seq;
  }

  function buildSnapshot(atSeq: number): IceDeskSnapshot {
    return {
      epoch,
      seq: atSeq,
      surface,
      panelOpen,
      motion,
      ...(sessionId ? { sessionId } : {}),
      ...(sessionTitle ? { sessionTitle } : {}),
      ...(activeTurn ? { activeTurn: { ...activeTurn } } : {}),
      ...(pendingApproval ? { pendingApproval: { ...pendingApproval } } : {}),
      ...(usageSummary ? { usage: { ...usageSummary } } : {}),
      ...(notice ? { notice } : {})
    };
  }

  async function refreshUsageSummary(sid: string): Promise<void> {
    const rows = await listChatMessages(sid).catch(() => []);
    const next = summarizeIceConversation(
      rows.filter((row) => row.role === 'assistant').map((row) => row.turnMetrics)
    );
    usageSummary = next.turns > 0 ? next : undefined;
  }

  function sanitizeIntentAttachments(raw: unknown): ChatAttachment[] {
    if (!Array.isArray(raw)) return [];
    const out: ChatAttachment[] = [];
    for (const item of raw.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const value = item as Record<string, unknown>;
      if (value.kind !== 'file') continue;
      const name = typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 200) : undefined;
      const path = typeof value.workspacePath === 'string' && value.workspacePath.trim()
        ? value.workspacePath.trim().slice(0, 160)
        : undefined;
      const text = typeof value.text === 'string' ? value.text.slice(0, 60_000) : undefined;
      if (!name && !path && !text) continue;
      out.push({
        kind: 'file',
        mime: typeof value.mime === 'string' ? value.mime.slice(0, 100) : 'text/plain',
        ...(name ? { name } : {}),
        ...(path ? { workspacePath: path } : {}),
        ...(text ? { text } : {}),
        ...(typeof value.size === 'number' && Number.isFinite(value.size) ? { size: value.size } : {}),
        ...(value.truncated === true ? { truncated: true } : {})
      });
    }
    return out;
  }

  function reportPublishError(error: unknown): void {
    if (!disposed) console.warn('[ice-desk] 状态同步失败', error);
  }

  function publishFull(): Promise<void> {
    const atSeq = nextSeq();
    const patch: IceDeskPatch = {
      epoch,
      seq: atSeq,
      kind: 'snapshot',
      snapshot: buildSnapshot(atSeq)
    };
    return publishDeskPatch(patch).catch(reportPublishError);
  }

  function publishText(text: string): void {
    if (!panelOpen || !activeTurn || disposed) return;
    pendingText = text;
    if (textPatchTimer) return;
    const delay = Math.max(0, 100 - (Date.now() - lastTextPatchAt));
    textPatchTimer = setTimeout(() => {
      textPatchTimer = null;
      if (!panelOpen || !activeTurn || disposed) return;
      lastTextPatchAt = Date.now();
      const turn = activeTurn;
      const patch: IceDeskPatch = {
        epoch,
        seq: nextSeq(),
        kind: 'turn_text',
        sessionId: turn.sessionId,
        turnId: turn.turnId,
        text: pendingText
      };
      void publishDeskPatch(patch).catch(reportPublishError);
    }, delay);
  }

  function capabilityTitle(name: string | undefined): string {
    if (!name) return '';
    if (capabilityTitles.size === 0) {
      try {
        for (const cap of [...listIceCapabilities('ice'), ...listIceCapabilities('coach')]) {
          capabilityTitles.set(cap.name, cap.title);
        }
      } catch {
        // Capability lookup is optional; the step label still explains the request.
      }
    }
    return capabilityTitles.get(name) ?? '';
  }

  function waitForApproval(
    effect: IceUiEffect,
    signal: AbortSignal | undefined,
    turn: IceDeskTurnView
  ): Promise<IceUiReceipt> {
    return new Promise<IceUiReceipt>((resolve) => {
      const approvalId = crypto.randomUUID();
      const rawRequestId = effect.params?.requestId;
      const requestId =
        typeof rawRequestId === 'string' && rawRequestId.length > 0 && rawRequestId.length <= 120
          ? rawRequestId
          : `${turn.turnId}:${effect.target ?? 'effect'}`;
      const approval: IceDeskApproval = {
        approvalId,
        requestId,
        sessionId: turn.sessionId,
        turnId: turn.turnId,
        capability: effect.target || 'unknown',
        title: effect.stepLabel || capabilityTitle(effect.target) || '需要你的确认',
        ...(effect.stepLabel ? { stepLabel: effect.stepLabel } : {}),
        params:
          effect.params && typeof effect.params === 'object' && !Array.isArray(effect.params)
            ? effect.params
            : {}
      };

      let settled = false;
      const onAbort = () => {
        if (settled) return;
        if (approvalIdentity?.approvalId === approvalId) {
          approvalIdentity = null;
          approvalResolver = null;
          pendingApproval = undefined;
          if (!disposed) void publishFull();
        }
        settle({ approved: false, message: '已取消' });
      };
      function cleanup() {
        signal?.removeEventListener('abort', onAbort);
      }
      function settle(decision: IceDeskApprovalDecision) {
        if (settled) return;
        settled = true;
        cleanup();
        const approved = decision.approved === true;
        resolve(
          approved
            ? { ok: true, approved: true, scope: decision.scope }
            : { ok: false, approved: false, message: decision.message ?? '已拒绝' }
        );
      }

      if (signal?.aborted) {
        settle({ approved: false, message: '已取消' });
        return;
      }
      if (approvalResolver) {
        const previous = approvalResolver;
        approvalResolver = null;
        previous({ approved: false, message: '已被新的确认请求替换' });
      }
      pendingApproval = approval;
      approvalIdentity = {
        approvalId,
        requestId,
        sessionId: turn.sessionId,
        turnId: turn.turnId
      };
      approvalResolver = settle;
      motion = 'question';
      notice = panelOpen ? undefined : 'approval';
      if (!disposed) void publishFull();
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function makeUiHandler(
    turn: IceDeskTurnView,
    signal: AbortSignal | undefined
  ): IceUiHandler {
    return async (effect: IceUiEffect): Promise<IceUiReceipt> => {
      if (disposed) return { ok: false, message: '窗口已关闭' };
      switch (effect.type) {
        case 'request_authorization':
          return waitForApproval(effect, signal, turn);
        case 'toast':
          return { ok: true };
        case 'open_panel':
          if (!panelOpen) {
            panelOpen = true;
            surface = 'float';
            notice = undefined;
            void publishFull();
          }
          return { ok: true, visible: true };
        default:
          return {
            ok: false,
            message: '悬浮对话暂不支持操作主窗口页面，请在主窗口继续完成这一步。'
          };
      }
    };
  }

  async function createDeskSession(): Promise<ChatSession> {
    const input: DeskSessionInput = {
      title: '新对话',
      origin: 'ice',
      originContext: DESK_CONTEXT
    };
    return createChatSession(input);
  }

  async function runTurn(
    text: string,
    requestedSessionId: string | undefined,
    turnId: string,
    attachments: ChatAttachment[] = []
  ): Promise<void> {
    if (sending) return;
    sending = true;
    lastAttachments = attachments.slice();
    const controller = new AbortController();
    abortController = controller;
    pendingText = '';
    notice = undefined;
    pendingApproval = undefined;
    approvalIdentity = null;
    approvalResolver = null;

    try {
      const sid = requestedSessionId || (await createDeskSession()).id;
      sessionId = sid;
      if (!sessionTitle) sessionTitle = '新对话';
      activeTurn = {
        sessionId: sid,
        turnId,
        userText: text,
        assistantText: '',
        phase: 'waiting',
        startedAt: Date.now()
      };
      motion = 'think';
      if (disposed) return;
      await publishFull();

      let streamed = '';
      const turnRef = activeTurn;
      const params: DeskSendParams = {
        sessionId: sid,
        content: text,
        sourceMode: 'chat',
        signal: controller.signal,
        turnId,
        contextSnapshot: DESK_CONTEXT,
        ...(attachments.length ? { attachments } : {}),
        ice: {
          context: { page: 'ice', route: '#/ice', title: 'Ice' },
          ui: makeUiHandler(turnRef, controller.signal),
          onEvent: (event) => {
            if (disposed || controller.signal.aborted) return;
            if (event.type === 'step') {
              if (!activeTurn) return;
              activeTurn = { ...activeTurn, statusText: event.step.title };
              if (event.step.status === 'running') motion = 'tool';
              void publishFull();
            } else if (event.type === 'thinking' && activeTurn && !activeTurn.assistantText) {
              activeTurn = { ...activeTurn, statusText: '思考中…' };
              void publishFull();
            }
          }
        },
        onDelta: (_delta, full) => {
          if (disposed || controller.signal.aborted) return;
          streamed = full;
          if (!activeTurn) return;
          activeTurn = { ...activeTurn, assistantText: full, phase: 'streaming', statusText: undefined };
          if (motion !== 'talk') {
            motion = 'talk';
            void publishFull();
          }
          publishText(full);
        },
        onContextInfo: (info) => {
          if (disposed || controller.signal.aborted || !activeTurn) return;
          activeTurn = {
            ...activeTurn,
            contextTokens: info.promptTokens,
            contextWindow: info.contextWindow
          };
          void publishFull();
        },
        onMetrics: (metrics) => {
          if (disposed || controller.signal.aborted || !activeTurn) return;
          activeTurn = {
            ...activeTurn,
            ...(metrics.contextTokens !== undefined ? { contextTokens: metrics.contextTokens } : {}),
            ...(metrics.contextWindow !== undefined ? { contextWindow: metrics.contextWindow } : {}),
            turnMetrics: {
              ...(metrics.firstOutputMs !== undefined ? { firstOutputMs: metrics.firstOutputMs } : {}),
              totalMs: metrics.totalMs,
              modelCalls: metrics.modelCalls,
              toolCalls: metrics.toolCalls,
              succeededTools: metrics.succeededTools,
              failedTools: metrics.failedTools,
              cancelledTools: metrics.cancelledTools,
              ...(metrics.generationMs !== undefined ? { generationMs: metrics.generationMs } : {}),
              ...(metrics.contextTokens !== undefined ? { contextTokens: metrics.contextTokens } : {}),
              ...(metrics.contextWindow !== undefined ? { contextWindow: metrics.contextWindow } : {}),
              usage: metrics.usage
            }
          };
          void publishFull();
        },
        onTaskProgress: (status) => {
          if (disposed || controller.signal.aborted || !activeTurn) return;
          const nextStatus = status.trim().slice(0, 120);
          if (activeTurn.statusText === nextStatus && motion === 'tool') return;
          activeTurn = {
            ...activeTurn,
            statusText: nextStatus || undefined,
            phase: activeTurn.assistantText ? 'streaming' : 'waiting'
          };
          motion = 'tool';
          void publishFull();
        }
      };

      const result = await sendChatMessageStream(params);
      if (disposed) return;
      if (textPatchTimer) {
        clearTimeout(textPatchTimer);
        textPatchTimer = null;
      }
      const finalText = result?.content?.trim() ? result.content : streamed || activeTurn?.assistantText || '';
      activeTurn = {
        sessionId: sid,
        turnId,
        userText: text,
        assistantText: finalText,
        phase: 'done',
        ...(activeTurn?.startedAt ? { startedAt: activeTurn.startedAt } : {}),
        ...(activeTurn?.contextTokens !== undefined ? { contextTokens: activeTurn.contextTokens } : {}),
        ...(activeTurn?.contextWindow !== undefined ? { contextWindow: activeTurn.contextWindow } : {}),
        ...(result?.turnMetrics
          ? { turnMetrics: result.turnMetrics }
          : activeTurn?.turnMetrics
            ? { turnMetrics: activeTurn.turnMetrics }
            : {})
      };
      motion = 'done';
      notice = panelOpen ? undefined : 'done';
      const stored = await getChatSession(sid).catch(() => undefined);
      if (stored?.title) sessionTitle = stored.title;
      await refreshUsageSummary(sid);
      if (!disposed) await publishFull();
    } catch (error) {
      if (disposed) return;
      if (textPatchTimer) {
        clearTimeout(textPatchTimer);
        textPatchTimer = null;
      }
      const aborted =
        controller.signal.aborted ||
        (error instanceof AiError && error.code === 'aborted') ||
        (typeof error === 'object' &&
          error !== null &&
          ((error as { code?: unknown }).code === 'aborted' ||
            (error as { name?: unknown }).name === 'AbortError'));
      pendingApproval = undefined;
      approvalIdentity = null;
      approvalResolver = null;
      if (activeTurn) {
        if (aborted) {
          activeTurn = {
            ...activeTurn,
            phase: 'stopped',
            statusText: '已停止，保留已生成的部分'
          };
          motion = 'idle';
          notice = undefined;
        } else {
          const message = error instanceof Error ? error.message : String(error);
          activeTurn = {
            ...activeTurn,
            phase: 'error',
            statusText: message.slice(0, 200) || '回复失败，请重试'
          };
          motion = 'idle';
          notice = panelOpen ? undefined : 'error';
        }
      }
      await publishFull();
    } finally {
      if (abortController === controller) abortController = null;
      sending = false;
    }
  }

  function validDecision(decision: IceDeskApprovalDecision): boolean {
    if (!decision || typeof decision !== 'object') return false;
    if (decision.approved === true) return decision.scope === 'once' || decision.scope === 'session';
    if (decision.approved === false) {
      return (
        decision.message === undefined ||
        (typeof decision.message === 'string' && decision.message.length <= 500)
      );
    }
    return false;
  }

  function rememberRequest(id: string): boolean {
    if (seenRequests.has(id)) return false;
    seenRequests.add(id);
    requestOrder.push(id);
    if (requestOrder.length > 120) {
      const old = requestOrder.shift();
      if (old) seenRequests.delete(old);
    }
    return true;
  }

  function isCurrentTurn(sid: string, turnId: string): boolean {
    return Boolean(activeTurn && activeTurn.sessionId === sid && activeTurn.turnId === turnId);
  }

  async function handleIntent(intent: IceDeskIntent): Promise<void> {
    if (disposed || !intent || typeof intent !== 'object') return;
    switch (intent.type) {
      case 'open_panel':
        panelOpen = true;
        surface = 'float';
        notice = undefined;
        await publishFull();
        break;
      case 'close_panel':
        panelOpen = false;
        surface = 'page';
        notice = undefined;
        await publishFull();
        break;
      case 'new_session': {
        if (sending) return;
        sessionId = undefined;
        sessionTitle = undefined;
        activeTurn = undefined;
        pendingApproval = undefined;
        approvalIdentity = null;
        notice = undefined;
        usageSummary = undefined;
        lastAttachments = [];
        motion = 'idle';
        await publishFull();
        break;
      }
      case 'select_session': {
        if (sending) return;
        const stored = await getChatSession(intent.sessionId).catch(() => undefined);
        if (!stored || disposed) return;
        sessionId = stored.id;
        sessionTitle = stored.title;
        activeTurn = undefined;
        pendingApproval = undefined;
        approvalIdentity = null;
        notice = undefined;
        lastAttachments = [];
        await refreshUsageSummary(stored.id);
        motion = 'idle';
        await publishFull();
        break;
      }
      case 'send': {
        if (sending) return;
        const text = typeof intent.text === 'string' ? intent.text.trim() : '';
        if (!text || text.length > 12000) return;
        if (typeof intent.clientRequestId !== 'string' || !intent.clientRequestId) return;
        if (!rememberRequest(intent.clientRequestId)) return;
        const sid = typeof intent.sessionId === 'string' && intent.sessionId ? intent.sessionId : sessionId;
        if (sid && sessionId && sid !== sessionId) return;
        const turnId = crypto.randomUUID();
        const attachments = sanitizeIntentAttachments(intent.attachments);
        void runTurn(text, sid, turnId, attachments);
        break;
      }
      case 'stop': {
        if (!isCurrentTurn(intent.sessionId, intent.turnId)) return;
        if (approvalResolver) {
          const finish = approvalResolver;
          approvalResolver = null;
          approvalIdentity = null;
          pendingApproval = undefined;
          finish({ approved: false, message: '已停止' });
        }
        if (abortController) {
          abortsTurn(intent.sessionId, intent.turnId);
          abortController.abort();
        }
        break;
      }
      case 'retry': {
        if (sending) return;
        if (!isCurrentTurn(intent.sessionId, intent.turnId) || !activeTurn) return;
        if (activeTurn.phase !== 'stopped' && activeTurn.phase !== 'error') return;
        const text = activeTurn.userText;
        void runTurn(text, intent.sessionId, intent.turnId, lastAttachments.slice());
        break;
      }
      case 'resolve_approval': {
        const identity = approvalIdentity;
        const approval = pendingApproval;
        if (!identity || !approval || !approvalResolver) return;
        if (intent.approvalId !== identity.approvalId) return;
        if (intent.requestId !== identity.requestId) return;
        if (intent.sessionId !== identity.sessionId) return;
        if (identity.turnId && intent.turnId && intent.turnId !== identity.turnId) return;
        if (!validDecision(intent.decision)) return;
        const finish = approvalResolver;
        approvalResolver = null;
        approvalIdentity = null;
        pendingApproval = undefined;
        motion = 'tool';
        if (panelOpen) notice = undefined;
        void publishFull();
        finish(intent.decision);
        break;
      }
      default:
        break;
    }
  }

  function abortsTurn(sid: string, turnId: string): void {
    if (!isCurrentTurn(sid, turnId) || !activeTurn) return;
    activeTurn = { ...activeTurn, statusText: '正在停止…' };
    void publishFull();
  }

  onMount(() => {
    let active = true;
    const cleanups: Array<() => void> = [];
    if (isDeskTauriWindow()) {
      void (async () => {
        const off = await listenDeskIntent((intent) => {
          void handleIntent(intent);
        });
        if (!active) {
          off();
          return;
        }
        cleanups.push(off);
        await publishFull();
      })().catch((error) => {
        if (active) console.warn('[ice-desk] 初始化失败', error);
      });
    }
    return () => {
      active = false;
      disposed = true;
      if (textPatchTimer) clearTimeout(textPatchTimer);
      textPatchTimer = null;
      if (approvalResolver) {
        const finish = approvalResolver;
        approvalResolver = null;
        finish({ approved: false, message: '窗口已关闭' });
      }
      abortController?.abort();
      for (const cleanup of cleanups) cleanup();
    };
  });
</script>
