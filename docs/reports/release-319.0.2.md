# Learning OS 319.0.2 正式版发布（2026-12-18）

按用户指示：将最新 Beta（319.0.2）及本轮所有验收修复正式发布为 **V319.0.2**，完成桌面更新签名，推送 GitHub，并更新 Cloudflare R2 与官网。

## 源码与提交

- 正式构建源码：`main` 分支提交 **`d1798ec`**（`d1798eca13da1af47d1a68161cebf091cfdd980f`），标签 **`v319.0.2`** 指向同一提交。
- 版本号保持一致：`package.json` / `package-lock.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` / `src/components/settings/releaseNotes.ts` / `website/changelog/index.html` 均为 `319.0.2`。
- 正式构建不包含 `.env.beta.local` 中的 Beta 默认 DeepSeek 密钥（扫描 `dist/**` 未发现密钥字面量）。

## 正式安装包与更新签名

- 构建命令（正式配置，带 `createUpdaterArtifacts`）：`npx tauri build --config src-tauri/tauri.release.conf.json`。
  - 前端：`vite build` 成功（502 modules，`index-DLURns3s.js` 431.74 kB / gzip 146.48 kB）。
  - Rust release 编译与 NSIS 打包成功：`src-tauri/target/release/bundle/nsis/Learning OS_319.0.2_x64-setup.exe`。
  - Tauri CLI 自动签名步骤因环境变量空口令处理报 `incorrect updater private key password`，未生成自动签名；随后使用与 319.0.1 相同的方式调用 `npx tauri signer sign -f "%USERPROFILE%\.learningos-keys\updater.key" --app-version 319.0.2 "src-tauri\target\release\bundle\nsis\Learning OS_319.0.2_x64-setup.exe"`，签名成功生成 `Learning OS_319.0.2_x64-setup.exe.sig`（448 字节，trusted comment 含 `file:Learning OS_319.0.2_x64-setup.exe`、`version:319.0.2`）。
- 正式安装包：
  - 大小：**119,603,689 字节**（114.06 MiB）
  - SHA-256：**`512d835bfa3a4220ba82420eee10c40a60d61b04d97b0c4c116344dc8caf46e6`**
  - 文件/产品版本：`319.0.2`，产品名 `Learning OS`（正式版，非 Beta）
- `node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --notes "..."` 生成到 `release/desktop/`：
  - `LearningOS-319.0.2-x64-setup.exe`（119,603,689 字节）
  - `LearningOS-319.0.2-x64-setup.exe.sig`（448 字节，SHA-256 `298ca708fabd06a653077cf2026b11912218ff37c5eb6cdf58fca18fccf0a754`）
  - `latest.json`（1249 字节；`version=319.0.2`、`pub_date=2026-12-18T14:58:18.851Z`、`size=119603689`、`sha256=512d835b…af46e6`，签名摘要与安装包一致）。

## Cloudflare R2 更新

- 在 ECS 上使用 `/etc/learningos/cloud.env`（凭据未复制到本地、未输出）通过 boto3 写入公开桶 `learningos-release`：
  - `releases/LearningOS-319.0.2-x64-setup.exe`（`application/vnd.microsoft.portable-executable`，`Cache-Control: public, max-age=31536000, immutable`）
  - `releases/LearningOS-319.0.2-x64-setup.exe.sig`（448 字节）
  - 根 `latest.json`（`application/json; charset=utf-8`，`Cache-Control: no-store`）
- 保留上一版 319.0.1 的安装包与签名对象（桶内现有 319.0.1、319.0.2 两个版本）；未删除历史版本。
- 公网核验：
  - `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/latest.json` 返回 `319.0.2`、`size=119603689`、SHA-256 `512d835b…af46e6`；
  - 从 ECS 完整下载公网安装包，SHA-256 与上一致，起始字节 `4d 5a 90 00`（MZ）；
  - 官网同源 `https://learningos2026.xyz/desktop/latest.json` 返回同一份 1249 字节清单。
