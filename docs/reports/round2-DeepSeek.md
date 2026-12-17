# 第二轮界面执行报告 · DeepSeek

日期：2026-12-18。状态：**已完成**。用户确认本轮不出 D1/D2 示意图，直接实现；F1、F2、F3 界面、F4、L1、L2、L4、D1 界面、D2 界面均已实现，并经 Codex 在 `docs/reports/round2-acceptance-Codex.md` 中复验通过（F2、D2 排版、InsightsPane.test 类型的退回项已修复并关闭）。Codex 底层（D1、D2、F3）的独立验收见 `docs/reports/round2-acceptance-DeepSeek.md`。

## 逐项完成情况

### F1：旧地址 `#/analytics` 原地改写

- `src/App.svelte` 增加 `canonicalHash()` / `replaceLegacyHash()`：解析到 analytics 时用 `history.replaceState` 改成 `#/footprints?tab=stats`，挂载时与 `hashchange` 时执行，不新增历史记录。
- 实测：直开 `#/analytics` 与 hash 导航都落到 `#/footprints?tab=stats`；Codex 复测后退一次即回书架。
- 截图：`f1-before-1440-analytics.png`、`f1-after-1440-analytics.png`。

### F2：统一「未配置 AI」提示与「去设置」

- 统一文案「还没配好 AI。可以用账号登录，也可以自己填 API Key」，按钮统一「去设置」，跳到 `设置 › AI`（`#/settings?tab=ai`）。涉及 `CompanionPanel`、`ExerciseCard`、`ExercisesSection`、`WordCard`、`reader/AlignedCopyModal`、`reader/BilingualPane`、`reader/ReaderChatPanel`、`spaces/MemoryTab`、`AnalyticsView`。
- 退回修复：`WordCard.svelte` 语境释义区改为统一提示（保留功能说明）和「去设置」按钮；`ExerciseCard.svelte` 的 `no-key` 错误分支、`ExercisesSection.svelte` 的 `no-key` 提示改为同一文案与按钮。Codex 复验通过。
- 截图：`f2-after-1440-chat.png`、`f2-after-1440-wordcard.png`（改前截图未单独留存，见「改前截图缺口说明」）。

### F3：`洞察与成长故事` 按课程筛选（界面）

- `src/components/footprints/InsightsPane.svelte` 增加「全部课程」下拉（`#insights-space-filter`），读取 `listSpaces()`，筛选时调用 `listInsights({ spaceId })` / `getGrowthStories(12, { spaceId })`，含空结果说明；筛选只影响列表，不触发 AI。
- 新增 `src/components/footprints/InsightsPane.test.ts`（1 项通过），mock 返回类型已改为 `Promise<unknown[]>`，`npm run check` 0 错误 0 警告。Codex 界面实测甲/乙/全部筛选通过。
- 截图：`f3-after-1440-insights.png`（新功能，无改前截图）。

### F4：英语书架去掉顶部「继续阅读」条

- `src/views/LibraryView.svelte` 删除顶部 `resume-card` 的标记、状态、样式和导入；保留底部「继续阅读」摘录区与词条卡，保留 `start / continue / again` 三种状态（`开始阅读`、`继续阅读`、`再读一遍`）。
- 实测：进度写入 0 / 0.4 / 1 并重载，底部唯一标题/按钮依次为「开始阅读」「继续阅读」「再读一遍」，每种状态都有 1 张词条卡，`resume-card` 数量为 0，无报错、`scrollWidth === clientWidth`；点击按钮带上次页码（`?page=3`，与 Codex 复测一致）。无未使用选择器警告。
- 截图（1440 与 375 各改前/改后）：`f4-before-1440-top.png`、`f4-before-1440-bottom.png`、`f4-after-1440-bottom.png`、`f4-before-375-top.png`、`f4-before-375-bottom.png`、`f4-after-375-top.png`、`f4-after-375-bottom.png`。

### L1：漂浮单词背景只加到「发现」

