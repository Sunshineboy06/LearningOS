# 任务 ui-M5c — Antigravity：「收入词本」按钮悬停时看不清（最后一个上线阻断项）

Codex 复测（`docs/reports/verify-full-3.md`）确认 D01 阅读位置已修好（268 → 268px）。只剩这一项。

## 问题

首页「继续阅读」右侧词条卡的「收入词本」按钮（`LibraryView.svelte`，元素 `class="btn entry-btn"`），在四套**浅色**配色下
鼠标悬停时：文字仍是白色 `#ffffff`，底色却被全局规则 `.btn:hover:not(:disabled)`（`src/styles/app.css` 第 26 行附近）
换成了 `--paper-2`，薄荷浅色下对比度只有 1.02∶1，几乎看不见。

## 要求

- 让这个按钮的悬停态和主按钮一致（例如改用 `btn btn-primary` 的类组合和变量，或者给 `.entry-btn` 写自己的悬停规则），
  未收藏/已收藏 × 默认/悬停 × 四套配色 × 浅色/深色，全部 ≥ 4.5∶1。
- 顺手检查全站还有没有别的「`btn` + 自定义底色」的按钮会被同一条全局悬停规则破坏，有就一起修，并列在报告里。

## 完成标准

`npm run check`、`npm test`、`npm run build` 通过，写 `docs/reports/ui-M5c.md`（简体中文）。只改你负责的文件，不动 git。
修完由 Codex 复测，你不需要自己做浏览器验收。
