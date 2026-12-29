import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

function routeFetchWithLocalDict(aiResponses: Array<() => Response | Promise<Response>>): ReturnType<typeof vi.fn<typeof fetch>> {
  let idx = 0;
  return vi.fn<typeof fetch>(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/dict/')) {
      const rel = url.slice(url.indexOf('/dict/') + 1);
      try {
        const text = await readFile(`public/${rel}`, 'utf8');
        return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const next = aiResponses[idx++];
    if (!next) throw new Error(`Unexpected AI fetch #${idx} for ${url}`);
    return next();
  });
}

async function clearAll() {
  await Promise.all([
    db.englishCoachSessions.clear(),
    db.englishCoachMaterials.clear(),
    db.englishCoachTasks.clear(),
    db.englishCoachDrafts.clear(),
    db.englishCoachMessages.clear(),
    db.writingAttempts.clear(),
    db.expressions.clear(),
    db.skillEvidence.clear(),
    db.words.clear(),
    db.wordTombstones.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.readingRecords.clear()
  ]);
  localStorage.clear();
}

function setupTestAi() {
  lib.saveAiProvider({
    label: 'Test AI',
    baseUrl: 'https://ai.example.test/v1',
    apiKey: 'sk-test',
    model: 'deepseek-chat'
  });
}

function jsonAiResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