- 新增 `src/components/english/FloatingWordsBackdrop.svelte`，`LibraryView.svelte` 与 `SitesView.svelte` 共用；词池取已收藏单词，不足时用内置 15 个常用词补充；每隔 1600ms 上浮一个词；尊重 `prefers-reduced-motion`（静态展示 10 个词、`animation: none`）；标签页不可见时暂停；鼠标光圈浅色 `color-mix(in srgb, var(--paper) 70%, transparent)`（深色主题 `var(--ink) 8%`）；容器 `pointer-events: none`，内容和按钮可点。
- 实测：发现页背景数量 1、动画名含 `floating-word-rise`；浅色光圈 RGB 约 0.929/0.953/0.976 @0.70，深色约 0.937/0.957/0.984 @0.08；词本/复习页为 0 个；`document.hidden` 后 `playState=paused`；减少动效时静态词 `animationName=none`。Codex 核对 `floating-word` 仅打入懒加载的 `FloatingWordsBackdrop-*.js`，入口未因此变大。
- 截图：`l1-before-1440-sites.png`、`l1-after-1440-sites.png`、`l1-before-375-sites.png`、`l1-after-375-sites.png`。

### L2：专注模式隐藏桌面版标题栏，顶边浮出

- `src/components/ReaderView.svelte` 新增 `onFocusModeChange` 出口并在卸载时复位；`src/App.svelte` 保存 `readerFocusMode`，传给 `DesktopTitlebar focusHidden` 并给 `.app-shell` 加 `focus-titlebar-hidden`（`padding-top: 0`）；`src/components/DesktopTitlebar.svelte` 增加顶边 6px 指针唤出、离开 1 秒后收起、键盘焦点进出唤出/收起、专注玻璃样式（半透明背景 + 14px 模糊 + 饱和度）。非桌面版不渲染标题栏，行为不变。
- **自有真实桌面实测**（隔离目录，不碰已安装版本与真实数据）：
  - 在停止 Vite 后执行 `set PATH=%USERPROFILE%\.cargo\bin;%PATH%&& npx --no-install tauri build --no-bundle`，生成 `src-tauri/target/release/learning-os.exe`。
  - 临时目录 `%TEMP%\r2-ds-desktop` 下分别设置 `APPDATA`、`LOCALAPPDATA`、`USERPROFILE`、`HOME`、`WEBVIEW2_USER_DATA_FOLDER`、`LO_GATEWAY_PORT=5190`，在临时 `%APPDATA%\LearningOS\config.json` 写入 `port:5191` 与临时 `dataDir`，启动 release 程序（PID 53736）。
  - 本机同样无法连接 CDP（9333 未监听，与 Codex 记录一致），改用 Win32 窗口消息/鼠标移动与屏幕截图驱动本次启动的窗口：完成新用户引导进入示例文章 → 正常窗口标题栏可见 → 点击「专注」后标题栏消失、正文与阅读工具移到窗口顶部 → 光标移至窗口顶边（窗口内约 8 物理像素）时玻璃标题栏浮出，显示「Learning OS / 最小化 / 最大化 / 关闭」→ 光标移开后约 1 秒自动收起 → 按 Esc 退出专注，标题栏与阅读工具栏立即恢复 → 点击标题栏关闭按钮，进程退出。
  - 测试结束确认 5190/5191/9333 无监听，删除临时目录与临时脚本。Codex 另用 Win32/UIAutomation 复验了窗口拖动、最大化/还原、最小化/恢复、关闭、键盘焦点唤出与原生坐标，见 `round2-acceptance-Codex.md`。
- 截图：`l2-desktop-normal.png`（普通标题栏）、`l2-desktop-focus.png`（专注隐藏）、`l2-desktop-reveal.png`（顶边浮出玻璃标题栏）、`l2-desktop-refocus.png`（移开自动收起）、`l2-desktop-exit-focus.png`（Esc 恢复）。改前截图未留存（见下）。

