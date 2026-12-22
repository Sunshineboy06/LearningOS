# 词库常用义和音标修订

按词库浏览、背词以及阅读查词的实际数据路径检查。DictionaryBrowser 的预览只取前两条普通释义，原数据中 can 先列装罐和罐头，download 仅有错误的计算机释义。此次修订数据层，未更改界面、公共接口、个人收藏快照或用户数据库。

## 范围

- scripts/dict-learner.mjs 按原始大小写维护学习义与缺失音标，scripts/build-dict.mjs 在生成分片和计算校验值前应用。运行 node scripts/build-dict.mjs 使用已有本地 ECDICT 缓存生成 58,226 词，词典 JSON 合计净增 2,595 字节。无新增运行时请求和依赖。
- 与 HEAD 的各分片按词条对比，207 个音标字段、123 个中文义项列表有变化，其中 159 和 105 个分别在内置词书中。英文释义、标签、词形及倒排词形索引无变化。保留有区分度的专业义，剔除部分明显错误和重复项。本轮没有逐个审订全库普通义。
- 按 exactEntry 的大小写回退逻辑匹配 11 本词书，去重后 10,180 个词，音标空值从 160 降至 1，只有领域标记而无普通义的条目归零。后者是格式检查，不能证明每个词义均准确。音标以常见英式宽式标音为主，未逐词双人校审。抽查来源包括 Cambridge Dictionary 的 [Tocqueville](https://dictionary.cambridge.org/pronunciation/english/tocqueville) 和 [éclat](https://dictionary.cambridge.org/dictionary/english/eclat)。
- 六级高频词 wil 对应例句为 willing，疑似误切词。另有 cal、mis、com 等与例句不匹配的风险。需另查原始频次和词形归并，未自动替换或删除，避免改变学习进度。综合词库按 ranked.txt 前 1000 项均有音标，全库仍有 10,658 项缺音标，含缩写、专名、派生词及疑似拼写错误 reservior。未用原形读音批量套用。

## 检查

- 新增 scripts/dict-learner.test.mjs，验证实际分片校验值、音标覆盖、释义顺序、大小写和上游已有读音。初次运行因测试环境 URL 非文件路径未加载，已改用本地路径，专项 3/3 通过。
- npm run check 通过，0 errors，0 warnings。
- npm test 通过，148 个文件、1115 项，22.76 秒。全量输出包含 localhost:3000 连接失败日志，未造成失败，未定位具体来源。
- npm run build 通过，11.64 秒，仍有超过 400 kB 的分块警告。
- 未在安装版或浏览器实测视觉效果、旧缓存更新和已收藏单词。未暂存、提交、部署或发布。
