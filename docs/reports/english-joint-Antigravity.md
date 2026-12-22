# Learning OS 英语板块联合开发报告（Antigravity 核心与数据层）

> 撰写人：Antigravity（AI 核心、数据层、工具调用、词典数据与构建工具）
> 依据：[english-joint.md](../requests/english-joint.md)、[Coach PLAN](../requests/english-coach/PLAN.md)、[词典 PLAN](../requests/learning-dictionary/PLAN.md)、[english-review-split.md](../requests/english-review-split.md)
> 声明：本报告仅记录实际实现、本地实测结果与客观待验证项，**不签署验收结论**（由 Codex 统一独立验收）。

---

## 一、总体交付范围与完成情况

### 1. 项目一：英语 Coach 智能化改造（全阶段一次交付）
- **自然语言 Agent Harness 与 12 个受控工具**：替换原先依赖关键词与正则抢先拦截的路由逻辑；仅保留极窄边界的纯/混合停播与显式拒绝录音/保存快路径（`src/lib/english-coach/fast-path.ts`），其余全部交由具备多轮教学规划、最多 3 步工具链执行与 `turnSeq`/过期令牌撤销机制的轻量级 Harness（`src/lib/english-coach/harness.ts`、`src/lib/english-coach/tools.ts`）处理。
- **工作台全量上下文与隐私边界**：`src/lib/english-coach/context-builder.ts` 校验 `taskId`/`materialId`/文本选区与字符偏移归属，支持文章段落范围定位（如“末两段”）、草稿版本检查、真实播报位置感知，以及显式 `insufficientEvidence` 隔离，禁止将个人日志或无关历史注入非相关请求或外发，禁止传音频 Blob。
- **分材料草稿隔离、遗留认领与精准任务恢复**：`src/lib/english-coach/store.ts` 采用按材料隔离键（`${sessionId}:${mode}:m:${materialId}` / `:none`）、乐观并发版本校验与原子状态分离，区分“恢复原任务（`resumeEnglishCoachTask`）”与“携带当前材料切换（`carryMaterial`）”，并保留历史无材料旧草稿于 `unassignedDrafts` 供显式认领（`assignEnglishCoachLegacyDraft`），绝不静默丢弃或跨材料串稿。
- **核心教学业务引擎**：
  - 自由生成与改写素材（`material-gen.ts`）：支持英文、中文翻译素材、双语对照、对话、演讲、长短篇等多体裁与等级调整，上限 80 块并标记 `truncated`。
  - 结构化出题与盲答机制（`quiz-engine.ts`）：支持 CET-4 / CET-6 / 自由出题与逐题/全量展示；未答题/未揭示前隐藏答案；`requestEnglishCoachQuizHint` 只给推理线索不泄密；判题返回解析与校验过不越界的 `evidence: { blockIndex, quote }`。
  - 跟读评分联动（`speaking-coach.ts`）：对接真实 `PronunciationResult` 做弱词与弱音素诊断并记录对比进步，**无发音得分或缺失语音包时绝不编造评分**。
  - 分级写作/翻译陪练与批改（`writing-coach.ts` & `english.ts` / `english-store.ts`）：支持多级难度与只给提示模式（`hintOnly` 不覆写用户草稿、不污染评分记录）。
  - 个人表达库与二次确认门控（`expression-coach.ts`）：写库动作经 `pendingAction` 确认门控，`confirmEnglishCoachAction(sid, id, false)` 拒绝保存时不写入数据库。
  - 真实证据个性化（`personalization.ts`）：联动近期阅读、生词、复习与真实错题记录；证据不足时返回 `insufficientEvidence: true`，绝不凭空编造薄弱点。
  - 全链路异常与离线降级：无 AI 配置、模型异常、超时或非法工具调用时返回可操作降级回复，并保证基础切模式、离线查词、客观选择题判题与既有状态不受破坏。

### 2. 项目二：学习词典全面精修（全阶段一次交付）
- **Codex 基线 100% 保留**：在 `scripts/dict-learner.mjs` 中保持 `phonetics`（207 条音标补充）与 `definitions`（123 条释义修订）优先权与完整导出，并由 `scripts/dict-learner.test.mjs` 回归锁定。
- **三口径基线扫描与异常溯源**（`scripts/dict-learner/audit.mjs`、`anomalies.mjs`）：
  - 全量扫描 889（CET-4+6 高频去重）、10,180（11 本内置词书去重，共 17 个 JSON 分片文件）及 58,226（全离线词库）结构健康度。
  - 完成 `wil`、`mis`、`com`、`cal`、`pre`、`reservior` 溯源：`wil`（freq 5，例句 `willing`）、`mis`（freq 7，例句 `missed`）、`com`（freq 7，例句 `coming`）、`cal`（freq 21，例句 `calling`）均确认源自 `cet6-high.csv` 上游词形切分截断；`pre`（freq 6）为构词前缀 `pre-`；`reservior` 为 ECDICT 拼写错误词条（含 `cet4` 标签）。全部保留词书主键以防破坏学习记录，不伪造音标，并在扩展层标注 `anomaly` 引导说明。