### L4：各页标题区高度一致

- `src/styles/app.css` 增加统一变量：`--page-band-h: 56px`、`--page-top-pad: 24px`、`--page-title-size: clamp(28px, 2.8vw, 40px)`、`--page-title-line: 1.15`；移动端 band 48px / pad 16px。统一 `.v-title, .page-title` 字号与行高，`.v-page` 顶部留白走变量。
- `src/App.svelte` 增加 `BAND_ROUTES` 与 `.page-band`：除阅读器与今天外所有有顶栏的页面都留出同样高度的 band；英语（读/词/练）与足迹（问题/知识库/成长）把原有阅读页分页标签排进 band 单行（`.tabs-primary` / `.tabs-secondary`），去掉旧的 `.inner-tabs` 占位；没有分页标签的页面统一留出同样高度的空位（二选一中的「统一留空」方案，避免切换页面时标题上下跳）。
- `LibraryView`、`SitesView`、`SpacesView`、`WordsView`、`SearchView`、`SettingsView`、`VocabView` 按变量调整；`SpaceDetailView` 把卡片式页头改成 `.v-head space-header` + `h1.v-title space-name`，移动端只隐藏返回文字保留箭头；书架 `.shelf-head` 改为 `align-items: flex-start`。
- **改后测量**（h1 顶部 / 字号 / 行高，单位 px；用隔离源 `r2ui-after` 在同一脚本内逐页切换后读取，桌面 1440×900、手机 375×812）：

| 页面 | 1440 | 375 |
|---|---|---|
| 今天（顶部天空卡，排除） | 100.58 / 42 / 54.6 | 116.8 / 30 / 39 |
| 课程 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 课程详情 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 英语·读（书架） | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 英语·词 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 英语·练 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 备考 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 足迹·问题 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 足迹·知识库 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 足迹·成长 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 检索 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |
| 设置 | 80 / 39.9 / 45.885 | 116.8 / 28 / 32.2 |

  - 同层极差：1440 为 0px，375 为 0px（书架最终统一到 116.8px；Codex 复测四舍五入为 117px，极差 0）。无横向溢出（375 文档宽 360px）；用 `elementFromPoint` 检查各 h1 文字中心均未被遮挡。
  - 改前仅留存截图，未单独保存改前数值表（见「改前截图缺口说明」）。
- 截图：改前/改后各 1440 与 375 的书架、课程、课程详情、英语训练、足迹、设置：`l4-before-1440-spaces.png` / `l4-before-1440-space-detail.png` / `l4-before-1440-reading.png` / `l4-before-1440-english.png` / `l4-before-1440-footprints.png` / `l4-before-1440-settings.png` 及对应 `l4-after-*`，375 同理（`l4-before-375-*` / `l4-after-375-*`）。

### D1：英语练习默认从读过的文章出题（界面）

- 新增 `src/components/english/ArticleSourceCard.svelte`：显示文章标题、读到位置（页码/百分比）、元信息与标签；「换一篇」下拉列出最近文章；主/次操作按面板传入；锁定态显示原因与「去设置」。
- `WritingPane.svelte`：写作与汉译英的分页顶部都放入来源卡；默认选最近一篇；换文章/换题/换回文章/换成题库题；未配 AI 时写作显示「配好 AI 后可以按你读过的文章出题」并退回题库；汉译英无缓存且无 AI 时显示「这篇还没有可用的中文译文」并退回题库；写作题目显示 `targetWords` 词条；汉译英显示「来自文章」标签、缓存标签（有缓存且无 AI 时）和批改结果里「原文是这样写的」参考框；批改请求带 `reference`（公开类型尚未含该字段，按 Codex 的 `docs/requests/codex.md` 申请暂用对象展开/类型断言，运行时已按策划书处理）。
- `ListeningPane.svelte`：默认选最近读过的文章，保留换文；按 `lo.readBlocks.<id>`/`lastLocation` 与文章进度计算继续位置，定位并高亮上次段落；提供「从读到的位置开始」「浏览全部文章」。
- 实测（隔离源 + 假 AI 5399）：无历史时来源卡数量 0；读过并收藏后写作题列出收藏词、汉译英对应原句、精听默认该文章；无 AI 写作/汉译英锁定态截图；切换到第二篇后卡标题与题目更新；点「换成题库题」出现题库条与「改用读过的文章」，恢复内置题。Codex 界面六源复测通过。
- 截图：`d1-after-1440-writing.png`、`d1-after-375-writing.png`、`d1-after-1440-listening.png`、`d1-after-1440-translate-result.png`、`d1-after-1440-article-menu.png`、`d1-after-1440-bank.png`、`d1-after-1440-writing-noai.png`、`d1-after-1440-translate-noai.png`（新功能，无改前截图）。

