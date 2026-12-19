import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';

vi.mock('./beta-env', () => ({ isBetaBuild: () => true }));

async function load() {
  vi.resetModules();
  const [
    { db },
    demo,
    spaces,
    articles,
    lessons,
    exams,
    planner,
    knowledge,
    notes,
    memory,
    inquiries,
    examPlans,
    examPractice,
    flashcards
  ] = await Promise.all([
    import('./db'),
    import('./beta-demo'),
    import('./spaces'),
    import('./articles'),
    import('./lessons'),
    import('./exams'),
    import('./planner'),
    import('./knowledge'),
    import('./notes'),
    import('./memory'),
    import('./inquiries'),
    import('./exam-plans'),
    import('./exam-practice'),
    import('./flashcards')
  ]);
  return { db, demo, spaces, articles, lessons, exams, planner, knowledge, notes, memory, inquiries, examPlans, examPractice, flashcards };
}

let core: Awaited<ReturnType<typeof load>>;

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('lo.onboarding', JSON.stringify({ done: true, path: 'course', at: Date.now() }));
  core = await load();
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const name = new URL(input).pathname.split('/').pop();
    if (!name?.endsWith('.pdf')) return new Response(null, { status: 404 });
    const bytes = await readFile('src/lib/beta-demo-pdf/' + name);
    return new Response(Uint8Array.from(bytes));
  }));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await core.db.delete();
  localStorage.clear();
});

describe('Beta demo dataset', () => {
  it('adds originals to existing course demos without replacing reading state or English text', async () => {
    await core.demo.seedBetaDemoData();
    const id = 'demo-article-analysis-exercise';
    await core.db.articleSummaries.update(id, { progress: 0.61, lastPage: 2 });
    expect(await core.demo.ensureBetaDemoData()).toBe(false);
    expect(await core.db.materialBlobs.count()).toBe(10);
    expect(await core.articles.getArticle(id)).toMatchObject({
      kind: 'pdf', hasBlob: true, progress: 0.61, lastPage: 2
    });
    expect(await core.articles.getArticleBlob(id)).toMatchObject({ mimeType: 'application/pdf' });
    expect(await core.articles.getArticleBlob('demo-article-english-reading')).toBeUndefined();
    vi.mocked(fetch).mockClear();
    await core.demo.ensureBetaDemoData();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('seeds courses, materials, lessons, assessments and footprints once', async () => {
    expect(await core.demo.ensureBetaDemoData()).toBe(true);
    expect(await core.db.metadata.get(core.demo.BETA_DEMO_MARKER)).toMatchObject({ value: '1' });
    expect(await core.demo.ensureBetaDemoData()).toBe(false);

    const spaces = await core.spaces.listSpaces();
    expect(spaces).toHaveLength(3);
    expect(spaces.map((s) => s.name)).toEqual(
      expect.arrayContaining(['数学分析（模拟）', '线性代数（模拟）', '概率论与数理统计（模拟）'])
    );
    expect(spaces[0].isFavorite).toBe(true);
    const analysis = spaces.find((s) => s.id === 'demo-space-analysis')!;
    const materials = await core.articles.listArticles({ spaceId: analysis.id });
    expect(materials.length).toBeGreaterThanOrEqual(4);
    expect(materials.filter((a) => a.pageCount && a.pageCount > 1).length).toBeGreaterThanOrEqual(4);

    const lessons = await core.lessons.listLessons(analysis.id);
    expect(lessons).toHaveLength(4);
    expect(lessons.some((l) => l.status === 'live')).toBe(true);
    expect(lessons.some((l) => l.status === 'pending' && !l.notesMarkdown && l.draftMarkdown)).toBe(true);
    expect(lessons.some((l) => l.status === 'organized' && l.notesMarkdown)).toBe(true);
    expect((await core.lessons.listLessonMarks({ spaceId: analysis.id })).length).toBeGreaterThanOrEqual(4);
    const lessonAssets = await core.lessons.listLessonAssets('demo-lesson-analysis-1');
    expect(lessonAssets.some((a) => a.kind === 'transcript' && a.text)).toBe(true);

    expect((await core.knowledge.listKnowledgePoints(analysis.id)).length).toBe(6);
    expect((await core.exams.listQuestions(analysis.id)).length).toBe(6);
    expect((await core.exams.listWrongQuestions(analysis.id)).length).toBe(2);
    expect((await core.planner.listStudyTasks(analysis.id)).some((t) => t.status === 'doing')).toBe(true);
    expect((await core.notes.listNotes({ spaceId: analysis.id })).length).toBe(2);
    expect((await core.memory.listMemories(analysis.id)).length).toBe(2);
    expect((await core.inquiries.listInquiries({ spaceId: analysis.id })).length).toBe(3);
    expect((await core.flashcards.listFlashcards({ spaceId: analysis.id })).length).toBe(3);

    const plans = await core.examPlans.listExamPlans();
    expect(plans).toHaveLength(3);
    expect((await core.examPlans.listExamSheets('demo-plan-analysis-midterm')).length).toBeGreaterThanOrEqual(1);
    const scope = await core.examPlans.collectExamScope('demo-plan-analysis-midterm');
    expect(scope.lessons).toHaveLength(4);
    expect(scope.materials.length).toBeGreaterThanOrEqual(4);

    const overview = await core.examPractice.getExamPracticeOverview('demo-plan-analysis-midterm');
    expect(overview.questionCount).toBe(6);
    expect(overview.latestDiagnostic?.accuracy).toBeCloseTo(0.6);
    expect(overview.latestMock?.score).toBe(18);
    expect(await core.exams.getDiagnosticSession('demo-diagnostic-analysis-1')).toBeTruthy();
    expect((await core.exams.listExams(analysis.id)).some((e) => e.status === 'submitted')).toBe(true);
  });

  it('keeps existing user data when adding the demo courses', async () => {
    const now = Date.now();
    await core.db.spaces.put({
      id: 'user-space-1',
      name: '我的真实课程',
      category: 'general',
      description: '已有数据',
      targetScore: null,
      examDate: null,
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    expect(await core.demo.ensureBetaDemoData()).toBe(true);
    const spaces = await core.spaces.listSpaces();
    expect(spaces).toHaveLength(4);
    expect(spaces.some((s) => s.id === 'user-space-1')).toBe(true);
    expect(spaces.some((s) => s.id === 'demo-space-analysis')).toBe(true);
  });
});
