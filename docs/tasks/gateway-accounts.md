# gateway-accounts — 内置 WorkBuddy / Trae / CodeArts 账号与本地网关

> 交接文档：本文件只描述计划，**不含任何代码改动**。执行交给 Antigravity。
> 所有协议细节均已核实（来源：`ProvidersPlugin/Agent2Providers` 源码、本机 `wb2api-panel`、
> 本机 `agent2api.db` 只读查询、`codearts.wasm` / `raccoon.wasm` 字符串），下文用
> **[已证实]** 标注；未实测的项目用 **[待实测]** 标注，不要当成既定事实。

---

## 0. 执行前必读：文件所有权

`AGENTS.md` 规定 Antigravity 只拥有：

```
src/App.svelte  src/main.ts  src/views/**  src/components/**  src/styles/**  index.html  public/**
```

本任务会跨出这个范围：

| 需要改动的路径 | 归属 | 处理方式 |
|---|---|---|
| `src/views/**`、`src/components/**` | UI（Antigravity） | 可直接改 |
| `src/lib/gateway.ts`（新增）、`src/lib/ai.ts`、`src/lib/ai-providers.ts`、`src/lib/chat.ts`、`src/lib/bilingual.ts`、`src/lib/translate.ts`、`src/components/simpleEnglish.ts`、`src/components/bookCover.ts` | Core | **需协调者授权** |
| `src/lib/types.ts`、`src/lib/index.ts`、`src/lib/contract.test.ts` | 协调者专属 | **必须授权，不得自行修改** |
| `launcher/LearningOS.cs`、`launcher/build.ps1` | 未明确（`launcher/` 尚未纳入 git） | **需用户/协调者授权** |
| `vite.config.ts` | 协调者 | **需协调者授权** |
| `AGENTS.md`（网络约束条款） | 协调者 | **需协调者授权** |

**结论**：开工前必须先取得授权。若只授权 UI 层，则只能做第 6 节的 UI 部分（设置页卡片、删端砚入口），
网关与核心逻辑需等待授权或由 Core 完成。

另外两条硬约束：

- **不新增 npm 依赖**，不改 `package.json`。
- **不得执行** `git commit` / `git add` / `git reset` / `git checkout` / `git stash`。

---

## 1. 背景与用户决策

### 1.1 为什么做

- 原「免费 AI」入口指向**书生·端砚**，其官方页面公告已明确：
  「TokenPlan API 每月免费基础包将于 2026 年 12 月起停止发放，历史墨点包额度将不再恢复」。
  继续保留该入口会误导用户。
- 调研多家平台后选定 **WorkBuddy、Trae（华为 CodeArts 之外的三家）**，但这三家的接口
  **都不允许浏览器直连**（自定义认证头触发 CORS 预检，上游无 `Access-Control-Allow-Origin`），
  必须由本地进程代理。

### 1.2 用户已确认的决策

| 决策点 | 结论 |
|---|---|
| 三家是否共存 | **三家同时可用**；若都登录，优先级 **WorkBuddy > Trae > CodeArts** |
| 登录方式 | **浏览器 OAuth 授权，回调到本机** |
| 积分范围 | **积分显示 + 签到 / 福利领取** |
| 网关生效范围 | **打包版（LearningOS.exe）与开发预览（vite）都支持** |
| 端砚入口 | **直接换成三家入口**，不保留 |

---

## 2. 架构

### 2.1 为什么必须放启动器

`launcher/LearningOS.cs` 当前只是静态文件服务器，关键事实：

- `HandleClient`（约 267–385 行）**只读取请求头直到 `\r\n\r\n`，完全不读请求体**（上限 8192 字节）。
- 无扩展名且文件不存在的路径**一律回退 `index.html`**（约 331–334 行，SPA fallback）。
- 因此打包版里把 Base URL 填成本机端口时，`POST` 会被回退成 `index.html`，
  前端 `HTML_RESPONSE_RE`（`src/lib/ai.ts:156`）会报「AI 接口返回了网页内容而非对话数据」。
- 编译链：`launcher/build.ps1` 用系统自带 `csc.exe`（.NET Framework 4.0），**仅引用 `System.dll`**。

### 2.2 双入口设计

| 入口 | 用途 | 说明 |
|---|---|---|
| `http://localhost:5180/gw/*` | 打包版 | 与页面同源，天然无 CORS |
| `http://127.0.0.1:5181/gw/*` | 开发预览 | 仅监听 loopback；`vite.config.ts` 的 `server.proxy` / `preview.proxy` 把 `^/gw/` 转发到 `http://127.0.0.1:5181` |

这样**协议适配只写一遍**（都在 C# 里），开发与打包走同一套逻辑。

启动器未运行时，前端探测 `/gw/health` 失败 → 显示「需要启动 Learning OS 客户端」，
**不影响**现有「自带 API Key」的用法。

