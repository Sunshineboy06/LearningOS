# 任务 fix-pwa-launch — Codex：桌面安装版打不开，标题栏不随主题

用户现场：桌面「Learning OS」快捷方式是 Edge 安装的 PWA
（`msedge_proxy.exe --app-id=ncciflblnkklfmgockogignbogofggap --app-url=http://localhost:5180/`）。
当时 5180 端口**没有任何服务在监听**（没运行「启动 Learning OS.cmd」）。打开后不能正常使用，标题栏是 Windows 默认深蓝色，
不是 `theme-color`。用户 Edge Default 配置里存在 localhost:5180 的 service worker 注册记录。

设计承诺（M6）：安装后断网/本机服务关闭时也能从桌面图标打开。请查清为什么没兑现。

1. **复现**：用全新 Edge 配置，`npm run start` 安装 PWA → 关闭预览服务 → 从应用窗口重新打开（`--app-id` 或 `--app=`），
   记录看到的页面和标题栏颜色。另外复现「旧版本 SW 已安装、之后重新构建了 dist（新 precache 版本）、再关服务打开」的场景——
   用户机器上 dist 被多次重建过，怀疑是版本切换时旧缓存被清掉而新缓存没装完，或导航回退命中不到缓存。
2. **修复**（核心层，`public/sw.js`、`offline.svelte.ts`、构建插件）：服务关闭时打开必须显示完整应用；标题栏在页面加载后跟随
   `--paper`（manifest 的 `theme_color` 作为加载前默认）。如需界面改动，写清楚交给 Antigravity 的部分。
3. **启动体验**：评估是否让「启动 Learning OS.cmd」在 dist 已是最新时跳过构建、只启动预览，缩短启动时间（不改 package.json 的
   现有 script 名称，可新增）。
4. 回归：`npm run check`、`npm test`、`node scripts/e2e/full.mjs --only=P01,P02,P03,P04,P05,P06`（或现有 PWA 用例），Chrome 与 Edge。
   测试结束确认没有残留浏览器和 node 进程。

## 交付

`docs/reports/fix-pwa-launch.md`（简体中文）：根因、改法、复现与验证证据。不改变 git 状态，不碰用户自己的 Edge 配置和已安装应用。
