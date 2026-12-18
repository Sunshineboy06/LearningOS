# 官网（Round 3，DeepSeek）报告

日期：2026-12-18

> **2026-12-18 部署后记（按用户指示上线）**：官网已部署到 ECS `https://learningos2026.xyz/`，下载配置已改为生产地址 `https://learningos2026.xyz/desktop`（Nginx 同源代理 R2 的 `latest.json`）；Learning OS 0.1.0 Windows 安装包已上传 Cloudflare R2 公开桶 `learningos-release`（`releases/LearningOS-0.1.0-x64-setup.exe`）。下文「没做什么」与「需要用户决定或配置的事」中关于未部署、占位地址的描述是站点实现阶段的状态；最新部署、公网核验与回滚方法见 `docs/reports/deploy-DeepSeek.md`。桌面自动更新仍未启用（未生成正式签名私钥，更新公钥与 endpoint 仍为占位）。

## 做了什么

### 1. 示意图（已获用户确认）

`docs/design/mockups/website-hero.html` 按用户多轮补充重写为最终确认稿，用户回复「可以」后进入站点实现：

- 版式照搬 `https://www.solidroad.com/`：固定透明→实底导航、左文右真实界面截图首屏、蓝色路线 SVG、底部短承诺 marquee、第 2 屏左图右选项卡；后续区块沿用同一节奏。
- 颜色与背景全部用 Learning OS 应用方案：直接引用应用的 `tokens.css` / `material.css` / `glass.css` 变量与材质（paper、淡蓝渐变天光、`--primary` 深天蓝、`--color-cyan` 品牌蓝、白色磨砂玻璃）。
- 字体与旧版官网一致：标题/正文衬线栈 `Source Serif 4, Charter, Georgia, Songti SC, Noto Serif SC, Source Han Serif SC, SimSun, serif`，界面字体栈 `Inter, ui-sans-serif, system-ui, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif`。
- 截图全部使用当前版本应用实拍；演示称呼改为「小雨」；**不演示深色模式**；首页天空固定为用户指定的默认中间那张「晴昼」（`air-sky-day`），不是日出。
- 首页「今天」模块补全了考试、待复习、本周任务、继续阅读等演示数据；标题提供 A/B/C 三个候选；浏览时有文字出现与移动动画；手机版重新调整间距和断行；移动端上下滚动改为液态玻璃滑块。
- `docs/design/website.md` 同步更新了安装包与 `latest.json` 说明：实测 updater 接受 `latest.json` 顶层额外 `size`、`sha256` 字段，桌面更新与官网下载页共用同一个 `latest.json`，不再另出 `release.json`。

### 2. 官网站点（`website/**`）

纯静态多页 Vite 站点，独立配置，不影响应用构建：

- `website/vite.config.ts`：`root=website`、`base:'/'`、多页输入 `index.html` / `download/index.html` / `privacy/index.html` / `changelog/index.html`，输出 `website/dist/`；开发/预览端口 5185。
- `website/src/config.js`：站点可配置常量（`downloadBaseUrl`、`githubUrl`、`githubReleasesUrl`）。当前 `downloadBaseUrl` 为占位 `https://download.example.invalid/desktop`。
- `website/src/site.css`：`@import '../../src/styles/tokens.css' / material.css / glass.css`，不另起一套颜色/圆角；只写官网版式；使用旧官网字体栈；全站固定 `<html data-theme="light">`，系统深色偏好不会把站点切成深色。
- `website/src/site.js`：直接 `import { liquid } from '../../src/components/glass/liquid'`，用于手机端液态玻璃滚动滑块；另含导航实底切换、移动菜单、IntersectionObserver 滚动进入动画、首页三组截图的 tab 切换、下载页读取 `latest.json`、页脚年份。
- 页面：
  - `/`（`website/index.html`）：首屏（晴昼天空 `/images/air-sky-day.webp` + 实拍 `today-light-1440.webp`、主标题默认 A「把散落的学习，安静地收在一起」、下载与看源码 CTA、marquee）；第 2 屏三选项卡（今天/阅读器/课程，真实 WebP 截图 + 浮动标签）；「今天读的外刊，明天拿来听，下周拿来写。」5 步 journey；AI 问答示意（D2 风格：「这一步为什么能交换极限与积分？」+ 出处 + 存进知识库/标记没懂）；本地优先全幅面板 + 3 条承诺；收尾「推开门，开始学。」；页脚「学进去。用出来。」、栏目、GitHub/Issues 链接、备案号。
  - `/download/`（`website/download/index.html`）：下载主卡片（版本/日期/大小/SHA-256 元数据槽位、主下载按钮、状态行）；GitHub Releases 备用；系统要求；三步安装；`#source` 从源码运行命令。
  - `/privacy/`（`website/privacy/index.html`）：本地数据存放、AI 发送范围、模型包来源、桌面更新来源、导出与删除、可选账号同步、GitHub Issues 联系方式。
  - `/changelog/`（`website/changelog/index.html`）：版本表（`2026-12-18 · 0.1.0 · 公开测试版：英语阅读与课程学习两条主线、足迹与备考，桌面版自动更新与官网下载。`）。
