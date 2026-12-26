// W3: evidence retrieval for the course / exam AI companion. Before the AI answers, the question is
// matched (bilingual BM25) against what the student actually has: confirmed lesson notes, board
// recognition text, transcripts and the course materials in play. The hits become numbered
// citations the answer must point to, so the AI never invents "as covered in lecture 3".

import { db } from './db';
import { matchesCourseQuery } from './agent/authz';
import { buildExcerpt, formatCitationLabel, loadRetrievalChunks, tokenizeBilingual } from './chat-store';
import { scopeLessons } from './exam-scope';
import { active } from './study-utils';
import type { ChatCitation, ChatCitationSource, Lesson, LessonAsset, StudySpace } from './types';

export interface EvidenceContext {
  lessonId?: string;
  examPlanId?: string;
  /** The material open beside the conversation, and its page. */
  articleId?: string;
  page?: number;
}

interface Chunk {
  source: ChatCitationSource;
  text: string;
  label: string;
  /** Diversity key: at most PER_DOC chunks from the same note, board, transcript or page. */
  doc: string;
  boost: number;
  lessonId?: string;
  assetId?: string;
  articleId?: string;
  page?: number;
  blockIndex?: number;
}

const MAX_ARTICLES = 12;
const MAX_LESSONS = 400;
const PER_DOC = 2;
const CHUNK_CHARS = 600;
const MATERIAL_READ_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Splits Markdown / plain text into paragraph-sized pieces; long paragraphs become windows. */
export function splitParagraphs(text: string): string[] {
  const out: string[] = [];
  let carry = '';
  for (const raw of text.split(/\n\s*\n/)) {
    const para = raw.trim();
    if (!para) continue;
    // A bare heading or a very short line reads better attached to what follows it.
    if (para.length < 40 && !carry) { carry = para; continue; }
    const joined = carry ? `${carry}\n${para}` : para;
    carry = '';
    for (let i = 0; i < joined.length; i += CHUNK_CHARS) out.push(joined.slice(i, i + CHUNK_CHARS));
  }
  if (carry) out.push(carry);
  return out;
}

function lessonChunks(lesson: Lesson, assets: LessonAsset[], prefix: string, boost: number): Chunk[] {
  const name = `${prefix}${lesson.title}`;
  const chunks: Chunk[] = [];
  for (const text of splitParagraphs(lesson.notesMarkdown ?? '')) {
    chunks.push({ source: 'lesson_notes', text, label: `${name} · 课堂笔记`, doc: `n:${lesson.id}`, boost, lessonId: lesson.id });
  }
  const boards = assets
    .filter((a) => a.kind === 'board' || a.kind === 'photo')
    .sort((a, b) => (a.takenAt ?? a.createdAt) - (b.takenAt ?? b.createdAt));
  boards.forEach((a, i) => {
    for (const text of splitParagraphs(a.recognizedMarkdown || a.text || '')) {
      chunks.push({ source: 'board', text, label: `${name} · 板书 ${i + 1}`, doc: `a:${a.id}`, boost, lessonId: lesson.id, assetId: a.id });
    }
  });
  for (const a of assets.filter((x) => x.kind === 'transcript')) {
    for (const text of splitParagraphs(a.text ?? '')) {
      chunks.push({ source: 'transcript', text, label: `${name} · 转写`, doc: `a:${a.id}`, boost, lessonId: lesson.id, assetId: a.id });
    }
  }
  return chunks;
}

