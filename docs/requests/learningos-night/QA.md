# 夜间改造只读 QA 报告（Z7）

- 状态：完成（Z1–Z8 与 Codex 复核、复跑、最终 check 均已落盘；P0/P1 与早晨处理建议见 `ISSUES-zcode.md` 与下文）
- 日期：2026-12-22
- 执行：ZCode 主对话（本窗口兼任 Z7；不修改任何产品代码）
- 基线：HEAD `8fe2fd8`；夜间改动并行写入中，最终结论以各 `STATUS-zcode-*.md` 与冻结后检查为准

## 审查范围

- Z1 Ice Chat/动画、Z2 宿主/路由/上下文集成、Z3 阅读器、Z4 备考极简添加、Z5 独立阅读/推送、Z6 记忆 UI、Z8 动效原语；以及 Codex 的 `src/lib/ice/**`、契约与共享类型改动。
- 检查项：文件所有权与并发写入冲突、类型/导入风险、无障碍/减少动效/窄屏风险、动效仅使用允许 CSS 属性、是否误引入 WebGL/赛博效果、测试与构建风险。

## 当前进度

- 本窗口：Z4、Z5、Z6 子代理进行中；主对话承担 Z7。
- 另一池窗口：Z1、Z2、Z3、Z8 已转接（转接提示词已提供）。
- 已确认 core 公开导出（截至检查时）：`createExamPlan`、`getIcePageContext`/`setIcePageContext`/`setIceUiHandler`、`runIceTurn`、`getBookshelfSettings`/`setBookshelfSettings`/`getBookshelfDaily`/`refreshBookshelf`/`listReadingArticles`、`getIceMemoryState`/`consolidateIceMemory`/`confirmIceMemory`/`resolveIceMemoryConflict`/`undoIceMemoryBatch`/`clearIceMemoryData`/`exportIceMemoryData` 等。
- 已落盘文件观察：`src/components/reading/**`（Z5）、`src/components/memory/**`（Z6）、`STATUS-zcode-z6.md`（Z6 进行中）。

## 发现的问题

### Z5（独立阅读空间 / 每日推送 / Today 卡片）

- **[P3][Z5] 动效属性超出 motion-2 白名单（低风险）**
  - `src/components/reading/ReadingShelf.svelte:569-571` 对 `transform`、`box-shadow` 做 hover 过渡；`src/components/reading/DiscoverPane.svelte:305-308` 对 `transform`、`background-color`、`border-color` 做过渡。motion-2 要求只动 `transform/opacity/filter/mask-image`，虽然两处都有 `prefers-reduced-motion` 覆盖，且未改布局属性，但 `box-shadow`/`background-color`/`border-color` 超出白名单；建议后续改为仅 transform/opacity 或颜色直接切换。
  - 其余 Z5 动画检查：`DailyPushPanel.svelte` spinner 与不确定进度条只用 `transform`（旋转/位移），`ReadingImport.svelte` spinner 只用 `transform`；均在 `prefers-reduced-motion` 下关闭。未发现 `@html`/`innerHTML` 渲染不可信内容，未发现网络请求或 WebGL。
- **[P3][Z5→Z2] 路由接线未完成**：`ReadingHomeView.svelte` 已提供 `initialTab`/回调，但 `App.svelte` 的 `#/reading` 与旧链接兼容仍待另一池 Z2 接入；这不属于 Z5 越界（Z5 未改 App.svelte）。
- **[P3][Z5→Codex] 记录在 NEEDS-z5.md**：导入接口缺 `readingNamespace`，文件/链接导入暂用 `roleOverride:'course-material'` 变通；每日推送无分来源进度事件；保存/不感兴趣为本地 UI 偏好。当前不阻塞。

### Z8（轻量动效原语）

- **[P3][Z8] `AnimatedBackground.svelte:110` 对 `color` 做 140ms 过渡**
  - motion-2 技术约束#2 只允许 `transform/opacity/filter/mask-image`；该处虽然已由 `prefers-reduced-motion`（约 :128-131）关闭，但正常态仍对颜色属性做 transition。建议改为颜色直接切换或使用叠加层 opacity。
  - 已核对：`TextShimmer` 用 `background-position`（motion-2 明确指定 `background-clip` 方案）；`BlurText` 用 `filter: blur`；`BorderTrail` 用 `transform: rotate` + `mask-composite`；`SpotlightCard`/`AnimatedList`/`TransitionPanel`/`SlidingNumber` 只用 opacity/transform/filter；未出现 WebGL、第三方动画库、彩虹/电光/星轨或 `@html`。
  - 每个原语均有 `aria-*`/role 与 `prefers-reduced-motion` 覆盖；`CountUp`/`SlidingNumber` 用 `role="img"` + 完整 `aria-label`，`ScrollProgress` 带 `progressbar` 与 `aria-valuenow`。测试覆盖渲染、减少动效与无障碍状态（见下方复跑）。
  - `FootprintsView.svelte` 未接入 CountUp（Z8 在 STATUS 说明：统计数字实际位于 `InsightsPane.svelte`/`AnalyticsView.svelte`，不在其可写范围）；不算缺陷，记为可跟进项。

### Z4（备考极简添加）

