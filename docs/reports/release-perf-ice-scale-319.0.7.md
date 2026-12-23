# Learning OS V319.0.7 正式版重新上线（性能优化与桌面 Ice 大小调节）

日期：2026-12-23

按用户指示「上线新 319.0.7」，把本轮性能优化与桌面 Ice 大小调节包含进正式版 319.0.7，重新构建、签名并同步上线。

## 源码与提交

- 发布源码基线：`cb93ed1`（优化运行性能并支持调节桌面 Ice 大小）+ `172a632`（补充 319.0.7 性能与 Ice 大小更新说明及测试同步）。
- `main` 已推送 `1951c86..172a632` 到 GitHub。
- 标签 `v319.0.7` 已更新到 `172a632`（原指向 `f176fd8`），本地与 GitHub 远程均已强制更新；远程标签对象 `50ac62132e1a639d0095a9ba03b96f4c192a2a67`。
- 用户可见更新说明同步更新：
  - `src/components/settings/releaseNotes.ts`：319.0.7 增加「性能与桌面 Ice」一节，摘要同步提到性能优化与桌面 Ice 大小调节。
  - `website/changelog/index.html`：319.0.7 摘要与正文补充性能优化、移除高开销液态玻璃/背景模糊、桌面 Ice 四档大小调节。
  - `UpdateNotes.test.ts`、`AboutCard.test.ts` 段落数断言同步为 6 段。

## 正式安装包与更新签名

- 构建命令：`npx tauri build --config src-tauri/tauri.release.conf.json`。
  - Vite 正式构建：7.99 秒。
  - Rust release 编译：1m 16s；NSIS 打包成功：`Learning OS_319.0.7_x64-setup.exe`（64.23 MiB）。
  - 构建在生成安装包后退出码 1（原因：未设置 `TAURI_SIGNING_PRIVATE_KEY` 环境变量，未自动签名），安装包本身正常生成。
- 手动签名：`npx tauri signer sign -f <仓库外 updater.key> --app-version 319.0.7 "Learning OS_319.0.7_x64-setup.exe"` 成功，生成 `.sig`（448 字节，trusted comment 含 `file:Learning OS_319.0.7_x64-setup.exe`、`version:319.0.7`）。私钥只传路径，未读取、输出或提交内容。
- 正式安装包：`release/desktop/LearningOS-319.0.7-x64-setup.exe`
  - 大小：**67,354,203 字节**
  - SHA-256：**`b1be98da201939e8c3301d8b07b90d9ab8687dbbd86a197339db12a3b4cff5af`**
  - FileVersion / ProductVersion `319.0.7`，ProductName `Learning OS`。
- `release/desktop/LearningOS-319.0.7-x64-setup.exe.sig`：448 字节，SHA-256 `0d93dccb6365003ff25a2427d500796e3f1bfa329ec347bb0e899824c43e925d`。
- `release/desktop/latest.json`：1509 字节，SHA-256 `61523fb163ca2870987a6fc64ccc6e3716e7d0904fe24661b58aab38c1f1e4de`；`version=319.0.7`、`size=67354203`、`sha256=b1be98da…f5af`、`pub_date=2026-12-23T07:23:59.760Z`、`url`=CNB、`backup_url`=R2。
- 快照同步到 `docs/reports/website/prod-latest.json`。
- 生成命令：`node scripts/release-desktop.mjs --base-url https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/releases --primary-base-url https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.7 --notes-file <临时 notes> --pub-date 2026-12-23T07:23:59.760Z`（退出码 0，密钥扫描通过）。

## Cloudflare R2

- 在 ECS 上使用 `/etc/learningos/cloud.env`（凭据未复制到本地、未输出）通过 boto3 写入公开桶 **`learningos-release`**（脚本中固定桶名并断言，未触碰私有桶）：
  - `releases/LearningOS-319.0.7-x64-setup.exe`（67,354,203 字节，`application/vnd.microsoft.portable-executable`，`public, max-age=31536000, immutable`）
  - `releases/LearningOS-319.0.7-x64-setup.exe.sig`（448 字节，`application/octet-stream`，长期缓存）
  - 根 `latest.json`（1509 字节，`application/json; charset=utf-8`，`no-store`）
- 公网核验：
  - `https://pub-03b55b5506494a618d8fcc931770fd03.r2.dev/latest.json` 返回 `version=319.0.7`、`size=67354203`、`sha256=b1be98da…f5af`；
  - 安装包 HEAD 200，Content-Length 67,354,203；
  - 在 ECS 从公网完整下载 67,354,203 字节并计算 SHA-256：`b1be98da201939e8c3301d8b07b90d9ab8687dbbd86a197339db12a3b4cff5af`，`R2_MATCH True`；
  - 官网同源 `https://learningos2026.xyz/desktop/latest.json` 返回同一份新清单。

## CNB 国内主线路

