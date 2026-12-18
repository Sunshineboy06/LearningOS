# Learning OS 319.0.1 第一版正式版发布（2026-12-18）

按用户指示：发布 **319.0.1**，确立该版本为第一版正式版；把已打好的安装包注入自动更新签名，并更新 Cloudflare R2 与 GitHub。

## 构建来源

- 最终代码：本机仓库 `408075a`（`main`，与 GitHub `Sunshineboy06/LearningOS` 的 `main` 一致；`tag v319.0.1` 也指向该提交）。
- 安装包由同一份代码构建：`src-tauri\target\release\bundle\nsis\Learning OS_319.0.1_x64-setup.exe`
  - 大小：**119,506,671 字节**
  - SHA-256：`97d417eb96b32895d70b67ffdbfa81f3b068bfde05147570e7adf5963b029bf8`
- 版本号已同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`website/changelog/index.html`（均改为 `319.0.1`；工作树中未提交，由协调者统一提交）。

## 注入签名

- 使用已有正式更新私钥（仓库外 `C:\Users\21715\.learningos-keys\updater.key`，未读取/输出/提交私钥内容）对安装包签名：
  - `npx tauri signer sign -f <key> --app-version 319.0.1 "Learning OS_319.0.1_x64-setup.exe"`
  - 生成 `Learning OS_319.0.1_x64-setup.exe.sig`（448 字节）；签名 trusted comment 含 `file:Learning OS_319.0.1_x64-setup.exe`、`version:319.0.1`。
- `node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --notes "Learning OS 319.0.1 第一版正式版：英语阅读与大学课程两条主线、足迹与备考；包含桌面自动更新与官网下载。"` 生成到 `release/desktop/`：
  - `LearningOS-319.0.1-x64-setup.exe`（119,506,671 字节）
  - `LearningOS-319.0.1-x64-setup.exe.sig`（448 字节）
  - `latest.json`（960 字节；`version=319.0.1`、`pub_date=2026-12-17T23:13:03.054Z`、`size=119506671`、`sha256=97d417eb…29bf8`、正式签名与 R2 直链）

## Cloudflare R2 更新

- 上传到公开桶 `learningos-release`（凭据只在 ECS `/etc/learningos/cloud.env` 内使用，未落本地）：
  - `releases/LearningOS-319.0.1-x64-setup.exe`（`application/vnd.microsoft.portable-executable`，`Cache-Control: public, max-age=31536000, immutable`）
  - `releases/LearningOS-319.0.1-x64-setup.exe.sig`（448 字节）
  - 根 `latest.json`（`application/json; charset=utf-8`，`Cache-Control: no-store`）
- 删除旧版对象 `releases/LearningOS-319.0.0-x64-setup.exe` 与 `.sig`（公网已 404）；当前桶内只剩 319.0.1 的这三个对象。
- 公网核验：
  - `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/latest.json` 为 `319.0.1`；
  - 从 ECS 完整下载安装包，SHA-256 = `97d417eb96b32895d70b67ffdbfa81f3b068bfde05147570e7adf5963b029bf8`，与 `latest.json` 一致。
- ECS `/etc/learningos/releases.json` 更新为 `319.0.1` / `releases/LearningOS-319.0.1-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.0.1。

## GitHub 更新

- 创建首个 GitHub Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.0.1`
  - 标题：`Learning OS 319.0.1 第一版正式版`，非 draft、非 prerelease、设为 latest；
  - tag `v319.0.1` 指向 `408075a0d9a760178885f5bf52444e85c2126689`（`main`）；
  - 附件（上传后 digest 与本地一致）：
    - `LearningOS-319.0.1-x64-setup.exe`（119,506,671 字节，sha256 `97d417eb…29bf8`）
    - `LearningOS-319.0.1-x64-setup.exe.sig`（448 字节）
    - `latest.json`（960 字节）

## 官网与下载页核验

- 官网更新日志已显示唯一一行 `2026-12-18 · 319.0.1 · 第一版正式版：英语阅读与课程学习两条主线、足迹与备考，桌面版自动更新与官网下载。`（线上站点已由 DeepSeek 的 2026-12-18 07:09 部署包含，当前 release 目录 `/srv/learningos-site/releases/20261218-070906`）。
- 无头 Chrome 打开 `https://learningos2026.xyz/download/`：版本显示 `319.0.1`，主按钮直链为 `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases/LearningOS-319.0.1-x64-setup.exe`。
- `https://learningos2026.xyz/desktop/latest.json` 返回 319.0.1 清单（960 字节）。

## 检查结果

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 95 passed (95)`，`Tests 821 passed (821)`

## 未做 / 注意

- **没有更新本机 `E:\Learning OS` 已安装的 319.0.0**（用户本次只要求更新 Cloudflare 和 GitHub；如要本机升级，运行 319.0.1 签名安装包 `/S /D=E:\Learning OS` 即可，用户数据 `Documents\LearningOS-Data` 与账号目录不受影响）。
- 安装包仍未做 Windows Authenticode 代码签名，首次运行可能仍有 SmartScreen 提示；更新签名私钥未进入仓库、日志或本报告。
- R2 上已不再保留 319.0.0（按「319.0.1 是第一版正式版」处理；本地 `release/desktop/` 仍保留旧文件作记录）。
