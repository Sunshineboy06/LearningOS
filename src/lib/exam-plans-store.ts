import { resolveTierProvider } from './model-tiers';
import { examplansChanged as changed } from './events';
import { EXAM_SHEET_TITLES } from './exam-plans';
import type { CreateExamPlanInput, UpdateExamPlanPatch, GenerateExamSheetOptions } from './exam-plans';
import type { ExamPlan, ExamScope, ExamSheet, ExamSheetKind } from './types';
import { normalizePlan, scopeLessons } from './exam-scope';
import { active, findActive, localDate } from './study-utils';
import { changeTrash } from './study-trash';
import { askLong, compose } from './study-ai';
import { getSpaceWeakPoints } from './knowledge';
import { createArticle, updateArticleMeta } from './articles';
import {
  buildLocalOutline,
  buildOutlinePrompt,
  cleanOutlineOutput,
  OUTLINE_MATERIAL_SOURCE,
  OUTLINE_REPAIR_PROMPT,
  repairOutlineText,
  type OutlineMaterialInput
} from './exam-outline';
import type { ArticleSummary, Block, NoteSource } from './types';
import { db } from './db';
import { recordTimelineEvent } from './timeline';

/** Upcoming first (by date), past plans last. */
export async function listExamPlans(): Promise<ExamPlan[]> {
  const today = localDate();
  return (await db.examPlans.toArray()).filter(active).sort((a, b) => {
    const diff = Number(a.date < today) - Number(b.date < today);
    return diff || (a.date < today ? -1 : 1) * (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? ''));
  });
}

export async function getExamPlan(id: string): Promise<ExamPlan | undefined> {
  return findActive(db.examPlans, id);
}

export async function createExamPlan(input: CreateExamPlanInput): Promise<ExamPlan> {
  const now = Date.now();
  const plan = await normalizePlan({
    id: crypto.randomUUID(),
    ...input,
    kind: input.kind ?? 'final',
    scopeText: input.scopeText ?? '',
    spaceIds: [...input.spaceIds],
    lessonIds: [...(input.lessonIds ?? [])],
    knowledgePointIds: [...(input.knowledgePointIds ?? [])],
    referenceArticleIds: [...(input.referenceArticleIds ?? [])],
    stage: 'outline',
    createdAt: now,
    updatedAt: now
  });
  await db.examPlans.add(plan);
  await recordTimelineEvent({ type: 'exam_plan_created', entityId: plan.id, title: plan.title, spaceId: plan.spaceIds[0] });
  changed.emit();
  return plan;
}

export async function updateExamPlan(id: string, patch: UpdateExamPlanPatch): Promise<ExamPlan | undefined> {
  const changes = { ...patch, updatedAt: Date.now() };
  for (const key of ['spaceIds','lessonIds','knowledgePointIds','referenceArticleIds'] as const) {
    if (changes[key]) changes[key] = [...changes[key]];
  }
  const next = await db.transaction('rw', [db.examPlans, db.lessons, db.knowledgePoints, db.articleSummaries], async () => {
    const prior = await getExamPlan(id);
    if (!prior) return;
    const updated = await normalizePlan({ ...prior, ...changes, id });
    await db.examPlans.put(updated);
    return updated;
  });
  if (next) changed.emit();
  return next;
}

export async function deleteExamPlan(id: string): Promise<void> {
  await changeTrash('exam_plan', id, 'hide');
}

