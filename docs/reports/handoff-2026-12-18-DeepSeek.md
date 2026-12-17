# 交接任务报告：DeepSeek（2026-12-18）

负责人：DeepSeek。本轮按任务单顺序完成 **0.3 → A1 → A3**，并按流程完成 **B2 示意图**
（`docs/design/mockups/B2.html`，等用户确认后再实现）。B2 实现前未改动课程三分页相关代码。

- 未改动 `src/lib/**`、公共契约（`types.ts` / `index.ts` / `contract.test.ts`）、`package.json`、
  `vite.config.ts`、`src-tauri/**`、`launcher/**`、`server/**`、`App.svelte`、首页与路线图状态列。
- 本轮**没有新增契约签名**；所有界面只从 `src/lib/index.ts` 导入。
- 未执行任何改变 Git 状态的命令；未安装、删除或升级依赖；未请求 `/gw/`；未碰桌面版数据；未关闭用户程序。

---

## 1. 0.3 问答栏开场白

**状态：已完成，待核验。** 两个面板已明确交还，可供 D2 使用：
`src/components/reader/ReaderChatPanel.svelte`、`src/components/CompanionPanel.svelte`。

### 改了什么

- 新增共用组件 `src/components/ChatWelcome.svelte`：
  - 直接读 `localStorage['lo.nickname']`（trim、最多 12 字），有称呼以「{称呼}，」开头；无称呼不带「同学」等代称。
  - 本地按场景拼开场白，不调用 AI、不写对话记录、不发给 AI；每个场景随机选句式（按场景 + 组件随机种子稳定，
    翻页/标题更新不会重选）。
    - 阅读器：「在看《{材料名}》第 {页} 页呀。」+ 材料类型邀请（无页码时省略「第 {页} 页」）。
    - 自由问答：自由问答模式句式。
    - 课堂伴学 / 备考伴学：分别提到课堂名与考试名。
  - 材料类型取自文章 `sourceType`（`exercise` → 试卷/习题；`article` → 英文文章；
    `textbook/slides/notes/other` → 教材/讲义）；缺失时按 `classifyMaterial` / `web|sample` 判断，
    判断不了回退教材组。
  - 快捷问题胶囊按组给出：试卷/习题「带我做第一题」「这页考什么」「先讲讲考点」；教材/讲义「这页讲了什么」
    「帮我出两道题」；英文文章「这段在说什么」「挑几个生词讲讲」；自由问答「随便问问」。胶囊样式参照输入框材料/模型胶囊。
  - 开场白逐字淡入；`prefers-reduced-motion: reduce` 时直接显示、不做动画。开场白用纯文本/`aria-label`，不走 `{@html}`。
- `ReaderChatPanel.svelte`：空对话显示欢迎块，胶囊点击走 `handleSend(question)` 当作用户发出；
  首条消息发出后冻结场景，开场白与快捷问题保留在顶部不再变化；已有历史消息的旧对话不显示开场白。
- `CompanionPanel.svelte`：课堂/备考伴学空对话显示欢迎块，点击胶囊走 `send(question)`；首条消息后冻结保留。
  加载标题从 `getLesson` / `getExamPlan` / `getArticle` 读取，失败时回退 `sessionTitle`。
- 修复实测发现的问题：父组件刷新时 effect 重跑会把开场白重置为隐藏；已把目标会话 effect 改为依赖派生 key
  （`sessionKey` / `targetKey` / `resourceKey`）并用 `untrack` 读取 id，父刷新不再重载/清空欢迎块。

### 新增/调整测试

- 新增 `src/components/ChatWelcome.test.ts`（7 例）：昵称读取、材料分组与回退、各组快捷问题、句式与称呼、
  组件渲染与点击回调。
- 新增 `src/components/reader/ReaderChatPanel.test.ts`（4 例）：空对话欢迎/胶囊、试卷类点击发送且开场白不落库、
  自由问答切换与发送后冻结、已有消息不显示。
- 新增 `src/components/CompanionPanel.test.ts`（3 例）：课堂名与快捷问题、考试名与快捷问题、已有消息不显示。

