# 发现页网站逐站调研 · survey-D0

调研时间为 2026 年 11 月 19 日晚（北京时间）。覆盖 `src/components/sites.ts` 的 33 个条目，其中 18 个 `link` / `pdf` 做逐站核验，15 个 `none` 判断公开文章或练习是否适合接入。

**建议先交付 arXiv 的分科列表和用户点选的论文导入。** 首批排期共 6 站，另外 5 站各有明确的范围或上线条件。Breaking News English、Level Read、ELLLO 都取得了带答案的练习样本，其中 Breaking News English 和 Level Read 的条款明确限制复制。NPR 可优先验证个人非商业 RSS 列表，整篇阅读采用外链。PMC 的 E-Utilities 已取得全文 XML，网页抓取遇到 403，接入时应走官方指定服务并逐篇核对许可。

## 实测口径

- Windows 的系统代理配置与 WinHTTP 均显示直连，机器同时存在活动的 WireGuard 半默认路由。正式测量将 IPv4 套接字绑定到本机运营商 PPP 宽带地址，DNS 使用同一接口上的运营商解析器，逐次记录响应套接字本地地址。PPP 接口的 Weak Host Sends 和 Receives 均关闭。未启停隧道或修改路由。两个站的未绑定预探测仅用于诊断工具，未纳入站点结论。
- 正式采集仅用通用 Chrome User-Agent 的匿名 GET，不携带登录态，不执行页面脚本，不处理人机验证。日志有 179 次尝试（含重定向与超时），全局请求发起间隔最短 2.075 秒，单站最多 16 次。下表顺序是入口、文章、RSS，每个响应写作 `状态/毫秒`。超时表示这条本机线路未取得响应，是否需要 VPN 仍取决于运营商、地区和时段。403 验证页表示站点已响应，若有 `cf-mitigated: challenge` 才判定为 Cloudflare 验证。通常超时设为 8.5 秒，两个 PDF 末轮重测设为 19 秒。
- 正文使用实际 `src/lib/import/index.ts` 的 `importHtml`，在禁用脚本和资源加载的 Happy DOM 中运行，用 fake-indexeddb 保存到进程内数据库。块数和词数来自当前实现。导入器会移除图片、音视频和未展开的 `details`，D1 需要单独提取配图、音频和练习。HTML 超时残片、403 和登录壳不计为可导入正文。
- 媒体使用小范围 GET 并对样本做本地音频解码。206 与可解码说明资源在本次宽带上可取，无站内浏览器跨域播放、连续播放或拖动进度的验收。站方公开说明与搜索索引只用来定位入口或补证，标为「公开补证」的内容不计入本机 HTTP 实测。
- 原始证据在 `scripts/.cache/survey-D0/`。下文的 `站点/文件` 均相对于该目录。`ledger.jsonl` 含 URL、请求发起时刻、状态、耗时、DNS、响应类型、重定向和正文文件路径，`*.headers.json` 为响应头，`*.body` 为解压后的原始响应，`*.bin` 为媒体字节，`*.import.json` 为离线导入结果。该目录由项目既有忽略规则覆盖。

## 总表

