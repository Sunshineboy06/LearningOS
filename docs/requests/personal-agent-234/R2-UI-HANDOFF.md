# R2 UI 返工交接（DeepSeek · Claude Code）

- 日期：2026-12-21
- 范围：F6 UI、F7 Beta 密钥/发布守卫/窄屏 Logo、伴学提示语测试、F4 取消历史卡 UI 验证
- 独占修改文件：`src/App.svelte`、`src/components/CompanionPanel.svelte`、`src/components/CompanionPanel.test.ts`、`src/views/EnglishView.svelte`、`src/components/english/coach/CoachMessage.svelte`、`src/components/english/coach/CoachMessage.test.ts`、`src/components/english/coach/pendingGrade.ts`（新增）、`src/components/english/coach/pendingGrade.test.ts`（新增）、`src/lib/beta-env.ts`、`src/lib/ai-providers.ts`、`src/lib/beta-defaults.test.ts`、`scripts/release-desktop.mjs`、`src/components/agent/toolEvents.ts`、`src/components/agent/toolEvents.test.ts`（仅 F4 取消卡去重）

## 1. 给 Codex（Coach 内核）

- 已按 `R2-COACH-HANDOFF.md` 接入并兼容旧记录：
  - `quiz_grade` 卡使用可选 `quizId`/`materialId`；两者齐全且与当前 `quiz.id`、`quiz.materialId`、当前 `detail.material.id` 一致时，才按 `questionId` 绑定当前活动题组并显示实时状态。
  - 旧卡缺字段、字段不匹配（含新题组复用 `q-1`）、当前题已不存在或已不在 `pending_grade`、或 `retryable === false` 时，只展示历史快照并显示“已过期不可重试/不支持重试”，不显示可点击的「重新判题」。
  - 卡片重试回调签名扩展为 `onRetryGrade(questionId, { quizId, materialId })`；`EnglishView.retryQuizGrade` 将原卡的 `expectedQuizId`、`expectedMaterialId` 与当前 `expectedTaskId` 一并传给 `retryEnglishCoachQuizGrade`，并在当前题组/材料已切换时直接抛出“已过期不可重试”，不改写新题。
- 待判 UI 防御：`EnglishView.svelte` 新增 `pendingGrade.ts` 判断；即使旧内核仍对 `pending_grade` 返回 `degradedReason='invalid-action'`，只要本轮返回卡片/轨迹表明是待判，就不显示“模型返回了无效操作，本次未执行任何改动。”。Codex 新内核已落地（`tools.ts` 的 pending trace `ok: true`、`harness.ts` 的 `hasPendingGrade`、`types.ts` 可选字段），UI 与新内核同时生效。
- 期望保持不变：新 `quiz_grade` 卡继续写 `quizId` 与 `materialId`（`graded.quiz.id` / `graded.quiz.materialId`），待判 `status: 'pending_grade'`、`countedInScore: false`、`retryable` 语义与 `R2-COACH-HANDOFF.md` 一致；真正拒绝的 trace 保持 `ok: false`。

## 2. 给 Antigravity（Agent / F4）

- **F4 取消历史卡**：UI 侧无需新字段。`CompanionPanel` 直接渲染持久化在 `ChatMessage.studyResults` 里的 `study_task`（`action: 'cancelled'`），`StudyResultCards.svelte` 已有“已移入可恢复回收站”并隐藏「查看计划」按钮。
- 已新增组件测试 `CompanionPanel.test.ts › renders a persisted cancelled study task card after reopening the session`：以历史 `studyResults` 重新挂载会话时仍显示取消卡。
- **更新（2026-12-21 19:49，已落地并验证）**：
  - 已在当前工作区确认 `src/lib/agent/tools.ts` 的取消结果返回 `persisted: true`；Fast-browser 隔离走查 `walk-f4` 结果 **3/3 PASS**：取消后消息的 `studyResults` 持久化了 `{kind:'study_task', action:'cancelled', id, spaceId, dueDate, label, returnContext?}`；刷新并重新打开同一课堂会话后仍显示一张“已取消 · 复习极限证明 / 已移入可恢复回收站”卡且无「查看计划」按钮（`results-f4-cancel.json`、`F4CANCEL-before-refresh.png`、`F4CANCEL-after-refresh.png`）。
  - 发现并修复了 UI 侧因取消结果改为持久化而产生的**实时阶段重复取消卡**：`src/components/agent/toolEvents.ts›leftoverTurnEvents` 原先在 `persisted:false` 时代特判保留 cancelled `study_task`，现在结果已持久化到 `message.studyResults`，该特判会让同一取消卡在流式结束后的实时轨迹再渲染一次（刷新前两张、刷新后一张）。已移除该特判，`toolEvents.test.ts` 同步改为断言实时轨迹不再保留 cancelled 结果；刷新前后均只显示一张取消卡。
  - 请确认取消结果 `StudyResult` 结构与 UI 期望一致：`{ kind: 'study_task', id, spaceId, dueDate?, action: 'cancelled', label, returnContext? }`（当前实现符合）。

