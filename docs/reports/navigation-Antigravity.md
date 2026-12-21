# Learning OS 跨板块导航专项报告（Antigravity · 检索、时间线与通知目标路由）

> 撰写人：Antigravity（核心检索、通知与时间线/消息目标路由生成及历史兼容）
> 依据：[core-navigation-audit.md](core-navigation-audit.md)、[CONTRACT.md](../requests/navigation/CONTRACT.md)、[ANTIGRAVITY.md](../requests/navigation/ANTIGRAVITY.md)
> 声明：本报告仅陈述实际修改、反例/回归覆盖与本地自动化实测结果；**不签署验收结论**（由 Codex / 独立验收窗口按 `ACCEPTANCE.md` 独立核验）。

---

## 一、按编号修复内容与改动文件

| 编号 | 问题描述 | 核心修复实现 | 涉及文件 |
|---|---|---|---|
| **N07** | 未归属闪卡搜索落入裸 `#/review`（学新词）；课程闪卡落入已失效 `#/spaces/<id>?tab=flashcards` | `collectCandidates` 闪卡分支改为：`#/review?tab=cards&card=<cardId>`（未归属）与 `#/review?tab=cards&space=<spaceId>&card=<cardId>`（课程内），全参数 `encodeURIComponent` 编码并过滤已删除卡片/已删除课程 | `src/lib/search.ts`、`src/lib/search.test.ts` |
| **N08** | 足迹时间线 `flashcard_created`/`flashcard_reviewed` 落入课程/学新词、`word_reviewed` 跳裸 `#/review`、旧 `meta.route` 覆盖目标或死链接 | 从 `TimelineView.svelte` `<script module lang="ts">` 导出纯函数 `resolveEventRoute(ev)`：闪卡事件在读取 `meta.route` 前优先使用 `ev.entityId` 生成 `#/review?tab=cards&card=<id>[&space=<spaceId>]`，无 `entityId` 旧事件回退至 `#/review?tab=cards[&space=<spaceId>]` 且 UI 标签区分「查看原卡」与「查看课程闪卡 / 查看闪卡」；`word_reviewed` 统一指向 `#/review?tab=words`；`normalizeLegacyMetaRoute` 兼容转换裸 `/review`、`?tab=flashcards`、`?tab=exams&wrong=`，拦截死路由 `/chat/<id>` | `src/views/TimelineView.svelte`、`src/views/TimelineView.test.ts` |
| **N10** | 错题路由错用 `?tab=exams&wrong=`，题库题目缺少 `&question=` 精确定位，且缺少跨课程/已删题检验 | `wrong_question` 路由修正为 `#/spaces/<spaceId>?tab=wrongs&wrong=<wrongQuestionId>`；`question` 路由修正为 `#/spaces/<spaceId>?tab=exams&question=<questionId>`。对错题校验关联题目归属与状态：有 `questionSnapshot` 时校验 `snapshot.spaceId` 与在库题目 `deletedAt`/`spaceId` 一致，无快照时强制校验 `db.questionBank` 实题存在、未软删且同课程，防止孤儿/删题/跨课程错题进入索引 | `src/lib/search.ts`、`src/lib/search.test.ts` |
| **N11** | 伴读对话缺失 `lessonId`/`examPlanId` 索引，无上下文或仅课程对话生成无解析死路由 `#/chat/<id>` | 检索候选补充 `lessonId`/`examPlanId`，并行读取 `db.lessons`、`db.examPlans` 与 `articleSummaries` 严格校验存在性与 `spaceId` 归属一致性，按优先级输出：`#/read/<articleId>?tab=chat&session=<sid>`、`#/lessons/<lessonId>?chat=<sid>`、`#/exam/<examPlanId>?chat=<sid>`、`#/spaces/<spaceId>?tab=chat&session=<sid>`；删掉的课堂/考试/文章、跨课程错配及彻底无上下文的孤儿会话直接跳过，不再产出 `#/chat/<id>` | `src/lib/search.ts`、`src/lib/search.test.ts`、`src/views/TimelineView.svelte` |
| **N12** | 知识点、生词与其他条目标识参数需要规范编码、防止被覆盖 | 知识点固定为 `#/spaces/<spaceId>?tab=knowledge&kp=<kpId>`，生词固定为 `#/words?q=<word>`（跳过空白词头），所有新增路由 ID 参数（含 `space`/`article`/`page`/`capture`/`task`/`lesson`/`inquiry`/`note`/`memory`/`knowledge_updated`/`word_saved`）均补齐 `encodeURIComponent`；保留 `lesson`/`note`/`inquiry` 与 `study-storage.test.ts` 兼容的既有前导路径格式 | `src/lib/search.ts`、`src/lib/search.test.ts`、`src/views/TimelineView.svelte` |
| **旧通知兼容** | 缺失 `actionRoute` 或 `actionRoute` 为裸 `#/review` / 失效参数的旧通知会跳回「学新词」或误落他处 | 1. 在 `NotificationsView.svelte` `<script module lang="ts">` 导出 `resolveNotificationRoute(item)`：对无 `actionRoute` 或裸 `/review` 的 `review_due` 通知依次按 `dedupeKey` 前缀（`review_due_words:` → `#/review?tab=words`，`review_due_cards:` → `#/review?tab=cards`）、标题/正文关键词（「闪卡」「卡片」→ `#/review?tab=cards`）及默认 `#/review?tab=words` 解析；兼容转换旧 `?tab=flashcards`、`?tab=exams&wrong=`、死路由 `#/chat/<id>` 并过滤畸形 JSON 文本，确保不落入今天（`#/`）。<br>2. 在 `notifications.ts` 保留生词/闪卡拆分生成与旧 `review_due:` 自动关闭，并为 `task_due`/`exam_upcoming` 的 `actionRoute` 补充 `encodeURIComponent` | `src/views/NotificationsView.svelte`、`src/views/NotificationsView.test.ts`、`src/lib/notifications.ts`、`src/lib/notifications.test.ts` |

