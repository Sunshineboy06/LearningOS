import { db } from '../db';
import { recentPracticeArticles } from '../english';
import { getEnglishErrorProfile, listExpressions } from '../english-store';
import type {
  EnglishCoachEvidenceItem,
  EnglishCoachEvidenceProfile,
  EnglishCoachLevel,
  EnglishCoachPronunciationSummary,
  EnglishCoachSessionDetail
} from '../types';
import { listSavedWords } from '../words';
import { getEnglishCoachSession } from './store';

async function latestCoachPronunciation(): Promise<EnglishCoachPronunciationSummary | undefined> {
  let latest: EnglishCoachPronunciationSummary | undefined;
  for (const task of await db.englishCoachTasks.toArray()) {
    const pronunciation = task.lastPronunciation;
    if (pronunciation && (!latest || pronunciation.createdAt > latest.createdAt)) latest = pronunciation;
  }
  return latest;
}

/**
 * Build a strictly evidence-backed learner profile for personalized Coach recommendations.
 * When real evidence is sparse or absent, returns `insufficientEvidence: true` and never
 * fabricates mastery levels or weak spots (Vision §1.3, Coach Plan Round 3).
 */
export async function buildEvidenceProfile(opts: {
  sessionId?: string;
  detail?: EnglishCoachSessionDetail | null;
} = {}): Promise<EnglishCoachEvidenceProfile> {
  const detail = opts.detail ?? (opts.sessionId ? await getEnglishCoachSession(opts.sessionId) : null);
  const preferredLevel: EnglishCoachLevel =
    detail?.activeTask?.level
    ?? detail?.session.preferences?.preferredLevel
    ?? 'cet4';

  const [recentArticles, savedWords, expressions, errorProfile, skillRows, fallbackPron] = await Promise.all([
    recentPracticeArticles(5).catch(() => []),
    listSavedWords().catch(() => []),
    listExpressions().catch(() => []),
    getEnglishErrorProfile().catch(() => ({
      attempts: 0,
      byKind: { grammar: 0, chinglish: 0, word_choice: 0, structure: 0, spelling: 0 },
      recurring: []
    })),
    db.skillEvidence.toArray().catch(() => []),
    detail || opts.sessionId
      ? Promise.resolve(undefined)
      : latestCoachPronunciation().catch(() => undefined)
  ]);
  const speakSkillRows = skillRows.filter((row) => row.speak.evidence > 0);
  const speakPassed = speakSkillRows.filter((row) => row.speak.correct > 0).length;

  const evidence: EnglishCoachEvidenceItem[] = [];
  if (recentArticles.length > 0) {
    evidence.push({
      source: 'reading',
      summary: `近期阅读过 ${recentArticles.length} 篇英文材料（最近：《${recentArticles[0].title}》）`,
      count: recentArticles.length,
      timestamp: recentArticles[0].updatedAt
    });
  }
  if (savedWords.length > 0) {
    evidence.push({
      source: 'words',
      summary: `词本中累计收藏 ${savedWords.length} 个生词（最近：${savedWords.slice(0, 5).map((w) => w.word).join('、')}）`,
      count: savedWords.length,
      timestamp: savedWords[0].savedAt
    });
  }
  if (expressions.length > 0) {
    evidence.push({
      source: 'expressions',
      summary: `个人表达库已积累 ${expressions.length} 条表达`,
      count: expressions.length,
      timestamp: expressions[0].updatedAt
    });
  }
  if (errorProfile.attempts > 0) {
    evidence.push({
      source: 'writing',
      summary: `已完成 ${errorProfile.attempts} 次写作/翻译真实批改${errorProfile.recurring.length ? `，识别出 ${errorProfile.recurring.length} 类高频反复问题` : ''}`,
      count: errorProfile.attempts
    });
  }

  const latestPron = detail?.activeTask?.lastPronunciation ?? fallbackPron;
  if (latestPron) {
    evidence.push({
      source: 'speaking',
      summary: `最近一次跟读实测总分 ${latestPron.totalScore} 分${latestPron.weakWords.length ? `（待加强词：${latestPron.weakWords.slice(0, 3).map((w) => w.word).join('、')}）` : ''}`,
      timestamp: latestPron.createdAt
    });
  }
  if (speakSkillRows.length > 0) {
    const lastSpokeAt = speakSkillRows.reduce((max, row) => Math.max(max, row.speak.lastAt ?? 0), 0);
    evidence.push({
      source: 'skills',
      summary: `口语「说」维度已为 ${speakSkillRows.length} 个已保存词/表达记录练习证据（其中 ${speakPassed} 个已通过）`,
      count: speakSkillRows.length,
      ...(lastSpokeAt > 0 ? { timestamp: lastSpokeAt } : {})
    });
  }

  const insufficientEvidence =
    recentArticles.length === 0
    && savedWords.length === 0
    && expressions.length === 0
    && errorProfile.attempts === 0
    && !latestPron
    && speakSkillRows.length === 0;

  const recommendations: EnglishCoachEvidenceProfile['recommendations'] = [];
  if (errorProfile.recurring.length > 0) {
    const top = errorProfile.recurring[0];
    recommendations.push({
      title: `针对「${top.pattern}」做句式改写与汉译英巩固`,
      reason: `依据：历史 ${errorProfile.attempts} 次写作批改中同类问题出现 ${top.count} 次`,
      mode: 'translation'
    });
  }
  if (expressions.length > 0) {
    recommendations.push({
      title: `用近期收藏表达（如 ${expressions[0].text}）造句练习`,
      reason: `依据：个人表达库共有 ${expressions.length} 条已保存表达`,
      mode: 'expressions'
    });
  }
  if (recentArticles.length > 0) {
    recommendations.push({
      title: `围绕刚读过的《${recentArticles[0].title}》进行精听或理解问答`,
      reason: '依据：近期阅读记录中有可复用的英文材料',
      mode: 'listening'
    });
  }
  if (latestPron && (latestPron.weakWords.length > 0 || latestPron.omittedWords.length > 0)) {
    const focus = [...latestPron.omittedWords, ...latestPron.weakWords.map((w) => w.word)].slice(0, 3);
    recommendations.push({
      title: `强化跟读薄弱词（${focus.join('、')}）`,
      reason: `依据：上次真实跟读评分（总分 ${latestPron.totalScore}）识别的弱项`,
      mode: 'speaking'
    });
  }

  return {
    insufficientEvidence,
    preferredLevel,
    recentArticles: recentArticles.map((a) => ({ id: a.id, title: a.title })),
    recentSavedWords: savedWords.slice(0, 12).map((w) => w.word),
    savedExpressionCount: expressions.length,
    writingAttempts: errorProfile.attempts,
    recurringErrors: errorProfile.recurring.slice(0, 6).map((r) => ({
      kind: r.kind,
      pattern: r.pattern,
      count: r.count
    })),
    ...(latestPron ? { latestPronunciation: latestPron } : {}),
    evidence,
    recommendations
  };
}
