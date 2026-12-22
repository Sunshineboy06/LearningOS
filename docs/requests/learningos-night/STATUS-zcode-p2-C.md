# ZCode P2 工作流 C 状态（Z6 记忆数据安全 P2）

- 状态：完成（可写范围内 6 项优先修复均已实现并补测试；定向测试全部通过）
- 日期：2026-12-22
- 范围：仅 `src/components/memory/**`、`src/components/footprints/MemoriesPane.svelte`、`src/components/spaces/MemoryTab.svelte` 及相关测试、`docs/requests/learningos-night/STATUS-zcode-p2-C.md`、`docs/requests/learningos-night/NEEDS-p2-C.md`。
- 未修改：`src/lib/**`（仅只读确认公开签名）、`src/App.svelte`、`src/views/**`、其他 `src/components/**`、`package.json`/lock、构建配置、`.env`/真实密钥、R2–R5 证据；未执行任何 git 命令、未安装依赖、未访问外网。

## 改动文件

修改：

- `src/components/memory/memoryView.ts`
  - 新增 `MemoryClearFilter`（`spaceId? / kind? / from? / to?`，与 core `clearIceMemoryData(filter)` 对齐）。
  - `MemoryCenterApi`：`clearJournal(filter?)`；`rejectCandidate(candidateId): Promise<boolean>`；并按 core 真实签名收紧返回类型（`deleteMemory: Promise<boolean>`、`updateMemory/confirmMemory/rejectMemory/toggleLock: Promise<LongTermMemory | undefined>`、`resolveConflict: Promise<boolean>`、`createMemory/confirmCandidate: Promise<LongTermMemory>`）。
  - 新增敏感内容检测（与 core `src/lib/ice/memory.ts` 的 `sensitive` 正则一致）：`isSensitiveMemoryText`、`findSensitiveMemoryField`（content/evidence/sourceId/spaceId/tags 字段定位）、`sensitiveMemoryMessage`。
  - 新增清除范围纯函数：`localDayRange`、`buildJournalClearFilter`、`journalClearTargets`（与 core 的 event 过滤 → 派生 summary/candidate/conflict/batch 规则一致；无 filter 为全 journal）。
  - 新增冲突清理/失效判定：`cleanupConflictsForDeletedMemories`、`conflictStaleReason`。
- `src/components/memory/api.ts`
  - `clearJournal: (filter) => filter ? clearIceMemoryData(filter) : clearIceMemoryData()`（无 filter 传 0 参，保证 core 走整库删除分支；不会把 `{}` 当成范围过滤）。
  - 暴露 `rejectCandidate: (candidateId) => rejectIceMemoryCandidate(candidateId)`。
- `src/components/memory/MemoryDataPanel.svelte`
  - 清除范围改造（见下）；清除结果检查 `deleteMemory === true`、`clearJournal` 抛错即失败；失败仍刷新真实状态并如实提示；批量删除成功后清理关联 Ice 冲突。
  - 清除确认框无障碍（`role="alertdialog"`、`aria-modal`、`aria-labelledby/describedby`、自动聚焦确认按钮、Esc/取消回焦触发按钮、`$effect` 清理监听）。
- `src/components/memory/MemoryCenter.svelte`
  - `runAction` 检查返回值（`false/undefined/null` 视为失败），失败刷新真实状态且不显示成功提示；单条忘记/冲突处理/候选确认/冲突检测处理均检查回执。
  - 删除成功后调用 `cleanupConflictsForDeletedMemories`（读取最新 state → `rejectCandidate` → 刷新），失败诚实提示；冲突页将失效冲突单列并移除保留/替换/合并操作，候选存在时提供单条“忽略候选并移除该冲突”入口。
  - 新增表单/编辑/合并敏感内容前置校验（命中拒绝保存、保留表单、清空成功提示）。
  - 无障碍：忘记确认改为带语义的 `alertdialog` 并管理焦点/Esc/回焦；进入编辑聚焦 textarea、取消/保存还焦点编辑按钮；合并编辑聚焦与 Esc/取消；tablist roving `tabindex` + `ArrowLeft/ArrowRight/Home/End` 切换并移动焦点。
