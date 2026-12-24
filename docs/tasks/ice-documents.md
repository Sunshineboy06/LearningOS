# Ice 文档生成与排版升级（2026-12-24）

目标：让 Ice 生成文档时不再「很简洁 + 纯 Markdown 堆叠」：内置文档 skill 约束内容分布；交付型文档默认受控 HTML（`lo-*` 版式类），用户要 Markdown 时输出完整 Markdown 并套用文档主题；预览、资料库阅读、PDF 三处排版一致。

## 分工与文件范围

- Core（Codex）：`src/lib/companion.ts`、`src/lib/chat-store.ts`、`src/lib/ice/document-skills.ts`（新）、`src/lib/ice/names.ts`、`src/lib/ice/manifest.ts`、`src/lib/ice/gateway.ts`、`src/lib/ice/turn.ts`、`src/lib/html-reader.ts`、`src/lib/markdown.ts`、`src/lib/print-html.ts`、`src/lib/artifact-review.ts` 及对应 `*.test.ts`。
- UI / 协调（Claude）：`src/components/SafeMarkdown.svelte`、`src/components/reader/HtmlReader.svelte`、`src/components/chat/GeneratedFilePreview.svelte`、`src/views/ReaderView.svelte`（样式）、`src/lib/index.ts`（additive 导出）、`docs/tasks/`、`docs/reports/`。
- 验证（DeepSeek）：完整门禁与回归；不直接覆盖上述文件。

## 契约

### 1. 内置文档 skill

`src/lib/ice/document-skills.ts` 导出：

```ts
type DocumentSkillId =
  | 'handout' | 'review' | 'exam' | 'exam-analysis' | 'textbook' | 'notes' | 'wrongs'
  | 'cheatsheet' | 'report' | 'tech' | 'popular' | 'pack' | 'general';
interface DocumentSkill {
  id: DocumentSkillId;
  title: string;
  triggers: string[];
  defaultFormat: 'html' | 'markdown';
  outline: string[];
  sectionGuide: string;
  checklist: string[];
  htmlTemplate: string;
  markdownTemplate: string;
}
listDocumentSkills(): DocumentSkill[]
getDocumentSkill(id: string): DocumentSkill | undefined
matchDocumentSkill(request: string, history?: readonly string[]): DocumentSkill
chooseDocumentFormat(request: string, skill: DocumentSkill): 'html' | 'markdown'
documentSkillPromptSummary(skill: DocumentSkill, format?: 'html' | 'markdown'): string
documentSkillFullPrompt(skill: DocumentSkill, format?: 'html' | 'markdown'): string
```

- `handout` 讲义：封面 → 学习目标 → 知识地图/目录 → 分章（概念/定理条件/推导/例题+解析）→ 易错点对照表 → 自测+答案 → 小结。
- `review` 复习提纲：考点与权重 → 公式/定义速查 → 典型例题 → 易错点 → 自测 → 优先级建议。
- `exam` 试卷/模拟题：卷头 → 题型分区（分值）→ 答案与解析 → 评分要点/易错提示。
- `exam-analysis` 试卷解析：试卷概况 → 原题与原答案 → 逐题解析 → 错因诊断 → 归类与变式 → 提分计划 → 勘误表。
- `textbook` 教材型：章节定位 → 先修 → 概念（定义/直观/例与非例）→ 定理与证明 → 方法 → 分层例题 → 练习 → 小结。
- `notes` 课堂笔记：课程定位 → 课堂要点 → 概念公式 → 课堂例题 → 重点易错 → 疑问与待核实 → 课后自测。
- `wrongs` 错题本：错题总览 → 按知识点归类 → 原题与原作答 → 错因诊断 → 正确解法 → 同类变式 → 重做计划。
- `cheatsheet` 知识总结/速查表：概念对照 → 公式/定理速查（含条件）→ 易混点对比 → 方法索引 → 高频结论与反例 → 自测抽查。
- `report` 报告/论文/总结：摘要与关键词 → 背景 → 综述 → 方法 → 结果 → 讨论结论 → 局限 → 参考文献 → 附录。
- `tech` 技术文档：概述 → 环境安装 → 快速开始 → 概念架构 → API/配置 → 示例 → 排障 → 安全 → 变更记录。
- `popular` 科普型：问题引入 → 直觉与类比 → 原理解释 → 概念与误解 → 依据与推导 → 应用 → 术语表 → 自测思考。
- `pack` 学习资料包：00_总览与使用指南 + 01_试卷解析 + 02_知识点讲义 + 03_错题本 + 04_专项训练 + 05_模拟试卷 + 06_复习清单（只生成用户要求的子文档，放同一文件夹）。
- `general` 通用文档/手册：标题 → 目录 → 引言 → 分章正文 → 总结。

通用原则与来源标注（`document-skills.ts` 同步导出，`documentSkillFullPrompt` 与 `ice.read_skill` 返回完整版，系统提示只注入紧凑版）：
- `KNOWLEDGE_PRINCIPLES` / `KNOWLEDGE_PRINCIPLES_COMPACT`：目的优先、准确真实、完整不省略、认知顺序、知识层次、自洽且独立可读、结构化、推导透明、主动学习、信息密度、视觉语义、可验证与可维护。
- `MATH_DOCUMENT_PRINCIPLES`：定义/定理条件/方法选择/推导不跳步/几何文字说明/充分必要/特例与量纲检验/公式写法。
- `SOURCE_LABEL_GUIDE`：`【原题】`、`【原答案】`、`【AI 推导】`、`【AI 补充】`、`【AI 原创模拟题】`、`【预测】`，原答案有误标 `【AI 勘误】`；禁止编造原题、文献、数据与真题来源，不确定标“待核实”。
- 格式：默认 `html`；请求含 Markdown/`.md`/纯文本/源码/可编辑/方便改 → `markdown`；含 HTML/网页/排版/打印/PDF → `html`。
- 工具：`ice.list_skills`（只读，无参数）、`ice.read_skill`（只读，必填 `id`）；沿用 `ice` 分组，不改 `types.ts`。两者加入 `DEFAULT_ICE_CAPABILITY_NAMES`。

