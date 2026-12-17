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
