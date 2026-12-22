# 早晨总指挥复核记录（2026-12-22）

- 输入：Codex `FINAL-codex.md`、ZCode `FINAL-zcode.md` / `ISSUES-zcode.md` / `QA.md`
- 依据计划：[learningos-night-plan.md](../../tasks/learningos-night-plan.md)
- 原则：先处理 P0/P1；Core 文件按 AGENTS.md 仍归 Codex，不在未授权时改写 `src/lib/**`（Coordinator 三文件除外）。

## 一、已修复并验证

### 1. [P0][Z2] Ice 宿主指针事件穿透（阻断）

- 修改：
  - `src/components/ice/host/IceOrb.svelte`：`.ice-orb`、`.ice-step-pill` 增加 `pointer-events: auto`
  - `src/components/ice/host/IceAuthorizationCard.svelte`：`.ice-auth-layer`、`.ice-auth-backdrop`、`.ice-auth-card` 增加 `pointer-events: auto`，确认卡全屏拦截
- 真实浏览器验证（dev-isolated `http://localhost:5174`，跳过开场后）：
  - 悬浮球 computed `pointer-events: auto`；`elementFromPoint` 命中 orb 内部 SVG
  - 点击 orb 后根级面板 `is-open`，`elementFromPoint` 命中面板内部
  - CSSOM 确认 `.ice-step-pill`、`.ice-auth-layer`、`.ice-auth-backdrop`、`.ice-auth-card` 均为 `pointer-events: auto`

### 2. [P1][Z2] 根级 Ice 面板未绑定页面实体与授权范围

- 修改：
  - `src/components/ice/host/IceHost.svelte`：新增 `panelContext` 派生与课堂 `lessonSpaceId` 解析；向根面板传入 `spaceId / lessonId / examPlanId / articleId / selection`
  - `src/components/ice/host/PanelStub.svelte`：测试桩接收并暴露上述字段
  - `src/components/ice/host/IceHost.test.ts`：新增根面板实体范围传递测试（课程/课堂）
- 说明：课程/复习页的 `spaceId` 会进入 `chat-store` scope；课堂路由通过 `getLesson` 补齐 `spaceId`。Core 侧空 scope 覆盖问题仍需在 Codex 跟进（见下）。

### 3. [P1][Core/Z1 → Z4] 旧控制块回退导致 2 条备考用例失败

- 修改：`src/components/CompanionPanel.svelte` 仅在 `getIcePageContext()` 返回真实页面上下文时启用 Ice 分支；默认合成快照 `{page:'ice', route:'#/ice'}` 仍走旧运行路径，保留旧控制块兼容（同时符合 Z1 STATUS 的“真实上下文才传 ice”）。
- 结果：`npx vitest run src/views/ExamPrepView.test.ts` → **13/13 通过**（此前 11/13）。
- 剩余：Ice 分支内的旧 `[[梳理考点:...]]` / `outline` 工具名映射仍建议 Core 补兼容（真实模型新协议使用原生/JSON 工具调用；此项为 P2/兼容性增强）。

### 4. [P1][Z3] 对齐双栏视图 PDF 容器无固定高度

- 修改：`src/views/ReaderView.svelte` 增加：
  - `.aligned-split .aligned-col-source .pdf-stage { height: calc(var(--reader-room) - 48px); min-height: 0; overflow: hidden; }`
  - `.aligned-split.is-stacked .aligned-col-source .pdf-stage { height: min(72dvh, calc(var(--reader-room) - 48px)); }`
- 说明：使 `.pdf-reader-shell` 获得确定高度，`.pdf-viewport` 内部滚动/虚拟化/页码联动可工作；尚未做真实大 PDF 双栏布局走查。

## 二、验证结果（准确命令）

