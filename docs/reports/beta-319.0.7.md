# Learning OS Beta 319.0.7 打包记录（2026-12-22）

## 一、交付

- 基线：当前工作树未提交改动（含今日推送改造、按课程书架文件夹、Ice 全沙箱能力与真实写入纠偏）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.7`。
- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`（180,371,846 字节，172.02 MiB）。
- SHA-256：`9A2B2527B87756743CD9F6FDA2698BDA98EDA609DC2A651560FCF57B16413342`（同名 `.sha256` 已写入）。
- 已静默覆盖安装到隔离目录 `%LOCALAPPDATA%\Learning OS Beta`（退出码 0），安装目录 `learning-os.exe` 文件/产品版本 `319.0.7`；正常启动后窗口标题 `Learning OS Beta`、进程响应，`GET http://127.0.0.1:5191/api/v1/health` 返回 200，调试端口 9333 已关闭。正式版 `E:\Learning OS` 未触碰。

## 二、与上一个 Beta（319.0.6）的主要不同

| 领域 | 本次变化 |
| --- | --- |
| 今日推送 | 默认开启并自动检查；预置来源改为可用的 Atom/RSS 与文章列表页（阮一峰 Atom、中国日报双语、The Conversation Atom、少数派 RSS、Solidot RSS）；旧默认来源自动迁移，旧版误存首页文章隐藏；RSS/Atom 解析与双重编码摘要清洗、同站文章链接抓取；正文抓取失败保留可打开原文的卡片并如实提示。卡片与今日入口主按钮改为「浏览器打开」，保留「精读」。 |
| 桌面阅读窗口 | 新增 Tauri `open_reading_browser` 命令与 `openReadingBrowser`，用独立 `reading-browser` 外部窗口打开公开文章，带公开域名校验与导航限制。 |
| 桌面抓取网络 | 本地数据服务 `/web-import` strict 支持 feed XML；当 Windows 已启用 127.0.0.1 系统代理时，直连失败（1.2 秒内）自动经该本地代理重试，不修改全局网络、不关闭 TLS 校验；解决本机 Node 直连部分站点超时导致默认源失败的问题。 |
| 书架课程文件夹 | 课程资料按每门课程建立独立文件夹（ID `course-<spaceId>`），无对应课程的资料归入「未归属课程」；英语资料与自定义文件夹保持独立；修复切换文件夹时旧继续阅读卡片残留。 |
| Ice 沙箱能力 | 默认不再限制到当前页面课程（省略 `allowedSpaceIds` 即全沙箱，显式空范围仍拒绝）；移除应用内写操作重复授权卡；新增 16 个 CRUD/恢复/导入/移动能力；课堂与学习任务支持状态修改。 |
| Ice 真实写入 | 未调用写工具却声称「已修改/已生成/已完成」时自动纠偏最多 2 次，仍不调用则以 `execution_failed` 如实失败；备考页自动跟随 AI 另存的最新考点梳理，主动查看历史旧版时不跳走。 |
| 版本与更新说明 | 版本号统一升级至 319.0.7；设置 › 关于与首次更新说明加入 319.0.7 条目。 |

## 三、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0；1637 files，**0 errors / 0 warnings**。 |
| 设置定向测试 | `AboutCard.test.ts`：1 文件 3/3 通过（版本显示 319.0.7，不再显示 319.0.6）。 |
| 全量测试 | `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1`：**225 文件 2029/2029**，120.73 秒，退出码 0。 |
| 生产构建 | `npm run build`：退出码 0，8.47 秒；仅既有大分块提示。 |
| 服务端 web-import | `npx vitest run scripts/web-import.test.mjs --reporter=dot`：5/5 通过（含 strict feed XML）。 |
| 真实五源 strict 抓取 | 临时启动数据服务逐一请求 5 个默认源：全部 HTTP 200；直连失败的三源经本机系统代理成功。 |
| 密钥扫描 | dist 扫描 524 文件，命中 0。 |
| `npm run beta:build` | 退出码 0；Vite beta 构建 9.03 秒；Rust release 编译 1m11s；生成 `Learning OS Beta_319.0.7_x64-setup.exe`。 |
| 安装与启动 | 静默安装退出码 0；安装版本 `319.0.7`；正常启动窗口标题 `Learning OS Beta`、响应正常；健康接口 200。 |
| 实机 CDP 验证（安装后的 Beta） | 进入今日推送点击刷新成功获取 3 篇（The Conversation、中国日报双语、阮一峰），无来源错误、摘要无原始 HTML；点击「浏览器打开」弹出独立文章窗口（目标 URL 与标题正确）；书架显示 3 个按课程拆分文件夹（数学分析 5 份、概率论与数理统计 3 份、线性代数 4 份）与独立英语资料文件夹。验证完成后已关闭调试启动并正常重启 Beta。 |

日志：`docs/reports/beta-319.0.7/build.log`。

## 四、未做与限制

- 未执行 git 提交/推送；工作树仍包含未提交改动。
- 未做代码签名与发布到 R2/CNB/官网；安装包仅保存在本地 `release/desktop/beta/`。
- 实机验证覆盖今日推送、浏览器阅读窗口和书架课程文件夹；Ice 真实模型对话与考点梳理自动跟随通过自动化测试覆盖，未在安装后的 Beta 中发起真实模型请求。