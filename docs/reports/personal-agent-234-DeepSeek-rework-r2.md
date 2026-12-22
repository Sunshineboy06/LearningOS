# Personal Agent 第二、三、四阶段 R2 返工报告（DeepSeek · UI / Beta 密钥 / 发布守卫）

- 日期：2026-12-21
- 角色：DeepSeek（运行在 Claude Code 内），负责 R2 返工任务书第六节：界面收口、待判 UI、Beta 密钥与发布守卫
- 结论：本窗口任务范围内代码、测试、隔离构建、密钥扫描与隔离 Chromium 走查均已完成；**不自行验收**，等待协调者/验收方复核
- 交接文档：[R2-UI-HANDOFF.md](../requests/personal-agent-234/R2-UI-HANDOFF.md)
- 证据目录：[personal-agent-234-DeepSeek-rework-r2/](personal-agent-234-DeepSeek-rework-r2/)

## 1. 基线与环境约束

- 起始 `git HEAD`：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（分支 `main`）
- 结束时 `HEAD` 未变；本窗口**未执行**任何 `git commit / add / reset / checkout / stash` 等改 Git 状态命令
- 未安装/升级依赖；未编辑 `package.json`、`vite.config.ts`、`src/lib/types.ts`、`src/lib/index.ts`、`contract.test.ts`
- 未读取 `.env.beta.local`、`.env.release.local`、真实 Key 或用户数据；仅 `Test-Path` / 列文件名确认存在（`.env.beta.local` 81 字节、`.env.release.local` 227 字节）
- 无真实模型授权：未发起外部模型/网络调用，浏览器走查均使用本地 fake AI（5581）与隔离本机服务
- 端口仅使用 `5580–5589`，只清理本窗口启动的 Vite / fake AI / Chromium / 本地数据与网关进程
- 未改 `docs/reports/personal-agent-234-acceptance-r2/**` 或旧验收证据；旧截图仅**复制**一份到本报告证据目录作对照
- 根目录残留（仅登记，未删除，等待用户确认）：
  - `(x.innerText`（0 字节，未跟踪）
  - `0){`（0 字节，未跟踪）
  - `LearningOS-English-Coach.zip`（1,768,172 字节，未跟踪）
  - `dist/`（已忽略，其他窗口构建产物）

## 2. 修改文件清单（均在独占清单内）

| 文件 | 修改说明 |
|---|---|
| `src/components/english/coach/CoachMessage.svelte` | `QuizGradeCard` 接入可选 `quizId` / `materialId`；`quiz_grade` 卡仅当卡片身份与当前活动题组/材料一致时绑定当前题状态，否则只展示历史快照并禁用重试并显示过期/不支持重试说明；`onRetryGrade(questionId, { quizId, materialId })` 传原题组绑定；pending 判断兼容旧卡及 `retryable:false`；仅身份匹配时显示 evidence |
| `src/components/english/coach/CoachMessage.test.ts` | 更新重试绑定断言；新增 4 项测试：缺身份旧卡不可重试；新题组复用 `q-1` 不绑定新题；同 `quizId` 不同材料不绑定；`retryable:false` 不显示重试 |
| `src/components/english/coach/pendingGrade.ts`（新增） | `isPendingGradeCard`、`turnHasPendingGrade`、`shouldSuppressInvalidAction`：判断本轮是否为 pending_grade 场景 |
| `src/components/english/coach/pendingGrade.test.ts`（新增） | 3 项测试：legacy 卡、B09 形状、真正拒绝仍保留 `invalid-action` |
| `src/views/EnglishView.svelte` | 防御性调用 `shouldSuppressInvalidAction`，B09 场景不显示“模型返回了无效操作，本次未执行任何改动。”；`retryQuizGrade` 捕获原卡 `quizId/materialId` 绑定并与当前身份比对，不一致直接提示已过期；重试选项合并当前 `expectedTaskId` 与原卡 `expectedQuizId/expectedMaterialId`；`stale` 且带绑定时重载当前会话并给出放弃提示 |
| `src/App.svelte` | `.compact-top` 由 `position: sticky` 改为 `position: relative`，窄屏/125% 缩放下顶栏与悬浮 Logo 随页面滚出，不再遮挡首张词卡词头“app”；桌面布局样式未改 |
| `src/components/CompanionPanel.svelte` | `.ctx-line` 增加 `min-width: 0`（保持既有换行布局） |
| `src/components/CompanionPanel.test.ts` | 把 happy-dom 恒真的宽度断言改为源码结构+CSS 契约（`.ctx-line`/`.ctx-text` 的 flex、min-width、overflow-wrap、text-wrap、svg flex 等）；新增历史持久化取消学习任务卡组件测试 |
| `src/lib/beta-env.ts` | `betaDefaultDeepSeekKey()` 恒返回 `''`，不再引用 `VITE_LO_BETA_DEEPSEEK_API_KEY`；`isBetaBuild()` 仅读取 `VITE_LO_BETA` |
| `src/lib/ai-providers.ts` | 移除 `betaDefaultDeepSeekKey` 引用与 `BETA_DEFAULT_SEEDED_KEY`；`ensureBetaDefaultProvider()` 不在 Beta 写入/内联默认 provider（用户运行时在设置自填）；保留 `BETA_DEFAULT_PROVIDER_ID` 供旧记录识别 |
| `src/lib/beta-defaults.test.ts` | 重写 4 项：正式构建不 seed；Beta 即使 stub `VITE_LO_BETA_DEEPSEEK_API_KEY` 也不 seed、默认 Key 为空、provider 列表为空、resolve 为 null；用户自配 provider 保留；静态断言 `beta-env.ts` 不含 `VITE_LO_BETA_[A-Z_]*KEY` 与 `import.meta.env.[A-Z_]*API_KEY` |
| `scripts/release-desktop.mjs` | 新增发布前密钥扫描：默认扫描 `dist-beta`、`dist-prod`、`dist`；`sk-` 30+ 字符命中硬失败；输出脱敏为 `sk-***（已脱敏，长度 N）`（文件/行号/长度）；导出 `redactBundledSecret`、`scanBundledSecrets`、`formatSecretScanSummary`、`assertNoBundledSecrets`；`releaseDesktop()` 开头执行扫描并返回 `secretScan`；CLI 支持 `--scan-only`、`--scan-dir`（单目录覆盖扫描目标，可用于 `--scan-only` 或发布会话） |
| `src/components/agent/toolEvents.ts` | 仅 F4 需要：移除 `leftoverTurnEvents` 对 cancelled `study_task` 的实时轨迹特判（核心已把取消结果持久化到 `message.studyResults`，旧特判导致刷新前重复渲染两张取消卡） |
| `src/components/agent/toolEvents.test.ts` | 同步断言实时轨迹不再保留 cancelled 结果，避免 UI 重复取消卡回归 |

