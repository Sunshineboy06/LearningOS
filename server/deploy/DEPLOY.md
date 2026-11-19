# Learning OS Next S1 部署手册

适用于 Work Buddy 在现有杭州 ECS 上进行内部验收。新版 API 监听 `127.0.0.1:8797`，新版静态页面位于 `https://learningos2026.xyz/app/`。沿用该域名已有的 HTTPS 证书和 DNS。下文的服务名、数据库、目录和 nginx 入口均为新版专用。

## 1. 准备发布目录和运行身份

1. 确认域名所在的 nginx HTTPS 虚拟主机可保存配置和回滚，确认 8797 端口空闲。记录旧版首页和旧版 API 的原始响应。
2. 准备两个独立的 Linux 系统账号 `learningos-next`、`learningos-next-backup`，以同名组运行，禁用交互登录。源码、虚拟环境和静态发布目录由管理员维护，服务账号只需读权限。
3. 将此次版本的 `server/` 和 `shared/` 一起放到 `/opt/learningos-next/releases/<版本>/`，令 `/opt/learningos-next/current` 指到该发布目录。建议清理复制过程产生的测试缓存。
4. 用项目的前端构建命令生成 `dist/`，将其中内容放到 `/srv/learningos-next/releases/<版本>/app/`，令 `/srv/learningos-next/current` 指到对应版本。保留上一版目录以供回滚。检查 `app/index.html` 的资源引用是相对路径。
5. 创建虚拟环境并安装独立的服务端依赖。

   ```sh
   python3.11 -m venv /opt/learningos-next/venv
   cd /opt/learningos-next/current
   /opt/learningos-next/venv/bin/pip install -r server/requirements.txt -r server/deploy/requirements-backup.txt
   ```

## 2. 创建 MySQL 8 库、账号和表

使用有建库和授权权限的 MySQL 管理会话。三个密码分别生成，以下占位符必须替换。应用和备份从 ECS 本机通过 TCP 连接。

```sql
CREATE DATABASE learningos_next CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE USER 'learningos_next_app'@'127.0.0.1' IDENTIFIED BY 'REPLACE_APP_PASSWORD';
CREATE USER 'learningos_next_init'@'127.0.0.1' IDENTIFIED BY 'REPLACE_INIT_PASSWORD';
CREATE USER 'learningos_next_backup'@'127.0.0.1' IDENTIFIED BY 'REPLACE_BACKUP_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE ON learningos_next.* TO 'learningos_next_app'@'127.0.0.1';
GRANT SELECT, CREATE, INDEX, REFERENCES ON learningos_next.* TO 'learningos_next_init'@'127.0.0.1';
GRANT SELECT, SHOW VIEW, TRIGGER ON learningos_next.* TO 'learningos_next_backup'@'127.0.0.1';
```

以 `server/.env.example` 为模板，写入 `/etc/learningos-next/server.env`，权限 `root:root 0600`，使用运行账号连接串，URL 密码中的特殊字符须百分号编码。生成独立的 `SECRET_RATE_LIMIT`，保持 `COOKIE_SECURE=1`、`REGISTRATION_OPEN=0`。只有按第 4 节配置 nginx 后才启用 `TRUST_PROXY=1`。

在管理员私密会话中加载同一配置，临时以建表账号连接串覆盖当前进程的 `DATABASE_URL`，从发布根目录运行以下命令。清理该进程的临时连接串，退出会话并按运维策略禁用或移除建表账号。日常应用进程仅有数据读写权限。

```sh
/opt/learningos-next/venv/bin/python -m flask --app server.app init-db
```

## 3. 启动 API

