# Learning OS V319.0.1 软件著作权登记专项审查

审查日 2026-12-18，按中国大陆自然人申请考虑。范围为 Windows 正式版的程序与随附资源，不含 Beta、历史 Python 版、官网和另行部署的云端服务。这是申报准备和技术证据审查，未代理申报，不构成律师法律意见。

**结论为可着手整理，暂缓签署“本人独立开发、完整享有全部权利”的声明。** 个人申请有路径，当前最需要补的是本人独创表达的证据和两处网关移植的授权链。程序规模、公开发布、控制仓库、全程测试、AI 服务条款都不能单独证明本人享有全部程序的著作权。对已上线版本，还应尽快单独处理分发许可。

附件为[源文件与版本核对表](core-copyright-319.0.1-sources.csv)及[依赖许可初筛表](core-copyright-319.0.1-dependencies.csv)。二者用于内部核查，均不直接作为交存件。

## 一、申请主体与人工作品证据

本人陈述拟以个人名义申请，无其他真人共同开发，无学校或单位权属约定。本人全程测试、提出问题、指示 AI 修缮并验收，确认版本 v319.0.1。当前未收到本人直接编写或实质修改的具体程序、设计文档或手册片段。按陈述暂未发现真人共同权属冲突，未查验身份证、课题或劳动合同。项目内的 Claude、Codex、DeepSeek、Antigravity 角色名不能直接当作共同自然人作者。

