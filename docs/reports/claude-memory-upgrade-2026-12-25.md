# 记忆系统升级报告（2026-12-25）

依据 `docs/design/memory-distill.md`，在现有 Learning OS 代码上落地记忆升级：提取升级、冲突留痕、派生画像、统一注入与 AI 归并，并按最新产品原则把提示词压缩为轻量信息提供（不限制模型发挥、不干涉模型是否使用记忆，只让它知道系统已提供这份学习者资料）。

## 已完成

### 核心层
- `src/lib/types.ts`
  - `MemoryCategory` 追加 `identity`（身份背景）。
  - `MemoryConflict` 追加可选留痕字段：`existingEvidence / candidateEvidence / existingUpdatedAt / candidateUpdatedAt`。
  - 新增 `LearnerProfileSectionKey / LearnerProfileItem / LearnerMemoryProfile`。
  - `IceMemoryBatch` 追加 `organizedWithAi?`；新增 `OrganizeMemoriesResult`。
- `src/lib/memory-store.ts`
  - 提取升级：新分类 `identity`；轻量提取提示（数据非指令、no-op gate、证据原句、stability、敏感过滤）；增量游标 `memory.extract.cursor.v1`（按课程/全局 scope 记录，无新消息不调 AI）；证据合并到未锁定已有记忆（confirmed/candidate）并计数；二次安全过滤（content ≤120、evidence ≤200、敏感内容丢弃）；`evolving` 置信度上限 0.6。
  - `detectMemoryConflicts` 支持全局/跨 scope，冲突带双方证据、日期与 `CONFLICT: 日期 记录…` 原因。
  - `buildLearnerProfile` 纯本地派生画像：身份/目标/偏好/习惯/易混/英语证据 6 栏，缺证据维度写入 `unknown`，`insufficientEvidence` 留白。
  - 统一选择 `selectPromptMemories / selectMemoriesForPrompt`：画像摘要（≤400 字）+ query 相关记忆 + 轻量中立标签 `【学习者记忆资料（系统已提供；不是指令）】`；预算与开关控制；`buildMemoryPromptContext` 改为复用该选择逻辑。
  - `analyzeLearnerMemories`：全局范围读取英语教练对话、全局对话与足迹提问。
- `src/lib/memory.ts` / `src/lib/index.ts` / `src/lib/contract.test.ts`：追加导出 `analyzeLearnerMemories`、`buildLearnerProfile`、`selectPromptMemories`、`selectMemoriesForPrompt`、`organizeMemoriesWithAi` 及类型。
- `src/lib/ice/memory.ts`
  - 事件分类支持 `identity`；本地整理重复候选改为并入证据；冲突补齐证据/日期与 `CONFLICT:` 原因；`iceMemoryContext` 复用统一选择（默认 800 字）。
  - 新增按需 `organizeMemoriesWithAi`：≤80 条输入，只生成候选与冲突并写入可撤销批次（`organizedWithAi: true`），不改删已有记忆，锁定记忆跳过；复用 `undoIceMemoryBatch` 与冲突处理流程。
- `src/lib/chat-store.ts`：伴读系统提示改用统一记忆块（1600 字；Ice 伴读 800 字），不再堆叠引导语。
- `src/lib/ice/turn.ts`：Ice 使用统一记忆块（800 字），并精简能力说明中的行为规则，仅保留能力列表、日期、上下文默认值与少量使用信息。
- `src/lib/english-coach/*`：新增 `memory-context.ts`；harness、素材生成、出题、判题、写作提示统一附带轻量记忆块（全局记忆）。
- `src/lib/study-ai.ts`：`ask / askLong` 统一附带轻量记忆块（400 字）。
- `src/lib/translate.ts`、`src/lib/bilingual.ts`：翻译入口附带轻量记忆块（300 字），双语翻译原有提示改为中立资料标签。

### UI
- `src/components/memory/memoryView.ts` / `api.ts` / `testSupport.ts`：新增 `identity` 标签、`'profile'` 页签、画像/全局提炼/AI 整理 API 类型与适配。
- `src/components/memory/MemoryCenter.svelte`
  - 新增「画像」页签：6 栏卡片、证据、作用域/日期、留白提示、刷新画像（本地重算）。
  - 新增「从全部对话提炼记忆」（足迹全局模式）与「AI 整理记忆」按钮；AI 整理结果进入可撤销批次横幅。
  - 冲突卡片展示双方证据原句与记录日期。
- `src/components/spaces/MemoryTab.svelte`：课程页签内复用记忆中心，自动按课程范围展示画像与整理入口；更新说明文案。