| 站点 | 宽带直连，入口／文章／RSS | RSS 或列表 | 正文 | 练习与答案 | 音频或视频 | 规则摘要 | 建议 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Breaking News English | 200/1931；200/8393；200/4946 | 官方 RSS 13 条，另一个地址 14 条 | 完整 HTML，通用导入选到练习 | 多种题型，样文答案指向 PDF，听写答案在独立页 | MP3，206 可解码 | robots 通用组无禁项，版权明示限制 App 复制 | 仅列表 + 外部打开，站内适配等待书面许可 |
| Engoo Daily News | 200/2528；200/776；无官方 RSS 样本 | Daily News 前端列表 | 两页均为 SPA 空壳 | 官方说明词汇、讨论，答案未核验 | 未取得文章原音地址 | robots 允许样本路径，条款保留内容权利 | 仅外部打开 |
| VOA Learning English | 超时/8507；超时/8511；超时/8511 | 官方分类 RSS 已定位 | 本机未取到，公开文字稿可见 | 样文听写和词汇，答案为文末更新 | 公开 128/64 kbps MP3 链接，直连未验 | robots 超时，VOA 自制内容公有领域，第三方素材另计 | 仅外部打开 |
| English News in Levels → Level Read | 301/541 → 200/1770；200/254；301/493 → 308/98 → 404/173 | 三级 HTML 列表 | 完整 HTML，3 块/113 词 | 单选、词汇，原始 HTML 内带答案数据 | 腾讯云 COS MP3，206/244 | 允许新闻路径，限制复制及大量自动采集 | 仅外部打开，站内适配等待许可 |
| News in Levels | 403/2607；403/2451；200/4876 | WordPress RSS 10 条 | 文章人机验证，RSS 有正文片段 | 样文页面题和答案未验 | 样文媒体未验 | robots 通用组无禁项，App 条款禁止复制 | 仅外部打开，列表可在范围确认后再评估 |
| The Conversation | 超时/8503；超时/8508；超时/8511 | 全球和澳洲 Atom 候选均超时 | 直连未验 | 未验证原生练习 | 未验证 | robots 超时，CC 转载按具体规则 | 仅外部打开 |
| China Daily | 200/113；200/54；404/50 | 中国栏目静态入口，RSS 三次 404 | 完整 HTML，6 块/201 词 | 样文无原生练习 | 样文为图文 | 两个主机 robots 均 404，版权限制转载及使用 | 仅外部打开 |
| AP News | 403/6243；403/888；未请求受限 RSS 路径 | 官网主页，常见 Feed 路径受限 | Cloudflare 挑战 | 样文未验 | 样文未验 | robots 限制 RSS 和 Feed API，AP 条款限制抓取及留存 | 仅外部打开 |
| BBC News | 超时/8516；超时/8509；超时/8508 | BBC 新闻 RSS 候选 | 直连未验，官方有订阅服务 | 样文未验 | 样文未验 | 主站及 Feed robots 超时，使用及 RSS 受官方条款约束 | 仅外部打开 |
| The Guardian | 超时/8507；超时/8511；超时/8508 | 官方栏目加 `/rss` | 直连未验 | 样文未验 | 另有播客栏目，样文未验 | 公开 robots 和条款限制自动读取，RSS 有个人使用规则 | 仅外部打开 |
| NPR | 200/2607；200/1710；200/358 | 官方 News RSS 10 条 | 完整 HTML，11 块/280 词 | 样文无原生练习 | CDN MP3，206/1021 | 个人非商业 Feed 可按规则归属及回链，全文有复制限制 | 仅列表 + 外部打开 |
| Longreads | 200/631；200/2874；200/598 | WordPress RSS 25 条 | 选刊样文主要是导读和外链 | 样文无原生练习 | 样文无朗读 | robots 通用组无禁项，故事授权需核对 | 仅列表 + 外部打开，列表范围待确认 |
| 21VOA | 超时/8506；超时/8509；候选超时/8511 | 公开索引有分栏，未取得 RSS | HTTP 与 HTTPS 均未取得样文 | 未见结构化原题证据，部分有 LRC | 站方明示禁止外站 MP3 直链 | robots 超时，站方只说明站内下载和播放 | 仅外部打开 |
| 6 Minute English | 超时/8505；超时/8508；超时/8503 | 播客 RSS 与旧入口均超时 | 官方有 PDF 文稿，直连超时 | 单选等，工作表末尾有答案 | 播客、下载音频，直连未验 | BBC UK 与播客 robots 超时，节目及文稿受 BBC 条款约束 | 仅外部打开 |
| ThoughtCo | 403/7721；403/3151；403/5726 | 首页及 RSS 候选均为验证页 | Cloudflare 挑战 | 样文未验 | 样文未验 | robots 注释直接限制自动数据采集，品牌条款另行约束 | 仅外部打开 |
| 英语真题在线 | 200/59；200/136；未发现 | 四级列表 200/65，半年和卷次 | 空阅读壳，导入只有界面文字 | 答案有密文，题面由阅卷器渲染 | 页面有音频分段索引，直链未验 | robots 禁 `/api/`，知识产权页限制复制、迁移和批量抓取 | 仅外部打开 |
| arXiv | 200/824；200/438；200/4260 | 分科 RSS，`cs.CL` 134 条 | 摘要、实验性 HTML 全文、PDF | 样文无原生练习 | 样文无朗读 | 正文各路径允许，15 秒抓取间隔，逐篇许可 | 首批适配，RSS + 用户点选导入 |
| PubMed Central | 403/722；403/377；未发现统一全文 RSS | 官方 ESearch 200/1134，可按查询列举 | 网页 403，官方 EFetch XML 200/861 | 样文无原生练习 | 样文未验证随文媒体 | 正文主机 robots 403，E-Utilities 主机通用组禁止爬取，专项文档指定 API | 首批适配候选，限定官方接口和可用许可 |
| Buzzing | 200/2298 | 中文聚合入口 | 有原文外链，版权归各原站 | 无独立题库迹象 | 跟随原文 | 原站规则逐域生效 | 仅外部打开 |
| Vocabulary.com | 200/2181 | 词条和词表 | 非文章流 | 自适应词汇选择题有适配价值，题库/判分未验 | 词典发音 | 本轮只看入口 | 仅外部打开 |
| Cambridge Dictionary | 200/2090 | 词典及词汇入口 | 词条例句可作词汇参考 | 平台词汇工具，缺文章级题组 | 词条英美发音 | 本轮只看入口 | 仅外部打开 |
| Oxford Learner’s Dictionaries | 200/2119 | Oxford 3000/5000 等词表 | 释义、例句、分级词表可作补充 | 独立词汇资源可评估 | 词条发音 | 本轮只看入口 | 仅外部打开 |
| Etymonline | 403/791 | 词条检索 | 词源是可阅读片段 | 无课程式题组证据 | 未核验 | 本轮只看入口 | 仅外部打开 |
| Fraze.it | 403/1986 | 例句检索 | 句级结果 | 无文章绑定练习证据 | 未核验 | 本轮只看入口 | 仅外部打开 |
| YouGlish | 403/594 | 发音视频检索 | 字幕片段 | 发音素材，有听力拓展价值 | YouTube 片段 | 本轮只看入口 | 仅外部打开 |
| Daily Dictation | 200/1090；样课 200/2591 | 按栏目和课次 | HTML 有完整文稿，21 块/123 词 | 逐句听写，HTML 内嵌答案和可接受写法 | 分句 MP3 206，整段 MP3 本轮超时 | 匿名样例可取，站点条款未见第三方复制授权 | 仅外部打开，可做下一批听写候选 |
| TED Talks | 200/325 | 演讲目录 | 有字幕、文稿可作为内容候选 | 普通演讲样式无课程题组证据 | 播放器视频 | 本轮只看入口，需另核许可 | 仅外部打开 |
| ELLLO | 200/637；样课 200/1248；候选 404/772 | CEFR 分级的静态课表 | HTML 有对话全文，19 块/674 词 | 单选答案外部 JS，词汇答案隐藏字段，另有工作表 | S3 和本站 MP3 均 206 | robots 仅列广告爬虫，FAQ 明示课堂/LMS 音频用途 | 首批适配候选，先确认产品使用权限 |
| Write & Improve | 200/1607 | 写作任务服务 | 任务提示和写作反馈 | 可映射写作，动态反馈与账号有关 | 未核验 | 本轮只看入口 | 仅外部打开 |
| Academic Phrasebank | 200/4835 | 按学术功能分组 | 有短篇说明和句式清单 | 适合作自选语料，缺原生题组证据 | 未核验 | 本轮只看入口 | 仅外部打开 |
| Ludwig | 403/4318 | 句子检索 | 例句和改写工具 | 无文章级原题证据 | 未核验 | 本轮只看入口 | 仅外部打开 |
| BBC Learning English | 超时/8503 | 课程与节目目录 | 有可适配课文，宽带未取到 | 有课程练习，详见节目样本 | 音视频，宽带未验 | 与 6 Minute English 同体系 | 仅外部打开 |
| Purdue OWL | 200/2052 | 写作主题目录 | 有写作指导，可作为自选阅读 | 普通写作指导缺统一题组证据 | 未核验 | 本轮定位样例，未核授权 | 仅外部打开 |

