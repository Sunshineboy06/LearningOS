# 桌面版自动更新（Round 3，DeepSeek）报告

日期：2026-12-18

## 做了什么

### 1. 依赖（只加预先批准的四个）

- npm：`@tauri-apps/plugin-updater`（安装为 `^2.14.1`）、`@tauri-apps/plugin-process`（`^2.4.0`），已写入 `package.json` / `package-lock.json`。
- Rust：`src-tauri/Cargo.toml` 新增 `tauri-plugin-updater = "2"`、`tauri-plugin-process = "2"`，`Cargo.lock` 随之更新。

### 2. Tauri 配置与权限

- `src-tauri/tauri.conf.json`：
  - `plugins.updater.pubkey`：占位 `REPLACE_WITH_PUBLIC_KEY_FROM_TAURI_SIGNER_GENERATE`（真实公钥待用户生成后替换）；
  - `plugins.updater.endpoints`：`["https://download.example.invalid/desktop/latest.json"]`（占位，待用户确定下载域名后替换）；
  - `plugins.updater.windows.installMode = "passive"`；
  - **没有**修改 `app.security.csp`（页面 CSP 未放开，更新下载由 Rust 插件完成）。
- 新增 `src-tauri/tauri.release.conf.json`：只包含 `bundle.createUpdaterArtifacts: true`。发布时用 `npx tauri build --config src-tauri/tauri.release.conf.json`；普通 `npx tauri build` 不需要签名私钥。
- `src-tauri/capabilities/default.json`：新增 `updater:default` 和 `process:allow-restart`，未加其他权限。
- `.gitignore`：新增 `*.key`、`.learningos-keys/`。

### 3. Rust 侧

- `src-tauri/src/lib.rs`：注册 `tauri_plugin_process::init()` 与 `tauri_plugin_updater::Builder::new().build()`；
- 新增自定义命令 `updater_configured`：仅在 release 构建、且 `plugins.updater.endpoints` 里存在非空且不含 `example.invalid` 的地址时返回 `true`。前端在每次检查前先问它，因此开发 / 测试 / 未配置地址的构建完全不发起更新请求。

### 4. 契约与核心实现

- `src/lib/types.ts`：新增 `DesktopUpdate { version: string; notes: string; date?: string }`。
- `src/lib/desktop-update.ts`（新增）：
  - `checkDesktopUpdate()`：非桌面版、或 `updater_configured` 为 false 时直接返回 `null`，不加载插件、不发请求；有新版本返回 `DesktopUpdate`；网络错误向上抛。
  - `installDesktopUpdate(update, onProgress?)`：下载 → 校验签名 → 安装 → 重启。下载期间向 `onProgress(done, total)` 上报进度（已知总大小时封顶到 `total - 1`）；下载并校验成功后再调用一次 `onProgress(total, total)`，若回调返回 Promise 会等待它（界面用来在下载完成后等待「将关闭并安装」确认；回调抛错可取消安装）。Windows 上 `install()` 启动安装器后由插件退出进程；非 Windows 上安装返回后调用 `relaunch()`。
- `src/lib/index.ts`：按批准的契约新增导出 `checkDesktopUpdate`、`installDesktopUpdate`。
- 设置项 `lo.updateCheck`：`'on' | 'off'`，默认 `'on'`（由 UI 读写）。

### 5. 界面

- `src/App.svelte`：
  - 启动 10 秒后在后台自动检查一次（仅桌面版、且 `lo.updateCheck !== 'off'`；失败静默）；手动检查事件 `lo:desktop-update-found` 可立即弹出提示；
  - 右下角液态玻璃提示条（`use:liquid` + `glass.css`，通过本地懒加载函数 `lazyLiquid` 引入 `liquid.ts` 以保持首屏预算）：`Learning OS 有新版本 0.x.y` + `查看更新内容` / `稍后` / `现在更新`；可收起为 46px 透明玻璃圆球，收放状态写入 `lo.updatePromptCollapsed` 记住；下载中显示品牌蓝进度条和百分比；下载校验完成后显示「将关闭并安装，学习数据不受影响。」+「确认安装并重启 / 取消」；「稍后」仅本次运行隐藏，下次启动重新提示；失败时显示「更新文件校验失败，已拒绝安装」或「更新下载失败，请稍后重试」并给重试/稍后。
  - 下载中隐藏操作按钮，只显示进度与「下载完成后会请你确认再安装。」，避免下载中误点稍后导致确认无法弹出。
