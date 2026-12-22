# Learning OS 夜间改造 ZCode UI 二期修复最终报告（FINAL-zcode-p2）

- 日期：2026-12-22
- 范围：ZCode UI 二期 P2 修复（工作流 A–E），全部为 UI 文件与 UI 测试；未改 core、依赖、构建配置、`.env`/真实密钥、R2–R5 证据。
- 依据：`MORNING-commander-review.md`、`QA.md`、`ISSUES-zcode.md`、各 `STATUS-zcode-*.md` 与 `NEEDS-z*.md`。
- 执行方式：A–D 四个并发工作流先跑；B/D 完成后按空位启动 E；主会话负责合并复核、修正合并后的类型错误、复跑全部定向测试与全量检查/测试/构建。
- 结论：A–E 全部落盘；合并后 `npm run check` **0 errors / 0 warnings**；A–E 定向测试、`ExamPrepView.test.ts` 旧协议回归、全量 `npm test`（221 文件 / 2002 项）全部通过；`npm run build` 成功。未执行真实浏览器/桌面人工走查（见「未完成 / 已知限制」）。

## 一、修复项

### A｜Z2 宿主/路由 P2（`STATUS-zcode-p2-A.md`、`NEEDS-p2-A.md`）

- **search 查询编码规范化**：`effectQueue.ts` 的 `search` 目标改用 `URLSearchParams` 构造 hash；`pageMatches` 统一做 URLSearchParams/path 规范化比较（空格 `+`/`%20`、中文、literal `+`、`&`、`?`、`=`、`%`、`/library`→`/reading`、`/reading?tab=daily`≡`/reading` 等），修复真实搜索页被误判“未到达目标页面”。
- **同路由 `#/reading?tab=...` 与真实回执**：`App.svelte` 路由等待加入 `routeCommitSeq` 并在懒加载失败时快速唤醒等待器；`IceHost` 新增 `verifyTarget` 轮询校验真实 DOM：`[role="tab"][data-tab][aria-selected="true"]` 且对应 `[data-panel]` 可见；`readingHomeActions` 同样校验真实选中与面板可见；`HostHarness` 不再自动同步 readingTab 掩盖问题。B 同步让 `ReadingHomeView` 监听 prop/hash 变化。
- **`open_ice` 假成功与 focus 校验**：`IceHost.ensurePanelModule` 共享单一加载 Promise、失败不缓存可重试；`open_ice` 等待模块加载并 `tick` 后确认 `[data-ice-panel]` 真实可见，加载失败/取消/不可见返回 `{ok:false, visible:false, message}`；`actions.ts` 的 focus 校验 `document.activeElement` 确为目标或其后代，否则失败。
- **选区范围收窄**：`pageContext.ts` 的 `readSelectionText` 限定主内容区（优先 `.main-area`，回退 `main/[role=main]`/`body`），anchor/focus 两端均须在主内容区；排除表单控件与所有 `contenteditable` 变体（空值、`""`、无值、`true`、`plaintext-only` 等，允许 `contenteditable="false"`）。
- **懒加载拆分与失败重试**：`App.svelte` 将英语 Coach（`EnglishView`）与英语阅读（`LibraryView`）拆为独立加载单元，互不阻塞；`viewLoadFailure` + `retryViewLoad` 提供失败提示与重试；`warm` 按目标路由预加载。
- **英语 Coach 同路由 handoff**：`navigateForIce` 对带 `sessionId` 的 `english_coach` 导航增加 `englishCoachViewKey` 强制重挂载 `EnglishView` 消费 handoff；abort/加载失败/工作区未打开时调用 `clearEnglishCoachHandoff()` 清理；用 `waitForEnglishCoachWorkspace` 校验真实 `.coach-workspace` 已打开，失败返回回执错误；未改 `EnglishView.svelte`。
- **跨工作流接线**：`App.svelte` 给 `<LoadedLibrary ...>` 传入 `namespace="english"`（与 B 的 `LibraryView` 新 prop 对接）。
- **新增测试/辅助**：`effectQueue.test.ts`（search 编码/规范化/verifyTarget）、`actions.test.ts`、`pageContext.test.ts`、`IceHost.test.ts`（open_ice 失败→重试、并发加载、abort、DOM 未切换失败）、`coachHandoff.ts+test`、`englishHandoff.integration.test.ts`、`RealReadingHarness.svelte`、`readingReal.integration.test.ts`（真实 `ReadingHomeView` 集成）。

