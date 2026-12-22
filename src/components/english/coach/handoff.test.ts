import { afterEach, describe, expect, it } from 'vitest';
import {
  ENGLISH_COACH_HANDOFF_KEY,
  clearEnglishCoachHandoff,
  openEnglishCoachHandoff,
  openWordInCoach,
  readEnglishCoachHandoff,
  writeEnglishCoachHandoff
} from './handoff';

afterEach(() => {
  sessionStorage.clear();
  history.replaceState(null, '', '#/');
});

describe('English Coach reader handoff', () => {
  it('round-trips the selection payload and clears it', () => {
    const payload = {
      articleId: 'article-1',
      articleTitle: 'A Study Habit',
      text: 'Second paragraph.',
      blockIndex: 1,
      page: 2
    };
    writeEnglishCoachHandoff(payload);
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).not.toBeNull();
    expect(readEnglishCoachHandoff()).toEqual(payload);

    clearEnglishCoachHandoff();
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).toBeNull();
    expect(readEnglishCoachHandoff()).toBeNull();
  });

  it('round-trips an optional dictionary prompt and trims its length', () => {
    const payload = {
      articleId: 'article-1',
      articleTitle: 'A Study Habit',
      text: 'We must address this issue.',
      word: 'address',
      sentence: 'We must address this issue.',
      prompt: '请结合当前句子解释「address」。'
    };
    writeEnglishCoachHandoff(payload);
    expect(readEnglishCoachHandoff()).toEqual(payload);
  });

  it('sends a vocabulary word with its source sentence or as a standalone word', () => {
    openWordInCoach('address', {
      sentence: 'We must address this issue.',
      articleId: 'article-9',
      articleTitle: 'A Study Habit'
    });
    expect(window.location.hash).toBe('#/english?from=read');
    expect(readEnglishCoachHandoff()).toEqual(
      expect.objectContaining({
        articleId: 'article-9',
        articleTitle: 'A Study Habit',
        word: 'address',
        sentence: 'We must address this issue.',
        text: 'We must address this issue.',
        prompt: expect.stringContaining('请结合当前句子解释「address」')
      })
    );

    clearEnglishCoachHandoff();
    openWordInCoach('approach', { defaultTitle: '词本' });
    expect(readEnglishCoachHandoff()).toEqual(
      expect.objectContaining({
        articleId: 'word:approach',
        articleTitle: '词本',
        word: 'approach',
        text: 'approach',
        prompt: expect.stringContaining('请解释「approach」的常见用法和搭配')
      })
    );
  });

  it('ignores malformed or empty handoff payloads', () => {
    sessionStorage.setItem(ENGLISH_COACH_HANDOFF_KEY, '{oops');
    expect(readEnglishCoachHandoff()).toBeNull();

    sessionStorage.setItem(
      ENGLISH_COACH_HANDOFF_KEY,
      JSON.stringify({ articleId: 'article-1', articleTitle: 'A', text: '   ' })
    );
    expect(readEnglishCoachHandoff()).toBeNull();
  });

  it('carries an existing Coach task identity and a sanitized return route for cross-module handoff', () => {
    const payload = {
      articleId: 'lesson:l-1:2',
      articleTitle: 'Lesson 1',
      text: 'A selected paragraph for intensive reading.',
      prompt: '请带我精读这段英文。',
      mode: 'listening' as const,
      sessionId: 'session-9',
      materialId: 'material-9',
      taskId: 'task-9',
      returnTo: { hash: '/lessons/l-1?session=chat-1', label: '  ← 返回课堂  ' }
    };
    writeEnglishCoachHandoff(payload);
    expect(readEnglishCoachHandoff()).toEqual({
      ...payload,
      returnTo: { hash: '#/lessons/l-1?session=chat-1', label: '← 返回课堂' }
    });

    sessionStorage.setItem(
      ENGLISH_COACH_HANDOFF_KEY,
      JSON.stringify({
        articleId: 'a',
        articleTitle: 'A',
        text: 'text',
        mode: 'not-a-mode',
        returnTo: { hash: 'https://evil.example/x', label: 'bad' }
      })
    );
    expect(readEnglishCoachHandoff()).toEqual({ articleId: 'a', articleTitle: 'A', text: 'text' });

    sessionStorage.setItem(
      ENGLISH_COACH_HANDOFF_KEY,
      JSON.stringify({ articleId: 'a', articleTitle: 'A', text: 'text', returnTo: { hash: '#/english', label: 'x' } })
    );
    expect(readEnglishCoachHandoff()?.returnTo).toEqual({ hash: '#/english', label: 'x' });
  });

  it('offers a helper that writes the handoff and navigates to the English workspace', () => {
    openEnglishCoachHandoff({
      articleId: 'lesson:1',
      articleTitle: '课堂选段',
      text: 'Selected sentence.',
      sessionId: 's-1',
      taskId: 't-1',
      materialId: 'm-1',
      returnTo: { hash: '#/lessons/1', label: '← 返回课堂' }
    });
    expect(window.location.hash).toBe('#/english?from=read');
    expect(readEnglishCoachHandoff()).toEqual(
      expect.objectContaining({
        sessionId: 's-1',
        taskId: 't-1',
        materialId: 'm-1',
        returnTo: { hash: '#/lessons/1', label: '← 返回课堂' }
      })
    );
  });
});
