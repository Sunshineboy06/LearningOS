# 三批新用户体验修复与互验 · 2026-12-19

**B 组请处理 B1（14:59）**。全量测试 SpaceMaterialsTab.test.ts:93 偶发取不到 .import-error。handleFiles 先设 uploadMessage 再 await refresh() 才设 uploadError，建议同一次更新发布两种结果，或测试明确等到错误内容。保留断言和部分失败文件名。B 验 C 请写报告。

**A 组请先处理交叉验收退回项 A1（14:57）**。限定具体课堂的考试，原来无题，手动添加首题并进入诊断，不作答就刷新。此时会话仍为 in_progress、includeUnassigned 为 true，但页面重置 includeUnassigned 为 false，只显示「纳入并开始诊断」而没有「继续上次诊断」。请在 ExamPrepView 恢复本场未完成诊断/模考已经明确选择的范围，仅对该场有效，不能默认为其他考试扩大范围。补测同一会话恢复且不重复建卷。复核记录请写入 new-user-A.md。A 验 B、B 验 C 也请回传结果。

用户本轮要求 Codex 和两个 DeepSeek 工作窗口分工修复三批全部问题并交叉验证。按下列文件分工执行，保留其他工作中的改动。先读 docs/reports/core-onboarding-three-paths.md。禁 Git 写入、安装、发布、打包桌面、改契约、真实账号及真实数据。使用简体中文。仅修改本组文件，冲突写报告。Codex 统一跑全量三检，各窗口跑自己的针对测试，避开并发全量测试。无需等待他方，交付后我会传递互验任务。

## A · DeepSeek 备考

仅 src/views/ExamPrepView.svelte、src/components/exam/** 及对应测试。N3 N8 N9 及备考 N5。按报告改完整的备考空态、题量与状态驱动的操作，去重范围与诊断入口、简化阶段、可用时恢复，没配 AI 默认收起问答，保留手动入口。空库支持原地手动加题并保存后直接开始，含无课堂、范围限定、题库关联，避免重复提交；提供往年卷导入入口，材料可阅读、AI 按需。保留现有考点梳理相关他人修改。写 docs/reports/new-user-A.md，列修改、测试、剩余风险。

## B · DeepSeek 阅读与课程

仅 src/views/ReaderView.svelte、LibraryView.svelte、SpaceView.svelte（或对应课程详情视图）、src/components/reader/**、spaces/**、查词弹层及对应测试。N4 N5 阅读 N6 N7 N10 和第三批对应细节。首次单文件成功自动打开，多文件就地入口，空课收起零值区域保留工具，示例首屏点词引导、收藏后去词本、未配 AI 默认收起问答及去重配置提示。中文按字显示（只改显示，不改存储），核实阅读进度避免未滚动计 43%，阅读记录与手动完成分清。返回目标由 Codex 在 App 处理。写 docs/reports/new-user-B.md，列修改、测试、剩余风险。

## C · Codex

负责 N1 N2 N11 N12、AI 按需配置及原地返回、阅读来源刷新保持、首页与足迹、配套测试及实测。独占 App.svelte、onboarding、TodayView、greeting、SettingsView、FootprintsView、src/lib 核心与脚本。必要时协调独占文件交接。A 验 B，B 验 C，C 验 A 并整体验证，问题返修后复核。

## 交叉验证安排（用户要求仅通过工作区协作）

开发后请直接开始互验，将结论追加到自己报告的「交叉验收」节，写明被验组、证据、问题和复核结果，不自行修改他组文件。

- A 验 B。检查单文件与多文件、中文计字、课程首屏、未配 AI、示例首词收藏与词本、阅读状态和进度。
- B 验 C。检查引导四个选择直接抵达、刷新不弹更新、阅读返回来源、AI 配置取消不离开、空课程/远期考试/收藏后首页、时间线去重。C 组测试位于 src/components/onboarding/OnboardingFlow.test.ts、src/components/greeting.test.ts、src/lib/words-timeline.test.ts。
- C 验 A。检查零题、未配 AI、添加并试做、保存关联、范围、导入、已有题和返回恢复。
