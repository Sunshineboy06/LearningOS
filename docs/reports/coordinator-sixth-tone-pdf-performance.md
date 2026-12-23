# 英语日报切换 Sixth Tone 与 PDF / 长文阅读性能优化

日期：2026-12-23

## 一、英语日报改用 Sixth Tone

- `src/lib/ice/bookshelf.ts`
  - 默认英文来源从 Quanta Magazine 换成 Sixth Tone RSS：`https://api.sixthtone.com/cont/output/rssApi`。
  - 旧默认源配置（含人民网英文版、`paper.people.com.cn + Quanta` 等）会自动迁移到新默认源；用户设置中残留的 `en.people.cn` 会一并移除。
  - 每日推送状态键升级为 `ice.bookshelf.status.v4`，切换后当天会重新抓取一次。
  - 旧默认 Quanta 推送在来源未保留时隐藏；若用户手动保留 Quanta，仍可正常显示。
  - 修复 RSS `<link><![CDATA[...]]></link>` 解析：之前 `cleanText` 会把整段 CDATA 链接清空，导致 Sixth Tone 这类 RSS 抓不到文章。
  - Sixth Tone 文章链接带标题且会 302 到 `/news/<id>`；现在发现链接时统一规范化成 `https://www.sixthtone.com/news/<id>`，避免桌面本地服务严格禁止跳转而失败。
- `src/components/reading/DailyPushPanel.svelte`：默认来源说明改为「Sixth Tone 英文日报」。
- `src/lib/ice/services.test.ts`
  - 更新默认源与迁移断言，覆盖旧默认源迁移及 `en.people.cn` 清理。
  - 新增 Sixth Tone RSS 解析测试与完整抓取测试，确认只请求 RSS 和规范化后的文章 URL。
- `src/lib/ice/bookshelf-cleanup.test.ts`：新增测试确认旧 Quanta 默认推送在切换后隐藏、手动保留 Quanta 时恢复显示。

### 真实网络核对

- `https://www.sixthtone.com/rss` 实际会永久重定向到 `https://api.sixthtone.com/cont/output/rssApi`，因此默认源直接使用最终地址。
- 通过本地数据服务（隔离临时目录）实测：
  - 抓取 RSS：HTTP 200，返回 XML 约 41.8 KB。
  - 抓取规范化文章 `https://www.sixthtone.com/news/1019421`：HTTP 200，返回 HTML 约 36.9 KB。
  - 页面正文可用 Readability 正常提取（标题、约 5,787 字符正文、11 个段落）。

## 二、PDF 阅读性能优化

- `src/components/reader/PdfPageCanvas.svelte`
  - 渲染分辨率从强制 1.5–2.5 倍改为匹配物理像素：`clamp(devicePixelRatio, 1, 2)`，不再在 1x 屏额外超采样。
  - 去掉每页额外的离屏 canvas 创建和整页复制，直接渲染到可见 canvas，减少近一半绘制开销与双倍画布内存。
- `src/components/reader/PdfCanvasReader.svelte`
  - 连续滚动虚拟化不再预渲染上下各一页，只挂载当前落在视口内的页面，降低滚动时的并发渲染与内存峰值。
- `src/components/reader/PdfCanvasReader.test.ts`
  - 更新画布比例断言为 1–2 倍物理像素，并新增高 DPI（3x）封顶 2x 的测试。
- `src/views/ReaderView.svelte`
  - 为文本视图的 `.reader-block`、行内译文及 Markdown 视图的顶层块添加 `content-visibility: auto` 与 `contain-intrinsic-block-size: auto 1.8em`，长文章滚动时跳过屏幕外段落的布局与绘制。

## 三、验证结果

- `npm run check`：1671 files，0 errors，0 warnings。
- `npx vitest run --maxWorkers=2`：239 个测试文件、2115 个测试全部通过。
- `npm run build`：构建成功（8.79s）。
- Playwright 隔离浏览器实测（dev-isolated 5174，DPR 1.25）：
  - 导入并打开示例 PDF：页面正常绘制完成，无报错；canvas 宽高比 1.2503，符合物理像素渲染，不再超采样到 1.5 倍。
  - 合并生成 30 页 PDF：打开时只挂载第 1 页；滚动到底部后只挂载第 30 页且渲染完成，画布比例保持 1.25，验证大页码虚拟化。
  - 导入 800 段长文本：800 个段落均为 `content-visibility: auto`、`contain-intrinsic-block-size: auto 34.2px`，长文按视口延迟渲染生效。
- 英文日报 RSS 与文章抓取已通过临时本地数据服务和真实网络验证。

## 四、未做的事

- 未提交代码。
- 未重新打包或安装 Beta；改动仅在本地工作区。
