# LearningOS 夜间改造 ZCode lead 汇总问题（ISSUES-zcode）

- 日期：2026-12-22
- 来源：Z1–Z8 状态与 NEEDS、`QA.md` 只读复核、Z7 复跑结果
- 结论：8 个 UI 工作流均已落盘；最终 `npm run check` 0 errors / 0 warnings，定向测试全绿（除 2 条既有旧控制块用例）。但存在 **1 个 P0、3 个 P1 级问题（其中 1 个为跨 core/Z1 的已知测试失败）**，**不建议直接合并或发布**；请早晨总指挥先处理下列阻断/高风险项再做最终验收。

## P0（阻断真实使用）

1. **[Z2] 悬浮球、步骤胶囊、授权确认卡无法接收指针事件，点击穿透底层页面**
   - 文件：`src/components/ice/host/IceHost.svelte:631,647,703,734,747`、`src/components/ice/host/IceOrb.svelte:209-229,327-347`、`src/components/ice/host/IceAuthorizationCard.svelte:172-186,248-270`。
   - 原因：`.ice-host { pointer-events: none; }` 被继承；只有 `.ice-panel-shell`、`.ice-coach-chip`、`.ice-toast` 显式设了 `pointer-events: auto`；`.ice-orb`、`.ice-step-pill`、`.ice-auth-layer`/backdrop/card 均未恢复 auto。Z7 已核实源码。
   - 影响：真实浏览器中悬浮球无法点击/拖动；确认卡的允许/拒绝/遮罩无法点击且点击穿透；`IceHost.test.ts` 用程序化事件无法暴露。
   - 修复：给 `.ice-orb`、`.ice-step-pill`、`.ice-auth-layer`（含 backdrop/card）设置 `pointer-events: auto`，确认卡全屏拦截；补充真实浏览器命中/指针验证。

## P1（合并前应修复或明确裁定）

1. **[Core/Z1 → 影响 Z4] 旧控制块/旧工具名兼容回退缺失，2 条既有备考用例失败**
   - 文件：`src/lib/ice/turn.ts:8-19,73-78`、`src/lib/chat-store.ts:1267-1311`、`src/lib/ice/context.ts:4-20`、`src/components/CompanionPanel.svelte:954-972`、`src/views/ExamPrepView.test.ts:60-109,448-509`。
   - 原因：`getIcePageContext()` 永远返回默认快照 `{page:'ice',route:'#/ice'}`，Z1 因此始终传 `ice`，旧 Agent 分支不再执行；`compatibility()` 只识别 JSON 与 `[[学习工具:...]]`，不识别 `[[梳理考点:...]]`，也不把旧工具名 `outline` 映射到 `exam.generate_outline`。
   - 现状：`ExamPrepView.test.ts` **11/13**，失败 2 条（`edits an outline from natural chat...`、`reuses the same multi-course outline version...`）；真实环境旧控制块可能被当普通文本或报未知能力。
   - 修复：Core 补旧前缀/旧工具名映射或回退旧 runner；Z1 仅在真实页面上下文就绪时传 `ice`（排除默认 `page:'ice'`/`route:'#/ice'`）；补回归测试，不靠删改 Z4 断言掩盖。

2. **[Core] `allowedSpaceIds` 为空时 `exam.create_plan` 可写入任意已有课程**
   - 文件：`src/lib/ice/gateway.ts:106-113`（第 112 行 `if (allowed.length && !ids.every(scoped))`）、`src/lib/ice/manifest.ts:73`。
   - 影响：无课程上下文（`allowedSpaceIds=[]`）时跳过归属校验，`exam.create_plan` 无 `request_authorization`，模型可从 Today 等页面把考试写入任意现有课程。
   - 修复：`allowed` 为空时拒绝创建或要求宿主显式传入用户选定 `spaceIds`；补 `allowedSpaceIds: []` 测试。

3. **[Z2] 根级 Ice 面板未绑定页面实体与授权范围，课程/复习页整轮可能被拒**
   - 文件：`src/components/ice/host/IceHost.svelte:554-560`、`src/components/CompanionPanel.svelte:938-972`、`src/lib/chat-store.ts:1014-1017,1271-1275`、`src/lib/ice/turn.ts:58`、`src/components/ice/host/pageContext.ts:70-72`。
   - 原因：根级 `CompanionPanel` 未传 `spaceId/lessonId/examPlanId/articleId/selection/allowedSpaceIds`；`chat-store` 的 scope 不读取 `ice.context`，最终为空数组；在 `space-detail`/`review` 等页面会触发 `runBoundIceTurn` 的“页面不在当前授权范围”拒绝，课堂/备考工具也因允许范围为空被拒。
   - 修复：从当前路由/上下文向根面板传实体与范围（课堂至少传 `lessonId`），并配合 Core 修复空 `allowedSpaceIds` 覆盖 `context.spaceId`（见 P2-1）。

