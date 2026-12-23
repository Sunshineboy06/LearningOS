# Claude 报告：Ice 资料闭环、阅读器与阅读板块（2026-12-24）

## 完成内容

### 1. Ice 能力与数据闭环
- 新增/补齐应用内工具：`library.save_markdown/read_article/search_articles/update_article`、`notes.append/search/get/update/delete`（`spaceId` 可选）、`wrongs.add/list/resolve/delete`、`knowledge.create_point`、`exam.save_outline`、`courses.resolve`。
- 工作区文件工具补齐：`files.list/stat/search/read/read_many/write/patch/move/delete/export_pdf`，支持嵌套路径、分块读写、追加、局部替换、撤销、会话级写授权与单文件约 100 万字。
- 长内容参数上限放宽（正文类 400,000 字，工具参数总上限 1,000,000），只读工具可并行执行；新增 `step_progress` 实时过程反馈。
- 提示词调整：生成类任务不再被答疑简洁规则压短；截断改为继续写全、分章追加。
- 对话内生成文件预览（`GeneratedFilePreview.svelte`）：支持 Markdown 渲染、HTML 网页阅读、PDF/图片/代码预览、自动刷新、保存到资料库、生成 PDF、下载。
- 随包本地服务新增 `server/file-tools.mjs` 与 `/api/v1/file-tools/pdf`，桌面端用系统 Edge/Chrome 无头生成真实 PDF，浏览器端降级打印预览。
- Markdown/HTML 落库与阅读：`importMarkdown`、`importReadableHtml`、白名单 HTML AST（无 `{@html}`/`innerHTML`）与 `HtmlReader.svelte`。

### 2. 阅读器与阅读板块
- `ReaderView` 默认按资料类型进入渲染视图：PDF 原版、Markdown 渲染、网页阅读；只为精读显示效果好的资料保留「精读文本」，Markdown/HTML 不再显示该按钮。
- 为 Markdown 与 HTML 资料增加只读源码查看与复制（「查看 Markdown 源码 / 返回渲染」「查看网页源码 / 返回网页阅读」）。
- 修正 Markdown 自动识别：只检查正文块中的原始语法，不把普通段落与标题块误判为 Markdown，保障示例文章、分页纯文本与旧测试行为。
- 阅读板块收拢：移除重复的「本地资料」预览页签，默认进入书架；书架以统一自适应网格展示课程文件夹、英语资料、自定义文件夹与未分类资料，支持整架搜索、最近打开排序，空自定义文件夹也会显示；「今日推送」「发现」「导入」保留独立分区。
- `visual-policy.ts` 触发规则、`diagram.ts` 新图元（vector/bar/matrix/trace）与 `DiagramBlock.svelte` 平滑动画/自动播放/减少动效退化。

### 3. 测试修复
- 修正 HTML 本地导入标题优先级，优先使用文档 `<title>`。
- 修正 ReaderView 公式用例，使其在精读文本路径下验证公式排版。
- 将 agent 任务日期用例改为动态选择目标星期，避免「明天恰好是周五」造成日期碰撞（不是产品逻辑缺陷）。
- 更新阅读首页与 IceHost 真实集成用例以匹配书架默认页。

## 验证结果

- `npm run check`：`COMPLETED 1694 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`（最终集成复核 + 真实模型对照后修复复核）。
- `npm test`：249 个测试文件、2189 个用例全部通过（0 failed；最终复核）。
- `npm run build`：构建成功（8.66s，最终复核）；仅有既有大 chunk 提示（`pdf`、`BlurText` > 400 kB），无构建错误。
- 针对性复核：`organize-tools.test.ts`（5）、`runtime.test.ts`（40）、`services.test.ts`（11）、`html-visual-reading.test.ts`、`companion-policy.test.ts`（3）、`workspace-local.test.ts`（6）、`HtmlReader.test.ts`、`readerViewHtml.test.ts`、`artifact-review.test.ts`（15）、`ArtifactReview.test.ts`、`ArtifactPanel.integration.test.ts`、`IcePanelWindow.test.ts` 均通过；服务端 `scripts/data-service.test.mjs` 22 项通过。
- 真实 PDF：直接调用 `server/file-tools.mjs` 的 `renderPdf`，使用 `msedge.exe` 生成 15,830 字节、以 `%PDF-` 开头的 PDF；补齐后再次生成 29,714 字节 PDF，并通过 `extractWorkspace` 提取出标题与正文（基础 CMap 提取，见风险）。
- 浏览器预览（Vite 5173）：
  - 阅读页默认进入书架；桌面与移动宽度下文件夹/资料混排与工具栏正常；「今日推送」独立页正常。
  - Markdown 资料只显示「Markdown 渲染」视图，无「精读文本」；点击「查看 Markdown 源码」显示原始 Markdown，并提供复制。
  - HTML 资料显示网页阅读并出现「查看网页源码」入口。
  - 多标签：打开两篇资料后顶部出现标签栏并自动回填标题；点击标签切换文章与当前高亮；从「今天」重新打开已在标签中的文章会更新该标签来源为「今天」，切到另一篇来源为「阅读」的标签后点返回落在 `#/reading`（不是「今天」）；关闭当前标签会切到剩余标签。
  - 之前已验证 Markdown/HTML 导入、白名单清洗、XSS 拦截与阅读首页自适应网格。