### B｜Z5 阅读链接与 tab 同步 P2（`STATUS-zcode-p2-B.md`、`NEEDS-p2-B.md`）

- `ReadingHomeView.svelte`「英语板块」链接/`onNavigate` 改为 `#/english?tab=read` / `/english?tab=read`。
- `ReadingShelf.svelte` 两处英语链接、`ReadingImport.svelte` 底部英语导入提示链接均改为 `#/english?tab=read`；`TodayView`/`TodayReadingEntry` 检查无残留 `#/english` 链接。
- `ReadingHomeView.svelte` 响应 `initialTab` prop 变化（合法值才切换、不触发 `onTabChange`）并监听 `hashchange`/`popstate`（仅 `/reading`、`/library`，裸 `#/reading`/无 tab/非法 tab 回 `daily`，其他路由忽略，卸载清理，同 tab 跳过防循环）。
- `LibraryView.svelte` 新增可选 prop `namespace?: 'english' | 'reading'`；传入时按与 core `listReadingArticles` 一致规则过滤并排除 `spaceId` 归属课程资料，缺省保持旧展示兼容。
- 顺手收敛 QA Z5 P3 过渡属性：`ReadingShelf` `.cover` 仅 `transform`、`DiscoverPane` `.site` 仅 `transform`（减少动效覆盖保留）。
- 新增 `ReadingHomeViewHarness.svelte`（测试专用薄壳）；`ReadingHomeView.test.ts` 5→7、`LibraryView.test.ts` 2→4。

### C｜Z6 记忆数据安全 P2（`STATUS-zcode-p2-C.md`、`NEEDS-p2-C.md`）

- **范围清除**：`memoryView.ts` 新增 `MemoryClearFilter`/`localDayRange`/`buildJournalClearFilter`/`journalClearTargets`；`api.ts` 的 `clearJournal(filter?)` 映射 `clearIceMemoryData(filter)`（无 filter 才 0 参整库清除）；`MemoryDataPanel` space 模式强制带 `{ spaceId }` 并组合启用中的 `kind/from/to`，确认文案显示本课程/全部课程范围与按同规则推导的数量；footprints `dataScope='all'` 明确写“全部课程（含无课程范围条目）”；`dataScope='global'` 因 core 无法只筛选无课程事件而禁用 journal 清除并提示。
- **失败回执**：按 core 真实返回语义检查 `deleteMemory === true`、`updateMemory/confirmMemory/rejectMemory/toggleLock` 非 undefined、`resolveIceMemoryConflict/undoBatch === true`、`clearJournal` 仅抛错失败（成功 resolve undefined 不误判）；失败仍刷新状态、保留编辑表单、不显示“已清除/已保存”。
- **删除后清理关联冲突**：`api.ts` 暴露 `rejectCandidate`→`rejectIceMemoryCandidate`；`cleanupConflictsForDeletedMemories` 在单条忘记与批量清除长期记忆成功后读取最新 state，对 `existingMemoryId` 属于被删记忆的冲突调用 reject（去重），失败诚实提示；冲突页新增“已失效冲突”分区并移除保留/替换/合并按钮，提供候选尚存时的单条清理入口。
- **敏感内容 UI 拦截**：采用与 core `sensitive` 一致正则（`isSensitiveMemoryText`/`findSensitiveMemoryField`/`sensitiveMemoryMessage`），新增/编辑（含锁定记忆）/合并冲突提交前检查 content/evidence/sourceId/spaceId/tags，命中拒绝保存并保留表单。
- **无障碍**：清除确认框与忘记确认框改为完整 `alertdialog`（`aria-modal`/labelledby/describedby、自动聚焦确认、Esc/取消回焦、监听清理）；进入编辑/合并聚焦 textarea、取消/保存回焦；tablist 增加 roving tabindex 与左右/Home/End 方向键。
- 保留 `MemoriesPane.svelte`/`MemoryTab.svelte` 旧 props 与开关；`MemoryCenter.test.ts` 20→40、`MemoriesPane.test.ts` 3→5、`MemoryTab.test.ts` 2→3。

### D｜Z1 Ice Chat 状态与无障碍 P2（`STATUS-zcode-p2-D.md`、`NEEDS-p2-D.md`）

