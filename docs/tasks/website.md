# 任务单：Learning OS 官网（2026-12-18，执行：DeepSeek）

用户 2026-12-18 决定：按 `docs/design/website.md`（官网设计书）设计并实现官网，**视觉风格和产品完全一致**。安装包从 Cloudflare R2 下载（见设计书「信息架构」和 `docs/tasks/updater.md`）。

先读设计书全文，再读 `docs/design/vision.md` 第二章「产品气质与视觉语言」。设计书里的每个取值都来自应用本身，有疑问时以应用的实际样子为准。

## 1. 「和产品一样」具体指什么

- **同一套样式源**：官网直接引用应用的 `src/styles/tokens.css`、`src/styles/material.css`、`src/styles/glass.css` 和 `src/components/glass/liquid.ts`，不复制改写、不另起一套颜色或圆角。确需官网专用的样式，放在 `website/` 里并只用这些变量。
- **同一套字体**：Nunito + 思源黑体（界面），霞鹜文楷（AI 说的话），Literata（英文阅读示例），全部来自已安装的 `@fontsource-variable/*` 和 `lxgw-wenkai-screen-webfont`，不用 Google Fonts，不走 CDN。
- **同一片天空**：首屏复用应用首页的天空图片（`public/images/air-sky-*.jpg`）和按时段变化的天光（`--phase-*` 变量），开场动画与桌面版启动动画一致：先透明，天空慢慢变不透明，绝不先出现一整屏纯蓝。
- **同一套玻璃**：只有设计书「液态玻璃」表里的 4 个小件用 `use:liquid`；导航条照阅读器左侧「专注 / Aa」悬浮条：透明玻璃、当前项品牌蓝、可收成圆球。
- **真实截图**：所有界面截图从当前版本实拍（隔离测试源，测试数据用公开英文文章与自编课程），不画假界面、不出现真实用户资料。

验收时把官网首屏与应用首页、官网第 2 屏与应用阅读器放在同一宽度下并排截图对比，颜色、字体、圆角、玻璃应看不出是两套东西。

## 2. 步骤

1. **示意图（先给用户确认，确认前不写站点代码）**：`docs/design/mockups/website-hero.html`，包含首屏与第 2 屏，1440 与 375 两个宽度、清晨与夜晚两个时段。可以直接引用 `src/styles/*.css`。首屏主标题按设计书「文案与语气」给 2–3 个候选并排，让用户挑。
2. 用户确认后：在 `website/` 下实现完整站点（首页 8 屏 + `/download`、`/privacy`、`/changelog`），纯静态，用 Vite 构建，独立的 `website/vite.config.ts`，构建产物到 `website/dist/`（加进 `.gitignore`），不影响应用自己的 `npm run build` 和首屏预算。
   - 下载页读 R2 上的 `latest.json`（字段见 `docs/tasks/updater.md`）。域名未定前用占位地址，并在页面上把「下载」按钮做成可配置的一个常量。
   - 「是否提供在线试用」未定：先不做在线试用入口。
3. 在 `package.json` 加两个脚本（预先批准）：`"website:dev"` 和 `"website:build"`，指向 `website/vite.config.ts`。不新增任何依赖；需要新依赖时写 `docs/requests/deepseek.md`。

## 3. 验收

- 设计书「交付物与下一步」第 5 条：1440 与 375、浅色与深色、Chrome 下逐页走一遍；有 Safari 条件时也测（玻璃应退为磨砂）。
- 设计书「响应式、无障碍与性能」逐条：对比度 ≥ 4.5:1、键盘焦点可见、减少动态效果与减少透明度生效、首屏 gzip ≤ 400 KB、无任何境外请求（用浏览器网络面板截图证明）。
- 设计书「官网气质」里「要避免」的做法一条都不出现。
- 应用自己的三项命令仍全部通过（`npm run check` 0 错误 0 警告、`npm test`、`npm run build`，首屏 gzip ≤ 126.42 kB）。
- 截图与并排对比图存 `docs/reports/website/`，报告写 `docs/reports/website-DeepSeek.md`：做了什么、没做什么和原因、命令结果、截图、需要用户决定的事。

## 4. 不做

- 不部署、不买域名、不碰 Cloudflare 账号或任何凭据。
- 不改应用界面（`src/**`），官网需要的应用改动写进 `docs/requests/deepseek.md`。
- 不跑 git 命令。

## 5. 首页文案修订（2026-12-18，协调者改写，DeepSeek 审核并上线）

协调者按设计书「文案与语气」改写了 `website/index.html` 的首页文案（只改文字，没动布局和样式），并修正了第 4 屏 AI 示例回答的数学错误（原回答答非所问，现改为一致收敛的论证）。

DeepSeek 要做：

1. 逐条审核改动（对比 git diff），尤其核实这些说法与应用实际一致：「下次在别的文章里遇到，它会被轻轻标出来」「板书照片」「标记为没懂后在『足迹』里接着解决」「每个文件都会校验」「桌面版默认存在『文档 / LearningOS-Data』」「免费」。不一致就改成符合实际的说法，并在报告里列出改了哪句、为什么。
2. 检查 1440 与 375 两个宽度下新文案不溢出、不难看地断行。
3. `npm run website:build` 后按 `docs/reports/deploy-DeepSeek.md` 第 4 节的方式部署到 ECS（新建一个 release 目录再切 `current` 软链，保留上一版以便回滚），然后到 https://learningos2026.xyz 公网核验首页新文案已生效、下载页仍能读到 latest.json。
4. 报告追加到 `docs/reports/website-DeepSeek.md`，标题「首页文案修订审核与上线」。
