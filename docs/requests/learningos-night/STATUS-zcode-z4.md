# Z4 状态 — 备考体验优化与极简添加考试

- 状态：完成（Z4 自身文件与定向测试已完成；仅剩 `ExamPrepView.test.ts` 2 条旧控制块兼容用例，属 Z1/core 兼容缺口，见“遗留/阻塞”）
- 更新：2026-12-22（按 Z7 只读复核修复：恢复 `QuickExamForm` 兼容说明以通过 `CourseExamCard.test.ts`、自动建议标题时清除 `titleError`/`aria-invalid`、补充表单与删除确认键盘焦点管理、`required`/`aria-required`、阶段按钮 `aria-current`）
- 边界：只改下列本人文件；未触碰 `src/lib/**`、`src/App.svelte`、其他 `src/views`/`src/components` 目录、`src/components/spaces/**`、依赖/构建配置、`public/**`、`src-tauri/**`、`website/**`、git 状态或密钥。

## 改动文件

- `src/views/ExamPrepView.svelte`
- `src/views/ExamPrepView.home.test.ts`（新增）
- `src/views/ExamPrepView.newuser.test.ts`（更新过时「备考问答」断言为 Ice/CompanionPanel 打开与可交互）
- `src/components/exam/QuickExamForm.svelte`
- `src/components/exam/QuickExamForm.test.ts`
- `src/components/exam/examForm.ts`（新增，纯函数工具）
- `src/components/exam/examForm.test.ts`（新增）
- `docs/requests/learningos-night/STATUS-zcode-z4.md`
- `docs/requests/learningos-night/NEEDS-z4.md`

> 说明：`src/components/exam/ExamMaterials.svelte` 在进入工作前/并行期间已有他人未提交改动（接入 StudyBrowserPanel）；Z4 未触碰该文件。

## 已完成内容

1. **备考首页信息层级与主操作**
   - 显著「添加考试」入口：有考试时在页头主按钮；空状态提供独立简洁卡片 + 主按钮，初始不展开任何复杂配置。
   - 待准备考试改为卡片：突出考试名称、倒计时（`plan-countdown`）、类型/日期/关联课程、范围概览（范围原文摘要 / 限定课堂数 / 整门课默认）。
   - 卡片主操作：按当前阶段突出主按钮（梳理考点/开始诊断/错题训练/限时模考/考前清单），并支持直接切换阶段（`updateExamPlan({stage})`）后进入 `/exam/:id`；阶段快捷按钮当前项带 `aria-current="true"`（详情页阶段按钮带 `aria-current="step"`）。
   - 卡片支持「编辑」（复用极简表单，仅改名称/日期/类型/课程，保留范围/目标等设置）与两步确认「删除」。
   - 可选接入 Z8 `src/components/motion/SpotlightCard.svelte` 到考试卡片悬停（未改 Z8 文件）。
   - 计划详情页头部改为 hero 布局：突出标题、类型/日期、关联课程 chips、倒计时、考试范围/目标；保留「改范围 / 问 AI / 删除」与原有全部内容/测试文案。
   - 键盘焦点管理：打开添加/编辑表单后聚焦标题输入（`QuickExamForm` mount 自动聚焦，详情页 `改范围` tick 后聚焦）；取消添加聚焦回「添加考试」按钮；取消编辑与保存后归还焦点到对应「编辑 / 改范围」按钮；删除确认出现时聚焦「取消」按钮，取消后焦点归还该卡片的「删除」按钮。

2. **极简添加/编辑考试表单（`QuickExamForm.svelte`）**
   - 必填三项即可创建：考试名称 + 日期 + 关联课程；类型默认期末（小测/期中/期末/其他可选）；表单项带 `required`/`aria-required`（课程多选 fieldset 在必填场景标记 `aria-required="true"`）。
   - 名称随所选课程与类型自动建议为 `高等数学 · 期末考试`（多课程 `XX等 N 门 · 期末考试`）；用户手动编辑后不再覆盖；自动建议出合法标题时同步清除 `titleError` 与 `aria-invalid`。
   - 日期提供「今天 / 明天 / 一周后」快捷项（本地日期计算 `YYYY-MM-DD`，不使用 UTC）+ 自选 `input[type=date]`。
   - 关联课程多选：默认当前课程（来源优先级：显式 `initialSpaceIds` > 单课程 `spaceId` > 宿主传入 `currentSpaceId` > 上一路由来源 `currentSourceHash` > 最后访问的课程 `getSectionRoute('spaces')` > 唯一课程 > 不预选）；单课程上下文显示「当前课程」。
   - 校验失败提示：缺名称 / 缺日期或非法日期 / 缺课程（没有任何课程时说明先建课程），字段 `aria-invalid` / `role=alert`，并聚焦首个无效项；API 失败如实显示错误，不伪报成功。
   - 提交调用公开接口 `createExamPlan({title,date,spaceIds,kind})`；编辑调用宿主注入的 `updateExamPlan` 同参更新；「创建考试」直接触发 `onNavigate('/exam/:id')`；保留「只创建」与取消。
   - 说明文案已恢复与既有 `CourseExamCard.test.ts` 兼容并保留新意思：「创建后会直接进入这场考试的计划。范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。」
   - 表单保持 720px/600px 响应式折叠、键盘可达、焦点可见；颜色全部沿用现有 token；过渡使用 `--duration-fast`（减少动效下为 0）。