- `src/components/memory/testSupport.ts`
  - 测试 fake API 默认返回值改为符合 core 成功语义（create/update/confirm/reject/toggle/confirmCandidate 返回记忆对象；新增 `rejectCandidate`；`clearJournal` 返回 `undefined` 表示成功）。
- `src/components/memory/MemoryCenter.test.ts`（20 → 40 条）
- `src/components/footprints/MemoriesPane.test.ts`（3 → 5 条；补 `rejectIceMemoryCandidate` mock 与成功返回）
- `src/components/spaces/MemoryTab.test.ts`（2 → 3 条；补 `rejectIceMemoryCandidate` mock 与成功返回）
- 新建 `docs/requests/learningos-night/STATUS-zcode-p2-C.md`、`docs/requests/learningos-night/NEEDS-p2-C.md`。

未修改（保持原样）：`src/components/footprints/MemoriesPane.svelte`、`src/components/spaces/MemoryTab.svelte`（旧 props/调用方式完全保留）、`src/components/memory/MemoryToggle.svelte`。

## 按优先级修复内容

### 1. space 模式清除不再误伤全部课程；footprints 全量清除文案明确

- `mode="space"`：
  - journal 清除始终带 `spaceId`（`fixedSpaceId`），不会无参调用 `clearIceMemoryData`；当前类型/日期筛选生效时组合 `kind/from/to`（`from/to` 由本地 `YYYY-MM-DD` 取当日 00:00:00.000–23:59:59.999）。
  - 确认文案显示“行为与摘要作用范围：本课程「课程名」”及按同一过滤规则推导的 events/summaries/candidates/conflicts/batches 数量；长期记忆只列出并清除本课程未锁定条目，显示跳过锁定数量。
  - 若 `mode="space"` 但缺少 `fixedSpaceId`，禁用清除（不会退回全量）。
- `mode="footprints"`：
  - `dataScope='all'` 且类型/日期均为默认时，`clearJournal()` 不传 filter → core 删除全部 journal（含未归属课程条目）；选项/确认句明确写“全部课程（含无课程范围条目）”，不再出现“当前课程”。
  - `dataScope` 为具体课程时按该课程 `spaceId` 清除并显示课程名；`dataScope='global'` 时 core 过滤无法表达“仅未归属课程”（`spaceId: undefined` 表示全部），因此禁用 journal 清除并提示把课程筛选改为“全部课程”或具体课程；长期记忆的“全局”清除不受影响。
- 测试：space 纯 `{ spaceId }`、space `{ spaceId, kind, from, to }`、footprints 无参全量（UI 与真实适配层各断言精确参数 `[]`）、footprints 具体课程 `{ spaceId, kind, from, to }`、space 长期记忆只删本课程未锁定项。

### 2. 失败回执不伪报成功

- 依据只读确认的 core 签名：
  - `deleteMemory → Promise<boolean>`（false/抛错失败）；
  - `updateMemory / confirmMemory / rejectMemory / toggleMemoryLock → Promise<LongTermMemory | undefined>`（undefined 失败，对象成功，抛错失败）；
  - `confirmIceMemory → Promise<LongTermMemory>`（抛错失败；返回对象成功）；
  - `resolveIceMemoryConflict / undoIceMemoryBatch → Promise<boolean>`（true 成功）；
  - `clearIceMemoryData → Promise<void>`（**成功 resolve undefined，只有抛错才算失败**，未误判）。

- `MemoryDataPanel.confirmClear`：`clearJournal` 抛错记失败且不写成功提示；`deleteMemory` 只有 `=== true` 才计入已清除，false/undefined/抛错计入失败；失败后仍 `onRefresh()` 展示真实状态；成功/失败文案分开，部分失败同时如实报告。
- `MemoryDataPanel.undoBatch` 抛错也刷新状态。
- `MemoryCenter.runAction`：检查结果，`false/undefined/null` 视为失败 → 刷新真实状态、给出失败提示、不显示成功 notice、不调用 `onChanged`；`try/catch` 失败同样刷新。
- `resolveIceConflict` 要求返回 `=== true`；`resolveDetectedConflict` 检查 confirm/reject 结果；`forgetMemory` 要求 `deleteMemory === true`；`cleanupStaleConflict` 要求 `rejectCandidate === true`；`createMemory/submitCreate` 返回空也视为失败。
- 测试覆盖：`clearJournal` 抛错 + `deleteMemory` 返回 false 后刷新与文案（不出现“已清除”）；单条 update/toggle/reject/confirm/delete 返回 undefined/false 后刷新、保留编辑表单、无成功提示；冲突 resolve false 与候选 confirm undefined 不显示成功。