/** Everything this semester left behind inside the plan's scope. */
export async function collectExamScope(planId: string): Promise<ExamScope> {
  const plan = await getExamPlan(planId);
  if (!plan) throw new Error('找不到这场考试');
  const courses = new Set(plan.spaceIds);
  const lessons = await scopeLessons(plan);
  const ids = new Set(lessons.map(l => l.id));
  const articleIds = new Set([...plan.referenceArticleIds, ...lessons.flatMap(l => l.articleIds)]);
  const [marks, inquiries, wrongQuestions, points, notes, referencedMaterials, courseMaterials] = await Promise.all([
    db.lessonMarks.where('lessonId').anyOf([...ids]).and(active).toArray(),
    db.inquiries.filter(q => q.kind !== 'general' && active(q) && (!q.spaceId || courses.has(q.spaceId)) &&
      (ids.has(q.lessonId ?? '') || (q.examPlanId === planId && !q.lessonId))).toArray(),
    db.wrongQuestions.where('spaceId').anyOf([...courses]).and(w => active(w) && w.status !== 'mastered').toArray(),
    Promise.all([...courses].map(id => getSpaceWeakPoints(id, Number.MAX_SAFE_INTEGER))),
    db.knowledgeNotes.filter(n => active(n) && n.layer !== 'raw' && courses.has(n.spaceId ?? '') &&
      (!n.lessonId || ids.has(n.lessonId))).toArray(),
    db.articleSummaries.bulkGet([...articleIds]),
    courses.size
      ? db.articleSummaries.where('spaceId').anyOf([...courses]).and(active).toArray()
      : Promise.resolve([])
  ]);
  // A course's uploaded materials are its reading corpus; plans only point at courses and lessons,
  // so include all active course materials even when no lesson/reference id was chosen.
  const materialMap = new Map<string, ArticleSummary>();
  for (const material of [...referencedMaterials, ...courseMaterials]) {
    if (!material || material.deletedAt !== undefined) continue;
    if (material.source === OUTLINE_MATERIAL_SOURCE) continue;
    if (material.spaceId && !courses.has(material.spaceId)) continue;
    materialMap.set(material.id, material);
  }
  return {
    planId,
    lessons,
    marks,
    inquiries,
    wrongQuestions,
    weakPoints: points.flat(),
    notes,
    materials: [...materialMap.values()]
  };
}

const OUTLINE_MATERIALS_KEY = 'exam-outline-materials-v1';
const OUTLINE_STYLE_KEY = 'exam-outline-style-v2';

async function getOutlineStyleReference(): Promise<string | undefined> {
  try {
    const row = await db.metadata.get(OUTLINE_STYLE_KEY);
    return row?.value?.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function saveOutlineStyleReference(markdown: string): Promise<void> {
  await db.metadata.put({ key: OUTLINE_STYLE_KEY, value: markdown.slice(0, 12000) });
}

async function readOutlineMaterialMap(): Promise<Record<string, string>> {
  try {
    const row = await db.metadata.get(OUTLINE_MATERIALS_KEY);
    if (!row?.value) return {};
    const parsed: unknown = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, value]) => typeof value === 'string')
    ) as Record<string, string>;
  } catch {
    return {};
  }
}

async function writeOutlineMaterialId(planId: string, articleId: string): Promise<void> {
  await db.transaction('rw', db.metadata, async () => {
    const map = await readOutlineMaterialMap();
    map[planId] = articleId;
    await db.metadata.put({ key: OUTLINE_MATERIALS_KEY, value: JSON.stringify(map) });
  });
}

/** The auto-saved course material for a plan's outline, when it still exists. */
export async function getExamOutlineMaterial(planId: string): Promise<ArticleSummary | undefined> {
  const map = await readOutlineMaterialMap();
  const articleId = map[planId];
  if (!articleId) return undefined;
  const row = await db.articleSummaries.get(articleId);
  return row && row.deletedAt === undefined ? row : undefined;
}

async function loadOutlineMaterials(scope: ExamScope): Promise<OutlineMaterialInput[]> {
  const rows: OutlineMaterialInput[] = [];
  for (const summary of scope.materials) {
    const article = await db.articles.get(summary.id);
    let blocks: Block[] = article?.blocks ?? [];
    if (!blocks.length) {
      const pages = await db.materialPages.where('articleId').equals(summary.id).toArray();
      blocks = pages
        .sort((a, b) => a.page - b.page)
        .slice(0, 12)
        .flatMap((page) =>
          page.blocks?.length
            ? page.blocks
            : page.text.split(/\r?\n/).map((text) => ({ type: 'p' as const, text }))
        )
        .filter((block) => block.text.trim());
    }
    rows.push({ id: summary.id, title: summary.title, blocks });
  }
  return rows;
}