- `src/views/SettingsView.svelte`：设置「数据」组新增「应用更新」卡：当前版本（桌面版通过 `@tauri-apps/api/app` 的 `getVersion()` 读取）、「启动时检查更新」玻璃开关（`lo.updateCheck`）、「检查更新」按钮；手动检查显示「已是最新」/「发现新版本 0.x.y，已显示在右下角。」/「暂时连不上更新服务器」/「更新文件校验失败，已拒绝安装」。浏览器版显示说明文字。

### 6. 发布脚本

- `scripts/release-desktop.mjs`（新增，只生成文件、不上传、不读取任何云服务凭据）：
  - 读 `src-tauri/tauri.conf.json` 的版本号（可用 `--version` 覆盖，供测试）；
  - 在 `src-tauri/target/release/bundle/nsis/` 找到带版本号的签名安装包与 `.sig`；
  - 计算大小与 SHA-256；
  - 输出到 `release/desktop/`：`LearningOS-<版本>-x64-setup.exe`、对应 `.sig`、`latest.json`；
  - `latest.json` 采用 Tauri 静态格式，并**在同一文件**附带顶层 `size`、`sha256`（下载地址由 `plugins.updater.endpoints[0]` 推导，可用 `--base-url`/`--endpoint` 覆盖）。
- 支持 `--notes` / `--notes-file` / `--pub-date` / `--bundle-dir` / `--out-dir` / `--config`。

### 7. 额外用户要求（同日补充）

- 软件初始默认称呼改为 `ice`：`src/components/greeting.ts` 新增 `DEFAULT_NICKNAME = 'ice'`，未设置或清空称呼时显示 `ice`；`saveNickname('')` 回落为 `ice`。`src/components/greeting.test.ts` 增加默认称呼测试。
- 设置卡「怎么称呼你」下增加说明文字：「初始默认称呼是 ice；想换名字直接改这里，留空会恢复为 ice，首页问候会跟着更新。」（桌面实测中设置页输入框初始值显示 `ice`，Today 首页问候显示「夜深了，ice」/「早上好，ice」）。

## 没做什么和原因

- 没有生成、读取、提交正式签名私钥；没有替换占位公钥和占位下载域名（用户尚未提供）。
- 没有上传到 Cloudflare R2，没有触碰任何 Cloudflare / 云服务凭据（按任务单规定，上传由用户完成）。
- 没有做 Windows 代码签名证书（SmartScreen 提示另议）。
- 没有修改浏览器版 Service Worker 更新机制（`src/components/offline.svelte.ts` 未动）。
- 没有运行任何 git 命令，没有打正式安装包，没有安装到 `E:\Learning OS`。

## 三项命令原样结果

1. `npm run check`：

```
> learningos-next@0.1.0 check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings

Loading svelte-check in workspace: c:\Users\21715\Desktop\learningosNext
Getting Svelte diagnostics...

svelte-check found 0 errors and 0 warnings
```

2. `npm test`（全量，含新增测试）：

```
Test Files  95 passed (95)
     Tests  821 passed (821)
```

新增测试：`src/lib/desktop-update.test.ts`（3 项：非桌面返回 null 且不发请求、开关关闭/非桌面不自动检查、未配置地址不访问端点）与 `scripts/release-desktop.test.mjs`（3 项：生成 latest.json 的 size/sha256/URL 与复制安装包、缺 .sig 明确失败、endpoint/base-url 覆盖与字段构建）。

3. `npm run build`：

```
dist/assets/index-DBJq8tQ0.css   61.26 kB │ gzip: 12.63 kB
dist/assets/index-1kd9nC39.js   373.36 kB │ gzip: 124.95 kB
```

