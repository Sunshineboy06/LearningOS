# AI4S 使用助手下载官网二级页面（2026-12-25，ZCode）

按用户要求：在 Learning OS 官网新增一个二级页面，作为「合肥工业大学AI4S使用助手」的下载官网；视觉与 Learning OS 官网保持一致，返回 Learning OS 主站按钮要明显。AI4S 助手的 Windows / macOS 安装包由用户稍后上传 CNB，页面先按清单机制上线。

## 做了什么

### 1. 新增 `/ai4s/` 页面

- `website/ai4s/index.html`（新增）：沿用官网 `website/src/site.css`（Air 天空配色、`tokens.css` / `material.css` / `glass.css`、玻璃面板、胶囊按钮、同一套 header / footer / 备案信息），页面专用样式内联并全部复用官网 CSS 变量。
- 内容结构：
  - 顶栏：品牌 Learning OS + 页内导航（功能 / 下载 / 使用步骤 / 常见问题 / 接入指南）+ **主按钮「返回 Learning OS 主站」**（桌面显示完整文字，≤1040px 显示「返回主站」，移动端始终可见）；移动菜单第一项同样是主色「返回 Learning OS 主站」。
  - 首屏：产品名、主标题「在校外，也能顺畅用上学校 AI4S」、双平台说明、`下载 AI4S 使用助手` 主按钮 + 蓝边强调的 `返回 Learning OS 主站` 按钮；右侧为标注「流程示意」的三步工作流程卡（步骤、状态、`127.0.0.1:8787/v1` 与复制按钮）。
  - 功能亮点 6 卡片：免客户端 VPN/免抓包、后台常驻保活、密钥本机加密（DPAPI / 钥匙串）、标准 OpenAI 兼容接口、与 Learning OS 自动同步、端口自愈只监听 127.0.0.1。
  - 下载区：Windows（10/11 x64 便携 exe）与 macOS（11+，Apple Silicon / Intel 两个 DMG，同时兼容单个 `macos-universal` 通用版）两张大卡片；读取同源 `./latest.json` 显示版本、发布日期、大小、SHA-256 与下载按钮；清单未填 URL 时按钮禁用并显示「即将开放下载」。
  - 使用步骤 3 步、Learning OS × AI4S 引导面板（再次突出「返回 Learning OS 主站」大按钮 + 「查看校友接入指南」→ `/hfut/`）、常见问题（账号安全、取密钥、WebVPN 过期、端口顺延、macOS 未公证 `xattr -cr`、Windows SmartScreen）。
  - 页脚沿用官网页脚结构与 ICP / 公安备案，页脚顶部大按钮改为「返回 Learning OS 主站」。

### 2. 静态资源与配置

- `website/public/images/ai4s-helper-logo.png`（新增）：从本机 `hfut-ai-proxy/src-tauri/icons/icon.png` 复制的 256×256 助手图标。
- `website/public/ai4s/latest.json`（新增）：下载清单模板（`version` / `pub_date` / `release_url` / `platforms.{windows-x64,macos-arm64,macos-x64}`，当前 URL 为空，等待安装包上传后回填）。
- `website/vite.config.ts`：`rollupOptions.input` 增加 `ai4s: resolve(root, 'ai4s/index.html')`（保留工作区已有的 `hfut` 入口）。
- `website/public/sitemap.xml`：新增 `https://learningos2026.xyz/ai4s/`。
- 页面带 canonical / description / OG / Twitter / SoftwareApplication JSON-LD。

### 3. 部署

- `npm run website:build` 成功（产品代码未改，仅官网静态站）。
- 构建产物部署到 ECS 新发布目录 `/srv/learningos-site/releases/20261225-202449`，`/srv/learningos-site/current` 软链已切换；`nginx -t` 通过并 `systemctl reload nginx`；上一版 `20261225-081037` 保留可回滚。
- 本次构建同时包含工作区中已有的 `website/hfut/index.html`，因此 `/hfut/` 也随本次发布上线（该文件非本次修改，仅随站点构建发布）。

## 验证结果

### 本地（vite preview 5195 + 无头 Chromium CDP）

