# M3b 选句翻译验收报告

**结论：可以提交。** 9 条验收用例全部通过，补充的原生浏览器和模拟创建超时用例也通过。没有发现需要返工的产品问题。

## 环境与方法

- Windows 本机 Google Chrome **157.0.8103.40**，使用无头模式、独立临时用户目录和 CDP 驱动。沙箱内首次启动时 CDP 断开，复测使用 `--no-sandbox`、`--disable-gpu` 和 `--disable-crash-reporter`。桌面视口为 1280 × 900，移动用例为 Chrome 模拟的 375 × 812 视口，使用鼠标拖选。
- 通过 Vite 7.3.8 构建工作区快照，在 `127.0.0.1:5181` 启动预览。被测内容为已有的 `translate.ts`、`translate.test.ts` 工作区改动及 M3 界面。验收交付为报告和测试脚本，产品源码、契约、依赖及项目配置均未编辑。预览已退出，复查 5181 返回 `ECONNREFUSED`。
- **原生探测。** `'Translator' in self` 为 `true`。在应用页面调用 `Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' })`，约 **0.3 毫秒**返回 `downloadable`。使用原生接口实际拖选指定句并点击「翻译」，先出现骨架，**20.034 秒**后出现「翻译需要 AI」和「前往设置 AI」。这轮本机原生探测有返回，Claude 桌面内置浏览器未实测。[原生翻译结果截图](../../scripts/.cache/verify-M3b-evidence/native.png)
- **模拟挂起。** 在页面脚本执行前注入替代对象，令 `availability()` 和 `create()` 都返回永不结束的 Promise。主测试实际进入探测阶段，调用次数从页面记录读取。另跑一次模拟，让探测约 1.15 秒后返回 `available`，再进入挂起的 `create()`。DeepSeek 请求使用真实服务，未注入模拟响应。
- 翻译耗时从「翻译」按钮收到点击到结果首次进入 DOM。浏览器证据包含卡片文本、探测次数、焦点、元素边界及 CDP 日志。[完整 DOM 与网络证据](../../scripts/.cache/verify-M3b-evidence/results.json)

## 用例结果

指定句为示例文章中的 “Psychologists call this kind of effortful retrieval a desirable difficulty, because the extra work helps memory rather than harming it.”。另一句为 “Compare that with a word list.”。