- 下载页占位逻辑：`downloadBaseUrl` 未配置（或仍为 `example.invalid`）时**不发任何请求**，按钮禁用并显示「下载通道准备中」，状态提示「下载服务正在准备中…」；配置为真实 `http(s)` 地址后读取 `${base}/latest.json`，填入版本、日期、大小、SHA-256，并把主按钮与备用按钮指向 `platforms['windows-x86_64'].url`（缺失时回退 `${base}/LearningOS-${version}-x64-setup.exe`）。用本机静态测试源并带 `Access-Control-Allow-Origin: *` 实测过配置态可正确读取；测试后已还原占位地址并重新构建。
- 移动端液态玻璃滚动滑块：`<=900px` 隐藏原生整列滚动条（`scrollbar-gutter:auto`、`scrollbar-width:none`、`::-webkit-scrollbar{display:none}`），由 `liquid()` 创建/驱动的 `.scroll-thumb.lg` 固定右侧：滚动时显示、停止 1.1s 后淡出、可按住拖动滚动、按文档高度与视口比例计算当前位置与长度；`prefers-reduced-transparency: reduce` 下退为实色。截图中右侧滑块即该组件。
- 无障碍与动效：
  - `:focus-visible` 2px 品牌蓝描边、间隔 2px。
  - 小字颜色全部用 `--ink-2`（此前 `--ink-3` 在浅底上实测 3.91:1，不达 4.5:1，已全部替换；`--ink-2` 实测 6.78:1）。
  - 截图均有中文 `alt`；公安图标 `alt="" aria-hidden="true"`（链接文本已含备案号）。
  - `prefers-reduced-motion: reduce` 关闭首屏入场、marquee、reveal、tab 图片进入动画并让内容直接可见；`prefers-reduced-transparency: reduce` 将页头、菜单、面板、截图卡、AI 卡、浮动标签、承诺卡、滚动滑块全部退为实色并去掉 `backdrop-filter`。已用 CDP `Emulation.setEmulatedMedia` 实测，记录在 `docs/reports/website/a11y-check.json`。
- 页脚备案公示（按用户追加要求，四个页面一致）：
  - ICP：`赣ICP备2026025570号-1` → `https://beian.miit.gov.cn/`
  - 公安：`皖公网安备34019102001581号` → `https://beian.mps.gov.cn/#/query/webSearch?code=34019102001581`，带公安备案图标；图标从旧官网 `/static/psb-beian.png` 下载到本站 `website/public/images/psb-beian.png`（18×20 PNG，1403 字节），同域加载，避免给页面引入外链请求；新窗口打开带 `rel="noopener"`。手机端两条备案信息分两行显示。
- 图片资源：截图用 sharp 压为 WebP（`website/public/screenshots/*-{1440,375}.webp`，约 16–68 KB/张），PNG 原图已删；天空图 WebP `website/public/images/air-sky-day.webp`（19.3 KB）；favicon `website/public/favicon.svg`。
- `package.json` 只新增预先批准的两个脚本：`"website:dev": "vite --config website/vite.config.ts"`、`"website:build": "vite build --config website/vite.config.ts"`；未安装任何新依赖。
- `.gitignore` 新增 `*.key`、`.learningos-keys/`、`website/dist/`。

### 3. 同日追加的软件侧要求

- 默认称呼改为 `ice`：`src/components/greeting.ts` 新增 `DEFAULT_NICKNAME = 'ice'`，未设置或留空时显示 `ice`；`src/components/greeting.test.ts` 补充默认称呼测试。
- 设置页「怎么称呼你」输入框下补充说明「初始默认称呼是 ice；想换名字直接改这里，留空会恢复为 ice，首页问候会跟着更新。」，placeholder 改为「默认：ice」。
- 官网演示称呼为「小雨」。

## 没做什么和原因

- **站点实现阶段没有部署上线、没有买域名、没有上传 Cloudflare R2、没有读取或写入任何 Cloudflare/云服务凭据**：按当时任务单第 4 节，这些由用户完成；`website/src/config.js` 的 `downloadBaseUrl` 当时为占位地址，下载页按钮为禁用态「下载通道准备中」。（2026-12-18 后续已按用户新指示完成上线与 R2 发布，见顶部部署后记与 `docs/reports/deploy-DeepSeek.md`。）
- **没有做在线试用入口**：任务单写明「是否提供在线试用未定：先不做」。
- **没有做深色模式**：用户明确要求「不演示深色模式」；全站固定浅色晴昼，所有页面 `data-theme="light"`。
- **没有做原设计书早期草稿里的 8 屏结构、云层漂移与第 3 屏漂浮单词**：用户改为按 solidroad 版式并确认了最终示意图；实际首页为确认稿的 6 个主区块 + 页脚。
- **没有 Safari 实机测试**：当前为 Windows 环境，无 Safari；玻璃/backdrop 的降级规则（reduced-transparency、无 backdrop 时实色）已写，但未在 Safari 上实测。
- **没有修改应用界面代码 `src/**` 用于官网**：官网直接复用 `tokens.css`、`material.css`、`glass.css` 与 `liquid.ts`，未提应用改动请求。
- **没有打正式安装包、没有生成/读取正式签名私钥、没有运行任何 git 命令**。
- 说明：自动更新的所有实现与 E2E 实测结果在 `docs/reports/updater-DeepSeek.md`，本报告不重复。

## 三项应用命令原样结果

1. `npm run check`：

