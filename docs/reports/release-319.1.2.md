# Learning OS V319.1.2 正式版发布（2026-12-25 / 26）

按用户指示：打包 Beta 319.1.2 并更新本机 Beta，构建并签名 V319.1.2 正式版，随后执行正式版上线流程（CNB、Cloudflare R2、官网 ECS、GitHub Release）。

## 源码与提交

- 功能与版本提交：`94d25d6`（发布 V319.1.2：交互图解、全页拖放导入、阅读分栏与 AI4S 助手适配），包含 319.1.1 之后的全部未发布提交与工作改动：
  - `df4f4aa` 修复 Ice 能力检索参数容错与边读边问右拉收起；
  - `642caf5` 重构 Ice 图示底层、升级文档美化导出并优化工作流；
  - `82eb3c7` 改进阅读选区提问引用流程并保留原文标记；
  - `a61cc55` 按考试方向推送每日英文文章并修复标题乱码与隐藏后补位；
  - `e6107c7` 适配合肥工业大学 AI4S 使用助手本地桥接；
  - 本轮工作改动：离线交互图解（`lo-visual` 沙盒、`VisualWidgetBlock`、审核与导出）、全页拖放导入（`FileDropSaver`）、阅读双栏 / 三栏布局、学习浏览器缩放与边读边问收起、官网 AI4S 下载页与校友指南（ZCode 产出的 `website/ai4s/`、`website/hfut/`、AI4S v1.2.4 清单）。
- `main` 与标签 `v319.1.2` 已推送到 `https://github.com/Sunshineboy06/LearningOS`。
- 版本号一致：`package.json` / `package-lock.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` / `src/components/settings/releaseNotes.ts` / `website/changelog/index.html` 均为 `319.1.2`。
- 移除误建的空文件 `h.includes('ai4s-helper-release'))`；未纳入任何密钥或 `.env*.local` 文件。

## README、更新说明与官网

- `README.md`：当前正式版更新为 V319.1.2；补充离线交互图解、全页拖放导入、阅读分栏与学习浏览器、每日英文推送考试方向、合肥工业大学 AI4S 使用助手同步。
- `legacy/README.md`、`public/tts/README.md`：版本号同步为 319.1.2。
- 应用内 `releaseNotes.ts`：新增 319.1.2 更新说明（4 个分区），同步更新 `AboutCard.test.ts`、`UpdateNotes.test.ts`。
- 官网 `website/changelog/index.html`：新增 319.1.2 更新日志（置顶展开，版本总数 9），319.1.1 折叠保留。
- 官网 `website/index.html`：补充「离线交互图解」「全页拖放导入」关键词与首屏 marquee，AI 屏文案补充交互图解。
- 官网 `website/download/index.html`：「安装之后」补充离线交互图解与全页拖放导入。
- 官网新增 `website/ai4s/`（AI4S 使用助手下载页）、`website/hfut/`（校友接入指南）、`website/public/ai4s/latest.json`、`website/public/ai4s/android-latest.json` 与助手图标，`website/vite.config.ts` 与 `sitemap.xml` 同步入口。
- `npm run website:build` 成功（380ms）：`index.html` 34.23 kB、`changelog/index.html` 37.22 kB、`download/index.html` 12.08 kB、`ai4s/index.html` 50.19 kB、`hfut/index.html` 20.54 kB。

## Beta 319.1.2

- 安装包：`release/desktop/beta/LearningOS-Beta-319.1.2-x64-setup.exe`（190,345,216 字节，SHA-256 `925bd6b5…7056`），`.sig`（452 字节）。详见 `docs/reports/beta-319.1.2.md`。
- 本机 Beta 已静默覆盖安装并核验：注册表与文件版本均为 `319.1.2`；正式版 `E:\Learning OS`（319.1.1）与 Dev 进程未触碰。

## 正式安装包与更新签名（V319.1.2）

- 构建命令：`npx tauri build --config src-tauri/tauri.release.conf.json`，Vite 构建 18.08s、Rust release 编译 1m 43s、NSIS 打包 125.43 MiB；安装包正常生成，因未设置私钥环境变量未自动签名，随后手动签名。
- 正式签名：`npx tauri signer sign -f <仓库外 updater.key> --app-version 319.1.2 "Learning OS_319.1.2_x64-setup.exe"` 成功，`.sig` 448 字节，SHA-256 `e87b06b44e61598fa926f1c56e218a97321a41bb8b2b4b2d80e5fa66ee55a83f`；私钥只传路径，未读取、输出或提交内容。
- 安装包：`release/desktop/LearningOS-319.1.2-x64-setup.exe`
  - 大小：**131,523,661 字节**（125.43 MiB）
  - SHA-256：**`579e0ca40ce04aea61c46e4475468f32e62cafdce41cb4cd667ea7bcf04162d4`**
  - FileVersion / ProductVersion `319.1.2`，ProductName `Learning OS`
- `release/desktop/latest.json`：1456 字节，SHA-256 `f01626ec66d33ce9f28758a25d8cc609bf34348f219e9429bffa7d4bebd1a783`；`version=319.1.2`、`size=131523661`、`sha256=579e0ca4…62d4`、`url`=CNB、`backup_url`=R2。
- 生成命令：`node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --primary-base-url https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.1.2 --notes-file docs/reports/release-319.1.2/notes.txt`（密钥扫描通过）。
- 快照同步到 `docs/reports/website/prod-latest.json`。

