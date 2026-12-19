# Learning OS V319.0.3 正式版发布（2026-12-19）

按用户指示：将当前工作区（含新用户体验与阅读体验修复、精读文本公式排版、关于页官网与备案信息、引导状态版本迁移、引导页标题栏修复）正式发布为 **V319.0.3**，完成 Tauri 更新签名、GitHub / CNB / Cloudflare R2 / ECS 官网与下载更新，并同步 README。

## 源码与提交

- 版本提交：`a305f22`（`v319.0.3：新用户体验与阅读体验修复`），标签 **`v319.0.3`** 指向同一提交。
- 版本号一致：`package.json` / `package-lock.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` / `src/components/settings/releaseNotes.ts` / `website/changelog/index.html` 均为 `319.0.3`；README 已更新到当前正式版 V319.0.3 并补充本轮功能说明。
- 此前两笔提交：`7dbfff5`（新用户体验修复与互验收尾）与 `5a66dc1`（精读公式排版、关于页备案、引导状态迁移/重放）；本轮引导页标题栏可拖动修复为 `43b9d96`。
- 推送：GitHub `main` 与 `v319.0.3` 已推送（`origin/main` = `a305f22`）；CNB 发布仓库 README 同步提交 `08c12b0` 已推送。
- 含敏感令牌的未跟踪中文运维说明 md 保持未跟踪，未提交。

## 正式安装包与更新签名

- 构建命令：`npx tauri build --config src-tauri/tauri.release.conf.json`（`beforeBuildCommand` 运行 `node scripts/prepare-tauri.mjs && npm run build`）。
  - 前端构建成功，生成 `Learning OS_319.0.3_x64-setup.exe`。
  - 自动签名步骤未生成 `.sig`（构建退出码 1，未设置签名私钥环境变量）。
- 随后按既有方式手动签名：`npx tauri signer sign -f "%USERPROFILE%\.learningos-keys\updater.key" --app-version 319.0.3 "src-tauri\target\release\bundle\nsis\Learning OS_319.0.3_x64-setup.exe"`，生成 `Learning OS_319.0.3_x64-setup.exe.sig`（448 字节）。
- 正式安装包：
  - 路径：`src-tauri/target/release/bundle/nsis/Learning OS_319.0.3_x64-setup.exe`
  - 大小：**120,523,249 字节**（114.93 MiB）
  - SHA-256：**`6e8a9ed6d41b194a0a27978550656003aa2dcaa4f1f33add597011b0865f7f6e`**
  - ProductName：`Learning OS`；ProductVersion / FileVersion：`319.0.3`
- `node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --primary-base-url https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.3 --notes-file ...` 生成 `release/desktop/`：
  - `LearningOS-319.0.3-x64-setup.exe`（120,523,249 B，SHA-256 `6e8a9ed6…7f6e`）
  - `LearningOS-319.0.3-x64-setup.exe.sig`（448 B，SHA-256 `a0e4c76754fc3269b887aaf8c054d267cd4db41dc9973ebee6e3028911e95a62`）
  - `latest.json`（1352 B，SHA-256 `181e533ec7876016fa08f7486415ab20577210d9e7dcb09ac5a1d8e0ff6dc5da`；`version=319.0.3`、`size=120523249`、`url`=CNB、`backup_url`=R2）
  - 快照已同步到 `docs/reports/website/prod-latest.json`。

## Cloudflare R2 与 ECS

- 在 ECS 上通过 `/etc/learningos/cloud.env` + boto3（未输出或复制凭据）上传公开桶 `learningos-release`：
  - `releases/LearningOS-319.0.3-x64-setup.exe`（`application/vnd.microsoft.portable-executable`，`Cache-Control: public, max-age=31536000, immutable`）
  - `releases/LearningOS-319.0.3-x64-setup.exe.sig`（448 B，`application/octet-stream`）
  - 根 `latest.json`（`application/json; charset=utf-8`，`Cache-Control: no-store`）
  - 保留 319.0.1 / 319.0.2 历史对象。
- 公网核验：
  - R2 `latest.json`、官网同源 `https://learningos2026.xyz/desktop/latest.json` 与本地快照字节一致（SHA-256 `181e533e…c5da`），返回版本 319.0.3、大小 120,523,249、CNB 主下载 + R2 备用地址；
  - R2 安装包 HEAD 返回 200、长度 120,523,249；ECS 上传阶段 `sha256sum` 为 `6e8a9ed6…7f6e`。
