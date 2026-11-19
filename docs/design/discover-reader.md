# 站内阅读与练习适配方案（D 系列）

状态：草案（2026-11-19，总指挥）。用户决定：发现页的网站要能**在应用里浏览**，并且**统一浏览标准**；
网站自带的练习（理解题、填空、配对、讨论题、听写等）也要**适配进应用**。

## 1. 原则

- **不嵌入原网站**（iframe）。多数网站禁止被嵌入；嵌进来也读不到文字，查词、收藏、朗读、翻译全部失效。
- **列表 → 阅读页**：在应用里列出网站的最新文章（优先 RSS / Atom，其次网站公开的列表页），点开后抓取原文，
  提取正文，用现有阅读页打开。所有站内文章与导入文章是**同一种 `Article`**，进书架、可离线。
- **统一浏览标准**（每篇都一样）：
  - 字体、行宽、配色沿用阅读页和四套主题；查词、收藏、朗读、整句翻译全部可用；
  - 顶部固定显示：来源网站、原文链接、发布日期、难度（网站标注的级别优先，否则按词汇覆盖率估算）；
  - 只保留正文、正文配图、音频；去掉广告、导航、评论、分享按钮、订阅弹窗；
  - 练习统一放在正文之后的「练习」区，用应用自己的组件呈现（见第 3 节）；
  - 抓不到的网站（登录、付费墙、需 VPN、脚本渲染）统一标「外部打开」，点了在浏览器打开，再用小书签导入。不出现白屏或半成品。
- **只抓发现页名单里的网站**（与 AI 转发一样维护一份白名单 `shared/discover-sources.json`），只抓用户点开的那一篇，
  不批量爬取；遵守 robots.txt；抓下来的内容只存用户本机，服务器不保存。

## 2. 抓取通道

| 运行环境 | 通道 |
|---|---|
| 本机（`npm run start` / 桌面安装版服务开着时） | 同源转发 `/fetch/<host>/<path>`，由 `scripts/ai-forwarder.mjs` 同类的本机转发实现，只放行白名单、只 GET、限大小与超时 |
| 线上 `/app/` | `GET /app/api/fetch?url=`，**必须登录**，白名单、只 GET、单篇 ≤ 2 MB、上游超时 20 秒、每用户每分钟 30 次、每日上限；不缓存正文 |
| 都不可用（离线、未登录） | 列表和文章显示「需要连接本机服务 / 登录后可用」，已读文章照常离线可看 |

流量估算：正文 HTML 50–300 KB（gzip 后约 1/4），RSS 10–50 KB。线上每抓一篇约 20–80 KB 下行 + 同量上行转发。

## 3. 练习适配

每个网站写一个**适配器**（`src/lib/discover/sources/<id>.ts`）：给出列表地址、文章正文选择规则，以及把该站练习
提取成下面的统一格式。适配器之外的通用规则处理没有练习的网站。

```ts
type Exercise =
  | { kind: 'choice'; prompt: string; options: string[]; answer?: number }        // 阅读理解单选
  | { kind: 'truefalse'; prompt: string; answer?: boolean }
  | { kind: 'gapfill'; text: string; blanks: { answer?: string; options?: string[] }[] }  // 完形/填空，text 内用 {{1}} 占位
  | { kind: 'matching'; left: string[]; right: string[]; answer?: number[] }      // 词与释义配对
  | { kind: 'order'; items: string[]; answer?: number[] }                         // 句子/段落排序
  | { kind: 'discussion'; prompt: string }                                        // 开放讨论题
  | { kind: 'dictation'; audioUrl: string; start?: number; end?: number; answer: string }
  | { kind: 'vocab'; items: { word: string; gloss?: string; example?: string }[] }  // 生词表，一键收进词本
interface ExerciseSet { title: string; source: 'site' | 'generated'; exercises: Exercise[] }
```

- **有答案**的题目在本机判分，显示对错和正确答案；**没有答案**的（讨论题、网站不公开答案的）配置了 AI 时可让 AI 点评，
  否则只记录作答。
- 作答记录存本机（新 Dexie 表），首页统计增加「今日练习」。暂不同步（以后可加 `kind: 'exercise'`）。
- **通用练习**：任何文章（含导入的）都可生成——用已收藏词做填空、配对（不需要 AI）；配置了 AI 时可另生成理解题。
  标注「由 Learning OS 生成」，与网站原题区分。
- 音频：网站提供的朗读音频直接播放原地址（不经过服务器转发，节省流量）；听写题按句切片。

## 4. 阶段

| 阶段 | 内容 | 负责 |
|---|---|---|
| survey-D0 | 逐站调研：国内直连可达性、RSS、正文结构、练习种类与答案是否公开、robots/条款、音频地址 | Codex |
| 定稿 | 根据 D0 定白名单、首批适配站点、最终类型，写入 `types.ts`/`index.ts` 契约与桩 | 总指挥 |
| core-D1 | 抓取通道（本机转发 + 服务端 `/fetch`）、列表与正文、首批适配器、练习判分与存储、通用练习；首屏体积先降回 85 kB 以下，新代码全部懒加载 | Codex |
| ui-D1 | 发现页站内列表、阅读页来源栏、练习区组件 | Antigravity |
| verify-D1 | 双浏览器验收 + 每个首批站点真实抓取 | Codex |