### 契约

无新增契约签名。

### 实测（全新测试源 `http://handoff-test.localhost:5199`）

- 开发服务以 `LO_GATEWAY_PORT=9 LO_DATA_PORT=9` 启动（`/gw/`、`/api/v1/` 代理指向关闭端口，不会触达真实网关/数据服务）；
  本机假 AI 服务在 `127.0.0.1:5299/v1`（OpenAI 兼容 SSE）。
- 1440 宽度：
  - 种入课程「高等数学」+ `sourceType: exercise` 材料《高数期末卷》+ 昵称「小田」。
  - 打开阅读页问答栏：出现「小田，在看《高数期末卷》第 1 页呀。要我带你先看考点，还是直接做第一题？」及
    「带我做第一题 / 这页考什么 / 先讲讲考点」；打开过引导并点「跳过」后点击「带我做第一题」：
    假 AI 收到请求（`content: "带我做第一题"`，请求体不含开场白），回复显示，开场白与胶囊仍在顶部；
    `performance` 资源检查无 `/gw/` 或外部域名请求。
  - 打开备考页 → 点「问 AI」：出现「小田，备考「高数期末」，…」；点击「先讲讲考点」后假 AI 回复、开场白保留。
  - 打开课堂页：出现「在学《第 3 讲 极限》呀，…」；点击「这页讲了什么」后假 AI 回复、开场白保留。
- 375 宽度（375×812）：
  - 新建教材材料《高数讲义》（`sourceType: textbook`），打开问答抽屉：出现「小田，在看《高数讲义》第 1 页呀。…」
    与「这页讲了什么 / 帮我出两道题」，点击「帮我出两道题」后假 AI 回复、开场白保留；截图确认胶囊换行与布局正常。
  - 备考页点「问 AI」→ 欢迎 + 3 个试卷组胶囊，点击「带我做第一题」后回复与欢迎均在；截图确认窄屏排版正常。
- 测后已清空该测试源：localStorage、sessionStorage、IndexedDB `learningos`、Service Worker、Cache Storage。

### 三项命令原样结果（0.3 完成时）

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files  84 passed (84)` / `Tests  775 passed (775)`
- `npm run build`：
  - `dist/assets/index-D08oWY16.js  373.81 kB │ gzip: 125.29 kB`
  - `(!) Some chunks are larger than 400 kB after minification.`（按需加载的 pdf 分块，既有提示）
  - `✓ built in 5.74s`

---

## 2. A1 考试入口合一

**状态：已完成，待核验。**

### 改了什么

- 新增 `src/components/exam/QuickExamForm.svelte`（共用一步建考试表单）：
  - 类型分段按钮：小测 / 期中 / 期末 / 其他，默认期末；日期必填，未填点创建就地提示「先选考试日期」并聚焦日期框。
  - 名称自动为「{课程名} {类型}」，跟随课程/类型变化；用户手动改过后不再自动改（清空时创建仍回退自动名）。
  - 「创建并去备考」（提交进入 `#/exam/<id>`）与「只创建」（留在原页）；底部小字为约定文案；用 `createExamPlan`，
    阶段由底层默认 `outline`（考点梳理），范围为空、目标/课堂留空。
  - 传入 `courses` 时显示「课程（可多选）」；课程页打开时自动选中当前课程。
- 新增 `src/components/spaces/CourseExamCard.svelte`：
  - 有考试：大号剩余天数 + 天后（当天「今天」、过期「已结束」）、考试名、日期/类型、范围一行截断、
    「现在在：{阶段名}」、缺口提示（`stats.openWrongQuestionsCount > 0` 时「还有 N 道错题没掌握」）、
    5 段进度条、主按钮「继续备考」链接 `#/exam/<id>`。
  - 多场考试：显示切换下拉，已结束标「（已结束）」，默认由 `nearest()` 选最近一场未考。
  - 无考试：虚线框「这门课还没有考试 / 老师说了考试时间就加上，平时照常学。」+「添加考试」原地展开 QuickExamForm。
