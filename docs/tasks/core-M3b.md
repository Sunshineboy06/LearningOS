# 任务 core-M3b — Codex：浏览器翻译引擎会卡死（返工）

core-M3 已验收并提交（`Accept M3`）。AI 中文报错实测正确，翻译接口、缓存、测试都很好。

## 问题（总指挥实测）

在 Claude 桌面应用的内置浏览器（Chromium，存在 `self.Translator`）里，没有配置 AI 时选一句点「翻译」：
`Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' })` **一直不返回**（5 秒、45 秒都没结果，
推测是国内网络下连不上模型服务）。`translateText` 在 `browserEngine()` 里无限等待，界面的译文卡片
**永远停在加载骨架**，用户既拿不到译文，也看不到「去设置 AI」的引导。`translationEngines()` 同样会挂住。

## 要求

1. `availability()` 加超时（建议 1500ms）：超时视为不可用，`translationEngines().browser` 返回 false。
2. `create()`（可能触发模型下载）和 `translate()` 加总超时（建议 20 秒，可调常量）：超时视为浏览器引擎失败，
   按现有逻辑落到 `aiError ?? AiError('no-key', …)`，让界面显示引导。超时后要取消/销毁会话，不留悬挂的 promise。
3. 同一页面会话里，浏览器引擎一旦超时或失败，记住结果（模块内标记），后续翻译直接跳过它，不要每次都再等一轮；
   页面刷新后重新探测。
4. 用户的 `signal` 取消仍然优先，立即结束。
5. 测试：mock 一个永不返回的 `availability`、永不返回的 `create`、下载中再成功，验证超时、记忆、取消。

## 完成标准

同 `AGENTS.md`。三条命令通过，写 `docs/reports/core-M3b.md`（简体中文）。
