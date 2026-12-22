import { aiConfigured, explainInContext } from '../ai';
import type {
  DictContextMatch,
  DictEntry,
  DictLearnerExtension,
  DictPronunciationVariant,
  RichLookupOptions,
  RichLookupResult,
  Sense
} from '../types';
import { lookup } from './index';
import { lookupLearnerExtension } from './learner-ext';

function posFamily(pos: string): string {
  const clean = pos.trim().toLowerCase();
  if (!clean) return '';
  if (clean.startsWith('v')) return 'v';
  if (clean.startsWith('n')) return 'n';
  if (clean.startsWith('adj') || clean === 'a.') return 'adj';
  if (clean.startsWith('adv') || clean === 'ad.') return 'adv';
  if (clean.startsWith('prep')) return 'prep';
  if (clean.startsWith('conj')) return 'conj';
  if (clean.startsWith('aux')) return 'aux';
  if (clean.startsWith('pron')) return 'pron';
  if (clean.startsWith('abbr')) return 'abbr';
  return clean.replace(/\.$/, '');
}

function findPronunciationForPos(
  pos: string,
  ext?: DictLearnerExtension | null
): DictPronunciationVariant | undefined {
  if (!ext?.pronunciations?.length) return undefined;
  const target = posFamily(pos);
  if (!target) return ext.pronunciations[0];
  return ext.pronunciations.find((p) => posFamily(p.pos) === target);
}

function expandCollocationVariants(phrase: string): string[] {
  const withoutNotes = phrase
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!withoutNotes) return [];
  if (!withoutNotes.includes('/')) return [withoutNotes];

  const slashParts = withoutNotes.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean);
  if (slashParts.length < 2) return [withoutNotes];

  const firstWords = slashParts[0].split(/\s+/).filter(Boolean);
  const restParts = slashParts.slice(1).map((p) => p.split(/\s+/).filter(Boolean));
  const out = new Set<string>();

  // Case A: Full parallel phrases (e.g. "keep a clear record / set a record")
  for (const part of slashParts) {
    if (part.split(/\s+/).length >= 2) out.add(part);
  }

  // Case B: Shared prefix verb/adjective or head slot with slash alternatives:
  // e.g. "accurate data / prediction" -> ["accurate data", "accurate prediction"]
  // e.g. "alleviate poverty / traffic congestion" -> ["alleviate poverty", "alleviate traffic congestion"]
  // e.g. "economic / energy crisis" -> ["economic crisis", "energy crisis"]
  if (firstWords.length >= 2) {
    const lastPart = restParts[restParts.length - 1];
    const headModifier = firstWords[0];
    const tailNoun = lastPart[lastPart.length - 1];
    // Prefix-shared slot: "alleviate poverty / traffic congestion"
    out.add(firstWords.join(' '));
    for (const part of slashParts.slice(1)) {
      if (part) out.add(`${headModifier} ${part}`);
    }
    // Suffix-shared noun slot: "economic / energy crisis"
    if (lastPart.length >= 2 && firstWords.length === 1) {
      out.add(`${firstWords[0]} ${tailNoun}`);
    }
  } else if (firstWords.length === 1) {
    const lastWords = restParts[restParts.length - 1];
    if (lastWords.length >= 2) {
      const sharedTail = lastWords.slice(1).join(' ');
      out.add(`${firstWords[0]} ${sharedTail}`);
      for (const part of slashParts.slice(1)) {
        out.add(part.includes(' ') ? part : `${part} ${sharedTail}`);
      }
    }
  }

  return [...out].filter(Boolean);
}

function matchPhraseInSentence(phrase: string, lowerSentence: string): boolean {
  const parts = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;
  const pattern = parts
    .map((part) => `${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es|ed|ing)?`)
    .join('\\s+(?:\\w+\\s+)?');
  return new RegExp(`\\b${pattern}\\b`, 'i').test(lowerSentence);
}