### 2.3 凭据存放

- 路径：`%LOCALAPPDATA%\LearningOS\accounts.json`，原子写（先写临时文件再替换）。
- 前端**永远不持有** access_token / refresh_token / AK / SK，只能读到派生的
  「是否登录 / 昵称 / 积分 / 模型列表」。
- 这是把 token 放在启动器侧而非 `localStorage` 的原因：签名算法与 AK/SK 一旦进浏览器
  就等于永久泄露。

### 2.4 统一接口清单（对前端）

```
GET  /gw/health                        → { ok, version, providers: ['workbuddy','trae','codearts'] }
GET  /gw/<provider>/account            → { loggedIn, nickname, enterprise, expiresAt }
POST /gw/<provider>/login/start        → { authUrl } 或 { pending: true }
GET  /gw/<provider>/login/poll         → { loggedIn } | { pending: true } | { error }
POST /gw/<provider>/logout             → { ok }
GET  /gw/<provider>/v1/models          → OpenAI 形态 { data: [{ id, name, ... }] }
POST /gw/<provider>/v1/chat/completions → OpenAI 形态，SSE 或 JSON
GET  /gw/<provider>/credits            → { available, unit, wallets[], subscription }
POST /gw/<provider>/checkin            → { ok, already, points, message }
```

`<provider>` 取值：`workbuddy` | `trae` | `codearts`。

---

## 3. 三家协议要点

### 3.1 WorkBuddy（阶段一，协议最接近 OpenAI）

**[已证实] 聊天**
- `POST https://copilot.tencent.com/v2/chat/completions`
- 请求体本身就是 OpenAI 形态，出站**强制 `stream: true`**。
- 必须补全的请求头：
  - 认证：`Authorization: Bearer <accessToken>`、`X-User-Id`、`X-Enterprise-Id` / `X-Tenant-Id`（有值时）
  - 客户端标识：`User-Agent`（三段式 `WorkBuddy/<ver> WorkBuddy/<ver> CLI/<ver>`）、
    `X-IDE-Type`、`X-IDE-Name`、`X-IDE-Version`、`X-Product: SaaS`、
    `X-Agent-Runtime: local-agent`、`X-Custom-Channel-Id: unknown`
  - 语义：`X-Agent-Intent: craft`、`X-Agent-Purpose: conversation`、`X-Agent-Type: main`、
    `X-Private-Data: true`、`X-Requested-With: XMLHttpRequest`
  - **trace 族（缺一会掉风控或丢上下文）**：`X-Conversation-ID`、
    `X-Conversation-Request-ID`、`X-Root-Request-ID`、`X-Conversation-Message-ID`、
    `X-Request-ID`、`X-Trace-ID`、`traceparent: 00-<trace>-<span>-01`、`b3: <trace>-<span>-1`、
    `X-B3-TraceId`、`X-B3-SpanId`、`X-B3-Sampled: 1`
- SSE：标准 `data: <json>` 分帧；上游**可能漏发 `[DONE]`**，需兜底补写恰好一个。

**[已证实] 登录（自定义流程，不是标准 RFC 8628 设备码）**
1. `POST https://copilot.tencent.com/v2/plugin/auth/state?platform=workbuddy`（匿名）
   → `data.state` + `data.authUrl`
2. 打开 `authUrl`（微信 / QQ 扫码），官方域白名单含 `copilot.tencent.com`、`codebuddy.cn`、
   `workbuddy.cn`、`workbuddy.ai`、`qq.com`、`weixin.qq.com` 等
3. `GET https://copilot.tencent.com/v2/plugin/auth/token?state=<state>`
   - **每 3 秒轮询**，业务码 `11217` = 等待中
   - `data.accessToken` 非空 = 成功
   - 流程 TTL **10 分钟**
4. 账号信息：`GET /v2/plugin/login/account?state=` 或 `GET /account` 或 `GET /v2/plugin/accounts`

Token 字段：`accessToken`/`access_token`、`refreshToken`、`expiresIn`/`expiresAt`、
`refreshExpiresIn`/`refreshExpiresAt`、`domain`、`account.uid`、`enterpriseId`。

**[已证实] 刷新**
- `POST /v2/plugin/auth/token/refresh`，头 `X-Refresh-Token: <refreshToken>`
  （该头**只出现在刷新请求**，聊天请求永不带）
- 提前 **5 分钟**刷新；401 触发强制刷新 + 同账号重试一次
- **刷新令牌换发后旧值立即失效 → 必须先落盘，再向等待者报成功**
- `404`/`405` 视为区域/端点不匹配，不当作凭证失效

