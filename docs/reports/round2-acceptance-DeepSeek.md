# 第二轮底层独立验收 · DeepSeek

日期：2026-12-18。验收对象：Codex 在本轮交付的底层接口与实现（D1、D2、F3 及预先批准的契约新增）。界面、L1、L2、L4 由 Codex 按 `docs/reports/round2-acceptance-Codex.md` 验收；B5、B6、C1–C3 也由 Codex 验收，本报告不重复。

## 结论

| 项 | 结论 | 主要证据 |
|---|---|---|
| D1 英语练习默认从读过的文章出题（底层） | **通过** | 最近文章排序/过滤/上限、按文章出题、收藏词、汉译英选句与轮换、缓存不调 AI、no-key、批改 reference 均实测通过 |
| D2 问答之后「存进知识库」「标记为没懂」（底层） | **通过** | 并发保存去重、来源/课程/讲次、标记与撤销恢复、找不到 Inquiry 返回 undefined、answerFlags、卡点优先、卡点列表投影均通过 |
| F3 洞察与成长故事按课程筛选（底层） | **通过** | `listInsights({spaceId})`、`listInsights(status)`、`getGrowthStories(limit,{spaceId})` 的过滤、证据课程、先筛后截均通过 |

无退回项。

## 验收方法与隔离措施

- 使用隔离 Vite 开发服务（端口 5175，`LO_GATEWAY_PORT=9`、`LO_DATA_PORT=9`，网关与数据服务端口均关闭），未访问 `/gw`，未使用真实账号或用户数据。
- 每次验收使用全新测试源：`r2ui-accept`、`r2ui-f4states`、`r2ui-f3accept`、`r2ui-d1noai`、`r2ui-d1grade`。在页面控制台用公开入口 `await import('/src/lib/index.ts')` 断言；AI 使用本机假服务 `127.0.0.1:5399/v1`（带请求日志）或临时拦截 `fetch` 记录发往 AI 的请求。仅两处测试夹具直接向 IndexedDB 写入：D1 的段落译文缓存（`db.translationParagraphs`）和 F3 的洞察记录（`db.insights`），因为公开契约没有对应写入接口；所有被测断言仍走公开接口。
- 测试后逐个源清空 localStorage、sessionStorage、IndexedDB、Service Worker 和 Cache，关闭标签页；测试服务与假 AI 已停止，端口无监听。

## D1：通过

1. **没有读过的文章**
   - 全新源 `r2ui-f4states`：`recentPracticeArticles()` 返回 `[]`；`articlePracticePrompt({kind:'cet_writing',level:'cet4'})` 抛出 `还没有读过的英文文章`。
   - 显式传入不存在的 `articleId` 同样抛出 `还没有读过的英文文章`。
2. **最近文章的排序、过滤与上限**
   - 在 `r2ui-f3accept` 用公开接口创建 Recent A / B / D 三篇英文文章、带 `spaceId` 的课程材料 Course Material C、以及创建后删除的 Deleted E，并用 `logReading(articleId, 100, 指定日期)` 写入阅读记录。
   - 结果：`recentPracticeArticles(5)` → `[Recent B, Recent D, Recent A]`；`limit=2` → `[Recent B, Recent D]`；`limit=1` → `[Recent B]`；`limit=0` → `[]`。
   - C（课程材料）和 E（已删除）均被排除；B 与 D 同一天阅读，以 `updatedAt` 打破平局（更新 B 后 B 排在 D 前）；A 因日期更早排在最后。
3. **按读过的文章出题（写作）**
   - 在 `r2ui-accept`（假 AI 已配置，读过 A Study of Curiosity，收藏 curiosity、variation）：默认最近文章为 Cache Article；显式 `articleId` 选 A Study of Curiosity、`level:'cet6'` 返回 `source:'article'`、`articleId` 匹配、`articleTitle:'A Study of Curiosity'`、`targetWords:['variation','curiosity']`，标题/正文通过校验。
   - 假 AI 请求日志显示写作使用强模型档，请求中带入文章标题、开头正文与收藏词，结果带 `请使用这些词汇：…`。
4. **汉译英选句、缓存与 no-key**
   - 无缓存时用轻量模型档，只发送选中的句子（请求体不含整篇正文）；连续出题选的句子不同（第 1 句 → 第 2 句），`reference` 与 `body` 对应。
   - 用测试夹具把指定原句/段落的缓存译文写入 `translationParagraphs` 后，再次调用 `articlePracticePrompt({kind:'zh_to_en'})`：假 AI 新增请求数为 0，返回 `body:'完整译文'`（缓存文本）和包含两句原句的 `reference`。
   - 未配置 AI 且有可用文章时，`cet_writing` 与 `zh_to_en` 均抛出 `AiError`，`code === 'no-key'`。
5. **批改将文章原句作为参考**
   - 在 `r2ui-d1grade` 拦截 `fetch` 并调用 `gradeWriting({kind:'zh_to_en', level:'cet4', prompt, text, source, reference:'Curiosity encourages students to study variation.'})`。
   - 发往 `/chat/completions` 的消息包含原句 `Curiosity encourages students to study variation.`，系统提示包含「reference 为文章原句。参考译法只是一种写法，不要求逐字一致。」；返回值正常解析（`score:10`），结果对象不含 `reference` 字段。
