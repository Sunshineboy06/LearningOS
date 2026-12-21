# 跨板块导航专项 · 独立验收报告（DeepSeek 第二窗口）

- 验收日期：2026-12-20 晚–2026-12-21 凌晨（初验）；2026-12-21 01:30–01:40（退回修复复验）
- 基线：`c559111` + 当前未提交工作树（已读取 `docs/reports/navigation-Antigravity.md` 与 `docs/reports/navigation-DeepSeek.md`，含其第六节退回修复记录）
- 验收方式：隔离 Vite 开发服务（`127.0.0.1:5299`，`--mode development`，`LO_DATA_PORT=5996`、`LO_GATEWAY_PORT=5997` 指向关闭端口）＋全新临时 profile 的无头 Chromium 156（CDP 9335），用 CDP 脚本在页面内通过应用核心接口准备全新 IndexedDB 合成数据。
- 本次未修改任何产品代码、测试阈值、依赖或 Git 状态；仅在 `docs/reports/` 维护本报告与证据目录 `docs/reports/navigation-acceptance-DeepSeek2/`。

## 结论

**通过（复验后）。**

初验时存在两项阻断并退回 DeepSeek；修复完成后已独立复验关闭：

1. **N06 检索滚动恢复竞态已修复**：单套件复测 13/13 通过；单页「滚动 900 → 打开资料 → 返回检索 → 连续 8 轮浏览器前进/后退 → 刷新」共 10/10 状态检查通过，每轮及刷新后 `scrollY=900`、历史项 `scrollY=900`、查询/筛选/27 条结果与焦点正确；另用 8 个全新浏览器上下文各跑一次「首次返回 + 前进/后退返回」，8/8 通过。全量回归 N01–N13 与旧通知共 **173/173** 项通过。
2. **日期敏感测试已修复**：`SpaceDetailView.test.ts` 的测试任务日期改为动态取运行当天本地日期；`npm test` 现为 **163 个测试文件、1225 项测试全部通过**，退出码 0。
3. **三项命令均通过**：`npm run check` 退出码 0（0 errors / 0 warnings）；`npm test` 退出码 0；`npm run build` 退出码 0。

除 N06 与测试夹具外，N01–N05、N07–N13、旧通知回退、删除/不存在目标提示、冲刺模式、课程↔备考互跳、搜索查询/筛选状态、闪卡未到期指定查看、伴读面板激活指定会话均在浏览器中通过。初验失败证据保留在本目录供追溯，复验通过证据见 [results.json](navigation-acceptance-DeepSeek2/results.json)、[N06-reacceptance.json](navigation-acceptance-DeepSeek2/N06-reacceptance.json)、[N06-reacceptance.png](navigation-acceptance-DeepSeek2/N06-reacceptance.png)、[N06-reacceptance-fresh-contexts.json](navigation-acceptance-DeepSeek2/N06-reacceptance-fresh-contexts.json)。

## 隔离环境与合成数据

- 浏览器：`%LOCALAPPDATA%\ms-playwright\chromium-1248\chrome-win64\chrome.exe`，无头模式，临时用户目录 `%TEMP%\lo-nav-accept-deepseek2\profile`，不读取本机已安装版或真实个人数据。
- AI：仅在 `localStorage` 注入指向关闭端口 `127.0.0.1:59997` 的假配置，不发起任何真实模型请求；未联网，未访问 Google Fonts/CDN/统计分析。
- 合成数据（每个场景新建 IndexedDB 后通过 `src/lib/index.ts` 与 `src/lib/db.ts` 准备）：
  - 2 门课程（导航验收课程 Alpha / 导航第二课程 Beta）、28 份 Alpha 课程资料与 1 份 Beta 对照资料，其中 26 份「导航检索资料」用于滚动/筛选；
  - 1 节已整理课堂（含笔记与 1 份关联课件）、2 个知识点、1 场整门课考试；
  - 3 道题库题（其中 2 道产生错题，1 道错题软删除）、3 张闪卡（课程到期卡、课程未到期卡、未归属到期卡）、1 张课程闪卡、1 张软删除闪卡；
  - 2 个收藏生词（`diligent` 到期、`approach` 未到期），含原文语境；
  - 文章/课堂/考试/仅课程四类聊天会话（每类均有一个较新的 decoy 会话，用于验证是否真的按指定 session 激活）、1 条仅课程旧会话；
  - 时间线历史事件（创建闪卡、闪卡复习、未到期卡复习、无 entityId 旧事件、`word_reviewed`、旧 `#/chat/<id>` 事件）；
  - 旧通知（缺 `actionRoute` 的生词/闪卡 `review_due`、`actionRoute: '#/review'` 旧通知、旧派生 `dedupeKey` 通知）；
  - 1 条本周学习任务。
