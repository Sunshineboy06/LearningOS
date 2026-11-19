# Core M1 acceptance test request

The coordinator-owned contract test needs a local test transport for the generated dictionary.
Happy-dom defaults to `http://localhost:3000/`, and Vitest starts no server serving `public/dict/`
at that URL. Please configure a test-only base URL and handle its `dict/[a-z].json` fetches by
reading the matching generated files. The production `lookup(word)` continues to load shards
through `fetch(new URL('dict/x.json', document.baseURI))`.

Please also change the probe from `lookup('Consolidated')` to `lookup('Consolidates')` in the
round-trip test and keep its existing assertions. ECDICT has a distinct adjectival
`consolidated` entry (BNC rank 10,612). M1 gives case-insensitive headwords priority over
inflection maps. `Consolidates` exercises inflection to `consolidate` and the existing assertion
still verifies that `consolidating` is a saved form.

Public signatures and types stay the same.

## core-S2 服务端字段请求

- 请在 S1 账号响应的 `user` 中返回 `mustChangePassword: boolean`。前端已有该可选字段。当前客户端需要额外调用受保护的同步路由才能判断临时密码状态。明确返回布尔值后，可以去掉这次权限探测。
- 请允许服务端同步协议的 `word.data.srs` 接收可选的非负整数 `learningSteps`。S1 当前拒绝该字段。客户端已完整保存本机 FSRS 状态和跨设备传输的绝对到期时间，并根据默认十分钟间隔尽可能恢复短期学习步。已进入第二步后再评「困难」时，现有协议的时间和状态字段无法唯一识别原学习步。允许此字段后可精确传递，旧记录仍按当前兼容方式读取。两项都可保持 `src/lib/index.ts` 的现有签名。