4. **[Z3] 对齐双栏视图下源 PDF 失去滚动容器高度，虚拟化/页码联动失效**
   - 文件：`src/views/ReaderView.svelte:4674-4677,5944-5957,6894-6899`、`src/components/reader/PdfCanvasReader.svelte:1077-1087,1180-1189,454-489,167-175,694-721`。
   - 原因：只有 `viewMode === 'pdf'` 时 `.pdf-stage` 有固定高度；`aligned-split` 下 `.pdf-stage` 自动高度，`.pdf-reader-shell { height:100% }` 退化为内容高度，`.pdf-viewport` 被完整连续流撑开。
   - 影响：`containerHeight` 等于整篇 PDF 高度、所有页一次挂载（虚拟化失效），viewport 无内部滚动且 `maxY=0`，`jumpToPage` 无法滚动、`syncFromScroll` 会把 `currentPage` 改写成中间页。
   - 修复：给 `.aligned-split .pdf-stage` 明确高度（`calc(var(--reader-room) - ...)`、`min-height:0`、`overflow:hidden`）或组件内 `max-height` 兜底，并补对齐视图 + PDF 集成测试。

## P2（按归属汇总；完整文件行号见 QA.md）

- **Core**
  - `chat-store.ts:1271-1275` 空 `scope` 覆盖 `scopeOptions` 默认值，显式 `allowedSpaceIds` 可能被 `plan.spaceIds`/`[spaceId]` 覆盖；页面上下文有 `spaceId` 时可能整轮报“页面不在当前授权范围”。
  - `ice/bookshelf.ts:11-18,72-79` 仅做域名字符串校验，未拦截解析到内网/回环的域名（如 `127.0.0.1.nip.io`、`localtest.me`）。
  - `ice/turn.ts:74-78`、`runtime.ts:102-107` 只用最后一个 step 判断失败；失败写 → 成功读 → 声称成功时最终仍可能 `ok:true`；失败后的文本 delta 被抑制。
- **Z1**
  - `CompanionPanel.svelte:943-953,1012-1065`：Ice 最后一步失败但请求 resolve 时，`finally` 把头像从 `error` 覆盖成 `done`，无失败提示/重试入口。
  - `IceGenerationProgress.svelte:59-68,84,101-104` + `TextShimmer.svelte:38-40`：`aria-live` 包住流式正文并嵌套 live region，读屏会重复播报。
- **Z2**
  - `effectQueue.ts:261,340-346,376-378` search 查询编码差异导致真实已打开搜索页仍返回“未到达目标页面”。
  - `App.svelte:894-903,1459-1467` + `ReadingHomeView.svelte:54-73`：已在 `#/reading` 时 section 导航回执成功但真实 tab 未切换（前进/后退同类；`HostHarness` 掩盖）。
  - `App.svelte:800-824` + `EnglishView.svelte:335-337,396-447`：Coach handoff 同路由不生效却成功、回执早于异步 boot、失败残留陈旧 handoff。
  - `App.svelte:1885,1201-1205` 等：课堂/备考/阅读页侧边对话面板与根级 Ice 球/面板双入口/双面板。
  - `App.svelte:495-537,539-620,752-759,1459-1471,1592-1598`：阅读路由/英语双包懒加载失败无重试降级，英语 Coach 被 LibraryView 加载失败拖累。
  - `IceHost.svelte:157-165,288-307,378-386`：`open_ice` 在面板未加载/加载失败时仍返回成功；focus 未验证实际焦点。
  - `pageContext.ts:180-196`：选区从整文档获取、未排除 `contenteditable=""`/`plaintext-only`/select，可能带入侧边文本。
- **Z3**
  - `PdfCanvasReader.svelte:788-790,805-817` 首页/末页横滑会重置到当前页页顶。
  - `PdfCanvasReader.svelte:550-563,149-151,589-625,643-681,738-755` 异构页高 PDF 按进度恢复可能落错页且不自愈。
  - `ReaderView.svelte:3944-3947,653-702` 文本视图横向滚轮/触摸绑定整棵 `.reader-page`，劫持面板/滑块/选区工具条/代码块。
  - `ReaderView.svelte:623-633,943-948,3959-3972` + `FloatingPageBar.svelte:247-272`：自动收隐/唤醒导致键盘焦点丢失。
  - `ReaderView.svelte:3586-3619` `Shift+左右键` 被方向键翻页逻辑拦截。
- **Z4**
  - 旧控制块 2 条失败见 P1-1（非 Z4 代码）；`ExamPrepView.svelte:1543` 的 `transition: width 180ms` 经核对为 HEAD 既有代码，仍违反 motion-2 布局属性与减少动效约束；`ExamPrepView.svelte:1479`、`QuickExamForm.svelte:383-386` 颜色过渡 P3；详情页删除一键 P3；`OutlineDiff.svelte` 等为工作区既有未跟踪依赖，提交前需确认归属。
  - 已在复核后修复并复跑通过：共享文案回归（`CourseExamCard.test.ts`）、自动建议标题清 `titleError`、打开/编辑/删除确认焦点、`required`/`aria-required`/`aria-current`。