function materialTextForAi(blocks: Block[]): string {
  return blocks
    .map((block) => {
      const prefix =
        block.type === 'h1' ? '# '
          : block.type === 'h2' ? '## '
            : block.type === 'h3' ? '### '
              : block.type === 'li' ? '- '
                : block.type === 'quote' ? '> '
                  : '';
      return `${prefix}${block.text.trim()}`;
    })
    .filter((line) => line.trim())
    .join('\n');
}

/**
 * Structured source digest (old-style headings + full Markdown/LaTeX notes first), never the
 * local fallback output template, so the first model output can freely choose a rich layout.
 */
function outlineAiInput(
  plan: ExamPlan,
  courseNames: string[],
  scope: ExamScope,
  materials: OutlineMaterialInput[]
): string {
  const parts = [
    `# ${plan.title} · 考点梳理资料`,
    [
      `考试范围：${plan.scopeText.trim() || '整门课'}`,
      `目标：${plan.goal?.trim() || '未填写'}`,
      `关联课程：${courseNames.join('、') || (plan.spaceIds.length ? '已关联课程' : '未关联课程')}`,
      `资料清单：${scope.materials.length ? scope.materials.map((m) => `《${m.title}》`).join('、') : '暂无已导入资料'}`
    ].join('\n')
  ];

  const recordLines: string[] = [];
  if (scope.weakPoints.length) {
    recordLines.push(`- 薄弱知识点：${scope.weakPoints.slice(0, 5).map((point) => point.name).join('、')}`);
  }
  const openMarks = scope.marks.filter((mark) => !mark.resolved);
  if (openMarks.length) {
    recordLines.push(`- 课堂标记：${openMarks.slice(0, 4).map((mark) => mark.text).join('；')}`);
  }
  const openInquiries = scope.inquiries.filter((inquiry) => inquiry.status === 'open');
  if (openInquiries.length) {
    recordLines.push(`- 待验证问题：${openInquiries.slice(0, 4).map((inquiry) => inquiry.text).join('；')}`);
  }
  if (scope.wrongQuestions.length) recordLines.push(`- 未掌握错题：${scope.wrongQuestions.length} 道`);
  if (recordLines.length) parts.push(`## 已有学习记录\n${recordLines.join('\n')}`);

  let remaining = 18000;
  const add = (heading: string, raw: string | undefined, maxChars = 2400) => {
    const text = raw?.trim();
    if (!text || remaining <= 0) return;
    const piece = text.slice(0, Math.min(maxChars, remaining));
    remaining -= piece.length;
    parts.push(`${heading}\n${piece}`);
  };
  const seen = new Set<string>();
  for (const lesson of scope.lessons) {
    const notes = lesson.notesMarkdown?.trim();
    const marks = scope.marks.filter((mark) => mark.lessonId === lesson.id && !mark.resolved);
    const inquiries = scope.inquiries.filter((inquiry) => inquiry.lessonId === lesson.id && inquiry.status === 'open');
    const extra = [
      notes || '',
      marks.length ? `课堂标记：${marks.slice(0, 4).map((mark) => mark.text).join('；')}` : '',
      inquiries.length ? `待验证问题：${inquiries.slice(0, 4).map((inquiry) => inquiry.text).join('；')}` : ''
    ].filter(Boolean).join('\n\n');
    if (!extra || seen.has(extra)) continue;
    seen.add(extra);
    add(`## 课堂笔记 · ${lesson.title}`, extra);
  }
  for (const note of scope.notes) {
    const text = note.markdown?.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    add(`## 知识笔记 · ${note.title}`, text);
  }
  for (const material of materials) {
    add(`## 资料原文 · ${material.title}`, materialTextForAi(material.blocks));
  }
  return parts.join('\n\n');
}

