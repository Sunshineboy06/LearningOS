export type DocumentSkillId =
  | 'handout'
  | 'review'
  | 'exam'
  | 'exam-analysis'
  | 'textbook'
  | 'notes'
  | 'wrongs'
  | 'cheatsheet'
  | 'report'
  | 'tech'
  | 'popular'
  | 'pack'
  | 'general';
export type DocumentFormat = 'html' | 'markdown';
export type DocumentOutputFormat = DocumentFormat | 'pdf';
export const DOCUMENT_OUTPUT_FORMATS: readonly DocumentOutputFormat[] = ['html', 'markdown', 'pdf'];
export interface DocumentFormatRecommendation {
  format: DocumentOutputFormat;
  reason: string;
  scores: Record<DocumentOutputFormat, number>;
}

export interface DocumentSkill {
  id: DocumentSkillId;
  title: string;
  triggers: string[];
  defaultFormat: DocumentFormat;
  outline: string[];
  sectionGuide: string;
  checklist: string[];
  htmlTemplate: string;
  markdownTemplate: string;
}

export const DOC_CLASS_GUIDE =
  'lo-doc、lo-cover、lo-cover-title、lo-cover-sub、lo-cover-meta、lo-toc、lo-toc-title、lo-section、lo-page-break、lo-grid、lo-card、lo-card-title、lo-callout（语义修饰：is-key 核心/重点、is-definition 定义、is-note 说明、is-tip 方法/提示、is-warn 警示/条件、is-mistake 易错/错因、is-extra 拓展/选学、is-example 例题、is-question 题目、is-answer 答案/解析、is-summary 小结）、lo-goals、lo-steps、lo-tag、lo-muted、lo-print-only、lo-screen-only、lo-figure（讲义静态图）';

const HTML_RULES =
  '输出完整 HTML 文档文件：外层 <article class="lo-doc">；首页可用 <header class="lo-cover"><h1 class="lo-cover-title">标题</h1><p class="lo-cover-sub">副标题</p><p class="lo-cover-meta">课程/日期/适用对象</p></header>；目录用 <nav class="lo-toc"><div class="lo-toc-title">目录</div><ol><li><a href="#sec-1">章节名</a></li></ol></nav>；正文按 <section class="lo-section" id="sec-1"> 分节，标题用 h2/h3；提示框用 <div class="lo-callout is-关键语义"><p>…</p></div>（is-key/is-definition/is-note/is-tip/is-warn/is-mistake/is-extra/is-example/is-question/is-answer/is-summary），按语义选用不要全用同一种；并排对比用 <div class="lo-grid"> 内放 <div class="lo-card"><div class="lo-card-title">…</div>…</div>；列表可用 <ul class="lo-goals"> 或 <ol class="lo-steps">；来源标签可用 <span class="lo-tag">AI 原创模拟题</span>；数学公式在正文中写 $...$ 或独立成行的 $$...$$（阅读器与 PDF 会自动渲染为 MathML），不要引入外部公式库。需要图形时用受控静态图：<figure class="lo-figure" data-lo-diagram=\'{JSON}\'></figure> 或 data-lo-scene3d=\'{JSON}\'（JSON 与对话里的 lo-diagram / lo-scene3d 同一 schema；属性用单引号包裹，内部只用双引号，标签文本避免英文撇号或写成 &#39;）；打印与 PDF 会自动转为清晰的静态 SVG / 多视角图，不要在讲义中手写 SVG 或外链图片。只允许内置 lo-* 类名，不写 <style>、<script>、<link>、外链图片或远程字体；分页用 <div class="lo-page-break"></div>。';

const MD_RULES =
  '输出完整 Markdown 文件：第一行用 # 写文档标题，章节用 ##、小节用 ###；提示框用 > [!NOTE]（说明/定义）、> [!TIP]（方法/提示）、> [!IMPORTANT]（核心结论/重点）、> [!WARNING]（易错/条件警示）、> [!CAUTION]（高风险提醒），下一行开始写内容；并排对比用表格，公式用 $...$ 或独立成行的 $$...$$；需要图形时用 ```lo-diagram 或 ```lo-scene3d 代码块写 JSON（与对话图示同一 schema），打印/PDF 会自动转为清晰静态图；题目与答案分区，来源标签直接写在题目或段落前（如【AI 原创模拟题】），不写 HTML/CSS。';

export const SOURCE_LABEL_GUIDE =
  '【来源标注规范】涉及已有试卷、原始资料或他人答案时，必须逐项区分并标注：【原题】= 用户提供或明确来源的原始题目，保留原貌不改题干、选项与分值；【原答案】= 原始答案，照录并保留【AI 勘误】说明（如原答案有误，不能直接覆盖）；【AI 推导】= AI 给出的思路、推导与解析；【AI 补充】= AI 为完整性补充的知识点、步骤或资料；【AI 原创模拟题】= AI 自己编写的练习题；【预测】= 基于考情或趋势的猜测，不得写成事实。无法获得原卷/原始资料时明确说明并要求用户提供，严禁编造原题、真题来源、作者、年份、DOI、数据或引文；不确定的内容写“待核实”。';

export const KNOWLEDGE_PRINCIPLES = [
  '【知识型文档通用原则（完整版）】',
  '1. 目的优先：动笔前判断文档给谁看（基础/目标读者）、解决什么问题、在什么场景与时间下使用（如考前 3 天速查还是长期系统学习）。用户未说明时按主题给出合理默认并在封面或开头一句话说明，不反复反问。每一节都必须服务于目的，删去无关内容。',
  '2. 准确性与真实性：不虚构事实、数据、公式条件、题源、文献或实验现象；已知与推测分开，不确定处标“待核实”；涉及原始材料时遵守来源标注规范。',
  '3. 完整性：覆盖用户要求的全部章节、知识点、题目与范围，用“覆盖清单”逐项核对；不用摘要、提纲或“略/其余同理/自行补充”代替正文；篇幅服从内容需要。',
  '4. 认知顺序：由浅入深、由已知到未知——动机/问题 → 直观理解 → 严格定义 → 条件与性质 → 推导/证明 → 例题 → 练习；先补必要的先修知识，不跳步。',
  '5. 知识层次：明确区分核心必会、理解掌握与拓展选学（HTML 用 is-key/is-note/is-extra 等提示框；Markdown 用不同提示框或标注），主次分明，避免所有内容一个权重。',
  '6. 自洽性与独立可读：符号、术语、编号前后统一，结论与例题答案一致，无自相矛盾；文档必须脱离对话可独立阅读——禁止“你刚才发的/上一条消息/如上回复/如果需要我可以继续/希望这份文档对你有帮助”等对话残留，具体来源与前提写进文档本身。',
  '7. 结构化：标题层级清楚、目录与章节对应，一段只有一个主题；步骤用有序列表，并列/对比用表格，分类用卡片或清单；视觉动线从目标到正文到练习再到小结。',
  '8. 推导透明：关键步骤写清依据，不跳步、不把“显然/易得”当理由；数学类另见数学原则。',
  '9. 主动学习：学习目标可检验；每章有例题、变式或自测，附答案与解析；易错点写“错误做法/正确做法/原因”；错题要诊断错因并安排重做，而不是单向堆砌文字。',
  '10. 信息密度：少写空话套话和重复总结；类比的每一部分要对应回原理并说明边界；表格用于真正需要对比的内容；宁要具体例子和条件，不要泛泛而谈。',
  '11. 视觉语义：用版式表达信息关系——定义、条件、易错、例题、答案、拓展、小结各有对应提示框语义；公式独立成行便于阅读；不堆砌装饰，不为了好看牺牲可读性。',
  '12. 可验证与可维护：固定题目/章节编号，答案可独立核对，来源可追溯；区分确定内容、AI 推导与预测；留下便于后续补充、勘误和更新的结构。'
].join('\n');

