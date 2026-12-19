# 词书数据来源与许可（SOURCES）

本目录下的 `catalog.ts`、`files.ts`、`word-index.json` 与 `data/*.json` 由 `scripts/build-wordbooks.mjs` 生成（生成日期：2026-12-19）。
词书数据只保存词条顺序、考试标签/词频、ECDICT 通用词频排名（rank）、CEFR 参考等级、本地四档难度与少量真题例句；
音标、中文释义、英文释义等词典内容在运行时通过本地 ECDICT 词典（`public/dict/`）解析，不复制进词书数据。
超过 2500 词的词书按 2500 词分片为 `data/<id>-<n>.json`，由 `files.ts` 中的静态动态导入映射按需懒加载，保证 Vite 分包且不进入首屏主包。

## 各书统计

| 词书 id | 标题 | 用途 | 实收词数 | 频率口径 |
|---|---|---|---:|---|
| `cet4-frequency` | 四级真题高频词 | cet4 | 527 | 真题考频（76 套四级真题） |
| `cet4-syllabus` | 四级大纲词 | cet4 | 4074 | 通用词频排序（BNC/COCA） |
| `cet6-frequency` | 六级真题高频词 | cet6 | 500 | 真题考频（35 套六级真题） |
| `cet6-new` | 六级大纲新增词 | cet6 | 1262 | 通用词频排序（BNC/COCA） |
| `cet6-full` | 六级大纲全量（含四级基础） | cet6 | 5332 | 通用词频排序（BNC/COCA） |
| `kaoyan-frequency` | 考研高频词 | kaoyan | 1200 | 通用词频排序（BNC/COCA） |
| `kaoyan-syllabus` | 考研大纲词 | kaoyan | 4801 | 通用词频排序（BNC/COCA） |
| `ielts-awl` | 雅思学术核心词 AWL | ielts | 612 | AWL 学术词表顺序 |
| `ielts-core` | 雅思核心高频词 | ielts | 2000 | 通用词频排序（BNC/COCA） |
| `toefl-core` | 托福核心高频词 | toefl | 2000 | 通用词频排序（BNC/COCA） |
| `toefl-syllabus` | 托福大纲词 | toefl | 6970 | 通用词频排序（BNC/COCA） |

## 数据源与许可

### 1. 2016 年四六级官方大纲词表（`cet4-syllabus`、`cet6-new`、`cet6-full`）

- 来源：<https://github.com/imfiiish/wordlists> → `data/en/archive/CET.json`（`data/en/archive/CET.json` 原始下载：<https://raw.githubusercontent.com/imfiiish/wordlists/main/data/en/archive/CET.json>）
- 内容：《全国大学英语四、六级考试大纲（2016 年修订版）》词表；源文件含 `CET4` 4087 词、`CET6` 1263 词，并集 5346 词（有 4 个词同时出现在两级：appropriate、converse、invalid、staple）。
- 许可：仓库以 MIT License 分发整理结果（Copyright (c) 2026 imfiiish）；原大纲文本的权利归原发布方。
- 过滤：本地词典（ECDICT 发布分片）无法解析的词被排除：四级过滤 11 个（according to、baby boom、best-seller、cell-phone、high-tech、jetlag、middle-class、old-fashioned、ought to、résumé、smartphone）；六级过滤 1 个（cliché）；并集过滤 12 个。
- 小写归一化：词书词条统一使用小写主键，源表中仅大小写不同的重复词被合并（四级 march、may；并集 march、may）。
- 排序：按 ECDICT 通用词频（`min(bnc, frq)`）升序排列，便于先学高频词；**不是真题考频**。
- 说明：`cet6-new` 使用源文件的 `CET6` 分节（含上述 4 个与四级重叠词），不额外删除。

### 2. 四级真题义项词频（`cet4-frequency`）

- 来源：<https://github.com/cv588888888888888888888ju/cet4-sense-freq> → `data/真题义项词频-预览.csv`
- 内容：第三方整理的 76 套四级真题（2015-06 至 2023-12）义项级词频；本构建按 `lemma` 汇总 `freq` 作为 `examFrequency`，只保留 2016 官方四级大纲内、ECDICT 标签不含 `zk`/`gk`、本地词典可解析且 `freq ≥ 2` 的词，按频次降序排列。
- 许可：**数据表 CC BY 4.0**（代码为 MIT）。数据表来自第三方模型逐句标注与整理，不是官方数据；真题原文受版权保护，未随本仓库分发；覆盖范围仅到 2023 年。
- 过滤统计：freq ≥ 2 的候选词中，因 `zk`/`gk` 基础词过滤 1312 个、因不在四级大纲过滤 1302 个、因本地词典不可解析过滤 0 个。

### 3. 六级真题高频词（`cet6-frequency`）