async function syncOutlineMaterial(plan: ExamPlan, markdown: string): Promise<string | undefined> {
  const spaceId = plan.spaceIds[0];
  if (!spaceId) return undefined;
  const title = `${plan.title} · 考点梳理`;
  const map = await readOutlineMaterialMap();
  let existing: ArticleSummary | undefined;
  if (map[plan.id]) {
    const row = await db.articleSummaries.get(map[plan.id]);
    if (row && row.deletedAt === undefined) existing = row;
  }
  const { markdownToBlocks } = await import('./markdown');
  const blocks = markdownToBlocks(markdown)
    .map((block) => ({ type: block.type, text: block.text.trim() }))
    .filter((block) => block.text.length > 0);
  if (existing) {
    await updateArticleMeta(existing.id, {
      title,
      spaceId,
      sourceType: 'notes',
      blocks,
      rawMarkdown: markdown
    });
    return existing.id;
  }
  const created = await createArticle({
    title,
    kind: 'markdown',
    source: OUTLINE_MATERIAL_SOURCE,
    spaceId,
    sourceType: 'notes',
    studyStatus: 'not_started',
    blocks,
    rawMarkdown: markdown
  });
  await writeOutlineMaterialId(plan.id, created.id);
  return created.id;
}

export async function generateExamSheet(
  planId: string,
  kind: ExamSheetKind,
  opts: GenerateExamSheetOptions = {}
): Promise<ExamSheet> {
  opts.signal?.throwIfAborted();
  const plan = await getExamPlan(planId);
  if (!plan) throw new Error('找不到这场考试');
  const scope = await collectExamScope(planId);
  const title = EXAM_SHEET_TITLES[kind];
  let origin: ExamSheet['origin'] = opts.useAi !== false && resolveTierProvider('strong') ? 'ai' : 'local';

  if (kind === 'outline') {
    const spaces = plan.spaceIds.length ? await db.spaces.bulkGet(plan.spaceIds) : [];
    const courseNames = spaces.map((space) => space?.name ?? '').filter(Boolean);
    const outlineMaterials = await loadOutlineMaterials(scope);
    const local = buildLocalOutline(plan, scope, courseNames, outlineMaterials);
    const previousOutline = (await listExamSheets(planId))
      .filter((sheet) => sheet.kind === 'outline')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    let markdown = local.markdown;
    if (origin === 'ai') {
      const styleReference = previousOutline ? undefined : await getOutlineStyleReference();
      const prompt = buildOutlinePrompt(
        previousOutline ? { previous: previousOutline.markdown } : { styleReference }
      );
      const input = outlineAiInput(plan, courseNames, scope, outlineMaterials);
      const result = await askLong('strong', 'exam_prep', prompt, input, {
        signal: opts.signal,
        onDelta: opts.onDelta,
        spaceId: plan.spaceIds[0]
      });
      const cleaned = cleanOutlineOutput(result.text);
      if (!cleaned) throw new Error('模型未返回考点梳理内容，请重试');
      let review = repairOutlineText(cleaned);
      markdown = review.text;
      // 复核：检测到任何乱码迹象时，让模型只修复乱码后再检查一次；仍不可修复则退回本地梳理。
      if (review.needsReview) {
        let repaired = '';
        try {
          const fix = await askLong('strong', 'exam_prep', OUTLINE_REPAIR_PROMPT, markdown, {
            signal: opts.signal,
            spaceId: plan.spaceIds[0]
          });
          repaired = cleanOutlineOutput(fix.text);
        } catch (error) {
          if (opts.signal?.aborted) throw error;
        }
        if (repaired) {
          const after = repairOutlineText(repaired);
          review = after;
          markdown = after.text;
        }
        if (review.needsReview) {
          const localCheck = repairOutlineText(local.markdown);
          markdown = localCheck.text;
          origin = 'local';
        }
      }
    } else {
      const localCheck = repairOutlineText(local.markdown);
      markdown = localCheck.text;
      opts.onDelta?.(markdown, markdown);
    }
    await syncOutlineMaterial(plan, markdown);
    if (origin === 'ai') await saveOutlineStyleReference(markdown).catch(() => {});
    const sheet: ExamSheet = {
      id: crypto.randomUUID(),
      planId,
      kind,
      title,
      markdown,
      sources: local.sources,
      origin,
      createdAt: Math.max(Date.now(), (previousOutline?.createdAt ?? 0) + 1)
    };
    await db.examSheets.add(sheet);
    changed.emit();
    return sheet;
  }

  const sources: NoteSource[] = [];
  const morning = kind === 'morning';
  const night = kind === 'night_before';
  const full = kind === 'review_pdf';
  const lines = ['# ' + plan.title + ' · ' + title];
  function add(text: string, source?: NoteSource) {
    if (!text.trim()) return;
    if (morning && (lines.length >= 11 || lines.join('\n').length + text.length > 600)) return;
    lines.push(text);
    if (source) sources.push(source);
  }
  const highlights = (md: string) => md.split('\n').filter(s => /定义|易错|公式|定理|\$|\\\[/.test(s)).slice(0, 3).join('\n');
  if (!morning && plan.scopeText) add('范围 · ' + plan.scopeText);
  if (plan.goal && !morning) add('目标 · ' + plan.goal);
  const prefix = night ? '- [ ] ' : '- ';
  for (const l of scope.lessons) {
    const body = l.notesMarkdown ?? '';
    const focus = morning ? highlights(body) : full ? body : night ? '' : body.slice(0, 400);
    if (!morning || focus) add((morning ? '' : '## ' + l.title + '\n') + focus, { type: 'lesson', id: l.id, label: l.title });
    for (const m of scope.marks.filter(m => m.lessonId === l.id && !m.resolved)) {
      if (!morning || m.kind === 'confused') add(prefix + m.text);
    }
    if (!morning) for (const q of scope.inquiries.filter(q => q.lessonId === l.id && (!night || q.status === 'open'))) {
      add(prefix + q.text, { type: 'inquiry', id: q.id, label: q.text.slice(0, 50) });
    }
  }
  if (!morning) for (const q of scope.inquiries.filter(q => !scope.lessons.some(l => l.id === q.lessonId) && (!night || q.status === 'open'))) {
    add(prefix + q.text, { type: 'inquiry', id: q.id, label: q.text.slice(0, 50) });
  }
  for (const w of scope.wrongQuestions) {
    const question = w.questionSnapshot ?? await db.questionBank.get(w.questionId);
    const label = question?.prompt ?? '错题';
    const detail = morning ? w.errorReason || w.note : [
      question && ({ choice: '选择', true_false: '判断', fill_blank: '填空', short_answer: '简答' })[question.type],
      label, w.errorReason, w.note, full && (question?.explanation || w.correctAnswer)
    ].filter(Boolean).join(' · ');
    if (detail) add(prefix + '易错 · ' + detail, { type: 'wrong_question', id: w.id, label });
  }
  for (const p of scope.weakPoints) add(prefix + '薄弱点 · ' + p.name + (full ? ' ' + p.description : ''));
  if (!night) for (const n of scope.notes) {
    if (scope.lessons.some(l => l.notesMarkdown === n.markdown)) continue;
    const body = morning ? highlights(n.markdown) : '### ' + n.title + '\n' + (full ? n.markdown : n.markdown.slice(0, 220));
    add(body, { type: 'note', id: n.id, label: n.title });
  }
  if (!morning && !night) for (const a of scope.materials) {
    const text = (await db.articles.get(a.id))?.blocks.slice(0, 5).map(b => b.text).join('\n') ?? '';
    add('### ' + a.title + '\n' + text.slice(0, 1000), { type: 'article', id: a.id, label: a.title });
  }
  const prompt = { night_before: '按课堂顺序列出未掌握错题、未解提问和薄弱点的复习清单',
    morning: '只列出公式、定义和易错点，不超过 500 字、10 行', review_pdf: '按章节整理完整讲义，保留已确认课堂笔记和推导' };
  const local = lines.join(morning ? '\n' : '\n\n');
  const markdown = await compose('strong', 'exam_prep', prompt[kind] + '，输出中文 Markdown 和 LaTeX。', local,
    { ...opts, spaceId: plan.spaceIds[0] });
  const sheet: ExamSheet = { id: crypto.randomUUID(), planId, kind, title, markdown, sources, origin, createdAt: Date.now() };
  await db.examSheets.add(sheet);
  changed.emit();
  return sheet;
}

export async function listExamSheets(planId: string): Promise<ExamSheet[]> {
  if (!await getExamPlan(planId)) return [];
  return db.examSheets.where('planId').equals(planId).and(active).reverse().sortBy('createdAt');
}

export async function deleteExamSheet(id: string): Promise<void> {
  await db.examSheets.delete(id);
  changed.emit();
}
