# 单个资料文件上限提高到 200 MB

2026-12-17 · [任务单](../tasks/core-import-200mb.md)

## 交付与接入

- `src/lib/import/limits.ts` 已提供 `MAX_IMPORT_BYTES = 200 * 1024 * 1024` 和 `MAX_IMPORT_LABEL = '200 MB'`。按任务单修改解析入口 `src/lib/import/index.ts` 和转换入口 `src/lib/convert.ts`。补回原件复用 `parseFile`。Rust 拖入上限和中文提示同步，双方常量旁有交叉注释。
- 实测发现 Chromium 拒绝内联写入大小为 188,778,449 B 的 IndexedDB 记录，错误中给出的上限为 133,169,152 B。为解决这个额外限制，资料和课堂原件从 64 MiB 起用 `Blob` 存储，小文件沿用 `ArrayBuffer`。导入、补回、恢复、服务缓存与同步均兼容，读取资料的公共接口仍返回 `ArrayBuffer`。保留原表和旧数据。
- `server/index.mjs` 只为经认证的 `PUT /api/v1/objects/<sha256>` 切到 210 MiB 上限。Host、Origin、令牌校验沿用原逻辑，普通 JSON 请求体上限仍为 64 MiB。`server/files.mjs` 检查声明长度和累计字节数，独占创建临时文件，每块计算 SHA-256 并等待写入完成。关闭文件并通过校验后原子改名。去重时也流式校验旧文件，错误和中断会清理临时文件。
- `exportBackupJson({ includeBlobs: true })` 按资料原件和有引用的课堂原件合计容量计算 Base64 填充与 JSON 开销。先扣除最大原件，直到满足 5 亿 Base64 字符及完整 JSON 字符预算。仅对入选原件逐个读取和编码。结果新增可选 `skippedOriginals?: { articleId?: string; title: string; size: number }[]`，大小按字节计。课堂原件按文件名或用途列出。无跳过时省略字段。保留正文、学习数据和实际导出行数，备份格式仍为 v10。
- 单个 Office 条目 64 MiB、总解压 128 MiB、书签网页 8 MiB 的限制不变。单条内容过大时显示「文件里的单个内容过大（例如视频），请删除后再导入」。
- 未改 `src/lib/index.ts`、`types.ts`、`contract.test.ts` 和 UI。请协调者从公共入口导出两个常量、同步界面文案，并在备份结果列出跳过的原件，提醒用户另存。

## 真实文件实测

在系统临时目录生成 32 页图文 PDF，每页一张独立的 1280 × 1536 RGB 图和可抽取的文字。文件为 **188,778,170 B（180.03 MiB）**。测试使用独立浏览器、WebView2 配置、数据库和回环端口，未使用用户资料。测试文件、数据副本和临时目录已经删除。

| 环境 | 实测结果 | 内存口径 |
| --- | --- | --- |
| Vite 开发模式，Chromium 156.0.8078.4 无头单标签页 | 页面选取本地 File，调用公共 `importFile` 到解析及入库返回 **515.3 ms**。32 页、63 块 | Windows 渲染进程工作集，导入前 433.95 MiB，返回时 816.50 MiB，进程峰值 **855.59 MiB** |
| Tauri 调试版，Windows OLE 原生文件拖放 | 同一份 PDF，经 Rust 和 IPC 取得文件 **2,500.5 ms**，完成入库并切到阅读路由 **3,669.6 ms**，检测到首页文字层 **4,306 ms** | WebView2 渲染进程峰值 **1,090.26 MiB**，Tauri 主进程峰值 **1,483.20 MiB** |

浏览器导入计时不含打开阅读器。进入原版 PDF 视图后，按方向键翻页 1 → 2 → 3 → 2，核对页脚、当前页文字层和 1892 × 2677 画布。各页采样像素不同，返回第 2 页后像素与上次相同。桌面端使用 `cargo build --manifest-path src-tauri/Cargo.toml --locked --offline` 编译成功，通过临时开发服务记录从原生放下触发前端事件起的累计耗时，复查入库 32 页及原件字节数。首页文字层以 100 ms 间隔检测。峰值取 Windows 进程生命周期内的最高工作集，浏览器在打开原版前读取，桌面端含首页渲染和读回。各进程峰值不可直接相加。这是单次开发环境结果，未测发布安装包或恰好 200 MiB 的真实文件。

