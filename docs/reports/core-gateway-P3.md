# 模型账号网关第三阶段验收：CodeArts 接入

2026-12-16，继续 `docs/tasks/gateway-accounts.md` 的阶段三（CodeArts）。工作区未提交、未暂存。本阶段在现有 WorkBuddy、Trae 网关上接入 CodeArts：PKCE + DPoP 登录、AK/SK SDK-HMAC-SHA256 签名、目录、积分、福利/签到、3 路并发与心跳、聊天 SSE。三张卡片现已全部可用。

## 如何预览

- 新预览目录：`C:\Users\21715\Desktop\learningosNext\release\LearningOS-Gateway-P3\Preview.cmd`，监听 `http://localhost:5190/`，关闭第二监听口。`app/` 来自本轮 `npm run build` 的 `dist` 快照；`LearningOS.exe` 为 `launcher/build.ps1` 正式产物，大小 188,928 字节，SHA-256 `6B25CB86459EFF9B302C2F9CAEC662F9047D7598C8870E34FC5B175A66686FC0`。第二阶段目录 `release\LearningOS-Gateway-P2` 与第一阶段目录保持原样。
- 已启动正式构建的 exe（`--serve dist --port 5192 --gateway-port 0`）请求 `/gw/health`，返回 `{"ok":true,"version":"1.0","providers":["workbuddy","trae","codearts"]}`，随后结束进程。
- 真实 CodeArts 账号流程未验收：需要在预览页设置 → AI 服务 → 使用模型账号点击「登录 CodeArts」，在浏览器完成华为云账号授权（可能包含二次验证），确认回调收账号、目录、短回复、积分、签到/福利。授权链接、`accounts.json`、AK/SK/STS 不要转发给他人。

## 实现

### CodeArts 启动器适配（`launcher/CodeArts.cs`）

