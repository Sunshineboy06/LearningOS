# 官网上线与 Cloudflare R2 发布（2026-12-18，DeepSeek）

> **后续更新（2026-12-18）**：本报告记录的 0.1.0 未签名上传已被 `docs/reports/release-319-DeepSeek.md` 取代。按用户新指示已生成正式更新签名密钥，第一版正式版定为 `319.0.0`，旧的 0.1.0 文件已从 R2 删除，当前上线版本为 `319.0.0`；本机正式版已更新并建立独立的 Beta 开发构建。

依据：`阿里云ECS、Cloudflare与CNB使用及密钥生成说明.md`、`docs/reports/website-DeepSeek.md`、`docs/reports/updater-DeepSeek.md`。

## 做了什么

### 1. 构建 Windows 安装包（0.1.0）

- 命令：`npx tauri build`（构建前把 `%USERPROFILE%\.cargo\bin` 加入 PATH）。
- `beforeBuildCommand` 已自动执行 `node scripts/prepare-tauri.mjs && npm run build`，用当前应用代码重新构建前端并打包 sidecar（node + launcher LearningOS.exe）与 `server/` 资源。
- 产物：`src-tauri/target/release/bundle/nsis/Learning OS_0.1.0_x64-setup.exe`
  - 大小：**119,453,006 字节**（113.92 MiB）
  - SHA-256：`602ebf3d0090ba2288576a23410d1bc26a5f128467cab5fb2e731fbac1592310`
- 未设置签名私钥，使用普通 `tauri.conf.json` 构建（未启用 `createUpdaterArtifacts`），因此**没有生成 `.sig`**，也没有生成、读取或提交任何正式签名私钥。

### 2. 上传到 Cloudflare R2 公开桶

- 读取服务器 `/etc/learningos/cloud.env` 中的 R2 配置（只在 ECS 进程环境里使用，没有把密钥复制到本地或写进任何输出）。
- 桶：`learningos-release`，公共地址：`https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev`
- 上传对象：
  - `releases/LearningOS-0.1.0-x64-setup.exe`
    - Content-Type：`application/vnd.microsoft.portable-executable`
    - Cache-Control：`public, max-age=31536000, immutable`
    - 大小：119,453,006 字节
  - `latest.json`
    - Content-Type：`application/json; charset=utf-8`
    - Cache-Control：`no-store`
    - 内容快照另存 `docs/reports/website/prod-latest.json`
    - 字段：`version=0.1.0`、`notes`、`pub_date=2026-12-17T21:40:24.290Z`、`size=119453006`、`sha256=602ebf…2310`、`platforms.windows-x86_64.signature=""`、`platforms.windows-x86_64.url=https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases/LearningOS-0.1.0-x64-setup.exe`
- R2 实测注意点：
  - 带 `Origin: https://learningos2026.xyz` 请求 `latest.json` 时，公开 `r2.dev` 响应**没有** `Access-Control-Allow-Origin` 头（现有 Object 级 R2 token 调 `GetBucketCors` 返回 AccessDenied，无法用脚本改 CORS）。
  - 因此官网不直接跨域 `fetch` R2，而是改为**同源** `/desktop/latest.json`，由 ECS Nginx 反向代理到 R2；安装包本体仍由浏览器直连 R2 下载，不经过 ECS 流量。把 R2 当文件仓库、ECS 只做入口，与说明文件的架构一致。
- 安装包公网下载实测：
  - `curl -r 0-3` 返回 `4D 5A 90 00`（MZ 头），支持 Range。
  - 从公网完整下载 119,453,006 字节，本地计算 SHA-256 与 `latest.json` 一致：`602ebf3d0090ba2288576a23410d1bc26a5f128467cab5fb2e731fbac1592310`。

### 3. 旧 `/api/releases` 清单

- 新增 `/etc/learningos/releases.json`（`root:learningos` 0644），内容指向 `releases/LearningOS-0.1.0-x64-setup.exe`，旧 Flask 的 `/api/releases` 现在会返回该发布项。旧站程序文件 `/opt/learningos/releases/cloud-20261006` 未改动。

### 4. 更新官网并部署到 ECS

- 本地 `website/src/config.js`：`downloadBaseUrl` 从占位地址改为 `https://learningos2026.xyz/desktop`（生产同源；本地预览不再是目标）。
- 重新执行 `npm run website:build`，构建产物：
  - `dist/assets/site-DOf1HXni.js` 11.75 kB（gzip 4.90 kB）
  - `dist/assets/site-BHtBWyQB.css` 46.00 kB（gzip 10.31 kB）
  - 首页 `index.html` 18.63 kB（gzip 5.30 kB）
- ECS 部署步骤：
  1. 备份旧 Nginx 配置到 `/root/site-backup-20261218-054223/learningos2026.xyz.conf`；旧站目录 `/opt/learningos/releases/cloud-20261006` 原样保留。
  2. 新静态站放到 `/srv/learningos-site/releases/20261218-054223/`，建立软链 `/srv/learningos-site/current`。
  3. 更新 `/etc/nginx/conf.d/learningos2026.xyz.conf`：
     - `root /srv/learningos-site/current; index index.html;` 静态提供新官网四页（`/`、`/download/`、`/privacy/`、`/changelog/`）及 `/assets/`、`/images/`、`/screenshots/`、`/favicon.svg`；
     - `location /api/auth/`（保留原有限流）和 `location /api/` 继续反代 `127.0.0.1:8796`；
     - `location = /desktop/latest.json` 反代 R2 的 `latest.json`（`proxy_ssl_server_name on`、`Cache-Control: no-store`）；
     - `location = /features` 301 到 `/#features`；`/static/` 继续反代旧 Flask；
     - `location /` 使用 `try_files $uri $uri/ =404`；开启 gzip（css/js/json/svg）；加 `X-Content-Type-Options: nosniff`；
     - 原 Certbot SSL 证书配置与 80 端口跳转块保持不变。
  4. `nginx -t` 通过并 `systemctl reload nginx`；`learningos`、`nginx`、`mysqld`、`learningos-backup.timer` 均 `active`。

