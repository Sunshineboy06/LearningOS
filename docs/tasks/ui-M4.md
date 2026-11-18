# 任务 ui-M4 — Antigravity：压缩首屏体积

首屏入口 JS（gzip）已经从 84 kB 涨到 **100.5 kB**，预算是 120 kB。后面还要加离线安装和四六级模考，需要把余量拿回来。
**目标：首屏入口 JS（gzip）≤ 90 kB**，功能和视觉完全不变。

## 做法

1. **按需加载用不到的界面**：首页打开时用不到的部分改成动态 `import()`，用到时再加载：
   - `SelectionToolbar.svelte`、`TranslationCard.svelte`：第一次出现选区或第一次点「翻译」时再加载；
   - `WordCard.svelte`：第一次点词时再加载（加载期间不要让点击丢失，可以先显示卡片骨架）；
   - 词本、复习、设置、导入这几个页面（`WordsView`、`ReviewView`、`SettingsView`、`ImportView`）：进入对应路由时再加载。
     路由切换的 View Transition 和「减少动态效果」处理要继续正常工作，切过去不能出现空白闪烁。
2. 检查有没有被意外打进首屏的大块代码（用 `vite build` 的输出，必要时临时加 `rollup-plugin-visualizer` 之类的分析，
   **但不要改 `package.json`**：可以用 `npx` 临时跑分析工具，不留依赖）。
3. 首次进入阅读页、首次点词、首次选句时的加载延迟要短到感觉不到：可以在空闲时（`requestIdleCallback`）或鼠标悬停书本时预加载。

## 规则与完成标准

只改你负责的文件，不改 `src/lib/`、`package.json`，不动 git。`npm run check`（0 错误 0 警告）、`npm test`、
`npm run build` 通过。写 `docs/reports/ui-M4.md`（简体中文）：改动前后首屏 JS 体积对比、拆出了哪些分块及各自大小、
怎么保证首次点词/选句不卡。**这次不用你自己做浏览器验收，做完后由 Codex 统一验收。**