- `SpaceDetailView.svelte`：
  - 去掉「持续学习 / 考试冲刺」切换、mode 状态/切换逻辑及样式；保留 `initialMode` / `onModeChange` props 兼容 App 调用但忽略，
    `?mode=sprint` 照常打开总览；保存的学习位置不再带 `&mode=sprint`。
  - 分页「题库与模考」改名「题库与错题」；`normalizeTab` 对 `wrongs/mock/diagnostic` 均落到 `exams`。
- `SpaceOverviewTab.svelte`：删除整个 sprint 分支及无用的考试/规划数据与样式；总览顶部放 `CourseExamCard`；
  右侧「复习与考试」面板去掉 sprint 入口，改为「复习与错题」（闪卡与错题）。
- `ExamPrepView.svelte`：
  - 列表页「新建一场考试」改用 `QuickExamForm`（显示课程多选）；`?new` 直接打开该表单。
  - 原表单（名称/日期/时间/类型/课程/范围/目标/课堂）保留在「改范围」编辑中。
  - 旧课程日期迁移提示搬到备考列表页顶部，只有点「确认迁移全部 N 门课程」才迁移；含候选变化「请重新核对」保护与成功提示。
  - `ExamPractice` 的 `onOpenSpace` 不再传 `'sprint'`。
- `SpacesView.svelte`：课程卡倒计时入口与编辑弹窗「设置考试」改为打开课程总览（不再传 `'sprint'`）；提示文案改为
  「创建后，在课程总览里添加考试。」
- `ExamsTab.svelte`：
  - 删除「模拟考试 / 自适应诊断」顶部子页与组卷、作答、诊断发起入口；顶部换成「模考和诊断在备考里做」+ 按钮
    （有考试：`去备考` 链到 `nearest(plans)`；无考试：`添加考试` 原地展开 QuickExamForm）。
  - 保留题库与错题本；历史模考和诊断记录放进可展开的「历史模考与诊断」只读区：已交卷可「回看分析报告」，
    非完成记录不提供继续/开始；历史诊断通过 `AdaptiveDiagnostic readOnly` 查看报告，不提供开始/继续/再次诊断。
- `AdaptiveDiagnostic.svelte`：新增可选 `readOnly`；只读时不显示启动/作答/继续/再次诊断入口，保留历史与报告查看。
- `CourseExam.svelte`：**已删除**（见下方「测试文件调整」）。
- `HowTo.svelte`：删除 `sprint` 引导条目；`CommandPalette.svelte` 的「备考」副标题改为「建考试，一步步准备到考场」。

### 测试文件调整（超出“同名测试”范围，特此说明）

- `src/components/batchSafety.test.ts` 原先 `import CourseExam from './spaces/CourseExam.svelte'` 并测试其迁移确认流程；
  删除该组件后该文件会无法编译，且其中 Guide 用例断言了旧「自动弹出」行为。该文件不在交接单允许我写的文件清单内，
  但为了保证 `npm run check` / `npm test` 通过，做了最小调整：
  - 移除已删除的 `CourseExam` 引用及其两个迁移用例（迁移用例改到允许同名的新测试
    `src/views/ExamPrepView.test.ts`，用 mock 覆盖「确认才迁移」与「候选变化需重新核对」）；
  - 将 Guide「记录/重放」用例改为先点「怎么用」再断言，对应 A3 的按需行为。
- 请协调者核验这两处测试文件改动是否接受。

### 新增测试

- `src/components/exam/QuickExamForm.test.ts`（3 例）：自动命名/类型/日期必填、手动改名锁定与「只创建」、
  课程多选与命名/spaceIds。
- `src/components/spaces/CourseExamCard.test.ts`（3 例）：空状态展开/取消、倒计时/阶段/缺口/5 段进度/链接、今天与已结束及下拉切换。
- `src/views/ExamPrepView.test.ts`（2 例）：备考列表迁移提示确认才执行、候选变化重新核对。

### 契约

无新增契约签名。

### 实测（全新测试源 `http://handoff-a1.localhost:5199`）