export const KNOWLEDGE_PRINCIPLES_COMPACT =
  '通用知识文档原则：目的优先（明确读者、使用场景与要解决的问题，用户未说明则合理默认并注明）；准确真实（不编造事实/数据/引文/题源，已有材料按【原题】【原答案】【AI 推导】【AI 补充】【AI 原创模拟题】【预测】标注，不确定标“待核实”）；完整不省略；认知顺序由浅入深（动机→直观→定义→条件→推导→例题→练习）；区分核心/理解/拓展层次；自洽且独立可读（统一符号与编号，不出现“你刚发的/上一条消息/如果需要我可以继续”等对话残留）；结构化（标题/目录/列表/表格/语义提示框）；推导透明（关键步骤给依据）；主动学习（可检验目标、例题/变式/自测/答案解析/错因）；高信息密度、无套话；视觉语义清晰；可维护（编号稳定、答案可核对、区分确定内容与预测）。';

export const MATH_DOCUMENT_PRINCIPLES =
  '【数学类文档额外原则】定义写清对象、范围与记号；定理写全条件与结论，证明前说明思路与关键依据；方法选择写明为什么用此方法、适用条件与限制；推导不跳步，必要时补充中间变形；几何/函数题用受控图示（lo-diagram / lo-scene3d）或文字、表格说明图形与关键量（不引用外部图片）；符号与上下标统一；区分充分/必要条件，检查边界与退化情形；完成后用特例、边界、量纲、数值代入或逆运算独立检验，并在解析中体现检验步骤；行内公式用 $...$，独立公式用 $$...$$。';

export const DOCUMENT_WORKFLOW_GUIDE =
  '【写作与交付流程】① 明确目的、读者、场景、范围与来源；② 列覆盖清单；③ 选文档类型 skill 与骨架；④ 分章写全正文（长文档分章节写入/追加，写完后可局部修补，不重写丢失已有内容）；⑤ 用 checklist 逐项自检：覆盖清单、来源标注、公式与答案可核对、无省略、无对话残留；⑥ 交付：只生成用户明确要求或本轮确认的那一种格式（HTML 写 .html，Markdown 写 .md，PDF 用 files.export_pdf 直接生成 .pdf），不要额外另存其他格式；⑦ 结尾报告字数、章节数、题数、是否含答案、来源标注情况与生成的文件入口。质量优先于速度，但不得用套话填充字数。';

function htmlDocTemplate(outline: string[], body: string, coverMeta = '课程 / 日期 / 适用对象'): string {
  const sections = outline
    .map((name, i) => `  <section class="lo-section" id="sec-${i + 1}">
    <h2>${i + 1}. ${name}</h2>
    <!-- 按内容要求完整填写本节正文 -->
  </section>`)
    .join('\n');
  const toc = outline.map((name, i) => `      <li><a href="#sec-${i + 1}">${i + 1}. ${name}</a></li>`).join('\n');
  return `<article class="lo-doc">
  <header class="lo-cover">
    <h1 class="lo-cover-title">文档标题</h1>
    <p class="lo-cover-sub">副标题：主题 / 章节范围</p>
    <p class="lo-cover-meta">${coverMeta}</p>
  </header>
  <nav class="lo-toc">
    <div class="lo-toc-title">目录</div>
    <ol>
${toc}
    </ol>
  </nav>
${body}
${sections}
</article>`;
}

function markdownDocTemplate(outline: string[], body: string): string {
  const headings = outline
    .map((name, i) => `## ${i + 1}. ${name}\n\n<!-- 按内容要求完整填写本节正文 -->\n`)
    .join('\n');
  return `# 文档标题

> [!IMPORTANT]
> 一句话说明本文档的适用范围与使用方式。

${body}

${headings}`;
}

const HANDOUT_OUTLINE = ['学习目标', '知识地图', '核心知识点', '典型例题', '易错点与对比', '自测题', '参考答案与解析', '小结'];

const HANDOUT_HTML = htmlDocTemplate(
  HANDOUT_OUTLINE,
  `  <blockquote class="lo-callout is-note">
    <p><strong>适用说明</strong>：读者基础、使用场景、来源与范围。</p>
  </blockquote>
  <ul class="lo-goals">
    <li>学完本文档后应能……（用可检验的动词列出 3–6 条）</li>
  </ul>
  <div class="lo-callout is-warn">
    <p><strong>易错提醒</strong>：先写最容易混的两个概念或条件，后文逐条展开。</p>
  </div>`
);

const HANDOUT_MD = markdownDocTemplate(
  HANDOUT_OUTLINE,
  `> [!NOTE]
> 适用说明：读者基础、使用场景、来源与范围。

- 学习目标：学完本文档后应能……（列出 3–6 条可检验的目标）

> [!WARNING]
> 易错提醒：先写最容易混淆的概念或条件。`
);

const REVIEW_OUTLINE = ['考点分布与优先级', '核心定义与公式速查', '典型例题', '易错点清单', '自测与查漏', '参考答案与解析', '考前优先级建议'];

const REVIEW_HTML = htmlDocTemplate(
  REVIEW_OUTLINE,
  `  <div class="lo-grid">
    <div class="lo-card"><div class="lo-card-title">必背</div><ul><li>……</li></ul></div>
    <div class="lo-card"><div class="lo-card-title">易混</div><ul><li>……</li></ul></div>
  </div>
  <div class="lo-tag">依据：课程范围 / 考试大纲 / 用户提供资料（未提供的部分标【预测】）</div>`,
  '科目 / 考试范围 / 日期'
);