### D2：问答之后「存进知识库」「标记为没懂」（界面）

- 新增 `src/components/AnswerActions.svelte`：一行放「转成复习卡」「存进知识库 / 已存入 · 查看」「标记为没懂 / 已标记没懂 · 撤销」，轻量样式；已存入链接 `#/footprints?tab=notes&note=<id>`，点击定位知识库笔记；`App.svelte` 的 footprints 路由读取 `note` 参数。
- `ReaderChatPanel.svelte` 与 `CompanionPanel.svelte`：打开对话时用 `answerFlags(ids)` 恢复笔记/卡点状态，用 `listInquiries()` 判断对应问题是否有 Inquiry（无 Inquiry 隐藏标记按钮）；保存/标记/撤销不调 AI；重复保存提示「已经存过了」；流式过程中不渲染操作区；CompanionPanel 补上「转成复习卡」；两处订阅清理已在卸载时执行。
- 排版修复：`.answer-actions` 设置 `container-type: inline-size`，行宽 ≤420px 时收紧字号/内边距/间距/图标（10.5px、2px 6px、gap 3px、图标 11px），≤310px 再收紧一次，保证桌面窄侧栏与手机都在一行，不撑破气泡。
  - 桌面 1440 阅读器侧栏行宽 316px（此前另一测量 331px）：已存入并已标记时「转成复习卡 / 已存入 · 查看 / 已标记没懂 · 撤销」三个按钮 top 均为 758（同排），`scrollWidth === clientWidth`。
  - 手机 375：行宽 297px，三个按钮 top 均为 671，文档宽 360px 无横向溢出。
  - Codex 四新源复测行宽 331/330/312/294，保存并标记后三个按钮 y 各组全等，退回项关闭。
- 截图：`d2-after-1440-companion.png`、`d2-after-1440-reader-default.png`（默认）、`d2-after-1440-reader-saved-marked.png`（修后桌面一行）、`d2-after-375-reader-saved-marked.png`（修后手机一行）。

## 截图与证据清单

所有截图在 `docs/reports/round2-DeepSeek/`：

- F1：`f1-before-1440-analytics.png`、`f1-after-1440-analytics.png`
- F2：`f2-after-1440-chat.png`、`f2-after-1440-wordcard.png`
- F3：`f3-after-1440-insights.png`
- F4：`f4-before-1440-*.png`、`f4-after-1440-bottom.png`、`f4-before-375-*.png`、`f4-after-375-*.png`
- L1：`l1-before-1440-sites.png`、`l1-after-1440-sites.png`、`l1-before-375-sites.png`、`l1-after-375-sites.png`
- L2：`l2-desktop-normal.png`、`l2-desktop-focus.png`、`l2-desktop-reveal.png`、`l2-desktop-refocus.png`、`l2-desktop-exit-focus.png`
- L4：`l4-before-1440-*.png`、`l4-after-1440-*.png`、`l4-before-375-*.png`、`l4-after-375-*.png`
- D1：`d1-after-1440-writing.png`、`d1-after-375-writing.png`、`d1-after-1440-listening.png`、`d1-after-1440-translate-result.png`、`d1-after-1440-article-menu.png`、`d1-after-1440-bank.png`、`d1-after-1440-writing-noai.png`、`d1-after-1440-translate-noai.png`
- D2：`d2-after-1440-companion.png`、`d2-after-1440-reader-default.png`、`d2-after-1440-reader-saved-marked.png`、`d2-after-375-reader-saved-marked.png`

