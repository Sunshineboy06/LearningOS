# server-S1b 协议补充与首屏体积报告

**两项协议补充通过，主入口 JS gzip 为 84,961 字节，低于 85,000 字节目标 39 字节。** 已保留中断前正确的实现与测试，并在当前工作区重跑验证。双浏览器联合验收另见 verify-S2 报告。

## 协议与兼容

- 注册、登录和 `/auth/me` 都返回布尔值 `user.mustChangePassword`。正常账号返回 `false`，临时密码登录及恢复会话返回 `true`，改密后再次读取账号得到 `false`。客户端直接使用该字段，也保留对受保护请求随后返回强制改密错误的处理。旧的同步权限探测已移除。
- 同步接受可选的 `word.data.srs.learningSteps`，范围为 JavaScript 安全非负整数。服务端原样存取，客户端推送和拉取都保留该值，包括 `0`。旧记录缺字段时沿用已有的十分钟间隔推断，之后可随着新写入同步。这次无需数据库结构迁移。
- 契约设计文档第 3 节仅补充这两个字段。现有 TypeScript 公共类型和导出签名沿用原定义。

## 主入口体积归因

| 构建 | 主入口 JS gzip |
| --- | ---: |
| core-M6 历史基线 | 81.74 kB |
| 当前 HEAD `e8ffe52`，优化前 | 89,167 B |
| 当前候选，优化后 | **84,961 B** |

以前一阶段报告的 81.74 kB 为历史参考。在同一工作区、同一 Vite runner 下，用只读 `git show` 给基线构建提供 HEAD 中的五个核心源文件，再构建当前候选。两次均从 HTML 入口沿静态依赖计量，并以 gzip level 6 压缩。候选比同环境基线少 **4,206 B**，初始 JS 均只有一个静态入口块。添加测试入口的联合验收构建会改变 Vite 分块，用于浏览器测试，体积以无测试入口的生产构建为准。[分块数据](../../scripts/.cache/verify-S2-bundle.json) · [core-M6 基线](core-M6.md)

- 优化前，Rollup 在首屏渲染账号入口约 11.8 kB、同步引擎约 8.7 kB、内存测试账号约 3.6 kB、账号请求层约 1.8 kB。这些是压缩前各模块的渲染长度，可用于定位，不能直接相加当作 gzip 收益。
- 优化后，主入口保留薄账号门面、三秒健康探测、同步状态订阅及轻量记录工具。真实账号会话和账号请求进入约 3.11 kB gzip 的异步块，只有账号操作、恢复本机会话提示或可用服务的会话确认才触发。同步引擎约 2.25 kB，启用同步或已登录状态计算时加载。假账号约 1.34 kB，显式开启测试模式才加载。
- Dexie v4 迁移保持在首屏，本机用户也要先升级旧数据再使用书架和统计。其所在 `db.ts` 在两次构建中均为 3,940 B 渲染长度，新增迁移不是这次能够转为登录后加载的部分。当前无需调整界面组件即可达到体积目标，剩余余量很小。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check -- --config ./scripts/.cache/svelte.config.verify-S2-runner.mjs` | 退出 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、208 项通过，含 60 项公共契约测试。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/verify-S2-production-final` | 退出 0，主入口 84.96 kB gzip。Vite 仍提示已有延迟加载的 PDF.js 块超过 400 kB。 |
| `python -B -m pytest -q -p no:cacheprovider --basetemp ./scripts/.cache/verify-S2-pytest-resumed server/tests` | 隔离 Python 3.11，SQLite 上 46 项通过，8.62 秒。 |

pytest 覆盖正常及临时账号的布尔值、改密后的状态、旧记录和带学习步数的记录往返，以及非法步数拒绝。Vitest 覆盖移除权限探测、强制改密处理、按需加载后的订阅与状态，以及新旧复习记录兼容。PowerShell 使用 `npm.cmd`，Vite 在 Windows 沙箱使用 runner，Svelte 检查用同一加载器的临时配置。

前端界面、公共契约、依赖清单和 Git 索引均未操作。服务端验证范围为本机 SQLite，ECS 和生产数据库未连接。