**[已证实] 模型**
- `GET /v3/config` 的 `data.models[]`，失败回落内置表
- 本机真实账本里出现的 DeepSeek 变体只有 `deepseek-v4.1-flash` 与 `deepseek-v4.1-flash-sg`
- **默认 `deepseek-v4.1-flash`**
- 内置表还有 `auto`、`default`、`deepseek-v4-pro`、`glm-5.1`、`kimi-k2.6`、`hunyuan-2.0-instruct` 等 27 条
- 过滤规则：拒绝 `completion-`、`codewise-`、`hunyuan-image`、`deepseek-r1-0528`、
  `kimi-k2-instruct`、`default-1.` 等前缀；要求 `maxOutputTokens >= 16000`

**[已证实] 积分**
- 个人版：`POST /v2/billing/meter/get-user-resource`
  - 返回 `Accounts[].packages[]`，每包含 `remain` / `total` / `used` / `unit` / `name` /
    `expireAt` / `unlimited`
  - **剩余量直接读 `remain`，不是 `total - used`**
  - 汇总键：`kind`、`unlimited`、`totalLeft`、`planLeft`、`bonusLeft`
- 企业版：`POST /v2/billing/meter/get-enterprise-user-usage`
  - **语义相反**：`credit` = 本周期已用，`剩余 = limitNum - credit`，`-1` = 不限

**[已证实] 签到 / 福利**
- 签到前置探测：`POST /v2/billing/meter/checkin-activity-status` → `active`、`today_checked_in`、`daily_credit`
- 签到：`POST /v2/billing/meter/daily-checkin`
  - 幂等码 `10001` / `14001` = 今日已签到
  - 企业号返回 `400 code 10001`「企业账号不支持该操作」
  - **Global 版无签到**（`checkin: false`）
- 福利：`POST /billing/meter/claim-gift`、`POST /billing/meter/claim-compensation`
- 成长任务：`GET /activity/growth/tasks` → `POST /activity/growth/tasks/accept`（body `{task_codes:[...]}`）
  → `POST /activity/growth/tasks/<task_code>/claim`（**无 body，任务码在路径**）
  - **领奖必须打 `www.workbuddy.cn` 并带 `x-client-platform: web` + workbuddy.cn 的 Origin/Referer**
  - 不能复用聊天端点的 CLI 头
- 连登：`GET /activity/growth/streak`、`POST /activity/growth/redeem`（body `{tier, client_token}`）
- 抽奖：`GET /activity/growth/lottery/summary`、`POST /activity/growth/lottery/draw`

**[已证实] 风控**
- 上游对 CLI 的 system prompt 模板做**逐字精确匹配**，命中即 `400` + 审核文案
  → 出站前替换/插入网关自有 system prompt
- 关键错误码：
  - `402` / 余额关键词 → 硬冷却到次日 04:00
  - `429` → 软冷却 600 秒起，指数退避封顶 2 小时
  - `429` + `code 6004` → **模型级**限流，换其他模型立即可用
  - `11101` / `Unmarshal chat params failed` → 请求体畸形，不罚账号
  - `11-128` / `content_block::matched` → 内容拦截，不罚账号
  - `12153` → session 失效，连续 3 次才禁用
  - **`11140` + `account has been restricted` / `unusual activity` → 致命，立即停号**
  - `14015/14016/14017` → Fatal，冷却 60 秒
  - `11115/11101/11133/11158` → Fatal，**不重发相同请求**

### 3.2 Trae（阶段二，协议差异最大）

**[已证实] 聊天 —— 不是 OpenAI 兼容**
- `POST https://trae-api-cn.mchost.guru/api/agent/v3/llm_utils_chat`
- 请求体由白名单重建（多余字段丢弃），**必须带 `function`**（如 `chat_v3`），
  **`model` 与 `config_name` 必须同值**
- 消息变换（漏做会直接 400）：
  - `developer` → `system`
  - assistant 的 `tool_calls[].function` → `function_call`
  - 字符串 `content` → `[{ type: 'text', text: ... }]`
  - `role: 'tool'` 内容归一为 text/image 数组，图片搬到后续 user 消息
  - 孤儿 tool 消息丢弃；连续 assistant 消息合并
- 请求头：`Authorization: Cloud-IDE-JWT <token>`（**不是 Bearer**）、
  `x-cloudide-token`、`x-ide-token`、`x-app-id: 6eefa01c-1036-4c7e-9ca5-d891f63bfcd8`、
  `x-app-version: 0.1.69`、`x-ide-version: 0.1.69`、`x-ide-version-code: 20260917`、
  `x-ide-version-type: stable`、`x-device-type: windows`、`x-plugin-channel: icube-ai`、
  `request-traffic-type: prod`、`x-uid`、`x-machine-id`、`x-device-id`、
  `x-request-id` / `x-trae-request-id`（每请求新 UUID）
