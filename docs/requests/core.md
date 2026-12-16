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

## core-V1 回收站

请协调者将 types.ts 的 TrashEntityType 追加 `'lesson' | 'note' | 'exam_plan'`，并补设置页标签。核心层已处理这三种运行时记录，当前按 AGENTS.md 保持契约文件原样，类型合并后可移除 study-trash.ts 的内部兼容转换。

## core-V1 搜索跳转

核心已按交接文档返回 `/spaces/<id>?tab=lessons&lesson=<id>`。当前 App.svelte 的课程路由只读 tab 和 mode，课堂详情使用 `/lessons/<id>`。请协调者将带 lesson 参数的课程路由映射到对应课堂详情，或明确能否统一改用详情地址。SearchView.svelte 的筛选标签也请补上课堂、提问和笔记。