## 公网核验结果

最终生产环境用无头 Chrome 与 curl 实测（记录在 `docs/reports/website/prod-check.json`）：

- **首页 `https://learningos2026.xyz/`**：HTTP 200，标题 `Learning OS — 把散落的学习，安静地收在一起`，H1「把散落的学习，安静地收在一起」，页脚含：
  - `赣ICP备2026025570号-1` → `https://beian.miit.gov.cn/`
  - 带公安图标的 `皖公网安备34019102001581号` → `https://beian.mps.gov.cn/#/query/webSearch?code=34019102001581`
  - 9 个请求全部同源 200，**0 个外部请求**，无 4xx/5xx；HTML 已在 Nginx 层 gzip。
- **下载页 `https://learningos2026.xyz/download/`**：
  - 同源请求 `/desktop/latest.json` 返回 200；
  - 页面状态「已读取最新版本信息。」，版本 `0.1.0`，日期 `2026年12月18日`，大小 `113.9 MB`，完整 SHA-256；
  - 按钮启用为「下载 Windows 安装包」，`href` 为 R2 安装包直链：
    `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases/LearningOS-0.1.0-x64-setup.exe`
  - 0 个外部请求（清单读取走同源代理）；375 宽度下同样正常、无横向溢出。
- **`/privacy/`、`/changelog/`**：200，资源全部同源 200，0 外部请求。
- **375 手机端首页与下载页**：无横向溢出（`innerWidth = scrollWidth = body.scrollWidth = 375`）。
- **旧 API 保留**：
  - `GET https://learningos2026.xyz/api/health` → `{"success":true,"data":{"status":"ok","accounts_enabled":false}...}`
  - `GET https://learningos2026.xyz/api/releases` → 返回 `windows 0.1.0 LearningOS-0.1.0-x64-setup.exe` 与 R2 直链。
- **其他**：`https://www.learningos2026.xyz/` 返回 200；`/download` 无尾斜杠 301 到 `/download/`；`/features` 301 到 `/#features`；JS/CSS/天空 WebP/公安图标均 200。
- 生产截图：`docs/reports/website/prod-home-1440.png`、`prod-download-1440.png`、`prod-home-375.png`、`prod-download-375.png`。

## 没做什么和原因

- **没有生成或使用 Tauri 更新签名密钥**：按此前明确的「不生成、读取正式签名私钥」约束；因此安装包未签名、`latest.json` 的 `signature` 为空，`src-tauri/tauri.conf.json` 的 `pubkey` 与 `endpoints` 仍是占位。桌面端自动更新目前仍处于关闭状态（`updater_configured` 返回 false，不会请求更新地址）。如需开启自动更新，需要生成正式签名密钥、把公钥与真实 `latest.json` 地址填入配置，再用 `--config src-tauri/tauri.release.conf.json` 构建并上传带 `.sig` 的文件。
- **没有设置 Windows 代码签名证书**：安装时可能出现 SmartScreen 提示。
- **没有改 R2 桶 CORS/生命周期配置**：现有 Object 级 token 无 `GetBucketCors`/`PutBucketCors` 权限；官网通过同源代理绕开 CORS，无需改桶配置。
- **没有创建 GitHub Release**：下载页的 GitHub Releases 备用入口仍指向仓库 releases 页面，需要用户另行发布。
- **没有改私有桶、数据库、备份任务、ECS 账号或旧站源码**；没有动 `learningos-private` 里的对象。
- **没有运行任何 git 命令，没有提交代码**。

## 回滚方法

1. 恢复旧 Nginx 配置并重载：
   ```bash
   cp /root/site-backup-20261218-054223/learningos2026.xyz.conf /etc/nginx/conf.d/learningos2026.xyz.conf
   nginx -t && systemctl reload nginx
   ```
   旧官网与旧 API 会立即恢复（旧 Flask 服务 8796 全程未停）。
2. 新站文件保留在 `/srv/learningos-site/releases/20261218-054223/`；`/etc/learningos/releases.json` 可按需保留或删除。
3. R2 上的安装包与 `latest.json` 可保留；如需撤回公网下载，删除 `learningos-release` 桶中的 `releases/LearningOS-0.1.0-x64-setup.exe` 与 `latest.json` 即可。

## 已知问题 / 待用户决定

- 安装包 113.9 MB，且国内晚高峰到 `r2.dev` 速度可能不稳定（说明文件第 2.2 节已提示）；后续可考虑绑定自定义 R2 下载域名或做国内加速。
- 自动更新未启用（原因见上），需要用户决定是否生成正式签名密钥后再发布下一个版本。
- 本地 `npm run website:dev` / 预览使用生产配置 `https://learningos2026.xyz/desktop` 时，因生产 `/desktop/latest.json` 未加跨域响应头，本地预览的下载页会显示读取失败；部署到 `learningos2026.xyz` 后同源正常。本地调试下载页可临时改回占位地址或使用同源代理。
- 旧站备份 `/root/site-backup-20261218-054223` 与新站目录 `/srv/learningos-site` 保留在服务器；ECS 临时上传文件（安装包副本、清单、上传脚本、Nginx 草稿）已清理。
