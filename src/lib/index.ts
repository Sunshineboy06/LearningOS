// The ONLY module the UI may import from the core layer.
// Signatures here are the contract; implementations live in the files re-exported below.
// The initial implementations are coordinator-written stubs (in-memory store, tiny fixture
// dictionary) so the UI can be built immediately; Codex replaces their insides without
// changing a single exported signature.

import type {
  AgentHostCapabilities,
  Article,
  ConvertOutput,
  ConvertTarget,
  DictContextMatch,
  DictEntry,
  DictLearnerExtension,
  DictLearnerExtMeta,
  EnglishCoachActionResult,
  EnglishCoachAsyncIdentity,
  EnglishCoachConfirmActionOptions,
  EnglishCoachDraft,
  EnglishCoachDraftGradeOptions,
  EnglishCoachDraftGradeResult,
  EnglishCoachDraftOptions,
  EnglishCoachDraftQuery,
  EnglishCoachEvidenceProfile,
  EnglishCoachHomeState,
  EnglishCoachMaterial,
  EnglishCoachMode,
  EnglishCoachPreferences,
  EnglishCoachPronunciationAnalysis,
  EnglishCoachQuizActionOptions,
  EnglishCoachQuizGradeResult,
  EnglishCoachQuizHintResult,
  EnglishCoachQuizOptions,
  EnglishCoachQuizState,
  EnglishCoachSession,
  EnglishCoachSessionDetail,
  EnglishCoachTaskConfigPatch,
  EnglishCoachTurnContext,
  EnglishCoachTurnResult,
  ImageOcrOptions,
  ImageOcrResult,
  NewEnglishCoachMaterialInput,
  PronunciationProgress,
  PronunciationResult,
  Rating,
  RecordEnglishCoachPlaybackRangeInput,
  RecordPronunciationInput,
  RichLookupOptions,
  RichLookupResult,
  SavedWord,
  SwitchEnglishCoachModeOptions,
  VocabBookStatus,
  VocabBookToday,
  VocabGoal,
  VocabGoalState
} from './types';
import type { ConvertedDocument, ImportConvertedOptions } from './convert';
import { setDictionaryProvider } from './dict';
import type { DictionaryProvider } from './dict/provider';

