import type { ExamPlan, ExamScope, Inquiry, Lesson, LessonMark, NoteSource } from './types';

/** The fixed layout of 考点梳理. Every outline, local or AI, is rendered from these six sections. */
export const OUTLINE_SECTION_TITLES = {
  overview: '一、考试概览',
  points: '二、考点总览',
  chapters: '三、分章节考点',
  questionTypes: '四、题型与分值分布',
  priorities: '五、复习优先级',
  checklist: '六、自测清单'
} as const;

export type OutlineSectionKey = keyof typeof OUTLINE_SECTION_TITLES;
export type OutlineSections = Record<OutlineSectionKey, string>;

const SECTION_ORDER: OutlineSectionKey[] = [
  'overview',
  'points',
  'chapters',
  'questionTypes',
  'priorities',
  'checklist'
];

export const OUTLINE_PROMPT = `按固定版式梳理考点与题型。只输出中文 Markdown 和 LaTeX，不要用代码围栏，不要写开场白、解释或结尾说明。
必须严格保留下面六个二级标题及其顺序，不得增删、改名、合并或调换顺序；每个二级标题下都必须有完整内容：
## 一、考试概览
- **考试范围**：……
- **关联课程**：……
- **覆盖内容**：……
- **资料依据**：……
- **重点提醒**：……
## 二、考点总览
| 章节 | 核心考点 | 常见题型 | 重要程度 | 复习建议 |
| --- | --- | --- | --- | --- |
| 章节名 | 考点 | 题型 | 高/中/低 | 建议 |
## 三、分章节考点
### 1. 章节名
- **核心考点**：……
- **必须掌握**：……
- **常见题型**：……
- **易错提醒**：……
（每一章都按上面的四行小标题展开，按范围覆盖所有章节）
## 四、题型与分值分布
| 题型 | 考查内容 | 常见分值 | 答题要点 |
| --- | --- | --- | --- |
| 题型名 | 考查内容 | 以试卷为准 | 要点 |
## 五、复习优先级
1. **先攻克**：……
2. **再巩固**：……
3. **最后查漏补缺**：……
## 六、自测清单
- [ ] 可自测的具体任务
要求：内容较多时一直写完整，不要省略、不要写“略”或“其余同上”；优先依据给定范围和材料，不编造范围外章节或精确分值（不确定分值统一写“以试卷为准”）；重要程度只写“高”“中”“低”。在给定草稿的基础上提炼和补全，不要只原样复制草稿。`;

interface OutlineChapter {
  title: string;
  points: string[];
  mustKnow: string;
  questionTypes: string;
  pitfalls: string;
  importance: '高' | '中' | '低';
  advice: string;
}

export interface BuiltOutline {
  markdown: string;
  sections: OutlineSections;
  sources: NoteSource[];
  courseNames: string[];
}

function cleanInline(value: string): string {
  return value
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+[.)、]\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(value: string, max = 44): string {
  const clean = cleanInline(value);
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}

function tableCell(value: string, max = 52): string {
  const clean = shorten(value, max).replace(/\|/g, '／');
  return clean || '—';
}

function courseList(plan: ExamPlan, courseNames: string[]): string {
  const names = courseNames.map((name) => name.trim()).filter(Boolean);
  return names.length ? names.join('、') : plan.spaceIds.length ? '已关联课程' : '未关联课程';
}

function scopeLabel(plan: ExamPlan): string {
  return plan.scopeText.trim() || '整门课';
}

function renderOutline(plan: ExamPlan, sections: OutlineSections, courseNames: string[]): string {
  const header = [
    `# ${plan.title} · 考点与题型梳理`,
    '',
    `> 考试范围：${scopeLabel(plan)}`,
    `> 关联课程：${courseList(plan, courseNames)}${plan.goal?.trim() ? `　｜　目标：${plan.goal.trim()}` : ''}`,
    ''
  ];
  const body = SECTION_ORDER.flatMap((key) => [
    `## ${OUTLINE_SECTION_TITLES[key]}`,
    '',
    sections[key].trim(),
    ''
  ]);
  return [...header, ...body].join('\n').trimEnd() + '\n';
}

function inferQuestionTypes(text: string): string {
  const types: string[] = [];
  if (/定义|概念|性质|判断|定理/.test(text)) types.push('概念辨析');
  if (/计算|求|公式|方程|极限|积分|概率|[$]/.test(text)) types.push('计算题');
  if (/证明|推导/.test(text)) types.push('证明/推导');
  if (/应用|综合|建模/.test(text)) types.push('综合应用');
  if (!types.length) types.push('概念辨析', '计算/推导');
  return types.slice(0, 3).join(' / ');
}

