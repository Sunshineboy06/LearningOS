# DeepSeek B · 英语 Coach 与听力练习

直接开发。先读 AGENTS.md、docs/requests/personal-agent-234/PLAN.md、docs/reports/english-joint-acceptance-Codex.md 和 docs/requests/english-joint.md。按 PLAN 保护原工作区。

你独占 src/views/EnglishView.svelte、src/components/english/coach/**、ExpressionsPane 及英语 Coach 对应界面测试。词典和背词页属于 C。不要改伴学、核心、桌面、缓存或公共接口。用公共入口接入 Antigravity，给 A 提供进入指定英语任务和返回的约定。

1. 先写 COACH-HANDOFF.md，列明待确认表达、出题状态、材料身份和听力区间。用隔离夹具复现 A1–A5，再按 CORE-HANDOFF.md 接入实际接口。
2. A1 在指定会话与提案上确认或拒绝，验证重复确认与取消。A2 在 A 的题目迟到前切到 B，数据库和界面均不得回退。A3 展示待判与重试，核对成绩分母。A4 对缺题、题型不符、虚构引文和长段证据如实展示并可定位。
3. A5 主责实际播放范围。末两段盲听、重播一句、六级出题、提示、作答、原文证据全程检查请求，首段标记不得出现。换材料清空旧状态。分别测试文字取消和停止。
4. 完成 J01–J04，含跨课选段精读、口语评分可用与不可用、翻译与写作切换恢复。无设备或评分包不伪造结果。配合 A 的问题集，独立核查 C 的 A6/A7，使用预先记录的抽样规则，保存名单、证据和争议，不修改被检查的数据。

运行 PLAN 的三条命令，交付 docs/reports/personal-agent-234-DeepSeek-B.md 和同名证据目录。区分模拟模型、真实核心、真实模型和实际设备，不改旧证据或 Git 状态。