- **真实失败/取消终态**：记录 `iceTerminal`（success/error/cancelled）及锁定；`onEvent` 的 `error`/`cancelled`/`done.result.ok === false` 进入失败/取消终态，之后 delta/step/ok done 不覆写；`finally` 仅在真正成功时派发 `success`，不再把 error 覆盖为 done。
- **失败提示与重试**：实时会话末尾渲染 `IceGenerationProgress` 错误态（`role="alert"`）与可重试按钮；取消态显示明确“已停止”提示且无成功态；新增 `retryIceTurn()` 复用 `withdrawTurn()+send()`，连续点击只发一次请求。
- **`IceGenerationProgress` 无障碍**：活动阶段根元素不再带 `aria-live`，仅 `TextShimmer` 作为唯一 polite live region；流式正文渲染为普通区域 + `aria-busy="true"`，不在 live region 内；终态才由根元素承担 `alert`/`status` + `aria-atomic`；重试按钮原生可聚焦。
- **创建会话失败**：`createChatSession` 失败时头像从 `thinking` 归位 `error`，并保证可读错误文案。
- **导航判断**：`isNavigationStep` 补齐真实导航能力（`review.open_review`、`library.open_article`、`settings.open_section`、`english.open_coach`、`english.handoff_to_coach`、`exam.create_plan`），保留 `nav.*` 与 `ui.focus/scroll/open_panel`；`ui.toast`/`ui.highlight` 不再视为导航。
- **步骤增长跟随滚动**：`onEvent` step/done、`onToolEvent`、`onTaskProgress` 增长处调用现有 `scheduleScrollDown()`（复用 `stickToBottom` + rAF，用户上滑后不拉回）。
- 保留总指挥的 `getIcePageContext()` 默认合成快照 `{page:'ice', route:'#/ice'}` 旧路径判断与旧控制块兼容；为两个仅 `aria-label` 容器补 `role="group"`。
- 测试：`CompanionPanel.test.ts` +5、`IceGenerationProgress.test.ts` +3、`IceAvatar.test.ts` +1（D 基线 93→102）。

### E｜Z3 阅读器交互 P2（`STATUS-zcode-p2-E.md`；无 NEEDS）

- **首页/末页横滑边界**：`PdfCanvasReader` 新增 `currentPageNumber()`/`canTurnPage(dir)`，横向滚轮/触摸越界不调用 `onPrevPage`/`onNextPage` 且不 `preventDefault`；`ReaderView.goToPage` 仅在目标页实际变化时递增 `pdfJumpToken`；文本/PDF/对齐视图新增 `canStepReadingPage(dir)`，边界不累积冷却、不吞手势。
- **异构页高恢复**：`PdfCanvasReader.applyInitialRestore` 按 progress/page 目标预取 ±2 页及第 1 页尺寸（500ms 超时降级）；真实尺寸陆续到达时按原 `initialProgress` 重收敛（最多 3 轮/1600ms 静止结束），用户滚动/横滑/跳页/缩放后停止重收敛并改为锚点保持；修正懒取尺寸 effect 依赖顺序；恢复在文末时直接解析为末页。
- **文本横向手势过滤**：`ReaderView` 新增排除选择器，忽略 input/textarea/select/button/a/contenteditable/role=slider/dialog/pre/code 及聊天面板、目录/工具条/卡片/对齐/双语/练习区/滑块/滚动条等；触摸起点落在排除目标不记录；正文与根 `.reader-page` 派发仍生效。
- **焦点保持**：`isChromeControl` 加入 `.pdf-zoom-capsule`；自动折叠/`chromeDormant` 前检查焦点，获焦 chrome 控件保持唤醒不卸载；`.chrome-dot` 唤醒后转移焦点到稳定 chrome 控件；`FloatingPageBar` 休眠胶囊获焦/点击唤醒后将焦点移至 `#floating-page-input`（回退导航按钮）并处理 focusin/click 竞态；合并重复 resize 监听。
- **Shift+方向键**：`handleWindowKeyDown` 的 `readingKeysAllowed` 与 `handleArticleKeyDown` 排除 `e.shiftKey`，Shift+左右键不翻页、不 `preventDefault`。
- **恢复后同步页码条**：抽出 `syncPageFromTextScroll`，分页文本恢复后立即与下一帧各同步一次；PDF 重收敛经 `onPageChange`/`syncFromScroll` 同步。
- 保留总指挥的 `.aligned-split .aligned-col-source .pdf-stage` 两条高度规则；PDF 满视口/玻璃滚动条/WASM 绝对 URL/pdf.js 懒加载/查词/TTS/对齐译文保留。
- 测试：`PdfCanvasReader.test.ts` +4（共 7）、`readerViewNight.test.ts` +5（共 11）、`readerViewPdf.test.ts` +2（共 3）、新建 `FloatingPageBar.test.ts` 3；既有 Reader 56 项全部保留（合计 70）。

