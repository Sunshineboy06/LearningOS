# LearningOS Personal Agent Harness 第四轮核心授权修复报告

**角色**：核心与数据安全架构（Antigravity）  
**对应分工单**：`docs/requests/personal-agent/REWORK-4.md`  
**依据复验报告**：`docs/reports/personal-agent-retest3-Codex.md`、`docs/reports/personal-agent-retest3-Codex/scope.test.ts`、`docs/reports/personal-agent-retest3-Codex/extra/results-walk8.json`  
**状态**：已完成全部核心修复、回归补充与全量验证，可供 DeepSeek（窗口 A / B / C）开始第四轮联调。

---

## 一、核心验证结论

所有 8 条必跑命令均在最终代码之后一次通过（退出码全部为 `0`）：

| 命令 | 实测结果 |
|---|---|
| `pwsh -NoProfile -Command 'npm run check'` | **通过**（0 errors, 0 warnings） |
| `pwsh -NoProfile -Command 'npm test'` | **通过**（169 个测试文件，**1303/1303** 通过，含新增 `A22` 回归） |
| `pwsh -NoProfile -Command 'npm run build'` | **通过**（vite built in 19.12s；`authz-DPfvtxla.js` 37.52 kB 与 `study-agent-CBU9etjW.js` 46.53 kB 保持独立懒加载分块） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose'` | **通过**（**10/10**） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose'` | **通过**（**8/8**） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose'` | **通过**（**9/9**） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose'` | **通过**（**1/1**） |
| `pwsh -NoProfile -Command 'npm test -- --config docs/reports/personal-agent-retest3-Codex/scope.config.mjs --reporter=verbose'` | **通过**（**13/13**，原 9/13 失败 4 项全部修复） |

只读边界校验 `git diff --name-only` 确认：Codex 四个验收目录（`personal-agent-Codex`、`personal-agent-retest-Codex`、`personal-agent-retest2-Codex`、`personal-agent-retest3-Codex`）零改动；`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts` 与所有 UI 组件零改动。

---

## 二、两处核心问题的根因与修复后的授权条件

### 1. 跨课只读检索与外发：同请求三要素绑定（`src/lib/agent/authz.ts`）

- **问题根因**：
  原 `hasCrossCourseReadAuthorization` 会将某个 `realis` 分句里出现的课程名与同一句内**任意其他分句**中的 `contrastPredicateRe` / `MATERIAL_OR_KNOWLEDGE_RE` 无条件拼接。当用户在高数课堂说「数学分析明天考试，帮我对比高数讲义里的导数和微分。」或「数学分析的作业写完了，帮我区分高数里的连续和可导。」时，第一分句的背景课程名与第二分句里的「对比/讲义/区分」拼成了误授权，导致模型误调 `search(数学分析)` 后外发数学分析私有正文。
- **修复后的授权条件**：
  `hasCrossCourseReadAuthorization(utt, targetCourseName, otherCourseNames)` 要求**检索/对比动作、资料或知识对象、目标课程必须指向同一个请求**，并彻底移除跨任意分句的布尔拼接：
  1. **单实义分句内的句法绑定（`clauseAuthorizesCrossCourseRead`）**：在同一 `realis` 子句中必须命中以下结构之一，且目标课程不得紧跟事件/背景谓词、不得被另一门课程打断、不得为纯程度副词「比较 + 形容词」或现实生活非资料实体定语：
     - **结构 A1/A2（动作在课程前）**：检索/参考/对比/二元比较动词直接引出目标课程，或在二元对照句中以并列连词（`和/与/跟/同/及`）引出目标课程作为对照第二方，且同子句具备资料/知识锚点（`MATERIAL_OR_KNOWLEDGE_RE`）；
     - **结构 B（介词/处置/并列在课程前，动作在后）**：`用/拿/把/将/从/在/按/参照/结合/和/与/跟/同 + 目标课程 + ... + 检索/对照动作` 且同子句具备资料/知识锚点；
     - **结构 C（课程 + 资料载体 + 内容疑问/查阅）**：`目标课程 + 讲义/笔记/那节课/... + 怎么讲/怎么定义/查一下/对比一下/...`。
  2. **严格受限的自然跨分句话题配对（`hasPairedTopicCrossCourseRead`）**：仅当相邻两个同句 `realis` 分句满足：
     - **前分句**是一个干净的未封闭目标课程资料话题短语（`topicFragmentRe`，以资料/知识名词短语结尾，且不含考试、作业、完成态或评价背景词 `forbiddenBackgroundWordRe`，同时避免 `学分` 误伤「数学分析」及避免「刚才…数学…」误匹配 `BACKGROUND_STATE_RE`）；
     - **后分句**为开放式查阅或回指对照动作（不含闭合在另一门课程内部的独立对比请求，除非使用 `和/与/跟/同 + 本讲/这里/他课 + 对比/对照` 等显式对照回指结构）。

