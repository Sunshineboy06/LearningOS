// Coordinator-owned acceptance guard. Do not edit or delete: if this fails, the
// public contract in src/lib/index.ts was broken.
import { describe, expect, it } from 'vitest';
import * as lib from './index';

const FUNCTIONS = [
  'listArticles', 'getArticle', 'createArticle', 'updateProgress', 'deleteArticle', 'ensureSampleArticle', 'onArticlesChanged',
  'importText', 'importHtml', 'importFile', 'listenForBookmarklet', 'bookmarkletSource',
  'lookup',
  'saveWord', 'unsaveWord', 'getSavedWord', 'listSavedWords', 'savedForms', 'onWordsChanged',
  'dueWords', 'dueCount', 'reviewWord', 'previewIntervals',
  'ttsSupported', 'listVoices', 'getVoiceId', 'setVoiceId', 'speakWord', 'readAloud',
  'getAiSettings', 'setAiSettings', 'aiConfigured', 'explainInContext', 'testAiConnection',
  'wordAtPoint', 'sentenceAt', 'countWords', 'findFormRanges',
  'getHomeStats', 'logReading', 'getDailyGoal', 'setDailyGoal', 'onStatsChanged',
  'translateText', 'translationEngines',
  'accountAvailable', 'getCurrentUser', 'register', 'login', 'logout', 'changePassword', 'deleteAccount',
  'syncNow', 'getSyncStatus', 'onSyncStatus', 'onAccountChanged',
  'exerciseAvailability', 'generateExercises', 'listExerciseSets', 'deleteExerciseSet', 'checkAnswer', 'listResults',
  'onExercisesChanged',
  'getVocabLevel', 'setVocabLevel', 'getVocabProfile', 'wordStatus', 'setWordKnown', 'noteLookup',
  'markArticleRead', 'articleDifficulty', 'getTodayPlan', 'onVocabChanged'
] as const;

describe('public contract', () => {
  it.each(FUNCTIONS)('exports %s as a function', (name) => {
    expect(typeof (lib as Record<string, unknown>)[name]).toBe('function');
  });

  it('exports error classes and presets', () => {
    expect(typeof lib.AiError).toBe('function');
    expect(typeof lib.ImportError).toBe('function');
    expect(typeof lib.AccountError).toBe('function');
    expect(typeof lib.ExerciseError).toBe('function');
    expect(Array.isArray(lib.AI_PRESETS) && lib.AI_PRESETS.length).toBeTruthy();
  });

  it('round-trips the sample article and a saved word', async () => {
    await lib.ensureSampleArticle();
    await lib.ensureSampleArticle(); // idempotent
    const list = await lib.listArticles();
    expect(list.filter((a) => a.kind === 'sample')).toHaveLength(1);
    const article = await lib.getArticle(list[0].id);
    expect(article?.blocks.length).toBeGreaterThan(0);

    // Real ECDICT data: "consolidated" is its own adjective headword, so probe a verb form.
    const hit = await lib.lookup('Consolidates');
    expect(hit.entry?.word).toBe('consolidate');
    expect((await lib.lookup('went')).entry?.word).toBe('go'); // irregular, across shards
    expect((await lib.lookup('zzqxj')).entry).toBeNull();
    await lib.saveWord(hit.entry!, { articleId: list[0].id, articleTitle: list[0].title, sentence: 'Memories consolidate.' });
    expect((await lib.savedForms()).has('consolidating')).toBe(true);
    expect(await lib.dueCount()).toBeGreaterThan(0);
  });

  it('home stats reflect logged reading and saved words', async () => {
    // Reading is capped per article by its wordCount, so log against a real stored article.
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ') + '.';
    const article = await lib.importText(text, 'Stats fixture');
    expect(article.wordCount).toBeGreaterThanOrEqual(150);
    await lib.logReading(article.id, 120);
    await lib.logReading(article.id, 30);
    const s = await lib.getHomeStats();
    expect(s.todayWordsRead).toBe(150);
    expect(s.last14Days).toHaveLength(14);
    expect(s.streakDays).toBeGreaterThanOrEqual(1);
    expect(s.weekWordsRead).toBeGreaterThanOrEqual(150);
    expect(s.savedCount).toBeGreaterThan(0);
    expect(s.dailyGoal).toBeGreaterThan(0);
  });

  it('vocabulary level, known marks and the today plan', async () => {
    lib.setVocabLevel('cet4');
    expect(lib.getVocabLevel()).toBe('cet4');
    await lib.setWordKnown('Ubiquitous', true);
    expect(await lib.wordStatus('ubiquitous')).toBe('known');
    await lib.setWordKnown('ubiquitous', false);
    expect(await lib.wordStatus('ubiquitous')).not.toBe('known');

    const profile = await lib.getVocabProfile();
    expect(profile.level).toBe('cet4');
    expect(profile.knownCount).toBeGreaterThanOrEqual(0);

    const plan = await lib.getTodayPlan();
    expect(plan.reviewDue).toBeGreaterThanOrEqual(0);
    expect(plan.dailyGoal).toBeGreaterThan(0);
    expect(typeof plan.done.review).toBe('boolean');
    if (plan.reading) {
      expect(['continue', 'fit']).toContain(plan.reading.reason);
      const d = plan.reading.difficulty;
      if (d) {
        expect(d.coverage).toBeGreaterThanOrEqual(0);
        expect(d.coverage).toBeLessThanOrEqual(1);
        expect(d.preview.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it('extracts the sentence around a word', () => {
    const t = 'First one. The word consolidate sits here! Last.';
    expect(lib.sentenceAt(t, t.indexOf('consolidate'))).toBe('The word consolidate sits here!');
  });
});