## 3. 给协调者（vite / package / contract / 工作区）

1. **Beta 密钥**：已按“对外分发产物不得内联真实默认密钥”处理：
   - `src/lib/beta-env.ts` 的 `betaDefaultDeepSeekKey()` 恒返回 `''`，不再引用 `import.meta.env.VITE_LO_BETA_DEEPSEEK_API_KEY`；`src/lib/ai-providers.ts` 的 `ensureBetaDefaultProvider()` 不再写入任何默认 provider（Beta 用户在设置中自填自己的 Key）；正式版与 Beta 版构建均不再内联密钥。
   - 建议在 `vite.config.ts` 的 `define`/环境处理中显式屏蔽该变量（例如构建时把 `import.meta.env.VITE_LO_BETA_DEEPSEEK_API_KEY` 定义为 `""`）作为纵深防御，避免后续有人重新引用时再次泄漏。我未改 `vite.config.ts`。
   - 验证（2026-12-21 19:52）：隔离 outDir 构建生产与 Beta 产物（仅注入 dummy `VITE_LO_BETA_DEEPSEEK_API_KEY`，Beta 从无 `.env*` 的源码快照构建，不读取 `.env.beta.local`）：`scan-build-secrets.mjs` 对 `dist-prod`（780 文件/313 文本，realKeyHits=0，allPatternHits=0）与 `dist-beta`（783 文件/314 文本，realKeyHits=0，allPatternHits=0）通过；`release-desktop.mjs --scan-only --scan-dir` 对两目录分别输出“扫描 501/502 个文件，命中 0”，exit=0。dummy fixture 命中时 `--scan-only` exit=1 且只输出 `sk-***（已脱敏，长度 43）`，`releaseDesktop()` 直接抛错中止发布。日志见 `docs/reports/personal-agent-234-DeepSeek-rework-r2/logs/build-secret-scan.log`、`secret-guard-*.log`。
   - 仍建议协调者在 `vite.config.ts` 做环境变量屏蔽纵深防御、并按需决定是否保留内测默认额度（必须改非前端路径）。
   - `scripts/release-desktop.mjs` 已新增发布前扫描：默认扫描 `dist-beta`、`dist-prod`、`dist`，发现 30+ 字符 `sk-` 形密钥即硬失败，输出仅含 `sk-***（已脱敏，长度 N）`、文件与行号；同时支持 `--scan-only --scan-dir <dir>`。可考虑在 `package.json` 增加 `"scan:secrets": "node scripts/release-desktop.mjs --scan-only"` 脚本（我未改 `package.json`）。
2. **`contract.test.ts` 导出守护缺口**（未改 `contract.test.ts`）：本轮新增公共导出 `retryEnglishCoachQuizGrade`、`recordEnglishCoachPlaybackRange`、`getEnglishCoachAsyncIdentity`、`getAgentHostCapabilities`，以及 `export * from './study-browser'`（`studyBrowser`、`StudyBrowserError` 等）尚未纳入 `FUNCTIONS`/显式断言。请协调者在 `src/lib/contract.test.ts` 补齐守护清单（或确认 `export *` 的守护方式）。
3. **根目录残留（仅登记，未删除）**：未跟踪 0 字节文件 `(x.innerText`、`0){`，以及未跟踪压缩包 `LearningOS-English-Coach.zip`（1,768,172 字节）；还观察到被忽略的 `dist/`（其他窗口构建产物）。请用户确认后再清理。
4. **`scripts/release-desktop.test.mjs`**：不在本窗口独占文件清单内，我未修改；现有 4 项测试在新增扫描后仍通过（根目录 `dist/` 扫描命中 0）。如需为密钥扫描补正式单测，请协调者或归属方在测试文件中添加 dummy 用例。
5. **`src/components/agent/**`**：仅修改了 `toolEvents.ts` 与 `toolEvents.test.ts`（移除 cancelled `study_task` 实时轨迹特判，避免 F4 取消卡重复渲染）；未改 `StudyResultCards.svelte`、`StudyToolTrail.svelte` 等其他 agent 组件。