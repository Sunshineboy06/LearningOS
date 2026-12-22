# ZCode P2 工作流 A 状态（Z2 宿主/路由 P2）

- 状态：完成（A 项 1–4 全部修复并补测试；加分项 5 的三项均已完成，其中英语 Coach 仅在不改 `EnglishView.svelte` 的范围内完成）
- 日期：2026-12-22
- 可写范围：`src/App.svelte`、`src/components/ice/host/**` 及其测试、本文件、`NEEDS-p2-A.md`；未触碰 `src/lib/**`、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`src/views/**`、`src/components/CompanionPanel.svelte`、`src/components/reading/**`、`src/components/ice/avatar|progress|chat/**`、`package.json`/lock、构建配置、`.env`/密钥、R2–R5 验收证据。

## 改动文件

修改：

- `src/App.svelte`
  - **搜索/等待一致性**：`commitRoute` 增加 `routeCommitSeq`，`waitForIceRoute` 等待器在同类路由重复提交时也能即时 resolve；`navigateForIce` 接收 `navigation` 与 `AbortSignal`，路由懒加载失败时快速返回失败而不是等 4s 超时。
  - **懒加载拆分与失败重试**：`isViewLoaded(name, target)` / `preloadView(name, target)` 支持 `target`，`english` 拆为 `english:coach`（`EnglishView`）与 `english:read`（`LibraryView`）两个独立缓存/预加载单元，互不阻塞；`preloadView` 返回 `Promise<boolean>` 并在失败时不缓存，`applyRoute` / 路由 effect / `retryViewLoad` 配合 `viewLoadFailure` 渲染「加载失败 + 重试」界面；`warm(name, hash)` 按链接 hash 预加载对应英语单元。
  - **阅读路由同步**：`onHashChange` / `applyRoute` / `commitRoute` 更新 route，`initialTab` 随 route 传给 `ReadingHomeView`（B 已让组件监听 prop/hashchange/popstate）；`handleReadingTabChange` 保持原有 URL 同步；未重新引入 `{#key}` 强制重挂载。
  - **英语 Coach handoff**：`navigateForIce` 对 `english_coach` + `sessionId` 在导航前递增 `englishCoachViewKey`（模板 `{#key}` 使同路由也重新挂载 `EnglishView` 以消费 handoff）；abort / 加载失败 / 工作区未打开时清理 handoff；路由提交后用 `waitForEnglishCoachWorkspace` 校验真实 Coach 工作区已打开，否则返回失败并清理。
  - **跨工作流接线**：给 `<LoadedLibrary ...>` 传入 `namespace="english"`（与 B 约定的 prop 名，B 已实现）。
- `src/components/ice/host/effectQueue.ts`
  - `resolveIceNavigate` 的 `search` 目标改用 `URLSearchParams` 构造 `hashPath`（与 App `parseHash`/`routeToHash` 完全一致）。
  - `pageMatches` 改为规范化比较：`URLSearchParams` 解析并规范化 route/query（path 去尾斜杠、`/library`→`/reading`、`/today|/home`→`/`、`tab`/`mode` 小写、`/reading?tab=daily` 等价 `/reading`、`/search?mode=all` 忽略、query 按 key/value 排序），`%20`/`+`、中文、`+`、`&`、`?`、`=`、`%` 按解码值比较。
  - `IceEffectAdapter` 新增可选 `verifyTarget(navigation, context)`，`runNavigate` 在 route 匹配后执行真实 DOM 校验；`navigate` 增加可选 `signal` 参数。
  - `runDomEffect` 失败回执保留 `visible:false`（当动作返回可见失败时）。
- `src/components/ice/host/IceHost.svelte`
  - 面板懒加载 `ensurePanelModule` 返回 `Promise<boolean>`，共享单个 `panelLoadPromise` 避免并发竞态；失败不缓存，重试/再次打开可重新加载。
  - `open_ice` 动作改为 `openPanelForAction(signal)`：先展开面板并等待模块加载，再 `tick()` 后校验真实 DOM（`[data-ice-panel]` 存在、无 `aria-hidden="true"`、`is-open`、非 `is-hidden`、`isElementVisible`）；加载失败返回 `{ok:false, visible:false, message:'Ice 面板加载失败'}`，取消返回 `{ok:false, message:'已取消'}`，可见失败返回 `Ice 面板不可见`。
  - `adapter.verifyTarget` 对 `reading` 目标轮询校验真实 DOM：`[role="tab"][data-tab="<section>"][aria-selected="true"]` 且同 section 的 `[data-panel]` 可见（默认 section 为 `daily`），失败返回 `阅读分区未切换`。
  - `IceHost` 的 `onNavigate` / adapter `navigate` 传递 `navigation` 与 `signal`；`perform` 把 `signal` 传入动作方法。
  - 新增测试用 `loadPanel` prop（生产默认动态 import `CompanionPanel.svelte`）。
