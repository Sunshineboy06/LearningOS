# 任务 verify-S2b — Codex：复测 ui-S2b 修复，确认可进入部署

来源：`docs/reports/ui-S2b.md`（Antigravity 自测已通过，这里做独立验收）。改动文件：
`src/components/WordCard.svelte`、`TranslationCard.svelte`、`AccountSettingsCard.svelte`（尚未提交）。

1. **词卡几何**：`node scripts/e2e/full.mjs --only=G02,H01,L01`，Chrome 和 Edge 都要通过（含后续查看语境、复习、重启持久化断言）。
   另在 1280×900（正常 / 减少动态效果）、1280×720、375×667 下点页面顶部、中部、底部的词，词卡和收藏按钮完整在视口内、可点。
   报告里 375×667 的「底部」词 Y=498 比「中部」还靠上，请确认真的测到了贴近底边的词。
2. **译文浮卡**：Antigravity 顺带改了 `TranslationCard.svelte`，回归译文浮卡相关用例，三种窗口下同样不出界。
3. **U10 焦点**：`node scripts/e2e/verify-S2.mjs --only=ui`，两款浏览器 U10 通过；退出、注销两个弹窗 Tab / Shift+Tab 不逃逸，背景 `inert`，
   Esc / 取消 / 点遮罩关闭后 `inert` 全部解除、焦点回到触发按钮；关闭后页面其他按钮仍可点击（防止 inert 残留）。
4. **全量回归**：`node scripts/e2e/full.mjs`、`node scripts/e2e/verify-S2.mjs`（含 `--swap-devices`）、`npm run check`、`npm test`、生产构建主入口 gzip ≤ 85,000 B。

## 交付

`docs/reports/verify-S2b.md`（简体中文）：每项通过/失败、证据路径；如有失败，给复现步骤和归属（界面/核心）。
只改测试脚本和报告，不改产品代码，不做任何改变 git 状态的操作，不连 ECS。
