# Beta 319.0.6 follow-up：今日推送、按课程文件夹、Ice 全沙箱能力

2026-12-22。针对用户反馈的三项问题完成代码修复与测试；后续已打包为 319.0.7，详见 `docs/reports/beta-319.0.7.md`。

## 已完成

### 1. 今日推送

- `src/lib/ice/bookshelf.ts`
  - 默认开启每日推送（`enabled: true`），首次进入今天/阅读页会自动检查一次；仍保留获取失败提示与「立即刷新」。
  - 旧默认 5 个首页源自动迁移为可用来源：阮一峰 Atom、中国日报双语首页、The Conversation Atom、少数派 RSS、Solidot RSS；迁移时清除旧失败状态，并在列表里隐藏旧版误存的首页文章。
  - 支持 Atom/RSS 解析（含 CDATA 与双重编码 HTML 摘要清洗）及同站文章列表链接抓取；候选正文提取失败时保留标题/摘要卡片并打开原文链接，不再丢弃整条推送。
  - 默认列表项和今日卡片主按钮改为「浏览器打开」，保留「精读」作为次要入口；仍只保存可离线正文。
- `server/index.mjs`：`/web-import` strict 允许 RSS/Atom/XML feed，供桌面端通过本地数据服务抓取。
- `src-tauri/src/lib.rs`、`src/lib/desktop-api.ts`、`src/lib/index.ts`：新增 `open_reading_browser` 命令与 `openReadingBrowser` 导出，使用独立 `reading-browser` 外部窗口打开公开文章链接，带公开域名校验与导航限制。
- `src/components/reading/DailyPushPanel.svelte`、`DailyPushCard.svelte`、`TodayReadingEntry.svelte`：自动加载、浏览器打开为主、精读为辅，文案同步更新。

### 2. 书架课程资料按课程分文件夹

- `src/components/reading/shelfFolders.ts`：新增 `courseFolderId(spaceId)` / `courseSpaceIdFromFolder`。
- `src/components/reading/ReadingShelf.svelte`：读取课程列表，每门课程生成自己的文件夹并按 `article.spaceId` 归类；没有对应课程的资料归入「未归属课程」；英语资料保持单独文件夹；自定义文件夹逻辑不变。同时修复切换文件夹时旧「继续阅读」卡片残留。
- `src/components/reading/ReadingImport.svelte`、`src/views/ReadingHomeView.svelte`：文案更新为按课程归类。

### 3. Ice 沙箱内全能力与真实执行

- 默认不再收紧到当前页面课程：`scopeOptions`、`gateway`、`chat-store`、`turn`、`memory` 中省略 `allowedSpaceIds` 表示整个 Learning OS 沙箱；显式 `allowedSpaceIds: []` 或显式窄范围仍按原语义限制。
- 移除应用内写操作（笔记、考试、任务、推送、记忆等）的重复授权卡；受控网页摘录与文件读写仍保留授权。
- 新增 16 个工具能力（总数 112）：课程创建/修改/删除/恢复、课堂创建/修改/确认笔记/删除、笔记删除、闪卡修改/删除、考试删除/删除版本、网页链接导入、阅读资料改标题/移入课程/删除；学习任务与课堂修改支持状态字段。
- `src/lib/ice/turn.ts`：增强系统提示；当模型本轮未成功调用任何写工具却声称「已修改/已生成/已保存」等，自动纠偏最多 2 次要求真正调用工具，仍不调用则以 `execution_failed` 如实失败，不再返回假成功。
- `src/views/ExamPrepView.svelte`：当 Ice 或其他入口生成新版考点梳理时，若用户正查看上一最新版（或尚未打开版本），自动跟随到新版；用户主动查看旧历史版时不强行跳走。

## 未做 / 未验证

- 本记录对应的代码已随 319.0.7 打包安装；打包与实机验证记录见 `docs/reports/beta-319.0.7.md`。本轮未提交 git。
- README/设计文档未改动。
- 桌面端 `open_reading_browser` 窗口已在 Rust 单测中验证 URL 规则，但未在重新打包后的 Tauri 应用中手动点验。
- 浏览器开发模式直接抓取部分站点会受 CORS 限制（桌面端走本地数据服务不受影响）。

## 验证结果

- `npm run check`：0 errors / 0 warnings（1637 files）。
- `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1`：225 files / 2029 tests 全部通过。
- `npm run build`：构建成功（Vite 8.37s，仅既有 chunk size 提示）。
- `npx vitest run scripts/web-import.test.mjs --reporter=dot`：5 tests 全部通过（含 feed XML strict）。
- `cargo test --manifest-path src-tauri/Cargo.toml reading_window_origin_is_public_only`：1 passed。
- 浏览器预览冒烟：阅读空间书架不再显示单一总「课程资料」文件夹；默认今日推送进入页面自动开始刷新，卡片显示「精读」与「浏览器打开」。

## 已知事项

- 实测默认 5 个来源（阮一峰 Atom、中国日报双语首页、The Conversation Atom、少数派 RSS、Solidot RSS）均返回 200 且无跳转。
- 已有 Beta 数据中的旧设置和旧首页文章会在首次读取设置/今日列表时自动迁移与过滤；新默认来源会在当天自动重新拉取。