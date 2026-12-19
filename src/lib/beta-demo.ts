// Beta-only demo dataset: several courses, lessons, materials, knowledge points, tasks, exams,
// notes, memories, flashcards, inquiries and a sample English reading article, so most screens
// have realistic content to test against without setting everything up by hand.
import { db } from './db';
import { isBetaBuild } from './beta-env';
import { sha256Hex } from './study-utils';
import { countWords } from './text';
import {
  englishChanged,
  examplansChanged,
  examsChanged,
  flashcardsChanged,
  inquiriesChanged,
  knowledgeChanged,
  lessonsChanged,
  memoryChanged,
  notesChanged,
  plannerChanged,
  spacesChanged,
  timelineChanged
} from './events';
import type {
  ArticleSummary,
  BankQuestion,
  Block,
  BlockType,
  DiagnosticSession,
  ExamPlan,
  Flashcard,
  Inquiry,
  KnowledgeNote,
  KnowledgePoint,
  Lesson,
  LessonAsset,
  LessonMark,
  ListeningProgress,
  LongTermMemory,
  MaterialPage,
  MaterialSourceType,
  MaterialStudyStatus,
  MockExam,
  ReadingCapture,
  SrsState,
  StudySpace,
  StudyTask,
  TimelineEvent,
  WrongQuestion
} from './types';

export const BETA_DEMO_MARKER = 'beta-demo-seeded-v1';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function dateAt(offsetDays: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type DemoBlock = { type: BlockType; text: string };

type DemoArticleInput = {
  id: string;
  title: string;
  sourceType: MaterialSourceType;
  studyStatus: MaterialStudyStatus;
  progress: number;
  lastPage: number;
  createdAt: number;
  updatedAt: number;
  spaceId?: string;
  source?: string;
  siteName?: string;
  byline?: string;
  tags?: string[];
  pages: DemoBlock[][];
};

type DemoArticle = {
  summary: ArticleSummary;
  blocks: Block[];
  pages: MaterialPage[];
};

function makeArticle(input: DemoArticleInput): DemoArticle {
  const blocks = input.pages.flat().map((b) => ({ type: b.type, text: b.text }));
  const pages: MaterialPage[] = input.pages.map((page, index) => ({
    articleId: input.id,
    page: index + 1,
    text: page.map((b) => b.text).join('\n\n'),
    blocks: page.map((b) => ({ type: b.type, text: b.text }))
  }));
  const summary: ArticleSummary = {
    id: input.id,
    title: input.title,
    kind: 'text',
    source: input.source,
    siteName: input.siteName,
    byline: input.byline,
    wordCount: blocks.reduce((sum, b) => sum + countWords(b.text), 0),
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
    progress: input.progress,
    spaceId: input.spaceId,
    sourceType: input.sourceType,
    studyStatus: input.studyStatus,
    lastPage: input.lastPage,
    pageCount: pages.length,
    hasBlob: false
  };
  return { summary, blocks, pages };
}

function analysisLessonNotes(): string {
  return [
    '# 第1讲 数列极限与函数极限',
    '',
    '## 核心定义',
    '- 数列极限：$\\lim_{n\\to\\infty} a_n = A$，即 $\\forall \\varepsilon>0,\\ \\exists N,\\ \\forall n>N$，有 $|a_n-A|<\\varepsilon$。',
    '- 函数极限：$\\lim_{x\\to x_0}f(x)=A$，即 $\\forall \\varepsilon>0,\\ \\exists \\delta>0$，当 $0<|x-x_0|<\\delta$ 时 $|f(x)-A|<\\varepsilon$。',
    '',
    '## 常用方法',
    '- 夹逼定理：找到两个极限相同的数列夹住目标数列。',
    '- 单调有界定理：单调递增且有上界的数列必收敛。',
    '- 两个重要极限：$\\lim_{x\\to 0}\\frac{\\sin x}{x}=1$ 与 $\\lim_{x\\to\\infty}(1+\\frac{1}{x})^x=e$。',
    '',
    '## 易错提醒',
    '- 写 $\\varepsilon$-$N$ 证明时先固定 $\\varepsilon$，再寻找 $N$；$N$ 可以依赖 $\\varepsilon$，但不能再依赖 $n$。',
    '- 求函数极限时先判断是否为未定式，再决定等价无穷小、洛必达或泰勒展开。'
  ].join('\n');
}

function analysisLesson3Notes(): string {
  return [
    '# 第3讲 导数与微分中值定理',
    '',
    '## 导数与微分',
    '- $f\'(x_0)=\\lim_{\\Delta x\\to 0}\\frac{f(x_0+\\Delta x)-f(x_0)}{\\Delta x}$。',
    '- 可导必连续；连续不一定可导，例如 $f(x)=|x|$ 在 $x=0$ 处。',
    '',
    '## 三大中值定理',
    '### 罗尔定理',
    '若 $f$ 在 $[a,b]$ 上连续、在 $(a,b)$ 内可导，且 $f(a)=f(b)$，则存在 $\\xi\\in(a,b)$，使 $f\'(\\xi)=0$。',
    '',
    '### 拉格朗日中值定理',
    '$$f(b)-f(a)=f\'(\\xi)(b-a)$$',
    '',
    '### 柯西中值定理',
    '若 $g\'(x)\\neq 0$，则 $\\frac{f(b)-f(a)}{g(b)-g(a)}=\\frac{f\'(\\xi)}{g\'(\\xi)}$。',
    '',
    '## 易错点',
    '- 使用中值定理前必须逐条核对条件：闭区间连续、开区间可导。',
    '- 构造辅助函数是证明题的关键：把结论移项后寻找原函数。'
  ].join('\n');
}

function analysisLesson4Draft(): string {
  return [
    '# 第4讲 定积分与微积分基本定理（AI 草稿，待核对）',
    '',
    '## 定积分的定义',
    '- 分割、近似、求和、取极限。',
    '- 定积分的几何意义是曲边梯形的有向面积。',
    '',
    '## 微积分基本定理',
    '- 若 $f$ 在 $[a,b]$ 上连续，则 $F(x)=\\int_a^x f(t)dt$ 可导且 $F\'(x)=f(x)$。',
    '- 牛顿-莱布尼茨公式：$\\int_a^b f(x)dx=F(b)-F(a)$。',
    '',
    '## 待核对',
    '- 变上限积分求导时不要漏掉上限函数的导数。'
  ].join('\n');
}

function linearLesson1Notes(): string {
  return [
    '# 第1讲 行列式与矩阵运算',
    '',
    '## 行列式',
    '- 二阶与三阶行列式按对角线展开；高阶行列式用初等行变换化为上三角形。',
    '- 行列式性质：交换两行变号、某行乘 $k$ 行列式乘 $k$、某行加上另一行倍数行列式不变。',
    '',
    '## 矩阵运算',
    '- 矩阵乘法不满足交换律：$AB\\neq BA$。',
    '- 逆矩阵：$AA^{-1}=I$，可逆当且仅当 $|A|\\neq 0$。',
    '- 利用初等行变换求逆矩阵：$(A\\mid I)\\to(I\\mid A^{-1})$。',
    '',
    '## 易错点',
    '- 矩阵乘法要求左矩阵列数等于右矩阵行数。',
    '- $(AB)^{-1}=B^{-1}A^{-1}$，顺序要反过来。'
  ].join('\n');
}

function linearLesson2Draft(): string {
  return [
    '# 第2讲 矩阵的秩与线性方程组（AI 草稿，待核对）',
    '',
    '## 矩阵的秩',
    '- 秩 = 行阶梯形中非零行的行数。',
    '- 初等行变换不改变矩阵的秩。',
    '',
    '## 线性方程组解的结构',
    '- 齐次方程组 $Ax=0$ 有非零解当且仅当 $r(A)<n$，基础解系含有 $n-r(A)$ 个向量。',
    '- 非齐次方程组 $Ax=b$ 有解当且仅当 $r(A)=r(A,b)$。',
    '',
    '## 待核对',
    '- 基础解系个数的推导和自由变量个数之间的关系。'
  ].join('\n');
}

function probabilityLesson1Notes(): string {
  return [
    '# 第1讲 随机事件与概率',
    '',
    '## 事件运算',
    '- 并、交、差、对立事件；德摩根律：$\\overline{A\\cup B}=\\bar A\\cap\\bar B$。',
    '',
    '## 概率公理与性质',
    '- 非负性、规范性、可列可加性。',
    '- $P(A\\cup B)=P(A)+P(B)-P(A\\cap B)$。',
    '- $P(\\bar A)=1-P(A)$。',
    '',
    '## 古典概型与几何概型',
    '- 古典概型：有限样本点且等可能，$P(A)=\\frac{|A|}{|\\Omega|}$。',
    '- 几何概型：用长度、面积或体积之比计算概率。'
  ].join('\n');
}

function probabilityLesson2Draft(): string {
  return [
    '# 第2讲 条件概率与贝叶斯公式（AI 草稿，待核对）',
    '',
    '## 条件概率',
    '- $P(B\\mid A)=\\frac{P(AB)}{P(A)}$，其中 $P(A)>0$。',
    '- 乘法公式：$P(AB)=P(A)P(B\\mid A)$。',
    '',
    '## 全概率公式',
    '- 若 $B_1,\\dots,B_n$ 是样本空间的一个划分，则 $P(A)=\\sum_i P(B_i)P(A\\mid B_i)$。',
    '',
    '## 贝叶斯公式',
    '- $P(B_i\\mid A)=\\frac{P(B_i)P(A\\mid B_i)}{\\sum_j P(B_j)P(A\\mid B_j)}$。',
    '',
    '## 待核对',
    '- 如何从题目叙述中找到“原因”和“结果”，正确选取划分。'
  ].join('\n');
}

function analysisTextbookPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第1讲 实数与数列极限' },
      { type: 'p', text: '数列极限的 ε-N 定义：若对任意 ε > 0，都存在正整数 N，使得当 n > N 时，有 |a_n - A| < ε，则称数列 {a_n} 收敛于 A。ε 是任意给定的正数，N 依赖于 ε，但不依赖于 n。' },
      { type: 'p', text: '收敛数列具有唯一性、有界性和保号性；单调有界定理与夹逼定理是判断极限存在的两个基本工具。' },
      { type: 'li', text: '例题：证明 lim_{n→∞} (2n+1)/(3n-1) = 2/3。' },
      { type: 'li', text: '提示：先通分，再放大不等式，寻找只依赖 ε 的 N。' }
    ],
    [
      { type: 'h2', text: '第2讲 函数极限与连续性' },
      { type: 'p', text: '函数极限的 ε-δ 定义强调：对任意 ε > 0，存在 δ > 0，使得当 0 < |x - x0| < δ 时，|f(x) - A| < ε。' },
      { type: 'p', text: '函数在区间 I 上一致连续，是指对任意 ε > 0，存在只依赖于 ε 的 δ > 0，使得对任意 x, y ∈ I，只要 |x - y| < δ，就有 |f(x) - f(y)| < ε。这里同一个 δ 必须对所有 x 同时有效，这是和逐点连续的关键区别。' },
      { type: 'p', text: '闭区间上的连续函数必有界，并取得最大值与最小值；介值定理是零点存在定理的推广。' },
      { type: 'li', text: '反例：f(x)=1/x 在 (0,1) 上逐点连续，但不一致连续。' }
    ],
    [
      { type: 'h2', text: '第3讲 导数与微分中值定理' },
      { type: 'p', text: '导数定义：f\'(x0) = lim_{Δx→0} [f(x0+Δx)-f(x0)]/Δx。可导必连续，连续不一定可导。' },
      { type: 'p', text: '罗尔定理：若 f 在 [a,b] 上连续、在 (a,b) 内可导且 f(a)=f(b)，则存在 ξ∈(a,b)，使 f\'(ξ)=0。' },
      { type: 'p', text: '拉格朗日中值定理：f(b)-f(a)=f\'(ξ)(b-a)。柯西中值定理把两个函数的变化率联系起来，是洛必达法则的理论基础。' },
      { type: 'li', text: '思考：如何通过移项并寻找原函数来构造证明所需的辅助函数？' }
    ],
    [
      { type: 'h2', text: '第4讲 不定积分与定积分' },
      { type: 'p', text: '定积分是黎曼和的极限：∫_a^b f(x)dx = lim_{λ→0} Σ f(ξ_i)Δx_i。' },
      { type: 'p', text: '微积分基本定理：若 f 在 [a,b] 上连续，则 F(x)=∫_a^x f(t)dt 在 [a,b] 上可导，且 F\'(x)=f(x)；因此 ∫_a^b f(x)dx = F(b)-F(a)。' },
      { type: 'p', text: '变上限积分求导时要注意链式法则：d/dx ∫_a^{φ(x)} f(t)dt = f(φ(x))φ\'(x)。' },
      { type: 'li', text: '例题：计算 ∫_0^1 x e^{x^2} dx。' }
    ]
  ];
}

function analysisSlidesPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第4讲 定积分与微积分基本定理 · 课件' },
      { type: 'p', text: '本讲目标：理解定积分的黎曼和定义，掌握微积分基本定理，并能计算变上限积分的导数。' },
      { type: 'li', text: '定积分的四个步骤：分割 → 近似 → 求和 → 取极限。' }
    ],
    [
      { type: 'h2', text: '微积分基本定理' },
      { type: 'p', text: '第一基本定理：连续函数的变上限积分是其原函数。第二基本定理（牛顿-莱布尼茨公式）：∫_a^b f(x)dx = F(b)-F(a)。' },
      { type: 'li', text: '注意：使用公式前要检查 f 在区间上连续，并注意积分上下限的方向。' },
      { type: 'li', text: '变上限积分求导：d/dx ∫_a^{φ(x)} f(t)dt = f(φ(x))φ\'(x)。' }
    ],
    [
      { type: 'h2', text: '典型例题与课堂练习' },
      { type: 'p', text: '例 1：计算 d/dx ∫_1^{x^2} cos(t^2) dt。解：cos((x^2)^2) · 2x = 2x cos(x^4)。' },
      { type: 'p', text: '例 2：计算 ∫_0^1 (2x+1) dx。先求原函数 x^2+x，再代入上下限得到 2。' },
      { type: 'li', text: '课堂练习：∫_0^{π/2} sin x dx = 1。' }
    ]
  ];
}

function analysisExercisePages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '习题一：极限与连续' },
      { type: 'li', text: '1. 用 ε-N 定义证明 lim_{n→∞} (1/n) = 0。' },
      { type: 'li', text: '2. 求 lim_{x→0} (sin 2x)/x。' },
      { type: 'li', text: '3. 判断 f(x)=1/x 在 (0,1) 上是否一致连续，并说明理由。' },
      { type: 'li', text: '4. 叙述闭区间上连续函数的最值定理与介值定理。' }
    ],
    [
      { type: 'h2', text: '习题二：导数与中值定理' },
      { type: 'li', text: '5. 求 f(x)=x^3-3x 的单调区间与极值。' },
      { type: 'li', text: '6. 利用拉格朗日中值定理证明：当 x>0 时，ln(1+x) < x。' },
      { type: 'li', text: '7. 证明方程 x^3+x-1=0 在 (0,1) 内有且仅有一个实根。' }
    ],
    [
      { type: 'h2', text: '习题三：定积分（含参考答案）' },
      { type: 'li', text: '8. 计算 ∫_0^1 x e^{x^2} dx。答案：(e-1)/2。' },
      { type: 'p', text: '参考提示：第 2 题答案为 2；第 3 题不一致连续，取 ε=1，任意 δ>0 选取足够接近 0 的两点即可；第 7 题用零点定理和单调性。' }
    ]
  ];
}

function analysisReviewNotesPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '数学分析期中复习提纲' },
      { type: 'p', text: '重点一：极限定义与证明（ε-N、ε-δ），夹逼定理、单调有界定理。' },
      { type: 'p', text: '重点二：连续性与一致连续，闭区间上连续函数的性质。' }
    ],
    [
      { type: 'h2', text: '重点三与重点四' },
      { type: 'p', text: '重点三：导数定义、求导法则、罗尔/拉格朗日/柯西中值定理及辅助函数构造。' },
      { type: 'p', text: '重点四：不定积分与定积分、微积分基本定理、变上限积分求导、分部积分与换元法。' }
    ]
  ];
}

function linearTextbookPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第一章 行列式' },
      { type: 'p', text: '行列式是定义在方阵上的一个数，刻画矩阵对应的线性变换对体积的伸缩因子。二阶行列式 ad-bc，三阶及以上用初等行变换化为三角形行列式。' },
      { type: 'li', text: '性质：交换两行变号；某行乘 k 则行列式乘 k；某行加另一行的倍数，行列式不变。' }
    ],
    [
      { type: 'h2', text: '第二章 矩阵及其运算' },
      { type: 'p', text: '矩阵乘法满足结合律与分配律，但不满足交换律。方阵 A 可逆当且仅当 |A|≠0，此时 A^{-1} 满足 AA^{-1}=I。' },
      { type: 'p', text: '利用初等行变换求逆：(A | I) → (I | A^{-1})。注意 (AB)^{-1}=B^{-1}A^{-1}。' }
    ],
    [
      { type: 'h2', text: '第三章 矩阵的秩与线性方程组' },
      { type: 'p', text: '矩阵的秩是行阶梯形中非零行的个数，初等行变换不改变秩。齐次线性方程组 Ax=0 的基础解系含 n-r(A) 个向量。' },
      { type: 'p', text: '非齐次线性方程组 Ax=b 有解当且仅当 r(A)=r(A,b)；当 r(A)=r(A,b)=n 时有唯一解，当 r(A)=r(A,b)<n 时有无穷多解。' }
    ]
  ];
}

function linearSlidesPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第2讲 矩阵的秩与线性方程组 · 课件' },
      { type: 'p', text: '矩阵的秩：行秩 = 列秩 = 行阶梯形非零行数。求秩时只用初等行变换，不要混用列变换。' }
    ],
    [
      { type: 'h2', text: '解的结构' },
      { type: 'p', text: '齐次方程组 Ax=0 的解空间维数为 n-r(A)，基础解系就是该解空间的一组基。' },
      { type: 'p', text: '非齐次方程组 Ax=b 的通解 = 特解 + 对应齐次方程组的通解。' }
    ],
    [
      { type: 'h2', text: '典型例题' },
      { type: 'p', text: '例：求矩阵 A 的秩并讨论 λ 取何值时方程组有唯一解、无穷多解、无解。步骤：高斯消元 → 化为行阶梯形 → 比较 r(A) 与 r(A,b)。' },
      { type: 'li', text: '易错：只比较未知数个数 n 与秩，而忘记比较增广矩阵的秩。' }
    ]
  ];
}

function linearExercisePages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '线性代数习题（一）' },
      { type: 'li', text: '1. 计算三阶行列式 |1 2 3; 4 5 6; 7 8 9|。' },
      { type: 'li', text: '2. 设 A 为三阶可逆矩阵，证明 (A^T)^{-1}=(A^{-1})^T。' },
      { type: 'li', text: '3. 求矩阵 A 的秩，并写出其行阶梯形。' }
    ],
    [
      { type: 'h2', text: '线性代数习题（二）' },
      { type: 'li', text: '4. 讨论齐次线性方程组 Ax=0 基础解系所含向量的个数。' },
      { type: 'li', text: '5. 讨论非齐次线性方程组 Ax=b 的解的情况。' },
      { type: 'p', text: '参考答案要点：第 1 题行列式为 0；第 4 题基础解系向量个数为 n-r(A)；第 5 题先比较 r(A) 与 r(A,b)。' }
    ]
  ];
}

function probabilityTextbookPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第一章 随机事件与概率' },
      { type: 'p', text: '随机试验的样本空间 Ω 是所有可能结果的集合，事件是样本空间的子集。概率满足非负性、规范性和可列可加性。' },
      { type: 'p', text: '加法公式：P(A∪B)=P(A)+P(B)-P(A∩B)；对立事件：P(Ā)=1-P(A)。' }
    ],
    [
      { type: 'h2', text: '第二章 条件概率与独立性' },
      { type: 'p', text: '条件概率 P(B|A)=P(AB)/P(A)（P(A)>0）。乘法公式 P(AB)=P(A)P(B|A)。' },
      { type: 'p', text: '全概率公式：若 B_1,...,B_n 是样本空间的一个划分，则 P(A)=Σ P(B_i)P(A|B_i)。贝叶斯公式由结果反推原因。' },
      { type: 'p', text: '事件 A 与 B 独立当且仅当 P(AB)=P(A)P(B)；注意独立与互斥不是一回事。' }
    ],
    [
      { type: 'h2', text: '第三章 随机变量及其分布' },
      { type: 'p', text: '随机变量 X 是定义在样本空间上的实值函数。分布函数 F(x)=P(X≤x) 单调不减、右连续，且 F(-∞)=0，F(+∞)=1。' },
      { type: 'p', text: '常见分布：0-1 分布、二项分布 B(n,p)、泊松分布 P(λ)、均匀分布 U(a,b)、指数分布 E(λ)、正态分布 N(μ,σ²)。' },
      { type: 'p', text: '数学期望 E(X) 描述平均水平，方差 D(X)=E(X²)-[E(X)]² 描述波动程度。' }
    ]
  ];
}

function probabilitySlidesPages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '第2讲 条件概率与贝叶斯公式 · 课件' },
      { type: 'p', text: '条件概率是在已知事件 A 发生的条件下，事件 B 发生的概率：P(B|A)=P(AB)/P(A)。' }
    ],
    [
      { type: 'h2', text: '全概率与贝叶斯' },
      { type: 'p', text: '全概率公式用于“由原因推结果”；贝叶斯公式用于“由结果反推原因”。关键是找对样本空间的一个划分。' },
      { type: 'p', text: '贝叶斯公式：P(B_i|A)=P(B_i)P(A|B_i) / Σ_j P(B_j)P(A|B_j)。' }
    ],
    [
      { type: 'h2', text: '例题' },
      { type: 'p', text: '例：某工厂三条生产线分别生产 50%、30%、20% 的产品，次品率分别为 2%、3%、5%。任取一件为次品，求它来自第一条生产线的概率。' },
      { type: 'li', text: '先求 P(A)=0.5×0.02+0.3×0.03+0.2×0.05=0.029，再用贝叶斯公式得到 0.01/0.029≈0.3448。' }
    ]
  ];
}

function probabilityExercisePages(): DemoBlock[][] {
  return [
    [
      { type: 'h2', text: '概率论习题（一）' },
      { type: 'li', text: '1. 已知 P(A)=0.5，P(B)=0.4，P(A∩B)=0.2，求 P(A∪B) 与 P(B|A)。' },
      { type: 'li', text: '2. 写出贝叶斯公式，并说明各符号的含义。' },
      { type: 'li', text: '3. 判断：若 A 与 B 互斥，则 A 与 B 一定独立。' }
    ],
    [
      { type: 'h2', text: '概率论习题（二）' },
      { type: 'li', text: '4. 设 X~N(10,4)，求 P(X<10) 与 E(X)、D(X)。' },
      { type: 'li', text: '5. 简述分布函数的三个基本性质。' },
      { type: 'p', text: '参考答案要点：1. P(A∪B)=0.7，P(B|A)=0.4；3. 错误，互斥通常不独立；4. P(X<10)=0.5，E(X)=10，D(X)=4。' }
    ]
  ];
}

function englishReadingPages(): DemoBlock[][] {
  return [
    [
      { type: 'h1', text: 'The Quiet Discipline of Daily Review' },
      { type: 'p', text: 'Most students think of learning as a long march: read everything, highlight every page, and hope that effort will stay in memory. In practice, a calm and deliberate review routine does more for long-term recall than a single exhausting evening of rereading.' },
      { type: 'p', text: 'The reason lies in how memory works. Every time you retrieve an idea from your own mind, you strengthen the path that leads back to it. A short interval of retrieval—asking yourself what a chapter said before opening the book—turns a passive page into an active reconstruction.' }
    ],
    [
      { type: 'h2', text: 'Small intervals, large effects' },
      { type: 'p', text: 'Spaced review is not a trick for exams alone. It is a way to stay honest about what you actually know. When a concept returns after a day or two, the gaps become obvious, and you can repair them before they harden into misconceptions.' },
      { type: 'p', text: 'A useful habit is to end each study session by writing two questions in your own words. The next day, answer them without looking. This small act of persistence is far more useful than a neat summary copied from a slide.' }
    ],
    [
      { type: 'h2', text: 'From recognition to understanding' },
      { type: 'p', text: 'Recognizing a term on a page can feel like understanding, but recognition is only a first step. Try explaining the idea to a classmate, drawing a simple diagram, or connecting it to a problem you solved last week. Each new connection gives your future self another route back to the idea.' },
      { type: 'p', text: 'Over time, these small reviews create a steady sense of progress. You do not need to remember everything at once. You only need to return, again and again, with a little patience and a clear question in mind.' }
    ]
  ];
}

type BoardSpec = {
  id: string;
  lessonId: string;
  spaceId: string;
  name: string;
  takenAt: number;
  lines: string[];
  markdown: string;
  verified: boolean;
  uncertain?: string;
};

type SeedAsset = {
  asset: LessonAsset;
  object: { sha256: string; blob: ArrayBuffer; size: number; mime: string; refCount: number };
};

async function renderBoardPng(title: string, lines: string[]): Promise<ArrayBuffer | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const bg = ctx.createLinearGradient(0, 0, 960, 540);
  bg.addColorStop(0, '#203b34');
  bg.addColorStop(0.55, '#2c4b40');
  bg.addColorStop(1, '#1a302b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 540);
  const border = ctx.createLinearGradient(0, 0, 960, 0);
  border.addColorStop(0, '#b08d57');
  border.addColorStop(1, '#d7b57a');
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 944, 524);
  ctx.fillStyle = '#f4f1e8';
  ctx.font = 'bold 34px "Microsoft YaHei", "Noto Sans SC", sans-serif';
  ctx.fillText(title, 42, 78);
  ctx.strokeStyle = 'rgba(244,241,232,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 98);
  ctx.lineTo(918, 98);
  ctx.stroke();
  ctx.font = '24px "Microsoft YaHei", "Noto Sans SC", sans-serif';
  let y = 152;
  for (const line of lines) {
    ctx.fillStyle = '#f7f4ea';
    ctx.fillText(line, 46, y);
    y += 46;
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) return null;
  const bytes = await blob.arrayBuffer();
  return bytes.byteLength > 64 ? bytes : null;
}

