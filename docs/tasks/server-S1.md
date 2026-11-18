# 任务 server-S1 — Codex：新版服务端（账号、同步、AI 转发）

先读 `docs/design/accounts-sync.md`，那是本任务的契约，**接口路径、字段、错误格式、限流数字以它为准**；
你认为方案有问题，在报告里提出，不要自行改动契约。verify-M6 做完再开始本任务。

## 范围

在仓库里新建 `server/`（独立于前端，不改 `src/**`）：

1. **应用**：Python 3.11 + Flask + SQLAlchemy 2 + gunicorn。`server/app.py`（`create_app()`）、`server/models.py`、
   配置全部来自环境变量（`DATABASE_URL`、`SECRET_*`、`COOKIE_SECURE` 等），提供 `server/.env.example`，**不提交任何真实密钥**。
2. **数据库**：生产 MySQL 8（`learningos_next` 库），测试用 SQLite；建表用迁移脚本或 `flask init-db` 命令，不在请求里做 DDL。
   表至少有：用户、登录会话（存令牌哈希）、限流窗口、同步记录（`user_id + kind + key` 唯一，含 `seq`、`updated_at`、`deleted`）、
   同步回执（`requestId` 幂等）。
3. **接口**：方案第 3 节全部接口，含限流、`X-LO-Client` 校验、cookie 属性、统一错误格式、中文错误文案。
4. **AI 转发**：白名单放到 `shared/ai-proxy-hosts.json`；把 `src/lib/ai-hosts.ts` 改成从这个 JSON 读取名单
   （这是本任务唯一允许改的前端文件，改完 `npm run check`、`npm test` 要通过）。必须登录、限流、体积上限、超时、去掉敏感头、不记密钥。
5. **管理命令**：`init-db`、`reset-password <用户名>`（终端打印一次性临时密码，用户下次登录必须改）、
   `prune`（清过期会话、限流窗口、180 天前的墓碑）。
6. **部署文件**（只写，不部署）放 `server/deploy/`：
   - systemd 服务（127.0.0.1:8797，gunicorn 1–2 worker，内存上限 384M）；
   - nginx 片段：`/app/` 静态（gzip、缓存规则见方案第 1 节）、`/app/api/` 反代并对 `/app/api/auth/` 额外限流；
     **只能是新增的 `location` 块，不能改动旧站已有配置**；
   - 每日备份：mysqldump → gzip → R2 私有桶 `learningos-private/next/`，保留 30 天（参考旧仓库
     `D:\learningosdata\_project\src\learning-os\cloud\deploy\backup.service` 和 `cloud/scripts/backup.py` 的做法）；
   - `server/deploy/DEPLOY.md`：给 Work Buddy 的一步步部署说明（建库建账号、装依赖、环境变量、nginx、证书已存在、
     健康检查、回滚方法），以及「先不开放注册」的开关（环境变量 `REGISTRATION_OPEN=0`）。
7. **测试**：pytest 覆盖注册/登录/登出/改密/注销、用户名规则、错误密码、限流 429、cookie 属性、缺 `X-LO-Client` 被拒、
   两个账号数据隔离、同步增量拉取、后写者胜、相等时间保留服务器、未来时间被压回、墓碑、幂等与 409、各种上限 413、
   AI 转发白名单/未登录 401/超时/去敏感头（用本机假上游，不连真实服务）。另外写一个脚本用真实 HTTP 跑一遍完整流程
   （起服务 → 注册 → 同步 → 换「设备」拉取 → 注销）。
   如果本机能起 MySQL（例如 Docker 不可用就跳过），对 MySQL 也跑一遍；跑不了就在报告里写明只验证了 SQLite。

旧版服务端 `D:\learningosdata\_project\src\learning-os\cloud\app.py` 可以参考（bcrypt、令牌哈希、限流、同步回执的写法），
**只读参考，不要修改旧仓库，也不要把旧代码整体搬过来**。

## 不做

不连接 ECS、不部署、不改旧服务、不改 `src/**`（除 `ai-hosts.ts`）、不改 `package.json`、不做任何改变 git 状态的操作。

## 交付

代码 + `docs/reports/server-S1.md`（简体中文）：实现说明、和方案的偏差及理由、测试结果（命令和输出摘要）、
部署时需要用户或 Work Buddy 提供/决定的事项清单、遗留风险。
