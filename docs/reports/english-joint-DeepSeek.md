# Learning OS 英语板块联合开发报告（DeepSeek 前端与交互）

> 撰写人：DeepSeek（前端设计、界面实现、交互体验与功能联动）
> 依据：[english-joint.md](../requests/english-joint.md)、[english-coach/PLAN.md](../requests/english-coach/PLAN.md)、[english-coach/DEEPSEEK.md](../requests/english-coach/DEEPSEEK.md)、[learning-dictionary/PLAN.md](../requests/learning-dictionary/PLAN.md)、[learning-dictionary/DEEPSEEK.md](../requests/learning-dictionary/DEEPSEEK.md)、[english-review-split.md](../requests/english-review-split.md)、[english-joint-api.md](../requests/english-joint-api.md)
> 声明：本报告只记录实际实现、实测结果与客观未验证项，**不签署验收结论**；最终验收由 Codex 独立完成。

---

## 一、总体完成情况

两个项目全部阶段与英语生词/知识闪卡分流已连续完成，界面全部通过 `src/lib/index.ts` 调用 Antigravity 已交付的核心接口，未深层导入 `src/lib/*` 内部实现，未修改核心实现、公共契约或依赖，也未执行任何修改 Git 状态的命令。

- **项目一（英语 Coach）**：完成首页、历史/新对话/继续上次练习、双栏工作区、自然语言对话、真实工作台上下文采集、草稿隔离与恢复、遗留草稿认领、素材选择/粘贴/生成与版本切换、长材料听力工作台、听后自主选择出题、逐题提示/判题/证据定位、跟读评分分析与弱项再练、写译批改/提示/前后对照/采用建议、表达收藏二次确认与输出练习、真实学习记录画像、待恢复任务、偏好设置及 7 类交互消息卡片。
- **项目二（学习词典）**：完成词库列表/搜索/分页/详情、常用义优先与专业义折叠、分词性读音、搭配、双语例句、熟词僻义、易混辨析、派生词、语境匹配释义在词库/查词卡/背词卡/复习卡/列表学习的统一展示，以及词库、词卡、词本、背词/复习页到 Coach 的单词+语境联动。
- **追加分流任务**：`/review?tab=words` 只复习英语生词；知识闪卡使用独立 `FlashcardReviewView`，支持全局（含未归属有效卡）与按课程筛选；保留旧链接；`今天` 分别显示两类待复习任务；侧栏/底栏角标与课程入口分别跳转。

核心数据与接口交付情况以 Antigravity 的 [english-joint-Antigravity.md](english-joint-Antigravity.md) 为准，本报告只记录前端消费、界面实现与真实联调结果。

---

## 二、项目一：英语 Coach 智能化改造

### 2.1 首页、会话恢复与导航

- **首页（`CoachHome.svelte`）**：保留「今天，想怎么练英语？」标题与核心布局；示例起手式按语义直接进入对应练习（`EXAMPLE_MODE`）；展示「继续上次练习」（含模式、相对时间、素材标题、已有草稿标记）；「根据你的真实学习记录 / 接下来可以练这些」来自 `getEnglishCoachEvidenceProfile()`，支持「查看依据」展开真实证据，证据不足时显示「目前练习记录还不多」，不编造能力或推荐。
- **历史/新对话/返回**：工作区顶栏提供「← 主页 / 新对话 / 历史 / 偏好」；历史弹窗支持按模式筛选、打开、删除（带确认）；打开历史会先 flush 当前草稿，失败不静默离开；返回首页或新对话同样先保存草稿。
- **从阅读进入**：`handoff.ts` 统一承载阅读选文/查词卡到 Coach 的上下文；首页 `boot()` 优先消费 handoff，建立 translation 会话、挂载原文/语境材料并自动发出提示词；旧 `?tab=writing|translate|speaking|listening|expressions` 入口仍可恢复/创建对应模式会话。

### 2.2 工作区、自然语言与真实状态