- 1440 宽度：
  - 旧链接 `#/spaces/<id>?tab=overview&mode=sprint` 正常落在总览，无模式切换开关；顶部显示虚线「这门课还没有考试」。
  - 点「添加考试」→ 出现一步表单（名称「高等数学 期末」、类型分段、日期、两个按钮、底部说明）；
    不填日期点「只创建」→ 就地提示「先选考试日期」；切「期中」名称变「高等数学 期中」；填日期 `2026-12-30` 点「只创建」→
    留在总览并出现考试卡（12 天后、期中、范围：整门课、现在在：考点梳理、5 段进度、继续备考链接）。
    点「继续备考」跳到 `#/exam/<id>`。
  - 打开 `#/exam` 列表：顶部显示旧课程日期迁移提示（高等数学 · 2027-01-10 · 目标 90 分），迁移前未创建；
    点确认后出现「已迁移 1 场考试，原课程日期已保留。」与「高等数学 期末」。
  - 点「新建一场考试」：共用表单带「课程（可多选）」；选「线性代数」名称变「线性代数 期末」；
    填 `2026-12-25` 点「创建并去备考」→ 跳转新考试页；点「改范围」看到范围/目标/课程等完整编辑字段。
  - 再建一场已过期小测（2026-12-01）后回课程总览：考试卡下拉含 3 场，过期场标「（已结束）」；
    选择已结束场后卡片显示「已结束」。种入错题后卡片显示「还有 1 道错题没掌握」。
  - 点「题库与错题」分页：顶部一行「模考和诊断在备考里做」+「去备考」链到最近未考（期中）；
    无「组卷模考 / 开始自适应诊断 / 继续作答 / 开始考试」等发起按钮。旧链接 `?tab=diagnostic` 落入题库与错题。
  - 展开「历史模考与诊断」：历史模拟卷可「回看分析报告」（返回按钮「返回题库与错题」）；
    历史诊断「查看报告」打开报告且无「再次诊断」入口。
  - 命令面板「备考」副标题为「建考试，一步步准备到考场」。
- 375 宽度（375×812）：
  - 无考试课程「概率论」总览点「添加考试」展开表单（单列布局、分段按钮、按钮换行），截图确认无溢出。
  - 有考试课程「高等数学」总览卡片堆叠布局正常（下拉、倒计时、信息、5 段进度、主按钮），截图确认。
  - 点「题库与错题」分页看到「模考和诊断在备考里做」，点击「去备考」跳到最近考试页。
- `performance` 资源检查无 `/gw/` 或外部域名请求；测后已清空该测试源全部本地数据/IndexedDB/SW/缓存。

### 三项命令原样结果（A1 完成时）

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files  86 passed (86)` / `Tests  781 passed (781)`
- `npm run build`：
  - `dist/assets/index-Kl7O2C4w.js  373.73 kB │ gzip: 125.28 kB`
  - `(!) Some chunks are larger than 400 kB after minification.`（既有提示）
  - `✓ built in 9.99s`

---

## 3. A3 「怎么用」改为按需

**状态：已完成，待核验。**

### 改了什么

- `src/components/Guide.svelte`：
  - 删除首次进入自动弹出逻辑（隐藏容器可见性探测、`IntersectionObserver`、自动设置 `active`），只在用户点击按钮或
    外部 `replay()` 时打开；关闭时仍只在关闭后写 `lo.guide.<id>`。
  - 按钮统一为标题旁的小圆圈「?」+「怎么用」的内联小按钮样式（`.guide-btn` / `.guide-q`，带 hover/focus-visible，
    适配深浅色主题）。
- `src/components/HowTo.svelte`：已随 A1 删除 `sprint` 引导；其余引导内容与对话框逻辑未改。
- 说明：ReaderView 内工具菜单的「怎么用」仍通过 `guide?.replay()` 打开，未新增自动弹出，不在 A3 文件清单内未改。

### 契约

无新增契约签名。

### 实测（全新测试源 `http://handoff-a3.localhost:5199`）