- 由 `launcher/build.ps1` 与 `Gateway.cs`、`WorkBuddy.cs`、`Trae.cs` 一起编译进 `LearningOS.exe`；`Gateway.cs` 的 `/gw/health` 返回三家，`/gw/codearts/...` 路由到 `CodeArts.Route`。凭据继续保存在 `%LOCALAPPDATA%\LearningOS\accounts.json`（测试为 `LO_TEST_DIR`），当前 Windows 用户 DPAPI 加密、原子替换；浏览器只拿到登录状态/昵称/积分/模型列表，不接触 AK/SK/STS/refresh token/PKCE verifier/DPoP 私钥。
- 登录：`login/start` 绑定随机 loopback 端口，生成 PKCE（32 字节 verifier，challenge=SHA-256，方法名 `SHA-256`）、32 位 hex `ticket_id`、EC P-256 DPoP 密钥（CNG 生成并保存私钥 blob 与公钥 x/y），拼出固定顺序的 `https://codearts.huaweicloud.com/portal/authorize?...` 授权地址。回调只认 `/oauth/callback`：带 `secret` + `redirect` 的第一次回调记录 secret 并 307 跳转到华为云域名（非 `*.huaweicloud.com` 拒绝 400），继续等待；带 `code` 的回调完成授权码换证。
- DPoP：每次令牌请求现签 ES256 JWS（header `alg=ES256, typ=dpop+jwt, jwk={kty:EC, crv:P-256, x, y}`，不含 `d`；payload `htm` 大写、`htu` 精确 URL、`iat` 秒、`jti` 32 字节 hex）。`POST /v1/oauth2/tokens` 使用 `application/x-www-form-urlencoded`：授权码为 `client_id/code/code_verifier/grant_type=authorization_code/redirect_uri`（`redirect_uri` 与交给 portal 的回调地址逐字一致），续期为 `client_id/code_verifier/grant_type=refresh_token/refresh_token`。解析嵌套 `credentials`（`access_key_id/secret_access_key/security_token/expiration/refresh_token`），身份从 refresh token 的 `user_profile` 解出 `account_id/principal_id/principal_urn` 末段昵称；解不出时签名请求 `/v5/caller-identity` 兜底。
- 刷新：提前 15 分钟或强制（401 重试）；同一进程内串行单飞（持锁检查当前 AK 已被其他请求刷新后直接复用）；新 refresh token 优先、缺失保留旧值；旧凭据未过期时提前续期失败继续用旧凭据，已过期才报错；`400 STS5.1806 refresh code has expired` 标记 `needsRelogin` 并提示重新登录。
- 请求签名：实现 `SDK-HMAC-SHA256`（canonical URI 逐段 JS `encodeURIComponent` 未保留集并强制尾斜杠、canonical query 解码后按键和值排序重编码、全部参与头小写 trim 按名排序、`SignedHeaders`、规范化请求串与待签串、HMAC-SHA256）。按请求分别设置是否把 `Host` 参与签名（聊天/目录/积分/福利不签 Host；心跳与福利网关签 Host 且福利网关不带 `X-Domain-Id`）；`X-Security-Token` / `X-Domain-Id` 仅在非空时加入；GET/DELETE 空体摘要按规范处理。
- 模型目录：`/v1/agent-center/agents/useragents` + 逐个 `agents/detail`（AgentCenter，最多 50 个，best-effort）、`/v1/model/builtin`（PromptCenter，过滤 `enable=false`）、`/v1/benefit-gateway-config` 开启时再取 `opengw.developer.huaweicloud.com/api/v1/gateway/config`（福利网关签名带 Host、不带 Domain；`error_code=0000` 才收）；按 agent → builtin → benefit 顺序合并、按 id 先到先得；缓存 1 小时，账号变化自动失效；全部失败时返回带 `fallback:true` 的候选列表。
- 会话并发与心跳：同一账号身份默认上限 3 路（本地准入满返回 409 `session_concurrency_limit`，不返回 429）；每次对话生成 32 位 hex `User-Session-Id`，先 `PUT /snap-manager/v1/chat-session/heartbeat?status=busy`（`x-client-type: kernel`、`user-session-id`、`x-snap-traceid`，Host 参与签名），成功后每 30 秒续 busy，结束/失败时等待在途 busy 后恰好发一次 `idle` 并释放槽位；busy 失败也会尝试注销刚生成的 id。
- 聊天：出站固定 `stream:true` 并带 `stream_options.include_usage`；头含 `client_version/Agent-Type: ChatAgent/X-Language/is_confidential/plugin-name/plugin-version/model-id/model-name/x-model-id/User-Session-Id`，福利模型额外带 `maas_type: benefit`；请求体去掉关闭思考表达、清除历史消息 `reasoning_content/reasoning`、把 `max_tokens`/`max_completion_tokens` 超过 65536 的整数钳到 65536。响应按标准 OpenAI SSE 解析：在首个内容帧之前不向客户端吐字节；流内 `error_code` 故障信封（如 `InferHub.4291.200 insufficient quota`、`001001020` 不支持图片、`TM.00001041` 并发）在首帧前转成对应 HTTP 错误（403 `insufficient_quota` / 429 / 409 / 404 / 502），内容出现后再报错则发送错误 chunk 并收尾；空流返回 502 `upstream_empty_response`；流式输出 chunk 并补唯一 `[DONE]`，非流式聚合成 `chat.completion`（含 reasoning、tool_calls 合并与 usage）。401 时先停会话，强制续期后重试一次；`Safe` 过滤响应中的凭据。
- 积分：签名 `GET /snap-manager/v1/statistics/plugin`（仅 `Accept/X-Language/plugin-name/plugin-version` 四头）。解析 `metrics[]`（忽略 `show:false`），取 `package_credit_remaining/amount/used`；识别 `usageTotalPackageCredit` 汇总行与分项之和相等时避免重复累加，`available` 输出积分剩余，`wallets` 给出逐项中文标签（基础包/赠送/按需/套餐积分等）与进度总量。
- 福利 / 签到：`/v1/ops/delivery?channel=IDE` 取活动，筛选 `type=USER_LOGIN` + `benefitUnit=CREDIT` 为每日签到；按 `delivery → claim（campaignId 原始类型、idempotentKey=claim_<id>_<nowMs>、channel=IDE）→ confirm → 回读 delivery` 执行，每一步校验 `code=0`、claim 返回的 `campaignId` 与请求一致、回读必须 `claimable=false` 且 `status` 为 `CONFIRMED/CONSUMED` 才报成功；台账按北京时间日期存于账号记录 `welfareLedger`（`version=2/day/attempts/lastAttemptMs/accepted/campaigns`），写请求与幂等键都先落盘再发请求。`/checkin` 返回 `{ok, already, points, message}`；`/rewards` 列出未确认的 `NEW_USER_REGISTER` 新人礼，`/rewards/claim` 走同一确认流程。
- 错误映射：HTTP 401 → 401 `login_required`（触发前端退出网关会话），403/429 → 额度/限流，`InferHub.001001020` → 可操作的多模态提示且不误判为账号过期，未知模型类错误 → 404，其它 4xx/5xx 映射为 400/413/502 并截断脱敏错误体。

