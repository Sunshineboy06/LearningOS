# 任务 core-M3 — Codex：选句翻译 + AI 中文错误提示

## 背景

用户要在阅读页「拖选一句或一段 → 翻译」。总指挥已经把接口写进契约：`src/lib/types.ts` 的
`TranslationResult`、`TranslationEngines`，`src/lib/index.ts` 的 `translateText`、`translationEngines`，
`src/lib/translate.ts` 目前是返回示例译文的桩。Antigravity 正在同时按这个接口做界面。
**请把 `src/lib/translate.ts` 换成正式实现，不改任何导出的名字和签名。**

## 一、翻译引擎（按顺序自动选择）

1. **用户的 AI 密钥**（`aiConfigured()` 为真时优先）：复用 `ai.ts` 里的 OpenAI 兼容调用（可以把 `complete`
   抽成内部共享函数）。系统提示要求只输出 JSON：`{"translation": "简体中文译文", "notes": ["短语：解释", …]}`，
   译文忠实、通顺，学术文本保留术语并在首次出现时括注英文；`notes` 最多 3 条，只解释真正的难点（长难句结构、
   习语、术语），没有就给空数组。`context` 参数是选区所在的整段原文，只用于理解，不要翻译它。
   `max_tokens` 按原文长度估算（大约原文字符数的 1.5 倍，下限 200，上限 1500）。
2. **浏览器内置翻译**（Chrome 新版的 `Translator` API，`'Translator' in self`）：在 AI 不可用时使用。
   用 `Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' })` 判断；状态为 `'available'`
   才算可用；`'downloadable'` / `'downloading'` 时 `translationEngines().browser` 返回 false（不要在后台偷偷
   触发下载），但 `translateText` 在用户主动点翻译时可以 `Translator.create(...)` 触发下载并等待。
   任何异常都退化为不可用，不能抛出未分类的错误。这个 API 在测试环境里不存在，请用 mock 测。
3. 两个都不可用：抛 `AiError('no-key', '还没有设置 AI，暂时无法翻译')`。

## 二、本地缓存

同一段文字再次翻译不重复花额度：按「规范化后的原文（压缩空白、去首尾）+ 引擎」做键缓存在 IndexedDB
（Dexie 升到 version 3，新表；v2 数据必须无损保留，写迁移测试）。命中缓存时返回 `cached: true`。
最多保留 2000 条，超出按最久未使用淘汰。单次选区上限 2000 个字符，超出抛 `AiError('parse', '选中的内容太长，请分段翻译')`。

## 三、AI 错误提示改成中文（总指挥实测发现）

现在 AI 出错时，界面直接显示服务商的英文原话（例如 `Invalid Authentication`、`Incorrect API key provided…`）。
请在 `ai.ts` 里把 `AiError` 的 `message` 改成「中文说明 + 服务商原话」，至少区分：
401/403 →「API 密钥无效或没有权限，请到设置里检查」；402 / 余额类 →「账户余额不足或额度已用完」；
429 →「请求太频繁或额度暂时用完，请稍后再试」；5xx →「AI 服务暂时不可用，请稍后再试」；
其他 HTTP →「AI 服务返回错误（HTTP 状态码）」。服务商原话附在后面括号里，截断到 120 字，密钥照旧打码。
`code` 和 `status` 字段不变（界面依赖它们）。

总指挥已在本机实测：DeepSeek、通义千问、Kimi、OpenAI 四家都允许浏览器跨域直接调用，假密钥都返回 401。

## 四、测试

mock `fetch` 和 `Translator`：AI 成功、AI 返回带代码块的 JSON、AI 返回非 JSON、浏览器引擎可用 / 需要下载 /
抛异常、两者都不可用、缓存命中不再发请求、缓存淘汰、超长选区、取消、Dexie v2→v3 升级不丢数据、
四类 HTTP 错误的中文提示。

## 规则与完成标准

同 `AGENTS.md`。`npm run check`（0 错误 0 警告）、`npm test`、`npm run build` 全部通过，
写 `docs/reports/core-M3.md`（简体中文）。Antigravity 正在改 `src/views`、`src/components`，不要碰。