> 说明：工作区中同时存在 Codex / Antigravity / ZCode 的并行改动（`src/lib/**`、其他 `src/components/english/coach/**`、`src/components/agent/**` 等），不属于本窗口修改；本窗口只在上述清单文件落笔。

## 3. 逐项完成情况

| 返工项 | 状态 | 证据/说明 |
|---|---|---|
| F6 UI：pending_grade 不触发 `invalid-action` 横幅；B09 只显示待判卡、摘要、重试与完整待判说明 | 完成 | Codex 新内核已落地（`manage_quiz` pending trace `ok:true`、卡含 `quizId`/`materialId`、`status:'pending_grade'`、`countedInScore:false`、`retryable:true`）；UI 侧新增防御 `pendingGrade.ts` 并在 `EnglishView.svelte` 抑制误报；隔离浏览器 B09 走查 **4/4 PASS**：卡片与轨迹显示“待判题（未计入成绩）”，无 `invalid-action` 横幅，重试后仅计一次且工作台一致 |
| F6 历史 `quiz_grade` 绑定原题组，避免新题组复用 `q-1` 错配 | 完成 | `CoachMessage.svelte` 身份校验（`quizId` + `materialId` 与当前 `quiz.id`/`quiz.materialId`/`detail.material.id` 全等）与 `EnglishView.retryQuizGrade` 双重绑定；旧卡缺身份、错配、题不存在、非 pending、不可重试均只展示快照且无「重新判题」按钮；`CoachMessage.test.ts` 10 项通过 |
| F7 视觉：1024@125%（819×614@1.25）Logo 不遮挡首张词卡词头“app”，不破坏 1280×800 / 1440×900 | 完成 | `.compact-top` 取消吸顶；隔离 Chromium `verify-logo-overlap.mjs` **7/7 PASS**：`scrollY=573` 时 `.compact-top` / Logo 已滚出视口（Logo bottom=-517，不可见），词头“app” `x=39, y=25.4, w=44.5, h=26.4` 在视口内且与 Logo 不相交；1280×800、1440×900 顶栏/侧栏/首卡正常无溢出。见截图对照与 `logo-overlap-report.json` |
| F7 Beta 密钥：不再把 `VITE_LO_BETA_DEEPSEEK_API_KEY` 打包进前端；发布守卫扫描 `dist-beta` 硬失败且脱敏 | 完成 | `beta-env.ts`/`ai-providers.ts`/`beta-defaults.test.ts` 已改；`release-desktop.mjs` 已加扫描与 `--scan-only`；隔离 prod/beta 构建（dummy 值）扫描真实命中均为 0；dummy fixture 命中时 exit=1 且输出仅脱敏信息，`releaseDesktop()` 抛出脱敏错误中止发布 |
| CompanionPanel 换行测试：替换 happy-dom 恒真宽度断言 | 完成 | 改为源码结构 + CSS 契约断言（读 `src/components/CompanionPanel.svelte` 源码），并保留渲染断言；`CompanionPanel.test.ts` 21 项通过 |
| F4：取消结果持久化后刷新仍显示取消卡 | 完成 | 确认 `tools.ts` 取消分支 `persisted: true`；新增/修复 UI 实时轨迹去重（`toolEvents.ts`）；隔离浏览器 `walk-f4` **3/3 PASS**：取消后 `studyResults` 含 `{kind:'study_task', action:'cancelled', id, spaceId, dueDate, label, returnContext?}`，刷新前后均只有一张“已取消 · 复习极限证明 / 已移入可恢复回收站”卡且无「查看计划」按钮 |
| 根目录 0 字节文件与未跟踪压缩包 | 已登记 | 未删除，见第 1 节；已写入 Handoff 请协调者/用户确认 |
| `contract.test.ts` 导出守护缺口 | 已写请求 | 未改契约测试；已在 Handoff 第 3 节列出缺口导出，请协调者补齐 |
| 报告 + 证据目录 + Handoff | 完成 | 本报告、证据目录、[R2-UI-HANDOFF.md](../requests/personal-agent-234/R2-UI-HANDOFF.md) |

