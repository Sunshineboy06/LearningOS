# 第一批使用反馈 · 界面交付与验收记录

2026-12-17 · Codex · 基于 `8d9e0fa` 和尚未提交的 core-batch-1。任务单见 [ui-batch-1](../tasks/ui-batch-1.md) 和 [原始反馈](../tasks/issues-batch.md)。

已完成 A 至 F，三条命令及隔离浏览器复测通过。未暂存、未提交，未打包。真实桌面窗口由协调者验收。没有迁移用户的真实课程，也没有使用真实 AI 账号。

## 请用户确认的两处设计

1. 第 7 条暂时保留桌面标题栏。专注时隐藏阅读器顶栏、目录、双语栏、页码工具、缩放浮层、练习、阅读工具条及移动底部导航。退出后恢复原布局。见[专注截图](ui-batch-1/04-focus.png)。
2. 第 8 条把毛玻璃加在被压窄的一侧。向右拖遮住[问答](ui-batch-1/02-glass-chat.png)，向左拖遮住[正文](ui-batch-1/03-glass-text.png)。若希望反过来，可调整阅读器的方向判断。

## 按任务单顺序交付

| 反馈 | 界面行为与验证范围 |
|---|---|
| A · 5 高度和返回 | 顶栏、工作台、吸顶栏、双语栏和 PDF 共用 `--reader-topbar-h`、`--reader-top`、`--reader-room`，扣除 `--titlebar-h`。保留消息区滚动，固定输入区，去掉窄屏重复标题。课堂、备考、词卡和译文卡也排查了视口高度。pdf.js 加在 body 下的测量画布原来占用额外 157px，已按其用途隐藏。直接刷新课程资料时恢复「课程」返回目标，窄屏保留文字。没有在浏览器复现用户截图中宽屏按钮完全消失的原始情况，已验证从课程列表、课程内资料入口和课程直链均有返回路径。 |
| A · 6 工具条 | 宽屏工具竖排，中间栏为其留出左侧空间，展开目录时跟随目录边缘。Aa 在末尾，面板向右弹出。圆球折叠状态保存在本机，播放中点圆球暂停或继续，可点小加号展开。小于 720px 才保留底部工具条及 120px 留白。 |
| A · 7 专注 | 鼠标移动唤出退出按钮，Esc 可退出。收起问答后靠近右侧可唤出半圆把手。文字段落调淡默认启用，可单独记忆，PDF 无此选项。专注状态本身不跨文章自动进入，避免下次进入时看不到返回入口。 |
| A · 8 拖动 | 分隔线拖动时只预览遮罩与高光边界，底层宽度松手后更新。支持模糊、饱和度、渐变与内阴影，无滤镜支持时使用半透明底。实际验证了左右两个方向的拖动中宽度与松手宽度。 |
| A · 4 问答 | `spaceId` 有值或角色为课程资料时使用课程开关。宽屏课程默认开、英文默认关，两类分别记忆，课程之间共用。小于 1080px 沿用抽屉，不自动打开。 |
| B · 3 缺原件 | 书架、课程、课堂、检索和今天页标识并拦截，直链也不显示空正文。提供选择文件或拖入补回、二次确认移入回收站、取消。显示类型错误、页数差异等底层提示，删除前复查可读性。今天页单列待补资料，阅读推荐、课程下一步和冲刺任务过滤空资料。空正文不显示出题，备份说明标明入口。 |
| B · 10 分组 | 书架默认显示英文阅读，可以切到课程资料，卡片显示课程名，可手动设置分组或恢复自动。课程模式优先原版 PDF，隐藏英文点词、翻译、朗读和练习。按任务单未做试卷入题库。 |
| C · 1 训练素材 | 写作和汉译英按级别换题、自动填充，AI 出题使用已有接口，未配置时隐藏按钮，有作答时换题先确认。精听、口语可取内置原创短文并加入书架，过滤缺原件和课程读物。未另做 AI 短文生成，任务单允许采用内置方案。 |
| C · 11 词本 | 上半区按底层最近标记顺序展示，下半区支持考试标签、检索、每页 20 词、收藏及已标记状态。词库收藏不伪造阅读出处。 |
| C · 12 背单词 | 英语五栏目就位。沿用 `#/review` 和旧的单词、闪卡筛选链接，全局复习进入同一懒加载页。保留原复习组件，新增选词库、每日目标、听发音、揭示释义、评分和今日进度。底层返回阅读例句时显示原句及来源，否则不生成例句。 |
| D · 9 考试冲刺 | 从正式考试列表选择最近未过期的一场，全部过期时显示最近过去的一场。支持切换、新建、改范围、类型、日期、时间、课堂勾选及跳转同一考试的备考页。课程列表、学习规划、快速跳转和今天的日期优先采用正式考试，尚未建立正式考试时保留旧日期作为展示回退。课程编辑不再写入考试日期。 |
| E · 13 问题分类 | 一般提问可回看回答，隐藏掌握状态、卡点分类和 AI 判断。列表可按知识卡点或一般提问筛选，每条展开后可手动改类。待验证计数排除一般提问。 |
| F · 2 演示 | 12 个功能各有三步引导，按功能保存 `lo.guide.*`，可跳过、重看。涵盖英语训练五栏、背单词、阅读器专注、译文、双语栏、问答、课程考试冲刺、足迹问题。阅读器重看入口在「学习工具」里。减少动态效果时只显示静态步骤。其余功能按任务单留到下一轮。 |

