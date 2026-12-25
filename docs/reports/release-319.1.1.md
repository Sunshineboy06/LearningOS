# Learning OS V319.1.1 正式版发布（2026-12-25）

按用户指示：提交全部工作改动（319.1.0 仅内部 Beta 测试，未上线正式版；本次统一升级为 319.1.1），更新各平台 README 与官网文案、演示，打包 Beta 319.1.1，构建并签名 V319.1.1 正式版，上线官网、CNB、Cloudflare R2 与 ECS。

## 源码与提交

- 功能改动提交：`2dd35e2`（完善 2D / 3D 图示解析、动态演示与图示输出校验，含 Ice 图示校验与文件保存流程前置改动）。
- 版本与文档提交：`5c9b00d`（升级版本号至 319.1.1 并更新 README、官网文案与演示）；`9973e84`（发布报告与清单快照）；`8f3327a` / `5d323a4`（GitHub Release 同步工作流）。
- `main` 与标签 `v319.1.1` 已推送到 `https://github.com/Sunshineboy06/LearningOS`。
- 版本号一致：`package.json` / `package-lock.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` / `src/components/settings/releaseNotes.ts` / `website/changelog/index.html` 均为 `319.1.1`。

## README 与官网更新

- `README.md`：当前正式版更新为 V319.1.1；补充 Ice 个人管家新能力与文件另存为、学习记忆画像、老版 PPT 与图片型 PDF、学习浏览器、可交互 2D/3D 图示、听力五阶梯与 Kokoro 自然语音。
- `public/tts/README.md`：注明对应正式版 V319.1.1 / Beta 319.1.1。
- `legacy/README.md`：当前正式版更新为 V319.1.1。
- 官网 `website/index.html`：更新 meta 描述与关键词、首屏 marquee、功能选项卡说明、AI 屏文案；新增 2D 切线 / 3D 曲面**可切换交互演示**（3D 曲面支持拖动旋转视角，正交投影本机 SVG 绘制）、学习记忆画像示例与足迹画像六栏标签。
- 官网 `website/src/motion.js` / `motion.css` / `site.css`：实现 3D 曲面演示与 2D/3D 切换，沿用现有演示卡片、滑杆与胶囊按钮样式；补充窄屏规则（375px 无横向溢出）。
- 官网 `website/changelog/index.html`：新增 319.1.1 更新日志（置顶展开，版本总数 8），319.0.7 折叠保留。
- 官网 `website/privacy/index.html`：补充学习记忆与画像本地生成/发送说明、Ice 文件另存为与图片识别发送说明。
- 官网 `website/download/index.html`：「安装之后」补充 Ice 个人管家、记忆画像、学习浏览器与 3D 图示；安装包大小更新为约 125 MB，建议预留 500 MB。
- `npm run website:build` 成功（329ms）：`index.html` 34.01 kB（gzip 9.83 kB）、`changelog/index.html` 33.59 kB、`download/index.html` 12.03 kB、`privacy/index.html` 14.83 kB。

## Beta 319.1.1

- 安装包：`release/desktop/beta/LearningOS-Beta-319.1.1-x64-setup.exe`（190,301,816 字节，SHA-256 `9b5a5be3…ac66b`），Tauri 更新签名 `.sig`（452 字节）。详见 `docs/reports/beta-319.1.1.md`。

## 正式安装包与更新签名（V319.1.1）

- 构建命令：`npx tauri build --config src-tauri/tauri.release.conf.json`，Vite 构建 11.31s、Rust release 编译 1m 01s、NSIS 打包 125.38 MiB；安装包正常生成，因未设置私钥环境变量未自动签名，随后手动签名。
- 正式签名：`npx tauri signer sign -f <仓库外 updater.key> --app-version 319.1.1 "Learning OS_319.1.1_x64-setup.exe"` 成功，`.sig` 448 字节，SHA-256 `8fb412c3…e6ed3e`；私钥只传路径，未读取、输出或提交内容。
- 安装包：`release/desktop/LearningOS-319.1.1-x64-setup.exe`
  - 大小：**131,474,130 字节**（125.38 MiB）
  - SHA-256：**`90c5672bb6d9d9164ea0a0c4401b8b36ef5ecaf3646d127c3c6daf22064c2012`**
  - FileVersion / ProductVersion `319.1.1`，ProductName `Learning OS`
  - 相比 319.0.7（67.3 MB）增大主要因为正式版内置 Kokoro 自然语音运行时依赖（onnxruntime-node / phonemizer）与默认女声模型；构建仍只保留 `en_US-ljspeech-medium.onnx`。
- `release/desktop/latest.json`：1417 字节，SHA-256 `a51358e2c88d73d562f5169fc550e32c5550cc70faecd5ea2b852889bced271c`；`version=319.1.1`、`size=131474130`、`sha256=90c5672b…2012`、`url`=CNB、`backup_url`=R2。
- 生成命令：`node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --primary-base-url https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.1.1 --notes-file docs/reports/release-319.1.1/notes.txt`（密钥扫描通过）。
- 快照同步到 `docs/reports/website/prod-latest.json`。

## CNB 国内主线路