## 未执行 / 风险

- 未在桌面 Dev 中用真实模型完整重跑 Ice 对话（涉及真实 API 调用与用户账号），相关工具链由单测与预览验证覆盖。
- 未执行 `npm run beta:build` 或正式打包。
- 预览服务器仍在运行（Vite 5173），未关闭。
- 工作区改动尚未提交（按约定不自行 `git commit`）。
- 本地服务文件工具已扩展并接入桌面 Ice 工作区（第三轮补齐），浏览器构建仍使用 IndexedDB；复杂 PDF（扫描件、CID 字体冲突）的基础文本提取结果可能不完整，需要前端 pdf.js 或后续增强。

## 对照原计划的补充说明（2026-12-24 复核后补齐）

- 补齐 `knowledge.update_point` 工具（修改知识点名称/说明，按课程范围校验）。
- 文件写入/修改/移动/删除与读取会通过 `onProgress` 上报目标与字数，过程条实时显示如「正在写入 总结/讲义.md · 2,340 字」。
- Markdown/HTML 阅读视图隐藏无意义的「实时双语栏 / 对齐译文」工具。
- 当视觉策略为 `require` 但回答未生成 `lo-diagram` 时，最后一条回答下提供轻量「让 Ice 画一张可交互动图」按钮（不自动发起二次请求）。
- 第二轮补齐原计划剩余四项：
  - **统一保存入口 `study.save`**：按 `target`（auto/library/notes/wrongs/exam）路由到资料库、知识库、错题本或考点，自动跟随当前课程/阅读空间；错题带整理文档时同时落库并在回执中返回文档入口；结果写入 `studyResults`，过程条有友好文案；`study.undo` 用于撤销覆盖。
  - **覆盖快照与撤销**：`notes.update` 与 `library.update_article` 修改已有正文时必须传 `overwrite: true`，否则返回 `conflict`；覆盖前把旧版本存入 `db.metadata`（`ice-undo:<token>`，最多保留 40 份），返回 `undoToken`；`study.undo` 恢复并重新发出数据变更通知。仅修改标题、移动课程或追加内容不触发覆盖确认。
  - **本地服务文件工具扩展**：`server/file-tools.mjs` 现提供 `list/stat/hash/read/search/write/copy/move/delete/extract`（工作区限定在数据目录 `files/`，严格路径校验、软删除回收站、并发上限 4、队列 64、30 秒超时、写入 16 MB/400 万字上限、读取 32 MB、提取 64 MB），`/api/v1/file-tools/<op>` 暴露给本机服务，继续保留 `/file-tools/pdf`；支持 TXT/MD/CSV/HTML 以及基础 ZIP 解析的 DOCX/PPTX/XLSX 与 PDF 文本提取、base64 写入；`scripts/prepare-tauri.mjs` 打包资源清单补入 `file-tools.mjs`。
  - **阅读器多标签与来源记忆**：新增 `readerTabs.ts`（最多 8 个标签、sessionStorage 持久化、标题/页码更新、关闭后选邻近标签），`App.svelte` 维护标签列表与每个标签的来源 `origin/direct`，打开、切换、关闭标签时恢复对应来源；`ReaderView.svelte` 顶部增加自适应液态玻璃标签栏，窄屏下移为独立一行；返回按钮仅在浏览器历史来源与当前标签来源一致时 `history.back()`，否则替换到当前标签来源，避免串回其他标签的上一页。

## 第三轮核对后的补齐与仍未完成项（2026-12-24）

