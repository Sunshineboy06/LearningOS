# S2b 界面验收缺陷修复报告（ui）

> 对应任务：[docs/tasks/ui-S2b.md](../tasks/ui-S2b.md)  
> 问题来源：[docs/reports/verify-S2.md](./verify-S2.md)

## 一、问题根因与修复方案

### 1. 【高】阅读页词卡「收藏」按钮被视口裁切（G02、H01、L01）

- **真正根因**：
  1. **入场缩放动画导致高度测量低估 14%**：[WordCard.svelte](../../src/components/WordCard.svelte) 原先在 `$effect` 中通过 `cardEl.getBoundingClientRect().height` 测量词卡高度。而 `.word-card.is-desktop` 挂载时执行 `@keyframes card-grow`（起始帧 `transform: scale(0.86)`），即便在 `prefers-reduced-motion: reduce` 下，[tokens.css](../../src/styles/tokens.css) 采用的是 `animation-duration: 0.01ms !important` 而非禁用动画，因此在同步 `$effect` 测量瞬间仍处于 `scale(0.86)` 状态。`memory` 词卡真实排版高度为 `470 px`，被测成 `470 × 0.86 ≈ 404 px`；且组件没有挂 `ResizeObserver`，动画结束恢复 `scale(1)` 后 `cardHeight` 仍停留在 `404 px`。于是下边界夹紧算出 `top = 900 - 14 - 404 = 482 px`，动画展开至真实 `470 px` 后底部落到 `482 + 470 = 952 px`，将「收入词本」按钮（`893–935 px`）顶出 `900 px` 视口外。
  2. **向上翻转阈值被硬截断为 290 px**：原 `placeAbove` 判定使用 `Math.min(cardHeight + tabHeight, 290) + gap`，导致当词下方剩余约 `328 px`（不足以容纳 `470 px` 词卡）、而词上方有约 `480 px` 充裕空间时，仍强制把词卡放在下方并靠底边夹紧。
  3. **视口尺寸非响应式与底按钮随内容滚动**：原 `popoverStyle` 直接读非响应式 `window.innerHeight` / `window.innerWidth`，且桌面端 `max-height: min(74vh, 520px)` 未按顶部角标 + 上下留白（`54 px`）做严格上限约束；同时 `.card-save-btn` 原位于 `.card-body` 内部，内容偏长时会被滚出可视区。

- **修复改动**：
  - **[WordCard.svelte](../../src/components/WordCard.svelte)**：
    1. 改用不受 CSS `transform: scale(...)` 影响的 `cardEl.offsetHeight` 测量真实排版高度，并通过 `ResizeObserver` + `document.fonts?.ready` + 内容状态变化实时同步 `cardHeight`；
    2. 将视口宽高 `viewportW` / `viewportH` 纳入 `$state` 并监听 `window` 与 `visualViewport` 的 `resize` 事件；
    3. 修正 `placeAbove` 判断为 `spaceBelow < effectiveHeight + tabHeight + gap && spaceAbove > spaceBelow`，并以 `minTop = margin + tabHeight`、`maxTop = Math.max(minTop, vh - margin - effectiveHeight)` 严格将 `top` 夹紧在视口内；
    4. 桌面端 `max-height` 改为 `min(calc(100dvh - 54px), 520px)`，并将「收入词本」按钮 `.card-save-btn` 移出 `.card-body` 滚动容器作为底部固定操作区（`.card-body` 增加 `flex: 1; min-height: 0;`），保证任何内容长度与视口高度下收藏按钮始终完整可见且可点击。
  - **[TranslationCard.svelte](../../src/components/TranslationCard.svelte)**：同步排查发现译文浮卡存在完全相同的 `getBoundingClientRect().height` + `card-grow` 缩放低估与 `320 px` 翻转截断问题，一并按同等方案修复。

### 2. 【中】退出登录与注销账号确认弹窗未限制键盘焦点（U10）

- **根因**：[AccountSettingsCard.svelte](../../src/components/AccountSettingsCard.svelte) 中的退出登录弹窗与注销账号弹窗仅监听了 `Escape` 关闭，未在弹窗打开时拦截 `Tab` / `Shift+Tab`、未屏蔽背景页面交互（`.modal-scrim` 甚至是可 Tab 聚焦的 `<button>`），且关闭弹窗后未将焦点归还触发按钮。
- **修复改动（[AccountSettingsCard.svelte](../../src/components/AccountSettingsCard.svelte)）**：
  1. **背景 `inert` 隔离**：任一确认弹窗打开时，从 `.modal-backdrop` 沿祖先链向上遍历至 `document.body`，将所有不含弹窗的同级节点设为 `inert = true`（覆盖账号卡本身、设置页其余卡片及 `App.svelte` 顶栏/底栏），并在关闭或组件卸载时完整恢复原状；同时为 `.modal-scrim` 加上 `tabindex="-1" aria-hidden="true"` 移出 Tab 顺序；
  2. **弹窗内 `Tab` / `Shift+Tab` 闭环**：在键盘监听中动态收集当前 `role="dialog"` 内所有可用可聚焦控件，按 `Tab` 至末项回绕到首项、按 `Shift+Tab` 至首项回绕到末项（提交禁用期间则将焦点保持在 `tabindex="-1"` 的 `.modal-card` 上）；
  3. **关闭归还焦点**：打开弹窗前记录触发元素（并直接绑定「退出登录」「注销账号」按钮引用兜底）；通过 `Esc`、「取消」、「关闭」或遮罩关闭弹窗时先解除 `inert`，在 DOM 更新后把焦点归还对应触发按钮。

