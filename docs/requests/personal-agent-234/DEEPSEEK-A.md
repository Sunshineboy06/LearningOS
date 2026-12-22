# DeepSeek A · 课堂、备考、浏览器界面与跨模块联调

直接开发。先读 AGENTS.md、docs/requests/personal-agent-234/PLAN.md、第一阶段 UI-HANDOFF.md 和 docs/reports/navigation-commit-Codex.md。按 PLAN 保护已有工作并记录基线。

你独占 CompanionPanel、src/components/agent/**、新建 src/components/study-browser/**、BookBrowser、课程与备考资料入口、LessonView、ExamPrepView、ExamPractice 和对应测试。D1 仅复测今天、书架和复习分流；有问题先报告准确位置，不改 B/C 或全局路由。UI 只通过公共入口调用核心。

1. 先在同目录 UI-HANDOFF.md 冻结 P01 的题集、预期和评分口径，至少 18 条、6 条多轮，与 B 分配英语样例。先用组件夹具实现，按 CORE-HANDOFF.md、BROWSER-HANDOFF.md 逐项换成真实接口。
2. 优化课堂讲解、证明、改稿差异、来源定位、草稿及部分成功。保持自由输入和连续追问。跨模块卡片核验真实 ID，可进入指定任务并恢复原上下文。用英语交接入口调用 B，不改 EnglishView。
3. 配合 Codex 实现网页浏览操控、域名与范围提示、前进后退、停止、摘录与出处预览、下载确认和课程归属。保留原找书入口与本地导入。不要把不可信网页 HTML 放进主页面。无桌面能力时提供手动入口。核验模型误调、用户拒绝、取消一步、跨域与旧回调时的实际数据。
4. 主测 P01–P09 学生路径、D1 和原 W1–W9、WA1–WA3、WR5。独立复核 C 的断网与升级中断。按不同桌面视口及 125% 缩放保留证据。真实模型、模拟端点、真实桌面分别标注。

运行 PLAN 的三条命令，交付 docs/reports/personal-agent-234-DeepSeek-A.md 和同名证据目录。缺少授权或环境时继续完成独立部分，写明未验证步骤。不改核心、依赖、B/C 文件或 Git 状态。
