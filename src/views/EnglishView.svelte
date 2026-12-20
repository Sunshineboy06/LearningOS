<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import CoachComposer from '../components/english/coach/CoachComposer.svelte';
  import CoachDraftWorkbench from '../components/english/coach/CoachDraftWorkbench.svelte';
  import CoachHome from '../components/english/coach/CoachHome.svelte';
  import CoachListeningWorkbench from '../components/english/coach/CoachListeningWorkbench.svelte';
  import CoachModal from '../components/english/coach/CoachModal.svelte';
  import CoachShadowWorkbench from '../components/english/coach/CoachShadowWorkbench.svelte';
  import ExpressionsPane from '../components/english/ExpressionsPane.svelte';
  import ListeningPane from '../components/english/ListeningPane.svelte';
  import { formatRelativeTime } from '../components/format';
  import {
    createEnglishCoachMaterial,
    createEnglishCoachMaterialFromArticle,
    createEnglishCoachSession,
    deleteEnglishCoachSession,
    getArticle,
    getEnglishCoachHome,
    getEnglishCoachSession,
    getLastEnglishCoachSession,
    listArticles,
    listEnglishCoachSessions,
    sendEnglishCoachMessage,
    setEnglishCoachMaterial,
    stopSpeaking,
    switchEnglishCoachMode,
    type ArticleSummary,
    type EnglishCoachHomeState,
    type EnglishCoachMode,
    type EnglishCoachSession,
    type EnglishCoachSessionDetail,
    type EnglishCoachTurnResult,
    type NewEnglishCoachMaterialInput
  } from '../lib';
  import {
    COACH_MODES,
    LEGACY_TAB_MODE,
    MODE_LABELS,
    sessionLabel,
    workbenchTitle,
    type LegacyEnglishTab
  } from '../components/english/coach/coachMeta';
  import {
    clearEnglishCoachHandoff,
    readEnglishCoachHandoff,
    type EnglishCoachHandoff
  } from '../components/english/coach/handoff';

  interface Props {
    tab?: LegacyEnglishTab;
    onTabChange?: (tab: LegacyEnglishTab) => void;
    onOpenArticle: (id: string) => void;
    onGoSettings: (focus?: 'ai' | 'local') => void;
  }

  let { tab: legacyTab, onOpenArticle, onGoSettings }: Props = $props();

  type View = 'home' | 'workspace';

  const HISTORY_CONFIRM_PREFIX = '删除这次练习';

  let view = $state<View>('home');
  let booting = $state(true);
  let bootError = $state('');

  let homeState = $state<EnglishCoachHomeState>({ recent: [], lastSession: null });
  let homeLoading = $state(true);
  let homeError = $state('');
  let homeInput = $state('');
  let homeBusy = $state(false);
  let homeModeBusy = $state<EnglishCoachMode | null>(null);

  let detail = $state<EnglishCoachSessionDetail | null>(null);
  let coachInput = $state('');
  let sending = $state(false);
  let modeSwitching = $state(false);
  let coachError = $state('');
  let coachNotice = $state('');
  let clarifyOptions = $state<string[]>([]);
  let coachCollapsed = $state(false);
  let feedEl = $state<HTMLElement | null>(null);
  let draftRef = $state<{
    flush: () => Promise<void>;
    readMaterial: () => void;
    stopReading: () => void;
  } | null>(null);
  let shadowRef = $state<{
    readDemo: () => void;
    stopReading: () => void;
    stopAll: () => void;
  } | null>(null);

  let historyOpen = $state(false);
  let historyLoading = $state(false);
  let historyError = $state('');
  let historySessions = $state<EnglishCoachSession[]>([]);
  let historyBusyId = $state<string | null>(null);

  let materialOpen = $state(false);
  let materialTab = $state<'articles' | 'paste'>('articles');
  let pickerLoading = $state(false);
  let pickerError = $state('');
  let pickerArticles = $state<ArticleSummary[]>([]);
  let pickerBusyId = $state<string | null>(null);
  let pasteTitle = $state('');
  let pasteText = $state('');
  let pasteError = $state('');
  let pasteBusy = $state(false);

  let workMode = $derived<EnglishCoachMode>(
    detail ? (detail.activeTask?.mode ?? detail.session.mode) : 'translation'
  );
  let pausedModes = $derived.by(() => {
    if (!detail) return [] as EnglishCoachMode[];
    const seen = new Set<EnglishCoachMode>();
    const modes: EnglishCoachMode[] = [];
    for (const task of detail.tasks) {
      if (task.status !== 'paused' || task.mode === workMode || seen.has(task.mode)) continue;
      seen.add(task.mode);
      modes.push(task.mode);
    }
    return modes;
  });
  let feedKey = $derived(detail ? `${detail.session.id}:${detail.messages.length}` : '');

  $effect(() => {
    void feedKey;
    if (view !== 'workspace') return;
    void tick().then(() => {
      if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;
    });
  });

  onMount(() => {
    void boot();
  });

  onDestroy(() => {
    stopSpeaking();
    void draftRef?.flush();
  });

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  function inferMode(text: string): EnglishCoachMode {
    if (/听力|精听/.test(text)) return 'listening';
    if (/口语|跟读/.test(text)) return 'speaking';
    if (/作文|写作/.test(text)) return 'writing';
    if (/翻译|译文/.test(text)) return 'translation';
    if (/表达|搭配/.test(text)) return 'expressions';
    return 'translation';
  }

  function handoffMaterial(handoff: EnglishCoachHandoff): NewEnglishCoachMaterialInput {
    const articleTitle = handoff.articleTitle || '未命名文章';
    return {
      title: `${articleTitle} · 选段`,
      text: handoff.text,
      sourceType: 'reading',
      sourceId: handoff.articleId,
      sourceTitle: articleTitle,
      sourceBlockIndex: handoff.blockIndex,
      selection: handoff.text
    };
  }

  async function refreshHome() {
    homeLoading = true;
    homeError = '';
    try {
      homeState = await getEnglishCoachHome();
    } catch (error) {
      homeError = errorText(error, '读取练习记录失败，请重试。');
    } finally {
      homeLoading = false;
    }
  }

  async function boot() {
    booting = true;
    bootError = '';
    try {
      const handoff = readEnglishCoachHandoff();
      if (handoff) {
        try {
          const created = await createEnglishCoachSession({
            mode: 'translation',
            material: handoffMaterial(handoff)
          });
          clearEnglishCoachHandoff();
          detail = created;
          view = 'workspace';
          homeInput = '';
          coachInput = '';
          coachError = '';
          coachNotice = '';
          clarifyOptions = [];
          coachCollapsed = false;
        } catch (error) {
          bootError = errorText(error, '从阅读选段建立练习失败，请重试。');
        }
        void refreshHome();
        return;
      }

      if (legacyTab) {
        const mode = LEGACY_TAB_MODE[legacyTab];
        let opened: EnglishCoachSessionDetail | null = null;
        try {
          const last = await getLastEnglishCoachSession();
          if (last && last.session.mode === mode) opened = last;
        } catch {
          // Fall through to creating a new session for this mode.
        }
        if (!opened) {
          try {
            opened = await createEnglishCoachSession({ mode });
          } catch (error) {
            bootError = errorText(error, '无法打开练习工作区，请重试。');
          }
        }
        if (opened) {
          detail = opened;
          view = 'workspace';
          homeInput = '';
          coachInput = '';
          coachError = '';
          coachNotice = '';
          clarifyOptions = [];
          coachCollapsed = false;
        }
        void refreshHome();
        return;
      }

      await refreshHome();
    } finally {
      booting = false;
    }
  }

  function dismissBootError() {
    clearEnglishCoachHandoff();
    bootError = '';
    booting = false;
    void refreshHome();
  }

  function continueLast() {
    const last = homeState.lastSession;
    if (!last) return;
    stopSpeaking();
    detail = last;
    view = 'workspace';
    homeInput = '';
    coachInput = '';
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    coachCollapsed = false;
  }

  async function startMode(mode: EnglishCoachMode) {
    if (homeBusy || homeModeBusy) return;
    homeModeBusy = mode;
    homeError = '';
    try {
      const created = await createEnglishCoachSession({ mode });
      detail = created;
      view = 'workspace';
      homeInput = '';
      coachInput = '';
      coachError = '';
      coachNotice = '';
      clarifyOptions = [];
      coachCollapsed = false;
    } catch (error) {
      homeError = errorText(error, '创建练习失败，请重试。');
    } finally {
      homeModeBusy = null;
    }
  }

  async function sendFromComposer(textOverride?: string) {
    const text = (textOverride ?? homeInput).trim();
    if (homeBusy || !text) return;
    const mode = inferMode(text);
    homeBusy = true;
    homeError = '';
    let created: EnglishCoachSessionDetail;
    try {
      created = await createEnglishCoachSession({ mode });
    } catch (error) {
      homeError = errorText(error, '创建练习失败，请重试。');
      homeBusy = false;
      return;
    }
    try {
      const result = await sendEnglishCoachMessage(created.session.id, text);
      homeInput = '';
      detail = result.detail;
      view = 'workspace';
      coachInput = '';
      coachError = '';
      coachNotice = '';
      clarifyOptions = result.clarify ?? [];
      coachCollapsed = false;
      await handleTurnEffect(result);
    } catch (error) {
      homeError = errorText(error, '发送失败，请重试。');
      if (!homeInput.trim()) homeInput = text;
    } finally {
      homeBusy = false;
    }
  }

  async function handleTurnEffect(result: EnglishCoachTurnResult) {
    const effect = result.effect;
    if (!effect) return;
    const next = result.detail;

    if (effect === 'read') {
      const blocks = next.material?.blocks ?? [];
      if (!next.material || blocks.length === 0) {
        coachNotice = '请先选素材：从「英语读」选一篇文章，或粘贴一段文本，再让我读。';
        return;
      }
      await tick();
      const activeMode = next.activeTask?.mode ?? next.session.mode;
      if (activeMode === 'translation' || activeMode === 'writing') {
        if (draftRef) draftRef.readMaterial();
        else coachNotice = '已收到朗读指令，切到翻译或写作即可播放当前素材。';
      } else if (activeMode === 'speaking') {
        if (shadowRef) shadowRef.readDemo();
        else coachNotice = '已收到朗读指令，切到口语即可播放当前素材。';
      } else {
        coachNotice = '当前模式没有临时朗读；切到翻译或口语后会播放这段素材。';
      }
      return;
    }

    if (effect === 'stop-reading') {
      draftRef?.stopReading();
      shadowRef?.stopReading();
      stopSpeaking();
      coachNotice = '已停止朗读。';
      return;
    }

    if (effect === 'record') {
      const activeMode = next.activeTask?.mode ?? next.session.mode;
      if (activeMode !== 'speaking') {
        try {
          const switched = await switchEnglishCoachMode(next.session.id, 'speaking');
          if (detail && detail.session.id === next.session.id) detail = switched;
        } catch (error) {
          coachError = errorText(error, '切换到口语失败，请重试。');
          return;
        }
      }
      const latest = detail && detail.session.id === next.session.id ? detail : next;
      if (!latest.material || latest.material.blocks.every((block) => !block.text.trim())) {
        coachNotice = '还没有素材：先在左侧「换素材」选一篇、粘贴文本，或告诉 Coach 想练的主题生成一篇。';
        return;
      }
      coachNotice = '已到口语跟读：点击右侧「开始录音」就可以录音并回放。';
    }
  }

  async function submitWorkspaceMessage(text: string): Promise<boolean> {
    const trimmed = text.trim();
    if (!detail || sending || !trimmed) return false;
    const sessionId = detail.session.id;
    sending = true;
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    try {
      await draftRef?.flush();
      const result = await sendEnglishCoachMessage(sessionId, trimmed);
      if (!detail || detail.session.id !== sessionId) return false;
      detail = result.detail;
      clarifyOptions = result.clarify ?? [];
      await handleTurnEffect(result);
      return true;
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '发送失败，请重试。');
      }
      return false;
    } finally {
      sending = false;
    }
  }

  async function sendWorkspaceComposer(text: string) {
    if (await submitWorkspaceMessage(text)) coachInput = '';
  }

  async function pickClarify(option: string) {
    if (sending) return;
    await submitWorkspaceMessage(option);
  }

  async function switchMode(mode: EnglishCoachMode) {
    if (!detail || modeSwitching) return;
    if (workMode === mode) return;
    const sessionId = detail.session.id;
    modeSwitching = true;
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    try {
      await draftRef?.flush();
      draftRef?.stopReading();
      shadowRef?.stopAll();
      stopSpeaking();
      const switched = await switchEnglishCoachMode(sessionId, mode);
      if (!detail || detail.session.id !== sessionId) return;
      detail = switched;
    } catch (error) {
      if (detail && detail.session.id === sessionId) {
        coachError = errorText(error, '切换练习失败，请重试。');
      }
    } finally {
      modeSwitching = false;
    }
  }

  async function goHome() {
    if (view !== 'workspace') return;
    await draftRef?.flush();
    draftRef?.stopReading();
    shadowRef?.stopAll();
    stopSpeaking();
    detail = null;
    view = 'home';
    coachInput = '';
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    coachCollapsed = false;
    await refreshHome();
  }

  async function newConversation() {
    if (homeBusy || homeModeBusy || modeSwitching || sending) return;
    const wasWorkspace = view === 'workspace';
    if (detail) {
      await draftRef?.flush();
      draftRef?.stopReading();
      shadowRef?.stopAll();
      stopSpeaking();
    }
    detail = null;
    view = 'home';
    homeInput = '';
    coachInput = '';
    homeError = '';
    bootError = '';
    coachError = '';
    coachNotice = '';
    clarifyOptions = [];
    coachCollapsed = false;
    if (wasWorkspace) void refreshHome();
  }

  async function openHistory() {
    historyOpen = true;
    historyError = '';
    historyLoading = true;
    try {
      historySessions = await listEnglishCoachSessions();
    } catch (error) {
      historyError = errorText(error, '读取历史失败，请重试。');
    } finally {
      historyLoading = false;
    }
  }

  function closeHistory() {
    if (historyBusyId) return;
    historyOpen = false;
  }

  async function openHistorySession(session: EnglishCoachSession) {
    if (historyBusyId) return;
    historyBusyId = session.id;
    historyError = '';
    try {
      await draftRef?.flush();
      draftRef?.stopReading();
      shadowRef?.stopAll();
      stopSpeaking();
      const opened = await getEnglishCoachSession(session.id);
      if (!opened) {
        historyError = '这次练习已不存在。';
        return;
      }
      detail = opened;
      view = 'workspace';
      historyOpen = false;
      homeInput = '';
      coachInput = '';
      coachError = '';
      coachNotice = '';
      clarifyOptions = [];
      coachCollapsed = false;
    } catch (error) {
      historyError = errorText(error, '打开练习失败，请重试。');
    } finally {
      historyBusyId = null;
    }
  }

  async function deleteHistorySession(session: EnglishCoachSession) {
    if (historyBusyId) return;
    const label = sessionLabel(session);
    const ok = confirm(
      `${HISTORY_CONFIRM_PREFIX}「${label}」？\n\n删除后这次练习的对话、草稿和素材记录不可恢复。`
    );
    if (!ok) return;
    historyBusyId = session.id;
    historyError = '';
    try {
      const wasCurrent = detail?.session.id === session.id;
      if (wasCurrent) {
        draftRef?.stopReading();
        shadowRef?.stopAll();
        stopSpeaking();
      }
      await deleteEnglishCoachSession(session.id);
      historySessions = historySessions.filter((item) => item.id !== session.id);
      if (wasCurrent) {
        detail = null;
        view = 'home';
        homeInput = '';
        coachInput = '';
        coachError = '';
        coachNotice = '';
        clarifyOptions = [];
        coachCollapsed = false;
      }
      if (wasCurrent || view === 'home') void refreshHome();
    } catch (error) {
      historyError = errorText(error, '删除练习失败，请重试。');
    } finally {
      historyBusyId = null;
    }
  }

  function openMaterialDialog(tab: 'articles' | 'paste' = 'articles') {
    if (sending || modeSwitching || homeBusy || homeModeBusy) return;
    materialOpen = true;
    materialTab = tab;
    pickerError = '';
    pasteError = '';
    if (tab === 'articles') {
      pasteTitle = '';
      pasteText = '';
      void loadPickerArticles();
    }
  }

  function closeMaterialDialog() {
    if (pickerBusyId || pasteBusy) return;
    materialOpen = false;
  }

  async function loadPickerArticles() {
    pickerLoading = true;
    pickerError = '';
    try {
      const list = await listArticles();
      pickerArticles = list
        .filter((article) => article.role === 'english-reading' && article.readability === 'ok')
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    } catch (error) {
      pickerError = errorText(error, '读取英语读文章失败，请重试。');
    } finally {
      pickerLoading = false;
    }
  }

  async function selectPickerArticle(article: ArticleSummary) {
    if (pickerBusyId || pasteBusy) return;
    pickerBusyId = article.id;
    pickerError = '';
    try {
      let articleTitle = article.title || '未命名文章';
      try {
        const full = await getArticle(article.id);
        if (full?.title) articleTitle = full.title;
      } catch {
        // Fall back to the summary title when the full article cannot be read.
      }
      if (view === 'workspace' && detail) {
        const sessionId = detail.session.id;
        const material = await createEnglishCoachMaterialFromArticle(sessionId, article.id, {
          title: articleTitle
        });
        const updated = await setEnglishCoachMaterial(sessionId, material.id);
        if (detail && detail.session.id === sessionId) detail = updated;
        materialOpen = false;
      } else {
        const created = await createEnglishCoachSession({ mode: 'translation' });
        const material = await createEnglishCoachMaterialFromArticle(
          created.session.id,
          article.id,
          { title: articleTitle }
        );
        const updated = await setEnglishCoachMaterial(created.session.id, material.id);
        detail = updated;
        view = 'workspace';
        materialOpen = false;
        homeInput = '';
        coachInput = '';
        coachError = '';
        coachNotice = '';
        clarifyOptions = [];
        coachCollapsed = false;
      }
    } catch (error) {
      pickerError = errorText(error, '用这篇文章开始练习失败，请重试。');
    } finally {
      pickerBusyId = null;
    }
  }

  async function submitPaste() {
    if (pasteBusy) return;
    const text = pasteText.trim();
    if (!text) {
      pasteError = '请粘贴一段英文或中文文本。';
      return;
    }
    const title = pasteTitle.trim() || '粘贴文本';
    pasteBusy = true;
    pasteError = '';
    try {
      if (view === 'workspace' && detail) {
        const sessionId = detail.session.id;
        const material = await createEnglishCoachMaterial(sessionId, {
          title,
          text,
          sourceType: 'text'
        });
        const updated = await setEnglishCoachMaterial(sessionId, material.id);
        if (detail && detail.session.id === sessionId) detail = updated;
        materialOpen = false;
      } else {
        const created = await createEnglishCoachSession({
          material: { title, text, sourceType: 'text' }
        });
        detail = created;
        view = 'workspace';
        materialOpen = false;
        homeInput = '';
        coachInput = '';
        coachError = '';
        coachNotice = '';
        clarifyOptions = [];
        coachCollapsed = false;
      }
      pasteTitle = '';
      pasteText = '';
    } catch (error) {
      pasteError = errorText(error, '创建素材失败，请重试。');
    } finally {
      pasteBusy = false;
    }
  }
