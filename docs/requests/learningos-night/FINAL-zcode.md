# LearningOS 夜间改造 ZCode UI 最终报告（FINAL-zcode）

- 日期：2026-12-22
- 范围：Z1–Z8 UI/体验工作流 + Z7 只读 QA + lead 汇总
- 配套文件：[QA.md](QA.md)、[ISSUES-zcode.md](ISSUES-zcode.md)、各 `STATUS-zcode-z*.md` / `NEEDS-z*.md`、Codex `CONTRACT.md` / `FINAL-codex.md`

## 1. 总体结论

- 8 个 UI 工作流均已落盘并完成自身定向验证；Z7 最终实跑 `npm run check` 为 **0 errors / 0 warnings**（退出码 0）。
- 定向测试全部通过：Z1 **59/59 + 34/34**、Z2 **67/67**、Z3 **56/56**、Z4 **37/37**、Z5 **18/18**、Z6 **25/25**、Z8 **30/30**。
- **尚不具备直接合并/发布条件**：
  - Z2 只读复核发现 **P0**：根级 Ice 宿主 `pointer-events: none` 被悬浮球/步骤胶囊/授权确认卡继承，真实浏览器中无法点击/拖动且点击穿透（Z7 已核实源码）；
  - Core/Z1 旧控制块兼容缺失，`ExamPrepView.test.ts` 仍 **11/13**（2 条既有旧协议用例失败）；
  - Core `allowedSpaceIds=[]` 时 `exam.create_plan` 归属校验可被绕过；
  - Z2 根级面板未绑定页面实体/授权范围（课程/复习页可能整轮被拒）；Z3 对齐双栏视图下 PDF 容器高度缺失导致虚拟化/页码联动失效。
- 其余 P2/P3 与各工作流 NEEDS 已按归属记录在 [ISSUES-zcode.md](ISSUES-zcode.md) 与 [QA.md](QA.md)。未跑全量 `npm test` / `npm run build` / 500 项浏览器走查，按夜间计划留给早晨总指挥统一验收。

## 2. 并发与协作执行

- 两个 API 池并行，模型统一 `deepseek-v4.1-flash-1214`、最高思考等级；按用户确认口径把主对话计入池并发（每池含主对话/子代理不超过 4）。
- 另一池窗口（与 Claude 共用）：Z1、Z2、Z3、Z8；开工前检查 Claude 无活跃请求（进程存在但 8 秒 CPU 增量 0.062、会话日志停在 02:43、采样期间无写入），其余时间保持共享池上限约束。
- 本窗口（ZCode 专用）：Z4、Z5、Z6 三个子代理 + 主对话承担 Z7 只读 QA；Z5/Z4/Z6 结束后滚动复核与修复。
- 所有子代理严禁继续派生子代理；未执行 git 状态变更、依赖安装、真实密钥读取、外网/真实模型请求。

## 3. 各工作流改动、测试与状态

### Z1｜Ice Chat / 角色占位 / 输出动画（另一池，完成，QA 有发现）

- 改动文件：`src/components/CompanionPanel.svelte`、`CompanionPanel.test.ts`、`ChatWelcome.svelte`、`ChatWelcome.test.ts`；新建 `src/components/ice/avatar/{iceAvatarMachine.ts,IceAvatar.svelte,IceAvatar.test.ts,index.ts}`、`ice/progress/{iceProgress.ts,IceGenerationProgress.svelte,IceGenerationProgress.test.ts,index.ts}`、`ice/chat/{iceSteps.ts,IceStepTrail.svelte,IceToolSteps.svelte,IceCopyButton.svelte,iceChat.test.ts,index.ts}`；可选 P1 Coach 视觉 `CoachComposer.svelte`、`CoachMessage.svelte`、`CoachHome.svelte`、`CoachVisual.test.ts`。
- 完成内容：Ice 标题/欢迎/输入身份，保留历史/引用/回忆/结果卡/停止重试撤回/语音附件；简洁头部与输入区、可折叠工具步骤、复制按钮；IceAvatar 8 状态机与统一 IceGenerationProgress；接近底部才自动跟随滚动；接入 Z8 TextShimmer/AnimatedList/BorderTrail/BlurText；Coach 视觉对齐保留全部卡片与交互、未改 EnglishView。
- 测试：Z7 复跑 `CompanionPanel/ChatWelcome/IceAvatar/IceGenerationProgress/iceChat` **5 文件 59/59**；Coach `CoachVisual/CoachMessage/EnglishView` **3 文件 34/34**；最终 check 0/0。
- QA 发现：P1 旧控制块回归（与 Core 共同导致）；P2 Ice 失败但请求 resolve 时头像被 `finally` 覆盖成 done、`IceGenerationProgress` 嵌套 `aria-live` 包住流式正文；P3 新建会话失败头像停在 thinking、阶段启发式不一致、步骤增长不触发跟随、isNavigationStep 不完整、部分颜色/阴影过渡与复制/aria 细节。
- 状态：完成（P0/P1 需求）；但受 P1 跨工作流回归影响，整体不标为可合并。