const REVIEW_MD = markdownDocTemplate(
  REVIEW_OUTLINE,
  `| 考点 | 优先级 | 常见题型 | 掌握标准 |
| --- | --- | --- | --- |
| …… | 高/中/低 | …… | …… |

> [!TIP]
> 先写高频且容易失分的考点；预测内容必须标注【预测】。`
);

const EXAM_OUTLINE = ['卷头信息', '选择题', '填空题', '判断题', '计算与解答题', '参考答案与解析', '评分要点与易错提示'];

const EXAM_HTML = htmlDocTemplate(
  EXAM_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>考试说明</strong>：科目、考试时间、满分、题型分值分布、答题要求、命题依据。</p>
  </div>
  <div class="lo-callout is-question">
    <p><strong>第 1 题</strong>（5 分）<span class="lo-tag">AI 原创模拟题</span> 题干……</p>
  </div>
  <div class="lo-callout is-answer">
    <p><strong>第 1 题答案与解析</strong>：结论、关键步骤、得分点。</p>
  </div>`,
  '科目 / 时间 120 分钟 / 满分 100 分'
);

const EXAM_MD = markdownDocTemplate(
  EXAM_OUTLINE,
  `> [!NOTE]
> 考试说明：科目、时间、满分、题型分值分布、答题要求。

### 一、选择题（每题 4 分，共 40 分）

1. 题干……（【AI 原创模拟题】）
   A. …… B. …… C. …… D. ……

### 二、填空题（每题 4 分，共 20 分）

1. 题干……`
);

const EXAM_ANALYSIS_OUTLINE = ['试卷概况与考点分布', '原题与参考答案', '逐题思路与详细解析', '错因与薄弱点诊断', '知识点归类与变式训练', '提分建议与复习计划', '附录：原始答案勘误表'];

const EXAM_ANALYSIS_HTML = htmlDocTemplate(
  EXAM_ANALYSIS_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>来源说明</strong>：原卷提供方式、考试时间、范围；未提供的部分明确写“未获得原卷，待补充”。</p>
  </div>
  <div class="lo-callout is-question">
    <p><strong>第 1 题</strong> <span class="lo-tag">原题</span> 题干……</p>
    <p><span class="lo-tag">原答案</span> ……（如原答案有误，在解析中标【AI 勘误】）</p>
  </div>
  <div class="lo-callout is-answer">
    <p><strong>第 1 题解析</strong> <span class="lo-tag">AI 推导</span> 思路、步骤、依据、检验。</p>
  </div>
  <div class="lo-callout is-mistake">
    <p><strong>错因诊断</strong>：概念理解 / 方法选择 / 计算失误 / 审题遗漏 / 表述不规范。</p>
  </div>`,
  '科目 / 试卷来源 / 考试时间'
);

const EXAM_ANALYSIS_MD = markdownDocTemplate(
  EXAM_ANALYSIS_OUTLINE,
  `> [!NOTE]
> 来源说明：原卷来源与时间范围；没有原卷时明确说明，不编造原题。

### 第 1 题（【原题】）

题干……

**原答案**（【原答案】）：……

**解析**（【AI 推导】）：思路 → 步骤 → 依据 → 检验

> [!WARNING]
> 易错点与错因诊断：……`
);

const TEXTBOOK_OUTLINE = ['本章定位与学习目标', '先修知识与引入', '核心概念：定义、直观与例子', '定理、性质与证明', '方法总结与解题步骤', '分层例题（基础→综合→拓展）', '课后练习', '参考答案与解析', '本章小结与知识结构'];

const TEXTBOOK_HTML = htmlDocTemplate(
  TEXTBOOK_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>本章导航</strong>：本章在课程中的位置、与前后章的联系、建议学习时长。</p>
  </div>
  <div class="lo-callout is-definition">
    <p><strong>定义</strong>：对象、范围、记号与直观含义；随后给出正例与反例。</p>
  </div>
  <div class="lo-callout is-warn">
    <p><strong>定理条件</strong>：逐条列出条件，缺一不可的反例。</p>
  </div>
  <div class="lo-callout is-extra">
    <p><strong>拓展</strong>：选学内容与知识联系。</p>
  </div>`
);

const TEXTBOOK_MD = markdownDocTemplate(
  TEXTBOOK_OUTLINE,
  `> [!NOTE]
> 本章导航：本章在课程中的位置、先修知识、建议学习时长。

> [!IMPORTANT]
> 核心定义：对象、范围、记号、直观含义，并给出例子与非例。

> [!WARNING]
> 定理条件：逐条列出，说明缺少条件时的反例。`
);

const NOTES_OUTLINE = ['本节主题与课程定位', '课堂要点（按讲授顺序）', '核心概念与公式', '课堂例题与解答', '重点与易错提醒', '我的疑问与待补充', '课后自测', '下节预习提示'];

const NOTES_HTML = htmlDocTemplate(
  NOTES_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>课堂信息</strong>：课程、章节、日期、对应教材页码（如知道）；不确定处标“待核实”。</p>
  </div>
  <div class="lo-callout is-key">
    <p><strong>重点</strong>：……</p>
  </div>
  <div class="lo-callout is-mistake">
    <p><strong>易错/疑问</strong>：……（写成可查证的问题）</p>
  </div>`,
  '课程 / 章节 / 日期'
);

const NOTES_MD = markdownDocTemplate(
  NOTES_OUTLINE,
  `> [!NOTE]
> 课堂信息：课程、章节、日期；不确定的细节标“待核实”，不要凭空补写。

> [!IMPORTANT]
> 本节重点：……

> [!WARNING]
> 易错提醒：……`
);

const WRONGS_OUTLINE = ['错题总览与薄弱点分布', '按知识点归类的错题', '逐题：原题与我的作答', '错因诊断', '正确解法与关键步骤', '同类变式训练', '复习计划与重做记录'];

const WRONGS_HTML = htmlDocTemplate(
  WRONGS_OUTLINE,
  `  <div class="lo-grid">
    <div class="lo-card"><div class="lo-card-title">薄弱知识点</div><ul><li>……（题数 / 占比）</li></ul></div>
    <div class="lo-card"><div class="lo-card-title">重做优先级</div><ul><li>……</li></ul></div>
  </div>
  <div class="lo-callout is-question">
    <p><strong>第 1 题</strong> <span class="lo-tag">原题</span> 题干……</p>
    <p><strong>我的作答</strong> <span class="lo-tag">原答案</span> ……</p>
  </div>
  <div class="lo-callout is-mistake">
    <p><strong>错因诊断</strong>：概念理解 / 方法选择 / 计算失误 / 审题遗漏 / 表述不规范。</p>
  </div>
  <div class="lo-callout is-answer">
    <p><strong>正确解法</strong> <span class="lo-tag">AI 推导</span> 思路、步骤、依据、检验。</p>
  </div>
  <div class="lo-callout is-extra">
    <p><strong>同类变式</strong> <span class="lo-tag">AI 原创模拟题</span> ……（附答案）</p>
  </div>`,
  '科目 / 错题来源 / 统计时间'
);

