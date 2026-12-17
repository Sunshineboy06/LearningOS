# 第二轮策划书：打通与收尾（2026-12-18 起）

协调者（Claude）写，执行和验收交给 **Codex** 与 **DeepSeek**。双方互相验收通过即为完成，协调者不再复核（用户 2026-12-18 决定），只在用户说提交时提交。

依据：
- 总任务清单 [`roadmap-2026-12.md`](roadmap-2026-12.md) 里还没做的 D1、D2、L4，以及待验收的 B5、B6、C1–C3；
- 上一轮核验留下的问题，见本文 F1–F3；
- 交接报告 [`../reports/handoff-2026-12-18-Claude.md`](../reports/handoff-2026-12-18-Claude.md) 的「已知问题」。

本轮目标有两个：
1. 让学过的东西流动起来：读过的文章变成练习题，问答结果流进足迹；
2. 把上一轮的尾巴收干净。

---

## 0. 角色、顺序和规则

| 角色 | 负责 |
|---|---|
| **Codex** | 底层：D1、D2 的接口和数据，F3；验收 DeepSeek 的全部交付（含 F4、L1、L2）；验收上一轮协调者做的 B5、B6、C1–C3 |
| **DeepSeek** | 界面：D1、D2 的界面接入，F1、F2、F4、L1、L2、L4；验收 Codex 的全部交付 |
| **协调者** | 回答问题、裁决分歧；用户说提交时提交。不复核、不写功能代码 |

**谁做的就不由谁验收。** 每一项都要另一方签字，协调者才提交。

### 执行顺序

1. **第一步（可并行）**
   - DeepSeek：做 F1、F2、F4、L1、L2、L4；D1、D2 的界面里不依赖新接口的部分（卡片、按钮的布局和样式）也可以先做。
   - Codex：先验收 B5、B6、C1–C3（见第 5 节），再做 D1、D2、F3 的底层。
2. **第二步**：Codex 交付接口之后，DeepSeek 把 D1、D2、F3 的界面接上真实数据。
3. **第三步**：互相验收，写验收报告（见第 6 节）。
4. **第四步**：双方验收都通过后告诉用户；用户说提交时，协调者按验收报告提交，不再复核。

### 规则

沿用 `AGENTS.md`，下面几条在本轮特别重要：
- 本轮所有项用户都已确认，不需要再出示意图：D1、D2 由用户在 2026-12-18 确认（「d1，d2 没问题」），按本文的描述直接做。所有改动都要附改前改后截图。
- 两个人不同时改同一个文件。文件归属见第 7 节，有冲突先在报告里说，由协调者裁决。
- 契约文件（`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`）只增不改：
  - 本文列出的新增项已预先批准，由 Codex 直接加；
  - 列表以外的新增，写进 `docs/requests/codex.md` 等批准。
- 不装依赖，不跑 git 命令，不打安装包。唯一例外：L2 验收要用 `npx tauri build --no-bundle` 构建一个不安装的桌面程序做实测（第 8 节）。
- 新功能用到的 AI 调用都走用户自己配的服务（`streamComplete` 和 `ask` 等现有入口），不新增任何对外网络请求。
- 用户导入的文章和 AI 返回的文字一律按纯文本渲染，不进 `{@html}` 或 `innerHTML`。
- 首屏 JS 压缩后不超过 **126.42 kB**（现在是 121.01 kB）。新功能放进懒加载的视图或用 `await import()`。
- 界面文字用简体中文。和用户对话的 AI 文字加 `class="font-talk"`。颜色、圆角用 `--mat-*` 和 `--radius-*` 变量（交接单 §7、§8）。

---

## 1. D1：英语练习默认从读过的文章出题

### 为什么

「练」里的写作、汉译英题目来自内置题库或 AI 随机出题，和用户读过的文章没有关系。精听默认打开文章列表的第一篇，不是最近读的那篇。读和练是断开的。

### 用户看到什么

- 写作批改、汉译英、精听三个分页的顶部，都有一张「来自你读过的文章」卡片：
  - 显示文章标题和读到的位置；
  - 默认选中最近读过的那篇英文文章，可以换成最近 5 篇里的另一篇；
  - 旁边保留「换成题库题」，原来的内置题库和 AI 出题都还在。