### Z2｜根级 Ice 宿主 / 悬浮球 / 路由 / 页面上下文（另一池，完成，QA 发现 P0/P1）

- 改动文件：`src/App.svelte`、`src/components/companionPref.ts`、`src/components/companionHotkey.ts`；新建 `src/components/ice/host/{routes.ts,pageContext.ts,effectQueue.ts,actions.ts,types.ts,liquidAction.ts,IceHost.svelte,IceOrb.svelte,IceAuthorizationCard.svelte,HostHarness.svelte,PanelStub.svelte}` 及 5 个测试文件。
- 完成内容：根级挂载 IceHost（切路由存活、面板收起仅隐藏保留草稿/步骤）；液态玻璃悬浮球可拖/吸附/记忆位置/步骤环；英语 Coach 路由仅显示 Coach 入口；IcePageContext 采集与 effect 串行执行（navigate 语义白名单/等待页面就绪/真实回执、focus/highlight/scroll/open_panel/toast、授权确认卡）；独立阅读 `#/reading` 接入 Z5 `ReadingHomeView`，`#/library` 兼容，`#/english?tab=read` 英语阅读，主导航 6 项。
- 测试：Z7 复跑 `src/components/ice/host + navigation/companionPref/companionHotkey` **8 文件 67/67**；`npm run check` 0/0。
- QA 发现：**P0** `.ice-host` pointer-events none 未在 orb/step-pill/auth-layer 恢复（真实浏览器不可点击/穿透）；**P1** 根级 CompanionPanel 未传 spaceId/lessonId/examPlanId/articleId/selection，chat-store scope 为空导致课程/复习页可能整轮被拒；P2 search 编码回执失败、同路由 reading tab/Coach handoff 假成功、双面板入口、懒加载降级缺口、open_ice 假成功、选区范围过宽；若干 P3。
- 状态：完成自身需求；**P0 修复前不可真实使用**。

### Z3｜阅读器连续滚动 / 方向语义 / 紧凑悬浮条（另一池，完成，QA 发现 P1）

- 改动文件：`src/views/ReaderView.svelte`；`src/components/reader/{PdfCanvasReader.svelte（重写连续滚动+虚拟化）,PdfPageCanvas.svelte,FloatingPageBar.svelte,ReaderProgress.svelte,readerScroll.ts,readerScroll.test.ts,PdfCanvasReader.test.ts,readerViewNight.test.ts,readerViewPdf.test.ts}`。
- 完成内容：PDF 纵向连续滚动 + 视口 ±1 页挂载/±2 页懒取尺寸虚拟化，保留满视口/dpr≥1.5/自绘玻璃滚动条/public/pdfjs 绝对 URL；纵向滚轮/触摸/上下键不翻页，横向滑动/水平滚轮/左右键/按钮才换页；页码/进度与滚动双向同步、返回恢复；文本连续滚动与方向键/分页语义；悬浮工具条自动收隐为圆点/休眠胶囊、悬停/选中/聚焦唤醒、专注模式全隐；顶部 ReaderProgress 复用 Z8 ScrollProgress。
- 测试：Z7 复跑 `src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts` **10 文件 56/56**（含 ReaderChatPanel 14/14）；Z3 最终 check 0/0。
- QA 发现：**P1** 对齐双栏 `.aligned-split .pdf-stage` 无固定高度，虚拟化/页码联动失效；P2 首页/末页横滑回页顶、异构页高恢复偏差、文本视图横向事件劫持面板/滑块、自动收隐/唤醒导致键盘焦点丢失、Shift+左右键被拦截；P3 10 项（恢复页码条、查词唤醒、悬停翻页条、程序化滚动标记、总页数不一致、缩放快捷键避让 dialog、resize 重复监听、键盘查词 Esc、rAF 清理、测试缺口）。
- 状态：完成自身需求；对齐双栏 P1 需修。

### Z4｜备考首页优化与极简添加考试（本窗口，完成；剩 2 条跨工作流旧用例）

