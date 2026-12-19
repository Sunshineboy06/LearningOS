<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import Icon from '../../Icon.svelte';
  import WritingPane from '../WritingPane.svelte';
  import { aiReady } from '../../aiReady';
  import {
    getEnglishCoachDraft,
    gradeWriting,
    readAloud,
    saveEnglishCoachDraft,
    stopSpeaking,
    type EnglishCoachMode,
    type EnglishCoachSessionDetail,
    type ReadAloudController,
    type WritingAttempt
  } from '../../../lib';

  interface Props {
    sessionId: string;
    mode: 'translation' | 'writing';
    detail: EnglishCoachSessionDetail;
    onSwitchMode: (mode: EnglishCoachMode) => void | Promise<void>;
    onGoSettings: (focus?: 'ai') => void;
  }

  let { sessionId, mode, detail, onSwitchMode, onGoSettings }: Props = $props();

  const hasAi = aiReady();

  let material = $derived(detail.material);
  let blocks = $derived(material?.blocks ?? []);
  let materialText = $derived(blocks.map((block) => block.text).join('\n\n'));

  // The workbench is keyed by session + mode, so the draft present at mount is the one to restore.
  const initialDraft = untrack(() => detail.draft);
  let content = $state(initialDraft?.content ?? '');
  let cursor = $state(initialDraft?.cursor ?? 0);
  let scrollTop = $state(initialDraft?.scrollTop ?? 0);
  let lastSavedContent = initialDraft?.content ?? '';
  let lastSavedCursor = initialDraft?.cursor ?? 0;
  let lastSavedScrollTop = initialDraft?.scrollTop ?? 0;
  let saveState = $state<'idle' | 'saving' | 'saved' | 'error'>(initialDraft ? 'saved' : 'idle');
  let saveError = $state('');
  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saveChain: Promise<void> = Promise.resolve();
  let destroyed = false;
  let draftLoaded = false;
  let draftEdited = false;

  let reading = $state(false);
  let readError = $state('');
  let controller: ReadAloudController | null = null;

  let grading = $state(false);
  let gradeResult = $state<WritingAttempt | null>(null);
  let gradeError = $state('');
  let legacyOpen = $state(false);

  let wordCount = $derived(content.trim() ? content.trim().split(/\s+/).length : 0);
  let saveLabel = $derived(
    saveState === 'saving'
      ? '保存中…'
      : saveState === 'saved'
        ? '已保存'
        : saveState === 'error'
          ? '保存失败'
          : '草稿自动保存'
  );

  onMount(() => {
    if (initialDraft) {
      draftLoaded = true;
      void restorePosition(initialDraft.cursor ?? 0, initialDraft.scrollTop ?? 0);
    } else {
      void loadDraft();
    }
    document.addEventListener('visibilitychange', handleVisibility);
  });

  onDestroy(() => {
    destroyed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    document.removeEventListener('visibilitychange', handleVisibility);
    controller?.stop();
    controller = null;
    reading = false;
    if (isDirtySnapshot()) void flushDraft();
  });

  async function loadDraft() {
    try {
      const draft = await getEnglishCoachDraft(sessionId, mode);
      if (destroyed || draftLoaded || draftEdited) return;
      draftLoaded = true;
      if (!draft) return;
      content = draft.content;
      lastSavedContent = draft.content;
      cursor = draft.cursor ?? 0;
      scrollTop = draft.scrollTop ?? 0;
      lastSavedCursor = cursor;
      lastSavedScrollTop = scrollTop;
      saveState = 'saved';
      await restorePosition(cursor, scrollTop);
    } catch {
      draftLoaded = true;
    }
  }

  async function restorePosition(position: number, top: number) {
    await tick();
    const el = textareaEl;
    if (!el || destroyed) return;
    const clamped = Math.max(0, Math.min(el.value.length, Math.round(position)));
    try {
      el.setSelectionRange(clamped, clamped);
    } catch {
      // Some embedded webviews reject setSelectionRange on hidden textareas.
    }
    el.scrollTop = Math.max(0, top);
  }

  function liveSnapshot() {
    const el = textareaEl;
    if (!destroyed && el) {
      return {
        content,
        cursor: el.selectionStart ?? cursor,
        scrollTop: el.scrollTop
      };
    }
    return { content, cursor, scrollTop };
  }

  function isDirtySnapshot(snapshot = liveSnapshot()): boolean {
    return (
      snapshot.content !== lastSavedContent ||
      snapshot.cursor !== lastSavedCursor ||
      snapshot.scrollTop !== lastSavedScrollTop
    );
  }

  function scheduleSave() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flushDraft();
    }, 400);
  }

  function handleInput(event: Event) {
    const el = event.currentTarget as HTMLTextAreaElement;
    content = el.value;
    cursor = el.selectionStart ?? content.length;
    scrollTop = el.scrollTop;
    draftEdited = true;
    saveError = '';
    if (saveState !== 'saving') saveState = 'idle';
    scheduleSave();
  }

  function handleCursor(event: Event) {
    const el = event.currentTarget as HTMLTextAreaElement;
    cursor = el.selectionStart ?? cursor;
    scrollTop = el.scrollTop;
  }

  function handleScroll(event: Event) {
    const el = event.currentTarget as HTMLTextAreaElement;
    scrollTop = el.scrollTop;
    cursor = el.selectionStart ?? cursor;
  }

  function handleVisibility() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void flushDraft();
    }
  }

  async function flushDraft(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const run = async () => {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const snapshot = liveSnapshot();
        if (!isDirtySnapshot(snapshot)) {
          if (saveState === 'saving') saveState = 'saved';
          return;
        }
        saveState = 'saving';
        saveError = '';
        try {
          await saveEnglishCoachDraft(sessionId, mode, snapshot);
          lastSavedContent = snapshot.content;
          lastSavedCursor = snapshot.cursor;
          lastSavedScrollTop = snapshot.scrollTop;
          if (!isDirtySnapshot()) {
            saveState = 'saved';
            return;
          }
          if (destroyed) return;
        } catch (error) {
          saveError =
            error instanceof Error && error.message ? error.message : '草稿保存失败，请稍后重试。';
          saveState = 'error';
          return;
        }
      }
    };
    const next = saveChain.then(run, run);
    saveChain = next.catch(() => {});
    await next;
  }

  /** Flush pending draft changes immediately; used before switching mode/going home/leaving. */
  export function flush(): Promise<void> {
    return flushDraft();
  }

  function stopReading() {
    controller?.stop();
    controller = null;
    reading = false;
    stopSpeaking();
  }

  /** Play the current material aloud without changing the active task or draft. */
  export function readMaterial() {
    if (!material || blocks.length === 0) {
      readError = '还没有素材，先选一篇文章或粘贴一段文本。';
      return;
    }
    stopReading();
    readError = '';
    reading = true;
    try {
      controller = readAloud(
        material.blocks,
        0,
        {
          onEnd: () => {
            controller = null;
            reading = false;
          },
          onError: (message) => {
            controller = null;
            reading = false;
            readError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
    } catch (error) {
      controller = null;
      reading = false;
      readError = error instanceof Error && error.message ? error.message : '朗读失败，请检查语音设置后重试。';
    }
  }

  function stopReadingFromButton() {
    stopReading();
    readError = '';
  }

  export { stopReading };

  async function submitGrade() {
    if (grading || !content.trim()) return;
    if (!aiReady()) {
      gradeError = '还没配好 AI，请先到设置里配置模型后再提交批改。';
      return;
    }
    grading = true;
    gradeError = '';
    try {
      gradeResult = await gradeWriting({
        kind: 'cet_writing',
        level: 'cet4',
        prompt: material?.title ?? 'Write about the material above',
        text: content.trim(),
        source: materialText.slice(0, 2000)
      });
    } catch (error) {
      gradeError = error instanceof Error && error.message ? error.message : '批改失败，请稍后重试。';
    } finally {
      grading = false;
    }
  }

  function handleLegacyToggle(event: Event) {
    legacyOpen = (event.currentTarget as HTMLDetailsElement).open;
  }
</script>

<section class="draft-workbench" aria-label={mode === 'writing' ? '写作草稿工作台' : '翻译草稿工作台'}>
  <header class="workbench-head">
    <div class="workbench-title">
      <h3>{mode === 'writing' ? '写作草稿' : '翻译草稿'}</h3>
      {#if material}
        <p class="material-title">
          {material.title}{#if material.sourceTitle && material.sourceTitle !== material.title}
            <span> · 来自 {material.sourceTitle}</span>{/if}
        </p>
      {:else}
        <p class="material-title is-empty">尚未选择素材</p>
      {/if}
    </div>
    <div class="workbench-actions">
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled={!material || blocks.length === 0 || reading}
        onclick={readMaterial}
      >
        <Icon name="volume" size={15} />读一下这段
      </button>
      <button type="button" class="btn btn-sm" disabled={!reading} onclick={stopReadingFromButton}>
        <Icon name="stop" size={14} />停止
      </button>
      <button type="button" class="btn btn-sm" onclick={() => void onSwitchMode('speaking')}>
        <Icon name="mic" size={15} />跟读这段
      </button>
      {#if mode === 'writing'}
        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={!hasAi || grading || !content.trim()}
          onclick={() => void submitGrade()}
        >
          <Icon name="sparkles" size={15} />{grading ? '批改中…' : '提交批改'}
        </button>
      {/if}
    </div>
  </header>

  {#if !material}
    <p class="work-hint">
      还没有素材。可以点左侧「换素材」选一篇英语读文章，或粘贴一段文本；也可以直接在下面写草稿。
    </p>
  {:else if blocks.length === 0}
    <p class="work-hint">当前素材没有可朗读的文字，可以先换一段素材。</p>
  {/if}

  {#if material && blocks.length > 0}
    <div class="material-passage" aria-label="当前素材文本">
      <span class="passage-label">当前素材</span>
      {#each blocks as block, index (index)}
        {#if block.text.trim()}
          <p
            class="passage-block"
            class:is-heading={block.type === 'h1' || block.type === 'h2' || block.type === 'h3'}
            lang="en"
          >{block.text}</p>
        {/if}
      {/each}
    </div>
  {/if}

  {#if mode === 'writing' && !hasAi}
    <p class="work-hint">
      配好 AI 后可以提交批改。
      <button type="button" class="link-btn" onclick={() => onGoSettings('ai')}>去设置</button>
    </p>
  {/if}
  {#if reading}<p class="v-hint" role="status">正在朗读当前素材…</p>{/if}
  {#if readError}<p class="alert alert-error" role="alert">{readError}</p>{/if}
  {#if gradeError}<p class="alert alert-error" role="alert">{gradeError}</p>{/if}

  <div class="draft-area">
    <div class="draft-meta">
      <label for={`coach-draft-${mode}`}>{mode === 'writing' ? '我的作文' : '我的译文'}</label>
      <span class="draft-status">
        <span class="word-count">{wordCount} 词</span>
        <span class="save-status" role="status" aria-live="polite">{saveLabel}</span>
      </span>
    </div>
    {#if saveError}<p class="alert alert-error" role="alert">保存失败：{saveError}</p>{/if}
    <textarea
      id={`coach-draft-${mode}`}
      bind:this={textareaEl}
      class="draft-textarea"
      aria-label="练习草稿"
      value={content}
      placeholder={mode === 'writing'
        ? '在这里写作文草稿，切换任务时会保留…'
        : '在这里写译文草稿，切换任务时会保留…'}
      oninput={handleInput}
      onselect={handleCursor}
      onclick={handleCursor}
      onkeyup={handleCursor}
      onscroll={handleScroll}
      onblur={() => void flushDraft()}
    ></textarea>
  </div>

  {#if mode === 'translation'}
    <p class="work-hint">
      先独立把素材译成草稿；「读一下这段」只做临时朗读，不会切走任务。需要旧版题库、按文章出题或批改历史时展开下方工具。
    </p>
  {:else}
    <p class="work-hint">
      写作草稿会自动保存；准备好后可以提交批改。需要旧版题库、按文章出题或批改历史时展开下方工具。
    </p>
  {/if}

  {#if gradeResult}
    <section class="grade-result" aria-label="批改结果">
      <div class="grade-head">
        <strong>批改结果</strong>
        {#if gradeResult.score !== undefined}
          <span class="grade-score">{gradeResult.score} / 15</span>
        {/if}
      </div>
      {#if gradeResult.issues.length === 0}
        <p class="work-hint">没有挑出明显的问题。</p>
      {:else}
        <ul class="grade-issues">
          {#each gradeResult.issues as issue, index (index)}
            <li>
              <p class="issue-line"><del>{issue.excerpt}</del> → <ins>{issue.suggestion}</ins></p>
              <p class="work-hint">{issue.explanation}</p>
            </li>
          {/each}
        </ul>
      {/if}
      {#if gradeResult.improved && gradeResult.improved !== gradeResult.text}
        <details class="grade-improved">
          <summary>参考改写</summary>
          <p>{gradeResult.improved}</p>
        </details>
      {/if}
    </section>
  {/if}

  <details class="legacy-tools" ontoggle={handleLegacyToggle}>
    <summary>完整写作/翻译工具（题库、按文章出题、批改历史）</summary>
    {#if legacyOpen}
      <div class="legacy-body">
        <WritingPane
          kind={mode === 'writing' ? 'cet_writing' : 'zh_to_en'}
          onGoSettings={() => onGoSettings('ai')}
        />
      </div>
    {/if}
  </details>
</section>

<style>
  .draft-workbench {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .workbench-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .workbench-title h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .material-title {
    margin: 3px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .material-title.is-empty {
    color: var(--ink-3);
  }

  .workbench-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
  }

  .work-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  .material-passage {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 12px;
    max-height: 240px;
    overflow-y: auto;
  }

  .passage-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--green-700);
  }

  .passage-block {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15.5px;
    line-height: 1.7;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .passage-block.is-heading {
    font-weight: 700;
  }

  .draft-area {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .draft-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .draft-meta label {
    font-weight: 600;
    color: var(--ink-2);
  }

  .draft-status {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-variant-numeric: tabular-nums;
    color: var(--ink-3);
  }

  .save-status {
    color: var(--green-700);
    font-weight: 600;
  }

  .draft-textarea {
    width: 100%;
    min-height: 200px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font-family: var(--font-display);
    font-size: 15.5px;
    line-height: 1.8;
    resize: vertical;
  }

  .draft-textarea::placeholder {
    color: var(--ink-3);
  }

  .draft-textarea:focus {
    outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
    outline-offset: 1px;
    border-color: transparent;
  }

  .link-btn {
    border: 0;
    background: none;
    color: var(--green-700);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .grade-result {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--green-wash);
  }

  .grade-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .grade-head strong {
    font-family: var(--font-display);
    font-size: 15px;
    color: var(--ink);
  }

  .grade-score {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    color: var(--green-800);
  }

  .grade-issues {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .issue-line {
    margin: 0 0 2px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .issue-line del {
    color: var(--danger);
  }

  .issue-line ins {
    color: var(--success);
    text-decoration: none;
    font-weight: 600;
  }

  .grade-improved summary {
    cursor: pointer;
    font-size: 12.5px;
    color: var(--green-700);
  }

  .grade-improved p {
    margin: 6px 0 0;
    font-family: var(--font-display);
    font-size: 14px;
    line-height: 1.7;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .legacy-tools {
    margin-top: 4px;
    border-top: 1px dashed var(--rule);
    padding-top: 10px;
  }

  .legacy-tools summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .legacy-tools summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .legacy-body {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  @media (max-width: 719px) {
    .workbench-actions {
      width: 100%;
    }

    .workbench-actions .btn {
      flex: 1 1 auto;
    }

    .material-passage {
      max-height: 200px;
    }

    .draft-textarea {
      min-height: 170px;
      font-size: 15px;
    }
  }
</style>
