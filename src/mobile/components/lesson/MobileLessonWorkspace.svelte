<script module lang="ts">
  export interface LessonMaterial {
    id: string;
    title: string;
    kind: 'pdf' | 'slides' | 'image' | 'link';
    pages?: number;
    src?: string;
    cached?: boolean;
    note?: string;
  }
</script>

<script lang="ts">
  /**
   * 课程听课工作台（手机专注采集 / 平板解锁展示资料）：
   * - 手机（<600px）：专注实时录音转写流 + 一键拍照 + 3 锚点，不展示重课件分栏；
   * - 平板（>=600px）：看课件、听课、记笔记、查词、问 Ice 在同一工作台完成：
   *   横屏打开资料后左资料、右课堂助手栏（转写 / 标记 / 板书 / 查词 / 问 Ice）；
   *   竖屏保留「底部实时字幕条 + 完整转写」；
   * - 下课二次轻确认后，使用 AI 概览或本机整理结果渲染「本课知识概览」卡。
   */
  import LessonMaterialPreview from './LessonMaterialPreview.svelte';
  import { onDestroy, untrack } from 'svelte';
  import type { Component } from 'svelte';
  import { androidBridge, type MobileFormFactor } from '../../bridge';
  import { mobileToast } from '../../theme/toast.svelte';
  import Icon, { type IconName } from '../../../components/Icon.svelte';
  import MobileWordLookupPopover, {
    type IceWordQuestionContext
  } from '../reader/MobileWordLookupPopover.svelte';
  import type { ReaderLookupInfo } from '../reader/MobileReaderShell.svelte';
  import MobileLiveTranscript, {
    LESSON_MARK_LABELS,
    LESSON_MARK_TAGS,
    formatLessonTime,
    type LessonAnchor,
    type LessonBoardPhoto,
    type LessonMarkTag,
    type LessonTranscriptSegment
  } from './MobileLiveTranscript.svelte';
  import MobileClassRecorderBar, {
    type LessonTranscriptChannel
  } from './MobileClassRecorderBar.svelte';
  import MobileClassOverviewCard, {
    buildLocalLessonOverview,
    type LessonEndPayload,
    type LessonOverview,
    type LessonOverviewConfusion
  } from './MobileClassOverviewCard.svelte';

  interface WordAnchor {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  interface IcePanelContext {
    label: string;
    detail?: string;
  }

  interface Props {
    formFactor: MobileFormFactor;
    title?: string;
    subtitle?: string;
    segments?: LessonTranscriptSegment[];
    photos?: LessonBoardPhoto[];
    anchors?: LessonAnchor[];
    materials?: LessonMaterial[];
    channel?: LessonTranscriptChannel;
    sessionId?: string;
    initialElapsedMs?: number;
    autoTick?: boolean;
    initialOverview?: LessonOverview | null;
    savedWords?: string[];
    resolveLookup?: (
      word: string,
      context: string
    ) => ReaderLookupInfo | null | Promise<ReaderLookupInfo | null>;
    onWordSelected?: (word: string) => void;
    onSpeakWord?: (word: string) => void;
    onToggleVocab?: (word: string, next: boolean) => void;
    icePanel?: Component<any> | null;
    onOpenSettings?: () => void;
    onBack?: () => void;
    onCapturePhoto?: () =>
      | Promise<LessonBoardPhoto | null | undefined>
      | LessonBoardPhoto
      | null
      | undefined;
    onAnchor?: (tag: LessonMarkTag, anchor: LessonAnchor) => void;
    onChannelChange?: (channel: LessonTranscriptChannel) => void;
    onEndClass?: (
      payload: LessonEndPayload
    ) => Promise<LessonOverview | null | undefined> | LessonOverview | null | undefined;
    onRefreshOverview?: () =>
      | Promise<LessonOverview | null | undefined>
      | LessonOverview
      | null
      | undefined;
    onOpenMaterial?: (material: LessonMaterial) => void;
    onJumpToTime?: (timeMs: number, segmentId?: string) => void;
    onAskIce?: (context: { prompt?: string; label?: string }) => void;
    onEnded?: (overview: LessonOverview) => void;
  }

  let {
    formFactor,
    title = '正在上课',
    subtitle = '',
    segments = $bindable([] as LessonTranscriptSegment[]),
    photos = $bindable([] as LessonBoardPhoto[]),
    anchors = $bindable([] as LessonAnchor[]),
    materials = [],
    channel = $bindable('free-api' as LessonTranscriptChannel),
    sessionId,
    initialElapsedMs,
    autoTick = true,
    initialOverview = null,
    savedWords = [],
    resolveLookup,
    onWordSelected,
    onSpeakWord,
    onToggleVocab,
    icePanel = null,
    onOpenSettings,
    onBack,
    onCapturePhoto,
    onAnchor,
    onChannelChange,
    onEndClass,
    onRefreshOverview,
    onOpenMaterial,
    onJumpToTime,
    onAskIce,
    onEnded
  }: Props = $props();

  const MATERIAL_ICONS: Record<LessonMaterial['kind'], IconName> = {
    pdf: 'note',
    slides: 'columns',
    image: 'image',
    link: 'external'
  };

  const ICE_QUICK_PROMPTS = [
    '结合当前课件帮我梳理这节课的重点',
    '用一句话解释刚才没听懂的地方',
    '给我出 2 道随堂自测题'
  ];

  function latestTime(list: LessonTranscriptSegment[]): number {
    return list.length > 0 ? list[list.length - 1].timeMs : 0;
  }

  let status = $state<'recording' | 'paused' | 'ended'>(
    untrack(() => (initialOverview ? 'ended' : 'recording'))
  );
  let overview = $state<LessonOverview | null>(untrack(() => initialOverview));
  let elapsed = $state(untrack(() => initialElapsedMs ?? latestTime(segments)));
  const isPhone = $derived(formFactor === 'phone');
  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const streams = [
    { key: 'all', label: '转写' },
    { key: 'marks', label: '标记' },
    { key: 'photos', label: '板书' }
  ] as const;
  let stream = $state<(typeof streams)[number]['key']>('all');
  let railPanel = $state<'timeline' | 'lookup' | 'ice'>('timeline');
  const activeStream = $derived(isPhone || status === 'ended' ? 'all' : stream);
  const markedIds = $derived(new Set(anchors.map(item => item.segmentId)));
  const visibleSegments = $derived(activeStream === 'all' ? segments :
    activeStream === 'marks' ? segments.filter(item => markedIds.has(item.id)) : []);
  let draft = $state('');
  let noteTag = $state<LessonMarkTag>('confused');
  let noteSerial = 0;

  const notePlaceholder = $derived(
    noteTag === 'confused'
      ? '哪里没听懂？'
      : noteTag === 'important'
        ? '老师强调了什么？'
        : '哪里需要回头看？'
  );

  let materialOpen = $state(
    untrack(() => formFactor === 'tablet-landscape' && materials.length > 0)
  );
  let materialTouched = $state(false);
  let selectedMaterialId = $state<string | null>(null);
  let portraitTranscriptExpanded = $state(false);
  let captureBusy = $state(false);
  let endedTab = $state<'overview' | 'transcript'>('overview');
  let focusSegmentId = $state<string | null>(null);

  let startedSessionId: string | null = null;

  const activeMaterial = $derived(
    materials.find((material) => material.id === selectedMaterialId) ?? materials[0] ?? null
  );

  const latestSegment = $derived(segments.length > 0 ? segments[segments.length - 1] : null);

  const anchorCounts = $derived.by(() => {
    const counts: Partial<Record<LessonMarkTag, number>> = {};
    for (const anchor of anchors) {
      counts[anchor.tag] = (counts[anchor.tag] ?? 0) + 1;
    }
    return counts;
  });

  // 查词状态（平板横屏在右栏展示，竖屏用轻量浮卡）
  let lookupWord = $state('');
  let lookupContext = $state('');
  let lookupInfo = $state<ReaderLookupInfo | null>(null);
  let lookupPending = $state(false);
  let lookupAnchor = $state<WordAnchor | null>(null);
  let lookupParagraph = $state<number | null>(null);
  let lookupQuery = $state('');
  let lookupToken = 0;
  let localSaved = $state<Record<string, boolean>>({});
  const savedWordSet = $derived(new Set(savedWords.map((word) => word.toLowerCase())));
  const lookupSaved = $derived.by(() => {
    const key = lookupWord.trim().toLowerCase();
    if (!key) return false;
    return localSaved[key] ?? savedWordSet.has(key);
  });
  const showLookupPopover = $derived(
    formFactor === 'tablet-portrait' &&
      materialOpen &&
      status !== 'ended' &&
      Boolean(lookupWord && lookupAnchor)
  );

  let iceContext = $state<IcePanelContext | null>(null);
  let iceMounted = $state(false);

  $effect(() => {
    const sid = sessionId;
    if (!sid || status === 'ended' || startedSessionId === sid) return;
    startedSessionId = sid;
    void androidBridge.startClassRecording(sid).catch(() => {
      // 原生录音不可用时仍可用网页端流程，不打断上课
    });
  });

  $effect(() => {
    if (materialTouched) return;
    if (isLandscape && status !== 'ended' && materials.length > 0 && !materialOpen) {
      materialOpen = true;
      portraitTranscriptExpanded = false;
    }
  });

  $effect(() => {
    if (status !== 'recording' || !autoTick) return;
    const timer = setInterval(() => {
      elapsed += 1000;
    }, 1000);
    return () => clearInterval(timer);
  });

  onDestroy(() => {
    if (sessionId && status !== 'ended') {
      void androidBridge.stopClassRecording().catch(() => {
        // ignore teardown failures
      });
    }
  });

  function currentTimeMs(): number {
    return Math.max(elapsed, latestTime(segments));
  }

  function handleBack() {
    androidBridge.haptic('press');
    if (sessionId && status !== 'ended') {
      void androidBridge.stopClassRecording().catch(() => {
        // ignore
      });
    }
    onBack?.();
  }

  function toggleMaterial() {
    if (isPhone) return;
    androidBridge.haptic('selection');
    materialTouched = true;
    materialOpen = !materialOpen;
    if (materialOpen) {
      portraitTranscriptExpanded = false;
      railPanel = 'timeline';
    }
  }

  function selectMaterial(material: LessonMaterial) {
    androidBridge.haptic('selection');
    selectedMaterialId = material.id;
    lookupAnchor = null;
    lookupParagraph = null;
  }

  function openMaterial(material: LessonMaterial) {
    androidBridge.haptic('tap');
    onOpenMaterial?.(material);
  }

  function materialKindLabel(kind: LessonMaterial['kind']): string {
    if (kind === 'pdf') return 'PDF 课件';
    if (kind === 'slides') return '幻灯片';
    if (kind === 'image') return '图片资料';
    return '链接资料';
  }

  function pickStream(key: (typeof streams)[number]['key']) {
    stream = key;
    railPanel = 'timeline';
    androidBridge.haptic('selection');
  }

  function togglePause() {
    if (status === 'ended') return;
    const next = status === 'recording' ? 'paused' : 'recording';
    status = next;
    if (sessionId) {
      const call =
        next === 'paused'
          ? androidBridge.pauseClassRecording()
          : androidBridge.resumeClassRecording();
      void call.catch(() => {
        // 原生暂停失败时不阻塞页面状态切换
      });
    }
  }

  function handleCapturePhoto() {
    if (status === 'ended' || captureBusy) return;
    captureBusy = true;
    void (async () => {
      try {
        let created: LessonBoardPhoto | null | undefined;
        if (onCapturePhoto) created = await onCapturePhoto();
        else if (sessionId) {
          const result = await androidBridge.captureBoardPhoto(sessionId);
          if (result?.ok && result.localUrl) {
            const index = photos.length + 1;
            const timeMs = currentTimeMs();
            created = {
              id: `board-${timeMs}-${index}`,
              timeMs,
              src: result.localUrl,
              caption: `板书 ${index}`
            };
          }
        }
        if (!created) {
          const index = photos.length + 1;
          const timeMs = currentTimeMs();
          created = {
            id: `board-${timeMs}-${index}`,
            timeMs,
            caption: `板书 ${index}`
          };
        }
        photos = [...photos, created];
      } catch {
        androidBridge.haptic('error');
        mobileToast.error('拍照失败，录音未中断');
      } finally {
        captureBusy = false;
      }
    })();
  }

  function handleRecorderAnchor(tag: LessonMarkTag) {
    if (status === 'ended') return;
    const lastSegment = latestSegment;
    const existingIndex = lastSegment
      ? anchors.findIndex((anchor) => anchor.segmentId === lastSegment.id)
      : -1;
    if (existingIndex >= 0) {
      const existing = anchors[existingIndex];
      if (existing.tag === tag) {
        anchors = anchors.filter((_, index) => index !== existingIndex);
        return;
      }
      const updated: LessonAnchor = {
        ...existing,
        tag,
        text: lastSegment?.text ?? existing.text
      };
      const next = [...anchors];
      next[existingIndex] = updated;
      anchors = next;
      onAnchor?.(tag, updated);
      return;
    }
    const timeMs = currentTimeMs();
    const created: LessonAnchor = {
      id: `anchor-${timeMs}-${anchors.length + 1}-${tag}`,
      timeMs,
      tag,
      text: lastSegment?.text,
      segmentId: lastSegment?.id
    };
    anchors = [...anchors, created];
    onAnchor?.(tag, created);
  }

  function handleTagSegment(segment: LessonTranscriptSegment, tag: LessonMarkTag | null) {
    const existingIndex = anchors.findIndex((anchor) => anchor.segmentId === segment.id);
    if (tag === null) {
      if (existingIndex >= 0) anchors = anchors.filter((_, index) => index !== existingIndex);
      return;
    }
    if (existingIndex >= 0) {
      const next = [...anchors];
      next[existingIndex] = {
        ...next[existingIndex],
        tag,
        timeMs: segment.timeMs,
        text: segment.text
      };
      anchors = next;
      return;
    }
    anchors = [
      ...anchors,
      {
        id: `anchor-seg-${segment.id}`,
        timeMs: segment.timeMs,
        tag,
        text: segment.text,
        segmentId: segment.id
      }
    ];
  }

  function handleRemoveAnchor(anchorId: string) {
    anchors = anchors.filter((anchor) => anchor.id !== anchorId);
  }

  function handleChannelChange(next: LessonTranscriptChannel) {
    channel = next;
    onChannelChange?.(next);
  }

  function saveQuestion(event: SubmitEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || status === 'ended') return;
    const timeMs = currentTimeMs();
    const note: LessonAnchor = {
      id: `question-${timeMs}-${++noteSerial}`,
      tag: noteTag,
      timeMs,
      text
    };
    anchors = [...anchors, note];
    draft = '';
    stream = 'marks';
    railPanel = 'timeline';
    androidBridge.haptic('tap');
    onAnchor?.(noteTag, note);
  }

  function requestLookup(
    rawWord: string,
    context: string,
    opts: { anchor?: WordAnchor | null; paragraphIndex?: number | null } = {}
  ) {
    const word = rawWord.trim();
    if (!word) return;
    lookupWord = word;
    lookupContext = context;
    lookupAnchor = opts.anchor ?? null;
    lookupParagraph = opts.paragraphIndex ?? null;
    lookupQuery = word;
    onWordSelected?.(word);
    lookupToken += 1;
    const token = lookupToken;
    const result = resolveLookup ? resolveLookup(word, context) : null;
    if (result && typeof (result as Promise<ReaderLookupInfo | null>).then === 'function') {
      lookupInfo = null;
      lookupPending = true;
      void Promise.resolve(result)
        .then((value) => {
          if (token !== lookupToken) return;
          lookupPending = false;
          lookupInfo = value;
        })
        .catch(() => {
          if (token !== lookupToken) return;
          lookupPending = false;
          lookupInfo = null;
        });
    } else {
      lookupPending = false;
      lookupInfo = result as ReaderLookupInfo | null;
    }
  }

  function handleMaterialWord(
    word: string,
    context: string,
    paragraphIndex: number,
    anchor: WordAnchor
  ) {
    androidBridge.haptic('selection');
    requestLookup(word, context, { anchor, paragraphIndex });
    if (isLandscape && materialOpen) {
      railPanel = 'lookup';
    }
  }

  function handleLookupSearch(event: SubmitEvent) {
    event.preventDefault();
    const word = lookupQuery.trim();
    if (!word) return;
    androidBridge.haptic('tap');
    requestLookup(word, '', { anchor: null, paragraphIndex: null });
    if (isLandscape) railPanel = 'lookup';
  }

  function handleLookupSpeak() {
    if (!lookupWord) return;
    androidBridge.haptic('tap');
    onSpeakWord?.(lookupWord);
  }

  function handleLookupToggleSave(next: boolean) {
    if (!lookupWord) return;
    const key = lookupWord.trim().toLowerCase();
    localSaved = { ...localSaved, [key]: next };
    androidBridge.haptic('toggle');
    onToggleVocab?.(lookupWord, next);
  }

  function handleLookupAskIce() {
    if (!lookupWord) return;
    const definition = lookupInfo?.definition ?? '离线词典暂未命中';
    const quote = lookupContext.trim();
    const prompt = quote
      ? `我在课堂上看课件时遇到单词「${lookupWord}」（${definition}）。原文语境是：“${quote}”。请结合语境帮我讲讲这个词的用法、搭配和近义表达。`
      : `我在课堂上看课件时遇到单词「${lookupWord}」（${definition}）。请帮我讲讲这个词的用法、搭配和近义表达。`;
    openIceWithContext({ label: `查词：${lookupWord}`, prompt });
  }

  function closeLookupPopover() {
    lookupToken += 1;
    lookupPending = false;
    lookupAnchor = null;
    lookupWord = '';
    lookupContext = '';
    lookupParagraph = null;
    lookupInfo = null;
  }

  function openIceForClass() {
    if (isLandscape && materialOpen && icePanel) {
      iceMounted = true;
      iceContext = null;
      railPanel = 'ice';
      androidBridge.haptic('tap');
      return;
    }
    androidBridge.haptic('tap');
    onAskIce?.({ label: `课堂 · ${title}` });
  }

  function openIceWithContext(ctx: { prompt?: string; label?: string }) {
    androidBridge.haptic('tap');
    if (isLandscape && materialOpen && icePanel) {
      iceMounted = true;
      iceContext = {
        label: ctx.label ?? `课堂 · ${title}`,
        ...(ctx.prompt ? { detail: ctx.prompt } : {})
      };
      railPanel = 'ice';
      return;
    }
    onAskIce?.(ctx);
  }

  function handleAskIceAnchor(anchor: LessonAnchor) {
    const tagLabel = LESSON_MARK_LABELS[anchor.tag];
    const materialPart = activeMaterial ? `，课件《${activeMaterial.title}》` : '';
    const content = anchor.text?.trim() ? `：「${anchor.text.trim()}」` : '';
    const ask =
      anchor.tag === 'confused'
        ? '请结合课堂内容帮我定向拆解这个卡点。'
        : anchor.tag === 'important'
          ? '请帮我讲清这个重点，以及它可能的考法。'
          : '请帮我回顾这个位置，补充理解要点。';
    openIceWithContext({
      label: `课堂 · ${tagLabel}`,
      prompt: `我在课堂上标记了「${tagLabel}」${content}（时间点 ${formatLessonTime(anchor.timeMs)}，课程《${title}》${materialPart}）。${ask}`
    });
  }

  async function handleEndClass() {
    if (status === 'ended') return;
    if (sessionId) {
      try {
        await androidBridge.stopClassRecording();
      } catch {
        // 下课流程不因原生停止失败而中断
      }
    }
    const payload: LessonEndPayload = {
      title,
      segments: [...segments],
      photos: [...photos],
      anchors: [...anchors],
      durationMs: currentTimeMs()
    };
    let result: LessonOverview | null = null;
    if (onEndClass) {
      try {
        result = (await onEndClass(payload)) ?? null;
      } catch {
        androidBridge.haptic('error');
        mobileToast.warning('概览生成失败，已先展示本机整理结果');
      }
    }
    const finalOverview = result ?? buildLocalLessonOverview(payload);
    overview = finalOverview;
    endedTab = 'overview';
    focusSegmentId = null;
    status = 'ended';
    androidBridge.haptic('streamDone');
    onEnded?.(finalOverview);
  }

  async function handleRefreshOverview() {
    if (!onRefreshOverview) return;
    try {
      const next = await onRefreshOverview();
      if (next) {
        overview = next;
        androidBridge.haptic('toolDone');
      }
    } catch {
      androidBridge.haptic('error');
      mobileToast.error('补成概览失败，请检查网络或电脑伴侣连接');
    }
  }

  function handleJumpToTime(timeMs: number, segmentId?: string) {
    onJumpToTime?.(timeMs, segmentId);
    if (!onJumpToTime) {
      endedTab = 'transcript';
      focusSegmentId = segmentId ?? null;
      if (!segmentId) {
        mobileToast.info(`回看 ${formatLessonTime(timeMs)}`);
      }
    }
  }

  function handleAskIce(confusion: LessonOverviewConfusion) {
    onAskIce?.({
      label: '没听懂卡点',
      prompt: `我在课堂上标记了「没听懂」：「${confusion.text}」（时间点 ${formatLessonTime(confusion.timeMs)}）。请结合本课内容帮我定向拆解这个卡点。`
    });
  }
