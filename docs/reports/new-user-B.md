# 新用户体验修复 B 组（阅读与课程）报告 · 2026-12-19

仅修改 B 组文件，未改 App、onboarding、设置、Today/Footprints、`src/lib/**`、契约、依赖或任何他组文件；未执行 Git 写入、打包、发布，也未碰真实账号与真实数据。

## 修改内容

### 1. 课程资料首次导入与空课布局

文件：`src/components/spaces/SpaceMaterialsTab.svelte`、`src/components/spaces/CourseStatus.svelte`

- **空课收起零值区域、保留工具**：课程没有资料时，资料页不再展示 0 份/0% 的进度条与四个零值筛选胶囊，也不再展示无效的筛选/搜索栏；保留「转换格式 / 从书架关联材料 / 上传新资料」工具和投放区（dropzone），投放区直接位于首屏。文件列表的空列表占位也随零值统计一并收起，首屏即见上传入口。
- **空课状态条压缩**：完全空白的课程（无资料、知识点、任务、闪卡、错题、考试且掌握度为 0）隐藏 0% 掌握度卡片，考试空态与本周任务压缩成一行紧凑工具（仍保留「添加考试」「去排任务」入口）；一旦有任何学习数据就恢复完整状态条。
- **首次单文件成功自动打开**：空课程第一次只导入 1 个文件且成功时，导入并刷新后直接调用 `onOpenArticle(article.id, lastPage)`，进入阅读页。
- **多文件就地入口**：一次选择多个文件（无论部分失败还是全部成功）时，成功提示就地提供「打开第一份」和刚导入资料的列表按钮，点击即可打开对应资料；部分失败时保留错误明细（文件名 + 原因）并支持关闭。
- 导入过程中避免重复提交，单文件失败不触发自动打开。

### 2. 中文按字显示（只改显示，不改存储）

文件：`src/components/reader/materialText.ts`（新增）、`src/views/LibraryView.svelte`、`src/components/spaces/SpaceMaterialsTab.svelte`、`src/components/spaces/SpaceOverviewTab.svelte`

- 新增显示辅助：按汉字数判断中文材料，统计汉字数并显示为 `N 字`；英文/其他材料仍显示 `N 词`。只在 UI 计算，**不写回** `wordCount` 或任何文章字段。
- 书架卡片、继续阅读、课程资料卡片、资料关联弹窗、课程总览中的词数均改用该显示；对中文材料不再出现「0 词」。书架/资料页按摘要标题、来源、rawMarkdown 或 `wordCount === 0` 判断是否需要读取正文计算字数，英文材料不额外读取正文。

### 3. 阅读进度核实与「阅读记录 / 手动完成」分离

文件：`src/views/ReaderView.svelte`、`src/views/LibraryView.svelte`、`src/views/SpaceDetailView.svelte`、`src/components/spaces/SpaceMaterialsTab.svelte`、`src/components/spaces/SpaceOverviewTab.svelte`、`src/components/reader/materialText.ts`

- **避免未滚动计 43%**：可滚动文章的可见段落必须等用户真实滚动（`scrollY > 8`）之后才开始 1.5 秒停留计时，仅打开、未滚动的首屏不再被记为已读；单屏短文章没有滚动可做，仍可在停留后计入进度。
- 停留阅读记录使用新键 `lo.readBlocks.v2.*` 与 `lo.readRatio.v2.*`，旧键 `lo.readBlocks.*` / `lo.readRatio.*` 中可能由旧逻辑产生的首屏 43% 不再被 B 组界面使用；`ReaderView` 仍同步写旧 `lo.readRatio.*` 供其他页面兼容读取。
- 中文材料按汉字数作为阅读进度单位（`readingUnitsFromBlocks`），短中文材料也能正确记录阅读位置；英文阅读日志仍按英文单词数统计。
- **阅读记录与手动完成分离**：资料状态徽章与筛选只使用显式 `studyStatus`（未标记 / 学习中 / 已学习），不再由阅读进度自动推断为「已学习」；卡片上的「阅读位置：未读 / 读到 N% / 已读完」独立显示。ReaderView 去掉了打开分页材料时自动把状态写为 `in_progress` 的行为；`SpaceDetailView` 的「资料 x / y」也改为按显式完成状态统计，课程总览的进度文案改为「阅读位置」。
- 状态文案统一为「未标记」并注明「手动标记的学习状态」。

