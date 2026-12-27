import type { Article } from '../../lib';

const ENGLISH_WORD_RE = /[A-Za-z]+(?:['’\u2010\u2011-][A-Za-z]+)*/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;
const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const SENTENCE_SPLIT_RE = /(?<=[.!?]["'”’\])}]*)(?:\s+|$)/;
const SENTENCE_END_RE = /[.!?]["'”’\])}]*$/;

function englishPracticeSentenceCount(text: string): number {
  let count = 0;
  for (const part of text.split(SENTENCE_SPLIT_RE)) {
    const trimmed = part.trim();
    if (!trimmed || !SENTENCE_END_RE.test(trimmed)) continue;
    const words = trimmed.match(ENGLISH_WORD_RE);
    if (words && words.length >= 5) count += 1;
  }
  return count;
}

/**
 * 判断阅读器中这篇文章是否应该显示「练习」功能：
 * - 非课程模式且有正文文本：始终显示（保持原有阅读/英语文章行为）。
 * - 课程模式下：显式归属英语专题（readingNamespace === 'english'）的文章，或正文含足够英文句子且
 *   英文占主要比例的英文/双语文章，也应显示练习；纯中文课程讲义不误显示英语阅读练习。
 */
export function canShowReaderExercises(
  article: Pick<Article, 'blocks' | 'readingNamespace'> | undefined,
  courseMode: boolean
): boolean {
  if (!article) return false;
  const nonEmptyBlocks = article.blocks.filter((b) => b.text.trim().length > 0);
  if (nonEmptyBlocks.length === 0) return false;
  if (!courseMode) return true;
  if (article.readingNamespace === 'english') return true;

  let latinCount = 0;
  let cjkCount = 0;
  let sentenceCount = 0;

  for (const block of nonEmptyBlocks) {
    if (block.type === 'pre') continue;
    const text = block.text;
    latinCount += text.match(LATIN_CHAR_RE)?.length ?? 0;
    cjkCount += text.match(CJK_CHAR_RE)?.length ?? 0;
    sentenceCount += englishPracticeSentenceCount(text);
  }

  return sentenceCount >= 3 && latinCount >= 120 && latinCount >= cjkCount;
}
