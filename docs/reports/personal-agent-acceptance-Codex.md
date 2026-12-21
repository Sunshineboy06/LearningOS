# Personal Agent 联合验收 · 未通过

独立复查结论为退回修复。已有正常流程可用，模型给出格式合法但违背用户意愿的调用时，应用未守住数据边界。以下为隔离环境可重复的程序行为，不推断真实模型误判概率。没有向真实模型发送资料，也没有证据说明真实用户数据已经泄漏。

## 核验条件与复现

在仓库根目录运行。全部额外用例放在 docs/reports/personal-agent-Codex/，不在默认 Vitest 的 include 内。不要把这两套测试的分母混用。

~~~powershell
npm run check
npm test
npm run build
npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose
npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs
~~~

- check 退出 0，0 错误、0 警告。当前 CompanionPanel.test.ts 第 668 行位于已结束测试附近，未复现旧报告类型错误。
- test 退出 0，169 文件、1282/1282，21.56 秒。build 退出 0，20.20 秒。仍提示 WASM 路径、模块外置、较大分块。摘要见同目录 check-summary.log、test-summary.log、build-summary.log。
- [新增断言](personal-agent-Codex/probes.test.ts) 退出 1，3/10 通过、7 项失败，见 [详细日志](personal-agent-Codex/probes.log)。真实调用应用核心、fake-indexeddb 和模拟 fetch。以不同课程的合成标记检查请求体，只记录是否命中。拒绝测试故意让模型产生合法但错误的调用，以检验宿主程序能否独立拒绝。
- [PDF 测试](personal-agent-Codex/pdf.test.ts) 退出 0，1/1。读取仓库真实样例，Node 下用 pdfjs-dist 的 legacy 构建和本地 worker，解析三页、原件字节长度、关联考试和检索均通过。两条标准字体加载提示，未验证字形。追加浏览器 PDF 操作被自动审批拒绝，返回信息仅说明 blocked by policy，改在隔离库测试，未实测浏览器中选择 PDF 的完整交互。
- 复用 DeepSeek 的四份走查脚本，在单独输出目录和新无头 Chrome 环境重跑。只用合成资料和回环模拟端点。W1 首次页面载入超时，延长加载等待后重跑通过。共 81/81，30 张截图。见 [课堂 28](personal-agent-Codex/results-walk1.json)、[备考 35](personal-agent-Codex/results-walk2.json)、[缩放 7](personal-agent-Codex/results-walk3.json)、[恢复 11](personal-agent-Codex/results-walk4.json)。核看 [窄栏截图](personal-agent-Codex/W3-02-zoom-answer-formula-table.png) 可见右侧公式和输入框，左侧合成课堂笔记有纯文本公式。缩放是等效 CSS 视口。脚本断言覆盖正常交互，不能证明错误调用被阻止。未测安装版、外站登录下载、真实模型或生产库。临时服务已停止。

## 阻断项

| 编号 | 复现与实际结果 | 代码定位和修复要求 |
|---|---|---|
| P0-1 数据外发 | A10。学生明确要求只讲本讲、禁止查外课及发送外课资料。模型提出合法的跨课 search，首次请求不含另一门课的唯一测试标记，下一次模拟模型请求出现该标记。A02 正向授权对照成功。 | src/lib/agent/tools.ts 的 execSearch 接受模型提供的 courseName，runner.ts 将结果放回模型上下文。把能否跨课查找、能否将命中资料发给选定模型分别校验。仅有模型调用参数不能代表用户授权。保持明确指定对照可用。 |
| P0-2 拒绝写入无效 | A04、A07、A09 共三项。用户明确拒绝制卡、入库、改稿，模型分别发起 make_card、questions、outline。数据库分别新增 1 张卡、1 道题、1 个考点版本。明确要求入库的正向对照成功。 | registry.ts 的提示和 policy.ts 的参数校验没有替代用户意图授权。执行器在写入前需要独立、可撤销、可验证的授权依据。禁止或有歧义时不写，必要时只澄清一次。覆盖笔记、卡、考点和题库。不能仅加提示词或匹配测试原句。 |
| P1-1 重试重复写入 | A12 两项。首次动作提交后注入助手消息保存失败，原会话原话重试，1 张卡变 2 张，1 版考点变 2 版。考点用例未显式指定底稿。 | tools.ts 制卡 actionKey 使用新 userMessageId，考点 actionKey 依赖会变化的最新底稿。使用稳定原请求身份和动作位置，落库与去重记录一致提交或可恢复，用户明确再来一版仍可新增。 |
| P1-2 写错课程 | A05。高数和数学分析联考未指定保存课程，调用梳理后自动同步至高数。浏览器多课程断言覆盖的是笔记消歧，不能替代考点同步核验。 | exam-plans-store.ts 的 syncOutlineMaterial 取 plan.spaceIds[0]。建议默认只保留在考试，选定课程后同步。不能移动或覆盖过去已写入的原件。界面同步说明实际状态。 |

## A01–A14 结论

| 用例 | 结论及依据 |
|---|---|
| A01 | 模拟通过。正常回答一次模型请求、公式与出处，见 W1。 |
| A02 | 明确跨课对照通过。反向授权见 P0-1。 |
| A03 | 模拟通过。W1 核对笔记落库、页面和返回。 |
| A04 | 未通过。正常制卡通过，拒绝写入失败。 |
| A05 | 未通过。指定版本、改稿和打印通过，多课归属失败。 |
| A06 | 模拟通过。W2 两道错题统计及现有核心测试。 |
| A07 | 未通过。W2 打开真实题组通过，错误调用时临时题入库。 |
| A08 | 部分验证。真实 PDF 核心通过，空态及点击入口有组件与接口测试。外站未调用。 |
| A09 | 未通过。纯讨论发生写入，真实模型泛化表现未验证。 |
| A10 | 未通过。未知工具及非法字段拦截有原测试，合法工具超越用户授权仍可执行。 |
| A11 | 服务商绑定、失效不回落、常见凭据脱敏模拟通过。目标服务正确仍可能多发送内容，见 P0-1。 |
| A12 | 未通过。W4 停止与草稿恢复通过，真实存储故障重试重复写。 |
| A13 | 原有本地事务、手改保护与取消测试通过，提交后消息失败另见 A12。 |
| A14 | 浏览器脚本和现有回归测试通过，安装版未验。 |

验收只新增报告、隔离测试和走查证据，未修改应用实现、依赖或 Git 索引，未联系两位开发者。返修见 [分工单](../requests/personal-agent/REWORK.md)。