- `src/components/ice/host/actions.ts`
  - `performElementEffect` 的 `focus` 校验 `document.activeElement` 实际为目标本身或其后代（`target.contains(active)`），否则返回 `{ok:false, message:'目标无法聚焦'}`。
  - `readingHomeActions` 点击 tab 后轮询确认 `aria-selected="true"` 且对应 `[data-panel]` 可见；失败分别返回 `未切换` / `未打开` / `不可见`。
- `src/components/ice/host/pageContext.ts`
  - `readSelectionText` 限定主内容区：优先 `.main-area`，其次 `main, [role="main"]`，再回退 `body`/`documentElement`；anchor/focus 两端都必须落在主内容区。
  - 排除表单控件（`input/textarea/select/button/option`）与任何可编辑 `contenteditable`（`""`、无值属性、`true`、`plaintext-only` 等；允许 `contenteditable="false"`），并识别 `isContentEditable`；聚焦中的编辑控件也会抑制选择（聚焦按钮不误伤页面选区）。
- `src/components/ice/host/types.ts`
  - `IcePageAction` 的 `run/focus/scroll/highlight` 增加可选 `signal?: AbortSignal` 参数。
- `src/components/ice/host/HostHarness.svelte`
  - 移除导航时自动同步 `readingTab` 的行为（不再掩盖真实 `ReadingHomeView` 未切 tab 的问题，对应新增 stale DOM 失败测试）；转发 `loadPanel`。
- `src/components/ice/host/effectQueue.test.ts`：更新 `search` 编码预期并新增 3 条测试（含空格/中文/`+`/`&`/`?`/`=`/`%` 查询、`%20` 与 `+` 两种上下文、literal `+`、错误关键词、path/`daily` 规范化、`verifyTarget` 失败/成功）。
- `src/components/ice/host/actions.test.ts`（新建）：focus 成功/后代成功/无法聚焦失败/不可见失败；阅读 tab 动作未选中/面板不可见/成功三类回执。
- `src/components/ice/host/pageContext.test.ts`：新增 3 条测试（主内容区与端点范围、`main` 回退、表单控件/各 contenteditable 变体/`contenteditable="false"`/聚焦输入框）。
- `src/components/ice/host/IceHost.test.ts`：新增 5 条测试（`open_ice` 加载失败→失败回执→重试成功、并发打开共享一次加载、abort 取消；路由提交但 reading DOM 未切换时回执失败；原有 reading 动作保持）。
- `src/components/ice/host/RealReadingHarness.svelte`（新建，仅测试）：挂载真实 `ReadingHomeView` + 真实 `IceHost`，模拟 App 路由提交（不重挂载组件、依赖组件自身 prop/hashchange 同步）。
- `src/components/ice/host/readingReal.integration.test.ts`（新建）：3 条真实 `ReadingHomeView` 集成测试（Ice `navigate` section 回执 + 真实 tab/panel、`open_discover` 真实点击回执、hashchange 前进/后退切换 `shelf→discover→daily`）。
- `src/components/ice/host/coachHandoff.ts`（新建）：`isEnglishCoachWorkspaceVisible` 与 `waitForEnglishCoachWorkspace`（校验 `.main-area .english-coach-page` 下无 `.coach-loading` 且存在 `.coach-workspace`，支持超时/abort/路由检查）。
- `src/components/ice/host/coachHandoff.test.ts`（新建）：工作区判定、等待成功、超时、abort、离开路由失败。
- `src/components/ice/host/englishHandoff.integration.test.ts`（新建）：用真实 `EnglishView`（mock 会话读取）验证同路由 handoff 在重挂载后打开指定会话、handoff 被消费清空；boot 失败时工作区校验为 false 且 handoff 被清理。
- `docs/requests/learningos-night/STATUS-zcode-p2-A.md`、`docs/requests/learningos-night/NEEDS-p2-A.md`（本文件与需求记录）。

