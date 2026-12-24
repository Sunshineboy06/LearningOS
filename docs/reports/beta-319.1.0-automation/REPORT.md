# Learning OS Beta 319.1.0 自动化测试留痕报告

日期：2026-12-25
测试对象：已安装的 `Learning OS Beta` 319.1.0（安装目录 `C:\Users\21715\AppData\Local\Learning OS Beta`）
基线：正式版 V319.0.7（`172a632`）

## 一、结果总览

| 自动化层 | 结果 | 留痕 |
| --- | --- | --- |
| 类型检查 `npm run check` | 1764 files，**0 errors / 0 warnings** | 见下方说明 |
| 全量测试 `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1` | 287 文件 2494 项：**2493 通过 / 1 失败** | 失败项 `scripts/data-migration.test.mjs` 的 hydration 进度时序用例，隔离复跑 3 次 2 过 1 挂；相关数据层自 319.0.7 未改动，属既有偶发时序用例 |
| 变更相关定向回归 | **28 文件 309 项全部通过**（10.64s） | [targeted-vitest.log](logs/targeted-vitest.log) |
| 浏览器端到端走查（隔离 Vite + headless Chromium + 种子数据） | **7 组 39 项全部通过**（67s，退出码 0） | [results.json](evidence/results.json)、[e2e.log](logs/e2e.log)、17 张截图见 `evidence/` |
| 安装版隔离实例 + 本地数据服务（临时 profile/临时数据/端口 5291·5290） | **28 项全部通过** | [desktop/results.json](desktop/results.json)、[desktop-check.log](desktop/desktop-check.log) |
| 正式构建 / Beta 打包 | `npm run build` 与 `npm run beta:build` 均退出码 0（见 `docs/reports/beta-319.1.0.md`） | [../beta-319.1.0/build.log](../beta-319.1.0/build.log) |

**未受影响**：你正在运行的 Beta 319.1.0（5190/5191）全程保持运行，隔离测试只使用自己的端口、临时目录与进程；测试结束已释放所有测试端口并清理临时目录。

## 二、自动化检查明细

### 1. 浏览器端到端走查（39/39 通过）

脚本：[scripts/walk-3191.mjs](scripts/walk-3191.mjs)；运行器：[scripts/run-e2e.mjs](scripts/run-e2e.mjs)；隔离配置：[isolated.config.ts](isolated.config.ts)。

- **G1 版本与更新说明（5/5）**：首次启动显示 `更新说明 · 319.1.0` 与六段主题；确认后关闭；关闭后不自动播主页导览；设置 › 关于显示 `319.1.0`。截图 `G1-01-update-notes.png`、`G1-02-about.png`。
- **G2 导览（5/5）**：首访六个一级页面均不自动弹出导览；手动打开「重播功能动画导览」默认暂停（2.2 秒不翻页）；「自动演示」按钮可启动自动播放；可关闭。截图 `G2-01-manual-tour.png`。
- **G3 今日页 / 阅读 / `.ppt` 导入 / 书架（11/11）**：
  - 今日页有「接着来」；「添加资料 / 导入」进入 `#/reading?tab=import`。
  - 首次进入导入页显示一次性提示并写入 `lo.reading.importHint.v1=1`；点「知道了」隐藏；再次进入不再显示。
  - 文件控件接受 `.ppt`；用合成二进制夹具经真实文件输入事件导入，生成 `kind=pptx`、两页文本（`旧版标题 / 第一条结论`、`Slide 2 / Legacy bullet`）并打开阅读器。截图 `G3-02-ppt-reader.png`。
  - 阅读空间默认书架（网格），有整架搜索、学习浏览器入口、英语资料入口；搜索「极限」可过滤；英语资料文件夹可直达。截图 `G3-01-import-hint.png`、`G3-03-shelf.png`。