### 前端与测试

- `src/components/GatewayAccountCard.svelte`：第三张占位换成真实 `GatewayProviderCard`（`登录 CodeArts`，带成长任务入口用于新人礼）。
- `scripts/gateway-fixture.mjs`：新增假 CodeArts 上游，含 DPoP JWS 验签（用 JWS 头内 JWK 验 ES256、校验 `htm/htu/iat/jti`）和 SDK-HMAC-SHA256 签名验签（按规范重算 canonical request 与 HMAC），覆盖令牌端点、目录三源、积分、心跳、聊天 SSE、ops 三步流；测试编译加入 `CodeArts.cs`。
- `scripts/gateway.test.mjs`：新增 CodeArts 登录（授权 URL、secret/redirect 307 与非法跳转 400、授权码回调、身份解析）、目录/福利模型、积分去重、签到与新用户礼、流式/非流式聊天、请求体改写（max_tokens 钳制、历史 reasoning 清除、maas_type 头）、额度错误映射、并发 401 单次续期与退出用例；全部 8 项通过。
- `scripts/e2e/gateway.mjs`：保留 WorkBuddy 全链路，新增断言 Trae、CodeArts 两张卡片均显示登录按钮。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run check` | 退出码 0，0 错误，0 警告 |
| `npm run build` | 退出码 0；仍有既存的 pdf 分包大于 400 kB 提示 |
| `powershell -NoProfile -ExecutionPolicy Bypass -File launcher/build.ps1` | 退出码 0，生成 188,928 字节 `launcher/LearningOS.exe`，哈希见上 |
| `npm test`（全量） | 58 个测试文件全部通过，600 项全部通过（含 `scripts/gateway.test.mjs` 8 项、`src/lib/gateway.test.ts` 4 项）；此前并行任务遗留的 `exam-practice.test.ts` 已由该任务修复通过 |
| `npx vitest run scripts/gateway.test.mjs` | 8 项全部通过 |
| `node scripts/e2e/gateway.mjs` | 通过（Chrome 157.0.8103.40）：WorkBuddy 授权/积分/签到/测试模型/选句翻译、Vite 预览共享账号与退出、三张卡片（含「登录 Trae」「登录 CodeArts」）显示 |
| 正式 exe `/gw/health` | 返回 `providers:["workbuddy","trae","codearts"]` |

## 已知问题与未做项

- 真实 CodeArts 上游未做带账号验收；协议按 `ProvidersPlugin/Agent2Providers` 当前 `main` 的 `codearts` 源码移植，测试用本机假上游对 DPoP 与 SDK-HMAC 签名做了独立验签。真实账号可能受华为云门户授权页改版、风控或额度策略影响，需按预览步骤实测。
- CodeArts 仅实现浏览器 portal 的 `secret+redirect → code` 主回调通道；若用户手工粘贴只带 `secret` 没有 `redirect` 的回调，未实现参考实现中的 `/snap-manager/v1/login/ticket` 轮询兜底（该通道本身拿不到 refresh token，约 1 小时即需重登）。Agent 目录只取第一页 100 个 agent 且逐个 detail 最多 50 个。
- 单账号假设未变：不做多账号池/自动轮换；本地并发上限固定读取账号 `maxConcurrent` 或默认 3；心跳 30 秒续期在对话结束/出错时发送 idle，但未实现路由级后台调度重试。
- 第二阶段遗留的 Trae Max 档位合成模型、流式 tool_calls 输出，以及第一阶段遗留的 WorkBuddy 连登兑换/抽奖/额外礼包（`claim-gift` 等）仍未实现；核心的登录、模型、聊天、积分、签到/成长任务/新人礼已覆盖。
- 预览包为本地快照；正式安装版（`LearningOS.exe` 已安装实例/5180）未替换或重装。未新增 npm 依赖，未修改 `package.json`，未执行任何 git 写操作。

## 补充：服务商顺序、存储修复与真实账号实测（2026-12-16 15:50）

- 设置页账号区新增「优先 1/2/3」与「上移/下移」：顺序保存在浏览器本地 `lo.gateway.order`，立即影响 `gatewayProviders()` 与默认服务商选择；默认模型改为优先 `deepseek-v4.1-flash-1214`，其次 `deepseek-v4.1-flash`，再匹配 `deepseek-v4.1-flash-*`。
- 修复多服务商账号文件保存冲突：WorkBuddy / Trae / CodeArts 保存前统一在共享锁 `Gateway.AccountLock` 内重新读取 `accounts.json`，只替换自己那一项，避免一个平台的旧缓存覆盖另一个平台的凭据。
- 最新 `launcher/LearningOS.exe` 与 `release/LearningOS-Gateway-P3/LearningOS.exe` 一致：189,440 字节，SHA-256 `A6AF5FC690690A436C134EA99AAE5D74C14EC6774EFE377581DDF4E9B4FDE9A7`；P3 预览进程已重启为本版本（端口 5190，未替换已安装版）。
- 真实账号实测（用户本地登录 Trae、CodeArts 后，经 `http://localhost:5190/gw/*` 访问）：
  - Trae：账号 `loggedIn=true`（昵称 云逸、企业版）、目录含 `deepseek-v4.1-flash-1214` 等真实模型、积分 1500，均成功；真实非流式聊天返回上游 4011 限流：`Trae 平台暂时限流，请稍后再试（4011）：We're sorry, your requests have exceeded the rate limit. Please wait and try again later.`，换 `doubao-seed-2.2-turbo` 同样 429，判定为平台账号/出口限流，非登录或签名错误。
  - CodeArts：账号 `loggedIn=true`（昵称 hw044409743953420）、目录 9 个真实模型、积分 350（Trial），真实非流式聊天 `deepseek-v4.1-flash-1017` 返回 `OK`，用量 prompt 34 / completion 12 / total 46。