### 文件变更范围核对
- **修改（6 个授权文件）**：`src/lib/search.ts`、`src/lib/search.test.ts`、`src/lib/notifications.ts`、`src/lib/notifications.test.ts`、`src/views/TimelineView.svelte`、`src/views/NotificationsView.svelte`。
- **新增（3 个授权文件）**：`src/views/TimelineView.test.ts`、`src/views/NotificationsView.test.ts`、`docs/reports/navigation-Antigravity.md`。
- **严守边界（未触碰任何禁改文件）**：未修改 `src/App.svelte`、其他视图或组件、`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`、`package-lock.json`，未执行任何 Git 状态修改命令。

---

## 二、反例、边界条件与新增自动化测试实测

1. **`src/lib/search.test.ts`（4 tests 全部通过）**
   - 更新原有检索路由断言（`wrong_question` → `#/spaces/sp-lin?tab=wrongs&wrong=wq-1`，补充课程闪卡 `#/review?tab=cards&space=sp-lin&card=fc-eig`）。
   - 新增 N07/N10/N11/N12 专项与反例测试：
     - 含空格与斜杠/问号/与号特殊字符的 ID（如 `sp/math 1`、`fc free/1`、`art/1&a`、`kp/named concept`）验证全部精确 `encodeURIComponent`。
     - 反例过滤验证：软删除闪卡（`fc-deleted`）、指向已删除题目的错题（`wq-deleted-target`）、无快照且题目缺失的孤儿错题（`wq-missing-target`）、跨课程错配错题（`wq-cross-space`）、已删除课堂/考试会话（`sess-del-lsn`、`sess-del-exm`）、跨课程错配课堂会话（`sess-bad-lsn-space`）、彻底无上下文孤儿会话（`sess-naked`）均从命中列表中剔除，且全局结果无一包含死路由 `#/chat/`。
2. **`src/views/TimelineView.test.ts`（4 tests 全部通过，新建）**
   - 单测 `resolveEventRoute`：覆盖 `flashcard_created`/`flashcard_reviewed` 携带旧 `meta.route`（`#/review`、`#/spaces/sp%2F1?tab=flashcards`）时仍以 `entityId` 优先、无 `entityId` 旧事件回退、`word_reviewed`（含旧 `meta.route: '/review'` 覆写保护）、`word_saved`（`#/words?q=`）、`knowledge_updated`（`&kp=`）、旧 `?tab=exams&wrong=` 与 `/chat/<id>` 规范化。
   - 组件挂载测试：向 `db.timelineEvents` 写入未归属闪卡创建（有 `entityId`）、无 `entityId` 旧闪卡复习、单词复习三条真实数据，挂载 `TimelineView` 后断言界面分别展示「查看原卡」与「查看闪卡」，点击三条记录触发 `onNavigate` 依次传入 `#/review?tab=cards&card=fc-unassigned`、`#/review?tab=cards`、`#/review?tab=words`。
