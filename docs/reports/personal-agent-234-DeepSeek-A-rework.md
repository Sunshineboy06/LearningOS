# Personal Agent 第二、三、四阶段 · DeepSeek A 返工报告

日期：2026-12-21。依据：`docs/reports/personal-agent-234-acceptance.md`（F1–F4、F7）、Antigravity 返工后更新的 `docs/requests/personal-agent-234/CORE-HANDOFF.md`（C-13、§2.4.1、§2.4.2）与 `docs/requests/personal-agent-234/DICT-HANDOFF.md`。窗口：DeepSeek A（端口段 5530–5539）。

## 1. 返工完成情况总览

| 要求 | 状态 | 关键结果 |
|---|---|---|
| 1. 适配 F1–F4 核心新能力并补充端到端走查 | **完成**（1 条核心持久化限制见 §4） | K3 冻结原话通过；E4 四栏改版、E6 冻结原话、P4 改期/取消、跨轮 `search_notes`→Coach 全部实测通过；P234 **74/74** |
| 2. 修复伴学输入框上方提示语右端裁断（F7） | **完成** | `.ctx-line` 自然换行 + 完整 `title`；1280×800 与 1152×720/125% 无裁切；P9 **6/6** |
| 3. 1024px@125% 窄屏悬浮 Logo 轻遮挡（F7） | **已诊断并登记最小补丁**（共用 `App.svelte` 非本窗口归属，未改源码） | 确认是滚动后透明吸顶栏叠在卡片上方，非缺少顶部安全边距；坐标与最小补丁见 §3，登记于 `UI-HANDOFF.md` §6 |
| 4. 统一离线词典状态统计口径（F7） | **完成** | `refreshDictionaryStatus()` 按 SW 完整代际计 **55 项**，新增纯函数模块与 **7 项**单测；DICT-HANDOFF 确认无并发冲突 |
| 最终命令、走查与报告 | **完成** | check 0/0；test **177 文件 1393 项**；隔离构建 629 modules 23.57s；旧回归 **328/328**；D1 **18/18** |

## 2. F1–F4 适配与联调

### 2.1 核心能力消费（CORE-HANDOFF C-13）

- `src/components/agent/toolEvents.ts`
  - `MergedToolEvent` 新增 `actionTool?: StudyToolEvent['actionTool']`，在 `mergeToolEvents`、`settleRunningToolEvents`、`leftoverFailureEvents`、`leftoverTurnEvents` 全链路保留。
  - 运行文案按 `actionTool` 区分：`update_study_plan` →「正在调整学习任务…」，`cancel_study_plan` →「正在取消指定学习任务…」（tag 仍为「学习计划」）。
  - `failureNoticeText(tool, raw, actionTool?)` 的澄清主体区分「调整学习任务 / 取消学习任务 / 创建学习任务」。
  - `resultText` / `isDisplayableResult` 支持 `study_task.action?: 'created' | 'updated' | 'cancelled'`（非法 action 不显示）；`doneResults` 去重键改为 `study_task:<id>:<action>`，避免同任务不同动作被错误合并。
  - `leftoverTurnEvents` 增加保留完成态 `study_task(action:'cancelled')`：因核心 `execCancelStudyPlan` 返回 `persisted:false`，该结果不进入 `ChatMessage.studyResults`；界面在完成回合的实时结果区继续显示取消回执卡，不会丢失。
- `src/components/agent/StudyResultCards.svelte`
  - `study_task` 卡片键含 `action`；`updated` 显示「已调整，打开课程计划查看」，经 `listStudyTasks(spaceId)` 核验活动任务后打开 `#/spaces/<spaceId>?tab=plan`（若任务再次变动/删除给出「已再次变动或已删除」）；`cancelled` 显示「已移入可恢复回收站」，**不渲染打开按钮**；`created` 保持原逻辑。
  - `toolEvents.test.ts` 新增 1 项、`StudyResultCards.test.ts` 新增 1 项覆盖以上行为。
- `src/components/CompanionPanel.svelte`
  - 新增 `liveTurnIncomplete` 状态，仅在失败/中止等未完成回合显示「上面已完成的学习动作已经真实保存；本轮回复没有完成…」；完成回合保留取消结果卡时不再误报该提示（修复了首跑全量测试中 `ExamPrepView.test.ts` 对失败轮提示的 1 项回归）。

### 2.2 新增端到端浏览器走查（`scripts/walk-p234.mjs`，隔离 Chromium + 模拟模型）

