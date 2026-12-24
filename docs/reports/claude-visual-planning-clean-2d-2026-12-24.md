# 教学视觉规划与 2D 图示清爽化（第一阶段，2026-12-24，Claude）

## 已完成

### 1. 视觉策略升级：选图型、定数量、图文邻近
`src/lib/visual-policy.ts`
- 新增 `DiagramKind`：`function / geometry / region / flow / knowledge / compare / data / vector`，按提问内容自动识别首选图型（如三重积分/换序 → `region`，算法/步骤 → `flow`，概念区别 → `compare`）。
- `VisualDecision` 新增 `kind`，并保留 `maxDiagrams`；复杂空间/换序题目允许 1–2 张分工不同的图，其余默认 1 张。
- 图形指令明确：每张图回答一个具体问题、放在对应讲解段落附近（图文邻近）、图前说明看什么、图后接着解释，不堆到文末。
- 新增流程/对照/数据/知识体系类别识别，同时保持操作、事实、情绪与“不要画图”场景不触发。
- `src/lib/companion.ts` 改为按本轮 `kind` 注入对应图型的最小提示，不再无条件塞大而全模板。

### 2. 提示词规范：文字预算与阅读指导
`src/lib/diagram.ts`
- 新增 `caption`（1–2 句阅读指导）与 `density`（`clean` / `detailed`，默认 `clean`）。
- 明确文字预算：标题 ≤ 16 字、核心标注 ≤ 6 个且每个 ≤ 12 字、步骤 ≤ 4 步且每步标签 ≤ 18 字、长解释放正文或 caption、默认不显示坐标刻度数字。
- 新增 `DIAGRAM_KIND_GUIDES` 与 `diagramPromptGuide(kind)`，按图型给短规则；共享示例已补充 caption 与简洁步骤。
- 新增 `cleanDiagramLabel(value, max)` 本地截断规范化函数。
- `src/lib/index.ts` 导出新增常量、函数和类型（只增不改）。

### 3. 2D 渲染器清爽化与自动排版
`src/components/DiagramBlock.svelte`
- **默认清爽**：`density: 'clean'` 时隐藏坐标刻度数字（保留坐标轴与轴名），支持「显示刻度 / 隐藏刻度」切换。
- **标注预算**：核心标注超过 6 个时先显示前 6 个，提供「显示全部标注（+N）」展开；节点、矩阵、序列、坐标轴等必要标注不受影响。
- **自动避让**：文本按中英文估算宽高，对可移动标注做贪心碰撞检测，尝试上下左右与对角候选位置；必要时保留原位置并限制在画布内。
- **超长标注截断**：按显示预算截断并追加省略号，完整文本写入 SVG `<title>` 悬浮查看。
- **图和图注**：在图下方显示 `caption`，用当前参数插值。
- **步骤细节折叠**：`steps[].detail` 默认放进折叠的 `<details>`，保留点击展开。
- **图关系图自动布局**：未提供坐标的 node 按有向边分层自动布局，减少节点/边重叠。
- 保留原有参数滑块、步骤播放、预测、隐藏/揭晓标注、放大与复位。

## 测试与验证

- `node scripts/dev.mjs test src/lib/diagram.test.ts src/lib/html-visual-reading.test.ts src/lib/companion-policy.test.ts src/components/SafeMarkdown.diagram.test.ts`：25 项全部通过。
- `node scripts/dev.mjs test src/lib/recall.test.ts src/lib/contract.test.ts src/components/RecallPanel.test.ts`：515 项全部通过。
- `node scripts/dev.mjs test src/components/SafeMarkdown.garble.test.ts src/components/CompanionPanel.test.ts`：37 项全部通过。
- `npm run check`：1712 files，0 errors，0 warnings。
- `npm run build`：成功。
- Dev 页面实际验证（独立浏览器数据）：在知识库新建带 `lo-diagram` 的笔记，实际渲染结果：
  - 标题、正文与图注正常显示；
  - 默认 `svg` 只显示轴名和两个核心标注，无刻度数字；
  - 点击「显示刻度」后显示刻度数字，按钮变为「隐藏刻度」；
  - 步骤说明默认折叠（`details.open === false`），点击「下一步」进入第 2/2 步并更新参数；
  - 点击「隐藏标注」后标注变为「？」，再点可揭晓。

## 尚未实现 / 下一步

- 3D 场景引擎（`lo-scene3d` + 懒加载 WebGL/Canvas、旋转缩放、多视图投影/截面）尚未开始。
- 文档类产出（HTML/PDF 讲义）中的图目前仍走生成文件流程，尚未把视觉规划图写入讲义或导出静态多帧。
- 后续追问自动改视角/改图型目前仅在提示词策略中提供方向建议，未做会话级图形状态记忆。
- 工作区中 `companion.ts`、`turn.ts`、`SafeMarkdown.svelte` 等已有其他智能体未提交改动；本轮只对 `companion.ts` 做了两处最小接入，未改其他文件内容，未执行 git 提交。
