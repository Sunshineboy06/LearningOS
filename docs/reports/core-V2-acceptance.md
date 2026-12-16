# core-V2 验收（协调者，Claude）

日期：2026-12-16。对象：Codex 的 [core-V2 交付](core-V2.md)。结论：**通过**。

## 代码审阅

逐个读了 `server/index.mjs`、`server/files.mjs`、`server/store.mjs`、`src/lib/storage/*`，以及 `data-backend.ts`、`db.ts`、
`articles.ts`、`lessons-store.ts`、`backup.ts`、`search.ts` 的改动。

- 安全边界符合任务单：只听 127.0.0.1；Host 必须是本机回环加本端口；除匿名 `/health` 外都要 Bearer 令牌；写请求要同源 Origin；
  API 不发 CORS 头；静态路径和对象路径都经过 `inside()`（拒绝 `..`、反斜杠、点文件、Windows 保留名、符号链接）；
  对象上传先校验 SHA-256；原件下载强制 `attachment` + `sandbox`。
- 时间戳：契约里所有 `createdAt/updatedAt/deletedAt` 都是数字，服务端“更新时间必须是整数”的校验不会误伤迁移。
- 写透队列与业务写入在同一个 IndexedDB 事务里提交，回放时 `mute` 防回写，上传期间再改会保留新队列项，逻辑合理。
- 没有发现需要退回的问题。

## 协调者补充（本次改动）

| 文件 | 内容 |
|---|---|
| `package.json` | `"serve:data": "node server/index.mjs"` |
| `vite.config.ts` | `localDataProxy()`：`^/api/v1/` 排在账号网关 `^/api/` 之前转到 `127.0.0.1:${LO_DATA_PORT ?? 5181}`，同源写请求把 Origin 改写成服务地址，其他来源改成 `null`；dev 与 preview 都用。`localDataToken()`：仅 `vite` 开发模式、且设置了 `LO_DATA_DIR`、且开发服务器绑定回环时，从该目录的 `.token` 读出令牌注入页面；构建产物不含令牌。 |
| `components/settings/DataBackendCard.svelte` | 删掉“安装版启动时会自动带起”的错误说法，改成实际启动步骤；没有原件时不再显示“共 1 KB”。 |

开发时连本地数据服务的用法：

```powershell
npm run build
npm run serve:data -- --app dist
```

或者开发热更新时：先运行 `npm run serve:data`，再在另一个终端设置 `$env:LO_DATA_DIR` 为数据目录后运行 `npm run dev`。

## 独立实测

服务起在临时数据目录（scratchpad，测完已删除），不碰用户真实数据。

1. **三项命令**：check `1057 FILES 0 ERRORS 0 WARNINGS`；test `55 passed / 565 passed`；build 入口 360.60 kB，gzip 120.03 kB
   （上限 126.42 kB）。复制、队列、二进制独立分包 3.00 / 0.54 / 0.88 kB。
2. **安全探测（curl）**：匿名 health 200 且 `dataDir: null`；伪造 Host 403；无令牌 401；跨站 Origin 写 403；无 Origin 写 403；
   同源写 200；`%2e%2e` 与 `..%5C` 穿越 404；`/.token` 404；错误哈希上传 422；API 响应无 `Access-Control-Allow-Origin`。
3. **真实迁移**（内置浏览器，`127.0.0.1:5191`，`--app dist`）：页面里新建一门课，点「把浏览器里的数据迁过去」→
   「迁移完成：50 张表……逐表核对一致」，自动切到本地数据服务。数据目录生成 database / objects / knowledge / cache / models /
   backups 和日快照、周快照；FTS 能搜到文章。
4. **写透**：迁移后再建一门课，2 秒内出现在服务的 `spaces` 表里。
5. **换端口恢复**：停掉 5191，同一目录起在 5192，打开后两门课都在；清空该端口本地库再刷新，顶部出现
   「已从本地数据目录恢复 13 条资料。」（进度态一闪而过，由组件测试覆盖）。
6. **离线补发**：停服务后在已打开的页面建第三门课，队列里有 2 条（课程 + 时间线）；服务恢复后 5 秒内队列清空，服务端三门课齐全。
7. **开发代理**：`LO_DATA_DIR` + `LO_DATA_PORT` 启动 dev → 页面含令牌；经代理 health 200、带令牌读 200、同源写 200、
   外站 Origin 写 403、外站 Host 403。普通 `npm run dev`（不设 `LO_DATA_DIR`）页面不含令牌。
8. 测试用的数据目录、两个测试端口的浏览器存储都已清除。

## 没有验证 / 已知问题

- **离线冷启动**：内置浏览器不允许注册 Service Worker（普通 `vite preview` 同样失败，与 V2 无关），所以“断网后重新打开页面”
  只能依赖 Codex 在真实 Chrome 中的 e2e 结果。
- 未在真实 Chrome、安装包、其他操作系统和大体量课程库上复测。
- 普通 `npm run dev` 没有起数据服务时，健康探测经代理返回 500，开发者控制台会有一条资源错误，页面按“未检测到”处理，不影响使用。
- Codex 报告中列出的限制保持：附件 > 64 MiB 不分片；切回浏览器存储期间两端各自修改不会三方合并；时钟偏差、自增主键冲突需人工核对。

## 安装版方案

Codex 建议安装包附带便携 Node 运行 `server/`。这牵涉安装体积、运行时更新和启动器改造，**留给用户决定**；V3（Tauri）同样需要用户批准后才开始。
