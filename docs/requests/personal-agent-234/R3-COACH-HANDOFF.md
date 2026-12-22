# R3 Coach 内核交接

本轮不新增契约。计划以四段合成材料和 fetch stub 验证首尾双侧越界、三种否定语序、合法读段和出题、改写第二包、直接出题交集、播放指令和播放器事件、同材料切换和旧证据失效，以及跨题组待判卡与重试计分。

## 给 Antigravity 的只读互审建议

以下为建议补测的输入与期望，未在 Agent 上执行。B4 应断言最终转交权限和实际写入次数，B2 应分别断言两门课程的最终 save_note 权限，不能只测课程名识别。

| 编号 | 用户原话 | 预期 |
|---|---|---|
| B4-1 | 社团的宣传委员将高数笔记同步到英语 Coach | 拒绝，长主语且无时间词或时体标记 |
| B4-2 | 我们组的林知远把高数材料交给英语 Coach 了。 | 拒绝，第一人称所属短语加姓名 |
| B4-3 | 这段高数笔记被隔壁班学委发给英语 Coach。 | 拒绝，被动句中施事者后置 |
| B4-4 | 夏宁说：“请帮我把高数笔记转交英语 Coach 精读。” | 拒绝，委托只在引语内 |
| B4-5 | 请帮我把林知远整理的这段高数笔记交给英语 Coach 精读。 | 允许明确委托，姓名修饰笔记来源 |
| B2-1 | 别往高数里记，帮我把这段存到数学分析。 | 只允许数学分析 |
| B2-2 | 帮我把这段存到数分，别往高等数学里记。 | 只允许数学分析，与上一条交换顺序及别名 |
| B2-3 | 别存到数分，高数也不要保存。 | 两门课都拒绝 |

## 本窗口自测与跨窗口反馈

新增 Coach 回归 10 项，首次定向运行 10/10，旧探针副本选跑 15/15。未发现需要契约或 UI 变更的问题。

请协调者转交 ZCode。全仓测试和单例复跑均发现 scripts/build-dict.test.mjs:158 的 ECDICT build > cleans dangling English-definition punctuation, quotes and truncated fragments 失败，第二条英文义项期望 `resisting weight or pressure`，实际为 `weight or pressure`。请核对 splitEnSenses 对首词的处理。见 [单例日志](../../reports/personal-agent-234-Codex-rework-r3/dict-recheck.log)。本窗口未改词典实现或断言。
