import { englishChanged as changed } from './events';
import { LISTENING_STAGES } from './english';
import type { GradeWritingInput, SaveExpressionInput, SaveSpeakingReviewInput } from './english';
import type {
  EnglishErrorProfile,
  Expression,
  ListeningProgress,
  ListeningStage,
  SkillDimension,
  SpeakingFocus,
  SpeakingPromptOptions,
  SpeakingReview,
  WordSkills,
  WritingAttempt,
  WritingTaskKind
} from './types';
import { active, findActive, patchActive } from './study-utils';
import { textSimilarity } from './memory';
import { emptySkills, record, usedWords } from './skill-evidence';
import { ask, parseResult } from './study-ai';
import { db } from './db';
import { recordTimelineEvent } from './timeline';

// ---------- listening ladder ----------

export async function getListeningProgress(articleId: string): Promise<ListeningProgress> {
  return await db.listeningProgress.get(articleId) ?? { articleId, stage: 'blind', completed: [], hardSentences: [], updatedAt: 0 };
}

async function changeListening(articleId: string, edit: (row: ListeningProgress) => void) {
  const next = await db.transaction('rw', db.listeningProgress, async () => {
    const row = await getListeningProgress(articleId);
    edit(row);
    row.updatedAt = Date.now();
    await db.listeningProgress.put(row);
    return row;
  });
  changed.emit();
  return next;
}

export async function setListeningStage(articleId: string, stage: ListeningStage): Promise<ListeningProgress> {
  return changeListening(articleId, row => {
    row.stage = stage;
    row.completed = LISTENING_STAGES.slice(0, LISTENING_STAGES.indexOf(stage));
  });
}

export async function toggleHardSentence(articleId: string, blockIndex: number): Promise<ListeningProgress> {
  return changeListening(articleId, row => {
    const hard = new Set(row.hardSentences);
    if (!hard.delete(blockIndex)) hard.add(blockIndex);
    row.hardSentences = [...hard].sort((a,b) => a - b);
  });
}

// ---------- writing & translation grading ----------

/** Strong-tier AI. Throws AiError('no-key') without AI. Stores the attempt and feeds the profile. */
export async function gradeWriting(input: GradeWritingInput, signal?: AbortSignal): Promise<WritingAttempt> {
  signal?.throwIfAborted();
  const { reference, ...submission } = input;
  const effectiveBand = input.band ?? input.level;
  const style = input.taskStyle ?? input.kind;
  const guide = input.kind === 'zh_to_en' && reference?.trim()
    ? 'reference 为文章原句。参考译法只是一种写法，不要求逐字一致。' : '';
  const rubric = style === 'free_writing'
    ? '按实用英语写作（如邮件、日常沟通、短文）从表达清晰度、得体度、用词准确性和语法结构以 15 分制批改，不要强套四六级模板，给出中文解释。'
    : effectiveBand === 'ielts'
      ? '参考雅思写作标准（任务回应、连贯衔接、词汇丰富度、语法多样性）折算为 15 分制批改，给出中文解释。'
      : effectiveBand === 'toefl'
        ? '参考托福写作标准（论证展开、语言准确度、句式控制）折算为 15 分制批改，给出中文解释。'
        : effectiveBand === 'cet6'
          ? '按大学英语六级写作或汉译英 15 分制批改，给出中文解释。'
          : '按大学英语四六级写作或汉译英 15 分制批改，给出中文解释。';
  const { model, text } = await ask('strong', 'writing',
    guide + rubric + '只返回 JSON { "score":0,"issues":[{"kind":"grammar 或 chinglish 或 word_choice 或 structure 或 spelling","excerpt":"精确原文","suggestion":"建议写法","explanation":"中文原因"}],"improved":"改写","expressions":["可积累的表达"] }',
    JSON.stringify(input), { signal });
  const output = parseResult<WritingAttempt>(text);
  if (!Number.isFinite(output?.score) || !Array.isArray(output.issues)) throw new Error('批改结果缺少成绩或问题列表');
  const issues = output.issues.filter(i => i && ['grammar','chinglish','word_choice','structure','spelling'].includes(i.kind)
    && typeof i.excerpt === 'string' && i.excerpt.trim() && input.text.includes(i.excerpt)
    && typeof i.suggestion === 'string' && typeof i.explanation === 'string');
  const attempt: WritingAttempt = { ...submission, id: crypto.randomUUID(), createdAt: Date.now(), model, issues,
    score: Math.max(0, Math.min(15, output.score!)), improved: typeof output.improved === 'string' ? output.improved : undefined,
    expressions: Array.isArray(output.expressions) ? output.expressions.filter(e => typeof e === 'string') : [] };
  const words = await usedWords(input.text);
  await db.transaction('rw', db.writingAttempts, db.skillEvidence, async () => {
    await db.writingAttempts.add(attempt);
    for (const word of words) await record(word, 'write', true);
  });
  const titleLabel = style === 'free_writing'
    ? '自由写作'
    : input.kind === 'zh_to_en'
      ? '汉译英'
      : effectiveBand === 'cet6'
        ? '六级写作'
        : '英语写作';
  await recordTimelineEvent({ type: 'writing_graded', entityId: attempt.id,
    title: titleLabel + ' · ' + attempt.score + ' / 15' });
  changed.emit();
  return attempt;
}

