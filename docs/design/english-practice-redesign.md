# 英语「练」模块改造设计（Agent 式练习工作台）

版本：2026-12-19 设计稿（待确认后实施）
依据：`docs/reports/english-practice-research.md` 调研结论、三张交互示意图（`docs/design/mockups/practice-A-agent.html`、`practice-B-cards.html`、`practice-C-polish.html`）以及当前 `src/lib` / `src/components/english` 现有实现。
推荐方案：**方案 A（Agent 式问答工作台）**；口语主入口采用**音乐播放器式歌词滚动 + 逐句跟读评分 + 可翻阅全文**；表达库改为右侧玻璃抽屉。

> **2026-12-19 方向调整（优先于本文的固定模式/目标矩阵）**：用户指出不应把练习做成一堆固定模式、级别与评分表；应利用大模型的理解能力，用**一个通用对话框**统一承载——用户在输入框里用自然语言说考试目标、话题、难度、练什么、怎么反馈，模型动态决定输出哪种练习卡（写作/批改、翻译、精听、逐句跟读、表达）并可在对话中随时改方向。应用只提供稳定基元：读过的文章/收藏词上下文、本机朗读/录音转写、词库与表达证据、历史会话；`gradeWriting`/题库等接口的 `goal` 作为可选参数即可，不再要求用户预先选考试轨道或固定模式。对应演示：`docs/design/mockups/english-practice-one-chat-demo.html`。

---

## 1. 目标与非目标

### 目标

1. 把「练」从五个互相独立的表单子页，改成一个连续的练习工作台：教练出题 → 我提交/跟读 → 即时反馈 → 重试/追问 → 留下证据。
2. 五个功能都有清楚入口：写作批改、汉译英、精听、口语（逐句跟读评分）、表达库；每种模式保留历史会话，可以重开。
3. 复用 Learning OS 已有底层能力，不重造数据：
   - `gradeWriting` / `WritingAttempt` / `EnglishErrorProfile` / `articlePracticePrompt` / `nextPracticePrompt` / `generatePracticePrompt`；
   - `LISTENING_STAGES` / `ListeningProgress` / `readAloud` / `toggleHardSentence`；
   - `transcribeAudioBlob`（本机 Whisper，`language: 'en'`）；
   - `Expression` / `saveExpression` / `recordSkillEvidence` / `getWordSkills`；
   - 既有会话流模式（`ReaderChatPanel`、`CompanionPanel`）的流式输出、停止、重试、撤回交互经验。
4. 本地优先：未配置 AI 时，精听、逐句跟读、表达库仍可离线工作；写作/汉译英保持原有的题库与降级逻辑。
5. 跟读界面采用音乐播放器歌词滚动：当前句放大居中并跟读高亮，可手动上下翻阅文章、点任意句跳转、展开全文列表、播放时自动回到当前句。
6. **学习目标不局限于四六级**：产品愿景短期覆盖四六级、考研、雅思、托福等考试，长期服务终生学习；训练台用统一的「学习目标轨道」承接考试备考（四六级 / 考研 / 雅思 / 托福）与长期学习（通用英语 / 学术英语 / 职场英语 / 兴趣英语），评分维度、建议词数、提示词与素材难度随目标切换。

### 非目标（本轮不做）

- 不做音素级强制对齐评分（不虚称「发音准确率」；v1 只做本地转写后的词级对齐与近似评分）。
- 不上传录音音频；AI 追问只发送文本（题目、提交/转写文本与差异）。
- 不改动词汇 FSRS 调度、阅读器、今天页等其它模块；读取已有文章/词库/表达库即可。
- 不引入新依赖；录音、TTS、转写继续使用已有本机能力。

---

## 2. 信息架构与页面布局

### 2.1 路由与入口

- 继续使用现有路由：
  - `/english?tab=writing` → 写作批改
  - `/english?tab=translate` → 汉译英
  - `/english?tab=listening` → 精听
  - `/english?tab=speaking` → 口语跟读
  - `/english?tab=expressions` → 打练习工作台并打开「表达库」右侧抽屉（不再单独整页，保留旧链接兼容）
  - `/english`（无 tab）默认进入最近使用的模式；首次进入默认写作批改。
- 顶部「读 / 词 / 练」英语空间导航保留，但按既有悬浮窗规范改为液态玻璃悬浮胶囊；进入「练」时可收成「练」球贴左侧功能栏（详见 §7）。
- 旧 URL 参数、CommandPalette 的 `#/english` 入口不变。

### 2.2 桌面布局（宽屏 ≥ 1100px）