| 验证项 | 结果 |
|---|---|
| IceHost/CompanionPanel 定向 | `npx vitest run src/components/ice/host/IceHost.test.ts src/components/CompanionPanel.test.ts src/components/ice/host --maxWorkers=2 --minWorkers=1 --reporter=dot` → **6 文件 77/77** |
| 备考视图旧协议 | `npx vitest run src/views/ExamPrepView.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` → **13/13** |
| 阅读器定向 | `npx vitest run src/components/reader src/views/ReaderView.test.ts src/views/ReaderView.ttsPrompt.test.ts --maxWorkers=2 --minWorkers=1 --reporter=dot` → **10 文件 56/56**（既有 127.0.0.1:3000 stderr 不影响） |
| 类型检查 | `npm run check` → **0 errors / 0 warnings**，退出码 0 |
| 全量测试 | `npm test` → **216 文件 1920/1920**，37.50s，退出码 0 |
| 生产构建 | `npm run build` → **成功**，715 modules，9.09s；仅有既有 chunk >400kB 警告与 wasm externalize 提示 |
| 浏览器冒烟 | `#/today`、`#/reading`、`#/reading?tab=shelf`、`#/english`、`#/exam`、`#/footprints`、`#/spaces` 均渲染；英语显示 Coach chip 不显示 Ice orb，其余显示 Ice orb；dev-isolated 的 `/gw/health`、`/api/v1/health` 500 来自 `LO_DATA_PORT=9`，非产品缺陷 |

## 三、仍未关闭的 Core P1（需 Codex）

1. **`allowedSpaceIds=[]` 时 `exam.create_plan` 归属校验可绕过**
   - 位置：`src/lib/ice/gateway.ts:106-113`（`if (allowed.length && !ids.every(scoped))`）
   - 建议：`allowed.length === 0` 时对 `exam.create_plan` / `exam.update_plan` 直接 `denied()`（或要求宿主显式授权范围），补 `allowedSpaceIds: []` 回归测试；`QuickExamForm` 直接走公开 `createExamPlan` 不受影响。
2. **通过 Ice 分支的旧控制块/旧工具名兼容缺失**
   - 位置：`src/lib/ice/turn.ts:8-19`
   - 现状：UI 回退已让既有测试 13/13 通过，但真实 Ice 上下文下 `[[梳理考点:...]]`、`outline` 旧工具名仍不在 `compatibility()` 映射内；建议 Core 最小映射到 `exam.generate_outline` / 旧工具名并补测试。
3. **P2 建议同步处理（QA 已列）**
   - `src/lib/chat-store.ts:1271-1275`：显式 `allowedSpaceIds` 优先，空 scope 时从 `pageContext.spaceId` 回退，避免覆盖 `scopeOptions` 默认值。
   - `src/lib/ice/turn.ts:74-78`、`runtime.ts:102-107`：记录本轮失败写操作，防止“失败写 → 成功读 → 最终 ok:true”洗白，并保留失败后的文本。
   - `src/lib/ice/bookshelf.ts:11-18,72-79`：公开 HTTPS 校验的私有地址/SSRF 边角。
   - `CONTRACT.md` 补 `resolveIceMemoryConflict` 导出记录（Z6 NEEDS）。
   - Codex 修复提示词见 [learningos-night-prompts.md](../../tasks/learningos-night-prompts.md) 第四节。

## 四、未解决的长尾（不阻塞本轮报告，但发布前需排期）

- Z1：Ice 失败但请求 resolve 时 `finally` 覆盖 avatar 为 done；`IceGenerationProgress` 嵌套 live region；步骤不跨刷新持久化。
- Z2：search 编码回执、同路由 reading tab / Coach handoff、双面板入口、懒加载降级、`open_ice` 假成功、选区范围。
- Z3：首页/末页横滑回页顶、异构页高恢复、文本横向事件劫持、自动收隐焦点、Shift+方向键、真实 PDF/窄屏布局。
- Z5：英语阅读链接仍指向 `#/english`、英语书架复用 `LibraryView` 过滤通用文章、`?tab=` 前进后退同步、导入 `readingNamespace`。
- Z6：space 模式清除误伤其它课程、删除记忆后冲突残留、忽略 false/undefined 回执、敏感内容过滤一致性、确认框/键盘焦点、`rejectIceMemoryCandidate` 未消费。
- Z4：既有 `outline-progress-fill` 的 width 过渡；Z8：`AnimatedBackground` color 过渡；`FootprintsView` 未接 CountUp。
- 真实桌面/WebView2、真实模型 B5、真实 PDF 大文件、500+ 浏览器走查均未在夜间执行。

## 五、Git 与边界

- 未执行 `git commit/add/reset/checkout/stash`；未安装/升级依赖；未改 `.env*`/真实密钥/旧验收证据；未改 R2–R5 证据。
- 工作树仍有既有未提交改动与夜间新增改动；提交前需按范围核对。
