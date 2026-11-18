# 验收任务 verify-M6 — Codex 担任测试：验收总指挥代写的代码

你额度用完的这段时间，总指挥临时写了代码（提交 `29849ee` 到 `0028c3c`）。现在请你当测试员把关。
**不要修改产品代码**（`src/**`、`public/**`、`index.html`、`vite.config.ts`、`package.json`），发现问题写进报告，由总指挥派返工。
可以改、可以新增测试脚本（`scripts/e2e/**`）。

先读 `git log 6b57567..HEAD` 和对应 diff，做一遍**代码审查**（正确性、安全、边界条件），再跑下面的用例。

## 用例

**P. 离线与安装（PWA）**，生产构建 + preview：
- P01 首次打开后 service worker 接管，`lo-shell-<版本>` 缓存包含 `precache.json` 列的全部文件。
- P02 约 8 秒后后台自动下载词典，`lo-dict` 里 26 个分片 + `meta.json`；设置页「离线与安装」进度正确。
- P03 断网（CDP 模拟离线）刷新：首页、书架、阅读页、词本、复习、设置、发现都能打开；左上角出现「离线」；离线查词正常。
- P04 **停掉 preview 服务**（不是模拟断网）后刷新：仍能打开（3 秒导航超时后回退到缓存）。
- P05 更新流程：构建版本 A 打开 → 改一个文件再构建版本 B → 页面底部出现「Learning OS 有新版本」→ 点「刷新并更新」后页面
  切到新版本，旧 `lo-shell-*` 缓存被删除；点关闭按钮能暂时隐藏提示。
- P06 词典 `meta.json` 变化后，旧词典缓存被清掉并重新下载。
- P07 manifest 可安装（Chrome 的 installability 检查，或 CDP `Page.getAppManifest` 无错误），图标 192/512/maskable 存在。
- P08 开发模式（`vite` dev）不注册 service worker。
- P09 标题栏颜色：四套配色 × 浅色/深色，`meta[name=theme-color]` 等于页面底色 `--paper`，切换配色即时更新。

**Q. 发现页**（`#/sites`）：
- Q01 6 个分组都在，每组第一个有「首选」，`vpn: true` 的站有「需梯」。
- Q02 水平筛选：每个水平只显示含该水平的站，空分组隐藏；刷新后记住选择；选「全部」恢复。
- Q03 分类导航：电脑宽度是左侧目录，点击滚到对应分组（不改变路由）；375 宽度是横向滚动胶囊，不出现页面横向滚动。
- Q04 所有外链 `target=_blank` 且 `rel` 含 `noopener`；顺手用 HEAD/GET 请求检查 33 个网址是否可达（只记录，不算失败，
  国内需代理的站打不开属正常）。
- Q05 手机底部导航 5 个标签在 375 宽度同一行、不重叠。

**R. AI 设置与转发**：
- R01 服务商只有「DeepSeek」「第三方」两个；切到第三方清空地址和模型并聚焦；第三方填的内容在来回切换后保留。
- R02 「填入书生·浦语配置」填好地址和 `intern-latest`，聚焦到 API Key。
- R03 本机转发：用你的假 AI 服务起在**另一个端口**并且**不带 CORS 头**，设置里填 `http://127.0.0.1:<端口>/v1`，
  语境释义和翻译能成功（经过 `/local-ai/<端口>`）；端口没服务时显示「本机端口 … 上没有运行的 AI 服务」。
- R04 `/ai-proxy/<host>` 只放行白名单；非白名单域名必须走 `next()`（404 或返回首页，**不能被转发**）。
- R05 书生连通性：用假密钥 `invalid-test-key` 经应用的「测试连接」，应显示「API 密钥无效…（user authenticate failed）」。
  **不要使用任何真实密钥；不要读取 `C:\Users\21715\wb2api-panel` 下的 config.json 和 auths 目录。**
- R06 转发安全：转发时去掉了 cookie、Origin、Referer；路径里塞 `..`、`@`、换行等不能把请求转到白名单以外的主机。

**S. 启动脚本**：`启动 Learning OS.cmd` 用 cmd.exe 解析无「不是内部或外部命令」（可以复制一份把 `npm run start` 换成 echo 来测）。

**T. 完整回归**：`node scripts/e2e/full.mjs` 在 Chrome 和 Edge 都跑；注意现在生产构建会注册 service worker，
确认每个用例的全新配置不会被别的用例的缓存影响。把 P、Q、R 中适合自动化的用例加进 `full.mjs`。
另外跑 `npm run check`、`npm test`、`npm run build`。

## 交付

`docs/reports/verify-M6.md`（简体中文）：代码审查发现、按 P–T 的结果表、问题清单按严重程度排序（每条带复现步骤和建议改法）、
结论（能否进入下一阶段）。不做任何改变 git 状态的操作。