- **一个对话使用多种工具**：不再用关键词把普通提问强行分类；自由输入直接交给 `sendEnglishCoachMessage`；模式 pills 只是显式工具入口，也可自然说「换听力」「回到刚才的翻译」「停」等。
- **真实上下文**：`buildTurnContext()` 每轮发送当前 `taskId`、`materialId`、当前模式、素材正文、草稿全文/选区/光标/版本/最近批改记录、播放位置（段落与句序号）、听力播放状态、跟读当前目标与弱项状态；请求带 `AbortController` 与 `turnSeq`，旧回复不会覆盖新状态；草稿保存失败时拒绝发送并显示错误，避免基于未保存草稿操作。
- **交互恢复**：`streamingText` 展示流式/思考占位；发送失败保留输入（主页）或展示清晰错误；`clarify` 选项可直接点击回发或打开素材弹窗；`pausedTasks` 可点击恢复原任务（保留原 `materialId`，不带入当前素材）；`unassignedDrafts`（旧版归属不明草稿）提供「归到当前素材 / 作为无材料草稿」认领，不静默覆盖。
- **待确认操作**：`pendingActions` 使用确认卡片展示标题与说明，支持「暂不 / 确认」，调用 `confirmEnglishCoachAction`；拒绝时不写入表达库或替换草稿；卡片按钮忙碌态防重复点击。
- **降级与离线**：无模型时显示「未配置 AI」降级条并保留本地朗读、切换工具、表达库、离线词典；断网或模型失败时在对话内明确说明「当前任务与草稿未受影响」并显示降级条，重连重试成功后会清除旧降级提示（本轮走查发现并修复）。写译草稿、跟读、听力播放状态不因失败丢失。

### 2.3 素材与版本

- 素材弹窗包含「从英语读选文 / 粘贴文本 / 让 Coach 生成」三个入口；工作区与首页都可用。
- 生成表单支持主题、体裁（短文/对话/演讲稿/学术段落/访谈/故事/邮件）、语言（英文/中文（用于汉译英等）/中英双语）、难度（`LEVEL_LABELS` 九级）、篇幅（短/中/长）、用途（自动判断/五种工具）。
- 生成完成后放入当前工作区并切到对应模式；当前会话的 `sessionMaterials` 保留旧版本并可「切回这一版」；`draft` 按材料隔离，切换版本不会串稿。
- 粘贴文本不限制长短（交给核心统一切块/截断标记）；从「英语读」选文可加载最近英文文章；工作区顶栏显示素材标题、来源、原文章、选段与版本标签。

### 2.4 五种工作台

- **翻译/写作（`CoachDraftWorkbench.svelte`）**
  - 按 `sessionId + mode + materialId + taskId` 加载与保存草稿，保存带 `content / cursor / selectionEnd / scrollTop / materialId / taskId / level / expectedVersion` 乐观并发；400ms 自动保存、切换前 flush、`flush()` 失败阻止静默离开。
  - 目标水平九级可改并回写任务配置；`readMaterial` 读取当前材料作为参考。
  - 支持只给提示（`hintOnly`，不覆盖草稿、不写评分）与正式批改（`gradeEnglishCoachDraft`→真实 `WritingAttempt`）；正式结果展示得分、问题摘录/建议/解释、前后修改对照（`CoachTextDiff` 词级 diff）、建议表达；「采用这条建议」仅在建议摘录仍在当前草稿中时出现，本地替换、保存并标记录用。
  - 保留原有完整写作/翻译工具（题库、按文章出题、批改历史）折叠入口；`CoachTextDiff` 支持超长文本降级双列显示，纯文本渲染无 HTML。
- **听力（`CoachListeningWorkbench.svelte`）**
  - 以原段落+句子为单元；默认盲听隐藏字幕，按需「显示文字对照」；点击任意句子单独复听，支持「播放整段 / 暂停 / 停止 / 重播当前句 / 播放本段」；`playRange/playBlock/playSentence/replayCurrentSentence/playCommand` 均保留原 `blockIndex + sentenceIndex` 映射。
  - 只有完整播放结束后出现自主选择卡「四级风格 / 六级风格 / 自由问答 / 先不做」，不会自动出题；生成后在内嵌 `CoachQuizPanel` 一次一题作答，可「定位原文」回到对应段落/句子并展开字幕高亮。
  - 保留离线语音包轻引导（设置阅读与语音）及播放状态提示。