- **PEXAM 13/13**（原 9/10）：
  - `K3 冻结原话自然改稿` 通过：原话「这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。」生成第 2 版（新 ID、旧版逐字段不变、差异视图显示 +7/−16/6 未改与「旧版原文保持不变」）；同轮先给题后看解析、不写题库。
  - **E4 四栏改版**：原话「这一版还是太散了，换成按“定义—条件—反例—证明”四栏重新排一版。」生成第 3 版，真实题面含定义/条件/反例/证明四栏；旧两版逐字段不变且 articles/notes/tasks 无新增；差异视图显示 +11/−7/6 未改与旧版不变说明；截图 `PEXAM-10-e4-layout-diff.png`。
  - **E6 冻结原话**：多课程澄清后发送「只保存到数学分析，不要保存到高数。」仅新增数学分析 1 篇笔记、高数 0 新增、成功卡可打开、待澄清清空；截图 `PEXAM-09-explicit-course-note.png`。
- **P4PLAN 7/7**（新增）：真实高数课程中
  1. 发送「把明天复习极限证明写进高数。」→ 真实创建 1 条 due=明天、归属高数的任务并显示创建卡；
  2. 发送「把明天的复习任务改到周五。」→ 真实 `update_study_plan` 成功，同一任务 ID、due=2026-12-25（周五）、无新增任务；结果卡「学习任务 已调整 · 2026-12-25 复习极限证明 / 已调整，打开课程计划查看 / 查看计划」；点击后打开真实计划页且任务仍在；截图 `P4PLAN-26/27-*.png`；
  3. 发送「算了，把周五那个取消掉。」→ 真实 `cancel_study_plan` 成功，任务软删除（`deletedAt`）、`trashItems` 出现 `study_task` 记录、活动任务归零；结果卡「学习任务 已取消 · 复习极限证明 / 已移入可恢复回收站」且无打开按钮；计划页不再显示该任务；截图 `P4PLAN-28/29-*.png`。
- **P7TURN2 5/5**（新增）：跨轮验证
  - Turn 1「查一下数学分析的旧笔记，看看有没有关于极限的英文定义。」→ 真实 `search_notes` 命中跨课旧笔记 `Epsilon-Delta Cross Turn Note`，证据引用可点击，未转交 Coach；
  - Turn 2「把刚才查到的那段英文笔记交给英语 Coach 精读。」→ 真实 `handoff_english_coach(source:'note', noteId)` 成功（核心会话级授权账本生效），新建真实 Coach 会话/材料含 ε-δ 英文定义；结果卡可进入 Coach、显示返回入口、返回原课堂并恢复两轮对话；截图 `P7TURN2-22..25-*.png`。

## 3. F7 修复与诊断

### 3.1 伴学输入框上方提示语（已修复）

- `CompanionPanel.svelte`：`.ctx-line` 去掉 `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`，改为 `align-items: flex-start; white-space: normal; line-height: 1.45;`；文本放入 `.ctx-text`（`flex:1 1 auto; min-width:0; overflow-wrap:anywhere; text-wrap:pretty`），图标 `flex:none; margin-top:1px`；`title` 保持完整上下文 + 补查说明。
- `CompanionPanel.test.ts` 新增 1 项：完整文本与 title 断言。
- 实测（`_probe-hint.mjs` + P09）：1280×800 下伴学栏宽 320，`.ctx-line` clientW=scrollW=320、clientH=scrollH=33（两行「…回答会标出 / 处。」完整显示，right=parentRight=1095.5）；1152×720（125% 等效）P9 断言 `scrollW<=clientW+1`、`scrollH<=clientH+1`、`right<=parentRight`、`overflowWrap=anywhere`、`textWrap=pretty` 通过。证据：`P9-22-zoom-formula.png`、`hint-wrap-1280.png`、`hint-wrap-819x614@125.png`。

### 3.2 1024px@125% 悬浮 Logo 遮挡（诊断 + 登记最小补丁，未改 App.svelte）

- 复核截图 `UI-Q07-125pct-long-word.png` 与实测（隔离 Chromium 819×614 CSS 视口 @ DPR 1.25，`#/words`，合成 5 个已收藏词）：
  - `scrollY=0` 时 `.compact-top`（`position: sticky; top:0; height:62px`）正常占据文档流，`main` 从 y=62 开始，首张 `.word-card` 顶部 y≈580，**初始不遮挡**；
  - 当页面滚动到 `scrollY≈569`（验收截图所在滚动位置）时，`.compact-top` 的 `background` 为 `rgba(0,0,0,0)` 且悬浮在内容上方；`.logo-ball` 矩形 `x=18..62, y=12..56` 与首卡词头 `APP` 矩形 `x=39..83, y=29..56` 相交（`intersect=true`）。
