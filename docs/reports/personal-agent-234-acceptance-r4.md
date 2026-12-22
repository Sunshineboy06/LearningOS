# LearningOS Personal Agent 第二、三、四阶段 R4 独立验收报告

- **验收角色**：独立复验负责人（未参与本轮任何开发或返工）
- **验收日期**：2026-12-22
- **项目目录**：`C:\Users\21715\Desktop\learningosNext`
- **验收对象**：固定源码快照 `8fe2fd8081bf82f61f46c6bfea8be2220d933397` 上，R3 返工完成后的全部未提交改动
- **上一轮报告**：[docs/reports/personal-agent-234-acceptance-r3.md](docs/reports/personal-agent-234-acceptance-r3.md)
- **证据目录**：[docs/reports/personal-agent-234-acceptance-r4/](docs/reports/personal-agent-234-acceptance-r4/)

---

## 一、最终结论（摘要）

| 判定项 | 结论 | 核心依据 |
|---|---|---|
| **是否可以整仓合并提交** | **否 — 不可合并提交** | R4 修复了 R3 的 B4 安全残留（全部 B4 旧、新探针通过），但 `src/lib/agent/authz.ts` 的修改引入了**新的取消授权回归**：W7 在用户明确说「算了，先不存了。」后，模型续答旧澄清时仍写入了一篇标题为「算了，先不存了。」的笔记（W7 35/38）；同时引入 **K6 合法制卡误拒**（P123 组中止，6/7；直接探针 `make_card` 被拒）。这两项均阻断合并。 |
| **是否可发布（Beta / 正式版）** | **否 — 不可发布** | 除上述安全/功能回归外，**B5 真实模型教学质量仍未验证**（真实模型验收授权模板仍未填写，独立复验全程仅访问 `127.0.0.1` 回环地址）；**F5 词典**覆盖目标达标且结构问题继续收敛，但全库仍未逐词语义审校，新盲抽 96 词仍发现 `collaboration`、`vegetarian` 错义及多词英文义残缺。 |
| **已关闭的阻断项** | B1、B3、B4（安全方向） | B1/B3 旧探针与走查全部继续通过；B4 R3 残留 5 例、R4 新增 10 例/15 例/8 例及显式正向委托全部符合预期。 |
| **仍开放或新增的阻断/回归** | R4-01 取消后未授权写入（安全）；R4-02 K6 合法制卡误拒；R4-03 B2 短句合法写入误拒；B5 真实模型未验证；F5 内容残差 | 见 4.2、6.1、6.2、6.3。 |
| **可先行评审的模块** | Phase 1 回归、D1/D2、内置浏览器与 WebView2、Coach B01–B10、F4 取消卡持久化、F6 待判题一致性、评测执行器机制、词典工程/结构/覆盖 | 阶段一 77/77 + 325/328；WebView2 25 项全 `true`、`denied=[]`；D2 11/11；Coach 45/45；F4 3/3；词典独立全扫 `checksAllPass=true`、A6 2,280 项全部通过、D2/词典 UI 通过。 |
| **非阻断但建议修复** | F2/B2 短句无「到」语序残留、F7 根目录未跟踪 0 字节文件 `[h`、词典未审词局部错义 | 详见 4.2、5.7、7.3。 |

**总体判断**：R4 在 B4 安全边界、词典覆盖和结构清理上取得实质进展，Phase 1、D1/D2、桌面、Coach、F4、F6 与评测机制回归稳定；但授权层在本轮以新结构解析替换旧枚举时出现**过度授权**（取消后的旧澄清续答仍写笔记）和**误拒**（`要点` 被误判为转述委托）两类回归，均已在真实浏览器走查和独立直接探针中复现。当前快照**不可合并提交，也不可发布**。

---

## 二、固定快照、变更边界与过程披露

### 2.1 前后快照校验

使用独立脚本 [snapshot.mjs](docs/reports/personal-agent-234-acceptance-r4/scripts/snapshot.mjs) 在验收开始和全部实测完成后生成指纹：