- 初验期间本机时间跨过午夜进入 2026-12-21，日期敏感测试因此暴露；修复后已验证不再依赖固定日期。

## N01–N13 浏览器复测表

复测断言的不仅是 URL，还包括实际页签、当前卡片/单词/题目/知识点、聊天面板与会话消息、搜索查询/筛选/结果/滚动位置、历史栈增量与下一次返回行为。逐项明细保存在 [results.json](navigation-acceptance-DeepSeek2/results.json)（最终全量回归 173/173 通过）。

| 编号 | 操作路径（含按钮/浏览器后退前进/刷新/直链） | 实际 URL 与界面状态 | 预期 | 结果 |
|---|---|---|---|---|
| **N01** | 课程列表 → Alpha「到期闪卡」→ 出自：原理讲义 → 阅读器「返回复习」→ 闪卡「返回」；另测浏览器后退/前进、刷新后返回、直链、单课程来源路径 | 进入 `#/review?tab=cards&space=<A>`，当前卡「导航闪卡：原理讲义核心问题」，来源「原理讲义 · 第 1 页」；打开 `#/read/<A1>` 后点返回复习（history.length 5→5）回到原卡；再点返回回 `#/spaces`（history 不变），浏览器后退不回讲义；刷新后返回仍回 `#/spaces`；直链返回 `#/spaces/<A>?tab=knowledge` 且选中「知识与练习」；单课程来源路径同样回该页签 | 不在讲义与闪卡间打转；课程列表入口回课程列表，单课程/直链回有效课程页签；不新增返回历史项 | **PASS**（14/14） |
| **N02** | 课程 → 资料 → 本周任务（学习规划）→ 返回课程；课程 → 知识与练习·错题本 → 学习规划 → 返回课程；另测浏览器后退/前进、规划页刷新、直接打开 `?tab=plan` | 从资料进入 `?tab=plan` 后点「返回课程」回 `?tab=materials` 且「资料」高亮；从错题本进入后回 `?tab=wrongs` 且「错题本」选中、目标错题可见；浏览器后退/前进仍为资料页签；规划页刷新后返回仍回错题本；直链 `?tab=plan` 返回回 `?tab=lessons` 且「课堂」高亮 | 恢复进入规划前的页签/子页；直链回有效父级 | **PASS**（7/7） |
| **N03** | 英语 → `#/words` → 子导航「背单词」→ 点「今日复习」→ 显示释义 → 出自：原理讲义 → 返回复习；另测已挂载改地址、内部页签切换、今天「去背单词」、书架「开始复习」、直链/刷新 | 普通背单词入口 `#/review` 默认「学新词」；点今日复习后 `#/review?tab=words`、选中「今日复习」、当前词 `diligent`、无「你主要用英语做什么？」弹窗，history 不变；来源文章返回后仍为 `?tab=words` 且当前词 `diligent`；浏览器前进/后退恢复；不卸载改地址 `?tab=learn`/`?tab=words` 能切换；内部切词书/学新词/今日复习同步 `?tab=books`/`?tab=learn`/`?tab=words` 且不新增历史；今天「去背单词」与书架「开始复习」均到 `#/review?tab=words`；直链与刷新保持 | 手动选今日复习同步地址；出处返回恢复今日复习和当前词；今天/书架到期入口进今日复习；普通入口仍默认学新词 | **PASS**（17/17） |
| **N04** | 课程 → 知识与练习 → 继续备考 → 考试详情「返回课程」/「全部考试」；错题本来源再测；刷新与直链 | `#/exam/<E>` 同时有「全部考试」「返回课程」；返回课程回 `#/spaces/<A>?tab=knowledge`（history 5→5）且原页签高亮；浏览器前进回考试仍有返回课程、后退回原页签；从错题本来源回 `?tab=wrongs` 且错题本选中；刷新后仍有返回课程并回错题本；直接打开考试仅有「全部考试」无「返回课程」 | 保留全部考试；课程来源提供返回课程回原页签/子页，直链不伪造来源 | **PASS**（10/10） |
| **N05** | 考试详情范围「导航基础课堂」→ 课堂「返回考试」/课程名；刷新与直链；冲刺模式课程 → 课堂 → 后退/点课程名/刷新 | `#/lessons/<L1>` 出现「返回考试」，点返回回 `#/exam/<E>`（history 3→3）；浏览器前进回课堂仍可返回考试；刷新后返回考试仍有效；课程名父级导航回 `#/spaces/<A>?tab=lessons`；直链课堂不显示返回考试但课程名可用；`#/spaces/<A>?tab=lessons&mode=sprint` 进课堂为 `#/lessons/<L1>?mode=sprint`，浏览器后退/点课程名/刷新后点课程名均保留 `mode=sprint` | 备考范围课堂可返回原考试；课程名为父级导航；冲刺模式不丢失 | **PASS**（13/13） |
| **N06** | 全局检索输入「导航检索」→ 选「精确关键词」+ 课程 Alpha + 类型「阅读资料」→ 滚动到 900 → 打开资料 15 → 阅读器「返回检索」→ 连续 8 轮浏览器前进/后退 → 刷新；另测直链与带参数直链 | 查询/筛选/结果经 `replaceState` 同步 `#/search?q=导航检索&mode=keyword&space=<A>&types=article`，输入/筛选不新增历史；直链 `#/search` 空白；直链带参数恢复查询筛选；阅读器返回后查询、筛选、27 条结果与滚动 900→900 恢复，返回不新增历史；**连续 8 轮前进/后退每轮 `scrollY=900`、历史项 `scrollY=900`、27 条结果和查询筛选保持，刷新后 `scrollY=900`**；8 个全新浏览器上下文各测首次返回＋前进/后退 8/8 通过 | 返回与浏览器前进/后退都恢复查询、筛选、结果和滚动位置 | **PASS**（13/13） |
| **N07** | 全局检索「Orbitonly」/「Courseonly」点结果；直链课程未到期卡、已删除卡、不存在卡 | 未归属命中 → `#/review?tab=cards&card=<free>` 打开指定卡、不落学新词；课程命中 → `#/review?tab=cards&space=<A>&card=<course>` 打开指定卡而非课堂，不再出现 `tab=flashcards`；返回检索恢复查询；已删除/不存在显示「这张闪卡已删除或不存在」及可用返回入口；指定未到期卡 `#/review?tab=cards&card=<future>&space=<A>` 直接展示并刷新保持，返回回课程知识与练习 | 打开指定卡片；未到期可查；删除/缺失有明确提示 | **PASS**（13/13） |
| **N08** | 足迹 › 时间线逐条点击历史事件；浏览器前进/后退、刷新、返回时间线、直接打开 | `flashcard_reviewed` 未到期卡事件 → `#/review?tab=cards&space=<A>&card=<future>`，显示「指定查看」与原卡，文案「查看原卡」，返回/刷新回时间线；有 `entityId` 且带旧 `meta.route` 的创建事件仍按 `entityId` 打开指定卡；无 `entityId` 旧事件回退 `#/review?tab=cards&space=<A>` 且文案「查看课程闪卡」；`word_reviewed`（含旧 `meta.route=/review`）→ `#/review?tab=words` 今日复习与 `diligent`；旧 `#/chat/<id>` 事件映射到课程旧对话消息 | 回看原卡/未到期也可查看；旧事件有合理回退；不落学新词 | **PASS**（11/11） |
| **N09** | Ctrl+K 打开命令面板，分别输入「闪卡」「生词」「学新词」并执行；浏览器后退/前进 | 面板打开并聚焦输入框；无「统一复习队列」旧描述；三条命令分别为「知识闪卡」`#/review?tab=cards`、「英语生词 · 今日复习」`#/review?tab=words`、「背单词 · 学新词」`#/review`；点击后分别到闪卡页、今日复习（当前词 `diligent`）、默认学新词；后退/前进恢复 | 拆分三条命令，不再统一队列描述，不落错页 | **PASS**（10/10） |
| **N10** | 全局检索「Wrongunique」点错题；检索「Questionunique」点题目；直接打开及旧地址 `?tab=exams&wrong=`；刷新与缺失/删除目标 | 错题结果 → `#/spaces/<A>?tab=wrongs&wrong=<w1>`，选中「知识与练习」「错题本」，目标 `[data-wrong-id]` 带 `is-located` 且在视口内，另一错题不高亮；后退回检索并恢复查询、前进再定位；刷新保持；旧地址 `?tab=exams&wrong=` 按错题本定位（地址栏保留旧参数）；题目结果与直链 → `?tab=exams&question=<q2>`，题库选中并定位；不存在/已删除错题显示「找不到这道错题」，不存在题目显示「找不到这道题目」，不落课堂 | 自动切错题本/题库并定位对应实体；旧地址兼容；缺失有提示 | **PASS**（12/12） |
| **N11** | 全局检索四类「伴读对话」结果（文章/课堂/考试/仅课程）；另测直链、刷新、浏览器前进/后退与缺失会话 | 文章 → `#/read/<A1>?tab=chat&session=<s>`，展开边读边问并显示目标消息、不显示 decoy；课堂 → `#/lessons/<L1>?chat=<s>`，展开「AI 伴学」并激活目标会话；考试 → `#/exam/<E>?chat=<s>`，展开「备考问答」并激活目标会话；三者直链/刷新/前进后退均保持；仅课程 → `#/spaces/<A>?tab=chat&session=<s>` 显示「关于本课程的旧对话」与原消息（CONTRACT §5 允许的回退展示，未展开伴读面板），不落课堂列表；四类缺失会话均显示「找不到这个对话，它可能已被删除或不存在。」并提供恢复入口或返回课堂 | 打开对应页面并激活指定会话；仅课程旧会话明确展示或提示；缺失不静默跳转 | **PASS**（21/21，见范围说明） |
| **N12** | 检索「Namedconcept」点知识点；检索「approach」点生词；直链/后退前进/刷新；缺失与已删除知识点、缺失生词 | 知识点 → `#/spaces/<A>?tab=knowledge&kp=<kp1>`，选中「知识与练习」，目标 `[data-kp-id]` 带 `is-highlight`、详情展开并在视口内，其他知识点不高亮；后退/前进/刷新/直链保持；不存在与软删除知识点显示「找不到这个知识点」并停留知识与练习；生词 → `#/words?q=approach`，搜索框预填 `approach`、列表仅 1 条并高亮展开，后退/前进/刷新/直链保持；缺失显示「词本里没有找到…」，「清空搜索」后回 `#/words` 且 2 词恢复 | 定位/高亮/过滤/展开目标；缺失有明确提示 | **PASS**（14/14） |
| **N13** | 课程列表 → 到期闪卡 → 复习一张 → 返回；后退/前进、旧 `?tab=flashcards`、直链 `#/review?tab=cards` 与 `#/review` 刷新 | 进入 `#/review?tab=cards&space=<A>` 带课程上下文；后退回 `#/spaces`、前进回闪卡；复习一张后队列推进到下一张，返回回 `#/spaces` 且 history 4→4，再后退不重进讲义/闪卡；旧 `/spaces/<A>?tab=flashcards` 渲染课程闪卡页（地址栏保留旧参数）；`#/review?tab=cards` 与刷新保持；未知课程不崩溃；直链 `#/review` 默认学新词 | 页签/地址同步；旧地址兼容；复习后返回来源不重复跳转 | **PASS**（11/11） |
| **旧通知兼容** | 通知中心点击缺少 `actionRoute` 的旧生词/闪卡 `review_due`、旧 `actionRoute=#/review` 通知；浏览器后退/前进、刷新 | 缺 `actionRoute` 闪卡旧提醒 → `#/review?tab=cards` 并显示闪卡；缺 `actionRoute` 生词旧提醒 → `#/review?tab=words` 今日复习/`diligent`，刷新与后退/前进正常；旧 `#/review` 生词提醒回退 `#/review?tab=words`，不到裸学新词 | 旧通知不进裸 `/review` 学新词 | **PASS**（7/7） |

