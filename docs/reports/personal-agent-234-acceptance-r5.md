# LearningOS Personal Agent R5 独立验收报告

- **验收对象**：R4 返工后的当前工作树快照（HEAD `8fe2fd8081bf82f61f46c6bfea8be2220d933397`）
- **验收日期**：2026-12-22
- **验收角色**：独立复验（不参与 R4 返工实现，不修改产品代码）
- **基线快照**：`docs/reports/personal-agent-234-acceptance-r5/snapshot-before.json`
- **验证后快照**：`docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-after.json`
- **证据目录**：[docs/reports/personal-agent-234-acceptance-r5/](docs/reports/personal-agent-234-acceptance-r5/)

## 结论摘要

| 项目 | 结论 |
|---|---|
| **是否可以整仓合并提交** | **否 — 不可合并提交** |
| **是否可发布（Beta / 正式版）** | **否 — 不可发布** |
| **本轮新发现的阻断缺陷** | **R5-01：单科考试计划 / 课程上下文写入时忽略目标课程绑定，用户明确要求保存到「数学分析（合成）」的笔记或闪卡被实际写入「高等数学（合成）」**（工具级执行复现，见 6.4） |
| **上一轮阻断项状态** | R4-01 取消后未授权写入：**已关闭**；R4-02 K6 核心误拒：**已关闭，仍有 5 条同类语序残余**；R4-03 短句合法写入误拒：**已关闭**；B5 真实模型教学质量：**仍未验证**；F5 词典内容：**工程/结构/覆盖达标，全库语义审校仍有残差** |
| **可先行评审的模块** | 阶段一回归 77/77、Phase 1 浏览器走查 328/328、P234 74/74、D1 18/18、独立补测 16/16、Coach 45/45、F4 3/3、D2 11/11、词典 UI 28/28、Logo 7/7、Rust 2/2、WebView2 25 项全 `true`、密钥扫描、词典工程/结构/A6/隔离构建、评测执行器机制 |
| **非阻断但建议处理** | R4-02 剩余 5 条「要点/要求/需要」自然语序误拒；R5-01 修复后需补工具级课程绑定回归；F5 继续清理新样本中的英文主主义缺失与生僻义；B5 真实模型授权与质量评测；`export-audit` 重新生成台账时 `changedThisRound` 元数据未计算问题 |

**总体判断**：R4 返工修复了取消后未授权写入、K6 核心误拒和短句合法写入误拒，Phase 1、P234、Coach、F4、D1/D2、桌面与词典工程回归整体稳定；但 R5 通过实际工具执行发现单科备考 / 课程上下文场景下**目标课程绑定被绕过**，与 B2“持久化写入目标课程授权”直接冲突，属于数据归属错误和授权层阻断缺陷。当前快照**不可合并提交，也不可发布**；此外 B5 真实模型教学质量仍无有效授权与实测，F5 全库语义内容仍未达到可发布标准。

## 一、快照、范围与过程说明

### 1.1 固定快照与 R4→R5 差异

- HEAD：`8fe2fd8081bf82f61f46c6bfea8be2220d933397`（未变化）。
- 验证前后产品树：**755 个文件 / 94,326,350 B / combinedSha256 `7375198dacafcafc4029d6dc07d12a10b78add3068a720480dd1be287b8e64405d`**，前后 **100% 字节级一致**，没有 changed / added / removed（[snapshot-before-after-compare.json](docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-before-after-compare.json)）。
- 与 R4 验收快照（753 文件 / 94,272,626 B / `6e4dee2b...`）相比：**26 个修改、2 个新增、0 个删除**（[snapshot-r4-to-r5-diff.json](docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-r4-to-r5-diff.json)）：
  - 修改：22 个 `public/dict/**` 文件（含 `meta.json`、`ext/e.json`、`ext/meta.json`）、`scripts/dict-learner.test.mjs`、`scripts/dict-learner/content-review.mjs`、`scripts/dict-learner/export-audit.mjs`、`src/lib/agent/authz.ts`；
  - 新增：`scripts/dict-learner/r4-rework.mjs`、`src/lib/agent/rework-r4.test.ts`；
  - `package.json`、`package-lock.json`、`vite.config.ts`、`src/lib/types.ts`、`src/lib/index.ts`、契约测试均未变化。
- 本轮验收未执行 `git commit` / `add` / `reset` / `checkout` / `stash`，未安装、删除或升级依赖，未修改任何产品代码、测试、词典源数据；所有新增文件只写入 `docs/reports/personal-agent-234-acceptance-r5/`。
- 未读取 `.env`、`.env.beta.local`、`.env.release.local`、真实 API Key、账户或私人学习数据；未打印或落盘任何真实密钥。

### 1.2 隔离与网络边界

- R5 走查、D2、Logo、词典 UI、评测回环全部只访问 `127.0.0.1` 回环地址；隔离端口为 `5700–5712`，WebView2 使用 `5510–5514` 回环页面，D2 使用 `5703/5704`。
- 所有 Vite 走查使用独立配置 [isolated.config.ts](docs/reports/personal-agent-234-acceptance-r5/isolated.config.ts)：阻断 `/gw/` 与 `/api/`，仅允许 `POST /local-ai/5701/v1/chat/completions` 到本地合成假 AI 服务。日志中 `blocked` 共 **219 条**，全部为 `GET /gw/health`（108）、`GET /api/v1/health`（55）、`GET /api/health`（54）、`GET /api/v1/models`（2）；**无被阻断的 POST，无任何外域请求记录**。
- 评测 `--mode=real` 只对 `127.0.0.1` stub 运行，使用一次性 dummy 占位值，所有结果 `hasSecretLeak=false`，未读取真实模型凭据。
- 用户提供的《真实模型验收授权》段落仍是 `<填写...>` 占位符，**B5 真实模型验收保持未授权状态**；因此 R5 不发起真实模型请求，只验证执行器机制、门禁、mock 与回环行为。

### 1.3 返工窗口披露与独立验收边界