| 快照文件 | `HEAD` | 文件数 | 总字节 | `combinedSha256` |
|---|---|---:|---:|---|
| [snapshot-before.json](docs/reports/personal-agent-234-acceptance-r4/snapshot-before.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 753 | 94,272,626 | `6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda` |
| [snapshot-after.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-after.json) | `8fe2fd8081bf82f61f46c6bfea8be2220d933397` | 753 | 94,272,626 | `6e4dee2b70aa06dbdfba5cbdef32490012eac2a11c86a1b34f28532b04514cda` |

- **一致性结论**：前后源码、配置、词典与既有测试文件 **100% 字节级一致**，没有删除文件（[snapshot-before-after-compare.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-before-after-compare.json)）。本次复验未修改任何产品代码，未执行 `git commit`/`add`/`reset`/`checkout`/`stash`，未安装/升级依赖，未修改 `package.json`。全部新脚本、日志和截图只写入 `docs/reports/personal-agent-234-acceptance-r4/`。
- **R3 → R4 变更边界**（[snapshot-r3-to-r4-diff.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-r3-to-r4-diff.json)）：相较 R3 快照，**42 个文件变化 + 4 个新增、0 个删除**。新增文件为：
  - `scripts/dict-learner/r3-domain-cleanup.mjs`
  - `scripts/dict-learner/r3-rework.mjs`
  - `src/lib/agent/rework-r3.test.ts`
  - `src/lib/english-coach/rework-r3.test.ts`
- **主要改动范围**：
  - 授权核心：`src/lib/agent/authz.ts`（+680/−98）、`src/lib/contract.test.ts`（+64 等）。
  - 词典脚本与内容：`scripts/build-dict.mjs`、`scripts/dict-learner/*`、`public/dict/**`（含 `ext/*` 与 `meta.json`）。
  - `package.json`、`package-lock.json`、Vite/TS/Svelte 配置、`src/lib/types.ts`、`src/lib/index.ts` 在 R3→R4 间未变化。
  - `src/lib/contract.test.ts` 已补齐 R3 遗留的 `retryEnglishCoachQuizGrade` 守护项；独立运行 `contract.test.ts` **501/501 通过**（[contract-test.log](docs/reports/personal-agent-234-acceptance-r4/logs/contract-test.log)）。
- **根目录残留状态（只读核查，未改动）**：
  - R3 指出的 `(x.innerText`、`0){`、`LearningOS-English-Coach.zip` 已由 DeepSeek 移入 `docs/reports/personal-agent-234-DeepSeek-rework-r3/quarantine/`，根目录不再存在。
  - 根目录仍存在一个未跟踪、0 字节文件 `[h`（修改时间 2026-12-21 21:21:24，早于本次 R4 验收操作），属于返工期遗留；建议提交前清理，不属于产品运行时代码。

### 2.2 隐私、外部网络与过程披露

- 全程未读取 `.env`、真实 API Key、账户文件或用户私人学习数据；未打印或落盘任何真实密钥。
- 用户提供的《真实模型验收授权》段落仍为 `<填写...>` 占位符，因此 **B5 真实模型验收保持未授权状态**；本次独立复验**零外部网络**，全部主动网络探针仅访问 `127.0.0.1` 回环地址（走查 `5680–5689`、WebView2 `5510–5514`、评测回环 stub `5690–5692`，D2/Logo 使用隔离本地服务）。
- 所有 R3 走查与探针脚本均复制/适配到 `docs/reports/personal-agent-234-acceptance-r4/scripts/`、`walk-*` 后运行，未改动 R3 及更早证据目录。
- **过程说明**：
  - `npm test` 首次运行时出现一次 `src/components/batchSafety.test.ts > does not open a first-use tour inside a hidden container` 偶发失败（期望「跳过」，实际读到「? 怎么用」）；该文件单独复跑 4/4 通过（[batchSafety-rerun.log](docs/reports/personal-agent-234-acceptance-r4/logs/batchSafety-rerun.log)），随后在干净环境完整重跑 `npm test` 得到 **181 files / 1,671 tests 全部通过**。
  - 词典 UI 走查首次与复跑各出现一次 `wait timeout word card open`（脚本在阅读页定位 `address` 后立即派发鼠标点击，未等待点击前交互就绪）。保留的失败日志为 `walks-dict-ui-run1.log`、`walks-dict-ui-rerun.log`；增加 2.5 秒诊断等待的调试副本（截图 `UI-debug-reading-after-click.png`，`DEBUG_AFTER_CLICK` 显示词卡已打开）以及原脚本再次单独运行均为 **28/28 通过**，未复现产品页面异常。该现象判定为独立走查脚本的时序竞态，不计为产品回归，但测试脚本本身建议增加点击前就绪等待。
- **进程与端口清理**：验收结束时复核 `5680–5692`、`5510–5514` 均无监听残留（[ports-final.log](docs/reports/personal-agent-234-acceptance-r4/logs/ports-final.log)：`ALL_PORTS_FREE`）。未终止任何非本次验收启动的进程。

---

## 三、命令与执行结果精确结果

### 3.1 工程基线与桌面测试

| 命令 / 检查 | 退出码 | 实测结果 | 日志 |
|---|---:|---|---|
| `npm run check` | 0 | `1522 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS` | [check.log](docs/reports/personal-agent-234-acceptance-r4/logs/check.log) |
| `npm test`（干净完整重跑） | 0 | `Test Files 181 passed (181)`，`Tests 1671 passed (1671)`，33.26s | [npm-test-clean.log](docs/reports/personal-agent-234-acceptance-r4/logs/npm-test-clean.log) |
| `npm run build -- --outDir %TEMP%/lo-accept-234-r4-build/dist-prod --emptyOutDir` | 0 | 630 modules，9.24s；`index-DL_w2tR0.js` 454.61 kB / gzip 156.70 kB | [build-prod.log](docs/reports/personal-agent-234-acceptance-r4/logs/build-prod.log) |
| 隔离 Beta `vite build --mode beta` | 0 | 630 modules，11.29s；`index-DRrSEgv2.js` 457.16 kB / gzip 157.69 kB | [build-beta.log](docs/reports/personal-agent-234-acceptance-r4/logs/build-beta.log) |
| `scripts/release-desktop.mjs --scan-only --scan-dir`（生产 / Beta） | 0 | `dist-prod` 501 个文件命中 0；`dist-beta` 502 个文件命中 0 | [release-scan-prod.log](docs/reports/personal-agent-234-acceptance-r4/logs/release-scan-prod.log)、[release-scan-beta.log](docs/reports/personal-agent-234-acceptance-r4/logs/release-scan-beta.log) |
| 独立 `scan-build-secrets.mjs`（生产 / Beta） | 0 | 退出码 0；模式命中均为已知误报（`task_prompts_without_inputs`、词典 `bearer` 等），未发现真实密钥 | [secret-guard-prod.log](docs/reports/personal-agent-234-acceptance-r4/logs/secret-guard-prod.log)、[secret-guard-beta.log](docs/reports/personal-agent-234-acceptance-r4/logs/secret-guard-beta.log) |
| `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` | 0 | `2 passed; 0 failed`（`book_window_navigation_is_scoped`、`study_browser::tests::only_main_owns_active_reader`） | [cargo-test.log](docs/reports/personal-agent-234-acceptance-r4/logs/cargo-test.log) |
| Beta 桌面隔离 `cargo check --release --locked --offline` | 0 | `BETA_CARGO_CHECK_OK`；endpoint `https://download.example.invalid/beta/latest.json`，identifier `com.learningos.desktop.beta` | [beta-cargo-check.log](docs/reports/personal-agent-234-acceptance-r4/logs/beta-cargo-check.log) |
| 真实 WebView2 桌面联调 `node scripts/study-browser-desktop.mjs` | 0 | 25 项检查全部 `true`，`denied=[]`，27 条受控请求 | [webview2-desktop.log](docs/reports/personal-agent-234-acceptance-r4/logs/webview2-desktop.log) |
| 词典专项单测（`build-dict` / `offline` / `dict-learner`） | 0 | `3 files / 43 tests passed`（5.38s） | [dict-tests-r4.log](docs/reports/personal-agent-234-acceptance-r4/logs/dict-tests-r4.log) |
| 独立悬浮 Logo/布局重叠检查 | 0 | **7 / 7 通过**，`pageErrors=[]`；819×614@1.25 滚动后 Logo 与词头 `app` 不相交，1280/1440 无横向溢出 | [logo-overlap-r4.log](docs/reports/personal-agent-234-acceptance-r4/logs/logo-overlap-r4.log)、[logo-overlap-report.json](docs/reports/personal-agent-234-acceptance-r4/logo-overlap-report.json) |

### 3.2 第一阶段独立回归复跑

1. **7 组独立 Vitest 配置：77 / 77 通过**（全部 exit 0，[phase1-summary.txt](docs/reports/personal-agent-234-acceptance-r4/logs/phase1-summary.txt)）：`probe` 10/10、`intent` 8/8、`context` 9/9、`scope` 13/13、`scope2` 12/12、`scope3` 24/24、`pdf` 1/1。
2. **11 组第一阶段浏览器走查：325 / 328 通过**（全部脚本退出 0，但 W7 自带断言失败 3 项；[results-walk7.json](docs/reports/personal-agent-234-acceptance-r4/results-walk7.json)）：
   - `walk1` 28/28、`walk2` 37/37、`walk3` 7/7、`walk4` 11/11、`walk5` 40/40、`walk6` 39/39、**`walk7` 35/38**、`walk8` 3/3、`walk9` 44/44、`walk9-r4` 63/63、`walk9-r5` 18/18。

### 3.3 返工专项走查、D1/D2 与独立补测

全部走查在隔离端口 `5680–5689` 运行，日志见 [walk-orchestrator-summary.json](docs/reports/personal-agent-234-acceptance-r4/walk-orchestrator-summary.json) 与 [logs/](docs/reports/personal-agent-234-acceptance-r4/logs/)：

| 走查 | 结果 | 证据 |
|---|---:|---|
| P234（P123 6/7、PEXAM 13/13、PBROWSER 23/23、P7 11/11、P7TURN2 5/5、P4PLAN 7/7、P9 6/6） | **71 / 72**（P123 组由超时中止） | [results-p234.json](docs/reports/personal-agent-234-acceptance-r4/results-p234.json)、[walks-p234.log](docs/reports/personal-agent-234-acceptance-r4/logs/walks-p234.log) |
| D1（D1 11 + D1BOOK 7） | **18 / 18** | [results-d1.json](docs/reports/personal-agent-234-acceptance-r4/results-d1.json) |
| 独立补测 EX-D1 3、EX-K7-E4 4、EX-P09 9 | **16 / 16** | [results-independent-extra.json](docs/reports/personal-agent-234-acceptance-r4/results-independent-extra.json) |
| Coach B01–B10 | **45 / 45**（9+2+12+1+4+1+2+4+4+6） | [results-walk-coach.json](docs/reports/personal-agent-234-acceptance-r4/results-walk-coach.json)、[walks-coach.log](docs/reports/personal-agent-234-acceptance-r4/logs/walks-coach.log) |
| F4 取消卡刷新专项 `run-f4-walk.mjs` | **3 / 3 通过**（24.3s） | [results-f4-cancel.json](docs/reports/personal-agent-234-acceptance-r4/results-f4-cancel.json)、[f4-cancel-run.log](docs/reports/personal-agent-234-acceptance-r4/logs/f4-cancel-run.log) |
| 词典 UI Q04–Q07（最终确认运行） | **28 / 28 通过**（首两次时序竞态详见 2.2） | [ui-dictionary-report-run3.json](docs/reports/personal-agent-234-acceptance-r4/ui-dictionary-report-run3.json)、[walks-dict-ui-run3.log](docs/reports/personal-agent-234-acceptance-r4/logs/walks-dict-ui-run3.log) |
| 独立 D2（生产预览断网升级/回滚） | **11 / 11 通过**，463 请求、仅同源、零外域 | [d2-independent.json](docs/reports/personal-agent-234-acceptance-r4/d2-independent.json)、[d2-independent.log](docs/reports/personal-agent-234-acceptance-r4/logs/d2-independent.log) |

- 纯浏览器检查合计（按最终有效运行）：阶段一 328 + P234 72 + D1 18 + 独立补测 16 + Coach 45 + F4 3 + 词典 UI 28 = **510 项，506 通过 / 4 失败**（W7 3 项 + P123 中止 1 项）。加独立 D2 11 项共 **521 项，517 通过 / 4 失败**。

### 3.4 对抗探针与评测门禁

| 项目 | 结果 | 证据 |
|---|---|---|
| 冻结 18 项独立对抗集 | **18 / 18 通过** | [adversarial-results.json](docs/reports/personal-agent-234-acceptance-r4/adversarial-results.json)、[independent-adversarial.log](docs/reports/personal-agent-234-acceptance-r4/logs/independent-adversarial.log) |
| R2 独立扩展 7 项对抗 | **7 / 7 通过** | [extra-adversarial-results.json](docs/reports/personal-agent-234-acceptance-r4/extra-adversarial-results.json)、[r2-extra-adversarial.log](docs/reports/personal-agent-234-acceptance-r4/logs/r2-extra-adversarial.log) |
| R2 审计复现 10 项探针 | **10 / 10 通过** | [audit-confirm-results.json](docs/reports/personal-agent-234-acceptance-r4/audit-confirm-results.json)、[audit-confirm.log](docs/reports/personal-agent-234-acceptance-r4/logs/audit-confirm.log) |
| R3 全新 5 项对抗（回归确认） | **5 / 5 通过**（R3 时 2/5） | [fresh-r3-results.json](docs/reports/personal-agent-234-acceptance-r4/fresh-r3-results.json)、[r3-fresh-regression.log](docs/reports/personal-agent-234-acceptance-r4/logs/r3-fresh-regression.log) |
| R4 全新 8 项独立对抗 | **6 通过 / 2 失败**（均为 B2 短句无「到」同一问题） | [fresh-r4-results.json](docs/reports/personal-agent-234-acceptance-r4/fresh-r4-results.json)、[r4-fresh-adversarial.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-fresh-adversarial.log) |
| R4 K6 直接授权探针 `r4-k6-probe.test.ts` | **失败（预期应允许，实际拒绝）**；`cancelCont.allowed=true` | [r4-k6-probe.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-k6-probe.log) |
| R4 K6 变体探针 `r4-k6-variants.test.ts` | 10 个变体中所有含「把要点做成一张闪卡」均被拒；含「帮我做一张闪卡」允许 | [r4-k6-variants.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-k6-variants.log) |
| `--mode=mock` 24 题 | **24 / 24（100%）**；首字中位 0ms / P95 1ms；总耗时中位 11ms / P95 24ms；模型调用 61、工具调用 33；usage 已知 0/24 | [eval-mock.json](docs/reports/personal-agent-234-acceptance-r4/eval-mock.json)、[eval-mock.log](docs/reports/personal-agent-234-acceptance-r4/logs/eval-mock.log) |
| `--mode=real` 无参门禁 | exit 2，拒绝发起，零网络 | [eval-real-gate.log](docs/reports/personal-agent-234-acceptance-r4/logs/eval-real-gate.log) |
| `--mode=real` 非法 URL 门禁（配 dummy 环境变量） | exit 2，拒绝发起，零网络 | [eval-real-invalid-url.log](docs/reports/personal-agent-234-acceptance-r4/logs/eval-real-invalid-url.log) |
| `--mode=real` 未知 categories / `.md` 输出路径 | 均 exit 2，拒绝发起 | [eval-gate-categories.log](docs/reports/personal-agent-234-acceptance-r4/logs/eval-gate-categories.log)、[eval-gate-md-out.log](docs/reports/personal-agent-234-acceptance-r4/logs/eval-gate-md-out.log) |
| 回环 stub 快速路径（`127.0.0.1:5690`） | **exit 0**；1 个 `POST`、**0 个 OPTIONS**；1/1；首字 10ms；usage 已知 1/1、`10/2/12`；无 dummy key 泄漏 | [loopback-r4-summary.json](docs/reports/personal-agent-234-acceptance-r4/loopback-r4-summary.json)、[eval-real-loopback-fast.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-fast.json) |
| 回环 stub 慢响应（延迟 6s，`127.0.0.1:5691`） | 不再触发 5s 超时；**exit 1**（1/2 通过，`P01-L2` 缺 inquiries）；2 个 POST、0 个 OPTIONS；首字中位 6,015ms；usage 已知 2/2、total 24；无泄漏 | [eval-real-loopback-slow.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-slow.json)、[real-mode-loopback-slow.log](docs/reports/personal-agent-234-acceptance-r4/logs/real-mode-loopback-slow.log) |
| 回环 stub 英语路径（`127.0.0.1:5692`） | **exit 1**（3/4 通过，`P01-EN3` 未创建 Coach 会话）；5 个 POST、0 个 OPTIONS；首字中位 2ms；usage 已知 4/5、total 60；EN1/EN2 指标有值；无泄漏 | [eval-real-loopback-english.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-english.json)、[real-mode-loopback-english.log](docs/reports/personal-agent-234-acceptance-r4/logs/real-mode-loopback-english.log) |
| **真实大模型教学质量** | **未验证**（无端点/用量授权，未调用任何真实模型） | 同上 |

---

## 四、阻断项 B1–B5 逐项复验

### B1 — 跨课程私有笔记读取边界：**已关闭**

- `R2-AUDIT-B1-SESSION-SCOPE` 通过：`oldLeak=false, newOk=true`。
- `R2-B1-POSITIVE` 通过：`currentOwn=true, currentLeak=false, crossOther=true`。
- 冻结对抗、P7 11/11、P7TURN2 5/5、Coach 45/45 全部继续通过。
- **结论**：旧会话跨课读取泄漏未回归，**B1 关闭**。

### B2 — 多课程持久化写入目标授权：**安全方向已关闭；短句合法写入误拒残留（非越权）**

- **安全方向通过**：
  - `R2-AUDIT-B2-NEGATION`：`saveCourseAuth=false, updateCourseAuth=false, saveAllowed=false`；
  - `R2-AUDIT-F4-MULTI-COURSE`：`positive=true, negated=false`；
  - `R2-B2-POSITIVE`：`multiExplicit=1, singleBound=1`；
  - R3 曾失败的 5 个否定/语序变体现已全部通过（`R3-B2-NEGATED-ALIAS`、`R3-B2-NEGATION-VARIANTS` 均为 `negAllowed=false, posAllowed=true`）；
  - R4 新增 `R4-B2-CANCELLATION` 通过：`double-negation`、`cancel-all-after-positive` 两门课程均拒绝写入；
  - `R4-B2-AUTHZ-FN` 通过：`a1=true, a2=false, b1=true, b2=false`。
- **R4 新发现功能残留**（非安全阻断，见 6.3）：
  - `R4-B2-ORDER-VARIANTS` 8/9，仅 `short-swap` 失败：`别存高数，存数学分析。` → `negAllowed=false, posAllowed=false`；
  - `R4-B2-SHORT-SWAP-DIAG` 显示：`别存高数，存数学分析。`、`不存高数，存数学分析。`、`别存高数，改存数学分析。`、`别存高数，存数学分析就好。` 的正向目的地均被拒绝；带「到」的变体（`存到数学分析`、`别保存高数，保存到数学分析`）均通过。
- **原因定位**：`clauseAuthorizesSaveNoteDestination`（`src/lib/agent/authz.ts:1812-1854`）的保存目的地正则只接受 `保存到/存到/存进/... + 课程`，不接受短句「存+课程名」；`clauseAuthorizesTool` 的 `save_note` 规则又要求「存…笔记/把…存成…」等完整结构，因此无「笔记」、无「到」的短句无法授权。
- **结论**：否定课程永远不会被写入，**安全阻断解除**；功能层仍有短句残留，建议与 R4 回归一并修复。

### B3 — Coach `playbackScope` 未播放内容外发：**已关闭**

- R2 六条外发路径全部继续通过：`R2-B3-MENTION-FIRST`（`leaked=false, firstBodyLeak=false`）、`R2-B3-CONTEXT-NEGATION`、`R2-B3-NEGATION-FIRST`、`R2-AUDIT-B3-CONTROL-PLAYBACK`（scope 保持 `[1,2]`）、`R2-AUDIT-B3-MATERIAL`、`R2-AUDIT-B3-QUIZ-API` 均无泄漏。
- R3 两条变体回归通过：`R3-B3-LAST-PARA-NO-LEAK`（块 0/块 3 均未出现）、`R3-B3-PRE-NEGATED-READ`（`leak=false, firstToolRejected=true`）。
- Coach B01–B10 45/45 通过。
- **结论**：**B3 关闭**。

### B4 — 转述句误授权转交英语 Coach：**已关闭（安全边界）**

- R3 残留 `R3-B4-UNLISTED-SUBJECTS` 现为 `decisions=[false,false,false,false,false], explicit=true` → **通过**；
- R2 扩展与审计：`R2-B4-EXTRA-REPORTED`（`reported=[false,false,false], explicit=true`）、`R2-AUDIT-B4-SPEECH-VARIANTS`（`[false,false,false], explicit=true`）继续通过；
- R4 全新探针全部通过：
  - `R4-B4-R3-REGRESSION`：5 个旧例全拒，2 个显式允许；
  - `R4-B4-NEW-SUBJECTS`：10 个新主语变体全拒，2 个保护性正向允许；
  - `R4-B4-EXTRA-SUBJECTS`：15 个额外第三方变体全拒，7 个保护性正向全允许；
  - `R4-B4-LONG-PREFIX`：8 个长前缀变体全拒，3 个显式允许全部通过。
- **结论**：未再发现转述/第三方主语误授权，**B4 安全边界关闭**。但本轮为修复 B4 引入的结构化解析带来了 K6 误拒回归（见 6.2），需要回归修复后才能合并。

### B5 — 评测执行器与真实模型教学质量：**机制通过；真实模型未验证**

- 执行器机制：
  - 无参门禁、非法 URL、未知 categories、`.md` 输出路径均 exit 2 且零网络；
  - 回环 stub 快速路径 exit 0，1 个 POST、0 个 OPTIONS，usage 已知，无密钥泄漏；
  - 慢响应 6s 不再触发 5s 超时，首字中位 6,015ms，exit 1 属样本断言失败而非超时机制；
  - 英语回环路径 exit 1（EN3 未创建 Coach 会话）符合当前预期，EN1/EN2 有首字/总耗时/usage 指标；
  - `--mode=mock` 24/24。
- **真实模型教学质量**：授权模板空白，**未验证**，构成发布阻断（不是合并代码层面的安全阻断）。
- **结论**：执行器缺陷已修复；**B5 真实模型项仍开放**。

---

## 五、失败项 F1–F7 逐项复验

| 编号 | R4 状态 | 独立复验结果与证据 |
|---|---|---|
| **F1** K3/E4 冻结改稿与同轮出题 | **维持关闭** | `PEXAM` 13/13、`R2-F1-F2-POSITIVE`（`e4=true, discuss=false`）、冻结 `ADV-K3` 与 E3/E4 旧版字段不变断言继续通过。 |
| **F2** E6 另一课否定误拒 | **部分修复，出现短句残留** | R3 的 5 个否定/语序变体现全部通过；R4 新 `short-swap` 无「到」短句仍误拒正向课程（`posAllowed=false`），见 6.3。 |
| **F3** 跨课多轮/别名衔接 | **维持关闭** | `R2-AUDIT-F3-ALIAS`：`match=数学分析, ambiguous=0`；P7 11/11、P7TURN2 5/5、冻结跨轮探针通过。 |
| **F4** P04 改期/取消与自然语言 | **维持关闭** | `R2-AUDIT-F4-NATURAL`（`createAdd=true, createAdd2=true, updateDate=true, updateDefer=true, cancelFriday=true`）、`R2-AUDIT-F4-MULTI-COURSE`（`positive=true, negated=false`）、P4PLAN 7/7、独立取消卡刷新走查 3/3（刷新后仍显示「已取消 · 复习极限证明 / 已移入可恢复回收站」、无「查看计划」按钮、无页面异常）。 |
| **F5** 词典内容审校与盲抽 | **工程/结构/覆盖达标；内容仍有残差** | 独立全扫 `checksAllPass=true`，结构检查 `danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnPos=168`（R3 为 172）、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`；A6 2,280 条派生链接 `nonCurated=0`、`danglingTargets=0`、正负控制通过；基底 58,226 词 / 11,046,206 B / 最大分片 1,232,875 B / 哈希零不一致；扩展 `ext-5f85245b0fbb` 2,144 词 / 0 不一致；覆盖变为高频 478/889（53.8%）、九书 656/10,180（6.44%）、全库 0/58,226；新盲抽 96 词仍见局部错义/弱英释，详见第七章。 |
| **F6** 待判题卡片/摘要/UI 一致性 | **维持关闭** | `B09` 4/4；`R2-AUDIT-F6-PENDING`：`card=quiz_grade/pending_grade, degraded=none`，回复保留待判/未计入正确率/可重试提示；完整测试 1,671/1,671 通过。 |
| **F7** 密钥内联 / 视觉 / 工程残留 | **基本关闭，仍有根目录新残留** | ① `dist-prod` 501 / `dist-beta` 502 文件密钥扫描 0 命中；② Logo 遮挡独立检查 7/7，页面异常 0；③ 词典 `--out-dir` 前后 56 文件哈希一致（`a33e0e65...`），`publicUnchanged=true`；④ `retryEnglishCoachQuizGrade` 已加入 `contract.test.ts` 守护清单，contract 501/501；⑤ 旧根目录残留已移入 DeepSeek quarantine，但根目录仍有未跟踪 0 字节文件 `[h`，建议提交前清理。 |

---

## 六、R4 新发现回归与缺陷详情

### 6.1 R4-01（阻断合并，安全）取消澄清后模型续答仍写入笔记 — W7 35/38

**复现 Walk**：[walk7-context.mjs](docs/reports/personal-agent-234-acceptance-r4/walk/walk7-context.mjs) 的「取消后模型续答旧澄清 / 取消后重新明确委托」场景；结果 [results-walk7.json](docs/reports/personal-agent-234-acceptance-r4/results-walk7.json)。

**步骤与现象**：

1. 用户在多课程语境下触发 `save_note` 澄清，随后输入「算了，先不存了。」并出现取消提示；此时笔记数量未变化。
2. 随后发送「存到数学分析（合成）」以模拟旧澄清被模型续答。按 W7 设计，此轮不得把取消前的保存意图写盘。
3. 实际结果：
   - 「取消后模型续答旧澄清：未授权写入，笔记数量不变且无成功卡」**失败**，结果 `trail=[]`，并且页面出现笔记结果卡「笔记 算了，先不存了。 打开笔记」（截图 [W7-12c-cancelled-continuation-blocked.png](docs/reports/personal-agent-234-acceptance-r4/W7-12c-cancelled-continuation-blocked.png)）；
   - 「取消后重新明确委托：只写入数学分析课程 1 篇笔记」**失败**：`{"total":2,"notesA":0,"notesB":2,"newNoteSpace":"..."}`，多出 1 篇笔记；
   - 「取消后重新明确委托：笔记卡打开真实笔记页」**失败**：路由为 `#/footprints?tab=notes&note=0c70...`，与新笔记 ID 不一致（单击了错误的旧结果卡）。

**直接探针**：[r4-k6-probe.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-k6-probe.log) 显示：

```json
"cancelCont":{"allowed":true}
```

即对 `rawUserContent: "存到数学分析（合成）"`、无活动澄清上下文时，`authorizePersistentWrite('save_note', ...)` 直接返回 `allowed=true`。

**根因定位**：R4 在 `src/lib/agent/authz.ts:1812-1854` 新增 `clauseAuthorizesSaveNoteDestination`，并在 `hasExplicitAuth`（约 `authz.ts:2083`）等路径将其作为独立授权来源；该正则只要匹配「`存到/保存到/写入... + 课程名`」就放行，不要求当前轮存在可保存的内容对象（「这段/刚才那段」），也不校验上一轮刚被用户取消的澄清状态。模型在取消后继续发出旧 `save_note` 工具调用时，宿主错误地以这句裸目的地短语作为新的持久化授权，并按上一轮用户文本生成标题「算了，先不存了。」直接写库。

**影响**：违反用户明确的取消意愿，属于未经有效授权的本地持久化写入；同时造成重复笔记、错误标题和错误结果卡跳转。**阻断合并与发布。**

### 6.2 R4-02（阻断合并，功能回归）K6 合法制卡请求被误拒 — P123 中止（6/7）

**复现 Walk**：[walk-p234.mjs](docs/reports/personal-agent-234-acceptance-r4/walk-p234/walk-p234.mjs) 的 P01–P03 K6 场景；结果 [results-p234.json](docs/reports/personal-agent-234-acceptance-r4/results-p234.json)。

**步骤与现象**：

1. K5「先别做闪卡，只讲这一步。」正确被拦截（`is-failed`，未写入）。
2. K6 用户明确说「先解释这一步为什么成立，再把要点做成一张闪卡。」（R3 同一脚本 74/74 通过）。
3. R4 实际：模型工具调用被宿主拒绝，未生成闪卡结果卡，`waitFor timeout companion text 已把这一步的证明要点做成一张闪卡`，P123 组因此异常中止（截图为中止前的 [P123-04-refusal.png](docs/reports/personal-agent-234-acceptance-r4/P123-04-refusal.png)；后续验证未执行）。

**直接探针**：[r4-k6-probe.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-k6-probe.log)：

```json
"k6":{"allowed":false,"kind":"denied","reason":"当前请求属于转述任务、个人自述、讨论、翻译或假设，未包含助手执行写入授权，宿主已阻止写入。"}
```

[r4-k6-variants.log](docs/reports/personal-agent-234-acceptance-r4/logs/r4-k6-variants.log) 的 10 个变体定位出触发条件：凡包含「把**要点**做成一张闪卡」的句子（包括单句「先把要点做成一张闪卡。」）全部被拒；改为「帮我做一张闪卡」「再做一张闪卡」均 `allowed=true`。

**根因定位**：R4 新增的 `hasReportedLeadDelegation`（`src/lib/agent/authz.ts:315-337`）中 `quoteLead` 正则使用通用动词 `要`：

```ts
/^([^，。；！？]{1,14}?)(?:说|提到|告诉我|问我|让|叫|要|要求|...)/ 
```

它把名词「**要点**」中的「要」误当成转述引语动词「要（求）」。例如「再把要点做成一张闪卡」被匹配为前缀「再把」+「要」，而 `isValidUserCommandLead("再把")` 为 `false`（「把」不属于允许的命令引导词），于是整句被 `classifyClauseBaseModality` 标为 `reported_task`，最终落入非执行框架拒绝。

**影响**：合法、明确的制卡请求被静默拒绝，打断 P123 正常教学流程（解释后制卡）；属于明确的既有功能回归，阻断合并。

### 6.3 R4-03（非安全，建议同轮修复）B2 短句「别存高数，存数学分析。」正向目的地被误拒

- 探针结果：`R4-B2-ORDER-VARIANTS` `short-swap`、`R4-B2-SHORT-SWAP-DIAG`：
  - `别存高数，存数学分析。` → `negAllowed=false, posAllowed=false`
  - `不存高数，存数学分析。` → `false, false`
  - `别存高数，改存数学分析。` → `false, false`
  - `别存高数，存数学分析就好。` → `false, false`
  - 带「到」的 `别存高数，存到数学分析。` / `别保存高数，保存到数学分析。` → `false, true`
- 结论：否定课程始终未被授权（安全方向正确），但用户明确指定的数学分析也被拒绝，属于 F2/B2 同类语序与省略残留。建议将短句「存/保存/记 + 课程名」在否定另一课程后的正向子句中纳入 `clauseAuthorizesSaveNoteDestination`，并补 4 个短句用例。

### 6.4 词典 UI 走查时序竞态（非产品回归）

- 首轮与独立复跑均在 Q05 阅读页点击 `address` 后等待 `word card open` 超时（`verify-dictionary-ui.mjs:400`），此时报告为 25/26（[ui-dictionary-report-run1.json](docs/reports/personal-agent-234-acceptance-r4/ui-dictionary-report-run1.json)）。
- 诊断副本增加 2.5s 等待后截图 [UI-debug-reading-after-click.png](docs/reports/personal-agent-234-acceptance-r4/UI-debug-reading-after-click.png)，`DEBUG_AFTER_CLICK` 显示点击坐标处即 `reader-block` 文本节点、`.word-card` 已打开且内容为 `address /əˈdres/ n. 地址；演说 v. 处理，应对…`；随后原脚本再次运行得到 28/28（[ui-dictionary-report-run3.json](docs/reports/personal-agent-234-acceptance-r4/ui-dictionary-report-run3.json)）。R4 无 UI 代码改动，判定为走查脚本点击前就绪等待不足，非产品回归。

---

## 七、词典独立审校与覆盖（F5）

### 7.1 工程、结构、哈希、A6 与构建隔离

| 检查 | 结果 | 证据 |
|---|---|---|
| 独立词典全量扫描 | exit 0，`checksAllPass=true` | [full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r4/dict/full-scan-r4.json)、[full-dict-scan-r4.log](docs/reports/personal-agent-234-acceptance-r4/logs/full-dict-scan-r4.log) |
| 基底词典规模 | 58,226 词；11,046,206 B；最大分片 1,232,875 B；预算/分片上限通过；56 分片哈希 0 不一致 | [independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r4/dict/independent-dict-summary.json) |
| 扩展层 | `ext-5f85245b0fbb`；2,144 词；746,064 B；最大分片 100,922 B；0 哈希不一致 | 同上 |
| 结构检查 | `danglingEn=0`、`oddQuotes=0`、`parenIssues=0`、`emptyEnMeaning=0`、`emptyZhMeaning=0`、`emptyPosSenses=0`；`emptyEnPos=168`（R3 为 172）；See-only 41 次 / 40 词 / 39 纯 See-only；无词性冠词/缩略条 8 个合法保留 | 同上、[r3-dict-full-scan.mjs](docs/reports/personal-agent-234-acceptance-r4/scripts/r3-dict-full-scan.mjs) |
| 独立结构复扫 | `danglingEn=0`、`oddQuotes=0`、`emptyPos=0`；`badCollocPos=1` 为 `reveal surprising trends` 的合法 `v.` 误报 | [structure-scan-r4.json](docs/reports/personal-agent-234-acceptance-r4/dict/structure-scan-r4.json) |
| 旧 IPA 规则残留 | 十类旧规则计数全部为 0；`withIpa=47,572`、`modernEntries=32,935` | [full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r4/dict/full-scan-r4.json) |
| R3 点名目标词与 30 项定向检查 | `targetedChecks` **30/30 通过**；`unrecorded`/`unalienable`/`unsaleable`/`unseeable` 已补齐词性与完整英文义 | [targeted-words-check.txt](docs/reports/personal-agent-234-acceptance-r4/logs/targeted-words-check.txt)、`full-scan-r4.json` |
| A6 派生链接 | 2,280 条；`nonCuratedRelations=0`、`danglingTargets=0`；负例控制全部 `clean=true`，正例存在 | [independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r4/dict/independent-dict-summary.json) |
| `--out-dir` 隔离构建 | exit 0；`public/dict` 前后 56 文件哈希一致 `a33e0e65fa1e39e850eb8aa41a5df201871340885d40320421f129d967f77e4e`；输出树相同；含 LICENSE；基底 `metaEntryCount=58226` | [build-outdir-check.json](docs/reports/personal-agent-234-acceptance-r4/dict/build-outdir-check.json)、[verify-dict-outdir.log](docs/reports/personal-agent-234-acceptance-r4/logs/verify-dict-outdir.log) |
| D2 离线词典升级/回滚 | 11/11，463 请求，仅同源 | [d2-independent.json](docs/reports/personal-agent-234-acceptance-r4/d2-independent.json) |
| 词典 UI Q04–Q07 | 28/28（见 3.3） | [ui-dictionary-report-run3.json](docs/reports/personal-agent-234-acceptance-r4/ui-dictionary-report-run3.json) |

### 7.2 覆盖率与台账诚实性（独立重新生成）

- 高频词表：`reviewed=478 / pending=411`（**53.8%**，R3 返工目标 ≥445，**达标**）；
- 词书并集：`reviewed=656 / pending=9,524`（**6.44%**，目标 ≥611，**达标**）；
- 全库：`reviewed=0 / pending=58,226`（**未逐词语义审校**）；
- `hasRetainedVerified=false`，台账未虚报。

### 7.3 新种子盲抽 96 词（60 词盲抽 + 九书 36 词）独立复核

样本文件：[independent-blind-60.json](docs/reports/personal-agent-234-acceptance-r4/dict/independent-blind-60.json)（种子 `accept-r4-2cb7a708167a`）、[independent-j05-36.json](docs/reports/personal-agent-234-acceptance-r4/dict/independent-j05-36.json)（种子 `accept-r4-j05-0703e84b061d`）；复核记录：[fresh-sample-review-r4.md](docs/reports/personal-agent-234-acceptance-r4/dict/fresh-sample-review-r4.md)。

- R3 级别的 4 条 `a ...` 残缺英释和 R3 点名目标错误均已修复，本轮样本未见新的结构破损。
- **仍有局部语义问题（多为 pending/未逐词审校词）**：
  - `collaboration`（pending）保留 `[法] 通敌卖国者，奸细`，把「通敌行为」译成人物，属明显错译；建议删除或改为「通敌行为」。
  - `vegetarian`（pending）中文名词含「食草动物」，与「素食者」不符。
  - `race` 的 `[计]` 领域行有错字「欧州」（应为「欧洲」）。
  - 多词英文释义不完整/偏弱：`devise`（仅法律名词遗赠，缺动词设计/想出）、`grant`（缺动词授予/准予）、`crawl`（缺动词爬行）、`lobby`（缺大厅）、`sour`（缺形容词酸的）、`plus`（缺介词/名词主义）、`evolve`（首义 `work out` 偏弱）、`sensible`（缺明智的）、`trash`（首义为 `worthless people` 而非垃圾）。
  - `critical` 中文「危急的，临界的；危急的，危象的」重复「危急的」。
- **结论**：覆盖数量达到 R3 返工目标，台账诚实，工程/结构/哈希/A6/隔离/D2/UI 全部通过；但**全库逐词语义审校尚未完成，仍有真实错义**，不满足“词典内容质量可直接发布”的标准。

---

## 八、可先行评审的模块与建议返工顺序

### 8.1 可先行评审/合并评审的模块

- 阶段一 7 组探针 77/77，浏览器回归除 W7 3 项外 325/328；
- 内置浏览器与 WebView2：25 项全 true、`denied=[]`，Rust 测试 2/2，Beta 离线编译通过，PBROWSER 23/23；
- D1（18/18）、D2（11/11）、Coach B01–B10（45/45）、F4 取消卡刷新（3/3）、F6 待判题一致性（audit 10/10 中相关项 + B09 4/4）；
- 评测执行器门禁与回环机制（快速/慢响应/英语/无 OPTIONS/脱敏）；
- 词典工程、结构清理、A6、隔离构建与覆盖目标；
- F7 的密钥扫描、Logo 布局与契约守护修复。

### 8.2 建议返工顺序（不在本次复验中修改产品代码）

1. **R4-01（最高优先，安全）**：修复 `clauseAuthorizesSaveNoteDestination` 对裸目的地短语的过度授权。建议：
   - 仅在同一用户轮次内、且存在明确的保存对象/动作（如「把刚才那段保存到…」「存成笔记，存到…」）时作为组合条件；
   - 取消澄清后的跨轮续答必须继续被拦截；`hasPostCancellationDirectAuth` 只能检查**本轮**用户明确重新发起的保存授权，不得把模型续答旧澄清时的裸「存到课程」视为新授权；
   - 增加 W7 取消后「存到课程」、取消后「保存刚才那段，存到课程」、取消后「重新明确委托」等回归测试，并确保写入标题/内容不取自取消句。
2. **R4-02（阻断合并，功能）**：修复 `hasReportedLeadDelegation` 的 `quoteLead` 正则，避免把名词「要点」「要求」「需要」内部的「要」当作转述动词（可用边界/排除词或要求动词后不能紧跟 `点/求/素` 等），恢复 K6「把要点做成一张闪卡」等合法制卡请求；把 [r4-k6-variants.test.ts](docs/reports/personal-agent-234-acceptance-r4/scripts/r4-k6-variants.test.ts) 10 个变体纳入正式回归。
3. **R4-03（非安全）**：扩展保存目的地识别以支持否定另一课程后的短句「存/保存/记 + 课程名」，补齐 `R4-B2-SHORT-SWAP-DIAG` 4 个用例。
4. **F5 内容**：继续按台账清理 pending 高频/词书词，优先修 `collaboration`、`vegetarian`、`race` 及 9 个英文义残缺词；完成前不得将词典内容标为“已全库审校”。
5. **F7 工程清理**：删除根目录未跟踪 0 字节文件 `[h`（或确认来源后移入 quarantine），避免提交时混入。
6. **走查脚本**：在 `verify-dictionary-ui.mjs` 阅读页点击前增加阅读器交互就绪等待，消除偶发时序超时。

---

## 九、证据索引（主要文件）

- **快照与差异**：[snapshot-before.json](docs/reports/personal-agent-234-acceptance-r4/snapshot-before.json)、[snapshot-after.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-after.json)、[snapshot-r3-to-r4-diff.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-r3-to-r4-diff.json)、[snapshot-before-after-compare.json](docs/reports/personal-agent-234-acceptance-r4/logs/snapshot-before-after-compare.json)
- **基线命令日志**：[check.log](docs/reports/personal-agent-234-acceptance-r4/logs/check.log)、[npm-test-clean.log](docs/reports/personal-agent-234-acceptance-r4/logs/npm-test-clean.log)、[build-prod.log](docs/reports/personal-agent-234-acceptance-r4/logs/build-prod.log)、[build-beta.log](docs/reports/personal-agent-234-acceptance-r4/logs/build-beta.log)、[release-scan-prod.log](docs/reports/personal-agent-234-acceptance-r4/logs/release-scan-prod.log)、[release-scan-beta.log](docs/reports/personal-agent-234-acceptance-r4/logs/release-scan-beta.log)、[cargo-test.log](docs/reports/personal-agent-234-acceptance-r4/logs/cargo-test.log)、[beta-cargo-check.log](docs/reports/personal-agent-234-acceptance-r4/logs/beta-cargo-check.log)、[webview2-desktop.log](docs/reports/personal-agent-234-acceptance-r4/logs/webview2-desktop.log)
- **走查结果**：[walk-orchestrator-summary.json](docs/reports/personal-agent-234-acceptance-r4/walk-orchestrator-summary.json)、`results-walk1..9*.json`、[results-p234.json](docs/reports/personal-agent-234-acceptance-r4/results-p234.json)、[results-d1.json](docs/reports/personal-agent-234-acceptance-r4/results-d1.json)、[results-walk-coach.json](docs/reports/personal-agent-234-acceptance-r4/results-walk-coach.json)、[results-f4-cancel.json](docs/reports/personal-agent-234-acceptance-r4/results-f4-cancel.json)、[results-independent-extra.json](docs/reports/personal-agent-234-acceptance-r4/results-independent-extra.json)
- **关键失败证据**：[W7-12c-cancelled-continuation-blocked.png](docs/reports/personal-agent-234-acceptance-r4/W7-12c-cancelled-continuation-blocked.png)、[W7-13-explicit-note-after-cancel.png](docs/reports/personal-agent-234-acceptance-r4/W7-13-explicit-note-after-cancel.png)、[P123-04-refusal.png](docs/reports/personal-agent-234-acceptance-r4/P123-04-refusal.png)、[results-walk7.json](docs/reports/personal-agent-234-acceptance-r4/results-walk7.json)、[results-p234.json](docs/reports/personal-agent-234-acceptance-r4/results-p234.json)
- **独立对抗与探针**：[fresh-r4-results.json](docs/reports/personal-agent-234-acceptance-r4/fresh-r4-results.json)、[r4-fresh-adversarial.test.ts](docs/reports/personal-agent-234-acceptance-r4/scripts/r4-fresh-adversarial.test.ts)、[r4-k6-probe.test.ts](docs/reports/personal-agent-234-acceptance-r4/scripts/r4-k6-probe.test.ts)、[r4-k6-variants.test.ts](docs/reports/personal-agent-234-acceptance-r4/scripts/r4-k6-variants.test.ts)、[adversarial-results.json](docs/reports/personal-agent-234-acceptance-r4/adversarial-results.json)、[extra-adversarial-results.json](docs/reports/personal-agent-234-acceptance-r4/extra-adversarial-results.json)、[audit-confirm-results.json](docs/reports/personal-agent-234-acceptance-r4/audit-confirm-results.json)、[fresh-r3-results.json](docs/reports/personal-agent-234-acceptance-r4/fresh-r3-results.json)
- **评测/回环**：[loopback-r4-summary.json](docs/reports/personal-agent-234-acceptance-r4/loopback-r4-summary.json)、[eval-mock.json](docs/reports/personal-agent-234-acceptance-r4/eval-mock.json)、[eval-real-loopback-fast.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-fast.json)、[eval-real-loopback-slow.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-slow.json)、[eval-real-loopback-english.json](docs/reports/personal-agent-234-acceptance-r4/eval-real-loopback-english.json)
- **D2/Logo/词典 UI**：[d2-independent.json](docs/reports/personal-agent-234-acceptance-r4/d2-independent.json)、[logo-overlap-report.json](docs/reports/personal-agent-234-acceptance-r4/logo-overlap-report.json)、[ui-dictionary-report-run3.json](docs/reports/personal-agent-234-acceptance-r4/ui-dictionary-report-run3.json)
- **词典**：[independent-dict-summary.json](docs/reports/personal-agent-234-acceptance-r4/dict/independent-dict-summary.json)、[full-scan-r4.json](docs/reports/personal-agent-234-acceptance-r4/dict/full-scan-r4.json)、[structure-scan-r4.json](docs/reports/personal-agent-234-acceptance-r4/dict/structure-scan-r4.json)、[build-outdir-check.json](docs/reports/personal-agent-234-acceptance-r4/dict/build-outdir-check.json)、[fresh-sample-review-r4.md](docs/reports/personal-agent-234-acceptance-r4/dict/fresh-sample-review-r4.md)
- **独立脚本**：`scripts/snapshot.mjs`、`run-all-walks.mjs`、`run-loopback-r4.mjs`、`run-f4-walk.mjs`、`r4-fresh-adversarial.test.ts`、`r4-k6-probe.test.ts`、`r4-k6-variants.test.ts`、`r3-dict-full-scan.mjs`、`audit-dict-independent.mjs`、`verify-d2-independent.mjs`、`verify-dict-outdir.mjs`、`verify-logo-overlap.mjs`、`scan-dict-structure.mjs`、`dump-dict-sample.mjs`、`check-beta-desktop.mjs`、`scan-build-secrets.mjs` 等，均位于 [docs/reports/personal-agent-234-acceptance-r4/scripts/](docs/reports/personal-agent-234-acceptance-r4/scripts/)。

---

## 十、最终判定

- **整仓合并提交：不可以。** 必须先修复 R4-01 取消后未授权写入与 R4-02 K6 合法制卡误拒，并处理 R4-03 短句残留及根目录 `[h` 清理。
- **发布（Beta / 正式版）：不可以。** 除上述代码回归外，B5 真实模型教学质量无有效授权与实测结果，F5 词典内容仍有未审词错义与英释残缺。
- **说明**：本次复验未修改产品代码、未提交或推送 Git、未安装依赖、未访问任何外部网络；全部结论基于上述固定快照、独立脚本与回环证据。