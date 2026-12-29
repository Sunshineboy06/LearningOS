<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import Icon from '../../Icon.svelte';
  import SynthesisWait from '../../motion/SynthesisWait.svelte';
  import { pendingSummaryText } from '../../motion/synthesisEta';
  import ImageTextImport from '../../ImageTextImport.svelte';
  import WritingPane from '../WritingPane.svelte';
  import { aiReady } from '../../aiReady';
  import CoachTextDiff from './CoachTextDiff.svelte';
  import {
    articlePracticePrompt,
    generatePracticePrompt,
    getEnglishCoachDraft,
    getEnglishErrorProfile,
    gradeEnglishCoachDraft,
    nextPracticePrompt,
    onEnglishChanged,
    readAloud,
    recentPracticeArticles,
    saveEnglishCoachDraft,
    saveExpression,
    stopSpeaking,
    updateEnglishCoachTaskConfig,
    type EnglishCoachDraft,
    type EnglishCoachDraftGradeOptions,
    type EnglishCoachDraftGradeResult,
    type EnglishCoachLevel,
    type EnglishCoachMode,
    type EnglishCoachPlaybackCommand,
    type EnglishCoachSessionDetail,
    type EnglishErrorProfile,
    type PracticePrompt,
    type ReadAloudController,
    type WritingIssue,
    type WritingIssueKind,
    type WritingTaskKind
  } from '../../../lib';

  interface Props {
    sessionId: string;
    mode: 'translation' | 'writing';
    detail: EnglishCoachSessionDetail;
    onSwitchMode: (mode: EnglishCoachMode) => void | Promise<void>;
    onGoSettings: (focus?: 'ai') => void;
    onDetailUpdate?: (detail: EnglishCoachSessionDetail) => void;
  }

  let { sessionId, mode, detail, onSwitchMode, onGoSettings, onDetailUpdate }: Props = $props();

  const LEVEL_OPTIONS: { value: EnglishCoachLevel; label: string }[] = [
    { value: 'cet4', label: '四级' },
    { value: 'cet6', label: '六级' },
    { value: 'kaoyan', label: '考研' },
    { value: 'ielts', label: '雅思' },
    { value: 'toefl', label: '托福' },
    { value: 'b1', label: 'CEFR B1' },
    { value: 'b2', label: 'CEFR B2' },
    { value: 'c1', label: 'CEFR C1' },
    { value: 'general', label: '通用 / 自由写作' }
  ];

  const hasAi = aiReady();

  let material = $derived(detail.material);
  let blocks = $derived(material?.blocks ?? []);
  let materialText = $derived(blocks.map((block) => block.text).join('\n\n'));
  let materialId = $derived(detail.material?.id ?? null);
  let taskId = $derived(detail.activeTask?.id);

  // The workbench is keyed by session + mode + material, so the draft present at mount is the one to restore.
  const initialDraft = untrack(() => detail.draft);
  const initialLevel = untrack(
    () =>
      detail.draft?.level ??
      detail.activeTask?.level ??
      detail.material?.level ??
      detail.session.preferences?.preferredLevel ??
      ('cet4' as EnglishCoachLevel)
  );
  let content = $state(initialDraft?.content ?? '');
  let cursor = $state(initialDraft?.cursor ?? 0);
  let selectionEnd = $state(initialDraft?.selectionEnd ?? initialDraft?.cursor ?? 0);
  let scrollTop = $state(initialDraft?.scrollTop ?? 0);
  let lastSavedContent = initialDraft?.content ?? '';
  let lastSavedCursor = initialDraft?.cursor ?? 0;
  let lastSavedSelectionEnd = initialDraft?.selectionEnd ?? initialDraft?.cursor ?? 0;
  let lastSavedScrollTop = initialDraft?.scrollTop ?? 0;
  let lastSavedVersion = $state<number | undefined>(untrack(() => initialDraft?.version));
  let lastSavedUpdatedAt = $state<number | undefined>(untrack(() => initialDraft?.updatedAt));
  let latestAttemptId = $state<string | undefined>(untrack(() => detail.activeTask?.lastWritingAttemptId));
  let saveState = $state<'idle' | 'saving' | 'saved' | 'error'>(initialDraft ? 'saved' : 'idle');
  let saveError = $state('');
  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saveChain: Promise<void> = Promise.resolve();
  let destroyed = false;
  let draftLoaded = false;
  let draftEdited = false;

  let level = $state<EnglishCoachLevel>(initialLevel);
  let levelBusy = $state(false);
  let levelError = $state('');
  let lastSyncedLevel = initialLevel;
  let lastSyncedTask: string | undefined = untrack(() => taskId);

  let reading = $state(false);
  let preparing = $state(false);
  let preparingText = $state('');
  let readError = $state('');
  let controller: ReadAloudController | null = null;
  let readingScope = $state<'material' | 'range'>('material');
  let lastPlayedBlock = $state(-1);
  let lastPlayedSentence = $state(-1);

  let grading = $state(false);
  let ocrBusy = $state(false);
  let gradeResult = $state<EnglishCoachDraftGradeResult | null>(null);
  let hintResult = $state<EnglishCoachDraftGradeResult | null>(null);
  let gradeError = $state('');
  let appliedIssues = $state<Set<number>>(new Set());
  let appliedNotice = $state('');
  let legacyOpen = $state(false);

  const ISSUE_LABEL: Record<WritingIssueKind, string> = {
    grammar: '语法',
    chinglish: '中式表达',
    word_choice: '用词',
    structure: '结构',
    spelling: '拼写'
  };

  let promptKind = $derived<WritingTaskKind>(mode === 'writing' ? 'cet_writing' : 'zh_to_en');
  let promptLevel = $derived<'cet4' | 'cet6'>(level === 'cet6' ? 'cet6' : 'cet4');
  let prompt = $state<PracticePrompt | null>(null);
  let promptLoading = $state(false);
  let promptError = $state('');
  let promptArticles = $state<{ id: string; title: string }[]>([]);
  let promptSeq = 0;
  let errorProfile = $state<EnglishErrorProfile | null>(null);
  let savedExpressions = $state<Set<string>>(new Set());
  let savingExpression = $state<string | null>(null);
  let expressionError = $state('');
  let expressionNotice = $state('');

  function looksChineseMaterial(mat: EnglishCoachSessionDetail['material'], text: string): boolean {
    if (!mat) return false;
    if (mat.language === 'zh') return true;
    const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
    if (cjk < 4) return false;
    const latin = (text.match(/[A-Za-z]/g) ?? []).length;
    return cjk * 2 >= latin;
  }

  function defaultTargetSource(
    currentMode: 'translation' | 'writing',
    mat: EnglishCoachSessionDetail['material'],
    text: string
  ): 'prompt' | 'material' {
    if (currentMode === 'translation' && mat && text.trim() && looksChineseMaterial(mat, text)) {
      return 'material';
    }
    return 'prompt';
  }

  let hasMaterialText = $derived(Boolean(material && blocks.length > 0 && materialText.trim()));
  let materialIsChinese = $derived(looksChineseMaterial(material, materialText));
  let targetSource = $state<'prompt' | 'material'>(
    untrack(() => defaultTargetSource(mode, detail.material, (detail.material?.blocks ?? []).map((b) => b.text).join('\n\n')))
  );
  let activeTarget = $derived<'prompt' | 'material'>(
    targetSource === 'material' && hasMaterialText ? 'material' : 'prompt'
  );
  let activeTargetSummary = $derived.by(() => {
    if (activeTarget === 'material' && material) {
      return material.title?.trim() || '当前素材';
    }
    if (prompt) {
      return prompt.title?.trim() || (mode === 'translation' ? '当前翻译题' : '当前题目');
    }
    return '';
  });
  let lastTargetKey = untrack(() => `${mode}:${detail.material?.id ?? ''}`);

  let topIssues = $derived.by(() => {
    if (!errorProfile) return [];
    return (Object.entries(errorProfile.byKind) as [WritingIssueKind, number][])
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  });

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

  $effect(() => {
    const nextLevel =
      detail.activeTask?.level ??
      detail.material?.level ??
      detail.session.preferences?.preferredLevel ??
      'cet4';
    if (nextLevel !== lastSyncedLevel) {
      lastSyncedLevel = nextLevel;
      level = nextLevel;
    }
  });

  $effect(() => {
    const currentTask = taskId;
    if (currentTask === lastSyncedTask) return;
    lastSyncedTask = currentTask;
    latestAttemptId = detail.activeTask?.lastWritingAttemptId;
  });

  $effect(() => {
    const key = `${mode}:${materialId ?? ''}`;
    if (key === lastTargetKey) return;
    lastTargetKey = key;
    targetSource = defaultTargetSource(mode, material, materialText);
  });

  $effect(() => {
    const kind = promptKind;
    const levelForApi = promptLevel;
    untrack(() => {
      prompt = null;
      promptError = '';
      promptArticles = [];
      void loadPrompt(kind, levelForApi);
      void loadErrorProfile();
    });
    return onEnglishChanged(() => {
      void loadErrorProfile();
    });
  });

  async function loadErrorProfile() {
    try {
      errorProfile = await getEnglishErrorProfile();
    } catch {
      errorProfile = null;
    }
  }

  function currentPromptLevel(): 'cet4' | 'cet6' {
    return level === 'cet6' ? 'cet6' : 'cet4';
  }

  async function loadPrompt(kind: WritingTaskKind, levelForApi: 'cet4' | 'cet6') {
    const seq = ++promptSeq;
    promptLoading = true;
    promptError = '';
    let articles: { id: string; title: string }[] = [];
    try {
      articles = (await recentPracticeArticles(5)).map((item) => ({ id: item.id, title: item.title }));
    } catch {
      articles = [];
    }
    if (seq !== promptSeq) return;
    promptArticles = articles;
    if (articles[0]) {
      try {
        const task = await articlePracticePrompt({ kind, level: levelForApi, articleId: articles[0].id });
        if (seq !== promptSeq) return;
        prompt = task;
        promptLoading = false;
        return;
      } catch {
        // Fall back to the built-in bank when the article prompt is unavailable (e.g. no AI).
      }
    }
    try {
      const task = await nextPracticePrompt({ kind, level: levelForApi });
      if (seq !== promptSeq) return;
      prompt = task;
    } catch (error) {
      if (seq === promptSeq) promptError = errorText(error, '出题失败，请重试。');
    } finally {
      if (seq === promptSeq) promptLoading = false;
    }
  }

  function usePromptTarget() {
    targetSource = 'prompt';
    if (!prompt && !promptLoading) {
      void loadPrompt(promptKind, currentPromptLevel());
    }
  }

  function useMaterialTarget() {
    if (!hasMaterialText) return;
    targetSource = 'material';
  }

  async function nextPrompt() {
    if (promptLoading) return;
    targetSource = 'prompt';
    const kind = promptKind;
    const levelForApi = currentPromptLevel();
    const seq = ++promptSeq;
    promptLoading = true;
    promptError = '';
    try {
      const task = await nextPracticePrompt({ kind, level: levelForApi });
      if (seq !== promptSeq) return;
      prompt = task;
    } catch (error) {
      if (seq === promptSeq) promptError = errorText(error, '出题失败，请重试。');
    } finally {
      if (seq === promptSeq) promptLoading = false;
    }
  }

  async function promptFromArticle() {
    if (promptLoading || !promptArticles[0]) return;
    targetSource = 'prompt';
    const kind = promptKind;
    const levelForApi = currentPromptLevel();
    const seq = ++promptSeq;
    promptLoading = true;
    promptError = '';
    try {
      const task = await articlePracticePrompt({ kind, level: levelForApi, articleId: promptArticles[0].id });
      if (seq !== promptSeq) return;
      prompt = task;
    } catch (error) {
      if (seq === promptSeq) promptError = errorText(error, '按读过的文章出题失败，请稍后重试。');
    } finally {
      if (seq === promptSeq) promptLoading = false;
    }
  }

  async function promptFromAi() {
    if (promptLoading) return;
    targetSource = 'prompt';
    const kind = promptKind;
    const levelForApi = currentPromptLevel();
    const seq = ++promptSeq;
    promptLoading = true;
    promptError = '';
    try {
      const task = await generatePracticePrompt({ kind, level: levelForApi });
      if (seq !== promptSeq) return;
      prompt = task;
    } catch (error) {
      if (seq === promptSeq) promptError = errorText(error, 'AI 出题失败，请稍后重试。');
    } finally {
      if (seq === promptSeq) promptLoading = false;
    }
  }

  async function keepExpression(text: string, sourceId?: string) {
    const clean = text.trim();
    if (!clean || savingExpression) return;
    savingExpression = clean;
    expressionError = '';
    expressionNotice = '';
    try {
      await saveExpression({
        text: clean,
        source: 'writing',
        ...(sourceId ? { sourceId } : {})
      });
      savedExpressions = new Set([...savedExpressions, clean]);
      expressionNotice = `已存入表达库：${clean.length > 42 ? `${clean.slice(0, 42)}…` : clean}`;
    } catch (error) {
      expressionError = errorText(error, '存入表达库失败，请重试。');
    } finally {
      savingExpression = null;
    }
  }

  onMount(() => {
    if (initialDraft) {
      draftLoaded = true;
      void restorePosition(initialDraft.cursor ?? 0, initialDraft.scrollTop ?? 0, initialDraft.selectionEnd);
    } else {
      void loadDraft();
    }
    document.addEventListener('visibilitychange', handleVisibility);
  });

  onDestroy(() => {
    destroyed = true;
    promptSeq += 1;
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

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  async function loadDraft() {
    try {
      const draft = await getEnglishCoachDraft(sessionId, mode, { materialId, taskId });
      if (destroyed || draftLoaded || draftEdited) return;
      draftLoaded = true;
      if (!draft) return;
      content = draft.content;
      lastSavedContent = draft.content;
      cursor = draft.cursor ?? 0;
      selectionEnd = draft.selectionEnd ?? cursor;
      scrollTop = draft.scrollTop ?? 0;
      lastSavedCursor = cursor;
      lastSavedSelectionEnd = selectionEnd;
      lastSavedScrollTop = scrollTop;
      lastSavedVersion = draft.version;
      lastSavedUpdatedAt = draft.updatedAt;
      if (draft.level) level = draft.level;
      saveState = 'saved';
      await restorePosition(cursor, scrollTop, selectionEnd);
    } catch {
      draftLoaded = true;
    }
  }

  async function restorePosition(position: number, top: number, endPosition?: number) {
    await tick();
    const el = textareaEl;
    if (!el || destroyed) return;
    const start = Math.max(0, Math.min(el.value.length, Math.round(position)));
    const end = Math.max(start, Math.min(el.value.length, Math.round(endPosition ?? start)));
    try {
      el.setSelectionRange(start, end);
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
        selectionEnd: el.selectionEnd ?? selectionEnd,
        scrollTop: el.scrollTop
      };
    }
    return { content, cursor, selectionEnd, scrollTop };
  }

  function isDirtySnapshot(snapshot = liveSnapshot()): boolean {
    return (
      snapshot.content !== lastSavedContent ||
      snapshot.cursor !== lastSavedCursor ||
      snapshot.selectionEnd !== lastSavedSelectionEnd ||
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
    selectionEnd = el.selectionEnd ?? cursor;
    scrollTop = el.scrollTop;
    draftEdited = true;
    saveError = '';
    appliedNotice = '';
    if (saveState !== 'saving') saveState = 'idle';
    scheduleSave();
  }

  function handleCursor(event: Event) {
    const el = event.currentTarget as HTMLTextAreaElement;
    cursor = el.selectionStart ?? cursor;
    selectionEnd = el.selectionEnd ?? cursor;
    scrollTop = el.scrollTop;
  }

  function handleScroll(event: Event) {
    const el = event.currentTarget as HTMLTextAreaElement;
    scrollTop = el.scrollTop;
    cursor = el.selectionStart ?? cursor;
    selectionEnd = el.selectionEnd ?? selectionEnd;
  }

  function handleVisibility() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void flushDraft();
    }
  }

  async function flushDraft(throwOnError = false): Promise<void> {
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
          const saved: EnglishCoachDraft = await saveEnglishCoachDraft(sessionId, mode, snapshot, {
            materialId,
            ...(taskId ? { taskId } : {}),
            level,
            ...(lastSavedVersion !== undefined ? { expectedVersion: lastSavedVersion } : {})
          });
          lastSavedContent = snapshot.content;
          lastSavedCursor = snapshot.cursor;
          lastSavedSelectionEnd = snapshot.selectionEnd;
          lastSavedScrollTop = snapshot.scrollTop;
          if (saved?.version !== undefined) lastSavedVersion = saved.version;
          if (saved?.updatedAt !== undefined) lastSavedUpdatedAt = saved.updatedAt;
          if (!isDirtySnapshot()) {
            saveState = 'saved';
            return;
          }
          if (destroyed) return;
        } catch (error) {
          saveError = errorText(error, '草稿保存失败，请稍后重试。');
          saveState = 'error';
          if (throwOnError) throw new Error(saveError);
          return;
        }
      }
    };
    const next = saveChain.then(run, run);
    saveChain = next.catch(() => {});
    await next;
  }

  /** Flush pending draft changes immediately; rejects when saving fails so callers do not lose the draft. */
  export function flush(): Promise<void> {
    return flushDraft(true);
  }

  /** Current draft + selection state, used as Coach turn context. */
  export function getState() {
    const el = !destroyed ? textareaEl : null;
    const start = el ? (el.selectionStart ?? cursor) : cursor;
    const end = el ? (el.selectionEnd ?? selectionEnd) : selectionEnd;
    const selectedText = start !== end ? content.slice(Math.min(start, end), Math.max(start, end)) : '';
    return {
      mode,
      content,
      cursor: start,
      selectionStart: start,
      selectionEnd: end,
      selectedText,
      focused: Boolean(el && typeof document !== 'undefined' && document.activeElement === el),
      scrollTop: el ? el.scrollTop : scrollTop,
      wordCount,
      version: lastSavedVersion,
      updatedAt: lastSavedUpdatedAt,
      hasDraft: content.trim().length > 0,
      gradeAttemptId: latestAttemptId
    };
  }

  function stopReading() {
    controller?.stop();
    controller = null;
    reading = false;
    preparing = false;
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
    readingScope = 'material';
    reading = true;
    preparing = true;
    preparingText = pendingSummaryText(material.blocks.map((block) => block.text));
    try {
      controller = readAloud(
        material.blocks,
        0,
        {
          onStart: () => {
            preparing = false;
          },
          onBlock: (index) => {
            lastPlayedBlock = index;
            lastPlayedSentence = 0;
          },
          onEnd: () => {
            controller = null;
            reading = false;
            preparing = false;
          },
          onError: (message) => {
            controller = null;
            reading = false;
            preparing = false;
            readError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
    } catch (error) {
      controller = null;
      reading = false;
      preparing = false;
      readError = errorText(error, '朗读失败，请检查语音设置后重试。');
    }
  }

  function splitSentences(text: string): string[] {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+|$)/g);
    const parts = (matches ?? [clean]).map((item) => item.trim()).filter(Boolean);
    return parts.length > 0 ? parts : [clean];
  }

  export function playRange(startBlock?: number, endBlock?: number, sentenceIndex?: number) {
    if (!material || blocks.length === 0) {
      readError = '还没有素材，先选一篇文章或粘贴一段文本。';
      return;
    }
    stopReading();
    readError = '';
    const maxBlock = blocks.length - 1;
    const clamp = (n: number) => Math.max(0, Math.min(maxBlock, Math.round(n)));
    const start = startBlock === undefined ? 0 : clamp(startBlock);
    const end = endBlock === undefined ? maxBlock : clamp(endBlock);
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    const items: { blockIndex: number; sentenceIndex: number; text: string }[] = [];
    for (let blockIndex = lo; blockIndex <= hi; blockIndex += 1) {
      const text = blocks[blockIndex]?.text ?? '';
      if (!text.trim()) continue;
      if (sentenceIndex !== undefined && lo === hi) {
        const sentence = splitSentences(text)[sentenceIndex];
        if (sentence) items.push({ blockIndex, sentenceIndex, text: sentence });
      } else {
        items.push({ blockIndex, sentenceIndex: 0, text });
      }
    }
    if (items.length === 0) {
      readError = '指定范围内没有可朗读的文字。';
      return;
    }
    readingScope = 'range';
    reading = true;
    preparing = true;
    preparingText = pendingSummaryText(items.map((item) => item.text));
    lastPlayedBlock = items[0].blockIndex;
    lastPlayedSentence = items[0].sentenceIndex;
    try {
      controller = readAloud(
        items.map((item) => ({ type: 'p' as const, text: item.text })),
        0,
        {
          onStart: () => {
            preparing = false;
          },
          onBlock: (index) => {
            const item = items[index];
            if (item) {
              lastPlayedBlock = item.blockIndex;
              lastPlayedSentence = item.sentenceIndex;
            }
          },
          onEnd: () => {
            controller = null;
            reading = false;
            preparing = false;
          },
          onError: (message) => {
            controller = null;
            reading = false;
            preparing = false;
            readError = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
    } catch (error) {
      controller = null;
      reading = false;
      preparing = false;
      readError = errorText(error, '朗读失败，请检查语音设置后重试。');
    }
  }

  export function playCommand(command: EnglishCoachPlaybackCommand) {
    if (command.action === 'stop' || command.action === 'pause') {
      stopReading();
      readError = '';
      return;
    }
    if (command.action === 'replay' && command.startBlock === undefined && command.endBlock === undefined) {
      if (lastPlayedBlock >= 0) playRange(lastPlayedBlock, lastPlayedBlock, lastPlayedSentence >= 0 ? lastPlayedSentence : undefined);
      else readMaterial();
      return;
    }
    playRange(command.startBlock, command.endBlock, command.sentenceIndex);
  }

  export function getPlaybackState() {
    return {
      playing: reading,
      blockIndex: lastPlayedBlock >= 0 ? lastPlayedBlock : 0,
      sentenceIndex: lastPlayedSentence >= 0 ? lastPlayedSentence : 0,
      scope: readingScope,
      hasPosition: reading || lastPlayedBlock >= 0
    };
  }

  function stopReadingFromButton() {
    stopReading();
    readError = '';
  }

  export { stopReading };

  async function changeLevel(next: EnglishCoachLevel) {
    if (next === level || levelBusy) return;
    const previous = level;
    level = next;
    levelBusy = true;
    levelError = '';
    try {
      const originTaskId = detail.activeTask?.id ?? null;
      const originMaterialId = detail.material?.id ?? null;
      const updated = await updateEnglishCoachTaskConfig(sessionId, {
        ...(taskId ? { taskId } : {}),
        level: next
      });
      if (
        detail.session.id !== sessionId ||
        (detail.activeTask?.id ?? null) !== originTaskId ||
        (detail.material?.id ?? null) !== originMaterialId
      ) {
        return;
      }
      lastSyncedLevel = next;
      onDetailUpdate?.(updated);
    } catch (error) {
      level = previous;
      levelError = errorText(error, '更新练习目标失败，请重试。');
    } finally {
      levelBusy = false;
    }
  }

  async function fillDraftFromImage(recognized: string, autoGrade: boolean): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      gradeError = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    if (!autoGrade && content.trim() && content.trim() !== next && !confirm('用图片识别结果替换当前草稿吗？')) {
      return false;
    }
    content = next;
    cursor = next.length;
    selectionEnd = cursor;
    draftEdited = true;
    saveState = 'idle';
    gradeError = '';
    appliedNotice = '';
    gradeResult = null;
    hintResult = null;
    appliedIssues = new Set();
    await tick();
    const el = textareaEl;
    if (el) {
      try {
        el.setSelectionRange(cursor, cursor);
      } catch {
        // ignore
      }
    }
    await flushDraft();
    if (autoGrade) {
      await submitGrade(false);
      return !gradeError;
    }
    return true;
  }

  function buildGradeTargetOptions(): Pick<EnglishCoachDraftGradeOptions, 'prompt' | 'source' | 'reference'> {
    if (activeTarget === 'material' && hasMaterialText) {
      const trimmed = materialText.trim();
      if (mode === 'translation') {
        return {
          prompt: material?.title?.trim() || '翻译练习',
          source: trimmed
        };
      }
      return {
        prompt: material?.title?.trim()
          ? `${material.title.trim()}\n${trimmed.slice(0, 1200)}`
          : trimmed.slice(0, 1200)
      };
    }
    if (prompt) {
      if (mode === 'translation') {
        return {
          prompt: prompt.title?.trim() || '翻译练习',
          source: prompt.body.trim(),
          ...(prompt.reference?.trim() ? { reference: prompt.reference.trim() } : {})
        };
      }
      return {
        prompt: prompt.title?.trim() ? `${prompt.title.trim()}\n${prompt.body.trim()}` : prompt.body.trim()
      };
    }
    return {};
  }

  async function submitGrade(hintOnly = false) {
    if (grading) return;
    if (!content.trim()) {
      gradeError = '草稿还是空的，先写一段再提交。';
      return;
    }
    if (!aiReady()) {
      gradeError = '还没配好 AI，请先到设置里配置模型后再提交批改。';
      return;
    }
    grading = true;
    gradeError = '';
    appliedNotice = '';
    const originSessionId = detail.session.id;
    const originTaskId = detail.activeTask?.id ?? null;
    const originMaterialId = detail.material?.id ?? null;
    const originMaterialVersion = detail.material ? (detail.material.version ?? 1) : null;
    try {
      await flushDraft();
      if (saveError) {
        gradeError = '草稿尚未保存成功，请先处理保存失败再提交批改。';
        return;
      }
      const result = await gradeEnglishCoachDraft(sessionId, {
        level,
        hintOnly,
        ...buildGradeTargetOptions()
      });
      if (destroyed) return;
      const stillSameCurrent =
        detail.session.id === originSessionId &&
        (detail.activeTask?.id ?? null) === originTaskId &&
        (detail.material?.id ?? null) === originMaterialId;
      if (!stillSameCurrent) return;
      const resultSame =
        result.stale !== true &&
        result.detail?.session.id === originSessionId &&
        (result.detail.activeTask?.id ?? null) === originTaskId &&
        (result.detail.material?.id ?? null) === originMaterialId &&
        (originMaterialVersion === null ||
          (result.detail.material ? (result.detail.material.version ?? 1) : null) === originMaterialVersion);
      if (!resultSame) {
        gradeError = result.stale === true
          ? '练习任务或材料已切换，本次批改结果已丢弃。'
          : '批改结果与当前材料不一致，已丢弃本次结果。';
        return;
      }
      onDetailUpdate?.(result.detail);
      if (result.hintOnly) {
        hintResult = result;
      } else {
        gradeResult = result;
        hintResult = null;
        appliedIssues = new Set();
        if (result.attempt?.id) latestAttemptId = result.attempt.id;
      }
    } catch (error) {
      gradeError = errorText(error, '批改失败，请稍后重试。');
    } finally {
      grading = false;
    }
  }

  async function applyIssue(issue: WritingIssue, index: number) {
    if (appliedIssues.has(index)) return;
    const where = content.indexOf(issue.excerpt);
    if (where < 0) {
      gradeError = '草稿里找不到原句，可能已经修改过；请重新提交批改。';
      return;
    }
    const nextContent =
      content.slice(0, where) + issue.suggestion + content.slice(where + issue.excerpt.length);
    content = nextContent;
    const nextCursor = where + issue.suggestion.length;
    cursor = nextCursor;
    selectionEnd = nextCursor;
    draftEdited = true;
    saveState = 'idle';
    appliedIssues = new Set([...appliedIssues, index]);
    appliedNotice = `已按第 ${index + 1} 条建议替换草稿中的原句。`;
    gradeError = '';
    await tick();
    const el = textareaEl;
    if (el) {
      try {
        el.setSelectionRange(nextCursor, nextCursor);
      } catch {
        // ignore
      }
    }
    await flushDraft();
  }

</script>

<section class="draft-workbench" aria-label={mode === 'writing' ? '写作草稿工作台' : '翻译草稿工作台'} data-tour={mode === 'writing' ? 'english-writing' : 'english-translate'}>
  <header class="workbench-head">
    <div class="workbench-title">
      <h3>{mode === 'writing' ? '写作草稿' : '翻译草稿'}</h3>
      {#if material}
        <p class="material-title">
          {material.title}{#if material.sourceTitle && material.sourceTitle !== material.title}
            <span> · 来自 {material.sourceTitle}</span>{/if}
        </p>
      {:else}
        <p class="material-title is-empty">尚未选择素材（自由写作）</p>
      {/if}
    </div>
    <div class="workbench-actions">
      <label class="level-control">
        <span class="level-label">目标</span>
        <select
          aria-label="练习目标水平"
          value={level}
          disabled={levelBusy || grading}
          onchange={(event) => void changeLevel(event.currentTarget.value as EnglishCoachLevel)}
        >
          {#each LEVEL_OPTIONS as item (item.value)}
            <option value={item.value}>{item.label}</option>
          {/each}
        </select>
      </label>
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
    </div>
  </header>

  {#if levelError}<p class="alert alert-error" role="alert">{levelError}</p>{/if}

  {#if activeTarget === 'prompt'}
    <section class="prompt-card is-active-target" aria-label="当前题目" data-tour="english-draft-prompt">
      <div class="prompt-head">
        <span class="prompt-head-main">
          <span class="prompt-label">{mode === 'writing' ? '当前题目' : '当前翻译题'}</span>
          <span class="target-badge">本次作答目标</span>
        </span>
        {#if prompt}
          <span class="prompt-source">
            {prompt.source === 'article'
              ? `来自读过的文章${prompt.articleTitle ? ` · ${prompt.articleTitle}` : ''}`
              : prompt.source === 'ai'
                ? 'AI 出题'
                : '题库'}
          </span>
        {/if}
      </div>
      {#if promptLoading}
        <p class="work-hint" role="status">正在准备题目…</p>
      {:else if promptError}
        <p class="alert alert-error" role="alert">{promptError}</p>
      {:else if prompt}
        {#if prompt.title}<strong class="prompt-title">{prompt.title}</strong>{/if}
        <p class="prompt-body" lang={mode === 'translation' ? 'zh' : 'en'}>{prompt.body}</p>
        {#if prompt.targetWords && prompt.targetWords.length > 0}
          <div class="prompt-words">
            <span class="v-hint">试着用上</span>
            {#each prompt.targetWords as word (word)}<span class="prompt-word" lang="en">{word}</span>{/each}
          </div>
        {/if}
      {:else}
        <p class="work-hint">还没有题目，点「换一题」从题库取一题。</p>
      {/if}
      <div class="prompt-actions">
        <button type="button" class="btn btn-sm" disabled={promptLoading} onclick={() => void nextPrompt()}>
          <Icon name="rotate" size={14} />换一题
        </button>
        {#if promptArticles.length > 0}
          <button type="button" class="btn btn-sm" disabled={promptLoading} onclick={() => void promptFromArticle()}>
            <Icon name="library" size={14} />按读过的文章出题
          </button>
        {/if}
        {#if aiReady()}
          <button type="button" class="btn btn-sm" disabled={promptLoading} onclick={() => void promptFromAi()}>
            <Icon name="sparkles" size={14} />AI 出题
          </button>
        {/if}
      </div>
    </section>
  {:else}
    <section class="prompt-card is-standby" aria-label="作答方式切换" data-tour="english-draft-prompt">
      <div class="prompt-standby-row">
        <span class="work-hint">当前按素材作答，未使用题库题。提交批改时会直接对照下方素材。</span>
        <button type="button" class="btn btn-sm" onclick={usePromptTarget}>
          <Icon name="rotate" size={14} />改用题库出题
        </button>
      </div>
    </section>
  {/if}

  {#if errorProfile}
    <section class="error-profile" aria-label="错因画像" data-tour="english-draft-profile">
      <div class="profile-head">
        <strong>错因画像</strong>
        <span class="v-hint">来自 {errorProfile.attempts} 次批改</span>
      </div>
      {#if topIssues.length === 0}
        <p class="work-hint">完成几次批改后，这里会汇总你最常出现的错误类型，出题时会参考它们。</p>
      {:else}
        <div class="profile-kinds">
          {#each topIssues as [kind, count] (kind)}
            <span class="profile-kind">{ISSUE_LABEL[kind]} <b>{count}</b></span>
          {/each}
        </div>
        {#if errorProfile.recurring.length > 0}
          <ul class="profile-recurring">
            {#each errorProfile.recurring.slice(0, 3) as item (item.pattern + ':' + item.kind)}
              <li>
                <span class="issue-kind">{ISSUE_LABEL[item.kind]}</span>
                <span>{item.pattern}</span>
                <span class="v-hint">出现 {item.count} 次</span>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </section>
  {/if}

  {#if !material}
    <p class="work-hint">
      还没有素材。可以点左侧「换素材」选一篇英语阅读文章，或粘贴一段文本；也可以直接在下面写草稿。
    </p>
  {:else if blocks.length === 0}
    <p class="work-hint">当前素材没有可朗读的文字，可以先换一段素材。</p>
  {/if}

  {#if material && blocks.length > 0}
    <div
      class="material-passage"
      class:is-active-target={activeTarget === 'material'}
      aria-label={activeTarget === 'material' ? '当前素材（本次作答目标）' : '参考素材文本'}
    >
      <div class="passage-head">
        <span class="passage-head-main">
          <span class="passage-label">{activeTarget === 'material' ? '当前素材' : '参考素材'}</span>
          {#if activeTarget === 'material'}
            <span class="target-badge">本次作答目标</span>
          {:else}
            <span class="passage-role-hint">仅作参考 / 朗读，本次按上方题目作答</span>
          {/if}
        </span>
        {#if activeTarget === 'prompt'}
          <button type="button" class="btn btn-sm" onclick={useMaterialTarget}>
            {mode === 'translation' ? '改按此素材翻译' : '改按此素材写作'}
          </button>
        {/if}
      </div>
      {#each blocks as block, index (index)}
        {#if block.text.trim()}
          <p
            class="passage-block"
            class:is-heading={block.type === 'h1' || block.type === 'h2' || block.type === 'h3'}
            lang={materialIsChinese ? 'zh' : 'en'}
          >{block.text}</p>
        {/if}
      {/each}
    </div>
  {/if}

  {#if mode === 'writing' && !hasAi}
    <p class="work-hint">
      配好 AI 后可以批改；仍然可以直接写草稿并让 Coach 陪你改。
      <button type="button" class="link-btn" onclick={() => onGoSettings('ai')}>去设置</button>
    </p>
  {/if}
  {#if reading}
    <p class="v-hint" role="status">
      {#if preparing}
        <SynthesisWait text={preparingText} />
      {:else}
        {readingScope === 'material' ? '正在朗读当前素材…' : '正在朗读选中的句段…'}
      {/if}
    </p>
  {/if}
  {#if readError}<p class="alert alert-error" role="alert">{readError}</p>{/if}

  <div class="draft-area">
    <div class="draft-meta">
      <span class="draft-meta-main">
        <label for={`coach-draft-${mode}`}>{mode === 'writing' ? '我的作文' : '我的译文'}</label>
        {#if activeTargetSummary}
          <span class="draft-target-note">当前按：{activeTargetSummary}</span>
        {/if}
      </span>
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
      data-tour="english-draft-textarea"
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
    <div class="draft-foot">
      <span class="v-hint">
        选中一段话再在左侧提问，Coach 会针对原句讨论；切换任务前会自动保存草稿。也可以上传手写照片，识别文字后填入草稿或直接判分。
      </span>
      <div class="grade-actions" data-tour="english-draft-grade-actions">
        <ImageTextImport
          label="传图填草稿"
          hint={mode === 'writing' ? '学生手写的英语作文' : '学生手写的英语译文'}
          title={mode === 'writing' ? '上传手写作文照片，识别文字后填入草稿' : '上传手写译文照片，识别文字后填入草稿'}
          disabled={grading || ocrBusy}
          onBusyChange={(busy) => (ocrBusy = busy)}
          onText={(text) => fillDraftFromImage(text, false)}
        />
        <ImageTextImport
          label={mode === 'writing' ? '传图批改' : '传图判分'}
          busyLabel="识别并批改中…"
          successLabel={mode === 'writing' ? '已识别并批改' : '已识别并判分'}
          hint={mode === 'writing' ? '学生手写的英语作文' : '学生手写的英语译文'}
          title={mode === 'writing'
            ? '上传手写作文照片，识别文字后直接批改'
            : '上传手写译文照片，识别文字后直接判分'}
          disabled={grading || ocrBusy}
          primary
          onBusyChange={(busy) => (ocrBusy = busy)}
          onText={(text) => fillDraftFromImage(text, true)}
        />
        <button
          type="button"
          class="btn btn-sm"
          disabled={grading || ocrBusy || !content.trim()}
          onclick={() => void submitGrade(true)}
        >
          <Icon name="sparkles" size={14} />{grading ? '处理中…' : '只给提示'}
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={grading || ocrBusy || !content.trim()}
          onclick={() => void submitGrade(false)}
        >
          <Icon name="sparkles" size={15} />{grading ? '批改中…' : '提交批改'}
        </button>
      </div>
    </div>
  </div>

  {#if gradeError}
    <p class="alert alert-error" role="alert">
      {gradeError}
      {#if !aiReady()}<button type="button" class="link-btn" onclick={() => onGoSettings('ai')}>去设置 AI</button>{/if}
    </p>
  {/if}
  {#if appliedNotice}<p class="alert alert-success" role="status">{appliedNotice}</p>{/if}

  {#if hintResult}
    <section class="grade-result is-hint" aria-label="修改提示">
      <div class="grade-head">
        <strong>修改提示（未评分）</strong>
        <button type="button" class="link-btn" onclick={() => (hintResult = null)}>收起</button>
      </div>
      <p class="hint-summary">{hintResult.summary}</p>
      {#if hintResult.suggestions && hintResult.suggestions.length > 0}
        <ul class="hint-suggestions">
          {#each hintResult.suggestions as suggestion, index (index)}
            <li>{suggestion}</li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  {#if gradeResult?.attempt}
    {@const attempt = gradeResult.attempt}
    <section class="grade-result" aria-label="批改结果">
      <div class="grade-head">
        <strong>批改结果</strong>
        {#if attempt.score !== undefined}
          <span class="grade-score">{attempt.score} / 15</span>
        {/if}
      </div>
      {#if attempt.issues.length === 0}
        <p class="work-hint">没有挑出明显的问题。</p>
      {:else}
        <ul class="grade-issues">
          {#each attempt.issues as issue, index (index)}
            {@const applied = appliedIssues.has(index)}
            <li class:is-applied={applied}>
              <p class="issue-line"><del>{issue.excerpt}</del> → <ins>{issue.suggestion}</ins></p>
              <p class="work-hint">{issue.explanation}</p>
              <div class="issue-foot">
                <span class="issue-kind">{issue.kind}</span>
                {#if applied}
                  <span class="applied-note">已替换到草稿</span>
                {:else if content.includes(issue.excerpt)}
                  <button
                    type="button"
                    class="link-btn"
                    onclick={() => void applyIssue(issue, index)}
                  >采用这条建议</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if attempt.improved && attempt.improved !== attempt.text}
        <details class="grade-improved">
          <summary>修改前后对照</summary>
          <CoachTextDiff before={attempt.text} after={attempt.improved} />
          <div class="improved-actions">
            <button
              type="button"
              class="link-btn"
              disabled={savingExpression !== null || savedExpressions.has(attempt.improved.trim())}
              onclick={() => void keepExpression(attempt.improved ?? '', attempt.id)}
            >{savedExpressions.has(attempt.improved.trim()) ? '改写已存入表达库' : '把改写存入表达库'}</button>
          </div>
        </details>
      {/if}
      {#if attempt.expressions && attempt.expressions.length > 0}
        <div class="grade-expressions" data-tour="english-writing-expressions">
          <span class="v-hint">值得保留或积累的表达 · 可一键存入表达库</span>
          <div class="expression-chips">
            {#each attempt.expressions as expression, index (index)}
              <span class="expression-chip-wrap">
                <span class="expression-chip" lang="en">{expression}</span>
                <button
                  type="button"
                  class="link-btn"
                  disabled={savingExpression !== null || savedExpressions.has(expression.trim())}
                  onclick={() => void keepExpression(expression, attempt.id)}
                >{savedExpressions.has(expression.trim()) ? '已存入表达库' : '存入表达库'}</button>
              </span>
            {/each}
          </div>
        </div>
      {/if}
      {#if expressionNotice}<p class="alert alert-success" role="status">{expressionNotice}</p>{/if}
      {#if expressionError}<p class="alert alert-error" role="alert">{expressionError}</p>{/if}
    </section>
  {/if}

  <section class="full-tools" aria-label="题库、按文章出题与批改历史" data-tour="english-full-tools">
    <div class="full-tools-head">
      <strong>完整题库与批改历史</strong>
      <button
        type="button"
        class="btn btn-sm"
        aria-expanded={legacyOpen}
        onclick={() => (legacyOpen = !legacyOpen)}
      >{legacyOpen ? '收起' : '展开题库 / 按文章出题 / 批改历史'}</button>
    </div>
    {#if legacyOpen}
      <div class="legacy-body">
        <WritingPane
          kind={mode === 'writing' ? 'cet_writing' : 'zh_to_en'}
          onGoSettings={() => onGoSettings('ai')}
        />
      </div>
    {/if}
  </section>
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

  .level-control {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 30px;
    padding: 0 8px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
    font-size: 12px;
    color: var(--ink-2);
  }

  .level-label {
    color: var(--ink-3);
    font-size: 11px;
    white-space: nowrap;
  }

  .level-control select {
    border: 0;
    outline: none;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 2px 2px;
  }

  .level-control:focus-within {
    border-color: var(--green-700);
    outline: 2px solid color-mix(in srgb, var(--accent) 28%, transparent);
    outline-offset: 1px;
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

  .material-passage.is-active-target,
  .prompt-card.is-active-target {
    border-color: color-mix(in srgb, var(--green-700) 36%, var(--rule));
  }

  .passage-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .passage-head-main,
  .prompt-head-main,
  .draft-meta-main {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .target-badge {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    white-space: nowrap;
  }

  .passage-role-hint,
  .draft-target-note {
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .prompt-card.is-standby {
    padding: 10px 14px;
  }

  .prompt-standby-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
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
    min-height: 220px;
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

  .draft-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    flex-wrap: wrap;
  }

  .grade-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .link-btn {
    border: 0;
    background: none;
    color: var(--green-700);
    font: inherit;
    font-size: 12.5px;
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

  .grade-result.is-hint {
    background: var(--paper-2);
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

  .hint-summary {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.7;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .hint-suggestions {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .grade-issues {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .grade-issues li {
    padding-bottom: 8px;
    border-bottom: 1px dashed color-mix(in srgb, var(--green-700) 18%, var(--rule));
  }

  .grade-issues li:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }

  .grade-issues li.is-applied {
    opacity: 0.72;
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

  .issue-foot {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .issue-kind {
    font-size: 10.5px;
    color: var(--ink-3);
    padding: 0 6px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
  }

  .applied-note {
    font-size: 11.5px;
    color: var(--green-700);
    font-weight: 600;
  }

  .grade-improved summary {
    cursor: pointer;
    font-size: 12.5px;
    color: var(--green-700);
    font-weight: 600;
  }

  .grade-improved > :global(.text-diff) {
    margin-top: 8px;
  }

  .grade-expressions {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .expression-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .expression-chip-wrap {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .expression-chip {
    font-family: var(--font-display);
    font-size: 12.5px;
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 24%, var(--rule));
    background: var(--card);
    color: var(--green-800);
  }

  .improved-actions {
    margin-top: 6px;
    display: flex;
    justify-content: flex-end;
  }

  .prompt-card,
  .error-profile {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 12px 14px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
  }

  .prompt-head,
  .profile-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .prompt-label {
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--green-700);
  }

  .prompt-source {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .prompt-title {
    font-family: var(--font-display);
    font-size: 15px;
    color: var(--ink);
  }

  .prompt-body {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14.5px;
    line-height: 1.75;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .prompt-words {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }

  .prompt-word {
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-family: var(--font-display);
    font-size: 12.5px;
    font-weight: 600;
  }

  .prompt-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .profile-head strong {
    font-family: var(--font-display);
    font-size: 14.5px;
    color: var(--ink);
  }

  .profile-kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .profile-kind b {
    color: var(--ink);
  }

  .profile-recurring {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .profile-recurring li {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
  }

  .full-tools {
    margin-top: 4px;
    border-top: 1px dashed var(--rule);
    padding-top: 10px;
  }

  .full-tools-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .full-tools-head strong {
    font-size: 13px;
    color: var(--ink-2);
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
      min-height: 180px;
      font-size: 15px;
    }
  }
</style>
