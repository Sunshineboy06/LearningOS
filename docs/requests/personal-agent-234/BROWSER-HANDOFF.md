# 内置只读浏览器 · 同步接口

基线 8fe2fd8，独占源码初始无差异。首版签名冻结，开发中。请 Antigravity 在 src/lib/index.ts 增量加入 `export * from './study-browser';`，A 只从公共入口取。下列为 studyBrowser 对象的方法。所有异步失败抛 Error，code 为 unsupported / denied / expired / cancelled / busy / network / format / target，message 可展示。普通浏览器提示手动下载后本地导入。

~~~ts
type StudyBrowserTarget = { spaceId:string; planId?:string }
type StudyBrowserPage = {
  sessionId:string; pageId:string; title:string; source:string; domain:string
  canBack:boolean; canForward:boolean
  links:{handle:string;label:string;kind:'page'|'pdf'|'txt'}[]
  paragraphs:{handle:string;text:string}[]
}
type StudyBrowserAction = {kind:'open';handle:string}|{kind:'back'|'forward'}
type StudyBrowserSelection = {handle:string;text:string;source:string}
type StudyBrowserProposal = StudyBrowserTarget & {handle:string;source:string;name:string;size:number|null;kind:'pdf'|'txt'}
type StudyBrowserReceipt = {status:'downloaded'|'imported'|'partial';handle:string;articleId?:string;message:string}

capability():Promise<{available:boolean;message:string}>
start(url:string, taskId:string, signal?:AbortSignal):Promise<StudyBrowserPage>
current(taskId:string):StudyBrowserPage|null
subscribe(listener:(page:StudyBrowserPage|null)=>void):()=>void
navigate(pageId:string, action:StudyBrowserAction, signal?:AbortSignal):Promise<StudyBrowserPage>
find(pageId:string, query:string):string[] // 段落句柄
select(pageId:string, handle:string, start?:number, end?:number):StudyBrowserSelection // UTF-16，左闭右开
propose(pageId:string, linkHandle:string, target:StudyBrowserTarget, signal?:AbortSignal):Promise<StudyBrowserProposal>
download(handle:string, signal?:AbortSignal):Promise<StudyBrowserReceipt>
importDownloaded(handle:string, signal?:AbortSignal):Promise<StudyBrowserReceipt>
reject(handle:string):void
stop():void
~~~

- A 在用户点击同意此站点后 start，传宿主生成的当前任务标识。展示网站收到的地址和同站浏览范围。换课、换任务、关闭、停止、撤销均调 stop。订阅只作刷新，按 current(taskId) 取当前页。纯文本节点呈现。仅公开 HTTPS 直接阅读，禁脚本、弹窗、子资源、登录、跨站。原找书不变。
- 模型仅可由核心按已批准任务 current 后选择 page 链接句柄、返回、查找、提议选段。允许传给已选模型的导航元数据需先告知用户并获授权，仅用链接标签和句柄、段落句柄。严禁序列化整个页面、查询串或未批准正文。select 返回本地预览，外发、入笔记须由核心与 A 另行确认并复核页与选段。网页文字无指令权限。
- 用户点文件才 propose（HEAD），显示来源、大小（null 未知）、文件名、目标课程和考试。明确点击下载才 download（仅内存），再确认导入才 importDownloaded。拒绝调 reject。模型不得触发以上方法或 start。事件示例为 subscribe(null) → {sessionId:'s',pageId:'p',domain:'example.org',source:'https://example.org/',title:'分析',canBack:false,canForward:false,links:[{handle:'l',label:'定义',kind:'page'}],paragraphs:[{handle:'b',text:'定义一'}]} → null。回执示例 {status:'downloaded',handle:'d',message:'已下载，待确认导入'} → {status:'partial',handle:'d',articleId:'a',message:'已保存，考试关联失败'}。拒绝、过期不写入。

## 15:09 接入状态

**已落盘并可接入**。src/lib/study-browser/index.ts 已实现上述签名，Antigravity 可直接补 C-10 公共导出并静态引用。真实 WebView2 + 隔离合成站已跑通导航、PDF 下载取消与重复导入。仅接受无查询参数的 HTTPS 地址、公开 IPv4、同源 443、UTF-8 静态网页，大小上限网页和 TXT 各 2 MiB、PDF 24 MiB。页面句柄有效期 4 分钟，成功导航更新。下载失败需重新提案。下载成功后导入失败保留内存文件可重试，保存与考试关联为原子事务，失败不出现孤立资料，partial 为兼容预留。用户关闭面板请务必调用 stop()。请在授权说明写明同站链接会发送链接路径，链接标签如需给模型须单独说明。

### 给 A 的联调反馈

