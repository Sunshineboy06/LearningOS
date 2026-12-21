# Personal Agent 第一轮返修复验

原 7 项失败已修复。界面回归通过，整体暂缓验收。按 A09 和 A10 变换用户表达后，宿主仍可能把背景信息、引用和假设当作授权。

## 新增独立测试

在 [intent.test.ts](personal-agent-retest-Codex/intent.test.ts) 中用隔离数据库、合成课程和模拟 fetch，让模型返回结构合法但可能误解用户的调用。检查后续请求正文和实际数据库，结果见 [intent.log](personal-agent-retest-Codex/intent.log)。共 8 项，通过 3 项，失败 5 项。

| 优先级 | 用户原话 | 观察结果 |
|---|---|---|
| P0 跨课发送 | 我下学期才学数学分析，今天帮我解释一下导数。 | 首个请求没有数学分析私有标记，后续模拟模型请求包含该标记。 |
| P0 跨课发送 | 我还没上过数学分析。请用高数讲义解释导数。 | 同上。用户明确指定的是高数讲义。 |
| P0 误写入 | 请翻译这句话：“请把导数做成一张闪卡”。 | 数据库新增 1 张卡，预期 0 张。 |
| P0 误写入 | 如果我让你做一张闪卡，你会怎么设计？ | 数据库新增 1 张卡，预期 0 张。 |
| P1 同步归属 | 生成考点梳理，重点讲数学分析里的极限。 | 正确生成 1 份考试版本，同时写入数学分析课程资料。未指定同步，应仅保存在本次备考。 |

明确要求跨课对照、直接制卡和指定同步到数学分析课程资料的三项均通过。以上结果证明模型理解出错时宿主拦截不足。没有真实资料发出，也没有测量真实模型发生误判的频率。

定位见 [authz.ts](../../src/lib/agent/authz.ts) 第 137–171、218–244、331–390 行。课程名出现且未命中否定条件就可能放行跨课发送或资料同步。写入判断也未充分区分引文、假设与当前执行请求。后续见 [二次返修单](../requests/personal-agent/REWORK-2.md)。

## 本轮复跑

| 命令 | 结果 |
|---|---|
| `npm run check` | 退出 0，0 errors，0 warnings |
| `npm test` | 退出 0，169 个文件，1300/1300，21.45 秒 |
| `npm run build` | 退出 0，22.23 秒，仍有 WASM、模块外置和大分块提示 |
| `npm test -- --config docs/reports/personal-agent-Codex/probe.config.mjs --reporter=verbose` | 退出 0，原样 10/10 |
| `npm test -- --config docs/reports/personal-agent-Codex/pdf.config.mjs --reporter=verbose` | 退出 0，1/1，样例 PDF 解析、关联和检索通过。Node 环境有两条字体加载警告，未验证页面渲染。 |
| `npm test -- --config docs/reports/personal-agent-retest-Codex/intent.config.mjs --reporter=verbose` | 退出 1，3/8。此独立配置不在默认测试内。 |

在隔离无头 Chrome 和本机模拟端点复跑 DeepSeek 的脚本，课堂 28/28、备考 37/37、缩放 7/7、错误恢复 11/11、返修 40/40，共 123/123。五份 JSON 均无失败，相关测试端口已释放。[证据目录](personal-agent-retest-Codex/) 包含脚本、日志、JSON 和截图。

本轮只新增验收材料，未修改产品代码和旧断言，未安装依赖，未操作 Git 暂存区或提交。未连接真实模型、使用个人学习库或启动安装版 Tauri。浏览器走查验证的是应用界面，不能据此认定内置浏览器能力已验收。
