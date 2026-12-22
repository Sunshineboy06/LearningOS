# 今日推送改抓人民日报电子报 PDF，译文随阅读位置自动推进

日期：2026-12-23
角色：Coordinator + UI（Claude）

## 解决了什么

1. **今日推送不再抓人民网首页时政文字，改为人民日报每日电子报的原始 PDF**
   - 默认来源改为 `https://paper.people.com.cn/rmrb/pc/layout/index.html`（人民日报电子报版面索引）与 Quanta Magazine 科普外刊。
   - 自动读取最新日期版面，进入版面页解析 `PDF下载` 链接；直接通过本地数据服务 `/web-import`（strict）下载 PDF 原始字节，再用现有 PDF 导入链路保存为 `kind: 'pdf'`、带 `blob` + 分页文本的文章。
   - 阅读器按原版 PDF 打开（`viewMode = 'pdf'`），不再把网页正文当精读文本；后续页面翻译可继续针对 PDF 分页进行。
   - 迁移旧默认来源（人民网中文/英文首页等），旧来源产生的时政文章在迁移后不再出现在今日推送中。
   - 桌面本地数据服务的 strict 模式允许 `application/pdf`，仍保持单页、不跳转、同源/大小限制。

2. **译文随阅读位置自动跟上，不需要回到顶部点按钮**
   - 文本精读的原文内联译文新增滚动跟随：按当前阅读行所在段落映射到对齐译文页，自动把翻译窗口推进到当前位置附近及后续页。
   - PDF 连续滚动换页时，`handlePdfVisiblePage` 会直接更新对齐窗口中心并调度后续页翻译。
   - 新增纯函数 `alignedPageForBlock` 与单元测试，覆盖文本块到对齐页的映射。

3. **更新说明同步**
   - 更新说明中的“今日推送”默认来源与译文自动跟随说明已同步更新。

## 涉及文件

- `src/lib/ice/bookshelf.ts`
- `server/index.mjs`
- `src/views/ReaderView.svelte`
- `src/components/reader/alignedInline.ts`
- `src/components/reading/DailyPushPanel.svelte`
- `src/components/settings/releaseNotes.ts`
- `src/lib/ice/services.test.ts`
- `scripts/web-import.test.mjs`
- `src/components/reader/alignedWindow.test.ts`

## 验证结果

- `npm run check`：`1668 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`
- `npm test -- --maxWorkers=2 --minWorkers=1`：`237 passed (237)`，`2090 passed (2090)`
- `npm run build`：构建成功（Vite 生产构建，仅有既有 chunk 大小提示）
- 真实网络验证（临时本地服务、临时数据目录，未触碰正式版数据）：
  - 人民日报电子报索引页 strict 抓取：HTTP 200，URL 与请求一致，HTML 5,068 字节
  - 最新版面页 strict 抓取：HTTP 200，`202612/22/node_01.html`，HTML 24,300 字节
  - 版面 PDF strict 下载：HTTP 200，`application/octet-stream`，947,612 字节，开头为 `%PDF-`
  - 用 pdfjs legacy 验证该 PDF 可读取：1 页、1124 个文本项、约 8522 字符
- 新增/更新测试：
  - `parsePeopleEpaperLayout` / `extractPeopleEpaperPdfUrl` / `isPeopleEpaperUrl`
  - 今日推送将电子报保存为 `kind: 'pdf'`、`hasBlob: true`，并通过 `getArticleBlob` 取回原 PDF
  - 本地服务 strict 返回 PDF 字节并拒绝跳转
  - `alignedPageForBlock` 文本滚动位置到对齐页的映射

## 已知限制与未做事项

- 人民日报英文版没有公开的每日 PDF 电子报入口；目前默认中文电子报以原版 PDF 阅读，英文方向通过阅读器译文（中→英）和 Quanta 英文科普外刊覆盖。未用其他英文报纸冒充人民日报英文电子报。
- 人民日报每个版面是一个独立 PDF；默认每日上限 3 时，今日推送会按来源轮询获取第 01 版、第 02 版与 Quanta（可在推送设置里调高每日上限获取更多版面）。
- 本次未提交 git；改动已打包为 Beta 安装包并覆盖安装启动（见下方打包记录）。

## 补修：抓全人民日报全部版面 + 译文默认关闭（2026-12-23）

- 原因： People's Daily 电子报每天 20 个版面，每个版面是独立 PDF；之前按每日条数上限只取了前 2 版。
- 修复：新增 `src/lib/import/pdf-merge.ts`，把同一期全部版面 PDF 按顺序合并成一份多页 PDF，标题形如「人民日报 2026年12月22日（20版）」，阅读器连续翻页并保留每页文本供翻译跟随。默认 1 条推送名额覆盖整期报纸。
- 兼容旧数据：刷新状态升级到 v2，已存在当日的旧「第01版/第02版」单版条目会被完整合刊替代并隐藏，不再重复占位。
- 翻译默认关闭：阅读器打开文章时不再自动恢复实时双语栏/自动翻译，必须手动点击「译文」或「实时双语栏」开启；开启后仍随阅读位置自动续译。
- 真实验证（临时目录）：下载全部 20 版 PDF 共 59,305,368 字节，合并得到 59,300,237 字节 PDF，pdfjs 识别 20 页、20,762 个文本项，第 1/2/12/16/20 版文本预览正常；合并耗时约 0.6 秒（不含下载）。