- SSE：`event` 名可能是空、`output`/`message`/`delta`/`content`/`text`/`answer`/`chunk` 等；
  **终止帧是 `event: done`，上游不发 `[DONE]`** → 需转成标准 OpenAI chunk 并补 `data: [DONE]`
- 内容抽取顺序：`response` → `content` → `delta.content` → 裸 `delta` → `text` → `message`
- 推理抽取：`reasoning_content` / `reasoning` / `delta.reasoning_content` / `delta.reasoning`
- `finish_reason` 映射：`max_tokens|max_output_tokens|max_length` → `length`；
  `sensitive` → `content_filter`；有 tool_calls 且 `stop` → `tool_calls`
- **上游可能 HTTP 200 + SSE `event: error`**；首帧即错误时不向客户端吐任何字节

**[已证实] 登录（PKCE S256 + loopback 回调，无 state）**
- 授权页：`https://api.trae.cn/authorization?<固定顺序 query>`
- 回调：`http://127.0.0.1:<随机端口>/authorize`（路径硬编码 `/authorize`，仅绑 127.0.0.1）
- client_id：SOLO `en1oxy7wnw8j9n`；IDE `ono9krqynydwx5`
- PKCE：48 随机字节 base64url 无 padding → `code_verifier`；challenge = SHA-256 → base64url；
  **method 字符串是 `S256`**
- **`state` 不存在**，回调不校验
- **设备绑定（最易踩的坑）**：每次登录生成 EC P-256 密钥对，SPKI PEM 放进
  `DeviceInfo.DevicePublicKey`；**空公钥 → HTTP 401 / 业务码 20405**。私钥必须持久化。
- `device_id` = 16 位随机数字；`machine_id`、`login_trace_id` = UUID v4
- 换码：`POST https://api.trae.cn/trae/api/v3/oauth/ExchangeToken`
  body：`ClientID`、`AuthCode`、`CodeVerifier`、`IDEVersion`、`DeviceInfo{DeviceID, MachineID,
  PlatformCode, DeviceType, DeviceName, DeviceModel, ClientVersion, DevicePublicKey, DeviceBrand,
  DeviceCPU, OSInfo, OSVersion}`

**[已证实] 刷新（路径与换码不同，易错）**
- `POST https://api.trae.cn/cloudide/api/v3/trae/oauth/ExchangeToken`
- body：`{ ClientID, RefreshToken, ClientSecret: "-", UserID: "" }`
- 提前按 JWT `exp` 刷新；`10101`（client 不匹配）→ 换 client_id 重试
- 失效码：`401`、`1001`、`20101`、`20401`/`20405`（设备被拒）

**[已证实] 模型**
- `POST https://trae-api-cn.mchost.guru/api/ide/v1/batch_get_detail_param`
- 响应 `function_configs[]` → `config_info_list[]`，每项含 `config_name`、`display_config`、
  `model_detail_list[]`、`consumption_rate`
- **下拉项必须是 `(config_name, function)` 对**，展示用 `display_name` → `config_name`
- 只接受 7 个 chat function：`chat_v3`、`solo_work_lite`、`solo_agent`、`solo_agent_lite`、
  `solo_coder`、`solo_work_remote`、`solo_agent_remote`
- 新目录会为每个基座额外生成 `<config_name>-max` 变体
- **必须带 `X-Ide-Version-Code`**，否则目录为空/异常
- 缓存 TTL 1 小时
- 源码中**没有任何硬编码模型 id**，全部由账号目录决定

**[已证实] 积分**
- `POST https://api.trae.cn/trae/api/v2/pay/ide_user_ent_usage`（body `{}`）
- `POST https://api.trae.cn/trae/api/v1/pay/ide_user_pay_status`（best-effort）
- 计分规则：
  - 过滤 `product_type == 3`、`is_hide == true`、`status == 3`
  - **`-1` 表示不限**；缺失是 null 不是 0
  - basic 剩余 = `basic_usage_limit - basic_usage_amount` + 正 bonus，clamp 到 0
  - credits 池 = Σ`max(credits_limit - credits_amount, 0)`
  - 套餐名取 `display_desc`，否则按 `product_type` 映射（0 Free、1|9 Pro、4|5 Pro+、6 Ultra、8 Lite、100 CNExpress）

**[已证实] 签到**
- `POST /trae/api/v2/ug/checkin_credits/status`
- `POST /trae/api/v2/ug/checkin_credits/claim`
- 业务码：`0` 成功、**`9074` 被风控拒绝（当日不再重试）**、`1001` token 失效
- **风控要点**：claim 的 `device` 每次用 16 位随机数**现生成**，放在 UG 请求头；
  status → claim → 再 status 同一轮共用同一 device；**静态复用会触发 9074**
- UG 独立头：`x-user-region: CN`、`accept-language: zh-CN`、`package-type: stable_cn`、
  `x-lgw-req-sdk-type: 3`、`x-market-client-id: VSCode 1.107.1`、
  `x-tt-trace-id: 00-{}-{}-01`，UA `VSCode 1.107.1 (TRAE CN)`
