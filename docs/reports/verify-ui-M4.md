# UI M4 首屏体积验收

**可以提交。** 首屏入口 JS gzip 为 **77,714 字节**，低于 90 kB 上限。桌面、375px 视口、减少动态效果及慢速 3G 用例通过，M3b 的 9 条回归用例全部通过。

## 环境与口径

Windows 本机无头 Chrome 157.0.8103.40，使用独立用户目录、真实 Chromium 和 CDP。Vite 生产预览运行在 5181 端口，测试后复查端口返回 `ECONNREFUSED`。桌面视口为 1280 × 900，375px 用例为 375 × 812 的模拟视口，使用鼠标输入。切页记录从触发导航到目标主标题首次有布局尺寸，切换期间用逐帧 DOM 采样判断主内容是否有空白，并保存页面截图。首词、选句及翻译记录从各自输入到相应卡片或工具条首次有布局尺寸。

入口体积按 `tools/accept.mjs` 的计算方式，从构建后的 `index.html` 读取引用的 JS 并用 Node `gzipSync` 求和。本次入口仅 `index-CWrSm6FV.js`。77,714 字节等于 77.71 kB 或 75.89 KiB。UI 报告中的 M3 基线为 102.62 kB gzip，按十进制口径减少 24.91 kB，距 90 kB 上限还有 12.29 kB。分块与 UI 报告一致，个别四舍五入差异约 0.01 kB。[体积与浏览器记录](../../scripts/.cache/verify-ui-M4/results.json)

| 分块 | JS 原始 / gzip（kB） | CSS 原始 / gzip（kB） |
| --- | ---: | ---: |
| 首屏入口 | 221.79 / 77.71 | 40.21 / 9.19 |
| 阅读页 | 25.53 / 9.66 | 6.39 / 1.75 |
| 设置页 | 13.76 / 5.81 | 4.83 / 1.28 |
| 词本页 | 8.28 / 3.60 | 5.23 / 1.42 |
| 复习页 | 6.70 / 3.12 | 4.88 / 1.39 |
| 导入页 | 2.29 / 1.29 | 0.88 / 0.44 |
| 释义卡 | 9.26 / 3.96 | 5.90 / 1.64 |
| 译文卡 | 6.33 / 2.81 | 5.01 / 1.47 |
| 选区工具条 | 1.98 / 1.04 | 1.13 / 0.46 |
| TextHighlight | 1.20 / 0.73 | 0.47 / 0.28 |
| AI 共享分块 | 3.65 / 2.04 | — |
| 书签共享分块 | 2.02 / 1.09 | — |
| Readability | 34.69 / 11.80 | — |
| PDF 导入 | 5.18 / 2.74 | — |
| PDF.js | 414.89 / 123.13 | — |
| PDF worker 地址包装 | 0.09 / 0.11 | — |
| PDF worker 模块 | 1232.30 / 364.73 | — |

## 浏览器用例

切页顺序为书架 → 词本 → 复习 → 设置 → 书架。下表为各入口首次切换耗时及返回书架耗时，单位为毫秒。

| 模式 | 词本 | 复习 | 设置 | 返回书架 | 结果 |
| --- | ---: | ---: | ---: | ---: | --- |
| 桌面 | 301.9 | 28.0 | 49.9 | 22.3 | 触发 4 次 View Transition，68 个采样帧出现 0 个空白 DOM 帧。[设置截图](../../scripts/.cache/verify-ui-M4/desktop-route-settings.png) |
| 桌面、减少动态效果 | 32.0 | 16.2 | 15.5 | 11.0 | 0 次 View Transition，72 个采样帧出现 0 个空白 DOM 帧。[复习截图](../../scripts/.cache/verify-ui-M4/desktop-reduce-route-review.png) |
| 375px | 51.0 | 38.5 | 53.8 | 18.6 | 触发 4 次 View Transition，82 个采样帧出现 0 个空白 DOM 帧。[词本截图](../../scripts/.cache/verify-ui-M4/mobile-route-words.png) |
| 375px、减少动态效果 | 22.0 | 22.5 | 8.1 | 16.9 | 0 次 View Transition，81 个采样帧出现 0 个空白 DOM 帧。[设置截图](../../scripts/.cache/verify-ui-M4/mobile-reduce-route-settings.png) |