- **口语跟读（`CoachShadowWorkbench.svelte`）**
  - 支持示范播放/暂停/停止；点击开始录音，结束后回放；有评分包时调用真实评分并按 `blockIndex + targetText` 回传 `recordEnglishCoachPronunciation`；无评分包时提示安装，不伪造分数。
  - 展示综合分、准确度/流利度/韵律、漏读、弱词、`guidance`、`deltaTotal`/`improvedWords` 与弱项句；可「用弱项句再练」进入局部目标、听示范、恢复整段评分，再评分时保留前后对比。
  - 录音/评分取消或错误会释放 Worker 与麦克风资源；麦克风拒绝、得分同步失败均有中文错误提示。
- **表达库（`ExpressionsPane.svelte`）**
  - 保留列表、添加、四维掌握、删除；新增「让 Coach 带我练」与每条表达「造句」按钮，点击预填左侧对话输入框，带着表达文本进入 Coach 输出练习。
  - 对话中收藏表达走待确认卡片：拒绝不写入，确认后出现在表达库并可继续做输出练习（`expression_practice` 卡片列出表达、释义、例句并支持「试着造句」）。
- **交互式消息卡片（`CoachMessage.svelte` / `CoachQuizPanel.svelte` / `CoachLookupCard.svelte`）**
  - 7 类卡片全部渲染：`quiz`（不泄露答案，提示需主动点击，`coach-walk` 中发现核心会预生成 hint，界面已改为 `hintVisible` 前隐藏并加回归测试）、`quiz_grade`（反馈+原文证据）、`pronunciation`（评分/弱项/再练）、`writing_feedback`（分数/摘要/diff/表达）、`expression_practice`、`profile`（建议+依据折叠+开始模式）、`lookup`（词头/音标/摘要/扩展释义/收入词本）。
  - `CoachQuizPanel` 支持 `one_by_one` 逐题与全量、选择/简答、提示、错误/待订正、再交一次、先看下一题、下一题、解析、原文依据与定位；全部纯文本渲染。

### 2.5 本轮走查中发现并修复的问题

1. 核心预生成 `question.hint` 时面板立即当作「已给提示」显示——改为仅 `hinted/correct/incorrect/revealed` 或本次主动请求后显示并禁用按钮。
2. 离线重连成功后旧的「AI 服务暂时不可用」降级条不消失——每次新发送前清除旧降级状态，再按本次结果设置。
3. 语境匹配 `confidence=low` 的默认回退卡重复核心常用义并显示「匹配度 低」——`LearnerExtension` 对默认/未触发回退不渲染语境卡，保留扩展内容，并加回归测试。

---

## 三、项目二：学习词典精修与展示体验

### 3.1 统一释义展示规则

`src/components/english/dictionary/senses.ts` 作为所有词典界面的唯一展示规则，**不重排数据顺序**：

- 清理 ECDICT 残留的 `\r`/`\n` 转义、全角空格与多余空白；
- 识别并拆分 `[领域] 释义` 为专业义，普通义保留词性分组；
- 列表摘要取前 2 个普通义组、每组最多前 2 个分号义；无普通义时回退专业义并保留标签；
- `blindZhPrompt` 移除括号内含英文的提示与词头/词形 token（如 APP 的「（app）」），防止中文→英文盲背泄露答案；
- `phoneticText` 统一单个斜线、空音标不显示；`exampleMatchesEntry` 校验词形匹配。

### 3.2 各入口