```
> learningos-next@0.1.0 check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings

Loading svelte-check in workspace: c:\Users\21715\Desktop\learningosNext
Getting Svelte diagnostics...

svelte-check found 0 errors and 0 warnings
```

2. `npm test`：

```
 Test Files  95 passed (95)
      Tests  821 passed (821)
   Start at  05:30:51
   Duration  11.28s
```

3. `npm run build`：

```
dist/assets/index-DBJq8tQ0.css    61.26 kB │ gzip: 12.63 kB
dist/assets/index-1kd9nC39.js    373.36 kB │ gzip: 124.95 kB
✓ built in 6.07s
```

首屏入口 JS gzip **124.95 kB**，低于 126.42 kB 上限；官网文件不影响应用构建产物。

官网构建 `npm run website:build`（最终一次）：

```
dist/changelog/index.html     6.00 kB │ gzip:  2.12 kB
dist/download/index.html      9.39 kB │ gzip:  3.36 kB
dist/privacy/index.html      10.36 kB │ gzip:  4.12 kB
dist/index.html              18.63 kB │ gzip:  5.30 kB
dist/assets/site-BHtBWyQB.css 46.00 kB │ gzip: 10.31 kB
dist/assets/site-BXUPlmEx.js  11.75 kB │ gzip:  4.90 kB
✓ built in 176ms
```

## 官网验收结果

### 首屏体积与网络

- 首屏核心资源约 **67 KB**（HTML gzip 5.30 kB + CSS gzip 10.31 kB + JS gzip 4.90 kB + 晴昼天空 WebP 19.3 KB + 今天截图 WebP 28.9 KB），远低于 400 KB 上限。
- Chrome headless CDP 抓包（最终构建，记录在 `docs/reports/website/network-requests.json`）：
  - `/`：9 个请求，全部同源 200，**0 个外部请求**（文档、JS、CSS、favicon、晴昼天空、今天截图、下一屏阅读器截图预加载、公安图标）。
  - `/download/`、`/privacy/`、`/changelog/`：各 5 个请求，全部同源 200，**0 个外部请求**。
  - 即使把预加载的阅读器截图、favicon、公安图标都算上，整页总流量约 143,275 字节（139.9 KiB），仍远低于 400 KB。
- 抓包之外，四页均无 Google Fonts、无 CDN、无统计脚本；外链只在用户点击（GitHub / Releases / 备案查询页）后打开。

### 响应式与布局

- Chrome 1440×900 与 375×812 逐页截图检查（截图见下）。
- 375 宽度四页无横向溢出（`docs/reports/website/overflow-check.json`：`innerWidth = scrollWidth = body.scrollWidth = 375`）。
- 手机端隐藏原生滚动条，右侧显示液态玻璃滑块；导航滚动 16px 后变实底；页脚备案两行排列；移动端导航显示短标签「下载」。

### 对比图与截图

并排对比图（在 `docs/reports/website/`）：

- `compare-hero-vs-app-home.png`：官网首屏 vs 应用首页
- `compare-feature-vs-app-reader.png`：官网第 2 屏 vs 应用阅读器
- `compare-mobile-hero.png`、`compare-mobile-feature.png`：手机宽度对比

逐页截图（全部在最终构建后重拍；`docs/reports/website/`）：

- 1440：`home-1440-hero.png`、`home-1440-features.png`、`home-1440-journey.png`、`home-1440-ai.png`、`home-1440-local.png`、`home-1440-closing.png`、`home-1440-footer.png`、`download-1440.png`、`privacy-1440.png`、`changelog-1440.png`
- 375：`home-375-hero.png`、`home-375-features.png`、`home-375-ai.png`、`home-375-local.png`、`home-375-closing.png`、`home-375-footer.png`、`download-375.png`、`privacy-375.png`、`changelog-375.png`
- 验收记录：`network-requests.json`、`overflow-check.json`、`a11y-check.json`

> 对比图只取首屏与第 2 屏，不含页脚文字，因此仍沿用页脚备案改动前的截图；其余逐页截图已包含最新页脚与公安图标。

### 需要用户决定或配置的事

1. **下载域名**：编辑 `website/src/config.js` 的 `downloadBaseUrl`，指向放置 `latest.json` 与 `LearningOS-<版本>-x64-setup.exe` 的目录（例如 R2 自定义域名下的 `/desktop`）。若下载域名与官网不同源，需要在 R2 配置 CORS：允许官网来源 `GET`/`HEAD` 读取 `latest.json`（至少 `latest.json`；安装包可直接跳转下载，若也要 fetch 则一并允许）。配置后重新 `npm run website:build` 并部署 `website/dist/`。
2. **部署**：把 `website/dist/` 上传到静态托管；页面链接使用 `/download/`、`/privacy/`、`/changelog/` 带尾斜杠，托管需支持目录 `index.html`；无需 SPA 重写。全站为静态文件，无服务端逻辑。
3. **桌面更新侧**：仍按 `docs/reports/updater-DeepSeek.md` 的待办：生成正式签名密钥并填公钥、把 `src-tauri/tauri.conf.json` 的 `endpoints` 改为真实 `latest.json` 地址；`scripts/release-desktop.mjs` 生成的 `latest.json` 同时供桌面更新与官网下载页使用。
4. **GitHub Releases**：下载页备用按钮指向 `https://github.com/Sunshineboy06/LearningOS/releases`，目前仓库还没有正式 Release 时需要用户发布。
5. **备案号与域名**：按用户要求沿用旧官网的 `赣ICP备2026025570号-1` 与 `皖公网安备34019102001581号` 及官方查询链接和公安图标；若新官网绑定的是新域名，请确认该域名的备案接入与公安备案是否需要同步变更，再上线。
6. **首屏主标题**：当前采用候选 A「把散落的学习，安静地收在一起」；如需换成 B/C，改 `website/index.html` 的 H1 即可（B/C 文案见 `docs/design/mockups/website-hero.html`）。

