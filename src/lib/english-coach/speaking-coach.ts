import type {
  EnglishCoachPronunciationAnalysis,
  EnglishCoachPronunciationSummary,
  EnglishCoachPracticeTarget,
  PronunciationResult
} from '../types';
import { splitSentences } from './shared';

/**
 * Compute real pronunciation diagnostics from an actual Pronunciada result.
 * Never fabricates scores when no real PronunciationResult was provided (J03).
 */
export function analyzePronunciationScore(
  result: PronunciationResult,
  targetText: string,
  blockIndex: number,
  previous?: EnglishCoachPronunciationSummary
): EnglishCoachPronunciationAnalysis {
  const totalScore = Math.round(
    typeof result.scores?.total === 'number' && Number.isFinite(result.scores.total)
      ? result.scores.total
      : result.prob * 100
  );
  const accuracy = typeof result.scores?.accuracy === 'number' ? Math.round(result.scores.accuracy) : undefined;
  const fluency = typeof result.scores?.fluency === 'number' ? Math.round(result.scores.fluency) : undefined;
  const prosodic = typeof result.scores?.prosodic === 'number' ? Math.round(result.scores.prosodic) : undefined;

  const omittedWords: string[] = [];
  const weakWords: { word: string; score: number; weakPhones: string[] }[] = [];

  for (const w of result.words ?? []) {
    if (w.omitted) {
      omittedWords.push(w.text);
      continue;
    }
    const wordScore = Math.round(w.prob * 100);
    if (wordScore < 72) {
      const weakPhones = (w.phones ?? [])
        .filter((p) => p.omitted || p.prob < 0.68)
        .map((p) => p.ipa)
        .filter(Boolean);
      weakWords.push({
        word: w.text,
        score: wordScore,
        weakPhones: [...new Set(weakPhones)].slice(0, 4)
      });
    }
  }

  weakWords.sort((a, b) => a.score - b.score);

  let deltaTotal: number | undefined;
  let improvedWords: string[] | undefined;
  if (previous) {
    deltaTotal = totalScore - previous.totalScore;
    const nowWeak = new Set([
      ...omittedWords.map((w) => w.toLowerCase()),
      ...weakWords.map((w) => w.word.toLowerCase())
    ]);
    const prevWeak = [
      ...previous.omittedWords,
      ...previous.weakWords.map((w) => w.word)
    ];
    const improved = prevWeak.filter((w) => !nowWeak.has(w.toLowerCase()));
    if (improved.length > 0) improvedWords = [...new Set(improved)];
  }

  const summary: EnglishCoachPronunciationSummary = {
    blockIndex,
    targetText,
    totalScore,
    ...(accuracy !== undefined ? { accuracy } : {}),
    ...(fluency !== undefined ? { fluency } : {}),
    ...(prosodic !== undefined ? { prosodic } : {}),
    omittedWords,
    weakWords: weakWords.slice(0, 8),
    ...(deltaTotal !== undefined ? { deltaTotal } : {}),
    ...(improvedWords ? { improvedWords } : {}),
    createdAt: Date.now()
  };

  // Pick a focused target sentence or phrase containing the weakest/omitted words for targeted re-practice
  const focusWords = [
    ...omittedWords,
    ...weakWords.map((w) => w.word)
  ].slice(0, 5);

  const sentences = splitSentences(targetText);
  let focusText = targetText;
  if (sentences.length > 1 && focusWords.length > 0) {
    const firstWeak = focusWords[0].toLowerCase();
    const matched = sentences.find((s) => s.toLowerCase().includes(firstWeak));
    if (matched) focusText = matched;
  }

  const practiceTarget: EnglishCoachPracticeTarget = {
    kind: 'pronunciation',
    title: focusWords.length > 0
      ? `针对性跟读强化（重点词：${focusWords.join('、')}）`
      : '整句流畅度巩固跟读',
    targetText: focusText,
    focusWords,
    blockIndex
  };

  const parts: string[] = [];
  const scoreBits = [`总分 ${totalScore}`];
  if (accuracy !== undefined) scoreBits.push(`准确度 ${accuracy}`);
  if (fluency !== undefined) scoreBits.push(`流利度 ${fluency}`);
  if (prosodic !== undefined) scoreBits.push(`韵律 ${prosodic}`);
  parts.push(`本次跟读评分：${scoreBits.join(' · ')}。`);

  if (deltaTotal !== undefined) {
    const sign = deltaTotal > 0 ? `+${deltaTotal}` : `${deltaTotal}`;
    parts.push(`较上次总分变化：${sign} 分${improvedWords?.length ? `（已改善：${improvedWords.join('、')}）` : ''}。`);
  }
  if (omittedWords.length > 0) {
    parts.push(`漏读词：${omittedWords.join('、')}，注意不要吞掉弱读音节或句尾词。`);
  }
  if (weakWords.length > 0) {
    const detailList = weakWords.slice(0, 4).map((w) =>
      `${w.word}（${w.score} 分${w.weakPhones.length ? `，注意 /${w.weakPhones.join(' ')}/` : ''}）`
    );
    parts.push(`发音待加强：${detailList.join('；')}。`);
  }
  if (omittedWords.length === 0 && weakWords.length === 0) {
    parts.push('整体发音稳定清晰，可以试着加快一点语速保持自然语调再读一遍。');
  } else {
    parts.push(`建议先慢速跟读下面这句，重点咬清上述单词后再点「开始录音」重评：\n「${focusText}」`);
  }

  return {
    summary,
    guidance: parts.join('\n'),
    practiceTarget
  };
}
