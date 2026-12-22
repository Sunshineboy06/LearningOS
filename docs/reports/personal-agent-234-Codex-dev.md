# Codex 浏览器开发报告（交接后续作完成）

基线 8fe2fd8081bf82f61f46c6bfea8be2220d933397。开始时本窗口源码无差异，保留原英语、词典等并行工作。没有安装依赖、提交、推送、覆盖安装版或签名。接口见 [BROWSER-HANDOFF.md](../requests/personal-agent-234/BROWSER-HANDOFF.md)。证据均在本报告同名目录。原 Codex 窗口在 15:23 因额度耗尽交接，15:30 起由接手窗口继续完成剩余三项。

## 已完成

- src-tauri/src/lib.rs、study_browser.rs、study-browser.cjs。限定 main 的命令，每次批准使用独立便携 Node 读取进程，远程站点不进入 WebView。固定公开 IPv4，拒绝非 HTTPS、凭据、查询串、跨站跳转、特殊地址与文件跳转。仅支持同站 443、静态 UTF-8、网页和文本 2 MiB、PDF 24 MiB。无远程脚本、登录、子资源。停止终止读取进程。
- src/lib/study-browser/{index,session,save,browser.test}.ts。任务绑定、四分钟页句柄、前进后退、查找摘录、HEAD 提案、确认后内存下载、二次确认导入。复用 parseFile/createArticle/attachExamMaterial，课程内按内容去重，资料、考试、时间线同事务。导入失败保留下载可重试。普通浏览器手动降级。
- scripts/study-browser-policy.test.mjs、study-browser-desktop.mjs、study-browser-webview.mjs。临时 Tauri 副本、独立 WebView2 数据、5510–5514 回环合成站，只在测试副本替换 DNS/TLS 传输。没有验证公网、真实模型、签名安装或原找书网站在线访问。

### 接手续作（15:30–15:55）

1. **网页摘录保存/转交越权点（交接清单第 2 项）已闭合**
   - 复核确认原实现仍存在：`save_note(target:'web_excerpt')` 的 `args.content?.trim() || excerpt.text` 允许模型正文覆盖网页摘录并沿用原文出处；`handoff_english_coach(source:'web_excerpt')` 的 `text = text || excerpt.text` 同样可用模型文本替换摘录；且保存/转交未绑定用户刚预览的页面与范围。Antigravity 窗口已交付报告（15:22）未覆盖此点，接手窗口落最小修复。
   - `src/lib/agent/browser-bridge.ts`：`selectApprovedExcerpt` 返回归一化 UTF-16 `start/end`；新增预览登记 `recordApprovedExcerptPreview` 与校验 `assertApprovedExcerptPreview`，按 taskId+pageId+handle 记录预览时的页面、段落、范围、原文与去查询串出处；10 分钟有效（实际还受 4 分钟页句柄限制）；`setStudyBrowserBridgeForTest` / `resetStudyBrowserBridgeCache` 时清空，避免跨测试泄漏。
   - `src/lib/agent/tools.ts`：`web_browse select` 成功后才登记预览；`save_note(target:'web_excerpt')` 拒绝任何 `args.content`，并在 `selectApprovedExcerpt` 后校验与预览逐项一致才写入 `excerpt.text`；`handoff_english_coach(source:'web_excerpt')` 拒绝任何 `args.text`，同样校验一致后只使用 `excerpt.text`。
   - `src/lib/study-browser/browser.test.ts`：补反例与正例——未预览不得保存；模型传 `content` 被拒；改 `start/end` 被拒；转交 Coach 塞入 `text` 被拒且 Coach 会话零增量；未授权保存仍零写入；确认后的笔记与 Coach 材料只含预览原文且不含 FORGED；stop 后不可再保存。