- **[P1][Z1/Core] 旧控制块兼容回退缺失，导致 2 条既有用例失败（需早晨处理）**
  - `ExamPrepView.test.ts` 的 `edits an outline from natural chat...`、`reuses the same multi-course outline version after an assistant-message save failure` 仍模拟旧输出 `[[梳理考点:...]]` / `[[学习工具:{"tool":"outline"...}]]`。Z1 把 CompanionPanel 接到 Ice 运行时后，旧控制块被当作能力名 `outline` 执行并返回 `unknown capability`，考点梳理没有生成。
  - 归属：核心兼容回退/桥接（C1）与 Z1 接入；Z4 未改 core/CompanionPanel。按计划“原生 tool_calls 优先 + 兼容回退”“旧 agent 最小桥接”，应映射旧工具/控制块，或由总指挥确认迁移这两条既有断言。
- **[P2→已解决][Z1/Z4] `ExamPrepView.newuser.test.ts` 1 条品牌断言过时**
  - Z1 确认旧标题统一为 Ice 后，Z4 已在自有测试文件中更新为验证点击「问 AI」后 `.companion` 打开、含 Ice 身份、输入可用、发送启用、收起卸载，并保留原空状态/加题/诊断覆盖；复跑 8/8 通过。五文件合并结果更新为 **41 项 39 通过 / 2 失败**（剩余 2 条为旧控制块兼容问题）。
- **[P2→已解决][Z4] 共享 `QuickExamForm` 说明文案导致既有 `CourseExamCard.test.ts` 失败**
  - Z4 已恢复兼容句「创建后会直接进入这场考试的计划。范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。」；`CourseExamCard.test.ts` 3/3 通过。
- **[P2→已解决][Z4] 自动补全考试名称后旧 `titleError` 不清除**
  - Z4 已在自动建议合法标题时清除 `titleError` 与 `aria-invalid`，并新增测试覆盖；复跑通过。
- **[P2→已解决][Z4] 打开表单/进入编辑/确认删除时键盘焦点丢失**
  - Z4 已补打开/编辑自动聚焦标题、取消/保存归还焦点、删除确认聚焦取消并归还、阶段快捷按钮 `aria-current`、名称/日期 `required`/`aria-required` 与课程 `aria-required`；复跑 `npm run check` 0 errors / 0 warnings。
- **Z4 修复后复跑结果**：`src/components/exam`、`ExamPrepView.home/newuser`、`CourseExamCard` 共 **6 文件 37/37 通过**；`ExamPrepView.test.ts` **11/13**（剩余 2 条为上述旧控制块兼容 P1）。
- **[P2][既有代码，非 Z4 引入] 考点梳理进度条动画修改布局属性且不受减少动效覆盖**
  - `src/views/ExamPrepView.svelte:1543`（HEAD 原第 1191 行已存在）：`.outline-progress-fill { transition: width 180ms ease; }` 对 `width` 做过渡，motion-2 禁止修改布局属性，硬编码 180ms 不随 `--duration-fast: 0ms` 在 `prefers-reduced-motion` 下关闭。建议改为 `transform: scaleX()` + `transform-origin: left`；因非 Z4 新引入，记为既有问题跟进。
  - **[P3]** `ExamPrepView.svelte:1479` 对 `border-color/background-color`、`QuickExamForm.svelte:383-386` 对 `background-color/border-color/color` 做过渡（使用 `--duration-fast`，减少动效下为 0），超出 motion-2 属性白名单。
  - **[P3]** 表单名称/日期/课程未标 `required`/`aria-required`；无课程时课程错误无可聚焦按钮；`ExamPrepView.svelte:1383-1394` 阶段快捷按钮缺 `aria-current`/`aria-pressed`；375px 下 hero 课程 chip 无 `max-width/overflow-wrap` 可能溢出；详情页删除仍一键执行（首页已两步确认）；`OutlineDiff.svelte`/`outlineDiff.ts` 为工作区未跟踪依赖（非 Z4 新引入，提交时需确认一并纳入）。
- 已核对：Z4 只改 `ExamPrepView.svelte`、`QuickExamForm.svelte` 及自有测试/新增 `examForm.ts`；未发现 `{@html}`/`innerHTML`/WebGL/外部请求；`createExamPlan`/`updateExamPlan`/`deleteExamPlan` 走公开导出；表单有 `aria-invalid`/`role=alert`/`aria-pressed`/焦点处理；未发现越界改动（`ExamMaterials.svelte` 的既有改动非 Z4 所做）。

### Z6（记忆与行为数据管理 UI）

只读复核结论：未发现 P0/P1；存在 P2 6 项、P3 7 项，主要涉及清除范围、失败回执、敏感内容与确认框焦点。

- **[P2][Z6] 清除范围可能误伤其他课程，文案与实际不一致**
  - `MemoryDataPanel.svelte:62,92-105,144-167,392-405`：`mode="space"` 时 `fixedSpaceId` 只过滤展示，清除仍调用无参 `clearJournal()`，会清掉全部课程的行为事件/摘要/候选/冲突/批次；`footprints` 模式下 `dataScope='all'` 但选项写“当前课程范围内的长期记忆”，确认句未写明“全部课程”。建议使用 core 已有范围过滤 `clearIceMemoryData({ spaceId, kind, from, to })` 或在 UI 明确显示作用范围与数量。
