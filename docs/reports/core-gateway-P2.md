# 模型账号网关第二阶段验收：Trae 接入

2026-12-16，继续 `docs/tasks/gateway-accounts.md` 的阶段二（Trae）。工作区未提交、未暂存，沿用第一阶段基线 `37ddc85` 上的未提交改动。本轮新增 Trae 网关协议、前端 Trae 卡片和对应测试；CodeArts 仍显示未开放，未发起 CodeArts 授权。

## 如何预览

- 新预览目录：`C:\Users\21715\Desktop\learningosNext\release\LearningOS-Gateway-P2\Preview.cmd`，监听 `http://localhost:5190/`，关闭第二监听口。`app/` 来自本轮 `npm run build` 的 `dist` 快照；`LearningOS.exe` 为 `launcher/build.ps1` 正式产物，大小 133,120 字节，SHA-256 `3E636C587792D7A2595FBAB6B676FB4F25A9765D047B37F2B8473BC3169B2B2D`。第一阶段预览目录 `release\LearningOS-Gateway-P1` 未修改。
- 已在本地启动正式构建的 exe（`--serve dist --port 5192 --gateway-port 0`）请求 `/gw/health`，返回 `{"ok":true,"version":"1.0","providers":["workbuddy","trae"]}`，随后结束进程。
- 真实 Trae 账号流程未验收：需要在预览页登录本人 Trae 账号，确认授权回调、模型目录、短回复、积分显示和签到。测试模型会发送一条短请求，可能消耗额度。授权链接、`accounts.json` 与令牌不要转发给他人。

## 实现

### 启动器网关（C#）