## CNB 国内主线路

- 创建 CNB Release：tag `v319.1.2`，release id `2136481076234784768`，`is_latest=true`。
- 上传附件并 `verify_url` 确认：安装包（131,523,661 字节，SHA-256 `579e0ca4…62d4`）、`.sig`（448 字节，`e87b06b4…a83f`）、`latest.json`（1456 字节，`f01626ec…a783`）；GET Release 三项大小与 `hash_value` 均与本地一致。
- 公开核验：CNB `latest.json` 可下载并返回 319.1.2；安装包公开 HEAD 200、`Content-Length: 131523661`；从 CNB 完整下载 131,523,661 字节，本地 SHA-256 `579e0ca4…62d4` 与清单一致。

## Cloudflare R2 与 ECS

- 通过 ECS `/opt/learningos/venv/bin/python` 与 `/etc/learningos/cloud.env`（脚本固定桶名 `learningos-release`，未触碰私有桶）上传：
  - `releases/LearningOS-319.1.2-x64-setup.exe`（131,523,661 字节，SHA-256 `579e0ca4…62d4`）
  - `releases/LearningOS-319.1.2-x64-setup.exe.sig`（448 字节）
  - 根 `latest.json`（1456 字节，`no-store`）
- ECS `/etc/learningos/releases.json` 已更新为 `319.1.2` / `releases/LearningOS-319.1.2-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.1.2。
- 公网核验：官网同源、R2、CNB 三处 `latest.json` 均返回 `version=319.1.2`、`size=131523661`、SHA-256 `579e0ca4…62d4`；R2 安装包 HEAD 200、`Content-Length: 131523661`。
- ECS 官网部署：新发布目录 `/srv/learningos-site/releases/20261225-233400`，`/srv/learningos-site/current` 已切换；`nginx -t` 通过并 `systemctl reload nginx`；上一版 `20261225-224702` 保留可回滚。
- 公网核验：首页包含「离线交互图解」；更新日志包含 `319.1.2` 与「共 9 个版本」；下载页包含「全页拖放导入」；`/ai4s/` 与 `/hfut/` 均 200 并显示 v1.2.4；`/ai4s/latest.json` 返回 1.2.4；`/desktop/latest.json` 返回 319.1.2；sitemap、图标与 android 清单均 200。
- ECS 临时目录 `/tmp/lo-release-319.1.2` 与 `/tmp/lo-site-319.1.2.tgz` 已清理。

## GitHub Release

- 工作流 `.github/workflows/release-github.yml` 的默认版本已更新为 `319.1.2`；推送 `main` 与 tag `v319.1.2` 后由 GitHub Actions 从 R2 公开地址拉取产物并创建 Release。
- Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.1.2`，release id `497458366`，非 draft、非 prerelease，`/releases/latest` 返回 `v319.1.2`。
- 附件已上传并核对 digest：
  - `LearningOS-319.1.2-x64-setup.exe`（131,523,661 字节，`sha256:579e0ca4…62d4`）
  - `LearningOS-319.1.2-x64-setup.exe.sig`（448 字节，`sha256:e87b06b4…a83f`）
  - `latest.json`（1456 字节，`sha256:f01626ec…a783`）

## 检查结果

- `npm run check`：**1783 files，0 errors / 0 warnings**。
- 定向测试：14 个文件 113 项全部通过；更新说明 2 个文件 4 项通过；`readerViewHtml.test.ts` 8 项通过。
- 全量 `npm test`（`npx vitest run --reporter=dot --maxWorkers=2 --minWorkers=1`）：**296 个测试文件 2609 项全部通过**。
  - 首轮全量并行运行时 4 个文件 7 项失败：`stats.test.ts` 50ms 性能断言 51.3ms、`rework-r2.test.ts` 与 `ice/runtime.test.ts` 各 1 项 5s 超时（隔离复跑均通过）；`readerViewHtml.test.ts` 3 项为旧断言（仍等待选区自动固定引用，实际 319.1.2 已改为点击工具栏「提问」后固定引用），已更新测试为点击「提问」并复跑通过，未削弱引用与页码断言。
- `npm run build`：成功（18.70s，仅既有大 chunk 提示）。
- `npm run beta:build`：成功，生成 Beta 319.1.2 安装包。
- `npm run website:build`：成功。

## 未做 / 已知问题

- **CNB 发布仓库 README**：未同步（沿用此前令牌权限限制）；CNB 发布仓库只承载 Release 附件。
- 安装包未做 Windows Authenticode 代码签名，首次运行可能出现 SmartScreen 提示；更新私钥始终只保存在仓库外。
- 未更新本机已安装的正式版 `E:\Learning OS` 与正式版数据（仍为 319.1.1）；本次完成线上发布，桌面端可通过自动更新或手动运行签名安装包升级。
- 未重测真实模型、真实语音、真实 Office/WPS `.ppt`、真实 AI4S 助手登录态与桌面端人工交互；自动化与构建检查见上。
- 官网部署期间与 ZCode 的 AI4S v1.2.4 发布有短暂并行，本次部署包含其 `/ai4s/`、`/hfut/` 与清单更新（`20261225-233400` 基于本地全站构建）。
