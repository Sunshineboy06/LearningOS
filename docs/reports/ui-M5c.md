# M5c 界面悬停与全站按钮排查报告（ui）

> 对应任务：[docs/tasks/ui-M5c.md](../tasks/ui-M5c.md)

## 一、「收入词本」按钮悬停不可见的根因与修复

### 1. 根因
- [LibraryView.svelte](../../src/views/LibraryView.svelte) 中的「收入词本」按钮使用了 `class="btn entry-btn"`。全局样式 [app.css](../../src/styles/app.css) 的 `.btn:hover:not(:disabled)`（选择符优先级 `(0, 3, 0)`）高于 Svelte 作用域类 `.entry-btn.svelte-xxx`（`(0, 2, 0)`），在鼠标悬停时把背景覆盖成了浅色纸面 `var(--paper-2)`，而前景色仍停留在 `var(--btn-fg)`（白色 `#ffffff`），导致浅色配色下白字配近白底（薄荷浅色仅 1.02∶1）。
- 排查同时发现，若仅改为 `btn-primary` 或直接复用 `.btn-primary:hover:not(:disabled)`（原写死 `background: var(--green-700)`），在深色模式下 `--green-700` 是高亮文字色（如薄荷深色 `#42bfb2`、书房深色 `#6ab592`），配合 `--btn-fg`（`#ffffff`）悬停时反而只有 `2.26–2.70∶1`。

### 2. 修复改动
- **[tokens.css](../../src/styles/tokens.css)**：
  - 新增全局悬停底色语义变量 `--btn-hover-bg`：浅色模式保持 `var(--green-700)`；四套深色模式分别设为深底色（书房 `#224535`、晨雾 `#31439e`、薄荷 `#0f6b63`、晴紫 `#4b3fc4`）；
  - 同步微调深色模式 `--brass-soft`（书房 `#48381f`、晨雾 `#522b23`、薄荷 `#4a3416`、晴紫 `#4c3118`），确保已收藏/强调按钮悬停采用 `--brass-soft` 底配 `--green-800` 字时在四套深色下也均 ≥ `5.52∶1`（原书房深色为 `4.45∶1`）。
- **[LibraryView.svelte](../../src/views/LibraryView.svelte)**：
  - 为按钮补充 `class:btn-primary={!featured.saved}`；
  - 明确定义 `.entry-btn:hover:not(:disabled)`（`background: var(--btn-hover-bg); color: var(--btn-fg); border-color: transparent;`）与 `.entry-btn.is-saved:hover:not(:disabled)`（`background: var(--brass-soft); color: var(--green-800); border-color: transparent;`），优先级分别达到 `(0, 4, 0)` 与 `(0, 5, 0)`，完全压过全局 `.btn:hover:not(:disabled)` 的 `(0, 3, 0)`。

### 3. 「收入词本」按钮全状态对比度（均 ≥ 4.5∶1）

| 配色与模式 | 未收藏·默认 | 未收藏·悬停 | 已收藏·默认 | 已收藏·悬停 | 最低比值 |
|---|---:|---:|---:|---:|---:|
| 书房浅色 | 11.93∶1 | 8.71∶1 | 10.24∶1 | 8.79∶1 | **8.71∶1** |
| 晨雾浅色 | 9.52∶1 | 7.11∶1 | 8.57∶1 | 6.92∶1 | **6.92∶1** |
| 薄荷浅色 | 6.36∶1 | 4.80∶1 | 5.84∶1 | 4.83∶1 | **4.80∶1** |
| 晴紫浅色 | 7.48∶1 | 5.77∶1 | 6.84∶1 | 5.75∶1 | **5.75∶1** |
| 书房深色 | 8.09∶1 | 9.90∶1 | 7.32∶1 | 5.52∶1 | **5.52∶1** |
| 晨雾深色 | 7.11∶1 | 8.65∶1 | 7.49∶1 | 5.81∶1 | **5.81∶1** |
| 薄荷深色 | 4.80∶1 | 6.36∶1 | 8.62∶1 | 6.64∶1 | **4.80∶1** |
| 晴紫深色 | 5.77∶1 | 7.48∶1 | 7.15∶1 | 5.61∶1 | **5.61∶1** |

## 二、全站按钮与悬停规则全面排查清单

逐一检索全站所有使用 `.btn`、`.btn-*` 或自定义底色/悬停类的按钮，排查结果与连带修复如下：

