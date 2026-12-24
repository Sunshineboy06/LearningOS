# Ice 响应速度与能力覆盖优化（2026-12-25 第二轮）

## 背景

用户要求继续评估并提高 Ice 的响应速度与能力限制/扩展，目标是「Ice 可以操控每一个 LearningOS 功能，指哪打哪，快准狠」。在 2026-12-25 第一轮（默认工具 40→15、关键词预加载、提示词收紧）和选区直答/快捷窗修复的基础上，本轮先做了真实模型基线，再针对暴露出的瓶颈修改。

## 实测暴露的问题（改前）

用 Dev 的 DeepSeek 代理（`deepseek-flash`，隔离 fake-indexeddb，未接触用户数据）跑 8 个场景，发现：

- 「回收站里有什么」：**5 次请求 / 12 次工具调用 / 4.6 s**——模型把 `trash.list` 按 12 种 entityType 逐类查了一遍。
- 「帮我创建一个学习任务…明天截止」：**15 次请求 / 14 次调用 / 16.6 s 且最终报错**——系统提示没有当前日期，模型把 `dueDate` 写成「明天」被拒后四处探索；即使最后创建成功，turn 收尾仍被前面那次失败覆盖为错误。
- 「总结一下这篇资料」（阅读 PDF 页）：**12 次请求 / 16 次调用 / 13.7 s 且失败**——PDF 正文在 `materialPages` 而不是 `blocks`，`library.read_article` 返回 0 字，模型反复搜索/重试。
- 能力缺口：词书/背单词、回收站、全局搜索、学习统计、通知中心、知识点列表/删除、长期记忆总开关没有 Ice 能力；任务/闪卡查询必须逐个课程传 `spaceId`。
- `ice.search_capabilities` 采用「所有词都必须命中」的 AND 子串匹配，长句几乎必然查不到（如「创建学习任务并设定截止日期」）。
- 系统提示中缺失 `page.controls` / `ui.click` / `ui.fill` 的页面控件说明（通用控件能力已在 2026-12-23 实现，但提示词里丢了）。

## 本轮改动

### 1. 能力扩展（新增 18 个能力，共 161 个）

- `vocab.*`（9）：`list_books / today / add_book / remove_book / set_active_book / set_daily_new / set_goals / learn_word / set_memorized`，覆盖背单词全部操作。
- `trash.*`（2）：`list`（不传类型一次列出全部）、`restore`（恢复误删）。未暴露永久清空/彻底删除，避免不可逆误操作。
- `search.global`：跨课程/资料/页面/笔记/闪卡/单词/任务/错题/记忆/课堂/提问的全局搜索。
- `stats.summary`：学习统计概览。
- `notifications.*`（2）：`list`、`mark_read`（不传 id 即全部已读）。
- `knowledge.list_points`、`knowledge.delete_point`。
- `settings.set_memory_enabled`：长期记忆总开关。
- 同步更新 `src/lib/ice/names.ts`、`src/lib/types.ts` 的 `IceCapabilityGroup`、`src/lib/index.ts` 无需改动（相关接口均已公开导出）。

### 2. 「指哪打哪」与响应速度

- **能力检索重写**（`manifest.ts`）：去掉 AND 限制，支持中文停用词过滤、词组/整句、中文二字组模糊匹配、分组关键词词典；「创建学习任务并设定截止日期」「背单词」「回收站里有什么」「恢复误删的笔记」「搜一下…」等自然表达均能直接命中目标能力（原实现多返回空结果，迫使模型调 `ice.list_capabilities` 多跑 1~2 轮）。
- **预加载扩展**：新增词书/背单词、回收站、全局搜索、通知、统计、今天/今日、页面控件开关等关键词规则；新增**页面级预加载**（复习页、单词页、阅读页、英语页、备考页、足迹页、设置页），但不给「今天」通用首页加额外工具，保持普通问答仍为 15 个工具。
- **上下文默认值注入**（`turn.ts`）：模型调用必填 `spaceId / spaceIds / lessonId / articleId / examPlanId` 的工具时，若缺省则自动用当前页面上下文补齐；`review.create_flashcard / plan.create_task / courses.* / lessons.create / plan.* / review.*` 等改为可选 `spaceId? courseName?`，网关按 `spaceId → courseName → 当前页面 spaceId` 解析，没有当前课程时给出明确提示。
- **跨课程列表**：`plan.list_tasks`、`review.get_due`、`review.list_flashcards`、`knowledge.list_points` 不传 `spaceId` 时一次返回全部可用范围，`plan.update_task / cancel_task` 无需先查课程即可按 taskId 修改/取消。
- **日期**：系统提示注入当前本地日期（含星期），模型可把「明天/后天」换算为 `YYYY-MM-DD`；网关同时兜底识别 今天/明日/后天 等相对日期。
- **PDF 页文本**：`library.read_article` / `library.search_articles` 在 `rawMarkdown`、`blocks` 为空时回退读取 `materialPages` 文本。
- **系统提示**：补回 `page.controls` / `ui.click` / `ui.fill` 说明；增加能力分组索引、上下文默认值说明、列表为空不要逐项重试的规则。
- **收尾逻辑修复**（`turn.ts`）：最后一次成功写入之后的失败才覆盖最终结果；模型从前一次写失败中恢复后不再把成功回合标成失败。
- **回收站提示**：`trash.list` 描述与空结果 summary 明确「一次查询覆盖全部类型，不要逐类重复查询」。

