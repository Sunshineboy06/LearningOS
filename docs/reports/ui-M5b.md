# M5b 界面复测修复报告（ui）

> 对应任务：[docs/tasks/ui-M5b.md](../tasks/ui-M5b.md)  
> 复测依据：[docs/reports/verify-full-2.md](./verify-full-2.md)

## 一、问题根因与修复方案

### 1. D01（高）：阅读位置恢复仍然偏移（离开前 268 px，重开停在 210 px；减少动态效果时停在 0 px）

- **真正根因（两段触发链路）**：
  1. **离开阅读页时滚动位置被清零**：在 [App.svelte](../../src/App.svelte) 原 `commitRoute` 中，`window.scrollTo({ top: 0, behavior: 'instant' })` 写在 `doc.startViewTransition(...)`（以及无过渡时的非同步 `route = next`）之后、阅读页实际卸载之前。调用时 `ReaderView` 及其 11 个正文块仍挂载在 DOM 中，视口先被置回 `0`；随后视图卸载触发 `ReaderView` 的 `$effect` 清理函数，`computeScrollProgress()` 读到 `window.scrollY === 0`，把 IndexedDB 中原本的 `0.21509` 覆盖成 `0`（与 [scroll-app-back.json](../../scripts/.cache/verify-full-2/scroll-app-back.json) 观测一致）。
  2. **浏览器后退同样提前回滚**：走浏览器后退时，原生 `history.scrollRestoration` 在 `hashchange` 路由处理运行前就将 `window.scrollY` 拉回上一历史记录位置（[scroll-diagnostic.json](../../scripts/.cache/verify-full-2/scroll-diagnostic.json) 中为 `0`），紧接着卸载清理同样读到 `0` 并清零已存进度。
  3. **重开停在 210 px 的原因**：由于离开时已把 `loaded.progress` 覆盖为 `0`，[ReaderView.svelte](../../src/views/ReaderView.svelte) 中的 `restoreProgress(0)` 因 `if (progress <= 0.01) return;` 直接跳过滚动恢复；同时 `App.svelte` 原本仅在 `next.name !== 'read'` 时才清零滚动条，导致从书架点击靠下书封（居中滚动到 210 px）进入阅读页时，直接继承了书架页残留的 `window.scrollY = 210`（恰巧比 268 小 58 px，而在减少动画复测路线中则停在 0 px）。

- **修复改动**：
  1. **[App.svelte](../../src/App.svelte)**：
     - 在顶层副作用中设置 `history.scrollRestoration = 'manual'`（检测支持后启用），禁止浏览器后退/前进在 Hash 路由切换完成前抢先改动全局 `window.scrollY`；
     - 在 `commitRoute` 中统一封装 `applyUpdate()`：先执行 `flushSync(() => { route = next; })` 让旧视图（含 `ReaderView` 清理）完整同步卸载，再对**所有目标路由**（包括 `read`）执行 `window.scrollTo({ top: 0, behavior: 'instant' })`，既保证离开时不污染旧页滚动高度，也保证进入阅读页从干净的 `0` 开始恢复。
  2. **[ReaderView.svelte](../../src/views/ReaderView.svelte)**：
     - 在阅读滚动追踪副作用中校验当前路由仍指向本文章（`isCurrentArticleHash()` 校验 `#/read/<targetId>`），仅在仍在本文章页期间接收真实 `scroll` 事件并记录 `latestArticleScroll` 与 `hasDirtyScroll`；
     - 清理函数不再现场读取可能已受路由切换影响的 `window.scrollY`，仅当 `hasDirtyScroll` 为真（存在尚未落盘的真实阅读滚动）时写入 `latestArticleScroll`；
     - 将进度恢复阈值由 `0.01` 下调至 `0.001`（`restoreProgress` 与字体/帧后二次校准一致），确保微幅滚动同样精准恢复（与离开时滚动位置保持一致，在桌面 1280 与手机 375 宽度下均无顶栏扣减或残留偏移）。

### 2. M02（高）：深色配色下「收入词本」按钮与「词条」标签对比度不足

- **根因**：
  1. [LibraryView.svelte](../../src/views/LibraryView.svelte) 中 `.entry-btn` 硬编码了 `background: var(--green-800); color: #fff;`。深色模式下 `--green-800` 为亮文字色（如薄荷深色 `#5cd6c8`），与 `#fff` 组合导致白字配亮底（1.76–2.13∶1）。
  2. `.entry-tab` 硬编码了 `background: var(--green-800); color: var(--brass-soft);`，在书房深色下仅为 4.41∶1。若直接改为全局标签变量 `--card-tag-bg` / `--card-tag-fg`，虽然书房与晨雾深色通过，但 [tokens.css](../../src/styles/tokens.css) 中薄荷深色（`#fbdcae` / `#138076` = 3.64∶1）与晴紫深色（`#ffdcb3` / `#5b4fe0` = 4.43∶1）原本也低于 4.5∶1。

