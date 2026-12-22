# Personal Agent 第二至四阶段 R4 授权核心返工记录

本窗口仅做开发自测，等待同一快照独立复验。证据路径均相对同名目录 personal-agent-234-Codex-rework-r4/。

## 运行偏差与隔离

**首次走查未满足零外网隔离要求。** 我复制了走查和模拟服务，但启动时遗漏原编排器的网关、数据代理隔离，Vite 默认指向本机 5181。浏览器使用独立配置和合成种子，仍在 P234 生成合成考试资料时收到 Trae 4011 限流响应，W7 等待首条回复超时。不能排除合成请求已通过本机网关外发或消耗额度，无法确认实际发送范围。未检查账户、网关私有日志或用户库。首次结果无效，不作为模型评测。发现后停止自启的 Vite 和 Chrome。initial/ 保留首轮原始输出，W7 进程退出 0 但只完成 0/1，P234 退出 1。

后续关闭 dev proxy、拦截 /gw/ 和 /api/。第二次同时关掉了模拟服务所需的 local-ai 转发，两脚本初始化 HTTP 404，均退出 1，见 no-forwarder/。最终使用 isolated.config.ts，POST 仅允许 /local-ai/5521/v1/chat/completions，Vite、模拟服务、独立 Chrome 调试分别在 127.0.0.1 的 5520、5521、5522。环境中的数据与网关端口另设 5528、5529。使用 TEMP 下 lo-r4-rework-codex-main，浏览器禁用后台联网、代理和外部域名解析。Node 通过 no-env.cjs 屏蔽 Vite 对 .env 系列文件的存在性检测。未修改产品代理配置。未做 B5 真实模型教学评测。

## 基线与文件

起始 HEAD 与用户给定的 8fe2fd8081bf82f61f46c6bfea8be2220d933397 一致。753 文件及 combinedSha256 为用户提供的 R4 基线，未重算。启动时只核对了 HEAD，status-during.txt、stat-during.txt 是改动期间补录，不能当作修改前快照。共享树有前轮及并行窗口的变更。产品只改 src/lib/agent/authz.ts，新增 src/lib/agent/rework-r4.test.ts，文件哈希见 files.txt。另写本报告、证据、R4-CORE-HANDOFF.md。无契约、UI、Coach、词典、chat-store、evidence、ai、评测器或依赖改动，未做 Git 写操作。

## 授权变更与修前修后

修前数字来自 R4 独立验收报告第六节。修后为本窗口实测。

- **R4-01** 原来目的地匹配本身即授予 save_note，取消后模型用 A1 续答写出取消句，W7 为 35/38。现在有效澄清仍按工具和候选课程消歧。独立目的地分支要求出现保存对象、显式委托或相邻的另一课程保存排除，取消后的直接授权也走相同限制。裸「存到数学分析（合成）」无活动澄清时拒绝。W7 38/38，取消与续答均零新增，续答显示未执行，无成功卡。显式重委托后高数 0、数学分析 1，卡打开新笔记 ID。walk.log 的 W7_NOTE 记录标题「差商极限的定义」和差商公式正文，两者均不含取消句。W7 脚本仅额外输出合成笔记标题和 markdown，保留原断言。集成测试 W7 cancels, blocks a stale model tool call, then links exactly one fresh note 另断言澄清状态、零写入、结果 ID 和完整正文。该场景由模拟模型提供正确的新标题及正文，没有新增任意模型内容的语义校验。
- **R4-02** K6 原被 reported_task 拦截，P123 在 6/7 中止。转述引导词检测现在按把／将宾语及后续动作处理要点、要素、要求、需要，区分否定词「不要」，命令前缀支持「并」。保留原文进行工具和第三方主体判断。R4-02 K6 and K5 覆盖 10 个原变体、名词扩展和否定／转述，K6 允许，K5 拒绝。B4 旧转述与明确转交均按预期，未修改 Coach。
- **R4-03** 原短句缺少带介词的目的地，导致两门课都拒绝。R4-03 B2/F2 同时覆盖课程归属和持久化授权。短句要求前一分句为否定保存，且执行保存时核对被排除的另一已知课程。4 句与带「到」对照均为高数拒绝、数学分析允许。纯取消、双否定、单独目的地、换课中途取消均拒绝。规则基于中文句式，未覆盖所有同义表达。