- 新增 `launcher/Trae.cs`，由 `launcher/build.ps1` 与 `Gateway.cs`、`WorkBuddy.cs` 一起编译进 `LearningOS.exe`；增加 `/r:System.Core.dll` 引用以使用 CNG 设备密钥 API。
- `launcher/Gateway.cs`：`/gw/health` 返回 `["workbuddy","trae"]`；`/gw/trae/...` 路由到 `Trae.Route`；其它平台仍返回 501「此版本尚未接入该平台」。账号仍保存在 `%LOCALAPPDATA%\LearningOS\accounts.json`（测试模式为 `LO_TEST_DIR`），当前 Windows 用户 DPAPI 加密、原子替换；网页端不接触 accessToken / refreshToken / 设备私钥。
- 浏览器授权：`login/start` 先生成 loopback 监听器（随机端口，路径固定 `/authorize`），再生成 PKCE S256、16 位数字 deviceId、UUID machineId、EC P-256 设备密钥对（CNG 生成，公钥 SPKI PEM 放入 `DeviceInfo.DevicePublicKey`，私钥 PKCS#8 PEM 落盘）；向 `GetLoginGuidance` 取登录 host（仅接受 `trae.cn` / `trae.com.cn` 的 https 默认端口地址），按官方参数顺序拼接授权地址（`auth_callback_url` 不编码，solo 参数与 `hide_saas_login=true`）。回调只接受 `/authorize`，无授权材料的 favicon/preconnect 请求返回 404 并继续等待；错误回调、`isRedirect=false`、无码/无续期串按失败上报。同一时刻只保留一轮登录，新登录会关闭旧监听器；10 分钟过期。
- 换证：授权码走 `/trae/api/v3/oauth/ExchangeToken`（多候选域名与 `api.` 派生域名）；回调直接给 `refreshToken` 时优先走续期链，续期失败则按参考实现把该串同时作为 access/refresh 保存。`GetUserInfo` 为权威身份，失败时退回回调 `userInfo` 回显，最后用每个谱系固定的 `solo-unknown`。测试环境所有出站都映射到 `LO_TEST_UPSTREAM`。
- 续期：提前 24 小时或签发龄超过 15 天主动续期；收到 401（HTTP 或流内首帧）按被拒 token 强制续期一次。候选 ClientID 顺序为 `authClientId → solo → 另一把`，遇到 `400 10101 / not matched to the client` 才换 ClientID；失败不改写原凭据；并发续期在进程内合并为一次；先落盘再重试。JWT 到期读取 `exp` / `TokenExpireAt` / `tokenExpireAt`（数字与字符串、秒与毫秒都归一）。
- 模型目录：`batch_get_detail_param`，缺失的聊天 function 再用 `get_detail_param` 补齐；按 `config_name` 归并、过滤隐藏/禁用/非 `chat_completion`/定制模型等条目，记录每个模型可用的 `(config_name, function, model_name)` 路由并缓存 1 小时；目录不可用时返回带 `fallback:true` 的候选列表。本阶段未合成 `<id>-max` Max 档位，基础模型按 `config_name` 暴露；历史 `-solo` / `-solo-max` 请求名仍会剥回基础模型。
- 聊天：请求体按白名单重建（`messages` 文本块归一、工具 `parameters` 字符串化、`tool_choice` 归一、仅保留采样字段、`max_tokens` 受目录上限约束、`reasoning_effort` 校验、`session_id`、`request_id`、`function` / `config_name` / `model_name`）；身份头包含 `Authorization: Cloud-IDE-JWT`、`X-Cloudide-Token`、`X-Ide-Token`、`X-Uid`、`X-Machine-Id`、`X-Device-Id`、版本头、`X-Plugin-Channel: icube-ai` 等。上游恒 SSE：按 `event:`/`data:` 状态机解析（支持多行 data、忽略注释/未知事件、无 `[DONE]` 的 `done` 收尾、`token_usage` 欠到下一帧、`event: error`），首包门在首个内容帧前把流内错误转成 HTTP 状态；`4001/4023/1005` 在尚未出内容时尝试同模型下一条路由，`1001/401/20101` 刷新后重试一次；流式输出 OpenAI chunk 并补唯一 `[DONE]`，非流式聚合成 `chat.completion`。`Safe` 过滤上游回复里出现的账号秘密。流式 tool_calls 未转发（当前产品聊天不使用工具调用）。
- 积分：`ide_user_ent_usage` 读取权益包（积分池、速通次数、套餐余量，`-1` 视为不限、缺失不算 0），`ide_user_pay_status` 作为补充维度；`/gw/trae/credits` 返回现有 `GatewayCredits` 形状（`available / unlimited / unit / wallets / subscription`）。401 会刷新重试。
- 签到：每轮现生成 16 位数字 deviceId，状态 → 领取 → 同设备号回查三发保持同一设备号；`9074` 不自动重试，`1001` 强制换发后最多再跑一轮；到账数额取 `credits`，为 0 才取 `extra_credits`，绝不相加。`/gw/trae/checkin` 返回 `{ok, already, points, message}`；`rewards*` 返回空列表或「暂不支持」。
- 统一错误分类：账号限制/会话失效 401、额度与限流 429（`insufficient_quota` / `rate_limited`）、输入过大 413、模型通道不可用 404、其它 502/403，不自动换其他账号绕过限制。

### 前端与核心适配

