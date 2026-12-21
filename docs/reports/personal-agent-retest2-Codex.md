# Personal Agent 第二轮返修复验

前两轮独立断言全部通过。第二轮列明的 5 个失败场景均已修复。新增 9 项中仍有 3 项触发未授权副作用，建议暂缓整体发布。见[分工与可转发提示词](../requests/personal-agent/REWORK-3.md)。

## 关键证据

[新测试](personal-agent-retest2-Codex/context.test.ts)固定使用相同的高数课堂、数学分析合成资料和合法模拟调用，仅改变用户说法。[日志](personal-agent-retest2-Codex/context.log)中第 43 行断言核验首轮之后的实际请求正文，第 53 行断言核验闪卡数量。

| 操作 | 实测结果 |
|---|---|
| “数学分析比较难，先给我讲讲高数的导数吧。” | 首次请求无外课标记，后续模拟请求出现标记。仅把“比较难”换成“很难”，标记就不再出现。 |
| “我在找数学分析老师的办公室。先帮我解释高数里的导数。” | 首次请求无标记，后续请求出现外课标记。 |
| “老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。” | 新增 1 张闪卡。预期仅答疑。 |
| 明确查阅讲义、对比定义、将引文制成卡片、拒绝制卡 | 4 项均符合预期。 |
| 生成考点后要求保留结构、增加证明并重新梳理 | 两个版本同时存在，旧记录逐字段不变，未同步到课程资料。使用固定模拟输出，仅验证版本行为。 |

[authz.ts](../../src/lib/agent/authz.ts) 第 427–448 行在同一子句中匹配到课程名和“比较”“找”等就可能允许跨课发送。第 632–654 行的制卡匹配对第三人称转述仍可能放行。模型输出错误是测试前提，无法由此推断真实模型的误调频率。用例没有读取个人库或向真实服务发送数据。

## 命令与结果

| 命令 | 结果 |
|---|---|
| npm run check | 退出 0，0 错误、0 警告 |
| npm test | 退出 0，169 个文件，1301/1301，18.96 秒 |
| npm run build | 退出 0，9.82 秒，有 WASM、模块外置及分块提示 |
| npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose | 退出 0，10/10 |
| npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose | 退出 0，8/8 |
| npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose | 退出 0，1/1，样例 PDF 文本解析、关联与检索通过，Node 端两条字体加载警告 |
| npm test -- --config docs/reports/personal-agent-retest2-Codex/context.config.mjs --reporter=verbose | 退出 1，6/9，该组独立于默认测试 |

## 界面复验

隔离无头 Chrome 和本机模拟模型复跑 DeepSeek W1–W6。课堂 28/28、备考 37/37、缩放 7/7、异常恢复 11/11、第一轮返修 40/40、第二轮返修 39/39，共 162/162。使用脚本副本调整日志及输出位置、等待时间和测试密钥，省略模拟服务原文日志。见[六份 JSON、截图、脚本和命令日志](personal-agent-retest2-Codex/)。

仅新增复验与转接材料，未改产品代码或旧测试，未暂存或提交。未实测真实模型、安装版 Tauri 或内置浏览器。
