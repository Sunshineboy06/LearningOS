# LearningOS 夜间改造最终验收报告（2026-12-22）

- 验收人：Claude（总指挥）
- 范围：Codex Core 修复 + ZCode UI 一期/二期（A–E）合并后的当前工作树
- 依据：`MORNING-commander-review.md`、`MORNING-core-fix.md`、`FINAL-zcode-p2.md`、各 `STATUS-*` / `NEEDS-*`、`QA.md`、`ISSUES-*.md`
- Git 状态：未执行任何 commit/add/reset/checkout/stash；工作树仍包含既有未提交改动与本次夜间改动。

## 一、最终结论

**阶段验收通过：可作为开发里程碑合并；暂不建议直接对外发布。**

- 所有已知 P0/P1 阻断项均已关闭并复验。
- 类型检查、全量测试、生产构建全部通过。
- 真实浏览器完成基础冒烟与 P0 指针命中验证。
- 发布前仍需补做桌面端（Tauri/WebView2）、真实模型 B5、真实大 PDF/真实 pdf.js 布局与完整浏览器走查；另有不再阻塞本阶段的 P2/P3 遗留项（见第五节）。

## 二、阻断项关闭情况

| 级别 | 问题 | 状态与证据 |
|---|---|---|
| P0 | `.ice-host` 的 `pointer-events: none` 被悬浮球/步骤胶囊/授权层继承，真实浏览器无法点击/穿透 | **已关闭**。`IceOrb.svelte`、`IceAuthorizationCard.svelte` 补 `pointer-events: auto`；浏览器实测悬浮球/面板 `elementFromPoint` 命中，CSSOM 确认授权层/遮罩/卡片/步骤胶囊均 auto |
| P1 | 根级 Ice 面板未传页面实体与授权范围 | **已关闭**。`IceHost.svelte` 传 `spaceId/lessonId/examPlanId/articleId/selection`，并解析课堂 `lessonSpaceId`；Core `chat-store.ts` 支持显式 scope 与 `pageContext.spaceId` 回退 |
| P1 | 旧控制块/旧 `outline` 工具名兼容回退缺失（`ExamPrepView.test.ts` 11/13） | **已关闭**。`CompanionPanel.svelte` 默认合成上下文走旧路径；Core `turn.ts` 复用旧解析器映射 `[[梳理考点:...]]` / `outline` 到 `exam.generate_outline`，复用旧执行器与版本提交；`ExamPrepView.test.ts` **13/13** |
| P1 | `allowedSpaceIds=[]` 时 `exam.create_plan` 可写入任意课程 | **已关闭**。`src/lib/ice/gateway.ts` 在读取目标前对空范围拒绝 `exam.create_plan` / `exam.update_plan`；新增空数组回归（含直接创建仍可用、无弹窗/无数据变化） |
| P1 | 对齐双栏视图 PDF 容器无固定高度 | **已关闭**。`ReaderView.svelte` 为 `.aligned-split .aligned-col-source .pdf-stage` 及 stacked 规则补高度；保留至 ZCode 二期之后 |

## 三、Codex Core 修复复核

- 空范围考试写拒绝：`gateway.ts` 在 `allowed.length === 0` 时直接 `denied()`，非空范围仍逐课程校验。
- 旧协议兼容：`turn.ts` 支持 `[[梳理考点:...]]` 与 `[[学习工具:{"tool":"outline"...}]]`，绑定当前考试与选中版本；无会话时拒绝指定同步课程。
- scope：显式 `allowedSpaceIds`（含 `[]`）优先；未指定时按有效考试课程、会话课程、页面课程回退。
- 失败写不洗白：`turn.ts` 汇总整轮非只读失败步骤；后续成功读不能改判成功；`runtime.ts` 失败后仍保留文本 delta；最终内容以失败原因收敛。
- 书架校验：`bookshelf.ts` 拒绝 IP 字面量、明显本地域名、常见回环/通配 DNS 别名；保留禁跳转、禁凭据；明确记录浏览器无法校验真实 DNS 解析的限制。
- `CONTRACT.md` 已补齐 `resolveIceMemoryConflict`、`rejectIceMemoryCandidate`、`iceMemoryContext`。

Codex 报告与独立复跑一致：Core 定向 **22 文件 708/708**（含 ExamPrepView 13/13、QuickExamForm 11/11），`npm run check` 通过。

## 四、ZCode 二期 A–E 复核摘要

