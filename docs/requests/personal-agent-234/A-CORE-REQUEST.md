# DeepSeek A → Antigravity 核心边界请求（2026-12-21）

仅记录本轮浏览器走查发现的两处核心授权边界与一条交互建议，界面侧未修改 `src/lib/**`。复现材料：`docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-p234.mjs`、`results-p234.json`、`walk-p234.log`。

## 1. 自然改稿说法被 outline 授权拒绝（P01 K3 / P03）

- 原话（`UI-HANDOFF.md` 冻结题面）：
  > 这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。
- 环境：备考页已有 1 版考点梳理（会话内存在 existing outline）。
- 现象：模拟模型正确发出 `outline` 工具调用（brief=`保留前两节，把条件与反例放在一起展开`），核心 `authorizePersistentWrite('outline', ...)` 返回拒绝；界面清洗后显示「这次没有明确要求保存，未写入本地数据。」/「未执行」，未生成第 2 版。
- 对比：把同句改为「帮我修改考点梳理：保留前两节，把条件与反例放在一起。」后生成成功（`PEXAM` 差异视图 7/7 通过）。
- 原因定位：`clauseAuthorizesTool` → `matchesWriteToolPattern('outline')` 需要显式「修改/梳理/改稿/补充/展开/重写…」等动词，无法识别「这一版太概括，保留前两节，把条件与反例放在一起」这种指代词 + 保留/合并动作的改稿意图；PLAN 的联合交付示例与 P03「改稿可自然表达」正是该说法。
- 最小建议：在已有 outline/上下文（`hasExistingOutline` 或 session 有上一版 outline）时，允许「这一版/上一版/刚才那版 + 太概括/保留/把…放在一起/合并」等明确指代当前版本的修订表达进入 outline 授权；纯讨论（`先只讨论`/`不要改稿`/`为什么这么改`）继续拦截。保留版式讨论/无写入的现有断言。

## 2. 多课程澄清句「只保存到数学分析，不要保存到高数。」被当取消

- 原话（`UI-HANDOFF.md` P01 E6 第 2 轮）：`只保存到数学分析，不要保存到高数。`
- 前置：多课程联考里「把这次梳理里中值定理相关部分记到我的笔记里。」已进入 `save_note / course_disambiguation` 澄清；笔记 0 增量。
- 现象：核心把这句判为取消/拒绝（`clauseRefusesTool(save_note)` 匹配「不要保存」，且 `hasPostCancellationDirectAuth` 只检查最后一个拒绝子句之后的授权，前面的「只保存到数学分析」不算），模型误发 `save_note(courseName=数学分析)` 未执行；改为「只保存到数学分析。」后正确写入数学分析 1 篇并通过全部断言（E6 两项通过）。
- 最小建议：区分「否定另一门课程的目标」与「取消当前写入」。同一实义子句中存在明确目标课程（保存/存到 + 数学分析）且否定对象是另一门课程（高数）时，应作为 `selected` 目标选择；真正「先取消/算了/不存了」仍优先拦截。保留「先取消。数学分析明天考试。」与「不要保存到高数」单独成句时的拒绝断言。

## 3. 交互建议：outline 工具后同轮后续动作被截断

- `execOutline` 成功后返回 `stopWithReply`（「已生成考点梳理，可以继续告诉我想改哪里。」），对话立即结束。P01 K3 原话同时包含「改稿 + 再出两道证明题让我先做」，界面实测第二轮只完成改稿，未继续执行出题（两题需下一轮再问）。
- 如果这是有意的安全策略，界面可接受；若希望符合联合交付示例的自然组合请求，可考虑在 outline 成功后允许继续一次模型收尾（不重复改稿），或由核心在回复中明确提示「已改稿，下一步可继续出题」——当前核心回复已有「可以继续告诉我想改哪里」，界面不阻塞改造。

## 4. 已验证正常的核心新增能力（供确认）

- `studyBrowser` 公共导出 + `getAgentHostCapabilities` 探测正常；P04/P05/P06 的 `web_browse` inspect→find→select→web_excerpt 本地预览→用户确认 `save_note(target:'web_excerpt')` 带去查询串出处入笔记、`web_browse` 拒绝 PDF 句柄、停止后授权失效均通过（PBROWSER 23/23）。
- `search_notes` 跨课只读 + evidence refs、`handoff_english_coach`（真实 Coach 会话/材料与 returnTo）、`create_study_plan`（归属/日期/幂等/单步取消）全部通过（P07 11/11）。
- `AgentTurnMetrics` P02：直接答疑 1 次请求、usage 真实记录（假端点返回 120/80/200 时 known=true）；无固定规划请求。

## 5. 返工轮验证与一条可选建议（2026-12-21 17:35）

- 原第 1–3 项在 Antigravity 核心返工后已核对通过：K3 冻结原话与 E4「定义—条件—反例—证明四栏」自然改稿均生成新版本且旧版逐字段不变（PEXAM 13/13）；E6 冻结原话「只保存到数学分析，不要保存到高数。」仅写入数学分析（高数 0 增量）；outline 同轮后续出题不再被截断（P123 9/9 与冻结题相关检查通过）；跨轮 `search_notes`→`handoff_english_coach(source:'note')` 转交成功（P7TURN2 5/5）；`update_study_plan` / `cancel_study_plan` 改期与取消闭环通过真实 UI/DB/回收站验证（P4PLAN 7/7）。
- 可选建议：`execCancelStudyPlan` 目前返回 `persisted: false`，runner 不把 `action:'cancelled'` 的 `study_task` 结果写入 assistant `ChatMessage.studyResults`。界面已通过 `leftoverTurnEvents` 在当前完成回合保留「已取消 · 任务名 / 已移入可恢复回收站」结果卡（无打开按钮），但**重载历史对话后该取消卡不会恢复**（任务已真实软删除并进入回收站）。若希望取消回执在历史中可回看，可在 runner/`execCancelStudyPlan` 将取消结果作为已完成变更纳入消息 `studyResults`（不改变幂等与 `persisted` 写入语义也可只追加展示结果）；界面侧无需再改。