function findSecondarySenseMatch(
  entry: DictEntry,
  lowerSentence: string,
  ext?: DictLearnerExtension | null
): DictContextMatch | null {
  if (!ext?.secondarySenses?.length) return null;
  for (const sec of ext.secondarySenses) {
    const cueTokens: string[] = [];
    if (sec.cue) {
      for (const m of sec.cue.matchAll(/[a-z][a-z'-]{2,}/gi)) {
        cueTokens.push(m[0].toLowerCase());
      }
    }
    const meaningfulCues = cueTokens.filter(
      (t) => t !== entry.word.toLowerCase() && !['noun', 'verb', 'adj', 'adv', 'with', 'used', 'form'].includes(t)
    );
    const matchedCue = meaningfulCues.find((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerSentence));
    if (!matchedCue) continue;

    const targetPos = posFamily(sec.pos);
    let idx = entry.senses.findIndex((s) =>
      (!targetPos || posFamily(s.pos) === targetPos) &&
      s.meaning.includes(sec.meaning.slice(0, 2))
    );
    if (idx < 0 && targetPos) {
      idx = entry.senses.findIndex((s) => posFamily(s.pos) === targetPos);
    }
    const senseIdx = idx >= 0 ? idx : 0;
    const sense = entry.senses[senseIdx];
    return {
      senseIndex: senseIdx,
      sense,
      matchedPronunciation: findPronunciationForPos(sec.pos || sense.pos, ext),
      reason: `结合熟词僻义线索（${matchedCue}）定位「${sec.pos} ${sec.meaning}」`,
      confidence: 'high'
    };
  }
  return null;
}

/**
 * Pure local, zero-latency context sense matcher.
 * Priority:
 *  1. Collocation match in sentence (with slash/parenthetical expansion) -> map to matching POS/meaning;
 *  2. Case-sensitive clue (e.g. capitalized Polish vs lowercase polish);
 *  3. Secondary sense cue clues from learner extension;
 *  4. Lightweight local POS syntax cues around the target word in the sentence;
 *  5. Default primary sense fallback.
 */
export function matchContextSense(
  entry: DictEntry,
  sentence: string,
  ext?: DictLearnerExtension | null
): DictContextMatch | null {
  if (!entry || !entry.senses.length) return null;
  const cleanSentence = typeof sentence === 'string' ? sentence.trim() : '';
  if (!cleanSentence) {
    return {
      senseIndex: 0,
      sense: entry.senses[0],
      matchedPronunciation: findPronunciationForPos(entry.senses[0].pos, ext),
      reason: '默认优先常用义',
      confidence: 'low'
    };
  }

  const lowerSentence = cleanSentence.toLowerCase();

  // 1. Collocation match (expanding "/" alternatives and stripping parenthetical notes)
  if (ext?.collocations?.length) {
    for (const col of ext.collocations) {
      const variants = expandCollocationVariants(col.phrase);
      if (variants.some((v) => matchPhraseInSentence(v, lowerSentence))) {
        const targetPos = col.pos ? posFamily(col.pos) : '';
        const idx = targetPos
          ? entry.senses.findIndex((s) => posFamily(s.pos) === targetPos)
          : 0;
        const senseIdx = idx >= 0 ? idx : 0;
        const sense = entry.senses[senseIdx];
        return {
          senseIndex: senseIdx,
          sense,
          matchedCollocation: col,
          matchedPronunciation: findPronunciationForPos(col.pos || sense.pos, ext),
          reason: `匹配句中常见搭配「${col.phrase}」（${col.meaning}）`,
          confidence: 'high'
        };
      }
    }
  }

  // 2. Case-sensitive distinction (e.g. Polish vs polish)
  const wordLower = entry.word.toLowerCase();
  const escaped = wordLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactTokenMatch = cleanSentence.match(new RegExp(`\\b(${escaped}(?:s|es|ed|ing)?)\\b`, 'i'));
  const surfaceToken = exactTokenMatch?.[1] ?? '';

  if (surfaceToken) {
    const isCapitalized = /^[A-Z][a-z]+/.test(surfaceToken);
    const tokenAtStart = cleanSentence.indexOf(surfaceToken) === 0;
    if (wordLower === 'polish') {
      if (isCapitalized && !tokenAtStart) {
        const adjIdx = entry.senses.findIndex((s) => /波兰/.test(s.meaning));
        if (adjIdx >= 0) {
          return {
            senseIndex: adjIdx,
            sense: entry.senses[adjIdx],
            matchedPronunciation: findPronunciationForPos(entry.senses[adjIdx].pos, ext),
            reason: '句中首字母大写（Polish），匹配专名“波兰的/波兰人/波兰语”',
            confidence: 'high'
          };
        }
      } else if (!isCapitalized) {
        const verbIdx = entry.senses.findIndex((s) => posFamily(s.pos) === 'v' || /擦亮|润色/.test(s.meaning));
        if (verbIdx >= 0) {
          return {
            senseIndex: verbIdx,
            sense: entry.senses[verbIdx],
            matchedPronunciation: findPronunciationForPos(entry.senses[verbIdx].pos, ext),
            reason: '句中小写（polish），匹配动词/普通名词“擦亮，润色”',
            confidence: 'high'
          };
        }
      }
    }
  }

  // 3. Secondary sense cue clues from learner extension
  const secMatch = findSecondarySenseMatch(entry, lowerSentence, ext);
  if (secMatch) return secMatch;

  // 4. Lightweight local POS syntax heuristics
  const beforeMatch = cleanSentence.match(
    new RegExp(`(?:^|\\s)([A-Za-z'-]+)\\s+${escaped}(?:s|es|ed|ing)?\\b`, 'i')
  );
  const prevWord = beforeMatch?.[1]?.toLowerCase() ?? '';
  let inferredPos: 'v' | 'n' | 'adj' | 'adv' | undefined;

  if (['to', 'will', 'would', 'can', 'could', 'must', 'should', 'may', 'might', 'did', 'does', 'do', 'please', "don't", 'not'].includes(prevWord)) {
    inferredPos = 'v';
  } else if (/(?:ed|ing)$/.test(surfaceToken.toLowerCase()) && !['a', 'an', 'the', 'this', 'that', 'my', 'your', 'his', 'her', 'its', 'their', 'our', 'very', 'more', 'most'].includes(prevWord)) {
    inferredPos = 'v';
  } else if (['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'some', 'any', 'no', 'every', 'each'].includes(prevWord)) {
    inferredPos = 'n';
  } else if (['very', 'quite', 'rather', 'too', 'extremely', 'fairly', 'so', 'more', 'most'].includes(prevWord)) {
    inferredPos = 'adj';
  }

  if (inferredPos) {
    const idx = entry.senses.findIndex((s: Sense) => posFamily(s.pos) === inferredPos);
    if (idx >= 0) {
      const sense = entry.senses[idx];
      return {
        senseIndex: idx,
        sense,
        matchedPronunciation: findPronunciationForPos(sense.pos, ext),
        reason: `根据句中前置词「${prevWord}」推断此处作 ${sense.pos || inferredPos}`,
        confidence: 'medium'
      };
    }
  }

  return {
    senseIndex: 0,
    sense: entry.senses[0],
    matchedPronunciation: findPronunciationForPos(entry.senses[0].pos, ext),
    reason: '未触发特定搭配或词性线索，优先展示核心常用义',
    confidence: 'low'
  };
}

/**
 * Combined lookup: base dictionary + on-demand learner extension + local context match + optional AI context meaning.
 */
export async function lookupWithLearnerDetails(
  word: string,
  opts: RichLookupOptions = {}
): Promise<RichLookupResult> {
  const base = await lookup(word);
  if (!base.entry) {
    return { ...base, extension: null, contextMatch: null };
  }

  const includeExt = opts.includeExtension !== false;
  const extension = includeExt ? await lookupLearnerExtension(base.entry.word) : null;
  const contextMatch = opts.sentence
    ? matchContextSense(base.entry, opts.sentence, extension)
    : null;

  let aiContext: RichLookupResult['aiContext'];
  if (opts.includeAiContext && opts.sentence && aiConfigured()) {
    try {
      aiContext = await explainInContext(base.entry.word, opts.sentence, opts.signal);
    } catch {
      // Optional AI context must never fail the rich lookup
    }
  }

  return {
    ...base,
    extension,
    contextMatch,
    ...(aiContext ? { aiContext } : {})
  };
}