- **系统精修与全库规则清洗**（`structural-rules.mjs`、`high-freq-889.mjs`、`books-10180-curation.mjs`、`full-dict-highrisk.mjs`）：
  - 纠正 `abnormalIpa`（全库 `606 → 0`）、清理 `unexpectedMarkupOrEscape`（`529 → 0`）、清理过时 DOS/无效标签（`34 → 7`，889/10,180 口径均为 `0`）、合并重复义项（全库 `1359 → 44`，889 口径 `28 → 0`，10,180 口径 `279 → 1`）、解决高频屈折回退首义及专名干扰（889 与 10,180 口径 `firstIsProperName` 与 `firstIsInflectionOnly` 均清零）。
- **按需扩展包与语境查词联动**：
  - 产出 `public/dict/ext/[a-z].json` 与 `meta.json`（4,902 词条，涵盖 889 高频 874/889 搭配/原创双语例句/辨析/派生等，与 10,180 词书 4,318/10,180 扩展）。
  - 实现 `src/lib/dict/learner-ext.ts`（按首字母懒加载 + Cache API `lo-dict-ext-v1` 离线缓存 + 无缓存静默降级 `null`）与 `src/lib/dict/context-sense.ts`（纯本地搭配展开匹配、大小写区分 `Polish`/`polish`、熟词僻义线索与分词性读音识别，并通过 `src/lib/index.ts` 与 Coach/词卡共用）。

### 3. 收尾分流任务（[english-review-split.md](../requests/english-review-split.md) 第 3 条）
- 更新 `src/lib/notifications.ts`：复用 `dueCount`（`review.ts`）与 `dueFlashcardCount`（`flashcards.ts`），将原先混用的 `review_due:` 拆分为：
  - 生词到期：`dedupeKey = "review_due_words:<YYYY-MM-DD>"`，`actionRoute = "#/review?tab=words"`；
  - 知识闪卡到期：`dedupeKey = "review_due_cards:<YYYY-MM-DD>"`，`actionRoute = "#/review?tab=cards"`。
- 保留历史前缀 `review_due:` 于 `DERIVED_DEDUPE_PREFIXES` 中，确保升级后旧通知自动软关闭（`dismissed: true`），不重复提醒、不误跳、不删记录，并已扩充 `src/lib/notifications.test.ts` 验证 `0/6`、`3/0`、`3/6`、`0/0`、多课程、未归属、软删除与跨日场景。

---

## 二、文件变更与协同边界清单

### 1. Antigravity 修改/新增文件
- **契约与文档**：`src/lib/types.ts`（向后兼容增量扩展）、`src/lib/index.ts`（增量导出与懒加载包装）、`src/lib/contract.test.ts`（增量契约断言）、`docs/requests/english-joint-api.md`、`docs/reports/english-joint-Antigravity.md`。
- **Coach 核心与扩展**：
  - 修改：`src/lib/english-coach.ts`、`src/lib/english.ts`、`src/lib/english-store.ts`、`src/lib/english-coach.test.ts`
  - 新增：`src/lib/english-coach/{shared,store,fast-path,context-builder,material-gen,quiz-engine,speaking-coach,writing-coach,expression-coach,personalization,tools,harness}.ts`、`src/lib/english-coach/{harness,workflows}.test.ts`
- **通知分流**：`src/lib/notifications.ts`、`src/lib/notifications.test.ts`。
- **词典运行时加载与语境匹配**：`src/lib/dict/learner-ext.ts`、`src/lib/dict/context-sense.ts`、`src/lib/dict/learner-ext.test.ts`。
- **词典构建、精修与审计脚本**：
  - 修改：`scripts/build-dict.mjs`、`scripts/dict-learner.mjs`、`scripts/dict-learner.test.mjs`
  - 新增：`scripts/dict-learner/{audit,anomalies,structural-rules,high-freq-889,books-10180-curation,full-dict-highrisk,build-extensions,export-audit}.mjs`、`scripts/dict-learner/extensions-data/{heteronyms,secondary-senses,confusables,anomalies-meta,word-families,collocations,collocations-a-f,collocations-g-p,collocations-q-z,examples,examples-a-f,examples-g-p,examples-q-z}.mjs`