- **词库（`DictionaryBrowser.svelte`）**：列表展示词头、音标、最多两组摘要（标签/词性/释义分离）；搜索+清空、考试标签筛选、分页/跳页；展开按常用义（分组）与专业义（折叠）展示，英文释义折叠并带「词典/AI」来源；按需加载 `lookupLearnerExtension`，展示分词性读音、搭配、双语例句（真题标记）、熟词僻义、易混辨析、派生词、anomaly 提示；保留收藏、发音、加载失败重试（真实拦截 `dict/ranked.txt` 验证）与无匹配空态。
- **阅读查词卡（`WordCard.svelte`）**：统一分组与专业折叠，音标缺失回退扩展读音；语境匹配（仅高/中置信度或有效线索展示）；扩展懒加载；保留收藏/发音/Explain 等原功能；新增「用 Coach 学这个词」按钮，带 `articleId/articleTitle/sentence/word/prompt` 进入 Coach。
- **背词与列表背词（`VocabListStudy.svelte`）**：中文盲背使用 `blindZhPrompt`，显示全部中文释义与专业标签；揭示后按需加载扩展信息；保留四档评分快捷键与「显示释义」流程。
- **背单词/今日复习（`VocabView.svelte` / `ReviewView.svelte`）**
  - 新词卡与复习卡都按统一分组显示完整释义与折叠专业义，支持分词性读音/扩展；复习卡在揭示后按当前收藏语境计算 `matchContextSense` 并展示语境释义（低置信度默认回退隐藏）。
  - 复习卡保留原文挖空、Space 显示、1–4 评分、卡片/列表模式、完成/空态；新增「用 Coach 学这个词」带当前语境进入 Coach。
  - 英语今日复习只渲染 `ReviewView`，不加载知识闪卡/混合页签。
- **词本（`WordsView.svelte`）**：摘要、展开快照（按统一分组、专业折叠）、快照提示「收藏时保存的释义快照，可能与最新词典不同；可在下方「词库」查看最新词条」；保留搜索、标签、背诵状态筛选、已背诵切换、移除撤销、发音、语境原文与原文跳转；新增「用 Coach 学这个词」。
- **单词/表达与 Coach 联动**：`openWordInCoach()` 统一从词库、查词卡、词本、背词/复习卡传递单词与来源句；表达库通过预填提示词进入 Coach，保留表达文本与释义上下文，不丢上下文。

### 3.3 边界与安全

- 无音标不显示空 `/ /`；无例句/无扩展时区块不渲染，扩展加载中显示轻量提示；长词/长释义/多词性/多义/专业词使用 `overflow-wrap: anywhere`、折叠与网格约束；大小写/缩写按核心词条键处理。
- 扩展、搭配、例句、辨析、diff 全部以文本节点渲染，不使用 `{@html}`/`innerHTML`；已有 XSS 文本测试覆盖。
- 真实浏览器 1280×800 与 1024×768 走查词典 `address`、`approach` 详情及 Coach 首页/工作区，无横向溢出。

---

## 四、英语生词与知识闪卡分流

- **`App.svelte`**：`Route` 增加 `review.tab` 与 `review.spaceId`；`parseHash`/`routeToHash` 支持 `/review?tab=words|cards&space=...`；`routeSection` 将 `tab=cards` 归入课程上下文，其余复习归入英语；懒加载增加 `FlashcardReviewView`；桌面侧栏和移动底栏分别显示课程闪卡到期数与英语生词到期数，取消「更多」总到期混合角标；`SpacesView`/`SpaceDetailView` 的复习入口跳 `#/review?tab=cards&space=...`。
- **`VocabView.svelte`**：移除混合页签 props 与知识闪卡队列，今日复习只渲染英语生词。
- **`ReviewView.svelte`**：只加载 `dueWords/listSavedWords`，无知识闪卡逻辑；保留 `#/review` 与 `#/review?tab=words`。
- **`FlashcardReviewView.svelte`（新建）**：独立知识闪卡队列，默认全局包含未归属有效卡，`spaceId` 时按课程过滤并显示范围说明与「查看全部到期闪卡」；支持卡片正面/出处链接（文章+页码）/标签/翻背面/四档评分与间隔预览/Space 与 1–4 键；完成态/空态/加载失败重试；返回路径按课程回课程、全局回上一页或去书架。
- **`TodayView.svelte`**：移除混合 `due` 任务，分别列出「待复习 N 个英语生词 → 去背单词」与「待复习 M 张知识闪卡 → 复习闪卡」。
- **`SpacesView.svelte`**：卡片指标回调 `onGoCards(spaceId?)` 直接跳对应课程闪卡复习。
- **测试**：`VocabView.test.ts`、`FlashcardReviewView.test.ts`、`src/lib/today-first-run.test.ts` 等覆盖分流；真实浏览器 Phase 1 验证全局 6 张演示闪卡、侧栏课程角标 6、英语复习不出现知识闪卡、今天页卡片任务独立。

