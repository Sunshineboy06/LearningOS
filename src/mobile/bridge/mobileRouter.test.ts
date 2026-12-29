import { describe, expect, it } from 'vitest';
import {
  isSameMobileTarget,
  mobileTargetToHash,
  parseMobileTarget
} from './mobileRouter';

describe('mobileRouter parseMobileTarget', () => {
  it('解析 read/<id> 为 reading 并携带 openArticleId，绝不回跳 today', () => {
    const target = parseMobileTarget('read/article-42');
    expect(target).toEqual({ route: 'reading', openArticleId: 'article-42' });
    expect(target.route).not.toBe('today');

    expect(parseMobileTarget('#/read/article-42')).toEqual({
      route: 'reading',
      openArticleId: 'article-42'
    });
    expect(parseMobileTarget('#/read/article-42?from=share&tab=1')).toEqual({
      route: 'reading',
      openArticleId: 'article-42'
    });
    expect(parseMobileTarget('/reading/article-7/')).toEqual({
      route: 'reading',
      openArticleId: 'article-7'
    });
    expect(parseMobileTarget('reader/article-9')).toEqual({
      route: 'reading',
      openArticleId: 'article-9'
    });
    expect(parseMobileTarget('article/article-10')).toEqual({
      route: 'reading',
      openArticleId: 'article-10'
    });
  });

  it('对 read/<id> 中的中文、空格与特殊字符安全解码', () => {
    expect(parseMobileTarget('read/%E9%AB%98%E6%95%B0%20%E7%AC%AC%E4%B8%80%E8%AE%B2')).toEqual({
      route: 'reading',
      openArticleId: '高数 第一讲'
    });
    expect(parseMobileTarget('read/%E0%A4%A')).toEqual({
      route: 'reading',
      openArticleId: '%E0%A4%A'
    });
    expect(parseMobileTarget('read/a%2Fb')).toEqual({
      route: 'reading',
      openArticleId: 'a/b'
    });
  });

  it('解析 lesson/<spaceId> 为 courses 并携带 openSpaceId', () => {
    expect(parseMobileTarget('lesson/space-math')).toEqual({
      route: 'courses',
      openSpaceId: 'space-math'
    });
    expect(parseMobileTarget('#/lesson/space-math?tab=board')).toEqual({
      route: 'courses',
      openSpaceId: 'space-math'
    });
    expect(parseMobileTarget('lessons/space%201')).toEqual({
      route: 'courses',
      openSpaceId: 'space 1'
    });
    expect(parseMobileTarget('lesson')).toEqual({ route: 'courses' });
  });

  it('解析 english/coach 与 english/coach/<sessionId>', () => {
    expect(parseMobileTarget('english/coach')).toEqual({
      route: 'english',
      englishSegment: 'coach'
    });
    expect(parseMobileTarget('#/english/coach/session-88?mode=speak')).toEqual({
      route: 'english',
      englishSegment: 'coach',
      openCoachSessionId: 'session-88'
    });
    expect(parseMobileTarget('english/coach/session%2Fpart')).toEqual({
      route: 'english',
      englishSegment: 'coach',
      openCoachSessionId: 'session/part'
    });
    expect(parseMobileTarget('english/listen')).toEqual({
      route: 'english',
      englishSegment: 'listen'
    });
    expect(parseMobileTarget('vocab')).toEqual({ route: 'english' });
  });

  it('解析 exam/<id> 为 today 并携带 highlightExamId', () => {
    expect(parseMobileTarget('exam/exam-final')).toEqual({
      route: 'today',
      highlightExamId: 'exam-final'
    });
    expect(parseMobileTarget('#/exam/2026%20final')).toEqual({
      route: 'today',
      highlightExamId: '2026 final'
    });
    expect(parseMobileTarget('exam')).toEqual({ route: 'today' });
  });

  it('保留既有主路由与未知路由兜底 today', () => {
    expect(parseMobileTarget('')).toEqual({ route: 'today' });
    expect(parseMobileTarget('#/')).toEqual({ route: 'today' });
    expect(parseMobileTarget('courses')).toEqual({ route: 'courses' });
    expect(parseMobileTarget('spaces')).toEqual({ route: 'courses' });
    expect(parseMobileTarget('library')).toEqual({ route: 'reading' });
    expect(parseMobileTarget('footprints')).toEqual({ route: 'footprints' });
    expect(parseMobileTarget('sync')).toEqual({ route: 'sync' });
    expect(parseMobileTarget('settings')).toEqual({ route: 'settings' });
    expect(parseMobileTarget('unknown/path')).toEqual({ route: 'today' });
  });
});

describe('mobileRouter helpers', () => {
  it('比较带参目标时区分文章、课次与 Coach 会话', () => {
    const a = parseMobileTarget('read/article-1');
    const b = parseMobileTarget('#/read/article-1');
    const c = parseMobileTarget('read/article-2');
    expect(isSameMobileTarget(a, b)).toBe(true);
    expect(isSameMobileTarget(a, c)).toBe(false);
    expect(isSameMobileTarget(parseMobileTarget('lesson/s1'), parseMobileTarget('lesson/s2'))).toBe(false);
    expect(
      isSameMobileTarget(
        parseMobileTarget('english/coach/c1'),
        parseMobileTarget('english/coach/c2')
      )
    ).toBe(false);
  });

  it('mobileTargetToHash 与 parseMobileTarget 可往返保持参数', () => {
    const targets = [
      parseMobileTarget('read/article-42'),
      parseMobileTarget('lesson/space-math'),
      parseMobileTarget('english/coach/session-88'),
      parseMobileTarget('english/coach'),
      parseMobileTarget('english/listen'),
      parseMobileTarget('english/vocab'),
      parseMobileTarget('exam/exam-final'),
      parseMobileTarget('reading'),
      parseMobileTarget('courses'),
      parseMobileTarget('today')
    ];
    for (const target of targets) {
      const hash = mobileTargetToHash(target);
      expect(parseMobileTarget(hash)).toEqual(target);
    }
    expect(mobileTargetToHash(parseMobileTarget('read/a b'))).toBe('#/read/a%20b');
  });
});
