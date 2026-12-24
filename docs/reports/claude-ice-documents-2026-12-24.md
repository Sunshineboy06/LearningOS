# Ice 文档生成与排版升级报告（2026-12-24）

对应任务单：`docs/tasks/ice-documents.md`。目标：解决 Ice 生成文档「很简洁、只爱 Markdown、排版和内容分布差」的问题，同时支持 Markdown 文档主题与受控 HTML 文档两条路。

## 完成内容

### 1. 文档意图与提示词（Core）
- `src/lib/companion.ts`：
  - `isArtifactRequest()` 扩充名词（文档、手册、指南、讲稿、教案、课件、复习册/包、习题册、练习册、论文、综述、读书笔记等）、动词（排版、导出）与英文请求；排除“写代码/写函数/简单总结一下这段”等非文档请求；识别「继续补全」按钮的内部提示。
  - 新增 `isDocumentRequest(latest, recentUserTexts)`：当前句为“继续写/继续补全”等追问且前文是文档任务时，继续保持文档模式；普通问答不受影响。
  - `environment()` 支持 `recentUserTexts`；文档任务下不再附加 `TEACHING_POLICY` 的简洁规则和默认“先回答当前问题”提示，普通答疑保持简洁。
  - `ARTIFACT_POLICY` 扩展为：覆盖清单、按文档 skill 骨架写、每节内容要求、默认受控 HTML / 按需 Markdown、提示框与表格规范、禁止“略/其余同理”、来源标注、独立可读（禁对话残留）、结尾报告字数/章节/题数/答案/来源/入口。
- `src/lib/chat-store.ts`：把最近用户消息传给 `environment()`，支持续写追问继承文档模式。
- `src/lib/ice/document-skills.ts`：13 个内置文档 skill（`pack` 资料包、`exam-analysis` 试卷解析、`exam` 试卷/模拟题、`wrongs` 错题本、`textbook` 教材型、`notes` 课堂笔记、`handout` 讲义、`review` 复习提纲、`cheatsheet` 速查表、`report` 报告/论文/总结、`tech` 技术文档、`popular` 科普型、`general` 通用文档），包含触发词、内容骨架、每节写作要求、收尾自检和内嵌 HTML/Markdown 模板；默认 HTML，用户明确要 Markdown/可编辑/源码时切 Markdown。
  - 新增通用规范导出：`KNOWLEDGE_PRINCIPLES` / `KNOWLEDGE_PRINCIPLES_COMPACT`（目的优先、准确真实、完整、认知顺序、知识层次、自洽独立可读、结构化、推导透明、主动学习、信息密度、视觉语义、可验证可维护）、`MATH_DOCUMENT_PRINCIPLES`（定义/定理条件/方法选择/推导不跳步/特例与量纲检验等）、`SOURCE_LABEL_GUIDE`（【原题】【原答案】【AI 推导】【AI 补充】【AI 原创模拟题】【预测】，原答案有误标【AI 勘误】，禁止编造题源/文献/数据）。
  - `documentSkillPromptSummary`（每轮自动注入的紧凑摘要）含 skill 骨架、格式规则、紧凑原则与来源规范；新增 `documentSkillFullPrompt`（`ice.read_skill` 返回完整原则 + 数学原则 + 流程 + 版式类 + 模板），控制系统提示体积。
- 新工具 `ice.list_skills`、`ice.read_skill`（`names.ts`、`manifest.ts`、`gateway.ts`，沿用现有 `ice` 分组并加入默认加载能力），只读、无副作用。
- `src/lib/ice/turn.ts`：系统提示词把“格式、结构、版式完全自由”替换为文档工作流；命中文档任务时自动注入匹配 skill 的紧凑摘要（骨架、格式、版式类、自检），完整模板由 `ice.read_skill` 按需读取；续写追问沿用前文 skill。

### 2. 受控 HTML、Markdown 提示框与 PDF 模板（Core）
- `src/lib/html-reader.ts`：
  - 新增 `DOC_CLASS_NAMES` 白名单（布局 `lo-doc/lo-cover/lo-toc/lo-section/lo-grid/lo-card/...`、提示框 `lo-callout` + `is-key/is-definition/is-note/is-tip/is-warn/is-mistake/is-extra/is-example/is-question/is-answer/is-summary`、辅助 `lo-goals/lo-steps/lo-tag/lo-muted/lo-print-only/lo-screen-only`）；`sanitizeDocClasses()` 只保留白名单 token，其余 class 丢弃。
  - 允许受限 `id`（仅标题、section、article、div、p、span、li、table、figure、details，格式 `[A-Za-z][A-Za-z0-9_-]{0,47}`）和同文档锚点 `href="#id"`；`<style>`、脚本、事件属性、远程资源继续禁止。落库序列化保留 class/id，`library.save_markdown` 往返后仍保留。