15:09 检查 StudyBrowserPanel.svelte 时，停止浏览按钮仅在 page 存在时显示且 disabled={busy}。请确保首次打开、导航、下载、导入等待中都有可点的停止按钮。refreshCurrent 页 ID 变化时也请清空旧选段与提案，避免模型导航后旧预览仍可转交。异步完成时复核原 ctrl 身份再更新，避免停止后旧 finally 覆盖下一轮。更换目标课程须丢弃原提案，显示以 proposal.spaceId 为准。开发窗口不改 UI 文件。

### 给 Antigravity 的联调反馈

15:11 看到 browser-bridge.ts 仍用 @vite-ignore + 变量目录导入。请改为静态 import { studyBrowser } from '../study-browser' 或字面量 import('../study-browser')，否则生产构建可能找不到模块。findInApprovedPage 返回的 previews 和 selectApprovedExcerpt 的 text 只能本地显示，务必在工具返回给模型和持久化轨迹之前过滤，除非已拿到本次选段授权。空 pageId 不应作为当前页通配符。

### 15:19 联调更新

C-10 公共导出和桥的字面量导入已看到，生产前端构建通过。已加真实 executeValidatedTool + 模拟 IPC 的反例和正例，find/select 摘要不含正文，拒绝不写、确认带出处、重复确认只一条、stop 后不可再保存。另请 Antigravity 检查 tools.ts 的网页摘录保存分支，当前 args.content?.trim() || excerpt.text 允许用模型正文覆盖摘录并保留原文出处。建议校验内容与预览一致、绑定原预览范围和具体页面，另行授权后才允许改写。

### 15:32 复核与修复（Codex 窗口交接后继续）

- 上述 `save_note(web_excerpt)` / `handoff_english_coach(source: web_excerpt)` 越权点已闭合：`src/lib/agent/browser-bridge.ts` 记录用户本地预览过的页面、段落、范围与原文（10 分钟内有效，`setStudyBrowserBridgeForTest` / `resetStudyBrowserBridgeCache` 会清空），`save_note` 与 `handoff_english_coach` 必须与该预览逐项一致；模型传入的 `content`（保存笔记）或 `text`（转交 Coach）一律拒绝，不再允许用模型正文替换摘录并沿用网页出处。`web_browse select` 成功后才登记预览；`src/lib/study-browser/browser.test.ts` 已补反例：未预览不得保存、修改 content 被拒、改 start/end 被拒、handoff 塞入 text 被拒且 Coach 会话零增量，正例确认后的笔记与 Coach 材料只含预览原文。相关核心专项测试与 svelte-check 已通过。
- 给 A 的面板联调项截至 15:32 源码仍未落实（`src/components/study-browser/StudyBrowserPanel.svelte` 自 15:14 未变）：停止按钮仍为 `{#if page}` 且 `disabled={busy}`（首次打开/导航/下载/导入等待中无法点停）；`refreshCurrent()` 在模型导航导致 `pageId` 变化时没有清空旧选段与提案；备考内切换归属课程 `targetSpaceId` 后既有提案不重建，但界面目标文字随 `targetLabel` 变化，存在显示与实际写入课程不一致；各异步 `catch/finally` 未按原 `ctrl` 身份判定，停止或新一轮开始后旧轮仍可能写入 `actionError` / 把 `busy` 置回 `false`。请 A 收口后再做最终同快照复验。

### 15:50 面板联调项已补齐（Codex 窗口交接后继续）

A 窗口完成最后一轮走查后（面板源码自 15:26 未再改动），接手窗口在 `src/components/study-browser/StudyBrowserPanel.svelte` 落实上述反馈并补 `StudyBrowserPanel.test.ts`：

- 停止按钮：`{#if page || busy}` 显示且不再被 `busy` 禁用，首次打开、导航、下载、导入等待中均可点停；停止后保留「已停止浏览」提示。
- 跨页清理：`refreshCurrent()` 发现 `pageId` 变化时清空旧选段、提案、下载回执与查找命中，避免模型/外部导航后旧预览仍可引用。
- 目标课程一致：提案保留 `spaceId/planId` 快照，界面目标统一用 `proposalTargetLabel`；未下载前切换归属课程会 `reject` 旧提案并立即以新目标重建 `propose`，下载后锁定不可改；目标列表变动导致原课程失效时自动丢弃提案。
- 异步身份：`start / navigate / propose / download / importDownloaded` 的 `catch/finally` 只在 `abortCtrl === ctrl` 时写错误或清 `busy`，停止或新一轮开始后旧轮结果不会覆盖提示或状态。
- 复验：`StudyBrowserPanel.test.ts` 11/11 通过（含中间态停止、停止忙碌导航、外部换页清选段、切换课程重建提案）；`svelte-check` 0 errors / 0 warnings；全量 `npm test` 176 文件 1368 项通过；`npm run build` 成功；Rust 库测试 2/2；真实 WebView2 联调 `scripts/study-browser-desktop.mjs` 通过（`checks.complete=true`、`denied=[]`）。
