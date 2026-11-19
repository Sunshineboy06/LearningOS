# 桌面 PWA 停服冷启动修复

Chrome 和 Edge 的隔离安装版均通过停服冷启动、拒绝不完整更新、切换完整版本及原生标题栏变色验证。安装态使用测试专用应用标识和配置，在 `http://localhost:5180/` 冷启动，并实际关闭预览监听。

## 根因

旧 worker 安装时用 `cache.addAll()` 预缓存清单，只验证 HTTP 请求成功。重建期间如果新 `sw.js` 已可访问，而同一构建的入口脚本缺失，Vite 的 SPA 回退会给脚本 URL 返回 HTTP 200 的 `text/html`。旧 worker 把这个响应写进 B 的缓存，进入 waiting。旧应用窗口退出后，B 激活并按版本清理掉完整的 A。停服再次冷启动，浏览器能取到 B 的 HTML，但执行不了被替换成 HTML 的入口脚本。书架没有挂载，主题初始化也没有执行。复现后只把缺失文件放回同一个 B，已激活的 worker 仍命中错误缓存。

旧导航还会优先接受服务器的 HTML。即使新版预缓存尚未就绪，旧 worker 也可能把新版 HTML 交给页面，让页面依赖旧缓存里没有的新资源。M6 以前的 `Vary: Origin` 问题是另一条历史路径。当前版本已含 `ignoreVary` 修复，完整 A 的停服对照组正常。[M6 修复记录](core-M6.md)