## 已知问题

- 下载页已上线并从生产同源 `/desktop/latest.json` 读取 Cloudflare R2 清单（显示 319.0.0 / 114.0 MB / SHA-256 并启用下载按钮；初版实现阶段曾为占位态）。本地 `website:dev` 预览使用生产配置时因跨域头限制会读取失败，部署到 `learningos2026.xyz` 后同源正常；详见 `docs/reports/deploy-DeepSeek.md`。
- 未在 Safari 实机验证；`liquid.ts` 的玻璃滑块依赖应用内同一实现，建议上线前在真实 Safari / iOS 上走一遍（生产站现已上线，可随时补测）。
- 手机端滚动滑块只在滚动时出现约 1.1s，截图中出现在右侧是刚滚动后的状态；触屏上可直接拖动滑块，也可正常手势滚动。
- 公安备案图标取自旧官网静态文件 `/static/psb-beian.png` 并已落到本站 `website/public/images/psb-beian.png`；若公安机关更新图标样式，只需替换该文件。
- 官网固定浅色，不跟随系统深色；这是按用户要求「不演示深色模式」的有意行为。

## 首页文案修订审核与上线

### 审核方式

- `website/index.html` 目前在 git 中仍是未跟踪文件（`git status --short` 显示 `?? website/index.html`），因此直接 `git diff website/index.html` 没有输出；改为抓取当前线上旧版 HTML（`/srv/learningos-site/releases/20261218-055734` 对应的公网页面）与本地新版逐条 diff，并通读全部改动。
- 对照 `src/**` 实际实现核实每条说法；只修改 `website/index.html`、`website/privacy/index.html`、`website/src/site.css`，未改应用代码。

### 逐条核实与修改

| 原句 | 核实结果 | 处理 |
| --- | --- | --- |
| 下次在别的文章里遇到，它会被轻轻标出来。 | **一致**。`ReaderView.svelte` 的 `refreshSavedHighlights()` 用 `savedForms()`（词头 + 词形）匹配全文，通过 `::highlight(lo-saved)` 以 2px `--brass` 下划线标出；Tauri WebView2 / Chrome 支持 CSS Custom Highlight API。 | 保留原句。 |
| 课件、板书照片、录音转写和课上的提问，都收在同一讲里。没听懂的地方先标一下，课后接着问。 | **一致**。`LessonView.svelte` 素材上传接受 `image/*` 并归为 `board`/`photo`，界面文案就是「把板书照片、录音…拖到这里」「还没有板书照片」；录音、转写、课件与课中提问、标记都挂在同一讲。 | 保留（补充避免难看的断行）。 |
| 之后在「足迹」里接着解决。 | **不够具体**。`setAnswerNotUnderstood()` 把对应问题置为 `status='open'`、记 `stuckAt`，并归为知识卡点；足迹「我的所有问题」里显示「待验证」，可回去重看，也能点「懂了」「能独立做对了」「还没懂」。 | 改为：「它会以「待验证」出现在「足迹」的问题列表里，等你弄懂了再标成「懂了」或「能独立做对了」。」 |
| 每个文件都会校验。 | **基本属实，但对象和方式应说清**。`server/packs.json` 每个模型文件固定 `size` 与 `hash`；`server/models.mjs` 与浏览器 `packs.ts` 对 64 位哈希做 SHA-256、对 40 位哈希做 Git blob SHA-1 校验，大小或哈希不符即失败。 | 首页改为「每个模型文件都会校验大小和哈希」；隐私页同步改为「每个模型文件都按固定版本、文件大小与哈希（SHA-256 或 Git blob SHA-1）校验」。 |
| 桌面版默认存在「文档 / LearningOS-Data」。 | **一致**。Rust `default_data_dir()` 默认 `%USERPROFILE%\Documents\LearningOS-Data`，可通过 `config.json` 改目录；仅「存在」措辞略生硬。同句「可以导出完整备份」：导出默认只含文字与识别结果（`exportIncludeBlobs` 默认 `false`），勾选后才带原件；笔记 Markdown 导出（`exportKnowledgeMarkdown`）存在。 | 改为「桌面版默认保存在『文档 / LearningOS-Data』；可以导出 JSON 备份（可选带上原件），笔记也能导出成 Markdown。」 |
| 免费。 | **一致**。软件本身免费开源，没有付费或订阅；AI 需要用户自己的账号或 API Key，前文和隐私页均已写明，没有宣称免费使用 AI。 | 保留「免费 · 开源」。 |

除上述重点句外，审核还修正了协调者改动中的三处不准确表述：