const WRONGS_MD = markdownDocTemplate(
  WRONGS_OUTLINE,
  `| 知识点 | 错题数 | 主要错因 | 重做优先级 |
| --- | --- | --- | --- |
| …… | …… | …… | 高/中/低 |

### 第 1 题（【原题】）

题干……

**我的作答**（【原答案】）：……

> [!WARNING]
> 错因诊断：……

**正确解法**（【AI 推导】）：……

**同类变式**（【AI 原创模拟题】）：……（附答案）`
);

const CHEATSHEET_OUTLINE = ['适用范围与使用说明', '核心概念对照表', '公式/定理速查（含条件）', '易混点对比', '常用解题方法索引', '高频结论与反例', '自测抽查与答案'];

const CHEATSHEET_HTML = htmlDocTemplate(
  CHEATSHEET_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>使用说明</strong>：适用课程/考试，覆盖范围，建议复习方式（先回忆再看表）。</p>
  </div>
  <div class="lo-grid">
    <div class="lo-card"><div class="lo-card-title">公式名</div><p>$公式$</p><p class="lo-muted">条件：…… 符号：…… 常见误用：……</p></div>
    <div class="lo-card"><div class="lo-card-title">对照概念</div><p>相同点 / 不同点 / 使用场景</p></div>
  </div>
  <table>
    <thead><tr><th>易混点</th><th>错误做法</th><th>正确做法</th><th>原因</th></tr></thead>
    <tbody><tr><td>……</td><td>……</td><td>……</td><td>……</td></tr></tbody>
  </table>`
);

const CHEATSHEET_MD = markdownDocTemplate(
  CHEATSHEET_OUTLINE,
  `> [!TIP]
> 先合上资料回忆，再对照本表查漏；表中每个公式都保留适用条件。

| 公式/定理 | 表达式 | 适用条件 | 常见误用 |
| --- | --- | --- | --- |
| …… | $...$ | …… | …… |

| 易混点 | 错误做法 | 正确做法 | 原因 |
| --- | --- | --- | --- |
| …… | …… | …… | …… |`
);

const REPORT_OUTLINE = ['摘要与关键词', '研究背景与问题', '文献综述与理论基础', '研究方法与设计', '结果与分析', '讨论与结论', '局限性与展望', '参考文献', '附录'];

const REPORT_HTML = htmlDocTemplate(
  REPORT_OUTLINE,
  `  <div class="lo-callout is-summary">
    <p><strong>摘要</strong>：目的、方法、主要结果与结论（200–300 字），关键词 3–5 个。</p>
  </div>
  <div class="lo-callout is-note">
    <p><strong>资料与数据说明</strong>：数据来源、时间范围、可靠性；引用文献只列真实可核对来源，无法核对标“待核实”。</p>
  </div>`,
  '姓名 / 课程 / 日期'
);

const REPORT_MD = markdownDocTemplate(
  REPORT_OUTLINE,
  `> [!IMPORTANT]
> 摘要：目的、方法、主要结果与结论（200–300 字）；关键词 3–5 个。

> [!NOTE]
> 资料与数据说明：来源、时间范围与可靠性；不编造参考文献。`
);

const TECH_OUTLINE = ['概述与适用范围', '环境要求与安装', '快速开始', '核心概念与架构', 'API / 配置参考', '常见任务与示例', '故障排查与常见问题', '安全与注意事项', '变更记录'];

const TECH_HTML = htmlDocTemplate(
  TECH_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>读者与前提</strong>：适用版本、前置知识、示例环境。</p>
  </div>
  <div class="lo-callout is-example">
    <pre><code># 可复制执行的命令或最小示例
command --flag value</code></pre>
    <p class="lo-muted">预期输出：……</p>
  </div>
  <div class="lo-callout is-warn">
    <p><strong>安全提示</strong>：密钥、权限、备份与回滚。</p>
  </div>`,
  '项目 / 版本 / 适用读者'
);

const TECH_MD = markdownDocTemplate(
  TECH_OUTLINE,
  `> [!NOTE]
> 读者与前提：适用版本、前置知识、示例环境。

\`\`\`bash
# 可复制执行的命令或最小示例
command --flag value
\`\`\`

> [!WARNING]
> 安全提示：密钥、权限、备份与回滚。`
);

const POPULAR_OUTLINE = ['从一个问题说起', '直觉图景与生活类比', '核心原理（通俗表述）', '关键概念与常见误解', '科学依据与推导（可选深入）', '应用与延伸', '术语表', '自测与思考'];

const POPULAR_HTML = htmlDocTemplate(
  POPULAR_OUTLINE,
  `  <div class="lo-callout is-tip">
    <p><strong>先想一想</strong>：用一个生活现象或问题引入。</p>
  </div>
  <div class="lo-callout is-warn">
    <p><strong>类比边界</strong>：这个类比能解释什么、在哪里失效。</p>
  </div>
  <div class="lo-callout is-extra">
    <p><strong>深入一步</strong>：可选阅读的推导或数据依据，不确定处标“待核实”。</p>
  </div>`
);

const POPULAR_MD = markdownDocTemplate(
  POPULAR_OUTLINE,
  `> [!TIP]
> 先想一想：从一个生活现象或问题引入。

> [!WARNING]
> 类比边界：这个类比能解释什么、在哪里失效。

> [!NOTE]
> 区分“已证实 / 主流假说 / 仍有争议 / 推测”，引用研究给可核对出处，否则标“待核实”。`
);

const PACK_OUTLINE = ['00_总览与使用指南', '01_试卷解析', '02_知识点讲义', '03_错题本', '04_专项训练', '05_模拟试卷', '06_复习清单'];

const PACK_HTML = htmlDocTemplate(
  PACK_OUTLINE,
  `  <div class="lo-callout is-note">
    <p><strong>使用顺序</strong>：先读总览，再按“解析 → 讲义 → 错题 → 专项 → 模拟 → 清单”推进；只生成用户要求的子文档。</p>
  </div>
  <div class="lo-grid">
    <div class="lo-card"><div class="lo-card-title">文件索引</div><ul><li>文件名 / 用途 / 对应章节</li></ul></div>
    <div class="lo-card"><div class="lo-card-title">来源说明</div><ul><li>【原题】【原答案】【AI 推导】【AI 补充】【AI 原创模拟题】【预测】</li></ul></div>
  </div>`,
  '课程 / 考试 / 适用阶段'
);

