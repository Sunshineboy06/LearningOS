# Learning OS 核心层 M3b 验收报告

已修复浏览器内置翻译长期停在加载状态的问题。开工时 `git status` 未发现未提交改动。

## 实现

- `Translator.availability()` 最多等待 1500 毫秒。探测超时后，`translationEngines()` 将浏览器引擎报告为不可用。探测结果为 `downloadable` 或 `downloading` 时，用户仍可主动翻译并等待语言包。
- `Translator.create()` 和 `translate()` 共用 20 秒时限，语言包下载也计入时限。超时会结束应用侧等待、向浏览器发出取消信号并销毁已创建的会话。如果会话在取消后才返回，会在收到时销毁。翻译回退沿用 M3 的错误逻辑，优先保留已有的 AI 错误，未配置 AI 则返回 `no-key`。
- 探测返回不可用、浏览器操作报错或超时，以及译文为空时，模块会记住失败，后续请求直接跳过浏览器引擎。刷新页面后重新探测。用户主动取消时立即返回 `aborted`，下次请求仍可使用浏览器引擎。
- 自动化测试通过假定时器覆盖探测和创建一直无响应、下载后成功、下载与翻译共用时限、会话迟到后的清理、失败记忆、取消与重试，以及浏览器超时后保留原 AI 错误。

## 验收结果

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.core-m3b-runner.mjs` | 退出码 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，11 个文件的 163 项测试全部通过，其中翻译测试 31 项、契约测试 49 项。 |
| `npm.cmd run build -- --configLoader runner` | 退出码 0，转换 172 个模块。PDF 延迟加载分块为 414.89 kB，仍触发 400 kB 的体积提示。 |

PowerShell 执行策略拦截 `npm.ps1`，验收使用 `npm.cmd`。默认类型检查的 Vite 配置加载报 `Cannot read directory "../..": Access is denied.`。测试和构建使用 `--configLoader runner`。类型检查通过临时 Svelte 配置给 `vitePreprocess` 指定 `style: { configLoader: 'runner' }`，保留 CSS 预处理。临时配置已清理。

## 范围与验证限制

交付包含核心翻译实现、翻译测试和本报告。前端、对外契约、项目配置及依赖由各自负责人维护。浏览器无响应和下载行为通过模拟验证，Claude 桌面应用内的语言包下载和译文卡片交互未实测。`availability()` 接口没有取消参数，核心层超时后结束等待，实际探测由浏览器管理。

无协作或契约变更请求。