### 2. 待澄清动作的统一状态机（取消优先 → 目标选择 → 未明确 → 换话题）

- **问题根因**：
  1. `matchesPendingClarification` 与 `isCourseExplicitlyAuthorizedForWrite` 在澄清续答时各自独立调用宽泛的 `hasRealisCourseMention`，只要在澄清后提到「数学分析明天考试。」或「先取消。数学分析明天考试。」（甚至先说了「先取消。」再带出背景句中的「数学分析」），两处均把一般性课程提及误判为选定了目标课程。
  2. 未在入口与工具层统一处理文字取消后的待办消耗与状态清除，导致模型后续误调用时仍可能借助旧澄清。
- **修复后的状态机（`resolvePendingClarification`）**：
  所有待澄清续答决策统一由 `resolvePendingClarification` 产出，并被 **`authorizePersistentWrite`、`isCourseExplicitlyAuthorizedForWrite`（含 `make_card` 与 `save_note` 共用的 `resolveTargetSpaceForWrite`）、`authorizeCrossCourseTransmission`、`sendChatMessageStream` 入口预清理** 共享：
  1. **取消优先**：`isClarificationTurnCancelled` / `isClarificationCancelledByUtterance` 优先检查用户是否表达取消或拒绝（如「先取消」「取消」「算了」「不用了」「不存了」「不做卡了」等）。一旦命中 `cancelled`：
     - `sendChatMessageStream` 在回合入口立即调用 `clearClarification(session.id)` 清除持久化活跃待办；
     - 同轮通过内存中的 `activeClarification` 拦截模型误发的原工具调用（返回 `denied` 且**不附带** `clarification`）；
     - 仅当用户在取消子句**之后**明确说出面向目标的独立完整新委托（如「先取消，改为把导数做成一张高等数学闪卡」且符合新工具及目标课程授权），才放行该新动作，绝不允许原待办或同轮背景句借尸还魂；
     - **下一轮**用户即便只输入原课程名（如「数学分析」），因待办已消耗，宿主严格阻止。
  2. **目标选择（保留自然选择）**：仅当不存在取消/拒绝/换话题陈述时，通过 `isPureCourseSelection`（允许纯课程名或简短确认+目标修饰如「数学分析」「存到数学分析。」「好的，就对照数学分析吧」，但严格拒绝包含「明天考试」「作业」等新陈述的句子）或 `hasExplicitWriteDestinationForCourseInUtterance` 返回 `selected`。
  3. **未明确确认（`unresolved`）**：仅当待选多门课程而用户只回复泛泛肯定词（如「好的」）时保留单轮澄清且保持零写入。
  4. **换话题 / 背景陈述（`topic_shifted`）**：当用户在澄清后发表无关陈述或背景提及（如「数学分析明天考试。」）时，消耗旧待办并拦截写入（除非用户同时给出了完整的自包含新写入委托）；下轮只回「数学分析」不再触发旧动作。
  5. 停止按钮（`AbortSignal`）、撤回消息（`withdrawChatMessage`）与切换/新建会话（`createChatSession` / `createChatSubSession` / `clearForeignClarification`）的立即失效机制完整保留并已回归验证。

---

## 三、涉及改动文件与交接接口/文案清单

