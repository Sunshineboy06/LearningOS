# 任务 core-S2 — Codex：客户端账号与同步

契约：`src/lib/index.ts` 里「Account & sync (S2)」一节和 `src/lib/types.ts` 的 `AccountUser`、`SyncStatus`、`AccountError`。
总指挥已写了占位实现 `src/lib/account.ts`（含 `lo.dev.fakeAccount` 假服务器模式，Antigravity 正在用它做界面）。
你替换它的内部实现，**不改任何导出签名**；假服务器模式保留（只在 `localStorage.lo.dev.fakeAccount === '1'` 时启用），
方便以后做界面测试。服务端接口以 `docs/design/accounts-sync.md` 第 3、4 节和你写的 `server/` 为准。

## 要做的

1. **请求层**：接口地址相对页面 `./api/...`（线上是 `/app/api/...`）；所有改数据的请求带 `X-LO-Client: 1`、
   `credentials: 'same-origin'`；服务端错误码映射到 `AccountErrorCode`，中文提示沿用服务端返回的 `message`。
   `accountAvailable()`：请求 `./api/health`，超时 3 秒，结果缓存到页面刷新。
2. **本地数据改造（Dexie 升级到 v4）**：
   - 生词记录增加 `updatedAt`；删除生词改为写墓碑（或单独的墓碑表），界面层看到的行为不变（`listSavedWords` 等不返回已删除的）；
   - 本机生成一次 `deviceId`；阅读记录按「日期 + 设备」保存，首页统计按日期把各设备求和；
   - 每日目标的修改时间也要记录，参与同步；
   - 迁移要保住老用户的全部数据（写迁移测试：v3 数据库升级到 v4 后内容一致）。
3. **同步**：登录/注册成功后、页面启动（已登录）、每 5 分钟、复习一轮结束、联网恢复时自动同步；同一时间只跑一个同步。
   先推后拉：推送本地 `updatedAt` 大于上次同步点的记录（分批 ≤ 500 条，带 `requestId`，失败重试同一个 `requestId`）；
   再按 `cursor` 增量拉取，按「后写者胜，相等保留本地」合并到本地；拉到的 `word` 记录用本机词典补全 `entry`
   （查不到词条时仍保存，界面显示词头即可）。合并后触发 `onWordsChanged` / `onStatsChanged`。
   `SyncStatus` 如实反映：`pending` 为待上传条数，`offline`、`error`（中文原因）、`signed-out`。
4. **账号**：`register`、`login`、`logout({keepLocalData})`（不保留就清空生词、复习、阅读记录，但**不删文章**，要在 JSDoc 写明）、
   `changePassword`、`deleteAccount`（服务端删除后本机数据保留，账号状态变为未登录）。
   `password_change_required`（403）→ `getCurrentUser` 返回 `mustChangePassword: true`，同步暂停直到改完密码。
   登录过期（401）→ 状态变为未登录，`onAccountChanged(null)`，本机数据保留。
5. **生产环境 AI 转发**：`chatEndpoint` 在页面不是本机地址时，如果 `accountAvailable()` 为真且已登录，
   白名单域名改走 `./api/ai-proxy/<host>/...`；未登录时保持直连（会因跨域失败，报错文案提示「登录后可使用」）。
   注意 `chatEndpoint` 现在是同步函数，需要的话改成内部异步，**导出签名不变的前提下**处理。
6. **本机联调**：让 `npm run start`（vite preview）和 `vite` dev 能把 `/api/*` 转发到本机 `server`（例如环境变量
   `LO_API=http://127.0.0.1:8797` 时把 `/api/...` 转到 `/app/api/...`），写清启动步骤。

## 测试

单元测试（fake-indexeddb + 模拟 fetch）：迁移、墓碑、按设备累计阅读、推拉合并、冲突规则、幂等重试、分批、离线/错误状态、
401 和 403 处理、退出保留/清除。端到端：起本机 `server`（SQLite）+ 生产构建，用两个独立浏览器配置模拟两台设备，
注册 → A 收藏和复习 → B 登录看到同样的生词和到期时间 → B 删除一个词 → A 同步后消失 → 注销账号。
加进 `scripts/e2e/` 作为可重复脚本。另跑 `npm run check`、`npm test`、`npm run build`、`server` 的 pytest。

## 不做

不改界面文件（Antigravity 在做 ui-S2）、不改 `package.json`、不连接 ECS、不做任何改变 git 状态的操作。

## 交付

`docs/reports/core-S2.md`（简体中文）：实现说明、迁移策略、测试结果、联调步骤、遗留问题。