Edge 原生安装对照中，白屏时标题栏取样为 `#f4f6fa`，即默认色。用户现场看到的深蓝色属于未复现的具体表现，现场旧配置和缓存内容未经读取。应用文档未加载时，页面无法向浏览器提供当前主题色。Chromium 优先使用已加载页面的 `theme-color`，并在没有可用页面颜色时使用安装清单的颜色。实测普通 `--app=` 窗口的边框保持灰色，独立安装并通过 `--app-id` 启动后随主题变化。[Chromium 标题栏颜色实现](https://chromium.googlesource.com/chromium/src/+/adc0b917f1415d7a64f4921db53dd2b25b99b7fd/chrome/browser/ui/web_applications/web_app_browser_controller.cc#424)

## 改动

- 构建插件在 Vite 完成懒加载分块的最终改写后计算各应用壳文件的 SHA-256，将摘要和文件列表写入 `precache.json` 及本次构建的 `sw.js`。复算落盘的 57 项，摘要全部匹配。[构建插件](../../vite.config.ts)
- Worker 使用 Fetch 的 `integrity` 校验每个预缓存响应。返回错误内容、资源缺失或下载失败都会使本次安装失败，保留当前版本。已受控的应用入口从当前 worker 的缓存取 HTML，应用壳资源也限定在该版本。完整 B 等待接管时仍运行 A，接管后才读取 B。词典仍按独立版本更新，API 请求继续走直连。[Service Worker](../../public/sw.js)
- 站内安装入口等到 worker 已激活并接管页面才开放。页面接管到新版本后重新加载，即使更新提示曾被关闭也能切换。保留原有标题栏联动，`theme-color` 在页面加载后由 `--paper` 同步，应用清单提供启动默认色。本阶段无须 Antigravity 修改界面。[离线初始化](../../src/components/offline.svelte.ts) · [主题同步](../../src/components/theme.ts) · [安装清单](../../public/manifest.webmanifest)

## 浏览器验证

| 场景 | 结果 |
| --- | --- |
| 修复前的 Edge 安装版 | 完整 A 停服可开。撤走 B 的入口脚本，预览返回 200 HTML，旧 worker 仍安装 B。退出并确认 5180 拒绝连接后，冷启动只剩 B 的壳缓存，书架未挂载。恢复 B 原文件后，同版本冷启动仍白屏。[对照结果](../../scripts/.cache/fix-pwa-launch/run-S30o9r/results.json) · [白屏原生窗口](../../scripts/.cache/fix-pwa-launch/run-S30o9r/offline-after-incomplete-B-window.png) |
| 既有坏缓存恢复 | 保留测试应用的安装标识和配置，启动修复版预览并完成更新。停服、完全退出浏览器并用同一应用 ID 重开，书架正常，缓存仅剩已校验的新壳。[恢复记录](../../scripts/.cache/fix-pwa-launch/run-m3Dik2/results.json) |
| 修复后，停服和重建 | 两款浏览器均保留 A，拒绝夹带 HTML 的 B。实际停服后仍挂载 A 的书架。恢复完整 B，更新等待期间保持 A。应用更新、退出浏览器并停服后，冷启动从 B 缓存挂载完整书架。[Chrome](../../scripts/.cache/fix-pwa-launch/run-OncbqE/results.json) · [Edge](../../scripts/.cache/fix-pwa-launch/run-zIGJ9c/results.json) |
| 修复后，原生标题栏 | 两款安装版停服后切换主题。书房浅色 `#f5f1e8`、薄荷浅色 `#f3f8f7`、晴紫深色 `#141321`、晨雾深色 `#121520`，各项均为 `--paper`、`theme-color` 与 Windows 标题栏像素三者相等。[Edge 薄荷浅色](../../scripts/.cache/fix-pwa-launch/run-zIGJ9c/薄荷-light-window.png) · [Edge 晴紫深色](../../scripts/.cache/fix-pwa-launch/run-zIGJ9c/晴紫-dark-window.png) |
| P01、P02、P03、P07、P09 | Chrome 157.0.8103.40、Edge 158.0.4370.26 各 5/5。包括干净配置预缓存、词典下载、模拟断网、清单可安装性、四主题八种深浅色的 DOM 校验。[结果](../../scripts/.cache/verify-full/run-eAOrfq/results.json) |
| P04、P05、P06 | 独立 M6 生命周期脚本在 Chrome 和 Edge 均通过。包括真实停服刷新、普通构建更新及词典下载中途失败后保留旧版本。API 401 旁路、Vary 对照、开发模式门控和启动批处理解析也通过。[Chrome](../../scripts/.cache/verify-M6/lifecycle-uRAxkk/results.json) · [Edge](../../scripts/.cache/verify-M6/lifecycle-nM3lCv/results.json) |

标准 `npm.cmd run start` 在沙箱里因 Vite 默认加载配置时无法访问上级目录而退出，没有执行 `--open`。复现及安装验收使用相同的 Vite 生产构建和 localhost:5180 预览，通过 `runner` 加载配置。测试浏览器使用新建用户目录。按应用标识只安装、卸载本次测试应用。登录、AI 配置和真实密钥均未使用。`wb2api-panel` 配置未读取。

## 工程检查

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.fix-pwa-runner.mjs` | 退出 0，0 错误、0 警告。临时配置已清理。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、208 项通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/fix-pwa-build` | 退出 0，189 个模块，Vite 构建用时 2.35 秒。保留既有 PDF.js 懒加载分块的 414.89 kB 提示。 |
| `node scripts/e2e/full.mjs --only=P01,P02,P03,P04,P05,P06,P07,P09` | 退出 0。该入口实际登记 P01、P02、P03、P07、P09，两款浏览器各 5 项通过。P04–P06 由 `verify-M6-lifecycle.mjs` 补齐，两次脚本均退出 0。 |
| `node scripts/e2e/fix-pwa-launch.mjs --installed` 及 `--browser=chrome` | 两次均退出 0，各 10 项通过。两次均确认卸载本次安装的测试应用。 |
| `node scripts/e2e/fix-pwa-launch.mjs --installed --baseline-dir=scripts/.cache/fix-pwa-launch/run-wtI6Y7` | 退出 1。修复前对照按预期有 3 项失败，坏缓存恢复项通过，测试应用已卸载。 |
| `git diff --check` | 退出 0。本次只执行了只读 Git 命令。验收期间 HEAD 从 `15f048e` 变为 `aa8358b`，该提交由本次操作之外产生。 |

不传 `runner` 时，`check`、`test`、`build` 都遇到沙箱目录访问限制。只在测试命令和临时配置中切换加载方式，项目原有命令入口保持原样。

专项浏览器均已关闭，测试应用已卸载，专项测试用户目录已删除。测试端口 5180、5181、5184、5196 全部拒绝连接。本次启动的 Node 进程已退出，原有的 6 个 Node 进程仍在。随后启动的其他 Edge 进程未操作。沙箱拒绝了清理通用回归脚本所留配置目录的单独递归删除命令，这些目录仍在 `scripts/.cache/` 内。

## 启动脚本评估与使用条件

沿用每次构建后预览的现有启动路径。本机一次样本中，构建约 2.35 秒，直接预览已有产物到首个 HTTP 200 约 0.67 秒。后续若要跳过构建，应以覆盖源码、公共资源、构建配置和依赖锁文件的指纹与完整产物检查为依据。仅判断 `dist` 存在或比较目录时间会放过缺文件和交叉版本，本次不引入这一风险。

已缓存坏版本或尚未取得离线壳的浏览器需要在本机服务启动时成功取得一次新版本。旧窗口出现更新按钮时可完成更新，或关闭全部旧应用窗口让已下载的新 worker 接管。浏览器清除站点缓存后也需要重新准备应用壳。用户既有浏览器配置、已安装应用和工作区先前的 `dist` 没有被替换。无需新增依赖或修改公开接口。