- **写作批改**
  - 题目围绕这篇文章的话题出：四级或六级的作文情境，要求用上这篇文章里收藏的 2–3 个生词，题目里列出这几个词。
  - 需要 AI。没配 AI 时，卡片说明「配好 AI 后可以按你读过的文章出题」，并带「去设置」，题目照旧从题库出。
- **汉译英**
  - 从文章里挑 1–3 句。优先挑含收藏生词的句子，其次挑长句。
  - 中文原文的来源：
    - 这几句已有段落译文缓存（双栏翻译 R9 的缓存，见 `core-translation-cache`），直接用缓存，不调 AI；
    - 没有缓存时调 AI，把这几句译成中文。
  - 用户写完英文提交批改时，文章原句作为参考译法一起给批改，批改结果里显示「原文是这样写的」。
  - 没配 AI 且没有缓存译文时，退回题库，并说明原因。
- **精听**
  - 默认打开最近读的那篇。没有读过的文章时，保持现在的行为。
  - 「从读到的位置开始」：进入时定位到上次读到的段落附近。

### 底层（Codex）

预先批准的契约新增，只能加，不能改原有字段：

```ts
// types.ts
PracticePrompt.source: 'builtin' | 'ai' | 'article'   // 加一个取值
PracticePrompt.articleId?: string
PracticePrompt.articleTitle?: string
PracticePrompt.reference?: string        // 汉译英：文章原句（参考译法），按出现顺序以换行分隔
PracticePrompt.targetWords?: string[]    // 写作：要求用上的收藏生词

// index.ts
recentPracticeArticles(limit?: number): Promise<ArticleSummary[]>
//   最近读过的英文阅读文章（role 为 english-reading，readability 为 ok，有阅读记录），最近的在前，默认 5 篇
articlePracticePrompt(opts: {
  kind: 'cet_writing' | 'zh_to_en'; level: 'cet4' | 'cet6'; articleId?: string; signal?: AbortSignal
}): Promise<PracticePrompt>
//   不传 articleId 时用最近一篇。没有可用文章时抛 Error('还没有读过的英文文章')。
//   需要 AI 而又没配时抛 AiError('no-key')（现有错误码），界面据此退回题库。
```

要求：
- 汉译英挑句只在本地做：优先含收藏生词的句子，其次挑 12–40 个词的句子，跳过标题、图注和公式。同一篇文章连续出题时不重复挑同一句（参照现有 `next()` 记录用过的题的做法）。
- 有缓存译文时完全不调 AI。调 AI 时用轻量模型，只送选中的几句，不送整篇。
- 写作出题调 AI 时，只送文章标题、开头约 1500 字和选中的生词，用强模型（和现有 `generate()` 一样）。返回的题目要经过 `validBody` 一类的校验。
- `gradeWriting` 收到 `reference` 时，把它作为参考译法放进批改提示，提示词里写明「参考译法只是一种写法，不要求逐字一致」。批改结果的字段不变。
- 精听不需要新接口。界面用 `recentPracticeArticles(1)` 选默认文章，用现有的 `getLastLearningLocation` 一类接口取读到的位置。如果现有接口不够，写进 requests。
- 测试至少覆盖：
  - 最近文章的排序与过滤；
  - 挑句的优先级和去重；
  - 有缓存译文时不调 AI；
  - 没配 AI 时抛 `no-key`；
  - 没有文章时的错误；
  - `reference` 进入批改提示。

### 界面（DeepSeek）

- 用户已按本文描述确认，不出示意图，直接做。卡片放在三个分页顶部；没配 AI、换文章下拉、退回题库这几种状态都要有，并附截图。
- 文件：`EnglishView.svelte`、`english/WritingPane.svelte`、`english/ListeningPane.svelte`；需要时在 `english/` 下新增一个 `ArticleSourceCard.svelte`。

### 验收要点（由 Codex 验收界面，DeepSeek 验收底层）