- **[P2][Z6/Core] 删除长期记忆后，Ice 整理冲突残留且无法解决**
  - `MemoryDataPanel.svelte:158-167`、`MemoryCenter.svelte:502-513,1018-1119`：忘记/清除长期记忆只调用 `deleteMemory`，不清 Ice journal 中引用该 `existingMemoryId` 的冲突；冲突页仍显示（原记忆为未知状态），`resolveIceMemoryConflict` 因 `!old` 对所有处理方式报“记忆已变化”，UI 内无法解决。建议 core 删除记忆时清理关联冲突，UI 过滤/标记失效冲突并给清理入口。
- **[P2][Z6] 忽略 `deleteMemory` 返回 `false` / 更新类返回 `undefined`，可能伪报成功**
  - `MemoryDataPanel.svelte:155-181`、`MemoryCenter.svelte:347-363,461-513`：清除流程即使 `deleteMemory` 返回 `false` 仍累加 `deleted` 并提示“已清除”；单条忘记/编辑/确认因 `runAction` 不检查返回值一律显示成功。建议把 `false`/`undefined` 视为失败并刷新真实状态。
- **[P2][Core/Z6] 敏感内容手动新增/编辑后从 UI 消失，仍可能进入 AI 上下文**
  - `MemoryCenter.svelte:412-448,461-474`；core `src/lib/ice/memory.ts` 的 `safeMemory` 会过滤 URL/邮箱/11 位以上数字/`sk-`/密码/密钥等模式，但 `createMemory`/`updateMemory` 不拒绝，`buildMemoryPromptContext` 也未统一过滤。用户看到“已保存”后条目消失且无法管理，存在敏感信息进入模型风险。建议 core 统一过滤并在 UI 提交前提示/拒绝。
- **[P2][Z6] 无障碍：清除确认框与忘记/编辑焦点管理缺失**
  - `MemoryDataPanel.svelte:406-430`、`MemoryCenter.svelte:827-841,1232-1269,1293-1354`：`role="alertdialog"` 内联插入后不移动焦点、无 `aria-modal`/描述关联/Escape；忘记确认与进入编辑时移除焦点按钮而未转移；`tablist` 无方向键/roving tabindex。建议打开时聚焦确认按钮/容器、关闭恢复触发按钮，并补键盘支持。
- **[P2][Z6/Core] 未消费 `rejectIceMemoryCandidate`，NEEDS/STATUS 的“能力边界”描述与当前 core 不符**
  - `src/components/memory/api.ts:1-48`、`NEEDS-z6.md:8-27`、`STATUS-zcode-z6.md:61`：`rejectIceMemoryCandidate` 已公开导出但适配层/UI 未使用，整理候选只能整批撤销；`clearIceMemoryData` 已支持过滤参数，但 UI/NEEDS 仍称仅支持全部清除；“不广播 onMemoryChanged”也不完全准确。建议接入 `rejectIceMemoryCandidate` 与范围清除，并同步修正文档；同时请 core 把 `resolveIceMemoryConflict` 补入 CONTRACT.md。
- **[P3]** `MemoryToggle.svelte:49` 对 `background-color/border-color` 做过渡（超 motion-2 白名单，已有减少动效覆盖）；`memoryView.ts:193-212` 下载异常被吞却提示“已导出”；`MemoryCenter.svelte:1393-1404`/`MemoryDataPanel.svelte:495-506` 长课程名 `.chip` 使用 `nowrap` 可能 375px 溢出；卸载后异步回调/切换课程瞬时状态残留；`dismissedDetected` 仅内存导致“忽略”重挂载重现；`MemoryCenter.svelte:75` 默认 `confirmed`，提炼候选后不自动切页（较旧版候选优先有回归感）；`memoryView.ts:104-107` 本地复制 `isMemoryLocked` 有漂移风险、未知 event category 可能抛错；测试未覆盖订阅刷新/失败回执/范围清除等。
- 已核对：Z6 只改自有文件、未 deep import 私有模块；`api.ts` 真实走公开导出，无 core 时显示不可用空态；无 `{@html}`/`innerHTML`/网络请求/WebGL；保留 `MemoriesPane`/`MemoryTab` 旧 props；基础 aria/role/reduced-motion 覆盖存在。

### Z1（Ice Chat / 角色占位 / 输出动画）

只读复核结论：未发现 P0；1 项 P1（与 Core 共同导致旧控制块回归）、2 项 P2、若干 P3；文件边界、既有功能保留、单请求/无双写、状态机事件驱动、安全与基本无障碍均已核对。

- **[P1][Z1+Core→Z4] 旧控制块回归（同 Z4/Core 条目）**
  - `CompanionPanel.svelte:954-972` 以 `iceContext ? {ice:...} : {}` 判断，但 `getIcePageContext()` 永远返回默认快照 `{page:'ice',route:'#/ice'}`，导致所有请求始终走 Ice 分支，旧 runner 不再执行；`compatibility()` 不识别 `[[梳理考点:...]]`、不映射旧 `outline` 工具名。Z1 `STATUS` 中“未取到上下文时保留原调用行为”与实际不符。建议 Core 补旧控制块/旧工具名桥接（或回退旧 runner），Z1 仅在 Z2 发布真实页面上下文时传 `ice`（排除默认 `page:'ice'`/`route:'#/ice'` 或加显式就绪标志）。
