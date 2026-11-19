# 任务 core-D1 — Codex：AI / 收藏词练习的核心实现

方案：`docs/design/discover-reader.md`。契约：`src/lib/types.ts`「exercises (D1)」与 `src/lib/index.ts` 新增的 7 个函数，
桩在 `src/lib/exercises.ts`。**不改任何导出签名和类型**；如果契约确实不够用，写进报告由总指挥改。

0. **先把首屏体积降回去**：当前主入口 gzip（zlib level 6）85,044 B，目标 ≤ 85,000 B，最好留 ≥ 1 kB 余量。
   报告前后对比和归因。
1. **懒加载**：`exercises.ts` 只保留薄门面，真正实现放到独立模块用 `await import()` 加载；构建后确认首屏不含出题代码。
2. **存储**：Dexie 新版本加题组表和作答表（以 articleId、setId 建索引）；删除文章时一并删除；旧数据库升级无损。
3. **AI 出题**：复用 `ai.ts` 的 `complete` / `parseAiJson` 和现有转发路径；中文提示词写在代码里；长文截取规则、
   JSON 结构校验（逐类型校验字段、索引范围、`{{n}}` 与 blanks 数量一致、答案能在原文找到依据的题型做原文匹配），
   不合格重试一次；`signal` 可取消；错误统一抛 `AiError`。`opts.kinds`、`opts.count`（3–12，默认 6）生效。
4. **收藏词出题**（不用 AI）：本文中已收藏词 ≥ 3 时生成填空、配对（释义取本机词典）、听写、生词表；否则抛
   `ExerciseError('no-source')`（有 AI 时不会走到这里）。文章有效句子少于 3 句抛 `too-short`。
5. **判分**：按设计文档第 2 节；讨论题配了 AI 时请求点评（中文、三句以内），失败时保留作答并返回无点评结果而不是抛错。
   `listResults` 返回每题最新一次结果。`onExercisesChanged` 在生成、删除、作答后触发。
6. **测试**：vitest 覆盖每类题的结构校验与判分、AI 返回坏 JSON / 越界索引 / 取消、收藏词路径、Dexie 升级、删除文章级联。
   假 AI 上游只用 `test-key`。

## 交付

`docs/reports/core-D1.md`（简体中文）。`npm run check`、`npm test` 通过；生产构建首屏体积数字。
不改界面文件（`src/views`、`src/components`），不改 package.json，不改变 git 状态，不读 `C:\Users\21715\wb2api-panel`。
