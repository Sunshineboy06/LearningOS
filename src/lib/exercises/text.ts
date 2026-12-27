import { countWords, sentenceRanges } from '../text';

export function normalizeText(text: string): string {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑–—]/g, '-')
    .replace(/\s+/g, ' ').trim();
}

export function wordTokens(text: string): string[] {
  return normalizeText(text).replace(/(?<=\p{L})['-](?=\p{L})/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function sentencesIn(text: string): string[] {
  return Array.from(sentenceRanges(text), ({ start, end }) => text.slice(start, end));
}

export function hasSentenceEnd(sentence: string): boolean {
  return /[.!?]["'”’\])}]*$/.test(sentence);
}

export function isPracticeSentence(sentence: string): boolean {
  return hasSentenceEnd(sentence) && countWords(sentence) >= 5;
}

export function containsQuote(normalizedText: string, quote: string): boolean {
  const term = normalizeText(quote);
  if (!term) return false;
  const escaped = term.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
  return new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'u').test(normalizedText);
}
