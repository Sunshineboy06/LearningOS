import { db } from './db';
import { serviceSearch } from './data-backend';
import type {
  ArticleSummary,
  BankQuestion,
  ChatSession,
  ExamPlan,
  Lesson,
  SearchHit,
  SearchHitType,
  SearchMode,
  SearchResult
} from './types';

export interface GlobalSearchOptions {
  query: string;
  mode?: SearchMode;
  spaceId?: string;
  types?: SearchHitType[];
  topK?: number;
}

interface SearchCandidate {
  id: string;
  type: SearchHitType;
  title: string;
  body: string;
  spaceId?: string;
  articleId?: string;
  lessonId?: string;
  examPlanId?: string;
  page?: number;
  route: string;
  updatedAt?: number;
}

const ALL_TYPES: SearchHitType[] = [
  'space',
  'article',
  'page',
  'capture',
  'knowledge',
  'flashcard',
  'word',
  'chat',
  'wrong_question',
  'task',
  'question',
  'memory', 'lesson', 'inquiry', 'note'
];

const CJK_RUN_RE = /[\u4e00-\u9fff]+/g;
const LATIN_WORD_RE = /[a-z0-9]+/gi;

function stemEnglish(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ing') && token.length > 5) {
    const base = token.slice(0, -3);
    return base.endsWith(base[base.length - 1] + base[base.length - 1]) ? base.slice(0, -1) : base;
  }
  if (token.endsWith('ed') && token.length > 4) {
    const base = token.slice(0, -2);
    return base.endsWith(base[base.length - 1] + base[base.length - 1]) ? base.slice(0, -1) : base;
  }
  if (token.endsWith('es') && token.length > 4 && /(s|x|z|ch|sh)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

/**
 * Mixed Chinese/English tokenizer producing weighted term frequencies:
 * - English tokens: lowercase + lightweight stem normalization
 * - Chinese text: CJK 2-grams (weight 1.0) + single chars (lower weight 0.3 for fallback/short queries)
 */
export function tokenizeWeighted(text: string): Map<string, number> {
  const weights = new Map<string, number>();
  const add = (term: string, w: number) => {
    weights.set(term, (weights.get(term) ?? 0) + w);
  };

  const lower = text.toLowerCase();

  const latinMatches = lower.match(LATIN_WORD_RE);
  if (latinMatches) {
    for (const raw of latinMatches) {
      add(raw, 1.0);
      const stemmed = stemEnglish(raw);
      if (stemmed !== raw) add(stemmed, 0.85);
    }
  }

  const cjkMatches = lower.match(CJK_RUN_RE);
  if (cjkMatches) {
    for (const run of cjkMatches) {
      const chars = Array.from(run);
      if (chars.length === 1) {
        add(`c:${chars[0]}`, 0.9);
      } else {
        for (let i = 0; i < chars.length - 1; i++) {
          add(`b:${chars[i]}${chars[i + 1]}`, 1.0);
        }
        for (const ch of chars) {
          add(`c:${ch}`, 0.25);
        }
      }
    }
  }

  return weights;
}

function splitKeywordTerms(query: string): string[] {
  return query
    .toLowerCase()
    .trim()
    .split(/[\s,，。；;、/|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function scoreKeywordMatch(queryLower: string, terms: string[], title: string, body: string): number {
  const titleLower = title.toLowerCase();
  const bodyLower = body.toLowerCase();
  let score = 0;

  // Exact full phrase match.
  if (titleLower === queryLower) {
    score += 3.0;
  } else if (titleLower.includes(queryLower)) {
    score += 2.2;
  }
  if (bodyLower.includes(queryLower)) {
    score += 1.4;
  }

  if (terms.length > 0) {
    let matchedTerms = 0;
    let titleTermHits = 0;
    for (const term of terms) {
      const inTitle = titleLower.includes(term);
      const inBody = bodyLower.includes(term);
      if (inTitle || inBody) {
        matchedTerms++;
        if (inTitle) titleTermHits++;
      }
    }
    const coverage = matchedTerms / terms.length;
    if (coverage > 0) {
      if (matchedTerms === terms.length) {
        score += 1.0 + (titleTermHits / terms.length) * 0.6;
      } else if (score > 0 || coverage >= 0.5) {
        score += coverage * 0.65 + (titleTermHits / terms.length) * 0.3;
      }
    }
  }

  return score;
}

function buildSnippet(text: string, query: string, terms: string[]): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= 140) return clean;

  const lower = clean.toLowerCase();
  const qLower = query.toLowerCase().trim();
  let hitIndex = qLower ? lower.indexOf(qLower) : -1;

  if (hitIndex < 0) {
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx >= 0) {
        hitIndex = idx;
        break;
      }
    }
  }

  // Try matching any Chinese 2-gram or English stem from the query.
  if (hitIndex < 0) {
    const cjkRuns = qLower.match(CJK_RUN_RE) ?? [];
    for (const run of cjkRuns) {
      const chars = Array.from(run);
      for (let i = 0; i < chars.length - 1; i++) {
        const idx = lower.indexOf(chars[i] + chars[i + 1]);
        if (idx >= 0) {
          hitIndex = idx;
          break;
        }
      }
      if (hitIndex >= 0) break;
    }
  }

  if (hitIndex < 0) {
    const latin = qLower.match(LATIN_WORD_RE) ?? [];
    for (const word of latin) {
      const stem = stemEnglish(word);
      const idx = lower.indexOf(stem);
      if (idx >= 0) {
        hitIndex = idx;
        break;
      }
    }
  }

  if (hitIndex < 0) {
    return `${clean.slice(0, 120).trim()}…`;
  }

  const start = Math.max(0, hitIndex - 32);
  const end = Math.min(clean.length, hitIndex + 96);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

async function collectCandidates(
  typeSet: Set<SearchHitType>,
  spaceId?: string
): Promise<SearchCandidate[]> {
  const candidates: SearchCandidate[] = [];

  const activeSpaces = (await db.spaces.toArray()).filter((s) => !s.deletedAt);
  const activeSpaceIds = new Set(activeSpaces.map((s) => s.id));

  for (const type of ['lesson', 'inquiry', 'note'] as const) {
    if (!typeSet.has(type)) continue;
    const table = { lesson: db.lessons, inquiry: db.inquiries, note: db.knowledgeNotes }[type];
    for (const row of await table.toArray()) {
      if (type === 'lesson' && !activeSpaceIds.has(row.spaceId ?? '')) continue;
      if (row.deletedAt !== undefined || (spaceId && row.spaceId !== spaceId)) continue;
      const hit = 'text' in row
        ? { title: row.text, body: row.tags?.join(' ') ?? '', route: `/footprints?inquiry=${encodeURIComponent(row.id)}` }
        : 'markdown' in row
          ? { title: row.title, body: row.markdown, route: `/footprints/notes/${encodeURIComponent(row.id)}` }
          : {
              title: row.title,
              body: row.notesMarkdown ?? row.draftMarkdown ?? '',
              lessonId: row.id,
              route: `/spaces/${encodeURIComponent(row.spaceId ?? '')}?tab=lessons&lesson=${encodeURIComponent(row.id)}`
            };
      candidates.push({ id: type + ':' + row.id, type, spaceId: row.spaceId, updatedAt: row.updatedAt, ...hit });
    }
  }

  const needArticleMap =
    typeSet.has('article') ||
    typeSet.has('page') ||
    typeSet.has('capture') ||
    typeSet.has('word') ||
    typeSet.has('chat');
  const articleSummaries = needArticleMap
    ? (await db.articleSummaries.toArray()).filter(
        (a) => !a.deletedAt && (!a.spaceId || activeSpaceIds.has(a.spaceId))
      )
    : [];
  const articleMap = new Map<string, ArticleSummary>(articleSummaries.map((a) => [a.id, a]));

  if (typeSet.has('space')) {
    const {forCourse} = await (await import('./course-exams')).schedule();
    const spaces = activeSpaces.filter((s) => !spaceId || s.id === spaceId);
    for (const sp of spaces) {
      candidates.push({
        id: `space:${sp.id}`,
        type: 'space',
        title: sp.name,
        body: [sp.description, sp.category, ...forCourse(sp).map(p => [p.title,p.date,p.time,p.scopeText,p.targetScore].join(' '))].filter(Boolean).join(' '),
        spaceId: sp.id,
        route: `#/spaces/${encodeURIComponent(sp.id)}`,
        updatedAt: sp.updatedAt
      });
    }
  }

  if (typeSet.has('article')) {
    const filteredSummaries = spaceId
      ? articleSummaries.filter((a) => a.spaceId === spaceId)
      : articleSummaries;
    const contents = await db.articles.bulkGet(filteredSummaries.map((a) => a.id));
    for (let i = 0; i < filteredSummaries.length; i++) {
      const summary = filteredSummaries[i];
      const blocksText = (contents[i]?.blocks ?? []).map((b) => b.text).join(' ');
      candidates.push({
        id: `article:${summary.id}`,
        type: 'article',
        title: summary.title,
        body: [summary.source ?? '', summary.siteName ?? '', blocksText].filter(Boolean).join(' '),
        spaceId: summary.spaceId,
        articleId: summary.id,
        route: `#/read/${encodeURIComponent(summary.id)}`,
        updatedAt: summary.updatedAt
      });
    }
  }

  if (typeSet.has('page')) {
    const pages = await db.materialPages.toArray();
    for (const p of pages) {
      const summary = articleMap.get(p.articleId);
      if (!summary) continue;
      if (spaceId && summary.spaceId !== spaceId) continue;
      candidates.push({
        id: `page:${p.articleId}:${p.page}`,
        type: 'page',
        title: `${summary.title} · 第 ${p.page} 页`,
        body: p.text,
        spaceId: summary.spaceId,
        articleId: p.articleId,
        page: p.page,
        route: `#/read/${encodeURIComponent(p.articleId)}?page=${p.page}`,
        updatedAt: summary.updatedAt
      });
    }
  }

  if (typeSet.has('capture')) {
    const captures = await db.captures.toArray();
    for (const c of captures) {
      const summary = articleMap.get(c.articleId);
      if (!summary) continue;
      const effectiveSpaceId = c.spaceId ?? summary.spaceId;
      if (effectiveSpaceId && !activeSpaceIds.has(effectiveSpaceId)) continue;
      if (spaceId && effectiveSpaceId !== spaceId) continue;
      candidates.push({
        id: `capture:${c.id}`,
        type: 'capture',
        title: `${c.articleTitle}${c.page ? ` · 第 ${c.page} 页` : ''} 摘录`,
        body: [c.text, c.note].filter(Boolean).join(' '),
        spaceId: effectiveSpaceId,
        articleId: c.articleId,
        page: c.page,
        route: `#/read/${encodeURIComponent(c.articleId)}${c.page ? `?page=${c.page}` : ''}`,
        updatedAt: c.updatedAt ?? c.createdAt
      });
    }
  }

  if (typeSet.has('knowledge')) {
    const points = (await db.knowledgePoints.toArray()).filter(
      (kp) => !kp.deletedAt && activeSpaceIds.has(kp.spaceId) && (!spaceId || kp.spaceId === spaceId)
    );
    for (const kp of points) {
      candidates.push({
        id: `knowledge:${kp.id}`,
        type: 'knowledge',
        title: kp.name,
        body: kp.description,
        spaceId: kp.spaceId,
        route: `#/spaces/${encodeURIComponent(kp.spaceId)}?tab=knowledge&kp=${encodeURIComponent(kp.id)}`,
        updatedAt: kp.updatedAt
      });
    }
  }

  if (typeSet.has('flashcard')) {
    const cards = (await db.flashcards.toArray()).filter(
      (f) => !f.deletedAt && (!f.spaceId || activeSpaceIds.has(f.spaceId)) && (!spaceId || f.spaceId === spaceId)
    );
    for (const fc of cards) {
      const cardParam = `card=${encodeURIComponent(fc.id)}`;
      const route = fc.spaceId
        ? `#/review?tab=cards&space=${encodeURIComponent(fc.spaceId)}&${cardParam}`
        : `#/review?tab=cards&${cardParam}`;
      candidates.push({
        id: `flashcard:${fc.id}`,
        type: 'flashcard',
        title: fc.front,
        body: [fc.back, ...(fc.tags ?? []), fc.articleTitle ?? ''].filter(Boolean).join(' '),
        spaceId: fc.spaceId,
        articleId: fc.articleId,
        page: fc.page,
        route,
        updatedAt: fc.updatedAt
      });
    }
  }

  if (typeSet.has('word')) {
    const words = await db.words.toArray();
    for (const w of words) {
      if (!w.word?.trim()) continue;
      if (spaceId) {
        const belongsToSpace = w.contexts.some((ctx) => articleMap.get(ctx.articleId)?.spaceId === spaceId);
        if (!belongsToSpace) continue;
      }
      const sensesText = w.entry.senses.map((s) => `${s.pos} ${s.meaning}`.trim()).join('；');
      const contextText = w.contexts.map((c) => c.sentence).join(' ');
      candidates.push({
        id: `word:${w.word}`,
        type: 'word',
        title: w.word,
        body: [sensesText, contextText, ...(w.entry.forms ?? [])].filter(Boolean).join(' '),
        route: `#/words?q=${encodeURIComponent(w.word)}`,
        updatedAt: w.updatedAt ?? w.savedAt
      });
    }
  }

  if (typeSet.has('chat')) {
    const [sessions, messages, lessons, examPlans] = await Promise.all([
      db.chatSessions.toArray(),
      db.chatMessages.toArray(),
      db.lessons.toArray(),
      db.examPlans.toArray()
    ]);
    const sessionMap = new Map<string, ChatSession>(sessions.map((s) => [s.id, s]));
    const activeLessonMap = new Map<string, Lesson>(
      lessons
        .filter((l) => l.deletedAt === undefined && activeSpaceIds.has(l.spaceId))
        .map((l) => [l.id, l])
    );
    const activeExamPlanMap = new Map<string, ExamPlan>(
      examPlans
        .filter(
          (ep) =>
            ep.deletedAt === undefined &&
            (ep.spaceIds.length === 0 || ep.spaceIds.some((sid) => activeSpaceIds.has(sid)))
        )
        .map((ep) => [ep.id, ep])
    );

    for (const msg of messages) {
      const session = sessionMap.get(msg.sessionId);
      if (!session) continue;

      let effectiveSpaceId: string | undefined;
      let route: string | null = null;
      let matchedLessonId: string | undefined;
      let matchedExamPlanId: string | undefined;
      let matchedArticleId: string | undefined;

      if (session.articleId) {
        const article = articleMap.get(session.articleId);
        if (!article) continue;
        if (session.spaceId && article.spaceId && session.spaceId !== article.spaceId) continue;
        effectiveSpaceId = session.spaceId ?? article.spaceId;
        if (effectiveSpaceId && !activeSpaceIds.has(effectiveSpaceId)) continue;
        if (spaceId && effectiveSpaceId !== spaceId) continue;
        matchedArticleId = session.articleId;
        route = `#/read/${encodeURIComponent(session.articleId)}?tab=chat&session=${encodeURIComponent(session.id)}`;
      } else if (session.lessonId) {
        const lesson = activeLessonMap.get(session.lessonId);
        if (!lesson) continue;
        if (session.spaceId && lesson.spaceId !== session.spaceId) continue;
        effectiveSpaceId = lesson.spaceId;
        if (spaceId && effectiveSpaceId !== spaceId) continue;
        matchedLessonId = lesson.id;
        route = `#/lessons/${encodeURIComponent(lesson.id)}?chat=${encodeURIComponent(session.id)}`;
      } else if (session.examPlanId) {
        const ep = activeExamPlanMap.get(session.examPlanId);
        if (!ep) continue;
        if (session.spaceId && ep.spaceIds.length > 0 && !ep.spaceIds.includes(session.spaceId)) continue;
        effectiveSpaceId = session.spaceId ?? ep.spaceIds.find((sid) => activeSpaceIds.has(sid));
        if (spaceId && effectiveSpaceId !== spaceId && !ep.spaceIds.includes(spaceId)) continue;
        matchedExamPlanId = ep.id;
        route = `#/exam/${encodeURIComponent(ep.id)}?chat=${encodeURIComponent(session.id)}`;
      } else if (session.spaceId) {
        if (!activeSpaceIds.has(session.spaceId)) continue;
        if (spaceId && session.spaceId !== spaceId) continue;
        effectiveSpaceId = session.spaceId;
        route = `#/spaces/${encodeURIComponent(session.spaceId)}?tab=chat&session=${encodeURIComponent(session.id)}`;
      } else {
        continue;
      }

      if (!route) continue;
      candidates.push({
        id: `chat:${msg.id}`,
        type: 'chat',
        title: session.title ? `对话：${session.title}` : (msg.role === 'user' ? '学习提问' : 'AI 伴读回复'),
        body: msg.content,
        spaceId: effectiveSpaceId,
        articleId: matchedArticleId,
        lessonId: matchedLessonId,
        examPlanId: matchedExamPlanId,
        route,
        updatedAt: msg.createdAt
      });
    }
  }

  if (typeSet.has('wrong_question') || typeSet.has('question')) {
    const allQuestions = await db.questionBank.toArray();
    const allQuestionMap = new Map<string, BankQuestion>(allQuestions.map((q) => [q.id, q]));
    const activeQuestions = allQuestions.filter(
      (q) => !q.deletedAt && activeSpaceIds.has(q.spaceId) && (!spaceId || q.spaceId === spaceId)
    );

    if (typeSet.has('question')) {
      for (const q of activeQuestions) {
        candidates.push({
          id: `question:${q.id}`,
          type: 'question',
          title: q.prompt.slice(0, 60),
          body: [q.prompt, ...(q.options ?? []), q.explanation ?? '', ...(q.tags ?? [])].filter(Boolean).join(' '),
          spaceId: q.spaceId,
          articleId: q.articleId,
          route: `#/spaces/${encodeURIComponent(q.spaceId)}?tab=exams&question=${encodeURIComponent(q.id)}`,
          updatedAt: q.updatedAt
        });
      }
    }

    if (typeSet.has('wrong_question')) {
      const wrongs = (await db.wrongQuestions.toArray()).filter(
        (w) => !w.deletedAt && activeSpaceIds.has(w.spaceId) && (!spaceId || w.spaceId === spaceId)
      );
      for (const wq of wrongs) {
        const liveQuestion = allQuestionMap.get(wq.questionId);
        if (wq.questionSnapshot) {
          if (wq.questionSnapshot.spaceId && wq.questionSnapshot.spaceId !== wq.spaceId) continue;
          if (liveQuestion && (liveQuestion.deletedAt !== undefined || liveQuestion.spaceId !== wq.spaceId)) continue;
        } else {
          if (!liveQuestion || liveQuestion.deletedAt !== undefined || liveQuestion.spaceId !== wq.spaceId) continue;
        }
        const q = wq.questionSnapshot ?? liveQuestion;
        const prompt = q?.prompt ?? `错题 #${wq.questionId}`;
        candidates.push({
          id: `wrong_question:${wq.id}`,
          type: 'wrong_question',
          title: prompt.slice(0, 60),
          body: [prompt, q?.explanation ?? '', wq.errorReason ?? '', wq.note ?? '', wq.correctAnswer ?? '']
            .filter(Boolean)
            .join(' '),
          spaceId: wq.spaceId,
          articleId: q?.articleId,
          route: `#/spaces/${encodeURIComponent(wq.spaceId)}?tab=wrongs&wrong=${encodeURIComponent(wq.id)}`,
          updatedAt: wq.updatedAt
        });
      }
    }
  }

  if (typeSet.has('task')) {
    const tasks = (await db.studyTasks.toArray()).filter(
      (t) => !t.deletedAt && activeSpaceIds.has(t.spaceId) && (!spaceId || t.spaceId === spaceId)
    );
    for (const task of tasks) {
      candidates.push({
        id: `task:${task.id}`,
        type: 'task',
        title: task.title,
        body: [task.description ?? '', task.dueDate ?? ''].filter(Boolean).join(' '),
        spaceId: task.spaceId,
        articleId: task.articleId,
        route: `#/spaces/${encodeURIComponent(task.spaceId)}?tab=plan`,
        updatedAt: task.updatedAt
      });
    }
  }

  if (typeSet.has('memory')) {
    const memories = (await db.memories.toArray()).filter(
      (m) =>
        !m.deletedAt &&
        m.status !== 'rejected' &&
        (!m.spaceId || activeSpaceIds.has(m.spaceId)) &&
        (!spaceId || m.spaceId === spaceId)
    );
    for (const mem of memories) {
      candidates.push({
        id: `memory:${mem.id}`,
        type: 'memory',
        title: mem.content.slice(0, 60),
        body: [mem.content, mem.evidence ?? '', ...(mem.tags ?? [])].filter(Boolean).join(' '),
        spaceId: mem.spaceId ?? undefined,
        route: mem.spaceId
          ? `#/footprints?tab=memory&space=${encodeURIComponent(mem.spaceId)}&memory=${encodeURIComponent(mem.id)}`
          : `#/footprints?tab=memory&memory=${encodeURIComponent(mem.id)}`,
        updatedAt: mem.updatedAt
      });
    }
  }

  return candidates;
}

export async function globalSearch(opts: GlobalSearchOptions): Promise<SearchResult> {
  const startedAt = Date.now();
  const query = opts.query.trim();
  const mode: SearchMode = opts.mode ?? 'all';
  const topK = Math.max(1, Math.min(200, Math.floor(opts.topK ?? 30)));
  const useSemantic = mode === 'semantic' || mode === 'all';

  if (!query) {
    return {
      query: '',
      mode,
      hits: [],
      total: 0,
      tookMs: 0,
      usedSemantic: false
    };
  }

  const typeSet = new Set<SearchHitType>(opts.types && opts.types.length > 0 ? opts.types : ALL_TYPES);
  const [candidates, remote] = await Promise.all([
    collectCandidates(typeSet, opts.spaceId),
    mode === 'semantic' ? [] : serviceSearch(query)
  ]);
  // Resolve FTS ids against visible candidates to retain scope, trash and routing rules.
  const ranked = new Map<string,{snippet:string;score:number}>();
  const types = new Map(Object.entries({ articles:'article', knowledgeNotes:'note', inquiries:'inquiry',
    lessons:'lesson', chatMessages:'chat' }));
  for (const hit of remote) {
    const asset = hit.tbl === 'lessonAssets' ? await db.lessonAssets.get(hit.id) : undefined;
    const id = asset && !asset.deletedAt ? 'lesson:'+asset.lessonId : types.get(hit.tbl)+':'+hit.id;
    if (!ranked.has(id)) ranked.set(id,{snippet:hit.snippet,score:10000-ranked.size});
  }

  const queryLower = query.toLowerCase();
  const terms = splitKeywordTerms(query);

  // Precompute TF-IDF vectors only when semantic scoring is enabled.
  const queryVec = useSemantic ? tokenizeWeighted(query) : new Map<string, number>();
  const docVectors: Array<Map<string, number>> = [];
  const docFreq = new Map<string, number>();

  if (useSemantic && queryVec.size > 0) {
    for (const c of candidates) {
      const vec = tokenizeWeighted(`${c.title} ${c.title} ${c.body}`);
      docVectors.push(vec);
      for (const term of vec.keys()) {
        docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      }
    }
  }

  const totalDocs = candidates.length + 1;
  const idf = (term: string): number => Math.log((totalDocs + 1) / ((docFreq.get(term) ?? 0) + 1)) + 1;

  let queryNormSq = 0;
  const queryWeighted = new Map<string, number>();
  if (useSemantic) {
    for (const [term, tf] of queryVec.entries()) {
      const w = (1 + Math.log(1 + tf)) * idf(term);
      queryWeighted.set(term, w);
      queryNormSq += w * w;
    }
  }
  const queryNorm = Math.sqrt(queryNormSq);

  const semanticCosine = (docVec: Map<string, number>): number => {
    if (queryNorm === 0 || docVec.size === 0) return 0;
    let dot = 0;
    let docNormSq = 0;
    for (const [term, tf] of docVec.entries()) {
      const dw = (1 + Math.log(1 + tf)) * idf(term);
      docNormSq += dw * dw;
      const qw = queryWeighted.get(term);
      if (qw !== undefined) dot += dw * qw;
    }
    if (dot === 0 || docNormSq === 0) return 0;
    return dot / (queryNorm * Math.sqrt(docNormSq));
  };

  const embedding = useSemantic
    ? await import('./local/semantic').then(m=>m.rank(query)).catch(()=>undefined) : undefined;
  const SEMANTIC_THRESHOLD = 0.14;
  const scoredHits: SearchHit[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const kwScore = mode !== 'semantic' ? scoreKeywordMatch(queryLower, terms, c.title, c.body) : 0;
    const semScore = embedding?.scores.get(c.id) ?? (useSemantic && docVectors[i] ? semanticCosine(docVectors[i]) : 0);

    let finalScore = 0;
    let matchMode: 'keyword' | 'semantic' = 'keyword';

    const remoteHit = ranked.get(c.id);
    if (remoteHit) {
      finalScore = remoteHit.score + (embedding?.scores.get(c.id) ?? 0) * 10;
    } else if (mode === 'keyword') {
      if (kwScore <= 0) continue;
      finalScore = kwScore;
      matchMode = 'keyword';
    } else if (mode === 'semantic') {
      if (semScore < SEMANTIC_THRESHOLD) continue;
      finalScore = semScore;
      matchMode = 'semantic';
    } else {
      if (kwScore > 0) {
        finalScore = kwScore + semScore * 0.8;
        matchMode = 'keyword';
      } else if (semScore >= SEMANTIC_THRESHOLD) {
        finalScore = semScore;
        matchMode = 'semantic';
      } else {
        continue;
      }
    }

    const snippetSource = embedding?.snippets.get(c.id) || c.body.trim() || c.title;
    scoredHits.push({
      id: c.id,
      type: c.type,
      title: c.title,
      snippet: remoteHit?.snippet || buildSnippet(snippetSource, query, terms),
      score: Math.round(finalScore * 1000) / 1000,
      matchMode,
      ...(c.spaceId ? { spaceId: c.spaceId } : {}),
      ...(c.articleId ? { articleId: c.articleId } : {}),
      ...(c.page !== undefined ? { page: c.page } : {}),
      route: c.route,
      ...(c.updatedAt !== undefined ? { updatedAt: c.updatedAt } : {})
    });
  }

  scoredHits.sort(
    (a, b) => b.score - a.score || (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id)
  );

  return {
    query,
    mode,
    hits: scoredHits.slice(0, topK),
    total: scoredHits.length,
    tookMs: Math.max(0, Date.now() - startedAt),
    ...(embedding && {semanticEngine:'embedding' as const}),
    usedSemantic: useSemantic
  };
}
