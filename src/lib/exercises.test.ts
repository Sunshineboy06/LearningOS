import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  checkAnswer, createArticle, deleteArticle, deleteExerciseSet, exerciseAvailability, generateExercises, getArticle,
  listExerciseSets, listResults, lookup, onExercisesChanged, saveWord, setAiSettings,
  type ExerciseKind
} from './index';

const sentences = [
  'The students studied English in the morning.',
  'Their teacher opened the window for fresh air.',
  'The class practiced listening with short conversations.'
];
const settings = { apiKey: 'test-key', baseUrl: 'http://127.0.0.1:9988/v1', model: 'fixture' };
const fixtures = [
  { kind: 'choice', prompt: '学生们学习了什么？', options: ['Math', 'English', 'History'], answer: 1 },
  { kind: 'truefalse', prompt: '判断正误。', statement: sentences[1], answer: true },
  { kind: 'gapfill', prompt: '根据原文填空。', text: 'The students {{1}} {{2}} in the morning.',
    blanks: [{ answer: 'studied', options: ['studied', 'wrote'] }, { answer: 'English' }] },
  { kind: 'matching', prompt: '配对。', left: ['student', 'teacher', 'window'], right: ['老师', '窗户', '学生'], answer: [2, 0, 1] },
  { kind: 'order', prompt: '按原文排序。', items: [sentences[2], sentences[0], sentences[1]], answer: [1, 2, 0] },
  { kind: 'dictation', prompt: '听写原句。', answer: sentences[0] },
  { kind: 'discussion', prompt: '你会怎么练习听力？', reference: 'I would listen to short conversations.' },
  { kind: 'vocab', prompt: '复习生词。', items: [{ word: 'window', gloss: '窗户', sentence: sentences[1] }] }
] satisfies Array<{ kind: ExerciseKind; prompt: string } & Record<string, unknown>>;