### 2. 文档意图与提示词

- `isArtifactRequest()` 扩充名词（文档、手册、指南、讲稿、教案、课件、复习册/包、习题册、练习册、论文、综述、读书笔记等）与英文请求；排除“写代码/写函数/简单总结一下这段”等。
- 新增 `isDocumentRequest(latest, recentUserTexts?)`：当前句为“继续写/继续补全/把剩下的写完”等续写追问且前文是文档任务时，继续视为文档任务。
- `environment()`：文档任务不再附加 `TEACHING_POLICY` 的简洁规则与默认“先回答当前问题”提示；普通答疑不变。
- `turn.ts`：Ice 系统提示词去掉“格式、结构、版式完全自由”，改为文档工作流（匹配 skill、默认 HTML、`files.write` 分章 append、`files.export_pdf`、`library.save_markdown`）；命中文档任务时注入当前 skill 紧凑摘要。
- `ARTIFACT_POLICY` 保留常量名，扩展为：覆盖清单、按 skill 骨架写、每节内容要求、默认 HTML/按需 Markdown、提示框与表格、禁止“略/其余同理”、结尾报告字数/章节/题数/答案/入口。

### 3. 受控 HTML 版式类（安全白名单）

仅以下 `lo-*` / `is-*` class 允许通过 `sanitizeReadableHtml`，其余 class 丢弃；`<style>`、事件属性、脚本、远程资源继续禁止：

- 布局：`lo-doc`、`lo-cover`、`lo-cover-title`、`lo-cover-sub`、`lo-cover-meta`、`lo-toc`、`lo-toc-title`、`lo-section`、`lo-page-break`、`lo-grid`、`lo-card`、`lo-card-title`
- 提示框：`lo-callout` + `is-key`（核心/重点）、`is-definition`（定义）、`is-note`（说明）、`is-tip`（方法/提示）、`is-warn`（警示/条件）、`is-mistake`（易错/错因）、`is-extra`（拓展/选学）、`is-example`（例题）、`is-question`（题目）、`is-answer`（答案/解析）、`is-summary`（小结）
- 辅助：`lo-goals`、`lo-steps`、`lo-tag`、`lo-muted`、`lo-print-only`、`lo-screen-only`

锚点：`id` 允许 `^[A-Za-z][A-Za-z0-9_-]{0,47}$`，仅限标题/section/article/div/p/span/li/table/figure/details；`href="#id"`（同格式）允许，点击在阅读区滚动到目标；其他协议校验不变。

### 3b. 数学公式在 HTML / PDF 中的渲染

- `splitMathSegments(text)`（`markdown.ts` 导出）识别文本中的 `$...$`（行内）与 `$$...$$`（独立块），不匹配未闭合的 `$5`。
- `HtmlReader` 文本节点中的公式渲染为 MathML（`MathMl.svelte`），行内 `.md-math-inline`、独立 `.md-math-block`；`print-html.ts` 的 HTML 路径同样在文本节点中转换，PDF 输出 `<math>`。
- HTML 文档规则引导 Ice 直接写 `$...$` / `$$...$$`，不引入外部公式库。

### 4. Markdown 提示框

`parseMarkdown()` 识别 `> [!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`（可带标题），`blockquote` 块新增可选 `alert` 字段；`collectPlainBlocks` 剥离标记，朗读不读 `[!NOTE]`。

### 5. PDF 模板

`renderPrintableHtml` 的 Markdown 与 HTML 两条路径共用一套文档样式（含 `lo-*` 打印样式、`lo-screen-only` 隐藏、`lo-print-only` 显示）；Markdown 自动加封面页眉与目录（标题 ≥4 时，带锚点）；HTML 路径保留白名单 class/id 以支持目录跳转。

### 6. 产出验收

`analyzeArtifactOutput` 只增字段：解析字数目标（跳过“以内/不超过/最多”，低于目标 75% 提示“字数不足（目标 N 字，当前 M 字）”）、统计省略短语（“略/其余同理/此处省略/不再赘述/自行补充”等）给出“疑似省略 N 处”、统计对话残留（“根据你刚发的/上一条消息/如果你需要我可以继续”等）给出 `dialogueResidue` 与“疑似对话残留 N 处（文档需独立可读）”（仅文档任务启用）；续写提示要求保持原格式补齐缺章/缺题/字数/省略/来源标注并清理对话残留。

## 验证清单

- 单测：`companion-policy.test.ts`、`artifact-review.test.ts`、`artifact-review-doc.test.ts`、`doc-format.test.ts`、`html-visual-reading.test.ts`、`markdown.test.ts`、`ice/document-skills.test.ts`、`document-turn.test.ts`、`document-pipeline.test.ts`、`ice/runtime.test.ts`、`organize-tools.test.ts`；UI：`HtmlReader.test.ts`、`GeneratedFilePreview.test.ts`、`ArtifactReview.test.ts`、`ReaderView.test.ts`。
- 完整门禁：`npm run check`、`npm test`、`npm run build`。
- 预览：HTML 讲义（封面/目录/分章/提示框/表格/自测+答案）与 Markdown 版各一次，预览/资料库阅读/PDF 一致，目录可跳，字号可调；「继续补全」保持格式；普通答疑仍简洁。
- 已知限制：PDF 无页码；不恢复 `<style>`；不做自定义 skill 编辑器。