- 1440 宽度：
  - 打开 `#/exam`：不弹「怎么用」对话框；标题旁显示小「?」+「怎么用」按钮。
  - 点击按钮打开「备考 · 怎么用」；关闭前 `lo.guide.exam` 为空，点「跳过」后写入 `1`。
  - 进入课堂页：不自动弹；标题行显示小「?」+「怎么用」按钮（截图确认）；伴学问答开场白与快捷问题也正常显示。
- 375 宽度（375×812）：
  - 英语训练页：不自动弹；标题旁「? 怎么用」按钮存在；点击打开「写作批改 · 怎么用」，跳过写入 `lo.guide.writing`。
  - 词本页：不自动弹；点击「? 怎么用」打开「词本 · 怎么用」。
- 测后已清空该测试源数据；资源检查无 `/gw/` 或外部域名请求。

### 三项命令原样结果（A3 / 最终代码状态）

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files  87 passed (87)` / `Tests  781 passed (781)`
  - 注：`persistence.test.ts`、`contract.test.ts` 标准错误输出仍有既有的本机 3000 端口 `ECONNREFUSED` / `EACCES`，
    相关用例均通过，未改测试环境。
- `npm run build`：
  - `dist/assets/index-Do-OWwja.js  373.92 kB │ gzip: 125.34 kB`
  - `(!) Some chunks are larger than 400 kB after minification.`（pdf 按需分块，既有提示）
  - `✓ built in 6.99s`
- 首屏入口 gzip **125.34 kB**，低于 126.42 kB 上限。

---

## 4. B2 课程三分页（本次仅示意图，等确认再实现）

**状态：示意图已出，等用户确认；尚未实现。**

- 示意图：[`docs/design/mockups/B2.html`](../design/mockups/B2.html)
- 要点：
  - 课程页收成 3 个分页：**课堂 / 资料 / 知识与练习（章节知识 + 题库与错题）**（示意图内可点击切换查看三个分页）。
  - 顶部课程状态条：**综合掌握度** + **A1 考试卡** + **本周任务入口（2/5）**；学习规划编辑页从状态条的「打开规划」进入。
  - 长期记忆不再出现在课程分页；说明区注明并进足迹 › 成长（按课程筛选）。
  - 旧链接落点写明：`?tab=plan` 打开本周任务规划编辑；`?tab=memory` 去足迹 › 成长（本课程筛选）；
    `?tab=overview`/无参数落「课堂」，状态条始终显示；`?tab=knowledge|exams` 落「知识与练习」。
  - 附「没有考试时」状态条对照（中间换成 A1 虚线空状态 + 添加考试），并做了 375 宽度堆叠样式；
    已检查 375 宽度无横向溢出、1440 宽度下考试卡标题/日期/类型/范围单行截断正常。
  - 文件为单文件静态 HTML，无外部资源、无脚本（分页切换用纯 CSS radio 实现）。
- 等待用户确认后再改课程分页相关文件，本轮未动 B2 实现文件。

---

## 5. 已知问题 / 需要协调者确认

1. **测试文件越界说明**：见 A1「测试文件调整」——修改了 `src/components/batchSafety.test.ts`（移除已删除的
   `CourseExam` 引用与两个迁移用例、更新 Guide 按需断言），并新增同名测试 `src/views/ExamPrepView.test.ts`。
   该调整是为了满足「删掉 `CourseExam.svelte`」与「A3 Guide 不再自动弹出」后仍保持 `npm run check` / `npm test`
   通过；若协调者希望测试文件原样保留，请告知，我再配合。
2. 课程页移动端（375）7 个分页在 B2 实现前仍会换行排布（本轮 A1 未收分页；B2 后变 3 个）。
3. 实测中浏览器 `performance` 资源列表未出现任何 `/gw/` 或非测试源请求；测试期间开发服务 `/gw/` 代理指向关闭端口，
   未连接真实网关。
4. B2 尚未实现（按流程等示意图确认）。

---

## 6. 回传 Codex（供更新 `roadmap-2026-12.md` 状态）

| 项 | 状态 | 备注 |
|---|---|---|
| 0.3 | 已完成，待核验 | 已交还 `ReaderChatPanel.svelte`、`CompanionPanel.svelte`（可供 D2）；新增 `ChatWelcome.svelte` + 3 个测试文件 |
| A1 | 已完成，待核验 | 新增 `CourseExamCard.svelte`、`QuickExamForm.svelte`；删除 `CourseExam.svelte`；新增 3 个测试文件；见测试文件调整说明 |
| A3 | 已完成，待核验 | `Guide.svelte` 按需 + 小「?」按钮；`HowTo.svelte` 已无 sprint |
| B2 | 已完成，待核验 | 示意图已获确认并按确认稿实现；新增 `CourseStatus.svelte` 与 2 个测试文件；详见下方「B2 课程三分页实现」 |

---

## 7. B2 课程三分页（已确认，已实现）

**状态：已完成，待核验。** 保留 A1 的考试卡、题库与错题及删除的 sprint 分支；只改了
`src/views/SpaceDetailView.svelte`、`src/components/spaces/{CourseStatus.svelte, KnowledgeTab.svelte, ExamsTab.svelte}`
及同名测试；`CourseExamCard.svelte` 复用 A1 实现未改。未改 App、底层、契约、路线图或其他文件。

### 改了什么

- 新增 `src/components/spaces/CourseStatus.svelte`（顶部课程状态条）：
  - 左：综合掌握度卡片（百分比、知识点数、薄弱数，来自课程页 `overallMastery` 与 `stats`）。
  - 中：直接复用 A1 的 `CourseExamCard`（有考试/多考试下拉/已结束/缺口/5 段进度/继续备考，以及无考试虚线框 + 添加考试
    + 一步表单），考试卡在状态条格子里撑满高度。
  - 右：本周任务入口（唯一可点击的整卡按钮）显示「本周任务 · 已完成/总数」、进度条、最多 2 条任务预览和「打开规划 →」；
    无任务时显示「去排任务 / 本周还没有排任务」。内部用 `listWeekCalendar(spaceId)` 读取本周，订阅 `onPlannerChanged`
    刷新（80ms 合并）；点击调用 `onOpenPlanner`。
  - 响应式：≤960px 掌握度 + 考试卡一行、本周任务通栏；≤760px 三块单列堆叠，掌握度横向。
- `SpaceDetailView.svelte`：
  - 分页从 7 个（总览/课堂/学习资料/章节知识/学习规划/题库与模考/长期记忆）收成 **3 个**：
    `课堂 / 资料 / 知识与练习`；默认进入「课堂」；移除了总览、长期记忆、学习规划分页与对应旧渲染。
  - 顶部保留课程头（返回、星标、分类/归档/目标分徽标、名称、描述、折叠的「课程数据与工具」含 KPI 与校准掌握度），
    去掉重复的掌握度角标与考试倒计时徽标；下方固定显示 `CourseStatus`。
  - 旧链接映射（`normalizeRoute` / `normalizeTab`）：
    - `?tab=overview`（或无参数/未知/memory 兜底）→「课堂」，状态条始终显示；
    - `?tab=knowledge`、`?tab=exams`（以及旧的 `wrongs/mock/diagnostic/practice`）→「知识与练习」；
    - `?tab=plan` → 直接打开学习规划编辑页（`plannerOpen=true`，URL 保持 `tab=plan`）；
    - `?tab=memory` 实测由 Codex 在 App 统一接管并落到足迹「成长」（同时 `normalizeRoute` 内部也有无报错兜底）。
  - 「知识与练习」内上下叠放：`KnowledgeTab embedded`（章节知识）+ `ExamsTab`（题库与错题），保留二者原有功能
    （知识点树/图表/新建/编辑、题库/错题本/一键出题/手动录题/去备考/只读历史模考与诊断）。
  - 学习规划编辑页：点状态条「本周任务」打开 `planner-shell` 内嵌 `PlannerTab`（上方有「学习规划」标题、说明和
    「返回课程」按钮），同时 `onTabChange('plan')` 更新路由；点任意分页可退出规划并切页；`?tab=plan` 同样打开。
    `PlannerTab` 保留原有周历/新建任务/拖拽/改期/改状态/删除等功能；编辑后状态条周任务进度随 `onPlannerChanged` 实时更新。
  - 位置记录改为写规范化后的 `?tab=plan` 或当前三分页；标签页徽标只保留「资料」材料数、「知识与练习」知识点数。
- `KnowledgeTab.svelte`：新增可选 `embedded`（默认 false，保持独立用法不变）。`embedded` 时隐藏重复的
  「综合掌握度仪表横幅」，改为紧凑的「章节知识」标题 + 统计（共/已掌握/学习中/薄弱/未开始）+「重算掌握度」「新建知识点」按钮；
  原有图表、筛选、搜索、知识点树与弹窗逻辑全部保留。
- `ExamsTab.svelte`：在顶部增加「题库与错题」区块标题与说明（「题库刷题、错题本和 AI 出题；模考和诊断统一在备考里做。」）；
  A1 的说明行「模考和诊断在备考里做」+「去备考」、题库/错题本切换、只读历史模考与诊断均保留。
- `LessonsTab.svelte`、`CourseExamCard.svelte`、`SpaceMaterialsTab.svelte`（Codex 负责的课程资料导入区）沿用现有实现，
  `资料` 分页直接渲染 `SpaceMaterialsTab`；`MemoryTab.svelte` 与 `SpaceOverviewTab.svelte` 文件保留但不再被课程页引入/渲染
  （未删除文件，留待协调者决定是否清理）。`App.svelte` 未改。

### 新增测试

- `src/components/spaces/CourseStatus.test.ts`（2 例）：掌握度 + A1 考试卡 + 本周任务计数/预览与点击回调；
  无任务空状态、跳过任务不计入、`onPlannerChanged` 刷新周历。
- `src/views/SpaceDetailView.test.ts`（3 例，使用假 IndexedDB 真实 store）：三分页标签与默认课堂、点击分页回调；
  旧链接 `overview→课堂`、`knowledge/exams→知识与练习`；`?tab=plan` 打开规划编辑页、返回课程回课堂、
  点状态条本周任务进入规划并显示真实任务。

### 契约

无新增契约签名；只从 `src/lib/index.ts` 导入。

### 实测（全新测试源 `http://handoff-b2app.localhost:5199`）