## 二、自测方法与实测结果

在生产构建 `dist/` 上使用本地静态 + 模拟 `/api/health`、`/api/auth/me` 服务驱动无头 Chrome（CDP），自动化验证以下全部场景（退出码 `0`）：

### 1. 阅读页词卡视口几何与可点击性自测
测试视口：`1280×900`（正常动画与 `prefers-reduced-motion: reduce`）、`1280×720`、`375×667`，依次点击顶部（首段 `dictionary`）、中部（`memory`）、底部（末段首词），等待入场动画结束后检查整卡（含桌面端顶部 `-25 px` 角标）与 `.save-btn` 边界及 `elementFromPoint` 命中：

| 视口与动态设置 | 位置 | 词 Y | `tabTop` | `cardTop–Bottom` | 按钮 `top–bottom` | 整卡在视口内 | 按钮可点 |
|---|---|---:|---:|---:|---:|---|---|
| `1280×900` 正常 | 顶部 | 100 | 139 | 164–562 | 503–545 | 通过 | 通过 |
| `1280×900` 正常 | 中部 `memory` | 522 | 19 | 44–512 | 453–495 | 通过 | 通过（并实点收藏/取消通过） |
| `1280×900` 正常 | 底部 | 833 | 344 | 369–823 | 765–806 | 通过 | 通过 |
| `1280×900` 减少动态 | 顶部 | 100 | 139 | 164–562 | 503–545 | 通过 | 通过 |
| `1280×900` 减少动态 | 中部 `memory` | 522 | 19 | 44–512 | 453–495 | 通过 | 通过 |
| `1280×900` 减少动态 | 底部 | 833 | 344 | 369–823 | 765–806 | 通过 | 通过 |
| `1280×720` 正常 | 顶部 | 100 | 139 | 164–562 | 503–545 | 通过 | 通过 |
| `1280×720` 正常 | 中部 `memory` | 432 | 15 | 40–508 | 449–491 | 通过 | 通过 |
| `1280×720` 正常 | 底部 | 653 | 164 | 189–643 | 585–626 | 通过 | 通过 |
| `375×667` 手机 | 顶部 | 100 | 260 | 260–667 | 607–649 | 通过 | 通过 |
| `375×667` 手机 | 中部 `memory` | 508 | 211 | 211–667 | 607–649 | 通过 | 通过 |
| `375×667` 手机 | 底部 | 498 | 204 | 204–667 | 607–649 | 通过 | 通过 |

### 2. 退出登录 / 注销账号确认弹窗键盘焦点自测
- **退出登录弹窗**：聚焦「退出登录」按 `Enter` 打开 → 初始焦点落在「保留本机数据并退出」；背景主题按钮与顶栏均处于 `[inert]` 状态；连续按 8 次 `Tab` 与 8 次 `Shift+Tab` 焦点全部在弹窗 4 个控件间循环（未逃逸）；按 `Esc` 关闭后 `[inert]` 数量归零，焦点准确回到「退出登录」按钮。
- **注销账号弹窗**：聚焦「注销账号」按 `Enter` 打开 → 初始焦点落在密码输入框 `#delete-account-password`；背景与顶栏均 `inert`；连续 8 次 `Tab` 与 8 次 `Shift+Tab` 均留在弹窗内循环；按 `Esc` 关闭后 `[inert]` 归零，焦点准确回到「注销账号」按钮。

## 三、工程检查与构建结果

在全部改动完成后运行以下三条命令（Windows PowerShell 7）：

1. **`npm run check`**（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`）：
   - 退出码 `0`，输出 `svelte-check found 0 errors and 0 warnings`
2. **`npm test`**（`vitest run`）：
   - 退出码 `0`，输出 `Test Files  15 passed (15)`，`Tests  208 passed (208)`
3. **`npm run build`**（`vite build`）：
   - 退出码 `0`，首屏入口 `dist/assets/index-DlPK_BSU.js` 为 `240.95 kB │ gzip: 84.96 kB`

## 四、本轮修改文件
仅修改界面所属文件，未触碰 `src/lib/**`、依赖清单或 git 状态：
- [src/components/WordCard.svelte](../../src/components/WordCard.svelte)
- [src/components/TranslationCard.svelte](../../src/components/TranslationCard.svelte)
- [src/components/AccountSettingsCard.svelte](../../src/components/AccountSettingsCard.svelte)
- [docs/reports/ui-S2b.md](./ui-S2b.md)
