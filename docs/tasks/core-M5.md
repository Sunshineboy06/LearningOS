# 任务 core-M5 — Codex：修复全面回归测试发现的核心层问题，然后复测

来源：你自己的回归报告 `docs/reports/verify-full.md`。分两部分，**按顺序做**。

## 第一部分：核心层工程师（修 `src/lib/**`，不改契约和界面文件）

1. **【高】AI 请求没有超时（问题 2，用例 E11）**：`ai.ts` 的请求没有默认截止时间，服务不响应时语境释义一直转圈。
   给所有 AI 请求（语境释义、翻译、测试连接）加默认超时，建议 30 秒（常量可调），和调用方传入的 `signal` 合并
   （任一触发都中止）。超时抛 `AiError('network', 'AI 服务响应超时，请稍后再试或检查服务地址')`，用户主动取消仍是 `aborted`。
   补测试：超时、超时与取消同时发生、超时后重试成功。
2. **【低】变形词优先级（问题 7，用例 E03）**：`studies` 命中了 ECDICT 里名词复数 `studies` 的独立词条，显示「学业」。
   当查到的词条本身是另一个词的变形（ECDICT `exchange` 里有 `0:` 原形，或者它出现在别的词条的 `forms` 里）、
   而原形词条存在时，优先返回原形词条，`via` 标为 `inflection`；保留像 `consolidated` 这种确有独立形容词义的词条
   ——你需要定一个可以解释的规则（例如：变形词条的释义里只有「…的复数 / 过去式 / 现在分词」这类说明时才回退到原形），
   在报告里写清楚，并用 `went`、`studies`、`consolidated`、`better`、`data` 举例说明结果。

## 第二部分：测试员（不改产品代码）

等 Antigravity 交来 `docs/reports/ui-M5.md` 后（工作区里会出现它的改动），重跑 `node scripts/e2e/full.mjs`（Chrome 和 Edge），
重点确认 verify-full 里失败的 7 个用例（K01、E11、M01、M02、O01、D01、E03）以及 axe 扫描结果，并对四套配色 × 浅色/深色
复查对比度。如果 Antigravity 还没交，先只交第一部分的报告。

## 交付

第一部分写 `docs/reports/core-M5.md`；第二部分写 `docs/reports/verify-full-2.md`（结论：能否上线）。简体中文。
不做任何改变 git 状态的操作。