- 新增 `src/components/GatewayProviderCard.svelte`，把单个账号卡片（登录/轮询/退出、模型选择与测试、积分、签到、WorkBuddy 成长任务）抽出来复用；`src/components/GatewayAccountCard.svelte` 现在渲染 WorkBuddy 卡片、Trae 卡片和 CodeArts「此版本尚未开放授权」占位，不再把 Trae 写成未开放。
- `src/lib/gateway.ts`：`startGatewayLogin` 的授权地址校验改为按平台白名单，Trae 只允许 `trae.cn` / `trae.com.cn` 的 https 默认端口地址；`listGatewayAccounts` 合并并发请求，修复两个账号卡片同时挂载时竞态导致会话/模型目录写入被跳过、测试模型报「请重新登录并选择模型」的问题。
- `src/lib/gateway.test.ts` 新增用例覆盖并发账号列表合并与 Trae 授权地址校验（拒绝外站、接受 `api.trae.cn`）。
- `scripts/gateway-fixture.mjs`：测试编译加入 `Trae.cs` 与 `System.Core.dll`，新增假 Trae 上游（登录引导、换证、用户信息、模型目录、聊天 SSE、积分、签到、续期），并支持按测试切换被服务端作废的 accessToken。
- `scripts/gateway.test.mjs`：新增 Trae 登录回调、设备公钥、模型过滤、积分 42、签到 6（且只取一个分量）、非流式/流式聊天、上游头与信封、额度错误映射、并发 401 单次续期和退出 401 的断言。
- `scripts/e2e/gateway.mjs`：保留原有 WorkBuddy 全链路，新增断言 Trae 卡片显示「登录 Trae」；失败时同时打印两个页面 `.accounts` 文本便于排障。没有在浏览器 e2e 中点击「登录 Trae」，避免测试环境打开真实 `api.trae.cn` 授权页。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run check` | 退出码 0，0 错误，0 警告 |
| `npm run build` | 退出码 0；仍有既存的 pdf 分包大于 400 kB 提示 |
| `powershell -NoProfile -ExecutionPolicy Bypass -File launcher/build.ps1` | 退出码 0，生成 133,120 字节 `launcher/LearningOS.exe`，哈希见上 |
| `node scripts/e2e/gateway.mjs` | 通过（Chrome 157.0.8103.40）：WorkBuddy 授权/积分/签到/测试模型/选句翻译、Vite 预览共享账号与退出、Trae 卡片在线显示「登录 Trae」 |
| `npx vitest run scripts/gateway.test.mjs` | 6 项全部通过（含 Trae 登录/目录/积分/签到/聊天/并发续期/退出） |
| `npx vitest run src/lib/gateway.test.ts` | 4 项全部通过 |
| 正式 exe `/gw/health` | 返回 `providers:["workbuddy","trae"]` |
| `npm test`（全量） | 58 个文件中 57 个通过；592 项通过、1 项失败：`src/lib/exam-practice.test.ts`（未跟踪的新增文件，来自并行进行的其它任务，本轮未改动；失败内容是 AI 材料清单多出一份 `note`）。本轮涉及的所有网关/核心测试均通过 |

## 已知问题与说明

- 真实 Trae 上游未做带账号验收，现有协议依据 `ProvidersPlugin/Agent2Providers` 的 `wasm-trae-v0.1.1` 参考源码移植；真实上游若调整版本头、模型目录字段或风控策略需要再核验。平台可能限制第三方客户端接入，请遵守平台条款。
- 开发调试期间有一次测试因换证地址未映射到假上游，向真实 `https://api.trae.cn/trae/api/v3/oauth/ExchangeToken` 发出了使用假授权码 `test-code` 与临时生成设备公钥的请求，收到 HTTP 400；未使用任何真实账号、令牌或密钥。修复后所有测试出站只到本机假上游。
- Trae 未实现 Max 档位合成模型 ID、流式 tool_calls 输出、成长任务/福利领取（Trae 协议本身没有该任务列表，仅提供签到）；与原交接单的约束一致：不自动签到、不自动领取、不修改设备风控标识、不模拟官方 IDE/CLI。
- CodeArts 仍为阶段三待接入。未新增 npm 依赖，未修改 `package.json`，未执行任何 git 写操作。

## 建议的验收步骤

1. 运行 `release\LearningOS-Gateway-P2\Preview.cmd` 打开 `http://localhost:5190/`，进入设置 → AI 服务 → 使用模型账号，确认 WorkBuddy 与 Trae 两张卡片均显示登录入口，CodeArts 仍为未开放。
2. 点击「登录 Trae」，在浏览器授权页完成登录，确认回到面板后显示昵称、模型列表、积分和签到按钮；先测一条短对话再测签到，记录失败时的错误码与时间。
3. 用打包版验证同一账号在 WorkBuddy 与 Trae 之间切换时默认模型、回退顺序（WorkBuddy > Trae > CodeArts）和退出登录行为。
