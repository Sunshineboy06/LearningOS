# 3D 场景引擎与讲义静态图（Claude，2026-12-24）

## 做了什么

### 1. `lo-scene3d` 三维教学场景引擎

- 新增 `src/lib/scene3d.ts`，严格解析 version 1 JSON 场景（`parseScene3DSpec`）：拒绝未知字段、脚本/表达式注入、超长内容与超量图元；复用 2D 图示的受限表达式编译器。
- 支持图元：point / line（含箭头）/ vector（含分量虚线）/ curve / surface / plane / sphere / cylinder / cone / box / face / label；支持参数滑块、步骤（show/hide/params/camera/duration/autoplay）、预设视角、`axes` 自动坐标轴、`caption`、`predict`、`density: clean|detailed`。
- 纯数学正交投影 `projectScene3D`（yaw/pitch/zoom，z-up，深度排序，自动取景），不依赖 WebGL 或第三方 3D 库；Canvas 2D 与静态 SVG 共用同一投影。
- 干净标注：默认核心标注预算 6 个、超出可按需展开；自动避让标签重叠（含备用位移），标签过长截断并保留完整提示。
- `renderScene3DSvgString` 输出无脚本、无外链的纯本地 SVG；`SCENE3D_FORMAT_EXAMPLE` 与 `SCENE3D_PROMPT_GUIDE` 提供示例与教学规划要求（图文邻近、多视图、clean 标注预算）。
- 新增 `Scene3DLoader.svelte`（动态 `import()` 懒加载）+ `Scene3DBlock.svelte`：
  - Canvas 2D 渲染，支持拖拽旋转、滚轮缩放、方向键微调、预设视角、参数滑块、步骤播放/切换、标注显隐/展开、复位、放大查看；
  - 无 Canvas 上下文时优雅降级为 data-URI 静态 SVG 图；
  - 已确认构建产物拆为独立 chunk（`Scene3DBlock-*.js` 约 11 KB / gzip 4.4 KB），不增加首屏主包。
- `SafeMarkdown.svelte` 接入 `lo-scene3d` fence：仅在 `diagrams` 开启时渲染；流式未闭合显示安静占位；非法/不完整 JSON 回退为说明 + 可展开源码，不创建脚本或外链元素。
- `visual-policy.ts` 新增 3D 主题识别（三维、曲面、交线、球面、三重积分等，`is3D`），`companion.ts` 在 3D 主题自动补充 `SCENE3D_PROMPT_GUIDE`；`shouldOfferDiagramInteraction` 已识别 `lo-scene3d`。
- 所有新 API/类型已通过 `src/lib/index.ts` 导出（additive）。

### 2. 讲义 / PDF 静态图

- 新增 `src/lib/diagram-static.ts`：
  - 2D 图示静态渲染：从同一份 `lo-diagram` JSON 纯数学生成 SVG（支持全部现有图元：曲线、区域、扇区、弧、序列、向量、柱状、矩阵、trace、节点/边等），按步骤输出 1–3 个面板（第一步 / 中间 / 最后一步），图注与标题进入 `<figcaption>`；
  - 3D 场景静态渲染：按 `spec.views`（默认：默认视角、俯视投影、正面）输出最多 3 个视角面板，最终步骤状态，带标题/图注；
  - `renderStaticFigurePanels` / `renderStaticFigureDataAttr` / 图数据校验失败时的安全提示。
- `print-html.ts`（`renderPrintableHtml`）：
  - Markdown 中的 ```` ```lo-diagram ```` 与 ```` ```lo-scene3d ```` fence 转为静态 SVG `figure`，不再作为源码打印；MathML 公式、表格等原有能力保持；
  - 受控 HTML 中 `<figure class="lo-figure" data-lo-diagram='...'>` / `data-lo-scene3d='...'` 在打印时解析并替换为静态图；非法数据输出 `图形数据无效` 提示，不注入任何未转义内容；
  - 新增打印样式：`lo-figure` 卡片、多面板网格、3D 首视角大图 + 两个小视角、图注与错误提示，`break-inside: avoid`。
