# DeepSeek C · 词典质量、词本与离线可用性

直接实施本轮词典专项。先读 AGENTS.md、docs/requests/personal-agent-234/PLAN.md、docs/requests/learning-dictionary/ACCEPTANCE.md、docs/reports/english-joint-acceptance-Codex.md。记录当前未提交的词库、脚本和界面差异，保留已有修订。按 PLAN 执行文件归属与权限约定。

你独占 scripts/build-dict.mjs、scripts/dict-learner*、public/dict/**、src/lib/dict/**、DictionaryBrowser、src/components/english/dictionary/**、WordCard、VocabListStudy、VocabView、WordsView、ReviewView 及对应测试。保留导航、词本定位、复习分流。D2 的 public/sw.js 仅由本窗口按已有权限处理；共享文件如未授权，先写最小补丁建议与复现，继续其余工作。不要修改打包配置、公共契约、EnglishView、Coach 组件和桌面。

1. 先写 DICT-HANDOFF.md，给 Antigravity 导出需求，给 B 词典调用与盲抽方法，给 A 离线验证入口和版本清单。
2. A6 排查由拼写直接推断的错误关系，隔离未经核验的派生数据，按源规则重建。覆盖 career、display、floor、tense 和不同词的正反例，核对所有分片与版本哈希。
3. A7 独立记录结构校验、覆盖率、逐词语义审校和待核状态。复查 judgment、enrich、turnover 的首义、标签和例句。遵照 Q01–Q03 核对高频 889 词、词书和全库口径，给出可复查证据。不能用批量结构通过冒充人工审校。
4. D2 在生产预览中验证首次联网使用、断网冷启动、旧版升级、更新中断和恢复。覆盖 ranked.txt、元数据与实际使用的基础及扩展分片，失败保留旧版。核对 address 的离线检索和展开，不依靠普通浏览器 HTTP 缓存。禁止扩大远程网页缓存范围。执行 J05 与 Q01–Q10，交 B 独立抽查，A 独立复核离线行为。

运行 PLAN 的三条命令，交付 docs/reports/personal-agent-234-DeepSeek-C.md 和同名证据目录。说明重建结果、未核实条目、离线升级证据和仍受限的事项。不要操作 Git 暂存、提交或推送。
