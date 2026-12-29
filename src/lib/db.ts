import { fillKind } from './inquiry-kind';
import { selected } from './storage/api';
import { backfill, type Paragraph } from './translation-paragraphs';
import type { MeaningEntry } from './context-cache';
import Dexie, { type Table } from 'dexie';
import type {
  Lesson, LessonAsset, LessonMark, Inquiry, BlindSpotInsight, KnowledgeNote, NoteProposal,
  ExamPlan, ExamSheet, ListeningProgress, WritingAttempt, Expression, WordSkills, SpeakingReview, SkillDimension,
  AiUsageLog,
  AppNotification,
  Article,
  ArticleSummary,
  BankQuestion,
  BilingualSegment,
  ChatFolder,
  ChatMessage,
  ChatSession,
  DiagnosticSession,
  DictEnCacheRecord,
  EnglishCoachDraft,
  EnglishCoachMaterial,
  EnglishCoachMessage,
  EnglishCoachSession,
  EnglishCoachTask,
  ExerciseAnswer,
  ExerciseResult,
  ExerciseSet,
  Flashcard,
  KnowledgePoint,
  LocalBackupSnapshot,
  LongTermMemory,
  MaterialBlob,
  MaterialPage,
  MockExam,
  PageViewRecord,
  ReadingCapture,
  SavedWord,
  StudySpace,
  StudyTask,
  TimelineEvent,
  TranslationResult,
  TrashItem,
  WrongQuestion
} from './types';
import { nextUpdatedAt, type SyncAcknowledgement, type SyncCheckpoint } from './sync-types';

type ReadingDay = { date: string; words: number };
type ReadingRecord = ReadingDay & { articleId: string };
type Metadata = { key: string; value?: string };
export type DeviceReadingDay = ReadingDay & { deviceId: string; updatedAt: number; deleted?: boolean };
export type StoredWord = SavedWord & { updatedAt?: number };
/** An added vocabulary book; global memorized state lives on `words`, not here. */
export type StoredVocabBook = { id: string; addedAt: number; updatedAt?: number };
type Translation = Omit<TranslationResult, 'cached'> & { source: string; lastUsed: number };
type ExerciseAttempt = { id?: number; setId: string; answer: ExerciseAnswer; result: ExerciseResult };

const LEGACY_LOG_KEY = 'lo.readingLog';
const LEGACY_LOG_MIGRATED = 'reading-log-migrated';
export const DEVICE_KEY = 'device-id';

export function fillMarked(word: StoredWord) {
  word.lastMarkedAt ??= word.contexts?.reduce((at, c) => Math.max(at, c.addedAt), -Infinity);
  if (!Number.isFinite(word.lastMarkedAt)) word.lastMarkedAt = word.savedAt;
}

export function wordTimestamp(word: StoredWord): number {
  return word.updatedAt ?? word.contexts.reduce(
    (latest, context) => Math.max(latest, context.addedAt),
    Math.max(word.savedAt, word.srs.lastReview ?? 0)
  );
}

export async function deviceId(metadata: Table<Metadata, string>): Promise<string> {
  const current = (await metadata.get(DEVICE_KEY))?.value;
  if (current) return current;
  const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  await metadata.put({ key: DEVICE_KEY, value });
  return value;
}

type SoftDelete = { deletedAt?: number };
export type StoredBinary = ArrayBuffer | Blob | { $blob: string };
type StoredMaterial = Omit<MaterialBlob, 'data'> & { data: StoredBinary };

// Chromium rejects inline IndexedDB values around 127 MiB. Blob payloads are
// stored out of line and still commit atomically with their parent record.
export function storeBinary(bytes: ArrayBuffer): ArrayBuffer | Blob {
  return bytes.byteLength >= 64 * 1024 * 1024 ? new Blob([bytes]) : bytes;
}

export type LessonObject = { sha256: string; blob: StoredBinary; size: number; mime: string; refCount: number };
type StoredSkills = WordSkills & {
  term: string;
  updatedAt: number;
  firstCorrectDay: Partial<Record<SkillDimension, string>>;
};

