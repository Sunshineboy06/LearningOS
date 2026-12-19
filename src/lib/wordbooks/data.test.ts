import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { exactEntry } from '../dict';
import { VOCAB_GOALS, WORD_BOOKS, loadWordBookData, loadWordBookWordIndex } from './index';

const EXPECTED_COUNTS: Record<string, number> = {
  'cet4-frequency': 527,
  'cet4-syllabus': 4074,
  'cet6-frequency': 500,
  'cet6-new': 1262,
  'cet6-full': 5332,
  'kaoyan-frequency': 1200,
  'kaoyan-syllabus': 4801,
  'ielts-awl': 612,
  'ielts-core': 2000,
  'toefl-core': 2000,
  'toefl-syllabus': 6970
};
const BOOK_IDS = Object.keys(EXPECTED_COUNTS);

describe('generated vocabulary book data', () => {
  it('catalogue covers exactly the five goals and eleven book slugs', () => {
    expect([...VOCAB_GOALS]).toEqual(['cet4', 'cet6', 'kaoyan', 'ielts', 'toefl']);
    expect(WORD_BOOKS.map((book) => book.id)).toEqual(BOOK_IDS);
    expect(new Set(WORD_BOOKS.map((book) => book.goal))).toEqual(new Set(VOCAB_GOALS));
    const orders = WORD_BOOKS.map((book) => book.recommendedOrder);
    expect(new Set(orders).size).toBe(WORD_BOOKS.length);
    for (const book of WORD_BOOKS) {
      expect(book.wordCount).toBe(EXPECTED_COUNTS[book.id]);
      expect(book.title.length).toBeGreaterThan(0);
      expect(book.sourceNote.length).toBeGreaterThan(20);
    }
  });

  it('word lists are ordered, unique, valid, match the word index and carry metadata', async () => {
    const index = await loadWordBookWordIndex();
    const violations: string[] = [];
    for (const book of WORD_BOOKS) {
      const data = await loadWordBookData(book.id);
      expect(data.id).toBe(book.id);
      expect(data.words.length).toBe(book.wordCount);
      expect(data.words.length).toBeGreaterThan(0);
      expect(data.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(data.sourceNote).toBe(book.sourceNote);
      expect(index[book.id]).toEqual(data.words.map((row) => row.word));
      const seen = new Set<string>();
      data.words.forEach((row, i) => {
        const at = `${book.id}[${i}] ${row.word}`;
        if (row.order !== i + 1) violations.push(`${at}: order ${row.order}`);
        if (row.word !== row.word.toLowerCase()) violations.push(`${at}: not lower case`);
        if (!/^[a-z][a-z'-]*$/.test(row.word)) violations.push(`${at}: bad spelling`);
        if (seen.has(row.word)) violations.push(`${at}: duplicate`);
        seen.add(row.word);
        if (!['basic', 'core', 'advanced', 'hard'].includes(row.difficulty)) violations.push(`${at}: difficulty`);
        if (row.rank !== undefined) {
          if (!Number.isSafeInteger(row.rank) || row.rank <= 0) violations.push(`${at}: rank ${row.rank}`);
          if (row.rank <= 2000 && row.difficulty !== 'basic') violations.push(`${at}: rank<=2000 not basic`);
          if (row.rank > 5000 && row.rank <= 10000 && row.difficulty === 'hard') violations.push(`${at}: rank<=10000 hard`);
        }
        if (row.cefr !== undefined) {
          if (!/^(A1|A2|B1|B2|C1|C2)$/.test(row.cefr)) violations.push(`${at}: cefr ${row.cefr}`);
          if ((row.cefr === 'A1' || row.cefr === 'A2') && row.difficulty !== 'basic') violations.push(`${at}: A-level not basic`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('frequency books are sorted by exam frequency and only cet6-frequency has examples', async () => {
    const cet4 = await loadWordBookData('cet4-frequency');
    expect(cet4.words.every((row) => row.examFrequency !== undefined && row.examFrequency >= 2)).toBe(true);
    expect(cet4.words.every((row, i) => i === 0 || (cet4.words[i - 1].examFrequency ?? 0) >= (row.examFrequency ?? 0))).toBe(true);
    expect(cet4.words.some((row) => row.word === 'online' && row.examFrequency === 126)).toBe(true);

    const cet6 = await loadWordBookData('cet6-frequency');
    expect(cet6.words).toHaveLength(500);
    expect(cet6.words.every((row) => (row.examFrequency ?? 0) > 0)).toBe(true);
    expect(cet6.words.every((row, i) => i === 0 || (cet6.words[i - 1].examFrequency ?? 0) >= (row.examFrequency ?? 0))).toBe(true);
    expect(cet6.words.filter((row) => row.example).length).toBe(413);
    for (const row of cet6.words) {
      if (!row.example) continue;
      expect(row.example).not.toMatch(/[\r\n]/);
      expect(row.example.length).toBeLessThanOrEqual(241);
    }

    for (const id of BOOK_IDS.filter((bookId) => bookId !== 'cet4-frequency' && bookId !== 'cet6-frequency')) {
      const data = await loadWordBookData(id);
      expect(data.words.every((row) => row.examFrequency === undefined)).toBe(true);
      expect(data.words.every((row) => row.example === undefined)).toBe(true);
    }
  });

  it('syllabus books contain the expected vocabulary and general-frequency books are rank-sorted', async () => {
    const c4 = await loadWordBookData('cet4-syllabus');
    const c6new = await loadWordBookData('cet6-new');
    const c6full = await loadWordBookData('cet6-full');
    const w4 = new Set(c4.words.map((row) => row.word));
    const w6 = new Set(c6new.words.map((row) => row.word));
    const wf = new Set(c6full.words.map((row) => row.word));

    expect(w4.has('abandon')).toBe(true);
    expect(w4.has('according to')).toBe(false);
    expect(w4.has('march')).toBe(true);
    expect(w4.has('may')).toBe(true);
    expect(w6.has('cliché')).toBe(false);
    expect(w6.has('appropriate')).toBe(true);
    expect([...w4].every((word) => wf.has(word))).toBe(true);
    expect([...w6].every((word) => wf.has(word))).toBe(true);

    const awl = await loadWordBookData('ielts-awl');
    expect(awl.words.slice(0, 5).map((row) => row.word)).toEqual([
      'abandon', 'abstract', 'academy', 'access', 'accelerate'
    ]);
    expect((await loadWordBookData('kaoyan-syllabus')).words).toHaveLength(4801);
    expect((await loadWordBookData('toefl-syllabus')).words).toHaveLength(6970);

    for (const id of [
      'cet4-syllabus', 'cet6-new', 'cet6-full', 'kaoyan-frequency',
      'kaoyan-syllabus', 'ielts-core', 'toefl-core', 'toefl-syllabus'
    ]) {
      const data = await loadWordBookData(id);
      expect(data.words.every(
        (row, i) => i === 0 || (data.words[i - 1].rank ?? Infinity) <= (row.rank ?? Infinity)
      )).toBe(true);
    }
  });

  it('sampled words resolve through the runtime dictionary and SOURCES carries attribution', async () => {
    for (const book of WORD_BOOKS) {
      const data = await loadWordBookData(book.id);
      const samples = [data.words[0], data.words[Math.floor(data.words.length / 2)], data.words[data.words.length - 1]];
      for (const row of samples) {
        const entry = await exactEntry(row.word);
        expect(entry.senses.length).toBeGreaterThan(0);
      }
    }
    const sources = await readFile(resolve(process.cwd(), 'src/lib/wordbooks/SOURCES.md'), 'utf8');
    for (const needle of [
      'CC BY 4.0', 'MIT', 'fastknow wordlists', 'CEFR-J Wordlist 1.5',
      'luoriwanqiu/dsh-awl-vocab', 'cet4-sense-freq', 'wangjiuyi543-ui/cet6-vocabulary',
      'imfiiish/wordlists', 'skywind3000/ECDICT'
    ]) {
      expect(sources).toContain(needle);
    }
    const catalog = await readFile(resolve(process.cwd(), 'src/lib/wordbooks/catalog.ts'), 'utf8');
    expect(catalog).toContain('cet4-frequency');
    expect(catalog).toContain('toefl-syllabus');
  });
});