- **词典产出与审计报告**：
  - 重建基础分片：`public/dict/[a-z].json`、`public/dict/meta.json`（保留 `public/dict/LICENSE-ECDICT.txt` 与 17 个 `src/lib/wordbooks/data/*.json` 原主键零改动）
  - 新增扩展分片：`public/dict/ext/[a-z].json`、`public/dict/ext/meta.json`
  - 新增机读审计：`docs/reports/english-joint-Antigravity/{audit-baseline,audit-after,anomalies-trace,high-freq-889,wordbooks-10180,comparison-samples}.json`
- **协同隔离**：Antigravity 未修改 DeepSeek 负责的任何 `.svelte` 或前端测试文件，未修改 `package.json` / `package-lock.json`，未执行任何 Git 写操作。

---

## 三、共享接口清单（`src/lib/index.ts` 与 `src/lib/types.ts`）

- **既有接口 100% 兼容保留**：`lookup`、`exactEntry`、`listDictionaryWords`、`getCachedEnSenses`、`saveCachedEnSenses`、`explainInContext`、`sendEnglishCoachMessage`、`saveEnglishCoachDraft`、`getEnglishCoachDraft`、`switchEnglishCoachMode`、`gradeWriting` 等签名及 v10 备份结构全部向后兼容。
- **Coach 新增导出函数**（全部经 `src/lib/index.ts` 动态懒加载导入）：
  - `resumeEnglishCoachTask(sessionId, taskId)`
  - `listEnglishCoachDrafts(sessionId, opts?)`
  - `assignEnglishCoachLegacyDraft(sessionId, draftId, materialId)`
  - `updateEnglishCoachTaskConfig(sessionId, patch)`
  - `updateEnglishCoachSessionPreferences(sessionId, patch)`
  - `recordEnglishCoachPronunciation(sessionId, input)`
  - `generateEnglishCoachQuiz(sessionId, opts?)`
  - `requestEnglishCoachQuizHint(sessionId, questionId)`
  - `submitEnglishCoachQuizAnswer(sessionId, questionId, answer)`
  - `gradeEnglishCoachDraft(sessionId, opts?)`
  - `getEnglishCoachEvidenceProfile(opts?)`
  - `confirmEnglishCoachAction(sessionId, proposalId, approved)`
- **词典扩展与语境查词新增导出函数**（全部经 `src/lib/index.ts` 动态懒加载导入）：
  - `lookupLearnerExtension(word): Promise<DictLearnerExtension | null>`
  - `getDictLearnerMeta(): Promise<DictLearnerExtMeta | null>`
  - `matchContextSense(entry, sentence, ext?): Promise<DictContextMatch | null>`
  - `lookupWithLearnerDetails(word, opts?): Promise<RichLookupResult>`

详细类型定义、请求/返回示例与降级约定维护在 [english-joint-api.md](../requests/english-joint-api.md)。

---

## 四、学习词典三口径前后对比与扩展覆盖率

### 1. 三口径基础词典质量变化（`audit-baseline.json` vs `audit-after.json`）

| 指标 | 889 高频（前 → 后） | 10,180 词书去重（前 → 后） | 58,226 全库（前 → 后） | 说明 |
|---|---|---|---|---|
| 词条总数 | 889 → 889 | 10,180 → 10,180 | 58,226 → 58,226 | 词书主键零增删 |
| 缺失音标（`noIpa`） | 1 → **1** | 1 → **1** | 10,658 → **10,656** | 仅余 `wil`（截断片段，不伪造音标） |
| 异常音标（`abnormalIpa`） | 9 → **0** | 102 → **0** | 606 → **0** | 去除音节分隔点/非法空格 |
| 首义为专名人名（`firstIsProperName`） | 3 → **0** | 4 → **0** | 3,169 → **2,316** | 高频与 11 本词书清零 |
| 首义仅屈折说明（`firstIsInflectionOnly`） | 6 → **0** | 26 → **0** | 2,100 → **152** | 补全独立常用义 |
| 全词条无词性标注（`noPosAtAll`） | 7 → **0** | 46 → **0** | 7,224 → **7,172** | 词书范围全部补齐词性 |
| 重复义项（`duplicateMeaning`） | 28 → **0** | 279 → **1** | 1,359 → **44** | 全库大幅去重；词书仅余 `layering`（多词性不同语体） |
| 意外标记/转义（`unexpectedMarkupOrEscape`） | 0 → **0** | 0 → **0** | 529 → **0** | 全部清理 `<...>` / 异常转义 |
| 过时 DOS/无效标签（`obsoleteOrWebTag`） | 3 → **0** | 18 → **0** | 34 → **7** | 词书高频 `device/erase/shift` 等全清 |