### 补充检查汇总

- **目标已删除/不存在有明确中文提示且不静默落无关页面**：闪卡删除/缺失、错题删除/缺失、题目缺失、知识点缺失/软删除、词本生词缺失、四类聊天会话缺失全部实测显示明确中文提示，并停留在对应有效页面或提供恢复/返回入口。PASS。
- **冲刺模式**：课程 `?tab=lessons&mode=sprint` → 课堂 `?mode=sprint`，浏览器后退、点课程名、刷新后点课程名均保留 `mode=sprint`。PASS。
- **课程↔备考互跳**：课程→继续备考→返回课程回原页签/错题本子页；备考→范围课堂→返回考试回原考试；直链不伪造来源。PASS。
- **搜索状态与滚动恢复**：初验的间歇性失败已由 DeepSeek 修复并复验关闭（N06，见下）。
- **闪卡指定卡片未到期可查看**：通过（N07/N08）。
- **伴读面板激活指定会话**：文章、课堂、考试三类面板展开并激活指定 session，不加载较新的 decoy 会话；仅课程旧会话按契约显示原消息。PASS。

## 初验失败项与复验关闭记录

### 关闭项 1 · N06 浏览器前进/后退后检索滚动位置间歇性丢失

- **涉及文件**：`src/views/SearchView.svelte`；回归测试 `src/views/SearchView.test.ts`（由开发补充到 4 项）。
- **初验现象**：从资料返回检索后，浏览器前进再后退回检索时，偶发（8 次重复 6 次失败）`window.scrollY` 从 900 变 0，`document.activeElement=global-search-input`，历史项 `scrollY` 被写回 0。原因与挂载时自动聚焦搜索框和滚动恢复竞态有关。
- **开发修复**：存在 `pendingScrollRestore` 时延迟聚焦，恢复完成后再 `focus({ preventScroll: true })`；恢复完成前禁用滚动监听保存，恢复并等待一帧后再记录并开启保存；空结果/失败路径释放等待状态。
- **独立复验结果**：
  - N06 完整套件：**13/13 通过**；
  - 单页连续 8 轮浏览器前进/后退 + 刷新：10/10 状态检查通过，每轮及刷新后 `scrollY=900`、历史项 `scrollY=900`、查询/筛选/27 条结果保持（[N06-reacceptance.json](navigation-acceptance-DeepSeek2/N06-reacceptance.json)、[N06-reacceptance.png](navigation-acceptance-DeepSeek2/N06-reacceptance.png)）；
  - 8 个全新浏览器上下文各跑首次返回 + 前进/后退：**8/8 通过**（[N06-reacceptance-fresh-contexts.json](navigation-acceptance-DeepSeek2/N06-reacceptance-fresh-contexts.json)）；
  - 全量回归 173/173 通过。