/** Lessons, materials and per-lesson weights for the context; exam scope wins over the lesson. */
async function evidencePool(ctx: EvidenceContext, includeCourseMaterials: boolean) {
  let lessons: Lesson[] = [];
  let articleIds: string[] = [];
  let currentLesson: string | undefined;
  let multiCourse = false;

  const plan = ctx.examPlanId ? await db.examPlans.get(ctx.examPlanId) : undefined;
  if (active(plan)) {
    lessons = await scopeLessons(plan);
    multiCourse = plan.spaceIds.length > 1;
    articleIds = [...plan.referenceArticleIds, ...lessons.flatMap((l) => l.articleIds)];
    // Asking from a lesson inside the exam scope still favours that lesson.
    if (ctx.lessonId && lessons.some((l) => l.id === ctx.lessonId)) currentLesson = ctx.lessonId;
  } else if (ctx.examPlanId && includeCourseMaterials) {
    throw new Error('考试范围已失效');
  } else if (ctx.lessonId) {
    const lesson = await db.lessons.get(ctx.lessonId);
    if (active(lesson)) {
      currentLesson = lesson.id;
      // Earlier and later lessons of the same course are fair evidence ("上周讲过的…").
      lessons = (await db.lessons.where('spaceId').equals(lesson.spaceId).toArray()).filter(active);
      articleIds = [...lesson.articleIds];
    }
  }

  let taskCourses: Set<string> | undefined;
  if (includeCourseMaterials) {
    const { OUTLINE_MATERIAL_SOURCE } = await import('./exam-outline');
    const courses = active(plan) ? plan.spaceIds : [...new Set(lessons.map(l => l.spaceId))];
    const available = await db.articleSummaries.where('spaceId').anyOf(courses).and(active).toArray();
    articleIds.push(...available.filter(a => a.source !== OUTLINE_MATERIAL_SOURCE)
      .sort((a,b) => b.createdAt - a.createdAt).map(a => a.id));
    taskCourses = new Set(courses);
  }

  // Keep the newest lessons if a course is huge; the current one always stays.
  if (lessons.length > MAX_LESSONS) {
    lessons = [...lessons].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_LESSONS);
    if (currentLesson && !lessons.some((l) => l.id === currentLesson)) {
      const cur = await db.lessons.get(currentLesson);
      if (active(cur)) lessons.push(cur);
    }
  }

  // The open material first, then lesson / reference materials, deduplicated and capped.
  const ordered = [...new Set([...(ctx.articleId ? [ctx.articleId] : []), ...articleIds])];
  const summaries = await db.articleSummaries.bulkGet(ordered);
  const allowedCourses = taskCourses ?? (plan && active(plan) ? new Set(plan.spaceIds) : undefined);
  const articles = summaries.filter(active).filter((a) =>
    // The open material is in play; others must belong to the exam's courses when there is a plan.
    (!includeCourseMaterials && a.id === ctx.articleId) || !allowedCourses || !a.spaceId || allowedCourses.has(a.spaceId)
  ).slice(0, MAX_ARTICLES);

  return { lessons, articles, currentLesson, multiCourse };
}

/**
 * Retrieves numbered evidence for a companion question. Returns [] when nothing in the course
 * matches: the caller then tells the AI it has no source, rather than padding with noise.
 */
export async function retrieveCompanionEvidence(
  query: string,
  ctx: EvidenceContext,
  topK = 6
): Promise<ChatCitation[]> {
  return (await openEvidence(ctx)).search(query, topK);
}

