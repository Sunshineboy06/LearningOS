# core-V2 本地数据服务交付与验收

2026-12-16，Windows，Node 24.19.0。V1 验收后开始。Codex 已完成 Node 版服务、核心接入和示例验收，待 Claude 核验并接入开发代理。没有迁移用户自己的资料。

## 首次迁移要用原地址

IndexedDB 按协议、主机和端口隔离。首次迁移应使用保存旧数据的浏览器配置和原来的完整源地址。在新端口看到空库时，不能据此判断旧数据已丢失。迁移时保留原库，建议先从原页面导出包含附件的备份，核对设置页迁移结果后再换端口。

生产构建可直接同源运行。下面命令使用默认端口和数据目录。

```powershell
npm run build
node server/index.mjs --port 5181 --app dist
```

- 首次试用可加 `--data "D:\LearningOS-Data"`。默认目录为 `%USERPROFILE%\Documents\LearningOS-Data`。支持 `%APPDATA%\LearningOS\config.json` 的 `dataDir` 和 `port`，命令行参数优先。静态站点和数据目录需要彼此独立。省略 `--app` 时只提供 API。
- 如果旧资料在 `http://127.0.0.1:5180`，可先关闭旧静态服务，再用 `--port 5180 --app dist` 启动并访问同一地址。原来使用 `localhost` 就继续用 `localhost`。如果仍由旧离线页面控制，请先让新版本离线缓存完成更新并重新打开，勿清除站点数据。开发环境也可由 Claude 按下节在原端口接代理。
- 进入设置的「数据备份」，点击「把浏览器里的数据迁过去」。只有逐表行数、主键和内容，以及对象 SHA-256 全通过才写入 `meta.migratedAt` 并启用复制。重复执行不会新增重复主键或重复文件。取消或不一致时原库保留，目标可能已有部分写入，修正问题后可重试。目标有独有记录时严格核对会失败，不自动删除多出的记录。
- 以后可用另一个端口指向同一个数据目录，页面可自动恢复。请只启动一个服务实例管理同一目录。安装版当前不会自动拉起 Node，现有 C# 启动器和账号服务未修改。

## 给 Claude 的接入项

在 `package.json` 的 scripts 加入 `"serve:data": "node server/index.mjs"`。前端开发和预览都需要将更具体的 `^/api/v1/` 放在账号网关的 `^/api/` 之前，保留原请求路径。配置示意如下，尚未写入或实测共享 Vite 配置。

```ts
const dataOrigin = 'http://127.0.0.1:5181';
const proxy: Record<string, ProxyOptions> = {
  '^/api/v1/': {
    target: dataOrigin,
    changeOrigin: true,
    configure(server) {
      server.on('proxyReq', (out, req) => {
        if (req.method === 'GET') return;
        const host = req.headers.host ?? '';
        if (/^(127\.0\.0\.1|localhost):\d+$/.test(host) &&
            req.headers.origin === 'http://' + host) {
          out.setHeader('Origin', dataOrigin);
        } else {
          out.setHeader('Origin', 'null');
        }
      });
    }
  },
  ...(localAccountProxy() ?? {})
};
// server: { proxy }, preview: { proxy }
```

还需在本机开发 HTML 中注入 `<meta name="lo-service-token" content="…">`。开发可用仅本机启用的 `transformIndexHtml` 从所选数据目录读取 `.token`，预览可直接使用上面的 Node 静态托管。只在 Vite 绑定回环地址、校验访问主机、限制跨域读取且已明确启用本地服务时注入。不要把令牌写进仓库、构建产物、日志或前端环境变量。不得把令牌发给账号网关。未注入时健康探测仍可成功，但不能迁移。建议协调者同步修订设置页关于安装版自动启动的说明。

## 实现与边界

