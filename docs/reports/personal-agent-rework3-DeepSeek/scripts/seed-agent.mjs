export const PRE_SCRIPT = `(() => {
  try {
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: 2, done: true, path: 'course', at: Date.now() }));
    localStorage.setItem('lo.whatsNewSeen', '319.0.3');
    localStorage.setItem('lo.companion.enabled', '1');
    localStorage.setItem('lo.companion.lessonOpen', '1');
    localStorage.setItem('lo.companion.examOpen', '1');
    localStorage.setItem('lo.ai', JSON.stringify({
      baseUrl: 'http://127.0.0.1:5998/v1',
      apiKey: 'agent-walkthrough-fake-key',
      model: 'fake-model'
    }));
    localStorage.removeItem('lo.modelTiers');
    sessionStorage.setItem('lo.airIntroPlayed', '1');
  } catch (e) {}
})();`;

export const SEED_JS = `(async () => {
  const lib = await import('/src/lib/index.ts');
  const { db } = await import('/src/lib/db.ts');
  const now = Date.now();
  const localDate = (offset = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  const spaceA = await lib.createSpace({
    name: '高等数学（合成）',
    category: 'math',
    description: '个人学习 Agent 浏览器走查用合成课程 A'
  });
  const spaceB = await lib.createSpace({
    name: '数学分析（合成）',
    category: 'math',
    description: '个人学习 Agent 浏览器走查用合成课程 B（跨课引用对照）'
  });

  const longNotes = [
    '# 第 3 讲 极限 课堂笔记（合成）',
    '',
    '## 一、导数的定义与差商极限',
    '设函数 y=f(x) 在点 x0 的某个邻域内有定义。当自变量 x 在 x0 处取得增量 Δx 时，函数值取得增量 Δy=f(x0+Δx)-f(x0)。',
    '如果 Δy/Δx 当 Δx 趋于 0 时的极限存在，则称函数在 x0 处可导，这个极限称为导数：',
    'f\\'(x0) = lim_{Δx→0} [f(x0+Δx)-f(x0)] / Δx = lim_{x→x0} [f(x)-f(x0)] / (x-x0)。',
    '这里的第二个等号只是把 Δx 写成 x - x0、把增量写成函数值之差，因此它来自差商极限的定义，而不是新的定理。',
    '',
    '## 二、常见例子',
    '对 f(x)=x^2，差商为 (x^2 - x0^2)/(x - x0) = x + x0，令 x 趋于 x0 得 f′(x0)=2x0。',
    '对 f(x)=1/x，差商为 -1/(x x0)，令 x 趋于 x0 得 f′(x0) = -1/x0^2。',
    '',
    '## 三、容易混淆的地方',
    '极限存在要求左右极限都存在且相等；连续只要求函数值极限等于该点函数值。可导一定连续，连续不一定可导。',
    '做证明题时，先写差商，再验证极限存在，不要直接把导数公式当成已知结论。',
    '本讲还讨论了数列极限的唯一性、有界性与保号性，以及单调有界数列必收敛的确界原理证明思路。'
  ].join('\\n');

  const lessonLongNotes = longNotes + '\\n\\n补充练习：证明数列极限的唯一性，并说明为什么取 ε=|a-b|/2 可以得到矛盾；再说明单调递增且有上界的数列为什么收敛于上确界。';

  const matA = await lib.createArticle(
    {
      title: '极限课件（合成）',
      kind: 'text',
      spaceId: spaceA.id,
      sourceType: 'textbook',
      blocks: [{ type: 'p', text: '第一页：差商极限与导数定义。' }]
    },
    {
      pages: [
        { page: 1, text: '第一页：差商极限与导数定义。', blocks: [{ type: 'p', text: '第一页：差商极限与导数定义。' }] },
        {
          page: 2,
          text: '第二页：第二个等号来自导数的定义 f\\'(x0)=lim_{x→x0}[f(x)-f(x0)]/(x-x0)，把 Δy/Δx 改写成差商的形式。',
          blocks: [{ type: 'p', text: '第二页：第二个等号来自导数的定义 f\\'(x0)=lim_{x→x0}[f(x)-f(x0)]/(x-x0)，把 Δy/Δx 改写成差商的形式。' }]
        }
      ]
    }
  );

  const matB = await lib.createArticle(
    {
      title: '数学分析讲义（合成）',
      kind: 'text',
      spaceId: spaceB.id,
      sourceType: 'textbook',
      blocks: [{ type: 'p', text: '数学分析用邻域语言定义极限：对任意 ε>0，存在 δ>0，当 0<|x-x0|<δ 时 |f(x)-A|<ε。' }]
    },
    {
      pages: [
        {
          page: 1,
          text: '数学分析用邻域语言定义极限：对任意 ε>0，存在 δ>0，当 0<|x-x0|<δ 时 |f(x)-A|<ε。差商极限的邻域表述与高等数学中的导数定义等价。',
          blocks: [{ type: 'p', text: '数学分析用邻域语言定义极限：对任意 ε>0，存在 δ>0，当 0<|x-x0|<δ 时 |f(x)-A|<ε。差商极限的邻域表述与高等数学中的导数定义等价。' }]
        }
      ]
    }
  );

  const matExam = await lib.createArticle({
    title: '考点讲义（合成）',
    kind: 'text',
    spaceId: spaceA.id,
    sourceType: 'notes',
    blocks: [
      { type: 'p', text: '第一章 极限与证明复习讲义（合成资料）。数列极限的定义：对任意 ε>0，存在正整数 N，当 n>N 时 |a_n - A|<ε。' },
      { type: 'p', text: '数列极限具有唯一性：若 a_n 同时收敛于 a 和 b，则 a=b。证明方法是取 ε=|a-b|/2，分别用两个极限定义得到 |a_n-a|<ε 与 |a_n-b|<ε，再由三角不等式推出矛盾。' },
      { type: 'p', text: '单调有界定理：单调递增且有上界的数列收敛于其上确界；单调递减且有下界的数列收敛于其下确界。证明关键是确界原理。' }
    ]
  });

  const lesson1 = await lib.createLesson({
    spaceId: spaceA.id,
    title: '第 3 讲 极限（合成）',
    status: 'organized',
    articleIds: [matA.id]
  });
  await lib.updateLesson(lesson1.id, { notesMarkdown: lessonLongNotes, draftMarkdown: lessonLongNotes });

  const sibling = await lib.createLesson({
    spaceId: spaceA.id,
    title: '第 4 讲 连续（合成）',
    status: 'organized'
  });
  await lib.updateLesson(sibling.id, {
    notesMarkdown: '连续的定义：函数在 x0 连续当且仅当 lim_{x→x0} f(x)=f(x0)。连续不一定可导，例如 |x| 在 0 处连续但不可导。'
  });

  const lessonB = await lib.createLesson({
    spaceId: spaceB.id,
    title: '第 1 讲 实数与邻域（合成）',
    status: 'organized'
  });
  await lib.updateLesson(lessonB.id, {
    notesMarkdown: '数学分析的极限定义使用邻域语言：对任意 ε>0，存在 δ>0，当 0<|x-x0|<δ 时 |f(x)-A|<ε。导数的差商极限在邻域语言下与高等数学中的定义等价，都是研究 Δy/Δx 当 Δx→0 时的变化。'
  });

  const planE1 = await lib.createExamPlan({
    title: '高数期末（合成）',
    date: localDate(10),
    kind: 'final',
    spaceIds: [spaceA.id],
    scopeText: '第一章 极限与证明',
    goal: '85 分以上',
    stage: 'outline'
  });
  await lib.updateLesson(lesson1.id, {
    notesMarkdown: '旧版标记一\\n\\n' + lessonLongNotes,
    draftMarkdown: '旧版标记一\\n\\n' + lessonLongNotes
  });
  await lib.generateExamSheet(planE1.id, 'outline', { useAi: true });
  await new Promise((r) => setTimeout(r, 30));
  await lib.updateLesson(lesson1.id, {
    notesMarkdown: '旧版标记二\\n\\n' + lessonLongNotes,
    draftMarkdown: '旧版标记二\\n\\n' + lessonLongNotes
  });
  await lib.generateExamSheet(planE1.id, 'outline', { useAi: true });
  await new Promise((r) => setTimeout(r, 30));
  await lib.updateLesson(lesson1.id, {
    notesMarkdown: lessonLongNotes,
    draftMarkdown: lessonLongNotes
  });

  const q1 = await lib.createQuestion({
    spaceId: spaceA.id,
    type: 'short_answer',
    prompt: '证明：若数列收敛，则其极限唯一。',
    answer: '假设 a_n→a 且 a_n→b，取 ε=|a-b|/2 推出矛盾。',
    explanation: '由三角不等式 |a-b| ≤ |a-a_n| + |a_n-b| 令 n→∞ 可得 a=b。',
    difficulty: 3
  });
  const q2 = await lib.createQuestion({
    spaceId: spaceA.id,
    type: 'short_answer',
    prompt: '用定义说明 f(x)=x^2 在 x0 处的导数为 2x0。',
    answer: '差商为 x+x0，令 x→x0 得 2x0。',
    explanation: '写出差商并约分。',
    difficulty: 2
  });
  const q3 = await lib.createQuestion({
    spaceId: spaceA.id,
    type: 'true_false',
    prompt: '判断：连续函数一定可导。',
    answer: 'false',
    explanation: '例如 |x| 在 0 处连续但不可导。',
    difficulty: 2
  });
  for (const q of [q1, q2, q3]) {
    await db.questionBank.update(q.id, { lessonId: lesson1.id });
  }
  await db.wrongQuestions.put({
    id: crypto.randomUUID(),
    spaceId: spaceA.id,
    questionId: q1.id,
    lastWrongAnswer: '没有写出取 ε 的步骤',
    correctAnswer: q1.answer,
    errorReason: '证明极限唯一性时不会取 ε=|a-b|/2',
    wrongCount: 2,
    consecutiveCorrect: 0,
    status: 'open',
    lastAttemptAt: now - 3600000,
    createdAt: now - 7200000,
    updatedAt: now - 3600000
  });
  await db.wrongQuestions.put({
    id: crypto.randomUUID(),
    spaceId: spaceA.id,
    questionId: q2.id,
    lastWrongAnswer: '差商约分错误',
    correctAnswer: q2.answer,
    errorReason: '差商化简不熟练',
    wrongCount: 1,
    consecutiveCorrect: 0,
    status: 'open',
    lastAttemptAt: now - 1800000,
    createdAt: now - 3600000,
    updatedAt: now - 1800000
  });

  const planE2 = await lib.createExamPlan({
    title: '多课程联考（合成）',
    date: localDate(15),
    kind: 'final',
    spaceIds: [spaceA.id, spaceB.id],
    scopeText: '极限与邻域',
    stage: 'outline'
  });
  await lib.generateExamSheet(planE2.id, 'outline', { useAi: false });

  return {
    spaceA: spaceA.id,
    spaceB: spaceB.id,
    matA: matA.id,
    matB: matB.id,
    matExam: matExam.id,
    lesson1: lesson1.id,
    sibling: sibling.id,
    lessonB: lessonB.id,
    planE1: planE1.id,
    planE2: planE2.id,
    questions: [q1.id, q2.id, q3.id],
    wrongCount: 2
  };
})()`;