- 环境：开发服务 `LO_GATEWAY_PORT=9 LO_DATA_PORT=9`（`/gw/`、`/api/v1/` 代理指向关闭端口，不触达真实网关/数据）；
  本机假 AI `127.0.0.1:5299/v1`（测试源仅写本地 provider 配置，本次未发起 AI 请求）；种入概率论课程
  （2 个知识点、1 份讲义、1 道错题、3 个任务其中 1 个已完成、2 场考试：期末专项训练中 + 已结束月考）和无考试课程「线性代数」。
- 1440 宽度：
  - 默认进入课程页：顶部状态条显示 `0%` 掌握度、考试卡（12 天后、期中... 实为期末、专项训练、还有 1 道错题没掌握、
    5 段进度第 3 阶段、切换下拉含「（已结束）」项、继续备考链接）和「本周任务 1 / 3」+ 2 条任务预览；恰好 3 个分页
    标签「课堂 / 资料 / 知识与练习」，默认选中课堂。
  - 依次点击「资料」→ 显示课程资料列表与讲义；点击「知识与练习」→ 同页显示「章节知识」（2 个知识点、知识点树/图表、
    新建/重算按钮）与「题库与错题」（题库 1 / 错题本 1、一键出题、去备考链接、历史只读区）；点击「课堂」返回课堂列表。
  - 点击状态条「本周任务」→ URL 变为 `?tab=plan`，进入内嵌学习规划编辑页；在规划页「手动新建任务」新建
    「复盘贝叶斯公式」（2026-12-20）→ 提示成功且状态条计数变 `1 / 4`；把一条待办状态改为已完成 → 计数变 `2 / 4`；
    点「返回课程」→ 回到课堂且 URL 变 `?tab=lessons`。
  - 旧链接：`?tab=overview` → 课堂（状态条在）；`?tab=knowledge` 与 `?tab=exams` → 知识与练习（已选中、两区都在）；
    `?tab=plan` → 规划编辑页；`?tab=memory` → App 落到足迹「成长」页（标题「成长」）。
  - 无考试课程「线性代数」：状态条中间为虚线「这门课还没有考试 / 老师说了考试时间就加上，平时照常学。 / 添加考试」，
    周任务入口显示「去排任务 / 本周还没有排任务」；点「添加考试」原地展开一步建考试表单（自动名「线性代数 期末」），
    点「取消」恢复虚线空状态。
