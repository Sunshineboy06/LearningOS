# ui-design-spec 报告 — 顶栏一致性修复与 Web UI 设计规范落地

## 1. 本次做了什么

### 1.1 顶栏在不同页面保持一致（问题 1）
- 根因：`src/App.svelte` 里的 `SHELL_LAYOUTS` 会按路由切换顶栏 `max-width`（1180 / 1120 / 1080 / 1040px）与左右 `padding`（48 / 24px），导致点击不同导航按钮时整条状态栏宽度和标志位置跳动；另外页面有无滚动条时，居中顶栏还会横向偏移约 7.5px。
- 修复：
  - 删除 `SHELL_LAYOUTS` 与按路由注入的 CSS 变量，`.topbar-in` 固定为 `max-width: var(--content-max, 1680px); padding: 12px var(--page-gutter, 48px)`，所有路由同一宽度。
  - `.logo` 固定 `font-size: 22px; line-height: 34px; height: 34px; flex-shrink: 0`。
  - `src/styles/tokens.css` 给 `html` 增加 `scrollbar-gutter: stable`，避免有无滚动条造成居中顶栏左右偏移。
- 宽屏内容填满：`src/styles/tokens.css` 新增 `--content-max: 1440px`（先试过 1680px，1920px 下横向拉伸感明显，回调到 1440px 平衡留白与可读性）与 `--page-gutter: clamp(16px, 4vw, 48px)`；将主要页面容器（阅读书架、学科空间、空间详情、发现站点、分析统计、学习足迹、文档转换、全局检索、英语词本、消息提醒、系统设置）从原来的 820–1180px 上限统一放宽到 `var(--content-max)`，横向内边距统一为 `var(--page-gutter)`，与顶栏左右边缘严格对齐；窄屏仍保留原有 16px 左右边距。复习卡片页（660px）与导入引导页（580px）保留窄栏以维持单任务专注。
- 浏览器复测（预览 `http://127.0.0.1:5180`，1920px 视口，11 个路由）：顶栏宽度均为 `1440px`、左边均为 `232.4px`，标志字号均为 `22px`、宽度均为 `131.71px`；除复习页外主内容 `.page` 宽度均为 `1440px`。

### 1.2 中文输入法防误发（规范 1）
- `src/App.svelte` 增加全局 IME 拦截：监听 `compositionstart` / `compositionend`，组合态内放行输入法确认；`compositionend` 后 400ms 窗口内吞掉多余的 `Enter`，覆盖所有表单/搜索/输入框。
- `src/components/reader/ReaderChatPanel.svelte`、`src/components/CommandPalette.svelte`、`src/views/SearchView.svelte` 同时补充组件级组合态与 400ms 防抖保护。

### 1.3 消息列表自动跟随（规范 2）
- `ReaderChatPanel.svelte`：
  - 跟随阈值改为“距底部不超过一行行高”（从 `getComputedStyle(lineHeight)` 读取，回退 24px），不再用固定 36px。
  - 用户主动上滚滚轮（`deltaY < 0`）立即停止跟随。
  - 上翻超过约三行才显示“回到底部”按钮；点击后瞬时回底并恢复跟随。

### 1.4 边框层级、同心圆角与高清屏细描边（规范 3、4）
- `src/styles/tokens.css` 新增 `--hairline: 1px`、`--radius-card: 16px`、`--radius-control: 10px`、`--radius-sm: 8px`；`min-resolution: 2dppx` 下 `--hairline` 降为 `0.5px`。
- `src/styles/app.css` 全局样式统一：
  - `.btn` 去掉外框描边，改用底色区分并保留主按钮/强调/危险/幽灵语义；`.tile-card`、`.alert` 使用 `--hairline` 与圆角变量。
  - `.field-input/.field-textarea/.field-select` 改为无描边底色，聚焦态用 `inset 0 0 0 2px` 内阴影，不撑大布局。