export * from './types';
export { attachArticleOriginal } from './articles';
export { nextPracticePrompt, generatePracticePrompt, savePassageToShelf } from './english';
export { getVocabPlan, setVocabPlan, getVocabToday, markNewWordLearned } from './vocab';
// Vocabulary books (word-book system): goals, my books, active book and global memorized state.
// Kept behind dynamic import so the catalogue and word-list loaders stay out of the entry chunk.
export async function getVocabGoalState(): Promise<VocabGoalState> {
  return (await import('./vocab-books')).getVocabGoalState();
}
export async function chooseVocabGoals(goals: VocabGoal[]): Promise<void> {
  return (await import('./vocab-books')).chooseVocabGoals(goals);
}
export async function listVocabBooks(): Promise<VocabBookStatus[]> {
  return (await import('./vocab-books')).listVocabBooks();
}
export async function listMyVocabBooks(): Promise<VocabBookStatus[]> {
  return (await import('./vocab-books')).listMyVocabBooks();
}
export async function addVocabBook(bookId: string): Promise<void> {
  return (await import('./vocab-books')).addVocabBook(bookId);
}
export async function removeVocabBook(bookId: string): Promise<void> {
  return (await import('./vocab-books')).removeVocabBook(bookId);
}
export async function setActiveVocabBook(bookId: string): Promise<void> {
  return (await import('./vocab-books')).setActiveVocabBook(bookId);
}
export async function setVocabDailyNew(count: number): Promise<void> {
  return (await import('./vocab-books')).setVocabDailyNew(count);
}
export async function getVocabBookToday(): Promise<VocabBookToday> {
  return (await import('./vocab-books')).getVocabBookToday();
}
export async function learnVocabBookWord(word: string, rating: Rating): Promise<SavedWord> {
  return (await import('./vocab-books')).learnVocabBookWord(word, rating);
}
export type {
  VocabBookWordPage,
  VocabBookWordQuery,
  VocabBookWordStatus
} from './vocab-books';
export async function getVocabBookWords(
  bookId: string,
  options?: import('./vocab-books').VocabBookWordQuery
): Promise<import('./vocab-books').VocabBookWordPage> {
  return (await import('./vocab-books')).getVocabBookWords(bookId, options);
}
export async function setWordMemorized(word: string, memorized: boolean): Promise<SavedWord | undefined> {
  return (await import('./vocab-books')).setWordMemorized(word, memorized);
}
// English "练" Coach: sessions, material snapshots, tasks, drafts, messages and home state.
// Heavy logic stays behind dynamic import; the change signal is exposed synchronously.
export { onEnglishCoachChanged } from './events';
export async function getEnglishCoachHome(): Promise<EnglishCoachHomeState> {
  return (await import('./english-coach')).getEnglishCoachHome();
}
export async function listEnglishCoachSessions(limit?: number): Promise<EnglishCoachSession[]> {
  return (await import('./english-coach')).listEnglishCoachSessions(limit);
}
export async function getEnglishCoachSession(id: string): Promise<EnglishCoachSessionDetail | null> {
  return (await import('./english-coach')).getEnglishCoachSession(id);
}
export async function getLastEnglishCoachSession(): Promise<EnglishCoachSessionDetail | null> {
  return (await import('./english-coach')).getLastEnglishCoachSession();
}
export async function createEnglishCoachSession(input?: {
  title?: string;
  mode?: EnglishCoachMode;
  material?: NewEnglishCoachMaterialInput;
}): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).createEnglishCoachSession(input);
}
export async function deleteEnglishCoachSession(id: string): Promise<void> {
  return (await import('./english-coach')).deleteEnglishCoachSession(id);
}
export async function createEnglishCoachMaterial(
  sessionId: string,
  input: NewEnglishCoachMaterialInput
): Promise<EnglishCoachMaterial> {
  return (await import('./english-coach')).createEnglishCoachMaterial(sessionId, input);
}
export async function createEnglishCoachMaterialFromArticle(
  sessionId: string,
  articleId: string,
  opts?: { title?: string; blockIndex?: number; start?: number; end?: number; selection?: string }
): Promise<EnglishCoachMaterial> {
  return (await import('./english-coach')).createEnglishCoachMaterialFromArticle(sessionId, articleId, opts);
}
export async function setEnglishCoachMaterial(
  sessionId: string,
  materialId: string
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).setEnglishCoachMaterial(sessionId, materialId);
}
export async function switchEnglishCoachMode(
  sessionId: string,
  mode: EnglishCoachMode,
  opts?: SwitchEnglishCoachModeOptions
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).switchEnglishCoachMode(sessionId, mode, opts);
}
export async function resumeEnglishCoachTask(
  sessionId: string,
  taskId: string
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).resumeEnglishCoachTask(sessionId, taskId);
}
export async function saveEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  draft: { content: string; cursor?: number; scrollTop?: number; selectionEnd?: number },
  opts?: EnglishCoachDraftOptions
): Promise<EnglishCoachDraft> {
  return (await import('./english-coach')).saveEnglishCoachDraft(sessionId, mode, draft, opts);
}
export async function getEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  opts?: EnglishCoachDraftQuery
): Promise<EnglishCoachDraft | null> {
  return (await import('./english-coach')).getEnglishCoachDraft(sessionId, mode, opts);
}
export async function listEnglishCoachDrafts(
  sessionId: string,
  opts?: { mode?: EnglishCoachMode; includeUnassigned?: boolean }
): Promise<EnglishCoachDraft[]> {
  return (await import('./english-coach')).listEnglishCoachDrafts(sessionId, opts);
}
export async function assignEnglishCoachLegacyDraft(
  sessionId: string,
  draftId: string,
  materialId: string | null
): Promise<EnglishCoachDraft> {
  return (await import('./english-coach')).assignEnglishCoachLegacyDraft(sessionId, draftId, materialId);
}
export async function updateEnglishCoachTaskConfig(
  sessionId: string,
  patch: EnglishCoachTaskConfigPatch
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).updateEnglishCoachTaskConfig(sessionId, patch);
}
export async function updateEnglishCoachSessionPreferences(
  sessionId: string,
  patch: Partial<EnglishCoachPreferences>
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).updateEnglishCoachSessionPreferences(sessionId, patch);
}
export async function sendEnglishCoachMessage(
  sessionId: string,
  text: string,
  context?: EnglishCoachTurnContext
): Promise<EnglishCoachTurnResult> {
  return (await import('./english-coach')).sendEnglishCoachMessage(sessionId, text, context);
}
export async function completeEnglishCoachTask(sessionId: string): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).completeEnglishCoachTask(sessionId);
}
export async function recordEnglishCoachPronunciation(
  sessionId: string,
  input: RecordPronunciationInput
): Promise<EnglishCoachPronunciationAnalysis> {
  return (await import('./english-coach')).recordEnglishCoachPronunciation(sessionId, input);
}
export async function generateEnglishCoachQuiz(
  sessionId: string,
  opts?: EnglishCoachQuizOptions
): Promise<EnglishCoachQuizState> {
  return (await import('./english-coach')).generateEnglishCoachQuiz(sessionId, opts);
}
export async function requestEnglishCoachQuizHint(
  sessionId: string,
  questionId: string,
  opts?: EnglishCoachQuizActionOptions
): Promise<EnglishCoachQuizHintResult> {
  return (await import('./english-coach')).requestEnglishCoachQuizHint(sessionId, questionId, opts);
}
export async function submitEnglishCoachQuizAnswer(
  sessionId: string,
  questionId: string,
  answer: string,
  opts?: EnglishCoachQuizActionOptions
): Promise<EnglishCoachQuizGradeResult> {
  return (await import('./english-coach')).submitEnglishCoachQuizAnswer(sessionId, questionId, answer, opts);
}
export async function retryEnglishCoachQuizGrade(
  sessionId: string,
  questionId: string,
  opts?: EnglishCoachQuizActionOptions
): Promise<EnglishCoachQuizGradeResult> {
  return (await import('./english-coach')).retryEnglishCoachQuizGrade(sessionId, questionId, opts);
}
export async function recordEnglishCoachPlaybackRange(
  sessionId: string,
  input: RecordEnglishCoachPlaybackRangeInput
): Promise<EnglishCoachSessionDetail> {
  return (await import('./english-coach')).recordEnglishCoachPlaybackRange(sessionId, input);
}
export async function getEnglishCoachAsyncIdentity(
  detail: EnglishCoachSessionDetail
): Promise<EnglishCoachAsyncIdentity> {
  return (await import('./english-coach')).getEnglishCoachAsyncIdentity(detail);
}
export async function gradeEnglishCoachDraft(
  sessionId: string,
  opts?: EnglishCoachDraftGradeOptions
): Promise<EnglishCoachDraftGradeResult> {
  return (await import('./english-coach')).gradeEnglishCoachDraft(sessionId, opts);
}
export async function getEnglishCoachEvidenceProfile(
  opts?: { sessionId?: string }
): Promise<EnglishCoachEvidenceProfile> {
  return (await import('./english-coach')).getEnglishCoachEvidenceProfile(opts);
}
export async function confirmEnglishCoachAction(
  sessionId: string,
  proposalId: string,
  approved: boolean,
  opts?: EnglishCoachConfirmActionOptions
): Promise<EnglishCoachActionResult> {
  return (await import('./english-coach')).confirmEnglishCoachAction(sessionId, proposalId, approved, opts);
}
// Agent host capability probe (lazy-loaded so agent runtime stays out of the entry chunk).
export async function getAgentHostCapabilities(): Promise<AgentHostCapabilities> {
  return (await import('./agent/capabilities')).getAgentHostCapabilities();
}
// Pronunciation scoring (Pronunciada): lazy-loaded module; release stays synchronous once loaded.
let pronunciationModule: typeof import('./pronunciation') | undefined;
let pronunciationModulePromise: Promise<typeof import('./pronunciation')> | undefined;
let pronunciationGeneration = 0;
async function loadPronunciation(): Promise<typeof import('./pronunciation')> {
  if (pronunciationModule) return pronunciationModule;
  pronunciationModulePromise ??= import('./pronunciation').then((module) => {
    pronunciationModule = module;
    return module;
  });
  return pronunciationModulePromise;
}
export async function scorePronunciation(
  audio: Blob,
  text: string,
  opts?: { signal?: AbortSignal; onProgress?: (p: PronunciationProgress) => void }
): Promise<PronunciationResult> {
  const generation = pronunciationGeneration;
  const module = await loadPronunciation();
  if (generation !== pronunciationGeneration || opts?.signal?.aborted) {
    throw new DOMException('已取消', 'AbortError');
  }
  return module.scorePronunciation(audio, text, opts);
}
export function releasePronunciation(): void {
  pronunciationGeneration++;
  if (pronunciationModule) {
    pronunciationModule.releasePronunciation();
  } else if (pronunciationModulePromise) {
    // A score call is still loading the lazy module; make sure it does not start a worker.
    void pronunciationModulePromise.then((module) => module.releasePronunciation()).catch(() => {});
  }
}
export { listExamPlansForSpace, previewSpaceExamMigration, migrateSpaceExamDates } from './exam-plans';
export { classifyMaterial } from './material-role';
export { listDictionaryWords } from './words';
export { classifyInquiryKind, isUtilityPrompt } from './inquiry-kind';
export { getArticleReadability, getArticleSummary, findLinkedAlignedArticle } from './articles';

