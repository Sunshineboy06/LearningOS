# Learning OS 核心层 M3 验收报告

选句翻译、浏览器内置翻译、IndexedDB 译文缓存和 AI 中文错误提示已接入核心层。开工时 `git status` 未发现未提交的核心层改动。三项验收命令均通过。

## 翻译

- 配置 AI 后，优先复用现有 OpenAI 兼容请求。选区和所在段落分别发送，提示词要求只翻译选区，学术术语首次出现时括注英文。支持直接 JSON 和 Markdown 代码块中的 JSON。译文不能为空，难点注释最多三条。输出 token 预算为原文字符数的 1.5 倍向上取整，限制在 200 至 1500。
- AI 未配置或请求失败时尝试浏览器内置 `Translator`，语言对为 `en` → `zh`。`translationEngines()` 只探测状态，只有 `available` 会报告为可用。主动翻译时允许在 `downloadable` 或 `downloading` 状态下创建会话并等待语言包。未配置 AI 且浏览器不可用时返回 `no-key`。已配置 AI、请求失败且浏览器也无法完成时，保留原 AI 错误以便界面展示诊断。
- 拒绝空选区及超过 2000 字符的选区。取消信号传给 AI 请求和浏览器的创建、翻译操作，取消后以 `AiError('aborted')` 结束。

## 缓存与迁移

- Dexie 升到 v3，新增 `translations` 表。按压缩空白并去掉首尾空白的选区原文和引擎组成主键。命中会刷新使用顺序并返回 `cached: true`。按任务定义，同一选区在不同上下文中会复用同一引擎的缓存。
- 两个引擎合计最多 2000 条。写入和淘汰在同一事务中完成，超过上限时按最近使用顺序移除最早的记录。缓存存储不可用时，仍可返回已经完成的翻译。
- v2 → v3 测试逐表对比了文章正文、摘要、词本、元数据、阅读明细和每日汇总，并验证新表可写。原有 v1 升级测试更新了目标版本断言，继续检查原始数据。

## AI 错误提示

AI 请求统一按 401/403、余额或配额耗尽、429、5xx 和其他 HTTP 状态生成中文说明，并保留 `code` 和 `status`。有服务商原话时附在中文括号内，先隐藏密钥再截取最多 120 字。余额分类同时识别结构化信号，例如 `insufficient_quota`。

## 验收结果

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.core-m3-runner.mjs` | 退出码 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出码 0，11 个测试文件、157 项测试全部通过。其中翻译 25 项，AI 19 项。 |
| `npm.cmd run build -- --configLoader runner` | 退出码 0，转换 172 个模块。PDF 延迟加载分块为 414.89 kB，Vite 对 400 kB 阈值发出提示。 |

PowerShell 执行策略拦截 `npm.ps1`，所以使用 `npm.cmd`。沙箱限制 Vite 默认配置加载器读取父目录，默认检查报 `Cannot read directory "../..": Access is denied.`。测试和构建使用 `--configLoader runner`，类型检查通过临时 Svelte 配置给 CSS 预处理指定同一加载器。临时文件已清理。

## 范围与待验收项

本次交付是核心层实现和自动化测试。前端、依赖、对外契约及总指挥维护的契约测试由各自负责人处理。真实 AI 服务、浏览器模型下载和阅读页交互未做实机验证。Chromium 在首次创建部分翻译会话时要求短暂的用户激活状态，AI 请求失败较晚时，浏览器可能已经无法在该次点击中下载语言包，此时界面收到原 AI 错误。 [Chrome Translator API 文档](https://developer.chrome.com/docs/ai/translator-api) [Chromium 会话创建源码](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/ai/on_device_translation/create_translator_client.cc)

无契约变更请求。
