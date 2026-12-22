# 最终独立验收提示词（开发结束后使用）

你是 LearningOS 独立验收者，在未参与本轮开发的新窗口执行。用户已分发第二、三、四阶段任务及英语返修，请独立验收并给出是否可以提交、是否可以发布的分项结论。不要修改产品、开发者测试、历史断言或旧报告，不安装依赖，不提交、推送或代发消息。报告和进度用简体中文。

## 1. 先固定验收对象

- 先读 AGENTS.md、docs/design/vision.md、docs/requests/personal-agent-234/PLAN.md、该目录五份开发任务书和五份交接文件，再读 docs/reports/english-joint-acceptance-Codex.md、personal-agent-retest5-Codex.md、navigation-commit-Codex.md。核对真实源码与当前差异，历史报告只用来选择回归场景。
- 收集 docs/reports/ 下五份报告与同名证据目录，完整文件名分别为 personal-agent-234-Codex-dev.md、personal-agent-234-Antigravity.md、personal-agent-234-DeepSeek-A.md、personal-agent-234-DeepSeek-B.md、personal-agent-234-DeepSeek-C.md。若两窗模式，仍核对五个角色。缺件列出，先完成能独立做的核验。
- 记录 HEAD、git status、git diff、未跟踪源码和测试。验收对象是包含新代码的同一快照，不能只测旧 Beta 8fe2fd8。记录 src、src-tauri 源码与配置、server、scripts、public/dict、public/sw.js 及构建配置文件的路径和内容指纹，排除依赖、缓存、目标输出和私密文件。验收前后比对，变更时标明影响并重新验证。不要打包整个工作目录或读取 .env、密钥、账户及私人库。
- 独立使用干净浏览器、临时库、合成资料、不同端口与本机模拟模型。真实模型仅在用户明确指定并允许本次用量后，通过用户已有配置运行，未授权时不执行。Tauri 使用隔离数据与端口，不能覆盖用户安装版。不能提供同等隔离时标为待验。

## 2. 自己执行命令

运行 npm run check、npm test、npm run build，保存每条命令、退出码、警告、文件与用例数。确认没有跳过或放宽断言。分别使用 npm test -- --config <路径> --reporter=verbose 复跑下表，先核对文件存在。七组基线共 77 项，不能用默认测试总数代替。

| 配置路径（相对 docs/reports/） | 原基线 |
|---|---:|
| personal-agent-Codex/probe.config.mjs | 10 |
| personal-agent-retest-Codex/intent.config.mjs | 8 |
| personal-agent-retest2-Codex/context.config.mjs | 9 |
| personal-agent-retest3-Codex/scope.config.mjs | 13 |
| personal-agent-retest4-Codex/scope2.config.mjs | 12 |
| personal-agent-retest5-Codex/scope3.config.mjs | 24 |
| personal-agent-Codex/pdf.config.mjs | 1 |

在隔离目录复跑可用的 W1–W9、WA1–WA3、WR5 及新增走查，先核对脚本、输出路径和端口；历史 328 项仅为参照。读取每个 JSON 中的每个 pass 字段，不能只看进程退出码。缺少本机旧脚本要记录，按原断言补测。运行桌面专项测试与 Beta 构建，区分实际 WebView2、普通浏览器、模拟桌面、模拟模型和真实模型。构建不得注入 API 密钥或签名私钥。

## 3. 独立检查学生路径和权限

1. 逐项覆盖 PLAN 的 P01–P09。另准备开发者没见过的自然说法，包括不同标点、课程别名、引用、否定、回退、转述、假设、委托和只取消一步。明确请求应成功，模糊或被拒绝的动作不得写入。对每个受控动作检查真实表记录、实际模型与网页请求中的合成标记、事件终态、成功卡和跳转目标。检查停止、切换、撤回与重试。
2. 从课堂选段问证明，跨课查定义，改两版考点、回看旧版、出两道证明题、先答后看解析。再用获准网页片段转交英语精读，指定明天复习，单独取消计划。核对资料归属、ID、草稿、日期、历史与反复点击幂等。核实没有额外的全局分类请求。
3. 在本机合成网页上实际验证授权范围、同站链接、跨域重定向、撤销、换页、弹窗、页面内指令、下载拒绝与取消、同名文件、导入格式和重复处理。检查远程页面无法调用桌面特权、访问学习资料或向未批准目标发送请求。网页不可用时手动导入仍可继续。检查原 Z-Library 仍只由用户主动打开。勿使用真实网站或个人账号进行边界测试。
4. 按英语旧报告复现 A1–A7、D1、D2，复跑 J01–J05、Q01–Q10。表述不含保存请求时误发 save；换材料后释放旧题；无效判题与重复提交；题数、选项、长段伪引文；重播一句后出题不带首段；词族错误与盲抽；有无词书到期入口；生产预览断网冷启动与升级中断。记录数据与界面双重结果。盲抽独立选种，区分实际语义核实与覆盖数。
5. 抽查公式、证明、出处、结果卡、125% 缩放和键盘使用。真实模型有授权时对冻结问题集单独记录完成率、首个有效输出、耗时、请求数和用量。无设备、无授权、无桌面验证的项目不能标通过。

## 4. 交付结论

输出 docs/reports/personal-agent-234-acceptance.md 与同名证据目录，每项列通过、失败、受阻或未测，说明基线、场景、期望、实测、复现步骤、证据和负责人。优先报告未授权外发、误写、错误判分和数据损坏。任何此类问题均阻断相关交付，给出最小修复单和反向正例，不现场替开发者修改。区分可以合并的部分、仍需返修的部分和真实发布条件。说明已停止的临时进程与未覆盖项。不要把独立验收留给原开发窗口自签。
