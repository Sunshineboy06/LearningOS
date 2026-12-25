# Claude 修复：Ice 能力检索参数容错与边读边问右拉收起

## 做了什么

1. **Ice `ice.search_capabilities` 参数容错**
   - 在 `src/lib/ice/manifest.ts` 新增 `normalizeSearchArgs`，兼容模型常用别名（`keywords` / `keyword` / `q` / `queryText` / `text` / 数组等）与空参数，把检索词归一化为唯一声明参数 `query`，并忽略附带的多余参数。
   - `src/lib/ice/runtime.ts` 的 `dispatch` 在 `validate` 前归一化检索参数，直接 `executeIceTool` 调用同样生效。
   - `src/lib/ice/turn.ts` 在进入工具批次前用本轮用户输入 `input.content` 作为缺失查询的兜底，避免空参数直接返回 `invalid_input`。
   - 未修改系统提示词。

2. **边读边问栏右拉收起成球**
   - `src/views/ReaderView.svelte`：拖动右侧分隔线时允许问答栏宽度临时低于常规最小值（280px），松手时若宽度 ≤ 120px（或原有超宽阈值）则收起问答栏、恢复默认宽度 380px，并显示右缘「问」玻璃球。
   - 普通阅读模式（非专注模式）在问答栏收起时也渲染右缘「问」球，点击即可重新展开；学习浏览器位于右侧时不重复显示。
   - 拖拽起点读取 `.pane-right` 宽度为 0 时回退到当前 `rightWidth`。

3. **回归测试**
   - `src/lib/ice/tool-budget.test.ts`：覆盖检索别名/多余参数、原生工具空参数回退到用户输入并能返回对应能力。
   - `src/views/ReaderView.test.ts`：覆盖向右拖动至 60px、松手收起、右缘球出现、宽度重置为 380px、点击球重新展开。

## 实际验证

- `node scripts/dev.mjs test src/lib/ice/tool-budget.test.ts src/lib/ice/runtime.test.ts`：2 个文件，57 个用例全部通过。
- `node scripts/dev.mjs test src/views/ReaderView.test.ts`：12 个用例全部通过。
- `npm run check`：1768 files，0 errors，0 warnings。
- `npm run build`：成功（12.15s，vite build 完成）。
- `npm test`：2543 个用例中 2542 通过；唯一失败为既有的偶发 `scripts/data-migration.test.mjs` hydration 时序断言，单独复跑 7/7 通过。
- 隔离预览（dev-isolated，1440×900）：打开示例阅读页，向右拖动问答栏分隔线到 60px 时拖拽玻璃出现；松手后问答栏消失、右缘「问」球出现、宽度保存为 380；点击球后问答栏以 380px 重新展开。

## 未做与说明

- 未提交、未打包、未发布（本次未收到相关指令）。
- 工作区中 `src/lib/loose-json.ts` 和 `src/lib/visual/` 为其他并行工作的改动，本次未触碰。
- 已知问题：`scripts/data-migration.test.mjs` 全量并行运行时偶发 hydration 进度时序失败，与本次改动无关。