- `src/lib/markdown.ts`：`parseMarkdown()` 识别 `> [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION]`，`blockquote` 新增 `alert` 字段；`markdownToBlocks` 会剥离标记行，朗读不读 `[!NOTE]`；新增 `splitMathSegments()` 把文本中的 `$...$` / `$$...$$` 切成文本与公式段（未闭合的 `$5` 不误判）。
- `src/lib/print-html.ts`：Markdown 与 HTML 两条输入路径共用一套文档样式；Markdown 自动加封面页眉、标题数 ≥4 自动生成目录（带锚点）、提示框样式；HTML 路径保留白名单 class/id 与锚点，并通过 `htmlNodesHtml()` 在文本节点中把 `$...$` / `$$...$$` 转成 MathML；`thead`/`tfoot` 跨页重复、`li` orphans/widows、`figure` 不撕裂；`lo-callout` 新增定义/错因/拓展配色。`ConvertView`、`GeneratedFilePreview`、`files.export_pdf` 共用。
- `src/lib/artifact-review.ts`：
  - 解析字数目标（支持“不少于 3000 字 / 3千字”，跳过“以内/不超过/最多”等上限），低于目标 75% 提示 `字数不足（目标 N 字，当前 M 字）`；
  - 检测“其余同理/此处省略/不再赘述/自行补充/从略”等占位省略，提示 `疑似省略 N 处`；
  - HTML 文档先转 Markdown 风格纯文本再统计章节/题数/字数，标签和属性不计入字数；
  - 新增对话残留检测：文档任务中统计“根据你刚发的/上一条消息/如果你需要我可以继续/希望这份文档对你有帮助”等，返回 `dialogueResidue` 并提示 `疑似对话残留 N 处（文档需独立可读）`（普通问答不启用）；
  - 续写提示要求保持原格式补齐缺章/缺题/字数/省略处，补来源标注并清理对话残留。
- `src/lib/index.ts`：additive 导出文档 skill 相关函数/类型、`DOC_CLASS_NAMES`、`sanitizeDocClasses`、`MdAlert`、`isDocumentRequest`、`splitMathSegments`、`KNOWLEDGE_PRINCIPLES`、`SOURCE_LABEL_GUIDE` 等。

### 3. UI 文档排版（UI）
- `src/components/SafeMarkdown.svelte`：渲染 Markdown 提示框（标签 + 分主题配色）；文档模式（`.markdown-body`）继承阅读器字号与行距，修复 Markdown 资料无视阅读字号设置（原 `.safe-md` 硬编码 14.5px）的问题；增强 H1–H3 层级、段落、引用、表格表头留白；聊天 `compact` 保持原样。
- `src/components/reader/HtmlReader.svelte`：内置 `lo-*` 屏幕样式（封面、目录、分节、网格卡片、提示框含 is-definition/is-mistake/is-extra、目标/步骤列表、标签、打印/屏幕专用类）；阅读高亮/专注类与节点原有 `lo-*` class 合并不再覆盖；点击 `#id` 锚点在阅读区滚动并短暂高亮，不走外部链接打开；文本中的 `$...$` / `$$...$$` 渲染为 MathML（复用新建的 `src/components/MathMl.svelte`）。
- `src/components/chat/GeneratedFilePreview.svelte`：Markdown 预览套用文档字体与行距；HTML 预览沿用 HtmlReader 新主题。
- `src/views/ReaderView.svelte`：朗读加载中点击其他段落也可从该段重新开始；配合 SafeMarkdown 恢复 Markdown 阅读字号继承。
- `src/components/reader/readerViewHtml.test.ts`：更新 id 断言以匹配新的“安全锚点 id 允许”契约。

### 4. 新增测试
- `src/lib/ice/document-skills.test.ts`（5）、`src/lib/ice/document-turn.test.ts`（3）、`src/lib/ice/document-pipeline.test.ts`（2）、`src/lib/doc-format.test.ts`（7，含 HTML/PDF 公式与语义类白名单）、`src/lib/artifact-review-doc.test.ts`（5，含对话残留）。
- 扩展 `src/components/reader/HtmlReader.test.ts`（6，含 MathML 渲染）、`src/components/chat/GeneratedFilePreview.test.ts`。