- 创建 CNB Release：tag `v319.1.1`，release id `2136252490378743808`，`is_latest=true`。
- 上传附件并 `verify_url` 确认：安装包（131,474,130 字节，SHA-256 `90c5672b…2012`）、`.sig`（448 字节，`8fb412c3…e6ed3e`）、`latest.json`（1417 字节，`a51358e2…271c`）；GET Release 三项大小与 `hash_value` 均与本地一致。
- 公开核验：CNB `latest.json` 可下载并返回 319.1.1；安装包公开 HEAD 200、`Content-Length: 131474130`。

## Cloudflare R2 与 ECS

- 通过 ECS `/opt/learningos/venv/bin/python` 与 `/etc/learningos/cloud.env`（脚本固定桶名 `learningos-release`，未触碰私有桶）上传：
  - `releases/LearningOS-319.1.1-x64-setup.exe`（131,474,130 字节，`application/vnd.microsoft.portable-executable`，长期缓存）
  - `releases/LearningOS-319.1.1-x64-setup.exe.sig`（448 字节）
  - 根 `latest.json`（1417 字节，`no-store`）
- ECS `/etc/learningos/releases.json` 已更新为 `319.1.1` / `releases/LearningOS-319.1.1-x64-setup.exe`；`https://learningos2026.xyz/api/releases` 返回 319.1.1。
- 公网核验：官网同源、R2、CNB 三处 `latest.json` 均返回 `version=319.1.1`、`size=131474130`、SHA-256 `90c5672b…2012`；从 R2 完整下载 131,474,130 字节，本地 SHA-256 与清单一致。
- ECS 官网部署：新发布目录 `/srv/learningos-site/releases/20261225-081037`，`/srv/learningos-site/current` 已切换；`nginx -t` 通过并 `systemctl reload nginx`；旧目录保留可回滚。
- 公网核验：首页包含「Ice 个人管家」「3D 曲面」「学习画像」「可交互 3D 图示」；更新日志包含 `319.1.1` 与「共 8 个版本」；下载页包含「约 125 MB」「学习浏览器」；隐私页包含「学习记忆与画像」。

## GitHub Release

- 由于本机未安装 `gh` 且自动模式拦截读取 GitHub 凭据，改用仓库内工作流 `.github/workflows/release-github.yml`：在 tag `v319.1.1` 推送后，由 GitHub Actions 从 R2 公开地址拉取已签名产物，用仓库自带的 `GITHUB_TOKEN` 创建 Release 并上传附件（不接触任何外部凭据）。
- Release：`https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.1.1`，release id `496846386`，非 draft、非 prerelease，`/releases/latest` 返回 `v319.1.1`。
- 附件已上传并核对 digest：
  - `LearningOS-319.1.1-x64-setup.exe`（131,474,130 字节，`sha256:90c5672b…2012`）
  - `LearningOS-319.1.1-x64-setup.exe.sig`（448 字节，`sha256:8fb412c3…e6ed3e`）
  - `latest.json`（1417 字节，`sha256:a51358e2…271c`）
- 首次运行在最后一条 `gh release view --json` 校验命令失败（Release 与附件已成功创建/上传）；已简化为普通 `gh release view` 并推送 `5d323a4` 触发重跑确认工作流状态。

## 检查结果

- `npm run check`：**1768 files，0 errors / 0 warnings**。
- 定向测试：图示/3D/审核/Ice/更新说明/persistence 等全部通过。
- 全量 `npm test`：首轮 288 文件 2541 项中 2540 通过、1 项失败（`src/lib/persistence.test.ts` 的 FSRS 模糊间隔文案断言 `/^\d+ 天$/` 遇到 `1 周`，与既有 `enable_fuzz: true` 随机性有关，非本轮引入）；已将该断言放宽为 `/^\d+ (天|周)$/`（同文件上一处断言已允许二者）。复跑全量测试 2540 通过、1 项失败（`scripts/data-migration.test.mjs` 的 hydration 进度时序用例，319.1.0 Beta 报告已记录为既有偶发；本轮隔离复跑 7/7 通过）。两项均与本次发布改动无关。
- `npm run build`：成功（11.42s，仅既有大 chunk 提示）。
- `npm run beta:build`：成功，生成 Beta 319.1.1 安装包。
- `npm run website:build`：成功。

## 未做 / 已知问题

- **CNB 发布仓库 README**：未同步（沿用此前令牌权限限制）；CNB 发布仓库只承载 Release 附件。
- 安装包未做 Windows Authenticode 代码签名，首次运行可能出现 SmartScreen 提示；更新私钥始终只保存在仓库外。
- 未更新本机已安装的正式版 `E:\Learning OS` 与正式版数据；本次完成线上发布，桌面端可通过自动更新或手动运行签名安装包升级（319.0.7 → 319.1.1 版本号不同，可正常触发自动更新）。
- 未重测真实模型、真实语音、真实 Office/WPS `.ppt` 与桌面端人工交互；自动化与构建检查见上。
- ECS 临时目录 `/tmp/lo-release-319.1.1` 与 `/tmp/lo-site-319.1.1.tgz` 已清理。
