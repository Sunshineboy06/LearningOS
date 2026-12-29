<script module lang="ts">
  import {
    getSavedWord,
    logReading,
    markArticleRead,
    saveWord,
    unsaveWord,
    updateProgress
  } from '../../../lib';
  import type { DictEntry, DictLearnerExtension, LookupResult } from '../../../lib';

  export const MOBILE_DICT_PACK_DIR = './dict-pack/';
  export const MOBILE_DICT_BASE_FILE = 'base.tsv.gz';
  export const MOBILE_DICT_EXT_FILE = 'ext.json.gz';
  export const MOBILE_DICT_IDB_NAME = 'lo-mobile-dict-pack';
  export const MOBILE_DICT_IDB_STORE = 'packs';
  export const MOBILE_DICT_IDB_VERSION = 1;

  export interface ParsedDictPack {
    formatVersion: string;
    tags: string[];
    pos: string[];
    entries: Map<string, DictEntry>;
    folded: Map<string, string>;
    originalCase: Map<string, string>;
    entryCount: number;
  }

  export interface ParsedDictExtPack {
    version: string;
    entries: Map<string, DictLearnerExtension>;
    lowerIndex: Map<string, string>;
    entryCount: number;
  }

  export interface MobileDictLookupResult extends LookupResult {
    entry: DictEntry | null;
    ext: DictLearnerExtension | null;
    source: 'dict-pack' | 'miss';
  }

  export interface MobileLookupInfo {
    word: string;
    phonetic?: string;
    definition: string;
    entry: DictEntry | null;
    ext: DictLearnerExtension | null;
    via?: LookupResult['via'];
    source: 'dict-pack' | 'miss';
  }

  export interface MobileDictPackOptions {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    indexedDB?: IDBFactory | null;
    dbName?: string;
    cache?: boolean;
  }

  export interface MobileDictPackStats {
    loaded: boolean;
    baseEntries: number;
    extEntries: number;
    fromCache: boolean;
    baseUrl: string;
  }

  export interface MobileDictPack {
    readonly baseUrl: string;
    loadBase(): Promise<ParsedDictPack>;
    loadExt(): Promise<ParsedDictExtPack>;
    preload(): Promise<void>;
    lookup(word: string): Promise<MobileDictLookupResult>;
    lookupReaderInfo(word: string): Promise<MobileLookupInfo>;
    stats(): MobileDictPackStats;
    clearMemory(): void;
    clearCache(): Promise<void>;
  }

  const HEADWORD = /^[A-Za-z][A-Za-z'-]*$/;
  const INFLECTION_LABEL = '(?:名词复数|复数|第三人称单数|三单|过去式|过去分词|现在分词|比较级|最高级)';
  const INFLECTION_GLOSS = new RegExp(
    String.raw`^([a-z][a-z'-]*)\s*(?:的\s*)?${INFLECTION_LABEL}(?:\s*(?:和|及|或|、)\s*${INFLECTION_LABEL})*(?:形式)?[。.]?$`,
    'i'
  );

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function normalizeQuery(word: string): string {
    return word
      .trim()
      .replace(/[‘’]/g, "'")
      .replace(/[‐‑]/g, '-')
      .replace(/^['-]+|['-]+$/g, '');
  }

  function decodeSenses(raw: string, posList: string[]): DictEntry['senses'] {
    if (!raw) return [];
    const senses: DictEntry['senses'] = [];
    for (const group of raw.split('\x1e')) {
      if (!group) continue;
      const sep = group.indexOf('\x1f');
      if (sep >= 0) {
        const posRaw = group.slice(0, sep);
        const meaning = group.slice(sep + 1);
        const index = Number(posRaw);
        const pos = Number.isInteger(index) && index >= 0 && index < posList.length
          ? posList[index]
          : posRaw;
        senses.push({ pos: pos || '', meaning });
      } else {
        senses.push({ pos: '', meaning: group });
      }
    }
    return senses;
  }

  /** 解析 `dict-pack/base.tsv.gz` 流式解压后的 TSV 文本（格式与 scripts/prepare-android-assets.mjs 一致）。 */
  export function parseDictPackBase(text: string): ParsedDictPack {
    const entries = new Map<string, DictEntry>();
    const folded = new Map<string, string>();
    const originalCase = new Map<string, string>();
    let tags: string[] = [];
    let pos: string[] = [];
    let formatVersion = '';
    let section: 'header' | 'folded' | 'entries' = 'header';

    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (!line) continue;
      if (line === '#F') {
        section = 'folded';
        continue;
      }
      if (line === '#E') {
        section = 'entries';
        continue;
      }
      if (line.startsWith('#tags\t')) {
        tags = line.slice(6).split(',').filter(Boolean);
        continue;
      }
      if (line.startsWith('#pos\t')) {
        pos = line.slice(5).split(',').filter(Boolean);
        continue;
      }
      if (line.startsWith('#')) {
        if (line === '#LO-DICT-BASE-V1') formatVersion = '1';
        continue;
      }

      const cols = line.split('\t');
      if (section === 'folded') {
        if (cols.length >= 2 && cols[0] && cols[1]) folded.set(cols[0], cols[1]);
        continue;
      }
      if (section !== 'entries') continue;
      const [word, phonetic = '', maskRaw = '0', flagsRaw = '0', sensesRaw = ''] = cols;
      if (!word) continue;
      const mask = Number(maskRaw) || 0;
      const flags = Number(flagsRaw) || 0;
      const entryTags: DictEntry['tags'] = [];
      for (let bit = 0; bit < tags.length; bit += 1) {
        if ((mask & (1 << bit)) !== 0) entryTags.push(tags[bit] as DictEntry['tags'][number]);
      }
      entries.set(word, {
        word,
        phonetic: phonetic || undefined,
        senses: decodeSenses(sensesRaw, pos),
        tags: entryTags,
        collins: flags & 7,
        oxford: (flags & 8) !== 0,
        forms: [word.toLowerCase()]
      });
      const lower = word.toLowerCase();
      if (word !== lower && !originalCase.has(lower)) originalCase.set(lower, word);
    }

    for (const [form, lemma] of folded) {
      const target = entries.get(lemma)
        ?? entries.get(originalCase.get(lemma.toLowerCase()) ?? '')
        ?? entries.get(lemma.toLowerCase());
      if (!target) continue;
      const lowerForm = form.toLowerCase();
      if (!target.forms.includes(lowerForm)) target.forms.push(lowerForm);
    }

    return {
      formatVersion,
      tags,
      pos,
      entries,
      folded,
      originalCase,
      entryCount: entries.size
    };
  }

  /** 解析 `dict-pack/ext.json.gz` 解压后的 JSON（支持合并后的 `{ version, entries }` 与旧分片结构）。 */
  export function parseDictPackExt(text: string): ParsedDictExtPack {
    const entries = new Map<string, DictLearnerExtension>();
    const lowerIndex = new Map<string, string>();
    let version = '';
    try {
      const data: unknown = JSON.parse(text);
      if (!isRecord(data)) return { version, entries, lowerIndex, entryCount: 0 };
      version = typeof data.version === 'string' ? data.version : '';
      const rawEntries = isRecord(data.entries) ? data.entries : data;
      for (const [key, value] of Object.entries(rawEntries)) {
        if (!isRecord(value)) continue;
        entries.set(key, value as unknown as DictLearnerExtension);
        const lower = key.toLowerCase();
        if (!lowerIndex.has(lower)) lowerIndex.set(lower, key);
      }
    } catch {
      return { version, entries: new Map(), lowerIndex: new Map(), entryCount: 0 };
    }
    return { version, entries, lowerIndex, entryCount: entries.size };
  }

  function emptyExtPack(): ParsedDictExtPack {
    return { version: '', entries: new Map(), lowerIndex: new Map(), entryCount: 0 };
  }

  function entryForLower(pack: ParsedDictPack, lower: string): DictEntry | undefined {
    const direct = pack.entries.get(lower);
    if (direct) return direct;
    const original = pack.originalCase.get(lower);
    return original === undefined ? undefined : pack.entries.get(original);
  }

  function glossLemma(entry: DictEntry): string | undefined {
    let lemma: string | undefined;
    for (const { meaning } of entry.senses) {
      const note = meaning.match(/[（(]([^（）()]*)[）)]\s*[。.]?$/)?.[1] ?? meaning;
      const base = note.trim().match(INFLECTION_GLOSS)?.[1]?.toLowerCase();
      if (!base || (lemma && lemma !== base)) return undefined;
      lemma = base;
    }
    return lemma;
  }

  function alternateSpelling(word: string): string {
    return word.replace(/i([sz])e$/, (_, consonant: string) => (consonant === 's' ? 'ize' : 'ise'));
  }

  function ruleCandidates(word: string): Set<string> {
    const candidates = new Set<string>();
    if (word.endsWith("'s")) candidates.add(word.slice(0, -2));
    if (/(ies|ied)$/.test(word)) candidates.add(`${word.slice(0, -3)}y`);
    if (word.endsWith('s')) candidates.add(word.slice(0, -1));
    if (word.endsWith('es')) candidates.add(word.slice(0, -2));

    const ending = word.match(/(ing|ed|est|er)$/)?.[0];
    if (ending) {
      const stem = word.slice(0, -ending.length);
      candidates.add(stem);
      const undoubled = stem.replace(/([b-df-hj-np-tv-z])\1$/, '$1');
      if (undoubled !== stem) candidates.add(undoubled);
      candidates.add(`${stem}e`);
      if (stem.endsWith('i')) candidates.add(`${stem.slice(0, -1)}y`);
    }

    const alternate = alternateSpelling(word);
    if (alternate !== word) candidates.add(alternate);
    for (const candidate of [...candidates]) {
      const alternateCandidate = alternateSpelling(candidate);
      if (alternateCandidate !== candidate) candidates.add(alternateCandidate);
    }
    return candidates;
  }

  function resolveEntry(
    pack: ParsedDictPack,
    normalized: string
  ): { entry: DictEntry; via: NonNullable<LookupResult['via']> } | null {
    const lower = normalized.toLowerCase();
    const exact = pack.entries.get(normalized);
    const surface = exact ?? entryForLower(pack, lower);
    const indexed = pack.folded.get(lower);
    let headword = indexed;
    if (surface) {
      const lemma = glossLemma(surface);
      const matchesIndex = indexed?.toLowerCase() === lemma;
      headword = lemma && lemma !== lower && (matchesIndex || surface.forms.includes(lemma))
        ? (matchesIndex ? indexed : lemma)
        : undefined;
    }

    if (headword) {
      const target = entryForLower(pack, headword.toLowerCase()) ?? pack.entries.get(headword);
      if (target) return { entry: target, via: 'inflection' };
    }
    if (surface) {
      return { entry: surface, via: exact ? 'exact' : 'lowercase' };
    }
    for (const candidate of ruleCandidates(lower)) {
      if (!HEADWORD.test(candidate)) continue;
      const entry = entryForLower(pack, candidate);
      if (entry) return { entry, via: 'rule' };
    }
    return null;
  }

  function findExtension(
    pack: ParsedDictExtPack,
    headword: string,
    query: string
  ): DictLearnerExtension | null {
    const direct = pack.entries.get(headword)
      ?? pack.entries.get(query)
      ?? pack.entries.get(headword.toLowerCase())
      ?? pack.entries.get(query.toLowerCase());
    if (direct) return direct;
    const indexedKey = pack.lowerIndex.get(headword.toLowerCase())
      ?? pack.lowerIndex.get(query.toLowerCase());
    return indexedKey ? pack.entries.get(indexedKey) ?? null : null;
  }

  export function toMobileLookupInfo(result: MobileDictLookupResult): MobileLookupInfo {
    const entry = result.entry;
    const senses = entry?.senses ?? [];
    const definition = entry
      ? senses.length
        ? senses
            .map((sense) => `${sense.pos ? `${sense.pos} ` : ''}${sense.meaning}`.trim())
            .join('；')
        : '离线词典未命中该词'
      : '离线词典未命中该词';
    return {
      word: result.query ?? entry?.word ?? '',
      phonetic: entry?.phonetic ? `/${entry.phonetic}/` : undefined,
      definition,
      entry,
      ext: result.ext,
      via: result.via,
      source: result.source
    };
  }

  function readGzipText(response: Response): Promise<string> {
    const Decompress = (globalThis as typeof globalThis & {
      DecompressionStream?: typeof DecompressionStream;
    }).DecompressionStream;
    if (typeof Decompress !== 'function') {
      return Promise.reject(new Error('当前环境不支持 gzip 流式解压'));
    }
    const decodeStream = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
      const decompressor = new Decompress('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>;
      const reader = stream.pipeThrough(decompressor).getReader();
      const decoder = new TextDecoder('utf-8');
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
      return text;
    };

    const body = response.body;
    if (body && typeof body.pipeThrough === 'function') {
      return decodeStream(body);
    }
    return response.arrayBuffer().then((buffer) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(buffer));
          controller.close();
        }
      });
      return decodeStream(stream);
    });
  }

  export function createMobileDictPack(options: MobileDictPackOptions = {}): MobileDictPack {
    const documentBase = typeof document !== 'undefined' && document.baseURI
      ? document.baseURI
      : 'http://localhost/';
    const rawBase = options.baseUrl ?? MOBILE_DICT_PACK_DIR;
    const baseUrl = new URL(rawBase.endsWith('/') ? rawBase : `${rawBase}/`, documentBase).href;
    const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    const factory = options.indexedDB !== undefined
      ? options.indexedDB
      : typeof indexedDB !== 'undefined'
        ? indexedDB
        : null;
    const dbName = options.dbName ?? MOBILE_DICT_IDB_NAME;
    const cacheEnabled = options.cache !== false && factory !== null;

    let dbPromise: Promise<IDBDatabase | null> | null = null;
    let base: ParsedDictPack | null = null;
    let basePromise: Promise<ParsedDictPack> | null = null;
    let baseFromCache = false;
    let ext: ParsedDictExtPack | null = null;
    let extPromise: Promise<ParsedDictExtPack> | null = null;
    let extFromCache = false;

    function cacheKey(file: string): string {
      return `${baseUrl}${file}`;
    }

    function getCacheDb(): Promise<IDBDatabase | null> {
      if (!cacheEnabled || !factory) return Promise.resolve(null);
      if (!dbPromise) {
        dbPromise = new Promise<IDBDatabase | null>((resolve) => {
          try {
            const request = factory.open(dbName, MOBILE_DICT_IDB_VERSION);
            request.onupgradeneeded = () => {
              const db = request.result;
              if (!db.objectStoreNames.contains(MOBILE_DICT_IDB_STORE)) {
                db.createObjectStore(MOBILE_DICT_IDB_STORE, { keyPath: 'key' });
              }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
            request.onblocked = () => resolve(null);
          } catch {
            resolve(null);
          }
        });
      }
      return dbPromise;
    }

    async function readCached(file: string): Promise<string | null> {
      if (!cacheEnabled) return null;
      const db = await getCacheDb();
      if (!db) return null;
      return new Promise<string | null>((resolve) => {
        try {
          const request = db
            .transaction(MOBILE_DICT_IDB_STORE, 'readonly')
            .objectStore(MOBILE_DICT_IDB_STORE)
            .get(cacheKey(file));
          request.onsuccess = () => {
            const value = request.result as { text?: unknown } | undefined;
            resolve(typeof value?.text === 'string' ? value.text : null);
          };
          request.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    async function writeCached(file: string, text: string): Promise<void> {
      if (!cacheEnabled) return;
      const db = await getCacheDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(MOBILE_DICT_IDB_STORE, 'readwrite');
          tx.objectStore(MOBILE_DICT_IDB_STORE).put({
            key: cacheKey(file),
            text,
            savedAt: Date.now()
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    }

    async function fetchGzipText(file: string): Promise<string> {
      const response = await fetchImpl(`${baseUrl}${file}`, { cache: 'no-store' });
      if (!response || !response.ok) {
        throw new Error(`dict-pack ${file} HTTP ${response?.status ?? 0}`);
      }
      return readGzipText(response);
    }

    function loadBase(): Promise<ParsedDictPack> {
      if (base) return Promise.resolve(base);
      if (!basePromise) {
        const pending = (async () => {
          const cached = await readCached(MOBILE_DICT_BASE_FILE);
          let text: string;
          if (cached !== null) {
            text = cached;
            baseFromCache = true;
          } else {
            text = await fetchGzipText(MOBILE_DICT_BASE_FILE);
            baseFromCache = false;
            await writeCached(MOBILE_DICT_BASE_FILE, text);
          }
          const parsed = parseDictPackBase(text);
          base = parsed;
          return parsed;
        })().catch((error: unknown) => {
          if (basePromise === pending) basePromise = null;
          throw error;
        });
        basePromise = pending;
      }
      return basePromise;
    }

    function loadExt(): Promise<ParsedDictExtPack> {
      if (ext) return Promise.resolve(ext);
      if (!extPromise) {
        const pending = (async () => {
          const cached = await readCached(MOBILE_DICT_EXT_FILE);
          let text: string;
          if (cached !== null) {
            text = cached;
            extFromCache = true;
          } else {
            text = await fetchGzipText(MOBILE_DICT_EXT_FILE);
            extFromCache = false;
            await writeCached(MOBILE_DICT_EXT_FILE, text);
          }
          const parsed = parseDictPackExt(text);
          ext = parsed;
          return parsed;
        })().catch((error: unknown) => {
          if (extPromise === pending) extPromise = null;
          throw error;
        });
        extPromise = pending;
      }
      return extPromise;
    }

    async function lookup(word: string): Promise<MobileDictLookupResult> {
      const miss: MobileDictLookupResult = {
        query: word,
        entry: null,
        ext: null,
        source: 'miss'
      };
      const normalized = normalizeQuery(word);
      if (!HEADWORD.test(normalized)) return miss;

      let basePack: ParsedDictPack;
      try {
        basePack = await loadBase();
      } catch {
        return miss;
      }
      let extPack: ParsedDictExtPack;
      try {
        extPack = await loadExt();
      } catch {
        extPack = emptyExtPack();
      }

      const resolved = resolveEntry(basePack, normalized);
      if (!resolved) return miss;
      const extension = findExtension(extPack, resolved.entry.word, normalized);
      return {
        query: word,
        entry: resolved.entry,
        ext: extension,
        via: resolved.via,
        source: 'dict-pack'
      };
    }

    async function lookupReaderInfo(word: string): Promise<MobileLookupInfo> {
      return toMobileLookupInfo(await lookup(word));
    }

    async function preload(): Promise<void> {
      await loadBase();
      await loadExt().catch(() => {});
    }

    function clearMemory(): void {
      base = null;
      basePromise = null;
      baseFromCache = false;
      ext = null;
      extPromise = null;
      extFromCache = false;
    }

    async function clearCache(): Promise<void> {
      clearMemory();
      if (dbPromise) {
        const db = await dbPromise.catch(() => null);
        dbPromise = null;
        try {
          db?.close();
        } catch {
          // ignore close errors
        }
      }
      if (cacheEnabled && factory) {
        await new Promise<void>((resolve) => {
          try {
            const request = factory.deleteDatabase(dbName);
            request.onsuccess = () => resolve();
            request.onerror = () => resolve();
            request.onblocked = () => resolve();
          } catch {
            resolve();
          }
        });
      }
    }

    return {
      baseUrl,
      loadBase,
      loadExt,
      preload,
      lookup,
      lookupReaderInfo,
      stats() {
        return {
          loaded: Boolean(base),
          baseEntries: base?.entryCount ?? 0,
          extEntries: ext?.entryCount ?? 0,
          fromCache: base ? baseFromCache : false,
          baseUrl
        };
      },
      clearMemory,
      clearCache
    };
  }

  export const mobileDictPack = createMobileDictPack();

  export function lookupOfflineWord(word: string): Promise<MobileDictLookupResult> {
    return mobileDictPack.lookup(word);
  }

  export function resolveMobileWordLookup(word: string): Promise<MobileLookupInfo> {
    return mobileDictPack.lookupReaderInfo(word);
  }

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
