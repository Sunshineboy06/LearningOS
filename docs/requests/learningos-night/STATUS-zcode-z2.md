# STATUS zcode-z2（UI 集成 / 根级 Ice 宿主 / 路由 / 页面上下文采集）

- 状态：完成
- 日期：2026-12-22
- 独占范围：`src/App.svelte`、`src/components/companionPref.ts`、`src/components/companionHotkey.ts`、新建 `src/components/ice/host/**` 及测试、`STATUS-zcode-z2.md`、`NEEDS-z2.md`。
- 未触碰：`src/lib/**`、`src/views/**`（Z3/Z4/Z5）、`src/components/reading/**`（Z5）、`src/components/motion/**`（Z8）、`src/components/CompanionPanel.svelte` / `src/components/ice/chat|avatar|progress/**`（Z1）、`src/components/navigation.ts`、发布/构建配置、`package.json`/lock；无 Git 操作、无依赖安装、无外网访问、未读取密钥/账户。

## 改动文件

修改：
- `src/App.svelte`：根级挂载 `IceHost`；接入独立阅读路由与主导航「阅读」；旧链接兼容；英语阅读命名空间；导航懒加载与英语分支；导航等待器（route ready）；Coach handoff 预处理；底部 6 项导航与 7 列布局；伴学提示文案更新。
- `src/components/companionPref.ts`：新增悬浮球位置（`lo.iceHost.orbPos.v1`）、展开偏好（`lo.iceHost.expanded.v1`）、`clampIceOrbTop` / `defaultIceOrbPosition` 及存取函数。
- `src/components/companionHotkey.ts`：新增 `hasCompanionToggle()`（既有快捷键行为与测试不变）。

新建 `src/components/ice/host/`：
- 逻辑：`routes.ts`（AppRoute 包装、独立阅读 / 英语阅读命名空间、旧 `#/library` 兼容、section/page/title 映射、reader 返回标签）、`pageContext.ts`（`buildIcePageContext`、选区/可见条目/可见性、`clonePageContext`）、`effectQueue.ts`（语义路由解析、串行队列、回执校验、authorization 等待）、`actions.ts`（阅读空间真实 tab 动作、元素动作默认实现）、`types.ts`、`liquidAction.ts`。
- 组件：`IceHost.svelte`（根级宿主：上下文发布、`setIceUiHandler` 注册、面板懒挂载、Toast、步骤状态、Esc、选区/滚动监听）、`IceOrb.svelte`（液态玻璃悬浮球、拖动/贴边吸附、步骤环与步骤胶囊、减少动效）、`IceAuthorizationCard.svelte`（真实确认卡：逐项纯文本展示 params、允许本次 / 允许本次会话 / 拒绝、Esc/遮罩拒绝、焦点圈定）。
- 测试辅助：`HostHarness.svelte`（测试专用模拟 App 路由提交与阅读/Coach 最小 DOM，生产不引用）、`PanelStub.svelte`（测试专用 CompanionPanel 桩，生产不引用）。
- 测试：`routes.test.ts`（9）、`pageContext.test.ts`（9）、`effectQueue.test.ts`（13）、`orbPrefs.test.ts`（4）、`IceHost.test.ts`（14）。

## 已实现要点

1. **根级 Ice 宿主**
   - `App.svelte` 在 `.app-shell` 根级挂载 `<IceHost route={route} onNavigate={navigateForIce} onBeforeNavigate={prepareIceNavigation} />`，路由切换不卸载；面板打开后保持挂载，收起/切到英语 Coach 时仅隐藏（`visibility/opacity/transform`），会话与输入草稿不丢；步骤状态在切路由与执行中保留。
   - 气泡/面板切换 220ms 缓出（减少动效禁用）；执行跨页动作时自动收起为悬浮球并显示步骤胶囊与进度环，完成后停在球上显示「已完成 N 步」；若用户上次偏好展开（`lo.iceHost.expanded.v1`）则在 900ms 无后续步骤后自动展开面板。
   - 步骤失败时球进入 error 态（红色环/边框、`未完成：…` 可点击胶囊），点击胶囊或球打开面板，不伪报成功。

2. **悬浮球与 Coach 入口**
   - 悬浮球 56px 液态玻璃（动态加载 `components/glass/liquid` 的 `liquid` 动作，失败时有磨砂玻璃 CSS 兜底）；可拖动（pointer 事件 + 捕获，位移阈值 5px 区分点击），松手按左右半屏吸附最近边、垂直位置夹在视口内，位置写入 localStorage；保留步骤环（running 旋转环 / done 实心环 / error 局部环）与步骤序号徽标。
   - 键盘：原生 button 可 Tab/Enter/Space 操作，`aria-label` 随步骤/展开态更新，`aria-expanded`/`aria-controls` 完整；全局 `Esc` 收起面板（确认卡打开或原生 dialog 打开时不抢占）。`resize` 时重新夹取位置。
   - 英语 Coach 路由（`#/english` 及 `?tab=writing|translate|speaking|listening|expressions`）：显示液态玻璃 Coach 入口胶囊（点击聚焦 Coach 输入框），不渲染普通 Ice 悬浮球/面板；页面上下文仍发布为 `page: 'coach'`。英语阅读 `#/english?tab=read` 渲染 `LibraryView`，显示 Ice 悬浮球。

