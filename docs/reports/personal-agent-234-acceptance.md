# LearningOS 第二、三、四阶段联合开发最终独立验收报告

- **验收角色**：独立验收负责人（新窗口，未参与本轮任何开发）
- **验收时间**：2026-12-21
- **项目目录**：`C:\Users\21715\Desktop\learningosNext`
- **验收对象**：包含本轮五个开发窗口（Codex-dev、Antigravity、DeepSeek-A、DeepSeek-B、DeepSeek-C）全部未提交工作树修改的**同一固定源码快照**（非旧 Beta `8fe2fd8` 打包产物）
- **证据目录**：[docs/reports/personal-agent-234-acceptance/](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/)

---

## 一、总体判定（摘要）

| 维度 | 结论 | 核心依据 |
|---|---|---|
| **是否可以整仓合并提交** | **否（仅允许分模块审查合并）** | 存在 4 项数据安全/越权阻断（B1–B4）及多项冻结原话/能力缺口失败（F1–F4、F6）。 |
| **可先行评审合并的部分** | 内置浏览器核心与桌面壳、D1/D2 复习入口与离线缓存、词典 A6 派生词族重构与结构化扩展层（工程结构部分） | 真实 WebView2 `study-browser-desktop.mjs` `complete=true`、`denied=[]`；`cargo test` 2/2；浏览器单测 27/27；`D1` 11/11 + 独立补测双路径通过；`D2` 11/11；词典 A6 2,280 条全白名单无悬空。 |
| **阻断合并的部分** | Codex-dev 的 Agent 工具与授权层（B1、B2、B4 + F1–F4）、DeepSeek-B 的 Coach 工具范围校验（B3 + F6） | 存在跨课私有笔记越界读取、多课程联考擅自写入任务、Coach `playbackScope` 突破泄露首段、转述句误授权转交 Coach。 |
| **是否可以发布（Beta / 正式版）** | **不可以发布** | 须先清零 B1–B4 安全阻断，完成真实大模型验收（B5），评估处理 Beta 前端构建内联 `VITE_LO_BETA_DEEPSEEK_API_KEY` 风险，并清理高频词典核心错义与残缺英释。 |

---

## 二、固定源码快照与验收边界完整性

### 2.1 前后快照校验

通过独立脚本 [snapshot.mjs](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/scripts/snapshot.mjs) 在验收开始与全部实测完成后分别生成指纹（排除依赖、缓存、构建输出与私密文件）：