- ECS `/etc/learningos/releases.json` 更新为 `319.0.2` / `releases/LearningOS-319.0.2-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.0.2。

## GitHub 更新

- `main` 推到 `d1798ec`，标签 `v319.0.2` 已推送。
- 创建 GitHub Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.0.2`（release id `488059502`，非 draft、非 prerelease，设为 latest；`/releases/latest` 确认返回 `v319.0.2`）。
- 附件（上传后 digest 与本地一致）：
  - `LearningOS-319.0.2-x64-setup.exe`（119,603,689 字节，sha256 `512d835b…af46e6`）
  - `LearningOS-319.0.2-x64-setup.exe.sig`（448 字节，sha256 `298ca708…f0a754`）
  - `latest.json`（1249 字节，sha256 `13c55c02…a70cdd3`）
- Release 正文列出 V319.0.2 主要更新（辅助记忆与伴学系统、问答引用/深究子窗口/上下文 50% 自动压缩、语音转文字与 AI 校对、多格式网页导入、阅读与 PDF、自动签到、无级缩放与深色模式等）。

## 官网更新与部署

- 按 319.0.1 → 319.0.2 差异更新文案（保持既有版式与视觉风格）：
  - `website/index.html`：首屏 marquee 加入「辅助记忆与图解」；AI 屏文案补充辅助记忆、可拖参数示意图、「试着回忆」与「考考我」，示意卡新增「辅助记忆」条（「你容易忽略『一致收敛』要求对全区间统一有效 · 已记住」）；足迹屏补充「试着回忆」线索；本地优先承诺注明学习记忆默认开启；meta description 同步。
  - `website/privacy/index.html`：补充语音输入本机转写与中文 AI 校对（可关闭，只发文字不发音频）、问答上下文达模型窗口 50% 自动摘要（本地记录不删）、学习记忆默认开启可改可删可关；本地功能包路径更正为「设置 › 阅读与语音 › 本地功能包」。
  - `website/changelog/index.html`：319.0.2 一行改为完整摘要（辅助记忆系统、深究子窗口、上下文自动摘要、语音与校对、多格式导入、阅读/PDF、自动签到、无级缩放、深色模式与界面修复）。
  - `website/src/site.css`：新增 `.demo-memory` 示意条样式。
- `npm run website:build` 成功：`index.html` 24.96 kB、`changelog/index.html` 6.64 kB、`privacy/index.html` 11.17 kB、`download/index.html` 9.46 kB、`site-CIYp6_gS.css` 51.33 kB、`site-CC8Bceat.js` 11.75 kB。
- 部署到 ECS：新发布目录 `/srv/learningos-site/releases/20261218-230136`，`/srv/learningos-site/current` 软链由 `20261218-072040` 切到新目录（旧版本保留，可 `ln -sfn /srv/learningos-site/releases/20261218-072040 /srv/learningos-site/current` 回滚）；Nginx 配置未改。
- 生产站无头 Chrome 核验（记录与截图见 `docs/reports/website/prod-latest.json`、`prod-319.0.2-ai-1440.png`、`prod-319.0.2-ai-375.png`、`prod-319.0.2-download-1440.png`）：
  - 首页 1440：`scrollWidth=1425` 无横向溢出，AI 屏正常显示，`.demo-memory` 文本完整；
  - 首页 375：`innerWidth=scrollWidth=bodyScrollWidth=375`，无溢出，`.demo-memory` 宽度 301px 正常换行；
  - 下载页：版本 `319.0.2`、日期 `2026年12月18日`、大小 `114.1 MB`、SHA-256 显示完整、状态「已读取最新版本信息。」、主按钮启用并直链 R2 的 `releases/LearningOS-319.0.2-x64-setup.exe`；
  - 更新日志页首行为 319.0.2 新摘要，包含「辅助记忆系统」；
  - 首页、隐私页、下载页、更新日志页线上资源均为新版本 `site-CC8Bceat.js` / `site-CIYp6_gS.css`。

## 检查结果

- `npm run check`：**0 errors / 0 warnings**
- `npm test`：**113 个测试文件 / 893 项全部通过**（发布后最终完整运行 23:05:54；此前一次并行负载下 `stats.test.ts` 50ms 性能断言偶发超时，单独重跑中位数 9.68ms 通过，最终全量重跑通过）
- `npm run build`、`npm run website:build`、正式 `tauri build` 均成功。

