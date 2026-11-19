# server-S1 新版服务端交付报告

**S1 代码和部署文件已交付，SQLite 与本机真实 HTTP 验收通过。** 可以进入 S2 客户端联调。生产 MySQL 8、Linux 服务、nginx 和 R2 需在 S3 内部验收中确认，注册默认关闭。M6 的发布验收结论单独记录在 [verify-M6.md](verify-M6.md)。

## 实现

- `server.app:create_app()` 提供 `/app/api` 下的健康、账号、同步和 AI 转发接口。数据库、限流密钥、Cookie、安全代理信任和开放注册等配置由环境变量提供。MySQL 8 使用 InnoDB，SQLite 用于本机测试。五张表均由 `init-db` 创建，请求中只读写数据。
- 账号包含隐私同意、大小写归一、bcrypt cost 12、未知用户名也执行 bcrypt、按 IP 和用户名分别限制登录失败次数。会话令牌由 32 随机字节生成，数据库只存 SHA-256，Cookie 为 `HttpOnly; Secure; SameSite=Strict; Path=/app/`，有效期 30 天并滑动续期。改密撤销其他会话，注销级联删除同步记录、回执和会话。
- 同步按账号隔离。拉取按服务端递增序号分页，写入按客户端时间判定冲突，相等保留服务器记录，超过未来五分钟的时间压回当前时间。批次核验体积、条数和字段，以账号事务原子保存记录和幂等回执。`prune` 清理过期会话、限流窗口及服务端写入满 180 天的墓碑。
- AI 代理和前端读取同一份 `shared/ai-proxy-hosts.json`。代理仅允许已登录用户 POST 到名单内 HTTPS 主机，每账号每分钟 30 次，输入最多 64 KiB，建立连接和读取完整响应共享 60 秒期限。请求只传业务头 `Authorization` 和 `Content-Type`，应用日志不记录密钥或请求体。
- 提供 `init-db`、`reset-password` 和 `prune` 三个管理命令。[部署手册](../../server/deploy/DEPLOY.md) 包含独立数据库和账号、systemd、nginx、每日 R2 备份、健康检查和回滚方法。ECS、旧服务、R2 桶及其生命周期规则均未在本次交付中操作。前端修改限于 `src/lib/ai-hosts.ts` 读取共用名单，S2 的账号界面和同步调度由后续任务交付。

## 契约细节和实现取舍

- 路径、请求字段、成功响应形状和限流数字按方案实现。密码以带用途前缀的 SHA-256 摘要作为 bcrypt 输入，固定为 32 字节，支持 64 个多字节字符。数据库保存 bcrypt 哈希。
- 临时密码只能成功登录一次。首次登录获得受限会话，允许查看账号、登出和改密，其他受保护接口返回 `403 password_change_required`。S2 可用该错误触发改密流程。临时会话遗失时由管理员重新签发。
- 同一 `requestId` 的比较以规范化 JSON 为准，对象字段顺序变化仍视为同一内容。回执保留首次响应中的游标。50,000 条上限包含仍在保留期内的墓碑，更新已有键依然可写。同步数据按现有生词本字段校验，普通阅读统计和每日目标分别接受非负整数和正整数。
- AI 代理保留上游 HTTP 状态、响应字节及内容类型、编码和重试提示。为保护同源 Cookie 并维持转发白名单，代理丢弃上游 `Set-Cookie` 和 `Location`，也不跟随重定向。响应先缓冲再返回，以便上游中途失败时发送中文错误，因此当前不支持逐段推送 SSE。S1 本地超时返回 `500 upstream_timeout`，真实上游的错误状态和响应体原样透传。

## 验证结果

