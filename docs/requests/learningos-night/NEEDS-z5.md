# Z5 需要 core / 其他工作流配合的缺口

1. **导入接口需要 `readingNamespace`（core）**
   - 现状：`importText/importFile/importFromUrl` 的 `ImportOptions` 只有 `spaceId/sourceType`，不能传 `readingNamespace:'reading'`。CONTRACT 提到「通用文章可用 `createArticle` 传 `readingNamespace:'reading'`」。
   - 当前 UI 变通：粘贴正文直接用 `createArticle({..., readingNamespace:'reading'})`；文件/链接导入先 `importFile/importFromUrl`，再 `updateArticleMeta(id, { roleOverride: 'course-material' })` 使其落入通用阅读（`listReadingArticles('reading')` 通过 `role !== 'english-reading'` 纳入）。
   - 建议：`ImportOptions` 增加可选 `readingNamespace?: ReadingNamespace`，并在 `importText/importFile/importFromUrl/createArticle` 链路透传；PDF 等文件则能直接带 `readingNamespace:'reading'`，不再依赖 `roleOverride`。
   - 影响：仅影响通用阅读的命名空间纯正度；不阻塞当前 UI。

2. **每日推送刷新阶段事件（core，可选）**
   - 现状：`refreshBookshelf()` 只返回最终 `BookshelfDaily`，UI 只能展示真实的不确定阶段（按本地日期检查 / 读取 N 个来源并提取正文）+ 不确定进度条，不显示百分比。
   - 若希望展示每个来源的真实进度（第 k/N 个来源、正在提取/已完成/失败），建议 core 提供 `onProgress?: (event: { phase: 'check'|'fetch'|'extract'|'save'|'done'; index?: number; total?: number; url?: string }) => void` 或事件订阅。
   - 不阻塞；当前实现严格不伪造百分比。

3. **不感兴趣 / 保存的持久化语义（core，可选）**
   - 现状：UI 在 localStorage 记录已保存/已忽略的 `contentHash`，`不感兴趣` 仅从今日推送视图隐藏并提供撤销；核心 `getBookshelfDaily()` 仍会返回该文章（已存本机可离线读）。
   - 若希望「不感兴趣」在 core 侧彻底移除/屏蔽或「保存」进入收藏表，请提供对应 `bookshelf.dismiss/remove/save` 直接导出函数（目前仅有预留能力名 `bookshelf.remove`，index.ts 未导出直接函数）。当前不删除文章，避免破坏离线已存内容。

4. **Z2 路由接线（已在 STATUS-zcode-z5.md 写清）**
   - `#/reading` 渲染 `ReadingHomeView`，默认 tab 为 `daily`；`#/reading?tab=shelf|discover|import` 传入 `initialTab` 即可；组件自身也会读取 hash `?tab=` 作为兜底。
   - 英语阅读命名空间 `english` 仍留在英语板块（`#/english`），通用阅读只查询 `listReadingArticles('reading')`。
   - 旧 `#/library` 与 `#/sites` 兼容跳转由 Z2 处理；`LibraryView.svelte` / `SitesView.svelte` 本身未做破坏性改动（目前未修改）。
