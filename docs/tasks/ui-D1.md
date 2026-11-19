# 任务 ui-D1 — Antigravity：阅读页练习界面 + 发现页统一

方案：`docs/design/discover-reader.md`。只用 `src/lib/index.ts` 导出的函数和类型（`exerciseAvailability`、
`generateExercises`、`listExerciseSets`、`deleteExerciseSet`、`checkAnswer`、`listResults`、`onExercisesChanged`），
现在是桩，返回固定的八道题（每类一道），可以直接开发。只改界面文件，不改 `src/lib/**`。

## 1. 阅读页「练习」

- 入口：文章末尾一个「练习」区，以及阅读工具栏一个「出题」按钮（滚到练习区）。只有用户点击才调用 `generateExercises`。
- 未生成时：根据 `exerciseAvailability` 显示——有 AI：「用 AI 出 6 道题」；只有收藏词：「用本文收藏的 N 个词出题」；
  都没有：说明并给「去设置 AI」按钮。生成中显示进度并可取消（`AbortController`）。
- 八类题组件，统一卡片样式、统一「提交」→ 对错 / 得分 / 反馈 → 显示正确答案：
  单选、判断、填空（`{{n}}` 渲染为输入框，有 options 时为下拉）、配对（点选两侧配对，键盘可用）、排序（上移/下移按钮，
  不只靠拖拽）、讨论（文本框，显示 AI 点评或参考答案）、听写（播放/重播按钮用 `readAloud` 朗读 `answer`，输入框）、
  生词表（每个词一键「收入词本」，用 `saveWord`）。
- 题组顶部显示来源（「AI 出题」/「收藏词出题」）、得分汇总；可「再出一组」「删除这组」；刷新后通过
  `listExerciseSets` + `listResults` 恢复已作答状态。
- 错误：`AiError`、`ExerciseError` 显示中文 `message`，可重试。
- 题目文字按普通文本渲染（不是 HTML）。练习区里的英文也支持点词查义（与正文一致）为加分项，做不到写进报告。
- 四套配色 × 深浅、375 px 手机宽度、键盘操作、焦点可见、`prefers-reduced-motion` 全部适配。

## 2. 发现页

- 每张网站卡片点击行为统一：新标签打开原网站；`import: 'link'` 的卡片提示改为「打开后用小书签导入，导入后可出题练习」，
  `pdf` 为「下载 PDF 后导入」，`none` 为「在原网站使用」。页首加一句说明：导入任何文章后，都能在阅读页一键出题。
- 不新增抓取功能。

## 交付

`docs/reports/ui-D1.md`（简体中文）：改了什么、截图路径、自测方法。`npm run check`、`npm test` 通过。
不改变 git 状态，不改 package.json。全程用简体中文。