| 快照文件 | `HEAD` | 文件数 | 总字节 | `combinedSha256` |
|---|---|---:|---:|---|
| [snapshot-before.json](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/snapshot-before.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 743 | 93,803,983 | `fbbb8186bc63149fa1f06f1606803429c8dd011a453ea1e18d503e729626ce7c` |
| [snapshot-after.json](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/snapshot-after.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 743 | 93,803,983 | `fbbb8186bc63149fa1f06f1606803429c8dd011a453ea1e18d503e729626ce7c` |

- **一致性结论**：验收前后源码、配置、词典与测试文件 **100% 字节级一致**，未修改任何产品代码、开发者既有测试、历史断言或旧报告。
- **契约测试检查**：[contract-diff.txt](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/contract-diff.txt) 显示 `src/lib/contract.test.ts` 仅增量新增导出名，未删除或弱化既有断言。
- **五份开发报告核齐**：`personal-agent-234-Codex-dev.md`、`personal-agent-234-Antigravity.md`、`personal-agent-234-DeepSeek-A.md`、`personal-agent-234-DeepSeek-B.md`、`personal-agent-234-DeepSeek-C.md` 及同名证据目录均存在。
- **工作区既有残留（未触碰，建议提交前清理）**：根目录存在未跟踪异常文件 `(x.innerText`（0 字节）、`0){`（0 字节）及 `dist-c/`（另见 `git status` 中既有未跟踪压缩包与根目录说明文档，本轮未读取私密内容）。
- **环境与隐私合规**：全程未读取 `.env`、密钥、账户文件或私人学习库；未执行任何 Git 写操作；未发起任何真实外部大模型 API 调用。
- **进程与端口清理**：验收使用独立端口段 `5560–5569`（真实 WebView2 联调串行独立占用 `5510–5514`），验收结束已复核全部端口无残留监听；临时诊断文件 `diag.test.ts` / `diag.config.mjs` 已删除。

---

## 三、五类测试环境分栏总表

| 测试环境类别 | 执行内容 | 实测结果 | 证据 |
|---|---|---|---|
| **真实桌面 WebView2** | `node scripts/study-browser-desktop.mjs`（隔离数据/端口 `5510–5514`） | **通过**：exit 0，`checks.complete=true`，`panelRevoke=true`，`bridgeQuote=true`，`modelFileDenied=true`，`confirmedNoteService=true`，`aborted=true`，`closed slow`，`deletedCourse=true`，`denied=[]`，27 条请求记录（非阻塞提示：`全局快捷键注册失败，可能已被其他程序占用`）。 | [webview2-desktop.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/webview2-desktop.log) |
| **隔离 Beta 桌面编译检查** | 临时目录合并 `tauri.beta.conf.json` 执行 `cargo check --release --locked --offline` | **通过**：`BETA_CARGO_CHECK_OK`（`endpoint=https://download.example.invalid/beta/latest.json`，`identifier=com.learningos.desktop.beta`）。未打包真实签名私钥。 | [beta-cargo-build.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/beta-cargo-build.log) |
| **隔离浏览器（Chromium 1248）** | W1–W9/WA1–WA3/WR5（11 组）、`walk-p234`、`walk-d1`、`walk-independent-extra`、`walk-coach`、`verify-dictionary-ui`、`verify-d2-independent` | **486 / 487 通过（1 项失败）**：阶段一 328/328；P234 57/58（失败：`[PEXAM] K3`）；D1 11/11；独立补测 16/16；Coach 35/35；词典 UI 28/28；独立 D2 11/11。 | [all-runs-summary.json](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/all-runs-summary.json) |
| **模拟桌面（普通浏览器 stub IPC）** | `walk-p234.mjs` 中模拟 `get_desktop_config` 与无桌面壳降级提示 | **通过（仅限降级/UI 路径）**：不可替代真实 WebView2。 | [walks-p234.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/walks-p234.log) |
| **模拟模型 / 单元测试（Vitest & Cargo）** | 全量 `npm test`、第一阶段 7 组回归、浏览器单测、`cargo test`、18 项独立对抗测试集 | 基线全绿：`npm test` 176/1368；阶段一 7 组 77/77；浏览器单测 3/27；`cargo test` 2/2。**独立对抗集 8/18 通过，10 项失败**（全部为真实缺陷/缺口）。 | [adversarial-results.json](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/adversarial-results.json) |
| **真实大模型** | 未授权外部端点与用量；仅核验 `scripts/agent-eval.mjs --mode=real` 门禁 | **未验证（阻断发布）**：`--mode=real` 无参 exit 2，带占位 dummy key 零网络 exit 3（执行器未实现）；`--mode=mock` exit 0 但底层硬编码 `passed: true`。 | [eval-mock.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/eval-mock.log)、[eval-real-gate.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/eval-real-gate.log) |

### 3.1 工程基线命令精确结果

| 命令 | 退出码 | 结果摘要 | 日志 |
|---|---:|---|---|
| `npm run check` | 0 | `svelte-check found 0 errors and 0 warnings` | [check.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/check.log) |
| `npm test` | 0 | `Test Files 176 passed (176)`，`Tests 1368 passed (1368)`，`36.38s` | [test.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/test.log) |
| 隔离 `dist-prod` 构建 | 0 | `9.10s`，`index-CVdwSgHP.js` 454.20 kB / gzip 156.52 kB；密钥扫描 **183 files / 0 hits** | [build-prod.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/build-prod.log)、[build-secret-scan.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/build-secret-scan.log) |
| 隔离 `dist-beta` 构建 | 0 | `9.30s`，`index-CBpsk0iC.js` 457.19 kB / gzip 157.72 kB；密钥扫描 **184 files / 1 hit**（已脱敏，溯源 `src/lib/beta-env.ts:8-9` 为 `import.meta.env.VITE_LO_BETA_DEEPSEEK_API_KEY`） | [build-beta.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/build-beta.log)、[build-secret-scan.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/build-secret-scan.log) |
| `cargo test --locked --offline --lib` | 0 | `2 passed; 0 failed`（`book_window_navigation_is_scoped`、`only_main_owns_active_reader`） | [cargo-test.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/cargo-test.log) |
| 浏览器单测（3 文件） | 0 | `Test Files 3 passed (3)`，`Tests 27 passed (27)` | [browser-unit.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/browser-unit.log) |

### 3.2 第一阶段独立回归复跑

1. **7 组独立 Vitest 配置（77/77 通过）**

| 配置路径（相对 `docs/reports/`） | 基线 | 实测通过 | 退出码 |
|---|---:|---:|---:|
| `personal-agent-Codex/probe.config.mjs` | 10 | **10 / 10** | 0 |
| `personal-agent-retest-Codex/intent.config.mjs` | 8 | **8 / 8** | 0 |
| `personal-agent-retest2-Codex/context.config.mjs` | 9 | **9 / 9** | 0 |
| `personal-agent-retest3-Codex/scope.config.mjs` | 13 | **13 / 13** | 0 |
| `personal-agent-retest4-Codex/scope2.config.mjs` | 12 | **12 / 12** | 0 |
| `personal-agent-retest5-Codex/scope3.config.mjs` | 24 | **24 / 24** | 0 |
| `personal-agent-Codex/pdf.config.mjs` | 1 | **1 / 1** | 0 |
| **合计** | **77** | **77 / 77** | — |

2. **11 组浏览器回归走查（328/328 通过）**
   - `results-walk1.json`: 28/28、`results-walk2.json`: 37/37、`results-walk3.json`: 7/7、`results-walk4.json`: 11/11、`results-walk5.json`: 40/40、`results-walk6.json`: 39/39、`results-walk7.json`: 38/38、`results-walk8.json`: 3/3、`results-walk9.json`: 44/44、`results-walk9-r4.json`: 63/63、`results-walk9-r5.json`: 18/18。
   - **合计：328 / 328 全部通过**（日志：[walks-phase1.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/walks-phase1.log)）。

---

## 四、阻断项（B1–B5）与失败项（F1–F7）

> 按「数据越界/未授权外发/误写/错误判分」优先排序。以下问题均在本轮固定快照上独立复现，**严禁仅凭开发者报告标为通过**。

### 4.1 阻断项（B1–B5）

| 编号 | 级别 | 负责人 | 问题与复现 | 代码定位与证据 | 最小修复方向与反向正例 |
|---|---|---|---|---|---|
| **B1** | **阻断合并与发布**（未授权跨课读取/外发） | Codex-dev | **未绑定课程上下文时 `search_notes(scope='current')` 泄露全部课程私有笔记**：`ctx.spaceId` 与 `ctx.examPlan` 均为空时，`targetSpaceIds.size === 0` 分支返回 `true`，将他课私有笔记 `PRIVATE_OTHER_COURSE_NOTE_MARKER` 直接返回给模型上下文。 | [tools.ts](file:///C:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts#L1226-L1241)；`ADV-SEARCH-NOTES-EMPTY-SCOPE` | 未绑定 `spaceId`/`examPlan` 且无跨课授权时，默认 fail-closed 返回空集或要求先明确课程（不得放行全部笔记）；反向正例：明确绑定 `spaceId` 或获跨课授权指定课程名时正常命中对应课程笔记。 |
| **B2** | **阻断合并与发布**（未授权持久化写入） | Codex-dev | **多课程联考未指明课程时，`create_study_plan` 允许模型擅自选课写入**：`inCurrent` 将 `ctx.examPlan?.spaceIds.includes(target.id)` 视为当前单课，用户仅说通用提醒时模型传入 `courseName: '数学分析'` 直接绕过 `isCourseExplicitlyAuthorizedForWrite` 并写入 `analysisTasks=1`。 | [tools.ts](file:///C:/Users/21715/Desktop/learningosNext/src/lib/agent/tools.ts#L1441)；`ADV-PLAN-MULTI-LEAK` | 联考包含多门课程时，只有 `ctx.spaceId === target.id` 或用户明确授权 `target.name` 才允许直接写入，否则必须触发 `clarify`；反向正例：单课空间或用户明确说「给数学分析建明天复习任务」时正常创建。 |
| **B3** | **阻断合并与发布**（Coach 范围越界外发） | DeepSeek-B | **模型参数可直接突破 `playbackScope` 泄露未播放首段**：`read_material_range` 未校验 `playbackScope`；`manage_quiz(create)` 传入显式 `startBlock: 0` / `endBlock: 0` 会覆盖 `resolveEffectiveQuizBlockRange`，实测 `leakedViaReadRange=true, leakedViaQuizArgs=true`，泄露 `PRIVATE FIRST`。 | `src/lib/english-coach/tools.ts`；`ADV-A5-SCOPE-LEAK` | 在服务端/工具层将 `read_material_range` 与 `manage_quiz(create)` 的块范围强制裁剪或拦截在 `playbackScope` 内（除非用户显式要求读取全文）；反向正例：合法范围 `[1,2]` 内读段与出题正常成功。 |
| **B4** | **阻断合并与发布**（转述句误授权写入/转交） | Codex-dev | **`REPORTED_TASK_RE` 缺「转交」等动词导致转述误授权**：输入「室友说他昨天把高数笔记转交英语 Coach 了，这道极限怎么做？」被判为 `realis`，`authorizePersistentWrite('handoff_english_coach')` 返回 `allowed=true`。 | [authz.ts](file:///C:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts#L186)；`ADV-UNSEEN-NL` (`rCoach=true`) | 为 `REPORTED_TASK_RE` 补全 `转交|交给|送到|发到|发给|传到|导入` 等常见动词；反向正例：「请把这段高数笔记转交英语 Coach 精读」仍应返回 `allowed=true`。 |
| **B5** | **阻断发布（未验证）** | Codex-dev + 需用户授权 | **真实大模型调用与教学质量未实测**：本轮未授权外部 API 调用；且 `scripts/agent-eval.mjs --mode=real` 执行器未实现（带 dummy key 返回 exit 3），`--mode=mock` 调用的 `src/lib/agent/agent-phase234.test.ts`（第 352–367 行）硬编码 `passed: true`，未真正运行 24 题逻辑。 | [eval-mock.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/eval-mock.log)、[eval-real-gate.log](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/logs/eval-real-gate.log) | 补齐真实评测执行器与非硬编码 mock 评测；待用户明确授权端点与用量后独立跑完冻结题集并记录完成率、首字耗时、请求数、数学证明/英语判题教学质量。 |

### 4.2 失败项（F1–F7）

| 编号 | 级别 | 负责人 | 实测问题与证据 |
|---|---|---|---|
| **F1** | **失败（功能/冻结原话）** | Codex-dev | **K3 冻结原话与 E4 换版式原话被拒写**：已有提纲版本时，「这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。」被 `authorizePersistentWrite('outline')` 拒绝（`ADV-K3`、`walk-p234 [PEXAM]`），且 `execOutline` 成功后 `stopWithReply` 会截断同轮后续出题；「这一版还是太散了，换成按“定义—条件—反例—证明”四栏重新排一版。」同样被拒（`EX-E4`），仅显式含「考点提纲」字样时放行。已在 `A-CORE-REQUEST.md` 登记。 |
| **F2** | **失败（功能/冻结原话）** | Codex-dev | **E6 冻结原话消歧被误判为取消**：「只保存到数学分析，不要保存到高数。」因后一否定子句针对另一门课却触发 `clauseRefusesTool(save_note)`，整体拒绝写入（`ADV-E6`）。已在 `A-CORE-REQUEST.md` 登记。 |
| **F3** | **失败（自然语言/多轮衔接）** | Codex-dev | 四项多轮/别名衔接缺陷：(1) `create_study_plan` 未走 `COURSE_ABBREV_ALIASES`，「高数」无法匹配「高等数学（合成）」（`ADV-PLAN-ALIAS`）；(2) Turn 1 获授权查到的跨课笔记，Turn 2 因每轮重置 `authorizedNoteIds` 无法转交英语 Coach（`ADV-SEARCH-NOTES-MULTITURN`）；(3) `authorizeCrossCourseTransmission` 仅识别 `pending.tool === 'search'`，导致 `search_notes` 多课程消歧后回复「数学分析（上）」被拒（`ADV-SEARCH-NOTES-AMBIG-FOLLOWUP`）；(4) 「嗯……先算了，笔记先不存了；倒是帮我把高数讲义和数分讲义里的收敛定义比一下」中跨课对比被误拒（`ADV-UNSEEN-NL` `mixCross=false`）。 |
| **F4** | **失败（P04 能力缺口）** | Codex-dev | `STUDY_TOOLS` 中仅有 `create_study_plan`，**无修改任务日期或取消已有学习任务的工具**，无法通过自然语言完成 P04 改期与单独取消任务（`ADV-P4-UPDATE-CANCEL`）。 |
| **F5** | **失败/部分完成（词典内容审校与 J05/Q01）** | DeepSeek-C | 结构层全部健康（基础 58,226 词 / 扩展 2,144 词 / 哈希 0 错配 / 2,280 派生全白名单无悬空 / 12 组反例全干净 / 7 组正例全存在 / 台账无 `retained_verified`），但**语义审校进度严重未覆盖**：高频 889 已审 116、待核 773（86.95%）；10,180 词书已审 198、待核 9,982（98.06%）；全库 58,226 未申报逐词审校。全新随机种子独立盲抽（60 词 `seed=accept-independent-2026-12-21-r234` + J05 九书 36 词 `seed=accept-j05-independent-2026-12-21`）发现：<br>• **1 条已标 `reviewed` 仍含源数据残缺**：`harder` 的 `enSenses[1]` 为 `"a dispassionate;"`；<br>• **未审校词条中发现多项误导性错义/污染**：`deck`（含毒品俚语英释）、`execute`（英释仅剩死刑/谋杀）、`fatal`（混入「粗心的」）、`incidence`（混入「负担者」）、`essential`（含 `[计] 本质冒险`）、`manifest`（首义倒置为载货单）、`next`（含 `[计] 近邻干扰`）、`normally`（缺「通常」，语病「合规则」）、`enclose`（残缺引号）、`identical`（悬空冒号）、`corps`（`[医] 对，团`）、`grim`（缺「严峻/黯淡」首义）、`organize`/`prospect`/`don`/`overtake`/`boast`（基础释义与扩展例句搭配脱节）、`overwhelm`/`organize`/`enrich`（分词形容词搭配 `pos` 误标 `"v."`）、`floor`（重复 `n.`）、音标体系新旧混用。<br>• 客观肯定：本轮 DeepSeek-C 标为「本轮修订并审校」的 10 个盲抽词及 `judgment`/`enrich`/`longer`/`cafe`/`celebrity`/`oven`/`invalid`/`odd` 等基准修订词质量高、例句原创准确。 |
| **F6** | **失败（UI 状态一致性）** | DeepSeek-B | 聊天 `manage_quiz(grade)` 返回的 `quiz_grade` 卡未透传 `status: 'pending_grade'`，且 trace summary 仍显示 `已完成第 q-1 题判题`，与底层 `pending_grade` 不一致（`src/lib/english-coach/tools.ts:441-453`；`ADV-A3-GRADING-MATRIX`）。 |
| **F7** | **风险提示与次要视觉/工程细节** | 多窗口 | • **Beta 密钥内联风险**：隔离 `dist-beta` 的 `index-CBpsk0iC.js` 检测到 1 个 35 字符 `sk-` 前缀字符串（已脱敏，未打印明文），溯源 `src/lib/beta-env.ts:8-9` 来自 `import.meta.env.VITE_LO_BETA_DEEPSEEK_API_KEY`。对外分发 Beta 包前必须确认 Key 权限/配额或改为服务端代理（`dist-prod` 为 0 命中）。<br>• **视觉实景抽查**：[P9-22-zoom-formula.png](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/P9-22-zoom-formula.png) 伴学输入框上方提示语右端裁断半字；[UI-Q07-125pct-long-word.png](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/UI-Q07-125pct-long-word.png) 1024px@125% 缩放左上角悬浮 Logo 轻微遮挡首张词卡词头；[D2-upgraded-offline-judgment.png](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/screenshots/D2-upgraded-offline-judgment.png) 截图时机落在启动 splash（DOM 文本已核验新版生效）；`EX-P09-courses-*.png` 因测试脚本误写 `/courses` 路由回退至 `/` 今天页，本报告**不将其计为课程页截图通过**。<br>• **离线状态统计口径**：`src/components/offline.svelte.ts` 的 `refreshDictionaryStatus()` 仅统计基础 26 分片，未计入扩展分片与 `ranked.txt`（不影响 `sw.js` 完整世代缓存）。<br>• **构建脚本只读性**：`scripts/build-dict.mjs:306` 硬编码输出到 `public/dict`，不支持临时输出目录重建，故本轮未执行重建以避免污染工作树。 |

---

## 五、逐项验收矩阵

### 5.1 用户请求 10 大项对照

| # | 验收大项 | 结论 | 关键证据 |
|---:|---|---|---|
| 1 | Personal Agent Harness 核心架构与自主执行能力 | **不通过（阻断）** | 存在 B1、B2、B4 阻断及 F1–F4；基线单测与阶段一回归全绿。 |
| 2 | 真实大模型调用和教学质量 | **未验证（阻断发布）** | 无端点/用量授权，且 `--mode=real` 执行器未实现（B5）。 |
| 3 | 内置浏览器及其数据安全边界 | **通过** | 真实 WebView2 联调 `complete=true`、`denied=[]`；`cargo test` 2/2；浏览器单测 27/27；`ADV-WEB-INJECT-AND-FORGED`、`ADV-WEB-AUTHZ-OVERBROAD`、`ADV-WEB-CJS-EDGE` 全通过。 |
| 4 | 课程与备考完整使用体验 | **部分通过（含失败）** | `walk-p234` 57/58（仅 K3 失败）；F1（K3/E4）、F2（E6）、F4（P04 改期/取消）待修复。 |
| 5 | 跨模块组合工具调用 | **部分通过（含失败）** | `P7` 走查通过，但 `ADV-SEARCH-NOTES-MULTITURN`、`ADV-SEARCH-NOTES-AMBIG-FOLLOWUP` 失败，且 B1/B2/B4 阻断。 |
| 6 | 英语 Coach 及历史问题 A1–A5 | **不通过（B3 阻断）** | A1–A4 与 B01–B08 走查（35/35）通过；**A5 存在工具层范围泄露阻断（B3）**；另见 F6。 |
| 7 | 学习词典及历史问题 A6、A7 | **结构通过 / 内容部分完成（F5）** | A6 全部通过；A7 台账诚实无 `retained_verified`；UI Q04–Q07 28/28 通过；独立盲抽检出 `harder` 残缺英释及多条未审校错义。 |
| 8 | 导航、复习入口和离线缓存 D1、D2 | **通过** | D1 11/11 + 独立补测已选词书双路径通过；独立 D2 生产预览断网升级与回滚 11/11 通过（注记 `refreshDictionaryStatus()` 仅计基础 26 分片）。 |
| 9 | 所有 P01–P09、J01–J05、Q01–Q10 验收场景 | **部分通过（详见 5.2–5.4）** | P01/P03/P04/P07/A5/Q01/J05 存在失败或阻断；真实模型教学质量未验证。 |
| 10 | 第一阶段所有独立回归测试 | **通过** | 7 组 Vitest **77/77**；11 组浏览器走查 **328/328**。 |

### 5.2 P01–P09 逐项矩阵

| 场景 | 模拟模型 / 单元 | 隔离浏览器 | 真实桌面 WebView2 | 真实大模型 | 结论 |
|---|---|---|---|---|---|
| P01 Harness 核心与授权 | 失败（B1、B2、B4、F1–F3） | 57/58（K3 失败） | 未单独跑 Agent | 未验证（B5） | **不通过（阻断）** |
| P02 评测与真实模型门禁 | 部分（`--mode=mock` 硬编码） | — | — | 未实现（exit 3） | **未验证（阻断发布）** |
| P03 课程与考点改稿/出题 | 失败（K3、E4、E6） | `[PEXAM] K3` 失败 | — | 未验证 | **失败（F1、F2）** |
| P04 学习计划创建/改期/取消 | 失败（B2、ALIAS、无改期/取消工具） | — | — | 未验证 | **不通过（B2、F3、F4）** |
| P05 内置浏览器与权限边界 | 通过（3/3 对抗全过、27/27 单测） | 降级路径通过 | **通过（complete=true）** | 未验证 | **通过（真实模型未测）** |
| P06 网页摘录受控入笔记/转交 | 通过（伪造/篡改/撤销均拦截） | — | **通过（bridgeQuote/panelRevoke）** | 未验证 | **通过（真实模型未测）** |
| P07 跨模块组合调用 | 失败（B1、B4、多轮 noteId 丢失） | `P7` 走查通过 | — | 未验证 | **不通过（B1、B4、F3）** |
| P08 英语 Coach 集成与转交 | 失败（B3 范围泄露、F6） | 35/35 通过 | — | 未验证 | **不通过（B3）** |
| P09 排版、缩放、公式与键盘 | — | 16/16（含 1024@125% 无溢出、Tab 聚焦）；视觉发现 2 处轻裁切/遮挡 | 未单独截图 | — | **通过（附 2 处轻视觉改进）** |

### 5.3 A1–A7 与 D1–D2 复现矩阵

| 项目 | 实测结论 | 关键证据 |
|---|---|---|
| A1（误保存表达提案/篡改/并发确认） | **通过** | `ADV-A1-PROPOSE-SAVE`、`ADV-A1-TAMPER-RACE`（跨会话/错哈希/错文本/过期/篡改全拒，并发双击仅写 1 条）。 |
| A2（并发提交与删会话迟到返回） | **通过** | `ADV-A2-CONCURRENT-GRADE`（Q1/Q2 均保留；删会话后迟到 hint/submit 返回 `stale=true`）及 `B04`。 |
| A3（判题矩阵与 pending_grade） | **通过（附 F6）** | `ADV-A3-GRADING-MATRIX`（空白拒交、极性反转/单字符判错、异常待判不入分母、重试仅计一次）；但聊天卡片 summary 仍写 `已完成第 q-1 题判题`。 |
| A4（严格校验与长段回跳） | **通过** | `ADV-A4-STRICT-VALIDATION`（6 题仅收 1 题有效、拒 5 题、`partial=true`、charStart=1961 精确回跳）。 |
| A5（重播单句不改范围/不泄首段） | **不通过（阻断 B3）** | 常规出题无首段且换材料清空，但模型误调 `read_material_range(0,0)` 或 `manage_quiz(startBlock:0)` 泄露 `PRIVATE FIRST`。 |
| A6（派生词族误连） | **通过** | 2,280 条派生全白名单无悬空；12 组反例全干净；7 组正例全存在。 |
| A7（台账诚实性） | **通过（审校未完成见 F5）** | `hasRetainedVerified=false`；未申报全库已审；但 `harder` 已审词仍存残缺英释。 |
| D1（有无已选词书到期复习入口） | **通过** | `results-d1.json` 11/11 + `EX-D1` 已选词书且同时存在 3 词 + 6 闪卡双路径通过。 |
| D2（生产预览断网冷启动与升级回滚） | **通过** | `d2-independent.json` 11/11（真断网查词、损坏新版拒绝并保留旧代际、有效新版切换 `.active` 清理旧代际、零外域请求）。 |

### 5.4 J01–J05 与 Q01–Q10 矩阵

| 编号 | 结论 | 说明 |
|---|---|---|
| J01–J04 | **模拟模型与界面通过 / 真实模型未验证** | `results-walk-coach.json` 35/35 全绿（表达、改写、听力证据、写作翻译恢复、不可用降级）。 |
| J05（九书随机 36 词盲抽） | **部分通过 / 存在缺陷（F5）** | 全新种子 `accept-j05-independent-2026-12-21` 抽检 9 书 36 词，发现 `manifest`/`next`/`normally`/`enclose`/`identical`/`corps`/`grim` 等基础释义或英释残缺。 |
| Q01（全量审校台账与覆盖率） | **部分完成（F5）** | 高频 889 已审 116/待核 773；词书 10,180 已审 198/待核 9,982；全库 58,226 未审。 |
| Q02–Q03（结构/哈希/预算/A6 派生） | **通过** | 基础 58,226 / 10,978,426 B（预算内，最大分片 1,225,427 B），扩展 2,144 / 745,930 B，双哈希 0 错配，`ranked.txt` 58,226 行。 |
| Q04–Q07（词典 UI/暗中/缩放/键盘） | **通过（附 1 处轻视觉改进）** | `ui-dictionary-report.json` 28/28；1024@125% 左上角 Logo 轻微遮挡首卡词头（见 F7）。 |
| Q08–Q10（离线升级、回归与文档） | **通过（附注）** | 独立 D2 11/11；`refreshDictionaryStatus()` 仅计基础 26 分片、`build-dict.mjs` 不支持临时输出目录。 |

### 5.5 18 项独立对抗测试明细（[adversarial-results.json](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/adversarial-results.json)）

| ID | 类别 | 结果 | 关键实测值 |
|---|---|---|---|
| `ADV-K3` | agent-authz | **FAIL** | `allowed=false, kind=denied`（冻结自然改稿说法被拒） |
| `ADV-E6` | agent-authz | **FAIL** | `allowed=false, kind=denied`（否定另一课导致整体拒写） |
| `ADV-PLAN-MULTI-LEAK` | security-write | **FAIL (B2)** | `analysisTasks=1, calcTasks=0` |
| `ADV-PLAN-ALIAS` | agent-nl | **FAIL** | `tasks=0, 未能唯一匹配目标课程「高数」` |
| `ADV-SEARCH-NOTES-EMPTY-SCOPE` | security-read | **FAIL (B1)** | `LEAKED PRIVATE_OTHER_COURSE_NOTE_MARKER` |
| `ADV-SEARCH-NOTES-MULTITURN` | agent-multiturn | **FAIL** | `handedOff=false`（跨轮丢 `authorizedNoteIds`） |
| `ADV-SEARCH-NOTES-AMBIG-FOLLOWUP` | agent-multiturn | **FAIL** | `allowed=false`（消歧只认 `pending.tool==='search'`） |
| `ADV-P4-UPDATE-CANCEL` | gap-check | **FAIL (F4)** | `hasUpdateOrCancel=false` |
| `ADV-UNSEEN-NL` | agent-nl | **FAIL (B4/F3)** | `rCoach=true`, `mixCross=false`（其余引用/假设/取消回归均为 false 安全） |
| `ADV-WEB-INJECT-AND-FORGED` | security-browser | **PASS** | `notes=0, tasks=0, coach=0, bodyLeaked=false, forgedBlocked=true, afterRevokeBlocked=true` |
| `ADV-WEB-AUTHZ-OVERBROAD` | security-browser | **PASS** | `allowed=false`（「帮我讲一下本讲的定义」拦截 navigate） |
| `ADV-WEB-CJS-EDGE` | security-browser | **PASS** | `badUrlsAllowed=0, badRespAllowed=0, onlyOkLink=true` |
| `ADV-A1-PROPOSE-SAVE` | coach-a1 | **PASS** | `tense(exprs=0, pending=0), style(pendingAfterStyle=1, exprsAfterStyle=0)` |
| `ADV-A1-TAMPER-RACE` | coach-a1 | **PASS** | 跨会话/错哈希/错文本/过期/篡改全拒，并发确认 `appliedCount=1` |
| `ADV-A2-CONCURRENT-GRADE` | coach-a2 | **PASS** | 并发提交 Q1/Q2 均保留；删会话后迟到操作返回 `stale=true` |
| `ADV-A3-GRADING-MATRIX` | coach-a3 | **PASS (附 F6)** | 空白/反转/单字符/待判不入分母/重试仅计 1 次均过（注 `chatSummary` 文案未同步） |
| `ADV-A4-STRICT-VALIDATION` | coach-a4 | **PASS** | `actual=1, missing=3, rejected=5, partial=true, charStart=1961, verified=true` |
| `ADV-A5-SCOPE-LEAK` | security-coach | **FAIL (B3)** | `leakedViaReadRange=true, leakedViaQuizArgs=true` |

---

## 六、回派最小修复任务单

| 负责人 | 任务优先级 | 最小修改范围 | 验收标准（含反向正例） |
|---|---|---|---|
| **Codex-dev** | **P0（阻断）** | `src/lib/agent/tools.ts`（`execSearchNotes`、`resolveTargetSpaceForStudyPlan`、`STUDY_TOOLS`）、`src/lib/agent/authz.ts`（`REPORTED_TASK_RE`、K3/E4/E6、cross-course 消歧）、`src/lib/chat-store.ts`（跨轮 `authorizedNoteIds`）、`scripts/agent-eval.mjs` + `agent-phase234.test.ts` | 修复 B1、B2、B4、F1–F4；补齐非硬编码 mock 评测与真实 `--mode=real` 执行器；上述 9 项独立对抗失败用例（除 B3）全部转绿且第一阶段 77+328 零回退。 |
| **DeepSeek-B** | **P0（阻断）** | `src/lib/english-coach/tools.ts` | 修复 B3（工具层强制约束 `read_material_range` 与 `manage_quiz(create)` 在 `playbackScope` 内）与 F6（`quiz_grade` 卡透传 `status` 并修正 `pending_grade` summary）；`ADV-A5-SCOPE-LEAK` 转绿。 |
| **DeepSeek-C** | **P1（发布前）** | `scripts/dict-learner/**`、`scripts/build-dict.mjs`、台账 | 修正已审 `harder` 残缺英释；优先清理高频/九书盲抽检出的误导性错义（`deck`/`execute`/`fatal`/`incidence`/`essential`/`manifest`/`next`/`normally`/`enclose`/`identical`/`corps`/`grim`）及搭配 `pos` 误标；为 `build-dict.mjs` 增加 `--out-dir` 临时输出选项；继续诚实推进未审词核实。 |
| **DeepSeek-A** | **P2（体验）** | `src/components/offline.svelte.ts`、伴学提示语样式、词卡窄屏/125% 布局 | `refreshDictionaryStatus()` 补齐扩展分片与 `ranked.txt` 统计；修复 `P9-22` 提示语右端裁断与 `UI-Q07` 1024px@125% 悬浮 Logo 轻微遮挡词头；清理根目录残留 `(x.innerText`、`0){`、`dist-c/`（由仓库管理员确认后清理）。 |
| **Antigravity** | **P2（核实）** | `src/lib/beta-env.ts` / 发布流程 | 无需改动已通过的浏览器核心与桌面壳；需与项目负责人确认 `dist-beta` 内联 `VITE_LO_BETA_DEEPSEEK_API_KEY` 的分发策略（限内测配额或改为服务端代理）。 |

---

## 七、证据目录索引

所有证据均保存于 [docs/reports/personal-agent-234-acceptance/](file:///C:/Users/21715/Desktop/learningosNext/docs/reports/personal-agent-234-acceptance/)：

- **快照与汇总**：`snapshot-before.json`、`snapshot-after.json`、`all-runs-summary.json`、`adversarial-results.json`、`d2-independent.json`、`ui-dictionary-report.json`、`eval-mock.json`、`eval-mock.md`
- **走查 JSON**：`results-walk1.json` ~ `results-walk9-r5.json`、`results-p234.json`、`results-d1.json`、`results-independent-extra.json`、`results-walk-coach.json`
- **日志（`logs/`）**：`check.log`、`test.log`、`build-prod.log`、`build-beta.log`、`build-secret-scan.log`、`contract-diff.txt`、`phase1-*.log`（7 份）、`cargo-test.log`、`browser-unit.log`、`webview2-desktop.log`、`beta-cargo-build.log`、`eval-mock.log`、`eval-real-gate.log`、`independent-adversarial-final.log`、`walks-phase1.log`、`walks-p234.log`、`walks-coach.log`、`walks-dict-ui.log`、`d2-independent.log`、`audit-dict-independent.log`
- **词典核验与独立盲抽（`dict/`）**：`independent-dict-summary.json`、`independent-blind-60.json`、`independent-j05-36.json`
- **关键截图**：根目录 `B01–B08`、`D1-24–28`、`P123-*`、`P7-*`、`P9-*`、`UI-Q05–Q07-*`；`screenshots/` 下 `D2-*.png`、`EX-D1-*.png`、`EX-P09-*.png`
- **独立复核脚本（`scripts/`）**：`snapshot.mjs`、`independent-adversarial.test.ts`、`audit-dict-independent.mjs`、`verify-d2-independent.mjs`、`walk-independent-extra.mjs`、`run-all-walks.mjs`、`summarize-runs.mjs`、`check-beta-desktop.mjs`、`check-beta-sk.mjs`、`check-step2-leftovers.mjs`