// Articles: the library ("书架") & paginated material assets.
export {
  listArticles, // (opts?) => Promise<ArticleSummary[]>     newest first
  getArticle, // (id) => Promise<Article | undefined>
  getArticleBlob, // (id) => Promise<MaterialBlob | undefined>
  getArticlePages, // (id) => Promise<MaterialPage[]>
  getArticlePage, // (id, page) => Promise<MaterialPage | undefined>
  saveArticlePageOcr, // (articleId, page, text) => Promise<void>   cache OCR text for an image-only page
  createArticle, // (a: NewArticle, assets?) => Promise<Article>
  updateProgress, // (id, progress 0..1) => Promise<void>
  updateArticleMeta, // (id, patch) => Promise<ArticleSummary | undefined>
  deleteArticle, // (id) => Promise<void>
  ensureSampleArticle, // () => Promise<void>             seeds the sample on first run
  onArticlesChanged, // (cb) => unsubscribe
  emitArticlesChanged // () => void
} from './articles';
export type {
  ListArticlesOptions,
  CreateArticleAssets,
  ArticleMetaPatch
} from './articles';

// Importing.
export {
  importText, // (text, title?, opts?) => Promise<Article>
  importMarkdown, // (markdown, title?, opts?) => Promise<Article>
  importReadableHtml, // (html, title?, opts?) => Promise<Article>
  importHtml, // (html, url?, opts?) => Promise<Article>   Readability extraction
  importFile, // (file: File, opts?) => Promise<Article>   .pdf .docx .pptx .xlsx .csv .txt .md .html .htm
  importFromUrl, // (url: string) => Promise<Article>   desktop/local-service webpage import
  listenForBookmarklet, // (onArticle, onError?) => unsubscribe
  bookmarkletSource, // (appUrl) => string                 the javascript: URL to drag to the bookmarks bar
  ImportError // class ImportError extends Error { code: 'empty'|'unsupported'|'parse'|'too-large' }
} from './import';
export type { ImportOptions, ImportErrorCode } from './import';
// One-time background self-check that repairs already imported PDF blocks whose sentences were split.
export { reblockPdfArticle, runPdfBlockSelfCheck } from './import/pdf-reblock';
// Largest single file for import, re-attaching an original and conversion (200 MB).
export { MAX_IMPORT_BYTES, MAX_IMPORT_LABEL } from './import/limits';
// Garbled-text detection/repair shared by imports, outline review and Markdown display.
export { repairGarbledText } from './text-garble';
export type { GarbleCheck } from './text-garble';
// Pure-TS QR Code encoder used by desktop pairing QR display (no external dependency).
export { encodeQrMatrix, qrMatrixPath } from './qr';
export type { QrMatrix } from './qr';

// Safe Markdown + LaTeX→MathML AST parser (zero {@html}).
export {
  parseMarkdown,
  parseInline,
  sanitizeUrl,
  latexToMathNodes,
  splitMathSegments,
  markdownToBlocks
} from './markdown';
export type {
  MathVariant,
  MathNode,
  MathTextSegment,
  TableAlign,
  MdInline,
  MdListItem,
  MdBlock,
  MdAlert
} from './markdown';

// Versioned declarative teaching diagrams (safe local SVG; no scripts, HTML or external loads).
export {
  DIAGRAM_FENCE,
  DIAGRAM_VERSION,
  DIAGRAM_MAX_CHARS,
  DIAGRAM_PROMPT_GUIDE,
  DIAGRAM_FORMAT_EXAMPLE,
  DIAGRAM_KIND_GUIDES,
  cleanDiagramLabel,
  diagramPromptGuide,
  clipDiagramEdgeEndpoints,
  layoutDiagramGraph,
  sampleDiagramVectorField,
  parseDiagramSpec,
  compileDiagramExpression,
  evaluateDiagramExpression,
  interpolateDiagramText,
  formatDiagramNumber
} from './diagram';
export type {
  DiagramColor,
  DiagramDensity,
  DiagramKind,
  DiagramParam,
  DiagramView,
  DiagramElement,
  DiagramVectorFieldElement,
  VectorFieldSample,
  DiagramGraphNodeInput,
  DiagramStep,
  DiagramSpec,
  DiagramParseResult
} from './diagram';
export { decideVisualPolicy, diagramHistoryFromAssistant, shouldOfferDiagramInteraction } from './visual-policy';
export type { VisualDecision, VisualLevel, VisualCategory, VisualPolicyInput } from './visual-policy';
export {
  SCENE3D_FENCE,
  SCENE3D_VERSION,
  SCENE3D_MAX_CHARS,
  SCENE3D_MAX_ELEMENTS,
  SCENE3D_MAX_PARAMS,
  SCENE3D_MAX_STEPS,
  SCENE3D_FORMAT_EXAMPLE,
  SCENE3D_PROMPT_GUIDE,
  DEFAULT_SCENE3D_CAMERA,
  parseScene3DSpec,
  scene3DParamsForStep,
  scene3DVisibleIdsForStep,
  scene3DCameraForStep,
  projectScene3D,
  renderScene3DSvgString
} from './scene3d';
export type {
  NumExpr,
  Vec3Expr,
  Scene3DColor,
  Scene3DCamera,
  Scene3DViewPreset,
  Scene3DStep,
  Scene3DElement,
  Scene3DSpec,
  Scene3DParseResult,
  Scene3DProjectionOptions,
  Scene3DProjectedPolygon,
  Scene3DProjectedLine,
  Scene3DProjectedPoint,
  Scene3DProjectedLabel,
  Scene3DProjection
} from './scene3d';
export {
  buildDiagramScene,
  INTERACTIVE_DIAGRAM_THEME,
  STATIC_DIAGRAM_THEME
} from './visual/engine2d';
export type {
  DiagramThemePalette,
  RenderShape,
  RenderLabel,
  DiagramRenderScene,
  BuildDiagramSceneOptions
} from './visual/engine2d';
export {
  VISUAL_FENCE,
  VISUAL_MAX_CHARS,
  VISUAL_PROMPT_GUIDE,
  parseVisualSpec,
  buildVisualSandboxDoc,
  renderVisualStaticHtml
} from './visual/sandbox';
export type {
  VisualThemeMode,
  VisualSpec,
  VisualParseResult,
  BuildVisualSandboxOptions
} from './visual/sandbox';
export {
  renderDiagramSvgString,
  renderDiagramStaticFigure,
  renderScene3DStaticFigure,
  diagramStaticFigureData,
  scene3DStaticFigureData,
  renderStaticFigurePanels,
  renderStaticFigureDataAttr,
  renderStatementFigure
} from './diagram-static';
export type {
  StaticDiagramSvgOptions,
  StaticFigureKind,
  StaticFigurePanel,
  StaticFigureData,
  StaticFigureRender,
  StaticFigurePanelsResult
} from './diagram-static';
export { safeFigureFilename, downloadSvgFigure } from './figure-export';
export {
  ARTIFACT_CONTINUE_PROMPT,
  analyzeArtifactOutput,
  artifactContinuePrompt,
  artifactWorkspacePaths,
  collectWrittenFileTexts,
  isArtifactRequest,
  isDocumentRequest,
  isFlashModel
} from './artifact-review';
export type {
  ArtifactFileKind,
  ArtifactFileRef,
  ArtifactMissing,
  ArtifactReview,
  ArtifactReviewInput,
  ArtifactTargets
} from './artifact-review';