### 2. 逐条审校与基线区分（`high-freq-889.json` & `wordbooks-10180.json`）

| 归类状态 | 889 高频词分布 | 10,180 词书去重分布 | 边界说明 |
|---|---|---|---|
| `retained_codex` | 25 | 226 | 保留 Codex 既有 207 音标 / 123 释义基线，**不计入本轮新增** |
| `curated_revised` | 113 | 336 | Antigravity 本轮精修常用核心义排序 / 音标校准 |
| `rule_cleaned` | 28 | 438 | 全库确定性结构清洗（可复现规则） |
| `anomaly_flagged` | 5 | 9 | `wil/mis/com/cal/pre`（889 内 5 项）+ `Polish/Pole/China/AM` 或大小写/拼写标记 |
| `retained_verified` | 718 | 9,171 | 经结构检查与词书覆盖校验确认原释义可用并保留 |

### 3. 扩展包覆盖率统计（`public/dict/ext/meta.json`，版本 `ext-bedcbcbe479c`）

- 扩展包总词条：**4,902 条**；**所有英文例句均由本轮原创撰写（`source: "original"`），未复制商业词典受限内容，未调用付费外部 API 批量生成**。

| 扩展字段 | 889 高频词（已覆盖 / 总词数） | 10,180 词书去重（已覆盖 / 总词数） | 说明 |
|---|---|---|---|
| 任意扩展内容 | **874 / 889 (98.3%)** | **4,318 / 10,180 (42.4%)** | 未覆盖的 15 词为 889 中的纯专名人名地名（如 `Andrew, California, Daniel...`） |
| `collocations`（高频搭配） | **865 / 889 (97.3%)** | 900 / 10,180 (8.8%) | 覆盖 889 全有效实词 + 核心多义词 |
| `examples`（原创双语例句） | **866 / 889 (97.4%)** | 901 / 10,180 (8.9%) | 全中文+英文双语例句，支持学习与语境对照 |
| `derivations`（派生关系） | **462 / 889 (52.0%)** | **3,679 / 10,180 (36.1%)** | 经 58,226 词库实词校验与假阳性黑名单过滤 |
| `confusables`（易混词辨析） | 69 / 889 (7.8%) | 365 / 10,180 (3.6%) | 双向关联辨析说明 |
| `secondarySenses`（熟词僻义） | 11 / 889 (1.2%) | 136 / 10,180 (1.3%) | 含触发线索（`cue`）支持语境高亮定位 |
| `pronunciations`（分词性读音） | 17 / 889 (1.9%) | 104 / 10,180 (1.0%) | 含异读词如 `record`、`present`、`produce` 等 |
| `anomaly`（异常/截断提醒） | 5 / 889 (0.6%) | 9 / 10,180 (0.1%) | `wil, mis, com, cal, pre, reservior` 与大小写提醒 |

---

## 五、体积、性能与首屏/离线影响

1. **基础离线词典（`public/dict/`）**：
   - 双次连续运行 `node scripts/build-dict.mjs` 输出完全一致，`meta.json` `buildDate = 2026-12-20`，58,226 条词条。
   - 构建日志实测总字节 **10,977,996 bytes**（严格低于 `12,000,000 B` 预算上限）；最大分片 `s.json` 为 **1,225,424 bytes**（严格低于 `1,500,000 B` 单片上限）。
2. **学习扩展包（`public/dict/ext/`）**：
   - 双次连续运行 `node scripts/dict-learner/build-extensions.mjs` 输出版本与全部 26 个分片 SHA-256 哈希 100% 一致（`version = ext-bedcbcbe479c`）。
   - 26 个扩展分片总大小 **1,212,612 bytes**（约 1.16 MB），最大单片 **147,434 bytes**（约 144 KB）。
   - 采用首字母按需懒加载 + 内存缓存 + Cache API（`lo-dict-ext-v1`）离线回退，**不进入 Vite 首屏入口 bundle**，离线无缓存时静默返回 `null` 不阻塞基础查词。
