# 图示动态与自适应扩展报告（2026-12-24）

## 做了什么

在已完成「清爽 2D / 3D 场景 / 讲义静态图」基础上，补齐路线最后一段：动态参数、分步、向量场、方向、知识依赖与追问联动，以及静态图导出。

- **向量场（2D）**：`lo-diagram` 新增 `vectorField` 图元（`exprX`、`exprY`、范围、`cols/rows`、`normalize`、`scale`、`opacity`）。严格 JSON 白名单与表达式校验，拒绝脚本/HTML/非法字段；`sampleDiagramVectorField` 统一采样，动态组件和静态讲义图共用同一套渲染逻辑。向量场标签移到图区左上方，避免压住箭头。
- **曲面积分方向（3D）**：`lo-scene3d` 的 `surface` 支持 `orientation: 'up' | 'down'`，按曲面偏导计算法向并绘制紫色法向箭头；`curve` 支持 `arrow: true`，在末端绘制方向箭头。非法 `orientation` 被解析器拒绝。静态 SVG 同步支持。
- **知识依赖图**：`graph` 节点支持 `state: mastered | learning | weak` 与可选 `level`；共享 `layoutDiagramGraph` 做拓扑分层（环安全、显式 `level` 覆盖）。节点按掌握度配色，新增 `clipDiagramEdgeEndpoints` 让依赖边和箭头停在节点边框，不再穿进节点文字。动态与静态渲染一致。
- **后续追问联动**：`visual-policy.ts` 新增 `diagramHistoryFromAssistant`，从上一轮助手回复识别 `lo-diagram` / `lo-scene3d`，结合追问提示词判断本轮是否延续上一张图；`decideVisualPolicy` 新增 `diagram_followup` 分支，提示沿用上一张图的坐标、参数、视角与方向，只改用户指定部分。`companion.ts` 透传，`chat-store.ts` 接入。文件/资料操作、明确不要图、情绪陪伴仍优先返回 `none`。
- **静态图导出**：
  - 图卡片新增「下载 SVG」按钮，2D 与 3D 均使用当前参数、步骤与视角导出静态 SVG；新增 `safeFigureFilename`（清理非法字符、限长、补 `.svg`）与 `downloadSvgFigure`（Blob 下载、失败安全降级）。
  - 讲义打印 / PDF 继续使用上一阶段静态图（2D 多步 + 3D 多视角），本轮补齐向量场、知识依赖状态色与方向法向；3D 标注重叠避让新增更宽的偏移候选，长标签不再互相压叠。
- **提示词**：`diagram.ts`、`scene3d.ts` 的字段说明补充 `vectorField`、`state` / `level`、`curve.arrow`、`surface.orientation`。

## 未做 / 边界

- 未新增第三方依赖，未改 `package.json`，未引入 CDN / 远程字体；所有图元仍经白名单解析并由 Svelte 模板渲染，无 `{@html}` / `innerHTML`。
- 图谱依赖边使用直线；必要时仍可能跨过中间节点（如长边从同层节点旁经过），未实现正交/绕行路由。
- 3D 场景目前没有独立的 2D 向量场图元；法向只用于 `surface`。
- 本轮改动尚未提交；工作区中仍混有他人未提交的 TTS / 语音等改动，未触碰或提交。

## 验证结果

- `npm run check`：1727 files，0 errors，0 warnings。
- 定向测试：`diagram.test.ts`、`dynamic-visual.test.ts`、`scene3d.test.ts`、`static-figures.test.ts`、`SafeMarkdown.diagram.test.ts`、`contract.test.ts` 共 6 个文件 540 项通过。
- `npm run build`：成功（12.35s）；仅有既有的 chunk 体积 / 动态导入提示，无新增错误。
- Dev 实际走查（隔离 Playwright 数据，未打扰正式版）：在临时笔记「动态与自适应验证」中确认：
  - 向量场 6×6 箭头与强度滑块正常，标签位于图区左上不挡箭头；
  - 知识依赖图掌握度配色、前置边与标签正常，箭头停在节点边框（复验截图）；
  - 3D 抛物面上侧紫色法向箭头与橙色边界曲线箭头正常；
  - 页面无「无法渲染」回退；3 个图卡片均有「下载 SVG」按钮。
- 完整 `npm test`：266 个文件、2307 项，2306 通过、1 项失败（`src/components/reader/readerViewNight.test.ts > restores the saved reading position and updates the top progress bar`，与图示无关）；单独复跑该文件 11/11 通过。失败表现为并行负载下尚未写入 `lo.lastLearningLocation`，属既有偶发时序波动。

## 已知问题 / 风险

- 知识图谱复杂连边可能跨节点，仅影响观感，不影响信息。
- 3D 标签避让是启发式贪心；标注非常密集时仍可能有个别重叠，可用「隐藏标注」或详情密度。
- 下载 SVG 的浏览器点击单测通过；实际浏览器下载文件落盘未逐一核对（Dev 中点击按钮由单测与按钮存在性覆盖）。
