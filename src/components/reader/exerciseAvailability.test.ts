import { describe, expect, it } from 'vitest';
import { canShowReaderExercises } from './exerciseAvailability';

describe('canShowReaderExercises', () => {
  it('shows exercises for standard non-course articles with text', () => {
    expect(
      canShowReaderExercises(
        { blocks: [{ type: 'p', text: 'A short English reading snippet.' }] },
        false
      )
    ).toBe(true);
  });

  it('hides exercises when there is no extracted text', () => {
    expect(canShowReaderExercises({ blocks: [{ type: 'p', text: '   ' }] }, false)).toBe(false);
    expect(canShowReaderExercises(undefined, false)).toBe(false);
  });

  it('shows exercises in courseMode for explicit english namespace articles even with Chinese notes', () => {
    expect(
      canShowReaderExercises(
        {
          readingNamespace: 'english',
          blocks: [
            { type: 'p', text: '精读讲解：这段话主要讲记忆巩固的机制。' },
            { type: 'p', text: 'Sleep helps consolidate human memories after class.' }
          ]
        },
        true
      )
    ).toBe(true);
  });

  it('shows exercises in courseMode for English or bilingual course articles', () => {
    expect(
      canShowReaderExercises(
        {
          blocks: [
            { type: 'p', text: 'The students studied English reading passages in the quiet morning library.' },
            { type: 'p', text: '译文：学生们在安静的早晨图书馆里学习英语阅读文章。' },
            { type: 'p', text: 'Their professor explained how context clues reveal unfamiliar academic words.' },
            { type: 'p', text: 'Afterward the class discussed three practical strategies for long essays.' }
          ]
        },
        true
      )
    ).toBe(true);
  });

  it('hides exercises for Chinese course materials with occasional English symbols', () => {
    expect(
      canShowReaderExercises(
        {
          blocks: [
            { type: 'p', text: '高等数学第一章讨论函数 f(x) 的极限定义与连续性判定方法。' },
            { type: 'p', text: '对于任意给定的正数 epsilon，总存在正数 delta 满足不等式条件。' },
            { type: 'p', text: '下面结合 sin(x) 与 cos(x) 的典型例题讲解洛必达法则的适用前提。' }
          ]
        },
        true
      )
    ).toBe(false);
  });
});