### 主会话合并修正（类型检查）

首次合并后 `npm run check` 报 25 个类型错误（0 warnings），均为新增 UI/测试代码的类型收窄/可选字段问题，主会话已修正：

- `IceGenerationProgress.svelte`：为 `liveMode` 显式标注 `$derived<'off' | 'polite' | 'assertive' | undefined>`。
- `CompanionPanel.svelte`：`iceTerminal` 改由 `currentIceTerminal()` 读取，避免 TS 将闭包内赋值的变量收窄为 `null`/`never`。
- `memoryView.ts` / `MemoryCenter.svelte`：`conflict.candidateMemoryId` 可选字段加空值守卫（过滤、失效判定、清理入口、模板 `candidateExists`）。
- `App.svelte`：`viewLoadFailure` 改用 `currentViewLoadFailure()` 读取，避免被收窄为 `null`。
- `readingReal.integration.test.ts`：测试辅助 `waitFor` 返回值改用 `as unknown as NonNullable<T>`。
- `MemoryCenter.test.ts`：`.mock` 访问改为 `vi.mocked(handle.api.clearJournal)` / `vi.mocked(handle.api.getState)`。

## 二、改动文件

### 源码（仅 UI）

- 路由/宿主：`src/App.svelte`、`src/components/ice/host/{effectQueue.ts,IceHost.svelte,actions.ts,pageContext.ts,types.ts,HostHarness.svelte}`、新增 `coachHandoff.ts`、`RealReadingHarness.svelte`
- 阅读空间/书架：`src/views/ReadingHomeView.svelte`、`src/views/LibraryView.svelte`、`src/components/reading/{ReadingShelf.svelte,ReadingImport.svelte,DiscoverPane.svelte}`
- 记忆：`src/components/memory/{memoryView.ts,api.ts,MemoryCenter.svelte,MemoryDataPanel.svelte,testSupport.ts}`
- Ice Chat/动画：`src/components/CompanionPanel.svelte`、`src/components/ice/progress/IceGenerationProgress.svelte`、`src/components/ice/avatar/iceAvatarMachine.ts`
- 阅读器：`src/views/ReaderView.svelte`、`src/components/reader/{PdfCanvasReader.svelte,FloatingPageBar.svelte}`

### 测试与测试辅助

- `src/components/ice/host/{effectQueue,actions,pageContext,IceHost,coachHandoff,englishHandoff.integration,readingReal.integration}.test.ts`（及 `RealReadingHarness.svelte`；`HostHarness.svelte` 调整）
- `src/views/ReadingHomeView.test.ts`、`src/views/LibraryView.test.ts`、`src/views/ReadingHomeViewHarness.svelte`
- `src/components/memory/MemoryCenter.test.ts`、`src/components/footprints/MemoriesPane.test.ts`、`src/components/spaces/MemoryTab.test.ts`
- `src/components/CompanionPanel.test.ts`、`src/components/ice/progress/IceGenerationProgress.test.ts`、`src/components/ice/avatar/IceAvatar.test.ts`
- `src/components/reader/{PdfCanvasReader.test.ts,readerViewNight.test.ts,readerViewPdf.test.ts,FloatingPageBar.test.ts}`

### 文档

- 各工作流状态/需求：`STATUS-zcode-p2-{A,B,C,D,E}.md`、`NEEDS-p2-{A,B,C,D}.md`（E 无 NEEDS）
- 本报告：`FINAL-zcode-p2.md`

### 未由 ZCode 改动但同窗口期存在的变化