6. **网络**
   - 除本机假 AI `127.0.0.1:5399` 外未发出外部请求；隔离源网关端口为关闭的 9，未访问 `/gw`。

## D2：通过

1. **保存回答为知识库笔记**
   - 在 `r2ui-accept` 用公开接口创建课程「验收D2空间」、讲次「验收第一讲」，用 `createChatSession` + `sendChatMessageStream` 生成带文章和页码 2 的问答；对同一回答并发调用两次 `saveAnswerToNotes(answerId)`：`created` 排序为 `[false, true]`，两次返回同一笔记 id，带该 chat 来源的笔记总数始终为 1。
   - 笔记字段：`layer:'raw'`；`title` 为问题去空白后截取 40 字（与预期逐字一致）；`markdown` 为回答原文；`spaceId`、`lessonId` 与会话一致；`sources` 为 `[{type:'chat', id:answerId, label:'验收会话'}, {type:'article', id:文章id, label:'A Study of Curiosity', page:2}]`。
   - 再次保存返回 `created:false` 且 id 不变；传用户消息 id（非 assistant 回答）调用 `saveAnswerToNotes` 抛出「找不到回答或对应的问题」。
2. **无文章的来源**
   - 新建无文章会话并提问、保存：`sources` 仅含 `{type:'chat', id:answerId, label:'无文章会话'}`；`spaceId` 正确，`lessonId` 为 `undefined`。
3. **标记没懂、撤销与状态恢复**
   - 先把该问题 `updateInquiry` 为 `verified`，再 `setAnswerNotUnderstood(answerId, true)`：返回 `status:'open'`、`stuckAt` 为数字、`statusBeforeStuck:'verified'`；重复调用 `true` 不覆盖 `statusBeforeStuck`，`stuckAt` 不变。
   - `setAnswerNotUnderstood(answerId, false)`：`status` 恢复为 `verified`，`stuckAt` 与 `statusBeforeStuck` 均已清除；重复撤销仍为 `verified`。
4. **answerFlags**
   - 保存并标记后：`answerFlags([answer1, answer2])` 的 `answer1` 为 `{noteId:笔记1, notUnderstood:true}`，`answer2` 为 `{noteId:笔记2, notUnderstood:true}`；`answerFlags([])` 为 `{}`。
   - 撤销后 `answerFlags([answer2])` 为 `{noteId:笔记2, notUnderstood:false}`。
5. **找不到 Inquiry**
   - 用 `recordInquiry:false` 提问得到回答：`setAnswerNotUnderstood(answerId,true)` 返回 `undefined`；该回答仍可存入知识库（来源只有 chat），`answerFlags` 返回 `{notUnderstood:false, noteId:笔记id}`。
6. **卡点列表投影不覆盖原分类**
   - 另建一条普通问题（`kind` 原始为 `general`）与对应聊天记录/Inquiry；标记没懂后：`listInquiries` 中该项目 `kind` 投影为 `knowledge`，`getInquiry` 原始记录仍为 `general`；撤销后 `listInquiries` 恢复 `general`。
   - 另两条已标记问题（含 `verified` 恢复场景）在 `listInquiries` 中同样投影为 `knowledge`。
7. **getRevisitInquiries 排序**
   - 新建两条普通未解决 Inquiry（`普通问题甲/乙`），用 `getRevisitInquiries(10, Date.now() + 2*86400000)` 复测：返回顺序为「已标记的问题 1 → 已标记的问题 2 → 普通问题甲 → 普通问题乙」，有 `stuckAt` 的问题全部排在前面（按 `stuckAt` 降序），普通问题按原规则排在后面。
8. **不调 AI**
   - 假 AI 请求日志在三次 `sendChatMessageStream` 提问后总计 3 条（与提问数一致）；保存、标记、撤销、`answerFlags`、列表查询过程中没有新增 AI 请求，也没有网关请求。

## F3：通过

在全新源 `r2ui-f3accept`：创建课程甲、乙；用夹具写入 3 条洞察（`ia`：spaceIds=[甲,乙]、`ib`：spaceIds=[乙] 且 evidence.spaceId=乙、`ip`：spaceIds=[] 且 evidence.spaceId=甲），再通过公开接口创建并在甲/乙各验证一条 Inquiry（乙的解析时间较晚）。

- `listInsights()` → `['ia','ib','ip']`（全部）；
- `listInsights({spaceId:甲})` → `['ia','ip']`（`ia` 通过 spaceIds 命中，`ip` 通过 evidence.spaceId 命中）；
- `listInsights({spaceId:乙})` → `['ia','ib']`；
- `listInsights('confirmed')` → `['ia']`（原有状态字符串调用保持）；
- 不存在的课程 → `[]`；
- `getGrowthStories(10)` → 按解析时间倒序 `[乙, 甲]`；
- `getGrowthStories(1)` → `[乙]`；
- `getGrowthStories(12,{spaceId:甲})` → `[甲]`；`getGrowthStories(1,{spaceId:甲})` → `[甲]`（先按课程筛选再截断，较新的乙不会占用名额）；`getGrowthStories(1,{spaceId:乙})` → `[乙]`。
- 该源未配置 AI，筛选与故事读取没有调用 AI 或网关。
- 对应界面测试 `src/components/footprints/InsightsPane.test.ts` 通过，`npm run check` 0 错误 0 警告。