## 未做 / 注意

- **未更新本机 `E:\Learning OS` 已安装的正式版（仍为 319.0.1）**：本次按用户指示完成线上发布、GitHub 与 Cloudflare 更新及官网修改；本机正式版会通过桌面自动更新收到 319.0.2，也可手动运行签名安装包升级；未触碰正式版数据与账号。
- 安装包仍未做 Windows Authenticode 代码签名，首次运行可能出现 SmartScreen 提示；本次签名是 Tauri 自动更新签名。
- 更新私钥始终只保存在仓库外 `C:\Users\21715\.learningos-keys\updater.key`，未读取、输出或提交其内容。
- 未删除 R2 上 319.0.1 的发布对象（保留当前版 + 上一版）。
- 构建产生的 `release/desktop/` 被 `.gitignore` 忽略，未进入仓库；相关清单快照记录在 `docs/reports/website/prod-latest.json` 与 GitHub Release 附件。

## 下载加速：CNB 国内主线路 + Cloudflare R2 全球仓库/备用（2026-12-18 追加，当前最新）

按用户新要求「R2 是全球下载分发仓库，国内的话改为 CNB，Cloudflare 作为备用」第一次配置并跑通 CNB 国内发布：

- **实测瓶颈**：本机到 Cloudflare R2 约 134 KB/s、GitHub Releases 约 123 KB/s，120 MB 安装包约 15 分钟；国内 CNB 下载 8 MB 实测 **4.0–4.3 MB/s**（约 30 倍），完整安装包上传 CNB 约 45 秒（2.6 MB/s）。
- **CNB 仓库**：用户登录 https://cnb.cool 创建组织 `sunshineboy06` 与公开仓库 **`https://cnb.cool/sunshineboy06/learningos-release`**；访问令牌（仓库读写 + `repo-release` 读写 + `registry-package` 读写；仅用于该仓库）保存在仓库外/已 gitignore 的本地 **`.env.release.local`**（`CNB_REPO`、`CNB_TOKEN`，未进入仓库、报告或提交；**该令牌曾在聊天中出现，建议在 CNB 后台吊销并换新后更新该文件**）。
- **CNB Release**：仓库推送初始 README 提交后，用 CNB OpenAPI（`https://api.cnb.cool`，Bearer token）创建 Release `v319.0.2`（release id `2133951302530584576`，`make_latest=true`），上传并确认三个附件：
  - `LearningOS-319.0.2-x64-setup.exe`（119,603,689 B，sha256 `512d835b…af46e6`）
  - `LearningOS-319.0.2-x64-setup.exe.sig`（448 B，sha256 `298ca708…f0a754`）
  - `latest.json`（1384 B，sha256 `c7996827…04a976`）
  - 公开下载入口（Release asset，302 到 `asset.cnb.cool`）：`https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.2/<filename>`；未知 `gh` 式 API 与上传流程已按 `swagger.json` 走通（`asset-upload-url` → PUT 预签名地址 → `verify_url` 确认）。Node 访问 CNB/GitHub API 在本机需带 `HTTPS_PROXY=http://127.0.0.1:7897` + `node --use-env-proxy`（直连有时 10 秒超时）；git 推 CNB 使用临时 credential helper 读取 `.env.release.local`（未把令牌写入 git remote/配置）。
- **新的 `latest.json`（主/备线路）**：`scripts/release-desktop.mjs` 新增可选 `--primary-base-url` 与 `platform.backup_url` 字段（默认行为不变；新增测试共 4 项通过）。当前 `release/desktop/latest.json` 中：
  - `platforms.windows-x86_64.url` = CNB 主下载地址：`https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.2/LearningOS-319.0.2-x64-setup.exe`
  - `platforms.windows-x86_64.backup_url` = Cloudflare R2 备用地址：`https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases/LearningOS-319.0.2-x64-setup.exe`
  - 同一份清单（1384 B，sha256 `c7996827…04a976`，签名不变）已同步覆盖到 R2 根 `latest.json`、CNB Release 的 `latest.json` 与 GitHub Release 的 `latest.json`；R2 继续保留安装包与 `.sig`（全球仓库/备用），CNB 与 R2 文件字节一致。
  - 现有 319.0.1/319.0.2 桌面端从 R2 读取 `latest.json` 后，`url` 指向 CNB，自动更新下载改走国内加速；官网同源 `/desktop/latest.json` 同样返回该清单。