const PACK_MD = markdownDocTemplate(
  PACK_OUTLINE,
  `> [!NOTE]
> 使用顺序与文件索引：每个子文档独立成文件，放在同一文件夹，00_总览 给出入口与完成情况。

| 文件 | 用途 | 状态 |
| --- | --- | --- |
| 01_试卷解析.html | 逐题解析 | 已完成 / 未要求 |

> [!IMPORTANT]
> 子文档之间的术语、编号与答案必须一致；只生成用户要求的子文档。`
);

const GENERAL_OUTLINE = ['引言与适用范围', '核心内容', '操作步骤或方法', '常见问题与注意事项', '总结'];

const GENERAL_HTML = htmlDocTemplate(
  GENERAL_OUTLINE,
  `  <ol class="lo-steps">
    <li>第一步：……（前置条件、操作、预期结果）</li>
    <li>第二步：……</li>
  </ol>`
);

const GENERAL_MD = markdownDocTemplate(
  GENERAL_OUTLINE,
  `> [!TIP]
> 使用前先确认适用范围。`
);

const SKILLS: DocumentSkill[] = [
  {
    id: 'pack',
    title: '学习资料包',
    triggers: ['资料包', '学习资料包', '试卷资料包', '整套资料', '资料合集', '完整资料', '大礼包', '打包成一套', '打包'],
    defaultFormat: 'html',
    outline: PACK_OUTLINE,
    sectionGuide:
      '按“一份总览 + 多份独立子文档”组织在同一个文件夹中，不在一个文件里堆全部内容；只生成用户明确要求的子文档，没要求的不编造；00_总览写清用途、使用顺序、来源说明、文件索引与完成情况；每份子文档独立可读、标题明确、编号与术语统一；来源严格按【原题】【原答案】【AI 推导】【AI 补充】【AI 原创模拟题】【预测】标注；完成后说明目录结构和每个文件的用途。',
    checklist: ['总览包含文件索引与使用顺序', '只生成用户要求的子文档', '各子文档独立可读且编号/术语/答案一致', '来源标注完整', '无省略与对话残留', '结尾说明目录结构与入口'],
    htmlTemplate: PACK_HTML,
    markdownTemplate: PACK_MD
  },
  {
    id: 'exam-analysis',
    title: '试卷解析',
    triggers: ['试卷解析', '试卷分析', '试卷讲评', '试题解析', '真题解析', '考题解析', '逐题解析', '卷子分析', '卷面分析'],
    defaultFormat: 'html',
    outline: EXAM_ANALYSIS_OUTLINE,
    sectionGuide:
      '先用一句话说明原卷来源与范围，未获得原卷时明确写“未获得原卷”，严禁编造原题；逐题用【原题】保留题干、选项与分值原貌，【原答案】照录并在有误时用【AI 勘误】说明理由，解析标【AI 推导】并给思路、步骤、依据与检验；按考点统计错因与薄弱点；变式训练标【AI 原创模拟题】；押题或趋势判断标【预测】；最后给可执行的提分与复习计划。',
    checklist: ['原题原貌与来源标注清楚', '未获得原卷时未编造原题', '每题有解析、依据与检验', '原答案有误处有【AI 勘误】', '错因按知识点归类', '变式/预测标注正确', '无省略与对话残留'],
    htmlTemplate: EXAM_ANALYSIS_HTML,
    markdownTemplate: EXAM_ANALYSIS_MD
  },
  {
    id: 'exam',
    title: '试卷 / 模拟题',
    triggers: ['模拟题', '模拟试卷', '试卷', '卷子', '练习册', '习题册', '自测题', '测验', '考题', '真题', '出一套', '出题'],
    defaultFormat: 'html',
    outline: EXAM_OUTLINE,
    sectionGuide:
      '卷头写明科目、时间、满分、题型与分值、答题说明与命题依据；题目按题型分区并标出每题分值，题干条件完整、数据自洽、不超纲，AI 自编题标【AI 原创模拟题】，预测题标【预测】，改编或引用真题必须能说明来源，不能编造真题出处；答案与解析独立成节，逐题给出结论、关键步骤、得分点与检验；末尾给易错提示与时间分配建议。',
    checklist: ['卷头信息完整', '题量与用户要求一致', '每题标明分值且条件自洽', '原创/预测/真题来源标注清楚', '答案与解析逐题齐全', '评分要点清晰', '无省略与对话残留'],
    htmlTemplate: EXAM_HTML,
    markdownTemplate: EXAM_MD
  },
  {
    id: 'wrongs',
    title: '错题本',
    triggers: ['错题本', '错题整理', '错题集', '错题分析', '错题归类', '整理错题', '错题'],
    defaultFormat: 'html',
    outline: WRONGS_OUTLINE,
    sectionGuide:
      '先做错题总览：按知识点统计题数、占比与重做优先级；每题保留【原题】与用户原作答（标【原答案】或“我的作答”），不篡改；错因从概念理解/方法选择/计算失误/审题遗漏/表述不规范中定位；给标【AI 推导】的正确解法（思路、步骤、依据、检验）；每类错题配 1–2 道标【AI 原创模拟题】的变式并附答案；最后给重做时间表与复习安排。用户未提供具体错题时只给可填写的模板和收集清单，不编造用户错题。',
    checklist: ['原题与原作答保留且标注', '每题有明确错因诊断', '正确解法含依据与检验', '有变式训练及答案', '有重做计划', '未编造用户错题', '无省略与对话残留'],
    htmlTemplate: WRONGS_HTML,
    markdownTemplate: WRONGS_MD
  },
  {
    id: 'textbook',
    title: '教材型文档',
    triggers: ['教材', '教材型', '课本', '教科书', '系统教材', '章节教材', '从零学', '系统学习'],
    defaultFormat: 'html',
    outline: TEXTBOOK_OUTLINE,
    sectionGuide:
      '每章先说明在课程中的位置、先修知识与学习目标；概念按“动机→直观→严格定义→正例/非例”讲透；定理写全条件与结论，证明分步给依据并说明直观意义，指出缺少条件时的反例；方法总结写成可执行步骤；例题分基础/综合/拓展三层，含思路、步骤、检验；练习分层并附完整答案与解析；小结用表格或结构说明梳理概念关系与易错点；选学内容用 is-extra 标出。',
    checklist: ['先修知识与目标清楚', '每个概念有定义、直观、正例与非例', '定理条件结论完整且证明透明', '例题分层且有检验', '练习附完整答案解析', '层次区分明确', '无省略与对话残留'],
    htmlTemplate: TEXTBOOK_HTML,
    markdownTemplate: TEXTBOOK_MD
  },
  {
    id: 'notes',
    title: '课堂笔记',
    triggers: ['课堂笔记', '听课笔记', '上课笔记', '随堂笔记', '笔记整理', '整理笔记', '课堂记录'],
    defaultFormat: 'html',
    outline: NOTES_OUTLINE,
    sectionGuide:
      '按老师实际讲授顺序整理，不擅自打乱课堂逻辑；保留定义、条件与公式原貌，课堂例题题干与解答分开写；重点用 is-key、易错用 is-mistake 或 is-warn；不确定或没听清的地方标“待核实”或写成待查问题，不凭空补写；最后给课后自测（附答案）和下节预习提示；文档要能脱离课堂单独复习，不依赖“老师刚才说”这类对话指代。',
    checklist: ['按讲授顺序整理', '概念、条件、公式准确', '课堂例题与解答完整', '疑问标“待核实”而非编造', '有课后自测与答案', '独立可读无对话残留'],
    htmlTemplate: NOTES_HTML,
    markdownTemplate: NOTES_MD
  },
  {
    id: 'handout',
    title: '讲义 / 学习资料',
    triggers: ['讲义', '学习资料', '教案', '讲稿', '课件', '教程', '辅导', '讲解资料'],
    defaultFormat: 'html',
    outline: HANDOUT_OUTLINE,
    sectionGuide:
      '开头写清目的、读者基础、使用场景与来源；学习目标写 3–6 条可检验目标；知识地图说明本章与前后章关系；每个核心知识点给出严格定义（或定理条件）、直观解释、关键推导和 1 个例题，例题含思路、步骤、答案、检验与解析；易错点用对照表列“错误做法 / 正确做法 / 原因”；自测题不少于 5 题且与正文题型对应；答案与解析逐题给出步骤，不能只给结果；基于用户材料时按来源规范标注。',
    checklist: ['覆盖原卷/原材料的每一题或每一考点', '每个知识点有定义、依据和例题', '典型例题均含步骤、检验与解析', '易错点有对比表', '自测题附完整答案与解析', '来源标注完整', '无省略与对话残留'],
    htmlTemplate: HANDOUT_HTML,
    markdownTemplate: HANDOUT_MD
  },
  {
    id: 'review',
    title: '复习提纲 / 考点清单',
    triggers: ['复习提纲', '复习资料', '复习册', '复习包', '考点', '考纲', '知识清单', '提纲', '大纲', '冲刺'],
    defaultFormat: 'html',
    outline: REVIEW_OUTLINE,
    sectionGuide:
      '按章节列出考点、优先级（高/中/低）与常见题型，说明依据范围；公式速查表必须含条件、符号含义与适用场景；典型例题每章至少 1 题并给完整解析与检验；易错点写清错误原因与纠正方法；自测题覆盖高优先级考点并附答案；最后按剩余时间给出复习顺序；预测内容标【预测】，基于原资料的内容按来源规范标注。',
    checklist: ['考点覆盖完整且标注优先级', '公式/定义含适用条件', '例题与解析齐全且含检验', '易错点可操作', '自测附答案', '预测/来源标注正确', '无省略与对话残留'],
    htmlTemplate: REVIEW_HTML,
    markdownTemplate: REVIEW_MD
  },
  {
    id: 'cheatsheet',
    title: '知识总结 / 速查表',
    triggers: ['速查表', '公式速查', '公式表', '知识总结', '知识点总结', '知识速查', '记忆卡', '知识卡片', '思维导图', '一页纸'],
    defaultFormat: 'html',
    outline: CHEATSHEET_OUTLINE,
    sectionGuide:
      '面向快速扫读与考前回忆，表格为主、篇幅紧凑；每个公式/定理写清表达式、适用条件、符号含义与常见误用；易混点用“错误做法 / 正确做法 / 原因”对照表；核心结论可附简短推导或记忆依据，但不能丢条件；提供常用方法索引；附少量自测抽查题与答案；不写大段叙述，不用省略号代替条目。',
    checklist: ['可快速扫读且条目前后一致', '每个公式/定理有条件与符号说明', '易混点对照清晰', '方法索引可查', '自测附答案', '无省略与对话残留'],
    htmlTemplate: CHEATSHEET_HTML,
    markdownTemplate: CHEATSHEET_MD
  },
  {
    id: 'report',
    title: '报告 / 论文 / 总结',
    triggers: ['报告', '学习总结', '总结报告', '实验报告', '读书报告', '汇报', '综述', '论文', '读后感', '研究报告', '学术论文', '调研报告', '课程论文', '文献综述'],
    defaultFormat: 'html',
    outline: REPORT_OUTLINE,
    sectionGuide:
      '摘要用 200–300 字说明目的、方法、主要结果与结论，并给 3–5 个关键词；背景写清问题、范围与研究价值；综述做对比归纳而不是罗列，标出处；方法写清对象、工具、步骤与数据来源；结果用表格或数据支撑并说明可靠性；结论逐条回应目标，区分证据与推测；局限性诚实说明；下一步计划具体可执行；参考文献只列真实可核对的来源，无法核对时标“待核实”，严禁编造作者、年份、DOI、数据或引文；如为课程总结型报告，可按“背景—过程—收获—问题—计划”组织但保留依据。',
    checklist: ['摘要与结论呼应且含关键词', '每节有具体内容与依据', '数据/来源可核对，无编造文献', '问题与改进可执行', '下一步有计划', '区分证据与推测', '无省略与对话残留'],
    htmlTemplate: REPORT_HTML,
    markdownTemplate: REPORT_MD
  },
  {
    id: 'tech',
    title: '技术文档',
    triggers: ['技术文档', '技术手册', '开发文档', 'API 文档', 'api文档', '接口文档', '开发指南', '技术指南', '部署文档', '架构文档', '项目文档', '代码文档', 'readme', 'README'],
    defaultFormat: 'html',
    outline: TECH_OUTLINE,
    sectionGuide:
      '开头说明读者、前置知识与适用版本；安装与命令可复制，标出版本、参数含义与预期输出；示例完整可运行；API/接口写清入参、出参、错误码、权限与限制；配置项列默认值与取值范围；故障排查按“现象→原因→解决”；安全与注意事项覆盖密钥、权限、备份与回滚；不编造未经验证的接口、命令或性能数字，不确定处标“以实际环境为准/待核实”。',
    checklist: ['读者、版本与前提清楚', '命令和示例完整可复制并含预期输出', 'API/配置说明含参数与边界', '故障排查可操作', '安全注意事项完整', '未验证内容有标注', '无对话残留'],
    htmlTemplate: TECH_HTML,
    markdownTemplate: TECH_MD
  },
  {
    id: 'popular',
    title: '科普型文档',
    triggers: ['科普', '科普文章', '科普型', '通俗易懂', '通俗讲解', '趣味讲解', '入门科普', '大众读物', '小白也能懂'],
    defaultFormat: 'html',
    outline: POPULAR_OUTLINE,
    sectionGuide:
      '从读者熟悉的日常现象或问题切入；先给直觉图景和生活类比，再逐项对应回科学原理并说明类比的失效边界；专业术语首次出现用通俗语言解释；明确区分“已证实 / 主流假说 / 仍有争议 / 推测”，预测或推测标【预测】；需要推导时用简单数学或分步文字；常见误解用对照表；不夸大、不标题党、不编造研究或数据，引用研究时给可核对出处，否则标“待核实”；最后给术语表和自测思考题。',
    checklist: ['从问题/现象引入', '类比逐项对应原理并说明边界', '术语有通俗解释', '证据等级与推测标注清楚', '无夸大或编造研究', '有自测思考', '无对话残留'],
    htmlTemplate: POPULAR_HTML,
    markdownTemplate: POPULAR_MD
  },
  {
    id: 'general',
    title: '通用文档 / 手册',
    triggers: ['文档', '手册', '指南', '说明', '操作手册', '使用说明', '整理成文档', '写成文档', 'html', '网页'],
    defaultFormat: 'html',
    outline: GENERAL_OUTLINE,
    sectionGuide:
      '开头说明目的、目标读者、适用范围与使用场景；核心内容按主题分章，每章有明确结论或可执行做法，并写清依据；步骤写成有序列表并说明前置条件、预期结果；常见问题列出问题、原因与解决办法；总结回顾要点与常见误区；内容多时用目录与表格帮助定位；不编造事实或来源，不确定处标“待核实”。',
    checklist: ['目的、读者与适用范围明确', '目录与章节一一对应', '步骤可照着执行并含预期结果', '常见问题有原因与解决办法', '总结覆盖要点', '未编造事实', '无省略与对话残留'],
    htmlTemplate: GENERAL_HTML,
    markdownTemplate: GENERAL_MD
  }
];

