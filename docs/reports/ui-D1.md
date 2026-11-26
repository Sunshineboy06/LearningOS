# UI D1 汇报 — 阅读页「练习」区与发现页统一

> 对应任务：[docs/tasks/ui-D1.md](../tasks/ui-D1.md)  
> 设计方案：[docs/design/discover-reader.md](../design/discover-reader.md)

## 一、完成内容

### 1. 阅读页「练习」入口与题组管理
- **[src/views/ReaderView.svelte](../../src/views/ReaderView.svelte)**：
  - 顶部工具栏增加「出题」按钮（`.exercise-jump-btn`），点击按需加载并滚动到文章末尾的 `#reader-exercises` 练习区（遵循 `prefers-reduced-motion`）。
  - 在 `.reader-column` 内正文卡片下方按需懒加载挂载 [ExercisesSection.svelte](../../src/components/ExercisesSection.svelte)，不增加首页与首屏体积。
  - 在 `openWordLookup` 增加可选 `customSentence` 参数，实现**练习区英文点词查义（加分项）**：点击判断句、填空文本、排序条目、讨论参考回答、听写原文及生词表里的英文单词（非交互控件区域）均可直接调用 `wordAtPoint` 弹出 `WordCard` 查词并带入对应英文句子作为语境。
  - 协调听写朗读与正文朗读：听写播放前先触发 `stopReading()` 停止正文朗读；焦点位于 `.exercises-section` 内时空格键不误触正文朗读。
- **[src/components/ExercisesSection.svelte](../../src/components/ExercisesSection.svelte)**：
  - 页面加载及 `onWordsChanged` / `onExercisesChanged` 时仅刷新 `exerciseAvailability`、`listExerciseSets`、`listResults` 与 `savedForms`，**仅当用户主动点击出题按钮时才调用 `generateExercises`**。
  - 空态按 `exerciseAvailability` 分支展示：
    - 已配置 AI：主按钮「用 AI 出 6 道题」（若本文同时有 ≥3 个收藏词，附次按钮「用本文收藏的 N 个词出题」）；
    - 未配置 AI 且本文收藏词 ≥3：按钮「用本文收藏的 N 个词出题」；
    - 均不满足：说明「请先在设置中配置 AI，或先在本文点击生词收藏 3 个以上的词」，并给出「去设置 AI」按钮跳转至设置页 AI 区域。
  - 生成中展示进度状态与「取消」按钮，通过 `AbortController` 取消进行中的请求（取消不报错、不写入题组）。
  - 题组顶部显示来源徽章（「AI 出题」/「收藏词出题」）、多组切换器（当存在多组历史题组时）、完成度与得分汇总（「已答 X / Y 题」「得分 Z / W」），以及「再出一组」「删除这组」操作；页面刷新后通过 `listExerciseSets` + `listResults` 自动恢复各题作答结果与得分汇总。
  - 捕获 `AiError` 与 `ExerciseError` 并展示中文 `message` 与「重试」按钮（缺密钥 / 无可用来源时额外给出「去设置 AI」按钮）。

### 2. 八种题型组件（[src/components/ExerciseCard.svelte](../../src/components/ExerciseCard.svelte)）
- 统一卡片样式、题号与题型标签、统一「提交」→ 状态（回答正确 / 部分正确 / 回答有误 / 已作答）· 得分 · 中文反馈 → 正确答案/参考回答展示；所有文本均按纯文本节点渲染，不使用 `{@html}` 或 `innerHTML`：
  1. **单选（`choice`）**：原生单选组（键盘方向键/Tab 可操作），提交后标出正确答案与错选。
  2. **判断（`truefalse`）**：英文陈述块（支持点词查义）+「正确（True）」/「错误（False）」单选，提交后标出正确答案。
  3. **填空（`gapfill`）**：解析 `{{n}}` 占位符；对应 `blanks[n-1]` 有 `options` 时渲染为 `<select>` 下拉框，无 `options` 时渲染为自适应宽度 `<input type="text">`，提交后列出各空正确答案。
  4. **配对（`matching`）**：左右两栏原生按钮点击配对（支持先左后右或先右后左、带序号配对徽章、单条解除与清空重配），完全键盘可用，提交后展示全部正确配对。
  5. **排序（`order`）**：每条提供「上移」「下移」按钮与当前位次序号，不依赖拖拽即可完成排序，提交后展示正确顺序。
  6. **讨论（`discussion`）**：英文作答 `<textarea>`，提交时传入 `AbortSignal` 支持取消 AI 点评，提交后显示 `feedback`（AI 点评）与 `reference`（参考回答）。
  7. **听写（`dictation`）**：使用 `readAloud` 朗读 `answer`（提供播放/重播/停止与 `0.8×` / `1×` 语速切换）+ 关闭拼写提示的 `<textarea>`，提交后展示词准确率得分与原文句。
  8. **生词表（`vocab`）**：逐词展示单词、发音按钮（`speakWord`）、中文释义与原句，并提供一键「收入词本」（调用 `lookup` + `saveWord`，词典未收录时自动构造兜底 `DictEntry`，并通过 `savedForms` / `onWordsChanged` 同步「已收入词本」状态）。