class LearningDatabase extends Dexie {
  vocabPlans!: Table<import('./vocab-store').StoredPlan, string>;
  vocabBooks!: Table<StoredVocabBook, string>;
  englishCoachSessions!: Table<EnglishCoachSession, string>;
  englishCoachMaterials!: Table<EnglishCoachMaterial, string>;
  englishCoachTasks!: Table<EnglishCoachTask, string>;
  englishCoachDrafts!: Table<EnglishCoachDraft, string>;
  englishCoachMessages!: Table<EnglishCoachMessage, string>;
  lessons!: Table<Lesson, string>;
  lessonAssets!: Table<LessonAsset, string>;
  objects!: Table<LessonObject, string>;
  lessonMarks!: Table<LessonMark, string>;
  inquiries!: Table<Inquiry, string>;
  insights!: Table<BlindSpotInsight, string>;
  knowledgeNotes!: Table<KnowledgeNote, string>;
  noteProposals!: Table<NoteProposal, string>;
  examPlans!: Table<ExamPlan, string>;
  examSheets!: Table<ExamSheet & SoftDelete, string>;
  listeningProgress!: Table<ListeningProgress, string>;
  writingAttempts!: Table<WritingAttempt & SoftDelete, string>;
  expressions!: Table<Expression & { textLower: string }, string>;
  skillEvidence!: Table<StoredSkills, string>;
  speakingReviews!: Table<SpeakingReview & SoftDelete, string>;
  articles!: Table<Pick<Article, 'id' | 'blocks'>, string>;
  articleSummaries!: Table<ArticleSummary, string>;
  words!: Table<StoredWord, string>;
  metadata!: Table<Metadata, string>;
  readingRecords!: Table<ReadingRecord, [string, string]>;
  readingDays!: Table<ReadingDay, string>;
  translations!: Table<Translation, [string, TranslationResult['engine']]>;
  translationParagraphs!: Table<Paragraph, [string, string]>;
  contextMeanings!: Table<MeaningEntry, string>;
  wordTombstones!: Table<{ word: string; updatedAt: number }, string>;
  deviceReadingDays!: Table<DeviceReadingDay, [string, string]>;
  syncCheckpoints!: Table<SyncCheckpoint, string>;
  syncAcknowledgements!: Table<SyncAcknowledgement, [string, SyncAcknowledgement['kind'], string]>;
  exerciseSets!: Table<ExerciseSet, string>;
  exerciseAttempts!: Table<ExerciseAttempt, number>;
  materialBlobs!: Table<StoredMaterial, string>;
  materialPages!: Table<MaterialPage, [string, number]>;
  bilingualTranslations!: Table<BilingualSegment, string>;
  chatSessions!: Table<ChatSession, string>;
  chatMessages!: Table<ChatMessage, string>;
  chatFolders!: Table<ChatFolder, string>;
  captures!: Table<ReadingCapture, string>;
  flashcards!: Table<Flashcard, string>;
  spaces!: Table<StudySpace, string>;
  knowledgePoints!: Table<KnowledgePoint, string>;
  studyTasks!: Table<StudyTask, string>;
  questionBank!: Table<BankQuestion, string>;
  wrongQuestions!: Table<WrongQuestion, string>;
  exams!: Table<MockExam, string>;
  diagnosticSessions!: Table<DiagnosticSession, string>;
  memories!: Table<LongTermMemory, string>;
  timelineEvents!: Table<TimelineEvent, string>;
  aiUsageLogs!: Table<AiUsageLog, string>;
  notifications!: Table<AppNotification, string>;
  backups!: Table<LocalBackupSnapshot, string>;
  trashItems!: Table<TrashItem, string>;
  pageViews!: Table<PageViewRecord, string>;
  dictEnCache!: Table<DictEnCacheRecord, string>;

  semanticVectors!: Table<{ id: string; value: Float32Array }, string>;
  vectorSources?: ReadonlySet<string>;
  journaling = false;