3. **页面上下文采集（IcePageContext）**
   - 采集 route（`#` + app hash）/page（types.ts 联合类型）/title/tab/spaceId/lessonId/articleId/examPlanId/selection/visibleItems/pending/availablePageActions；`space-detail` 带 tab、`read` 带 articleId+tab、`review` 带 tab+spaceId、`exam` 带 examPlanId、`settings` 带 focus→tab、`reading` 带 tab、`english?tab=read` → `page:'library', tab:'read'`、`english` → `page:'coach'`。
   - 选区来自 `document.getSelection()`（排除 input/textarea/contenteditable，清洗/截断 400 字，`selectionchange` 120ms 防抖）；`visibleItems` 从 `.main-area` 的 `[data-ice-item]` 与可见 h1/h2/h3 去重截断（12 条）；滚动 180ms 防抖、路由提交后 0/60ms 补采；`pending` 支持页面传入并在确认卡打开时显示「等待确认：…」。
   - 所有变化通过 `$effect` 调用 `setIcePageContext`（core 会做快照裁剪）；effect handler 每次同步刷新上下文并回写，保证回执与页面一致；Z1 的 `CompanionPanel` 已通过 `getIcePageContext()` 接入 `sendChatMessageStream` 的 `ice` 入口（Z2 未改 Z1 文件，仅确认接线）。

4. **UI effect 串行执行队列与真实回执**
   - `createIceEffectQueue` 逐步串行（每次等待上一步完成；可中止；失败不阻塞后续；观察回调异常不影响队列）；`executeIceEffect` 永不抛错，失败一律 `{ok:false,message}`。
   - `navigate` 仅接受语义路由表（today/space/lesson/article/exam/review/words/footprints/english_coach/settings/search/import/reading），校验参数白名单、必填、标识符（禁止 URL/路径分隔/空格回车等）、设置分区白名单、阅读分区白名单、搜索词长度与控制字符；映射为 App hash 并调用 App `navigateForIce`（等待目标 route 提交且视图已渲染，4s 超时）；随后校验实际 `page`（含 `coach`/`english` 兼容）、`route` 与 spaceId/lessonId/articleId/examPlanId，不符返回 `未到达目标页面`；`waitFor:'route_ready'|'target_visible'` 均按真实状态判定。
   - `focus/highlight/scroll/open_panel` 只接受当前 `availablePageActions` 中声明的动作名；`open_panel` 执行动作，其余优先动作自定义实现或解析元素（focus/scrollIntoView/900ms 呼吸高亮环），元素不存在或不可见返回失败；阅读空间四个 tab 动作真实点击 Z5 `ReadingHomeView` 的 `[role=tab][data-tab]` 并校验 `[data-panel]` 可见；`open_ice` 展开根级面板；`open_companion` 调用页面已注册的伴学开关（`hasCompanionToggle()`）。
   - `toast` 纯文本显示（最长 500 字、3.6s 自动消失、最多 3 条），空文本失败。
   - `request_authorization` 等待真实点击：确认卡逐项展示 params（已知字段中文化、文件预览与 content 相同时去重、内容用 `<pre>` 纯文本展示、超长可滚动），按钮「拒绝 / 允许本次会话 / 允许本次」，Esc/遮罩/关闭返回 `{ok:false,message:'已拒绝'}`，中止返回「已取消」；批准返回 `{ok:true,approved:true,scope:'once'|'session'}`，未知/拒绝不伪报成功；文件后端仍由 core `files.ts` 校验 grant，UI 不写文件。
   - 中止信号：开始前/导航等待中/确认卡等待中均返回 `{ok:false,message:'已取消'}`。

