# 任务单：桌面版自动更新（2026-12-18，执行：DeepSeek）

用户 2026-12-18 决定：桌面版要能收到更新，安装包和更新文件都放在 Cloudflare R2，官网下载也从那里拉取。本单交给 DeepSeek 执行，下面列出的新依赖与契约新增均已预先批准。

## 0. 现状

- 桌面版（Tauri 2）只用了 `tauri-plugin-global-shortcut` 和 `tauri-plugin-shell`，没有更新插件，也没有更新地址。前端打包在程序里，程序不会自己检查新版本。
- 浏览器版的「Learning OS 有新版本」提示来自 Service Worker（`src/components/offline.svelte.ts`），只对浏览器版有效，本单不改它。
- 安装包是 NSIS，`installMode: currentUser`，装到用户选的目录（用户本机是 `E:\Learning OS`）。

## 1. 要做到的效果

1. 桌面版启动 10 秒后，在后台检查一次更新；设置里有「启动时检查更新」开关（默认开），以及「检查更新」按钮。
2. 有新版本时，右下角出现一条提示，样式按阅读器左侧「专注 / Aa」悬浮条的透明液态玻璃（`use:liquid` + `glass.css`，所有悬浮窗都照这个做：透明玻璃、可收成圆球、收放状态记住）：「Learning OS 有新版本 0.x.y」+「查看更新内容」+「现在更新」+「稍后」。
   - 「稍后」：本次运行不再提示；下次启动再提示。
   - 「现在更新」：显示下载进度（品牌蓝进度条），下载完后提示「将关闭并安装，学习数据不受影响」，确认后安装并自动重启。
3. 没有新版本、网络失败、签名不对时：手动点「检查更新」才给出结果（「已是最新」/「暂时连不上更新服务器」/「更新文件校验失败，已拒绝安装」）；自动检查失败时不打扰。
4. 不配置更新地址的构建（开发、测试）完全不发起检查。

## 2. 技术方案（已查 Tauri v2 updater 文档）

**依赖（预先批准，只加这四个）**：Rust `tauri-plugin-updater = "2"`、`tauri-plugin-process = "2"`；npm `@tauri-apps/plugin-updater`、`@tauri-apps/plugin-process`（与已装的 `@tauri-apps/api` 同一大版本）。可以改 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`Cargo.lock`。

**配置**

- `src-tauri/tauri.conf.json`：注册插件；`plugins.updater.pubkey` 填公钥内容（不是路径）；`plugins.updater.endpoints` 为 `["https://<下载域名>/desktop/latest.json"]`；`plugins.updater.windows.installMode` 用 `"passive"`。下载域名用户还没定：先用占位 `https://download.example.invalid/desktop/latest.json`，并在报告里写明要替换的位置。
- `bundle.createUpdaterArtifacts: true` 只放在发布用的覆盖配置 `src-tauri/tauri.release.conf.json` 里（`npx tauri build --config src-tauri/tauri.release.conf.json`），这样平时不带私钥的 `npx tauri build` 仍能正常打包。
- `src-tauri/capabilities/` 里给主窗口加 `updater:default` 和 `process:allow-restart`，不加别的权限。
- 更新下载由 Rust 插件完成，不经过页面，所以页面 CSP 不用放开；不要往 `connect-src` 加任何地址。

**签名密钥（安全要求，必须遵守）**

- 私钥由**用户自己**在 PowerShell 里生成，存在仓库外，例如 `npx tauri signer generate -w "$env:USERPROFILE\.learningos-keys\updater.key"`。DeepSeek 不生成、不读取、不复制、不提交正式私钥，也不要求用户把私钥或密码发给你。
- 只有公钥（`.pub` 文件的内容）进仓库配置。报告里写一段给用户的「生成密钥」操作说明。
- 把 `*.key`、`.learningos-keys/` 加进 `.gitignore`。

**发布文件（Cloudflare R2）**

`desktop/` 目录下放三样：`LearningOS-<版本>-x64-setup.exe`、对应的 `.sig`、`latest.json`。`latest.json` 用 Tauri 的静态格式：