/** Freeze the available documents for a single task and reuse them across searches. */
export async function openEvidence(ctx: EvidenceContext, includeCourseMaterials = false) {
  const { lessons, articles, currentLesson, multiCourse } = await evidencePool(ctx, includeCourseMaterials);

  const chunks: Chunk[] = [];
  if (lessons.length) {
    const ids = lessons.map((l) => l.id);
    const assets = (await db.lessonAssets.where('lessonId').anyOf(ids).toArray()).filter(active);
    const byLesson = new Map<string, LessonAsset[]>();
    for (const a of assets) byLesson.set(a.lessonId, [...(byLesson.get(a.lessonId) ?? []), a]);
    const courseNames = multiCourse
      ? new Map((await db.spaces.bulkGet([...new Set(lessons.map((l) => l.spaceId))])).flatMap((s) => (s ? [[s.id, s.name] as const] : [])))
      : undefined;
    for (const lesson of lessons) {
      const prefix = courseNames?.get(lesson.spaceId) ? `${courseNames.get(lesson.spaceId)} · ` : '';
      chunks.push(...lessonChunks(lesson, byLesson.get(lesson.id) ?? [], prefix, lesson.id === currentLesson ? 1.3 : 1));
    }
  }
  const articleChunks = await mapWithConcurrency(articles, MATERIAL_READ_CONCURRENCY, (article) => loadRetrievalChunks(article.id));
  articles.forEach((article, index) => {
    for (const c of articleChunks[index]) {
      const isOpen = article.id === ctx.articleId;
      const onPage = isOpen && ctx.page !== undefined && c.page === ctx.page;
      chunks.push({
        source: 'material', text: c.text, doc: `m:${article.id}:${c.page ?? c.blockIndex ?? 0}`,
        label: `《${article.title}》${formatCitationLabel(c.page, c.blockIndex)}`,
        boost: onPage ? 1.4 : isOpen ? 1.15 : 1,
        articleId: article.id,
        ...(c.page !== undefined ? { page: c.page } : {}),
        ...(c.blockIndex !== undefined ? { blockIndex: c.blockIndex } : {})
      });
    }
  });
  return {
    titles: [...articles.map(a => a.title), ...lessons.map(l => l.title)],
    search: (query: string, topK: number) => rank(chunks, ctx, query, topK)
  };
}

/**
 * Resolves a cross-course lookup target by name without reading any course content.
 * Excludes courses already covered by the current conversation scope.
 */
export async function findCrossCourseTargets(
  courseName: string,
  excludeSpaceIds: readonly string[] = []
): Promise<{ match?: StudySpace; ambiguous: StudySpace[] }> {
  const query = courseName.trim().toLowerCase();
  if (!query) return { ambiguous: [] };
  const excluded = new Set(excludeSpaceIds);
  const candidates = (await db.spaces.toArray()).filter(
    (s) => active(s) && s.status !== 'archived' && !excluded.has(s.id)
  );
  const exact = candidates.filter((s) => s.name.trim().toLowerCase() === query);
  if (exact.length === 1) return { match: exact[0], ambiguous: [] };
  if (exact.length > 1) return { ambiguous: exact.slice(0, 6) };
  const fuzzy = candidates.filter((s) => matchesCourseQuery(s.name, courseName));
  if (fuzzy.length === 1) return { match: fuzzy[0], ambiguous: [] };
  if (fuzzy.length > 1) return { ambiguous: fuzzy.slice(0, 6) };
  return { ambiguous: [] };
}

/**
 * Opens read-only evidence for an explicitly requested external course.
 * All returned labels carry the course name prefix so cross-course provenance stays clear.
 */
export async function openCourseEvidence(spaceId: string) {
  const space = await db.spaces.get(spaceId);
  if (!active(space) || space.status === 'archived') {
    throw new Error('找不到要对照的课程');
  }
  const { OUTLINE_MATERIAL_SOURCE } = await import('./exam-outline');
  let lessons = (await db.lessons.where('spaceId').equals(spaceId).toArray()).filter(active);
  if (lessons.length > MAX_LESSONS) {
    lessons = [...lessons].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_LESSONS);
  }
  const courseMaterials = (await db.articleSummaries.where('spaceId').equals(spaceId).and(active).toArray())
    .filter((a) => a.source !== OUTLINE_MATERIAL_SOURCE)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_ARTICLES);

  const chunks: Chunk[] = [];
  if (lessons.length) {
    const ids = lessons.map((l) => l.id);
    const assets = (await db.lessonAssets.where('lessonId').anyOf(ids).toArray()).filter(active);
    const byLesson = new Map<string, LessonAsset[]>();
    for (const a of assets) byLesson.set(a.lessonId, [...(byLesson.get(a.lessonId) ?? []), a]);
    const prefix = `${space.name} · `;
    for (const lesson of lessons) {
      chunks.push(...lessonChunks(lesson, byLesson.get(lesson.id) ?? [], prefix, 1));
    }
  }
  const materialChunks = await mapWithConcurrency(courseMaterials, MATERIAL_READ_CONCURRENCY, (article) => loadRetrievalChunks(article.id));
  courseMaterials.forEach((article, index) => {
    for (const c of materialChunks[index]) {
      chunks.push({
        source: 'material',
        text: c.text,
        doc: `m:${article.id}:${c.page ?? c.blockIndex ?? 0}`,
        label: `${space.name} · 《${article.title}》${formatCitationLabel(c.page, c.blockIndex)}`,
        boost: 1,
        articleId: article.id,
        ...(c.page !== undefined ? { page: c.page } : {}),
        ...(c.blockIndex !== undefined ? { blockIndex: c.blockIndex } : {})
      });
    }
  });
  return {
    space,
    search: (query: string, topK: number) => rank(chunks, {}, query, topK)
  };
}