function lessonTopics(
  lesson: Lesson,
  marks: LessonMark[],
  inquiries: Inquiry[]
): string[] {
  const topics: string[] = [];
  const push = (raw: string) => {
    const text = cleanInline(raw);
    if (!text || text.length < 2) return;
    if (!topics.includes(text)) topics.push(text);
  };
  const notes = lesson.notesMarkdown ?? '';
  for (const rawLine of notes.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^#{1,4}\s+(.+)/.exec(line);
    if (heading) {
      push(heading[1]);
    } else {
      const bold = /\*\*([^*]{2,40})\*\*/.exec(line);
      if (bold) push(bold[1]);
    }
    if (topics.length >= 4) break;
  }
  if (!topics.length && notes.trim()) push(notes.slice(0, 60));
  for (const mark of marks) {
    if (topics.length >= 5) break;
    push(mark.text);
  }
  for (const inquiry of inquiries) {
    if (topics.length >= 6) break;
    push(inquiry.text);
  }
  return topics.slice(0, 6);
}

function buildChapters(plan: ExamPlan, scope: ExamScope): OutlineChapter[] {
  const chapters: OutlineChapter[] = [];

  for (const lesson of scope.lessons) {
    const marks = scope.marks.filter((mark) => mark.lessonId === lesson.id && !mark.resolved);
    const inquiries = scope.inquiries.filter((inquiry) => inquiry.lessonId === lesson.id);
    const topics = lessonTopics(lesson, marks, inquiries);
    if (!topics.length) topics.push(`「${lesson.title}」的核心定义、条件与基本方法`);
    const subject = `${lesson.notesMarkdown ?? ''} ${topics.join(' ')}`;
    const isKey = marks.length > 0 || inquiries.some((inquiry) => inquiry.status === 'open');
    const pitfall = marks[0]?.text || inquiries[0]?.text || '注意适用条件、符号和定理前提';
    chapters.push({
      title: lesson.title,
      points: topics,
      mustKnow: `能复述「${topics[0]}」并说明依据`,
      questionTypes: inferQuestionTypes(subject),
      pitfalls: shorten(pitfall, 48),
      importance: isKey ? '高' : '中',
      advice: isKey ? '先回看课堂笔记，再做同类题验证' : '梳理定义与常用结论，配合例题巩固'
    });
  }

  if (!chapters.length && scope.materials.length) {
    for (const material of scope.materials.slice(0, 8)) {
      chapters.push({
        title: material.title,
        points: [`依据《${material.title}》梳理核心概念、公式与典型例题`],
        mustKnow: '能不看目录说出这份资料的核心考点',
        questionTypes: '概念辨析 / 计算 / 综合应用',
        pitfalls: '不要只看结论，留意条件和例题步骤',
        importance: '中',
        advice: '先读资料标题与例题，再完成自测清单'
      });
    }
  }

  if (!chapters.length) {
    const parts = plan.scopeText
      .split(/[，,；;\n、]/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2)
      .slice(0, 8);
    if (parts.length) {
      for (const part of parts) {
        chapters.push({
          title: part,
          points: [`围绕「${part}」整理定义、条件与常见题型`],
          mustKnow: '能说明这一部分的核心结论和适用条件',
          questionTypes: '概念辨析 / 计算 / 综合应用',
          pitfalls: '先核对给定范围，避免把范围外内容当成必考',
          importance: '中',
          advice: '按“定义—条件—例题”的顺序整理一页提要'
        });
      }
    } else {
      chapters.push({
        title: '考试范围',
        points: ['按课程资料梳理核心概念、公式与常见题型'],
        mustKnow: '能不看资料列出本科目的主要章节与关键词',
        questionTypes: '概念辨析 / 计算/推导 / 综合应用',
        pitfalls: '范围尚未细化，先补充老师划定的章节与重点',
        importance: '中',
        advice: '先导入资料或填写考试范围，再回来细化考点'
      });
    }
  }

  return chapters;
}