</script>

{#snippet streamTabs(inRail = false)}
  {#if !isPhone && status !== 'ended'}
    <nav class="mlw-stream" aria-label="课堂记录">
      {#each streams as item}
        <button
          type="button"
          data-stream={item.key}
          aria-pressed={inRail ? railPanel === 'timeline' && stream === item.key : stream === item.key}
          onclick={() => pickStream(item.key)}
        >
          {item.label} {item.key === 'marks' ? anchors.length : item.key === 'photos' ? photos.length : segments.length}
        </button>
      {/each}
    </nav>
  {/if}
{/snippet}

{#snippet noteComposer()}
  {#if !isPhone && status !== 'ended'}
    <form class="mlw-note" onsubmit={saveQuestion}>
      <div class="mlw-note-tags" role="group" aria-label="笔记类型">
        {#each LESSON_MARK_TAGS as item (item.tag)}
          <button
            type="button"
            class="mlw-note-tag m-pressable"
            data-note-tag={item.tag}
            aria-pressed={noteTag === item.tag}
            onclick={() => {
              noteTag = item.tag;
              androidBridge.haptic('selection');
            }}
          >
            {item.label}
          </button>
        {/each}
      </div>
      <div class="mlw-note-row">
        <input
          data-lesson-note
          aria-label="记下课堂笔记"
          placeholder={notePlaceholder}
          bind:value={draft}
        />
        <button type="submit" data-save-note disabled={!draft.trim()}>记下</button>
      </div>
    </form>
  {/if}
{/snippet}

{#snippet transcriptBody(compact = false)}
  {#if activeStream === 'marks' && !anchors.length}
    <p class="mlw-tip">在转写中标出重点，或轻点下方「没听懂」留个时间点。</p>
  {:else if activeStream === 'photos' && !photos.length}
    <p class="mlw-tip">拍下板书后，可以在这里按上课时间回看。</p>
  {:else}
    {#key activeStream}
      <MobileLiveTranscript
        segments={visibleSegments}
        photos={activeStream === 'marks' ? [] : photos}
        anchors={activeStream === 'photos' ? [] : anchors}
        {compact}
        recording={status === 'recording' && activeStream === 'all'}
        {focusSegmentId}
        onTagSegment={handleTagSegment}
        onAnchorRemove={handleRemoveAnchor}
        onAskIceAnchor={handleAskIceAnchor}
      />
    {/key}
  {/if}
{/snippet}

{#snippet timeline(compact = false)}
  {@render streamTabs(false)}
  {@render noteComposer()}
  {@render transcriptBody(compact)}
{/snippet}

{#snippet rail()}
  <div class="mlw-rail-top">
    {@render streamTabs(true)}
    <div class="mlw-rail-tools">
      <button
        type="button"
        class="mlw-rail-tool m-pressable"
        class:is-active={railPanel === 'lookup'}
        data-action="open-lookup"
        aria-pressed={railPanel === 'lookup'}
        onclick={() => {
          androidBridge.haptic('selection');
          railPanel = railPanel === 'lookup' ? 'timeline' : 'lookup';
        }}
      >
        <Icon name="search" size={14} />
        <span>查词</span>
      </button>
      <button
        type="button"
        class="mlw-rail-tool m-pressable"
        class:is-active={railPanel === 'ice'}
        data-action="rail-ask-ice"
        aria-pressed={railPanel === 'ice'}
        onclick={openIceForClass}
      >
        <Icon name="sparkles" size={14} />
        <span>问 Ice</span>
      </button>
    </div>
  </div>

  {#if railPanel === 'lookup'}
    <div class="mlw-lookup" data-region="lesson-lookup">
      <form class="mlw-lookup-form" onsubmit={handleLookupSearch}>
        <input
          type="search"
          data-lesson-lookup-input
          aria-label="输入英文单词查词"
          placeholder="输入英文单词查词"
          bind:value={lookupQuery}
        />
        <button type="submit" data-lesson-lookup-submit disabled={!lookupQuery.trim()}>查词</button>
      </form>
      {#if lookupWord}
        <section class="mlw-lookup-card" data-lookup-word={lookupWord}>
          <div class="mlw-lookup-head">
            <div class="mlw-lookup-title">
              <strong>{lookupWord}</strong>
              {#if lookupInfo?.phonetic}
                <span class="mlw-lookup-phonetic">{lookupInfo.phonetic}</span>
              {/if}
            </div>
            {#if onSpeakWord}
              <button
                type="button"
                class="mlw-lookup-speak m-pressable"
                data-action="speak-lookup-word"
                aria-label={`朗读 ${lookupWord}`}
                onclick={handleLookupSpeak}
              >
                <Icon name="volume" size={16} />
              </button>
            {/if}
          </div>
          {#if lookupContext}
            <p class="mlw-lookup-context">{lookupContext}</p>
          {/if}
          <p class="mlw-lookup-def">
            {lookupPending
              ? '正在查词…'
              : lookupInfo?.definition ?? (resolveLookup ? '离线词典未命中该词' : '当前环境暂未接入离线词典')}
          </p>
          <div class="mlw-lookup-actions">
            <button
              type="button"
              class="mlw-lookup-action m-pressable"
              class:is-saved={lookupSaved}
              data-action="save-lookup-word"
              aria-pressed={lookupSaved}
              onclick={() => handleLookupToggleSave(!lookupSaved)}
            >
              {lookupSaved ? '已在生词本' : '加入生词本'}
            </button>
            <button
              type="button"
              class="mlw-lookup-action is-ice m-pressable"
              data-action="ask-ice-word"
              onclick={handleLookupAskIce}
            >
              <Icon name="sparkles" size={13} />
              问 Ice
            </button>
          </div>
        </section>
      {:else}
        <p class="mlw-lookup-hint">
          轻点课件里的英文单词，或直接输入单词查词。释义、朗读、生词本与问 Ice 都会在这里展开。
        </p>
      {/if}
    </div>
  {:else if railPanel === 'timeline'}
    {@render transcriptBody(true)}
    {@render noteComposer()}
  {/if}

  {#if icePanel && iceMounted}
    {@const IcePanel = icePanel}
    <div
      class="mlw-ice-panel"
      class:is-hidden={railPanel !== 'ice'}
      hidden={railPanel !== 'ice'}
      data-region="lesson-ice"
    >
      <IcePanel
        scene="reading"
        contextRef={iceContext}
        autoSendContext={true}
        quickPrompts={ICE_QUICK_PROMPTS}
        placeholder="问 Ice：还有哪里没懂？"
        fill={true}
        onDismissContext={() => (iceContext = null)}
        onOpenSettings={onOpenSettings}
      />
    </div>
  {/if}
{/snippet}

{#snippet recorderPanel()}
  <MobileClassRecorderBar
    variant="panel"
    {status}
    elapsedMs={elapsed}
    bind:channel
    {anchorCounts}
    busy={captureBusy}
    onTogglePause={togglePause}
    onCapturePhoto={handleCapturePhoto}
    onAnchor={handleRecorderAnchor}
    onChannelChange={handleChannelChange}
    onEndClass={handleEndClass}
  />
{/snippet}

{#snippet materialPane()}
  <div class="mlw-material-pane" data-region="materials">
    {#if !materials.length}
      <div class="mlw-material-head">
        <div class="mlw-material-heading">
          <span class="mlw-material-heading-icon" aria-hidden="true">
            <Icon name="library" size={17} />
          </span>
          <span>课程资料</span>
        </div>
      </div>
      <div class="mlw-material-empty">
        <svg class="mlw-empty-illus" viewBox="0 0 132 92" aria-hidden="true">
          <rect x="16" y="20" width="100" height="58" rx="14" fill="var(--m-accent-wash)" />
          <rect x="30" y="32" width="42" height="6" rx="3" fill="var(--m-accent-soft)" />
          <rect x="30" y="44" width="66" height="5" rx="2.5" fill="var(--m-surface)" />
          <rect x="30" y="55" width="52" height="5" rx="2.5" fill="var(--m-surface)" />
          <circle cx="100" cy="30" r="14" fill="var(--m-surface)" />
          <path
            d="M100 23v9m0 5.5v.2"
            fill="none"
            stroke="var(--m-accent)"
            stroke-width="2.4"
            stroke-linecap="round"
          />
        </svg>
        <span>本课暂未关联课件资料，可先用实时转写与拍照记录。</span>
      </div>
    {:else}
      {#if materials.length > 1}
        <div class="mlw-material-tabs" role="group" aria-label="本课资料">
          {#each materials as material (material.id)}
            <button
              type="button"
              class="mlw-material-tab m-pressable"
              class:is-active={activeMaterial?.id === material.id}
              aria-pressed={activeMaterial?.id === material.id}
              onclick={() => selectMaterial(material)}
            >
              <Icon name={MATERIAL_ICONS[material.kind]} size={14} />
              <span>{material.title}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if activeMaterial}
        <div class="mlw-material-view" data-material-id={activeMaterial.id}>
          <div class="mlw-material-view-head">
            <h2 class="mlw-material-title">{activeMaterial.title}</h2>
            <span class="mlw-material-chip">
              <Icon name={MATERIAL_ICONS[activeMaterial.kind]} size={12} />
              {materialKindLabel(activeMaterial.kind)}
            </span>
            {#if activeMaterial.cached === false}
              <span class="mlw-material-chip is-cloud">
                <Icon name="sync" size={12} />
                仅云端
              </span>
            {:else if activeMaterial.cached}
              <span class="mlw-material-chip is-cached">
                <Icon name="check" size={12} />
                本机已缓存
              </span>
            {/if}
            {#if onOpenMaterial && !activeMaterial.cached}
              <button
                type="button"
                class="mlw-material-open m-pressable"
                onclick={() => openMaterial(activeMaterial)}
              >
                <Icon name="external" size={14} />
                在资料库中打开
              </button>
            {/if}
          </div>
          {#if activeMaterial.kind === 'image' && activeMaterial.src}
            <img
              class="mlw-material-image"
              src={activeMaterial.src}
              alt={activeMaterial.title}
              loading="lazy"
            />
          {:else if activeMaterial.cached}
            {#key activeMaterial.id}
              <LessonMaterialPreview
                material={activeMaterial}
                onWordClick={isPhone ? undefined : handleMaterialWord}
                selectedWord={lookupParagraph !== null ? lookupWord : null}
                selectedParagraph={lookupParagraph}
              />
            {/key}
          {:else}
            <div class="mlw-material-preview">
              <div class="mlw-material-page">
                <span class="mlw-material-page-icon" aria-hidden="true">
                  <Icon name={MATERIAL_ICONS[activeMaterial.kind]} size={26} />
                </span>
                <span class="mlw-material-page-tag">{materialKindLabel(activeMaterial.kind)}</span>
                <strong>{activeMaterial.title}</strong>
                {#if activeMaterial.pages}
                  <span>共 {activeMaterial.pages} 页</span>
                {/if}
                {#if activeMaterial.note}
                  <span>{activeMaterial.note}</span>
                {/if}
              </div>
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
{/snippet}

<section
  class="mlw"
  class:is-phone={isPhone}
  class:is-material-open={!isPhone && materialOpen}
  data-layout={formFactor}
  data-status={status}
  aria-label="课堂听课工作台"
>
  <header class="mlw-header">
    <div class="mlw-header-left">
      {#if onBack}
        <button
          type="button"
          class="mlw-back m-back-btn m-pressable"
          onclick={handleBack}
          aria-label="返回课程"
        >
          <Icon name="back" size={20} />
        </button>
      {/if}
      <div class="mlw-title-wrap">
        <div class="mlw-title-row">
          <h1 class="mlw-title">{title}</h1>
          {#if status === 'recording'}
            <span class="mlw-live-pill" data-status="recording">
              <span class="mlw-live-dot" aria-hidden="true"></span>
              录音中
            </span>
          {:else if status === 'paused'}
            <span class="mlw-live-pill" data-status="paused">
              <Icon name="pause" size={11} />
              已暂停
            </span>
          {:else}
            <span class="mlw-live-pill" data-status="ended">
              <Icon name="check" size={11} />
              已下课
            </span>
          {/if}
        </div>
        {#if subtitle}
          <p class="mlw-subtitle">{subtitle}</p>
        {/if}
      </div>
    </div>

    <div class="mlw-header-actions">
      {#if status !== 'ended'}
        <button
          type="button"
          class="mlw-head-btn m-pressable"
          data-action="ask-ice-class"
          onclick={openIceForClass}
        >
          <Icon name="sparkles" size={15} />
          <span>问 Ice</span>
        </button>
      {/if}
      {#if !isPhone && status !== 'ended'}
        <button
          type="button"
          class="mlw-material-toggle m-pressable"
          class:is-on={materialOpen}
          data-action="toggle-material"
          aria-pressed={materialOpen}
          onclick={toggleMaterial}
        >
          <Icon name={materialOpen ? 'columns' : 'library'} size={16} />
          <span>{materialOpen ? '收起资料' : '展示资料'}</span>
        </button>
      {/if}
    </div>
  </header>

  {#if status === 'ended' && overview}
    <div class="mlw-ended" class:is-transcript={endedTab === 'transcript'}>
      {#if endedTab === 'transcript'}
        <div class="mlw-ended-bar">
          <button
            type="button"
            class="mlw-ended-back m-pressable"
            onclick={() => {
              androidBridge.haptic('selection');
              endedTab = 'overview';
            }}
          >
            <Icon name="back" size={16} />
            返回概览
          </button>
        </div>
        {@render timeline()}
      {:else}
        <div class="mlw-ended-scroll">
          <MobileClassOverviewCard
            {overview}
            pendingSync={overview.pendingSync}
            onJumpToTime={handleJumpToTime}
            onAskIce={handleAskIce}
            onRefreshOverview={onRefreshOverview ? handleRefreshOverview : undefined}
            onBack={onBack}
          />
        </div>
      {/if}
    </div>
  {:else}
    <div class="mlw-body">
      {#if isPhone}
        <div class="mlw-main" data-region="transcript">
          {@render timeline()}
        </div>
      {:else if isLandscape}
        {#if materialOpen}
          <div class="mlw-split">
            {@render materialPane()}
            <aside class="mlw-side-pane" data-region="side-transcript" aria-label="课堂助手栏">
              <div class="mlw-side-recorder" data-region="lesson-recorder">
                {@render recorderPanel()}
              </div>
              {@render rail()}
            </aside>
          </div>
        {:else}
          <div class="mlw-main" data-region="transcript">
            {@render timeline()}
          </div>
        {/if}
      {:else if materialOpen}
        {#if portraitTranscriptExpanded}
          <div class="mlw-portrait is-expanded">
            {@render materialPane()}
            <div class="mlw-portrait-expanded">
              {@render timeline()}
              <button
                type="button"
                class="mlw-collapse-transcript m-pressable"
                onclick={() => {
                  androidBridge.haptic('selection');
                  portraitTranscriptExpanded = false;
                }}
              >
                <Icon name="chevron-up" size={16} />
                收起完整转写
              </button>
            </div>
          </div>
        {:else}
          <div class="mlw-portrait">
            {@render materialPane()}
            <div class="mlw-portrait-subtitle">
              <div class="mlw-subtitle-bar">
                <span class="mlw-subtitle-badge" aria-hidden="true">
                  <Icon name="mic" size={14} />
                </span>
                <div class="mlw-subtitle-latest">
                  {#if latestSegment}
                    <span class="mlw-subtitle-time">{formatLessonTime(latestSegment.timeMs)}</span>
                    <span class="mlw-subtitle-text">{latestSegment.text}</span>
                  {:else}
                    <span class="mlw-subtitle-text">正在聆听…</span>
                  {/if}
                </div>
                <button
                  type="button"
                  class="mlw-expand-transcript m-pressable"
                  data-action="expand-transcript"
                  onclick={() => {
                    androidBridge.haptic('selection');
                    portraitTranscriptExpanded = true;
                  }}
                >
                  <Icon name="columns" size={15} />
                  完整转写
                </button>
              </div>
            </div>
          </div>
        {/if}
      {:else}
        <div class="mlw-main" data-region="transcript">
          {@render timeline()}
        </div>
      {/if}
    </div>

    {#if !isLandscape || !materialOpen}
      <footer class="mlw-recorder-dock">
        <MobileClassRecorderBar
          {status}
          elapsedMs={elapsed}
          bind:channel
          {anchorCounts}
          busy={captureBusy}
          onTogglePause={togglePause}
          onCapturePhoto={handleCapturePhoto}
          onAnchor={handleRecorderAnchor}
          onChannelChange={handleChannelChange}
          onEndClass={handleEndClass}
        />
      </footer>
    {/if}

    {#if showLookupPopover && lookupAnchor}
      <MobileWordLookupPopover
        anchor={lookupAnchor}
        word={lookupWord}
        phonetic={lookupInfo?.phonetic}
        definition={lookupPending
          ? '正在查词…'
          : lookupInfo?.definition ?? (resolveLookup ? '离线词典未命中该词' : '当前环境暂未接入离线词典')}
        context={lookupContext}
        saved={lookupSaved}
        onSpeak={handleLookupSpeak}
        onToggleSave={handleLookupToggleSave}
        onAskIce={(ctx: IceWordQuestionContext) =>
          openIceWithContext({ label: ctx.label, prompt: ctx.prompt })}
        onClose={closeLookupPopover}
      />
    {/if}
  {/if}
</section>

<style>
  .mlw-stream {
    display: flex;
    flex: none;
    gap: 8px;
    padding: 0;
    border: 0;
  }

  .mlw-stream button {
    flex: 1;
    min-height: 40px;
    padding: 0 8px;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 500;
    border: 0;
    border-radius: var(--m-radius-pill);
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease;
  }

  .mlw-stream button[aria-pressed='true'] {
    background: var(--m-surface);
    color: var(--m-primary);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(19, 57, 106, 0.06);
  }

  .mlw-tip {
    margin: 0;
    padding: 16px;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.6;
  }

  .mlw-split > * {
    min-width: 0;
  }

  .mlw {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 100dvh;
    background-color: var(--m-bg);
    background-image: var(--m-bg-top-glow);
    color: var(--m-ink);
  }

  .mlw-header {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 56px;
    padding: calc(8px + var(--m-safe-top)) var(--m-margin) 8px;
    border-bottom: 1px solid var(--m-air-border);
    background: transparent;
  }

  .mlw-header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .mlw-back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil);
    color: var(--m-primary);
    cursor: pointer;
    box-shadow: none;
  }

  .mlw-title-wrap {
    min-width: 0;
  }

  .mlw-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .mlw-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mlw-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mlw-live-pill[data-status='recording'] {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .mlw-live-pill[data-status='paused'] {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mlw-live-pill[data-status='ended'] {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .mlw-live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: mlw-pulse 1.3s ease-in-out infinite;
  }

  .mlw-subtitle {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mlw-header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .mlw-head-btn,
  .mlw-material-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-veil);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    box-shadow: none;
    transition:
      background-color 180ms ease,
      border-color 180ms ease,
      color 180ms ease;
  }

  .mlw-material-toggle.is-on {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .mlw-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .mlw-main {
    flex: 1;
    min-height: 0;
    width: 100%;
    max-width: 820px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
  }

  .mlw-main .mlw-stream {
    margin: 8px 16px 0;
    padding: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
  }

  .mlw-main .mlw-stream button[aria-pressed='true'] {
    background: var(--m-surface);
  }

  .mlw-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(304px, 30vw, 340px);
    gap: 12px;
    padding: 12px var(--m-margin) calc(12px + var(--m-safe-bottom));
  }

  .mlw-material-pane {
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 0;
    border-radius: 20px;
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
    box-shadow: var(--m-air-shadow);
  }

  .mlw-material-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 16px;
  }

  .mlw-material-heading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .mlw-material-heading-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .mlw-material-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 0 16px 16px;
    padding: 16px;
    border-radius: 16px;
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.55;
    text-align: center;
  }

  .mlw-empty-illus {
    width: 116px;
    height: auto;
  }

  .mlw-material-tabs {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
    margin: 8px 16px 0;
    padding: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .mlw-material-tabs::-webkit-scrollbar {
    display: none;
  }

  .mlw-material-tab {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid transparent;
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
    max-width: 240px;
  }

  .mlw-material-tab span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mlw-material-tab.is-active {
    background: var(--m-surface);
    border-color: var(--m-air-border);
    color: var(--m-primary);
    font-weight: 600;
  }

  .mlw-material-view {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .mlw-material-view-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    flex-shrink: 0;
    padding: 8px 16px;
  }

  .mlw-material-title {
    margin: 0;
    min-width: 0;
    flex: 0 1 auto;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mlw-material-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 500;
    line-height: 1.7;
  }

  .mlw-material-chip.is-cached {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .mlw-material-chip.is-cloud {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .mlw-material-image {
    flex: 1;
    min-height: 0;
    width: 100%;
    padding: 0 16px 16px;
    object-fit: contain;
    border-radius: 12px;
    background: var(--m-surface);
  }

  .mlw-material-preview {
    flex: 1;
    min-height: 160px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 16px 16px;
    padding: 16px;
    border-radius: 16px;
    background: var(--m-surface-soft);
    border: 1px solid var(--m-air-border);
  }

  .mlw-material-page {
    width: 100%;
    max-width: var(--m-measure-form);
    min-height: 180px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 24px;
    border-radius: 16px;
    background: var(--m-surface);
    border: 1px solid var(--m-air-border);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    text-align: center;
  }

  .mlw-material-page-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 52px;
    border-radius: 16px;
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .mlw-material-page strong {
    color: var(--m-ink);
    font-size: var(--m-type-body);
  }

  .mlw-material-page-tag {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-primary);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .mlw-material-open {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: none;
    background: var(--m-sky-hero);
    color: #ffffff;
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    box-shadow: none;
  }

  .mlw-side-pane {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: hidden;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }

  .mlw-side-recorder {
    flex: none;
  }

  .mlw-side-pane :global(.mlt-wrap) {
    flex: 1;
    min-height: 0;
  }

  .mlw-rail-top {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlw-side-pane .mlw-stream {
    padding: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
  }

  .mlw-rail-tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mlw-rail-tool {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--m-air-border);
    border-radius: var(--m-radius-pill);
    background: var(--m-veil);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .mlw-rail-tool.is-active {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .mlw-note {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    flex: none;
  }

  .mlw-note-tags {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mlw-note-tag {
    min-height: 28px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .mlw-note-tag[aria-pressed='true'] {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
    font-weight: 600;
  }

  .mlw-note-tag[data-note-tag='confused'][aria-pressed='true'] {
    background: var(--m-danger-wash);
    border-color: transparent;
    color: var(--m-danger);
  }

  .mlw-note-tag[data-note-tag='important'][aria-pressed='true'] {
    background: var(--m-warning-wash);
    border-color: transparent;
    color: var(--m-warning);
  }

  .mlw-note-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mlw-note-row input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid transparent;
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
  }

  .mlw-note-row input::placeholder {
    color: var(--m-ink-3);
  }

  .mlw-note-row input:focus-visible {
    outline: none;
    border-color: var(--m-accent-soft);
  }

  .mlw-note-row button {
    flex-shrink: 0;
    min-height: 40px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: none;
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlw-note-row button:disabled {
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    cursor: default;
  }

  .mlw-lookup {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlw-lookup-form {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mlw-lookup-form input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
  }

  .mlw-lookup-form input::placeholder {
    color: var(--m-ink-3);
  }

  .mlw-lookup-form input::-webkit-search-cancel-button {
    display: none;
  }

  .mlw-lookup-form input:focus-visible {
    outline: none;
    border-color: var(--m-accent-soft);
  }

  .mlw-lookup-form button {
    flex-shrink: 0;
    min-height: 40px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlw-lookup-form button:disabled {
    border-color: transparent;
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    cursor: default;
  }

  .mlw-lookup-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
  }

  .mlw-lookup-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mlw-lookup-title {
    min-width: 0;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
  }

  .mlw-lookup-title strong {
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .mlw-lookup-phonetic {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .mlw-lookup-speak {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .mlw-lookup-context {
    margin: 0;
    padding-left: 8px;
    border-left: 2px solid var(--m-accent-soft);
    color: var(--m-ink-2);
    font-family: var(--m-font-serif);
    font-size: var(--m-type-meta);
    line-height: 1.55;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }

  .mlw-lookup-def {
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-body);
    line-height: 1.6;
    max-height: 140px;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }

  .mlw-lookup-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 8px;
  }

  .mlw-lookup-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlw-lookup-action.is-saved {
    border-color: transparent;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .mlw-lookup-action.is-ice {
    border-color: var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .mlw-lookup-hint {
    margin: 0;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.65;
  }

  .mlw-ice-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 8px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
  }

  .mlw-ice-panel.is-hidden,
  .mlw-ice-panel[hidden] {
    display: none;
  }

  .mlw-ice-panel :global(.ice-chat-list) {
    max-height: none;
  }

  .mlw-portrait {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px var(--m-margin) 0;
  }

  .mlw-portrait .mlw-material-pane {
    flex: 1;
  }

  .mlw-portrait.is-expanded .mlw-material-pane {
    flex: 0 0 52%;
    min-height: 120px;
  }

  .mlw-portrait-subtitle {
    flex-shrink: 0;
  }

  .mlw-subtitle-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 16px;
    background: var(--m-veil-strong);
    border: 1px solid var(--m-air-border);
    box-shadow: none;
  }

  .mlw-subtitle-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: var(--m-accent-wash);
    color: var(--m-accent);
    flex-shrink: 0;
  }

  .mlw-subtitle-latest {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .mlw-subtitle-time {
    flex-shrink: 0;
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .mlw-subtitle-text {
    flex: 1;
    min-width: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mlw-expand-transcript,
  .mlw-collapse-transcript {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 40px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .mlw-portrait-expanded {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mlw-collapse-transcript {
    align-self: center;
    background: var(--m-surface);
  }

  .mlw-recorder-dock {
    flex-shrink: 0;
  }

  .mlw-ended {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 16px var(--m-margin) calc(24px + var(--m-safe-bottom));
    overflow-y: auto;
  }

  .mlw-ended.is-transcript {
    padding: 0;
    overflow: hidden;
  }

  .mlw-ended-scroll {
    width: 100%;
  }

  .mlw-ended-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 8px var(--m-margin) 0;
  }

  .mlw-ended-back {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  @media (prefers-reduced-motion: reduce) {
    .mlw-live-dot {
      animation: none;
    }
  }

  @keyframes mlw-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.4;
      transform: scale(0.78);
    }
  }
</style>
