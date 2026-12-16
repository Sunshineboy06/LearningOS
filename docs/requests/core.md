# Core M1 acceptance test request

The coordinator-owned contract test needs a local test transport for the generated dictionary.
Happy-dom defaults to `http://localhost:3000/`, and Vitest starts no server serving `public/dict/`
at that URL. Please configure a test-only base URL and handle its `dict/[a-z].json` fetches by
reading the matching generated files. The production `lookup(word)` continues to load shards
through `fetch(new URL('dict/x.json', document.baseURI))`.

Please also change the probe from `lookup('Consolidated')` to `lookup('Consolidates')` in the
round-trip test and keep its existing assertions. ECDICT has a distinct adjectival
`consolidated` entry (BNC rank 10,612). M1 gives case-insensitive headwords priority over
inflection maps. `Consolidates` exercises inflection to `consolidate` and the existing assertion
still verifies that `consolidating` is a saved form.

Public signatures and types stay the same.

## core-S2 服务端字段请求

- 请在 S1 账号响应的 `user` 中返回 `mustChangePassword: boolean`。前端已有该可选字段。当前客户端需要额外调用受保护的同步路由才能判断临时密码状态。明确返回布尔值后，可以去掉这次权限探测。
- 请允许服务端同步协议的 `word.data.srs` 接收可选的非负整数 `learningSteps`。S1 当前拒绝该字段。客户端已完整保存本机 FSRS 状态和跨设备传输的绝对到期时间，并根据默认十分钟间隔尽可能恢复短期学习步。已进入第二步后再评「困难」时，现有协议的时间和状态字段无法唯一识别原学习步。允许此字段后可精确传递，旧记录仍按当前兼容方式读取。两项都可保持 `src/lib/index.ts` 的现有签名。

## core-V1 回收站

请协调者将 types.ts 的 TrashEntityType 追加 `'lesson' | 'note' | 'exam_plan'`，并补设置页标签。核心层已处理这三种运行时记录，当前按 AGENTS.md 保持契约文件原样，类型合并后可移除 study-trash.ts 的内部兼容转换。

## core-V1 搜索跳转

核心已按交接文档返回 `/spaces/<id>?tab=lessons&lesson=<id>`。当前 App.svelte 的课程路由只读 tab 和 mode，课堂详情使用 `/lessons/<id>`。请协调者将带 lesson 参数的课程路由映射到对应课堂详情，或明确能否统一改用详情地址。SearchView.svelte 的筛选标签也请补上课堂、提问和笔记。

## core-V3a 桌面壳导出与一体化标题栏

Core 已在 `src/lib/desktop.ts` 实现桌面壳探测、窗口控制、全局快捷键监听与原生拖入桥接（全部懒加载 `@tauri-apps/api/*`，非桌面环境零运行时开销）。请协调者在 `src/lib/index.ts`（及 `src/lib/contract.test.ts`）中导出以下签名，并在界面接入：

1. 建议从 `src/lib/index.ts` 新增导出（来源 `./desktop`）：
   - `isDesktopShell: () => boolean`
   - `minimizeWindow: () => Promise<void>`
   - `toggleMaximizeWindow: () => Promise<void>`
   - `isWindowMaximized: () => Promise<boolean>`
   - `closeWindow: () => Promise<void>`
   - `startWindowDragging: () => Promise<void>`
   - `onWindowMaximizedChanged: (cb: (maximized: boolean) => void) => Promise<() => void>`
   - `onDesktopOpenCompanion: (cb: () => void) => () => void`
   - `onDesktopFileDrop: (cb: (files: File[]) => boolean | void | Promise<boolean | void>) => () => void`
   - `export type { DesktopConfig } from './desktop'`（如需显示端口/快捷键状态，也可按需导出 `getDesktopConfig`）
2. 一体化无边框标题栏界面：
   - `src-tauri/tauri.conf.json` 已设置 `decorations: false`，请协调者在 `src/App.svelte` 顶栏/工作区顶部加入仅在 `isDesktopShell()` 为 `true` 时显示的一体化标题栏（拖拽区使用 `data-tauri-drag-region` 或 `onpointerdown` 调 `startWindowDragging()`，右侧放最小化、最大化/还原、关闭按钮）。
3. 全局快捷键与原生拖入：
   - 在协调者接入 `onDesktopOpenCompanion` 之前，`desktop.ts` 已在收到 Rust `desktop:open-companion` 事件时兜底向 `window` 派发 `Ctrl+J` 键盘事件触发 `App.svelte` 现有逻辑；接入 `onDesktopOpenCompanion` 后可直接确保在唤起窗口时打开伴学（而非在已打开时误关闭）。
   - `desktop.ts` 已监听原生 `onDragDropEvent` 并按命中坐标派发标准 `DragEvent('drop')`（无局部接管区时自动对文档调 `importFile`）；若需要在课堂页/特定区域自定义行为，可直接使用 `onDesktopFileDrop`。

> 协调者 2026-12-16：已处理，见 `docs/reports/ui-V3a.md`。导出走懒加载包装 `src/lib/desktop-api.ts`；`onDesktopFileDrop` / `DesktopConfig` 暂不导出。
