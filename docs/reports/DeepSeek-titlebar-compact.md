# 桌面标题栏改为常驻缩小（2026-12-19，DeepSeek）

## 背景与调整

先前按「顶部可以自动隐藏吗」实现了桌面端全局自动隐藏标题栏（默认隐藏、顶边唤出、外观开关）。用户试用后反馈：顶部隐藏后仍有缝隙、观感呆板，要求**顶部状态栏不隐藏，改为缩小填充缝隙即可**；同时要求后续不要每改一项就打包，等累计改完再统一打包。

## 最终改动

- 撤销全局自动隐藏实现：删除 `src/components/titlebarPref.ts`、`titlebarPref.test.ts`、`DesktopTitlebar.test.ts`，移除 `App.svelte` 中的自动隐藏偏好/状态/样式和 `SettingsView.svelte` 中的外观开关；`GlassScrollThumb.svelte` 恢复读取根 `--titlebar-h`。
- `src/components/DesktopTitlebar.svelte`：桌面标题栏保持常驻显示，高度由 32px 缩小为 **24px**；拖动区图标 14px、文字 11.5px、左内边距 10px，窗口控制按钮宽度 44px；阅读专注模式的原有顶边唤出/隐藏逻辑保留（默认高度回退值同步改为 24px）。
- `src/App.svelte`：桌面壳 `--titlebar-h` 根变量由 `32px` 改为 `24px`，所有页面顶部预留、侧栏起点、吸顶元素随之整体上移 8px，标题栏填满顶部区域，不再出现隐藏后的缝隙。

## 验证

- `npm run check`：0 errors / 0 warnings。
- 未重新打包 Beta/正式安装包（按用户要求先改完后续问题再统一打包）；当前本机已安装 Beta 仍为上一版自动隐藏构建，待统一打包后更新。

## 未做

- 未提交 git，未发布正式版。