- **[P2][Z1] Ice 最后一步失败但 `sendChatMessageStream` resolve 时，头像被覆盖为成功**
  - `CompanionPanel.svelte:943-953,1012-1065`、`chat-store.ts:1287-1288`、`ice/turn.ts:76`：core 在部分失败时可能正常 resolve；`handleIceEvent` 先把头像置 `error`，`finally` 因 `completed=true` 又发 `success` 覆盖为 `done`，且无错误提示/重试入口。建议记录本轮终态（error/cancelled/done.result.ok===false），`finally` 仅在无失败终态时成功，并给出明确失败提示/重试。
- **[P2][Z1] `IceGenerationProgress` 的 `aria-live` 包住流式正文，嵌套 TextShimmer live region 导致读屏重复打断**
  - `IceGenerationProgress.svelte:59-68,84,101-104`、`motion/TextShimmer.svelte:38-40`：根元素 active 时 `role="group"` + `aria-live="polite"`，SafeMarkdown 流式正文位于其内，每个 delta 可能被读屏重读整段；内部 TextShimmer 又有自己的 status/live。建议仅阶段标题/提示进入单一 live region，流式正文 `aria-live="off"`/`aria-busy`，避免嵌套。
- **[P3]** 新建会话失败时头像停在 `thinking`（`CompanionPanel.svelte:892-914`）；`liveGenerationPhase` 启发式与真实阶段/头像不一致且终态未在面板渲染（`iceProgress.ts:49-58`、`CompanionPanel.svelte:251-259,1526-1547`）；步骤/工具事件增长时未触发接近底部的自动跟随（只 `onDelta`/结束触发，`:943-1010`）；`isNavigationStep` 遗漏 `review.open_review`/`library.open_article`/`settings.open_section` 且把 `ui.toast`/`ui.highlight` 当导航（`iceAvatarMachine.ts:49-57`）；`IceGenerationProgress.svelte:278,349-358` 骨架 shimmer 用 `background-position`（非 TextShimmer 例外）、`IceAvatar.svelte:95-98`/`CompanionPanel.svelte:1760-1762` 过渡 `color/border-color/background-color/box-shadow` 超出 motion-2 白名单（有减少动效覆盖）；`CompanionPanel.svelte:1549,1554` 普通 div 带 `aria-label` 无 role；复制原始 `msg.content` 可能含隐藏建议行（`:1507`）；`IceToolSteps` 的 `failedCount` 含 cancelled 但汇总写“未完成”；上下文提示仍为“AI 会参考：…”（已记录 NEEDS-z1）。
- 已核对：复跑 P0 5 文件 59 项、Coach 3 文件 34 项通过；Z1 文件未越界/未改 lib/motion/EnglishView；无 `{@html}`/`innerHTML`/外网/WebGL；保留历史/引用/回忆/结果卡/停止重试撤回/语音附件/Coach 卡片；只发一次请求，无双写；状态机纯函数事件驱动。

### Z3（阅读器连续滚动 / 方向语义 / 紧凑悬浮条）

只读复核结论：未发现 P0；发现 1 项 P1、4 项 P2、10 项 P3；主 PDF 视图的虚拟化/方向语义/恢复、既有 PDF 满视口与 WASM 资源、无障碍基础与 motion 约束均已核对；Z7 复跑 reader 定向测试 **10 文件 56 项通过**。

- **[P1][Z3] 对齐双栏视图里的源 PDF 失去滚动容器高度，虚拟化/页码联动失效**
  - `ReaderView.svelte:4674-4677,5944-5957,6894-6899`、`PdfCanvasReader.svelte:1077-1087,1180-1189,454-489,167-175,694-721`：只有 `viewMode === 'pdf'` 时 `.pdf-stage` 有固定高度；`aligned-split` 下 `.pdf-stage` 为自动高度，`.pdf-reader-shell { height:100% }` 退化为内容高度，`.pdf-viewport` 被完整连续流撑开。结果 `containerHeight` 等于整篇高度、所有页一次挂载（虚拟化失效），viewport 无内部滚动且 `maxY=0`，`jumpToPage` 无法滚动、`syncFromScroll` 把 `currentPage` 改写成中间页。建议给 `.aligned-split .pdf-stage` 明确高度（`calc(var(--reader-room) - ...)`、`min-height:0`、`overflow:hidden`）或组件内 `max-height` 兜底，并补对齐视图 + PDF 集成测试。
- **[P2][Z3] PDF 横向手势在首页/末页会跳回当前页页顶**
  - `PdfCanvasReader.svelte:788-790,805-817`、`ReaderView.svelte:2001-2013,5012-5013`：横向滚轮/触摸直接调 `onNextPage/onPrevPage`，无边界判断；越界钳制后仍 `pdfJumpToken += 1`。建议先判断 `page>1` / `page<pageCount` 并补边界测试。
- **[P2][Z3] 页高异构的 PDF 进度恢复可能落到错误页**
  - `PdfCanvasReader.svelte:550-563,149-151,589-625,643-681,738-755`：恢复前未知页都用第 1 页尺寸估算，之后只懒取当前窗口 ±2 页真实尺寸，锚点保持最初估算结果不会按原 `progress` 重收敛。封面/扫描页/横竖混排时偏差大。建议恢复前按 `progress × 页数` 预取附近尺寸，或在实测尺寸到达后重新解析进度至稳定。