5. **独立阅读路由、主导航与英语命名空间**
   - `src/components/ice/host/routes.ts` 包装 `navigation.ts`（未改该文件）：`#/reading` 及 `?tab=daily|shelf|discover|import` → `{name:'reading'}` 渲染 Z5 `ReadingHomeView`（传 `initialTab`、`onTabChange` 同步 URL `replaceCurrentHash`、`onNavigate`、`openArticle` 等）；旧 `#/library`（含 query）规范化为 `#/reading`；`#/sites` 按 Z5 最终说明保留完整发现页 `SitesView`（不属于 `#/reading` 重定向）；`#/english?tab=read` → 英语阅读书架（既有 `LibraryView`，独立命名空间）；`#/english` → 英语 Coach（`EnglishView`）。
   - 主导航 6 项：今天 / 课程 / 阅读 / 英语 / 备考 / 足迹；「阅读」指向 `#/reading`（section `reading`），「英语」指向 `#/english?tab=read`；待学词/卡片角标迁移到对应项；移动端底部导航改 7 列（含更多）；英语页签 读 → `#/english?tab=read`、词 → `#/words`、练 → `#/english`；英语 `读` 的次级入口改为「独立阅读」链接，`词` 保留词本/背单词。
   - `App.svelte` 所有路由解析/构建/标题/section/页面访问路径改用 `parseAppHash/appRouteToHash/canonicalAppHash/routeToAppPathOnly/appRouteSection/titleForAppRoute`；`readerOrigin` 回退标签改为「阅读」；`trackRouteVisit`、来源往返、隐私返回哈希同步适配。

6. **跨工作流接线**
   - Z5：`ReadingHomeView.svelte` 已懒加载接入 `#/reading`（含 `initialTab` 与 tab 回调），未改 Z5 文件；`#/sites` 保持 `SitesView`。
   - Z1：根级面板懒挂载 `CompanionPanel.svelte`（`title="Ice"`，当前 props 与 Z1 完成版兼容）；页面上下文由 Z1 自行读取 `getIcePageContext()`；`nav.open_english_coach` 带 `sessionId` 时通过 `writeEnglishCoachHandoff` 复用 Z1/EnglishView 已有会话通道。
   - Z3/Z4：`ReaderView` / `ExamPrepView` 既有 props 未变，App 现有接线继续有效（Z3 的 `backLabel` 由 App 传「阅读」，Z4 的 `QuickExamForm` 经现有 `onNavigate` 创建后进入 `/exam/:id`）；无需改 Z3/Z4 文件。
   - Z8：未在 App 导航/页签接入 `AnimatedBackground` / `TransitionPanel`（可选、避免改动既有导航 DOM/样式）；Z8 原语已由 Z1/Z5 实际使用。`HostHarness.svelte` 的 4 条 `state_referenced_locally` 警告已用 `untrack` 修复，之前各 STATUS 中关于 Z2 HostHarness 的警告已过时。

## 测试命令与准确结果

1. 定向测试（最终一次运行）：
```
npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1
→ Test Files 8 passed (8)
→ Tests 67 passed (67)
```
其中新增 `src/components/ice/host` 5 个文件 49 个测试：`routes.test.ts` 9、`pageContext.test.ts` 9、`effectQueue.test.ts` 13、`orbPrefs.test.ts` 4、`IceHost.test.ts` 14；既有 `navigation.test.ts`、`companionPref.test.ts`、`companionHotkey.test.ts` 全部通过。
覆盖：语义路由表所有目标与非法参数、effect 串行顺序/失败继续/中止、导航真实回执与 mismatch 失败、声明动作与未声明拒绝、toast、确认卡 once/session/拒绝/Esc/遮罩与 params 纯文本展示、悬浮球展开/收起/Esc/拖动吸附/位置记忆/步骤环与步骤胶囊/错误态、Coach 入口与聚焦、页面上下文（route/page/title/tab/实体 ID/选区/可见条目/pending/actions）与路由更新、阅读动作真实 DOM 回执、Z5 路由返回/旧链接规范化。

2. 类型检查（最终一次运行）：
```
npm run check
→ svelte-check found 0 errors and 0 warnings
```
（退出码 0；Z2 相关文件与全工作树均 0 错误 0 警告。此前一次运行曾被其他工作流 `src/components/exam/QuickExamForm.svelte` 的 2 条警告导致非 0，现已由对应工作流消除；Z2 未改该文件。）

未运行：全量 `npm test`、`npm run build`、500 项浏览器走查（按夜间计划只做定向验证）。

## 遗留问题 / 说明

- 见 `docs/requests/learningos-night/NEEDS-z2.md`：其余页面语义动作未注册（可用 `IceHost` 的 `actions` prop 扩展）、英语书架 `LibraryView` 仍列通用阅读文章（Z5 后续可过滤）、`#/reading?tab=` 浏览器前进/后退不切换内部 tab（Z5 组件边界）、步骤环为不确定态（缺总步数）、`#/sites` 保持完整发现页、未做 App 全量挂载测试与 Z8 导航动效接入。
- 未修改 `src/components/navigation.ts`（非 Z2 可写文件），独立阅读/英语阅读解析全部在 `src/components/ice/host/routes.ts` 包装；既有 `navigation.test.ts` 未受影响。
- 未做真实浏览器视觉走查（夜间约束）：悬浮球液态玻璃、拖动手感、确认卡窄屏与暗色主题建议早晨在真实浏览器复核。

## 领队复核（03:31）

- 独立复跑 `npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1` → 8 文件 67/67 通过。
- 独立运行 `npm run check` → `svelte-check found 0 errors and 0 warnings`，退出码 0。
