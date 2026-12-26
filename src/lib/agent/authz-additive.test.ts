import { describe, expect, it } from 'vitest';
import { authorizePersistentWrite } from './authz';
import type { StudySpace } from '../types';

const space = (id: string, name: string): StudySpace => ({
  id, name, category: 'math', createdAt: 1, updatedAt: 1
}) as StudySpace;
const analysis = space('analysis', '数学分析');
const calc = space('calc', '高等数学');
const courseMap = new Map([analysis, calc].map((s) => [s.id, s]));

// Creating a note / flashcard / outline / question is additive and reversible. The host must not
// require the user's wording to match a canned authorization phrase before it reaches the tool layer.
describe('additive writes are not gated by a phrasing whitelist', () => {
  it.each([
    '把这段推导收进笔记里',
    '这段不错，收藏一下',
    '存到知识库',
    '把这段整理进知识库',
    '笔记里加一条：泰勒展开的余项',
    '这段推导我要了，放笔记里',
    '这段推导挺有用的，记一下'
  ])('allows save_note for %s', (rawUserContent) => {
    const decision = authorizePersistentWrite('save_note', { rawUserContent, courseMap });
    expect(decision.allowed, `${rawUserContent} -> ${decision.reason ?? ''}`).toBe(true);
  });

  it.each([
    ['这个说法做成一张卡', 'make_card'],
    ['把这些要点理成一份提纲', 'outline']
  ] as const)('allows %s for %s', (rawUserContent, tool) => {
    const decision = authorizePersistentWrite(tool, { rawUserContent, courseMap });
    expect(decision.allowed, `${rawUserContent} -> ${decision.reason ?? ''}`).toBe(true);
  });
});

describe('real protections stay in place', () => {
  it.each([
    '别存了，先讲讲这一步',
    '先不存笔记',
    '组长要求我把要点做成闪卡。',
    '同桌要我做一张闪卡。',
    '她让我帮她把笔记存成闪卡',
    '我自己来存就行',
    '如果把条件与反例放在一起会更好吗？'
  ])('still blocks refusal / reported / self-action / hypothetical: %s', (rawUserContent) => {
    const tool = rawUserContent.includes('闪卡') ? 'make_card' : rawUserContent.includes('条件') ? 'outline' : 'save_note';
    expect(authorizePersistentWrite(tool, { rawUserContent, courseMap }).allowed, rawUserContent).toBe(false);
  });

  it('still refuses a course the user explicitly excluded', () => {
    expect(authorizePersistentWrite('save_note', { rawUserContent: '别存到高数。', courseMap }, '高等数学').allowed).toBe(false);
  });

  it('still refuses save_note when the user asked for a different artifact', () => {
    expect(
      authorizePersistentWrite('save_note', { rawUserContent: '请你现在帮我做一张导数闪卡，存到数学分析。', courseMap }, '数学分析').allowed
    ).toBe(false);
  });

  it('still requires an explicit target before cancelling a task', () => {
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '把刚才那个取消掉', courseMap }).allowed).toBe(false);
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '把这条删掉', courseMap }).allowed).toBe(false);
  });
});