本机使用官方 Windows 嵌入版 Python 3.11.9，测试依赖安装在隔离缓存目录。运行版本为 Flask 3.1.3、SQLAlchemy 2.1.9、bcrypt 5.0.0、PyMySQL 1.2.4 和 pytest 9.2.0。[Python 3.11.9 发布页](https://www.python.org/downloads/release/python-3119/)

| 命令或检查 | 实际结果 |
| --- | --- |
| `python -B -m pytest -q -p no:cacheprovider --basetemp ./scripts/.cache/server-S1/pytest-tmp server/tests` | **39 项通过**，最终运行 4.98 秒。 |
| `python -B -m server.smoke_http` | 本机临时端口上 14 次真实 HTTP 请求符合预期，覆盖健康检查、设备 A 注册与上传、同批重试、设备 B 登录与增量拉取、设备 A 登出和设备 B 注销。 |
| `python -B -m flask --app server.app init-db`、`python -B -m flask --app server.app prune` | 对独立 SQLite 文件执行成功。一次性改密、旧会话撤销和有过期数据的清理由 pytest 验证。 |
| MySQL 方言编译 SQLAlchemy DDL | 生成 5 张 InnoDB 表、5 个索引和 3 条级联删除约束。数据库运行验证只覆盖 SQLite。本机未发现 MySQL、Docker、Podman 或可用 WSL 发行版。 |
| `python -B scripts/.cache/server-S1/check_backup.py` | 本机假 mysqldump、gzip 子进程和 R2 客户端替身通过。解压结果与输入 SQL 一致，桶和对象前缀正确，导出失败时退出且不调用上传。 |
| Windows nginx 1.30.7 `nginx -t` | 程序可报告版本，沙箱对测试配置和官方原始配置均返回 `CreateFile ... Access is denied`。配置语法及反代、压缩、缓存的运行时验证待目标主机执行。[nginx 官方下载页](https://nginx.org/en/download.html) |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.server-S1-runner.mjs` | **0 错误、0 警告**。临时 Svelte 预处理配置使用 `configLoader: 'runner'`，运行后已删除。 |
| `npm.cmd test -- --configLoader runner` | **12 个文件、181 项通过**。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/server-S1/build` | 成功，转换 178 个模块。Vite 提示现有懒加载 PDF 块超过 400 kB，主入口 JS gzip 为 81.58 kB。 |

pytest 覆盖各类 429、Cookie 滑动续期、账号隔离、同账号并发写入和并发幂等、409、1 MiB 和 500 条边界、16 KiB 单记录限制、实际 50,000 条账号上限，以及跨清理的游标和事务回滚。AI 测试只连本机假上游，覆盖两个域名、未登录、方法、限流、64 KiB 边界、去敏感头、上游错误状态、连接阶段和响应阶段超时。使用缩短的期限触发超时，同时断言生产默认值为 60 秒。

PowerShell 使用 `npm.cmd`，Vite 沙箱使用 runner。Python 命令中的 `python` 指隔离目录下的 3.11.9。项目依赖清单、锁文件和 Git 索引均未操作。

## S3 部署前待确认

1. Work Buddy 确认 ECS 的 8797 端口、Python 3.11、MySQL 8 和对应客户端、现有 HTTPS 配置、nginx 新版 location 的实际加载位置。生成独立的应用、建表、备份账号凭据及限流密钥。上线前实测 MySQL 上的并发写、外键级联、限流和跨会话同步。
2. 用户或 Work Buddy 确认内部测试来源、测试账号和开放注册时间。在 S3 保持 `REGISTRATION_OPEN=0`，内部试注册先限制访问来源。确认 `nginx -t`、Linux systemd 与 gunicorn、HTTPS 下的 Secure Cookie、压缩和缓存行为，并复核旧站状态。
3. Work Buddy 提供私有 R2 桶凭据，追加 `next/` 专属 30 天规则，验证一次真实上传及独立数据库恢复。与用户核对带宽预算、费用提醒和失败告警。活库注销后的历史备份仍按 30 天规则过期，恢复演练需要核对旧数据回放后的注销处理。[Cloudflare R2 生命周期文档](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
4. 同步回执按方案持续保留，当前没有回执容量或有效期设置。建议观察回执表增长。两个同步 worker 同时处理长 AI 请求时会排队，需在 ECS 内部验收中测并发和内存，再决定是否调整 worker 配置。
