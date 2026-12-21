# 第四轮复验后的转接提示词（第五轮 · 小范围核心修复）

## 背景

第四轮两个数据安全阻断问题均已修复并通过独立复验：旧四轮独立测试 40/40、PDF 1/1、全仓 169 个测试文件 1304/1304、隔离浏览器 W1–W9 与 WA1–WA3 共 310/310 全部通过。只剩一个功能性误判：明确跨课对照里「比较 + 高等数学/高数」被程度副词归一误拦截（不是数据外发）。详见 `docs/reports/personal-agent-retest4-Codex.md`、同名目录的 `scope2.test.ts`、`degree-adverb-probe.json`。

## 给 Antigravity

请做一次小范围核心修复，只动 `src/lib/agent/authz.ts` 及对应测试，不扩大任何授权范围。

问题：`normalizeDegreeAdverbs` 的 `COMPARATIVE_DEGREE_ADV_RE` 按单字前瞻把「比较」换成「很」，`比较` 后紧跟「高」（高等数学/高数）也会被替换，导致「帮我比较高等数学讲义和本讲对极限的定义。」被当成没有对比动词而拒绝跨课只读（报「你在本轮未要求对照或读取『高等数学』的资料」）。同样影响「帮我比较高等数学笔记和本讲的笔记。」；「对比」「比较一下」「比较 高等数学」「用高等数学…对照」均正常。

要求：

1. 程度副词归一不要把「比较 + 课程名（高等数学/高数等）」误判成形容词程度（可先保护已知课程名/资料短语，或仅当「比较」后不是课程名/资料名时才归一）。不得削弱「数学分析比较难/很难」「找数学分析老师办公室」等既有拒绝，不得放宽跨课授权三要素绑定。
2. 用不同课程名（高等数学、高数、数学分析等）和资料载体（讲义/笔记/课件/资料）补回归：正例「帮我比较高等数学讲义和本讲对极限的定义。」「帮我比较高数讲义和本讲对极限的定义。」「帮我比较高等数学笔记和本讲的笔记。」「帮我比较一下高等数学讲义…」应通过；负例仍不发送外课资料。不要只修例句。
3. 运行 `npm run check`、`npm test`、`npm run build`，并复跑四轮独立测试及 `docs/reports/personal-agent-retest4-Codex/scope2.config.mjs`（需 12/12）。用隔离合成数据，不操作 Git、不改 UI、不装依赖，不改 Codex 验收材料。
4. 输出 `docs/reports/personal-agent-rework5-Antigravity.md`，说明修复方式、回归结果和剩余限制；尽快落盘，DeepSeek 据此开始联调。

## 给 DeepSeek（单窗口足够；如需并行可拆两窗口）

保留现有界面，不需要改产品代码（若核心新增/改动拒绝文案需要显示清洗，只在 `src/components/agent/toolEvents.ts` 与 `toolEvents.test.ts` 做，仅显示分类/文案，不在前端判权）。沿用原分工、数据隔离与不操作 Git/依赖的约定。

1. 等 `docs/reports/personal-agent-rework5-Antigravity.md` 出现并确认 `src/` 不再变化。可先准备环境：复制 `docs/reports/personal-agent-retest4-Codex/walk/` 的脚本到你自己的新证据目录，改成你自己的端口/临时目录/日志路径（不要覆盖 Codex 证据和任何旧报告）。
2. 在最终代码上复跑并落新证据：第三轮 W8（3/3）、第四轮 W9（44/44）、WA1–WA3（63/63，脚本 `walk9-r4-scope.mjs`），再新增「比较 + 高等数学/高数」正例走查：在数学分析课堂说「帮我比较高等数学讲义和本讲对极限的定义。」与「帮我比较高数讲义和本讲对极限的定义。」（模拟模型误发 `search(高等数学)`），断言仅在授权后请求带高数私有标记、来源为跨课引用、无写入；并保留「对比…」「比较一下…」对照。
3. 复跑 W1–W7 回归（单窗口约数分钟即可；若开两窗口：窗口 A 做 W8/W9/WA 与新增正例，窗口 B 做 W1–W7，各自独立端口与证据目录）。
4. 仅一个窗口运行最终 `npm run check`、`npm test`、`npm run build`（UI 冻结、源码无后续改动后再跑）。
5. 报告写 `docs/reports/personal-agent-rework5-DeepSeek.md`，证据放 `docs/reports/personal-agent-rework5-DeepSeek/`；逐项以结果 JSON 的 `pass` 字段为准，任何失败记录精确断言与证据，不弱化断言、不改产品代码（核心问题交回 Antigravity）。结束时停掉自己启动的 Vite、fake-AI、Chromium 并释放端口。