const SKILL_ORDER: DocumentSkillId[] = [
  'pack', 'exam-analysis', 'exam', 'wrongs', 'textbook', 'notes', 'handout', 'review',
  'cheatsheet', 'report', 'tech', 'popular', 'general'
];

export function listDocumentSkills(): DocumentSkill[] {
  return structuredClone(SKILL_ORDER.map((id) => SKILLS.find((skill) => skill.id === id)).filter((skill): skill is DocumentSkill => !!skill));
}

export function getDocumentSkill(id: string): DocumentSkill | undefined {
  const found = SKILLS.find((skill) => skill.id === id);
  return found ? structuredClone(found) : undefined;
}

/** Pick the best built-in document skill from the request plus recent user turns (for follow-ups). */
export function matchDocumentSkill(request: string, history: readonly string[] = []): DocumentSkill {
  const haystack = [request, ...history.slice(-3)].join('\n').toLowerCase();
  const fallback = SKILLS.find((skill) => skill.id === 'general') ?? SKILLS[SKILLS.length - 1];
  let best: DocumentSkill = fallback;
  let bestScore = 0;
  for (const id of SKILL_ORDER) {
    const skill = SKILLS.find((item) => item.id === id);
    if (!skill) continue;
    const score = skill.triggers.reduce((sum, trigger) => sum + (haystack.includes(trigger.toLowerCase()) ? 1 : 0), 0);
    if (score > bestScore) {
      best = skill;
      bestScore = score;
    }
  }
  return structuredClone(best);
}

