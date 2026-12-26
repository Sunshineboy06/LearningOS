import { describe, expect, it } from 'vitest';
import { userExplicitlyRequestsFullMaterial } from './tools';
import { detectExpressionSaveVeto } from './fast-path';

describe('reading request negation is scoped to the clause it negates', () => {
  it.each([
    '读全文，不要跳过第三段',
    '把全文读一遍，我不认识这几个词',
    '朗读全文，第二段不用讲太细',
    '请读全文，我没听懂刚才那段'
  ])('accepts a full-text request with an unrelated negative clause: %s', (text) => {
    expect(userExplicitlyRequestsFullMaterial(text), text).toBe(true);
  });

  it.each([
    '第一段先不要读',
    '不要读第一段',
    '先不读全文',
    '别读第一段',
    '读第一段先不要',
    '读全文就算了，不需要',
    '请不要再帮我从头开始听',
    '先读第一段？别。',
    '第一段太难了'
  ])('still rejects a negated or absent reading request: %s', (text) => {
    expect(userExplicitlyRequestsFullMaterial(text), text).toBe(false);
  });

  it.each(['请朗读全文', '帮我读一下第一段', '首段再读一遍', '从头开始听'])('keeps plain requests working: %s', (text) => {
    expect(userExplicitlyRequestsFullMaterial(text), text).toBe(true);
  });
});

describe('expression save is gated by explicit refusal / meta questions, not by a phrasing whitelist', () => {
  it.each([
    '第一句的时态有问题吗？',
    '先别保存进表达库，帮我看看这个短语',
    '翻译这句话',
    '怎么收藏表达？'
  ])('vetoes save for refusal or meta questions: %s', (text) => {
    expect(detectExpressionSaveVeto(text), text).toBe(true);
  });

  it.each([
    '这个说法记一下',
    '把 take it for granted 收进表达库',
    '帮我收藏表达 take it for granted',
    '这个搭配挺地道，存下来',
    '收藏一下'
  ])('allows natural save phrasings that the old whitelist rejected: %s', (text) => {
    expect(detectExpressionSaveVeto(text), text).toBe(false);
  });
});