## 备份、恢复与迁移

在浏览器临时库给同一原件存两条不同主键的记录，合计 360.07 MiB。导出 1,907.3 ms，JSON 为 251,726,170 B。保留一条，另一条 `duplicate.pdf` 出现在跳过清单。清空测试原件表后按替换模式恢复并读回耗时 940.4 ms。用 `migrateToLocalService` 迁移到独立服务并核对，返回 `ok: true`，1 个对象、188,778,170 B、2,327 ms。原文件、恢复读回和服务端对象 SHA-256 一致。

```text
28bb0735e09b37c2cea37147f31917b374a63bf1e70a71de086454f41ab2b55b
```

第一次迁移时，把大 Blob 转为内存请求体导致 Playwright 的调试管道超出字符串上限。已改为计算摘要后直接上传 Blob，上述结果来自完整复测。

## 回归与边界

- 单测模拟 60 MiB 导入、转换、补回 PDF，200 MiB 导入和转换，200 MiB + 1 B 拒绝。Office 测试覆盖伪造声明大小、累计解压和对外错误提示。
- 本机 HTTP 测试实传 70 MiB 成功，摘要不符返回 422，声明或分块实传 210 MiB + 1 B 均返回 413。断开、超限和校验失败均无临时文件残留，已保存内容可读且摘要正确。普通表接口声明 65 MiB 返回 413。
- 备份单测用模拟引用覆盖只跳过最大一项、跨表连续跳过、无引用对象排除、恢复后空白扫描资料显示缺原件。保留正文的资料仍可精读。跳过的二进制文件需另行保留，可用现有流程补回。
- 桌面端仍整份读取并经 IPC 返回，内存消耗较高。JSON 备份仍需在内存构造字符串，本次验证的是便携 JSON 恢复到已清空原件的测试库，未验证超大本地安全快照写入或已有大量原件时的覆盖恢复。没有修改本地快照格式。

## 全量验收

两份任务共用同一轮验收。Windows 下用 `npm.cmd` 调用 npm，三条命令退出码均为 0。以下保留检查输出、测试汇总和构建关键行，省略逐文件清单。

```text
> learningos-next@0.1.0 check
> svelte-check --tsconfig ./tsconfig.json --fail-on-warnings

Loading svelte-check in workspace: c:\Users\21715\Desktop\learningosNext
Getting Svelte diagnostics...

svelte-check found 0 errors and 0 warnings

> learningos-next@0.1.0 test
> vitest run

 Test Files  79 passed (79)
      Tests  739 passed (739)
   Start at  20:55:48
   Duration  12.08s (transform 18.15s, setup 12.53s, collect 58.65s, tests 59.37s, environment 134.14s, prepare 19.16s)

> learningos-next@0.1.0 build
> vite build
vite v7.3.8 building client environment for production...
✓ 452 modules transformed.
dist/assets/index-D9Hb49eC.js                                       371.04 kB │ gzip: 123.87 kB
dist/assets/pdf-B9xD6m9y.js                                         414.89 kB │ gzip: 123.13 kB
(!) Some chunks are larger than 400 kB after minification. Consider:
✓ built in 8.18s
```

`dist/index.html` 引用的首屏 JS 为 **123.87 kB gzip**，低于 126.42 kB。Vite 对按需加载的 PDF 分块给出体积提示，未调整警告阈值。Vitest 中 `persistence.test.ts` 和 `contract.test.ts` 的标准错误输出包含本机 3000 端口的 `ECONNREFUSED` / `EACCES`，相关用例均通过。未改测试环境或公共契约，未装依赖，未执行改变 Git 状态的命令。