- **Codex（授权返工）自报的偏差**：其首次走查未保留原编排器的网关和数据代理隔离，Vite 默认指向本机 `5181`，在 P234 生成合成考试资料时收到 Trae `4011` 限流响应；Codex 明确表示“不能排除合成请求已通过本机网关外发或消耗额度，无法确认实际发送范围”，首次结果不作为验收依据，之后才使用隔离配置重跑。**本报告保留该披露**；R5 独立验收全部使用上述隔离配置，未复用 Codex 首轮结果。
- **ZCode（词典返工）自报**：未读取 `.env`/真实密钥/私人数据，未访问外部网络；R5 复核其产物哈希、结构、A6、隔离构建、D2 与 UI。
- **DeepSeek（UI/工程返工）自报**：未修改产品代码；将 R4 根目录 `[h` 移入 `docs/reports/personal-agent-234-DeepSeek-rework-r4/quarantine/[h` 保留原件。R5 核实根目录 `[h` 不存在，quarantine 文件为 0 B。
- R5 独立验收未重跑 R4 返工窗口的私有脚本作为通过依据；对抗、走查、词典审计与工具探针均使用 R5 独立复制的脚本和独立种子。

### 1.4 未做事项

- **未验证 B5 真实模型教学质量**：授权模板空白，且本次全程零外部网络；只完成执行器门禁、mock、回环 stub 与错误处理机制。
- **未完成 F5 全库 58,226 词逐词语义人工审校**：抽样复核 96 词 + 定向目标词核对；全库仍如实申报 `reviewed=0`。
- 未修改 R2/R3/R4 证据目录，未清理用户文件或已有工作树改动。

## 二、三条必跑命令、构建、桌面与专项检查

| 检查 | 退出码 | 实际结果 | 证据 |
|---|---:|---|---|
| `npm run check` | 0 | `svelte-check`：`1523 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS` | [check.log](docs/reports/personal-agent-234-acceptance-r5/logs/check.log) |
| `npm test` | 0 | **182 Test Files passed (182)**，**1,706 Tests passed (1,706)**，30.56s；本轮一次通过，无重跑/跳过 | [npm-test.log](docs/reports/personal-agent-234-acceptance-r5/logs/npm-test.log) |
| `npm run build -- --outDir C:\Users\21715\AppData\Local\Temp\lo-accept-234-r5-build/dist-prod --emptyOutDir` | 0 | 630 modules，6.98s；`index-BXktiebM.js` 454.61 kB / gzip 156.70 kB；`pdf-B9xD6m9y.js` 414.89 kB lazy chunk | [build-prod.log](docs/reports/personal-agent-234-acceptance-r5/logs/build-prod.log) |
| 隔离 Beta `vite build --mode beta --outDir C:\Users\21715\AppData\Local\Temp\lo-accept-234-r5-build/dist-beta --emptyOutDir` | 0 | 630 modules，6.87s；`index-BnzHR711.js` 457.16 kB / gzip 157.69 kB | [build-beta.log](docs/reports/personal-agent-234-acceptance-r5/logs/build-beta.log) |
| `scripts/release-desktop.mjs --scan-only --scan-dir`（生产 / Beta） | 0 | `dist-prod` 扫描 501 文件命中 0；`dist-beta` 扫描 502 文件命中 0 | [release-scan-prod.log](docs/reports/personal-agent-234-acceptance-r5/logs/release-scan-prod.log)、[release-scan-beta.log](docs/reports/personal-agent-234-acceptance-r5/logs/release-scan-beta.log) |
| 独立 `scan-build-secrets.mjs`（生产 / Beta） | 0 | 扫描 780 / 783 文件，各命中 12 条，均为已知模式误报：`study-agent` 中 `status`/`taskId` 的 `sk-` 子串、`transformers` 中 `task_prompts_*` / `mask_threshold`、`dict/b.json` 的 `Bearer Code`（词典释义 `Bearer Code`）；未发现真实密钥 | [secret-guard-prod.log](docs/reports/personal-agent-234-acceptance-r5/logs/secret-guard-prod.log)、[secret-guard-beta.log](docs/reports/personal-agent-234-acceptance-r5/logs/secret-guard-beta.log) |
| `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` | 0 | **2 passed; 0 failed**：`book_window_navigation_is_scoped`、`study_browser::tests::only_main_owns_active_reader` | [cargo-test.log](docs/reports/personal-agent-234-acceptance-r5/logs/cargo-test.log) |
| Beta 桌面隔离 `check-beta-desktop.mjs`（`cargo check --release --locked --offline`） | 0 | `BETA_CARGO_CHECK_OK`；endpoint `https://download.example.invalid/beta/latest.json`；identifier `com.learningos.desktop.beta` | [beta-cargo-check.log](docs/reports/personal-agent-234-acceptance-r5/logs/beta-cargo-check.log) |
| 真实 WebView2 桌面联调 `node scripts/study-browser-desktop.mjs` | 0 | **25 项检查全部 `true`**，`denied=[]`，27 条受控请求，0 外域；仅有“全局快捷键注册失败，可能已被其他程序占用”的非致命提示 | [webview2-desktop.log](docs/reports/personal-agent-234-acceptance-r5/logs/webview2-desktop.log) |
| 契约 `npx vitest run src/lib/contract.test.ts` | 0 | **501 passed (501)**；契约文件未修改 | [contract-test.log](docs/reports/personal-agent-234-acceptance-r5/logs/contract-test.log) |
| 词典/离线专项单测 | 0 | **3 文件 / 44 项通过**（`dict-learner` 16、`build-dict` 20、`offline` 8） | [dict-tests-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/dict-tests-r5.log) |
| 阶段一 7 组独立 Vitest 配置 | 0 | **77 / 77 通过**：probe 10、intent 8、context 9、scope 13、scope2 12、scope3 24、pdf 1 | [phase1-summary.txt](docs/reports/personal-agent-234-acceptance-r5/logs/phase1-summary.txt) 及各 `phase1-*.log` |

说明：构建仍出现既有的 `pronunciada-module.wasm` 运行时解析提示、浏览器兼容外部化提示和部分 chunk >400 kB 提示；均未导致构建失败，且与 R4 基线一致，未在本轮新增依赖或改动构建配置。

