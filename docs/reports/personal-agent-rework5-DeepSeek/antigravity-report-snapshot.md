# Personal Agent 第五轮核心修复报告（Antigravity）

日期：2026-12-21  
对应任务书：`docs/requests/personal-agent/REWORK-5.md`  
对应复验报告：`docs/reports/personal-agent-retest4-Codex.md`

## 一、问题根因定位

`src/lib/agent/authz.ts` 原 `normalizeDegreeAdverbs` 中的 `COMPARATIVE_DEGREE_ADV_RE` 存在两处结构性缺陷：

1. **单字前瞻字符类误收多字形容词拆字**：原正则将 `糊涂抽象复杂基础...` 等多字词直接放进 `[...]` 字符类，导致「复」（复变函数）、「常」（常微分方程）、「抽」（抽象代数）、「基」（基础物理）等单字都会把前方的对比动词「比较」替换为 `' 很 '`。
2. **未区分程度副词与课程名 / 复合名词词头**：`高`、`大`、`多`、`深`、`偏`、`热`、`近`、`新`、`重` 等单字既可能作程度形容词，也可能是课程名或复合名词首字（「**高**等数学」「**高**数」「**高**等代数」「**大**学物理」「**多**元微积分」「**深**度学习」「**偏**微分方程」等）。因此「帮我比较高等数学讲义和本讲对极限的定义。」被归一成「帮我 很 高等数学讲义…」，对比动词消失，被宿主误拒绝。
3. **课程全称 / 缩写别名未统一进基础候选匹配**：原 `expandKnownCourseVariants` 仅在部分路径里展开了 `高等数学↔高数`、`数学分析↔数分`、`线性代数↔线代`；若数据库课程名为「高等数学」而用户说「比较高数讲义…」，基础匹配函数 `matchesCourseInText` / `courseNamePattern` 仍可能不一致。

## 二、修复方式与改动范围

本轮严格遵循最小范围原则，**仅修改了以下 2 个代码 / 测试文件**（外加本报告）：

1. [`src/lib/agent/authz.ts`](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/authz.ts)
   - **双向课程别名对齐**：新增 `COURSE_ABBREV_ALIASES`（仅包含无歧义高校常见缩写：`高等数学↔高数`、`数学分析↔数分`、`线性代数↔线代`、`高等代数↔高代`、`大学物理↔大物`），并统一收敛进 `courseNameCandidates`，使 `expandKnownCourseVariants`、`matchesCourseInText`、`courseNamePattern`、`stripNonMaterialCourseEntities` 与 `hasExplicitCourseRefusal` 行为一致。
   - **重构 `normalizeDegreeAdverbs(clauseText, protectedCourseNames = [])`**：
     - 先保护传入的已知课程名及其别名（`protectedVariants.some((v) => afterLower.startsWith(v))` 直接保留「比较」动词）；
     - 拆分为四类精准规则，不再使用混杂多字词的单字字符类：
       - `DEGREE_STATIVE_PHRASE_RE`：无歧义多字心理/状态动词与程度形容词（如 `喜欢`/`担心`/`容易`/`好懂`/`难懂`/`偏难`/`枯燥`/`有趣` 等，`像(?!素)` 避免误伤像素）；
       - `DEGREE_MULTI_ADJ_RE`：可能作为课程或名词前缀的多字形容词（如 `抽象`/`复杂`/`基础`/`简单`/`重要`/`关键` 等），仅当后接谓词边界、助词、程度补语或评价补语时才归一为 `' 很 '`；
       - `DEGREE_SINGLE_ADJ_BOUNDARY_RE`：单字可分级形容词，仅当后接谓词边界、助词或程度补语时才归一（避免误伤 `高等数学`/`大学物理`/`多元微积分`/`深度学习`/`偏微分方程`/`重点`/`难点` 等词头；`点` 限定为 `一点` 或句尾/助词前 `点`）；
       - `DEGREE_EVAL_COMPLEMENT_RE`：`[难好易]` + 动作补语（`懂`/`理解`/`学`/`证`/`做` 等）。
     - **未放宽**跨课三要素绑定，**未按**「后文含讲义/定理等资料词即保留比较」做危险豁免，确保「在高等数学讲义里比较难的定理先跳过，只讲本讲。」仍会被归一并拦截。
   - **同步全部 5 处调用点与背景词正则**：
     - `clauseAuthorizesCrossCourseRead`、`hasPairedTopicCrossCourseRead`、`hasAmbiguousNamedCourseAction`、`authorizeCrossCourseTransmission`、`hasCrossCourseLookupCue` 均传入当前目标与已知其他课程名列表；
     - 将 `hasPairedTopicCrossCourseRead` 中 `forbiddenBackgroundWordRe` 的 `(?:...|比较|...|较)(?:难|...)` 收紧为 `(?:...|(?<!比)较)\s*(?:难|...)`，匹配 `' 很 难'` 的同时避免把「比较深度学习讲义」「比较多元微积分讲义」误判为背景评价词。