## 补修：过期每日推送自动清理 + 已读确认（2026-12-23）

- 原因：人民日报整期 PDF 单份约 59MB，过期推送长期保留占用空间；用户要求过期自动删除，读过的推送删除前确认，未确认最多保留 7 天。
- 规则（`src/lib/ice/bookshelf.ts`）：
  - 每日推送按本地日期过期（`push.date < 今天`）；未读、已隐藏且未保存的过期推送直接永久删除，连同 `materialBlobs` PDF 字节、分页文本、翻译与摘录一并释放。
  - 读过的过期推送（`progress > 0`、`lastPage > 1` 或 `studyStatus === 'completed'`）进入 `expiredRead`，不自动删除；用户可在今日推送确认卡选择「删除并释放空间」「永久保留」或「暂不删除（明天再提醒）」。
  - 已保存（`lo.reading.push.saved.v1`）的推送长期保留，不参与自动清理。
  - 读取今日推送时执行清理；清理后仍显示今日条目；`BookshelfDaily` 增加可选字段 `expiredRead`，新增导出 `confirmDeleteExpiredDailyPushes`、`snoozeExpiredDailyPushes`。
  - 待确认列表保存在 `BookshelfDaily.expiredRead`；暂缓记录存于 `lo.reading.push.cleanupSnooze.v1`（按本地日期，次日重新提醒）；读过的推送满 7 天后即使未确认也自动永久删除。
- UI（`src/components/reading/DailyPushPanel.svelte`、`src/components/reading/bookshelfClient.ts`、`src/components/reading/TodayReadingEntry.svelte`）：
  - 今日推送页显示待确认清理卡，列出过期已读标题，提供删除 / 永久保留 / 暂不删除三个按钮；
  - 今天页显示「有 N 篇读过的过期推送待确认删除（最多保留 7 天）」并可一键跳转阅读空间确认。
  - 推送设置与页面副标题同步说明清理规则。
- 测试：
  - 新增 `src/lib/ice/bookshelf-cleanup.test.ts`：未读/隐藏次日自动删除并释放 blob；读过进入确认、确认删除释放 blob；保存长期保留；暂缓当天隐藏、次日重现、满 7 天强制删除。
  - `DailyPushPanel.test.ts` 覆盖删除 / 永久保留 / 暂不删除；`TodayReadingEntry.test.ts` 覆盖待清理提示与跳转。
  - `services.test.ts` 跨天刷新断言按新清理规则更新（保存的旧推送保留，未读旧推送清理后次日可重新导入）。
- 验证结果：
  - `npm run check`：`1671 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`
  - 针对性测试：6 个文件 31 项通过
  - `npm test -- --maxWorkers=2 --minWorkers=1`：`239 passed (239)`，`2096 passed (2096)`（204.82s）
  - `npm run build`：构建成功（`✓ built in 14.27s`，仅有既有 chunk 大小与动态/静态导入提示）
  - 本轮改动尚未重新打包、安装或提交 git。

## Beta 打包与安装记录（2026-12-23）

- 构建命令：`npm run beta:build`（成功，Rust release 构建 1m 14s，NSIS 安装包生成成功）
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,049,837 字节
  - SHA-256：`310D73FCE3F626079094EC96F0FC27B6C071BC6AD73193D0FD281A4CA7C7EB51`
- 已关闭旧 Beta 进程并静默覆盖安装（安装器退出码 0），安装目录 `C:\Users\21715\AppData\Local\Learning OS Beta`
- 已重新启动 Beta：主窗口进程 `learning-os.exe` 存活并响应，窗口标题 `Ice`；本地数据服务健康检查 `http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1}`；安装目录 `server/index.mjs` 已包含 strict PDF 支持。

## 重新打包与安装记录（2026-12-23，含 20 版合刊、译文默认关闭、过期清理）

- 提交：`9684e42 合并人民日报全部版面并自动清理过期推送`
- 构建命令：`npm run beta:build`（成功，Vite Beta 构建 13.00s，Rust release 构建 1m 36s，NSIS 安装包生成成功）
- 发布目录安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,051,710 字节
  - SHA-256：`5EF706A32CF46A4314275B567759435C5F7634E1024F482B66C05204349A9C33`
- 仅停止 Beta 安装目录下的旧进程（`learning-os.exe`、`LearningOS.exe`、本地服务 `node.exe`），未触碰正式版；静默覆盖安装退出码 0，安装目录 `C:\Users\21715\AppData\Local\Learning OS Beta`
- 重新启动 Beta：主窗口进程存活，窗口标题 `Ice`；健康检查 `http://127.0.0.1:5191/api/v1/health` 返回 `200 {"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`；安装目录 `server/index.mjs` 已包含 `application/pdf` strict 导入支持。