const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const exerciseReply = (exercises: unknown[]) => reply(JSON.stringify({ exercises }));
const fakeAi = (respond: () => Response = () => exerciseReply(fixtures)) => {
  setAiSettings(settings);
  const fetcher = vi.fn((_url: RequestInfo | URL, request: RequestInit) => {
    expect(new Headers(request.headers).get('authorization')).toBe('Bearer test-key');
    return Promise.resolve(respond());
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

async function articleFrom(paragraphs = sentences) {
  return createArticle({
    title: 'Private title',
    source: 'https://example.invalid/private',
    kind: 'web',
    blocks: paragraphs.map((text) => ({ type: 'p', text }))
  });
}

async function saveExamples(id: string, words = ['study', 'teacher', 'window']) {
  for (const word of words) {
    const { entry } = await lookup(word);
    if (!entry) throw new Error('Missing dictionary fixture: ' + word);
    await saveWord(entry, { articleId: id, articleTitle: 'Article', sentence: 'Saved context for ' + word });
  }
}

afterEach(async () => {
  vi.unstubAllGlobals();
  setAiSettings(null);
  db.close({ disableAutoOpen: false });
  await Dexie.delete(db.name);
});

describe('AI exercise generation', () => {
  it('uses the existing loopback forwarder, sends only article text and stores the default eight-kind mix', async () => {
    const fetcher = fakeAi(() => reply('\x60\x60\x60json\n' + JSON.stringify({ exercises: fixtures }) + '\n\x60\x60\x60'));
    const article = await articleFrom();
    const set = await generateExercises(article.id);
    expect(set.source).toBe('ai');
    expect(set.exercises.map(({ id, kind }) => [id, kind])).toEqual(fixtures.map(({ kind }, i) => [String(i + 1), kind]));
    expect(await listExerciseSets(article.id)).toEqual([set]);
    expect(await exerciseAvailability(article.id)).toEqual({ ai: true, savedInArticle: 0 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [[url, request]] = fetcher.mock.calls;
    expect(String(url)).toMatch(/\/local-ai\/9988\/v1\/chat\/completions$/);
    const { messages } = JSON.parse(String(request.body));
    expect(messages[0].content).toContain('英语阅读出题');
    expect(JSON.parse(messages[1].content)).toEqual({ article: sentences.join('\n\n') });
  });

  it.each([
    ['choice index', 0, { answer: 3 }],
    ['choice evidence', 0, { answer: 0 }],
    ['true/false boolean', 1, { answer: 'true' }],
    ['false statement without evidence', 1, { answer: false }],
    ['wrong true statement', 1, { statement: 'An elephant entered the classroom.' }],
    ['missing gap', 2, { text: 'The students {{1}} in the morning.' }],
    ['repeated gap', 2, { text: 'The students {{1}} {{1}} in the morning.' }],
    ['zero-padded gap', 2, { text: 'The students {{01}} {{2}} in the morning.' }],
    ['gap answer outside article', 2, { blanks: [{ answer: 'learned' }, { answer: 'English' }] }],
    ['gap options missing the answer', 2, { blanks: [{ answer: 'studied', options: ['learned', 'taught'] }, { answer: 'English' }] }],
    ['matching duplicate index', 3, { answer: [2, 2, 0] }],
    ['matching out-of-bounds index', 3, { answer: [2, 3, 0] }],
    ['matching size', 3, { right: ['老师', '窗户'] }],
    ['order out-of-bounds index', 4, { answer: [1, 2, 3] }],
    ['order against article sequence', 4, { answer: [2, 1, 0] }],
    ['dictation outside article', 5, { answer: 'The dog chased a yellow ball.' }],
    ['discussion reference type', 6, { reference: false }],
    ['vocab sense type', 7, { items: [{ word: 'window', gloss: 5 }] }],
    ['vocab unrelated context', 7, { items: [{ word: 'window', gloss: '窗户', sentence: sentences[0] }] }]
  ])('rejects invalid %s twice without leaving a set', async (_name, index, override) => {
    const broken = { ...fixtures[index], ...override };
    const kind = broken.kind;
    const batch = kind === 'discussion' || kind === 'vocab' ? [broken] : [broken, broken, broken];
    const fetcher = fakeAi(() => exerciseReply(batch));
    const { id } = await articleFrom();
    await expect(generateExercises(id, { kinds: [kind], count: 3 })).rejects.toMatchObject({ name: 'AiError', code: 'parse' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await listExerciseSets(id)).toEqual([]);
  });

  it('drops a single malformed question while keeping the remaining valid exercises', async () => {
    const withOneBroken = fixtures.map((fixture, i) => (i === 1 ? { ...fixture, answer: 'true' } : fixture));
    const fetcher = fakeAi(() => exerciseReply(withOneBroken));
    const { id } = await articleFrom();
    const set = await generateExercises(id);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(set.exercises).toHaveLength(7);
    expect(set.exercises.some((ex) => ex.kind === 'truefalse')).toBe(false);
    expect(set.exercises.map((ex) => ex.id)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('accepts prose-wrapped JSON, grounded paraphrased choices/false statements, lemmatized vocab, and abbreviations', async () => {
    const richParagraphs = [
      'In the U.S. economy, Dr. Smith noted that students studied “deep reading” — a slow habit.',
      'The report from Acme Inc. showed steady growth across urban campuses.',
      'Researchers urged teachers to protect quiet study time.'
    ];
    const richFixtures = [
      {
        kind: 'choice',
        prompt: '文章提到学生培养了什么习惯？',
        options: ['Slow and attentive reading', 'Speed skimming', 'Group debates'],
        answer: 0,
        evidence: 'students studied “deep reading” — a slow habit.'
      },
      {
        kind: 'truefalse',
        prompt: '判断正误。',
        statement: 'Researchers did not urge teachers to protect quiet study time.',
        answer: false,
        evidence: richParagraphs[2]
      },
      {
        kind: 'gapfill',
        prompt: '填空。',
        text: 'The report from Acme Inc. showed {{1}} growth across urban campuses.',
        blanks: [{ answer: 'steady' }]
      },
      {
        kind: 'matching',
        prompt: '配对。',
        left: ['economy', 'campus'],
        right: ['校园', '经济'],
        answer: [1, 0]
      },
      {
        kind: 'order',
        prompt: '按原文排序。',
        items: [richParagraphs[2], richParagraphs[0], richParagraphs[1]],
        answer: [1, 2, 0]
      },
      {
        kind: 'dictation',
        prompt: '听写原句。',
        answer: 'In the U.S. economy, Dr. Smith noted that students studied "deep reading" - a slow habit.'
      },
      {
        kind: 'discussion',
        prompt: 'How do you protect quiet reading time?',
        reference: 'I silence notifications for thirty minutes.'
      },
      {
        kind: 'vocab',
        prompt: '生词表。',
        items: [
          { word: 'study', gloss: '学习', sentence: richParagraphs[0] },
          { word: 'nonexistent', gloss: '无效词条' }
        ]
      }
    ];
    const wrapped = `<think>plan 8 exercises</think>\n好的，以下是根据正文生成的练习：\n\`\`\`json\n${JSON.stringify({ exercises: richFixtures })}\n\`\`\``;
    const fetcher = fakeAi(() => reply(wrapped));
    const article = await articleFrom(richParagraphs);
    const set = await generateExercises(article.id);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(set.exercises).toHaveLength(8);
    const vocab = set.exercises.find((ex) => ex.kind === 'vocab');
    expect(vocab && vocab.kind === 'vocab' ? vocab.items : []).toEqual([
      { word: 'study', gloss: '学习', sentence: richParagraphs[0] }
    ]);
  });

  it('retries malformed JSON once, accepts a grounded false statement, and clamps the requested count', async () => {
    let requests = 0;
    const modified = { ...fixtures[1], statement: sentences[1].replace('window', 'door'), answer: false, evidence: sentences[1] };
    const fetcher = fakeAi(() => requests++ ? exerciseReply([modified, fixtures[1], modified]) : reply('broken {'));
    const { id } = await articleFrom();
    const set = await generateExercises(id, { kinds: ['truefalse', 'truefalse'], count: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(set.exercises[0]).toMatchObject({ kind: 'truefalse', answer: false });
    expect(set.exercises[0]).not.toHaveProperty('evidence');
    expect(set.exercises).toHaveLength(3);

    fakeAi(() => exerciseReply(Array.from({ length: 12 }, () => fixtures[0])));
    expect((await generateExercises(id, { kinds: ['choice'], count: 30 })).exercises).toHaveLength(12);
  });

  it('returns AiError for bad JSON and skips retry for an HTTP failure', async () => {
    const { id } = await articleFrom();
    const invalid = fakeAi(() => reply('not JSON'));
    await expect(generateExercises(id)).rejects.toMatchObject({ name: 'AiError', code: 'parse' });
    expect(invalid).toHaveBeenCalledTimes(2);
    const failed = fakeAi(() => new Response('failure', { status: 503 }));
    await expect(generateExercises(id)).rejects.toMatchObject({ name: 'AiError', code: 'http', status: 503 });
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('budgets long input by paragraph and sentence, and validates against the excerpt', async () => {
    const phrase = 'The observers kept a detailed record of each event. ';
    const article = await articleFrom([...sentences, phrase.repeat(200), 'A private late paragraph is omitted.']);
    const fetcher = fakeAi();
    await generateExercises(article.id);
    const messages = JSON.parse(String(fetcher.mock.calls[0][1].body)).messages;
    const content = JSON.parse(messages[1].content).article;
    expect(content).toContain(sentences.join('\n\n'));
    expect(content).toContain(phrase.trim());
    expect(content).not.toContain('private late paragraph');
    expect(content).toMatch(/event\.$/);
    expect(new TextEncoder().encode(JSON.stringify(content)).length).toBeLessThanOrEqual(6000);
  });

  it('cancels an in-flight generation without retrying or storing any exercise', async () => {
    setAiSettings(settings);
    const { id } = await articleFrom();
    const controller = new AbortController();
    let notify!: () => void;
    const began = new Promise<void>((resolve) => { notify = resolve; });
    const fetcher = vi.fn((_url, request) => new Promise((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
      notify();
    }));
    vi.stubGlobal('fetch', fetcher);
    const pending = generateExercises(id, {}, controller.signal);
    await began;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AiError', code: 'aborted' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await listExerciseSets(id)).toEqual([]);
  });

  it('does not commit a generated set if the article was deleted while waiting for AI', async () => {
    setAiSettings(settings);
    const { id } = await articleFrom();
    let finish!: (value: Response) => void;
    let notify!: () => void;
    const began = new Promise<void>((resolve) => { notify = resolve; });
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { finish = resolve; notify(); }));
    const pending = generateExercises(id);
    await began;
    await deleteArticle(id);
    finish(exerciseReply(fixtures));
    await expect(pending).rejects.toMatchObject({ code: 'not-found' });
    expect(await db.exerciseSets.count()).toBe(0);
  });
});

describe('saved-word generation', () => {
  it('counts distinct headwords actually present, uses inflections and local dictionary glosses, and honors kinds and count', async () => {
    const { id } = await articleFrom();
    await saveExamples('another-article', ['study', 'teacher', 'window', 'elephant']);
    expect(await exerciseAvailability(id)).toEqual({ ai: false, savedInArticle: 3 });
    const set = await generateExercises(id);
    expect(set.source).toBe('words');
    expect(set.exercises).toHaveLength(7);
    expect(new Set(set.exercises.map(({ kind }) => kind))).toEqual(new Set(['gapfill', 'matching', 'dictation', 'vocab']));
    expect(set.exercises).toContainEqual(expect.objectContaining({
      kind: 'gapfill', text: 'The students {{1}} English in the morning.', blanks: [{ answer: 'studied' }]
    }));
    const firstMatch = set.exercises.find((exercise) => exercise.kind === 'matching')!;
    const { entry } = await lookup('study');
    expect(firstMatch.right[firstMatch.answer[firstMatch.left.indexOf('study')]]).toBe(entry?.senses[0].meaning);
    const only = await generateExercises(id, { source: 'words', kinds: ['dictation'], count: 12 });
    expect(only.exercises).toHaveLength(12);
    expect(only.exercises.every((item) => item.kind === 'dictation' && sentences.includes(item.answer))).toBe(true);
    expect(await listExerciseSets(id)).toHaveLength(2);
  });

  it('rejects missing articles, short texts, insufficient matching saved words and unconfigured forced AI', async () => {
    const { id } = await articleFrom();
    const short = await articleFrom(['The students studied English in class.', 'A very long heading without any punctuation']);
    await saveExamples(id, ['study', 'teacher', 'elephant']);
    await expect(generateExercises('absent')).rejects.toMatchObject({ code: 'not-found' });
    await expect(generateExercises(short.id)).rejects.toMatchObject({ code: 'too-short' });
    await expect(generateExercises(id)).rejects.toMatchObject({ code: 'no-source' });
    await expect(generateExercises(id, { source: 'ai' })).rejects.toMatchObject({ name: 'AiError', code: 'no-key' });
  });
});

describe('grading and persistence', () => {
  it('grades every kind, keeps latest attempts, and signals only completed changes', async () => {
    const fetcher = fakeAi();
    const listener = vi.fn();
    const unsubscribe = onExercisesChanged(listener);
    try {
      const { id } = await articleFrom();
      const set = await generateExercises(id);
      setAiSettings(null);
      const answer = (i: number, value: Parameters<typeof checkAnswer>[2]) => checkAnswer(set.id, set.exercises[i].id, value);
      expect(await answer(0, 1)).toMatchObject({ score: 1, correct: true });
      expect(await answer(0, 0)).toMatchObject({ score: 0, correct: false });
      expect(await answer(1, false)).toMatchObject({ score: 0, correct: false });
      expect(await answer(1, true)).toMatchObject({ score: 1, correct: true });
      expect(await answer(2, new Proxy([' Studied ', 'Spanish'], {}))).toMatchObject({ score: 0.5, correct: false });
      expect((await answer(3, [2, 1, 0])).score).toBeCloseTo(1 / 3);
      expect((await answer(4, [1, 0, 2])).score).toBeCloseTo(1 / 3);
      expect(await answer(5, 'THE STUDENTS STUDIED ENGLISH, IN THE MORNING!')).toMatchObject({ score: 1, correct: true });
      expect((await answer(5, 'The students studied English in the evening.')).score).toBeCloseTo(6 / 7);
      expect((await answer(5, 'The morning in the students studied English.')).score).toBeLessThan(1);
      expect(await answer(6, 'I would listen to the radio.')).toEqual({ exerciseId: '7', answeredAt: expect.any(Number) });
      expect(await answer(7, true)).toEqual({ exerciseId: '8', answeredAt: expect.any(Number) });
      expect(fetcher).toHaveBeenCalledTimes(1);

      const results = await listResults(set.id);
      expect(results).toHaveLength(8);
      expect(results.find((result) => result.exerciseId === '1')).toMatchObject({ score: 0 });
      expect(await db.exerciseAttempts.where('setId').equals(set.id).count()).toBe(12);
      db.close({ disableAutoOpen: false });
      expect(await listResults(set.id)).toEqual(results);
      expect(await listExerciseSets(id)).toEqual([set]);
      await deleteExerciseSet(set.id);
      expect(await listResults(set.id)).toEqual([]);
      expect(listener).toHaveBeenCalledTimes(14);
      await expect(answer(0, 1)).rejects.toMatchObject({ code: 'not-found' });
    } finally {
      unsubscribe();
    }
  });

  it('saves discussion answers before feedback and keeps them when feedback fails or is too long', async () => {
    fakeAi();
    const { id } = await articleFrom();
    const set = await generateExercises(id);
    const exercise = set.exercises.find(({ kind }) => kind === 'discussion')!;
    const success = fakeAi(() => reply(JSON.stringify({ feedback: '观点清楚。可以用具体的例子。' })));
    const result = await checkAnswer(set.id, exercise.id, 'I would listen to short conversations.');
    expect(result.feedback).toBe('观点清楚。可以用具体的例子。');
    expect(success).toHaveBeenCalledTimes(1);
    fakeAi(() => reply(JSON.stringify({ feedback: '一句。两句。三句。四句。' })));
    expect((await checkAnswer(set.id, exercise.id, 'I practice every day.')).feedback).toBeUndefined();
    fakeAi(() => new Response('', { status: 503 }));
    const last = await checkAnswer(set.id, exercise.id, 'I use the radio to practice.');
    expect(last.feedback).toBeUndefined();
    expect(await listResults(set.id)).toEqual([last]);
    expect((await db.exerciseAttempts.toArray()).map(({ answer }) => answer)).toEqual([
      'I would listen to short conversations.', 'I practice every day.', 'I use the radio to practice.'
    ]);
  });

  it('keeps the latest submission if an older discussion receives feedback later', async () => {
    fakeAi();
    const { id } = await articleFrom();
    const set = await generateExercises(id);
    const exercise = set.exercises.find(({ kind }) => kind === 'discussion')!;
    let finish!: (value: Response) => void;
    let notify!: () => void;
    const began = new Promise<void>((resolve) => { notify = resolve; });
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { finish = resolve; notify(); }));
    const pending = checkAnswer(set.id, exercise.id, 'My first answer.');
    await began;
    const saved = await db.exerciseAttempts.where('setId').equals(set.id).first();
    expect(saved?.answer).toBe('My first answer.');
    setAiSettings(null);
    const latest = await checkAnswer(set.id, exercise.id, 'My latest answer.');
    finish(reply(JSON.stringify({ feedback: '加一个具体的例子。' })));
    expect((await pending).feedback).toBe('加一个具体的例子。');
    expect(await listResults(set.id)).toEqual([latest]);
  });

  it('does not recreate a deleted attempt when discussion feedback arrives', async () => {
    fakeAi();
    const { id } = await articleFrom();
    const set = await generateExercises(id);
    const exercise = set.exercises.find(({ kind }) => kind === 'discussion')!;
    let finish!: (value: Response) => void;
    let notify!: () => void;
    const began = new Promise<void>((resolve) => { notify = resolve; });
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { finish = resolve; notify(); }));
    const pending = checkAnswer(set.id, exercise.id, 'I would repeat the sentence.');
    await began;
    await deleteExerciseSet(set.id);
    finish(reply(JSON.stringify({ feedback: '加一个具体的例子。' })));
    expect((await pending).feedback).toBeUndefined();
    expect(await db.exerciseAttempts.count()).toBe(0);
  });

  it('upgrades a v4 database with existing data and cascades only the deleted article', async () => {
    const legacy = new Dexie(db.name);
    legacy.version(4).stores({
      articles: 'id', articleSummaries: 'id, createdAt', words: 'word, savedAt, srs.due', metadata: 'key',
      readingRecords: '[date+articleId], articleId', readingDays: 'date', translations: '[source+engine], lastUsed',
      wordTombstones: 'word', deviceReadingDays: '[date+deviceId], date', syncCheckpoints: 'key',
      syncAcknowledgements: '[owner+kind+key], owner'
    });
    await legacy.open();
    const summary = { id: 'pre-D1', title: 'Previously imported', createdAt: 1, updatedAt: 2, wordCount: 21, progress: 0.5, kind: 'text' };
    const blocks = sentences.map((text) => ({ type: 'p', text }));
    await legacy.table('articleSummaries').add(summary);
    await legacy.table('articles').add({ id: summary.id, blocks });
    await legacy.table('metadata').add({ key: 'device-id', value: 'existing-device' });
    await legacy.table('readingDays').add({ date: '2026-11-18', words: 12 });
    await legacy.table('translations').add({ source: 'test', engine: 'ai', text: '译文', lastUsed: 2 });
    legacy.close();

    expect(await getArticle(summary.id)).toEqual({ ...summary, blocks });
    expect(await db.metadata.get('device-id')).toEqual({ key: 'device-id', value: 'existing-device' });
    expect(await db.readingDays.get('2026-11-18')).toMatchObject({ words: 12 });
    expect(await db.translations.get(['test', 'ai'])).toMatchObject({ text: '译文' });
    expect(db.verno).toBe(13);
    fakeAi();
    const other = await articleFrom();
    const sets = await Promise.all([generateExercises(summary.id), generateExercises(summary.id), generateExercises(other.id)]);
    await Promise.all(sets.map((set) => checkAnswer(set.id, set.exercises[0].id, 1)));
    const listener = vi.fn();
    const unsubscribe = onExercisesChanged(listener);
    try {
      await deleteArticle(summary.id);
      expect(await listExerciseSets(summary.id)).toEqual([]);
      expect(await listResults(sets[0].id)).toEqual([]);
      expect(await listResults(sets[1].id)).toEqual([]);
      expect(await listExerciseSets(other.id)).toEqual([sets[2]]);
      expect(await listResults(sets[2].id)).toHaveLength(1);
      expect(await db.exerciseAttempts.count()).toBe(1);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });
});