```
┌─────────────────────── English 空间（侧栏右侧）────────────────────────────┐
│  [读/词/练 悬浮胶囊或「练」球]                                              │
│                                                                            │
│  英语训练 · 练                       [写作批改][汉译英][精听][口语]  [表达库] │
│  ┌──────────────────────────────────────────────┐  ┌────────────────────┐  │
│  │ 上下文条：来源文章 · 级别 · 收藏词 · 历史会话  │  │ 侧栏（可收起）      │  │
│  │                                              │  │  · 本次统计         │  │
│  │  会话流（可滚动）                             │  │  · 错误画像/进度    │  │
│  │   ├─ 教练 · 题目卡                            │  │  · 逐句评分         │  │
│  │   ├─ 我的提交卡                               │  │  · 推荐下一步       │  │
│  │   ├─ 教练 · 批改/评分卡                       │  │                    │  │
│  │   ├─ 播放器卡（精听/跟读）                     │  │                    │  │
│  │   └─ 追问/答复消息                            │  │                    │  │
│  │  ┌────────────────────────────────────────┐  │  │                    │  │
│  │  │ 底部固定玻璃输入框：文字 + 语音 + 主操作 │  │  │                    │  │
│  │  └────────────────────────────────────────┘  │  │                    │  │
│  └──────────────────────────────────────────────┘  └────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

- 右侧「表达库」抽屉从右滑出（宽约 320–360px，玻璃面板），覆盖侧栏区域，不改变会话滚动位置；关闭后继续当前会话。
- 窄屏（< 1100px）：隐藏右侧栏，可通过头部按钮打开「统计/历史」抽屉；表达库仍从右侧/底部展开为全高面板。
- 手机（< 720px）：单列，歌词窗口高度自适应（约 200px），底部输入框固定在安全区上方。

### 2.3 学习目标轨道（考试备考 + 长期学习）

- 顶部提供「学习目标」选择器（可在训练台随时切换），分两组：
  - **考试备考（短期）**：四六级（四级 / 六级）、考研英语、雅思 IELTS、托福 TOEFL；
  - **长期学习**：通用英语（日常交流）、学术英语（阅读与写作）、职场英语（表达与邮件）、兴趣英语（影视 / 播客 / 原版书）。
- 每个目标对应一份 `EnglishGoalProfile`（配置数据，不硬编码在界面里）：

| 目标 | 能力/考试类型 | 评分展示与维度示例 | 建议词数 / 练习侧重 |
|---|---|---|---|
| 四六级 | CET-4 / CET-6 | 15 分制；语法 / 用词 / 结构 / 拼写 | 120–180 / 150–200 词；现有 `gradeWriting` 口径 |
| 考研英语 | 考研 | 20 分制（或 100 分换算）；内容 / 语言 / 结构 | 160–200 词；书面表达与翻译 |
| 雅思 IELTS | IELTS | Band 0–9；任务回应 / 连贯衔接 / 词汇资源 / 语法多样 | 150–200 词；学术/培训类写作、口语 Part |
| 托福 TOEFL | TOEFL iBT | 0–30；任务回应 / 组织连贯 / 语言运用 | 150–200 词；综合写作与学术讨论 |
| 通用英语 | 终生学习 | 100 分制或 CEFR 参考；清晰度 / 自然度 / 准确度 | 不限词数；日常交流、阅读、跟读 |
| 学术英语 | 终生学习 | 100 分制；论证 / 结构 / 学术用语 / 引用规范 | 150–220 词；论文阅读、摘要、学术写作 |
| 职场英语 | 终生学习 | 100 分制；明确度 / 礼貌度 / 专业性 | 80–150 词；邮件、汇报、会议表达 |
| 兴趣英语 | 终生学习 | 100 分制；表达 / 语感 / 流畅度 | 自由表达；影视、播客、原版书、跟读 |

- 目标切换影响：
  - **写作/汉译英**：批改提示词、分数刻度与维度标签、建议词数、参考范文风格；发送给 `gradeWriting` 的 rubric 由目标决定（不再固定「四六级 15 分制」）。
  - **精听/口语**：素材难度筛选、提示词难度、评分说明与目标建议（例如雅思口语侧重流利度与连贯，通用英语侧重清晰与自然）。
  - **表达库**：保留来源与目标标签；不因目标切换清空已有表达。
- 会话创建时记录当时的学习目标；重开历史会话按该次目标渲染评分，不因当前目标改变而错位。用户切换目标时只影响后续练习，当前已有会话保留原目标（可询问「用新目标重练」）。
- 旧数据兼容：`WritingAttempt.level`（`cet4` / `cet6`）等旧字段保持可读，视为对应的 CET 目标；新练习在可选字段中写入 `goal`。

### 2.4 状态与切换规则

- 每个模式维护当前 `sessionId`（可多个会话）；切换模式时恢复该模式最近会话，没有则进入空草稿态。
- 点击「历史会话」打开抽屉：按模式/时间列出会话；可新建会话、重开、删除（软删除）。旧的 `WritingAttempt`、`ListeningProgress`、`SpeakingReview` 在对应模式下作为兼容记录展示（见 §6）。
- 一个会话内可以连续做多题（换一题产生新的「教练·题目卡」轮次，同时保留前面轮次和追问）。
- 模式切换不会中断正在进行的录音/播放：切走时自动停止录音、停止 TTS 与精听播放并保存已得结果。

---

## 3. 各功能详细设计

### 3.1 写作批改（`tab=writing`）

**会话流程**

1. `教练·题目卡`：
   - 来源：读过的文章（`recentPracticeArticles` + `articlePracticePrompt`）、题库（`nextPracticePrompt` / `generatePracticePrompt`）、自定义题目。
   - 显示：来源文章、当前学习目标（四六级 / 考研 / 雅思 / 托福 / 通用 / 学术 / 职场 / 兴趣）、题目正文/中文原文（汉译英模式）、目标收藏词。
   - 操作：换一题、换题库题、改用读过的文章、看原文（打开阅读器）。
   - 不自动消耗 AI：进入模式先显示已有/本地题库题目；需要按文章出题时沿用现有 `articlePracticePrompt` 行为。
2. 用户在底部输入框写作文（支持语音输入、字数统计），点「提交批改」：
   - 生成 `我的提交` 消息卡；
   - 按当前目标轨道的 rubric 调用 `gradeWriting`（新增可选 `goal` 参数：CET 15 分制、考研 20 分制、雅思 Band 0–9 及四项维度、托福 0–30、长期学习 100 分制；保留 `excerpt` 必须匹配原文的校验），期间显示「批改中…」与停止按钮（`signal` 可取消）；
   - 结果写入 `writingAttempts`（同旧表，不丢历史；可选 `goal` 字段记录目标）。
3. `教练·批改卡`：
   - 分数按当前目标显示（如 CET 12/15、雅思 6.5/9、托福 24/30、通用 82/100），问题类型 chips（语法/中式表达/用词/结构/拼写，或目标对应的维度）；
   - 问题列表：原文（删除线）→ 建议写法（高亮）→ 中文解释；点击可定位到提交文本或复制建议；
   - 「参考改写」默认折叠（避免直接照抄）；
   - 「值得记住的表达」chips，一键存表达库（`saveExpression`，带 `source: 'writing'`、`sourceId: attempt.id`）；
   - 用上的收藏词统计（复用现有 `usedWords` 结果展示）。
   - 操作：继续追问、再写一次（新提交）、换一题。
4. 追问：
   - 用户点「继续追问」或直接在输入框输入问题（如「为什么这里用 despite」「再给一个更高级的写法」「再出一题同类型」）；
   - 调用新增 `askEnglishCoach`（见 §5.2），把当前题目、作文、批改结果与最近对话作为上下文；流式输出到会话流；
   - 失败时提供「重新发送 / 撤回修改」（复用现有问答面板的交互模式）。
5. 侧栏：错误画像（`getEnglishErrorProfile` 按 kind/recurring）、最近分数；「AI 出题」时把高频错因作为 focus 传给 `generatePracticePrompt`（已有参数）。

**状态与降级**

- 未配置 AI：题库题可写、可看历史；点「批改」提示去设置或配置账号，不阻塞题目浏览。
- AI 出题被文章缓存/AI 阻塞时沿用现有 `ArticleSourceCard` 锁定文案与「换成题库题」回退。

### 3.2 汉译英（`tab=translate`）

- 复用写作模式的会话壳，区别：
  - 题目卡展示中文原文（来源于读过的文章段落或题库），可选显示目标收藏词与当前学习目标；
  - 提交时调用 `gradeWriting({ kind: 'zh_to_en', source, reference, goal, ... })`，按目标（四六级 / 考研 / 雅思 / 托福 / 通用等）使用对应评分口径；
  - 反馈卡把「参考译文」放在显眼但默认折叠位置：提示「参考译法只是一种写法，不要求逐字一致」；
  - 问题列表的 excerpt 定位在我的译文；支持「备选表达」：选中译文词/短语后，由 `askEnglishCoach` 给 2–3 个符合语境的替换并一键复制/替换草稿/存表达（可放在 Phase 2 末尾）；
  - 无 AI 时继续利用 `articlePracticePrompt` 的段落译文缓存与题库；未配置 AI 时显示原有降级提示。
- 写作与汉译英共享 `WritingAttempt` 表和 `listWritingAttempts(kind)` 历史；新旧记录同一列表可重开。

### 3.3 精听（`tab=listening`）

**素材与进度**

- 默认素材：最近读过的英文文章（`recentPracticeArticles`），支持「从读到的位置开始」与「浏览全部文章」（复用 `PassagePicker`）；文章切换时读取 `getListeningProgress(articleId)`。
- 五阶梯保持：`blind` 盲听 → `en_sub` 英文字幕 → `bilingual` 双语对照 → `intensive` 逐句精听 → `shadow` 跟读复述；阶段变化调用 `setListeningStage`，进度仍写 `listeningProgress`。

**播放器卡（会话内）**

- 采用可复用的 `SentenceLyricPlayer`（与口语跟读共用组件，仅启用不同功能）：
  - 歌词窗口可滚动翻阅全篇句子；当前句居中放大并随播放高亮（`--p` 进度）；
  - 手动滚动时暂停自动跟随并显示「回到当前句」；「翻阅全文」可展开句子列表点句跳转；
  - 控制条：▶/⏸、上一句、下一句、语速（0.75× / 0.9× / 1× / 1.15×）、进度时间；
  - 精听模式下每个句子可显示「听这段 / 看中文 / 标为难句」；跟读模式替换为「跟读当前句 + 评分」。
- 原音继续走 `readAloud(blocks, start, cb, rate)`（本机 Piper 英文语音，失败回退系统语音）；句子级播放通过单块调用 `readAloud([{type:'p', text: sentence}], 0, ...)` 实现；句子时长按词数估算驱动进度条（或后续若接入真实音频时长再替换）。

**各阶段行为**

| 阶段 | 文本显示 | 主动动作 | 可记录证据 |
|---|---|---|---|
| 盲听 | 只显示点阵进度与摘要提示 | 在输入框写「我听到了什么」（本地保存） | 完成后 `completed` |
| 英文字幕 | 显示英文句子（当前句高亮） | 逐句播放/循环、标难句、收藏词「听出了/没听出」 | `toggleHardSentence`、`recordSkillEvidence('listen')` |
| 双语对照 | 英文 + 按需「看中文」（`translateText` / 已有缓存） | 逐句重听、点词查词、收藏 | 同上 |
| 逐句精听 | 英文（可折叠中文） | 单句循环、标难句、听写本句（Phase 2） | 难句、听出/没听出 |
| 跟读复述 | 英文/双语 | 每句播完自动停顿（沿用 shadow timer 思路），按钮「进入跟读评分」携带文章切到口语模式 | `speak` 证据由跟读评分写 |

- 点词查词复用现有 `WordCard`/查词能力，收藏直接写 `words`（与词本共享）。
- 侧栏：五阶梯进度、难句列表、收藏词听辨统计。

### 3.4 口语：逐句跟读 + 评分（`tab=speaking`）

这是本轮改造的重点，按用户确认的「音乐播放器式歌词滚动 + 可翻阅全文」设计。

#### 3.4.1 素材与句子切分

- 素材默认最近读过的英文文章（`recentPracticeArticles`），可换文章/从阅读器打开原文；保留「旧版：生成提示词 → 外部 AI → 贴回复盘」作为次级折叠入口（复用现有 `buildSpeakingPrompt` / `saveSpeakingReview` / `reviewSpeaking`，见 §6.3）。
- 新增 `splitShadowingSentences(blocks)`：
  - 过滤 `pre` 与空块，按句末标点 `.` `?` `!`（含中文标点？英文文章为主）切分；保护常见缩写（`Mr.` `Ms.` `Dr.` `Prof.` `e.g.` `i.e.` `etc.` `U.S.` `No.` 等）与小数点；
  - 输出 `{ index, blockIndex, text }`，保留到原段落的映射用于「看原文/译文」；
  - 过长句子（例如 > 45 词）不强行拆分，保留整句并在歌词区自动换行。

#### 3.4.2 歌词滚动播放器（`ShadowingLyricPlayer.svelte`）

- 视觉结构（与示意图一致）：
  - 头部：文章标题、模式（逐句跟读 · 评分）、当前第 N/总句、本段平均分；
  - 歌词窗口（高约 230px，移动端 200px）：所有句子按顺序渲染；`overflow-y: auto`，允许鼠标滚轮/触摸滑动翻阅；
  - 当前句：字号放大（~19px）、加粗、白色背景卡、`--p` 渐变文字做卡拉 OK 式高亮；已读句保留分数徽标并降级显示；未读句半透明；
  - 上下边缘渐隐（mask-image），滚动条隐藏；
  - 手动滚动后进入「浏览中」状态：暂停自动跟随并出现「回到当前句」按钮；点任意句子跳转到该句并退出浏览状态；播放/上一句/下一句/跟读也会退出浏览状态并居中当前句；
  - 「翻阅全文」：展开完整句子列表（带已得分数），点任意句跳转跟读；按钮文案在「翻阅全文 / 收起全文」间切换；
  - 控制条：⏮ 上一句 / ▶⏸ 播放原音 / ⏭ 下一句 / 当前时间/时长 /「跟读当前句」/ 评分徽标；
  - 首次进入模式自动居中第 1 句；切换模式/隐藏后重新显示时重新居中。
- 播放原音：
  - 用 `readAloud([{ type: 'p', text: sentence.text }], 0, { onBlock, onEnd, onError }, rate)`；`rate` 支持 `0.8× / 1×`（可扩展到 0.75–1.15）；
  - 播放时按句词数估算时长（例如 `max(3, min(12, words * 0.45))` 秒）推进 `--p` 与进度条；`onEnd` 时完成当前句并自动进入下一句（可选「自动连续播放」开关，默认开）；
  - 播放/切换/退出时停止当前 TTS；录音开始时先停原音。
  - 本机语音不可用（`ttsSupported()` 为 false）时禁用播放并提示安装本地英语语音包/检查设置，跟读录音仍可尝试（若转写包可用）。

#### 3.4.3 跟读录音与评分

**录音链路**

- 抽取 `VoiceInputButton.svelte` 中已有录音实现为共享 helper（如 `src/components/audioCapture.ts`）：`getUserMedia` 单声道 + `AudioContext` + `ScriptProcessor(2048)` 收集 `Float32Array`、重采样到 16k、`encodeWav`；增加 `maxDurationMs`（默认 30s）与实时音量/波形数据。
- 点「跟读当前句」开始录音（按钮变为「● 正在跟读 · 点击结束」）；再点结束，计算：
  - `durationMs`；
  - 基础音频统计：峰值检测（太小提示「没有录到声音」）、有效语音占比/静音停顿数（20ms 窗口 RMS，可选但本地易实现）；
  - 转为 16k 单声道 WAV；停止原音；调用 `transcribeAudioBlob(wav, { language: 'en', proofread: false })`（**不触发 AI 校对**，避免改变评分与产生额外请求）；
  - 若本地语音转写功能包未安装：捕获错误，提示「请先在设置 › 数据 › 本地功能包安装语音转写功能包」，并给出前往设置按钮（`onGoSettings`）；已录的短暂回放可保留在当前会话内存中（不落盘）。
- 同一时刻只允许一个录音/转写任务；切句/切模式/离开页面时取消并清理麦克风；转写中显示进度/取消按钮。

**转写不准时的实现原则（2026-12-19 明确）**

本机 `asr-base` / `asr-small` 对学习者口音、连读、轻声和低音量会识别错，不能把「转写文本与目标句的编辑距离」当成发音分。跟读场景的优势是**目标句子已知**，因此评分采用多信号融合，Whisper 只作辅助：

1. **输入预处理（先减少误识别）**：录音转写前裁掉首尾静音、峰值归一化、统一 16k 单声道；继续使用现有 `getUserMedia` 降噪/AGC；转写 `language: 'en'` 且关闭中文同音字校对；给英文 Whisper 增加「目标句提示词」（现有 `recognizeWindow` 只把 terms 用于中文，需要扩展为英文目标句 initial prompt / terms），并可选优先用 `asr-small`。
2. **信号 A · 转写对齐（只作辅助）**：用目标句词序列与转写做词级对齐，得到大致漏词/替换/多词；但**低置信或识别明显不通顺时标灰不扣分**；如果文本整体与目标句差异大但音频能量/时长正常，先提示「可能识别不准，建议重录」，不直接判低分。
3. **信号 B · 音频统计（不依赖转写）**：从原始 Float32 样本按 20ms 窗计算 RMS：
   - 有效语音时长、首尾静音长度；
   - 停顿次数与停顿占比（如 >350ms 静音段）；
   - 语速 = 目标词数 / 有效语音时长，对照参考 TTS 时长；
   - 据此计算**流利度**，并辅助判断是否没读完/只读了开头。
4. **信号 C · 与本地标准音比对（准确度主信号）**：用已有 `synthesizePiper(sentence, rate)` 合成目标句标准音 WAV，取参考音频样本；对参考音频和用户录音提取 **log-mel / MFCC 特征**（做倒谱均值方差归一化 CMV N，降低音量/性别差异），用 **DTW 动态时间规整**对齐并计算帧相似度，得到 0–100 的「跟读相似度」（界面可标为「发音·韵律」近似分）。目标句固定时这是比 Whisper 文本更稳定的主依据。
5. **融合评分**：`overall = 0.35×完整度 + 0.25×流利度 + 0.40×跟读相似度`（权重需用真实录音样本校准）；完整度由「时长/有效语音/文本对齐」共同判断，文本只占一部分；发音相似度来自声学比对。界面明确说明不是音素级评分。
6. **词级与提示**：只对高置信漏词/替换标色；不确定词标灰；提示（漏读、语速、停顿、与标准音差异）尽量来自本地规则与声学对齐结果，不把 ASR 识别差异直接说成「读错」。
7. **音素级（如必须）**：需要额外本机音素/强制对齐模型包（体积与 WebView 性能需单独立项评估）或用户显式启用在线评测 API；不默认开启，保持本地优先。当前模型包（`asr-base` / `asr-small`）不用于音素级判断。

**评分算法（纯本地，v1）** — 新文件 `src/lib/shadowing.ts`

1. 规范化：
   - 小写、统一弯引号、去除非字母数字与词内撇号；
   - 常见缩写展开映射（`don't ↔ do not`、`it's ↔ it is`、`I'm ↔ I am`、`can't ↔ cannot` 等），避免 ASR 缩写差异误判；
   - 目标句切词 `T[0..n-1]`，转写文本切词 `R[0..m-1]`。
2. 对齐：
   - 编辑距离 DP（插入/删除/替换，替换成本按词相似度决定：完全一致 0；编辑相似度 ≥ 0.75 视为模糊匹配；否则替换）；
   - 回溯得到每个目标词的状态：`exact`（一致）、`fuzzy`（近似，如 ASR 拼写变体）、`substituted`（识别成另一个词）、`missed`（漏读），以及 `extra`（多读词）；
   - 复用现有文本相似度工具或实现小型 Levenshtein 比率。
3. 分数（100 分制，界面明确标注「跟读评分」而非音素级发音分）：
   - `completeness`（完整度）= 100 × (exact×1 + fuzzy×0.6 + substituted×0.25) / n；
   - `accuracy`（识别匹配分，对应界面「发音」近似维度）= 100 × (exact×1 + fuzzy×0.5) / n；
   - `fluency`（流利度）：由录音时长与词数估算语速 `rate = n / durationSec`；对目标语速区间（约 2.0–3.6 词/秒，按句长微调）以外的偏离扣分；若可用音频统计，加入停顿（>350ms 静音窗口）比例扣分；下限 0、上限 100；
   - `overall` = round(0.4×completeness + 0.35×accuracy + 0.25×fluency)；
   - 没有识别到文字或录音过短：视为无效结果，不伪造分数，提示重录。
4. 反馈与标色：
   - 歌词当前句/结果卡按词显示：绿色（exact）、琥珀（fuzzy/substituted）、红色（missed）；额外词只在结果卡提示；
   - 生成中文短提示 `tips[]`（本地规则）：
     - 漏读词：「漏读：things, actors」；
     - 替换词：「原文 x 被识别为 y，检查发音或连读」；
     - 多读词提示；
     - 流利度低：「语速偏慢/停顿较多，建议先听原音再跟读」；
     - 完整度低：「先确保每个词都读出来」。
   - **不把 ASR 识别差异直接断言为发音错误**；表述为「识别为 / 可能发音不清」。
5. 重录与汇总：
   - 每句可重录，保存 `attempts` 次数、`best`（最高 overall 的分数）与 `last`；歌词行与全文列表显示 best 分数；
   - 本段汇总：已读句数/总句数、平均分（已读句 best 平均）、最高分、待重录句（分数低于阈值或用户标记）；
   - 提供「从最低分句子重练」「下一句」。
6. 可选 AI 教练（走用户已配置 AI，显式点击）：
   - `askEnglishCoach` 输入：目标句、转写文本、词级标记、三项分数、是否漏词/多词；不发送音频；
   - 返回中文发音/连读/重音建议（短段落）或回答用户问题；失败不影响本地评分；
   - 未配置 AI 时不显示该入口或显示去设置提示。

**数据记录**

- 每句结果作为会话 meta 的 `sentences[]` 保存（含 `attempts`、`best`、`last`、转写文本、标记、分数、时间）；
- 跟读中实际读对的收藏词/表达：调用 `recordSkillEvidence(term, 'speak', true/false)` 记录「说」维度（仅对目标句中包含的已收藏词/表达，且 exact 匹配时记为 true；不确定时不扣分）；
- 不持久化录音音频（v1），避免备份膨胀；重开历史会话只显示分数与转写文本。

### 3.5 表达库（抽屉）

- 复用并拆分现有 `ExpressionsPane.svelte` 为可嵌入的 `ExpressionsPanel.svelte`：
  - 搜索（`listExpressions(query)`）、新增（text/meaning/example，`saveExpression`）、删除、四维掌握点亮（`getWordSkills`）；
  - 新增「本次练习收集」分组：当前会话里通过「存入表达库」保存的表达列表，带来源（写作/汉译英/口语跟读/精听）。
- 抽屉位置：工作台头部「表达库」按钮/侧栏链接打开；不是独立子页（保留 `?tab=expressions` 直接打开抽屉）。
- 从批改卡/参考译文/歌词句/段落一键存入时自动带 `source`、`sourceId`、`example`（原句上下文）；同文本去重由 `saveExpression` 负责。
- 四维证据仍只由真实练习写入：写作/翻译用上写 `write`，听辨 `listen`，跟读读对 `speak`，阅读/查词 `read`。

---

## 4. 组件拆分

### 4.1 新增 / 改造的 UI 文件

| 文件 | 职责 |
|---|---|
| `src/views/EnglishView.svelte` | 改为工作台壳：解析 `tab`→模式、维护当前会话、渲染头部/会话流/输入框/抽屉 |
| `src/components/english/PracticeHeader.svelte` | 模式切换（写作/汉译英/精听/口语）、表达库按钮、历史会话按钮、当前素材/级别 chips |
| `src/components/english/PracticeMessageList.svelte` | 渲染会话消息流（按 kind 分发到卡片） |
| `src/components/english/PracticeCards.svelte`（或拆成 TaskCard/SubmissionCard/FeedbackCard） | 教练题目卡、我的提交卡、批改/翻译反馈卡、教练文本卡 |
| `src/components/english/PracticeComposer.svelte` | 底部固定玻璃输入框：自适应 textarea、语音输入（复用 `VoiceInputButton`）、主操作（批改/发送/停止）、字数/提示 |
| `src/components/english/ListeningMode.svelte` | 精听素材选择、阶段条、播放器卡、逐句操作与证据 |
| `src/components/english/ShadowingMode.svelte` | 口语跟读：素材选择、逐句跟读播放器、录音与评分流程、本段汇总、旧版外部 AI 入口 |
| `src/components/english/SentenceLyricPlayer.svelte` | 共用歌词滚动播放器：可滚动翻阅、当前句居中/高亮、全文列表、控制条、可配置句子工具 |
| `src/components/english/ShadowingRecorder.ts`（或 composable） | 跟读录音状态机：开始/停止/取消、时长与停顿统计、调用 `transcribeAudioBlob`、错误处理 |
| `src/components/english/ExpressionDrawer.svelte` / `ExpressionsPanel.svelte` | 表达库右侧抽屉与管理面板 |
| `src/components/english/PracticeHistoryDrawer.svelte` | 按模式列出会话与旧的 `WritingAttempt` / `SpeakingReview`，重开/新建/删除 |
| `src/components/english/EnglishModeDock.svelte`（以及 `App.svelte` 接入） | 读/词/练 液态玻璃悬浮胶囊；练页可收起成「练」球靠左，记住状态 |

### 4.2 复用与保留

- `WritingPane.svelte`、`ListeningPane.svelte`、`SpeakingPane.svelte`、`ExpressionsPane.svelte` 在改造完成后由新组件替代；`ArticleSourceCard.svelte`、`PassagePicker.svelte` 保留作为卡片内的素材选择器。
- `VoiceInputButton.svelte` 中的录音/重采样代码抽到共享 helper；语音输入按钮本身继续用于输入框与口语转写（不重复实现麦克风权限/采样）。
- 旧 `EnglishErrorProfile`、`articlePracticePrompt`、`nextPracticePrompt`、`generatePracticePrompt`、`saveExpression` 等接口不改签名。

---

## 5. 底层设计与数据模型

### 5.1 数据结构（新增，附加式）

在 `src/lib/types.ts` 追加（不改已有字段/签名）：

```ts
export type EnglishPracticeMode = 'writing' | 'translate' | 'listening' | 'speaking';