- 结论：属**共用 `App.svelte` 的窄屏吸顶悬浮顶栏在滚动时透明叠加内容**，不是主内容缺少顶部安全边距；`App.svelte`、`WordCard.svelte`/`WordsView`（C 窗口）均不在本窗口可改范围。
- 已在 `docs/requests/personal-agent-234/UI-HANDOFF.md` §6 登记最小补丁：在 `@media (max-width: 900px)` 为 `.compact-top` 增加不拦截点击的渐变遮罩 `::before`（`position:absolute; inset:0 0 -12px; z-index:-1; pointer-events:none; background: linear-gradient(...paper-2 94%→78%→transparent)`）；替代方案为窄屏取消吸顶（`position: relative`）。请归属方（协调者/Antigravity）合入后复测。诊断截图：`narrow-logo-overlap-repro-819x614@125.png`、`narrow-logo-top-819x614@125.png`，探针 `_probe-narrow.mjs`。

### 3.3 离线词典状态统计口径（已完成）

- 新增 `src/components/offline-dict-files.ts`：定义完整代际清单 `DICTIONARY_CACHE_FILES`（基础 `meta.json` + 26 基础分片 + `ranked.txt` + `ext/meta.json` + 26 扩展分片，共 **55** 项）、`DICTIONARY_CACHE_TOTAL`、`countCachedDictionaryFiles(urls, baseHref)`（按 URL 路径前缀区分同名基础/扩展分片，忽略 `.version`/`.active`/`LICENSE`/查询串）和 `isCompleteDictionaryGeneration`。
- `src/components/offline.svelte.ts`：`offline.dictTotal` 改为 55；`refreshDictionaryStatus()` 读取 `dict/.active` 指向的代际缓存（与 `public/sw.js` 一致：失效指针回退 `lo-dict`，无旧缓存则 0），统计完整 55 项；保留 `DICT_SHARDS`/`DICTIONARY_CACHE_FILES`/`DICTIONARY_CACHE_TOTAL` 导出兼容。
- 新增 `src/components/offline.test.ts` **7 项**：总数/清单、56 项中的无关 key/同名基础与扩展分片区分、无缓存归零、旧缓存部分计数 27、完整代际 55、失效指针回退旧缓存、缺旧缓存回退 0。`DICT-HANDOFF.md` 明确 DeepSeek C 不修改 `offline.svelte.ts`，无并发冲突。SettingsView 的百分比/已全部下载判断自动使用新口径。
- 顺带修复 Antigravity 报告指出的 `offline.test.ts` 类型问题（mock options 类型改为 `{ cacheName?: string }`），全仓 `npm run check` 恢复 0/0。

## 4. 已知问题与限制

1. **取消任务结果卡不持久化**：核心 `execCancelStudyPlan` 返回 `persisted: false`，runner 不把 `action:'cancelled'` 的 `study_task` 结果写入 `ChatMessage.studyResults`。界面已在当前完成回合通过 `leftoverTurnEvents` 保留并显示「已取消 · 任务名 / 已移入可恢复回收站」结果卡，任务本身真实软删除并进入回收站；但**重载历史对话后取消卡不恢复**。已在 `A-CORE-REQUEST.md` §5 记录可选核心补丁（将取消回执纳入消息展示结果），不改动任务写入与幂等语义。
2. **1024px@125% 悬浮 Logo 遮挡**：本窗口只完成诊断与最小补丁登记（`UI-HANDOFF.md` §6），未修改共用 `App.svelte`；源码合入与复测需归属方处理，故当前工作树该视觉问题仍原样存在。
3. **真实环境未测**：真实 Tauri/WebView2 桌面壳由 Codex 窗口与独立验收覆盖；本窗口全部走查为隔离 Chromium + 模拟模型 + 合成数据，P04–P06 使用测试专用模拟 Tauri 桥，不代表真实模型质量或真实桌面壳结论。
4. **受控浏览降级/安全边界保持原实现**：PBROWSER 23/23 复跑通过（查询串拦截、纯文本、零自动写入、停止后授权失效等）。

## 5. 验证结果（最终代码，真实输出）

所有命令在核心返工落盘（`CORE-HANDOFF.md` 17:17:54 更新、核心源码 17:16 后无改动）且本窗口最终源码（17:20 后无改动）上执行。

### 5.1 三条命令（证据 `personal-agent-234-DeepSeek-A-rework/`）

- `npm run check` → **`svelte-check found 0 errors and 0 warnings`**，退出码 0（`final-check.log`）。
- `npm test` → **`Test Files 177 passed (177)`、`Tests 1393 passed (1393)`**，Duration 57.24s，退出码 0（`final-test.log`）。首跑曾因完成回合保留取消卡与失败轮提示条件冲突导致 `ExamPrepView.test.ts` 1 项失败；已用 `liveTurnIncomplete` 区分后全量通过。
- `npm run build -- --outDir "%TEMP%\lo-agent-deepseek-a234-rw\dist-build"` → **`629 modules transformed`，`built in 23.57s`**，退出码 0（`final-build.log`）；输出位于系统临时目录，仓库根目录未留 `dist-*`；保留既有 chunk 体积/`pronunciada-module.wasm` 运行时 URL 等告警。