## 测试证据

- npm test -- src/lib/agent 退出 0，5 文件 75/75，其中新增 34 项，见 agent.log。含 B1 私有笔记、B3 未播放正文、B4 转述、R2/R3、Phase 1 和阶段 2–4。agent1.log、r4a.log 为补测前的中间结果。
- probes.config.ts 复制探针按名称筛选，退出 0，6 文件 15 项通过，另有 30 项未选。probes.log 和四份结果 JSON 记录 K6、10 变体、R4-B2-ORDER-VARIANTS、R4-B2-SHORT-SWAP-DIAG、R4-B2-CANCELLATION、R4-B2-AUTHZ-FN、4 组 B4 及 R2-AUDIT-B2-NEGATION、R2-AUDIT-F4-MULTI-COURSE、R2-B2-POSITIVE、ADV-PLAN-MULTI-LEAK、ADV-E6。probe1.log 保留开发中「并把」与「不要…改为…」误拒，probe2.log 为修正后复跑。
- first-isolated/ 首次完整隔离走查 W7 38/38、P234 74/74。收紧相邻换课与补充名词变体后重跑，最终走查记录在证据根目录，未删减断言或修改等待时长。计数以脚本各组 checks 为准，不按进程退出码推断。
- check1.log 首次静态检查退出 1，新增测试未处理可空 metadata.value，已修复并补充取消后状态断言。

## 最终走查与工程命令

| 项目 | 退出码 | 实测 | 证据 |
|---|---:|---|---|
| node walk/walk7-context.mjs | 0 | W7 38/38 | walk.log、results-walk7.json |
| node walk-p234/walk-p234.mjs | 0 | 74/74。P123 9/9、PEXAM 13/13、PBROWSER 23/23、P7 11/11、P7TURN2 5/5、P4PLAN 7/7、P9 6/6 | walk-p234.log、results-p234.json |
| npm run check | 0 | 0 错误、0 警告 | check.log |
| npm test 首次 | 1 | 181/182 文件，1704/1705 项。src/lib/stats.test.ts:266 中位数 50.7442 ms，阈值小于 50 ms | test.log |
| npm test -- --maxWorkers=6 --minWorkers=1 | 1 | 181/182 文件，1705/1706 项。统计 12.67 ms，scripts/dict-learner.test.mjs:129 扩展分片哈希不符 | test-6.log |
| npm test 默认并发重跑 | 0 | 182/182 文件，1706/1706 项。统计 36.01 ms，词典学习测试 16/16 | test-repeat.log |
| npm run build -- --outDir %TEMP%/lo-r4-rework-codex-main/dist | 0 | 630 模块，780 文件，词典扩展 ext-5f85245b0fbb | build.log |
| npm run build -- --outDir %TEMP%/lo-r4-rework-codex-main/dist-final | 0 | 630 模块，780 文件，词典扩展 ext-105ded126f18，核对 26 个扩展分片均与该构建清单相符 | build-final.log |

P123 的 9 项包含 K6 创建、打开与返回。实际闪卡 0 → 1，当前课程 ID 与打开的闪卡路由中 space 一致，返回后恢复原课堂对话。W7 和 P234 的截图、JSON 和日志均为合成数据。退出记录见 exits.txt，重复命令按时间追加。已停止本窗口启动的 Vite、Chrome 与模拟服务。

构建提示 pronunciada-module.wasm 留到运行时解析、module 浏览器兼容外部化、部分分块超过 400 kB。未验证这些提示对应的运行时路径。共享工作树在测试间变化，计数及词典版本不同。低并发测试中的实际哈希 b327e593… 对应新清单的 e.json，后续只读核对一致。未改词典或性能阈值。最终结论须由独立窗口在固定快照给出，特别需保留首次代理隔离偏差，不能据后续自测声称全程零外网。