- **Intl / solo-intl 无签到通道**

### 3.3 CodeArts（阶段三，签名最复杂）

**[已证实] 聊天 —— 认证是 AK/SK 签名，不是 DPoP**
- `POST https://snap-access.cn-north-4.myhuaweicloud.com/api/v2/chat/completions`
- **DPoP 只用于 STS 换 token 端点**；聊天走 `SDK-HMAC-SHA256` 签名
- 签名算法：
  ```
  canonicalRequest = METHOD \n canonicalURI \n canonicalQuery \n canonicalHeaders \n signedHeaders \n payloadHash
  stringToSign     = "SDK-HMAC-SHA256" \n X-Sdk-Date \n sha256hex(canonicalRequest)
  signature        = hmacSHA256hex(secretKey, stringToSign)
  Authorization    = "SDK-HMAC-SHA256 Access=<AK>, SignedHeaders=<a;b;c>, Signature=<hex>"
  ```
  - **参与签名 = 发出去的全部头**（除 `Authorization` 自身）
  - 头名小写、值 trim、按名排序，`name:value\n`，signedHeaders 用 `;` 连接
  - canonicalURI 逐段重编码并强制以 `/` 结尾
  - 非 PUT/PATCH/POST 且无 `X-Sdk-Content-Sha256` 时用空体 hash `e3b0c442...b855`
  - `X-Sdk-Date` 格式 `%Y%m%dT%H%M%SZ`
  - **顺序敏感**：必须先定稿 model 名、session id、body，再签名；重签前删旧 `Authorization`
- 伪装头（**全部参与签名**）：
  `client_version: Vscode_26.9.101`、`plugin-name: snap_vscode`、`plugin-version: 26.9.101`、
  `Agent-Type: ChatAgent`、`X-Language: en-us`、`is_confidential: false`、
  `model-id` / `model-name` / `x-model-id` **三者同值**、`User-Session-Id`（32 位 hex，无连字符）
- 请求体 OpenAI 兼容；`max_tokens` 上限 **65536**；`stream: true` 时注入 `stream_options.include_usage`
- 需剥离历史 assistant 消息里的 `reasoning_content` / `reasoning`
- SSE 是**标准 OpenAI 结构**，`[DONE]` 收尾

**[已证实] 登录（PKCE + DPoP）**
- 授权页：`https://codearts.huaweicloud.com/portal/authorize`
  - query 顺序固定：`theme=2&locale=<zh-cn|en>&uri_scheme=vscode-codebot&client_id=vscode-codebot&port=<port>&code_challenge=<...>&code_challenge_method=SHA-256&ticket_id=<32hex>&auth_callback_url=<http://127.0.0.1:port/oauth/callback>&plugin-name=snap_vscode&plugin-version=26.9.101`
  - **method 字符串是 `SHA-256`，不是 `S256`**（与 Trae 相反）
- 回调：`127.0.0.1:0` 临时端口，路径必须是 `/oauth/callback`；接受 `code` 或 `secret` 非空
- 换 token：`POST https://sts.cn-north-4.myhuaweicloud.com/v1/oauth2/tokens`
  - `Content-Type: application/x-www-form-urlencoded`
  - 头 `Accept: application/json` + `DPoP: <proof>`
  - body：`client_id` / `code` / `code_verifier` / `grant_type=authorization_code` / `redirect_uri`
- DPoP proof：JWS，头 `{alg:"ES256", typ:"dpop+jwt", jwk:{kty:"EC",crv:"P-256",x,y}}`
  （**不含 `d`**）；claims `htm`（大写方法）、`htu`（精确 URL）、`iat`（秒）、`jti`（32 随机字节 → 64 位 hex）
- 返回体取嵌套 `credentials`：`access_key_id`、`secret_access_key`、`security_token`、
  `expiration`、`refresh_token`
- 身份：先解 `refresh_token` JWT payload → `user_profile`（`account_id`→`domain_id`、
  `principal_id`→`user_id`）；失败则 `GET /v5/caller-identity`

**[已证实] 刷新**
- 同一 token 端点，form：`grant_type=refresh_token` + `client_id` + `code_verifier` + `refresh_token`
- 新 DPoP proof（`htm=POST`，`htu` 为精确 URL）
- 提前 **15 分钟**；时间戳解析失败视为过期
- 失败但旧凭据未过期 → 继续用旧的；已过期 → 报错不发请求

**[已证实] 模型**
- `GET https://snap-access.cn-north-4.myhuaweicloud.com/v1/model/builtin`（**需签名**）
- 头：`Content-Type: application/json`、`Accept`、`X-Language`、`plugin-name`、`plugin-version`、
  `client_version`、`is_confidential: false`、`Agent-Type: PromptCenter`