1. **AI 引用出处**：原句「回答会注明来自哪份资料的哪一页」过满——只有结合资料回答且检索到片段时才有引用；阅读侧标签是「第 N 页 · 第 M 段」（当前文章内，不重复资料名），课程侧是「课程名 · 讲标题 · 课堂笔记 / 板书 N / 转写」，自由问答没有引用；阅读侧点击跳页/段，课程侧跳回原文或那一讲。改为「结合资料回答时，会附上引用出处：阅读里标到页码和段落，课程里标到对应的课堂笔记、板书或转写，点一下就能跳回原文或那一讲核对。」
2. **三个回答按钮的撤销**：原句「点错了也能撤销」不准确——三者都在本地执行、不额外调用 AI，但只有「标记为没懂」再点一下能撤销（按钮变为「已标记没懂 · 撤销」）；「转成复习卡」会变成「已加入复习队列」，「存进知识库」会变成「已存入 · 查看」，界面没有直接撤销按钮。改为「这三个按钮都不会再调用 AI；「标记为没懂」再点一下就能撤销。」隐私页同步修正。
3. **本地优先里的绝对化表述**：原句「你不问，就没有任何内容离开电脑」「相关的几段内容才会发…」不够准确——安装模型包会联网下载文件，开启可选账号同步会上传同步数据，主动提问时还可能附带图片或已启用的学习记忆。改为与隐私页一致：本地简介写明「问题、相关的资料片段、图片或已启用的学习记忆」；提示 02 增加「不开启账号同步，其他内容都留在本机」。

其余改动核对无问题并保留：首屏副标题、marquee 标签（生词带原句、一讲一页课堂、到期提醒复习、期末一份清单、断网也能用、随时导出、开源）、feature 标题、课程/今天 tab、五步流程（精听阶梯实际含盲听/英文字幕/双语对照/逐句精听/跟读复述）；AI 示例改为一致收敛论证（`∫|f_n − f| ≤ (b − a)·sup|f_n − f| → 0`，逐点收敛不保证），数学上正确。

### 1440 / 375 断行与溢出

- `website/src/site.css` 新增官网专用 `.nw { white-space: nowrap; }`，并对文案块加 `text-wrap: pretty`；把容易拦腰截断的词组用 `.nw` 包住：备考/电脑、原句/收进词本/轻轻标出来、同一讲/没听懂/课后接着问、打开首页/到了期末/收拢成一份考前清单、精听/练习题、引用出处/页码和段落/课堂笔记/跳回原文/API Key、转成复习卡/存进知识库/没懂/「待验证」/「足迹」/「懂了」/「能独立做对了」/「标记为没懂」、资料片段/学习记忆/发给你选的模型、文档目录/JSON 备份/原件/导出成 Markdown/账号同步/模型文件/都会校验大小和哈希/不联网。
- AI 示例中的公式把 `(b − a) · sup|f_n − f|` 设为 nowrap，避免拆开括号或 `sup` 表达式。
- 修复样式优先级：原有 `.promise span { display: block }` 与 `text-wrap: pretty` 会覆盖嵌套 `.nw` 的换行设置，已把文案选择器改为 `.promise > span` 并保留 `.promise span.nw { display: inline; }`。
- 无头 Chrome 在 1440×900 与 375×812 下逐屏复测（含三个 tab 分别展开）：
  - 375：所有检查块 `innerWidth = scrollWidth = bodyScrollWidth = 375`，0 个越界元素；
  - 1440：无横向溢出；检测到的越界元素仅为首屏 marquee 滚动文字（受 hero `overflow: hidden` 裁剪，属设计内）。
  - 记录：`docs/reports/website/copy-layout-check.json`；截图：`copy-1440-*.png`（9 张）、`copy-375-*.png`（9 张）。

### 构建与部署

- `npm run website:build`（最终）：
  - `dist/index.html` 20.05 kB（gzip 5.69 kB），`dist/privacy/index.html` 10.44 kB（gzip 4.16 kB）
  - `dist/assets/site-CfMIUGbs.css` 46.16 kB（gzip 10.36 kB）
  - `dist/assets/site-YgX0rar5.js` 11.75 kB（gzip 4.90 kB）
- 按 `docs/reports/deploy-DeepSeek.md` 第 4 节方式部署：新 release 目录 `/srv/learningos-site/releases/20261218-061348`，`current` 软链由 `20261218-055734` 切到新目录；上一版目录保留用于回滚；Nginx 配置未改动。
- 回滚方法：`ln -sfn /srv/learningos-site/releases/20261218-055734 /srv/learningos-site/current`（静态根按请求解析软链，无需 reload）。

### 公网核验

无头 Chrome 访问生产站，记录在 `docs/reports/website/prod-check-copy.json`（截图 `prod-home-copy-1440.png`、`prod-home-copy-375.png`、`prod-download-copy-1440.png`）：

- 首页 `https://learningos2026.xyz/`：新文案全部生效（首屏副标题、引用出处句、待验证/足迹句、标记撤销句、模型校验句、免费·开源等检查均为 true）；线上资源为 `site-YgX0rar5.js` / `site-CfMIUGbs.css`；0 个外部请求、0 个非 200 响应；1440 无横向溢出，375 `innerWidth = scrollWidth = bodyScrollWidth = 375`。
- 下载页 `https://learningos2026.xyz/download/`：仍能通过同源 `/desktop/latest.json` 读取清单，状态「已读取最新版本信息。」，版本 `319.0.0`、`114.0 MB`、SHA-256 `d27f7155…91be`，按钮启用并指向 R2 安装包；0 个外部请求、0 个非 200。
- 隐私页 `https://learningos2026.xyz/privacy/` 的两处同步修正也已生效，0 个外部请求。
- 本次未运行 git 提交类命令，未改 `src/**`、Nginx、R2 或 `latest.json`。

