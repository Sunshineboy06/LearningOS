# Ice 通用页面控制（每一个按钮 / 输入框都能控制）— coordinator 报告

日期：2026-12-23
范围：让 Ice 不再依赖各页面手工声明少量动作，而是能看到并操作 Learning OS 当前页面上所有可见（含屏幕外）的按钮、链接、标签页、输入框、下拉框、开关与弹窗控件。

## 解决了什么

1. **页面控件自动发现**
   - `src/components/ice/host/pageContext.ts` 新增 `collectInteractiveControls()`，扫描 `document.body` 中的：
     - `button`、`a[href]`、`summary`、`input`、`textarea`、`select`、`[contenteditable]`
     - `role="button/tab/link/checkbox/radio/switch/menuitem/option"`
     - `[data-ice-control]`
   - 每个控件生成 `IcePageControl`：`target`、`label`、`role`、可选 `state` / `hint` / `disabled` / `options`。
     - 标签提取顺序：`data-ice-label` → `aria-labelledby` → `aria-label` → 关联 `<label>` / 包裹 label → `placeholder` → `title` → 可见文本 / `img alt` / `svg title`。
     - 状态会告诉 Ice：已勾选/未勾选、已选中/未选中、已展开/已收起、已按下/未按下、已禁用、下拉当前值及可选项。
     - 不在屏幕内但已渲染的控件也会列入，并标注“在屏幕外，操作时会自动滚动”。
   - 隐藏元素（`display:none` / `visibility:hidden` / `hidden` / `opacity:0`）、Ice 自身悬浮 UI（`[data-ice-host]` / `[data-ice-panel]` / `[data-ice-pet]`）、内嵌伴学面板 `.companion` 会被排除，避免 Ice 操作自己。
   - 弹窗 / Dialog 即使挂载在 `.main-area` 之外（直接挂在 `body`）也能被发现。

2. **上下文暴露稳定 target 并纳入可执行动作**
   - `src/lib/types.ts` 增加 `IcePageControl`，`IcePageContext.controls?: IcePageControl[]`。
   - `src/lib/ice/context.ts` 的 `snapshot()` 保留最多 200 个控件；`availablePageActions` 上限提高到 280，确保 `controls` 的 target 都可执行。
   - `IceHost.svelte` 用 `WeakMap<Element, string>` 给每个控件分配稳定 `ctlN` 形式 target，DOM 保留期间跨采样不变；新增控件会获得新 target。
   - 所有控件 target 会自动加入 `availablePageActions`，并以通用 `IcePageAction` 注册；`open_panel`（点击）、`focus`、`scroll`、`highlight`、`fill` 均可用。
   - `IceHost` 增加 `MutationObserver`（childList + 关键属性，160ms 防抖），页面动态出现/隐藏控件（打开弹窗、切 tab、加载完成）时自动刷新上下文并通知桌面快捷窗。

3. **新增通用 UI 工具**
   - `ui.click`：点击当前页面上的按钮、链接、标签、开关或菜单项（`target` 取自 `page.controls`）。
   - `ui.fill`：填写输入框、文本域，或按选项文字/值选择下拉项；支持复选框/单选框（`true/false/勾选/选中`），空文本可清空。
   - `ui.fill` 通过原生值 setter + `input`/`change` 事件写入，兼容 Svelte `bind:value`；不暴露输入框当前值（尤其密码框），只暴露标签与状态。
   - `ui.click` 对屏幕外控件会先自动滚动到视口；若点击触发路由跳转，会等待路由提交（最多约 4.5 秒，主要覆盖开发环境懒加载首次编译）后再返回新页面 `controls` 回执，避免下一步拿到旧页面。
   - `src/lib/types.ts` 的 `IceUiEffect['type']` 增加 `fill`；`gateway.ts` 将 `ui.click` 映射为 `open_panel` 点击效果、`ui.fill` 映射为 `fill`；`effectQueue.ts` 与 `IceHost.svelte` 执行链同步支持 `fill`。
   - `turn.ts` 的 Ice 系统提示已补充说明：`page.controls` 列出所有控件，用 `ui.click` / `ui.fill` 操作，下方看不到可先 `ui.scroll`；回执会带回新的 `page.controls`。

4. **兼容已有语义动作**
   - 原有 `open_reader_chat`、`focus_reader_chat`、`open_shelf`、`open_ice` 等语义动作继续保留；`ui.click` 也可以直接点击这些已声明 target。
   - 桌面快捷窗仍委托主窗口 `IceHost` 执行；主窗口上下文中的 `controls` 会随 `IcePageContext` 传到快捷窗，因此快捷窗里的 Ice 也能操作主窗口页面。

## 未做 / 边界
- 原生 OS 文件选择框、系统标题栏按钮、Tauri 窗口本身无法通过 DOM 控制；`input[type=file]` 只能点击打开系统选择器，不能用 `ui.fill` 填充文件路径。
- 折叠菜单 / 未打开的弹窗 / 未选中的 tab 面板如果 DOM 尚未渲染，需要先点击打开入口，之后控件会自动出现在下一次上下文里。
- 单个页面最多列出 200 个控件（防止上下文过大）；更长的列表需要滚动或先缩小视图后再操作。
- 未给通用 `ui.click` 增加额外授权确认，点击后由页面本身已有的确认弹窗/二次确认保护（如删除确认）；若后续希望危险按钮统一走 Ice 授权卡，可再单独加规则。
- 未提交、未打包；桌面安装包与正式版未改动。

## 验证结果

- `npm run check`：1671 files，**0 errors，0 warnings**。
- `npx vitest run --maxWorkers=2`：**239 files / 2109 tests passed**。
- `npm run build`：成功（仅原有 chunk 体积提示）。
- 新增/更新测试：
  - `pageContext.test.ts`：控件发现、标签/角色/状态/选项、隐藏与 Ice 自身 UI 排除、弹窗发现、快照深拷贝。
  - `actions.test.ts`：`fill` 对 input / textarea / select / checkbox 的写入与事件、只读/禁用/无选项失败。
  - `IceHost.test.ts`：真实 DOM 动态新增按钮与输入框被发现；通过 `open_panel`（点击）打开弹窗后回执带出新弹窗按钮并再次点击成功；通过 `fill` 写入输入框。
  - `runtime.test.ts`：`ui.click` / `ui.fill` 的 gateway 映射与未声明 target 拒绝。
- 浏览器隔离预览（5174）实测：
  - 首页 `getIcePageContext()` 自动列出 17 个页面控件（侧栏/导航/主题/今日阅读入口等）。
  - 用 `executeIceTool('ui.click')` 点击“阅读空间”：hash 切到 `#/reading`，回执与当前上下文均为 `page: reading`。
  - 点击 `role=tab` 的“书架”：tab 状态正确从“未选中”变为“已选中”，回执 `tab: shelf`。
  - 通过 `ui.fill` 填写导入页“粘贴正文”输入框，真实 DOM value 与 Svelte 状态同步更新。
  - 测试用预览服务已停止；未触碰正式版数据目录。

## 已知问题 / 后续可选项
- 个别页面按钮若既无文本、无 `aria-label`、无 `title`、无 `placeholder`，会退化为“按钮/链接/输入框”通用标签；目标仍可点击，但模型辨识度较低。此类按钮可补 `aria-label` 或 `data-ice-label`。
- 纯 `onclick` 的 `div`/`li` 若没有语义 role 或 `data-ice-control` 不会被自动扫描；当前 UI 的主要交互控件均为 button/a/role 控件。
- 同页锚点（只改 hash 不切路由）点击时，`ui.click` 可能等待路由变化最多约 4.5 秒才返回；不影响功能。