### 考试数据边界

- 只在考试冲刺显示迁移预览，列出全部待迁移课程、日期和已有目标分数。只有点击「确认迁移全部」才会调用 `migrateSpaceExamDates()`，点击时先重读预览。内容有变化时要求重新核对。没有在启动、打开课程、切换或编辑考试时自动执行。
- 隔离样例起初仅有小测，浏览与编辑未触发迁移。手工新增期中后共两场，点确认后变为三场。核对新增期末目标 90 分、旧课程日期 2030-06-18 保留。点击进入备考，地址中的考试 id 一致。
- 现有 `StudyTask` 没有 `examPlanId`。冲刺页按选中日期、已关联的课堂资料和知识点筛选任务，通用任务可能在多场考试共用。不会从自由文本范围推断任务归属，也没有改动契约或增加表。

## 最终命令结果

在项目根目录运行，三条命令退出码均为 0。以下为输出摘要。

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
Test Files  71 passed (71)
     Tests  681 passed (681)
  Duration  10.04s

npm run build
dist/assets/index-CvgdIPkX.js  362.95 kB │ gzip: 120.62 kB
dist/assets/pdf-B9xD6m9y.js    414.89 kB │ gzip: 123.13 kB
✓ built in 12.15s
```

- 读取构建 HTML 指向的入口并用 Node `gzipSync` 复核，362,947 B 压缩至 120,620 B，比上限 126,420 B 少 5,800 B。第一次整合为 127.85 kB，随后把快速跳转面板和今天页的补回弹窗改为按需加载。背单词视图和演示内容也有独立加载块。
- 构建仍提示懒加载的 PDF 块大于 400 kB。测试日志里仍有本地服务探测 `ECONNREFUSED 127.0.0.1:3000`，未造成失败。新增 5 项组件测试覆盖迁移确认、候选变化、取消删除、恢复后阻止误删、引导记录和重看。
- `git diff --check -- src/components src/views src/styles src/App.svelte` 通过。未修改公共类型、导出、契约测试、包依赖、Vite、启动器或桌面配置。

## 浏览器复测与证据

Chrome 157.0.8103.40 无头模式。使用项目现有浏览器测试辅助模块和临时测试程序，生产构建由独立静态服务提供。每轮独立临时配置目录和浏览器上下文，空源用公开接口生成虚构数据。未启动项目开发代理，未连接用户常用源。模拟标题栏时将 `--titlebar-h` 设为 `32px`，并在应用外壳预留相同顶部空间。

| 测试 | 结果与截图 |
|---|---|
| 课程正文 | 1536×864、1100×620、1280×800 下，发送按钮底边距窗口底部均为 10px，短正文的文档高度均与窗口一致。900×620 验证未自动开抽屉、手动打开后完整可见。[宽屏](ui-batch-1/01-reader.png) · [窄屏](ui-batch-1/05-narrow.png) |
| 阅读操作 | 验证目录避让、折叠记忆、Aa、拖动、专注进退、边缘把手、Ctrl+J、英文与课程开关隔离。使用模拟语音验证暂停和继续，不代表真实发音质量。[双语栏](ui-batch-1/22-bilingual.png) · [模拟问答](ui-batch-1/23-chat.png) · [390px 宽屏幕的收起状态](ui-batch-1/24-mobile.png) |
| 分组及缺原件 | 手改分组后恢复自动，检索、今天、课程和直链拦截。错类型文件被拒，四页记录补入一页扫描 PDF 后提示核对页码。另一个空资料经确认进入 `trashItems`。PDF 修复后 1280×900 文档高度 900，900×620 同样没有额外文档滚动。[书架](ui-batch-1/06-shelf.png) · [补回入口](ui-batch-1/07-recover.png) · [警告](ui-batch-1/08-warning.png) · [原版 PDF](ui-batch-1/09-pdf.png) |
| 英语 | 内置换题及本地模拟 AI 填充、精听和口语存入书架、词库翻页搜索收藏、新词评分后切回仍保留进度、快捷跳转打开和关闭。另测无 AI 配置及无英文文章时取内置短文。[引导](ui-batch-1/10-guide.png) · [写作](ui-batch-1/11-writing.png) · [汉译英](ui-batch-1/12-translation.png) · [精听](ui-batch-1/13-listening.png) · [口语](ui-batch-1/14-speaking.png) · [词本](ui-batch-1/15-words.png) · [背单词](ui-batch-1/16-vocab.png) |
| 考试 | 预览、确认、编辑范围、切换、返回时最近考试、课程编辑入口均通过。[预览](ui-batch-1/17-preview.png) · [编辑](ui-batch-1/18-edit.png) · [切换后](ui-batch-1/19-sprint.png) |
| 足迹和演示 | 一般提问回看模拟回答、手动双向切换、筛选和掌握操作可见性通过。检查 12 个功能的首次引导、重看入口、减少动态效果和看完不重播。[一般提问](ui-batch-1/20-general.png) · [知识卡点](ui-batch-1/21-knowledge.png) |

### 测试隔离、清理与待验收项

- 最终分组复测使用 `127.0.0.2` 的 52557、52558、52559、52560 和 54529 临时端口。此回环地址避开启动时的账号发现。浏览器另行阻断 `/gw/*`、外部 HTTPS、本机常用地址，服务端无转发逻辑。AI 指向同源 `/fake/v1/chat/completions`，只接受 `test-key`。这五轮共 7 次模拟请求，静态服务日志中 `/gw/` 为 0，未捕获页面异常。未使用真实账号、令牌或模型额度。
- 各轮在测试源关闭应用连接后删除 IndexedDB `learningos` 和全部 `lo.*` 键，回读均为空。关闭临时 Chrome 和服务，删除专用临时配置目录。复查本次测试的 12 个端口无监听、12 个 Chrome 主进程均已退出、临时配置目录无残留。
- 真实桌面壳、原生标题栏按钮、最大化与还原、真实语音和真实厂商端点未测。请协调者按任务单在桌面核验标题栏、PDF、目录、双语和问答。未执行任何真实用户数据迁移。

## 文件清单

下表为本次 40 个界面和测试文件，另附本报告及 [24 张 PNG](ui-batch-1/)。开工时已有的 54 个底层工作区文件逐一比对 SHA-256 均相同。并行出现的 `README.md`、`docs/reports/core-readme.md` 不属于本次改动。

| 操作 | 相对路径 |
|---|---|
| 修改 | `src/App.svelte` |
| 修改 | `src/components/BookCover.svelte` |
| 修改 | `src/components/CommandPalette.svelte` |
| 修改 | `src/components/SelectionToolbar.svelte` |
| 修改 | `src/components/TranslationCard.svelte` |
| 修改 | `src/components/WordCard.svelte` |
| 修改 | `src/components/english/ListeningPane.svelte` |
| 修改 | `src/components/english/SpeakingPane.svelte` |
| 修改 | `src/components/english/WritingPane.svelte` |
| 修改 | `src/components/footprints/InquiryPane.svelte` |
| 修改 | `src/components/lesson/MaterialPane.svelte` |
| 修改 | `src/components/reader/BilingualPane.svelte` |
| 修改 | `src/components/reader/PdfCanvasReader.svelte` |
| 修改 | `src/components/reader/ReaderChatPanel.svelte` |
| 修改 | `src/components/settings/BackupAttachments.svelte` |
| 修改 | `src/components/spaces/MemoryTab.svelte` |
| 修改 | `src/components/spaces/PlannerTab.svelte` |
| 修改 | `src/components/spaces/SpaceMaterialsTab.svelte` |
| 修改 | `src/components/spaces/SpaceOverviewTab.svelte` |
| 修改 | `src/styles/app.css` |
| 修改 | `src/views/EnglishView.svelte` |
| 修改 | `src/views/ExamPrepView.svelte` |
| 修改 | `src/views/LessonView.svelte` |
| 修改 | `src/views/LibraryView.svelte` |
| 修改 | `src/views/ReaderView.svelte` |
| 修改 | `src/views/ReviewView.svelte` |
| 修改 | `src/views/SearchView.svelte` |
| 修改 | `src/views/SpaceDetailView.svelte` |
| 修改 | `src/views/SpacesView.svelte` |
| 修改 | `src/views/TodayView.svelte` |
| 修改 | `src/views/WordsView.svelte` |
| 新增 | `src/components/Guide.svelte` |
| 新增 | `src/components/HowTo.svelte` |
| 新增 | `src/components/MissingOriginal.svelte` |
| 新增 | `src/components/batchSafety.test.ts` |
| 新增 | `src/components/english/DictionaryBrowser.svelte` |
| 新增 | `src/components/english/PassagePicker.svelte` |
| 新增 | `src/components/spaces/CourseExam.svelte` |
| 新增 | `src/components/spaces/examDates.ts` |
| 新增 | `src/views/VocabView.svelte` |