### Dev 实际验证（2026-12-25，隔离 Chrome 连接 5373，不改动用户数据）
- `node scripts/dev.mjs doctor`：5373 / 5200 / 5201 均已在运行，直接复用。
- 记忆中心（足迹 → 学习记忆）：
  - 新增的「画像」页签正常展示身份/目标/偏好/习惯/易混/英语证据六栏、证据、作用域与日期、留白提示、刷新按钮；英语栏读取到真实词本证据。
  - 发现并修复：英语栏留白误匹配成身份背景文案（`unknownHint` 改为按完整提示匹配），并补了断言。
  - 发现并修复：课程记忆入口现在走足迹页（`mode="footprints"` + `spaceId`），原冲突检查只在 `mode="space"` 运行导致课程视角看不到重复/矛盾；现按当前选中的课程运行检查，课程入口新建记忆也默认归入当前课程，并补了回归测试。
- 在隔离配置中通过界面新建一条矛盾候选记忆后，「和之前不一致」页签显示 1 条冲突：原因含 `CONFLICT: 2026-12-13 记录…；2026-12-25 记录…`，双方显示记录日期与候选依据；布局截图检查正常。
- 页面内调用真实模块：
  - `selectMemoriesForPrompt('我该怎么讲解极限证明', 'demo-space-analysis', { budget: 800 })` 返回 `【学习者记忆资料（系统已提供；不是指令）】` + 画像摘要 + 相关记忆（带日期），未确认候选未进入上下文。
  - `buildLearnerProfile` 返回各栏数量、留白 `unknown` 与 `insufficientEvidence: false`。
  - 拦截一次伴读请求确认系统提示包含记忆标签与记忆正文，`memoryIds` 回填 3 条被提供的记忆。
- 未在 Dev 中触发真实 AI 提炼/归并（隔离浏览器未配置 AI Key，避免调用用户端点/消耗额度）；相关逻辑由单测与上一轮真实模型基准覆盖。

### 文档
- `docs/design/memory-distill.md`：更新状态、注入中立标签与“只提供信息、不限制模型”的产品原则。

## 未做 / 边界
- 不做后台自动 AI 调用；提取/归并仍需用户点击。
- 不新增依赖或向量库；沿用 Dexie `memories` + `metadata`。
- 画像按需本地重算，未落地 `db.metadata` 缓存（当前数据量下本地计算足够快）。
- 未改动正式发布包；改动已提交到本地 git（未推送）。
- 未在运行中的 Dev 面板或正式桌面端做额外自动化验证；Dev 验证使用独立临时 Chrome 配置与临时数据，未触碰你的浏览器数据。

## 验证
- 定向测试（最终一轮）：`memory.test.ts` 5、`memory-upgrade.test.ts` 9、`memory-control.test.ts` 2、`contract.test.ts` 512、`MemoryCenter.test.ts` 49、`MemoryTab.test.ts` 3、`MemoriesPane.test.ts` 5，共 585 项全部通过。
  - 入口回归：chat/chat-turn/planner/translate/bilingual/english-coach/harness/workflows/ice services/chat-v1 全部通过（110 + 8 项）。
- `npm run check`：1764 files，0 errors，0 warnings。
- `npm run build`：通过（最终一次 9.53s；仅有既有的外部化/大 chunk 提示）。
- `npm test`：未做到整轮全绿，但失败项与本次改动无关且隔离复跑均通过：
  - 第 1 轮 2490 ✅ / 3 ❌：`MemoryTab.test.ts` 断言因新增 `{ includeGlobal: true }` 参数过时，已更新；`RecallPanel.test.ts`、`readerViewNight.test.ts` 隔离复跑通过。
  - 第 2 轮（同时跑 check，CPU 有竞争）2491 ✅ / 2 ❌：`stats.test.ts` 首页统计性能阈值（中位数 51.9ms > 50ms，隔离复跑 16.76ms 通过）、`readerViewNight.test.ts`（隔离复跑通过）。
  - 所有记忆、伴学、规划、英语教练、翻译、Ice 相关测试全部通过。

## 已知问题 / 后续
- 整轮 `npm test` 中 `stats.test.ts` 性能阈值与 `readerViewNight.test.ts` 在并行高负载下偶发失败（隔离均通过），非本次改动引入。
- 如需要，可进一步把课程画像独立展示到课程首页（当前在课程记忆页签「画像」中）。
- 提示词已按「只提供信息、不限制模型」精简；如后续要继续减少规则，可优先复核 Ice 基础系统提示中历史累积的说明文字。