## 4. 截图与浏览器走查证据

所有截图在 `docs/reports/personal-agent-234-DeepSeek-rework-r2/`：

- 旧版基线（从 `acceptance-r2` 复制，未改源文件）：`old-UI-Q07-125pct-long-word.png`
- 新版窄屏/桌面：`new-UI-Q07-125pct-long-word.png`、`new-UI-Q07-125pct-top.png`、`new-UI-Q07-1280x800.png`、`new-UI-Q07-1440x900.png`；数据 `logo-overlap-report.json`
- F6 Coach B09：`B09-f6-chat-pending.png`（待判卡与摘要）、`B09-f6-chat-retried.png`（重试后仅计一次）；完整 B01–B10 结果 `results-walk-coach.json`（45/45 检查通过）与 `logs/coach-walk.log`
- F4 取消卡：`F4CANCEL-before-refresh.png`、`F4CANCEL-after-refresh.png`；结果 `results-f4-cancel.json`（3/3 通过）、`f4-cancel-summary.json`、`logs/f4-cancel-walk.log`
- 为排除并行窗口编辑导致的 Vite 热重载干扰，浏览器走查使用位于 `%TEMP%\lo-deepseek-r2-snap` 的隔离源码快照（不复制 `.env*`）；仅在该临时快照的 `vite.config.ts` 放宽 `server.fs.allow` 以放行 junction 字体文件，使截图使用真实内置字体；仓库内 `vite.config.ts` 未改。走查日志已确认不再有 “outside of Vite serving allow list” 警告，最终结果均由无字体警告的复跑产生。
- 第一次临时快照曾出现 Vite 错误覆盖层（缺 `server/` 目录），已补全快照并在脚本中增加“页面无 Vite 错误覆盖层”断言后重跑全通过；旧错误日志/截图已从本证据目录清理。
- 走查期间页面未捕获异常均为 0。

## 5. 命令精确结果

### 5.1 必跑三命令

| 命令 | 结果 | 日志 |
|---|---|---|
| `npm run check` | `1797853604115 COMPLETED 1520 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`（exit 0） | `logs/check.log` |
| `npm test` | `Test Files 179 passed (179)`、`Tests 1417 passed (1417)`，Duration `52.74s`（exit 0） | `logs/test.log` |
| `npm run build -- --outDir %TEMP%\lo-deepseek-r2-build\dist-prod --emptyOutDir`（注入 dummy `VITE_LO_BETA_DEEPSEEK_API_KEY`，未设置 `VITE_LO_BETA`） | `✓ built in 9.17s`（exit 0）；仅有既有 chunk > 400 kB 提示 | `logs/build-prod.log` |
| Beta 隔离构建（从无 `.env*` 的 `%TEMP%\lo-deepseek-r2-snap` 执行 `vite build --mode beta --outDir %TEMP%\lo-deepseek-r2-build\dist-beta --emptyOutDir`，dummy `VITE_LO_BETA=1` 与 dummy key） | `✓ built in 9.45s`（exit 0）；仅有 chunk > 400 kB 提示 | `logs/build-beta.log` |

