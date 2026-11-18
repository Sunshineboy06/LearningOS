# 验收任务 verify-M3b — Codex 担任测试：选句翻译不再卡死

从这一轮开始，**验收测试由 Codex 负责**，总指挥只出方案、分发任务，并根据你的验收报告决定提交还是返工。
这次你是测试员，不是开发者：**不要修改产品代码**（`src/**`、`public/**`、`index.html`）。发现问题就如实写进报告，
由总指挥派返工。测试脚本可以放在 `scripts/e2e/`（你负责的目录，可以保留下来以后复用），临时文件放 `scripts/.cache/`。

## 被测内容

工作区里还没提交的 core-M3b 改动（`src/lib/translate.ts`、`src/lib/translate.test.ts`，见 `docs/reports/core-M3b.md`）
加上已提交的 ui-M3 界面（选区工具条 `SelectionToolbar.svelte`、译文卡片 `TranslationCard.svelte`）。

## 背景

总指挥在 Claude 桌面应用的内置浏览器里发现：没有配置 AI 时，选一句点「翻译」，`Translator.availability()` 一直不返回，
译文卡片永远停在加载骨架。core-M3b 加了超时（探测 1.5 秒、下载和翻译 20 秒）和失败记忆。

## 环境

- 自己启动应用：`vite` 开发服务器或 `vite build` + `vite preview`，**用 5181 端口**（5179 可能被别人占用），测完关掉。
- 用真实的 Chromium 内核浏览器（本机的 Edge 或 Chrome，无头或有头都行，通过 CDP 驱动）。
- 先记录这个浏览器里 `'Translator' in self` 是否为真、`Translator.availability({sourceLanguage:'en', targetLanguage:'zh'})`
  的真实表现（返回什么、多久、是否不返回）。
- **如果本机浏览器复现不了「不返回」**，就在页面加载前注入脚本，把 `self.Translator` 替换成 `availability()` 和 `create()`
  都永不返回的假对象来模拟，并在报告里写明是模拟的。两种情况都测更好。

## 用例（每条写：操作、预期、实际、通过/不通过，附截图或 DOM 证据）

1. **未配置 AI，首次翻译**：打开示例文章，用鼠标拖选 "Psychologists call this kind of effortful retrieval a desirable difficulty,
   because the extra work helps memory rather than harming it." 这句，工具条出现后点「翻译」。
   预期：卡片先显示加载，**最晚约 21.5 秒内**变成「翻译需要 AI」的说明和「前往设置 AI」按钮；记录实际用了几秒。
2. **未配置 AI，再次翻译**：关闭卡片，选另一句再点「翻译」。预期：**1 秒内**直接出现引导，不再等待。
3. **刷新后重新探测**：刷新页面再翻译一次。预期：重新走一遍探测（同用例 1 的时限内出结果），不卡死。
4. **点「前往设置 AI」**：预期跳到设置页并定位到 AI 区域，密钥输入框获得焦点。
5. **配置错误密钥**（预设选 DeepSeek，密钥填 `invalid-test-key`，这是测试值）：选一句点「翻译」。
   预期：显示中文错误「API 密钥无效或没有权限，请到设置里检查（…服务商原话…）」和「重试」按钮。测完把密钥清除。
6. **取消**：用例 1 加载期间关闭卡片。预期：卡片立即关闭，控制台没有未捕获的错误。
7. **只选一个词**：预期不弹工具条，单击单词仍然弹出释义卡。
8. **手机宽度 375px**：重复用例 1，预期译文卡片是底部抽屉，引导和按钮完整可见、没有横向滚动。
9. 全程收集控制台报错（应为 0 条未捕获错误）。

同时跑一遍 `npm run check`、`npm test`、`npm run build`。

## 交付

写 `docs/reports/verify-M3b.md`（简体中文）：环境（浏览器名称和版本、`Translator` 的真实表现、是否用了模拟）、
每条用例的结果表、发现的问题（按严重程度排序，附复现步骤）、结论（建议「可以提交」或「需要返工」）。
不要做任何改变 git 状态的操作。