- **官网**：下载页主按钮改为「下载 Windows 安装包（国内加速）」指向 CNB `url`，新增「Cloudflare R2 备用下载」按钮指向 `backup_url`（无 `backup_url` 时自动隐藏），说明文字与隐私页更新为国内主线路 CNB、R2 全球仓库/备用；`site.js`/`site.css`/`config.js` 同步。`npm run website:build` 后部署到 `/srv/learningos-site/releases/20261218-234716`（上一版 `20261218-230136` 保留，可切软链回滚）。
- **线上核验**：R2 / CNB / 官网三处 `latest.json` 均为 `version=319.0.2`、`url`=CNB、`backup_url`=R2、签名 448 字符；无头 Chrome 打开 `https://learningos2026.xyz/download/`：版本 319.0.2、状态「已读取最新版本信息。」、主按钮 href 为 CNB Release 地址且文案「下载 Windows 安装包（国内加速）」、备用按钮 href 为 R2 地址且文案「Cloudflare R2 备用下载」；CNB 公网下载 8 MB 实测 4.3 MB/s。截图已更新 `docs/reports/website/prod-319.0.2-download-1440.png`，清单快照 `docs/reports/website/prod-latest.json` 已同步为 1384 B 版本。
- **检查**：`npm run check` 0 errors / 0 warnings；`npm test` 113 个文件 / 894 项全部通过（新增 release-desktop 主备 URL 测试 1 项）；`npm run website:build` 成功。

## README 更新与多平台同步（2026-12-19）

按用户要求更新仓库 `README.md` 到当前正式版 V319.0.2 的实际功能，并同步到使用的平台：

- README 补充：当前版本与下载入口；多格式链接导入、PDF 阅读与界面（无级缩放、深色模式）；问答引用追问、深究子窗口三分屏、上下文达到模型窗口 50% 自动摘要；辅助记忆与图解（共享教学策略、可交互 SVG 图解、试着回忆/考考我/三分钟回忆、按需生成 FSRS 卡）；语音输入 `Ctrl+V` 与 AI 同音字校对；内置账号每日自动签到；内置离线 Piper 朗读；下载与更新（CNB 国内主线路 / Cloudflare R2 备用，Tauri 更新签名）；`npm run website:build` 与官网源码导航。
- 同步平台：GitHub 主仓库 `Sunshineboy06/LearningOS` 的 `main` 分支；CNB 发布仓库 `sunshineboy06/learningos-release` 的 `README.md`（相对源码链接改为指向 GitHub 主仓库，保留国内 Release 入口）。
- **桌面端收敛（2026-12-19 追加）**：按用户要求清理旧网页版并同步 README：技术架构 Mermaid 图移除 `浏览器 / PWA` 分支，只保留 Windows 桌面端；删除浏览器版一键导入书签、浏览器独立存储与「Web 版」等表述；下载与更新注明早期通过浏览器打开的本地网页版已停止使用、不再提供更新。
- **旧网页版清理（2026-12-19，本机 Edge）**：关闭 Edge 后备份书签与会话（`%TEMP%\lo-edge-backup-20261219`），删除默认配置中 `http://localhost:5180`、`http://localhost:5190`、`http://127.0.0.1:5181` 三个旧来源的 IndexedDB（含 115 MB 原件 blob）、Service Worker `CacheStorage` 三个旧外壳缓存目录与对应 `ScriptCache` 脚本缓存，释放约 400 MB；重新打开 Edge 后通过收藏夹管理页（`edge://favorites/`）删除旧书签「Learning OS」（`http://localhost:5180/#/settings`）与旧导入书签「导入 Learning OS 拖到书签栏」，避免被 Edge 同步还原；恢复原 13 个标签页，验证 `http://localhost:5180/` 只返回 `Not found`，旧版不再可打开。未清理其他站点数据、其他站点 Service Worker 或 Edge 全局缓存。
- 本次为文档与本机旧网页版清理，未改应用代码、版本号、安装包与线上发布物。