- 使用 CNB OpenAPI（Bearer 令牌来自 `.env.release.local`，未输出）更新 Release（id `2135469373447565312`，tag `v319.0.7`，`is_latest=true`）：
  - PATCH 更新 Release 正文，补充「性能与桌面 Ice」说明。
  - 通过 `asset-upload-url`（`overwrite: true`）→ PUT 预签名地址 → `verify_url` 确认，覆盖三个附件：安装包（67,354,203 字节，SHA-256 `b1be98da…f5af`）、`.sig`（448 字节，SHA-256 `0d93dccb…925d`）、`latest.json`（1509 字节，SHA-256 `61523fb1…e4de`）。
  - 上传后 GET Release 校验三个附件的 `size` 与 `hash_value` 全部与本地一致。
- 公网核验：`https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/v319.0.7/latest.json` 返回新清单（`size=67354203`、`sha256=b1be98da…f5af`）；安装包公开下载 HEAD 200，Content-Length 67,354,203。

## GitHub Release 与仓库

- Release id `493463994`（tag `v319.0.7`，非 draft、非 prerelease、latest）正文已更新，补充性能与桌面 Ice 说明。
- 删除旧的三个 319.0.7 附件后重新上传：
  - `LearningOS-319.0.7-x64-setup.exe`（67,354,203 字节，digest `sha256:b1be98da…f5af`）
  - `LearningOS-319.0.7-x64-setup.exe.sig`（448 字节，digest `sha256:0d93dccb…925d`）
  - `latest.json`（1509 字节，digest `sha256:61523fb1…e4de`）
- 上传后通过 GitHub API 逐一校验大小与 digest，均通过；`/releases/latest` 仍返回 `v319.0.7`（id 493463994）。
- `main` 与标签 `v319.0.7` 已推送并核对远程 ref。

## 官网部署

- `npm run website:build` 成功（265ms）：`dist/changelog/index.html` 28.64 kB、`dist/index.html` 31.41 kB、`dist/download/index.html` 11.97 kB、`dist/privacy/index.html` 14.24 kB。
- 新静态发布目录：`/srv/learningos-site/releases/20261223-072759`；`/srv/learningos-site/current` 已从 `20261223-041106` 切换；`nginx -t` 通过并 `systemctl reload nginx`；旧目录保留可回滚。
- 公网核验：`https://learningos2026.xyz/changelog/` 包含「性能与桌面 Ice」；`https://learningos2026.xyz/desktop/latest.json` 返回新清单（319.0.7 / 67,354,203 / `b1be98da…f5af`）。
- `/etc/learningos/releases.json` 原本已指向 `319.0.7` 与同名对象 `releases/LearningOS-319.0.7-x64-setup.exe`，无需改动；`https://learningos2026.xyz/api/releases` 返回 319.0.7 且指向 R2 新对象。

## 检查结果

- `npm run check`：`1671 FILES 0 ERRORS 0 WARNINGS 0 FILES_WITH_PROBLEMS`。
- `npm run website:build`：成功（265ms）。
- 全量测试最终重跑：`239 passed (239)` 文件、`2112 passed (2112)` 项。
- 正式 `tauri build` 产物生成并手动签名成功；`release-desktop.mjs` 密钥扫描通过。
- ECS 临时发布目录 `/tmp/lo-release-319-new` 与 `/tmp/lo-site.tgz` 已清理。

## 本机正式版更新

- 更新前：本机正式版位于 `E:\Learning OS`，`learning-os.exe` 为 55,341,056 字节、2026-12-23 04:07:24 的旧 319.0.7；进程 `learning-os.exe`（PID 6680）、`LearningOS.exe`（PID 19768）、`node.exe`（PID 26900），监听 5180 / 5181；用户数据目录 `C:\Users\21715\Documents\LearningOS-Data`。
- 只停止 `E:\Learning OS` 进程树；未触碰 Beta。
- 静默覆盖安装：`LearningOS-319.0.7-x64-setup.exe /S /D=E:\Learning OS`，退出码 0。
- 更新后：`E:\Learning OS\learning-os.exe` 为 55,371,776 字节、2026-12-23 15:22:50，FileVersion / ProductVersion `319.0.7`，ProductName `Learning OS`；卸载注册表 `DisplayVersion=319.0.7`、`InstallLocation="E:\Learning OS"`。
- 启动验证：`learning-os.exe`（PID 24904）、`LearningOS.exe`（PID 27788）、`node.exe`（PID 28288）运行中；监听 5180 / 5181；窗口标题 `Learning OS`、Responding=True；`GET http://127.0.0.1:5181/api/v1/health` 返回 `{"ok":true,"version":"1.0.0","schema":1,"dataDir":null}`；正式版数据目录未改动。

## 未做 / 注意

- 版本号沿用 `319.0.7`，线上同名安装包、`.sig`、`latest.json` 与 GitHub/CNB/R2 三处附件均已覆盖为新构建；已安装同一版本号 319.0.7 的桌面端可能不会因相同版本号触发自动更新，需要重新下载安装包或等待后续版本号更新。
- 未更新本机已安装的 Beta（仍为此前安装的 319.0.7 Beta），未改动 Beta 数据；正式版数据目录保持原位置未迁移。
- CNB 仓库 README 仍旧未同步（沿用此前已知限制）；CNB 发布仓库只承载 Release 附件。
- 安装包仍未做 Windows Authenticode 代码签名；本次签名是 Tauri 更新签名。
- 私钥始终只保存在仓库外，未读取、输出或提交其内容；未发布到官网之外的其它渠道。