- 文件修改时间检查显示 `src/lib/ice/{bookshelf.ts,runtime.test.ts,services.test.ts,turn.ts}` 与 `CONTRACT.md`、`MORNING-core-fix.md`、`STATUS-codex.md` 在窗口期有改动；这些属于并发工作的 Codex（Core），ZCode 二期工作流未编辑 `src/lib/**`、`docs/requests/learningos-night/CONTRACT.md`、`MORNING-core-fix.md`、`STATUS-codex.md`。
- `docs/reports/**`（含 R2–R5 证据）未修改；`package.json`/lock、构建配置、`.env`/密钥未修改；未执行任何 git 命令。

## 三、验证命令与准确结果

1. **合并后类型检查**：
```
npm run check
→ svelte-check found 0 errors and 0 warnings
```
（退出码 0）

2. **A 定向复核**：
```
npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 12 passed (12)
→ Tests 90 passed (90)
→ 9.45s，退出码 0
```

3. **B 定向复核**：
```
npx vitest run src/views/LibraryView.test.ts src/views/ReadingHomeView.test.ts src/views/TodayView.test.ts src/components/reading/DailyPushPanel.test.ts src/components/reading/TodayReadingEntry.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 5 passed (5)
→ Tests 22 passed (22)
→ 5.67s，退出码 0
```
stderr：`src/views/LibraryView.test.ts` 既有样例文章 `127.0.0.1:3000 ECONNREFUSED / ::1:3000 EACCES`（与 Z5/QA 记录一致，不影响通过）。

4. **C 定向复核**：
```
npx vitest run src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 3 passed (3)
→ Tests 48 passed (48)
→ 7.77s，退出码 0
```

5. **D 定向复核**：
```
npx vitest run src/components/CompanionPanel.test.ts src/components/ChatWelcome.test.ts src/components/ice/avatar/IceAvatar.test.ts src/components/ice/progress/IceGenerationProgress.test.ts src/components/ice/chat/iceChat.test.ts src/components/english/coach/CoachVisual.test.ts src/components/english/coach/CoachMessage.test.ts src/views/EnglishView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 8 passed (8)
→ Tests 102 passed (102)
→ 9.86s，退出码 0
```

6. **E 定向复核**：
```
npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 11 passed (11)
→ Tests 70 passed (70)
→ 12.91s，退出码 0
```
stderr：`ReaderView.test.ts`、`ReaderView.ttsPrompt.test.ts` 既有 `127.0.0.1:3000 ECONNREFUSED / ::1:3000 EACCES`（不影响通过）。

7. **旧协议兼容回归**：
```
npx vitest run src/views/ExamPrepView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot
→ Test Files 1 passed (1)
→ Tests 13 passed (13)
→ 6.81s，退出码 0
```

8. **全量测试**：
```
npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1
→ Test Files 221 passed (221)
→ Tests 2002 passed (2002)
→ 133.07s，退出码 0
```
（既有样例文章 127.0.0.1:3000 连接 stderr 不影响结果。）

9. **生产构建**：
```
npm run build
→ 716 modules transformed
→ built in 9.50s
→ 退出码 0
```
仅有既有提示：`pronunciada-module.wasm` 运行时解析提示、`module` externalized for browser compatibility 提示、chunk >400 kB 警告（与早晨复核一致）。

10. **总指挥 P0/P1 修复未回退核对**：
- `IceOrb.svelte` `.ice-orb`/`.ice-step-pill` 与 `IceAuthorizationCard.svelte` `.ice-auth-layer/.ice-auth-backdrop/.ice-auth-card` 的 `pointer-events: auto` 存在。
- `IceHost.svelte` 的 `panelContext` 派生与 `lessonSpaceId` 解析及面板传参（`spaceId/lessonId/examPlanId/articleId/selection`）存在。
- `CompanionPanel.svelte` 的默认合成快照 `{page:'ice', route:'#/ice'}` 走旧运行路径判断存在。
- `ReaderView.svelte` 的 `.aligned-split .aligned-col-source .pdf-stage` 固定高度及 stacked 规则存在。
- `IceHost.test.ts`/`PanelStub.svelte` 既有测试保留并随 A 定向全部通过。

## 四、未完成 / 已知限制（如实记录，不视为通过）

