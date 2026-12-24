# Ice 去束缚与补齐长期缺口（2026-12-25）

## 起因

用户发现 `docs/reports/core-personal-agent.md` 中「本轮是面向课堂和备考的受限工具循环。通用浏览器操控、跨会话恢复、长期后台任务和英语教练迁移均未实现……」这段**第一阶段历史快照**被后续阅读当成当前 Ice 的约束，叠加代码中的多道较小步数/能力上限，导致 Ice 的能力被压缩、长期目标被遗忘。

## 本轮改动

### 1. 文档：历史报告不再被当成现行约束

- `AGENTS.md`：新增「Ice 当前定位与文档优先级（2026-12-25）」：明确 Ice 是贯穿 Learning OS 的个人管家；当前定位与目标以 `docs/tasks/ice-upgrade.md` 与 `docs/tasks/ice-status.md` 为准；`docs/reports/**` 只是历史快照，不得引用其中的「未实现/受限」作为限制 Ice 的理由；不得用人为次数上限或关键词白名单束缚 Ice。
- `docs/reports/core-personal-agent.md`：顶部加「历史快照（2026-12-22）」提示，并在「受限工具循环」段前再次标明这是第一阶段快照、不代表当前约束。
- `docs/tasks/ice-upgrade.md`：顶部注明它是目标与验收标准，不是完成清单，指向 `ice-status.md`。
- 新增 `docs/tasks/ice-status.md`：记录当前实现状态、验证记录与未完成缺口（统一任务记录、Coach 深度接入、后台任务增强、浏览器增强、记忆蒸馏一期），避免再次遗忘。

### 2. 解除人为执行上限（`src/lib/ice/turn.ts`、`runtime.ts`、`components/ice/chat/iceSteps.ts`）

- 回合上限 `ICE_MAX_ROUNDS`：`120 → 400`；最后一轮模型若仍返回工具调用但已有文本，会保存并返回该文本而不是直接 `step_limit` 丢弃总结。
- 长输出恢复：思考耗尽重试 `3 → 5` 次；长回答续写 `3 → 8` 次；工具调用被截断恢复上限 `2 → 4` 次。
- 单轮工具调用上限 `16 → 32`（DSML / 兼容 JSON / 原生调用统一）。
- 单回合可加载能力上限 `64 → 160`（覆盖全部 158 个 Ice 主模式能力，不再静默截断 `ice.search_capabilities` 加载）。
- 步骤轨迹显示上限 `60 → 200`，长任务不再只看到最后 60 步。
- 保留同一失败调用 2 次后阻止、连续 2 轮全部重复操作则收尾的防死循环熔断；它们是兜底而非能力上限。
- 相应更新 `runtime.test.ts` 的 400 轮期望。

### 3. 通用浏览器操控（`browser.*`）

- 新增 `src/lib/ice/browser.ts` 与 `browser.test.ts`，注册 6 个能力：
  - `browser.read`：读取内置学习浏览器当前页标题、网址、正文摘要（6000 字）与最多 150 个可交互元素（链接/按钮/输入框/下拉/可编辑区，带 `ref`，密码框不回传值）。
  - `browser.click`：按 `ref` 滚动到可见位置并点击。
  - `browser.fill`：按 `ref` 填写输入框/文本域/下拉选项，兼容原生 value setter 并派发 `input`/`change` 事件，不回传密码值。
  - `browser.navigate`：打开公开网址（复用 `openReadingBrowser`，自动校验公开域名）或执行后退/前进/刷新。
  - `browser.find`：在当前页正文查找文字并返回最多 8 段上下文。
  - `browser.scroll`：up/down/top/bottom。
- 目标表面：优先独立学习浏览器窗口（`window`），其次阅读页侧栏（`pane`）；未打开时返回明确提示，先调用 `library.open_in_browser`。
- `src/lib/types.ts` 的 `IceCapabilityGroup` 追加 `browser`（增量契约）；`names.ts`、`manifest.ts`（含关键词/页面预加载）、`gateway.ts`、`turn.ts` 系统提示同步接入。
- `src/lib/ice/turn.ts` 将 `browser.*` 排除在「重复写入跳过」与「写入成功压缩」之外，避免连续点击同一个「下一页」ref 被误判为重复写入；`runtime.ts` 同步不压缩浏览器参数。
- `src-tauri/src/study_browser_view.rs`：`Surface::from_request` 允许主窗口操作 `study-browser` 窗口的原生子 WebView（仍限制 `study-browser` 不能反向操作主窗格）；Rust 单测同步更新。

### 4. 跨会话恢复与任务检查点（`src/lib/ice/resume.ts`、`chat-store.ts`）