## 首页按愿景校正：审核与上线

依据 `docs/tasks/website.md` 第 6 节：本轮不重做布局与文案定位，只核实协调者按 `docs/design/vision.md` 改写后的官网内容与应用实际是否一致、检查 1440 / 980 / 375 排版与选项卡对应关系，然后构建、部署并核验。

### 审核方式

- 用 `git diff -- website` 逐条阅读协调者对 `website/index.html`、`website/src/site.css`、`website/src/site.js` 的改动，并对照 `src/**` 实现核实每条新说法；未改动定位，仍保留「课程 · 英语 · 今天 + 备考 + 足迹」五空间叙事。

### 重点核对的说法

| 说法 | 核实结果 | 处理 |
| --- | --- | --- |
| 课上……标一处「回头再看」 | **一致**。`LessonView.svelte` 的 `MARK_KINDS` 包含 `revisit`（「回头再看」）、`confused`（「没听懂」）、`important`（「老师强调」）；`createLessonMark` 把标记归到当前讲，页面原文也有「先记一笔『回头再看』，不打断听课」。 | 保留。 |
| 公式还能对着原图校对 | **一致**。课堂页的「板书对照」把原始板书图片（`boardUrl`）与识别/整理后的 Markdown 并排显示，低置信度片段有高亮提示；`SafeMarkdown` 预览渲染公式，可编辑、保存修改并标记核对无误；图片在 `lessons-store` 中按 `board`/`photo` 入库。 | 保留。 |
| 生成口语提示词，去 ChatGPT 或 Gemini 里开口练 | **一致**。`SpeakingPane.svelte` 通过 `buildSpeakingPrompt` 生成口语练习提示词；`TARGETS` 含 `chatgpt`（`https://chatgpt.com/`）和 `gemini`（`https://gemini.google.com/`），可打开对应站点练习。 | 保留。 |
| 考试临近，才把冲刺要做的事摆到眼前 | **一致**。`TodayView.svelte` 仅在 `exam.days >= 0 && exam.days <= 14` 时把「继续备考」放进「接着来」的动作列表；`today-store.ts` 的 `suggestion` 同样只在 `daysLeft <= 14` 切到 `sprint`，平时只显示到期复习 / 待整理课堂等冷静建议。 | 保留。 |
| 完整复习讲义……可存为 PDF | **一致**。`ExamPrepView.svelte` 的「完整复习讲义」（`review_pdf`）提供「打印 / 存为 PDF」按钮，`printSheet()` 打开可打印页面由系统打印对话框另存 PDF。 | 考试示意中「按章节排好，可存为 PDF」改为「按章节排好，可打印 / 存为 PDF」，与实际入口一致。 |
| 学习记忆……可以修改、删除或关掉 | **一致**。`MemoriesPane.svelte` 支持「编辑」保存（`updateMemory`）、删除（`deleteMemory` 移入回收站 30 天，二次确认）、顶部 `GlassSwitch` 总开关（`setMemoryEnabled`）；另有停用/锁定/确认候选。 | 保留。 |

### 审核中另行修正的不准确之处

1. **第 2 屏「今天」选项卡**：原文「打开就回到上次的现场：读到哪一页、哪一讲还没看完、哪些词该复习了」。实际 `TodayView.svelte` 的「接着来」只有：继续阅读（文章 + 页码）、待复习 N 项（生词 + 闪卡）、本周任务、最近待验证的问题，以及考试 14 天内才出现的继续备考；**没有「哪一讲还没看完」入口**。改为「打开就接上上次的进度：读到哪一页、有多少词和卡片到期、这周还剩什么任务。平时它说得很少；考试临近，才把冲刺要做的事摆到眼前。」
2. **备考屏文案**：原文「新建一场考试，勾上要考的那几讲」。实际快速新建弹窗 `QuickExamForm.svelte` 只选课程，课堂勾选在考试的「范围内课堂」编辑表单里（「不选就是所选课程的全部课堂」）。改为「新建一场考试，在范围里勾上要考的那几讲」。
3. **本地优先 01**：原文「默认存在『文档 / LearningOS-Data』」漏了「桌面版」限定；浏览器版本存在浏览器存储中，不是该目录。改为「桌面版默认存在『文档 / LearningOS-Data』」。
4. **本地优先 02**：「只有你主动提问时，相关内容才会发给你选的模型」偏窄：翻译、写作批改等也是用户主动用 AI 时发送内容（隐私页列明）。改为「只有你主动用 AI 时，相关内容才会发给你选的模型」。