3. **`src/views/NotificationsView.test.ts`（3 tests 全部通过，新建）**
   - 单测 `resolveNotificationRoute`：覆盖缺失 `actionRoute` 及旧 `actionRoute: '#/review'` 的四级回退规则、旧 `?tab=flashcards`、畸形 JSON 字符串 `'{"bad":"json"}'` 拒绝回退至目标类型安全路径、旧 `#/chat/sess-9` 重定向到课程会话。
   - 组件挂载测试：写入无 `actionRoute` 的「有 2 张知识卡片到期」与 `actionRoute: '#/review'` 的「有 5 个生词等待巩固」，挂载 `NotificationsView` 后逐一点击，验证 `onNavigate` 依次跳转到 `#/review?tab=cards` 与 `#/review?tab=words`。
4. **`src/lib/notifications.test.ts`（4 tests 全部通过）**
   - 新增编码与修复断言：含 `/` 与空格的 `spaceId`/`examPlanId`（`sp%2Fhigh%20math`、`exm%2Fmid%201`），以及缺失 `actionRoute` 的旧 `review_due_words:` 记录自动补齐路由、旧 `review_due:` 记录刷新后自动软关闭。

---

## 三、全量三项命令实测结果

在最后一次编辑之后完整运行三项命令（均通过 `pwsh -NoProfile -Command ...` 执行）：

| 命令 | 执行时间 / 耗时 | 实际结果 | 备注 |
|---|---|---|---|
| `npx vitest run src/lib/search.test.ts src/lib/notifications.test.ts src/lib/study-storage.test.ts src/views/TimelineView.test.ts src/views/NotificationsView.test.ts` | 4.78s | **通过（5 个文件，19 项测试全部通过）** | 本专项精准回归 |
| `npm run check` | 23s | **通过（`svelte-check found 0 errors and 0 warnings`）** | 全工作区 TS / Svelte 校验零错误零警告 |
| `npm test` | 39.48s | **通过（Test Files 160 passed (160)，Tests 1195 passed (1195)，0 failed / 0 skipped）** | 含并行侧已有与新增测试 |
| `npm run build` | 15.83s | **通过（596 模块打包完成，退出码 0）** | 主包 `dist/assets/index-Bt8taEgj.js` 439.59 kB（gzip: 151.34 kB） |

---

## 四、未完成项与需要配合的事项

1. **目标消费端与整链路端到端核验（DeepSeek / Codex 负责）**：
   - 本次仅负责检索、时间线、通知的入口路由生成、归属过滤与单组件挂载验证；以下消费端行为依赖 DeepSeek 并行改动的目标页消费与浏览器联调：
     - `#/review?tab=cards&card=<cardId>[&space=<spaceId>]` 在 **未到期卡片** 场景下的直达展示，以及目标卡片不存在/已删除时的错误提示与有效返回入口；
     - `#/spaces/<spaceId>?tab=wrongs&wrong=<id>`、`#/spaces/<spaceId>?tab=exams&question=<id>`、`#/spaces/<spaceId>?tab=knowledge&kp=<id>`、`#/words?q=<word>` 在大量数据列表中的选中、滚动或过滤定位；
     - `#/lessons/<lessonId>?chat=<sid>`、`#/exam/<examPlanId>?chat=<sid>`、`#/spaces/<spaceId>?tab=chat&session=<sid>` 与 `#/read/<articleId>?tab=chat&session=<sid>` 自动展开伴读面板并激活目标会话，以及目标不存在时的缺失状态展示；
     - `TimelineView` `resolveEventRoute` 中 `chat_asked` 在带 `lessonId`/`examPlanId` 的 `meta` 字段场景依赖写端（如未来事件埋点在 `ev.meta` 写入 `sessionId`/`lessonId`/`examPlanId`）进一步联调；当前仅按 `CONTRACT.md` 与现存数据结构实现兼容。
2. **未涉及真实浏览器视觉与跨页返回栈运行**：整站 `onNavigate` 跨页历史栈恢复、浏览器前进/后退及真实 Chrome 走查留待后续独立验收窗口依据 `docs/requests/navigation/ACCEPTANCE.md` 统一复查。