- 1440 / 375 两个宽度：`scrollWidth === innerWidth`（无横向溢出）；0 个控制台错误；0 个外部请求（全部同源）。
- 顶栏返回主站按钮：1440 下 201×38 主色胶囊「返回 Learning OS 主站」；375 下 98×34「返回主站」常驻可见；全页 `a[href="/"]` 7 处（顶栏、首屏、callout、页脚、移动菜单、品牌等）。
- 375 移动菜单点击可展开（`is-menu-open`，面板 `display:flex`），面板含返回主站入口。
- 复制按钮点击后显示「已复制」并带上 `data-copied`。
- 用临时 mock 清单测试：
  - `windows-x64` + `macos-arm64` + `macos-x64`：三个按钮启用并指向 CNB URL，版本 `1.1.0`、日期、大小、SHA-256 正常显示，状态变为「已读取最新版本信息。」，CNB 全部版本链接显示。
  - `windows-x64` + `macos-universal`：显示通用版行、隐藏两个分架构行，按钮为「下载通用版 .dmg」。
- 测试后重新构建恢复空清单模板。

### 线上（https://learningos2026.xyz）

- HTTP 状态：`/ai4s/` 200、`/ai4s/latest.json` 200、`/images/ai4s-helper-logo.png` 200、`/hfut/` 200、`/` 200、`/download/` 200；`/desktop/latest.json` 仍返回 `319.1.1`；`sitemap.xml` 含 `/ai4s/`。
- 线上无头 Chromium 实测（`--no-proxy-server`）：
  - 1440：9 个请求全部同源、0 外部、0 失败、0 控制台错误、无横向溢出；标题为「AI4S 使用助手下载 — 合肥工业大学AI4S使用助手（Windows / macOS）」。
  - 375：8 个请求全部同源、0 外部、0 失败、0 控制台错误、无横向溢出；顶栏「返回主站」可见。
  - 页面当前状态为「Windows 与 macOS 安装包即将上传，稍后开放下载；可以先看看下方的使用步骤。」（符合尚未上传安装包的现状）。
- 未运行 `npm run check` / `npm test` / `npm run build`：本次只改官网静态文件，没有改应用 `src/**`、`src-tauri/**` 或应用契约；官网 `npm run website:build` 已通过。

## 未做 / 待办

- **未上传 AI4S 助手安装包、未创建 CNB 仓库**：用户说 Windows / macOS 版稍后上传。
- **CNB 仓库建议（回答用户）**：建议新建独立 CNB 仓库 `sunshineboy06/ai4s-helper-release`，不要塞进现有 `sunshineboy06/learningos-release`。原因：
  1. `learningos-release` 的 Release / README / `latest.json` 都围绕 Learning OS 版本（当前 `v319.1.1`）；AI4S 助手有自己的版本节奏（当前 `1.1.0`）与 Windows + macOS 多产物，混放会打乱 Release 列表与 latest 语义，也容易误覆盖 Learning OS 附件。
  2. 独立仓库便于单独写 README、发布说明和后续更新检查；页面只需读取自建清单。
  3. 若完全复用旧仓库，技术上可用独立 tag（如 `ai4s-v1.1.0`）放附件，但不推荐。
- **建议上传约定**：
  - Tag：`v1.1.0`（与助手版本一致；如版本变化同步改清单）。
  - 文件名（ASCII，避免 URL 编码）：`AI4SHelper-1.1.0-Windows-x64.exe`、`AI4SHelper-1.1.0-macOS-arm64.dmg`、`AI4SHelper-1.1.0-macOS-x64.dmg`；若只上传一个通用 DMG，命名 `AI4SHelper-1.1.0-macOS-universal.dmg`，清单用 `macos-universal` 字段即可，页面会自动只显示通用版。
  - 上传后把 CNB 下载链接（或文件路径）发给 ZCode：填写 `website/public/ai4s/latest.json` 的 `version` / `pub_date` / `release_url` / `platforms.*.{url,size,sha256}`，重新构建并部署即可让页面按钮变成可下载。也可以在 CNB 上传后由 ZCode 计算 size 与 SHA-256 回填。
- 未在 Learning OS 主站首页/导航新加入口，也未修改 `website/hfut/index.html`（避免影响其他窗口正在处理的助手相关改动）；如需在 `/hfut/` 指南页里加「下载 AI4S 使用助手」入口可后续再加。

## 回滚

```bash
ln -sfn /srv/learningos-site/releases/20261225-081037 /srv/learningos-site/current
```

Nginx `root /srv/learningos-site/current` 直接按软链读取，无需改配置；如需强制刷新可 `systemctl reload nginx`。新目录保留即可。