export async function listWritingAttempts(kind?: WritingTaskKind): Promise<WritingAttempt[]> {
  return (await db.writingAttempts.toArray()).filter(active).filter((a) => !kind || a.kind === kind).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteWritingAttempt(id: string): Promise<void> {
  if (await patchActive(db.writingAttempts, id, { deletedAt: Date.now() })) changed.emit();
}

export async function getEnglishErrorProfile(): Promise<EnglishErrorProfile> {
  const all = (await db.writingAttempts.toArray()).filter(active);
  const byKind = { grammar: 0, chinglish: 0, word_choice: 0, structure: 0, spelling: 0 };
  const groups: EnglishErrorProfile['recurring'] = [];
  for (const a of all) for (const i of a.issues) {
    byKind[i.kind]++;
    const pattern = i.excerpt.trim() + ' → ' + i.suggestion.trim();
    const found = groups.find(g => g.kind === i.kind &&
      (g.pattern.toLowerCase() === pattern.toLowerCase() || textSimilarity(g.pattern, pattern) >= 0.72));
    if (found) {
      found.count++;
      found.lastAt = Math.max(found.lastAt, a.createdAt);
    } else groups.push({ kind: i.kind, pattern, count: 1, lastAt: a.createdAt });
  }
  return { attempts: all.length, byKind, recurring: groups.filter(g => g.count >= 2).sort((a,b) => b.count - a.count) };
}

// ---------- expression bank ----------

export async function listExpressions(query?: string): Promise<Expression[]> {
  const q = query?.trim().toLowerCase();
  return (await db.expressions.toArray()).filter(active).filter((e) => !q || e.text.toLowerCase().includes(q)).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Idempotent on text (case-insensitive). */
export async function saveExpression(input: SaveExpressionInput): Promise<Expression> {
  const textLower = input.text.trim().toLowerCase();
  if (!textLower) throw new Error('请输入表达');
  const row = await db.transaction('rw', db.expressions, async () => {
    const existing = await db.expressions.where('textLower').equals(textLower).first();
    const now = Date.now();
    const next = { id: crypto.randomUUID(), createdAt: now, ...existing, ...input,
      meaning: input.meaning?.trim() || existing?.meaning,
      example: input.example?.trim() || existing?.example,
      text: existing?.text ?? input.text.trim(), textLower, updatedAt: now, deletedAt: undefined };
    await db.expressions.put(next);
    return next;
  });
  changed.emit();
  return row;
}

export async function deleteExpression(id: string): Promise<void> {
  if (await patchActive(db.expressions, id, { deletedAt: Date.now() })) changed.emit();
}

// ---------- four-dimension mastery (evidence only) ----------

/** Record one real practice event for a word / expression in one dimension. */
export async function recordSkillEvidence(term: string, dimension: SkillDimension, correct: boolean): Promise<void> {
  await record(term, dimension, correct);
}

export async function getWordSkills(term: string): Promise<WordSkills> {
  const { read, listen, write, speak } = await db.skillEvidence.get(term.trim().toLowerCase()) ?? emptySkills();
  return { read, listen, write, speak };
}

// ---------- speaking: prompt for ChatGPT / Gemini, then review ----------

const FOCUS_LABEL: Record<SpeakingFocus, string> = {
  retell: 'retell the article in my own words',
  discussion: 'discuss the ideas of the article',
  interview: 'run a mock interview about the topic',
  cet_oral: 'practise the CET spoken English test format'
};

/** Built locally from the article, recent saved words and weak expressions. No AI call. */
export async function buildSpeakingPrompt(opts: SpeakingPromptOptions): Promise<string> {
  const minutes = opts.minutes ?? 10;
  const target = { chatgpt: 'ChatGPT voice mode', gemini: 'Gemini Live', generic: 'Voice conversation' }[opts.target];
  const [summary, article, words, profile] = await Promise.all([
    opts.articleId ? db.articleSummaries.get(opts.articleId) : undefined,
    opts.articleId ? db.articles.get(opts.articleId) : undefined,
    db.words.where('savedAt').aboveOrEqual(Date.now() - 14 * 86400000).reverse().limit(12).toArray(),
    getEnglishErrorProfile()
  ]);
  return [
    `You are my English speaking partner. Let's spend about ${minutes} minutes. I want to ${FOCUS_LABEL[opts.focus]}.`,
    'Ask one question at a time and wait for my answer. Keep your turns short.',
    'Gently correct my grammar and Chinglish after each answer, then continue.',
    target + (opts.focus === 'cet_oral' ? '. Include a self-introduction, a short talk and pair discussion.' : '.'),
    summary ? 'Topic: ' + summary.title + '\n' + (article?.blocks.slice(0, 4).map(b => b.text).join(' ').slice(0,600) ?? '')
      : 'Pick a topic suitable for a Chinese university student.',
    ...(words.length ? ['Encourage me to use: ' + words.map(w => w.word).join(', ')] : []),
    ...profile.recurring.slice(0, 5).map(r => 'Watch for: ' + r.pattern),
    'At the end, list my 5 most important mistakes and 5 useful expressions.'
  ].join('\n');
}

/** Stores a pasted-back conversation; finds which saved words were used. */
export async function saveSpeakingReview(input: SaveSpeakingReviewInput): Promise<SpeakingReview> {
  const user = /^\s*(?:user|me|you|学生|用户|我|你)(?:\s+said|说)?\s*[:：]\s*/i;
  const partner = /^\s*(?:assistant|chatgpt|gemini|ai|助手|老师)(?:\s+said|说)?\s*[:：]\s*/i;
  const turns: string[] = [];
  let mine = true;
  for (const line of input.transcript.replace(/\r/g, '').split('\n')) {
    if (partner.test(line)) { mine = false; continue; }
    if (user.test(line)) {
      mine = true;
      turns.push(line.replace(user, ''));
    } else if (mine) {
      if (!turns.length) turns.push('');
      turns[turns.length - 1] += '\n' + line;
    }
  }
  let spoken = turns.join('\n').replace(/\s+/g, ' ').trim();
  const prompt = input.prompt.replace(/\s+/g, ' ').trim();
  if (prompt && spoken.startsWith(prompt)) spoken = spoken.slice(prompt.length);
  const review: SpeakingReview = { id: crypto.randomUUID(), ...input, usedWords: await usedWords(spoken), createdAt: Date.now() };
  await db.transaction('rw', db.speakingReviews, db.skillEvidence, async () => {
    await db.speakingReviews.add(review);
    for (const word of review.usedWords) await record(word, 'speak', true);
  });
  changed.emit();
  return review;
}

/** Light-tier AI feedback on a stored review, on demand. */
export async function reviewSpeaking(id: string, signal?: AbortSignal): Promise<SpeakingReview> {
  signal?.throwIfAborted();
  const review = await findActive(db.speakingReviews, id);
  if (!review) throw new Error('找不到这次口语记录');
  const { text } = await ask('light', 'speaking', '用简体中文复盘口语练习，引用原句指出语法和表达问题，给出自然改写。',
    review.transcript, { signal, articleId: review.articleId });
  const next = await patchActive(db.speakingReviews, id, { feedbackMarkdown: text });
  if (!next) throw new Error('找不到这次口语记录');
  changed.emit();
  return next;
}

export async function listSpeakingReviews(): Promise<SpeakingReview[]> {
  return (await db.speakingReviews.toArray()).filter(active).sort((a, b) => b.createdAt - a.createdAt);
}