---

## 五、文件变更清单

### 页面与组件（本角色修改/新增）

| 类别 | 文件 |
|---|---|
| 路由/视图 | `src/App.svelte`、`src/views/EnglishView.svelte`、`src/views/ReviewView.svelte`、`src/views/VocabView.svelte`、`src/views/WordsView.svelte`、`src/views/FlashcardReviewView.svelte`（新）、`src/views/TodayView.svelte`、`src/views/SpacesView.svelte` |
| 词典组件 | `src/components/WordCard.svelte`、`src/components/VocabListStudy.svelte`、`src/components/english/DictionaryBrowser.svelte`、`src/components/english/ExpressionsPane.svelte`、`src/components/english/dictionary/senses.ts`（新）、`senses.test.ts`（新）、`LearnerExtension.svelte`（新）、`LearnerExtension.test.ts`（新） |
| Coach 组件 | `src/components/english/coach/CoachHome.svelte`、`CoachComposer.svelte`、`CoachDraftWorkbench.svelte`、`CoachListeningWorkbench.svelte`、`CoachShadowWorkbench.svelte`、`CoachQuizPanel.svelte`（新）、`CoachQuizHarness.svelte`（测试辅助，新）、`CoachTextDiff.svelte`（新）、`CoachLookupCard.svelte`（新）、`CoachMessage.svelte`（新）、`handoff.ts` |
| 测试 | `src/components/WordCard.enrichment.test.ts`（新）、`src/components/english/coach/CoachDraftWorkbench.test.ts`（新）、`CoachListeningWorkbench.test.ts`、`CoachShadowWorkbench.test.ts`、`CoachQuizPanel.test.ts`（新）、`CoachMessage.test.ts`（新）、`handoff.test.ts`、`src/views/EnglishView.test.ts`、`VocabView.test.ts`、`WordsView.test.ts`、`FlashcardReviewView.test.ts`（新）、`src/components/VocabListStudy.test.ts`、`src/lib/today-first-run.test.ts` |
| 报告证据 | `docs/reports/english-joint-DeepSeek.md`（本文件）、`docs/reports/english-joint-DeepSeek/` 下 29 张成功走查截图、4 份走查 JSON 报告、2 份 AI 请求日志 |