- `server/index.mjs` 只监听 `127.0.0.1`，校验主机和端口、写入来源及 Bearer 令牌，无跨域放行。匿名健康检查将绝对目录置空。请求体上限 64 MiB。错误返回 `error.code` 和中文 `error.message`。静态托管同时更新内存中的 `sw.js` 和 `precache.json` 入口完整性摘要及缓存版本，避免 HTML 注入令牌后离线安装失败。原始附件强制下载并禁止执行。
- `server/store.mjs` 用内置 SQLite、WAL 和事务。复合主键为 JSON 数组字符串。`learning.db` 保存业务记录、删除日志、附件元数据和水位，`search.db` 保存 FTS5 索引。软删除保留 `deletedAt`，物理删除仅留下同步所需主键和时间。未建向量库。
- `GET /api/v1/tables/:tbl` 返回 `{ rows, cursor, more }`。每行含 `id`、服务端单调游标 `updatedAt`、业务版本 `changedAt`，以及 `record` 或 `removed: true`。下页传 `since=cursor`。PUT 支持原始行及 `{record,changedAt}`。额外的 `GET /changes` 返回各表最新游标，`POST /migration` 在核验后登记迁移时间。所有接口使用相同前缀。
- `server/files.mjs` 生成目录、中文 README 和随机令牌。附件临时落盘、校验、按哈希去重并跟踪引用，零引用满七天才清理。每日首次启动用 `VACUUM INTO` 做结构化快照，保留 14 份日快照和 8 份周快照。手动快照单独保留。清单有时间、各表行数及附件数量和字节数。快照不包含附件原件，完整备份需停服后复制整个目录。
- `server/knowledge.mjs` 写出非 raw 笔记，沿用导出格式的 front matter、正文和关联链接。启动和每 30 秒扫描已有笔记路径，外部编辑导入标题和正文并标记 `userEdited`。两边都变动时应用版本留在原路径，外部文件另存并通知。用户自建且未关联的 Markdown 只列入清单，不会删除，也不会自动建笔记。外部任意 YAML 扩展字段不映射到应用模型。
- `src/lib/storage/` 通过 Dexie 三类钩子，在同一 IndexedDB 事务内把待发主键和版本写入 metadata。`lo:v2:` 内部记录不进便携备份或其他浏览器。提交后合并发送，失败保留，在线期间约每 10 秒补发及拉取，启动时也同步。恢复和附件缓存事务禁止回写。健康探测代码随入口加载，复制、附件处理和队列独立分包。已启用本地服务的离线冷启动只需先挂队列。
- 空库启动时忽略自动生成的访问记录等，先取 `/counts` 汇总，分批写回并发出进度，结束移除 `hydration` 再通知。附件先存引用，阅读、课堂取件和完整备份时按需下载并验证。未缓存的原件离线时不可读取。切回 IndexedDB 会停止复制，两端数据保留。停用期间独立修改的两份数据没有自动三方合并。
- 同一主键以较新的 `updatedAt` 为准。没有业务时间的写透记录使用本地变更时间。时间相同的普通写入以后到者为准，同时间物理删除优先。上传期间再次编辑会保留新队列项。设备时钟偏差、两端创建相同数字自增主键或不同主键抢占同一唯一索引仍需人工核对。不同表分批提交，迁移没有跨浏览器和文件系统的全局回滚。单个附件或单条备份记录超过 64 MiB 时请求会失败，当前未实现分片。
- 本机 SQLite 实测支持 `FTS5 tokenize='trigram'`，三字及以上按转义短语匹配，一至二字使用 `instr`。文章合并摘要标题和正文块，另覆盖知识笔记、问题、课堂、对话和课堂附件。全局检索将服务匹配优先合并到可见候选，附件归属课堂，保留课程范围、回收站过滤和本地回退。纯语义模式沿用原逻辑。

## 验证

| 命令 | 本轮结果 |
|---|---|
| `npm run check` | 退出码 0，0 错误，0 警告 |
| `npm test` | 退出码 0，55 个文件，565 项全过，耗时 7.51 秒，含契约 160 项和本轮 14 项 |
| `npm run build` | 退出码 0，5.76 秒，入口 360.60 kB，gzip 120.02 kB |
| `node scripts/e2e/core-V2.mjs` | Chrome 157.0.8103.40，临时配置，页面点击迁移，端口 53978 换为 54386，提示恢复 4 条，文章一致，离线刷新及重启补发通过，未捕获页面异常 |

- 开工前实测入口 356.17 kB，gzip 118.00 kB。最终 gzip 增加 2.02 kB，含并行 UI 更改，距 126.42 kB 上限还有 6.40 kB。复制、队列、二进制分包 gzip 分别 3.00、0.54、0.88 kB。构建仍提示懒加载的 pdf.js 分包 414.89 kB 超过 400 kB。
- 部分 happy-dom 持久化和契约用例没有启动服务，健康探测在标准错误输出记录 `ECONNREFUSED`，已走离线回退，测试通过。`scripts/data-service.test.mjs` 将 `server/*.test.mjs` 引入共享测试范围。`scripts/data-migration.test.mjs` 使用 fake-indexeddb 和 fetch 包装器，正常请求发送到真实随机端口，异常测试模拟断线、回读损坏和行数不符。Chrome 另用真实浏览器 IndexedDB。没有访问用户的浏览器配置、正式数据目录或真实 AI 上游。测试服务已关闭，临时数据和浏览器目录已清理。
- 未改界面、共享契约、包文件、Vite 配置和启动器。没有安装依赖或进行 Git 暂存和提交。并行修改由 Claude 负责，验收时请按文件分别审阅。测试未覆盖安装包、不同操作系统或大规模真实课程库。