- **[P2][Z3] 文本视图横向滚轮/触摸绑定整棵 `.reader-page`，会劫持面板与控件**
  - `ReaderView.svelte:3944-3947,653-702`：`handleReaderWheel` / `handleTextTouchStart/End` 未检查事件目标，在右侧问答、目录、字号/宽度滑块、GlassSlider、选区工具条、代码块等横向区域会 `preventDefault` 并触发翻页/切章。建议仅阅读正文/主栏目标响应，排除 `input`、`button`、`[role=slider]`、面板/聊天/代码块等。
- **[P2][Z3] 自动收隐/唤醒会导致键盘焦点丢失**
  - `ReaderView.svelte:623-633,943-948,3959-3972`、`FloatingPageBar.svelte:247-272`、`PdfCanvasReader.svelte:862`：`isChromeControl` 未含 `.pdf-zoom-capsule`，自动折叠不看焦点位置，缩放按钮获焦后滚动会卸载胶囊；`chrome-dot` 点击后自身卸载；休眠翻页条获焦唤醒时 `sleeping-pill` 被替换，焦点回 `body`。建议把缩放胶囊纳入固定判断、焦点在内时不折叠、唤醒时保留/转移焦点。
- **[P2][Z3] `Shift+左右键` 被方向键翻页逻辑拦截**
  - `ReaderView.svelte:3586-3619`：`readingKeysAllowed` 未排除 `e.shiftKey`，文本/PDF 中非键盘查词模式下 Shift+方向键本应扩展选区/移动光标，却被 `preventDefault` 并翻页。建议检查 `shiftKey`（或仅在无活动选区时接管）。
- **[P3]** 分页文本恢复后页码条可能未同步（`ReaderView.svelte:2768-2776,2354-2365,2418-2453`，建议恢复后主动 `syncFromTextScroll()`）；文本查词未调用 `wakeChrome()`（`:3278-3348`，与 STATUS 描述不符）；悬停翻页条未固定 chrome（`:578-592`、`FloatingPageBar.svelte:238-243`，鼠标停留滚动会休眠且不再次 pointerenter）；目录/练习跳转未标记程序化滚动（`:2155-2170,3518-3527`，平滑滚动可能触发收隐）；`pageCount > pdfNumPages` 时总页数用 `max` 但子组件按实际钳制且不回传（`:1378-1384`、`PdfCanvasReader.svelte:694-721`）；PDF 缩放快捷键未避开 `dialog[open]`（`PdfCanvasReader.svelte:830-844`）；`FloatingPageBar` 重复 resize 监听（`:79-87,110-116`）且休眠改 `padding`/替换 DOM（`:389-393`）；键盘查词模式无法用 Esc 退出（`ReaderView.svelte:3374-3461,3570-3667`，提示写 Esc 关闭）；`PdfPageCanvas` 选区 rAF 未在卸载/取消时 `cancelAnimationFrame`（`:85-100`）；测试未覆盖异构页高、边界滑动、Shift+方向键、焦点保持、对齐双栏布局。
- 已核对：Z3 只改自有文件，未改 core/motion/其他视图；无 `{@html}`/`innerHTML`/外网/WebGL；`ReaderProgress` 用 Z8 `ScrollProgress`（transform: scaleX + progressbar/aria-valuenow）；新增过渡仅 opacity/transform 且有 reduced-motion；主 PDF 满视口/WASM 绝对 URL/pdf.js 懒加载/滚动条/查词/TTS 保留；真实浏览器大 PDF 手感与真实 pdf.js worker/WASM 仍未验证。

### Z2（根级 Ice 宿主 / 路由 / 页面上下文）

只读复核结论：发现 **1 个 P0、1 个 P1、7 个 P2、9 个 P3**；Z7 已复跑 Z2 定向 **8 文件 67/67**，`npm run check` **0/0**，但现有 happy-dom 测试不覆盖真实指针命中与真实组件挂载。

- **[P0][Z2，必须在真实浏览器验收前修复] 悬浮球、步骤胶囊、授权确认卡无法接收指针事件，点击会穿透底层页面**
  - `IceHost.svelte:631,647,703,734,747`、`IceOrb.svelte:209-229,327-347`、`IceAuthorizationCard.svelte:172-186,248-270`：`.ice-host { pointer-events: none; }` 被继承；只有 `.ice-panel-shell`、`.ice-coach-chip`、`.ice-toast` 显式设了 `pointer-events: auto`；`.ice-orb`、`.ice-step-pill`、`.ice-auth-layer`/backdrop/card 均未恢复 auto。Z7 已核实源码。真实浏览器中悬浮球无法点击/拖动，确认卡“允许/拒绝/遮罩”无法点击且点击穿透到底层页面；`IceHost.test.ts` 用 `.click()`/手动 dispatchEvent，无法发现。
  - 最小修复：给 `.ice-orb`、`.ice-step-pill`、`.ice-auth-layer`（含 backdrop/card）加 `pointer-events: auto`，确认卡全屏拦截；补真实浏览器命中/指针验证。
