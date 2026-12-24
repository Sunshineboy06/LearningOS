# Ice 找书窗口与网页资料面板修复（2026-12-24）

## 问题

1. 用户对 Ice 说「打开 zlib 帮我搜搜线性代数」时，Ice 没有对应的找书工具，误调用了 `library.open_browser`；该能力要求当前页面声明 `study_browser`，但 `IceHost` 从未在任何页面声明它，因此总是返回 `not_supported`。
2. 找书窗口能力早已存在（`openBookBrowser` → Tauri `open_book_browser`，固定打开 `zh.z-library.sk` 搜索页），但没有暴露给 Ice。
3. 网页导入遇到 DNS、TLS 或连接失败时，`server/index.mjs` 没有 API 错误码，最终返回笼统的「本地数据服务处理请求失败」。

## 改动

- `src/lib/ice/names.ts`、`manifest.ts`、`gateway.ts`、`turn.ts`：新增 Ice 能力 `library.search_books`（`query?`，最多 80 字、拒绝路径分隔符和控制字符），调用现有 `openBookBrowser(query)` 打开应用内置找书窗口；系统提示词明确找书/搜书（含 zlib、zlibrary）使用该工具，而不是 `library.open_browser`。
- `src/components/ice/host/IceHost.svelte`：在课堂、课程详情、具体备考计划页面声明 `study_browser` 动作；动作通过 `ice-study-browser-command` 事件请求页面打开网页资料面板，并等待 `.study-browser` 可见后返回回执。
- `src/views/LessonView.svelte`、`src/views/SpaceDetailView.svelte`、`src/components/spaces/SpaceMaterialsTab.svelte`、`src/components/exam/ExamMaterials.svelte`：响应 `ice-study-browser-command`；课程详情自动切到「资料」标签并通过 `browserRequest` 打开面板。
- `server/index.mjs`：`fetchWebResource` 将非业务类网络异常映射为 422 `FETCH`「无法访问这个链接，请检查网址或网络后重试」，超时仍为 504 `TIMEOUT`。
- 同步更新了 Dev 资源副本 `src-tauri/resources/server/index.mjs`。
- 测试：`src/lib/ice/services.test.ts`（找书工具参数与 URL 编码）、`src/components/ice/host/IceHost.test.ts`（声明与打开回执）、`src/components/spaces/SpaceMaterialsTab.test.ts`（`browserRequest` 打开面板）、`src/views/SpaceDetailView.test.ts`（事件切资料并打开面板）、`server/service.test.mjs`（不可达链接返回可读错误）。

## 验证

- `npm run check`：0 errors、0 warnings。
- `npm test`：250 个测试文件、2206 项测试全部通过（含 `scripts/data-service.test.mjs` 中的服务端用例）。
- 临时 Node 脚本对 `startService` 实测 `POST /api/v1/web-import`（`https://nonexistent.invalid/article`）：返回 `422 {"error":{"code":"FETCH","message":"无法访问这个链接，请检查网址或网络后重试"}}`。

## 真实桌面实测（2026-12-24 09:20）

- 重启 Dev（带 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`），通过 CDP 在「Ice 快捷对话」窗口输入「打开zlib帮我搜搜线性代数」并发送。
- 模型实际调用 `library.search_books`（`query: 线性代数`），工具回执 `ok: true`，耗时约 7.2 秒；独立的「找书 · zh.z-library.sk」窗口打开并加载搜索结果页，地址为 `https://zh.z-library.sk/s/%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0`，标题「线性代数：在 Z-Library 上搜索」，页面正常列出检索结果。
- 在主窗口 `#/spaces/demo-space-linear?tab=materials` 下调用 `library.open_browser`：`availablePageActions` 包含 `study_browser`，回执 `ok: true, visible: true`，路由切到「资料」标签并展开「网页资料（受控浏览 · 仅你确认的公开页面）」面板。
- 实测结束后主窗口已恢复到「今天」，找书窗口保持打开便于查看结果。

## 未做与未验证

- 未运行 `npm run build` / 未打包：按日常开发流程，本次为本地修复。
- 未在真实桌面上验证 `library.open_browser` 在课堂、备考页面的打开效果（课程资料页已实测，其余两处走同一事件通道并有组件测试覆盖）。
- 服务端错误文案映射已随 Dev 重启加载到正在运行的数据服务。
- 找书仍打开既有外部站点 `zh.z-library.sk`，只用于检索；是否能下载到有权使用的教材取决于用户自行判断，不走受控浏览器抓取。
