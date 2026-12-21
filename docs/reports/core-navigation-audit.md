# 跨板块跳转与返回专项复查

基于 c559111 加当前未提交工作树，使用隔离的 Chrome、Vite 开发服务器和测试课程、讲义、考试、闪卡、课堂、生词、错题记录。未访问安装版个人数据。只做复查，未修改产品、测试、依赖或 Git 暂存区。结论用于追加回归，不替代原联合验收。

## 一、可复现的返回偏差

| 编号 | 操作与证据 | 实际结果和修复要求 |
|---|---|---|
| N01 高 | 课程列表 → 到期闪卡 → 出自讲义 → [返回复习](navigation-Codex/source-exit.png) → [返回](navigation-Codex/cards-exit.png) | 又打开讲义，用户在讲义与复习间打转。第二次返回应到课程列表，单课程入口则恢复原课程页签 |
| N02 高 | 课程 → 资料 → [本周任务](navigation-Codex/plan.png) → [返回课程](navigation-Codex/plan-exit.png) | 错到课堂。打开规划时保存原始 tab、子页和 mode，关闭时恢复 |
| N03 高 | 背单词 → 手动选[今日复习](navigation-Codex/manual.png) → 展开生词 → [出处](navigation-Codex/manual-source.png) → [返回复习](navigation-Codex/manual-exit.png) | 回到学新词，未选词书时显示目标选择。手动选今日复习后地址仍是 #/review。恢复原复习模式和当前词，切到其他页签也要同步地址 |
| N04 中 | [课程知识与练习](navigation-Codex/course.png) → [继续备考](navigation-Codex/exam.png) → [左上角全部考试](navigation-Codex/exam-exit.png) | 按钮确实执行“全部考试”，但未提供返回原课程入口。建议保留全部考试入口，从课程来时补充返回原课程及子页。直接浏览器后退的对照组能回到[错题入口](navigation-Codex/wrongs-browser.png) |
| N05 中 | 备考详情 → 范围内的[课堂](navigation-Codex/lesson.png) → [左上角课程名](navigation-Codex/lesson-exit.png) | 进入所属课程课堂页。这个按钮是父级导航，缺少返回原考试的站内入口。冲刺链接进入课堂再点课程名也丢失 mode=sprint |
| N06 中 | 全局检索 → 输入“原理讲义” → [打开资料](navigation-Codex/search-read.png) → [返回检索](navigation-Codex/search-exit.png) | 回到了检索页，但搜索框为空，结果与位置丢失。应按历史项保留查询、筛选和滚动位置，独立进入检索时仍允许空白 |

关键代码为 src/App.svelte 第 370–382、898–910、971–988、1020–1038、1531、1611 行；src/views/SpaceDetailView.svelte 第 122–127、215–225 行；VocabView.svelte 第 68、169、248 行；ExamPrepView.svelte 第 596 行；SearchView.svelte 第 88、267 行。

N01 的真实历史栈为课程 → 闪卡 → 阅读器 → 闪卡。阅读器返回使用 navigate 新增历史项，随后闪卡使用 history.back()，刚好再次回到阅读器。单纯把文字从“复习”改为“课程”无法修复。课程资料直接打开讲义后，页面按钮能正确回到[资料](navigation-Codex/article-exit.png)，但此时再按浏览器后退也会[重新进入讲义](navigation-Codex/article-browser-back.png)。

## 二、入口和目标页没有对上