### 本轮补齐
- **HTML 外链**：`HtmlReader` 的链接点击不再依赖 `target="_blank"`，统一经 `openExternalLink`（仅允许 http/https/mailto；桌面端调用已授权的 `@tauri-apps/plugin-shell` 系统打开，浏览器端新标签打开），并在失败时显示提示；HTML 视图章节步进选择器扩展到 h1–h6。
- **工作区文件工具细节**：`files.list` 支持 `ext`、`sort(name/mtime/size)`、`order`；`files.search` 返回 `offset/limit/scannedFiles` 并支持分页；`files.patch` 支持 `edits:[{oldText,newText,replaceAll?}]` 批量替换与 `startLine/endLine` 行范围原子替换；`files.undo` 省略 `undoToken` 时撤销本会话最近一次文件操作；直接写入产生的撤销记录在会话内不过期（会话结束清理）；`files.list` 返回 `source: upload/generated`；上传解析结果补充 `pages`/`blocks` 元数据并标记为 `upload` 来源。
- **历史教学信号**：`chat-store` 将上一轮是否已配图、上一轮用户是否表示困惑传入 `environment`；`visual-policy` 在上一轮已画图仍未懂时明确要求换角度/图型或退到前置概念。
- **长资料产出提示**：`ARTIFACT_POLICY` 增加覆盖清单、分段进度、缺项自动续写与结尾报告（字数、章节数、题数、是否含答案、PDF/文件入口）要求。

### 第四轮并行子智能体补齐（2026-12-24 最终状态）
- **桌面工作区接入本地服务**：
  - 新增 `src/lib/ice/workspace-local.ts`：桌面端通过现有本地服务 `/api/v1/file-tools/*` 列出/读写文本与二进制/删除文件，复用 `storage/api.ts` 鉴权；浏览器或服务不可用时回退 IndexedDB。
  - `workspace.ts` 增加一次性迁移 `migrateIceWorkspaceToLocal`：桌面首次访问时把旧 IndexedDB 工作区文件以 `create` 写入本地 `files/`，同名跳过、失败不写完成标记并可重试，旧 IndexedDB 副本保留为备份；迁移完成后本地删除不会让旧文件复活。
  - `server/file-tools.mjs` 增加文件元数据侧车（`source/mime/kind/updatedAt`，不污染 `files/`）、`read` 的 base64 编码与 `optional` 缺失语义、目录元数据跟随、写入上限对齐 25 MB；`server/index.mjs` 请求体上限调整到 36 MB。`files.ts` 修正撤销最近操作的毫秒级排序精度。
  - 新增 `workspace-local.test.ts` 6 项与 `server/service.test.mjs` 服务测试。
- **HTML 逐块对齐与图片**：
  - `html-reader.ts` 抽出共享 `collectHtmlBlocks`，补齐浏览器 DOMParser 自动插入的 `tbody` 等容器；`HtmlReader` 支持传入 `blocks/readingBlockIndex/focusBlocks`，为可对齐元素生成 `data-block-index` 与阅读/专注类，旧文章按文本宽松匹配并跳过无法对应的块。
  - `ReaderView` HTML 视图绑定 `articleEl`，支持逐块朗读/高亮/选区/专注淡化/已收藏下划线恢复，修复块内跨文本节点偏移映射与 HTML 章节目录选择器。
  - `safeImageSrc` 在原有 base64 白名单外，允许同源 `blob:` 图片（长度限制、跨源/远程/相对/本地路径仍拒绝并显示占位）。
  - 新增 `HtmlReader.test.ts`、`readerViewHtml.test.ts`，并补充现有 HTML 测试。
- **长资料自动验收与继续补全**：
  - 新增 `src/lib/artifact-review.ts`：复用 `isArtifactRequest`，统计字数（回复+真实工作区文件去重）、章节、题数、是否含答案/解析，提取文件/PDF/资料/笔记入口，解析请求中的题量/章节目标并给出缺项提示；合并同一路径多次 append 写入，支持中文数字与多种题号格式。
  - 新增 `src/components/chat/ArtifactReview.svelte`：在 `CompanionPanel` 与 `IcePanelWindow` 的助手回复下方显示“产出验收”摘要、缺项、文件/PDF 入口与「继续补全」按钮；点击复用现有发送通道提交补齐要求，流式中禁用。
  - 当产出任务使用轻量 Flash 模型时显示“长资料建议切换到更强的模型”提示，不自动切换模型、不修改设置。
  - `src/lib/index.ts` 增加上述纯函数的 additive 导出；新增 14 项纯函数测试、组件测试与快捷窗集成测试。

### 真实模型对照（Dev 配置，2026-12-24）

