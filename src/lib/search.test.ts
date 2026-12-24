import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { globalSearch } from './search';

beforeEach(async () => {
  await Promise.all([
    db.spaces.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialPages.clear(),
    db.captures.clear(),
    db.knowledgePoints.clear(),
    db.flashcards.clear(),
    db.words.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.questionBank.clear(),
    db.wrongQuestions.clear(),
    db.studyTasks.clear(),
    db.memories.clear(),
    db.lessons.clear(),
    db.examPlans.clear()
  ]);
});

describe('global knowledge search (G1)', () => {
  it('searches across spaces, pages, captures, knowledge, flashcards, words, chats and wrong questions with accurate routes', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-lin',
      name: '线性代数',
      category: 'math',
      description: '特征值、特征向量与矩阵分解',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    await db.articleSummaries.put({
      id: 'art-pdf',
      title: 'Linear Algebra Notes',
      kind: 'pdf',
      wordCount: 500,
      progress: 0.4,
      spaceId: 'sp-lin',
      pageCount: 2,
      createdAt: now,
      updatedAt: now
    });
    await db.articles.put({
      id: 'art-pdf',
      blocks: [{ type: 'p', text: 'Eigenvalues measure stretching along eigenvectors.' }]
    });
    await db.materialPages.put({
      articleId: 'art-pdf',
      page: 2,
      text: 'Page 2 explains eigenvalue decomposition and singular value decomposition in detail.'
    });
    await db.captures.put({
      id: 'cap-1',
      articleId: 'art-pdf',
      articleTitle: 'Linear Algebra Notes',
      spaceId: 'sp-lin',
      page: 2,
      text: 'Eigenvalue decomposition requires square matrices.',
      note: '方阵才能做特征值分解',
      createdAt: now
    });
    await db.knowledgePoints.put({
      id: 'kp-eig',
      spaceId: 'sp-lin',
      name: '特征值分解',
      description: '方阵对角化与谱定理',
      level: 1,
      masteryScore: 60,
      attemptCount: 2,
      correctCount: 1,
      createdAt: now,
      updatedAt: now
    });
    await db.flashcards.put({
      id: 'fc-eig',
      front: '什么是特征值？',
      back: '满足 Av = λv 的标量 λ',
      spaceId: 'sp-lin',
      sourceType: 'manual',
      createdAt: now,
      updatedAt: now,
      srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
    });
    await db.words.put({
      word: 'eigenvalue',
      entry: {
        word: 'eigenvalue',
        senses: [{ pos: 'n.', meaning: '特征值' }],
        tags: [],
        collins: 0,
        oxford: false,
        forms: ['eigenvalue', 'eigenvalues']
      },
      contexts: [{ articleId: 'art-pdf', articleTitle: 'Linear Algebra Notes', sentence: 'Compute the eigenvalue.', addedAt: now }],
      savedAt: now,
      srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
    });
    await db.chatSessions.put({
      id: 'sess-1',
      articleId: 'art-pdf',
      spaceId: 'sp-lin',
      title: '特征值答疑',
      createdAt: now,
      updatedAt: now
    });
    await db.chatMessages.put({
      id: 'msg-1',
      sessionId: 'sess-1',
      role: 'assistant',
      content: '特征值分解可用于主成分分析与矩阵降维。',
      createdAt: now
    });
    await db.wrongQuestions.put({
      id: 'wq-1',
      spaceId: 'sp-lin',
      questionId: 'q-1',
      questionSnapshot: {
        id: 'q-1',
        spaceId: 'sp-lin',
        type: 'short_answer',
        prompt: '求对称矩阵的特征值是否必为实数？',
        answer: '是',
        difficulty: 3,
        createdAt: now,
        updatedAt: now
      },
      lastWrongAnswer: '否',
      errorReason: '忘记实对称矩阵性质',
      wrongCount: 1,
      consecutiveCorrect: 0,
      status: 'open',
      lastAttemptAt: now,
      createdAt: now,
      updatedAt: now
    });

    const zhResult = await globalSearch({ query: '特征值' });
    expect(zhResult.total).toBeGreaterThanOrEqual(6);
    expect(zhResult.hits.some((h) => h.type === 'knowledge' && h.route === '#/spaces/sp-lin?tab=knowledge&kp=kp-eig')).toBe(true);
    expect(zhResult.hits.some((h) => h.type === 'flashcard' && h.route === '#/review?tab=cards&space=sp-lin&card=fc-eig')).toBe(true);
    expect(zhResult.hits.some((h) => h.type === 'wrong_question' && h.route === '#/spaces/sp-lin?tab=wrongs&wrong=wq-1')).toBe(true);
    expect(zhResult.hits.some((h) => h.type === 'chat' && h.route === '#/read/art-pdf?tab=chat&session=sess-1')).toBe(true);
    expect(zhResult.hits.some((h) => h.type === 'word' && h.route === '#/words?q=eigenvalue')).toBe(true);

    const pageResult = await globalSearch({ query: 'singular value', types: ['page'] });
    expect(pageResult.hits).toHaveLength(1);
    expect(pageResult.hits[0]).toMatchObject({
      type: 'page',
      articleId: 'art-pdf',
      page: 2,
      route: '#/read/art-pdf?page=2'
    });
  });

  it('supports mixed Chinese/English semantic similarity when exact substring does not appear', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-1',
      name: '认知心理学',
      category: 'science',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    await db.knowledgePoints.bulkPut([
      {
        id: 'kp-sem-1',
        spaceId: 'sp-1',
        name: '内存巩固机制',
        description: '深度睡眠阶段海马体与大脑皮层协同巩固长期记忆，consolidating memories during sleep.',
        level: 1,
        masteryScore: 50,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'kp-sem-2',
        spaceId: 'sp-1',
        name: '微积分洛必达法则',
        description: '用于求解零比零型与无穷比无穷型未定式极限。',
        level: 1,
        masteryScore: 80,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now
      }
    ]);

    // Query does not match verbatim substring, but shares stemmed English & CJK 2-grams.
    const sem = await globalSearch({ query: 'consolidate 睡眠 长期记忆', mode: 'semantic', types: ['knowledge'] });
    expect(sem.usedSemantic).toBe(true);
    expect(sem.hits.length).toBeGreaterThanOrEqual(1);
    expect(sem.hits[0].id).toBe('knowledge:kp-sem-1');
    expect(sem.hits[0].matchMode).toBe('semantic');
  });

  it('respects spaceId filter and excludes soft-deleted items, deleted articles and deleted space children', async () => {
    const now = Date.now();
    await db.spaces.bulkPut([
      {
        id: 'sp-a',
        name: '信号与系统',
        category: 'science',
        description: '',
        status: 'active',
        isFavorite: false,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'sp-b',
        name: '数值分析',
        category: 'math',
        description: '',
        status: 'active',
        isFavorite: false,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'sp-soft-deleted',
        name: '已删课程',
        category: 'general',
        description: '',
        status: 'active',
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: now
      }
    ]);
    await db.knowledgePoints.bulkPut([
      {
        id: 'kp-active',
        spaceId: 'sp-a',
        name: '傅里叶变换',
        description: '频域分析',
        level: 1,
        masteryScore: 50,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'kp-deleted',
        spaceId: 'sp-a',
        name: '傅里叶变换旧版',
        description: '已删除',
        level: 1,
        masteryScore: 50,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: now
      },
      {
        id: 'kp-other-space',
        spaceId: 'sp-b',
        name: '傅里叶级数',
        description: '其他学科',
        level: 1,
        masteryScore: 50,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'kp-in-deleted-space',
        spaceId: 'sp-soft-deleted',
        name: '傅里叶残留知识点',
        description: '所在空间已软删除',
        level: 1,
        masteryScore: 50,
        attemptCount: 0,
        correctCount: 0,
        createdAt: now,
        updatedAt: now
      }
    ]);
    // Residual capture and chat referencing a deleted article (absent from articleSummaries)
    await db.captures.put({
      id: 'cap-orphan',
      articleId: 'art-deleted',
      articleTitle: '已删除文章',
      spaceId: 'sp-a',
      text: '傅里叶变换孤儿摘录',
      note: '',
      createdAt: now
    });
    await db.chatSessions.put({
      id: 'sess-orphan',
      articleId: 'art-deleted',
      spaceId: 'sp-a',
      title: '已删文章对话',
      createdAt: now,
      updatedAt: now
    });
    await db.chatMessages.put({
      id: 'msg-orphan',
      sessionId: 'sess-orphan',
      role: 'assistant',
      content: '傅里叶变换孤儿对话消息',
      createdAt: now
    });

    const res = await globalSearch({ query: '傅里叶', spaceId: 'sp-a' });
    expect(res.hits.map((h) => h.id)).toEqual(['knowledge:kp-active']);

    const allRes = await globalSearch({ query: '傅里叶' });
    expect(allRes.hits.some((h) => h.id === 'knowledge:kp-in-deleted-space')).toBe(false);
    expect(allRes.hits.some((h) => h.id === 'capture:cap-orphan')).toBe(false);
    expect(allRes.hits.some((h) => h.id === 'chat:msg-orphan')).toBe(false);
  });

  it('generates N07/N10/N11/N12 precision routes with encodeURIComponent and filters deleted/mismatched chat & wrong_question targets', async () => {
    const now = Date.now();
    await db.spaces.bulkPut([
      {
        id: 'sp/math 1',
        name: '高等数学',
        category: 'math',
        description: '',
        status: 'active',
        isFavorite: false,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'sp-other',
        name: '大学物理',
        category: 'science',
        description: '',
        status: 'active',
        isFavorite: false,
        createdAt: now,
        updatedAt: now
      }
    ]);

    await db.articleSummaries.put({
      id: 'art/1&a',
      title: '导数讲义',
      kind: 'text',
      wordCount: 100,
      progress: 0,
      spaceId: 'sp/math 1',
      createdAt: now,
      updatedAt: now
    });
    await db.articles.put({ id: 'art/1&a', blocks: [{ type: 'p', text: 'NavTarget article block' }] });

    await db.lessons.bulkPut([
      {
        id: 'lsn/1',
        spaceId: 'sp/math 1',
        title: '第一讲',
        index: 1,
        date: '2026-12-20',
        status: 'organized',
        articleIds: [],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'lsn-deleted',
        spaceId: 'sp/math 1',
        title: '已删课堂',
        index: 2,
        date: '2026-12-20',
        status: 'live',
        articleIds: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: now
      }
    ]);

    await db.examPlans.bulkPut([
      {
        id: 'exm/1',
        title: '高数期中',
        date: '2026-12-30',
        kind: 'midterm',
        spaceIds: ['sp/math 1'],
        scopeText: '第1-3章',
        lessonIds: [],
        knowledgePointIds: [],
        referenceArticleIds: [],
        stage: 'drill',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'exm-deleted',
        title: '已删考试',
        date: '2026-12-30',
        kind: 'quiz',
        spaceIds: ['sp/math 1'],
        scopeText: '',
        lessonIds: [],
        knowledgePointIds: [],
        referenceArticleIds: [],
        stage: 'outline',
        createdAt: now,
        updatedAt: now,
        deletedAt: now
      }
    ]);

    // N07: unassigned vs space-scoped flashcards with special chars
    await db.flashcards.bulkPut([
      {
        id: 'fc free/1',
        front: 'NavTarget Orbitonly',
        back: 'free flashcard',
        sourceType: 'manual',
        createdAt: now,
        updatedAt: now,
        srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
      },
      {
        id: 'fc/course?2',
        front: 'NavTarget Courseonly',
        back: 'scoped flashcard',
        spaceId: 'sp/math 1',
        sourceType: 'manual',
        createdAt: now,
        updatedAt: now,
        srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
      },
      {
        id: 'fc-deleted',
        front: 'NavTarget DeletedCard',
        back: 'gone',
        spaceId: 'sp/math 1',
        sourceType: 'manual',
        createdAt: now,
        updatedAt: now,
        deletedAt: now,
        srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
      }
    ]);

    // N10: valid question & wrong_question + deleted/mismatched/orphan wrong_question counterexamples
    await db.questionBank.bulkPut([
      {
        id: 'q/valid&1',
        spaceId: 'sp/math 1',
        type: 'choice',
        prompt: 'NavTarget BankQuestion 求极限',
        answer: 'A',
        difficulty: 2,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'q-soft-deleted',
        spaceId: 'sp/math 1',
        type: 'choice',
        prompt: 'NavTarget DeletedBankQ',
        answer: 'B',
        difficulty: 2,
        createdAt: now,
        updatedAt: now,
        deletedAt: now
      },
      {
        id: 'q-other-space',
        spaceId: 'sp-other',
        type: 'choice',
        prompt: 'NavTarget CrossSpaceQ',
        answer: 'C',
        difficulty: 2,
        createdAt: now,
        updatedAt: now
      }
    ]);
    await db.wrongQuestions.bulkPut([
      {
        id: 'wq/valid&1',
        spaceId: 'sp/math 1',
        questionId: 'q/valid&1',
        lastWrongAnswer: 'B',
        errorReason: 'NavTarget ValidWrong 概念不清',
        wrongCount: 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'wq-deleted-target',
        spaceId: 'sp/math 1',
        questionId: 'q-soft-deleted',
        lastWrongAnswer: 'A',
        errorReason: 'NavTarget WrongPointingDeletedQuestion',
        wrongCount: 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'wq-missing-target',
        spaceId: 'sp/math 1',
        questionId: 'q-does-not-exist',
        lastWrongAnswer: 'A',
        errorReason: 'NavTarget WrongMissingTarget',
        wrongCount: 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'wq-cross-space',
        spaceId: 'sp/math 1',
        questionId: 'q-other-space',
        lastWrongAnswer: 'A',
        errorReason: 'NavTarget WrongCrossSpaceMismatch',
        wrongCount: 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        createdAt: now,
        updatedAt: now
      }
    ]);

    // N11: 4 valid chat destinations + 4 invalid/deleted/orphan counterexamples
    await db.chatSessions.bulkPut([
      { id: 'sess/art', articleId: 'art/1&a', spaceId: 'sp/math 1', title: '文章答疑', createdAt: now, updatedAt: now },
      { id: 'sess/lsn', lessonId: 'lsn/1', spaceId: 'sp/math 1', title: '课堂伴读', createdAt: now, updatedAt: now },
      { id: 'sess/exm', examPlanId: 'exm/1', spaceId: 'sp/math 1', title: '考前问答', createdAt: now, updatedAt: now },
      { id: 'sess/sp', spaceId: 'sp/math 1', title: '课程伴读', createdAt: now, updatedAt: now },
      { id: 'sess-del-lsn', lessonId: 'lsn-deleted', spaceId: 'sp/math 1', title: '已删课堂', createdAt: now, updatedAt: now },
      { id: 'sess-bad-lsn-space', lessonId: 'lsn/1', spaceId: 'sp-other', title: '错配课堂', createdAt: now, updatedAt: now },
      { id: 'sess-del-exm', examPlanId: 'exm-deleted', spaceId: 'sp/math 1', title: '已删考试', createdAt: now, updatedAt: now },
      { id: 'sess-naked', title: '无上下文对话', createdAt: now, updatedAt: now }
    ]);
    await db.chatMessages.bulkPut([
      { id: 'cm-art', sessionId: 'sess/art', role: 'user', content: 'NavTarget ChatArticle', createdAt: now },
      { id: 'cm-lsn', sessionId: 'sess/lsn', role: 'user', content: 'NavTarget ChatLesson', createdAt: now },
      { id: 'cm-exm', sessionId: 'sess/exm', role: 'user', content: 'NavTarget ChatExam', createdAt: now },
      { id: 'cm-sp', sessionId: 'sess/sp', role: 'user', content: 'NavTarget ChatSpaceOnly', createdAt: now },
      { id: 'cm-del-lsn', sessionId: 'sess-del-lsn', role: 'user', content: 'NavTarget ChatDeletedLesson', createdAt: now },
      { id: 'cm-bad-lsn', sessionId: 'sess-bad-lsn-space', role: 'user', content: 'NavTarget ChatMismatchLesson', createdAt: now },
      { id: 'cm-del-exm', sessionId: 'sess-del-exm', role: 'user', content: 'NavTarget ChatDeletedExam', createdAt: now },
      { id: 'cm-naked', sessionId: 'sess-naked', role: 'user', content: 'NavTarget ChatNakedOrphan', createdAt: now }
    ]);

    // N12: knowledge point + word with special chars
    await db.knowledgePoints.put({
      id: 'kp/named concept',
      spaceId: 'sp/math 1',
      name: 'NavTarget NamedConcept',
      description: '中值定理',
      level: 1,
      masteryScore: 70,
      attemptCount: 1,
      correctCount: 1,
      createdAt: now,
      updatedAt: now
    });
    await db.words.put({
      word: 'approach',
      entry: {
        word: 'approach',
        senses: [{ pos: 'n.', meaning: 'NavTarget WordApproach 方法' }],
        tags: [],
        collins: 3,
        oxford: true,
        forms: ['approach', 'approaches']
      },
      contexts: [],
      savedAt: now,
      srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
    });

    const result = await globalSearch({ query: 'NavTarget', mode: 'keyword', topK: 50 });
    const byId = new Map(result.hits.map((h) => [h.id, h]));

    // N07
    expect(byId.get('flashcard:fc free/1')?.route).toBe('#/review?tab=cards&card=fc%20free%2F1');
    expect(byId.get('flashcard:fc/course?2')?.route).toBe('#/review?tab=cards&space=sp%2Fmath%201&card=fc%2Fcourse%3F2');
    expect(byId.has('flashcard:fc-deleted')).toBe(false);

    // N10
    expect(byId.get('question:q/valid&1')?.route).toBe('#/spaces/sp%2Fmath%201?tab=exams&question=q%2Fvalid%261');
    expect(byId.get('wrong_question:wq/valid&1')?.route).toBe('#/spaces/sp%2Fmath%201?tab=wrongs&wrong=wq%2Fvalid%261');
    expect(byId.has('wrong_question:wq-deleted-target')).toBe(false);
    expect(byId.has('wrong_question:wq-missing-target')).toBe(false);
    expect(byId.has('wrong_question:wq-cross-space')).toBe(false);

    // N11
    expect(byId.get('chat:cm-art')?.route).toBe('#/read/art%2F1%26a?tab=chat&session=sess%2Fart');
    expect(byId.get('chat:cm-lsn')?.route).toBe('#/lessons/lsn%2F1?chat=sess%2Flsn');
    expect(byId.get('chat:cm-exm')?.route).toBe('#/exam/exm%2F1?chat=sess%2Fexm');
    expect(byId.get('chat:cm-sp')?.route).toBe('#/spaces/sp%2Fmath%201?tab=chat&session=sess%2Fsp');
    expect(byId.has('chat:cm-del-lsn')).toBe(false);
    expect(byId.has('chat:cm-bad-lsn')).toBe(false);
    expect(byId.has('chat:cm-del-exm')).toBe(false);
    expect(byId.has('chat:cm-naked')).toBe(false);
    expect(result.hits.some((h) => (h.route ?? '').includes('#/chat/'))).toBe(false);

    // N12
    expect(byId.get('knowledge:kp/named concept')?.route).toBe('#/spaces/sp%2Fmath%201?tab=knowledge&kp=kp%2Fnamed%20concept');
    expect(byId.get('word:approach')?.route).toBe('#/words?q=approach');
  });

  it('routes memory hits to footprints memory tab with encoded memory and space ids', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp/mem 1',
      name: '记忆测试',
      category: 'general',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    await db.memories.bulkPut([
      {
        id: 'mem/global & 1',
        spaceId: null,
        category: 'preference',
        content: 'MemTarget 喜欢分步讲解',
        sourceType: 'manual',
        confidence: 1,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'mem/space?a=1',
        spaceId: 'sp/mem 1',
        category: 'goal',
        content: 'MemTarget 期末冲刺',
        sourceType: 'manual',
        confidence: 1,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      }
    ]);

    const result = await globalSearch({ query: 'MemTarget', mode: 'keyword', types: ['memory'] });
    const byId = new Map(result.hits.map((h) => [h.id, h]));
    expect(byId.get('memory:mem/global & 1')?.route).toBe('#/footprints?tab=memory&memory=mem%2Fglobal%20%26%201');
    expect(byId.get('memory:mem/space?a=1')?.route).toBe(
      '#/footprints?tab=memory&space=sp%2Fmem%201&memory=mem%2Fspace%3Fa%3D1'
    );
  });
});
