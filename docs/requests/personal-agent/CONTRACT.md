# 并行接口约定

这是待落地的增量契约。已有 sendChatMessageStream、onDelta、onTaskProgress、AbortSignal、examSheetId、outlineId 和 onOpenOutline 保持兼容。界面只经 src/lib/index.ts 获取功能与类型。Antigravity 独写核心和下述最小公共增量，DeepSeek 独写呈现。禁止双方各自解析模型命令。

## 先交付的类型

~~~ts
type StudyTool = 'search' | 'inquiries' | 'save_note' | 'make_card'
  | 'outline' | 'exam_overview' | 'drill' | 'questions'

type StudyResult =
  | { kind: 'note' | 'card' | 'outline'; id: string; label: string }
  | { kind: 'practice'; planId: string; questionIds: string[]; label: string }
  | { kind: 'evidence'; count: number; label: string }

type StudyToolEvent =
  | { callId: string; tool: StudyTool; state: 'running' }
  | { callId: string; tool: StudyTool; state: 'done'; result: StudyResult }
  | { callId: string; tool: StudyTool; state: 'failed' | 'cancelled'; message: string }
~~~

- 在 SendChatMessageStreamParams 增加可选 onToolEvent?: (event: StudyToolEvent) => void。在 ChatMessage 增加可选 studyResults?: StudyResult[]。类型从公共入口导出。此处字段、名称与语义为本轮约定，禁止修改旧必填项和 contract.test.ts。已有类型、同名冲突或缺公共读取接口时，先在 CORE-HANDOFF.md 列明最小变更，让两边同步。
- UI 只把运行事件当临时进度，完成后用已持久化的真实结果显示。旧 examSheetId 可回退显示，不能重复两张卡。点击重新解析目标，已删、跨账户或不可读时提示失效。label 是简短纯文本。不能传 URL、HTML、可执行代码、任意路由、原始异常、密钥或模型思维过程。
- 普通回答保持原流式输出和引用。没有工具动作时不必发事件。临时出题由对话展示，不调用会写库的出题接口，不存练习结果卡。明确存题时才能返回 practice 和真实题目 ID。证据沿用 citations，不能把没有命中的章节写成已查到。
- callId 由应用生成，运行态对应一个终态。写入请求需独立的稳定去重依据，关联原用户消息、动作和目标；重试同一已提交操作复用结果，用户主动“再来一版”是新请求。重试、刷新、撤回、软删除和取消时以实际提交状态为准。每轮补查上限沿用 3 次，其他动作也须有轮次、数量和取消限制。
- 来源与目标分离。模型只表达查询、意图和内容约束。宿主按用户上下文解析目标，校验对象与归属；不可接受模型自报的身份、许可、文件路径或任意 ID。先校验再执行，写入前复核。完成多个动作后如部分失败，保留成功结果且明确未完成部分。
- 可直接使用的夹具顺序：search running → evidence done → save_note running → note done；questions running → failed；旧消息只有 examSheetId。仅供测试，生产必须接真实实现。
