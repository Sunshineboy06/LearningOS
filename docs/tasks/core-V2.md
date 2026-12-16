# 任务 core-V2 — Codex：本地数据服务与独立数据目录（LearningOS-Data）

**前置：core-V1 交付并验收后再开始。** 方案依据 `docs/design/vision.md` 第五节「第一步：先解耦数据」。
契约：`src/lib/types.ts` 的 `DataBackendStatus` / `MigrationProgress` / `MigrationReport`，`src/lib/index.ts` 的
「Local data service & migration (V2)」导出，桩在 `src/lib/data-backend.ts`。**不改导出签名。**

## 要解决的问题

数据现在只在浏览器 IndexedDB 里，按「源」（协议+主机+端口）隔离：端口一换、换浏览器、清缓存，数据就“消失”。
目标：数据落到用户可见、可自定义位置的 `LearningOS-Data/`，浏览器只是缓存；任何端口、任何浏览器打开都能恢复。

## 硬约束

- **零新 npm 依赖**：用 Node ≥ 22 自带的 `node:sqlite`（`DatabaseSync`）和 `node:http`。本机 Node 24.19 已验证可用；
  FTS5 请在实现第一步写测试确认（含 `tokenize='trigram'`，中文子串检索要能用），不可用时报告并改用 `unicode61` + 前端分词。
- 只监听 `127.0.0.1`；校验 `Host` 必须是 `localhost:<port>` 或 `127.0.0.1:<port>`（防 DNS rebinding），写接口校验 `Origin`
  同源；每个数据目录生成一个随机 token（存 `LearningOS-Data/.token`），服务把它注入它自己托管的 `index.html`
  （`<meta name="lo-service-token">`），API 要求 `Authorization: Bearer <token>`。外站页面拿不到 token。
- 服务**同时托管前端静态文件**（`--app <dist 目录>`），这样页面与 API 同源，无 CORS；开发时 Vite 用 proxy（由协调者在
  `vite.config.ts` 加，你在报告里写需要的 proxy 配置）。注意开发服务器现有的 `^/api/` 代理会转到账号网关
  （`localAccountProxy`），`/api/v1` 需要排在它前面单独转到 5181，否则会被网关吃掉；报告里写清楚顺序。
- 不改 `package.json`：需要的 npm script 写进报告，由协调者加（建议 `"serve:data": "node server/index.mjs"`）。

## 1. 目录与配置（`server/**`）

```
LearningOS-Data/
├── database/   learning.db（结构化） search.db（FTS5） vectors.db（预留，本任务不建）
├── objects/    documents/ images/ audio/   按 sha256 前两位分子目录：objects/images/ab/abcdef….jpg
├── knowledge/  courses/ reflections/ english/   KnowledgeNote 的 Markdown 镜像
├── cache/      thumbnails/ previews/ temporary/   可随时清空
├── models/     tts/ asr/ ocr/ embedding/   预留给 V3 功能包
└── backups/    snapshots/ manifests/
```

- 数据目录默认 `%USERPROFILE%\Documents\LearningOS-Data`；可用 `--data <dir>` 或配置文件
  `%APPDATA%\LearningOS\config.json`（`{ "dataDir": "...", "port": 5181 }`）指定。首次启动自动建目录和 `README.txt`（中文说明每个目录是什么、哪些能删）。
- `server/index.mjs` 启动参数：`--data`、`--port`（默认 5181，与 `LOCAL_SERVICE_PORT` 一致）、`--app`。

## 2. 存储模型

- `learning.db`：通用记录表 `records(tbl TEXT, id TEXT, json TEXT, updated_at INTEGER, deleted_at INTEGER, PRIMARY KEY(tbl,id))`
  + `(tbl, updated_at)` 索引；`blobs(sha256 PK, kind, mime, size, path, ref_count, created_at)`；`meta(key PK, value)`（schema 版本、迁移时间）。
  开 WAL；写入用事务。Dexie 表名即 `tbl`，复合主键序列化为 JSON 数组字符串。
- `search.db`：FTS5 表 `docs(tbl, id, title, body)`，覆盖 articles（标题+块文本）、knowledgeNotes、inquiries、lessons（标题+笔记）、
  chatMessages、lessonAssets（识别文本/转写）。记录写入时同步更新索引。
- `objects/`：内容寻址，同 sha 只写一次（写临时文件 → 校验 sha → rename）；引用计数归零的文件延迟 7 天清理。
- `knowledge/`：`knowledgeNotes`（layer ≠ raw）写入时同步写 `<path>`（front matter 同 `exportKnowledgeMarkdown`）。
  启动和每 30 秒扫描 mtime：文件被外部（如 Obsidian）改过且应用内自上次写出后未改 → 导入为用户编辑（`userEdited = true`）；
  两边都改了 → 保留应用内版本，把外部版本另存为 `<名称>（外部修改 <时间>）.md` 并记一条通知。不删除用户的文件。
- `backups/`：每天第一次启动用 `VACUUM INTO` 生成 `learning.db` 快照 + manifest（时间、各表行数、objects 总量），保留最近 14 份
  日快照 + 8 份周快照。

