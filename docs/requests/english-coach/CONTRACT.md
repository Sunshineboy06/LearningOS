# 英语 Coach 工作台上下文接口申请

> 执行更新：遵循[联合交付总任务](../english-joint.md)。本文的首轮范围仅是起点，原有分阶段等待、先验收再扩展的安排取消。所有阶段连续开发并联调，两个项目最后一次联合验收。

**状态为待协调者决定。** 当前 sendEnglishCoachMessage(sessionId, text) 无法传递实时选区或播放位置。建议仅增加可选第三参数，保留旧调用和返回类型。由公共契约负责人确认后同步 types.ts、index.ts 及增量契约测试。两位实现者不自行修改这些文件。

```ts
interface EnglishCoachTurnContext {
  taskId: string
  materialId: string | null
  focus?:
    | { source: 'material'; blockIndex: number; start?: number; end?: number }
    | { source: 'draft'; start: number; end: number; updatedAt: number }
  playback?: { blockIndex: number; playing: boolean }
}

function sendEnglishCoachMessage(
  sessionId: string,
  text: string,
  context?: EnglishCoachTurnContext
): Promise<EnglishCoachTurnResult>
```

- 坐标从 0 起，文本偏移按 JavaScript UTF-16，区间左闭右开。材料按原始 blocks 索引定位，播放列表有过滤或拆分时须映回原块。草稿偏移以刚保存的完整内容为准，起止相同表示光标。
- 例子为正在听 B 文第二块，用户问“刚才为什么转折”。界面传当前任务、B 的标识和 playback.blockIndex = 1，核心从原材料取该块和必要邻文。若提到“最后一句”，优先执行明确范围。选区与播放同时存在时，无明确指定优先选区。
- 核心校验会话、任务、材料、草稿版本和偏移，失效时不能拿另一份材料代替。播放中的明确停止由工作台立即执行，混合消息继续处理教学部分。未执行的动作不报成功。无需把草稿副本、完整播放记录或音频放入消息历史。
- 尚未批准时继续使用两参数调用。已保存草稿、文章指定段落、恢复逻辑、播放器独立测试可先做。选区与播放位置跨层联调列为待验。后续评分、题目对象与多工具调用另行决定。
