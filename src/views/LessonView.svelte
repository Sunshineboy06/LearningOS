<script lang="ts">
  import { untrack } from 'svelte';
  import {
    addLessonAssets,
    confirmLessonNotes,
    createLessonMark,
    deleteLessonAsset,
    deleteLessonMark,
    getLesson,
    getLessonAssetBlob,
    getSpace,
    listArticles,
    listInquiries,
    listLessonAssets,
    listLessonMarks,
    listLessons,
    onArticlesChanged,
    onInquiriesChanged,
    onLessonsChanged,
    organizeLesson,
    processLessonAsset,
    saveLastLearningLocation,
    updateLesson,
    updateLessonAsset,
    updateLessonMark,
    type ArticleSummary,
    type Inquiry,
    type Lesson,
    type LessonAsset,
    type LessonAssetKind,
    type LessonMark,
    type LessonMarkKind,
    type StudySpace
  } from '../lib';
  import { aiReady } from '../components/aiReady';
  import CompanionPanel from '../components/CompanionPanel.svelte';
  import { registerCompanionToggle } from '../components/companionHotkey';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';

  interface Props {
    lessonId: string;
    onBack: (spaceId: string) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings: (focus?: 'ai') => void;
    onNavigate: (hash: string) => void;
  }

  let { lessonId, onBack, onOpenArticle, onGoSettings, onNavigate }: Props = $props();

  type Pane = 'live' | 'assets' | 'board' | 'notes';
  const PANES: { id: Pane; label: string; icon: IconName }[] = [
    { id: 'live', label: '课中', icon: 'lesson' },
    { id: 'assets', label: '课后素材', icon: 'upload' },
    { id: 'board', label: '板书对照', icon: 'image' },
    { id: 'notes', label: '课堂笔记', icon: 'note' }
  ];

  const MARK_KINDS: { id: LessonMarkKind; label: string }[] = [
    { id: 'revisit', label: '回头再看' },
    { id: 'confused', label: '没听懂' },
    { id: 'important', label: '老师强调' }
  ];

  const KIND_LABEL: Record<LessonAssetKind, string> = {
    board: '板书', photo: '照片', audio: '录音', transcript: '转写', slides: '课件', file: '文件'
  };

  let lesson = $state<Lesson | null>(null);
  let space = $state<StudySpace | null>(null);
  let siblings = $state<Lesson[]>([]);
  let assets = $state<LessonAsset[]>([]);
  let marks = $state<LessonMark[]>([]);
  let inquiries = $state<Inquiry[]>([]);
  let materials = $state<ArticleSummary[]>([]);
  let loading = $state(true);
  let pane = $state<Pane | null>(null);
  // On laptop-width screens the centre column needs the room; the rail stays one click away.
  let showRail = $state(typeof window === 'undefined' || window.innerWidth >= 1500);
  let showCompanion = $state(true);
  $effect(() => registerCompanionToggle(() => (showCompanion = !showCompanion)));
  let notice = $state('');
  let error = $state('');

  let markKind = $state<LessonMarkKind>('revisit');
  let markText = $state('');

  let dragging = $state(false);
  let uploading = $state(false);
  let assetInput = $state<HTMLInputElement | null>(null);
  let processing = $state<Record<string, boolean>>({});

  let boardId = $state<string | null>(null);
  let boardUrl = $state<string | null>(null);
  let boardText = $state('');
  let boardDirty = $state(false);
  let boardPreview = $state(false);

  let organizing = $state(false);
  let draft = $state('');
  let editingNotes = $state(false);
  let notesText = $state('');
  let organizeAbort: AbortController | null = null;
  let editingTitle = $state(false);
  let titleText = $state('');

  let activePane = $derived<Pane>(
    pane ?? (lesson?.status === 'organized' ? 'notes' : lesson?.status === 'pending' ? 'assets' : 'live')
  );
  let boards = $derived(assets.filter((a) => a.kind === 'board' || a.kind === 'photo'));
  let selectedBoard = $derived(boards.find((a) => a.id === boardId) ?? boards[0] ?? null);
  let linkedMaterials = $derived(materials.filter((m) => lesson?.articleIds.includes(m.id)));
  let unlinkedMaterials = $derived(materials.filter((m) => !lesson?.articleIds.includes(m.id)));
  let openMarks = $derived(marks.filter((m) => !m.resolved));

  async function refresh() {
    const id = lessonId;
    const l = await getLesson(id);
    if (id !== lessonId) return;
    lesson = l ?? null;
    if (!l) {
      loading = false;
      return;
    }
    const [sp, sib, as, mk, inq, mats] = await Promise.all([
      space?.id === l.spaceId ? Promise.resolve(space) : getSpace(l.spaceId),
      listLessons(l.spaceId),
      listLessonAssets(id),
      listLessonMarks({ lessonId: id }),
      listInquiries({ lessonId: id }),
      listArticles({ spaceId: l.spaceId })
    ]);
    if (id !== lessonId) return;
    space = sp ?? null;
    siblings = sib;
    assets = as;
    marks = mk;
    inquiries = inq;
    materials = mats;
    if (!draft && l.draftMarkdown) draft = l.draftMarkdown;
    loading = false;
  }

  $effect(() => {
    void lessonId;
    loading = true;
    void refresh();
    const unsubs = [
      onLessonsChanged(() => void refresh()),
      onInquiriesChanged(() => void refresh()),
      onArticlesChanged(() => void refresh())
    ];
    return () => {
      for (const u of unsubs) u();
      organizeAbort?.abort();
    };
  });

  $effect(() => {
    if (!lesson || !space) return;
    saveLastLearningLocation({
      route: `#/lessons/${encodeURIComponent(lesson.id)}`,
      label: `${space.name} · ${lesson.title}`,
      spaceId: space.id
    });
  });

  // Refreshes hand us new asset objects; only reset the editor when the board or its recognised
  // text really changed, so unsaved edits survive unrelated updates.
  let boardAssetId = $derived(selectedBoard?.id ?? null);
  let boardSource = $derived(selectedBoard?.recognizedMarkdown ?? selectedBoard?.text ?? '');

  $effect(() => {
    void boardAssetId;
    const source = boardSource;
    untrack(() => {
      if (boardDirty && boardText !== source) return;
      boardText = source;
      boardDirty = false;
    });
  });

  $effect(() => {
    void boardAssetId;
    untrack(() => {
      boardDirty = false;
      boardText = boardSource;
    });
  });

  // Load the original board image for the comparison view.
  $effect(() => {
    const id = boardAssetId;
    let url: string | null = null;
    let cancelled = false;
    if (id) {
      void getLessonAssetBlob(id).then((blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        boardUrl = url;
      });
    } else {
      boardUrl = null;
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  });

  function flash(text: string) {
    notice = text;
    setTimeout(() => {
      if (notice === text) notice = '';
    }, 3200);
  }

  async function addMark() {
    if (!lesson) return;
    const text = markText.trim() || MARK_KINDS.find((k) => k.id === markKind)!.label;
    await createLessonMark({ lessonId: lesson.id, kind: markKind, text });
    markText = '';
  }

  async function endLive() {
    if (!lesson) return;
    await updateLesson(lesson.id, { status: 'pending' });
    pane = 'assets';
  }

  async function saveTitle() {
    if (!lesson) return;
    const title = titleText.trim();
    if (title && title !== lesson.title) await updateLesson(lesson.id, { title });
    editingTitle = false;
  }

  async function uploadFiles(files: File[]) {
    if (!lesson || files.length === 0) return;
    uploading = true;
    error = '';
    try {
      const result = await addLessonAssets(lesson.id, files);
      const parts = [];
      if (result.added.length) parts.push(`收下 ${result.added.length} 份`);
      if (result.duplicates.length) parts.push(`${result.duplicates.length} 份之前已经传过，没有重复保存`);
      flash(parts.join('，') || '没有新文件');
    } catch (e) {
      error = e instanceof Error ? e.message : '保存失败';
    } finally {
      uploading = false;
      if (assetInput) assetInput.value = '';
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    void uploadFiles(Array.from(e.dataTransfer?.files ?? []));
  }

  async function processAsset(asset: LessonAsset) {
    if (!aiReady() && (asset.kind === 'board' || asset.kind === 'photo')) {
      error = '识别板书需要一个支持看图的 AI 模型。也可以直接在「板书对照」里手动录入。';
      return;
    }
    processing = { ...processing, [asset.id]: true };
    error = '';
    try {
      await processLessonAsset(asset.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '识别失败';
    } finally {
      processing = { ...processing, [asset.id]: false };
    }
  }

  async function saveBoard(verified?: boolean) {
    if (!selectedBoard) return;
    // A plain save never clears the "unsure" marks: the core moves them along with the edit.
    // Only an explicit "checked against the original" removes them.
    const saved = await updateLessonAsset(selectedBoard.id, {
      recognizedMarkdown: boardText,
      ...(verified === true ? { verified: true, lowConfidence: [] } : {}),
      ...(verified === false ? { verified: false } : {})
    });
    boardDirty = false;
    const left = saved?.lowConfidence?.length ?? 0;
    flash(verified === true ? '已标记为核对过' : verified === false ? '已撤销核对，可以重新识别' : left > 0 ? `已保存，还有 ${left} 处待核对` : '已保存');
  }

  /** Text with low-confidence spans cut out so they can be highlighted as plain text nodes. */
  let boardSegments = $derived.by(() => {
    const asset = selectedBoard;
    const text = asset?.recognizedMarkdown ?? '';
    const spans = [...(asset?.lowConfidence ?? [])].sort((a, b) => a.start - b.start);
    const out: { text: string; low: boolean; note?: string }[] = [];
    let at = 0;
    for (const s of spans) {
      if (s.start < at || s.end > text.length) continue;
      if (s.start > at) out.push({ text: text.slice(at, s.start), low: false });
      out.push({ text: text.slice(s.start, s.end), low: true, note: s.note });
      at = s.end;
    }
    if (at < text.length) out.push({ text: text.slice(at), low: false });
    return out;
  });

  async function organize() {
    if (!lesson || organizing) return;
    organizing = true;
    error = '';
    const controller = new AbortController();
    organizeAbort = controller;
    try {
      draft = await organizeLesson(lesson.id, {
        useAi: aiReady(),
        signal: controller.signal,
        onDelta: (_d, full) => (draft = full)
      });
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '整理失败';
    } finally {
      organizing = false;
      organizeAbort = null;
    }
  }

  async function confirmDraft() {
    if (!lesson || !draft.trim()) return;
    await confirmLessonNotes(lesson.id, draft);
    flash('已存为课堂笔记，也同步进了足迹的知识库');
  }

  async function saveNotes() {
    if (!lesson) return;
    await confirmLessonNotes(lesson.id, notesText);
    editingNotes = false;
    flash('笔记已保存');
  }

  async function linkMaterial(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    const id = select.value;
    select.value = '';
    if (!lesson || !id) return;
    await updateLesson(lesson.id, { articleIds: [...lesson.articleIds, id] });
  }

  async function unlinkMaterial(id: string) {
    if (!lesson) return;
    await updateLesson(lesson.id, { articleIds: lesson.articleIds.filter((a) => a !== id) });
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function time(ms: number): string {
    return new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
</script>

{#if loading}
  <div class="v-page"><p class="v-empty" role="status">正在打开课堂…</p></div>
{:else if !lesson}
  <div class="v-page">
    <div class="v-empty"><strong>找不到这节课</strong>它可能已经被删除了。</div>
    <button type="button" class="btn" onclick={() => onNavigate('/spaces')}>返回课程</button>
  </div>
{:else}
  <div class="workspace" class:no-rail={!showRail} class:no-companion={!showCompanion}>
    <header class="ws-head">
      <button type="button" class="back" onclick={() => onBack(lesson!.spaceId)}>
        <Icon name="back" size={15} />{space?.name ?? '课程'}
      </button>
      <div class="ws-title">
        {#if editingTitle}
          <input
            class="v-input title-input"
            bind:value={titleText}
            onblur={saveTitle}
            onkeydown={(e) => e.key === 'Enter' && saveTitle()}
            aria-label="课堂标题"
          />
        {:else}
          <h1>
            <button type="button" class="title-btn" title="改标题" onclick={() => { titleText = lesson!.title; editingTitle = true; }}>
              {lesson.title}
            </button>
          </h1>
        {/if}
        <span class="v-hint">{lesson.date}</span>
        {#if lesson.status === 'live'}
          <span class="v-chip is-accent">上课中</span>
        {:else if lesson.status === 'pending'}
          <span class="v-chip is-warn">待整理</span>
        {:else}
          <span class="v-chip is-ok">已整理</span>
        {/if}
      </div>
      <div class="ws-actions">
        {#if lesson.status === 'live'}
          <button type="button" class="btn btn-sm" onclick={endLive}>下课了，去整理</button>
        {/if}
        <button type="button" class="icon-btn" aria-pressed={showRail} title="课程资料栏" onclick={() => (showRail = !showRail)}>
          <Icon name="panel-left" size={17} />
        </button>
        <button type="button" class="icon-btn" aria-pressed={showCompanion} title="AI 伴学（Ctrl + J）" aria-label="AI 伴学" onclick={() => (showCompanion = !showCompanion)}>
          <Icon name="panel-right" size={17} />
        </button>
      </div>
    </header>

    {#if notice}<p class="toast" role="status">{notice}</p>{/if}
    {#if error}<p class="alert alert-error ws-error" role="alert">{error}</p>{/if}

    {#if showRail}
      <aside class="rail" aria-label="课程资料与课堂">
        <h2 class="rail-title">本讲课件</h2>
        {#if linkedMaterials.length === 0}
          <p class="v-hint">还没关联课件。可以从课程资料里选，或者把 PDF/PPT 拖进「课后素材」。</p>
        {:else}
          <ul class="rail-list">
            {#each linkedMaterials as m (m.id)}
              <li>
                <button type="button" class="rail-link" onclick={() => onOpenArticle(m.id)}>{m.title}</button>
                <button type="button" class="icon-btn tiny" aria-label="取消关联" onclick={() => unlinkMaterial(m.id)}>
                  <Icon name="close" size={11} />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if unlinkedMaterials.length > 0}
          <select class="v-input rail-select" onchange={linkMaterial} aria-label="从课程资料关联">
            <option value="">从课程资料关联…</option>
            {#each unlinkedMaterials as m (m.id)}<option value={m.id}>{m.title}</option>{/each}
          </select>
        {/if}

        <h2 class="rail-title">这门课的课堂</h2>
        <ul class="rail-list">
          {#each siblings as s (s.id)}
            <li>
              <a class="rail-link" href={`#/lessons/${encodeURIComponent(s.id)}`} aria-current={s.id === lesson.id ? 'page' : undefined}>
                {s.title}<small>{s.date.slice(5)}</small>
              </a>
            </li>
          {/each}
        </ul>
      </aside>
    {/if}

    <main class="center">
      <div class="v-tabs" role="tablist" aria-label="课堂内容">
        {#each PANES as p (p.id)}
          <button type="button" role="tab" class="v-tab" aria-selected={activePane === p.id} onclick={() => (pane = p.id)}>
            <Icon name={p.icon} size={14} />{p.label}
            {#if p.id === 'live' && openMarks.length > 0}<small>{openMarks.length}</small>{/if}
            {#if p.id === 'assets' && assets.length > 0}<small>{assets.length}</small>{/if}
          </button>
        {/each}
      </div>

      {#if activePane === 'live'}
        <section class="pane">
          <p class="v-hint">
            边听边开着。跳步了就在右边追问，或者先记一笔「回头再看」，不打断听课。这里的标记和提问都归到这一讲。
          </p>
          <form class="mark-form" onsubmit={(e) => { e.preventDefault(); void addMark(); }}>
            <div class="mark-kinds" role="group" aria-label="标记类型">
              {#each MARK_KINDS as k (k.id)}
                <button type="button" class="v-chip" aria-pressed={markKind === k.id} onclick={() => (markKind = k.id)}>{k.label}</button>
              {/each}
            </div>
            <input class="v-input" bind:value={markText} placeholder="哪里？比如：第二个等号怎么来的（可留空）" />
            <button type="submit" class="btn btn-sm btn-primary">记一笔</button>
          </form>

          <h3 class="v-section-title">标记 <small>{openMarks.length} 处未解决</small></h3>
          {#if marks.length === 0}
            <p class="v-hint">还没有标记。</p>
          {:else}
            <ul class="v-list">
              {#each marks as m (m.id)}
                <li class="mark-row" class:is-done={m.resolved}>
                  <span class="v-chip">{MARK_KINDS.find((k) => k.id === m.kind)?.label}</span>
                  <span class="mark-text">{m.text}</span>
                  <span class="v-row-aside">{time(m.createdAt)}</span>
                  <button type="button" class="btn btn-sm btn-ghost" onclick={() => updateLessonMark(m.id, { resolved: !m.resolved })}>
                    {m.resolved ? '重新打开' : '弄懂了'}
                  </button>
                  <button type="button" class="icon-btn tiny" aria-label="删除标记" onclick={() => deleteLessonMark(m.id)}>
                    <Icon name="trash" size={12} />
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          <h3 class="v-section-title">这一讲问过的问题 <small>{inquiries.length} 个</small></h3>
          {#if inquiries.length === 0}
            <p class="v-hint">在右边问的问题会自动出现在这里，也会进入「足迹 · 我的问题」。</p>
          {:else}
            <ul class="v-list">
              {#each inquiries as q (q.id)}
                <li>
                  <a class="v-row" href={`#/footprints?inquiry=${encodeURIComponent(q.id)}`}>
                    <span class="v-row-main"><span class="v-row-title">{q.text}</span></span>
                    <span class="v-chip" class:is-ok={q.status !== 'open'}>{q.status === 'open' ? '待验证' : q.status === 'understood' ? '懂了' : '已验证'}</span>
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {:else if activePane === 'assets'}
        <section class="pane">
          <div
            class="drop"
            class:is-over={dragging}
            role="button"
            tabindex="0"
            aria-label="添加板书照片、录音转写或课件"
            ondragover={(e) => { e.preventDefault(); dragging = true; }}
            ondragleave={() => (dragging = false)}
            ondrop={onDrop}
            onclick={() => assetInput?.click()}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && assetInput?.click()}
          >
            <Icon name="upload" size={22} />
            <strong>{uploading ? '正在保存…' : '把板书照片、录音转写（txt / srt / vtt）、课件拖到这里'}</strong>
            <span class="v-hint">原图原样保存，重复的文件只存一份。录音的本地转写之后会作为功能包提供。</span>
            <input
              bind:this={assetInput}
              type="file"
              multiple
              hidden
              accept="image/*,audio/*,.txt,.md,.srt,.vtt,.pdf,.ppt,.pptx,.docx"
              onchange={(e) => uploadFiles(Array.from((e.currentTarget as HTMLInputElement).files ?? []))}
            />
          </div>

          {#if assets.length === 0}
            <p class="v-hint">还没有素材。</p>
          {:else}
            <ul class="v-list">
              {#each assets as a (a.id)}
                <li class="asset-row">
                  <span class="v-chip">{KIND_LABEL[a.kind]}</span>
                  <span class="v-row-main">
                    <span class="v-row-title">{a.name}</span>
                    <span class="v-row-meta">
                      <span>{formatSize(a.size)}</span>
                      {#if a.processState === 'done'}<span>已识别{a.verified ? ' · 已核对' : ''}</span>{/if}
                      {#if a.processState === 'failed'}<span class="bad">识别失败：{a.processError}</span>{/if}
                      {#if a.lowConfidence?.length}<span>{a.lowConfidence.length} 处看不清</span>{/if}
                    </span>
                  </span>
                  {#if a.kind === 'board' || a.kind === 'photo'}
                    <button type="button" class="btn btn-sm" disabled={processing[a.id] || a.verified}
                      title={a.verified ? '已核对过，为避免覆盖你的核对结果不再重新识别' : undefined} onclick={() => processAsset(a)}>
                      {processing[a.id] ? '识别中…' : a.verified ? '已核对' : a.processState === 'done' ? '重新识别' : '识别公式'}
                    </button>
                    <button type="button" class="btn btn-sm btn-ghost" onclick={() => { boardId = a.id; pane = 'board'; }}>对照</button>
                  {:else if a.kind === 'transcript'}
                    <button type="button" class="btn btn-sm btn-ghost" disabled={processing[a.id]} onclick={() => processAsset(a)}>整理分段</button>
                  {/if}
                  <button type="button" class="icon-btn tiny" aria-label="删除素材" onclick={() => deleteLessonAsset(a.id)}>
                    <Icon name="trash" size={12} />
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          <div class="v-actions">
            <button type="button" class="btn btn-primary" onclick={() => (pane = 'notes')}>
              <Icon name="sparkles" size={15} />合流整理成笔记
            </button>
          </div>
        </section>
      {:else if activePane === 'board'}
        <section class="pane">
          {#if boards.length === 0}
            <div class="v-empty"><strong>还没有板书照片</strong>先在「课后素材」里拖入照片。</div>
          {:else}
            <div class="board-picker" role="tablist" aria-label="选择板书">
              {#each boards as b, i (b.id)}
                <button type="button" role="tab" class="v-chip board-tab" aria-selected={selectedBoard?.id === b.id} onclick={() => (boardId = b.id)}>
                  {i + 1}{b.verified ? ' ✓' : ''}
                </button>
              {/each}
            </div>
            {#if selectedBoard}
              <div class="board-compare">
                <figure class="board-original">
                  {#if boardUrl}<img src={boardUrl} alt="原始板书：{selectedBoard.name}" />{/if}
                  <figcaption class="v-hint">原图 · {selectedBoard.name}</figcaption>
                </figure>
                <div class="board-text">
                  {#if !selectedBoard.recognizedMarkdown && !boardDirty && !boardText}
                    <p class="v-hint">还没识别。可以点「识别公式」，也可以直接照着原图手动录入（支持 Markdown 和 $LaTeX$）。</p>
                  {/if}
                  {#if (selectedBoard.lowConfidence?.length ?? 0) > 0 && !boardDirty}
                    <p class="v-hint low-note">黄色是识别时没看清的地方，请对照原图确认。AI 不会替你补上缺的推导。</p>
                    <pre class="segments">{#each boardSegments as seg, i (i)}{#if seg.low}<mark title={seg.note ?? '看不清'}>{seg.text}</mark>{:else}{seg.text}{/if}{/each}</pre>
                  {/if}
                  <div class="board-toggle">
                    <button type="button" class="v-chip" aria-pressed={!boardPreview} onclick={() => (boardPreview = false)}>编辑</button>
                    <button type="button" class="v-chip" aria-pressed={boardPreview} onclick={() => (boardPreview = true)}>预览公式</button>
                  </div>
                  {#if boardPreview}
                    <div class="preview"><SafeMarkdown source={boardText} /></div>
                  {:else}
                    <textarea class="v-input board-input" bind:value={boardText} oninput={() => (boardDirty = true)} aria-label="整理后的板书"></textarea>
                  {/if}
                  <div class="v-actions">
                    {#if selectedBoard.verified}
                      <span class="v-chip is-ok">已核对</span>
                      <button type="button" class="btn btn-sm" disabled={!boardDirty} onclick={() => saveBoard()}>保存修改</button>
                      <button type="button" class="btn btn-sm btn-ghost" onclick={() => saveBoard(false)}>撤销核对</button>
                      <span class="v-hint">已核对的板书不再重新识别，免得覆盖你的核对结果。</span>
                    {:else}
                      <button type="button" class="btn btn-sm" disabled={processing[selectedBoard.id]} onclick={() => processAsset(selectedBoard!)}>
                        {processing[selectedBoard.id] ? '识别中…' : selectedBoard.processState === 'done' ? '重新识别' : '识别公式'}
                      </button>
                      <button type="button" class="btn btn-sm" disabled={!boardDirty} onclick={() => saveBoard()}>保存修改</button>
                      <button type="button" class="btn btn-sm btn-primary" onclick={() => saveBoard(true)}>
                        <Icon name="check" size={13} />核对无误
                      </button>
                      {#if (selectedBoard.lowConfidence?.length ?? 0) > 0}
                        <span class="v-hint">还有 {selectedBoard.lowConfidence?.length} 处待核对，普通保存不会去掉这些标记。</span>
                      {/if}
                    {/if}
                  </div>
                </div>
              </div>
            {/if}
          {/if}
        </section>
      {:else}
        <section class="pane">
          {#if lesson.notesMarkdown && !editingNotes}
            <div class="v-actions top-actions">
              <button type="button" class="btn btn-sm" onclick={() => { notesText = lesson!.notesMarkdown ?? ''; editingNotes = true; }}>
                <Icon name="pen" size={13} />编辑
              </button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={organize} disabled={organizing}>重新合流一份草稿</button>
            </div>
            <article class="notes"><SafeMarkdown source={lesson.notesMarkdown} /></article>
            {#if draft && draft !== lesson.notesMarkdown}
              <details class="draft-details">
                <summary>新的整理草稿（还没替换笔记）</summary>
                <textarea class="v-input draft-input" bind:value={draft} aria-label="整理草稿"></textarea>
                <button type="button" class="btn btn-sm btn-primary" onclick={confirmDraft}>用草稿替换笔记</button>
              </details>
            {/if}
          {:else if editingNotes}
            <textarea class="v-input notes-input" bind:value={notesText} aria-label="课堂笔记"></textarea>
            <div class="v-actions">
              <button type="button" class="btn btn-primary btn-sm" onclick={saveNotes}>保存</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (editingNotes = false)}>取消</button>
            </div>
          {:else}
            <p class="v-hint">
              把这一讲的板书识别、转写、课件、课上提问和标记合流成一份草稿。{aiReady() ? '会调用强推理模型。' : '没配 AI 时按原样拼在一起，你再手动整理。'}
              草稿要你确认后才会成为笔记。
            </p>
            <div class="v-actions">
              <button type="button" class="btn btn-primary" onclick={organize} disabled={organizing}>
                <Icon name="sparkles" size={15} />{organizing ? '正在合流…' : draft ? '重新合流' : '开始合流整理'}
              </button>
              {#if organizing}<button type="button" class="btn btn-sm" onclick={() => organizeAbort?.abort()}>停止</button>{/if}
            </div>
            {#if draft}
              <div class="v-split draft-split">
                <textarea class="v-input draft-input" bind:value={draft} aria-label="整理草稿"></textarea>
                <div class="preview"><SafeMarkdown source={draft} /></div>
              </div>
              <div class="v-actions">
                <button type="button" class="btn btn-primary" disabled={organizing} onclick={confirmDraft}>
                  <Icon name="check" size={15} />确认为课堂笔记
                </button>
              </div>
            {/if}
          {/if}
        </section>
      {/if}
    </main>

    {#if showCompanion}
      <aside class="side">
        <CompanionPanel
          title="AI 伴学"
          spaceId={lesson.spaceId}
          lessonId={lesson.id}
          selection={activePane === 'board' ? boardText.slice(0, 1200) : undefined}
          sessionTitle={`${space?.name ?? ''} · ${lesson.title}`}
          emptyHint="老师跳步了？打一句或贴一张刚拍的板书，把断层当场补上。问过的问题会归到这一讲。"
          allowImages={true}
          onGoSettings={() => onGoSettings('ai')}
          onClose={() => (showCompanion = false)}
        />
      </aside>
    {/if}
  </div>
{/if}

<style>
  .workspace {
    display: grid;
    grid-template-columns: 210px minmax(0, 1fr) minmax(290px, 350px);
    grid-template-rows: auto auto 1fr;
    grid-template-areas: 'head head head' 'msg msg msg' 'rail center side';
    gap: 0 18px;
    min-height: 100vh;
    padding: 18px var(--page-gutter, 24px) 40px;
    background: var(--paper, #edf3f9);
  }
  .workspace.no-rail { grid-template-columns: minmax(0, 1fr) minmax(290px, 350px); grid-template-areas: 'head head' 'msg msg' 'center side'; }
  .workspace.no-companion { grid-template-columns: 210px minmax(0, 1fr); grid-template-areas: 'head head' 'msg msg' 'rail center'; }
  .workspace.no-rail.no-companion { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'head' 'msg' 'center'; }

  .ws-head { grid-area: head; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--rule); margin-bottom: 16px; }
  .back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--ink-2); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
  .back:hover { background: var(--nav-hover); color: var(--ink); }
  .ws-title { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; flex-wrap: wrap; }
  .ws-title h1 { margin: 0; font-family: var(--font-display); font-size: 24px; font-weight: 700; }
  .title-btn { border: 0; background: none; padding: 0; font: inherit; color: var(--ink); cursor: text; }
  .title-input { max-width: 320px; font-size: 18px; }
  .ws-actions { display: flex; align-items: center; gap: 6px; }
  .icon-btn[aria-pressed='true'] { color: var(--green-700); background: var(--primary-wash); }
  .icon-btn.tiny { width: 24px; height: 24px; }
  .toast, .ws-error { grid-area: msg; margin: 0 0 12px; }
  .toast { font-size: 13px; color: var(--success, #1d6b48); }

  .rail { grid-area: rail; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
  .rail-title { margin: 10px 0 2px; font-size: 12.5px; font-weight: 700; color: var(--ink-3); }
  .rail-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .rail-list li { display: flex; align-items: center; gap: 4px; }
  .rail-link { flex: 1; display: flex; justify-content: space-between; gap: 6px; padding: 6px 8px; border-radius: 6px; border: 0; background: none;
    color: var(--ink-2); font: inherit; text-align: left; text-decoration: none; cursor: pointer; overflow-wrap: anywhere; }
  .rail-link:hover { background: var(--nav-hover); color: var(--ink); text-decoration: none; }
  .rail-link[aria-current='page'] { background: var(--primary-wash); color: var(--green-700); font-weight: 650; }
  .rail-link small { color: var(--ink-3); font-size: 11.5px; }
  .rail-select { font-size: 13px; padding: 6px 8px; }

  .center { grid-area: center; min-width: 0; }
  .v-tab small { font-size: 11px; color: var(--ink-3); }
  .pane { display: flex; flex-direction: column; gap: 14px; }
  .pane .v-section-title { margin-top: 14px; }

  .mark-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .mark-form .v-input { flex: 1 1 260px; }
  .mark-kinds { display: flex; gap: 6px; }
  .mark-row { display: flex; align-items: center; gap: 10px; padding: 10px 2px; }
  .mark-row.is-done .mark-text { color: var(--ink-3); text-decoration: line-through; }
  .mark-text { flex: 1; min-width: 0; font-size: 14px; }

  .drop { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 30px 18px; border: 1.5px dashed var(--rule);
    border-radius: 12px; text-align: center; color: var(--ink-2); cursor: pointer; background: var(--glass-fill); }
  .drop.is-over, .drop:hover { border-color: var(--color-cyan); color: var(--ink); }
  .asset-row { display: flex; align-items: center; gap: 10px; padding: 10px 2px; }
  .bad { color: var(--danger, #b42318); }

  .board-picker { display: flex; gap: 6px; flex-wrap: wrap; }
  .board-tab[aria-selected='true'] { background: var(--ink); color: var(--paper-2, #fff); border-color: var(--ink); }
  .board-compare { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; align-items: start; }
  .board-original { margin: 0; position: sticky; top: 12px; }
  .board-original img { width: 100%; border-radius: 10px; border: 1px solid var(--rule); background: #222; }
  .board-text { display: flex; flex-direction: column; gap: 10px; }
  .board-toggle { display: flex; gap: 6px; }
  .board-input { min-height: 320px !important; font-family: var(--mono, ui-monospace, monospace); font-size: 13px; }
  .segments { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--paper-2); border: 1px solid var(--rule);
    white-space: pre-wrap; font-size: 13px; line-height: 1.6; max-height: 220px; overflow: auto; }
  .segments mark { background: #fde68a; color: inherit; border-radius: 3px; padding: 0 2px; }
  .low-note { margin: 0; }
  .preview { padding: 12px 14px; border-radius: 8px; background: var(--paper-2); border: 1px solid var(--rule); min-height: 120px; overflow: auto; }

  .top-actions { margin-top: 0; }
  .notes { padding: 22px 26px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 15.5px; line-height: 1.75; }
  .notes-input, .draft-input { min-height: 380px !important; font-family: var(--mono, ui-monospace, monospace); font-size: 13px; }
  .draft-split { align-items: start; }
  .draft-details { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .draft-details summary { cursor: pointer; font-size: 13px; color: var(--ink-2); }

  .side { grid-area: side; position: sticky; top: 12px; height: calc(100vh - 140px); min-height: 420px;
    padding: 14px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); }

  @media (max-width: 1100px) {
    .workspace, .workspace.no-rail, .workspace.no-companion, .workspace.no-rail.no-companion {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: 'head' 'msg' 'center' 'side' 'rail';
    }
    .side { position: static; height: 520px; margin-top: 20px; }
    .rail { margin-top: 20px; }
    .board-compare { grid-template-columns: minmax(0, 1fr); }
    .board-original { position: static; }
  }
</style>
