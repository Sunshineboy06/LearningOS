<script lang="ts">
  // Context-aware AI study companion used beside lessons and exam plans. Every question is also
  // filed as an Inquiry by the core layer, so it shows up later in 足迹.
  import { tick, untrack } from 'svelte';
  import {
    AiError,
    answerFlags,
    chatMessageToFlashcard,
    createChatSession,
    getArticle,
    getExamPlan,
    getLesson,
    listChatMessages,
    listChatSessions,
    listInquiries,
    listMemories,
    onChatChanged,
    onInquiriesChanged,
    onMemoryChanged,
    saveAnswerToNotes,
    sendChatMessageStream,
    setAnswerNotUnderstood,
    type AiContextHint,
    type ChatAttachment,
    type ChatCitation,
    type ChatMessage,
    type ChatSession,
    type LongTermMemory,
    type ThinkingMode
  } from '../lib';
  import { aiReady } from './aiReady';
  import AnswerActions from './AnswerActions.svelte';
  import ChatWelcome, {
    quickGroupForArticle,
    type QuickGroup,
    type WelcomeSpec
  } from './ChatWelcome.svelte';
  import Icon from './Icon.svelte';
  import SafeMarkdown from './SafeMarkdown.svelte';
  import ThinkingModePicker from './ThinkingModePicker.svelte';
  import { loadThinkingMode, thinkingModeMeta } from './thinkingModes';
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    spaceId?: string;
    lessonId?: string;
    examPlanId?: string;
    /** Extra environment, e.g. the formula the user is checking. */
    selection?: string;
    /** The material open beside the conversation, and the page being read. */
    articleId?: string;
    page?: number;
    /** Short human line saying what the AI will look at, e.g. 《讲义》第 3 页 · 选中 "…". */
    contextLabel?: string;
    /** Opens a cited source in place; without it the panel navigates to the reader or lesson. */
    onOpenCitation?: (citation: ChatCitation) => void;
    sessionTitle: string;
    emptyHint: string;
    allowImages?: boolean;
    onGoSettings?: () => void;
    onClose?: () => void;
    tools?: Snippet;
  }

  let {
    title,
    spaceId,
    lessonId,
    examPlanId,
    selection,
    articleId,
    page,
    contextLabel,
    onOpenCitation,
    sessionTitle,
    allowImages = false,
    onGoSettings,
    onClose,
    tools
  }: Props = $props();

  let session = $state<ChatSession | null>(null);
  let messages = $state<ChatMessage[]>([]);
  // Welcome line: shown above an empty conversation and kept once the first message is sent.
  let showWelcome = $state(false);
  let welcomeFrozen = $state<WelcomeSpec | null>(null);
  let welcomeSeq = 0;
  let loadedTitle = $state('');
  let loadedArticle = $state<{ title: string; group: QuickGroup } | null>(null);
  let thinkingMode = $state<ThinkingMode>(loadThinkingMode());
  let input = $state('');
  let sending = $state(false);
  let pendingText = $state('');
  let streaming = $state('');
  let error = $state('');
  let ready = $state(aiReady());
  let attachments = $state<ChatAttachment[]>([]);
  let listEl = $state<HTMLElement | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let abort: AbortController | null = null;

  // D2: answer actions (复习卡 / 知识库 / 没懂). Loaded once per conversation.
  let answerFlagMap = $state<Record<string, { noteId?: string; notUnderstood: boolean }>>({});
  let inquiryMessageIds = $state<Set<string>>(new Set());
  let flashcardBusy = $state<Record<string, boolean>>({});
  let flashcardSaved = $state<Record<string, boolean>>({});
  let flashcardError = $state<Record<string, string>>({});
  let noteBusy = $state<Record<string, boolean>>({});
  let noteNotice = $state<Record<string, string>>({});
  let noteError = $state<Record<string, string>>({});
  let markBusy = $state<Record<string, boolean>>({});
  let markError = $state<Record<string, string>>({});
  let markHidden = $state<Record<string, boolean>>({});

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

  // W4: which learning memories each answer was given. Shown as they are now (edited or deleted
  // since then is visible), loaded only when some answer used memories.
  let memoryById = $state<Map<string, LongTermMemory>>(new Map());
  let usesMemories = $derived(messages.some((m) => m.memoryIds?.length));
  $effect(() => {
    if (!usesMemories) return;
    const loadMemories = async () => { memoryById = new Map((await listMemories()).map((m) => [m.id, m])); };
    void loadMemories();
    return onMemoryChanged(() => void loadMemories());
  });

  async function load(
    sid: string | undefined,
    lid: string | undefined,
    eid: string | undefined
  ) {
    const seq = ++welcomeSeq;
    const sessions = await listChatSessions(sid ? { spaceId: sid } : {});
    const found = sessions
      .filter((s) => (lid ? s.lessonId === lid : eid ? s.examPlanId === eid : false))
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
    const rows = found ? await listChatMessages(found.id) : [];
    if (seq !== welcomeSeq) return;
    session = found;
    messages = rows;
    showWelcome = rows.length === 0;
    welcomeFrozen = null;
    answerFlagMap = {};
    markHidden = {};
    noteNotice = {};
    noteError = {};
    markError = {};
    flashcardSaved = {};
    flashcardError = {};
    void refreshInquiriesAndFlags(rows);
    await tick();
    scrollDown();
  }

  // Re-run only when the actual target changes; parent refreshes with the same ids must not reset the chat.
  let targetKey = $derived(`${spaceId ?? ''}\u0000${lessonId ?? ''}\u0000${examPlanId ?? ''}`);
  let resourceKey = $derived(`${lessonId ?? ''}\u0000${examPlanId ?? ''}\u0000${articleId ?? ''}`);

  // Load the lesson / exam / material name for the welcome line.
  $effect(() => {
    void resourceKey;
    const lid = untrack(() => lessonId);
    const eid = untrack(() => examPlanId);
    const aid = untrack(() => articleId);
    let cancelled = false;
    loadedTitle = '';
    loadedArticle = null;
    if (!lid && !eid && !aid) return;
    void (async () => {
      try {
        if (lid) {
          const lesson = await getLesson(lid);
          if (!cancelled && lesson) loadedTitle = lesson.title;
        } else if (eid) {
          const plan = await getExamPlan(eid);
          if (!cancelled && plan) loadedTitle = plan.title;
        } else if (aid) {
          const article = await getArticle(aid);
          if (!cancelled && article) loadedArticle = { title: article.title, group: quickGroupForArticle(article) };
        }
      } catch {
        // Fall back to the title carried by sessionTitle.
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  function fallbackTitle(): string {
    const raw = sessionTitle ?? '';
    if (examPlanId) return raw.replace(/\s*·\s*备考\s*$/, '').trim();
    const parts = raw.split('·').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] ?? '';
  }

  let liveWelcome: WelcomeSpec | null = $derived.by(() => {
    if (!showWelcome) return null;
    if (lessonId) {
      return { kind: 'lesson', title: loadedTitle || fallbackTitle(), materialGroup: 'textbook' };
    }
    if (examPlanId) {
      return { kind: 'exam', title: loadedTitle || fallbackTitle(), materialGroup: 'exam' };
    }
    if (articleId) {
      return {
        kind: 'reader',
        title: loadedArticle?.title || fallbackTitle(),
        page,
        materialGroup: loadedArticle?.group ?? 'textbook'
      };
    }
    return { kind: 'free', materialGroup: 'free' };
  });
  let welcomeSpec: WelcomeSpec | null = $derived(welcomeFrozen ?? liveWelcome);

  $effect(() => {
    void targetKey;
    const sid = untrack(() => spaceId);
    const lid = untrack(() => lessonId);
    const eid = untrack(() => examPlanId);
    void load(sid, lid, eid);
    const unsubChat = onChatChanged(() => {
      if (!sending && session) {
        void listChatMessages(session.id).then((m) => {
          messages = m;
          void refreshInquiriesAndFlags(m);
        });
      }
    });
    const unsubInquiries = onInquiriesChanged(() => {
      void refreshInquiriesAndFlags(untrack(() => messages));
    });
    return () => {
      unsubChat();
      unsubInquiries();
    };
  });

  function scrollDown() {
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  async function pickImages(event: Event) {
    const files = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
    for (const file of files.slice(0, 4)) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      attachments = [...attachments, { kind: 'image', mime: file.type || 'image/jpeg', dataUrl, name: file.name }];
    }
    if (fileInput) fileInput.value = '';
  }

  async function send(custom?: string) {
    const text = (custom ?? input).trim();
    if (!text || sending) return;
    ready = aiReady();
    if (!ready) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key；不配也能记标记和整理笔记，要追问请先配好。';
      return;
    }
    error = '';
    let active = session;
    if (!active) {
      try {
        active = await createChatSession({ spaceId, lessonId, examPlanId, title: sessionTitle, sourceMode: 'chat' });
        session = active;
      } catch (e) {
        error = e instanceof Error ? e.message : '无法创建对话';
        return;
      }
    }
    // Once the user speaks, the opening line and its quick questions stay as they were.
    if (showWelcome && !welcomeFrozen && liveWelcome) {
      welcomeFrozen = liveWelcome;
    }
    const sentAttachments = attachments;
    if (custom === undefined) input = '';
    attachments = [];
    pendingText = text;
    streaming = '';
    sending = true;
    const controller = new AbortController();
    abort = controller;
    await tick();
    scrollDown();
    const context: AiContextHint = {
      spaceId, lessonId, examPlanId,
      ...(selection ? { selection } : {}),
      ...(articleId ? { articleId, ...(page ? { page } : {}) } : {})
    };
    try {
      await sendChatMessageStream({
        sessionId: active.id,
        spaceId,
        lessonId,
        content: text,
        sourceMode: 'chat',
        thinkingMode,
        context,
        attachments: sentAttachments.length > 0 ? sentAttachments : undefined,
        signal: controller.signal,
        onDelta: (_d, full) => {
          streaming = full;
          if (listEl && listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 80) scrollDown();
        }
      });
    } catch (e) {
      if (!(e instanceof AiError && e.code === 'aborted')) {
        error = e instanceof Error ? e.message : '发送失败，请稍后再试';
        if (sentAttachments.length > 0) attachments = sentAttachments;
      }
    } finally {
      if (abort === controller) abort = null;
      messages = await listChatMessages(active.id);
      void refreshInquiriesAndFlags(messages);
      sending = false;
      pendingText = '';
      streaming = '';
      await tick();
      scrollDown();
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

  async function handleToFlashcard(messageId: string) {
    if (flashcardBusy[messageId] || flashcardSaved[messageId]) return;
    flashcardBusy = { ...flashcardBusy, [messageId]: true };
    const errors = { ...flashcardError };
    delete errors[messageId];
    flashcardError = errors;
    try {
      await chatMessageToFlashcard(messageId, { spaceId: spaceId ?? session?.spaceId });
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

  function openCitation(c: ChatCitation) {
    if (onOpenCitation) { onOpenCitation(c); return; }
    if (c.articleId) {
      location.hash = `#/read/${encodeURIComponent(c.articleId)}${c.page ? `?page=${c.page}` : ''}`;
    } else if (c.lessonId) {
      location.hash = `#/lessons/${encodeURIComponent(c.lessonId)}`;
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send();
    }
  }
</script>

<section class="companion" aria-label={title}>
  <header class="head">
    <strong>{title}</strong>
    <ThinkingModePicker value={thinkingMode} disabled={sending} onChange={(m) => (thinkingMode = m)} />
    {#if onClose}
      <button type="button" class="icon-btn" aria-label="收起" onclick={onClose}><Icon name="close" size={14} /></button>
    {/if}
  </header>

  {#if tools}<div class="tools">{@render tools()}</div>{/if}

  <div class="log" bind:this={listEl}>
    {#if welcomeSpec}
      <ChatWelcome
        spec={welcomeSpec}
        speaker={title}
        disabled={sending}
        onAsk={(question) => void send(question)}
      />
    {/if}
    {#each messages as msg (msg.id)}
      <div class="msg" class:is-user={msg.role === 'user'}>
        {#if msg.role === 'user'}
          <p class="user-text">{msg.content}</p>
          {#if msg.attachments?.length}<span class="v-chip">附图 {msg.attachments.length} 张</span>{/if}
        {:else}
          <div class="font-talk"><SafeMarkdown source={msg.content} compact={true} /></div>
          {#if msg.citations?.length}
            <div class="sources" aria-label="出处">
              <span class="sources-label">出处</span>
              {#each msg.citations as c, i (i)}
                <button type="button" class="source" title={c.excerpt} onclick={() => openCitation(c)}>
                  <span class="source-num">[{i + 1}]</span>{c.label}
                </button>
              {/each}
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
          {#if msg.thinkingMode}<span class="mode-tag">{thinkingModeMeta(msg.thinkingMode).label}</span>{/if}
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
        {/if}
      </div>
    {/each}
    {#if pendingText}
      <div class="msg is-user"><p class="user-text">{pendingText}</p></div>
      <div class="msg">
        {#if streaming}<div class="font-talk"><SafeMarkdown source={streaming} compact={true} /></div>{:else}<p class="v-hint">正在思考…</p>{/if}
      </div>
    {/if}
  </div>

  {#if error}
    <p class="alert alert-error err" role="alert">
      {error}
      {#if !ready && onGoSettings}<button type="button" class="link" onclick={onGoSettings}>去设置</button>{/if}
    </p>
  {/if}

  {#if attachments.length > 0}
    <div class="attach-row">
      {#each attachments as a, i (i)}
        <span class="thumb">
          {#if a.dataUrl}<img src={a.dataUrl} alt={a.name ?? '附图'} />{/if}
          <button type="button" aria-label="移除这张图" onclick={() => (attachments = attachments.filter((_, j) => j !== i))}>
            <Icon name="close" size={11} />
          </button>
        </span>
      {/each}
    </div>
  {/if}

  {#if contextLabel}
    <p class="ctx-line" title={contextLabel}><Icon name="library" size={12} />AI 会参考：{contextLabel}</p>
  {/if}

  <footer class="composer">
    <textarea
      class="v-input composer-input"
      data-companion-input
      aria-label="向 AI 伴学提问"
      rows="2"
      bind:value={input}
      placeholder={`${thinkingModeMeta(thinkingMode).placeholder}（Enter 发送）`}
      onkeydown={onKey}
    ></textarea>
    <div class="composer-actions">
      {#if allowImages}
        <input bind:this={fileInput} type="file" accept="image/*" capture="environment" multiple hidden onchange={pickImages} />
        <button type="button" class="icon-btn" title="贴一张板书照片" aria-label="添加图片" onclick={() => fileInput?.click()}>
          <Icon name="image" size={16} />
        </button>
      {/if}
      {#if sending}
        <button type="button" class="btn btn-sm" onclick={() => abort?.abort()}><Icon name="stop" size={12} />停止</button>
      {:else}
        <button type="button" class="btn btn-sm btn-primary" disabled={!input.trim()} onclick={() => void send()}>发送</button>
      {/if}
    </div>
  </footer>
</section>

<style>
  .companion { display: flex; flex-direction: column; min-height: 0; height: 100%; gap: 10px; }
  .head { display: flex; align-items: center; gap: 10px; }
  .head strong { font-size: 14.5px; color: var(--ink); margin-right: auto; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; }
  .log { flex: 1; min-height: 160px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
  .msg { font-size: 14px; line-height: 1.65; color: var(--ink); }
  .msg.is-user { align-self: flex-end; max-width: 88%; padding: 8px 12px; border-radius: 12px 12px 4px 12px; background: var(--primary-wash, #eaf2ff); }
  .user-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .mode-tag { display: inline-block; margin-top: 4px; font-size: 11.5px; color: var(--ink-3); }
  .sources { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin-top: 6px; }
  .sources-label { font-size: 11.5px; color: var(--ink-3); }
  .source { display: inline-flex; align-items: center; gap: 3px; max-width: 100%; padding: 2px 8px; border-radius: 999px;
    border: 1px solid var(--rule); background: var(--paper); color: var(--ink-2); font: inherit; font-size: 12px;
    cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .source:hover { border-color: var(--color-cyan, #4aa3c7); color: var(--ink); }
  .source-num { color: var(--green-700); font-weight: 650; font-variant-numeric: tabular-nums; }
  .mem-used { margin-top: 6px; font-size: 12px; color: var(--ink-3); }
  .mem-used summary { cursor: pointer; width: fit-content; }
  .mem-used summary:hover { color: var(--ink-2); }
  .mem-used ul { margin: 4px 0 2px; padding-left: 18px; }
  .mem-used li { margin: 2px 0; overflow-wrap: anywhere; }
  .mem-used a { color: var(--ink-2); }
  .mem-used a:hover { color: var(--green-700); }
  .mem-used .mem-manage { color: var(--green-700); }
  .gone { font-style: italic; }
  .err { margin: 0; font-size: 13px; }
  .link { margin-left: 8px; border: 0; background: none; color: var(--green-700); text-decoration: underline; cursor: pointer; font: inherit; }
  .attach-row { display: flex; gap: 6px; flex-wrap: wrap; }
  .thumb { position: relative; width: 56px; height: 56px; border-radius: 8px; overflow: hidden; border: 1px solid var(--rule); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .thumb button { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; display: grid; place-items: center;
    border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.55); color: #fff; cursor: pointer; }
  .composer { display: flex; flex-direction: column; gap: 6px; }
  .ctx-line { display: flex; align-items: center; gap: 5px; margin: 0 0 6px; font-size: 11.5px; color: var(--ink-3);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ctx-line :global(svg) { flex: none; }
  .composer-input { min-height: 64px !important; font-size: 14px; }
  .composer-actions { display: flex; justify-content: flex-end; gap: 8px; align-items: center; }
</style>
