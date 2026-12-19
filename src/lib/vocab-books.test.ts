import { beforeEach, describe, expect, it } from 'vitest';
import * as lib from './index';
import { db } from './db';

const BOOK_IDS = [
  'cet4-frequency',
  'cet4-syllabus',
  'cet6-frequency',
  'cet6-new',
  'cet6-full',
  'kaoyan-frequency',
  'kaoyan-syllabus',
  'ielts-awl',
  'ielts-core',
  'toefl-core',
  'toefl-syllabus'
];

async function clearVocabData() {
  await Promise.all([
    db.vocabBooks.clear(),
    db.metadata.clear(),
    db.words.clear(),
    db.wordTombstones.clear(),
    db.vocabPlans.clear(),
    db.timelineEvents.clear()
  ]);
}

beforeEach(async () => {
  await clearVocabData();
});

describe('vocabulary books (core)', () => {
  it('exposes the 11-book catalogue for the five goals with empty initial state', async () => {
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: false, goals: [] });
    const books = await lib.listVocabBooks();
    expect(books.map((book) => book.id)).toEqual(BOOK_IDS);
    expect(new Set(books.map((book) => book.goal))).toEqual(
      new Set(['cet4', 'cet6', 'kaoyan', 'ielts', 'toefl'])
    );
    expect(books.every((book) => !book.added && !book.active)).toBe(true);
    for (const book of books) {
      expect(book.wordCount).toBeGreaterThan(0);
      expect(book.title.length).toBeGreaterThan(0);
      expect(book.subtitle.length).toBeGreaterThan(0);
      expect(book.description.length).toBeGreaterThan(0);
      expect(book.frequencyLabel.length).toBeGreaterThan(0);
      expect(book.difficultyLabel.length).toBeGreaterThan(0);
      expect(book.sourceNote.length).toBeGreaterThan(20);
      expect(book.memorizedCount).toBe(0);
      expect(book.progress).toBe(0);
    }
    expect(await lib.listMyVocabBooks()).toEqual([]);
    expect(await lib.getVocabBookToday()).toEqual({
      book: null,
      newWords: [],
      learnedToday: 0,
      dailyNew: 10,
      dueCount: 0,
      otherBooks: []
    });
  });

  it('chooseVocabGoals adds books idempotently, sets active and keeps existing books', async () => {
    await lib.chooseVocabGoals(['cet4', 'ielts']);
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: true, goals: ['cet4', 'ielts'] });
    let mine = await lib.listMyVocabBooks();
    expect(mine.map((book) => book.id)).toEqual([
      'cet4-frequency', 'cet4-syllabus', 'ielts-awl', 'ielts-core'
    ]);
    expect(mine.filter((book) => book.active).map((book) => book.id)).toEqual(['cet4-frequency']);

    await lib.chooseVocabGoals(['cet4', 'ielts']);
    expect((await lib.listMyVocabBooks()).map((book) => book.id)).toEqual([
      'cet4-frequency', 'cet4-syllabus', 'ielts-awl', 'ielts-core'
    ]);

    await expect(lib.chooseVocabGoals(['work' as never])).rejects.toThrow();
    await expect(lib.chooseVocabGoals(['cet4', 'daily' as never])).rejects.toThrow();
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: true, goals: ['cet4', 'ielts'] });

    // Replacing the goal list adds the new goal's books but never deletes old books or resets active.
    await lib.chooseVocabGoals(['cet6']);
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: true, goals: ['cet6'] });
    mine = await lib.listMyVocabBooks();
    expect(mine.map((book) => book.id)).toEqual([
      'cet4-frequency', 'cet4-syllabus', 'cet6-frequency', 'cet6-new', 'cet6-full',
      'ielts-awl', 'ielts-core'
    ]);
    expect(mine.filter((book) => book.active).map((book) => book.id)).toEqual(['cet4-frequency']);
  });

  it('adds, switches and removes books without touching global memorized state', async () => {
    await lib.addVocabBook('kaoyan-frequency');
    await lib.addVocabBook('kaoyan-frequency');
    let mine = await lib.listMyVocabBooks();
    expect(mine.map((book) => book.id)).toEqual(['kaoyan-frequency']);
    expect(mine[0].active).toBe(true);

    await lib.addVocabBook('toefl-core');
    expect((await lib.listMyVocabBooks()).map((book) => book.id)).toEqual(['kaoyan-frequency', 'toefl-core']);
    await lib.setActiveVocabBook('toefl-core');
    expect((await lib.listMyVocabBooks()).filter((book) => book.active).map((book) => book.id)).toEqual(['toefl-core']);
    await expect(lib.setActiveVocabBook('ielts-core')).rejects.toThrow();
    await expect(lib.addVocabBook('not-a-book')).rejects.toThrow();

    const learned = await lib.learnVocabBookWord('issue', 3);
    expect(learned.memorized).toBe(true);

    await lib.removeVocabBook('toefl-core');
    mine = await lib.listMyVocabBooks();
    expect(mine.map((book) => book.id)).toEqual(['kaoyan-frequency']);
    expect(mine[0].active).toBe(true);
    expect((await lib.getSavedWord('issue'))?.memorized).toBe(true);

    await lib.removeVocabBook('kaoyan-frequency');
    expect(await lib.listMyVocabBooks()).toEqual([]);
    expect((await lib.getVocabBookToday()).book).toBeNull();
    expect((await lib.getSavedWord('issue'))?.memorized).toBe(true);
  });

  it('returns ordered, limited daily new words and recalculates when words are memorized', async () => {
    await lib.chooseVocabGoals(['cet4']);
    await expect(lib.setVocabDailyNew(0)).rejects.toThrow();
    await expect(lib.setVocabDailyNew(201)).rejects.toThrow();
    await expect(lib.setVocabDailyNew(1.5)).rejects.toThrow();
    await lib.setVocabDailyNew(3);

    const today = await lib.getVocabBookToday();
    expect(today.dailyNew).toBe(3);
    expect(today.book?.id).toBe('cet4-frequency');
    expect(today.book?.active).toBe(true);
    expect(today.learnedToday).toBe(0);
    expect(today.newWords.map((word) => word.word)).toEqual(['online', 'accord', 'career']);
    expect(today.newWords.map((word) => word.order)).toEqual([1, 2, 3]);
    expect(today.newWords.every((word) => (word.meta.examFrequency ?? 0) > 0)).toBe(true);
    expect(today.newWords.every((word) => word.entry.senses.length > 0)).toBe(true);
    expect(today.otherBooks).toEqual([
      { id: 'cet4-syllabus', title: '四级大纲词', progress: 0, remaining: 4074 }
    ]);

    const learned = await lib.learnVocabBookWord('Online', 3);
    expect(learned.word).toBe('online');
    expect(learned.memorized).toBe(true);
    expect(learned.memorizedAt).toBeGreaterThan(0);
    expect(learned.contexts).toEqual([]);
    expect(learned.srs.reps).toBe(1);
    expect(typeof today.dueCount).toBe('number');

    const after = await lib.getVocabBookToday();
    expect(after.learnedToday).toBe(1);
    expect(after.book?.memorizedCount).toBe(1);
    expect(after.book?.progress).toBeCloseTo(1 / 527);
    expect(after.newWords.map((word) => word.word)).toEqual(['accord', 'career']);
    expect(after.newWords.some((word) => word.word === 'online')).toBe(false);
  });

  it('learns over an existing reading-saved word while preserving contexts and keeping idempotency', async () => {
    await lib.chooseVocabGoals(['cet4']);
    const hit = await lib.lookup('accord');
    expect(hit.entry).not.toBeNull();
    const saved = await lib.saveWord(hit.entry!, {
      articleId: 'art-1',
      articleTitle: 'Test article',
      sentence: 'They reached an accord.'
    });
    expect(saved.memorized).not.toBe(true);
    expect(saved.contexts).toHaveLength(1);

    const learned = await lib.learnVocabBookWord(' ACCORD ', 4);
    expect(learned.word).toBe('accord');
    expect(learned.memorized).toBe(true);
    expect(learned.contexts).toEqual(saved.contexts);
    expect(learned.savedAt).toBe(saved.savedAt);
    expect(learned.entry.word).toBe('accord');
    expect(learned.srs.reps).toBe(1);

    const again = await lib.learnVocabBookWord('accord', 1);
    expect(again.srs).toEqual(learned.srs);
    expect(again.memorizedAt).toBe(learned.memorizedAt);
  });

  it('shares memorized state across overlapping books and reopens words after unmarking', async () => {
    await lib.chooseVocabGoals(['cet4', 'cet6']);
    await lib.addVocabBook('cet6-full');
    await lib.setVocabDailyNew(60);
    await lib.setActiveVocabBook('cet6-full');

    const beforeToday = await lib.getVocabBookToday();
    expect(beforeToday.newWords.some((word) => word.word === 'make')).toBe(true);
    const before = await lib.listVocabBooks();
    const c4Before = before.find((book) => book.id === 'cet4-syllabus')!;
    const c6Before = before.find((book) => book.id === 'cet6-full')!;

    const learned = await lib.learnVocabBookWord('make', 3);
    expect(learned.memorized).toBe(true);

    let books = await lib.listVocabBooks();
    const c4 = books.find((book) => book.id === 'cet4-syllabus')!;
    const c6 = books.find((book) => book.id === 'cet6-full')!;
    expect(c4.memorizedCount).toBe(c4Before.memorizedCount + 1);
    expect(c6.memorizedCount).toBe(c6Before.memorizedCount + 1);
    expect(c4.progress).toBeGreaterThan(c4Before.progress);
    expect(c6.progress).toBeGreaterThan(c6Before.progress);

    const activeToday = await lib.getVocabBookToday();
    expect(activeToday.book?.id).toBe('cet6-full');
    expect(activeToday.learnedToday).toBe(1);
    expect(activeToday.newWords.some((word) => word.word === 'make')).toBe(false);

    const again = await lib.learnVocabBookWord('make', 1);
    expect(again.srs).toEqual(learned.srs);

    await lib.setActiveVocabBook('cet4-syllabus');
    const c4Today = await lib.getVocabBookToday();
    expect(c4Today.book?.id).toBe('cet4-syllabus');
    expect(c4Today.learnedToday).toBe(1);
    expect(c4Today.newWords.some((word) => word.word === 'make')).toBe(false);
    expect(c4Today.otherBooks.some(
      (book) => book.id === 'cet6-full' && book.remaining === c6.wordCount - c6.memorizedCount
    )).toBe(true);

    const unmarked = await lib.setWordMemorized('MAKE', false);
    expect(unmarked?.memorized).toBe(false);
    expect(unmarked?.memorizedAt).toBeUndefined();
    books = await lib.listVocabBooks();
    expect(books.find((book) => book.id === 'cet4-syllabus')!.memorizedCount).toBe(c4Before.memorizedCount);
    expect(books.find((book) => book.id === 'cet6-full')!.memorizedCount).toBe(c6Before.memorizedCount);

    const reopened = await lib.getVocabBookToday();
    expect(reopened.learnedToday).toBe(0);
    expect(reopened.newWords.some((word) => word.word === 'make')).toBe(true);

    const remarked = await lib.setWordMemorized('make', true);
    expect(remarked?.memorized).toBe(true);
    expect(remarked?.memorizedAt).toBeGreaterThan(0);
    expect(remarked?.srs).toEqual(unmarked!.srs);
    expect((await lib.getVocabBookToday()).newWords.some((word) => word.word === 'make')).toBe(false);
  });

  it('creates a word from the total vocabulary when marked memorized and rejects unknown words', async () => {
    await lib.chooseVocabGoals(['cet4']);
    const created = await lib.setWordMemorized('abandon', true);
    expect(created?.word).toBe('abandon');
    expect(created?.memorized).toBe(true);
    expect(created?.contexts).toEqual([]);
    expect(created?.entry.word).toBe('abandon');
    expect(await lib.getSavedWord('abandon')).toMatchObject({ memorized: true });
    expect((await lib.listVocabBooks()).find((book) => book.id === 'cet4-syllabus')!.memorizedCount).toBe(1);

    expect(await lib.setWordMemorized('zzzznotaword', false)).toBeUndefined();
    await expect(lib.setWordMemorized('zzzznotaword', true)).rejects.toThrow();
    await expect(lib.learnVocabBookWord('zzzznotaword', 3)).rejects.toThrow();
  });

  it('treats legacy saved words without memorized as unmemorized and upgrades them in place', async () => {
    await lib.chooseVocabGoals(['cet4']);
    const hit = await lib.lookup('accord');
    const saved = await lib.saveWord(hit.entry!, {
      articleId: 'old-article',
      articleTitle: 'Old',
      sentence: 'An old saved word.'
    });
    expect(saved.memorized).toBeUndefined();
    expect((await lib.getVocabBookToday()).newWords.some((word) => word.word === 'accord')).toBe(true);
    const upgraded = await lib.learnVocabBookWord('accord', 3);
    expect(upgraded.memorized).toBe(true);
    expect(upgraded.savedAt).toBe(saved.savedAt);
    expect(upgraded.contexts).toEqual(saved.contexts);
  });

  it('persists goals, books, active book, dailyNew and memorized state through backups', async () => {
    await lib.chooseVocabGoals(['cet4', 'cet6']);
    await lib.addVocabBook('ielts-awl');
    await lib.setActiveVocabBook('cet4-syllabus');
    await lib.setVocabDailyNew(25);
    await lib.learnVocabBookWord('accord', 3);

    const exported = await lib.exportBackupJson();
    expect(exported.counts.vocabBooks).toBe(6);
    await clearVocabData();
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: false, goals: [] });

    await lib.importBackupJson(exported.json, { mode: 'replace', skipPreRestoreSnapshot: true });
    expect(await lib.getVocabGoalState()).toEqual({ onboarded: true, goals: ['cet4', 'cet6'] });
    const mine = await lib.listMyVocabBooks();
    expect(mine.map((book) => book.id)).toEqual([
      'cet4-frequency', 'cet4-syllabus', 'cet6-frequency', 'cet6-new', 'cet6-full', 'ielts-awl'
    ]);
    expect(mine.filter((book) => book.active).map((book) => book.id)).toEqual(['cet4-syllabus']);
    const today = await lib.getVocabBookToday();
    expect(today.dailyNew).toBe(25);
    expect(today.learnedToday).toBe(1);
    expect((await lib.getSavedWord('accord'))?.memorized).toBe(true);

    // A previous schema-version-10 backup without vocabBooks must still import cleanly.
    const legacy = JSON.parse(exported.json) as {
      schemaVersion: number;
      tables: Record<string, unknown>;
      counts: Record<string, number>;
    };
    legacy.schemaVersion = 10;
    delete legacy.tables.vocabBooks;
    delete legacy.counts.vocabBooks;
    await expect(
      lib.importBackupJson(JSON.stringify(legacy), { mode: 'merge', skipPreRestoreSnapshot: true })
    ).resolves.toBeDefined();
    expect((await lib.listMyVocabBooks()).length).toBe(6);
  });
});