async function makeBoardAsset(spec: BoardSpec): Promise<SeedAsset | null> {
  const bytes = await renderBoardPng(spec.name.replace(/\.[^.]+$/, ''), spec.lines);
  if (!bytes) return null;
  const sha256 = await sha256Hex(bytes);
  const name = spec.name;
  const mime = 'image/png';
  const asset: LessonAsset = {
    id: spec.id,
    lessonId: spec.lessonId,
    spaceId: spec.spaceId,
    kind: 'board',
    name,
    mime,
    size: bytes.byteLength,
    sha256,
    takenAt: spec.takenAt,
    text: spec.lines.join('\n'),
    recognizedMarkdown: spec.markdown,
    ...(spec.uncertain && spec.markdown.includes(spec.uncertain)
      ? {
          lowConfidence: [
            {
              start: spec.markdown.indexOf(spec.uncertain),
              end: spec.markdown.indexOf(spec.uncertain) + spec.uncertain.length,
              confidence: 0.58,
              note: '字迹较淡，公式下标可能需要核对'
            }
          ]
        }
      : {}),
    processState: 'done',
    verified: spec.verified,
    createdAt: spec.takenAt,
    updatedAt: spec.takenAt
  };
  return { asset, object: { sha256, blob: bytes, size: bytes.byteLength, mime, refCount: 1 } };
}

async function makeTranscriptAsset(
  id: string,
  lessonId: string,
  spaceId: string,
  name: string,
  text: string,
  createdAt: number
): Promise<SeedAsset> {
  const bytes = new TextEncoder().encode(text);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const sha256 = await sha256Hex(buffer);
  return {
    asset: {
      id,
      lessonId,
      spaceId,
      kind: 'transcript',
      name,
      mime: 'text/plain',
      size: buffer.byteLength,
      sha256,
      text,
      processState: 'done',
      verified: false,
      createdAt,
      updatedAt: createdAt
    },
    object: { sha256, blob: buffer, size: buffer.byteLength, mime: 'text/plain', refCount: 1 }
  };
}

function srsState(due: number, reviewed = false): SrsState {
  if (!reviewed) {
    return {
      due,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      state: 0
    };
  }
  return {
    due,
    stability: 4.6,
    difficulty: 5.1,
    elapsedDays: 1,
    scheduledDays: 3,
    reps: 2,
    lapses: 0,
    state: 2,
    lastReview: due - 3 * DAY
  };
}

const originals = import.meta.glob<string>('./beta-demo-pdf/*.pdf', {
  query: '?url', import: 'default', eager: true
});

