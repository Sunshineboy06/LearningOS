import {
  createArticle,
  emitArticlesChanged,
  getArticle,
  getArticlePages
} from './articles';
import {
  detectBilingualDirection,
  translateBilingualStream
} from './bilingual';
import { db } from './db';
import { timelineChanged } from './events';
import { countWords } from './text';
import {
  AiError,
  type AlignedPageRecord,
  type AlignedPageSlice,
  type AlignedTranslationProgress,
  type Article,
  type BilingualDirection,
  type Block,
  type MaterialPage
} from './types';

const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const CJK_SINGLE_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const CJK_OR_CJK_PUNCT_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff，。！？；：、（）《》「」『』【】“”‘’…—]/;

const MULTI_DOT_ABBR_RE =
  /(?:^|[\s([{"'“‘—–-])(?:e\.g|i\.e|et\s+al|u\.s|u\.k|u\.s\.a|ph\.d)\.$/i;
const SINGLE_DOT_ABBR_RE =
  /(?:^|[\s([{"'“‘—–-])(?:dr|mr|mrs|ms|prof|figs?|eqs?|refs?|secs?|vols?|nos?|vs|p|pp|inc|ltd|st|ch|chap|dept|univ|cf|approx|jr|sr|est|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.$/i;

const TRAILING_HYPHEN_RE = /[A-Za-z][-\u2010\u2011\u00AD]$/;
const TRAILING_TERMINAL_EN_RE = /[.!?:;]$/;
const TRAILING_TERMINAL_ZH_RE = /[。！？；：…]$/;
const TRAILING_CLOSING_WRAPPER_RE = /["'”’»)\]}）】」』》]+$/;
const TRAILING_SUPERSCRIPT_RE = /[\u00B9\u00B2\u00B3\u2070-\u2079]+$/;
const TRAILING_BRACKET_FOOTNOTE_RE = /(?<=[.!?。！？…"'”’)\]}）》」』])\s*\[\d+(?:\s*[-,]\s*\d+)*\]$/;
const TRAILING_NUMERIC_FOOTNOTE_RE = /(?<=[.!?。！？…"'”’)\]}）》」』])\d+$/;

const MARKDOWN_HEADING_RE = /^#{1,6}\s+\S/;
const EXPLICIT_CHAPTER_HEADING_RE =
  /^(?:(?:Chapter|Section|Part|Appendix)\s+[\dIVXLCDM]+(?:\b|[:.\s-])|第[一二三四五六七八九十百千0-9]+[章节篇部讲课节回](?:\s|$|[：:]))/i;
const LIST_ITEM_START_RE =
  /^(?:[-*+•●▪◦]\s+|\d+[.)]\s+|\([0-9a-zA-Z]\)\s+|[（(][一二三四五六七八九十0-9]+[）)]\s*)/;
const NUMBERED_SECTION_HEADING_RE = /^\d+(?:\.\d+)*\.?\s+\S+/;
const ENGLISH_STOP_TAIL_RE =
  /\b(?:the|a|an|of|in|to|for|with|and|or|but|that|which|who|whom|whose|is|are|was|were|be|been|being|as|by|on|at|from|into|onto|upon|via|about|through|between|during|without|under|over|while|when|where|if|then|than|because|since|although|though)\s*$/i;
const CHINESE_CONNECTOR_TAIL_RE = /[的了在和与及并且而将把被对为于中从以由到之其并或仍则即向往把将使让给按据凭]$/;
const KNOWN_STANDALONE_TITLES_RE =
  /^(?:abstract|introduction|background|related work|methodology|methods|experiments?|results?|discussion|conclusion|conclusions|references|bibliography|acknowledg(?:e)?ments?|appendix|summary|overview|摘要|引言|绪论|背景|背景介绍|相关工作|研究方法|方法|实验|实验结果|结果与分析|讨论|结论|总结|参考文献|致谢|附录|目录)$/i;

const MAX_FRAGMENT_CHARS = 1200;
const DEFAULT_TARGET_WORDS_PER_PAGE = 450;

export interface ExtractLeadingSentenceOptions {
  hyphenated: boolean;
  directionHint?: BilingualDirection;
  unclosedDelimiter?: boolean;
}

export interface CloneAlignedTranslationOptions {
  direction?: BilingualDirection;
  providerId?: string;
  title?: string;
  spaceId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: AlignedTranslationProgress) => void;
}

export interface ContinueAlignedTranslationOptions {
  providerId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: AlignedTranslationProgress) => void;
}

export interface RetranslateAlignedPageOptions {
  providerId?: string;
  signal?: AbortSignal;
  onDelta?: (partial: string) => void;
}

export interface AlignedParagraphPair {
  index: number;
  original: string;
  translated: string;
  isHeading?: boolean;
}

// ---------- Helpers: Normalization & Detection ----------

function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function estimateBlockWeight(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const englishWords = countWords(trimmed);
  const cjkChars = trimmed.match(CJK_CHAR_RE)?.length ?? 0;
  // 900 CJK chars ≈ 450 English words -> 1 CJK char = 0.5 word-equivalent.
  const combined = englishWords + Math.ceil(cjkChars / 2);
  if (combined > 0) return combined;
  return Math.max(1, Math.ceil(trimmed.length / 6));
}

function isHeadingBlock(block: Block): boolean {
  return block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
}

function endsWithAbbreviation(text: string): boolean {
  if (!text.endsWith('.')) return false;
  return MULTI_DOT_ABBR_RE.test(text) || SINGLE_DOT_ABBR_RE.test(text);
}

function countChar(str: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) count++;
  }
  return count;
}

function hasUnclosedDelimiter(text: string): boolean {
  const normalized = normalizeText(text).trimEnd();
  if (!normalized) return false;
  // Check the trailing paragraph to avoid unrelated typos earlier on the page.
  const paraSplit = normalized.lastIndexOf('\n\n');
  const tail = paraSplit >= 0 ? normalized.slice(paraSplit + 2) : normalized;

  const pairs: Array<[string, string]> = [
    ['(', ')'],
    ['[', ']'],
    ['（', '）'],
    ['「', '」'],
    ['『', '』'],
    ['“', '”'],
    ['《', '》']
  ];
  for (const [open, close] of pairs) {
    if (countChar(tail, open) > countChar(tail, close)) {
      return true;
    }
  }
  return false;
}

function stripTrailingWrappersAndFootnotes(text: string): string {
  let current = text.trimEnd();
  for (let pass = 0; pass < 6; pass++) {
    const prev = current;
    current = current.replace(TRAILING_SUPERSCRIPT_RE, '').trimEnd();
    current = current.replace(TRAILING_BRACKET_FOOTNOTE_RE, '').trimEnd();
    current = current.replace(TRAILING_NUMERIC_FOOTNOTE_RE, '').trimEnd();
    current = current.replace(TRAILING_CLOSING_WRAPPER_RE, '').trimEnd();
    if (current === prev) break;
  }
  return current;
}

function isLikelyHeadingLine(line: string, isolatedAfterBreak: boolean): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (MARKDOWN_HEADING_RE.test(trimmed)) return true;
  if (EXPLICIT_CHAPTER_HEADING_RE.test(trimmed)) return true;
  if (KNOWN_STANDALONE_TITLES_RE.test(trimmed)) return true;

  // Reject lines ending with clause/sentence continuation marks or stop words.
  if (/[,，、—–-]$/.test(trimmed)) return false;
  if (ENGLISH_STOP_TAIL_RE.test(trimmed)) return false;

  // Numbered section heading like "2.1 Related Work" or "3. Methods"
  if (
    NUMBERED_SECTION_HEADING_RE.test(trimmed) &&
    !/[.!?。！？,，;；]$/.test(trimmed) &&
    trimmed.length <= 80
  ) {
    const words = countWords(trimmed);
    const cjk = trimmed.match(CJK_CHAR_RE)?.length ?? 0;
    if ((words <= 10 && cjk <= 24) && !CHINESE_CONNECTOR_TAIL_RE.test(trimmed)) {
      return true;
    }
  }

  // ALL CAPS short heading like "RELATED WORK" or "APPENDIX A"
  if (
    trimmed.length <= 60 &&
    /[A-Z]{2,}/.test(trimmed) &&
    /^[A-Z0-9\s:&/\-]+$/.test(trimmed) &&
    !/[.!?,;]$/.test(trimmed)
  ) {
    return true;
  }

  // Only treat un-marked short lines as headings when visually isolated after a paragraph break
  // or after a completed previous sentence.
  if (!isolatedAfterBreak) return false;
  if (/[.!?。！？,，;；:：]/.test(trimmed)) return false;

  const cjkCount = trimmed.match(CJK_CHAR_RE)?.length ?? 0;
  if (cjkCount > 0) {
    return trimmed.length <= 16 && !CHINESE_CONNECTOR_TAIL_RE.test(trimmed);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length >= 1 && tokens.length <= 6) {
    const titleCaseCount = tokens.filter((t) => /^[A-Z]/.test(t)).length;
    return titleCaseCount >= Math.ceil(tokens.length * 0.6);
  }

  return false;
}

function isIsolatedTrailingHeading(normalized: string): boolean {
  const lines = normalized.split('\n');
  let lastIdx = lines.length - 1;
  while (lastIdx >= 0 && !lines[lastIdx].trim()) lastIdx--;
  if (lastIdx < 0) return false;

  const lastLine = lines[lastIdx].trim();
  if (!lastLine) return false;

  // Explicit headings are always headings regardless of surrounding lines.
  if (isLikelyHeadingLine(lastLine, false)) return true;

  // Check if visually isolated by a blank line or a completed previous line.
  const prevIdx = lastIdx - 1;
  if (prevIdx < 0) return false;
  const prevRaw = lines[prevIdx];
  const prevTrimmed = prevRaw.trim();
  const isolated =
    prevTrimmed === '' || /[.!?。！？]$/.test(stripTrailingWrappersAndFootnotes(prevTrimmed));

  return isolated && isLikelyHeadingLine(lastLine, true);
}

function startsWithStandaloneHeadingOrList(trimmed: string): boolean {
  if (!trimmed) return false;
  if (MARKDOWN_HEADING_RE.test(trimmed)) return true;
  if (LIST_ITEM_START_RE.test(trimmed)) return true;

  const newlineIdx = trimmed.indexOf('\n');
  const firstLine = (newlineIdx >= 0 ? trimmed.slice(0, newlineIdx) : trimmed).trim();
  if (!firstLine) return false;

  if (EXPLICIT_CHAPTER_HEADING_RE.test(firstLine)) return true;
  if (KNOWN_STANDALONE_TITLES_RE.test(firstLine)) return true;

  // Numbered heading such as "2.1 Related Work\n..." (guard against "3.14 is pi.")
  if (
    NUMBERED_SECTION_HEADING_RE.test(firstLine) &&
    !/[.!?。！？,，;；]$/.test(firstLine) &&
    firstLine.length <= 80 &&
    !ENGLISH_STOP_TAIL_RE.test(firstLine) &&
    !CHINESE_CONNECTOR_TAIL_RE.test(firstLine)
  ) {
    // Reject decimal values followed by lowercase prose (e.g. "3.14 is approximately")
    const afterNum = firstLine.replace(/^\d+(?:\.\d+)*\.?\s+/, '');
    if (afterNum && !/^[a-z]/.test(afterNum)) {
      return true;
    }
  }

  // Standalone short heading line followed by a blank line (e.g. "Introduction\n\nRecent work...")
  const hasBlankLineAfterFirst = newlineIdx >= 0 && /^\n[ \t]*\n/.test(trimmed.slice(newlineIdx));
  if (hasBlankLineAfterFirst && isLikelyHeadingLine(firstLine, true)) {
    return true;
  }

  // ALL CAPS heading line followed by newline (e.g. "METHODS\nWe collected...")
  if (
    newlineIdx >= 0 &&
    firstLine.length <= 60 &&
    /[A-Z]{2,}/.test(firstLine) &&
    /^[A-Z0-9\s:&/\-]+$/.test(firstLine) &&
    !/[.!?,;]$/.test(firstLine)
  ) {
    return true;
  }

  return false;
}

function joinPageFragments(left: string, right: string, hyphenJoined: boolean): string {
  const cleanLeft = left.trimEnd();
  const cleanRight = right.trimStart();
  if (!cleanLeft) return cleanRight;
  if (!cleanRight) return cleanLeft;

  if (hyphenJoined) {
    return cleanLeft.replace(/[-\u2010\u2011\u00AD]$/, '') + cleanRight;
  }

  const lastChar = cleanLeft[cleanLeft.length - 1];
  const firstChar = cleanRight[0];

  // Keep hyphenated compound join without extra space (e.g. "UTF-" + "8").
  if (TRAILING_HYPHEN_RE.test(cleanLeft)) {
    return cleanLeft + cleanRight;
  }
  // CJK + CJK (or CJK punctuation) needs no ASCII space.
  if (CJK_OR_CJK_PUNCT_RE.test(lastChar) && CJK_OR_CJK_PUNCT_RE.test(firstChar)) {
    return cleanLeft + cleanRight;
  }
  // Closing punctuation / comma / period at start of continuation needs no space.
  if (/^[,.;:!?)\]}，。；：！？）》」』、]/.test(firstChar)) {
    return cleanLeft + cleanRight;
  }
  // Opening bracket/quote at end of left needs no space.
  if (/[(\[{（《「『“]$/.test(lastChar)) {
    return cleanLeft + cleanRight;
  }

  return `${cleanLeft} ${cleanRight}`;
}

function consumeTrailingPunctuationWrappers(text: string, startIdx: number): number {
  let idx = startIdx;
  while (idx < text.length) {
    const ch = text[idx];
    if ('"\'”’»)]}）】」』》'.includes(ch)) {
      idx++;
      continue;
    }
    if (/[\u00B9\u00B2\u00B3\u2070-\u2079]/.test(ch)) {
      idx++;
      continue;
    }
    // Bracketed citation/footnote immediately after sentence end, e.g. "results.[1]"
    const rest = text.slice(idx);
    const bracketMatch = rest.match(/^\[\d+(?:\s*[-,]\s*\d+)*\]/);
    if (bracketMatch) {
      idx += bracketMatch[0].length;
      continue;
    }
    break;
  }
  return idx;
}

function findFirstRealSentenceEnd(text: string, limit: number): number {
  const maxIdx = Math.min(text.length, limit);
  for (let i = 0; i < maxIdx; i++) {
    const ch = text[i];

    // Chinese strong sentence terminators
    if (ch === '。' || ch === '！' || ch === '？') {
      let end = i + 1;
      while (end < maxIdx && (text[end] === '。' || text[end] === '！' || text[end] === '？')) {
        end++;
      }
      return consumeTrailingPunctuationWrappers(text, end);
    }

    // English ! and ?
    if (ch === '!' || ch === '?') {
      // Skip '?' inside URL query strings (e.g. https://example.com?q=1)
      const nextCh = text[i + 1];
      if (nextCh && /[A-Za-z0-9_=&/%-]/.test(nextCh)) {
        continue;
      }
      let end = i + 1;
      while (end < maxIdx && (text[end] === '!' || text[end] === '?')) {
        end++;
      }
      const wrappedEnd = consumeTrailingPunctuationWrappers(text, end);
      const after = text[wrappedEnd];
      if (!after || /\s/.test(after) || CJK_SINGLE_RE.test(after)) {
        return wrappedEnd;
      }
      continue;
    }

    // English '.'
    if (ch === '.') {
      const nextCh = text[i + 1];

      // Ellipsis "..."
      if (nextCh === '.') {
        let ellEnd = i + 1;
        while (ellEnd < maxIdx && text[ellEnd] === '.') ellEnd++;
        const afterEll = text.slice(ellEnd).match(/^\s*([A-Za-z])/);
        // If followed by lowercase English word, ellipsis is mid-sentence.
        if (afterEll && /^[a-z]/.test(afterEll[1])) {
          i = ellEnd - 1;
          continue;
        }
        const wrappedEnd = consumeTrailingPunctuationWrappers(text, ellEnd);
        const after = text[wrappedEnd];
        if (!after || /\s/.test(after) || CJK_SINGLE_RE.test(after)) {
          return wrappedEnd;
        }
        i = ellEnd - 1;
        continue;
      }

      // Decimal numbers (3.14), version/section numbers (1.2.3), domains/abbreviations (e.g., U.S.)
      if (nextCh && /[0-9A-Za-z]/.test(nextCh)) {
        continue;
      }

      // Common English academic abbreviations (e.g., i.e., Fig., Dr., Eq., et al., U.S., etc.)
      if (endsWithAbbreviation(text.slice(0, i + 1))) {
        continue;
      }

      const wrappedEnd = consumeTrailingPunctuationWrappers(text, i + 1);
      const after = text[wrappedEnd];
      if (!after || /\s/.test(after) || CJK_SINGLE_RE.test(after)) {
        return wrappedEnd;
      }
    }
  }

  return -1;
}

// ---------- Core Public Algorithms ----------

/**
 * Splits a block-based article (web/text/markdown without native `materialPages`) into
 * balanced virtual pages `1..M` respecting natural paragraph boundaries (~450 words or ~900 CJK chars).
 */
export function buildVirtualPagesFromBlocks(
  blocks: Block[],
  targetWordsPerPage = DEFAULT_TARGET_WORDS_PER_PAGE,
  articleId = ''
): MaterialPage[] {
  const target = Math.max(10, Math.round(targetWordsPerPage));
  const cleanBlocks = blocks
    .map((b) => ({ type: b.type, text: normalizeText(b.text).trim() }))
    .filter((b) => b.text.length > 0);

  if (cleanBlocks.length === 0) return [];

  // Split any extraordinarily long single paragraph at sentence boundaries so even pasted walls of text paginate.
  const normalizedBlocks: Block[] = [];
  const oversizeThreshold = Math.round(target * 1.6);
  for (const block of cleanBlocks) {
    const weight = estimateBlockWeight(block.text);
    if (block.type !== 'p' || weight <= oversizeThreshold) {
      normalizedBlocks.push(block);
      continue;
    }

    let rest = block.text;
    while (rest.length > 0 && estimateBlockWeight(rest) > oversizeThreshold) {
      let cut = -1;
      let cursor = 0;
      let accWeight = 0;
      while (cursor < rest.length) {
        const sub = rest.slice(cursor);
        const endInSub = findFirstRealSentenceEnd(sub, Math.min(sub.length, MAX_FRAGMENT_CHARS * 2));
        if (endInSub <= 0) break;
        const sent = sub.slice(0, endInSub);
        const sentWeight = estimateBlockWeight(sent);
        if (accWeight > 0 && accWeight + sentWeight > target) {
          break;
        }
        accWeight += sentWeight;
        cursor += endInSub;
        cut = cursor;
        if (accWeight >= target * 0.8) break;
      }

      if (cut <= 0 || cut >= rest.length) {
        // No sentence boundary available: split on whitespace near midpoint.
        const approxChars = Math.max(60, Math.floor(rest.length * (target / Math.max(weight, target + 1))));
        const ws = rest.lastIndexOf(' ', approxChars);
        cut = ws > 20 ? ws : Math.min(rest.length, approxChars);
      }

      const chunk = rest.slice(0, cut).trim();
      if (chunk) normalizedBlocks.push({ type: 'p', text: chunk });
      rest = rest.slice(cut).trimStart();
    }
    if (rest.trim()) {
      normalizedBlocks.push({ type: 'p', text: rest.trim() });
    }
  }

  const pages: MaterialPage[] = [];
  let bucket: Block[] = [];
  let bucketWeight = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    pages.push({
      articleId,
      page: pages.length + 1,
      text: bucket.map((b) => b.text).join('\n\n'),
      blocks: bucket.map((b) => ({ type: b.type, text: b.text }))
    });
    bucket = [];
    bucketWeight = 0;
  };

  for (const block of normalizedBlocks) {
    const w = estimateBlockWeight(block.text);
    const onlyHeadingsSoFar = bucket.length > 0 && bucket.every(isHeadingBlock);

    if (bucket.length > 0) {
      const headingNearEnd = isHeadingBlock(block) && bucketWeight >= target * 0.65;
      const exceedsTarget = bucketWeight + w > target && !(onlyHeadingsSoFar && bucketWeight < target * 0.25);
      if (headingNearEnd || exceedsTarget) {
        flush();
      }
    }

    bucket.push(block);
    bucketWeight += w;
  }
  flush();

  return pages;
}

/**
 * Determines whether a page's trailing text ends mid-sentence (or with an English hyphenated word break).
 */
export function isPageEndingIncomplete(text: string): { incomplete: boolean; hyphenated: boolean } {
  const normalized = normalizeText(text).trimEnd();
  if (!normalized) {
    return { incomplete: false, hyphenated: false };
  }

  // 1. English line-end soft/hard hyphen word break (e.g. "trans-", "self-").
  if (TRAILING_HYPHEN_RE.test(normalized)) {
    return { incomplete: true, hyphenated: true };
  }

  // 2. Unclosed brackets or quotes in the trailing paragraph.
  if (hasUnclosedDelimiter(normalized)) {
    return { incomplete: true, hyphenated: false };
  }

  // 3. Do not stitch isolated short headings / chapter titles at page bottom.
  if (isIsolatedTrailingHeading(normalized)) {
    return { incomplete: false, hyphenated: false };
  }

  // 4. Strip trailing closing quotes/brackets and footnote superscripts/markers.
  const core = stripTrailingWrappersAndFootnotes(normalized);
  if (!core) {
    return { incomplete: false, hyphenated: false };
  }

  // 5. Chinese sentence terminators.
  if (TRAILING_TERMINAL_ZH_RE.test(core)) {
    return { incomplete: false, hyphenated: false };
  }

  // 6. English sentence terminators (protecting common abbreviations like e.g., Fig., Dr., U.S.).
  if (TRAILING_TERMINAL_EN_RE.test(core)) {
    if (core.endsWith('.') && endsWithAbbreviation(core)) {
      return { incomplete: true, hyphenated: false };
    }
    return { incomplete: false, hyphenated: false };
  }

  return { incomplete: true, hyphenated: false };
}

/**
 * Extracts the leading continuation sentence fragment from the start of the next page up to
 * the first real sentence terminator, returning both the extracted fragment and the remaining text.
 */
export function extractLeadingSentenceFragment(
  nextText: string,
  opts: ExtractLeadingSentenceOptions = { hyphenated: false }
): { fragment: string; remainder: string; joinedWord?: boolean } | null {
  const trimmed = normalizeText(nextText).trimStart();
  if (!trimmed) return null;

  // Guard against mistakenly stitching an independent chapter heading, Markdown heading, or list item.
  if (!opts.hyphenated && !opts.unclosedDelimiter && startsWithStandaloneHeadingOrList(trimmed)) {
    return null;
  }

  const joinedWord = Boolean(opts.hyphenated && /^[a-z]/.test(trimmed));

  // Do not scan past the first blank-line paragraph break when searching for the continued sentence's end.
  const paraBreakIdx = trimmed.indexOf('\n\n');
  const firstParaEnd = paraBreakIdx >= 0 ? paraBreakIdx : trimmed.length;
  const searchLimit = Math.min(firstParaEnd, MAX_FRAGMENT_CHARS);

  const sentenceEnd = findFirstRealSentenceEnd(trimmed, searchLimit);
  if (sentenceEnd > 0) {
    const fragment = trimmed.slice(0, sentenceEnd).trim();
    const remainder = trimmed.slice(sentenceEnd).trimStart();
    if (!fragment) return null;
    return {
      fragment,
      remainder,
      ...(joinedWord ? { joinedWord: true } : {})
    };
  }

  // No terminal punctuation in the first paragraph: only absorb if it's a concise continuation
  // (e.g. hyphenated word completion or short clause before paragraph break / short page).
  if (firstParaEnd > 0 && firstParaEnd <= 260) {
    const firstPara = trimmed.slice(0, firstParaEnd).trim();
    const looksLikeContinuation =
      joinedWord ||
      Boolean(opts.unclosedDelimiter) ||
      /^[a-z,.;:!?)\]}，。；：！？）》」』]/.test(firstPara) ||
      (opts.directionHint === 'zh-en' && CJK_SINGLE_RE.test(firstPara[0] ?? ''));
    if (looksLikeContinuation && firstPara) {
      const remainder = paraBreakIdx >= 0 ? trimmed.slice(paraBreakIdx + 2).trimStart() : '';
      return {
        fragment: firstPara,
        remainder,
        ...(joinedWord ? { joinedWord: true } : {})
      };
    }
  }

  return null;
}

/**
 * Computes 1:1 page-aligned translation slices across all pages, automatically stitching
 * cross-page broken sentences onto the originating page and removing absorbed prefixes
 * from the following page so no sentence is translated twice.
 */
export function buildAlignedPageSlices(pages: MaterialPage[]): AlignedPageSlice[] {
  if (pages.length === 0) return [];

  const sorted = [...pages].sort((a, b) => a.page - b.page);
  const originalTexts = sorted.map((p) => normalizeText(p.text).trim());
  const workingTexts = [...originalTexts];
  const carried: Array<string | undefined> = new Array(sorted.length).fill(undefined);
  const absorbed: Array<string | undefined> = new Array(sorted.length).fill(undefined);
  const hyphenJoined: boolean[] = new Array(sorted.length).fill(false);

  for (let i = 0; i < sorted.length - 1; i++) {
    const current = workingTexts[i];
    const next = workingTexts[i + 1];
    if (!current || !next) continue;

    const ending = isPageEndingIncomplete(current);
    if (!ending.incomplete) continue;

    const directionHint = detectBilingualDirection(current);
    const unclosedDelimiter = hasUnclosedDelimiter(current);
    const extracted = extractLeadingSentenceFragment(next, {
      hyphenated: ending.hyphenated,
      directionHint,
      unclosedDelimiter
    });
    if (!extracted || !extracted.fragment) continue;

    const didHyphenJoin = Boolean(extracted.joinedWord);
    workingTexts[i] = joinPageFragments(current, extracted.fragment, didHyphenJoin);
    carried[i] = extracted.fragment;
    absorbed[i + 1] = extracted.fragment;
    workingTexts[i + 1] = extracted.remainder;
    if (didHyphenJoin) {
      hyphenJoined[i] = true;
    }
  }

  return sorted.map((pageObj, i) => {
    const slice: AlignedPageSlice = {
      page: pageObj.page,
      originalText: originalTexts[i],
      translateText: workingTexts[i]
    };
    if (carried[i]) slice.carriedFromNext = carried[i];
    if (absorbed[i]) slice.absorbedFromStart = absorbed[i];
    if (hyphenJoined[i]) slice.hyphenJoined = true;
    return slice;
  });
}

/**
 * Deterministically reconstructs the exact aligned source text to translate for a persisted page record.
 */
export function reconstructAlignedSourceText(
  record: Pick<AlignedPageRecord, 'originalText' | 'carriedFromNext' | 'absorbedFromStart' | 'hyphenJoined'>
): string {
  let base = normalizeText(record.originalText).trim();
  if (record.absorbedFromStart) {
    const prefix = record.absorbedFromStart;
    if (base.startsWith(prefix)) {
      base = base.slice(prefix.length).trimStart();
    }
  }
  if (record.carriedFromNext) {
    base = joinPageFragments(base, record.carriedFromNext, Boolean(record.hyphenJoined));
  }
  return base;
}

// ---------- Paragraph-Level Visual Alignment ----------

function splitRawParagraphs(text: string): string[] {
  const normalized = normalizeText(text).trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const rawBlocks: string[] = [];
  let buf: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;

  const flush = () => {
    if (buf.length === 0) return;
    const joined = buf.join('\n').trim();
    if (joined) rawBlocks.push(joined);
    buf = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (fenceChar) {
      buf.push(line);
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(trimmed)) {
        fenceChar = '';
        fenceLen = 0;
      }
      continue;
    }

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      buf.push(line);
      continue;
    }

    if (trimmed === '') {
      flush();
    } else {
      buf.push(line);
    }
  }
  flush();

  // Separate a leading Markdown heading line from its body when separated only by a single newline.
  const result: string[] = [];
  for (const block of rawBlocks) {
    const nl = block.indexOf('\n');
    if (nl > 0) {
      const firstLine = block.slice(0, nl).trim();
      const rest = block.slice(nl + 1).trim();
      if (MARKDOWN_HEADING_RE.test(firstLine) && rest) {
        result.push(firstLine, rest);
        continue;
      }
    }
    result.push(block);
  }
  return result;
}

function paragraphAlignmentWeight(text: string): number {
  const stripped = text.replace(/^#{1,6}\s+/, '').replace(/\s+/g, '');
  if (!stripped) return 1;
  const cjk = stripped.match(CJK_CHAR_RE)?.length ?? 0;
  const nonCjk = Math.max(0, stripped.length - cjk);
  return Math.max(1, cjk * 2.2 + nonCjk);
}

function isStandaloneHeadingText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  if (MARKDOWN_HEADING_RE.test(trimmed)) return true;
  if (LIST_ITEM_START_RE.test(trimmed)) return false;
  if (EXPLICIT_CHAPTER_HEADING_RE.test(trimmed) || KNOWN_STANDALONE_TITLES_RE.test(trimmed)) {
    return true;
  }
  return isLikelyHeadingLine(trimmed, true);
}

function isAlignedPairHeading(original: string, translated: string): boolean {
  const orig = original.trim();
  const trans = translated.trim();
  if (orig.includes('\n') || trans.includes('\n')) return false;
  if ((orig && MARKDOWN_HEADING_RE.test(orig)) || (trans && MARKDOWN_HEADING_RE.test(trans))) {
    return true;
  }
  if (
    (orig && (EXPLICIT_CHAPTER_HEADING_RE.test(orig) || KNOWN_STANDALONE_TITLES_RE.test(orig))) ||
    (trans && (EXPLICIT_CHAPTER_HEADING_RE.test(trans) || KNOWN_STANDALONE_TITLES_RE.test(trans)))
  ) {
    return true;
  }
  const origLooksHead = Boolean(orig) && isStandaloneHeadingText(orig);
  const transLooksHead = Boolean(trans) && isStandaloneHeadingText(trans);
  if (origLooksHead) {
    // Guard against misclassifying a heading when the paired translation is a full multi-clause sentence.
    if (trans && /[.!?。！？]$/.test(trans) && trans.length > 45) return false;
    return true;
  }
  if (transLooksHead) {
    if (orig && /[.!?。！？]$/.test(orig) && orig.length > 80) return false;
    return true;
  }
  return false;
}

function buildCumulativeProportions(items: string[]): number[] {
  const weights = items.map(paragraphAlignmentWeight);
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  const cum = new Array<number>(items.length + 1);
  cum[0] = 0;
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    acc += weights[i];
    cum[i + 1] = acc / total;
  }
  cum[items.length] = 1;
  return cum;
}

/**
 * Partitions `many` (length M) into `few.length` (N < M) contiguous non-empty groups
 * minimizing cumulative & segment character-proportion divergence, preserving every character.
 */
function groupManyToFew(many: string[], few: string[]): string[] {
  const M = many.length;
  const N = few.length;
  if (N <= 1) {
    return [many.join('\n\n')];
  }

  const cumMany = buildCumulativeProportions(many);
  const cumFew = buildCumulativeProportions(few);

  // Fast greedy fallback only for extraordinarily large single-page paragraph counts.
  if (N * M * M > 2_000_000) {
    const grouped: string[] = [];
    let cursor = 0;
    for (let j = 0; j < N; j++) {
      if (j === N - 1) {
        grouped.push(many.slice(cursor).join('\n\n'));
        break;
      }
      const targetCum = cumFew[j + 1];
      const maxEnd = M - (N - 1 - j);
      let bestEnd = cursor + 1;
      let bestDiff = Math.abs(cumMany[bestEnd] - targetCum);
      for (let end = cursor + 2; end <= maxEnd; end++) {
        const diff = Math.abs(cumMany[end] - targetCum);
        if (diff <= bestDiff) {
          bestDiff = diff;
          bestEnd = end;
        } else {
          break;
        }
      }
      grouped.push(many.slice(cursor, bestEnd).join('\n\n'));
      cursor = bestEnd;
    }
    return grouped;
  }

  const headMany = many.map(isStandaloneHeadingText);
  const headFew = few.map(isStandaloneHeadingText);

  const dp: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(M + 1).fill(Infinity));
  const parent: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(M + 1).fill(-1));
  dp[0][0] = 0;

  for (let j = 1; j <= N; j++) {
    const targetSeg = cumFew[j] - cumFew[j - 1];
    const targetCum = cumFew[j];
    const kMin = j === N ? M : j;
    const kMax = M - (N - j);

    for (let k = kMin; k <= kMax; k++) {
      const pMin = j - 1;
      const pMax = k - 1;
      let bestCost = Infinity;
      let bestP = -1;

      for (let p = pMin; p <= pMax; p++) {
        const prev = dp[j - 1][p];
        if (!Number.isFinite(prev)) continue;

        const segFrac = cumMany[k] - cumMany[p];
        let stepCost = Math.abs(segFrac - targetSeg) + Math.abs(cumMany[k] - targetCum) * 0.6;

        if (headFew[j - 1]) {
          if (k - p === 1 && headMany[p]) {
            stepCost = Math.max(0, stepCost - 0.08);
          } else if (k - p > 1) {
            stepCost += 0.12;
          }
        } else if (k - p === 1 && headMany[p]) {
          stepCost += 0.08;
        }

        const total = prev + stepCost;
        if (total < bestCost) {
          bestCost = total;
          bestP = p;
        }
      }

      dp[j][k] = bestCost;
      parent[j][k] = bestP;
    }
  }

  const boundaries = new Array<number>(N + 1);
  boundaries[N] = M;
  let cur = M;
  for (let j = N; j >= 1; j--) {
    const prev = parent[j][cur];
    boundaries[j - 1] = prev >= 0 ? prev : j - 1;
    cur = boundaries[j - 1];
  }

  const out: string[] = [];
  for (let j = 0; j < N; j++) {
    out.push(many.slice(boundaries[j], boundaries[j + 1]).join('\n\n'));
  }
  return out;
}