首屏入口 JS gzip **124.95 kB**，低于 126.42 kB 上限（liquid.ts 通过 App.svelte 中的 `lazyLiquid` 懒加载，不进入首屏入口）。

Rust 侧另跑 `cargo check --manifest-path src-tauri\Cargo.toml`：`Finished dev profile ... in 25.23s`，无错误。

`latest.json` 额外字段与 `release-desktop.mjs` 实测输出：

```
已生成桌面更新文件（0.1.1）
  安装包：LearningOS-0.1.1-x64-setup.exe（119455137 字节）
  SHA-256：11eaf5cffef86f903773b09d30c001d4d0c7bf73dbc865e8be637f860e70a11d
  下载地址：http://127.0.0.1:5210/desktop/LearningOS-0.1.1-x64-setup.exe
  latest.json：C:\Users\21715\AppData\Local\Temp\lo-updater-e2e\server\desktop\latest.json
```

**实测结论：Tauri 更新插件接受 `latest.json` 里多出的顶层 `size`、`sha256` 字段** —— 0.1.0 测试版读取该文件成功完成检查、下载、安装并重启为 0.1.1，未报解析错误；因此官网下载页与桌面自动更新共用同一个 `latest.json`，不需要单独的 `release.json`，并已同步更新 `docs/design/website.md`「信息架构」一段。

## 端到端桌面实测（真实窗口，隔离环境）

测试环境：临时目录（已删除）；临时测试签名密钥（`.learningos-keys` 之外，已删除）；本机 HTTP 更新端点 `http://127.0.0.1:5210/desktop/latest.json`；测试覆盖配置使用 `dangerousInsecureTransportProtocol: true`（只在临时测试配置，仓库 `tauri.conf.json` 未加）；测试版 `productName = "Learning OS E2E"`、`mainBinaryName = "learning-os-e2e"`，安装到临时目录 `...\lo-updater-e2e\install`，`APPDATA`/`LOCALAPPDATA`/`USERPROFILE`/`WEBVIEW2_USER_DATA_FOLDER` 全指向临时目录，`config.json` 为端口 5191、`LO_GATEWAY_PORT=5190`。全程未启动 / 修改 `E:\Learning OS`；测试后已关闭自己的进程、恢复 `Learning OS` 卸载注册表的安装路径并删除 `Learning OS E2E` 注册表项与临时目录。

实测步骤与截图（`docs/reports/updater/`）：

1. **0.1.0 → 0.1.1 自动检查与更新**
   - 启动 0.1.0，10 秒后右下角出现提示，读取本机 `latest.json`（含 `size`/`sha256`）成功：`01-prompt.png`。
   - 点「查看更新内容」展开说明：`02-notes.png`。
   - 点「现在更新」显示品牌蓝进度条与百分比、操作按钮隐藏：`03-progress.png`。
   - 下载并校验完成后显示「下载完成 / 将关闭并安装，学习数据不受影响。」+「确认安装并重启 / 取消」：`04-confirm.png`。
   - 点「确认安装并重启」后 NSIS 静默安装并自动重启为新进程；`Learning OS E2E` 注册表 `DisplayVersion = 0.1.1`；重启后原 Today 示例文章仍在（测试数据保留），界面称号显示默认 `ice`：`05-after-restart.png`。
   - 设置 → 数据 → 应用更新卡显示「当前版本：0.1.1」，点「检查更新」显示「已是最新」：`06-settings-updated.png`。
2. **签名校验失败**
   - 将 `latest.json` 的 `version` 改为 `0.1.2` 并只改坏 `.sig` 中一个字符；设置里检查到新版本：`07-bad-sig-found.png`。
   - 点「现在更新」下载完成后，界面红色提示「更新文件校验失败，已拒绝安装」+「重试 / 稍后」：`08-bad-signature-rejected.png`（未安装、未重启）。
