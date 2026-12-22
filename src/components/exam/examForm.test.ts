import { describe, expect, it } from 'vitest';
import {
  courseBaseName,
  courseIdFromSourceHash,
  dateWithOffset,
  EXAM_KIND_OPTIONS,
  isValidLocalDate,
  pickInitialSpaceIds,
  suggestExamTitle
} from './examForm';

describe('examForm helpers', () => {
  it('suggests readable titles from courses and exam kind', () => {
    expect(EXAM_KIND_OPTIONS.map((o) => o.label)).toEqual(['小测', '期中', '期末', '其他']);
    expect(suggestExamTitle('高等数学', 'final')).toBe('高等数学 · 期末考试');
    expect(suggestExamTitle('高等数学', 'midterm')).toBe('高等数学 · 期中考试');
    expect(suggestExamTitle('高等数学', 'quiz')).toBe('高等数学 · 小测');
    expect(suggestExamTitle('  ', 'final')).toBe('');
    expect(courseBaseName(['a', 'b'], undefined, undefined, [
      { id: 'a', name: '高数' } as never,
      { id: 'b', name: '线代' } as never
    ])).toBe('高数等 2 门');
    expect(courseBaseName([], 'a', undefined, [])).toBe('');
    expect(courseBaseName(['a'], 'a', '高等数学', [])).toBe('高等数学');
  });

  it('formats and validates local calendar dates', () => {
    expect(dateWithOffset(0, new Date(2026, 11, 22, 23, 59, 0))).toBe('2026-12-22');
    expect(dateWithOffset(1, new Date(2026, 11, 31, 10, 0, 0))).toBe('2027-01-01');
    expect(dateWithOffset(7, new Date(2026, 11, 22, 0, 1, 0))).toBe('2026-12-29');
    expect(isValidLocalDate('2028-02-29')).toBe(true);
    expect(isValidLocalDate('2026-02-30')).toBe(false);
    expect(isValidLocalDate('2026-2-8')).toBe(false);
    expect(isValidLocalDate('')).toBe(false);
  });

  it('reads a current course from a previous route hash', () => {
    expect(courseIdFromSourceHash('#/spaces/sp-1?tab=exams')).toBe('sp-1');
    expect(courseIdFromSourceHash('/spaces/sp-2')).toBe('sp-2');
    expect(courseIdFromSourceHash('#/review?space=sp-3')).toBe('sp-3');
    expect(courseIdFromSourceHash('#/today')).toBe('');
    expect(courseIdFromSourceHash(null)).toBe('');
  });

  it('picks the current course by priority without inventing unknown ids', () => {
    const courses = [
      { id: 'a', name: '高数' } as never,
      { id: 'b', name: '线代' } as never
    ];
    expect(
      pickInitialSpaceIds({
        explicit: ['b'],
        singleSpaceId: 'a',
        currentSpaceId: 'a',
        courses
      })
    ).toEqual(['b']);
    expect(pickInitialSpaceIds({ singleSpaceId: 'a', courses })).toEqual(['a']);
    expect(pickInitialSpaceIds({ currentSpaceId: 'b', sourceHash: '#/spaces/a', courses })).toEqual(['b']);
    expect(pickInitialSpaceIds({ sourceHash: '#/spaces/a?tab=exams', courses })).toEqual(['a']);
    expect(pickInitialSpaceIds({ currentSpaceId: 'missing', courses })).toEqual([]);
    expect(pickInitialSpaceIds({ courses: [courses[0]] })).toEqual(['a']);
    expect(pickInitialSpaceIds({ courses })).toEqual([]);
  });
});
