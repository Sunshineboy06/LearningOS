# 官网演示截图清晰度修复（2026-12-18）

## 原因

官网首页三张演示截图（今天 / 阅读器 / 课堂）原本只有 1440×900 与 375×812 的 1 倍图，而页面把桌面截图显示在约 855px（首屏）和约 610px（功能选项卡）的容器里；在 1.5× / 2× 高分屏上浏览器需要把 1440 图放大到 1700–2000+ 设备像素，再加上 WebP 压缩与缩放，文字整体发虚。手机端 375×812 的 1 倍图在 2×/3× 手机屏上同样被放大。

## 修复方式

1. **用应用真实界面重拍 2×/3× 截图**：复用 ZCode 内嵌浏览器里 127.0.0.1:5195 的演示数据（今天 / 阅读器 / 课堂三张原图的同一份数据、同样文案与状态），用无头 Chrome 在 1440×900@2×（输出 2880×1800）与 375×812@3×（输出 1125×2436）重拍。录制脚本仅放在系统临时目录，未进入仓库；截取时把时间固定为深夜（`夜深了，小雨`）、恢复原截图的问候语，并保持阅读器弹窗「收入词本」与原图一致。
2. **生成多尺寸 WebP（质量 88）**：
   - 桌面：`*-light-960.webp`（960×600）、`*-light-1440.webp`（1440×900，替换原文件）、`*-light-2880.webp`（2880×1800）；
   - 手机：`*-light-375.webp`（375×812，替换原文件）、`*-light-750.webp`（750×1624）、`*-light-1125.webp`（1125×2436）。
3. **`website/index.html` 改为响应式 `srcset` + `sizes`**，并给原文件名加 `?v=4` 使旧缓存失效：
   - 首屏 `<source>`（≤900px）用 375/750/1125w；桌面 `<img>` 用 960/1440/2880w、`sizes="(max-width: 980px) 56vw, 880px"`；
   - 功能选项卡三张图（≤900px）用同样的 375/750/1125w、`sizes="calc(100vw - 40px)"`；桌面用 960/1440/2880w、`sizes="(max-width: 980px) 92vw, 610px"`。
   - 检查结果：1440@1× 选 960w，1440@2× 选 2880w（首屏）/ 1440w（卡片），375@3× 选 1125w；均为约 1:1 设备像素，不再放大。

## 构建与部署

- `npm run website:build` 通过；`website/dist/index.html` 21.31 kB（gzip 5.86 kB）。
- 打包 `website/dist` 用 `scp -r` 上传到 ECS（`aliyun-learningos`）临时目录，复制到新 release `/srv/learningos-site/releases/20261218-062300/`，切换 `/srv/learningos-site/current` 软链并删除临时目录。
- **权限注意**：`scp -r` 上传后目录为 `0700`，Nginx 立即返回 403；已执行 `chmod -R a+rX /srv/learningos-site/releases/20261218-062300` 修复，与上一版 `20261218-061348` 一致。
- 上一版目录 `20261218-061348` 与更早版本保留；回滚：`ln -sfn /srv/learningos-site/releases/20261218-061348 /srv/learningos-site/current`（软链按请求解析，无需 reload）。

## 公网核验

- `GET https://learningos2026.xyz/screenshots/today-light-2880.webp` 与 `today-light-1125.webp` 均 200。
- 无头 Chrome 访问生产站：
  - 1440×900、DPR 2：首屏 `currentSrc` 为 `today-light-2880.webp?v=4`，功能区为 `reader-light-1440.webp?v=4`；截图目视文字清晰（与修复前 1440 图被放大后的模糊明显不同）。
  - 375×812、DPR 3：首屏为 `today-light-1125.webp?v=4`，功能区为 `reader-light-1125.webp?v=4`。
  - `/download/`、`/privacy/`、`/changelog/` 均返回 200。
- 本次部署与 06:13 的首页文案审核版相比只改了 `index.html`（图片 srcset 部分）与 `screenshots/**`；其他页面与 `assets/` 哈希与上一版一致。

## 三项应用命令结果

- `npm run check`：`svelte-check found 0 errors and 0 warnings`
- `npm test`：`Test Files 95 passed (95)`，`Tests 821 passed (821)`
- `npm run build`：`✓ built in 7.96s`（仅有原有的 pdf chunk >400 kB 提示，与本次改动无关）

## 追加：联系邮箱

- 2026-12-18：按用户要求加入联系邮箱 `tianhu060830@gmail.com`：
  - `website/privacy/index.html`「联系我们」段落写明邮箱（`mailto:` 链接）；
  - 四个页面的页脚「关于」栏新增「联系邮箱」链接（`mailto:tianhu060830@gmail.com`）。
- 重新 `npm run website:build` 并部署到新 release `/srv/learningos-site/releases/20261218-063121`（`chmod -R a+rX` 后切换 `current` 软链；上一版 `20261218-062300` 保留）。
- 公网核验：`/`、`/privacy/`、`/download/`、`/changelog/` 均 200 且包含 `mailto:tianhu060830@gmail.com`。

## 已知问题 / 说明

- 新截图在 2×/3× 下约 20–223 KB/张；首屏桌面 2× 首张 104 KB，手机 3× 112 KB，首屏总资源仍在 400 KB 预算内（HTML/CSS/JS gzip ≈21 KB + 天空 19 KB + 首图 ≈112 KB）。
- 移动端阅读器截图为 DPR 3 原生排版，当前语境框因亚像素字体度量比原 1× 图多折一行、底部弹层略高约 20px，内容与状态一致。
- 原 1440/375 文件名保留（内容替换为高清晰版本）并带 `?v=4` 查询串；旧链接仍可用。
