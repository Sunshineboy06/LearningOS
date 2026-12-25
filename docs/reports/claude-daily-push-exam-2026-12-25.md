# 每日英文推送按考试方向分流（2026-12-25）

## 本轮完成

- 每日英文推送新增四个方向：**四六级、考研英语、托福、雅思**；默认每日英文 **2 篇**（可调 1–5），人民日报电子报仍为 1 份，总篇数上限 `dailyLimit = 英文篇数 + 是否有电子报`。
- 每个方向预置 3 个不同网站来源，按本地日期轮换其中 2 个站点、每站取 1 篇，保证当天 2 篇来自 2 个不同网站：

  | 方向 | 预置来源 |
  | --- | --- |
  | 四六级 | China Daily 主站、Sixth Tone RSS、Beijing Review 首页 |
  | 考研英语 | The Conversation Atom、Aeon RSS、Psyche RSS |
  | 托福 | Quanta RSS、Smithsonian RSS、MIT News Research RSS |
  | 雅思 | The Conversation Atom、Aeon RSS、Smithsonian RSS |

- 预置来源加质量保护：跳过 `/videos/`、`/podcast/` 等非阅读页面；正文少于 120 个英文词的页面（如图片集、纯摘要）跳过并继续取下一篇。自定义来源不受此限制，保持原行为以防影响中文自定义源。
- 方向与文章绑定：英文推送写入 `examDirection`；切换方向后，旧方向的当日推送不再出现在今日推送列表，已保存到书架的不受影响；同日再次检查会按新方向自动补推。
- 设置迁移：首次读取旧设置时，从词汇目标 `vocab.goalState`（cet4/cet6 → 四六级，其余对应）推导方向；旧默认来源集合自动迁移为新方向预置来源；自定义来源保留。
- 推送设置界面：新增「英语推送方向」四选一卡片；切换方向只替换预置英文来源，保留人民日报电子报和自定义来源；保存后若方向变化，立即触发一次强制刷新。推送卡片显示方向标签（如「四六级」「雅思」）。
- 契约新增（均为可选字段或新增导出）：`EnglishPushDirection`、`EnglishPushPreset`、`BookshelfSettings.englishExam/englishLimit`、`BookshelfItem.examDirection`；`lib/index.ts` 导出 `ENGLISH_PUSH_PRESETS`、`ENGLISH_PUSH_DIRECTIONS`、`PEOPLE_DAILY_EPAPER_SOURCE`、`isPeopleEpaperUrl`。
- 测试：新增 `src/lib/ice/bookshelf-exam.test.ts`（7 项），更新 `services.test.ts`、`DailyPushPanel.test.ts` 的默认设置与保存断言。

## 来源核对与调整

- 计划中曾考虑 The Guardian 的 RSS；用本地数据服务相同的 Node 抓取实测返回 **403**（curl 直连为 200），桌面端会失败，因此全部移除。
- VOA Learning English RSS 虽可访问，但最新条目停在 2025-04，已停更，不用。
- 最终预置来源均用真实网络（Node HTTPS，模拟本地服务抓取头）跑通四个方向：每方向 2 篇、2 个不同站点、无报错；正文词数示例：Beijing Review 612、Sixth Tone 671、Psyche 1602、Aeon 3066、MIT News 1091、Smithsonian 835。
- 未验证来源未纳入：Reuters（401）、Economist/Atlantic/NYT/FT（403）、British Council（403）、Nature/Science News 文章页（503/403）、Nautilus/Phys.org 正文提取失败或过短、Psychology Today RSS 失败、聚合站（Readen/可可英语/懒笔记等）。

## 验证结果

- `npm run check`：**1780 files，0 errors，0 warnings**。
- 定向测试（`node scripts/dev.mjs test`）：`bookshelf-exam.test.ts` 7/7、`services.test.ts` 14/14、`bookshelf-cleanup.test.ts` 4/4、`DailyPushPanel.test.ts` 11/11、`readingReal.integration.test.ts` 3/3 全部通过。
- 真实联网临时测试（已删除，不留在仓库）：四个方向各 2 篇、2 个不同网站、无错误。
- 浏览器实测（`dev-isolated` 5174，未碰其他会话的 Dev）：打开阅读 → 今日推送 → 推送设置，确认四项方向卡片、每日英文 2、来源列表；切换到雅思后来源变为 The Conversation / Aeon / Smithsonian，同时保留人民日报电子报和自定义来源；截图确认 2×2 布局。测试用 Dev 已停止。
- `npm run build`：**退出码 0**（仅有既有的 chunk 体积等提示）。
- `npm test`（全量）：**292 个测试文件通过、2 个失败；2586 项通过、4 项失败**，失败均与本轮无关：
  - `src/components/reader/readerViewHtml.test.ts` 3 项失败（工作区已有未提交的 `ReaderView.svelte` / `ReaderView.test.ts` 等改动，非本轮文件）；
  - `src/lib/today-first-run.test.ts` 1 项失败，单独重跑通过（并行时的偶发失败）。

## 补修：设置考研后没有更新推送（同日）