// Document conversion (G2): lazy-loaded so converter & office/PDF parsers stay out of the entry chunk.
export type { PrintablePdfPayload, ConvertedDocument, ImportConvertedOptions } from './convert';
export type { ParsedPage, ParsedDocument } from './ooxml';

export async function convertFile(file: File, target: ConvertTarget): Promise<ConvertedDocument> {
  return (await import('./convert')).convertFile(file, target);
}

export async function importConvertedToLibrary(
  output: ConvertedDocument | ConvertOutput,
  opts?: ImportConvertedOptions
): Promise<Article> {
  return (await import('./convert')).importConvertedToLibrary(output, opts);
}

// Dictionary.
export {
  lookup, // (word) => Promise<LookupResult>
  getCachedEnSenses, // (word) => Promise<DictEnCacheRecord | undefined>
  saveCachedEnSenses // (word, textOrSenses, model?) => Promise<DictEnCacheRecord>
} from './dict';
export type { DictionaryProvider } from './dict/provider';
// Hosts that ship the compressed Android dict pack register it once at startup so every
// dictionary consumer (reader, vocabulary books, word picker) resolves the same ECDICT data.
export function installDictionaryProvider(provider: DictionaryProvider | null): void {
  setDictionaryProvider(provider);
}

// Dictionary learner extensions & local context matching (lazy-loaded).
export async function lookupLearnerExtension(word: string): Promise<DictLearnerExtension | null> {
  return (await import('./dict/learner-ext')).lookupLearnerExtension(word);
}
export async function getDictLearnerMeta(): Promise<DictLearnerExtMeta | null> {
  return (await import('./dict/learner-ext')).getDictLearnerMeta();
}
export async function matchContextSense(
  entry: DictEntry,
  sentence: string,
  ext?: DictLearnerExtension | null
): Promise<DictContextMatch | null> {
  return (await import('./dict/context-sense')).matchContextSense(entry, sentence, ext);
}
export async function lookupWithLearnerDetails(
  word: string,
  opts?: RichLookupOptions
): Promise<RichLookupResult> {
  return (await import('./dict/context-sense')).lookupWithLearnerDetails(word, opts);
}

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
  PIPER_GB_FEMALE_VOICE_ID, // retired Cori id; getVoiceId() migrates it away
  KOKORO_US_FEMALE_VOICE_ID,
  KOKORO_GB_FEMALE_VOICE_ID,
  KOKORO_GB_MALE_VOICE_ID,
  playVoicePreview,
  speakWord, // (word) => void
  stopSpeaking, // () => void   stop current word/narration playback
  readAloud, // (blocks: Block[], startIndex, cb: ReadAloudCallbacks, rate?) => ReadAloudController
  prewarmReadAloud, // () => void   warm the selected Piper voice while the listener is on the listening workbench
  PIPER_FEMALE_VOICE_ID, // 'piper:female'  lo.voice value selecting the standard female voice
  PIPER_MALE_VOICE_ID, // 'piper:male'  lo.voice value selecting the standard male voice
  BUNDLED_PIPER_VOICE_AVAILABLE, // true in Beta/dev builds where both bundled standard voice models are present
  BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE // true in all builds: LJSpeech is bundled as the default voice
} from './tts';

// AI (user's own OpenAI-compatible key, called directly from the browser).
export type { GatewayProvider, GatewayAccount, GatewayCredits, GatewayModel, GatewayCheckinResult, GatewayAutoCheckinResult, GatewayReward, GatewayRequestLog } from './types';
export {
  restoreGateways, gatewayAvailable, listGatewayAccounts, startGatewayLogin, pollGatewayLogin, logoutGateway,
  getGatewayCredits, claimGatewayCheckin, autoClaimGatewayCheckins, listGatewayModels, listGatewayRewards, takeGatewayReward, listGatewayLogs,
  isProviderUsable, gatewayLoggedIn, chooseGatewayModel, gatewayNames, getGatewayModel, getGatewayOrder, setGatewayOrder
} from './gateway';
export { resolveLegacyAiSettings as getManualAiSettings } from './ai-providers';
export {
  AI_PRESETS, // AiPreset[]
  getAiSettings, // () => AiSettings | null
  setAiSettings, // (s | null) => void
  aiConfigured, // () => boolean
  streamComplete, // (messages, opts?) => Promise<string>                     throws AiError
  explainInContext, // (word, sentence, signal?) => Promise<ContextMeaning>   throws AiError
  testAiConnection // (s: AiSettings, signal?) => Promise<void>             throws AiError
} from './ai';
export type { AiMessage, CompleteMeta, StreamCompleteOptions } from './ai';

// Multi-AI providers, budget guard & usage accounting (G3).
export {
  LEGACY_AI_STORAGE_KEY,
  providerToAiSettings,
  listAiProviders,
  saveAiProvider,
  deleteAiProvider,
  setDefaultAiProvider,
  resolveAiProvider,
  resolveLegacyAiSettings,
  ensureBetaDefaultProvider,
  hasUserConfiguredAi,
  syncFromLegacyAiSettings,
  getAiBudget,
  setAiBudget,
  hasActiveBudgetLimits,
  formatMonthKey,
  estimateCostUsd,
  estimateTokensFromText,
  recordAiUsage,
  getMonthlyAiUsage,
  onProvidersChanged,
  HFUT_HELPER_PROVIDER_ID,
  HFUT_HELPER_PROVIDER_LABEL,
  HFUT_HELPER_SYNC_THROTTLE_MS,
  getHfutHelperState,
  onHfutHelperState,
  applyHfutHelperProbe,
  syncHfutAi4sHelper
} from './ai-providers';
export type {
  SaveAiProviderInput,
  AiBudgetPatch,
  MonthlyAiUsage,
  RecordAiUsageInput,
  HfutHelperProbe,
  HfutHelperSyncState,
  HfutHelperSyncResult
} from './ai-providers';

// Sentence / passage translation (M3).
export {
  translateText, // (text, context?, signal?) => Promise<TranslationResult>  AI key first, then browser translator; throws AiError('no-key') if neither
  translationEngines // () => Promise<TranslationEngines>                   which engines are usable right now
} from './translate';

// Image text recognition (OCR) via the user's vision-capable AI endpoint.
// Kept behind a dynamic import so the reader/English entry chunks stay small.
export async function recognizeImageText(
  image: Blob,
  options?: ImageOcrOptions
): Promise<ImageOcrResult> {
  return (await import('./image-ocr')).recognizeImageText(image, options);
}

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
  splitSentences, // (text) => string[]  sentence list that keeps quotes and abbreviations intact
  speechText, // (text) => string  English text ready for an English-only TTS voice, '' when unspeakable
  countWords, // (text) => number
  findFormRanges // (root: HTMLElement, forms: Set<string>) => Range[]  for saved-word underlines
} from './text';

