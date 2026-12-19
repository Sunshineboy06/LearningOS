import { afterEach, describe, expect, it } from 'vitest';
import {
  ENGLISH_COACH_HANDOFF_KEY,
  clearEnglishCoachHandoff,
  readEnglishCoachHandoff,
  writeEnglishCoachHandoff
} from './handoff';

afterEach(() => {
  sessionStorage.clear();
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

  it('ignores malformed or empty handoff payloads', () => {
    sessionStorage.setItem(ENGLISH_COACH_HANDOFF_KEY, '{oops');
    expect(readEnglishCoachHandoff()).toBeNull();

    sessionStorage.setItem(
      ENGLISH_COACH_HANDOFF_KEY,
      JSON.stringify({ articleId: 'article-1', articleTitle: 'A', text: '   ' })
    );
    expect(readEnglishCoachHandoff()).toBeNull();
  });
});
