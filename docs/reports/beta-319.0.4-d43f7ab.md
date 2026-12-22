# Learning OS Beta 319.0.4 打包记录（2026-12-22）

## 一、交付

- 基线：`d43f7ab`（开发里程碑）+ 本次未提交的版本号升级、Ice 视觉插槽与接口文档。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.4`。
- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.4-x64-setup.exe`（180,370,547 字节，172.01 MiB）。
- SHA-256：`7572615495143F9D1380EE731DBD9B9F5DBB9DDA7D6F9B1EA92B01006E09EFA3`（与 `src-tauri/target/release/bundle/nsis/Learning OS Beta_319.0.4_x64-setup.exe` 一致；同名 `.sha256` 已写入）。
- 已静默覆盖安装到隔离目录 `%LOCALAPPDATA%\Learning OS Beta`（退出码 0），并启动体验；正式版 `E:\Learning OS` 仍为 319.0.3，未触碰。

> 体积说明：当前本次 beta 构建按 `vite.config.ts` 的 beta 规则保留了仓库中已下载的本地 Piper 语音资源（`public/tts/*.onnx` 等，正式版构建会剔除模型）；上一个 319.0.3 beta 是从 git archive 干净导出构建，未带这些 gitignored 模型，因此安装包从 51,819,538 字节增至本次 180,370,547 字节。

## 二、与当前 beta（319.0.3-8fe2fd8）的主要不同

| 领域 | 本次 beta 新增 / 变化 |
| --- | --- |
| Ice 个人管家 | 原 AI 伴学升级为 Ice；保留原对话窗口/聊天记录，新增根级悬浮球、浮层面板与 Coach 皮肤复用同一运行时；页面上下文 `IcePageContext` 结构化传递当前路由、课程/课堂/考试/文章、选中内容与可见项。 |
| Ice 能力与导航 | 模型可自行理解自然语言并调用 96 个能力（课程、笔记、闪卡、复习、备考、英语 Coach 12 类能力、阅读、搜索、设置、页面动作等）；导航时收起为悬浮球，逐步执行并显示步骤进度；无对应能力时返回 `not_supported` 并如实回答。 |
| 本地文件授权 | 文件创建/编辑前弹出授权卡片与内容预览；支持本次 60 秒 / 会话 15 分钟短期 grant、拒绝零写入、修改前备份与撤销。 |
| 对话与生成体验 | 新增 8 态 Ice 角色状态机（待机/思考/调用工具/导航/回答/完成/出错/停止）、统一 `IceGenerationProgress`、可折叠工具步骤、首字等待/流式输出/失败重试；长回答仅在接近底部时跟随滚动。 |
| 英语专项 | Coach 保留全部 12 类工具及沉浸式工作台，新增精听工作台、影子跟读、写作批改、表达本、练习/测验、学习证据与进度；英语 Coach 使用 Ice 运行时与角色状态。 |
| 词典学习 | 新增词典学习扩展（更多释义、例句、搭配、易混词、词族、熟词僻义）与语境义匹配；学习词典与离线相关脚本/资源同步补齐。 |
| 阅读空间 | 新增独立「我的书架 / 读」阅读空间、今日推送（配置链接、正文提取、URL/内容哈希去重、离线可读、每日上限、手动刷新/关闭）；英语阅读路由统一为 `#/english?tab=read`。 |
| 阅读器 | PDF 支持连续纵向滚动、按视口虚拟化、横向滑动/水平滚轮/左右方向键换页（上下滚动仍为浏览页面）、异构页高收敛与进度恢复；顶部 `ScrollProgress` 与自动收隐的紧凑悬浮工具条。 |
| 备考板块 | 极简添加考试（名称 + 日期 + 关联课程，支持今天/明天/一周后/自选日期），空态原地加题/往年卷入口，考点梳理与计划体验优化；Ice 可通过自然语言调用 `exam.create_plan`。 |
| 记忆与行为数据 | 记忆中心支持候选确认/拒绝、冲突处理、锁定、遗忘、按范围清理与导出；保留主开关并过滤敏感内容。 |
| 动效与视觉 | 新增纸面风格 Svelte 5/CSS 动效原语（TextShimmer、BlurText、CountUp、SlidingNumber、SpotlightCard、ScrollProgress、AnimatedList、BorderTrail、TransitionPanel、AnimatedBackground）；统一适配 `prefers-reduced-motion`。 |
| 桌面 / 其他 | 新增受控 `study_browser` 桌面桥接与面板；内置版本更新说明改为 `319.0.4`，首次打开会展示本次更新内容；修复若干 P0/P1（悬浮球/授权卡指针事件、根面板实体范围、旧协议兼容、空授权写考试拒绝等）。 |