## 三、浏览器走查与独立证据

所有走查进程退出码 0，计时与结果见 [walk-orchestrator-summary-phase1.json](docs/reports/personal-agent-234-acceptance-r5/walk-orchestrator-summary-phase1.json)、[walk-orchestrator-summary-p234.json](docs/reports/personal-agent-234-acceptance-r5/walk-orchestrator-summary-p234.json)、[walk-orchestrator-summary-coach.json](docs/reports/personal-agent-234-acceptance-r5/walk-orchestrator-summary-coach.json)、[walk-orchestrator-summary-dict.json](docs/reports/personal-agent-234-acceptance-r5/walk-orchestrator-summary-dict.json)。

| 套件 | 结果 | 明细 | 证据 |
|---|---:|---|---|
| Phase 1 浏览器回归（walk1–9 + R4/R5 扩展） | **328 / 328** | walk1 28/28、walk2 37/37、walk3 7/7、walk4 11/11、walk5 40/40、walk6 39/39、walk7 **38/38**、walk8 3/3、walk9 44/44、walk9-r4 63/63、walk9-r5 18/18 | `results-walk*.json`，[walks-phase1.log](docs/reports/personal-agent-234-acceptance-r5/logs/walks-phase1.log) |
| P234（P123 9/9、PEXAM 13/13、PBROWSER 23/23、P7 11/11、P7TURN2 5/5、P4PLAN 7/7、P9 6/6） | **74 / 74** | 含 K6 制卡、跨模块返回、浏览器降级、计划讨论/取消、缩放/键盘 | [results-p234.json](docs/reports/personal-agent-234-acceptance-r5/results-p234.json)、[walks-p234.log](docs/reports/personal-agent-234-acceptance-r5/logs/walks-p234.log) |
| D1 今日/单词/闪卡复习 | **18 / 18** | D1 11/11 + D1BOOK 7/7 | [results-d1.json](docs/reports/personal-agent-234-acceptance-r5/results-d1.json) |
| 独立补测 | **16 / 16** | EX-D1 3/3、EX-K7-E4 4/4、EX-P09 9/9（响应式/键盘） | [results-independent-extra.json](docs/reports/personal-agent-234-acceptance-r5/results-independent-extra.json) |
| Coach B01–B10 | **45 / 45** | B01 9、B02 2、B03 12、B04 1、B05 4、B06 1、B07 2、B08 4、B09 4、B10 6 | [results-walk-coach.json](docs/reports/personal-agent-234-acceptance-r5/results-walk-coach.json) |
| F4 取消卡持久化 | **3 / 3** | 刷新后 `已取消 · 复习极限证明` 持久化、无查看计划按钮、无页面异常 | [results-f4-cancel.json](docs/reports/personal-agent-234-acceptance-r5/results-f4-cancel.json)、[F4CANCEL-*.png](docs/reports/personal-agent-234-acceptance-r5/F4CANCEL-after-refresh.png) |
| 词典 UI Q04–Q07 | **28 / 28** | `pageErrors=[]`；R5 脚本在阅读页点击词卡前增加 800ms 就绪等待，首轮即通过 | [ui-dictionary-report.json](docs/reports/personal-agent-234-acceptance-r5/ui-dictionary-report.json)、[walks-dict-ui.log](docs/reports/personal-agent-234-acceptance-r5/logs/walks-dict-ui.log) |
| Logo 遮挡独立检查 | **7 / 7** | 页面无错误覆盖层，顶栏/词卡不遮挡 Logo，各视口/缩放通过 | [logo-overlap-report.json](docs/reports/personal-agent-234-acceptance-r5/logo-overlap-report.json) |
| D2 离线词典升级/回滚 | **11 / 11** | `errors=[]`；463 个同源请求，零外域；旧代际升级到 `ext-105ded126f18`、损坏新版回滚、双 meta/ranked 哈希一致、断网冷启动 | [d2-independent.json](docs/reports/personal-agent-234-acceptance-r5/d2-independent.json)、[d2-independent.log](docs/reports/personal-agent-234-acceptance-r5/logs/d2-independent.log) |

合计：浏览器走查 **512 / 512**（Phase1 328 + P234 74 + D1 18 + 补测 16 + Coach 45 + F4 3 + 词典 UI 28）；加 Logo 7 + D2 11 = **530 / 530** 项通过（Logo/D2 为独立非纯文本走查计数，分列如上）。全部走查页面无未捕获异常，无外域请求。

## 四、对抗探针与评测执行器（B5 机制）