- 375 宽度（375×812）：
  - 状态条三块单列堆叠（各宽 332，无横向溢出 `scrollWidth 360 ≤ innerWidth 375`），三分页等宽三列（104px）；
  - 实际点击「资料」→ 资料区、点击「知识与练习」→ 章节知识+题库与错题、点击「课堂」→ 课堂；
  - 旧链接 `overview/knowledge/exams/plan` 均按上面规则落位（无横向溢出）；
  - 点击本周任务进入规划页（`scrollWidth 360`），改任务状态后状态条更新为 `4 / 4`，点「返回课程」回课堂；
  - 无考试课程点「添加考试」展开表单（自动名「线性代数 期末」、含取消与两按钮），无横向溢出。
- `performance` 资源检查无 `/gw/` 或非测试源请求；测后已清空测试源的全部 localStorage / sessionStorage /
  IndexedDB `learningos` / Service Worker / Cache Storage，并关闭测试标签与临时本地服务。

### 三项命令原样结果（B2 完成时）

- `npm test`：
  - `Test Files  89 passed (89)`
  - `Tests  786 passed (786)`
- `npm run build`（经用户确认与 Codex 错开时间后执行）：
  - `dist/assets/index-BXaKoiYY.js  361.00 kB │ gzip: 120.70 kB`
  - `(!) Some chunks are larger than 400 kB after minification.`（既有 pdf 按需分块提示）
  - `✓ built in 8.10s`
  - 首屏入口 gzip **120.70 kB**，低于 126.42 kB。
