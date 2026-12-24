# Ice 中断上下文保留（2026-12-24）

## 目标
分析发现长任务被停止后，下一轮只剩可见文本，已完成的工具读取和写入全部丢失，导致重复读取（本例多花约 130 秒）。本次实现：Ice 轮次被中断/失败时保存已完成的只读结果与写入摘要；同一会话下一条消息自动接回上下文继续，成功后清理。

## 改动文件
- `src/lib/ice/resume.ts`（新增）：续跑检查点读写与上下文构建。
  - 存储：`db.metadata`，键 `lo:v2:ice-resume:<sessionId>`（`internalPrefix` 本地键，不进备份/同步）。
  - 只保存 `done/error` 步骤：只读成功结果保留为原生 `assistant tool_calls` + `tool` 消息回放；写操作/失败步骤只保留一条简短文字摘要（不含写入正文）。
  - 预算：按模型上下文窗口的 20% 裁剪（3k~24k tokens），超限时先压缩较早读取结果、再省略更早步骤；TTL 60 分钟。
  - 同一任务连续中断时合并步骤（相同工具与参数去重）；最多保留 24 条读取、单条结果 60k 字符、总计 180k 字符。
- `src/lib/chat-store.ts`：
  - 构建上下文前读取并校验检查点（须匹配当前会话且对应当前/最近一次用户轮的 `turnId`），将回放消息插在历史之后、新用户输入之前，并在新用户输入后附宿主提示；把续跑 token 计入压缩阈值、硬上限与 `onContextUsedTokens`。
  - `runBoundIceTurn` 返回 `!ok` 或已中止且有步骤时保存检查点；Ice 轮次成功落库时在同一事务内清除。
  - 删除会话、撤回消息时同时清除检查点。
- `src/lib/ice/resume.test.ts`（新增）：3 个用例。

## 行为
- 停止后发送下一条消息（或重试同一条消息）：模型能看到上一轮已执行的只读工具调用与真实结果，无需重复读取；写入步骤以摘要提示，避免重复写入。
- 正常完成的轮次、撤回消息、删除会话后不会残留续跑上下文；超过 60 分钟自动失效。
- 若下一轮再次中断，会保留此前已保存的步骤并在后续继续合并。

## 已验证
- `node scripts/dev.mjs test src/lib/ice/resume.test.ts`：1 file / 3 tests passed。
- `node scripts/dev.mjs test src/lib/ice/runtime.test.ts src/lib/chat-turn.test.ts src/lib/chat-withdraw.test.ts src/lib/chat-context-compression.test.ts src/lib/ice/file-workflow.test.ts`：5 files / 59 tests passed。
- `npm run check`：1703 files，0 errors，0 warnings。

## 未验证 / 说明
- 未在真实桌面窗口用真实模型手工复现「停止 → 追问」全流程；当前以模拟 fetch 的集成测试覆盖。
- 未运行全量 `npm test` 与 `npm run build`（日常开发流程按需执行）。
- 续跑上下文是本地元数据，只在本机同一会话有效；不持久化到备份/云同步。
- 保留了工作区中他人未提交的 `src/lib/ice/turn.ts`、`src/lib/ice/runtime.test.ts` 等改动，未触碰。
