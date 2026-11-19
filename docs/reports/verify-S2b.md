# verify-S2b 独立复测

**S2b 本机复测通过，可进入 S3 部署验收。** 词卡裁切、译文浮卡和退出、注销弹窗焦点均通过独立验证，Chrome 与 Edge 最终全量各 70/70。首屏 JS gzip 为 84,960 B，满足 85,000 B 上限。

验收基于 `bda9928` 和 Antigravity 交付的三处未提交界面改动。用本机 Chrome 157.0.8103.40 与 Edge 158.0.4370.26 的独立无头配置运行生产构建，账号服务使用隔离的 SQLite，翻译使用本机假上游。[界面修复报告](ui-S2b.md)

## 词卡和译文浮卡

- **词卡定向回归通过。** `node scripts/e2e/full.mjs --only=G02,H01,L01` 在两款浏览器各 3/3 通过，包含展开语境、跳回来源、撤销移除、完成复习及反复到期，以及保留浏览器数据目录重启后的持久化断言。[定向结果](../../scripts/.cache/verify-full/run-ROynWU/results.json)
- **译文功能回归通过。** `node scripts/e2e/full.mjs --only=D02,F01,F02,F03,F04,F05,F06` 在两款浏览器各 7/7 通过，译文部分覆盖单句、跨段、缓存、429/500 重试、关闭取消及复制。[定向结果](../../scripts/.cache/verify-full/run-4WIYWP/results.json)
- **几何复测通过。** 两款浏览器各测四种视口与动态设置，分别在顶部、中部、底部打开词卡和译文卡，共 **48/48**。检查入场动画结束后的整卡与桌面角标、操作按钮边界及其中心命中。每组词卡都实际点击收藏和取消收藏，译文卡等待假上游返回并实际点击关闭。[48 组坐标和命中记录](../../scripts/.cache/verify-S2b/geometry-ZTxZZp/results.json)

| 视口 | 动态设置 | 顶部 Y | 中部 Y | 底部 Y | 词卡及译文卡 |
| --- | --- | ---: | ---: | ---: | --- |
| 1280 × 900 | 正常 | 104.4 | 450.1 | 881 | 两款均通过 |
| 1280 × 900 | 减少动态 | 104.4 | 450.1 | 881 | 两款均通过 |
| 1280 × 720 | 正常 | 104.4 | 360.1 | 701 | 两款均通过 |
| 375 × 667 | 正常 | 104.3 | 333.2 | 589.9–590.1 | 两款均通过 |

375 × 667 的固定底栏从 Y=609 开始，实际点击的底部词为 Y=589.94，距可交互阅读区底边约 19 px，比中部词低约 257 px。词卡底边为 667 px，收藏按钮在 Y=607.31–649.00，可完整点击。译文卡底边同为 667 px。窗口极底部的初次探针命中导航栏，随后按真实可交互阅读区取底部样本。底部译文使用浏览器 Range 固定选区以避开 Chromium 的拖选自动滚动，翻译按钮仍由真实点击触发。[手机词卡](../../scripts/.cache/verify-S2b/geometry-ZTxZZp/chrome-375x667-no-preference-word-bottom.png) · [手机译文卡](../../scripts/.cache/verify-S2b/geometry-ZTxZZp/edge-375x667-no-preference-translation-bottom.png)

## 退出与注销弹窗

两款浏览器都验证了下列行为，使用真实按键、按钮和遮罩点击：

| 检查 | 退出登录 | 注销账号 |
| --- | --- | --- |
| 初始焦点 | 「保留本机数据并退出」 | 密码输入框 |
| Tab 与 Shift+Tab | 正反各 8 次，焦点在弹窗控件间循环 | 正反各 8 次，焦点在弹窗控件间循环 |
| 背景隔离 | 账号操作、配色按钮、页首标识、主导航均处于 `inert` 内 | 同左 |
| Esc、取消、点遮罩 | 三种方式均关闭，`inert` 元素计数归零，焦点回到「退出登录」 | 三种方式均关闭，`inert` 元素计数归零，焦点回到「注销账号」 |
| 关闭后背景交互 | 每种关闭方式之后都能点击切换主题 | 每种关闭方式之后都能点击切换主题 |

联合回归中的弹窗结果和每种关闭方式的恢复截图已保存。[双浏览器焦点记录](../../scripts/.cache/verify-S2/run-3Dhddn/results.json) · [Edge 点遮罩后恢复](../../scripts/.cache/verify-S2/run-3Dhddn/edge-delete-scrim-restored.png)

独立 U10 最终轮每浏览器完成 224 张状态截图和 axe 扫描。横向溢出与待人工核验样本均为 0。每浏览器的 22 条原始对比度告警均为顶栏品牌字样，按现有 M02 口径复核，未解决的 serious 或 critical 告警为 0。[独立 U10 记录](../../scripts/.cache/verify-S2/run-MI7bmL/results.json)

## 测试采样问题

- 首轮全量 Chrome 70/70，Edge 69/70。Edge 的 D02 在读取阅读页空闲动画时，浏览器的原生页面切换动画仍在运行。测试脚本改为等待该原生切换结束再断言空闲状态，保留原来的无动画断言。两款浏览器的 D02 定向复测通过。[首轮全量](../../scripts/.cache/verify-full/run-WYfbwj/results.json) · [D02 定向结果](../../scripts/.cache/verify-full/run-4WIYWP/results.json)
- 首次独立 U10 运行，两款浏览器的键盘、`inert` 和焦点归还全部通过。Edge 在薄荷深色的 375 px 样本中，axe 把深色文字和色彩过渡中的浅色背景拼在一次扫描里。测试脚本在调整视口后等待浏览器绘制及 CSS 过渡完成，再做扫描。[首次独立验收记录](../../scripts/.cache/verify-S2/run-De5vhb/results.json)

## 联合回归和工程检查

| 命令 | 实测结果 |
| --- | --- |
| `node scripts/e2e/full.mjs` | 最终轮退出 0，Chrome、Edge 各 70/70，失败和未测均为 0。[全量结果](../../scripts/.cache/verify-full/run-YjyhFn/results.json) |
| `node scripts/e2e/verify-S2.mjs --only=ui` | 最终轮退出 0，Chrome、Edge 各 10/10，U10 均通过。[结果](../../scripts/.cache/verify-S2/run-MI7bmL/results.json) |
| `node scripts/e2e/verify-S2.mjs` | Chrome、Edge 的 U01–U10 均通过，Chrome 为 A、Edge 为 B 的 V01–V06 全通过。[结果](../../scripts/.cache/verify-S2/run-1Nzpwv/results.json) |
| `node scripts/e2e/verify-S2.mjs --swap-devices` | Chrome、Edge 的 U01–U10 均通过，Edge 为 A、Chrome 为 B 的 V01–V06 全通过。[结果](../../scripts/.cache/verify-S2/run-3Dhddn/results.json) |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.verify-S2-runner.mjs` | 退出 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、208 项通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-S2b-production` | 退出 0，转换 189 个模块。对 HTML 引用的首屏入口 `index-DlPK_BSU.js` 独立做 gzip 压缩，实测 **84,960 B**，距 85,000 B 上限 40 B。构建提示已有懒加载 PDF.js 分块超过 400 kB。 |

PowerShell 使用 `npm.cmd`，Windows 沙箱沿用 Vite runner，Svelte 检查使用已有的临时预处理配置。测试脚本使用本机服务及假密钥。产品文件、Git 索引和提交历史未操作，ECS 未连接。