3. **公开接口确认**
   - 已只读确认 `src/lib/index.ts` 导出 `createExamPlan`、`updateExamPlan`、`deleteExamPlan`、`getSectionRoute` 等；无缺失字段，未写 core 适配层，未直接写 DB。
   - `docs/requests/learningos-night/NEEDS-z4.md` 第 1 项无接口缺口；第 2 项已解决；第 3 项旧控制块兼容缺口继续开放。

4. **测试**
   - 新增/更新测试覆盖：空状态入口与不展示复杂配置、最简三项创建并进入、课程多选/默认当前课程、日期快捷/自定义本地日期、校验失败提示、自动建议标题清除 `titleError`/`aria-invalid`、打开聚焦与必填语义、空名称提交后自动填充恢复、编辑（首页/详情页，保留范围目标）、删除（首页两步确认/详情页）、焦点归还（添加/编辑/改范围/删除确认）、卡片信息层级与阶段主操作、编辑无课程计划不误绑当前课程、API 错误可见。
   - 原 `QuickExamForm.test.ts` 3 条覆盖保留并更新新文案/参数。
   - 按 Z1 `STATUS-zcode-z1.md` 确认的“非 Coach 对话对象统一 Ice 身份”口径，更新 `ExamPrepView.newuser.test.ts` 首条用例：不再等待旧标题「备考问答」，改为验证默认收起、点击「问 AI」后 `.companion` 出现且含 Ice 身份、输入区 `[data-companion-input]` 可用、输入文字后「发送」由禁用变为可用、点击「收起 AI」后 `.companion` 卸载；保留空状态与后续加题/诊断的全部原覆盖，未改 CompanionPanel 或其他人文件。
   - `ExamPrepView.test.ts` 原文件未改写，保留 2 条旧控制块失败作为 Z1/core 兼容缺口（见下）。

## 测试命令与准确结果

1. `npx vitest run src/components/exam src/views/ExamPrepView.home.test.ts src/views/ExamPrepView.newuser.test.ts src/components/spaces/CourseExamCard.test.ts --reporter=dot`（Z7 指定复跑命令）
   - **6 files passed；37/37 tests passed，0 failed**
   - 分文件：`src/components/exam` 下 3 文件 19/19（`QuickExamForm.test.ts` 11/11、`examForm.test.ts` 4/4、`ExamPractice.questionSet.test.ts` 4/4）；`ExamPrepView.home.test.ts` 7/7；`ExamPrepView.newuser.test.ts` 8/8；`CourseExamCard.test.ts` 3/3。

2. `npx vitest run src/views/ExamPrepView.test.ts --reporter=dot`
   - **1 file failed；13 tests：11 passed / 2 failed**（均为旧控制块兼容缺口，见下）。

3. `npm run check`
   - **退出码 0：svelte-check found 0 errors and 0 warnings**（全树当前 0 error / 0 warning；Z4 文件无新增告警；`aria-required` 在 `fieldset` 上的 Svelte a11y 提示已用 `svelte-ignore` 精确处理）。

## 遗留/阻塞

- `ExamPrepView.test.ts` 2 条失败（`edits an outline from natural chat...`、`reuses the same multi-course outline version after an assistant-message save failure`）：测试模拟旧控制块 `[[梳理考点:...]]` / `[[学习工具:{"tool":"outline"...}]]`，当前 CompanionPanel 走 Ice 运行时后把 `outline` 当作能力名并返回「未知能力 outline / 当前没有这个接口」，旧控制块未被解析/映射。
  - 已确认这两条**不是 Z4 可自行更新文案掩盖的过时 UI 断言**：它们验证的是 core 计划中“兼容控制块回退 + 旧工具/旧 agent 最小桥接”的功能链路（考点梳理从聊天触发、保存失败重试复用同一版本）；若由 Z4 改写成原生 `tool_calls` 或改断言，会掩盖 core 兼容回退的真实回归。故保持原样，记录为 Z1/core 兼容缺口，由 Z1/core 修复或由总指挥决定统一迁移口径。
- `docs/requests/learningos-night/NEEDS-z4.md` 第 2 项（旧标题断言）已解决；第 3 项（旧控制块兼容）继续保留开放。
- `ExamPrepView.svelte` 的 `transition: width`（原 Z7 提到 `:1543`）经 Z7 核对为 HEAD 既有代码，非 Z4 引入，Z4 未改动。
- 未做浏览器实机视觉走查（夜间只跑定向单测与静态检查）；1280/1024/窄屏、焦点与减少动效通过 CSS 约束与组件测试检查，早晨可做浏览器复验。
