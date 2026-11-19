# core-M6 修复与复测

P04、P05、P06、API 状态码旁路、E11 和 F05 均在 Chrome 157 与 Edge 158 通过。完整回归首次为 Chrome 69/70、Edge 70/70。Chrome 的 N04 经预热修正后在两款浏览器补测通过。

## 修复与证据

| 项目 | 根因、修复和验证 |
| --- | --- |
| P04 停服刷新 | Vite 静态响应有 `Vary: Origin`。安装时的预缓存请求与带 `crossorigin` 的首屏资源请求在该头上的取值不同，资源回退到已停止的预览服务。已把同源静态应用壳的缓存匹配改为忽略 `Vary`，并在 worker 安装时绑定当前构建清单。实测两边关闭预览监听后均收到 `ECONNREFUSED`，新文档由 worker 控制并挂载书架，耗时分别 68 ms 和 73 ms。仅把 `ignoreVary` 改回 false 的对照组，两边都可取到 HTML 且无法挂载书架。 |
| P05 发布更新 | 旧构建原样复制 worker。现在每次构建生成独立版本并将清单写入 worker，激活只清理其他版本的壳缓存。两个普通构建无需手改 worker 即触发等待和提示。首次安装静默，关闭提示后刷新会再次显示，确认后切到 B 且只保留 B 的壳缓存。 |
| P06 词典更新 | 旧检查只在激活时执行并提前删除旧词典。现在在启动、恢复联网和每五分钟检查元数据，下载新分片到独立缓存并校验 SHA-256 和元数据，完成后一次切换缓存指针，再清理旧缓存并通知页面刷新查词缓存。测试保持同一个 worker，替换词典元数据和 A 分片，在 M 分片注入 HTTP 503，观察到旧版继续可读。解除故障后重试，切到完整的 27 个新文件并清理旧缓存。 |
| API 导航 | worker 在导航回退之前跳过含 `/api/` 路径段的请求。浏览器直接导航到 `/api/probe` 和 `/app/api/probe`，两边均收到接口的 HTTP 401 和原正文。 |
| E11、F05 及代理约束 | 旧代理缺少总截止时间和下游取消传递。现统一设 60 秒，处理下游响应关闭及请求体中途断开。仅转发 POST 的 `/chat/completions` 路径。请求业务头仅保留 Authorization、Content-Type、Accept，响应业务头仅保留 Content-Type、Content-Encoding、Retry-After。上游 3xx 原状态返回且不跟随，丢弃 Location 和 Set-Cookie。全量 E11 在 30,022 / 30,010 ms 显示前端超时、上游连接已结束且重试成功。F05 关闭翻译卡后在 22 / 7 ms 观察到上游取消。4 个本机测试另覆盖头与路径、总超时、响应等待取消及上传中止。 |

浏览器生命周期证据在 [Chrome](../../scripts/.cache/verify-M6/lifecycle-LPqtcI/results.json) 和 [Edge](../../scripts/.cache/verify-M6/lifecycle-E91ikk/results.json)。P08 的独立开发入口和 S01 启动脚本解析也通过。P08 覆盖 Vite 开发模式下真实的离线初始化入口。

## 工程与全量回归

| 命令 | 实际结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.core-M6-runner.mjs` | 退出 0，884 个文件、0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，13 个文件、196 项通过。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/core-M6-build` | 退出 0，179 个模块。主入口 JS gzip 81.74 kB。Vite 报告现有 PDF.js 延迟分块 414.89 kB。 |
| `node scripts/e2e/full.mjs` | 退出 1，Chrome 69 过、1 败，Edge 70 过，两边 0 未测、0 未捕获异常。唯一失败项为 Chrome N04。[完整结果](../../scripts/.cache/verify-full/run-z1SQdh/results.json) |
| `node scripts/e2e/full.mjs --only=N04` | 退出 0，两款浏览器均通过。预热两轮后，20 次切页的 GC 后堆增量分别为 174,052 B 和 183,068 B，保留原 0.5 MiB 趋势阈值。[补测结果](../../scripts/.cache/verify-full/run-jjCxWk/results.json) |

Windows 下默认 Vite 配置加载尝试因上级目录拒绝访问而失败，改用 `runner`，并在临时 Svelte 样式预处理配置中使用同一加载器。外部书生连接回归使用固定假密钥，其余代理边界测试使用本机假上游。测试范围限于本机和公开测试来源。部署、线上代理及 ECS 验收超出本阶段。没有契约或依赖变更请求。工作区已有的其他角色改动归各自维护，Git 索引与历史未操作。
