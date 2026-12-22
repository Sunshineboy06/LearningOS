# 转交 zcode：Ice 桌面交互 · 核心层提示词

把下面整段发给 zcode 即可。

---

你在 Learning OS 仓库 `C:\Users\21715\Desktop\learningosNext` 负责 Ice 桌面交互改造的**核心层**。当前基线提交
`74a8a0e`；Claude 正在并行做 Tauri 两窗口与桌宠前端，请不要改其他文件、不要执行任何会改变 git 状态的命令。

## 只能修改

- `src/lib/chat-store.ts`
- 新增核心测试文件（例如 `src/lib/chat-turn.test.ts`）

**不要修改**：`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/chat.ts`、`src/components/**`、`src/views/**`、
`src-tauri/**`、`package.json`、`vite.config.ts`。不要 `git add` / `git commit`。

契约类型已在 `src/lib/types.ts` 中定义，`src/lib/index.ts` 会自动导出：

```ts
type ChatOrigin = 'ice' | 'companion' | 'reader';
interface ChatContextSnapshot {
  route: string; title: string; spaceId?: string; lessonId?: string;
  examPlanId?: string; articleId?: string; page?: number; selection?: string;
}
type ChatTurnStatus = 'complete' | 'cancelled' | 'failed';
// ChatSession.origin? / originContext?
// ChatMessage.turnId? / status? / contextSnapshot?
```

## 任务

1. **会话来源与历史过滤**
   - `CreateChatSessionInput` 增加 `origin?: ChatOrigin`、`originContext?: ChatContextSnapshot`；`createChatSession`
     写入 `ChatSession`。
   - `createChatSubSession` 从父会话继承可选的 `origin` / `originContext`。
   - `ListChatSessionsFilter` 增加 `lessonId?: string`、`examPlanId?: string`、`origin?: ChatOrigin`；
     `listChatSessions` 对传入的这些字段做精确过滤，默认仍排除 `parentSessionId` 子会话，排序保持 `updatedAt` 倒序。
   - 没有 lesson/exam/article 的 Ice 直连会话也能按 `origin` + `originContext` 通过 `listChatSessions` / `getChatSession`
     恢复，不要把其他范围的会话混进来。

2. **稳定轮次、上下文快照与状态**
   - `SendChatMessageStreamParams` 增加 `turnId?: string` 与 `contextSnapshot?: ChatContextSnapshot`。
   - 一次发送解析出稳定 `turnId = params.turnId?.trim() || crypto.randomUUID()`；user 消息与 assistant 消息都保存同一个
     `turnId`；发送时的 `contextSnapshot` 保存到 user 消息。
   - 正常完成的 assistant 消息写 `status: 'complete'`。
   - 现有 `onDelta(_delta, full)` 仍为唯一正文来源；不要 delta/full 双写。

3. **停止/失败保留部分正文**
   - 包裹所有路径的 `onDelta`（Ice 分支、study-agent 分支、直接回答分支），同时记住最新的完整正文 `full`。
   - 用户中止（`AbortError` / `signal.aborted`）且已经产生非空部分正文、user 消息已落库、assistant 尚未落库时：
     保存一条 assistant 部分消息，`content` 为已生成正文，`status: 'cancelled'`，沿用同一 `turnId`；
     仍向调用方抛出原始 abort 错误（现有测试期望 `rejects.toMatchObject({ code: 'aborted' })`）。
   - 生成失败（网络/模型错误）且有非空部分正文时同理保存 `status: 'failed'`，不要吞掉原始错误。
   - 部分正文保存失败不能让原始错误被掩盖（`try/catch` 包住辅助保存，重抛原错误）；正常完成路径只保存一条 assistant，
     不能重复保存。
   - 同一会话中若再次收到相同 `turnId` 的重试请求，不要重复插入 user 消息（复用已有 user 消息）；已有相同 `turnId` 的
     assistant 也按更新/复用处理，不产生重复消息。既有工具写入幂等（`turnKey` / 现有逻辑）不得因重试重复执行。
   - 现有 `chatChanged` / `timelineChanged` 事件语义与工具结果、`examSheetId`、`citations`、`studyResults`、清理 clarification
     等逻辑保持。

4. **测试**
   - 新增核心测试至少覆盖：
     - `createChatSession` 写入 `origin/originContext`；`listChatSessions` 按 `lessonId/examPlanId/origin` 过滤；
       `createChatSubSession` 继承来源。
     - 正常发送后 user/assistant 共用 `turnId`、user 带 `contextSnapshot`、assistant `status: 'complete'`。
     - 中途 abort 有部分正文：抛 aborted、保存部分 assistant、`status: 'cancelled'`、同 `turnId`、无重复 user。
     - 生成失败有部分正文：保存 `status: 'failed'`、仍抛原错误；没有部分正文时不额外保存 assistant。
     - 重试不重复 user / assistant，不重复工具写入（可复用现有 mock 工具测试）。
   - 必须保持现有 `src/lib/chat-v1.test.ts`、`src/lib/agent/agent.test.ts`、
     `src/lib/agent/agent-phase234.test.ts`、`src/lib/chat-context-compression.test.ts`、`src/lib/chat.test.ts`、
     `src/lib/chat-withdraw.test.ts` 通过。
   - 完成后运行 `npm run check`、至少跑上述相关 vitest，最好跑完整 `npm test`。

## 交付

不要提交 git。完成后报告：改动的文件、每条需求如何实现、测试命令和精确结果、仍存在的问题。
