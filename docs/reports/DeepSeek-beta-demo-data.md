# Beta 模拟课程与模拟测试数据（2026-12-19，DeepSeek）

按用户要求为 Beta 版准备充足模拟测试内容（模拟课程、课程材料、课堂记录等），避免大量页面因没有数据而无法测试。仅 Beta 构建生效，正式版不受影响；未重新打包（按用户要求先累计修改）。

## 实现

- 新增 `src/lib/beta-demo.ts`：`ensureBetaDemoData()`（仅 `isBetaBuild()` 且未写入 marker `beta-demo-seeded-v1` 时执行）与内部 `seedBetaDemoData()`；使用固定 `demo-*` ID，在单个 Dexie 事务中原子写入并幂等；保留用户已有数据（只新增/更新 demo ID，不删除用户数据）。
- `src/lib/articles.ts`：Beta 分支 `ensureSampleArticle()` 在示例 PDF 之后调用 `ensureBetaDemoData()`；非 Beta 构建与普通用户完全无影响。
- 写入完成后触发各模块变更信号并调用 `generateExamSheet(..., { useAi: false })` 生成本地备考复习单；补充英文文章后尝试通过词典查询保存 5 个生词。

## 模拟数据内容

- **3 门课程**：数学分析（模拟，已星标）、线性代数（模拟）、概率论与数理统计（模拟），含描述、目标分与近期考试日期。
- **11 份课程/阅读材料**（另由本地备考生成 1 份考点梳理材料）：教材精读、课件、习题（含参考答案）、复习提纲；每份 2–4 页，共 34 个内容页；含学习状态（未开始/学习中/已完成）、进度与上次页码；英文示例文章 `The Quiet Discipline of Daily Review`（3 页）。
- **8 节课**：覆盖 `live`（今天第4讲）、`pending`（有 AI 草稿、待核对）、`organized`（已有确认笔记）状态，带课堂笔记/草稿 Markdown（含 LaTeX）。
- **12 个课堂附件**：8 张由 Canvas 现场绘制的黑板板书 PNG（含识别 Markdown、部分低置信度标注、已核对/未核对两种状态）+ 4 份课堂文字转写。
- **11 条课堂标记**：`important` / `revisit` / `confused`，含已解决与未解决。
- **16 个知识点**（数学分析 6、线性代数 5、概率 5；含父子层级、不同掌握度与作答次数）。
- **11 个学习任务**：今天到期、已逾期、未排期、已完成、进行中等状态。
- **14 道题库题目**：单选、判断、填空、简答，绑定课堂与知识点；**4 道错题**（open / reviewing）。
- **3 场考试计划 + 4 份本地复习单**（期中/随堂测验/期末，含范围、讲次、知识点、参考材料）；数学分析已有一份已交卷模拟考试（18/30）与一份已完成诊断（正确率 60%，含薄弱点）；备考练习概览可直接显示题目数、诊断、模拟与错题。
- **7 张知识闪卡**（含已到期与未来到期、不同 SRS 状态）、**2 条阅读摘录**、**4 篇知识笔记**（含双向链接）、**4 条学习记忆**（confirmed + candidate）、**6 条问题记录**（待验证/懂了/能独立做对、不同卡点类型）、**15 条历史时间线与事件**、1 条英语精听进度、5 个保存的生词。
- 所有名称带「（模拟）」标识，方便辨认和清理。

## 验证

- `npm run check`：0 errors / 0 warnings。
- `npx vitest run src/lib/beta-demo.test.ts`：2 项通过（种子完整且幂等、保留已有用户课程）。
- `npm test`：115 个文件 / 900 项全部通过（包含其他并行改动）。
- Beta 模式开发服务器 + 无头 Chrome 实测：首次加载自动写入 marker；实际计数为 spaces 3、articleSummaries 14、materialPages 34、lessons 8、lessonAssets 12（8 张板书 PNG + 4 份转写）、lessonMarks 11、knowledgePoints 16、studyTasks 11、questionBank 14、wrongQuestions 4、exams 1、diagnosticSessions 1、flashcards 7、captures 2、knowledgeNotes 4、memories 4、inquiries 6、examPlans 3、examSheets 4、timelineEvents 15；课程列表/课程详情/资料页/足迹/背单词均正常显示模拟数据，保存生词 5 个。

## 未做 / 注意

- 未重新打包 Beta；当前已安装 Beta 仍是上一版构建，下次统一构建安装后首次启动会自动写入模拟数据。
- 模拟数据只在 Beta 构建写入；正式版不会出现。写入一次后按 marker 跳过，删除模拟课程后不会再次自动补回。
- 未提交 git。