- **[P1][Z2] 根级 Ice 面板未绑定页面实体与授权范围，课程/复习页整轮可能被拒**
  - `IceHost.svelte:554-560`、`CompanionPanel.svelte:938-972`、`chat-store.ts:1014-1017,1271-1275`、`ice/turn.ts:58`、`ice/host/pageContext.ts:70-72`：根级 `CompanionPanel` 只传 title/sessionTitle/emptyHint/onClose/onGoSettings，未传 `spaceId/lessonId/examPlanId/articleId/selection/allowedSpaceIds`；`chat-store` 的 scope 不读取 `ice.context`，最终为空数组；在 `space-detail`/`review` 等有 `context.spaceId` 页面会触发 `runBoundIceTurn`“页面不在当前授权范围”直接拒绝，课堂/备考多数工具也因允许范围为空被拒。建议从当前路由/上下文传实体/范围（课堂至少传 lessonId），core 同步修复空 allowedSpaceIds 覆盖 context.spaceId（见 Core P2）。
- **[P2][Z2] 带空格/特殊字符的 `search` 导航被误判为未到达目标页面**
  - `effectQueue.ts:261,340-346,376-378`、`navigation.ts:278-290,353-356`：`encodeURIComponent` 与 App 从 `URLSearchParams` 重建的 hash（空格 `+`、特殊字符编码差异）不同，`pageMatches` 字符串全等失败；建议解析规范化后比较或统一用 `URLSearchParams` 构造，并补 `parseAppHash` 集成测试。
- **[P2][Z2/Z5] 已在 `#/reading` 时按 section 导航，回执成功但真实页面仍停在旧 tab**
  - `App.svelte:894-903,1459-1467`、`ReadingHomeView.svelte:54-73`、`HostHarness.svelte:46-55`、`effectQueue.ts:340-351`：组件只在初始化读 `initialTab`/hash；同路由 hash 变化不重挂载，App route 更新后 `getFreshContext()` 报告新 tab 使回执成功，真实组件 tab 未变；浏览器前进/后退同类问题（NEEDS-z2 #3）；`HostHarness` 却主动同步 readingTab 掩盖真实行为。建议 key 重挂载或组件监听 hashchange，回执校验真实 `aria-selected`/可见面板，并用真实 ReadingHomeView 集成测试。
- **[P2][Z2] 英语 Coach 会话 handoff 同路由不生效却回执成功，失败会残留陈旧 handoff**
  - `App.svelte:800-824`、`effectQueue.ts:336-351`、`EnglishView.svelte:335-337,396-447`：`prepareIceNavigation` 无条件写 sessionStorage handoff，EnglishView 只在 onMount 消费一次；已在 `#/english` 时导航同路由不会重挂载，handoff 不生效但 `pageMatches` 通过；回执在异步 boot 完成前即成功；导航失败/中止会残留 handoff。建议支持 hash/prop 变化消费或 key/参数重挂载，仅成功后写 handoff、失败清理，回执校验实际会话打开结果。
- **[P2][Z2] 课堂/备考/阅读页同时存在侧边对话面板与根级 Ice 球/面板，形成双入口/双面板**
  - `App.svelte:1885,1201-1205`、`LessonView.svelte:1083`、`ExamPrepView.svelte:1279`、`ReaderView.svelte:1195`、`IceHost.svelte:581-593`：根级 orb 在所有非 Coach 路由常驻，页面自身侧边面板保留；Ctrl+J 只切换页面侧边面板，点 orb 打开根面板，两者可同时展开且可能布局重叠、会话/范围不一致。建议明确策略（有侧边伴学的页面 orb 打开页面伴学或隐藏根 orb，或统一面板），至少在 NEEDS/STATUS 记录。
- **[P2][Z2] 懒加载失败降级缺口：阅读路由与英语双包；英语 Coach 被 LibraryView 失败拖累**
  - `App.svelte:495-537,539-620,752-759,1459-1471,1592-1598`：`preloadView` 无 catch；ReadingHomeView/EnglishView chunk 失败时路由不提交且无重试 UI；`isViewLoaded` 要求 `LoadedEnglish && LoadedLibrary`，`preloadView('english')` 用 `Promise.all`，LibraryView 失败会阻止 Coach 显示。建议增加加载失败状态/重试，将 Coach 与英语阅读拆成独立懒加载单元。
- **[P2][Z2] `open_ice` 等动作在面板未加载/加载失败时仍返回成功**
  - `IceHost.svelte:157-165,288-307,378-386`：`open_ice` 调用 `openPanelManually()` 后立即 `{ok:true,visible:true}`，面板异步加载失败只在 UI 显示错误；`performElementEffect` focus 未验证 `document.activeElement` 实际变化。建议等待加载/可见后返回，失败 `{ok:false}`。
- **[P2][Z2] 选区采集范围偏宽，可能带入侧边私有文本或未排除的可编辑区域**
  - `pageContext.ts:180-196`：`document.getSelection()` 取自整个文档，不限于 `.main-area`；排除条件仅匹配 `input, textarea, [contenteditable="true"]`，未覆盖 `contenteditable=""`/`plaintext-only`/select 等。建议限定主内容区或可配置，扩展排除 `[contenteditable]:not([contenteditable="false"])` 与表单控件，并在 UI 明示选区会发送给模型。