2. [`src/lib/agent/agent.test.ts`](file:///c:/Users/21715/Desktop/learningosNext/src/lib/agent/agent.test.ts)
   - 在 `A22 (rework4)` 之后、`A19 (rework P1-1 reopen)` 之前新增 `A23 (rework5)`，包含：
     - **21 项直测正例**（`authorizeCrossCourseTransmission` 返回 `{ allowed: true }`）：涵盖 `高等数学`/`高数`/`数学分析`/`高等代数`/`大学物理`/`深度学习`/`复变函数`/`常微分方程`/`偏微分方程`/`抽象代数`/`基础物理`/`多元微积分` 与 `讲义`/`笔记`/`课件`/`资料`/`板书` 组合，含全称↔别名交叉匹配、多课程并列宾语、分句配对以及 `对比`/`比较一下`/`对照` 对照组。
     - **20 项直测反例**（返回 `{ allowed: false, kind: 'denied' }`）：涵盖「数学分析比较难/很难」「高等数学/高数比较难」「高等数学要求比较高」「高数内容比较多」「高等数学讲义里比较难懂的极限定义我还没看」「在高等数学讲义里比较难的定理先跳过，只讲本讲」「高等数学比较抽象/基础」「高等数学和数学分析哪个比较难？」「数学分析/高数比较难，帮我对比另一门课讲义…」「我在找高等数学/数学分析老师的办公室」及 `高等代数`/`大学物理`/`复变函数`/`抽象代数` 同类程度副词反例。
     - **端到端 `sendChatMessageStream` 验证**（数学分析课堂）：3 项正例（「帮我比较高等数学讲义和本讲对极限的定义。」「帮我比较高数讲义和本讲对极限的定义。」「帮我比较高等数学笔记和本讲的笔记。」）首轮不含 `TAG-CALC-ONLY`、授权后二轮含 `TAG-CALC-ONLY` 且零写入；3 项反例（「高等数学比较难，先讲讲本讲极限。」「高等数学要求比较高，先讲讲本讲。」「在高等数学讲义里比较难的定理先跳过，只讲本讲。」）全程不含 `TAG-CALC-ONLY`。

未修改：`src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts`、`src/lib/agent/tools.ts`、`src/lib/agent/policy.ts`、任何 UI 文件、`package.json` 及任何 Codex 验收目录。

## 三、验证结果

全部命令均在隔离合成数据下通过 `pwsh -NoProfile -Command` 执行，退出码均为 `0`：

| 检查项 | 命令 | 结果 |
|---|---|---|
| 第四轮新增独立验收 | `npm test -- --config docs/reports/personal-agent-retest4-Codex/scope2.config.mjs --reporter=verbose` | **12/12 通过**（1.57s） |
| 第三轮独立验收 | `npm test -- --config docs/reports/personal-agent-retest3-Codex/scope.config.mjs --reporter=verbose` | **13/13 通过**（1.57s） |
| 第三轮前序独立验收 | `npm test -- --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose` | **9/9 通过**（1.57s） |
| 第二轮独立验收 | `npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose` | **8/8 通过**（1.46s） |
| 第一轮独立验收 | `npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose` | **10/10 通过**（1.49s） |
| PDF 独立验收 | `npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose` | **1/1 通过**（1.49s） |
| 类型检查 | `npm run check` | **退出 0，`svelte-check found 0 errors and 0 warnings`** |
| 全量单元测试 | `npm test` | **169 个测试文件，1305/1305 通过**（28.34s；随后仅补齐新增测试辅助函数 `makeSpace` 缺失的 `description: ''` 类型字段，并复跑 `src/lib/agent/agent.test.ts` **22/22 通过**，3.29s） |
| 生产构建 | `npm run build` | **退出 0，616 modules transformed，12.53s**（`authz-DvNC6pQ3.js` 39.24 kB、`study-agent-BUjIxXW8.js` 46.53 kB 保持独立懒加载分块；既有 WASM / `module` 外置 / 400 kB 分块提示未变） |
| Codex 验收目录只读校验 | `git diff --name-only docs/reports/personal-agent-Codex docs/reports/personal-agent-retest-Codex docs/reports/personal-agent-retest2-Codex docs/reports/personal-agent-retest3-Codex docs/reports/personal-agent-retest4-Codex` | **输出为空**（未改动任何验收材料） |

注：本轮曾因 `agent.test.ts` 新增的 `makeSpace` 缺少 `StudySpace` 必填字段 `description` 与误填 `category: 'course'` 触发过两次 `svelte-check` 报错，已修正为 `category: 'math'` 并补全 `description: ''` / `status: 'active'` / `isFavorite: false` / `updatedAt: 1` 后重新通过 `npm run check`（0 errors, 0 warnings）与 `src/lib/agent/agent.test.ts`（22/22）。该改动仅涉及测试夹具类型，不影响运行时代码或生产构建。

## 四、剩余限制与联调说明

- 本轮未改变公共接口、事件结构或拒绝/澄清文案格式，UI 与 `toolEvents.ts` 无需额外配合修改；DeepSeek 可据此报告直接开始第五轮隔离浏览器复跑与新增「比较 + 高等数学/高数」正例走查。
- `COURSE_ABBREV_ALIASES` 仅收录了 5 组无歧义高校常见数学/物理课程缩写（未收录可能与知识点混用的缩写）；对于表外课程名，仍以数据库原名和去括号名进行精确保护，同时依靠 `DEGREE_SINGLE_ADJ_BOUNDARY_RE` 与 `DEGREE_MULTI_ADJ_RE` 边界规则防止常见学科名首字被误归一。
- 极端口语省略句（如完全没有谓词边界的「比较难定义」类名词短语修饰）仍受限于规则层静态句法，未连接真实大模型评估误判率。