// Reading captures & general FSRS flashcards (R6).
export {
  createCapture,
  listCaptures,
  updateCapture,
  deleteCapture,
  onCapturesChanged
} from './captures';
export type { CreateCaptureInput, ListCapturesFilter } from './captures';

export {
  createFlashcard,
  getFlashcard,
  updateFlashcard,
  listFlashcards,
  dueFlashcards,
  dueFlashcardCount,
  previewFlashcardIntervals,
  reviewFlashcard,
  deleteFlashcard,
  onFlashcardsChanged
} from './flashcards';
export type {
  CreateFlashcardInput,
  ListFlashcardsFilter,
  DueFlashcardsFilter
} from './flashcards';

// Real-time bilingual split-view translation (R9).
export {
  detectBilingualDirection,
  hashBilingualSource,
  getCachedBilingual,
  listBilingualSegments,
  clearBilingualCache,
  translateBilingualStream,
  BilingualQueue
} from './bilingual';
export type {
  TranslateBilingualParams,
  BilingualQueueEnqueueOptions
} from './bilingual';

// Page-aligned translation copies & cross-page sentence stitching.
export {
  buildVirtualPagesFromBlocks,
  isPageEndingIncomplete,
  extractLeadingSentenceFragment,
  buildAlignedPageSlices,
  reconstructAlignedSourceText,
  pairAlignedParagraphs,
  cloneAndAlignTranslateArticle,
  continueAlignedTranslation,
  retranslateAlignedPage,
  exportAlignedMarkdown
} from './page-alignment';
export type {
  ExtractLeadingSentenceOptions,
  CloneAlignedTranslationOptions,
  ContinueAlignedTranslationOptions,
  RetranslateAlignedPageOptions,
  AlignedParagraphPair
} from './page-alignment';

// Read-and-ask / material-assisted streaming chat (R5).
export {
  createChatSession,
  getOrCreateArticleChatSession,
  getChatSession,
  createChatSubSession,
  listChatSessions,
  deleteChatSession,
  listChatMessages,
  withdrawChatMessage,
  retrieveMaterialCitations,
  saveChatTurn,
  sendChatMessageStream,
  chatMessageToFlashcard,
  onChatChanged
} from './chat';
export type {
  CreateChatSessionInput,
  CreateChatSubSessionInput,
  ListChatSessionsFilter,
  SendChatMessageStreamParams,
  SaveChatTurnInput,
  ChatMessageToFlashcardOptions,
  WithdrawChatMessageResult
} from './chat';

// Chat history classification (courses, folders, usage-end fallback).
export {
  detectChatClient,
  normalizeChatClient,
  chatClientLabel,
  listChatFolders,
  createChatFolder,
  renameChatFolder,
  deleteChatFolder,
  assignChatSessionFolder,
  groupChatHistory,
  describeChatSessionGroup
} from './chat-history';
export type { GroupChatHistoryOptions } from './chat-history';

// Companion desktop delegation (mobile tasks executed on desktop).
export {
  listPendingCompanionTasks,
  claimCompanionTask,
  updateCompanionTask,
  runCompanionTask,
  startCompanionTaskRunner
} from './companion-tasks';
export type { CompanionTaskRunnerOptions, CompanionTaskRunDeps } from './companion-tasks';

// Study spaces (R8).
export {
  listSpaces,
  getSpace,
  createSpace,
  updateSpace,
  toggleSpaceFavorite,
  archiveSpace,
  restoreSpace,
  deleteSpace,
  getSpaceStats,
  onSpacesChanged
} from './spaces';
export type { CreateSpaceInput, UpdateSpacePatch, SpaceStats } from './spaces';

// Knowledge graph & mastery (C3).
export {
  computeKnowledgeMastery,
  classifyMasteryStatus,
  listKnowledgePoints,
  createKnowledgePoint,
  updateKnowledgePoint,
  deleteKnowledgePoint,
  recordKnowledgeAttempt,
  recalculateSpaceMastery,
  getSpaceWeakPoints,
  onKnowledgeChanged
} from './knowledge';
export type {
  KnowledgeMasteryLevel,
  CreateKnowledgePointInput,
  UpdateKnowledgePointPatch,
  KnowledgeMasteryDetail,
  SpaceMasterySummary
} from './knowledge';

// Study planner & weekly calendar (C6).
export {
  formatLocalDate,
  parseIsoDate,
  addDaysToDateStr,
  listStudyTasks,
  listWeekCalendar,
  createStudyTask,
  updateStudyTask,
  moveTaskToDate,
  setTaskStatus,
  deleteStudyTask,
  generateStudyPlan,
  onPlannerChanged
} from './planner';
export type {
  CreateStudyTaskInput,
  UpdateStudyTaskPatch,
  WeekCalendar,
  GenerateStudyPlanOptions,
  GenerateStudyPlanResult
} from './planner';

// Question bank, wrong book, mock exams & adaptive diagnostics (C7).
export {
  listQuestions,
  createQuestion,
  deleteQuestion,
  generateSpaceQuestions,
  listWrongQuestions,
  addWrongQuestion,
  deleteWrongQuestion,
  resolveWrongQuestion,
  submitQuestionAttempt,
  listExams,
  getExam,
  assembleMockExam,
  startMockExam,
  saveExamDraft,
  submitMockExam,
  startDiagnostic,
  getDiagnosticSession,
  listDiagnosticSessions,
  submitDiagnosticAnswer,
  onExamsChanged
} from './exams';
export type {
  AddWrongQuestionInput,
  CreateQuestionInput,
  GenerateSpaceQuestionsOptions,
  GenerateSpaceQuestionsResult,
  QuestionAttemptResult,
  AssembleMockExamOptions,
  MockExamTypeStat,
  MockExamErrorDistribution,
  DetailedMockExamReport,
  DiagnosticKnowledgeAccuracy,
  DetailedDiagnosticResult,
  StartDiagnosticOutput,
  SubmitDiagnosticAnswerOutput
} from './exams';

// Cross-session long-term memory (C8).
export {
  LOCKED_MEMORY_TAG,
  isMemoryLocked,
  buildBilingualBag,
  cosineSimilarity,
  textSimilarity,
  listMemories,
  createMemory,
  updateMemory,
  isMemoryEnabled,
  setMemoryEnabled,
  confirmMemory,
  rejectMemory,
  toggleMemoryLock,
  deleteMemory,
  detectMemoryConflicts,
  analyzeSpaceMemories,
  analyzeLearnerMemories,
  buildLearnerProfile,
  buildMemoryPromptContext,
  selectPromptMemories,
  selectMemoriesForPrompt,
  onMemoryChanged
} from './memory';
export type {
  CreateMemoryInput,
  UpdateMemoryPatch,
  MemoryConflictDetail,
  AnalyzeSpaceMemoriesResult,
  AnalyzeMemoriesOptions,
  MemoryContextOptions,
  MemoryPromptSelection
} from './memory';

