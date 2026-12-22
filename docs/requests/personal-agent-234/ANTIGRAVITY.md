# Antigravity · 统一 Agent 核心与英语 Coach

请直接实施 LearningOS 第二与第四阶段核心，并对接第三阶段。先读 AGENTS.md、docs/requests/personal-agent-234/PLAN.md、docs/reports/english-joint-acceptance-Codex.md 和第一阶段 CORE-HANDOFF.md。保留当前未提交英语与词典代码。按 PLAN 约定并行，不等待其他窗口交完整功能。

你独占 src/lib/agent/**、chat-store.ts、study-agent.ts、study-ai.ts、英语 Coach 核心、相关领域接口和测试、必要的评测脚本，以及 src/lib/types.ts 与 src/lib/index.ts 的兼容性增量。保留已有公共导出，不改契约守卫。Codex 独占桌面和浏览器桥，C 独占词典及数据，A/B 负责界面。不要改他们的文件。

1. 先写同目录 CORE-HANDOFF.md。给 A/B 事件、真实记录定位、收藏提案、材料版本、播放范围、待判状态、错误和取消示例。根据 BROWSER-HANDOFF.md 和 DICT-HANDOFF.md 逐个接入公共导出，记录已就绪与模拟项。
2. 修复 A1–A5。表达收藏需真实确认且不能重放。事务内核对任务、材料、版本和题组。无效判题不计成绩，重试只记一次。题数、题型、选项、答案、证据与长段坐标严格验证。与 B 约定实际播放范围，出题到提示、判题和原文证据始终限定该范围。先复现旧问题再加正反回归。
3. 按 P01–P03、P07–P08 完成模型调用与用量测量、模拟重放、个人笔记检索、所选片段转英语 Coach、指定日期计划和受控浏览工具。复用已有八个工具及领域服务，按请求组合，无固定分类调用。网页读取、向模型提供资料和写入分别判权。用户可只取消其中一步。核心不得用模型动作作为授权证明。
4. 与 A 冻结问题集和统计口径，与 B 复核 J01–J04，与 C 核对词典降级与兼容。真实模型仅在用户明确同意端点及用量后启用；不得从本地环境文件提取密钥。未获授权时落实可用评测入口与离线验证。

按 PLAN 执行仓库命令并复跑第一阶段七份独立配置。交付 docs/reports/personal-agent-234-Antigravity.md 和同名证据目录，列出每个场景的真实状态、未验项与复现方法。不要开发 Tauri 窗口、重建词典、修改 UI、安装依赖或操作 Git 暂存提交。