- **状态**：**已关闭**。初验失败证据（`N06-forward-back-fail.png`、`N06-forward-back-fail-state.json`、`n06-flaky-runs.json`）保留作历史记录。

### 关闭项 2 · `npm test` 日期敏感用例失败

- **初验现象**：`src/views/SpaceDetailView.test.ts:126` 把「本周复盘」任务的 `dueDate` 硬编码为 `'2026-12-18'`；跨到 2026-12-21 后不在当前周内，状态条不显示任务标题，断言失败（1 failed / 1223 passed）。
- **开发修复**：测试任务 `dueDate` 改为动态取运行当天本地日期，不再依赖固定周内日期。
- **独立复验结果**：`npm test` 退出码 **0**，163 个测试文件、1225 项测试全部通过（约 22.70s）；`SpaceDetailView.test.ts` 通过。
- **状态**：**已关闭**。

## 其他观察（未计为失败项）

1. **旧派生 `dedupeKey` 通知会被自动软关闭**：构造 `dedupeKey: 'review_due_words:2026-12-19'` 且缺 `actionRoute` 的旧通知，在打开通知中心时 `refreshNotifications()` 会把它标记为 `dismissed: true, read: true`，列表中不可点击；无 actionRoute 的自定义/残留旧通知可正常点击并按回退跳转，旧 `#/review` 也可回退。若产品要求旧派生记录本身必须可点击，则需调整刷新清理策略（通知/检索入口侧归 Antigravity，或与 DeepSeek 协同）。
2. **仅课程旧对话**采用 CONTRACT §5 允许的「展示原会话消息」回退（`#/spaces/<A>?tab=chat&session=<s>`），未展开伴读面板；文章/课堂/考试三类均展开面板并激活指定会话。若按 ACCEPTANCE 第 10 条字面要求仅课程也必须展开面板，则此项需追加实现。
3. **旧地址显示保留**：`#/spaces/<A>?tab=exams&wrong=<id>` 与 `#/spaces/<A>?tab=flashcards` 目标页行为正确，但地址栏仍保留旧参数（未改写为 `tab=wrongs` / `#/review?tab=cards&space=...`）。不影响行为，供后续决定是否 canonicalize。