/**
 * Pairs original page text and translated page text into row-aligned paragraph pairs
 * for side-by-side grid rendering without dropping a single character from either side.
 */
export function pairAlignedParagraphs(
  originalText: string,
  translatedText: string
): AlignedParagraphPair[] {
  let origParas = splitRawParagraphs(originalText);
  let transParas = splitRawParagraphs(translatedText);

  if (origParas.length === 0 && transParas.length === 0) {
    return [];
  }

  if (origParas.length === 0) {
    return transParas.map((translated, index) => {
      const isHeading = isAlignedPairHeading('', translated);
      return {
        index,
        original: '',
        translated,
        ...(isHeading ? { isHeading: true } : {})
      };
    });
  }

  if (transParas.length === 0) {
    return origParas.map((original, index) => {
      const isHeading = isAlignedPairHeading(original, '');
      return {
        index,
        original,
        translated: '',
        ...(isHeading ? { isHeading: true } : {})
      };
    });
  }

  // Single-newline compatibility when texts lack blank-line paragraph separators.
  if (origParas.length === 1 && transParas.length === 1) {
    const origLines = origParas[0].split('\n').map((s) => s.trim()).filter(Boolean);
    const transLines = transParas[0].split('\n').map((s) => s.trim()).filter(Boolean);
    if (origLines.length > 1 && origLines.length === transLines.length) {
      origParas = origLines;
      transParas = transLines;
    }
  } else if (origParas.length === 1 && transParas.length > 1) {
    const origLines = origParas[0].split('\n').map((s) => s.trim()).filter(Boolean);
    if (origLines.length === transParas.length) {
      origParas = origLines;
    }
  } else if (transParas.length === 1 && origParas.length > 1) {
    const transLines = transParas[0].split('\n').map((s) => s.trim()).filter(Boolean);
    if (transLines.length === origParas.length) {
      transParas = transLines;
    }
  }

  // Case A: Exact 1:1 paragraph match.
  if (origParas.length === transParas.length) {
    return origParas.map((original, index) => {
      const translated = transParas[index];
      const isHeading = isAlignedPairHeading(original, translated);
      return {
        index,
        original,
        translated,
        ...(isHeading ? { isHeading: true } : {})
      };
    });
  }

  // Case B: One side has more paragraphs than the other — dynamically group by cumulative character proportion.
  if (origParas.length > transParas.length) {
    const groupedOrig = groupManyToFew(origParas, transParas);
    return transParas.map((translated, index) => {
      const original = groupedOrig[index];
      const isHeading = isAlignedPairHeading(original, translated);
      return {
        index,
        original,
        translated,
        ...(isHeading ? { isHeading: true } : {})
      };
    });
  }

  const groupedTrans = groupManyToFew(transParas, origParas);
  return origParas.map((original, index) => {
    const translated = groupedTrans[index];
    const isHeading = isAlignedPairHeading(original, translated);
    return {
      index,
      original,
      translated,
      ...(isHeading ? { isHeading: true } : {})
    };
  });
}