[《计算机软件保护条例》](https://ipc.court.gov.cn/zh-cn/news/view-6245.html)第 2 至 7、9 至 14 条涉及程序和文档、开发者、独立开发、思想与表达的区别及权利归属。符合保护条件的权利自开发完成产生，登记仅提供初步证明。自然人要说明自己怎样实际完成开发并承担责任。仅提出功能、测试结果或修改目标，对具体独创表达的证明力有限。最高法知识产权法庭刊载的[涉人工智能纠纷意见解读](https://enipc.court.gov.cn/zh-cn/news/view-6039.html)明确提及 AI 生成内容可版权性尚有争议。未查到“使用 AI 一律不能申报”或“本人测试过就自动享有全部代码著作权”的官方规则。

### 先整理这三组真实记录

|切入点|可核对的文件|应补的个人证据|
|---|---|---|
|当前页、跨页题号和相邻碎片|src/lib/chat-store.ts、src/lib/chat-page-context.test.ts|保留你给出题号样例、调整优先级和边界的原始消息。区分你亲自写的规则或伪代码与 AI 选择的实现|
|阅读材料出题与缓存复用|src/lib/article-practice.ts、src/lib/translation-paragraphs.ts|保留本人拟定的选句、轮换、缓存匹配规则及具体取舍。核实哪些来自你，哪些由助手起草|
|回答入库和状态撤销|src/lib/answer-actions.ts、src/lib/inquiries-store.ts|保存原始交互反馈、你给出的状态转换或数据结构、修订前后稿，注明代码实际生成者|

每项按“原始日期 → 本人原话或手稿 → AI 初稿 → 本人具体修改或选择及理由 → 落到哪段代码或文档 → 测试结果”整理，保留原始时间及上下文。[策划书](../tasks/round2-plan.md)与[验收报告](round2-acceptance-Codex.md)能证明过程，不能直接当作本人创作的材料。若原记录只有需求和测试，照实注明。后来亲自编写的手册能支撑该文档的贡献，不能倒推原程序作者。若无法支持现版整体权属，可在下一真实版本中亲自设计、编写或实质改动核心实现并保存过程，就确实享有权利的成果评估登记。不得补造历史、回填创作日期或把格式调整包装成独创开发。

**平台条款另存一份。** [OpenAI 个人条款](https://openai.com/policies/terms-of-use/)、[Anthropic 消费者条款](https://www.anthropic.com/legal/consumer-terms)、[DeepSeek 用户协议](https://cdn.deepseek.com/policies/zh-CN/deepseek-terms-of-use.html)有关于输出权益的安排及前提条件。DeepSeek 第 3.1 条还涉及公开传播生成输出时的标识，需核对你使用的具体服务、版本和代码发布场景。保存实际开发期间账号类型、产品、服务协议及适用日期，确认经第三方工具或 API 调用是否另有条款。没有核实所有历史账号和中间服务。平台能够让渡的权益、法律保护的独创表达、第三方开源许可分开判断。

## 二、版本和公开时间取证

|证据|核对结果|
|---|---|
|本地正式配置|package.json、package-lock.json、src-tauri/tauri.conf.json、Cargo.toml、Cargo.lock 及官网日志写 319.0.1。桌面 productName 和窗口标题为 Learning OS，设置从程序读取版本。Cargo 作者为产品名，不能代替自然人身份证明|
|本地安装包|release/desktop/LearningOS-319.0.1-x64-setup.exe，119,506,671 字节，SHA-256 为 97d417eb96b32895d70b67ffdbfa81f3b068bfde05147570e7adf5963b029bf8，与本机 NSIS 原产物、本地清单及 [GitHub 发布附件元数据](https://api.github.com/repos/Sunshineboy06/LearningOS/releases/tags/v319.0.1)一致。未重新下载或运行安装包|
|[官网公开清单](https://learningos2026.xyz/desktop/latest.json)|版本 319.0.1，pub_date 为 2026-12-17T23:13:03.054Z，即北京时间 12 月 18 日 07:13:03。它是清单时间，不证明首个公开下载时刻|
|[GitHub 正式发布](https://github.com/Sunshineboy06/LearningOS/releases/tag/v319.0.1)|发布时间 2026-12-17T23:17:46Z，即北京时间 **2026-12-18 07:17:46**。可证明该版本至迟当日已公开。仓库创建时间或内部提交时间均不能单独证明首次发表|
|[标签指向](https://api.github.com/repos/Sunshineboy06/LearningOS/git/ref/tags/v319.0.1)|408075a0d9a760178885f5bf52444e85c2126689。标签中的 [package.json](https://github.com/Sunshineboy06/LearningOS/blob/v319.0.1/package.json) 以及另外四份版本配置和 website/changelog/index.html 仍写 319.0.0。读取六份标签文件，统一换行并将 319.0.0 替换为 319.0.1 后均与本地全文一致。与[发布报告](release-319.0.1.md)记录的未提交版本改动吻合|
|既往记录|[上一版发布报告](release-319-DeepSeek.md)记录 319.0.0 曾公开验证下载，并提到 0.1.0 误上传后删除。另有 [官网部署记录](website-DeepSeek.md)和[历史架构](../../legacy/README.md)。不能因旧包删除就认定历史上从未发表，也不能仅据一次误上传断言已经发表|

**建议填报口径**：以 Learning OS 为简称、V319.0.1 为版本。若采用“Learning OS 个人学习工作台软件”作中文全称，须能与程序、说明书、提交页眉及申请表一致，必要时附全称与显示名、个人与仓库账号的对应说明。勿写 V1.0、V3.0.1 或 Beta。申请人用本人证件姓名。开发语言以实际交存范围中的 TypeScript、Svelte、Rust、C#、JavaScript 等为准。

- 按本人确认审查该版本，状态按已发表准备。**该版有证据支持的公开日期为 2026-12-18**。开发完成日须根据实际定稿记录确认，首次发表地按真实发布事实核实，不拿服务器所在地代填。若表格询问同一软件最早发表或原软件情况，先厘清旧版、旧仓库和对外试用的实际关系，保留解释，不能只用新标签覆盖。
- 申报前保存本地六份正式配置、安装包、清单、发布页面、哈希清单与源码快照。制作版本差异说明，保留原标签。上游公开元数据与本地程序吻合有助于溯源，但未做安装包可重复构建验证，不能证明各行的作者。

## 三、第三方权利和已分发版本

### 优先级一 · 申报前厘清，已发布部分也应尽快核查

**1. 账号网关。** [Trae 报告第 50 行](core-gateway-P2.md#L50)及[CodeArts 报告第 48 行](core-gateway-P3.md#L48)使用“源码移植”的描述。[交接记录](../tasks/gateway-accounts.md)也记录其他协议参考来源。核对 [Trae 对应标签 LICENSE](https://github.com/ProvidersPlugin/Agent2Providers/blob/wasm-trae-v0.1.1/LICENSE) 的公开接口返回 GNU Affero GPL v3，许可对象哈希 be3f7b28e564e7dd05eaf59d64adba1a4065ac0e。[当前上游](https://github.com/ProvidersPlugin/Agent2Providers)同样标 AGPL-3.0，CodeArts 当时使用的 main 具体提交待追溯。launcher/build.ps1 会把 Trae.cs、CodeArts.cs 等编入同一个 C# 程序，Tauri 再把该程序作为侧车分发。

- 应取得当时版本、具体文件的许可及例外条款，逐函数记录参考内容、原始实现和独立改写证据。仅参考接口事实或操作方法，与翻译、改编受保护源码表达，结论可能不同。当前不能仅凭报告用语认定侵权，也不能确认所有网关代码是原始独创。
- 如包含受 [AGPL 第 4 至 6、13 条](https://spdx.org/licenses/AGPL-3.0-only.html)约束的改编，核对许可、版权及修改声明、对应源码和构建材料，以及修改版是否有远程网络交互情形。分别评估 C# 程序、进程间边界和整个产品。未确认整个桌面端适用 AGPL。其他路径包括另获授权或依法独立重写。若换实现则按新产物记录，不追溯替换旧版。WorkBuddy 等也应补参考出处和平台接入条款核查。
- 公开仓库不能自动证明已满足全部许可义务。范围未明前，不应把这一部分称为本人独创。仅在交存节选中避开相关文件不能消除既有分发义务。

**2. 离线语音。** [原报告](ui-piper-windows.md)把音素化运行时标为 MIT。[Piper 包装层](https://github.com/rhasspy/piper-phonemize)的许可不能覆盖所有底层组件。[本地说明](../../public/tts/README.md)写明 eSpeak NG，piper_phonemize.js、.wasm 和 .data 均检出 espeak-ng 字符串。[eSpeak NG 上游](https://github.com/espeak-ng/espeak-ng)标示 GPL v3 或更高。public/tts 与 dist/tts 均有对应文件，正式版主程序中也检出 wasm 和模型资源名称。尚未定位精确编译来源、构建脚本或例外授权。先核实该二进制组成及分发范围，若适用，补齐[GPL 许可和对应源代码取得方式](https://spdx.org/licenses/GPL-3.0-only.html)。

[Lessac medium 模型卡](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD)与[本地模型卡](../../public/tts/MODEL_CARD.txt)指向 [Blizzard 2013 数据集协议](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html)。该协议对原始材料有研究用途、商业使用及分发限制。仓库 MIT 标签和数据集协议分别针对不同客体，当前未验证权重的完整授权链。建议在进一步分发前取得权重再分发依据，或在后续发行版不捆绑该模型及未厘清的运行时，改用系统语音。不能据此直接断言发布权重违法或免费分发已获许可。

### 优先级二 · 补许可证和素材台账

|范围|观察和处置|
|---|---|
|应用自身|[仓库](https://github.com/Sunshineboy06/LearningOS)为公开，官网称“开源”。本地根目录未找到项目 LICENSE，公开仓库 API 未识别项目许可。[GitHub 说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)区分公开与许可。先查清上游授权，再由权利人决定许可和官网口径，不直接把整个项目按 MIT 发布|
|运行依赖|许可表列出 npm 15 个直接包、89 个间接或可选包，另含 Svelte，Cargo.lock 中 464 个外部包版本。14 个 npm 条目的许可含 LGPL，均为 sharp 或 libvips 平台包，不能据锁文件认定随 Windows 版发布。Rust 含 5 个 [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/) 包，须区分构建工具与实际分发件。两个 r-efi 版本列有可选许可。未完成全量二进制依赖溯源|
|随包声明|dist 可见词典和 PDF.js 辅助资源的许可文件，未见完整统一的许可清单。检查 [Apache-2.0 第 4 条](https://www.apache.org/licenses/LICENSE-2.0)涉及的许可副本、修改标识和原有 NOTICE，保留 MIT、BSD 等适用声明。[脚本](../../scripts/prepare-tauri.mjs)复制 Node 可执行文件，本机侧车版本 24.19.0，核对 [Node 对应许可汇编](https://raw.githubusercontent.com/nodejs/node/v24.19.0/LICENSE)。还要核对 public/tts 的 ONNX Runtime 等独立文件。未见统一清单不等于每项声明都缺失|
|字体和词典|四个 Fontsource 字体包列 OFL-1.1。霞鹜文楷包装层标 MIT，另带 OFL.txt，须按[字体许可](https://openfontlicense.org/open-font-license-official-text/)核查实际随包字体及版权声明。[ECDICT](https://github.com/skywind3000/ECDICT) 的 [meta.json](../../public/dict/meta.json) 记录 58,226 条，本次按记录核对 26 个分片哈希均吻合，保留了 LICENSE-ECDICT.txt。字典内容不列为自创，未逐条审查来源|
|界面与内容|public/images 有 4 张背景，public/sites 有 33 张站点图，逐张保留作者、原址、生成记录或授权，另核对图标、站点标识。sample.ts 和 practice-materials.ts 有原创注释，仍应保留创作底稿。勿把用户课件、文章、导入 PDF、AI 回答当作自创程序或手册素材|
|选装模型|server/packs.json 列出 Xenova/multilingual-e5-small、whisper-base 和 whisper-small。选装模型与随包音色分开核对各版本模型卡、许可、下载及再分发范围|

## 四、代码和交存材料

[核对表](core-copyright-319.0.1-sources.csv)收录 269 个候选程序文件和 10 个配置或辅助文件，按路径记录本地原字节 SHA-256 与远端文件对象 SHA-1。候选包括 src 中的 TS、Svelte、CSS、入口 HTML、2 个自有公共脚本候选、2 个 Rust 源文件、8 个 C# 文件和准备脚本列出的 5 个本地服务 MJS 文件。排除常规测试、测试夹具、类型声明文件、生成物、资源和外部依赖。候选共 **106,970 物理行、97,824 非空行**，含注释、模板和样式。这是审查范围统计，未据此认定全部都会运行、归本人所有或应按此填报。

按[标签文件树](https://api.github.com/repos/Sunshineboy06/LearningOS/git/trees/408075a0d9a760178885f5bf52444e85c2126689?recursive=1)核对，234 份逐字节一致，35 份统一 CRLF 后一致，所选范围未见标签独有的程序文件。六份版本差异另列，其余四份辅助文件一致。用文件内容加对象头在本地计算比对值，未调用 Git，未向外发送本地源码。依赖表使用 package-lock.json 的非开发条目加 Svelte，以及 Cargo.lock 与对应本地缓存清单。未遍历私人账户、签名密钥或用户数据。对候选文本只做常见敏感字面量初筛，无匹配不能保证安全，交存前需逐页人工复核。

依据[《计算机软件著作权登记办法》第 7、9 至 13、21 条](https://www.ncac.gov.cn/xxfb/flfg/bmgz/202410/t20241015_869486.html)，准备以下材料并按[中国版权保护中心](https://www.ccopyright.com.cn/)实际申报系统核对。

1. **登记申请表和身份证明。** 申请人、软件名和版本在各处保持一致。涉及合同、任务书、授权修改或权利受让的，按实际关系提交相应证明。尚未核验原软件登记、第三方授权及全部历史平台条款，不预选全权或独立开发栏目。
2. **源程序。** 先固定真实的程序边界、文件目录和可复现顺序。通常取首尾各连续 30 页，每页至少 50 行，少于 60 页交全份。存在机密可按第 12 条选择例外交存，例如开头连续 10 页加任一连续 50 页。遮盖方案需符合黑色宽斜线及比例限制，必要时依第 13 条申请封存。不要随意拼接亮点、删掉归属声明或提交密钥和账号配置。
3. **一种对应文档。** 通常首尾各连续 30 页，每页至少 30 行，少于 60 页交全份，特殊情况按规则办理。建议用正式版用户手册，按安装与版本确认、测试资料导入、英文阅读与查词、课堂和备考、问答入库、练习、成长筛选、备份恢复编排。截图用隔离测试数据，完整显示真实版本。发布报告显示本机安装版当时仍为 319.0.0，不能默认日常截图来自申报版。现有 README、开发报告和截图可做素材，未见核定版申报手册。

## 五、送件前决策

- **先做权属判断。** 带三组真实创作记录、历史账号协议、网关参考版本和本报告，请熟悉软件开源许可的中国知识产权律师核查实际改编范围及本人能主张的程序表达。向登记机构询问“本人全程测试、提出具体修订，AI 生成主要实现，该如何说明开发方式及提供证明”。现有材料不能支持代签完整权属承诺。
- **并行处理已发布版本。** 固定发布及更早公开证据，厘清对应源码、授权和随附许可，补齐可公开声明。若上游授权范围不清，优先评估暂停相关组件后续分发、替换或补授权。登记本身不能消除历史分发风险。
- **权属明确后再出正式交存件。** 确定开发方式、版本、署名、实际完成日、发表信息及代码量，再生成代码和手册页。未经确认不制作带有不实声明的申请书。

本次只增加审查报告与两份 CSV，未改应用、标签、版本、许可证、安装包或发布页面，未申请登记。权属与版本采用静态审查，另运行仓库检查并重新构建前端，未重建桌面安装包。项目既有测试结论不能用来证明权属。未做商标检索、逐行侵权鉴定、完整安全审计或签名有效性鉴定。

## 六、仓库检查结果

```text
npm run check
svelte-check found 0 errors and 0 warnings

npm test
 Test Files  95 passed (95)
      Tests  821 passed (821)

npm run build
✓ 479 modules transformed.
dist/assets/index-C10GXQca.js                                     376.94 kB │ gzip: 126.10 kB
✓ built in 5.35s
```

三项均返回 0。构建提示有分块压缩前超过 400 kB。审查依据的原 dist 目录在检查前已取证。两份 CSV 共 279 行文件记录和 569 行依赖记录，已复核表头、列数和本地文件哈希。