## 示例迁移原始结果

在 PowerShell 设置 `$env:LO_SHOW_REPORT='1'` 后运行 `npm test -- scripts/data-migration.test.mjs` 可再生成。以下数据来自本轮全量测试，示例库 50 张表共 11 行，两处附件内容相同，服务存储 1 份。重复迁移两处均命中去重，空库恢复后验证了复合键、自增键、附件按需获取和备份。

```json
{
  "ok": true,
  "tables": {
    "articles": { "source": 1, "target": 1 },
    "articleSummaries": { "source": 1, "target": 1 },
    "words": { "source": 0, "target": 0 },
    "metadata": { "source": 1, "target": 1 },
    "readingRecords": { "source": 0, "target": 0 },
    "readingDays": { "source": 0, "target": 0 },
    "translations": { "source": 0, "target": 0 },
    "wordTombstones": { "source": 0, "target": 0 },
    "deviceReadingDays": { "source": 0, "target": 0 },
    "syncCheckpoints": { "source": 0, "target": 0 },
    "syncAcknowledgements": { "source": 0, "target": 0 },
    "exerciseSets": { "source": 0, "target": 0 },
    "exerciseAttempts": { "source": 1, "target": 1 },
    "materialBlobs": { "source": 1, "target": 1 },
    "materialPages": { "source": 1, "target": 1 },
    "bilingualTranslations": { "source": 0, "target": 0 },
    "chatSessions": { "source": 0, "target": 0 },
    "chatMessages": { "source": 0, "target": 0 },
    "captures": { "source": 0, "target": 0 },
    "flashcards": { "source": 0, "target": 0 },
    "spaces": { "source": 1, "target": 1 },
    "knowledgePoints": { "source": 0, "target": 0 },
    "studyTasks": { "source": 0, "target": 0 },
    "questionBank": { "source": 0, "target": 0 },
    "wrongQuestions": { "source": 0, "target": 0 },
    "exams": { "source": 0, "target": 0 },
    "diagnosticSessions": { "source": 0, "target": 0 },
    "memories": { "source": 0, "target": 0 },
    "timelineEvents": { "source": 0, "target": 0 },
    "aiUsageLogs": { "source": 0, "target": 0 },
    "notifications": { "source": 0, "target": 0 },
    "backups": { "source": 0, "target": 0 },
    "trashItems": { "source": 0, "target": 0 },
    "pageViews": { "source": 0, "target": 0 },
    "dictEnCache": { "source": 0, "target": 0 },
    "lessons": { "source": 1, "target": 1 },
    "lessonAssets": { "source": 1, "target": 1 },
    "objects": { "source": 1, "target": 1 },
    "lessonMarks": { "source": 0, "target": 0 },
    "inquiries": { "source": 0, "target": 0 },
    "insights": { "source": 0, "target": 0 },
    "noteProposals": { "source": 0, "target": 0 },
    "examPlans": { "source": 0, "target": 0 },
    "examSheets": { "source": 0, "target": 0 },
    "listeningProgress": { "source": 0, "target": 0 },
    "writingAttempts": { "source": 0, "target": 0 },
    "expressions": { "source": 0, "target": 0 },
    "skillEvidence": { "source": 0, "target": 0 },
    "speakingReviews": { "source": 0, "target": 0 },
    "knowledgeNotes": { "source": 1, "target": 1 }
  },
  "objects": {
    "files": 2,
    "deduplicated": 1,
    "bytes": 48
  },
  "startedAt": 1797398604568,
  "finishedAt": 1797398604948
}
```

## 安装版建议

建议 V2 安装包随附受支持且验证过的便携 Node 运行时，复用现有 HTTP 服务和页面。用户无需预装 Node，可以先解决现有安装版的端口隔离问题。代价是安装体积增加，需维护运行时安全更新、许可证、单实例、退出回收以及原 5180 地址的接管。启动器还须保留账号、AI 转发等现有路径，当前独立服务仅负责静态页面和本地数据。

若等到 V3 用 Tauri 和 rusqlite，可减少单独的 Node 进程，代价是延后交付并重做数据库、FTS5、备份、Markdown 冲突及迁移校验。建议届时复用上述 API 形状、目录格式和黑盒用例，先在副本做兼容验证。最终安装方案由用户决定。本轮未做打包、Rust 工具链、Tauri、OCR 或本地语音转写。
