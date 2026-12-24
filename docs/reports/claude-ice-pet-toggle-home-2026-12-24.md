# 首页左侧栏新增 Ice 形象开关（2026-12-24，Claude）

## 做了什么

- 新增 `src/components/ice/desk/IcePetToggle.svelte`：
  - 仅在桌面壳（`isDesktopShell()`）显示，作为首页左侧栏底部的一行，位于「消息提醒」上方。
  - 样式与侧栏导航一致：`sparkles` 图标 +「Ice 形象」文案，右侧为 `GlassSwitch`；行高、圆角、内边距、hover 沿用侧栏 utility 行。
  - 挂载时读取 `ice_desk_get_state` 并监听 `ice-desk:state`，切换时调用 `ice_desk_set_hidden`；失败时回滚开关状态。
- `src/App.svelte`：
  - 在左侧栏 `.utilities` 内、消息提醒上方渲染 `IcePetToggle`，仅在首页（`route.name === 'today'`）显示。
- `src/views/SettingsView.svelte`：
  - 移除「显示桌面 Ice 宠物」开关及对应状态/逻辑，保留「Ice 桌宠大小」四档调节。
  - 说明文案更新为“Ice 形象的显示开关在首页左下角的消息提醒上方……”。
- `src/components/ice/desk/IcePet.svelte`：隐藏按钮提示改为“全局快捷键或首页消息提醒上方的开关可恢复”。
- 新增 `src/components/ice/desk/IcePetToggle.test.ts`：覆盖桌面壳渲染与切换、外部状态同步、失败回滚、普通浏览器不渲染。
- `src/views/TodayView.svelte` 已恢复，不再承载底部悬浮开关。

## 验证

- `node scripts/dev.mjs test src/components/ice/desk/IcePetToggle.test.ts src/views/TodayView.test.ts src/components/ice/desk/IcePet.test.ts`：3 个测试文件、6 项全部通过。
- `npm run check`：1704 个文件，0 errors，0 warnings。
- 隔离无头浏览器模拟桌面壳（1280×900，CDP 注入最小 `__TAURI_INTERNALS__` stub）验证：
  - 开关位于侧栏 `.utilities` 内（left 16，宽 175，高 42），底边 792 在消息提醒顶边 794 之上；消息提醒底边 836 在设置顶边 838 之上。
  - 图标与文案在左、开关在右；与侧栏对其，`position: static`，不遮挡主内容。
  - 点击后 `ice_desk_set_hidden` 依次收到 `true`、`false`，`aria-checked` 同步。
  - 离开首页（`#/settings?tab=reading`）后侧栏不再显示该开关；设置页显示「Ice 桌宠大小」，不显示旧开关，并显示新的位置说明。
  - 返回首页后开关重新出现。
  - 普通浏览器（非桌面壳）不显示该开关。

## 未做 / 说明

- 未重新打包安装版；桌面壳验证使用无头浏览器 + Tauri IPC stub，未启动真实 Tauri 桌宠窗口。
- 窄屏（≤900px）没有左侧栏，因此不显示该开关。
- 未触碰工作区中其他并行未提交文件。
- 变更尚未提交（等待用户指示）。