/**
 * 移动端路由与参数解析（Android v2 Stage 4 · 泳道 C1）
 *
 * 统一解析 hash / 导航字符串，彻底避免 `read/<id>`、`lesson/<id>` 等带参路由
 * 被误判为未知路由而踢回 today 首页。
 */

export type MobileRouteName =
  | 'today'
  | 'courses'
  | 'reading'
  | 'english'
  | 'footprints'
  | 'sync'
  | 'settings';

export type MobileEnglishSegment = 'vocab' | 'listen' | 'coach';

export interface MobileTarget {
  route: MobileRouteName;
  /** read/<articleId>：切到 reading 并自动打开该文章 */
  openArticleId?: string;
  /** lesson/<spaceId>：切到 courses 并定位该课程空间 */
  openSpaceId?: string;
  /** english/coach 或 english/coach/<id>：切到英语的 Coach 子页 */
  englishSegment?: MobileEnglishSegment;
  /** english/coach/<id>：指定要打开的 Coach 会话 */
  openCoachSessionId?: string;
  /** exam/<id>：切到 today 并高亮对应考试计划 */
  highlightExamId?: string;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseMobileTarget(raw: string): MobileTarget {
  if (typeof raw !== 'string' || !raw.trim()) return { route: 'today' };

  let text = raw.trim();
  const hashIndex = text.indexOf('#');
  if (hashIndex >= 0) text = text.slice(hashIndex + 1);
  const queryIndex = text.indexOf('?');
  if (queryIndex >= 0) text = text.slice(0, queryIndex);
  text = text.replace(/^\/+/, '').replace(/\/+$/, '');

  const segments = text
    .split('/')
    .filter(Boolean)
    .map((part) => safeDecode(part));
  const head = (segments[0] ?? '').toLowerCase();
  const tail = segments.slice(1).join('/');

  switch (head) {
    case '':
    case 'today':
      return { route: 'today' };

    case 'courses':
    case 'spaces':
      return { route: 'courses' };

    case 'lesson':
    case 'lessons':
      return tail ? { route: 'courses', openSpaceId: tail } : { route: 'courses' };

    case 'reading':
    case 'library':
      return tail ? { route: 'reading', openArticleId: tail } : { route: 'reading' };

    case 'read':
    case 'reader':
    case 'article':
      return tail ? { route: 'reading', openArticleId: tail } : { route: 'reading' };

    case 'english':
    case 'vocab':
    case 'words': {
      const sub = (segments[1] ?? '').toLowerCase();
      if (sub === 'coach') {
        const sessionId = segments.slice(2).join('/');
        return {
          route: 'english',
          englishSegment: 'coach',
          openCoachSessionId: sessionId || undefined
        };
      }
      if (sub === 'listen' || sub === 'listening') {
        return { route: 'english', englishSegment: 'listen' };
      }
      if (sub === 'vocab' || sub === 'words') {
        return { route: 'english', englishSegment: 'vocab' };
      }
      return { route: 'english' };
    }

    case 'exam':
    case 'exams':
      return tail ? { route: 'today', highlightExamId: tail } : { route: 'today' };

    case 'footprints':
      return { route: 'footprints' };

    case 'sync':
      return { route: 'sync' };

    case 'settings':
      return { route: 'settings' };

    default:
      return { route: 'today' };
  }
}

export function isSameMobileTarget(a: MobileTarget, b: MobileTarget): boolean {
  return (
    a.route === b.route &&
    (a.openArticleId ?? '') === (b.openArticleId ?? '') &&
    (a.openSpaceId ?? '') === (b.openSpaceId ?? '') &&
    (a.englishSegment ?? '') === (b.englishSegment ?? '') &&
    (a.openCoachSessionId ?? '') === (b.openCoachSessionId ?? '') &&
    (a.highlightExamId ?? '') === (b.highlightExamId ?? '')
  );
}

export function mobileTargetToHash(target: MobileTarget): string {
  switch (target.route) {
    case 'today':
      return target.highlightExamId
        ? `#/exam/${encodeURIComponent(target.highlightExamId)}`
        : '#/';
    case 'reading':
      return target.openArticleId
        ? `#/read/${encodeURIComponent(target.openArticleId)}`
        : '#/reading';
    case 'courses':
      return target.openSpaceId
        ? `#/lesson/${encodeURIComponent(target.openSpaceId)}`
        : '#/courses';
    case 'english': {
      if (target.englishSegment === 'coach') {
        return target.openCoachSessionId
          ? `#/english/coach/${encodeURIComponent(target.openCoachSessionId)}`
          : '#/english/coach';
      }
      if (target.englishSegment === 'listen') return '#/english/listen';
      if (target.englishSegment === 'vocab') return '#/english/vocab';
      return '#/english';
    }
    default:
      return `#/${target.route}`;
  }
}