export function chooseDocumentFormat(request: string, skill: DocumentSkill): DocumentFormat {
  const text = request.trim();
  if (/(?:\bmarkdown\b|\.md\b|纯文本|源码|可编辑|方便(?:我|继续)?(?:改|编辑|修改)|用\s*md\b)/i.test(text)) return 'markdown';
  if (/(?:\bhtml\b|网页|网页版|排版|精美|好看|打印版|打印|pdf)/i.test(text)) return 'html';
  return skill.defaultFormat;
}

const FORMAT_LABELS: Record<DocumentOutputFormat, string> = {
  html: '受控 HTML（.html）',
  markdown: 'Markdown（.md）',
  pdf: 'PDF（.pdf）'
};

const PDF_RULES = `${MD_RULES} PDF 交付方式：用 files.export_pdf 直接生成最终 .pdf（把同一份完整 Markdown 正文放在 markdown 参数，传 title 与 .pdf 的 outputPath），不要另外写 .md 或 .html 源稿。`;

const HTML_FORMAT_TOKEN = /\bhtml\b|\.html?\b|网页版|网页格式|网页文件|网页形式|网页讲义|网页报告|网页文档|(?:做成|生成|导出|输出|写成|转成|转为|保存为?|要)\s*网页|受控\s*html/i;
const MARKDOWN_FORMAT_TOKEN = /\bmarkdown\b|\bmd\b|\.md\b/i;
const PDF_FORMAT_TOKEN = /\bpdf\b|\.pdf\b/i;
const EDITABLE_MARKDOWN_HINT = /纯文本|源码|可编辑|方便(?:我|继续)?(?:改|编辑|修改)/i;
const NEGATION_PREFIX = /(?:不要|不用|不需要|无需|别|删掉|删除|清理|清空|移除|去掉|弃用)/g;
const OLD_FILE_PREFIX = /(?:旧版?|旧的?|原来?|之前|已有|历史)\s*$/;
const POSITIVE_AFTER_NEGATION = /[要用写做转改]/;

const EDIT_INTENT = /(?:可编辑|编辑|修改|继续改|改一改|二次整理|源码|纯文本|markdown|\bmd\b|笔记软件|typora|obsidian|notion|版本管理)/i;
const PRINT_INTENT = /(?:打印|纸质|交作业|交给|上交|提交|发给|分享|传阅|装订|A4)/i;
const HTML_INTENT = /(?:网页|预览|排版|精美|好看|美观|配色|交互|目录|分节|提示框|卡片)/;
const CONTENT_RICH_INTENT = /(?:公式|数学|推导|证明|定理|定义|例题|习题|模拟|图示|图形|图表|流程图|示意图|几何|表格|对比|速查)/;

function formatMentionActive(text: string, index: number, length: number): boolean {
  const clauseBefore = text.slice(0, index).split(/[，。；！？,;!?\n]/).pop() ?? '';
  const after = text.slice(index + length, index + length + 8);
  if (/^\s*(?:删掉|删除|清理|移除|去掉|不要|不用|别)/.test(after)) return false;
  if (OLD_FILE_PREFIX.test(clauseBefore)) return false;
  let lastNegationEnd = -1;
  for (const found of clauseBefore.matchAll(NEGATION_PREFIX)) {
    lastNegationEnd = (found.index ?? 0) + found[0].length;
  }
  if (lastNegationEnd >= 0) {
    const between = clauseBefore.slice(lastNegationEnd);
    if (between.length <= 12 && !POSITIVE_AFTER_NEGATION.test(between)) return false;
  }
  return true;
}