3. **Vite 生产构建产物（`npm run build`）**：
   - 596 模块打包完成，耗时 11.65s。
   - 入口主包 `dist/assets/index-PwI0oOYb.js` 为 **439.05 kB（gzip: 151.08 kB）**；Coach 独立拆包 `dist/assets/english-coach-DabaN9XA.js` **87.21 kB（gzip: 29.36 kB）**；`pdf` 拆包 **414.89 kB（gzip: 123.13 kB）**（保持懒加载）。

---

## 六、验证命令与实测结果（最后一次编辑后全量实测）

| 验证项 | 命令 | 实测结果 | 备注 |
|---|---|---|---|
| 确定性双次构建 | `node scripts/build-dict.mjs`（x2）& `node scripts/dict-learner/build-extensions.mjs`（x2） | **通过**（基础与扩展 26 分片哈希 100% 一致） | `ext-bedcbcbe479c`，`58,226` 基础词、`4,902` 扩展词 |
| 类型与组件检查 | `pwsh -NoProfile -Command "npm run check"` | **通过**（0 errors, 0 warnings，25s） | 含所有 `src/lib/**` 及前端并发更新的 Svelte 组件 |
| 全量测试套件（最终通过） | `pwsh -NoProfile -Command "npm test"` | **通过**（**157 个测试文件全部通过，1,178 个测试用例全部通过**，0 跳过，37.62s） | 注：紧前一次全并发跑测试时 `src/lib/stats.test.ts` 因机器并发 CPU 抢占触发 `59.21 ms < 50 ms` 抖动失败 1 次；未修改阈值，紧接着重跑全量 157/157 通过 |
| 专项单测明细 | 含 `contract.test.ts` (264)、`english-coach*.test.ts` (26)、`notifications.test.ts` (3)、`dict-learner.test.mjs` (5)、`learner-ext.test.ts` (3)、`dict/index.test.ts` (23) | **全部通过** | 含旧版 v8/v10 数据兼容与多场景隔离 |
| 生产构建 | `pwsh -NoProfile -Command "npm run build"` | **通过**（596 模块，11.65s，退出码 0） | 已列出主入口及 Coach chunk 体积 |

### 可复现关键验证命令
```powershell
pwsh -NoProfile -Command "node scripts/build-dict.mjs"
pwsh -NoProfile -Command "node scripts/dict-learner/build-extensions.mjs"
pwsh -NoProfile -Command "node scripts/dict-learner/export-audit.mjs"
pwsh -NoProfile -Command "npm run check"
pwsh -NoProfile -Command "npm test"
pwsh -NoProfile -Command "npm run build"
```

---

## 七、已知问题与未验证项（供 DeepSeek 与 Codex 验收参考）

1. **已记录局限与并发负载说明**：
   - `src/lib/stats.test.ts` 在极高并发测试负载下偶发中位耗时略超 `50 ms`（首次全跑出现 `59.21 ms`，复跑全量即通过）；保留原阈值未放宽。
   - `npm run build` 存在一条原有模块复用提示：`english-coach/store.ts` 同时被 `english-coach.ts` 静态导入和 `writing-coach.ts` 动态导入（不影响 `english-coach` 整体作为独立懒加载 chunk 脱离首屏）。
   - `10,180` 词书范围除 889 高频外，其余词书重点补全了多义精修（336 条）、规则清洗（438 条）与派生词族（3,679 条），搭配与原创双语例句目前聚焦于 **889 CET-4/6 核心高频词与重要多义词**（共 900/901 条），非 10,180 全词逐条配例句，已在 `ext/meta.json` 如实披露。
   - `docs/reports/english-joint-Antigravity/comparison-samples.json` 已附带固定种子 `learningos-j05-2026-12-20` 对其余 9 本词书的分层抽样名单，供 Codex 执行 J05 独立抽查。
2. **明确未验证项（需要真实桌面环境/真实设备/前端联合走查）**：
   - 浏览器/Tauri 桌面窗口真实 UI 交互走查（`J01`–`J05` 跨页面按钮点击、桌面 1280×800 与 1024×768 布局检查、高缩放焦点与滚动溢出）与 `Beta 演示 / 无演示` 构建完整人工 UI 验收。
   - 真实外部大模型（DeepSeek / OpenAI / 本地模型服务）在真实阅读、听力出题、分级写作批改多轮教学中的端到端实测（单测使用可控模拟/本地降级与真实契约校验）。
   - 真实浏览器麦克风录音与安装本地 Pronunciada 发音评分包 / ASR 模型后的完整端到端波形与音素打分实测。
   - 全流程最终独立质量验收（待 Codex 综合 `docs/reports/english-joint-DeepSeek.md` 与本报告统一检查并签署 `docs/reports/english-joint-acceptance-Codex.md`）。