### 5.2 密钥扫描与发布守卫

- `node docs/reports/personal-agent-234-DeepSeek-rework-r2/scripts/scan-build-secrets.mjs <dist-prod> <dist-beta>`：
  - `dist-prod`: `totalFiles=780 scanned=313 realKeyHits=0 allPatternHits=0`
  - `dist-beta`: `totalFiles=783 scanned=314 realKeyHits=0 allPatternHits=0`
  - exit 0（日志 `logs/build-secret-scan.log`、`logs/build-secret-scan.json`）
- `node scripts/release-desktop.mjs --scan-only --scan-dir <dist-prod>`：`扫描 501 个文件，命中 0`，exit 0
- `node scripts/release-desktop.mjs --scan-only --scan-dir <dist-beta>`：`扫描 502 个文件，命中 0`，exit 0
- dummy fixture 负向验证：
  - `--scan-only`：exit=1，输出 `bundle.js:1 sk-***（已脱敏，长度 43）`，日志中无完整 dummy 值（`logs/secret-guard-dummy-fixture.log`）
  - `releaseDesktop()`：抛出“构建产物中发现疑似内联 API 密钥（已脱敏），发布已中止：…”，输出无完整 dummy 值（`logs/secret-guard-release-block.log`）

### 5.3 隔离 Chromium 走查

- Coach B01–B10：`PASS 45/45`（`results-walk-coach.json`、`logs/coach-walk.log`）
- B09 F6：`PASS 4/4`（待判卡/摘要/重试/工作台一致，无 invalid-action 横幅）
- Logo 窄屏与桌面：`DONE pass=7/7`（`logo-overlap-report.json`、`logs/logo-vite.log`、`logs/logo-chrome.log`）
- F4 取消卡刷新：`PASS F4CANCEL (3/3)`（`results-f4-cancel.json`、`logs/f4-cancel-walk.log`）

## 6. 跨窗口接口与请求（详见 R2-UI-HANDOFF.md）

- **Codex**：新 `quiz_grade` 卡 `quizId`/`materialId` 字段、pending trace `ok:true`、`retryable` 语义均已在当前工作区确认并接入；本窗口使用 `expectedQuizId`/`expectedMaterialId` + 当前 `expectedTaskId` 发起重试。
- **Antigravity**：F4 取消结果 `persisted:true` 已落地；结构 `{ kind:'study_task', id, spaceId, dueDate?, action:'cancelled', label, returnContext? }` 与 UI 一致；UI 侧已修复持久化后实时轨迹重复取消卡。
- **协调者请求**（本窗口未越权修改）：
  1. `vite.config.ts` 增加对 `VITE_LO_BETA_DEEPSEEK_API_KEY` 的构建屏蔽（纵深防御）；若需保留内测默认额度，改走非前端内联路径（launcher 本地代理/本地数据服务），需相关归属方协同。
  2. `package.json` 可增加 `"scan:secrets": "node scripts/release-desktop.mjs --scan-only"` 入口；当前未改。
  3. `src/lib/contract.test.ts` 补齐本轮公共导出守护：`retryEnglishCoachQuizGrade`、`recordEnglishCoachPlaybackRange`、`getEnglishCoachAsyncIdentity`、`getAgentHostCapabilities` 及 `study-browser` 导出。
  4. `scripts/release-desktop.test.mjs` 不在本窗口独占清单，未改；建议归属方补充 dummy fixture 正式单测（现有 4 项测试保持通过）。
  5. 根目录残留文件/压缩包请用户确认后再删除。

## 7. 未完成项与风险

- **Beta 默认额度**：本窗口按“对外分发产物不得内联真实默认密钥”默认处理，Beta 不再自动写入 DeepSeek 默认 Key；若用户仍要求内测开箱即用额度，需要产品/协调者决定并实施非前端内联方案（见 Handoff）。
- **未自行验收**：按要求仅提交代码、证据与报告，不自行判定验收通过；请验收方复核。
- **并行工作区**：工作区仍有其他窗口未提交改动；本窗口构建/走查基于取证时工作区状态，验收时若其他窗口继续修改，需以最新代码复跑三条命令与走查。
- **构建体积提示**：生产与 Beta 构建存在既有的 >400 kB chunk 警告，未在本轮为体积做额外拆包，未影响构建成功。
- **证据快照**：隔离走查使用临时源码快照（现已清理/不纳入仓库）；证据目录中所有结果均由实际隔离 Chromium 运行生成。