- **Z5**
  - 阅读空间/推送组件自身无阻断；`ReadingHomeView.svelte:113`、`ReadingShelf.svelte:226,240`、`ReadingImport.svelte:423` 中“英语阅读/板块”链接仍指向 `#/english`（Z2 路由下现在进入 Coach 而非英语阅读书架）；`LibraryView.svelte` 被 Z2 复用作英语阅读书架时仍会列出通用阅读文章（NEEDS-z2 #2）；`#/reading?tab=` 前进/后退不切内部 tab（NEEDS-z2 #3）。导入接口缺 `readingNamespace`、刷新无分来源进度、保存/不感兴趣仅本地偏好（NEEDS-z5）。
- **Z6**
  - `MemoryDataPanel.svelte:62,92-105,144-167,392-405` space 模式清除仍调无参 `clearJournal()` 会清全部课程；footprints 默认 `dataScope='all'` 与“当前课程”文案不一致。
  - `MemoryDataPanel.svelte:158-167`、`MemoryCenter.svelte:502-513,1018-1119` 删除长期记忆不清理关联 Ice 冲突，冲突页无法解决。
  - `MemoryDataPanel.svelte:155-181`、`MemoryCenter.svelte:347-363,461-513` 忽略 `deleteMemory` 返回 `false` / 更新返回 `undefined`，可能伪报成功。
  - `MemoryCenter.svelte:412-448,461-474` + core `ice/memory.ts`：敏感内容手动新增/编辑后 UI 被 `safeMemory` 过滤消失但可能仍进入 AI 上下文。
  - `MemoryDataPanel.svelte:406-430`、`MemoryCenter.svelte:827-841,1232-1269,1293-1354` 确认框/忘记/编辑焦点管理与 tablist 方向键缺失。
  - 未消费已导出的 `rejectIceMemoryCandidate`；NEEDS/STATUS 中“仅支持全部清除/不支持单条”与当前 core/CONTRACT 不符；`resolveIceMemoryConflict` 未补入 CONTRACT。
  - P3：`MemoryToggle.svelte:49` 颜色过渡、下载异常被吞却提示成功、chip nowrap 溢出风险、卸载竞态、默认 confirmed 页签、dismissedDetected 仅内存等。
- **Z8**
  - `AnimatedBackground.svelte:110` `transition: color 140ms` 超出 motion-2 白名单（P3）；`FootprintsView.svelte` 未接 CountUp（统计数字实际在 InsightsPane/AnalyticsView，非 Z8 可写范围）。
- **跨工作流/环境**
  - `FINAL-codex.md` 的 738/738 定向命令未包含已失败的 `ExamPrepView.test.ts`，不能视为视图集成通过。
  - 夜间未跑全量 `npm test`、`npm run build`、真实浏览器/桌面/真实模型走查；happy-dom 不覆盖 P0 指针命中与真实布局（Z3 aligned-split P1 即因此未被单测发现）。
  - 工作树原本存在大量未提交改动（词典/Coach/导航等）与未跟踪文件（如 `src/components/agent/OutlineDiff.svelte`），提交时须按范围核对；本夜间改动未改动 R2–R5 验收证据。

## 各工作流 NEEDS 去向

- `NEEDS-z1.md`：持久化 Ice 步骤、stepLabel、EnglishView 待回复气泡复用进度组件、上下文提示“AI 会参考”。
- `NEEDS-z2.md`：更多页面语义动作、英语书架过滤通用阅读文章、`#/reading?tab=` 前进后退同步、步骤环不确定态、Context.route 去查询串、未接导航动效/无完整 App 挂载测试。
- `NEEDS-z4.md`：无 core 接口缺口；第 2 项已解决，第 3 项旧控制块兼容仍开放（同 P1-1）。
- `NEEDS-z5.md`：导入 `readingNamespace`、推送阶段事件、保存/不感兴趣持久化、Z2 路由（Z2 已接入 `#/reading`）。
- `NEEDS-z6.md`：按范围清除 journal、整理候选确认前编辑/锁定/单条删除、变更广播、CONTRACT 补 `resolveIceMemoryConflict`、独立自动采集开关。
- Z3/Z8 无 NEEDS 文件；Z7 只写本报告与 `QA.md`。

## 建议早晨处理顺序

1. 修复 Z2 P0 `pointer-events`，并在真实浏览器打开悬浮球/步骤胶囊/授权卡做命中测试。
2. 修复 Core/Z1 旧控制块兼容与 Z1 默认上下文误启用，复跑 `ExamPrepView.test.ts`（应 13/13）。
3. 修复 Core `allowedSpaceIds=[]` 写入校验、Z2 根面板范围绑定、Z3 aligned-split PDF 高度；复跑各自集成测试。
4. 再分批处理 P2（Core scope/SSRF/失败洗白、Z1 假成功/aria-live、Z2 路由/懒加载/双面板、Z3 手势/焦点、Z6 清除/冲突/回执）。
5. 代码冻结后按计划跑一次全量 `npm test`、`npm run check`、`npm run build` 与浏览器/桌面专项。
