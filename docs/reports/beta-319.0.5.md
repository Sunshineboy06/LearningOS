# Learning OS Beta 319.0.5 打包记录（2026-12-22）

## 一、交付

- 基线：`d43f7ab` + 当前工作树未提交改动（含另一窗口的设置板块修复与本轮阅读/备考/导航修复）。
- 产品名：`Learning OS Beta`；标识：`com.learningos.desktop.beta`；版本：`319.0.5`。
- 安装包：`release/desktop/beta/LearningOS-Beta-319.0.5-x64-setup.exe`（180,370,569 字节，172.01 MiB）。
- SHA-256：`A49712B9E0B6048D131F96E3438E6420BD0EADCD2D4AF0A50359C4635E2C5703`（同名 `.sha256` 已写入）。
- 已静默覆盖安装到隔离目录 `%LOCALAPPDATA%\Learning OS Beta`（退出码 0），启动后进程响应；`learning-os.exe` 版本 `319.0.5`；正式版 `E:\Learning OS` 未触碰。

## 二、与上一个 Beta（319.0.4）的主要不同

| 领域 | 本次变化 |
| --- | --- |
| 阅读空间 | 英语阅读入口统一迁入 `#/reading?tab=shelf&folder=english`；书架自动归类「课程资料」「英语资料」，其他资料默认平铺，可新建自定义文件夹并移动/重命名/删除；搜索与直达文件夹链接保留。 |
| 今日推送 | 预置阮一峰、中国日报双语、The Conversation、少数派、21VOA 五个常用来源；设置中可增删；桌面端抓取走本地数据服务严格模式（禁跳转、仅 HTML、2MB 上限）。 |
| 考点梳理 | 不再记忆或沿用旧版/跨科目版式，也不再注入上一版正文；每次按当前资料自由排版。 |
| 打印 / PDF | 移除被 WebView 拦截的 `window.open`，改为页内 `.print-only` 区域 + `window.print()`。 |
| 笔记返回 | 从备考考点梳理打开知识笔记后显示「返回考点梳理」，回到对应考试页；直接打开时仍返回知识库。 |
| 顶栏导航 | 主页左上角显示应用图标；进入其他页面后固定显示「返回」按钮。 |
| Ice / Coach | 移除 Ice 悬浮框和英语 Coach 输入框的旋转边框动画，保留静态聚焦反馈。 |
| 设置 · 离线与安装 | 桌面端明确显示界面与离线词典已内置，不再触发 Service Worker/离线词典下载；区块调整到设置页底部隐私说明旁；浏览器版保留原安装与缓存说明。 |
| 设置 · 本地功能包 | 移除下载来源下拉框；说明改为按需下载，发音评分包与英语语音包来自 CNB 仓库 `learningos-release`。 |
| 设置 · 本地功能包引导 | HowTo 的「下载来源」说明改为「按需安装」，与当前界面一致。 |

## 三、验证记录

| 验证 | 结果 |
| --- | --- |
| `npm run check` | 退出码 0；1633 files，**0 errors / 0 warnings**。 |
| 设置定向测试 | `AboutCard` / `LocalModelsCard` / `offline`：3 文件 23/23 通过。 |
| 全量测试 | `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1`：**223 文件 2011/2011**，131.92 秒，退出码 0。 |
| 生产构建 | `npm run build`：退出码 0，9.01 秒；仅既有 wasm/外部化/大分块提示。 |
| 密钥扫描 | `node scripts/release-desktop.mjs --scan-only --scan-dir dist`：517 文件，命中 0。 |
| `npm run beta:build` | 退出码 0；Vite beta 构建 8.66 秒；Rust release 编译 2m14s；生成 `Learning OS Beta_319.0.5_x64-setup.exe`。 |
| 安装与启动 | 静默安装退出码 0；`%LOCALAPPDATA%\Learning OS Beta\learning-os.exe` 版本 `319.0.5`；窗口标题 `Learning OS Beta`，进程响应；`GET http://127.0.0.1:5191/api/v1/health` 返回 200。 |

日志：`docs/reports/beta-319.0.5/build.log`。测试 stderr 保留既有样例文章访问 `127.0.0.1:3000` 的 `ECONNREFUSED / EACCES`，不影响断言。

## 四、未做与限制

- 未执行 git 提交/推送；工作树仍包含未提交改动。
- 未做代码签名与发布到 R2/CNB/官网；安装包仅保存在本地 `release/desktop/beta/`。
- 本轮桌面验证为安装、启动、版本与健康接口检查；未在 Beta 内完整走查全部交互。
