<script module lang="ts">
  import {
    getSavedWord,
    logReading,
    markArticleRead,
    saveWord,
    unsaveWord,
    updateProgress
  } from '../../../lib';
  import type { DictEntry } from '../../../lib';

  export {
    MOBILE_DICT_PACK_DIR,
    MOBILE_DICT_BASE_FILE,
    MOBILE_DICT_EXT_FILE,
    MOBILE_DICT_IDB_NAME,
    MOBILE_DICT_IDB_STORE,
    MOBILE_DICT_IDB_VERSION,
    parseDictPackBase,
    parseDictPackExt,
    toMobileLookupInfo,
    createMobileDictPack,
    lookupOfflineWord,
    resolveMobileWordLookup,
    mobileDictPack
  } from './mobileDictPack';
  export type {
    ParsedDictPack,
    ParsedDictExtPack,
    MobileDictLookupResult,
    MobileLookupInfo,
    MobileDictPackOptions,
    MobileDictPackStats,
    MobileDictPack
  } from './mobileDictPack';
  export interface MobileLookupSaveContext {
    articleId?: string;
    articleTitle?: string;
    sentence?: string;
  }

  export async function isLookupWordSaved(word: string): Promise<boolean> {
    const key = word.trim().toLowerCase();
    if (!key) return false;
    try {
      return Boolean(await getSavedWord(key));
    } catch {
      return false;
    }
  }

  export async function toggleLookupWordSaved(
    entry: DictEntry,
    context: MobileLookupSaveContext,
    next: boolean
  ): Promise<boolean> {
    const key = entry.word.toLowerCase();
    if (!next) {
      await unsaveWord(key);
      return false;
    }
    await saveWord(entry, {
      articleId: context.articleId ?? '',
      articleTitle: context.articleTitle ?? '',
      sentence: context.sentence ?? ''
    });
    return true;
  }

  export interface MobileReadingCheckinInput {
    articleId: string;
    wordsRead?: number;
    progress?: number;
    now?: number;
  }

  export interface MobileReadingCheckinResult {
    loggedWords: number;
    progress: number | null;
    markedRead: boolean;
  }

  export async function recordMobileReadingCheckin(
    input: MobileReadingCheckinInput
  ): Promise<MobileReadingCheckinResult> {
    const articleId = input.articleId.trim();
    const wordsRead = typeof input.wordsRead === 'number' && Number.isFinite(input.wordsRead)
      ? Math.max(0, Math.round(input.wordsRead))
      : 0;
    if (articleId && wordsRead > 0) {
      await logReading(articleId, wordsRead, input.now ?? Date.now());
    }
    let progress: number | null = null;
    let markedRead = false;
    if (typeof input.progress === 'number' && Number.isFinite(input.progress)) {
      progress = Math.min(1, Math.max(0, input.progress));
      if (articleId) {
        await updateProgress(articleId, progress);
        if (progress >= 0.9) {
          await markArticleRead(articleId);
          markedRead = true;
        }
      }
    }
    return { loggedWords: wordsRead, progress, markedRead };
  }
</script>

<script lang="ts">
  import { androidBridge } from '../../bridge';
  import type { AnchorRect, ViewportInsets } from '../../theme/motion';
  import { lookupOfflineWord, toMobileLookupInfo } from './mobileDictPack';
  import type { MobileLookupInfo } from './mobileDictPack';
  import MobileWordLookupPopover, {
    type IceWordQuestionContext
  } from './MobileWordLookupPopover.svelte';

  interface Props {
    anchor: AnchorRect;
    word: string;
    definition?: string;
    phonetic?: string;
    context?: string;
    articleId?: string;
    articleTitle?: string;
    saved?: boolean;
    safeTop?: number;
    safeBottom?: number;
    viewport?: ViewportInsets;
    floatingSize?: { width: number; height: number };
    onSpeak?: () => void;
    onToggleSave?: (next: boolean) => void;
    onAskIce?: (ctx: IceWordQuestionContext) => void;
    onClose?: () => void;
  }

  let {
    anchor,
    word,
    definition = '',
    phonetic = '',
    context = '',
    articleId = '',
    articleTitle = '',
    saved = $bindable(false),
    safeTop = 0,
    safeBottom = 0,
    viewport,
    floatingSize,
    onSpeak,
    onToggleSave,
    onAskIce,
    onClose
  }: Props = $props();

  let resolved = $state<MobileLookupInfo | null>(null);
  let resolvedEntry = $state.raw<DictEntry | null>(null);
  let pending = $state(false);
  let lookupToken = 0;

  $effect(() => {
    const currentWord = word;
    const hasOverride = Boolean(definition);
    const token = ++lookupToken;
    if (!currentWord || hasOverride) {
      pending = false;
      resolved = null;
      resolvedEntry = null;
      return;
    }
    pending = true;
    void lookupOfflineWord(currentWord)
      .then((result) => {
        if (token !== lookupToken) return;
        pending = false;
        resolvedEntry = result.entry;
        resolved = toMobileLookupInfo(result);
        return isLookupWordSaved(currentWord).then((isSaved) => {
          if (token === lookupToken) saved = isSaved;
        });
      })
      .catch(() => {
        if (token !== lookupToken) return;
        pending = false;
        resolved = null;
        resolvedEntry = null;
      });
  });

  const effectiveWord = $derived(resolved?.word ?? word);
  const effectivePhonetic = $derived(phonetic || resolved?.phonetic || '');
  const effectiveDefinition = $derived(
    definition || (pending ? '正在查词…' : resolved?.definition ?? '离线词典未命中该词')
  );

  function handleSpeak() {
    if (onSpeak) {
      onSpeak();
      return;
    }
    if (!effectiveWord) return;
    void androidBridge.speakEnglish(effectiveWord, { voiceId: 'ljspeech' }).catch(() => {});
  }

  function handleToggleSave(next: boolean) {
    saved = next;
    if (onToggleSave) {
      onToggleSave(next);
      return;
    }
    const entry = resolvedEntry;
    if (!entry) return;
    void toggleLookupWordSaved(
      entry,
      { articleId, articleTitle, sentence: context },
      next
    )
      .then((persisted) => {
        saved = persisted;
      })
      .catch(() => {
        saved = !next;
      });
  }

  function handleAskIce(ctx: IceWordQuestionContext) {
    onAskIce?.(ctx);
  }

  function handleClose() {
    onClose?.();
  }
</script>

<MobileWordLookupPopover
  {anchor}
  word={effectiveWord}
  phonetic={effectivePhonetic}
  definition={effectiveDefinition}
  {context}
  bind:saved
  {safeTop}
  {safeBottom}
  {viewport}
  {floatingSize}
  onSpeak={handleSpeak}
  onToggleSave={handleToggleSave}
  onAskIce={handleAskIce}
  onClose={handleClose}
/>