### 4. 阅读页与查词弹层

文件：`src/views/ReaderView.svelte`、`src/components/WordCard.svelte`、`src/components/reader/ReaderChatPanel.svelte`、`src/components/reader/ChatSubWindow.svelte`、`src/components/reader/BilingualPane.svelte`

- **示例首屏点词引导**：示例文章（`kind === 'sample'`）首屏在标题下方显示轻提示「点一个词看释义 / 收藏后可去词本核对原句」，可点「知道了」关闭并记住；点击任意词后也自动收起。
- **未配 AI 默认收起问答**：`aiConfigured()` 为假且用户没有显式开合记录时，阅读页问答栏默认收起；用户仍可手动点「问答」展开，顶部工具栏入口保留；已配置 AI 时沿用原有伴学默认与用户显式偏好。
- **去重配置提示**：查词卡在未配 AI 且词典无英文释义时隐藏空的英文释义区，只保留一张统一的 AI 配置提示（一个「去设置」）；聊天面板、深究子窗口、双语栏在已出现错误提示时不再同时重复显示静态「未配 AI / 去设置」提示。
- **收藏后去词本**：查词卡收入词本后，「已收藏」按钮旁出现「去词本」入口（链接到 `#/words`），可直接去词本按原句核对。

## 测试

未修改 `src/lib` 核心与任何他组测试；新增/补充以下针对性测试：

- `src/components/reader/materialText.test.ts`（4 项）：中文按字/英文按词、阅读单位、未滚动不计首屏、忽略旧 43% 比例并使用 v2 记录。
- `src/components/WordCard.test.ts`（2 项）：未配 AI 只有一个配置提示且点击调用 `onGoSettings`；保存后显示「去词本」链接 `#/words`。
- `src/components/spaces/SpaceMaterialsTab.test.ts`（4 项）：空课收起零值统计并保留工具/投放区；首次单文件自动打开；多文件就地入口与部分失败原因；中文按字显示、存储 wordCount 不变、手动完成与阅读记录分离。
- `src/views/ReaderView.test.ts`（2 项）：未配 AI 默认无右侧问答栏、示例首屏点词引导可关闭并持久化；可滚动示例未滚动时停留 1.7s 仍为 0%，滚动后才记录阅读进度。
- `src/views/LibraryView.test.ts`（1 项）：书架中文按字显示、阅读位置与手动完成分离、完成状态只由手动标记改变、存储 wordCount 不变。
- `src/components/spaces/CourseStatus.test.ts`：空课断言增加 `is-blank` 且不渲染 0% 掌握度卡片。

实际命令与结果（2026-12-19）：

- `npx svelte-check --tsconfig ./tsconfig.json --fail-on-warnings` → **0 errors, 0 warnings**。
- `npx vitest run src/components/reader/materialText.test.ts src/components/WordCard.test.ts src/components/spaces/SpaceMaterialsTab.test.ts src/views/ReaderView.test.ts src/views/LibraryView.test.ts src/views/SpaceDetailView.test.ts src/components/spaces/CourseStatus.test.ts src/components/reader/ReaderChatPanel.test.ts src/components/reader/ChatSubWindow.test.ts` → **9 个文件、33 项全部通过**。
- 补充修改 `CourseStatus.test.ts` 后重跑 `npx vitest run src/components/spaces/CourseStatus.test.ts` → **2 项通过**。
- 未跑全量 `npm test` / `npm run build`（按本轮分工由 Codex 统一跑三检，避免并发全量测试）。

测试环境备注：挂载带 `src/lib` 真实数据的组件测试时，`data-backend` 对 `http://localhost:3000` 的既有健康探测会在 stderr 打印 `ECONNREFUSED` 聚合错误，为测试环境网络噪音，测试本身全部通过、无断言失败。

## 剩余风险与协调说明