未修改：`src/lib/**` 核心实现（除测试文件 `today-first-run.test.ts`）、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`、锁文件、`vite.config.ts`、`src-tauri/**`、`public/dict/**`。核心接口与扩展数据由 Antigravity 交付，未改动其文件。

---

## 六、真实界面走查与证据

### 6.1 走查环境

- Windows，Chromium（Playwright 1248 `/chrome-win64/chrome.exe`）无头模式、CDP 驱动真实浏览器；两个隔离 Vite 服务：
  - Beta 模式 `127.0.0.1:5299`（`LO_DATA_PORT=5998` / `LO_GATEWAY_PORT=5999`，指向关闭端口，避免连接本机正式版网关/账号；注入独立 provider 指向本地测试端点）。
  - 开发模式 `127.0.0.1:5298`（不种 Beta 演示数据，用于空数据与未配置 AI 场景）。
- AI 走查使用 `127.0.0.1:5278/v1` 的本地 OpenAI 兼容模拟端点（仅用于确定性走查，不进入产品；所有页面请求均经真实 `sendEnglishCoachMessage` 与核心 Harness 链路）。未调用付费/外部账号模型，未上传真实学习数据，未读取或打印任何密钥。
- 会话数据全部落在临时 Chromium profile（`Temp/lo-english-walk/profile-*`），未触碰正式版 `E:\Learning OS` 及其中登录账号；Beta 走查数据为临时 profile 生成的演示/练习数据。

### 6.2 走查结果汇总（全部通过）

| 走查 | 检查项 | 结果 | 报告/截图 |
|---|---:|---|---|
| Phase 1：Coach 首页/闪卡分流/英语复习/词典详情/今天页 | 18/18 | 全部 PASS，0 应用异常 | `walk-report.json`，`01`、`05`–`08` |
| Phase 2：Coach 全流程 | 26/26 | 全部 PASS；9 次模型请求 | `coach-walk-report.json`，`02`–`04b`、`09`–`11` |
| 扩展走查：真实画像、历史/重载草稿、离线恢复、词典失败重试/空态、阅读查词→Coach | 21/21 | 全部 PASS；13 次模型请求 | `extra-walk-report.json`，`12`–`18` |
| 空数据/无 AI 走查 | 10/10 | 全部 PASS | `empty-walk-report.json`，`19`–`22` |

> 注：日志中的 `errors` 仅来自隔离端口 `/gw/health`、`/api/v1/health` 的预期 500 响应（两个隔离端口关闭）以及断网测试的 `net::ERR_INTERNET_DISCONNECTED`；未出现未捕获前端异常。最终成功截图已保留，中间失败过程截图已清理。

### 6.3 真实操作步骤与关键检查

1. **Coach 粘贴→上下文→草稿→切换恢复→表达确认**（`coach-walk.mjs`）
   - 首页点「粘贴一段文本」→ 粘贴两段英文 →「开始练习」进入翻译工作区；1280/1024 无横向溢出。
   - 发「这句话里的 address 是什么意思？」：模型请求实含两段原文与 `"currentMode":"translation"`；回复渲染在对话中。
   - 草稿输入中文译文并选中前 8 字后发「这段译得自然吗？只给提示」：请求实含草稿段落、`"selectedText":"我们必须处理这个"`、版本与评分上下文；草稿未被回复覆盖。
   - 切听力→切回翻译：草稿恢复；折叠截图见 `02`/`02b`。
   - 发「把「take a break」收藏成表达」→ 待确认卡片 →「暂不」→ 表达库无该条；再次收藏 →「确认」→ 通知「已将「take a break」保存到你的个人表达库」→ 表达库出现且四维掌握标签存在（`03`、`04`）。
   - 表达库点「造句」→ 输入框预填含 `take a break` 与「造一个句子」→ 发送 → 出现「表达输出练习」卡片（`04b`）。
2. **听力整段→自主出题→提示→判题→证据**（`coach-walk.mjs`）
   - 听力工作台点「播放整段」，完整结束后出现「四级风格/六级风格/自由问答/先不做」；此前未自动出题。
   - 点「六级风格」：出题请求带原文与 `"examStyle":"cet6"`；一次一题显示；点「给点提示」后只出现线索，解析/答案未泄露；选择正确项提交→「回答正确」+ 解析 + 原文依据；点「定位原文」自动展开字幕并高亮对应段落（`09`、`09b`）。
3. **生成素材与版本**（`coach-walk.mjs`）
   - 「换素材」→「让 Coach 生成」→ 输入主题选择听力→「生成并放入工作区」：新素材进入工作区并切到听力；再开「换素材」可见旧素材与新素材两个版本及「切回这一版」（`10`、`10b`）。
4. **写译批改与偏好**（`coach-walk.mjs`）
   - 写作工作台输入草稿→保存→「提交批改」：显示 11/15、问题摘录/建议、采用建议按钮、表达 chips；展开「修改前后对照」显示红色删除与绿色新增（`11`）。
   - 偏好弹窗切换「参考真实学习记录给出建议」，保存后出现「已更新 Coach 偏好」。
5. **真实记录画像、历史与重载恢复、离线重试**（`extra-walk.mjs`）
   - 首页「根据你的真实学习记录」显示 2 条推荐与「查看依据」中的阅读/生词/表达/写作真实条目（`12`）。
   - 历史列表打开旧会话 → 写作草稿恢复；整页 reload 后从首页继续/历史再次打开，草稿与重载前逐字一致（`13`）。
   - CDP 断网后发送：出现「AI 服务暂时不可用」降级条与对话内说明「无法连接 AI 服务…当前任务与草稿未受影响」，未新增模型请求，草稿仍在（`14`）；恢复网络后再次发送成功，旧降级条清除、输入清空、草稿仍在。
6. **词典加载失败/重试/空态**（`extra-walk.mjs`）
   - 拦截 `dict/ranked.txt` 后打开词库：出现「词库加载失败，请稍后重试。」+「重试」（`15`）；解除拦截点重试后列表恢复。
   - 搜索 `zzzznotaword`：显示「没有匹配的词，试试其他考试或关键词。」（`16`）。
7. **阅读真实查词→Coach 联动**（`extra-walk.mjs`）
   - 打开演示文章 `The Quiet Discipline of Daily Review`，在正文中 CDP 真实鼠标点击单词 `deliberate`：查词卡显示词头/音标/分组释义/英文释义/扩展（分词性读音等）与「用 Coach 学这个词」（`17`）。
   - 点击按钮：跳转 `#/english?from=read`，自动建立翻译工作区（标题 `deliberate · The Quiet Discipline of Daily Review 语境`，原文句为素材），并自动发送提示词；模型请求实含该句、单词与中文提示（`18`）。
8. **空数据与未配置 AI**（`empty-walk.mjs`）
   - 无演示数据的新 profile：首页显示「目前练习记录还不多」且 0 条推荐、证据区说明无记录（`19`）；历史弹窗「还没有历史练习」（`19b`）；英语复习「词本里还没有单词」且无知识闪卡（`20`）；知识闪卡「当前没有到期的知识闪卡」+ 返回书架路径（`21`）。
   - 未配置 AI 时从首页发送自由请求：进入工作区，降级条提示「未配置 AI…」，对话说明本地仍可使用朗读、模式切换、表达库与离线词典，五个模式按钮仍在（`22`）；无崩溃、无横向溢出。
9. **词典详情与分流走查（Phase 1）**
   - `address` 详情含分词性读音（n./v. 英/美）、常见搭配、双语例句、熟词僻义、英文释义；`approach` 详情「方法」在「着手处理」之前；1280/1024 无横向溢出（`07`、`07b`）。
   - `#/review?tab=cards` 为独立知识闪卡页（6 张到期演示卡、剩余计数、返回按钮），侧栏课程到期数 6、无背单词 UI（`05`）；`#/review?tab=words` 为英语单词复习、不出现知识闪卡（`06`）；今天页出现独立「待复习 6 张知识闪卡」任务（`08`）；Coach 首页不含混合复习（`01`、`01b`）。

### 6.4 请求日志与隐私范围核查

- `docs/reports/english-joint-DeepSeek/ai-requests.jsonl`：Coach 主走查 9 次请求。
- `docs/reports/english-joint-DeepSeek/ai-requests-extra.jsonl`：扩展走查 13 次请求。
- 抽查全部请求体：均只包含当前会话/任务/材料/草稿/播放/题目上下文及该轮用户消息；未包含本次请求无关的历史会话、音频 Blob、账号凭据或 Authorization 头；日志中不含 `sk-walkthrough` 或 `apiKey`。
- 页面层不读取或写入外部服务；模拟端点全部走注入 provider 的本地 URL，且 Vite `/gw`、`/api/v1` 指向关闭端口（隔离于正式版 5180/5181）。

### 6.5 截图索引（`docs/reports/english-joint-DeepSeek/`）

- `01-coach-home-1280.png` / `01b-coach-home-1024.png`：Coach 首页与 1024 布局
- `02-coach-workspace-1280.png` / `02b-coach-workspace-1024.png`：翻译工作区与响应式
- `03-coach-pending-action.png`：表达收藏待确认卡片
- `04-coach-expressions.png` / `04b-coach-expression-card.png`：表达库与输出练习卡片
- `05-flashcards-1280.png`：独立知识闪卡复习
- `06-word-review-1280.png`：英语生词复习（无知识闪卡）
- `07-dictionary-address-1280.png` / `07b-dictionary-address-1024.png`：词典详情 1280/1024
- `08-today-due-tasks-1280.png`：今天页分流任务
- `09-listening-quiz.png` / `09b-quiz-feedback.png`：听力工作台六级题与判题证据
- `10-generated-material.png` / `10b-material-versions.png`：生成素材与素材版本
- `11-writing-grade.png`：写译批改、建议与前后对照
- `12-coach-home-advice.png`：真实资料画像与证据抽屉
- `13-draft-recovered-after-reload.png`：整页重载后的草稿恢复
- `14-coach-offline-error.png`：断网降级与草稿保留
- `15-dictionary-load-error.png` / `16-dictionary-empty.png`：词库失败重试与无结果空态
- `17-reading-wordcard.png` / `18-wordcard-to-coach.png`：阅读查词卡与 Coach 交接
- `19-empty-coach-home.png` / `19b-empty-history.png`：空画像与空历史
- `20-empty-word-review.png` / `21-empty-flashcards.png`：两类复习空态
- `22-no-ai-degraded.png`：未配置 AI 降级工作区

---

## 七、命令执行结果

| 命令 | 结果 |
|---|---|
| `npm run check` | **通过**：`svelte-check found 0 errors and 0 warnings` |
| `npm test` | **通过**：`Test Files 158 passed (158)`、`Tests 1186 passed (1186)`，耗时 25.79s；含本角色新增/更新的词典、Coach 工作台、消息卡、分流与联动测试。测试 stderr 存在既有本地 `127.0.0.1:3000` 连接拒绝噪音，不导致失败（158/158 通过）。 |
| `npm run build` | **通过**：`✓ built in 7.52s`。仅有既有警告：pronunciada `module` externalized、`store.ts` 动态/静态同时导入、部分 chunk >400 kB。核对 `dist/tts` 无 `.onnx` 模型文件（仅有 `*.onnx.json` 配置）。 |

---

## 八、已知限制、未验证项与说明

1. **真实外部模型/账号未在本次浏览器走查中调用**：为遵守“仅使用已授权配置、严禁批量付费调用”与隔离正式版账号，本次界面走查使用本地确定性 OpenAI 兼容端点验证完整前后端链路与上下文；真实 DeepSeek/WorkBuddy/Trae/CodeArts 的模型输出质量与网络波动下表现，以 Antigravity 核心报告及后续 Codex 使用真实配置的走查为准。
2. **真实麦克风录音与真实发音评分包未在无头浏览器内完成端到端录制**：`CoachShadowWorkbench` 的录音/回放/评分/弱项再练/二次评分由组件测试以可控 `PronunciationResult` 与 Worker mock 覆盖；真实麦克风权限、真实发音包下载与真实评分精度属于 J03 的设备/模型项，未在本次浏览器脚本中实测；产品在缺包/无分数时不伪造评分。
3. **J01–J05 的完整跨页脚本化链路**：本次真实浏览器走查逐项覆盖了阅读选词→Coach、表达收藏拒绝/确认与输出练习、听力整段→选六级→提示→判题→证据定位、写译批改/草稿隔离/恢复、词典详情/失败/空态/离线/无 AI；其中「长文末两段指定范围→重播指定句」「中文材料汉译英→中途查搭配→改练六级写作→恢复原译稿」「真实断网状态下带缓存扩展离线查词」未以单独长链路脚本一次性串跑（范围播放、材料生成、缓存/扩展与核心工具已有各自组件/核心测试覆盖）。
4. **移动端窄屏未逐项走查**：产品为桌面优先；本次覆盖 1280×800 与 1024×768 的真实浏览器无横向溢出检查；更窄手机宽度沿用既有响应式样式，未作为本轮验收主路径。
5. **构建警告**：`npm run build` 的既有警告（pronunciada wasm externalized、store 动态/静态导入、chunk >400 kB）未在本轮新增依赖或调整构建配置；不影响构建成功。
6. **未执行 Git 提交/暂存/重置**，未改动依赖与骨架配置；工作区中其他角色新增/修改文件按原样保留。
7. 本报告不包含验收签署；请 Codex 依据任务书和真实验收环境复查后，在 `docs/reports/english-joint-acceptance-Codex.md` 给出结论。

---

## 九、接口与协作请求

- 本次开发所需 Coach/词典/通知接口均已由 Antigravity 提供并在 `src/lib/index.ts` 导出，无新增接口阻塞；`docs/requests/english-joint-api.md` 已核对。
- 未发现需要向协调者提交的新契约变更请求；未修改 `src/lib/contract.test.ts`。