- 改动文件：`src/views/ExamPrepView.svelte`；`src/components/exam/QuickExamForm.svelte`；新增 `examForm.ts`、`examForm.test.ts`、`ExamPrepView.home.test.ts`；更新 `QuickExamForm.test.ts`、`ExamPrepView.newuser.test.ts`。
- 完成内容：备考首页显著「添加考试」与简洁空状态、考试卡片倒计时/范围/阶段主操作/编辑/两步确认删除、详情 hero；极简表单名称自动建议 + 日期快捷/自选 + 课程多选默认当前课程 + 类型可选，最少三项调用 `createExamPlan({title,date,spaceIds,kind})` 创建并进入；调用公开 update/delete/query 接口；复核后修复共享文案回归、自动清 `titleError`、打开/编辑/删除焦点、required/aria-required/aria-current；可选接入 Z8 SpotlightCard。
- 测试：Z7 复跑修复后 `src/components/exam + ExamPrepView.home/newuser + CourseExamCard` **6 文件 37/37**；`ExamPrepView.test.ts` **11/13**（2 条旧控制块兼容失败）；Z4 自测 `npm run check` 0/0。
- 遗留：2 条旧控制块失败归 Core/Z1（非 Z4 UI 断言，不能删改掩盖）；`ExamPrepView.svelte:1543` width 过渡为 HEAD 既有问题；颜色过渡 P3；详情页删除一键 P3。
- 状态：完成自身需求；跨工作流 P1 开放。

### Z5｜独立阅读空间 / 每日推送 / Today 卡片（本窗口，完成）

- 改动文件：新建 `src/views/ReadingHomeView.svelte` + 测试；新建 `src/components/reading/{bookshelfClient.ts,pushState.ts,DailyPushCard.svelte,DailyPushPanel.svelte,DailyPushPanel.test.ts,ReadingShelf.svelte,ReadingImport.svelte,DiscoverPane.svelte,TodayReadingEntry.svelte,TodayReadingEntry.test.ts}`；修改 `src/views/TodayView.svelte` + 新增 `TodayView.test.ts`；`LibraryView.svelte`/`SitesView.svelte` 保持未改。
- 完成内容：阅读首页每日推送/书架/发现/导入四 tab（键盘切换）；通用阅读只查 `listReadingArticles('reading')`；今日推送调用 getBookshelfDaily/refreshBookshelf（进页检查一次/手动 force）/settings，真实阶段文案+不确定进度条、失败原因列出、设置/关闭、空态、保存/不感兴趣撤销、离线可读；Now 入口卡片与添加入口；Z8 SpotlightCard/AnimatedList 接入。
- 测试：Z7 复跑 `LibraryView/ReadingHomeView/TodayView/DailyPushPanel/TodayReadingEntry` **5 文件 18/18**（既有 127.0.0.1:3000 stderr 不影响）。
- 接线/缺口：Z2 已把 `#/reading` 接入 ReadingHomeView；`NEEDS-z5.md` 记录导入接口缺 `readingNamespace`（文件/链接导入变通 roleOverride）、无分来源进度事件、保存/不感兴趣仅本地偏好；Z2 复核指出指向 `#/english` 的英语阅读链接现落到 Coach、英语书架复用旧 LibraryView 会重复显示通用阅读文章、`?tab=` 前进后退不切 tab。
- 状态：完成自身需求；上述集成后续项开放。

### Z6｜记忆与行为数据管理 UI（本窗口，完成）

- 改动文件：改造 `src/components/footprints/MemoriesPane.svelte`、`src/components/spaces/MemoryTab.svelte` 并新增对应测试；新建 `src/components/memory/{memoryView.ts,api.ts,MemoryCenter.svelte,MemoryDataPanel.svelte,MemoryToggle.svelte,testSupport.ts,MemoryCenter.test.ts}`。
- 完成内容：真实接线 core memory API；已确认/候选/已归档/冲突/行为摘要分类、证据/置信度/最近使用、编辑/锁定/归档/重新启用/确认/忘记、记忆整理真实状态/条数/冲突/撤销批次、冲突四种处理（保留/替换/可编辑合并/两条均保留）；行为/摘要筛选、导出全部/当前筛选、清除范围二次确认、自动记忆与整理开关；保留旧 props/开关/列表与提炼候选流程。
- 测试：Z7 复跑记忆中心/包装组件 **3 文件 25/25**；既有 `src/lib/memory*.test.ts` 2 文件 7/7；Z6 自测 check 0/0（最终全树 check 也 0/0）。
- QA 发现：P2 6 项（space 模式清除范围误伤、删除长期记忆后冲突残留无法解决、忽略 false/undefined 返回伪报成功、敏感内容手动写入后被过滤消失且可能进入 AI 上下文、确认框焦点/键盘管理、未消费 `rejectIceMemoryCandidate` 且文档与 core 能力不符）；P3 7 项（颜色过渡、下载异常吞错、chip 溢出、卸载竞态、默认 confirmed 页签、dismissedDetected 内存态、测试缺口）。
- 状态：完成自身需求；P2 需后续修复。

