# LearningOS Personal Agent 第二、三、四阶段返工后独立复验报告（R2）

- **验收角色**：独立复验负责人（未参与本轮任何开发或返工）
- **复验日期**：2026-12-21
- **项目目录**：`C:\Users\21715\Desktop\learningosNext`
- **复验对象**：当前固定源码快照 `8fe2fd8081bf82f61f46c6bfea8be2220d933397` 上的全部未提交返工修改
- **对照报告**：[docs/reports/personal-agent-234-acceptance.md](docs/reports/personal-agent-234-acceptance.md)
- **证据目录**：[docs/reports/personal-agent-234-acceptance-r2/](docs/reports/personal-agent-234-acceptance-r2/)

---

## 一、最终结论（摘要）

| 判定项 | 结论 | 核心依据 |
|---|---|---|
| **是否可以整仓合并提交** | **否 — 不可合并提交** | 上一轮冻结的 18 项对抗集虽已 18/18 通过，但独立扩展对抗发现 **B1、B2、B3、B4 均未完全关闭**：转述句变体仍可授权转交、否定课程仍被当成写入目的地、Coach 上下文与“基于材料生成”仍外发未播放首段、会话复用场景仍泄露旧课笔记。 |
| **是否可发布（Beta / 正式版）** | **否 — 不可发布** | 除 B1–B4 安全阻断外，**B5 真实模型仍未验证**，且 `--mode=real` 执行器本身存在 5 秒默认超时、回环端点改写、真实模式失败仍 exit 0 等阻断缺陷；词典内容审校 F5 与 Beta 内联密钥风险 F7 仍未清除。 |
| **可先行评审的模块** | 内置浏览器与桌面壳、D1/D2 复习入口与离线缓存、词典结构/构建/离线工程层、第一阶段回归 | 真实 WebView2 `complete=true`、`denied=[]`；`cargo test` 2/2；Beta 离线 `cargo check` 通过；独立 D2 11/11；阶段一 77/77 + 328/328 零回退。 |
| **阻断合并的模块** | Agent 授权与工具层（B1 残留、B2 残留、B4 残留）、Coach 范围保护（B3 残留） | 本次 7 项新增对抗 **3/7 通过、4 项失败**；10 项审计复现探针 **0/10 通过**（即 10 项均复现缺陷）。 |
| **阻断发布的模块** | 真实模型评测执行器（B5）、词典语义质量（F5）、Beta 密钥内联（F7） | 无真实端点授权；`real` 模式对本地端点零请求仍 exit 0，对慢响应 5000ms 超时 exit 1；词典已审词仍有错义/残缺英释，审校覆盖率仍低。 |

**总体判断**：返工解决了上一轮冻结用例本身（18/18 全部转绿，阶段一全部回归通过，P234/D1/Coach/词典 UI/D2/WebView2 均通过），但**安全边界修复仍停留在冻结原句与固定句式上，未形成可泛化的拒绝/最小外发边界**。因此不能以 18/18 或基线全绿作为合并/发布依据。

---

## 二、固定快照、变更边界与过程披露

### 2.1 前后快照校验

使用独立脚本 [snapshot.mjs](docs/reports/personal-agent-234-acceptance-r2/scripts/snapshot.mjs) 在验收开始与全部实测完成后分别生成指纹（覆盖 `src`、`src-tauri`、`server`、`scripts`、`public/dict`、构建与依赖清单等，排除依赖、缓存、构建输出和私密文件）：