```json
{
  "version": "0.2.0",
  "notes": "这一版的更新内容（简体中文，几行）",
  "pub_date": "2026-12-20T10:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<.sig 文件的内容>",
      "url": "https://<下载域名>/desktop/LearningOS-0.2.0-x64-setup.exe"
    }
  }
}
```

官网下载页还要显示大小和 SHA-256。先实测更新插件是否接受 `latest.json` 里多出的字段（例如顶层 `size`、`sha256`）：接受就加在同一个文件里；不接受就另出一个 `desktop/release.json` 给官网读。结论写进报告，并同步改 `docs/design/website.md`「信息架构」一段。

**发布脚本**：`scripts/release-desktop.mjs`，做这几件事：读 `tauri.conf.json` 的版本号 → 找到签名后的安装包和 `.sig` → 算大小和 SHA-256 → 生成 `latest.json`（与 `release.json`，如需要）到 `release/desktop/`。脚本**只生成文件、不上传**；上传到 R2 由用户自己做（或日后另开任务），脚本不读取任何 Cloudflare 凭据。

**界面与契约**

- UI 只从 `src/lib/index.ts` 引入。新增 `src/lib/desktop-update.ts`，并在 `index.ts` 导出（预先批准的契约新增）：
  - `checkDesktopUpdate(): Promise<DesktopUpdate | null>`（非桌面版或未配置地址时直接返回 `null`，不发请求）
  - `installDesktopUpdate(update, onProgress?: (done: number, total: number) => void): Promise<void>`（下载、安装、重启）
  - `types.ts` 新增 `DesktopUpdate { version: string; notes: string; date?: string }`
  - 设置项：`lo.updateCheck`（`'on' | 'off'`，默认 `'on'`）
- 界面：`App.svelte`（提示条）、设置「数据」组里加「应用更新」卡（当前版本、开关、检查按钮）。文案用简体中文。

## 3. 网络规则的例外（用户 2026-12-18 批准）

运行时新增且只新增一个网络出口：桌面版的 Rust 更新插件访问 `plugins.updater.endpoints` 里那一个 R2 地址，以及它返回的安装包地址。只在启动检查（开关打开时）和用户点「检查更新」时发生；下载只在用户点「现在更新」后开始。浏览器版不访问。验收后协调者把这条写进 `AGENTS.md` 的网络例外。

## 4. 测试与验收

- 三项命令全部通过（`npm run check` 0 错误 0 警告、`npm test`、`npm run build` 首屏 gzip 不超过 126.42 kB），新代码要有单元测试（非桌面返回 `null`、开关关闭不检查、`latest.json` 生成脚本）。
- 端到端实测必须在真实桌面窗口里做，不碰用户已安装的 `E:\Learning OS` 和用户数据：
  1. 在临时目录生成一对**测试用**密钥（测完删除），用测试公钥和一个本机端点做一份测试覆盖配置；本机端点如需 http，用插件提供的不安全传输测试选项，且只放在测试配置里。
  2. 构建 0.1.0 测试版安装包，装到临时目录（APPDATA、LOCALAPPDATA、USERPROFILE、WEBVIEW2_USER_DATA_FOLDER 都指向临时目录，config.json 端口 5191，`LO_GATEWAY_PORT=5190`）。
  3. 构建 0.1.1 测试版，用发布脚本生成 `latest.json`，由本机静态服务提供。
  4. 启动 0.1.0：出现提示 → 现在更新 → 进度 → 重启后版本为 0.1.1，测试数据还在。
  5. 把 `.sig` 改坏一个字符，确认拒绝安装并提示校验失败；断开端点，确认自动检查不打扰、手动检查提示连不上。
  6. 截图存到 `docs/reports/updater/`；测完关掉自己起的进程，删除临时目录和测试密钥。
- 报告写 `docs/reports/updater-DeepSeek.md`：做了什么、没做什么和原因、三项命令原样结果、实测步骤与截图、用户要做的事（生成密钥、填公钥、定下载域名、上传 R2）。

## 5. 不做

- 不上传到 Cloudflare，不碰任何 Cloudflare 或云服务凭据。
- 不做 Windows 代码签名证书（SmartScreen 提示另议）。
- 不改浏览器版的 Service Worker 更新机制。
- 不跑 git 命令，不打正式安装包，不装到 `E:\Learning OS`。