3. **网络失败**
   - 关闭本机更新服务器后手动点「检查更新」，设置卡显示「暂时连不上更新服务器」：`09-network-fail.png`。
   - 保持服务器断开重启 0.1.1，等待超过 10 秒自动检查：无任何提示 / 弹窗打扰，Today 页正常：`10-auto-check-silent.png`。
4. **稍后、收起与记忆**
   - 恢复有效 `latest.json` 后自动检查再次出现提示：`11-prompt-again.png`。
   - 点提示条右上角收起为透明玻璃圆球：`12-collapsed-ball.png`；重启后提示仍以圆球出现（收起状态记住）：`13-ball-remembered.png`；点圆球展开：`14-ball-expanded.png`。
   - 点「稍后」提示隐藏：`15-later-hidden.png`；再次启动 10 秒后重新出现提示（下次启动再提示）：`16-prompt-next-run.png`。
5. 另外用 0.1.2 测试版（同一份最终代码，仅版本号不同）重拍了下载进度与确认提示截图 `03-progress.png` / `04-confirm.png`，用于确认最终版下载中不再显示操作按钮；未实际安装 0.1.2。

## 需要用户做的事

1. **生成签名密钥（只在你自己电脑的 PowerShell 里执行，DeepSeek 不接触私钥）**：

```powershell
npx tauri signer generate -w "$env:USERPROFILE\.learningos-keys\updater.key"
```

   按提示设置一个密码。私钥保存在仓库外（`%USERPROFILE%\.learningos-keys\`，已被 `.gitignore` 的 `.learningos-keys/` 与 `*.key` 覆盖），**不要提交、不要发给我**。

2. **填公钥**：打开 `%USERPROFILE%\.learningos-keys\updater.key.pub`，把其中的公钥文本整段替换到 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`（当前是占位字符串 `REPLACE_WITH_PUBLIC_KEY_FROM_TAURI_SIGNER_GENERATE`）。公钥不是路径。

3. **确定下载域名**：把 `src-tauri/tauri.conf.json` 的 `plugins.updater.endpoints[0]` 从 `https://download.example.invalid/desktop/latest.json` 改成真实 HTTPS 地址（例如 `https://download.<你的域名>/desktop/latest.json`）。未替换前，release 构建也会因为 `updater_configured` 返回 false 而不检查更新。

4. **打发布包并生成上传文件**（PowerShell，签名密码用上一步的密码）：

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.learningos-keys\updater.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<你的私钥密码>"
npx tauri build --config src-tauri/tauri.release.conf.json
node scripts/release-desktop.mjs --notes "这一版的更新内容（简体中文，几行）"
```

   生成的文件在 `release/desktop/`：
   - `LearningOS-<版本>-x64-setup.exe`
   - `LearningOS-<版本>-x64-setup.exe.sig`
   - `latest.json`

5. **上传到 Cloudflare R2**：把上述三个文件原样上传到 R2 的 `desktop/` 目录，并保证公网地址是 `https://<下载域名>/desktop/latest.json` 与 `https://<下载域名>/desktop/LearningOS-<版本>-x64-setup.exe`（脚本生成 `latest.json` 时从 endpoint 推导下载地址；如 R2 公开域名与 endpoint 域名不同，可用 `--base-url` 指定安装包 URL 的目录）。

## 已知问题 / 注意

- 签名校验失败时，下载已结束但不会安装，也不会重启；可在提示条点「重试」或「稍后」，下次启动会再次提示。
- 更新下载的非校验类失败（例如下载中断）统一显示「更新下载失败，请稍后重试」；检查更新失败显示「暂时连不上更新服务器」。
- `plugins.updater.requireSignedVersion` 未开启（插件默认会校验签名自带版本与 latest.json `version` 一致）；请确保每次 `latest.json` 的 `version` 与安装包签名版本一致（发布脚本从实际 `.sig` 与版本生成，正常流程会自动一致）。
- 测试安装过程中 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Learning OS` 的安装路径曾被测试安装器指向临时目录，已恢复为 `E:\Learning OS`；`Learning OS E2E` 测试项已删除，桌面 / 开始菜单快捷键未被修改（仍指向 `E:\Learning OS\learning-os.exe`）。