其余新写内容核对一致并保留：五种思考模式名称与 `src/components/thinkingModes.ts` 完全对应（深度理解 / 直接解答 / 启发引导 / 我来证，你挑错 / 探索追问）；三栏课堂中的课中提问、拖入素材合流、板书对照；四六级写作与汉译英的逐处批改（`english-store.ts` 的 `issues` 列表）；盲听 → 英文字幕 → 双语对照 → 逐句精听 → 跟读复述（`ListeningPane.svelte` 的 `STAGE_META`）；考试五阶段名称与 `CourseExamCard.svelte` 一致（考点梳理 / 诊断测试 / 专项训练 / 限时模考 / 考前冲刺）；`collectExamScope` 聚合课堂、标记、提问、未掌握错题、薄弱点、笔记与资料；足迹问题列表与状态「懂了 / 能独立做对了 / 待验证」；跨课程盲区洞察有证据阈值（`InsightsPane.svelte`「只在证据足够时才说话」，按钮「找找跨课程的共性卡点」）；「口语提示词 / 模型包点了才下载 / 装好后本机运行不联网」；页脚标语与联系邮箱。

### 1440 / 980 / 375 排版与选项卡检查

- **修复 980 顶栏重叠**：在 980 宽度下，居中 `.site-nav` 的 GitHub 与右侧「看看源码」胶囊重叠（原导航折叠断点为 900px）。把导航折叠断点提高到 1040px：`@media (max-width: 1040px)` 隐藏 `.site-nav` 与次要胶囊，只保留短「下载」按钮 + 汉堡菜单（菜单含功能 / 下载 / 隐私 / 更新日志 / GitHub），`@media (min-width: 1041px)` 隐藏 `.nav-panel`。实测 1041px 时 `.site-nav` 右缘 617px、`.nav-actions` 左缘 627px，无重叠；1440、1041、980、375 均 `overflowX = 0`，980/375 菜单开合正常（证据：`docs/reports/website/vision-nav-check.json`）。
- **新增两屏示意协调**：
  - 1440：备考 `.exam` 与足迹 `.trail` 均为左文右示意两栏，与 AI 屏、本地屏节奏一致；
  - 980：两屏在 `max-width: 980px` 下转为单栏；足迹屏文案在 `order: -1` 先于问题列表，备考屏保持「文案在前、示意在后」；课堂条 16 格完整一行，足迹列表三行状态右对齐，无溢出（`scrollWidth = 965 = innerWidth − 15` 滚动条宽）；
  - 375：备考课堂条改为 8 列 × 2 行，三条考前资料纵向堆叠；足迹问题列表保持两行式问题/状态排版，故事链一行显示；屏幕无横向溢出（`innerWidth = scrollWidth = bodyScrollWidth = 375`），无控制台报错。
- **375 断行修补（仅加 `.nw` 包裹，不改文案本意）**：首屏「问过的 / 弄懂的」、课程 tab「合成一页课堂笔记」、英语 tab「口语提示词」、今天 tab「有多少词和卡片到期 / 说得很少」、备考「一页早晨速记」、一材多用「接着听、接着说、接着写」、足迹「用得少」、本地优先「随时整份导出带走 / 可以修改、删除或关掉 / 在本机运行」不再被拆开。
- **第 2 屏三个选项卡与浮标**：在 1440、980、375 下逐个点击并截图（`docs/reports/website/audit-{1440,980,375}-tab-{course,read,today}.png`，375 另有 `audit-375-desc-*.png` 与 `docs/reports/website/vision-audit.json`）：
  - `course`（默认选中）：课堂截图，浮标「第 1 讲 · 中值定理」，「高等数学 · 第 1 讲」，图片 `lesson-light-*.webp?v=4`；
  - `read`：阅读器截图，浮标「memorise · 已收入词本」，「读到这里 · 第 1 页」，图片 `reader-light-*.webp?v=4`；
  - `today`：今天首页截图，浮标「夜深了，小雨」，「今天 · 接着来」，图片 `today-light-*.webp?v=4`；
  - 三张新截图内容与浮标文字、alt 文本一一对应，切换无 404、无控制台错误。
- 逐屏截图：`review-1440-*.png`、`audit-980-*.png`、`review-375-*.png` 均已更新。

### 构建与部署

- `npm run website:build`（最终）：
  - `dist/index.html` 26.26 kB（gzip 7.54 kB），`dist/privacy/index.html` 10.65 kB（gzip 4.23 kB），`dist/download/index.html` 9.46 kB（gzip 3.40 kB），`dist/changelog/index.html` 6.08 kB（gzip 2.16 kB）
  - `dist/assets/site-DXyH5YW4.css` 50.95 kB（gzip 11.10 kB）
  - `dist/assets/site-DLQhvW3F.js` 11.75 kB（gzip 4.90 kB）
- 按 `docs/reports/deploy-DeepSeek.md` 第 4 节部署：新 release 目录 `/srv/learningos-site/releases/20261218-070906`，`current` 由 `20261218-063121` 切到新目录；旧版本目录保留，回滚可执行 `ln -sfn /srv/learningos-site/releases/20261218-063121 /srv/learningos-site/current`。Nginx 配置未改。

### 公网核验

无头 Chrome 检查生产站，记录在 `docs/reports/website/prod-check-vision.json`（截图 `prod-vision-1440.png`、`prod-vision-tabs.png`、`prod-download-vision.png`、`prod-vision-980-exam.png`、`prod-vision-980-trail.png`、`prod-vision-375.png`）：