- `npm run check`（重跑原样输出）：
  - `svelte-check found 0 errors and 1 warning in 1 file`
  - 唯一警告在 **Codex 负责**的 `src/views/SettingsView.svelte:2227`：`Unused CSS selector ".privacy-note"`；
    我的 B2 改动文件与新增测试均为 0 错误 0 警告。用户已选择由 Codex 删除该未用样式；我未越界修改该文件。
    待 Codex 删除后 `npm run check` 应为 0 错误 0 警告（如最终提交前仍需我复跑可随时补）。

### 未做项及原因 / 已知问题

1. `MemoryTab.svelte`、`SpaceOverviewTab.svelte` 仅从课程页移除引用与渲染，文件未删除（交接单未要求删除，避免影响其他分工）。
2. 旧 `?tab=memory` 的跳转由 App/Codex 接管，本轮未改 App；实测已落到足迹「成长」。若 App 未接管时进入
   `SpaceDetailView`，`normalizeRoute` 会无报错回退到「课堂」。
3. 顶部「课程数据与工具」折叠区保留原有 KPI、配置 AI、校准掌握度；未放进示意图顶部条内，保持折叠不占空间。
4. `npm run check` 的 1 条警告来自 Codex 的 `SettingsView.svelte`（见上），不属 B2 文件；其余检查均完成。
5. 首页「接着来」任务展示、足迹「成长」长期记忆融合、课程资料导入区未改，由 Codex 负责。

### 回传 Codex（路线图 B2 状态）

| 项 | 状态 | 备注 |
|---|---|---|
| B2 | 已完成，待核验 | 课程三分页（课堂/资料/知识与练习）+ 顶部课程状态条（掌握度/考试卡/本周任务）+ 规划编辑页；旧 plan/overview/knowledge/exams 映射完成；新增 `CourseStatus.svelte`、`CourseStatus.test.ts`、`SpaceDetailView.test.ts`；`npm test` 89/786 通过，build gzip 120.70 kB；`npm run check` 仅剩 Codex `SettingsView.svelte` 的 `.privacy-note` 警告待删 |