- 关键交互界面逐项清理嵌套描边与圆角：
  - `App.svelte`：菜单浮层 `15px = 6px padding + 9px 子项`，菜单图标、快捷键键帽、弹窗按钮去掉多余描边，更新提示圆角与内边距联动。
  - `CommandPalette.svelte`：图标、Esc 键、命令项去掉内层描边，圆角 `18px` 对话框 → `10px` 列表项、`11px`→`10px` 与列表内边距匹配。
  - `ReaderChatPanel.svelte`：气泡、快捷问题、引用、转卡按钮、提示按钮、输入框去掉内层描边；`9px = 3px + 6px` 修正分段开关圆角。
  - `BilingualPane.svelte`：状态胶囊、工具按钮、提示按钮、译文卡片、拼接胶囊、单段按钮去掉内层描边。
  - `ConvertView.svelte`：分段切换、拖拽图标、预览框、导入栏去掉内层描边。

### 1.5 分屏拖动保护（规范 5）
- `src/components/reader/ResizeHandle.svelte`：
  - 拖动时渲染全屏透明遮罩 `.resize-shield`（阻止预览/阅读内容抢指针并保持缩放光标）。
  - 拖动中监听 `Escape`，触发 `onDragCancel` 并结束拖动。
  - 指针捕获增加容错；对外提供 `onDragStart/onDragCancel/onDragEnd`。
- `src/views/ReaderView.svelte`：
  - 左导航、双语栏、对齐双栏、右侧问答栏均接入拖动快照：按 `Esc` 恢复拖动前宽度并持久化。
  - 双击分割条：双语栏/对齐双栏回到 `50:50`（默认比例同步改为 0.5）；右侧问答栏按剩余工作区宽度回到 `50:50`；左侧导航回到默认宽度。
  - 右侧问答栏或实时双语栏拖过工作区约 80% 后松手自动收起并复位；双语比例上限放宽到 0.85，CSS `max-width` 同步为 85%。
  - 修复右侧面板宽度持久化上限：允许保存双击对半后的宽度（此前 >620px 会在刷新后被丢弃）。
- 浏览器复测：拖动时遮罩出现、面板宽度从 380 变为 530/1013、按 `Esc` 恢复 380 且遮罩消失；双击分割条 380 → 628（工作区对半）；拖过 80% 松手后面板收起且 `rightOpen=0`。

### 1.6 长文件名省略保留后缀（规范 6）
- 新增 `src/components/fileName.ts`（`splitFileName` 拆分主体与最后一个扩展名）与 `src/components/FileName.svelte`（主体 `text-overflow: ellipsis`，扩展名 `flex-shrink: 0` 常显，悬浮 `title` 显示完整文件名）。
- 新增单元测试 `src/components/fileName.test.ts`（3 个用例）。
- 接入 `ConvertView.svelte`（任务标题兜底、来源文件、排版预览来源文件）与 `SettingsView.svelte`（恢复备份已选文件名）。

## 2. 没有做什么及原因
- 未改 `src/lib/**`、`scripts/**`、`public/**`、`package.json`、`vite.config.ts` 或任何契约文件。
- 未对全仓每一个局部组件的内联边框逐个做穷举重构；本次优先覆盖全局设计基元（`.btn` / `.field-*` / `.tile-card` / `.alert`）与高频交互界面（顶栏、命令面板、伴读对话、双语面板、阅读分屏、文档转换、备份恢复）。
- 未改动 `git` 状态、未提交。

## 3. 验证命令与结果（如实记录）
```
npm run check
→ svelte-check found 0 errors and 0 warnings（exit 0）

npm test
→ Test Files 38 passed (38)；Tests 417 passed (417)（exit 0）

npm run build
→ vite build 成功（exit 0）；仅有一条既有提示：`Some chunks are larger than 400 kB`
  （pdf chunk 414.89 kB / index chunk 379.84 kB，未影响构建结果）
```

## 4. 已知问题
- 构建仍有 Vite 的 400kB 以上 chunk 体积提示（`pdf` 414.89 kB、主入口 379.84 kB），为既有现象，本次未调整分包配置。
- 输入法拦截与分屏交互已通过代码逻辑与浏览器脚本事件复测，但真实中文输入法候选框行为仍建议在用户本机 Chrome/微软拼音下人工点验一次。

## 5. 请求
- 无新增依赖、无契约变更请求。
