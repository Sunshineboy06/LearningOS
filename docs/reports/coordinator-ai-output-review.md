# Coordinator — AI 输出格式放宽、数学公式渲染与生成后审核

日期：2026-12-23

## 本轮做了什么

针对用户要求“考点梳理以及其他输出不限制 Ice 的输出格式，但 LaTeX 和其他数学公式排版一定要不乱码，生成好之后要审核再输出”，本轮做了三块改动。

### 1. 去掉过死的输出格式限制

- `src/lib/exam-outline.ts`：移除 `OUTLINE_GROUNDING` 中“只输出中文 Markdown 和 LaTeX，不要用代码围栏，不要写开场白、解释或结尾说明”以及固定“多级标题、加粗、列表或表格”的要求；改为“输出格式、版式、结构和表达方式完全由你自由决定”。仍保留资料依据、禁止编造、写完整等事实性要求，以及“数学公式用规范 LaTeX 排版、确保正确渲染、不乱码”的公式要求。
- `src/lib/exam-plans-store.ts`：其他考试讲义（考前一晚、考试当天早晨、完整复习讲义）不再要求固定“输出中文 Markdown 和 LaTeX”，改为“版式自由，清晰易读即可；数学公式请用规范 LaTeX 排版，确保公式正确渲染、不乱码”。
- `src/lib/ice/turn.ts` 与 `src/lib/agent/registry.ts`：在 Ice / 伴学 Agent 的系统提示中明确“自然语言回答的格式、结构、版式完全自由，清晰易读即可；涉及数学公式时使用规范 LaTeX，确保公式正确渲染、不乱码”。工具调用控制块仍然保留既有协议，这是功能协议而不是回答版式限制。
- 工具审核提示 `AI_REVIEW_PROMPT` / `OUTLINE_REPAIR_PROMPT` 明确要求“不限制输出格式，原文是什么结构、版式、风格就保持什么”，只修乱码与公式错误。

### 2. 加强 LaTeX / 数学公式渲染与防乱码

`src/lib/markdown.ts`：

- 扩充 LaTeX 命令支持，避免常见 AI 公式命令落到原始文本：
  - 关系/符号：`\leqslant`、`\geqslant`、`\lesssim`、`\gtrsim`、`\nless`、`\ngtr`、`\precsim`、`\subsetneq`、`\coloneqq`、`\triangleq`、`\nmid`、`\shortmid`、`\colon`、`\ominus`、`\oslash`、`\bigcirc` 等；
  - 箭头：`\longrightarrow`、`\Longrightarrow`、`\longmapsto`、`\hookrightarrow`、`\rightleftharpoons`、`\nearrow`、`\searrow`、`\rightsquigarrow` 等；
  - 装饰/结构：`\boxed`、`\fbox`、`\cancel`、`\overset`、`\underset`、`\stackrel`、`\xrightarrow`/`\xleftarrow` 系列、`\overrightarrow`/`\overleftarrow`、`\middle`、`\substack`、`\pmod`、`\bmod`、`\not`、`\operatorname*`、`\textcolor`/`\color`、`\phantom`、`\multicolumn`/`\multirow`、`\tag`、`\ref`/`\eqref`、`\rule`、`\hspace`/`\vspace`；
  - 环境：新增 `alignedat`、`alignat`、`equation`、`rcases`、`subarray`、`array*` 等；
  - 旧式声明 `\rm`、`\bf`、`\it` 等安全忽略，`\hline`、`\cline` 等安全忽略。
- 未知命令不再回退为 `\cmd` 原始反斜杠文本，而是按可读文本渲染；同时本地审核会把它作为 `unknown-command` 报告，交给 AI 校对修复。
- 行内公式新增 `\[...\]`、`$$...$$` 及双反斜杠转义 `\\(...\\)` / `\\[...\\]` 支持；表格单元格拆分也同步支持这些定界符。
- 修复块级 `$$...$$` / `\[...\]` 单行公式后跟正文时把后续正文吞进公式的问题。
- 新增 `normalizeMathMarkdown()`：
  - 自动把正文中裸写的常见 LaTeX 命令（如 `\frac{1}{2}`、`\sqrt{x}`、`\alpha`）包成 `$...$`；
  - 自动把裸写的 `\begin{...}...\end{...}` 块和单独成行的裸公式包成块级公式；
  - 跳过代码围栏、行内代码块、已有行内/块级数学公式，避免重复处理；
  - `parseMarkdown()` 在解析前统一调用它，因此 `SafeMarkdown` 以及所有走 Markdown AST 的页面都会受益。
- 新增 `auditMathMarkdown()` 本地审核器：检查乱码之外，还检查未闭合 `$`/`$$`/`\(`/`\[`/双反斜杠定界符、裸 LaTeX 正文命令、公式内未知命令、花括号不配对、`\left`/`\right` 不配对、`\begin`/`\end` 环境不配对、空公式等；对 `aligned` 中 `\\[4pt]` 这类行距不会误报。

### 3. 生成后审核再输出

- 新增 `src/lib/ai-review.ts`：
  - `reviewGeneratedText(input, { repair, signal })`：先做本地乱码修复（`repairGarbledText`）与公式规范化/审核（`auditMathMarkdown`）；只有本地仍发现问题时才调用一次模型校对（`AI_REVIEW_PROMPT`，只修乱码和公式，不限制格式）；之后再次本地检查；
  - `ok` 仅在仍存在致命乱码或公式问题时为 false；未知命令等警告会尝试 AI 修复，若仍无法修复则按可读文本安全渲染；
  - `reviewTextLocally` 供 JSON/结构化输出做本地审核，避免模型校对返回散文破坏 JSON。
