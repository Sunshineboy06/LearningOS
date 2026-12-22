# LearningOS 第二至第四阶段 · DeepSeek B（英语 Coach 界面与联调）报告

> 2026-12-21 · 基线 HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397`（保留工作区原有英语/词典/导航成果）。本报告只记录本窗口的实际改动、实测与未验证项，不签署最终验收；最终结论由 Codex 独立复验窗口给出。

## 一、范围与交付

- 先交付 `docs/requests/personal-agent-234/COACH-HANDOFF.md`（待确认表达、出题/判题状态、材料身份、听力区间、A1–A5 夹具、A→B 进入/返回约定与接口接入状态）。
- 本窗口独占并修改：`src/views/EnglishView.svelte`、`src/views/EnglishView.test.ts`、`src/components/english/coach/**`、`src/components/english/ExpressionsPane.svelte`（未改动后者，保留原成果）。
- 未修改：`src/lib/**` 核心（Antigravity 负责）、`src/components/english/DictionaryBrowser.svelte`/词典/词本/离线缓存（C 负责）、`src/App.svelte`、`src/components/agent/**`、依赖、`package.json`、打包/签名配置、旧证据、Git 状态；未安装依赖、未提交/推送。
- 新增/修改界面文件：
  - `src/views/EnglishView.svelte`：跨模块 handoff 打开指定会话/任务与返回、异步身份核验（A2）、A1 确认参数/提案过滤、A3 待判/重试回调、A4 部分成功与范围提示、A5 实际播放范围上下文/出题传参、quizPending 状态。
  - `src/components/english/coach/handoff.ts`：新增 `mode/sessionId/materialId/taskId/returnTo` 与 `openEnglishCoachHandoff(payload)`，校验内部返回路由。
  - `src/components/english/coach/CoachListeningWorkbench.svelte`：记录 `listenedRange`（整段/范围/单段）与完成范围，单句重播不改整场范围，材料切换清空；范围完成后面向该范围出题；`onPlaybackRange` 通知核心持久化；`quizNotice` 部分成功提示与「重新出题」。
  - `src/components/english/coach/CoachQuizPanel.svelte`：`pending_grade` 待判展示/重新判题、成绩分母只算 `gradedCount`/`correctCount`、证据展示前校验、部分成功/重新出题展示接入。
  - `src/components/english/coach/CoachMessage.svelte`：`quiz_grade` 证据校验与隐藏不可信依据；传递 `pendingGrades`/`onRetryGrade`。
  - `src/components/english/coach/CoachDraftWorkbench.svelte`：批改/等级同步回调按 session+task+material+version 身份核验，迟到结果不覆盖当前材料/任务。
  - `src/components/english/coach/quizEvidence.ts`（新）：证据范围/原文引句/核心 `verified` 防御性校验。
  - 测试：`handoff.test.ts`、`CoachQuizPanel.test.ts`、`CoachListeningWorkbench.test.ts`、`CoachQuizPanel.svelte` 相关、新增 `quizEvidence.test.ts`、`EnglishView.test.ts`。

## 二、A1–A5 修复与验证

### A1 表达收藏确认（核心判权，B 确认界面）

- 界面按 `detail.session.pendingActions` 渲染待确认卡片，过滤 `status !== 'pending'` 与非当前会话提案；确认时锁定按钮，携带 `expectedContentHash` / `expectedText` 调用 `confirmEnglishCoachAction`，返回结果校验会话 ID 后应用；重复确认交给核心幂等处理并显示返回消息。
- 组件/视图测试：`EnglishView.test.ts` 覆盖「模型误发 save 被拒→无待确认/零写入」「待确认卡片→暂不→表达库 0 增量」「确认→真实新增 1 条+成功提示」「重复确认 `already_handled` 不再写入」「跨会话/已处理提案不渲染」。
- 隔离浏览器 B01（真实核心 + 模拟模型）：未请求保存时模型误发 `manage_expressions save` → 表达库 0、无待确认卡片；明确请求收藏 → 待确认卡片（未写入）；「暂不」→ 表达库 0、提示未写入；再次请求「确认」→ 表达库恰为 1 条 `take a break`、卡片清除；直接再次调用 `confirmEnglishCoachAction` 返回 `applied:false, reason:'already_handled'` 且数量仍为 1。**全部通过；一次重复确认与取消均无重复写入。**

### A2 迟到写入身份核验

- 界面引入 `getEnglishCoachAsyncIdentity(detail)`；生成/提示/提交/重试、播放范围同步、口语评分回调、草稿批改与等级更新均捕获 `sessionId + taskId + materialId + materialVersion (+ quizId)` 并传 `expected*`；结果检查 `stale`、`identity` 与当前 detail/material/task/quiz 一致后才应用；切换素材/任务/会话后清空 `liveQuiz/quizError/quizNotice/quizPending`。
- 组件/视图测试：`EnglishView.test.ts` 覆盖「材料 A 出题请求挂起→切到材料 B→释放 A 迟到结果→页面不出现 A 题、状态/任务仍为 B」；`CoachDraftWorkbench.test.ts` 原有保存/批改测试继续通过。
- 隔离浏览器 B04（真实核心 + 延迟模拟端点）：材料 A 出题请求到达模型后立即切到材料 B；延迟 2.6 秒返回后，数据库 `activeTask.materialId` 为 B、无 A 题组、页面无 `listen-quiz`、无 RACE_A 题干预览。**通过。**

### A3 判题待判与重试（分母隔离）

- 界面识别 `status === 'pending_grade'` / 题目 `gradeStatus` / `quizPendingCount`：显示「待判」徽标与说明，答案保留；点击「重新判题」调用 `retryEnglishCoachQuizGrade(sessionId, questionId, expected*)`。进度显示只用核心 `gradedCount` / `correctCount` / `pendingGradeCount`，待判不计为正确或错误；提交按钮在待判时显示「重新判题」，重试仅由核心替换待判 attempt。
- 组件测试：`CoachQuizPanel.test.ts` 验证 `pending_grade` 题目显示「待判/已判 0 / 2 · 答对 0 · 待判 1」、文本恢复上次答案、点击「重新判题」调用 `onRetryGrade` 而非 `onSubmit`。
- 隔离浏览器 B03（真实核心 + 模拟端点）：自由问答开放题提交有效长度答案 `Because of the long delay.`，模拟判题第一次返回空对象 `{}` → 核心落为 `status:'pending_grade'`、`gradedCount:0/correctCount:0/pendingGradeCount:1`、attempt `countedInScore:false`，界面显示「待判」；点击「重新判题」模拟端点第二次返回正确 → `status:'correct'`、`gradedCount:1/correctCount:1/pendingGradeCount:0`，原待判 attempt 被替换为唯一一条 `graded + countedInScore:true + retried:true`。**通过。** 注：核心会对只答 `a` 的极短答案在模型调用前按「过于简短」直接判为未答对（不计正确），空答案由界面先行拦截；组件测试与核心测试覆盖，本窗口未修改核心判定。

### A4 题组与证据校验呈现

- 界面记录请求 `count: 4`；核心返回 `partial/missingCount/warning` 时在听力工作台展示明确的部分成功提示与「重新出题」按钮，不静默缩短；重试后全部有效则清除提示。证据仅在 `blockIndex` 合法且处于 `quiz.blockRange`、`verified !== false`、引句能在对应段原文找到时展示并允许「定位原文」；否则显示「原文依据未能核验」并隐藏依据、不提供定位（`quizEvidence.ts` 单测 + `CoachQuizPanel.test.ts` 覆盖越界/虚构/长段 1400 字符后引句/verified=false）。
- 隔离浏览器 B05（真实核心 + 模拟端点）：材料 3 段（第 2 段 >1400 字符，唯一事实 `UNIQUE_LONG_FACT_1400` 位于 1700+ 字符处），模拟端点返回 4 题中仅 1 题有效（另 3 题分别缺 4 选项/缺答案键/越界 blockIndex=99+虚构引句）；核心校验后 `requestedCount:4, actualCount:1, missingCount:3, partial:true, rejectedQuestionCount:3`，界面展示「部分成功」与「重新出题」；出题请求正文含 `UNIQUE_LONG_FACT_1400`（未被 1400 字符截断），唯一有效题证据 `blockIndex:1`、`sentenceIndex:34`、`charStart:1723`、`verified:true`，可定位并高亮原段落；点击「重新出题」后补齐 4 题、提示消失。**全部通过。**

### A5 实际播放范围一致性

- `CoachListeningWorkbench` 记录最近一次非单句播放范围（整段/`playRange`/`playBlock`/对话 `playbackCommand`），单句重播（点击句子/重播当前句/证据复听）仅上报 `isSentenceReplay:true` 不改整场范围；换材料（`material.id`/文本变化）清空范围、完成态和旧题；范围播放完成后显示「本次听力范围：第 X–Y 段」并允许按该范围出题。
- 界面把实际范围传给 `recordEnglishCoachPlaybackRange` 持久化，并在 `buildTurnContext` 的 `playback.range` 与 `generateEnglishCoachQuiz({ blockRange })` 中传递；听力对话命令（如「只听最后两段」）由核心记录并在后续提示/判题/证据中沿用。
- 隔离浏览器 B03：消息「我只听了最后两段，重播这一句，然后按六级出两道题。」→ 模拟模型发 `control_playback(play,1,2)`；真实模型请求正文只有 `SCOPE_SECOND/SCOPE_THIRD`、不含 `PRIVATE FIRST`；实际朗读源仅段落 2–3；核心 `playbackScope={startBlock:1,endBlock:2}`；后续「重播这一句，然后按六级出两道题。」→ 重播段落 3 第 1 句后按六级出 2 题，`quiz.blockRange=[1,2]`、两题证据 `blockIndex` 为 1/2、单句重播后整场范围仍为 [1,2] 且 `replayBlockIndex:2`；第二形状「换一段材料再出题。」→ 新素材生成并切换后旧 `playbackScope/focusRange` 清空，新题 2 道证据仅在 0/1 段，出题请求正文只含 `EN2_NEW_A/EN2_NEW_B`、不含旧 `PRIVATE FIRST/SCOPE_*`。**全部通过。**
- 组件/视图测试：`CoachListeningWorkbench.test.ts` 与 `EnglishView.test.ts` 覆盖范围跟踪、单句重播不改范围、上下文携带 `playback.range`、换材料后按新素材范围出题。

## 三、J01–J04 联合场景与 EN1–EN4

所有浏览器场景使用隔离 Vite（`127.0.0.1:5540 --mode development`，`LO_DATA_PORT=5543`、`LO_GATEWAY_PORT=5544` 指向关闭端口）、本机模拟 OpenAI 兼容端点（`127.0.0.1:5541`）、无头 Chromium CDP `5542`、全新临时 profile `%TEMP%\lo-agent-deepseek-234-b\profile`；合成数据、不接真实模型/账号/个人库；TTS 在页面注入本地 stub 模拟朗读结束（仅验证播放控制/范围逻辑，不代表真实语音质量）。

| 组 | 场景/编号 | 实测结果（真实核心 + 模拟模型 + 隔离浏览器） |
|---|---|---|
| B01 | J01 阅读选词→语境解释→表达收藏确认/取消→个人表达出题→作答复盘（含 A1） | 9/9：`openWordInCoach` 交接带语境自动提问；未请求保存时误发 save 零写入；暂不零写入；确认新增 1 条 `take a break`；重复确认幂等；`expression_practice` 卡片出现；作答 `I take a break after class.` 命中表达并反馈。 |
| B02 | EN1 精读草稿学术改写对比与说明 | 2/2：草稿保留原稿未被覆盖；批改记录 `score 12/15`、1 条 issue、improved；会话显示 `12 / 15`、真实 `ins`/`del` diff（各 11 个节点）与学术改写说明；草稿与材料/任务归属正确。 |
| B03 | J02 / EN2 / A5 / A3 | 12/12：末两段盲听无首段标记；范围持久化 [1,2]；重播+六级两题一次一题、证据范围正确、提示不泄答案；判题正确并定位原文段落；A3 待判→重试仅计一次；换材料清空旧范围/旧题且新题只取新素材。 |
| B04 | A2 材料切换后迟到出题 | 1/1：旧请求到达后切至材料 B，延迟返回的 A 题组被丢弃，数据库与可见页面均停在 B。 |
| B05 | A4 部分成功/重试与长段落证据 | 4/4：4 题仅 1 题有效→部分成功提示+重新出题；1400 字符后唯一事实进入请求并被证据定位；重试补齐 4 题。 |
| B06 | EN3 / J03 口语评分不可用 | 1/1：无发音评分包时显示安装提示 `安装英语发音评分功能包后可评测发音（约 76 MB）` 与「去设置安装」，不显示任何「综合/准确度」分数。评分可用路径由 `CoachShadowWorkbench.test.ts` 的已安装包组件测试覆盖（不伪造分数）。 |
| B07 | EN4 课堂选段进入指定 Coach 任务并返回 | 2/2：通过 `openEnglishCoachHandoff` 打开已有 session/task/material，不重复创建；显示「← 返回课堂」；自动带选段提问；点击返回后 hash 恢复 `#/lessons/lesson-jia?session=chat-jia`。 |
| B08 | J04 中文汉译英→查搭配→六级写作→恢复原译稿 | 4/4：查词工具真实显示 address 搭配且草稿不变；切写作草稿为空（草稿隔离）；写作任务目标水平设为 `cet6`；切回翻译恢复原文与光标 4，DB 中翻译/写作草稿分别归属同一 materialId 但不同 taskId，版本号保留。 |

**合计：8 组 35/35 通过，14 张截图；各页无未捕获异常。** 证据：`docs/reports/personal-agent-234-DeepSeek-B/results-walk-coach.json`、`walk-coach.log`、`B01–B08-*.png`、`scripts/`。

> EN2 的冻结首轮原话含「只听末两段、重播这一句、然后按六级出两道题」三步；真实 UI 一轮只能返回一个播放命令，因此模拟模型首轮先返回末两段播放，第二轮对「重播这一句，然后按六级出两道题」同时返回重播与出题，实际动作与断言覆盖全部三步。EN4 的 Coach 侧入口与返回已按 `COACH-HANDOFF.md` 实现并验证；课堂/伴学侧结果卡（DeepSeek A）接入由 A 负责，本窗口未改其文件。

## 四、独立抽查 DeepSeek C 词典 A6/A7

- 方法：按 `DICT-HANDOFF.md` 第三节规则编写独立脚本 `scripts/audit-dict.mjs`（不修改 C 的任何文件/数据），在不依赖 C 的生成脚本实现的前提下读取最终 `public/dict/**` 与 `public/dict/ext/**`、889 频词域（`cet4-frequency` 527 ∪ `cet6-frequency` 500 → 去重 889）及 C 审校台账，独立重算抽样与逐词检查。
- **抽样复核**：种子 `learningos-r2-2026-12-21`，`sha256(seed|word)` 排序，三组 30 修订 / 20 保留 / 10 风险共 60 个不重复词；排除词零命中；全部在 889 域；组内按哈希升序；本窗口独立重算的词表与分组与 C `blind-sample.json` **逐项完全一致**；每组样本哈希与 C 记录一致。
- **数据实测**（`independent-dict-audit.json`）：
  - 60/60 词条在最终基础词典可查，`after` 快照（IPA/中文义项）与最终数据一致；无缺失词头、空音标、异常音标、空义项、首义缺词性、重复义项、审校结论缺依据；扩展字段与宣称一致，例句均含目标词形/词族且中英齐全，派生目标词均存在于词库。
  - 语义审阅：逐条查看 60 词的 IPA、首义、例句、搭配、派生；首义均为常用义且与词性/例句一致，未发现错误词头、误导性首义、明显错音、盲背泄漏或无法查词；C 台账将 60 条全部标为 `reviewed` 且均有结论/依据。
  - 记录 4 处**非阻断**旧义提示（不要求修改、不作阻断）：`enrol` 的 `vi. 参军，注册` 中“参军”偏旧义；`grab` 名词末尾“东方沿岸帆船”、`keen` 名词“挽歌，痛哭”、`dean` `[法] 外交团长` 属罕见/专业旧义；均非首义且与例句/搭配不冲突。
  - **A6 派生**：最终扩展共 2,144 条（与 `meta.entryCount` 一致），派生链接 2,280 条全部为 `同根派生(...)`（非人工词族算法式链接为 0）；`career↔care`、`display↔play`、`floor↔flo`、`tense↔intense`、`record↔cord`、`present↔represent` 双向均不存在；人工正例 `care→careful/careless`、`produce→product`、`decide→decision`、`judge→judgment`、`intense→intensity/intensify` 均存在。
  - **A7 控制词**：`judgment` 首义为“判断，判断力；看法，评价；判决，裁决”；`enrich` 以“丰富，充实”为首义并保留使富裕/使肥沃；`turnover` 以“营业额，成交额”为首义；`career/display/floor/tense/address/approach/record/present` 的首义与例句一致。
  - **覆盖口径**：实际重算 889 域覆盖 873、搭配 865、例句 866、熟词僻义 11、辨析 69、派生 189、读音 17、异常 5，与 `public/dict/ext/meta.json` 一致；扩展版本 `ext-adb5019126d8`，2,144 条，26 分片。

## 五、命令与测试结果

在最终工作树（含其他窗口并行改动）执行：

| 命令 | 结果 |
|---|---|
| `npx vitest run src/views/EnglishView.test.ts src/components/english/coach` | **8 文件 55/55 通过**（新增 A1–A5/J01–J04/证据校验/范围测试） |
| `npm run check` | **退出 0**，`svelte-check found 0 errors and 0 warnings`（`logs/check.log`） |
| `npm test`（首次，并行高负载） | 3 个时序敏感测试超时/抖动：`stats.test.ts`（50 ms 阈值）、`translate.test.ts`（hook 10s 超时）、`agent.test.ts` A19（5s 超时）；其余 173 文件通过。**单独复跑这 3 个文件 63/63 通过（12.42s）**；日志保留 `logs/test-run1-contention.log`。 |
| `npm test`（复跑，停止本窗口浏览器/服务后） | **退出 0**：`Test Files 176 passed (176)`，`Tests 1368 passed (1368)`，`44.01s`（`logs/test.log`） |
| `npm run build` | **退出 0**：`628 modules transformed.`，`built in 12.47s`；保留既有警告：`pronunciada-module.wasm` 运行时解析、`Module "module" externalized`、`pdf` 414.89 kB / `index` 454.20 kB 超 400 kB 告警（`logs/build.log`） |

> 说明：首次全量 `npm test` 失败均为计时阈值类且在并行窗口/本窗口 Vite+Chromium 同时运行的高负载下发生；停止本窗口全部服务后，三个失败文件单独复跑与全量复跑均通过，未修改任何测试阈值或核心逻辑。

## 六、证据与复现

证据目录 `docs/reports/personal-agent-234-DeepSeek-B/`：
- `results-walk-coach.json`、`walk-coach.log`、`B01–B08-*.png`（14 张）；
- `independent-dict-audit.json`、`dict-audit.log`；
- `logs/check.log`、`logs/test.log`、`logs/test-run1-contention.log`、`logs/build.log`；
- `scripts/cdp.mjs`、`scripts/fake-ai.mjs`、`scripts/walk-coach.mjs`、`scripts/audit-dict.mjs`。

复现命令（Windows，仓库根目录）：
```powershell
# 1) 隔离 Vite（端口 5540；数据/网关端口指向关闭端口）
$env:LO_DATA_PORT='5543'; $env:LO_GATEWAY_PORT='5544'
node node_modules/vite/bin/vite.js --port 5540 --strictPort --host 127.0.0.1 --mode development
# 2) 本机模拟模型（5541，日志 %TEMP%\lo-agent-deepseek-234-b\fake-ai-requests.jsonl）
node docs/reports/personal-agent-234-DeepSeek-B/scripts/fake-ai.mjs
# 3) 无头 Chromium（CDP 5542，独立 profile）
& "$env:LOCALAPPDATA\ms-playwright\chromium-1248\chrome-win64\chrome.exe" --headless=new --remote-debugging-port=5542 --user-data-dir="$env:TEMP\lo-agent-deepseek-234-b\profile" --no-first-run --no-default-browser-check --disable-gpu about:blank
# 4) 浏览器走查与词典独立抽查
node docs/reports/personal-agent-234-DeepSeek-B/scripts/walk-coach.mjs
node docs/reports/personal-agent-234-DeepSeek-B/scripts/audit-dict.mjs
# 5) 工程命令
npm run check; npm test; npm run build
```
结束后已停止本窗口启动的 Vite/fake-AI/Chromium，并确认 5540/5541/5542/5543/5544 无监听。

## 七、未验证项与限制

1. **真实外部模型**：浏览器走查全部使用本机模拟端点（仅验证前端/核心协议与错误呈现链路）；真实 DeepSeek/WorkBuddy 等模型对 EN1–EN3、多轮改口与长材料出题的教学质量未在本窗口验证。
2. **真实麦克风与真实发音评分包**：J03/EN3 的“评分包可用”由组件测试以可控 `PronunciationResult` 覆盖，“无包”由隔离浏览器实测；真实设备录音、真实安装评分包与评分准确度未实测（按用户要求不伪造结果）。
3. **EN4 课堂入口**：Coach 侧进入指定任务/返回原上下文已实现并实测；课堂/伴学侧的跨模块结果卡由 DeepSeek A 与其核心工具接入，联合点击链路待 A 联调。
4. **Tauri/WebView2 桌面壳**：本窗口只在隔离 Chromium 走查，未验证安装版桌面窗口及麦克风权限。
5. **首次全量测试时序抖动**：见第五节说明，非本窗口引入，已保留失败日志并复跑通过。