| 用例 | 操作 | 预期 | 实际与证据 | 结果 |
| --- | --- | --- | --- | --- |
| 1. 未配置 AI 首次翻译 | 打开书架示例文章，鼠标拖选指定句，点工具条「翻译」 | 先显示加载，约 21.5 秒内显示 AI 引导和设置按钮 | DOM 先出现 `aria-label="正在翻译"`，**1.514 秒**后显示「翻译需要 AI」和「前往设置 AI」。`availability` 调用 1 次，`create` 调用 0 次。[加载截图](../../scripts/.cache/verify-M3b-evidence/01-loading.png) · [引导截图](../../scripts/.cache/verify-M3b-evidence/01-guide.png) | 通过 |
| 2. 未配置 AI 再次翻译 | 关闭卡片，拖选另一句并点「翻译」 | 1 秒内显示引导，无需再等探测 | **1.2 毫秒**出现同一引导。累计探测仍为 1 次，`create` 仍为 0 次。 | 通过 |
| 3. 刷新后重新探测 | 刷新阅读页，重新拖选指定句并翻译 | 重新探测，在首次翻译的限时内结束 | 新页面的探测次数从 0 变为 1，先显示骨架，**1.503 秒**后显示 AI 引导，骨架消失。 | 通过 |
| 4. 前往设置 AI | 点译文卡片里的「前往设置 AI」 | 跳转设置页，定位 AI 区域并聚焦密钥框 | 路由变为 `#/settings`，「语境释义 AI」滚至视口顶部，`document.activeElement.id` 为 `ai-api-key`。[设置截图](../../scripts/.cache/verify-M3b-evidence/04-settings.png) | 通过 |
| 5. 错误密钥 | 选 DeepSeek 预设，保存 `invalid-test-key`，返回阅读页翻译另一句，随后回设置清除 | 显示中文密钥错误、服务商原话及「重试」按钮 | 真实请求的预检返回 HTTP 200，POST 返回 HTTP 401。**0.668 秒**后显示「API 密钥无效或没有权限，请到设置里检查」，附 DeepSeek 对密钥无效的英文提示及请求编号，按钮为「重试」。已通过设置界面清除，确认输入框为空且 `lo.ai` 已从本地存储移除。[错误截图](../../scripts/.cache/verify-M3b-evidence/05-deepseek.png) | 通过 |
| 6. 加载期间取消 | 在模拟探测挂起时点卡片关闭按钮，等待超过探测时限，再翻译另一句 | 卡片立即关闭，控制台无未捕获错误 | 约 **12.7 毫秒**内卡片从 DOM 移除，等待 1.65 秒后仍保持关闭。本用例未捕获到异常。再次翻译触发第二次探测，并正常进入引导。 | 通过 |
| 7. 只选一个词 | 拖选 `Psychologists`，再单击 `memory` | 单词选区无工具条，单击仍然打开释义卡 | 选区文本为 `Psychologists`，页面无 `aria-label="选区操作"` 节点。单击后词卡显示 `memory` 和「记忆，记忆力，回忆」等中文释义。[词卡截图](../../scripts/.cache/verify-M3b-evidence/07-single-word.png) | 通过 |
| 8. 375px 视口 | 以 375 × 812 视口打开示例文章，重复用例 1 | 显示底部抽屉，引导和按钮完整可见，无横向滚动 | **1.505 秒**后显示引导。抽屉下缘与视口底部同为 812px，左右边界为 0 和 375px，页面 `scrollWidth` 为 375px。说明及按钮完整可见，按钮中心可命中。[移动端截图](../../scripts/.cache/verify-M3b-evidence/08-mobile.png) | 通过 |
| 9. 全程控制台 | 订阅 CDP 的运行时异常、控制台和日志事件 | 0 条未捕获错误 | **0 条未捕获异常，0 条应用控制台错误**。浏览器记录了 1 条用例 5 预期的 HTTP 401 网络错误。[日志证据](../../scripts/.cache/verify-M3b-evidence/results.json) | 通过 |

补充的创建挂起用例先完成探测，再等待 `create()`。从点击到显示 AI 引导用时 **21.170 秒**，探测和创建各调用 1 次，创建收到中止信号。该用例通过。

## 项目检查

| 实际执行命令 | 实测结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.verify-M3b-runner.mjs` | 退出码 0，**0 错误、0 警告**。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，**11 个测试文件、163 项测试全部通过**，其中翻译 31 项、契约 49 项。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-M3b-build` | 退出码 0，转换 172 个模块。PDF 延迟加载分块 414.89 kB，超过 400 kB 的构建提示阈值。 |
| `node scripts/e2e/verify-M3b.mjs` | 复测退出码 0，9 条任务用例和 2 条补充用例均通过。 |

PowerShell 下使用 `npm.cmd`。三条项目命令使用默认加载器时均在加载 Vite 配置时报 `Cannot read directory "../..": Access is denied.`。测试和构建改用 `--configLoader runner`。类型检查通过临时 Svelte 配置向 `vitePreprocess` 的样式处理传入 `configLoader: 'runner'`，保留 CSS 预处理，配置文件已清理。构建产物、截图和 JSON 保存在 `scripts/.cache/`。可使用上表构建命令和 [CDP 验收脚本](../../scripts/e2e/verify-M3b.mjs)复现。

## 发现的问题

没有发现产品缺陷，因此没有需要返工的复现步骤。已知的构建提示可用上表构建命令复现，涉及延迟加载的 PDF 分块，三条项目检查均通过。Claude 桌面内置浏览器的原始挂起现象由注入模拟覆盖，移动端结论限定在 Chrome 的模拟视口。无协作或契约变更请求。