- 来源：<https://github.com/wangjiuyi543-ui/cet6-vocabulary> → `cet6_high_frequency_words.csv`
- 内容：基于 2020–2025 年 35 套六级真题的第三方词频统计（原仓库说明其真题文本来自 AndrewYuZhenYu/cet6_exam_questions_txt_collection）；本构建剔除 ECDICT 标签含 `zk`/`gk` 的基础词与本地词典不可解析词后，按 `total_frequency` 降序（并列 `importance_score` 降序）取前 500 词；`examFrequency = total_frequency`；真题例句取自 `example_sentence_from_exam`，清理换行并截断至 240 字符以内（未提供时省略）。未使用该仓库的 AI 中文释义。
- 许可：**MIT**（Copyright (c) 2026 wangjiuyi543-ui）。
- 过滤统计：剔除 `zk`/`gk` 基础词 2143 行、本地词典不可解析 1019 行。
- 说明：非官方六级大纲；听力原文缺失，听力场景词覆盖可能不足；基础词过滤同时使用 ECDICT 的 `zk`/`gk` 标签。

### 4. ECDICT（通用词频、考试标签、词典释义）

- 来源：<https://github.com/skywind3000/ECDICT>，本仓库 `scripts/build-dict.mjs` 构建词典时锁定 commit `39cfb9672c0906b63569e0453c2e6abfb9ab182a`。
- 许可：**MIT**（Copyright (c) 2025 Linwei）；见 `public/dict/LICENSE-ECDICT.txt`。
- 用途：考试标签（`zk gk cet4 cet6 ky toefl ielts gre`）用于筛选 `kaoyan-*`、`toefl-*`、`ielts-core` 及基础词过滤；通用词频排名 `rank = min(bnc, frq)`（仅取正数，越小越高频）；运行时词典释义/音标/词形也来自 ECDICT 生成的本地分片。
- 说明：基于 ECDICT 标签的列表按通用词频（BNC/COCA）排序，**不是官方大纲，也不是真题考频**。`kaoyan-syllabus` 收录全部 `ky` 标签词（含基础词），`kaoyan-frequency` 过滤 `zk`/`gk` 后取前 1200；`toefl-syllabus` 收录全部 `toefl` 标签词，`toefl-core` 过滤基础词后取前 2000；`ielts-core` 过滤基础词后取前 2000。

### 5. 雅思 AWL 学术词表（`ielts-awl`）

- 来源：<https://github.com/luoriwanqiu/dsh-awl-vocab> → `words.json`（612 条 AWL 学术词，含词序）。
- 许可：**MIT**（Copyright (c) 2026 luoriwanqiu）；仓库说明其词表根据 `AWL570.docx` 整理，原文英文资料的权利归原作者，`AWL570.docx` 本身不随该仓库分发。
- 用途：本构建只取词表与顺序（`word`、`order`），按原序排列并过滤本地词典不可解析词（共 0 个）；中文释义使用本地 ECDICT 词典，不使用原仓库的中文释义。

### 6. CEFR 参考等级（`cefr` 字段）

- 来源：<https://github.com/fastknow-labs/wordlists> → `lexicon/manifest.tsv`（只取 `lemma` 与 `cefr` 两列，共映射 5756 个词条）。
- 许可与署名：**CC BY 4.0** — *fastknow wordlists, <https://github.com/fastknow-labs/wordlists>, CC BY 4.0*。
- fastknow 说明：其 CEFR 等级派生自 **CEFR-J Wordlist 1.5**（Tono Laboratory, Tokyo University of Foreign Studies；<https://github.com/openlanguageprofiles/olp-en-cefrj>，commit `d4e45b75b38f27b30dfc5c44d8c571aec7e7092f`）；引用格式：*The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved from <http://www.cefr-j.org/download.html> on 1/20/2020.*
- 说明：CEFR 等级只是参考，不是欧洲委员会官方等级，也不是考试官方标准；表中没有的词不写 `cefr` 字段。

## 难度分级规则

每条词必有本地四档 `difficulty`（`basic` / `core` / `advanced` / `hard`，界面显示为 基础 / 核心 / 进阶 / 高阶）。
构建脚本综合 CEFR 参考等级与 ECDICT 通用词频排名（取较容易的一档，因此极高频词不会被标为 hard）：

- `basic`：CEFR A1/A2 或 rank ≤ 2,000
- `core`：CEFR B1 或 rank ≤ 5,000
- `advanced`：CEFR B2 或 rank ≤ 10,000
- `hard`：其余（CEFR C1/C2 且排名靠后、rank > 10,000，或无排名长难词）

既无 CEFR 又无排名的词按词长回退（≥10 字母 hard，≥8 字母 advanced，≥6 字母 core，其余 basic）。
CEFR 下载失败或词不在表中时不写 `cefr`，仍按排名/词长给出 `difficulty`。

## 可复现性

运行 `node scripts/build-wordbooks.mjs` 重新生成。脚本优先读取 `scripts/.cache/wordbooks/` 与 `scripts/.cache/ecdict.csv`（本机临时目录已有的下载会被复制到缓存），缺失时按上述 URL 下载；测试只读取已生成的数据文件，不依赖网络或缓存。