function hasActiveFormatToken(text: string, pattern: RegExp): boolean {
  const global = new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g');
  let match: RegExpExecArray | null;
  while ((match = global.exec(text))) {
    if (formatMentionActive(text, match.index, match[0].length)) return true;
    if (!match[0].length) global.lastIndex++;
  }
  return false;
}

/** Formats the user explicitly asked to generate; old-file/delete/negative mentions are ignored. */
export function explicitDocumentFormats(request: string): DocumentOutputFormat[] {
  const text = request.trim();
  if (!text) return [];
  const strong: DocumentOutputFormat[] = [];
  if (hasActiveFormatToken(text, HTML_FORMAT_TOKEN)) strong.push('html');
  if (hasActiveFormatToken(text, MARKDOWN_FORMAT_TOKEN)) strong.push('markdown');
  if (hasActiveFormatToken(text, PDF_FORMAT_TOKEN)) strong.push('pdf');
  if (strong.length) return strong;
  return hasActiveFormatToken(text, EDITABLE_MARKDOWN_HINT) ? ['markdown'] : [];
}

function recommendReason(format: DocumentOutputFormat, skill: DocumentSkill, text: string): string {
  if (format === 'markdown') {
    const detail = /源码|纯文本/.test(text) ? '需要用纯文本源码方式处理' : '需要继续编辑或整理';
    return `你提到${detail}，Markdown 是纯文本，方便修改、同步到笔记软件或继续补充。`;
  }
  if (format === 'pdf') {
    const detail = /打印|纸质|A4|装订/.test(text) ? '需要打印' : /交作业|交给|上交|提交/.test(text) ? '需要提交' : '需要分享或传阅';
    return `你提到${detail}，《${skill.title}》用 PDF 版式固定，打开即可打印、提交或分享。`;
  }
  if (CONTENT_RICH_INTENT.test(text)) {
    return '你的请求包含公式、图示或表格，HTML 在应用内可直接预览，公式、图示与分节排版最清晰。';
  }
  return `《${skill.title}》适合分节、提示框和清晰排版，HTML 在应用内可直接预览，阅读最方便，需要时还能再导出 PDF。`;
}

/** Suggests the best output format from the request cues (used by the confirmation dialog). */
export function recommendDocumentFormat(request: string, skill?: DocumentSkill): DocumentFormatRecommendation {
  const text = request.trim();
  const fallbackSkill = skill ?? getDocumentSkill('general') ?? SKILLS[SKILLS.length - 1];
  const scores: Record<DocumentOutputFormat, number> = { html: 1.2, markdown: 0.4, pdf: 0.3 };
  if (EDIT_INTENT.test(text)) scores.markdown += 4;
  if (PRINT_INTENT.test(text)) scores.pdf += 3.4;
  if (HTML_INTENT.test(text)) scores.html += 1.5;
  if (CONTENT_RICH_INTENT.test(text)) scores.html += 0.8;
  let format: DocumentOutputFormat = 'html';
  let best = scores.html;
  for (const candidate of ['markdown', 'pdf'] as const) {
    if (scores[candidate] > best) {
      format = candidate;
      best = scores[candidate];
    }
  }
  return { format, reason: recommendReason(format, fallbackSkill, text), scores };
}

function normalizeOutputFormats(format: DocumentOutputFormat | readonly DocumentOutputFormat[]): DocumentOutputFormat[] {
  const list = Array.isArray(format) ? format : [format as DocumentOutputFormat];
  const picked = DOCUMENT_OUTPUT_FORMATS.filter((item) => list.includes(item));
  return picked.length ? picked : ['html'];
}

function formatRules(format: DocumentOutputFormat): string {
  if (format === 'html') return HTML_RULES;
  if (format === 'markdown') return MD_RULES;
  return PDF_RULES;
}

const sessionDocumentFormats = new Map<string, DocumentOutputFormat[]>();

/** Remembers the confirmed format for the active turn so ice.read_skill serves matching templates. */
export function setSessionDocumentFormats(sessionId: string | undefined, formats: readonly DocumentOutputFormat[] | undefined): void {
  if (!sessionId) return;
  if (!formats?.length) {
    sessionDocumentFormats.delete(sessionId);
    return;
  }
  if (sessionDocumentFormats.size >= 200 && !sessionDocumentFormats.has(sessionId)) {
    const oldest = sessionDocumentFormats.keys().next().value;
    if (oldest !== undefined) sessionDocumentFormats.delete(oldest);
  }
  sessionDocumentFormats.set(sessionId, normalizeOutputFormats(formats));
}

export function getSessionDocumentFormats(sessionId: string | undefined): DocumentOutputFormat[] | undefined {
  if (!sessionId) return undefined;
  const found = sessionDocumentFormats.get(sessionId);
  return found ? [...found] : undefined;
}

export function documentSkillPromptSummary(skill: DocumentSkill, format: DocumentOutputFormat | readonly DocumentOutputFormat[] = skill.defaultFormat): string {
  const sections = skill.outline.map((item, i) => `${i + 1}. ${item}`).join('；');
  const formats = normalizeOutputFormats(format);
  const labels = formats.map((item) => FORMAT_LABELS[item]).join(' + ');
  const delivery = formats.length === 1
    ? `本轮只交付 ${labels} 这一种格式，不要另外写入或导出其他格式文件。`
    : `本轮只交付 ${labels} 这几种格式，不要额外生成其他格式文件。`;
  const rules = formats.map(formatRules).join(' ');
  return [
    `【文档技能】${skill.title}（id: ${skill.id}；完整规范与模板可用 ice.read_skill 查看）`,
    `输出格式：${labels}。${delivery}${rules}`,
    `内容骨架：${sections}`,
    `各节要求：${skill.sectionGuide}`,
    KNOWLEDGE_PRINCIPLES_COMPACT,
    SOURCE_LABEL_GUIDE,
    `收尾自检：${skill.checklist.join('；')}。`
  ].join('\n');
}

export function documentSkillFullPrompt(skill: DocumentSkill, format: DocumentOutputFormat | readonly DocumentOutputFormat[] = skill.defaultFormat): string {
  const formats = normalizeOutputFormats(format);
  const templates: string[] = [];
  if (formats.includes('html')) templates.push(`【HTML 模板】\n${skill.htmlTemplate}`);
  if (formats.some((item) => item !== 'html')) templates.push(`【Markdown 模板】\n${skill.markdownTemplate}`);
  return [
    documentSkillPromptSummary(skill, formats),
    KNOWLEDGE_PRINCIPLES,
    MATH_DOCUMENT_PRINCIPLES,
    DOCUMENT_WORKFLOW_GUIDE,
    `【可用版式类】${DOC_CLASS_GUIDE}`,
    ...templates
  ].join('\n\n');
}