</script>

{#if booting}
  <div class="v-page english-coach-page">
    <p class="coach-loading" role="status">正在准备英语练…</p>
  </div>
{:else if view === 'home' || !detail}
  <div class="v-page english-coach-page">
    <CoachHome
      bind:input={homeInput}
      {homeState}
      loading={homeLoading}
      error={homeError}
      {bootError}
      busy={homeBusy || homeModeBusy !== null}
      modeBusy={homeModeBusy}
      onSend={(text) => void sendFromComposer(text)}
      onMode={(mode) => void startMode(mode)}
      onContinue={continueLast}
      onOpenHistory={() => void openHistory()}
      onNewChat={() => void newConversation()}
      onOpenArticles={() => openMaterialDialog('articles')}
      onOpenPaste={() => openMaterialDialog('paste')}
      onRetry={() => void boot()}
      onDismissBootError={dismissBootError}
    />
  </div>
{:else}
  <div class="v-page english-coach-page">
    <div class="coach-workspace">
      <div class="workspace-grid">
        <aside class="coach-panel tile-card" class:is-collapsed={coachCollapsed} aria-label="Coach 对话">
          <div class="coach-panel-head">
            <div class="coach-head-brand">
              <span class="coach-dot" aria-hidden="true"><Icon name="sparkles" size={16} /></span>
              <div class="coach-head-text">
                <strong>Coach</strong>
                <small>当前 · {MODE_LABELS[workMode]}</small>
                <span class="coach-session-title">{sessionLabel(detail.session)}</span>
              </div>
            </div>
            <div class="coach-nav-buttons">
              <button type="button" class="btn btn-sm" onclick={() => void goHome()}>← 主页</button>
              <button
                type="button"
                class="btn btn-sm"
                disabled={sending || modeSwitching}
                onclick={() => void newConversation()}
              >新对话</button>
              <button type="button" class="btn btn-sm" onclick={() => void openHistory()}>历史</button>
              <button
                type="button"
                class="btn btn-sm coach-collapse-btn"
                aria-expanded={!coachCollapsed}
                onclick={() => (coachCollapsed = !coachCollapsed)}
              >{coachCollapsed ? '展开 Coach' : '收起 Coach'}</button>
            </div>
          </div>

          <div class="coach-body">
            <div class="material-bar" aria-label="当前素材">
              <div class="material-bar-main">
                <span class="material-label">当前素材</span>
                {#if detail.material}
                  <strong class="material-bar-title">{detail.material.title}</strong>
                  {#if (detail.material.sourceTitle && detail.material.sourceTitle !== detail.material.title) || detail.material.sourceBlockIndex !== undefined}
                    <span class="material-source">
                      {#if detail.material.sourceTitle && detail.material.sourceTitle !== detail.material.title}
                        来自 {detail.material.sourceTitle}
                      {/if}
                      {#if detail.material.sourceBlockIndex !== undefined}
                        {#if detail.material.sourceTitle && detail.material.sourceTitle !== detail.material.title} · {/if}
                        第 {detail.material.sourceBlockIndex + 1} 段
                      {/if}
                    </span>
                  {/if}
                  {#if detail.material.selection}
                    <span class="material-selection">{detail.material.selection}</span>
                  {/if}
                {:else}
                  <span class="material-empty">尚未选择素材</span>
                {/if}
              </div>
              <button
                type="button"
                class="btn btn-sm"
                disabled={sending || modeSwitching}
                onclick={() => openMaterialDialog('articles')}
              >
                <Icon name="library" size={14} />换素材
              </button>
            </div>

            {#if coachNotice}
              <p class="coach-notice" role="status">{coachNotice}</p>
            {/if}
            {#if coachError}
              <p class="alert alert-error" role="alert">{coachError}</p>
            {/if}

            <div class="coach-feed" bind:this={feedEl} aria-live="polite" aria-label="对话记录">
              {#if detail.messages.length === 0}
                <p class="coach-empty-hint">
                  直接告诉 Coach 你想怎么练，或者点右侧开始。切换模式前会自动保存草稿；朗读与录音都只在你点击时开始。
                </p>
              {/if}
              {#each detail.messages as message (message.id)}
                {#if message.role === 'user'}
                  <div class="coach-msg is-user">{message.content}</div>
                {:else}
                  <div class="coach-msg is-coach">
                    <span class="coach-msg-name">Coach</span>
                    <p>{message.content}</p>
                  </div>
                {/if}
              {/each}
            </div>

            {#if pausedModes.length > 0}
              <div class="paused-row" role="group" aria-label="暂停的练习">
                <span class="v-hint">待恢复</span>
                {#each pausedModes as mode (mode)}
                  <button
                    type="button"
                    class="btn btn-sm paused-btn"
                    disabled={modeSwitching || sending}
                    onclick={() => void switchMode(mode)}
                  >
                    <Icon name="rotate" size={14} />恢复{MODE_LABELS[mode]}
                  </button>
                {/each}
              </div>
            {/if}

            <div class="mode-pills" role="group" aria-label="切换练习模式">
              {#each COACH_MODES as mode (mode)}
                <button
                  type="button"
                  class="mode-pill"
                  class:is-active={workMode === mode}
                  aria-pressed={workMode === mode}
                  disabled={modeSwitching || sending}
                  onclick={() => void switchMode(mode)}
                >{MODE_LABELS[mode]}</button>
              {/each}
            </div>

            {#if clarifyOptions.length > 0 && !sending}
              <div class="clarify-row" role="group" aria-label="可能的理解">
                {#each clarifyOptions as option (option)}
                  <button type="button" class="clarify-chip" onclick={() => void pickClarify(option)}>
                    {option}
                  </button>
                {/each}
              </div>
            {/if}

            <div class="coach-composer-wrap">
              <CoachComposer
                bind:value={coachInput}
                busy={sending || modeSwitching}
                onSend={(text) => void sendWorkspaceComposer(text)}
                onOpenArticles={() => openMaterialDialog('articles')}
                placeholder="告诉 Coach 下一步，例如「读一下这段」「换一篇」…"
                compact
              />
            </div>
          </div>
        </aside>

        <section class="work-panel tile-card" aria-label="练习工作区">
          <header class="work-head">
            <div class="work-head-text">
              <h2 class="work-title">{MODE_LABELS[workMode]} · {workbenchTitle(workMode)}</h2>
              {#if detail.material}
                <p class="work-sub">{detail.material.title}</p>
              {/if}
            </div>
            {#if workMode === 'speaking'}
              <span class="v-hint">录音回放与本地发音评分（安装评分包后可用）</span>
            {/if}
          </header>
          <div class="work-body">
            {#if workMode === 'translation' || workMode === 'writing'}
              {@const draftMode = workMode === 'writing' ? 'writing' : 'translation'}
              {#key `${detail.session.id}:${draftMode}`}
                <CoachDraftWorkbench
                  bind:this={draftRef}
                  sessionId={detail.session.id}
                  mode={draftMode}
                  {detail}
                  onSwitchMode={switchMode}
                  {onGoSettings}
                />
              {/key}
            {:else if workMode === 'listening'}
              {#if detail.material}
                <CoachListeningWorkbench material={detail.material} />
              {:else}
                <ListeningPane {onOpenArticle} />
              {/if}
            {:else if workMode === 'speaking'}
              <CoachShadowWorkbench
                bind:this={shadowRef}
                material={detail.material}
                onGoSettings={() => onGoSettings('local')}
              />
            {:else}
              <ExpressionsPane />
            {/if}
          </div>
        </section>
      </div>
    </div>
  </div>
{/if}

{#if historyOpen}
  <CoachModal title="练习历史" onClose={closeHistory} busy={historyBusyId !== null} wide>
    {#if historyLoading}
      <p class="v-hint" role="status">正在读取历史…</p>
    {:else if historyError}
      <p class="alert alert-error" role="alert">{historyError}</p>
    {:else if historySessions.length === 0}
      <p class="v-empty">
        <strong>还没有历史练习</strong>
        从首页开始一次翻译、听力或跟读，会话就会出现在这里。
      </p>
    {:else}
      <ul class="history-list">
        {#each historySessions as session (session.id)}
          <li class="history-item">
            <div class="history-main">
              <strong>{sessionLabel(session)}</strong>
              <span class="history-meta">
                {MODE_LABELS[session.mode]} · {formatRelativeTime(session.updatedAt)}
              </span>
            </div>
            <div class="history-actions">
              <button
                type="button"
                class="btn btn-sm btn-primary"
                disabled={historyBusyId !== null}
                onclick={() => void openHistorySession(session)}
              >{historyBusyId === session.id ? '打开中…' : '打开'}</button>
              <button
                type="button"
                class="btn btn-sm btn-danger"
                disabled={historyBusyId !== null}
                onclick={() => void deleteHistorySession(session)}
              >
                <Icon name="trash" size={14} />删除
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </CoachModal>
{/if}

{#if materialOpen}
  <CoachModal
    title={materialTab === 'paste' ? '粘贴一段文本' : '英语读 · 选择素材'}
    onClose={closeMaterialDialog}
    busy={pickerBusyId !== null || pasteBusy}
    wide
  >
    {#if materialTab === 'articles'}
      {#if pickerLoading}
        <p class="v-hint" role="status">正在读取英语读文章…</p>
      {:else if pickerError}
        <p class="alert alert-error" role="alert">{pickerError}</p>
      {:else if pickerArticles.length === 0}
        <p class="v-empty">
          <strong>还没有英语读文章</strong>
          先去书架导入或标记一篇英文文章，或者直接粘贴一段文本。
        </p>
      {:else}
        <ul class="picker-list">
          {#each pickerArticles as article (article.id)}
            <li>
              <button
                type="button"
                class="picker-item"
                disabled={pickerBusyId !== null}
                onclick={() => void selectPickerArticle(article)}
              >
                <span class="picker-title">{article.title || '未命名文章'}</span>
                <span class="picker-meta">{article.wordCount ? `${article.wordCount} 词` : '英语读'}</span>
                <span class="picker-action">{pickerBusyId === article.id ? '正在添加…' : '用作素材'}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="modal-footer">
        <button
          type="button"
          class="btn btn-sm"
          disabled={pickerBusyId !== null}
          onclick={() => {
            materialTab = 'paste';
            pasteError = '';
          }}
        >
          <Icon name="note" size={15} />粘贴一段文本
        </button>
      </div>
    {:else}
      <form
        class="paste-form"
        onsubmit={(event) => {
          event.preventDefault();
          void submitPaste();
        }}
      >
        <label class="v-field">
          标题（可选）
          <input bind:value={pasteTitle} placeholder="例如：学术写作常用句式" disabled={pasteBusy} />
        </label>
        <label class="v-field">
          正文
          <textarea
            rows="7"
            bind:value={pasteText}
            placeholder="粘贴一段英文或中文文本，可以保留换行…"
            disabled={pasteBusy}
          ></textarea>
        </label>
        {#if pasteError}
          <p class="alert alert-error" role="alert">{pasteError}</p>
        {/if}
        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-sm"
            disabled={pasteBusy}
            onclick={() => {
              materialTab = 'articles';
              pasteError = '';
            }}
          >返回选文章</button>
          <button type="submit" class="btn btn-sm btn-primary" disabled={pasteBusy || !pasteText.trim()}>
            {pasteBusy ? '正在创建…' : view === 'workspace' ? '使用这段文本' : '开始练习'}
          </button>
        </div>
      </form>
    {/if}
  </CoachModal>
{/if}

<style>
  .english-coach-page {
    max-width: var(--content-max, 1440px);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 20px) var(--page-gutter, 32px) 40px;
  }

  .coach-loading {
    margin: 0;
    padding: 48px 0;
    text-align: center;
    font-size: 14px;
    color: var(--ink-2);
  }

  .coach-workspace {
    width: 100%;
  }

  .workspace-grid {
    display: grid;
    grid-template-columns: minmax(320px, 35fr) 65fr;
    gap: 16px;
    height: calc(100dvh - 176px);
    min-height: 600px;
    align-items: stretch;
  }

  .coach-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 14px 14px 12px;
    overflow: hidden;
  }

  .coach-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    flex: none;
  }

  .coach-head-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .coach-dot {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
    flex: none;
  }

  .coach-head-text {
    min-width: 0;
  }

  .coach-head-text strong {
    display: block;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.2;
    color: var(--ink);
  }

  .coach-head-text small {
    display: block;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .coach-session-title {
    display: block;
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11.5px;
    color: var(--ink-2);
  }

  .coach-nav-buttons {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .coach-nav-buttons .btn {
    min-height: 28px;
    padding: 0 9px;
    border-radius: 8px;
    font-size: 12px;
  }

  .coach-collapse-btn {
    display: none;
  }

  .coach-body {
    display: flex;
    flex-direction: column;
    gap: 9px;
    flex: 1;
    min-height: 0;
  }

  .material-bar {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    flex: none;
  }

  .material-bar-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .material-label {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--green-700);
  }

  .material-bar-title {
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .material-source,
  .material-empty {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .material-selection {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }

  .coach-notice {
    margin: 0;
    padding: 7px 10px;
    border-radius: 9px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12px;
    line-height: 1.55;
    flex: none;
  }

  .coach-feed {
    flex: 1;
    min-height: 100px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 2px 2px 4px;
  }

  .coach-empty-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  .coach-msg {
    max-width: 94%;
    font-size: 13.5px;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .coach-msg.is-user {
    align-self: flex-end;
    padding: 8px 12px;
    border-radius: 14px 14px 4px 14px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .coach-msg.is-coach {
    align-self: flex-start;
    padding: 8px 11px;
    border: 1px solid var(--rule);
    border-radius: 14px 14px 14px 4px;
    background: var(--card);
    color: var(--ink);
  }

  .coach-msg-name {
    display: block;
    margin-bottom: 2px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .coach-msg p {
    margin: 0;
  }

  .paused-row,
  .clarify-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    flex: none;
  }

  .paused-btn {
    min-height: 26px;
    padding: 0 9px;
    font-size: 11.5px;
  }

  .mode-pills {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    flex: none;
  }

  .mode-pill {
    padding: 5px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .mode-pill:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--ink);
  }

  .mode-pill.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
    font-weight: 700;
  }

  .mode-pill:focus-visible,
  .clarify-chip:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .clarify-chip {
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--card);
    color: var(--green-800);
    font-size: 12px;
    font-weight: 600;
  }

  .clarify-chip:hover {
    background: var(--green-wash);
  }

  .coach-composer-wrap {
    flex: none;
    padding-top: 2px;
  }

  .work-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 0;
    overflow: hidden;
  }

  .work-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 14px;
    flex-wrap: wrap;
    padding: 13px 18px 11px;
    border-bottom: 1px solid var(--rule);
    flex: none;
  }

  .work-head-text {
    min-width: 0;
  }

  .work-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    line-height: 1.3;
    color: var(--ink);
  }

  .work-sub {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .work-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 18px 22px;
  }

  .history-list,
  .picker-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .history-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .history-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .history-main strong {
    font-size: 14px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .history-meta {
    font-size: 12px;
    color: var(--ink-3);
  }

  .history-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .picker-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    width: 100%;
    padding: 10px 12px;
    text-align: left;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .picker-item:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: var(--green-wash);
  }

  .picker-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .picker-title {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .picker-meta {
    flex: none;
    font-size: 12px;
    color: var(--ink-3);
  }

  .picker-action {
    flex: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--green-700);
  }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }

  .paste-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .paste-form textarea {
    min-height: 150px;
    resize: vertical;
    line-height: 1.65;
  }

  @media (max-width: 900px) {
    .english-coach-page {
      padding: var(--page-top-pad, 14px) 14px 30px;
    }

    .workspace-grid {
      display: flex;
      flex-direction: column;
      height: auto;
      min-height: 0;
      gap: 12px;
    }

    .work-panel {
      order: -1;
    }

    .work-body {
      overflow: visible;
      padding: 12px 12px 16px;
    }

    .work-head {
      padding: 11px 12px 9px;
    }

    .coach-panel {
      overflow: visible;
      padding: 12px;
    }

    .coach-feed {
      max-height: 230px;
    }

    .coach-collapse-btn {
      display: inline-flex;
    }

    .coach-panel.is-collapsed .coach-body {
      display: none;
    }
  }

  @media (max-width: 719px) {
    .coach-nav-buttons .btn {
      min-height: 30px;
    }

    .work-title {
      font-size: 16px;
    }

    .picker-item {
      flex-wrap: wrap;
    }

    .picker-title {
      flex-basis: 100%;
    }
  }
</style>