- 检查点保留时间 `1 小时 → 7 天`；存储容量提升（48 条只读结果、24 条步骤摘要、80 条草稿步骤、结果 80k 字符 / 总 360k 字符）。
- 新增跨会话任务索引（`ice-resume-index`）：保存检查点时登记、过期或完成时清理；新增 `listIceResumes`、`readLatestIceResume`。
- 新会话首轮若用户说「继续/接着/刚才/上次/中断/没做完/未完成/恢复/接着来」且本会话没有检查点，自动加载最近一条其他会话的未完成任务，带原任务说明与只读结果，并标注「另一个会话中未完成任务的执行记录」。
- 跨会话续写时合并之前的只读结果/步骤摘要（写入仍只作为摘要，不自动重放）；续写成功后同时清理来源会话的检查点。
- 新增 `resume.test.ts` 用例：跨会话索引、加载、续写成功并清理来源。

### 5. 长期后台任务（`background.*`）

- 新增 `src/lib/ice/background.ts` 与 `background.test.ts`，记录持久化在 `db.metadata`（最多 50 条），新增能力：
  - `background.schedule`（`title? prompt runAt? delayMinutes?`）：安排到点自动执行的 Ice 任务；校验过去时间、最多提前一年、`delayMinutes` 1–43200。
  - `background.list`：查看最近 20 条任务及结果摘要。
  - `background.cancel`：取消未执行或正在执行的任务（中止运行中的 AbortController）。
- 执行器：`IceHost.svelte` 在主窗口挂载后启动 30 秒轮询（测试模式跳过），到点调用 `runIceTurn`，单任务最长 10 分钟；成功/失败结果写入通知中心（`type: 'system'`，`success`/`warning`），取消中的任务不会被失败覆盖。
- 边界：只执行用户显式安排的任务，不静默自主消耗 Token；后台没有界面回执，不安排需要点击页面或文件授权卡的动作；系统提示已写清该边界。

### 6. 英语 Coach

- `src/lib/english-coach/harness.ts`：独立 harness 步数 `3 → 16`，单次输出上限 `1600 → 8192`。Coach 已使用与 Ice 相同的 `IceRuntime({ mode: 'coach' })` 与 manifest 的 12 个 `coach.*` 能力；本轮未改其教学提示词与沉浸工作台。
- 合并过程中检测到其他会话对 `harness.ts` 的记忆上下文/跟读证据改动，均已保留。

## 实际验证

- `npm run check`：**1764 files，0 errors / 0 warnings**（最终复跑；此前一次 1763 files 同样 0/0）。
- `node scripts/dev.mjs test src/lib/ice/ src/lib/english-coach/ src/components/ice/ src/lib/chat-turn.test.ts src/lib/chat.test.ts src/lib/chat-v1.test.ts src/lib/contract.test.ts`：**46 个文件、860 项全部通过**（含新增 `browser.test.ts` 5 项、`background.test.ts` 4 项、`resume.test.ts` 跨会话用例）。
- `node scripts/dev.mjs test src/lib/ice/browser.test.ts src/lib/ice/background.test.ts`（实测修正后复跑）：**2 个文件、9 项全部通过**。
- `cargo test --no-default-features`（`src-tauri`，关闭 Dev 后执行）：**12 项全部通过**（含 `study_browser_view` 3 项）。
- 说明：运行期间有其他会话在改 `memory` / `memoryView` / `harness` / `turn` 的系统提示等；合并后已重跑上述检查并确认本轮关键改动仍在。`npm run check` 在其它会话修复 `CATEGORY_LABELS.identity` 后通过。

### 真实桌面端到端实测（2026-12-25 04:00–04:10，Dev 桌面壳 + WebView2）

重启 Dev 后通过 CDP（主窗口 `http://127.0.0.1:5373/`）与真实 AI 提供方（DeepSeek）执行：

1. **浏览器操控**（主窗口 → `study-browser` 独立窗口）
   - `browser.navigate` 打开 `https://example.com` → `browser.read` 返回标题 `Example Domain`、正文与元素 `e1`（链接 `Learn more`）。
   - `browser.click { ref: 'e1' }` 后再次 `browser.read`：地址变为 `https://www.iana.org/help/example-domains`，标题 `Example Domains`，31 个可交互元素。
   - `browser.find('documentation')` 命中 1 处并返回上下文；`browser.scroll` 的 down/top/bottom 均改变 `scrollY`（121.6 → 0 → 121.6）。
   - `browser.navigate` 的 back/forward/reload 往返 `example.com ↔ iana.org` 正常。
   - `browser.navigate` 打开 `https://www.baidu.com` 后读取到百度首页；`browser.fill` 对文本域与 Bing 搜索框（`input[type=text]`）写入「线性代数」并派发输入事件，再次 `browser.read` 确认值保留。
   - `browser.fill` 对 `input[type=file]` 原先抛浏览器底层英文错误，已改为中文明确拒绝「这是文件上传框，不能直接填写……」并补单测。