## 3. HTTP API（`/api/v1`，JSON）

| 方法 路径 | 作用 |
|---|---|
| `GET /health` | `{ ok, version, dataDir, schema }`（不需要 token，但不含敏感信息） |
| `GET /tables/:tbl?since=<updatedAt>&limit=` | 增量拉取（含 tombstone） |
| `PUT /tables/:tbl` | 批量 upsert `{ rows: [...] }`，返回写入数 |
| `DELETE /tables/:tbl/:id` | 物理删除（回收站清空时用） |
| `GET /counts` | 各表行数 |
| `PUT /objects/:sha256` | 上传二进制（服务端校验 sha），`?kind=images&mime=` |
| `GET /objects/:sha256` | 取二进制（带正确 Content-Type、可缓存） |
| `GET /search?q=&tbl=&limit=` | FTS5 检索，返回 `{ tbl, id, title, snippet, score }[]` |
| `POST /backup` | 立即快照 |
| `GET /knowledge/files` | knowledge 目录文件清单（供界面显示“在 Obsidian 中打开”的路径） |

请求体上限 64 MB；错误统一 `{ error: { code, message } }`，message 为中文。

## 4. 前端接入（`src/lib/data-backend.ts` 及新的 `src/lib/storage/**`）

**不重写各业务模块。** Dexie 继续作为页面内的工作库（快、离线可用），服务是持久的事实来源：

1. **探测**：页面启动时若读到 `<meta name="lo-service-token">` 或 `/api/v1/health` 可达，即 `serviceAvailable`。
2. **写透复制**：对所有表挂 Dexie `creating/updating/deleting` 钩子（或 `dexie` 的 `table.hook`），把变更放入一个持久化的
   出站队列（metadata 表里记水位），批量 `PUT` 到服务；`Blob` 字段先上传到 `/objects` 再以 `{ $blob: sha256 }` 引用替换。
   离线或服务挂掉时排队，恢复后补发。
3. **启动水合**：IndexedDB 为空（新端口/新浏览器）而服务有数据时，全量拉取写回 Dexie（blob 按需懒取并缓存），完成前今天页显示
   “正在从本地数据目录恢复…”（界面由协调者做，已接好）。水合期间 `getDataBackendStatus()` 返回
   `hydration: { done, total }`（行数，`total` 取服务 `/counts` 之和），每写完一批调用一次 `onDataBackendChanged`
   的通知；结束后不再返回该字段并再通知一次。之后按 `since` 增量拉取，
   解决多标签/多浏览器同时使用：以 `updatedAt` 较新者为准，冲突写进报告说明策略。
4. `migrateToLocalService`：把现有 IndexedDB 全量导出上传 → 逐表核对行数和 blob sha → 写 `meta.migratedAt`，返回 `MigrationReport`。
   **不清空 IndexedDB。** 可重复执行（幂等）。`setDataBackend('local-service')` 打开写透复制；`'indexeddb'` 关闭（数据留在两边）。
5. `globalSearch` 在服务可用时优先用 `/search` 的 FTS5 结果，再与本地结果合并去重；不可用时保持现状。
6. 所有这些代码懒加载：服务不可用时首屏不加载复制模块。

## 5. 与安装版的关系（报告里给出建议，不要自己改 launcher）

安装版目前由 `launcher/LearningOS.cs`（C# 静态服务器）提供 5180 端口，用户机器上没有 Node。请在报告里比较两种做法并给出推荐：
(a) 安装包附带便携 `node.exe` 运行 `server/`；(b) 等 core-V3 的 Tauri 壳用 Rust（rusqlite）实现同一套 API。
**本任务只交付 Node 版服务和前端接入**；无论哪种做法都要保证 API 形状一致，便于以后替换实现。

## 6. 测试

- 服务端（`server/*.test.mjs`，vitest node 环境，起在随机端口 + 临时目录）：Host/Origin/token 校验、批量 upsert 与增量拉取、
  tombstone、对象上传 sha 校验与去重、FTS5 中英文检索、knowledge 镜像双向同步与冲突另存、快照与保留策略。
- 前端（fake-indexeddb + mock fetch）：写透队列（含离线补发）、blob 引用替换与还原、空库水合、迁移报告行数核对、幂等迁移。
- `contract.test.ts` 通过。

## 交付

`docs/reports/core-V2.md`（简体中文）：做了什么、没做什么及原因、三条命令实测结果、FTS5 可用性结论、一次真实迁移的
`MigrationReport`（用示例数据）、首屏体积前后、需要协调者加的 npm script 与 vite proxy、安装版方案建议。

不改界面文件，不改 `package.json`，不装依赖，不改变 git 状态。全程简体中文。

---

## 之后（core-V3，需用户批准后才开始，现在不要做）

Tauri v2 壳（需安装 Rust 工具链）、一体化标题栏、全局快捷键呼出 AI、本地 OCR / 语音转写 / 语义检索功能包
（按需下载到 `models/`，不在首包内）。协调者会在用户确认依赖后另写任务单。