// Learning timeline (F1).
export {
  recordTimelineEvent,
  listTimelineEvents,
  clearTimeline,
  onTimelineChanged
} from './timeline';
export type {
  RecordTimelineEventInput,
  ListTimelineEventsOptions
} from './timeline';

// Learning analytics & weekly report (F2).
export {
  getAnalyticsOverview,
  generateWeeklyReport
} from './analytics';
export type {
  SpaceAnalyticsDetail,
  WrongQuestionDistribution,
  AiDimensionStat,
  AiAnalyticsSummary,
  ExtendedAnalyticsOverview,
  WeeklyReportOptions
} from './analytics';

// Notifications center (F3).
export {
  refreshNotifications,
  listNotifications,
  unreadNotificationCount,
  markNotificationRead,
  markAllNotificationsRead,
  dismissNotification,
  onNotificationsChanged,
  notificationCategory,
  sortNotificationsByLevel
} from './notifications';
export type { ListNotificationsOptions, NotificationCategory } from './notifications';

// Global hybrid search (G1).
export {
  tokenizeWeighted,
  globalSearch
} from './search';
export type { GlobalSearchOptions } from './search';

// Local backup snapshots & retention policy (G3).
export {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  exportBackupJson,
  createLocalBackupSnapshot,
  listBackupSnapshots,
  deleteBackupSnapshot,
  importBackupJson,
  restoreBackupSnapshot,
  previewBackupRetention,
  applyBackupRetention
} from './backup';
export type {
  ExportBackupResult,
  ImportBackupOptions,
  ImportBackupResult,
  CreateSnapshotOptions,
  RetentionOptions,
  ApplyRetentionOptions,
  ApplyRetentionResult
} from './backup';

// Trash bin & retention purge (G3).
export {
  DEFAULT_TRASH_RETENTION_DAYS,
  moveToTrash,
  listTrashItems,
  getTrashStats,
  restoreTrashItem,
  purgeTrashItem,
  emptyTrash,
  purgeExpiredTrash,
  onTrashChanged
} from './trash';
export type { MoveToTrashInput, TrashStats } from './trash';

// Learning location memory & page view ranking (A4 / G3).
export {
  saveSectionRoute,
  getSectionRoute,
  saveLastLearningLocation,
  getLastLearningLocation,
  clearLastLearningLocation,
  validateLastLearningLocation,
  recordPageView,
  getPageViewStats
} from './location';
export type {
  SaveLearningLocationInput,
  LocationValidationResult,
  RecordPageViewMeta,
  PageViewRankItem,
  PageViewStats
} from './location';

// =====================================================================================
// Vision V1 (docs/design/vision.md, docs/tasks/core-V1.md). Stubs are coordinator-written and
// in-memory; Codex replaces their insides without changing any signature. Heavy logic (AI
// prompts, OCR, aggregation) must stay behind `await import()` so the entry chunk does not grow.
// =====================================================================================

// AI model tiers (light / strong). streamComplete takes `tier`, chat takes `thinkingMode`.
export {
  getModelTiers, // () => ModelTierConfig
  setModelTiers, // (patch) => ModelTierConfig
  onModelTiersChanged
} from './model-tiers';
export type { ModelTierPatch } from './model-tiers';

// Per-model context window overrides (settings › 高级 › 模型分工).
export {
  autoModelContextWindow,
  contextCompressThreshold,
  getModelContextWindowOverrides,
  modelContextWindow,
  onModelContextWindowChanged,
  setModelContextWindowOverride
} from './model-context';
export type { ModelContextWindowOverrides } from './model-context';

// Lessons ("课堂"): in-class marks, after-class assets, organise → confirm notes.
export {
  listLessons, // (spaceId?) => Promise<Lesson[]>          newest first
  getLesson,
  createLesson, // (input) => Promise<Lesson>             next index, title 「第 N 讲」
  updateLesson,
  deleteLesson,
  getCurrentLesson, // (spaceId) => Promise<Lesson | undefined>   today's live lesson
  addLessonAssets, // (lessonId, files) => Promise<AddLessonAssetsResult>   SHA-256 dedupe
  listLessonAssets,
  getLessonAssetBlob, // (assetId) => Promise<Blob | undefined>   original bytes
  updateLessonAsset,
  deleteLessonAsset,
  processLessonAsset, // (assetId, signal?) => Promise<LessonAsset>   recognise board → Markdown+LaTeX
  organizeLesson, // (lessonId, opts?) => Promise<string>     draft only
  confirmLessonNotes, // (lessonId, markdown) => Promise<Lesson>
  createLessonMark,
  listLessonMarks,
  updateLessonMark,
  deleteLessonMark,
  onLessonsChanged
} from './lessons';
export type {
  CreateLessonInput,
  UpdateLessonPatch,
  AddLessonAssetsResult,
  UpdateLessonAssetPatch,
  OrganizeLessonOptions,
  CreateLessonMarkInput,
  ListLessonMarksFilter
} from './lessons';

// Footprints: every question asked ("我的所有问题").
export {
  createInquiry,
  listInquiries, // (filter?) => Promise<Inquiry[]>   newest first
  getInquiry,
  updateInquiry,
  deleteInquiry,
  classifyInquiryGap, // (id, signal?) => Promise<Inquiry>   on demand; never overrides the user
  getRevisitInquiries, // (limit=3, now?) => Promise<Inquiry[]>
  onInquiriesChanged
} from './inquiries';
export type { CreateInquiryInput, ListInquiriesFilter, UpdateInquiryPatch } from './inquiries';

// Cross-course blind spots & growth stories (evidence-gated).
export {
  INSIGHT_MIN_EVIDENCE,
  insightReadiness, // () => Promise<InsightReadiness>
  generateInsights, // (signal?) => Promise<BlindSpotInsight[]>   strong tier, on demand
  listInsights,
  setInsightStatus,
  getGrowthStories, // (limit?) => Promise<GrowthStory[]>
  onInsightsChanged
} from './insights';

// Light knowledge base (raw → digest → knowledge), Markdown + LaTeX, Obsidian export.
export {
  listNotes,
  getNote,
  createNote,
  saveNote, // user edit → userEdited = true
  deleteNote,
  generateDigest, // (opts?) => Promise<KnowledgeNote>
  proposeFromDigest, // (digestId, signal?) => Promise<NoteProposal[]>
  listNoteProposals,
  applyNoteProposal, // (id) => Promise<KnowledgeNote>    appends, never overwrites
  dismissNoteProposal,
  suggestNoteLinks,
  linkNotes,
  unlinkNotes,
  exportKnowledgeMarkdown, // () => Promise<MarkdownExportFile[]>
  onNotesChanged
} from './notes';
export type { ListNotesFilter, CreateNoteInput, SaveNotePatch, GenerateDigestOptions } from './notes';