- 读过一篇文章并收藏 2 个词之后：
  - 写作题列出这 2 个词；
  - 汉译英的中文对应文章原句；
  - 精听默认就是这篇文章。
- 没配 AI：写作退回题库并说明原因；汉译英在有缓存译文时照常出题，没有缓存时退回题库。
- 一篇都没读过：三个分页都和现在一样，不报错。
- 网络面板里除了用户自己配的 AI 地址，没有其他对外请求。

---

## 2. D2：问答之后「存进知识库」「标记为没懂」

### 为什么

问答栏里得到的好解释，用完就埋在对话记录里。没懂的问题也没地方标出来，足迹里的「问题」和首页「这几个问题现在能讲清楚吗」都缺这个信号。

### 用户看到什么

- 「边读边问」（`ReaderChatPanel`）和课程、考试的问答（`CompanionPanel`）里，每条 AI 回答下面原来只有「转成复习卡」，旁边再加两个轻按钮：
  - **存进知识库**：
    - 存成一条笔记：标题取用户的问题，正文是回答，来源记下对话、文章和页码，属于当前课程。
    - 存好后按钮变成「已存入 · 查看」，点了打开 `足迹 › 知识库` 并定位到这条笔记。
    - 再点一次不会重复存，会提示「已经存过了」。
  - **标记为没懂**：
    - 把对应的问题标成卡点。
    - 它出现在 `足迹 › 问题` 的卡点筛选里，也进入首页「这几个问题，现在能讲清楚吗」的候选。
    - 按钮变成「已标记没懂 · 撤销」，撤销后恢复原状态。
- 两个按钮都不调 AI，点了立刻生效。
- 流式输出没结束之前不显示这两个按钮。

### 底层（Codex）

预先批准的契约新增：

```ts
// index.ts
saveAnswerToNotes(answerMessageId: string): Promise<{ note: KnowledgeNote; created: boolean }>
//   找到这条回答和它前面的用户问题，建一条 layer 为 'raw' 的笔记：
//   title 为问题，去空白后最多 40 字；markdown 为回答原文；
//   sources 为 [{type:'chat', id: answerMessageId, label: 会话标题}]，有文章时再加 {type:'article', id, label, page}；
//   spaceId 和 lessonId 跟会话一致。
//   同一个 answerMessageId 再调用时返回已有笔记，created 为 false。
setAnswerNotUnderstood(answerMessageId: string, value: boolean): Promise<Inquiry | undefined>
//   找到这条回答对应的 Inquiry（它的 messageId 等于回答前一条用户消息的 id）。
//   value 为 true：status 设为 'open'，并记下 stuckAt；value 为 false：清掉 stuckAt，status 恢复成标记前的值。
//   找不到对应 Inquiry 时（例如 recordInquiry 为 false）返回 undefined，界面隐藏这个按钮。
answerFlags(answerMessageIds: string[]): Promise<Record<string, { noteId?: string; notUnderstood: boolean }>>
//   界面打开对话时一次性取回按钮状态

// types.ts
Inquiry.stuckAt?: number
Inquiry.statusBeforeStuck?: InquiryStatus
```

要求：
- `getRevisitInquiries` 把 `stuckAt` 有值的问题排在前面。
- 足迹「问题」页的卡点筛选包含这些问题。具体按现有字段怎么筛，由 Codex 决定，写进报告。
- 笔记存储复用 `createNote`。笔记要带一个能反查到回答的来源，`answerFlags` 靠它判断是否已经存过。不新增数据库表；如需新索引，写清迁移方式。
- 测试覆盖：
  - 重复保存不产生第二条；
  - 有文章和没文章时的来源；
  - 标记和撤销会恢复原状态；
  - 找不到 Inquiry 时返回 undefined；
  - 标过的问题在 `getRevisitInquiries` 里排在前面；
  - `answerFlags` 的结果。

### 界面（DeepSeek）