## 验证结果

- 本次改动相关针对性用例（均通过）：
  - `src/lib/companion-policy.test.ts`、`artifact-review.test.ts`、`artifact-review-doc.test.ts`、`markdown.test.ts`、`html-visual-reading.test.ts`、`doc-format.test.ts`、`ice/document-skills.test.ts`、`ice/document-turn.test.ts`、`ice/document-pipeline.test.ts`、`ice/runtime.test.ts`、`ice/organize-tools.test.ts`、`ice/workspace-local.test.ts`（单跑通过）。
  - UI：`src/components/reader/HtmlReader.test.ts`、`readerViewHtml.test.ts`、`src/components/chat/GeneratedFilePreview.test.ts`、`ArtifactReview.test.ts`、`SafeMarkdown.diagram.test.ts`、`SafeMarkdown.garble.test.ts`、`src/views/ReaderView.test.ts`。
  - 最新一轮汇总：7 个文件 37 项通过；此前相关批次 95 项、24 项、18 项均通过。
- `npm run check`：`1712 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`（其他会话的语音包类型问题已修复后复跑）。
- `npm test`：`260 passed (260)`，`2269 passed (2269)`，0 失败。
- `npm run build`：构建成功（10.42s），仅有既有大 chunk 提示（`pdf` 414.89 kB、`BlurText` 450.16 kB），无错误。
- 浏览器预览（本会话独立 `dev-isolated`，端口 5174，已停止）：
  - 在页面内通过应用库创建一篇受控 HTML 讲义与一篇 Markdown 讲义并打开阅读：
    - HTML：`.lo-doc` 生效，封面标题 37.9px 无衬线居中，`.lo-callout.is-key` 有底色/左边框/圆角，`.lo-grid` 为 CSS grid（2 列卡片），`#sec-1` 等 id 保留，目录链接 `#sec-1` 存在；点击 `#sec-3` 后目标元素获得 `lo-anchor-hit` 并滚动。
    - Markdown：`> [!WARNING]` / `> [!TIP]` 渲染为带“注意/提示”标签的提示框（琥珀/绿色），正文不出现 `[!WARNING]`；`.safe-md` 计算字号 19px 与 `.markdown-body` 一致（修复前固定 14.5px），H2 带主题色左边框。
    - `renderPrintableHtml` 在真实浏览器中对两份文档均产出带 `lo-cover`、`lo-toc`、`lo-callout` 样式的 HTML，Markdown 目录自动生成 4 个 `#doc-sec-` 锚点，无 `<script>`。
  - 第二轮补充预览（公式与新提示框）：在受控 HTML 讲义中放入 `$f(x)=x^2$`、`$$\lim_{x \to x_0} f(x)=f(x_0)$$`、`$x \ne 0$` 及 `is-definition / is-mistake / is-extra` 提示框，阅读器实际渲染出 MathML（`<math display="inline/block">`、`msup`、`munder`/`msub`），无原始 `$` 残留；三类提示框分别为蓝/红/紫底色与左边框，截图确认排版正常。
  - 截图已由预览工具确认（HTML 封面/目录、卡片网格、提示框；Markdown 提示框与字号继承；公式与定义/易错/拓展提示框）。

## 未执行 / 已知限制

- **未用真实模型重跑**：本轮未调用真实 API 做 HTML/Markdown 两版文档的端到端对照（避免与另一会话的 Dev/密钥状态互相影响），文档 skill 注入与工具链由单测与浏览器 DOM 验证覆盖。
- **桌面 Tauri 手工 E2E 未执行**，未运行 `npm run beta:build`；真实 PDF 字节生成依赖桌面本地服务的 Edge/Chrome，本轮只验证了 `renderPrintableHtml` 的 PDF 输入 HTML。
- **既有工作树保护**：`turn.ts`、`manifest.ts`、`gateway.ts`、`runtime.ts`、`chat-store.ts` 等文件包含其他未提交改动（DSML 解析、动态能力加载、续跑等），本次已在其上增量修改，未回退或覆盖。
- 已知交互细节：HTML/Markdown 文档在阅读器中会出现“资料标题（阅读器页头）+ 文档内标题/封面”两处标题；`library.read_article` 对 HTML 资料返回纯文本块而非 `rawHtml`（Ice 回读已落库文档需读工作区文件）；PDF 无页码（`--no-pdf-header-footer`）；未实现用户自定义 skill 编辑器。