function buildLocalSections(
  plan: ExamPlan,
  scope: ExamScope,
  courseNames: string[],
  chapters: OutlineChapter[]
): OutlineSections {
  const openMarks = scope.marks.filter((mark) => !mark.resolved);
  const openInquiries = scope.inquiries.filter((inquiry) => inquiry.status === 'open');
  const weakNames = scope.weakPoints.slice(0, 5).map((point) => shorten(point.name, 28));
  const materialNames = scope.materials.slice(0, 6).map((material) => `《${shorten(material.title, 30)}》`);
  const focusParts = [
    weakNames.length ? `薄弱知识点：${weakNames.join('、')}` : '',
    openMarks.length ? `课堂标记：${openMarks.slice(0, 3).map((mark) => shorten(mark.text, 30)).join('、')}` : '',
    openInquiries.length ? `待验证问题：${openInquiries.slice(0, 3).map((inquiry) => shorten(inquiry.text, 30)).join('、')}` : ''
  ].filter(Boolean);

  const overview = [
    `- **考试范围**：${scopeLabel(plan)}`,
    `- **关联课程**：${courseList(plan, courseNames)}`,
    `- **覆盖内容**：${scope.lessons.length} 节课堂、${scope.materials.length} 份资料、${scope.notes.length} 篇笔记、${scope.wrongQuestions.length} 道未掌握错题`,
    `- **资料依据**：${materialNames.length ? materialNames.join('、') : '暂无导入资料，按考试范围整理'}`,
    `- **重点提醒**：${focusParts.length ? focusParts.join('；') : '先按章节建立考点框架，再用错题和自测清单查漏补缺'}`
  ].join('\n');

  const points = [
    '| 章节 | 核心考点 | 常见题型 | 重要程度 | 复习建议 |',
    '| --- | --- | --- | --- | --- |',
    ...chapters.map((chapter) =>
      `| ${tableCell(chapter.title, 24)} | ${tableCell(chapter.points.slice(0, 2).join('；'), 52)} | ${tableCell(chapter.questionTypes, 28)} | ${chapter.importance} | ${tableCell(chapter.advice, 32)} |`
    )
  ].join('\n');

  const chapterDetails = chapters.map((chapter, index) => [
    `### ${index + 1}. ${chapter.title}`,
    `- **核心考点**：${chapter.points.join('；')}`,
    `- **必须掌握**：${chapter.mustKnow}`,
    `- **常见题型**：${chapter.questionTypes}`,
    `- **易错提醒**：${chapter.pitfalls}`
  ].join('\n')).join('\n\n');

  const questionTypes = [
    '| 题型 | 考查内容 | 常见分值 | 答题要点 |',
    '| --- | --- | --- | --- |',
    '| 概念辨析 | 定义、性质、定理条件与易混点 | 以试卷为准 | 先写定义与依据，再作判断 |',
    '| 计算/推导 | 公式代入、关键步骤与适用条件 | 以试卷为准 | 写出关键步骤、条件与结论 |',
    '| 综合应用 | 跨章节综合、证明或建模 | 以试卷为准 | 先列条件与已知，再组织推导 |'
  ].join('\n');

  const priorityFocus = weakNames.length
    ? `优先处理薄弱知识点：${weakNames.join('、')}`
    : focusParts.length
      ? focusParts[0]
      : `先梳理「${chapters[0]?.title ?? '核心章节'}」的定义、条件与例题`;
  const priorities = [
    `1. **先攻克**：${priorityFocus}`,
    `2. **再巩固**：${chapters.slice(0, 3).map((chapter) => chapter.title).join('、')}`,
    `3. **最后查漏补缺**：${scope.wrongQuestions.length ? `回看 ${scope.wrongQuestions.length} 道未掌握错题的错因` : '对照自测清单检查遗漏，再回看错题与笔记'}`
  ].join('\n');

  const checklistItems: string[] = [];
  const addCheck = (raw: string) => {
    const item = shorten(raw, 60);
    if (item && !checklistItems.includes(item)) checklistItems.push(item);
  };
  for (const point of scope.weakPoints.slice(0, 2)) {
    addCheck(`能用自己的话说明「${point.name}」，并举一个例子`);
  }
  for (const mark of openMarks.slice(0, 2)) addCheck(`能独立解释课堂标记：${mark.text}`);
  for (const inquiry of openInquiries.slice(0, 2)) addCheck(`能回答未验证的问题：${inquiry.text}`);
  for (const chapter of chapters.slice(0, 3)) {
    addCheck(`能独立完成「${chapter.title}」的典型题并说明依据`);
  }
  if (!checklistItems.length) addCheck('能不看资料列出考试范围的主要章节和核心公式');
  if (checklistItems.length < 3) addCheck('能解释每个高频考点的适用条件和常见陷阱');
  if (checklistItems.length < 4) addCheck('做错的题能说出错因并在同类题中避免');
  const checklist = checklistItems.slice(0, 6).map((item) => `- [ ] ${item}`).join('\n');

  return { overview, points, chapters: chapterDetails, questionTypes, priorities, checklist };
}

