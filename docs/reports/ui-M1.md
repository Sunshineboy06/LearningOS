# Learning OS 界面 M1 工作报告（UI / Antigravity）

## 完成情况总览

已完成 `docs/tasks/ui-M1.md` 与 `docs/BRIEF.md` 中的全部界面与交互实现，严格遵守文件归属与契约边界（仅从 `src/lib/index.ts` 导入核心能力，未改动 `src/lib/`、`package.json` 及 git 状态）。

### 已有文件的审查与处理

- **`src/styles/tokens.css`**：原有文件已按 `docs/BRIEF.md` 定义好浅色/深色（`prefers-color-scheme`）色彩令牌、Literata Variable / Instrument Sans Variable 字体变量、阅读列宽、动效时序、`prefers-reduced-motion` 以及 `::highlight(lo-active|lo-saved|lo-reading|lo-reading-word)` 规则，予以保留。
- **`src/main.ts` / `src/App.svelte`**：原有文件仅为占位外壳，已按需求完整重写。

### 本次新增与完善的文件

- **样式与入口**：
  - `src/styles/app.css`：通用按钮、表单控件、提示条、阅读段落朗读回退样式、View Transitions 过渡规则。
  - `src/main.ts`：引入自托管字体 `@fontsource-variable/instrument-sans`、`@fontsource-variable/literata/opsz.css`、`@fontsource-variable/literata/opsz-italic.css`、`tokens.css` 与 `app.css`，挂载 `App.svelte`。
  - `src/App.svelte`：Hash 路由（`#/`、`#/read/:id`、`#/words`、`#/review`、`#/settings`、`#/import`），`document.startViewTransition` 路由切换（受 `prefers-reduced-motion` 约束），桌面端左侧导航栏（`196px`）与移动端（`< 720px`）底部标签栏，复习待复习角标（通过 `onWordsChanged` 与复习动作同步刷新），启动时调用 `ensureSampleArticle()`。
- **公共组件（`src/components/`）**：
  - `Icon.svelte`：纯内联 SVG 图标集（无外部图标字体、无 emoji 图标）。
  - `format.ts`：考试标签中文映射（`中考/高考/四级/六级/考研/托福/雅思/GRE`）、相对时间与下次复习间隔格式化。
  - `TextHighlight.svelte`：纯文本分段渲染组件，安全高亮句中词形或展示复习挖空（不使用 `{@html}`）。
  - `WordCard.svelte`：
    - 桌面端：锚定于单词 `Range` 矩形，空间不足时自动上翻，保持在视口内并随页面滚动更新位置（滚出视口则关闭），`transform-origin` 精准指向被点击单词中心，带 ~180 ms 弹性生长动效。
    - 移动端（`< 720px`）：底部抽屉（bottom sheet），支持顶部手柄向下拖拽关闭与点击遮罩关闭。
    - 词卡内容：大号斜体光学字号 Literata 词头、音标、`speakWord` 发音按钮、词形还原提示（`由 … 变形而来`）、按词性分组释义、中性考试标签芯片、来源句上下文、收藏/已收藏切换、AI 语境释义（支持加载态、AbortController 取消与 `AiError` 展示；未配置时引导前往设置页）、未收录提示。
    - 键盘与无障碍：`role="dialog"`、`aria-labelledby`、打开聚焦、关闭归还焦点、`Esc` 关闭、`S` 键切换收藏。