- **修复改动**：
  1. **[LibraryView.svelte](../../src/views/LibraryView.svelte)**：
     - 将 `.entry-btn` 改为复用主按钮语义变量 `background: var(--btn-bg); color: var(--btn-fg);`；
     - 将 `.entry-tab` 改为复用全局词卡角标变量 `background: var(--card-tag-bg); color: var(--card-tag-fg);`（与 `WordCard`、`TranslationCard`、`ReviewView`、`ReaderView` 统一）；
     - 复核已收藏态 `.entry-btn.is-saved`（`color: var(--green-800)` 配 `background: var(--brass-wash)`），八种组合均在 5.84–10.24∶1 之间，无需变更。
  2. **[tokens.css](../../src/styles/tokens.css)**：
     - 同步加深薄荷深色与晴紫深色的 `--card-tag-bg` 并提亮 `--card-tag-fg`（薄荷深色 `#0f6b63` / `#ffecd2`；晴紫深色 `#4b3fc4` / `#ffe8cc`），确保 `.entry-tab` 与其余卡片标签在八种配色下全部稳定达到 4.5∶1 以上。

#### 八种配色组合修复前后对比度（WCAG AA ≥ 4.5∶1）

| 配色与模式 | `.entry-btn`（修复前 → 修复后） | `.entry-btn.is-saved`（已收藏） | `.entry-tab`（修复前 → 修复后） | 最低项 |
|---|---:|---:|---:|---:|
| 书房浅色 | 11.93 → **11.93∶1** | **10.24∶1** | 8.79 → **8.79∶1** | **8.79∶1** |
| 晨雾浅色 | 9.52 → **9.52∶1** | **8.57∶1** | 6.92 → **6.92∶1** | **6.92∶1** |
| 薄荷浅色 | 6.36 → **6.36∶1** | **5.84∶1** | 4.83 → **4.83∶1** | **4.83∶1** |
| 晴紫浅色 | 7.48 → **7.48∶1** | **6.84∶1** | 5.75 → **5.75∶1** | **5.75∶1** |
| 书房深色 | 2.04 → **8.09∶1** | **7.32∶1** | 4.41 → **6.42∶1** | **6.42∶1** |
| 晨雾深色 | 2.09 → **7.11∶1** | **7.49∶1** | 4.89 → **5.17∶1** | **5.17∶1** |
| 薄荷深色 | 1.76 → **4.80∶1** | **8.62∶1** | 5.40 → **5.50∶1** | **4.80∶1** |
| 晴紫深色 | 2.13 → **5.77∶1** | **7.15∶1** | 4.56 → **6.29∶1** | **5.77∶1** |

## 二、未做事项与原因说明
- 按任务要求（「剩下两项，修完由 Codex 定向复测，你不需要自己做浏览器验收」），本轮未启动 Chrome / Edge 无头浏览器复跑 E2E，交由 Codex 执行 `node scripts/e2e/full.mjs --only=D01,M02` 及全量复测验证实际渲染。

## 三、工程检查与构建结果

在全部代码修改完成后依次运行（Windows PowerShell 7）：

1. **`npm run check`**（`svelte-check --tsconfig ./tsconfig.json --fail-on-warnings`）：
   - 结果：退出码 `0`
   - 输出：`svelte-check found 0 errors and 0 warnings`

2. **`npm test`**（`vitest run`）：
   - 结果：退出码 `0`
   - 输出：`Test Files  11 passed (11)`，`Tests  176 passed (176)`

3. **`npm run build`**（`vite build`）：
   - 结果：退出码 `0`
   - 关键产物：
     - 入口 JS `dist/assets/index-6t6N9w5f.js`：`225.48 kB │ gzip: 79.36 kB`（满足 `<= 90 kB` 预算）
     - 入口 CSS `dist/assets/index-o5Nf701u.css`：`40.74 kB │ gzip: 9.29 kB`
     - `ReaderView` 懒加载分块：`29.30 kB │ gzip: 10.95 kB`

## 四、涉及文件与请求
- 本轮新增修改文件（均在 `ui` 负责范围内，未改动契约、核心层、依赖与 git 状态）：
  - [src/App.svelte](../../src/App.svelte)
  - [src/views/ReaderView.svelte](../../src/views/ReaderView.svelte)
  - [src/views/LibraryView.svelte](../../src/views/LibraryView.svelte)
  - [src/styles/tokens.css](../../src/styles/tokens.css)
  - [docs/reports/ui-M5b.md](./ui-M5b.md)
- 无新增接口或依赖请求。
