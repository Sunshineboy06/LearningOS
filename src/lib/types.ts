// Shared contract between the core layer (src/lib, owned by Codex) and the UI
// (src/views, src/components, owned by Antigravity). Changing anything here is a
// contract change: only the coordinator edits this file.

// ---------- articles ----------

export type BlockType = 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'quote' | 'pre';

/** One plain-text block of an article. Never HTML: the UI renders `text` as a text node. */
export interface Block {
  type: BlockType;
  text: string;
}

export type ArticleKind = 'web' | 'pdf' | 'text' | 'sample';

export interface Article {
  id: string;
  title: string;
  kind: ArticleKind;
  /** Page URL for web imports, file name for PDF/text imports. */
  source?: string;
  siteName?: string;
  byline?: string;
  blocks: Block[];
  wordCount: number;
  createdAt: number;
  updatedAt: number;
  /** Reading position, 0..1 of the article's scroll height. */
  progress: number;
}

export type ArticleSummary = Omit<Article, 'blocks'>;

export type NewArticle = Pick<Article, 'title' | 'kind' | 'blocks'> &
  Partial<Pick<Article, 'source' | 'siteName' | 'byline'>>;

// ---------- dictionary ----------

/** ECDICT exam tags. zk=中考 gk=高考 ky=考研. */
export type ExamTag = 'zk' | 'gk' | 'cet4' | 'cet6' | 'ky' | 'toefl' | 'ielts' | 'gre';

export interface Sense {
  /** Part of speech as written in the dictionary, e.g. "v.", "n.", "adj."; "" when absent. */
  pos: string;
  /** Chinese meaning(s) for that part of speech, e.g. "放弃；抛弃". */
  meaning: string;
}

export interface DictEntry {
  /** Headword as stored in the dictionary (usually lower case). */
  word: string;
  /** IPA without surrounding slashes, e.g. "əˈbændən". */
  phonetic?: string;
  senses: Sense[];
  tags: ExamTag[];
  /** Collins star rating 0..5. */
  collins: number;
  /** In the Oxford 3000 list. */
  oxford: boolean;
  /** Every surface form, lower case, including the headword itself (abandon, abandons, abandoned, ...). */
  forms: string[];
}

export interface LookupResult {
  /** The text the user clicked, unchanged. */
  query: string;
  entry: DictEntry | null;
  /** How the entry was found. "inflection" = ECDICT exchange data, "rule" = suffix-stripping fallback. */
  via?: 'exact' | 'lowercase' | 'inflection' | 'rule';
}

// ---------- word book & review ----------

export interface WordContext {
  articleId: string;
  articleTitle: string;
  /** The sentence the word was saved from. */
  sentence: string;
  addedAt: number;
}

/** Serializable spaced-repetition state (mirrors a ts-fsrs Card, dates as epoch ms). */
export interface SrsState {
  due: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning */
  state: 0 | 1 | 2 | 3;
  lastReview?: number;
}

export interface SavedWord {
  /** Primary key: the dictionary headword, lower case. */
  word: string;
  entry: DictEntry;
  /** Newest first. */
  contexts: WordContext[];
  savedAt: number;
  srs: SrsState;
}

/** 1 重来 (Again), 2 困难 (Hard), 3 良好 (Good), 4 简单 (Easy) */
export type Rating = 1 | 2 | 3 | 4;

// ---------- reading aloud ----------

export interface VoiceInfo {
  id: string; // SpeechSynthesisVoice.voiceURI
  name: string;
  lang: string;
  /** Neural/"Natural" voice, preferred by default. */
  natural: boolean;
}

export interface ReadAloudController {
  pause(): void;
  resume(): void;
  stop(): void;
  readonly playing: boolean;
}

export interface ReadAloudCallbacks {
  /** Called when reading moves to block `index`. */
  onBlock?(index: number): void;
  /** Character range inside the current block, when the voice reports word boundaries. */
  onWord?(blockIndex: number, start: number, end: number): void;
  onEnd?(): void;
  onError?(message: string): void;
}

// ---------- AI ----------

export interface AiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
}

export interface ContextMeaning {
  /** Chinese meaning of the word in this sentence, one short phrase. */
  meaning: string;
  pos?: string;
  /** Optional one-line usage note. */
  note?: string;
}

/** Translation of a selected sentence or passage (M3). */
export interface TranslationResult {
  /** Simplified Chinese translation. */
  text: string;
  /** 'ai' = the user's AI key; 'browser' = the browser's built-in on-device translator. */
  engine: 'ai' | 'browser';
  /** AI only: up to 3 short notes on hard phrases, e.g. "desirable difficulty：合意困难（心理学术语）". */
  notes?: string[];
  /** Served from the local cache, no tokens spent. */
  cached?: boolean;
}

export interface TranslationEngines {
  ai: boolean;
  browser: boolean;
}

export type AiErrorCode ='no-key' | 'network' | 'cors' | 'http' | 'parse' | 'aborted';

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
    public status?: number
  ) {
    super(message);
    this.name = 'AiError';
  }
}

// ---------- home stats (M2) ----------

export interface HomeStats {
  /** Words read today (reported by the reader through logReading). */
  todayWordsRead: number;
  /** Daily goal in words; default 1000. */
  dailyGoal: number;
  /** Consecutive days, ending today or yesterday, with any reading. */
  streakDays: number;
  /** Words read per day for the last 14 days, oldest first, today last. */
  last14Days: number[];
  /** Words read since Monday 00:00 local time, and in the previous Monday-to-Sunday week. */
  weekWordsRead: number;
  lastWeekWordsRead: number;
  dueCount: number;
  savedCount: number;
  /** Words saved since Monday 00:00 local time, and how many of them carry each exam tag. */
  weekNewWords: number;
  weekNewByTag: Partial<Record<ExamTag, number>>;
}

// ---------- account & sync (S2; see docs/design/accounts-sync.md) ----------

export interface AccountUser {
  username: string;
  createdAt: number;
  /** Logged in with a temporary password from the admin: must change it before anything else. */
  mustChangePassword?: boolean;
}

/**
 * 'idle' = up to date or nothing to do; 'syncing' = request in flight; 'error' = last attempt failed
 * (see `error`); 'offline' = no network; 'signed-out' = not logged in (local-only use).
 */
export type SyncPhase = 'idle' | 'syncing' | 'error' | 'offline' | 'signed-out';

export interface SyncStatus {
  phase: SyncPhase;
  /** Epoch ms of the last successful sync. */
  lastSyncedAt?: number;
  /** Local changes not yet uploaded. */
  pending: number;
  /** Chinese message for phase 'error'. */
  error?: string;
}

export type AccountErrorCode =
  | 'unavailable' // no account service here (e.g. local-only use without the server)
  | 'network'
  | 'invalid' // bad input: username rules, password length, privacy not agreed, wrong old password
  | 'credentials' // wrong username or password
  | 'taken' // username already registered
  | 'registration-closed'
  | 'unauthorized' // session expired / not logged in
  | 'password-change-required'
  | 'rate-limited'
  | 'server';

export class AccountError extends Error {
  constructor(
    public code: AccountErrorCode,
    message: string,
    public status?: number
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

// ---------- text helpers ----------

/** A word located in the rendered article DOM. */
export interface WordHit {
  node: Text;
  start: number;
  end: number;
  word: string;
}