- **环境与隔离**：复用 Dev 配置（`.env.beta.local` 中的 Dev key 由 `/__dev/deepseek/v1` 转发，密钥从未输出）；通过 Dev 页面 `127.0.0.1:5373`、隔离的本地数据服务（临时数据目录）与临时本机桥接服务运行，使用独立的 Playwright isolatedContext，不接触用户正式数据与正式密钥。输入为隔离工作区中自建的 5 题测试卷 `数学分析III-第四次课程测试.md`（473 bytes），不是用户原始测试文件。同一请求：读取测试卷 → 生成覆盖 5 题的完整讲义与 10 道含答案详解的模拟题 → 保存 Markdown 并用 `files.export_pdf` 导出 PDF → 报告字数、章节、题数、答案与入口。
- **`deepseek-flash`（修复合法中文文件名后重跑）**：
  - 耗时 156.6s；17 次模型请求、19 次工具调用；input 703,806 tokens、output 45,775 tokens；首字 404ms。
  - 产出：讲义 `数学分析III-第四次测试-完整讲义.md` 45,429 bytes；模拟题 `数学分析III-第四次测试-模拟题10道（含详解）.md` 33,281 bytes（写后 patch 两处）；3 份 PDF（讲义 4,414,659 bytes、旧版模拟题 3,515,595 bytes、新版 3,547,089 bytes）。
  - 验收（当时规则）：`chars: 47,257`、`chineseChars: 10,550`、`sections: 100`、`questions: 162`（含小问/编号条目，未在修复后复算）、`hasAnswers: true`、`missingHints: []`。
  - 同期暴露并修复的问题：① `normalizeIceWorkspacePath` 原来只允许 `\p{L}\p{N}_ .-`，拒绝合法的中文括号/间隔号文件名，已放宽为仅禁止 Windows 非法字符、控制字符、保留名、隐藏文件与路径穿越，并加测试（`数学/模拟题（含答案）·第1套.md` 可写）；② 模型清理旧 PDF 时重复导出（`conflict: 本轮已经执行，禁止重复写入`）和删除不存在文件（`not_found`），`turn.ts` 将这些非致命清理错误覆盖最终回复并令 `ok:false`。已修复：仅当同一轮的失败全是这两类良性清理错误且已有最终回复时，保留回复并返回成功；真实权限/校验错误仍按原逻辑覆盖（新增 `runtime.test.ts` 回归用例）。Flash 未在该修复后重跑。
- **`deepseek-v4-pro`**：
  - 耗时 114.5s；5 次模型请求、7 次工具调用；input 97,610 tokens、output 21,397 tokens；首字 76.6s（思考期较长）；全部步骤成功，`ok:true`。
  - 产出：讲义 `数学分析III-第四次课程测试-讲义.md` 8,087 bytes（5,640 字）；模拟题 `数学分析III-第四次课程测试-模拟题与解析.md` 6,855 bytes（4,915 字）；PDF `…-讲义.pdf` 1,117,794 bytes、`…-模拟题与解析(含答案).pdf` 894,135 bytes；完整中文完成报告。
  - 验收：修复前启发式仅计 `questions: 2` 并误报 `缺 3 题`，原因是真实输出使用 `## 第 1 题`、`## 题目 3` 等 Markdown 标题；已修正 `isQuestionLine` 识别该类标题并忽略普通编号标题，`artifact-review.test.ts` 增至 15 项。用修复后的规则对保留在隔离页面的实际文件重新计算：`chars: 9,247`（仅两输出文件，不含回复）、`chineseChars: 1,780`、`sections: 28`、`questions: 17`、`hasAnswers: true`、`missingHints: []`；人工核对两个文件为讲义 `## 第 1 题`~`## 第 5 题`（覆盖原卷 5 题考点）与模拟题 `## 第 1 题`~`## 第 10 题`（答案与解析齐全），共 15 道主题。
- **结论**：去掉答疑简洁规则与“写短”截断提示后，Flash 并不再“简洁”，反而输出约 4.7 万字、19 次工具调用并出现重复清理操作；Pro 以约 1/4 的请求数与一半输出 token 产出约 1 万字但完整覆盖 5 题讲义 + 10 题含答案解析模拟题，且无错误。两者均成功导出真实 PDF。自动验收的题号统计已修正为支持 Markdown 标题题号，仍需注意其启发式计数可能包含编号小问。

### 仍未完成 / 需说明
- **真实模型对照已执行**（见上节），但输入为隔离环境中自建的 5 题测试卷，非用户原始测试文件；桌面打包版真实 Tauri 手工 E2E 仍未执行。
- **桌面端真实 Tauri 手工 E2E 未执行**：本地服务适配器与迁移通过 mock 与服务端测试覆盖，未在真实桌面安装包上手工验证。
- **HTML 历史 `kind:'web'` 文章兼容**：`article.blocks` 与 `htmlToPlainBlocks` 对嵌套列表/表格分隔/松散行内文本存在差异时，无法对应的块会降级为不带块索引（不崩溃，但不支持逐块朗读高亮）；`pre`/表格行逐词高亮只覆盖首文本节点的近似定位。本地文件路径图片不读取，仅支持 base64 与同源 blob。
- **复杂 PDF 基础提取**：扫描件、CID 字体冲突可能不完整，已记录为限制。
- 未执行 `npm run beta:build`，未提交工作区改动。