- `html-reader.ts`：白名单保留 `lo-figure` 等文档类名和 `figure` 上的 `data-lo-diagram` / `data-lo-scene3d`（长度 ≤ 24000、拒绝控制字符，仍经全部原白名单过滤）。
- 新增 `StaticFigure.svelte` 并接入 `HtmlReader.svelte`：阅读器中把受控图形数据渲染为本地 data-URI `<img>` 面板与图注（不经过 `{@html}` / `innerHTML`）。
- `document-skills.ts`：HTML 与 Markdown 文档规则补充讲义静态图语法（HTML 用 `<figure class="lo-figure" data-lo-...>`，Markdown 用 `lo-diagram` / `lo-scene3d` fence），并更新数学文档原则。

## 未做 / 限制

- 3D 仅做正交投影，不含透视相机与光照阴影；复杂空间遮挡基于多边形深度排序，交叉曲面间局部遮挡可能不完美。
- 讲义静态图固定展示最多 3 个步骤/视角；打印版不输出滑块、播放按钮或隐藏标注交互（这些保留在屏幕阅读/对话渲染中）。
- 未新增依赖、未改 `package.json`、未引入任何运行时网络请求。
- 未执行 git 提交；工作区仍包含他人未提交改动，本轮未覆盖。

## 验证结果

- `npm run check`：0 errors，0 warnings（1724 files）。
- `npm run build`：成功；`Scene3DBlock` 单独 chunk（11.23 kB / gzip 4.37 kB）。
- 定向测试（全部通过，548+ 项）：
  - `src/lib/scene3d.test.ts`（7）
  - `src/lib/static-figures.test.ts`（3）
  - `src/components/SafeMarkdown.diagram.test.ts`（7）
  - `src/components/reader/HtmlReader.test.ts`（7）
  - `src/lib/doc-format.test.ts`（7）
  - `src/lib/html-visual-reading.test.ts`（9）
  - `src/lib/companion-policy.test.ts`（3）
  - `src/lib/contract.test.ts`（506）
- `npm test`（完整套件）：
  - 第一次：2286 passed，6 failed（`english-coach`、`agent/rework-r4`、`ice/workspace-local`、`english-coach/workflows`、`study-browser/browser`），失败项均为约 5 秒超时；单独重跑这 5 个文件 72/72 通过，确认与本次图示改动无关、属并行负载下的时序波动。
  - 第二次：2294 passed，1 failed（`TodayView.test.ts` 时序超时），单独重跑 `TodayView.test.ts` 1/1 通过。
  - 因此完整 `npm test` 在本机高并发下存在无关时序用例波动，未获得一次全绿；与本轮相关的测试全部通过。
- Dev 实际走查（隔离 Playwright 浏览器数据，未触碰正式版）：
  - 知识库新建笔记写入 `lo-scene3d` + `lo-diagram` 并保存、渲染成功；
  - 3D 画布实际绘制抛物面、平面与交线；实测拖拽改变像素、滚轮缩放 100%→110%、切换步骤文案、切换「俯视投影」图像改变、隐藏/显示标注均生效；
  - 通过 `renderPrintableHtml` 生成并预览静态讲义：2D 双步骤图、3D 三视角静态图、MathML 公式与图注排版正常，无脚本、无外链；HTML `data-lo-*` 图在阅读器中以本地 data-URI 图片渲染，非法 JSON 显示安全提示。

## 涉及文件

- 新增：`src/lib/scene3d.ts`、`src/lib/diagram-static.ts`、`src/components/Scene3DBlock.svelte`、`src/components/Scene3DLoader.svelte`、`src/components/reader/StaticFigure.svelte`、`src/lib/scene3d.test.ts`、`src/lib/static-figures.test.ts`
- 修改（本轮相关）：`src/lib/index.ts`、`src/lib/visual-policy.ts`、`src/lib/companion.ts`（仅最小增量）、`src/lib/print-html.ts`、`src/lib/html-reader.ts`、`src/lib/ice/document-skills.ts`、`src/components/SafeMarkdown.svelte`、`src/components/reader/HtmlReader.svelte`、`src/components/SafeMarkdown.diagram.test.ts`、`src/components/reader/HtmlReader.test.ts`
- 第一阶段遗留（同属未提交）：`src/lib/diagram.ts`、`src/components/DiagramBlock.svelte`、相关视觉策略/图示测试与 `docs/reports/claude-visual-planning-clean-2d-2026-12-24.md`。