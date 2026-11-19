# 账号与同步方案（S 系列）

状态：已定稿（2026-11-19，总指挥）。用户决定：账号和学习数据放**现有阿里云杭州 ECS**，Cloudflare 只用于备份（R2）。
登录方式：**用户名 + 密码**。同步范围：**生词本、复习进度、阅读统计、少量偏好**；文章正文和 PDF 只留在用户本机；
AI 密钥永远只留在用户本机。

## 1. 部署形态

```
https://learningos2026.xyz/app/            ← 新版静态文件（dist/），由 nginx 直接提供
https://learningos2026.xyz/app/api/...     ← 新服务，nginx 反代到 127.0.0.1:8797
https://learningos2026.xyz/  /api/ ...      ← 旧官网和旧服务（8796），本系列一律不碰
```

- 复用现有备案、域名和 HTTPS 证书，不新增 DNS 记录。
- 应用构建用相对路径（`base: './'`），放在 `/app/` 下无需改代码；service worker 作用域自然是 `/app/`。
- 新服务：Python 3.11 + Flask + gunicorn + SQLAlchemy，systemd 托管，监听 127.0.0.1:8797。
  数据库用 ECS 上已有的 MySQL，**新建独立库 `learningos_next` 和独立账号**，不复用旧库。
- 流量控制（ECS 按流量计费）：nginx 开 gzip（含 `application/json`、`.json`、`.js`、`.css`、`.svg`、`.webmanifest`）；
  `assets/` 和 `dict/*.json` 长缓存，`index.html`、`sw.js`、`precache.json`、`manifest.webmanifest` 不缓存；
  接口按 IP 限流。建议用户在阿里云控制台设带宽峰值和费用预警。
- 备份：每天 mysqldump → gzip → R2 私有桶 `learningos-private` 的 `next/` 前缀，保留 30 天。

## 2. 账号