| 编号 | 路径 | 实测结果 |
|---|---|---|
| N07 高 | [检索未归属闪卡](navigation-Codex/hit-Orbitonly.png) → 前往查看 | [英语学新词](navigation-Codex/opened-Orbitonly.png)。课程内的[闪卡命中](navigation-Codex/hit-Courseonly.png)则打开已无对应子页的 tab=flashcards，退回[课堂](navigation-Codex/opened-Courseonly.png) |
| N08 高 | [足迹时间线](navigation-Codex/timeline2.png) → 未归属的创建闪卡事件 | [英语学新词](navigation-Codex/timeline-opened.png)。时间线应回看原卡，卡片未到期也应可查，不要只改成到期队列 |
| N09 高 | 课程 → Ctrl+K → 输入[闪卡](navigation-Codex/palette.png) → 回车 | 仍宣称统一复习队列，打开[英语学新词](navigation-Codex/palette-opened.png)。拆成独立生词复习和课程闪卡命令 |
| N10 高 | 全局检索 → [错题本结果](navigation-Codex/results-Wrongunique.png) → 前往查看 | [知识与练习顶部](navigation-Codex/target-Wrongunique.png)，未选中错题本或对应错题。tab=exams 与实际判定的 wrongs 不匹配，wrong 参数也未消费 |
| N11 高 | 全局检索 → [课程伴读对话](navigation-Codex/results-Testchatbody.png) | [课堂列表](navigation-Codex/target-Testchatbody.png)，没有打开目标会话。此项使用隔离库合成消息复现 |
| N12 中 | 检索[知识点](navigation-Codex/target-Namedconcept.png)和[生词](navigation-Codex/target-approach.png) | 到达正确大页，路由中的 kp、q 未传到列表。单条测试数据恰好可见，不代表大量数据时可定位。应选中、滚动或预填过滤 |
| N13 高 | 英语书架 → 开始复习 → 不离开当前页面，再将地址切到 #/review?tab=words | [第一次落在学新词](navigation-Codex/library-exit.png)，[地址已正确仍停在学新词](navigation-Codex/fail-reviewed.png)。LibraryView.svelte 第 971 行及 App.svelte 第 1519 行使用裸 /review，VocabView.svelte 第 167–171 行只在 onMount 读参数。应同时修正入口和同组件路由变化，不能仅改链接 |

入口在 src/lib/search.ts 第 347、366、405–408、437、459 行及生词分支；src/views/TimelineView.svelte 第 285–293 行；src/components/CommandPalette.svelte 第 136–143 行。接收端在 src/App.svelte 第 153–210 行、SpaceDetailView.svelte 第 80–95 行、ExamsTab.svelte 第 68 行。另有代码风险，缺少 actionRoute 的旧到期通知仍回到裸 /review，无上下文聊天的 /chat/<id> 无解析分支。未在界面触发这两种旧数据状态。

## 三、建议分工和回归

- DeepSeek 负责 App、各页面、快捷命令和可见状态。明确区分“返回上一步”和“全部考试、全部课程”等固定父级入口。站内进入时按历史项保存真实来源，确认上一项就是来源才弹栈；直接链接或外部来源回退到有效父级。不要仅凭 history.length 判定，不要一律替换成 history.back()。刷新、连续打开两篇资料、多级返回和切换课程都需覆盖。
- Antigravity 负责检索结果的目标类型、实体标识和历史兼容，与 DeepSeek 约定受支持的地址。对找不到或已删除的记录说明原因，不静默落到课堂、学新词或今天。对含课程 ID 的记录校验目标确实属于该课程。避免将私密正文、模型输入或密钥编码进 URL。
- Codex 复验时同一入口分别测页面返回、浏览器后退/前进、刷新后返回、直接链接。除了 URL，同时断言实际选中页签、目标实体、当前词或题、搜索状态和下一次返回。两个入口分别进入同一对象时，不能串用上次来源。

## 四、证据与限制

原始记录见[第一组](navigation-Codex/routes.json)、[第二组](navigation-Codex/routes2.json)、[第三组](navigation-Codex/routes3.json)。第一组 cards 误点待办按钮，已按文字重新定位，以第二组 cards-real 为准。第三组未找到单词复习事件，不能据此推断该事件的实际跳转。

[第四组交叉验证](navigation-Codex/routes4.json)还证实从错题本打开学习规划再返回也会[落到课堂](navigation-Codex/plan-wrongs-exit.png)。真实复习一张无课程归属闪卡后，点时间线“闪卡复习”同样[进入学新词](navigation-Codex/timeline-flash.png)。对照组在课程资料进入讲义后直接点浏览器后退，能[正确返回资料](navigation-Codex/browser-original.png)。第四组未能点到显示释义，原因见 N13，未计作单词复习事件测试。

工程基线 npm run check 为 0 errors、0 warnings。npm test 158 个文件、1186 项通过，29.42 秒。npm run build 通过，13.54 秒，有超过 400 kB 的分块提示。现有测试通过仍可在浏览器复现以上问题。
