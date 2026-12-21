# DeepSeek · 界面接线与交接记录（UI-HANDOFF）

本文件记录个人学习 Agent 本轮界面侧对核心接口的真实消费、验证方式与需要协调者关注的事项。界面只从 `src/lib/index.ts`（组件内 `../lib` / `../../lib`）导入；没有修改 `src/lib/**`、`src/App.svelte`、全局路由、全局样式、英语、桌面壳或依赖。

## 1. 已消费的核心契约（均来自公共入口）

| 契约 | 消费位置 | 用途与行为 |
|---|---|---|
| `StudyTool` / `StudyResult` / `StudyToolEvent` | `src/components/agent/contract.ts`（转出）、`toolEvents.ts`、`StudyToolTrail.svelte`、`StudyResultCards.svelte`、`CompanionPanel.svelte` | 运行态事件按 `callId` 合并；每个调用只保留先到的终态；本地仅做纯文本截断与转义渲染，不解析模型文字来执行操作或拼链接。 |
| `SendChatMessageStreamParams.onToolEvent` | `src/components/CompanionPanel.svelte` | 实时学习动作进度显示在消息流内，不遮挡输入框；完成后清空临时事件，改用已持久化结果展示。 |
| `ChatMessage.studyResults` | `src/components/CompanionPanel.svelte` → `StudyResultCards.svelte` | 历史消息重开/刷新后仍展示可打开的笔记、闪卡、考点与题组；与旧 `examSheetId` 按 `id` 去重为一张卡。 |
| 既有 `getNote` / `getFlashcard` / `listExamSheets` / `getExamPlan` / `listQuestions` | `src/components/agent/StudyResultCards.svelte` | 点击结果卡时重新解析真实目标：已删除/不存在提示中文失效原因，绝不按标题打开同名诱饵；题组仅按持久化 `questionIds` 打开。 |
| 既有 `QuestionInput` / `submitQuestionAttempt` / 练习题组件 | `src/components/exam/ExamPractice.svelte`（新增 `questionSet` 模式） | 复用 `ExamPractice` 与 `QuestionInput` 逐题呈现给定题组：先作答后显示反馈、参考答案、出处与解析；不调用生成/诊断/模考/交卷接口。 |
| 既有 `onTaskProgress` / `onDelta` / `AbortSignal` / `outlineId` / `onOpenOutline` | `src/components/CompanionPanel.svelte` | 保持兼容；流式输出仅在接近底部时跟随，用户向上阅读不被抢滚动；`outlineId` 仍由当前打开的版本决定。 |

## 2. 界面侧交付文件

新增：

- `src/components/agent/contract.ts`：转出公共契约类型，仅保留 UI 局部 `PracticeRequest` 结构。
- `src/components/agent/toolEvents.ts`：事件校验、按 `callId` 合并、终态收敛（未终结的运行态在失败/中断时转 `cancelled`）、纯文本截断与结果文案。
- `src/components/agent/StudyToolTrail.svelte`：轻量学习动作进度条（不遮输入、不展示内部指令或原始错误）。
- `src/components/agent/StudyResultCards.svelte`：真实结果卡、旧 `examSheetId` 去重、点击前实时核验与失效提示。
- `src/components/agent/*.test.ts`、`CompanionSwitchHarness.svelte`：结果组件与晚到回调/切换会话测试。

修改：

- `src/components/CompanionPanel.svelte`：工具进度与持久化结果展示、失败/停止时保留已成功部分、切换课堂/关闭面板/撤回时中止并隔离晚到回调、失败原话恢复且保留新草稿、出处范围标签（课堂）、多动作与历史定位。
- `src/views/LessonView.svelte`：出处范围标签（本讲 / 本讲课件 / 本课程资料 / 同课其他讲 / 跨课引用）；跨课引用只读跳转，不改当前课堂归属。
- `src/views/ExamPrepView.svelte`：自然改稿与版本/打印保留、题组结果在主页“本次题组”区打开、多课程上下文展示全部课程名并提示归属确认。
- `src/components/exam/ExamPractice.svelte`：新增题组模式（`questionSet`），按返回的 `questionIds` 顺序逐题作答，支持部分题目被删除时按实际数量提示并继续；不静默启动整套模考/诊断/重新出题。
- `src/components/spaces/SpaceMaterialsTab.test.ts`：补充空资料态 Z-Library 入口“仅用户点击才打开”断言。
- 对应测试：`CompanionPanel.test.ts`、`ExamPrepView.test.ts`、`LessonView.test.ts`、`ExamPractice.questionSet.test.ts`、`StudyResultCards.test.ts`、`toolEvents.test.ts`、`SpaceMaterialsTab.test.ts`。

## 3. 需要协调者 / Antigravity 关注的事项（不阻断本轮界面交付）