## 三、Ice 形象与动画预留接口

面向 Codex / 用户的视觉打磨已预留独立于业务/交互壳的可替换插槽，细节见 `docs/design/ice-visual-interface.md`：

- `IceAvatar`（面板头部头像）：新 `visual?: Snippet<[IceAvatarVisualProps]>`，传入 `{ state, stateLabel, size, name }`；外层尺寸、`data-state`、无障碍标签与 `prefers-reduced-motion` 由壳保留。
- `IceOrb`（悬浮球）：新 `visual?: Snippet<[IceOrbVisualProps]>`，传入 `{ phase, open, dragging, side, stepLabel, stepIndex, stepCount }`；外围按钮的拖拽、点击、位置吸附、ARIA、`pointer-events: auto` 不变。
- `IceGenerationProgress`（生成等待）：新 `indicator?: Snippet<[IceProgressIndicatorProps]>`，只替换指示器动画；阶段文案、live region、重试逻辑不变。
- `IceHost`：新增可选 `orbVisual` / `avatarVisual` 并透传给 `IceOrb` / `CompanionPanel`；`CompanionPanel` 新增可选 `avatarVisual` 透传给头部 `IceAvatar`。
- 公共导出：`src/components/ice/index.ts` 汇总组件、状态机与上下文类型。
- 当前默认仍使用原占位形象与内置动效，不影响现有体验；Codex/用户可直接替换默认视觉或通过插槽挂载新立绘/表情/操作动画。

## 四、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0；1631 files，**0 errors / 0 warnings**。 |
| Ice 定向测试 | `npx vitest run src/components/ice`：**13 文件 101/101** 通过。 |
| 全量测试 | 第一次发现 `AboutCard.test.ts` 仍断言旧版本 `319.0.3` 导致 1 项失败；更新为 `319.0.4` 后重跑 `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1`：**222 文件 2005/2005**，128.08 秒，退出码 0。 |
| 前端密钥扫描 | `node scripts/release-desktop.mjs --scan-only --scan-dir dist`：523 文件，命中 0。 |
| `npm run beta:build` | 退出码 0；Vite beta 构建 13.42 秒；Rust release 编译 2m39s；生成 `Learning OS Beta_319.0.4_x64-setup.exe`。 |
| `npm run build` | 退出码 0，8.74 秒；仅既有 wasm/外部化/大分块提示。 |
| 安装与启动 | 静默安装退出码 0；`%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` 版本 319.0.4；窗口标题 `Learning OS Beta`，进程响应；5190/5191 监听中，`GET http://127.0.0.1:5191/api/v1/health` 返回 200。 |
| 版本与隔离核对 | NSIS 脚本 `PRODUCTNAME "Learning OS Beta"`、`VERSION "319.0.4"`、`BUNDLEID "com.learningos.desktop.beta"`；正式版目录版本仍为 319.0.3。 |

测试 stderr 中保留既有样例文章访问 `127.0.0.1:3000` 的 `ECONNREFUSED / EACCES`，不影响断言。`GET /api/v1/models` 返回 401（数据服务鉴权），说明服务已启动且受保护。

## 五、未做与限制

- 未执行 git 提交/推送；当前工作树包含本次 319.0.4 版本号、视觉插槽/文档与 AboutCard 测试更新，待用户确认后归档。
- 未做代码签名，未发布到 R2/CNB/官网；安装包仅保存在本地 `release/desktop/beta/`。
- 未在本轮重新走完整桌面交互验收（仅启动与端口/健康检查）；真实模型、真实大 PDF/语音播放与完整人工走查由用户在 Beta 中体验。
- 日志：`docs/reports/beta-319.0.4-d43f7ab/beta.log`、`build.log`。
