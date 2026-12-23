# 运行性能优化与桌面 Ice 大小调节

日期：2026-12-23

## 做了什么

### 1. 降低主窗口渲染与 GPU 开销

- `src/components/glass/liquid.ts`：移除每个玻璃按钮/开关/滑块上的 SVG `backdrop-filter: url(#lg-N)`（feImage + feGaussianBlur + 3×feDisplacementMap + feColorMatrix + feBlend）和位移图 canvas/缓存/ResizeObserver/rAF；保留 `liquid` action 接口和按住时的弹性形变。`liquidSupported()` 改为恒返回 `false`（不再启用 SVG 折射）。
- `src/styles/glass.css`：`.lg` / `.lg-fallback` 统一为轻量 `backdrop-filter: blur(10px) saturate(1.5)`。
- `src/styles/tokens.css`：`--glass-blur` 从 18px/16px 降到 12px；`src/styles/material.css` 的 `--glass-blur: 22px` → `12px`。
- 去掉内容卡片/按钮/顶栏等大面积模糊：
  - `src/styles/app.css`：非阅读态 `.tile-card`、`.btn`、`.v-surface` 移除 `backdrop-filter`。
  - `material.css`：`.topbar` 移除 `backdrop-filter`。
  - `DailyPushCard.svelte`、`DailyPushPanel.svelte`、`DiscoverPane.svelte`、`ReadingHomeView.svelte`、`SitesView.svelte`、`App.svelte`（移动底栏）、`TodayView.svelte`（天空轨道）、`DesktopTitlebar.svelte`（聚焦态）、`Onboarding.svelte` 移除对应的大面积 `backdrop-filter`，需要保留遮罩感的地方改用高不透明度纯色背景。
- `src/components/SolarJourneyBackdrop.svelte`：3 张 2K 天空图只在激活阶段设置 `background-image`；去掉 `will-change`、`transform: scale`、`filter`/`background` 过渡；只保留 300ms `opacity` 切换；暗色主题不再叠加 `filter: brightness`。
- `src/components/AirSkyStage.svelte`：天空照片同样只在可见阶段设置背景图。
- `src/components/english/FloatingWordsBackdrop.svelte`：删除 `pointermove` rAF 视差和跟随光斑，改为静态渐变光；环境飘词上限 14→6、生成间隔 1600ms→2800ms，保留标签页隐藏暂停和 `prefers-reduced-motion` 静态模式。

### 2. 桌面 Ice 桌宠降耗

- `src/components/ice/desk/IceSprite.svelte`：新增 `active` prop；空闲重绘间隔 94ms→260ms，活跃 49ms→60ms；页面隐藏时停止定时器；图片缓存仍最多 2 张。
- `src/components/ice/desk/IcePet.svelte`：
  - 气泡移除 `backdrop-filter`，改为 95% 不透明背景；移除入场关键帧和 `drop-shadow` filter。
  - 审批圆点从 `box-shadow` 脉冲改为 `opacity` 脉冲。
  - 页面隐藏（`visibilitychange`）时停止精灵重绘；`hidden` 状态与大小由状态事件同步。
  - 外层窗口保持原尺寸，内部 `.pet-canvas` 通过 `scale(var(--pet-scale))` 缩放内容。

### 3. 桌面 Ice 支持 4 档大小并持久化

- `src/views/SettingsView.svelte`：在「显示桌面 Ice 宠物」下新增「小 0.75 / 标准 1 / 大 1.25 / 特大 1.5」四个按钮；加载状态时回填当前大小；切换时乐观更新、失败回滚；带说明「大小只影响桌面 Ice 宠物；空闲时精灵会自动降频，尽量不占用电脑资源。」
- `src/components/ice/desk/deskTauri.ts`：`IceDeskStateView` 增加 `petScale?: number`；新增 `setIceDeskPetScale(scale)` 和 `listenDeskState(handler)`（监听 `ice-desk:state`）。
- `src-tauri/src/lib.rs`：
  - `IceDeskPrefs` 增加 `pet_scale: Option<f64>`，`IceDeskStateView` 增加 `pet_scale`。
  - 大小限制 0.75–1.5，默认 1.0；非法/非有限值回退或夹紧。
  - 新命令 `ice_desk_set_pet_scale`：仅允许 `main`/`pet`/`panel` 窗口调用；调整 pet 窗口逻辑尺寸为 164×224×scale，保持右下角锚点并夹紧到当前显示器可见范围，写回 `pet_x`/`pet_y`/`pet_scale` 并持久化，广播 `ice-desk:state`。
  - pet 初始窗口尺寸、默认位置、`position_panel_near_pet` 计算都使用缩放后的 pet 尺寸；`ice_desk_get_state` 返回 `pet_scale`。
  - `set_ice_desk_hidden` 的 `ice-desk:state` 改为广播到所有窗口，让 Settings 与 pet 保持同步。
- 桌宠窗口开始时创建、浮窗也恢复为启动时预创建并隐藏（见下方「回退的改动」）。

## 验证

### 自动检查

- `npm run check`：`1671 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`。
- `npx vitest run --maxWorkers=2`（本轮前端最终改动后）：239 个测试文件，2112 个测试全部通过（128.12s）。
- 最终 Rust 修复后重跑：
  - `cargo test --manifest-path src-tauri/Cargo.toml`：6 passed，0 failed（含 `pet_scale_defaults_to_one_and_clamps_to_supported_range`）。
  - `npx vitest run src/components/ice/desk --maxWorkers=2`：3 files，8 tests passed。
  - `npm run check`：0 errors，0 warnings。
