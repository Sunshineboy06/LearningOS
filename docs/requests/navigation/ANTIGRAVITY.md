# Antigravity · 检索、时间线与通知的目标路由

先读 `AGENTS.md`、`docs/reports/core-navigation-audit.md` 和 `docs/requests/navigation/CONTRACT.md`。只修改以下文件：

- `src/lib/search.ts`、`src/lib/search.test.ts`
- `src/lib/notifications.ts`、`src/lib/notifications.test.ts`
- `src/views/TimelineView.svelte`
- `src/views/NotificationsView.svelte`
- 可新增 `src/views/TimelineView.test.ts`、`src/views/NotificationsView.test.ts`
- 报告：`docs/reports/navigation-Antigravity.md`

不得改 App、其他视图、其他 `src/lib` 文件、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、依赖或 Git 状态。DeepSeek 同步修改目标页来消费这些地址，按 `CONTRACT.md` 的格式生成。

## 任务

1. **N07 搜索闪卡路由**
   - 未归属课程闪卡：`#/review?tab=cards&card=<cardId>`，不再用 `#/review`。
   - 课程内闪卡：`#/review?tab=cards&space=<spaceId>&card=<cardId>`，不再用已失效的 `#/spaces/<id>?tab=flashcards`。
   - 对 id 使用 `encodeURIComponent`。

2. **N10 错题与题库题目**
   - 错题：`#/spaces/<spaceId>?tab=wrongs&wrong=<wrongQuestionId>`，不再用 `?tab=exams&wrong=`。
   - 题目：`#/spaces/<spaceId>?tab=exams&question=<questionId>`。
   - 含课程 ID 时确认目标确实属于该课程/该课程仍然有效；找不到或已删除的记录不能静默落到课堂或学新词。

3. **N11 课程伴读对话**
   - 索引会话时要保留 `lessonId`、`examPlanId`、`articleId`、`spaceId`。
   - 路由：
     - 有 `articleId`：`#/read/<articleId>?tab=chat&session=<sessionId>`
     - 有 `lessonId`（且课堂存在、归属一致）：`#/lessons/<lessonId>?chat=<sessionId>`
     - 有 `examPlanId`（且考试计划存在）：`#/exam/<examPlanId>?chat=<sessionId>`
     - 只有 `spaceId`：`#/spaces/<spaceId>?tab=chat&session=<sessionId>`
   - 不再生成没有解析分支的 `#/chat/<id>`。目标不存在时给出可识别的缺失状态或明确回退，不能让用户只到达课堂列表。

4. **N12 知识点与生词**
   - 知识点路由保持 `#/spaces/<spaceId>?tab=knowledge&kp=<kpId>`，所有 id 编码。
   - 生词路由保持 `#/words?q=<word>`，编码。
   - 确保这些路由带上目标实体标识，不要被其它分支覆盖。

5. **N08 足迹时间线**
   - `flashcard_created` / `flashcard_reviewed`：有 `ev.entityId` 时优先跳 `#/review?tab=cards&card=<entityId>`（有 `spaceId` 加 `&space=<spaceId>`），即使 `meta.route` 是旧地址也不能盖过它；无 `entityId` 的旧事件回退到有课程上下文的闪卡入口并保持可解释。
   - `word_reviewed`：改为 `#/review?tab=words`，不再跳裸 `/review`。
   - 其它事件保留现有有效路由；如旧 `meta.route` 指向已废弃地址（如裸 `/review`、`?tab=flashcards`、`?tab=exams&wrong=`），做兼容映射到新地址。

6. **通知旧数据兼容**
   - `NotificationsView.svelte` 中无 `actionRoute` 的 `review_due` 旧通知不能回裸 `#/review`：优先看 `dedupeKey` 前缀（`review_due_words:` → `#/review?tab=words`，`review_due_cards:` → `#/review?tab=cards`），其次根据标题/内容是否含「闪卡/卡片」判断，默认 `#/review?tab=words`。
   - `src/lib/notifications.ts` 保持新通知生成 `actionRoute`，必要时补测试。
   - 通知目标中的 JSON 旧数据不要落到不相关页面或 今天。

7. **自测**
   - 在 `search.test.ts` 增加路由断言：未归属/课程闪卡、错题、题目、知识点、生词、四种对话会话目标、删除/缺失记录。
   - 为 TimelineView 的 `resolveEventRoute`（可提取纯函数到测试可导入的位置，但只放在你负责的文件里）和 NotificationsView 回退逻辑加测试。
   - 运行 `npm run check`、`npm test`、`npm run build`；若失败来自 DeepSeek 正在编辑的文件，在报告写明失败项，不要修改对方文件。

## 交付

写 `docs/reports/navigation-Antigravity.md`：按 N07/N08/N10/N11/N12 与通知兼容列出改动、文件、测试与三项命令实际结果、未完成或需 DeepSeek 配合的地方。全程简体中文。