- **G4 知识库「待整理」（4/4）**：原始笔记在「待整理」筛选可见，详情提供「整理为知识」，点击后数据库层级变为 `knowledge`。截图 `G4-01-raw-note.png`、`G4-02-promoted.png`。
- **G5 记忆中心（4/4）**：页签为「已记住 / 待确认 / 不再使用 / 和之前不一致 / 画像 / 高级」；冲突页显示「说法矛盾 + CONFLICT 日期原因 + 之前的记录/新的说法 + 双方原句证据 + 记录日期」；画像页展示六栏（身份背景、学习目标、学习偏好、学习习惯、易混概念、英语学习证据）、已记录证据与「刷新画像」；页面有「从全部对话提炼记忆」「AI 整理记忆」入口。截图 `G5-01-memory-tabs.png`、`G5-02-conflict.png`、`G5-03-profile.png`。
- **G6 英语与设置（6/6）**：英语页「英语阅读」链接指向 `#/reading?tab=shelf&folder=english`；听力工作台可见阶段/精听/跟读入口；设置 › 阅读与语音显示 LJSpeech、Kokoro、自然语音且无 Cori；设置 › AI「高级」默认折叠；常用平台可一键选择「合肥工业大学 AI4S 平台」并显示校园网/VPN 说明与统一地址 `http://172.31.243.207/v1`；展开高级后可见「上下文窗口」。截图 `G6-01-english.png`、`G6-02-voice-settings.png`、`G6-03-ai-hfut.png`。
- **G7 空态与通知（4/4）**：空课程卡不显示待办/到期/错题零值与更新日期；空知识点页显示空态引导且无「共 0 个知识点」；课程资料主栏无 `Z-Library` 且保留上传新资料/浏览网页资料；创建到期闪卡并刷新通知后 `review_due` 新增为 0。截图 `G7-01-empty-course.png`、`G7-01-empty-knowledge.png`、`G7-02-course-materials.png`。

### 2. 安装版隔离桌面实例与本地服务（28/28 通过）

脚本：[scripts/desktop-check.mjs](scripts/desktop-check.mjs)。使用已安装的 `learning-os.exe` 启动独立实例（临时 `APPDATA/LOCALAPPDATA/USERPROFILE/WEBVIEW2_USER_DATA_FOLDER`、数据端口 5291、网关 5290、桌宠隐藏并放到屏幕外），结束时按 PID 树关闭并清理临时目录。

- 安装目录 `learning-os.exe` FileVersion/ProductVersion = `319.1.0`、ProductName = `Learning OS Beta`；包含 `server/index.mjs`、`file-tools.mjs`、`kokoro.mjs`、`kokoro-worker.mjs`、`LearningOS.exe`、`node.exe`。
- 隔离实例健康接口 `ok:true`；5291/5290 已监听；主进程窗口标题 `Ice`、`Responding=true`；用户 Beta 5191 未被停止。
- 本地服务鉴权：无令牌访问返回 401；带令牌但外部 Origin 的 POST 请求返回 403 `ORIGIN`。
- 文件工具：
  - `GET /file-tools` 返回 `name: file-tools, version: 2`，capabilities 含 `pdf/list/stat/hash/read/search/write/copy/move/delete/extract/binary/metadata`。
  - `POST /file-tools/pdf`：`status=200`、`content-type: application/pdf`、`%PDF-` 文件头、32,728 字节、`X-LO-PDF-Engine: msedge.exe`。
  - 工作区 `write → read → stat(sha256) → search → copy → move → list → delete(.trash)` 全部成功且内容一致。
- Kokoro：未安装自然语音包时 `POST /tts/kokoro` 返回 409 `MODEL_MISSING`「请先下载自然语音包」；未知音色返回 400 `INPUT`「未知自然语音音色」。
- 测试结束 5291/5290 均已释放。

### 3. 变更相关定向回归（28 文件 309 项通过）

覆盖：`server/service.test.mjs`、`legacy-ppt`、`import`、`UpdateNotes`、`AboutCard`、`tour-state`、`MemoryCenter`、`memory-upgrade`、`notifications`、`NotesPane`、`TodayReadingEntry`、`CoachDraftWorkbench`、`ice/capabilities`、`ice/file-binary`、`ice/interrupt-recovery`、`ice/browser`、`ice/background`、`ice/resume`、`ice/runtime`、`ice/tool-budget`、`english-coach/workflows`、`tts`、`kokoro`、`diagram`、`scene3d`、`artifact-review`、`EnglishView`、`TodayView`、`ReaderView`。

