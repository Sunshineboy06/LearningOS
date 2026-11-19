# 任务 core-M6 — Codex：修复 verify-M6 发现的问题，然后复测

来源：你的报告 `docs/reports/verify-M6.md`。这些是总指挥代写的代码，现在交给你作为核心层工程师修复。
可以改 `public/sw.js`、`src/components/offline.svelte.ts`、`vite.config.ts`、`src/lib/ai.ts`；不改契约（`src/lib/types.ts`、
`src/lib/index.ts`）和界面视觉。

1. **【高】P05 普通发布不出现更新提示**：让每次构建产生字节不同的 worker（例如构建时把清单版本写进 `sw.js`，或由插件生成
   `sw.js`），保证 `registration.update()` 能发现新版本。保持「首次安装静默、之后提示用户刷新」的行为。
2. **【高】P04 彻底停服后刷新空白**：找出根因（导航回退后首屏脚本/样式为什么没取到：缓存键、`ignoreSearch`、
   `cache: 'reload'` 存入的响应、导航预加载、还是 controller 时序）并修好。用真实停服验证，不只是模拟断网。
3. **【中】P06 词典独立更新**：联网时（启动和定期）比较本地与远端 `dict/meta.json`，不同就清掉旧词典缓存并重新下载；
   下载中断可重试，失败不影响已缓存的旧词典继续使用（新旧不能混用：要么全新、要么全旧）。
4. **【高】本机转发（vite.config.ts）**：
   - 上游统一超时（60 秒），下游连接关闭/请求中止时销毁上游请求（修 E11、F05 回归）；
   - 收窄：只接受 `POST` 且路径以 `/chat/completions` 结尾；请求头只转发 `Authorization`、`Content-Type`、`Accept`；
     响应头只回传 `Content-Type`、`Content-Encoding`、`Retry-After`（丢弃 `Set-Cookie`、`Location` 等）；不跟随重定向。
   - 写测试覆盖上述行为（可以把转发逻辑抽到一个可单测的模块里，再由 `vite.config.ts` 引用）。
5. **【低】导航回退不吞接口**：service worker 对 `/api/` 路径（含 `/app/api/`）的请求一律不拦截，让账号接口保留真实状态码。

## 复测

修完后以测试员身份重跑：verify-M6 里失败的 P04、P05、P06、E11、F05，以及 `node scripts/e2e/full.mjs` 全量（Chrome、Edge），
`npm run check`、`npm test`、`npm run build`。

## 交付

`docs/reports/core-M6.md`（简体中文）：每个问题的根因、改法、测试证据；全量回归结论。不做任何改变 git 状态的操作。
做完直接接着做 `docs/tasks/core-S2.md`。
