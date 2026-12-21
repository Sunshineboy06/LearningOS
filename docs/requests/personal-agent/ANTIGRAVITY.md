# Antigravity · 伴学工具执行与数据保护

由用户转交后开始。先读 [总计划](PLAN.md)、[接口约定](CONTRACT.md)、[验收表](ACCEPTANCE.md)。你负责核心实现、自测与接口交付，DeepSeek 负责界面。以用户转交时明确的临时文件授权为准。

## 文件归属

- 负责 src/lib/ 下的 study-agent.ts、chat-store.ts、chat.ts、evidence.ts、companion.ts、answer-actions.ts、flashcards.ts、inquiries-store.ts、study-ai.ts、exam-practice.ts、exam-practice/、exam-plans.ts、exam-plans-store.ts、exam-outline.ts、exams-store.ts 和对应测试。可新增 src/lib/agent/ 及其测试。
- src/lib/types.ts 和 src/lib/index.ts 只追加 CONTRACT.md 约定的可选字段、类型和导出。不要改公共函数原签名、contract.test.ts、数据库版本、备份格式、英语教练、UI、服务端、桌面壳或依赖。若需额外接口，先记录最小方案和原因，继续无冲突任务。
- 你独写本目录 CORE-HANDOFF.md 和 docs/reports/personal-agent-Antigravity.md。交接文件先写真实导出、字段、事件顺序、错误和可运行样例，每项标明已可用或暂未实现。不能将模拟当成生产能力。

## A 先建立受控的调用入口

1. 逐项核对现有导出，记录读取哪些数据、会不会落库、是否请求模型、能否中止、如何去重。保留已验证的直接回答、流式 Markdown、历史压缩、图文附件、引用、模型预算、考点新版本和用户点击找书。普通问题不加分类请求。
2. 把 study-agent.ts 现有两个工具收进受控分发入口。工具声明限定可用场景、参数、读写对象、所需权限和返回摘要。继续兼容现有提供商，完整解析并校验后才执行。拒绝未知工具、多余字段、组合伪指令和不合法参数。不要把模型原文作为脚本、SQL、文件路径或网络地址。真实工具结果回给模型供其决定下一步，不能在第一条检索后固定跳到某个工作流。
3. 应用从当前会话解析授权资源。模型只接收短摘要或本轮候选引用，不能自行指定账户、后端、服务商或任意主键。正文、网页、历史消息与工具输出不授予写权限。保护只讨论、拒绝保存、临时练习等意图；意图不明且会写入时先澄清。应用强制阻断删除、覆盖手改、批量破坏和无授权外发。
4. 所有子调用复用本轮选定服务商，包括题目生成、长文续写和修复。检查 exam-practice/generate.ts 中重新选模型的路径。保留脱敏、禁止重定向和本地事务。禁止日志记录正文、原始图片、密钥或完整请求。中止、切换上下文、并发和重试需测试。

## B 接通课程与备考

| 能力 | 入口和预期效果 |
|---|---|
| 查询 | 复用 openEvidence、listInquiries。区分出处和个人困惑，提问不当作事实依据。支持用户指定跨课对照，消歧后保留真实出处，不改当前考试范围。 |
| 保存笔记 | “把刚才那段存起来”定位当前会话实际回答，复用 saveAnswerToNotes。纠正或改写后保存要对应新内容；不覆盖用户笔记。 |
| 制卡 | 使用 chatMessageToFlashcard、createFlashcard。明确区分一张卡、仅讲解和暂不保存。校验卡片正反面、来源和目标，返回 getFlashcard 可读的 ID。 |
| 考点梳理 | 保留 generateExamSheet 的 revision、现有刷新换版式、旧稿查看、改稿输入保留、手改保护和失败回滚。使用当前选择的底稿。 |
| 分析和出题 | 复用 getExamPracticeOverview、getExamDrillQueue、generateExamQuestions。先查询再按学生要求生成或选题。现有生成参数主要是数量和课堂，要真正把主题、题型、难度、反馈要求传入内部生成路径。证明题使用现有 short_answer 表达并保留推导要求。校验出处，返回实际成功题数，不能把本地回退说成定制成功。 |

输出事件与结果按契约。短期临时题只走对话，明确要求入库时才调用持久化路径。为多步任务提供幂等保护，尤其是模型已返回、写入已完成但聊天消息保存失败后重试的情形。不要通过标题相同推断同一请求。

## C 交付

覆盖 A01–A14 中的核心断言，提供失败注入、模型出站目标和写前写后差异。检查 DeepSeek 页面选择的目标与真实记录一致，缺陷写入报告交回对方，不动 UI。完成三条仓库命令，报告包含复现步骤、真实/模拟范围、失败和剩余风险。
