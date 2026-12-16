# ui-V3a · 桌面壳一体化标题栏与快捷键接入

2026-12-16，协调者（Claude）。承接 `docs/reports/core-V3a.md` 与 `docs/requests/core.md` 的「core-V3a 桌面壳导出与一体化标题栏」。

## 做了什么

- **契约**：`src/lib/index.ts` 导出 8 个桌面壳函数，`contract.test.ts` 已登记：
  `isDesktopShell`、`minimizeWindow`、`toggleMaximizeWindow`、`isWindowMaximized`、
  `closeWindow`、`startWindowDragging`、`onWindowMaximizedChanged`、`onDesktopOpenCompanion`。
  - 它们从新文件 `src/lib/desktop-api.ts` 导出：一组懒加载包装，非桌面环境不加载 `./desktop` 和 `@tauri-apps/api`。
  - 原因：直接从 `./desktop` 导出会把它拉进首屏，gzip 达到 125.08 kB，并触发 Vite「既动态又静态导入」警告。
  - `onDesktopFileDrop` 与 `DesktopConfig` 暂未导出，界面目前用不到；拖入走 Core 的合成 DOM 事件，已能用。
- **标题栏** `src/components/DesktopTitlebar.svelte`：
  - 只在 `isDesktopShell()` 为真时渲染，高 32px，固定在窗口顶部。
  - 左侧是拖拽区（图标 + 「Learning OS」）：按住拖动窗口，双击最大化或还原。
  - 右侧是最小化、最大化/还原、关闭三个按钮；最大化图标随窗口状态切换，悬停关闭按钮时变红。
  - 拖拽用 `startWindowDragging()`，不依赖 `data-tauri-drag-region`。
- **让出标题栏高度**：
  - 桌面壳下在根元素上设 `--titlebar-h: 32px`；浏览器里不设，按 0 计算，布局不变。
  - `.app-shell` 顶部留出这段高度，左侧栏的 `top` 改为这个变量。
  - 12 处吸顶元素的 `top` 都加上了这个变量：阅读器顶栏、双语栏、考试页侧栏、课堂板书/侧栏、听力播放器、模拟考头部、素材栏、站点页。
  - 两处按视口算高度的侧栏，也减掉了这段高度。
- **全局快捷键**：
  - `companionHotkey.ts` 新增 `openCompanion()`：只打开、不关闭；面板原本开着时保持开着。
  - App 通过 `onDesktopOpenCompanion` 接住 `Ctrl+Shift+J`；当前页没有伴学时显示原有提示。
  - 应用内的 `Ctrl+J` 仍是开关。
  - Core 的兜底逻辑（模拟一次 `Ctrl+J`）在有监听者后不再触发。
- 测试：`companionHotkey.test.ts` 加 1 项，contract 多 8 项。

## 验证

- `npm run check`：`COMPLETED 1094 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`。
- `npm test`：`Test Files 61 passed (61)`，`Tests 624 passed (624)`。
- `npm run build`：
  - 通过；入口 `index-*.js` 为 369.60 kB，gzip 123.51 kB（V3a 后为 122.78 kB，预算 126.42 kB）。
  - `desktop-*.js` 仍是独立懒加载分包（gzip 1.97 kB）。
  - 唯一提示是原有的 pdf 分包超过 400 kB。
- 浏览器（`127.0.0.1:5173`，测试后已删除该地址的 IndexedDB 和 `lo.*` 本地存储）：
  - **普通网页**：没有标题栏；`--titlebar-h` 未设；左侧栏 `top` 为 0px，`.app-shell` 顶部留白为 0px。
  - **模拟桌面壳**（注入假的 `__TAURI_INTERNALS__` 后重新挂载 App）：
    - 标题栏 32px，左侧栏 `top` 与 `.app-shell` 顶部留白均为 32px；
    - 点击三个按钮依次调用 `plugin:window|minimize`、`plugin:window|toggle_maximize`、`plugin:window|close`；
    - 在拖拽区单击调用 `plugin:window|start_dragging`，双击调用 `plugin:window|toggle_maximize`；
    - 1280×800 下首页与阅读器截图正常，阅读器滚动后顶栏吸附在标题栏下方。

## 没做什么 / 已知问题

- 没有在真正的 Tauri 窗口里试（本轮没重新打安装包）。拖动、双击最大化、`Ctrl+Shift+J` 和拖入文件，要在 `npm run tauri dev` 或装好的安装包里再试一次。
- 弹窗和遮罩层（`inset: 0`）会盖住标题栏。这是有意为之：弹窗打开时窗口按钮暂时不可点，按 Esc 关闭弹窗即可。
- 若吸顶元素其实在内部滚动容器里，桌面壳下会多出 32px 空隙。只影响外观，浏览器里不受影响。
- 设置页的「桌面端状态」（端口、快捷键是否注册成功）没做，需要时再导出 `getDesktopConfig`。

## 补充：新 logo（同一轮）

- 设计：白色 L（书房窗框，底边像书页卷起）加从书页后升起的金色太阳 O，合读「Lo」；晨空蓝渐变底。
  - 源文件在 `docs/design/logo/`：`learningos-mark.svg`（圆角版）、`learningos-mark-fullbleed.svg`（满版，图案缩到 86%，给可裁切图标和苹果触屏图标用）、`preview.html`（各尺寸预览）。
- 替换位置：
  - `public/favicon.svg`；
  - `public/icons/` 下 4 张 PNG（512、192、可裁切 512、苹果 180），用 Edge 无界面模式按原尺寸渲染；
  - `src-tauri/icons/` 整套图标，用 `npx tauri icon` 由 1024 PNG 重新生成；
  - `launcher/LearningOS.ico`，复制自新的 `icon.ico`，重新编译启动器后生效；
  - 侧边栏和桌面标题栏的 logo 改为 `<img src="favicon.svg">`，不再内联旧图形。
- 检查：check 0/0；测试 624 项全部通过；构建通过，入口 gzip 123.43 kB。浏览器里侧边栏显示新 logo，测试数据已清理。