## 三、仍需你手动实测的项目

以下项目依赖真实模型/账号、真实音频/素材、人工听感或桌面交互，自动化无法替代；建议按顺序快速过一遍：

1. **真实 AI 对话（Ice）**：在已打开的 Beta 中发「你好」确认直答且不调工具；试「帮我建一张闪卡…」「回收站里有什么」「总结当前 PDF」；观察速度、工具步骤与最终结果。
2. **Ice 长任务与续做**：让 Ice 生成一份含多道题的讲义/文档，观察产出验收摘要、缺项「继续补全」；点停止后新会话说「继续刚才的任务」确认接续；重载快捷窗确认恢复半截正文。
3. **后台定时任务**：让 Ice 安排 1 分钟后的任务，等待结果进入通知中心并查看/取消。
4. **真实 AI 记忆功能**：在记忆中心点「从全部对话提炼记忆」「AI 整理记忆」，确认生成待确认/可撤销批次；不要直接改删已有记忆。
5. **真实 Office/WPS 导出的 `.ppt`**：从课程/阅读导入一份真实 `.ppt`，检查标题分页与正文是否完整（当前自动化用合成夹具）。
6. **图片型 PDF / 传图识字**：打开扫描版 PDF 在某页提问确认附带页图与二次提速；在翻译/写作/备考题库上传一张真实截图确认识别与判分。
7. **真实语音**：设置 › 阅读与语音试听 LJSpeech；下载 Kokoro 自然语音包（约 90 MB）试听三种音色、观察合成等待动画与切段缓存；听英语长段落连读与分段。
8. **英语听力工作台**：完整走一遍盲听 → 英文字幕 → 双语 → 逐句精听 → 跟读复述，使用 0.75×–1.25× 倍速、逐句听写、难句筛选，刷新后确认阶段恢复。
9. **学习浏览器**：从阅读页头打开学习浏览器登录 B 站，关闭再开确认登录状态保留；打开带字幕的 B 站/YouTube 视频点「总结视频」；阅读页切单/双/三栏、交换左右并调宽后刷新确认记忆。
10. **阅读选区与问答**：在 Markdown/PPT 重排版中选中含公式文字，确认固定出现「引用原文 · 第 N 页」、发送后 Ice 直接回答；拖动选择交互需人工确认。
11. **图示与导出**：让 Ice 画 2D 图与 3D 场景，实际拖拽旋转/缩放/预设视角/参数滑块/分步播放；检查标注是否重叠；导出讲义或 PDF 查看静态图排版，下载 SVG；确认视觉舒适度。
12. **桌面端交互**：桌宠左键开/关快捷对话、右键唤起主窗口、悬停提示左右键文案交替；快捷窗拖拽缩放后重启确认记住尺寸；生成中点击新开/切换历史对话。
13. **课程/今日/闪卡页面体验**：今日页「接着来」优先级、闪卡完成后返回来源页、单词/复习页失败重试（可断网模拟）；肉眼检查更新说明、关于页与导览卡片排版。
14. **合工大 AI4S 平台**：连接校园网或学校 VPN 后，用真实 API Key 测试保存并测试连接（自动化仅验证一键填入与地址纠正）。
15. **通知铃铛视觉**：有到期词/卡时确认铃铛不新增未读、今天页仍有复习入口（数据层已自动化验证）。

## 四、复现命令

```powershell
node docs/reports/beta-319.1.0-automation/scripts/run-e2e.mjs
node docs/reports/beta-319.1.0-automation/scripts/desktop-check.mjs
```

> 注意：`run-e2e.mjs` 使用 5710/5712 端口与临时 Chromium profile；`desktop-check.mjs` 使用 5291/5290 与临时数据目录，均不触碰你正在使用的 Beta（5190/5191）。留痕目录尚未提交 git，待你审阅后可按需归档。