- 首页 `https://learningos2026.xyz/`：全部检查项为 `true`——首屏愿景文案、三栏标题、英语「过四六级，也练出听说」、备考标题与「在范围里勾上要考的那几讲」、讲义「可打印 / 存为 PDF」、一材多用新文案、五种思考模式、足迹新屏、桌面版默认目录、主动用 AI 才发送、今日文案，且旧的「哪一讲还没看完」已不存在；
- 新结构已生效：`section.exam#exam`（16 个课堂格）、`section.trail#footprints`（3 条问题）；线上资源为 `site-DLQhvW3F.js` / `site-DXyH5YW4.css`；
- 选项卡：三个 tab 的 activeTab / 图片 / 浮标 / 标签全部对应（`tabsMatch = true`）；
- 网络与溢出：首页、下载页、980、375 全部 0 个外部请求、0 个非 200；1440 `scrollWidth=1425`、980 `scrollWidth=965`、375 `innerWidth=scrollWidth=bodyScrollWidth=375`；
- 下载页 `https://learningos2026.xyz/download/`：仍读取同源 `/desktop/latest.json`，状态「已读取最新版本信息。」，版本 `319.0.0`、`114.0 MB`、SHA-256 `d27f7155…91be`，按钮启用指向 R2 安装包；
- 未运行 git 提交类命令，未改 `src/**`、Nginx、R2 或 `latest.json`。

### 2026-12-18 追加：第 2 屏展示回调与文案精简

用户反馈：手机端第 2 屏默认展示的课程截图难看、首页文案太多、总是一团一团；核心方法是**减少文字，不是排版**。

- **第 2 屏恢复为之前线上版本的展示**（对照 release `20261218-063121`）：
  - 眉标「英语阅读 · 课程学习」，标题「读英文，也上好每一节课。」；
  - 选项卡顺序与默认项恢复为 **读英文 → 上好每一节课 → 平时的积累，考前都在**，默认选中 `read`（`selectTab('read')`）；首屏卡片初始显示阅读器 `memorise` 词典弹层，浮标「memorise · 已收入词本」与「读到这里 · 第 1 页」，不再是 375 宽度下被压成竖排的课堂截图；
  - 三个选项卡恢复之前的短描述（读外刊点词收藏与后续自动标出、板书/录音/课件收在同一讲、今天与期末清单）。
- **各屏长段落直接删减文字**（本轮未改 `site.css`，无排版/间距调整）：
  - 首屏副标题：改为「从一份资料读起，卡住时问 AI；问过、弄懂的，都会攒下来。」
  - 备考屏两段各压成一句：「平时松懈也没关系：新建一场考试，在范围里勾上要考的课堂，板书、提问和错题就会聚到一起。」「按考点梳理、诊断测试、专项训练、限时模考往前走；考前一晚，还有清单、早晨速记和完整讲义。」
  - 一材多用说明：改为「四六级和长期听说共用一份材料、一本词本：读完接着听、接着说、接着写。」
  - AI 屏两段改为：「整理、查证交给它，理解与推导留给你。要完整推导、要一步提示，或让它挑证明里的漏洞，都能切换。」「它知道你看哪一页、哪一讲，回答附出处。没配 AI 也能阅读、记笔记和复习；要用 AI，登录账号或填 API Key。」
  - 足迹屏两段改为：「所有提问收在一处，点一下回到当时那一页或那一讲。弄懂了标『懂了』，能独立做对再标一次。」「证据够了，才会指出跨课程的共性盲区；记录少时保持安静，它越来越懂你。」
  - 本地优先说明与三条承诺压短：说明只保留「不用注册，打开就能用。资料和笔记都在本机，随时可以导出带走。」；承诺分别缩为「桌面版默认存在『文档 / LearningOS-Data』，笔记可导出成 Markdown。」「只有你主动用 AI 时，相关内容才会发给所选模型；学习记忆可改、可删、可关。」「语义检索、语音转写模型点『安装』才下载，本机运行，不联网。」
  - 页脚右下与顶部重复的「每一点认真，都算数。」改回「学进去，用出来。」；其余未动。
- **验证**：本地无头 Chrome 在 1440/375 复测（截图 `docs/reports/website/trim-1440-feature.png`、`trim-1440-ai.png`、`trim-1440-local.png`、`trim-375-*.png`）：375 无横向溢出，默认 `activeTab=read`、`activePic=read`、浮标「memorise · 已收入词本」；1440 同样默认 read。`npm run website:build` 通过（index.html 24.46 kB，gzip 6.84 kB；`site-DXyH5YW4.css` 未变；`site-BzxO2wEj.js` 11.75 kB，gzip 4.90 kB）。
- **部署与公网核验**：新 release `/srv/learningos-site/releases/20261218-072040`，`current` 从 `20261218-070906` 切到新目录（旧版本保留；回滚命令 `ln -sfn /srv/learningos-site/releases/20261218-070906 /srv/learningos-site/current`）。生产核验记录 `docs/reports/website/prod-check-trim.json`（截图 `prod-trim-1440-feature.png`、`prod-trim-375-feature.png`）：第 2 屏展示已回调（`featureReverted=true`、默认阅读卡片）、精简文案生效、375 无溢出；下载页仍读取同源 `/desktop/latest.json`（当前为 `319.0.1`）且按钮可用。本轮未改 `src/**`、CSS、Nginx 或 R2，未运行 git 提交类命令。