// Exam prep ("备考").
export {
  EXAM_SHEET_TITLES,
  listExamPlans,
  getExamPlan,
  createExamPlan,
  updateExamPlan,
  attachExamMaterial,
  deleteExamPlan,
  collectExamScope, // (planId) => Promise<ExamScope>
  generateExamSheet, // (planId, kind, opts?) => Promise<ExamSheet>   local or AI
  saveOutlineMarkdown,
  listExamSheets,
  getExamOutlineMaterial, // (planId) => Promise<ArticleSummary | undefined>  auto-saved course material
  deleteExamSheet,
  onExamPlansChanged
} from './exam-plans';
export type { CreateExamPlanInput, UpdateExamPlanPatch, GenerateExamSheetOptions } from './exam-plans';

// Today digest: resume point, revisit questions, calm / sprint suggestion.
export { getTodayDigest } from './today'; // (now?) => Promise<TodayDigest>

// English: listening ladder, writing & translation grading, expressions, 4-dim skills, speaking.
export {
  LISTENING_STAGES,
  getListeningProgress,
  setListeningStage,
  toggleHardSentence,
  gradeWriting, // (input, signal?) => Promise<WritingAttempt>   strong tier
  listWritingAttempts,
  deleteWritingAttempt,
  getEnglishErrorProfile,
  listExpressions,
  saveExpression,
  deleteExpression,
  recordSkillEvidence, // (term, dimension, correct) => Promise<void>
  getWordSkills, // (term) => Promise<WordSkills>
  buildSpeakingPrompt, // (opts) => Promise<string>   local, no AI
  saveSpeakingReview,
  reviewSpeaking, // (id, signal?) => Promise<SpeakingReview>   light tier
  listSpeakingReviews,
  onEnglishChanged
} from './english';
export type { GradeWritingInput, SaveExpressionInput, SaveSpeakingReviewInput } from './english';

// Local data service & migration (V2).
export {
  LOCAL_SERVICE_PORT,
  getDataBackendStatus,
  migrateToLocalService,
  setDataBackend,
  onDataBackendChanged
} from './data-backend';
export type { MigrateOptions } from './data-backend';

// Exam-scoped practice (W1): diagnosis, drill and mock exams limited to an exam plan's scope.
// Questions may carry `lessonId` / `sources`; exams and diagnostic sessions may carry `examPlanId`.
export {
  getExamPracticeOverview, // (planId, opts?) => Promise<ExamPracticeOverview>   local, no AI
  generateExamQuestions, // (planId, opts?) => Promise<GenerateExamQuestionsResult>   strong tier
  startExamDiagnostic, // (planId, opts?) => Promise<StartDiagnosticOutput>   then submitDiagnosticAnswer
  getExamDrillQueue, // (planId, opts?) => Promise<ExamDrillItem[]>   then submitQuestionAttempt
  assembleExamMock // (planId, opts?) => Promise<MockExam>   then startMockExam / saveExamDraft / submitMockExam
} from './exam-practice';
// Its types (ExamWeakSpot, ExamPracticeOverview, ExamDrillItem, ExamScopeOptions,
// GenerateExamQuestionsOptions, GenerateExamQuestionsResult, ScopedQuestion) are in types.ts.

// Desktop shell (V3a, Tauri). Every function is a no-op / false outside the desktop app.
export {
  isDesktopShell, // () => boolean
  openBookBrowser,
  openReadingBrowser,
  normalizePublicBrowserUrl,
  openExternalLink,
  browserSurfaceOpen,
  browserSurfaceSetBounds,
  browserSurfaceSetVisible,
  browserSurfaceAction,
  browserSurfaceEval,
  browserShellTarget,
  onBrowserSurfaceState,
  onBrowserShellOpen,
  minimizeWindow, // () => Promise<void>
  toggleMaximizeWindow, // () => Promise<void>
  isWindowMaximized, // () => Promise<boolean>
  closeWindow, // () => Promise<void>
  startWindowDragging, // () => Promise<void>
  onWindowMaximizedChanged, // (cb) => Promise<unsubscribe>
  fitDesktopWindowToScreen, // () => Promise<void>   shrink/center when display scaling overflows
  setDesktopUiZoom, // (scale: number) => Promise<void>
  onDesktopOpenCompanion // (cb) => unsubscribe   global Ctrl+Shift+J
} from './desktop-api';
export type {
  StudyBrowserSurfaceKey,
  StudyBrowserAction,
  StudyBrowserStateEvent,
  StudyBrowserShellTarget
} from './desktop-api';

// Desktop auto-update (Round 3, Tauri updater + process plugins).
export {
  checkDesktopUpdate, // () => Promise<DesktopUpdate | null>
  installDesktopUpdate // (update, onProgress?) => Promise<void>
} from './desktop-update';

// Controlled read-only study browser (Stage 4, Codex).
export * from './study-browser';

// Built-in study browser video transcript extraction and summary (click-only, lazy).
export {
  videoSiteFromUrl,
  extractVideoTranscript,
  buildVideoSummaryPrompt,
  summarizeVideoTranscript,
  saveVideoSummary
} from './browser-video';
export type { VideoSite, VideoTranscript } from './browser-video';

// Local model packs (V3b semantic search, V3c speech-to-text). Installed only on a user click.
export {
  listLocalModels, // () => Promise<LocalModelStatus[]>
  installLocalModel, // (pack, { signal?, onProgress? }) => Promise<LocalModelStatus>
  removeLocalModel, // (pack) => Promise<void>
  getModelDownloadSource, // () => 'mirror' | 'official'
  setModelDownloadSource, // (source) => void
  onLocalModelsChanged, // (cb) => unsubscribe
  getSemanticIndexStatus, // () => Promise<SemanticIndexStatus>
  rebuildSemanticIndex, // (opts?) => Promise<SemanticIndexStatus>
  onSemanticIndexChanged, // (cb) => unsubscribe
  transcribeLessonAudio, // (assetId, opts?) => Promise<LessonAsset>   new 'transcript' asset
  transcribeAudioBlob, // (blob, opts?) => Promise<string>   microphone dictation; local, optional AI proofread
  warmLocalSpeech // () => Promise<boolean>   preload the installed speech pack while recording
} from './local-ai';
export type {
  LocalModelPack, LocalModelState, ModelDownloadSource, LocalModelStatus, ModelInstallProgress,
  SemanticIndexStatus, TranscriptionStage, TranscriptionProgress, TranscribeOptions
} from './types';
// V3d: proofread a transcript with the user's own AI. Text only; the old version goes to the trash.
export {
  proofreadTranscript // (assetId, opts?) => Promise<LessonAsset>   new transcript with proofreadAt
} from './transcript-proofread';
export type { ProofreadProgress, ProofreadOptions } from './types';
export { recentPracticeArticles, articlePracticePrompt } from './english';

export async function saveAnswerToNotes(answerMessageId: string) {
  return (await import('./answer-actions')).saveAnswerToNotes(answerMessageId);
}
export async function setAnswerNotUnderstood(answerMessageId: string, value: boolean) {
  return (await import('./answer-actions')).setAnswerNotUnderstood(answerMessageId, value);
}
export async function answerFlags(answerMessageIds: string[]) {
  return (await import('./answer-actions')).answerFlags(answerMessageIds);
}

