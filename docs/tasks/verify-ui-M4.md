# 验收任务 verify-ui-M4 — Codex 担任测试：首屏体积压缩

你是测试员，**不要修改产品代码**。被测内容是工作区里 Antigravity 未提交的 ui-M4 改动（`src/App.svelte`、
`src/views/LibraryView.svelte`、`src/views/ReaderView.svelte`，报告见 `docs/reports/ui-M4.md`）：把词本、复习、设置、
导入页和阅读页里的释义卡、选区工具条、译文卡片改成按需加载，首屏 JS 从约 102 kB 压到 77.7 kB（gzip）。
应用起在 **5181** 端口，测完关掉。尽量复用 `scripts/e2e/` 里的 CDP 驱动。

## 用例

1. **首屏体积**：`npm run build` 后用 `tools/accept.mjs` 的口径（入口 JS gzip）复核，应 ≤ 90 kB；列出各分块大小，和报告对照。
2. **路由切换**：书架 → 词本 → 复习 → 设置 → 书架，每次切换都不能出现空白页或闪烁（View Transition 期间截图或检查 DOM），
   第一次进入每个页面的加载耗时（本机）都要记录。开启「减少动态效果」（CDP 模拟 `prefers-reduced-motion: reduce`）再走一遍。
3. **首次点词**：刚打开一篇文章，第一次单击一个词：释义卡必须出现，不能丢掉这次点击；记录从点击到卡片可见的耗时。
4. **首次选句**：刚打开文章，第一次拖选一句：工具条必须出现；点「翻译」后译文卡片出现（无 AI 时显示「去设置 AI」引导）。
5. **网络慢时**：用 CDP 把网络限速成慢速 3G，重复 3 和 4：应先出现骨架或加载状态，最终正常显示，不卡死、不报错。
6. **回归**：重跑 `scripts/e2e/verify-M3b.mjs`（选句翻译 9 条用例）应全部通过。
7. 375px 宽度下重复 2、3、4。
8. 全程控制台未捕获错误为 0。
9. `npm run check`、`npm test`、`npm run build`。

## 交付

写 `docs/reports/verify-ui-M4.md`（简体中文）：环境、用例结果表（含耗时数据）、发现的问题（按严重程度、带复现步骤）、
结论（可以提交 / 需要返工）。不做任何改变 git 状态的操作。