### 5.2 浏览器走查（隔离 Vite 5530 / 模拟模型 5531 / 无头 Chromium 5532）

- **P01–P09（`walk-p234.mjs`）**：**74/74**（`results-p234.json`、`final-walk-p234.log`）
  - P123 **9/9**；PEXAM **13/13**；PBROWSER **23/23**；P7 **11/11**；P7TURN2 **5/5**；P4PLAN **7/7**；P9 **6/6**。
- **D1（`walk-d1.mjs`，含已选词书双路径）**：**18/18**（`results-d1.json`、`final-walk-d1.log`）
  - D1 无已选词书：11/11（3 到期词/6 闪卡、今天页分流、书架入口、完成后刷新、已选词书后入口）。
  - D1BOOK 已选词书 + 3 到期词 + 6 闪卡同时存在：7/7（夹具 `active=['cet4-frequency']`、dueWords=3/dueCards=6；今天页分别显示「待复习 3 个英语生词」「待复习 6 张知识闪卡」；到期词直达 `/review?tab=words` 且不混闪卡；闪卡独立 `/review?tab=cards`；书架「开始复习（3）」直达词复习并显示「剩余 3 词」）。截图 `D1BOOK-29..32-*.png`。
- **旧回归 W1–W9、WA1–WA3、WR5（副本仅改端口/日志/profile 路径，断言未改）**：**328/328**，11 个脚本全部 exit=0（`final-walks-old.log`、`results-walk*.json`）
  - W1 28/28、W2 37/37、W3 7/7、W4 11/11、W5 40/40、W6 39/39、W7 38/38、W8 3/3、W9 44/44、WA1 40/40 + WA2 11/11 + WA3 12/12（63/63）、WR5 18/18。

### 5.3 组件/单元测试（本窗口新增/扩展）

- 新增 `offline.test.ts` 7 项；`CompanionPanel.test.ts` +1；`toolEvents.test.ts` +1；`StudyResultCards.test.ts` +1。最终全量 177 文件 1393 项通过。

## 6. 本轮改动文件（仅本窗口归属）

- 修改：`src/components/CompanionPanel.svelte`（提示语换行、实时完成状态提示、取消卡兼容）、`CompanionPanel.test.ts`、`src/components/agent/toolEvents.ts`（actionTool/action/取消结果保留）、`toolEvents.test.ts`、`src/components/agent/StudyResultCards.svelte`（已调整/已取消任务卡）、`StudyResultCards.test.ts`、`src/components/offline.svelte.ts`（55 项统计）。
- 新建：`src/components/offline-dict-files.ts`、`src/components/offline.test.ts`；文档 `docs/reports/personal-agent-234-DeepSeek-A-rework.md`、`docs/reports/personal-agent-234-DeepSeek-A-rework/`（日志/结果副本/新截图/README）。
- 更新：`docs/requests/personal-agent-234/UI-HANDOFF.md`（§4 状态、§6 返工记录与窄屏补丁）、`docs/requests/personal-agent-234/A-CORE-REQUEST.md`（§5 返工验证与取消卡持久化建议）。
- 证据/脚本：`docs/reports/personal-agent-234-DeepSeek-A/scripts/walk-p234.mjs`（E4/E6/P4PLAN/P7TURN2/P9 提示语）、`walk-d1.mjs`（D1BOOK 双路径）、`fake-ai.mjs`（E4 四栏、跨轮 handoff 记忆、改期/取消分支与日志字段）、`_probe-narrow.mjs`/`_probe-hint.mjs`；结果 JSON/日志/截图更新于 `docs/reports/personal-agent-234-DeepSeek-A/`。
- 未改动：`src/lib/**`、`src/lib/agent/**`、`src/lib/english-coach/**`、`src/App.svelte`、`src/components/study-browser/StudyBrowserPanel.svelte`（沿用首轮实现）、`src-tauri/**`、`public/dict/**`、`scripts/**`、词典产物、验收脚本/报告；未安装依赖；未执行任何 Git 写命令；未读取真实密钥或个人学习库。

## 7. 进程与端口清理

走查与证据收集完成后停止本窗口启动的隔离 Vite（5530）、模拟模型（5531）、无头 Chromium（5532），核对端口无 LISTENING 与残留进程；系统临时构建目录可清理，仓库根目录未留下 `dist-*` 构建产物；未触碰其他窗口进程/端口。