### 3. 删除长期记忆后清理关联 Ice 冲突

- `api.ts` 暴露 `rejectCandidate` → core 公开导出 `rejectIceMemoryCandidate`。
- `cleanupConflictsForDeletedMemories(api, deletedMemoryIds)`：删除成功后重新 `getState()`（真实适配层即 `getIceMemoryState()`），对 `conflicts` 中 `existingMemoryId` 属于被删记忆的候选去重后调用 `rejectCandidate(candidateId)`；单条忘记与批量清除长期记忆都接入。
- 成功且清理了冲突时在提示中说明“已清理 N 条关联的整理候选与冲突”；返回 false 或抛错时刷新真实状态并给出错误提示（“已移入回收站，但有 N 条关联的整理冲突未能清理…”/“已清除 N 条长期记忆，但…”），不伪报清理成功。
- UI 侧 `conflictStaleReason`：原记忆不存在 / 原记忆内容已变化 / 候选不存在均判为失效；失效冲突进入“已失效冲突”分区，不再显示保留/替换/合并按钮，候选仍存在时提供“忽略候选并移除该冲突”单条清理入口（候选不存在时明确说明无法通过界面清理，不显示可操作按钮）。
- 测试：单条忘记与批量清除均断言调用 `rejectCandidate`（适配层断言调用 `rejectIceMemoryCandidate('cand1')`）并刷新、冲突页消失；reject 返回 false/抛错时显示诚实错误、冲突标记“已失效”、无保留/替换/合并按钮，点击清理入口后消失；清理失败不出现“已清理”成功文案。

### 4. 手动新增/编辑敏感内容 UI 侧拒绝

- `memoryView.ts` 采用与 core `sensitive` 完全相同的正则：
  - `findSensitiveMemoryField` 依次检查 `content / evidence / sourceId / spaceId / tags`，返回中文字段名。
- `MemoryCenter`：
  - 新增：校验 content、evidence、tags、计算后的 spaceId；命中即显示 `role="alert"` 中文提示，不调用 `createMemory`，不清空/关闭表单，不显示“已添加”。
  - 编辑：校验 content 与适用范围；锁定记忆同样校验；命中保留编辑文本和表单、不调用 `updateMemory`、不显示“已保存修改”。
  - 合并冲突：`merge` 提交前校验合并文本；命中不调用 `resolveConflict`，保留合并编辑框。
- 测试：URL/邮箱/11 位以上数字/`sk-`/密码/证件卡号等命中；evidence/tags 字段命中；新增敏感拒绝后修改为安全内容可正常保存；普通/锁定记忆敏感编辑被拒；合并敏感文本被拒；安全内容正常保存。

### 5. 无障碍

- 清除确认（`MemoryDataPanel`）：`role="alertdialog"` + `aria-modal="true"` + `aria-labelledby` + `aria-describedby`（标题与范围/数量描述），打开后聚焦“确认清除”，Esc 关闭并回焦“清除…”按钮，取消/确认完成后回焦（无目标时回退到清除范围下拉），`$effect` 在关闭/卸载时移除 `keydown` 监听。
- 忘记确认（`MemoryCenter`）：内联 `role="alertdialog"` + `aria-modal` + `aria-labelledby/describedby`（隐藏文本提供无障碍名称与描述），打开后聚焦“确认忘记”，Esc 或取消关闭并回焦该卡片“忘记”按钮；删除失败回焦触发按钮（如仍在），删除成功回焦当前页签；监听在关闭/卸载时清理。
- 编辑：进入编辑聚焦 `textarea[aria-label="记忆内容"]`；取消/保存成功回焦“编辑”按钮；失败（含敏感拦截）保留表单。合并编辑进入聚焦合并 textarea，取消/Esc 回焦“合并…”按钮。
- Tablist：roving `tabindex`（选中 0，其余 -1），支持 `ArrowLeft`/`ArrowRight`（循环）、`Home`/`End`，切换后焦点跟随目标 tab。
- 测试覆盖：清除/忘记对话框语义、自动焦点、Esc/取消回焦、无副作用调用；编辑进入/取消/保存焦点；tablist 方向键/Home/End/roving。