### Z7｜只读 QA（主对话完成）

- 产出：`QA.md`、`ISSUES-zcode.md`、`FINAL-zcode.md`；未修改任何产品代码/其他工作流文件。
- 工作：核对文件所有权与变更范围；静态审查 Z1–Z8 与 Codex core（含独立只读复核子代理）；复跑各工作流定向测试；最终运行 `npm run check`。
- 结果：见第 4 节与 `QA.md`；发现 1 个 P0、4 个 P1（含 1 个跨 core/Z1 旧协议问题）、多项 P2/P3，均按归属写入报告。

### Z8｜轻量动效原语（另一池，完成）

- 改动文件：新建 `src/components/motion/{TextShimmer,ShinyText,BlurText,CountUp,SlidingNumber,SpotlightCard,ScrollProgress,AnimatedList,BorderTrail,TransitionPanel,AnimatedBackground}.svelte` + 10 个测试 + `motionPref.ts`、`motion.test-helpers.ts`、`index.ts`；未改 `FootprintsView.svelte`（统计数字实际位于 InsightsPane/AnalyticsView，不在 Z8 可写范围）。
- 完成内容：仅 Svelte 5 + CSS/轻 JS，全部原语带 `data-motion`/`data-reduced`、`prefers-reduced-motion`、aria/role；TextShimmer background-position（motion-2 指定方案）、BlurText 词级 stagger 不逐 token 重播、CountUp rAF、SlidingNumber transform 数字列、SpotlightCard pointermove 写变量禁用触屏/减少动效、ScrollProgress rAF scaleX、AnimatedList keyed each 入场、BorderTrail 低饱和暖色 conic + mask 旋转、TransitionPanel/AnimatedBackground 额外实现；Z1/Z3/Z4/Z5 已实际导入使用。
- 测试：Z7 复跑 `src/components/motion` **10 文件 30/30**；Z8 自测 `svelte-check` 自身文件 0/0。
- QA 发现：P3 `AnimatedBackground.svelte:110` color 过渡超出 motion-2 白名单（有减少动效覆盖）；未接 Footprints CountUp 为可跟进项。
- 状态：完成核心原语。

### Codex / Core（另一负责人，完成开发自测，QA 有发现）

- 已完成契约冻结（types/index/contract.test，contract 502/502 起）、Ice runtime/gateway/turn/manifest/context、Coach 通过同一 IceRuntime 调度 12 类 `coach.*`、exam 创建/更新、bookshelf 每日推送/导入 readingNamespace、files 短期授权、memory 服务；FINAL 自报 26 文件 738/738（未包含视图用例）与 check 0/0。
- Z7 独立只读复核：无 P0；2 个 P1（旧控制块兼容、`allowedSpaceIds=[]` 时 `exam.create_plan` 归属校验绕过）；3 个 P2（chat-store 空 scope 覆盖/显式授权覆盖、bookshelf 私有地址/SSRF 边角、失败写后成功读导致最终答复被“洗白”且失败文本不流式）；4 个 P3（错误码枚举超出 CONTRACT、Coach 最终文本不流式、Coach 旧路径仍有正则门禁、候选/keep_both 未二次过滤敏感文本、FINAL 738/738 未含失败视图用例）。
- 已核对 grant 绑定/过期/拒绝零写入/撤销、无 shell/脚本、未知能力 not_supported、默认关闭推送、正常写入过滤敏感文本、锁定/开关/范围清理等边界。真实目录句柄、桌面与真实模型仍未验证。

## 4. 验证命令与准确结果汇总