## 真实模型对比（Dev DeepSeek `deepseek-flash`，隔离测试库）

| 场景 | 改前 | 改后 |
|---|---|---|
| 你好 | 1 次请求 / 11.9 s | 1 次请求 / 11.7 s（纯模型网络耗时约 11.5 s，非代码可控） |
| 建闪卡 | 2 次 / 1.8 s | 2 次 / 2.2 s |
| 词书今天学什么 | 2 次 / 2 次调用 / 3.1 s | 2 次 / 2 次调用 / 1.8 s |
| 回收站里有什么 | 5 次 / 12 次调用 / 4.6 s | **2 次 / 1 次调用 / 0.97 s** |
| 学习统计 | 2 次 / 2.6 s | 2 次 / 1.4 s |
| 全局搜索 | 3 次 / 4 次调用 / 4.4 s | 3 次 / 2 次调用 / 3.2 s（基准脚本未传 sessionId，`files.search` 返回「需要当前会话」；真实会话有 sessionId） |
| 创建任务（明天截止） | 15 次 / 14 次调用 / 16.6 s，失败 | **2 次 / 1 次调用 / 1.26 s，成功** |
| 总结当前 PDF 资料 | 12 次 / 16 次调用 / 13.7 s，失败 | **2 次 / 1 次调用 / 2.76 s，成功** |

## 自动化验证

新增 `src/lib/ice/capabilities.test.ts`（7 项）：自然语言能力检索、关键词/页面预加载、上下文 ID 自动补齐、词书/回收站/全局搜索/统计/通知/知识点/记忆开关、跨课程任务与闪卡、相对日期与失败恢复。

- `node scripts/dev.mjs test src/lib/ice/capabilities.test.ts`：7/7 通过
- `runtime.test.ts` 46/46、`tool-budget.test.ts` 8/8、`contract.test.ts` 507/507、`services.test.ts` 14/14、`organize-tools.test.ts` 5/5、`interrupt-recovery.test.ts` 6/6、`chat-v1.test.ts` 8/8、`chat.test.ts` 4/4
- `npm run check`：1758 files，**0 errors / 0 warnings**
- 未运行全量 `npm test` / `npm run build`（日常流程不打包；如需可补）。

## 未做 / 风险 / 待确认

- 启动问候的 ~11 s 来自 DeepSeek 后端本身（直接用一个「你好」请求也需 11.5 s），客户端轮次/提示词无法降低；若要更快可在模型设置里选非推理模型或为 flash 关闭思考参数（不同服务商字段不统一，未擅自加）。
- 备份/导出、主题缩放、AI 服务商配置等风险较高的功能没有新增专用能力，仍通过设置页控件（`ui.click` / `ui.fill`）操作；系统级文件选择框无法由 Ice 控制。
- 永久清空回收站、彻底删除（不可恢复）未暴露给 Ice；恢复、删除（进入回收站）已有。
- 英文 Coach 专用 12 个能力仍只在英语 Coach 皮肤（`mode: 'coach'`）加载；主 Ice 可创建/打开英语会话、操作词书与生词，但不能直接替用户做 Coach 内的播放/出题/批改（需要保留 Coach 的行为边界）。
- 日期兜底只支持今天/明日/后天等简单相对日期；复杂表达依赖模型按系统日期换算。
- 改动未提交，等待确认。