- ECS `/etc/learningos/releases.json` 更新为 `319.0.3` / `releases/LearningOS-319.0.3-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.0.3。临时文件 `/tmp/lo-release-319.0.3` 已清理，保留根属主与 `learningos` 组 0644。

## CNB 国内主线路

- 新建 CNB Release：tag `v319.0.3`，release id `2134206567968493568`，`is_latest=true`，附件：
  - `LearningOS-319.0.3-x64-setup.exe`（120,523,249 B）
  - `LearningOS-319.0.3-x64-setup.exe.sig`（448 B）
  - `latest.json`（1352 B）
- 公开下载入口：
  - `https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.3/LearningOS-319.0.3-x64-setup.exe`（HEAD 200，120,523,249 B）
  - `https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.3/latest.json`（跟随跳转后 1352 B，SHA-256 `181e533e…c5da`）
- CNB 发布仓库 `main` 已同步 README（相对源码链接改为 GitHub 绝对地址），提交 `08c12b0`（`README: 同步 V319.0.3`）。

## GitHub Release

- `main` 推送至 `a305f22`，标签 `v319.0.3` 已推送。
- 创建 GitHub Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.0.3`，release id `488918157`，非 draft、非 prerelease，`/releases/latest` 返回 `v319.0.3`。
- 附件（GitHub digest 与本地一致）：
  - `LearningOS-319.0.3-x64-setup.exe`（120,523,249 B，`sha256:6e8a9ed6…7f6e`）
  - `LearningOS-319.0.3-x64-setup.exe.sig`（448 B，`sha256:a0e4c767…5a62`）
  - `latest.json`（1352 B，`sha256:181e533e…c5da`）
- Release 正文列出 V319.0.3 的主要更新（引导直达与按需 AI 配置、引导页标题栏修复、导入/阅读修复、公式排版、备考空态、关于页备案）。

## 官网更新与部署

- `website/changelog/index.html`：新增 2026-12-19 / 319.0.3 更新摘要行。
- `website/download/index.html`：更新「安装之后」文案为选完方向直接进入对应页面、AI 按需打开。
- `website/privacy/index.html`：本地功能包路径更正为「设置 › 数据 › 本地功能包」。
- `npm run website:build` 成功：`index.html` 24.96 kB、`changelog/index.html` 7.13 kB、`privacy/index.html` 11.28 kB、`download/index.html` 9.73 kB、`site-CmalNrfr.css` 51.38 kB、`site-CZ9IApqb.js` 12.04 kB。
- 部署到 ECS 新目录 `/srv/learningos-site/releases/20261219-163706`，`/srv/learningos-site/current` 软链已切换（旧 release 保留，可切回 `20261218-234716` 回滚）；`nginx -t` 通过并 `systemctl reload nginx`。
- 线上核验：首页 200；下载页含新文案；隐私页含「设置 › 数据 › 本地功能包」；更新日志页含 319.0.3；`/desktop/latest.json` 返回 319.0.3。

## 检查结果

- `npm run check`：**0 errors / 0 warnings**
- `npm test`：**125 个测试文件 / 944 项全部通过**
- `npm run website:build`：成功
- 正式 `npx tauri build --config src-tauri/tauri.release.conf.json` 生成安装包（自动签名步骤未完成，已手动签名成功）
- 正式构建产物未包含 `.env.beta.local` 的 `VITE_LO_BETA_DEEPSEEK_API_KEY` 值（扫描 `dist/**` 命中 0 次）。

## 未做 / 注意

- 未升级本机 `E:\Learning OS` 已安装正式版（仍由 319.0.2 通过自动更新接收 319.0.3，或手动运行签名安装包升级）；未触碰正式版数据/账号。
- Beta 安装目录与运行实例未改动（保持 319.0.2 Beta 独立配置）。
- 安装包未做 Windows Authenticode 代码签名，首次运行可能出现 SmartScreen 提示；更新签名私钥仅通过外部路径用于签名，未读取、输出或提交其内容。
- R2 / CNB / GitHub 保留历史版本（319.0.1、319.0.2），未删除旧对象。