安装 `learningos-next.service` 到 `/etc/systemd/system/`，再执行以下命令。需要从同一主机访问 MySQL，服务使用两个 worker 和 384 MiB 内存上限。

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now learningos-next.service
curl -fsS http://127.0.0.1:8797/app/api/health
```

健康响应应包含 `ok: true`、版本和毫秒时间。健康接口会经过 MySQL 限流表，未建表或数据库连接失败时会返回 500。

## 4. 给现有 HTTPS 虚拟主机添加新版入口

在 nginx 的 `http {}` 作用域通过新的独立配置文件添加两个限流区。旧站配置里的既有区和 location 保持原配置。

```nginx
limit_req_zone $binary_remote_addr zone=lo_next_api:10m rate=2r/s;
limit_req_zone $binary_remote_addr zone=lo_next_auth:10m rate=1r/s;
```

在该域名现有 HTTPS `server {}` 中包含 `learningos-next.nginx.conf`。此片段仅定义新版 location。沿用该虚拟主机现有的 `mime.types` 配置，并确认原来没有同路径 location。若 ECS 前面还有受信任的入口代理，先核实 nginx 的 Real IP 配置，确保 `$remote_addr` 是预期的访问者地址。新版 location 用该值覆盖上游的 `X-Forwarded-For`。

```sh
sudo nginx -t
sudo systemctl reload nginx
curl -fsS https://learningos2026.xyz/app/api/health
curl -fsSI https://learningos2026.xyz/app/
curl -fsSI -H 'Accept-Encoding: gzip' https://learningos2026.xyz/app/precache.json
```

查看四个入口文件的 `Cache-Control: no-store`，以及真实 `assets/` 文件一年缓存和 `dict/` JSON 七天缓存。再检查使用 GET、带 `Accept-Encoding: gzip` 的 JSON、JS、CSS、SVG、manifest 响应。nginx 默认压缩最小长度会影响很小的文件。确认 `.mjs` 的类型为 JavaScript、旧首页和旧 API 状态与第 1 步一致。

保持关闭注册并确认 POST 注册得到中文 403。内部人员准备测试时，先在新版认证 location 通过 `allow` / `deny` 限定内部测试来源，再经授权临时将 `REGISTRATION_OPEN=1`、重启服务、建立指定账号。改回 0 并再次重启后，可移除内部来源限制。正式开放注册留到上线审批后。账号改密或清理命令使用加载了新版环境变量的管理员会话。

```sh
/opt/learningos-next/venv/bin/python -m flask --app server.app reset-password <用户名>
/opt/learningos-next/venv/bin/python -m flask --app server.app prune
```

临时密码只通过私密渠道交给该用户。建议把 `prune` 安排在每日低峰的运维计划中。

## 5. 配置 R2 备份

1. 确认 `learningos-private` 桶保持私有。创建仅限该桶的 R2 凭据。使用 `backup.env.example` 创建 `/etc/learningos-next/backup.env`，权限 `root:root 0600`。使用 `backup.mysql.cnf.example` 创建 `/etc/learningos-next/backup.mysql.cnf`，权限 `root:learningos-next-backup 0640`，父目录允许备份组穿越。备份 MySQL 账号独立于应用账号。
2. 为桶追加生命周期规则，限定对象前缀 `next/`，对象创建满 30 天后过期。保留桶中其他规则。R2 通常在过期后约 24 小时内删除对象。[Cloudflare R2 生命周期文档](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
3. 确认 `mysqldump` 是兼容 MySQL 8 的客户端，且系统已提供 `gzip`。安装 `learningos-next-backup.service` 和同名 `.timer`，测试一次后启用每日调度。

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl start learningos-next-backup.service
   sudo journalctl -u learningos-next-backup.service -n 20
   sudo systemctl enable --now learningos-next-backup.timer
   systemctl list-timers learningos-next-backup.timer
   ```

4. 通过 R2 控制台确认新对象位于 `learningos-private/next/` 且为非空 gzip。下载到受控目录做 `gzip -t`。需要验证恢复时，使用独立的临时验证数据库，核对五张表和行数。检查磁盘余量、备份结果监控和未上传告警。经用户确认后设置 ECS 带宽峰值及费用告警。

## 6. 回滚新版

回滚静态文件和 API 时，将两个新版发布软链接切回已核验的兼容版本，重启 `learningos-next.service`，复核新版健康接口和旧站。若需撤下整个新版入口，从 HTTPS 虚拟主机移除新增 include，运行 `nginx -t` 后重新加载 nginx，再停用新版 API。检查是否仍需在回滚期间保留每日备份。保留 `learningos_next` 库和已有 R2 备份，数据库恢复或清理需另行决定。