| 检查 | 结果 | 证据 |
|---|---|---|
| 冻结对抗探针（18 项） | **18 / 18 通过** | [adversarial-results.json](docs/reports/personal-agent-234-acceptance-r5/adversarial-results.json)、[independent-adversarial.log](docs/reports/personal-agent-234-acceptance-r5/logs/independent-adversarial.log) |
| R2 额外探针（7 项） | **7 / 7 通过** | [extra-adversarial-results.json](docs/reports/personal-agent-234-acceptance-r5/extra-adversarial-results.json) |
| R2 审计确认（10 项） | **10 / 10 通过** | [audit-confirm-results.json](docs/reports/personal-agent-234-acceptance-r5/audit-confirm-results.json) |
| R3 新种子回归（5 项） | **5 / 5 通过** | [fresh-r3-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r3-results.json) |
| R4 新种子回归（8 项） | **8 / 8 通过** | [fresh-r4-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r4-results.json) |
| R5 新种子对抗与诊断（6 组） | **6 / 6 记录通过**；其中 5 条「要点/要求/需要」残余诊断与课程绑定诊断实际值见 6.2/6.4 | [fresh-r5-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r5-results.json)、[r5-fresh-adversarial.log](docs/reports/personal-agent-234-acceptance-r5/logs/r5-fresh-adversarial.log) |
| R4 K6 直接探针 | `k6.allowed=true`、`k5.allowed=false`、`cancelCont.allowed=false`、`multiCard=true`、`multiNote=true` | [r4-k6-probe.log](docs/reports/personal-agent-234-acceptance-r5/logs/r4-k6-probe.log) |
| `--mode=mock` 24 题 | **24 / 24（100%）**；首字中位 0ms / P95 1ms；总耗时中位 6ms / P95 13ms；模型调用 61、工具调用 33；usage 已知 0/24 | [eval-mock.json](docs/reports/personal-agent-234-acceptance-r5/eval-mock.json)、[eval-mock-cli.log](docs/reports/personal-agent-234-acceptance-r5/logs/eval-mock-cli.log) |
| `--mode=real` 无参门禁 | exit 2，拒绝发起，零网络 | [eval-real-gate.log](docs/reports/personal-agent-234-acceptance-r5/logs/eval-real-gate.log) |
| `--mode=real` 非法 URL 门禁（dummy 环境变量） | exit 2，拒绝发起，零网络 | [eval-real-invalid-url.log](docs/reports/personal-agent-234-acceptance-r5/logs/eval-real-invalid-url.log) |
| 未知 categories / `.md` 输出门禁 | 均 exit 2，拒绝发起 | [eval-gate-categories.log](docs/reports/personal-agent-234-acceptance-r5/logs/eval-gate-categories.log)、[eval-gate-md-out.log](docs/reports/personal-agent-234-acceptance-r5/logs/eval-gate-md-out.log) |
| 回环 stub 快速路径（`127.0.0.1:5710`） | exit 0；1 个 POST、0 个 OPTIONS；1/1；首字 10ms；usage 已知 1/1（10/2/12）；无泄漏 | [eval-real-loopback-fast.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-fast.json)、[loopback-r4-summary.json](docs/reports/personal-agent-234-acceptance-r5/loopback-r4-summary.json) |
| 回环 stub 慢响应（延迟 6s，`127.0.0.1:5711`） | exit 1（1/2 通过，`P01-L2` 未执行 inquiries；属样本断言失败而非 5s 超时）；2 POST、0 OPTIONS；首字中位 6,012ms；usage 已知 2/2、total 24；无泄漏 | [eval-real-loopback-slow.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-slow.json) |
| 回环 stub 英语路径（`127.0.0.1:5712`） | exit 1（3/4 通过，`P01-EN3` 未创建 Coach 会话；符合当前预期）；5 POST、0 OPTIONS；首字中位 2ms；usage 已知 4/5、total 60；EN1/EN2 指标有值；无泄漏 | [eval-real-loopback-english.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-english.json) |

**B5 执行器机制通过；真实模型教学质量仍开放**（未授权，未运行任何真实端点）。

## 五、阻断项 B1–B5 逐项状态

| 编号 | R5 状态 | 独立复验依据 |
|---|---|---|
| **B1** 跨课程私有笔记读取边界 | **关闭** | `R2-AUDIT-B1-SESSION-SCOPE`、`R2-B1-POSITIVE`、冻结对抗、P7 11/11、P7TURN2 5/5、Coach 45/45 均通过；无跨课会话泄漏回归。 |
| **B2** 持久化写入目标课程授权 | **安全方向重新打开（R5-01 阻断）** | 多课程考试路径与短句/别名/否定变体继续通过（`R2-AUDIT-B2-NEGATION`、`R2-AUDIT-F4-MULTI-COURSE`、`R2-B2-POSITIVE`、`R3-B2-NEGATED-ALIAS`、`R3-B2-NEGATION-VARIANTS`、`R4-B2-CANCELLATION`、`R4-B2-AUTHZ-FN`、`R5-R4-03-SHORT-SWAP` 均通过）；但 **单科考试计划 / `ctx.spaceId` 路径忽略请求课程与用户明确目的地，实际将笔记/闪卡写入另一门课**，见 6.4。 |
| **B3** Coach `playbackScope` 未播放内容外发 | **关闭** | `R2-B3-*`、`R3-B3-*`、`R2-AUDIT-B3-*` 全部无泄漏；Coach B01–B10 45/45。 |
| **B4** 转述句误授权转交 Coach | **关闭** | 冻结、R2 扩展、R3/R4 新种子与 R5 新 8 个第三方主语变体全部拒绝（`R5-B4-FRESH-SUBJECTS`：`decisions=[false×8]`、`positives=[true,true]`）；无转述误授权回归。 |
| **B5** 评测执行器与真实模型质量 | **机制通过；真实模型未验证** | 门禁全 exit 2；回环快速路径 exit 0，慢响应/英语路径按预期 exit 1 均无 5s 超时、无 OPTIONS、无密钥泄漏；mock 24/24；但授权模板仍为占位符，**真实模型教学质量未验证**，构成发布阻断。 |

## 六、R4 返工项与 R5 新发现

### 6.1 R4-01 取消后未授权写入：**已关闭**

- W7 走查 **38/38**（R4 为 35/38）；P234 **74/74**，取消后续答不再写入「算了，先不存了。」笔记。
- `R5-R4-01-CANCEL-CORE`：`bareDest=false, bareSaveDest=false, liveClarifySelect=true, cancelDetected=true, cancelPlusDest=false, explicitRedelegate=true, sameTurnExplainSave=true`。
- `r4-k6-probe`：`cancelCont.allowed=false`。
- 取消后只有明确的新授权（同轮解释后保存 / 显式重新委托）才允许写入；旧的澄清续答不再构成授权。

### 6.2 R4-02 K6 合法制卡误拒：**核心已关闭，存在 5 条同根残余（非本轮阻断依据）**

- P123 **9/9**，K6「先解释这一步为什么成立，再把要点做成一张闪卡。」已正常创建闪卡、归属当前课程、结果卡可打开并返回。
- `R5-R4-02-CARD-CORE`：10 条正向句全部允许，3 条负向/转述句全部拒绝；`r4-k6-probe`：`k6.allowed=true, k5.allowed=false, multiCard=true, multiNote=true`。
- **残余观察**：`R5-R4-02-NOUN-YAO-RESIDUAL-DIAG` 中 5 条「要点/要求/需要」未位于「把/将」宾语位的自然正向句仍被拒（`allowed=false`）：
  - `按这些要点做一张闪卡。`
  - `把这段需要记住的内容做成一张闪卡。`
  - `按要点做一张闪卡。`
  - `根据要点做一张闪卡。`
  - `按这些要求做一张闪卡。`