2. **A 面板联调项（交接清单第 1 项）已闭合**
   - A 窗口完成走查后（`StudyBrowserPanel.svelte` 自 15:26 未再改动），接手窗口在 `src/components/study-browser/StudyBrowserPanel.svelte` 落实 Codex 15:09 反馈：停止按钮在 `page || busy` 时显示且不再被 `busy` 禁用（首次打开/导航/下载/导入等待中都可点停）；`refreshCurrent()` 在 `pageId` 变化时清空旧选段、提案、下载回执与查找命中；提案以 `spaceId/planId` 快照显示目标（`proposalTargetLabel`），未下载前切换归属课程会 `reject` 旧提案并立即按新目标重建 `propose`，下载后锁定；`start/navigate/propose/download/importDownloaded` 的 `catch/finally` 只在 `abortCtrl === ctrl` 时写错误或清 `busy`，停止或新一轮开始后旧轮结果不覆盖提示/状态；目标列表使原课程失效时丢弃旧提案。
   - `src/components/study-browser/StudyBrowserPanel.test.ts`：11/11 通过（新增中间态停止与迟到 start、忙碌导航停止与迟到错误、外部换页清旧选段、切换归属课程重建提案并核对目标文案；原测试同步改为验证重建后的提案目标）。

## 结果与复跑

- 15:21 初次交付记录：`npm run check` 0 错 0 警告，`npm test` 175 文件 1350 全通过，`npm run build -- --outDir %TEMP%/los-reader-final` 成功；早期失败日志是并行开发中间快照。见 final-check.log、final-tests.log、final-build.log。
- 15:49–15:53 接手续作后的复验（A/B/C 窗口仍在收尾写入，最终独立验收须在冻结快照上复跑）：
  - `npm run check`：`svelte-check found 0 errors and 0 warnings`，见 resume-check2.log。
  - `npm test`：176 文件 / 1368 用例全部通过，36.11s（15:51:09 开始），见 resume-tests2.log。
  - `npm run build -- --outDir "%TEMP%\los-reader-final"`：成功，32.60s，见 resume-build2.log（保留 chunk 大小提示）。
  - 受控浏览/Agent 专项（`src/lib/study-browser`、`src/components/study-browser`、`src/lib/agent`、`src/lib/study-agent.test.ts`、`scripts/study-browser-policy.test.mjs`）：6 文件 / 63 用例通过，见 resume-focused.log。
  - `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --target-dir "%TEMP%\los-browser-target" --lib`：2/2 通过，见 resume-rust.log。
  - 真实 WebView2 联调：`node scripts/study-browser-desktop.mjs` 在安全修复后已通过（desktop-after-fix.log：`checks.complete=true`、全部检查项 true、`denied=[]`、退出码 0）；面板修复后再次复跑同样通过（desktop-after-panel.log：`checks.complete=true`、含 `panelQuote`/`panelRevoke` 在内全部检查项 true、`denied=[]`、退出码 0）。
- 早期 `desktop.log` 为真实 WebView2 核心闭环通过记录；`webview-final.log`/`final.txt` 为 Codex 15:23 前一次联调结果。扩展联调曾遇桥实例不一致、开发预编译和入口顶层 await 超时，已抽离 session、改用预构建和异步入口。复跑 `node scripts/study-browser-desktop.mjs` 时避免与同 target 的 cargo 同跑。

## 剩余与未验证

1. 真实模型、公网真实网站、签名安装包不在本窗口已验证范围；WebView2 联调使用隔离临时 crate 副本与 5510–5514 本机合成站（只在副本替换 DNS/TLS 传输），未改变生产解析/校验代码，生产代码没有本机地址例外。
2. 15:49–15:53 的三条命令与专项是在 A/B/C 窗口仍在收尾写入期间执行的（截至 15:54 三个窗口报告尚未落盘）；最终独立验收须在冻结后的同一快照复跑，并保留历史失败报告。
3. 未修改 `src/lib/index.ts`、`src/lib/types.ts`、`src/lib/contract.test.ts`、`package.json`、签名或更新渠道；跨窗口的最小修复（`src/lib/agent/tools.ts`、`src/lib/agent/browser-bridge.ts`、`src/components/study-browser/StudyBrowserPanel.*`）已在 [BROWSER-HANDOFF.md](../requests/personal-agent-234/BROWSER-HANDOFF.md) 登记，供独立验收核对。