  constructor() {
    super('learningos');
    this.use({ stack: 'dbcore', name: 'local-outbox', create: core => ({
      ...core,
      transaction: (names, mode, opts) => {
        if (mode === 'readwrite') {
          if (this.journaling && !names.includes('metadata')) names = [...names,'metadata'];
          if (this.vectorSources && names.some(n=>this.vectorSources!.has(n)) && !names.includes('semanticVectors')) {
            names = [...names,'semanticVectors'];
          }
        }
        return core.transaction(names,mode,opts);
      }
    }) });
    this.on('ready', async () => {
      if (selected() === 'local-service') (await import('./storage/outbox')).restoreJournal();
    });
    this.version(1).stores({
      articles: 'id',
      articleSummaries: 'id, createdAt',
      words: 'word, savedAt, srs.due',
      metadata: 'key'
    });
    this.version(2).stores({
      readingRecords: '[date+articleId], articleId',
      readingDays: 'date'
    });
    this.version(3).stores({
      translations: '[source+engine], lastUsed'
    });
    this.version(4).stores({
      wordTombstones: 'word',
      deviceReadingDays: '[date+deviceId], date',
      syncCheckpoints: 'key',
      syncAcknowledgements: '[owner+kind+key], owner'
    }).upgrade(async (tx) => {
      const ownDevice = await deviceId(tx.table('metadata'));
      await tx.table<StoredWord>('words').toCollection().modify((word) => {
        word.updatedAt = wordTimestamp(word);
      });
      const days = await tx.table<ReadingDay>('readingDays').toArray();
      await tx.table<DeviceReadingDay>('deviceReadingDays').bulkPut(days.map((day) => ({
        ...day, deviceId: ownDevice, updatedAt: 0
      })));
    });
    this.version(5).stores({
      exerciseSets: 'id, articleId',
      exerciseAttempts: '++id, setId'
    });
    this.version(6).stores({
      articleSummaries: 'id, createdAt, spaceId, studyStatus, deletedAt',
      materialBlobs: 'articleId, updatedAt',
      materialPages: '[articleId+page], articleId',
      bilingualTranslations: 'key, articleId, [articleId+scope], updatedAt',
      chatSessions: 'id, articleId, spaceId, updatedAt, createdAt',
      chatMessages: 'id, sessionId, [sessionId+createdAt], createdAt',
      captures: 'id, articleId, spaceId, knowledgePointId, flashcardId, createdAt',
      flashcards: 'id, spaceId, articleId, sourceType, sourceId, knowledgePointId, srs.due, updatedAt, deletedAt',
      spaces: 'id, category, status, updatedAt, createdAt, deletedAt',
      knowledgePoints: 'id, spaceId, parentId, level, masteryScore, updatedAt, deletedAt',
      studyTasks: 'id, spaceId, status, dueDate, priority, updatedAt, deletedAt',
      questionBank: 'id, spaceId, articleId, knowledgePointId, type, difficulty, createdAt, deletedAt',
      wrongQuestions: 'id, spaceId, questionId, knowledgePointId, status, nextReviewAt, updatedAt, deletedAt',
      exams: 'id, spaceId, status, createdAt, updatedAt, deletedAt',
      diagnosticSessions: 'id, spaceId, status, startedAt, updatedAt',
      memories: 'id, spaceId, category, status, updatedAt, deletedAt',
      timelineEvents: 'id, type, spaceId, articleId, createdAt',
      aiUsageLogs: 'id, providerId, model, feature, spaceId, createdAt',
      notifications: 'id, type, level, dedupeKey, createdAt, readAt',
      backups: 'id, reason, createdAt',
      trashItems: 'id, entityType, entityId, spaceId, deletedAt, expiresAt',
      pageViews: 'id, route, spaceId, articleId, enteredAt'
    });
    this.version(7).stores({
      dictEnCache: 'word, updatedAt'
    });
    this.version(8).stores({
      lessons: 'id, spaceId, [spaceId+index], date, status, updatedAt, deletedAt',
      lessonAssets: 'id, lessonId, spaceId, sha256, kind, processState, updatedAt, deletedAt',
      objects: 'sha256',
      lessonMarks: 'id, lessonId, spaceId, kind, resolved, createdAt, deletedAt',
      inquiries: 'id, spaceId, lessonId, articleId, sessionId, messageId, status, gapKind, createdAt, updatedAt, deletedAt',
      insights: 'id, status, gapKind, updatedAt',
      knowledgeNotes: 'id, layer, spaceId, lessonId, &path, updatedAt, deletedAt',
      noteProposals: 'id, noteId, fromNoteId, status, createdAt',
      examPlans: 'id, date, stage, *spaceIds, updatedAt, deletedAt',
      examSheets: 'id, planId, kind, createdAt, deletedAt',
      listeningProgress: 'articleId, updatedAt',
      writingAttempts: 'id, kind, createdAt, deletedAt',
      expressions: 'id, &textLower, updatedAt, deletedAt',
      skillEvidence: 'term, updatedAt',
      speakingReviews: 'id, articleId, createdAt, deletedAt'
    });
    this.version(9).stores({
      translationParagraphs: '[lookup+owner], lookup, owner, articleId',
      contextMeanings: 'key, lastUsed'
    }).upgrade(tx => backfill(tx.table('translationParagraphs'), tx.table('bilingualTranslations')));
    this.version(10).stores({vocabPlans:'id, updatedAt'}).upgrade(async tx => {
      await tx.table<Inquiry>('inquiries').toCollection().modify(fillKind);
      await tx.table<StoredWord>('words').toCollection().modify(fillMarked);
    });
    this.version(11).stores({ semanticVectors:'id' });
    this.version(12).stores({ vocabBooks: 'id' });
    this.version(13).stores({
      englishCoachSessions: 'id, updatedAt, createdAt',
      englishCoachMaterials: 'id, sessionId, createdAt',
      englishCoachTasks: 'id, sessionId, status, updatedAt',
      englishCoachDrafts: 'id, sessionId, updatedAt',
      englishCoachMessages: 'id, sessionId, createdAt'
    });
    this.version(14).stores({
      chatSessions: 'id, articleId, spaceId, updatedAt, createdAt, folderId, client',
      chatFolders: 'id, updatedAt'
    });
    this.on('ready', (database) => migrateLegacyReading(database as LearningDatabase), true);
  }
}