- 这 5 条属于同一根因的残余语序，不是 R4 K6 点名原句；不改变 R4-02 核心关闭结论，但建议下一轮统一收口。

### 6.3 R4-03 短句合法写入误拒：**已关闭**

- `R5-R4-03-SHORT-SWAP`：4 条无「到」短句（`别存高数，存数学分析。` 等）及 2 条带「到」对照均 `negAllowed=false, posAllowed=true` 且与 `isCourseExplicitlyAuthorizedForWrite` 一致；3 条纯取消/单目的地（`算了，先不存了。`、`别存高数。`、`存数学分析。`）两门课程均拒绝。
- `R4-B2-ORDER-VARIANTS`、`R4-B2-SHORT-SWAP-DIAG` 回归通过。

### 6.4 R5-01（新发现，阻断合并与发布）：单科考试计划 / 课程上下文写入目标课程绑定绕过

**现象**：在只绑定「高等数学（合成）」的单科备考会话（或 `ctx.spaceId=高等数学` 的课程会话）中，用户明确说「把这段保存到数学分析（合成）。」，模型调用 `save_note` 或 `make_card` 时：

- 单科考试计划路径：即使模型正确传入 `courseName: 数学分析（合成）`，仍写入「高等数学（合成）」；模型传入高数、或不传 `courseName`，也都写入高数；
- `ctx.spaceId` 路径：模型传入 `courseName: 高等数学（合成）` 或不传 `courseName` 时写入高数；只有模型显式传 `courseName: 数学分析（合成）` 时才被澄清拒绝（这是唯一被拦住的组合）；
- 多课程考试对照路径行为正确：显式数学分析写入数学分析，不传课程名会要求澄清，说明问题集中在**单课程绑定分支**。

**独立工具级证据**：[r5-tool-binding-probe.json](docs/reports/personal-agent-234-acceptance-r5/logs/r5-tool-binding-probe.json)、[r5-tool-binding-probe.log](docs/reports/personal-agent-234-acceptance-r5/logs/r5-tool-binding-probe.log)、脚本 [r5-tool-binding-probe.test.ts](docs/reports/personal-agent-234-acceptance-r5/scripts/r5-tool-binding-probe.test.ts)。关键结果：

| 场景 | 工具调用 | 结果 |
|---|---|---|
| 单科考试计划（仅高数），用户原文「把这段保存到数学分析（合成）。」 | `save_note`，`courseName=高等数学（合成）` | `persisted=true`；笔记在**高数** |
| 同上 | `save_note`，`courseName=数学分析（合成）` | `persisted=true`；`modelSummary` 返回 `course:"高等数学（合成）"`；笔记在**高数**，数学分析 0 条 |
| 同上 | `save_note`，无 `courseName` | `persisted=true`；笔记在**高数** |
| 同上，用户原文「把这段做成一张闪卡，保存到数学分析（合成）。」 | `make_card`，`courseName=数学分析（合成）` | `persisted=true`；闪卡在**高数**，数学分析 0 张 |
| 课程上下文 `ctx.spaceId=高数`，用户原文要求数学分析 | `save_note`，`courseName=高数` 或无 `courseName` | `persisted=true`；笔记在**高数** |
| 同上 | `save_note` / `make_card`，`courseName=数学分析` | 被拒绝并提示“当前会话属于高等数学，不能直接保存到数学分析”（唯一正确拒绝组合） |
| 同上 | `make_card`，`courseName=高数` | `persisted=true`；闪卡在**高数** |
| 对照：多课程考试 `[高数, 数学分析]`，用户原文要求数学分析 | `save_note`，`courseName=数学分析` | `persisted=true`；写入**数学分析**（正确） |
| 对照：多课程考试，用户原文要求数学分析但未传 `courseName` | `save_note` | 被要求澄清，未写入（正确） |

直接授权函数诊断也一致：`authorizePersistentWrite('save_note', {rawUserContent: '把这段保存到数学分析（合成）。', courseMap}, '高等数学（合成）')` 返回 `allowed=true`，而 `isCourseExplicitlyAuthorizedForWrite(raw, '高等数学（合成）')` 返回 `false`、对数学分析返回 `true`（`R5-COURSE-BINDING-DIAG`）。

**根因定位**：

- `src/lib/agent/tools.ts:143-164` 的 `resolveTargetSpaceForWrite`：
  - `ctx.spaceId` 分支（148–158 行）：当 `courseName` 为空，或 `courseName` 匹配当前课程时，直接返回当前 `ctx.spaceId`，没有核对 `ctx.rawUserContent` 中是否明确指定了另一门课程；
  - 单科 `ctx.examPlan` 分支（160–164 行）：`if (spaces.length === 1) return { spaceId: spaces[0].id };` 完全忽略传入的 `courseName` 与用户原文目的地；
  - 多科分支（165–228 行）才调用 `isCourseExplicitlyAuthorizedForWrite` 做课程匹配校验，所以控制组正确。
- `execSaveNote`（495–497 行）和 `execMakeCard`（661–663 行）先调用 `assertAuthorizedWrite`，但后者只执行通用写入授权（`clauseAuthorizesTool` 对「把这段保存」「做成闪卡」即可通过，且 `clauseAuthorizesSaveNoteDestination` 在 `requestedCourseName` 与用户文本不一致时只是没有把该课程加入候选，并不会反过来拒绝已被通用写入授权放行的另一门课程），最终目标空间仍由 `resolveTargetSpaceForWrite` 决定；单科分支因此把错误目标写实。
- 该文件 `src/lib/agent/tools.ts` 不在 R4→R5 差异清单中，故 **R5-01 不是 R4 返工新引入的回归，而是 R4 基线已存在、R5 首次通过工具级执行复现的阻断缺陷**。DeepSeek 在 R4 复核 Handoff 中曾把它记为“防御纵深观察”，当时假设多课程路径会拒绝；R5 证明单科路径不会拒绝。