### 3. 发现页统一（[src/components/sites.ts](../../src/components/sites.ts)、[src/views/SitesView.svelte](../../src/views/SitesView.svelte)）
- `IMPORT_HINT.link` 统一改为「打开后用小书签导入，导入后可出题练习」；`pdf` 保持「下载 PDF 后导入」，`none` 保持「在原网站使用」。
- 所有网站卡片统一保留 `target="_blank" rel="noopener noreferrer"` 新标签打开原网站，不新增任何抓取功能。
- 页首副标题补充：「导入任何文章后，都能在阅读页一键出题。」

### 4. 适配与约束
- 四套配色（书房、晨雾、薄荷、晴紫）× 深浅模式全部使用 `tokens.css` 语义变量适配；`375 px` 手机宽度下顶部工具栏及八种题型均无横向溢出；所有交互控件支持键盘 Tab/Enter/Space 操作与 `:focus-visible` 外框；动效与滚动均适配 `prefers-reduced-motion`。
- 仅修改界面文件，未修改 `src/lib/**`、`package.json` 或 git 状态；UI 对核心层的导入全部通过 `src/lib/index.ts`。

## 二、未做事项与说明

- 未修改 `src/lib/**`（该目录由核心层角色负责）；核心层契约中 `listResults(setId)` 只返回 `ExerciseResult`（不含上次提交的原始用户输入草稿），因此页面刷新后恢复的是各题的判分状态、得分、反馈与参考答案，并将按钮标注为「重新提交」，用户可随时重新作答覆盖结果。
- 未新增站内抓取或第三方网站题库复制功能（符合 `docs/design/discover-reader.md` 约定）。

## 三、浏览器自测方法与截图路径

在生产构建 `dist/` 上使用本地静态 + 模拟 `/local-ai/*` 服务驱动无头浏览器（Chrome CDP）完成端到端自测，控制台与运行时异常均为 `0`：
1. **发现页**：校验页首提示文案、33 张卡片全部 `target="_blank"`、`link`/`pdf`/`none` 三类导入提示准确。
2. **阅读页空态 & 跳转**：点击顶栏「出题」按钮滚动至 `#reader-exercises`；无 AI 且收藏词不足 3 个时显示提示与「去设置 AI」按钮。
3. **收藏词出题**：在正文查词并收藏 `dictionary`、`memory`、`context` 3 个词后，练习区自动更新为「用本文收藏的 3 个词出题」；点击生成「收藏词出题」题组（7 题）并删除恢复空态。
4. **AI 出题与取消**：模拟慢响应触发生成进度条，点击「取消生成」正确中止；随后生成完整 8 类题组，逐一提交单选、判断、填空、配对、排序、听写、讨论（含假 AI 中文点评）及生词表「收入词本」，汇总栏显示 `已答 7 / 7 题`、`得分 6 / 6`。
5. **刷新恢复**：`Page.reload()` 后自动恢复 `已答 7 / 7 题`、`得分 6 / 6`、讨论 AI 点评及生词已收藏状态。
6. **练习区点词查义**：在判断句 `A single encounter is rarely enough.` 上点击 `encounter`，弹出 `WordCard` 并带入该句语境。
7. **错误与重试**：模拟 AI HTTP 503，页面展示中文错误「AI 服务暂时不可用，请稍后再试（Service unavailable）」及「重试」按钮。
8. **移动端与主题**：`375×812` 下顶部工具栏「出题」按钮右边界 `286 <= 375`，练习卡片最大右边界 `363 <= 375`，`scrollWidth === 375`；晴紫暗色模式 + `prefers-reduced-motion: reduce` 渲染正常。

截图文件（会话 scratch 目录）：
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\01-sites-desktop.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\02-reader-empty-no-source.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\03-reader-words-source.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\04-reader-ai-8kinds-desktop.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\05-reader-lookup-in-exercise.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\06-reader-error-retry.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\07-reader-mobile-375.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\07b-reader-mobile-375-exercises.png`
- `C:\Users\21715\.gemini\antigravity-cli\brain\7f52d19a-6ff6-44c7-88bd-225e65a91be6\scratch\screenshots\08-reader-dark-violet.png`

## 四、工程校验结果

在全部代码修改完成后执行（Windows PowerShell 7）：

1. **`npm run check`**（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`）：
   - 退出码 `0`，输出 `svelte-check found 0 errors and 0 warnings`
2. **`npm test`**（`vitest run`）：
   - 退出码 `0`，输出 `Test Files  16 passed (16)`，`Tests  274 passed (274)`
3. **`npm run build`**（`vite build`）：
   - 退出码 `0`，练习模块拆分为独立懒加载分块（`dist/assets/ExercisesSection-Bn2kcJHj.js` `33.32 kB │ gzip: 11.40 kB` + `dist/assets/ExercisesSection-D5hVJ-bw.css` `13.86 kB │ gzip: 2.58 kB`），首屏入口 `dist/assets/index-nff7k82G.js` 保持 `237.59 kB │ gzip: 83.56 kB`。

## 五、本轮修改文件

- [src/components/ExerciseCard.svelte](../../src/components/ExerciseCard.svelte)（新增）
- [src/components/ExercisesSection.svelte](../../src/components/ExercisesSection.svelte)（新增）
- [src/views/ReaderView.svelte](../../src/views/ReaderView.svelte)
- [src/components/sites.ts](../../src/components/sites.ts)
- [src/views/SitesView.svelte](../../src/views/SitesView.svelte)
- [docs/reports/ui-D1.md](./ui-D1.md)（新增）