async function rank(chunks: Chunk[], ctx: EvidenceContext, query: string, topK: number): Promise<ChatCitation[]> {
  const limit = Math.max(1, Math.min(10, topK));
  if (chunks.length === 0) return [];

  const queryTokens = [...new Set(tokenizeBilingual(query))];
  const docTokens = chunks.map((c) => tokenizeBilingual(c.text));
  const df = new Map<string, number>();
  let totalLen = 0;
  for (const tokens of docTokens) {
    totalLen += tokens.length;
    for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = chunks.length;
  const avgdl = Math.max(1, totalLen / n);
  const k1 = 1.5;
  const b = 0.75;

  const scored = chunks.map((chunk, i) => {
    const tokens = docTokens[i];
    let score = 0;
    if (queryTokens.length && tokens.length) {
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const q of queryTokens) {
        const freq = tf.get(q) ?? 0;
        if (!freq) continue;
        const docFreq = df.get(q) ?? 0;
        const idf = Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5));
        score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * tokens.length) / avgdl)));
      }
    }
    return { chunk, score: score * chunk.boost };
  });

  const embedding = await import('./local/semantic').then(m=>m.rank(query)).catch(()=>undefined);
  if (embedding?.chunks.size) {
    // Reciprocal rank fusion within the current lesson / exam pool only.
    const lexical = scored.filter(s=>s.score>0).sort((a,b)=>b.score-a.score);
    const semantic = scored.map(s=>({s, similarity:embedding.chunks.get(s.chunk.doc+'\0'+s.chunk.text) ?? 0}))
      .filter(hit=>hit.similarity>0).sort((a,b)=>b.similarity-a.similarity);
    lexical.forEach((s,i)=>{s.score=1/(20+i);});
    semantic.forEach(({s},i)=>{s.score+=1/(20+i);});
  }

  const picked: Chunk[] = [];
  const perDoc = new Map<string, number>();
  const seenText = new Set<string>();
  for (const { chunk } of scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score)) {
    const used = perDoc.get(chunk.doc) ?? 0;
    const key = chunk.text.replace(/\s+/g, ' ').trim();
    if (used >= PER_DOC || seenText.has(key)) continue;
    perDoc.set(chunk.doc, used + 1);
    seenText.add(key);
    picked.push(chunk);
    if (picked.length >= limit) break;
  }

  // Nothing matched: only the page the student is looking at is still honest context.
  if (picked.length === 0 && ctx.articleId && ctx.page !== undefined) {
    picked.push(...chunks.filter((c) => c.articleId === ctx.articleId && c.page === ctx.page).slice(0, 2));
  }

  return picked.map((c) => ({
    source: c.source,
    label: c.label,
    // The AI sees only the excerpt, so it is a little longer than the reader's 220 characters.
    excerpt: buildExcerpt(c.text, queryTokens, 360),
    ...(c.articleId ? { articleId: c.articleId } : {}),
    ...(c.page !== undefined ? { page: c.page } : {}),
    ...(c.blockIndex !== undefined ? { blockIndex: c.blockIndex } : {}),
    ...(c.lessonId ? { lessonId: c.lessonId } : {}),
    ...(c.assetId ? { assetId: c.assetId } : {})
  }));
}