| 用例 | 操作与预期 | 实际 | 结果 |
| --- | --- | --- | --- |
| 首次点词 | 打开示例文章，在正文可接收输入后第一次点 `memory`，出现中文释义 | 桌面 **20.8 毫秒**出现释义卡。点击命中正文块 2，最终显示「记忆」等释义。[截图](../../scripts/.cache/verify-ui-M4/desktop-word.png) | 通过 |
| 首次选句与翻译 | 首次拖选指定句，释放鼠标后显示工具条，点击翻译后出现译文卡和无 AI 引导 | 桌面 **32.1 毫秒**出现工具条，点击翻译后 **20.0 毫秒**出现加载卡，**1.520 秒**显示「翻译需要 AI」和「前往设置 AI」。[工具条](../../scripts/.cache/verify-ui-M4/desktop-toolbar.png) · [译文卡](../../scripts/.cache/verify-ui-M4/desktop-translation.png) | 通过 |
| 慢速 3G | 禁用 HTTP 缓存，从书架进入阅读前开启 CDP 限速，延迟 400 毫秒，下载和上传均为 50,000 字节/秒，然后重复首次点词和选句 | 释义卡加载态 **31.5 毫秒**出现，最终显示中文释义。工具条 **32.2 毫秒**出现，译文加载态 **20.7 毫秒**出现，**1.525 秒**后进入 AI 引导。应用的空闲预热保持开启。[词卡加载](../../scripts/.cache/verify-ui-M4/slow-3g-word-loading.png) · [释义](../../scripts/.cache/verify-ui-M4/slow-3g-word.png) · [译文加载](../../scripts/.cache/verify-ui-M4/slow-3g-translation-loading.png) · [引导](../../scripts/.cache/verify-ui-M4/slow-3g-translation.png) | 通过 |
| 375px 首次点词与选句 | 重复桌面交互，手机宽度的卡片应正常显示 | 释义卡 **29.8 毫秒**，工具条 **30.9 毫秒**，译文加载态 **19.9 毫秒**，**1.520 秒**显示引导。[词卡](../../scripts/.cache/verify-ui-M4/mobile-word.png) · [工具条](../../scripts/.cache/verify-ui-M4/mobile-toolbar.png) · [译文卡](../../scripts/.cache/verify-ui-M4/mobile-translation.png) | 通过 |
| M3b 回归 | 用同一构建重跑原脚本 | 9 项任务用例及 2 项补充用例全部通过，退出码 0。真实 Chrome 原生翻译约 20.033 秒进入引导，真实 DeepSeek 错误测试为 HTTP 401，密钥已清除。[回归记录](../../scripts/.cache/verify-M3b-evidence/results.json) | 通过 |
| 控制台 | 记录两个脚本中的应用未捕获异常 | **0 条**。M3b 的 HTTP 401 是错误密钥用例的预期网络响应。 | 通过 |

UI 专项翻译用例通过页面预注入模拟浏览器翻译探测挂起，以稳定验证卡片和引导。原生翻译覆盖来自 M3b 回归。

## 发现的问题与验证边界

未发现阻断本次分包验收的问题。第一轮测试在阅读页仅出现正文 DOM 时就输入，桌面和 375px 有两次未看到释义，脚本当时没有记录点击命中。复测先用 Chrome 命中检测确认正文已可接收输入，再单击一次，两种宽度都记录到正文点击及释义卡。切页采样验证了 DOM 内容连续性，未逐帧录制整个合成画面。

现有 PDF.js 分块 414.89 kB，仍触发 400 kB 构建提示。该分块未计入首屏入口。验收只新增报告和测试脚本。

## 项目命令

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.verify-ui-M4-runner.mjs` | 退出码 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，11 个测试文件、163 项测试通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-M3b-build` | 退出码 0，172 个模块，构建耗时 2.56 秒。 |

类型检查的临时配置为 CSS 预处理传入 runner，命令完成后已清理。[专项脚本](../../scripts/e2e/verify-ui-M4.mjs)
