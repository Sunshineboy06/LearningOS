// The ONLY module the UI may import from the core layer.
// Signatures here are the contract; implementations live in the files re-exported below.
// The initial implementations are coordinator-written stubs (in-memory store, tiny fixture
// dictionary) so the UI can be built immediately; Codex replaces their insides without
// changing a single exported signature.

export * from './types';

// Articles: the library ("书架").
export {
  listArticles, // () => Promise<ArticleSummary[]>          newest first
  getArticle, // (id) => Promise<Article | undefined>
  createArticle, // (a: NewArticle) => Promise<Article>
  updateProgress, // (id, progress 0..1) => Promise<void>
  deleteArticle, // (id) => Promise<void>
  ensureSampleArticle, // () => Promise<void>             seeds the sample on first run
  onArticlesChanged // (cb) => unsubscribe
} from './articles';

// Importing.
export {
  importText, // (text, title?) => Promise<Article>
  importHtml, // (html, url?) => Promise<Article>        Readability extraction
  importFile, // (file: File) => Promise<Article>       .pdf .txt .md .html .htm
  listenForBookmarklet, // (onArticle, onError?) => unsubscribe
  bookmarkletSource, // (appUrl) => string                 the javascript: URL to drag to the bookmarks bar
  ImportError // class ImportError extends Error { code: 'empty'|'unsupported'|'parse'|'too-large' }
} from './import';

// Dictionary.
export {
  lookup // (word) => Promise<LookupResult>
} from './dict';

// Word book ("词本").
export {
  saveWord, // (entry: DictEntry, ctx: Omit<WordContext,'addedAt'>) => Promise<SavedWord>  idempotent; adds context
  unsaveWord, // (word) => Promise<void>
  getSavedWord, // (word) => Promise<SavedWord | undefined>
  listSavedWords, // () => Promise<SavedWord[]>               newest first
  savedForms, // () => Promise<Set<string>>              every surface form of every saved word, lower case
  onWordsChanged // (cb) => unsubscribe
} from './words';

// Review ("复习").
export {
  dueWords, // (now?) => Promise<SavedWord[]>
  dueCount, // (now?) => Promise<number>
  reviewWord, // (word, rating: Rating, now?) => Promise<SavedWord>
  previewIntervals // (word: SavedWord, now?) => Record<Rating, string>   e.g. {1:'1 分钟',3:'2 天'}
} from './review';

// Reading aloud (browser speechSynthesis).
export {
  ttsSupported, // () => boolean
  listVoices, // () => Promise<VoiceInfo[]>             English voices, natural first
  getVoiceId, // () => string | null
  setVoiceId, // (id | null) => void
  speakWord, // (word) => void
  readAloud // (blocks: Block[], startIndex, cb: ReadAloudCallbacks, rate?) => ReadAloudController
} from './tts';

// AI (user's own OpenAI-compatible key, called directly from the browser).
export { FREE_AI } from './ai-hosts'; // free signup option shown under the AI settings
export {
  AI_PRESETS, // AiPreset[]
  getAiSettings, // () => AiSettings | null
  setAiSettings, // (s | null) => void
  aiConfigured, // () => boolean
  explainInContext, // (word, sentence, signal?) => Promise<ContextMeaning>   throws AiError
  testAiConnection // (s: AiSettings, signal?) => Promise<void>             throws AiError
} from './ai';

// Sentence / passage translation (M3).
export {
  translateText, // (text, context?, signal?) => Promise<TranslationResult>  AI key first, then browser translator; throws AiError('no-key') if neither
  translationEngines // () => Promise<TranslationEngines>                   which engines are usable right now
} from './translate';

// Home stats (M2): the reader reports words read; the home page shows goal, streak, week totals.
export {
  getHomeStats, // (now?) => Promise<HomeStats>
  logReading, // (articleId, wordsRead, now?) => Promise<void>   call with newly read words only
  getDailyGoal, // () => number                                  default 1000
  setDailyGoal, // (words) => void
  onStatsChanged // (cb) => unsubscribe                           also refresh on onWordsChanged
} from './stats';

// Account & sync (S2). All failures throw AccountError with a Chinese message.
export {
  accountAvailable, // () => Promise<boolean>                    is the account service reachable from this page
  getCurrentUser, // () => Promise<AccountUser | null>
  register, // (username, password, agreePrivacy) => Promise<AccountUser>   logs in; then syncs
  login, // (username, password) => Promise<AccountUser>              then syncs (first login uploads local data)
  logout, // ({ keepLocalData }) => Promise<void>
  changePassword, // (oldPassword, newPassword) => Promise<void>
  deleteAccount, // (password) => Promise<void>                       deletes server data; local data stays
  syncNow, // () => Promise<SyncStatus>                              never throws; result is in the status
  getSyncStatus, // () => SyncStatus
  onSyncStatus, // (cb: (s: SyncStatus) => void) => unsubscribe
  onAccountChanged // (cb: (u: AccountUser | null) => void) => unsubscribe
} from './account';

// Exercises (D1): generated on demand per article. Implementation must stay lazy-loaded
// (dynamic import inside these functions) so the entry bundle does not grow.
// AI failures throw AiError; missing source / short article throw ExerciseError.
export {
  exerciseAvailability, // (articleId) => Promise<ExerciseAvailability>
  generateExercises, // (articleId, opts?: ExerciseOptions, signal?) => Promise<ExerciseSet>   also stored locally
  listExerciseSets, // (articleId) => Promise<ExerciseSet[]>                                newest first
  deleteExerciseSet, // (setId) => Promise<void>
  checkAnswer, // (setId, exerciseId, answer: ExerciseAnswer, signal?) => Promise<ExerciseResult>  stores the attempt
  listResults, // (setId) => Promise<ExerciseResult[]>                                       latest per exercise
  onExercisesChanged // (cb) => unsubscribe
} from './exercises';

// Vocabulary profile & today plan (H1). Local only. Implementation must stay lazy-loaded, and so
// must the word list file it reads (public/dict/lemmas.json).
export {
  getVocabLevel, // () => VocabLevel | null
  setVocabLevel, // (level: VocabLevel) => void
  getVocabProfile, // () => Promise<VocabProfile>
  wordStatus, // (word) => Promise<WordStatus>                  any surface form; resolves to the headword
  setWordKnown, // (word, known: boolean) => Promise<void>       the word card's 「我认识」 / 「取消认识」
  noteLookup, // (word, articleId) => Promise<void>             reader: the user opened the word card
  markArticleRead, // (articleId) => Promise<void>              reader: progress reached 0.9; once per article
  articleDifficulty, // (articleId) => Promise<ArticleDifficulty | null>   null if the word list is unavailable
  getTodayPlan, // (now?) => Promise<TodayPlan>
  onVocabChanged // (cb) => unsubscribe                           also refresh on onWordsChanged / onStatsChanged
} from './vocab';

// Text helpers for the reader DOM.
export {
  wordAtPoint, // (x, y, root: HTMLElement) => WordHit | null
  sentenceAt, // (text, index) => string
  countWords, // (text) => number
  findFormRanges // (root: HTMLElement, forms: Set<string>) => Range[]  for saved-word underlines
} from './text';