- 现象：用户在推送设置选择「考研英语」并保存后，今日推送仍是旧文章，没有抓取考研来源。
- 定位（只读检查 Dev 的 WebView IndexedDB）：设置已正确保存为 `englishExam: "kaoyan"`、来源为考研三站；但当天早些时候按旧默认（无 `examDirection` 标记）推送的英文文章既仍然显示，又被计入「今日英文篇数」配额，导致按考研方向刷新时认为配额已满，0 报错地直接结束、没有新文章。
- 修复：
  - 历史无方向英文推送一律视为旧版「四六级」：方向不匹配时不再显示、不再占用当前方向配额；人民日报电子报保持与方向无关。
  - 状态键升至 `ice.bookshelf.status.v5`，升级后当天会按当前方向重新检查一次。
  - 刷新进行中收到强制刷新（切换方向/保存设置）时不再丢弃：Core `refreshBookshelf` 排队并在当前轮结束后按最新设置强制重跑；UI `runRefresh` 同样排队等待，保存设置后始终强制刷新并显示最终结果。
  - 补充回归用例：切换方向后立即再次检查、旧无方向推送隐藏并释放配额、刷新中排队强制刷新（Core 与 UI 各一组）。
- 跟进验证：
  - 定向测试 5 个文件 42 项全部通过（`bookshelf-exam` 9、`services` 14、`bookshelf-cleanup` 4、`DailyPushPanel` 12、`readingReal.integration` 3）。
  - 经正在运行的 Dev 本地数据服务（`127.0.0.1:5201/api/v1/web-import`，`strict: true`）实测考研四个地址：人民日报电子版、The Conversation Atom、Aeon、Psyche 的源页与三篇示例文章页均 HTTP 200 且能取到正文。
  - 最新 `npm run check`：1780 files，0 errors，0 warnings；`npm run build`：退出码 0；全量 `npm test`：293 个测试文件通过、1 个失败，2591 项通过、3 项失败，仅剩既有的 `readerViewHtml.test.ts` 3 项（与本轮无关，原因同下）。
  - 未重启或改动用户正在运行的 Dev 进程与数据；新逻辑会在下次打开「阅读 → 今日推送」或点击「立即刷新」时生效（Electron 已重新加载新代码）。

## 补修：英文标题中的弯引号变成乱码字（同日）

- 现象：Psyche 文章标题 `What does it take to see the world with a skater’s eye?` 显示成 `skater恠 eye?`。
- 定位：标题经 `cleanImportedTitle` → `repairGarbledText` 处理；`tryLatinRepair` 把 `’` 按 CP1252 转成字节 `0x92` 后，与后面的 ASCII `s`（`0x73`）恰好组成合法 GBK 双字节并解码为「恠」，且误判为"已修复"。所有带弯引号/破折号的英文标题（`’s`、`“…”`、`—` 等）都有同样风险。
- 修复（`src/lib/text-garble.ts`）：仅当文本确实由高字节密集组成（或带明显 mojibake 标记）时才尝试 GBK 回译，普通英文句子里的单个弯引号不再被当成 GBK 字节。
- 验证：
  - `src/lib/text-garble.test.ts` 新增 4 条英文排版标点标题回归用例（修复前 1 项失败并复现 `skater恠 eye?`，修复后通过）。
  - 定向测试 6 个文件 68 项全部通过（text-garble 8、ai-review 11、import 23、exam-outline 14、bookshelf-exam 9、SafeMarkdown.garble 3）。
  - `npm run check`：1780 files，0 errors，0 warnings；`npm run build`：退出码 0。
- 说明：修复前已写入本机的乱码标题不会自动改写；重新打开 阅读 → 今日推送若仍看到旧的 Psyche 卡片，可点「不感兴趣」后点「立即刷新」换一篇，之后新抓取的文章标题会正常显示。

## 补修：点「不感兴趣」后立即刷新没有补新文章（同日）

- 现象：把标题乱码的 Psyche 卡片点「不感兴趣」隐藏后，再点「立即刷新」提示已更新，但只剩 Aeon 一篇，没有补位文章。
- 原因：`refresh` 统计今日已占用配额时没有排除已标记为 dismissed 的推送；被隐藏的 Psyche 仍占 1 篇英文名额和 1 个总名额，`dailyLimit` 与 `englishLimit` 都被算满，刷新直接跳过抓取。已隐藏文章的 URL 与内容哈希仍保留在去重集合里（避免重复抓同一篇），只是不再占配额。
- 修复（`src/lib/ice/bookshelf.ts`）：refresh 计数时跳过已 dismissed 的今日推送；保留其 URL/哈希去重，因此补位会取下一候选或下一来源，不会把同一篇再抓回来。
- 验证：新增回归用例「refills the daily quota after a pushed article is dismissed」（推送 1 篇 → dismiss → 强制刷新得到不同文章）；`bookshelf-exam` 10、`services` 14、`DailyPushPanel` 12，3 个文件 36 项全部通过；`npm run check` 0 错误 0 警告；`npm run build` 退出码 0。
- 使用：Dev 重新加载代码后，再点一次「立即刷新」即可补上新的考研文章（旧 Psyche 仍保持隐藏）。

## 未做与限制

- 未做二期「本地考试词汇覆盖打分、生词命中、题材轮换」；当前按方向来源池 + 每日轮换 + 质量保护选文，尚未按词书覆盖率排序。
- 未把推送文章自动接入英语空间的精读/听力/复述（一材多用仍为后续可选）。
- The Conversation Atom 约 610KB、个别时候加载 4 秒以上；靠三源轮换和失败跳过兜底，未单独调高超时。
- 来源可达性会随网络和站点策略变化；本次实测时间为 2026-12-25。
- 本轮同时改了 Core 的 `src/lib/ice/bookshelf.ts` 与 UI/契约文件，尚未经 Codex 互审；未执行 git 提交、未打包、未发布。
