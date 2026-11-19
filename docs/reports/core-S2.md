# core-S2 客户端账号与同步

已实现账号接口、Dexie v4 数据迁移、双向同步和本机 API 反代。Chrome 与 Edge 的两套独立浏览器配置通过注册、复习、拉取、删除传播、重启同步及注销测试。

## 实现与迁移

- 账号请求使用相对地址 `./api/...` 和同源凭据。写请求带 `X-LO-Client: 1`。健康检查三秒超时，结果在页面生命周期内缓存。错误码按当前契约映射，服务端有中文消息时沿用原文。401 会清除客户端会话状态并通知订阅者，保留本机学习数据。临时密码触发 403 时暂停同步，改密成功后恢复。仅当 `localStorage.lo.dev.fakeAccount === '1'` 时启用界面用内存假账号。
- 升级事务保留 v3 的文章正文、书架摘要、词条、FSRS 状态、阅读明细、每日汇总、翻译缓存与原有元数据。词条的迁移时间取收藏、语境和最近复习时间的最大值。旧每日汇总登记到本机设备流，原日期汇总保留，用于快速统计。后续每次更新在同一事务内写入设备分项和日期合计。旧每日目标沿用原值，以无可靠历史时间的记录参与首次同步。删除生词写独立墓碑，词本与到期查询继续只返回可见词。
- 同步在登录、注册、页面启动、每五分钟、复习轮次结束及恢复联网时触发。同一页面合并并发调用，支持 Web Locks 的浏览器还在标签页之间串行化账号变动和同步。推送前核对 Cookie 对应的账号。按账号、记录键和上次确认版本识别待传记录，先推后拉。批次上限为 500 条及 1 MiB，发送前持久化 UUID 和请求内容，网络错误及临时拒绝保留该批次。服务端明确拒收的无效批次可在修正本机数据后重建。只有拉取推进游标。客户端后写覆盖，时间相等保留本机，补全词条后触发词本和统计通知。超过 16 KiB 的单条数据留在本机并报错，其他记录继续同步。
- 退出时选择保留或清除本机词本、复习和阅读记录。选择清除时，同时清除旧同步点，并使下次阅读生成新设备标识，防止退出后离线产生的新阅读数覆盖云端旧设备流。通常的退出保留、重启和迁移后重开都沿用设备标识。文章、翻译缓存和每日目标仍保存在本机。注销请求成功后保留本机数据并切到未登录。
- 非本机页面的白名单 AI 目标，只有确认账号服务与会话可用时才走同源 `./api/ai-proxy/...`，带客户端标记。未登录沿用直连，跨域访问失败时提示登录后可使用站内转发。本机转发继续使用 M6 路径。

## 本机联调

在仓库根目录开始。使用已备好 Flask、SQLAlchemy、bcrypt 和 pytest 的 Python 3.11。以下环境变量和数据库仅供本机测试。

~~~powershell
$env:DATABASE_URL = 'sqlite:///scripts/.cache/core-S2-manual.sqlite'
$env:SECRET_RATE_LIMIT = 'local-fixture-s2-no-production-credentials'
$env:REGISTRATION_OPEN = '1'
$env:COOKIE_SECURE = '0'
$env:TRUST_PROXY = '0'
python -B -m flask --app server.app init-db
python -B -m flask --app server.app run --host 127.0.0.1 --port 8797
~~~

另开一个终端，配置 `$env:LO_API = 'http://127.0.0.1:8797'`。普通环境运行 `npm.cmd run start`。本沙箱把该命令拆成两步，以便两段都能加载 runner。

~~~powershell
npm.cmd run build -- --configLoader runner --outDir scripts/.cache/core-S2-build
npm.cmd run preview -- --configLoader runner --outDir scripts/.cache/core-S2-build --port 5180 --strictPort
~~~

开发态使用 `npm.cmd run dev -- --configLoader runner`。Vite 两种启动方式都把根路径 `/api/*` 转到服务端 `/app/api/*`，本机根路径的 Cookie 作用域调整为 `/`。显式访问 `/app/api/*` 时保留原路径和 Cookie 作用域。本机 dev 验证限 API 反代，复用已有 Svelte 预优化沙箱规避参数。开发态完整页面未纳入此次验收。

独立重复双浏览器测试时，把 `VERIFY_PYTHON` 设置为本机 Python 路径，再运行 `node scripts/e2e/core-S2.mjs`。脚本使用临时端口、隔离 SQLite 和独立 Chrome、Edge 配置，结束时关闭自建进程。它在正常生产构建基础上添加仅供验收的契约入口。

## 验证结果

| 命令 | 实际结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.core-M6-runner.mjs` | 退出 0，892 个文件，0 错误、0 警告。临时配置由 `vitePreprocess({ style: { configLoader: 'runner' } })` 提供。默认加载器受 Windows 沙箱上级目录权限限制。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、207 项通过，包含 60 项契约测试。新增测试覆盖 v3 迁移、墓碑、按设备合计、日期及偏好合并、同时间冲突、游标分页、批次持久重试、并发合并、离线与网络恢复、401、403、退出及注销、托管页面 AI 路由。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/core-S2-build` | 退出 0，187 个模块，主入口 JS gzip 89.17 kB。Vite 报告现有 PDF.js 延迟块 414.89 kB。 |
| `python -B -m pytest -q -p no:cacheprovider --basetemp ./scripts/.cache/core-S2-pytest server/tests` | 退出 0，39 项通过，5.98 秒。实际使用项目缓存中的隔离 Python 3.11。 |
| `node scripts/e2e/core-S2.mjs` | 退出 0，Chrome 157 和 Edge 158 均无未捕获异常。本机预览和 dev 的 API 探针通过。A 复习两词后自动推送，B 登录拉到相同释义和绝对到期时间，并读取同步后的每日目标。B 删除一词，A 重启自动拉到墓碑。B 注销后 A 会话失效，两端词本均保留剩余生词。[证据](../../scripts/.cache/core-S2/run-awTykO/results.json) |
| `node scripts/e2e/full.mjs --only=E11,F05,H01,I01,N04,P` | 退出 0，Chrome、Edge 各 10/10 通过，覆盖代理取消、复习、阅读统计、堆趋势和离线用例。[证据](../../scripts/.cache/verify-full/run-8tAf9m/results.json) |

## 遗留与边界

- S1 的账号响应没有临时密码字段，目前用一次不会读取实际记录的权限探测识别。S1 的同步字段也没有 FSRS 的 `learningSteps`，绝对到期时间和可传的复习字段精确同步，少数短期学习步只能按默认间隔推断。已记录字段兼容请求。[提交给总指挥的请求](../requests/core.md)
- 大幅偏离真实时间的设备所写记录可能被服务端压低版本时间，当前推送回执只给汇总数量，无法逐条回写服务端采用的时间。跨设备复习和冲突验证使用正常系统时钟。
- 线上部署、线上 AI 上游和 S2 新界面验收由各自阶段覆盖。本次仅使用本机测试账号和占位密钥，避免接触用户的真实账号服务和配置。公开契约、依赖清单、前端工程师文件与 Git 状态未操作。