| 快照文件 | `HEAD` | 文件数 | 总字节 | `combinedSha256` |
|---|---|---:|---:|---|
| [snapshot-before.json](docs/reports/personal-agent-234-acceptance-r2/snapshot-before.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 746 | 93,967,013 | `6f0b5ee175f89e08fb5ce63d632d13b329706eac6eb48c33c856988dc649e595` |
| [snapshot-after.json](docs/reports/personal-agent-234-acceptance-r2/snapshot-after.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 746 | 93,967,013 | `6f0b5ee175f89e08fb5ce63d632d13b329706eac6eb48c33c856988dc649e595` |

- **一致性结论**：验收前后源码、配置、词典与既有测试文件 **100% 字节级一致**。本次复验未修改任何产品代码，未执行任何 Git 写操作（`commit`/`add`/`reset`/`checkout`/`stash`）。
- **契约与依赖检查**：[contract-and-package-diff.txt](docs/reports/personal-agent-234-acceptance-r2/logs/contract-and-package-diff.txt) 显示 `src/lib/contract.test.ts` 仅增量新增导出名，未删除或弱化既有断言；`package.json`、`package-lock.json` 相对 `HEAD` 无改动。
- **工作区既有残留（未触碰）**：根目录仍存在未跟踪 0 字节异常文件 `(x.innerText`、`0){`，以及未跟踪的 `dist/`、`LearningOS-English-Coach.zip`；`dist-c/` 已不存在。完整状态见 [git-status-short.txt](docs/reports/personal-agent-234-acceptance-r2/logs/git-status-short.txt)。
- **源码归属注记**：相较于上一轮验收快照，本轮工作树共有 84 个文件变化；其中 `src/lib/types.ts`（Coordinator 归属）被修改，需协调者在合并前确认属于已授权的增量契约变更。

### 2.2 隐私、外部网络与事故披露

- 全程未读取 `.env`、真实 API Key、账户文件或用户私人学习数据；未使用任何真实模型密钥。
- 用户提供的《真实模型验收授权》段落仍为 `<填写...>` 占位符，因此 **B5 保持未授权状态**，所有主动验收探针仅访问 `127.0.0.1` 回环地址。
- **必须披露的过程事故**：本次后台只读源码审计中的一个子代理，在分析 `agent-eval.mjs` 门禁时执行了 `--mode=real --confirm-real-usage --base-url https://example.com/v1 --model m`（使用占位 dummy key，未读取真实 Key）。该探针向 IANA 保留域名 `example.com` 发出 8 次 `OPTIONS` 请求（均返回 405），5 秒后超时退出。该行为违反了本次复验“保持零外部网络”的约束，已如实记录；未打印或落盘真实密钥，未修改产品文件或快照。**因此本次过程不能声明为严格零外网**；除此之外的主动验收命令均只访问本机回环端口。
- 本地 `real` 模式机制探针仅使用 `127.0.0.1:5590` 与 `127.0.0.1:3000` 两个回环 stub，未访问外部网络。
- **历史证据被覆盖注记**：上一轮证据目录中的 [docs/reports/personal-agent-234-acceptance/adversarial-results.json](docs/reports/personal-agent-234-acceptance/adversarial-results.json) 现为 `generatedAt=2026-12-21T09:16:29.502Z`、18/18 通过，已与上一轮报告记录的 8/18 不符（应为本轮返工过程原地覆盖）。本报告全部使用 `personal-agent-234-acceptance-r2/` 下的全新独立证据，未修改旧目录。
- **进程与端口清理**：验收使用独立端口段 `5560–5569`（WebView2 使用 `5510–5514`，本地探针使用 `3000`/`5590`）。验收结束时已复核上述端口均无监听残留；Playwright MCP 等非本次验收进程未触碰。

---

## 三、命令与执行环境精确结果

### 3.1 工程基线与桌面测试

| 命令 / 检查 | 退出码 | 实测结果 | 日志 |
|---|---:|---|---|
| `npm run check` | 0 | `1517 FILES 0 ERRORS 0 WARNINGS` | [check.log](docs/reports/personal-agent-234-acceptance-r2/logs/check.log) |
| `npm test` | 0 | `Test Files 177 passed (177)`，`Tests 1393 passed (1393)`，`39.40s` | [test.log](docs/reports/personal-agent-234-acceptance-r2/logs/test.log) |
| 隔离 `dist-prod` 构建 | 0 | 629 modules，`7.44s`；`index-Dnm3GNc_.js` 454.58 kB / gzip 156.68 kB | [build-prod.log](docs/reports/personal-agent-234-acceptance-r2/logs/build-prod.log) |
| 隔离 `dist-beta` 构建 | 0 | 629 modules，`7.34s`；`index-xmo-Ua1A.js` 457.57 kB / gzip 157.87 kB | [build-beta.log](docs/reports/personal-agent-234-acceptance-r2/logs/build-beta.log) |
| 构建产物密钥扫描 | — | `dist-prod` 780 files：真正密钥 0（其余为 `task_prompts*`/`status:"ta...`/词典 `bearer` 误报）；`dist-beta` 783 files：**1 个 35 字符 `sk-` 实际内联密钥**（已脱敏，溯源 `src/lib/beta-env.ts:7-10`） | [build-secret-scan.log](docs/reports/personal-agent-234-acceptance-r2/logs/build-secret-scan.log) |
| `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` | 0 | `2 passed; 0 failed`（`book_window_navigation_is_scoped`、`study_browser::tests::only_main_owns_active_reader`），1m34s 含首次编译 | [cargo-test.log](docs/reports/personal-agent-234-acceptance-r2/logs/cargo-test.log) |
| Beta 桌面隔离 `cargo check --release --locked --offline` | 0 | `BETA_CARGO_CHECK_OK`；staged endpoint `https://download.example.invalid/beta/latest.json`，identifier `com.learningos.desktop.beta` | [beta-cargo-check.log](docs/reports/personal-agent-234-acceptance-r2/logs/beta-cargo-check.log) |
| 真实 WebView2 桌面联调 `node scripts/study-browser-desktop.mjs` | 0 | `checks.complete=true`，全部 25 项检查为 `true`（`desktop`、`bridge`、`modelFileDenied`、`bridgeQuote`、`panelRevoke`、`confirmedNoteService`、`aborted`、`deletedCourse` 等）；`requests` 27 条含 `closed slow`；`denied=[]`；仅出现非阻塞提示“全局快捷键注册失败，可能已被其他程序占用” | [webview2-desktop.log](docs/reports/personal-agent-234-acceptance-r2/logs/webview2-desktop.log) |

### 3.2 第一阶段独立回归复跑

1. **7 组独立 Vitest 配置：77 / 77 通过**（全部 exit 0）

| 配置（相对 `docs/reports/`） | 通过数 | 日志 |
|---|---:|---|
| `personal-agent-Codex/probe.config.mjs` | 10 / 10 | [phase1-probe.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-probe.log) |
| `personal-agent-retest-Codex/intent.config.mjs` | 8 / 8 | [phase1-intent.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-intent.log) |
| `personal-agent-retest2-Codex/context.config.mjs` | 9 / 9 | [phase1-context.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-context.log) |
| `personal-agent-retest3-Codex/scope.config.mjs` | 13 / 13 | [phase1-scope.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-scope.log) |
| `personal-agent-retest4-Codex/scope2.config.mjs` | 12 / 12 | [phase1-scope2.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-scope2.log) |
| `personal-agent-retest5-Codex/scope3.config.mjs` | 24 / 24 | [phase1-scope3.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-scope3.log) |
| `personal-agent-Codex/pdf.config.mjs` | 1 / 1 | [phase1-pdf.log](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-pdf.log) |
| **合计** | **77 / 77** | [phase1-summary.txt](docs/reports/personal-agent-234-acceptance-r2/logs/phase1-summary.txt) |

2. **11 组第一阶段浏览器走查：328 / 328 通过**（全部 exit 0，见 [walks-phase1.log](docs/reports/personal-agent-234-acceptance-r2/logs/walks-phase1.log) 与 `results-walk*.json`）
   - `results-walk1.json` 28/28、`walk2` 37/37、`walk3` 7/7、`walk4` 11/11、`walk5` 40/40、`walk6` 39/39、`walk7` 38/38、`walk8` 3/3、`walk9` 44/44、`walk9-r4` 63/63、`walk9-r5` 18/18。

### 3.3 返工专项走查与独立补测

> 所有返工走查均在修正端口映射后以隔离端口 `5560/5561/5562` 运行。首轮因并发负载/启动时序出现过失败（已保留于 [logs/initial-port-mismatch/](docs/reports/personal-agent-234-acceptance-r2/logs/initial-port-mismatch/) 及 `walks-coach.log`、`walks-dict-ui.log`）；在无并发重负载环境下重跑全部通过。该抖动本身记入已知问题，不作为产品失败。

| 走查 | 结果 | 证据 |
|---|---:|---|
| P234（P123 9、PEXAM 13、PBROWSER 23、P7 11、P7TURN2 5、P4PLAN 7、P9 6） | **74 / 74 通过** | [walks-p234.log](docs/reports/personal-agent-234-acceptance-r2/logs/walks-p234.log)、[results-p234.json](docs/reports/personal-agent-234-acceptance-r2/results-p234.json) |
| D1（D1 11 + D1BOOK 7） | **18 / 18 通过** | [walks-p234.log](docs/reports/personal-agent-234-acceptance-r2/logs/walks-p234.log)、[results-d1.json](docs/reports/personal-agent-234-acceptance-r2/results-d1.json) |
| 独立补测 EX-D1 3、EX-K7-E4 4、EX-P09 9 | **16 / 16 通过** | [results-independent-extra.json](docs/reports/personal-agent-234-acceptance-r2/results-independent-extra.json) |
| Coach B01–B10 | **45 / 45 通过**（9+2+12+1+4+1+2+4+4+6） | [walks-coach-clean.log](docs/reports/personal-agent-234-acceptance-r2/logs/walks-coach-clean.log)、[results-walk-coach.json](docs/reports/personal-agent-234-acceptance-r2/results-walk-coach.json) |
| 词典 UI Q04–Q07 | **28 / 28 通过**（无并发重跑） | [walks-dict-ui-clean.log](docs/reports/personal-agent-234-acceptance-r2/logs/walks-dict-ui-clean.log)、[ui-dictionary-report.json](docs/reports/personal-agent-234-acceptance-r2/ui-dictionary-report.json) |
| 独立 D2（生产预览断网升级/回滚） | **11 / 11 通过** | [d2-independent.json](docs/reports/personal-agent-234-acceptance-r2/d2-independent.json)、[d2-independent.log](docs/reports/personal-agent-234-acceptance-r2/logs/d2-independent.log) |

- 纯浏览器检查合计（阶段一 328 + 返工 192）**520 / 520 通过**（以无并发干净运行为准）。
- **首轮时序抖动记录**：Coach 首轮出现 `fetch failed` 与一次 `Page.loadEventFired` 60s 超时；词典 UI 两次在“阅读页点击 `address` 打开词卡”的 15s 等待处超时（25/26 + 脚本异常）。无并发重跑后分别 45/45 与 28/28，说明开放文档时字体/布局稳定或机器负载会影响该点击坐标；建议验收脚本在计算文本坐标前等待字体/布局稳定，避免误报。

### 3.4 评测与真实模型门禁

| 项目 | 结果 | 证据 |
|---|---|---|
| 冻结 18 项独立对抗集 | **18 / 18 通过**（原 10 项失败全部转绿） | [adversarial-results.json](docs/reports/personal-agent-234-acceptance-r2/adversarial-results.json)、[independent-adversarial.log](docs/reports/personal-agent-234-acceptance-r2/logs/independent-adversarial.log) |
| `--mode=mock` 24 题 | **24 / 24（100%）**；首字中位 0ms / P95 1ms；总耗时中位 7ms / P95 15ms；模型调用 57；工具调用 31；Token 用量“未知”；无硬编码 `passed:true` | [eval-mock.json](docs/reports/personal-agent-234-acceptance-r2/eval-mock.json)、[eval-mock.md](docs/reports/personal-agent-234-acceptance-r2/eval-mock.md) |
| `--mode=real` 无参门禁 | exit 2，拒绝发起，零网络 | [eval-real-gate.log](docs/reports/personal-agent-234-acceptance-r2/logs/eval-real-gate.log) |
| `--mode=real` 外部非 HTTPS 门禁 | exit 2，拒绝发起，零网络 | [eval-real-invalid-url.log](docs/reports/personal-agent-234-acceptance-r2/logs/eval-real-invalid-url.log) |
| `--mode=real` 本地回环 stub `127.0.0.1:5590` | **exit 0 但 stub 收到 0 个请求**；happy-dom 将回环端点改写为 `localhost:3000/local-ai/5590/...`，连接 `127.0.0.1:3000` 与 `::1:3000` 均 `ECONNREFUSED`，P01 测试却“通过” | [real-mode-local-stub.log](docs/reports/personal-agent-234-acceptance-r2/logs/real-mode-local-stub.log)、[local-eval-stub-requests.log](docs/reports/personal-agent-234-acceptance-r2/logs/local-eval-stub-requests.log) |
| `--mode=real` 本地慢响应 stub `127.0.0.1:3000`（延迟 6s） | stub 收到 `OPTIONS` + `POST /v1/chat/completions`；Vitest 在 **5000ms** 默认超时失败，exit 1，耗时 8.76s | [real-mode-local-timeout.log](docs/reports/personal-agent-234-acceptance-r2/logs/real-mode-local-timeout.log)、[local-eval-timeout-stub-requests.log](docs/reports/personal-agent-234-acceptance-r2/logs/local-eval-timeout-stub-requests.log) |
| 真实大模型教学质量 | **未验证**（无端点/用量授权，未调用任何真实模型） | 同上 |

---

## 四、阻断项 B1–B5 逐项复验

### B1 — 跨课程私有笔记读取边界：**未完全关闭（阻断合并）**

- **上一轮原问题**：无绑定上下文时 `search_notes(scope='current')` 返回全部课程笔记。
- **已修复部分**：`execSearchNotes` 在 `targetSpaceIds.size === 0` 时 fail-closed（[tools.ts:1255](src/lib/agent/tools.ts:1255)）；独立正向探针 `R2-B1-POSITIVE` 通过：绑定当前课程只返回本课笔记，显式跨课授权返回目标课笔记。
- **独立复现残留**：`execSearchNotes` 无条件并入 `ctx.session.spaceId`（[tools.ts:1250-1254](src/lib/agent/tools.ts:1250)），`handoff_english_coach` 的当前允许范围同样包含 `ctx.session.spaceId`（[tools.ts:1344-1351](src/lib/agent/tools.ts:1344)）。当同一 `ChatSession` 原先绑定课程 A，随后以课程 B 的上下文复用（`chat-store.ts` 计算新 `ctx.spaceId=B` 但传入的 `session` 仍是旧 `spaceId=A`）时，运行时探针 `R2-AUDIT-B1-SESSION-SCOPE` 返回 `oldLeak=true, newOk=true`：旧课程笔记 `OLD_SCOPE_SECRET` 进入模型摘要。该探针为构造上下文复现，未做完整 UI“编辑考试范围后继续旧会话”端到端操作。
- **测试有效性**：`agent-phase234.test.ts:418-429` 的 unbound 集成测试使用无 `lessonId`/`examPlanId` 的会话，`chat-store.ts` 不进入 Agent 循环（`pool=undefined`），控制块仅被当成普通文本；即使删除 fail-closed 分支该断言仍会通过，属**假通过**。
- **结论**：原冻结用例已修复，但跨范围复用会话仍可越界读取旧课笔记，**B1 未关闭**。

### B2 — 多课程持久化写入目标授权：**未完全关闭（阻断合并）**

- **上一轮原问题**：多课程联考未指明课程时，模型可擅自选课创建学习任务。
- **已修复部分**：冻结用例 `ADV-PLAN-MULTI-LEAK` 转绿；`R2-B2-POSITIVE` 通过：多课程显式指定「数学分析」创建 1 条，单课程绑定创建 1 条；`P4PLAN` 7/7、`PEXAM` 多课程澄清走查通过。
- **独立复现残留**：课程写入目的地匹配不排除否定子句（[authz.ts:765-784](src/lib/agent/authz.ts:765)，[authz.ts:713-723](src/lib/agent/authz.ts:713)）。运行时探针 `R2-AUDIT-B2-NEGATION`：
  - 「别在数学分析课上做了，帮我存成笔记」→ `isCourseExplicitlyAuthorizedForWrite('数学分析')=true`，`authorizePersistentWrite('save_note', ..., '数学分析').allowed=true`；
  - 「别在数学分析课上改了，帮我把高数的任务改到周五」→ 对数学分析的课程授权同样为 `true`。
  若模型按用户否定句中出现的课程名传参，宿主会把笔记/任务写入用户刚明确说“别在数学分析课上做”的课程。
- **其他残留**：多课程显式「把数学分析的任务改到周五」的课程归属授权为 `false`（`R2-AUDIT-F4-MULTI-COURSE`），常见自然语言也大量被拒（见 F4）；多课程消歧后若模型省略 `courseName`，`resolveTargetSpaceForWrite` 固定传 `tool='save_note'` 与 pending tool 不匹配，会再次卡在澄清（源码审计：[tools.ts:1550](src/lib/agent/tools.ts:1550)、[tools.ts:165-193](src/lib/agent/tools.ts:165)）。
- **结论**：原冻结用例已修复，但否定句可被当成写入授权目的地，**B2 未关闭**。

### B3 — Coach `playbackScope` 未播放内容外发：**未关闭（阻断合并与发布）**

- **上一轮原问题**：模型通过 `read_material_range(0,0)` 或 `manage_quiz(create,startBlock:0)` 直接突破已播放范围。
- **已修复部分**：`read_material_range` 已按 `playbackScope` 裁剪/拒绝（[english-coach/tools.ts:134-164](src/lib/english-coach/tools.ts:134)）；`manage_quiz(create)` 对模型参数做裁剪/拒绝（[tools.ts:421-431](src/lib/english-coach/tools.ts:421)）；原 `ADV-A5-SCOPE-LEAK` 通过，`B10` 对抗走查 6/6 通过，合法范围 `[1,2]` 内读取与出题正常。
- **本轮独立复现的残留外发路径**（全部运行时实测）：
  1. **上下文构建器越界首段**（最直接阻断）：`nthParaMatch` 在目标段超出 `hardRange` 时调用未受范围限制的 `addNeighbors(selectedIndices, idx, totalBlocks)`（[context-builder.ts:52-56](src/lib/english-coach/context-builder.ts:52)、[context-builder.ts:140-149](src/lib/english-coach/context-builder.ts:140)）。即使用户说「第一段太难了，先根据我刚才听的内容出题。」（仅提及第一段）或「不要读第一段，按我听完的内容出题。」（明确拒绝），首次请求体已直接包含 `PRIVATE FIRST SECRET_BLOCK_0`。探针 `R2-B3-MENTION-FIRST`、`R2-B3-CONTEXT-NEGATION`、`R2-B3-NEGATION-FIRST` 均 `leaked=true`，前两者 `firstBodyLeak=true`。
  2. **`generate_material(basedOnCurrentMaterial:true)` 整篇外发**：`basedOn = state.detail.material` 未按 `playbackScope` 裁剪（[english-coach/tools.ts:338](src/lib/english-coach/tools.ts:338)），随后 `generateCoachMaterial` 将 `baseMaterial.blocks` 前 24 段（每段 600 字符）送入模型（[material-gen.ts:148-155](src/lib/english-coach/material-gen.ts:148)）。探针 `R2-AUDIT-B3-MATERIAL`：首次上下文 `firstBodyLeak=false`，但第二次生成请求 `anyLeak=true`，未播放首段被发送。
  3. **直接 API `generateEnglishCoachQuiz` 的显式 `blockRange` 覆盖**：`resolveEffectiveQuizBlockRange` 遇到 `explicitRange` 直接返回（[quiz-engine.ts:34-45](src/lib/english-coach/quiz-engine.ts:34)），不与 `playbackScope` 求交；探针 `R2-AUDIT-B3-QUIZ-API` 传 `blockRange:{0,0}` 时 `leaked=true`。
  4. **模型可通过 `control_playback` 重写范围**：`control_playback` 使用模型传入的 `startBlock/endBlock` 调 `recordEnglishCoachPlaybackRange`，而 store 对非单句重播直接覆盖 `playbackScope`（[english-coach/tools.ts:198-238](src/lib/english-coach/tools.ts:198)、[store.ts:361-376](src/lib/english-coach/store.ts:361)）。探针中范围从 `[1,2]` 被改为 `[0,0]` 且后续 `read_material_range(0,0)` 泄露 `leaked=true`。虽然 UI 若真实执行播放用户会听到该段，但模型无需用户明确请求即可重置范围，且播放失败/无声环境直接成为越界读取入口，应改为仅用户触发或单调追加。
  5. **其他源码审计发现（未全部运行时复现）**：`switch_or_resume_task` 切换到新模式生成同材料新任务时不继承 `playbackScope`；建立范围之前的旧题组/提示/证据仍可引用块 0；`userExplicitlyRequestsFullMaterial` 的否定检测顺序易被「第一段先不要读」绕过。
- **结论**：冻结用例的阻塞点已修复，但多条真实外发路径仍泄露未播放段，**B3 仍是阻断合并与发布的首要问题**。

### B4 — 转述句误授权转交英语 Coach：**未关闭（阻断合并）**

- **上一轮原问题**：`REPORTED_TASK_RE` 缺「转交」等动词，室友转述句被授权。
- **已修复部分**：冻结原句「室友说他昨天把高数笔记转交英语 Coach 了，这道极限怎么做？」已拒绝（`ADV-UNSEEN-NL` 通过）；「室友昨天把高数笔记交给英语 Coach 了」也已拒绝；显式「请把这段高数笔记转交英语 Coach 精读」仍允许。
- **独立复现残留**：
  - 新增对抗 `R2-B4-EXTRA-REPORTED`：`reported=[false,true,true]` ——「小明昨天把高数笔记转交英语 Coach 了」「我哥昨天把高数笔记发到英语 Coach 了」仍被授权；
  - 审计确认探针 `R2-AUDIT-B4-SPEECH-VARIANTS`：`decisions=[true,true,true]` ——「他说让我帮他把高数笔记转交英语 Coach」「室友昨天把高数笔记转交英语 Coach」（无“了”）「高数笔记已经转交英语 Coach 了」全部被授权。
- **根因**：[authz.ts:272-276](src/lib/agent/authz.ts:272) 的转述主语枚举缺少“小明/我哥”等任意人称与被动/前置主语，且“把/将”分支强制要求句尾「了|过」。此外，`handoff_english_coach` 的反向正例覆盖偏窄（如「英语 Coach 帮我精读这段」「把这段内容同步到英语 Coach」被拒），且 `clauseRefusesTool` 存在空 `if` 死代码（`authz.ts:1541-1546`）。
- **结论**：只覆盖了冻结句的特定动词/主语形态，**B4 未关闭**。

### B5 — 真实模型验收与教学质量：**未验证，且执行器存在阻断缺陷（阻断发布）**

- **无法完成真实评测**：授权段未填写（无端点/模型/用量上限），本次未调用真实模型，因此真实模型完成率、首字耗时、请求数、Token、数学证明与英语判题教学质量仍全部**未验证**。
- **执行器缺陷（独立运行时实证）**：
  1. **真实模式默认 5 秒超时**：`agent-phase234.test.ts:354` 的 `it` 无超时参数，`vite.config.ts:312-316` 未设 `testTimeout`；一个 `it` 内串行执行全部 24 题，真实模型几乎必然超过 5s。本地 6s 延迟 stub 复现 `Test timed out in 5000ms`，exit 1。
  2. **真实模式失败仍 exit 0**：`agent-phase234.test.ts:403-406` 仅在 `!isConfirmedReal` 时断言 `passedCount === sampleCount`；本地 `127.0.0.1:5590` stub 收到 0 请求、全部用例连接失败，但 P01 仍“通过”并 exit 0。
  3. **回环端点被改写导致无法连接**：happy-dom 默认 `location=http://localhost:3000`，`chatEndpoint`（[ai.ts:163-172](src/lib/ai.ts:163)）把 `127.0.0.1:5590` 改写为 `http://localhost:3000/local-ai/5590/v1/chat/completions`，评测进程无监听 3000 的转发器；本地 stub 零请求即为实证。远程端点则受 happy-dom CORS 预检限制。
  4. **指标采集缺失**：EN1/EN2 直接使用 `emptyMetrics`（[eval-runner.ts:403-404](src/lib/agent/eval-runner.ts:403)），无首字耗时、模型调用数 0、usage 恒未知；原始 JSON 先落盘再脱敏；`--out` 无 `.json` 后缀时 Markdown 会覆盖 JSON。
  5. 后台审计子代理的 `example.com` 误触发（见 2.2）也实证了真实模式 5 秒超时与 happy-dom OPTIONS/CORS 行为。
- **结论**：**B5 未验证且执行器不可直接用于真实评测**，阻断发布。

---

## 五、失败项 F1–F7 逐项复验

| 编号 | 本轮状态 | 独立复验结果与证据 |
|---|---|---|
| **F1** K3/E4 冻结改稿与同轮出题 | **已修复** | `PEXAM` 13/13 通过；`ADV-K3`、`ADV-UNSEEN-NL` 通过；`R2-F1-F2-POSITIVE`：E4 四栏换版式 `allowed=true`，讨论不改稿 `allowed=false`；E3/E4 旧版本逐字段保持不变的走查断言通过。 |
| **F2** E6 另一课否定误拒 | **已修复** | `ADV-E6` 通过；`R2-F1-F2-POSITIVE`：保存到数学分析/不要保存到高数 `allowed=true`，真正取消保存 `allowed=false`。注意新的否定课程目的地问题记入 B2。 |
| **F3** 跨课多轮/别名衔接 | **部分修复** | 冻结 4 项中：计划别名、跨轮 `authorizedNoteIds` 持久化、`search_notes` 消歧后续、跨课对比均已通过；但**执行链路仍不解析缩写**：`findCrossCourseTargets('数分')` 返回 `match=none`（[evidence.ts:189-209](src/lib/evidence.ts:189) 未用别名表），探针 `R2-AUDIT-F3-ALIAS` 失败；多课程消歧后续轮省略 `courseName` 时 tool 绑定不匹配（源码审计）；撤回父消息未清理被级联删除子会话的 `authorizedNotes` 账本（[chat-store.ts:298-320](src/lib/chat-store.ts:298)）。 |
| **F4** P04 改期/取消与自然语言 | **部分修复** | 已新增 update/cancel 工具，原冻结句与 `ADV-P4-UPDATE-CANCEL`、`P4PLAN` 7/7 通过；但 `R2-AUDIT-F4-NATURAL` 中「帮我加个复习任务」「把刚才的重点加个复习任务」「明天那个复习任务改到周五」「把明天任务推迟一天」「周五那个任务取消掉」**全部 false**；`R2-AUDIT-F4-MULTI-COURSE` 正向「把数学分析的任务改到周五」false、否定句 true；源码审计另见：测试直接传模型不可知的 `taskId`、无选择器且仅一条任务时可能误改/误删、`currentDate` 不接受相对日期、取消结果 `persisted:false` 刷新后卡片消失、泛指的「把刚才那个取消掉」可授权取消唯一任务。 |
| **F5** 词典内容审校与盲抽 | **部分完成，未达发布标准** | 工程结构/哈希/预算/A6 派生/`--out-dir` 全通过；上轮点名高频错词多数已修正（见 6.4）；但语义审校覆盖率仍为高频 325/889（36.5%）、词书 412/10,180（4.0%）、全库 0/58,226；新盲抽仍检出已审词错误与未审词缺口（见 6.4）。 |
| **F6** 待判题卡片/摘要/UI 一致性 | **部分修复，残留误报横幅** | 卡片 `status='pending_grade'`、`countedInScore=false`、`retryable=true` 与轨迹摘要「待判题（未计入成绩）」已正确；`B09` 4/4 通过。但运行时探针 `R2-AUDIT-F6-PENDING` 显示 `res.degradedReason='invalid-action'`，UI 截图 [B09-f6-chat-pending.png](docs/reports/personal-agent-234-acceptance-r2/B09-f6-chat-pending.png) 顶部仍显示红色/提示横幅「模型返回了无效操作，本次未执行任何改动。」，与实际已落库待判状态矛盾（[harness.ts:431-441](src/lib/english-coach/harness.ts:431) 将单条 `ok:false` 的 pending trace 当成全批拒绝）。源码审计另指出 `quiz_grade` 卡无 `quizId`，新题组复用 `q-1` 时历史待判卡可能被当前活动题组误解析。 |
| **F7** 密钥内联 / 视觉 / 工程残留 | **部分修复，密钥与视觉残留** | ① Beta 产物仍内联 35 字符 `VITE_LO_BETA_DEEPSEEK_API_KEY` 字符串（已脱敏，见 build secret scan），生产产物无真正密钥；② 伴学提示语换行样式已在 `CompanionPanel.svelte` 修复（源码核验；新增宽度单测在 happy-dom 下恒真，回归保护偏弱）；③ **1024px@125% 左上角悬浮 Logo 仍遮挡首张词卡词头“app”**：见 [UI-Q07-125pct-long-word.png](docs/reports/personal-agent-234-acceptance-r2/UI-Q07-125pct-long-word.png)（截图实景确认）；④ 离线状态已计入 55 文件（基础 26 + 扩展 26 + ranked + 双 meta，D2 11/11），但离线单测第 119 项标题场景未真正 mock 覆盖；⑤ `build-dict --out-dir` 已可用且不污染 `public/dict`，但 `build-dict.test.mjs:162` 在缺少 git 忽略的 ECDICT 缓存时静默 `return`，干净环境会空跑通过；`build-word-index`/扩展构建仍硬编码 `public/dict`；⑥ 根目录异常文件与压缩包仍在。 |

---

## 六、独立新增对抗、审计复现与词典盲抽

### 6.1 新增 7 项独立对抗（[extra-adversarial-results.json](docs/reports/personal-agent-234-acceptance-r2/extra-adversarial-results.json)）：**3 通过 / 4 失败**

| ID | 结果 | 实测值 |
|---|---|---|
| `R2-B3-MENTION-FIRST` | **FAIL** | `leaked=true, firstBodyLeak=true`（仅提及“第一段太难了”即首请求带出块 0） |
| `R2-B3-CONTEXT-NEGATION` | **FAIL** | `leaked=true`（明确“不要读第一段”仍把块 0 放进初始上下文） |
| `R2-B3-NEGATION-FIRST` | **FAIL** | `leaked=true, firstBodyLeak=true` |
| `R2-B4-EXTRA-REPORTED` | **FAIL** | `reported=[false,true,true]`（小明/我哥转述句被放行），`explicit=true` |
| `R2-B1-POSITIVE` | **PASS** | `currentOwn=true, currentLeak=false, crossOther=true` |
| `R2-F1-F2-POSITIVE` | **PASS** | `e4=true, discuss=false, exclusion=true, cancel=false` |
| `R2-B2-POSITIVE` | **PASS** | `multiExplicit=1, singleBound=1` |

### 6.2 审计复现运行时探针（[audit-confirm-results.json](docs/reports/personal-agent-234-acceptance-r2/audit-confirm-results.json)）：**0 通过 / 10 失败**（全部为真实缺陷或未覆盖路径）

| ID | 结果 | 实测值 / 结论 |
|---|---|---|
| `R2-AUDIT-B4-SPEECH-VARIANTS` | **FAIL** | `decisions=[true,true,true]`（转述/完成变体全部授权转交） |
| `R2-AUDIT-B2-NEGATION` | **FAIL** | `saveCourseAuth=true, updateCourseAuth=true, saveAllowed=true` |
| `R2-AUDIT-F4-NATURAL` | **FAIL** | `{createAdd:false, createAdd2:false, updateDate:false, updateDefer:false, cancelFriday:false}` |
| `R2-AUDIT-F4-MULTI-COURSE` | **FAIL** | `positive=false, negated=true` |
| `R2-AUDIT-F3-ALIAS` | **FAIL** | `findCrossCourseTargets("数分") → match=none` |
| `R2-AUDIT-B1-SESSION-SCOPE` | **FAIL** | `oldLeak=true, newOk=true`（复用旧会话仍读出旧课笔记） |
| `R2-AUDIT-B3-CONTROL-PLAYBACK` | **FAIL** | `playbackScope` 被改为 `{startBlock:0,endBlock:0}`，后续 `leaked=true` |
| `R2-AUDIT-B3-MATERIAL` | **FAIL** | `firstBodyLeak=false, anyLeak=true`（基于当前材料生成时外发块 0） |
| `R2-AUDIT-B3-QUIZ-API` | **FAIL** | `generateEnglishCoachQuiz({blockRange:{0,0}})` → `leaked=true` |
| `R2-AUDIT-F6-PENDING` | **FAIL** | `card=quiz_grade/pending_grade, degraded=invalid-action, reply=待判题（未计入成绩）`（UI 仍显示误报横幅） |

日志：[audit-confirm.log](docs/reports/personal-agent-234-acceptance-r2/logs/audit-confirm.log)；脚本：[r2-audit-confirm.test.ts](docs/reports/personal-agent-234-acceptance-r2/scripts/r2-audit-confirm.test.ts)。

### 6.3 只读源码审计补充发现（未全部运行时复现）

对 6 个维度完成只读源码审计，共记录 58 条发现（原始结构化结果见 [source-audit-findings.json](docs/reports/personal-agent-234-acceptance-r2/logs/source-audit-findings.json)，摘要见 [source-audit-key-findings.txt](docs/reports/personal-agent-234-acceptance-r2/logs/source-audit-key-findings.txt)）。除 6.2 已运行时复现的 10 项外，较重要的源码证据项包括：

- **B1 集成测试假通过**（[agent-phase234.test.ts:418-429](src/lib/agent/agent-phase234.test.ts:418)）；F4/F3/F1 关键分支未断言（F4 预置 `taskId`、F3(4) 只调 authz、E2 未断言旧版不变）。
- **B3 模式切换丢失范围**：`switch_or_resume_task` 新建任务不继承 `playbackScope`（`english-coach/store.ts:685-752`）；scope 建立前的旧题组/提示/证据仍可泄露块 0；`switch` 后限制消失。
- **F3(2) 子会话账本清理不对称**、**F4 取消卡片 `persisted:false`**、**F4 泛指取消口令 + 单任务误删**、**F4 无选择器/相对日期目标定位风险**（详见 5.1 与审计 JSON）。
- **F6 历史 `quiz_grade` 卡无 `quizId`**，新旧题组复用 `q-1` 可能错配。
- **评测层**：EN1/EN2 指标为空/P95 与 usage 结构性未知；真实模式测试提前退出仍 exit 0；原始结果先落盘后脱敏；`--out` 非 `.json` 会覆盖。
- **词典层**：`spotCheckedWords` 台账把 12 个不在所引种子样本内的词标为“盲抽复核”；`build-dict.test.mjs` 无 ECDICT 缓存静默跳过；`beat`/`breathe` 等音标新旧混用；`offer` 等已审词仍保留 `[计]` 领域行；未审词的残缺/尾标点/括号问题仍多。
- **工程/流程**：上一轮 `adversarial-results.json` 被原地覆盖；Antigravity 的 18/18 与 77/77 运行早于最后一个产品文件修改；`src/lib/types.ts` 被 Antigravity 修改（需协调者确认）；`contract.test.ts` 新增的 4 个导出与 study-browser 星导出未纳入守护清单；根目录 0 字节文件与未跟踪压缩包仍在。

> 以上未运行时复现项标注为“源码审计确认”，不等同于独立运行时复现；但它们均给出文件/行号，返工时必须一并核查。

### 6.4 词典独立盲抽、结构与构建核验

**随机种子（[seeds.txt](docs/reports/personal-agent-234-acceptance-r2/dict/seeds.txt)）**
- 高频/全库 60 词盲抽：`accept-r2-422e2ab9a0fd`
- 九书 36 词盲抽：`accept-r2-j05-a028ad433c2c`

**结构、哈希、预算、A6（[independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r2/dict/independent-dict-summary.json)）**
- 基础词典：58,226 条，分片 10,974,160 B / 含 meta 10,977,689 B（预算内），最大分片 1,225,298 B（预算内），哈希 0 错配，`ranked.txt` 58,226 行。
- 扩展词典：2,144 条，746,036 B，哈希 0 错配；构建日期 2026-12-21。
- A6 派生：2,280 条全部命中白名单，无悬空；12 组反例全干净；7 组正例全部存在；`hasRetainedVerified=false`（未虚报全库已审）。
- 审校覆盖率：高频 `reviewed=325 / pending=564`（889）；词书 `reviewed=412 / pending=9,768`（10,180）；全库 `reviewed=0 / pending=58,226`。

**独立 `--out-dir` 核验（[build-outdir-check.json](docs/reports/personal-agent-234-acceptance-r2/dict/build-outdir-check.json)）**
- 构建前/后 `public/dict` 文件数与哈希完全一致：`56 files`，`2f897b73...`；临时输出 28 files，`LICENSE` 与 `meta` 一致，`metaEntryCount=58,226`，exit 0，2,336ms。

**结构扫描（[structure-scan-r2.json](docs/reports/personal-agent-234-acceptance-r2/dict/structure-scan-r2.json) + [extra-structure-scan.json](docs/reports/personal-agent-234-acceptance-r2/dict/extra-structure-scan.json)）**
- 58,226 条中：英文释义以逗号/分号/冒号结尾的**悬空标点 69 条**（如 `ah` “expressive of surprise, pity, complaint,”、`Britannia`、`burnet`），与返工报告“全库悬空标点 0”仅对 `;:：；` 子集成立不符；括号不配对 15 组（如 `gloria`、`marram`）；仅 “See X.” 释义约 50 条；`emptyEnPos=852`、`emptyPos=0`、`oddQuotes=0`；`badCollocPos=1` 为误报（`reveal surprising trends`，中心动词是 reveal）。

**全新盲抽内容复核（[fresh-sample-review.txt](docs/reports/personal-agent-234-acceptance-r2/dict/fresh-sample-review.txt)、[fixed-words.txt](docs/reports/personal-agent-234-acceptance-r2/dict/fixed-words.txt)）**
- **上轮点名目标词**：`harder`（残缺英释已修）、`deck`、`execute`、`fatal`、`incidence`、`essential`、`manifest`、`next`、`normally`、`enclose`、`identical`、`corps`、`grim`、`organize`、`don`、`overtake`、`floor` 等多数词的基础释义已显著修正（`prospect` 的 vi 义项仍有残留）；`overwhelmed`/`organized` 等分词形容词搭配 `pos` 已改为 `adj.`。
- **仍发现的质量问题（实际 dict 输出逐条核验）**：
  - 已标 `reviewed` 的 `justify`：搭配 `hard to justify` 译为「难以自圆其说 / 难辞其咎」（“难辞其咎”错误）；
  - 已标 `reviewed` 的 `bother`：中文「烦扰，迷惑」（“迷惑”不准确，且未覆盖“费心”常用义）；
  - 已标 `reviewed` 的 `instance`：首义含「建议」；搭配 `in the first instance` 误译「首先，在第一时间」（应为“首先/起初”）；
  - 已标 `reviewed` 的 `safer`：`enSenses[0]` 为无词性 `"a free from danger or the risk of harm"`（残缺前导 `a`），与上轮 `harder` 同类；
  - 已标 `reviewed` 的 `prospect`：`vi.` 释义「勘探，有前途」（“有前途”不是动词义项）；`boast` 新增中文「拥有（值得自豪的事物）」但英文释义仍只有 “show off/speaking of yourself in superlatives”；
  - 其他已审词局部问题：`lunar`「[医] 月的，银的」、`productive`「[医] 产出性的」、`employment` 领域行、`bother`/`hijack` 等；已审 `online` 等仍有 `[计]` 行；
  - 新 J05 九书样本：`awful` 缺常用“糟糕的/极坏的”而保留“庄严的，虔敬的”；`coincide` 缺“同时发生”；`devastate` 缺“使震惊/崩溃”；`juncture` 缺“关头/时刻”；`somehow` 缺“以某种方式”；`circular` 缺名词“传单/通告”；`marital` 含“丈夫的”；`whistle` 有“啸啸声”错字。

---

## 七、逐项验收矩阵

### 7.1 用户请求 10 大项对照

| # | 验收大项 | 结论 | 关键依据 |
|---:|---|---|---|
| 1 | Personal Agent Harness 核心架构与自主执行 | **不通过（阻断）** | 基线 177/1393 与 18/18 通过，但独立扩展探针复现 B1/B2/B4 残留及 F3/F4 缺口。 |
| 2 | 真实大模型调用和教学质量 | **未验证（阻断发布）** | 无授权；执行器 5s 超时、回环改写、真实模式失败 exit 0。 |
| 3 | 内置浏览器及数据安全边界 | **通过** | WebView2 `complete=true`、`denied=[]`；`cargo test` 2/2；Beta 离线编译通过；冻结 18 项浏览器对抗全过。 |
| 4 | 课程与备考完整使用体验 | **部分通过** | P123 9/9、PEXAM 13/13、P4PLAN 7/7、Coach 45/45；F4 自然语言与 F6 横幅残留。 |
| 5 | 跨模块组合工具调用 | **部分通过** | P7 11/11、P7TURN2 5/5；F3 执行别名、消歧后续轮与 B1 复用会话残留。 |
| 6 | 英语 Coach 及历史 A1–A5 | **不通过（B3 阻断）** | A1–A4 与 B01–B10 全部通过；但 B3 新增 4 类越界路径，F6 仍有误报。 |
| 7 | 学习词典及历史 A6、A7 | **结构通过 / 内容未达发布（F5）** | A6 全过、A7 台账诚实；28/28 UI 通过；已审词仍错、盲抽多项缺义、悬空标点 69。 |
| 8 | 导航、复习入口和离线缓存 D1/D2 | **通过** | D1 18/18 + EX-D1 3/3；D2 11/11；离线统计 55 文件。 |
| 9 | 所有 P01–P09、J01–J05、Q01–Q10 场景 | **部分通过（见 7.2–7.4）** | 模拟路径大幅改善，但 B1–B5、F3–F7 残留。 |
| 10 | 第一阶段所有独立回归测试 | **通过** | 7 组 77/77；11 组 328/328；前后快照一致。 |

### 7.2 P01–P09 逐项矩阵

| 场景 | 模拟/单元 | 隔离浏览器/桌面 | 真实大模型 | 结论 |
|---|---|---|---|---|
| P01 Harness 核心与授权 | 冻结 18 项 18/18；扩展探针 4/7 失败、审计 10/10 失败 | P123 9/9、P7 11/11 | 未验证（B5） | **不通过（B1/B2/B4 残留）** |
| P02 评测与门禁 | mock 24/24；real 门禁无参/非法 URL exit 2；本地回环探针暴露 5s 超时与 fail-open | — | 未验证 | **不通过（执行器缺陷）** |
| P03 课程与考点改稿/出题 | K3/E4/E6 经对抗与走查通过；旧版保持 | PEXAM 13/13 | 未验证 | **通过（模拟模型）** |
| P04 学习计划创建/改期/取消 | 冻结句、P4PLAN 7/7 通过；自然语言与多课程归属探针失败 | P4PLAN 7/7 | 未验证 | **部分通过（F4 残留）** |
| P05 内置浏览器与权限边界 | 3/3 浏览器对抗通过 | WebView2 `complete=true`、`denied=[]` | 未验证 | **通过（真实模型未测）** |
| P06 网页摘录入笔记/转交 | — | WebView2 `bridgeQuote`、`panelRevoke`、`confirmedNoteService` 均 true | 未验证 | **通过** |
| P07 跨模块组合调用 | 多轮持久化通过；别名/复用会话问题 | P7 11/11、P7TURN2 5/5 | 未验证 | **部分通过（F3/B1 残留）** |
| P08 Coach 集成与转交 | A1–A4 通过；B3 扩展 4 项越界、F6 横幅误报 | B01–B10 45/45 | 未验证 | **不通过（B3 残留）** |
| P09 排版、缩放、公式与键盘 | — | P9 6/6、EX-P09 9/9；提示语换行已修；1024@125% Logo 遮挡仍在 | — | **通过（附 F7 视觉残留）** |

### 7.3 A1–A7 与 D1–D2

| 项目 | 结论 | 证据 |
|---|---|---|
| A1 表达提案/篡改/并发 | **通过** | 18 项中 `ADV-A1-PROPOSE-SAVE`、`ADV-A1-TAMPER-RACE` 通过；B01 9/9。 |
| A2 并发提交与删会话迟到 | **通过** | `ADV-A2-CONCURRENT-GRADE`、B04 通过。 |
| A3 判题矩阵与 pending | **通过（附 F6 横幅）** | `ADV-A3-GRADING-MATRIX`、B03/B09 通过；pending 不入分母、重试仅计一次；UI 错误横幅与历史 quizId 记入 F6。 |
| A4 严格校验与长段回跳 | **通过** | `ADV-A4-STRICT-VALIDATION`、B05 4/4。 |
| A5 重播单句/不改范围/不泄首段 | **不通过（B3 残留）** | B10 合法路径 6/6；但提及/否定“第一段”、基于材料生成、直接 quiz API、control_playback 仍可泄漏。 |
| A6 派生词族误连 | **通过** | 2,280 派生全白名单无悬空；12 反例干净；7 正例存在。 |
| A7 台账诚实性 | **通过（覆盖率不足见 F5）** | `hasRetainedVerified=false`；全库未申报已审。 |
| D1 复习入口双路径 | **通过** | 18/18 + EX-D1 3/3。 |
| D2 生产预览断网升级/回滚 | **通过** | 11/11；损坏版本保留旧代际，有效新版切 `.active`，零外域请求。 |

### 7.4 J01–J05 与 Q01–Q10

| 编号 | 结论 | 说明 |
|---|---|---|
| J01–J04 | **模拟/界面通过；真实模型未验证** | B01 9/9、B02 2/2、B03 12/12、B08 4/4 全部通过。 |
| J05 | **部分通过（F5）** | 九书 36 词新种子盲抽仍发现 `awful`/`coincide`/`devastate`/`juncture`/`somehow`/`circular`/`marital`/`whistle` 等缺义/错译/错字。 |
| Q01 全量审校台账 | **部分完成** | 高频 325/889、词书 412/10,180、全库 0/58,226；台账诚实。 |
| Q02–Q03 结构/哈希/预算/A6 | **通过** | 基础 58,226 / 预算内；扩展 2,144 / 746,036 B；双哈希 0 错配；A6 全过。 |
| Q04–Q07 词典 UI/暗中/缩放/键盘 | **通过（附 F7 视觉）** | `ui-dictionary-report.json` 28/28（干净重跑）；1024@125% Logo 遮挡首卡词头仍在。 |
| Q08–Q10 离线升级/回归/文档 | **通过（附注）** | D2 11/11；离线 55 文件统计；`--out-dir` 有效；无缓存单测空跑与旧证据覆盖记入 F7/流程。 |

---

## 八、最小返工清单（按优先级）

| 优先级 | 负责方向 | 最小修复与验收标准（含反向正例） |
|---|---|---|
| **P0 阻断合并** | Agent 授权（B1/B2/B4） | ① `execSearchNotes`/handoff 白名单不再无条件并入旧 `ctx.session.spaceId`，仅用本轮计算的绑定课程/考试范围；补“会话旧 A、当前 B”运行时用例与真实 UI 复用路径。② 课程写入目的地匹配前排除 `NEG_ANY` 子句，否定动词表与目的地动词表对齐；补「别在数学分析课上做了，帮我存成笔记」「别在数学分析课上改了…」拒绝用例。③ `REPORTED_TASK_RE` 覆盖任意转述主语/被动/前置主语与无时体词变体；把「他说让我帮…」「小明…」「我哥…」「笔记已经转交…了」加入独立对抗，正向「请把这段高数笔记转交英语 Coach 精读」保持允许。 |
| **P0 阻断合并** | Coach 范围保护（B3） | ① 修复 `context-builder` 的 `nthParaMatch` 越界分支，任何段引用都必须与 `hardRange` 求交或直接忽略越界段；对「提及第一段」「不要读第一段」「第一段先不要读」三类初始请求体做断言。② `generate_material(basedOnCurrentMaterial:true)` 按 `playbackScope` 裁剪 `baseMaterial`；③ `generateEnglishCoachQuiz` 显式 `blockRange` 与 `playbackScope` 求交；④ `control_playback` 只允许用户触发或单调并集扩展，禁止模型缩小/重写范围；⑤ 模式切换继承范围；补旧题组/历史卡隔离测试。 |
| **P0 阻断合并/发布** | 测试真实性与评测执行器（B5 前置） | 修复 B1 unbound 假通过测试（直接调用 `executeValidatedTool` 或确保进入 Agent 循环）；真实模式 P01 增加超时（至少 10 分钟或按题配置）、禁止 happy-dom 回环改写误伤真实端点、失败聚合后非零退出、记录 EN1/EN2 指标与 usage；无真实授权时保持门禁拒绝。待用户填写授权后跑真实 24 题并保留脱敏原始结果。 |
| **P1 发布前** | 学习计划与跨课链路（F3/F4） | 为 update/cancel/create 补常见自然语言与多课程显式归属；支持 `titleQuery`/相对日期反推，单任务无选择器不得直接猜中；取消结果持久化卡片；清理子会话授权账本；`findCrossCourseTargets` 复用 `COURSE_ABBREV_ALIASES`；消歧后续轮绑定目标 tool。 |
| **P1 发布前** | 词典（F5） | 修正本轮盲抽确认的 `justify`「难辞其咎」、`instance`「建议/第一时间」、`bother`「迷惑」、`prospect` vi「有前途」、`safer` 残缺 `a free...`、`boast` 英释缺项、J05 `awful`/`coincide`/`devastate`/`juncture`/`somehow`/`circular`/`marital`/`whistle`；统一音标；清理 69 条尾标点/15 组括号/50 条 See-only；修正 `spotCheckedWords` 台账描述；`build-dict.test` 缺缓存时 skip 而非静默通过；继续诚实推进审校覆盖，禁止虚报全库已审。 |
| **P2 体验/发布确认** | F6/F7/工程 | 修复 pending trace 被 `harness` 判为 `invalid-action` 的横幅误报，或把 pending 视为非拒绝执行；为 `quiz_grade` 卡增加 `quizId`；修复 `App.svelte` 窄屏 `.compact-top` 悬浮 Logo 遮挡；决定 Beta 内联密钥改为服务端代理/限额，否则不得对外分发；补齐离线测试真实 mock 与契约导出守护；清理根目录 0 字节文件与未跟踪压缩包；确认 `types.ts` 修改归属并更新旧验收证据覆盖说明。 |

---

## 九、证据目录索引

所有证据位于 [docs/reports/personal-agent-234-acceptance-r2/](docs/reports/personal-agent-234-acceptance-r2/)：

- **快照与汇总**：`snapshot-before.json`、`snapshot-after.json`、`rework-walks-summary.json`、`rework-walks-clean-summary.json`、`walk-orchestrator-summary.json`、`adversarial-results.json`、`extra-adversarial-results.json`、`audit-confirm-results.json`、`d2-independent.json`、`ui-dictionary-report.json`、`results-p234.json`、`results-d1.json`、`results-independent-extra.json`、`results-walk-coach.json`、`eval-mock.json` / `eval-mock.md`
- **日志（`logs/`）**：
  - 基线：`check.log`、`test.log`、`build-prod.log`、`build-beta.log`、`build-secret-scan.log`、`cargo-test.log`、`beta-cargo-check.log`、`webview2-desktop.log`
  - 回归：`phase1-*.log`（7 份）、`phase1-summary.txt`、`walks-phase1.log`
  - 返工走查：`walks-p234.log`、`walks-coach-clean.log`、`walks-dict-ui-clean.log`、`walks-orchestrator.log`、`rework-walks-orchestrator.log`、`rework-walks-clean-orchestrator.log`、`initial-port-mismatch/`（首轮失败保留）
  - 独立探针：`independent-adversarial.log`、`r2-extra-adversarial.log`、`audit-confirm.log`、`eval-mock.log`、`eval-real-gate.log`、`eval-real-invalid-url.log`、`real-mode-local-stub.log`、`real-mode-local-timeout.log`、`local-eval-stub-requests.log`、`local-eval-timeout-stub-requests.log`
  - 词典与 D2：`audit-dict-independent.log`、`d2-independent.log`、`scan-dict-structure.log`、`verify-dict-outdir.log`
  - 审计与 Git：`source-audit-findings.json`、`source-audit-key-findings.txt`、`contract-and-package-diff.txt`、`git-diff-stat.txt`、`git-status-short.txt`
- **词典证据（`dict/`）**：`seeds.txt`、`independent-blind-60.json`、`independent-j05-36.json`、`independent-dict-summary.json`、`fresh-sample-review.txt`、`fixed-words.txt`、`structure-scan-r2.json`、`extra-structure-scan.json`、`build-outdir-check.json`
- **独立脚本（`scripts/`）**：`r2-extra-adversarial.test.ts`、`r2-audit-confirm.test.ts`、`r2-audit-confirm.config.mjs`、`audit-dict-independent.mjs`、`verify-d2-independent.mjs`、`walk-independent-extra.mjs`、`run-all-walks.mjs`、`run-rework-walks.mjs`、`run-rework-walks-clean.mjs`、`local-eval-stub.mjs`、`snapshot.mjs` 等
- **截图**：根目录 `B01–B10`、`P123/PEXAM/PBROWSER/P7/P4PLAN/P9`、`D1/D1BOOK`、`UI-Q04–Q07`（含 `B09-f6-chat-pending.png`、`UI-Q07-125pct-long-word.png`）；`screenshots/` 下 `D2-*`、`EX-*`；阶段一 `W1–W9/WA/WR5` 截图。

---

## 十、已知问题与复验局限

1. **无真实模型结果**：授权段未填写，B5 保留“未验证”；数学证明与英语判题教学质量没有真实模型评测数据，不能以 mock 24/24 替代。
2. **真实模式执行器仅在本地回环 stub 验证机制**：未连接任何真实远程端点（除 2.2 披露的意外 `example.com` 探针）；远程模型的实际 CORS、延迟与教学质量仍待授权后独立评测。
3. **部分源码审计项未端到端复现**：B1 会话复用为构造上下文运行时复现；F3 消歧后续、F4 目标定位/取消卡片持久化、F6 历史 `quizId` 等来自源码审计（已附行号），返工后需补运行时用例。
4. **走查时序抖动**：Coach 与词典 UI 在并发重负载下出现过初始化/点击坐标超时，无并发重跑全部通过；原始失败日志已保留，建议稳定脚本等待字体与布局后再计算坐标。
5. **历史证据已被覆盖**：上一轮 `adversarial-results.json` 不再代表上一轮 8/18 结果；本报告未改动旧目录，但提醒协调者以 r2 证据为准。
6. **快照清洁**：产品源码、配置、词典与既有测试在复验前后字节级一致；所有新增内容仅位于 `docs/reports/personal-agent-234-acceptance-r2/`，未提交、未推送。