// Recall practice ("试着回忆"): local clues, masking, gap check and confirmed FSRS cards.
export {
  onRecallChanged,
  deriveRecallClue,
  recallClueOptions,
  saveRecallItem,
  listRecallItems,
  getRecallItem,
  getRecallItemForSource,
  updateRecallItem,
  removeRecallItem,
  addRecallToReview,
  findRecallSuggestion,
  recallSourceFromItem,
  buildRecallPractice,
  buildRecallOutline,
  extractRecallKeyPoints,
  checkRecallAnswer,
  recallTransferPrompt,
  recallCandidatesFromMessages
} from './recall';
export type {
  RecallSourceKind,
  RecallSourceInput,
  RecallItem,
  RecallPracticeUnit,
  RecallPracticeBlock,
  RecallCheckResult,
  ListRecallOptions,
  RecallSuggestionContext,
  RecallSessionCandidate
} from './recall';

export { ICE_CAPABILITY_NAMES } from './ice/names';
export {
  DOC_CLASS_GUIDE,
  DOCUMENT_OUTPUT_FORMATS,
  KNOWLEDGE_PRINCIPLES,
  KNOWLEDGE_PRINCIPLES_COMPACT,
  MATH_DOCUMENT_PRINCIPLES,
  SOURCE_LABEL_GUIDE,
  chooseDocumentFormat,
  documentSkillFullPrompt,
  documentSkillPromptSummary,
  explicitDocumentFormats,
  getDocumentSkill,
  listDocumentSkills,
  matchDocumentSkill,
  recommendDocumentFormat
} from './ice/document-skills';
export type { DocumentSkill, DocumentSkillId, DocumentFormat, DocumentOutputFormat, DocumentFormatRecommendation } from './ice/document-skills';
export {
  DOC_CLASS_NAMES,
  collectHtmlBlocks,
  htmlToPlainBlocks,
  parseReadableHtml,
  sanitizeDocClasses
} from './html-reader';
export type { HtmlBlockEntry, HtmlElementNode, HtmlNode } from './html-reader';
export { ICE_ROUTE_TARGETS, getIcePageContext, setIcePageContext, setIceUiHandler, getIceUiHandler } from './ice/context';
export { IceRuntime } from './ice/runtime';
export { listIceCapabilities, getIceToolSchemas } from './ice/manifest';
export { executeIceTool } from './ice/gateway';
export { runIceTurn } from './ice/turn';
export { setIceFileBackend, revokeIceFileSession } from './ice/files';
export {
  listIceWorkspaceFiles,
  readIceWorkspaceFile,
  readIceWorkspaceBinary,
  writeIceWorkspaceFile,
  writeIceWorkspaceBinary,
  isIceWorkspaceBinaryPath,
  saveIceWorkspaceText,
  deleteIceWorkspaceFile,
  importIceWorkspaceFile
} from './ice/workspace';
export { polishHtmlAst, protectMathLessThanInHtml } from './document-polish';
export { renderPrintableHtml, exportPdfBytes } from './print-html';
export type { PdfExportResult } from './print-html';
export type { IceWorkspaceFile, IceUploadedFile } from './ice/workspace';
export { validDependencyPackage } from './ice/deps';
export { dismissBookshelfItem, saveBookshelfItem, getBookshelfSettings, setBookshelfSettings, getBookshelfDaily, refreshBookshelf, listReadingArticles, confirmDeleteExpiredDailyPushes, snoozeExpiredDailyPushes, ENGLISH_PUSH_PRESETS, ENGLISH_PUSH_DIRECTIONS, PEOPLE_DAILY_EPAPER_SOURCE, isPeopleEpaperUrl } from './ice/bookshelf';
export { rejectIceMemoryCandidate, recordIceMemoryEvent, getIceMemoryState, exportIceMemoryData, clearIceMemoryData, consolidateIceMemory,
  confirmIceMemory, resolveIceMemoryConflict, undoIceMemoryBatch, iceMemoryContext, organizeMemoriesWithAi } from './ice/memory';
export { createIceDirectoryBackend } from './ice/files';
export {
  listBackgroundTasks,
  scheduleBackgroundTask,
  cancelBackgroundTask,
  computeNextBackgroundRunAt,
  formatBackgroundRecurrenceLabel,
  startIceBackgroundRunner,
  tickIceBackgroundTasks
} from './ice/background';
export {
  listIceTasks,
  getIceTask,
  revalidateIceTask,
  cancelIceTask,
  dismissIceTask,
  onIceTasksChanged
} from './ice/tasks';
export {
  ENGLISH_FOLDER_ID,
  COURSE_FOLDER_PREFIX,
  COURSE_FOLDER_ID,
  COURSE_UNFILED_FOLDER_ID,
  courseFolderId,
  courseSpaceIdFromFolder,
  sanitizeFolderName,
  readShelfFolderState,
  writeShelfFolderState,
  createCustomFolder,
  renameCustomFolder,
  deleteCustomFolder,
  assignArticleToCustomFolder,
  classifyShelfArticle,
  customFolderForArticle,
  createShelfCourse, moveShelfArticle, convertShelfFolder,
  onReadingFoldersChanged
} from './reading-folders';
export type { CustomShelfFolder, ShelfFolderState, ShelfArticleCategory } from './reading-folders';
export type { ListIceTasksOptions } from './ice/tasks';
export {
  ANDROID_REALTIME_RW_TABLES,
  ANDROID_REALTIME_RO_TABLES,
  ANDROID_MANUAL_HEAVY_TABLES,
  ANDROID_LOCAL_ONLY_TABLES,
  ANDROID_SYNC_POLICY,
  getCompanionServerStatus,
  toggleCompanionServer,
  toggleCompanionP2p,
  startCompanionPairing,
  listCompanionPairRequests,
  approveCompanionPairRequest,
  rejectCompanionPairRequest,
  revokeCompanionDevice,
  getCompanionConfig,
  clearCompanionConfig,
  updateCompanionPrefs,
  onCompanionChanged,
  parseCompanionPairInput,
  probeCompanionEndpoints,
  refreshCompanionConnection,
  switchCompanionEndpoint,
  pairWithCompanion,
  requestCompanionPairing,
  pollCompanionPairRequest,
  pairWithCompanionApproval,
  syncWithCompanionNow,
  syncLightweightWithCompanion,
  startAndroidRealtimeSync,
  stopAndroidRealtimeSync,
  getAndroidRealtimeSyncState,
  onAndroidRealtimeSyncState,
  sendFileToCompanion,
  fetchCompanionCatalog,
  syncSelectedFromCompanion,
  addCompanionEndpoint,
  removeCompanionEndpoint,
  listLocalArticleIds,
  evictLocalArticleCache,
  evictAllLocalArticleCaches,
  getAndroidStorageSummary,
  repairAndroidLocalCache,
  computeAndroidP2pVirtualIp,
  ensureAndroidP2pTunnel,
  stopAndroidP2pTunnel,
  getAndroidP2pTunnelStatus
} from './storage/companion';