- 复查时用户登录后本地账号文件已备份为 `C:\Users\21715\AppData\Local\LearningOS\accounts.backup.json`（6372 字节，15:47:32）。测试期间因重启预览曾发现账号文件被清空，已向用户说明并保留本次最新备份。
- 本轮测试：`npm run check` 通过；`npm run build` 通过；`scripts/gateway.test.mjs` 8 项通过；`src/lib/gateway.test.ts` 5 项通过；`node scripts/e2e/gateway.mjs` 通过；全量 `npm test` 为 59 文件 606 项中 605 项通过，唯一失败为 `stats.test.ts` 的耗时断言在并发负载下中位数 58.39ms > 50ms，单独重跑中位数 13.71ms 并通过（10/10）。

## 补充：WorkBuddy 国际版、请求日志与真实账号复查（2026-12-16 16:10）

- 新增第四个模型账号 **WorkBuddy 国际版**（provider id `workbuddy-intl`，落盘独立于国内版账号）：授权 `platform=workbuddy-ai`、接口端点统一 `https://www.workbuddy.ai`；请求头按参考实现区分：通用 UA `workbuddy-ai/5.8.4 WorkBuddy/5.8.4 CLI/2.161.0`，聊天 UA `WorkBuddy/5.8.4 workbuddy-ai/5.8.4 CLI/2.161.0`、`X-IDE-Version: 5.8.4`、无 `X-Agent-Runtime`、强制 `X-Domain: www.workbuddy.ai`；国内版同步补齐参考聊天指纹头与 `X-Enterprise-Id/X-Tenant-Id`、匿名登录头。两个版本聊天前都按参考在首条非 system 时注入 `你是一个得力助手` system prompt。国际版无每日签到/成长任务，UI 卡片隐藏对应按钮（`GatewayProviderCard` 新增 `checkin` 开关）。
- 设置页厂商卡片顺序支持保存（`localStorage` `lo.gateway.order`，默认 `WorkBuddy → WorkBuddy 国际版 → Trae → CodeArts`，四张卡片可上移/下移）；默认模型优先 `deepseek-v4.1-flash-1214` → `deepseek-v4.1-flash` → `deepseek-v4.1-flash-*`。
- 新增本机请求日志面板：`launcher/RequestLog.cs` 保留当前网关进程最近 100 条对话请求（仅内存，不写盘），经索引同源 `GET /gw/logs` 暴露；记录 provider、模型、流式/非流式、请求时间、响应耗时、首字耗时、prompt/completion/total tokens、tokens/s、状态/错误、请求消息与响应文本（长文本 16000 字符截断）。WorkBuddy 国内/国际、Trae、CodeArts 的聊天链路均已接入 tokens 与响应记录。设置页账号卡片下方新增「请求日志」按钮，点开后每 2 秒刷新，展开单条可看请求消息、思考内容、响应内容和请求/响应耗时等。
- 重启 P3 预览到新构建后验证：`/gw/health` 返回 `["workbuddy","workbuddy-intl","trae","codearts"]`；之前登录的 Trae（云逸）与 CodeArts（hw044409743953420）均保持 `loggedIn=true`，**登录态在重启后不再丢失**。新构建正式 `launcher/LearningOS.exe` 与 P3 预览 exe 一致：205,312 字节，SHA-256 `3C7524145C49B6195250A4C112E34A1AD7557A536893FA72106D861CFBDCBC31`；P3 `app/index.html` 与当前 `dist/index.html` 一致。
- 真实码流复查：再次用真实 CodeArts 账号发最小请求 `deepseek-v4.1-flash-1017` 成功（`OK`，total 37 tokens），`/gw/logs` 记录 `durationMs=1641, firstTokenMs=1335, prompt=34, completion=3, total=37, tokensPerSecond=1.83, response=OK`；说明请求日志在真实网关链路上可读。
- 新增测试后 `scripts/gateway.test.mjs` 9 项全部通过（含 WorkBuddy 国际版登录/请求头/目录/积分/System Prompt、请求日志字段断言），`npm run check` 0 错误 0 警告，`npm run build` 通过，`node scripts/e2e/gateway.mjs` 通过（含「登录 WorkBuddy 国际版」与请求日志按钮开关断言）。