beforeEach(async () => {
  await clearAll();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('English Coach workflows C05/C06 & J01–J04', () => {
  it('C05 & C06: isolates drafts per material, preserves cursor/scroll, recovers original material A, and surfaces ambiguous legacy drafts without silent overwrite', async () => {
    const session = await lib.createEnglishCoachSession({
      mode: 'translation',
      material: { title: 'Material A', text: 'Translate paragraph A.' }
    });
    const sid = session.session.id;
    const taskAId = session.activeTask!.id;
    const matAId = session.material!.id;

    await lib.saveEnglishCoachDraft(sid, 'translation', {
      content: '材料A的译稿内容',
      cursor: 5,
      scrollTop: 88
    });

    // Switch to listening with Material B
    const matB = await lib.createEnglishCoachMaterial(sid, { title: 'Material B', text: 'Listen to B.' });
    await lib.switchEnglishCoachMode(sid, 'listening', { materialId: matB.id });

    // Say "回到刚才" (offline resume path) -> must restore task A with Material A AND Draft A AND cursor/scrollTop!
    const resumed = await lib.sendEnglishCoachMessage(sid, '回到刚才');
    expect(resumed.detail.activeTask?.id).toBe(taskAId);
    expect(resumed.detail.material?.id).toBe(matAId);
    expect(resumed.detail.draft).toMatchObject({
      materialId: matAId,
      content: '材料A的译稿内容',
      cursor: 5,
      scrollTop: 88
    });

    // Now switch to translation explicitly using Material B -> Material A's draft stays isolated!
    const transB = await lib.switchEnglishCoachMode(sid, 'translation', { materialId: matB.id });
    expect(transB.material?.id).toBe(matB.id);
    expect(transB.draft).toBeNull();
    await lib.saveEnglishCoachDraft(sid, 'translation', { content: '材料B的译稿内容', cursor: 2, scrollTop: 10 });

    // Verify persistence across session reload & backup export/import
    const backup = await lib.exportBackupJson();
    await clearAll();
    await lib.importBackupJson(backup.json, { mode: 'replace', skipPreRestoreSnapshot: true });

    const afterReload = await lib.getEnglishCoachSession(sid);
    expect(afterReload?.material?.id).toBe(matB.id);
    expect(afterReload?.draft?.content).toBe('材料B的译稿内容');

    const backToA = await lib.resumeEnglishCoachTask(sid, taskAId);
    expect(backToA.material?.id).toBe(matAId);
    expect(backToA.draft).toMatchObject({ content: '材料A的译稿内容', cursor: 5, scrollTop: 88 });

    // C06 legacy backup compatibility: legacy single-key draft without materialId in multi-material session
    await db.englishCoachDrafts.put({
      id: `${sid}:translation`,
      sessionId: sid,
      mode: 'translation',
      content: '旧版未知归属的遗留译稿',
      updatedAt: 1000
    });
    const withLegacy = await lib.getEnglishCoachSession(sid);
    expect(withLegacy?.draft?.content).toBe('材料A的译稿内容');
    expect(withLegacy?.unassignedDrafts).toHaveLength(1);
    expect(withLegacy?.unassignedDrafts?.[0].legacy).toBe(true);

    // Explicit claim moves legacy draft to target material safely
    await lib.assignEnglishCoachLegacyDraft(sid, `${sid}:translation`, matB.id);
    const claimed = await lib.getEnglishCoachDraft(sid, 'translation', { materialId: matB.id });
    expect(claimed?.content).toBe('旧版未知归属的遗留译稿');
    expect((await lib.getEnglishCoachSession(sid))?.unassignedDrafts).toBeUndefined();
  });

  it('J01: reading selection -> context lookup -> reject save does NOT write -> confirm save writes -> expression practice & evidence', async () => {
    setupTestAi();
    const fetchMock = routeFetchWithLocalDict([
      // 1a. Lookup + rejected save
      () => jsonAiResponse(JSON.stringify({
        toolCalls: [
          { tool: 'lookup_word_context', args: { word: 'address', sentence: 'We must address this urgent issue.' } },
          { tool: 'manage_expressions', args: { operation: 'save', text: 'address this issue', meaning: '处理这个问题' } }
        ]
      })),
      // 1b. Final grounded reply after readonly lookup
      () => jsonAiResponse('在 “We must address this urgent issue.” 中，address 作动词表示「处理，应对」，已按要求暂不保存进表达库。'),
      // 2. Propose saving expression
      () => jsonAiResponse(JSON.stringify({
        reply: '已为你准备好收藏预览，确认后即可加入表达库。',
        toolCalls: [
          { tool: 'manage_expressions', args: { operation: 'propose_save', text: 'address an urgent issue', meaning: '应对紧急问题', example: 'We must address an urgent issue.' } }
        ]
      })),
      // 3. Practice with personal expressions
      () => jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'manage_expressions', args: { operation: 'practice' } }]
      })),
      // 4a. Check expression usage (readonly)
      () => jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'manage_expressions', args: { operation: 'check_usage', userSentence: 'The city council needs to address an urgent issue on transit.' } }]
      })),
      // 4b. Final feedback reply
      () => jsonAiResponse('很地道！你准确运用了收藏表达 “address an urgent issue”。')
    ]);
    vi.stubGlobal('fetch', fetchMock);

    const session = await lib.createEnglishCoachSession({
      mode: 'expressions',
      material: { title: 'Urban Policy', text: 'We must address this urgent issue immediately.' }
    });

    const rejectRes = await lib.sendEnglishCoachMessage(
      session.session.id,
      '结合语境解释一下 address，先别保存进表达库'
    );
    expect(rejectRes.reply).toContain('处理，应对');
    expect(rejectRes.reply).toContain('暂不保存');
    expect(rejectRes.toolCalls?.find((t) => t.tool === 'manage_expressions')?.ok).toBe(false);
    expect(await lib.listExpressions()).toHaveLength(0);

    const proposeRes = await lib.sendEnglishCoachMessage(session.session.id, '帮我收藏 address an urgent issue');
    expect(proposeRes.pendingAction?.kind).toBe('save_expression');
    // Still not saved until confirmed!
    expect(await lib.listExpressions()).toHaveLength(0);

    const rejectedConfirm = await lib.confirmEnglishCoachAction(session.session.id, proposeRes.pendingAction!.id, false);
    expect(rejectedConfirm.applied).toBe(false);
    expect(await lib.listExpressions()).toHaveLength(0);

    // Save confirmed expression and practice with it
    await lib.saveExpression({ text: 'address an urgent issue', meaning: '应对紧急问题', source: 'reading' });
    const practiceRes = await lib.sendEnglishCoachMessage(session.session.id, '用我收藏的表达出题练一下');
    expect(practiceRes.card?.kind).toBe('expression_practice');

    const checkRes = await lib.sendEnglishCoachMessage(
      session.session.id,
      '我造句：The city council needs to address an urgent issue on transit.'
    );
    expect(checkRes.reply).toContain('address an urgent issue');
    const skills = await lib.getWordSkills('address an urgent issue');
    expect(skills.write.evidence).toBeGreaterThanOrEqual(1);
  });

  it('J02: long passage last 2 blocks -> replay last sentence -> CET-6 quiz one-by-one -> hint without spoiler -> grade with valid evidence blockIndex', async () => {
    setupTestAi();
    const blocks = [
      { type: 'p' as const, text: 'Paragraph 1: Early context.' },
      { type: 'p' as const, text: 'Paragraph 2: Background details.' },
      { type: 'p' as const, text: 'Paragraph 3: Researchers initially expected rapid adoption across campuses.' },
      { type: 'p' as const, text: 'Paragraph 4: However, maintenance costs slowed down deployment. Students still praised the speed.' }
    ];
    const session = await lib.createEnglishCoachSession({
      mode: 'listening',
      material: { title: 'Campus Tech', blocks }
    });

    const quizAiPayload = JSON.stringify({
      questions: [
        {
          kind: 'choice',
          stem: 'What slowed down the campus deployment?',
          options: ['A. Student complaints', 'B. Maintenance costs', 'C. Network speed', 'D. Lack of laptops'],
          answer: 'B',
          hint: '关注第 4 段的转折词 However 之后的原因。',
          explanation: '第 4 段明确指出维护成本（maintenance costs）放缓了部署进度。',
          evidence: { blockIndex: 3, quote: 'However, maintenance costs slowed down deployment.' }
        },
        {
          kind: 'choice',
          stem: 'How did students feel about the speed?',
          options: ['A. Dissatisfied', 'B. Indifferent', 'C. Impressed', 'D. Confused'],
          answer: 'C',
          hint: '留意末段最后一句对学生态度的描述。',
          explanation: '末句提到 Students still praised the speed。',
          evidence: { blockIndex: 3, quote: 'Students still praised the speed.' }
        }
      ]
    });

    const fetchMock = vi.fn<typeof fetch>()
      // 1. Replay last sentence
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        reply: '正在为你重播第 4 段的最后一句。',
        toolCalls: [{ tool: 'control_playback', args: { action: 'replay', startBlock: 3, endBlock: 3, sentenceIndex: 1 } }]
      })))
      // 2. Create CET-6 one-by-one quiz for last 2 blocks
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet6', count: 2, delivery: 'one_by_one', startBlock: 2, endBlock: 3 } }]
      })))
      .mockResolvedValueOnce(jsonAiResponse(quizAiPayload));
    vi.stubGlobal('fetch', fetchMock);

    const replayRes = await lib.sendEnglishCoachMessage(session.session.id, '最后一句没听清，重播这一句');
    expect(replayRes.effect).toBe('read');
    expect(replayRes.playbackCommand).toMatchObject({ action: 'replay', startBlock: 3, endBlock: 3, sentenceIndex: 1 });

    const quizRes = await lib.sendEnglishCoachMessage(session.session.id, '用最后两段出两道六级题，一次一题');
    expect(quizRes.card?.kind).toBe('quiz');
    if (quizRes.card?.kind === 'quiz') {
      expect(quizRes.card.quiz.examStyle).toBe('cet6');
      expect(quizRes.card.quiz.delivery).toBe('one_by_one');
      expect(quizRes.card.quiz.questions).toHaveLength(2);
      // Answer must be hidden before reveal!
      expect(quizRes.card.quiz.questions[0].answer).toBeUndefined();
      expect(quizRes.reply).toContain('1. What slowed down');
      expect(quizRes.reply).not.toContain('2. How did students');
    }

    // Hint must give clue without spoiling answer
    const q1Id = quizRes.detail.activeTask!.quiz!.questions[0].id;
    const hintRes = await lib.requestEnglishCoachQuizHint(session.session.id, q1Id);
    expect(hintRes.hint).toContain('However');
    expect(hintRes.hint).not.toContain('答案是');

    // Submit wrong answer first, then correct answer
    const wrongGrade = await lib.submitEnglishCoachQuizAnswer(session.session.id, q1Id, 'A');
    expect(wrongGrade.correct).toBe(false);
    expect(wrongGrade.evidence?.blockIndex).toBe(3);

    const rightGrade = await lib.submitEnglishCoachQuizAnswer(session.session.id, q1Id, 'B');
    expect(rightGrade.correct).toBe(true);
    expect(rightGrade.evidence?.quote).toContain('maintenance costs');
    expect(rightGrade.nextQuestionIndex).toBe(1);
  });

  it('J03: analyzes real pronunciation scores -> generates targeted weak-word practice -> compares re-score without faking absent scores', async () => {
    const session = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: {
        title: 'Pronunciation Drill',
        text: 'Students should thoroughly evaluate renewable energy policies.'
      }
    });

    // Without real score, Coach must NOT fabricate numbers
    setupTestAi();
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonAiResponse(JSON.stringify({ toolCalls: [{ tool: 'analyze_pronunciation', args: {} }] }))
    );
    vi.stubGlobal('fetch', fetchMock);
    const noScoreRes = await lib.sendEnglishCoachMessage(session.session.id, '帮我分析刚才的跟读得分');
    expect(noScoreRes.degradedReason).toBe('invalid-action');
    expect(noScoreRes.reply).toContain('还没有真实的跟读录音评分数据');

    // Now submit first real PronunciationResult
    const firstAnalysis = await lib.recordEnglishCoachPronunciation(session.session.id, {
      blockIndex: 0,
      targetText: 'Students should thoroughly evaluate renewable energy policies.',
      result: {
        prob: 0.68,
        scores: { total: 68, accuracy: 65, fluency: 72, prosodic: 69 },
        warnings: [],
        words: [
          { text: 'Students', prob: 0.9, phones: [] },
          { text: 'thoroughly', prob: 0.45, phones: [{ ipa: 'θ', prob: 0.4 }] },
          { text: 'evaluate', prob: 0.52, phones: [{ ipa: 'v', prob: 0.5 }] },
          { text: 'policies', prob: 0.85, omitted: true, phones: [] }
        ]
      }
    });
    expect(firstAnalysis.summary.totalScore).toBe(68);
    expect(firstAnalysis.summary.omittedWords).toEqual(['policies']);
    expect(firstAnalysis.summary.weakWords.map((w) => w.word)).toEqual(['thoroughly', 'evaluate']);
    expect(firstAnalysis.practiceTarget.focusWords).toContain('thoroughly');

    // Second attempt shows real improvement
    const secondAnalysis = await lib.recordEnglishCoachPronunciation(session.session.id, {
      blockIndex: 0,
      targetText: 'Students should thoroughly evaluate renewable energy policies.',
      result: {
        prob: 0.86,
        scores: { total: 86, accuracy: 88, fluency: 85, prosodic: 84 },
        warnings: [],
        words: [
          { text: 'Students', prob: 0.92, phones: [] },
          { text: 'thoroughly', prob: 0.84, phones: [] },
          { text: 'evaluate', prob: 0.86, phones: [] },
          { text: 'policies', prob: 0.9, phones: [] }
        ]
      }
    });
    expect(secondAnalysis.summary.deltaTotal).toBe(18);
    expect(secondAnalysis.summary.improvedWords).toEqual(expect.arrayContaining(['thoroughly', 'evaluate', 'policies']));
  });

  it('J04: generates Chinese zh-to-en material -> mid-way collocation lookup -> switches to CET-6 writing -> restores original translation draft with version & cursor', async () => {
    setupTestAi();
    const fetchMock = routeFetchWithLocalDict([
      // 1a. Generate Chinese material for translation
      () => jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'generate_material', args: { topic: '数字图书馆对大学生阅读的影响', kind: '中文翻译材料', language: 'zh', level: 'cet6', mode: 'translation' } }]
      })),
      // 1b. Generated material JSON
      () => jsonAiResponse(JSON.stringify({
        title: '数字图书馆与大学阅读',
        blocks: ['如今，越来越多的大学生选择通过数字图书馆获取学术文献与外刊资源。', '然而，如何在海量信息中保持深度阅读习惯仍然是一个重要课题。']
      })),
      // 2a. Mid-way lookup
      () => jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'lookup_word_context', args: { word: 'access', sentence: 'Students access academic journals online.' } }]
      })),
      // 2b. Grounded answer after dict lookup
      () => jsonAiResponse('在表示“获取/访问资源”时可用 “gain access to” 或 “access academic journals”。'),
      // 3. Grade CET-6 writing draft
      () => jsonAiResponse(JSON.stringify({
        score: 12.5,
        issues: [{ kind: 'word_choice', excerpt: 'very important', suggestion: 'vital', explanation: '六级写作可用更凝练的形容词' }],
        improved: 'Reading deeply remains vital.',
        expressions: ['gain access to']
      }))
    ]);
    vi.stubGlobal('fetch', fetchMock);

    const session = await lib.createEnglishCoachSession({ mode: 'translation' });
    const genRes = await lib.sendEnglishCoachMessage(session.session.id, '帮我出一段六级水平的中文汉译英材料，主题是数字图书馆');
    expect(genRes.detail.material?.language).toBe('zh');
    expect(genRes.detail.material?.level).toBe('cet6');
    const zhMaterialId = genRes.detail.material!.id;
    const transTaskId = genRes.detail.activeTask!.id;

    // Save Chinese->English draft with cursor and version
    const savedTrans = await lib.saveEnglishCoachDraft(session.session.id, 'translation', {
      content: 'Nowadays, more college students gain access to digital libraries.',
      cursor: 18,
      scrollTop: 40
    });
    expect(savedTrans.version).toBe(1);
    expect(savedTrans.materialId).toBe(zhMaterialId);

    // Mid-way collocation check does NOT clobber draft or mode
    const lookupRes = await lib.sendEnglishCoachMessage(session.session.id, '查一下 access 的用法和搭配');
    expect(lookupRes.detail.session.mode).toBe('translation');
    expect(lookupRes.reply).toContain('gain access to');

    // Switch to CET-6 writing on a new topic/material and grade it under CET-6
    const writingMat = await lib.createEnglishCoachMaterial(session.session.id, {
      title: 'CET-6 Writing Prompt',
      text: 'Write an essay on digital reading.',
      level: 'cet6'
    });
    await lib.switchEnglishCoachMode(session.session.id, 'writing', { materialId: writingMat.id });
    await lib.saveEnglishCoachDraft(session.session.id, 'writing', {
      content: 'Digital reading is very important for college students.',
      cursor: 10
    }, { level: 'cet6' });

    const gradeRes = await lib.gradeEnglishCoachDraft(session.session.id, { level: 'cet6', kind: 'cet_writing' });
    expect(gradeRes.attempt?.level).toBe('cet6');
    expect(gradeRes.attempt?.band).toBe('cet6');
    expect(gradeRes.attempt?.score).toBe(12.5);

    // Restore original translation task and verify level, version, cursor, materialId
    const restored = await lib.resumeEnglishCoachTask(session.session.id, transTaskId);
    expect(restored.material?.id).toBe(zhMaterialId);
    expect(restored.activeTask?.level).toBe('cet6');
    expect(restored.draft).toMatchObject({
      materialId: zhMaterialId,
      content: 'Nowadays, more college students gain access to digital libraries.',
      cursor: 18,
      scrollTop: 40,
      version: 1
    });

    // Evidence profile reflects the real graded attempt
    const profile = await lib.getEnglishCoachEvidenceProfile({ sessionId: session.session.id });
    expect(profile.insufficientEvidence).toBe(false);
    expect(profile.writingAttempts).toBe(1);
    expect(profile.evidence.some((e) => e.source === 'writing')).toBe(true);
  });

  it('J05: writes speak evidence only for saved words/expressions in the target, judged by per-word scores, and updates the profile', async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchSpy);
    await lib.saveWord(
      { word: 'thoroughly', senses: [], tags: [], collins: 0, oxford: false, forms: ['thoroughly'] },
      { articleId: 'pron-test', articleTitle: 'Pronunciation Drill', sentence: 'Students should thoroughly evaluate renewable energy policies.' }
    );
    await lib.saveWord(
      { word: 'evaluate', senses: [], tags: [], collins: 0, oxford: false, forms: ['evaluate', 'evaluates', 'evaluated', 'evaluating'] },
      { articleId: 'pron-test', articleTitle: 'Pronunciation Drill', sentence: 'Students should thoroughly evaluate renewable energy policies.' }
    );
    await lib.saveWord(
      { word: 'policy', senses: [], tags: [], collins: 0, oxford: false, forms: ['policy', 'policies'] },
      { articleId: 'pron-test', articleTitle: 'Pronunciation Drill', sentence: 'Students should thoroughly evaluate renewable energy policies.' }
    );
    await lib.saveExpression({ text: 'renewable energy', meaning: '可再生能源', source: 'reading' });
    await lib.saveExpression({ text: 'thoroughly evaluate', meaning: '仔细评估', source: 'reading' });

    const session = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: {
        title: 'Pronunciation Drill',
        text: 'Students should thoroughly evaluate renewable energy policies.'
      }
    });
    const analysis = await lib.recordEnglishCoachPronunciation(session.session.id, {
      blockIndex: 0,
      targetText: 'Students should thoroughly evaluate renewable energy policies.',
      result: {
        prob: 0.7,
        scores: { total: 70, accuracy: 68, fluency: 72, prosodic: 70 },
        warnings: [],
        words: [
          { text: 'Students', prob: 0.9, phones: [] },
          { text: 'should', prob: 0.95, phones: [] },
          { text: 'thoroughly', prob: 0.45, phones: [{ ipa: 'θ', prob: 0.4 }] },
          { text: 'evaluate', prob: 0.8, phones: [] },
          { text: 'renewable', prob: 0.9, phones: [] },
          { text: 'energy', prob: 0.72, phones: [] },
          { text: 'policies', prob: 0.85, omitted: true, phones: [] }
        ]
      }
    });
    expect(analysis.summary.totalScore).toBe(70);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Word hits: weak (<72), pass, and omitted (matched through saved inflection forms).
    expect((await lib.getWordSkills('thoroughly')).speak).toMatchObject({ evidence: 1, correct: 0, level: 'seen' });
    expect((await lib.getWordSkills('evaluate')).speak).toMatchObject({ evidence: 1, correct: 1, level: 'working' });
    expect((await lib.getWordSkills('policy')).speak).toMatchObject({ evidence: 1, correct: 0 });
    // Expression hits: all words pass, vs. one weak word fails the whole expression.
    expect((await lib.getWordSkills('renewable energy')).speak).toMatchObject({ evidence: 1, correct: 1 });
    expect((await lib.getWordSkills('thoroughly evaluate')).speak).toMatchObject({ evidence: 1, correct: 0 });
    // Unrelated words in the target are never fabricated into evidence.
    expect(await db.skillEvidence.get('students')).toBeUndefined();
    expect(await db.skillEvidence.get('should')).toBeUndefined();
    expect(await db.skillEvidence.get('policies')).toBeUndefined();
    expect(await db.skillEvidence.count()).toBe(5);

    const profile = await lib.getEnglishCoachEvidenceProfile({ sessionId: session.session.id });
    expect(profile.latestPronunciation?.totalScore).toBe(70);
    expect(profile.evidence.some((item) => item.source === 'speaking' && item.summary.includes('70'))).toBe(true);
    const skillEvidence = profile.evidence.find((item) => item.source === 'skills');
    expect(skillEvidence).toMatchObject({ count: 5 });
    expect(skillEvidence?.summary).toContain('5 个');
    expect(skillEvidence?.summary).toContain('2 个已通过');

    // The home profile (no sessionId) still surfaces the latest local pronunciation record.
    const latestProfile = await lib.getEnglishCoachEvidenceProfile();
    expect(latestProfile.latestPronunciation?.totalScore).toBe(70);
    expect(latestProfile.evidence.some((item) => item.source === 'speaking')).toBe(true);
  });

  it('J06: records no speak evidence when the target has no saved hits, without fabricating profile mastery', async () => {
    await lib.saveWord(
      { word: 'unrelated', senses: [], tags: [], collins: 0, oxford: false, forms: ['unrelated'] },
      { articleId: 'pron-test', articleTitle: 'Pronunciation Drill', sentence: 'An unrelated note.' }
    );
    const session = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: { title: 'Pronunciation Drill', text: 'Fresh sentences stay local.' }
    });
    const analysis = await lib.recordEnglishCoachPronunciation(session.session.id, {
      blockIndex: 0,
      targetText: 'Fresh sentences stay local.',
      result: {
        prob: 0.9,
        scores: { total: 90, accuracy: 90, fluency: 90, prosodic: 90 },
        warnings: [],
        words: [
          { text: 'Fresh', prob: 0.9, phones: [] },
          { text: 'sentences', prob: 0.9, phones: [] },
          { text: 'stay', prob: 0.9, phones: [] },
          { text: 'local', prob: 0.9, phones: [] }
        ]
      }
    });
    expect(analysis.summary.totalScore).toBe(90);
    expect(await db.skillEvidence.count()).toBe(0);
    expect((await lib.getWordSkills('unrelated')).speak.evidence).toBe(0);

    const profile = await lib.getEnglishCoachEvidenceProfile({ sessionId: session.session.id });
    expect(profile.latestPronunciation?.totalScore).toBe(90);
    expect(profile.evidence.some((item) => item.source === 'speaking' && item.summary.includes('90'))).toBe(true);
    expect(profile.evidence.some((item) => item.source === 'skills')).toBe(false);
  });

  it('J07: honors the allowSaveEvidence boundary (local score kept, no skill evidence written)', async () => {
    await lib.saveWord(
      { word: 'fresh', senses: [], tags: [], collins: 0, oxford: false, forms: ['fresh'] },
      { articleId: 'pron-test', articleTitle: 'Pronunciation Drill', sentence: 'Fresh sentences stay local.' }
    );
    const session = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: { title: 'Pronunciation Drill', text: 'Fresh sentences stay local.' }
    });
    await lib.updateEnglishCoachSessionPreferences(session.session.id, { allowSaveEvidence: false });
    const payload = {
      blockIndex: 0,
      targetText: 'Fresh sentences stay local.',
      result: {
        prob: 0.9,
        scores: { total: 90 },
        warnings: [],
        words: [
          { text: 'Fresh', prob: 0.9, phones: [] },
          { text: 'sentences', prob: 0.9, phones: [] },
          { text: 'stay', prob: 0.9, phones: [] },
          { text: 'local', prob: 0.9, phones: [] }
        ]
      }
    };
    const first = await lib.recordEnglishCoachPronunciation(session.session.id, payload);
    expect(first.summary.totalScore).toBe(90);
    expect(await db.skillEvidence.count()).toBe(0);
    const profile = await lib.getEnglishCoachEvidenceProfile({ sessionId: session.session.id });
    expect(profile.latestPronunciation?.totalScore).toBe(90);

    await lib.updateEnglishCoachSessionPreferences(session.session.id, { allowSaveEvidence: true });
    await lib.recordEnglishCoachPronunciation(session.session.id, payload);
    expect((await lib.getWordSkills('fresh')).speak).toMatchObject({ evidence: 1, correct: 1 });
  });

  it('EN-01: grades translation drafts against the explicit prompt/source instead of unrelated English material', async () => {
    setupTestAi();
    const requestBodies: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      requestBodies.push(String(init?.body ?? ''));
      return jsonAiResponse(JSON.stringify({
        score: 12,
        issues: [],
        improved: 'Every morning, the breakfast shop at the alley entrance opens earlier than nearby stores.',
        expressions: ['at the alley entrance']
      }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const session = await lib.createEnglishCoachSession({
      mode: 'translation',
      material: {
        title: '粘贴文本',
        text: 'Time matters. We need to learn more about how people read books.'
      }
    });
    await lib.saveEnglishCoachDraft(session.session.id, 'translation', {
      content: 'Every morning, the breakfast shop opens earlier than nearby stores.'
    });

    const graded = await lib.gradeEnglishCoachDraft(session.session.id, {
      level: 'cet4',
      prompt: '巷口的早餐铺',
      source: '每天清晨，巷口的早餐铺总比附近的商店开门早。',
      reference: 'Every early morning, the breakfast shop at the alley entrance opens earlier than nearby stores.'
    });

    expect(graded.attempt?.prompt).toBe('巷口的早餐铺');
    expect(graded.attempt?.source).toBe('每天清晨，巷口的早餐铺总比附近的商店开门早。');
    expect(requestBodies[0]).toContain('每天清晨，巷口的早餐铺总比附近的商店开门早。');
    expect(requestBodies[0]).not.toContain('Time matters. We need to learn more about how people read books.');
  });
});