// Also upgrade v1 demos without reseeding, restoring deleted items or replacing attached files.
async function attachDemoOriginals(): Promise<void> {
  const entries = Object.entries(originals);
  const ids = entries.map(([path]) => 'demo-article-' + path.split('/').pop()!.slice(0, -4));
  const summaries = await db.articleSummaries.bulkGet(ids);
  await Promise.all(entries.map(async ([, url], index) => {
    const summary = summaries[index];
    if (!summary || summary.deletedAt !== undefined || summary.hasBlob || summary.kind !== 'text') return;
    const response = await fetch(new URL(url, document.baseURI).href);
    if (!response.ok) return;
    const data = await response.arrayBuffer();
    if (new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-') return;
    const articleId = summary.id;
    const fileName = summary.title + '.pdf';
    await db.transaction('rw', db.articleSummaries, db.materialBlobs, async () => {
      const current = await db.articleSummaries.get(articleId);
      if (!current || current.deletedAt !== undefined || current.hasBlob || current.kind !== 'text' ||
          current.source !== summary.source || await db.materialBlobs.get(articleId)) return;
      await db.materialBlobs.add({
        articleId, fileName, mimeType: 'application/pdf', data, size: data.byteLength, updatedAt: Date.now()
      });
      await db.articleSummaries.update(articleId, { kind: 'pdf', hasBlob: true, source: fileName });
    });
  }));
}

/** Seeds the complete Beta demo dataset once, only in Beta builds. */
export async function ensureBetaDemoData(): Promise<boolean> {
  if (!isBetaBuild()) return false;
  if (typeof window === 'undefined') return false;
  const seeded = await seedBetaDemoData();
  await attachDemoOriginals();
  return seeded;
}

/** Internal entry used by the Beta seed and by tests. */
export async function seedBetaDemoData(): Promise<boolean> {
  if (await db.metadata.get(BETA_DEMO_MARKER)) return false;

  const now = Date.now();
  const ago = (days: number, hours = 0) => now - days * DAY - hours * HOUR;

  // ---------- Spaces ----------
  const spaceAnalysis: StudySpace = {
    id: 'demo-space-analysis',
    name: '数学分析（模拟）',
    category: 'math',
    description: '模拟课程：极限、连续、导数与中值定理、定积分，含课堂记录与期中备考。',
    targetScore: 90,
    examDate: dateAt(7),
    status: 'active',
    isFavorite: true,
    createdAt: ago(20),
    updatedAt: ago(0, 2)
  };
  const spaceLinear: StudySpace = {
    id: 'demo-space-linear',
    name: '线性代数（模拟）',
    category: 'math',
    description: '模拟课程：行列式、矩阵运算、矩阵的秩与线性方程组。',
    targetScore: 85,
    examDate: dateAt(3),
    status: 'active',
    isFavorite: false,
    createdAt: ago(18),
    updatedAt: ago(1)
  };
  const spaceProbability: StudySpace = {
    id: 'demo-space-probability',
    name: '概率论与数理统计（模拟）',
    category: 'math',
    description: '模拟课程：随机事件与概率、条件概率与贝叶斯公式、随机变量及其分布。',
    targetScore: 88,
    examDate: dateAt(18),
    status: 'active',
    isFavorite: false,
    createdAt: ago(15),
    updatedAt: ago(0, 5)
  };

  // ---------- Knowledge points ----------
  const kpRows: KnowledgePoint[] = [
    { id: 'demo-kp-analysis-limit', spaceId: spaceAnalysis.id, parentId: null, name: '数列与函数极限', description: 'ε-N / ε-δ 定义、收敛性质、夹逼定理与单调有界定理。', level: 1, masteryScore: 86, attemptCount: 6, correctCount: 5, createdAt: ago(20), updatedAt: ago(2) },
    { id: 'demo-kp-analysis-continuity', spaceId: spaceAnalysis.id, parentId: null, name: '函数的连续性与一致连续', description: '逐点连续与一致连续的区别，闭区间上连续函数的性质。', level: 1, masteryScore: 52, attemptCount: 4, correctCount: 2, createdAt: ago(19), updatedAt: ago(1) },
    { id: 'demo-kp-analysis-derivative', spaceId: spaceAnalysis.id, parentId: null, name: '导数与微分', description: '导数定义、求导法则、隐函数求导与高阶导数。', level: 1, masteryScore: 76, attemptCount: 5, correctCount: 4, createdAt: ago(18), updatedAt: ago(2) },
    { id: 'demo-kp-analysis-mvt', spaceId: spaceAnalysis.id, parentId: null, name: '微分中值定理', description: '罗尔、拉格朗日与柯西中值定理及辅助函数构造。', level: 1, masteryScore: 43, attemptCount: 5, correctCount: 2, createdAt: ago(16), updatedAt: ago(1) },
    { id: 'demo-kp-analysis-integral', spaceId: spaceAnalysis.id, parentId: null, name: '不定积分与定积分', description: '换元积分、分部积分、黎曼和与定积分性质。', level: 1, masteryScore: 64, attemptCount: 4, correctCount: 3, createdAt: ago(12), updatedAt: ago(0, 3) },
    { id: 'demo-kp-analysis-ftc', spaceId: spaceAnalysis.id, parentId: 'demo-kp-analysis-integral', name: '微积分基本定理', description: '变上限积分求导与牛顿-莱布尼茨公式。', level: 2, masteryScore: 34, attemptCount: 3, correctCount: 1, createdAt: ago(6), updatedAt: ago(0, 3) },
    { id: 'demo-kp-linear-determinant', spaceId: spaceLinear.id, parentId: null, name: '行列式', description: '行列式定义、性质与按行（列）展开。', level: 1, masteryScore: 82, attemptCount: 5, correctCount: 4, createdAt: ago(18), updatedAt: ago(3) },
    { id: 'demo-kp-linear-matrix', spaceId: spaceLinear.id, parentId: null, name: '矩阵运算与逆矩阵', description: '矩阵乘法、转置、逆矩阵与初等变换。', level: 1, masteryScore: 70, attemptCount: 4, correctCount: 3, createdAt: ago(18), updatedAt: ago(2) },
    { id: 'demo-kp-linear-rank', spaceId: spaceLinear.id, parentId: null, name: '矩阵的秩与线性方程组', description: '秩的计算、齐次与非齐次线性方程组解的结构。', level: 1, masteryScore: 48, attemptCount: 5, correctCount: 2, createdAt: ago(12), updatedAt: ago(1) },
    { id: 'demo-kp-linear-vector', spaceId: spaceLinear.id, parentId: null, name: '向量组的线性相关性', description: '线性组合、线性相关与极大无关组。', level: 1, masteryScore: 60, attemptCount: 3, correctCount: 2, createdAt: ago(10), updatedAt: ago(2) },
    { id: 'demo-kp-linear-eigen', spaceId: spaceLinear.id, parentId: null, name: '特征值与特征向量', description: '特征值定义、特征多项式与相似对角化。', level: 1, masteryScore: 25, attemptCount: 2, correctCount: 1, createdAt: ago(8), updatedAt: ago(1) },
    { id: 'demo-kp-prob-event', spaceId: spaceProbability.id, parentId: null, name: '随机事件与概率', description: '事件运算、概率性质、古典概型与几何概型。', level: 1, masteryScore: 84, attemptCount: 4, correctCount: 4, createdAt: ago(15), updatedAt: ago(3) },
    { id: 'demo-kp-prob-conditional', spaceId: spaceProbability.id, parentId: null, name: '条件概率与贝叶斯公式', description: '条件概率、乘法公式、全概率公式与贝叶斯公式。', level: 1, masteryScore: 51, attemptCount: 4, correctCount: 2, createdAt: ago(12), updatedAt: ago(1) },
    { id: 'demo-kp-prob-randomvar', spaceId: spaceProbability.id, parentId: null, name: '随机变量及其分布', description: '分布函数、离散型与连续型随机变量、常见分布。', level: 1, masteryScore: 68, attemptCount: 5, correctCount: 3, createdAt: ago(10), updatedAt: ago(1) },
    { id: 'demo-kp-prob-expectation', spaceId: spaceProbability.id, parentId: null, name: '数学期望与方差', description: '期望、方差、协方差及其性质。', level: 1, masteryScore: 40, attemptCount: 4, correctCount: 2, createdAt: ago(7), updatedAt: ago(0, 4) },
    { id: 'demo-kp-prob-limit', spaceId: spaceProbability.id, parentId: null, name: '大数定律与中心极限定理', description: '切比雪夫不等式、大数定律与中心极限定理。', level: 1, masteryScore: 20, attemptCount: 1, correctCount: 0, createdAt: ago(4), updatedAt: ago(0, 4) }
  ];

  // ---------- Articles / course materials ----------
  const articleInputs: DemoArticleInput[] = [
    {
      id: 'demo-article-analysis-textbook',
      title: '数学分析 · 第1–4讲教材精读',
      sourceType: 'textbook',
      studyStatus: 'in_progress',
      progress: 0.45,
      lastPage: 2,
      createdAt: ago(16),
      updatedAt: ago(1),
      spaceId: spaceAnalysis.id,
      source: '数学分析模拟教材.pdf',
      siteName: '模拟教材',
      byline: '数学分析课程组（模拟）',
      pages: analysisTextbookPages()
    },
    {
      id: 'demo-article-analysis-slides',
      title: '数学分析 · 第4讲 定积分与微积分基本定理（课件）',
      sourceType: 'slides',
      studyStatus: 'completed',
      progress: 1,
      lastPage: 3,
      createdAt: ago(5),
      updatedAt: ago(0, 4),
      spaceId: spaceAnalysis.id,
      source: '第4讲_定积分与微积分基本定理.pptx',
      siteName: '课堂课件',
      pages: analysisSlidesPages()
    },
    {
      id: 'demo-article-analysis-exercise',
      title: '数学分析 · 极限与中值定理习题（含参考答案）',
      sourceType: 'exercise',
      studyStatus: 'in_progress',
      progress: 0.3,
      lastPage: 1,
      createdAt: ago(7),
      updatedAt: ago(0, 2),
      spaceId: spaceAnalysis.id,
      source: '数学分析习题册.docx',
      siteName: '习题资料',
      pages: analysisExercisePages()
    },
    {
      id: 'demo-article-analysis-notes',
      title: '数学分析 · 期中复习提纲（模拟）',
      sourceType: 'notes',
      studyStatus: 'completed',
      progress: 1,
      lastPage: 2,
      createdAt: ago(4),
      updatedAt: ago(0, 3),
      spaceId: spaceAnalysis.id,
      source: '数学分析_期中复习提纲.md',
      siteName: '复习笔记',
      pages: analysisReviewNotesPages()
    },
    {
      id: 'demo-article-linear-textbook',
      title: '线性代数 · 行列式、矩阵与线性方程组',
      sourceType: 'textbook',
      studyStatus: 'in_progress',
      progress: 0.4,
      lastPage: 1,
      createdAt: ago(14),
      updatedAt: ago(1),
      spaceId: spaceLinear.id,
      source: '线性代数模拟教材.pdf',
      siteName: '模拟教材',
      pages: linearTextbookPages()
    },
    {
      id: 'demo-article-linear-slides',
      title: '线性代数 · 第2讲 矩阵的秩与线性方程组（课件）',
      sourceType: 'slides',
      studyStatus: 'completed',
      progress: 1,
      lastPage: 3,
      createdAt: ago(8),
      updatedAt: ago(1),
      spaceId: spaceLinear.id,
      source: '第2讲_矩阵的秩与线性方程组.pptx',
      siteName: '课堂课件',
      pages: linearSlidesPages()
    },
    {
      id: 'demo-article-linear-exercise',
      title: '线性代数 · 行列式与矩阵习题',
      sourceType: 'exercise',
      studyStatus: 'not_started',
      progress: 0,
      lastPage: 1,
      createdAt: ago(8),
      updatedAt: ago(8),
      spaceId: spaceLinear.id,
      source: '线性代数习题册.docx',
      siteName: '习题资料',
      pages: linearExercisePages()
    },
    {
      id: 'demo-article-prob-textbook',
      title: '概率论与数理统计 · 概率基础与随机变量',
      sourceType: 'textbook',
      studyStatus: 'in_progress',
      progress: 0.3,
      lastPage: 1,
      createdAt: ago(12),
      updatedAt: ago(1),
      spaceId: spaceProbability.id,
      source: '概率论与数理统计模拟教材.pdf',
      siteName: '模拟教材',
      pages: probabilityTextbookPages()
    },
    {
      id: 'demo-article-prob-slides',
      title: '概率论与数理统计 · 第2讲 条件概率与贝叶斯公式（课件）',
      sourceType: 'slides',
      studyStatus: 'in_progress',
      progress: 0.6,
      lastPage: 2,
      createdAt: ago(4),
      updatedAt: ago(0, 5),
      spaceId: spaceProbability.id,
      source: '第2讲_条件概率与贝叶斯公式.pptx',
      siteName: '课堂课件',
      pages: probabilitySlidesPages()
    },
    {
      id: 'demo-article-prob-exercise',
      title: '概率论与数理统计 · 条件概率与随机变量习题',
      sourceType: 'exercise',
      studyStatus: 'not_started',
      progress: 0,
      lastPage: 1,
      createdAt: ago(4),
      updatedAt: ago(4),
      spaceId: spaceProbability.id,
      source: '概率论习题册.docx',
      siteName: '习题资料',
      pages: probabilityExercisePages()
    },
    {
      id: 'demo-article-english-reading',
      title: 'The Quiet Discipline of Daily Review',
      sourceType: 'article',
      studyStatus: 'in_progress',
      progress: 0.35,
      lastPage: 1,
      createdAt: ago(2),
      updatedAt: ago(0, 2),
      source: 'https://example.invalid/demo/daily-review',
      siteName: 'Learning OS Demo',
      byline: 'Demo Essay',
      pages: englishReadingPages()
    }
  ];
  const articles = articleInputs.map(makeArticle);

  // ---------- Lessons ----------
  const lessons: Lesson[] = [
    {
      id: 'demo-lesson-analysis-1', spaceId: spaceAnalysis.id, title: '第1讲 数列极限与函数极限', index: 1,
      date: dateAt(-10), status: 'organized', articleIds: ['demo-article-analysis-textbook'],
      notesMarkdown: analysisLessonNotes(), createdAt: ago(10), updatedAt: ago(9)
    },
    {
      id: 'demo-lesson-analysis-2', spaceId: spaceAnalysis.id, title: '第2讲 连续性与一致连续', index: 2,
      date: dateAt(-6), status: 'pending', articleIds: ['demo-article-analysis-textbook'],
      draftMarkdown: '# 第2讲 连续性与一致连续（AI 草稿，待核对）\n\n- 一致连续要求 δ 只依赖 ε，对所有 x 同时成立。\n- 闭区间上连续函数一定一致连续。\n- 待核对：反例 f(x)=1/x 在 (0,1) 上不一致连续。',
      createdAt: ago(6), updatedAt: ago(5)
    },
    {
      id: 'demo-lesson-analysis-3', spaceId: spaceAnalysis.id, title: '第3讲 导数与微分中值定理', index: 3,
      date: dateAt(-2), status: 'organized', articleIds: ['demo-article-analysis-textbook', 'demo-article-analysis-exercise'],
      notesMarkdown: analysisLesson3Notes(), createdAt: ago(2), updatedAt: ago(1)
    },
    {
      id: 'demo-lesson-analysis-4', spaceId: spaceAnalysis.id, title: '第4讲 定积分与微积分基本定理', index: 4,
      date: dateAt(0), status: 'live', articleIds: ['demo-article-analysis-slides', 'demo-article-analysis-textbook'],
      draftMarkdown: analysisLesson4Draft(), createdAt: ago(0, 2), updatedAt: ago(0, 1)
    },
    {
      id: 'demo-lesson-linear-1', spaceId: spaceLinear.id, title: '第1讲 行列式与矩阵运算', index: 1,
      date: dateAt(-9), status: 'organized', articleIds: ['demo-article-linear-textbook'],
      notesMarkdown: linearLesson1Notes(), createdAt: ago(9), updatedAt: ago(8)
    },
    {
      id: 'demo-lesson-linear-2', spaceId: spaceLinear.id, title: '第2讲 矩阵的秩与线性方程组', index: 2,
      date: dateAt(-1), status: 'pending', articleIds: ['demo-article-linear-slides', 'demo-article-linear-textbook'],
      draftMarkdown: linearLesson2Draft(), createdAt: ago(1), updatedAt: ago(0, 8)
    },
    {
      id: 'demo-lesson-prob-1', spaceId: spaceProbability.id, title: '第1讲 随机事件与概率', index: 1,
      date: dateAt(-8), status: 'organized', articleIds: ['demo-article-prob-textbook'],
      notesMarkdown: probabilityLesson1Notes(), createdAt: ago(8), updatedAt: ago(7)
    },
    {
      id: 'demo-lesson-prob-2', spaceId: spaceProbability.id, title: '第2讲 条件概率与贝叶斯公式', index: 2,
      date: dateAt(-3), status: 'pending', articleIds: ['demo-article-prob-slides', 'demo-article-prob-textbook'],
      draftMarkdown: probabilityLesson2Draft(), createdAt: ago(3), updatedAt: ago(2)
    }
  ];

  // ---------- Lesson assets (board images + transcripts) ----------
  const boardSpecs: BoardSpec[] = [
    {
      id: 'demo-asset-analysis-1-board', lessonId: 'demo-lesson-analysis-1', spaceId: spaceAnalysis.id,
      name: '第1讲_板书_极限定义.png', takenAt: ago(10, -0), verified: true,
      lines: ['数列极限 ε-N 定义', '∀ ε > 0, ∃ N, ∀ n > N, |a_n - A| < ε', '夹逼定理：a_n ≤ b_n ≤ c_n', '单调有界 ⇒ 收敛'],
      markdown: '## 数列极限的 ε-N 定义\n\n$$\\lim_{n\\to\\infty} a_n=A \\iff \\forall\\varepsilon>0,\\ \\exists N,\\ \\forall n>N,\\ |a_n-A|<\\varepsilon$$\n\n- 夹逼定理\n- 单调有界定理'
    },
    {
      id: 'demo-asset-analysis-2-board', lessonId: 'demo-lesson-analysis-2', spaceId: spaceAnalysis.id,
      name: '第2讲_板书_一致连续.png', takenAt: ago(6), verified: false, uncertain: 'δ 只依赖 ε',
      lines: ['一致连续', '∀ ε > 0, ∃ δ > 0 (只依赖 ε)', '∀ x, y ∈ I, |x-y| < δ ⇒ |f(x)-f(y)| < ε', '反例：f(x)=1/x 在 (0,1)'],
      markdown: '## 一致连续\n\n- 一致连续：δ 只依赖 ε，对所有 x 同时有效。\n- 逐点连续：δ 可以依赖 x 和 ε。\n- 闭区间上连续 ⇒ 一致连续（康托尔定理）。'
    },
    {
      id: 'demo-asset-analysis-3-board', lessonId: 'demo-lesson-analysis-3', spaceId: spaceAnalysis.id,
      name: '第3讲_板书_中值定理.png', takenAt: ago(2), verified: true,
      lines: ['三大中值定理', '罗尔：f(a)=f(b) ⇒ f′(ξ)=0', '拉格朗日：f(b)-f(a)=f′(ξ)(b-a)', '柯西：f′(ξ)/g′(ξ) = [f(b)-f(a)]/[g(b)-g(a)]'],
      markdown: '## 微分中值定理\n\n### 罗尔定理\n若 $f$ 在 $[a,b]$ 连续、在 $(a,b)$ 可导且 $f(a)=f(b)$，则存在 $\\xi$ 使 $f\'(\\xi)=0$。\n\n### 拉格朗日中值定理\n$f(b)-f(a)=f\'(\\xi)(b-a)$。'
    },
    {
      id: 'demo-asset-analysis-4-board', lessonId: 'demo-lesson-analysis-4', spaceId: spaceAnalysis.id,
      name: '第4讲_板书_变上限积分.png', takenAt: ago(0, 1), verified: false, uncertain: 'φ′(x)',
      lines: ['微积分基本定理', 'F(x)=∫_a^x f(t)dt', 'F′(x)=f(x)', 'd/dx ∫_a^{φ(x)} f(t)dt = f(φ(x)) φ′(x)'],
      markdown: '## 微积分基本定理\n\n- $F(x)=\\int_a^x f(t)\\,dt$，则 $F\'(x)=f(x)$。\n- 变上限积分求导：$\\frac{d}{dx}\\int_a^{\\varphi(x)}f(t)\\,dt=f(\\varphi(x))\\varphi\'(x)$。'
    },
    {
      id: 'demo-asset-linear-1-board', lessonId: 'demo-lesson-linear-1', spaceId: spaceLinear.id,
      name: '第1讲_板书_行列式与逆矩阵.png', takenAt: ago(9), verified: true,
      lines: ['行列式与逆矩阵', '|A| ≠ 0 ⇔ A 可逆', '(A|I) → (I|A⁻¹)', '(AB)⁻¹ = B⁻¹A⁻¹'],
      markdown: '## 行列式与逆矩阵\n\n- 交换两行，行列式变号。\n- $|A|\\neq 0 \\iff A$ 可逆。\n- 初等行变换求逆：$(A\\mid I)\\to(I\\mid A^{-1})$。'
    },
    {
      id: 'demo-asset-linear-2-board', lessonId: 'demo-lesson-linear-2', spaceId: spaceLinear.id,
      name: '第2讲_板书_秩与方程组.png', takenAt: ago(1), verified: false, uncertain: 'n-r(A)',
      lines: ['矩阵的秩与线性方程组', '秩 = 行阶梯形非零行数', 'Ax=0：基础解系 n-r(A) 个向量', 'Ax=b：有解 ⇔ r(A)=r(A,b)'],
      markdown: '## 矩阵的秩与线性方程组\n\n- 齐次方程组 $Ax=0$ 的基础解系含 $n-r(A)$ 个向量。\n- 非齐次方程组 $Ax=b$ 有解当且仅当 $r(A)=r(A,b)$。'
    },
    {
      id: 'demo-asset-prob-1-board', lessonId: 'demo-lesson-prob-1', spaceId: spaceProbability.id,
      name: '第1讲_板书_事件与概率.png', takenAt: ago(8), verified: true,
      lines: ['随机事件与概率', 'P(A∪B)=P(A)+P(B)-P(A∩B)', 'P(Ā)=1-P(A)', '古典概型 P(A)=|A|/|Ω|'],
      markdown: '## 随机事件与概率\n\n- 加法公式：$P(A\\cup B)=P(A)+P(B)-P(A\\cap B)$。\n- 对立事件：$P(\\bar A)=1-P(A)$。'
    },
    {
      id: 'demo-asset-prob-2-board', lessonId: 'demo-lesson-prob-2', spaceId: spaceProbability.id,
      name: '第2讲_板书_贝叶斯公式.png', takenAt: ago(3), verified: false, uncertain: 'Σ P(B_j)P(A|B_j)',
      lines: ['条件概率与贝叶斯公式', 'P(B|A)=P(AB)/P(A)', '全概率：P(A)=Σ P(B_i)P(A|B_i)', '贝叶斯：P(B_i|A)=P(B_i)P(A|B_i)/Σ P(B_j)P(A|B_j)'],
      markdown: '## 条件概率与贝叶斯公式\n\n- $P(B\\mid A)=\\frac{P(AB)}{P(A)}$。\n- 全概率：$P(A)=\\sum_i P(B_i)P(A\\mid B_i)$。\n- 贝叶斯：$P(B_i\\mid A)=\\frac{P(B_i)P(A\\mid B_i)}{\\sum_j P(B_j)P(A\\mid B_j)}$。'
    }
  ];
  const assets: SeedAsset[] = [];
  for (const spec of boardSpecs) {
    const asset = await makeBoardAsset(spec).catch(() => null);
    if (asset) assets.push(asset);
  }
  const transcripts: Array<[string, string, string, string, string, number]> = [
    ['demo-asset-analysis-1-transcript', 'demo-lesson-analysis-1', spaceAnalysis.id, '第1讲_课堂转写.txt',
      '老师：今天我们复习数列极限的 ε-N 定义。注意 ε 是任意给定的，N 依赖于 ε。接下来用夹逼定理证明两个重要极限，并说明单调有界定理的使用条件。课后请完成习题册第 1 到 4 题。', ago(10)],
    ['demo-asset-analysis-2-transcript', 'demo-lesson-analysis-2', spaceAnalysis.id, '第2讲_课堂转写.txt',
      '老师：逐点连续是固定一点找 δ，而一致连续是在整个区间上找一个统一的 δ。大家要特别注意“δ 只依赖 ε”这句话。反例 f(x)=1/x 在 (0,1) 上不一致连续。', ago(6)],
    ['demo-asset-linear-1-transcript', 'demo-lesson-linear-1', spaceLinear.id, '第1讲_课堂转写.txt',
      '老师：行列式交换两行变号，某行加另一行倍数不变。矩阵乘法不满足交换律，求逆矩阵时用初等行变换把 (A|I) 化成 (I|A^{-1})。', ago(9)],
    ['demo-asset-prob-1-transcript', 'demo-lesson-prob-1', spaceProbability.id, '第1讲_课堂转写.txt',
      '老师：事件的运算满足德摩根律。概率的加法公式记得减去交集。古典概型要求样本点有限且等可能。', ago(8)]
  ];
  for (const [id, lessonId, spaceId, name, text, createdAt] of transcripts) {
    assets.push(await makeTranscriptAsset(id, lessonId, spaceId, name, text, createdAt));
  }

  // ---------- Lesson marks ----------
  const marks: LessonMark[] = [
    { id: 'demo-mark-analysis-1-important', lessonId: 'demo-lesson-analysis-1', spaceId: spaceAnalysis.id, kind: 'important', text: 'ε-N 语言先固定 ε，再寻找 N', resolved: true, createdAt: ago(10), updatedAt: ago(9) },
    { id: 'demo-mark-analysis-1-revisit', lessonId: 'demo-lesson-analysis-1', spaceId: spaceAnalysis.id, kind: 'revisit', text: '海涅定理（归结原则）的证明思路', resolved: false, createdAt: ago(10), updatedAt: ago(10) },
    { id: 'demo-mark-analysis-2-confused', lessonId: 'demo-lesson-analysis-2', spaceId: spaceAnalysis.id, kind: 'confused', text: '逐点连续与一致连续的 δ 依赖关系', resolved: false, createdAt: ago(6), updatedAt: ago(6) },
    { id: 'demo-mark-analysis-2-important', lessonId: 'demo-lesson-analysis-2', spaceId: spaceAnalysis.id, kind: 'important', text: '闭区间上连续函数必一致连续', resolved: true, createdAt: ago(6), updatedAt: ago(5) },
    { id: 'demo-mark-analysis-3-revisit', lessonId: 'demo-lesson-analysis-3', spaceId: spaceAnalysis.id, kind: 'revisit', text: '柯西中值定理辅助函数的构造方法', resolved: false, createdAt: ago(2), updatedAt: ago(2) },
    { id: 'demo-mark-analysis-4-confused', lessonId: 'demo-lesson-analysis-4', spaceId: spaceAnalysis.id, kind: 'confused', text: '变上限积分求导时链式法则容易漏乘 φ′(x)', resolved: false, createdAt: ago(0, 1), updatedAt: ago(0, 1) },
    { id: 'demo-mark-linear-1-important', lessonId: 'demo-lesson-linear-1', spaceId: spaceLinear.id, kind: 'important', text: '初等行变换不改变矩阵的秩', resolved: true, createdAt: ago(9), updatedAt: ago(8) },
    { id: 'demo-mark-linear-2-confused', lessonId: 'demo-lesson-linear-2', spaceId: spaceLinear.id, kind: 'confused', text: '基础解系个数为什么是 n-r(A)', resolved: false, createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-mark-linear-2-revisit', lessonId: 'demo-lesson-linear-2', spaceId: spaceLinear.id, kind: 'revisit', text: '比较 r(A) 与 r(A,b) 判断解的情况', resolved: false, createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-mark-prob-1-important', lessonId: 'demo-lesson-prob-1', spaceId: spaceProbability.id, kind: 'important', text: '加法公式不要忘记减去 P(A∩B)', resolved: true, createdAt: ago(8), updatedAt: ago(7) },
    { id: 'demo-mark-prob-2-confused', lessonId: 'demo-lesson-prob-2', spaceId: spaceProbability.id, kind: 'confused', text: '贝叶斯公式里如何选取样本空间的划分', resolved: false, createdAt: ago(3), updatedAt: ago(3) }
  ];

  // ---------- Inquiries ----------
  const inquiries: Inquiry[] = [
    { id: 'demo-inquiry-analysis-1', text: '为什么一致连续要求 δ 对所有 x 统一有效？逐点连续和它的差别在哪里？', excerpt: '函数在区间 I 上一致连续，是指对任意 ε > 0，存在只依赖于 ε 的 δ > 0……', source: 'lesson', spaceId: spaceAnalysis.id, lessonId: 'demo-lesson-analysis-2', articleId: 'demo-article-analysis-textbook', page: 2, thinkingMode: 'deep', status: 'open', gapKind: 'misconception', gapSource: 'user', tags: ['模拟', '连续'], createdAt: ago(5), updatedAt: ago(5) },
    { id: 'demo-inquiry-analysis-2', text: '柯西中值定理的辅助函数是怎么构造出来的？', excerpt: '柯西中值定理把两个函数的变化率联系起来，是洛必达法则的理论基础。', source: 'lesson', spaceId: spaceAnalysis.id, lessonId: 'demo-lesson-analysis-3', articleId: 'demo-article-analysis-textbook', page: 3, thinkingMode: 'deep', status: 'open', gapKind: 'reasoning_gap', gapSource: 'user', tags: ['模拟', '中值定理'], createdAt: ago(2), updatedAt: ago(2) },
    { id: 'demo-inquiry-analysis-3', text: '闭区间上连续函数为什么一定能取到最大值和最小值？', excerpt: '闭区间上的连续函数必有界，并取得最大值与最小值。', source: 'reader', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', page: 2, thinkingMode: 'deep', status: 'understood', gapKind: 'concept_missing', gapSource: 'user', tags: ['模拟'], createdAt: ago(7), updatedAt: ago(6), resolvedAt: ago(6) },
    { id: 'demo-inquiry-linear-1', text: '齐次线性方程组的基础解系为什么有 n-r(A) 个向量？', excerpt: '齐次线性方程组 Ax=0 的基础解系含 n-r(A) 个向量。', source: 'lesson', spaceId: spaceLinear.id, lessonId: 'demo-lesson-linear-2', articleId: 'demo-article-linear-textbook', page: 3, thinkingMode: 'deep', status: 'open', gapKind: 'reasoning_gap', gapSource: 'user', tags: ['模拟', '秩'], createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-inquiry-prob-1', text: '贝叶斯公式里分母的全概率展开总是想不到，怎么判断该用哪个划分？', excerpt: '贝叶斯公式由结果反推原因。', source: 'lesson', spaceId: spaceProbability.id, lessonId: 'demo-lesson-prob-2', articleId: 'demo-article-prob-textbook', page: 2, thinkingMode: 'deep', status: 'open', gapKind: 'reasoning_gap', gapSource: 'user', tags: ['模拟', '贝叶斯'], createdAt: ago(3), updatedAt: ago(3) },
    { id: 'demo-inquiry-prob-2', text: '条件概率和独立性能不能同时成立？', excerpt: '事件 A 与 B 独立当且仅当 P(AB)=P(A)P(B)。', source: 'reader', spaceId: spaceProbability.id, articleId: 'demo-article-prob-textbook', page: 2, thinkingMode: 'explore', status: 'verified', gapKind: 'curiosity', gapSource: 'ai', tags: ['模拟'], createdAt: ago(4), updatedAt: ago(3), resolvedAt: ago(3) }
  ];

  // ---------- Notes ----------
  const notes: KnowledgeNote[] = [
    {
      id: 'demo-note-analysis-mvt', layer: 'knowledge', title: '微分中值定理：条件、结论与辅助函数',
      markdown: '# 微分中值定理\n\n- **罗尔定理**：$f(a)=f(b)$ 时存在 $f\'(\\xi)=0$。\n- **拉格朗日中值定理**：$f(b)-f(a)=f\'(\\xi)(b-a)$。\n- **柯西中值定理**：$\\frac{f(b)-f(a)}{g(b)-g(a)}=\\frac{f\'(\\xi)}{g\'(\\xi)}$。\n\n构造辅助函数的关键：把结论移项，寻找其原函数。',
      spaceId: spaceAnalysis.id, lessonId: 'demo-lesson-analysis-3',
      sources: [{ type: 'lesson', id: 'demo-lesson-analysis-3', label: '第3讲 导数与微分中值定理' }],
      links: ['demo-note-analysis-ftc'], path: 'courses/数学分析（模拟）/微分中值定理.md',
      userEdited: true, createdAt: ago(2), updatedAt: ago(1)
    },
    {
      id: 'demo-note-analysis-ftc', layer: 'knowledge', title: '微积分基本定理与变上限积分',
      markdown: '# 微积分基本定理\n\n若 $f$ 在 $[a,b]$ 上连续，则 $F(x)=\\int_a^x f(t)dt$ 可导且 $F\'(x)=f(x)$。\n\n变上限积分求导注意链式法则：$\\frac{d}{dx}\\int_a^{\\varphi(x)}f(t)dt=f(\\varphi(x))\\varphi\'(x)$。\n\n与 [[微分中值定理]] 一起构成期中重点。',
      spaceId: spaceAnalysis.id, lessonId: 'demo-lesson-analysis-4',
      sources: [{ type: 'lesson', id: 'demo-lesson-analysis-4', label: '第4讲 定积分与微积分基本定理' }],
      links: ['demo-note-analysis-mvt'], path: 'courses/数学分析（模拟）/微积分基本定理.md',
      userEdited: true, createdAt: ago(0, 4), updatedAt: ago(0, 3)
    },
    {
      id: 'demo-note-linear-rank', layer: 'knowledge', title: '矩阵的秩与线性方程组解的结构',
      markdown: '# 矩阵的秩与线性方程组\n\n- 齐次方程组 $Ax=0$：基础解系有 $n-r(A)$ 个向量。\n- 非齐次方程组 $Ax=b$：有解 $\\iff r(A)=r(A,b)$。\n- 通解 = 特解 + 对应齐次通解。',
      spaceId: spaceLinear.id, lessonId: 'demo-lesson-linear-2',
      sources: [{ type: 'lesson', id: 'demo-lesson-linear-2', label: '第2讲 矩阵的秩与线性方程组' }],
      links: [], path: 'courses/线性代数（模拟）/矩阵的秩与线性方程组.md',
      userEdited: true, createdAt: ago(1), updatedAt: ago(0, 8)
    },
    {
      id: 'demo-note-prob-conditional', layer: 'knowledge', title: '条件概率、全概率与贝叶斯公式',
      markdown: '# 条件概率与贝叶斯公式\n\n- $P(B\\mid A)=\\frac{P(AB)}{P(A)}$。\n- 全概率：由原因推结果。\n- 贝叶斯：由结果反推原因。\n\n易错点：独立与互斥不是一回事。',
      spaceId: spaceProbability.id, lessonId: 'demo-lesson-prob-2',
      sources: [{ type: 'lesson', id: 'demo-lesson-prob-2', label: '第2讲 条件概率与贝叶斯公式' }],
      links: [], path: 'courses/概率论与数理统计（模拟）/条件概率与贝叶斯公式.md',
      userEdited: true, createdAt: ago(3), updatedAt: ago(2)
    }
  ];

  // ---------- Tasks ----------
  const tasks: StudyTask[] = [
    { id: 'demo-task-analysis-1', spaceId: spaceAnalysis.id, title: '复习第4讲：变上限积分求导例题', description: '重做课件例 1 与例 2，检查链式法则。', priority: 1, estimatedMinutes: 25, dueDate: dateAt(0), status: 'todo', sourceType: 'manual', knowledgePointId: 'demo-kp-analysis-ftc', articleId: 'demo-article-analysis-slides', createdAt: ago(2), updatedAt: ago(0, 2) },
    { id: 'demo-task-analysis-2', spaceId: spaceAnalysis.id, title: '完成极限与中值定理习题第 1–8 题', description: '做完核对参考答案，把错题加入错题本。', priority: 1, estimatedMinutes: 45, dueDate: dateAt(-1), status: 'doing', sourceType: 'manual', articleId: 'demo-article-analysis-exercise', createdAt: ago(5), updatedAt: ago(1) },
    { id: 'demo-task-analysis-3', spaceId: spaceAnalysis.id, title: '整理第2讲板书：一致连续', description: '对照板书原图，把 δ 只依赖 ε 的条件写清楚。', priority: 2, estimatedMinutes: 20, dueDate: dateAt(1), status: 'todo', sourceType: 'manual', knowledgePointId: 'demo-kp-analysis-continuity', articleId: 'demo-article-analysis-textbook', createdAt: ago(5), updatedAt: ago(5) },
    { id: 'demo-task-analysis-4', spaceId: spaceAnalysis.id, title: '完成期中模拟卷并复盘错题', description: '限时 60 分钟，交卷后逐题复盘。', priority: 1, estimatedMinutes: 60, dueDate: dateAt(3), status: 'todo', sourceType: 'manual', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-task-analysis-5', spaceId: spaceAnalysis.id, title: '回顾第1讲课堂笔记', description: '重新口述极限的定义和两个重要极限。', priority: 2, estimatedMinutes: 15, dueDate: dateAt(-2), status: 'done', sourceType: 'manual', knowledgePointId: 'demo-kp-analysis-limit', articleId: 'demo-article-analysis-textbook', completedAt: ago(2), createdAt: ago(8), updatedAt: ago(2) },
    { id: 'demo-task-linear-1', spaceId: spaceLinear.id, title: '补看线性代数第2讲课件', description: '重点看矩阵秩与基础解系。', priority: 1, estimatedMinutes: 20, dueDate: dateAt(0), status: 'todo', sourceType: 'manual', knowledgePointId: 'demo-kp-linear-rank', articleId: 'demo-article-linear-slides', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-task-linear-2', spaceId: spaceLinear.id, title: '背行列式性质与展开定理', description: '默写行列式三条基本性质。', priority: 2, estimatedMinutes: 25, dueDate: dateAt(2), status: 'todo', sourceType: 'manual', knowledgePointId: 'demo-kp-linear-determinant', articleId: 'demo-article-linear-textbook', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-task-linear-3', spaceId: spaceLinear.id, title: '完成行列式习题', description: '完成习题册第 1–3 题。', priority: 2, estimatedMinutes: 30, dueDate: dateAt(-1), status: 'done', sourceType: 'manual', articleId: 'demo-article-linear-exercise', completedAt: ago(1), createdAt: ago(4), updatedAt: ago(1) },
    { id: 'demo-task-prob-1', spaceId: spaceProbability.id, title: '复习条件概率与贝叶斯公式', description: '重看第2讲课件例题，自己推导一遍。', priority: 1, estimatedMinutes: 25, dueDate: dateAt(0), status: 'doing', sourceType: 'manual', knowledgePointId: 'demo-kp-prob-conditional', articleId: 'demo-article-prob-slides', createdAt: ago(2), updatedAt: ago(0, 5) },
    { id: 'demo-task-prob-2', spaceId: spaceProbability.id, title: '完成条件概率习题', description: '完成习题册并整理错因。', priority: 2, estimatedMinutes: 30, dueDate: dateAt(2), status: 'todo', sourceType: 'manual', articleId: 'demo-article-prob-exercise', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-task-prob-3', spaceId: spaceProbability.id, title: '整理随机变量分布函数性质', description: '把单调不减、右连续、极限值写成提纲。', priority: 3, estimatedMinutes: 20, dueDate: dateAt(4), status: 'todo', sourceType: 'manual', knowledgePointId: 'demo-kp-prob-randomvar', articleId: 'demo-article-prob-textbook', createdAt: ago(0, 8), updatedAt: ago(0, 8) }
  ];

  // ---------- Question bank ----------
  const questions: BankQuestion[] = [
    { id: 'demo-q-analysis-1', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', knowledgePointId: 'demo-kp-analysis-limit', lessonId: 'demo-lesson-analysis-1', type: 'choice', prompt: '数列极限的 ε-N 定义中，关于 N 的说法正确的是？', options: ['N 可取任意正整数', 'N 可依赖于 ε，但不能依赖于 n', 'N 必须依赖于 n', 'N 只能等于 1/ε'], answer: 'B', explanation: 'ε-N 定义中 N 依赖于 ε，但对所有 n>N 都要成立。', difficulty: 2, tags: ['模拟', '极限'], sourceType: 'manual', createdAt: ago(9), updatedAt: ago(9) },
    { id: 'demo-q-analysis-2', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', knowledgePointId: 'demo-kp-analysis-continuity', lessonId: 'demo-lesson-analysis-2', type: 'true_false', prompt: '闭区间上的连续函数一定一致连续。', answer: '正确', explanation: '这是康托尔定理（闭区间上连续函数的一致连续性）。', difficulty: 2, tags: ['模拟', '连续'], sourceType: 'manual', createdAt: ago(5), updatedAt: ago(5) },
    { id: 'demo-q-analysis-3', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', knowledgePointId: 'demo-kp-analysis-mvt', lessonId: 'demo-lesson-analysis-3', type: 'choice', prompt: '罗尔定理条件中，下列哪一项是必需的？', options: ['f(a)=f(b)', 'f 在 [a,b] 上单调', 'f 在 (a,b) 内二阶可导', 'f 在 [a,b] 上为奇函数'], answer: 'A', explanation: '罗尔定理要求区间端点函数值相等。', difficulty: 2, tags: ['模拟', '中值定理'], sourceType: 'manual', createdAt: ago(2), updatedAt: ago(2) },
    { id: 'demo-q-analysis-4', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-slides', knowledgePointId: 'demo-kp-analysis-ftc', lessonId: 'demo-lesson-analysis-4', type: 'fill_blank', prompt: '若 f 连续，则 d/dx ∫_a^x f(t)dt = ____。', answer: 'f(x)', explanation: '变上限积分求导公式，注意上限是 x 时直接得到 f(x)。', difficulty: 2, tags: ['模拟', '微积分基本定理'], sourceType: 'manual', createdAt: ago(0, 4), updatedAt: ago(0, 4) },
    { id: 'demo-q-analysis-5', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', knowledgePointId: 'demo-kp-analysis-mvt', lessonId: 'demo-lesson-analysis-3', type: 'short_answer', prompt: '叙述拉格朗日中值定理，并说明其几何意义。', answer: '若 f 在 [a,b] 上连续、在 (a,b) 内可导，则存在 ξ∈(a,b)，使 f(b)-f(a)=f\'(ξ)(b-a)。几何意义：曲线上存在一点，其切线平行于连接端点的割线。', difficulty: 4, tags: ['模拟', '中值定理'], sourceType: 'manual', createdAt: ago(2), updatedAt: ago(2) },
    { id: 'demo-q-analysis-6', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-slides', knowledgePointId: 'demo-kp-analysis-integral', lessonId: 'demo-lesson-analysis-4', type: 'choice', prompt: '计算 ∫_0^1 x e^{x^2} dx 的结果是？', options: ['e-1', '(e-1)/2', 'e/2', '1/2'], answer: 'B', explanation: '令 u=x^2，则 du=2x dx，原式=(1/2)∫_0^1 e^u du=(e-1)/2。', difficulty: 3, tags: ['模拟', '定积分'], sourceType: 'manual', createdAt: ago(0, 4), updatedAt: ago(0, 4) },
    { id: 'demo-q-linear-1', spaceId: spaceLinear.id, articleId: 'demo-article-linear-textbook', knowledgePointId: 'demo-kp-linear-determinant', lessonId: 'demo-lesson-linear-1', type: 'choice', prompt: '交换行列式的两行，行列式的值会怎样变化？', options: ['不变', '变号', '变为原来的相反数的平方', '变为原来的 2 倍'], answer: 'B', explanation: '行列式交换两行（或两列）变号。', difficulty: 1, tags: ['模拟', '行列式'], sourceType: 'manual', createdAt: ago(9), updatedAt: ago(9) },
    { id: 'demo-q-linear-2', spaceId: spaceLinear.id, articleId: 'demo-article-linear-slides', knowledgePointId: 'demo-kp-linear-rank', lessonId: 'demo-lesson-linear-2', type: 'fill_blank', prompt: 'n 元齐次线性方程组 Ax=0 的基础解系含有 ____ 个向量（用秩 r(A) 表示）。', answer: 'n-r(A)|n-r', explanation: '基础解系包含 n-r(A) 个线性无关的解向量。', difficulty: 2, tags: ['模拟', '秩'], sourceType: 'manual', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-q-linear-3', spaceId: spaceLinear.id, articleId: 'demo-article-linear-textbook', knowledgePointId: 'demo-kp-linear-rank', lessonId: 'demo-lesson-linear-2', type: 'true_false', prompt: '非齐次线性方程组 Ax=b 有解的充要条件是 r(A)=r(A,b)。', answer: '正确', explanation: '系数矩阵的秩等于增广矩阵的秩时方程组有解。', difficulty: 2, tags: ['模拟', '方程组'], sourceType: 'manual', createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-q-linear-4', spaceId: spaceLinear.id, articleId: 'demo-article-linear-textbook', knowledgePointId: 'demo-kp-linear-matrix', lessonId: 'demo-lesson-linear-1', type: 'short_answer', prompt: '判断矩阵 A 可逆的条件，并写出 (AB)^{-1} 的公式。', answer: '方阵 A 可逆当且仅当 |A|≠0（或 r(A)=n）。当 A、B 都可逆时，(AB)^{-1}=B^{-1}A^{-1}。', difficulty: 3, tags: ['模拟', '矩阵'], sourceType: 'manual', createdAt: ago(9), updatedAt: ago(9) },
    { id: 'demo-q-prob-1', spaceId: spaceProbability.id, articleId: 'demo-article-prob-textbook', knowledgePointId: 'demo-kp-prob-conditional', lessonId: 'demo-lesson-prob-2', type: 'choice', prompt: '已知 P(A)=0.5，P(AB)=0.2，则 P(B|A)=？', options: ['0.1', '0.4', '0.5', '0.7'], answer: 'B', explanation: 'P(B|A)=P(AB)/P(A)=0.2/0.5=0.4。', difficulty: 2, tags: ['模拟', '条件概率'], sourceType: 'manual', createdAt: ago(3), updatedAt: ago(3) },
    { id: 'demo-q-prob-2', spaceId: spaceProbability.id, articleId: 'demo-article-prob-slides', knowledgePointId: 'demo-kp-prob-conditional', lessonId: 'demo-lesson-prob-2', type: 'fill_blank', prompt: '贝叶斯公式：P(B_i|A)=P(B_i)P(A|B_i) / ____。', answer: 'Σ_j P(B_j)P(A|B_j)', explanation: '分母是事件 A 的全概率展开。', difficulty: 3, tags: ['模拟', '贝叶斯'], sourceType: 'manual', createdAt: ago(3), updatedAt: ago(3) },
    { id: 'demo-q-prob-3', spaceId: spaceProbability.id, articleId: 'demo-article-prob-textbook', knowledgePointId: 'demo-kp-prob-expectation', lessonId: 'demo-lesson-prob-1', type: 'choice', prompt: '若 X~N(10,4)，则 E(X) 与 D(X) 分别为？', options: ['10 和 2', '10 和 4', '4 和 10', '2 和 10'], answer: 'B', explanation: '正态分布 N(μ,σ²) 的期望为 μ=10，方差为 σ²=4。', difficulty: 2, tags: ['模拟', '期望方差'], sourceType: 'manual', createdAt: ago(4), updatedAt: ago(4) },
    { id: 'demo-q-prob-4', spaceId: spaceProbability.id, articleId: 'demo-article-prob-textbook', knowledgePointId: 'demo-kp-prob-randomvar', lessonId: 'demo-lesson-prob-1', type: 'true_false', prompt: '分布函数 F(x) 一定单调不减且右连续。', answer: '正确', explanation: '分布函数的基本性质包括单调不减、右连续以及 F(-∞)=0、F(+∞)=1。', difficulty: 1, tags: ['模拟', '分布函数'], sourceType: 'manual', createdAt: ago(4), updatedAt: ago(4) }
  ];
  const qById = new Map(questions.map((q) => [q.id, q]));

  // ---------- Wrong questions ----------
  const wrongQuestions: WrongQuestion[] = [
    {
      id: 'demo-wrong-analysis-2', spaceId: spaceAnalysis.id, questionId: 'demo-q-analysis-2',
      knowledgePointId: 'demo-kp-analysis-continuity', questionSnapshot: qById.get('demo-q-analysis-2'),
      lastWrongAnswer: '错误', correctAnswer: '正确', errorReason: '把“连续”和“一致连续”的区间条件混淆了。',
      note: '闭区间 + 连续 ⇒ 一致连续（康托尔定理）。', wrongCount: 2, consecutiveCorrect: 0,
      status: 'open', lastAttemptAt: ago(1), nextReviewAt: now + DAY, createdAt: ago(3), updatedAt: ago(1)
    },
    {
      id: 'demo-wrong-analysis-4', spaceId: spaceAnalysis.id, questionId: 'demo-q-analysis-4',
      knowledgePointId: 'demo-kp-analysis-ftc', questionSnapshot: qById.get('demo-q-analysis-4'),
      lastWrongAnswer: 'f(x)φ\'(x)', correctAnswer: 'f(x)', errorReason: '把变上限 x 当成复合上限，多乘了一个导数。',
      note: '上限是 x 时不需要乘 φ′；上限是 φ(x) 时才要乘。', wrongCount: 1, consecutiveCorrect: 0,
      status: 'reviewing', lastAttemptAt: ago(0, 5), nextReviewAt: now + 2 * DAY, createdAt: ago(1), updatedAt: ago(0, 5)
    },
    {
      id: 'demo-wrong-linear-2', spaceId: spaceLinear.id, questionId: 'demo-q-linear-2',
      knowledgePointId: 'demo-kp-linear-rank', questionSnapshot: qById.get('demo-q-linear-2'),
      lastWrongAnswer: 'r(A)', correctAnswer: 'n-r(A)', errorReason: '把基础解系向量个数记成了秩。',
      note: '自由变量个数 = n-r(A)，等于基础解系向量个数。', wrongCount: 1, consecutiveCorrect: 0,
      status: 'open', lastAttemptAt: ago(0, 8), nextReviewAt: now + DAY, createdAt: ago(1), updatedAt: ago(0, 8)
    },
    {
      id: 'demo-wrong-prob-2', spaceId: spaceProbability.id, questionId: 'demo-q-prob-2',
      knowledgePointId: 'demo-kp-prob-conditional', questionSnapshot: qById.get('demo-q-prob-2'),
      lastWrongAnswer: 'P(A)', correctAnswer: 'Σ_j P(B_j)P(A|B_j)', errorReason: '分母只写了 P(A)，没有展开全概率。',
      note: '贝叶斯公式分母一定是全概率展开。', wrongCount: 1, consecutiveCorrect: 0,
      status: 'open', lastAttemptAt: ago(2), nextReviewAt: now + DAY, createdAt: ago(2), updatedAt: ago(2)
    }
  ];

  // ---------- Flashcards ----------
  const flashcards: Flashcard[] = [
    { id: 'demo-card-analysis-continuity', front: '一致连续的 ε-δ 定义与逐点连续有何区别？', back: '逐点连续：对每个固定的 x，δ 可以依赖 x 和 ε。\n一致连续：存在只依赖 ε 的 δ，对所有 x,y 同时满足 |x-y|<δ ⇒ |f(x)-f(y)|<ε。', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', articleTitle: '数学分析 · 第1–4讲教材精读', page: 2, sourceType: 'chat', sourceId: 'demo-inquiry-analysis-1', knowledgePointId: 'demo-kp-analysis-continuity', tags: ['模拟', '数学分析'], createdAt: ago(4), updatedAt: ago(1), srs: srsState(now - HOUR, true) },
    { id: 'demo-card-analysis-mvt', front: '拉格朗日中值定理的条件与结论是什么？', back: '条件：f 在 [a,b] 上连续、在 (a,b) 内可导。\n结论：存在 ξ∈(a,b)，使 f(b)-f(a)=f\'(ξ)(b-a)。', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', articleTitle: '数学分析 · 第1–4讲教材精读', page: 3, sourceType: 'manual', knowledgePointId: 'demo-kp-analysis-mvt', tags: ['模拟', '中值定理'], createdAt: ago(2), updatedAt: ago(2), srs: srsState(now - 2 * HOUR) },
    { id: 'demo-card-analysis-ftc', front: '变上限积分求导公式 d/dx ∫_a^{φ(x)} f(t)dt = ?', back: 'f(φ(x))·φ\'(x)。\n特别地，上限为 x 时结果为 f(x)。', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-slides', articleTitle: '数学分析 · 第4讲 定积分与微积分基本定理（课件）', page: 2, sourceType: 'wrong', sourceId: 'demo-wrong-analysis-4', knowledgePointId: 'demo-kp-analysis-ftc', tags: ['模拟', '微积分基本定理'], createdAt: ago(1), updatedAt: ago(0, 5), srs: srsState(now - 3 * HOUR) },
    { id: 'demo-card-linear-rank', front: '齐次线性方程组 Ax=0 的基础解系含有几个向量？', back: 'n-r(A) 个，其中 n 为未知数个数，r(A) 为矩阵的秩。', spaceId: spaceLinear.id, articleId: 'demo-article-linear-slides', articleTitle: '线性代数 · 第2讲 矩阵的秩与线性方程组（课件）', page: 2, sourceType: 'manual', knowledgePointId: 'demo-kp-linear-rank', tags: ['模拟', '秩'], createdAt: ago(1), updatedAt: ago(1), srs: srsState(now - 30 * MINUTE, true) },
    { id: 'demo-card-linear-inverse', front: '(AB)^{-1} 等于什么？', back: '(AB)^{-1}=B^{-1}A^{-1}，顺序要反过来。', spaceId: spaceLinear.id, articleId: 'demo-article-linear-textbook', articleTitle: '线性代数 · 行列式、矩阵与线性方程组', page: 2, sourceType: 'manual', knowledgePointId: 'demo-kp-linear-matrix', tags: ['模拟', '矩阵'], createdAt: ago(4), updatedAt: ago(4), srs: srsState(now + 2 * DAY, false) },
    { id: 'demo-card-prob-conditional', front: '条件概率 P(B|A) 的定义与贝叶斯公式分别是什么？', back: '定义：P(B|A)=P(AB)/P(A)（P(A)>0）。\n贝叶斯：P(B_i|A)=P(B_i)P(A|B_i)/Σ_j P(B_j)P(A|B_j)。', spaceId: spaceProbability.id, articleId: 'demo-article-prob-slides', articleTitle: '概率论与数理统计 · 第2讲 条件概率与贝叶斯公式（课件）', page: 2, sourceType: 'wrong', sourceId: 'demo-wrong-prob-2', knowledgePointId: 'demo-kp-prob-conditional', tags: ['模拟', '贝叶斯'], createdAt: ago(2), updatedAt: ago(2), srs: srsState(now - 4 * HOUR) },
    { id: 'demo-card-prob-normal', front: 'X~N(μ,σ²) 时，E(X) 与 D(X) 分别是多少？', back: 'E(X)=μ，D(X)=σ²。', spaceId: spaceProbability.id, articleId: 'demo-article-prob-textbook', articleTitle: '概率论与数理统计 · 概率基础与随机变量', page: 3, sourceType: 'manual', knowledgePointId: 'demo-kp-prob-expectation', tags: ['模拟', '期望方差'], createdAt: ago(1), updatedAt: ago(1), srs: srsState(now - 6 * HOUR) }
  ];

  // ---------- Captures ----------
  const captures: ReadingCapture[] = [
    { id: 'demo-capture-analysis-1', articleId: 'demo-article-analysis-textbook', articleTitle: '数学分析 · 第1–4讲教材精读', spaceId: spaceAnalysis.id, page: 2, text: '这里同一个 δ 必须对所有 x 同时有效，这是和逐点连续的关键区别。', note: '一致连续的核心条件：δ 只依赖 ε，对所有 x 统一有效。', knowledgePointId: 'demo-kp-analysis-continuity', flashcardId: 'demo-card-analysis-continuity', createdAt: ago(4), updatedAt: ago(4) },
    { id: 'demo-capture-linear-1', articleId: 'demo-article-linear-textbook', articleTitle: '线性代数 · 行列式、矩阵与线性方程组', spaceId: spaceLinear.id, page: 3, text: '齐次线性方程组 Ax=0 的基础解系含 n-r(A) 个向量。', note: '自由变量个数 = n-r(A)。', knowledgePointId: 'demo-kp-linear-rank', flashcardId: 'demo-card-linear-rank', createdAt: ago(1), updatedAt: ago(1) }
  ];

  // ---------- Memories ----------
  const memories: LongTermMemory[] = [
    { id: 'demo-memory-1', spaceId: spaceAnalysis.id, category: 'confusion', content: '容易把一致连续与逐点连续混淆：要反复强调一致连续中的 δ 只依赖 ε，并且对区间内所有 x 同时有效。', evidence: '来自第2讲提问与错题「闭区间连续一定一致连续」', sourceType: 'exam', confidence: 0.95, status: 'confirmed', tags: ['模拟'], createdAt: ago(4), updatedAt: ago(4), lastUsedAt: ago(0, 4) },
    { id: 'demo-memory-2', spaceId: spaceAnalysis.id, category: 'habit', content: '做极限证明时先写清量词顺序，再开始放缩和找 N。', evidence: '来自第1讲课堂笔记', sourceType: 'manual', confidence: 1, status: 'confirmed', tags: ['模拟'], createdAt: ago(9), updatedAt: ago(9) },
    { id: 'demo-memory-3', spaceId: spaceLinear.id, category: 'terminology', content: '把矩阵的秩理解为行阶梯形非零行数，并联系自由变量数 n-r(A)。', evidence: '来自第2讲课件与习题', sourceType: 'chat', confidence: 0.72, status: 'candidate', tags: ['模拟'], createdAt: ago(1), updatedAt: ago(1) },
    { id: 'demo-memory-4', spaceId: null, category: 'preference', content: '讲解时希望先给结论，再展开推导过程。', sourceType: 'manual', confidence: 1, status: 'confirmed', tags: ['模拟'], createdAt: ago(12), updatedAt: ago(12) }
  ];

  // ---------- Exam plans ----------
  const examPlans: ExamPlan[] = [
    {
      id: 'demo-plan-analysis-midterm', targetScore: 90, title: '数学分析 期中考试（模拟）', date: dateAt(7), time: '09:00',
      kind: 'midterm', spaceIds: [spaceAnalysis.id],
      scopeText: '第1–4讲：极限、连续、导数与中值定理、定积分',
      lessonIds: ['demo-lesson-analysis-1', 'demo-lesson-analysis-2', 'demo-lesson-analysis-3', 'demo-lesson-analysis-4'],
      knowledgePointIds: kpRows.filter((k) => k.spaceId === spaceAnalysis.id).map((k) => k.id),
      referenceArticleIds: ['demo-article-analysis-textbook', 'demo-article-analysis-slides', 'demo-article-analysis-exercise', 'demo-article-analysis-notes'],
      goal: '期中 85+，重点补强中值定理与变上限积分', stage: 'diagnose', createdAt: ago(3), updatedAt: ago(0, 3)
    },
    {
      id: 'demo-plan-linear-quiz', targetScore: 85, title: '线性代数 随堂测验（模拟）', date: dateAt(3), time: '14:00',
      kind: 'quiz', spaceIds: [spaceLinear.id],
      scopeText: '第1–2讲：行列式、矩阵运算、矩阵的秩与线性方程组',
      lessonIds: ['demo-lesson-linear-1', 'demo-lesson-linear-2'],
      knowledgePointIds: kpRows.filter((k) => k.spaceId === spaceLinear.id && ['demo-kp-linear-determinant', 'demo-kp-linear-matrix', 'demo-kp-linear-rank'].includes(k.id)).map((k) => k.id),
      referenceArticleIds: ['demo-article-linear-textbook', 'demo-article-linear-slides', 'demo-article-linear-exercise'],
      goal: '掌握矩阵的秩与方程组解的结构', stage: 'outline', createdAt: ago(2), updatedAt: ago(1)
    },
    {
      id: 'demo-plan-prob-final', targetScore: 88, title: '概率论与数理统计 期末考试（模拟）', date: dateAt(18), time: '08:30',
      kind: 'final', spaceIds: [spaceProbability.id],
      scopeText: '第1–2讲及后续随机变量、期望方差',
      lessonIds: ['demo-lesson-prob-1', 'demo-lesson-prob-2'],
      knowledgePointIds: kpRows.filter((k) => k.spaceId === spaceProbability.id).map((k) => k.id),
      referenceArticleIds: ['demo-article-prob-textbook', 'demo-article-prob-slides', 'demo-article-prob-exercise'],
      goal: '期末 90+', stage: 'outline', createdAt: ago(1), updatedAt: ago(1)
    }
  ];

  // ---------- Mock exam (submitted) ----------
  const mockExamTime = ago(2);
  const mockExamSubmitted = mockExamTime + 45 * MINUTE;
  const mockExam: MockExam = {
    id: 'demo-exam-analysis-mock-1', spaceId: spaceAnalysis.id,
    title: '数学分析 期中模拟卷（模拟）', durationMinutes: 60, totalPoints: 30, status: 'submitted',
    examPlanId: 'demo-plan-analysis-midterm', includeUnassigned: false,
    items: [
      { questionId: 'demo-q-analysis-1', points: 6, userAnswer: 'B', correct: true, earnedPoints: 6, feedback: '回答正确！', answeredAt: mockExamTime + 5 * MINUTE },
      { questionId: 'demo-q-analysis-2', points: 6, userAnswer: '错误', correct: false, earnedPoints: 0, feedback: '判断有误，正确答案是「正确」。', answeredAt: mockExamTime + 10 * MINUTE },
      { questionId: 'demo-q-analysis-3', points: 6, userAnswer: 'A', correct: true, earnedPoints: 6, feedback: '回答正确！', answeredAt: mockExamTime + 18 * MINUTE },
      { questionId: 'demo-q-analysis-4', points: 6, userAnswer: 'f(x)φ\'(x)', correct: false, earnedPoints: 0, feedback: '回答有误，正确答案是 f(x)。', answeredAt: mockExamTime + 26 * MINUTE },
      { questionId: 'demo-q-analysis-6', points: 6, userAnswer: 'B', correct: true, earnedPoints: 6, feedback: '回答正确！', answeredAt: mockExamTime + 35 * MINUTE }
    ],
    score: 18, startedAt: mockExamTime, submittedAt: mockExamSubmitted,
    createdAt: mockExamTime - 10 * MINUTE, updatedAt: mockExamSubmitted
  };

  // ---------- Diagnostic session ----------
  const diagStart = ago(4);
  const diagAnswers = [
    { questionId: 'demo-q-analysis-1', knowledgePointId: 'demo-kp-analysis-limit', difficulty: 2 as const, userAnswer: 'B', correct: true, timeSpentMs: 48_000, answeredAt: diagStart + 1 * MINUTE },
    { questionId: 'demo-q-analysis-2', knowledgePointId: 'demo-kp-analysis-continuity', difficulty: 2 as const, userAnswer: '错误', correct: false, timeSpentMs: 65_000, answeredAt: diagStart + 3 * MINUTE },
    { questionId: 'demo-q-analysis-3', knowledgePointId: 'demo-kp-analysis-mvt', difficulty: 2 as const, userAnswer: 'C', correct: false, timeSpentMs: 52_000, answeredAt: diagStart + 6 * MINUTE },
    { questionId: 'demo-q-analysis-4', knowledgePointId: 'demo-kp-analysis-ftc', difficulty: 2 as const, userAnswer: 'f(x)', correct: true, timeSpentMs: 41_000, answeredAt: diagStart + 8 * MINUTE },
    { questionId: 'demo-q-analysis-6', knowledgePointId: 'demo-kp-analysis-integral', difficulty: 3 as const, userAnswer: 'B', correct: true, timeSpentMs: 73_000, answeredAt: diagStart + 11 * MINUTE }
  ];
  const diagnostic: DiagnosticSession = {
    id: 'demo-diagnostic-analysis-1', spaceId: spaceAnalysis.id, status: 'completed',
    examPlanId: 'demo-plan-analysis-midterm', includeUnassigned: false,
    targetQuestionCount: 5, currentDifficulty: 3,
    askedQuestionIds: diagAnswers.map((a) => a.questionId), answers: diagAnswers,
    result: {
      sessionId: 'demo-diagnostic-analysis-1', spaceId: spaceAnalysis.id, overallScore: 60,
      estimatedLevel: 'intermediate', totalQuestions: 5, correctCount: 3, accuracy: 0.6,
      masteryByKnowledgePoint: {
        'demo-kp-analysis-limit': 80, 'demo-kp-analysis-continuity': 40, 'demo-kp-analysis-mvt': 35,
        'demo-kp-analysis-ftc': 70, 'demo-kp-analysis-integral': 75
      },
      weakKnowledgePointIds: ['demo-kp-analysis-continuity', 'demo-kp-analysis-mvt'],
      recommendedTopics: ['一致连续的定义与判定', '中值定理辅助函数的构造', '变上限积分求导的链式法则'],
      summary: '基础题掌握较好，一致连续与中值定理相关题目失分较多，建议先复习第2、3讲板书与错题。',
      completedAt: diagStart + 15 * MINUTE
    },
    startedAt: diagStart, completedAt: diagStart + 15 * MINUTE, updatedAt: diagStart + 15 * MINUTE
  };

  // ---------- Timeline ----------
  const timeline: TimelineEvent[] = [
    { id: 'demo-event-1', type: 'material_import', title: '导入课程资料：数学分析 · 第1–4讲教材精读', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', createdAt: ago(16) },
    { id: 'demo-event-2', type: 'space_created', title: '创建课程：数学分析（模拟）', spaceId: spaceAnalysis.id, entityId: spaceAnalysis.id, createdAt: ago(20) },
    { id: 'demo-event-3', type: 'lesson_created', title: '第1讲 数列极限与函数极限', spaceId: spaceAnalysis.id, entityId: 'demo-lesson-analysis-1', createdAt: ago(10) },
    { id: 'demo-event-4', type: 'lesson_organized', title: '整理完成：第1讲 数列极限与函数极限', spaceId: spaceAnalysis.id, entityId: 'demo-lesson-analysis-1', createdAt: ago(9) },
    { id: 'demo-event-5', type: 'material_read', title: '阅读：数学分析 · 第1–4讲教材精读', spaceId: spaceAnalysis.id, articleId: 'demo-article-analysis-textbook', durationSeconds: 840, createdAt: ago(8) },
    { id: 'demo-event-6', type: 'flashcard_created', title: '创建闪卡：一致连续的 ε-δ 定义与逐点连续有何区别？', spaceId: spaceAnalysis.id, entityId: 'demo-card-analysis-continuity', createdAt: ago(4) },
    { id: 'demo-event-7', type: 'diagnostic_completed', title: '完成诊断：数学分析 期中考试（模拟）', detail: '正确率 60%，薄弱点：一致连续、微分中值定理', spaceId: spaceAnalysis.id, entityId: 'demo-diagnostic-analysis-1', durationSeconds: 900, createdAt: ago(4) },
    { id: 'demo-event-8', type: 'note_confirmed', title: '整理笔记：微分中值定理：条件、结论与辅助函数', spaceId: spaceAnalysis.id, entityId: 'demo-note-analysis-mvt', createdAt: ago(1) },
    { id: 'demo-event-9', type: 'exam_completed', title: '完成模拟考试：数学分析 期中模拟卷（模拟）', detail: '得分 18 / 30', spaceId: spaceAnalysis.id, entityId: 'demo-exam-analysis-mock-1', durationSeconds: 2700, createdAt: mockExamSubmitted },
    { id: 'demo-event-10', type: 'task_completed', title: '完成任务：回顾第1讲课堂笔记', spaceId: spaceAnalysis.id, entityId: 'demo-task-analysis-5', createdAt: ago(2) },
    { id: 'demo-event-11', type: 'lesson_created', title: '第2讲 矩阵的秩与线性方程组', spaceId: spaceLinear.id, entityId: 'demo-lesson-linear-2', createdAt: ago(1) },
    { id: 'demo-event-12', type: 'task_completed', title: '完成任务：完成行列式习题', spaceId: spaceLinear.id, entityId: 'demo-task-linear-3', createdAt: ago(1) },
    { id: 'demo-event-13', type: 'lesson_created', title: '第2讲 条件概率与贝叶斯公式', spaceId: spaceProbability.id, entityId: 'demo-lesson-prob-2', createdAt: ago(3) },
    { id: 'demo-event-14', type: 'inquiry_resolved', title: '弄懂问题：条件概率和独立性能不能同时成立？', spaceId: spaceProbability.id, entityId: 'demo-inquiry-prob-2', createdAt: ago(3) },
    { id: 'demo-event-15', type: 'memory_confirmed', title: '确认学习记忆：容易把一致连续与逐点连续混淆', spaceId: spaceAnalysis.id, entityId: 'demo-memory-1', createdAt: ago(4) }
  ];

  // ---------- Listening progress ----------
  const listening: ListeningProgress[] = [
    { articleId: 'demo-article-english-reading', stage: 'blind', completed: [], hardSentences: [1, 3], updatedAt: ago(0, 2) }
  ];

  const articleIds = new Set(articles.map((a) => a.summary.id));
  const listeningRows = listening.filter((row) => articleIds.has(row.articleId));

  await db.transaction(
    'rw',
    [
      db.spaces, db.knowledgePoints, db.articles, db.articleSummaries, db.materialPages,
      db.lessons, db.lessonAssets, db.objects, db.lessonMarks, db.inquiries, db.knowledgeNotes,
      db.studyTasks, db.questionBank, db.wrongQuestions, db.exams, db.diagnosticSessions,
      db.flashcards, db.captures, db.memories, db.examPlans, db.timelineEvents,
      db.listeningProgress, db.metadata
    ],
    async () => {
      if (await db.metadata.get(BETA_DEMO_MARKER)) return;
      await db.spaces.bulkPut([spaceAnalysis, spaceLinear, spaceProbability]);
      await db.knowledgePoints.bulkPut(kpRows);
      await db.articles.bulkPut(articles.map((a) => ({ id: a.summary.id, blocks: a.blocks })));
      await db.articleSummaries.bulkPut(articles.map((a) => a.summary));
      await db.materialPages.bulkPut(articles.flatMap((a) => a.pages));
      await db.lessons.bulkPut(lessons);
      await db.objects.bulkPut(assets.map((a) => a.object));
      await db.lessonAssets.bulkPut(assets.map((a) => a.asset));
      await db.lessonMarks.bulkPut(marks);
      await db.inquiries.bulkPut(inquiries);
      await db.knowledgeNotes.bulkPut(notes);
      await db.studyTasks.bulkPut(tasks);
      await db.questionBank.bulkPut(questions);
      await db.wrongQuestions.bulkPut(wrongQuestions);
      await db.exams.bulkPut([mockExam]);
      await db.diagnosticSessions.bulkPut([diagnostic]);
      await db.flashcards.bulkPut(flashcards);
      await db.captures.bulkPut(captures);
      await db.memories.bulkPut(memories);
      await db.examPlans.bulkPut(examPlans);
      await db.timelineEvents.bulkPut(timeline);
      await db.listeningProgress.bulkPut(listeningRows);
      await db.metadata.bulkPut([
        { key: 'lesson-index:' + spaceAnalysis.id, value: '4' },
        { key: 'lesson-index:' + spaceLinear.id, value: '2' },
        { key: 'lesson-index:' + spaceProbability.id, value: '2' },
        { key: BETA_DEMO_MARKER, value: '1' }
      ]);
    }
  );

  // Let every view/subscription refresh after the bulk transaction.
  spacesChanged.emit();
  knowledgeChanged.emit();
  lessonsChanged.emit();
  inquiriesChanged.emit();
  notesChanged.emit();
  plannerChanged.emit();
  examsChanged.emit();
  examplansChanged.emit();
  flashcardsChanged.emit();
  memoryChanged.emit();
  timelineChanged.emit();
  englishChanged.emit();
  const { emitArticlesChanged } = await import('./articles');
  emitArticlesChanged();

  // Generate local exam sheets for the first plan so the 备考 page has ready-made materials.
  try {
    const { generateExamSheet } = await import('./exam-plans');
    for (const kind of ['outline', 'night_before', 'morning', 'review_pdf'] as const) {
      await generateExamSheet('demo-plan-analysis-midterm', kind, { useAi: false });
    }
  } catch {
    // Demo sheets are best-effort; the plan and scope still work without them.
  }

  // Best-effort saved English words from the demo article (needs the dictionary shard).
  try {
    const { lookup } = await import('./dict');
    const { saveWord } = await import('./words');
    const wordContexts: Array<[string, string]> = [
      ['deliberate', 'In practice, a calm and deliberate review routine does more for long-term recall than a single exhausting evening of rereading.'],
      ['retrieve', 'Every time you retrieve an idea from your own mind, you strengthen the path that leads back to it.'],
      ['interval', 'A short interval of retrieval—asking yourself what a chapter said before opening the book—turns a passive page into an active reconstruction.'],
      ['persistence', 'This small act of persistence is far more useful than a neat summary copied from a slide.'],
      ['recognition', 'Recognizing a term on a page can feel like understanding, but recognition is only a first step.']
    ];
    for (const [word, sentence] of wordContexts) {
      try {
        const result = await lookup(word);
        if (!result.entry) continue;
        await saveWord(result.entry, {
          articleId: 'demo-article-english-reading',
          articleTitle: 'The Quiet Discipline of Daily Review',
          sentence
        });
      } catch {
        // A missing dictionary shard should not stop the rest of the demo data.
      }
    }
  } catch {
    // Dictionary unavailable: keep the rest of the demo dataset.
  }

  return true;
}