- 各输出链路接入：
  - **考点梳理**（`exam-plans-store.ts`）：生成 → `cleanOutlineOutput` → 本地 + AI 审核 → 再保存/显示；修订版审核不过仍保留原版并报错，新梳理审核不过回退本地梳理。
  - **其他考试讲义**（`exam-plans-store.ts`）：通过 `compose()` 生成并审核后保存。
  - **课堂笔记草稿 / 学习小结**（`compose()` 在 `study-ai.ts`）：缓冲模型输出，审核完成后只发出一次审核后的文本，不再把原始增量直接推给界面；`lessons-store.ts` 的板书识别结果也做本地审核。
  - **Ice 正常对话**（`ice/runtime.ts` + `ice/turn.ts`）：`IceRuntime` 不再在生成过程中发 `delta`；最终回答和带工具轮次的自然语言说明先审核，再通过 `delta` 事件发出审核后的文本，最后 `done`。工具步骤 `thinking`/`step` 仍保持实时反馈。写入工具未成功时的失败收口逻辑保持不变。
  - **英语 Coach**（`english-coach/harness.ts`）：最终回复审核后再写入会话并发出 `delta`。
  - **普通对话直连分支**（`chat-store.ts`）：缓冲生成（内部保留部分文本用于取消/出错恢复），审核后一次性发出并保存；同时保留中止/失败时保存部分生成内容的既有行为。
  - **旧版伴学 Agent / `investigate`**（`agent/runner.ts`、`study-agent.ts`）：最终自然语言回答审核后再发 `delta` 和返回；工具控制块不会泄露到界面。
  - **AI 出题与笔记建议**（`exams-store.ts`、`exam-practice/generate.ts`、`notes-store.ts`）：对解析后的题干、选项、答案、解析、建议正文做本地乱码/公式规范化。
- 测试同步：
  - 新增 `src/lib/ai-review.test.ts`；
  - `markdown.test.ts` 增加扩展命令、行内 `\[...\]`/`$$...$$`/双转义、尾随正文、公式审核与裸公式规范化测试；
  - `exam-outline.test.ts` 增加提示词无格式限制断言、考点公式审核修复、其他考试讲义乱码审核测试；
  - `ice/runtime.test.ts` 增加最终回复先审核再发 `delta`/`done` 测试；
  - `chat-turn.test.ts`、`chat.test.ts` 更新为新行为：最终审核文本只发一次；中止测试改为在中途由模拟响应流触发中止，继续验证取消时保存部分文本；新增普通对话审核后输出测试。

## 没有做什么及原因

- 没有引入新的第三方 LaTeX 渲染库或依赖：保持零依赖、零 `{@html}` 的现有 MathML AST 渲染，避免包体增大和 CSP/安全回退。
- 没有对所有次要 AI 输出（例如阅读翻译、英语写作批改、部分摘要）增加额外的 AI 校对请求：这些路径继续走 `SafeMarkdown` 的本地公式规范化与乱码修复；主学习输出（考点梳理、讲义、课堂笔记、小结、对话与出题）已接入审核。这样避免为普通短文本增加一次模型调用和延迟。
- 没有把“生成中逐字显示”保留为默认：按要求改为“生成好 → 审核 → 再输出”，所以最终回答在审核完成前不会显示原文；`thinking`/工具步骤仍实时显示。若未来希望恢复逐字流式，需要另设“未审核草稿”明确标识，且与本轮要求冲突，暂未做。
- 没有提交工作树改动；上一轮上线前修复的 `ReadingImport.svelte`、`ReadingHomeView.svelte`、`ReadingHomeView.test.ts` 与 `docs/reports/coordinator-prerelease-final.md` 仍在未提交工作树中。

## 验证结果

### 自动校验

- `npm run check`：1655 files，0 errors，0 warnings。
- `npm test`：231 个测试文件全部通过，2062 个测试用例全部通过，耗时约 41.73s。
- `npm run build`：构建成功（`✓ built in 8.31s`）；仅有既有的 chunk 体积提示和 `pronunciada-module` wasm 外部化提示，与本次改动无关。

### 隔离浏览器实测

使用隔离配置 `dev-isolated`（端口 5174，网关/数据端口 9，不触碰正在运行的正式版/Beta、端口 5190/5191）：

- 在浏览器内直接验证 `markdown.ts`：混合 `\[...\]`、`$$...$$`、`\\(...\\)`、裸 `\frac{a}{b}`、`aligned`、`\\[4pt]`、正文 `\sqrt{x}`、Windows 路径和代码片段时，审核 `ok=true`、无 issue，解析出 6 个 math 节点。
- 在「足迹 → 知识库 → 新笔记」编辑器粘贴包含行内/块级公式、`aligned`、`\\[4pt]`、`\sqrt{x}` 裸写、`vmatrix`、`cases` 的 Markdown，实时预览正确渲染为 MathML（分式、希腊字母、根号、上下标、矩阵/表格），没有出现反斜杠原始命令或乱码。截图确认排版正常。

## 已知问题与限制

- 新的一段审核流程仍依赖本地解析器覆盖常见 LaTeX；极复杂自定义宏、TikZ、`\newcommand` 定义、化学 `\ce` 的上下标排版等不会完整还原，但会被当作可读文本处理，且本地审核会尝试交给模型修复，不会退回到反斜杠命令乱码。
- 当本地审核发现乱码/公式/未知命令时，会额外请求一次模型校对；普通无问题输出不会增加模型调用。
- 审核后输出意味着对话最终回答不再逐字流式显示；这是本轮“生成好之后审核再输出”的直接结果。
- `src/lib/lessons-store.ts` 有 CRLF/LF 混用提示（既有文件行尾），未影响构建与测试。
- 本轮改动均未提交。