- 用户已按本文描述确认，不出示意图，直接做。三个按钮（转成复习卡、存进知识库、标记为没懂）放在一行，要轻，不能比回答本身显眼。附默认、已存入、已标记三种状态和手机宽度下的截图。
- 文件：`reader/ReaderChatPanel.svelte`、`CompanionPanel.svelte`。
- 知识库定位：`#/footprints?tab=notes&note=<id>`。如果知识库页现在还不支持 `note` 参数，由 DeepSeek 在 `footprints/` 的知识库面板里补上。

### 验收要点

- 两个问答面板里各自试一遍：
  - 存进知识库 → 在足迹知识库里能看到，来源正确；再点一次不重复；
  - 标记没懂 → 足迹问题页能筛出来，首页候选里出现；撤销后恢复。
- 刷新页面后按钮状态还在。
- 流式输出过程中不出现这两个按钮。
- 手机宽度下按钮不挤成多行，也不撑破气泡。

---

## 3. F1–F3：上一轮核验留下的问题

| # | 问题 | 怎么改 | 负责 |
|---|---|---|---|
| F1 | 打开旧地址 `#/analytics` 显示的是新位置，但地址栏不变 | App 解析到 analytics 时，用 `history.replaceState` 把地址改成 `#/footprints?tab=stats`，不新增历史记录 | DeepSeek |
| F2 | 各处「未配置 AI」的提示只说「API Key」，和现在「账号登录优先」的说法不一致 | 统一成「还没配好 AI。可以用账号登录，也可以自己填 API Key」，按钮统一为「去设置」，打开 `设置 › AI`。涉及：`CompanionPanel`、`ExerciseCard`、`ExercisesSection`、`WordCard`、`reader/AlignedCopyModal`、`reader/BilingualPane`、`reader/ReaderChatPanel`、`spaces/MemoryTab`、`AnalyticsView`（以 `grep "API Key\|未配置 AI\|尚未配置"` 为准）。只改文字和跳转，不改逻辑 | DeepSeek |
| F3 | `足迹 › 成长 › 盲区洞察与学习过程` 不能按课程筛选，其他子页都可以 | Codex 先看洞察和成长故事的证据里能不能取到课程。能取到：给 `listInsights` / `getGrowthStories` 加可选的 `spaceId` 筛选（契约新增，已预先批准：`listInsights(filter?: { spaceId?: string })`、`getGrowthStories(limit?: number, filter?: { spaceId?: string })`），再由 DeepSeek 在页面上加和其他子页一样的「全部课程」下拉。取不到：在报告里写明原因，这一项关闭 | Codex 底层 + DeepSeek 界面 |

---

## 4. L4：各页标题区高度一致

### 现象

各页的大标题离顶部的距离、字号、和下面内容的间距不统一：
- 英语和足迹顶部有一排悬浮的分页标签，课程、备考、设置没有；
- 课程详情用的是卡片式页头。

切换页面时标题会上下跳。

### 要求（DeepSeek）

- 先量：在 1440 和 375 两种宽度下，记录各页 `h1` 的顶部位置、字号和行高。页面包括：
  - 今天（顶部天空卡除外）、课程、课程详情、英语的读 / 词 / 练、备考、足迹三个分页、检索、设置。
- 同一层级的页面统一到一套规格：
  - 有分页标签的页面，标签条的高度和标题位置一致；
  - 没有分页标签的页面，标题顶部和有标签的页面对齐，或者统一留出同样高度的空位。二选一，在报告里说明理由。
- 优先改公共样式（`src/styles/app.css` 的 `.v-head`、`.v-title`、`.page-title`），不要每页各写一套。
- 附改前和改后同位置的截图，以及测量表。

### 验收要点

- 同层级页面之间 `h1` 顶部位置相差不超过 4px，字号一致。
- 手机宽度下没有横向溢出，标题不被底栏或悬浮条遮住。

---

## 5. 上一轮遗留的验收：B5、B6、C1–C3（由 Codex 验收）

协调者做的这几项还没经过第二个人。Codex 按交接报告逐项实测，发现问题直接写进验收报告，**不要自己改**（这些文件本轮归 DeepSeek，或者不在本轮改动范围内）。

