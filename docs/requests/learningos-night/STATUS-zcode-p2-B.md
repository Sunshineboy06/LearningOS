# ZCode P2 工作流 B 状态（Z5 阅读链接与 tab 同步）

- 状态：完成（可写范围内修复完成，定向测试 22/22 通过；英语书架还需 A/App 在工作流 A 中给 `LibraryView` 传 `namespace="english"`，见 `NEEDS-p2-B.md`）
- 日期：2026-12-22

## 改动文件

修改：

- `src/views/ReadingHomeView.svelte`
  - 「英语板块」链接改为 `#/english?tab=read`，`onNavigate` 同步改为 `/english?tab=read`。
  - 新增路径感知的 `readLocationTab()`：只在 `#/reading`、`#/library` 相关 hash 上解析 `?tab=`，避免干扰其他路由。
  - 新增 `$effect` 响应 `initialTab` prop 变化：仅在合法值变化时切换内部 tab，不触发 `onTabChange`，也不会因点击 tab 反向重跑；`undefined`/非法值不重置当前 tab。
  - 新增 `onMount` 监听 `hashchange` 与 `popstate`：`#/reading?tab=shelf|discover|import|daily` 或 `#/library?tab=...` 同步内部 tab；`#/reading`、无 tab 或非法 tab 回到 `daily`；其他路由（如 `#/english?tab=read`）不响应；卸载时移除监听；tab 相同则跳过，避免与 `onTabChange`/URL 同步死循环。
  - 点击 tab 仍走 `setTab` → `onTabChange`，行为不变。
- `src/views/LibraryView.svelte`
  - 新增可选 prop `namespace?: 'english' | 'reading'`（缺省保持既有展示，兼容旧调用与既有测试）。
  - 传入 `namespace` 时，按与 core `listReadingArticles` 一致的规则过滤：`(article.readingNamespace ?? (article.role === 'english-reading' ? 'english' : 'reading')) === namespace`，并同时排除 `spaceId` 已归属课程的资料（与 core `listReadingArticles` 的 `!a.spaceId` 一致）；过滤后的列表用于书架、其他资料、继续阅读与字数统计。未传 `namespace` 时列表来源与分组逻辑完全不变。
  - 既有「英文阅读 / 其他资料 / 继续阅读 / 整理分组 / 导入 / 删除 / 补回原件」逻辑保留。
- `src/components/reading/ReadingShelf.svelte`
  - 两处英语阅读/板块链接改为 `#/english?tab=read`（原第 226、240 行）。
  - 顺手修复 QA Z5 P3：`.cover` 过渡从 `transform + box-shadow` 缩减为仅 `transform`（hover 仍保留阴影直接切换，减少动效下关闭 transform）。
- `src/components/reading/ReadingImport.svelte`
  - 底部「英语精读材料请到英语板块导入」链接改为 `#/english?tab=read`。
- `src/components/reading/DiscoverPane.svelte`
  - 顺手修复 QA Z5 P3：`.site` 过渡从 `transform + background-color + border-color` 缩减为仅 `transform`（hover 颜色直接切换，减少动效下关闭 transform）。
- `src/views/ReadingHomeView.test.ts`
  - 更新英语链接断言为 `a[href="#/english?tab=read"]` 与 `onNavigate('/english?tab=read')`。
  - 新增 2 条测试（共 7 条）：
    - `initialTab` prop 变化时切换 tab、真实 `aria-selected="true"` 与对应 `[data-panel]` 可见、`undefined` 不重置、外部同步不触发 `onTabChange`、用户点击只触发一次；
    - `hashchange` / `popstate` 下 `#/reading?tab=shelf` → `#/reading` 回 `daily`、`#/library?tab=import`、非法 tab 回退、其他路由不劫持、无重复 `onTabChange`。
- `src/views/LibraryView.test.ts`
  - 新增 2 条 namespace 测试（共 4 条）：
    - `namespace="english"` 时显示显式 `readingNamespace: 'english'` 与 `roleOverride: 'english-reading'` 的文章，通用 `readingNamespace: 'reading'` 文章与未归属课程材料不出现；
    - `namespace="reading"` 时通用阅读文章可见、英语阅读文章不出现。
- `docs/requests/learningos-night/STATUS-zcode-p2-B.md`、`docs/requests/learningos-night/NEEDS-p2-B.md`（本文件与需求记录）。

新建（仅测试用）：