## 三项工程命令实际结果（复验，2026-12-21 01:38）

| 命令 | 退出码 | 实际结果摘要 |
|---|---|---|
| `npm run check` | **0** | `svelte-check found 0 errors and 0 warnings`。 |
| `npm test` | **0** | `163` 个测试文件全部通过，`1225` 项测试全部通过，约 `22.70s`。 |
| `npm run build` | **0** | `597 modules transformed`，`built in 7.94s`。既有提示：`index-Cac1UyXd.js` 447.32 kB（gzip 153.72 kB）、`pdf-B9xD6m9y.js` 414.89 kB（gzip 123.13 kB）超过 400 kB 分块提醒；另有动态导入不可静态分析的既有提示。无构建错误。 |

## 范围限制

- 仅在隔离 Vite 开发服务与无头 Chromium 156 中复测，未在已安装 Tauri 桌面壳、Edge 或真实用户数据上复测；未测窄屏/移动端/平板断点与视觉动画细节。
- AI 使用指向关闭端口的假配置，未测真实模型回复、账号网关或网络异常；聊天会话仅验证已有合成消息的激活、展开与缺失提示。
- 浏览器复测脚本与临时 profile 均在仓库外临时目录，未纳入版本库；报告与证据目录仅含本次验收产物。
- 初验发生在 2026-12-20 晚至 2026-12-21 凌晨，日期敏感测试失败属于当时的测试夹具问题，已随复验关闭；当前工作树最终状态三项命令与全量浏览器回归均通过。