| 验证项 | 命令/说明 | 结果 |
|---|---|---|
| 全树类型检查 | `npm run check`（Z7 03:38 实跑） | **0 errors / 0 warnings，退出码 0** |
| Z1 P0 | `npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` | **5 文件 59/59** |
| Z1 Coach | `npx vitest run src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` | **3 文件 34/34** |
| Z2 | `npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` | **8 文件 67/67** |
| Z3 | `npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` | **10 文件 56/56**（既有 3000 端口 stderr 不影响） |
| Z4 | `npx vitest run src/components/exam src/views/ExamPrepView.home.test.ts src/views/ExamPrepView.newuser.test.ts src/components/spaces/CourseExamCard.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` | **6 文件 37/37** |
| Z4 旧协议 | `npx vitest run src/views/ExamPrepView.test.ts --reporter=dot` | **13 项 11 通过 / 2 失败**（旧控制块 Ice 兼容缺口） |
| Z5 | `npx vitest run src/views/LibraryView.test.ts src/views/ReadingHomeView.test.ts src/views/TodayView.test.ts src/components/reading/DailyPushPanel.test.ts src/components/reading/TodayReadingEntry.test.ts --maxWorkers=2 --minWorkers=1` | **5 文件 18/18** |
| Z6 | `npx vitest run src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts --maxWorkers=2 --minWorkers=1` | **3 文件 25/25**（另 core memory 2 文件 7/7） |
| Z8 | `npx vitest run src/components/motion --maxWorkers=2 --minWorkers=1` | **10 文件 30/30** |
| 未运行 | 全量 `npm test`、`npm run build`、500 项浏览器走查、真实 PDF/桌面/真实模型 | 按夜间计划留待早晨统一验收 |

## 5. 集成状态

- Core 公开导出已落地并核对：`createExamPlan/updateExamPlan/deleteExamPlan`、Ice context/runtime/turn/gateway、bookshelf/memory/files/Coach；UI 均通过 `src/lib/index.ts` 导入，未 deep import。
- App 已接入：根级 IceHost、独立 `#/reading` → Z5 ReadingHomeView、`#/library` 兼容、`#/english?tab=read` → 英语阅读、Coach 路由不显示第二 Ice 球、主导航 6 项、Today 入口卡片；Z1 CompanionPanel 已通过 `sendChatMessageStream({ice})` 接入，Z3 Reader、Z4 Exam 既有 props 保持有效，Z6 MemoriesPane/MemoryTab 兼容旧调用方，Z8 原语被 Z1/Z3/Z4/Z5 实际导入。
- 集成存在阻断/高风险：Z2 P0 pointer-events、Z2 P1 根面板范围、Core/Z1 旧控制块兼容（2 条旧用例）、Core `allowedSpaceIds=[]` 写入校验、Z3 对齐双栏 PDF 高度；详见 `ISSUES-zcode.md`。

## 6. 未完成项与风险清单

1. 修复 Z2 P0 `pointer-events` 并做真实浏览器命中验证（当前真实点击/拖动/授权卡不可用）。
2. 修复 Core/Z1 旧控制块兼容、Z1 默认上下文误启用（`ExamPrepView.test.ts` 2/13 失败）；修复 Core `allowedSpaceIds=[]` 归属校验。
3. 修复 Z2 根面板实体/授权范围与同路由/懒加载/双面板问题；修复 Z3 对齐双栏 PDF 高度与 P2 手势/焦点问题。
4. 处理 Z6 P2（清除范围、冲突残留、回执 false/undefined、敏感内容、确认框焦点、`rejectIceMemoryCandidate` 与文档口径）；同步 core 增强项（NEEDS-z6）。
5. 处理各 `NEEDS-z*` 可选缺口与 `QA.md` 其余 P2/P3（Z1 假成功/aria-live、Z2 search 编码/Coach handoff、Z3 焦点/Shift+方向键、Z4 既有宽度过渡、Z5 链接/书架过滤/命名空间导入、Z8 颜色过渡）。
6. 早晨总指挥按计划跑一次全量 `npm test`、`npm run check`、`npm run build` 与浏览器/桌面专项；夜间未运行，不能把定向全绿等同于最终验收通过。
7. 工作区存在既有未提交改动与未跟踪文件（词典、Coach、`OutlineDiff.svelte` 等），提交时必须按范围核对，不含 R2–R5 验收证据或敏感文件。

## 7. 交接说明

- 详细问题行号、影响与修复建议见 `QA.md`；优先级汇总与早晨处理顺序见 `ISSUES-zcode.md`；各工作流细节见各自 `STATUS-zcode-z*.md` 与 `NEEDS-z*.md`。
- 本窗口只写了各自工作流文件、`QA.md`、`ISSUES-zcode.md`、`FINAL-zcode.md`；Z7 未修改任何产品代码；未执行 git 提交/暂存/重置/检出/暂存，未安装依赖，未读密钥/真实账户，未改 R2–R5 证据，未创建大型证据目录。