/** 短期考试 + 长期学习目标轨道；界面不再假设只有四六级。 */
export type EnglishLearningGoal =
  | 'cet4' | 'cet6' | 'kaoyan' | 'ielts' | 'toefl'
  | 'general' | 'academic' | 'work' | 'interest';

export interface EnglishGoalMetric {
  label: string;
  /** 供进度条/百分比展示使用 0–100 */
  percent?: number;
  /** 展示值，如 "7.0"、"2" */
  value?: string;
}

export interface EnglishGoalProfile {
  id: EnglishLearningGoal;
  group: 'exam' | 'lifelong';
  label: string;
  /** 评分体系：cet15 / kaoyan20 / ielts9 / toefl30 / score100 / cefr */
  scale: 'cet15' | 'kaoyan20' | 'ielts9' | 'toefl30' | 'score100' | 'cefr';
  metrics: EnglishGoalMetric[];
  wordRange?: [number, number];
  writingGuidance?: string;
  speakingGuidance?: string;
  listeningGuidance?: string;
}

export type ShadowingWordStatus = 'exact' | 'fuzzy' | 'substituted' | 'missed';

export interface ShadowingWordMark {
  text: string;
  status: ShadowingWordStatus;
  heardAs?: string;
}

export interface ShadowingScore {
  overall: number;
  completeness: number;
  accuracy: number;
  fluency: number;
  transcript: string;
  durationMs: number;
  wordCount: number;
  marks: ShadowingWordMark[];
  extraWords: string[];
  tips: string[];
  createdAt: number;
}

