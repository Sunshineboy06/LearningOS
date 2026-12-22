# Learning OS V319.0.7 正式版发布（2026-12-23）

按用户指示：更新各路径 README 与官网，为 Beta 版本补充 Tauri 更新签名，并将 V319.0.7 正式上线（GitHub、CNB、Cloudflare R2、ECS 官网与更新清单）。

## 源码与提交

- 正式源码提交：`f176fd8`（`更新 README 与官网至 V319.0.7`），标签 **`v319.0.7`** 指向同一提交；`main` 与标签均已推送 GitHub（`10514a3..f176fd8`）。
- 版本号一致：`package.json` / `package-lock.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` / `src/components/settings/releaseNotes.ts` / `website/changelog/index.html` 均为 `319.0.7`。
- 本轮前序提交：`9684e42`（合并人民日报全部版面并自动清理过期推送）、`aff0525`（Beta 重新打包记录）。

## README 更新

- `README.md`：当前正式版更新为 V319.0.7；补充 Ice 个人管家（桌宠/快捷对话窗、学习空间操作、文件工作区、依赖确认、Token 用量与耗时、真实执行）、今日推送（人民日报每日完整电子报 PDF、Quanta 科普外刊、译文手动开启随阅读位置续译、过期自动清理与已读确认）、背单词全屏沉浸、英语 Coach 与词典扩展、Beta 构建命令。
- `public/tts/README.md`：注明对应正式版 V319.0.7 与 Beta 319.0.7。
- `legacy/README.md`：注明当前正式版 V319.0.7，并链接根目录 README。
- GitHub 主仓库 `main` 已包含上述 README；CNB 发布仓库 README 因现有令牌缺少仓库写权限未同步成功（见下方已知问题）。

## 官网更新与部署

- `website/index.html`：meta 描述与关键词、首屏 marquee、AI 屏文案更新为 V319.0.7（Ice 桌宠与快捷对话窗、文件工作区、人民日报每日电子报、背单词全屏沉浸）。
- `website/changelog/index.html`：补全 319.0.7、319.0.6、319.0.5、319.0.4 四个版本，版本总数改为 7；319.0.7 置顶并展开。
- `website/privacy/index.html`：补充今日推送本地保存与自动清理、Ice 文件上传/确认写入、今日推送来源访问、CNB 发音与朗读语音包来源，移除旧浏览器版表述。
- `website/download/index.html`：安装包大小说明更新为约 65 MB（正式版剔除内置语音模型后的实际体积），「安装之后」补充 Ice 桌宠、今日推送与全屏背单词。
- `npm run website:build` 成功（`dist/index.html` 31.41 kB / gzip 9.03 kB，`changelog/index.html` 28.20 kB，`download/index.html` 11.97 kB，`privacy/index.html` 14.24 kB）。
- 部署到 ECS 新发布目录 `/srv/learningos-site/releases/20261223-041106`，`/srv/learningos-site/current` 已切换；`nginx -t` 通过并 reload；旧 release 目录保留可回滚。
- 公网核验：首页 200 且包含「Ice 桌宠与快捷对话」「人民日报每日电子报」「背单词全屏沉浸」；更新日志 200 且包含 `319.0.7` 与「共 7 个版本」；隐私页 200 且包含 Ice 文件与今日推送说明；下载页 200 且包含约 65 MB 与 Ice 提示。

## Beta 签名

- Beta 安装包：`release/desktop/beta/LearningOS-Beta-319.0.7-x64-setup.exe`
  - 大小：185,051,710 字节
  - SHA-256：`5EF706A32CF46A4314275B567759435C5F7634E1024F482B66C05204349A9C33`
- 使用仓库外更新签名私钥（未读取、输出或提交私钥内容）执行 `npx tauri signer sign -f <updater.key> --app-version 319.0.7 "Learning OS Beta_319.0.7_x64-setup.exe"`，生成 `LearningOS-Beta-319.0.7-x64-setup.exe.sig`（452 字节，trusted comment 含 `file:Learning OS Beta_319.0.7_x64-setup.exe`、`version:319.0.7`）并同步 `.sha256`。
- Beta 签名是 Tauri 更新签名，不是 Windows Authenticode 代码签名。

## 正式安装包与更新签名

- 构建命令：`npx tauri build --config src-tauri/tauri.release.conf.json`。
  - Vite 正式构建成功；Rust release 编译与 NSIS 打包成功，生成 `src-tauri/target/release/bundle/nsis/Learning OS_319.0.7_x64-setup.exe`（64.21 MiB）。
  - Tauri 自动签名步骤因未设置私钥环境变量退出码 1，安装包已正确生成；随后按既有方式手动签名。