- `src/views/ReadingHomeViewHarness.svelte`：测试用薄壳（与既有 `VocabViewRouteHarness.svelte` 同模式），暴露 `setInitialTab` 以在不重挂载的情况下更新 `initialTab` prop；不进入生产页面。

未修改：

- `src/views/TodayView.svelte`、`src/components/reading/TodayReadingEntry.svelte`：已检查 `TodayView` / `TodayReadingEntry` / 其余 `src/components/reading/**`，未发现仍指向 `#/english` 的阅读入口（`TodayReadingEntry` 仅在说明文字中提到「英语板块」，无链接）；无需修改。
- 未改 `src/App.svelte`、`src/lib/**`、`src/components/ice/**`、`src/components/CompanionPanel.svelte`、`src/views/ReaderView.svelte`、`package.json`/lock、构建配置、`.env`/密钥、R2–R5 证据。
- 未执行任何 git 命令、未安装依赖、未发起外网请求、未运行 `npm test` / `npm run build` / 全量浏览器走查（按任务要求只跑定向测试，`npm run check` 由主会话合并后运行）。
- 未引入 `{@html}` / `innerHTML`；新增代码无网络请求。

## 实现细节与边界说明

- **ReadingHomeView 同步**：
  - prop 变化与 hash 变化都直接更新内部 `tab`，不调用 `onTabChange`，防止 URL 拥有者（App）与组件互相触发。
  - 路由判定仅匹配 `/reading` 与 `/library`（兼容末尾斜杠），`#/english?tab=read`、`#/settings`、`#/spaces` 等不会被误处理。
  - 初始挂载优先使用合法 `initialTab`，其次合法 hash `?tab=`，否则 `daily`（保持原行为）。
- **LibraryView 过滤**：
  - `namespace` 在 `refreshAll` 内同步读取（在 `$effect` 首次调用中可被追踪），因此 prop 变化可重新加载过滤结果。
  - 传入 `namespace` 时课程资料处理：按 core `listReadingArticles` 语义排除 `spaceId` 已归属课程的文章；未归属课程且有效命名空间为 `reading` 的课程资料也不会出现在 `namespace="english"` 的英语书架；不带 `namespace` 时原有「其他资料」分组保持不变。
  - 「继续阅读」的候选文章也来自过滤后的列表，避免英语书架出现通用阅读文章。
- `ReadingImport` 的文件/链接导入仍沿用既有 `roleOverride: 'course-material'` 变通（core 现已支持 `ImportOptions.readingNamespace`，但本任务未扩大范围修改导入链路；其有效命名空间仍为 `reading`，与过滤规则兼容）。

## 测试命令与结果（准确）

命令：

```
cd C:\Users\21715\Desktop\learningosNext
npx vitest run src/views/LibraryView.test.ts src/views/ReadingHomeView.test.ts src/views/TodayView.test.ts src/components/reading/DailyPushPanel.test.ts src/components/reading/TodayReadingEntry.test.ts --maxWorkers=2 --minWorkers=1
```

结果（2026-12-22）：

- **Test Files 5 passed (5)**
- **Tests 22 passed (22)**
  - `src/views/LibraryView.test.ts`：4 passed（既有 2 + 新增 2）
  - `src/views/ReadingHomeView.test.ts`：7 passed（既有 5 + 新增 2）
  - `src/views/TodayView.test.ts`：1 passed
  - `src/components/reading/DailyPushPanel.test.ts`：8 passed
  - `src/components/reading/TodayReadingEntry.test.ts`：2 passed
- 两次运行耗时分别约 4.45s / 9.02s（波动来自并行环境，均全部通过）。
- stderr：`src/views/LibraryView.test.ts` 既有样例句本地 `127.0.0.1:3000 ECONNREFUSED / ::1:3000 EACCES` 错误输出（与 Z5/QA 记录一致），不影响测试通过；其余测试无 stderr 警告。

## 未完成 / 风险

- **App 尚未传入 `namespace="english"`**（截至本记录写入时，`src/App.svelte` 的 `<LoadedLibrary>` 还未带该 prop；A 工作流正在并发修改 `src/App.svelte`）。在 A 接线前，`#/english?tab=read` 仍会按缺省行为展示未过滤列表；接线后即生效，详见 `NEEDS-p2-B.md`。
- 未运行 `npm run check`（按任务要求由主会话合并后运行），因此未做过全树 svelte-check；定向测试编译无 Svelte 警告。
- `ReadingHomeViewHarness.svelte` 为测试专用辅助文件，需随测试保留；无产品运行时影响。