| 文件 | 改动说明 |
|---|---|
| [authz.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts) | 升级单请求跨课三要素与受限话题配对；实现 `resolvePendingClarification` 与 `isClarificationTurnCancelled`；收口 `isCourseExplicitlyAuthorizedForWrite` 与 `authorizePersistentWrite` / `authorizeCrossCourseTransmission` 共享同一决定；修复 `ε-δ` 字符范围及 `学分`/`学` 子串误判 |
| [policy.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/policy.ts) | 内部 `PendingClarificationDraft` 增加可选 `allowedCourseNames?: string[]` 以支持多外部课程澄清精确消歧 |
| [tools.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts) | `resolveTargetSpaceForWrite`（共用笔记 `save_note` 与闪卡 `make_card`）共享 `resolvePendingClarification` 决定，在 `cancelled`/`topic_shifted` 时以拒绝而非重开澄清结束；`execSearch` 多匹配澄清附带 `allowedCourseNames` |
| [chat-store.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/chat-store.ts) | `sendChatMessageStream` 在加载 `activeClarification` 与 `courseMap` 后，若命中取消或换话题立即 `clearClarification(session.id)` 落盘消耗旧待办，同时保留本轮内存拦截能力 |
| [CORE-HANDOFF.md](file:///c:/Users/21715/Desktop/learningosNext/docs/requests/personal-agent/CORE-HANDOFF.md) | 补充第 5.4 节第四轮跨课绑定与待澄清状态机语义说明；明确公共类型导出与 `StudyToolEvent` 事件结构无变化 |
| [agent.test.ts](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent.test.ts) | 在 `A21` 后、`A19` 前新增 `A22 (rework4)`：覆盖切换标点、交换课程名、多种背景陈述与自然分句正例，以及 `make_card`、`save_note`、`search` 取消/换话题/下一轮不恢复/取消后明确新委托全路径测试 |

### 新增/调整拦截与澄清文案（均已兼容 `src/components/agent/toolEvents.ts`）

- **拒绝/取消类**（全部命中现有 `REJECTED_RE`：`/已按你的要求|已拦截|已阻止/`）：
  - `已按你的要求取消待确认操作，宿主已拦截本次写入并保留原状。`
  - `已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。`
  - `已按你的要求取消保存到「<课程名>」。`
  - `所选课程不在待确认候选范围内，已阻止写入。`
  - `所选课程不在待确认候选范围内，已阻止跨课外发。`
  - `当前提问已转向其他话题或未确认对照该课程，宿主已阻止跨课程外发。`
  - `未检测到有效确认内容，宿主已拦截原待确认操作。`
- **待确认澄清类**（全部命中现有 `CLARIFY_RE`：`/请先向学生确认|请向学生具体确认/`）：
  - `目标课程不明确（<课程列表>），请先向学生确认要保存到哪一门课程。`
  - `尚未确认具体对照哪一门课（<课程列表>），宿主已拦截外发。请向学生具体确认课程名称。`

---

## 四、给 DeepSeek 三窗口（A / B / C）的联调提示

1. 公共契约（`src/lib/types.ts`、`src/lib/index.ts`、`StudyToolEvent`）无变更，无需新增前端确认弹窗或前端判权逻辑。
2. 窗口 A 检查上述拦截与澄清文案均已命中 `toolEvents.ts` 现有 `REJECTED_RE` / `CLARIFY_RE` 后，若无需修改 `toolEvents.ts` 可直接落 `docs/reports/personal-agent-rework4-DeepSeek/STATUS.md`（`ui-frozen: yes`）并开始专项走查与 W8 验证，同时窗口 B / C 可据此启动 W1–W4 与 W5–W7 回归。

---

## 五、剩余限制

1. **规则式中文语义边界**：宿主不增加额外每轮模型分类调用，仍通过词法/句法规则提供确定性授权红线；在极端省略且把背景句与新请求强行混在同一无标点长句中的口语场景下，宿主倾向保守拒绝，可通过补充明确动作指向词或发起一次确认恢复流畅执行。
2. **模拟与环境范围**：本轮核心与独立测试全部基于隔离 IndexedDB 与模拟模型端点执行，未使用真实密钥、真实个人学习数据，未在安装版 Tauri 与内置 WebView2 下执行真实联网回归。