export function buildLocalOutline(
  plan: ExamPlan,
  scope: ExamScope,
  courseNames: string[] = []
): BuiltOutline {
  const chapters = buildChapters(plan, scope);
  const sections = buildLocalSections(plan, scope, courseNames, chapters);
  const sources: NoteSource[] = [];
  const seen = new Set<string>();
  const addSource = (source: NoteSource) => {
    const key = `${source.type}:${source.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    sources.push(source);
  };
  for (const lesson of scope.lessons) addSource({ type: 'lesson', id: lesson.id, label: lesson.title });
  for (const inquiry of scope.inquiries) addSource({ type: 'inquiry', id: inquiry.id, label: shorten(inquiry.text, 50) });
  for (const note of scope.notes) addSource({ type: 'note', id: note.id, label: note.title });
  for (const material of scope.materials) addSource({ type: 'article', id: material.id, label: material.title });
  return {
    markdown: renderOutline(plan, sections, courseNames),
    sections,
    sources,
    courseNames
  };
}

function matchSectionHeading(heading: string): OutlineSectionKey | null {
  const raw = cleanInline(heading).replace(/^[一二三四五六七八九十0-9]+\s*[、.．:：]\s*/, '').trim();
  if (!raw) return null;
  if (/概览|考试说明|考试概况/.test(raw)) return 'overview';
  if (/考点\s*(?:总览|汇总|清单|一览)/.test(raw)) return 'points';
  if (/分章节|章节考点|分章梳理|逐章|章节梳理/.test(raw)) return 'chapters';
  if (/题型/.test(raw) && /(分值|分布|分析|汇总|概览|常见题型)/.test(raw)) return 'questionTypes';
  if (/^常见题型/.test(raw)) return 'questionTypes';
  if (/复习优先级|复习顺序|备考顺序|优先级/.test(raw)) return 'priorities';
  if (/自测清单|自测|自查|检查清单/.test(raw)) return 'checklist';
  return null;
}

function parseOutlineSections(text: string): Partial<Record<OutlineSectionKey, string>> {
  const cleaned = text
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '');
  const buckets: Partial<Record<OutlineSectionKey, string[]>> = {};
  let current: OutlineSectionKey | null = null;
  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trimEnd();
    const heading = /^\s{0,3}##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = matchSectionHeading(heading[1]);
      if (current && !buckets[current]) buckets[current] = [];
      continue;
    }
    if (/^\s{0,3}#\s+/.test(line)) continue;
    if (current && buckets[current]) buckets[current]!.push(line);
  }
  const result: Partial<Record<OutlineSectionKey, string>> = {};
  for (const key of SECTION_ORDER) {
    const body = buckets[key]?.join('\n').trim();
    if (body) result[key] = body;
  }
  return result;
}

function normalizeTableBody(body: string, header: string, columns: number): string | null {
  const lines = body.split('\n').map((line) => line.trim()).filter((line) => /^\|.*\|$/.test(line));
  const separator = lines.findIndex((line) => /^\|\s*:?-{3,}/.test(line));
  if (separator < 0) return null;
  const rows = lines
    .slice(separator + 1)
    .filter((line) => line.split('|').length - 2 === columns);
  if (!rows.length) return null;
  const fixedSeparator = `| ${Array(columns).fill('---').join(' | ')} |`;
  return [header, fixedSeparator, ...rows].join('\n');
}

function normalizeChapterLabels(body: string): string {
  return body
    .replace(/\*\*(?:易错点|易错提示|易错)\*\*/g, '**易错提醒**')
    .replace(/\*\*(?:必会|重点掌握|必须掌握)\*\*/g, '**必须掌握**')
    .replace(/\*\*(?:考点|核心考点)\*\*/g, '**核心考点**')
    .replace(/\*\*(?:常考题型|常见题型)\*\*/g, '**常见题型**');
}

function sectionShapeOk(key: OutlineSectionKey, body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  if (key === 'overview') return true;
  if (key === 'chapters') {
    return (
      /^###\s+\S/m.test(trimmed) &&
      ['核心考点', '必须掌握', '常见题型', '易错提醒'].every((label) => trimmed.includes(`**${label}**`))
    );
  }
  if (key === 'priorities') return /^\s*1[.)、]\s*/m.test(trimmed);
  if (key === 'checklist') return /^\s*[-*]\s*\[[ xX]\]\s+/m.test(trimmed);
  return true;
}

export function normalizeOutlineMarkdown(
  aiText: string,
  plan: ExamPlan,
  local: BuiltOutline
): string {
  const parsed = parseOutlineSections(aiText);
  const sections = {} as OutlineSections;
  for (const key of SECTION_ORDER) {
    const candidate = parsed[key]?.trim() ?? '';
    if (key === 'points') {
      sections[key] = normalizeTableBody(
        candidate,
        '| 章节 | 核心考点 | 常见题型 | 重要程度 | 复习建议 |',
        5
      ) ?? local.sections[key];
    } else if (key === 'questionTypes') {
      sections[key] = normalizeTableBody(
        candidate,
        '| 题型 | 考查内容 | 常见分值 | 答题要点 |',
        4
      ) ?? local.sections[key];
    } else if (key === 'chapters') {
      const normalized = normalizeChapterLabels(candidate);
      sections[key] = sectionShapeOk(key, normalized) ? normalized : local.sections[key];
    } else {
      sections[key] = sectionShapeOk(key, candidate) ? candidate : local.sections[key];
    }
  }
  return renderOutline(plan, sections, local.courseNames);
}