2. **真实模型自主调用**：用与聊天相同的 `runIceTurn` 发送「打开 example.com，读取标题和链接，点击 Learn more，告诉我跳转后的标题」，模型自动依次调用 `library.open_in_browser` → `browser.read` → `browser.click` → `browser.read`，最终准确回答 `Example Domain` → `Example Domains`。
3. **后台定时任务（真实 30 秒轮询器）**
   - 通过 `background.schedule` 安排 1 分钟后执行的任务（「给出三条数学分析期末复习建议」），未手动触发 tick；约 72 秒后状态由 `scheduled` 自动变为 `done`，`result` 为真实模型生成的三条建议；`db.notifications` 写入 `background:<id>`（`type: system`、`level: success`），`background.list` 可查到该任务。
   - 用真实模型发送「安排一个 1 分钟后的后台任务……现在只安排」：模型调用 `background.schedule` 并正确说明已排期、到点会写入通知中心；随后 `background.cancel` 成功将状态改为 `cancelled`，未遗留待执行任务。
4. **跨会话恢复（真实中断 → 新会话续做）**
   - 会话 A 发送「用学习浏览器打开 example.com、读取标题链接、再打开链接页面并告诉标题」，在第一个 `browser.read` 完成后主动取消（`AbortController`）：本轮以「请求已取消」结束，`readIceResume(sessionA)` 保存了原任务、`library.open_in_browser` 只读结果、`browser.read` 结果摘要与 `cancelled` 草稿；`listIceResumes` 索引到该检查点。
   - 新开会话 B（无任何历史消息）发送「继续刚才的任务，把没做完的部分完成。」：抓取首次 `ai-forward` 请求体确认系统注入了会话 A 的：①原任务前缀（user 消息）；②虚拟工具调用 `library__open_in_browser` 及其真实结果（`tool` 消息）；③宿主提示「本轮附带**另一个会话中未完成任务的执行记录**」（含 `browser.read` 成功摘要）。模型随后继续 `browser.read` → `browser.click` → `browser.read`，正确回答 `Example Domain` → `Example Domains`，会话 B 回答落库为 `complete`。
   - 续做成功后，来源会话 A 与本会话 B 的检查点都被清理，`listIceResumes` 为空。
   - 反向验证：再准备一个已中断检查点后，新会话只发「你好，简单打个招呼就好」，首次请求体不含跨会话任务与宿主提示（未误加载），原检查点仍保留可用。测试创建的 7 个会话与检查点均已删除。
5. **实测发现并修复的缺陷**：学习浏览器窗口挂上原生子 WebView `study-browser-page` 后，Tauri 的 `get_webview_window("study-browser")` 因 `is_webview_window()` 要求窗口内全部 WebView 与窗口同名而返回 `None`，导致再次 `browser.navigate`/`openReadingBrowser` 误走新建分支并报 `a webview with label 'study-browser' already exists`。已在 `study_browser_view.rs` 改用 `get_window` 判断并复用窗口；同类主窗口 `get_webview_window("main")` 隐患（存在侧栏子 WebView 时的 `ice_desk_open_main` / `summon_companion` / 桌宠定位）一并改为 `get_window("main")`。修复后连续三次打开不同网址均成功，且窗口内页面正确切换。

## 未做 / 风险

- 浏览器操控目前是「读取 → 点击/填写 → 再次读取」模式，点击触发 SPA 异步加载时需要模型先 `browser.read` 确认 `ready`；没有自动等待网络空闲的机制。下载仍走既有用户确认导入流程，不允许模型自动下载。
- 跨会话恢复只有首次 `ai-forward` 注入记录（只读结果 + 非只读步骤摘要 + 草稿），不会自动重放中断前的写入操作；新会话需用「继续/接着/刚才/上次/中断/恢复……」等词触发，普通新会话不会误加载。真实对话 UI 上的鼠标点击中断未逐项演练（本轮以 `AbortController` 走同一条 `sendChatMessageStream` 取消与持久化路径）。
- 后台任务只支持一次性定时（不支持周期任务），结果通过通知中心与 `background.list` 查看，尚无独立任务列表 UI；后台无 UI 回执，涉及页面点击/文件确认的任务会失败。
- 英语 Coach 的草稿/口语/测验尚未接入 Ice 统一任务记录（已列入 `docs/tasks/ice-status.md` 待办）；Coach 的提示词与工具执行仍由 `english-coach` 模块承载（共享同一 Runtime 与能力清单）。
- 未运行全量 `npm test` 与 `npm run build`（日常流程不打包）；未提交 git。
