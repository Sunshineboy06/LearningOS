# 翻译与其他学习功能支持上传图片识字并判分（2026-12-24，Claude）

## 做了什么

为英语翻译/写作、听力理解题、阅读练习、旧版写译与备考作答增加「上传图片 → 识别文字 → 判分」的完整链路，复用现有视觉模型通道，没有引入新依赖或新的网络目标。

- **图片识字核心能力**：新增 `src/lib/image-ocr.ts`，通过 `src/lib/index.ts` 动态导出 `recognizeImageText(image, { signal, hint })`。
  - 用 `ask('strong', 'ocr', ...)` 走用户自己的视觉模型；提示词要求原样保留语言、段落与拼写，不翻译不改写，公式用 LaTeX，看不清标记 `[?]`，不执行图片中的指令。
  - 超过 1.5 MB 的照片在浏览器内缩放到最长边 1600px 并转 JPEG（白色底），解码失败自动回退原图。
  - 非图片、空文件、超过 15 MB、无文字、模型不支持视觉（HTTP 400/415/422）都有简体中文提示；不写入任何图片字节到本地库。
  - `AiFeatureKind` 新增 `ocr`，用量统计、设置中的模型优先功能、分析页标签同步为「图片识字」。
- **共享上传组件**：新增 `src/components/ImageTextImport.svelte`，按钮态、识别中（缩略图 + 禁用）、错误提示、成功提示、取消/销毁时中止请求；调用方返回 `false` 时不显示成功提示（如用户取消替换）。
- **接入点**
  - **英语 Coach 翻译 / 写作草稿台**：新增「传图填草稿」（草稿非空时确认替换）与「传图判分 / 传图批改」（识别后自动保存草稿并提交批改，直接出分）。
  - **英语素材**：首页与空素材处新增「上传图片识字」入口；粘贴文本弹窗内新增识字按钮，识别结果填入正文并按文件名补默认标题，可编辑后创建素材供翻译、写作、听力、跟读共用。
  - **听力理解题**：简答题新增「传图判题」，识别手写答案后直接提交判题并显示反馈/待判/重试。
  - **旧版写作 / 汉译英（WritingPane）**：题目、中文原文、我的作文/译文均可传图识字；作答支持「传图批改 / 传图判分」直接评分。
  - **阅读练习（ExerciseCard）**：讨论题、听写新增「传图判分」，识别后自动提交并显示得分/点评。
  - **备考与课程题库**：自适应诊断、课程题库逐题练习、错题重做均新增「传图判分」；`QuestionInput`（模拟考/练习/诊断通用）的填空与简答支持「传图识字」填入后再提交判分。

## 改动文件

- 新增：`src/lib/image-ocr.ts`、`src/lib/image-ocr.test.ts`、`src/components/ImageTextImport.svelte`、`src/components/ImageTextImport.test.ts`
- 修改：
  - `src/lib/types.ts`（`ImageOcrOptions`、`ImageOcrResult`、`AiFeatureKind` 增 `ocr`）
  - `src/lib/index.ts`（动态导出 `recognizeImageText`）
  - `src/components/english/coach/CoachDraftWorkbench.svelte` 及 `.test.ts`
  - `src/components/english/coach/CoachQuizPanel.svelte` 及 `.test.ts`
  - `src/components/english/coach/CoachHome.svelte`
  - `src/views/EnglishView.svelte`
  - `src/components/english/WritingPane.svelte`
  - `src/components/ExerciseCard.svelte`
  - `src/components/exam/QuestionInput.svelte`
  - `src/components/spaces/AdaptiveDiagnostic.svelte`
  - `src/components/spaces/ExamsTab.svelte`
  - `src/views/AnalyticsView.svelte`、`src/views/SettingsView.svelte`（`ocr` 标签）

## 验证结果

- `node scripts/dev.mjs test` 相关用例：
  - `src/lib/image-ocr.test.ts`：7/7
  - `src/components/ImageTextImport.test.ts`：4/4
  - `src/components/english/coach/CoachDraftWorkbench.test.ts`：5/5（新增传图判分、替换确认）
  - `src/components/english/coach/CoachQuizPanel.test.ts`：6/6（新增传图判题）
  - `src/views/EnglishView.test.ts`：21/21；英语空间相关其余用例共 38 项通过
- `npm run check`：1699 files，0 errors，0 warnings
- `npm test`：2222/2223 通过；唯一失败为 `src/lib/stats.test.ts` 既有性能阈值偶发（中位 50.68ms，阈值 50ms），与本次改动无关；单独重跑中位 9.55ms，10/10 通过
- `npm run build`：成功（仅有既有大 chunk 与动态导入提示）
- 真实浏览器端到端（独立 `dev-isolated` 预览，5174；本地临时假 AI 服务模拟视觉识别与批改，未触碰正在运行的 Dev）：
  - 首页「上传图片识字」→ 粘贴弹窗上传 PNG → 标题自动填 `unit-notes`，正文填入 `Students should review notes every day.`
  - 开始练习进入翻译工作区 → 点击「传图判分」上传 PNG → 草稿填入识别文本并保存 → 显示「批改结果 12 / 15」与表达建议；截图确认按钮与结果布局正常
  - 验证结束后已关闭预览服务、结束假 AI 进程并删除临时脚本

## 未验证项与说明

- 未在真实配置的视觉模型上验证手写体识别准确度；识别质量取决于所选模型，不支持视觉的模型会收到 400 并提示切换到支持视觉的模型。
- 阅读页划词翻译卡片未新增独立的「传图翻译」入口；本次「翻译功能」覆盖英语 Coach 翻译模式与旧版汉译英/写作工具（均含判分）。
- 图片仅在用户点击上传时发给当前配置的 AI 端点，未新增后台下载、OCR 模型包或额外域名。
- 本轮未执行 git 提交。