- 返回 `{ builtinModels: [{ enable, model_id, model_name, model_desc, context_window,
  max_tokens, supports_images, display_enabled, credit: [{...}] }] }`
- 合并顺序 **agent → builtin → benefit**，按 id 精确去重、先到先得
- 福利目录：`GET https://opengw.developer.huaweicloud.com/api/v1/gateway/config`
  （`host_signed=true`、`domainless=true`、**不带 Agent-Type**）
- **无默认模型**（目录不输出任何 default 标记）
- 本机缓存里是 `deepseek-v4.1-flash-1017`（`contextWindow 1048576`、`maxOutputTokens 65536`），
  **未见 `-1214`**

**[已证实] 积分**
- `GET https://snap-access.cn-north-4.myhuaweicloud.com/snap-manager/v1/statistics/plugin`（**需签名**）
  - 头只有 `Accept`、`X-Language`、`plugin-name`、`plugin-version`
  - **不加 `Content-Type`，不加 `Agent-Type`**
- 返回 `metrics[]`（`usage_token_num`、`package_credit_amount`、`package_credit_used`、
  `package_credit_remain`、`value`）+ `package{}`
- 计算：`available` 只按积分算 = 各 meter `credit_remaining` 求和；
  `usageTotalPackageCredit` 是汇总行，与分项和一致时不重复相加
- `limit <= 0` 表示无上限；`package_token_amount == 1` 是占位符不算额度

**[已证实] 签到 / 福利 —— 没有独立签到端点**
- 每日签到走 ops 福利流，**三步 + 回读**：
  1. `GET /v1/ops/delivery?channel=IDE` → `{ items: [{ campaignId, type, title, claimable,
     status, benefitAmount, benefitUnit }] }`
  2. `POST /v1/ops/claim` body `{ campaignId, idempotentKey, channel: "IDE" }`
     - 响应 `code` **必须 == 0**，且 `data.campaignId` **必须与请求一致**，否则中止确认
  3. `POST /v1/ops/confirm` body `{ campaignId }`
  4. **回读 `GET /v1/ops/delivery?channel=IDE`**，必须看到 `claimable=false` 且
     `status ∈ {CONFIRMED, CONSUMED}` 才算成功
- `idempotentKey` 格式 `claim_{campaignId}_{now_ms}`
- **发请求前先落台账**（字段 `version/day/attempts/lastAttemptMs/accepted/campaigns{...}`，`version=2`）；
  台账写不进去就不发请求
- 「已领取」只认 `claimable=false` 且 `status` 为 `CONFIRMED`/`CONSUMED`；
  `CLAIMED` = 已领但待 confirm，需继续确认
- 限流：非手动写入**每天 ≤6 次、间隔 ≥10 分钟**（UTC+8）
- 新手礼在 `onboarding`：同组端点，只做一次性 `NEW_USER_REGISTER`

**[已证实] 错误码（关键，别搞错）**

| 码 / 条件 | 含义 | 处置 |
|---|---|---|
| `401` | `token_expired` | 刷新后同账号重试一次 |
| `403` / `429` | `quota_limited` | 冷却并轮换 |
| 内容策略 | `content_blocked` | **不惩罚账号**，换中性提示重试一次 |
| `STS5.1806` + `refresh code has expired` | refresh token 失效 | 必须重新网页登录 |
| `STS5.1805` | PKCE verifier 错 | **不消耗**授权码，可换候选重试 |
| `APIGW.0106` / `InvalidDPoPHeader` | DPoP 头非法 | 重新生成 proof |
| `APIG.0301` / `SignatureDoesNotMatch` | 签名错误 | 检查头集合与时间戳 |
| **`InferHub.001001020`** | **模型不支持图片输入** | **不是过期！不要换号或冷却** |
| `InferHub.002002009.404` / `TM.00001001` | 模型未注册 | 换模型 |
| `InferHub.4291.200` / `insufficient quota` | 流内欠费 | 403 `insufficient_quota`，换号 |
| `TM.00001041` | 第 4 个并发对话 | **不降级不换号** |

**[已证实] 并发**
- 每账号默认 **3 并发会话**（上限 64）；第 4 个上游报 `TM.00001041` / HTTP 400
- 需 `PUT {base}/snap-manager/v1/chat-session/heartbeat?status=busy|idle`，body `{}`，
  头含 `x-client-type: kernel`、`user-session-id`、`x-snap-traceid`，**签名含 Host**，
  间隔 **30 秒**
- 本地准入满返回 **409 + `session_concurrency_limit`**（不是 429）

---

## 4. 前端改动清单

### 4.1 契约（`src/lib/types.ts`、`src/lib/index.ts`，协调者专属）

`AiProviderConfig` 增加一个可选字段：