- **业务视图（`src/views/`）**：
  - `LibraryView.svelte`（`#/`）：粘贴正文与可选标题导入、文件选择器（`.pdf,.txt,.md,.html,.htm`）、全页拖拽文件上传遮罩、导入进度与中文报错提示、小书签安装入口；以列表形式展示文章（来源、词数、阅读进度、相对时间）及内联删除确认、空状态引导。
  - `ReaderView.svelte`（`#/read/:id`）：顶栏返回、朗读控制（播放/暂停、停止、`0.8× / 1× / 1.2×` 语速切换；不支持 TTS 时自动隐藏）、字号 `−/+` 调节并持久化至 `localStorage`；纯文本语义化渲染文章块（无 `{@html}`）；节流保存并恢复阅读进度；`wordAtPoint` 点词查义（忽略文本拖选）、`CSS.highlights` 渲染 `lo-active` / `lo-saved` / `lo-reading` / `lo-reading-word`（不支持时静默降级为段落背景类）；朗读播放中点击任意段落从该段重新开始，`Space` 快捷键控制播放/暂停，离开路由自动停止朗读。
  - `WordsView.svelte`（`#/words`）：按保存时间倒序排列、关键词搜索（词头/释义/例句）、考试标签筛选芯片、展开查看全部释义与来源句（附文章跳转链接）、发音、移除词条及底部「撤销」提示条、空状态引导。
  - `ReviewView.svelte`（`#/review`）：展示待复习总数、单卡展示词头/音标/发音与挖空例句、点击或 `Space` 显示释义、四级 FSRS 评分（重来/困难/良好/简单，快捷键 `1–4`）及 `previewIntervals` 下次复习时间预览；全部完成后展示本轮复习数与最近一次到期时间。
  - `SettingsView.svelte`（`#/settings`）：`AI_PRESETS` 一键预设、Base URL / API Key（显隐切换）/ Model 编辑、本地隐私说明、保存/测试连接（含 `AiError` 展示与取消）/清除；语音列表选择与试听；可拖拽的 `导入 Learning OS` 小书签链接、两步安装指引与「复制脚本」降级方案。
  - `ImportView.svelte`（`#/import`）：挂载 `listenForBookmarklet` 接收网页文章，成功自动跳转阅读页，出错展示错误说明，20 秒超时后说明小书签使用方式并引导前往设置或书架。

## 验证命令结果

所有命令均在最后一次编辑完成后重新运行并通过：

| 命令 | 结果 | 关键输出 |
|---|---|---|
| `npm run check` | 通过（Exit 0） | `svelte-check found 0 errors and 0 warnings` |
| `npm test` | 通过（Exit 0） | `Test Files  9 passed (9)`，`Tests  106 passed (106)` |
| `npm run build` | 通过（Exit 0） | 首屏入口 JS `dist/assets/index-Bpz9Wd91.js` 为 `248.06 kB`（gzip **`86.11 kB` <= 120 kB**）；`pdf.js` 位于延迟分包 `dist/assets/pdf-B9xD6m9y.js`（gzip `123.13 kB`）与 `pdf.worker.min-*.mjs` |

### 真实浏览器冒烟测试（无头 Chrome + `npm run dev`）

通过 CDP 驱动本地 Chrome 访问 `http://localhost:4173`（1280×800 桌面端与 375×812 移动端）：

- **书架 `#/`**：示例文章正常播种并展示，无横向溢出（`overflow: false`）。
- **阅读 `#/read/:id` + 词卡**：点击正文单词 `glance` 后弹出 `WordCard`，正确展示音标与 3 条释义；点击「收藏」后状态变为 `已收藏`，且 `CSS.highlights.get('lo-saved')?.size === 1`，蓝铅笔下划线立即生效。
- **词本 `#/words` & 复习 `#/review`**：已收藏的 `glance` 均正确出现在词本与待复习队列中，无横向溢出。
- **设置 `#/settings` & 导入 `#/import`**：4 个 AI 预设正常渲染，生成 `javascript:` 小书签链接，`#/import` 正常显示「正在接收文章…」，无横向溢出。
- **移动端 375px 适配**：底部标签栏显示，点击单词弹出 `.word-card.is-mobile` 底部抽屉，无横向溢出（`overflow: false`）。
- **运行时控制台错误**：`PAGE_ERRORS: []`（0 错误）。

## 未完成或受限于环境的验证项

- **未在本地配置真实 API Key 发起外网 AI 语境释义请求**：界面层已完整接入 `explainInContext`、`testAiConnection`、加载态、取消控制器与 `AiError` 错误展示，但未实际联网请求第三方模型服务商。
- **未在物理扬声器环境人工试听 TTS 音频**：由于运行于无头环境，未人工听取语音播放效果；朗读控制器、语速切换、高亮与停止逻辑已通过代码审查与核心单测覆盖。
- **未在外部真实网站人工点击书签栏小书签跨窗口投递**：小书签生成与 `#/import` 监听页面已接入并在无头页面加载通过，实际跨站点投放能力依赖核心层已有的跨源测试及目标网页自身的 CSP/弹窗策略。

## 契约请求与已知问题

- 无新增核心层契约变更请求。
