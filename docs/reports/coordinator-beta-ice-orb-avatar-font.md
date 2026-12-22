# Beta：桌面 Ice 悬浮球、对话窗头像与界面字体

日期：2026-12-23

## 做了什么

- **桌面壳隐藏重复悬浮球**：`App.svelte` 向根级 `IceHost` 传入 `hideOrb={desktopShell}`；`IceHost.svelte` 在 `hideOrb` 为真时不再渲染主窗口的 `IceOrb`，但保留页面动作、授权卡、toast 与 UI 效果队列。Coach 路由上的 `Coach` 芯片不受影响；网页版仍保留原悬浮球。
- **对话窗头像换成 Ice 形象**：从 `public/ice/motion/idle.webp` 第 0 帧裁出 144×144 透明头像 `public/ice/ice-avatar.png`；`IceAvatar.svelte` 默认使用该形象，替换原笑脸占位 SVG，状态点、呼吸/说话动效与无障碍标签保持不变，自定义 `image` / `visual` 仍可用。主窗口 Ice 面板与桌面「Ice 快捷对话」窗口同步生效。
- **对话框打开时可见文字的字体**：`panel.ts` 补上 `@fontsource-variable/noto-sans-sc` 与 `lxgw-wenkai-screen-webfont` 的加载（与 `main.ts` 一致）；`IcePanelWindow.svelte` 的欢迎标题与说明改用 `--font-talk`（霞鹜文楷），标题、建议按钮、输入区与提示走 `--sans`（Nunito + 思源黑体）。未改 Ice 回复正文专用字体。

## 没有做什么及原因

- 没有重新打包或覆盖安装 Beta：用户当前正在运行已安装的 Beta（PID 41528），未经要求未中断或替换；这些改动需要重新打包安装后在桌面端可见。
- 没有调整网页版悬浮球：用户问的是桌面已有 Ice 桌宠形象时的重复入口，网页版没有独立桌宠窗口。
- 没有改写 Ice 回复正文的字体：用户明确说明指的是对话框打开时可见文字的字体。

## 命令结果

- `npm run check`：1658 files，0 errors，0 warnings。
- 定向测试：`IceAvatar.test.ts`、`IceHost.test.ts`、`CompanionPanel.test.ts`、`CoachVisual.test.ts`，4 个文件 69 项通过。
- 全量测试：`npm test -- --maxWorkers=2 --minWorkers=1` 运行 232 个文件，231 个通过、2066 项通过；唯一失败为既有时序波动 `scripts/data-migration.test.mjs`（`progress[0]` 读取过早）。
- 单独复跑 `npx vitest run scripts/data-migration.test.mjs --maxWorkers=1 --minWorkers=1`：1 个文件 7 项全部通过。
- `npm run build`：成功，✓ built in 8.59s。
- 隔离开发预览（5174）：
  - 主窗口 Ice 面板与 `/panel.html` 中两处头像均为 `./ice/ice-avatar.png`，图像 144×144 已加载。
  - `/panel.html` 欢迎标题/说明计算字体为 `--font-talk`，思源黑体与霞鹜文楷中文字形均加载成功；建议按钮、标题、输入区为 `--sans`。
  - 截图确认头像与字体显示正常。

## 桌面壳复核（2026-12-23）

- 说明：`http://localhost:5174` 是 Vite 浏览器预览（`isDesktopShell()` 为 false），没有独立 Tauri 桌宠窗口，因此按设计仍显示悬浮球；该端口已在验证后停止。
- 用带本次改动的源码执行 `npx tauri build --config src-tauri/tauri.beta.conf.json --no-bundle`（退出码 0，产物 `src-tauri/target/release/learning-os.exe`，171,700,224 字节，2026-12-23 1:44:14）。
- 使用独立临时 `APPDATA` / `LOCALAPPDATA` / `USERPROFILE` / `WEBVIEW2_USER_DATA_FOLDER`、隔离端口 5290/5291 启动该 exe，不触碰用户正在运行的 Beta。
- 关闭首次开场后，用 UI Automation 读取主窗口（今天页）全部按钮共 19 个；`orbButtons=[]`、`iceButtons=[]`，没有任何「打开 Ice 对话助手 / 收起 Ice 对话面板」等悬浮球按钮。
- 桌宠窗口 `Ice` 可见，按钮为「Ice 桌宠，点击打开快捷对话」「隐藏 Ice 桌宠」；隔离数据服务健康检查返回 `200`。
- 结论：桌面壳下悬浮球已隐藏，桌宠保留；浏览器预览保留悬浮球是预期差异。

## 已知问题

- 已安装的 Beta 仍是旧构建；本次修改尚未进入安装包。
- 主窗口在桌面壳下仍保留 `IceHost` 的页面效果、授权与 toast 能力；是否进一步把桌面 `open_ice` 动作接到快捷对话窗，可后续决定。

## 请求

无。
