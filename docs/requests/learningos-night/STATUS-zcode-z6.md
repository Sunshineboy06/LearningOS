# STATUS zcode-z6（记忆与行为数据管理 UI）

- 状态：**完成**（定向测试全部通过；全树 `npm run check` 被其他工作流文件阻塞，Z6 文件本身 0 error / 0 warning）
- 日期：2026-12-22
- 独占范围：`src/components/footprints/MemoriesPane.svelte`、`src/components/spaces/MemoryTab.svelte`、新建 `src/components/memory/**`、对应测试、`STATUS-zcode-z6.md`、`NEEDS-z6.md`。

## 改动文件

新建：
- `src/components/memory/memoryView.ts`：类型（`MemoryCenterApi`、`DownloadText` 等）、分类/来源/事件标签、筛选与导出纯函数、`downloadText`、整理结果文案。
- `src/components/memory/api.ts`：真实适配层，从 `../../lib` 导入 `getIceMemoryState`、`consolidateIceMemory`、`confirmIceMemory`、`resolveIceMemoryConflict`、`undoIceMemoryBatch`、`clearIceMemoryData`、`exportIceMemoryData`、`createMemory`、`updateMemory`、`confirmMemory`、`rejectMemory`、`toggleMemoryLock`、`deleteMemory`、`analyzeSpaceMemories`、`detectMemoryConflicts`、`isMemoryEnabled`、`setMemoryEnabled`、`onMemoryChanged`、`listSpaces`、`aiConfigured`。
- `src/components/memory/MemoryCenter.svelte`：记忆中心主组件（已确认/候选/已归档/冲突/行为与摘要）。
- `src/components/memory/MemoryDataPanel.svelte`：行为与对话摘要数据管理（筛选/导出/清除范围/自动记忆开关/整理批次撤销）。
- `src/components/memory/MemoryToggle.svelte`：可访问开关（role="switch"）。
- `src/components/memory/testSupport.ts`：测试夹具/交互辅助（仅测试使用）。
- `src/components/memory/MemoryCenter.test.ts`：20 个测试。
- `src/components/footprints/MemoriesPane.test.ts`：3 个集成测试（`vi.mock('../../lib')` 验证契约接线）。
- `src/components/spaces/MemoryTab.test.ts`：2 个集成测试（课程作用域、提炼候选、手动添加）。

修改：
- `src/components/footprints/MemoriesPane.svelte`：改为薄包装，保留原 props（`focusId?`、`spaceId?`）与调用方式；通过 `memoryCenterApi` 接入 `MemoryCenter`。
- `src/components/spaces/MemoryTab.svelte`：保留原 props（`spaceId`、`onChanged?`）、顶部“从本课程对话提炼候选记忆”流程、AI 状态与提示；下方接入 `mode="space"` 的 `MemoryCenter`（自动带出 `detectMemoryConflicts` 的重复/矛盾检测）。
- 新增 `docs/requests/learningos-night/NEEDS-z6.md`。

未修改：`src/lib/**`、`src/App.svelte`、`src/views/**`、其他 `src/components`、`package.json`/lock、构建配置、`public/**`、`src-tauri/**`、`website/**`、`docs/reports/**`。未执行任何 git 状态变更、未安装依赖、未访问外网。

## 实现内容

- **分类展示**：已确认 / 候选 / 已归档（原驳回/停用）/ 冲突 / 行为与摘要；tab 计数、课程作用域、分类、搜索筛选（课程作用域在 `mode="space"` 固定为当前课程）。
- **证据与元信息**：分类、课程/全局、来源类型、置信度 %、最近使用时间/更新时间、依据 `evidence`、来源记录 `sourceId`；整理候选可展开查看来源摘要与原始事件（纯文本节点，无 `{@html}`）。
- **记忆操作**：编辑（内容/分类/作用域）、锁定/解锁、归档/重新启用、确认、删除/忘记（二次确认，移入回收站提示）；锁定记忆禁用归档/忘记并给出 title 说明。
- **记忆整理**：`consolidateIceMemory()`，真实状态“整理中…”与禁用、结果条数（生成候选数/冲突数/摘要数）、查看候选/查看冲突、撤销此次整理（`undoIceMemoryBatch`），空结果如实提示且不显示撤销；记忆功能关闭时按钮禁用并说明原因。
- **候选**：整理候选（无冲突可确认；有冲突显示“去处理冲突”并引导到冲突页；可撤销所属批次）；长期记忆候选支持编辑/确认/锁定/归档/忘记。
- **冲突**：整理冲突支持保留原记忆、用候选替换、合并（可编辑合并文本）、两条均保留，调用 `resolveIceMemoryConflict`；原记忆锁定时禁用替换/合并；core 抛错原样展示（`role="alert"`）。课程页兼容 `detectMemoryConflicts` 的重复/矛盾检测（保留 A/B/两条均保留）。
- **行为与对话摘要**：按类型（学习行为/对话事件）、日期（本地 `YYYY-MM-DD`）、课程、关键词筛选事件与摘要；导出全部（`exportIceMemoryData()`，JSON 下载）与导出当前筛选（客户端按筛选结果生成 JSON）；清除范围三选（journal 全部 / 当前课程未锁定长期记忆 / 两者全部），二次确认并说明数量与跳过锁定数；整理批次列表与逐批撤销；自动记忆与整理开关（与总开关联动，关闭后停止记录/整理，已有数据仍可查看、导出、删除）。
- **降级/空态**：`api` 未注入/为 null 显示“记忆中心暂不可用”；加载失败显示错误与重试；各分类、事件、摘要、批次、筛选均有清晰空态。
- **可访问性与视觉**：沿用纸面/玻璃 tokens（`--paper`、`--paper-2`、`--rule`、`--ink*`、`--primary-wash`、`--danger-wash`、`--brass-wash`、`--color-cyan` 等，适配深浅主题）；`role=tablist/tab/tabpanel`、`role=switch`、`role=status`、`role=alert`、`role=alertdialog`、`aria-selected`、`aria-checked`、`aria-expanded`、`aria-busy`；`:focus-visible` 显式焦点环；`prefers-reduced-motion` 关闭过渡；窄屏断点（720/480）换行不溢出。

