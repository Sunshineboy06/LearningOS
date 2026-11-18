# UI M3 汇报 — 阅读页选句翻译（选区工具条 + 译文卡片）

## 一、完成内容

1. **选区胶囊工具条（[src/components/SelectionToolbar.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/SelectionToolbar.svelte)、[src/components/Icon.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/Icon.svelte)）**
   - 在 [src/views/ReaderView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/ReaderView.svelte) 监听正文 `.reader-article` 内的指针拖选、键盘选区及移动端触摸手柄调整（`pointerup` + 防抖 `selectionchange`）。
   - 仅当选区完全位于正文内且 `countWords(text) > 1` 时弹出工具条；选区为空、仅选中单个词（继续走点词查义）或选区跨出正文到标题/外部时不弹出。
   - 胶囊工具条居中锚定在选区上方（若顶部贴近阅读顶栏则自动翻至下方），包含 **翻译 / 朗读 / 复制** 三个按钮：
     - **翻译**：收起工具条并打开译文卡片，同时传入选区所在完整段落（跨段时合并所涉段落）作为 `context`。
     - **朗读**：调用 `speakWord(selectedText)` 朗读选中句子或段落。
     - **复制**：复制选区原文，成功后按钮短暂切换为「已复制」。
   - 采用与释义卡一致的 `180ms` 生长动画（`--duration-card` / `--ease-out-spring`，自动尊重 `prefers-reduced-motion`）；滚动、点空白处或按 `Esc` 立即关闭。

2. **译文卡片（[src/components/TranslationCard.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/components/TranslationCard.svelte)）**
   - 复用释义卡的索引卡视觉语言：桌面端左上角「译文」标签（`--card-tag-bg` / `--card-tag-fg`）、索引卡圆角、180ms 生长动画，按选区上下空间自动翻转；移动端（`< 720px`）采用底部抽屉样式，支持顶部拖拽手柄下滑关闭手势（`dragY > 64`）。
   - **原文区**：超过 3 行自动折叠并显示「展开原文 / 收起原文」按钮，短句（≤ 3 行）不显示多余折叠按钮。
   - **加载与取消**：加载时展示骨架屏；关闭卡片（点关闭、点空白、按 `Esc`、切文章）会立即调用 `AbortController.abort()` 取消进行中的翻译请求。
   - **译文主体与难点**：中文译文以 Literata 正文字号（`17.5px`）作为卡片主角；若返回 `notes` 则用虚线分隔并带点缀色（`--brass`）小标题「难点」逐条展示；底部小字标注引擎来源（「AI 翻译」/「浏览器离线翻译」，`cached` 时附「· 已缓存」）；提供主色「复制译文」按钮。
   - **无引擎引导与错误处理**：遇到 `AiError` (`code === 'no-key'`) 时展示「翻译需要 AI」引导说明与「前往设置 AI」主按钮；其他错误展示 `AiError.message` 并提供「重试」按钮。

3. **设置页 AI 区直达跳转（[src/App.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/App.svelte)、[src/views/SettingsView.svelte](file:///C:/Users/21715/Desktop/learningosNext/src/views/SettingsView.svelte)）**
   - 从译文卡片（或释义卡）点击设置 AI 后跳转至 `#/settings` 并自动滚动定位到 `#ai-section`，若 API Key 为空还会自动聚焦输入框。

4. **兼容原有阅读功能**
   - 不影响原有的点词查义（`WordCard`）、收藏下划线（`lo-saved`）及全文朗读高亮（`lo-reading` / `lo-reading-word`）。

## 二、1280px 与 375px 无头 Chrome 实测结果

在 `vite preview` 生产构建产物上通过无头 Chrome CDP 实测：

- **只选一个词（1280px & 375px）**：选中 `"Most"` 后，`.selection-toolbar` 未弹出；清除选区后单击正文单词 `"When"`，`WordCard` 正常弹出（词头 `When`）。
- **选跨出正文（1280px）**：从 `.article-title` 拖选跨越到正文第一段，`.selection-toolbar` 未弹出。
- **选一句（1280px）**：选中正文首句后在选区上方弹出包含「翻译 / 朗读 / 复制」的工具条且完整处于视口内；按 `Esc` 或触发 `scroll` 后工具条立即关闭。
- **没配 AI 时的引导（1280px）**：点击「翻译」弹出桌面端索引卡，显示「翻译需要 AI」及「前往设置 AI」按钮；点击按钮后跳转至 `#/settings`，`#ai-section` 存在且自动聚焦 `ai-api-key` 输入框。
- **选跨段落 / 超过 3 行原文与译文卡（1280px）**：跨选两段正文后点「翻译」（模拟 AI 响应），发送请求的 `context` 包含完整跨段上下文；译文卡片显示中文译文、点缀色「难点」列表（2 条）、「AI 翻译」来源说明与「复制译文」按钮，且因原文超过 3 行默认折叠（「展开原文」→ 点击切换为「收起原文」）。
- **选一段（375px 手机端）**：单词选区不弹工具条；整段选区弹出宽度 `233px` 的胶囊工具条且左右不溢出（`0..375px` 内）；点击「翻译」以 `.is-mobile` 底部抽屉打开（含拖拽手柄、遮罩、原文折叠切换、无横向溢出）。
- **运行时控制台错误**：`0` 条。

## 三、命令验证结果

以下三条命令均在最后一次代码修改之后执行并通过：

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 11 passed (11)`，`Tests 157 passed (157)`
- `npm run build`：`✓ built in 1.55s`（入口 JS `dist/assets/index-Cett3y7Q.js` `294.39 kB` / gzip `102.62 kB` ≤ 120 kB）