| 位置与类选择器 | 检查状态 | 发现的问题与处理 |
|---|---|---|
| [app.css](../../src/styles/app.css) `.btn-primary:hover:not(:disabled)` | 已修复 | 原写 `background: var(--green-700)`，深色下白字对比度不足；已改为 `var(--btn-hover-bg)`（覆盖首页导入提交、继续阅读、导入引导、复习引导、设置保存/应用、阅读页「暂停朗读」等所有主按钮） |
| [app.css](../../src/styles/app.css) `.btn-accent:hover:not(:disabled)` | 随 token 增强 | 悬停底色为 `var(--brass-soft)` + `var(--green-800)`，受益于深色 `--brass-soft` 调深，8 组全部 `4.83–8.79∶1`（覆盖复习页完成按钮、设置页试听按钮） |
| [app.css](../../src/styles/app.css) `.btn-danger:hover:not(:disabled)` / `.btn-ghost:hover:not(:disabled)` | 核对通过 | `--danger` 在 `--danger-wash` 上浅色 `5.16∶1`、深色 `5.24∶1`；`.btn-ghost` 悬停 `--ink` 在 `--green-wash` 上；均正常 |
| [LibraryView.svelte](../../src/views/LibraryView.svelte) `.import button:hover:not(:disabled)` | 已修复 | 原用 `var(--green-700)`，已改为 `var(--btn-hover-bg)` |
| [LibraryView.svelte](../../src/views/LibraryView.svelte) `.go`（「开始复习」） | 核对通过 | 未使用 `.btn`，自带 `.go:hover`（`--brass-soft` / `--green-800`，`4.83–8.79∶1`） |
| [WordCard.svelte](../../src/components/WordCard.svelte) `.card-save-btn` | 已修复 | ① 原悬停用 `var(--green-700)`，已改为 `var(--btn-hover-bg)`；② `.card-save-btn:hover:not(:disabled)` 原高于 `.card-save-btn.is-saved` 优先级，导致悬停「已收藏，点击移出」按钮时底色变成深绿而文字仍是深绿 `--green-800`；已新增 `.card-save-btn.is-saved:hover:not(:disabled)`（`var(--brass-soft)` / `var(--green-800)`） |
| [TranslationCard.svelte](../../src/components/TranslationCard.svelte) `.btn-main` | 已修复 | ① 原悬停用 `var(--green-700)`，已改为 `var(--btn-hover-bg)`；② 已新增 `.btn-main.is-copied:hover`（`var(--brass-soft)` / `var(--green-800)`），防止「已复制」状态悬停撞色 |
| [SelectionToolbar.svelte](../../src/components/SelectionToolbar.svelte) `.tool-btn` | 已修复 | ① `.tool-btn.is-primary:hover` 原用 `var(--green-700)`，已改为 `var(--btn-hover-bg)`；② `.tool-btn.is-copied` 文字由 `var(--green-700)` 提升为 `var(--green-800)`，解决薄荷浅色 `--green-wash` 上低于 4.5∶1 的问题 |
| [WordsView.svelte](../../src/views/WordsView.svelte) `.undo-btn`（撤销条按钮） | 已修复 | 非 `.btn` 按钮，但检查发现深色模式下 `.undo-toast` 底色是浅色 `var(--ink)`，而 `@media (prefers-color-scheme: dark) .undo-btn` 原为亮色 `var(--brass)`（~2.2∶1），改为 `var(--btn-hover-bg)` 后深色 4 主题均 ≥ `5.67∶1` |
| [ReaderView.svelte](../../src/views/ReaderView.svelte) `.tts-toggle-btn` / `.rate-pill` / `SettingsView` `.preset-chip` / `WordsView` `.filter-chip` / `ReviewView` `.rate-btn` | 核对通过 | `.tts-toggle-btn` 复用 `.btn` 与 `.btn-primary`；其余芯片/评分按钮未使用 `.btn`，且均自带悬停/选中规则 |

## 三、未做事项与原因说明
- 按任务要求（「修完由 Codex 复测，你不需要自己做浏览器验收」），本轮未启动 Chrome / Edge 无头浏览器执行 E2E 悬停验收，等待 Codex 复测。

## 四、工程检查与构建结果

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
     - 入口 JS `dist/assets/index-1F_svNBn.js`：`225.51 kB │ gzip: 79.37 kB`（符合 `<= 90 kB` 预算）
     - 入口 CSS `dist/assets/index-CumrJVx5.css`：`41.13 kB │ gzip: 9.34 kB`

## 五、本轮修改文件
- [src/styles/tokens.css](../../src/styles/tokens.css)
- [src/styles/app.css](../../src/styles/app.css)
- [src/views/LibraryView.svelte](../../src/views/LibraryView.svelte)
- [src/components/WordCard.svelte](../../src/components/WordCard.svelte)
- [src/components/TranslationCard.svelte](../../src/components/TranslationCard.svelte)
- [src/components/SelectionToolbar.svelte](../../src/components/SelectionToolbar.svelte)
- [src/views/WordsView.svelte](../../src/views/WordsView.svelte)
- [docs/reports/ui-M5c.md](./ui-M5c.md)