| # | 看什么 |
|---|---|
| B5 | 设置分四组：AI / 阅读与语音 / 数据 / 外观。AI 组：「用账号登录」只显示一行说明和「选择账号」，点了才展开；下面是「自己填 API Key」；「高级」里依次是模型分工、多服务商优先级、预算、统计范围和 AI 用量统计。各个深链 `?focus=` 都能跳到对应位置 |
| B6 | `足迹 › 成长 › 学习数据` 里有趋势、各课程掌握度和周报；设置的 AI 高级里有 AI 用量；命令面板、时间线、`#/analytics` 都能到新位置 |
| C1 | 全新测试源首次打开首页会出现三选一。三条路都要走一遍：读英文材料打开示例文章；跟一门课建课后进资料页；快考试了建课程和考试后进备考页。已有课程、资料或已配 AI 的老用户不会弹出 |
| C2 | 配 AI 一步可以跳过；已配 AI 时这一步被跳过；Esc 在每一步都是「先不」 |
| C3 | 选过的方向记在 `lo.onboarding`；首页问候请求里带上 `direction`。没配 AI 时这一点看不到，可以看单元测试或请求内容 |

---

## 6. 实测与验收的统一做法

- **三项命令**都要通过，并在报告里贴原样结果：`npm run check`（0 错误 0 警告）、`npm test`、`npm run build`（附首屏 JS 的 gzip 大小）。
- **隔离测试服务**：用 `.claude/launch.json` 里的 `dev-isolated`（端口 5174，网关和数据服务都指向关闭的 9 端口），或者自己起同样配置的服务。
  - 绝不访问 `/gw`，绝不用真实账号，不碰用户真实数据。
- **全新测试源**：每轮验收用一个新的 `http://<名字>-test.localhost:5174`。测完清空 localStorage、sessionStorage、IndexedDB、Service Worker 和缓存，恢复视口，关闭自己起的服务和标签页。
- **测试数据**可以在测试源的控制台里用 `await import('/src/lib/index.ts')` 调用接口创建，例如 `createSpace`、`createLesson`、`createExamPlan`。
- **宽度**：1440 和 375 都要看。
- **已知的测试环境现象**：Claude 内置浏览器面板不截图时不绘制画面，页面切换动画会一直停着，看起来像卡住。截一张图就会继续，这不是程序的问题。其他浏览器没有这个现象。
- **报告**（写在 `docs/reports/`）：
  - 执行报告：`round2-Codex.md`、`round2-DeepSeek.md`。写做了什么、没做什么和原因、三项命令结果、已知问题、请求。
  - 验收报告：`round2-acceptance-Codex.md`、`round2-acceptance-DeepSeek.md`。每一项写「通过 / 不通过」、怎么测的、证据（截图路径或断言）、不通过的复现步骤。
  - 不通过的项退回执行方修，修完再验，直到通过。

---

## 7. 文件归属（本轮）

| 归属 | 文件 |
|---|---|
| Codex | `src/lib/**`（含上面列出的契约新增）、对应的 `*.test.ts`、`docs/requests/codex.md`、`docs/reports/round2-Codex.md`、`docs/reports/round2-acceptance-Codex.md` |
| DeepSeek | `src/App.svelte`、`src/views/**`、`src/components/**`、`src/styles/**`、`docs/requests/deepseek.md`、`docs/reports/round2-DeepSeek.md`、`docs/reports/round2-acceptance-DeepSeek.md` |
| 协调者 | 本文、`roadmap-2026-12.md`、`AGENTS.md`、`package.json`、`.claude/**` |

界面测试文件（`src/components/**/*.test.ts`、`src/views/**/*.test.ts`）归 DeepSeek。

---

## 8. 用户已拍板的事（2026-12-18，「按你的建议办」）

用户已决定下面三项，本身就是确认，不需要再出示意图。都由 DeepSeek 执行，Codex 验收；改前改后要附截图。

### L1：漂浮单词背景只加到「发现」