- **未做真实浏览器/桌面（Tauri/WebView2）走查**：用户要求不跑 500 项全量浏览器走查；本轮未做真实指针命中、真实路由切换、真实焦点/滚动交互、窄屏视觉验收。
- **未验证真实大 PDF / pdf.js worker / WASM 渲染**：Z3 的 PDF 恢复、手势、焦点测试均为 mock pdfjs + happy-dom 组件/集成测试。
- **未验证真实模型 / 桌面自动更新 / 本地功能包**，不在本轮。
- **A 的已知边界**（`NEEDS-p2-A.md`）：
  - `EnglishView.svelte` 未改：同路由 handoff 通过 `{#key}` 重挂载生效；回执只能校验 `.coach-workspace` 出现，无法精确核对 `sessionId`；未新增整棵 `App.svelte` 挂载测试。
  - 未处理 QA Z2 的“页面侧边伴学面板与根级 Ice 球/面板双入口”问题（不在本轮 A 1–5 清单）。
  - 未在 UI 加“选区会发送给模型”提示（属 `CompanionPanel`，D 未包含该要求）。
  - 浏览器动态 import 失败的模块解析缓存可能导致重试仍需刷新（已记录）。
- **B 的已知边界**（`NEEDS-p2-B.md`）：`ReadingImport` 的文件/链接导入仍沿用 `roleOverride: 'course-material'` 变通（未扩大范围改导入链路；有效命名空间仍为 `reading`，与过滤兼容）；App 传 `namespace="english"` 已由 A 完成。
- **C 的已知边界**（`NEEDS-p2-C.md`）：
  - `deleteMemory` core 本身不清理 Ice 冲突，依赖 UI 删除后调用 `rejectIceMemoryCandidate` 补偿；若清理失败，冲突在 UI 标记“已失效”。
  - `clearIceMemoryData(filter)` 无法只筛选“无课程范围（全局）”事件，footprints 的该子范围清除已禁用并提示。
  - `rejectIceMemoryCandidate` 在候选不存在时返回 false 且不移除冲突；候选已缺失的失效冲突无公开 API 可清，UI 只标记并说明。
  - `buildMemoryPromptContext` 仍不过滤历史敏感记忆（需 core 统一处理）；`resolveIceMemoryConflict`/`rejectIceMemoryCandidate` 尚未补入 `CONTRACT.md`。
  - 未处理 QA Z6 P3（`MemoryToggle` 颜色过渡、`downloadText` 异常吞掉、chip nowrap、卸载竞态、`dismissedDetected` 仅内存、默认 `confirmed` 页签等）。
- **D 的已知边界**（`NEEDS-p2-D.md`）：
  - `done.result.ok=false` / `cancelled` 的失败提示与重试仅在当前实时会话显示；刷新/重开后只有持久化助手消息，无失败标记（需 core 在 `ChatMessage` 持久化终态）。
  - `TextShimmer` 固定输出 `role="status"` + `aria-live="polite"` 且无关闭 prop（motion 只读）；本轮通过外层不再包 live 消除嵌套。
  - 其余 QA Z1 P3（骨架 shimmer background-position、`IceAvatar` 颜色过渡、复制原始 `msg.content`、`liveGenerationPhase` 启发式、步骤跨刷新持久化等）未处理。
- **E 的已知边界**（`STATUS-zcode-p2-E.md`）：
  - PDF 预取为有界窗口（目标 ±2 页 + 第 1 页，500ms 超时）+ 最多 3 轮/1600ms 重收敛，不扫描超大 PDF 全部页尺寸；极端异构分布依赖后续懒取与锚点保持。
  - 圆点唤醒后焦点转移到已折叠 topbar/dock 时，为兼容既有“点击圆点后再次滚动仍收起”测试，`chrome-dormant` 用 CSS 淡出同一 DOM 节点而不卸载，焦点仍在 chrome 内不会掉到 `body`；若要已折叠 topbar/dock 也强制保持可见需同步更新既有测试。
- **本轮范围外的既有 QA P2/P3 仍未关闭**：QA Z2 双入口/双面板策略；QA Z4 `outline-progress-fill` 的 `transition: width` 布局属性动画及颜色过渡 P3；QA Z8 `AnimatedBackground` 的 `color` 过渡 P3；`FootprintsView` 未接 CountUp。
- **未提交**：按约束未执行 `git commit/add/reset/checkout/stash`；工作树仍包含原有未提交改动与并发 Codex 的 core 改动，提交前需按范围核对。
