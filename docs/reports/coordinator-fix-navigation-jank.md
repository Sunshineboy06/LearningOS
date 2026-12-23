# 修复切换页面板块卡顿

日期：2026-12-23

## 原因

上一版为页面切换加入了 View Transitions API，并给 `.main-area` 设置 `view-transition-name: app-main`，同时叠加 320ms 上浮缩放动画。隔离浏览器实测显示，每次切换板块都会触发整页快照，路由提交被拖到约 450ms 后才完成；去掉快照后同一批切换只需 6–57ms。这与「主页切换不同板块时明显卡顿」的现象一致。

## 修复

- `src/App.svelte`：移除 `document.startViewTransition(...)` 整页快照逻辑，改为 Web Animations API 在 `.main-area` 上直接做 180ms 轻量淡入（opacity 0.72 → 1），不创建离屏快照、不阻塞路由提交；开启「减少动态效果」时自动跳过。
- `src/styles/app.css`：删除 View Transitions 相关命名规则与关键帧。

## 验证

- 隔离浏览器（dev-isolated 5174）连续切换 今天 / 课程 / 阅读 / 英语 / 备考 / 足迹：
  - `startViewTransition` 调用次数为 0；
  - 页面内容更新耗时 11–57ms；
  - `.main-area` 每次都有 180ms 的轻量淡入动画，`view-transition-name` 为 `none`。
- `npm run check`：1671 files，0 errors，0 warnings。
- `npx vitest run --maxWorkers=2`：239 个测试文件、2115 个测试全部通过。
- `npm run build`：构建成功（8.74s）。

## 当前状态

- 已重新打包并安装 Beta 319.0.7 覆盖旧 Beta；正式版未触碰。
- 本次修复尚未提交 git。
