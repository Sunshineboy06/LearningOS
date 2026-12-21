# 跨板块导航修复 · 分工与路由约定

基于 `docs/reports/core-navigation-audit.md` 的 N01–N13。两个开发窗口并行修改同一个工作树，只允许修改本文件分配给自己负责的文件，不得修改对方负责的文件。

通用规则：

- 不执行 `git add`、`git commit`、`git reset`、`git checkout`、`git stash` 或任何改变 Git 状态的操作。
- 不修改 `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`package.json`、锁文件和依赖。
- 保留工作树已有未提交改动，不还原、不覆盖与本次任务无关的修改。
- 所有用户可见文案使用简体中文。所有新增参数值都要 `encodeURIComponent`，不得把正文、模型输入、密钥写进 URL。
- 完成前运行 `npm run check`、`npm test`、`npm run build`，并在报告里写清实际结果。若失败来自对方仍在编辑的文件，在报告中写明失败项和文件，不要代改对方文件。

## 分工

| 负责人 | 负责文件 | 负责问题 |
|---|---|---|
| **Antigravity** | `src/lib/search.ts`、`src/lib/search.test.ts`、`src/lib/notifications.ts`、`src/lib/notifications.test.ts`、`src/views/TimelineView.svelte`、`src/views/NotificationsView.svelte`，可新增 `src/views/TimelineView.test.ts`、`src/views/NotificationsView.test.ts` | N07、N08、N10、N11、N12 的入口生成与目标解析；通知与足迹目标修正；旧链接兼容 |
| **DeepSeek** | `src/App.svelte`、`src/views/**`（不含 `TimelineView.svelte`、`NotificationsView.svelte`）、`src/components/**`、相应测试文件 | N01–N06、N09、N13；以及 N07、N08、N10、N11、N12 的目标页消费、导航历史、返回按钮、页签同步、搜索/生词/知识点定位和快捷命令 |

## 路由约定 v1

### 1. 搜索页状态（N06）

`#/search?q=<query>&mode=<keyword|semantic>&space=<spaceId>&types=<类型逗号列表>`

- 默认值不写入：`mode=all` 省略，未选课程和类型过滤时省略 `space`、`types`。
- 搜索页输入、模式、课程筛选、类型筛选变化时用 `history.replaceState` 同步地址，不能每输入一次就新增历史项。
- 从资料阅读器返回检索时必须恢复查询、筛选、结果和滚动位置；直接打开 `#/search` 保持空白可用。

### 2. 生词与知识点定位（N12）

- 生词：`#/words?q=<word>`。打开词本后预填/过滤/高亮该词；找不到时给出明确提示。
- 知识点：`#/spaces/<spaceId>?tab=knowledge&kp=<kpId>`。切换到「知识与练习」并选中、展开或滚动到该知识点；知识点不存在或已删除时显示明确提示，停在知识与练习页，不静默跳到课堂。

### 3. 错题与题库题目（N10）

- 错题：`#/spaces/<spaceId>?tab=wrongs&wrong=<wrongQuestionId>`。切到「知识与练习」的错题本并定位该错题。旧地址 `?tab=exams&wrong=<id>` 必须兼容，按错题本处理。
- 题库题目：`#/spaces/<spaceId>?tab=exams&question=<questionId>`。切到「知识与练习」的题库并定位该题。
- 目标不存在或已删除时显示明确提示。

### 4. 知识闪卡（N07、N08、N13）

- `#/review?tab=cards&card=<cardId>[&space=<spaceId>]`：打开知识闪卡页并展示指定卡片，即使卡片尚未到期也要可查看。`space` 只作为课程上下文（可用于标题/返回，不限制演示该卡）。
- 卡片已删除或不存在：在闪卡页显示明确提示（「这张闪卡已删除或不存在」），提供可用的返回入口，不得静默回学新词或课堂。
- 时间线 `flashcard_created` / `flashcard_reviewed` 优先使用 `ev.entityId` 作为 `card`。

### 5. 聊天会话（N11）

- 文章会话：`#/read/<articleId>?tab=chat&session=<sessionId>`（保持现有格式）。
- 课堂会话：`#/lessons/<lessonId>?chat=<sessionId>`。
- 考试会话：`#/exam/<examPlanId>?chat=<sessionId>`。
- 仅在课程下、找不到课堂/考试的旧会话：`#/spaces/<spaceId>?tab=chat&session=<sessionId>`，目标页显示明确提示（或展示该会话消息），不得静默落到课堂列表。
- 打开后必须展开伴读面板并激活指定会话。

### 6. 复习/闪卡页签（N03、N09、N13）

- `#/review`：默认「学新词」（保持普通背单词入口行为）。
- `#/review?tab=learn`：明确进入「学新词」。
- `#/review?tab=words`：进入「今日复习」。
- `#/review?tab=cards[&space=<spaceId>]`：进入知识闪卡页。
- `#/review?tab=books`：进入「词书管理」。
- `VocabView` 内部切换页签时必须同步地址；组件已挂载时地址变化也必须切换当前页签，不能只在 `onMount` 读取一次。
- 今天、英语书架等处的「到期复习」入口进入 `#/review?tab=words`；普通「背单词」入口保持 `#/review` 默认行为。

### 7. 课程规划与冲刺（N02、N05、N13）

- `#/spaces/<spaceId>?tab=plan` 打开学习规划，关闭「返回课程」时回到进入前的课程页签/子页和 `mode`：从「资料」进入回「资料」，从「错题本」进入回「知识与练习 · 错题本」，从「课堂」进入回「课堂」。
- 冲刺模式 `mode=sprint` 从课程进入课堂再返回课程/点击课程名时必须保留，例如课堂链接可带 `?mode=sprint`。

### 8. 返回与来源恢复（N01–N06）

- 站内跳转把真实来源记录在历史项中；「返回」按钮仅在确认上一历史项就是来源时调用 `history.back()`，否则落到有效父级（`/spaces`、`/spaces/<id>?tab=knowledge`、`/reading`、`/exam` 等）。
- 不得只凭 `history.length > 1` 判断，不得无条件 `history.back()`，不得用 `navigate()` 新增历史项来「返回」，以免浏览器后退重新进入刚离开的页面。
- 直接链接、外部入口进入时回退到有效父级；刷新后尽量保持来源。
- 典型验收：课程列表 → 闪卡 → 讲义 → 返回复习 → 返回应回课程列表（单课程入口回原课程页签），不能在讲义和复习间打转。
- 课程 → 资料 → 学习规划 → 返回课程应回资料；课程 → 错题本 → 学习规划 → 返回课程应回错题本。
- 课程 → 继续备考 → 考试详情：保留「全部考试」入口，同时在来自课程时提供「返回课程」及原页签/子页。
- 备考 → 考试范围 → 课堂：课堂页在来自考试时提供「返回考试」入口；左上角课程名作为父级导航保留，且冲刺模式不丢失。
- 搜索结果/时间线进入目标页时，返回应回到搜索（带搜索状态）或时间线。

### 9. 快捷命令（N09）

- `Ctrl+K` 中拆分：英语生词 · 今日复习（`#/review?tab=words`）、知识闪卡（`#/review?tab=cards`）、背单词 · 学新词（`#/review` 或 `#/review?tab=learn`）；删除「英语生词与知识闪卡 FSRS 间隔重复统一复习队列」这类旧描述。

## 自测与交付

- 两个窗口都必须增加/更新自动化测试覆盖自己负责的行为，并在真实浏览器或组件测试中验证关键路径。
- 分别写 `docs/reports/navigation-Antigravity.md` 和 `docs/reports/navigation-DeepSeek.md`：按编号列出修复内容、改动文件、反例/回归测试、实测结果、三项命令结果、未完成项与需要对方配合的地方。
- 最后另开 DeepSeek 第二窗口按 `docs/requests/navigation/ACCEPTANCE.md` 做独立验收，不修改产品代码。
