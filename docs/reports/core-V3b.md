# V3b 本地语义检索验收记录

2026-12-17，工作区基于 5f8ed41，并行有界面改动。没有修改 Svelte、契约或 CSP，没有提交、暂存或打安装包。

## 实现

- 使用 Xenova/multilingual-e5-small 的 q8 权重，前缀为 `query: ` 和 `passage: `，均值池化并归一化。专用 Worker 在第一次需要向量时才导入 transformers.js。切换功能包时先终止旧 Worker。
- 课堂已确认笔记、板书和照片文字、转写、足迹提问、知识笔记、资料分段均参与。英文文章沿用 loadRetrievalChunks 分段，支持中文问英文。每段 384 维 Float32 原始向量占 1536 B。相同来源及文本用 SHA-256 标识，变更按事务提交去重，仅待计算部分每批最多 4 段空闲执行。浏览器版主要实体删除或软删时在原事务删除关联向量。页面分段、编辑和服务端向量在提交后立即排队清理，查询等待已提交的变更。跨库清理没有分布式事务原子性，重开时会再次核对。
- 浏览器 Dexie v11 新表 semanticVectors，不进入外发队列、迁移或学习备份。服务端独立 database/vectors.db，不进主库快照。卸载保留可重建索引。课内证据只在原范围做 BM25 与向量的倒数排名融合。全局 semantic/all 结合已有可见候选，关键词模式不启动向量查询。缺包、空库、推理失败回退旧逻辑。
- 服务端 /api/v1/models 复用令牌及来源检查。只收包名和来源枚举，固定仓库版本及文件清单，按大小、LFS SHA-256 或 Git blob SHA-1 校验，整个临时目录校验成功后改名。前端取消关闭响应，服务停止上游请求并清理。浏览器使用 Cache Storage 和最后写入的完成标记。scripts/prepare-tauri.mjs 仅补齐服务资源复制清单，未执行打包。
- **用户本轮明确授权的例外**。初始源仅 hf-mirror.com 和 huggingface.co。实测镜像 308 到官网，官网 302 到 us.aws.cdn.hf.co。仅桌面服务及隔离实测允许官网返回的这个确切 HTTPS 主机、Xet 路径和带签名、未过期的 LFS 跳转，不再跟随下一跳，不转发令牌，仍核对固定 SHA-256。浏览器不能验证跨域跳转，使用 redirect:error，因此遇到上述线路会中文报错并清理，需改用桌面服务。没有后台安装、自动更新或外部 ORT 请求。
- 测试包括确定性向量的混排、增量、删除、三类降级、前缀、取消、Worker 内主动尝试网络被拦截、服务鉴权、异常跳转和坏文件清理。浏览器性能测试使用隔离入口，未打开用户应用或访问真实网关。项目自带网关单测仅用其自建回环测试服务。

## 真实模型实测

运行 `node --use-env-proxy scripts/e2e/local-models.mjs embedding --install`，仅该进程使用本机系统代理并绕过回环地址。空 Chrome 配置及随机端口 59099，临时目录随测试清理。模型 135,392,016 B。在 3 条目标材料和 97 条其他主题英文短段上，从写入到 100 段索引完成 **9617.8 ms**，含冷启动、空闲等待及服务存储。随后浏览器进入离线状态，单次 globalSearch 的 semantic 模式、仅资料，均标记 embedding。

| 查询 | 实际命中 | 排位和相似度 | 耗时 |
| --- | --- | --- | --- |
| 植物怎样利用阳光制造养分 | Photosynthesis enables plants to convert sunlight into chemical energy stored in sugars. | 第 2，0.822 | 24.1 ms |
| 低温下液体水为何变成固体 | 当气温跌至冰点以下，水会凝固成冰。 | 第 1，0.884 | 19.2 ms |
| 函数瞬时变化率怎么求 | The derivative is the instantaneous rate of change of a function with respect to its input. | 第 1，0.817 | 16.5 ms |

第一问误将结冰段排第一（0.830），第三问也有结冰段排第二。小样本只证明召回路径可用，相似度阈值 0.8 仍会带来误召回。大规模库的内存与耗时未测。未验证实际安装版。

## 依赖、体积与命令

唯一新增直接依赖 `@huggingface/transformers@3.8.1`，本机该包 48,306,100 B，node_modules 文件合计从 178,130,967 增至 567,060,781 B，含传递依赖净增 388,929,814 B。现有依赖版本逐项比较未改变。安装使用 --ignore-scripts。public/tts 为 ORT Web 1.20.1 非 JSEP，依赖锁定 1.22.0-dev.20250409-89f8206ba4 的 JSEP，二进制和加载器不兼容。单独发布 dist/ort/ 的 .wasm 21,596,019 B 和 .mjs 44,484 B，共 21,640,503 B。确认 precache.json 无 ./ort/，assets 下无第二份 WASM。新增独立构建文件按未压缩字节计，transformers.min 888,173，inference.worker 3,603，packs 6,342，runner 1,485，semantic 5,849。

| 命令 | V3b 阶段实测 |
| --- | --- |
| npm run check | 退出 0，0 错误 0 警告 |
| npm test | 退出 0，75 文件 703 项全通过，20.18 s |
| npm run build | 退出 0，15.70 s，入口 index-BWRi6nlb.js 370,057 B，gzip 123,445 B（Vite 123.45 kB），低于 126.42 kB。有超过 400 kB 的分块提示，pdf 为 414.89 kB。 |

## V3c 联调补测

通过 `node scripts/e2e/local-models.mjs embedding --install` 在空端口 55452 复测，这次由页面公开接口 installLocalModel 调用服务，未设置进程代理变量。安装返回 187 条进度事件，100 段耗时 4537.4 ms，三次离线查询分别 21.6、22.3、21.6 ms，排名和相似度与第一轮相同。移除后 available=false、indexed=0、pending=0。两轮都含模型首次加载，时间受本机缓存及并行负载影响，不宜据此推算固定速度。

本机有时官网直连超时。服务只在用户安装且连接失败时，尝试读取 Windows 已启用的回环代理（仅 127.0.0.1 及合法端口），为这次安装单独创建 HTTPS Agent，不改系统、页面或进程全局设置。模拟首次连接超时后，确实通过本机代理读回并验证了 658 B 的官网配置。常规 tokenizer 文件独立实测 17,082,730 B，SHA-256 通过。签名跳转、断开连接清理临时文件、浏览器缓存成功与失败均有专测。

并行转写占用 Worker 时，检索即时使用原有降级路径。服务端初始化会等待新端口资料恢复，避免先用空库覆盖可重建索引。最终合并命令和产物见同目录 core-V3c.md。