- **[P3]** `IceOrb.svelte:228-229` 过渡 `top` 布局属性及颜色/阴影、`IceHost.svelte:704,768-777,347` coach chip 颜色/阴影过渡且无 reduced-motion、高亮 keyframes 动画 `box-shadow`、`scrollIntoView({behavior:'smooth'})` 未尊重减少动效；英语 Coach 路由按 Esc 会命中隐藏根面板并吞事件（`IceHost.svelte:515-528`）；打开面板不移动焦点、关闭不归还 orb、步骤胶囊打开后焦点丢失/aria-hidden 内焦点（`:542-579,288-307`）；页面上下文缺 pending/wordbookId/footprints spaceId（`App.svelte:1885`、`pageContext.ts:86-104`）；Z5 组件中阅读/英语链接仍指向 `#/english` 现在落入 Coach 而非英语阅读（`ReadingHomeView.svelte:113`、`ReadingShelf.svelte:226,240`、`ReadingImport.svelte:423`、`routes.ts:60-64,141-142`）；移动端 `.ice-panel-shell.is-left/.is-right` 优先级覆盖媒体查询，375px 宽约 279px（`IceHost.svelte:653-658,780-791`）；步骤计数含失败步、卸载 pending 授权未 settle（`:237-271,530-538`）；`App.svelte:2387-2388` 的 `.compact-top` 从 sticky 改 relative 未在 STATUS 说明；旧控制块回归未在 NEEDS-z2 记录（归 Core/Z1，见 P1）。
- 已核对：Z2 只改 App/companionPref/companionHotkey/新建 ice/host/** 及自有状态；未改 lib/views/navigation/Z1 文件/配置；navigate 只走冻结语义目标与参数白名单，无任意 URL；串行队列/取消/超时/失败继续/toast 纯文本/确认卡等待真实 Promise 逻辑存在；无 `{@html}`/`innerHTML`/外网/WebGL；页面上下文主体映射、选区防抖、可见条目、确认 pending、aria/键盘/减少动效基础存在；英语 Coach 路由不渲染普通 Ice 球；旧 `#/library` 兼容与 `#/reading` 冷启动 tab 存在。
- **测试覆盖风险**：`IceHost.test.ts` 用 `.click()`/手动事件与 PanelStub/HostHarness，无法发现 P0 pointer-events、真实 ReadingHomeView tab 不跟随、真实 App 懒加载/Coach handoff；`effectQueue.test.ts` 未覆盖 search 规范化差异。

### Codex / Core 复核

只读复核结论：未发现 P0 阻断（未发现直接读密钥、执行脚本或绕过文件授权路径）；发现 2 个 P1、3 个 P2、4 个 P3。

- **[P1][Core/Z1] 旧控制块/旧工具名兼容回退缺失，既有备考流程被打断**
  - `src/lib/ice/turn.ts:8-18`、`src/lib/chat-store.ts:1267-1276`、`src/components/CompanionPanel.svelte:954-972`、`src/lib/ice/context.ts:4-20`：`compatibility()` 只识别 `{"toolCalls":...}` 与 `[[学习工具:...]]`，不识别旧 `[[梳理考点:...]]`、`[[查资料:...]]`，也不把 `outline` 等旧工具名映射到 Ice 能力；且 `getIcePageContext()` 默认始终存在，Z1 因此始终传 `ice`，旧 Agent 分支不再执行。
  - 影响与 Z4 的 2 条既有用例一致：考点梳理无法生成。建议兼容层映射旧前缀/旧工具名，或在 Ice 上下文真正挂载前保留旧 Agent 分支，并补回归测试。
- **[P1][Core] `allowedSpaceIds` 为空时 `exam.create_plan` 可写入任意现有课程**
  - `src/lib/ice/gateway.ts:106-113`（第 112 行 `if (allowed.length && !ids.every(scoped))`）、`src/lib/ice/manifest.ts:73`：无课程上下文（`allowedSpaceIds=[]`）时跳过归属校验，而 `exam.create_plan` 无授权请求，只要求 `spaceIds` 存在即可建任意已有课程。建议 `allowed` 为空时拒绝创建或要求宿主显式传入用户选定 `spaceIds`，补 `allowedSpaceIds: []` 测试。
- **[P2][Core] `chat-store` 空 `scope` 覆盖 `scopeOptions` 默认值，且显式 `allowedSpaceIds` 可能被覆盖**
  - `src/lib/chat-store.ts:1271-1275`、`src/lib/ice/turn.ts:58`：会话未绑定 `spaceId`、页面上下文有 `spaceId` 且调用方只传 `ice.context` 时，`scope=[]` 导致 `runBoundIceTurn` 第 58 行以“页面不在当前授权范围”拒绝整轮；此外显式 `allowedSpaceIds` 被 `plan.spaceIds` 或 `[spaceId]` 覆盖。建议无 plan/session spaceId 时从 `pageContext.spaceId` 推导、与显式授权合并，并补 CONTRACT 示例调用测试。
- **[P2][Core] 每日推送“公开 HTTPS”校验仅检查域名字符串，存在私有地址/SSRF 边角**
  - `src/lib/ice/bookshelf.ts:11-18,72-79`：拒绝 HTTP、凭据、端口及部分本地后缀，但不检查 DNS 解析结果/保留地址（如 `127.0.0.1.nip.io`、`localtest.me`、内部 `.corp`），浏览器 `fetch` 仍可能向内网发请求（读取多受 CORS/CSP 限制）。建议拦截解析后保留地址或采用明确公开域名策略，并补私有地址/DNS rebinding 测试，继续保留 `redirect:'error'`、`credentials:'omit'`。
- **[P2][Core] 工具失败后最终答复可能被后续成功步骤“洗成成功”，失败后的流式文本被静默丢弃**
  - `src/lib/ice/turn.ts:74-78`、`src/lib/ice/runtime.ts:102-107`：`runBoundIceTurn` 只用最后一个 step 是否失败决定最终答复；若“失败写工具 → 成功读工具 → 声称已成功”，最终仍 `ok:true`。`runtime` 在上一步失败后抑制后续文本 delta。建议本轮记录所有失败写操作，最终答复含失败写时强制带失败原因/返回错误，并补“失败写→成功读→最终文本”回归测试。
- **[P3]** 错误码超出 CONTRACT 枚举（`ai-error`/`timeout`/`no-ai`/`invalid-action`/`prompt-injection`/`step_limit`/`execution_failed`/`conflict` 等）；Coach 多轮工具调用后最终文本不再走兼容 `onDelta` 流式回调（只影响流式反馈）；Coach 旧路径仍用自然语言正则作为部分读取/保存门禁；`confirmIceMemory`/`keep_both` 未再次过滤敏感文本；FINAL-codex 的 738/738 定向命令未含已失败的 `ExamPrepView.test.ts`，不应视为视图集成通过。
- 已核对：core 改动集中在 `src/lib/**` 与夜间目录，未改依赖/构建配置/旧报告；CONTRACT 接口均在 `index.ts` 导出且 `ICE_CAPABILITY_NAMES` 96 项；文件 grant 绑定会话/操作/路径/内容/过期，拒绝不执行写入，无 shell/脚本；未知能力返回 `not_supported`；每日推送默认关闭、拒绝 HTTP/凭据/查询/重定向、按 URL/正文哈希去重；记忆正常写入过滤敏感文本、总开关关闭停止记录/整理/AI 读取、锁定禁止更新遗忘、范围清理支持；真实 FileSystemDirectoryHandle、桌面/真实模型与全量浏览器走查仍未验证。

## 验证命令与结果

- **Z5 定向测试（Z7 复跑，03:09）**：
  `npx vitest run src/views/LibraryView.test.ts src/views/ReadingHomeView.test.ts src/views/TodayView.test.ts src/components/reading/DailyPushPanel.test.ts src/components/reading/TodayReadingEntry.test.ts --maxWorkers=2 --minWorkers=1`
  结果：**5 files passed / 18 tests passed**（耗时约 7.4s）。`LibraryView.test.ts` 出现既有 `127.0.0.1:3000 ECONNREFUSED` stderr（样例文章本地连接失败），不影响通过。
- **Z4 定向测试（Z7 复跑，03:12；Z4 修复后其自测，03:30）**：
  Z7 复跑 `src/components/exam src/views/ExamPrepView.home.test.ts`：**4 files passed / 24 tests passed**（QuickExamForm 9、examForm 4、home 7、ExamPractice.questionSet 4）。
  Z4 修复后自测 `src/components/exam src/views/ExamPrepView.home.test.ts src/views/ExamPrepView.newuser.test.ts src/components/spaces/CourseExamCard.test.ts`：**6 files passed / 37 tests passed**（QuickExamForm 11、examForm 4、ExamPractice.questionSet 4、home 7、newuser 8、CourseExamCard 3）；`ExamPrepView.test.ts` 单独 **11/13**（2 条旧控制块兼容失败）。
- **Z1 定向测试（Z7 复跑，03:18）**：
  `npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` → **5 files passed / 59 tests passed**。
  `npx vitest run src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` → **3 files passed / 34 tests passed**。
- **Z6 定向测试（Z7 复跑，03:13）**：
  `npx vitest run src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts --maxWorkers=2 --minWorkers=1`
  结果：**3 files passed / 25 tests passed**。
- **Z3 定向测试（Z7 复跑，03:24）**：
  `npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot`
  结果：**10 files passed / 56 tests passed**；出现既有 `127.0.0.1:3000 ECONNREFUSED` stderr（样例文章本地连接失败），不影响通过。
- **Z2 定向测试（Z7 复跑，03:38）**：
  `npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot`
  结果：**8 files passed / 67 tests passed**。
- **最终全树类型检查（Z7 实跑，03:38）**：
  `npm run check` → 退出码 0，**`svelte-check found 0 errors and 0 warnings`**（注意：类型/定向测试通过不等于真实浏览器命中与路由交互已验证，见上文 P0/P1/P2）。
- **Z8 定向测试（Z7 复跑，03:10）**：
  `npx vitest run src/components/motion --maxWorkers=2 --minWorkers=1`
  结果：**10 files passed / 30 tests passed**（耗时约 7.5s）。
- **Z5 npm run check（引用 Z5 记录，待 Z7 最终复跑）**：03:05 全树 0 errors / 0 warnings；03:07 受其他工作流并行改动影响出现 `IceAvatar.test.ts` 2 errors 与 `PdfCanvasReader.svelte:119` 1 warning。
- **Z8 svelte-check（引用 Z8 记录，待 Z7 最终复跑）**：`src/components/motion` 无 ERROR/WARNING；全树当时 13 errors / 21 warnings 均在其他工作流文件（`MemoryDataPanel.svelte`、`QuickExamForm.test.ts` 等，仍在改动中）。
- 全量 `npm test` / `npm run build` / 500 项浏览器走查按夜间计划未运行。