// ---------- Markdown & Blocks Projection ----------

function buildBlocksFromAlignedPages(records: AlignedPageRecord[]): Block[] {
  const blocks: Block[] = [];
  const sorted = [...records].sort((a, b) => a.page - b.page);

  for (const record of sorted) {
    blocks.push({ type: 'h2', text: `第 ${record.page} 页` });

    const translated = normalizeText(record.translatedText).trim();
    if (translated) {
      const paragraphs = translated.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
      for (const para of paragraphs) {
        if (/^###\s+/.test(para)) {
          blocks.push({ type: 'h3', text: para.replace(/^###\s+/, '').trim() });
        } else if (/^##\s+/.test(para)) {
          blocks.push({ type: 'h2', text: para.replace(/^##\s+/, '').trim() });
        } else if (/^#\s+/.test(para)) {
          blocks.push({ type: 'h1', text: para.replace(/^#\s+/, '').trim() });
        } else if (/^>\s+/.test(para)) {
          blocks.push({ type: 'quote', text: para.replace(/^>\s+/gm, '').trim() });
        } else {
          blocks.push({ type: 'p', text: para });
        }
      }
    } else if (record.status === 'error') {
      blocks.push({
        type: 'quote',
        text: `[第 ${record.page} 页翻译失败] ${record.error ?? '请稍后重试'}`
      });
    } else if (record.status === 'pending') {
      blocks.push({ type: 'p', text: `[第 ${record.page} 页待翻译]` });
    }
  }

  return blocks;
}

/**
 * Exports a page-aligned translated article as clean page-by-page Markdown
 * (either side-by-side `'bilingual'` or `'translation'` only), including cross-page stitch notes.
 */
export function exportAlignedMarkdown(
  article: Article,
  mode: 'bilingual' | 'translation' = 'bilingual'
): string {
  const lines: string[] = [`# ${article.title}`];
  const records = [...(article.alignedPages ?? [])].sort((a, b) => a.page - b.page);

  if (records.length === 0) {
    for (const block of article.blocks) {
      lines.push('');
      if (block.type === 'h1') lines.push(`# ${block.text}`);
      else if (block.type === 'h2') lines.push(`## ${block.text}`);
      else if (block.type === 'h3') lines.push(`### ${block.text}`);
      else if (block.type === 'quote') lines.push(`> ${block.text}`);
      else if (block.type === 'li') lines.push(`- ${block.text}`);
      else lines.push(block.text);
    }
    return lines.join('\n').trim() + '\n';
  }

  const stitchedCount = records.filter((r) => Boolean(r.carriedFromNext)).length;
  const dirLabel =
    article.translationDirection === 'zh-en'
      ? '中 → 英'
      : article.translationDirection === 'en-zh'
        ? '英 → 中'
        : '自动';
  lines.push('');
  lines.push(
    `> 翻译方向：${dirLabel} · 共 ${records.length} 页${stitchedCount > 0 ? ` · 跨页断句自动拼接 ${stitchedCount} 处` : ''}`
  );

  for (const record of records) {
    lines.push('');
    lines.push(`## 第 ${record.page} 页`);

    const notes: string[] = [];
    if (record.absorbedFromStart) {
      notes.push(`本页开头的跨页残句已自动并入第 ${Math.max(1, record.page - 1)} 页完整翻译。`);
    }
    if (record.carriedFromNext) {
      notes.push(
        `已自动衔接第 ${record.page + 1} 页跨页续句${record.hyphenJoined ? '（含连字符断词合并）' : ''}。`
      );
    }
    if (notes.length > 0) {
      lines.push('');
      for (const note of notes) {
        lines.push(`> 注：${note}`);
      }
    }

    const translatedBody = record.translatedText.trim()
      ? record.translatedText.trim()
      : record.status === 'error'
        ? `> 翻译失败：${record.error ?? '未知错误'}`
        : record.status === 'pending'
          ? '（待翻译）'
          : '（本页内容已并入上一页完整翻译）';

    if (mode === 'bilingual') {
      const alignedSource = reconstructAlignedSourceText(record);
      lines.push('');
      lines.push('### 原文');
      lines.push('');
      lines.push(alignedSource || '（本页内容已并入上一页完整翻译）');
      lines.push('');
      lines.push('### 译文');
      lines.push('');
      lines.push(translatedBody);
    } else {
      lines.push('');
      lines.push(translatedBody);
    }
  }

  return lines.join('\n').trim() + '\n';
}

// ---------- Persistence & Translation Orchestration ----------

function isFatalTranslationError(error: unknown): boolean {
  if (!(error instanceof AiError)) return false;
  if (error.code === 'no-key') return true;
  if (error.code === 'http') {
    if (error.status === 401 || error.status === 402 || error.status === 403) return true;
    if (error.status === 429 && /上限|预算|额度|余额|quota|budget|limit/i.test(error.message)) {
      return true;
    }
  }
  return false;
}

async function persistAlignedCopyState(
  copyId: string,
  records: AlignedPageRecord[]
): Promise<Article | undefined> {
  const now = Date.now();
  const blocks = buildBlocksFromAlignedPages(records);
  const wordCount = blocks.reduce((acc, b) => acc + countWords(b.text), 0);

  const updated = await db.transaction('rw', [db.articles, db.articleSummaries], async () => {
    const existing = await db.articleSummaries.get(copyId);
    if (!existing || existing.deletedAt !== undefined) return undefined;

    const clonedRecords = records.map((r) => ({ ...r }));
    const draftArticle: Article = {
      ...existing,
      blocks,
      alignedPages: clonedRecords,
      wordCount,
      updatedAt: now
    };
    const rawMarkdown = exportAlignedMarkdown(draftArticle, 'translation');

    const nextSummary = {
      ...existing,
      alignedPages: clonedRecords,
      rawMarkdown,
      wordCount,
      pageCount: clonedRecords.length,
      updatedAt: now
    };
    await db.articleSummaries.put(nextSummary);
    await db.articles.put({ id: copyId, blocks });
    return { ...nextSummary, blocks };
  });

  if (updated) {
    emitArticlesChanged();
  }
  return updated;
}

async function runAlignedTranslationLoop(
  copy: Article,
  opts: {
    providerId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: AlignedTranslationProgress) => void;
  }
): Promise<Article> {
  const records: AlignedPageRecord[] = (copy.alignedPages ?? []).map((r) => ({ ...r }));
  const totalPages = records.length;
  const stitchedCount = records.filter((r) => Boolean(r.carriedFromNext)).length;
  const cacheArticleId = copy.sourceArticleId ?? copy.id;
  const direction: BilingualDirection =
    copy.translationDirection ??
    detectBilingualDirection(records.map((r) => r.originalText).join('\n'));

  let completedPages = records.filter((r) => r.status === 'done').length;
  let failedPages = records.filter((r) => r.status === 'error').length;
  let cachedPages = 0;
  let latestCopy: Article = copy;
  let stoppedStatus: 'paused' | 'error' | null = null;
  let stoppedMessage: string | undefined;

  const emitProgress = (
    currentPage: number,
    status: AlignedTranslationProgress['status'],
    message?: string
  ) => {
    opts.onProgress?.({
      copyArticleId: copy.id,
      totalPages,
      completedPages,
      failedPages,
      currentPage,
      stitchedCount,
      cachedPages,
      status,
      ...(message ? { message } : {})
    });
  };

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.status === 'done') continue;

    if (opts.signal?.aborted) {
      stoppedStatus = 'paused';
      stoppedMessage = '已暂停逐页翻译，可随时断点续译';
      emitProgress(record.page, 'paused', stoppedMessage);
      break;
    }

    // If retrying a previously failed page, reset its error count before attempting.
    const wasError = record.status === 'error';
    if (wasError) {
      failedPages = Math.max(0, failedPages - 1);
    }

    emitProgress(record.page, 'running', `正在翻译第 ${record.page} / ${totalPages} 页`);

    const sourceText = reconstructAlignedSourceText(record);
    if (!sourceText.trim()) {
      records[i] = {
        ...record,
        translatedText: '',
        status: 'done',
        error: undefined,
        updatedAt: Date.now()
      };
      completedPages++;
      latestCopy = (await persistAlignedCopyState(copy.id, records)) ?? latestCopy;
      emitProgress(record.page, 'running');
      continue;
    }

    const prevRecord = i > 0 ? records[i - 1] : undefined;
    const contextBefore = prevRecord
      ? reconstructAlignedSourceText(prevRecord).slice(-400) || undefined
      : undefined;

    let pageWasCached = false;
    try {
      const segment = await translateBilingualStream({
        articleId: cacheArticleId,
        scope: `aligned-page:${record.page}`,
        sourceText,
        contextBefore,
        spaceId: copy.spaceId,
        direction,
        providerId: opts.providerId,
        signal: opts.signal,
        onEvent: (ev) => {
          if ((ev.type === 'start' || ev.type === 'done' || ev.type === 'segment') && ev.cached) {
            pageWasCached = true;
          }
        }
      });

      if (pageWasCached) cachedPages++;

      records[i] = {
        ...record,
        translatedText: segment.translatedText,
        status: 'done',
        error: undefined,
        model: segment.model,
        updatedAt: segment.updatedAt
      };
      completedPages++;
      latestCopy = (await persistAlignedCopyState(copy.id, records)) ?? latestCopy;
      emitProgress(record.page, 'running');
    } catch (error) {
      if (opts.signal?.aborted || (error instanceof AiError && error.code === 'aborted')) {
        // Keep the interrupted page pending so continueAlignedTranslation resumes cleanly from here.
        records[i] = {
          ...record,
          status: 'pending',
          error: undefined,
          updatedAt: Date.now()
        };
        latestCopy = (await persistAlignedCopyState(copy.id, records)) ?? latestCopy;
        stoppedStatus = 'paused';
        stoppedMessage = '已暂停逐页翻译，已完成页面已保存';
        emitProgress(record.page, 'paused', stoppedMessage);
        break;
      }

      const errMsg = error instanceof Error ? error.message : '本页翻译失败';
      records[i] = {
        ...record,
        status: 'error',
        error: errMsg,
        updatedAt: Date.now()
      };
      failedPages++;
      latestCopy = (await persistAlignedCopyState(copy.id, records)) ?? latestCopy;

      if (isFatalTranslationError(error)) {
        stoppedStatus = 'error';
        stoppedMessage = errMsg;
        emitProgress(record.page, 'error', errMsg);
        break;
      }

      emitProgress(record.page, 'running', `第 ${record.page} 页翻译失败：${errMsg}`);
    }
  }

  if (!stoppedStatus) {
    const finalStatus: AlignedTranslationProgress['status'] =
      failedPages > 0 && completedPages === 0 ? 'error' : 'completed';
    const finalMessage =
      failedPages > 0
        ? `完成 ${completedPages}/${totalPages} 页，${failedPages} 页失败可重试`
        : `全部 ${totalPages} 页对齐翻译已完成`;
    emitProgress(records[records.length - 1]?.page ?? 1, finalStatus, finalMessage);
  }

  return (await getArticle(copy.id)) ?? latestCopy;
}

/**
 * Clones a source article without modifying a single character of the original, builds
 * cross-page sentence-stitched slices, creates a 1:1 page-aligned copy (zero-copy sharing
 * the original binary blob via `sourceArticleId`), and streams page-by-page translations
 * with incremental persistence and AbortSignal pause/resume support.
 */
export async function cloneAndAlignTranslateArticle(
  articleId: string,
  opts: CloneAlignedTranslationOptions = {}
): Promise<Article> {
  const orig = await getArticle(articleId);
  if (!orig) {
    throw new Error('找不到指定的原材料，无法生成逐页对齐译本');
  }

  const origPages = await getArticlePages(articleId);
  let sourcePages: MaterialPage[];
  if (origPages.length > 0) {
    sourcePages = origPages;
  } else {
    sourcePages = buildVirtualPagesFromBlocks(orig.blocks, DEFAULT_TARGET_WORDS_PER_PAGE, orig.id);
    if (sourcePages.length === 0) {
      sourcePages = [{ articleId: orig.id, page: 1, text: '' }];
    }
  }

  const slices = buildAlignedPageSlices(sourcePages);
  const fullSourceText = slices.map((s) => s.originalText).join('\n');
  const direction: BilingualDirection = opts.direction ?? detectBilingualDirection(fullSourceText);
  const dirTitleLabel = direction === 'en-zh' ? '中文' : '英文';
  const copyTitle = opts.title?.trim() || `${orig.title}（${dirTitleLabel}对齐译本）`;
  const targetSpaceId = opts.spaceId ?? orig.spaceId;

  const now = Date.now();
  const initialRecords: AlignedPageRecord[] = slices.map((slice) => ({
    page: slice.page,
    originalText: slice.originalText,
    translatedText: '',
    ...(slice.carriedFromNext ? { carriedFromNext: slice.carriedFromNext } : {}),
    ...(slice.absorbedFromStart ? { absorbedFromStart: slice.absorbedFromStart } : {}),
    ...(slice.hyphenJoined ? { hyphenJoined: true } : {}),
    status: 'pending',
    updatedAt: now
  }));

  const initialBlocks = buildBlocksFromAlignedPages(initialRecords);
  const draftForMd: Article = {
    id: '',
    title: copyTitle,
    kind: orig.kind,
    blocks: initialBlocks,
    wordCount: 0,
    createdAt: now,
    updatedAt: now,
    progress: 0,
    translationDirection: direction,
    alignedPages: initialRecords
  };
  const initialMarkdown = exportAlignedMarkdown(draftForMd, 'translation');

  const copy = await createArticle(
    {
      title: copyTitle,
      kind: orig.kind,
      blocks: initialBlocks,
      ...(orig.source ? { source: orig.source } : {}),
      ...(orig.siteName ? { siteName: orig.siteName } : {}),
      ...(orig.byline ? { byline: orig.byline } : {}),
      ...(targetSpaceId ? { spaceId: targetSpaceId } : {}),
      ...(orig.sourceType ? { sourceType: orig.sourceType } : {}),
      studyStatus: 'not_started',
      lastPage: 1,
      pageCount: slices.length,
      ...(orig.hasBlob ? { hasBlob: true } : {}),
      sourceArticleId: orig.id,
      translationDirection: direction,
      alignedPages: initialRecords,
      rawMarkdown: initialMarkdown
    },
    {
      pages: slices.map((s) => ({
        page: s.page,
        text: s.originalText
      }))
    }
  );

  // Record material_import timeline footprint for the newly created aligned translation copy.
  try {
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'material_import',
      title: `生成逐页对齐译本：《${copy.title}》`,
      ...(copy.spaceId ? { spaceId: copy.spaceId } : {}),
      articleId: copy.id,
      entityId: copy.id,
      meta: {
        kind: copy.kind,
        sourceArticleId: orig.id,
        direction,
        pageCount: slices.length,
        stitchedCount: slices.filter((s) => Boolean(s.carriedFromNext)).length
      },
      createdAt: Date.now()
    });
    timelineChanged.emit();
  } catch {
    // Non-critical timeline log must not fail translation workflow.
  }

  emitArticlesChanged();

  return runAlignedTranslationLoop(copy, {
    providerId: opts.providerId,
    signal: opts.signal,
    onProgress: opts.onProgress
  });
}

/**
 * Resumes translating all remaining (`status !== 'done'`) pages of an existing aligned copy.
 */
export async function continueAlignedTranslation(
  copyArticleId: string,
  opts: ContinueAlignedTranslationOptions = {}
): Promise<Article> {
  let copy = await getArticle(copyArticleId);
  if (!copy) {
    throw new Error('找不到指定的对齐译本');
  }

  // Fallback initialization if an article has no alignedPages yet.
  if (!copy.alignedPages || copy.alignedPages.length === 0) {
    const pages = await getArticlePages(copyArticleId);
    const sourcePages =
      pages.length > 0
        ? pages
        : buildVirtualPagesFromBlocks(copy.blocks, DEFAULT_TARGET_WORDS_PER_PAGE, copy.id);
    const slices = buildAlignedPageSlices(sourcePages);
    const now = Date.now();
    const initialized: AlignedPageRecord[] = slices.map((slice) => ({
      page: slice.page,
      originalText: slice.originalText,
      translatedText: '',
      ...(slice.carriedFromNext ? { carriedFromNext: slice.carriedFromNext } : {}),
      ...(slice.absorbedFromStart ? { absorbedFromStart: slice.absorbedFromStart } : {}),
      ...(slice.hyphenJoined ? { hyphenJoined: true } : {}),
      status: 'pending',
      updatedAt: now
    }));
    copy = (await persistAlignedCopyState(copy.id, initialized)) ?? { ...copy, alignedPages: initialized };
  }

  return runAlignedTranslationLoop(copy, {
    providerId: opts.providerId,
    signal: opts.signal,
    onProgress: opts.onProgress
  });
}

/**
 * Forces retranslation (`force: true`) of a single page in an aligned copy and persists the updated record.
 */
export async function retranslateAlignedPage(
  copyArticleId: string,
  page: number,
  opts: RetranslateAlignedPageOptions = {}
): Promise<AlignedPageRecord> {
  const copy = await getArticle(copyArticleId);
  if (!copy || !copy.alignedPages || copy.alignedPages.length === 0) {
    throw new Error('找不到指定的对齐译本或分页记录');
  }

  const records = copy.alignedPages.map((r) => ({ ...r }));
  const index = records.findIndex((r) => r.page === page);
  if (index < 0) {
    throw new Error(`对齐译本中不存在第 ${page} 页`);
  }

  const targetRecord = records[index];
  const sourceText = reconstructAlignedSourceText(targetRecord);
  const direction: BilingualDirection =
    copy.translationDirection ?? detectBilingualDirection(sourceText || targetRecord.originalText);

  if (!sourceText.trim()) {
    const emptyDone: AlignedPageRecord = {
      ...targetRecord,
      translatedText: '',
      status: 'done',
      error: undefined,
      updatedAt: Date.now()
    };
    records[index] = emptyDone;
    await persistAlignedCopyState(copy.id, records);
    return emptyDone;
  }

  const prevRecord = index > 0 ? records[index - 1] : undefined;
  const contextBefore = prevRecord
    ? reconstructAlignedSourceText(prevRecord).slice(-400) || undefined
    : undefined;

  const cacheArticleId = copy.sourceArticleId ?? copy.id;

  try {
    const segment = await translateBilingualStream({
      articleId: cacheArticleId,
      scope: `aligned-page:${page}`,
      sourceText,
      contextBefore,
      spaceId: copy.spaceId,
      direction,
      force: true,
      providerId: opts.providerId,
      signal: opts.signal,
      onDelta: opts.onDelta ? (partial) => opts.onDelta?.(partial) : undefined
    });

    const updatedRecord: AlignedPageRecord = {
      ...targetRecord,
      translatedText: segment.translatedText,
      status: 'done',
      error: undefined,
      model: segment.model,
      updatedAt: segment.updatedAt
    };
    records[index] = updatedRecord;
    await persistAlignedCopyState(copy.id, records);
    return updatedRecord;
  } catch (error) {
    if (
      targetRecord.status !== 'done' &&
      !(opts.signal?.aborted || (error instanceof AiError && error.code === 'aborted'))
    ) {
      records[index] = {
        ...targetRecord,
        status: 'error',
        error: error instanceof Error ? error.message : '单页重译失败',
        updatedAt: Date.now()
      };
      await persistAlignedCopyState(copy.id, records);
    }
    throw error;
  }
}