## 逐站证据

### Breaking News English

- 官方推荐的 RSS 是 `/bne.xml`，13 条。实测 `/rss.xml` 也返回有效 XML，14 条。两者有标题、日期、短摘要及 MP3 enclosure，未见专门的分级和配图字段。首页用正文文件名及级别变体链接合并同一主题，变体末尾 `-0` 到 `-5`，无级别后缀的样文自标 Level 3。首页部分链接是图片空锚，文字链接应优先，封面可取卡片图或单篇 `og:image`。 [RSS 订阅说明](https://breakingnewsenglish.com/feed.html)
- 样文公开，HTML 有两段主文，随后紧跟改级链接和在线练习推广说明。整页导入 12 块/157 词，开头是课后练习，遗漏主文。预先限定 `.lesson-excerpt article > p` 后重跑导入，得到干净的 2 块/240 词。该选择器避开改级和推广提示，以及 `#link-menu`、`#secondary`、`#warm-ups` 与其后各练习容器。另一个可对照的五速听力页正文在原 HTML 内，通用导入仍混入导航。
- `#before-reading-listening` 是判断、同义词与短语配对，`#gap-fill` 和 `#language-cloze` 是填空，`#multiple-choice-quiz` 为单选，`#put-the-text-back` 和 `#put-the-words-in-right-order` 为段落/词序，另有开放讨论、角色扮演、生词、拼写、标点、插入空格和写作。样题 “GTA 5 was released 13 years ago.” 属判断题，主文支持判为真。样文 `#answers` 只链接课件 PDF 第 26 页，PDF 两次得 200 但超时，重测取得 65,134 字节残片，因此未确认该 PDF 的答案键。独立听写页为单段 MP3 和输入活动，答案链接指向 `-dictations.html#dict-01`，对应 HTML 已取得可核对的句子。开放题保留无答案。 [样课](https://breakingnewsenglish.com/2611/261119-gta-6.html)
- RSS MP3 本次收到 206 和可解码前缀，响应在取满 64 KiB 前超时。听写分段 MP3 收到 206，取到 60,566 字节。五速页有带速度后缀的多个站内 MP3。robots 通用组的 `Disallow` 为空。版权页授权个人自学与课堂纸质印发，明确禁止把文章、练习和材料复制到其他 App，其他文件或 MP3 用途需书面许可。列表只考虑官方 RSS 的标题和原链接，产品展示范围先向站方确认。 [版权声明](https://breakingnewsenglish.com/copyright.html)
- 证据 `bne/home.body`、`bne/feed-official.body`、`bne/article.body`、`bne/article.import.json`、`bne/article.scoped.import.json`、`bne/exercise-dictation-alt.body`、`bne/exercise-answers.body`、`bne/worksheet-retry.body`、`bne/terms.body`。

### Engoo Daily News

- 本次实测的列表页与样文均返回相同类型的 `#app-container`、`noscript` 提示和前端脚本，静态 HTML 没有正文、列表元数据、题目、答案或音频地址。样文导入报 `empty`。未找到官方 RSS，后续如获授权可看官方提供的列表接口。按站方说明可按文章难度 4–9 与日期展示，摘要及配图字段本轮未取得。 [官方教材目录](https://engoo.com/app/materials/en)
- 教材可自学，官方介绍证实 Daily News 有词汇和开放讨论，后者为 `discussion`。样文未取得题面，阅读理解是否有官方答案、朗读资源和匿名客户端所需请求均未验证。未使用账户、OAuth 配置或未公开接口。 [官方课程介绍](https://engoo.com/blog/study/daily-news-new/) [样文](https://engoo.com/app/daily-news/article/money-smart-friends-could-save-you-500-a-year/l9pVIsbtEfGBYpuBKG2p6w)
- robots 的通用组限制 OAuth、销售与一类教师筛选路径，未封样本 Daily News。服务条款第 19 条保留文字及音视频权利，复制、上传或分发需确认许可。 [Engoo 服务条款](https://engoo.com/terms_of_use)
- 证据 `engoo/home.body`、`engoo/article.body`、`engoo/robots.body`、`engoo/terms-official.body`。

### VOA Learning English

- 入口、样文和官方 Science & Technology RSS 均未取得宽带响应。RSS 公布在站方目录，具体频道地址为 `/api/zmg_pl-vomx-tpeymtm`，按频道选新条目。未验证频道 XML 中日期、难度、摘要和图片。主站公开索引可见 Beginning、Intermediate、Advanced 和主题频道。 [官方 RSS 目录](https://learningenglish.voanews.com/rssfeeds)
- 公开补证可看到《Improve Your Listening Skills by Transcribing》的日期、图片、文字稿、词汇和媒体入口。样题指示转写 31–50 秒片段，映射 `dictation`。作者原计划公布在评论区，现公开页面文末编辑注给出答案。页面还列出 `voa-audio.voanews.eu` 的 128/64 kbps MP3 直链，媒体独立域名未完成国内播放测试。正文层级、登录墙和导入效果未在宽带上复核。 [样文及题例](https://learningenglish.voanews.com/a/education-tips-imrove-listening-by-transcribing/3393988.html)
- robots 无本机响应。VOA 独家自制文本、音视频为公有领域并要求署名，合作社、第三方图像和其他授权素材的权利需逐件识别。 [版权及使用条款](https://learningenglish.voanews.com/p/6021.html)
- 证据 `ledger.jsonl` 的 `voa` 记录。

### English News in Levels / Level Read

- 旧域三类 URL 都 301 到 `levelread.com`。验证为生产新域，和独立站 News in Levels 分开维护。没有取得有效 RSS。各级列表匹配 `/news/level-[123]/<slug>`，按 slug 合并同一主题后保留三级变体。首页卡片有标题、分级、日期和配图，描述可取单篇 `og:description`。 [Level 1 列表](https://levelread.com/news/level-1)
- 样文有完整三段 HTML，无需 JS 即可抽取，通用导入无明显杂块。D1 可围绕样文的段落父容器验证稳定定位，把 Audio、Words、Quiz、Other News 和 Apps 作为相邻区域排除，避免绑定工具类名称。未登录样文正文完整，Plus 与账号功能独立。
- 选择题题干及选项在 HTML，选项可由 `input[type=radio]` 与 label 配对。答案在随文序列化数据的 `quiz[].answer`，为 1 起始的字符串。样题 “What would producers need before using an AI double?”，索引 `2` 对应演员的同意。登录状态字段为 false，答题交互有登录提示，公开响应已经包含题、答和各级原音。词汇区适配 `vocab`。 [样文](https://levelread.com/news/level-1/uk-actors-could-control-use-of-ai-doubles)
- MP3 在腾讯云 COS 广州域名 `/audios/<slug>/level-1/<hash>.mp3`，样本 206，可解码。新域 robots 禁 `/api/`、`/dashboard`、`/manage`、`/unsubscribe`，公开新闻路径允许。条款第 3 节禁止未经允许复制、转载、销售、分发内容及自动大量收集。 [robots](https://levelread.com/robots.txt) [使用条款](https://levelread.com/terms)
- 证据 `englishlevels/home-r.body`、`englishlevels/list.body`、`englishlevels/article.body`、`englishlevels/article.import.json`、`englishlevels/media.bin`、`englishlevels/terms.body`。

### News in Levels

- 有效正式候选 `/feed/` 共 10 条。按 `/products/<slug>-level-[123]/` 选条目，标题中含级别，`pubDate`、`description`、`content:encoded` 可用。样条目中无单独的配图或音频 enclosure。可按主题去重后显示可用级别。首页和样文的 Level 1/2 均返回 nginx 的 “Quick security check”，没有观察到 Cloudflare 标记。题和答案、视频 URL 及正文导入无本机证据。 [RSS](https://www.newsinlevels.com/feed/) [样文](https://www.newsinlevels.com/products/a-new-device-helps-people-with-tourette-syndrome-level-1/)
- robots 通用组无禁项。公开补证的条款明示禁止复制 App 内容，条款页的本机请求同样遇到 403。上线建议先保留外链，询问官方 RSS 列表使用范围。 [使用条款](https://www.newsinlevels.com/terms-of-use/)
- 证据 `levels/feed.body`、`levels/home.body`、`levels/article.body`、`levels/article-alt.body`、`levels/robots.body`。

### The Conversation

- 全球首页、文章、全球及澳洲 Atom 候选均超时。可考虑区域 RSS 有效后按条目 URL 去重，日期、摘要、图片及无语言等级需用 XML 再验。转引样文由出版方链接回 The Conversation，能定位文章但现网 HTML、选择器、登录及媒体均未验证。样文属于编辑文章，未找到站方课后题证据。 [全球列表](https://theconversation.com/global) [样文](https://theconversation.com/the-greatest-risk-of-ai-in-higher-education-isnt-cheating-its-the-erosion-of-learning-itself-270243)
- robots 无本机响应，公开索引也未交付 robots 原文。官方资料说明按 CC 条款可转载，要保留署名、正文完整性及原链接，并按具体转载指南处理文章配图和计数要求。现有无第三方追踪原则下，不能预设适用同一转载方式。 [站方转载说明](https://theconversation.com/us/republishing-guidelines) [官方授权说明 PDF](https://cdn.theconversation.com/static_files/files/26/About_The_Conversation.pdf)
- 证据 `ledger.jsonl` 的 `conversation` 记录。

### China Daily

- `global.chinadaily.com.cn/china` 静态有标题和缩略图。限定正文链接 `/a/YYYYMM/DD/WS*.html`，优先非空标题锚、归并图文双链接并按日期和页面排序。URL 可推日，精确时间从单篇元数据取。栏目卡通常没有统一摘要、学习级别，图片按卡片是否存在读取。历史 `www.chinadaily.com.cn/rss/china_rss.xml` HTTP 和 HTTPS 均 404，`/rss/china.xml` 同样 404。 [中国栏目](https://global.chinadaily.com.cn/china)
- 样文 `#Content` 内主文齐全，匿名无登录墙，通用导入 6 块/201 词，结果干净。定向提取可排除 `#bread-nav`、`.share`、`#iscomment`、`.content-right` 和 `#mobileView`，按单篇 JSON-LD 或 OG 补时间和配图。样文是图文报道，无音视频和站方练习。 [样文](https://global.chinadaily.com.cn/a/202611/19/WS6afebeece4b03ebf8519d7d0.html)
- 两主机 robots 均 404。样文页脚和版权声明均写明未经书面授权，站内文字、照片和多媒体不得转载或使用。 [官网版权声明](https://www.chinadaily.com.cn/08index_end_e.html)
- 证据 `chinadaily/home.body`、`chinadaily/article.body`、`chinadaily/article.import.json`、`chinadaily/terms.body`、`chinadaily/feed-robots.body`。

### AP News

- 首页和样文均为 Cloudflare 403，响应头有 `cf-mitigated: challenge`。没有完整正文、卡片字段、付费状态、练习或视频源的本机证据。后续若有授权，从官方栏目页如 `/hub/ap-top-news` 选文章锚 `/article/`，列表元数据以授权订阅结果为准。 [栏目](https://apnews.com/hub/ap-top-news) [样文](https://apnews.com/article/532b417395df6a9e2aed57fd63ad416a)
- robots 禁 `/*.rss`、`/api/v2/feed/` 等，也限制个别文章和多个具名爬虫。样文路径本身未命中通用组的单篇禁项。AP 条款限制自动抓取及留存，明确授权或 AP 正式提供的接口应按对应协议处理。 [robots](https://apnews.com/robots.txt) [AP 条款](https://www.ap.org/terms-and-conditions/)
- 证据 `ap/robots.body`、`ap/home.headers.json`、`ap/article.headers.json`、`ap/terms.body`。

### BBC News

- 新闻入口、样文、`feeds.bbci.co.uk/news/rss.xml` 和两个 robots 都超时。可保留官方新闻列表，后续若可达优先选择稳定的 `/news/articles/<id>` 和授权 Feed，时间、摘要、缩图、音视频字段待测。官方帮助证实 BBC.com 和 App 有订阅服务，样文付费状态、HTML 完整度、Readability 与原生练习未确认。 [BBC 新闻](https://www.bbc.com/news) [样文](https://www.bbc.com/news/articles/ce87e55vgpjo) [订阅说明](https://help.bbc.com/hc/en-us/articles/50331407327251-Can-I-share-my-subscription)
- 公开补证的 BBC 条款 PDF 列明个人非商业使用、RSS 归属和商业用途许可。BBC News 普通报道的抓取权限仍需核对当前页面和地区条款。 [BBC 条款 PDF](https://downloads.bbc.co.uk/usingthebbc/bbc_terms_of_use_19September2022english.pdf)
- 证据 `ledger.jsonl` 的 `bbc` 记录。

### The Guardian

- 首页、样文、`/international/rss` 和 robots 均超时。官方 RSS 说明列出在栏目、关键词或个人索引 URL 尾加 `/rss` 的办法。公开索引的天文栏目有标题、日期和图片。国内 XML 的摘要、时间和配图字段待验，无学习等级。正文、登录墙、音视频、练习均未本机验证。另有官方 Science Weekly 播客栏目。 [RSS 说明](https://www.theguardian.com/help/feeds) [天文栏目](https://www.theguardian.com/science/astronomy) [Science Weekly](https://www.theguardian.com/science/series/science)
- 公开补证的 robots 中，通用组限制 `/global$`、`/articles`、`/*/feedarticle/*` 等，样本日期路径及 `/international/rss` 未见命中通用禁项。最新条款第 3 节限个人非商业使用，通常限制自动采集、复制和建库，RSS 仅按官方说明使用。 [robots](https://www.theguardian.com/robots.txt) [使用条款 §3](https://www.theguardian.com/help/terms-of-service)
- 证据 `ledger.jsonl` 的 `guardian` 记录。

### NPR

- 官网 HTML 自报多个频道 Feed，新闻用 `/1001/rss.xml`。样本 10 条，有标题、链接、日期、摘要，`content:encoded` 含图片和部分报道文本，无学习等级。按规范化链接或 GUID 去重，保留出版社归属。首页可作为手动浏览入口。 [News RSS](https://feeds.npr.org/1001/rss.xml)
- 新闻样文的 `#storytext` 有完整正文和部分图注，匿名可读。通用导入正文为主，首块为图注。站内渲染时可单独保留正文图片及图注，排除重复推荐、`.slug` 和播放器、订阅控件。样文无原生练习。另取一篇听力文稿，`.transcript.storytext` 为逐段对话，导入为 29 块/721 词，需排除尾部转写准确性说明。文稿 HTML 含 `ondemand.npr.org/anon.npr-mp3/...mp3`，原 URL 206/1021、可解码。 [新闻样文](https://www.npr.org/2026/11/19/g-s1-154340/un-court-myanmar-genocide-rohingya) [音频文稿](https://www.npr.org/transcripts/nx-s1-6044646)
- 主站通用 robots 禁部分查询式 URL、代理、播放器及个别文章或文稿，所测两篇路径未命中，Feed 主机 robots 404。使用条款允许个人非商业 Feed 在应用中显示、摘录并回链，要求相邻署名并直接打开原页面，限制抓取全文以复制或再发布。列表按该范围先验证产品发布模式，媒体保留原站播放。 [robots](https://www.npr.org/robots.txt) [NPR §Copyrights 与 §Content Feeds](https://www.npr.org/about-npr/179876898/terms-of-use)
- 证据 `npr/feed.body`、`npr/article.import.json`、`npr/article-audio.body`、`npr/article-audio.import.json`、`npr/media.bin`、`npr/terms.body`。

### Longreads

- `/feed/` 共 25 条，有日期、作者、类别、摘要和 `content:encoded`，无级别，配图按条目条件可选，本次选刊样本无独立图片字段。以 canonical 或 GUID 去重。按类别区分 Originals 和 Editor’s Picks，流中的摘要及正文内容不能直接等同对应原媒体文章。 [RSS](https://longreads.com/feed/)
- Editor’s Picks 样文 HTML 有导语、引用、相关链接和注册组件，正文入口指到另一家出版物。通用导入为 12 块/326 词，混入相关阅读。可从 `.entry-content` 提取该站导读和外链，排除分享、相关推荐、会员与 `#newspack-reader-auth-modal-label` 所在对话框。注册提示存在，所取样文的导读在 HTML 中可读，外站全文和付费状态需按发布方单验。无原生题和朗读。 [选刊样文](https://longreads.com/2026/11/19/maggie-shipstead-adventure/)
- robots 通用组无禁项，对部分具名机器人封全站。Longreads 的 About 指明故事授权需联络站方，母公司通用条款保留知识产权且可能有第三方条款，未找到赋予本应用全文复用的专门声明。选刊原文遵守原发布方规则。 [robots](https://longreads.com/robots.txt) [Longreads 授权联系说明](https://longreads.com/about/) [Automattic 通用条款](https://automattic.com/tos/)
- 证据 `longreads/feed.body`、`longreads/article.body`、`longreads/article.import.json`、`longreads/about.body`。

### 21VOA

- 站点入口和样文的 HTTP、HTTPS 均超时，`/rss` 候选及 robots 也未得响应。公开补证首页可见慢速/常速听力分组、标题、栏目、更新日期，部分另有 LRC 或翻译标记。若可达，由 `/special_english/*.html` 等分栏锚选题和日期，摘要、配图视原页证据取值。样文公开索引带文稿，但无可核对的 HTML 切块和原生练习答案。LRC 是媒体同步文稿，可在获得许可后制作派生听写。 [站点入口](https://www.21voa.com/) [样文](https://www.21voa.com/special_english/how-can-i-improve-my-english-pronunciation-part--83895.html)
- 站点说明提供 MP3/LRC 站内下载，明确会拦截其他网站的 MP3 链接。第三方页面直播放不宜纳入设计。该页没给出本应用自动抓取或再利用的许可，VOA 原作与镜像的素材须分别核对。 [音频下载及防盗链说明](https://www.21voa.com/static/help.html)
- 证据 `ledger.jsonl` 的 `21voa` 记录。

### BBC 6 Minute English

- 节目入口、剧集、`podcasts.files.bbci.co.uk/p02pc9tn.rss`、旧 `episodes/downloads.rss` 和两个 robots 均超时。官方工作表内的短链实测 301/1496，目标剧集继续超时/8501。后续按剧集路径中的日期和标题匹配节目与工作表，播客 Feed 有效后再核验日期、节目简介、节目图及 MP3 enclosure，学习等级按节目或单集标识处理。 [节目列表](https://www.bbc.co.uk/learningenglish/english/features/6-minute-english) [BBC 节目发行页](https://wspartners.bbc.com/brand/w13xtv94)
- 样集《How reading shapes your brain》的 BBC 官方 PDF 可从公开资料确认。本机两个 PDF 均超时，无法跑 `importHtml` 测网页文稿。工作表第 2 页有单选及选词，第 1、3 页有听记词汇、造句和开放问答，第 4 页有词汇和选择题答案。例题询问 Proust 小说的英文译名，站方答案为 C。单集有播客和下载音频，直播放、音频域名可达性及节目地区限制未实测。 [官方工作表](https://downloads.bbc.co.uk/learningenglish/features/6min/260514_6_minute_english_how_reading_shapes_your_brain_worksheet_.pdf) [官方文稿](https://downloads.bbc.co.uk/learningenglish/features/6min/260514_6_minute_english_how_reading_shapes_your_brain_transcript_.pdf)
- robots 未取得本机响应。BBC 公开条款有个人非商业使用、归属及下载限制，节目、工作表和播客分别按条款确认应用内呈现范围。 [BBC 条款 PDF](https://downloads.bbc.co.uk/usingthebbc/bbc_terms_of_use_19September2022english.pdf)
- 证据 `bbc6/article-episode.headers.json`、`ledger.jsonl` 的 `bbc6` 记录。

### ThoughtCo

- 首页、RSS 候选和语法样文均返回 Cloudflare 403。可从站内主题导航选公开科目页后取真实文章锚，暂缺无脚本的标题、日期、难度、摘要或配图条目证据。正文容器、付费状态、原生练习及媒体均未验证。 [语法样文](https://www.thoughtco.com/parts-of-speech-english-grammar-1691590)
- 通用 robots 路径主要禁 `/embed?` 和 `/cdn-cgi/`，文件顶部另明确限制用于引流与授权广告之外的自动数据采集。站方条款的个人非商业使用许可受限制条款约束，禁止商业、营销和资料汇编用途的抓取。 [robots](https://www.thoughtco.com/robots.txt) [ThoughtCo 条款](https://www.thoughtco.com/legal-4801761) [People Inc. 品牌条款](https://www.people.inc/brands-termsofservice)
- 证据 `thoughtco/home.headers.json`、`thoughtco/article.headers.json`、`thoughtco/feed.headers.json`、`thoughtco/robots.body`。

### 英语真题在线

- 四级静态列表按 `/cet4/YYYY-MM/NN` 链接列日期、级别、卷次，其他考试对应独立列表。无官方 RSS，卡片摘要和逐卷封面在单篇 OG 中补。公开的 2026 年、2023 年两套页面均为阅卷器 HTML 壳，`importHtml` 都只得到 2 块/2 词界面文字。正文与答题区由脚本渲染，首页有付费版入口，未验证匿名功能和会员边界。 [四级列表](https://zhenti.burningvocabulary.cn/cet4) [2026 年样卷](https://zhenti.burningvocabulary.cn/cet4/2026-06/01)
- 样卷 HTML 中可见听力分段标题如 `NEWS 1`、`Q1.`、`PASSAGE 1`，以及 `newListenSpli` 映射，说明题组和共享素材与单题分离。答案字段 `newAnswer` 为密文，HTML 无可直接判分的明文键。站方宣称有答案解析及 PDF，未触发阅卷器脚本，也未取得音频实际 URL 或题面。按四级结构，可能要有文章配题组、段落信息匹配和作文题，但实际样卷不能据现有快照验题。 [样卷入口](https://zhenti.burningvocabulary.cn/cet4/2023-06/01)
- robots 通用组禁 `/login`、`/logout`、`/admin/`、`/api/`。站方允许个人学习、教学引用，限制未经授权复制、改造和迁移，并明禁批量抓取、二次分发和基于其内容开发竞争产品。 [知识产权说明](https://zhenti.burningvocabulary.cn/help#copyright_m) [用户协议](https://zhenti.burningvocabulary.cn/htmls/oua.html)
- 证据 `zhenti/list.body`、`zhenti/article.body`、`zhenti/article-alt.body`、`zhenti/article.import.json`、`zhenti/license.body`。

### arXiv

- 官方分科 RSS `https://rss.arxiv.org/rss/cs.CL` 有 134 条。字段包括分类、发布日期、摘要、作者、版本、GUID 和 `dc:rights`，无配图和英语级别。选新稿可按 `arxiv:announce_type` 筛选，按 arXiv ID 去重，版本更新独立显示。抽查一条 CC BY 4.0 条目有可下载 PDF。 [RSS 使用说明](https://info.arxiv.org/help/rss.html) [CS.CL RSS](https://rss.arxiv.org/rss/cs.CL)
- `/abs/1706.03762` 为摘要和书目，通用导入 6 块/195 词并带工具文字。摘要可定向取 `blockquote.abstract` 和 `citation_*`。该文的 `/html/1706.03762v7` 有电子全文，导入 188 块/5571 词，公式、图注、尾注及前置许可说明需要另外呈现，正文可从 `.ltx_document` 定向处理。旧论文 PDF 为 2,215,244 字节，超过设计草案的线上 2 MB 上限，本次 8.5 秒内只取到部分。另一个 503,971 字节的当日 CC BY 样本，整份 200/10688，由 PDF.js 离线识别 11 页，并成功读取首页文字。论文样本无原生练习和配套朗读。 [摘要样例](https://arxiv.org/abs/1706.03762) [电子全文样例](https://arxiv.org/html/1706.03762v7) [CC BY PDF 样例](https://arxiv.org/pdf/2611.23359)
- 主站 robots 明列允许 `/abs`、`/pdf`、`/html`、`/list`，声明 15 秒 crawl-delay。首轮在读到 robots 前，发现首页的探测与 robots 相隔约 2.1 秒，接入后应按主站 15 秒调度。RSS 独立域 robots 404。站方禁止无差别自动下载，论文仍以各篇或版本的许可为准。前一篇样文使用 arXiv 非专有分发许可，后一个样本 RSS 明列 CC BY。 [robots](https://arxiv.org/robots.txt) [机器人使用规则](https://info.arxiv.org/help/robots.html) [论文许可](https://info.arxiv.org/help/license/index.html)
- 证据 `arxiv/feed.body`、`arxiv/article.import.json`、`arxiv/article-html.import.json`、`arxiv/pdf-retry.body`、`arxiv/robots.body`。

### PubMed Central

- PMC 主页、样文、robots、版权页和 OA 查询入口均为 403，Apache 为普通 Forbidden，未见浏览器挑战标记。用官方 E-Utilities 的 ESearch 得到 PMCID 列表，EFetch 在匿名 GET 中返回 JATS XML，包含 `article-meta`、`abstract`、`body` 和参考文献。无统一全文 RSS 样本。PubMed 帮助页支持从检索条件生成 RSS，产品可用 PMC 查询生成自己的主题列表，用 PMCID、题名、发表日期、摘要、许可作为元数据，图片和学习级别均不作为必填。 [PubMed RSS 帮助](https://pubmed.ncbi.nlm.nih.gov/help/#rss-feed) [PMC 样文](https://pmc.ncbi.nlm.nih.gov/articles/PMC11565321/)
- 原网页与 PDF 直连未验收。JATS 全文无需客户端脚本，定向提取 `body > sec`，将脚注、参考文献、许可、图表分开处理。当前 HTML 导入器未对该站可用 HTML 跑出有效结果，XML 需独立映射。两个 XML 样本均带版权或许可说明，其中一个明确为 CC BY-NC 4.0。样例为研究论文，未见原生练习和课程音频。
- E-Utilities 主机 robots 通用组写明 `Disallow: /`。PMC 针对程序化数据访问的专项文档明确将 E-Utilities、OAI-PMH、PMC Cloud、BioC 列为指定途径，且逐篇许可证约束复用。D1 须使用该专项接口的文档与配额规范，并核实产品调用范围，普通站点 HTML 爬取应维持关闭。 [PMC 自动检索政策](https://pmc.ncbi.nlm.nih.gov/tools/textmining/) [PMC 版权说明](https://pmc.ncbi.nlm.nih.gov/about/copyright/) [API robots](https://eutils.ncbi.nlm.nih.gov/robots.txt)
- 证据 `pmc/api.body`、`pmc/api-oa.body`、`pmc/list.body`、`pmc/api-robots.body`、`pmc/article.headers.json`。

### ELLLO

- 在 `none` 站中最适合提级。B1 静态课表 200/2033，按 CEFR 分组，有编号、标题、简述、人物及缩图，未见逐项日期。RSS 候选 `/rss.xml` 404。以 `/english/<系列>/<编号>-*.htm` 或 `/book/<级别>/<课号>-*.html` 选择课次。 [B1 列表](https://elllo.org/levels/B1-English-Lessons/index.html)
- 样课 #1534 的 `#view1` 是完整对话，通用导入 19 块/674 词，另可将 `#view2`、`#view4`、词汇与相关课推荐单独处理。未登录样课可读。单选题与答案在该页引用的同站 JS，用 `questions`、`choices`、`answers` 三组静态赋值承载。样题询问受访者如何描述她吹萨克斯，答案为选项 b。词汇填空的键在 HTML 隐藏字段 `#vocab_answers`，另有嵌入式词汇活动。语法样课的多份独立工作表展示词序、词形和听力重建题。 [会话样课](https://elllo.org/english/1501/1534-Adriana-Music.htm) [语法样课](https://elllo.org/book/B1/B1-01-Do-Emphasis.html)
- 会话 MP3 是 S3 `/elllo-audio/views-1501-1550/*.mp3`，206/1351。语法有本站分段 MP3，206/3093。两者可解码，YouTube/SoundCloud 嵌入未测试。robots 只声明广告爬虫规则和站点地图。FAQ 授权教师下载可用音频给自己的课堂或 LMS 使用，其他应用的文稿、答题和直接音频应先确认许可。 [robots](https://elllo.org/robots.txt) [ELLLO FAQ](https://elllo.org/about/index.htm)
- 证据 `elllo/list.body`、`elllo/article.body`、`elllo/exercise.body`、`elllo/exercise-vocab.body`、`elllo/article.import.json`、`elllo/media.bin`、`elllo/terms.body`。

### Daily Dictation

- 教材列表是 `/exercises/<主题>`，有公开课程标题、类型和难度分组。样课匿名 HTML 的折叠区含完整文稿。题目和答案在随页面的数据 `challenges[]`，字段含 `content`、`solution`、`audioSrc`、`timeStart`、`timeEnd`。样句 “Today is November 26th.” 的最后一项有数字后缀与拼写两种写法。优先使用独立短片 URL，整段 URL 可按起止时间播放，同一短片不要重复套用整段时间戳。 [样课](https://dailydictation.com/exercises/short-stories/1-first-snowfall.1/listen-and-type)
- 整段 MP3 超时，分句 MP3 206/1111、可解码。robots 允许公开课，禁 API、讨论等路径。站方条款页主要约束用户提交和服务使用，未找到第三方应用复制题库或音频的许可。 [robots](https://dailydictation.com/robots.txt) [Terms & rules](https://dailydictation.com/terms-and-rules)
- 证据 `dictation/lesson.body`、`dictation/lesson.import.json`、`dictation/media-segment.bin`、`dictation/terms.body`。

### 其余 13 个工具型站点

表中对应行是本轮的逐站结论。首页可用性证据按 `buzzing/`、`vocabulary/`、`cambridge/`、`oxford/`、`etymonline/`、`fraze/`、`youglish/`、`ted/`、`write/`、`phrasebank/`、`ludwig/`、`bbcle/`、`purdue/` 在 `ledger.jsonl` 查找。有培养写作、听力或词汇的内容时，优先留为独立外部工具。文章和练习明显适配发现页的两个站是 ELLLO 与 Daily Dictation。Purdue OWL 具体写作指南取到 200 响应和部分 HTML，整页重测超时，仍有公开文章型指导可作用户自选导入候选。 [Purdue OWL 样例](https://owl.purdue.edu/owl/general_writing/academic_writing/establishing_arguments/index.html)

## 首批排期与上线范围

按当前证据排 6 个站。用户首次点开才请求单篇，并在每个主机和媒体域名单独核对 robots、条款与跳转目标。名单里的授权条件需要在上线前满足。

| 优先级 | 站点 | 第一版范围与接入条件 |
| --- | --- | --- |
| P0 | arXiv | 已可做官方 RSS、文章摘要、下载原文和点选 PDF 导入。站内来源保留作者、arXiv ID、版本和许可。按主站 15 秒间隔，超过线上限额直接交给浏览器下载，再使用文件导入。 |
| P0 | NPR | 仅 RSS 轻列表，显示归属，点击直达原文。须确认 Learning OS 的发布和分发场景属于条款允许范围。 |
| P1 | ELLLO | 优先申请一小组公开课的文稿、音频、单选及词汇题权限。到位后覆盖听读闭环，先从 Views 的单一模板开始。 |
| P1 | Level Read | 新域稳定取得干净正文、三级资料、词汇、单选、答案和原音。确认复制范围后的第一批可用一套模板覆盖三级。 |
| P1 | Breaking News English | 先确认 RSS 标题展示。取得书面许可后再接站内正文、七级、判断、配对、填空和听写，逐种验证 PDF 或分页面答案。 |
| P2 | PubMed Central | 用许可清晰的样本验证官方数据服务和 JATS 映射。按许可收录，页面 403 时保留 API 或官方 PDF 分流。 |

需求上首批可做 6 个适配器规划，允许当前直接发布的范围更窄。外刊全文可达性与复制许可是两项独立发布条件。站点的机器人检查只能作为请求条件之一，APP 内转换、离线保存和 AI 点评涉及的条款也需分别适用。

## 对设计第 3 节的建议

1. **优先实现现有的八类。** 样本验证了 `choice`、`truefalse`、`gapfill`、`matching`、`order`、`discussion`、`dictation` 和 `vocab` 都有对应题型。高频路径先做单选、词汇、判断、填空和听写。词汇表单独记收词，避免计入答题正确率。
2. **为无统一标准答案的文本题增加 `shortanswer` 和 `writing`。** BNE 有阅读问答、自由写作、学术写作，BBC 工作表有独立造句。短答可有参考答案或开放评分，写作可包含提示和字数，讨论仍保留开放对话。角色扮演可先用讨论题的角色/场景元数据，无需独立判分组件。
3. **复用已有渲染，补充任务参数。** BNE 的段落复原和词序都可用 `order`，加上题干与单位。BBC 的单选式语境填词可复用 `gapfill`，BNE 原文里的听力填空共享整段音频。字母恢复、拼写、标点大小写与插入空格可先复用带提示的短答，加严格的文本比较模式。样本未支持首批另建多选、长篇作文评分或对话代理，真题组待授权与题面实测后再定。
4. **答案和媒体用可选元数据表达。** 加入来源页及题号，答案可注明同页、脚本数据、独立 HTML、PDF 页码、站方未公开或待确认。未取得官方键时保持未评分，显示来源和已有参考。听写接受多种拼写，分别表达整段时间切片与独立分句 URL。媒体扩展优先支持 MP3，以及后续可能出现的文字稿同步时间轴。
5. **先拆原文、题面与答案，再统一渲染。** 通用 Readability 会选错 BNE 文本区，也会去掉闭合内容和媒体。适配层先用稳定语义和静态数据解析提取正文和题目，不执行第三方 JS。答案数据只用于作答后反馈，未作答时不要进入题面 DOM。阅读全文前仍需权利检查和媒体路径核验。

## 工作区与验证

- 产品源码、公开契约、依赖和其他报告保留。只写本报告和项目已忽略的样本缓存，Git 使用只读命令。禁止目录未访问。
- 未启动浏览器。采集会话全部退出，进程对照显示基线以外没有 Node 进程，原有 Edge 窗口和进程未操作。离线验证包括 HTML 导入、PDF 首页读取和 7 段媒体样本解码。尚未验收多个运营商出口、移动端、登录后页面及跨域浏览器播放。
- 最终校验确认 33 个站点均有总表行，74 处本地样本引用可定位。Vite 的验证构建留在同一已忽略目录，沙箱拒绝递归清理，该目录不影响报告与样本。

| 命令 | 结果 |
| --- | --- |
| `npm.cmd run check` | 退出 1，Vite 默认加载器读取上级目录被 Windows 沙箱拒绝，报告 14 错误、0 警告。 |
| `npm.cmd test` | 退出 1，同一默认加载器报权限错误，测试未启动。 |
| `npm.cmd run build` | 退出 1，同一默认加载器报权限错误，构建未启动。 |
| `npm.cmd run check -- --config ./scripts/.cache/survey-D0/svelte.config.runner.mjs` | 退出 0，0 错误、0 警告。 |
| `npm.cmd test -- --configLoader runner` | 退出 0，15 个文件、208 项通过，其中 60 个契约测试。 |
| `npm.cmd run build -- --configLoader runner --outDir scripts/.cache/survey-D0/build` | 退出 0，189 个模块，3.05 秒，首屏 JS gzip 85.04 kB，已有 PDF.js 延迟分块体积提示。 |
| `git diff --check` | 退出 0。新报告为未跟踪文件，另做内容和覆盖校验。 |