- 把英语书架（`LibraryView.svelte`）的漂浮单词背景加到 `英语 › 读 › 发现` 页。词本、背单词、训练页不加。
- 复用书架的同一套实现，抽成一个组件，放在 `src/components/english/` 下。两个页面共用它，不要复制代码。
- 背景跟随鼠标的光圈必须用浅色柔光，和 2026-12-18 修过的书架一致（`color-mix(in srgb, var(--paper) 70%, transparent)`），不能再出现深色光斑。
- 尊重「减少动态效果」设置：开了就不飘；标签页不可见时暂停。
- 验收要点：
  - 发现页能看到漂浮单词，文字和按钮都在它上面，可以正常点击；
  - 浅色和深色主题下都没有深色光斑；
  - 打开「减少动态效果」后单词静止；
  - 首屏 JS 不变大（背景只在英语页懒加载）。

### L2：专注模式下隐藏桌面版标题栏，鼠标移到顶边再浮出

- 只影响桌面版（`isDesktopShell()` 为真）。浏览器版没有这条标题栏，什么都不变。
- 阅读器进入专注模式时，`DesktopTitlebar` 收起，阅读区占满窗口顶部。
- 鼠标移到窗口最上沿约 6px 内时，标题栏浮出，样式按左侧专注 / Aa 悬浮条那套透明玻璃。移开约 1 秒后再收起。
- 浮出时也能拖动窗口，最小化、最大化、关闭按钮都能用。
- 用键盘时，焦点移到标题栏按钮上也要让它浮出。
- 退出专注模式后立刻恢复原样。
- 文件：`src/components/DesktopTitlebar.svelte`、`src/App.svelte`，以及阅读器里专注模式的状态出口。专注状态怎么传到 App，由 DeepSeek 决定，写进报告。
- 验收要点：
  - 必须在真实桌面窗口里测，不用安装包：
    1. 用 `npx tauri build --no-bundle` 构建（PATH 里要有 `~/.cargo/bin`）。
    2. 启动 `src-tauri/target/release/learning-os.exe`。启动前把 APPDATA、LOCALAPPDATA、USERPROFILE、WEBVIEW2_USER_DATA_FOLDER 都指向一个临时目录，config.json 的 `port` 设为 5191，`LO_GATEWAY_PORT` 设为 5190。这样不碰用户已装的版本和数据。
    3. 窗口用 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` 加一个小的 CDP 脚本驱动。
  - 测完关掉自己起的进程，删掉临时目录。
  - 浏览器版只需确认没有变化。

### F4：英语书架去掉顶部的「继续阅读」条

- 删掉 `LibraryView.svelte` 里顶部那条「继续阅读」（`resume-card`，标题是「继续上次学习」）。保留底部「继续阅读」摘录区和词条卡。
- 底部摘录区原来只在有 `continueArticle` 时显示，要确认：只读过一篇、读完、一篇都没读，这三种情况下页面都不空、不报错。
- 删掉不再使用的样式，`svelte-check` 不能出现未使用选择器的警告。
- 验收要点：
  - 书架上只剩一个「继续阅读」；
  - 点它会回到上次读到的页；
  - 三种状态都正常；
  - 手机宽度下没有空白断层。

### 仍待用户补充

| # | 事项 | 状态 |
|---|---|---|
| L3 | 第 13 条说的「还有其他的」 | 用户决定跳过（2026-12-18），不做 |

---

## 9. 完成标准

- D1、D2、F1–F4、L1、L2、L4 全部执行完，并被另一方验收通过；B5、B6、C1–C3 被 Codex 验收通过。
- 三项命令全部通过，首屏 JS 不超预算。
- 路线图状态由协调者按双方验收报告更新，不再复核。提交和打包都等用户说了再做。

**必须全部做完才算结束：**
- 上面每一项都执行完、并被对方验收通过之前，不得报告「完成」，也不得停下来等指示。
- 只交一部分时，报告必须写成「进行中」，并列出剩下的项。
- 遇到等待点（等对方交付接口或界面），先做其他不受影响的项，做完再回来。
  - 只有当所有能做的都做完、确实只剩等待时，才向用户说明在等什么，等到后继续。
- 验收不通过的项，执行方直接修，修完通知验收方重验。
  - 来回直到通过，不需要用户介入。
  - 双方意见不一致时，找协调者裁决。
- 唯一不在本轮范围内的是 L3（等用户补充例子）。