- `ReaderView` 返回目标（「今天」/「书架」/课程）与 AI 按需原地配置弹窗由 Codex 在 `App.svelte` 处理；本轮 B 组未修改 App 与返回逻辑，阅读页内的 `onGoSettings` 透传保持不变。
- `src/lib/spaces.ts` 的 `getSpaceStats` 仍包含 `progress >= 0.95` 推断 materialsCompleted 的旧逻辑（核心文件不在 B 组范围）；B 组界面已改用显式 `studyStatus` 并在 `SpaceDetailView` 自行统计资料完成数，其他使用 `stats.materialsCompleted` 的位置需核心/Codex 侧留意。
- `src/lib/articles.ts` 由其他窗口并行修改过；B 组测试与当前工作区状态通过，但合并互验时建议再跑一次相关阅读测试。
- 中文按字显示依赖读取正文计算字数，仅对 `wordCount === 0` 或标题/来源/rawMarkdown 含中文的摘要额外读取；中文正文但英文标题且 `wordCount > 0` 的极少数混合材料可能仍按词显示。未改存储格式与缩略图生成逻辑。
- 空课压缩状态条只在 `CourseStatus` 的完全空白条件下生效；一旦添加任意资料/任务/考试/知识点即恢复完整状态条，具体视觉密度建议互验时在 1366×768 实测确认。

## 第三窗口代验补充 · 2026-12-19

（B 验 C 的书面结论由第三窗口独立复核补充）

- 被验组：C 组（首次引导、原地 AI 配置、阅读返回来源、首页、足迹、课程统计）。
- 证据：隔离 Vite 5299 与全新 Edge 无头上下文（1366×768）独立复测：引导四个选择（读英文材料/跟一门课/快考试了/跳过）均直接抵达；跳过与收藏后今天页无虚构历史/昵称；课程资料页、考试页、阅读页及今天页刷新均不弹引导和更新说明；今天→示例阅读刷新仍为「返回今天」，课程资料→阅读刷新仍为「返回课程」，外部直达阅读链接保留「返回书架」且不弹引导；阅读页打开 AI 配置弹窗点「暂时不用」或保存本地假配置后均停留原页且未发起模型请求；远期考试（2027-05-01）首日首页可「继续备考」；收藏后首页出现「查看词本」；时间线收藏事件仅 1 条。
- 问题：未发现新问题。
- 复核结果：C 组针对测试 4 个文件 16 项全部通过（OnboardingFlow 5、greeting 5、words-timeline 1、today-first-run 5）；独立浏览器复核 PASS；最终全量 124 个测试文件 937 项通过、check 0 错误 0 警告、build 成功。详见 `docs/reports/new-user-deepseek-3.md`。

## 后续补充：精读文本公式排版与首字下沉范围（2026-12-19）

用户反馈：精读文本需要支持公式排版；首段首字放大不应套用到所有文本（不是所有材料都是英语文章）。

- 新增 `src/components/reader/ReaderMath.svelte`（基于现有 `latexToMathNodes` 的 MathML 渲染）与 `ReaderRichText.svelte`（文本与公式分段渲染）；`materialText.ts` 新增 `splitFormulaSegments` / `hasFormulaText`，同时兼容带分隔符的 `$...$`、`$$...$$`、`\(...\)`、`\[...\]`，以及 Markdown 导入后被 `markdownToBlocks` 剥离分隔符的裸 LaTeX（如 `\int_a^b ...`、`P(B\mid A)=\frac{...}{...}`、`B_1,...,B_n`）；避免把美元价格和 `snake_case` 误判为公式。
- `ReaderView.svelte` 精读文本的标题、段落、引用、列表项遇到公式时按纯文本 + 行内/独立公式渲染（独立公式居中展示），普通文本块保持原渲染路径；查词上下文改为按整块文本偏移计算。
- 首字下沉 `is-dropcap` 仅用于非课程、非 Markdown、且不含汉字的英文阅读文章；中文材料、课程资料和含公式的首段不再放大首字。
- 新增/更新测试：`materialText.test.ts` 覆盖公式识别（含无分隔符裸公式、货币/蛇形命名不误判）与分段；`ReaderView.test.ts` 验证中文 Markdown 课程资料的公式渲染、无首字下沉，以及英文示例仍保留首字下沉。验证结果：`npx vitest run src/components/reader/materialText.test.ts src/views/ReaderView.test.ts` → **2 个文件、9 项通过**；`npx svelte-check --tsconfig ./tsconfig.json --fail-on-warnings` → **0 errors, 0 warnings**。