- 正式签名：`npx tauri signer sign -f <updater.key> --app-version 319.0.7 "Learning OS_319.0.7_x64-setup.exe"` 成功，生成 `.sig`（448 字节，trusted comment 含 `file:Learning OS_319.0.7_x64-setup.exe`、`version:319.0.7`）。
- 正式安装包：
  - 大小：**67,333,671 字节**（64.21 MiB）
  - SHA-256：**`6099d79570e90e12c280385498bec39fa47137622c72f19a11f7e48ddb1169ff`**
  - 产品名 `Learning OS`，FileVersion / ProductVersion `319.0.7`
- 发布文件生成：`node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --primary-base-url https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.7 --notes-file ...`
  - `release/desktop/LearningOS-319.0.7-x64-setup.exe`（67,333,671 B，SHA-256 `6099d795…69ff`）
  - `release/desktop/LearningOS-319.0.7-x64-setup.exe.sig`（448 B，SHA-256 `b31d0cf4df315572436650d5243bf28d3f86643728d74e945bffcb19789d14d2`）
  - `release/desktop/latest.json`（1349 B，SHA-256 `2a11e92bc118599e59f49261efafade4f83dbc9086fd01278e7010bcfed0cadf`；`version=319.0.7`、`size=67333671`、`url`=CNB、`backup_url`=R2）
  - 快照已同步到 `docs/reports/website/prod-latest.json`。

## GitHub Release

- 推送 `main` 与标签 `v319.0.7` 到 `https://github.com/Sunshineboy06/LearningOS`。
- 创建 GitHub Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.0.7`，release id `493463994`，非 draft、非 prerelease，设为 latest。
- 附件已上传并核对 digest：
  - `LearningOS-319.0.7-x64-setup.exe`（67,333,671 B，`sha256:6099d795…69ff`）
  - `LearningOS-319.0.7-x64-setup.exe.sig`（448 B，`sha256:b31d0cf4…14d2`）
  - `latest.json`（1349 B，`sha256:2a11e92b…cadf`）

## CNB 国内主线路

- 创建 CNB Release：tag `v319.0.7`，release id `2135469373447565312`，`is_latest=true`，附件上传 PUT 200、确认 200：
  - `LearningOS-319.0.7-x64-setup.exe`（67,333,671 B）
  - `LearningOS-319.0.7-x64-setup.exe.sig`（448 B）
  - `latest.json`（1349 B）
- 公开下载核验：CNB 安装包 HEAD 200、长度 67,333,671；`latest.json` 跟随跳转后 1349 字节、版本 `319.0.7`。

## Cloudflare R2 与 ECS

- 公开桶 `learningos-release` 已上传：
  - `releases/LearningOS-319.0.7-x64-setup.exe`（67,333,671 B，`application/vnd.microsoft.portable-executable`，长期缓存）
  - `releases/LearningOS-319.0.7-x64-setup.exe.sig`（448 B）
  - 根 `latest.json`（1349 B，`no-store`）
- 公网核验：R2 `latest.json` 返回 `version=319.0.7`、`size=67333671`、SHA-256 `6099d795…69ff`；安装包 HEAD 200、长度 67,333,671；从公网完整下载 67,333,671 字节，本地 SHA-256 与清单一致；官网同源 `https://learningos2026.xyz/desktop/latest.json` 已返回 319.0.7（主下 CNB，备用 R2）。
- ECS `/etc/learningos/releases.json` 已更新为 `319.0.7` / `releases/LearningOS-319.0.7-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.0.7。

## 检查结果

- `npm run check`：`1671 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`
- 全量测试（本次发布代码基线）：`239 passed (239)` 文件、`2096 passed (2096)` 项
- `npm run build`：成功（`✓ built in 14.27s`）
- `npm run website:build`：成功
- 正式 `tauri build` 产物生成并手动签名成功；`release-desktop.mjs` 密钥扫描通过（命中 0）。

## 未做 / 已知问题

- **CNB 发布仓库 README 未同步**：CNB 令牌可以创建 Release 和上传附件，但推送仓库时返回 `Repository Not Found`，说明令牌缺少仓库写权限；本地与 GitHub 主仓库 README 已更新为 V319.0.7，CNB 发布仓库 README 仍为旧版。如需同步，请在 CNB 后台为该令牌补充仓库读写权限或手动更新。
- **R2 私有桶误传清理待授权**：首次上传脚本从 `cloud.env` 自动挑选了 `BUCKET` 变量，实际写入 `learningos-private` 桶的 `releases/LearningOS-319.0.7-x64-setup.exe`、同签名文件与根 `latest.json`（均为本次新写入，修改时间 2026-12-22 20:13 UTC）；随后已正确上传到公开桶 `learningos-release` 并清理了 ECS `/tmp` 临时文件。自动模式拦截了从 `learningos-private` 删除这三个误传对象的命令，待用户授权后清理。
- 未更新本机正式版安装目录与正式版数据（本次完成线上发布；桌面端可通过自动更新或手动运行签名安装包升级）。
- 安装包未做 Windows Authenticode 代码签名，首次运行可能出现 SmartScreen 提示；更新私钥始终只保存在仓库外，未读取、输出或提交其内容。
- R2 / CNB / GitHub 保留历史版本，未删除旧对象。