- 用户名：3–20 位，`[a-z0-9_]`，不区分大小写（统一存小写）。密码：8–64 位，不能和用户名相同。
- 密码用 **bcrypt（cost 12）** 存哈希；登录时用户不存在也要跑一次 bcrypt，避免用时差探测用户名。
- 登录令牌：32 字节随机数，库里只存 SHA-256；放在 **HttpOnly、Secure、SameSite=Strict、Path=/app/** 的 cookie
  `lo_session` 里，30 天有效，使用时滑动续期。前端代码拿不到令牌。
- 防跨站伪造：所有改数据的请求必须带请求头 `X-LO-Client: 1`（加上 SameSite=Strict，足够）。
- 限流：注册每 IP 每小时 5 次；登录按「IP」和「用户名」各自 15 分钟 10 次失败；其他接口每 IP 每分钟 120 次。
  超限返回 429 和中文提示。nginx 层再加一道。
- 忘记密码：没有邮箱，无法自助找回。服务器上提供管理命令 `flask --app server.app reset-password <用户名>`，
  在终端打印一次性临时密码，用户登录后必须改密码。
- 注销账号：用户输入密码后，删除账号和全部同步数据（个人信息保护法要求的删除权）。
- 隐私：注册时必须勾选「已阅读隐私说明」。只收集用户名、密码哈希、同步数据、登录时间；不收集手机号、邮箱、真实姓名。
  隐私说明页由界面实现，内容总指挥另写。

## 3. 接口约定（前缀 `/app/api`，JSON，UTF-8）

统一返回：成功 `{"ok": true, "data": ...}`；失败 `{"ok": false, "error": {"code": "...", "message": "中文提示"}}`，
配合 HTTP 状态码（400 参数错、401 未登录、403、404、409 冲突、413 太大、429 限流、500）。

| 方法 | 路径 | 请求 | 返回 data |
|---|---|---|---|
| GET | `/health` | – | `{"version": "...", "time": 毫秒}` |
| POST | `/auth/register` | `{username, password, agreePrivacy: true}` | `{user: {username, createdAt, mustChangePassword: boolean}}`，并设置登录 cookie；登录和 `/auth/me` 同样返回该布尔值 |
| POST | `/auth/login` | `{username, password}` | 同上 |
| POST | `/auth/logout` | – | `{}`，清除 cookie |
| GET | `/auth/me` | – | `{user}`；未登录 401 |
| POST | `/auth/password` | `{oldPassword, newPassword}` | `{}`；同时让该用户其他设备的登录失效 |
| POST | `/auth/delete` | `{password}` | `{}`；删除账号和全部数据，清除 cookie |
| GET | `/sync?since=<seq>&limit=<≤500>` | – | `{records: [...], cursor: <seq>, hasMore: bool}` |
| POST | `/sync` | `{requestId, records: [...]}` | `{applied: n, ignored: n, cursor: <seq>}` |
| POST | `/ai-proxy/<host>/<path>` | 原样转发 | 原样返回上游响应 |

### 同步记录

```json
{ "kind": "word", "key": "abandon", "data": { ... } , "updatedAt": 1795030000000, "deleted": false }
```

- `kind` 只允许：
  - `word`：key = 词头（小写）；data = `{contexts, savedAt, srs}`（**不传 `entry`**，词典释义由客户端本机词典补全）。`srs.learningSteps` 可选，取非负安全整数，表示 FSRS 的当前学习步数。旧记录可省略。
  - `day`：key = `YYYY-MM-DD:<设备ID>`；data = `{words}`。每台设备各记各的，显示时按日期求和，天然不冲突。
  - `pref`：key 目前只有 `dailyGoal`；data = `{value}`。
- 删除用墓碑：`deleted: true`、`data: null`。墓碑保留 180 天后由维护命令清理。
- 冲突规则：**按 `updatedAt` 后写者胜**；相等时保留服务器已有的。服务器把超过「当前时间 + 5 分钟」的 `updatedAt`
  压到当前时间，防止时钟错乱的设备永远获胜。
- 服务器给每次写入分配**单调递增的 `seq`**（每个用户独立或全局皆可），拉取时按 `seq` 增量返回，不依赖客户端时钟。
- 幂等：`requestId`（客户端生成的 UUID）重复提交返回同样结果；同一 `requestId` 内容不同返回 409。
- 上限：单次最多 500 条、请求体 1 MB；单条 `data` 序列化后 ≤ 16 KB；每个用户最多 50,000 条记录（超了 413 + 中文提示）。

### AI 转发

- 只转发白名单域名（与前端共用一份名单：`shared/ai-proxy-hosts.json`，现在是 `chat.intern-ai.org.cn`、
  `internlm-chat.intern-ai.org.cn`），只走 HTTPS，只允许 POST。
- **必须登录才能用**（防止 ECS 被当成公开代理刷流量），每用户每分钟 30 次；请求体 ≤ 64 KB；上游超时 60 秒。
- 转发 `Authorization` 和 `Content-Type`，去掉 cookie、Origin、Referer；不记录请求体和密钥。
- 用户的 AI 密钥仍然存在用户本机，只是请求经过服务器中转，服务器日志里不得出现密钥。

## 4. 客户端（S2 阶段，服务端完成后再派）

- 本机仍是主数据源，离线照常使用；登录后在后台同步：启动时、每 5 分钟、复习结束、联网恢复时各同步一次。
- 本地词本需要记录 `updatedAt` 和删除墓碑（Dexie 升级），设备 ID 本机生成一次。
- 首次登录且本机已有数据：先上传本机全部记录，再拉取服务器数据合并（按上面的冲突规则）。
- 退出登录：可选「保留本机数据」或「清除本机数据」。
- 生产环境 AI 转发：`chatEndpoint` 在页面不是本机地址、且 `./api/health` 可用时，把白名单域名改走 `./api/ai-proxy/...`。
- 界面：设置页新增「账号与同步」（登录/注册、同步状态与上次同步时间、立即同步、改密码、退出、注销账号）和隐私说明页。

## 5. 阶段

| 阶段 | 内容 | 负责 |
|---|---|---|
| verify-M6 | 验收 Codex 额度用完期间总指挥写的代码（离线安装、发现页、AI 设置与转发），跑完整回归 | Codex |
| server-S1 | 新服务端：账号、同步、AI 转发、测试、部署文件（不部署） | Codex |
| core-S2 / ui-S2 | 客户端同步与账号界面 | Codex / Antigravity |
| deploy-S3 | 部署到 ECS `/app/`，先内部验收再开放注册 | Work Buddy，Codex 线上验收 |