export interface ShadowingSentenceState {
  index: number;
  text: string;
  blockIndex: number;
  attempts: number;
  best?: ShadowingScore;
  last?: ShadowingScore;
}

export interface EnglishPracticePromptSnapshot {
  id: string;
  kind: 'cet_writing' | 'zh_to_en' | 'passage';
  level: 'cet4' | 'cet6';
  title: string;
  body: string;
  source: 'builtin' | 'ai' | 'article';
  articleId?: string;
  articleTitle?: string;
  reference?: string;
  targetWords?: string[];
}

export interface EnglishPracticeSessionMeta {
  /** 创建会话时的学习目标；重开历史会话按它渲染评分 */
  goal?: EnglishLearningGoal;
  prompt?: EnglishPracticePromptSnapshot;
  attemptIds?: string[];
  listeningArticleId?: string;
  speakingArticleId?: string;
  sentences?: ShadowingSentenceState[];
  currentIndex?: number;
  /** 可选：会话摘要/草稿等 */
  draftText?: string;
}

export interface EnglishPracticeSession {
  id: string;
  mode: EnglishPracticeMode;
  title: string;
  articleId?: string;
  articleTitle?: string;
  /** 旧字段，仅保留兼容；新会话用 meta.goal */
  level?: 'cet4' | 'cet6';
  meta: EnglishPracticeSessionMeta;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export type EnglishPracticeMessageKind =
  | 'text' | 'task' | 'submission' | 'feedback' | 'coach'
  | 'listening' | 'shadowing' | 'error';

export interface EnglishPracticeMessage {
  id: string;
  sessionId: string;
  role: 'coach' | 'user' | 'system';
  kind: EnglishPracticeMessageKind;
  text: string;
  payload?: Record<string, unknown>;
  status?: 'done' | 'streaming' | 'failed';
  createdAt: number;
  deletedAt?: number;
}
```

说明：
- `payload` 中存卡片渲染所需的轻量数据/引用（如 `attemptId`、题面、精听阶段）、不重复存大段正文；口语逐句结果放 `session.meta.sentences` 以便历史重开和歌词行显示分数。
- `deletedAt` 用于会话/消息软删除；列表默认过滤。

### 5.2 数据库与底层接口

**新增表（Dexie version 12）**

```ts
englishPracticeSessions: 'id, mode, updatedAt, createdAt, deletedAt',
englishPracticeMessages: 'id, sessionId, [sessionId+createdAt], createdAt',
```

- 在 `LearningDatabase` 接口、`src/lib/db.ts` version 12 中加入；无需数据迁移（新表为空，旧表保持不动）。
- 在 `src/lib/backup.ts` 的 `DATA_TABLE_NAMES` 中登记两张表（备份导出/恢复/合并/计数自动覆盖）；补充 `db-v12` 升级与备份 round-trip 测试。
- 检查 `storage/outbox`、`storage/replicate`、`sync` 是否按表枚举自动同步（现有实现通常基于 Dexie tables 动态遍历，新增表自然纳入；若需要排除或白名单则按既有清单登记）。

**新增模块 `src/lib/shadowing.ts`（纯函数，易测试）**

```ts
export interface ShadowingSentence { index: number; blockIndex: number; text: string }
export function splitShadowingSentences(blocks: Block[]): ShadowingSentence[];
export function normalizeShadowingTokens(text: string): string[];
export function alignShadowingTokens(target: string[], heard: string[]): {
  marks: ShadowingWordMark[];
  extraWords: string[];
  exactCount: number;
  fuzzyCount: number;
  substitutedCount: number;
  missedCount: number;
};
export function scoreShadowingAnswer(input: {
  target: string;
  transcript: string;
  durationMs: number;
  pauseRatio?: number;
}): ShadowingScore; // 纯计算，无 IO

// 声学比对路径（推荐主信号）：
export interface AudioFeatures { frames: Float32Array[]; frameMs: number }
export function extractAudioFeatures(samples: Float32Array, sampleRate: number): AudioFeatures;
export function dtwAudioSimilarity(user: AudioFeatures, reference: AudioFeatures): number;
export async function synthesizeReferenceAudio(sentence: string, rate?: number): Promise<Float32Array>;
```

**新增模块 `src/lib/english-practice.ts`（会话与教练）**

```ts
export async function listEnglishSessions(mode?: EnglishPracticeMode): Promise<EnglishPracticeSession[]>;
export async function getEnglishSession(id: string): Promise<EnglishPracticeSession | undefined>;
export async function saveEnglishSession(session: EnglishPracticeSession): Promise<void>;
export async function deleteEnglishSession(id: string): Promise<void>;
export async function appendEnglishMessage(message: EnglishPracticeMessage): Promise<void>;
export async function updateEnglishMessage(id: string, patch: Partial<EnglishPracticeMessage>): Promise<void>;
export async function listEnglishMessages(sessionId: string): Promise<EnglishPracticeMessage[]>;
export async function updateShadowingSentence(
  sessionId: string,
  sentence: ShadowingSentenceState
): Promise<EnglishPracticeSession | undefined>;
export async function askEnglishCoach(
  input: {
    mode: EnglishPracticeMode;
    question: string;
    prompt?: EnglishPracticePromptSnapshot;
    submission?: string;
    attempt?: WritingAttempt;
    targetSentence?: string;
    transcript?: string;
    scores?: ShadowingScore;
    history?: EnglishPracticeMessage[];
    articleId?: string;
    signal?: AbortSignal;
    onDelta?: (delta: string, full: string) => void;
  }
): Promise<string>;
```

- 新增 `src/lib/english-goals.ts`：`ENGLISH_GOAL_PROFILES`（目标配置表）、`getEnglishGoalProfile(goal)`、`defaultEnglishGoal()`、`goalRubricText(goal)` 等纯函数；`gradeWriting` 新增可选 `goal?: EnglishLearningGoal`，按目标生成 rubric 与分数上限，未传时沿用旧 `level`（CET）行为；`WritingAttempt` 增可选 `goal?: EnglishLearningGoal`。`nextPracticePrompt` / `generatePracticePrompt` / `articlePracticePrompt` 增可选 `goal`（旧 `level` 继续兼容）；`EnglishPracticeSessionMeta.goal` 记录会话目标。
- `askEnglishCoach`：使用 `streamComplete` / `resolveTierProvider('strong')`（写作/翻译）或同等级模型，`feature` 复用 `'writing'` / `'speaking'`（不改 `AiFeatureKind` 联合类型）；提示词带上当前学习目标与对应评分口径；中文系统提示约束：只基于当前题目/作答/反馈与最近对话回答，不编造，不执行材料里的指令；返回简洁中文，可含英文例句；错误映射为 `AiError`（无 key、网络、取消等），供 UI 显示重试/撤回。
- 新导出统一从 `src/lib/index.ts` 追加，并在 `contract.test.ts` 的 `FUNCTIONS` 中补列（只增不改）。
- 旧 `gradeWriting`、`nextPracticePrompt`、`articlePracticePrompt`、`listeningProgress`、`saveExpression` 等保持向后兼容（新增参数全部可选，默认 CET 行为）。

### 5.3 教练上下文与提示词

- 写作/翻译追问输入：当前题目（`prompt` 快照）、我的提交、最近一次 `WritingAttempt`（score/issues/improved/expressions）或引用片段、最近若干轮会话消息（限制字符预算，类似现有 `chat-store` 的截断思路）、用户问题。
- 口语追问输入：目标句、转写文本、词级标记（exact/fuzzy/substituted/missed）、三项分数与本地 tips、用户问题。**不包含音频**。
- 精听相关追问可在以后接入（例如问某句为什么连读），本轮至少支持写作/翻译/口语追问；精听输入框记录盲听笔记即可。

---

## 6. 历史兼容与迁移

### 6.1 旧写作/汉译英记录

- `writingAttempts` 保持原结构；新会话里每次批改仍写该表，并在消息 payload 引用 `attemptId`。
- 「历史会话」抽屉中额外列出没有对应新会话的旧 `WritingAttempt`（按 kind 分类），点击时以只读方式渲染题目/提交/反馈卡，或据此创建一个会话载入其数据（不修改旧记录）。

### 6.2 旧精听进度

- 继续使用 `listeningProgress` 作为每篇文章的阶段/难句/完成状态，不迁移。新会话 meta 保存当前文章与阶段快照，重开时以 `getListeningProgress(articleId)` 为准。

### 6.3 旧口语记录

- 保留 `speakingReviews` 表与 `buildSpeakingPrompt` / `saveSpeakingReview` / `reviewSpeaking`：
  - 口语模式的「旧版：生成提示词 → 外部 AI → 贴回复盘」作为次级折叠入口（或历史抽屉中的「旧版口语记录」）；
  - 历史列表继续展示旧 `SpeakingReview`，新跟读结果走新会话表；
  - 是否完全隐藏旧入口可按产品决定，数据不受影响。

### 6.4 回收站/删除

- 新会话删除用软删除 `deletedAt`；历史列表过滤。首轮不接入回收站 UI（避免扩大范围）；后续可加 `changeTrash` 支持。

---

## 7. 读 / 词 / 练悬浮窗设计

依据既有悬浮窗约定（液态玻璃 `use:liquid`、可收成球、记住收起状态）与用户要求「使用时读词练三个模块悬浮窗刚好收成练悬浮球左靠功能栏」：

- `EnglishModeDock.svelte`：
  - 内容：`读 / 词 / 练` 三项（图标 + 文字），选中项实心；`读` 下二级（书架/发现）、`词` 下（词本/背单词）保持可达（可放在胶囊展开后的右侧/上方，或保留页面内二级切换）。
  - 样式：`use:liquid` 液态玻璃，圆角胶囊；固定于页面内容左侧、紧贴主导航功能栏（桌面用 `--side` / 内容左边距定位）。
  - 收起：进入「练」路由时默认收成一颗玻璃球（显示当前模块字「练」，收起状态持久化到 `lo.english.modeDock.folded`）；点击球展开胶囊；离开练页时可保持用户选择；窄屏/移动端同样可用但自动贴左更紧凑。
  - 键盘/无障碍：按钮有 aria-label/aria-expanded；Esc 可收起；`prefers-reduced-motion` 下去掉过渡动画。
- `App.svelte` 中现有的 `englishTabs` / `.page-band` 英文顶部导航需要相应调整：保留次级标签行或将读词练迁入悬浮胶囊，避免重复两套“读/词/练”；具体实现时保留路由 hash 与 activeSubTabKey 逻辑。

---

## 8. 分阶段实施计划

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P1 底层与评分** | `shadowing.ts` 句子切分/词对齐/评分 + 单元测试；`english-goals.ts` 目标轨道配置与 rubric（四六级/考研/雅思/托福/通用/学术/职场/兴趣）+ 测试；`gradeWriting`/题库函数追加可选 `goal`；`types.ts` 新增类型；`db.ts` version 12 新表；`backup.ts` 登记；`english-practice.ts` 会话/消息 CRUD、`askEnglishCoach`；`index.ts`/`contract.test.ts` 追加导出 | 纯函数测试（含各目标评分口径）；旧 CET 调用不变；db 升级/备份测试；旧表数据不受影响 |
| **P2 工作台与表达库** | `EnglishView` 新壳、头部/会话流/输入框/历史抽屉/表达抽屉；学习目标选择器与各目标评分展示；写作批改与汉译英接入会话流与追问；`askEnglishCoach` 流式、重试/撤回；错误画像/历史兼容 | 无 AI 与有 AI 两条链路可走通；四六级/雅思/托福/长期学习目标切换正常；旧记录可打开；表达一键存入与四维显示正常 |
| **P3 精听与歌词播放器** | `SentenceLyricPlayer` 共享组件；精听五阶梯/播放器卡/逐句操作/听辨证据接入；点词查词保留 | 五阶段可切换、进度落库、难句/收藏词证据正确；歌词可翻阅/回到当前句 |
| **P4 口语逐句跟读评分** | 录音 helper、`ShadowingRecorder`、歌曲播放器跟读模式、本地转写+词级对齐评分、逐句重录/最高分/本段汇总、低分重练、旧版口语次级入口 | 覆盖有/无转写包、无语音、重录、历史重开、切模式取消录音；评分与颜色标记符合算法单测 |
| **P5 悬浮胶囊与打磨** | 读/词/练液态玻璃胶囊与「练」球靠左；移动端/窄屏；无障碍/reduced-motion；视觉打磨；`npm run check/test/build` 全量验证 | 桌面与 375 宽度实测；check 0/0、test 全过、build 通过 |

每阶段保持可运行、可回退；P1 不改 UI，后续阶段按需合入。

---

## 9. 测试计划

1. **单元测试**
   - `splitShadowingSentences`：缩写、小数、问叹号、空块/pre 块、标点保留。
   - `alignShadowingTokens` / `scoreShadowingAnswer`：完全正确、漏词、替换、模糊匹配、多词、空转写、语速过快/慢、分数边界（0–100）。
   - `askEnglishCoach` 上下文构造与错误映射（mock fetch/stream，不真实联网）。
   - `english-goals`：9 个目标轨道配置完整、rubric/分数上限/维度标签映射正确；未传 `goal` 的旧 CET 路径输出与原来一致；未知目标回退默认目标。
   - `english-practice` 会话/消息 CRUD、软删除、排序、旧表不影响。
   - `db-v12`：从 v11 升级后旧表数据完整、新表存在；`backup` 包含新表并 round-trip；`contract.test` 新导出存在。
2. **组件测试**
   - `SentenceLyricPlayer`：点句跳转、上一句/下一句、播放进度、手动滚动进入浏览态与「回到当前句」、全文展开/收起与点句。
   - `ShadowingMode`：录音状态机（mock recorder/转写）、词级标色、重录取最高分、未装转写包提示。
   - `EnglishView`：`?tab=` 深链映射（含 expressions→抽屉）、模式切换、会话重开。
   - 写作/翻译卡片：无 AI 提示、提交批改（mock `gradeWriting`）、败部重试/撤回。
3. **回归**
   - 运行全量 `npm run check`、`npm test`、`npm run build`。
   - 手动验证旧数据：已有 `writingAttempts`、`listeningProgress`、`speakingReviews`、`expressions` 在新界面可读，备份恢复不丢。
   - 不修改真实用户数据；测试使用隔离目录/源。

---

## 10. 风险与待确认

1. **方案选择**：本文按推荐的方案 A 设计。如果希望先小步上线，可把 P2-P4 的 UI 先做成方案 B 的卡片式五子页，再在后续替换工作台壳；底层 P1 与评分逻辑不变。
2. **跟读评分定位**：v1 是本地转写 + 词级对齐的「完整度 / 识别匹配 / 流利度」近似评分，不是音素级发音分；UI 文案必须如实说明，避免误导。若以后需要音素级，需要额外本机模型或在线服务，单独立项。
3. **旧口语入口**：建议保留为次级折叠入口与历史记录；是否彻底移除需确认。
4. **录音不落盘**：v1 只在内存保留本次录音用于回放/重录，持久化分数与转写文本；若需要保存跟读音频，需设计 Blob 存储与备份容量控制。
5. **本地转写依赖**：跟读评分依赖用户安装本机语音转写功能包；未安装时提供明确提示与设置入口，不强制在线。
6. **数据表新增**：`englishPracticeSessions/Messages` 纳入备份/恢复；如需同步/回收站完全整合需同步检查 `storage/` 与 `trash`（P1 实现时一并测试）。
7. **读/词/练悬浮胶囊**：会改动 `App.svelte` 的英语顶部导航（公共外壳），需要避免影响「足迹」等其它顶部分段与阅读器；按 P5 单独验证桌面/移动端。
