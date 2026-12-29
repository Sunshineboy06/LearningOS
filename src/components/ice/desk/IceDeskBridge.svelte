<script lang="ts">
  import { iceCue, approvalCue } from '../../../iceVoiceEvents';
  // Main-window owner of Ice desk conversations. Pet and panel windows only receive snapshots
  // and send intents; every chat turn, approval and abort stays inside the main window.
  import { onMount } from 'svelte';
  import {
    AiError,
    createChatSession,
    describeChatSessionGroup,
    getChatSession,
    getIcePageContext,
    getIceUiHandler,
    listChatFolders,
    listChatMessages,
    listChatSessions,
    listSpaces,
    listIceCapabilities,
    onChatChanged,
    sendChatMessageStream,
    type AiContextHint,
    type ChatAttachment,
    type ChatContextSnapshot,
    type ChatSession,
    type IcePageContext,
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
    type IceToolStep,
    type IceUiEffect,
    type IceUiHandler,
    type IceUiReceipt,
    type SendChatMessageStreamParams
  } from '../../../lib';
  import { summarizeIceConversation } from '../chat/iceUsage';
  import { mergeIceStep } from '../chat/iceSteps';
  import {
    findInterruptedDeskTurn,
    readRememberedDeskSession,
    rememberDeskSession
  } from './iceDeskRecovery';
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

  type DeskMessageView = NonNullable<IceDeskSnapshot['messages']>[number];
  type DeskHistoryItem = NonNullable<IceDeskSnapshot['history']>[number];

  const MAX_DESK_MESSAGES = 80;
  const MAX_DESK_MESSAGE_CHARS = 32000;
  const MAX_INTENT_IMAGE_DATA_URL_CHARS = 6_000_000;
  const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

  function clipDeskMessage(content: string): string {
    if (content.length <= MAX_DESK_MESSAGE_CHARS) return content;
    let slice = content.slice(0, MAX_DESK_MESSAGE_CHARS);
    // Avoid slicing inside an open display-math block or fenced code block so formulas never turn garbled.
    const lastParagraph = slice.lastIndexOf('\n\n');
    if (lastParagraph > MAX_DESK_MESSAGE_CHARS * 0.6) {
      slice = slice.slice(0, lastParagraph);
    } else {
      const lastLine = slice.lastIndexOf('\n');
      if (lastLine > MAX_DESK_MESSAGE_CHARS * 0.75) slice = slice.slice(0, lastLine);
    }
    const blockMathCount = (slice.match(/\$\$/g) ?? []).length;
    if (blockMathCount % 2 === 1) {
      const openIdx = slice.lastIndexOf('$$');
      if (openIdx > 0) slice = slice.slice(0, openIdx).trimEnd();
    }
    const fenceCount = (slice.match(/```/g) ?? []).length;
    if (fenceCount % 2 === 1) {
      const openIdx = slice.lastIndexOf('```');
      if (openIdx > 0) slice = slice.slice(0, openIdx).trimEnd();
    }
    return `${slice.trimEnd()}\n\n…（内容较长，可在主窗口查看完整记录）`;
  }

  function currentIceContext(): IcePageContext {
    try {
      // Keep the page entity ids and any explicit selection so quick-panel questions stay
      // attached to what the user is currently reading or looking at.
      return getIcePageContext();
    } catch {
      return { page: 'ice', route: '#/ice', title: 'Ice' };
    }
  }

  function freshIceContext(): IcePageContext {
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('ice-request-fresh-context'));
      } catch {
        // Context refresh is best-effort; the last published context is still usable.
      }
    }
    return currentIceContext();
  }

  function contextHintFrom(context: IcePageContext): AiContextHint {
    return {
      ...(context.spaceId ? { spaceId: context.spaceId } : {}),
      ...(context.lessonId ? { lessonId: context.lessonId } : {}),
      ...(context.articleId ? { articleId: context.articleId } : {}),
      ...(context.examPlanId ? { examPlanId: context.examPlanId } : {}),
      ...(context.pageNumber ? { page: context.pageNumber } : {}),
      ...(context.selection ? { selection: context.selection } : {})
    };
  }

  function chatSnapshotFrom(context: IcePageContext): ChatContextSnapshot {
    return {
      route: context.route,
      title: context.articleTitle ? `《${context.articleTitle}》` : context.title,
      ...(context.spaceId ? { spaceId: context.spaceId } : {}),
      ...(context.lessonId ? { lessonId: context.lessonId } : {}),
      ...(context.examPlanId ? { examPlanId: context.examPlanId } : {}),
      ...(context.articleId ? { articleId: context.articleId } : {}),
      ...(context.pageNumber ? { page: context.pageNumber } : {}),
      ...(context.selection ? { selection: context.selection } : {})
    };
  }

  function contextLabelFor(context: IcePageContext): string {
    if (context.page === 'reader') {
      if (context.articleTitle) {
        return context.pageNumber
          ? `正在阅读《${context.articleTitle}》· 第 ${context.pageNumber}${context.pageCount ? ` / ${context.pageCount}` : ''} 页`
          : `正在阅读《${context.articleTitle}》`;
      }
      return '正在沉浸阅读';
    }
    const label = context.articleTitle ? `《${context.articleTitle}》` : context.title;
    if (!label || (context.page === 'ice' && context.route === '#/ice')) return '';
    return context.selection ? `${label} · 已选中文字` : label;
  }

  function toMessageViews(rows: Awaited<ReturnType<typeof listChatMessages>>): DeskMessageView[] {
    return rows
      .filter((row) => row.role === 'user' || row.role === 'assistant')
      .slice(-MAX_DESK_MESSAGES)
      .map((row) => ({
        id: row.id,
        role: row.role === 'assistant' ? 'assistant' : 'user',
        content: clipDeskMessage(row.content),
        createdAt: row.createdAt,
        ...(row.status ? { status: row.status } : {})
      }));
  }

  function attachmentsForRestoredTurn(
    rows: Awaited<ReturnType<typeof listChatMessages>>,
    turnId: string | undefined,
    fallback: ChatAttachment[]
  ): ChatAttachment[] {
    const userRow = [...rows].reverse().find((row) =>
      row.role === 'user' && (!turnId || !row.turnId || row.turnId === turnId)
    );
    const persisted = (userRow?.attachments ?? []).filter(
      (item) => item.kind === 'file' || (item.kind === 'image' && Boolean(item.assetId))
    );
    return persisted.length ? persisted : fallback;
  }

  let epoch = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  let seq = 0;
  let panelOpen = false;
  let surface: IceDeskSurface = 'page';
  let motion: IceDeskMotion = 'idle';
  let notice: IceDeskSnapshot['notice'];
  let sessionId: string | undefined;
  let sessionTitle: string | undefined;
  let activeTurn: IceDeskTurnView | undefined;
  let messages: DeskMessageView[] = [];
  let history: DeskHistoryItem[] = [];
  let contextLabel = '';
  let pendingApproval: IceDeskApproval | undefined;
  let usageSummary: IceConversationUsage | undefined;
  let lastAttachments: ChatAttachment[] = [];
  let approvalResolver: ((decision: IceDeskApprovalDecision) => void) | null = null;
  let approvalIdentity:
    | { approvalId: string; requestId: string; sessionId: string; turnId?: string }
    | null = null;
  type PendingSwitch = { type: 'new_session' } | { type: 'select_session'; sessionId: string } | null;
  let abortController: AbortController | null = null;
  let sending = false;
  let pendingSwitch: PendingSwitch = null;
  function takePendingSwitch(): PendingSwitch {
    const target = pendingSwitch;
    pendingSwitch = null;
    return target;
  }
  let disposed = false;
  let textPatchTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingText = '';
  let lastTextPatchAt = 0;
  let reasoningPatchTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReasoning = '';
  let lastReasoningPatchAt = 0;

  // Quick-panel IPC keeps snapshots under the size limit: long strings are clipped in the copy only.
  function trimForDesk(value: unknown, depth = 0): unknown {
    if (typeof value === 'string') return value.length > 1500 ? `${value.slice(0, 1500)}…` : value;
    if (value === null || typeof value !== 'object') return value;
    if (depth >= 4) return '[内容已折叠]';
    if (Array.isArray(value)) return value.slice(0, 40).map((item) => trimForDesk(item, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      out[key] = trimForDesk(item, depth + 1);
    }
    return out;
  }

  function deskStepView(step: IceToolStep): IceToolStep {
    const view: IceToolStep = {
      id: step.id,
      name: step.name,
      title: step.title,
      status: step.status
    };
    if (step.durationMs !== undefined) view.durationMs = step.durationMs;
    if (step.progress) view.progress = { ...step.progress };
    if (step.args && Object.keys(step.args).length) view.args = trimForDesk(step.args) as Record<string, unknown>;
    if (step.result) view.result = trimForDesk(step.result) as IceToolStep['result'];
    return view;
  }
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
      ...(notice ? { notice } : {}),
      ...(contextLabel ? { contextLabel } : {}),
      ...(history.length ? { history: history.map((item) => ({ ...item })) } : {}),
      ...(messages.length ? { messages: messages.map((item) => ({ ...item })) } : {})
    };
  }

  async function refreshHistory(): Promise<void> {
    try {
      const [rows, folders, spaces] = await Promise.all([
        listChatSessions({}),
        listChatFolders().catch(() => []),
        listSpaces().catch(() => [])
      ]);
      const spaceList = spaces
        .filter((space) => space.deletedAt === undefined)
        .map((space) => ({ id: space.id, name: space.name }));
      history = rows
        .filter((row) => !row.parentSessionId)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30)
        .map((row) => ({
          id: row.id,
          title: row.title || '未命名对话',
          updatedAt: row.updatedAt,
          ...(row.spaceId ? { spaceId: row.spaceId } : {}),
          ...(row.folderId ? { folderId: row.folderId } : {}),
          ...(row.client ? { client: row.client } : {}),
          group: describeChatSessionGroup(row, { spaces: spaceList, folders })
        }));
    } catch {
      // History is best-effort; the current conversation still works.
    }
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
      if (value.kind === 'image') {
        const rawDataUrl = typeof value.dataUrl === 'string' ? value.dataUrl.trim() : '';
        const dataUrl =
          rawDataUrl &&
          rawDataUrl.length <= MAX_INTENT_IMAGE_DATA_URL_CHARS &&
          IMAGE_DATA_URL_PATTERN.test(rawDataUrl)
            ? rawDataUrl
            : undefined;
        const assetId = typeof value.assetId === 'string' && value.assetId.trim()
          ? value.assetId.trim().slice(0, 160)
          : undefined;
        if (!dataUrl && !assetId) continue;
        const dataMime = dataUrl ? /^data:(image\/[\w+.-]+);base64,/i.exec(dataUrl)?.[1]?.toLowerCase() : undefined;
        const declaredMime = typeof value.mime === 'string' && /^image\/[\w+.-]+$/i.test(value.mime.trim())
          ? value.mime.trim().toLowerCase().slice(0, 100)
          : undefined;
        const name = typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 200) : undefined;
        out.push({
          kind: 'image',
          mime: dataMime ?? declaredMime ?? 'image/jpeg',
          ...(assetId ? { assetId } : {}),
          ...(dataUrl ? { dataUrl } : {}),
          ...(name ? { name } : {}),
          ...(typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0
            ? { size: value.size }
            : {})
        });
        continue;
      }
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
    contextLabel = contextLabelFor(currentIceContext());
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

  function publishReasoning(text: string): void {
    if (!panelOpen || !activeTurn || disposed) return;
    pendingReasoning = text;
    if (reasoningPatchTimer) return;
    const delay = Math.max(0, 100 - (Date.now() - lastReasoningPatchAt));
    reasoningPatchTimer = setTimeout(() => {
      reasoningPatchTimer = null;
      if (!panelOpen || !activeTurn || disposed) return;
      lastReasoningPatchAt = Date.now();
      const turn = activeTurn;
      const patch: IceDeskPatch = {
        epoch,
        seq: nextSeq(),
        kind: 'turn_reasoning',
        sessionId: turn.sessionId,
        turnId: turn.turnId,
        text: pendingReasoning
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
        const choice =
          approved && typeof decision.choice === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(decision.choice)
            ? decision.choice
            : undefined;
        resolve(
          approved
            ? { ok: true, approved: true, scope: decision.scope, ...(choice ? { choice } : {}) }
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
      if (panelOpen) approvalCue(approval.capability);
      else iceCue('task_03');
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
      if (effect.type === 'request_authorization') {
        return waitForApproval(effect, signal, turn);
      }
      // Main-window IceHost owns navigation, page actions and the reader chat controls.
      const mainHandler = getIceUiHandler();
      if (mainHandler) {
        try {
          return await mainHandler(effect, signal);
        } catch (error) {
          return {
            ok: false,
            message: error instanceof Error && error.message.trim()
              ? error.message
              : '主窗口界面操作未完成'
          };
        }
      }
      switch (effect.type) {
        case 'toast':
          return { ok: true };
        case 'open_panel':
        if (!panelOpen && !notice) iceCue(...(sessionId ? ['pet_05','pet_06'] : ['pet_08','pet_09','pet_10','pet_01','pet_02','pet_03','pet_04']));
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

  async function createDeskSession(context: IcePageContext): Promise<ChatSession> {
    const input: DeskSessionInput = {
      title: '新对话',
      origin: 'ice',
      originContext: chatSnapshotFrom(context),
      ...(context.spaceId ? { spaceId: context.spaceId } : {}),
      ...(context.lessonId ? { lessonId: context.lessonId } : {}),
      ...(context.articleId ? { articleId: context.articleId } : {}),
      ...(context.examPlanId ? { examPlanId: context.examPlanId } : {})
    };
    return createChatSession(input);
  }

  async function resetSessionView(): Promise<void> {
    pendingSwitch = null;
    rememberDeskSession(undefined);
    sessionId = undefined;
    sessionTitle = undefined;
    activeTurn = undefined;
    messages = [];
    pendingApproval = undefined;
    approvalIdentity = null;
    approvalResolver = null;
    notice = undefined;
    usageSummary = undefined;
    lastAttachments = [];
    motion = 'idle';
    await publishFull();
  }

  async function loadSessionView(targetSessionId: string): Promise<void> {
    pendingSwitch = null;
    const stored = await getChatSession(targetSessionId).catch(() => undefined);
    if (!stored || disposed) {
      if (!disposed) await resetSessionView();
      return;
    }
    sessionId = stored.id;
    sessionTitle = stored.title;
    activeTurn = undefined;
    pendingApproval = undefined;
    approvalIdentity = null;
    approvalResolver = null;
    notice = undefined;
    lastAttachments = [];
    const rows = await listChatMessages(stored.id).catch(() => []);
    if (disposed) return;
    const restored = findInterruptedDeskTurn(stored.id, rows);
    if (restored) {
      activeTurn = restored.turn;
      messages = toMessageViews(restored.priorRows);
      lastAttachments = attachmentsForRestoredTurn(rows, restored.turn.turnId, restored.attachments);
    } else {
      messages = toMessageViews(rows);
    }
    rememberDeskSession(stored.id);
    await refreshUsageSummary(stored.id);
    motion = 'idle';
    await publishFull();
  }

  /** After a full reload, reopen the remembered conversation only when its last answer was interrupted. */
  async function restoreInterruptedSession(): Promise<boolean> {
    const storedId = readRememberedDeskSession();
    if (!storedId) return false;
    const stored = await getChatSession(storedId).catch(() => undefined);
    if (!stored || disposed) return false;
    const rows = await listChatMessages(stored.id).catch(() => []);
    if (disposed) return false;
    const restored = findInterruptedDeskTurn(stored.id, rows);
    if (!restored) return false;
    sessionId = stored.id;
    sessionTitle = stored.title;
    activeTurn = restored.turn;
    messages = toMessageViews(restored.priorRows);
    lastAttachments = attachmentsForRestoredTurn(rows, restored.turn.turnId, restored.attachments);
    pendingApproval = undefined;
    approvalIdentity = null;
    approvalResolver = null;
    notice = undefined;
    await refreshUsageSummary(stored.id);
    motion = 'idle';
    await publishFull();
    return true;
  }

  async function runTurn(
    text: string,
    requestedSessionId: string | undefined,
    turnId: string,
    attachments: ChatAttachment[] = [],
    priorMessages?: DeskMessageView[]
  ): Promise<void> {
    if (sending) return;
    sending = true;
    pendingSwitch = null;
    lastAttachments = attachments.slice();
    const controller = new AbortController();
    abortController = controller;
    pendingText = '';
    notice = undefined;
    pendingApproval = undefined;
    approvalIdentity = null;
    approvalResolver = null;
    const pageContext = freshIceContext();
    const contextSnapshot = chatSnapshotFrom(pageContext);
    const contextHint = contextHintFrom(pageContext);

    try {
      const sid = requestedSessionId || (await createDeskSession(pageContext)).id;
      sessionId = sid;
      rememberDeskSession(sid);
      if (!sessionTitle) sessionTitle = '新对话';
      if (priorMessages) {
        messages = priorMessages.map((item) => ({ ...item }));
      } else if (requestedSessionId) {
        const prior = await listChatMessages(sid).catch(() => []);
        messages = toMessageViews(prior);
      } else {
        messages = [];
      }
      activeTurn = {
        sessionId: sid,
        turnId,
        userText: text,
        assistantText: '',
        phase: 'waiting',
        startedAt: Date.now(),
        reasoning: '',
        steps: []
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
        contextSnapshot,
        ...(pageContext.spaceId ? { spaceId: pageContext.spaceId } : {}),
        ...(pageContext.lessonId ? { lessonId: pageContext.lessonId } : {}),
        ...(pageContext.articleId ? { articleId: pageContext.articleId } : {}),
        ...(pageContext.pageNumber ? { currentPage: pageContext.pageNumber } : {}),
        ...(Object.keys(contextHint).length ? { context: contextHint } : {}),
        ...(attachments.length ? { attachments } : {}),
        ice: {
          context: pageContext,
          ui: makeUiHandler(turnRef, controller.signal),
          onEvent: (event) => {
            if (disposed) return;
            if (controller.signal.aborted && !(event.type === 'step' && event.step.status === 'cancelled')) return;
            if (event.type === 'reasoning') {
              if (!activeTurn || !event.delta) return;
              const reasoning = ((activeTurn.reasoning ?? '') + event.delta).slice(-48000);
              activeTurn = { ...activeTurn, reasoning };
              publishReasoning(reasoning);
            } else if (event.type === 'step_progress') {
              if (!activeTurn) return;
              const steps = (activeTurn.steps ?? []).map((step) => step.id === event.id
                ? { ...step, progress: { ...step.progress, ...event.progress } }
                : step);
              const label = event.progress.label?.trim().slice(0, 120);
              activeTurn = { ...activeTurn, ...(label ? { statusText: label } : {}), steps };
              void publishFull();
            } else if (event.type === 'step') {
              if (!activeTurn) return;
              const steps = mergeIceStep(activeTurn.steps ?? [], deskStepView(event.step));
              // Step titles are full capability descriptions; keep statusText short and stable.
              const statusText = event.step.status === 'running' ? activeTurn.statusText : '思考中…';
              activeTurn = { ...activeTurn, statusText, steps };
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
      if (disposed || pendingSwitch) return;
      if (textPatchTimer) {
        clearTimeout(textPatchTimer);
        textPatchTimer = null;
      }
      if (reasoningPatchTimer) {
        clearTimeout(reasoningPatchTimer);
        reasoningPatchTimer = null;
      }
      const finalText = result?.content?.trim() ? result.content : streamed || activeTurn?.assistantText || '';
      const failedResult = result?.status === 'failed';
      activeTurn = {
        sessionId: sid,
        turnId,
        userText: text,
        assistantText: finalText,
        phase: failedResult ? 'error' : 'done',
        ...(failedResult ? { statusText: '本轮操作未完成，可查看上方说明或点击重试' } : {}),
        ...(activeTurn?.startedAt ? { startedAt: activeTurn.startedAt } : {}),
        ...(activeTurn?.reasoning ? { reasoning: activeTurn.reasoning } : {}),
        ...(activeTurn?.steps?.length ? { steps: activeTurn.steps } : {}),
        ...(activeTurn?.contextTokens !== undefined ? { contextTokens: activeTurn.contextTokens } : {}),
        ...(activeTurn?.contextWindow !== undefined ? { contextWindow: activeTurn.contextWindow } : {}),
        ...(result?.turnMetrics
          ? { turnMetrics: result.turnMetrics }
          : activeTurn?.turnMetrics
            ? { turnMetrics: activeTurn.turnMetrics }
            : {})
      };
      if (!failedResult && !panelOpen) iceCue('chat_12');
      motion = failedResult ? 'idle' : 'done';
      notice = panelOpen ? undefined : (failedResult ? 'error' : 'done');
      const stored = await getChatSession(sid).catch(() => undefined);
      if (stored?.title) sessionTitle = stored.title;
      await refreshUsageSummary(sid);
      await refreshHistory();
      if (!disposed && !pendingSwitch) await publishFull();
    } catch (error) {
      if (disposed) return;
      if (textPatchTimer) {
        clearTimeout(textPatchTimer);
        textPatchTimer = null;
      }
      if (reasoningPatchTimer) {
        clearTimeout(reasoningPatchTimer);
        reasoningPatchTimer = null;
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
      if (pendingSwitch) return;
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
          const raw = error instanceof Error ? error.message.trim() : String(error).trim();
          const message = /[\u4e00-\u9fff]/.test(raw)
            ? raw
            : /transaction.*(?:completed|failed)|transactioninactive/i.test(raw)
              ? '保存对话记录失败，请重试。'
              : '回复失败，请重试';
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
      const target = takePendingSwitch();
      if (target && !disposed) {
        if (target.type === 'new_session') await resetSessionView();
        else await loadSessionView(target.sessionId);
      }
      sending = false;
    }
  }

  function validDecision(decision: IceDeskApprovalDecision): boolean {
    if (!decision || typeof decision !== 'object') return false;
    if (decision.approved === true) {
      if (decision.scope !== 'once' && decision.scope !== 'session') return false;
      if (decision.choice === undefined) return true;
      return typeof decision.choice === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(decision.choice);
    }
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
        await refreshHistory();
        await publishFull();
        break;
      case 'close_panel':
        if (sending) iceCue('chat_11');
        panelOpen = false;
        surface = 'page';
        notice = undefined;
        await publishFull();
        break;
      case 'new_session': {
        if (sending) {
          pendingSwitch = { type: 'new_session' };
          abortController?.abort();
          return;
        }
        await resetSessionView();
        break;
      }
      case 'select_session': {
        if (sending) {
          pendingSwitch = { type: 'select_session', sessionId: intent.sessionId };
          abortController?.abort();
          return;
        }
        await loadSessionView(intent.sessionId);
        if (sessionId === intent.sessionId) iceCue('pet_06');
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
        if (!abortController || activeTurn?.phase === 'done' ||
            activeTurn?.phase === 'error' || activeTurn?.phase === 'stopped') {
          // The panel may still be showing an earlier streaming snapshot.
          await publishFull();
        } else {
          abortsTurn(intent.sessionId, intent.turnId);
          abortController.abort();
        }
        break;
      }
      case 'retry': {
        if (sending) return;
        if (!isCurrentTurn(intent.sessionId, intent.turnId) || !activeTurn) return;
        if (activeTurn.phase !== 'stopped' && activeTurn.phase !== 'error') return;
        iceCue('chat_22');
        const text = activeTurn.userText;
        void runTurn(text, intent.sessionId, intent.turnId, lastAttachments.slice(), messages);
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
        if (!intent.decision.approved) approvalCue(approval.capability, true);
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

  let contextPublishTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleContextPublish() {
    if (disposed || contextPublishTimer) return;
    contextPublishTimer = setTimeout(() => {
      contextPublishTimer = null;
      if (!disposed) void publishFull();
    }, 120);
  }

  let chatSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let chatSyncRunning = false;
  function scheduleChatSync(): void {
    if (disposed || chatSyncTimer) return;
    chatSyncTimer = setTimeout(() => {
      chatSyncTimer = null;
      void syncChatFromMainWindow();
    }, 120);
  }

  function activeTurnStillLatestComplete(
    rows: Awaited<ReturnType<typeof listChatMessages>>
  ): boolean {
    const turn = activeTurn;
    if (!turn || turn.phase !== 'done') return false;
    const last = rows.at(-1);
    return Boolean(
      last &&
      last.role === 'assistant' &&
      last.status === 'complete' &&
      (!turn.turnId || last.turnId === turn.turnId)
    );
  }

  async function syncChatFromMainWindow(): Promise<void> {
    if (disposed || sending || chatSyncRunning) return;
    chatSyncRunning = true;
    try {
      await refreshHistory();
      const target = sessionId;
      if (!target) {
        if (!disposed && !sending) await publishFull();
        return;
      }
      const stored = await getChatSession(target).catch(() => undefined);
      if (disposed || sending || sessionId !== target) return;
      if (!stored) {
        await resetSessionView();
        return;
      }
      sessionTitle = stored.title;
      const rows = await listChatMessages(target).catch(() => []);
      if (disposed || sending || sessionId !== target) return;
      if (activeTurnStillLatestComplete(rows)) {
        messages = toMessageViews(rows.filter((row) => !activeTurn?.turnId || row.turnId !== activeTurn.turnId));
      } else {
        const interrupted = findInterruptedDeskTurn(target, rows);
        const currentStillPending = Boolean(
          activeTurn &&
          (activeTurn.phase === 'stopped' || activeTurn.phase === 'error') &&
          rows.some((row) =>
            row.role === 'user' &&
            ((activeTurn?.turnId && row.turnId === activeTurn.turnId) ||
              (!row.turnId && row.content === activeTurn?.userText))
          )
        );
        if (interrupted && currentStillPending) {
          activeTurn = interrupted.turn;
          messages = toMessageViews(interrupted.priorRows);
          lastAttachments = attachmentsForRestoredTurn(rows, interrupted.turn.turnId, interrupted.attachments);
        } else {
          activeTurn = undefined;
          pendingApproval = undefined;
          approvalIdentity = null;
          approvalResolver = null;
          messages = toMessageViews(rows);
          lastAttachments = [];
        }
      }
      await refreshUsageSummary(target);
      if (disposed || sending || sessionId !== target) return;
      if (!activeTurn) motion = 'idle';
      await publishFull();
    } catch {
      // Real-time sync is best-effort; the quick panel keeps its last good snapshot.
    } finally {
      chatSyncRunning = false;
    }
  }

  onMount(() => {
    let active = true;
    const cleanups: Array<() => void> = [];
    if (isDeskTauriWindow()) {
      cleanups.push(onChatChanged(() => scheduleChatSync()));
      void (async () => {
        const off = await listenDeskIntent((intent) => {
          void handleIntent(intent);
        });
        if (!active) {
          off();
          return;
        }
        cleanups.push(off);
        window.addEventListener('ice-page-context-changed', scheduleContextPublish);
        cleanups.push(() => window.removeEventListener('ice-page-context-changed', scheduleContextPublish));
        await refreshHistory();
        if (active) {
          const restored = await restoreInterruptedSession();
          if (active && !restored) await publishFull();
        }
      })().catch((error) => {
        if (active) console.warn('[ice-desk] 初始化失败', error);
      });
    }
    return () => {
      active = false;
      disposed = true;
      if (textPatchTimer) clearTimeout(textPatchTimer);
      textPatchTimer = null;
      if (contextPublishTimer) clearTimeout(contextPublishTimer);
      contextPublishTimer = null;
      if (chatSyncTimer) clearTimeout(chatSyncTimer);
      chatSyncTimer = null;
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