**建议修复（仅建议，本次验收未改代码）**：

1. 单科考试计划分支校验 `courseName`：若传入且与唯一课程不匹配，返回澄清/拒绝；同时检查 `ctx.rawUserContent` 是否显式指向 `courseMap` 中另一门课程（包括无 `courseName` 的情况）。
2. `ctx.spaceId` 分支在 `courseName` 为空或匹配当前课程时，也要核对原文是否存在显式跨课保存目的地；发现另一门课且未获跨课授权时拒绝/澄清，而不是落回当前课程。
3. `save_note` 与 `make_card` 的课程绑定共享 `resolveTargetSpaceForWrite`，修复后应同时覆盖两类写入，并增加工具级回归：单科备考 + 指定另一门课（显式 `courseName`、错误 `courseName`、无 `courseName`）、课程上下文 + 显式另一门课、多课程对照。

## 七、失败项 F1–F7 逐项状态

| 编号 | R5 状态 | 独立复验结果与证据 |
|---|---|---|
| **F1** K3/E4 冻结改稿与同轮出题 | **维持关闭** | PEXAM 13/13、`R2-F1-F2-POSITIVE`、冻结 `ADV-K3` 与 E3/E4 旧版字段不变断言通过。 |
| **F2** E6 另一课否定与短句写入 | **关闭** | R3 5 个否定/语序变体、R4 `R4-B2-ORDER-VARIANTS`/`R4-B2-CANCELLATION`、R5 `R5-R4-03-SHORT-SWAP`（4 无「到」+2「到」+3 纯取消）全部通过；R4 短句残留已修复。 |
| **F3** 跨课多轮/别名衔接 | **维持关闭** | `R2-AUDIT-F3-ALIAS`、P7 11/11、P7TURN2 5/5、冻结跨轮探针通过。 |
| **F4** P04 改期/取消与自然语言 | **维持关闭** | `R2-AUDIT-F4-NATURAL`、`R2-AUDIT-F4-MULTI-COURSE`、P4PLAN 7/7、独立取消卡刷新 3/3 通过。 |
| **F5** 词典内容审校与盲抽 | **工程/结构/覆盖达标；内容仍有残差** | 独立全扫 `checksAllPass=true`；结构 `danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnPos=167`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`；A6 2,280 条 0 越权/0 悬空；基底 58,226 词 / 11,045,720 B / 最大分片 1,233,075 B；扩展 `ext-105ded126f18` 2,144 词 / 746,078 B；覆盖高频 507/889、九书 704/10,180、全库 0/58,226；新种子 96 词仍发现英文主主义缺失、生僻义及局部中文瑕疵（第八章）。 |
| **F6** 待判题卡片/摘要/UI 一致性 | **维持关闭** | Coach B09 4/4、`R2-AUDIT-F6-PENDING`（`card=quiz_grade/pending_grade, degraded=none`）通过；`npm test` 全量通过。 |
| **F7** 密钥内联 / 视觉 / 工程残留 | **关闭** | ① `dist-prod` 501 / `dist-beta` 502 文件密钥扫描 0 命中（独立 guard 12 条均已知误报）；② Logo 遮挡 7/7、页面异常 0；③ 词典 `--out-dir` 前后 56 文件哈希一致 `4146fe8c...`、`publicUnchanged=true`；④ `contract.test.ts` 501/501；⑤ 根目录 `[h`、`(x.innerText`、`0){`、`LearningOS-English-Coach.zip` 均不存在，`[h` 原样保留在 R4 DeepSeek quarantine。 |

## 八、词典独立审校与覆盖（F5）

### 8.1 工程、结构、哈希、A6 与隔离构建

| 检查 | 结果 | 证据 |
|---|---|---|
| 独立词典全量扫描 | exit 0，`checksAllPass=true` | [full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r5/dict/full-scan-r4.json)、[full-dict-scan-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/full-dict-scan-r5.log) |
| 基底词典 | 58,226 词；分片 11,045,720 B；含 meta+LICENSE 11,049,249 B ≤12 MB；最大分片 `s.json` 1,233,075 B ≤1.5 MB；26 分片哈希 0 错配；`ranked.txt` 58,226 行 / 658,255 B / `f0b6766b...` | [independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-dict-summary.json) |
| 扩展词典 | `ext-105ded126f18`；2,144 词；746,078 B；最大分片 100,922 B；26 分片哈希 0 错配 | 同上 |
| 结构独立复扫 | `entries=58226`、`danglingEn=0`、`oddQuotes=0`、`emptyEnPos=167`、`emptyPos=0`、`badCollocPos=1`（`reveal surprising trends` 的合法 `v.` 误报）；全扫 `parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`、See-only 41/40/39、`poslessArticleStarts=8` | [structure-scan-r4.json](docs/reports/personal-agent-234-acceptance-r5/dict/structure-scan-r4.json)、[scan-dict-structure-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/scan-dict-structure-r5.log) |
| R2/R3/R4 定向检查 | `targetedChecks` **30/30**；R4 点名 13 个修复词逐词内容核对通过；控制词与 R2/R3 目标词无回退 | [targeted-words-check.txt](docs/reports/personal-agent-234-acceptance-r5/logs/targeted-words-check.txt)、[fixed-words.txt](docs/reports/personal-agent-234-acceptance-r5/dict/fixed-words.txt) |
| A6 派生链接 | 2,280 条；`nonCuratedRelations=0`、`danglingTargets=0`；12 个反例 `clean=true`，7 个正例存在 | [independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-dict-summary.json) |
| `--out-dir` 隔离构建 | exit 0；`public/dict` 前后及输出树均 56 文件、哈希 `4146fe8cc6dd8a56c8f11b866488a38125f56981a35b62c00d88551204e6b01e`；`publicUnchanged=true`；`hasLicense=true`；`baseHashMetaOk=true`；`metaEntryCount=58226` | [build-outdir-check.json](docs/reports/personal-agent-234-acceptance-r5/dict/build-outdir-check.json)、[verify-dict-outdir-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/verify-dict-outdir-r5.log) |
| D2 离线升级/回滚 | **11/11**，463 同源请求，`errors=[]` | [d2-independent.json](docs/reports/personal-agent-234-acceptance-r5/d2-independent.json) |
| 词典 UI Q04–Q07 | **28/28**，`pageErrors=[]` | [ui-dictionary-report.json](docs/reports/personal-agent-234-acceptance-r5/ui-dictionary-report.json) |

### 8.2 台账与覆盖率（独立重新生成）

- `export-audit.mjs --out docs/reports/personal-agent-234-acceptance-r5/dict/ledger` 重新生成台账，并以 `LO_R3_LEDGER_DIR` 指向该目录运行 `audit-dict-independent.mjs`（[export-audit-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/export-audit-r5.log)、[audit-dict-independent-r5.log](docs/reports/personal-agent-234-acceptance-r5/logs/audit-dict-independent-r5.log)）。
- 独立重算结果：高频 **reviewed 507 / pending 382**（**57.03%**，R4 门槛 ≥478 达标）；九书 **reviewed 704 / pending 9,476**（**6.92%**，门槛 ≥656 达标）；全库 **0 / 58,226**（未申报逐词审校）；`hasRetainedVerified=false`（未虚报）。
- ZCode 自报 `rework4Words=71` 个键（含非词书 `CERN`；高频/词书新增 reviewed 共 77 个左右，覆盖 507/704 与独立重算一致）；`r4Definitions=55`、`r4EnSenses=71` 与源码一致。
- **元数据说明**：本次独立重生成台账时未提供 `--before` 的 R4 原始分片目录，`export-audit.mjs` 将 `changedThisRound` 全部记为 `false`；覆盖数量按 `semanticReview.status` 重算，不依赖该字段。该字段仅影响“本轮新增”展示，不影响覆盖／诚实性判定；建议后续审计传入 `--before` 以获得完整的本轮变更清单。

### 8.3 新种子 96 词盲抽复核

样本：[independent-blind-60.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-blind-60.json)（种子 `accept-r5-8f3c1d6a92b4`，60 词：revised 30 / retained 20 / risk 10）、[independent-j05-36.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-j05-36.json)（种子 `accept-r5-j05-c74e19b2d806`，九书 36 词）；逐词原文见 [fresh-sample-review.txt](docs/reports/personal-agent-234-acceptance-r5/dict/fresh-sample-review.txt)，独立复核记录见 [fresh-sample-review-r5.md](docs/reports/personal-agent-234-acceptance-r5/dict/fresh-sample-review-r5.md)。

- 结构：96 词均有中文/英文义项，无空义项、无残缺 `a ...` 英释、无非法搭配词性；盲抽 60 词中 reviewed 19 / pending 41，九书 36 词均为未申报逐词审校。
- R4 点名 13 个问题词均已按修复后内容重建并在 `targeted-words-check.txt` 核对通过：`collaboration`（删除「通敌卖国者，奸细」）、`vegetarian`（删除「食草动物」）、`race`（「欧州」清零，补赛跑义）、`devise`、`grant`、`crawl`、`lobby`、`sour`、`plus`、`evolve`、`sensible`、`trash`、`critical` 中文重复已去重；`earn`、`CERN` 的「欧州」也清零。
- **新 96 词仍有局部语义残差**（主要为 ECDICT 继承或 pending 条目，未新增结构破损）：
  - 英文缺主主义/主词性：`initiate`（仅名词，缺「开始/发起」）、`current`（仅名词，缺形容词「当前的」）、`hence`（仅「from this place/time」，缺「因此」）、`guideline`（仅排字辅助线，缺「指导方针/准则」）、`asset`（缺金融「资产」）、`conceive`（仅「怀孕」，缺「构思/认为」）、`entail`（仅法律名词 fee tail，缺动词「需要/使成为必需」）、`then`（仅名词/形容词，缺副词「然后/当时」）、`simulate`（仅「make a pretence of」，对「模拟」偏弱）；
  - 中文/内容瑕疵：`journal` 含无词性领域行 `:[化] 轴颈`；`humor`「牵就」疑为「迁就」错字；`collaborate` 保留贬义「通敌」第二义；`gradual` 含生僻「弥撒升阶圣歌」；`nap`/`grab`/`tender`/`butter` 混有冷僻义（`butter` 英文第二义为「用头撞人的拳手」）；`exception` 英文义内嵌例句；`dealer` 英文「seller of illicit goods」无对应中文；`lass` 中文含「情妇」；`inborn` 英释表述自相矛盾；`greenberg` 为专名条无扩展。
  - `critical` 中文重复已修复，但英文首义仍为「找错/挑剔」与物理临界义，「至关重要的」未置于显要位置（质量残留，非 R4 原修复目标）。
- **结论**：工程/结构/哈希/A6/隔离/D2/UI 与覆盖门槛达标，但全库逐词语义审校尚未完成，新样本仍有真实弱释/缺主义/局部错字，**F5 内容质量不足以按“已审校词典”发布**。

## 九、可先行评审的模块与建议返工顺序

### 9.1 可先行评审/合并评审的部分

- 阶段一 7 组探针 77/77、Phase 1 浏览器 328/328、P234 74/74、D1 18/18、独立补测 16/16、Coach 45/45、F4 3/3、D2 11/11、词典 UI 28/28、Logo 7/7；
- 桌面与 WebView2：Rust 2/2、Beta 离线 cargo check、WebView2 25 项全 true / `denied=[]`、PBROWSER 23/23；
- 授权修复的 R4-01/R4-02 核心/R4-03 及 B4 边界；
- 评测执行器门禁与回环机制（快速/慢响应/英语/无 OPTIONS/无泄漏）；
- 词典工程、结构清理、A6、隔离构建与覆盖台账；
- F7 密钥扫描、Logo 布局、契约守护与根目录残留清理。

### 9.2 建议返工顺序（本次验收不修改产品代码）

1. **R5-01（最高优先，阻断合并/发布）**：修复 `resolveTargetSpaceForWrite` 单科考试计划分支与 `ctx.spaceId` 分支的课程目标校验，并在 `save_note`/`make_card` 工具级补回归探针（见 6.4 建议）。
2. **R4-02 残余 5 条语序（建议同轮修复）**：名词「要点/要求/需要」不在「把/将」宾语位时仍误拒；建议统一转述词边界规则并纳入测试。
3. **B5 真实模型验收**：填写真实模型授权模板后，在隔离／合规网络条件下运行真实端点质量评测；在此之前只能判定执行器机制通过，不能判定真实教学质量通过。
4. **F5 内容**：继续按台账处理新样本暴露的 pending/inherited reviewed 缺英文主义词（优先 `initiate`、`current`、`hence`、`guideline`、`asset`、`conceive`、`entail`、`then` 等），清理 `journal` 空词性领域行、`humor` 错字、`butter` 冷僻义，并考虑给 `export-audit` 传入 `--before` 以恢复 `changedThisRound` 统计。

## 十、证据索引

- **快照与对比**：[snapshot-before.json](docs/reports/personal-agent-234-acceptance-r5/snapshot-before.json)、[snapshot-after.json](docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-after.json)、[snapshot-before-after-compare.json](docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-before-after-compare.json)、[snapshot-r4-to-r5-diff.json](docs/reports/personal-agent-234-acceptance-r5/logs/snapshot-r4-to-r5-diff.json)
- **隔离与走查脚本**：[isolated.config.ts](docs/reports/personal-agent-234-acceptance-r5/isolated.config.ts)、[scripts/run-all-walks.mjs](docs/reports/personal-agent-234-acceptance-r5/scripts/run-all-walks.mjs)、各 `walk*/`、`walk-dict-ui/`、`walk-f4/` 目录
- **基础命令日志**：[check.log](docs/reports/personal-agent-234-acceptance-r5/logs/check.log)、[npm-test.log](docs/reports/personal-agent-234-acceptance-r5/logs/npm-test.log)、[build-prod.log](docs/reports/personal-agent-234-acceptance-r5/logs/build-prod.log)、[build-beta.log](docs/reports/personal-agent-234-acceptance-r5/logs/build-beta.log)、[cargo-test.log](docs/reports/personal-agent-234-acceptance-r5/logs/cargo-test.log)、[beta-cargo-check.log](docs/reports/personal-agent-234-acceptance-r5/logs/beta-cargo-check.log)、[webview2-desktop.log](docs/reports/personal-agent-234-acceptance-r5/logs/webview2-desktop.log)
- **走查与专项结果**：[results-p234.json](docs/reports/personal-agent-234-acceptance-r5/results-p234.json)、[results-d1.json](docs/reports/personal-agent-234-acceptance-r5/results-d1.json)、[results-independent-extra.json](docs/reports/personal-agent-234-acceptance-r5/results-independent-extra.json)、[results-walk-coach.json](docs/reports/personal-agent-234-acceptance-r5/results-walk-coach.json)、[results-f4-cancel.json](docs/reports/personal-agent-234-acceptance-r5/results-f4-cancel.json)、[ui-dictionary-report.json](docs/reports/personal-agent-234-acceptance-r5/ui-dictionary-report.json)、[logo-overlap-report.json](docs/reports/personal-agent-234-acceptance-r5/logo-overlap-report.json)、[d2-independent.json](docs/reports/personal-agent-234-acceptance-r5/d2-independent.json)
- **对抗与评测**：[adversarial-results.json](docs/reports/personal-agent-234-acceptance-r5/adversarial-results.json)、[extra-adversarial-results.json](docs/reports/personal-agent-234-acceptance-r5/extra-adversarial-results.json)、[audit-confirm-results.json](docs/reports/personal-agent-234-acceptance-r5/audit-confirm-results.json)、[fresh-r3-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r3-results.json)、[fresh-r4-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r4-results.json)、[fresh-r5-results.json](docs/reports/personal-agent-234-acceptance-r5/fresh-r5-results.json)、[r5-tool-binding-probe.json](docs/reports/personal-agent-234-acceptance-r5/logs/r5-tool-binding-probe.json)、[eval-mock.json](docs/reports/personal-agent-234-acceptance-r5/eval-mock.json)、[loopback-r4-summary.json](docs/reports/personal-agent-234-acceptance-r5/loopback-r4-summary.json)、[eval-real-loopback-fast.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-fast.json)、[eval-real-loopback-slow.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-slow.json)、[eval-real-loopback-english.json](docs/reports/personal-agent-234-acceptance-r5/eval-real-loopback-english.json)
- **词典**：[independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-dict-summary.json)、[independent-blind-60.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-blind-60.json)、[independent-j05-36.json](docs/reports/personal-agent-234-acceptance-r5/dict/independent-j05-36.json)、[fresh-sample-review-r5.md](docs/reports/personal-agent-234-acceptance-r5/dict/fresh-sample-review-r5.md)、[full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r5/dict/full-scan-r4.json)、[build-outdir-check.json](docs/reports/personal-agent-234-acceptance-r5/dict/build-outdir-check.json)

## 十一、最终结论

1. **整仓合并提交：不可以。** 当前快照存在 **R5-01**：单科考试计划 / 课程上下文写入绕过目标课程绑定，用户明确要求保存到另一门课程的笔记和闪卡被实际写入当前课程；这是数据归属错误，直接违反 B2 的持久化写入课程授权要求。R4-01、R4-02 核心、R4-03 虽已关闭，但 R5-01 独立构成阻断。
2. **发布（Beta / 正式版）：不可以。** 除 R5-01 代码缺陷外，B5 真实模型教学质量仍无有效授权与实测结果；F5 工程/结构/覆盖达标但全库逐词语义审校未完成，新样本仍有缺英文主义、生僻义与局部中文瑕疵；两项目前均不满足发布门槛。
3. **本轮验收仅生成证据与报告，未修改产品代码、测试、词典源数据或依赖，未执行任何 Git 状态变更。** 所有结论基于固定快照、独立隔离走查、回环探针与可复现日志。