### 6. `rejectIceMemoryCandidate` 与旧接口兼容

- 已消费 `rejectIceMemoryCandidate`（适配层 + 删除后冲突清理 + 失效冲突单条清理）。
- 保留 `MemoryCenter`、`MemoriesPane`、`MemoryTab` 旧 props 与开关行为；既有 25 条测试全部保留并通过。

## 文档同步说明

- 旧 `NEEDS-z6.md` / `STATUS-zcode-z6.md` 中“行为与对话摘要仅支持全部清除”“未消费 rejectIceMemoryCandidate”“整理候选只能整批撤销”等描述已过时：本工作流通过 `clearIceMemoryData(filter)` 实现课程 + 类型/日期范围清除，并通过 `rejectIceMemoryCandidate` 清理失效冲突/候选。边界限制本工作流不直接修改旧文件，以本 STATUS 与 `NEEDS-p2-C.md` 为准。
- `NEEDS-z6.md` 中的“整理/冲突/清除后不广播 `onMemoryChanged`”仍成立（本次未改 core），保留在 `NEEDS-p2-C.md`。

## 测试命令与结果（准确）

1. 定向测试：

```
npx vitest run src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts --maxWorkers=2 --minWorkers=1
```

结果：**3 个测试文件通过，48/48 通过**（`MemoryCenter.test.ts` 40、`MemoriesPane.test.ts` 5、`MemoryTab.test.ts` 3；耗时约 7.8s，退出码 0）。

2. 核心记忆非回归（只读运行，未改 core）：

```
npx vitest run src/lib/memory.test.ts src/lib/memory-control.test.ts --maxWorkers=2 --minWorkers=1
```

结果：**2 个测试文件通过，7/7 通过**（`memory.test.ts` 5、`memory-control.test.ts` 2；耗时约 1.1s，退出码 0）。

未运行：`npm test`、`npm run build`、`npm run check`（按任务要求留待主会话合并后运行）、全量浏览器走查。

## 未完成 / 已知限制

- 按任务要求未运行全树 `npm run check`/`npm run build`/全量浏览器走查；未做真实浏览器手工走查（focus/Esc/alertdialog 行为以 happy-dom 组件测试验证）。
- core 现有能力边界（详见 `NEEDS-p2-C.md`）：
  - `deleteMemory` 本身不清理 Ice 冲突，由 UI 在删除成功后调用 `rejectIceMemoryCandidate` 补偿；若清理失败，残留冲突在 UI 标记为失效。
  - `clearIceMemoryData(filter)` 无法只清除“无课程范围”（全局）events（`spaceId: undefined` 表示不限制）；footprints 的“只看全局”行为记录清除因此被禁用并提示。
  - 若失效冲突的 candidate 已不存在，`rejectIceMemoryCandidate` 返回 false 且不会移除该 conflict，界面无可用清理动作（已明确说明）。
  - `buildMemoryPromptContext` 仍不统一过滤敏感记忆；UI 已阻止手动新增/编辑敏感内容，但历史/导入数据的风险需 core 统一处理。
- 未处理 QA Z6 的 P3 项：`MemoryToggle.svelte` 颜色过渡、`downloadText` 异常被吞仍提示成功、长课程名 chip `nowrap` 溢出风险、卸载后异步回调/切换课程瞬时状态、`dismissedDetected` 仅内存、默认 `confirmed` 页签等（不在本次 P2 优先级清单内）。
- `MemoryDataPanel` 的空间模式过滤与 `MemoryCenter` 的课程作用域共用 `fixedSpaceId`；若未来 `MemoryCenter` 在 `space` 模式支持切换课程，需要同步调整清除范围（当前 `MemoryTab` 固定传单个 `spaceId`）。