```ts
/** When set, this provider is served by the local gateway; no API key lives in the browser. */
gateway?: 'workbuddy' | 'trae' | 'codearts';
```

新增类型：`GatewayAccount`、`GatewayCredits`、`GatewayModel`、`GatewayCheckinResult`。

新增导出：`gatewayAvailable`、`listGatewayAccounts`、`startGatewayLogin`、`pollGatewayLogin`、
`logoutGateway`、`getGatewayCredits`、`claimGatewayCheckin`、`listGatewayModels`。

> `contract.test.ts` 是协调者专属且不可削弱。若新增导出需登记，由协调者决定。

### 4.2 关键修正：`apiKey.trim()` 误判（**最容易漏**）

以下位置都用 `apiKey` 非空判断 AI 是否可用，**网关型服务商会被误判为不可用**：

| 文件 | 行号 | 现有写法 |
|---|---|---|
| `src/lib/chat.ts` | 333 | `if (provider && provider.apiKey.trim())` |
| `src/lib/bilingual.ts` | 72 | `if (provider && provider.apiKey.trim())` |
| `src/components/simpleEnglish.ts` | 109 | `if (provider?.apiKey?.trim())` |
| `src/lib/translate.ts` | 175 | `if (settings?.apiKey?.trim())` |
| `src/components/bookCover.ts` | 264 | `if (!settings?.apiKey?.trim()) return fallback;` |
| `src/lib/ai.ts` | 66 | `aiConfigured = () => Boolean(getAiSettings()?.apiKey?.trim())` |
| `src/lib/ai-providers.ts` | 349 | `usable = (p) => Boolean(p && p.enabled && p.apiKey.trim())` |

**统一抽成一个判定函数**（放 `src/lib/ai-providers.ts` 或新 `src/lib/gateway.ts`）：

```ts
// 语义：有自带 Key，或由网关供能且该网关已登录
export function isProviderUsable(p: AiProviderConfig | undefined): boolean {
  if (!p || !p.enabled) return false;
  if (p.apiKey.trim()) return true;
  return Boolean(p.gateway && gatewayLoggedIn(p.gateway));
}
```

七处全部替换。**漏一处就会出现「登录了但功能仍不可用」的诡异现象。**

### 4.3 `chatEndpoint`（`src/lib/ai.ts:116`）

网关服务商的 `baseUrl` 设为 `http://127.0.0.1:5180/gw/<provider>/v1`。
现有逻辑会把 loopback 且端口不同的目标改写成 `/local-ai/<port>/...`，
但 `/gw/` 是同源路径，**需要为 `/gw/` 前缀加一条直连规则**（不改写、不转发）。

同步更新 `src/lib/ai-endpoint.test.ts` 覆盖该分支。

### 4.4 设置页（`src/views/SettingsView.svelte`）

**删除端砚入口**
- `useFreeAi()`（约 239 行）
- `FREE_AI` 的 import 与全部引用（约 6、240–245、1297–1309 行）
- `.free-ai`、`.free-ai-title`、`.free-ai-steps`、`.free-ai-note` 样式（约 2682 行起）

**新增三家账号卡片**
- 新建 `src/components/GatewayAccountCard.svelte`
- 每张卡片包含：登录 / 退出、昵称、积分条、签到按钮、模型下拉
- 三种状态：未登录（显示登录按钮 + 说明）、登录中（轮询提示）、已登录（昵称 + 积分 + 操作）
- 网关不可用时（`/gw/health` 失败）显示「需要启动 Learning OS 客户端」并提供下载/启动说明

**`src/lib/ai-hosts.ts`**
- `FREE_AI` 改为三家网关描述符（名称、说明、登录入口），或删除并由新组件承载文案

### 4.5 优先级

三张卡片都登录时，`resolveAiProvider` 按 `workbuddy → trae → codearts` 排序为默认。
实现方式建议：在 `sanitizeProvider` / `sortProviders` 里给网关型服务商一个固定权重，
或让 `resolveAiProvider` 的 feature 匹配阶段按该顺序查找。

---

## 5. 分阶段交付

每阶段独立可验收，**都同时覆盖打包版与开发预览**。

| 阶段 | 范围 | 说明 |
|---|---|---|
| **一** | 网关骨架 + WorkBuddy 全链路 | 协议最接近 OpenAI；含登录、聊天、模型、积分、签到、成长任务领奖 |
| **二** | Trae | 非 OpenAI 适配 + PKCE loopback + EC P-256 设备公钥 + SSE 转换 |
| **三** | CodeArts | AK/SK 签名 + DPoP STS + ops 福利三步流 + 并发心跳 |

建议按阶段提交验收，不要一次性三合一。

---

## 6. 验证

### 自动化

```bash
npm run check    # svelte-check，0 错误 0 警告
npm test         # vitest
npm run build    # vite build
```

