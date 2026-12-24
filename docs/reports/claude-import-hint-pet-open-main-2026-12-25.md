# 阅读导入提示与桌宠右键打开主窗口（2026-12-25）

## 做了什么

### 1. 阅读导入页的一次性操作提示
- `src/components/reading/ReadingImport.svelte`：
  - 首次进入导入页时显示一条提示条：“点右上角『导入文件』选择文件；也可以直接粘贴正文或网页链接。取消文件选择后仍会留在这个导入页。”带「知道了」按钮。
  - 提示只显示一次：首次展示即写入 `localStorage['lo.reading.importHint.v1'] = '1'`，之后进入导入页不再出现；点「知道了」立即隐藏。
  - 提示条放在导入页标题下方、表单上方，移动端自动换行。
- `src/components/tour/tours.ts`：阅读页导览中导入步骤同步说明「添加资料」会直接弹出文件选择并进入导入页。
- `src/views/ReadingHomeView.test.ts`：新增“提示只出现一次并记住已读”的回归用例。

### 2. 桌宠右键打开 Learning OS 主窗口
- `src/components/ice/desk/IcePet.svelte`：
  - 桌宠本体和状态气泡支持右键（`contextmenu`）：阻止默认菜单，调用 `showMainWindow()` 唤起主窗口。
  - 悬停提示改为实时响应：鼠标进入桌宠按钮区域即显示 Ice 风格的圆角描边气泡，离开即消失；每次悬停按 0/1 状态切换一次文案（第一次“左键打开快捷对话”，下一次“右键打开 Learning OS”，再回左键），悬停期间不使用计时器；点按、右键、开始拖动或隐藏桌宠时立即收起。有状态气泡时（如“等你确认”）优先显示状态气泡。
  - 去掉桌宠按钮和状态气泡上的原生 `title`（它会把左右键说明合并成无样式的系统提示框）；无障碍名称保留在 `aria-label` 中，操作说明通过自定义气泡展示。
  - 左键行为保持不变（打开/收起 Ice 快捷对话）。
- `src/components/ice/desk/deskTauri.ts`：新增 `showMainWindow()`，调用 `ice_desk_open_main`；新增 `listenPetHover()` 监听原生命中检测的悬停事件。
- `src-tauri/src/lib.rs`：
  - 新增命令 `ice_desk_open_main`，仅允许 `ice-pet` / `ice-panel` 调用；对主窗口执行 `unminimize()` → `show()` → `set_focus()`，最小化或位于其他窗口后面时会恢复并尝试置前。
  - 桌宠命中检测循环在光标进入/离开可交互区域时向桌宠窗口发送 `ice-desk:pet-hover` 事件，保证窗口开启鼠标穿透时气泡也能及时收起。
  - 新增 Rust 单测 `only_desk_windows_can_open_the_main_window`。
- `src/components/ice/desk/IcePet.test.ts`：覆盖悬停显示、左右提示交替、离开即隐藏、原生悬停事件同步、右键调用主窗口、阻止默认菜单、左键不误触。

## 实际验证

| 验证 | 命令/方式 | 结果 |
|---|---|---|
| 前端定向测试 | `node scripts/dev.mjs test src/views/ReadingHomeView.test.ts src/components/ice/desk/IcePet.test.ts` | 2 个文件、16 项全部通过（后续桌宠悬停改动后 `IcePet.test.ts` 3 项复跑通过） |
| 类型检查 | `npm run check` | 0 errors / 0 warnings（悬停改动后 1764 files） |
| Rust 单测 | `cargo test --manifest-path src-tauri/Cargo.toml` | 12 passed，0 failed |
| 隔离预览（浏览器） | `http://localhost:5175/#/reading`、`/pet.html` | 「添加资料」真实点击弹出文件选择器并进入导入页，取消后显示一次性提示条，刷新不再显示；桌宠预览中第一次悬停显示“左键打开快捷对话”、等待 1.8 秒不变，移开消失；第二次悬停显示“右键打开 Learning OS”、等待 1.8 秒不变；第三次悬停回到左键文案，且无原生 `title` |
| 桌面发布构建 | `npx tauri build --no-bundle` | release 构建成功（含最新 `dist`，未生成安装器） |
| 隔离桌面实例 | 临时 `APPDATA/LOCALAPPDATA/USERPROFILE/WEBVIEW2_USER_DATA_FOLDER`，数据端口 5191 / 网关 5190，主窗口与桌宠窗口移到屏幕外 | 主窗口最小化后等待 800ms 仍保持最小化；向桌宠发送右键消息后主窗口恢复（`IsIconic=false`），Ice 快捷对话保持隐藏；测试后已结束本实例进程并清理临时目录，5190/5191 已释放 |

## 未验证 / 风险

- 未重启用户当前运行的 Dev 桌面壳：新 Rust 命令 `ice_desk_open_main` 与 `ice-desk:pet-hover` 事件需要重新编译并重启 Dev 桌面壳后才会生效（前端热更新已包含新代码；旧桌面壳下右键会被前端静默忽略，悬停仍由页面指针事件驱动）。未重新打包安装器，仅执行了 `--no-bundle` 构建。
- 隔离桌面测试中 Edge WebView2 未开放 `--remote-debugging-port`，因此用 Win32 `SendMessage` 直接向桌宠 WebView 发送右键消息验证；这能证明“右键 → 取消主窗口最小化并显示”链路，但没有用真实光标点击验证窗口置前（`set_focus`）在 Windows 前台权限下的表现；该链路依赖真实点击带来的前台权限，与现有全局快捷键唤起主窗口使用相同的 `unminimize/show/set_focus` 调用。`ice-desk:pet-hover` 事件在隔离桌宠窗口内未单独抓取验证，只经过 Rust 编译/单测、前端 mock 回归与浏览器预览验证。
- 导入提示按 profile 的 localStorage 记住，如需重新看到，可清除 `lo.reading.importHint.v1`。