- **A（Z2 宿主/路由）**：search 查询编码规范化；同路由 `#/reading?tab=` 真实 tab 回执校验；`open_ice` 失败不伪成功、focus 校验；选区限定主内容区并排除可编辑/表单；英语 Coach/阅读拆包加载与失败重试；Coach handoff 同路由重挂载与失败清理；App 向 `LibraryView` 传 `namespace="english"`。
- **B（Z5 阅读）**：英语阅读链接统一改 `#/english?tab=read`；ReadingHomeView 响应 prop/hash/popstate 同步 tab；`LibraryView` 支持 `namespace` 过滤，兼容旧调用。
- **C（Z6 记忆）**：space 模式清除按 `spaceId` 及 kind/from/to 范围调用 `clearIceMemoryData`；检查真实返回避免伪报成功；删除后清理/标记失效冲突；敏感内容提交前拦截；确认框/编辑焦点与 tablist 键盘支持；消费 `rejectIceMemoryCandidate`。
- **D（Z1 Ice Chat）**：记录 Ice 终态（success/error/cancelled），`finally` 不再把 error 覆盖为 done；实时会话失败提示与重试；活动阶段单 live region、流式正文不进 live region；创建会话失败归位 error；导航能力判断补齐；步骤增长跟随滚动。
- **E（Z3 阅读器）**：PDF 首末页横滑边界；异构页高恢复预取与重收敛；文本横向滚轮/触摸过滤控件与面板；自动收隐/唤醒焦点保持；`Shift+方向键` 不翻页；恢复后同步页码条。
- 总指挥 P0/P1 修复均保留，未被二期回退（浏览器与源码均确认）。

## 五、独立验证命令与结果

| 验证 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run check` | **0 errors / 0 warnings**，1629 files，退出码 0 |
| Core 定向 | `npx vitest run src/lib/ice/ src/lib/english-coach src/lib/chat src/lib/agent/ src/lib/contract.test.ts src/lib/exam-plans.test.ts src/components/exam/QuickExamForm.test.ts src/views/ExamPrepView.test.ts --maxWorkers=3 --minWorkers=1 --reporter=dot` | **22 文件 708/708**，退出码 0 |
| 全量测试 | `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1` | **221 文件 2002/2002**，118.13s，退出码 0 |
| 生产构建 | `npm run build` | **成功**，716 modules，8.44s，退出码 0；仅既有 wasm/externalize 提示与 chunk >400kB 警告 |
| 浏览器冒烟 | dev-isolated `http://localhost:5174`（`LO_GATEWAY_PORT=9`、`LO_DATA_PORT=9`） | `#/today`、`#/reading`、`#/reading?tab=shelf`、`#/english?tab=read`、`#/english`、`#/exam`、`#/footprints` 均渲染；`#/reading` tab 选中正确，英语阅读链接均为 `#/english?tab=read`；英语 Coach 页显示 Coach chip 且无 Ice orb；普通页面显示 Ice orb；orb `pointer-events:auto` 且命中，点击后面板 `is-open` 且命中 |
| 控制台 | preview console/network | 仅 dev-isolated 预期 `/gw/health`、`/api/v1/health` 500（端口 9 不可达），无新增应用错误 |

> 说明：测试中出现既有样例文章 `127.0.0.1:3000 ECONNREFUSED / ::1:3000 EACCES` stderr，不影响断言；`#/english?tab=read` 为英语阅读书架路由，当前仍显示 Ice orb（Coach 仅覆盖 Coach 工作台路由），记为已知边界。

## 六、已知限制与发布前建议

1. **未在真实桌面端/Tauri/WebView2 验收**：当前仅验证 Web 开发服务器浏览器冒烟；桌面文件授权、目录句柄、更新器与 WebView2 兼容性未走查。
2. **未做真实模型 B5 验收**：模型流、工具选择、真实网关/内置 API 仅由合成/单元测试覆盖。
3. **未做真实大 PDF/真实 pdf.js worker/WASM 渲染走查**：PDF 连续滚动、虚拟化、异构页高、手势与焦点在真实布局中的手感仍需人工确认。
4. **未执行 500+ 全量浏览器走查**：夜间按计划只做定向与冒烟；完整回归需另行安排。
5. **残余 P2/P3（不阻塞阶段验收）**：
   - 课堂/备考/阅读页侧边对话面板与根级 Ice 球/面板双入口策略未统一；
   - `#/english?tab=read` 显示 Ice orb 而非 Coach 入口；
   - Z4 `outline-progress-fill` 的 `transition: width` 与颜色过渡；Z8 `AnimatedBackground` 的 color 过渡；`FootprintsView` 未接 CountUp；
   - Z6 的失效冲突清理依赖 UI 补偿，历史敏感记忆仍由 core 过滤边界限制；部分 P3 无障碍/动效细节未清；
   - Z1 失败终态未跨刷新持久化，`TextShimmer` 无关闭 live 的 prop（本轮通过外层结构调整规避嵌套）。
6. **提交建议**：当前工作树含大量既有未提交改动与夜间新增/修改文件，提交前按范围人工核对，不要把 R2–R5 证据目录或临时辅助文件误纳入；建议先提交为开发里程碑，再补桌面/真实模型/大 PDF 专项后再对外发布。