## 补充：WorkBuddy 国际版积分解析修复与统一入口（2026-12-16 21:30）

- 修复 WorkBuddy 国际版积分显示「未知」：真实 `/v2/billing/meter/get-user-resource` 返回 `data.Response.Data.Accounts[]` 资源包数组（字段 `PackageName`、`CapacityType`、`CycleCapacitySizePrecise`、`CycleCapacityRemainPrecise` 等），不是旧版 `Accounts[].packages[]`。在 `WorkBuddyCommon.cs` 新增共享解析 `CapacityOf` / `UnwrapResponseData` / `ParseUsageAccounts`，国内版与国际版积分统一复用，同时兼容旧 `packages` 结构与新资源包结构。真实账号复查返回 `available=350`（钱包 Bonus Pack 250 + Free Plan Subscription 100）。
- 最终构建：`launcher/LearningOS.exe` 与 P3 预览 `LearningOS.exe` 一致，210,944 字节，SHA-256 `0E391744E4D2CE8D160DB3089F0C73BE0AAFA8A1E5446CC18C8A23423C9384AB`。
- git：网关本体、测试、文档已提交在 `6e74998`（`gateway: 内置 WorkBuddy / WorkBuddy 国际版 / Trae / CodeArts 模型账号与本地网关`），本轮仅补充本报告。
- 统一入口：按用户要求关闭 `release\LearningOS-Gateway-P3\Preview.cmd` 的 5190 测试预览进程，并将 `%LOCALAPPDATA%\LearningOS` 安装入口的 `app/` 与 `LearningOS.exe` 更新为上述网关版本（保留已有 `accounts.json` 及其备份，不重新安装、不删除凭据）。之后只保留桌面/开始菜单的 Learning OS 单一入口（默认 5180）。
- 最终校验：`npx vitest run scripts/gateway.test.mjs src/lib/gateway.test.ts` 共 2 个文件 14 项全部通过（网关端到端 9 项、前端 gateway 5 项）。全量 `npm test` 此前为 606/607 通过，唯一失败是并发负载下 `stats.test.ts` 耗时断言抖动，独立重跑通过。
