# UI-V1 报告（协调 + 前端，Claude）

日期：2026-12-16。对照 `docs/design/vision.md`，与 Codex 的 core-V1 并行完成。

## 做了什么

### 契约（协调者文件）
- `src/lib/types.ts` 新增 Vision V1 全部类型（思考模式、模型分层、课堂/素材/标记、问题/洞察/成长、知识库、备考、今日摘要、英语四件套、数据后端）。
- `src/lib/index.ts` 增加对应导出；`contract.test.ts` 加入新函数名与一条 V1 往返测试。
- 写给 Codex 的任务：`docs/tasks/core-V1.md`、`docs/tasks/core-V2.md`；`AGENTS.md` 改为两人分工表。

### 导航与路由（`App.svelte`）
- 五大空间：今天 / 课程 / 英语 / 备考 / 足迹；复习、检索、文档转换降为「随手」区；设置保持低调。
- 子导航：英语（书架、发现、词本、训练），足迹（我的问题、洞察与成长、知识库、时间线、统计）。
- 新路由：`/lessons/<id>`、`/english?tab=`、`/exam`、`/exam?new`、`/exam/<id>`、`/footprints?tab=&inquiry=`、`/footprints/notes/<id>`；全部懒加载。
- 手机底栏 6 列（五个空间 + 更多）。

### 新页面与组件
| 位置 | 内容 |
|---|---|
| `views/LessonView.svelte` + `components/spaces/LessonsTab.svelte` | 课程下的「课堂」页签；课堂工作区：课中标记（回头再看/没听懂/重点）、课后素材拖放上传（SHA-256 去重提示）、板书对照（原图 ↔ 可编辑识别结果，低置信度片段高亮，Markdown+LaTeX 预览，核对无误）、合流整理笔记（流式草稿 → 确认）、右侧 AI 伴学 |
| `views/FootprintsView.svelte` + `components/footprints/*` | 我的问题（课程/状态/卡点/搜索筛选、展开看当时回答、懂了/能独立做对、手动或 AI 判断卡点、回到来源）；洞察与成长（证据不足时保持安静、按需生成、认可/忽略、依据可追溯、成长故事时间线）；知识库（原始/小结/知识分层、编辑 + 预览、小结今天、提炼提案追加确认、相关笔记、导出 Markdown 到文件夹供 Obsidian 使用） |
| `views/ExamPrepView.svelte` | 考试列表（D-N 倒计时、已考完折叠）、新建/改范围表单、五阶段条（考点梳理/诊断/专项/模考/冲刺）、范围收集汇总、跳转课程题库（冲刺模式）、四种考前资料（本地或 AI 生成、打印/存 PDF）、备考 AI 问答 |
| `views/EnglishView.svelte` + `components/english/*` | 写作批改、汉译英（问题分类、参考改写、存表达）、错误画像（≥3 次后出现）、精听五级阶梯（盲听→英文字幕→双语→逐句精听→跟读，跟读段间自动停顿）、口语（为 ChatGPT/Gemini 生成提示词、贴回对话复盘）、表达库（读听写说四维证据） |
| `components/CompanionPanel.svelte`、`ThinkingModePicker.svelte`、`thinkingModes.ts`、`aiReady.ts` | 通用 AI 伴学面板，五种思考模式（默认「深度理解」），支持图片附件；阅读器聊天面板也接入了思考模式与上下文 |
| `views/TodayView.svelte` | 今日提示条：冲刺/平静建议、上次停下的课堂、最多 3 个待回看的问题；无内容时不显示 |
| `components/settings/ModelTiersCard.svelte`、`DataBackendCard.svelte` | 设置 → AI：轻量/强推理模型分工；设置 → 备份：数据存储位置、迁移到本地数据服务、切换后端 |

## 验证

- `npm run check`：`COMPLETED 1044 FILES 0 ERRORS 0 WARNINGS`
- `npm test`：`Test Files 50 passed (50)`，`Tests 535 passed (535)`
- `npm run build`：成功；首屏入口 `index-*.js` 353.98 kB（gzip 117.30 kB），比改动前 365.57 kB 更小；新页面各自独立分包（每个 22–28 kB）。
- 浏览器走查（内置浏览器，1400×900 与 375×812）：造了一门课、一节课堂、一个问题、一场考试、一篇笔记后逐页检查，之后已删除这些测试数据。
  - 所有新页面在手机宽度下无横向溢出。
  - 发现并修复 3 个问题：
    1. 带 `?inquiry=` 进入问题库触发 Svelte `effect_update_depth_exceeded` 无限更新；
    2. `#/exam?new` 表单会在数据刷新时被清空；
    3. 板书编辑区的未保存内容会被无关的数据刷新覆盖。
  - 课堂页中栏过窄已调整：两侧栏收窄，1500px 以下默认收起左栏。

## 没做 / 已知问题

- **本地数据服务前端入口**：设置卡片提示 `npm run serve:data`，但该脚本要等 Codex 交付 `server/**`（core-V2）后由我加进 `package.json`，目前还不存在。
- 没有配置 AI 的情况下，AI 路径（批改、AI 判断卡点、洞察生成、AI 撰写资料、口语复盘、公式识别）只验证了「未配置」提示，没有端到端跑过真实模型。
- 精听的实际出声、打印窗口、导出文件夹（`showDirectoryPicker`）需要真实用户手势，走查里没有点到底。
- 课堂的 OCR/ASR 识别依赖 core-V3（Tauri），需要用户批准 Rust 工具链后才做。
- 洞察页标题旁的说明小字在宽屏上贴到了最右边，样式可以再收拢，不影响使用。

## 请求

无新的契约修改请求。
