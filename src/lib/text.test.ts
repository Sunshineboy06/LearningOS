import { afterEach, describe, expect, it, vi } from 'vitest';
import { countWords, findFormRanges, sentenceAt, speechText, splitSentences, wordAtPoint } from './text';

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'caretRangeFromPoint');
  Reflect.deleteProperty(document, 'caretPositionFromPoint');
});

function paragraph(text: string): { root: HTMLElement; node: Text } {
  const root = document.createElement('p');
  const node = document.createTextNode(text);
  root.append(node);
  return { root, node };
}

describe('wordAtPoint', () => {
  it('returns an intact hyphenated token from the Chrome caret API and rejects adjacent whitespace', () => {
    const { root, node } = paragraph('state-of-the-art result');
    const caret = document.createRange();
    caret.setStart(node, 16);
    Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: () => caret });
    vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(caret.cloneRange(), {
      getClientRects: () => [new DOMRect(10, 10, 100, 15)]
    }));

    expect(wordAtPoint(108, 15, root)).toEqual({ node, start: 0, end: 16, word: 'state-of-the-art' });
    expect(wordAtPoint(112, 15, root)).toBeNull();
    expect(wordAtPoint(104, 27, root)).toBeNull();
  });

  it('accepts the Firefox caret API and preserves curly apostrophes', () => {
    const { root, node } = paragraph('We don’t leave.');
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true, value: () => ({ offsetNode: node, offset: 6 })
    });
    const range = document.createRange();
    vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(range.cloneRange(), {
      getClientRects: () => [new DOMRect(20, 5, 40, 20)]
    }));

    expect(wordAtPoint(30, 10, root)).toEqual({ node, start: 3, end: 8, word: 'don’t' });
  });
});

it('retrieves the full sentence with abbreviations and a decimal', () => {
  const subject = 'Dr. Lee et al. cited Fig. 2, e.g. the 3.5 value (i.e. half).';
  const text = `Earlier sentence. ${subject} “Next one!”`;
  for (const word of ['Lee', 'cited', 'Fig', 'value', 'half']) {
    expect(sentenceAt(text, text.indexOf(word))).toBe(subject);
  }
  expect(sentenceAt(text, text.indexOf('Next'))).toBe('“Next one!”');

  const news = 'In the U.S. market, Acme Inc. reported steady growth in Jan. 2026.';
  expect(sentenceAt(news, news.indexOf('Acme'))).toBe(news);
});

it('splits sentences without cutting closing quotes or abbreviations', () => {
  expect(splitSentences('Many systems sound confident, / even when they are wrong / —a problem known as "hallucination." Next sentence stays whole.')).toEqual([
    'Many systems sound confident, / even when they are wrong / —a problem known as "hallucination."',
    'Next sentence stays whole.'
  ]);
  expect(splitSentences('Dr. Lee met U.S. students. They talked.')).toEqual(['Dr. Lee met U.S. students.', 'They talked.']);
});

it('prepares English-only speech text for mixed Chinese-English material', () => {
  expect(speechText('问好 + 抛题 Good morning/afternoon, everyone.')).toBe('Good morning, afternoon, everyone.');
  expect(speechText('User: tool → expert → pro')).toBe('User: tool, expert, pro');
  expect(speechText('It’s a clear — and simple — idea…')).toBe("It's a clear, and simple, idea...");
  expect(speechText('模块一：开场与亮立场（3 句 · ~30s）')).toBe('');
  expect(speechText('纯中文段落。')).toBe('');
});

it('counts whole words and highlights plain dictionary forms written with typographic punctuation', () => {
  const { root } = paragraph("Don't DON’T and state‑of‑the‑art.");
  expect(countWords(root.textContent ?? '')).toBe(4);
  expect(findFormRanges(root, new Set(["don't", 'state-of-the-art'])).map(String)).toEqual([
    "Don't", 'DON’T', 'state‑of‑the‑art'
  ]);
});