## 未做项 / 说明

- 未修改 `src/views/EnglishView.svelte`：通过 App `{#key englishCoachViewKey}` 重挂载让同路由 handoff 生效；工作区校验只能确认 `.coach-workspace` 出现，无法从 DOM 精确核对 `sessionId`（无 `data-session-id` / 回调），已记入 `NEEDS-p2-A.md`。
- 未处理 QA Z2 的「课堂/备考/阅读页侧边伴学面板与根级 Ice 球/面板双入口」问题（不在本任务 A 1–5 清单内，仍开放）。
- 未在 UI 增加「选区会发送给模型」提示（`CompanionPanel.svelte` 不属于本工作流可写范围）。
- 未运行 `npm test`、`npm run build`、`npm run check`、全量浏览器走查（按任务要求由主会话合并后执行 `npm run check`）。
- 未新增完整 `App.svelte` 挂载测试：App 路由/懒加载拆分/失败重试/handoff 编排通过 Svelte 编译检查 + 真实组件集成测试（`ReadingHomeView`、`EnglishView`、`coachHandoff`）覆盖，未单独挂载整棵 App；这是本工作流的测试覆盖风险。
- 浏览器动态 import 失败缓存的边界：`preloadView` 重试会再次调用动态 `import()`；若具体浏览器缓存了失败的 chunk 模块，重试可能仍失败，需要刷新页面（已在此记录，未改构建配置）。

## 测试命令与准确结果

1. 任务指定定向测试（最终一次运行，包含全部新增测试）：
```
cd /d C:\Users\21715\Desktop\learningosNext
npx vitest run src/components/ice/host src/components/navigation.test.ts src/components/companionPref.test.ts src/components/companionHotkey.test.ts --maxWorkers=2 --minWorkers=1
```
结果（退出码 0）：
- **Test Files 12 passed (12)**
- **Tests 90 passed (90)**
- 耗时 8.85s；无 stderr 警告
- 其中 `src/components/ice/host` 9 个文件 72 项：`effectQueue.test.ts` 16、`IceHost.test.ts` 19、`actions.test.ts` 5、`pageContext.test.ts` 12、`readingReal.integration.test.ts` 3、`englishHandoff.integration.test.ts` 2、`coachHandoff.test.ts` 2、`routes.test.ts` 9、`orbPrefs.test.ts` 4；`navigation.test.ts` 12、`companionPref.test.ts` 3、`companionHotkey.test.ts` 3。

2. `src/App.svelte` Svelte 编译/警告检查（不是 `npm run check`，因主会话合并后统一运行 svelte-check）：
```
cd /d C:\Users\21715\Desktop\learningosNext
node --input-type=module -e "import fs from 'node:fs'; import { preprocess, compile } from 'svelte/compiler'; import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'; const src = fs.readFileSync('src/App.svelte','utf8'); const pp = await preprocess(src, vitePreprocess(), { filename: 'src/App.svelte' }); const out = compile(pp.code, { filename: 'src/App.svelte', generate: 'client' }); console.log('App compiled ok, warnings:', out.warnings.map(w=>w.code+': '+w.message).join(' | ') || 'none');"
```
结果：`App compiled ok, warnings: none`。

3. 说明：测试运行期间观察到 B 的 `ReadingHomeView.svelte`（prop/hashchange/popstate 同步）与 `LibraryView.svelte`（`namespace` prop）已落盘，本工作流的真实 `ReadingHomeView` 集成测试与 App `namespace="english"` 接线与之一致；未编辑 B/D 文件。

## 边界确认

- 未执行任何 git 命令；未安装/升级依赖；未发起外网请求；未创建大证据目录；未修改 `src/lib/**` 契约文件、`src/views/**`、`CompanionPanel.svelte`、`src/components/reading/**`、`src/components/ice/avatar|progress|chat/**`、`package.json`/lock、构建配置、`.env`/密钥或 R2–R5 验收证据。
- 总指挥既有 P0/P1 修复（pointer-events、panelContext/lessonSpaceId、CompanionPanel 默认 `#/ice` 旧路径、ReaderView `.aligned-split .pdf-stage` 高度、IceHost/PanelStub 已有测试）均未回退。