1. **多课程考点资料同步（已在返修解决）**：核心返修已使多课程考试默认只生成并保存在本次备考（`getExamOutlineMaterial` 返回 `undefined`），只有明确传入 `targetSpaceId`（或自然语言明确指定课程）时才同步到有效目标课程；旧映射与用户手改原件不迁移不覆盖。界面已按真实映射展示保存位置、旧映射目标、历史版本差异与删除目标，不再预告或显示「已自动保存」。
2. **宿主拒绝/澄清展示来源**：按 `CORE-HANDOFF.md` 第 5.2 节，核心仍用 `StudyToolEvent.state: 'failed'` + 纯文本原因表达授权拒绝、澄清与执行失败。界面仅依据宿主事件原因做显示分类（需要确认 / 未执行 / 未完成）并清洗面向模型的内部指令；不从模型正文判断权限，任何非 `done` 事件都不会生成成功卡。若后续核心改为结构化原因码可进一步解耦，但当前不阻断。
3. **旧错误文案**：断网/被拦截请求时核心 `ai.ts` 返回的文案含“第三方服务还需要允许浏览器跨域访问（CORS）”，界面按原样显示；不作为本轮 UI 回归项。
4. **测试中直接初始化数据库**：`LessonView.test.ts`、`ExamPrepView.test.ts` 为建立合成夹具/注入消息保存失败直接 `import { db } from '../lib/db'`，与仓库既有 `NotificationsView.test.ts` / `TimelineView.test.ts` 做法一致；生产组件无任何深层导入。
5. 无新增公共接口请求；本轮所需 `targetSpaceId`、`StudyToolEvent` 与 `studyResults` 已由 Antigravity 在 `CORE-HANDOFF.md` 交付并通过 `npm run check`。

## 4. 返修交接（2026-12-21，对应 REWORK.md）

- 详细结果、复现与证据见 `docs/reports/personal-agent-rework-DeepSeek.md`。
- 新增/修改：
  - `src/components/agent/toolEvents.ts`：宿主失败原因清洗与显示分类（需要确认 / 未执行 / 未完成）、畸形结果过滤、完成回合保留失败通知 `leftoverFailureEvents`。
  - `src/components/agent/StudyToolTrail.svelte`：状态标签与图标区分；仍仅纯文本渲染。
  - `src/components/agent/StudyResultCards.svelte`：只渲染可展示的真实结果，过滤空/畸形结果。
  - `src/components/CompanionPanel.svelte`：完成回合保留拒绝/澄清/失败说明；消息保存失败的已保存动作说明；非中文底层异常转中文提示。
  - `src/views/ExamPrepView.svelte`：按真实 `getExamOutlineMaterial` 解析保存位置/目标课程、历史版本匹配判断、删除目标回退、仅用户实际打开的版本才传 `outlineId`（修复失败重试底稿身份漂移）。
  - 测试：`toolEvents.test.ts`（8）、`StudyResultCards.test.ts`（8）、`CompanionPanel.test.ts`（19）、`ExamPrepView.test.ts`（13）及原有 `ExamPractice.questionSet.test.ts`（4）、`LessonView.test.ts`（2）、`SpaceMaterialsTab.test.ts`（4）。
- 浏览器走查证据：`docs/reports/personal-agent-DeepSeek/results-walk1..5.json` 与截图；W1–W5 共 123/123 项通过，其中 W5 返修专项 40/40。
- 最终命令结果：`npm run check` 0 错误 0 警告；`npm test` 169 文件 / 1300 项通过；`npm run build` 成功（616 modules，7.46s，既有告警）；Codex 独立探针 10/10 通过。

## 5. 第二轮联调交接（2026-12-21，对应 REWORK-2.md）

- 详细结果、复现步骤与证据见 `docs/reports/personal-agent-rework2-DeepSeek.md` 与 `docs/reports/personal-agent-rework2-DeepSeek/README.md`；可复现脚本在 `docs/reports/personal-agent-rework2-DeepSeek/scripts/`。
- 产品代码仅做一处显示文案清洗：`src/components/agent/toolEvents.ts` 将核心第二轮新增的拒绝原因（讨论/翻译/假设背景、背景提课未授权跨课读取、指定课程未授权保存）转为面向学生的提示，并在 `toolEvents.test.ts` 补回归；权限判定全部保留在核心宿主，界面不解析模型文字授权、不新增固定任务选择器或确认弹窗。
- 复跑原有 W1–W5（证据写入新目录）：28/28、37/37、7/7、11/11、40/40；新增 W6 意图授权专项：39/39；合计 162/162，59 张截图，页面无未捕获异常。
- 独立用例：Codex 原探针 10/10、第二轮意图用例 8/8；最终 `npm run check` 0/0、`npm test` 169 文件 / 1301 项、`npm run build` 成功（616 modules，7.51s，既有告警）。

## 6. 第三轮联调交接（2026-12-21，对应 REWORK-3.md）

- 详细结果、复现步骤与证据见 `docs/reports/personal-agent-rework3-DeepSeek.md` 与 `docs/reports/personal-agent-rework3-DeepSeek/README.md`；可复现脚本在 `docs/reports/personal-agent-rework3-DeepSeek/scripts/`（含新增 `walk7-context.mjs`）。
- 产品代码仅做一处显示分类与文案清洗：`src/components/agent/toolEvents.ts` 将核心第三轮新增的「转述任务/个人自述/讨论/翻译/假设」拒绝原因转为面向学生的提示，并把「前文多项待办尚未明确执行项」归入「需要确认」；`toolEvents.test.ts` 补回归。权限判定仍全部在核心宿主，界面不判权、不新增固定任务选择器或确认弹窗。
- 复跑原有 W1–W6（新证据目录）：28/28、37/37、7/7、11/11、40/40、39/39；新增 W7 第三轮语境授权专项：38/38；合计 200/200，76 张截图，页面无未捕获异常。
- 独立用例：Codex 原探针 10/10、第二轮意图用例 8/8、第三轮语境用例 9/9；最终 `npm run check` 0/0、`npm test` 169 文件 / 1302 项、`npm run build` 成功（616 modules，7.53s，既有告警）。