三条必须全绿。

新增测试：
- `scripts/gateway.test.mjs`（首行 `// @vitest-environment node`）
  - 用本机假上游验证：请求体改写、SSE 转换、错误码映射、**凭据不泄漏到响应**
  - 参照现有 `scripts/ai-forwarder.test.mjs` 的写法（`createServer` + `listen(0)` + `afterEach` 清理）
- `src/lib/gateway.test.ts`
  - mock `fetch` 验证 `/gw/*` 客户端封装
  - 验证 `isProviderUsable` 对网关服务商的判定

### 端到端

- 编译启动器：`powershell -File launcher/build.ps1`
- 确认两个入口都通：`http://localhost:5180/gw/health`、`http://127.0.0.1:5181/gw/health`
- 无头浏览器脚本（参照 `scripts/e2e/full-browser.mjs`）：
  设置页出现三张卡片 → 点登录弹出授权页 → 假上游模拟回调 → 卡片显示积分 →
  点签到 → 阅读页用该服务商翻译成功
- **打包版实测**：双击 `LearningOS.exe`，确认 AI 调用不再出现
  「AI 接口返回了网页内容而非对话数据」

---

## 7. 风险与非目标

### 风险

- **上游会变**：三家都是逆向接口。Trae 的 `X-Ide-Version-Code`（`20260917`）、
  WorkBuddy 的 UA 版本号更新即可能失效。**把所有版本常量集中在一个文件**便于统一更新。
- **模型 id 不能硬编码**：`deepseek-v4.1-flash-1214` 在三家都**不保证存在**
  （WorkBuddy 是 `deepseek-v4.1-flash`；Trae 由账号目录决定；CodeArts 缓存里是 `-1017`）。
  **必须从动态目录取，目录失败才回落内置表。**
- **风控**：WorkBuddy `11140` 是致命码（账号被限制）；Trae 签到 device 复用触发 `9074`。
  UI 需明确提示「使用自己的账号，请遵守各平台条款」。
- **账号风险提示**：这类接入依赖官方客户端凭据，存在被平台判定为非官方客户端风险。
  设置页需给出如实说明，不做隐瞒。

### 非目标

- 图片生成（WorkBuddy `images/gen`、Trae 图像）
- 企业版权限池查询（`/console/accounts`、池端点 403）
- CodeArts 的 SystemOne 决策模型
- 多账号池、熔断、会话粘性（这些是 wb2api 级运维能力，超出阅读器需求）
- 不新增 npm 依赖；C# 侧需补 `System.Security`（ECDsa / HMAC）与 `System.Net.Http` 引用，
  仍用系统自带 `csc.exe` 编译

---

## 8. 参考实现（本机已有，可直接对照）

| 参考 | 路径 | 用途 |
|---|---|---|
| WorkBuddy 完整协议文档 | `C:\Users\21715\wb2api-panel\README.md` | 907 行，含全部端点、错误码、冷却策略 |
| WorkBuddy 配置全字段 | `C:\Users\21715\wb2api-panel\config.example.json` | 出站头、提示词模式、池参数 |
| WorkBuddy 真实模型与成本账本 | `C:\Users\21715\wb2api-panel\data\state.json` | 实证 `deepseek-v4.1-flash` 存在 |
| 三家插件清单 | `C:\Users\21715\.agent2api-3.5.1-20261124\plugins\agent2api-wasm-*\*\pack.json` | provider id、版本、origins |
| 三家插件能力声明 | 同目录 `wasm.json` | `origins`、`requires`、并发上限 |
| 公开源码 | `https://github.com/ProvidersPlugin/Agent2Providers` | Trae 用 tag `wasm-trae-v0.1.1`；CodeArts 只有 `main` |
| 现有转发器测试范式 | `scripts/ai-forwarder.test.mjs` | 网关测试写法参考 |

---

## 9. 待实测项（不要当成既定事实）

以下因调研环境限制未能验证，执行时需先自测：

1. **三家上游的 CORS 预检**是否放行 `http://localhost:5180`（预计不放行，但需实测确认）。
2. **WorkBuddy 动态目录**（`GET /v3/config`）是否返回带数字后缀的新模型 id。
3. **CodeArts 是否对某些账号返回 `deepseek-v4.1-flash-1214`**（当前本机缓存只有 `-1017`）。
4. **Trae 账号实际目录**里有哪些 `config_name`（源码无硬编码）。
5. WorkBuddy 当前 `X-IDE-Version` / UA 版本号是否仍被上游接受。

---

## 10. 完成后

按 `AGENTS.md` 要求写 `docs/reports/<role>-<milestone>.md`，包含：
做了什么、**没做什么及原因**、三条命令的**确切结果**、已知问题、以及任何 requests。

报告要如实——协调者会逐条核验。