- `npx --no-install tauri build --config src-tauri/tauri.beta.conf.json --no-bundle`：成功；先执行 `vite build`（8.11s，仅原有 chunk >400kB 提示），release 编译 54.15s。生成 `src-tauri/target/release/learning-os.exe`。

### 浏览器页面审计（dev 5174，隔离浏览器）

- 今天 / 阅读 / 英语 / 设置 / 词本：`svgFilters = 0`，`urlBackdropFilters = 0`，`cssFilterCount = 0`，`backdropFilterCount` 仅 2–7（小型滚动条、面板关闭按钮、阅读悬浮工具等）。
- 稳定后 `document.getAnimations()` 无无限动画；任务完成 600ms 时飘词 0；新建本地数据的首次引导页同样为 0 动画、0 无限动画。

### 隔离 Windows 桌面实测（release exe，临时 profile，CDP 9222，Windows 125% DPI）

- 修复后主窗口页面：`getAnimations() = []`，无限动画 0，`backdrop-filter` 仅 2 个（滚动条、面板关闭按钮）；桌面 Ice 页面：`getAnimations() = []`，无限动画 0，精灵 canvas 144×288。
- 静止采样（6 秒，按正确进程 CPU 差值）：隔离实例的 launcher、本地服务、WebView2 browser/gpu/utility/renderer 全部 **0.00% CPU**（此前脚本因 PowerShell 哈希键类型不一致把累计 CPU 误当增量，已修正）。
- Ice 大小端到端实测：
  - 默认 1.0：桌宠窗口物理尺寸 205×280（164×224 逻辑 × 1.25 DPI）。
  - 重启前在隔离 profile 写入 `petScale: 1.5` 启动：窗口 308×420；DOM `--pet-scale: 1.5`。
  - 通过 CDP 调用 `ice_desk_set_pet_scale({ scale: 0.75 })`：返回 `petScale: 0.75`，窗口变为 154×210，位置仍贴屏幕右下并在屏幕内；pet 页面实时收到事件，`--pet-scale` 变为 `0.75`，窗口内坐标 124×168；`ice-desk.json` 同步写入 `petScale: 0.75`。
  - 调用 `scale: 2.5`：夹紧为 `1.5`，窗口 308×420，位置仍留在屏幕内。
  - 浮窗在 scaled pet 附近定位：420×660 逻辑 = 525×825 物理，开启 18ms、关闭 9ms，主窗口 CDP 仍可正常响应；`ice-desk:state` 返回 `panelOpen` 正确。
- 浮窗预创建隐藏：启动后 `panel.html` 页面存在但窗口 `vis=False`；不再在命令里首次创建。

## 回退的改动与原因

- 曾尝试把 `ice-panel` 改为首次 `show_panel` 时懒创建，以省掉隐藏 WebView 的内存。隔离实测发现：在同步 Tauri 命令里调用 `WebviewWindowBuilder::build()` 会创建出窗口句柄但页面停在 `about:blank`，主线程挂起（表现为窗口拖不动、CDP 超时）。已恢复为启动时在 `ensure_ice_windows` 里预创建 `ice-panel`（`visible(false)`），`show_panel` 只负责定位/显示/聚焦/发 snapshot。修复后重新构建并验证开启/关闭正常。
- 之前测试时该隔离测试窗口曾短暂出现在用户桌面上并把用户拖动卡住；测试进程已全部停止，正式版配置未被修改（`%APPDATA%\com.learningos.desktop.beta\ice-desk.json` 最后修改时间仍为 14:16:25），临时目录、端口 5174/5190/5191/9222/9333 已清理。

## 关于“电脑卡顿是不是 Learning OS 导致”

- 修正采样后，当前机器 5 秒采样中最高的是 Taskmgr 5.9%（采样自身）、nvcontainer 2.5%、Chrome 2.2%、Claude 1.9%、以及其他应用 1–2%；当时没有 Learning OS 正式版进程在运行，也没有发现持续高 CPU 的进程。因此仅凭这次采样，无法把“此刻的卡顿”归因给 Learning OS。
- 但旧版本确实存在多项会拖慢机器的问题：大量 SVG 液态玻璃滤镜和 22–24px 大面积 `backdrop-filter`、天空背景持续过渡、环境飘词/指针光斑、桌面 Ice 47–94ms 持续重绘和持续滤镜；且之前观察到正式版长时间运行后主 WebView2 renderer 私有内存曾达到约 814MB。因此使用旧版并开着这些页面/桌宠时，Learning OS 是加重卡顿的合理来源之一；本轮已针对这些点优化。

## 未做 / 当前状态

- 未执行 `git commit` / `git add` / `git push` 等 git 状态修改。
- 未重新打包签名安装 Beta；当前机器已安装的 Beta 319.0.7 不包含本轮改动。
- 未做长时间（数小时）内存 soak 测试；隐藏的 Ice 浮窗仍会常驻一个 WebView renderer（约 45–50MB 工作集），这是为避免同步命令创建窗口死锁而保留的稳定方案。
- 未解决之前观察到的长时运行主 renderer 814MB 私有内存问题（可能来自阅读/图片缓存/PDF 等），本轮只确认了静止与切换页面后的动画/滤镜占用。