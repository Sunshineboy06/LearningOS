# 今日推送精选版面、页面过渡与 Ice 流式输出

日期：2026-12-23

## 做了什么

### 1. 人民日报电子报只抓取指定板块

- `src/lib/ice/bookshelf.ts` 新增精选板块列表：`要闻、人文、文化、国际、综合`。
- `parsePeopleEpaperLayout` 先取最新一期全部版面，再按版面名称筛选；若页面名称异常导致筛选为空，则回退到全部版面，避免完全抓不到内容。
- 合并 PDF 摘要标记为 `人民日报电子版 PDF · 精选要闻/人文/文化/国际/综合 · 共 N 版`。
- 每日推送状态键升级到 `ice.bookshelf.status.v3`，并识别旧版「全部版面」合并条目：在今日推送中隐藏旧全量合刊，刷新扫描时跳过旧条目的计数、URL 与哈希，避免旧记录阻挡新的精选版抓取。
- `DailyPushPanel.svelte` 说明文案同步改为「只抓取要闻、人文、文化、国际、综合板块」。
- 以 2026-12-23 版面索引核对：20 版中命中 6 个要闻版（01/02/03/04/06/07）和 2 个国际版（15/17），共 8 版；当天没有人文、文化、综合版面，有这些版面时会按名称自动纳入。

### 2. 页面切换更柔和

- `src/styles/app.css` 为主区域 `.main-area` 设置独立的 `view-transition-name: app-main`，侧栏与顶栏保持稳定。
- 页面离开时 180ms 淡出并轻微上移，新页面 320ms 淡入并从下方 12px 轻抬进入；根层背景 220ms 柔和交叉淡化。
- 仍遵循 `prefers-reduced-motion`，用户开启减少动态效果时不启用过渡。

### 3. Ice 对话真正流式输出

- 根因：`IceRuntime.rounds` 收到模型流式增量后没有转发；`turn.ts` 等整轮生成及审核完成后才一次性发出文本，所以对话看起来是「想好了直接出答案」。
- `src/lib/ice/runtime.ts`：将模型每个 delta 实时透传给调用方。
- `src/lib/ice/turn.ts`：新增按轮次的流式输出状态；普通回答边生成边发出 `delta`，兼容 JSON 工具协议的首段载荷仍先抑制，避免把工具 JSON 显示给用户。审核发现乱码或公式问题需要修复时，先展示原始流式内容，修复完成后发出 `replace` 整体替换；工具轮次、错误纠偏与最终结果继续使用审核后的文本。
- `src/lib/types.ts`：`IceStreamEvent` 增加 `{ type: 'replace'; text: string }`。
- `src/lib/chat-store.ts`：消费 `replace` 并刷新流式完整文本，取消或失败时保存的仍是最新完整内容。
- `src/components/ice/avatar/iceAvatarMachine.ts`：`replace` 也保持 Ice 说话状态。

## 验证结果

- `npm run check`：1671 files，0 errors，0 warnings。
- `npx vitest run --maxWorkers=2`：239 个测试文件、2112 个测试全部通过。覆盖：
  - 版面筛选只解析要闻/人文/文化/国际/综合，不请求未选版面；
  - 旧全量合刊隐藏、精选合刊保留；
  - SSE 分段增量在 `done` 前依次到达；
  - 审核修复时事件顺序为 `thinking → delta → replace → done`；
  - `sendChatMessageStream` 端到端按 `你 / 你好 / 你好！` 逐步上报完整文本。
- `npm run build`：构建成功（10.75s）。
- 隔离预览（5174）：确认 `view-transition-name` 为 `app-main`、过渡关键帧已加载；点击「阅读空间」只触发一次 `document.startViewTransition`，路由正常进入 `#/reading`。

## 未做的事

- 未提交代码，等待用户确认。
- 未重新打包或安装 Beta；当前改动仅在本地工作区。