## 接线说明

- `MemoriesPane.svelte` 调用方（`src/views/FootprintsView.svelte`）无需改动：仍传 `{spaceId}`、`focusId`，保持原 props 名称与类型。
- `MemoryTab.svelte` 调用方无需改动：仍传 `spaceId`、`onChanged`。
- `MemoryCenter.svelte` 是新组件，`api` 为可注入接口（`api?: MemoryCenterApi | null`，缺省 `null` 时展示不可用空态，方便无 core 环境或测试）。其他 props 均为可选：`mode='footprints'`、`spaceId`、`focusId`、`heading='记忆中心'`（`MemoryTab` 传 `null` 避免重复标题）、`refreshKey=0`、`onChanged`、`download=downloadText`、`unavailableMessage`。
- 如未来 core 签名调整，只需修改 `src/components/memory/api.ts` 一处映射；组件与测试无需变更。

## 测试与验证（准确命令与结果）

1. `npx vitest run src/components/memory/MemoryCenter.test.ts src/components/footprints/MemoriesPane.test.ts src/components/spaces/MemoryTab.test.ts --maxWorkers=2 --minWorkers=1`
   - 退出码 0；**3 个测试文件，25/25 通过**（`MemoryCenter.test.ts` 20、`MemoriesPane.test.ts` 3、`MemoryTab.test.ts` 2）。
   - 覆盖：分类切换、证据/置信度/最近使用、课程/分类/搜索筛选、各页空态、不可用、加载失败与重试、总开关与“关闭自动整理”、手动添加、编辑/锁定/归档/重新启用/忘记确认、记忆整理中/结果/空结果/撤销批次、候选确认与冲突跳转、冲突四种处理（含合并编辑与空合并禁用）、锁定冲突禁用、core 错误展示、检测重复冲突、类型/日期/课程/搜索筛选、导出全部/筛选 JSON、清除 journal/长期记忆/全部范围、批次撤销失败提示、包装组件契约接线。
2. `npx vitest run src/lib/memory.test.ts src/lib/memory-control.test.ts --maxWorkers=2 --minWorkers=1`
   - 退出码 0；**2 个测试文件，7/7 通过**（既有核心记忆测试，未改动，用于非回归确认）。
3. `npm run check`
   - 最后一次运行（2026-12-22，全树并行修改中）退出码 1：`svelte-check found 0 errors and 4 warnings in 1 file`，全部在 `src/components/ice/host/HostHarness.svelte:40,42`（`state_referenced_locally` warning ×4，属 Z2 文件）；**Z6 文件 0 error / 0 warning**。
   - 此前一次运行全树为 2 errors / 2 warnings（`src/views/ReaderView.svelte` 的 `stepReadingPage` ×2、`src/components/reader/PdfCanvasReader.svelte`、`src/views/ExamPrepView.svelte`），后已被对应工作流修改；Z6 未触碰这些文件。
   - 按夜间规则未修他人文件；已写入 `NEEDS-z6.md` 第 6 节。
4. 基线 `npx vitest run src/components/footprints/InsightsPane.test.ts --maxWorkers=2 --minWorkers=1`：1/1 通过（未受本工作流影响）。

## 已知问题/限制

- 整理候选（`IceMemoryState.candidates`）确认前不支持编辑/锁定/单条删除、行为/对话摘要不支持按范围子集清除、整理/冲突/清除后 core 不广播 `onMemoryChanged`：均是当前 core 接口能力边界，UI 已做诚实降级并写入 `NEEDS-z6.md`，未伪造数据或成功状态。
- “自动记忆与整理”与顶部总开关当前是同一 core 状态（`isMemoryEnabled`），文案已说明联动；若需拆分为独立开关需 core 支持（见 `NEEDS-z6.md` 第 5 节）。
- 全树 `npm run check` 最后一次运行因 Z2 的 `HostHarness.svelte` 警告导致 `--fail-on-warnings` 非 0 退出；Z6 相关文件无诊断。
- 未运行全量 `npm test` / `npm run build`（夜间规则为各工作流定向验证；且全树当前被他人文件阻塞）；未做真实浏览器走查。