### 改前截图缺口说明

- F2、D1、D2、F3、L2 的改前截图没有留存（D1/D2/F3 是新增入口/状态，F2 的旧文案截屏未保留，L2 改前桌面行为未另存屏）。没有用真实用户数据或模拟旧版本代替；其余已有改前截图的项（F1、F4、L1、L4）均按同位置给出改前/改后。L4 的改前数值表未单独落盘，仅有改前截图与改后完整测量表。

## 隔离与清理

- 浏览器实测使用隔离 Vite（5175，`LO_GATEWAY_PORT=9`、`LO_DATA_PORT=9`）和全新测试源 `r2ui-before`、`r2ui-after`、`r2ui-f4states`、`r2ui-accept`、`r2ui-f3accept`、`r2ui-d1noai`、`r2ui-d1grade`；假 AI 仅监听本机 5399。未访问 `/gw`，未用真实账号或真实数据。
- 测后清除各测试源的 localStorage、sessionStorage、IndexedDB、Service Worker 与缓存并关闭全部标签页；停止 Vite 与假 AI；桌面测试 PID 53736 正常退出，5190/5191/5175/5399/9333 无监听；临时目录 `%TEMP%\r2-ds-desktop` 及旧测试临时目录/脚本已删除。

## 三项命令结果

```text
> learningos-next@0.1.0 check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings

svelte-check found 0 errors and 0 warnings
```

```text
> learningos-next@0.1.0 test
> vitest run

 Test Files  93 passed (93)
      Tests  814 passed (814)
   Start at  03:11:21
   Duration  9.79s (transform 13.30s, setup 11.21s, collect 47.41s, tests 43.09s, environment 118.10s, prepare 16.92s)
```

```text
> learningos-next@0.1.0 build
> vite build

✓ 473 modules transformed.
dist/assets/index-CXxAP1w1.js                                     364.30 kB │ gzip: 121.88 kB
...
(!) Some chunks are larger than 400 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 5.63s
```

首屏 JS gzip **121.88 kB**，低于预算 126.42 kB（余量 4.54 kB）。超过 400 kB 的提示仅来自按需加载的 PDF 分块（`pdf-*.js` 414.89 kB / gzip 123.13 kB），未进入入口。`npm test` 中现有 `persistence.test.ts` / `contract.test.ts` 会打印连接 `127.0.0.1:3000` 的 stderr 噪声（账号健康探测），不影响测试结果。

## 没做的部分及原因

- D1/D2 示意图：用户已告知由另一对话处理，本轮跳过，直接按策划书实现。
- L3：策划书明确等用户补充例子，本轮不做。
- B5、B6、C1–C3：由 Codex 验收（见 `round2-acceptance-Codex.md`），我不重复验收。
- 未运行任何 git 命令，未安装/修改依赖，未制作安装包；唯一构建为 L2 实测允许的 `tauri build --no-bundle`。
- 未修改 `src/lib/**`、`src/lib/types.ts`、`src/lib/index.ts`、`package.json` 等不归 DeepSeek 的文件。

## 已知问题与请求

- `GradeWritingInput` 公开类型还缺 `reference?: string`；Codex 已在 `docs/requests/codex.md` 申请，批准前 `WritingPane.svelte` 用类型断言传入，运行时批改已按策划书把参考原句送入提示词；本轮界面无其他请求。
- 除上述已记录的证据缺口外，没有未解决的界面问题；Codex 验收报告中的所有退回项（F2、D2 桌面/手机排版、InsightsPane.test 类型）均已修复并复验通过。