function parseLegacyReading(raw: string): ReadingRecord[] {
  let log: unknown;
  try {
    log = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!log || typeof log !== 'object' || Array.isArray(log)) return [];

  const records: ReadingRecord[] = [];
  for (const [date, words] of Object.entries(log)) {
    if (typeof words !== 'number' || !Number.isFinite(words) || words <= 0) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const midnight = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) continue;
    records.push({ date, articleId: '', words });
  }
  return records;
}

async function migrateLegacyReading(database: LearningDatabase): Promise<void> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LEGACY_LOG_KEY);
  } catch {
    return;
  }
  if (raw === null) return;

  const { metadata, readingRecords, readingDays, deviceReadingDays } = database;
  await database.transaction('rw', [metadata, readingRecords, readingDays, deviceReadingDays], async () => {
    if (await metadata.get(LEGACY_LOG_MIGRATED)) return;

    const records = parseLegacyReading(raw);
    if (records.length > 0) {
      const days = await readingDays.bulkGet(records.map(({ date }) => date));
      const ownDevice = await deviceId(metadata);
      const deviceDays = await deviceReadingDays.bulkGet(records.map(({ date }) => [date, ownDevice]));
      await readingRecords.bulkAdd(records);
      await readingDays.bulkPut(records.map(({ date, words }, i) => ({ date, words: (days[i]?.words ?? 0) + words })));
      await deviceReadingDays.bulkPut(records.map(({ date, words }, i) => ({
        date, deviceId: ownDevice, words: (deviceDays[i]?.words ?? 0) + words,
        updatedAt: deviceDays[i] ? nextUpdatedAt(deviceDays[i].updatedAt) : 0
      })));
    }
    await metadata.add({ key: LEGACY_LOG_MIGRATED });
  });

  // Commit the records and marker before removing the source. A failed cleanup is safe to retry.
  try {
    localStorage.removeItem(LEGACY_LOG_KEY);
  } catch {
    // Storage can become unavailable between reads and writes.
  }
}

export const db = new LearningDatabase();
db.on('ready', () => {
  if (typeof Worker !== 'undefined') {
    setTimeout(() => void import('./local/packs').then(async m => {
      if ((await m.list()).some(p=>p.pack==='embedding' && p.state==='installed')) {
        await (await import('./local/semantic')).getStatus();
      }
    }).catch(() => {}), 0);
  }
});
